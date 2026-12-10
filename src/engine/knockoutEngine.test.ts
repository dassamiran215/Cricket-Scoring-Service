import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyWheelSpinStep,
  computeKnockoutProgress,
  computeRoundDrawPlan,
  createInitialWheelDraw,
} from './knockoutEngine.ts';
import type { Match, Team, Tournament } from '../types/database.ts';

function makeTeam(id: string, name: string): Team {
  return {
    id,
    name,
    short_code: id.toUpperCase(),
    logo_url: '',
    home_village: '',
    primary_color: '#fbbf24',
    created_by: null,
    created_at: '',
    updated_at: '',
  };
}

function makeTournament(rules_json: Record<string, unknown> = {}): Tournament {
  return {
    id: 't-1',
    name: 'Village Cup',
    short_name: 'VC',
    season: '2026',
    location: '',
    organizer_name: '',
    match_format: 'T10',
    default_overs: 10,
    default_max_overs_per_bowler: 2,
    wide_runs: 1,
    no_ball_runs: 1,
    players_per_side: 11,
    points_win: 2,
    points_tie: 1,
    points_no_result: 1,
    rules_json: { formatMode: 'knockout', ...rules_json },
    status: 'live',
    created_by: null,
    created_at: '',
    updated_at: '',
  };
}

function makeCompletedMatch(id: string, num: number, teamAId: string, teamBId: string, winnerId: string): Match {
  return {
    id,
    tournament_id: 't-1',
    match_number: num,
    stage: 'league',
    venue: '',
    scheduled_at: null,
    match_format: 'T10',
    overs_per_innings: 10,
    max_overs_per_bowler: 2,
    players_per_side: 11,
    team_a_id: teamAId,
    team_b_id: teamBId,
    team_a_playing_xi: [],
    team_b_playing_xi: [],
    toss_winner_team_id: teamAId,
    toss_decision: 'bat',
    batting_first_team_id: teamAId,
    current_innings_number: 2,
    status: 'completed',
    winner_team_id: winnerId,
    result_type: 'runs',
    result_margin: 10,
    result_summary: `${winnerId} won`,
    player_of_match_id: null,
    scorer_id: null,
    active_overlay_layout: 'tv',
    started_at: null,
    completed_at: null,
    created_by: null,
    created_at: '',
    updated_at: '',
  };
}

test('auto-adaptation math produces exact powers of 2 for 2..16 teams (including 12 & 14)', () => {
  const expected: Record<number, { matches: number; byes: number; nextTeams: number }> = {
    2: { matches: 1, byes: 0, nextTeams: 1 },
    3: { matches: 1, byes: 1, nextTeams: 2 },
    4: { matches: 2, byes: 0, nextTeams: 2 },
    5: { matches: 1, byes: 3, nextTeams: 4 },
    6: { matches: 2, byes: 2, nextTeams: 4 }, // e.g., 12 teams -> 6 R1 winners -> 2 QF + 2 Byes -> 4 SF!
    7: { matches: 3, byes: 1, nextTeams: 4 }, // e.g., 14 teams -> 7 R1 winners -> 3 QF + 1 Bye -> 4 SF!
    8: { matches: 4, byes: 0, nextTeams: 4 }, // e.g., 16 teams -> 8 R1 winners -> 4 QF + 0 Byes -> 4 SF!
    9: { matches: 1, byes: 7, nextTeams: 8 },
    12: { matches: 4, byes: 4, nextTeams: 8 },
    14: { matches: 6, byes: 2, nextTeams: 8 },
    16: { matches: 8, byes: 0, nextTeams: 8 },
  };

  for (const [countStr, exp] of Object.entries(expected)) {
    const count = Number(countStr);
    const plan = computeRoundDrawPlan(count, 2);
    assert.ok(plan);
    assert.equal(plan.matchesCount, exp.matches, `teamCount=${count} matches`);
    assert.equal(plan.byesCount, exp.byes, `teamCount=${count} byes`);
    assert.equal(plan.matchesCount + plan.byesCount, exp.nextTeams, `teamCount=${count} advancing`);
  }
});

test('lottery wheel step-by-step assigns Lucky Byes first, then random pairs for 12-team Round 2 (6 winners)', () => {
  const pool = ['t1', 't2', 't3', 't4', 't5', 't6'];
  let draw = createInitialWheelDraw({ roundNumber: 2, poolTeamIds: pool });
  assert.equal(draw.pendingByesCount, 2);
  assert.equal(draw.status, 'spinning_byes');

  const pairs: { teamAId: string; teamBId: string }[] = [];
  let spinSteps = 0;
  while (draw.status !== 'completed') {
    const res = applyWheelSpinStep(draw, 0);
    spinSteps += 1;
    draw = res.nextDraw;
    if (res.completedPair) {
      pairs.push(res.completedPair);
    }
    if (res.autoPairedFinalTwo) {
      pairs.push(res.autoPairedFinalTwo);
    }
  }

  assert.equal(spinSteps, 4); // 2 byes + 2 spins for Match 1 -> last 2 teams auto-paired!
  assert.equal(draw.byeTeamIds.length, 2);
  assert.equal(pairs.length, 2);
  assert.equal(draw.remainingTeamIds.length, 0);
  const allPlaced = new Set([
    ...draw.byeTeamIds,
    ...pairs.flatMap((p) => [p.teamAId, p.teamBId]),
  ]);
  assert.equal(allPlaced.size, 6);
});

