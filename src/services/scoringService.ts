import {
  computeMatchResult,
  computeNetRunRate,
  computeSuperOverResult,
  replayInnings,
  type ComputedInningsState,
  type DeliveryInput,
  type InningsRules,
  type PlayerMatchPerformanceInput,
} from '../engine/cricketEngine';
import { computeKnockoutProgress, isKnockoutTournament } from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import type {
  BattingScorecardRow,
  BowlingScorecardRow,
  Match,
  MatchDelivery,
  MatchEventType,
  MatchInnings,
  Player,
  Team,
  Tournament,
  WicketType,
} from '../types/database';
import { createFinalMatchFromSemiWinners } from './knockoutService';
import {
  broadcastChampionCelebration,
  type ChampionCelebrationState,
} from './publicDisplayService';
import { resolveTeamLogosMap } from './tournamentService';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

async function resolveAuthoritativeInningsRuns(
  client: ReturnType<typeof requireClient>,
  innings: MatchInnings
): Promise<number> {
  const [{ data: innRow }, { data: delRows }] = await Promise.all([
    client.from('match_innings').select('total_runs').eq('id', innings.id).maybeSingle(),
    client
      .from('match_deliveries')
      .select('total_runs')
      .eq('innings_id', innings.id)
      .eq('is_undone', false),
  ]);

  const activeDels = (delRows ?? []) as { total_runs: number | null }[];
  const dbRuns =
    typeof (innRow as { total_runs?: number } | null)?.total_runs === 'number'
      ? (innRow as { total_runs: number }).total_runs
      : null;

  if (activeDels.length > 0) {
    const delSum = activeDels.reduce((sum, d) => sum + (d.total_runs ?? 0), 0);
    if (dbRuns !== null && delSum !== dbRuns) {
      try {
        await client.from('match_innings').update({ total_runs: delSum }).eq('id', innings.id);
      } catch {
        // Ignore RLS write errors for read-only viewers
      }
    }
    return delSum;
  }

  return Math.max(dbRuns ?? 0, innings.total_runs);
}

export interface LiveMatchBundle {
  match: Match;
  tournament: Tournament;
  teamA: Team;
  teamB: Team;
  playersById: Record<string, Player>;
  teamAPlayers: Player[];
  teamBPlayers: Player[];
  inningsList: MatchInnings[];
  activeInnings: MatchInnings | null;
  deliveries: DeliveryInput[];
  rawDeliveries: MatchDelivery[];
}

export function dbDeliveryToInput(d: MatchDelivery): DeliveryInput {
  return {
    clientDeliveryId: d.client_delivery_id,
    sequenceNo: d.sequence_no,
    bowlerId: d.bowler_id,
    runsOffBat: d.runs_off_bat,
    extraType: d.extra_type,
    extraRuns: d.extra_runs,
    overthrowRuns: d.overthrow_runs,
    isBoundaryFour: d.is_boundary_four,
    isBoundarySix: d.is_boundary_six,
    isWicket: d.is_wicket,
    wicketType: d.wicket_type,
    dismissedPlayerId: d.dismissed_player_id,
    fielderId: d.fielder_id,
    newBatsmanId: d.new_batsman_id,
    isEdited: d.is_edited,
    isUndone: d.is_undone,
    notes: d.notes,
  };
}

export function buildInningsRules(
  tournament: Tournament,
  match: Match,
  innings: MatchInnings,
  activeDeliveries: DeliveryInput[]
): InningsRules {
  const firstBall = activeDeliveries
    .filter((d) => !d.isUndone)
    .slice()
    .sort((a, b) => a.sequenceNo - b.sequenceNo)[0];

  // If deliveries exist, recover exact opening striker/non-striker from raw DB or fall back to innings openers
  const openingStrikerId =
    (firstBall as (DeliveryInput & { _openingStrikerId?: string }) | undefined)?._openingStrikerId ||
    innings.striker_id ||
    '';
  const openingNonStrikerId =
    (firstBall as (DeliveryInput & { _openingNonStrikerId?: string }) | undefined)
      ?._openingNonStrikerId ||
    innings.non_striker_id ||
    '';
  const openingBowlerId = firstBall?.bowlerId || innings.current_bowler_id || '';

  const isSuperOver = innings.innings_number >= 3;

  return {
    totalOvers: isSuperOver ? 1 : match.overs_per_innings,
    maxOversPerBowler: isSuperOver ? 1 : match.max_overs_per_bowler,
    playersPerSide: match.players_per_side,
    maxWickets: isSuperOver ? 2 : Math.max(1, match.players_per_side - 1),
    wideRuns: tournament.wide_runs,
    noBallRuns: tournament.no_ball_runs,
    targetRuns: innings.target_runs,
    openingStrikerId,
    openingNonStrikerId,
    openingBowlerId,
  };
}

