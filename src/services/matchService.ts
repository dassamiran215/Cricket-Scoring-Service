import { parseKnockoutRules, serializeKnockoutRules } from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import type {
  Match,
  MatchFormat,
  MatchInnings,
  MatchStage,
  Team,
} from '../types/database';
import {
  broadcastLedConfig,
  parseTournamentLedConfig,
  persistTournamentLedConfig,
  type MatchIntroBannerState,
} from './publicDisplayService';
import { resolveTeamLogosMap } from './tournamentService';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

export interface MatchWithTeams extends Match {
  team_a: Team;
  team_b: Team;
  innings?: MatchInnings[];
}

export async function listMatchesByTournament(
  tournamentId: string
): Promise<MatchWithTeams[]> {
  const client = requireClient();
  const [{ data, error }, logoById] = await Promise.all([
    client
      .from('matches')
      .select(
        '*, team_a:teams!matches_team_a_id_fkey(*), team_b:teams!matches_team_b_id_fkey(*), innings:match_innings(*)'
      )
      .eq('tournament_id', tournamentId)
      .order('match_number', { ascending: true })
      .order('created_at', { ascending: true }),
    resolveTeamLogosMap().catch(() => ({} as Record<string, string>)),
  ]);

  if (error) throw error;
  return ((data ?? []) as MatchWithTeams[]).map((match) => ({
    ...match,
    team_a: match.team_a
      ? { ...match.team_a, logo_url: logoById[match.team_a.id] ?? match.team_a.logo_url ?? '' }
      : match.team_a,
    team_b: match.team_b
      ? { ...match.team_b, logo_url: logoById[match.team_b.id] ?? match.team_b.logo_url ?? '' }
      : match.team_b,
  }));
}

export interface CreateMatchFixtureInput {
  tournamentId: string;
  matchNumber: number;
  stage: MatchStage;
  venue: string;
  scheduledAt?: string;
  matchFormat: MatchFormat;
  oversPerInnings: number;
  maxOversPerBowler: number;
  playersPerSide: number;
  teamAId: string;
  teamBId: string;
  scorerId?: string | null;
}

export async function createMatchFixture(input: CreateMatchFixtureInput): Promise<Match> {
  const client = requireClient();
  if (input.teamAId === input.teamBId) {
    throw new Error('Team A and Team B must be different teams.');
  }

  const {
    data: { user },
  } = await client.auth.getUser();

  const { data, error } = await client
    .from('matches')
    .insert({
      tournament_id: input.tournamentId,
      match_number: input.matchNumber,
      stage: input.stage,
      venue: input.venue.trim(),
      scheduled_at: input.scheduledAt
        ? /^\d{4}-\d{2}-\d{2}$/.test(input.scheduledAt.trim())
          ? new Date(`${input.scheduledAt.trim()}T12:00:00Z`).toISOString()
          : new Date(input.scheduledAt).toISOString()
        : null,
      match_format: input.matchFormat,
      overs_per_innings: input.oversPerInnings,
      max_overs_per_bowler: input.maxOversPerBowler,
      players_per_side: input.playersPerSide,
      team_a_id: input.teamAId,
      team_b_id: input.teamBId,
      scorer_id: input.scorerId ?? null,
      status: 'scheduled',
      created_by: user?.id ?? null,
    })
    .select()
    .single();

  if (error) throw error;
  return data as Match;
}

export async function unlockMatchForAllScorers(matchId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('matches')
    .update({ scorer_id: null })
    .eq('id', matchId);
  if (error) throw error;
}

export async function unlockTournamentMatchesForScorers(tournamentId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('matches')
    .update({ scorer_id: null })
    .eq('tournament_id', tournamentId)
    .not('scorer_id', 'is', null);
  if (error) throw error;
}

export async function deleteMatchFixture(matchId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('matches').delete().eq('id', matchId);
  if (error) throw error;
}

export interface StartMatchSetupInput {
  match: MatchWithTeams | (Match & { team_a?: Team; team_b?: Team });
  oversPerInnings: number;
  maxOversPerBowler: number;
  playersPerSide: number;
  teamAPlayingXI: string[];
  teamBPlayingXI: string[];
  tossWinnerTeamId: string;
  tossDecision: 'bat' | 'bowl';
  openingStrikerId: string;
  openingNonStrikerId: string;
  openingBowlerId: string;
}

