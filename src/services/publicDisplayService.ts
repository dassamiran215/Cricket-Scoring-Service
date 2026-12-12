import { computeSeriesMvpRanking } from '../engine/cricketEngine';
import { assignUniqueDefaultLogosToTeams } from '../lib/defaultTeamLogos';
import { getSupabaseClient } from '../lib/supabase';
import type {
  AdMediaType,
  BattingScorecardRow,
  BowlingScorecardRow,
  Match,
  MatchDelivery,
  MatchEvent,
  MatchInnings,
  OverlayLayout,
  Player,
  Team,
  Tournament,
  TournamentPointRow,
} from '../types/database';
import { resolveTeamLogosMap, sanitizeTournamentBannerUrl } from './tournamentService';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

export interface InningsScorecardBundle {
  innings: MatchInnings;
  battingTeam: Team;
  bowlingTeam: Team;
  battingRows: BattingScorecardRow[];
  bowlingRows: BowlingScorecardRow[];
  deliveries: MatchDelivery[];
}

export interface TournamentPointWithTeam extends TournamentPointRow {
  team: Team;
}

export interface LedMatchBundle {
  match: Match;
  tournament: Tournament;
  teamA: Team;
  teamB: Team;
  playersById: Record<string, Player>;
  inningsBundles: InningsScorecardBundle[];
  activeInningsBundle: InningsScorecardBundle | null;
  recentEvents: MatchEvent[];
  standings: TournamentPointWithTeam[];
  tournamentTeams: Team[];
  tournamentMatches: Match[];
}

export interface BattingLeaderRow {
  player: Player;
  team: Team;
  innings: number;
  notOuts: number;
  runs: number;
  balls: number;
  highestScore: number;
  highestNotOut: boolean;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  average: number;
  strikeRate: number;
}

export interface BowlingLeaderRow {
  player: Player;
  team: Team;
  innings: number;
  legalBalls: number;
  oversDisplay: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  bestWickets: number;
  bestRuns: number;
  economy: number;
}

export interface PotmAwardRow {
  matchId: string;
  matchNumber: number;
  stage: string;
  resultSummary: string;
  player: Player;
  team: Team;
}

export interface SeriesMvpLeaderRow {
  player: Player;
  team: Team;
  impactPoints: number;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  wickets: number;
  maidens: number;
  legalBallsBowled: number;
  runsConceded: number;
  economy: number;
  fieldingDismissals: number;
  motmAwards: number;
}

export interface TournamentStatsBundle {
  tournament: Tournament;
  standings: TournamentPointWithTeam[];
  tournamentTeams: Team[];
  tournamentMatches: Match[];
  battingLeaders: BattingLeaderRow[];
  bowlingLeaders: BowlingLeaderRow[];
  potmAwards: PotmAwardRow[];
  seriesMvpLeaders: SeriesMvpLeaderRow[];
  orangeCap: BattingLeaderRow | null;
  purpleCap: BowlingLeaderRow | null;
  manOfTheSeries: SeriesMvpLeaderRow | null;
}

export interface LedWheelBundle {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
}

export type LedScreenType = 'p4' | 'tv';
export type LedDisplayScale = 'normal' | 'xl';
export type StatsCastTab = 'points' | 'batting' | 'bowling' | 'potm';

export const DEFAULT_KUTKI_BANNER_PATH = 'assets/aistudio/Kutki_Cricket_Season_4_Banner_cbfc2aa1.png';

export function resolvePublicAssetUrl(url: string | undefined | null): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return '';
  if (/^(data:|https?:|blob:)/i.test(trimmed)) return trimmed;
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${trimmed.replace(/^\.?\//, '')}`;
}

export function resolveEffectiveTournamentBannerUrl(
  tournament: Tournament | null | undefined,
  overrideUrl?: string
): string {
  if (typeof overrideUrl === 'string' && overrideUrl.trim()) {
    return resolvePublicAssetUrl(overrideUrl.trim());
  }
  const rawLed = tournament?.rules_json?.ledDisplay as Partial<LedDisplayConfig> | undefined;
  const stored = rawLed?.tournamentBannerUrl;
  if (typeof stored === 'string' && stored.trim()) {
    return resolvePublicAssetUrl(stored.trim());
  }
  const explicitlyCleared =
    typeof overrideUrl === 'string' &&
    overrideUrl.trim() === '' &&
    typeof stored === 'string' &&
    stored.trim() === '' &&
    typeof rawLed?.tournamentBannerUpdatedAt === 'string' &&
    rawLed.tournamentBannerUpdatedAt.length > 0;
  if (explicitlyCleared) {
    return '';
  }
  if (tournament?.name && /kutki/i.test(tournament.name)) {
    return resolvePublicAssetUrl(DEFAULT_KUTKI_BANNER_PATH);
  }
  return '';
}

export function parseStatsCastTab(raw: unknown): StatsCastTab | null {
  if (raw === 'points' || raw === 'batting' || raw === 'bowling' || raw === 'potm') {
    return raw;
  }
  return null;
}

export const MATCH_INTRO_HOLD_MS = 60_000;

export function resolveMatchIntroRemainingMs(
  startedAtIso?: string | null,
  nowMs: number = Date.now()
): number {
  if (!startedAtIso) return MATCH_INTRO_HOLD_MS;
  const startedMs = new Date(startedAtIso).getTime();
  if (!Number.isFinite(startedMs)) return MATCH_INTRO_HOLD_MS;
  if (startedMs > nowMs + 5_000) return MATCH_INTRO_HOLD_MS;
  const elapsedMs = Math.max(0, nowMs - startedMs);
  return Math.max(0, MATCH_INTRO_HOLD_MS - elapsedMs);
}

export interface PlayingSquadResolution {
  teamAPlayers: Player[];
  teamBPlayers: Player[];
  squadSize: number;
  squadLabel: string;
}

export function formatPlayingSquadLabel(count: number): string {
  if (count === 11) return 'PLAYING XI';
  if (count > 0) return `PLAYING ${count}`;
  return 'PLAYING SQUAD';
}

export function resolvePlayingSquads(params: {
  match: Pick<
    Match,
    'team_a_id' | 'team_b_id' | 'team_a_playing_xi' | 'team_b_playing_xi' | 'players_per_side'
  >;
  tournamentPlayersPerSide?: number | null;
  playersById: Record<string, Player>;
}): PlayingSquadResolution {
  const { match, tournamentPlayersPerSide, playersById } = params;
  const configuredSideSize =
    match.players_per_side > 0
      ? match.players_per_side
      : tournamentPlayersPerSide && tournamentPlayersPerSide > 0
        ? tournamentPlayersPerSide
        : 11;

  const pickTeamPlayers = (
    teamId: string,
    selectedIds: string[] | null | undefined,
    limit: number
  ): Player[] => {
    const resolved: Player[] = [];
    const seen = new Set<string>();
    for (const pid of selectedIds ?? []) {
      if (!pid || seen.has(pid)) continue;
      const player = playersById[pid];
      if (player) {
        seen.add(pid);
        resolved.push(player);
      }
    }
    if (resolved.length > 0) {
      return resolved;
    }

    const fallback = Object.values(playersById)
      .filter((p) => p.team_id === teamId)
      .sort(
        (a, b) =>
          (a.is_captain ? 0 : 1) - (b.is_captain ? 0 : 1) ||
          (a.is_wicket_keeper ? 0 : 1) - (b.is_wicket_keeper ? 0 : 1) ||
          (a.jersey_number ?? 999) - (b.jersey_number ?? 999) ||
          a.full_name.localeCompare(b.full_name)
      );
    return limit > 0 ? fallback.slice(0, limit) : fallback;
  };

  const teamAPlayers = pickTeamPlayers(
    match.team_a_id,
    match.team_a_playing_xi,
    configuredSideSize
  );
  const teamBPlayers = pickTeamPlayers(
    match.team_b_id,
    match.team_b_playing_xi,
    configuredSideSize
  );

  const squadSize =
    teamAPlayers.length > 0 && teamAPlayers.length === teamBPlayers.length
      ? teamAPlayers.length
      : configuredSideSize > 0
        ? configuredSideSize
        : Math.max(teamAPlayers.length, teamBPlayers.length, 0);

  return {
    teamAPlayers,
    teamBPlayers,
    squadSize,
    squadLabel: formatPlayingSquadLabel(squadSize),
  };
}

export interface ActiveAdTakeover {
  id: string;
  title: string;
  mediaType: AdMediaType;
  mimeType: string;
  publicUrl: string;
  startedAt: string;
  triggeredByMatchId?: string | null;
}

export interface FinalistsRevealState {
  matchId: string;
  matchNumber: number;
  teamAId: string;
  teamBId: string;
  teamAName: string;
  teamAShortCode: string;
  teamALogoUrl: string;
  teamAColor: string;
  teamBName: string;
  teamBShortCode: string;
  teamBLogoUrl: string;
  teamBColor: string;
  announcedAt: string;
}

export interface ChampionCelebrationState {
  matchId: string;
  teamId: string;
  teamName: string;
  teamShortCode: string;
  teamLogoUrl: string;
  teamColor: string;
  resultSummary: string;
  playerOfMatchName?: string | null;
  celebratedAt: string;
}

export interface MatchIntroBannerState {
  matchId: string;
  matchNumber: number;
  stageLabel: string;
  teamAId: string;
  teamBId: string;
  teamAName: string;
  teamAShortCode: string;
  teamALogoUrl: string;
  teamAColor: string;
  teamBName: string;
  teamBShortCode: string;
  teamBLogoUrl: string;
  teamBColor: string;
  tossWinnerTeamId: string;
  tossWinnerName: string;
  tossDecision: 'bat' | 'bowl';
  battingFirstTeamName: string;
  bowlingFirstTeamName: string;
  oversPerInnings: number;
  venue: string;
  startedAt: string;
}

export type AwardsCastKind =
  | 'motm'
  | 'orange_cap'
  | 'purple_cap'
  | 'man_of_series'
  | 'tournament_awards';

export interface AwardShowcaseEntry {
  roleLabel?: string;
  playerId?: string;
  playerName: string;
  teamId?: string;
  teamName: string;
  teamShortCode: string;
  teamLogoUrl: string;
  teamColor: string;
  photoUrl?: string;
  headlineStat: string;
  subStat: string;
  impactPoints?: number;
  matchInfo?: string;
}

export interface AwardsCastState {
  kind: AwardsCastKind;
  title: string;
  subtitle: string;
  matchId?: string;
  primary: AwardShowcaseEntry;
  entries?: AwardShowcaseEntry[];
  orangeCap?: AwardShowcaseEntry | null;
  purpleCap?: AwardShowcaseEntry | null;
  manOfSeries?: AwardShowcaseEntry | null;
  castedAt?: string;
  triggeredAt?: string;
}

export interface YouTubeCastState {
  videoId: string;
  title: string;
  channel?: string;
  action: 'play' | 'pause';
  muted?: boolean;
  updatedAt: string;
}

export interface CustomSoundItem {
  id: string;
  title: string;
  audioUrl: string;
  createdAt: string;
}

export interface SoundFxTrigger {
  id: string;
  action?: 'play' | 'stop';
  presetId?: string;
  audioUrl?: string;
  title: string;
  nonce: string;
  triggeredAt: string;
}

export interface CountdownCastState {
  id: string;
  title: string;
  subtitle?: string;
  durationSec: number;
  startedAt: string;
  teamAName?: string;
  teamAShortCode?: string;
  teamALogoUrl?: string;
  teamAColor?: string;
  teamBName?: string;
  teamBShortCode?: string;
  teamBLogoUrl?: string;
  teamBColor?: string;
}

export const UNIVERSAL_CAST_WINDOW_NAME = 'shop_steward_universal_cast';

export function openUniversalCastTab(url: string): void {
  if (typeof window === 'undefined' || !url) return;
  const win = window.open(url, UNIVERSAL_CAST_WINDOW_NAME);
  if (win) {
    try {
      win.focus();
    } catch {
      // ignore cross-origin or browser focus restriction
    }
  }
}

export interface LedDisplayConfig {
  screenType: LedScreenType;
  scale: LedDisplayScale;
  soundEnabled?: boolean;
  soundVolume?: number;
  sfxEnabled?: boolean;
  sfxVolume?: number;
  noBallSoundUrl?: string;
  noBallSoundUpdatedAt?: string;
  transitionVideoUrl?: string;
  transitionVideoUpdatedAt?: string;
  brandLogoUrl?: string;
  tournamentBannerUrl?: string;
  tournamentBannerUpdatedAt?: string;
  layout?: OverlayLayout;
  activeCastMatchId?: string;
  activeCastUpdatedAt?: string;
  activeAd?: ActiveAdTakeover | null;
  activeAdUpdatedAt?: string;
  statusCast?: boolean;
  statusCastUpdatedAt?: string;
  statsCastTab?: StatsCastTab | null;
  statsCastUpdatedAt?: string;
  awardsCast?: AwardsCastState | null;
  awardsCastUpdatedAt?: string;
  homeBannerCast?: boolean;
  homeBannerCastUpdatedAt?: string;
  finalistsReveal?: FinalistsRevealState | null;
  finalistsRevealUpdatedAt?: string;
  championCelebration?: ChampionCelebrationState | null;
  championCelebrationUpdatedAt?: string;
  matchIntroBanner?: MatchIntroBannerState | null;
  matchIntroBannerUpdatedAt?: string;
  countdownCast?: CountdownCastState | null;
  countdownCastUpdatedAt?: string;
  youtubeCast?: YouTubeCastState | null;
  youtubeCastUpdatedAt?: string;
  soundFx?: SoundFxTrigger | null;
  soundFxUpdatedAt?: string;
  customSounds?: CustomSoundItem[];
  customSoundsUpdatedAt?: string;
  fromMatchStart?: boolean;
}

type LedConfigListener = (config: Partial<LedDisplayConfig>) => void;

interface SubscribedChannelEntry {
  channel: ReturnType<NonNullable<ReturnType<typeof getSupabaseClient>>['channel']>;
  listeners: Set<LedConfigListener>;
  isSubscribed: boolean;
  readyWaiters: Array<() => void>;
}

const activeLedConfigChannels = new Map<string, SubscribedChannelEntry>();

function notifyLocalLedConfigListeners(
  channelTargetId: string,
  config: Partial<LedDisplayConfig>
): void {
  const entry = activeLedConfigChannels.get(channelTargetId);
  if (!entry) return;
  for (const listener of entry.listeners) {
    try {
      listener(config);
    } catch {
      // Ignore individual listener errors
    }
  }
}

export function subscribeLedConfig(
  channelTargetId: string,
  listener: LedConfigListener
): () => void {
  const client = getSupabaseClient();
  let entry = activeLedConfigChannels.get(channelTargetId);

  if (!entry && client) {
    const topic = `led-config-${channelTargetId}`;
    const listeners = new Set<LedConfigListener>();
    const readyWaiters: Array<() => void> = [];
    const createdEntry: SubscribedChannelEntry = {
      channel: client
        .channel(topic)
        .on('broadcast', { event: 'led_config' }, (msg) => {
          const payload = msg.payload as Partial<LedDisplayConfig> | undefined;
          if (!payload) return;
          for (const cb of createdEntry.listeners) {
            try {
              cb(payload);
            } catch {
              // ignore listener errors
            }
          }
        }),
      listeners,
      isSubscribed: false,
      readyWaiters,
    };
    activeLedConfigChannels.set(channelTargetId, createdEntry);

    let reconnectTimer: number | null = null;
    const attachSubscription = () => {
      if (activeLedConfigChannels.get(channelTargetId) !== createdEntry) return;
      createdEntry.channel.subscribe((status) => {
        if (activeLedConfigChannels.get(channelTargetId) !== createdEntry) return;
        if (status === 'SUBSCRIBED') {
          createdEntry.isSubscribed = true;
          while (createdEntry.readyWaiters.length > 0) {
            const resolveWaiter = createdEntry.readyWaiters.shift();
            resolveWaiter?.();
          }
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          createdEntry.isSubscribed = false;
          if (createdEntry.listeners.size > 0 && reconnectTimer === null && typeof window !== 'undefined') {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              if (
                activeLedConfigChannels.get(channelTargetId) === createdEntry &&
                createdEntry.listeners.size > 0
              ) {
                void client.removeChannel(createdEntry.channel).catch(() => {});
                createdEntry.channel = client
                  .channel(topic)
                  .on('broadcast', { event: 'led_config' }, (msg) => {
                    const payload = msg.payload as Partial<LedDisplayConfig> | undefined;
                    if (!payload) return;
                    for (const cb of createdEntry.listeners) {
                      try {
                        cb(payload);
                      } catch {
                        // ignore listener errors
                      }
                    }
                  });
                attachSubscription();
              }
            }, 1500);
          }
        }
      });
    };

    attachSubscription();
    entry = createdEntry;
  }

  entry?.listeners.add(listener);

  let bc: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      bc = new BroadcastChannel(`ssc-led-config-${channelTargetId}`);
      bc.onmessage = (event) => {
        const payload = event.data as Partial<LedDisplayConfig> | undefined;
        if (payload) listener(payload);
      };
    } catch {
      bc = null;
    }
  }

  const storageKey = `ssc_led_cfg_${channelTargetId}`;
  const onStorage = (e: StorageEvent) => {
    if (e.key !== storageKey || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue) as { payload?: Partial<LedDisplayConfig> };
      if (parsed.payload) listener(parsed.payload);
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
    const current = activeLedConfigChannels.get(channelTargetId);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      activeLedConfigChannels.delete(channelTargetId);
      if (client) {
        void client.removeChannel(current.channel);
      }
    }
  };
}

