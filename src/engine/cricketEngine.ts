import type { ExtraType, WicketType } from '../types/database';

export interface InningsRules {
  totalOvers: number;
  maxOversPerBowler: number;
  playersPerSide: number;
  maxWickets?: number;
  wideRuns: number;
  noBallRuns: number;
  targetRuns: number | null;
  openingStrikerId: string;
  openingNonStrikerId: string;
  openingBowlerId: string;
}

export interface DeliveryInput {
  clientDeliveryId: string;
  sequenceNo: number;
  bowlerId: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  overthrowRuns?: number;
  noBallExtraSubType?: 'none' | 'bye' | 'leg_bye';
  isBoundaryFour?: boolean;
  isBoundarySix?: boolean;
  isWicket?: boolean;
  wicketType?: WicketType | null;
  dismissedPlayerId?: string | null;
  fielderId?: string | null;
  newBatsmanId?: string | null;
  pendingNewBatsman?: boolean;
  battersCrossed?: boolean;
  isEdited?: boolean;
  isUndone?: boolean;
  notes?: string;
}

export interface ComputedDelivery {
  clientDeliveryId: string;
  sequenceNo: number;
  overNumber: number;
  ballInOver: number;
  isLegalDelivery: boolean;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  overthrowRuns: number;
  totalRuns: number;
  bowlerRunsConceded: number;
  isBoundaryFour: boolean;
  isBoundarySix: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  fielderId: string | null;
  newBatsmanId: string | null;
  strikeRotated: boolean;
  isFreeHitDelivery: boolean;
  label: string;
  isEdited: boolean;
}

export interface ComputedBatterStat {
  playerId: string;
  battingPosition: number;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  isRetiredHurt: boolean;
  dismissalType: WicketType | null;
  dismissalText: string;
  bowlerId: string | null;
  fielderId: string | null;
  isOnStrike: boolean;
  isAtCrease: boolean;
}

export interface ComputedBowlerStat {
  playerId: string;
  bowlingOrder: number;
  legalBalls: number;
  oversDisplay: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  foursConceded: number;
  sixesConceded: number;
  economy: number;
  isCurrentBowler: boolean;
}

export type InningsCompletionReason =
  | ''
  | 'all_out'
  | 'overs_completed'
  | 'target_achieved'
  | 'declared';

export interface ComputedInningsState {
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  currentOverNumber: number;
  ballsInCurrentOver: number;
  currentRunRate: number;
  targetRuns: number | null;
  runsRequired: number | null;
  ballsRemaining: number;
  requiredRunRate: number | null;
  extrasTotal: number;
  extrasWides: number;
  extrasNoBalls: number;
  extrasByes: number;
  extrasLegByes: number;
  extrasPenalty: number;
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
  lastCompletedOverBowlerId: string | null;
  awaitingNewBowler: boolean;
  awaitingNewBatsman: boolean;
  isCompleted: boolean;
  completionReason: InningsCompletionReason;
  deliveries: ComputedDelivery[];
  currentOverDeliveries: ComputedDelivery[];
  lastSixDeliveries: ComputedDelivery[];
  isFreeHit: boolean;
  battingOrder: string[];
  bowlingOrder: string[];
  batters: Record<string, ComputedBatterStat>;
  bowlers: Record<string, ComputedBowlerStat>;
}

const BOWLER_CREDITED_WICKETS = new Set<WicketType>([
  'bowled',
  'caught',
  'lbw',
  'stumped',
  'hit_wicket',
]);

const FREE_HIT_PROTECTED_WICKETS = new Set<WicketType>([
  'bowled',
  'caught',
  'lbw',
  'hit_wicket',
]);

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const overs = Math.floor(safeBalls / 6);
  const rem = safeBalls % 6;
  return `${overs}.${rem}`;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function buildDeliveryBadge(d: {
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  overthrowRuns: number;
  totalRuns: number;
  isWicket: boolean;
  wicketType: WicketType | null;
}): string {
  if (d.isWicket) {
    if (d.wicketType === 'retired_hurt') return 'RH';
    if (d.wicketType === 'retired_out') return 'RO';
    if (d.extraType === 'wide') return `W+${d.totalRuns}Wd`;
    if (d.extraType === 'no_ball') return `W+${d.totalRuns}Nb`;
    return d.totalRuns > 0 ? `W+${d.totalRuns}` : 'W';
  }

  switch (d.extraType) {
    case 'wide':
      return d.totalRuns > 1 ? `${d.totalRuns}Wd` : 'Wd';
    case 'no_ball':
      return d.totalRuns > 1 ? `${d.totalRuns}Nb` : 'Nb';
    case 'bye':
      return `${d.totalRuns}B`;
    case 'leg_bye':
      return `${d.totalRuns}Lb`;
    case 'penalty':
      return `${d.totalRuns}P`;
    default:
      return String(d.totalRuns);
  }
}