export async function loadLiveMatchBundle(matchId: string): Promise<LiveMatchBundle> {
  const client = requireClient();

  const { data: matchData, error: matchErr } = await client
    .from('matches')
    .select(
      '*, team_a:teams!matches_team_a_id_fkey(*), team_b:teams!matches_team_b_id_fkey(*), tournament:tournaments(*)'
    )
    .eq('id', matchId)
    .single();

  if (matchErr) throw matchErr;

  const matchRow = matchData as Match & {
    team_a: Team;
    team_b: Team;
    tournament: Tournament;
  };

  const [
    { data: playersData, error: playersErr },
    { data: inningsData, error: innErr },
    logoById,
  ] = await Promise.all([
    client
      .from('players')
      .select('*')
      .in('team_id', [matchRow.team_a_id, matchRow.team_b_id])
      .order('full_name', { ascending: true }),
    client
      .from('match_innings')
      .select('*')
      .eq('match_id', matchId)
      .order('innings_number', { ascending: true }),
    resolveTeamLogosMap().catch(() => ({} as Record<string, string>)),
  ]);

  if (playersErr) throw playersErr;
  if (innErr) throw innErr;

  if (matchRow.team_a) {
    matchRow.team_a = {
      ...matchRow.team_a,
      logo_url: logoById[matchRow.team_a.id] ?? matchRow.team_a.logo_url ?? '',
    };
  }
  if (matchRow.team_b) {
    matchRow.team_b = {
      ...matchRow.team_b,
      logo_url: logoById[matchRow.team_b.id] ?? matchRow.team_b.logo_url ?? '',
    };
  }

  const players = (playersData ?? []) as Player[];
  const playersById: Record<string, Player> = {};
  for (const p of players) {
    playersById[p.id] = p;
  }

  const inningsList = (inningsData ?? []) as MatchInnings[];
  const activeInnings =
    inningsList.find((i) => i.innings_number === matchRow.current_innings_number) ??
    inningsList[inningsList.length - 1] ??
    null;

  let rawDeliveries: MatchDelivery[] = [];
  if (activeInnings) {
    const { data: delData, error: delErr } = await client
      .from('match_deliveries')
      .select('*')
      .eq('innings_id', activeInnings.id)
      .order('sequence_no', { ascending: true })
      .order('created_at', { ascending: true });
    if (delErr) throw delErr;
    rawDeliveries = (delData ?? []) as MatchDelivery[];

    // Self-heal chase target_runs from the authoritative prior innings total (fixes stale targets)
    if (activeInnings.innings_number === 2 || activeInnings.innings_number === 4) {
      const baseInnNumber = activeInnings.innings_number === 2 ? 1 : 3;
      const baseInn = inningsList.find((i) => i.innings_number === baseInnNumber);
      if (baseInn) {
        const authoritativeBaseRuns = await resolveAuthoritativeInningsRuns(client, baseInn);
        baseInn.total_runs = authoritativeBaseRuns;
        const expectedTarget = authoritativeBaseRuns + 1;
        const activeRunsSum = rawDeliveries
          .filter((d) => !d.is_undone)
          .reduce((sum, d) => sum + (d.total_runs ?? 0), 0);
        const shouldReopen =
          activeInnings.is_completed &&
          activeInnings.completion_reason === 'target_achieved' &&
          activeRunsSum < expectedTarget &&
          matchRow.status !== 'completed';

        if (activeInnings.target_runs !== expectedTarget || shouldReopen) {
          activeInnings.target_runs = expectedTarget;
          if (shouldReopen) {
            activeInnings.is_completed = false;
            activeInnings.completion_reason = '';
          }
          try {
            await client
              .from('match_innings')
              .update({
                target_runs: expectedTarget,
                ...(shouldReopen ? { is_completed: false, completion_reason: '' } : {}),
              })
              .eq('id', activeInnings.id);
          } catch {
            // Ignore RLS write errors for read-only viewers
          }
        }
      }
    }
  }

  // Attach original ball #1 strikers onto first active delivery for deterministic replay on reload
  // and mark unresolved final wicket delivery so Step 2 (Select Next Batsman) resumes cleanly
  const activeRaw = rawDeliveries.filter((d) => !d.is_undone);
  const firstActiveRaw = activeRaw[0];
  const lastActiveRaw = activeRaw[activeRaw.length - 1];
  const deliveries: DeliveryInput[] = rawDeliveries.map((d) => {
    const mapped = dbDeliveryToInput(d);
    if (
      !activeInnings.is_completed &&
      lastActiveRaw &&
      d.id === lastActiveRaw.id &&
      d.is_wicket &&
      !d.new_batsman_id
    ) {
      mapped.pendingNewBatsman = true;
    }
    if (firstActiveRaw && d.id === firstActiveRaw.id) {
      return Object.assign(mapped, {
        _openingStrikerId: firstActiveRaw.striker_id,
        _openingNonStrikerId: firstActiveRaw.non_striker_id,
      });
    }
    return mapped;
  });

  return {
    match: matchRow,
    tournament: matchRow.tournament,
    teamA: matchRow.team_a,
    teamB: matchRow.team_b,
    playersById,
    teamAPlayers: players.filter((p) => p.team_id === matchRow.team_a_id),
    teamBPlayers: players.filter((p) => p.team_id === matchRow.team_b_id),
    inningsList,
    activeInnings,
    deliveries,
    rawDeliveries,
  };
}

function formatReadableDismissal(
  wicketType: WicketType | null,
  bowlerId: string | null,
  fielderId: string | null,
  playersById: Record<string, Player>
): string {
  if (!wicketType) return 'not out';
  const bName = bowlerId ? playersById[bowlerId]?.full_name ?? 'Bowler' : '';
  const fName = fielderId ? playersById[fielderId]?.full_name ?? 'Fielder' : '';
  switch (wicketType) {
    case 'bowled':
      return `b ${bName}`;
    case 'caught':
      return fielderId && bowlerId && fielderId === bowlerId
        ? `c & b ${bName}`
        : fName
          ? `c ${fName} b ${bName}`
          : `c sub b ${bName}`;
    case 'lbw':
      return `lbw b ${bName}`;
    case 'stumped':
      return fName ? `st ${fName} b ${bName}` : `st wk b ${bName}`;
    case 'hit_wicket':
      return `hit wicket b ${bName}`;
    case 'run_out':
      return fName ? `run out (${fName})` : 'run out';
    case 'retired_hurt':
      return 'retired hurt';
    case 'retired_out':
      return 'retired out';
    case 'obstructing_field':
      return 'obstructing the field';
    case 'timed_out':
      return 'timed out';
    default:
      return 'out';
  }
}