export function sanitizeBrandLogoUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 260_000) {
      throw new Error('Logo file is too large after compression. Use an image under 180 KB.');
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('Logo must be a valid https:// URL or uploaded PNG/JPG/WebP/SVG image.');
}

export function sanitizeNoBallSoundUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^data:audio\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 1_400_000) {
      throw new Error('Inline audio file is too large (max ~950 KB without storage bucket).');
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('No-Ball sound must be an uploaded audio file or valid https:// URL.');
}

export function sanitizeTransitionVideoUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('Transition video must be an uploaded video or valid https:// URL.');
}

export function sanitizeSoundboardAudioUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^data:audio\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 1_400_000) {
      throw new Error('Inline audio file is too large (max ~950 KB without storage bucket).');
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('Sound audio must be an uploaded audio file or valid https:// URL.');
}

export function parseYouTubeCast(raw: unknown): YouTubeCastState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<YouTubeCastState>;
  const videoId = typeof obj.videoId === 'string' ? obj.videoId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  return {
    videoId,
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : 'YouTube Video',
    channel: typeof obj.channel === 'string' ? obj.channel : undefined,
    action: obj.action === 'pause' ? 'pause' : 'play',
    muted: obj.muted === true,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  };
}

export function parseCountdownCast(raw: unknown): CountdownCastState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<CountdownCastState>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const startedAt = typeof obj.startedAt === 'string' ? obj.startedAt.trim() : '';
  if (!id || !startedAt) return null;
  const durationSec =
    typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec)
      ? Math.max(3, Math.min(30, Math.round(obj.durationSec)))
      : 10;
  return {
    id,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'MATCH STARTING',
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle : undefined,
    durationSec,
    startedAt,
    teamAName: typeof obj.teamAName === 'string' ? obj.teamAName : undefined,
    teamAShortCode: typeof obj.teamAShortCode === 'string' ? obj.teamAShortCode : undefined,
    teamALogoUrl: typeof obj.teamALogoUrl === 'string' ? obj.teamALogoUrl : undefined,
    teamAColor: typeof obj.teamAColor === 'string' ? obj.teamAColor : undefined,
    teamBName: typeof obj.teamBName === 'string' ? obj.teamBName : undefined,
    teamBShortCode: typeof obj.teamBShortCode === 'string' ? obj.teamBShortCode : undefined,
    teamBLogoUrl: typeof obj.teamBLogoUrl === 'string' ? obj.teamBLogoUrl : undefined,
    teamBColor: typeof obj.teamBColor === 'string' ? obj.teamBColor : undefined,
  };
}

export function isCountdownCastActive(
  countdown: CountdownCastState | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!countdown?.startedAt) return false;
  const startedMs = new Date(countdown.startedAt).getTime();
  if (!Number.isFinite(startedMs)) return false;
  // Hold through durationSec + 2.5s "LET'S GO!" burst (max +8s skew tolerance)
  const totalHoldMs = (countdown.durationSec + 2.6) * 1000;
  return nowMs - startedMs <= totalHoldMs;
}

export function parseSoundFxTrigger(raw: unknown): SoundFxTrigger | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SoundFxTrigger>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const nonce = typeof obj.nonce === 'string' ? obj.nonce.trim() : '';
  if (!id || !nonce) return null;
  const action = obj.action === 'stop' || obj.presetId === '__stop__' ? 'stop' : 'play';
  const presetId = typeof obj.presetId === 'string' && obj.presetId.trim() ? obj.presetId.trim() : undefined;
  const audioUrl = typeof obj.audioUrl === 'string' && obj.audioUrl.trim() ? obj.audioUrl.trim() : undefined;
  if (action !== 'stop' && !presetId && !audioUrl) return null;
  return {
    id,
    action,
    presetId,
    audioUrl,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : action === 'stop'
          ? 'Stop Audio'
          : 'Stadium FX',
    nonce,
    triggeredAt: typeof obj.triggeredAt === 'string' ? obj.triggeredAt : '',
  };
}

export function parseCustomSounds(raw: unknown): CustomSoundItem[] {
  if (!Array.isArray(raw)) return [];
  const list: CustomSoundItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CustomSoundItem>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const audioUrl = typeof obj.audioUrl === 'string' ? obj.audioUrl.trim() : '';
    if (!id || !title || !audioUrl) continue;
    list.push({
      id,
      title,
      audioUrl,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
    });
  }
  return list;
}

function parseAwardShowcaseEntry(raw: unknown): AwardShowcaseEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<AwardShowcaseEntry>;
  if (typeof obj.playerName !== 'string' || !obj.playerName.trim()) return null;
  return {
    roleLabel: typeof obj.roleLabel === 'string' && obj.roleLabel ? obj.roleLabel : 'AWARD',
    playerId: typeof obj.playerId === 'string' ? obj.playerId : undefined,
    playerName: obj.playerName,
    teamId: typeof obj.teamId === 'string' ? obj.teamId : undefined,
    teamName: typeof obj.teamName === 'string' ? obj.teamName : '',
    teamShortCode: typeof obj.teamShortCode === 'string' ? obj.teamShortCode : 'TM',
    teamLogoUrl: typeof obj.teamLogoUrl === 'string' ? obj.teamLogoUrl : '',
    teamColor: typeof obj.teamColor === 'string' && obj.teamColor ? obj.teamColor : '#fbbf24',
    photoUrl: typeof obj.photoUrl === 'string' ? obj.photoUrl : undefined,
    headlineStat: typeof obj.headlineStat === 'string' ? obj.headlineStat : '',
    subStat: typeof obj.subStat === 'string' ? obj.subStat : '',
    impactPoints: typeof obj.impactPoints === 'number' ? obj.impactPoints : undefined,
    matchInfo: typeof obj.matchInfo === 'string' ? obj.matchInfo : undefined,
  };
}

export function parseAwardsCast(raw: unknown): AwardsCastState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<AwardsCastState>;
  const validKinds: AwardsCastKind[] = [
    'motm',
    'orange_cap',
    'purple_cap',
    'man_of_series',
    'tournament_awards',
  ];
  if (!validKinds.includes(obj.kind as AwardsCastKind)) return null;
  const primary = parseAwardShowcaseEntry(obj.primary);
  if (!primary) return null;
  const entries = Array.isArray(obj.entries)
    ? obj.entries
        .map((item) => parseAwardShowcaseEntry(item))
        .filter((item): item is AwardShowcaseEntry => Boolean(item))
    : undefined;
  const timestamp =
    typeof obj.castedAt === 'string' && obj.castedAt
      ? obj.castedAt
      : typeof obj.triggeredAt === 'string'
        ? obj.triggeredAt
        : '';
  return {
    kind: obj.kind as AwardsCastKind,
    title: typeof obj.title === 'string' && obj.title ? obj.title : primary.roleLabel || 'Award',
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle : '',
    matchId: typeof obj.matchId === 'string' ? obj.matchId : undefined,
    primary,
    entries: entries && entries.length > 0 ? entries : undefined,
    orangeCap: parseAwardShowcaseEntry(obj.orangeCap),
    purpleCap: parseAwardShowcaseEntry(obj.purpleCap),
    manOfSeries: parseAwardShowcaseEntry(obj.manOfSeries),
    castedAt: timestamp,
    triggeredAt: timestamp,
  };
}

export const MAX_HYDRATED_VIDEO_AD_AGE_MS = 5 * 60 * 1000;
const ENDED_AD_STORAGE_KEY = 'ssc_ended_ad_keys';
const locallyEndedAdKeys = new Set<string>();