function formatDismissalText(
  wicketType: WicketType,
  bowlerId: string | null,
  fielderId: string | null
): string {
  switch (wicketType) {
    case 'bowled':
      return 'b bowler';
    case 'caught':
      return fielderId && bowlerId && fielderId === bowlerId
        ? 'c & b bowler'
        : 'c fielder b bowler';
    case 'lbw':
      return 'lbw b bowler';
    case 'stumped':
      return 'st wk b bowler';
    case 'hit_wicket':
      return 'hit wicket b bowler';
    case 'run_out':
      return 'run out';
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

function ensureBatter(
  batters: Record<string, ComputedBatterStat>,
  battingOrder: string[],
  playerId: string
): ComputedBatterStat {
  if (!batters[playerId]) {
    const pos = battingOrder.length + 1;
    battingOrder.push(playerId);
    batters[playerId] = {
      playerId,
      battingPosition: pos,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      isOut: false,
      isRetiredHurt: false,
      dismissalType: null,
      dismissalText: 'not out',
      bowlerId: null,
      fielderId: null,
      isOnStrike: false,
      isAtCrease: true,
    };
  }
  return batters[playerId];
}

function ensureBowler(
  bowlers: Record<string, ComputedBowlerStat>,
  bowlingOrder: string[],
  playerId: string
): ComputedBowlerStat {
  if (!bowlers[playerId]) {
    const order = bowlingOrder.length + 1;
    bowlingOrder.push(playerId);
    bowlers[playerId] = {
      playerId,
      bowlingOrder: order,
      legalBalls: 0,
      oversDisplay: '0.0',
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      foursConceded: 0,
      sixesConceded: 0,
      economy: 0,
      isCurrentBowler: false,
    };
  }
  return bowlers[playerId];
}

export function replayInnings(
  rules: InningsRules,
  rawDeliveries: DeliveryInput[],
  options?: { declared?: boolean }
): ComputedInningsState {
  const activeDeliveries = rawDeliveries
    .filter((d) => !d.isUndone)
    .slice()
    .sort((a, b) => a.sequenceNo - b.sequenceNo);

  const seenClientIds = new Set<string>();
  const maxWickets =
    typeof rules.maxWickets === 'number'
      ? Math.max(1, rules.maxWickets)
      : Math.max(1, rules.playersPerSide - 1);
  const maxLegalBalls = Math.max(1, rules.totalOvers * 6);

  const batters: Record<string, ComputedBatterStat> = {};
  const battingOrder: string[] = [];
  const bowlers: Record<string, ComputedBowlerStat> = {};
  const bowlingOrder: string[] = [];

  ensureBatter(batters, battingOrder, rules.openingStrikerId);
  ensureBatter(batters, battingOrder, rules.openingNonStrikerId);
  ensureBowler(bowlers, bowlingOrder, rules.openingBowlerId);

  let strikerId: string | null = rules.openingStrikerId;
  let nonStrikerId: string | null = rules.openingNonStrikerId;
  let currentBowlerId: string | null = rules.openingBowlerId;
  let lastCompletedOverBowlerId: string | null = null;
  let awaitingNewBowler = false;
  let awaitingNewBatsman = false;

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;

  let extrasTotal = 0;
  let extrasWides = 0;
  let extrasNoBalls = 0;
  let extrasByes = 0;
  let extrasLegByes = 0;
  let extrasPenalty = 0;

  let isCompleted = false;
  let completionReason: InningsCompletionReason = '';
  let nextBallFreeHit = false;

  const computedDeliveries: ComputedDelivery[] = [];
  // Track runs conceded by bowler in each over index for maiden calculation
  const overBowlerStats = new Map<number, { bowlerId: string; legalCount: number; runsConceded: number }>();

  for (const input of activeDeliveries) {
    if (seenClientIds.has(input.clientDeliveryId)) {
      throw new Error(`Duplicate delivery detected: ${input.clientDeliveryId}`);
    }
    seenClientIds.add(input.clientDeliveryId);

    if (isCompleted) {
      throw new Error(
        `Cannot record delivery seq ${input.sequenceNo}: innings already completed (${completionReason})`
      );
    }

    if (!strikerId || !nonStrikerId) {
      throw new Error(`Missing active batters at delivery seq ${input.sequenceNo}`);
    }

    const bowlerId: string | null = input.bowlerId || currentBowlerId;
    if (!bowlerId) {
      throw new Error(`Missing bowler at delivery seq ${input.sequenceNo}`);
    }

    // Validate bowler cannot bowl consecutive overs once an over has completed
    if (awaitingNewBowler && lastCompletedOverBowlerId && bowlerId === lastCompletedOverBowlerId) {
      throw new Error(
        `Bowler ${bowlerId} cannot bowl consecutive overs (seq ${input.sequenceNo})`
      );
    }

    const bowler = ensureBowler(bowlers, bowlingOrder, bowlerId);
    const striker = ensureBatter(batters, battingOrder, strikerId);
    // Resuming retired hurt batter clears retiredHurt state if they re-enter
    striker.isRetiredHurt = false;
    striker.isAtCrease = true;
    ensureBatter(batters, battingOrder, nonStrikerId).isAtCrease = true;

    const extraType = input.extraType ?? 'none';
    const runsOffBat = Math.max(0, input.runsOffBat ?? 0);
    const extraRuns = Math.max(0, input.extraRuns ?? 0);
    const overthrowRuns = Math.max(0, input.overthrowRuns ?? 0);

    if (extraType === 'wide' && runsOffBat > 0) {
      throw new Error(`Wide delivery cannot have runs off bat (seq ${input.sequenceNo})`);
    }
    if ((extraType === 'bye' || extraType === 'leg_bye') && runsOffBat > 0) {
      throw new Error(`${extraType} delivery cannot have runs off bat (seq ${input.sequenceNo})`);
    }

    const isRetiredEvent =
      Boolean(input.isWicket) &&
      (input.wicketType === 'retired_hurt' || input.wicketType === 'retired_out');

    const isPenaltyEvent = extraType === 'penalty';
    const isCurrentFreeHit = !isRetiredEvent && !isPenaltyEvent && nextBallFreeHit;

    // Determine whether delivery counts as a legal ball in the over
    const isLegalDelivery =
      !isRetiredEvent &&
      !isPenaltyEvent &&
      extraType !== 'wide' &&
      extraType !== 'no_ball';

    if (isLegalDelivery && bowler.legalBalls >= rules.maxOversPerBowler * 6) {
      throw new Error(
        `Bowler ${bowlerId} exceeded max overs limit (${rules.maxOversPerBowler})`
      );
    }

    const currentOverNumber = Math.floor(legalBalls / 6);
    const ballInOver = isLegalDelivery ? (legalBalls % 6) + 1 : legalBalls % 6;

    // Calculate runs breakdown
    let deliveryTotalRuns = 0;
    let deliveryBowlerRuns = 0;
    let batterRunsAdded = 0;

    if (extraType === 'none') {
      batterRunsAdded = runsOffBat + overthrowRuns;
      deliveryTotalRuns = batterRunsAdded;
      deliveryBowlerRuns = batterRunsAdded;
    } else if (extraType === 'wide') {
      const wideTotal = rules.wideRuns + extraRuns + overthrowRuns;
      deliveryTotalRuns = wideTotal;
      deliveryBowlerRuns = wideTotal;
      extrasWides += wideTotal;
      extrasTotal += wideTotal;
      bowler.wides += 1;
    } else if (extraType === 'no_ball') {
      const nbPenalty = rules.noBallRuns;
      const nbSubType = input.noBallExtraSubType ?? 'none';
      const batPart = runsOffBat + (nbSubType === 'none' ? overthrowRuns : 0);
      const byePart = nbSubType !== 'none' ? extraRuns + overthrowRuns : extraRuns;

      batterRunsAdded = batPart;
      deliveryTotalRuns = nbPenalty + batPart + byePart;
      deliveryBowlerRuns = nbPenalty + batPart;

      extrasNoBalls += nbPenalty;
      if (nbSubType === 'bye') {
        extrasByes += byePart;
      } else if (nbSubType === 'leg_bye') {
        extrasLegByes += byePart;
      } else {
        extrasNoBalls += byePart;
      }
      extrasTotal += nbPenalty + byePart;
      bowler.noBalls += 1;
    } else if (extraType === 'bye') {
      const byeTotal = extraRuns + overthrowRuns;
      deliveryTotalRuns = byeTotal;
      deliveryBowlerRuns = 0;
      extrasByes += byeTotal;
      extrasTotal += byeTotal;
    } else if (extraType === 'leg_bye') {
      const lbTotal = extraRuns + overthrowRuns;
      deliveryTotalRuns = lbTotal;
      deliveryBowlerRuns = 0;
      extrasLegByes += lbTotal;
      extrasTotal += lbTotal;
    } else if (extraType === 'penalty') {
      deliveryTotalRuns = extraRuns;
      deliveryBowlerRuns = 0;
      extrasPenalty += extraRuns;
      extrasTotal += extraRuns;
    }

    // Boundary flags (explicit or inferred from clean 4/6 off bat)
    const isBoundaryFour =
      input.isBoundaryFour ?? (batterRunsAdded === 4 && overthrowRuns === 0 && runsOffBat === 4);
    const isBoundarySix =
      input.isBoundarySix ?? (batterRunsAdded === 6 && overthrowRuns === 0 && runsOffBat === 6);

    // Update team & batter & bowler totals
    totalRuns += deliveryTotalRuns;
    striker.runs += batterRunsAdded;

    // In standard cricket, wides and retired/penalty events do NOT count as ball faced; no-balls DO count.
    if (!isRetiredEvent && !isPenaltyEvent && extraType !== 'wide') {
      striker.ballsFaced += 1;
    }
    if (isBoundaryFour) {
      striker.fours += 1;
      bowler.foursConceded += 1;
    }
    if (isBoundarySix) {
      striker.sixes += 1;
      bowler.sixesConceded += 1;
    }

    bowler.runsConceded += deliveryBowlerRuns;
    if (isLegalDelivery) {
      bowler.legalBalls += 1;
      legalBalls += 1;
    }

    // Track over maiden progress
    if (!isRetiredEvent && !isPenaltyEvent) {
      const overRec = overBowlerStats.get(currentOverNumber) ?? {
        bowlerId,
        legalCount: 0,
        runsConceded: 0,
      };
      overRec.bowlerId = bowlerId;
      overRec.runsConceded += deliveryBowlerRuns;
      if (isLegalDelivery) {
        overRec.legalCount += 1;
      }
      overBowlerStats.set(currentOverNumber, overRec);

      if (isLegalDelivery && legalBalls % 6 === 0 && overRec.legalCount === 6 && overRec.runsConceded === 0) {
        bowler.maidens += 1;
      }
    }

    // Determine physical crossing on the pitch before any wicket / over-end swap
    let physicalRunsCrossed = 0;
    if (extraType === 'none') {
      physicalRunsCrossed = runsOffBat + overthrowRuns;
    } else if (extraType === 'wide') {
      physicalRunsCrossed = extraRuns + overthrowRuns;
    } else if (extraType === 'no_ball') {
      physicalRunsCrossed = runsOffBat + extraRuns + overthrowRuns;
    } else if (extraType === 'bye' || extraType === 'leg_bye') {
      physicalRunsCrossed = extraRuns + overthrowRuns;
    }

    let crossedOnDelivery =
      typeof input.battersCrossed === 'boolean'
        ? input.battersCrossed
        : physicalRunsCrossed % 2 === 1;

    // Handle wickets & retirements (On Free Hit, bowled/caught/lbw/hit_wicket do NOT count as out; run_out, stumped, and retirements DO count)
    const rawIsWicket = Boolean(input.isWicket && input.wicketType);
    const rawWicketType = rawIsWicket ? (input.wicketType ?? null) : null;
    const isSuppressedByFreeHit =
      isCurrentFreeHit &&
      rawIsWicket &&
      rawWicketType !== null &&
      FREE_HIT_PROTECTED_WICKETS.has(rawWicketType);

    const isWicket = rawIsWicket && !isSuppressedByFreeHit;
    const wicketType = isWicket ? rawWicketType : null;
    const dismissedPlayerId: string | null = isWicket ? (input.dismissedPlayerId ?? strikerId) : null;
    const fielderId = isWicket ? (input.fielderId ?? null) : null;
    const newBatsmanId = isWicket ? (input.newBatsmanId ?? null) : null;

    let nextStrikerId: string | null = strikerId;
    let nextNonStrikerId: string | null = nonStrikerId;

    if (crossedOnDelivery) {
      nextStrikerId = nonStrikerId;
      nextNonStrikerId = strikerId;
    }

    if (isWicket && wicketType && dismissedPlayerId) {
      const dismissedBatter = ensureBatter(batters, battingOrder, dismissedPlayerId);
      dismissedBatter.isAtCrease = false;
      dismissedBatter.dismissalType = wicketType;
      dismissedBatter.fielderId = fielderId;

      if (wicketType === 'retired_hurt') {
        dismissedBatter.isOut = false;
        dismissedBatter.isRetiredHurt = true;
        dismissedBatter.dismissalText = 'retired hurt';
      } else {
        dismissedBatter.isOut = true;
        dismissedBatter.isRetiredHurt = false;
        dismissedBatter.bowlerId = BOWLER_CREDITED_WICKETS.has(wicketType) ? bowlerId : null;
        dismissedBatter.dismissalText = formatDismissalText(
          wicketType,
          dismissedBatter.bowlerId,
          fielderId
        );
        wickets += 1;
        if (BOWLER_CREDITED_WICKETS.has(wicketType)) {
          bowler.wickets += 1;
        }
      }

      // Place incoming batter at the vacated end, or pause for Step 2 selection if pending
      if (wickets < maxWickets && newBatsmanId) {
        if (nextStrikerId === dismissedPlayerId) {
          nextStrikerId = newBatsmanId;
        } else if (nextNonStrikerId === dismissedPlayerId) {
          nextNonStrikerId = newBatsmanId;
        }
        const incoming = ensureBatter(batters, battingOrder, newBatsmanId);
        incoming.isRetiredHurt = false;
        incoming.isAtCrease = true;
        awaitingNewBatsman = false;
      } else {
        if (nextStrikerId === dismissedPlayerId) nextStrikerId = null;
        if (nextNonStrikerId === dismissedPlayerId) nextNonStrikerId = null;
        if (Boolean(input.pendingNewBatsman) && wickets < maxWickets && !newBatsmanId) {
          awaitingNewBatsman = true;
        }
      }
    }

    // Check end-of-over strike rotation (after wicket placement, per MCC laws)
    const isEndOfOver = isLegalDelivery && legalBalls % 6 === 0;
    if (isEndOfOver && nextStrikerId && nextNonStrikerId) {
      const tmp: string = nextStrikerId;
      nextStrikerId = nextNonStrikerId;
      nextNonStrikerId = tmp;
    }

    const strikeRotated = nextStrikerId !== strikerId;

    // Record computed delivery
    computedDeliveries.push({
      clientDeliveryId: input.clientDeliveryId,
      sequenceNo: input.sequenceNo,
      overNumber: currentOverNumber,
      ballInOver,
      isLegalDelivery,
      strikerId,
      nonStrikerId,
      bowlerId,
      runsOffBat,
      extraType,
      extraRuns,
      overthrowRuns,
      totalRuns: deliveryTotalRuns,
      bowlerRunsConceded: deliveryBowlerRuns,
      isBoundaryFour,
      isBoundarySix,
      isWicket,
      wicketType,
      dismissedPlayerId,
      fielderId,
      newBatsmanId,
      strikeRotated,
      isFreeHitDelivery: isCurrentFreeHit,
      label: buildDeliveryBadge({
        runsOffBat,
        extraType,
        extraRuns,
        overthrowRuns,
        totalRuns: deliveryTotalRuns,
        isWicket,
        wicketType,
      }),
      isEdited: Boolean(input.isEdited),
    });

    strikerId = nextStrikerId;
    nonStrikerId = nextNonStrikerId;
    currentBowlerId = bowlerId;

    // Advance Free Hit status: no-ball grants a Free Hit; wide or another no-ball carries Free Hit over; a legal ball consumes it
    if (!isRetiredEvent && !isPenaltyEvent) {
      if (isCurrentFreeHit) {
        nextBallFreeHit = extraType === 'wide' || extraType === 'no_ball';
      } else {
        nextBallFreeHit = extraType === 'no_ball';
      }
    }

    if (isEndOfOver) {
      lastCompletedOverBowlerId = bowlerId;
      awaitingNewBowler = true;
    } else if (!isRetiredEvent && !isPenaltyEvent) {
      awaitingNewBowler = false;
    }

    // Check innings completion conditions
    if (rules.targetRuns !== null && totalRuns >= rules.targetRuns) {
      isCompleted = true;
      completionReason = 'target_achieved';
      awaitingNewBatsman = false;
    } else if (wickets >= maxWickets || ((!nextStrikerId || !nextNonStrikerId) && !awaitingNewBatsman)) {
      isCompleted = true;
      completionReason = 'all_out';
      awaitingNewBatsman = false;
    } else if (legalBalls >= maxLegalBalls) {
      isCompleted = true;
      completionReason = 'overs_completed';
      awaitingNewBatsman = false;
    }
  }

  if (options?.declared && !isCompleted) {
    isCompleted = true;
    completionReason = 'declared';
    awaitingNewBatsman = false;
  }

  // Finalize derived batter & bowler rates and flags
  for (const id of battingOrder) {
    const b = batters[id];
    b.strikeRate = b.ballsFaced > 0 ? round2((b.runs * 100) / b.ballsFaced) : 0;
    b.isOnStrike = !isCompleted && strikerId === id;
    b.isAtCrease = !b.isOut && !b.isRetiredHurt && (strikerId === id || nonStrikerId === id);
  }

  for (const id of bowlingOrder) {
    const bw = bowlers[id];
    bw.oversDisplay = formatOvers(bw.legalBalls);
    bw.economy = bw.legalBalls > 0 ? round2((bw.runsConceded * 6) / bw.legalBalls) : 0;
    bw.isCurrentBowler = !isCompleted && currentBowlerId === id;
  }

  const currentOverNumber = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  const currentRunRate = legalBalls > 0 ? round2((totalRuns * 6) / legalBalls) : 0;
  const ballsRemaining = Math.max(0, maxLegalBalls - legalBalls);
  const runsRequired =
    rules.targetRuns !== null ? Math.max(0, rules.targetRuns - totalRuns) : null;
  const requiredRunRate =
    rules.targetRuns !== null && runsRequired !== null
      ? runsRequired === 0
        ? 0
        : ballsRemaining > 0
          ? round2((runsRequired * 6) / ballsRemaining)
          : null
      : null;

  const currentOverDeliveries =
    ballsInCurrentOver === 0 && awaitingNewBowler
      ? []
      : computedDeliveries.filter((d) => d.overNumber === currentOverNumber);

  const lastSixDeliveries = computedDeliveries.slice(-6);

  return {
    totalRuns,
    wickets,
    legalBalls,
    oversDisplay: formatOvers(legalBalls),
    currentOverNumber,
    ballsInCurrentOver,
    currentRunRate,
    targetRuns: rules.targetRuns,
    runsRequired,
    ballsRemaining,
    requiredRunRate,
    extrasTotal,
    extrasWides,
    extrasNoBalls,
    extrasByes,
    extrasLegByes,
    extrasPenalty,
    strikerId,
    nonStrikerId,
    currentBowlerId,
    lastCompletedOverBowlerId,
    awaitingNewBowler: !isCompleted && awaitingNewBowler,
    awaitingNewBatsman: !isCompleted && awaitingNewBatsman,
    isCompleted,
    completionReason,
    deliveries: computedDeliveries,
    currentOverDeliveries,
    lastSixDeliveries,
    isFreeHit: !isCompleted && nextBallFreeHit,
    battingOrder,
    bowlingOrder,
    batters,
    bowlers,
  };
}

export function undoLastDelivery(
  rules: InningsRules,
  deliveries: DeliveryInput[]
): { updatedDeliveries: DeliveryInput[]; state: ComputedInningsState } {
  const active = deliveries
    .filter((d) => !d.isUndone)
    .slice()
    .sort((a, b) => a.sequenceNo - b.sequenceNo);

  if (active.length === 0) {
    return {
      updatedDeliveries: deliveries,
      state: replayInnings(rules, deliveries),
    };
  }

  const lastSeq = active[active.length - 1].sequenceNo;
  const updatedDeliveries = deliveries.map((d) =>
    d.sequenceNo === lastSeq && !d.isUndone ? { ...d, isUndone: true } : d
  );

  return {
    updatedDeliveries,
    state: replayInnings(rules, updatedDeliveries),
  };
}

export function editDeliveryAndRecalculate(
  rules: InningsRules,
  deliveries: DeliveryInput[],
  sequenceNo: number,
  patch: Partial<DeliveryInput>
): { updatedDeliveries: DeliveryInput[]; state: ComputedInningsState } {
  const updatedDeliveries = deliveries.map((d) =>
    d.sequenceNo === sequenceNo && !d.isUndone
      ? { ...d, ...patch, isEdited: true }
      : d
  );

  return {
    updatedDeliveries,
    state: replayInnings(rules, updatedDeliveries),
  };
}

export interface MatchResultSummary {
  winnerTeamId: string | null;
  resultType: 'runs' | 'wickets' | 'tie';
  resultMargin: number;
  summaryText: string;
}

export function computeMatchResult(params: {
  team1Id: string;
  team1Name: string;
  team1Runs: number;
  team2Id: string;
  team2Name: string;
  team2Runs: number;
  team2Wickets: number;
  playersPerSide: number;
}): MatchResultSummary {
  const { team1Id, team1Name, team1Runs, team2Id, team2Name, team2Runs, team2Wickets, playersPerSide } =
    params;
  const maxWickets = Math.max(1, playersPerSide - 1);

  if (team2Runs > team1Runs) {
    const wicketsRemaining = Math.max(1, maxWickets - team2Wickets);
    return {
      winnerTeamId: team2Id,
      resultType: 'wickets',
      resultMargin: wicketsRemaining,
      summaryText: `${team2Name} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`,
    };
  }

  if (team1Runs > team2Runs) {
    const runMargin = team1Runs - team2Runs;
    return {
      winnerTeamId: team1Id,
      resultType: 'runs',
      resultMargin: runMargin,
      summaryText: `${team1Name} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`,
    };
  }

  return {
    winnerTeamId: null,
    resultType: 'tie',
    resultMargin: 0,
    summaryText: 'Match tied',
  };
}

export function computeSuperOverResult(params: {
  team1Id: string;
  team1Name: string;
  team1Runs: number;
  team2Id: string;
  team2Name: string;
  team2Runs: number;
  tieBreakerWinnerId?: string | null;
  tieBreakerReason?: string;
}): {
  winnerTeamId: string | null;
  resultType: 'super_over' | 'tie';
  resultMargin: number;
  summaryText: string;
} {
  const {
    team1Id,
    team1Name,
    team1Runs,
    team2Id,
    team2Name,
    team2Runs,
    tieBreakerWinnerId,
    tieBreakerReason,
  } = params;

  if (team2Runs > team1Runs) {
    return {
      winnerTeamId: team2Id,
      resultType: 'super_over',
      resultMargin: team2Runs - team1Runs,
      summaryText: `${team2Name} won the Super Over`,
    };
  }

  if (team1Runs > team2Runs) {
    return {
      winnerTeamId: team1Id,
      resultType: 'super_over',
      resultMargin: team1Runs - team2Runs,
      summaryText: `${team1Name} won the Super Over`,
    };
  }

  if (tieBreakerWinnerId) {
    const winName = tieBreakerWinnerId === team1Id ? team1Name : team2Name;
    const reasonText = tieBreakerReason?.trim() ? ` (${tieBreakerReason.trim()})` : ' (tie-break)';
    return {
      winnerTeamId: tieBreakerWinnerId,
      resultType: 'super_over',
      resultMargin: 0,
      summaryText: `${winName} won Super Over${reasonText}`,
    };
  }

  return {
    winnerTeamId: null,
    resultType: 'tie',
    resultMargin: 0,
    summaryText: 'Super Over tied',
  };
}

export function computeNetRunRate(params: {
  runsScored: number;
  ballsFaced: number;
  runsConceded: number;
  ballsBowled: number;
}): number {
  const { runsScored, ballsFaced, runsConceded, ballsBowled } = params;
  const forRate = ballsFaced > 0 ? (runsScored * 6) / ballsFaced : 0;
  const againstRate = ballsBowled > 0 ? (runsConceded * 6) / ballsBowled : 0;
  return Math.round((forRate - againstRate + Number.EPSILON) * 10000) / 10000;
}

export interface PlayerMatchPerformanceInput {
  playerId: string;
  teamId: string;
  runs?: number;
  ballsFaced?: number;
  fours?: number;
  sixes?: number;
  isNotOut?: boolean;
  wickets?: number;
  maidens?: number;
  legalBallsBowled?: number;
  runsConceded?: number;
  fieldingDismissals?: number;
}

export interface AutoMotmCandidate {
  playerId: string;
  teamId: string;
  impactPoints: number;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  wickets: number;
  runsConceded: number;
  legalBallsBowled: number;
  fieldingDismissals: number;
}

export function computePlayerMatchImpactPoints(
  stat: {
    runs: number;
    ballsFaced: number;
    fours: number;
    sixes: number;
    notOutInnings: number;
    wickets: number;
    maidens: number;
    legalBallsBowled: number;
    runsConceded: number;
    fieldingDismissals: number;
  },
  isWinningSide: boolean
): number {
  let pts = 0;

  // Batting contribution
  pts += stat.runs;
  pts += stat.fours * 1;
  pts += stat.sixes * 2;
  if (stat.runs >= 100) pts += 24;
  else if (stat.runs >= 50) pts += 16;
  else if (stat.runs >= 30) pts += 8;
  if (stat.notOutInnings > 0 && stat.runs >= 12) pts += 4;
  if (stat.ballsFaced >= 6) {
    const sr = (stat.runs * 100) / stat.ballsFaced;
    if (sr >= 180) pts += 10;
    else if (sr >= 140) pts += 6;
    else if (sr < 80) pts -= 4;
  }

  // Bowling contribution
  pts += stat.wickets * 25;
  pts += stat.maidens * 10;
  if (stat.wickets >= 4) pts += 14;
  else if (stat.wickets >= 3) pts += 9;
  else if (stat.wickets >= 2) pts += 4;
  if (stat.legalBallsBowled >= 6) {
    const econ = (stat.runsConceded * 6) / stat.legalBallsBowled;
    if (econ <= 5) pts += 12;
    else if (econ <= 7.5) pts += 6;
    else if (econ >= 12) pts -= 5;
  }

  // Fielding & Winning side bonus
  pts += stat.fieldingDismissals * 10;
  if (isWinningSide) pts += 12;

  return Math.round(pts * 10) / 10;
}

export function computeAutoMotm(params: {
  performances: PlayerMatchPerformanceInput[];
  winnerTeamId: string | null;
}): {
  recommended: AutoMotmCandidate | null;
  ranked: AutoMotmCandidate[];
} {
  const agg = new Map<
    string,
    {
      teamId: string;
      runs: number;
      ballsFaced: number;
      fours: number;
      sixes: number;
      notOutInnings: number;
      wickets: number;
      maidens: number;
      legalBallsBowled: number;
      runsConceded: number;
      fieldingDismissals: number;
    }
  >();

  for (const row of params.performances) {
    if (!row.playerId) continue;
    const cur = agg.get(row.playerId) ?? {
      teamId: row.teamId,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      notOutInnings: 0,
      wickets: 0,
      maidens: 0,
      legalBallsBowled: 0,
      runsConceded: 0,
      fieldingDismissals: 0,
    };
    if (!cur.teamId && row.teamId) cur.teamId = row.teamId;
    cur.runs += row.runs ?? 0;
    cur.ballsFaced += row.ballsFaced ?? 0;
    cur.fours += row.fours ?? 0;
    cur.sixes += row.sixes ?? 0;
    if (row.isNotOut) cur.notOutInnings += 1;
    cur.wickets += row.wickets ?? 0;
    cur.maidens += row.maidens ?? 0;
    cur.legalBallsBowled += row.legalBallsBowled ?? 0;
    cur.runsConceded += row.runsConceded ?? 0;
    cur.fieldingDismissals += row.fieldingDismissals ?? 0;
    agg.set(row.playerId, cur);
  }

  const ranked: AutoMotmCandidate[] = [];
  for (const [playerId, st] of agg.entries()) {
    const participated =
      st.runs > 0 ||
      st.ballsFaced > 0 ||
      st.wickets > 0 ||
      st.legalBallsBowled > 0 ||
      st.fieldingDismissals > 0;
    if (!participated) continue;
    const isWinner = Boolean(params.winnerTeamId && st.teamId === params.winnerTeamId);
    ranked.push({
      playerId,
      teamId: st.teamId,
      impactPoints: computePlayerMatchImpactPoints(st, isWinner),
      runs: st.runs,
      ballsFaced: st.ballsFaced,
      fours: st.fours,
      sixes: st.sixes,
      wickets: st.wickets,
      runsConceded: st.runsConceded,
      legalBallsBowled: st.legalBallsBowled,
      fieldingDismissals: st.fieldingDismissals,
    });
  }

  ranked.sort(
    (a, b) =>
      b.impactPoints - a.impactPoints ||
      b.runs + b.wickets * 22 - (a.runs + a.wickets * 22) ||
      b.runs - a.runs ||
      b.wickets - a.wickets ||
      a.runsConceded - b.runsConceded
  );

  return {
    recommended: ranked[0] ?? null,
    ranked,
  };
}

export interface SeriesMvpInputRow {
  playerId: string;
  teamId: string;
  runs?: number;
  ballsFaced?: number;
  fours?: number;
  sixes?: number;
  notOut?: boolean;
  wickets?: number;
  maidens?: number;
  legalBallsBowled?: number;
  runsConceded?: number;
  fieldingDismissals?: number;
  motmAwards?: number;
}

export interface SeriesMvpCandidate {
  playerId: string;
  teamId: string;
  impactPoints: number;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  wickets: number;
  maidens: number;
  legalBallsBowled: number;
  runsConceded: number;
  fieldingDismissals: number;
  motmAwards: number;
}

export function computeSeriesMvpRanking(rows: SeriesMvpInputRow[]): SeriesMvpCandidate[] {
  const agg = new Map<string, Omit<SeriesMvpCandidate, 'impactPoints' | 'playerId'> & { notOuts: number }>();

  for (const r of rows) {
    if (!r.playerId) continue;
    const cur = agg.get(r.playerId) ?? {
      teamId: r.teamId,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      notOuts: 0,
      wickets: 0,
      maidens: 0,
      legalBallsBowled: 0,
      runsConceded: 0,
      fieldingDismissals: 0,
      motmAwards: 0,
    };
    if (!cur.teamId && r.teamId) cur.teamId = r.teamId;
    cur.runs += r.runs ?? 0;
    cur.ballsFaced += r.ballsFaced ?? 0;
    cur.fours += r.fours ?? 0;
    cur.sixes += r.sixes ?? 0;
    if (r.notOut) cur.notOuts += 1;
    cur.wickets += r.wickets ?? 0;
    cur.maidens += r.maidens ?? 0;
    cur.legalBallsBowled += r.legalBallsBowled ?? 0;
    cur.runsConceded += r.runsConceded ?? 0;
    cur.fieldingDismissals += r.fieldingDismissals ?? 0;
    cur.motmAwards += r.motmAwards ?? 0;
    agg.set(r.playerId, cur);
  }

  const ranked: SeriesMvpCandidate[] = [];
  for (const [playerId, st] of agg.entries()) {
    const participated =
      st.runs > 0 ||
      st.ballsFaced > 0 ||
      st.wickets > 0 ||
      st.legalBallsBowled > 0 ||
      st.fieldingDismissals > 0 ||
      st.motmAwards > 0;
    if (!participated) continue;

    const basePts = computePlayerMatchImpactPoints(
      {
        runs: st.runs,
        ballsFaced: st.ballsFaced,
        fours: st.fours,
        sixes: st.sixes,
        notOutInnings: st.notOuts,
        wickets: st.wickets,
        maidens: st.maidens,
        legalBallsBowled: st.legalBallsBowled,
        runsConceded: st.runsConceded,
        fieldingDismissals: st.fieldingDismissals,
      },
      false
    );
    const impactPoints = Math.round((basePts + st.motmAwards * 25) * 10) / 10;

    ranked.push({
      playerId,
      teamId: st.teamId,
      impactPoints,
      runs: st.runs,
      ballsFaced: st.ballsFaced,
      fours: st.fours,
      sixes: st.sixes,
      wickets: st.wickets,
      maidens: st.maidens,
      legalBallsBowled: st.legalBallsBowled,
      runsConceded: st.runsConceded,
      fieldingDismissals: st.fieldingDismissals,
      motmAwards: st.motmAwards,
    });
  }

  ranked.sort(
    (a, b) =>
      b.impactPoints - a.impactPoints ||
      b.motmAwards - a.motmAwards ||
      b.runs + b.wickets * 22 - (a.runs + a.wickets * 22)
  );
  return ranked;
}

