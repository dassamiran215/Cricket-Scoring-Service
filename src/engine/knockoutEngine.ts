import type { Match, MatchStage, Team, Tournament } from '../types/database';

export type TournamentFormatMode = 'league' | 'knockout';

export type KnockoutTeamStatus =
  | 'waiting'
  | 'paired'
  | 'qualified'
  | 'bye'
  | 'eliminated'
  | 'champion';

export interface KnockoutRoundState {
  roundNumber: number;
  name: string;
  stage: MatchStage;
  byeTeamIds: string[];
  matchIds: string[];
  locked: boolean;
}

export interface KnockoutWheelPair {
  teamAId: string;
  teamBId: string;
  matchId: string | null;
}

export interface KnockoutWheelDrawState {
  roundNumber: number;
  roundName: string;
  stage: MatchStage;
  poolTeamIds: string[];
  remainingTeamIds: string[];
  pendingByesCount: number;
  byeTeamIds: string[];
  pendingTeamAId: string | null;
  pairedMatches: KnockoutWheelPair[];
  lastPickedTeamId: string | null;
  lastPickKind: 'bye' | 'team_a' | 'team_b' | null;
  spinNonce: number;
  status: 'spinning_byes' | 'spinning_pairs' | 'completed';
}

export interface KnockoutRulesState {
  formatMode: TournamentFormatMode;
  round1Locked: boolean;
  rounds: KnockoutRoundState[];
  activeWheelDraw: KnockoutWheelDrawState | null;
}

export interface KnockoutDrawPlan {
  teamCount: number;
  nextPowerOfTwo: number;
  matchesCount: number;
  byesCount: number;
  roundName: string;
  stage: MatchStage;
}

export interface KnockoutTeamStanding {
  team: Team;
  status: KnockoutTeamStatus;
  statusLabel: string;
  wins: number;
  losses: number;
  lastRoundNumber: number;
}

export interface ResolvedKnockoutRound {
  roundNumber: number;
  name: string;
  stage: MatchStage;
  locked: boolean;
  matches: Match[];
  byeTeamIds: string[];
  advancingTeamIds: string[];
  eliminatedTeamIds: string[];
  isComplete: boolean;
}

export interface KnockoutProgressSummary {
  state: KnockoutRulesState;
  rounds: ResolvedKnockoutRound[];
  teamStatusById: Record<string, KnockoutTeamStanding>;
  unpairedRound1TeamIds: string[];
  canAddOrRemoveTeams: boolean;
  canLockRound1: boolean;
  lockRound1Reason: string | null;
  canStartNextDraw: boolean;
  nextDrawReason: string | null;
  nextDrawPlan: KnockoutDrawPlan | null;
  nextRoundNumber: number;
  advancingTeamIds: string[];
  championTeamId: string | null;
  isFinalAutoPair: boolean;
  needsWheelDraw: boolean;
}

export function isKnockoutTournament(tournament: Tournament | null | undefined): boolean {
  if (!tournament) return false;
  return parseKnockoutRules(tournament.rules_json).formatMode === 'knockout';
}