export async function syncComputedInningsToDb(params: {
  match: Match;
  innings: MatchInnings;
  state: ComputedInningsState;
  playersById: Record<string, Player>;
  pruneStaleRows?: boolean;
}): Promise<void> {
  const client = requireClient();
  const { match, innings, state, playersById, pruneStaleRows = false } = params;

  const battingRows = state.battingOrder.map((playerId) => {
    const b = state.batters[playerId];
    return {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      player_id: playerId,
      batting_position: b.battingPosition,
      runs: b.runs,
      balls_faced: b.ballsFaced,
      fours: b.fours,
      sixes: b.sixes,
      strike_rate: b.strikeRate,
      is_out: b.isOut,
      is_retired_hurt: b.isRetiredHurt,
      dismissal_type: b.dismissalType,
      dismissal_text: b.isOut || b.isRetiredHurt
        ? formatReadableDismissal(b.dismissalType, b.bowlerId, b.fielderId, playersById)
        : 'not out',
      bowler_id: b.bowlerId,
      fielder_id: b.fielderId,
      is_on_strike: b.isOnStrike,
      is_at_crease: b.isAtCrease,
    };
  });

  const bowlingRows = state.bowlingOrder.map((playerId) => {
    const bw = state.bowlers[playerId];
    return {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      player_id: playerId,
      bowling_order: bw.bowlingOrder,
      legal_balls: bw.legalBalls,
      overs_display: bw.oversDisplay,
      maidens: bw.maidens,
      runs_conceded: bw.runsConceded,
      wickets: bw.wickets,
      wides: bw.wides,
      no_balls: bw.noBalls,
      fours_conceded: bw.foursConceded,
      sixes_conceded: bw.sixesConceded,
      economy: bw.economy,
      is_current_bowler: bw.isCurrentBowler,
    };
  });

  const shouldSetBreak =
    state.isCompleted &&
    (match.current_innings_number === 1 || match.current_innings_number === 3) &&
    match.status === 'live';

  const [{ error: innErr }, { error: batErr }, { error: bowlErr }] = await Promise.all([
    client
      .from('match_innings')
      .update({
        total_runs: state.totalRuns,
        wickets: state.wickets,
        legal_balls: state.legalBalls,
        extras_total: state.extrasTotal,
        extras_wides: state.extrasWides,
        extras_no_balls: state.extrasNoBalls,
        extras_byes: state.extrasByes,
        extras_leg_byes: state.extrasLegByes,
        extras_penalty: state.extrasPenalty,
        striker_id: state.strikerId,
        non_striker_id: state.nonStrikerId,
        current_bowler_id: state.currentBowlerId,
        is_completed: state.isCompleted,
        completion_reason: state.completionReason,
      })
      .eq('id', innings.id),
    battingRows.length > 0
      ? client
          .from('batting_scorecards')
          .upsert(battingRows, { onConflict: 'innings_id,player_id' })
      : Promise.resolve({ error: null }),
    bowlingRows.length > 0
      ? client
          .from('bowling_scorecards')
          .upsert(bowlingRows, { onConflict: 'innings_id,player_id' })
      : Promise.resolve({ error: null }),
    shouldSetBreak
      ? client.from('matches').update({ status: 'innings_break' }).eq('id', match.id)
      : Promise.resolve({ error: null }),
  ]);

  if (innErr) throw innErr;
  if (batErr) throw batErr;
  if (bowlErr) throw bowlErr;

  if (pruneStaleRows) {
    const [{ data: existingBatRows }, { data: existingBowlRows }] = await Promise.all([
      client.from('batting_scorecards').select('player_id').eq('innings_id', innings.id),
      client.from('bowling_scorecards').select('player_id').eq('innings_id', innings.id),
    ]);

    const staleBatIds = (existingBatRows ?? [])
      .map((r: { player_id: string }) => r.player_id)
      .filter((pid) => !state.batters[pid]);
    const staleBowlIds = (existingBowlRows ?? [])
      .map((r: { player_id: string }) => r.player_id)
      .filter((pid) => !state.bowlers[pid]);

    await Promise.all([
      staleBatIds.length > 0
        ? client
            .from('batting_scorecards')
            .delete()
            .eq('innings_id', innings.id)
            .in('player_id', staleBatIds)
        : Promise.resolve({ error: null }),
      staleBowlIds.length > 0
        ? client
            .from('bowling_scorecards')
            .delete()
            .eq('innings_id', innings.id)
            .in('player_id', staleBowlIds)
        : Promise.resolve({ error: null }),
    ]);
  }
}

