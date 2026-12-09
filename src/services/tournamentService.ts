import {
  assignUniqueDefaultLogosToTeams,
  isDefaultTeamLogoToken,
  pickNextAvailableDefaultLogo,
  type TeamLogoAssignable,
} from '../lib/defaultTeamLogos';
import { getSupabaseClient } from '../lib/supabase';
import type {
  BattingStyle,
  MatchFormat,
  Player,
  PlayerRole,
  Team,
  Tournament,
  TournamentStatus,
  TournamentTeam,
} from '../types/database';

const SAFE_RASTER_DATA_URL_RE =
  /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeHttpUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (isDefaultTeamLogoToken(trimmed)) {
    return trimmed;
  }
  if (SAFE_RASTER_DATA_URL_RE.test(trimmed)) {
    if (trimmed.length > 750_000) {
      throw new Error('Uploaded logo image is too large. Please choose a smaller PNG or JPG.');
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('Logo must be a valid PNG/JPG upload or an https:// / http:// image URL.');
}

export const FORMAT_PRESETS: Record<
  MatchFormat,
  { label: string; overs: number; maxPerBowler: number }
> = {
  T5: { label: 'T5 (5 Overs)', overs: 5, maxPerBowler: 1 },
  T10: { label: 'T10 (10 Overs)', overs: 10, maxPerBowler: 2 },
  T15: { label: 'T15 (15 Overs)', overs: 15, maxPerBowler: 3 },
  T20: { label: 'T20 (20 Overs)', overs: 20, maxPerBowler: 4 },
  ODI: { label: 'ODI (50 Overs)', overs: 50, maxPerBowler: 10 },
  CUSTOM: { label: 'Custom Overs', overs: 8, maxPerBowler: 2 },
};

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

// ----------------------------------------------------------------------------
// TOURNAMENTS
// ----------------------------------------------------------------------------
export async function listTournaments(): Promise<Tournament[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('tournaments')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Tournament[];
}

export interface CreateTournamentInput {
  name: string;
  shortName?: string;
  season?: string;
  location?: string;
  organizerName?: string;
  matchFormat: MatchFormat;
  defaultOvers: number;
  defaultMaxOversPerBowler: number;
  wideRuns: number;
  noBallRuns: number;
  playersPerSide: number;
  pointsWin: number;
  pointsTie: number;
  pointsNoResult: number;
  formatMode?: 'league' | 'knockout';
  rulesSummary?: string;
}

export async function createTournament(input: CreateTournamentInput): Promise<Tournament> {
  const client = requireClient();
  const {
    data: { user },
  } = await client.auth.getUser();

  const formatMode = input.formatMode ?? 'league';
  const rulesJson: Record<string, unknown> = {
    ...(input.rulesSummary ? { notes: input.rulesSummary.trim() } : {}),
    formatMode,
    ...(formatMode === 'knockout'
      ? {
          knockout: {
            formatMode: 'knockout',
            round1Locked: false,
            rounds: [],
            activeWheelDraw: null,
          },
        }
      : {}),
  };

  const { data, error } = await client
    .from('tournaments')
    .insert({
      name: input.name.trim(),
      short_name: (input.shortName ?? '').trim(),
      season: (input.season ?? '').trim(),
      location: (input.location ?? '').trim(),
      organizer_name: (input.organizerName ?? '').trim(),
      match_format: input.matchFormat,
      default_overs: input.defaultOvers,
      default_max_overs_per_bowler: input.defaultMaxOversPerBowler,
      wide_runs: input.wideRuns,
      no_ball_runs: input.noBallRuns,
      players_per_side: input.playersPerSide,
      points_win: input.pointsWin,
      points_tie: input.pointsTie,
      points_no_result: input.pointsNoResult,
      rules_json: rulesJson,
      status: 'upcoming',
      created_by: user?.id ?? null,
    })
    .select()
    .single();

  if (error) throw error;
  return data as Tournament;
}

export async function updateTournamentStatus(
  tournamentId: string,
  status: TournamentStatus
): Promise<Tournament> {
  const client = requireClient();
  const { data, error } = await client
    .from('tournaments')
    .update({ status })
    .eq('id', tournamentId)
    .select()
    .single();
  if (error) throw error;
  return data as Tournament;
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('tournaments').delete().eq('id', tournamentId);
  if (error) throw error;
}

// ----------------------------------------------------------------------------
// TEAMS & TOURNAMENT REGISTRATION
// ----------------------------------------------------------------------------
async function persistTeamLogoBackfills(
  updates: Array<{ id: string; logoUrl: string }>
): Promise<void> {
  if (updates.length === 0) return;
  const client = getSupabaseClient();
  if (!client) return;
  await Promise.all(
    updates.map(async (item) => {
      try {
        await client.from('teams').update({ logo_url: item.logoUrl }).eq('id', item.id);
      } catch {
        // Non-fatal: viewers/scorers without UPDATE RLS still receive resolved logos in memory
      }
    })
  );
}

export async function resolveTeamLogosMap(): Promise<Record<string, string>> {
  const client = requireClient();
  const { data, error } = await client
    .from('teams')
    .select('id, logo_url, created_at');
  if (error) throw error;
  const assigned = assignUniqueDefaultLogosToTeams((data ?? []) as TeamLogoAssignable[]);
  void persistTeamLogoBackfills(assigned.backfillUpdates);
  return assigned.logoById;
}

export async function listTeams(): Promise<Team[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('teams')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw error;
  const assigned = assignUniqueDefaultLogosToTeams((data ?? []) as Team[]);
  void persistTeamLogoBackfills(assigned.backfillUpdates);
  return assigned.teams;
}

export interface CreateTeamInput {
  name: string;
  shortCode: string;
  logoUrl?: string;
  homeVillage?: string;
  primaryColor?: string;
}

export async function createTeam(input: CreateTeamInput): Promise<Team> {
  const client = requireClient();
  const {
    data: { user },
  } = await client.auth.getUser();

  const shortCode = input.shortCode.trim().toUpperCase();
  if (shortCode.length < 2 || shortCode.length > 6) {
    throw new Error('Team short code must be 2 to 6 characters.');
  }

  let effectiveLogoUrl = sanitizeHttpUrl(input.logoUrl);
  if (!effectiveLogoUrl) {
    const { data: existingRows, error: existingErr } = await client
      .from('teams')
      .select('id, logo_url, created_at');
    if (existingErr) throw existingErr;
    const existingList = (existingRows ?? []) as TeamLogoAssignable[];
    const assignedExisting = assignUniqueDefaultLogosToTeams(existingList);
    if (assignedExisting.backfillUpdates.length > 0) {
      await persistTeamLogoBackfills(assignedExisting.backfillUpdates);
    }
    const nextDefault = pickNextAvailableDefaultLogo(assignedExisting.teams);
    if (!nextDefault) {
      throw new Error(
        'All 16 default team logos are already in use by other teams. Please upload a custom PNG or JPG logo.'
      );
    }
    effectiveLogoUrl = nextDefault;
  }

  const { data, error } = await client
    .from('teams')
    .insert({
      name: input.name.trim(),
      short_code: shortCode,
      logo_url: effectiveLogoUrl,
      home_village: (input.homeVillage ?? '').trim(),
      primary_color: input.primaryColor || '#fbbf24',
      created_by: user?.id ?? null,
    })
    .select()
    .single();

  if (error) throw error;
  return data as Team;
}

export async function updateTeamLogo(teamId: string, logoUrl: string): Promise<Team> {
  const client = requireClient();
  const { data, error } = await client
    .from('teams')
    .update({ logo_url: sanitizeHttpUrl(logoUrl) })
    .eq('id', teamId)
    .select()
    .single();
  if (error) throw error;
  return data as Team;
}

export async function deleteTeam(teamId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('teams').delete().eq('id', teamId);
  if (error) throw error;
}

export interface TournamentTeamWithDetails extends TournamentTeam {
  team: Team;
}

export async function listTournamentTeams(
  tournamentId: string
): Promise<TournamentTeamWithDetails[]> {
  const client = requireClient();
  const [{ data, error }, logoById] = await Promise.all([
    client
      .from('tournament_teams')
      .select('*, team:teams(*)')
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: true }),
    resolveTeamLogosMap(),
  ]);
  if (error) throw error;
  return ((data ?? []) as TournamentTeamWithDetails[]).map((row) => ({
    ...row,
    team: row.team
      ? { ...row.team, logo_url: logoById[row.team.id] ?? row.team.logo_url ?? '' }
      : row.team,
  }));
}

