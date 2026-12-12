import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAutoMotm,
  computeMatchResult,
  computeNetRunRate,
  computeSeriesMvpRanking,
  computeSuperOverResult,
  editDeliveryAndRecalculate,
  replayInnings,
  undoLastDelivery,
  type DeliveryInput,
  type InningsRules,
} from './cricketEngine.ts';

const baseRules: InningsRules = {
  totalOvers: 5,
  maxOversPerBowler: 2,
  playersPerSide: 11,
  wideRuns: 1,
  noBallRuns: 1,
  targetRuns: null,
  openingStrikerId: 'p1',
  openingNonStrikerId: 'p2',
  openingBowlerId: 'b1',
};

function ball(
  seq: number,
  overrides: Partial<DeliveryInput> = {}
): DeliveryInput {
  return {
    clientDeliveryId: `cid-${seq}`,
    sequenceNo: seq,
    bowlerId: 'b1',
    runsOffBat: 0,
    extraType: 'none',
    extraRuns: 0,
    ...overrides,
  };
}

test('normal deliveries and strike rotation (0, 1, 2, 3, 4, 6)', () => {
  const deliveries: DeliveryInput[] = [
    ball(1, { runsOffBat: 1 }), // p1 -> 1, strike -> p2
    ball(2, { runsOffBat: 4 }), // p2 -> 4, strike stays p2
    ball(3, { runsOffBat: 3 }), // p2 -> 7, strike -> p1
    ball(4, { runsOffBat: 6 }), // p1 -> 7, strike stays p1
    ball(5, { runsOffBat: 2 }), // p1 -> 9, strike stays p1
    ball(6, { runsOffBat: 0 }), // p1 -> 9, over ends -> strike rotates to p2!
  ];

  const state = replayInnings(baseRules, deliveries);
  assert.equal(state.totalRuns, 16);
  assert.equal(state.wickets, 0);
  assert.equal(state.legalBalls, 6);
  assert.equal(state.oversDisplay, '1.0');
  assert.equal(state.batters['p1'].runs, 9);
  assert.equal(state.batters['p1'].ballsFaced, 4);
  assert.equal(state.batters['p1'].sixes, 1);
  assert.equal(state.batters['p2'].runs, 7);
  assert.equal(state.batters['p2'].ballsFaced, 2);
  assert.equal(state.batters['p2'].fours, 1);
  assert.equal(state.strikerId, 'p2');
  assert.equal(state.nonStrikerId, 'p1');
  assert.equal(state.awaitingNewBowler, true);
  assert.equal(state.bowlers['b1'].oversDisplay, '1.0');
  assert.equal(state.bowlers['b1'].runsConceded, 16);
  assert.equal(state.bowlers['b1'].maidens, 0);
});

test('wides, no-balls, byes, leg-byes, and maiden preservation on byes', () => {
  const deliveries: DeliveryInput[] = [
    // Over 1 by b1: only byes/leg-byes scored -> should STILL be a maiden for b1!
    ball(1, { extraType: 'bye', extraRuns: 1 }), // strike -> p2
    ball(2, { extraType: 'leg_bye', extraRuns: 2 }), // strike stays p2
    ball(3, { extraType: 'none', runsOffBat: 0 }),
    ball(4, { extraType: 'none', runsOffBat: 0 }),
    ball(5, { extraType: 'none', runsOffBat: 0 }),
    ball(6, { extraType: 'none', runsOffBat: 0 }), // end of over 1 -> strike -> p1
    // Over 2 by b2: wide + 1 run, no-ball + 4 off bat
    ball(7, { bowlerId: 'b2', extraType: 'wide', extraRuns: 1 }), // 2 wides, crossed -> p2
    ball(8, { bowlerId: 'b2', extraType: 'no_ball', runsOffBat: 4 }), // 1 NB + 4 bat = 5 runs, p2 faces ball
  ];

  const state = replayInnings(baseRules, deliveries);
  assert.equal(state.totalRuns, 10);
  assert.equal(state.legalBalls, 6);
  assert.equal(state.oversDisplay, '1.0');
  assert.equal(state.extrasTotal, 6); // 1B + 2Lb + 2Wd + 1Nb
  assert.equal(state.extrasByes, 1);
  assert.equal(state.extrasLegByes, 2);
  assert.equal(state.extrasWides, 2);
  assert.equal(state.extrasNoBalls, 1);

  assert.equal(state.bowlers['b1'].maidens, 1);
  assert.equal(state.bowlers['b1'].runsConceded, 0);

  assert.equal(state.bowlers['b2'].legalBalls, 0);
  assert.equal(state.bowlers['b2'].wides, 1);
  assert.equal(state.bowlers['b2'].noBalls, 1);
  assert.equal(state.bowlers['b2'].runsConceded, 7); // 2Wd + 1Nb + 4 bat

  // p2 faced ball 2 (Lb), ball 3-6 (0s), and ball 8 (Nb + 4) -> 6 balls faced, 4 runs
  assert.equal(state.batters['p2'].runs, 4);
  assert.equal(state.batters['p2'].ballsFaced, 6);
  assert.equal(state.batters['p2'].fours, 1);
});

