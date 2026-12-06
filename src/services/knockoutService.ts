import {
  applyWheelSpinStep,
  computeKnockoutProgress,
  createInitialWheelDraw,
  parseKnockoutRules,
  serializeKnockoutRules,
  type KnockoutRulesState,
  type KnockoutWheelDrawState,
} from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import type { Match, Team, Tournament } from '../types/database';
import { createMatchFixture } from './matchService';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

export async function updateTournamentKnockoutState(
  tournament: Tournament,
  nextKnockout: KnockoutRulesState
): Promise<Tournament> {
  const client = requireClient();
  const nextRulesJson = serializeKnockoutRules(tournament.rules_json, nextKnockout);
  const { data, error } = await client
    .from('tournaments')
    .update({ rules_json: nextRulesJson })
    .eq('id', tournament.id)
    .select()
    .single();
  if (error) throw error;
  return data as Tournament;
}

export async function broadcastWheelDrawState(
  tournamentId: string,
  draw: KnockoutWheelDrawState | null
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const channel = client.channel(`knockout-wheel-${tournamentId}`);
  try {
    await channel.subscribe();
    await channel.send({
      type: 'broadcast',
      event: 'wheel_update',
      payload: { draw, updatedAt: Date.now() },
    });
  } catch {
    // Non-fatal; LED also polls rules_json as fallback
  } finally {
    await client.removeChannel(channel);
  }
}

export async function lockRound1AndOpenWheel(params: {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
}): Promise<Tournament> {
  const { tournament, enrolledTeams, matches } = params;
  const progress = computeKnockoutProgress({ tournament, enrolledTeams, matches });
  const r1 = progress.rounds[0];

  if (!progress.state.round1Locked && !progress.canLockRound1) {
    throw new Error(progress.lockRound1Reason || 'Round 1 cannot be locked yet.');
  }

  const nextRounds = [...progress.state.rounds];
  const r1ByeIds =
    progress.unpairedRound1TeamIds.length === 1 ? [progress.unpairedRound1TeamIds[0]] : [];

  const existingR1Idx = nextRounds.findIndex((r) => r.roundNumber === 1);
  const r1Record = {
    roundNumber: 1,
    name: r1.name,
    stage: r1.stage,
    byeTeamIds: Array.from(new Set([...r1.byeTeamIds, ...r1ByeIds])),
    matchIds: r1.matches.map((m) => m.id),
    locked: true,
  };
  if (existingR1Idx >= 0) {
    nextRounds[existingR1Idx] = r1Record;
  } else {
    nextRounds.unshift(r1Record);
  }

  const advancingPool = Array.from(
    new Set([...r1.advancingTeamIds, ...r1ByeIds])
  );

  const draw = createInitialWheelDraw({
    roundNumber: 2,
    poolTeamIds: advancingPool,
  });

  const updatedTournament = await updateTournamentKnockoutState(tournament, {
    ...progress.state,
    round1Locked: true,
    rounds: nextRounds,
    activeWheelDraw: draw,
  });
  await broadcastWheelDrawState(tournament.id, draw);
  return updatedTournament;
}

export async function openNextRoundWheel(params: {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
}): Promise<Tournament> {
  const { tournament, enrolledTeams, matches } = params;
  const progress = computeKnockoutProgress({ tournament, enrolledTeams, matches });

  if (!progress.state.round1Locked) {
    return lockRound1AndOpenWheel(params);
  }

  if (progress.state.activeWheelDraw && progress.state.activeWheelDraw.status !== 'completed') {
    await broadcastWheelDrawState(tournament.id, progress.state.activeWheelDraw);
    return tournament;
  }

  if (!progress.canStartNextDraw) {
    throw new Error(progress.nextDrawReason || 'Cannot start next round draw yet.');
  }

  const draw = createInitialWheelDraw({
    roundNumber: progress.nextRoundNumber,
    poolTeamIds: progress.advancingTeamIds,
  });

  const updatedTournament = await updateTournamentKnockoutState(tournament, {
    ...progress.state,
    activeWheelDraw: draw,
  });
  await broadcastWheelDrawState(tournament.id, draw);
  return updatedTournament;
}

export async function commitWheelSpinStep(params: {
  tournament: Tournament;
  matches: Match[];
  chosenIndex?: number;
}): Promise<{
  tournament: Tournament;
  draw: KnockoutWheelDrawState;
  createdMatch: Match | null;
  pickedTeamId: string;
  pickKind: 'bye' | 'team_a' | 'team_b';
}> {
  const { tournament, matches, chosenIndex } = params;
  const koState = parseKnockoutRules(tournament.rules_json);
  const currentDraw = koState.activeWheelDraw;

  if (!currentDraw) {
    throw new Error('No active lottery wheel draw found.');
  }

  const { nextDraw, completedPair, pickedTeamId, pickKind } = applyWheelSpinStep(
    currentDraw,
    chosenIndex
  );

  let createdMatch: Match | null = null;
  const nextRounds = [...koState.rounds];

  let targetRoundIdx = nextRounds.findIndex((r) => r.roundNumber === nextDraw.roundNumber);
  if (targetRoundIdx < 0) {
    nextRounds.push({
      roundNumber: nextDraw.roundNumber,
      name: nextDraw.roundName,
      stage: nextDraw.stage,
      byeTeamIds: [...nextDraw.byeTeamIds],
      matchIds: [],
      locked: true,
    });
    targetRoundIdx = nextRounds.length - 1;
  } else {
    nextRounds[targetRoundIdx] = {
      ...nextRounds[targetRoundIdx],
      byeTeamIds: [...nextDraw.byeTeamIds],
    };
  }

  if (completedPair) {
    const nextMatchNumber =
      matches.reduce((max, m) => Math.max(max, m.match_number), 0) + 1;
    createdMatch = await createMatchFixture({
      tournamentId: tournament.id,
      matchNumber: nextMatchNumber,
      stage: nextDraw.stage,
      venue: tournament.location || '',
      matchFormat: tournament.match_format,
      oversPerInnings: tournament.default_overs,
      maxOversPerBowler: tournament.default_max_overs_per_bowler,
      playersPerSide: tournament.players_per_side,
      teamAId: completedPair.teamAId,
      teamBId: completedPair.teamBId,
    });

    const lastIdx = nextDraw.pairedMatches.length - 1;
    nextDraw.pairedMatches = nextDraw.pairedMatches.map((p, i) =>
      i === lastIdx ? { ...p, matchId: createdMatch!.id } : p
    );
    nextRounds[targetRoundIdx] = {
      ...nextRounds[targetRoundIdx],
      matchIds: [...nextRounds[targetRoundIdx].matchIds, createdMatch.id],
    };
  }

  const updatedTournament = await updateTournamentKnockoutState(tournament, {
    ...koState,
    round1Locked: true,
    rounds: nextRounds,
    activeWheelDraw: nextDraw,
  });

  await broadcastWheelDrawState(tournament.id, nextDraw);

  return {
    tournament: updatedTournament,
    draw: nextDraw,
    createdMatch,
    pickedTeamId,
    pickKind,
  };
}

export async function closeActiveWheelDraw(tournament: Tournament): Promise<Tournament> {
  const koState = parseKnockoutRules(tournament.rules_json);
  const updatedTournament = await updateTournamentKnockoutState(tournament, {
    ...koState,
    activeWheelDraw: null,
  });
  await broadcastWheelDrawState(tournament.id, null);
  return updatedTournament;
}