export async function recordDeliveryInDb(params: {
  tournament: Tournament;
  match: Match;
  innings: MatchInnings;
  rules: InningsRules;
  priorDeliveries: DeliveryInput[];
  newDelivery: DeliveryInput;
  playersById: Record<string, Player>;
}): Promise<{ state: ComputedInningsState; updatedDeliveries: DeliveryInput[] }> {
  const client = requireClient();
  const { match, innings, rules, priorDeliveries, newDelivery, playersById } = params;

  const updatedDeliveries = [...priorDeliveries, newDelivery];
  const state = replayInnings(rules, updatedDeliveries);
  const computed = state.deliveries[state.deliveries.length - 1];
  const firstComputed = state.deliveries[0];
  if (firstComputed) {
    const firstActiveIdx = updatedDeliveries.findIndex((d) => !d.isUndone);
    if (firstActiveIdx >= 0) {
      updatedDeliveries[firstActiveIdx] = Object.assign({ ...updatedDeliveries[firstActiveIdx] }, {
        _openingStrikerId: firstComputed.strikerId,
        _openingNonStrikerId: firstComputed.nonStrikerId,
      });
    }
  }

  const {
    data: { session },
  } = await client.auth.getSession();
  const user = session?.user ?? null;

  const { error: insertErr } = await client.from('match_deliveries').upsert(
    {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      client_delivery_id: computed.clientDeliveryId,
      sequence_no: computed.sequenceNo,
      over_number: computed.overNumber,
      ball_in_over: computed.ballInOver,
      is_legal_delivery: computed.isLegalDelivery,
      striker_id: computed.strikerId,
      non_striker_id: computed.nonStrikerId,
      bowler_id: computed.bowlerId,
      runs_off_bat: computed.runsOffBat,
      extra_type: computed.extraType,
      extra_runs: computed.extraRuns,
      overthrow_runs: computed.overthrowRuns,
      total_runs: computed.totalRuns,
      is_boundary_four: computed.isBoundaryFour,
      is_boundary_six: computed.isBoundarySix,
      is_wicket: computed.isWicket,
      wicket_type: computed.wicketType,
      dismissed_player_id: computed.dismissedPlayerId,
      fielder_id: computed.fielderId,
      new_batsman_id: computed.newBatsmanId,
      strike_rotated: computed.strikeRotated,
      is_edited: false,
      is_undone: false,
      notes: newDelivery.notes ?? '',
      created_by: user?.id ?? null,
    },
    { onConflict: 'innings_id,client_delivery_id' }
  );

  if (insertErr) throw insertErr;

  // Emit overlay/timeline match events for boundaries, wickets, milestones, and over completion
  const eventsToInsert: {
    tournament_id: string;
    match_id: string;
    innings_id: string;
    event_type: MatchEventType;
    title: string;
    subtitle: string;
    payload: Record<string, unknown>;
  }[] = [];

  const strikerName = playersById[computed.strikerId]?.full_name ?? 'Batter';
  const bowlerName = playersById[computed.bowlerId]?.full_name ?? 'Bowler';

  if (computed.isBoundarySix) {
    eventsToInsert.push({
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      event_type: 'six',
      title: 'SIX!',
      subtitle: `${strikerName} launches ${bowlerName} for 6`,
      payload: { playerId: computed.strikerId, runs: 6 },
    });
  } else if (computed.isBoundaryFour) {
    eventsToInsert.push({
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      event_type: 'four',
      title: 'FOUR!',
      subtitle: `${strikerName} drives for 4`,
      payload: { playerId: computed.strikerId, runs: 4 },
    });
  }

  if (computed.isWicket && computed.wicketType) {
    const dismissedName = computed.dismissedPlayerId
      ? playersById[computed.dismissedPlayerId]?.full_name ?? 'Batter'
      : strikerName;
    const evtType: MatchEventType =
      computed.wicketType === 'retired_hurt'
        ? 'retired_hurt'
        : computed.wicketType === 'retired_out'
          ? 'retired_out'
          : 'wicket';
    eventsToInsert.push({
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      event_type: evtType,
      title:
        computed.wicketType === 'retired_hurt'
          ? 'RETIRED HURT'
          : computed.wicketType === 'retired_out'
            ? 'RETIRED OUT'
            : 'WICKET!',
      subtitle: `${dismissedName} · ${formatReadableDismissal(
        computed.wicketType,
        computed.bowlerId,
        computed.fielderId,
        playersById
      )}`,
      payload: { dismissedPlayerId: computed.dismissedPlayerId, wicketType: computed.wicketType },
    });
  }

  // Batter 50 / 100 milestone check
  const batterAfter = state.batters[computed.strikerId];
  const prevRuns = batterAfter ? batterAfter.runs - computed.runsOffBat : 0;
  if (batterAfter) {
    if (prevRuns < 50 && batterAfter.runs >= 50 && batterAfter.runs < 100) {
      eventsToInsert.push({
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: innings.id,
        event_type: 'milestone_50',
        title: 'FIFTY!',
        subtitle: `${strikerName} reaches ${batterAfter.runs} (${batterAfter.ballsFaced})`,
        payload: { playerId: computed.strikerId, runs: batterAfter.runs },
      });
    } else if (prevRuns < 100 && batterAfter.runs >= 100) {
      eventsToInsert.push({
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: innings.id,
        event_type: 'milestone_100',
        title: 'CENTURY!',
        subtitle: `${strikerName} reaches ${batterAfter.runs} (${batterAfter.ballsFaced})`,
        payload: { playerId: computed.strikerId, runs: batterAfter.runs },
      });
    }
  }

  if (state.isCompleted) {
    eventsToInsert.push({
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: innings.id,
      event_type: 'innings_end',
      title: 'Innings Complete',
      subtitle: `${state.totalRuns}/${state.wickets} (${state.oversDisplay})`,
      payload: { reason: state.completionReason },
    });
  }

  await Promise.all([
    syncComputedInningsToDb({ match, innings, state, playersById }),
    eventsToInsert.length > 0
      ? client.from('match_events').insert(eventsToInsert)
      : Promise.resolve({ error: null }),
  ]);

  return { state, updatedDeliveries };
}

export async function assignNewBatsmanInDb(params: {
  match: Match;
  innings: MatchInnings;
  rules: InningsRules;
  deliveries: DeliveryInput[];
  newBatsmanId: string;
  playersById: Record<string, Player>;
}): Promise<{ state: ComputedInningsState; updatedDeliveries: DeliveryInput[] }> {
  const client = requireClient();
  const { match, innings, rules, deliveries, newBatsmanId, playersById } = params;

  const target = [...deliveries]
    .filter((d) => !d.isUndone && d.isWicket && !d.newBatsmanId)
    .sort((a, b) => b.sequenceNo - a.sequenceNo)[0];

  if (!target) {
    throw new Error('No pending dismissal waiting for incoming batsman.');
  }

  const updatedDeliveries = deliveries.map((d) =>
    d.clientDeliveryId === target.clientDeliveryId
      ? { ...d, newBatsmanId, pendingNewBatsman: false }
      : d
  );

  const state = replayInnings(rules, updatedDeliveries);
  const firstComputed = state.deliveries[0];
  if (firstComputed) {
    const firstActiveIdx = updatedDeliveries.findIndex((d) => !d.isUndone);
    if (firstActiveIdx >= 0) {
      updatedDeliveries[firstActiveIdx] = Object.assign({ ...updatedDeliveries[firstActiveIdx] }, {
        _openingStrikerId: firstComputed.strikerId,
        _openingNonStrikerId: firstComputed.nonStrikerId,
      });
    }
  }

  const { error: updateErr } = await client
    .from('match_deliveries')
    .update({ new_batsman_id: newBatsmanId })
    .eq('innings_id', innings.id)
    .eq('client_delivery_id', target.clientDeliveryId);

  if (updateErr) throw updateErr;

  await syncComputedInningsToDb({ match, innings, state, playersById });

  return { state, updatedDeliveries };
}