test('wickets: bowled, stumped off wide, and run-out with runs completed', () => {
  const deliveries: DeliveryInput[] = [
    // Ball 1: p1 bowled by b1, p3 comes in at striker end
    ball(1, {
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayerId: 'p1',
      newBatsmanId: 'p3',
    }),
    // Wide + stumped: legal balls stay at 1, b1 gets wicket, p4 enters
    ball(2, {
      extraType: 'wide',
      extraRuns: 0,
      isWicket: true,
      wicketType: 'stumped',
      dismissedPlayerId: 'p3',
      fielderId: 'wk1',
      newBatsmanId: 'p4',
    }),
    // Ball 2 (legal): p4 hits 1 and p2 is run out at striker's end going for 2nd!
    // Since 1 run completed, p4 crossed to non-striker end and p2 crossed to striker end.
    // p2 is dismissed -> new batsman p5 enters at striker end!
    ball(3, {
      runsOffBat: 1,
      isWicket: true,
      wicketType: 'run_out',
      dismissedPlayerId: 'p2',
      fielderId: 'f1',
      newBatsmanId: 'p5',
    }),
  ];

  const state = replayInnings(baseRules, deliveries);
  assert.equal(state.wickets, 3);
  assert.equal(state.legalBalls, 2);
  assert.equal(state.totalRuns, 2); // 1 wide + 1 run off bat
  assert.equal(state.bowlers['b1'].wickets, 2); // bowled + stumped, NOT run_out
  assert.equal(state.batters['p4'].runs, 1);
  assert.equal(state.strikerId, 'p5');
  assert.equal(state.nonStrikerId, 'p4');
});

test('retired hurt does not count as wicket and retired out counts as wicket', () => {
  const deliveries: DeliveryInput[] = [
    ball(1, { runsOffBat: 2 }),
    ball(2, {
      isWicket: true,
      wicketType: 'retired_hurt',
      dismissedPlayerId: 'p1',
      newBatsmanId: 'p3',
    }),
    ball(3, {
      isWicket: true,
      wicketType: 'retired_out',
      dismissedPlayerId: 'p3',
      newBatsmanId: 'p4',
    }),
  ];

  const state = replayInnings(baseRules, deliveries);
  assert.equal(state.wickets, 1); // only retired_out counts
  assert.equal(state.legalBalls, 1); // retirements do not consume legal balls
  assert.equal(state.batters['p1'].isRetiredHurt, true);
  assert.equal(state.batters['p1'].isOut, false);
  assert.equal(state.batters['p3'].isOut, true);
  assert.equal(state.strikerId, 'p4');
});

test('undo last delivery and edit previous delivery recalculate entire scorecard accurately', () => {
  const initial: DeliveryInput[] = [
    ball(1, { runsOffBat: 1 }),
    ball(2, { runsOffBat: 4 }),
    ball(3, { runsOffBat: 6 }),
  ];

  // Edit ball 2 from 4 to 0 -> strike & totals recalculate
  const { updatedDeliveries, state: editedState } = editDeliveryAndRecalculate(
    baseRules,
    initial,
    2,
    { runsOffBat: 0 }
  );
  assert.equal(editedState.totalRuns, 7);
  assert.equal(editedState.batters['p2'].runs, 6);
  assert.equal(editedState.batters['p2'].fours, 0);
  assert.equal(editedState.deliveries[1].isEdited, true);

  // Undo ball 3
  const { state: undoneState } = undoLastDelivery(baseRules, updatedDeliveries);
  assert.equal(undoneState.totalRuns, 1);
  assert.equal(undoneState.legalBalls, 2);
  assert.equal(undoneState.batters['p2'].sixes, 0);
});