function readSessionEndedAdKeys(): Set<string> {
  if (typeof window === 'undefined') return locallyEndedAdKeys;
  try {
    const raw = window.sessionStorage.getItem(ENDED_AD_STORAGE_KEY);
    if (!raw) return locallyEndedAdKeys;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item) {
          locallyEndedAdKeys.add(item);
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  return locallyEndedAdKeys;
}

export function getAdPlaybackKey(ad: Pick<ActiveAdTakeover, 'id' | 'startedAt'>): string {
  return `${ad.id}:${ad.startedAt || 'none'}`;
}

export function markAdEndedLocally(ad: ActiveAdTakeover | null | undefined): void {
  if (!ad) return;
  const key = getAdPlaybackKey(ad);
  locallyEndedAdKeys.add(key);
  if (typeof window === 'undefined') return;
  try {
    const merged = readSessionEndedAdKeys();
    merged.add(key);
    const list = Array.from(merged).slice(-50);
    window.sessionStorage.setItem(ENDED_AD_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function isAdEndedLocally(ad: ActiveAdTakeover | null | undefined): boolean {
  if (!ad) return false;
  const key = getAdPlaybackKey(ad);
  return readSessionEndedAdKeys().has(key);
}

export function sanitizeHydratedAd(
  ad: ActiveAdTakeover | null | undefined
): ActiveAdTakeover | null {
  if (!ad) return null;
  if (isAdEndedLocally(ad)) return null;
  if (ad.mediaType === 'video') {
    if (!ad.startedAt) return null;
    const startedMs = new Date(ad.startedAt).getTime();
    if (!Number.isFinite(startedMs) || Date.now() - startedMs > MAX_HYDRATED_VIDEO_AD_AGE_MS) {
      return null;
    }
  }
  return ad;
}

export function parseActiveAdTakeover(raw: unknown): ActiveAdTakeover | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ActiveAdTakeover>;
  if (
    typeof obj.id !== 'string' ||
    typeof obj.publicUrl !== 'string' ||
    !obj.publicUrl ||
    (obj.mediaType !== 'video' && obj.mediaType !== 'animation' && obj.mediaType !== 'image')
  ) {
    return null;
  }
  return {
    id: obj.id,
    title: typeof obj.title === 'string' && obj.title ? obj.title : 'Advertisement',
    mediaType: obj.mediaType,
    mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : '',
    publicUrl: obj.publicUrl,
    startedAt: typeof obj.startedAt === 'string' ? obj.startedAt : '',
    triggeredByMatchId:
      typeof obj.triggeredByMatchId === 'string' ? obj.triggeredByMatchId : null,
  };
}

export function parseFinalistsReveal(raw: unknown): FinalistsRevealState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<FinalistsRevealState>;
  if (typeof obj.matchId !== 'string' || !obj.matchId || typeof obj.teamAId !== 'string' || typeof obj.teamBId !== 'string') {
    return null;
  }
  return {
    matchId: obj.matchId,
    matchNumber: typeof obj.matchNumber === 'number' ? obj.matchNumber : 0,
    teamAId: obj.teamAId,
    teamBId: obj.teamBId,
    teamAName: typeof obj.teamAName === 'string' && obj.teamAName ? obj.teamAName : 'Finalist 1',
    teamAShortCode: typeof obj.teamAShortCode === 'string' ? obj.teamAShortCode : 'T1',
    teamALogoUrl: typeof obj.teamALogoUrl === 'string' ? obj.teamALogoUrl : '',
    teamAColor: typeof obj.teamAColor === 'string' && obj.teamAColor ? obj.teamAColor : '#fbbf24',
    teamBName: typeof obj.teamBName === 'string' && obj.teamBName ? obj.teamBName : 'Finalist 2',
    teamBShortCode: typeof obj.teamBShortCode === 'string' ? obj.teamBShortCode : 'T2',
    teamBLogoUrl: typeof obj.teamBLogoUrl === 'string' ? obj.teamBLogoUrl : '',
    teamBColor: typeof obj.teamBColor === 'string' && obj.teamBColor ? obj.teamBColor : '#38bdf8',
    announcedAt: typeof obj.announcedAt === 'string' ? obj.announcedAt : '',
  };
}

export function parseChampionCelebration(raw: unknown): ChampionCelebrationState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ChampionCelebrationState>;
  if (typeof obj.teamId !== 'string' || !obj.teamId || typeof obj.teamName !== 'string' || !obj.teamName) {
    return null;
  }
  return {
    matchId: typeof obj.matchId === 'string' ? obj.matchId : '',
    teamId: obj.teamId,
    teamName: obj.teamName,
    teamShortCode: typeof obj.teamShortCode === 'string' ? obj.teamShortCode : 'CHAMP',
    teamLogoUrl: typeof obj.teamLogoUrl === 'string' ? obj.teamLogoUrl : '',
    teamColor: typeof obj.teamColor === 'string' && obj.teamColor ? obj.teamColor : '#fbbf24',
    resultSummary: typeof obj.resultSummary === 'string' ? obj.resultSummary : 'Tournament Champions!',
    playerOfMatchName:
      typeof obj.playerOfMatchName === 'string' && obj.playerOfMatchName.trim()
        ? obj.playerOfMatchName
        : null,
    celebratedAt: typeof obj.celebratedAt === 'string' ? obj.celebratedAt : '',
  };
}

export function parseMatchIntroBanner(raw: unknown): MatchIntroBannerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<MatchIntroBannerState>;
  if (
    typeof obj.matchId !== 'string' ||
    !obj.matchId ||
    typeof obj.teamAId !== 'string' ||
    typeof obj.teamBId !== 'string'
  ) {
    return null;
  }
  const decision: 'bat' | 'bowl' = obj.tossDecision === 'bowl' ? 'bowl' : 'bat';
  return {
    matchId: obj.matchId,
    matchNumber: typeof obj.matchNumber === 'number' ? obj.matchNumber : 1,
    stageLabel: typeof obj.stageLabel === 'string' && obj.stageLabel ? obj.stageLabel : 'MATCH DAY',
    teamAId: obj.teamAId,
    teamBId: obj.teamBId,
    teamAName: typeof obj.teamAName === 'string' && obj.teamAName ? obj.teamAName : 'Team A',
    teamAShortCode: typeof obj.teamAShortCode === 'string' ? obj.teamAShortCode : 'TMA',
    teamALogoUrl: typeof obj.teamALogoUrl === 'string' ? obj.teamALogoUrl : '',
    teamAColor: typeof obj.teamAColor === 'string' && obj.teamAColor ? obj.teamAColor : '#fbbf24',
    teamBName: typeof obj.teamBName === 'string' && obj.teamBName ? obj.teamBName : 'Team B',
    teamBShortCode: typeof obj.teamBShortCode === 'string' ? obj.teamBShortCode : 'TMB',
    teamBLogoUrl: typeof obj.teamBLogoUrl === 'string' ? obj.teamBLogoUrl : '',
    teamBColor: typeof obj.teamBColor === 'string' && obj.teamBColor ? obj.teamBColor : '#38bdf8',
    tossWinnerTeamId:
      typeof obj.tossWinnerTeamId === 'string' && obj.tossWinnerTeamId
        ? obj.tossWinnerTeamId
        : obj.teamAId,
    tossWinnerName:
      typeof obj.tossWinnerName === 'string' && obj.tossWinnerName
        ? obj.tossWinnerName
        : typeof obj.teamAName === 'string'
          ? obj.teamAName
          : 'Toss Winner',
    tossDecision: decision,
    battingFirstTeamName:
      typeof obj.battingFirstTeamName === 'string' ? obj.battingFirstTeamName : '',
    bowlingFirstTeamName:
      typeof obj.bowlingFirstTeamName === 'string' ? obj.bowlingFirstTeamName : '',
    oversPerInnings: typeof obj.oversPerInnings === 'number' ? obj.oversPerInnings : 5,
    venue: typeof obj.venue === 'string' ? obj.venue : '',
    startedAt: typeof obj.startedAt === 'string' ? obj.startedAt : '',
  };
}

export function parseTournamentLedConfig(
  rulesJson: Record<string, unknown> | null | undefined
): Required<Omit<LedDisplayConfig, 'layout' | 'fromMatchStart'>> {
  const raw = rulesJson?.ledDisplay as Partial<LedDisplayConfig> | undefined;
  const rootLogo = typeof rulesJson?.brandLogoUrl === 'string' ? rulesJson.brandLogoUrl : '';
  const parsedVol =
    typeof raw?.soundVolume === 'number' && Number.isFinite(raw.soundVolume)
      ? Math.max(0, Math.min(100, Math.round(raw.soundVolume)))
      : 40;
  const parsedSfxVol =
    typeof raw?.sfxVolume === 'number' && Number.isFinite(raw.sfxVolume)
      ? Math.max(0, Math.min(100, Math.round(raw.sfxVolume)))
      : 85;
  return {
    screenType: raw?.screenType === 'tv' ? 'tv' : 'p4',
    scale: raw?.scale === 'xl' ? 'xl' : 'normal',
    soundEnabled: raw?.soundEnabled !== false,
    soundVolume: parsedVol,
    sfxEnabled: raw?.sfxEnabled !== false,
    sfxVolume: parsedSfxVol,
    noBallSoundUrl: typeof raw?.noBallSoundUrl === 'string' ? raw.noBallSoundUrl : '',
    noBallSoundUpdatedAt:
      typeof raw?.noBallSoundUpdatedAt === 'string' ? raw.noBallSoundUpdatedAt : '',
    transitionVideoUrl:
      typeof raw?.transitionVideoUrl === 'string' ? raw.transitionVideoUrl : '',
    transitionVideoUpdatedAt:
      typeof raw?.transitionVideoUpdatedAt === 'string' ? raw.transitionVideoUpdatedAt : '',
    brandLogoUrl: typeof raw?.brandLogoUrl === 'string' && raw.brandLogoUrl ? raw.brandLogoUrl : rootLogo,
    tournamentBannerUrl:
      typeof raw?.tournamentBannerUrl === 'string' ? raw.tournamentBannerUrl : '',
    tournamentBannerUpdatedAt:
      typeof raw?.tournamentBannerUpdatedAt === 'string' ? raw.tournamentBannerUpdatedAt : '',
    activeCastMatchId: typeof raw?.activeCastMatchId === 'string' ? raw.activeCastMatchId : '',
    activeCastUpdatedAt: typeof raw?.activeCastUpdatedAt === 'string' ? raw.activeCastUpdatedAt : '',
    activeAd: parseActiveAdTakeover(raw?.activeAd),
    activeAdUpdatedAt: typeof raw?.activeAdUpdatedAt === 'string' ? raw.activeAdUpdatedAt : '',
    statusCast: raw?.statusCast === true,
    statusCastUpdatedAt: typeof raw?.statusCastUpdatedAt === 'string' ? raw.statusCastUpdatedAt : '',
    statsCastTab: parseStatsCastTab(raw?.statsCastTab),
    statsCastUpdatedAt: typeof raw?.statsCastUpdatedAt === 'string' ? raw.statsCastUpdatedAt : '',
    awardsCast: parseAwardsCast(raw?.awardsCast),
    awardsCastUpdatedAt: typeof raw?.awardsCastUpdatedAt === 'string' ? raw.awardsCastUpdatedAt : '',
    homeBannerCast: raw?.homeBannerCast === true,
    homeBannerCastUpdatedAt:
      typeof raw?.homeBannerCastUpdatedAt === 'string' ? raw.homeBannerCastUpdatedAt : '',
    finalistsReveal: parseFinalistsReveal(raw?.finalistsReveal),
    finalistsRevealUpdatedAt:
      typeof raw?.finalistsRevealUpdatedAt === 'string' ? raw.finalistsRevealUpdatedAt : '',
    championCelebration: parseChampionCelebration(raw?.championCelebration),
    championCelebrationUpdatedAt:
      typeof raw?.championCelebrationUpdatedAt === 'string'
        ? raw.championCelebrationUpdatedAt
        : '',
    matchIntroBanner: parseMatchIntroBanner(raw?.matchIntroBanner),
    matchIntroBannerUpdatedAt:
      typeof raw?.matchIntroBannerUpdatedAt === 'string' ? raw.matchIntroBannerUpdatedAt : '',
    countdownCast: parseCountdownCast(raw?.countdownCast),
    countdownCastUpdatedAt:
      typeof raw?.countdownCastUpdatedAt === 'string' ? raw.countdownCastUpdatedAt : '',
    youtubeCast: parseYouTubeCast(raw?.youtubeCast),
    youtubeCastUpdatedAt:
      typeof raw?.youtubeCastUpdatedAt === 'string' ? raw.youtubeCastUpdatedAt : '',
    soundFx: parseSoundFxTrigger(raw?.soundFx),
    soundFxUpdatedAt:
      typeof raw?.soundFxUpdatedAt === 'string' ? raw.soundFxUpdatedAt : '',
    customSounds: parseCustomSounds(raw?.customSounds),
    customSoundsUpdatedAt:
      typeof raw?.customSoundsUpdatedAt === 'string' ? raw.customSoundsUpdatedAt : '',
  };
}