export async function registerTeamInTournament(
  tournamentId: string,
  teamId: string,
  groupName = 'Group A'
): Promise<void> {
  const client = requireClient();
  const { error: ttError } = await client.from('tournament_teams').upsert(
    {
      tournament_id: tournamentId,
      team_id: teamId,
      group_name: groupName.trim() || 'Group A',
      is_active: true,
    },
    { onConflict: 'tournament_id,team_id' }
  );
  if (ttError) throw ttError;

  const { error: ptError } = await client.from('tournament_points').upsert(
    {
      tournament_id: tournamentId,
      team_id: teamId,
      group_name: groupName.trim() || 'Group A',
    },
    { onConflict: 'tournament_id,team_id', ignoreDuplicates: true }
  );
  if (ptError) throw ptError;
}

export async function removeTeamFromTournament(
  tournamentId: string,
  teamId: string
): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('tournament_teams')
    .delete()
    .eq('tournament_id', tournamentId)
    .eq('team_id', teamId);
  if (error) throw error;

  await client
    .from('tournament_points')
    .delete()
    .eq('tournament_id', tournamentId)
    .eq('team_id', teamId);
}

// ----------------------------------------------------------------------------
// PLAYERS
// ----------------------------------------------------------------------------
export async function listPlayersByTeam(teamId: string): Promise<Player[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .select('*')
    .eq('team_id', teamId)
    .order('is_captain', { ascending: false })
    .order('full_name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Player[];
}

export async function listPlayersByTeams(teamIds: string[]): Promise<Player[]> {
  if (teamIds.length === 0) return [];
  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .select('*')
    .in('team_id', teamIds)
    .order('full_name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Player[];
}

export interface CreatePlayerInput {
  teamId: string;
  fullName: string;
  jerseyNumber?: number | null;
  battingStyle: BattingStyle;
  bowlingStyle?: string;
  role: PlayerRole;
  isCaptain: boolean;
  isWicketKeeper: boolean;
  photoUrl?: string;
}

export async function createPlayer(input: CreatePlayerInput): Promise<Player> {
  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .insert({
      team_id: input.teamId,
      full_name: input.fullName.trim(),
      jersey_number: input.jerseyNumber ?? null,
      batting_style: input.battingStyle,
      bowling_style: (input.bowlingStyle ?? 'none').trim(),
      role: input.role,
      is_captain: input.isCaptain,
      is_wicket_keeper: input.isWicketKeeper,
      photo_url: sanitizeHttpUrl(input.photoUrl),
    })
    .select()
    .single();
  if (error) throw error;
  return data as Player;
}

export async function deletePlayer(playerId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('players').delete().eq('id', playerId);
  if (error) throw error;
}