test('innings completion: target chased mid-over, all out, and overs completed', () => {
  // 1. Target achieved in 2nd innings
  const chaseRules: InningsRules = {
    ...baseRules,
    totalOvers: 2,
    targetRuns: 10,
  };
  const chaseState = replayInnings(chaseRules, [
    ball(1, { runsOffBat: 6 }),
    ball(2, { runsOffBat: 4 }),
  ]);
  assert.equal(chaseState.isCompleted, true);
  assert.equal(chaseState.completionReason, 'target_achieved');
  assert.equal(chaseState.runsRequired, 0);

  // 2. All out (3 players per side -> 2 wickets max)
  const smallSideRules: InningsRules = { ...baseRules, playersPerSide: 3 };
  const allOutState = replayInnings(smallSideRules, [
    ball(1, { isWicket: true, wicketType: 'bowled', dismissedPlayerId: 'p1', newBatsmanId: 'p3' }),
    ball(2, { isWicket: true, wicketType: 'lbw', dismissedPlayerId: 'p3' }),
  ]);
  assert.equal(allOutState.isCompleted, true);
  assert.equal(allOutState.completionReason, 'all_out');

  // 3. Overs completed (1 over match)
  const oneOverRules: InningsRules = { ...baseRules, totalOvers: 1 };
  const overEndState = replayInnings(oneOverRules, [
    ball(1), ball(2), ball(3), ball(4), ball(5), ball(6),
  ]);
  assert.equal(overEndState.isCompleted, true);
  assert.equal(overEndState.completionReason, 'overs_completed');
  assert.equal(overEndState.awaitingNewBowler, false);
});

test('duplicate delivery prevention and consecutive bowler enforcement', () => {
  assert.throws(
    () =>
      replayInnings(baseRules, [
        ball(1, { clientDeliveryId: 'same-id' }),
        ball(2, { clientDeliveryId: 'same-id' }),
      ]),
    /Duplicate delivery/
  );

  assert.throws(
    () =>
      replayInnings(baseRules, [
        ball(1, { bowlerId: 'b1' }),
        ball(2, { bowlerId: 'b1' }),
        ball(3, { bowlerId: 'b1' }),
        ball(4, { bowlerId: 'b1' }),
        ball(5, { bowlerId: 'b1' }),
        ball(6, { bowlerId: 'b1' }),
        ball(7, { bowlerId: 'b1' }), // consecutive over!
      ]),
    /cannot bowl consecutive overs/
  );
});

test('match result summary and Net Run Rate calculation', () => {
  const winByWickets = computeMatchResult({
    team1Id: 't1',
    team1Name: 'Royal Strikers',
    team1Runs: 105,
    team2Id: 't2',
    team2Name: 'Village XI',
    team2Runs: 108,
    team2Wickets: 3,
    playersPerSide: 11,
  });
  assert.equal(winByWickets.winnerTeamId, 't2');
  assert.equal(winByWickets.summaryText, 'Village XI won by 7 wickets');

  const nrr = computeNetRunRate({
    runsScored: 120,
    ballsFaced: 60,
    runsConceded: 90,
    ballsBowled: 60,
  });
  assert.equal(nrr, 3);
});

test('Super Over innings stops at 2 wickets and computes Super Over result', () => {
  const soRules: InningsRules = {
    ...baseRules,
    totalOvers: 1,
    maxOversPerBowler: 1,
    playersPerSide: 11,
    maxWickets: 2,
  };
  const soState = replayInnings(soRules, [
    ball(1, { runsOffBat: 6 }),
    ball(2, { isWicket: true, wicketType: 'bowled', dismissedPlayerId: 'p1', newBatsmanId: 'p3' }),
    ball(3, { isWicket: true, wicketType: 'caught', dismissedPlayerId: 'p3' }),
  ]);
  assert.equal(soState.wickets, 2);
  assert.equal(soState.isCompleted, true);
  assert.equal(soState.completionReason, 'all_out');

  const res = computeSuperOverResult({
    team1Id: 't1',
    team1Name: 'Alpha',
    team1Runs: 10,
    team2Id: 't2',
    team2Name: 'Bravo',
    team2Runs: 12,
  });
  assert.equal(res.winnerTeamId, 't2');
  assert.equal(res.resultType, 'super_over');
  assert.equal(res.summaryText, 'Bravo won the Super Over');
});