export function parseKnockoutRules(
  rawRules: Record<string, unknown> | null | undefined
): KnockoutRulesState {
  const obj = rawRules && typeof rawRules === 'object' ? rawRules : {};
  const ko = (obj.knockout && typeof obj.knockout === 'object'
    ? obj.knockout
    : obj) as Record<string, unknown>;

  const formatMode: TournamentFormatMode =
    ko.formatMode === 'knockout' || obj.formatMode === 'knockout' ? 'knockout' : 'league';

  const rawRounds = Array.isArray(ko.rounds) ? ko.rounds : [];
  const rounds: KnockoutRoundState[] = rawRounds
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r, idx) => ({
      roundNumber: typeof r.roundNumber === 'number' ? r.roundNumber : idx + 1,
      name: typeof r.name === 'string' && r.name.trim() ? r.name : `Round ${idx + 1}`,
      stage: normalizeStage(r.stage),
      byeTeamIds: Array.isArray(r.byeTeamIds)
        ? r.byeTeamIds.filter((id): id is string => typeof id === 'string')
        : [],
      matchIds: Array.isArray(r.matchIds)
        ? r.matchIds.filter((id): id is string => typeof id === 'string')
        : [],
      locked: Boolean(r.locked),
    }));

  const rawDraw =
    ko.activeWheelDraw && typeof ko.activeWheelDraw === 'object'
      ? (ko.activeWheelDraw as Record<string, unknown>)
      : null;

  const activeWheelDraw: KnockoutWheelDrawState | null = rawDraw
    ? {
        roundNumber: typeof rawDraw.roundNumber === 'number' ? rawDraw.roundNumber : 2,
        roundName: typeof rawDraw.roundName === 'string' ? rawDraw.roundName : 'Round 2',
        stage: normalizeStage(rawDraw.stage),
        poolTeamIds: toStringArray(rawDraw.poolTeamIds),
        remainingTeamIds: toStringArray(rawDraw.remainingTeamIds),
        pendingByesCount: typeof rawDraw.pendingByesCount === 'number' ? rawDraw.pendingByesCount : 0,
        byeTeamIds: toStringArray(rawDraw.byeTeamIds),
        pendingTeamAId: typeof rawDraw.pendingTeamAId === 'string' ? rawDraw.pendingTeamAId : null,
        pairedMatches: Array.isArray(rawDraw.pairedMatches)
          ? rawDraw.pairedMatches
              .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
              .map((p) => ({
                teamAId: String(p.teamAId ?? ''),
                teamBId: String(p.teamBId ?? ''),
                matchId: typeof p.matchId === 'string' ? p.matchId : null,
              }))
              .filter((p) => p.teamAId && p.teamBId)
          : [],
        lastPickedTeamId:
          typeof rawDraw.lastPickedTeamId === 'string' ? rawDraw.lastPickedTeamId : null,
        lastPickKind:
          rawDraw.lastPickKind === 'bye' ||
          rawDraw.lastPickKind === 'team_a' ||
          rawDraw.lastPickKind === 'team_b'
            ? rawDraw.lastPickKind
            : null,
        spinNonce: typeof rawDraw.spinNonce === 'number' ? rawDraw.spinNonce : 0,
        status:
          rawDraw.status === 'spinning_byes' ||
          rawDraw.status === 'spinning_pairs' ||
          rawDraw.status === 'completed'
            ? rawDraw.status
            : 'spinning_pairs',
      }
    : null;

  return {
    formatMode,
    round1Locked: Boolean(ko.round1Locked),
    rounds,
    activeWheelDraw,
  };
}

export function serializeKnockoutRules(
  existingRulesJson: Record<string, unknown> | null | undefined,
  knockoutState: KnockoutRulesState
): Record<string, unknown> {
  const base =
    existingRulesJson && typeof existingRulesJson === 'object' ? { ...existingRulesJson } : {};
  return {
    ...base,
    formatMode: knockoutState.formatMode,
    knockout: knockoutState,
  };
}

function toStringArray(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((id): id is string => typeof id === 'string') : [];
}

function normalizeStage(val: unknown): MatchStage {
  if (
    val === 'league' ||
    val === 'quarter_final' ||
    val === 'semi_final' ||
    val === 'final' ||
    val === 'friendly'
  ) {
    return val;
  }
  return 'league';
}

export function computeRoundDrawPlan(
  teamCount: number,
  roundNumber: number
): KnockoutDrawPlan | null {
  if (teamCount < 2) return null;

  if (teamCount === 2) {
    return {
      teamCount: 2,
      nextPowerOfTwo: 1,
      matchesCount: 1,
      byesCount: 0,
      roundName: 'Final',
      stage: 'final',
    };
  }

  const nextPowerOfTwo = 2 ** Math.floor(Math.log2(teamCount - 1));
  const matchesCount = teamCount - nextPowerOfTwo;
  const byesCount = 2 * nextPowerOfTwo - teamCount;

  let roundName = `Round ${roundNumber}`;
  let stage: MatchStage = 'league';

  if (nextPowerOfTwo === 2) {
    roundName = 'Semi-Finals';
    stage = 'semi_final';
  } else if (nextPowerOfTwo === 4) {
    roundName = roundNumber === 2 ? 'Round 2 (Quarter-Finals)' : 'Quarter-Finals';
    stage = 'quarter_final';
  } else if (nextPowerOfTwo === 8) {
    roundName = `Round ${roundNumber} (Pre-Quarter Finals)`;
    stage = 'league';
  }

  return {
    teamCount,
    nextPowerOfTwo,
    matchesCount,
    byesCount,
    roundName,
    stage,
  };
}

