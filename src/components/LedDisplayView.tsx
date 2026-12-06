import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Trophy } from 'lucide-react';
import {
  isKnockoutTournament,
  parseKnockoutRules,
  type KnockoutWheelDrawState,
} from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import { playBroadcastSound, unlockBroadcastAudio } from '../services/ledSoundEngine';
import {
  loadLedMatchBundle,
  loadLedWheelBundle,
  parseTournamentLedConfig,
  type LedDisplayConfig,
  type LedDisplayScale,
  type LedMatchBundle,
  type LedScreenType,
  type LedWheelBundle,
} from '../services/publicDisplayService';
import type { MatchDelivery, MatchEvent, OverlayLayout, Team } from '../types/database';
import { KnockoutBracketView } from './KnockoutBracketView';
import { KnockoutLotteryWheel } from './KnockoutLotteryWheel';
import { ShopStewardLogo } from './ShopStewardLogo';
import { TeamCrest } from './TeamCrest';

interface LedDisplayViewProps {
  matchId: string;
  initialScreenType?: LedScreenType;
  initialScale?: LedDisplayScale;
  hasExplicitScreenParam?: boolean;
  hasExplicitSizeParam?: boolean;
}

function normalizeTeamColor(hex: string | undefined | null, fallback = '#fbbf24'): string {
  const trimmed = (hex ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function CricketBallSvg({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="cricketBallGrad" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#f87171" />
          <stop offset="48%" stopColor="#dc2626" />
          <stop offset="100%" stopColor="#450a0a" />
        </radialGradient>
      </defs>
      <circle
        cx="24"
        cy="24"
        r="20"
        fill="url(#cricketBallGrad)"
        stroke="#fca5a5"
        strokeOpacity="0.45"
        strokeWidth="1.5"
      />
      <g className="animate-ball-spin" style={{ transformOrigin: '24px 24px' }}>
        <path
          d="M11 10 C20 19, 20 29, 11 38"
          fill="none"
          stroke="#fef3c7"
          strokeWidth="2.2"
          strokeDasharray="3 2.5"
          strokeLinecap="round"
        />
        <path
          d="M37 10 C28 19, 28 29, 37 38"
          fill="none"
          stroke="#fef3c7"
          strokeWidth="2.2"
          strokeDasharray="3 2.5"
          strokeLinecap="round"
        />
      </g>
      <ellipse cx="17" cy="14" rx="5" ry="2.5" fill="#ffffff" fillOpacity="0.22" transform="rotate(-28 17 14)" />
    </svg>
  );
}

interface OverBarPoint {
  overNumber: number;
  runs: number;
  wickets: number;
  compareRuns: number | null;
}

function OverManhattanChart({
  deliveries,
  compareDeliveries,
  maxOvers,
  activeOverIndex,
  isP4,
}: {
  deliveries: MatchDelivery[];
  compareDeliveries?: MatchDelivery[];
  maxOvers: number;
  activeOverIndex: number;
  isP4: boolean;
}) {
  const bars = useMemo<OverBarPoint[]>(() => {
    const byOver = new Map<number, { runs: number; wickets: number }>();
    for (const d of deliveries) {
      const cur = byOver.get(d.over_number) ?? { runs: 0, wickets: 0 };
      cur.runs += d.total_runs;
      if (d.is_wicket && d.wicket_type !== 'retired_hurt') cur.wickets += 1;
      byOver.set(d.over_number, cur);
    }

    const cmpByOver = new Map<number, number>();
    if (compareDeliveries && compareDeliveries.length > 0) {
      for (const d of compareDeliveries) {
        cmpByOver.set(d.over_number, (cmpByOver.get(d.over_number) ?? 0) + d.total_runs);
      }
    }

    const highestStartedOver = Math.max(
      activeOverIndex,
      ...Array.from(byOver.keys()),
      0
    );
    const totalToDisplay = Math.min(Math.max(maxOvers, highestStartedOver + 1), 12);
    const startOver = Math.max(0, highestStartedOver + 1 - totalToDisplay);

    const list: OverBarPoint[] = [];
    for (let ov = startOver; ov < startOver + totalToDisplay; ov += 1) {
      const cur = byOver.get(ov);
      list.push({
        overNumber: ov,
        runs: cur?.runs ?? 0,
        wickets: cur?.wickets ?? 0,
        compareRuns: cmpByOver.has(ov) ? (cmpByOver.get(ov) ?? 0) : null,
      });
    }
    return list;
  }, [deliveries, compareDeliveries, maxOvers, activeOverIndex]);

  const peakRuns = Math.max(
    12,
    ...bars.map((b) => Math.max(b.runs, b.compareRuns ?? 0))
  );

  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 ${
        isP4
          ? 'border-slate-800 bg-[#050810]'
          : 'border-slate-800/80 bg-gradient-to-b from-slate-900/60 to-slate-950/90'
      }`}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-slate-300 sm:text-sm">
          Over-By-Over Run Flow
        </span>
        <div className="flex items-center gap-3 font-broadcast text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-sky-400" />
            Completed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-amber-400" />
            Current
          </span>
          {compareDeliveries && compareDeliveries.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-sm bg-slate-600" />
              1st Inns
            </span>
          )}
        </div>
      </div>

      <div className="flex h-24 items-end gap-2 sm:h-28">
        {bars.map((bar) => {
          const isActive = bar.overNumber === activeOverIndex;
          const hasStarted =
            bar.overNumber <= activeOverIndex || bar.runs > 0 || bar.wickets > 0;
          const heightPct = hasStarted
            ? Math.max(bar.runs > 0 ? 18 : 8, Math.round((bar.runs / peakRuns) * 100))
            : 6;
          const cmpHeightPct =
            bar.compareRuns !== null
              ? Math.max(8, Math.round((bar.compareRuns / peakRuns) * 100))
              : null;

          return (
            <div
              key={bar.overNumber}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            >
              <div className="relative flex w-full flex-1 items-end justify-center gap-1">
                {cmpHeightPct !== null && (
                  <div
                    className="w-2 rounded-t bg-slate-700/75 transition-all duration-300"
                    style={{ height: `${cmpHeightPct}%` }}
                  />
                )}
                <div className="relative flex h-full w-full max-w-[34px] flex-col items-center justify-end">
                  {bar.wickets > 0 && (
                    <span className="mb-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 font-mono-num text-[10px] font-black text-white shadow-[0_0_8px_rgba(220,38,38,0.65)]">
                      {bar.wickets > 1 ? `${bar.wickets}W` : 'W'}
                    </span>
                  )}
                  {hasStarted && (
                    <span
                      className={`mb-0.5 font-mono-num text-[11px] font-extrabold leading-none ${
                        isActive ? 'text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      {bar.runs}
                    </span>
                  )}
                  <div
                    className={`w-full rounded-t-md transition-all duration-300 ${
                      !hasStarted
                        ? 'border border-dashed border-slate-800 bg-slate-950/60'
                        : isActive
                          ? 'bg-gradient-to-t from-amber-500 to-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                          : 'bg-gradient-to-t from-sky-600 to-sky-400'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
              </div>
              <span
                className={`font-mono-num text-[10px] font-bold uppercase ${
                  isActive ? 'text-amber-400' : 'text-slate-500'
                }`}
              >
                Ov {bar.overNumber + 1}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatBallChip(d: MatchDelivery): { text: string; tone: string; label: string } {
  if (d.is_wicket) {
    if (d.wicket_type === 'retired_hurt') {
      return {
        text: 'RH',
        tone: 'bg-gradient-to-b from-amber-400 to-amber-600 text-black border-amber-300',
        label: 'Retired Hurt',
      };
    }
    if (d.wicket_type === 'retired_out') {
      return {
        text: 'RO',
        tone: 'bg-gradient-to-b from-red-500 to-red-700 text-white border-red-300',
        label: 'Retired Out',
      };
    }
    return {
      text: d.total_runs > 0 ? `W+${d.total_runs}` : 'W',
      tone: 'bg-gradient-to-b from-red-500 to-red-700 text-white border-red-300 shadow-[0_0_18px_rgba(220,38,38,0.5)]',
      label: 'Wicket',
    };
  }
  if (d.extra_type === 'wide') {
    return {
      text: d.total_runs > 1 ? `${d.total_runs}Wd` : 'Wd',
      tone: 'bg-gradient-to-b from-orange-400 to-orange-600 text-black border-orange-200',
      label: 'Wide',
    };
  }
  if (d.extra_type === 'no_ball') {
    return {
      text: d.total_runs > 1 ? `${d.total_runs}Nb` : 'Nb',
      tone: 'bg-gradient-to-b from-orange-400 to-orange-600 text-black border-orange-200',
      label: 'No Ball',
    };
  }
  if (d.extra_type === 'bye') {
    return {
      text: `${d.total_runs}B`,
      tone: 'bg-gradient-to-b from-slate-700 to-slate-900 text-slate-100 border-slate-500',
      label: 'Bye',
    };
  }
  if (d.extra_type === 'leg_bye') {
    return {
      text: `${d.total_runs}LB`,
      tone: 'bg-gradient-to-b from-slate-700 to-slate-900 text-slate-100 border-slate-500',
      label: 'Leg Bye',
    };
  }
  if (d.is_boundary_six) {
    return {
      text: '6',
      tone: 'bg-gradient-to-b from-amber-300 to-amber-500 text-black border-amber-200 shadow-[0_0_20px_rgba(251,191,36,0.5)]',
      label: 'Six',
    };
  }
  if (d.is_boundary_four) {
    return {
      text: '4',
      tone: 'bg-gradient-to-b from-sky-300 to-sky-500 text-black border-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.45)]',
      label: 'Four',
    };
  }
  return {
    text: d.total_runs === 0 ? '•' : String(d.total_runs),
    tone:
      d.total_runs === 0
        ? 'bg-gradient-to-b from-slate-800/80 to-slate-950 text-slate-400 border-slate-700'
        : 'bg-gradient-to-b from-slate-700 to-slate-900 text-white border-slate-500',
    label: `${d.total_runs} runs`,
  };
}

const CELEBRATION_TYPES = new Set<string>([
  'four',
  'six',
  'wicket',
  'milestone_50',
  'milestone_100',
  'innings_end',
  'match_end',
]);

interface ActiveCelebrationState {
  id: string;
  eventType: string;
  heroSymbol: string | null;
  title: string;
  subtitle: string | null;
}

interface ActiveFlickerState {
  id: string;
  kind: 'wide' | 'no_ball';
  label: string;
  subLabel: string;
}

interface DeliveryFxBroadcastPayload {
  clientDeliveryId?: string;
  fxKinds?: string[];
  totalRuns?: number;
  strikerName?: string;
  bowlerName?: string;
  dismissedName?: string;
  wicketType?: string;
}

function getHeroSymbolForEvent(eventType: string): string | null {
  switch (eventType) {
    case 'four':
      return '4';
    case 'six':
      return '6';
    case 'wicket':
    case 'retired_out':
      return 'W';
    case 'milestone_50':
      return '50';
    case 'milestone_100':
      return '100';
    default:
      return null;
  }
}

export function LedDisplayView({
  matchId,
  initialScreenType = 'p4',
  initialScale = 'normal',
  hasExplicitScreenParam = false,
  hasExplicitSizeParam = false,
}: LedDisplayViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [bundle, setBundle] = useState<LedMatchBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [screenType, setScreenType] = useState<LedScreenType>(initialScreenType);
  const [scale, setScale] = useState<LedDisplayScale>(initialScale);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [brandLogoUrl, setBrandLogoUrl] = useState<string>('');
  const soundEnabledRef = useRef<boolean>(true);
  const hasBroadcastOverrideRef = useRef(false);

  const [activeBanner, setActiveBanner] = useState<ActiveCelebrationState | null>(null);
  const [activeFlicker, setActiveFlicker] = useState<ActiveFlickerState | null>(null);
  const [broadcastDraw, setBroadcastDraw] = useState<KnockoutWheelDrawState | null | undefined>(
    undefined
  );
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const seenDeliveryIdsRef = useRef<Set<string>>(new Set());
  const initializedEventsRef = useRef(false);
  const initializedDeliveriesRef = useRef(false);
  const lastDeliveryFxAtRef = useRef<number>(0);
  const bannerTimerRef = useRef<number | null>(null);
  const flickerTimerRef = useRef<number | null>(null);
  const bundleRef = useRef<LedMatchBundle | null>(null);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    bundleRef.current = bundle;
  }, [bundle]);

  const showCelebration = useCallback(
    (
      cel: ActiveCelebrationState,
      soundEvt?: 'four' | 'six' | 'wicket' | 'milestone'
    ) => {
      setActiveBanner(cel);
      if (bannerTimerRef.current) {
        window.clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = window.setTimeout(() => {
        setActiveBanner(null);
      }, 4000);

      if (soundEvt && soundEnabledRef.current) {
        playBroadcastSound(soundEvt);
      }
    },
    []
  );

  const triggerFlicker = useCallback(
    (id: string, kind: 'wide' | 'no_ball', label: string, subLabel: string) => {
      setActiveFlicker({ id, kind, label, subLabel });
      if (flickerTimerRef.current) {
        window.clearTimeout(flickerTimerRef.current);
      }
      flickerTimerRef.current = window.setTimeout(() => {
        setActiveFlicker(null);
      }, 2000);

      if (soundEnabledRef.current) {
        playBroadcastSound(kind);
      }
    },
    []
  );

  const handleDeliveryFx = useCallback(
    (payload: DeliveryFxBroadcastPayload) => {
      const deliveryKey = payload.clientDeliveryId;
      if (!deliveryKey || seenDeliveryIdsRef.current.has(deliveryKey)) return;
      seenDeliveryIdsRef.current.add(deliveryKey);

      const fxKinds = payload.fxKinds ?? [];
      if (fxKinds.length === 0) return;

      const strikerName = payload.strikerName || 'Batter';
      const bowlerName = payload.bowlerName || 'Bowler';
      const dismissedName = payload.dismissedName || strikerName;
      const totalRuns = Number(payload.totalRuns ?? 0);

      if (fxKinds.includes('wicket')) {
        lastDeliveryFxAtRef.current = Date.now();
        showCelebration(
          {
            id: deliveryKey,
            eventType: 'wicket',
            heroSymbol: 'W',
            title: 'OUT!',
            subtitle: `${dismissedName} · b ${bowlerName}`,
          },
          'wicket'
        );
      } else if (fxKinds.includes('six')) {
        lastDeliveryFxAtRef.current = Date.now();
        showCelebration(
          {
            id: deliveryKey,
            eventType: 'six',
            heroSymbol: '6',
            title: 'MAXIMUM SIX!',
            subtitle: `${strikerName} launches it over the ropes`,
          },
          'six'
        );
      } else if (fxKinds.includes('four')) {
        lastDeliveryFxAtRef.current = Date.now();
        showCelebration(
          {
            id: deliveryKey,
            eventType: 'four',
            heroSymbol: '4',
            title: 'CRACKING FOUR!',
            subtitle: `${strikerName} threads the boundary`,
          },
          'four'
        );
      }

      if (fxKinds.includes('wide')) {
        triggerFlicker(
          deliveryKey,
          'wide',
          'WIDE BALL',
          totalRuns > 1 ? `+${totalRuns} RUNS · RE-BOWL` : '+1 EXTRA · RE-BOWL'
        );
      } else if (fxKinds.includes('no_ball')) {
        triggerFlicker(
          deliveryKey,
          'no_ball',
          'NO BALL · FREE HIT',
          totalRuns > 1 ? `+${totalRuns} RUNS · FREE HIT` : '+1 EXTRA · FREE HIT'
        );
      }
    },
    [showCelebration, triggerFlicker]
  );

  const triggerBanner = useCallback(
    (evt: MatchEvent) => {
      if (!CELEBRATION_TYPES.has(evt.event_type)) return;
      if (seenEventIdsRef.current.has(evt.id)) return;
      seenEventIdsRef.current.add(evt.id);

      const isBallMajor =
        evt.event_type === 'four' ||
        evt.event_type === 'six' ||
        evt.event_type === 'wicket' ||
        evt.event_type === 'retired_out';

      // If instant delivery FX already started the animation & sound within the last 3.5s,
      // enrich the visible text cleanly without double-playing audio.
      if (isBallMajor && Date.now() - lastDeliveryFxAtRef.current < 3500) {
        setActiveBanner((prev) => {
          if (!prev || prev.eventType !== evt.event_type) return prev;
          return {
            ...prev,
            title: evt.title || prev.title,
            subtitle: evt.subtitle || prev.subtitle,
          };
        });
        return;
      }

      const soundMap: Partial<Record<string, 'four' | 'six' | 'wicket' | 'milestone'>> = {
        four: 'four',
        six: 'six',
        wicket: 'wicket',
        retired_out: 'wicket',
        milestone_50: 'milestone',
        milestone_100: 'milestone',
        match_end: 'milestone',
      };

      showCelebration(
        {
          id: evt.id,
          eventType: evt.event_type,
          heroSymbol: getHeroSymbolForEvent(evt.event_type),
          title: evt.title,
          subtitle: evt.subtitle,
        },
        soundMap[evt.event_type]
      );
    },
    [showCelebration]
  );

  const loadData = useCallback(async () => {
    try {
      const data = await loadLedMatchBundle(matchId);
      setBundle(data);
      setError(null);

      const saved = parseTournamentLedConfig(data.tournament.rules_json);
      setBrandLogoUrl(saved.brandLogoUrl);
      if (!hasBroadcastOverrideRef.current) {
        if (!hasExplicitScreenParam) setScreenType(saved.screenType);
        if (!hasExplicitSizeParam) setScale(saved.scale);
        setSoundEnabled(saved.soundEnabled);
      }

      if (!initializedDeliveriesRef.current) {
        initializedDeliveriesRef.current = true;
        for (const d of data.activeInningsBundle?.deliveries ?? []) {
          seenDeliveryIdsRef.current.add(d.client_delivery_id);
        }
      }

      if (!initializedEventsRef.current) {
        initializedEventsRef.current = true;
        const now = Date.now();
        for (const ev of data.recentEvents) {
          const ageMs = now - new Date(ev.created_at).getTime();
          if (ageMs < 6000 && CELEBRATION_TYPES.has(ev.event_type)) {
            triggerBanner(ev);
          } else {
            seenEventIdsRef.current.add(ev.id);
          }
        }
      } else {
        const newest = data.recentEvents[0];
        if (newest) {
          const ageMs = Date.now() - new Date(newest.created_at).getTime();
          if (ageMs < 10000) {
            triggerBanner(newest);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load LED scoreboard.');
    } finally {
      setLoading(false);
    }
  }, [matchId, hasExplicitScreenParam, hasExplicitSizeParam, triggerBanner]);

  useEffect(() => {
    void loadData();
    const interval = window.setInterval(() => {
      void loadData();
    }, 15000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  // Real-time match & score subscriptions
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;

    const channel = client
      .channel(`led-screen-${matchId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'matches', filter: `id=eq.${matchId}` },
        () => void loadData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_innings', filter: `match_id=eq.${matchId}` },
        () => void loadData()
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'match_deliveries', filter: `match_id=eq.${matchId}` },
        (payload) => {
          const d = payload.new as MatchDelivery | undefined;
          if (d) {
            const fxKinds: string[] = [];
            if (d.is_wicket && d.wicket_type !== 'retired_hurt') {
              fxKinds.push('wicket');
            } else if (d.is_boundary_six) {
              fxKinds.push('six');
            } else if (d.is_boundary_four) {
              fxKinds.push('four');
            }
            if (d.extra_type === 'wide') fxKinds.push('wide');
            if (d.extra_type === 'no_ball') fxKinds.push('no_ball');

            if (fxKinds.length > 0) {
              const playersMap = bundleRef.current?.playersById ?? {};
              const strikerName = playersMap[d.striker_id]?.full_name ?? 'Batter';
              const bowlerName = playersMap[d.bowler_id]?.full_name ?? 'Bowler';
              const dismissedName = d.dismissed_player_id
                ? playersMap[d.dismissed_player_id]?.full_name ?? strikerName
                : strikerName;
              handleDeliveryFx({
                clientDeliveryId: d.client_delivery_id,
                fxKinds,
                totalRuns: d.total_runs,
                strikerName,
                bowlerName,
                dismissedName,
                wicketType: d.wicket_type ?? undefined,
              });
            }
          }
          void loadData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_deliveries', filter: `match_id=eq.${matchId}` },
        () => void loadData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'batting_scorecards', filter: `match_id=eq.${matchId}` },
        () => void loadData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bowling_scorecards', filter: `match_id=eq.${matchId}` },
        () => void loadData()
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'match_events', filter: `match_id=eq.${matchId}` },
        (payload) => {
          const ev = payload.new as MatchEvent;
          if (ev) triggerBanner(ev);
          void loadData();
        }
      )
      .subscribe();

    const fxChannel = client
      .channel(`led-fx-${matchId}`)
      .on('broadcast', { event: 'delivery_fx' }, (msg) => {
        const payload = msg.payload as DeliveryFxBroadcastPayload | undefined;
        if (payload) {
          handleDeliveryFx(payload);
        }
      })
      .subscribe();

    return () => {
      void client.removeChannel(channel);
      void client.removeChannel(fxChannel);
    };
  }, [matchId, loadData, triggerBanner, handleDeliveryFx]);

  // Subscribe to backend LED config changes (P4/TV, Normal/XL, Sound, Brand Logo) and Knockout Wheel broadcast
  const tournamentId = bundle?.tournament.id ?? null;
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;

    const applyLedConfigBroadcast = (payload: Partial<LedDisplayConfig> | undefined) => {
      if (!payload) return;
      hasBroadcastOverrideRef.current = true;
      if (payload.screenType === 'p4' || payload.screenType === 'tv') {
        setScreenType(payload.screenType);
      }
      if (payload.scale === 'normal' || payload.scale === 'xl') {
        setScale(payload.scale);
      }
      if (typeof payload.soundEnabled === 'boolean') {
        setSoundEnabled(payload.soundEnabled);
      }
      if (typeof payload.brandLogoUrl === 'string') {
        setBrandLogoUrl(payload.brandLogoUrl);
      }
    };

    const matchCfgChannel = client
      .channel(`led-config-${matchId}`)
      .on('broadcast', { event: 'led_config' }, (msg) => {
        applyLedConfigBroadcast(msg.payload as Partial<LedDisplayConfig> | undefined);
      })
      .subscribe();

    const tournamentCfgChannel = tournamentId
      ? client
          .channel(`led-config-${tournamentId}`)
          .on('broadcast', { event: 'led_config' }, (msg) => {
            applyLedConfigBroadcast(msg.payload as Partial<LedDisplayConfig> | undefined);
          })
          .subscribe()
      : null;

    const wheelChannel = tournamentId
      ? client
          .channel(`knockout-wheel-${tournamentId}`)
          .on('broadcast', { event: 'wheel_update' }, (msg) => {
            const payload = msg.payload as { draw?: KnockoutWheelDrawState | null } | undefined;
            if (payload && 'draw' in payload) {
              setBroadcastDraw(payload.draw ?? null);
            }
            void loadData();
          })
          .subscribe()
      : null;

    return () => {
      void client.removeChannel(matchCfgChannel);
      if (tournamentCfgChannel) void client.removeChannel(tournamentCfgChannel);
      if (wheelChannel) void client.removeChannel(wheelChannel);
    };
  }, [matchId, tournamentId, loadData]);

  // Silent keyboard 'F' or double-click fullscreen support + Web Audio unlock (zero visible chrome)
  const toggleFullscreen = useCallback(async () => {
    void unlockBroadcastAudio();
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore browser fullscreen rejections
    }
  }, []);

  useEffect(() => {
    const onPointerDown = () => {
      void unlockBroadcastAudio();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      void unlockBroadcastAudio();
      if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (flickerTimerRef.current) window.clearTimeout(flickerTimerRef.current);
    };
  }, [toggleFullscreen]);

  const effectiveLayout: OverlayLayout = useMemo(() => {
    if (!bundle) return 'tv';
    if (bundle.match.status === 'completed' && bundle.match.active_overlay_layout === 'tv') {
      return 'result';
    }
    return bundle.match.active_overlay_layout || 'tv';
  }, [bundle]);

  if (loading || !bundle) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
        <p className="font-broadcast text-3xl font-bold uppercase tracking-wider text-slate-300">
          {error || 'Connecting to Broadcast Scoreboard...'}
        </p>
      </div>
    );
  }

  const {
    match,
    tournament,
    teamA,
    teamB,
    playersById,
    activeInningsBundle,
    inningsBundles,
    standings,
  } = bundle;

  const inn = activeInningsBundle?.innings ?? null;
  const battingTeam = activeInningsBundle?.battingTeam ?? teamA;
  const bowlingTeam = activeInningsBundle?.bowlingTeam ?? teamB;
  const batColor = normalizeTeamColor(battingTeam.primary_color, '#fbbf24');
  const bowlColor = normalizeTeamColor(bowlingTeam.primary_color, '#38bdf8');

  const strikerRow =
    activeInningsBundle?.battingRows.find((b) => b.player_id === inn?.striker_id) ?? null;
  const nonStrikerRow =
    activeInningsBundle?.battingRows.find((b) => b.player_id === inn?.non_striker_id) ?? null;
  const currentBowlerRow =
    activeInningsBundle?.bowlingRows.find((b) => b.player_id === inn?.current_bowler_id) ?? null;

  const allDeliveries = activeInningsBundle?.deliveries ?? [];
  const currentOverNumber = inn ? Math.floor(inn.legal_balls / 6) : 0;
  const showPreviousCompletedOver =
    inn !== null && inn.legal_balls > 0 && inn.legal_balls % 6 === 0;
  const displayedOverIndex = showPreviousCompletedOver
    ? Math.max(0, currentOverNumber - 1)
    : currentOverNumber;

  const currentOverBalls = allDeliveries.filter((d) => d.over_number === displayedOverIndex);
  const prevOverIndex = displayedOverIndex - 1;
  const previousOverBalls =
    prevOverIndex >= 0 ? allDeliveries.filter((d) => d.over_number === prevOverIndex) : [];
  const previousOverRuns = previousOverBalls.reduce((sum, d) => sum + d.total_runs, 0);

  // Partnership & Innings scoring-mix telemetry computed directly from deliveries
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  for (let i = allDeliveries.length - 1; i >= 0; i -= 1) {
    const d = allDeliveries[i];
    if (d.is_wicket && d.wicket_type !== 'retired_hurt') break;
    partnershipRuns += d.total_runs;
    if (d.is_legal_delivery) partnershipBalls += 1;
  }

  let lastWicketDelivery: MatchDelivery | null = null;
  for (let i = allDeliveries.length - 1; i >= 0; i -= 1) {
    if (allDeliveries[i].is_wicket && allDeliveries[i].wicket_type !== 'retired_hurt') {
      lastWicketDelivery = allDeliveries[i];
      break;
    }
  }
  const lastDismissedPlayer = lastWicketDelivery?.dismissed_player_id
    ? playersById[lastWicketDelivery.dismissed_player_id]
    : undefined;
  const lastDismissedRow = lastWicketDelivery?.dismissed_player_id
    ? activeInningsBundle?.battingRows.find(
        (b) => b.player_id === lastWicketDelivery?.dismissed_player_id
      )
    : undefined;

  const foursCount = allDeliveries.filter((d) => d.is_boundary_four).length;
  const sixesCount = allDeliveries.filter((d) => d.is_boundary_six).length;
  const dotsCount = allDeliveries.filter(
    (d) => d.is_legal_delivery && d.total_runs === 0 && !d.is_wicket
  ).length;
  const boundaryRunsTotal = foursCount * 4 + sixesCount * 6;
  const boundaryPct =
    inn && inn.total_runs > 0 ? Math.round((boundaryRunsTotal / inn.total_runs) * 100) : 0;

  const legalBallsCount = allDeliveries.filter((d) => d.is_legal_delivery).length;
  const boundaryLegalCount = allDeliveries.filter(
    (d) => d.is_legal_delivery && (d.is_boundary_four || d.is_boundary_six)
  ).length;
  const runningLegalCount = Math.max(0, legalBallsCount - dotsCount - boundaryLegalCount);
  const dotSharePct =
    legalBallsCount > 0 ? Math.round((dotsCount / legalBallsCount) * 100) : 0;
  const boundaryBallSharePct =
    legalBallsCount > 0 ? Math.round((boundaryLegalCount / legalBallsCount) * 100) : 0;
  const runSharePct = Math.max(0, 100 - dotSharePct - boundaryBallSharePct);

  const bowlerDotsCount = currentBowlerRow
    ? allDeliveries.filter(
        (d) =>
          d.bowler_id === currentBowlerRow.player_id &&
          d.is_legal_delivery &&
          d.total_runs === 0 &&
          !d.is_wicket
      ).length
    : 0;

  const oversDisplay = inn ? `${Math.floor(inn.legal_balls / 6)}.${inn.legal_balls % 6}` : '0.0';
  const crrNum = inn && inn.legal_balls > 0 ? (inn.total_runs / inn.legal_balls) * 6 : 0;
  const crr = crrNum.toFixed(2);

  const totalBallsQuota =
    inn && inn.innings_number >= 3 ? 6 : match.overs_per_innings * 6;
  const displayMaxOvers = inn && inn.innings_number >= 3 ? 1 : match.overs_per_innings;
  const ballsRemaining = inn ? Math.max(0, totalBallsQuota - inn.legal_balls) : totalBallsQuota;
  const runsNeeded = inn?.target_runs ? Math.max(0, inn.target_runs - inn.total_runs) : null;
  const rrr =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded / ballsRemaining) * 6).toFixed(2)
      : null;
  const projectedScore = inn && inn.legal_balls > 0 ? Math.round(crrNum * displayMaxOvers) : 0;
  const chaseProgressPct =
    inn?.target_runs && inn.target_runs > 0
      ? Math.min(100, Math.round((inn.total_runs / inn.target_runs) * 100))
      : 0;

  const inn1Bundle = inningsBundles.find((b) => b.innings.innings_number === 1);
  const inn2Bundle = inningsBundles.find((b) => b.innings.innings_number === 2);
  const isKnockout = isKnockoutTournament(tournament);
  const parsedKo = parseKnockoutRules(tournament.rules_json);
  const activeDraw =
    broadcastDraw !== undefined ? broadcastDraw : parsedKo.activeWheelDraw;
  const tournamentTeamsById: Record<string, Team> = {};
  for (const t of bundle.tournamentTeams) {
    tournamentTeamsById[t.id] = t;
  }

  const isP4 = screenType === 'p4';
  const xlMode = scale === 'xl';

  // Fullscreen 4-second kinetic TV broadcast celebration stinger
  const bannerStyle = (eventType: string) => {
    switch (eventType) {
      case 'six':
        return {
          gradient: 'radial-gradient(circle at 50% 45%, #fde047 0%, #f59e0b 45%, #78350f 100%)',
          textClass: 'text-black',
          logoTone: 'dark' as const,
          tagBg: 'bg-black text-amber-400',
          digitClass: 'text-black drop-shadow-[0_12px_32px_rgba(255,255,255,0.45)]',
          ringColor: 'rgba(0,0,0,0.28)',
          lineColor: 'rgba(255,255,255,0.28)',
          label: 'MAXIMUM',
        };
      case 'four':
        return {
          gradient: 'radial-gradient(circle at 50% 45%, #7dd3fc 0%, #0284c7 48%, #082f49 100%)',
          textClass: 'text-white',
          logoTone: 'light' as const,
          tagBg: 'bg-black text-sky-300',
          digitClass: 'text-white drop-shadow-[0_12px_36px_rgba(2,132,199,0.85)]',
          ringColor: 'rgba(255,255,255,0.28)',
          lineColor: 'rgba(255,255,255,0.22)',
          label: 'BOUNDARY',
        };
      case 'wicket':
      case 'retired_out':
        return {
          gradient: 'radial-gradient(circle at 50% 45%, #ef4444 0%, #b91c1c 48%, #450a0a 100%)',
          textClass: 'text-white',
          logoTone: 'light' as const,
          tagBg: 'bg-black text-red-400',
          digitClass: 'text-white drop-shadow-[0_12px_36px_rgba(0,0,0,0.65)]',
          ringColor: 'rgba(255,255,255,0.3)',
          lineColor: 'rgba(255,255,255,0.2)',
          label: 'WICKET!',
        };
      case 'milestone_50':
      case 'milestone_100':
      case 'match_end':
        return {
          gradient: 'radial-gradient(circle at 50% 45%, #fde047 0%, #d97706 52%, #451a03 100%)',
          textClass: 'text-black',
          logoTone: 'dark' as const,
          tagBg: 'bg-black text-amber-300',
          digitClass: 'text-black drop-shadow-[0_10px_28px_rgba(255,255,255,0.35)]',
          ringColor: 'rgba(0,0,0,0.25)',
          lineColor: 'rgba(255,255,255,0.22)',
          label: eventType === 'match_end' ? 'MATCH RESULT' : 'MILESTONE',
        };
      default:
        return {
          gradient: 'radial-gradient(circle at 50% 45%, #1e293b 0%, #090d16 70%)',
          textClass: 'text-white',
          logoTone: 'light' as const,
          tagBg: 'bg-amber-400 text-black',
          digitClass: 'text-white',
          ringColor: 'rgba(251,191,36,0.25)',
          lineColor: 'rgba(56,189,248,0.18)',
          label: 'UPDATE',
        };
    }
  };

  const legalInDisplayedOver = currentOverBalls.filter((d) => d.is_legal_delivery).length;
  const remainingLegalInOver = Math.max(0, 6 - legalInDisplayedOver);
  const overSlotsCount = Math.max(6, currentOverBalls.length + remainingLegalInOver);

  const stageLabel =
    match.stage === 'league' && isKnockout
      ? 'Round 1'
      : match.stage.replace('_', ' ').toUpperCase();

  const surfacePanel = isP4
    ? 'border-2 border-slate-800 bg-gradient-to-b from-[#0b1220] to-[#050811]'
    : 'border border-slate-700/70 bg-gradient-to-br from-[#101a2f] via-[#0b1323] to-[#070c16] shadow-[0_14px_38px_rgba(0,0,0,0.5)]';

  return (
    <div
      ref={containerRef}
      onDoubleClick={() => void toggleFullscreen()}
      className={`relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden px-3 py-3 text-white sm:px-6 sm:py-4 lg:h-screen lg:overflow-hidden ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
    >
      {/* Team-Reactive Ambient Broadcast Glow (Soft stadium backlight on TV; restrained on P4) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${isP4 ? 'opacity-20' : 'opacity-45'}`}
        style={{
          background: `radial-gradient(circle at 14% 16%, ${batColor}33, transparent 44%), radial-gradient(circle at 86% 82%, ${bowlColor}28, transparent 46%)`,
        }}
      />

      {/* 2-Second Screen Flicker Overlay: White for Wide, Red for No-Ball */}
      {activeFlicker && (
        <div
          key={activeFlicker.id}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center overflow-hidden"
        >
          <div
            aria-hidden="true"
            className={`animate-screen-flicker absolute inset-0 ${
              activeFlicker.kind === 'wide' ? 'bg-white' : 'bg-red-600'
            }`}
          />
          <div
            className={`relative z-10 flex flex-col items-center gap-3 rounded-2xl border-4 px-10 py-6 text-center shadow-[0_20px_60px_rgba(0,0,0,0.65)] ${
              activeFlicker.kind === 'wide'
                ? 'border-slate-950 bg-white/95 text-slate-950'
                : 'border-white bg-red-700/95 text-white'
            }`}
          >
            <ShopStewardLogo
              customLogoUrl={brandLogoUrl}
              size="sm"
              tone={activeFlicker.kind === 'wide' ? 'dark' : 'light'}
            />
            <p
              className="font-broadcast font-black uppercase leading-none tracking-wider"
              style={{ fontSize: 'clamp(3rem, 9vw, 7rem)' }}
            >
              {activeFlicker.label}
            </p>
            <p className="font-broadcast text-lg font-extrabold uppercase tracking-[0.22em] sm:text-2xl">
              {activeFlicker.subLabel}
            </p>
          </div>
        </div>
      )}

      {/* 4-Second Big Shop Steward Logo + Giant 4 / 6 / W / Milestone Broadcast Celebration */}
      {activeBanner && (() => {
        const theme = bannerStyle(activeBanner.eventType);
        const hero = activeBanner.heroSymbol;
        return (
          <div
            key={activeBanner.id}
            className={`animate-led-takeover pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center overflow-hidden px-6 text-center ${theme.textClass}`}
            style={{ background: theme.gradient }}
          >
            {/* Expanding Shockwave Rings */}
            <div
              aria-hidden="true"
              className="animate-stinger-ring pointer-events-none absolute h-[46vw] w-[46vw] rounded-full border-4"
              style={{ borderColor: theme.ringColor }}
            />
            <div
              aria-hidden="true"
              className="animate-stinger-ring pointer-events-none absolute h-[30vw] w-[30vw] rounded-full border-4"
              style={{ borderColor: theme.ringColor, animationDelay: '0.45s' }}
            />

            {/* Animated Speed-Lines SVG Graphic */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1200 600"
              preserveAspectRatio="none"
              className="animate-stinger-lines pointer-events-none absolute inset-0 h-full w-full"
            >
              <line x1="-100" y1="110" x2="1300" y2="110" stroke={theme.lineColor} strokeWidth="6" />
              <line x1="-100" y1="185" x2="1300" y2="185" stroke={theme.lineColor} strokeWidth="2" />
              <line x1="-100" y1="415" x2="1300" y2="415" stroke={theme.lineColor} strokeWidth="2" />
              <line x1="-100" y1="490" x2="1300" y2="490" stroke={theme.lineColor} strokeWidth="6" />
            </svg>

            {/* Big Shop Steward Brand Logo */}
            <div className="animate-logo-hero relative z-10 mb-3">
              <ShopStewardLogo
                customLogoUrl={brandLogoUrl}
                size={hero ? 'hero' : 'md'}
                tone={theme.logoTone}
              />
            </div>

            <div
              className={`hud-cut-both relative z-10 mb-2 px-8 py-1.5 font-broadcast text-lg font-extrabold uppercase tracking-[0.25em] sm:text-2xl ${theme.tagBg}`}
            >
              {tournament.short_name || tournament.name} · {theme.label}
            </div>

            {hero ? (
              <div className="animate-giant-digit relative z-10 flex items-center justify-center gap-5">
                {activeBanner.eventType === 'wicket' && (
                  <svg
                    viewBox="0 0 80 80"
                    className="hidden h-24 w-24 sm:block sm:h-32 sm:w-32"
                    aria-hidden="true"
                  >
                    <rect x="20" y="20" width="6" height="48" rx="2" fill="#ffffff" transform="rotate(-14 23 68)" />
                    <rect x="37" y="18" width="6" height="50" rx="2" fill="#fde047" />
                    <rect x="54" y="22" width="6" height="46" rx="2" fill="#ffffff" transform="rotate(18 57 68)" />
                    <rect x="16" y="8" width="16" height="4" rx="2" fill="#fde047" transform="rotate(-28 24 10)" />
                    <rect x="46" y="10" width="16" height="4" rx="2" fill="#fde047" transform="rotate(24 54 12)" />
                  </svg>
                )}
                {activeBanner.eventType === 'six' && (
                  <svg
                    viewBox="0 0 90 90"
                    className="hidden h-24 w-24 sm:block sm:h-32 sm:w-32"
                    aria-hidden="true"
                  >
                    <path
                      d="M10 72 Q45 8 80 28"
                      fill="none"
                      stroke="#0f172a"
                      strokeWidth="6"
                      strokeDasharray="8 6"
                      strokeLinecap="round"
                    />
                    <circle cx="80" cy="28" r="10" fill="#dc2626" stroke="#0f172a" strokeWidth="3" />
                  </svg>
                )}
                <span
                  className={`font-broadcast font-black uppercase leading-[0.86] tracking-tight ${theme.digitClass}`}
                  style={{ fontSize: 'clamp(6.5rem, 23vw, 17rem)' }}
                >
                  {hero}
                </span>
              </div>
            ) : null}

            <h1
              className="relative z-10 font-broadcast font-extrabold uppercase leading-none tracking-tight drop-shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
              style={{
                fontSize: hero
                  ? 'clamp(2.5rem, 6.5vw, 5.2rem)'
                  : 'clamp(4rem, 13vw, 10rem)',
              }}
            >
              {activeBanner.title}
            </h1>
            {activeBanner.subtitle && (
              <p
                className="relative z-10 mt-2 max-w-5xl font-broadcast font-bold uppercase tracking-wide leading-tight opacity-95"
                style={{ fontSize: 'clamp(1.4rem, 3.6vw, 3rem)' }}
              >
                {activeBanner.subtitle}
              </p>
            )}
          </div>
        );
      })()}

      {/* TOP BROADCAST RIBBON (100% Pure Graphics — Zero Backend Settings) */}
      <header
        className="relative z-10 flex items-center justify-between gap-4 rounded-lg border border-slate-800/80 px-3.5 py-2"
        style={{
          background: `linear-gradient(90deg, ${batColor}22 0%, rgba(11,18,32,0.92) 45%, ${bowlColor}1a 100%)`,
        }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`hud-cut-right shrink-0 px-4 py-1 font-broadcast text-sm font-extrabold uppercase tracking-widest sm:text-lg ${
              match.status === 'completed'
                ? 'bg-gradient-to-r from-slate-100 to-slate-300 text-slate-950'
                : match.status === 'innings_break'
                  ? 'bg-gradient-to-r from-sky-300 to-sky-500 text-slate-950'
                  : 'bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950'
            }`}
          >
            {match.status === 'completed'
              ? 'FINAL'
              : match.status === 'innings_break'
                ? 'INNINGS BREAK'
                : 'LIVE MATCH'}
          </div>
          <p className="truncate font-broadcast text-xl font-extrabold uppercase tracking-wider text-white sm:text-3xl">
            {tournament.name}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-right font-broadcast text-sm font-bold uppercase tracking-wider text-slate-300 sm:text-xl">
          <span className="text-amber-300">
            Match {match.match_number} · {stageLabel}
          </span>
          <span className="text-slate-600">|</span>
          <span>
            {match.match_format} ({match.overs_per_innings} Ov)
          </span>
        </div>
      </header>

      {/* MAIN BROADCAST STAGE */}
      {activeDraw && activeDraw.status !== 'completed' ? (
        <main className="relative z-10 my-auto flex-1 py-2">
          <KnockoutLotteryWheel
            tournamentId={tournament.id}
            tournamentName={tournament.name}
            draw={activeDraw}
            teamsById={tournamentTeamsById}
            ledMode
            isP4={isP4}
          />
        </main>
      ) : effectiveLayout === 'compact' && isKnockout ? (
        <main className="relative z-10 my-auto flex flex-1 flex-col justify-center gap-4 overflow-y-auto py-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h2 className="flex items-center gap-2.5 font-broadcast text-3xl font-extrabold uppercase tracking-wide text-amber-400 sm:text-4xl">
              <Trophy className="h-7 w-7" />
              Knockout Bracket
            </h2>
            <span className="font-broadcast text-xl font-bold uppercase tracking-wider text-slate-300">
              {tournament.season}
            </span>
          </div>
          <KnockoutBracketView
            tournament={tournament}
            enrolledTeams={bundle.tournamentTeams}
            matches={bundle.tournamentMatches}
            ledMode
            isP4={isP4}
          />
        </main>
      ) : effectiveLayout === 'compact' ? (
        <main className="relative z-10 my-auto flex flex-1 flex-col justify-center gap-4 py-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h2 className="flex items-center gap-2.5 font-broadcast text-3xl font-extrabold uppercase tracking-wide text-amber-400 sm:text-4xl">
              <Trophy className="h-7 w-7" />
              Tournament Standings
            </h2>
            <span className="font-broadcast text-xl font-bold uppercase tracking-wider text-slate-300">
              {tournament.season}
            </span>
          </div>

          <div className={`overflow-hidden rounded-xl ${surfacePanel}`}>
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950 font-broadcast text-lg font-extrabold uppercase tracking-wider text-slate-300 sm:text-xl">
                  <th className="px-5 py-3">#</th>
                  <th className="px-4 py-3">Team</th>
                  <th className="px-3 py-3 text-right">M</th>
                  <th className="px-3 py-3 text-right">W</th>
                  <th className="px-3 py-3 text-right">L</th>
                  <th className="px-3 py-3 text-right">T</th>
                  <th className="px-5 py-3 text-right text-amber-400">Pts</th>
                  <th className="px-5 py-3 text-right">NRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {standings.slice(0, 8).map((row, idx) => (
                  <tr
                    key={row.id}
                    className={`font-mono-num text-lg font-bold sm:text-2xl ${
                      idx < 2 ? 'bg-gradient-to-r from-amber-500/15 to-transparent text-white' : 'text-slate-100'
                    }`}
                  >
                    <td className="px-5 py-3 text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-3 font-broadcast tracking-wide">
                      <div className="flex items-center gap-3">
                        <TeamCrest
                          name={row.team.name}
                          shortCode={row.team.short_code}
                          logoUrl={row.team.logo_url}
                          primaryColor={row.team.primary_color}
                          size="sm"
                        />
                        <span className="truncate font-extrabold uppercase">{row.team.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">{row.matches_played}</td>
                    <td className="px-3 py-3 text-right text-sky-300">{row.won}</td>
                    <td className="px-3 py-3 text-right text-red-300">{row.lost}</td>
                    <td className="px-3 py-3 text-right">{row.tied}</td>
                    <td className="px-5 py-3 text-right font-black text-amber-400">{row.points}</td>
                    <td
                      className={`px-5 py-3 text-right ${
                        Number(row.net_run_rate) >= 0 ? 'text-sky-300' : 'text-orange-300'
                      }`}
                    >
                      {Number(row.net_run_rate) >= 0 ? '+' : ''}
                      {Number(row.net_run_rate).toFixed(3)}
                    </td>
                  </tr>
                ))}
                {standings.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center font-broadcast text-2xl text-slate-400">
                      Standings update automatically after the first completed match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </main>
      ) : effectiveLayout === 'full' && activeInningsBundle ? (
        <main className="relative z-10 grid flex-1 grid-cols-1 gap-4 py-3 lg:grid-cols-2">
          {/* Batting Card */}
          <section className={`flex flex-col justify-between rounded-xl p-4 sm:p-5 ${surfacePanel}`}>
            <div>
              <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-3">
                  <TeamCrest
                    name={battingTeam.name}
                    shortCode={battingTeam.short_code}
                    logoUrl={battingTeam.logo_url}
                    primaryColor={battingTeam.primary_color}
                    size="sm"
                  />
                  <h2 className="font-broadcast text-2xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
                    {battingTeam.name} Batting
                  </h2>
                </div>
                <span className="font-broadcast text-3xl font-extrabold text-amber-400">
                  {inn?.total_runs ?? 0}/{inn?.wickets ?? 0}{' '}
                  <span className="text-xl text-slate-300">({oversDisplay})</span>
                </span>
              </div>

              <div className="space-y-1.5">
                {activeInningsBundle.battingRows.slice(0, 8).map((b) => {
                  const p = playersById[b.player_id];
                  return (
                    <div
                      key={b.id}
                      className={`flex items-center justify-between gap-2 rounded-lg px-3.5 py-2 ${
                        b.is_on_strike
                          ? 'border border-amber-400/70 bg-gradient-to-r from-amber-400/15 to-transparent'
                          : 'bg-slate-900/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-broadcast text-xl font-bold tracking-wide text-white sm:text-2xl">
                          {p?.full_name ?? 'Batter'}
                          {b.is_on_strike && <span className="ml-1.5 text-amber-400">▸</span>}
                        </p>
                        <p className="truncate text-xs font-medium text-slate-400">
                          {b.dismissal_text}
                        </p>
                      </div>
                      <div className="font-mono-num flex shrink-0 items-baseline gap-4 text-right">
                        <span className="text-xl font-extrabold text-white sm:text-2xl">
                          {b.runs}
                          <span className="ml-1 text-sm font-semibold text-slate-400">
                            ({b.balls_faced})
                          </span>
                        </span>
                        <span className="hidden text-xs font-bold text-sky-300 sm:inline">
                          4s:{b.fours} · 6s:{b.sixes}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {inn && (
              <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2.5 font-mono-num text-sm font-bold text-slate-300">
                <span>
                  Extras: {inn.extras_total} (Wd {inn.extras_wides}, Nb {inn.extras_no_balls}, B{' '}
                  {inn.extras_byes}, LB {inn.extras_leg_byes})
                </span>
                <span className="text-amber-300">CRR {crr}</span>
              </div>
            )}
          </section>

          {/* Bowling Card */}
          <section className={`flex flex-col justify-between rounded-xl p-4 sm:p-5 ${surfacePanel}`}>
            <div>
              <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-3">
                  <TeamCrest
                    name={bowlingTeam.name}
                    shortCode={bowlingTeam.short_code}
                    logoUrl={bowlingTeam.logo_url}
                    primaryColor={bowlingTeam.primary_color}
                    size="sm"
                  />
                  <h2 className="font-broadcast text-2xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
                    {bowlingTeam.name} Bowling
                  </h2>
                </div>
                {inn1Bundle && inn?.innings_number === 2 && (
                  <span className="font-broadcast text-2xl font-extrabold uppercase text-sky-300">
                    Target {inn.target_runs}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-12 px-3 font-broadcast text-sm font-bold uppercase tracking-wider text-slate-400">
                  <span className="col-span-5">Bowler</span>
                  <span className="col-span-2 text-right">O</span>
                  <span className="col-span-1 text-right">M</span>
                  <span className="col-span-2 text-right">W-R</span>
                  <span className="col-span-2 text-right">Econ</span>
                </div>
                {activeInningsBundle.bowlingRows.slice(0, 7).map((bw) => {
                  const p = playersById[bw.player_id];
                  return (
                    <div
                      key={bw.id}
                      className={`grid grid-cols-12 items-center rounded-lg px-3.5 py-2.5 font-mono-num ${
                        bw.is_current_bowler
                          ? 'border border-sky-400/70 bg-gradient-to-r from-sky-400/15 to-transparent'
                          : 'bg-slate-900/60'
                      }`}
                    >
                      <span className="col-span-5 truncate font-broadcast text-xl font-bold tracking-wide text-white">
                        {p?.full_name ?? 'Bowler'}
                      </span>
                      <span className="col-span-2 text-right text-base font-bold text-slate-200">
                        {bw.overs_display}
                      </span>
                      <span className="col-span-1 text-right text-base font-bold text-slate-300">
                        {bw.maidens}
                      </span>
                      <span className="col-span-2 text-right text-xl font-black text-amber-400">
                        {bw.wickets}-{bw.runs_conceded}
                      </span>
                      <span className="col-span-2 text-right text-sm font-bold text-sky-300">
                        {Number(bw.economy).toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {inn1Bundle && inn?.innings_number === 2 && (
              <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono-num text-sm font-bold text-slate-200">
                1st Innings: {inn1Bundle.battingTeam.short_code} {inn1Bundle.innings.total_runs}/
                {inn1Bundle.innings.wickets} ({Math.floor(inn1Bundle.innings.legal_balls / 6)}.
                {inn1Bundle.innings.legal_balls % 6})
              </div>
            )}
          </section>
        </main>
      ) : effectiveLayout === 'result' && (match.status === 'completed' || inn2Bundle) ? (
        <main className="relative z-10 my-auto flex flex-1 flex-col items-center justify-center gap-6 py-4 text-center">
          <div className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-10 py-1.5 font-broadcast text-lg font-extrabold uppercase tracking-[0.22em] text-black sm:text-2xl">
            Official Match Result
          </div>
          <h1
            className="font-broadcast max-w-5xl font-extrabold uppercase leading-none tracking-tight text-white"
            style={{ fontSize: 'clamp(2.5rem, 6vw, 5.25rem)' }}
          >
            {match.result_summary || 'Match Completed'}
          </h1>

          <div className="grid w-full max-w-5xl gap-4 sm:grid-cols-2">
            {inningsBundles.map(
              (b) =>
                b && (
                  <div
                    key={b.innings.id}
                    className={`flex items-center justify-between rounded-xl border p-5 ${
                      match.winner_team_id === b.battingTeam.id
                        ? 'border-amber-400 bg-gradient-to-br from-amber-400/20 to-[#0b1220]'
                        : 'border-slate-800 bg-[#0b1220]'
                    }`}
                  >
                    <div className="flex items-center gap-4 text-left">
                      <TeamCrest
                        name={b.battingTeam.name}
                        shortCode={b.battingTeam.short_code}
                        logoUrl={b.battingTeam.logo_url}
                        primaryColor={b.battingTeam.primary_color}
                        size="lg"
                      />
                      <div>
                        <p className="font-broadcast text-2xl font-extrabold uppercase text-white sm:text-3xl">
                          {b.battingTeam.name}
                        </p>
                        <p className="font-broadcast text-sm font-bold uppercase tracking-wider text-slate-400">
                          {b.innings.innings_number === 3
                            ? 'Super Over · 1st Inns'
                            : b.innings.innings_number === 4
                              ? 'Super Over · Chase'
                              : `Innings ${b.innings.innings_number}`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right font-broadcast">
                      <p className="text-5xl font-extrabold text-amber-400 sm:text-6xl">
                        {b.innings.total_runs}/{b.innings.wickets}
                      </p>
                      <p className="font-mono-num text-base font-bold text-slate-300">
                        {Math.floor(b.innings.legal_balls / 6)}.{b.innings.legal_balls % 6} Overs
                      </p>
                    </div>
                  </div>
                )
            )}
          </div>

          {match.player_of_match_id && playersById[match.player_of_match_id] && (
            <div className="hud-cut-both inline-flex items-center gap-4 bg-gradient-to-r from-amber-300 to-amber-500 px-8 py-3 text-black shadow-[0_0_28px_rgba(251,191,36,0.35)]">
              <Award className="h-8 w-8" />
              <div className="text-left">
                <p className="font-broadcast text-xs font-extrabold uppercase tracking-[0.2em]">
                  Player of the Match
                </p>
                <p className="font-broadcast text-3xl font-extrabold uppercase leading-none">
                  {playersById[match.player_of_match_id].full_name}
                </p>
              </div>
            </div>
          )}
        </main>
      ) : !inn ? (
        <main className="relative z-10 my-auto flex flex-1 flex-col items-center justify-center gap-8 text-center">
          <div className="flex flex-wrap items-center justify-center gap-8 sm:gap-16">
            <div className="flex flex-col items-center gap-3">
              <TeamCrest
                name={teamA.name}
                shortCode={teamA.short_code}
                logoUrl={teamA.logo_url}
                primaryColor={teamA.primary_color}
                size="lg"
              />
              <h2 className="font-broadcast text-4xl font-extrabold uppercase text-white sm:text-6xl">
                {teamA.name}
              </h2>
            </div>
            <div className="hud-cut-both bg-gradient-to-r from-amber-300 to-amber-500 px-6 py-2 font-broadcast text-4xl font-extrabold text-black sm:text-5xl">
              VS
            </div>
            <div className="flex flex-col items-center gap-3">
              <TeamCrest
                name={teamB.name}
                shortCode={teamB.short_code}
                logoUrl={teamB.logo_url}
                primaryColor={teamB.primary_color}
                size="lg"
              />
              <h2 className="font-broadcast text-4xl font-extrabold uppercase text-white sm:text-6xl">
                {teamB.name}
              </h2>
            </div>
          </div>
          <p className="font-broadcast text-2xl font-bold uppercase tracking-widest text-slate-300">
            {match.venue || 'Starting Soon'}
          </p>
        </main>
      ) : (
        /* ================================================================
           IPL / TV LIVE BROADCAST SPORTS HUD (CODED MOTION + GRADIENTS)
           ================================================================ */
        <main className="relative z-10 flex flex-1 flex-col justify-between gap-3 py-2.5 sm:gap-4">
          {/* 1. HERO TEAM & CHAMPIONSHIP SCORE BANNER WITH ANIMATED LIGHT SWEEP */}
          <section
            className={`relative overflow-hidden rounded-xl px-5 py-3.5 sm:px-8 sm:py-5 ${surfacePanel}`}
            style={{
              background: isP4
                ? `linear-gradient(125deg, ${batColor}20 0%, #060b14 48%, ${bowlColor}18 100%)`
                : `linear-gradient(125deg, ${batColor}28 0%, #0b1426 48%, ${bowlColor}22 100%)`,
            }}
          >
            {/* Dynamic Top Team Gradient Bar */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1.5"
              style={{
                background: `linear-gradient(90deg, ${batColor}, #fbbf24 55%, ${bowlColor})`,
              }}
            />

            {/* Animated Stadium Light Sweep */}
            <div
              aria-hidden="true"
              className="animate-hud-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent"
            />

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
              {/* Left: Crest + Team Name + Innings Tag */}
              <div className="flex min-w-0 items-center gap-4 sm:gap-6">
                <div
                  className="shrink-0 rounded-xl p-1.5 shadow-[0_0_24px_rgba(0,0,0,0.6)]"
                  style={{
                    background: `linear-gradient(135deg, ${batColor}88, ${batColor}18)`,
                  }}
                >
                  <TeamCrest
                    name={battingTeam.name}
                    shortCode={battingTeam.short_code}
                    logoUrl={battingTeam.logo_url}
                    primaryColor={battingTeam.primary_color}
                    size="lg"
                  />
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="hud-cut-right px-3.5 py-0.5 font-broadcast text-xs font-extrabold uppercase tracking-widest text-black sm:text-base"
                      style={{
                        background: `linear-gradient(90deg, ${batColor}, #fbbf24)`,
                      }}
                    >
                      {inn.innings_number === 1
                        ? '1ST INNINGS'
                        : inn.innings_number === 2
                          ? '2ND INNINGS'
                          : inn.innings_number === 3
                            ? 'SUPER OVER · 1ST'
                            : 'SUPER OVER · CHASE'}
                    </span>
                    <span className="font-broadcast text-sm font-bold uppercase tracking-wider text-slate-300 sm:text-lg">
                      VS {bowlingTeam.name}
                    </span>
                  </div>

                  <h1
                    className="mt-1 truncate font-broadcast font-extrabold uppercase leading-none tracking-tight text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
                    style={{
                      fontSize: isP4
                        ? xlMode
                          ? 'clamp(2.8rem, 5.8vw, 5.2rem)'
                          : 'clamp(2.35rem, 4.6vw, 4.1rem)'
                        : xlMode
                          ? 'clamp(2.4rem, 4.4vw, 4rem)'
                          : 'clamp(2rem, 3.6vw, 3.3rem)',
                    }}
                  >
                    {battingTeam.name}
                  </h1>

                  {inn1Bundle && inn.innings_number === 2 && (
                    <p className="mt-1 font-mono-num text-sm font-bold text-slate-300 sm:text-base">
                      {inn1Bundle.battingTeam.short_code} 1st Inns:{' '}
                      <span className="text-white">
                        {inn1Bundle.innings.total_runs}/{inn1Bundle.innings.wickets}
                      </span>{' '}
                      ({Math.floor(inn1Bundle.innings.legal_balls / 6)}.
                      {inn1Bundle.innings.legal_balls % 6} Ov)
                    </p>
                  )}
                </div>
              </div>

              {/* Right: Giant Score Capsule + Overs / CRR Telemetry */}
              <div className="flex items-center gap-6 sm:gap-8">
                <div className="hidden flex-col items-end gap-1 border-r border-slate-700/80 pr-6 text-right sm:flex">
                  <div>
                    <span className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                      Overs
                    </span>
                    <p className="font-mono-num text-2xl font-extrabold text-white sm:text-3xl">
                      {oversDisplay}
                      <span className="text-lg text-slate-400"> / {displayMaxOvers}</span>
                    </p>
                  </div>
                  <div>
                    <span className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                      Run Rate
                    </span>
                    <p className="font-mono-num text-xl font-extrabold text-sky-300 sm:text-2xl">
                      {crr}
                    </p>
                  </div>
                </div>

                <div
                  key={`${inn.total_runs}-${inn.wickets}`}
                  className="animate-score-bump text-right"
                >
                  <p
                    className="font-broadcast font-extrabold leading-none tracking-tight text-white drop-shadow-[0_6px_18px_rgba(251,191,36,0.2)]"
                    style={{
                      fontSize: isP4
                        ? xlMode
                          ? 'clamp(5.2rem, 12vw, 10.5rem)'
                          : 'clamp(4.4rem, 10vw, 8.6rem)'
                        : xlMode
                          ? 'clamp(4.2rem, 8.8vw, 7.6rem)'
                          : 'clamp(3.6rem, 7.4vw, 6.4rem)',
                    }}
                  >
                    {inn.total_runs}
                    <span className="bg-gradient-to-b from-amber-300 to-amber-500 bg-clip-text text-transparent">
                      /{inn.wickets}
                    </span>
                  </p>
                  <p className="font-mono-num text-sm font-bold text-slate-300 sm:hidden">
                    {oversDisplay}/{displayMaxOvers} Ov · CRR {crr}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 2. MATCH SITUATION / CHASE EQUATION STRIP */}
          {inn.target_runs !== null ? (
            <section
              className={`relative overflow-hidden rounded-xl px-5 py-3 ${surfacePanel}`}
              style={{
                background: 'linear-gradient(90deg, rgba(14,165,233,0.16), rgba(11,18,32,0.92) 60%, rgba(251,191,36,0.14))',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="hud-cut-right bg-gradient-to-r from-sky-300 to-sky-500 px-3.5 py-0.5 font-broadcast text-sm font-extrabold uppercase tracking-wider text-black sm:text-lg">
                    TARGET {inn.target_runs}
                  </span>
                  <p className="font-broadcast text-xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
                    {battingTeam.short_code} NEED{' '}
                    <span className="text-amber-400">{runsNeeded}</span> RUNS IN{' '}
                    <span className="text-amber-400">{ballsRemaining}</span> BALLS
                  </p>
                </div>
                {rrr && (
                  <p className="font-mono-num text-lg font-extrabold text-sky-300 sm:text-2xl">
                    RRR {rrr}
                  </p>
                )}
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-950 p-0.5">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${chaseProgressPct}%`,
                    background: 'linear-gradient(90deg, #38bdf8, #fbbf24)',
                  }}
                />
              </div>
            </section>
          ) : (
            <section
              className={`grid grid-cols-2 divide-x divide-slate-800/90 rounded-xl py-2.5 sm:grid-cols-4 sm:py-3 ${surfacePanel}`}
            >
              <div className="px-4 sm:px-6">
                <p className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                  Partnership
                </p>
                <p className="font-mono-num text-lg font-extrabold text-white sm:text-2xl">
                  {partnershipRuns}{' '}
                  <span className="text-sm font-semibold text-slate-400">
                    ({partnershipBalls})
                  </span>
                </p>
              </div>
              <div className="px-4 sm:px-6">
                <p className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                  Projected ({displayMaxOvers} Ov)
                </p>
                <p className="font-mono-num text-lg font-extrabold text-amber-400 sm:text-2xl">
                  {projectedScore}
                </p>
              </div>
              <div className="border-t border-slate-800 px-4 pt-2 sm:border-t-0 sm:px-6 sm:pt-0">
                <p className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                  Boundaries
                </p>
                <p className="font-mono-num text-lg font-extrabold text-sky-300 sm:text-2xl">
                  {foursCount}×4 <span className="text-slate-600">·</span>{' '}
                  <span className="text-amber-300">{sixesCount}×6</span>
                </p>
              </div>
              <div className="border-t border-slate-800 px-4 pt-2 sm:border-t-0 sm:px-6 sm:pt-0">
                <p className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                  {lastDismissedPlayer ? 'Last Wicket' : 'Extras'}
                </p>
                <p className="truncate font-broadcast text-lg font-bold uppercase text-slate-200 sm:text-2xl">
                  {lastDismissedPlayer
                    ? `${lastDismissedPlayer.full_name} ${lastDismissedRow?.runs ?? 0}(${lastDismissedRow?.balls_faced ?? 0})`
                    : `${inn.extras_total} Runs`}
                </p>
              </div>
            </section>
          )}

          {/* 3. LOWER SPLIT STADIUM TELEMETRY (Zero Dead Space — Graphics + Charts) */}
          <section className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT 6 COLS: BATTING COMMAND DECK + SCORING MIX BAR */}
            <div
              className={`flex flex-col justify-between rounded-xl p-4 sm:p-5 lg:col-span-6 ${surfacePanel}`}
            >
              <div className="space-y-3">
                <div className="grid grid-cols-12 items-center border-b border-slate-800 pb-2 font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
                  <span className="col-span-6">At The Crease</span>
                  <span className="col-span-2 text-right">R (B)</span>
                  <span className="col-span-1 text-right">4s</span>
                  <span className="col-span-1 text-right">6s</span>
                  <span className="col-span-2 text-right">SR</span>
                </div>

                {[strikerRow, nonStrikerRow].map((b, idx) =>
                  b ? (
                    <div
                      key={b.player_id}
                      className={`grid grid-cols-12 items-center rounded-lg px-3.5 py-3 sm:py-4 ${
                        idx === 0
                          ? 'border border-amber-400/80 bg-gradient-to-r from-amber-400/20 via-amber-400/8 to-transparent shadow-[0_0_24px_rgba(251,191,36,0.12)]'
                          : 'border border-slate-800/80 bg-gradient-to-r from-slate-900/80 to-slate-950/60'
                      }`}
                    >
                      <div className="col-span-6 flex min-w-0 items-center gap-2 pr-2">
                        {idx === 0 ? (
                          <span className="font-broadcast text-xl font-black text-amber-400 sm:text-2xl">
                            ▸
                          </span>
                        ) : (
                          <span className="w-3 shrink-0" />
                        )}
                        <p
                          className="truncate font-broadcast font-extrabold uppercase tracking-wide text-white"
                          style={{
                            fontSize: isP4
                              ? xlMode
                                ? 'clamp(1.6rem, 3vw, 2.7rem)'
                                : 'clamp(1.35rem, 2.4vw, 2.2rem)'
                              : xlMode
                                ? 'clamp(1.4rem, 2.4vw, 2.15rem)'
                                : 'clamp(1.2rem, 2vw, 1.85rem)',
                          }}
                        >
                          {playersById[b.player_id]?.full_name ?? 'Batter'}
                        </p>
                      </div>

                      <div className="col-span-2 text-right font-mono-num">
                        <span
                          className="font-black text-white"
                          style={{
                            fontSize: isP4
                              ? xlMode
                                ? 'clamp(1.85rem, 3.2vw, 2.9rem)'
                                : 'clamp(1.55rem, 2.6vw, 2.4rem)'
                              : xlMode
                                ? 'clamp(1.6rem, 2.7vw, 2.4rem)'
                                : 'clamp(1.4rem, 2.2vw, 2.1rem)',
                          }}
                        >
                          {b.runs}
                        </span>
                        <span className="ml-1 text-xs font-bold text-slate-400 sm:text-base">
                          ({b.balls_faced})
                        </span>
                      </div>

                      <span className="col-span-1 text-right font-mono-num text-base font-bold text-sky-300 sm:text-xl">
                        {b.fours}
                      </span>
                      <span className="col-span-1 text-right font-mono-num text-base font-bold text-amber-300 sm:text-xl">
                        {b.sixes}
                      </span>
                      <span className="col-span-2 text-right font-mono-num text-sm font-bold text-slate-300 sm:text-lg">
                        {Number(b.strike_rate).toFixed(0)}
                      </span>
                    </div>
                  ) : null
                )}
              </div>

              {/* Coded Innings Shot Distribution Graphic + Bottom Stats */}
              <div className="mt-3 space-y-3">
                <div className="rounded-lg border border-slate-800/80 bg-slate-950/75 px-3.5 py-2.5">
                  <div className="mb-1.5 flex items-center justify-between font-broadcast text-xs font-bold uppercase tracking-wider text-slate-300">
                    <span>Innings Ball Distribution</span>
                    <span className="font-mono-num text-slate-400">
                      Dots {dotsCount} · Runs {runningLegalCount} · 4s/6s {boundaryLegalCount}
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-900">
                    {legalBallsCount > 0 ? (
                      <>
                        <div
                          className="h-full bg-slate-600 transition-all duration-300"
                          style={{ width: `${dotSharePct}%` }}
                        />
                        <div
                          className="h-full bg-sky-400 transition-all duration-300"
                          style={{ width: `${runSharePct}%` }}
                        />
                        <div
                          className="h-full bg-gradient-to-r from-amber-400 to-amber-300 transition-all duration-300"
                          style={{ width: `${boundaryBallSharePct}%` }}
                        />
                      </>
                    ) : (
                      <div className="h-full w-full bg-slate-800" />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 divide-x divide-slate-800 border-t border-slate-800 pt-2.5 font-mono-num">
                  <div>
                    <p className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-400">
                      Dot Balls
                    </p>
                    <p className="text-base font-extrabold text-slate-200 sm:text-xl">{dotsCount}</p>
                  </div>
                  <div className="px-3">
                    <p className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-400">
                      Extras
                    </p>
                    <p className="text-base font-extrabold text-orange-300 sm:text-xl">
                      {inn.extras_total}
                    </p>
                  </div>
                  <div className="pl-3 text-right">
                    <p className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-400">
                      Boundary Share
                    </p>
                    <p className="text-base font-extrabold text-amber-400 sm:text-xl">
                      {boundaryPct}%
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT 6 COLS: BOWLING ATTACK + OVER-BY-OVER GRAPHIC + 6-BALL RAIL */}
            <div
              className={`flex flex-col justify-between gap-3 rounded-xl p-4 sm:p-5 lg:col-span-6 ${surfacePanel}`}
            >
              {/* Bowler Header with Spinning Cricket Ball Graphic */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <CricketBallSvg className="h-10 w-10 shrink-0 sm:h-11 sm:w-11" />
                  <div className="min-w-0">
                    <span
                      className="hud-cut-right inline-block px-2.5 py-0.5 font-broadcast text-xs font-extrabold uppercase tracking-widest text-black"
                      style={{
                        background: `linear-gradient(90deg, ${bowlColor}, #38bdf8)`,
                      }}
                    >
                      BOWLING · {bowlingTeam.short_code}
                    </span>
                    <p
                      className="mt-0.5 truncate font-broadcast font-extrabold uppercase tracking-wide text-white"
                      style={{
                        fontSize: isP4
                          ? xlMode
                            ? 'clamp(1.65rem, 3vw, 2.75rem)'
                            : 'clamp(1.4rem, 2.5vw, 2.25rem)'
                          : xlMode
                            ? 'clamp(1.45rem, 2.5vw, 2.3rem)'
                            : 'clamp(1.25rem, 2.1vw, 1.95rem)',
                      }}
                    >
                      {currentBowlerRow
                        ? playersById[currentBowlerRow.player_id]?.full_name ?? 'Bowler'
                        : 'Bowler'}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono-num">
                  <p
                    className="font-black leading-none text-amber-400"
                    style={{
                      fontSize: isP4
                        ? xlMode
                          ? 'clamp(2.1rem, 3.8vw, 3.4rem)'
                          : 'clamp(1.8rem, 3.1vw, 2.85rem)'
                        : xlMode
                          ? 'clamp(1.75rem, 3vw, 2.7rem)'
                          : 'clamp(1.5rem, 2.5vw, 2.3rem)',
                    }}
                  >
                    {currentBowlerRow
                      ? `${currentBowlerRow.wickets}-${currentBowlerRow.runs_conceded}`
                      : '0-0'}
                  </p>
                  <p className="mt-1 text-xs font-bold text-slate-300 sm:text-sm">
                    {currentBowlerRow
                      ? `${currentBowlerRow.overs_display} Ov · Econ ${Number(currentBowlerRow.economy).toFixed(2)} · Dots ${bowlerDotsCount}`
                      : '0.0 Ov'}
                  </p>
                </div>
              </div>

              {/* Coded Over-by-Over Animated Bar Chart (Manhattan Graph) */}
              <OverManhattanChart
                deliveries={allDeliveries}
                compareDeliveries={inn.innings_number === 2 ? inn1Bundle?.deliveries : undefined}
                maxOvers={displayMaxOvers}
                activeOverIndex={displayedOverIndex}
                isP4={isP4}
              />

              {/* Hero 6-Ball Visual Over Rail */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <p className="font-broadcast text-sm font-extrabold uppercase tracking-widest text-slate-300 sm:text-base">
                    {showPreviousCompletedOver
                      ? `Over ${displayedOverIndex + 1} Complete`
                      : `This Over (Over ${displayedOverIndex + 1})`}
                  </p>
                  <p className="font-mono-num text-xs font-bold text-amber-300 sm:text-sm">
                    {currentOverBalls.reduce((s, d) => s + d.total_runs, 0)} Runs
                  </p>
                </div>

                <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                  {Array.from({ length: Math.max(6, overSlotsCount) }).map((_, slotIdx) => {
                    const delivery = currentOverBalls[slotIdx];
                    if (delivery) {
                      const chip = formatBallChip(delivery);
                      return (
                        <div
                          key={delivery.id}
                          aria-label={chip.label}
                          className={`animate-ball-pop font-mono-num flex items-center justify-center rounded-xl border-2 font-black ${
                            isP4 ? 'h-12 text-xl sm:h-14 sm:text-2xl' : 'h-11 text-lg sm:h-12 sm:text-xl'
                          } ${chip.tone}`}
                        >
                          {chip.text}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={`empty-${slotIdx}`}
                        className={`flex items-center justify-center rounded-xl border border-dashed border-slate-700/80 bg-slate-950/50 font-mono-num text-xs font-bold text-slate-600 ${
                          isP4 ? 'h-12 sm:h-14' : 'h-11 sm:h-12'
                        }`}
                      >
                        •
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Bowling Summary (Last Over / Extras Split) */}
              <div className="border-t border-slate-800 pt-2">
                {previousOverBalls.length > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-400 sm:text-sm">
                      Last Over (Ov {prevOverIndex + 1}) ·{' '}
                      <span className="text-white">{previousOverRuns} Runs</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {previousOverBalls.map((d) => {
                        const chip = formatBallChip(d);
                        return (
                          <span
                            key={d.id}
                            className={`font-mono-num inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-xs font-extrabold ${chip.tone}`}
                          >
                            {chip.text}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between font-mono-num text-xs font-bold text-slate-400 sm:text-sm">
                    <span>
                      WD {inn.extras_wides} · NB {inn.extras_no_balls} · B {inn.extras_byes} · LB{' '}
                      {inn.extras_leg_byes}
                    </span>
                    <span className="text-sky-300">
                      Max {match.max_overs_per_bowler} Ov/Bowler
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>
        </main>
      )}

      {/* CLEAN STADIUM FOOTER (Venue & Organizer — Zero Backend Mode Labels) */}
      <footer className="relative z-10 flex items-center justify-between border-t border-slate-800/90 pt-2 font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
        <span className="truncate">{match.venue || 'Stadium Live Broadcast'}</span>
        <span className="shrink-0 text-slate-300">
          {tournament.organizer_name || tournament.short_name || 'Shop Steward Cricket'}
        </span>
      </footer>
    </div>
  );
}

interface LedWheelDisplayViewProps {
  tournamentId: string;
  initialScreenType?: LedScreenType;
  initialScale?: LedDisplayScale;
  hasExplicitScreenParam?: boolean;
  hasExplicitSizeParam?: boolean;
}

export function LedWheelDisplayView({
  tournamentId,
  initialScreenType = 'p4',
  initialScale = 'normal',
  hasExplicitScreenParam = false,
  hasExplicitSizeParam = false,
}: LedWheelDisplayViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [bundle, setBundle] = useState<LedWheelBundle | null>(null);
  const [broadcastDraw, setBroadcastDraw] = useState<KnockoutWheelDrawState | null | undefined>(
    undefined
  );
  const [screenType, setScreenType] = useState<LedScreenType>(initialScreenType);
  const [, setScale] = useState<LedDisplayScale>(initialScale);
  const hasBroadcastOverrideRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const data = await loadLedWheelBundle(tournamentId);
      setBundle(data);
      setError(null);
      if (!hasBroadcastOverrideRef.current) {
        const saved = parseTournamentLedConfig(data.tournament.rules_json);
        if (!hasExplicitScreenParam) setScreenType(saved.screenType);
        if (!hasExplicitSizeParam) setScale(saved.scale);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load LED Wheel display.');
    } finally {
      setLoading(false);
    }
  }, [tournamentId, hasExplicitScreenParam, hasExplicitSizeParam]);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => {
      void loadData();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    const channel = client
      .channel(`knockout-wheel-${tournamentId}`)
      .on('broadcast', { event: 'wheel_update' }, (msg) => {
        const payload = msg.payload as { draw?: KnockoutWheelDrawState | null } | undefined;
        if (payload && 'draw' in payload) {
          setBroadcastDraw(payload.draw ?? null);
        }
        void loadData();
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'matches', filter: `tournament_id=eq.${tournamentId}` },
        () => void loadData()
      )
      .subscribe();

    const cfgChannel = client
      .channel(`led-config-${tournamentId}`)
      .on('broadcast', { event: 'led_config' }, (msg) => {
        const payload = msg.payload as Partial<LedDisplayConfig> | undefined;
        if (!payload) return;
        hasBroadcastOverrideRef.current = true;
        if (payload.screenType === 'p4' || payload.screenType === 'tv') {
          setScreenType(payload.screenType);
        }
        if (payload.scale === 'normal' || payload.scale === 'xl') {
          setScale(payload.scale);
        }
      })
      .subscribe();

    return () => {
      void client.removeChannel(channel);
      void client.removeChannel(cfgChannel);
    };
  }, [tournamentId, loadData]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  if (loading || !bundle) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
        <p className="font-broadcast text-3xl font-bold uppercase text-slate-300">
          {error || 'Connecting to Knockout Broadcast Display...'}
        </p>
      </div>
    );
  }

  const parsedKo = parseKnockoutRules(bundle.tournament.rules_json);
  const activeDraw =
    broadcastDraw !== undefined ? broadcastDraw : parsedKo.activeWheelDraw;
  const teamsById: Record<string, Team> = {};
  for (const t of bundle.teams) {
    teamsById[t.id] = t;
  }
  const isP4 = screenType === 'p4';

  return (
    <div
      ref={containerRef}
      onDoubleClick={() => void toggleFullscreen()}
      className={`relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden px-3 py-3 text-white sm:px-6 sm:py-4 ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${isP4 ? 'opacity-20' : 'opacity-40'}`}
        style={{
          background:
            'radial-gradient(circle at 20% 20%, rgba(251,191,36,0.22), transparent 45%), radial-gradient(circle at 80% 80%, rgba(56,189,248,0.18), transparent 45%)',
        }}
      />

      <header className="relative z-10 flex items-center justify-between gap-4 rounded-lg border border-slate-800/80 bg-gradient-to-r from-amber-500/15 via-[#0b1220] to-sky-500/10 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hud-cut-right bg-gradient-to-r from-amber-300 to-amber-500 px-4 py-1 font-broadcast text-sm font-extrabold uppercase tracking-widest text-black sm:text-lg">
            {activeDraw ? 'LOTTERY WHEEL' : 'KNOCKOUT BRACKET'}
          </span>
          <h1 className="truncate font-broadcast text-2xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
            {bundle.tournament.name}
          </h1>
        </div>
        <span className="shrink-0 font-broadcast text-base font-bold uppercase tracking-wider text-slate-300 sm:text-xl">
          {bundle.tournament.season || 'Knockout Stage'}
        </span>
      </header>

      <main className="relative z-10 my-auto flex-1 py-4">
        {activeDraw ? (
          <KnockoutLotteryWheel
            tournamentId={bundle.tournament.id}
            tournamentName={bundle.tournament.name}
            draw={activeDraw}
            teamsById={teamsById}
            ledMode
            isP4={isP4}
          />
        ) : (
          <KnockoutBracketView
            tournament={bundle.tournament}
            enrolledTeams={bundle.teams}
            matches={bundle.matches}
            ledMode
            isP4={isP4}
          />
        )}
      </main>

      <footer className="relative z-10 flex items-center justify-between border-t border-slate-800 pt-2 font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
        <span>{bundle.tournament.location || 'Live Knockout Broadcast'}</span>
        <span>{bundle.tournament.organizer_name || 'Shop Steward Cricket'}</span>
      </footer>
    </div>
  );
}