test('5-over chase continues until target crossed or all 30 balls bowled, winning instantly on crossing target', () => {
  // Team 1 scored 75 in 5 overs -> Target is 76
  const chaseRules: InningsRules = {
    ...baseRules,
    totalOvers: 5,
    maxOversPerBowler: 2,
    targetRuns: 76,
  };

  // Team 2 scores 19/0 after 2.2 overs (14 legal balls) and 23/0 after 3 overs -> must NOT end early
  const midChaseDeliveries: DeliveryInput[] = [
    // Over 1 (b1): 11 runs
    ball(1, { bowlerId: 'b1', runsOffBat: 4 }),
    ball(2, { bowlerId: 'b1', runsOffBat: 1 }),
    ball(3, { bowlerId: 'b1', runsOffBat: 2 }),
    ball(4, { bowlerId: 'b1', runsOffBat: 0 }),
    ball(5, { bowlerId: 'b1', runsOffBat: 4 }),
    ball(6, { bowlerId: 'b1', runsOffBat: 0 }),
    // Over 2 (b2): 4 runs
    ball(7, { bowlerId: 'b2', runsOffBat: 1 }),
    ball(8, { bowlerId: 'b2', runsOffBat: 0 }),
    ball(9, { bowlerId: 'b2', runsOffBat: 2 }),
    ball(10, { bowlerId: 'b2', runsOffBat: 0 }),
    ball(11, { bowlerId: 'b2', runsOffBat: 1 }),
    ball(12, { bowlerId: 'b2', runsOffBat: 0 }),
    // Over 3 balls 1-2 (b1): 4 runs -> total 19/0
    ball(13, { bowlerId: 'b1', runsOffBat: 0 }),
    ball(14, { bowlerId: 'b1', runsOffBat: 4 }),
  ];

  const midState = replayInnings(chaseRules, midChaseDeliveries);
  assert.equal(midState.totalRuns, 19);
  assert.equal(midState.oversDisplay, '2.2');
  assert.equal(midState.targetRuns, 76);
  assert.equal(midState.runsRequired, 57);
  assert.equal(midState.ballsRemaining, 16);
  assert.equal(midState.isCompleted, false);
  assert.equal(midState.completionReason, '');

  // Crossing target 76 in over 4 wins immediately without needing remaining balls
  const finishDeliveries: DeliveryInput[] = [
    ...midChaseDeliveries,
    ball(15, { bowlerId: 'b1', runsOffBat: 6 }),
    ball(16, { bowlerId: 'b1', runsOffBat: 6 }),
    ball(17, { bowlerId: 'b1', runsOffBat: 6 }),
    ball(18, { bowlerId: 'b1', runsOffBat: 6 }), // end over 3 -> 43
    ball(19, { bowlerId: 'b2', runsOffBat: 6 }),
    ball(20, { bowlerId: 'b2', runsOffBat: 6 }),
    ball(21, { bowlerId: 'b2', runsOffBat: 6 }),
    ball(22, { bowlerId: 'b2', runsOffBat: 6 }),
    ball(23, { bowlerId: 'b2', runsOffBat: 6 }),
    ball(24, { bowlerId: 'b2', runsOffBat: 4 }), // 77/0 in 4.0 overs
  ];

  const wonState = replayInnings(chaseRules, finishDeliveries);
  assert.equal(wonState.totalRuns, 77);
  assert.equal(wonState.oversDisplay, '4.0');
  assert.equal(wonState.isCompleted, true);
  assert.equal(wonState.completionReason, 'target_achieved');
  assert.equal(wonState.runsRequired, 0);

  // Match result is decided strictly by runs scored, not run rate
  const shortChaseResult = computeMatchResult({
    team1Id: 't1',
    team1Name: 'Borah Brothers',
    team1Runs: 75,
    team2Id: 't2',
    team2Name: 'Maljamuna Starts',
    team2Runs: 60,
    team2Wickets: 2,
    playersPerSide: 11,
  });
  assert.equal(shortChaseResult.winnerTeamId, 't1');
  assert.equal(shortChaseResult.summaryText, 'Borah Brothers won by 15 runs');
});

