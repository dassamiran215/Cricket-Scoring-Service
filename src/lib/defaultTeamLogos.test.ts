import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_TEAM_LOGOS,
  DEFAULT_TEAM_LOGO_IDS,
  assignUniqueDefaultLogosToTeams,
  isDefaultTeamLogoToken,
  pickNextAvailableDefaultLogo,
  resolveTeamLogoUrl,
} from './defaultTeamLogos';

test('defines 16 distinct default logos with valid SVG data URIs', () => {
  assert.equal(DEFAULT_TEAM_LOGOS.length, 16);
  assert.equal(DEFAULT_TEAM_LOGO_IDS.length, 16);

  const uniqueIds = new Set(DEFAULT_TEAM_LOGO_IDS);
  const uniqueSvgs = new Set(DEFAULT_TEAM_LOGOS.map((l) => l.svg));
  assert.equal(uniqueIds.size, 16);
  assert.equal(uniqueSvgs.size, 16);

  for (const id of DEFAULT_TEAM_LOGO_IDS) {
    assert.equal(isDefaultTeamLogoToken(id), true);
    const resolved = resolveTeamLogoUrl(id);
    assert.equal(resolved.startsWith('data:image/svg+xml;utf8,'), true);
    assert.equal(decodeURIComponent(resolved).includes('<svg'), true);
  }
});

test('assigns distinct default logos sequentially up to 16 teams without reuse', () => {
  const teams = Array.from({ length: 18 }, (_, i) => ({
    id: `team-${String(i + 1).padStart(2, '0')}`,
    logo_url: '',
    created_at: `2026-01-01T00:${String(i).padStart(2, '0')}:00.000Z`,
  }));

  const res = assignUniqueDefaultLogosToTeams(teams);
  const assignedDefaults = res.teams.slice(0, 16).map((t) => t.logo_url);
  assert.equal(new Set(assignedDefaults).size, 16);
  assert.deepEqual(assignedDefaults, DEFAULT_TEAM_LOGO_IDS);

  // Teams #17 and #18 must NOT reuse any of the 16 default logos
  assert.equal(res.teams[16].logo_url, '');
  assert.equal(res.teams[17].logo_url, '');
  assert.equal(res.backfillUpdates.length, 16);
});

test('preserves custom logos and reclaims released default logo slots', () => {
  const customLogo = 'data:image/png;base64,AAAA';
  const teams = [
    { id: 't1', logo_url: 'default://crest-01', created_at: '2026-01-01T00:00:00Z' },
    // t2 previously had crest-02, then uploaded a custom PNG -> crest-02 is now free
    { id: 't2', logo_url: customLogo, created_at: '2026-01-01T00:01:00Z' },
    { id: 't3', logo_url: 'default://crest-03', created_at: '2026-01-01T00:02:00Z' },
  ];

  const next = pickNextAvailableDefaultLogo(teams);
  assert.equal(next, 'default://crest-02');

  const assigned = assignUniqueDefaultLogosToTeams([
    ...teams,
    { id: 't4', logo_url: '', created_at: '2026-01-01T00:03:00Z' },
  ]);
  assert.equal(assigned.logoById['t2'], customLogo);
  assert.equal(assigned.logoById['t4'], 'default://crest-02');
});

test('deduplicates accidental duplicate default tokens and stays deterministic regardless of input order', () => {
  const inOrder = [
    { id: 'a', logo_url: 'default://crest-05', created_at: '2026-01-01T00:00:00Z' },
    { id: 'b', logo_url: 'default://crest-05', created_at: '2026-01-01T00:01:00Z' },
    { id: 'c', logo_url: '', created_at: '2026-01-01T00:02:00Z' },
  ];
  const reversed = [...inOrder].reverse();

  const res1 = assignUniqueDefaultLogosToTeams(inOrder);
  const res2 = assignUniqueDefaultLogosToTeams(reversed);

  assert.deepEqual(res1.logoById, res2.logoById);
  assert.equal(res1.logoById['a'], 'default://crest-05');
  assert.equal(res1.logoById['b'], 'default://crest-01');
  assert.equal(res1.logoById['c'], 'default://crest-02');
});

test('returns null from pickNextAvailableDefaultLogo when all 16 default slots are taken', () => {
  const full16 = DEFAULT_TEAM_LOGO_IDS.map((id, i) => ({
    id: `t-${i}`,
    logo_url: id,
    created_at: `2026-01-01T00:${String(i).padStart(2, '0')}:00Z`,
  }));
  assert.equal(pickNextAvailableDefaultLogo(full16), null);

  // If one team switches to a custom upload, 1 slot becomes available again
  const withCustom = full16.map((t, i) =>
    i === 7 ? { ...t, logo_url: 'https://example.com/logo.png' } : t
  );
  assert.equal(pickNextAvailableDefaultLogo(withCustom), 'default://crest-08');
});
