import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, CheckCircle2, Flame, Sparkles, Timer, Trophy, Volume2, VolumeX, XCircle, Youtube } from 'lucide-react';
import {
  computeKnockoutProgress,
  isKnockoutTournament,
  parseKnockoutRules,
  type KnockoutWheelDrawState,
} from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import { cancelAdTakeover } from '../services/adMediaService';
import {
  playBroadcastSound,
  playBroadcastTransitionSfx,
  playCountdownStepSound,
  playSoundboardFx,
  resumeWheelAudioContext,
  setAdAudioSilenced,
  setCrowdAmbience,
  setCustomNoBallSoundUrl,
  setSfxSettings,
  setStadiumAmbience,
  stopCountdownAudio,
  subscribeBroadcastAudioState,
  unlockBroadcastAudio,
} from '../services/ledSoundEngine';
import {
  isAdEndedLocally,
  isCountdownCastActive,
  loadLedMatchBundle,
  loadLedWheelBundle,
  loadTournamentStats,
  markAdEndedLocally,
  parseActiveAdTakeover,
  parseAwardsCast,
  parseChampionCelebration,
  parseCountdownCast,
  parseFinalistsReveal,
  parseMatchIntroBanner,
  parseSoundFxTrigger,
  parseStatsCastTab,
  parseTournamentLedConfig,
  parseYouTubeCast,
  resolveEffectiveTournamentBannerUrl,
  resolveMatchIntroRemainingMs,
  resolvePlayingSquads,
  resolveTournamentCastMatchId,
  sanitizeHydratedAd,
  subscribeLedConfig,
  type ActiveAdTakeover,
  type AwardShowcaseEntry,
  type AwardsCastState,
  type ChampionCelebrationState,
  type CountdownCastState,
  type FinalistsRevealState,
  type LedDisplayConfig,
  type LedDisplayScale,
  type LedMatchBundle,
  type LedScreenType,
  type LedWheelBundle,
  type MatchIntroBannerState,
  type SoundFxTrigger,
  type StatsCastTab,
  type TournamentPointWithTeam,
  type TournamentStatsBundle,
  type YouTubeCastState,
} from '../services/publicDisplayService';
import type {
  Match,
  MatchDelivery,
  MatchEvent,
  OverlayLayout,
  Player,
  PlayerRole,
  Team,
  Tournament,
} from '../types/database';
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
  managedByCast?: boolean;
  embedded?: boolean;
  externalConfig?: Partial<LedDisplayConfig> | null;
  onAdAutoEnded?: () => void;
}