export function pickFairRandomIndex(length: number): number {
  if (length <= 1) return 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const maxUint = 0xffffffff;
    const limit = maxUint - (maxUint % length);
    const buf = new Uint32Array(1);
    while (true) {
      crypto.getRandomValues(buf);
      if (buf[0] < limit) {
        return buf[0] % length;
      }
    }
  }
  return Math.floor(Math.random() * length);
}

export function createInitialWheelDraw(params: {
  roundNumber: number;
  poolTeamIds: string[];
}): KnockoutWheelDrawState {
  const { roundNumber, poolTeamIds } = params;
  const plan = computeRoundDrawPlan(poolTeamIds.length, roundNumber);
  if (!plan) {
    throw new Error('At least 2 advancing teams are needed to start a knockout draw.');
  }

  return {
    roundNumber,
    roundName: plan.roundName,
    stage: plan.stage,
    poolTeamIds: [...poolTeamIds],
    remainingTeamIds: [...poolTeamIds],
    pendingByesCount: plan.byesCount,
    byeTeamIds: [],
    pendingTeamAId: null,
    pairedMatches: [],
    lastPickedTeamId: null,
    lastPickKind: null,
    spinNonce: 0,
    status: plan.byesCount > 0 ? 'spinning_byes' : 'spinning_pairs',
  };
}

export function applyWheelSpinStep(
  draw: KnockoutWheelDrawState,
  chosenIndex?: number
): {
  nextDraw: KnockoutWheelDrawState;
  completedPair: { teamAId: string; teamBId: string } | null;
  autoPairedFinalTwo: { teamAId: string; teamBId: string } | null;
  pickedTeamId: string;
  pickKind: 'bye' | 'team_a' | 'team_b';
} {
  if (draw.status === 'completed' || draw.remainingTeamIds.length === 0) {
    throw new Error('This round draw is already complete.');
  }

  const idx =
    typeof chosenIndex === 'number' && chosenIndex >= 0 && chosenIndex < draw.remainingTeamIds.length
      ? chosenIndex
      : pickFairRandomIndex(draw.remainingTeamIds.length);

  const pickedTeamId = draw.remainingTeamIds[idx];
  const nextRemaining = draw.remainingTeamIds.filter((_, i) => i !== idx);
  const nextNonce = draw.spinNonce + 1;

  if (draw.byeTeamIds.length < draw.pendingByesCount) {
    const nextByes = [...draw.byeTeamIds, pickedTeamId];
    const doneByes = nextByes.length >= draw.pendingByesCount;
    if (doneByes && nextRemaining.length === 2) {
      const autoPair = { teamAId: nextRemaining[0], teamBId: nextRemaining[1] };
      return {
        nextDraw: {
          ...draw,
          remainingTeamIds: [],
          byeTeamIds: nextByes,
          pairedMatches: [...draw.pairedMatches, { ...autoPair, matchId: null }],
          lastPickedTeamId: pickedTeamId,
          lastPickKind: 'bye',
          spinNonce: nextNonce,
          status: 'completed',
        },
        completedPair: null,
        autoPairedFinalTwo: autoPair,
        pickedTeamId,
        pickKind: 'bye',
      };
    }

    const nextStatus =
      doneByes && nextRemaining.length === 0
        ? 'completed'
        : doneByes
          ? 'spinning_pairs'
          : 'spinning_byes';

    return {
      nextDraw: {
        ...draw,
        remainingTeamIds: nextRemaining,
        byeTeamIds: nextByes,
        lastPickedTeamId: pickedTeamId,
        lastPickKind: 'bye',
        spinNonce: nextNonce,
        status: nextStatus,
      },
      completedPair: null,
      autoPairedFinalTwo: null,
      pickedTeamId,
      pickKind: 'bye',
    };
  }

  if (!draw.pendingTeamAId) {
    return {
      nextDraw: {
        ...draw,
        remainingTeamIds: nextRemaining,
        pendingTeamAId: pickedTeamId,
        lastPickedTeamId: pickedTeamId,
        lastPickKind: 'team_a',
        spinNonce: nextNonce,
        status: 'spinning_pairs',
      },
      completedPair: null,
      autoPairedFinalTwo: null,
      pickedTeamId,
      pickKind: 'team_a',
    };
  }

  const teamAId = draw.pendingTeamAId;
  const teamBId = pickedTeamId;
  const nextPairs = [...draw.pairedMatches, { teamAId, teamBId, matchId: null }];
  let finalRemaining = nextRemaining;
  let autoPairedFinalTwo: { teamAId: string; teamBId: string } | null = null;

  if (finalRemaining.length === 2) {
    autoPairedFinalTwo = { teamAId: finalRemaining[0], teamBId: finalRemaining[1] };
    nextPairs.push({ ...autoPairedFinalTwo, matchId: null });
    finalRemaining = [];
  }

  const isNowCompleted = finalRemaining.length === 0;

  return {
    nextDraw: {
      ...draw,
      remainingTeamIds: finalRemaining,
      pendingTeamAId: null,
      pairedMatches: nextPairs,
      lastPickedTeamId: pickedTeamId,
      lastPickKind: 'team_b',
      spinNonce: nextNonce,
      status: isNowCompleted ? 'completed' : 'spinning_pairs',
    },
    completedPair: { teamAId, teamBId },
    autoPairedFinalTwo,
    pickedTeamId,
    pickKind: 'team_b',
  };
}