export async function saveMatchSetupAndStart(
  input: StartMatchSetupInput
): Promise<{ match: Match; innings: MatchInnings }> {
  const client = requireClient();
  const { match } = input;

  if (input.teamAPlayingXI.length < 2 || input.teamAPlayingXI.length > input.playersPerSide) {
    throw new Error(`Team A Playing XI must have between 2 and ${input.playersPerSide} players.`);
  }
  if (input.teamBPlayingXI.length < 2 || input.teamBPlayingXI.length > input.playersPerSide) {
    throw new Error(`Team B Playing XI must have between 2 and ${input.playersPerSide} players.`);
  }

  const battingFirstTeamId =
    input.tossDecision === 'bat'
      ? input.tossWinnerTeamId
      : input.tossWinnerTeamId === match.team_a_id
        ? match.team_b_id
        : match.team_a_id;

  const bowlingFirstTeamId =
    battingFirstTeamId === match.team_a_id ? match.team_b_id : match.team_a_id;

  const battingXI =
    battingFirstTeamId === match.team_a_id ? input.teamAPlayingXI : input.teamBPlayingXI;
  const bowlingXI =
    bowlingFirstTeamId === match.team_a_id ? input.teamAPlayingXI : input.teamBPlayingXI;

  if (
    !battingXI.includes(input.openingStrikerId) ||
    !battingXI.includes(input.openingNonStrikerId)
  ) {
    throw new Error('Opening batters must belong to the batting team Playing XI.');
  }
  if (input.openingStrikerId === input.openingNonStrikerId) {
    throw new Error('Opening striker and non-striker must be different players.');
  }
  if (!bowlingXI.includes(input.openingBowlerId)) {
    throw new Error('Opening bowler must belong to the bowling team Playing XI.');
  }

  const startedAtIso = new Date().toISOString();

  // 1. Update match metadata and start match (reset active_overlay_layout to live 'tv' HUD)
  const { data: updatedMatch, error: matchErr } = await client
    .from('matches')
    .update({
      overs_per_innings: input.oversPerInnings,
      max_overs_per_bowler: input.maxOversPerBowler,
      players_per_side: input.playersPerSide,
      team_a_playing_xi: input.teamAPlayingXI,
      team_b_playing_xi: input.teamBPlayingXI,
      toss_winner_team_id: input.tossWinnerTeamId,
      toss_decision: input.tossDecision,
      batting_first_team_id: battingFirstTeamId,
      current_innings_number: 1,
      active_overlay_layout: 'tv',
      status: 'live',
      started_at: startedAtIso,
    })
    .eq('id', match.id)
    .select()
    .single();

  if (matchErr) throw matchErr;

  // 2. Create or reset Innings 1
  const { data: innings, error: innErr } = await client
    .from('match_innings')
    .upsert(
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_number: 1,
        batting_team_id: battingFirstTeamId,
        bowling_team_id: bowlingFirstTeamId,
        total_runs: 0,
        wickets: 0,
        legal_balls: 0,
        extras_total: 0,
        extras_wides: 0,
        extras_no_balls: 0,
        extras_byes: 0,
        extras_leg_byes: 0,
        extras_penalty: 0,
        target_runs: null,
        striker_id: input.openingStrikerId,
        non_striker_id: input.openingNonStrikerId,
        current_bowler_id: input.openingBowlerId,
        is_completed: false,
        completion_reason: '',
      },
      { onConflict: 'match_id,innings_number' }
    )
    .select()
    .single();

  if (innErr) throw innErr;

  // 3. Seed opening batting & bowling scorecard rows
  const typedInnings = innings as MatchInnings;

  const { error: batErr } = await client.from('batting_scorecards').upsert(
    [
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInnings.id,
        player_id: input.openingStrikerId,
        batting_position: 1,
        is_on_strike: true,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInnings.id,
        player_id: input.openingNonStrikerId,
        batting_position: 2,
        is_on_strike: false,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
    ],
    { onConflict: 'innings_id,player_id' }
  );
  if (batErr) throw batErr;

  const { error: bowlErr } = await client.from('bowling_scorecards').upsert(
    {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: typedInnings.id,
      player_id: input.openingBowlerId,
      bowling_order: 1,
      is_current_bowler: true,
    },
    { onConflict: 'innings_id,player_id' }
  );
  if (bowlErr) throw bowlErr;

  // 4. Mark tournament live if it was upcoming, auto-switch Cast/Wheel LED screens to this match, and record events
  await client
    .from('tournaments')
    .update({ status: 'live' })
    .eq('id', match.tournament_id)
    .eq('status', 'upcoming');

  const teamAName = match.team_a?.name || 'Team A';
  const teamAShort = match.team_a?.short_code || 'TMA';
  const teamAColor = match.team_a?.primary_color || '#fbbf24';
  const teamBName = match.team_b?.name || 'Team B';
  const teamBShort = match.team_b?.short_code || 'TMB';
  const teamBColor = match.team_b?.primary_color || '#38bdf8';

  const tossWinnerName =
    input.tossWinnerTeamId === match.team_a_id ? teamAName : teamBName;
  const battingFirstName =
    battingFirstTeamId === match.team_a_id ? teamAName : teamBName;
  const bowlingFirstName =
    bowlingFirstTeamId === match.team_a_id ? teamAName : teamBName;

  let savedCfg = parseTournamentLedConfig(null);
  let introBannerPayload: MatchIntroBannerState | null = null;
  try {
    const [{ data: tRow }, logoById] = await Promise.all([
      client
        .from('tournaments')
        .select('rules_json')
        .eq('id', match.tournament_id)
        .single(),
      resolveTeamLogosMap().catch(() => ({} as Record<string, string>)),
    ]);
    const tRules = (tRow?.rules_json ?? null) as Record<string, unknown> | null;
    savedCfg = parseTournamentLedConfig(tRules);
    const koState = parseKnockoutRules(tRules);
    const stageLabel =
      match.stage === 'league' && koState.formatMode === 'knockout'
        ? 'ROUND 1'
        : match.stage.replace('_', ' ').toUpperCase();

    introBannerPayload = {
      matchId: match.id,
      matchNumber: match.match_number,
      stageLabel,
      teamAId: match.team_a_id,
      teamBId: match.team_b_id,
      teamAName,
      teamAShortCode: teamAShort,
      teamALogoUrl: logoById[match.team_a_id] ?? match.team_a?.logo_url ?? '',
      teamAColor,
      teamBName,
      teamBShortCode: teamBShort,
      teamBLogoUrl: logoById[match.team_b_id] ?? match.team_b?.logo_url ?? '',
      teamBColor,
      tossWinnerTeamId: input.tossWinnerTeamId,
      tossWinnerName,
      tossDecision: input.tossDecision,
      battingFirstTeamName: battingFirstName,
      bowlingFirstTeamName: bowlingFirstName,
      oversPerInnings: input.oversPerInnings,
      venue: match.venue || '',
      startedAt: startedAtIso,
    };

    if (koState.activeWheelDraw && koState.activeWheelDraw.status === 'completed') {
      const nextKo = { ...koState, activeWheelDraw: null };
      const { error: rpcErr } = await client.rpc('update_tournament_knockout_rules', {
        p_tournament_id: match.tournament_id,
        p_knockout: nextKo as unknown as Record<string, unknown>,
        p_format_mode: nextKo.formatMode,
      });
      if (rpcErr) {
        const nextRules = serializeKnockoutRules(tRules, nextKo);
        await client
          .from('tournaments')
          .update({ rules_json: nextRules })
          .eq('id', match.tournament_id);
      }
      const wheelChannel = client.channel(`knockout-wheel-${match.tournament_id}`);
      try {
        await wheelChannel.subscribe();
        await wheelChannel.send({
          type: 'broadcast',
          event: 'wheel_update',
          payload: { draw: null, updatedAt: Date.now() },
        });
      } catch {
        // Non-fatal broadcast
      } finally {
        await client.removeChannel(wheelChannel).catch(() => {});
      }
    }

    const startLedCfg = {
      screenType: savedCfg.screenType,
      scale: savedCfg.scale,
      soundEnabled: savedCfg.soundEnabled,
      soundVolume: savedCfg.soundVolume,
      sfxEnabled: savedCfg.sfxEnabled,
      sfxVolume: savedCfg.sfxVolume,
      brandLogoUrl: savedCfg.brandLogoUrl,
      layout: 'tv' as const,
      activeCastMatchId: match.id,
      activeCastUpdatedAt: startedAtIso,
      fromMatchStart: true,
      activeAd: null,
      activeAdUpdatedAt: startedAtIso,
      statusCast: false,
      statusCastUpdatedAt: startedAtIso,
      statsCastTab: null,
      statsCastUpdatedAt: startedAtIso,
      awardsCast: null,
      awardsCastUpdatedAt: startedAtIso,
      homeBannerCast: false,
      homeBannerCastUpdatedAt: startedAtIso,
      youtubeCast: null,
      youtubeCastUpdatedAt: startedAtIso,
      finalistsReveal: null,
      finalistsRevealUpdatedAt: startedAtIso,
      championCelebration: null,
      championCelebrationUpdatedAt: startedAtIso,
      matchIntroBanner: introBannerPayload,
      matchIntroBannerUpdatedAt: startedAtIso,
    };

    await Promise.all([
      broadcastLedConfig(match.tournament_id, startLedCfg),
      broadcastLedConfig(match.id, startLedCfg),
    ]).catch(() => {});

    await Promise.all([
      persistTournamentLedConfig(match.tournament_id, tRules, {
        activeCastMatchId: match.id,
        activeCastUpdatedAt: startedAtIso,
        activeAd: null,
        activeAdUpdatedAt: startedAtIso,
        statusCast: false,
        statusCastUpdatedAt: startedAtIso,
        statsCastTab: null,
        statsCastUpdatedAt: startedAtIso,
        awardsCast: null,
        awardsCastUpdatedAt: startedAtIso,
        homeBannerCast: false,
        homeBannerCastUpdatedAt: startedAtIso,
        youtubeCast: null,
        youtubeCastUpdatedAt: startedAtIso,
        finalistsReveal: null,
        finalistsRevealUpdatedAt: startedAtIso,
        championCelebration: null,
        championCelebrationUpdatedAt: startedAtIso,
        matchIntroBanner: introBannerPayload,
        matchIntroBannerUpdatedAt: startedAtIso,
      }).catch(() => null),
      client.from('match_events').insert([
        {
          tournament_id: match.tournament_id,
          match_id: match.id,
          innings_id: typedInnings.id,
          event_type: 'match_start',
          title: 'Match Started',
          subtitle: `${tossWinnerName} won toss & chose to ${input.tossDecision}`,
        },
        {
          tournament_id: match.tournament_id,
          match_id: match.id,
          innings_id: typedInnings.id,
          event_type: 'overlay_layout_change',
          title: 'Cast to Big Screen',
          subtitle: 'tv',
          payload: {
            castPin: true,
            fromMatchStart: true,
            layout: 'tv',
            screenType: savedCfg.screenType,
            scale: savedCfg.scale,
            soundEnabled: savedCfg.soundEnabled,
            soundVolume: savedCfg.soundVolume,
            sfxEnabled: savedCfg.sfxEnabled,
            sfxVolume: savedCfg.sfxVolume,
            pinnedAt: startedAtIso,
            adTakeover: false,
            activeAd: null,
            statusCast: false,
            statsCastTab: null,
            awardsCast: null,
            homeBannerCast: false,
            youtubeCast: null,
            finalistsReveal: null,
            championCelebration: null,
            matchIntroBanner: introBannerPayload,
            updatedAt: startedAtIso,
          },
        },
      ]),
    ]);
  } catch {
    introBannerPayload = {
      matchId: match.id,
      matchNumber: match.match_number,
      stageLabel: match.stage.replace('_', ' ').toUpperCase(),
      teamAId: match.team_a_id,
      teamBId: match.team_b_id,
      teamAName,
      teamAShortCode: teamAShort,
      teamALogoUrl: match.team_a?.logo_url ?? '',
      teamAColor,
      teamBName,
      teamBShortCode: teamBShort,
      teamBLogoUrl: match.team_b?.logo_url ?? '',
      teamBColor,
      tossWinnerTeamId: input.tossWinnerTeamId,
      tossWinnerName,
      tossDecision: input.tossDecision,
      battingFirstTeamName: battingFirstName,
      bowlingFirstTeamName: bowlingFirstName,
      oversPerInnings: input.oversPerInnings,
      venue: match.venue || '',
      startedAt: startedAtIso,
    };
    const fallbackCfg = {
      layout: 'tv' as const,
      activeCastMatchId: match.id,
      activeCastUpdatedAt: startedAtIso,
      fromMatchStart: true,
      activeAd: null,
      activeAdUpdatedAt: startedAtIso,
      statusCast: false,
      statusCastUpdatedAt: startedAtIso,
      statsCastTab: null,
      statsCastUpdatedAt: startedAtIso,
      awardsCast: null,
      awardsCastUpdatedAt: startedAtIso,
      homeBannerCast: false,
      homeBannerCastUpdatedAt: startedAtIso,
      youtubeCast: null,
      youtubeCastUpdatedAt: startedAtIso,
      finalistsReveal: null,
      finalistsRevealUpdatedAt: startedAtIso,
      championCelebration: null,
      championCelebrationUpdatedAt: startedAtIso,
      matchIntroBanner: introBannerPayload,
      matchIntroBannerUpdatedAt: startedAtIso,
    };
    await Promise.all([
      broadcastLedConfig(match.tournament_id, fallbackCfg),
      broadcastLedConfig(match.id, fallbackCfg),
    ]).catch(() => {});

    await client.from('match_events').insert([
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInnings.id,
        event_type: 'match_start',
        title: 'Match Started',
        subtitle: `${tossWinnerName} won toss & chose to ${input.tossDecision}`,
      },
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInnings.id,
        event_type: 'overlay_layout_change',
        title: 'Cast to Big Screen',
        subtitle: 'tv',
        payload: {
          castPin: true,
          fromMatchStart: true,
          layout: 'tv',
          pinnedAt: startedAtIso,
          adTakeover: false,
          activeAd: null,
          statusCast: false,
          statsCastTab: null,
          awardsCast: null,
          homeBannerCast: false,
          youtubeCast: null,
          finalistsReveal: null,
          championCelebration: null,
          matchIntroBanner: introBannerPayload,
          updatedAt: startedAtIso,
        },
      },
    ]);
  }

  return { match: updatedMatch as Match, innings: typedInnings };
}
