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
import { resolveTeamLogosMap } from './tournamentService';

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

export interface TournamentStatsBundle {
  tournament: Tournament;
  standings: TournamentPointWithTeam[];
  tournamentTeams: Team[];
  tournamentMatches: Match[];
  battingLeaders: BattingLeaderRow[];
  bowlingLeaders: BowlingLeaderRow[];
  potmAwards: PotmAwardRow[];
}

export interface LedWheelBundle {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
}

export type LedScreenType = 'p4' | 'tv';
export type LedDisplayScale = 'normal' | 'xl';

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

export interface LedDisplayConfig {
  screenType: LedScreenType;
  scale: LedDisplayScale;
  soundEnabled?: boolean;
  soundVolume?: number;
  brandLogoUrl?: string;
  layout?: OverlayLayout;
  activeCastMatchId?: string;
  activeCastUpdatedAt?: string;
  activeAd?: ActiveAdTakeover | null;
  activeAdUpdatedAt?: string;
  statusCast?: boolean;
  statusCastUpdatedAt?: string;
  finalistsReveal?: FinalistsRevealState | null;
  finalistsRevealUpdatedAt?: string;
  championCelebration?: ChampionCelebrationState | null;
  championCelebrationUpdatedAt?: string;
  matchIntroBanner?: MatchIntroBannerState | null;
  matchIntroBannerUpdatedAt?: string;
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
    createdEntry.channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        createdEntry.isSubscribed = true;
        while (createdEntry.readyWaiters.length > 0) {
          const resolveWaiter = createdEntry.readyWaiters.shift();
          resolveWaiter?.();
        }
      }
    });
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
  return {
    screenType: raw?.screenType === 'tv' ? 'tv' : 'p4',
    scale: raw?.scale === 'xl' ? 'xl' : 'normal',
    soundEnabled: raw?.soundEnabled !== false,
    soundVolume: parsedVol,
    brandLogoUrl: typeof raw?.brandLogoUrl === 'string' && raw.brandLogoUrl ? raw.brandLogoUrl : rootLogo,
    activeCastMatchId: typeof raw?.activeCastMatchId === 'string' ? raw.activeCastMatchId : '',
    activeCastUpdatedAt: typeof raw?.activeCastUpdatedAt === 'string' ? raw.activeCastUpdatedAt : '',
    activeAd: parseActiveAdTakeover(raw?.activeAd),
    activeAdUpdatedAt: typeof raw?.activeAdUpdatedAt === 'string' ? raw.activeAdUpdatedAt : '',
    statusCast: raw?.statusCast === true,
    statusCastUpdatedAt: typeof raw?.statusCastUpdatedAt === 'string' ? raw.statusCastUpdatedAt : '',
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
    try {
      await existingEntry.channel.send({
        type: 'broadcast',
        event: 'led_config',
        payload: config,
      });
    } catch {
      // ignore send errors
    }
    return;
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
  if (config.brandLogoUrl !== undefined) cleaned.brandLogoUrl = config.brandLogoUrl;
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
          payload: { statusCast: true, updatedAt },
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

export async function dismissMatchIntroBanner(params: {
  tournamentId: string;
  matchId: string;
  rulesJson?: Record<string, unknown> | null;
  config?: Partial<LedDisplayConfig>;
}): Promise<{ nextRules: Record<string, unknown> | null; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const payload: Partial<LedDisplayConfig> = {
    ...(params.config ?? {}),
    layout: 'tv',
    activeCastMatchId: params.matchId,
    activeCastUpdatedAt: updatedAt,
    matchIntroBanner: null,
    matchIntroBannerUpdatedAt: updatedAt,
    statusCast: false,
    statusCastUpdatedAt: updatedAt,
  };

  void broadcastLedConfig(params.tournamentId, payload);
  void broadcastLedConfig(params.matchId, payload);

  const client = getSupabaseClient();
  if (!client) return { nextRules: null, updatedAt };

  const [nextRules] = await Promise.all([
    persistTournamentLedConfig(params.tournamentId, params.rulesJson, payload).catch(() => null),
    client
      .from('matches')
      .update({ active_overlay_layout: 'tv' })
      .eq('id', params.matchId),
    client.from('match_events').insert({
      tournament_id: params.tournamentId,
      match_id: params.matchId,
      event_type: 'overlay_layout_change',
      title: 'Match Going Live',
      subtitle: 'tv',
      payload: {
        castPin: true,
        layout: 'tv',
        screenType: params.config?.screenType,
        scale: params.config?.scale,
        soundEnabled: params.config?.soundEnabled,
        soundVolume: params.config?.soundVolume,
        pinnedAt: updatedAt,
        matchIntroBanner: null,
        statusCast: false,
        updatedAt,
      },
    }),
  ]);
  return { nextRules, updatedAt };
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
  };

  // Broadcast immediately across tabs & Supabase Realtime
  void broadcastLedConfig(params.matchId, fullCfg);
  void broadcastLedConfig(params.tournamentId, fullCfg);

  if (!client) {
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
      fromMatchStart: Boolean(params.config.fromMatchStart),
      pinnedAt,
      ...('matchIntroBanner' in params.config
        ? {
            matchIntroBanner: params.config.matchIntroBanner ?? null,
            updatedAt: pinnedAt,
          }
        : {}),
    },
  });

  const tournamentPromise = persistTournamentLedConfig(
    params.tournamentId,
    params.rulesJson,
    fullCfg
  ).catch(() => null);

  const [{ error: eventErr }, nextRules] = await Promise.all([eventPromise, tournamentPromise]);
  if (eventErr && !nextRules) {
    throw eventErr;
  }
  return { nextRules, pinnedAt };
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
  const [{ data: tData, error: tErr }, { data: mData, error: mErr }, { data: evtData }] =
    await Promise.all([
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
        .limit(25),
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
    if (
      latestCastEvent &&
      latestAdEvent &&
      latestStatusEvent &&
      latestFinalistsEvent &&
      latestChampionEvent &&
      latestMatchIntroEvent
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
  }

  const rulesAdMs = baseSavedConfig.activeAdUpdatedAt
    ? new Date(baseSavedConfig.activeAdUpdatedAt).getTime()
    : 0;
  if (latestAdEvent && latestAdEvent.updatedAtMs >= (Number.isNaN(rulesAdMs) ? 0 : rulesAdMs)) {
    savedConfig.activeAd = latestAdEvent.ad;
    savedConfig.activeAdUpdatedAt = latestAdEvent.updatedAtIso;
  }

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

  return {
    tournament: tournamentData as Tournament,
    standings: resolvedStandings,
    tournamentTeams,
    tournamentMatches: (matchesData ?? []) as Match[],
    battingLeaders,
    bowlingLeaders,
    potmAwards,
  };
}
