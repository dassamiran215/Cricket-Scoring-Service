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

export function sanitizeTournamentBannerUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^\/?assets\/[a-zA-Z0-9_./-]+$/.test(trimmed)) {
    return trimmed.replace(/^\/+/, '');
  }
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 980_000) {
      throw new Error('Banner file is too large after compression. Use a smaller PNG/JPG/WebP.');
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
  throw new Error('Banner must be a valid https:// URL or uploaded PNG/JPG/WebP/SVG image.');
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
// IN-MEMORY STALE-WHILE-REVALIDATE CACHES & IN-FLIGHT DEDUP
// ----------------------------------------------------------------------------
const CACHE_TTL_MS = 25_000;

let cachedTournaments: { data: Tournament[]; ts: number } | null = null;
let inFlightTournaments: Promise<Tournament[]> | null = null;

let cachedTeams: { data: Team[]; ts: number } | null = null;
let inFlightTeams: Promise<Team[]> | null = null;

let cachedLogoMap: { data: Record<string, string>; ts: number } | null = null;
let inFlightLogoMap: Promise<Record<string, string>> | null = null;

const attemptedBackfillKeys = new Set<string>();

export function invalidateTournamentCache(): void {
  cachedTournaments = null;
}

export function invalidateTeamCache(): void {
  cachedTeams = null;
  cachedLogoMap = null;
}

async function getCurrentSessionUserId(client: ReturnType<typeof requireClient>): Promise<string | null> {
  const {
    data: { session },
  } = await client.auth.getSession();
  if (session?.user?.id) return session.user.id;
  const {
    data: { user },
  } = await client.auth.getUser().catch(() => ({ data: { user: null } }));
  return user?.id ?? null;
}

// ----------------------------------------------------------------------------
// TOURNAMENTS
// ----------------------------------------------------------------------------
export async function listTournaments(forceRefresh = false): Promise<Tournament[]> {
  if (!forceRefresh && cachedTournaments && Date.now() - cachedTournaments.ts < CACHE_TTL_MS) {
    return cachedTournaments.data;
  }
  if (!forceRefresh && inFlightTournaments) {
    return inFlightTournaments;
  }

  const client = requireClient();
  const req = (async () => {
    const { data, error } = await client
      .from('tournaments')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const rows = (data ?? []) as Tournament[];
    cachedTournaments = { data: rows, ts: Date.now() };
    return rows;
  })().finally(() => {
    inFlightTournaments = null;
  });

  inFlightTournaments = req;
  return req;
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
  bannerUrl?: string;
}

export async function createTournament(input: CreateTournamentInput): Promise<Tournament> {
  const client = requireClient();
  const userId = await getCurrentSessionUserId(client);

  const formatMode = input.formatMode ?? 'league';
  const safeBannerUrl =
    input.bannerUrl !== undefined ? sanitizeTournamentBannerUrl(input.bannerUrl) : undefined;
  const rulesJson: Record<string, unknown> = {
    ...(input.rulesSummary ? { notes: input.rulesSummary.trim() } : {}),
    formatMode,
    ...(safeBannerUrl !== undefined
      ? {
          ledDisplay: {
            tournamentBannerUrl: safeBannerUrl,
            tournamentBannerUpdatedAt: new Date().toISOString(),
          },
        }
      : {}),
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
      created_by: userId,
    })
    .select()
    .single();

  if (error) throw error;
  const created = data as Tournament;
  invalidateTournamentCache();
  return created;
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
  invalidateTournamentCache();
  return data as Tournament;
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('tournaments').delete().eq('id', tournamentId);
  if (error) throw error;
  invalidateTournamentCache();
}

// ----------------------------------------------------------------------------
// TEAMS & TOURNAMENT REGISTRATION
// ----------------------------------------------------------------------------
async function persistTeamLogoBackfills(
  updates: Array<{ id: string; logoUrl: string }>
): Promise<void> {
  const pending = updates.filter((u) => {
    const key = `${u.id}:${u.logoUrl}`;
    if (attemptedBackfillKeys.has(key)) return false;
    attemptedBackfillKeys.add(key);
    return true;
  });
  if (pending.length === 0) return;
  const client = getSupabaseClient();
  if (!client) return;
  await Promise.all(
    pending.map(async (item) => {
      try {
        await client.from('teams').update({ logo_url: item.logoUrl }).eq('id', item.id);
      } catch {
        // Non-fatal: viewers/scorers without UPDATE RLS still receive resolved logos in memory
      }
    })
  );
}