export async function undoLastDeliveryInDb(params: {
  match: Match;
  innings: MatchInnings;
  rules: InningsRules;
  deliveries: DeliveryInput[];
  playersById: Record<string, Player>;
}): Promise<{ state: ComputedInningsState; updatedDeliveries: DeliveryInput[] }> {
  const client = requireClient();
  const { match, innings, rules, deliveries, playersById } = params;

  const active = deliveries
    .filter((d) => !d.isUndone)
    .slice()
    .sort((a, b) => a.sequenceNo - b.sequenceNo);

  if (active.length === 0) {
    return { state: replayInnings(rules, deliveries), updatedDeliveries: deliveries };
  }

  const last = active[active.length - 1];
  const { error } = await client
    .from('match_deliveries')
    .update({ is_undone: true })
    .eq('innings_id', innings.id)
    .eq('client_delivery_id', last.clientDeliveryId);

  if (error) throw error;

  const updatedDeliveries = deliveries.map((d) =>
    d.clientDeliveryId === last.clientDeliveryId ? { ...d, isUndone: true } : d
  );

  const state = replayInnings(rules, updatedDeliveries);

  // If match was in innings_break and innings is no longer completed after undo, return to live
  await Promise.all([
    !state.isCompleted && match.status === 'innings_break'
      ? client.from('matches').update({ status: 'live' }).eq('id', match.id)
      : Promise.resolve({ error: null }),
    syncComputedInningsToDb({ match, innings, state, playersById, pruneStaleRows: true }),
  ]);
  return { state, updatedDeliveries };
}

export async function editDeliveryInDb(params: {
  match: Match;
  innings: MatchInnings;
  rules: InningsRules;
  deliveries: DeliveryInput[];
  sequenceNo: number;
  patch: Partial<DeliveryInput>;
  playersById: Record<string, Player>;
}): Promise<{ state: ComputedInningsState; updatedDeliveries: DeliveryInput[] }> {
  const client = requireClient();
  const { match, innings, rules, deliveries, sequenceNo, patch, playersById } = params;

  const updatedDeliveries = deliveries.map((d) =>
    d.sequenceNo === sequenceNo && !d.isUndone
      ? { ...d, ...patch, isEdited: true }
      : d
  );

  const state = replayInnings(rules, updatedDeliveries);
  const targetComputed = state.deliveries.find((d) => d.sequenceNo === sequenceNo);
  if (!targetComputed) {
    throw new Error(`Delivery seq ${sequenceNo} not found.`);
  }

  // Update all replayed deliveries in parallel alongside syncing innings scorecards
  const deliveryUpdateResults = await Promise.all([
    ...state.deliveries.map((cd) =>
      client
        .from('match_deliveries')
        .update({
          over_number: cd.overNumber,
          ball_in_over: cd.ballInOver,
          is_legal_delivery: cd.isLegalDelivery,
          striker_id: cd.strikerId,
          non_striker_id: cd.nonStrikerId,
          bowler_id: cd.bowlerId,
          runs_off_bat: cd.runsOffBat,
          extra_type: cd.extraType,
          extra_runs: cd.extraRuns,
          overthrow_runs: cd.overthrowRuns,
          total_runs: cd.totalRuns,
          is_boundary_four: cd.isBoundaryFour,
          is_boundary_six: cd.isBoundarySix,
          is_wicket: cd.isWicket,
          wicket_type: cd.wicketType,
          dismissed_player_id: cd.dismissedPlayerId,
          fielder_id: cd.fielderId,
          new_batsman_id: cd.newBatsmanId,
          strike_rotated: cd.strikeRotated,
          is_edited: cd.sequenceNo === sequenceNo ? true : cd.isEdited,
        })
        .eq('innings_id', innings.id)
        .eq('client_delivery_id', cd.clientDeliveryId)
    ),
    syncComputedInningsToDb({ match, innings, state, playersById, pruneStaleRows: true }),
  ]);

  for (const res of deliveryUpdateResults) {
    if (res && 'error' in res && res.error) throw res.error;
  }

  return { state, updatedDeliveries };
}

export async function endInningsManually(params: {
  match: Match;
  innings: MatchInnings;
  state: ComputedInningsState;
}): Promise<void> {
  const client = requireClient();
  const { match, innings, state } = params;

  const { error } = await client
    .from('match_innings')
    .update({
      is_completed: true,
      completion_reason: state.completionReason || 'declared',
    })
    .eq('id', innings.id);
  if (error) throw error;

  if (match.current_innings_number === 1 || match.current_innings_number === 3) {
    await client.from('matches').update({ status: 'innings_break' }).eq('id', match.id);
  }
}

export async function startSecondInnings(params: {
  match: Match;
  firstInnings: MatchInnings;
  openingStrikerId: string;
  openingNonStrikerId: string;
  openingBowlerId: string;
}): Promise<MatchInnings> {
  const client = requireClient();
  const { match, firstInnings, openingStrikerId, openingNonStrikerId, openingBowlerId } = params;

  if (openingStrikerId === openingNonStrikerId) {
    throw new Error('Opening striker and non-striker must be different players.');
  }

  const battingTeamId = firstInnings.bowling_team_id;
  const bowlingTeamId = firstInnings.batting_team_id;
  const authoritativeFirstInningsRuns = await resolveAuthoritativeInningsRuns(client, firstInnings);
  const targetRuns = authoritativeFirstInningsRuns + 1;

  const { data: inn2, error: innErr } = await client
    .from('match_innings')
    .upsert(
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_number: 2,
        batting_team_id: battingTeamId,
        bowling_team_id: bowlingTeamId,
        total_runs: 0,
        wickets: 0,
        legal_balls: 0,
        extras_total: 0,
        extras_wides: 0,
        extras_no_balls: 0,
        extras_byes: 0,
        extras_leg_byes: 0,
        extras_penalty: 0,
        target_runs: targetRuns,
        striker_id: openingStrikerId,
        non_striker_id: openingNonStrikerId,
        current_bowler_id: openingBowlerId,
        is_completed: false,
        completion_reason: '',
      },
      { onConflict: 'match_id,innings_number' }
    )
    .select()
    .single();

  if (innErr) throw innErr;

  const typedInn2 = inn2 as MatchInnings;

  await client.from('batting_scorecards').upsert(
    [
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInn2.id,
        player_id: openingStrikerId,
        batting_position: 1,
        is_on_strike: true,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInn2.id,
        player_id: openingNonStrikerId,
        batting_position: 2,
        is_on_strike: false,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
    ],
    { onConflict: 'innings_id,player_id' }
  );

  await client.from('bowling_scorecards').upsert(
    {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: typedInn2.id,
      player_id: openingBowlerId,
      bowling_order: 1,
      is_current_bowler: true,
    },
    { onConflict: 'innings_id,player_id' }
  );

  const { error: matchErr } = await client
    .from('matches')
    .update({
      current_innings_number: 2,
      status: 'live',
    })
    .eq('id', match.id);
  if (matchErr) throw matchErr;

  await client.from('match_events').insert({
    tournament_id: match.tournament_id,
    match_id: match.id,
    innings_id: typedInn2.id,
    event_type: 'innings_start',
    title: '2nd Innings Started',
    subtitle: `Target: ${targetRuns} runs`,
    payload: { targetRuns },
  });

  return typedInn2;
}