const senderPendingCount = new Map<string, number>();

export async function broadcastLedConfig(
  channelTargetId: string,
  config: Partial<LedDisplayConfig>
): Promise<void> {
  // 1. Instant same-tab & same-browser cross-tab delivery (0ms, immune to WebSocket delays)
  notifyLocalLedConfigListeners(channelTargetId, config);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const bc = new BroadcastChannel(`ssc-led-config-${channelTargetId}`);
      bc.postMessage(config);
      bc.close();
    } catch {
      // ignore BroadcastChannel failures
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `ssc_led_cfg_${channelTargetId}`,
        JSON.stringify({ nonce: `${Date.now()}-${Math.random()}`, payload: config })
      );
    } catch {
      // ignore quota/private mode errors
    }
  }

  // 2. Cross-device Supabase Realtime broadcast (never tears down active receiver channels)
  const client = getSupabaseClient();
  if (!client) return;

  const existingEntry = activeLedConfigChannels.get(channelTargetId);
  if (existingEntry) {
    if (!existingEntry.isSubscribed) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2600);
        existingEntry.readyWaiters.push(() => {
          window.clearTimeout(timer);
          resolve();
        });
      });
    }
    const existingState = (existingEntry.channel as unknown as { state?: string }).state;
    if (existingEntry.isSubscribed && existingState === 'joined') {
      try {
        const sendRes = await existingEntry.channel.send({
          type: 'broadcast',
          event: 'led_config',
          payload: config,
        });
        if (sendRes === 'ok') {
          return;
        }
      } catch {
        // fall through to dedicated send channel
      }
    }
  }

  const prevCount = senderPendingCount.get(channelTargetId) ?? 0;
  senderPendingCount.set(channelTargetId, prevCount + 1);

  const channel = client.channel(`led-config-${channelTargetId}`);
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const nextCount = Math.max(0, (senderPendingCount.get(channelTargetId) ?? 1) - 1);
      if (nextCount === 0) {
        senderPendingCount.delete(channelTargetId);
        // Only remove if no active receiver subscribed while we were sending
        if (!activeLedConfigChannels.has(channelTargetId)) {
          void client.removeChannel(channel);
        }
      } else {
        senderPendingCount.set(channelTargetId, nextCount);
      }
      resolve();
    };
    const timeout = window.setTimeout(finish, 2800);
    const channelState = (channel as unknown as { state?: string }).state;
    if (channelState === 'joined') {
      void channel
        .send({
          type: 'broadcast',
          event: 'led_config',
          payload: config,
        })
        .finally(() => {
          window.clearTimeout(timeout);
          window.setTimeout(finish, 120);
        });
      return;
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel
          .send({
            type: 'broadcast',
            event: 'led_config',
            payload: config,
          })
          .finally(() => {
            window.clearTimeout(timeout);
            window.setTimeout(finish, 120);
          });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        window.clearTimeout(timeout);
        finish();
      }
    });
  });
}

export async function persistTournamentLedConfig(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  config: Partial<LedDisplayConfig>
): Promise<Record<string, unknown> | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  // Read freshest rules_json from DB so concurrent updates (e.g. knockout or brand logo) are never clobbered
  let baseRules: Record<string, unknown> = rulesJson ?? {};
  try {
    const { data } = await client
      .from('tournaments')
      .select('rules_json')
      .eq('id', tournamentId)
      .single();
    if (data?.rules_json && typeof data.rules_json === 'object') {
      baseRules = data.rules_json as Record<string, unknown>;
    }
  } catch {
    // fallback to provided rulesJson
  }

  const existing = (baseRules.ledDisplay as Partial<LedDisplayConfig> | undefined) ?? {};
  const cleaned: Partial<LedDisplayConfig> = { ...existing };
  if (config.screenType !== undefined) cleaned.screenType = config.screenType;
  if (config.scale !== undefined) cleaned.scale = config.scale;
  if (config.soundEnabled !== undefined) cleaned.soundEnabled = config.soundEnabled;
  if (typeof config.soundVolume === 'number' && Number.isFinite(config.soundVolume)) {
    cleaned.soundVolume = Math.max(0, Math.min(100, Math.round(config.soundVolume)));
  }
  if (config.sfxEnabled !== undefined) cleaned.sfxEnabled = config.sfxEnabled;
  if (typeof config.sfxVolume === 'number' && Number.isFinite(config.sfxVolume)) {
    cleaned.sfxVolume = Math.max(0, Math.min(100, Math.round(config.sfxVolume)));
  }
  if (config.noBallSoundUrl !== undefined) {
    cleaned.noBallSoundUrl = config.noBallSoundUrl;
    cleaned.noBallSoundUpdatedAt = config.noBallSoundUpdatedAt ?? new Date().toISOString();
  }
  if (config.transitionVideoUrl !== undefined) {
    cleaned.transitionVideoUrl = config.transitionVideoUrl;
    cleaned.transitionVideoUpdatedAt =
      config.transitionVideoUpdatedAt ?? new Date().toISOString();
  }
  if (config.brandLogoUrl !== undefined) cleaned.brandLogoUrl = config.brandLogoUrl;
  if (config.tournamentBannerUrl !== undefined) {
    cleaned.tournamentBannerUrl = config.tournamentBannerUrl;
    cleaned.tournamentBannerUpdatedAt =
      config.tournamentBannerUpdatedAt ?? new Date().toISOString();
  }
  if (config.activeCastMatchId !== undefined) {
    cleaned.activeCastMatchId = config.activeCastMatchId;
    cleaned.activeCastUpdatedAt = config.activeCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.activeAd !== undefined) {
    cleaned.activeAd = config.activeAd;
    cleaned.activeAdUpdatedAt = config.activeAdUpdatedAt ?? new Date().toISOString();
  }
  if (config.statusCast !== undefined) {
    cleaned.statusCast = config.statusCast;
    cleaned.statusCastUpdatedAt = config.statusCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.statsCastTab !== undefined) {
    cleaned.statsCastTab = config.statsCastTab;
    cleaned.statsCastUpdatedAt = config.statsCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.awardsCast !== undefined) {
    cleaned.awardsCast = config.awardsCast;
    cleaned.awardsCastUpdatedAt = config.awardsCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.homeBannerCast !== undefined) {
    cleaned.homeBannerCast = config.homeBannerCast;
    cleaned.homeBannerCastUpdatedAt =
      config.homeBannerCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.finalistsReveal !== undefined) {
    cleaned.finalistsReveal = config.finalistsReveal;
    cleaned.finalistsRevealUpdatedAt =
      config.finalistsRevealUpdatedAt ?? new Date().toISOString();
  }
  if (config.championCelebration !== undefined) {
    cleaned.championCelebration = config.championCelebration;
    cleaned.championCelebrationUpdatedAt =
      config.championCelebrationUpdatedAt ?? new Date().toISOString();
  }
  if (config.matchIntroBanner !== undefined) {
    cleaned.matchIntroBanner = config.matchIntroBanner;
    cleaned.matchIntroBannerUpdatedAt =
      config.matchIntroBannerUpdatedAt ?? new Date().toISOString();
  }
  if (config.countdownCast !== undefined) {
    cleaned.countdownCast = config.countdownCast;
    cleaned.countdownCastUpdatedAt =
      config.countdownCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.youtubeCast !== undefined) {
    cleaned.youtubeCast = config.youtubeCast;
    cleaned.youtubeCastUpdatedAt =
      config.youtubeCastUpdatedAt ?? new Date().toISOString();
  }
  if (config.soundFx !== undefined) {
    cleaned.soundFx = config.soundFx;
    cleaned.soundFxUpdatedAt =
      config.soundFxUpdatedAt ?? new Date().toISOString();
  }
  if (config.customSounds !== undefined) {
    cleaned.customSounds = config.customSounds;
    cleaned.customSoundsUpdatedAt =
      config.customSoundsUpdatedAt ?? new Date().toISOString();
  }
  const nextRules: Record<string, unknown> = {
    ...baseRules,
    ledDisplay: cleaned,
  };
  const { error } = await client
    .from('tournaments')
    .update({ rules_json: nextRules })
    .eq('id', tournamentId);
  if (error) {
    throw error;
  }
  return nextRules;
}

