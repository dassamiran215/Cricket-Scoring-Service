import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, CheckCircle2, Trophy, XCircle } from 'lucide-react';
import {
  computeKnockoutProgress,
  isKnockoutTournament,
  parseKnockoutRules,
  type KnockoutWheelDrawState,
} from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import {
  playBroadcastSound,
  setStadiumAmbience,
  unlockBroadcastAudio,
} from '../services/ledSoundEngine';
import {
  loadLedMatchBundle,
  loadLedWheelBundle,
  parseTournamentLedConfig,
  resolveTournamentCastMatchId,
  type LedDisplayConfig,
  type LedDisplayScale,
  type LedMatchBundle,
  type LedScreenType,
  type LedWheelBundle,
  type TournamentPointWithTeam,
} from '../services/publicDisplayService';
import type { Match, MatchDelivery, MatchEvent, OverlayLayout, Team, Tournament } from '../types/database';
import wicketsAnimationData from '../../public/assets/aistudio/wickets_58d9ec1e.json';
import { BatBallLoader } from './BatBallLoader';
import { KnockoutBracketView } from './KnockoutBracketView';
import { KnockoutLotteryWheel } from './KnockoutLotteryWheel';
import { LottieAnimation } from './LottieAnimation';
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

function ShiningCricketBatIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={`animate-bat-shine ${className}`}
      aria-label="On strike"
    >
      <defs>
        <linearGradient id="strikerBatBlade" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="50%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
        <clipPath id="strikerBatClip">
          <path d="M27.5 14.5 L33.5 20.5 L15.5 39.5 C13.8 41.3 11 41.4 9.2 39.7 L8.3 38.8 C6.6 37 6.7 34.2 8.5 32.5 Z" />
        </clipPath>
      </defs>
      {/* Bat Handle */}
      <path
        d="M39.5 6.5 L41.5 8.5 C42.4 9.4 42.4 10.8 41.5 11.7 L34.2 19 L29 13.8 L36.3 6.5 C37.2 5.6 38.6 5.6 39.5 6.5 Z"
        fill="#1e293b"
        stroke="#fef08a"
        strokeWidth="1.4"
      />
      <line x1="35.2" y1="8.2" x2="39.8" y2="12.8" stroke="#fbbf24" strokeWidth="1.5" strokeLinecap="round" />
      {/* Bat Blade */}
      <path
        d="M27.5 14.5 L33.5 20.5 L15.5 39.5 C13.8 41.3 11 41.4 9.2 39.7 L8.3 38.8 C6.6 37 6.7 34.2 8.5 32.5 Z"
        fill="url(#strikerBatBlade)"
        stroke="#fffbeb"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Willow Spine */}
      <line x1="29.5" y1="18.5" x2="12.5" y2="35.5" stroke="#fef9c3" strokeWidth="1.3" strokeOpacity="0.85" strokeLinecap="round" />
      {/* Animated Shine Sweep across Blade */}
      <g clipPath="url(#strikerBatClip)">
        <rect
          x="6"
          y="6"
          width="10"
          height="42"
          fill="#ffffff"
          fillOpacity="0.85"
          transform="rotate(45 24 24)"
          className="animate-bat-gleam"
        />
      </g>
      {/* Twinkling Star Gleam */}
      <path
        d="M15 11 L16.2 14.2 L19.4 15.4 L16.2 16.6 L15 19.8 L13.8 16.6 L10.6 15.4 L13.8 14.2 Z"
        fill="#fef08a"
        className="animate-bat-sparkle"
        style={{ transformOrigin: '15px 15.4px' }}
      />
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

interface QualificationBoardItem {
  team: Team;
  status: 'qualified' | 'eliminated' | 'contender';
  badge: string;
  detail: string;
  won: number;
  lost: number;
  nrr: number;
}

