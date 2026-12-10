import {
  applyWheelSpinStep,
  computeKnockoutProgress,
  createInitialWheelDraw,
  parseKnockoutRules,
  serializeKnockoutRules,
  type KnockoutRulesState,
  type KnockoutWheelDrawState,
  type TournamentFormatMode,
} from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import type { Match, Team, Tournament } from '../types/database';
import { createMatchFixture } from './matchService';
import { broadcastFinalistsReveal } from './publicDisplayService';
import { resolveTeamLogosMap } from './tournamentService';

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

  const { data: rpcData, error: rpcError } = await client.rpc(
    'update_tournament_knockout_rules',
    {
      p_tournament_id: tournament.id,
      p_knockout: nextKnockout as unknown as Record<string, unknown>,
      p_format_mode: nextKnockout.formatMode,
    }
  );

  if (!rpcError && rpcData) {
    return rpcData as Tournament;
  }

  const rpcMissing =
    rpcError &&
    (rpcError.code === 'PGRST202' ||
      /update_tournament_knockout_rules/i.test(rpcError.message || ''));

  if (rpcError && !rpcMissing) {
    throw rpcError;
  }

  // Fallback for Admin if migration 006 has not been run yet
  let baseRules: Record<string, unknown> = tournament.rules_json ?? {};
  try {
    const { data: freshRow } = await client
      .from('tournaments')
      .select('rules_json')
      .eq('id', tournament.id)
      .single();
    if (freshRow?.rules_json && typeof freshRow.rules_json === 'object') {
      baseRules = freshRow.rules_json as Record<string, unknown>;
    }
  } catch {
    // use provided rules_json
  }

  const nextRulesJson = serializeKnockoutRules(baseRules, nextKnockout);
  const { data, error } = await client
    .from('tournaments')
    .update({ rules_json: nextRulesJson })
    .eq('id', tournament.id)
    .select()
    .single();
  if (error) {
    if (
      error.code === 'PGRST116' ||
      error.code === '42501' ||
      /row-level security|permission/i.test(error.message || '')
    ) {
      throw new Error(
        'Scorer knockout wheel access requires running SQL migration 006_scorer_knockout_wheel_access.sql in your Supabase SQL Editor.'
      );
    }
    throw error;
  }
  return data as Tournament;
}

export async function setTournamentFormatMode(
  tournament: Tournament,
  formatMode: TournamentFormatMode
): Promise<Tournament> {
  const current = parseKnockoutRules(tournament.rules_json);
  if (
    formatMode === 'league' &&
    (current.round1Locked || current.rounds.some((r) => r.roundNumber > 1) || current.activeWheelDraw)
  ) {
    throw new Error('Cannot switch back to League mode after Knockout Round 2 draws have started.');
  }
  const updated = await updateTournamentKnockoutState(tournament, {
    ...current,
    formatMode,
  });
  await broadcastWheelDrawState(tournament.id, updated ? parseKnockoutRules(updated.rules_json).activeWheelDraw : null);
  return updated;
}

export const WHEEL_SPIN_DURATION_MS = 10000;

export interface WheelSpinCommand {
  spinId: string;
  spinNonce: number;
  poolTeamIds: string[];
  chosenIndex: number;
  pickedTeamId: string;
  pickKind: 'bye' | 'team_a' | 'team_b';
  durationMs: number;
  startedAtMs: number;
}

type WheelSpinListener = (cmd: WheelSpinCommand) => void;

interface WheelSpinChannelEntry {
  channel: ReturnType<NonNullable<ReturnType<typeof getSupabaseClient>>['channel']>;
  listeners: Set<WheelSpinListener>;
  isSubscribed: boolean;
  readyWaiters: Array<() => void>;
}

const activeWheelSpinChannels = new Map<string, WheelSpinChannelEntry>();