test('auto MOTM picks all-round / winning-side impact leader deterministically', () => {
  const result = computeAutoMotm({
    winnerTeamId: 't1',
    performances: [
      {
        playerId: 'p-bat-loser',
        teamId: 't2',
        runs: 34,
        ballsFaced: 18,
        fours: 3,
        sixes: 2,
        isNotOut: false,
      },
      {
        playerId: 'p-allrounder-winner',
        teamId: 't1',
        runs: 28,
        ballsFaced: 12,
        fours: 2,
        sixes: 2,
        isNotOut: true,
        wickets: 2,
        maidens: 0,
        legalBallsBowled: 12,
        runsConceded: 8,
        fieldingDismissals: 1,
      },
      {
        playerId: 'p-bowler-winner',
        teamId: 't1',
        wickets: 2,
        maidens: 1,
        legalBallsBowled: 12,
        runsConceded: 7,
      },
    ],
  });

  assert.equal(result.recommended?.playerId, 'p-allrounder-winner');
  assert.equal(result.ranked.length, 3);
  assert.ok(result.ranked[0].impactPoints > result.ranked[1].impactPoints);
  assert.ok(result.ranked[1].impactPoints > result.ranked[2].impactPoints);
});

test('series MVP ranking aggregates match stats and rewards MOTM awards', () => {
  const ranked = computeSeriesMvpRanking([
    {
      playerId: 'p1',
      teamId: 't1',
      runs: 45,
      ballsFaced: 20,
      fours: 4,
      sixes: 3,
      notOut: true,
      wickets: 1,
      legalBallsBowled: 12,
      runsConceded: 14,
      motmAwards: 1,
    },
    {
      playerId: 'p1',
      teamId: 't1',
      runs: 32,
      ballsFaced: 15,
      fours: 3,
      sixes: 2,
      wickets: 2,
      legalBallsBowled: 12,
      runsConceded: 10,
      fieldingDismissals: 1,
      motmAwards: 1,
    },
    {
      playerId: 'p2',
      teamId: 't2',
      runs: 82,
      ballsFaced: 40,
      fours: 8,
      sixes: 4,
      motmAwards: 0,
    },
  ]);

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].playerId, 'p1');
  assert.equal(ranked[0].runs, 77);
  assert.equal(ranked[0].wickets, 3);
  assert.equal(ranked[0].motmAwards, 2);
  assert.ok(ranked[0].impactPoints > ranked[1].impactPoints);
});

