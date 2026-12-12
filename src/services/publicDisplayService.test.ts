import assert from 'node:assert/strict';
import test from 'node:test';
import type { Match, Player, Tournament } from '../types/database';
import {
  DEFAULT_KUTKI_BANNER_PATH,
  MATCH_INTRO_HOLD_MS,
  MAX_HYDRATED_VIDEO_AD_AGE_MS,
  formatPlayingSquadLabel,
  isAdEndedLocally,
  isCountdownCastActive,
  markAdEndedLocally,
  parseCountdownCast,
  parseCustomSounds,
  parseSoundFxTrigger,
  parseTournamentLedConfig,
  parseYouTubeCast,
  resolveEffectiveTournamentBannerUrl,
  resolveMatchIntroRemainingMs,
  resolvePlayingSquads,
  sanitizeHydratedAd,
  sanitizeSoundboardAudioUrl,
  type ActiveAdTakeover,
} from './publicDisplayService';

function makeAd(overrides: Partial<ActiveAdTakeover> = {}): ActiveAdTakeover {
  return {
    id: 'ad-1',
    title: 'Sponsor Spot',
    mediaType: 'video',
    mimeType: 'video/mp4',
    publicUrl: 'https://example.com/ad.mp4',
    startedAt: new Date().toISOString(),
    triggeredByMatchId: 'match-1',
    ...overrides,
  };
}

test('sanitizeHydratedAd keeps fresh video ads and drops expired or undated video ads', () => {
  const freshVideo = makeAd({
    id: 'ad-fresh-video',
    startedAt: new Date(Date.now() - 30_000).toISOString(),
  });
  assert.equal(sanitizeHydratedAd(freshVideo)?.id, 'ad-fresh-video');

  const expiredVideo = makeAd({
    id: 'ad-expired-video',
    startedAt: new Date(Date.now() - MAX_HYDRATED_VIDEO_AD_AGE_MS - 5_000).toISOString(),
  });
  assert.equal(sanitizeHydratedAd(expiredVideo), null);

  const undatedVideo = makeAd({
    id: 'ad-undated-video',
    startedAt: '',
  });
  assert.equal(sanitizeHydratedAd(undatedVideo), null);
});

test('markAdEndedLocally prevents the same ad instance from replaying while allowing re-pushes', () => {
  const originalInstance = makeAd({
    id: 'ad-replay-test',
    startedAt: '2026-12-10T01:00:00.000Z',
    mediaType: 'image',
    mimeType: 'image/png',
    publicUrl: 'https://example.com/banner.png',
  });

  assert.equal(isAdEndedLocally(originalInstance), false);
  assert.equal(sanitizeHydratedAd(originalInstance)?.id, 'ad-replay-test');

  markAdEndedLocally(originalInstance);

  assert.equal(isAdEndedLocally(originalInstance), true);
  assert.equal(sanitizeHydratedAd(originalInstance), null);

  // A subsequent intentional Push Ad creates a new startedAt timestamp
  const repushedInstance = makeAd({
    ...originalInstance,
    startedAt: new Date().toISOString(),
  });
  assert.equal(isAdEndedLocally(repushedInstance), false);
  assert.equal(sanitizeHydratedAd(repushedInstance)?.startedAt, repushedInstance.startedAt);
});

test('resolveEffectiveTournamentBannerUrl preserves Kutki default unless explicitly cleared with timestamp', () => {
  const kutkiTournament = {
    id: 't-kutki',
    name: 'Kutki Uncapped Cricket Association Season 4',
    rules_json: {},
  } as unknown as Tournament;

  assert.equal(
    resolveEffectiveTournamentBannerUrl(kutkiTournament, undefined),
    `/${DEFAULT_KUTKI_BANNER_PATH}`
  );
  assert.equal(
    resolveEffectiveTournamentBannerUrl(kutkiTournament, ''),
    `/${DEFAULT_KUTKI_BANNER_PATH}`
  );

  const explicitlyClearedKutki = {
    id: 't-kutki-cleared',
    name: 'Kutki Uncapped Cricket Association Season 4',
    rules_json: {
      ledDisplay: {
        tournamentBannerUrl: '',
        tournamentBannerUpdatedAt: '2026-12-10T03:00:00.000Z',
      },
    },
  } as unknown as Tournament;

  assert.equal(resolveEffectiveTournamentBannerUrl(explicitlyClearedKutki, ''), '');

  const customBannerTournament = {
    id: 't-custom',
    name: 'Premier Cup',
    rules_json: {
      ledDisplay: {
        tournamentBannerUrl: 'https://example.com/custom-banner.png',
      },
    },
  } as unknown as Tournament;

  assert.equal(
    resolveEffectiveTournamentBannerUrl(customBannerTournament, undefined),
    'https://example.com/custom-banner.png'
  );
});