export async function startSuperOverInnings1(params: {
  match: Match;
  firstInnings: MatchInnings;
  secondInnings: MatchInnings;
  openingStrikerId: string;
  openingNonStrikerId: string;
  openingBowlerId: string;
}): Promise<MatchInnings> {
  const client = requireClient();
  const { match, secondInnings, openingStrikerId, openingNonStrikerId, openingBowlerId } = params;

  if (openingStrikerId === openingNonStrikerId) {
    throw new Error('Opening striker and non-striker must be different players.');
  }

  // Official Super Over rule: team batting 2nd in the main match bats 1st in the Super Over
  const battingTeamId = secondInnings.batting_team_id;
  const bowlingTeamId = secondInnings.bowling_team_id;

  const { data: inn3, error: innErr } = await client
    .from('match_innings')
    .upsert(
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_number: 3,
        batting_team_id: battingTeamId,
        bowling_team_id: bowlingTeamId,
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
        striker_id: openingStrikerId,
        non_striker_id: openingNonStrikerId,
        current_bowler_id: openingBowlerId,
        is_completed: false,
        completion_reason: '',
      },
      { onConflict: 'match_id,innings_number' }
    )
    .select()
    .single();

  if (innErr) throw innErr;

  const typedInn3 = inn3 as MatchInnings;

  await client.from('batting_scorecards').upsert(
    [
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInn3.id,
        player_id: openingStrikerId,
        batting_position: 1,
        is_on_strike: true,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInn3.id,
        player_id: openingNonStrikerId,
        batting_position: 2,
        is_on_strike: false,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
    ],
    { onConflict: 'innings_id,player_id' }
  );

  await client.from('bowling_scorecards').upsert(
    {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: typedInn3.id,
      player_id: openingBowlerId,
      bowling_order: 1,
      is_current_bowler: true,
    },
    { onConflict: 'innings_id,player_id' }
  );

  const { error: matchErr } = await client
    .from('matches')
    .update({
      current_innings_number: 3,
      status: 'live',
    })
    .eq('id', match.id);
  if (matchErr) throw matchErr;

  await client.from('match_events').insert({
    tournament_id: match.tournament_id,
    match_id: match.id,
    innings_id: typedInn3.id,
    event_type: 'innings_start',
    title: 'SUPER OVER!',
    subtitle: '1 Over Tie-Breaker · 2 Wickets Max',
    payload: { superOver: true },
  });

  return typedInn3;
}

export async function startSuperOverInnings2(params: {
  match: Match;
  superOverInnings1: MatchInnings;
  openingStrikerId: string;
  openingNonStrikerId: string;
  openingBowlerId: string;
}): Promise<MatchInnings> {
  const client = requireClient();
  const { match, superOverInnings1, openingStrikerId, openingNonStrikerId, openingBowlerId } =
    params;

  if (openingStrikerId === openingNonStrikerId) {
    throw new Error('Opening striker and non-striker must be different players.');
  }

  const battingTeamId = superOverInnings1.bowling_team_id;
  const bowlingTeamId = superOverInnings1.batting_team_id;
  const authoritativeSo1Runs = await resolveAuthoritativeInningsRuns(client, superOverInnings1);
  const targetRuns = authoritativeSo1Runs + 1;

  const { data: inn4, error: innErr } = await client
    .from('match_innings')
    .upsert(
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_number: 4,
        batting_team_id: battingTeamId,
        bowling_team_id: bowlingTeamId,
        total_runs: 0,
        wickets: 0,
        legal_balls: 0,
        extras_total: 0,
        extras_wides: 0,
        extras_no_balls: 0,
        extras_byes: 0,
        extras_leg_byes: 0,
        extras_penalty: 0,
        target_runs: targetRuns,
        striker_id: openingStrikerId,
        non_striker_id: openingNonStrikerId,
        current_bowler_id: openingBowlerId,
        is_completed: false,
        completion_reason: '',
      },
      { onConflict: 'match_id,innings_number' }
    )
    .select()
    .single();

  if (innErr) throw innErr;

  const typedInn4 = inn4 as MatchInnings;

  await client.from('batting_scorecards').upsert(
    [
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInn4.id,
        player_id: openingStrikerId,
        batting_position: 1,
        is_on_strike: true,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
      {
        tournament_id: match.tournament_id,
        match_id: match.id,
        innings_id: typedInn4.id,
        player_id: openingNonStrikerId,
        batting_position: 2,
        is_on_strike: false,
        is_at_crease: true,
        dismissal_text: 'not out',
      },
    ],
    { onConflict: 'innings_id,player_id' }
  );

  await client.from('bowling_scorecards').upsert(
    {
      tournament_id: match.tournament_id,
      match_id: match.id,
      innings_id: typedInn4.id,
      player_id: openingBowlerId,
      bowling_order: 1,
      is_current_bowler: true,
    },
    { onConflict: 'innings_id,player_id' }
  );

  const { error: matchErr } = await client
    .from('matches')
    .update({
      current_innings_number: 4,
      status: 'live',
    })
    .eq('id', match.id);
  if (matchErr) throw matchErr;

  await client.from('match_events').insert({
    tournament_id: match.tournament_id,
    match_id: match.id,
    innings_id: typedInn4.id,
    event_type: 'innings_start',
    title: 'SUPER OVER CHASE',
    subtitle: `Target: ${targetRuns} runs off 6 balls`,
    payload: { targetRuns, superOver: true },
  });

  return typedInn4;
}