function normalizeTeamColor(hex: string | undefined | null, fallback = '#fbbf24'): string {
  const trimmed = (hex ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

async function withRequestTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string
): Promise<T> {
  let timerId: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = window.setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timerId !== undefined) window.clearTimeout(timerId);
  }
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
    const roundByNumber = new Map(progress.rounds.map((r) => [r.roundNumber, r]));

    const qualified: QualificationBoardItem[] = [];
    const eliminated: QualificationBoardItem[] = [];
    const contenders: QualificationBoardItem[] = [];

    for (const rec of Object.values(progress.teamStatusById)) {
      const s = ensureTeam(rec.team);
      const recordText = `${s.won}W - ${s.lost}L`;
      const curRound = roundByNumber.get(rec.lastRoundNumber);
      const hasAdvancedFromEarlierRound = rec.wins > 0 || rec.lastRoundNumber > 1;

      if (
        rec.status === 'champion' ||
        rec.status === 'qualified' ||
        rec.status === 'bye' ||
        (rec.status === 'paired' && hasAdvancedFromEarlierRound)
      ) {
        let badge = 'Qualified';
        if (rec.status === 'champion') {
          badge = 'Champion';
        } else if (rec.status === 'bye') {
          badge = 'Bye · Qualified';
        } else if (curRound?.stage === 'final') {
          badge = 'Finalist';
        } else if (curRound?.stage === 'semi_final') {
          badge = rec.status === 'qualified' ? 'Finalist' : 'Semi-Finalist';
        } else if (curRound?.stage === 'quarter_final') {
          badge = rec.status === 'qualified' ? 'Semi-Finalist' : 'Quarter-Finalist';
        } else if (rec.lastRoundNumber > 1) {
          badge = `Round ${rec.lastRoundNumber}`;
        }

        qualified.push({
          team: rec.team,
          status: 'qualified',
          badge,
          detail: curRound?.name && rec.status === 'paired'
            ? `${curRound.name} · ${recordText}`
            : rec.statusLabel || recordText,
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

function AdTakeoverOverlay({
  activeAd,
  onAutoEnd,
}: {
  activeAd: ActiveAdTakeover;
  onAutoEnd: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [lottieData, setLottieData] = useState<object | null>(null);
  const [videoMutedByAutoplay, setVideoMutedByAutoplay] = useState(false);
  const endedRef = useRef(false);
  const onAutoEndRef = useRef(onAutoEnd);
  onAutoEndRef.current = onAutoEnd;

  const isLottieJson =
    activeAd.mediaType === 'animation' &&
    (activeAd.mimeType === 'application/json' ||
      activeAd.mimeType === 'text/json' ||
      activeAd.publicUrl.toLowerCase().includes('.json'));

  useEffect(() => {
    endedRef.current = false;
  }, [activeAd.id, activeAd.startedAt]);

  // Lower stadium crowd sound to 0 while video ad plays, and restore when ad ends or closes
  useEffect(() => {
    setAdAudioSilenced(activeAd.mediaType === 'video');
    return () => {
      setAdAudioSilenced(false);
    };
  }, [activeAd.id, activeAd.mediaType, activeAd.startedAt]);

  useEffect(() => {
    if (activeAd.mediaType !== 'video') {
      setVideoMutedByAutoplay(false);
      return;
    }
    const videoEl = videoRef.current;
    if (!videoEl) return;
    let cancelled = false;
    setVideoMutedByAutoplay(false);
    videoEl.muted = false;
    videoEl.volume = 1;
    void videoEl.play().catch(() => {
      if (cancelled) return;
      videoEl.muted = true;
      setVideoMutedByAutoplay(true);
      void videoEl.play().catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [activeAd.id, activeAd.mediaType, activeAd.publicUrl, activeAd.startedAt]);

  const unmuteVideoNow = useCallback(() => {
    const videoEl = videoRef.current;
    if (videoEl && activeAd.mediaType === 'video') {
      videoEl.muted = false;
      videoEl.volume = 1;
      if (videoEl.paused) {
        void videoEl.play().catch(() => {});
      }
      setVideoMutedByAutoplay(false);
    }
    void unlockBroadcastAudio();
  }, [activeAd.mediaType]);

  useEffect(() => {
    if (!videoMutedByAutoplay) return;
    const onGesture = () => {
      unmuteVideoNow();
    };
    window.addEventListener('click', onGesture);
    window.addEventListener('touchend', onGesture);
    window.addEventListener('keydown', onGesture);
    return () => {
      window.removeEventListener('click', onGesture);
      window.removeEventListener('touchend', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [videoMutedByAutoplay, unmuteVideoNow]);

  useEffect(() => {
    if (!isLottieJson) {
      setLottieData(null);
      return;
    }
    let cancelled = false;
    setLottieData(null);
    void fetch(activeAd.publicUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json && typeof json === 'object') {
          setLottieData(json as object);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isLottieJson, activeAd.publicUrl]);

  const triggerAutoEnd = useCallback(() => {
    if (endedRef.current) return;
    endedRef.current = true;
    setAdAudioSilenced(false);
    onAutoEndRef.current();
  }, []);

  return (
    <div
      onClick={unmuteVideoNow}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-black"
      aria-live="off"
    >
      {activeAd.mediaType === 'video' ? (
        <>
          <video
            key={`${activeAd.id}-${activeAd.startedAt}`}
            ref={videoRef}
            src={activeAd.publicUrl}
            preload="auto"
            playsInline
            onEnded={triggerAutoEnd}
            onError={triggerAutoEnd}
            className="h-full w-full object-contain"
          />
          {videoMutedByAutoplay && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                unmuteVideoNow();
              }}
              className="fixed right-6 bottom-6 z-[90] inline-flex items-center gap-2 rounded-full border border-amber-300/75 bg-black/85 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-amber-300 shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md transition hover:scale-105 hover:bg-amber-400 hover:text-black"
            >
              <VolumeX className="h-4 w-4 animate-pulse" />
              Tap Anywhere to Unmute Video
            </button>
          )}
        </>
      ) : isLottieJson ? (
        lottieData ? (
          <LottieAnimation
            animationData={lottieData}
            loop
            autoplay
            className="h-full w-full"
          />
        ) : (
          <BatBallLoader size="md" label="" />
        )
      ) : (
        <img
          src={activeAd.publicUrl}
          alt={activeAd.title}
          className="h-full w-full object-contain"
        />
      )}
    </div>
  );
}

function FinalistsRevealOverlay({
  finalists,
  tournamentName,
  venue,
  brandLogoUrl,
  isP4,
}: {
  finalists: FinalistsRevealState;
  tournamentName: string;
  venue?: string;
  brandLogoUrl?: string;
  isP4: boolean;
}) {
  const colorA = normalizeTeamColor(finalists.teamAColor, '#fbbf24');
  const colorB = normalizeTeamColor(finalists.teamBColor, '#38bdf8');
  return (
    <div
      className={`animate-led-takeover fixed inset-0 z-[58] flex flex-col items-center justify-between overflow-hidden px-6 py-6 text-center text-white ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
      style={{
        backgroundImage: `radial-gradient(circle at 22% 50%, ${colorA}2c, transparent 48%), radial-gradient(circle at 78% 50%, ${colorB}2c, transparent 48%), radial-gradient(circle at 50% 15%, rgba(251,191,36,0.18), transparent 45%)`,
      }}
    >
      <div className="flex flex-col items-center gap-2 pt-2">
        <ShopStewardLogo customLogoUrl={brandLogoUrl} size="md" tone="light" />
        <div className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-8 py-1.5 font-broadcast text-lg font-black uppercase tracking-[0.26em] text-black sm:text-2xl">
          Grand Final Matchup Set · Finalists
        </div>
        <p className="font-broadcast text-xl font-bold uppercase tracking-widest text-slate-300 sm:text-2xl">
          {tournamentName}
        </p>
      </div>

      <div className="my-auto flex w-full max-w-6xl flex-col items-center justify-center gap-6 sm:flex-row sm:gap-10">
        <div
          className="flex w-full flex-1 flex-col items-center gap-4 rounded-2xl border-2 px-6 py-8 shadow-[0_0_48px_rgba(0,0,0,0.65)]"
          style={{
            borderColor: `${colorA}aa`,
            background: `linear-gradient(155deg, ${colorA}24, rgba(7,12,24,0.92))`,
          }}
        >
          <TeamCrest
            name={finalists.teamAName}
            shortCode={finalists.teamAShortCode}
            logoUrl={finalists.teamALogoUrl}
            primaryColor={finalists.teamAColor}
            size="lg"
          />
          <span className="rounded-md bg-white/10 px-3 py-0.5 font-broadcast text-xs font-extrabold uppercase tracking-[0.25em] text-amber-300">
            Finalist 1
          </span>
          <h2
            className="font-broadcast font-black uppercase leading-none tracking-tight text-white"
            style={{ fontSize: 'clamp(2.2rem, 4.6vw, 4.4rem)' }}
          >
            {finalists.teamAName}
          </h2>
        </div>

        <div className="hud-cut-both shrink-0 bg-gradient-to-r from-amber-300 to-amber-500 px-8 py-3 font-broadcast text-4xl font-black text-black shadow-[0_0_32px_rgba(251,191,36,0.45)] sm:text-5xl">
          VS
        </div>

        <div
          className="flex w-full flex-1 flex-col items-center gap-4 rounded-2xl border-2 px-6 py-8 shadow-[0_0_48px_rgba(0,0,0,0.65)]"
          style={{
            borderColor: `${colorB}aa`,
            background: `linear-gradient(155deg, ${colorB}24, rgba(7,12,24,0.92))`,
          }}
        >
          <TeamCrest
            name={finalists.teamBName}
            shortCode={finalists.teamBShortCode}
            logoUrl={finalists.teamBLogoUrl}
            primaryColor={finalists.teamBColor}
            size="lg"
          />
          <span className="rounded-md bg-white/10 px-3 py-0.5 font-broadcast text-xs font-extrabold uppercase tracking-[0.25em] text-sky-300">
            Finalist 2
          </span>
          <h2
            className="font-broadcast font-black uppercase leading-none tracking-tight text-white"
            style={{ fontSize: 'clamp(2.2rem, 4.6vw, 4.4rem)' }}
          >
            {finalists.teamBName}
          </h2>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pb-2 font-broadcast text-lg font-extrabold uppercase tracking-[0.2em] text-amber-300 sm:text-2xl">
        <span>Match {finalists.matchNumber} · Grand Final</span>
        {venue && <span className="text-slate-500">· {venue}</span>}
      </div>
    </div>
  );
}

function formatLineupRoleTag(role: PlayerRole): string {
  if (role === 'batsman') return 'BAT';
  if (role === 'bowler') return 'BOWL';
  if (role === 'all_rounder') return 'AR';
  if (role === 'wicket_keeper') return 'WK';
  return 'PLY';
}

function PlayingSquadTeamCard({
  teamName,
  teamShortCode,
  teamLogoUrl,
  teamColor,
  players,
  isTossWinner,
  isBattingFirst,
  isP4,
}: {
  teamName: string;
  teamShortCode: string;
  teamLogoUrl: string;
  teamColor: string;
  players: Player[];
  isTossWinner: boolean;
  isBattingFirst: boolean;
  isP4: boolean;
}) {
  const accent = normalizeTeamColor(teamColor, '#fbbf24');
  const useTwoColumns = players.length > 6;

  return (
    <div
      className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border-2 px-3 py-2.5 text-left shadow-[0_0_44px_rgba(0,0,0,0.65)] sm:px-4 sm:py-3 ${
        isP4 ? 'bg-black/95' : 'bg-[#070c18]/95'
      }`}
      style={{
        borderColor: isTossWinner ? '#fbbf24' : `${accent}bb`,
        background: `linear-gradient(160deg, ${accent}24, rgba(5,9,19,0.96) 52%)`,
      }}
    >
      {/* Team Card Header */}
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <TeamCrest
            name={teamName}
            shortCode={teamShortCode}
            logoUrl={teamLogoUrl}
            primaryColor={teamColor}
            size="sm"
          />
          <div className="min-w-0">
            <h3 className="truncate font-broadcast text-lg font-black uppercase leading-none tracking-wide text-white sm:text-2xl">
              {teamName}
            </h3>
            <p className="mt-0.5 font-broadcast text-[11px] font-bold uppercase tracking-[0.2em] text-slate-300 sm:text-xs">
              {teamShortCode} · {players.length} Players
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={`rounded-md px-2.5 py-0.5 font-broadcast text-[10px] font-black uppercase tracking-[0.18em] sm:text-xs ${
              isBattingFirst
                ? 'bg-amber-400 text-black'
                : 'bg-sky-400/90 text-black'
            }`}
          >
            {isBattingFirst ? 'Bat First' : 'Bowl First'}
          </span>
          {isTossWinner && (
            <span className="font-broadcast text-[10px] font-extrabold uppercase tracking-[0.16em] text-amber-300">
              Toss Winner
            </span>
          )}
        </div>
      </div>

      {/* Squad Rows */}
      {players.length === 0 ? (
        <div className="flex flex-1 items-center justify-center font-broadcast text-sm font-bold uppercase tracking-widest text-slate-400">
          Playing squad ready for toss play
        </div>
      ) : (
        <div
          className={`grid flex-1 content-start gap-1.5 sm:gap-2 ${
            useTwoColumns ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {players.map((player, idx) => {
            const roleTag = formatLineupRoleTag(player.role);
            const showWkBadge = player.is_wicket_keeper || player.role === 'wicket_keeper';
            return (
              <div
                key={player.id}
                className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 sm:px-3 sm:py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-broadcast text-xs font-black tabular-nums text-black sm:h-7 sm:w-7 sm:text-sm"
                    style={{ backgroundColor: accent }}
                  >
                    {idx + 1}
                  </span>
                  {player.photo_url ? (
                    <img
                      src={player.photo_url}
                      alt={player.full_name}
                      className="h-6 w-6 shrink-0 rounded-full border border-white/20 object-cover sm:h-7 sm:w-7"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <p className="truncate font-broadcast text-sm font-extrabold uppercase leading-tight tracking-wide text-white sm:text-base">
                      {player.full_name}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {player.jersey_number !== null && player.jersey_number !== undefined && (
                    <span className="hidden rounded bg-white/10 px-1.5 py-0.5 font-broadcast text-[10px] font-bold tabular-nums text-slate-300 lg:inline-block">
                      #{player.jersey_number}
                    </span>
                  )}
                  {player.is_captain && (
                    <span className="rounded bg-amber-400 px-1.5 py-0.5 font-broadcast text-[10px] font-black uppercase text-black sm:text-[11px]">
                      C
                    </span>
                  )}
                  {showWkBadge && (
                    <span className="rounded bg-sky-400 px-1.5 py-0.5 font-broadcast text-[10px] font-black uppercase text-black sm:text-[11px]">
                      WK
                    </span>
                  )}
                  {!showWkBadge && (
                    <span className="rounded border border-white/15 bg-black/40 px-1.5 py-0.5 font-broadcast text-[10px] font-bold uppercase tracking-wider text-slate-300">
                      {roleTag}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MatchIntroBannerOverlay({
  banner,
  tournament,
  match,
  playersById,
  phase = 'toss',
  brandLogoUrl,
  isP4,
}: {
  banner: MatchIntroBannerState;
  tournament: Tournament;
  match: Match;
  playersById: Record<string, Player>;
  phase?: 'toss' | 'lineups';
  brandLogoUrl?: string;
  isP4: boolean;
}) {
  const colorA = normalizeTeamColor(banner.teamAColor, '#fbbf24');
  const colorB = normalizeTeamColor(banner.teamBColor, '#38bdf8');
  const isTeamATossWinner = banner.tossWinnerTeamId === banner.teamAId;
  const isBatDecision = banner.tossDecision === 'bat';

  if (phase === 'lineups') {
    const squads = resolvePlayingSquads({
      match,
      tournamentPlayersPerSide: tournament.players_per_side,
      playersById,
    });
    const isTeamABattingFirst = match.batting_first_team_id
      ? match.batting_first_team_id === banner.teamAId
      : isTeamATossWinner
        ? isBatDecision
        : !isBatDecision;

    return (
      <div
        className={`fixed inset-0 z-[56] flex flex-col justify-between overflow-hidden px-3 py-3 text-center text-white sm:px-6 sm:py-4 ${
          isP4 ? 'bg-black' : 'bg-[#040812]'
        }`}
        style={{
          backgroundImage: `radial-gradient(circle at 16% 52%, ${colorA}2b, transparent 46%), radial-gradient(circle at 84% 52%, ${colorB}2b, transparent 46%), radial-gradient(circle at 50% 8%, rgba(251,191,36,0.16), transparent 40%)`,
        }}
      >
        {/* Top Broadcast Header */}
        <div className="relative z-10 flex flex-col items-center gap-1.5">
          <div className="flex w-full max-w-7xl items-center justify-between gap-3">
            <div className="hidden items-center sm:flex">
              <ShopStewardLogo customLogoUrl={brandLogoUrl} size="md" tone="light" />
            </div>
            <div className="mx-auto flex flex-col items-center gap-1">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="rounded-md border border-white/15 bg-white/10 px-3 py-0.5 font-broadcast text-xs font-extrabold uppercase tracking-[0.2em] text-amber-200 sm:text-sm">
                  Match {banner.matchNumber} · {banner.stageLabel} · {banner.oversPerInnings} Overs
                </span>
                <span className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-6 py-0.5 font-broadcast text-base font-black uppercase tracking-[0.24em] text-black shadow-[0_0_24px_rgba(251,191,36,0.38)] sm:text-xl">
                  {squads.squadLabel}
                </span>
              </div>
              <p className="font-broadcast text-sm font-extrabold uppercase tracking-[0.18em] text-slate-200 sm:text-xl">
                {tournament.name}
              </p>
            </div>
            <div className="hidden min-w-[140px] justify-end sm:flex">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/45 bg-emerald-500/15 px-3 py-1 font-broadcast text-xs font-black uppercase tracking-[0.18em] text-emerald-300">
                Ready For Play
              </span>
            </div>
          </div>
        </div>

        {/* Center Section: Both Teams' Playing Lineups */}
        <div className="relative z-10 mx-auto my-2 grid min-h-0 w-full max-w-7xl flex-1 grid-cols-1 gap-3 sm:my-3 sm:grid-cols-2 sm:gap-5">
          <PlayingSquadTeamCard
            teamName={banner.teamAName}
            teamShortCode={banner.teamAShortCode}
            teamLogoUrl={banner.teamALogoUrl}
            teamColor={banner.teamAColor}
            players={squads.teamAPlayers}
            isTossWinner={isTeamATossWinner}
            isBattingFirst={isTeamABattingFirst}
            isP4={isP4}
          />
          <PlayingSquadTeamCard
            teamName={banner.teamBName}
            teamShortCode={banner.teamBShortCode}
            teamLogoUrl={banner.teamBLogoUrl}
            teamColor={banner.teamBColor}
            players={squads.teamBPlayers}
            isTossWinner={!isTeamATossWinner}
            isBattingFirst={!isTeamABattingFirst}
            isP4={isP4}
          />
        </div>

        {/* Bottom Toss & Lineup Status Strip */}
        <div className="relative z-10 mx-auto w-full max-w-7xl">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-xl border border-amber-400/45 bg-[#0b1222]/95 px-4 py-2 font-broadcast text-xs font-extrabold uppercase tracking-[0.16em] text-slate-200 sm:text-sm">
            <span className="inline-flex items-center gap-1.5 text-amber-300">
              <Trophy className="h-3.5 w-3.5" />
              {banner.tossWinnerName} Won Toss &amp; Opted To {isBatDecision ? 'Bat' : 'Bowl'}
            </span>
            {banner.battingFirstTeamName && banner.bowlingFirstTeamName && (
              <span className="text-slate-300">
                Batting: <span className="text-white">{banner.battingFirstTeamName}</span> · Bowling:{' '}
                <span className="text-white">{banner.bowlingFirstTeamName}</span>
              </span>
            )}
            {banner.venue && <span className="text-slate-400">{banner.venue}</span>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-[56] flex flex-col items-center justify-between overflow-hidden px-4 py-4 text-center text-white sm:px-8 sm:py-6 ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
      style={{
        backgroundImage: `radial-gradient(circle at 18% 48%, ${colorA}33, transparent 46%), radial-gradient(circle at 82% 48%, ${colorB}33, transparent 46%), radial-gradient(circle at 50% 18%, rgba(251,191,36,0.18), transparent 44%)`,
      }}
    >
      {/* Expanding stadium shockwave rings & kinetic speed lines */}
      <div
        aria-hidden="true"
        className="animate-stinger-ring pointer-events-none absolute top-1/2 left-1/2 h-[48vw] w-[48vw] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-400/25"
      />
      <div
        aria-hidden="true"
        className="animate-stinger-ring pointer-events-none absolute top-1/2 left-1/2 h-[32vw] w-[32vw] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-400/25"
        style={{ animationDelay: '0.6s' }}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 600"
        preserveAspectRatio="none"
        className="animate-stinger-lines pointer-events-none absolute inset-0 h-full w-full opacity-35"
      >
        <line x1="-100" y1="88" x2="1300" y2="88" stroke="rgba(251,191,36,0.22)" strokeWidth="4" />
        <line x1="-100" y1="512" x2="1300" y2="512" stroke="rgba(56,189,248,0.22)" strokeWidth="4" />
      </svg>

      {/* Top Section: Brand Logo + Tournament & Match Pill */}
      <div className="relative z-10 flex flex-col items-center gap-2 pt-1">
        <div className="animate-logo-hero">
          <ShopStewardLogo customLogoUrl={brandLogoUrl} size="hero" tone="light" />
        </div>
        <div className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-8 py-1.5 font-broadcast text-base font-black uppercase tracking-[0.24em] text-black shadow-[0_0_28px_rgba(251,191,36,0.35)] sm:text-xl">
          Match {banner.matchNumber} · {banner.stageLabel} · {banner.oversPerInnings} Overs
        </div>
        <p className="font-broadcast text-xl font-extrabold uppercase tracking-[0.18em] text-slate-200 sm:text-3xl">
          {tournament.name}
        </p>
      </div>

      {/* Center Section: Who vs Who Showcase */}
      <div className="relative z-10 my-auto flex w-full max-w-6xl flex-col items-center justify-center gap-4 sm:flex-row sm:gap-8">
        {/* Team A Card */}
        <div
          className="animate-versus-left relative flex w-full flex-1 flex-col items-center gap-3 overflow-hidden rounded-2xl border-2 px-5 py-5 shadow-[0_0_50px_rgba(0,0,0,0.65)] sm:py-7"
          style={{
            borderColor: isTeamATossWinner ? '#fbbf24' : `${colorA}bb`,
            background: `linear-gradient(155deg, ${colorA}28, rgba(7,12,24,0.94))`,
          }}
        >
          <div
            aria-hidden="true"
            className="animate-hud-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
          />
          <TeamCrest
            name={banner.teamAName}
            shortCode={banner.teamAShortCode}
            logoUrl={banner.teamALogoUrl}
            primaryColor={banner.teamAColor}
            size="lg"
          />
          <div className="relative z-10 flex flex-col items-center gap-1.5">
            <span
              className={`rounded-md px-3 py-0.5 font-broadcast text-xs font-black uppercase tracking-[0.22em] ${
                isTeamATossWinner
                  ? 'bg-amber-400 text-black'
                  : 'bg-white/10 text-slate-300'
              }`}
            >
              {isTeamATossWinner ? 'Toss Winner' : banner.teamAShortCode}
            </span>
            <h2
              className="font-broadcast font-black uppercase leading-none tracking-tight text-white"
              style={{ fontSize: 'clamp(2rem, 4.4vw, 4.1rem)' }}
            >
              {banner.teamAName}
            </h2>
          </div>
        </div>

        {/* Center VS Badge */}
        <div className="animate-vs-clash relative z-10 flex shrink-0 flex-col items-center justify-center">
          <div className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-8 py-3 font-broadcast text-4xl font-black tracking-widest text-black shadow-[0_0_38px_rgba(251,191,36,0.5)] sm:text-5xl">
            VS
          </div>
        </div>

        {/* Team B Card */}
        <div
          className="animate-versus-right relative flex w-full flex-1 flex-col items-center gap-3 overflow-hidden rounded-2xl border-2 px-5 py-5 shadow-[0_0_50px_rgba(0,0,0,0.65)] sm:py-7"
          style={{
            borderColor: !isTeamATossWinner ? '#fbbf24' : `${colorB}bb`,
            background: `linear-gradient(155deg, ${colorB}28, rgba(7,12,24,0.94))`,
          }}
        >
          <div
            aria-hidden="true"
            className="animate-hud-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
          />
          <TeamCrest
            name={banner.teamBName}
            shortCode={banner.teamBShortCode}
            logoUrl={banner.teamBLogoUrl}
            primaryColor={banner.teamBColor}
            size="lg"
          />
          <div className="relative z-10 flex flex-col items-center gap-1.5">
            <span
              className={`rounded-md px-3 py-0.5 font-broadcast text-xs font-black uppercase tracking-[0.22em] ${
                !isTeamATossWinner
                  ? 'bg-amber-400 text-black'
                  : 'bg-white/10 text-slate-300'
              }`}
            >
              {!isTeamATossWinner ? 'Toss Winner' : banner.teamBShortCode}
            </span>
            <h2
              className="font-broadcast font-black uppercase leading-none tracking-tight text-white"
              style={{ fontSize: 'clamp(2rem, 4.4vw, 4.1rem)' }}
            >
              {banner.teamBName}
            </h2>
          </div>
        </div>
      </div>

      {/* Bottom Section: Animated Toss Winner & Bat / Bowl Decision Banner */}
      <div className="animate-toss-reveal relative z-10 w-full max-w-5xl pb-1">
        <div className="relative overflow-hidden rounded-2xl border-2 border-amber-400/75 bg-gradient-to-r from-amber-500/20 via-[#0c1424]/95 to-sky-500/20 px-6 py-4 shadow-[0_0_44px_rgba(251,191,36,0.22)]">
          <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-5">
            <span className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-3.5 py-1 font-broadcast text-sm font-black uppercase tracking-[0.2em] text-black sm:text-base">
              <Trophy className="h-4 w-4" />
              Toss Report
            </span>
            <p
              className="font-broadcast font-black uppercase leading-tight tracking-wide text-white"
              style={{ fontSize: 'clamp(1.45rem, 3.2vw, 2.75rem)' }}
            >
              <span className="text-amber-300">{banner.tossWinnerName}</span> WON THE TOSS &amp; OPTED TO{' '}
              <span
                className={`inline-block rounded-lg px-3 py-0.5 font-black ${
                  isBatDecision
                    ? 'bg-gradient-to-r from-amber-300 to-amber-500 text-black'
                    : 'bg-gradient-to-r from-sky-300 to-sky-500 text-black'
                }`}
              >
                {isBatDecision ? 'BAT FIRST' : 'BOWL FIRST'}
              </span>
            </p>
          </div>
          <p className="mt-1.5 font-broadcast text-sm font-bold uppercase tracking-[0.2em] text-slate-300 sm:text-base">
            {banner.battingFirstTeamName && banner.bowlingFirstTeamName
              ? `Batting: ${banner.battingFirstTeamName} · Bowling: ${banner.bowlingFirstTeamName}`
              : ''}
            {banner.venue ? ` · ${banner.venue}` : ''}
          </p>
        </div>
      </div>
    </div>
  );
}

function ChampionCelebrationOverlay({
  celebration,
  tournamentName,
  brandLogoUrl,
}: {
  celebration: ChampionCelebrationState;
  tournamentName: string;
  brandLogoUrl?: string;
}) {
  const teamColor = normalizeTeamColor(celebration.teamColor, '#fbbf24');
  return (
    <div
      className="animate-led-takeover fixed inset-0 z-[65] flex flex-col items-center justify-center overflow-hidden px-6 py-6 text-center text-white"
      style={{
        background: `radial-gradient(circle at 50% 42%, #fde047 0%, #d97706 32%, ${teamColor}44 58%, #04070f 100%)`,
      }}
    >
      <div
        aria-hidden="true"
        className="animate-stinger-ring pointer-events-none absolute h-[52vw] w-[52vw] rounded-full border-4 border-amber-300/35"
      />
      <div
        aria-hidden="true"
        className="animate-stinger-ring pointer-events-none absolute h-[34vw] w-[34vw] rounded-full border-4 border-white/25"
        style={{ animationDelay: '0.45s' }}
      />

      <div className="animate-logo-hero relative z-10 mb-3">
        <ShopStewardLogo customLogoUrl={brandLogoUrl} size="md" tone="light" />
      </div>

      <div className="hud-cut-both relative z-10 mb-4 inline-flex items-center gap-2.5 bg-black px-8 py-1.5 font-broadcast text-xl font-black uppercase tracking-[0.26em] text-amber-300 shadow-[0_0_28px_rgba(0,0,0,0.5)] sm:text-3xl">
        <Trophy className="h-7 w-7 text-amber-400" />
        {tournamentName} · Champions!
      </div>

      <div className="animate-giant-digit relative z-10 my-2 flex flex-col items-center gap-4">
        <div
          className="rounded-3xl border-4 border-amber-300/80 bg-black/50 p-5 shadow-[0_0_64px_rgba(251,191,36,0.55)]"
          style={{
            boxShadow: `0 0 70px ${teamColor}66`,
          }}
        >
          <TeamCrest
            name={celebration.teamName}
            shortCode={celebration.teamShortCode}
            logoUrl={celebration.teamLogoUrl}
            primaryColor={celebration.teamColor}
            size="lg"
          />
        </div>
        <h1
          className="font-broadcast font-black uppercase leading-none tracking-tight text-white drop-shadow-[0_12px_36px_rgba(0,0,0,0.85)]"
          style={{ fontSize: 'clamp(3.2rem, 8.8vw, 7.8rem)' }}
        >
          {celebration.teamName}
        </h1>
      </div>

      <p
        className="relative z-10 mt-2 max-w-5xl font-broadcast font-extrabold uppercase tracking-wide text-amber-100 drop-shadow-[0_4px_16px_rgba(0,0,0,0.8)]"
        style={{ fontSize: 'clamp(1.4rem, 3.3vw, 2.75rem)' }}
      >
        {celebration.resultSummary}
      </p>

      {celebration.playerOfMatchName && (
        <div className="hud-cut-both relative z-10 mt-5 inline-flex items-center gap-3 bg-gradient-to-r from-amber-300 to-amber-500 px-7 py-2.5 text-black shadow-[0_0_32px_rgba(251,191,36,0.45)]">
          <Award className="h-7 w-7 shrink-0" />
          <div className="text-left">
            <p className="font-broadcast text-[11px] font-black uppercase tracking-[0.2em]">
              Final Player of the Match
            </p>
            <p className="font-broadcast text-2xl font-black uppercase leading-none">
              {celebration.playerOfMatchName}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusCastOverlay({
  tournament,
  enrolledTeams,
  matches,
  standings,
  isP4,
}: {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
  standings: TournamentPointWithTeam[];
  isP4: boolean;
}) {
  const isKnockout = isKnockoutTournament(tournament);
  const qualBoard = useMemo(
    () =>
      buildQualificationBoard({
        tournament,
        enrolledTeams,
        matches,
        standings,
        isKnockout,
      }),
    [tournament, enrolledTeams, matches, standings, isKnockout]
  );

  return (
    <div
      className={`fixed inset-0 z-[60] flex flex-col justify-between overflow-y-auto px-4 py-4 text-white sm:px-8 sm:py-5 ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="hud-cut-right bg-gradient-to-r from-amber-300 to-amber-500 px-4 py-1 font-broadcast text-sm font-black uppercase tracking-widest text-black sm:text-lg">
            TOURNAMENT STATUS
          </div>
          <h2 className="flex items-center gap-2.5 font-broadcast text-2xl font-extrabold uppercase tracking-wide text-amber-400 sm:text-4xl">
            <Trophy className="h-7 w-7" />
            {tournament.name}
          </h2>
        </div>
        <span className="font-broadcast text-lg font-bold uppercase tracking-wider text-slate-300 sm:text-xl">
          {tournament.season || (isKnockout ? 'Knockout Bracket' : 'Points Table')}
        </span>
      </header>

      <main className="my-auto flex flex-1 flex-col justify-center gap-4 py-4">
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
                <p className="font-broadcast text-3xl font-black uppercase leading-none text-white sm:text-4xl">
                  {qualBoard.championTeam.name}
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-amber-400 px-4 py-1 font-broadcast text-xl font-black uppercase text-black">
              Champion
            </span>
          </div>
        )}

        {!isKnockout && standings.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b1220]">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 font-broadcast text-sm font-black uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-2.5">#</th>
                  <th className="px-4 py-2.5">Team</th>
                  <th className="px-3 py-2.5 text-right">M</th>
                  <th className="px-3 py-2.5 text-right">W</th>
                  <th className="px-3 py-2.5 text-right">L</th>
                  <th className="px-4 py-2.5 text-right text-amber-400">Pts</th>
                  <th className="px-4 py-2.5 text-right">NRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-broadcast text-xl">
                {standings.slice(0, 8).map((row, idx) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2 font-mono-num text-base text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-3">
                        <TeamCrest
                          name={row.team.name}
                          shortCode={row.team.short_code}
                          logoUrl={row.team.logo_url}
                          primaryColor={row.team.primary_color}
                          size="sm"
                        />
                        <span className="font-extrabold uppercase text-white">{row.team.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num">{row.matches_played}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-emerald-300">{row.won}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-red-300">{row.lost}</td>
                    <td className="px-4 py-2 text-right font-mono-num font-black text-amber-400">
                      {row.points}
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num text-sky-300">
                      {Number(row.net_run_rate) >= 0 ? '+' : ''}
                      {Number(row.net_run_rate).toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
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
                <p className="py-8 text-center font-broadcast text-xl uppercase text-slate-400">
                  No teams qualified yet
                </p>
              ) : (
                qualBoard.qualified.map((item) => (
                  <div
                    key={item.team.id}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5"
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
                        <p className="truncate font-broadcast text-2xl font-extrabold uppercase text-white sm:text-3xl">
                          {item.team.name}
                        </p>
                        <p className="font-mono-num text-xs font-bold text-emerald-200/80 sm:text-sm">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg border border-emerald-400/50 bg-emerald-500/25 px-3.5 py-1 font-broadcast text-base font-black uppercase text-emerald-200 sm:text-lg">
                      {item.badge}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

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
                <p className="py-8 text-center font-broadcast text-xl uppercase text-slate-400">
                  No teams eliminated yet
                </p>
              ) : (
                qualBoard.eliminated.map((item) => (
                  <div
                    key={item.team.id}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 opacity-90"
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
                        <p className="truncate font-broadcast text-2xl font-extrabold uppercase text-slate-200 line-through sm:text-3xl">
                          {item.team.name}
                        </p>
                        <p className="font-mono-num text-xs font-bold text-red-200/75 sm:text-sm">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg border border-red-400/50 bg-red-500/25 px-3.5 py-1 font-broadcast text-base font-black uppercase text-red-200 sm:text-lg">
                      {item.badge}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {qualBoard.contenders.length > 0 && (
          <section className="rounded-xl border border-slate-800 bg-[#0b1220] px-4 py-3">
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

      <footer className="flex items-center justify-between border-t border-slate-800 pt-2 font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
        <span>{tournament.location || 'Live Tournament Status'}</span>
        <span>{tournament.organizer_name || 'Shop Steward Cricket'}</span>
      </footer>
    </div>
  );
}

function TournamentBannerOverlay({
  bannerUrl,
  tournamentName,
  seasonOrLocation,
  brandLogoUrl,
  isP4,
}: {
  bannerUrl: string;
  tournamentName: string;
  seasonOrLocation?: string;
  brandLogoUrl?: string;
  isP4: boolean;
}) {
  return (
    <div
      className={`animate-banner-reveal fixed inset-0 z-[54] flex items-center justify-center overflow-hidden ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(circle at 50% 45%, rgba(251,191,36,0.16), transparent 64%)',
      }}
    >
      {bannerUrl ? (
        <img
          src={bannerUrl}
          alt={`${tournamentName} Tournament Banner`}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex max-w-4xl flex-col items-center gap-6 px-8 text-center text-white">
          <ShopStewardLogo customLogoUrl={brandLogoUrl || undefined} size="hero" tone="light" />
          <div className="hud-cut-both bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-8 py-2 font-broadcast text-lg font-black uppercase tracking-[0.25em] text-black sm:text-2xl">
            Tournament Home Screen
          </div>
          <h2 className="font-broadcast text-4xl font-black uppercase tracking-wide text-white sm:text-6xl">
            {tournamentName}
          </h2>
          {seasonOrLocation && (
            <p className="font-broadcast text-lg font-bold uppercase tracking-[0.2em] text-slate-300 sm:text-2xl">
              {seasonOrLocation}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function StatsCastOverlay({
  tournament,
  tab,
  isP4,
}: {
  tournament: Tournament;
  tab: StatsCastTab;
  isP4: boolean;
}) {
  const [stats, setStats] = useState<TournamentStatsBundle | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const pull = async () => {
      try {
        const res = await loadTournamentStats(tournament.id);
        if (active) setStats(res);
      } catch {
        // retain last loaded stats on transient poll issues
      } finally {
        if (active) setLoading(false);
      }
    };
    void pull();
    const timer = window.setInterval(() => {
      void pull();
    }, 12_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [tournament.id]);

  const isKnockout = isKnockoutTournament(stats?.tournament ?? tournament);
  const badgeTitle =
    tab === 'points'
      ? isKnockout
        ? 'KNOCKOUT BRACKET'
        : 'POINTS TABLE'
      : tab === 'batting'
        ? 'BATTING LEADERS'
        : tab === 'bowling'
          ? 'BOWLING LEADERS'
          : 'PLAYER OF THE MATCH';

  return (
    <div
      className={`fixed inset-0 z-[61] flex flex-col justify-between overflow-y-auto px-4 py-4 text-white sm:px-8 sm:py-5 ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="hud-cut-right bg-gradient-to-r from-amber-300 to-amber-500 px-4 py-1 font-broadcast text-sm font-black uppercase tracking-widest text-black sm:text-lg">
            {badgeTitle}
          </div>
          <h2 className="flex items-center gap-2.5 font-broadcast text-2xl font-extrabold uppercase tracking-wide text-amber-400 sm:text-4xl">
            <Trophy className="h-7 w-7 shrink-0" />
            {tournament.name}
          </h2>
        </div>
        <span className="font-broadcast text-lg font-bold uppercase tracking-wider text-slate-300 sm:text-xl">
          {tournament.season || tournament.match_format}
        </span>
      </header>

      <main className="my-auto flex flex-1 flex-col justify-center gap-4 py-4">
        {loading && !stats ? (
          <div className="flex items-center justify-center py-12">
            <BatBallLoader size="md" label="Loading Tournament Stats" />
          </div>
        ) : !stats ? null : tab === 'points' ? (
          isKnockout ? (
            <KnockoutBracketView
              tournament={stats.tournament}
              enrolledTeams={stats.tournamentTeams}
              matches={stats.tournamentMatches}
              ledMode
              isP4={isP4}
            />
          ) : (
            <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b1220]">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/80 font-broadcast text-sm font-black uppercase tracking-wider text-slate-400 sm:text-base">
                    <th className="px-4 py-2.5">#</th>
                    <th className="px-4 py-2.5">Team</th>
                    <th className="px-3 py-2.5 text-right">M</th>
                    <th className="px-3 py-2.5 text-right">W</th>
                    <th className="px-3 py-2.5 text-right">L</th>
                    <th className="px-3 py-2.5 text-right">T</th>
                    <th className="px-4 py-2.5 text-right text-amber-400">Pts</th>
                    <th className="px-4 py-2.5 text-right">NRR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 font-broadcast text-xl sm:text-2xl">
                  {stats.standings.slice(0, 10).map((row, idx) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2.5 font-mono-num text-base text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <TeamCrest
                            name={row.team.name}
                            shortCode={row.team.short_code}
                            logoUrl={row.team.logo_url}
                            primaryColor={row.team.primary_color}
                            size="sm"
                          />
                          <span className="font-extrabold uppercase text-white">
                            {row.team.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {row.matches_played}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num text-emerald-300">
                        {row.won}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num text-red-300">
                        {row.lost}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">
                        {row.tied}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num font-black text-amber-400">
                        {row.points}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-sky-300">
                        {Number(row.net_run_rate) >= 0 ? '+' : ''}
                        {Number(row.net_run_rate).toFixed(3)}
                      </td>
                    </tr>
                  ))}
                  {stats.standings.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-lg uppercase text-slate-400">
                        Standings will appear as matches complete.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
          )
        ) : tab === 'batting' ? (
          <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b1220]">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 font-broadcast text-sm font-black uppercase tracking-wider text-slate-400 sm:text-base">
                  <th className="px-4 py-2.5">#</th>
                  <th className="px-4 py-2.5">Batter</th>
                  <th className="px-3 py-2.5 text-right">Inns</th>
                  <th className="px-3 py-2.5 text-right text-amber-400">Runs</th>
                  <th className="px-3 py-2.5 text-right">HS</th>
                  <th className="px-3 py-2.5 text-right">Avg</th>
                  <th className="px-3 py-2.5 text-right">SR</th>
                  <th className="px-3 py-2.5 text-right">4s</th>
                  <th className="px-4 py-2.5 text-right">6s</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-broadcast text-xl sm:text-2xl">
                {stats.battingLeaders.slice(0, 10).map((row, idx) => (
                  <tr key={row.player.id}>
                    <td
                      className={`px-4 py-2.5 font-mono-num text-lg font-black ${
                        idx === 0 ? 'text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {idx + 1}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <TeamCrest
                          name={row.team.name}
                          shortCode={row.team.short_code}
                          logoUrl={row.team.logo_url}
                          primaryColor={row.team.primary_color}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-extrabold uppercase text-white">
                            {row.player.full_name}
                          </p>
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                            {row.team.short_code}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">
                      {row.innings}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-black text-amber-400">
                      {row.runs}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-200">
                      {row.highestScore}
                      {row.highestNotOut ? '*' : ''}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">
                      {row.average.toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-sky-300">
                      {row.strikeRate.toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-200">
                      {row.fours}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-amber-300">
                      {row.sixes}
                    </td>
                  </tr>
                ))}
                {stats.battingLeaders.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-lg uppercase text-slate-400">
                      No batting leaders recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        ) : tab === 'bowling' ? (
          <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b1220]">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 font-broadcast text-sm font-black uppercase tracking-wider text-slate-400 sm:text-base">
                  <th className="px-4 py-2.5">#</th>
                  <th className="px-4 py-2.5">Bowler</th>
                  <th className="px-3 py-2.5 text-right">Ov</th>
                  <th className="px-3 py-2.5 text-right">M</th>
                  <th className="px-3 py-2.5 text-right">Runs</th>
                  <th className="px-3 py-2.5 text-right text-amber-400">Wkts</th>
                  <th className="px-3 py-2.5 text-right">Best</th>
                  <th className="px-4 py-2.5 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-broadcast text-xl sm:text-2xl">
                {stats.bowlingLeaders.slice(0, 10).map((row, idx) => (
                  <tr key={row.player.id}>
                    <td
                      className={`px-4 py-2.5 font-mono-num text-lg font-black ${
                        idx === 0 ? 'text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {idx + 1}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <TeamCrest
                          name={row.team.name}
                          shortCode={row.team.short_code}
                          logoUrl={row.team.logo_url}
                          primaryColor={row.team.primary_color}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-extrabold uppercase text-white">
                            {row.player.full_name}
                          </p>
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                            {row.team.short_code}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-200">
                      {row.oversDisplay}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">
                      {row.maidens}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">
                      {row.runsConceded}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-black text-amber-400">
                      {row.wickets}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-amber-300">
                      {row.bestWickets}/{row.bestRuns}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-sky-300">
                      {row.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
                {stats.bowlingLeaders.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-lg uppercase text-slate-400">
                      No bowling leaders recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        ) : (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {stats.potmAwards.map((award) => (
              <div
                key={award.matchId}
                className="flex items-center gap-4 rounded-xl border border-amber-400/35 bg-[#0b1220] p-5"
              >
                <TeamCrest
                  name={award.team.name}
                  shortCode={award.team.short_code}
                  logoUrl={award.team.logo_url}
                  primaryColor={award.team.primary_color}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                    <Award className="h-4 w-4 text-amber-400" />
                    <span>
                      Match {award.matchNumber} · {award.stage.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-broadcast text-2xl font-black uppercase text-white sm:text-3xl">
                    {award.player.full_name}
                  </p>
                  <p className="font-broadcast text-sm font-extrabold uppercase tracking-wider text-amber-400">
                    {award.team.name}
                  </p>
                  {award.resultSummary && (
                    <p className="mt-1 line-clamp-2 text-xs text-slate-300">
                      {award.resultSummary}
                    </p>
                  )}
                </div>
              </div>
            ))}
            {stats.potmAwards.length === 0 && (
              <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-12 text-center sm:col-span-2 lg:col-span-3">
                <Trophy className="mx-auto h-10 w-10 text-slate-600" />
                <p className="mt-2 font-broadcast text-xl uppercase text-slate-400">
                  Player of the Match honors appear as matches finish.
                </p>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="flex items-center justify-between border-t border-slate-800 pt-2 font-broadcast text-xs font-bold uppercase tracking-widest text-slate-400 sm:text-sm">
        <span>{tournament.location || 'Live Tournament Statistics'}</span>
        <span>{tournament.organizer_name || 'Shop Steward Cricket'}</span>
      </footer>
    </div>
  );
}

function getAwardVisualTheme(kind: AwardsCastState['kind']) {
  switch (kind) {
    case 'orange_cap':
      return {
        badge: 'ORANGE CAP · LEADING RUN SCORER',
        accent: '#fb923c',
        borderClass: 'border-orange-400/55',
        badgeBgClass: 'from-orange-400 to-amber-500 text-black',
        statTextClass: 'text-orange-300',
        glowStyle: 'radial-gradient(circle at 50% 42%, rgba(251,146,60,0.34), transparent 65%)',
      };
    case 'purple_cap':
      return {
        badge: 'PURPLE CAP · LEADING WICKET TAKER',
        accent: '#c084fc',
        borderClass: 'border-purple-400/55',
        badgeBgClass: 'from-purple-400 to-fuchsia-500 text-black',
        statTextClass: 'text-purple-300',
        glowStyle: 'radial-gradient(circle at 50% 42%, rgba(192,132,252,0.34), transparent 65%)',
      };
    case 'motm':
      return {
        badge: 'MAN OF THE MATCH',
        accent: '#fbbf24',
        borderClass: 'border-amber-400/55',
        badgeBgClass: 'from-amber-300 to-amber-500 text-black',
        statTextClass: 'text-amber-300',
        glowStyle: 'radial-gradient(circle at 50% 42%, rgba(251,191,36,0.32), transparent 65%)',
      };
    case 'tournament_awards':
      return {
        badge: 'TOURNAMENT HONORS PODIUM',
        accent: '#fbbf24',
        borderClass: 'border-amber-400/55',
        badgeBgClass: 'from-amber-300 via-yellow-400 to-amber-500 text-black',
        statTextClass: 'text-amber-300',
        glowStyle: 'radial-gradient(circle at 50% 40%, rgba(251,191,36,0.28), transparent 68%)',
      };
    case 'man_of_series':
    default:
      return {
        badge: 'MAN OF THE SERIES · MVP',
        accent: '#fbbf24',
        borderClass: 'border-amber-400/60',
        badgeBgClass: 'from-amber-300 via-yellow-400 to-orange-400 text-black',
        statTextClass: 'text-amber-300',
        glowStyle: 'radial-gradient(circle at 50% 42%, rgba(251,191,36,0.38), transparent 65%)',
      };
  }
}

function AwardSpotlightCard({
  entry,
  label,
  accentClass,
  borderClass,
  icon,
}: {
  entry: AwardShowcaseEntry;
  label: string;
  accentClass: string;
  borderClass: string;
  icon: React.ReactNode;
}) {
  return (
    <div
      className={`animate-winner-pop flex flex-col items-center justify-between gap-4 rounded-2xl border-2 ${borderClass} bg-[#091120]/95 p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.75)]`}
    >
      <div className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-1 font-broadcast text-sm font-black uppercase tracking-widest text-white">
        {icon}
        <span>{label}</span>
      </div>
      <div className="flex flex-col items-center gap-3">
        <TeamCrest
          name={entry.teamName}
          shortCode={entry.teamShortCode}
          logoUrl={entry.teamLogoUrl}
          primaryColor={entry.teamColor}
          size="xl"
        />
        <div>
          <p className="font-broadcast text-3xl font-black uppercase leading-none text-white sm:text-4xl">
            {entry.playerName}
          </p>
          <p className="mt-1.5 font-broadcast text-base font-bold uppercase tracking-wider text-slate-300">
            {entry.teamName}
          </p>
        </div>
      </div>
      <div className="w-full rounded-xl border border-white/10 bg-black/50 px-4 py-3">
        <p className={`font-broadcast text-3xl font-black uppercase ${accentClass}`}>
          {entry.headlineStat}
        </p>
        {entry.subStat && (
          <p className="mt-1 font-broadcast text-sm font-bold uppercase tracking-wider text-slate-300">
            {entry.subStat}
          </p>
        )}
      </div>
    </div>
  );
}

function AwardsCastOverlay({
  awardsCast,
  tournament,
  brandLogoUrl,
  isP4,
}: {
  awardsCast: AwardsCastState;
  tournament: Tournament;
  brandLogoUrl: string;
  isP4: boolean;
}) {
  const theme = getAwardVisualTheme(awardsCast.kind);
  const podiumEntries = awardsCast.entries ?? [];
  const isMultiPodium = awardsCast.kind === 'tournament_awards' && podiumEntries.length > 1;

  return (
    <div
      className={`animate-banner-reveal fixed inset-0 z-[63] flex flex-col justify-between overflow-y-auto px-5 py-5 text-white sm:px-10 sm:py-7 ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
      style={{ backgroundImage: theme.glowStyle }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-3">
          <div
            className={`hud-cut-right bg-gradient-to-r ${theme.badgeBgClass} px-5 py-1.5 font-broadcast text-base font-black uppercase tracking-[0.2em] sm:text-xl`}
          >
            {theme.badge}
          </div>
          <span className="font-broadcast text-xl font-extrabold uppercase tracking-wider text-slate-200 sm:text-2xl">
            {tournament.name}
          </span>
        </div>
        <ShopStewardLogo customLogoUrl={brandLogoUrl || undefined} size="sm" tone="light" />
      </header>

      <main className="my-auto flex flex-1 flex-col items-center justify-center py-6">
        {isMultiPodium ? (
          <div className="grid w-full max-w-6xl gap-5 md:grid-cols-3">
            {podiumEntries[0] && (
              <AwardSpotlightCard
                entry={podiumEntries[0]}
                label="Man of the Series"
                accentClass="text-amber-300"
                borderClass="border-amber-400/60"
                icon={<Sparkles className="h-4 w-4 text-amber-300" />}
              />
            )}
            {podiumEntries[1] && (
              <AwardSpotlightCard
                entry={podiumEntries[1]}
                label="Orange Cap · Top Runs"
                accentClass="text-orange-300"
                borderClass="border-orange-400/60"
                icon={<Flame className="h-4 w-4 text-orange-300" />}
              />
            )}
            {podiumEntries[2] && (
              <AwardSpotlightCard
                entry={podiumEntries[2]}
                label="Purple Cap · Top Wkts"
                accentClass="text-purple-300"
                borderClass="border-purple-400/60"
                icon={<Award className="h-4 w-4 text-purple-300" />}
              />
            )}
          </div>
        ) : (
          <div
            className={`animate-winner-pop flex w-full max-w-4xl flex-col items-center gap-6 rounded-3xl border-2 ${theme.borderClass} bg-[#080f1d]/95 p-8 text-center shadow-[0_32px_90px_rgba(0,0,0,0.8)] sm:p-12`}
          >
            <div className="flex items-center gap-5">
              <TeamCrest
                name={awardsCast.primary.teamName}
                shortCode={awardsCast.primary.teamShortCode}
                logoUrl={awardsCast.primary.teamLogoUrl}
                primaryColor={awardsCast.primary.teamColor}
                size="hero"
              />
              {awardsCast.primary.photoUrl && (
                <img
                  src={awardsCast.primary.photoUrl}
                  alt={awardsCast.primary.playerName}
                  className="h-28 w-28 rounded-2xl border-2 border-white/20 object-cover shadow-xl sm:h-36 sm:w-36"
                />
              )}
            </div>

            <div>
              <p className="font-broadcast text-lg font-bold uppercase tracking-[0.22em] text-slate-300 sm:text-xl">
                {awardsCast.subtitle || awardsCast.primary.teamName}
              </p>
              <h1 className="mt-1 font-broadcast text-5xl font-black uppercase tracking-wide text-white drop-shadow-[0_10px_28px_rgba(0,0,0,0.85)] sm:text-7xl">
                {awardsCast.primary.playerName}
              </h1>
              <p className="mt-1 font-broadcast text-2xl font-extrabold uppercase tracking-wider text-slate-200 sm:text-3xl">
                {awardsCast.primary.teamName}
              </p>
            </div>

            <div className="w-full max-w-xl rounded-2xl border border-white/15 bg-black/55 px-6 py-4">
              <p className={`font-broadcast text-4xl font-black uppercase sm:text-5xl ${theme.statTextClass}`}>
                {awardsCast.primary.headlineStat}
              </p>
              {awardsCast.primary.subStat && (
                <p className="mt-1.5 font-broadcast text-lg font-bold uppercase tracking-wider text-slate-200 sm:text-xl">
                  {awardsCast.primary.subStat}
                </p>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="flex items-center justify-between border-t border-slate-800/80 pt-2.5 font-broadcast text-sm font-bold uppercase tracking-widest text-slate-400">
        <span>{awardsCast.title}</span>
        <span>{tournament.organizer_name || 'Shop Steward Cricket'}</span>
      </footer>
    </div>
  );
}

function YouTubeCastOverlay({ youtubeCast }: { youtubeCast: YouTubeCastState }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const isPaused = youtubeCast.action === 'pause';

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const sendCmd = (func: string) => {
      win.postMessage(
        JSON.stringify({ event: 'command', func, args: [] }),
        '*'
      );
    };
    sendCmd(isPaused ? 'pauseVideo' : 'playVideo');
    sendCmd(youtubeCast.muted ? 'mute' : 'unMute');
  }, [youtubeCast.videoId, youtubeCast.action, youtubeCast.muted, isPaused]);

  const embedSrc = `https://www.youtube.com/embed/${encodeURIComponent(
    youtubeCast.videoId
  )}?autoplay=1&enablejsapi=1&rel=0&playsinline=1&mute=${youtubeCast.muted ? 1 : 0}`;

  return (
    <div className="fixed inset-0 z-[78] flex flex-col bg-black text-white">
      <iframe
        key={youtubeCast.videoId}
        ref={iframeRef}
        src={embedSrc}
        title={youtubeCast.title || 'YouTube Stadium Cast'}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        onLoad={() => {
          const win = iframeRef.current?.contentWindow;
          if (!win) return;
          if (isPaused) {
            win.postMessage(
              JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
              '*'
            );
          }
          if (youtubeCast.muted) {
            win.postMessage(
              JSON.stringify({ event: 'command', func: 'mute', args: [] }),
              '*'
            );
          }
        }}
        className="h-full w-full border-0"
      />
      <div className="pointer-events-none fixed inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/35 to-transparent px-6 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-2.5 py-1 font-broadcast text-xs font-extrabold uppercase tracking-wider text-white">
            <Youtube className="h-4 w-4" />
            YouTube Cast
          </span>
          {youtubeCast.title && (
            <span className="truncate font-broadcast text-base font-bold tracking-wide text-slate-100 sm:text-xl">
              {youtubeCast.title}
            </span>
          )}
        </div>
        {isPaused && (
          <span className="rounded-md border border-amber-400/60 bg-black/80 px-3 py-1 font-broadcast text-xs font-extrabold uppercase tracking-widest text-amber-300">
            Paused by Controller
          </span>
        )}
      </div>
    </div>
  );
}

function BroadcastTransitionOverlay({
  transitionKey,
  videoUrl,
  tournamentName,
  brandLogoUrl,
  onDone,
}: {
  transitionKey: number;
  videoUrl: string;
  tournamentName: string;
  brandLogoUrl: string;
  onDone: () => void;
}) {
  const [videoFailed, setVideoFailed] = useState(false);
  const usingCustomVideo = Boolean(videoUrl.trim()) && !videoFailed;

  useEffect(() => {
    setVideoFailed(false);
  }, [transitionKey, videoUrl]);

  useEffect(() => {
    const ms = usingCustomVideo ? 6000 : 3400;
    const t = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(t);
  }, [transitionKey, usingCustomVideo, onDone]);

  return (
    <div
      key={transitionKey}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[85] overflow-hidden"
    >
      {usingCustomVideo ? (
        <video
          src={videoUrl}
          autoPlay
          muted
          playsInline
          onEnded={onDone}
          onError={() => setVideoFailed(true)}
          className="h-full w-full bg-black object-cover"
        />
      ) : (
        <div className="animate-broadcast-wipe-bg relative flex h-full w-full items-center justify-center bg-[#030712]/95">
          <div className="animate-broadcast-wipe-band absolute inset-y-0 -left-1/4 w-[150%] bg-gradient-to-r from-transparent via-amber-400/90 to-transparent opacity-90" />
          <div
            className="animate-broadcast-wipe-band absolute inset-y-0 -left-1/3 w-[125%] bg-gradient-to-r from-transparent via-sky-400/75 to-transparent opacity-80"
            style={{ animationDelay: '140ms' }}
          />
          <div className="animate-broadcast-wipe-emblem relative z-10 flex flex-col items-center gap-3 rounded-3xl border border-amber-400/50 bg-[#050b16]/95 px-10 py-7 shadow-[0_0_80px_rgba(251,191,36,0.45)]">
            <ShopStewardLogo customLogoUrl={brandLogoUrl || undefined} size="hero" tone="light" />
            <div className="hud-cut-both bg-gradient-to-r from-amber-300 to-amber-500 px-6 py-1 font-broadcast text-base font-black uppercase tracking-[0.22em] text-black">
              {tournamentName}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CountdownCastOverlay({
  countdown,
  tournamentName,
  brandLogoUrl,
  isP4,
  embedded,
  sfxEnabled,
  sfxVolume,
  onComplete,
}: {
  countdown: CountdownCastState;
  tournamentName: string;
  brandLogoUrl: string;
  isP4: boolean;
  embedded: boolean;
  sfxEnabled: boolean;
  sfxVolume: number;
  onComplete: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const playedStepRef = useRef<string | null>(null);
  const completedRef = useRef(false);

  const startMs = useMemo(() => {
    const t = new Date(countdown.startedAt).getTime();
    return Number.isFinite(t) ? t : Date.now();
  }, [countdown.startedAt]);

  useEffect(() => {
    completedRef.current = false;
    playedStepRef.current = null;
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => {
      window.clearInterval(interval);
      stopCountdownAudio();
    };
  }, [countdown.id, startMs, countdown.durationSec]);

  const elapsedMs = Math.max(0, nowMs - startMs);
  const totalCountdownMs = countdown.durationSec * 1000;
  const remainingStep =
    elapsedMs < totalCountdownMs
      ? Math.max(1, countdown.durationSec - Math.floor(elapsedMs / 1000))
      : 0;
  const isGo = remainingStep <= 0;

  useEffect(() => {
    const stepKey = `${countdown.id}:${isGo ? 'go' : remainingStep}`;
    if (playedStepRef.current === stepKey) return;
    playedStepRef.current = stepKey;
    if (!embedded && sfxEnabled) {
      playCountdownStepSound(isGo ? 'go' : remainingStep, {
        respectBroadcastMute: true,
        volume: sfxVolume,
      });
    }
  }, [countdown.id, isGo, remainingStep, embedded, sfxEnabled, sfxVolume]);

  useEffect(() => {
    const endAtMs = startMs + totalCountdownMs + 2250;
    const msLeft = Math.max(120, endAtMs - Date.now());
    const t = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete();
      }
    }, msLeft);
    return () => window.clearTimeout(t);
  }, [countdown.id, startMs, totalCountdownMs, onComplete]);

  return (
    <div
      className="fixed inset-0 z-[82] flex flex-col items-center justify-between overflow-hidden px-6 py-8 text-white"
      style={{
        background: isGo
          ? 'radial-gradient(circle at 50% 45%, #fde047 0%, #f59e0b 38%, #071124 85%, #02040a 100%)'
          : isP4
            ? 'radial-gradient(circle at 50% 48%, #1e293b 0%, #050811 58%, #000000 100%)'
            : 'radial-gradient(circle at 50% 48%, #0f172a 0%, #060b16 62%, #020409 100%)',
      }}
    >
      {/* Orbital Stadium Light Rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div
          className={`h-[68vmin] w-[68vmin] rounded-full border-2 ${
            isGo
              ? 'animate-ping border-amber-300/60'
              : 'animate-pulse border-amber-400/35 shadow-[0_0_90px_rgba(251,191,36,0.28)]'
          }`}
        />
        <div className="absolute h-[50vmin] w-[50vmin] rounded-full border border-sky-400/30" />
      </div>

      {/* Top Crest + Tournament Strip */}
      <div className="relative z-10 flex flex-col items-center gap-2 text-center">
        <ShopStewardLogo
          customLogoUrl={brandLogoUrl || undefined}
          size="md"
          tone={isGo ? 'dark' : 'light'}
        />
        <div
          className={`hud-cut-both inline-flex items-center gap-2 px-6 py-1 font-broadcast text-sm font-black uppercase tracking-[0.24em] sm:text-lg ${
            isGo ? 'bg-black text-amber-300' : 'bg-amber-400 text-black'
          }`}
        >
          <Timer className="h-4 w-4 sm:h-5 sm:w-5" />
          {tournamentName}
        </div>
      </div>

      {/* Center Giant Digit / LET'S GO! */}
      <div className="relative z-10 my-auto flex flex-col items-center justify-center text-center">
        <p
          className={`mb-2 font-broadcast text-lg font-extrabold uppercase tracking-[0.34em] sm:text-2xl ${
            isGo ? 'text-black/90' : 'text-sky-300'
          }`}
        >
          {isGo ? 'Match Action Begins' : 'Match Starter Countdown'}
        </p>

        <div
          key={isGo ? 'go' : remainingStep}
          className="animate-giant-digit select-none text-center"
        >
          {isGo ? (
            <h1
              className="font-broadcast font-black uppercase leading-none tracking-tight text-black drop-shadow-[0_12px_36px_rgba(255,255,255,0.45)]"
              style={{ fontSize: 'clamp(4.4rem, 13.5vw, 10.5rem)' }}
            >
              LET&apos;S GO!
            </h1>
          ) : (
            <span
              className={`font-broadcast font-black leading-none tracking-tighter ${
                remainingStep <= 3
                  ? 'text-amber-300 drop-shadow-[0_14px_48px_rgba(251,191,36,0.55)]'
                  : 'text-white drop-shadow-[0_14px_48px_rgba(56,189,248,0.45)]'
              }`}
              style={{ fontSize: 'clamp(9.5rem, 28vw, 22rem)' }}
            >
              {remainingStep}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Stadium Callout */}
      <div className="relative z-10 flex items-center gap-3">
        <span
          className={`rounded-full border px-5 py-1.5 font-broadcast text-sm font-extrabold uppercase tracking-[0.24em] sm:text-base ${
            isGo
              ? 'border-black/40 bg-black text-amber-300'
              : 'border-slate-700/90 bg-slate-950/85 text-slate-200'
          }`}
        >
          {isGo ? 'Play Ball!' : 'Players Ready on Field'}
        </span>
      </div>
    </div>
  );
}

export function LedDisplayView({
  matchId,
  initialScreenType = 'p4',
  initialScale = 'normal',
  hasExplicitScreenParam = false,
  hasExplicitSizeParam = false,
  managedByCast = false,
  embedded = false,
  externalConfig = null,
  onAdAutoEnded,
}: LedDisplayViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [bundle, setBundle] = useState<LedMatchBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [screenType, setScreenType] = useState<LedScreenType>(
    externalConfig?.screenType ?? initialScreenType
  );
  const [scale, setScale] = useState<LedDisplayScale>(externalConfig?.scale ?? initialScale);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    externalConfig?.soundEnabled ?? true
  );
  const [soundVolume, setSoundVolume] = useState<number>(externalConfig?.soundVolume ?? 40);
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(externalConfig?.sfxEnabled ?? true);
  const [sfxVolume, setSfxVolume] = useState<number>(externalConfig?.sfxVolume ?? 85);
  const [brandLogoUrl, setBrandLogoUrl] = useState<string>(externalConfig?.brandLogoUrl ?? '');
  const [layoutOverride, setLayoutOverride] = useState<OverlayLayout | null>(
    externalConfig?.layout ?? null
  );
  const [activeAd, setActiveAd] = useState<ActiveAdTakeover | null>(
    sanitizeHydratedAd(externalConfig?.activeAd ?? null)
  );
  const [statusCast, setStatusCast] = useState<boolean>(
    Boolean(externalConfig?.statusCast)
  );
  const [statsCastTab, setStatsCastTab] = useState<StatsCastTab | null>(
    parseStatsCastTab(externalConfig?.statsCastTab)
  );
  const [homeBannerCast, setHomeBannerCast] = useState<boolean>(
    Boolean(externalConfig?.homeBannerCast)
  );
  const [bannerUrlOverride, setBannerUrlOverride] = useState<string | undefined>(
    externalConfig?.tournamentBannerUrl || externalConfig?.tournamentBannerUpdatedAt
      ? externalConfig?.tournamentBannerUrl
      : undefined
  );
  const [idleActivityNonce, setIdleActivityNonce] = useState(0);
  const [showIdleBanner, setShowIdleBanner] = useState(false);
  const [finalistsReveal, setFinalistsReveal] = useState<FinalistsRevealState | null>(
    externalConfig?.finalistsReveal ?? null
  );
  const [championCelebration, setChampionCelebration] =
    useState<ChampionCelebrationState | null>(externalConfig?.championCelebration ?? null);
  const [matchIntroBanner, setMatchIntroBanner] = useState<MatchIntroBannerState | null>(
    externalConfig?.matchIntroBanner ?? null
  );
  const [awardsCast, setAwardsCast] = useState<AwardsCastState | null>(
    externalConfig?.awardsCast ?? null
  );
  const [youtubeCast, setYoutubeCast] = useState<YouTubeCastState | null>(
    parseYouTubeCast(externalConfig?.youtubeCast)
  );
  const [countdownCast, setCountdownCast] = useState<CountdownCastState | null>(() => {
    const parsed = parseCountdownCast(externalConfig?.countdownCast);
    return isCountdownCastActive(parsed) ? parsed : null;
  });
  const [noBallSoundUrl, setNoBallSoundUrl] = useState<string>(
    externalConfig?.noBallSoundUrl ?? ''
  );
  const [transitionVideoUrl, setTransitionVideoUrl] = useState<string>(
    externalConfig?.transitionVideoUrl ?? ''
  );
  const [screenTransitionKey, setScreenTransitionKey] = useState<number | null>(null);
  const activeAdUpdatedAtRef = useRef<number>(
    externalConfig?.activeAdUpdatedAt
      ? new Date(externalConfig.activeAdUpdatedAt).getTime() || 0
      : -1
  );
  const statusCastUpdatedAtRef = useRef<number>(
    externalConfig?.statusCastUpdatedAt
      ? new Date(externalConfig.statusCastUpdatedAt).getTime() || 0
      : -1
  );
  const statsCastUpdatedAtRef = useRef<number>(
    externalConfig?.statsCastUpdatedAt
      ? new Date(externalConfig.statsCastUpdatedAt).getTime() || 0
      : -1
  );
  const homeBannerCastUpdatedAtRef = useRef<number>(
    externalConfig?.homeBannerCastUpdatedAt
      ? new Date(externalConfig.homeBannerCastUpdatedAt).getTime() || 0
      : -1
  );
  const bannerUpdatedAtRef = useRef<number>(
    externalConfig?.tournamentBannerUpdatedAt
      ? new Date(externalConfig.tournamentBannerUpdatedAt).getTime() || 0
      : -1
  );
  const finalistsUpdatedAtRef = useRef<number>(
    externalConfig?.finalistsRevealUpdatedAt
      ? new Date(externalConfig.finalistsRevealUpdatedAt).getTime() || 0
      : -1
  );
  const championUpdatedAtRef = useRef<number>(
    externalConfig?.championCelebrationUpdatedAt
      ? new Date(externalConfig.championCelebrationUpdatedAt).getTime() || 0
      : -1
  );
  const matchIntroUpdatedAtRef = useRef<number>(
    externalConfig?.matchIntroBannerUpdatedAt
      ? new Date(externalConfig.matchIntroBannerUpdatedAt).getTime() || 0
      : -1
  );
  const awardsCastUpdatedAtRef = useRef<number>(
    externalConfig?.awardsCastUpdatedAt
      ? new Date(externalConfig.awardsCastUpdatedAt).getTime() || 0
      : -1
  );
  const youtubeCastUpdatedAtRef = useRef<number>(
    externalConfig?.youtubeCastUpdatedAt
      ? new Date(externalConfig.youtubeCastUpdatedAt).getTime() || 0
      : -1
  );
  const countdownCastUpdatedAtRef = useRef<number>(
    externalConfig?.countdownCastUpdatedAt
      ? new Date(externalConfig.countdownCastUpdatedAt).getTime() || 0
      : -1
  );
  const noBallSoundUpdatedAtRef = useRef<number>(
    externalConfig?.noBallSoundUpdatedAt
      ? new Date(externalConfig.noBallSoundUpdatedAt).getTime() || 0
      : -1
  );
  const transitionVideoUpdatedAtRef = useRef<number>(
    externalConfig?.transitionVideoUpdatedAt
      ? new Date(externalConfig.transitionVideoUpdatedAt).getTime() || 0
      : -1
  );
  const prevScreenModeKeyRef = useRef<string | null>(null);
  const prevMatchStatusForBreakRef = useRef<string | null>(null);
  const lastCelebratedSoundKeyRef = useRef<string | null>(null);
  const lastPlayedSoundNonceRef = useRef<string | null>(null);
  const layoutOverrideAtRef = useRef<number>(externalConfig?.layout ? Date.now() : 0);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const soundVolumeRef = useRef<number>(soundVolume);
  const sfxEnabledRef = useRef<boolean>(sfxEnabled);
  const sfxVolumeRef = useRef<number>(sfxVolume);
  const screenTypeRef = useRef<LedScreenType>(screenType);
  screenTypeRef.current = screenType;
  const scaleRef = useRef<LedDisplayScale>(scale);
  scaleRef.current = scale;
  const layoutOverrideRef = useRef<OverlayLayout | null>(layoutOverride);
  layoutOverrideRef.current = layoutOverride;
  const statusCastRef = useRef<boolean>(statusCast);
  statusCastRef.current = statusCast;
  const statsCastTabRef = useRef<StatsCastTab | null>(statsCastTab);
  statsCastTabRef.current = statsCastTab;
  const homeBannerCastRef = useRef<boolean>(homeBannerCast);
  homeBannerCastRef.current = homeBannerCast;
  const matchIntroBannerRef = useRef<MatchIntroBannerState | null>(matchIntroBanner);
  matchIntroBannerRef.current = matchIntroBanner;
  const finalistsRevealRef = useRef<FinalistsRevealState | null>(finalistsReveal);
  finalistsRevealRef.current = finalistsReveal;
  const championCelebrationRef = useRef<ChampionCelebrationState | null>(championCelebration);
  championCelebrationRef.current = championCelebration;
  const awardsCastRef = useRef<AwardsCastState | null>(awardsCast);
  awardsCastRef.current = awardsCast;
  const youtubeCastRef = useRef<YouTubeCastState | null>(youtubeCast);
  youtubeCastRef.current = youtubeCast;
  const countdownCastRef = useRef<CountdownCastState | null>(countdownCast);
  countdownCastRef.current = countdownCast;
  const hasBroadcastOverrideRef = useRef(
    Boolean(
      externalConfig &&
        (externalConfig.screenType ||
          externalConfig.scale ||
          typeof externalConfig.soundEnabled === 'boolean' ||
          typeof externalConfig.soundVolume === 'number' ||
          typeof externalConfig.sfxEnabled === 'boolean' ||
          typeof externalConfig.sfxVolume === 'number')
    )
  );

  const [activeBanner, setActiveBanner] = useState<ActiveCelebrationState | null>(null);
  const [activeFlicker, setActiveFlicker] = useState<ActiveFlickerState | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [broadcastDraw, setBroadcastDraw] = useState<KnockoutWheelDrawState | null | undefined>(
    undefined
  );
  const [handoffCastMatchId, setHandoffCastMatchId] = useState<string | null>(null);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const seenDeliveryIdsRef = useRef<Set<string>>(new Set());
  const initializedEventsRef = useRef(false);
  const initializedDeliveriesRef = useRef(false);
  const lastDeliveryFxAtRef = useRef<number>(0);
  const bannerTimerRef = useRef<number | null>(null);
  const flickerTimerRef = useRef<number | null>(null);
  const bundleRef = useRef<LedMatchBundle | null>(null);
  const openedAtRef = useRef<number>(Date.now());
  const sawActiveDrawRef = useRef<boolean>(false);
  const broadcastDrawRef = useRef<KnockoutWheelDrawState | null | undefined>(undefined);
  const currentActiveDrawRef = useRef<KnockoutWheelDrawState | null>(null);
  broadcastDrawRef.current = broadcastDraw;
  const resolvedDrawSnapshot =
    broadcastDraw !== undefined
      ? broadcastDraw
      : bundle
        ? parseKnockoutRules(bundle.tournament.rules_json).activeWheelDraw
        : null;
  currentActiveDrawRef.current = resolvedDrawSnapshot;
  if (resolvedDrawSnapshot) {
    sawActiveDrawRef.current = true;
  }

  const activeAdRef = useRef<ActiveAdTakeover | null>(activeAd);
  activeAdRef.current = activeAd;

  const applyActiveAdUpdate = useCallback(
    (
      nextAd: ActiveAdTakeover | null,
      updatedAtIso?: string,
      fromLiveBroadcast = false
    ) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < activeAdUpdatedAtRef.current : tsMs <= activeAdUpdatedAtRef.current) {
        return;
      }
      const effectiveAd = fromLiveBroadcast
        ? nextAd && isAdEndedLocally(nextAd)
          ? null
          : nextAd
        : sanitizeHydratedAd(nextAd);
      activeAdUpdatedAtRef.current = tsMs;
      setActiveAd(effectiveAd);
      if (fromLiveBroadcast && effectiveAd) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyStatusCastUpdate = useCallback(
    (active: boolean, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < statusCastUpdatedAtRef.current : tsMs <= statusCastUpdatedAtRef.current) {
        return;
      }
      statusCastUpdatedAtRef.current = tsMs;
      setStatusCast(active);
      if (fromLiveBroadcast) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyStatsCastUpdate = useCallback(
    (nextTab: StatsCastTab | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < statsCastUpdatedAtRef.current : tsMs <= statsCastUpdatedAtRef.current) {
        return;
      }
      statsCastUpdatedAtRef.current = tsMs;
      setStatsCastTab(nextTab);
      if (fromLiveBroadcast) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyHomeBannerCastUpdate = useCallback(
    (active: boolean, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (
        fromLiveBroadcast
          ? tsMs < homeBannerCastUpdatedAtRef.current
          : tsMs <= homeBannerCastUpdatedAtRef.current
      ) {
        return;
      }
      homeBannerCastUpdatedAtRef.current = tsMs;
      setHomeBannerCast(active);
      if (fromLiveBroadcast) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyBannerUpdate = useCallback(
    (nextBannerUrl: string | undefined, updatedAtIso?: string, fromLiveBroadcast = false) => {
      if (nextBannerUrl === undefined) return;
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < bannerUpdatedAtRef.current : tsMs <= bannerUpdatedAtRef.current) {
        return;
      }
      bannerUpdatedAtRef.current = tsMs;
      setBannerUrlOverride(!nextBannerUrl && !updatedAtIso ? undefined : nextBannerUrl);
    },
    []
  );

  const applyFinalistsUpdate = useCallback(
    (nextFinalists: FinalistsRevealState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < finalistsUpdatedAtRef.current : tsMs <= finalistsUpdatedAtRef.current) {
        return;
      }
      finalistsUpdatedAtRef.current = tsMs;
      setFinalistsReveal(nextFinalists);
    },
    []
  );

  const applyChampionUpdate = useCallback(
    (
      nextChamp: ChampionCelebrationState | null,
      updatedAtIso?: string,
      fromLiveBroadcast = false
    ) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < championUpdatedAtRef.current : tsMs <= championUpdatedAtRef.current) {
        return;
      }
      championUpdatedAtRef.current = tsMs;
      setChampionCelebration(nextChamp);
      if (nextChamp && sfxEnabledRef.current && !embedded) {
        const key = `${nextChamp.teamId}-${nextChamp.celebratedAt || updatedAtIso || 'champ'}`;
        if (lastCelebratedSoundKeyRef.current !== key) {
          const ageMs = nextChamp.celebratedAt
            ? Date.now() - new Date(nextChamp.celebratedAt).getTime()
            : 0;
          if (fromLiveBroadcast || (Number.isFinite(ageMs) && ageMs < 25_000)) {
            lastCelebratedSoundKeyRef.current = key;
            playBroadcastSound('champion', sfxVolumeRef.current);
          }
        }
      }
    },
    [embedded]
  );

  const applyMatchIntroUpdate = useCallback(
    (nextBanner: MatchIntroBannerState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < matchIntroUpdatedAtRef.current : tsMs <= matchIntroUpdatedAtRef.current) {
        return;
      }
      matchIntroUpdatedAtRef.current = tsMs;
      setMatchIntroBanner(nextBanner);
      if (fromLiveBroadcast) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyAwardsCastUpdate = useCallback(
    (nextAwards: AwardsCastState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < awardsCastUpdatedAtRef.current : tsMs <= awardsCastUpdatedAtRef.current) {
        return;
      }
      awardsCastUpdatedAtRef.current = tsMs;
      setAwardsCast(nextAwards);
      if (fromLiveBroadcast) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyYouTubeCastUpdate = useCallback(
    (nextYt: YouTubeCastState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
      if (
        fromLiveBroadcast
          ? tsMs < youtubeCastUpdatedAtRef.current
          : tsMs <= youtubeCastUpdatedAtRef.current
      ) {
        return;
      }
      youtubeCastUpdatedAtRef.current = tsMs;
      setYoutubeCast(nextYt);
      if (fromLiveBroadcast && nextYt) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyCountdownCastUpdate = useCallback(
    (nextCountdown: CountdownCastState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
      if (
        fromLiveBroadcast
          ? tsMs < countdownCastUpdatedAtRef.current
          : tsMs <= countdownCastUpdatedAtRef.current
      ) {
        return;
      }
      countdownCastUpdatedAtRef.current = tsMs;
      const effectiveCd = isCountdownCastActive(nextCountdown) ? nextCountdown : null;
      if (!effectiveCd) {
        stopCountdownAudio();
      }
      setCountdownCast(effectiveCd);
      if (fromLiveBroadcast && effectiveCd) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const handleSoundFx = useCallback(
    (fx: SoundFxTrigger | null | undefined, fromLiveBroadcast = false) => {
      if (!fx) return;
      if (lastPlayedSoundNonceRef.current === fx.nonce) return;
      if (!fromLiveBroadcast) {
        const ageMs = Date.now() - new Date(fx.triggeredAt).getTime();
        if (!Number.isFinite(ageMs) || ageMs > 12_000) {
          lastPlayedSoundNonceRef.current = fx.nonce;
          return;
        }
      }
      lastPlayedSoundNonceRef.current = fx.nonce;
      if (!embedded && (sfxEnabledRef.current || fx.action === 'stop')) {
        playSoundboardFx({
          action: fx.action,
          presetId: fx.presetId,
          audioUrl: fx.audioUrl,
          volume: sfxVolumeRef.current,
          respectBroadcastMute: true,
        });
      }
    },
    [embedded]
  );

  const applyNoBallSoundUpdate = useCallback(
    (nextUrl: string | undefined, updatedAtIso?: string, fromLiveBroadcast = false) => {
      if (nextUrl === undefined) return;
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
      if (fromLiveBroadcast ? tsMs < noBallSoundUpdatedAtRef.current : tsMs <= noBallSoundUpdatedAtRef.current) {
        return;
      }
      noBallSoundUpdatedAtRef.current = tsMs;
      setNoBallSoundUrl(nextUrl);
    },
    []
  );

  const applyTransitionVideoUpdate = useCallback(
    (nextUrl: string | undefined, updatedAtIso?: string, fromLiveBroadcast = false) => {
      if (nextUrl === undefined) return;
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
      if (
        fromLiveBroadcast
          ? tsMs < transitionVideoUpdatedAtRef.current
          : tsMs <= transitionVideoUpdatedAtRef.current
      ) {
        return;
      }
      transitionVideoUpdatedAtRef.current = tsMs;
      setTransitionVideoUrl(nextUrl);
    },
    []
  );

  const handleAdAutoEnded = useCallback(() => {
    markAdEndedLocally(activeAdRef.current);
    activeAdUpdatedAtRef.current = Date.now();
    setActiveAd(null);
    onAdAutoEnded?.();
    if (!managedByCast && bundleRef.current?.tournament.id) {
      void cancelAdTakeover({
        tournamentId: bundleRef.current.tournament.id,
        matchId,
        rulesJson: bundleRef.current.tournament.rules_json,
      }).catch(() => {});
    }
  }, [managedByCast, matchId, onAdAutoEnded]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    soundVolumeRef.current = soundVolume;
    setCrowdAmbience({ enabled: soundEnabled, volume: soundVolume });
  }, [soundEnabled, soundVolume]);

  useEffect(() => {
    sfxEnabledRef.current = sfxEnabled;
    sfxVolumeRef.current = sfxVolume;
    setSfxSettings({ enabled: sfxEnabled, volume: sfxVolume });
  }, [sfxEnabled, sfxVolume]);

  useEffect(() => {
    setAdAudioSilenced(activeAd?.mediaType === 'video' || Boolean(youtubeCast));
    return () => {
      setAdAudioSilenced(false);
    };
  }, [activeAd?.mediaType, youtubeCast]);

  useEffect(() => {
    return () => {
      if (!managedByCast) {
        setCrowdAmbience({ enabled: false, volume: 0 });
      }
    };
  }, [managedByCast]);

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

      if (soundEvt && sfxEnabledRef.current) {
        playBroadcastSound(soundEvt, sfxVolumeRef.current);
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

      if (sfxEnabledRef.current) {
        playBroadcastSound(kind, sfxVolumeRef.current);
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

      if (evt.event_type === 'match_end' && evt.payload?.isFinalChampion === true) {
        if (sfxEnabledRef.current && !lastCelebratedSoundKeyRef.current) {
          playBroadcastSound('champion', sfxVolumeRef.current);
        }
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
      const data = await withRequestTimeout(
        loadLedMatchBundle(matchId),
        10000,
        'Scoreboard connection timed out. Please check internet and tap Retry.'
      );
      setBundle(data);
      setError(null);

      const saved = parseTournamentLedConfig(data.tournament.rules_json);
      setBrandLogoUrl(saved.brandLogoUrl);

      let resolvedAd: ActiveAdTakeover | null = saved.activeAd;
      let resolvedAdTs = saved.activeAdUpdatedAt;
      const resolvedAdMs = resolvedAdTs ? new Date(resolvedAdTs).getTime() || 0 : 0;

      let resolvedStatusCast = saved.statusCast;
      let resolvedStatusTs = saved.statusCastUpdatedAt;
      const resolvedStatusMs = resolvedStatusTs ? new Date(resolvedStatusTs).getTime() || 0 : 0;

      let resolvedStatsCastTab = saved.statsCastTab;
      let resolvedStatsCastTs = saved.statsCastUpdatedAt;
      const resolvedStatsCastMs = resolvedStatsCastTs
        ? new Date(resolvedStatsCastTs).getTime() || 0
        : 0;

      let resolvedBannerUrl = saved.tournamentBannerUrl;
      let resolvedBannerTs = saved.tournamentBannerUpdatedAt;
      const resolvedBannerMs = resolvedBannerTs ? new Date(resolvedBannerTs).getTime() || 0 : 0;

      let resolvedFinalists: FinalistsRevealState | null = saved.finalistsReveal;
      let resolvedFinalistsTs = saved.finalistsRevealUpdatedAt;
      const resolvedFinalistsMs = resolvedFinalistsTs
        ? new Date(resolvedFinalistsTs).getTime() || 0
        : 0;

      let resolvedChampion: ChampionCelebrationState | null = saved.championCelebration;
      let resolvedChampionTs = saved.championCelebrationUpdatedAt;
      const resolvedChampionMs = resolvedChampionTs
        ? new Date(resolvedChampionTs).getTime() || 0
        : 0;

      let resolvedIntro: MatchIntroBannerState | null = saved.matchIntroBanner;
      let resolvedIntroTs = saved.matchIntroBannerUpdatedAt;
      const resolvedIntroMs = resolvedIntroTs
        ? new Date(resolvedIntroTs).getTime() || 0
        : 0;

      let resolvedAwards: AwardsCastState | null = saved.awardsCast;
      let resolvedAwardsTs = saved.awardsCastUpdatedAt;
      const resolvedAwardsMs = resolvedAwardsTs
        ? new Date(resolvedAwardsTs).getTime() || 0
        : 0;

      let resolvedHomeBanner = saved.homeBannerCast;
      let resolvedHomeBannerTs = saved.homeBannerCastUpdatedAt;
      const resolvedHomeBannerMs = resolvedHomeBannerTs
        ? new Date(resolvedHomeBannerTs).getTime() || 0
        : 0;

      let resolvedYouTube: YouTubeCastState | null = saved.youtubeCast;
      let resolvedYouTubeTs = saved.youtubeCastUpdatedAt;
      const resolvedYouTubeMs = resolvedYouTubeTs
        ? new Date(resolvedYouTubeTs).getTime() || 0
        : 0;

      let resolvedCountdown: CountdownCastState | null = saved.countdownCast;
      let resolvedCountdownTs = saved.countdownCastUpdatedAt;
      const resolvedCountdownMs = resolvedCountdownTs
        ? new Date(resolvedCountdownTs).getTime() || 0
        : 0;

      let resolvedSoundFx: SoundFxTrigger | null = saved.soundFx;

      let overlaySourceEvents = data.recentEvents;
      let latestDedicatedAdEvent: MatchEvent | null = null;
      const client = getSupabaseClient();
      if (client) {
        const [{ data: tEvRows }, { data: adEvRow }] = await Promise.all([
          client
            .from('match_events')
            .select('*')
            .eq('tournament_id', data.tournament.id)
            .eq('event_type', 'overlay_layout_change')
            .order('created_at', { ascending: false })
            .limit(60),
          client
            .from('match_events')
            .select('*')
            .eq('tournament_id', data.tournament.id)
            .eq('event_type', 'overlay_layout_change')
            .not('payload->>adTakeover', 'is', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
        if (tEvRows && tEvRows.length > 0) {
          overlaySourceEvents = tEvRows as MatchEvent[];
        }
        if (adEvRow) {
          latestDedicatedAdEvent = adEvRow as MatchEvent;
        }
      }

      let foundAd = false;
      let foundStatus = false;
      let foundStatsCast = false;
      let foundBanner = false;
      let foundFinalists = false;
      let foundChampion = false;
      let foundIntro = false;
      let foundAwards = false;
      let foundHomeBanner = false;
      let foundYouTube = false;
      let foundCountdown = false;
      let foundSoundFx = false;

      for (const ev of overlaySourceEvents) {
        if (ev.event_type !== 'overlay_layout_change' || !ev.payload) continue;
        const evIso =
          typeof ev.payload.updatedAt === 'string'
            ? ev.payload.updatedAt
            : ev.created_at;
        const evMs = new Date(evIso).getTime();
        if (Number.isNaN(evMs)) continue;

        if (!foundAd && typeof ev.payload.adTakeover === 'boolean') {
          foundAd = true;
          if (evMs >= resolvedAdMs) {
            resolvedAd = ev.payload.adTakeover
              ? parseActiveAdTakeover(ev.payload.activeAd)
              : null;
            resolvedAdTs = evIso;
          }
        }
        if (!foundStatus && typeof ev.payload.statusCast === 'boolean') {
          foundStatus = true;
          if (evMs >= resolvedStatusMs) {
            resolvedStatusCast = ev.payload.statusCast;
            resolvedStatusTs = evIso;
          }
        }
        if (!foundStatsCast && 'statsCastTab' in ev.payload) {
          foundStatsCast = true;
          if (evMs >= resolvedStatsCastMs) {
            resolvedStatsCastTab = parseStatsCastTab(ev.payload.statsCastTab);
            resolvedStatsCastTs = evIso;
          }
        }
        if (
          !foundBanner &&
          'tournamentBannerUrl' in ev.payload &&
          typeof ev.payload.tournamentBannerUrl === 'string'
        ) {
          foundBanner = true;
          if (evMs >= resolvedBannerMs) {
            resolvedBannerUrl = ev.payload.tournamentBannerUrl;
            resolvedBannerTs = evIso;
          }
        }
        if (!foundFinalists && 'finalistsReveal' in ev.payload) {
          foundFinalists = true;
          if (evMs >= resolvedFinalistsMs) {
            resolvedFinalists = parseFinalistsReveal(ev.payload.finalistsReveal);
            resolvedFinalistsTs = evIso;
          }
        }
        if (!foundChampion && 'championCelebration' in ev.payload) {
          foundChampion = true;
          if (evMs >= resolvedChampionMs) {
            resolvedChampion = parseChampionCelebration(ev.payload.championCelebration);
            resolvedChampionTs = evIso;
          }
        }
        if (!foundIntro && 'matchIntroBanner' in ev.payload) {
          foundIntro = true;
          if (evMs >= resolvedIntroMs) {
            resolvedIntro = parseMatchIntroBanner(ev.payload.matchIntroBanner);
            resolvedIntroTs = evIso;
          }
        }
        if (!foundAwards && 'awardsCast' in ev.payload) {
          foundAwards = true;
          if (evMs >= resolvedAwardsMs) {
            resolvedAwards = parseAwardsCast(ev.payload.awardsCast);
            resolvedAwardsTs = evIso;
          }
        }
        if (!foundHomeBanner && typeof ev.payload.homeBannerCast === 'boolean') {
          foundHomeBanner = true;
          if (evMs >= resolvedHomeBannerMs) {
            resolvedHomeBanner = ev.payload.homeBannerCast;
            resolvedHomeBannerTs = evIso;
          }
        }
        if (!foundYouTube && 'youtubeCast' in ev.payload) {
          foundYouTube = true;
          if (evMs >= resolvedYouTubeMs) {
            resolvedYouTube = parseYouTubeCast(ev.payload.youtubeCast);
            resolvedYouTubeTs = evIso;
          }
        }
        if (!foundCountdown && 'countdownCast' in ev.payload) {
          foundCountdown = true;
          if (evMs >= resolvedCountdownMs) {
            resolvedCountdown = parseCountdownCast(ev.payload.countdownCast);
            resolvedCountdownTs = evIso;
          }
        }
        if (!foundSoundFx && 'soundFx' in ev.payload) {
          foundSoundFx = true;
          const evSound = parseSoundFxTrigger(ev.payload.soundFx);
          if (evSound) resolvedSoundFx = evSound;
        }
        if (
          foundAd &&
          foundStatus &&
          foundStatsCast &&
          foundBanner &&
          foundFinalists &&
          foundChampion &&
          foundIntro &&
          foundAwards &&
          foundHomeBanner &&
          foundYouTube &&
          foundCountdown &&
          foundSoundFx
        ) {
          break;
        }
      }

      if (
        latestDedicatedAdEvent?.payload &&
        typeof latestDedicatedAdEvent.payload.adTakeover === 'boolean'
      ) {
        const adIso =
          typeof latestDedicatedAdEvent.payload.updatedAt === 'string'
            ? latestDedicatedAdEvent.payload.updatedAt
            : latestDedicatedAdEvent.created_at;
        const adMs = new Date(adIso).getTime();
        const curAdMs = resolvedAdTs ? new Date(resolvedAdTs).getTime() || 0 : 0;
        if (!Number.isNaN(adMs) && adMs >= curAdMs) {
          resolvedAd = latestDedicatedAdEvent.payload.adTakeover
            ? parseActiveAdTakeover(latestDedicatedAdEvent.payload.activeAd)
            : null;
          resolvedAdTs = adIso;
        }
      }

      resolvedAd = sanitizeHydratedAd(resolvedAd);

      // Automatically dismiss intro banner once deliveries have started or match is completed
      const activeDeliveries = data.activeInningsBundle?.deliveries ?? [];
      if (resolvedIntro && resolvedIntro.matchId === matchId) {
        if (data.match.status === 'completed' || activeDeliveries.length > 0) {
          resolvedIntro = null;
          resolvedIntroTs = new Date().toISOString();
        }
      }

      applyActiveAdUpdate(resolvedAd, resolvedAdTs, false);
      applyStatusCastUpdate(resolvedStatusCast, resolvedStatusTs, false);
      applyStatsCastUpdate(resolvedStatsCastTab, resolvedStatsCastTs, false);
      applyBannerUpdate(resolvedBannerUrl, resolvedBannerTs, false);
      applyFinalistsUpdate(resolvedFinalists, resolvedFinalistsTs, false);
      applyChampionUpdate(resolvedChampion, resolvedChampionTs, false);
      applyMatchIntroUpdate(resolvedIntro, resolvedIntroTs, false);
      applyAwardsCastUpdate(resolvedAwards, resolvedAwardsTs, false);
      applyHomeBannerCastUpdate(resolvedHomeBanner, resolvedHomeBannerTs, false);
      applyYouTubeCastUpdate(resolvedYouTube, resolvedYouTubeTs, false);
      applyCountdownCastUpdate(resolvedCountdown, resolvedCountdownTs, false);
      handleSoundFx(resolvedSoundFx, false);
      applyNoBallSoundUpdate(saved.noBallSoundUrl, saved.noBallSoundUpdatedAt, false);
      applyTransitionVideoUpdate(saved.transitionVideoUrl, saved.transitionVideoUpdatedAt, false);

      if (!hasBroadcastOverrideRef.current) {
        if (!hasExplicitScreenParam) setScreenType(saved.screenType);
        if (!hasExplicitSizeParam) setScale(saved.scale);
        setSoundEnabled(saved.soundEnabled);
        setSoundVolume(saved.soundVolume);
        setSfxEnabled(saved.sfxEnabled);
        setSfxVolume(saved.sfxVolume);
      }
      setLayoutOverride((prev) => {
        if (!prev) return null;
        if (
          data.match.active_overlay_layout === prev ||
          Date.now() - layoutOverrideAtRef.current > 10_000
        ) {
          return null;
        }
        return prev;
      });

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
      const parsedKo = parseKnockoutRules(data.tournament.rules_json);
      const effectiveDraw =
        broadcastDrawRef.current !== undefined
          ? broadcastDrawRef.current
          : parsedKo.activeWheelDraw;
      if (effectiveDraw) {
        sawActiveDrawRef.current = true;
      }

      if (!managedByCast) {
        const isCurrentCompleted =
          data.match.status === 'completed' || data.match.status === 'abandoned';
        const liveMatches = data.tournamentMatches
          .filter((m) => (m.status === 'live' || m.status === 'innings_break') && m.id !== matchId)
          .sort(
            (a, b) =>
              new Date(b.started_at || b.updated_at).getTime() -
                new Date(a.started_at || a.updated_at).getTime() ||
              b.match_number - a.match_number
          );
        const newestLive = liveMatches[0] ?? null;
        if (
          newestLive &&
          isCurrentCompleted &&
          (!effectiveDraw || effectiveDraw.status === 'completed')
        ) {
          const liveStartedMs = newestLive.started_at
            ? new Date(newestLive.started_at).getTime() || 0
            : 0;
          if (sawActiveDrawRef.current || liveStartedMs >= openedAtRef.current - 5_000) {
            setHandoffCastMatchId(newestLive.id);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load LED scoreboard.');
    } finally {
      setLoading(false);
    }
  }, [
    matchId,
    managedByCast,
    hasExplicitScreenParam,
    hasExplicitSizeParam,
    triggerBanner,
    applyActiveAdUpdate,
    applyStatusCastUpdate,
    applyStatsCastUpdate,
    applyBannerUpdate,
    applyFinalistsUpdate,
    applyChampionUpdate,
    applyMatchIntroUpdate,
    applyAwardsCastUpdate,
    applyHomeBannerCastUpdate,
    applyYouTubeCastUpdate,
    applyCountdownCastUpdate,
    handleSoundFx,
    applyNoBallSoundUpdate,
    applyTransitionVideoUpdate,
  ]);

  useEffect(() => {
    if (!managedByCast && handoffCastMatchId) return;
    void loadData();
    const interval = window.setInterval(() => {
      void loadData();
    }, 15000);
    return () => window.clearInterval(interval);
  }, [loadData, managedByCast, handoffCastMatchId]);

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
          // Auto-dismiss intro matchup banner the instant live scoring starts
          applyMatchIntroUpdate(null, new Date().toISOString(), true);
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
          if (ev?.event_type === 'overlay_layout_change' && ev.payload) {
            const evIso =
              typeof ev.payload.updatedAt === 'string'
                ? ev.payload.updatedAt
                : ev.created_at;
            if (typeof ev.payload.adTakeover === 'boolean') {
              applyActiveAdUpdate(
                ev.payload.adTakeover ? parseActiveAdTakeover(ev.payload.activeAd) : null,
                evIso,
                true
              );
            }
            if (typeof ev.payload.statusCast === 'boolean') {
              applyStatusCastUpdate(ev.payload.statusCast, evIso, true);
            }
            if ('statsCastTab' in ev.payload) {
              applyStatsCastUpdate(parseStatsCastTab(ev.payload.statsCastTab), evIso, true);
            }
            if (
              'tournamentBannerUrl' in ev.payload &&
              typeof ev.payload.tournamentBannerUrl === 'string'
            ) {
              applyBannerUpdate(ev.payload.tournamentBannerUrl, evIso, true);
            }
            if ('finalistsReveal' in ev.payload) {
              applyFinalistsUpdate(parseFinalistsReveal(ev.payload.finalistsReveal), evIso, true);
            }
            if ('championCelebration' in ev.payload) {
              applyChampionUpdate(
                parseChampionCelebration(ev.payload.championCelebration),
                evIso,
                true
              );
            }
            if ('matchIntroBanner' in ev.payload) {
              applyMatchIntroUpdate(
                parseMatchIntroBanner(ev.payload.matchIntroBanner),
                evIso,
                true
              );
            }
            if ('awardsCast' in ev.payload) {
              applyAwardsCastUpdate(parseAwardsCast(ev.payload.awardsCast), evIso, true);
            }
            if (typeof ev.payload.homeBannerCast === 'boolean') {
              applyHomeBannerCastUpdate(ev.payload.homeBannerCast, evIso, true);
            }
            if ('youtubeCast' in ev.payload) {
              applyYouTubeCastUpdate(parseYouTubeCast(ev.payload.youtubeCast), evIso, true);
            }
            if ('countdownCast' in ev.payload) {
              applyCountdownCastUpdate(parseCountdownCast(ev.payload.countdownCast), evIso, true);
            }
            if ('soundFx' in ev.payload) {
              handleSoundFx(parseSoundFxTrigger(ev.payload.soundFx), true);
            }
            if (typeof ev.payload.layout === 'string') {
              layoutOverrideAtRef.current = Date.now();
              setLayoutOverride(ev.payload.layout as OverlayLayout);
            }
            setShowIdleBanner(false);
            setIdleActivityNonce((n) => n + 1);
          }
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
  }, [
    matchId,
    loadData,
    triggerBanner,
    handleDeliveryFx,
    applyActiveAdUpdate,
    applyStatusCastUpdate,
    applyStatsCastUpdate,
    applyBannerUpdate,
    applyFinalistsUpdate,
    applyChampionUpdate,
    applyMatchIntroUpdate,
    applyAwardsCastUpdate,
    applyHomeBannerCastUpdate,
    applyYouTubeCastUpdate,
    applyCountdownCastUpdate,
    handleSoundFx,
  ]);

  // Subscribe to backend LED config changes (P4/TV, Normal/XL, Sound, Layout, Brand Logo, Tournament Banner, Push Ad, Status Cast, Stats Cast, Finalists, Champion, Match Intro) and Knockout Wheel broadcast
  const tournamentId = bundle?.tournament.id ?? null;

  const applyLedConfigBroadcast = useCallback(
    (payload: Partial<LedDisplayConfig> | undefined | null, isLiveBroadcast = true) => {
      if (!payload) return;
      hasBroadcastOverrideRef.current = true;
      let changedForIdle = false;

      if (payload.screenType === 'p4' || payload.screenType === 'tv') {
        if (payload.screenType !== screenTypeRef.current) changedForIdle = true;
        setScreenType(payload.screenType);
      }
      if (payload.scale === 'normal' || payload.scale === 'xl') {
        if (payload.scale !== scaleRef.current) changedForIdle = true;
        setScale(payload.scale);
      }
      if (typeof payload.soundEnabled === 'boolean') {
        setSoundEnabled(payload.soundEnabled);
      }
      if (typeof payload.soundVolume === 'number' && Number.isFinite(payload.soundVolume)) {
        setSoundVolume(Math.max(0, Math.min(100, Math.round(payload.soundVolume))));
      }
      if (typeof payload.sfxEnabled === 'boolean') {
        setSfxEnabled(payload.sfxEnabled);
      }
      if (typeof payload.sfxVolume === 'number' && Number.isFinite(payload.sfxVolume)) {
        setSfxVolume(Math.max(0, Math.min(100, Math.round(payload.sfxVolume))));
      }
      if (typeof payload.brandLogoUrl === 'string') {
        setBrandLogoUrl(payload.brandLogoUrl);
      }
      if (typeof payload.tournamentBannerUrl === 'string') {
        applyBannerUpdate(
          payload.tournamentBannerUrl,
          payload.tournamentBannerUpdatedAt,
          isLiveBroadcast
        );
      }
      if ('activeAd' in payload) {
        const parsedAd = payload.activeAd ? parseActiveAdTakeover(payload.activeAd) : null;
        if (parsedAd && parsedAd.id !== activeAdRef.current?.id) changedForIdle = true;
        applyActiveAdUpdate(parsedAd, payload.activeAdUpdatedAt, isLiveBroadcast);
      }
      if (typeof payload.statusCast === 'boolean') {
        if (payload.statusCast !== statusCastRef.current) changedForIdle = true;
        applyStatusCastUpdate(payload.statusCast, payload.statusCastUpdatedAt, isLiveBroadcast);
      }
      if ('statsCastTab' in payload) {
        const parsedStatsTab = parseStatsCastTab(payload.statsCastTab);
        if (parsedStatsTab !== statsCastTabRef.current) changedForIdle = true;
        applyStatsCastUpdate(parsedStatsTab, payload.statsCastUpdatedAt, isLiveBroadcast);
      }
      if ('finalistsReveal' in payload) {
        const parsedFin = payload.finalistsReveal
          ? parseFinalistsReveal(payload.finalistsReveal)
          : null;
        if ((parsedFin?.matchId ?? null) !== (finalistsRevealRef.current?.matchId ?? null)) {
          changedForIdle = true;
        }
        applyFinalistsUpdate(parsedFin, payload.finalistsRevealUpdatedAt, isLiveBroadcast);
      }
      if ('championCelebration' in payload) {
        const parsedChamp = payload.championCelebration
          ? parseChampionCelebration(payload.championCelebration)
          : null;
        if ((parsedChamp?.celebratedAt ?? null) !== (championCelebrationRef.current?.celebratedAt ?? null)) {
          changedForIdle = true;
        }
        applyChampionUpdate(parsedChamp, payload.championCelebrationUpdatedAt, isLiveBroadcast);
      }
      if ('matchIntroBanner' in payload) {
        const parsedIntro = payload.matchIntroBanner
          ? parseMatchIntroBanner(payload.matchIntroBanner)
          : null;
        if ((parsedIntro?.startedAt ?? null) !== (matchIntroBannerRef.current?.startedAt ?? null)) {
          changedForIdle = true;
        }
        applyMatchIntroUpdate(parsedIntro, payload.matchIntroBannerUpdatedAt, isLiveBroadcast);
      }
      if ('awardsCast' in payload) {
        const parsedAwards = payload.awardsCast ? parseAwardsCast(payload.awardsCast) : null;
        if ((parsedAwards?.castedAt ?? null) !== (awardsCastRef.current?.castedAt ?? null)) {
          changedForIdle = true;
        }
        applyAwardsCastUpdate(parsedAwards, payload.awardsCastUpdatedAt, isLiveBroadcast);
      }
      if (typeof payload.homeBannerCast === 'boolean') {
        if (payload.homeBannerCast !== homeBannerCastRef.current) changedForIdle = true;
        applyHomeBannerCastUpdate(
          payload.homeBannerCast,
          payload.homeBannerCastUpdatedAt,
          isLiveBroadcast
        );
      }
      if ('youtubeCast' in payload) {
        const parsedYt = payload.youtubeCast ? parseYouTubeCast(payload.youtubeCast) : null;
        if (
          (parsedYt?.videoId ?? null) !== (youtubeCastRef.current?.videoId ?? null) ||
          (parsedYt?.updatedAt ?? null) !== (youtubeCastRef.current?.updatedAt ?? null)
        ) {
          changedForIdle = true;
        }
        applyYouTubeCastUpdate(parsedYt, payload.youtubeCastUpdatedAt, isLiveBroadcast);
      }
      if ('countdownCast' in payload) {
        const parsedCd = payload.countdownCast ? parseCountdownCast(payload.countdownCast) : null;
        if ((parsedCd?.id ?? null) !== (countdownCastRef.current?.id ?? null)) {
          changedForIdle = true;
        }
        applyCountdownCastUpdate(parsedCd, payload.countdownCastUpdatedAt, isLiveBroadcast);
      }
      if ('soundFx' in payload) {
        handleSoundFx(parseSoundFxTrigger(payload.soundFx), isLiveBroadcast);
      }
      if (typeof payload.noBallSoundUrl === 'string') {
        applyNoBallSoundUpdate(
          payload.noBallSoundUrl,
          payload.noBallSoundUpdatedAt,
          isLiveBroadcast
        );
      }
      if (typeof payload.transitionVideoUrl === 'string') {
        applyTransitionVideoUpdate(
          payload.transitionVideoUrl,
          payload.transitionVideoUpdatedAt,
          isLiveBroadcast
        );
      }
      if (
        !managedByCast &&
        payload.activeCastMatchId &&
        payload.activeCastMatchId !== matchId
      ) {
        const curStatus = bundleRef.current?.match.status;
        const isOldCompleted = curStatus === 'completed' || curStatus === 'abandoned';
        const curDraw = currentActiveDrawRef.current;
        const drawDoneOrNone = !curDraw || curDraw.status === 'completed';
        if (
          isOldCompleted &&
          (payload.fromMatchStart ||
            (drawDoneOrNone && (sawActiveDrawRef.current || payload.layout === 'tv')))
        ) {
          setHandoffCastMatchId(payload.activeCastMatchId);
          return;
        }
      }
      if (
        payload.layout &&
        (!payload.activeCastMatchId || payload.activeCastMatchId === matchId)
      ) {
        if (payload.layout !== layoutOverrideRef.current) changedForIdle = true;
        layoutOverrideAtRef.current = Date.now();
        setLayoutOverride(payload.layout);
      }

      const hasLiveCommand = Boolean(
        payload.layout ||
          payload.screenType ||
          payload.scale ||
          payload.fromMatchStart ||
          (payload.activeCastMatchId && payload.activeCastMatchId !== matchId) ||
          'statusCast' in payload ||
          'statsCastTab' in payload ||
          Boolean(payload.activeAd) ||
          'matchIntroBanner' in payload ||
          'finalistsReveal' in payload ||
          'championCelebration' in payload ||
          'awardsCast' in payload ||
          'homeBannerCast' in payload ||
          'youtubeCast' in payload ||
          'countdownCast' in payload
      );

      if (isLiveBroadcast ? hasLiveCommand : changedForIdle) {
        setShowIdleBanner(false);
        setIdleActivityNonce((n) => n + 1);
      }
    },
    [
      matchId,
      managedByCast,
      applyActiveAdUpdate,
      applyStatusCastUpdate,
      applyStatsCastUpdate,
      applyBannerUpdate,
      applyFinalistsUpdate,
      applyChampionUpdate,
      applyMatchIntroUpdate,
      applyAwardsCastUpdate,
      applyHomeBannerCastUpdate,
      applyYouTubeCastUpdate,
      applyCountdownCastUpdate,
      handleSoundFx,
      applyNoBallSoundUpdate,
      applyTransitionVideoUpdate,
    ]
  );

  useEffect(() => {
    if (externalConfig) {
      applyLedConfigBroadcast(externalConfig, false);
    }
  }, [externalConfig, applyLedConfigBroadcast]);

  useEffect(() => {
    if (!managedByCast && handoffCastMatchId) return;
    const unsubMatch = subscribeLedConfig(matchId, applyLedConfigBroadcast);
    const unsubTournament =
      !managedByCast && tournamentId
        ? subscribeLedConfig(tournamentId, applyLedConfigBroadcast)
        : null;

    const client = getSupabaseClient();
    const wheelChannel =
      client && tournamentId
        ? (() => {
            const ch = client
              .channel(`knockout-wheel-${tournamentId}`)
              .on('broadcast', { event: 'wheel_update' }, (msg) => {
                const payload = msg.payload as { draw?: KnockoutWheelDrawState | null } | undefined;
                if (payload && 'draw' in payload) {
                  const nextDraw = payload.draw ?? null;
                  if (nextDraw) sawActiveDrawRef.current = true;
                  setBroadcastDraw(nextDraw);
                }
                void loadData();
              });
            if (!managedByCast) {
              ch.on(
                'postgres_changes',
                {
                  event: '*',
                  schema: 'public',
                  table: 'matches',
                  filter: `tournament_id=eq.${tournamentId}`,
                },
                () => void loadData()
              ).on(
                'postgres_changes',
                {
                  event: 'INSERT',
                  schema: 'public',
                  table: 'match_events',
                  filter: `tournament_id=eq.${tournamentId}`,
                },
                (payload) => {
                  const row = payload.new as
                    | {
                        event_type?: string;
                        match_id?: string;
                        created_at?: string;
                        payload?: Record<string, unknown>;
                      }
                    | undefined;
                  if (row?.event_type === 'overlay_layout_change' && row.payload) {
                    const evIso =
                      typeof row.payload.updatedAt === 'string'
                        ? row.payload.updatedAt
                        : row.created_at;
                    if (typeof row.payload.adTakeover === 'boolean') {
                      applyActiveAdUpdate(
                        row.payload.adTakeover
                          ? parseActiveAdTakeover(row.payload.activeAd)
                          : null,
                        evIso,
                        true
                      );
                    }
                    if (typeof row.payload.statusCast === 'boolean') {
                      applyStatusCastUpdate(row.payload.statusCast, evIso, true);
                    }
                    if ('statsCastTab' in row.payload) {
                      applyStatsCastUpdate(
                        parseStatsCastTab(row.payload.statsCastTab),
                        evIso,
                        true
                      );
                    }
                    if (
                      'tournamentBannerUrl' in row.payload &&
                      typeof row.payload.tournamentBannerUrl === 'string'
                    ) {
                      applyBannerUpdate(row.payload.tournamentBannerUrl, evIso, true);
                    }
                    if ('finalistsReveal' in row.payload) {
                      applyFinalistsUpdate(
                        parseFinalistsReveal(row.payload.finalistsReveal),
                        evIso,
                        true
                      );
                    }
                    if ('championCelebration' in row.payload) {
                      applyChampionUpdate(
                        parseChampionCelebration(row.payload.championCelebration),
                        evIso,
                        true
                      );
                    }
                    if ('matchIntroBanner' in row.payload) {
                      applyMatchIntroUpdate(
                        parseMatchIntroBanner(row.payload.matchIntroBanner),
                        evIso,
                        true
                      );
                    }
                    if ('awardsCast' in row.payload) {
                      applyAwardsCastUpdate(
                        parseAwardsCast(row.payload.awardsCast),
                        evIso,
                        true
                      );
                    }
                    if (typeof row.payload.homeBannerCast === 'boolean') {
                      applyHomeBannerCastUpdate(row.payload.homeBannerCast, evIso, true);
                    }
                    if ('youtubeCast' in row.payload) {
                      applyYouTubeCastUpdate(
                        parseYouTubeCast(row.payload.youtubeCast),
                        evIso,
                        true
                      );
                    }
                    if ('countdownCast' in row.payload) {
                      applyCountdownCastUpdate(
                        parseCountdownCast(row.payload.countdownCast),
                        evIso,
                        true
                      );
                    }
                    if ('soundFx' in row.payload) {
                      handleSoundFx(parseSoundFxTrigger(row.payload.soundFx), true);
                    }
                    setShowIdleBanner(false);
                    setIdleActivityNonce((n) => n + 1);
                  }
                  if (
                    row?.event_type === 'overlay_layout_change' &&
                    row.payload?.castPin === true &&
                    row.match_id &&
                    row.match_id !== matchId
                  ) {
                    const curStatus = bundleRef.current?.match.status;
                    const isOldCompleted = curStatus === 'completed' || curStatus === 'abandoned';
                    const curDraw = currentActiveDrawRef.current;
                    const drawDoneOrNone = !curDraw || curDraw.status === 'completed';
                    if (
                      isOldCompleted &&
                      (row.payload.fromMatchStart === true ||
                        (drawDoneOrNone &&
                          (sawActiveDrawRef.current || row.payload.layout === 'tv')))
                    ) {
                      setHandoffCastMatchId(row.match_id);
                      return;
                    }
                  }
                  void loadData();
                }
              ).on(
                'postgres_changes',
                {
                  event: 'UPDATE',
                  schema: 'public',
                  table: 'tournaments',
                  filter: `id=eq.${tournamentId}`,
                },
                () => {
                  void loadData();
                }
              );
            }
            return ch.subscribe();
          })()
        : null;

    return () => {
      unsubMatch();
      unsubTournament?.();
      if (client && wheelChannel) void client.removeChannel(wheelChannel);
    };
  }, [
    matchId,
    tournamentId,
    managedByCast,
    handoffCastMatchId,
    loadData,
    applyLedConfigBroadcast,
    applyActiveAdUpdate,
    applyStatusCastUpdate,
    applyStatsCastUpdate,
    applyBannerUpdate,
    applyFinalistsUpdate,
    applyChampionUpdate,
    applyMatchIntroUpdate,
    applyAwardsCastUpdate,
    applyHomeBannerCastUpdate,
    applyYouTubeCastUpdate,
    applyCountdownCastUpdate,
    handleSoundFx,
  ]);

  // Silent keyboard 'F' or double-click fullscreen support + Web Audio unlock
  const syncUnlockedAudio = useCallback(() => {
    void unlockBroadcastAudio().then((ok) => {
      if (ok) {
        setCrowdAmbience({
          enabled: soundEnabledRef.current,
          volume: soundVolumeRef.current,
        });
        setSfxSettings({
          enabled: sfxEnabledRef.current,
          volume: sfxVolumeRef.current,
        });
      }
    });
  }, []);

  useEffect(() => {
    const unsubAudio = subscribeBroadcastAudioState(setAudioBlocked);
    syncUnlockedAudio();
    return () => {
      unsubAudio();
    };
  }, [syncUnlockedAudio]);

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
    const onUserGesture = () => {
      syncUnlockedAudio();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      syncUnlockedAudio();
      if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('click', onUserGesture);
    window.addEventListener('touchend', onUserGesture);
    window.addEventListener('pointerdown', onUserGesture);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', onUserGesture);
      window.removeEventListener('touchend', onUserGesture);
      window.removeEventListener('pointerdown', onUserGesture);
      window.removeEventListener('keydown', onKeyDown);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (flickerTimerRef.current) window.clearTimeout(flickerTimerRef.current);
    };
  }, [toggleFullscreen, syncUnlockedAudio]);

  const matchStatusVal = bundle?.match.status ?? null;

  useEffect(() => {
    const prev = prevMatchStatusForBreakRef.current;
    prevMatchStatusForBreakRef.current = matchStatusVal;
    if (!prev || prev === matchStatusVal) return;
    if (matchStatusVal === 'innings_break' || (prev === 'innings_break' && matchStatusVal === 'live')) {
      setLayoutOverride(null);
    }
  }, [matchStatusVal]);

  const effectiveLayout: OverlayLayout = useMemo(() => {
    if (layoutOverride) return layoutOverride;
    if (!bundle) return 'tv';
    if (bundle.match.status === 'innings_break') return 'full';
    if (bundle.match.status === 'completed' && bundle.match.active_overlay_layout === 'tv') {
      return 'result';
    }
    return bundle.match.active_overlay_layout || 'tv';
  }, [bundle, layoutOverride]);

  const effectiveBannerUrl = useMemo(
    () =>
      resolveEffectiveTournamentBannerUrl(
        bundle?.tournament ?? null,
        bannerUrlOverride
      ),
    [bundle?.tournament, bannerUrlOverride]
  );

  const deliveriesLenVal = bundle?.activeInningsBundle?.deliveries.length ?? 0;
  const isWheelActivelyOpen = Boolean(
    resolvedDrawSnapshot && resolvedDrawSnapshot.status !== 'completed'
  );
  // Only auto-show idle banner BEFORE match play starts; never auto-hide completed match results/status/scorecards.
  const idleBannerEligible = Boolean(
    effectiveBannerUrl &&
      bundle &&
      matchStatusVal !== 'live' &&
      matchStatusVal !== 'innings_break' &&
      matchStatusVal !== 'completed' &&
      matchStatusVal !== 'abandoned' &&
      deliveriesLenVal === 0 &&
      effectiveLayout !== 'result' &&
      effectiveLayout !== 'full' &&
      effectiveLayout !== 'compact' &&
      !countdownCast &&
      !activeAd &&
      !youtubeCast &&
      !championCelebration &&
      !awardsCast &&
      !homeBannerCast &&
      !statusCast &&
      !statsCastTab &&
      !finalistsReveal &&
      !(matchIntroBanner && matchIntroBanner.matchId === bundle.match.id) &&
      !activeBanner &&
      !activeFlicker &&
      !isWheelActivelyOpen
  );

  useEffect(() => {
    setShowIdleBanner(false);
    if (!idleBannerEligible) return;
    const timer = window.setTimeout(() => {
      setShowIdleBanner(true);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [
    idleBannerEligible,
    matchId,
    matchStatusVal,
    deliveriesLenVal,
    layoutOverride,
    bundle?.match.active_overlay_layout,
    screenType,
    scale,
    idleActivityNonce,
  ]);

  useEffect(() => {
    setCustomNoBallSoundUrl(noBallSoundUrl);
  }, [noBallSoundUrl]);

  const activeIntroMatchId =
    matchIntroBanner && bundle && matchIntroBanner.matchId === bundle.match.id
      ? matchIntroBanner.matchId
      : null;
  const activeIntroStartedAt = activeIntroMatchId ? matchIntroBanner?.startedAt ?? '' : '';
  const [introPhase, setIntroPhase] = useState<'toss' | 'lineups'>(() =>
    activeIntroMatchId && resolveMatchIntroRemainingMs(activeIntroStartedAt) <= 0
      ? 'lineups'
      : 'toss'
  );

  useEffect(() => {
    if (!activeIntroMatchId) {
      setIntroPhase('toss');
      return;
    }
    const remainingMs = resolveMatchIntroRemainingMs(activeIntroStartedAt);
    if (remainingMs <= 0) {
      setIntroPhase('lineups');
      return;
    }
    setIntroPhase('toss');
    const timer = window.setTimeout(() => {
      setIntroPhase('lineups');
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [activeIntroMatchId, activeIntroStartedAt]);

  const effectiveIntroPhase: 'toss' | 'lineups' =
    activeIntroMatchId &&
    (introPhase === 'lineups' || resolveMatchIntroRemainingMs(activeIntroStartedAt) <= 0)
      ? 'lineups'
      : 'toss';

  const activeScreenModeKey = useMemo(() => {
    if (!bundle) return null;
    if (activeAd) return 'ad';
    if (youtubeCast) return `youtube:${youtubeCast.videoId}`;
    if (homeBannerCast) return 'home-banner';
    if (championCelebration) return 'champion';
    if (awardsCast) return `awards:${awardsCast.kind}:${awardsCast.castedAt}`;
    if (statsCastTab) return `stats:${statsCastTab}`;
    if (statusCast) return 'status';
    if (finalistsReveal) return 'finalists';
    if (matchIntroBanner && matchIntroBanner.matchId === bundle.match.id) {
      return `intro:${bundle.match.id}:${effectiveIntroPhase}`;
    }
    if (showIdleBanner && idleBannerEligible && effectiveBannerUrl) return 'banner';
    if (isWheelActivelyOpen && resolvedDrawSnapshot) {
      return `wheel:${resolvedDrawSnapshot.roundName}`;
    }
    return `layout:${effectiveLayout}:${bundle.match.id}:${bundle.activeInningsBundle?.innings.innings_number ?? 0}:${bundle.match.status}`;
  }, [
    bundle,
    activeAd,
    youtubeCast,
    homeBannerCast,
    championCelebration,
    awardsCast,
    statsCastTab,
    statusCast,
    finalistsReveal,
    matchIntroBanner,
    effectiveIntroPhase,
    showIdleBanner,
    idleBannerEligible,
    effectiveBannerUrl,
    isWheelActivelyOpen,
    resolvedDrawSnapshot,
    effectiveLayout,
  ]);

  useEffect(() => {
    if (!activeScreenModeKey) return;
    const prev = prevScreenModeKeyRef.current;
    prevScreenModeKeyRef.current = activeScreenModeKey;
    if (!prev || prev === activeScreenModeKey) return;
    if (prev === 'ad' || activeScreenModeKey === 'ad') return;
    setScreenTransitionKey(Date.now());
    if (!embedded && !transitionVideoUrl && sfxEnabledRef.current) {
      playBroadcastTransitionSfx(sfxVolumeRef.current);
    }
  }, [activeScreenModeKey, embedded, transitionVideoUrl]);

  if (!managedByCast && handoffCastMatchId && tournamentId) {
    return (
      <CastDisplayView
        tournamentId={tournamentId}
        initialMatchId={handoffCastMatchId}
        initialScreenType={screenType}
        initialScale={scale}
        hasExplicitScreenParam={hasExplicitScreenParam || hasBroadcastOverrideRef.current}
        hasExplicitSizeParam={hasExplicitSizeParam || hasBroadcastOverrideRef.current}
        embedded={embedded}
      />
    );
  }

  if (loading || !bundle) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-4 bg-black px-6 text-center text-white ${
          embedded ? 'h-full w-full' : 'h-screen w-screen'
        }`}
      >
        {error ? (
          <>
            <p className="max-w-lg font-broadcast text-2xl font-bold uppercase tracking-wider text-slate-200 sm:text-3xl">
              {error}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setLoading(true);
                  void loadData();
                }}
                className="rounded-lg bg-amber-400 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-950 hover:bg-amber-300"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-200 hover:bg-slate-800"
              >
                Reload Page
              </button>
            </div>
          </>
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

  let isFreeHitActive = false;
  for (const d of allDeliveries) {
    if (d.extra_type === 'penalty') continue;
    if (
      d.is_wicket &&
      (d.wicket_type === 'retired_hurt' || d.wicket_type === 'retired_out')
    ) {
      continue;
    }
    if (isFreeHitActive) {
      isFreeHitActive = d.extra_type === 'wide' || d.extra_type === 'no_ball';
    } else {
      isFreeHitActive = d.extra_type === 'no_ball';
    }
  }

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
    effectiveLayout === 'compact' || effectiveLayout === 'result' || statusCast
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
      className={`relative flex w-full flex-col justify-between overflow-x-hidden px-3 py-3 text-white sm:px-6 sm:py-4 ${
        embedded ? 'h-full min-h-full overflow-hidden' : 'min-h-screen lg:h-screen lg:overflow-hidden'
      } ${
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

      {/* Hidden transition video preloader so custom screen transitions start instantaneously */}
      {transitionVideoUrl && (
        <video
          src={transitionVideoUrl}
          preload="auto"
          muted
          playsInline
          className="hidden"
          aria-hidden="true"
        />
      )}

      {/* Full-Screen Broadcast Screen-Change Transition Stinger */}
      {screenTransitionKey !== null && (
        <BroadcastTransitionOverlay
          transitionKey={screenTransitionKey}
          videoUrl={transitionVideoUrl}
          tournamentName={tournament.name}
          brandLogoUrl={brandLogoUrl}
          onDone={() => setScreenTransitionKey(null)}
        />
      )}

      {/* Full-Screen Push Advertisement Takeover (Videos auto-close on end) */}
      {activeAd && <AdTakeoverOverlay activeAd={activeAd} onAutoEnd={handleAdAutoEnded} />}

      {/* Full-Screen YouTube Stadium Cast Takeover */}
      {youtubeCast && !activeAd && <YouTubeCastOverlay youtubeCast={youtubeCast} />}

      {/* 10-to-1 Match Starter Countdown Overlay */}
      {countdownCast && !activeAd && (
        <CountdownCastOverlay
          countdown={countdownCast}
          tournamentName={tournament.name}
          brandLogoUrl={brandLogoUrl}
          isP4={isP4}
          embedded={embedded}
          sfxEnabled={sfxEnabled}
          sfxVolume={sfxVolume}
          onComplete={() => {
            stopCountdownAudio();
            setCountdownCast(null);
          }}
        />
      )}

      {/* Grand Final Champion Celebration & Stadium Roar */}
      {championCelebration && !activeAd && (
        <ChampionCelebrationOverlay
          celebration={championCelebration}
          tournamentName={tournament.name}
          brandLogoUrl={brandLogoUrl}
        />
      )}

      {/* Tournament Honors & Man of the Match Spotlight Cast Overlay */}
      {awardsCast && !activeAd && !championCelebration && (
        <AwardsCastOverlay
          awardsCast={awardsCast}
          tournament={tournament}
          brandLogoUrl={brandLogoUrl}
          isP4={isP4}
        />
      )}

      {/* On-Demand Active Stats Tab Cast Overlay */}
      {statsCastTab && !activeAd && !championCelebration && !awardsCast && (
        <StatsCastOverlay tournament={tournament} tab={statsCastTab} isP4={isP4} />
      )}

      {/* On-Demand Tournament Status Cast Overlay (Controlled from Controller Only) */}
      {statusCast && !activeAd && !championCelebration && !awardsCast && !statsCastTab && (
        <StatusCastOverlay
          tournament={tournament}
          enrolledTeams={bundle.tournamentTeams}
          matches={bundle.tournamentMatches}
          standings={standings}
          isP4={isP4}
        />
      )}

      {/* Auto-Scheduled Grand Finalists Showcase */}
      {finalistsReveal &&
        !activeAd &&
        !championCelebration &&
        !awardsCast &&
        !statusCast &&
        !statsCastTab && (
          <FinalistsRevealOverlay
            finalists={finalistsReveal}
            tournamentName={tournament.name}
            venue={tournament.location || match.venue}
            brandLogoUrl={brandLogoUrl}
            isP4={isP4}
          />
        )}

      {/* Animated Pre-Match Versus & Toss Decision Banner -> 1m -> Playing Lineups (Until Controller Acts) */}
      {matchIntroBanner &&
        matchIntroBanner.matchId === match.id &&
        !activeAd &&
        !championCelebration &&
        !awardsCast &&
        !statusCast &&
        !statsCastTab &&
        !finalistsReveal && (
          <MatchIntroBannerOverlay
            banner={matchIntroBanner}
            tournament={tournament}
            match={match}
            playersById={bundle.playersById}
            phase={effectiveIntroPhase}
            brandLogoUrl={brandLogoUrl}
            isP4={isP4}
          />
        )}

      {/* Manual Home Screen Switch OR Idle Tournament Banner (Auto-appears after 5.5s of inactivity between matches) */}
      {((homeBannerCast && !activeAd && !youtubeCast && !championCelebration) ||
        (showIdleBanner && idleBannerEligible && effectiveBannerUrl)) && (
        <TournamentBannerOverlay
          bannerUrl={effectiveBannerUrl}
          tournamentName={tournament.name}
          seasonOrLocation={tournament.season || tournament.location}
          brandLogoUrl={brandLogoUrl}
          isP4={isP4}
        />
      )}

      {/* Floating one-tap audio unlock shown ONLY when browser autoplay blocks stadium sound */}
      {audioBlocked && !activeAd && !embedded && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            syncUnlockedAudio();
          }}
          className="fixed right-5 bottom-5 z-[75] inline-flex items-center gap-2 rounded-full border border-amber-400/75 bg-black/85 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-amber-300 shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md transition hover:scale-105 hover:bg-amber-400 hover:text-black"
        >
          <Volume2 className="h-4 w-4 animate-pulse" />
          Tap Anywhere to Enable Sound
        </button>
      )}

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
      {activeDraw &&
      activeDraw.stage !== 'final' &&
      (activeDraw.status !== 'completed' || (managedByCast && match.status === 'completed')) ? (
        <main className="relative z-10 flex flex-1 items-center py-2">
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
                    <div className="space-y-1.5">
                      {b.battingRows
                        .filter((r) => r.balls_faced > 0 || r.runs > 0 || r.is_out)
                        .slice(0, 5)
                        .map((bat) => {
                          const p = playersById[bat.player_id];
                          return (
                            <div
                              key={bat.id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/75 px-3.5 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-broadcast text-xl font-extrabold tracking-wide text-white sm:text-2xl">
                                  {p?.full_name ?? 'Batter'}
                                  {!bat.is_out && (
                                    <span className="ml-1 text-amber-400">*</span>
                                  )}
                                </p>
                                <p className="truncate text-xs font-semibold text-slate-300 sm:text-sm">
                                  {bat.dismissal_text}
                                </p>
                              </div>
                              <div className="font-mono-num shrink-0 text-right">
                                <span className="text-xl font-black text-white sm:text-2xl">
                                  {bat.runs}
                                  <span className="ml-1 text-sm font-bold text-slate-300 sm:text-base">
                                    ({bat.balls_faced})
                                  </span>
                                </span>
                                <span className="ml-3 hidden text-xs font-bold text-sky-300 sm:inline sm:text-sm">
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
                        <p className="mb-1 font-broadcast text-xs font-extrabold uppercase tracking-wider text-sky-300 sm:text-sm">
                          {b.bowlingTeam.short_code} Bowling
                        </p>
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {b.bowlingRows.slice(0, 4).map((bw) => {
                            const p = playersById[bw.player_id];
                            return (
                              <div
                                key={bw.id}
                                className="flex items-center justify-between rounded-md bg-slate-950/85 px-3 py-1.5 font-mono-num text-sm sm:text-base"
                              >
                                <span className="truncate font-broadcast text-base font-bold text-slate-100 sm:text-lg">
                                  {p?.full_name ?? 'Bowler'}
                                </span>
                                <span className="ml-2 shrink-0 font-black text-amber-300">
                                  {bw.wickets}-{bw.runs_conceded}{' '}
                                  <span className="text-xs font-bold text-slate-300 sm:text-sm">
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

                  <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2 font-mono-num text-sm font-bold text-slate-200">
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
          <main className="relative z-10 flex flex-1 flex-col gap-3 py-2.5">
            {match.status === 'innings_break' && inn && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/60 bg-gradient-to-r from-amber-500/20 via-[#0d1729] to-sky-500/20 px-5 py-3">
                <div className="flex items-center gap-3">
                  <span className="hud-cut-both bg-amber-400 px-4 py-1 font-broadcast text-sm font-black uppercase tracking-widest text-black sm:text-base">
                    {inn.innings_number === 3 ? 'Super Over Break' : 'Innings Break · Scorecard'}
                  </span>
                  <span className="font-broadcast text-lg font-extrabold uppercase tracking-wide text-white sm:text-2xl">
                    {battingTeam.name}: {inn.total_runs}/{inn.wickets} ({oversDisplay} Ov)
                  </span>
                </div>
                <div className="font-broadcast text-lg font-black uppercase tracking-wider text-sky-300 sm:text-2xl">
                  Target for {bowlingTeam.short_code}: {inn.total_runs + 1} Runs
                </div>
              </div>
            )}
            <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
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
                  <span className="font-broadcast text-3xl font-extrabold text-amber-400 sm:text-4xl">
                    {inn?.total_runs ?? 0}/{inn?.wickets ?? 0}{' '}
                    <span className="text-xl text-slate-200 sm:text-2xl">({oversDisplay})</span>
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
                            : 'bg-slate-900/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-broadcast text-xl font-extrabold tracking-wide text-white sm:text-2xl">
                            {p?.full_name ?? 'Batter'}
                            {b.is_on_strike && (
                              <ShiningCricketBatIcon className="ml-2 inline-block h-6 w-6 align-middle" />
                            )}
                          </p>
                          <p className="truncate text-xs font-semibold text-slate-300 sm:text-sm">
                            {b.dismissal_text}
                          </p>
                        </div>
                        <div className="font-mono-num flex shrink-0 items-baseline gap-4 text-right">
                          <span className="text-2xl font-black text-white sm:text-3xl">
                            {b.runs}
                            <span className="ml-1 text-base font-bold text-slate-300">
                              ({b.balls_faced})
                            </span>
                          </span>
                          <span className="hidden text-sm font-bold text-sky-300 sm:inline">
                            4s:{b.fours} · 6s:{b.sixes}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {inn && (
                <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2.5 font-mono-num text-sm font-bold text-slate-200 sm:text-base">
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
                  <div className="grid grid-cols-12 px-3 font-broadcast text-sm font-extrabold uppercase tracking-wider text-slate-300 sm:text-base">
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
                            : 'bg-slate-900/70'
                        }`}
                      >
                        <span className="col-span-5 truncate font-broadcast text-xl font-extrabold tracking-wide text-white sm:text-2xl">
                          {p?.full_name ?? 'Bowler'}
                        </span>
                        <span className="col-span-2 text-right text-lg font-bold text-slate-200">
                          {bw.overs_display}
                        </span>
                        <span className="col-span-1 text-right text-lg font-bold text-slate-300">
                          {bw.maidens}
                        </span>
                        <span className="col-span-2 text-right text-2xl font-black text-amber-400">
                          {bw.wickets}-{bw.runs_conceded}
                        </span>
                        <span className="col-span-2 text-right text-base font-bold text-sky-300">
                          {Number(bw.economy).toFixed(2)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {inn1Bundle && inn?.innings_number === 2 && (
                <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono-num text-base font-bold text-slate-100">
                  1st Innings: {inn1Bundle.battingTeam.short_code} {inn1Bundle.innings.total_runs}/
                  {inn1Bundle.innings.wickets} ({Math.floor(inn1Bundle.innings.legal_balls / 6)}.
                  {inn1Bundle.innings.legal_balls % 6})
                </div>
              )}
            </section>
            </div>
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
                    {isFreeHitActive && match.status === 'live' && (
                      <span className="hud-cut-both animate-pulse bg-gradient-to-r from-amber-300 via-yellow-400 to-orange-500 px-3.5 py-0.5 font-broadcast text-xs font-black uppercase tracking-[0.2em] text-black shadow-[0_0_20px_rgba(251,191,36,0.65)] sm:text-base">
                        FREE HIT
                      </span>
                    )}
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
                    <span className="font-broadcast text-sm font-bold uppercase tracking-widest text-slate-200">
                      Overs
                    </span>
                    <p className="font-mono-num text-2xl font-black text-white sm:text-4xl">
                      {oversDisplay}
                      <span className="text-xl text-slate-300"> / {displayMaxOvers}</span>
                    </p>
                  </div>
                  <div>
                    <span className="font-broadcast text-sm font-bold uppercase tracking-widest text-slate-200">
                      Run Rate
                    </span>
                    <p className="font-mono-num text-2xl font-black text-sky-300 sm:text-3xl">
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
                  <p className="font-mono-num text-base font-extrabold text-slate-200 sm:hidden">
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
                  <span className="hud-cut-right bg-gradient-to-r from-sky-300 to-sky-500 px-3.5 py-0.5 font-broadcast text-base font-extrabold uppercase tracking-wider text-black sm:text-xl">
                    TARGET {inn.target_runs}
                  </span>
                  <p className="font-broadcast text-2xl font-extrabold uppercase tracking-wide text-white sm:text-4xl">
                    {battingTeam.short_code} NEED{' '}
                    <span className="text-amber-400">{runsNeeded}</span> RUNS IN{' '}
                    <span className="text-amber-400">{ballsRemaining}</span> BALLS
                  </p>
                </div>
                {rrr && (
                  <p className="font-mono-num text-xl font-black text-sky-300 sm:text-3xl">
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
                <p className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-slate-200 sm:text-sm">
                  Partnership
                </p>
                <p className="font-mono-num text-xl font-black text-white sm:text-3xl">
                  {partnershipRuns}{' '}
                  <span className="text-base font-bold text-slate-300">
                    ({partnershipBalls})
                  </span>
                </p>
              </div>
              <div className="px-4 sm:px-6">
                <p className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-slate-200 sm:text-sm">
                  Projected ({displayMaxOvers} Ov)
                </p>
                <p className="font-mono-num text-xl font-black text-amber-400 sm:text-3xl">
                  {projectedScore}
                </p>
              </div>
              <div className="border-t border-slate-800 px-4 pt-2 sm:border-t-0 sm:px-6 sm:pt-0">
                <p className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-slate-200 sm:text-sm">
                  Boundaries
                </p>
                <p className="font-mono-num text-xl font-black text-sky-300 sm:text-3xl">
                  {foursCount}×4 <span className="text-slate-500">·</span>{' '}
                  <span className="text-amber-300">{sixesCount}×6</span>
                </p>
              </div>
              <div className="border-t border-slate-800 px-4 pt-2 sm:border-t-0 sm:px-6 sm:pt-0">
                <p className="font-broadcast text-xs font-extrabold uppercase tracking-widest text-slate-200 sm:text-sm">
                  {lastDismissedPlayer ? 'Last Wicket' : 'Extras'}
                </p>
                <p className="truncate font-broadcast text-xl font-extrabold uppercase text-white sm:text-2xl">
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
                <div className="grid grid-cols-12 items-center border-b border-slate-800 pb-2 font-broadcast text-sm font-extrabold uppercase tracking-widest text-slate-200 sm:text-base">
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
                                ? 'clamp(1.85rem, 3.3vw, 3rem)'
                                : 'clamp(1.55rem, 2.7vw, 2.45rem)'
                              : xlMode
                                ? 'clamp(1.6rem, 2.7vw, 2.4rem)'
                                : 'clamp(1.4rem, 2.3vw, 2.1rem)',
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
                                ? 'clamp(2.1rem, 3.6vw, 3.25rem)'
                                : 'clamp(1.75rem, 2.9vw, 2.7rem)'
                              : xlMode
                                ? 'clamp(1.8rem, 3vw, 2.7rem)'
                                : 'clamp(1.55rem, 2.5vw, 2.35rem)',
                          }}
                        >
                          {b.runs}
                        </span>
                        <span className="ml-1 text-sm font-bold text-slate-200 sm:text-lg">
                          ({b.balls_faced})
                        </span>
                      </div>

                      <span className="col-span-1 text-right font-mono-num text-lg font-extrabold text-sky-300 sm:text-2xl">
                        {b.fours}
                      </span>
                      <span className="col-span-1 text-right font-mono-num text-lg font-extrabold text-amber-300 sm:text-2xl">
                        {b.sixes}
                      </span>
                      <span className="col-span-2 text-right font-mono-num text-base font-bold text-slate-100 sm:text-xl">
                        {Number(b.strike_rate).toFixed(0)}
                      </span>
                    </div>
                  ) : inn && !inn.is_completed && match.status === 'live' ? (
                    <div
                      key={`awaiting-batter-${idx}`}
                      className="flex items-center justify-between rounded-lg border border-dashed border-amber-400/60 bg-amber-500/10 px-4 py-3.5"
                    >
                      <span className="font-broadcast text-lg font-extrabold uppercase tracking-wider text-amber-300 sm:text-xl">
                        Next Batter Entering...
                      </span>
                      <span className="font-broadcast text-xs font-bold uppercase tracking-widest text-slate-300">
                        {idx === 0 ? 'Striker End' : 'Non-Striker End'}
                      </span>
                    </div>
                  ) : null
                )}
              </div>

              {/* Coded Innings Shot Distribution Graphic + Bottom Stats */}
              <div className="mt-3 space-y-3">
                <div className="rounded-lg border border-slate-800/80 bg-slate-950/75 px-3.5 py-2.5">
                  <div className="mb-1.5 flex items-center justify-between font-broadcast text-sm font-bold uppercase tracking-wider text-slate-200">
                    <span>Innings Ball Distribution</span>
                    <span className="font-mono-num text-slate-300">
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
                    <p className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-300 sm:text-sm">
                      Dot Balls
                    </p>
                    <p className="text-lg font-extrabold text-white sm:text-2xl">{dotsCount}</p>
                  </div>
                  <div className="px-3">
                    <p className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-300 sm:text-sm">
                      Extras
                    </p>
                    <p className="text-lg font-extrabold text-orange-300 sm:text-2xl">
                      {inn.extras_total}
                    </p>
                  </div>
                  <div className="pl-3 text-right">
                    <p className="font-broadcast text-xs font-bold uppercase tracking-wider text-slate-300 sm:text-sm">
                      Boundary Share
                    </p>
                    <p className="text-lg font-extrabold text-amber-400 sm:text-2xl">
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
                            ? 'clamp(1.85rem, 3.3vw, 3rem)'
                            : 'clamp(1.55rem, 2.7vw, 2.45rem)'
                          : xlMode
                            ? 'clamp(1.6rem, 2.7vw, 2.45rem)'
                            : 'clamp(1.4rem, 2.3vw, 2.15rem)',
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
                          ? 'clamp(2.25rem, 4vw, 3.6rem)'
                          : 'clamp(1.9rem, 3.3vw, 3rem)'
                        : xlMode
                          ? 'clamp(1.85rem, 3.2vw, 2.85rem)'
                          : 'clamp(1.6rem, 2.7vw, 2.5rem)',
                    }}
                  >
                    {currentBowlerRow
                      ? `${currentBowlerRow.wickets}-${currentBowlerRow.runs_conceded}`
                      : '0-0'}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-200 sm:text-base">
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
  const [scale, setScale] = useState<LedDisplayScale>(initialScale);
  const [wheelSoundEnabled, setWheelSoundEnabled] = useState<boolean>(true);
  const [wheelAudioReady, setWheelAudioReady] = useState<boolean>(false);
  const [wheelActiveAd, setWheelActiveAd] = useState<ActiveAdTakeover | null>(null);
  const [wheelStatusCast, setWheelStatusCast] = useState<boolean>(false);
  const [wheelStatsCastTab, setWheelStatsCastTab] = useState<StatsCastTab | null>(null);
  const [wheelBannerOverride, setWheelBannerOverride] = useState<string | undefined>(undefined);
  const [wheelIdleActivityNonce, setWheelIdleActivityNonce] = useState(0);
  const [showWheelIdleBanner, setShowWheelIdleBanner] = useState(false);
  const [wheelFinalists, setWheelFinalists] = useState<FinalistsRevealState | null>(null);
  const [wheelChampion, setWheelChampion] = useState<ChampionCelebrationState | null>(null);
  const [handedOffMatchId, setHandedOffMatchId] = useState<string | null>(null);
  const wheelAdUpdatedAtRef = useRef<number>(-1);
  const wheelStatusUpdatedAtRef = useRef<number>(-1);
  const wheelStatsCastUpdatedAtRef = useRef<number>(-1);
  const wheelBannerUpdatedAtRef = useRef<number>(-1);
  const wheelFinalistsUpdatedAtRef = useRef<number>(-1);
  const wheelChampionUpdatedAtRef = useRef<number>(-1);
  const hasBroadcastOverrideRef = useRef(false);
  const openedAtRef = useRef<number>(Date.now());
  const initialLiveMatchIdsRef = useRef<Set<string> | null>(null);
  const sawActiveDrawRef = useRef<boolean>(false);
  const broadcastDrawRef = useRef<KnockoutWheelDrawState | null | undefined>(undefined);
  const currentDrawRef = useRef<KnockoutWheelDrawState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void resumeWheelAudioContext().then((ok) => {
      if (ok) setWheelAudioReady(true);
    });
  }, []);

  broadcastDrawRef.current = broadcastDraw;
  const resolvedCurrentDraw =
    broadcastDraw !== undefined
      ? broadcastDraw
      : bundle
        ? parseKnockoutRules(bundle.tournament.rules_json).activeWheelDraw
        : null;
  currentDrawRef.current = resolvedCurrentDraw;
  if (resolvedCurrentDraw) {
    sawActiveDrawRef.current = true;
  }

  const applyWheelAdUpdate = useCallback(
    (nextAd: ActiveAdTakeover | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < wheelAdUpdatedAtRef.current : tsMs <= wheelAdUpdatedAtRef.current) {
        return;
      }
      const effectiveAd = fromLiveBroadcast
        ? nextAd && isAdEndedLocally(nextAd)
          ? null
          : nextAd
        : sanitizeHydratedAd(nextAd);
      wheelAdUpdatedAtRef.current = tsMs;
      setWheelActiveAd(effectiveAd);
      if (fromLiveBroadcast && effectiveAd) {
        setShowWheelIdleBanner(false);
        setWheelIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyWheelStatusCastUpdate = useCallback(
    (active: boolean, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (
        fromLiveBroadcast
          ? tsMs < wheelStatusUpdatedAtRef.current
          : tsMs <= wheelStatusUpdatedAtRef.current
      ) {
        return;
      }
      wheelStatusUpdatedAtRef.current = tsMs;
      setWheelStatusCast(active);
      if (fromLiveBroadcast) {
        setShowWheelIdleBanner(false);
        setWheelIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyWheelStatsCastUpdate = useCallback(
    (nextTab: StatsCastTab | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (
        fromLiveBroadcast
          ? tsMs < wheelStatsCastUpdatedAtRef.current
          : tsMs <= wheelStatsCastUpdatedAtRef.current
      ) {
        return;
      }
      wheelStatsCastUpdatedAtRef.current = tsMs;
      setWheelStatsCastTab(nextTab);
      if (fromLiveBroadcast) {
        setShowWheelIdleBanner(false);
        setWheelIdleActivityNonce((n) => n + 1);
      }
    },
    []
  );

  const applyWheelBannerUpdate = useCallback(
    (nextUrl: string | undefined, updatedAtIso?: string, fromLiveBroadcast = false) => {
      if (nextUrl === undefined) return;
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (
        fromLiveBroadcast
          ? tsMs < wheelBannerUpdatedAtRef.current
          : tsMs <= wheelBannerUpdatedAtRef.current
      ) {
        return;
      }
      wheelBannerUpdatedAtRef.current = tsMs;
      setWheelBannerOverride(!nextUrl && !updatedAtIso ? undefined : nextUrl);
    },
    []
  );

  const applyWheelFinalistsUpdate = useCallback(
    (nextFin: FinalistsRevealState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (
        fromLiveBroadcast
          ? tsMs < wheelFinalistsUpdatedAtRef.current
          : tsMs <= wheelFinalistsUpdatedAtRef.current
      ) {
        return;
      }
      wheelFinalistsUpdatedAtRef.current = tsMs;
      setWheelFinalists(nextFin);
    },
    []
  );

  const applyWheelChampionUpdate = useCallback(
    (nextChamp: ChampionCelebrationState | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (
        fromLiveBroadcast
          ? tsMs < wheelChampionUpdatedAtRef.current
          : tsMs <= wheelChampionUpdatedAtRef.current
      ) {
        return;
      }
      wheelChampionUpdatedAtRef.current = tsMs;
      setWheelChampion(nextChamp);
    },
    []
  );

  const loadData = useCallback(async () => {
    try {
      const data = await withRequestTimeout(
        loadLedWheelBundle(tournamentId),
        10000,
        'Knockout broadcast connection timed out. Please check internet and tap Retry.'
      );
      setBundle(data);
      setError(null);
      const saved = parseTournamentLedConfig(data.tournament.rules_json);
      let resolvedWheelAd = saved.activeAd;
      let resolvedWheelAdTs = saved.activeAdUpdatedAt;
      const wheelClient = getSupabaseClient();
      if (wheelClient) {
        const { data: wheelAdRow } = await wheelClient
          .from('match_events')
          .select('created_at, payload')
          .eq('tournament_id', tournamentId)
          .eq('event_type', 'overlay_layout_change')
          .not('payload->>adTakeover', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const typedAdRow = wheelAdRow as
          | { created_at: string; payload: Record<string, unknown> | null }
          | null
          | undefined;
        if (typedAdRow?.payload && typeof typedAdRow.payload.adTakeover === 'boolean') {
          const adIso =
            typeof typedAdRow.payload.updatedAt === 'string'
              ? typedAdRow.payload.updatedAt
              : typedAdRow.created_at;
          const adMs = new Date(adIso).getTime();
          const curAdMs = resolvedWheelAdTs ? new Date(resolvedWheelAdTs).getTime() || 0 : 0;
          if (!Number.isNaN(adMs) && adMs >= curAdMs) {
            resolvedWheelAd = typedAdRow.payload.adTakeover
              ? parseActiveAdTakeover(typedAdRow.payload.activeAd)
              : null;
            resolvedWheelAdTs = adIso;
          }
        }
      }
      applyWheelAdUpdate(sanitizeHydratedAd(resolvedWheelAd), resolvedWheelAdTs, false);
      applyWheelStatusCastUpdate(saved.statusCast, saved.statusCastUpdatedAt, false);
      applyWheelStatsCastUpdate(saved.statsCastTab, saved.statsCastUpdatedAt, false);
      applyWheelBannerUpdate(saved.tournamentBannerUrl, saved.tournamentBannerUpdatedAt, false);
      applyWheelFinalistsUpdate(saved.finalistsReveal, saved.finalistsRevealUpdatedAt, false);
      applyWheelChampionUpdate(
        saved.championCelebration,
        saved.championCelebrationUpdatedAt,
        false
      );
      if (!hasBroadcastOverrideRef.current) {
        if (!hasExplicitScreenParam) setScreenType(saved.screenType);
        if (!hasExplicitSizeParam) setScale(saved.scale);
        setWheelSoundEnabled(saved.soundEnabled);
      }

      const liveMatches = data.matches
        .filter((m) => m.status === 'live' || m.status === 'innings_break')
        .sort(
          (a, b) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
            b.match_number - a.match_number
        );

      if (initialLiveMatchIdsRef.current === null) {
        initialLiveMatchIdsRef.current = new Set(liveMatches.map((m) => m.id));
      }

      const parsedKo = parseKnockoutRules(data.tournament.rules_json);
      const effectiveDraw =
        broadcastDrawRef.current !== undefined
          ? broadcastDrawRef.current
          : parsedKo.activeWheelDraw;
      if (effectiveDraw) {
        sawActiveDrawRef.current = true;
      }

      const newestLive = liveMatches[0] ?? null;
      if (newestLive && (!effectiveDraw || effectiveDraw.status === 'completed')) {
        const liveStartedMs = newestLive.started_at
          ? new Date(newestLive.started_at).getTime()
          : 0;
        const startedAfterWheelOpened =
          !initialLiveMatchIdsRef.current.has(newestLive.id) ||
          liveStartedMs >= openedAtRef.current - 5_000;
        if (sawActiveDrawRef.current || startedAfterWheelOpened) {
          setHandedOffMatchId(newestLive.id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load LED Wheel display.');
    } finally {
      setLoading(false);
    }
  }, [
    tournamentId,
    hasExplicitScreenParam,
    hasExplicitSizeParam,
    applyWheelAdUpdate,
    applyWheelStatusCastUpdate,
    applyWheelStatsCastUpdate,
    applyWheelBannerUpdate,
    applyWheelFinalistsUpdate,
    applyWheelChampionUpdate,
  ]);

  useEffect(() => {
    if (handedOffMatchId) return;
    void loadData();
    const timer = window.setInterval(() => {
      void loadData();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [loadData, handedOffMatchId]);

  useEffect(() => {
    if (handedOffMatchId) return;
    const unsubCfg = subscribeLedConfig(tournamentId, (payload) => {
      hasBroadcastOverrideRef.current = true;
      if (payload.screenType === 'p4' || payload.screenType === 'tv') {
        setScreenType(payload.screenType);
      }
      if (payload.scale === 'normal' || payload.scale === 'xl') {
        setScale(payload.scale);
      }
      if (typeof payload.soundEnabled === 'boolean') {
        setWheelSoundEnabled(payload.soundEnabled);
      }
      if (typeof payload.tournamentBannerUrl === 'string') {
        applyWheelBannerUpdate(
          payload.tournamentBannerUrl,
          payload.tournamentBannerUpdatedAt,
          true
        );
      }
      if ('activeAd' in payload) {
        applyWheelAdUpdate(
          payload.activeAd ? parseActiveAdTakeover(payload.activeAd) : null,
          payload.activeAdUpdatedAt,
          true
        );
      }
      if (typeof payload.statusCast === 'boolean') {
        applyWheelStatusCastUpdate(payload.statusCast, payload.statusCastUpdatedAt, true);
      }
      if ('statsCastTab' in payload) {
        applyWheelStatsCastUpdate(
          parseStatsCastTab(payload.statsCastTab),
          payload.statsCastUpdatedAt,
          true
        );
      }
      if ('finalistsReveal' in payload) {
        applyWheelFinalistsUpdate(
          payload.finalistsReveal ? parseFinalistsReveal(payload.finalistsReveal) : null,
          payload.finalistsRevealUpdatedAt,
          true
        );
      }
      if ('championCelebration' in payload) {
        applyWheelChampionUpdate(
          payload.championCelebration
            ? parseChampionCelebration(payload.championCelebration)
            : null,
          payload.championCelebrationUpdatedAt,
          true
        );
      }
      if (
        payload.screenType ||
        payload.scale ||
        payload.layout ||
        payload.activeCastMatchId ||
        'statusCast' in payload ||
        'statsCastTab' in payload ||
        'finalistsReveal' in payload ||
        'championCelebration' in payload ||
        'awardsCast' in payload ||
        Boolean(payload.activeAd)
      ) {
        setShowWheelIdleBanner(false);
        setWheelIdleActivityNonce((n) => n + 1);
      }
      if (payload.activeCastMatchId) {
        const curDraw = currentDrawRef.current;
        if (!curDraw || curDraw.status === 'completed' || curDraw.stage === 'final') {
          setHandedOffMatchId(payload.activeCastMatchId);
        } else {
          void loadData();
        }
      }
    });

    const client = getSupabaseClient();
    const channel = client
      ? client
          .channel(`knockout-wheel-${tournamentId}`)
          .on('broadcast', { event: 'wheel_update' }, (msg) => {
            const payload = msg.payload as { draw?: KnockoutWheelDrawState | null } | undefined;
            if (payload && 'draw' in payload) {
              const nextD = payload.draw ?? null;
              if (nextD) sawActiveDrawRef.current = true;
              setBroadcastDraw(nextD);
              setShowWheelIdleBanner(false);
              setWheelIdleActivityNonce((n) => n + 1);
            }
            void loadData();
          })
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'matches', filter: `tournament_id=eq.${tournamentId}` },
            () => void loadData()
          )
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'match_events',
              filter: `tournament_id=eq.${tournamentId}`,
            },
            (payload) => {
              const row = payload.new as
                | {
                    event_type?: string;
                    match_id?: string;
                    created_at?: string;
                    payload?: Record<string, unknown>;
                  }
                | undefined;
              if (row?.event_type === 'overlay_layout_change' && row.payload) {
                const evIso =
                  typeof row.payload.updatedAt === 'string'
                    ? row.payload.updatedAt
                    : row.created_at;
                if (typeof row.payload.adTakeover === 'boolean') {
                  applyWheelAdUpdate(
                    row.payload.adTakeover ? parseActiveAdTakeover(row.payload.activeAd) : null,
                    evIso,
                    true
                  );
                }
                if (typeof row.payload.statusCast === 'boolean') {
                  applyWheelStatusCastUpdate(row.payload.statusCast, evIso, true);
                }
                if ('statsCastTab' in row.payload) {
                  applyWheelStatsCastUpdate(
                    parseStatsCastTab(row.payload.statsCastTab),
                    evIso,
                    true
                  );
                }
                if (
                  'tournamentBannerUrl' in row.payload &&
                  typeof row.payload.tournamentBannerUrl === 'string'
                ) {
                  applyWheelBannerUpdate(row.payload.tournamentBannerUrl, evIso, true);
                }
                if ('finalistsReveal' in row.payload) {
                  applyWheelFinalistsUpdate(
                    parseFinalistsReveal(row.payload.finalistsReveal),
                    evIso,
                    true
                  );
                }
                if ('championCelebration' in row.payload) {
                  applyWheelChampionUpdate(
                    parseChampionCelebration(row.payload.championCelebration),
                    evIso,
                    true
                  );
                }
              }
              if (row?.event_type === 'overlay_layout_change' && row.payload?.castPin === true && row.match_id) {
                const curDraw = currentDrawRef.current;
                if (!curDraw || curDraw.status === 'completed' || curDraw.stage === 'final') {
                  setHandedOffMatchId(row.match_id);
                  return;
                }
              }
              void loadData();
            }
          )
          .subscribe()
      : null;

    return () => {
      unsubCfg();
      if (client && channel) void client.removeChannel(channel);
    };
  }, [
    tournamentId,
    loadData,
    applyWheelAdUpdate,
    applyWheelStatusCastUpdate,
    applyWheelStatsCastUpdate,
    applyWheelBannerUpdate,
    applyWheelFinalistsUpdate,
    applyWheelChampionUpdate,
    handedOffMatchId,
  ]);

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
    if (handedOffMatchId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen, handedOffMatchId]);

  const wheelBannerUrl = useMemo(
    () =>
      resolveEffectiveTournamentBannerUrl(
        bundle?.tournament ?? null,
        wheelBannerOverride
      ),
    [bundle?.tournament, wheelBannerOverride]
  );

  const wheelIdleEligible = Boolean(
    wheelBannerUrl &&
      bundle &&
      !handedOffMatchId &&
      (!resolvedCurrentDraw || resolvedCurrentDraw.status === 'completed') &&
      !wheelActiveAd &&
      !wheelChampion &&
      !wheelStatusCast &&
      !wheelStatsCastTab &&
      !wheelFinalists
  );

  useEffect(() => {
    setShowWheelIdleBanner(false);
    if (!wheelIdleEligible) return;
    const timer = window.setTimeout(() => {
      setShowWheelIdleBanner(true);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [
    wheelIdleEligible,
    resolvedCurrentDraw?.status,
    screenType,
    scale,
    wheelIdleActivityNonce,
  ]);

  if (handedOffMatchId) {
    return (
      <CastDisplayView
        tournamentId={tournamentId}
        initialMatchId={handedOffMatchId}
        initialScreenType={screenType}
        initialScale={scale}
        hasExplicitScreenParam={hasExplicitScreenParam || hasBroadcastOverrideRef.current}
        hasExplicitSizeParam={hasExplicitSizeParam || hasBroadcastOverrideRef.current}
      />
    );
  }

  if (loading || !bundle) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-black px-6 text-center text-white">
        {error ? (
          <>
            <p className="max-w-lg font-broadcast text-2xl font-bold uppercase tracking-wider text-slate-200 sm:text-3xl">
              {error}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setLoading(true);
                  void loadData();
                }}
                className="rounded-lg bg-amber-400 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-950 hover:bg-amber-300"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-200 hover:bg-slate-800"
              >
                Reload Page
              </button>
            </div>
          </>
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
      onClick={() => {
        void resumeWheelAudioContext().then((ok) => {
          if (ok) setWheelAudioReady(true);
        });
      }}
      onDoubleClick={() => void toggleFullscreen()}
      className={`relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden px-3 py-3 text-white sm:px-6 sm:py-4 ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
    >
      {wheelActiveAd && (
        <AdTakeoverOverlay
          activeAd={wheelActiveAd}
          onAutoEnd={() => {
            markAdEndedLocally(wheelActiveAd);
            wheelAdUpdatedAtRef.current = Date.now();
            setWheelActiveAd(null);
            void cancelAdTakeover({
              tournamentId,
              rulesJson: bundle.tournament.rules_json,
            }).catch(() => {});
          }}
        />
      )}
      {wheelChampion && !wheelActiveAd && (
        <ChampionCelebrationOverlay
          celebration={wheelChampion}
          tournamentName={bundle.tournament.name}
          brandLogoUrl={parseTournamentLedConfig(bundle.tournament.rules_json).brandLogoUrl}
        />
      )}
      {wheelStatsCastTab && !wheelActiveAd && !wheelChampion && (
        <StatsCastOverlay
          tournament={bundle.tournament}
          tab={wheelStatsCastTab}
          isP4={isP4}
        />
      )}
      {wheelStatusCast && !wheelActiveAd && !wheelChampion && !wheelStatsCastTab && (
        <StatusCastOverlay
          tournament={bundle.tournament}
          enrolledTeams={bundle.teams}
          matches={bundle.matches}
          standings={[]}
          isP4={isP4}
        />
      )}
      {wheelFinalists &&
        !wheelActiveAd &&
        !wheelChampion &&
        !wheelStatsCastTab &&
        !wheelStatusCast && (
          <FinalistsRevealOverlay
            finalists={wheelFinalists}
            tournamentName={bundle.tournament.name}
            venue={bundle.tournament.location}
            brandLogoUrl={parseTournamentLedConfig(bundle.tournament.rules_json).brandLogoUrl}
            isP4={isP4}
          />
        )}
      {showWheelIdleBanner && wheelIdleEligible && wheelBannerUrl && (
        <TournamentBannerOverlay
          bannerUrl={wheelBannerUrl}
          tournamentName={bundle.tournament.name}
          isP4={isP4}
        />
      )}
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
            {activeDraw && activeDraw.stage !== 'final' ? 'LOTTERY WHEEL' : 'KNOCKOUT BRACKET'}
          </span>
          <h1 className="truncate font-broadcast text-2xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
            {bundle.tournament.name}
          </h1>
        </div>
        <span className="shrink-0 font-broadcast text-base font-bold uppercase tracking-wider text-slate-300 sm:text-xl">
          {bundle.tournament.season || 'Knockout Stage'}
        </span>
      </header>

      {!wheelAudioReady && wheelSoundEnabled && !wheelActiveAd && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void resumeWheelAudioContext().then((ok) => {
              if (ok) setWheelAudioReady(true);
            });
          }}
          className="fixed right-5 bottom-5 z-[75] inline-flex items-center gap-2 rounded-full border border-amber-400/75 bg-black/85 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-amber-300 shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md transition hover:scale-105 hover:bg-amber-400 hover:text-black"
        >
          <Volume2 className="h-4 w-4 animate-pulse" />
          Tap Anywhere to Enable Wheel Sound
        </button>
      )}

      <main className="relative z-10 flex flex-1 items-center py-3">
        {activeDraw && activeDraw.stage !== 'final' ? (
          <KnockoutLotteryWheel
            tournamentId={bundle.tournament.id}
            tournamentName={bundle.tournament.name}
            draw={activeDraw}
            teamsById={teamsById}
            ledMode
            isP4={isP4}
          />
        ) : (
          <div className="w-full">
            <KnockoutBracketView
              tournament={bundle.tournament}
              enrolledTeams={bundle.teams}
              matches={bundle.matches}
              ledMode
              isP4={isP4}
            />
          </div>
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
  initialMatchId?: string | null;
  initialScreenType?: LedScreenType;
  initialScale?: LedDisplayScale;
  hasExplicitScreenParam?: boolean;
  hasExplicitSizeParam?: boolean;
  embedded?: boolean;
}

export function CastDisplayView({
  tournamentId,
  initialMatchId = null,
  initialScreenType = 'p4',
  initialScale = 'normal',
  hasExplicitScreenParam = false,
  hasExplicitSizeParam = false,
  embedded = false,
}: CastDisplayViewProps) {
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(initialMatchId);
  const [screenType, setScreenType] = useState<LedScreenType>(initialScreenType);
  const [scale, setScale] = useState<LedDisplayScale>(initialScale);
  const [externalConfig, setExternalConfig] = useState<Partial<LedDisplayConfig> | null>(null);
  const [castActiveAd, setCastActiveAd] = useState<ActiveAdTakeover | null>(null);
  const [castStatusCast, setCastStatusCast] = useState<boolean>(false);
  const [castStatsCastTab, setCastStatsCastTab] = useState<StatsCastTab | null>(null);
  const [castAwardsCast, setCastAwardsCast] = useState<AwardsCastState | null>(null);
  const [castHomeBannerCast, setCastHomeBannerCast] = useState<boolean>(false);
  const [castYouTubeCast, setCastYouTubeCast] = useState<YouTubeCastState | null>(null);
  const [castCountdownCast, setCastCountdownCast] = useState<CountdownCastState | null>(null);
  const [waitingWheelDraw, setWaitingWheelDraw] = useState<KnockoutWheelDrawState | null | undefined>(
    undefined
  );
  const [castNoBallSoundUrl, setCastNoBallSoundUrl] = useState<string>('');
  const [castTransitionVideoUrl, setCastTransitionVideoUrl] = useState<string>('');
  const [castTransitionKey, setCastTransitionKey] = useState<number | null>(null);
  const [castBannerOverride, setCastBannerOverride] = useState<string | undefined>(undefined);
  const [castIdleActivityNonce, setCastIdleActivityNonce] = useState(0);
  const [showCastIdleBanner, setShowCastIdleBanner] = useState(false);
  const [waitingStatsBundle, setWaitingStatsBundle] = useState<TournamentStatsBundle | null>(null);
  const [castAudioBlocked, setCastAudioBlocked] = useState(false);
  const [hasBroadcastOverride, setHasBroadcastOverride] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pinnedCastAtRef = useRef<number>(initialMatchId ? Date.now() : 0);
  const activeAdUpdatedAtRef = useRef<number>(-1);
  const statusUpdatedAtRef = useRef<number>(-1);
  const statsCastUpdatedAtRef = useRef<number>(-1);
  const bannerUpdatedAtRef = useRef<number>(-1);
  const finalistsUpdatedAtRef = useRef<number>(-1);
  const championUpdatedAtRef = useRef<number>(-1);
  const matchIntroUpdatedAtRef = useRef<number>(-1);
  const awardsCastUpdatedAtRef = useRef<number>(-1);
  const homeBannerCastUpdatedAtRef = useRef<number>(-1);
  const youtubeCastUpdatedAtRef = useRef<number>(-1);
  const countdownCastUpdatedAtRef = useRef<number>(-1);
  const noBallSoundUpdatedAtRef = useRef<number>(-1);
  const transitionVideoUpdatedAtRef = useRef<number>(-1);
  const castSfxEnabledRef = useRef<boolean>(true);
  const castSfxVolumeRef = useRef<number>(85);
  const lastCastSoundNonceRef = useRef<string | null>(null);
  const prevWaitingModeKeyRef = useRef<string | null>(null);
  const activeMatchIdRef = useRef<string | null>(initialMatchId);
  activeMatchIdRef.current = activeMatchId;

  const castActiveAdRef = useRef<ActiveAdTakeover | null>(castActiveAd);
  castActiveAdRef.current = castActiveAd;

  const applyCastAdUpdate = useCallback(
    (nextAd: ActiveAdTakeover | null, updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs)
        ? parsedMs
        : fromLiveBroadcast
          ? Date.now()
          : 0;
      if (fromLiveBroadcast ? tsMs < activeAdUpdatedAtRef.current : tsMs <= activeAdUpdatedAtRef.current) {
        return false;
      }
      const effectiveAd = fromLiveBroadcast
        ? nextAd && isAdEndedLocally(nextAd)
          ? null
          : nextAd
        : sanitizeHydratedAd(nextAd);
      activeAdUpdatedAtRef.current = tsMs;
      setCastActiveAd(effectiveAd);
      if (fromLiveBroadcast && effectiveAd) {
        setShowCastIdleBanner(false);
        setCastIdleActivityNonce((n) => n + 1);
      }
      return true;
    },
    []
  );

  const acceptStatusTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (fromLiveBroadcast ? tsMs < statusUpdatedAtRef.current : tsMs <= statusUpdatedAtRef.current) {
      return false;
    }
    statusUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptStatsCastTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < statsCastUpdatedAtRef.current
        : tsMs <= statsCastUpdatedAtRef.current
    ) {
      return false;
    }
    statsCastUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptBannerTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (fromLiveBroadcast ? tsMs < bannerUpdatedAtRef.current : tsMs <= bannerUpdatedAtRef.current) {
      return false;
    }
    bannerUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptFinalistsTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < finalistsUpdatedAtRef.current
        : tsMs <= finalistsUpdatedAtRef.current
    ) {
      return false;
    }
    finalistsUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptChampionTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < championUpdatedAtRef.current
        : tsMs <= championUpdatedAtRef.current
    ) {
      return false;
    }
    championUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptMatchIntroTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < matchIntroUpdatedAtRef.current
        : tsMs <= matchIntroUpdatedAtRef.current
    ) {
      return false;
    }
    matchIntroUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptAwardsCastTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < awardsCastUpdatedAtRef.current
        : tsMs <= awardsCastUpdatedAtRef.current
    ) {
      return false;
    }
    awardsCastUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptHomeBannerCastTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < homeBannerCastUpdatedAtRef.current
        : tsMs <= homeBannerCastUpdatedAtRef.current
    ) {
      return false;
    }
    homeBannerCastUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptYouTubeCastTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < youtubeCastUpdatedAtRef.current
        : tsMs <= youtubeCastUpdatedAtRef.current
    ) {
      return false;
    }
    youtubeCastUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptCountdownCastTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < countdownCastUpdatedAtRef.current
        : tsMs <= countdownCastUpdatedAtRef.current
    ) {
      return false;
    }
    countdownCastUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const handleCastSoundFx = useCallback(
    (fx: SoundFxTrigger | null | undefined, fromLiveBroadcast = false) => {
      if (!fx) return;
      if (lastCastSoundNonceRef.current === fx.nonce) return;
      if (!fromLiveBroadcast) {
        const ageMs = Date.now() - new Date(fx.triggeredAt).getTime();
        if (!Number.isFinite(ageMs) || ageMs > 12_000) {
          lastCastSoundNonceRef.current = fx.nonce;
          return;
        }
      }
      lastCastSoundNonceRef.current = fx.nonce;
      if (!activeMatchIdRef.current && !embedded && (castSfxEnabledRef.current || fx.action === 'stop')) {
        playSoundboardFx({
          action: fx.action,
          presetId: fx.presetId,
          audioUrl: fx.audioUrl,
          volume: castSfxVolumeRef.current,
          respectBroadcastMute: true,
        });
      }
    },
    [embedded]
  );

  const acceptNoBallSoundTs = useCallback((updatedAtIso?: string, fromLiveBroadcast = false) => {
    const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
    if (
      fromLiveBroadcast
        ? tsMs < noBallSoundUpdatedAtRef.current
        : tsMs <= noBallSoundUpdatedAtRef.current
    ) {
      return false;
    }
    noBallSoundUpdatedAtRef.current = tsMs;
    return true;
  }, []);

  const acceptTransitionVideoTs = useCallback(
    (updatedAtIso?: string, fromLiveBroadcast = false) => {
      const parsedMs = updatedAtIso ? new Date(updatedAtIso).getTime() : NaN;
      const tsMs = Number.isFinite(parsedMs) ? parsedMs : fromLiveBroadcast ? Date.now() : 0;
      if (
        fromLiveBroadcast
          ? tsMs < transitionVideoUpdatedAtRef.current
          : tsMs <= transitionVideoUpdatedAtRef.current
      ) {
        return false;
      }
      transitionVideoUpdatedAtRef.current = tsMs;
      return true;
    },
    []
  );

  const handleCastAdAutoEnded = useCallback(() => {
    markAdEndedLocally(castActiveAdRef.current);
    const nowIso = new Date().toISOString();
    activeAdUpdatedAtRef.current = new Date(nowIso).getTime();
    setCastActiveAd(null);
    setExternalConfig((prev) => ({
      ...(prev ?? {}),
      activeAd: null,
      activeAdUpdatedAt: nowIso,
    }));
    void cancelAdTakeover({
      tournamentId,
      matchId: activeMatchId,
      rulesJson: tournament?.rules_json ?? null,
    }).catch(() => {});
  }, [tournamentId, activeMatchId, tournament?.rules_json]);

  const resolveCast = useCallback(async () => {
    try {
      const res = await withRequestTimeout(
        resolveTournamentCastMatchId(tournamentId),
        10000,
        'Cast Display connection timed out. Please check internet and tap Retry.'
      );
      setTournament(res.tournament);
      setError(null);
      const adAccepted = applyCastAdUpdate(
        res.savedConfig.activeAd,
        res.savedConfig.activeAdUpdatedAt,
        false
      );
      const statusAccepted = acceptStatusTs(res.savedConfig.statusCastUpdatedAt, false);
      if (statusAccepted) {
        setCastStatusCast(res.savedConfig.statusCast);
      }
      const statsCastAccepted = acceptStatsCastTs(res.savedConfig.statsCastUpdatedAt, false);
      if (statsCastAccepted) {
        setCastStatsCastTab(res.savedConfig.statsCastTab);
      }
      const bannerAccepted =
        typeof res.savedConfig.tournamentBannerUrl === 'string' &&
        acceptBannerTs(res.savedConfig.tournamentBannerUpdatedAt, false);
      if (bannerAccepted) {
        setCastBannerOverride(
          !res.savedConfig.tournamentBannerUrl && !res.savedConfig.tournamentBannerUpdatedAt
            ? undefined
            : res.savedConfig.tournamentBannerUrl
        );
      }
      const finalistsAccepted = acceptFinalistsTs(res.savedConfig.finalistsRevealUpdatedAt, false);
      const championAccepted = acceptChampionTs(res.savedConfig.championCelebrationUpdatedAt, false);
      const introAccepted = acceptMatchIntroTs(res.savedConfig.matchIntroBannerUpdatedAt, false);
      const awardsAccepted = acceptAwardsCastTs(res.savedConfig.awardsCastUpdatedAt, false);
      if (awardsAccepted) {
        setCastAwardsCast(res.savedConfig.awardsCast);
      }
      const homeBannerAccepted = acceptHomeBannerCastTs(
        res.savedConfig.homeBannerCastUpdatedAt,
        false
      );
      if (homeBannerAccepted) {
        setCastHomeBannerCast(res.savedConfig.homeBannerCast);
      }
      const ytAccepted = acceptYouTubeCastTs(res.savedConfig.youtubeCastUpdatedAt, false);
      if (ytAccepted) {
        setCastYouTubeCast(res.savedConfig.youtubeCast);
      }
      const cdAccepted = acceptCountdownCastTs(res.savedConfig.countdownCastUpdatedAt, false);
      if (cdAccepted) {
        const activeCd = isCountdownCastActive(res.savedConfig.countdownCast)
          ? res.savedConfig.countdownCast
          : null;
        if (!activeCd) stopCountdownAudio();
        setCastCountdownCast(activeCd);
      }
      if (!res.activeMatchId && res.savedConfig.soundFx) {
        handleCastSoundFx(res.savedConfig.soundFx, false);
      }
      const noBallAccepted = acceptNoBallSoundTs(res.savedConfig.noBallSoundUpdatedAt, false);
      if (noBallAccepted) {
        setCastNoBallSoundUrl(res.savedConfig.noBallSoundUrl);
      }
      const transitionAccepted = acceptTransitionVideoTs(
        res.savedConfig.transitionVideoUpdatedAt,
        false
      );
      if (transitionAccepted) {
        setCastTransitionVideoUrl(res.savedConfig.transitionVideoUrl);
      }

      const mergeIfChanged = (
        prev: Partial<LedDisplayConfig> | null,
        patch: Partial<LedDisplayConfig>
      ): Partial<LedDisplayConfig> | null => {
        const entries = Object.entries(patch) as [keyof LedDisplayConfig, unknown][];
        if (
          prev &&
          entries.every(([k, v]) => prev[k] === v)
        ) {
          return prev;
        }
        return { ...(prev ?? {}), ...patch };
      };

      if (!hasBroadcastOverride) {
        if (!hasExplicitScreenParam) setScreenType(res.savedConfig.screenType);
        if (!hasExplicitSizeParam) setScale(res.savedConfig.scale);
        castSfxEnabledRef.current = embedded ? false : res.savedConfig.sfxEnabled;
        castSfxVolumeRef.current = embedded ? 0 : res.savedConfig.sfxVolume;
        if (!res.activeMatchId && !embedded) {
          setCrowdAmbience({
            enabled: res.savedConfig.soundEnabled,
            volume: res.savedConfig.soundVolume,
          });
          setSfxSettings({
            enabled: res.savedConfig.sfxEnabled,
            volume: res.savedConfig.sfxVolume,
          });
        }
        const patch: Partial<LedDisplayConfig> = {
          screenType: hasExplicitScreenParam ? initialScreenType : res.savedConfig.screenType,
          scale: hasExplicitSizeParam ? initialScale : res.savedConfig.scale,
          soundEnabled: embedded ? false : res.savedConfig.soundEnabled,
          soundVolume: embedded ? 0 : res.savedConfig.soundVolume,
          sfxEnabled: embedded ? false : res.savedConfig.sfxEnabled,
          sfxVolume: embedded ? 0 : res.savedConfig.sfxVolume,
          brandLogoUrl: res.savedConfig.brandLogoUrl,
          ...(bannerAccepted
            ? {
                tournamentBannerUrl: res.savedConfig.tournamentBannerUrl,
                tournamentBannerUpdatedAt: res.savedConfig.tournamentBannerUpdatedAt,
              }
            : {}),
          ...(adAccepted
            ? {
                activeAd: res.savedConfig.activeAd,
                activeAdUpdatedAt: res.savedConfig.activeAdUpdatedAt,
              }
            : {}),
          ...(statusAccepted
            ? {
                statusCast: res.savedConfig.statusCast,
                statusCastUpdatedAt: res.savedConfig.statusCastUpdatedAt,
              }
            : {}),
          ...(statsCastAccepted
            ? {
                statsCastTab: res.savedConfig.statsCastTab,
                statsCastUpdatedAt: res.savedConfig.statsCastUpdatedAt,
              }
            : {}),
          ...(finalistsAccepted
            ? {
                finalistsReveal: res.savedConfig.finalistsReveal,
                finalistsRevealUpdatedAt: res.savedConfig.finalistsRevealUpdatedAt,
              }
            : {}),
          ...(championAccepted
            ? {
                championCelebration: res.savedConfig.championCelebration,
                championCelebrationUpdatedAt: res.savedConfig.championCelebrationUpdatedAt,
              }
            : {}),
          ...(introAccepted
            ? {
                matchIntroBanner: res.savedConfig.matchIntroBanner,
                matchIntroBannerUpdatedAt: res.savedConfig.matchIntroBannerUpdatedAt,
              }
            : {}),
          ...(awardsAccepted
            ? {
                awardsCast: res.savedConfig.awardsCast,
                awardsCastUpdatedAt: res.savedConfig.awardsCastUpdatedAt,
              }
            : {}),
          ...(homeBannerAccepted
            ? {
                homeBannerCast: res.savedConfig.homeBannerCast,
                homeBannerCastUpdatedAt: res.savedConfig.homeBannerCastUpdatedAt,
              }
            : {}),
          ...(ytAccepted
            ? {
                youtubeCast: res.savedConfig.youtubeCast,
                youtubeCastUpdatedAt: res.savedConfig.youtubeCastUpdatedAt,
              }
            : {}),
          ...(cdAccepted
            ? {
                countdownCast: isCountdownCastActive(res.savedConfig.countdownCast)
                  ? res.savedConfig.countdownCast
                  : null,
                countdownCastUpdatedAt: res.savedConfig.countdownCastUpdatedAt,
              }
            : {}),
          ...(res.savedConfig.soundFx
            ? {
                soundFx: res.savedConfig.soundFx,
                soundFxUpdatedAt: res.savedConfig.soundFxUpdatedAt,
              }
            : {}),
          ...(noBallAccepted
            ? {
                noBallSoundUrl: res.savedConfig.noBallSoundUrl,
                noBallSoundUpdatedAt: res.savedConfig.noBallSoundUpdatedAt,
              }
            : {}),
          ...(transitionAccepted
            ? {
                transitionVideoUrl: res.savedConfig.transitionVideoUrl,
                transitionVideoUpdatedAt: res.savedConfig.transitionVideoUpdatedAt,
              }
            : {}),
        };
        setExternalConfig((prev) => mergeIfChanged(prev, patch));
      } else if (
        adAccepted ||
        statusAccepted ||
        statsCastAccepted ||
        bannerAccepted ||
        finalistsAccepted ||
        championAccepted ||
        introAccepted ||
        awardsAccepted ||
        homeBannerAccepted ||
        ytAccepted ||
        cdAccepted ||
        Boolean(res.savedConfig.soundFx) ||
        noBallAccepted ||
        transitionAccepted
      ) {
        const patch: Partial<LedDisplayConfig> = {
          ...(bannerAccepted
            ? {
                tournamentBannerUrl: res.savedConfig.tournamentBannerUrl,
                tournamentBannerUpdatedAt: res.savedConfig.tournamentBannerUpdatedAt,
              }
            : {}),
          ...(adAccepted
            ? {
                activeAd: res.savedConfig.activeAd,
                activeAdUpdatedAt: res.savedConfig.activeAdUpdatedAt,
              }
            : {}),
          ...(statusAccepted
            ? {
                statusCast: res.savedConfig.statusCast,
                statusCastUpdatedAt: res.savedConfig.statusCastUpdatedAt,
              }
            : {}),
          ...(statsCastAccepted
            ? {
                statsCastTab: res.savedConfig.statsCastTab,
                statsCastUpdatedAt: res.savedConfig.statsCastUpdatedAt,
              }
            : {}),
          ...(finalistsAccepted
            ? {
                finalistsReveal: res.savedConfig.finalistsReveal,
                finalistsRevealUpdatedAt: res.savedConfig.finalistsRevealUpdatedAt,
              }
            : {}),
          ...(championAccepted
            ? {
                championCelebration: res.savedConfig.championCelebration,
                championCelebrationUpdatedAt: res.savedConfig.championCelebrationUpdatedAt,
              }
            : {}),
          ...(introAccepted
            ? {
                matchIntroBanner: res.savedConfig.matchIntroBanner,
                matchIntroBannerUpdatedAt: res.savedConfig.matchIntroBannerUpdatedAt,
              }
            : {}),
          ...(awardsAccepted
            ? {
                awardsCast: res.savedConfig.awardsCast,
                awardsCastUpdatedAt: res.savedConfig.awardsCastUpdatedAt,
              }
            : {}),
          ...(homeBannerAccepted
            ? {
                homeBannerCast: res.savedConfig.homeBannerCast,
                homeBannerCastUpdatedAt: res.savedConfig.homeBannerCastUpdatedAt,
              }
            : {}),
          ...(ytAccepted
            ? {
                youtubeCast: res.savedConfig.youtubeCast,
                youtubeCastUpdatedAt: res.savedConfig.youtubeCastUpdatedAt,
              }
            : {}),
          ...(cdAccepted
            ? {
                countdownCast: isCountdownCastActive(res.savedConfig.countdownCast)
                  ? res.savedConfig.countdownCast
                  : null,
                countdownCastUpdatedAt: res.savedConfig.countdownCastUpdatedAt,
              }
            : {}),
          ...(res.savedConfig.soundFx
            ? {
                soundFx: res.savedConfig.soundFx,
                soundFxUpdatedAt: res.savedConfig.soundFxUpdatedAt,
              }
            : {}),
          ...(noBallAccepted
            ? {
                noBallSoundUrl: res.savedConfig.noBallSoundUrl,
                noBallSoundUpdatedAt: res.savedConfig.noBallSoundUpdatedAt,
              }
            : {}),
          ...(transitionAccepted
            ? {
                transitionVideoUrl: res.savedConfig.transitionVideoUrl,
                transitionVideoUpdatedAt: res.savedConfig.transitionVideoUpdatedAt,
              }
            : {}),
        };
        setExternalConfig((prev) => mergeIfChanged(prev, patch));
      }
      // Short grace window (8s) while an instant broadcast's DB write settles
      if (Date.now() - pinnedCastAtRef.current > 8_000) {
        if (res.activeMatchId !== activeMatchIdRef.current) {
          setExternalConfig((prev) => ({
            ...(prev ?? {}),
            layout: undefined,
            activeCastMatchId: res.activeMatchId ?? undefined,
          }));
        }
        setActiveMatchId(res.activeMatchId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Cast LED Display.');
    } finally {
      setLoading(false);
    }
  }, [
    tournamentId,
    embedded,
    hasBroadcastOverride,
    hasExplicitScreenParam,
    hasExplicitSizeParam,
    initialScreenType,
    initialScale,
    applyCastAdUpdate,
    acceptStatusTs,
    acceptStatsCastTs,
    acceptBannerTs,
    acceptFinalistsTs,
    acceptChampionTs,
    acceptMatchIntroTs,
    acceptAwardsCastTs,
    acceptHomeBannerCastTs,
    acceptYouTubeCastTs,
    acceptCountdownCastTs,
    handleCastSoundFx,
    acceptNoBallSoundTs,
    acceptTransitionVideoTs,
  ]);

  useEffect(() => {
    void resolveCast();
    const timer = window.setInterval(() => {
      void resolveCast();
    }, 10000);
    return () => {
      window.clearInterval(timer);
    };
  }, [resolveCast]);

  useEffect(() => {
    if (embedded) return;
    const unsubAudio = subscribeBroadcastAudioState(setCastAudioBlocked);
    const unlockNow = () => {
      void unlockBroadcastAudio();
    };
    unlockNow();
    window.addEventListener('click', unlockNow);
    window.addEventListener('touchend', unlockNow);
    window.addEventListener('keydown', unlockNow);
    return () => {
      unsubAudio();
      window.removeEventListener('click', unlockNow);
      window.removeEventListener('touchend', unlockNow);
      window.removeEventListener('keydown', unlockNow);
      setAdAudioSilenced(false);
      setStadiumAmbience({ enabled: false, volume: 0 });
    };
  }, [embedded]);

  useEffect(() => {
    const unsubCfg = subscribeLedConfig(tournamentId, (payload) => {
      setHasBroadcastOverride(true);
      if (payload.screenType === 'p4' || payload.screenType === 'tv') {
        setScreenType(payload.screenType);
      }
      if (payload.scale === 'normal' || payload.scale === 'xl') {
        setScale(payload.scale);
      }
      const matchSwitched = Boolean(
        payload.activeCastMatchId && payload.activeCastMatchId !== activeMatchIdRef.current
      );
      if (payload.activeCastMatchId) {
        pinnedCastAtRef.current = Date.now();
        setActiveMatchId(payload.activeCastMatchId);
      }
      if ('activeAd' in payload) {
        applyCastAdUpdate(
          payload.activeAd ? parseActiveAdTakeover(payload.activeAd) : null,
          payload.activeAdUpdatedAt,
          true
        );
      }
      if (typeof payload.statusCast === 'boolean') {
        if (acceptStatusTs(payload.statusCastUpdatedAt, true)) {
          setCastStatusCast(payload.statusCast);
        }
      }
      if ('statsCastTab' in payload) {
        if (acceptStatsCastTs(payload.statsCastUpdatedAt, true)) {
          setCastStatsCastTab(parseStatsCastTab(payload.statsCastTab));
        }
      }
      if (typeof payload.tournamentBannerUrl === 'string') {
        if (acceptBannerTs(payload.tournamentBannerUpdatedAt, true)) {
          setCastBannerOverride(payload.tournamentBannerUrl);
        }
      }
      if ('finalistsReveal' in payload) {
        acceptFinalistsTs(payload.finalistsRevealUpdatedAt, true);
      }
      if ('championCelebration' in payload) {
        acceptChampionTs(payload.championCelebrationUpdatedAt, true);
      }
      if ('matchIntroBanner' in payload) {
        acceptMatchIntroTs(payload.matchIntroBannerUpdatedAt, true);
      }
      if ('awardsCast' in payload) {
        if (acceptAwardsCastTs(payload.awardsCastUpdatedAt, true)) {
          setCastAwardsCast(parseAwardsCast(payload.awardsCast));
        }
      }
      if (typeof payload.homeBannerCast === 'boolean') {
        if (acceptHomeBannerCastTs(payload.homeBannerCastUpdatedAt, true)) {
          setCastHomeBannerCast(payload.homeBannerCast);
        }
      }
      if ('youtubeCast' in payload) {
        if (acceptYouTubeCastTs(payload.youtubeCastUpdatedAt, true)) {
          setCastYouTubeCast(parseYouTubeCast(payload.youtubeCast));
        }
      }
      if ('countdownCast' in payload) {
        if (acceptCountdownCastTs(payload.countdownCastUpdatedAt, true)) {
          const parsedCd = parseCountdownCast(payload.countdownCast);
          const activeCd = isCountdownCastActive(parsedCd) ? parsedCd : null;
          if (!activeCd) stopCountdownAudio();
          setCastCountdownCast(activeCd);
        }
      }
      if ('soundFx' in payload && !activeMatchIdRef.current) {
        handleCastSoundFx(parseSoundFxTrigger(payload.soundFx), true);
      }
      if (typeof payload.noBallSoundUrl === 'string') {
        if (acceptNoBallSoundTs(payload.noBallSoundUpdatedAt, true)) {
          setCastNoBallSoundUrl(payload.noBallSoundUrl);
        }
      }
      if (typeof payload.transitionVideoUrl === 'string') {
        if (acceptTransitionVideoTs(payload.transitionVideoUpdatedAt, true)) {
          setCastTransitionVideoUrl(payload.transitionVideoUrl);
        }
      }
      if (
        payload.screenType ||
        payload.scale ||
        payload.layout ||
        payload.activeCastMatchId ||
        payload.fromMatchStart ||
        'statusCast' in payload ||
        'statsCastTab' in payload ||
        'matchIntroBanner' in payload ||
        'finalistsReveal' in payload ||
        'championCelebration' in payload ||
        'awardsCast' in payload ||
        'homeBannerCast' in payload ||
        'youtubeCast' in payload ||
        'countdownCast' in payload ||
        Boolean(payload.activeAd)
      ) {
        setShowCastIdleBanner(false);
        setCastIdleActivityNonce((n) => n + 1);
      }
      setExternalConfig((prev) => {
        const merged: Partial<LedDisplayConfig> = {
          ...(prev ?? {}),
          ...payload,
          ...(embedded ? { soundEnabled: false, soundVolume: 0, sfxEnabled: false, sfxVolume: 0 } : {}),
        };
        if (matchSwitched) {
          merged.layout = payload.layout;
          merged.activeCastMatchId = payload.activeCastMatchId;
        } else if (payload.layout && !payload.activeCastMatchId) {
          merged.activeCastMatchId = activeMatchIdRef.current ?? undefined;
        }
        if (
          !embedded &&
          (typeof payload.soundEnabled === 'boolean' ||
            typeof payload.soundVolume === 'number')
        ) {
          setCrowdAmbience({
            enabled: merged.soundEnabled ?? true,
            volume: merged.soundVolume ?? 40,
          });
        }
        if (
          !embedded &&
          (typeof payload.sfxEnabled === 'boolean' ||
            typeof payload.sfxVolume === 'number')
        ) {
          castSfxEnabledRef.current = merged.sfxEnabled ?? true;
          castSfxVolumeRef.current = merged.sfxVolume ?? 85;
          setSfxSettings({
            enabled: castSfxEnabledRef.current,
            volume: castSfxVolumeRef.current,
          });
        }
        return merged;
      });
    });

    const client = getSupabaseClient();
    const dbChannel = client
      ? client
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
            {
              event: 'INSERT',
              schema: 'public',
              table: 'match_events',
              filter: `tournament_id=eq.${tournamentId}`,
            },
            (payload) => {
              const row = payload.new as
                | {
                    event_type?: string;
                    match_id?: string;
                    created_at?: string;
                    payload?: Record<string, unknown>;
                  }
                | undefined;
              if (row?.event_type === 'overlay_layout_change' && row.payload?.castPin === true) {
                if (row.match_id) {
                  pinnedCastAtRef.current = Date.now();
                  setActiveMatchId(row.match_id);
                }
                const nextCfg: Partial<LedDisplayConfig> = {};
                if (
                  row.payload.screenType === 'p4' ||
                  row.payload.screenType === 'tv'
                ) {
                  nextCfg.screenType = row.payload.screenType;
                  setScreenType(row.payload.screenType);
                }
                if (row.payload.scale === 'normal' || row.payload.scale === 'xl') {
                  nextCfg.scale = row.payload.scale;
                  setScale(row.payload.scale);
                }
                if (!embedded && typeof row.payload.soundEnabled === 'boolean') {
                  nextCfg.soundEnabled = row.payload.soundEnabled;
                }
                if (!embedded && typeof row.payload.soundVolume === 'number') {
                  nextCfg.soundVolume = row.payload.soundVolume;
                }
                if (!embedded && typeof row.payload.sfxEnabled === 'boolean') {
                  nextCfg.sfxEnabled = row.payload.sfxEnabled;
                  castSfxEnabledRef.current = row.payload.sfxEnabled;
                }
                if (!embedded && typeof row.payload.sfxVolume === 'number') {
                  nextCfg.sfxVolume = row.payload.sfxVolume;
                  castSfxVolumeRef.current = row.payload.sfxVolume;
                }
                const pinSwitched = Boolean(
                  row.match_id && row.match_id !== activeMatchIdRef.current
                );
                if (typeof row.payload.layout === 'string') {
                  nextCfg.layout = row.payload.layout as OverlayLayout;
                } else if (pinSwitched) {
                  nextCfg.layout = undefined;
                }
                if (row.match_id) {
                  nextCfg.activeCastMatchId = row.match_id;
                }
                setExternalConfig((prev) => ({ ...(prev ?? {}), ...nextCfg }));
              }
              if (row?.event_type === 'overlay_layout_change' && row.payload) {
                const evIso =
                  typeof row.payload.updatedAt === 'string'
                    ? row.payload.updatedAt
                    : row.created_at;
                const overlayPatch: Partial<LedDisplayConfig> = {};
                if (typeof row.payload.adTakeover === 'boolean') {
                  const nextAd = row.payload.adTakeover
                    ? parseActiveAdTakeover(row.payload.activeAd)
                    : null;
                  if (applyCastAdUpdate(nextAd, evIso, true)) {
                    overlayPatch.activeAd = nextAd;
                    overlayPatch.activeAdUpdatedAt = evIso;
                  }
                }
                if (typeof row.payload.statusCast === 'boolean' && acceptStatusTs(evIso, true)) {
                  setCastStatusCast(row.payload.statusCast);
                  overlayPatch.statusCast = row.payload.statusCast;
                  overlayPatch.statusCastUpdatedAt = evIso;
                }
                if ('statsCastTab' in row.payload && acceptStatsCastTs(evIso, true)) {
                  const nextTab = parseStatsCastTab(row.payload.statsCastTab);
                  setCastStatsCastTab(nextTab);
                  overlayPatch.statsCastTab = nextTab;
                  overlayPatch.statsCastUpdatedAt = evIso;
                }
                if (
                  'tournamentBannerUrl' in row.payload &&
                  typeof row.payload.tournamentBannerUrl === 'string' &&
                  acceptBannerTs(evIso, true)
                ) {
                  setCastBannerOverride(row.payload.tournamentBannerUrl);
                  overlayPatch.tournamentBannerUrl = row.payload.tournamentBannerUrl;
                  overlayPatch.tournamentBannerUpdatedAt = evIso;
                }
                if ('finalistsReveal' in row.payload && acceptFinalistsTs(evIso, true)) {
                  overlayPatch.finalistsReveal = parseFinalistsReveal(row.payload.finalistsReveal);
                  overlayPatch.finalistsRevealUpdatedAt = evIso;
                }
                if ('championCelebration' in row.payload && acceptChampionTs(evIso, true)) {
                  overlayPatch.championCelebration = parseChampionCelebration(
                    row.payload.championCelebration
                  );
                  overlayPatch.championCelebrationUpdatedAt = evIso;
                }
                if ('matchIntroBanner' in row.payload && acceptMatchIntroTs(evIso, true)) {
                  overlayPatch.matchIntroBanner = parseMatchIntroBanner(
                    row.payload.matchIntroBanner
                  );
                  overlayPatch.matchIntroBannerUpdatedAt = evIso;
                }
                if ('awardsCast' in row.payload && acceptAwardsCastTs(evIso, true)) {
                  const nextAwards = parseAwardsCast(row.payload.awardsCast);
                  setCastAwardsCast(nextAwards);
                  overlayPatch.awardsCast = nextAwards;
                  overlayPatch.awardsCastUpdatedAt = evIso;
                }
                if (
                  typeof row.payload.homeBannerCast === 'boolean' &&
                  acceptHomeBannerCastTs(evIso, true)
                ) {
                  setCastHomeBannerCast(row.payload.homeBannerCast);
                  overlayPatch.homeBannerCast = row.payload.homeBannerCast;
                  overlayPatch.homeBannerCastUpdatedAt = evIso;
                }
                if ('youtubeCast' in row.payload && acceptYouTubeCastTs(evIso, true)) {
                  const nextYt = parseYouTubeCast(row.payload.youtubeCast);
                  setCastYouTubeCast(nextYt);
                  overlayPatch.youtubeCast = nextYt;
                  overlayPatch.youtubeCastUpdatedAt = evIso;
                }
                if ('countdownCast' in row.payload && acceptCountdownCastTs(evIso, true)) {
                  const parsedCd = parseCountdownCast(row.payload.countdownCast);
                  const activeCd = isCountdownCastActive(parsedCd) ? parsedCd : null;
                  if (!activeCd) stopCountdownAudio();
                  setCastCountdownCast(activeCd);
                  overlayPatch.countdownCast = activeCd;
                  overlayPatch.countdownCastUpdatedAt = evIso;
                }
                if ('soundFx' in row.payload) {
                  const nextFx = parseSoundFxTrigger(row.payload.soundFx);
                  if (nextFx) {
                    if (!activeMatchIdRef.current) {
                      handleCastSoundFx(nextFx, true);
                    }
                    overlayPatch.soundFx = nextFx;
                    overlayPatch.soundFxUpdatedAt = nextFx.triggeredAt;
                  }
                }
                if (Object.keys(overlayPatch).length > 0) {
                  setExternalConfig((prev) => ({ ...(prev ?? {}), ...overlayPatch }));
                }
                setShowCastIdleBanner(false);
                setCastIdleActivityNonce((n) => n + 1);
              }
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
          .subscribe()
      : null;

    const wheelWaitChannel =
      client && !activeMatchId
        ? client
            .channel(`cast-wait-wheel-${tournamentId}`)
            .on('broadcast', { event: 'wheel_update' }, (msg) => {
              const payload = msg.payload as { draw?: KnockoutWheelDrawState | null } | undefined;
              if (payload && 'draw' in payload) {
                setWaitingWheelDraw(payload.draw ?? null);
                setShowCastIdleBanner(false);
                setCastIdleActivityNonce((n) => n + 1);
              }
              void resolveCast();
            })
            .subscribe()
        : null;

    return () => {
      unsubCfg();
      if (client && dbChannel) void client.removeChannel(dbChannel);
      if (client && wheelWaitChannel) void client.removeChannel(wheelWaitChannel);
    };
  }, [
    tournamentId,
    activeMatchId,
    embedded,
    resolveCast,
    applyCastAdUpdate,
    acceptStatusTs,
    acceptStatsCastTs,
    acceptBannerTs,
    acceptFinalistsTs,
    acceptChampionTs,
    acceptMatchIntroTs,
    acceptAwardsCastTs,
    acceptHomeBannerCastTs,
    acceptYouTubeCastTs,
    acceptCountdownCastTs,
    handleCastSoundFx,
    acceptNoBallSoundTs,
    acceptTransitionVideoTs,
  ]);

  useEffect(() => {
    setCustomNoBallSoundUrl(castNoBallSoundUrl);
  }, [castNoBallSoundUrl]);

  useEffect(() => {
    if (activeMatchId || embedded) return;
    setAdAudioSilenced(castActiveAd?.mediaType === 'video' || Boolean(castYouTubeCast));
    return () => {
      if (!activeMatchId) setAdAudioSilenced(false);
    };
  }, [activeMatchId, embedded, castActiveAd?.mediaType, castYouTubeCast]);

  const effectiveWaitingDraw = useMemo(() => {
    if (waitingWheelDraw !== undefined) return waitingWheelDraw;
    return tournament ? parseKnockoutRules(tournament.rules_json).activeWheelDraw : null;
  }, [waitingWheelDraw, tournament]);

  const isWaitingWheelOpen = Boolean(
    effectiveWaitingDraw && effectiveWaitingDraw.status !== 'completed'
  );

  useEffect(() => {
    if (activeMatchId || (!castStatusCast && !isWaitingWheelOpen)) return;
    let active = true;
    void loadTournamentStats(tournamentId)
      .then((res) => {
        if (active) setWaitingStatsBundle(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tournamentId, activeMatchId, castStatusCast, isWaitingWheelOpen]);

  const waitingBannerUrl = useMemo(
    () => resolveEffectiveTournamentBannerUrl(tournament, castBannerOverride),
    [tournament, castBannerOverride]
  );

  const waitingIdleEligible = Boolean(
    waitingBannerUrl &&
      tournament &&
      !activeMatchId &&
      !castActiveAd &&
      !castYouTubeCast &&
      !castCountdownCast &&
      !castHomeBannerCast &&
      !castAwardsCast &&
      !castStatusCast &&
      !castStatsCastTab &&
      !isWaitingWheelOpen
  );

  useEffect(() => {
    setShowCastIdleBanner(false);
    if (!waitingIdleEligible) return;
    const timer = window.setTimeout(() => {
      setShowCastIdleBanner(true);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [waitingIdleEligible, screenType, scale, castIdleActivityNonce]);

  const waitingScreenModeKey = useMemo(() => {
    if (!tournament) return null;
    if (activeMatchId) return `match:${activeMatchId}`;
    if (castActiveAd) return 'ad';
    if (castYouTubeCast) return `youtube:${castYouTubeCast.videoId}`;
    if (castHomeBannerCast) return 'home-banner';
    if (castAwardsCast) return `awards:${castAwardsCast.kind}:${castAwardsCast.castedAt}`;
    if (castStatsCastTab) return `stats:${castStatsCastTab}`;
    if (castStatusCast) return 'status';
    if (isWaitingWheelOpen && effectiveWaitingDraw) return `wheel:${effectiveWaitingDraw.roundName}`;
    if (showCastIdleBanner && waitingIdleEligible) return 'banner';
    return 'waiting';
  }, [
    tournament,
    activeMatchId,
    castActiveAd,
    castYouTubeCast,
    castHomeBannerCast,
    castAwardsCast,
    castStatsCastTab,
    castStatusCast,
    isWaitingWheelOpen,
    effectiveWaitingDraw,
    showCastIdleBanner,
    waitingIdleEligible,
  ]);

  useEffect(() => {
    if (!waitingScreenModeKey) return;
    const prev = prevWaitingModeKeyRef.current;
    prevWaitingModeKeyRef.current = waitingScreenModeKey;
    if (!prev || prev === waitingScreenModeKey) return;
    if (prev === 'ad' || waitingScreenModeKey === 'ad') return;
    // Let LedDisplayView handle its own transition once activeMatchId is rendered
    if (!prev.startsWith('match:') && waitingScreenModeKey.startsWith('match:')) {
      setCastTransitionKey(Date.now());
      if (!embedded && !castTransitionVideoUrl) playBroadcastTransitionSfx(castSfxVolumeRef.current);
      return;
    }
    if (!activeMatchId) {
      setCastTransitionKey(Date.now());
      if (!embedded && !castTransitionVideoUrl) playBroadcastTransitionSfx(castSfxVolumeRef.current);
    }
  }, [waitingScreenModeKey, activeMatchId, embedded, castTransitionVideoUrl]);

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center bg-black text-white ${
          embedded ? 'h-full w-full' : 'h-screen w-screen'
        }`}
      >
        <BatBallLoader size="lg" />
      </div>
    );
  }

  if (error || !tournament) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-4 bg-black px-6 text-center text-white ${
          embedded ? 'h-full w-full' : 'h-screen w-screen'
        }`}
      >
        <p className="max-w-lg font-broadcast text-2xl font-bold uppercase tracking-wider text-slate-200 sm:text-3xl">
          {error || 'Tournament Cast Display unavailable.'}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setLoading(true);
              void resolveCast();
            }}
            className="rounded-lg bg-amber-400 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-950 hover:bg-amber-300"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-200 hover:bg-slate-800"
          >
            Reload Page
          </button>
        </div>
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
        managedByCast
        embedded={embedded}
        externalConfig={externalConfig}
        onAdAutoEnded={handleCastAdAutoEnded}
      />
    );
  }

  const savedCfg = parseTournamentLedConfig(tournament.rules_json);
  const isP4 = screenType === 'p4';
  return (
    <div
      onClick={() => {
        if (!embedded) void unlockBroadcastAudio();
      }}
      className={`relative flex flex-col items-center justify-center gap-6 px-6 text-center text-white ${
        embedded ? 'h-full min-h-full w-full overflow-hidden' : 'min-h-screen w-screen'
      } ${isP4 ? 'bg-black' : 'bg-[#040812]'}`}
    >
      {castTransitionVideoUrl && (
        <video
          src={castTransitionVideoUrl}
          preload="auto"
          muted
          playsInline
          className="hidden"
          aria-hidden="true"
        />
      )}
      {castTransitionKey !== null && (
        <BroadcastTransitionOverlay
          transitionKey={castTransitionKey}
          videoUrl={castTransitionVideoUrl}
          tournamentName={tournament.name}
          brandLogoUrl={savedCfg.brandLogoUrl}
          onDone={() => setCastTransitionKey(null)}
        />
      )}
      {castActiveAd && (
        <AdTakeoverOverlay activeAd={castActiveAd} onAutoEnd={handleCastAdAutoEnded} />
      )}
      {castYouTubeCast && !castActiveAd && (
        <YouTubeCastOverlay youtubeCast={castYouTubeCast} />
      )}
      {castCountdownCast && !castActiveAd && (
        <CountdownCastOverlay
          countdown={castCountdownCast}
          tournamentName={tournament.name}
          brandLogoUrl={savedCfg.brandLogoUrl}
          isP4={isP4}
          embedded={embedded}
          sfxEnabled={castSfxEnabledRef.current}
          sfxVolume={castSfxVolumeRef.current}
          onComplete={() => {
            stopCountdownAudio();
            setCastCountdownCast(null);
          }}
        />
      )}
      {castAwardsCast && !castActiveAd && (
        <AwardsCastOverlay
          awardsCast={castAwardsCast}
          tournament={tournament}
          brandLogoUrl={savedCfg.brandLogoUrl}
          isP4={isP4}
        />
      )}
      {castStatsCastTab && !castActiveAd && !castAwardsCast && (
        <StatsCastOverlay tournament={tournament} tab={castStatsCastTab} isP4={isP4} />
      )}
      {castStatusCast && !castActiveAd && !castAwardsCast && !castStatsCastTab && waitingStatsBundle && (
        <StatusCastOverlay
          tournament={tournament}
          enrolledTeams={waitingStatsBundle.tournamentTeams}
          matches={waitingStatsBundle.tournamentMatches}
          standings={waitingStatsBundle.standings}
          isP4={isP4}
        />
      )}
      {((castHomeBannerCast && !castActiveAd && !castYouTubeCast) ||
        (showCastIdleBanner && waitingIdleEligible && waitingBannerUrl)) && (
        <TournamentBannerOverlay
          bannerUrl={waitingBannerUrl}
          tournamentName={tournament.name}
          seasonOrLocation={tournament.season || tournament.location}
          brandLogoUrl={savedCfg.brandLogoUrl}
          isP4={isP4}
        />
      )}
      {castAudioBlocked && !castActiveAd && !embedded && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void unlockBroadcastAudio();
          }}
          className="fixed right-5 bottom-5 z-[75] inline-flex items-center gap-2 rounded-full border border-amber-400/75 bg-black/85 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-amber-300 shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md transition hover:scale-105 hover:bg-amber-400 hover:text-black"
        >
          <Volume2 className="h-4 w-4 animate-pulse" />
          Tap Anywhere to Enable Sound
        </button>
      )}
      <ShopStewardLogo customLogoUrl={savedCfg.brandLogoUrl} size="hero" tone="light" />
      {isWaitingWheelOpen && effectiveWaitingDraw ? (
        <div className="relative z-10 w-full max-w-6xl py-2 text-left">
          <KnockoutLotteryWheel
            tournamentId={tournament.id}
            tournamentName={tournament.name}
            draw={effectiveWaitingDraw}
            teamsById={Object.fromEntries(
              (waitingStatsBundle?.tournamentTeams ?? []).map((t) => [t.id, t])
            )}
            ledMode
            isP4={isP4}
          />
        </div>
      ) : (
        <>
          <div className="hud-cut-both bg-gradient-to-r from-amber-300 to-amber-500 px-8 py-1.5 font-broadcast text-lg font-extrabold uppercase tracking-[0.22em] text-black">
            Live Stadium Cast Ready
          </div>
          <h1 className="font-broadcast text-4xl font-black uppercase tracking-wide text-white sm:text-6xl">
            {tournament.name}
          </h1>
          <p className="font-broadcast text-xl font-bold uppercase tracking-widest text-slate-400">
            {tournament.location || tournament.season || 'Waiting for match broadcast'}
          </p>
        </>
      )}
    </div>
  );
}