async function resolveFallbackMatchIdForTournament(tournamentId: string): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client
    .from('matches')
    .select('id')
    .eq('tournament_id', tournamentId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

export async function triggerStatusCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    statusCast: true,
    statusCastUpdatedAt: updatedAt,
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.matchId) {
    void broadcastLedConfig(params.matchId, payload);
  }
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Tournament Status Cast',
          subtitle: 'Live on Big Screen',
          payload: {
            statusCast: true,
            statsCastTab: null,
            awardsCast: null,
            homeBannerCast: false,
            youtubeCast: null,
            adTakeover: false,
            activeAd: null,
            updatedAt,
          },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function cancelStatusCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.matchId) {
    void broadcastLedConfig(params.matchId, payload);
  }
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Tournament Status Closed',
          subtitle: '',
          payload: { statusCast: false, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function triggerStatsCast(params: {
  tournamentId: string;
  tab: StatsCastTab;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    statsCastTab: params.tab,
    statsCastUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.matchId) {
    void broadcastLedConfig(params.matchId, payload);
  }
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Tournament Stats Cast',
          subtitle: params.tab,
          payload: {
            statsCastTab: params.tab,
            statusCast: false,
            awardsCast: null,
            homeBannerCast: false,
            youtubeCast: null,
            adTakeover: false,
            activeAd: null,
            updatedAt,
          },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function cancelStatsCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.matchId) {
    void broadcastLedConfig(params.matchId, payload);
  }
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Tournament Stats Closed',
          subtitle: '',
          payload: { statsCastTab: null, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function broadcastFinalistsReveal(params: {
  tournamentId: string;
  finalists: FinalistsRevealState;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = params.finalists.announcedAt || new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    finalistsReveal: params.finalists,
    finalistsRevealUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  void broadcastLedConfig(params.finalists.matchId, payload);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    client.from('match_events').insert({
      tournament_id: params.tournamentId,
      match_id: params.finalists.matchId,
      event_type: 'overlay_layout_change',
      title: 'Grand Finalists Confirmed',
      subtitle: `${params.finalists.teamAName} vs ${params.finalists.teamBName}`,
      payload: { finalistsReveal: params.finalists, updatedAt },
    }),
  ]);
  return { nextRules, updatedAt };
}

export async function dismissFinalistsReveal(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    finalistsReveal: null,
    finalistsRevealUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.matchId) void broadcastLedConfig(params.matchId, payload);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Finalists Banner Dismissed',
          subtitle: '',
          payload: { finalistsReveal: null, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function broadcastChampionCelebration(params: {
  tournamentId: string;
  celebration: ChampionCelebrationState;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = params.celebration.celebratedAt || new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    championCelebration: params.celebration,
    championCelebrationUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.celebration.matchId) {
    void broadcastLedConfig(params.celebration.matchId, payload);
  }
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.celebration.matchId || (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: `${params.celebration.teamName} — Champions!`,
          subtitle: params.celebration.resultSummary,
          payload: { championCelebration: params.celebration, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function dismissChampionCelebration(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    championCelebration: null,
    championCelebrationUpdatedAt: updatedAt,
  };
  await broadcastLedConfig(params.tournamentId, payload);
  if (params.matchId) void broadcastLedConfig(params.matchId, payload);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Champion Celebration Dismissed',
          subtitle: '',
          payload: { championCelebration: null, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function triggerAwardsCast(params: {
  tournamentId: string;
  awardsCast?: AwardsCastState;
  awards?: AwardsCastState;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ awardsCast: AwardsCastState; nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const inputAwards = params.awardsCast ?? params.awards;
  if (!inputAwards) {
    throw new Error('Award details are required to cast.');
  }
  const updatedAt = new Date().toISOString();
  const nextAwards: AwardsCastState = {
    ...inputAwards,
    castedAt: updatedAt,
    triggeredAt: updatedAt,
  };
  const payload: Partial<LedDisplayConfig> = {
    awardsCast: nextAwards,
    awardsCastUpdatedAt: updatedAt,
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
    matchIntroBanner: null,
    matchIntroBannerUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { awardsCast: nextAwards, nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: nextAwards.title,
          subtitle: nextAwards.primary.playerName,
          payload: {
            awardsCast: nextAwards,
            statsCastTab: null,
            statusCast: false,
            homeBannerCast: false,
            youtubeCast: null,
            matchIntroBanner: null,
            adTakeover: false,
            activeAd: null,
            updatedAt,
          },
        })
      : Promise.resolve(null),
  ]);
  return { awardsCast: nextAwards, nextRules, updatedAt };
}

export async function cancelAwardsCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Awards Cast Closed',
          subtitle: '',
          payload: { awardsCast: null, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function triggerHomeBannerCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    homeBannerCast: true,
    homeBannerCastUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
    matchIntroBanner: null,
    matchIntroBannerUpdatedAt: updatedAt,
    finalistsReveal: null,
    finalistsRevealUpdatedAt: updatedAt,
    championCelebration: null,
    championCelebrationUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Home Screen Banner',
          subtitle: 'Tournament Idle Banner Live',
          payload: {
            homeBannerCast: true,
            statusCast: false,
            statsCastTab: null,
            awardsCast: null,
            youtubeCast: null,
            adTakeover: false,
            activeAd: null,
            matchIntroBanner: null,
            finalistsReveal: null,
            championCelebration: null,
            updatedAt,
          },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function cancelHomeBannerCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Home Screen Closed',
          subtitle: '',
          payload: { homeBannerCast: false, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function dismissMatchIntroBanner(params: {
  tournamentId: string;
  matchId: string;
  rulesJson?: Record<string, unknown> | null;
  config?: Partial<LedDisplayConfig>;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    ...(params.config ?? {}),
    layout: params.config?.layout ?? 'tv',
    activeCastMatchId: params.matchId,
    activeCastUpdatedAt: updatedAt,
    matchIntroBanner: null,
    matchIntroBannerUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
  };

  const client = getSupabaseClient();
  const dbWrites = client
    ? Promise.all([
        persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(
          () => null
        ),
        client
          .from('matches')
          .update({ active_overlay_layout: payload.layout ?? 'tv' })
          .eq('id', params.matchId),
        client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: params.matchId,
          event_type: 'overlay_layout_change',
          title: 'Match Going Live',
          subtitle: payload.layout ?? 'tv',
          payload: {
            castPin: true,
            layout: payload.layout ?? 'tv',
            screenType: params.config?.screenType,
            scale: params.config?.scale,
            soundEnabled: params.config?.soundEnabled,
            soundVolume: params.config?.soundVolume,
            sfxEnabled: params.config?.sfxEnabled,
            sfxVolume: params.config?.sfxVolume,
            pinnedAt: updatedAt,
            matchIntroBanner: null,
            statusCast: false,
            statsCastTab: null,
            awardsCast: null,
            homeBannerCast: false,
            youtubeCast: null,
            adTakeover: false,
            activeAd: null,
            updatedAt,
          },
        }),
      ])
    : Promise.resolve([null, null, null] as const);

  const [, dbResult] = await Promise.all([
    Promise.all([
      broadcastLedConfig(params.tournamentId, payload),
      broadcastLedConfig(params.matchId, payload),
    ]),
    dbWrites,
  ]);
  return { nextRules: dbResult[0], updatedAt };
}

export async function triggerMatchIntroBanner(params: {
  tournamentId: string;
  banner: MatchIntroBannerState;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const nextBanner: MatchIntroBannerState = {
    ...params.banner,
    startedAt: updatedAt,
  };
  const payload: Partial<LedDisplayConfig> = {
    activeCastMatchId: params.banner.matchId,
    activeCastUpdatedAt: updatedAt,
    matchIntroBanner: nextBanner,
    matchIntroBannerUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
  };

  void broadcastLedConfig(params.tournamentId, payload);
  void broadcastLedConfig(params.banner.matchId, payload);

  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };

  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    client.from('match_events').insert({
      tournament_id: params.tournamentId,
      match_id: params.banner.matchId,
      event_type: 'overlay_layout_change',
      title: 'Match Intro & Toss Banner',
      subtitle: `${params.banner.teamAName} vs ${params.banner.teamBName}`,
      payload: {
        castPin: true,
        pinnedAt: updatedAt,
        matchIntroBanner: nextBanner,
        statusCast: false,
        statsCastTab: null,
        awardsCast: null,
        homeBannerCast: false,
        youtubeCast: null,
        adTakeover: false,
        activeAd: null,
        updatedAt,
      },
    }),
  ]);
  return { nextRules, updatedAt };
}

export async function pinMatchToTournamentCast(params: {
  tournamentId: string;
  matchId: string;
  rulesJson?: Record<string, unknown> | null;
  config: Partial<LedDisplayConfig>;
}): Promise<{ nextRules: Record<string, unknown> | null; pinnedAt: string }> {
  const client = getSupabaseClient();
  const pinnedAt = params.config.activeCastUpdatedAt ?? new Date().toISOString();
  const fullCfg: Partial<LedDisplayConfig> = {
    ...params.config,
    activeCastMatchId: params.matchId,
    activeCastUpdatedAt: pinnedAt,
    statusCast: params.config.statusCast ?? false,
    statusCastUpdatedAt: params.config.statusCastUpdatedAt ?? pinnedAt,
    statsCastTab: params.config.statsCastTab ?? null,
    statsCastUpdatedAt: params.config.statsCastUpdatedAt ?? pinnedAt,
    awardsCast: params.config.awardsCast ?? null,
    awardsCastUpdatedAt: params.config.awardsCastUpdatedAt ?? pinnedAt,
    homeBannerCast: params.config.homeBannerCast ?? false,
    homeBannerCastUpdatedAt: params.config.homeBannerCastUpdatedAt ?? pinnedAt,
    youtubeCast: params.config.youtubeCast ?? null,
    youtubeCastUpdatedAt: params.config.youtubeCastUpdatedAt ?? pinnedAt,
    activeAd: null,
    activeAdUpdatedAt: pinnedAt,
    ...('matchIntroBanner' in params.config
      ? {
          matchIntroBannerUpdatedAt: params.config.matchIntroBannerUpdatedAt ?? pinnedAt,
        }
      : {}),
  };

  const broadcastPromise = Promise.all([
    broadcastLedConfig(params.matchId, fullCfg),
    broadcastLedConfig(params.tournamentId, fullCfg),
  ]);

  if (!client) {
    await broadcastPromise;
    return { nextRules: null, pinnedAt };
  }

  // Persist cast pin to match_events (allowed for BOTH Admins & Authorized Scorers, AND in supabase_realtime!)
  const eventPromise = client.from('match_events').insert({
    tournament_id: params.tournamentId,
    match_id: params.matchId,
    event_type: 'overlay_layout_change',
    title: 'Cast to Big Screen',
    subtitle: params.config.layout ?? '',
    payload: {
      castPin: true,
      layout: params.config.layout,
      screenType: params.config.screenType,
      scale: params.config.scale,
      soundEnabled: params.config.soundEnabled,
      soundVolume: params.config.soundVolume,
      sfxEnabled: params.config.sfxEnabled,
      sfxVolume: params.config.sfxVolume,
      fromMatchStart: Boolean(params.config.fromMatchStart),
      pinnedAt,
      statusCast: params.config.statusCast ?? false,
      statsCastTab: params.config.statsCastTab ?? null,
      awardsCast: params.config.awardsCast ?? null,
      homeBannerCast: params.config.homeBannerCast ?? false,
      youtubeCast: params.config.youtubeCast ?? null,
      adTakeover: false,
      activeAd: null,
      updatedAt: pinnedAt,
      ...('matchIntroBanner' in params.config
        ? {
            matchIntroBanner: params.config.matchIntroBanner ?? null,
          }
        : {}),
    },
  });

  const tournamentPromise = persistTournamentLedConfig(
    params.tournamentId,
    params.rulesJson,
    fullCfg
  ).catch(() => null);

  const [, { error: eventErr }, nextRules] = await Promise.all([
    broadcastPromise,
    eventPromise,
    tournamentPromise,
  ]);
  if (eventErr && !nextRules) {
    throw eventErr;
  }
  return { nextRules, pinnedAt };
}

export async function triggerYouTubeCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
  videoId: string;
  title: string;
  channel?: string;
  muted?: boolean;
}): Promise<{ youtubeCast: YouTubeCastState; nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const nextYt: YouTubeCastState = {
    videoId: params.videoId,
    title: params.title,
    channel: params.channel,
    action: 'play',
    muted: params.muted ?? false,
    updatedAt,
  };
  const payload: Partial<LedDisplayConfig> = {
    youtubeCast: nextYt,
    youtubeCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
    statsCastTab: null,
    statsCastUpdatedAt: updatedAt,
    awardsCast: null,
    awardsCastUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { youtubeCast: nextYt, nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'YouTube Video Cast',
          subtitle: nextYt.title,
          payload: {
            youtubeCast: nextYt,
            adTakeover: false,
            activeAd: null,
            statusCast: false,
            statsCastTab: null,
            awardsCast: null,
            homeBannerCast: false,
            updatedAt,
          },
        })
      : Promise.resolve(null),
  ]);
  return { youtubeCast: nextYt, nextRules, updatedAt };
}