test('free hit after no-ball ignores bowled/caught/lbw/hit_wicket while counting runs and allows run-out and stumped', () => {
  // 1. No-ball triggers Free Hit; wide carries Free Hit over; bowled with 1 run off bat keeps batter not out and counts runs
  const state1 = replayInnings(baseRules, [
    ball(1, { extraType: 'no_ball', runsOffBat: 1 }), // nb(1)+1 = 2; p2 on strike, Free Hit active
    ball(2, { extraType: 'wide', extraRuns: 0 }), // wide during Free Hit keeps Free Hit active
    ball(3, {
      runsOffBat: 2,
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayerId: 'p2',
      newBatsmanId: 'p3',
    }), // Free Hit delivery: bowled is NOT OUT, 2 runs still count, Free Hit consumed
  ]);

  assert.equal(state1.totalRuns, 5); // 2 + 1 + 2
  assert.equal(state1.wickets, 0);
  assert.equal(state1.legalBalls, 1);
  assert.equal(state1.isFreeHit, false);
  assert.equal(state1.batters['p2'].isOut, false);
  assert.equal(state1.batters['p2'].runs, 2);
  assert.equal(state1.deliveries[2].isFreeHitDelivery, true);
  assert.equal(state1.deliveries[2].isWicket, false);

  // 2. Caught off a Free Hit with 4 runs is NOT OUT and 4 counts; then stumped / run-out (striker & non-striker) ARE OUT
  const state2 = replayInnings(baseRules, [
    ball(1, { extraType: 'no_ball', runsOffBat: 0 }), // Free Hit active
    ball(2, {
      runsOffBat: 4,
      isWicket: true,
      wicketType: 'caught',
      dismissedPlayerId: 'p1',
      newBatsmanId: 'p3',
    }), // Caught ignored, 4 counts
    ball(3, { extraType: 'no_ball', runsOffBat: 0 }), // Free Hit active again
    ball(4, {
      runsOffBat: 1,
      isWicket: true,
      wicketType: 'run_out',
      dismissedPlayerId: 'p2', // non-striker run out
      fielderId: 'f1',
      newBatsmanId: 'p3',
    }), // Run out COUNTS on Free Hit!
    ball(5, { extraType: 'no_ball', runsOffBat: 0 }), // Free Hit active again
    ball(6, {
      extraType: 'wide',
      isWicket: true,
      wicketType: 'stumped',
      dismissedPlayerId: 'p1',
      fielderId: 'wk1',
      newBatsmanId: 'p4',
    }), // Stumped off wide COUNTS on Free Hit!
  ]);

  assert.equal(state2.wickets, 2);
  assert.equal(state2.batters['p1'].isOut, true);
  assert.equal(state2.batters['p1'].runs, 5); // 4 on caught Free Hit + 1 before non-striker run out
  assert.equal(state2.batters['p2'].isOut, true);
  assert.equal(state2.totalRuns, 9); // 1(nb)+4 + 1(nb)+1 + 1(nb)+1(wd)
});

test('Super Over dismissal with no incoming batters completes innings cleanly instead of trapping scorer', () => {
  const soRules: InningsRules = {
    ...baseRules,
    totalOvers: 1,
    maxOversPerBowler: 1,
    playersPerSide: 2,
    maxWickets: 2,
  };
  const completed = replayInnings(soRules, [
    ball(1, {
      isWicket: true,
      wicketType: 'caught',
      dismissedPlayerId: 'p1',
      newBatsmanId: null,
    }),
  ]);
  assert.equal(completed.wickets, 1);
  assert.equal(completed.isCompleted, true);
  assert.equal(completed.completionReason, 'all_out');
});

test('two-step wicket pauses with awaitingNewBatsman until incoming batsman is assigned, including end-of-over rotation', () => {
  const deliveriesStep1 = [
    ball(1, { runsOffBat: 1 }),
    ball(2, { runsOffBat: 0 }),
    ball(3, { runsOffBat: 2 }),
    ball(4, { runsOffBat: 0 }),
    ball(5, { runsOffBat: 4 }),
    ball(6, {
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayerId: 'p2', // p2 faced ball 6 after single on ball 1
      newBatsmanId: null,
      pendingNewBatsman: true,
    }),
  ];

  const paused = replayInnings(baseRules, deliveriesStep1);
  assert.equal(paused.wickets, 1);
  assert.equal(paused.isCompleted, false);
  assert.equal(paused.awaitingNewBatsman, true);
  assert.equal(paused.awaitingNewBowler, true);
  assert.equal(paused.strikerId, null);
  assert.equal(paused.nonStrikerId, 'p1');
  assert.equal(paused.deliveries[5].isWicket, true);
  assert.equal(paused.deliveries[5].strikerId, 'p2');

  // Step 2: Assign incoming batter p3 onto ball 6
  const deliveriesStep2 = deliveriesStep1.map((d) =>
    d.sequenceNo === 6 ? { ...d, newBatsmanId: 'p3', pendingNewBatsman: false } : d
  );
  const resumed = replayInnings(baseRules, deliveriesStep2);
  assert.equal(resumed.awaitingNewBatsman, false);
  assert.equal(resumed.awaitingNewBowler, true);
  assert.equal(resumed.isCompleted, false);
  // End of over rotated strike so p1 (formerly nonStriker) takes strike over 2, p3 is at non-striker
  assert.equal(resumed.strikerId, 'p1');
  assert.equal(resumed.nonStrikerId, 'p3');
});