test('resolveMatchIntroRemainingMs holds 1 minute on intro and switches after 60 seconds', () => {
  const now = new Date('2026-12-11T03:00:00.000Z').getTime();
  assert.equal(resolveMatchIntroRemainingMs(undefined, now), MATCH_INTRO_HOLD_MS);
  assert.equal(
    resolveMatchIntroRemainingMs('2026-12-11T02:59:45.000Z', now),
    45_000
  );
  assert.equal(resolveMatchIntroRemainingMs('2026-12-11T02:59:00.000Z', now), 0);
  assert.equal(resolveMatchIntroRemainingMs('2026-12-11T02:58:30.000Z', now), 0);
  // Future clock skew falls back to holding full 1 minute
  assert.equal(
    resolveMatchIntroRemainingMs('2026-12-11T03:00:20.000Z', now),
    MATCH_INTRO_HOLD_MS
  );
});

function makePlayer(id: string, teamId: string, idx: number, overrides: Partial<Player> = {}): Player {
  return {
    id,
    team_id: teamId,
    full_name: `Player ${idx}`,
    jersey_number: idx,
    batting_style: 'right_hand',
    bowling_style: 'right_arm_medium',
    role: 'batsman',
    is_captain: false,
    is_wicket_keeper: false,
    photo_url: '',
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

test('resolvePlayingSquads resolves applicable Playing 9 or Playing XI for both teams', () => {
  const playersById: Record<string, Player> = {};
  const aIds: string[] = [];
  const bIds: string[] = [];
  for (let i = 1; i <= 11; i++) {
    const pa = makePlayer(`a-${i}`, 'team-a', i, { is_captain: i === 1 });
    const pb = makePlayer(`b-${i}`, 'team-b', i, { is_wicket_keeper: i === 2 });
    playersById[pa.id] = pa;
    playersById[pb.id] = pb;
    aIds.push(pa.id);
    bIds.push(pb.id);
  }

  const nineAsideMatch = {
    team_a_id: 'team-a',
    team_b_id: 'team-b',
    team_a_playing_xi: aIds.slice(0, 9),
    team_b_playing_xi: bIds.slice(0, 9),
    players_per_side: 9,
  } as Pick<
    Match,
    'team_a_id' | 'team_b_id' | 'team_a_playing_xi' | 'team_b_playing_xi' | 'players_per_side'
  >;

  const nineRes = resolvePlayingSquads({
    match: nineAsideMatch,
    playersById,
  });
  assert.equal(nineRes.teamAPlayers.length, 9);
  assert.equal(nineRes.teamBPlayers.length, 9);
  assert.equal(nineRes.squadSize, 9);
  assert.equal(nineRes.squadLabel, 'PLAYING 9');

  const elevenAsideMatch = {
    team_a_id: 'team-a',
    team_b_id: 'team-b',
    team_a_playing_xi: aIds,
    team_b_playing_xi: bIds,
    players_per_side: 11,
  } as Pick<
    Match,
    'team_a_id' | 'team_b_id' | 'team_a_playing_xi' | 'team_b_playing_xi' | 'players_per_side'
  >;

  const elevenRes = resolvePlayingSquads({
    match: elevenAsideMatch,
    playersById,
  });
  assert.equal(elevenRes.teamAPlayers.length, 11);
  assert.equal(elevenRes.teamBPlayers.length, 11);
  assert.equal(elevenRes.squadSize, 11);
  assert.equal(elevenRes.squadLabel, 'PLAYING XI');
  assert.equal(formatPlayingSquadLabel(7), 'PLAYING 7');
});

test('parseYouTubeCast, parseSoundFxTrigger, parseCustomSounds, and sanitizeSoundboardAudioUrl validate payloads', () => {
  assert.equal(parseYouTubeCast({ videoId: 'invalid', title: 'Bad' }), null);
  const yt = parseYouTubeCast({
    videoId: 'dQw4w9WgXcQ',
    title: 'IPL Highlights',
    channel: 'IPL',
    action: 'pause',
    muted: true,
    updatedAt: '2026-12-11T04:00:00.000Z',
  });
  assert.deepEqual(yt, {
    videoId: 'dQw4w9WgXcQ',
    title: 'IPL Highlights',
    channel: 'IPL',
    action: 'pause',
    muted: true,
    updatedAt: '2026-12-11T04:00:00.000Z',
  });

  const fx = parseSoundFxTrigger({
    id: 'crackers',
    presetId: 'crackers',
    title: 'Crackers & Fireworks',
    nonce: '123-abc',
    triggeredAt: '2026-12-11T04:00:00.000Z',
  });
  assert.equal(fx?.presetId, 'crackers');
  assert.equal(parseSoundFxTrigger({ id: 'empty', nonce: '123' }), null);

  assert.equal(sanitizeSoundboardAudioUrl('https://cdn.example.com/ipl.mp3'), 'https://cdn.example.com/ipl.mp3');
  assert.throws(() => sanitizeSoundboardAudioUrl('javascript:alert(1)'));

  const customList = parseCustomSounds([
    { id: 's1', title: 'IPL Sound', audioUrl: 'https://cdn.example.com/ipl.mp3', createdAt: '2026-12-11T04:00:00.000Z' },
    { id: '', title: 'Broken', audioUrl: '' },
  ]);
  assert.equal(customList.length, 1);
  assert.equal(customList[0].title, 'IPL Sound');

  const cfg = parseTournamentLedConfig({
    ledDisplay: {
      youtubeCast: yt,
      customSounds: customList,
      soundFx: fx,
    },
  });
  assert.equal(cfg.youtubeCast?.videoId, 'dQw4w9WgXcQ');
  assert.equal(cfg.customSounds.length, 1);
  assert.equal(cfg.soundFx?.nonce, '123-abc');
});

test('parseTournamentLedConfig separates Crowd background audio from SFX and parses homeBannerCast', () => {
  const defaults = parseTournamentLedConfig({});
  assert.equal(defaults.soundEnabled, true);
  assert.equal(defaults.soundVolume, 40);
  assert.equal(defaults.sfxEnabled, true);
  assert.equal(defaults.sfxVolume, 85);
  assert.equal(defaults.homeBannerCast, false);
  assert.equal(defaults.homeBannerCastUpdatedAt, '');

  const mutedCrowdActiveSfx = parseTournamentLedConfig({
    ledDisplay: {
      soundEnabled: false,
      soundVolume: 0,
      sfxEnabled: true,
      sfxVolume: 90,
      homeBannerCast: true,
      homeBannerCastUpdatedAt: '2026-12-11T05:30:00.000Z',
    },
  });
  assert.equal(mutedCrowdActiveSfx.soundEnabled, false);
  assert.equal(mutedCrowdActiveSfx.soundVolume, 0);
  assert.equal(mutedCrowdActiveSfx.sfxEnabled, true);
  assert.equal(mutedCrowdActiveSfx.sfxVolume, 90);
  assert.equal(mutedCrowdActiveSfx.homeBannerCast, true);
  assert.equal(mutedCrowdActiveSfx.homeBannerCastUpdatedAt, '2026-12-11T05:30:00.000Z');
});

test('parseCountdownCast, isCountdownCastActive, and stop soundFx actions validate correctly', () => {
  const activeStart = new Date(Date.now() - 3_000).toISOString();
  const parsed = parseCountdownCast({
    id: 'cd-1',
    matchId: 'match-1',
    durationSec: 10,
    startedAt: activeStart,
  });
  assert.ok(parsed);
  assert.equal(parsed?.durationSec, 10);
  assert.equal(isCountdownCastActive(parsed), true);

  const expired = parseCountdownCast({
    id: 'cd-old',
    durationSec: 10,
    startedAt: new Date(Date.now() - 25_000).toISOString(),
  });
  assert.equal(isCountdownCastActive(expired), false);
  assert.equal(parseCountdownCast({ id: '', startedAt: activeStart }), null);

  const stopFx = parseSoundFxTrigger({
    id: '__stop__',
    title: 'Stop Sound',
    action: 'stop',
    nonce: 'stop-999',
    triggeredAt: activeStart,
  });
  assert.ok(stopFx);
  assert.equal(stopFx?.action, 'stop');
});