export async function finalizeMatchAndStandings(params: {
  tournament: Tournament;
  match: Match;
  teamA: Team;
  teamB: Team;
  inningsList: MatchInnings[];
  playerOfMatchId: string | null;
  tieBreakerWinnerId?: string | null;
  tieBreakerReason?: string;
}): Promise<void> {
  const client = requireClient();
  const {
    tournament,
    match,
    teamA,
    teamB,
    inningsList,
    playerOfMatchId,
    tieBreakerWinnerId,
    tieBreakerReason,
  } = params;

  const inn1 = inningsList.find((i) => i.innings_number === 1);
  const inn2 = inningsList.find((i) => i.innings_number === 2);
  const inn3 = inningsList.find((i) => i.innings_number === 3);
  const inn4 = inningsList.find((i) => i.innings_number === 4);

  if (!inn1 || !inn2) {
    throw new Error('Both innings must be recorded before declaring the match result.');
  }

  const getTeamName = (teamId: string) => (teamId === teamA.id ? teamA.name : teamB.name);

  const inn1Runs = await resolveAuthoritativeInningsRuns(client, inn1);
  const inn3Runs = inn3 ? await resolveAuthoritativeInningsRuns(client, inn3) : 0;

  const summary =
    inn3 && inn4
      ? computeSuperOverResult({
          team1Id: inn3.batting_team_id,
          team1Name: getTeamName(inn3.batting_team_id),
          team1Runs: inn3Runs,
          team2Id: inn4.batting_team_id,
          team2Name: getTeamName(inn4.batting_team_id),
          team2Runs: inn4.total_runs,
          tieBreakerWinnerId,
          tieBreakerReason,
        })
      : computeMatchResult({
          team1Id: inn1.batting_team_id,
          team1Name: getTeamName(inn1.batting_team_id),
          team1Runs: inn1Runs,
          team2Id: inn2.batting_team_id,
          team2Name: getTeamName(inn2.batting_team_id),
          team2Runs: inn2.total_runs,
          team2Wickets: inn2.wickets,
          playersPerSide: match.players_per_side,
        });

  const { error: matchErr } = await client
    .from('matches')
    .update({
      status: 'completed',
      winner_team_id: summary.winnerTeamId,
      result_type: summary.resultType,
      result_margin: summary.resultMargin,
      result_summary: summary.summaryText,
      player_of_match_id: playerOfMatchId,
      completed_at: new Date().toISOString(),
    })
    .eq('id', match.id);
  if (matchErr) throw matchErr;

  // Recompute tournament_points cleanly across all completed matches in this tournament
  await recomputeTournamentStandings(tournament);

  const isFinalChampion = match.stage === 'final' && Boolean(summary.winnerTeamId);
  const winningTeam =
    summary.winnerTeamId === teamA.id
      ? teamA
      : summary.winnerTeamId === teamB.id
        ? teamB
        : null;

  await client.from('match_events').insert({
    tournament_id: match.tournament_id,
    match_id: match.id,
    innings_id: (inn4 ?? inn2).id,
    event_type: 'match_end',
    title: isFinalChampion && winningTeam ? `${winningTeam.name} — Champions!` : 'Match Complete',
    subtitle: summary.summaryText,
    payload: {
      ...summary,
      isFinalChampion,
      championTeamId: isFinalChampion && winningTeam ? winningTeam.id : null,
      championTeamName: isFinalChampion && winningTeam ? winningTeam.name : null,
    },
  });

  if (isFinalChampion && winningTeam) {
    try {
      let potmName: string | null = null;
      if (playerOfMatchId) {
        const { data: pRow } = await client
          .from('players')
          .select('full_name')
          .eq('id', playerOfMatchId)
          .maybeSingle();
        potmName = (pRow as { full_name?: string } | null)?.full_name ?? null;
      }
      const logoById = await resolveTeamLogosMap().catch(() => ({} as Record<string, string>));
      const resolvedChampionLogo =
        logoById[winningTeam.id] ?? winningTeam.logo_url ?? '';
      const celebration: ChampionCelebrationState = {
        matchId: match.id,
        teamId: winningTeam.id,
        teamName: winningTeam.name,
        teamShortCode: winningTeam.short_code,
        teamLogoUrl: resolvedChampionLogo,
        teamColor: winningTeam.primary_color,
        resultSummary: summary.summaryText,
        playerOfMatchName: potmName,
        celebratedAt: new Date().toISOString(),
      };
      await broadcastChampionCelebration({
        tournamentId: tournament.id,
        celebration,
        rulesJson: tournament.rules_json,
      });
    } catch {
      // Non-fatal: match result already saved
    }
  } else if (isKnockoutTournament(tournament) && match.stage !== 'final') {
    try {
      const [{ data: freshT }, { data: ttRows }, { data: allMatchesRows }] = await Promise.all([
        client.from('tournaments').select('*').eq('id', tournament.id).single(),
        client
          .from('tournament_teams')
          .select('team:teams(*)')
          .eq('tournament_id', tournament.id),
        client
          .from('matches')
          .select('*')
          .eq('tournament_id', tournament.id)
          .order('match_number', { ascending: true }),
      ]);
      const freshTournament = (freshT as Tournament | null) ?? tournament;
      const enrolledTeams = ((ttRows ?? []) as unknown as { team: Team | null }[])
        .map((r) => r.team)
        .filter((t): t is Team => Boolean(t));
      const allMatches = (allMatchesRows ?? []) as Match[];
      const progress = computeKnockoutProgress({
        tournament: freshTournament,
        enrolledTeams,
        matches: allMatches,
      });
      if (
        (enrolledTeams.length > 2 || progress.rounds.some((r) => r.roundNumber > 1)) &&
        progress.isFinalAutoPair &&
        !allMatches.some((m) => m.stage === 'final')
      ) {
        await createFinalMatchFromSemiWinners({
          tournament: freshTournament,
          enrolledTeams,
          matches: allMatches,
        });
      }
    } catch {
      // Non-fatal: admin/scorer can still trigger from fixture panel
    }
  }
}