test('8-team wheel draw automatically pairs the final 2 remaining teams without extra spins', () => {
  const pool = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
  let draw = createInitialWheelDraw({ roundNumber: 2, poolTeamIds: pool });
  let spinSteps = 0;
  let finalAutoPair: { teamAId: string; teamBId: string } | null = null;
  while (draw.status !== 'completed') {
    const res = applyWheelSpinStep(draw, 0);
    spinSteps += 1;
    draw = res.nextDraw;
    if (res.autoPairedFinalTwo) {
      finalAutoPair = res.autoPairedFinalTwo;
    }
  }

  assert.equal(spinSteps, 6); // 3 matches spun (6 spins) -> final 2 teams paired automatically as Match 4
  assert.equal(draw.pairedMatches.length, 4);
  assert.ok(finalAutoPair);
  assert.deepEqual(finalAutoPair, { teamAId: 't7', teamBId: 't8' });
});

test('rolling Round 1 allows starting with 2 teams and locks additions once Round 2 starts', () => {
  const teams = [makeTeam('t1', 'Alpha'), makeTeam('t2', 'Bravo')];
  const r1Match = makeCompletedMatch('m1', 1, 't1', 't2', 't1');

  const openProgress = computeKnockoutProgress({
    tournament: makeTournament({ knockout: { formatMode: 'knockout', round1Locked: false, rounds: [], activeWheelDraw: null } }),
    enrolledTeams: teams,
    matches: [r1Match],
  });
  assert.equal(openProgress.canAddOrRemoveTeams, true);
  assert.equal(openProgress.teamStatusById['t1'].status, 'qualified');
  assert.equal(openProgress.teamStatusById['t2'].status, 'eliminated');

  // Now lock Round 1 -> no new team entries allowed
  const lockedProgress = computeKnockoutProgress({
    tournament: makeTournament({ knockout: { formatMode: 'knockout', round1Locked: true, rounds: [], activeWheelDraw: null } }),
    enrolledTeams: teams,
    matches: [r1Match],
  });
  assert.equal(lockedProgress.canAddOrRemoveTeams, false);
});

test('8 teams with 4 completed Round 1 winners unlocks Semi-Finals wheel draw cleanly', () => {
  const teams = Array.from({ length: 8 }, (_, idx) => makeTeam(`t${idx + 1}`, `Team ${idx + 1}`));
  const r1Matches = [
    makeCompletedMatch('m1', 1, 't1', 't2', 't1'),
    makeCompletedMatch('m2', 2, 't3', 't4', 't3'),
    makeCompletedMatch('m3', 3, 't5', 't6', 't5'),
    makeCompletedMatch('m4', 4, 't7', 't8', 't7'),
  ];

  const ready = computeKnockoutProgress({
    tournament: makeTournament(),
    enrolledTeams: teams,
    matches: r1Matches,
  });

  assert.equal(ready.canLockRound1, true);
  assert.equal(ready.canStartNextDraw, true);
  assert.equal(ready.advancingTeamIds.length, 4);
  assert.equal(ready.nextDrawPlan?.roundName, 'Semi-Finals');
  assert.equal(ready.nextDrawPlan?.matchesCount, 2);
  assert.equal(ready.nextDrawPlan?.byesCount, 0);

  // If one match had no winner (tie without Super Over), reason explains cleanly
  const tiedMatches = r1Matches.map((m, idx) =>
    idx === 3 ? { ...m, winner_team_id: null, result_type: 'tie' as const } : m
  );
  const blocked = computeKnockoutProgress({
    tournament: makeTournament(),
    enrolledTeams: teams,
    matches: tiedMatches,
  });
  assert.equal(blocked.canStartNextDraw, false);
  assert.match(blocked.nextDrawReason || '', /no winner/i);
});

test('2 Semi-Final winners trigger direct Final auto-pairing without a wheel draw', () => {
  const teams = Array.from({ length: 4 }, (_, idx) => makeTeam(`t${idx + 1}`, `Team ${idx + 1}`));
  const r1Matches = [
    makeCompletedMatch('m1', 1, 't1', 't2', 't1'),
    makeCompletedMatch('m2', 2, 't3', 't4', 't3'),
  ];
  const progress = computeKnockoutProgress({
    tournament: makeTournament({
      knockout: {
        formatMode: 'knockout',
        round1Locked: true,
        rounds: [
          { roundNumber: 1, name: 'Semi-Finals', stage: 'semi_final', byeTeamIds: [], matchIds: ['m1', 'm2'], locked: true },
        ],
        activeWheelDraw: null,
      },
    }),
    enrolledTeams: teams,
    matches: r1Matches,
  });

  assert.equal(progress.nextDrawPlan?.stage, 'final');
  assert.deepEqual(progress.advancingTeamIds, ['t1', 't3']);
  assert.equal(progress.isFinalAutoPair, true);
  assert.equal(progress.needsWheelDraw, false);
});