export function computeKnockoutProgress(params: {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
}): KnockoutProgressSummary {
  const { tournament, enrolledTeams, matches } = params;
  const state = parseKnockoutRules(tournament.rules_json);
  const matchesById = new Map<string, Match>(matches.map((m) => [m.id, m]));
  const teamsById = new Map<string, Team>(enrolledTeams.map((t) => [t.id, t]));

  const claimedMatchIds = new Set<string>();
  const roundsMeta = [...state.rounds].sort((a, b) => a.roundNumber - b.roundNumber);

  // Collect all matchIds explicitly placed in Round 2+ first
  const laterMatchIds = new Set<string>();
  for (const r of roundsMeta) {
    if (r.roundNumber > 1) {
      for (const mid of r.matchIds) laterMatchIds.add(mid);
    }
  }

  const storedR1 = roundsMeta.find((r) => r.roundNumber === 1);
  const r1Matches: Match[] = [];
  if (storedR1) {
    for (const mid of storedR1.matchIds) {
      const m = matchesById.get(mid);
      if (m) {
        r1Matches.push(m);
        claimedMatchIds.add(m.id);
      }
    }
  }

  // Any match not claimed by Round 2+ belongs to Round 1 (supports rolling Round 1 fixtures)
  for (const m of matches) {
    if (!claimedMatchIds.has(m.id) && !laterMatchIds.has(m.id)) {
      r1Matches.push(m);
      claimedMatchIds.add(m.id);
    }
  }

  r1Matches.sort((a, b) => a.match_number - b.match_number);

  const resolvedRounds: ResolvedKnockoutRound[] = [];

  const r1Byes = storedR1 ? [...storedR1.byeTeamIds] : [];
  const r1Winners: string[] = [];
  const r1Losers: string[] = [];
  for (const m of r1Matches) {
    if (m.status === 'completed' && m.winner_team_id) {
      r1Winners.push(m.winner_team_id);
      const loserId = m.winner_team_id === m.team_a_id ? m.team_b_id : m.team_a_id;
      r1Losers.push(loserId);
    }
  }
  const r1Advancing = Array.from(new Set([...r1Winners, ...r1Byes]));
  const r1AllDone =
    r1Matches.length > 0 &&
    r1Matches.every((m) => m.status === 'completed' && Boolean(m.winner_team_id));

  resolvedRounds.push({
    roundNumber: 1,
    name: storedR1?.name || 'Round 1 (Opening)',
    stage: storedR1?.stage || 'league',
    locked: state.round1Locked || roundsMeta.some((r) => r.roundNumber > 1),
    matches: r1Matches,
    byeTeamIds: r1Byes,
    advancingTeamIds: r1Advancing,
    eliminatedTeamIds: r1Losers,
    isComplete: r1AllDone,
  });

  // Resolve Round 2+
  for (const r of roundsMeta) {
    if (r.roundNumber <= 1) continue;
    const roundMatches: Match[] = [];
    for (const mid of r.matchIds) {
      const m = matchesById.get(mid);
      if (m) roundMatches.push(m);
    }
    roundMatches.sort((a, b) => a.match_number - b.match_number);

    const winners: string[] = [];
    const losers: string[] = [];
    for (const m of roundMatches) {
      if (m.status === 'completed' && m.winner_team_id) {
        winners.push(m.winner_team_id);
        const loserId = m.winner_team_id === m.team_a_id ? m.team_b_id : m.team_a_id;
        losers.push(loserId);
      }
    }
    const advancing = Array.from(new Set([...winners, ...r.byeTeamIds]));
    const isComplete =
      roundMatches.length > 0 &&
      roundMatches.every((m) => m.status === 'completed' && Boolean(m.winner_team_id));

    resolvedRounds.push({
      roundNumber: r.roundNumber,
      name: r.name,
      stage: r.stage,
      locked: true,
      matches: roundMatches,
      byeTeamIds: [...r.byeTeamIds],
      advancingTeamIds: advancing,
      eliminatedTeamIds: losers,
      isComplete,
    });
  }

  // Compute each team's live tournament status
  const teamStatusById: Record<string, KnockoutTeamStanding> = {};
  for (const team of enrolledTeams) {
    teamStatusById[team.id] = {
      team,
      status: 'waiting',
      statusLabel: 'Waiting Match',
      wins: 0,
      losses: 0,
      lastRoundNumber: 0,
    };
  }

  let championTeamId: string | null = null;

  for (const round of resolvedRounds) {
    for (const byeTeamId of round.byeTeamIds) {
      const rec = teamStatusById[byeTeamId];
      if (rec && rec.status !== 'eliminated') {
        rec.status = 'bye';
        rec.statusLabel = `R${round.roundNumber} Bye · Qualified`;
        rec.lastRoundNumber = round.roundNumber;
      }
    }

    for (const m of round.matches) {
      const recA = teamStatusById[m.team_a_id];
      const recB = teamStatusById[m.team_b_id];

      if (m.status === 'completed' && m.winner_team_id) {
        const winId = m.winner_team_id;
        const loseId = winId === m.team_a_id ? m.team_b_id : m.team_a_id;
        const winRec = teamStatusById[winId];
        const loseRec = teamStatusById[loseId];
        if (winRec) {
          winRec.wins += 1;
          winRec.lastRoundNumber = round.roundNumber;
          if (round.stage === 'final' && round.isComplete) {
            winRec.status = 'champion';
            winRec.statusLabel = 'Champion';
            championTeamId = winId;
          } else {
            winRec.status = 'qualified';
            winRec.statusLabel = 'Qualified';
          }
        }
        if (loseRec) {
          loseRec.losses += 1;
          loseRec.lastRoundNumber = round.roundNumber;
          loseRec.status = 'eliminated';
          loseRec.statusLabel = 'Eliminated';
        }
      } else {
        if (recA && recA.status !== 'eliminated') {
          recA.status = 'paired';
          recA.statusLabel = `Playing R${round.roundNumber}`;
          recA.lastRoundNumber = round.roundNumber;
        }
        if (recB && recB.status !== 'eliminated') {
          recB.status = 'paired';
          recB.statusLabel = `Playing R${round.roundNumber}`;
          recB.lastRoundNumber = round.roundNumber;
        }
      }
    }
  }

  // Determine Round 1 unpaired teams
  const r1PairedTeamIds = new Set<string>();
  for (const m of r1Matches) {
    r1PairedTeamIds.add(m.team_a_id);
    r1PairedTeamIds.add(m.team_b_id);
  }
  for (const bid of r1Byes) {
    r1PairedTeamIds.add(bid);
  }
  const unpairedRound1TeamIds = enrolledTeams
    .map((t) => t.id)
    .filter((id) => !r1PairedTeamIds.has(id) && teamsById.has(id));

  const latestRound = resolvedRounds[resolvedRounds.length - 1];
  const hasRound2Started = resolvedRounds.length > 1 || Boolean(state.activeWheelDraw);
  const canAddOrRemoveTeams = !state.round1Locked && !hasRound2Started;

  const r1UnfinishedCount = r1Matches.filter((m) => m.status !== 'completed').length;
  const r1MissingWinnerCount = r1Matches.filter(
    (m) => m.status === 'completed' && !m.winner_team_id
  ).length;

  let canLockRound1 = false;
  let lockRound1Reason: string | null = null;
  if (!state.round1Locked) {
    if (enrolledTeams.length < 2) {
      lockRound1Reason = 'Enroll at least 2 teams first.';
    } else if (r1Matches.length === 0) {
      lockRound1Reason = 'Create at least 1 Round 1 match before locking Round 1.';
    } else if (r1UnfinishedCount > 0) {
      lockRound1Reason = `Finish ${r1UnfinishedCount} remaining Round 1 match${r1UnfinishedCount === 1 ? '' : 'es'} before spinning the Wheel.`;
    } else if (r1MissingWinnerCount > 0) {
      lockRound1Reason = `${r1MissingWinnerCount} completed Round 1 match${r1MissingWinnerCount === 1 ? ' has' : 'es have'} no winner (tie/abandoned). Resolve winner to advance.`;
    } else if (unpairedRound1TeamIds.length > 1) {
      lockRound1Reason = `${unpairedRound1TeamIds.length} enrolled teams are still unpaired in Round 1. Pair them manually (max 1 odd team gets an automatic Bye).`;
    } else {
      canLockRound1 = true;
    }
  }

  // Next round advancing pool
  const currentAdvancing =
    latestRound.roundNumber === 1
      ? Array.from(new Set([...r1Winners, ...r1Byes, ...unpairedRound1TeamIds]))
      : latestRound.advancingTeamIds;

  const nextRoundNumber = latestRound.roundNumber + 1;
  let canStartNextDraw = false;
  let nextDrawReason: string | null = null;

  if (championTeamId) {
    nextDrawReason = 'Tournament champion decided.';
  } else if (state.activeWheelDraw && state.activeWheelDraw.status !== 'completed') {
    canStartNextDraw = true;
  } else if (latestRound.roundNumber === 1 && !state.round1Locked) {
    canStartNextDraw = canLockRound1;
    nextDrawReason = lockRound1Reason;
  } else if (!latestRound.isComplete) {
    const latestUnfinished = latestRound.matches.filter((m) => m.status !== 'completed').length;
    const latestMissingWinner = latestRound.matches.filter(
      (m) => m.status === 'completed' && !m.winner_team_id
    ).length;
    nextDrawReason =
      latestMissingWinner > 0 && latestUnfinished === 0
        ? `A completed ${latestRound.name} match has no winner yet. Resolve winner to spin the next round.`
        : `Finish ${latestUnfinished > 0 ? `${latestUnfinished} remaining ` : 'all '}${latestRound.name} matches first.`;
  } else if (currentAdvancing.length < 2) {
    nextDrawReason = 'Need at least 2 qualified teams for the next round.';
  } else {
    canStartNextDraw = true;
  }

  const drawPool =
    state.activeWheelDraw && state.activeWheelDraw.status !== 'completed'
      ? state.activeWheelDraw.poolTeamIds
      : currentAdvancing;
  const drawRoundNum =
    state.activeWheelDraw && state.activeWheelDraw.status !== 'completed'
      ? state.activeWheelDraw.roundNumber
      : nextRoundNumber;
  const nextDrawPlan =
    drawPool.length >= 2 && !championTeamId
      ? computeRoundDrawPlan(drawPool.length, drawRoundNum)
      : null;

  const hasFinalMatchAlready = resolvedRounds.some(
    (r) => r.stage === 'final' && r.matches.length > 0
  );
  const isFinalAutoPair = Boolean(
    !championTeamId &&
      !hasFinalMatchAlready &&
      nextDrawPlan?.stage === 'final' &&
      drawPool.length === 2 &&
      (canStartNextDraw || state.activeWheelDraw?.stage === 'final')
  );
  const needsWheelDraw = Boolean(canStartNextDraw && !isFinalAutoPair);

  return {
    state,
    rounds: resolvedRounds,
    teamStatusById,
    unpairedRound1TeamIds,
    canAddOrRemoveTeams,
    canLockRound1,
    lockRound1Reason,
    canStartNextDraw,
    nextDrawReason,
    nextDrawPlan,
    nextRoundNumber,
    advancingTeamIds: currentAdvancing,
    championTeamId,
    isFinalAutoPair,
    needsWheelDraw,
  };
}