export async function controlYouTubeCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
  current: YouTubeCastState;
  action?: 'play' | 'pause';
  muted?: boolean;
}): Promise<{ youtubeCast: YouTubeCastState; nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const nextYt: YouTubeCastState = {
    ...params.current,
    action: params.action ?? params.current.action,
    muted: params.muted ?? params.current.muted ?? false,
    updatedAt,
  };
  const payload: Partial<LedDisplayConfig> = {
    youtubeCast: nextYt,
    youtubeCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { youtubeCast: nextYt, nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: `YouTube ${nextYt.action === 'pause' ? 'Paused' : 'Playing'}`,
          subtitle: nextYt.title,
          payload: { youtubeCast: nextYt, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { youtubeCast: nextYt, nextRules, updatedAt };
}

export async function stopYouTubeCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'YouTube Cast Stopped',
          subtitle: '',
          payload: { youtubeCast: null, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function triggerCountdownCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
  title?: string;
  subtitle?: string;
  durationSec?: number;
  teamAName?: string;
  teamAShortCode?: string;
  teamALogoUrl?: string;
  teamAColor?: string;
  teamBName?: string;
  teamBShortCode?: string;
  teamBLogoUrl?: string;
  teamBColor?: string;
}): Promise<{ countdownCast: CountdownCastState; nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const countdown: CountdownCastState = {
    id: `cd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: params.title?.trim() || 'MATCH STARTING',
    subtitle: params.subtitle?.trim() || 'PLAYERS TO THE MIDDLE',
    durationSec: params.durationSec ?? 10,
    startedAt: updatedAt,
    teamAName: params.teamAName,
    teamAShortCode: params.teamAShortCode,
    teamALogoUrl: params.teamALogoUrl,
    teamAColor: params.teamAColor,
    teamBName: params.teamBName,
    teamBShortCode: params.teamBShortCode,
    teamBLogoUrl: params.teamBLogoUrl,
    teamBColor: params.teamBColor,
  };
  const payload: Partial<LedDisplayConfig> = {
    countdownCast: countdown,
    countdownCastUpdatedAt: updatedAt,
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
    homeBannerCast: false,
    homeBannerCastUpdatedAt: updatedAt,
    youtubeCast: null,
    youtubeCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { countdownCast: countdown, nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Match Starter Countdown',
          subtitle: countdown.title,
          payload: {
            countdownCast: countdown,
            adTakeover: false,
            activeAd: null,
            homeBannerCast: false,
            youtubeCast: null,
            updatedAt,
          },
        })
      : Promise.resolve(null),
  ]);
  return { countdownCast: countdown, nextRules, updatedAt };
}

export async function cancelCountdownCast(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    countdownCast: null,
    countdownCastUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };
  const targetMatchId =
    params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    targetMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: targetMatchId,
          event_type: 'overlay_layout_change',
          title: 'Match Countdown Stopped',
          subtitle: '',
          payload: { countdownCast: null, updatedAt },
        })
      : Promise.resolve(null),
  ]);
  return { nextRules, updatedAt };
}

export async function triggerSoundFx(params: {
  tournamentId: string;
  matchId?: string | null;
  id: string;
  action?: 'play' | 'stop';
  presetId?: string;
  audioUrl?: string;
  title: string;
}): Promise<{ soundFx: SoundFxTrigger; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const fx: SoundFxTrigger = {
    id: params.id,
    action: params.action ?? 'play',
    presetId: params.presetId,
    audioUrl: params.audioUrl,
    title: params.title,
    nonce: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    triggeredAt: updatedAt,
  };
  const payload: Partial<LedDisplayConfig> = {
    soundFx: fx,
    soundFxUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const client = getSupabaseClient();
  if (client) {
    const targetMatchId =
      params.matchId ?? (await resolveFallbackMatchIdForTournament(params.tournamentId));
    if (targetMatchId) {
      void client.from('match_events').insert({
        tournament_id: params.tournamentId,
        match_id: targetMatchId,
        event_type: 'overlay_layout_change',
        title: fx.action === 'stop' ? 'Stadium Sound Stopped' : `Stadium Sound: ${fx.title}`,
        subtitle: fx.action === 'stop' ? 'Stopped' : fx.presetId || 'Custom Track',
        payload: { soundFx: fx, updatedAt },
      });
    }
  }
  return { soundFx: fx, updatedAt };
}

export async function stopSoundFx(params: {
  tournamentId: string;
  matchId?: string | null;
}): Promise<{ soundFx: SoundFxTrigger; updatedAt: string }> {
  return triggerSoundFx({
    tournamentId: params.tournamentId,
    matchId: params.matchId,
    id: '__stop__',
    action: 'stop',
    presetId: '__stop__',
    title: 'Stop Audio',
  });
}

export async function persistCustomSounds(params: {
  tournamentId: string;
  rulesJson?: Record<string, unknown> | null;
  sounds: CustomSoundItem[];
  matchId?: string | null;
}): Promise<{ nextRules: Record<string, unknown> | null; sounds: CustomSoundItem[]; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const validated = params.sounds.map((s) => ({
    ...s,
    audioUrl: sanitizeSoundboardAudioUrl(s.audioUrl),
  }));
  const payload: Partial<LedDisplayConfig> = {
    customSounds: validated,
    customSoundsUpdatedAt: updatedAt,
  };
  await Promise.all([
    broadcastLedConfig(params.tournamentId, payload),
    params.matchId ? broadcastLedConfig(params.matchId, payload) : Promise.resolve(),
  ]);
  const nextRules = await persistTournamentLedConfig(
    params.tournamentId,
    params.rulesJson,
    payload
  ).catch(() => null);
  return { nextRules, sounds: validated, updatedAt };
}

export async function persistTournamentBrandLogo(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  rawLogoUrl: string
): Promise<Record<string, unknown>> {
  const client = requireClient();
  const safeLogo = sanitizeBrandLogoUrl(rawLogoUrl);
  const existingLed = (rulesJson?.ledDisplay as Partial<LedDisplayConfig> | undefined) ?? {};
  const nextRules: Record<string, unknown> = {
    ...(rulesJson ?? {}),
    brandLogoUrl: safeLogo,
    ledDisplay: {
      ...existingLed,
      brandLogoUrl: safeLogo,
    },
  };
  const { error } = await client
    .from('tournaments')
    .update({ rules_json: nextRules })
    .eq('id', tournamentId);
  if (error) throw error;
  return nextRules;
}

export async function persistTournamentBanner(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  rawBannerUrl: string
): Promise<Record<string, unknown>> {
  const client = requireClient();
  const safeBanner = sanitizeTournamentBannerUrl(rawBannerUrl);
  const updatedAt = new Date().toISOString();
  const existingLed = (rulesJson?.ledDisplay as Partial<LedDisplayConfig> | undefined) ?? {};
  const nextRules: Record<string, unknown> = {
    ...(rulesJson ?? {}),
    ledDisplay: {
      ...existingLed,
      tournamentBannerUrl: safeBanner,
      tournamentBannerUpdatedAt: updatedAt,
    },
  };
  const { error } = await client
    .from('tournaments')
    .update({ rules_json: nextRules })
    .eq('id', tournamentId);
  if (error) throw error;
  return nextRules;
}

export async function persistCustomNoBallSound(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  rawAudioUrl: string
): Promise<Record<string, unknown>> {
  const safeUrl = sanitizeNoBallSoundUrl(rawAudioUrl);
  const updatedAt = new Date().toISOString();
  const nextRules = await persistTournamentLedConfig(tournamentId, rulesJson, {
    noBallSoundUrl: safeUrl,
    noBallSoundUpdatedAt: updatedAt,
  });
  if (!nextRules) throw new Error('Unable to save custom No-Ball sound.');
  return nextRules;
}

export async function persistTransitionVideo(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  rawVideoUrl: string
): Promise<Record<string, unknown>> {
  const safeUrl = sanitizeTransitionVideoUrl(rawVideoUrl);
  const updatedAt = new Date().toISOString();
  const nextRules = await persistTournamentLedConfig(tournamentId, rulesJson, {
    transitionVideoUrl: safeUrl,
    transitionVideoUpdatedAt: updatedAt,
  });
  if (!nextRules) throw new Error('Unable to save screen transition video.');
  return nextRules;
}

export function buildLedScreenUrl(
  matchId: string,
  screenType: LedScreenType = 'p4',
  scale: LedDisplayScale = 'normal'
): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ led: matchId, screen: screenType, size: scale });
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export function buildTournamentCastUrl(
  tournamentId: string,
  _screenType?: LedScreenType,
  _scale?: LedDisplayScale
): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ cast: tournamentId });
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export interface CastResolutionResult {
  tournament: Tournament;
  activeMatchId: string | null;
  savedConfig: Required<Omit<LedDisplayConfig, 'layout' | 'fromMatchStart'>>;
}

export async function resolveTournamentCastMatchId(
  tournamentId: string
): Promise<CastResolutionResult> {
  const client = requireClient();
  const [
    { data: tData, error: tErr },
    { data: mData, error: mErr },
    { data: evtData },
    { data: adEvtRow },
  ] = await Promise.all([
    client.from('tournaments').select('*').eq('id', tournamentId).single(),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', tournamentId)
      .order('match_number', { ascending: true }),
    client
      .from('match_events')
      .select('match_id, created_at, payload')
      .eq('tournament_id', tournamentId)
      .eq('event_type', 'overlay_layout_change')
      .order('created_at', { ascending: false })
      .limit(60),
    client
      .from('match_events')
      .select('match_id, created_at, payload')
      .eq('tournament_id', tournamentId)
      .eq('event_type', 'overlay_layout_change')
      .not('payload->>adTakeover', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (tErr) throw tErr;
  if (mErr) throw mErr;

  const tournament = tData as Tournament;
  const matches = (mData ?? []) as Match[];
  const baseSavedConfig = parseTournamentLedConfig(tournament.rules_json);

  // Check newest castPin event and newest adTakeover event in match_events (works for both Scorer and Admin)
  let latestCastEvent: {
    matchId: string;
    pinnedAtMs: number;
    pinnedAtIso: string;
    payload: Record<string, unknown>;
  } | null = null;
  let latestAdEvent: {
    ad: ActiveAdTakeover | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;

  let latestStatusEvent: {
    active: boolean;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestStatsCastEvent: {
    tab: StatsCastTab | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestAwardsEvent: {
    awards: AwardsCastState | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestHomeBannerEvent: {
    active: boolean;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestFinalistsEvent: {
    finalists: FinalistsRevealState | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestChampionEvent: {
    celebration: ChampionCelebrationState | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestMatchIntroEvent: {
    banner: MatchIntroBannerState | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestCountdownEvent: {
    countdownCast: CountdownCastState | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestYouTubeEvent: {
    youtubeCast: YouTubeCastState | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;
  let latestSoundFxEvent: {
    soundFx: SoundFxTrigger | null;
    updatedAtMs: number;
    updatedAtIso: string;
  } | null = null;

  for (const row of (evtData ?? []) as Array<{
    match_id: string;
    created_at: string;
    payload: Record<string, unknown> | null;
  }>) {
    if (!latestCastEvent && row.payload?.castPin === true) {
      const iso =
        typeof row.payload.pinnedAt === 'string' ? row.payload.pinnedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestCastEvent = {
          matchId: row.match_id,
          pinnedAtMs: ms,
          pinnedAtIso: iso,
          payload: row.payload,
        };
      }
    }
    if (!latestAdEvent && typeof row.payload?.adTakeover === 'boolean') {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestAdEvent = {
          ad: row.payload.adTakeover ? parseActiveAdTakeover(row.payload.activeAd) : null,
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestStatusEvent && typeof row.payload?.statusCast === 'boolean') {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestStatusEvent = {
          active: row.payload.statusCast,
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestStatsCastEvent && row.payload && 'statsCastTab' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestStatsCastEvent = {
          tab: parseStatsCastTab(row.payload.statsCastTab),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestAwardsEvent && row.payload && 'awardsCast' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestAwardsEvent = {
          awards: parseAwardsCast(row.payload.awardsCast),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestHomeBannerEvent && typeof row.payload?.homeBannerCast === 'boolean') {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestHomeBannerEvent = {
          active: row.payload.homeBannerCast,
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestFinalistsEvent && row.payload && 'finalistsReveal' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestFinalistsEvent = {
          finalists: parseFinalistsReveal(row.payload.finalistsReveal),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestChampionEvent && row.payload && 'championCelebration' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestChampionEvent = {
          celebration: parseChampionCelebration(row.payload.championCelebration),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestMatchIntroEvent && row.payload && 'matchIntroBanner' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestMatchIntroEvent = {
          banner: parseMatchIntroBanner(row.payload.matchIntroBanner),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestCountdownEvent && row.payload && 'countdownCast' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestCountdownEvent = {
          countdownCast: parseCountdownCast(row.payload.countdownCast),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestYouTubeEvent && row.payload && 'youtubeCast' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestYouTubeEvent = {
          youtubeCast: parseYouTubeCast(row.payload.youtubeCast),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (!latestSoundFxEvent && row.payload && 'soundFx' in row.payload) {
      const iso =
        typeof row.payload.updatedAt === 'string' ? row.payload.updatedAt : row.created_at;
      const ms = new Date(iso).getTime();
      if (!Number.isNaN(ms)) {
        latestSoundFxEvent = {
          soundFx: parseSoundFxTrigger(row.payload.soundFx),
          updatedAtMs: ms,
          updatedAtIso: iso,
        };
      }
    }
    if (
      latestCastEvent &&
      latestAdEvent &&
      latestStatusEvent &&
      latestStatsCastEvent &&
      latestAwardsEvent &&
      latestHomeBannerEvent &&
      latestFinalistsEvent &&
      latestChampionEvent &&
      latestMatchIntroEvent &&
      latestCountdownEvent &&
      latestYouTubeEvent &&
      latestSoundFxEvent
    ) {
      break;
    }
  }

  const rulesPinMs = baseSavedConfig.activeCastUpdatedAt
    ? new Date(baseSavedConfig.activeCastUpdatedAt).getTime()
    : 0;

  // Choose newest explicit pin across match_events and tournaments.rules_json
  let effectivePinMatchId = baseSavedConfig.activeCastMatchId;
  let effectivePinMs = Number.isNaN(rulesPinMs) ? 0 : rulesPinMs;
  const savedConfig = { ...baseSavedConfig };

  if (latestCastEvent && latestCastEvent.pinnedAtMs >= effectivePinMs) {
    effectivePinMatchId = latestCastEvent.matchId;
    effectivePinMs = latestCastEvent.pinnedAtMs;
    savedConfig.activeCastMatchId = latestCastEvent.matchId;
    savedConfig.activeCastUpdatedAt = latestCastEvent.pinnedAtIso;
    if (
      latestCastEvent.payload.screenType === 'p4' ||
      latestCastEvent.payload.screenType === 'tv'
    ) {
      savedConfig.screenType = latestCastEvent.payload.screenType;
    }
    if (latestCastEvent.payload.scale === 'normal' || latestCastEvent.payload.scale === 'xl') {
      savedConfig.scale = latestCastEvent.payload.scale;
    }
    if (typeof latestCastEvent.payload.soundEnabled === 'boolean') {
      savedConfig.soundEnabled = latestCastEvent.payload.soundEnabled;
    }
    if (
      typeof latestCastEvent.payload.soundVolume === 'number' &&
      Number.isFinite(latestCastEvent.payload.soundVolume)
    ) {
      savedConfig.soundVolume = Math.max(
        0,
        Math.min(100, Math.round(latestCastEvent.payload.soundVolume))
      );
    }
    if (typeof latestCastEvent.payload.sfxEnabled === 'boolean') {
      savedConfig.sfxEnabled = latestCastEvent.payload.sfxEnabled;
    }
    if (
      typeof latestCastEvent.payload.sfxVolume === 'number' &&
      Number.isFinite(latestCastEvent.payload.sfxVolume)
    ) {
      savedConfig.sfxVolume = Math.max(
        0,
        Math.min(100, Math.round(latestCastEvent.payload.sfxVolume))
      );
    }
  }

  const typedAdEvtRow = adEvtRow as
    | {
        match_id: string;
        created_at: string;
        payload: Record<string, unknown> | null;
      }
    | null
    | undefined;
  if (typedAdEvtRow?.payload && typeof typedAdEvtRow.payload.adTakeover === 'boolean') {
    const iso =
      typeof typedAdEvtRow.payload.updatedAt === 'string'
        ? typedAdEvtRow.payload.updatedAt
        : typedAdEvtRow.created_at;
    const ms = new Date(iso).getTime();
    if (!Number.isNaN(ms) && (!latestAdEvent || ms >= latestAdEvent.updatedAtMs)) {
      latestAdEvent = {
        ad: typedAdEvtRow.payload.adTakeover
          ? parseActiveAdTakeover(typedAdEvtRow.payload.activeAd)
          : null,
        updatedAtMs: ms,
        updatedAtIso: iso,
      };
    }
  }

  const rulesAdMs = baseSavedConfig.activeAdUpdatedAt
    ? new Date(baseSavedConfig.activeAdUpdatedAt).getTime()
    : 0;
  if (latestAdEvent && latestAdEvent.updatedAtMs >= (Number.isNaN(rulesAdMs) ? 0 : rulesAdMs)) {
    savedConfig.activeAd = latestAdEvent.ad;
    savedConfig.activeAdUpdatedAt = latestAdEvent.updatedAtIso;
  }
  savedConfig.activeAd = sanitizeHydratedAd(savedConfig.activeAd);

  const rulesStatusMs = baseSavedConfig.statusCastUpdatedAt
    ? new Date(baseSavedConfig.statusCastUpdatedAt).getTime()
    : 0;
  if (
    latestStatusEvent &&
    latestStatusEvent.updatedAtMs >= (Number.isNaN(rulesStatusMs) ? 0 : rulesStatusMs)
  ) {
    savedConfig.statusCast = latestStatusEvent.active;
    savedConfig.statusCastUpdatedAt = latestStatusEvent.updatedAtIso;
  }

  const rulesStatsCastMs = baseSavedConfig.statsCastUpdatedAt
    ? new Date(baseSavedConfig.statsCastUpdatedAt).getTime()
    : 0;
  if (
    latestStatsCastEvent &&
    latestStatsCastEvent.updatedAtMs >= (Number.isNaN(rulesStatsCastMs) ? 0 : rulesStatsCastMs)
  ) {
    savedConfig.statsCastTab = latestStatsCastEvent.tab;
    savedConfig.statsCastUpdatedAt = latestStatsCastEvent.updatedAtIso;
  }

  const rulesAwardsMs = baseSavedConfig.awardsCastUpdatedAt
    ? new Date(baseSavedConfig.awardsCastUpdatedAt).getTime()
    : 0;
  if (
    latestAwardsEvent &&
    latestAwardsEvent.updatedAtMs >= (Number.isNaN(rulesAwardsMs) ? 0 : rulesAwardsMs)
  ) {
    savedConfig.awardsCast = latestAwardsEvent.awards;
    savedConfig.awardsCastUpdatedAt = latestAwardsEvent.updatedAtIso;
  }

  const rulesHomeBannerMs = baseSavedConfig.homeBannerCastUpdatedAt
    ? new Date(baseSavedConfig.homeBannerCastUpdatedAt).getTime()
    : 0;
  if (
    latestHomeBannerEvent &&
    latestHomeBannerEvent.updatedAtMs >= (Number.isNaN(rulesHomeBannerMs) ? 0 : rulesHomeBannerMs)
  ) {
    savedConfig.homeBannerCast = latestHomeBannerEvent.active;
    savedConfig.homeBannerCastUpdatedAt = latestHomeBannerEvent.updatedAtIso;
  }

  const rulesFinalistsMs = baseSavedConfig.finalistsRevealUpdatedAt
    ? new Date(baseSavedConfig.finalistsRevealUpdatedAt).getTime()
    : 0;
  if (
    latestFinalistsEvent &&
    latestFinalistsEvent.updatedAtMs >= (Number.isNaN(rulesFinalistsMs) ? 0 : rulesFinalistsMs)
  ) {
    savedConfig.finalistsReveal = latestFinalistsEvent.finalists;
    savedConfig.finalistsRevealUpdatedAt = latestFinalistsEvent.updatedAtIso;
  }

  const rulesChampMs = baseSavedConfig.championCelebrationUpdatedAt
    ? new Date(baseSavedConfig.championCelebrationUpdatedAt).getTime()
    : 0;
  if (
    latestChampionEvent &&
    latestChampionEvent.updatedAtMs >= (Number.isNaN(rulesChampMs) ? 0 : rulesChampMs)
  ) {
    savedConfig.championCelebration = latestChampionEvent.celebration;
    savedConfig.championCelebrationUpdatedAt = latestChampionEvent.updatedAtIso;
  }

  const rulesIntroMs = baseSavedConfig.matchIntroBannerUpdatedAt
    ? new Date(baseSavedConfig.matchIntroBannerUpdatedAt).getTime()
    : 0;
  if (
    latestMatchIntroEvent &&
    latestMatchIntroEvent.updatedAtMs >= (Number.isNaN(rulesIntroMs) ? 0 : rulesIntroMs)
  ) {
    savedConfig.matchIntroBanner = latestMatchIntroEvent.banner;
    savedConfig.matchIntroBannerUpdatedAt = latestMatchIntroEvent.updatedAtIso;
  }

  const rulesCountdownMs = baseSavedConfig.countdownCastUpdatedAt
    ? new Date(baseSavedConfig.countdownCastUpdatedAt).getTime()
    : 0;
  if (
    latestCountdownEvent &&
    latestCountdownEvent.updatedAtMs >= (Number.isNaN(rulesCountdownMs) ? 0 : rulesCountdownMs)
  ) {
    savedConfig.countdownCast = latestCountdownEvent.countdownCast;
    savedConfig.countdownCastUpdatedAt = latestCountdownEvent.updatedAtIso;
  }
  if (!isCountdownCastActive(savedConfig.countdownCast)) {
    savedConfig.countdownCast = null;
  }

  const rulesYtMs = baseSavedConfig.youtubeCastUpdatedAt
    ? new Date(baseSavedConfig.youtubeCastUpdatedAt).getTime()
    : 0;
  if (
    latestYouTubeEvent &&
    latestYouTubeEvent.updatedAtMs >= (Number.isNaN(rulesYtMs) ? 0 : rulesYtMs)
  ) {
    savedConfig.youtubeCast = latestYouTubeEvent.youtubeCast;
    savedConfig.youtubeCastUpdatedAt = latestYouTubeEvent.updatedAtIso;
  }

  const rulesSoundFxMs = baseSavedConfig.soundFxUpdatedAt
    ? new Date(baseSavedConfig.soundFxUpdatedAt).getTime()
    : 0;
  if (
    latestSoundFxEvent &&
    latestSoundFxEvent.updatedAtMs >= (Number.isNaN(rulesSoundFxMs) ? 0 : rulesSoundFxMs)
  ) {
    savedConfig.soundFx = latestSoundFxEvent.soundFx;
    savedConfig.soundFxUpdatedAt = latestSoundFxEvent.updatedAtIso;
  }

  const liveMatches = matches.filter(
    (m) => m.status === 'live' || m.status === 'innings_break'
  );
  const liveMatch =
    liveMatches.length > 0
      ? [...liveMatches].sort(
          (a, b) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
            b.match_number - a.match_number
        )[0]
      : null;

  const pinnedMatch = effectivePinMatchId
    ? matches.find((m) => m.id === effectivePinMatchId) ?? null
    : null;

  let activeMatchId: string | null = null;

  if (pinnedMatch) {
    const isCompletedPin =
      pinnedMatch.status === 'completed' || pinnedMatch.status === 'abandoned';
    let liveActivityMs = liveMatch
      ? Math.max(
          liveMatch.started_at ? new Date(liveMatch.started_at).getTime() || 0 : 0,
          liveMatch.updated_at ? new Date(liveMatch.updated_at).getTime() || 0 : 0
        )
      : 0;

    if (liveMatch && liveMatch.id !== pinnedMatch.id && isCompletedPin) {
      const { data: latestDel } = await client
        .from('match_deliveries')
        .select('created_at')
        .eq('match_id', liveMatch.id)
        .eq('is_undone', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const delMs = latestDel?.created_at
        ? new Date(latestDel.created_at as string).getTime() || 0
        : 0;
      liveActivityMs = Math.max(liveActivityMs, delMs);
    }

    if (
      liveMatch &&
      liveMatch.id !== pinnedMatch.id &&
      (liveActivityMs >= effectivePinMs - 5_000 || (isCompletedPin && effectivePinMs === 0))
    ) {
      activeMatchId = liveMatch.id;
    } else {
      activeMatchId = pinnedMatch.id;
    }
  } else if (liveMatch) {
    activeMatchId = liveMatch.id;
  } else {
    const completed = matches
      .filter((m) => m.status === 'completed')
      .sort(
        (a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
          b.match_number - a.match_number
      );
    if (completed.length > 0) {
      activeMatchId = completed[0].id;
    } else {
      const upcoming = matches.find((m) => m.status === 'scheduled' || m.status === 'toss');
      activeMatchId = upcoming?.id ?? matches[0]?.id ?? null;
    }
  }

  return {
    tournament,
    activeMatchId,
    savedConfig,
  };
}

export function buildWheelLedScreenUrl(
  tournamentId: string,
  screenType: LedScreenType = 'p4',
  scale: LedDisplayScale = 'normal'
): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ wheel: tournamentId, screen: screenType, size: scale });
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export async function loadLedWheelBundle(tournamentId: string): Promise<LedWheelBundle> {
  const client = requireClient();
  const [
    { data: tData, error: tErr },
    { data: ttData, error: ttErr },
    { data: mData, error: mErr },
    logoById,
  ] = await Promise.all([
    client.from('tournaments').select('*').eq('id', tournamentId).single(),
    client
      .from('tournament_teams')
      .select('team:teams(*)')
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: true }),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', tournamentId)
      .order('match_number', { ascending: true }),
    resolveTeamLogosMap().catch(() => ({} as Record<string, string>)),
  ]);
  if (tErr) throw tErr;
  if (ttErr) throw ttErr;
  if (mErr) throw mErr;

  const teams = ((ttData ?? []) as unknown as { team: Team | null }[])
    .map((r) => r.team)
    .filter((t): t is Team => Boolean(t))
    .map((t) => ({
      ...t,
      logo_url: logoById[t.id] ?? t.logo_url ?? '',
    }));

  return {
    tournament: tData as Tournament,
    teams,
    matches: (mData ?? []) as Match[],
  };
}

export function buildPublicCentreUrl(tournamentId?: string | null): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ public: '1' });
  if (tournamentId) params.set('t', tournamentId);
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export async function updateMatchLedLayout(
  matchId: string,
  layout: OverlayLayout
): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('matches')
    .update({ active_overlay_layout: layout })
    .eq('id', matchId);
  if (error) throw error;
}

export async function loadLedMatchBundle(matchId: string): Promise<LedMatchBundle> {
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
    { data: batData, error: batErr },
    { data: bowlData, error: bowlErr },
    { data: delData, error: delErr },
    { data: evtData, error: evtErr },
    { data: ptsData, error: ptsErr },
    { data: ttData, error: ttErr },
    { data: allMData, error: allMErr },
    logoById,
  ] = await Promise.all([
    client
      .from('players')
      .select('*')
      .in('team_id', [matchRow.team_a_id, matchRow.team_b_id]),
    client
      .from('match_innings')
      .select('*')
      .eq('match_id', matchId)
      .order('innings_number', { ascending: true }),
    client
      .from('batting_scorecards')
      .select('*')
      .eq('match_id', matchId)
      .order('batting_position', { ascending: true }),
    client
      .from('bowling_scorecards')
      .select('*')
      .eq('match_id', matchId)
      .order('bowling_order', { ascending: true }),
    client
      .from('match_deliveries')
      .select('*')
      .eq('match_id', matchId)
      .eq('is_undone', false)
      .order('sequence_no', { ascending: true }),
    client
      .from('match_events')
      .select('*')
      .eq('match_id', matchId)
      .order('created_at', { ascending: false })
      .limit(12),
    client
      .from('tournament_points')
      .select('*, team:teams(*)')
      .eq('tournament_id', matchRow.tournament_id)
      .order('points', { ascending: false })
      .order('net_run_rate', { ascending: false }),
    client
      .from('tournament_teams')
      .select('team:teams(*)')
      .eq('tournament_id', matchRow.tournament_id)
      .order('created_at', { ascending: true }),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', matchRow.tournament_id)
      .order('match_number', { ascending: true }),
    resolveTeamLogosMap().catch(() => ({} as Record<string, string>)),
  ]);

  if (playersErr) throw playersErr;
  if (innErr) throw innErr;
  if (batErr) throw batErr;
  if (bowlErr) throw bowlErr;
  if (delErr) throw delErr;
  if (evtErr) throw evtErr;
  if (ptsErr) throw ptsErr;
  if (ttErr) throw ttErr;
  if (allMErr) throw allMErr;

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

  const playersById: Record<string, Player> = {};
  for (const p of (playersData ?? []) as Player[]) {
    playersById[p.id] = p;
  }

  const inningsList = (inningsData ?? []) as MatchInnings[];
  const batRows = (batData ?? []) as BattingScorecardRow[];
  const bowlRows = (bowlData ?? []) as BowlingScorecardRow[];
  const deliveries = (delData ?? []) as MatchDelivery[];

  const normalizedInnings = inningsList.map((inn) => {
    const innDeliveries = deliveries.filter((d) => d.innings_id === inn.id);
    if (innDeliveries.length > 0) {
      const delRuns = innDeliveries.reduce((sum, d) => sum + (d.total_runs ?? 0), 0);
      return { ...inn, total_runs: delRuns };
    }
    return { ...inn };
  });

  const inn1Normalized = normalizedInnings.find((i) => i.innings_number === 1);
  const inn3Normalized = normalizedInnings.find((i) => i.innings_number === 3);

  const inningsBundles: InningsScorecardBundle[] = normalizedInnings.map((inn) => {
    const battingTeam = inn.batting_team_id === matchRow.team_a_id ? matchRow.team_a : matchRow.team_b;
    const bowlingTeam = inn.bowling_team_id === matchRow.team_a_id ? matchRow.team_a : matchRow.team_b;
    const normalizedTarget =
      inn.innings_number === 2 && inn1Normalized
        ? inn1Normalized.total_runs + 1
        : inn.innings_number === 4 && inn3Normalized
          ? inn3Normalized.total_runs + 1
          : inn.target_runs;
    return {
      innings: { ...inn, target_runs: normalizedTarget },
      battingTeam,
      bowlingTeam,
      battingRows: batRows.filter((b) => b.innings_id === inn.id),
      bowlingRows: bowlRows.filter((b) => b.innings_id === inn.id),
      deliveries: deliveries.filter((d) => d.innings_id === inn.id),
    };
  });

  const activeInningsBundle =
    inningsBundles.find((b) => b.innings.innings_number === matchRow.current_innings_number) ??
    inningsBundles[inningsBundles.length - 1] ??
    null;

  const tournamentTeams = ((ttData ?? []) as unknown as { team: Team | null }[])
    .map((r) => r.team)
    .filter((t): t is Team => Boolean(t))
    .map((t) => ({
      ...t,
      logo_url: logoById[t.id] ?? t.logo_url ?? '',
    }));

  const resolvedStandings = ((ptsData ?? []) as TournamentPointWithTeam[]).map((row) => ({
    ...row,
    team: row.team
      ? { ...row.team, logo_url: logoById[row.team.id] ?? row.team.logo_url ?? '' }
      : row.team,
  }));

  return {
    match: matchRow,
    tournament: matchRow.tournament,
    teamA: matchRow.team_a,
    teamB: matchRow.team_b,
    playersById,
    inningsBundles,
    activeInningsBundle,
    recentEvents: (evtData ?? []) as MatchEvent[],
    standings: resolvedStandings,
    tournamentTeams,
    tournamentMatches: (allMData ?? []) as Match[],
  };
}

export async function loadTournamentStats(tournamentId: string): Promise<TournamentStatsBundle> {
  const client = requireClient();

  const [
    { data: tournamentData, error: tErr },
    { data: ptsData, error: ptsErr },
    { data: batData, error: batErr },
    { data: bowlData, error: bowlErr },
    { data: matchesData, error: mErr },
    { data: teamsData, error: teamErr },
    { data: ttData, error: ttErr },
    { data: playersData, error: playerErr },
  ] = await Promise.all([
    client.from('tournaments').select('*').eq('id', tournamentId).single(),
    client
      .from('tournament_points')
      .select('*, team:teams(*)')
      .eq('tournament_id', tournamentId)
      .order('points', { ascending: false })
      .order('net_run_rate', { ascending: false }),
    client.from('batting_scorecards').select('*').eq('tournament_id', tournamentId),
    client.from('bowling_scorecards').select('*').eq('tournament_id', tournamentId),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', tournamentId)
      .order('match_number', { ascending: true }),
    client.from('teams').select('*'),
    client
      .from('tournament_teams')
      .select('team_id')
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: true }),
    client.from('players').select('*'),
  ]);

  if (tErr) throw tErr;
  if (ptsErr) throw ptsErr;
  if (batErr) throw batErr;
  if (bowlErr) throw bowlErr;
  if (mErr) throw mErr;
  if (teamErr) throw teamErr;
  if (ttErr) throw ttErr;
  if (playerErr) throw playerErr;

  const assignedTeams = assignUniqueDefaultLogosToTeams((teamsData ?? []) as Team[]);
  const teamsById = new Map<string, Team>();
  for (const t of assignedTeams.teams) {
    teamsById.set(t.id, t);
  }

  const tournamentTeams = ((ttData ?? []) as { team_id: string }[])
    .map((r) => teamsById.get(r.team_id))
    .filter((t): t is Team => Boolean(t));

  const playersById = new Map<string, Player>();
  for (const p of (playersData ?? []) as Player[]) {
    playersById.set(p.id, p);
  }

  // Batting aggregation
  const batAgg = new Map<
    string,
    {
      innings: number;
      notOuts: number;
      runs: number;
      balls: number;
      highestScore: number;
      highestNotOut: boolean;
      fours: number;
      sixes: number;
      fifties: number;
      hundreds: number;
    }
  >();

  for (const row of (batData ?? []) as BattingScorecardRow[]) {
    const played = row.balls_faced > 0 || row.runs > 0 || row.is_out || row.is_retired_hurt;
    if (!played) continue;

    const cur = batAgg.get(row.player_id) ?? {
      innings: 0,
      notOuts: 0,
      runs: 0,
      balls: 0,
      highestScore: 0,
      highestNotOut: false,
      fours: 0,
      sixes: 0,
      fifties: 0,
      hundreds: 0,
    };

    cur.innings += 1;
    if (!row.is_out) cur.notOuts += 1;
    cur.runs += row.runs;
    cur.balls += row.balls_faced;
    cur.fours += row.fours;
    cur.sixes += row.sixes;
    if (row.runs >= 100) cur.hundreds += 1;
    else if (row.runs >= 50) cur.fifties += 1;

    if (
      row.runs > cur.highestScore ||
      (row.runs === cur.highestScore && !row.is_out && !cur.highestNotOut)
    ) {
      cur.highestScore = row.runs;
      cur.highestNotOut = !row.is_out;
    }

    batAgg.set(row.player_id, cur);
  }

  const battingLeaders: BattingLeaderRow[] = [];
  for (const [playerId, s] of batAgg.entries()) {
    const player = playersById.get(playerId);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;

    const dismissals = s.innings - s.notOuts;
    const average = dismissals > 0 ? s.runs / dismissals : s.runs;
    const strikeRate = s.balls > 0 ? (s.runs / s.balls) * 100 : 0;

    battingLeaders.push({
      player,
      team,
      ...s,
      average,
      strikeRate,
    });
  }
  battingLeaders.sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate);

  // Bowling aggregation
  const bowlAgg = new Map<
    string,
    {
      innings: number;
      legalBalls: number;
      maidens: number;
      runsConceded: number;
      wickets: number;
      bestWickets: number;
      bestRuns: number;
    }
  >();

  for (const row of (bowlData ?? []) as BowlingScorecardRow[]) {
    if (row.legal_balls === 0 && row.runs_conceded === 0 && row.wickets === 0) continue;

    const cur = bowlAgg.get(row.player_id) ?? {
      innings: 0,
      legalBalls: 0,
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      bestWickets: -1,
      bestRuns: 9999,
    };

    cur.innings += 1;
    cur.legalBalls += row.legal_balls;
    cur.maidens += row.maidens;
    cur.runsConceded += row.runs_conceded;
    cur.wickets += row.wickets;

    if (
      row.wickets > cur.bestWickets ||
      (row.wickets === cur.bestWickets && row.runs_conceded < cur.bestRuns)
    ) {
      cur.bestWickets = row.wickets;
      cur.bestRuns = row.runs_conceded;
    }

    bowlAgg.set(row.player_id, cur);
  }

  const bowlingLeaders: BowlingLeaderRow[] = [];
  for (const [playerId, s] of bowlAgg.entries()) {
    const player = playersById.get(playerId);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;

    const oversDisplay = `${Math.floor(s.legalBalls / 6)}.${s.legalBalls % 6}`;
    const economy = s.legalBalls > 0 ? (s.runsConceded / s.legalBalls) * 6 : 0;

    bowlingLeaders.push({
      player,
      team,
      innings: s.innings,
      legalBalls: s.legalBalls,
      oversDisplay,
      maidens: s.maidens,
      runsConceded: s.runsConceded,
      wickets: s.wickets,
      bestWickets: Math.max(0, s.bestWickets),
      bestRuns: s.bestWickets >= 0 ? s.bestRuns : 0,
      economy,
    });
  }
  bowlingLeaders.sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const potmAwards: PotmAwardRow[] = [];
  for (const m of (matchesData ?? []) as Match[]) {
    if (!m.player_of_match_id) continue;
    const player = playersById.get(m.player_of_match_id);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;
    potmAwards.push({
      matchId: m.id,
      matchNumber: m.match_number,
      stage: m.stage,
      resultSummary: m.result_summary,
      player,
      team,
    });
  }

  const resolvedStandings = ((ptsData ?? []) as TournamentPointWithTeam[]).map((row) => ({
    ...row,
    team: row.team ? (teamsById.get(row.team.id) ?? row.team) : row.team,
  }));

  // Series MVP aggregation (Batting + Bowling + Fielding dismissals + MOTM awards)
  const motmCounts = new Map<string, number>();
  for (const a of potmAwards) {
    motmCounts.set(a.player.id, (motmCounts.get(a.player.id) ?? 0) + 1);
  }
  const seriesInputs: Array<{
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
  }> = [];

  for (const row of (batData ?? []) as BattingScorecardRow[]) {
    const p = playersById.get(row.player_id);
    if (p && (row.balls_faced > 0 || row.runs > 0 || row.is_out)) {
      seriesInputs.push({
        playerId: row.player_id,
        teamId: p.team_id,
        runs: row.runs,
        ballsFaced: row.balls_faced,
        fours: row.fours,
        sixes: row.sixes,
        notOut: !row.is_out,
      });
    }
    if (row.fielder_id) {
      const f = playersById.get(row.fielder_id);
      if (f) {
        seriesInputs.push({
          playerId: row.fielder_id,
          teamId: f.team_id,
          fieldingDismissals: 1,
        });
      }
    }
  }
  for (const row of (bowlData ?? []) as BowlingScorecardRow[]) {
    const p = playersById.get(row.player_id);
    if (p && (row.legal_balls > 0 || row.runs_conceded > 0 || row.wickets > 0)) {
      seriesInputs.push({
        playerId: row.player_id,
        teamId: p.team_id,
        wickets: row.wickets,
        maidens: row.maidens,
        legalBallsBowled: row.legal_balls,
        runsConceded: row.runs_conceded,
      });
    }
  }
  for (const [playerId, count] of motmCounts.entries()) {
    const p = playersById.get(playerId);
    if (p) {
      seriesInputs.push({
        playerId,
        teamId: p.team_id,
        motmAwards: count,
      });
    }
  }

  const mvpRanked = computeSeriesMvpRanking(seriesInputs);
  const seriesMvpLeaders: SeriesMvpLeaderRow[] = [];
  for (const cand of mvpRanked) {
    const player = playersById.get(cand.playerId);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;
    seriesMvpLeaders.push({
      player,
      team,
      impactPoints: cand.impactPoints,
      runs: cand.runs,
      ballsFaced: cand.ballsFaced,
      fours: cand.fours,
      sixes: cand.sixes,
      wickets: cand.wickets,
      maidens: cand.maidens,
      legalBallsBowled: cand.legalBallsBowled,
      runsConceded: cand.runsConceded,
      economy:
        cand.legalBallsBowled > 0 ? (cand.runsConceded * 6) / cand.legalBallsBowled : 0,
      fieldingDismissals: cand.fieldingDismissals,
      motmAwards: cand.motmAwards,
    });
  }

  return {
    tournament: tournamentData as Tournament,
    standings: resolvedStandings,
    tournamentTeams,
    tournamentMatches: (matchesData ?? []) as Match[],
    battingLeaders,
    bowlingLeaders,
    potmAwards,
    seriesMvpLeaders,
    orangeCap: battingLeaders[0] ?? null,
    purpleCap: bowlingLeaders[0] ?? null,
    manOfTheSeries: seriesMvpLeaders[0] ?? null,
  };
}