function getOrCreateWheelSpinEntry(tournamentId: string): WheelSpinChannelEntry | null {
  const client = getSupabaseClient();
  if (!client) return null;
  let entry = activeWheelSpinChannels.get(tournamentId);
  if (entry) return entry;

  const listeners = new Set<WheelSpinListener>();
  const readyWaiters: Array<() => void> = [];
  const created: WheelSpinChannelEntry = {
    channel: client
      .channel(`knockout-wheel-spin-${tournamentId}`)
      .on('broadcast', { event: 'wheel_spin_start' }, (msg) => {
        const cmd = msg.payload as WheelSpinCommand | undefined;
        if (!cmd || !cmd.spinId || !Array.isArray(cmd.poolTeamIds)) return;
        for (const cb of created.listeners) {
          try {
            cb(cmd);
          } catch {
            // ignore listener errors
          }
        }
      }),
    listeners,
    isSubscribed: false,
    readyWaiters,
  };
  activeWheelSpinChannels.set(tournamentId, created);
  created.channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      created.isSubscribed = true;
      while (created.readyWaiters.length > 0) {
        const w = created.readyWaiters.shift();
        w?.();
      }
    }
  });
  entry = created;
  return entry;
}

export function subscribeWheelSpinStart(
  tournamentId: string,
  listener: WheelSpinListener
): () => void {
  const entry = getOrCreateWheelSpinEntry(tournamentId);
  entry?.listeners.add(listener);

  let bc: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      bc = new BroadcastChannel(`ssc-wheel-spin-${tournamentId}`);
      bc.onmessage = (ev) => {
        const cmd = ev.data as WheelSpinCommand | undefined;
        if (cmd?.spinId) listener(cmd);
      };
    } catch {
      bc = null;
    }
  }

  const storageKey = `ssc_wheel_spin_${tournamentId}`;
  const onStorage = (e: StorageEvent) => {
    if (e.key !== storageKey || !e.newValue) return;
    try {
      const cmd = JSON.parse(e.newValue) as WheelSpinCommand;
      if (cmd?.spinId) listener(cmd);
    } catch {
      // ignore malformed storage signal
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
    if (bc) {
      try {
        bc.close();
      } catch {
        // ignore close error
      }
    }
    const current = activeWheelSpinChannels.get(tournamentId);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      activeWheelSpinChannels.delete(tournamentId);
      const client = getSupabaseClient();
      if (client) {
        void client.removeChannel(current.channel);
      }
    }
  };
}

export async function broadcastWheelSpinStart(
  tournamentId: string,
  command: WheelSpinCommand
): Promise<void> {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const bc = new BroadcastChannel(`ssc-wheel-spin-${tournamentId}`);
      bc.postMessage(command);
      bc.close();
    } catch {
      // ignore BroadcastChannel failures
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`ssc_wheel_spin_${tournamentId}`, JSON.stringify(command));
    } catch {
      // ignore storage quota errors
    }
  }

  const entry = getOrCreateWheelSpinEntry(tournamentId);
  if (!entry) return;
  if (!entry.isSubscribed) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 450);
      entry.readyWaiters.push(() => {
        window.clearTimeout(timer);
        resolve();
      });
    });
  }
  try {
    await entry.channel.send({
      type: 'broadcast',
      event: 'wheel_spin_start',
      payload: command,
    });
  } catch {
    // Non-fatal
  }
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