export async function resolveTeamLogosMap(
  forceRefresh = false
): Promise<Record<string, string>> {
  if (!forceRefresh && cachedLogoMap && Date.now() - cachedLogoMap.ts < CACHE_TTL_MS) {
    return cachedLogoMap.data;
  }
  if (!forceRefresh && inFlightLogoMap) {
    return inFlightLogoMap;
  }

  const client = requireClient();
  const req = (async () => {
    const { data, error } = await client
      .from('teams')
      .select('id, logo_url, created_at');
    if (error) throw error;
    const assigned = assignUniqueDefaultLogosToTeams((data ?? []) as TeamLogoAssignable[]);
    cachedLogoMap = { data: assigned.logoById, ts: Date.now() };
    void persistTeamLogoBackfills(assigned.backfillUpdates);
    return assigned.logoById;
  })().finally(() => {
    inFlightLogoMap = null;
  });

  inFlightLogoMap = req;
  return req;
}

export async function listTeams(forceRefresh = false): Promise<Team[]> {
  if (!forceRefresh && cachedTeams && Date.now() - cachedTeams.ts < CACHE_TTL_MS) {
    return cachedTeams.data;
  }
  if (!forceRefresh && inFlightTeams) {
    return inFlightTeams;
  }

  const client = requireClient();
  const req = (async () => {
    const { data, error } = await client
      .from('teams')
      .select('*')
      .order('name', { ascending: true });
    if (error) throw error;
    const assigned = assignUniqueDefaultLogosToTeams((data ?? []) as Team[]);
    const now = Date.now();
    cachedTeams = { data: assigned.teams, ts: now };
    cachedLogoMap = { data: assigned.logoById, ts: now };
    void persistTeamLogoBackfills(assigned.backfillUpdates);
    return assigned.teams;
  })().finally(() => {
    inFlightTeams = null;
  });

  inFlightTeams = req;
  return req;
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
  const userId = await getCurrentSessionUserId(client);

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
      void persistTeamLogoBackfills(assignedExisting.backfillUpdates);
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
      created_by: userId,
    })
    .select()
    .single();

  if (error) throw error;
  invalidateTeamCache();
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
  invalidateTeamCache();
  return data as Team;
}

export async function deleteTeam(teamId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('teams').delete().eq('id', teamId);
  if (error) throw error;
  invalidateTeamCache();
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
): Promise<TournamentTeam> {
  const client = requireClient();
  const normalizedGroup = groupName.trim() || 'Group A';
  const [{ data: ttData, error: ttError }, { error: ptError }] = await Promise.all([
    client
      .from('tournament_teams')
      .upsert(
        {
          tournament_id: tournamentId,
          team_id: teamId,
          group_name: normalizedGroup,
          is_active: true,
        },
        { onConflict: 'tournament_id,team_id' }
      )
      .select()
      .single(),
    client.from('tournament_points').upsert(
      {
        tournament_id: tournamentId,
        team_id: teamId,
        group_name: normalizedGroup,
      },
      { onConflict: 'tournament_id,team_id', ignoreDuplicates: true }
    ),
  ]);
  if (ttError) throw ttError;
  if (ptError) throw ptError;
  return ttData as TournamentTeam;
}

export async function removeTeamFromTournament(
  tournamentId: string,
  teamId: string
): Promise<void> {
  const client = requireClient();
  const [{ error }, { error: ptError }] = await Promise.all([
    client
      .from('tournament_teams')
      .delete()
      .eq('tournament_id', tournamentId)
      .eq('team_id', teamId),
    client
      .from('tournament_points')
      .delete()
      .eq('tournament_id', tournamentId)
      .eq('team_id', teamId),
  ]);
  if (error) throw error;
  if (ptError) throw ptError;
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