function buildQualificationBoard({
  tournament,
  enrolledTeams,
  matches,
  standings,
  isKnockout,
}: {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
  standings: TournamentPointWithTeam[];
  isKnockout: boolean;
}): {
  qualified: QualificationBoardItem[];
  eliminated: QualificationBoardItem[];
  contenders: QualificationBoardItem[];
  championTeam: Team | null;
} {
  const standingByTeamId = new Map<string, TournamentPointWithTeam>(
    standings.map((row) => [row.team_id, row])
  );

  // Build quick W/L/remaining fallback from matches too
  const statsById = new Map<
    string,
    { team: Team; won: number; lost: number; tied: number; played: number; nrr: number; pts: number; remaining: number }
  >();

  const ensureTeam = (team: Team) => {
    if (!statsById.has(team.id)) {
      const st = standingByTeamId.get(team.id);
      statsById.set(team.id, {
        team,
        won: st?.won ?? 0,
        lost: st?.lost ?? 0,
        tied: st?.tied ?? 0,
        played: st?.matches_played ?? 0,
        nrr: Number(st?.net_run_rate ?? 0),
        pts: st?.points ?? 0,
        remaining: 0,
      });
    }
    return statsById.get(team.id)!;
  };

  for (const t of enrolledTeams) ensureTeam(t);
  for (const row of standings) ensureTeam(row.team);

  for (const m of matches) {
    const a = statsById.get(m.team_a_id);
    const b = statsById.get(m.team_b_id);
    if (m.status !== 'completed' && m.status !== 'abandoned') {
      if (a) a.remaining += 1;
      if (b) b.remaining += 1;
    } else if (m.status === 'completed' && standings.length === 0) {
      if (a) a.played += 1;
      if (b) b.played += 1;
      if (m.winner_team_id === m.team_a_id) {
        if (a) a.won += 1;
        if (b) b.lost += 1;
      } else if (m.winner_team_id === m.team_b_id) {
        if (b) b.won += 1;
        if (a) a.lost += 1;
      }
    }
  }

  if (isKnockout) {
    const progress = computeKnockoutProgress({ tournament, enrolledTeams, matches });
    const championTeam = progress.championTeamId
      ? enrolledTeams.find((t) => t.id === progress.championTeamId) ?? null
      : null;

    const qualified: QualificationBoardItem[] = [];
    const eliminated: QualificationBoardItem[] = [];
    const contenders: QualificationBoardItem[] = [];

    for (const rec of Object.values(progress.teamStatusById)) {
      const s = ensureTeam(rec.team);
      const recordText = `${s.won}W - ${s.lost}L`;
      if (rec.status === 'champion' || rec.status === 'qualified' || rec.status === 'bye') {
        qualified.push({
          team: rec.team,
          status: 'qualified',
          badge: rec.status === 'champion' ? 'Champion' : rec.status === 'bye' ? 'Bye · Qualified' : 'Qualified',
          detail: rec.statusLabel || recordText,
          won: s.won,
          lost: s.lost,
          nrr: s.nrr,
        });
      } else if (rec.status === 'eliminated') {
        eliminated.push({
          team: rec.team,
          status: 'eliminated',
          badge: 'Eliminated',
          detail: rec.statusLabel || recordText,
          won: s.won,
          lost: s.lost,
          nrr: s.nrr,
        });
      } else {
        contenders.push({
          team: rec.team,
          status: 'contender',
          badge: rec.status === 'paired' ? 'Playing' : 'Upcoming',
          detail: rec.statusLabel || recordText,
          won: s.won,
          lost: s.lost,
          nrr: s.nrr,
        });
      }
    }

    return { qualified, eliminated, contenders, championTeam };
  }

  const allEntries = Array.from(statsById.values()).sort((x, y) => {
    if (y.won !== x.won) return y.won - x.won;
    if (y.pts !== x.pts) return y.pts - x.pts;
    if (y.nrr !== x.nrr) return y.nrr - x.nrr;
    return x.lost - y.lost;
  });

  const totalTeams = allEntries.length;
  const qualifySlots = totalTeams <= 2 ? 1 : totalTeams <= 5 ? 2 : 4;
  const ptsWin = Math.max(1, tournament.points_win || 2);
  const cutoffTeam = allEntries[Math.min(qualifySlots - 1, Math.max(0, totalTeams - 1))];
  const cutoffPts = cutoffTeam?.pts ?? 0;

  const qualified: QualificationBoardItem[] = [];
  const eliminated: QualificationBoardItem[] = [];
  const contenders: QualificationBoardItem[] = [];

  allEntries.forEach((entry, idx) => {
    const recordText = `${entry.won}W - ${entry.lost}L · NRR ${entry.nrr >= 0 ? '+' : ''}${entry.nrr.toFixed(3)}`;
    const maxPts = entry.pts + entry.remaining * ptsWin;
    const chaserMaxPts = allEntries
      .slice(qualifySlots)
      .reduce((mx, other) => Math.max(mx, other.pts + other.remaining * ptsWin), 0);

    const noRemaining = entry.remaining === 0;
    const mathematicallyOut =
      totalTeams > qualifySlots && idx >= qualifySlots && maxPts < cutoffPts;
    const mathematicallyIn =
      idx < qualifySlots &&
      entry.won > 0 &&
      (totalTeams <= qualifySlots || entry.pts > chaserMaxPts || noRemaining);

    if (
      mathematicallyIn ||
      (noRemaining && entry.played > 0 && entry.won > 0 && idx < qualifySlots) ||
      (noRemaining && entry.won > 0 && entry.lost === 0)
    ) {
      qualified.push({
        team: entry.team,
        status: 'qualified',
        badge: 'Qualified',
        detail: recordText,
        won: entry.won,
        lost: entry.lost,
        nrr: entry.nrr,
      });
    } else if (
      mathematicallyOut ||
      (noRemaining && entry.played > 0 && (entry.lost > 0 && entry.won === 0 || idx >= qualifySlots))
    ) {
      eliminated.push({
        team: entry.team,
        status: 'eliminated',
        badge: 'Eliminated',
        detail: recordText,
        won: entry.won,
        lost: entry.lost,
        nrr: entry.nrr,
      });
    } else {
      contenders.push({
        team: entry.team,
        status: 'contender',
        badge: entry.remaining > 0 ? 'Playing' : 'Pending',
        detail: entry.played > 0 ? recordText : 'Yet to play',
        won: entry.won,
        lost: entry.lost,
        nrr: entry.nrr,
      });
    }
  });

  return { qualified, eliminated, contenders, championTeam: null };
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
  const [soundVolume, setSoundVolume] = useState<number>(40);
  const [brandLogoUrl, setBrandLogoUrl] = useState<string>('');
  const soundEnabledRef = useRef<boolean>(true);
  const soundVolumeRef = useRef<number>(40);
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
    soundVolumeRef.current = soundVolume;
    setStadiumAmbience({ enabled: soundEnabled, volume: soundVolume });
  }, [soundEnabled, soundVolume]);

  useEffect(() => {
    return () => {
      setStadiumAmbience({ enabled: false, volume: 0 });
    };
  }, []);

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
        playBroadcastSound(soundEvt, soundVolumeRef.current);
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
        playBroadcastSound(kind, soundVolumeRef.current);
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
        setSoundVolume(saved.soundVolume);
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
      if (typeof payload.soundVolume === 'number' && Number.isFinite(payload.soundVolume)) {
        setSoundVolume(Math.max(0, Math.min(100, Math.round(payload.soundVolume))));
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
  const syncUnlockedAudio = useCallback(() => {
    void unlockBroadcastAudio().then((ok) => {
      if (ok) {
        setStadiumAmbience({
          enabled: soundEnabledRef.current,
          volume: soundVolumeRef.current,
        });
      }
    });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    syncUnlockedAudio();
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore browser fullscreen rejections
    }
  }, [syncUnlockedAudio]);

  useEffect(() => {
    const onPointerDown = () => {
      syncUnlockedAudio();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      syncUnlockedAudio();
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
  }, [toggleFullscreen, syncUnlockedAudio]);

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
        {error ? (
          <p className="font-broadcast text-3xl font-bold uppercase tracking-wider text-slate-300">
            {error}
          </p>
        ) : (
          <BatBallLoader size="lg" label="Connecting to Broadcast Scoreboard" />
        )}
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
  const qualBoard =
    effectiveLayout === 'compact' || effectiveLayout === 'result'
      ? buildQualificationBoard({
          tournament,
          enrolledTeams: bundle.tournamentTeams,
          matches: bundle.tournamentMatches,
          standings,
          isKnockout,
        })
      : null;

  const teamQualStatusById = new Map<string, QualificationBoardItem>();
  if (qualBoard) {
    for (const item of qualBoard.qualified) teamQualStatusById.set(item.team.id, item);
    for (const item of qualBoard.eliminated) teamQualStatusById.set(item.team.id, item);
    for (const item of qualBoard.contenders) teamQualStatusById.set(item.team.id, item);
  }

  const allMatchBatRows = inningsBundles.flatMap((b) =>
    b.battingRows
      .filter((r) => r.balls_faced > 0 || r.runs > 0 || r.is_out)
      .map((r) => ({ row: r, team: b.battingTeam }))
  );
  const topMatchBatter =
    allMatchBatRows.length > 0
      ? [...allMatchBatRows].sort(
          (a, b) =>
            b.row.runs - a.row.runs ||
            a.row.balls_faced - b.row.balls_faced ||
            b.row.sixes - a.row.sixes
        )[0]
      : null;

  const allMatchBowlRows = inningsBundles.flatMap((b) =>
    b.bowlingRows
      .filter((r) => r.legal_balls > 0 || r.wickets > 0)
      .map((r) => ({ row: r, team: b.bowlingTeam }))
  );
  const topMatchBowler =
    allMatchBowlRows.length > 0
      ? [...allMatchBowlRows].sort(
          (a, b) =>
            b.row.wickets - a.row.wickets ||
            a.row.runs_conceded - b.row.runs_conceded ||
            b.row.legal_balls - a.row.legal_balls
        )[0]
      : null;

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

            {activeBanner.eventType === 'wicket' ||
            activeBanner.eventType === 'retired_out' ? (
              <div className="animate-giant-digit relative z-10 my-2 flex w-full items-center justify-center">
                <LottieAnimation
                  animationData={wicketsAnimationData}
                  loop
                  autoplay
                  className="aspect-[260/80] w-[92vw] max-w-[920px] [filter:drop-shadow(0_12px_32px_rgba(0,0,0,0.55))]"
                  ariaLabel="Wicket stumps animation"
                />
              </div>
            ) : activeBanner.eventType === 'four' || activeBanner.eventType === 'six' ? (
              <div className="relative z-10 my-2 flex items-center justify-center">
                {/* Counter-rotating stadium burst & spinning ball crest */}
                <div className="relative flex h-[clamp(11rem,29vw,21rem)] w-[clamp(11rem,29vw,21rem)] items-center justify-center">
                  {/* Outer rotating segmented ring with orbiting cricket ball */}
                  <svg
                    viewBox="0 0 240 240"
                    className="animate-spin-orbit pointer-events-none absolute inset-0 h-full w-full"
                    aria-hidden="true"
                  >
                    <circle
                      cx="120"
                      cy="120"
                      r="108"
                      fill="none"
                      stroke={activeBanner.eventType === 'six' ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.45)'}
                      strokeWidth="6"
                      strokeDasharray="28 16 10 16"
                      strokeLinecap="round"
                    />
                    <g className="animate-ball-spin-fast" style={{ transformOrigin: '120px 12px' }}>
                      <circle
                        cx="120"
                        cy="12"
                        r="11"
                        fill="#dc2626"
                        stroke={activeBanner.eventType === 'six' ? '#0f172a' : '#ffffff'}
                        strokeWidth="2.5"
                      />
                      <path
                        d="M113 8 Q120 12 127 8 M113 16 Q120 12 127 16"
                        fill="none"
                        stroke="#fef08a"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </g>
                    <g className="animate-ball-spin-fast" style={{ transformOrigin: '120px 228px' }}>
                      <circle
                        cx="120"
                        cy="228"
                        r="11"
                        fill="#dc2626"
                        stroke={activeBanner.eventType === 'six' ? '#0f172a' : '#ffffff'}
                        strokeWidth="2.5"
                      />
                      <path
                        d="M113 224 Q120 228 127 224 M113 232 Q120 228 127 232"
                        fill="none"
                        stroke="#fef08a"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </g>
                  </svg>

                  {/* Inner counter-spinning starburst rays */}
                  <svg
                    viewBox="0 0 200 200"
                    className="animate-spin-orbit-reverse pointer-events-none absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)]"
                    aria-hidden="true"
                  >
                    <circle
                      cx="100"
                      cy="100"
                      r="86"
                      fill="none"
                      stroke={activeBanner.eventType === 'six' ? 'rgba(255,255,255,0.4)' : 'rgba(186,230,253,0.48)'}
                      strokeWidth="4"
                      strokeDasharray="12 14"
                    />
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                      <line
                        key={deg}
                        x1="100"
                        y1="8"
                        x2="100"
                        y2="24"
                        stroke={activeBanner.eventType === 'six' ? '#0f172a' : '#e0f2fe'}
                        strokeWidth="4"
                        strokeLinecap="round"
                        transform={`rotate(${deg} 100 100)`}
                      />
                    ))}
                  </svg>

                  {/* 3D Spin-Slam Hero Digit (4 or 6) */}
                  <div className="animate-digit-spin-slam relative z-10 flex items-center justify-center">
                    <span
                      className={`font-broadcast font-black uppercase leading-[0.82] tracking-tight ${theme.digitClass}`}
                      style={{ fontSize: 'clamp(6.8rem, 21vw, 15.5rem)' }}
                    >
                      {hero}
                    </span>
                  </div>
                </div>
              </div>
            ) : hero ? (
              <div className="animate-giant-digit relative z-10 flex items-center justify-center gap-5">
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
      ) : effectiveLayout === 'compact' && qualBoard ? (
          <main className="relative z-10 my-auto flex flex-1 flex-col justify-center gap-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <h2 className="flex items-center gap-2.5 font-broadcast text-3xl font-extrabold uppercase tracking-wide text-amber-400 sm:text-4xl">
                <Trophy className="h-7 w-7" />
                Qualification Status
              </h2>
              <span className="font-broadcast text-xl font-bold uppercase tracking-wider text-slate-300">
                {tournament.season}
              </span>
            </div>

            {qualBoard.championTeam && (
              <div className="flex items-center justify-between gap-4 rounded-xl border-2 border-amber-400 bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-transparent px-5 py-3">
                <div className="flex items-center gap-3">
                  <TeamCrest
                    name={qualBoard.championTeam.name}
                    shortCode={qualBoard.championTeam.short_code}
                    logoUrl={qualBoard.championTeam.logo_url}
                    primaryColor={qualBoard.championTeam.primary_color}
                    size="md"
                  />
                  <div>
                    <p className="font-broadcast text-xs font-extrabold uppercase tracking-[0.2em] text-amber-300">
                      Tournament Champion
                    </p>
                    <p className="font-broadcast text-3xl font-black uppercase leading-none text-white">
                      {qualBoard.championTeam.name}
                    </p>
                  </div>
                </div>
                <span className="rounded-lg bg-amber-400 px-3 py-1 font-broadcast text-lg font-black uppercase text-black">
                  Champion
                </span>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              {/* QUALIFIED PANEL */}
              <section className="flex flex-col overflow-hidden rounded-xl border-2 border-emerald-500/50 bg-[#071512]">
                <div className="flex items-center justify-between border-b border-emerald-500/30 bg-emerald-500/15 px-5 py-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-6 w-6 text-emerald-400" />
                    <h3 className="font-broadcast text-2xl font-black uppercase tracking-wider text-emerald-300 sm:text-3xl">
                      Qualified Teams
                    </h3>
                  </div>
                  <span className="font-mono-num rounded-lg bg-emerald-500/25 px-3 py-0.5 text-lg font-black text-emerald-200">
                    {qualBoard.qualified.length}
                  </span>
                </div>

                <div className="divide-y divide-emerald-500/15 p-2">
                  {qualBoard.qualified.length === 0 ? (
                    <p className="py-10 text-center font-broadcast text-xl uppercase tracking-wide text-slate-400">
                      No teams qualified yet
                    </p>
                  ) : (
                    qualBoard.qualified.map((item) => (
                      <div
                        key={item.team.id}
                        className="flex items-center justify-between gap-3 rounded-lg px-3 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <TeamCrest
                            name={item.team.name}
                            shortCode={item.team.short_code}
                            logoUrl={item.team.logo_url}
                            primaryColor={item.team.primary_color}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-broadcast text-2xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
                              {item.team.name}
                            </p>
                            <p className="font-mono-num text-xs font-bold text-emerald-200/80 sm:text-sm">
                              {item.detail}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-emerald-400/50 bg-emerald-500/25 px-3.5 py-1 font-broadcast text-base font-black uppercase tracking-wider text-emerald-200 sm:text-lg">
                          {item.badge}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* ELIMINATED PANEL */}
              <section className="flex flex-col overflow-hidden rounded-xl border-2 border-red-500/50 bg-[#17090c]">
                <div className="flex items-center justify-between border-b border-red-500/30 bg-red-500/15 px-5 py-3">
                  <div className="flex items-center gap-2.5">
                    <XCircle className="h-6 w-6 text-red-400" />
                    <h3 className="font-broadcast text-2xl font-black uppercase tracking-wider text-red-300 sm:text-3xl">
                      Eliminated Teams
                    </h3>
                  </div>
                  <span className="font-mono-num rounded-lg bg-red-500/25 px-3 py-0.5 text-lg font-black text-red-200">
                    {qualBoard.eliminated.length}
                  </span>
                </div>

                <div className="divide-y divide-red-500/15 p-2">
                  {qualBoard.eliminated.length === 0 ? (
                    <p className="py-10 text-center font-broadcast text-xl uppercase tracking-wide text-slate-400">
                      No teams eliminated yet
                    </p>
                  ) : (
                    qualBoard.eliminated.map((item) => (
                      <div
                        key={item.team.id}
                        className="flex items-center justify-between gap-3 rounded-lg px-3 py-3 opacity-90"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <TeamCrest
                            name={item.team.name}
                            shortCode={item.team.short_code}
                            logoUrl={item.team.logo_url}
                            primaryColor={item.team.primary_color}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-broadcast text-2xl font-extrabold uppercase tracking-wide text-slate-200 line-through sm:text-3xl">
                              {item.team.name}
                            </p>
                            <p className="font-mono-num text-xs font-bold text-red-200/75 sm:text-sm">
                              {item.detail}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-red-400/50 bg-red-500/25 px-3.5 py-1 font-broadcast text-base font-black uppercase tracking-wider text-red-200 sm:text-lg">
                          {item.badge}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            {qualBoard.contenders.length > 0 && (
              <section className={`rounded-xl px-4 py-3 ${surfacePanel}`}>
                <p className="mb-2 font-broadcast text-sm font-extrabold uppercase tracking-widest text-sky-300">
                  Still Playing / Upcoming ({qualBoard.contenders.length})
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {qualBoard.contenders.map((item) => (
                    <div
                      key={item.team.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <TeamCrest
                          name={item.team.name}
                          shortCode={item.team.short_code}
                          logoUrl={item.team.logo_url}
                          primaryColor={item.team.primary_color}
                          size="sm"
                        />
                        <span className="truncate font-broadcast text-lg font-extrabold uppercase text-white">
                          {item.team.name}
                        </span>
                      </div>
                      <span className="shrink-0 rounded bg-sky-500/20 px-2 py-0.5 font-broadcast text-xs font-black uppercase text-sky-300">
                        {item.badge}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </main>
      ) : effectiveLayout === 'full' && activeInningsBundle ? (
        match.status === 'completed' && inningsBundles.length > 1 ? (
          <main className="relative z-10 grid flex-1 grid-cols-1 gap-4 py-2.5 lg:grid-cols-2">
            {inningsBundles.slice(0, 2).map((b) => {
              const innTotalOvers = `${Math.floor(b.innings.legal_balls / 6)}.${b.innings.legal_balls % 6}`;
              const innCrr =
                b.innings.legal_balls > 0
                  ? ((b.innings.total_runs / b.innings.legal_balls) * 6).toFixed(2)
                  : '0.00';
              const isWinner = match.winner_team_id === b.battingTeam.id;
              return (
                <section
                  key={b.innings.id}
                  className={`flex flex-col justify-between rounded-xl p-4 sm:p-5 ${surfacePanel} ${
                    isWinner ? 'border-amber-400/70' : ''
                  }`}
                >
                  <div>
                    <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <TeamCrest
                          name={b.battingTeam.name}
                          shortCode={b.battingTeam.short_code}
                          logoUrl={b.battingTeam.logo_url}
                          primaryColor={b.battingTeam.primary_color}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="font-broadcast text-xs font-extrabold uppercase tracking-wider text-slate-400">
                            {b.innings.innings_number === 1 ? '1st Innings' : '2nd Innings'}
                            {isWinner && (
                              <span className="ml-2 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-black">
                                Winner
                              </span>
                            )}
                          </p>
                          <h2 className="truncate font-broadcast text-xl font-extrabold uppercase tracking-wide text-white sm:text-2xl">
                            {b.battingTeam.name}
                          </h2>
                        </div>
                      </div>
                      <span className="shrink-0 font-broadcast text-2xl font-extrabold text-amber-400 sm:text-3xl">
                        {b.innings.total_runs}/{b.innings.wickets}{' '}
                        <span className="text-base text-slate-300 sm:text-lg">({innTotalOvers})</span>
                      </span>
                    </div>

                    {/* Top Batters */}
                    <div className="space-y-1">
                      {b.battingRows
                        .filter((r) => r.balls_faced > 0 || r.runs > 0 || r.is_out)
                        .slice(0, 5)
                        .map((bat) => {
                          const p = playersById[bat.player_id];
                          return (
                            <div
                              key={bat.id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/65 px-3 py-1.5"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-broadcast text-lg font-bold tracking-wide text-white">
                                  {p?.full_name ?? 'Batter'}
                                  {!bat.is_out && (
                                    <span className="ml-1 text-amber-400">*</span>
                                  )}
                                </p>
                                <p className="truncate text-[11px] font-medium text-slate-400">
                                  {bat.dismissal_text}
                                </p>
                              </div>
                              <div className="font-mono-num shrink-0 text-right">
                                <span className="text-lg font-extrabold text-white">
                                  {bat.runs}
                                  <span className="ml-1 text-xs font-semibold text-slate-400">
                                    ({bat.balls_faced})
                                  </span>
                                </span>
                                <span className="ml-3 hidden text-[11px] font-bold text-sky-300 sm:inline">
                                  {bat.fours}×4 · {bat.sixes}×6
                                </span>
                              </div>
                            </div>
                          );
                        })}
                    </div>

                    {/* Top Bowlers vs this Innings */}
                    {b.bowlingRows.length > 0 && (
                      <div className="mt-2.5 border-t border-slate-800/80 pt-2">
                        <p className="mb-1 font-broadcast text-xs font-extrabold uppercase tracking-wider text-sky-300">
                          {b.bowlingTeam.short_code} Bowling
                        </p>
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {b.bowlingRows.slice(0, 4).map((bw) => {
                            const p = playersById[bw.player_id];
                            return (
                              <div
                                key={bw.id}
                                className="flex items-center justify-between rounded-md bg-slate-950/80 px-2.5 py-1.5 font-mono-num text-xs"
                              >
                                <span className="truncate font-broadcast text-sm font-bold text-slate-100">
                                  {p?.full_name ?? 'Bowler'}
                                </span>
                                <span className="ml-2 shrink-0 font-bold text-amber-300">
                                  {bw.wickets}-{bw.runs_conceded}{' '}
                                  <span className="text-[11px] text-slate-400">
                                    ({bw.overs_display})
                                  </span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2 font-mono-num text-xs font-bold text-slate-300">
                    <span>
                      Extras: {b.innings.extras_total} (Wd {b.innings.extras_wides}, Nb{' '}
                      {b.innings.extras_no_balls}, B {b.innings.extras_byes}, LB{' '}
                      {b.innings.extras_leg_byes})
                    </span>
                    <span className="text-amber-300">CRR {innCrr}</span>
                  </div>
                </section>
              );
            })}
          </main>
        ) : (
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
                            {b.is_on_strike && (
                              <ShiningCricketBatIcon className="ml-2 inline-block h-6 w-6 align-middle" />
                            )}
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
        )
      ) : effectiveLayout === 'result' && (match.status === 'completed' || inn2Bundle) ? (
        <main className="relative z-10 my-auto flex flex-1 flex-col items-center justify-center gap-5 py-3 text-center">
          <div className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-10 py-1.5 font-broadcast text-lg font-extrabold uppercase tracking-[0.22em] text-black sm:text-2xl">
            Official Match Result
          </div>
          <h1
            className="font-broadcast max-w-5xl font-extrabold uppercase leading-none tracking-tight text-white"
            style={{ fontSize: 'clamp(2.35rem, 5.5vw, 4.8rem)' }}
          >
            {match.result_summary || 'Match Completed'}
          </h1>

          <div className="grid w-full max-w-5xl gap-4 sm:grid-cols-2">
            {inningsBundles.map((b) => {
              if (!b) return null;
              const qItem = teamQualStatusById.get(b.battingTeam.id);
              const qBadgeClass =
                qItem?.status === 'qualified'
                  ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                  : qItem?.status === 'eliminated'
                    ? 'border-red-400/60 bg-red-500/25 text-red-200'
                    : 'border-sky-400/50 bg-sky-500/20 text-sky-200';
              return (
                <div
                  key={b.innings.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-4 sm:p-5 ${
                    match.winner_team_id === b.battingTeam.id
                      ? 'border-amber-400 bg-gradient-to-br from-amber-400/20 to-[#0b1220]'
                      : 'border-slate-800 bg-[#0b1220]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-4 text-left">
                    <TeamCrest
                      name={b.battingTeam.name}
                      shortCode={b.battingTeam.short_code}
                      logoUrl={b.battingTeam.logo_url}
                      primaryColor={b.battingTeam.primary_color}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-broadcast text-2xl font-extrabold uppercase text-white sm:text-3xl">
                        {b.battingTeam.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-400 sm:text-sm">
                          {b.innings.innings_number === 3
                            ? 'Super Over · 1st Inns'
                            : b.innings.innings_number === 4
                              ? 'Super Over · Chase'
                              : `Innings ${b.innings.innings_number}`}
                        </span>
                        {qItem && (
                          <span
                            className={`rounded-md border px-2 py-0.5 font-broadcast text-xs font-black uppercase tracking-wider ${qBadgeClass}`}
                          >
                            {qItem.badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-broadcast">
                    <p className="text-4xl font-extrabold text-amber-400 sm:text-5xl">
                      {b.innings.total_runs}/{b.innings.wickets}
                    </p>
                    <p className="font-mono-num text-sm font-bold text-slate-300 sm:text-base">
                      {Math.floor(b.innings.legal_balls / 6)}.{b.innings.legal_balls % 6} Overs
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Match Star Performers + Player of the Match */}
          {(topMatchBatter ||
            topMatchBowler ||
            (match.player_of_match_id && playersById[match.player_of_match_id])) && (
            <div className="flex w-full max-w-5xl flex-wrap items-stretch justify-center gap-3">
              {topMatchBatter && (
                <div className="flex min-w-[220px] flex-1 items-center justify-between gap-3 rounded-xl border border-slate-700/80 bg-[#0b1220] px-4 py-3 text-left">
                  <div className="min-w-0">
                    <p className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-sky-300">
                      Top Batter · {topMatchBatter.team.short_code}
                    </p>
                    <p className="truncate font-broadcast text-2xl font-extrabold uppercase text-white">
                      {playersById[topMatchBatter.row.player_id]?.full_name ?? 'Batter'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono-num">
                    <p className="text-2xl font-black text-amber-400">
                      {topMatchBatter.row.runs}
                      {!topMatchBatter.row.is_out ? '*' : ''}
                      <span className="ml-1 text-sm font-bold text-slate-300">
                        ({topMatchBatter.row.balls_faced})
                      </span>
                    </p>
                    <p className="text-xs font-bold text-slate-400">
                      {topMatchBatter.row.fours}×4 · {topMatchBatter.row.sixes}×6
                    </p>
                  </div>
                </div>
              )}

              {topMatchBowler && (
                <div className="flex min-w-[220px] flex-1 items-center justify-between gap-3 rounded-xl border border-slate-700/80 bg-[#0b1220] px-4 py-3 text-left">
                  <div className="min-w-0">
                    <p className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-emerald-300">
                      Best Bowler · {topMatchBowler.team.short_code}
                    </p>
                    <p className="truncate font-broadcast text-2xl font-extrabold uppercase text-white">
                      {playersById[topMatchBowler.row.player_id]?.full_name ?? 'Bowler'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono-num">
                    <p className="text-2xl font-black text-amber-400">
                      {topMatchBowler.row.wickets}-{topMatchBowler.row.runs_conceded}
                    </p>
                    <p className="text-xs font-bold text-slate-400">
                      {topMatchBowler.row.overs_display} Ov · Econ{' '}
                      {Number(topMatchBowler.row.economy).toFixed(2)}
                    </p>
                  </div>
                </div>
              )}

              {match.player_of_match_id && playersById[match.player_of_match_id] && (
                <div className="hud-cut-both inline-flex items-center gap-3.5 bg-gradient-to-r from-amber-300 to-amber-500 px-7 py-3 text-black shadow-[0_0_28px_rgba(251,191,36,0.35)]">
                  <Award className="h-8 w-8 shrink-0" />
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
                      <div className="col-span-6 flex min-w-0 items-center gap-2.5 pr-2">
                        {idx === 0 ? (
                          <ShiningCricketBatIcon className="h-7 w-7 shrink-0 sm:h-9 sm:w-9" />
                        ) : (
                          <span className="w-7 shrink-0 sm:w-9" />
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
        {error ? (
          <p className="font-broadcast text-3xl font-bold uppercase text-slate-300">
            {error}
          </p>
        ) : (
          <BatBallLoader size="lg" label="Connecting to Knockout Broadcast Display" />
        )}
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

interface CastDisplayViewProps {
  tournamentId: string;
  initialScreenType?: LedScreenType;
  initialScale?: LedDisplayScale;
  hasExplicitScreenParam?: boolean;
  hasExplicitSizeParam?: boolean;
}

export function CastDisplayView({
  tournamentId,
  initialScreenType = 'p4',
  initialScale = 'normal',
  hasExplicitScreenParam = false,
  hasExplicitSizeParam = false,
}: CastDisplayViewProps) {
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [screenType, setScreenType] = useState<LedScreenType>(initialScreenType);
  const [scale, setScale] = useState<LedDisplayScale>(initialScale);
  const [hasBroadcastOverride, setHasBroadcastOverride] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pinnedCastAtRef = useRef<number>(0);

  const resolveCast = useCallback(async () => {
    try {
      const res = await resolveTournamentCastMatchId(tournamentId);
      setTournament(res.tournament);
      setError(null);
      if (!hasBroadcastOverride) {
        if (!hasExplicitScreenParam) setScreenType(res.savedConfig.screenType);
        if (!hasExplicitSizeParam) setScale(res.savedConfig.scale);
      }
      // Keep recent local broadcast pin (e.g. scorer casting a specific completed match)
      if (Date.now() - pinnedCastAtRef.current > 60_000) {
        setActiveMatchId(res.activeMatchId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Cast LED Display.');
    } finally {
      setLoading(false);
    }
  }, [tournamentId, hasBroadcastOverride, hasExplicitScreenParam, hasExplicitSizeParam]);

  useEffect(() => {
    void resolveCast();
    const timer = window.setInterval(() => {
      void resolveCast();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [resolveCast]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;

    const dbChannel = client
      .channel(`cast-db-${tournamentId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'matches', filter: `tournament_id=eq.${tournamentId}` },
        () => {
          void resolveCast();
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tournaments', filter: `id=eq.${tournamentId}` },
        () => {
          void resolveCast();
        }
      )
      .subscribe();

    const cfgChannel = client
      .channel(`led-config-${tournamentId}`)
      .on('broadcast', { event: 'led_config' }, (msg) => {
        const payload = msg.payload as Partial<LedDisplayConfig> | undefined;
        if (!payload) return;
        setHasBroadcastOverride(true);
        if (payload.screenType === 'p4' || payload.screenType === 'tv') {
          setScreenType(payload.screenType);
        }
        if (payload.scale === 'normal' || payload.scale === 'xl') {
          setScale(payload.scale);
        }
        if (payload.activeCastMatchId) {
          pinnedCastAtRef.current = Date.now();
          setActiveMatchId(payload.activeCastMatchId);
        }
      })
      .subscribe();

    return () => {
      void client.removeChannel(dbChannel);
      void client.removeChannel(cfgChannel);
    };
  }, [tournamentId, resolveCast]);

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
        <BatBallLoader size="lg" />
      </div>
    );
  }

  if (error || !tournament) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black px-6 text-center text-white">
        <p className="font-broadcast text-3xl font-bold uppercase tracking-wider text-slate-300">
          {error || 'Tournament Cast Display unavailable.'}
        </p>
      </div>
    );
  }

  if (activeMatchId) {
    return (
      <LedDisplayView
        key={activeMatchId}
        matchId={activeMatchId}
        initialScreenType={screenType}
        initialScale={scale}
        hasExplicitScreenParam={hasExplicitScreenParam || hasBroadcastOverride}
        hasExplicitSizeParam={hasExplicitSizeParam || hasBroadcastOverride}
      />
    );
  }

  const savedCfg = parseTournamentLedConfig(tournament.rules_json);
  return (
    <div
      className={`flex min-h-screen w-screen flex-col items-center justify-center gap-6 px-6 text-center text-white ${
        screenType === 'p4' ? 'bg-black' : 'bg-[#040812]'
      }`}
    >
      <ShopStewardLogo customLogoUrl={savedCfg.brandLogoUrl} size="hero" tone="light" />
      <div className="hud-cut-both bg-gradient-to-r from-amber-300 to-amber-500 px-8 py-1.5 font-broadcast text-lg font-extrabold uppercase tracking-[0.22em] text-black">
        Live Stadium Cast Ready
      </div>
      <h1 className="font-broadcast text-4xl font-black uppercase tracking-wide text-white sm:text-6xl">
        {tournament.name}
      </h1>
      <p className="font-broadcast text-xl font-bold uppercase tracking-widest text-slate-400">
        {tournament.location || tournament.season || 'Waiting for match broadcast'}
      </p>
    </div>
  );
}