export async function createFinalMatchFromSemiWinners(params: {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
}): Promise<{
  tournament: Tournament;
  finalMatch: Match;
  teamA: Team | null;
  teamB: Team | null;
}> {
  const { tournament, enrolledTeams, matches } = params;
  const progress = computeKnockoutProgress({ tournament, enrolledTeams, matches });
  const existingFinal = matches.find((m) => m.stage === 'final') ?? null;

  if (existingFinal) {
    let updatedTournament = tournament;
    if (progress.state.activeWheelDraw) {
      updatedTournament = await updateTournamentKnockoutState(tournament, {
        ...progress.state,
        round1Locked: true,
        activeWheelDraw: null,
      });
      await broadcastWheelDrawState(tournament.id, null);
    }
    const logoById = await resolveTeamLogosMap().catch(() => ({} as Record<string, string>));
    const rawTeamA = enrolledTeams.find((t) => t.id === existingFinal.team_a_id) ?? null;
    const rawTeamB = enrolledTeams.find((t) => t.id === existingFinal.team_b_id) ?? null;
    const teamA = rawTeamA
      ? { ...rawTeamA, logo_url: logoById[rawTeamA.id] ?? rawTeamA.logo_url ?? '' }
      : null;
    const teamB = rawTeamB
      ? { ...rawTeamB, logo_url: logoById[rawTeamB.id] ?? rawTeamB.logo_url ?? '' }
      : null;
    if (teamA && teamB && existingFinal.status === 'scheduled') {
      await broadcastFinalistsReveal({
        tournamentId: tournament.id,
        finalists: {
          matchId: existingFinal.id,
          matchNumber: existingFinal.match_number,
          teamAId: teamA.id,
          teamAName: teamA.name,
          teamAShortCode: teamA.short_code,
          teamALogoUrl: teamA.logo_url ?? '',
          teamAColor: teamA.primary_color,
          teamBId: teamB.id,
          teamBName: teamB.name,
          teamBShortCode: teamB.short_code,
          teamBLogoUrl: teamB.logo_url ?? '',
          teamBColor: teamB.primary_color,
          announcedAt: new Date().toISOString(),
        },
        rulesJson: updatedTournament.rules_json,
      }).catch(() => {});
    }
    return { tournament: updatedTournament, finalMatch: existingFinal, teamA, teamB };
  }

  const finalistPool =
    progress.advancingTeamIds.length === 2
      ? progress.advancingTeamIds
      : progress.state.activeWheelDraw?.stage === 'final' &&
          progress.state.activeWheelDraw.poolTeamIds.length === 2
        ? progress.state.activeWheelDraw.poolTeamIds
        : [];

  if (finalistPool.length !== 2) {
    throw new Error('Two Semi-Final winners are required before scheduling the Final match.');
  }

  const [teamAId, teamBId] = finalistPool;
  const r1 = progress.rounds[0];
  const nextRounds = [...progress.state.rounds];

  if (!progress.state.round1Locked && r1) {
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
  }

  const nextMatchNumber =
    matches.reduce((max, m) => Math.max(max, m.match_number), 0) + 1;

  const createdMatch = await createMatchFixture({
    tournamentId: tournament.id,
    matchNumber: nextMatchNumber,
    stage: 'final',
    venue: tournament.location || '',
    matchFormat: tournament.match_format,
    oversPerInnings: tournament.default_overs,
    maxOversPerBowler: tournament.default_max_overs_per_bowler,
    playersPerSide: tournament.players_per_side,
    teamAId,
    teamBId,
  });

  const highestRoundNum = nextRounds.reduce((mx, r) => Math.max(mx, r.roundNumber), 1);
  const existingFinalRoundIdx = nextRounds.findIndex(
    (r) => r.roundNumber > 1 && r.stage === 'final'
  );
  const finalRoundNum =
    existingFinalRoundIdx >= 0
      ? nextRounds[existingFinalRoundIdx].roundNumber
      : Math.max(progress.nextRoundNumber || highestRoundNum + 1, 2);

  const finalRoundRecord = {
    roundNumber: finalRoundNum,
    name: 'Final',
    stage: 'final' as const,
    byeTeamIds: [],
    matchIds: [createdMatch.id],
    locked: true,
  };
  if (existingFinalRoundIdx >= 0) {
    nextRounds[existingFinalRoundIdx] = finalRoundRecord;
  } else {
    nextRounds.push(finalRoundRecord);
  }

  const updatedTournament = await updateTournamentKnockoutState(tournament, {
    ...progress.state,
    round1Locked: true,
    rounds: nextRounds,
    activeWheelDraw: null,
  });

  await broadcastWheelDrawState(tournament.id, null);

  const logoById = await resolveTeamLogosMap().catch(() => ({} as Record<string, string>));
  const rawTeamA = enrolledTeams.find((t) => t.id === teamAId) ?? null;
  const rawTeamB = enrolledTeams.find((t) => t.id === teamBId) ?? null;
  const teamA = rawTeamA
    ? { ...rawTeamA, logo_url: logoById[rawTeamA.id] ?? rawTeamA.logo_url ?? '' }
    : null;
  const teamB = rawTeamB
    ? { ...rawTeamB, logo_url: logoById[rawTeamB.id] ?? rawTeamB.logo_url ?? '' }
    : null;
  if (teamA && teamB) {
    await broadcastFinalistsReveal({
      tournamentId: tournament.id,
      finalists: {
        matchId: createdMatch.id,
        matchNumber: createdMatch.match_number,
        teamAId: teamA.id,
        teamAName: teamA.name,
        teamAShortCode: teamA.short_code,
        teamALogoUrl: teamA.logo_url ?? '',
        teamAColor: teamA.primary_color,
        teamBId: teamB.id,
        teamBName: teamB.name,
        teamBShortCode: teamB.short_code,
        teamBLogoUrl: teamB.logo_url ?? '',
        teamBColor: teamB.primary_color,
        announcedAt: new Date().toISOString(),
      },
      rulesJson: updatedTournament.rules_json,
    }).catch(() => {});
  }

  return { tournament: updatedTournament, finalMatch: createdMatch, teamA, teamB };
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

  if (advancingPool.length === 2 && !matches.some((m) => m.stage === 'final')) {
    const res = await createFinalMatchFromSemiWinners(params);
    return res.tournament;
  }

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

  if (progress.isFinalAutoPair) {
    const res = await createFinalMatchFromSemiWinners(params);
    return res.tournament;
  }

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

  if (progress.nextDrawPlan?.stage === 'final' && progress.advancingTeamIds.length === 2) {
    const res = await createFinalMatchFromSemiWinners(params);
    return res.tournament;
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
  extraCreatedMatch: Match | null;
  pickedTeamId: string;
  pickKind: 'bye' | 'team_a' | 'team_b';
}> {
  const { tournament, matches, chosenIndex } = params;
  const koState = parseKnockoutRules(tournament.rules_json);
  const currentDraw = koState.activeWheelDraw;

  if (!currentDraw) {
    throw new Error('No active lottery wheel draw found.');
  }

  const { nextDraw, completedPair, autoPairedFinalTwo, pickedTeamId, pickKind } =
    applyWheelSpinStep(currentDraw, chosenIndex);

  let createdMatch: Match | null = null;
  let extraCreatedMatch: Match | null = null;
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

  let nextMatchNumber = matches.reduce((max, m) => Math.max(max, m.match_number), 0) + 1;

  if (completedPair) {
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
    nextMatchNumber += 1;

    const pairIdx = autoPairedFinalTwo
      ? Math.max(0, nextDraw.pairedMatches.length - 2)
      : nextDraw.pairedMatches.length - 1;
    nextDraw.pairedMatches = nextDraw.pairedMatches.map((p, i) =>
      i === pairIdx ? { ...p, matchId: createdMatch!.id } : p
    );
    nextRounds[targetRoundIdx] = {
      ...nextRounds[targetRoundIdx],
      matchIds: [...nextRounds[targetRoundIdx].matchIds, createdMatch.id],
    };
  }

  if (autoPairedFinalTwo) {
    extraCreatedMatch = await createMatchFixture({
      tournamentId: tournament.id,
      matchNumber: nextMatchNumber,
      stage: nextDraw.stage,
      venue: tournament.location || '',
      matchFormat: tournament.match_format,
      oversPerInnings: tournament.default_overs,
      maxOversPerBowler: tournament.default_max_overs_per_bowler,
      playersPerSide: tournament.players_per_side,
      teamAId: autoPairedFinalTwo.teamAId,
      teamBId: autoPairedFinalTwo.teamBId,
    });

    const lastIdx = nextDraw.pairedMatches.length - 1;
    nextDraw.pairedMatches = nextDraw.pairedMatches.map((p, i) =>
      i === lastIdx ? { ...p, matchId: extraCreatedMatch!.id } : p
    );
    nextRounds[targetRoundIdx] = {
      ...nextRounds[targetRoundIdx],
      matchIds: [...nextRounds[targetRoundIdx].matchIds, extraCreatedMatch.id],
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
    extraCreatedMatch,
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