export async function recomputeTournamentStandings(tournament: Tournament): Promise<void> {
  const client = requireClient();

  const [{ data: ttData }, { data: matchesData }, { data: inningsData }] = await Promise.all([
    client
      .from('tournament_teams')
      .select('team_id, group_name')
      .eq('tournament_id', tournament.id),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', tournament.id)
      .eq('status', 'completed'),
    client
      .from('match_innings')
      .select('*')
      .eq('tournament_id', tournament.id),
  ]);

  const ttList = (ttData ?? []) as { team_id: string; group_name: string }[];
  const completedMatches = (matchesData ?? []) as Match[];
  const allInnings = (inningsData ?? []) as MatchInnings[];

  const statsMap = new Map<
    string,
    {
      group_name: string;
      matches_played: number;
      won: number;
      lost: number;
      tied: number;
      no_result: number;
      points: number;
      runs_scored: number;
      balls_faced: number;
      runs_conceded: number;
      balls_bowled: number;
    }
  >();

  for (const tt of ttList) {
    statsMap.set(tt.team_id, {
      group_name: tt.group_name || 'Group A',
      matches_played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      no_result: 0,
      points: 0,
      runs_scored: 0,
      balls_faced: 0,
      runs_conceded: 0,
      balls_bowled: 0,
    });
  }

  for (const m of completedMatches) {
    const teamAStat = statsMap.get(m.team_a_id);
    const teamBStat = statsMap.get(m.team_b_id);
    if (!teamAStat || !teamBStat) continue;

    teamAStat.matches_played += 1;
    teamBStat.matches_played += 1;

    if (m.result_type === 'tie') {
      teamAStat.tied += 1;
      teamBStat.tied += 1;
      teamAStat.points += tournament.points_tie;
      teamBStat.points += tournament.points_tie;
    } else if (m.result_type === 'no_result' || m.result_type === 'abandoned') {
      teamAStat.no_result += 1;
      teamBStat.no_result += 1;
      teamAStat.points += tournament.points_no_result;
      teamBStat.points += tournament.points_no_result;
    } else if (m.winner_team_id === m.team_a_id) {
      teamAStat.won += 1;
      teamBStat.lost += 1;
      teamAStat.points += tournament.points_win;
    } else if (m.winner_team_id === m.team_b_id) {
      teamBStat.won += 1;
      teamAStat.lost += 1;
      teamBStat.points += tournament.points_win;
    }

    // Official NRR rule: Super Overs do not count toward NRR; all-out counts full quota
    const matchInns = allInnings.filter((i) => i.match_id === m.id && i.innings_number <= 2);
    const quotaBalls = m.overs_per_innings * 6;
    const maxWickets = Math.max(1, m.players_per_side - 1);

    for (const inn of matchInns) {
      const batStat = statsMap.get(inn.batting_team_id);
      const bowlStat = statsMap.get(inn.bowling_team_id);
      const effectiveBalls = inn.wickets >= maxWickets ? quotaBalls : inn.legal_balls;
      if (batStat) {
        batStat.runs_scored += inn.total_runs;
        batStat.balls_faced += effectiveBalls;
      }
      if (bowlStat) {
        bowlStat.runs_conceded += inn.total_runs;
        bowlStat.balls_bowled += effectiveBalls;
      }
    }
  }

  const upsertRows = Array.from(statsMap.entries()).map(([teamId, s]) => ({
    tournament_id: tournament.id,
    team_id: teamId,
    ...s,
    net_run_rate: computeNetRunRate({
      runsScored: s.runs_scored,
      ballsFaced: s.balls_faced,
      runsConceded: s.runs_conceded,
      ballsBowled: s.balls_bowled,
    }),
  }));

  if (upsertRows.length > 0) {
    const { error } = await client
      .from('tournament_points')
      .upsert(upsertRows, { onConflict: 'tournament_id,team_id' });
    if (error) throw error;
  }
}

export async function loadMatchMotmPerformances(
  matchId: string,
  playersById: Record<string, Player>
): Promise<PlayerMatchPerformanceInput[]> {
  const client = requireClient();
  const [{ data: batRows, error: batErr }, { data: bowlRows, error: bowlErr }] = await Promise.all([
    client.from('batting_scorecards').select('*').eq('match_id', matchId),
    client.from('bowling_scorecards').select('*').eq('match_id', matchId),
  ]);

  if (batErr) throw batErr;
  if (bowlErr) throw bowlErr;

  const performances: PlayerMatchPerformanceInput[] = [];
  const fielderCounts = new Map<string, number>();

  for (const row of (batRows ?? []) as BattingScorecardRow[]) {
    if (row.fielder_id) {
      fielderCounts.set(row.fielder_id, (fielderCounts.get(row.fielder_id) ?? 0) + 1);
    }
    const played = row.balls_faced > 0 || row.runs > 0 || row.is_out || row.is_retired_hurt;
    if (!played) continue;
    const player = playersById[row.player_id];
    performances.push({
      playerId: row.player_id,
      teamId: player?.team_id ?? '',
      runs: row.runs,
      ballsFaced: row.balls_faced,
      fours: row.fours,
      sixes: row.sixes,
      isNotOut: !row.is_out,
    });
  }

  for (const row of (bowlRows ?? []) as BowlingScorecardRow[]) {
    const bowled = row.legal_balls > 0 || row.runs_conceded > 0 || row.wickets > 0;
    if (!bowled) continue;
    const player = playersById[row.player_id];
    performances.push({
      playerId: row.player_id,
      teamId: player?.team_id ?? '',
      wickets: row.wickets,
      maidens: row.maidens,
      legalBallsBowled: row.legal_balls,
      runsConceded: row.runs_conceded,
    });
  }

  for (const [fielderId, count] of fielderCounts.entries()) {
    const player = playersById[fielderId];
    performances.push({
      playerId: fielderId,
      teamId: player?.team_id ?? '',
      fieldingDismissals: count,
    });
  }

  return performances;
}
