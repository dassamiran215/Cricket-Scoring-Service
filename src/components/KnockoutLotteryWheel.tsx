import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Monitor, RotateCw, Sparkles, Trophy, X } from 'lucide-react';
import {
  pickFairRandomIndex,
  type KnockoutWheelDrawState,
} from '../engine/knockoutEngine';
import {
  broadcastWheelSpinStart,
  subscribeWheelSpinStart,
  WHEEL_SPIN_DURATION_MS,
  type WheelSpinCommand,
} from '../services/knockoutService';
import {
  playCrackerCelebrationSound,
  playWheelSelectTing,
  playWheelTickSound,
  resumeWheelAudioContext,
  setWheelAmbienceDuck,
} from '../services/ledSoundEngine';
import {
  buildTournamentCastUrl,
  UNIVERSAL_CAST_WINDOW_NAME,
  type LedScreenType,
} from '../services/publicDisplayService';
import type { Team } from '../types/database';
import { TeamCrest } from './TeamCrest';

interface KnockoutLotteryWheelProps {
  tournamentId: string;
  tournamentName: string;
  draw: KnockoutWheelDrawState;
  teamsById: Record<string, Team>;
  interactive?: boolean;
  ledMode?: boolean;
  isP4?: boolean;
  onSpinPick?: (chosenIndex: number) => Promise<void>;
  onAutoCompleteRound?: () => Promise<void>;
  onClose?: () => Promise<void> | void;
}

interface WheelCelebrationState {
  spinId: string;
  team: Team;
  pickKind: 'bye' | 'team_a' | 'team_b';
  opponentTeam: Team | null;
  matchNumber: number;
  roundName: string;
}

const SLICE_FILLS = ['#111a2c', '#18243b', '#0d1422', '#1d2b45'];
const CELEBRATION_HOLD_MS = 3800;

const CONFETTI_PIECES = Array.from({ length: 34 }, (_, idx) => {
  const colors = ['#fbbf24', '#38bdf8', '#34d399', '#f43f5e', '#a78bfa', '#ffffff'];
  return {
    left: `${(idx * 29 + 7) % 98}%`,
    delay: `${((idx * 17) % 18) * 0.12}s`,
    duration: `${2.3 + (idx % 5) * 0.32}s`,
    color: colors[idx % colors.length],
    drift: `${idx % 2 === 0 ? '' : '-'}${18 + (idx % 4) * 14}px`,
    width: idx % 3 === 0 ? 10 : 7,
    height: idx % 3 === 0 ? 18 : 14,
  };
});

const FIREWORK_BURSTS = [
  { top: '16%', left: '14%', delay: '0s', scale: 1, color: '#fbbf24' },
  { top: '18%', left: '84%', delay: '0.28s', scale: 1.08, color: '#38bdf8' },
  { top: '72%', left: '16%', delay: '0.52s', scale: 0.92, color: '#34d399' },
  { top: '74%', left: '84%', delay: '0.74s', scale: 1, color: '#f43f5e' },
  { top: '14%', left: '50%', delay: '0.4s', scale: 1.15, color: '#fde047' },
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildWedgePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

function buildOuterArcPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

function normalizeTeamColor(raw?: string | null, fallback = '#fbbf24'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function WheelPickCelebrationOverlay({
  celebration,
  tournamentName,
  ledMode,
  isP4,
}: {
  celebration: WheelCelebrationState;
  tournamentName: string;
  ledMode: boolean;
  isP4: boolean;
}) {
  const teamColor = normalizeTeamColor(celebration.team.primary_color, '#fbbf24');
  const badgeText =
    celebration.pickKind === 'bye'
      ? 'LUCKY BYE AWARDED · DIRECT QUALIFICATION'
      : celebration.pickKind === 'team_b' && celebration.opponentTeam
        ? `MATCH ${celebration.matchNumber} LOCKED IN · ${celebration.roundName}`
        : `FIRST TEAM DRAWN · MATCH ${celebration.matchNumber}`;

  return (
    <div
      className={`${
        ledMode ? 'fixed inset-0 z-[75]' : 'absolute inset-0 z-30 rounded-2xl'
      } flex flex-col items-center justify-center overflow-hidden px-6 py-8 text-center text-white ${
        isP4 ? 'bg-black' : 'bg-[#040812]'
      }`}
      style={{
        backgroundImage: `radial-gradient(circle at 50% 45%, ${teamColor}42 0%, rgba(251,191,36,0.18) 38%, rgba(4,8,18,0.96) 80%)`,
      }}
    >
      {/* Firework Cracker Bursts */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {FIREWORK_BURSTS.map((burst, bIdx) => (
          <div
            key={bIdx}
            className="absolute"
            style={{
              top: burst.top,
              left: burst.left,
              transform: `translate(-50%, -50%) scale(${burst.scale})`,
            }}
          >
            {Array.from({ length: 12 }, (_, rayIdx) => {
              const angle = rayIdx * 30;
              return (
                <span
                  key={rayIdx}
                  className="animate-cracker-ray absolute left-0 top-0 block h-10 w-1.5 origin-bottom rounded-full"
                  style={
                    {
                      '--ray-angle': `${angle}deg`,
                      animationDelay: burst.delay,
                      background:
                        rayIdx % 2 === 0
                          ? `linear-gradient(to top, ${burst.color}, #ffffff)`
                          : `linear-gradient(to top, ${teamColor}, #fde047)`,
                      boxShadow: `0 0 12px ${burst.color}`,
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </div>
        ))}

        {/* Falling Confetti / Cracker Ribbons */}
        {CONFETTI_PIECES.map((piece, idx) => (
          <span
            key={idx}
            className="animate-confetti-fall absolute top-0 block rounded-xs"
            style={
              {
                left: piece.left,
                width: `${piece.width}px`,
                height: `${piece.height}px`,
                backgroundColor: piece.color,
                animationDelay: piece.delay,
                animationDuration: piece.duration,
                '--drift-x': piece.drift,
                boxShadow: `0 0 8px ${piece.color}88`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* Expanding Gold Shockwave Rings */}
      <div
        aria-hidden="true"
        className="animate-stinger-ring pointer-events-none absolute h-[42vw] w-[42vw] rounded-full border-4 border-amber-300/35"
      />
      <div
        aria-hidden="true"
        className="animate-stinger-ring pointer-events-none absolute h-[28vw] w-[28vw] rounded-full border-4 border-white/25"
        style={{ animationDelay: '0.4s' }}
      />

      {/* Content */}
      <div className="relative z-10 flex max-w-5xl flex-col items-center gap-4">
        <p className="font-broadcast text-xs font-extrabold uppercase tracking-[0.28em] text-amber-300 sm:text-base">
          {tournamentName} · {celebration.roundName}
        </p>

        <div className="hud-cut-both inline-flex items-center gap-2 bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-6 py-1.5 font-broadcast text-sm font-black uppercase tracking-[0.22em] text-black shadow-[0_0_28px_rgba(251,191,36,0.45)] sm:text-xl">
          <Sparkles className="h-4 w-4 shrink-0" />
          {badgeText}
        </div>

        <div className="animate-winner-pop my-2 flex flex-col items-center gap-4">
          <div
            className="rounded-3xl border-4 border-amber-300/80 bg-black/55 p-4 shadow-[0_0_60px_rgba(251,191,36,0.45)] sm:p-5"
            style={{ boxShadow: `0 0 68px ${teamColor}70` }}
          >
            <TeamCrest
              name={celebration.team.name}
              shortCode={celebration.team.short_code}
              logoUrl={celebration.team.logo_url}
              primaryColor={celebration.team.primary_color}
              size="lg"
            />
          </div>

          <h2
            className="font-broadcast font-black uppercase leading-none tracking-tight text-white drop-shadow-[0_10px_30px_rgba(0,0,0,0.85)]"
            style={{
              fontSize: ledMode
                ? 'clamp(3rem, 7.8vw, 6.8rem)'
                : 'clamp(2.2rem, 5vw, 4rem)',
            }}
          >
            {celebration.team.name}
          </h2>
        </div>

        {celebration.pickKind === 'team_b' && celebration.opponentTeam && (
          <div className="mt-1 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-amber-400/50 bg-black/65 px-6 py-3 backdrop-blur-xs">
            <span className="font-broadcast text-xl font-black uppercase text-white sm:text-3xl">
              {celebration.opponentTeam.name}
            </span>
            <span className="hud-cut-both bg-amber-400 px-4 py-0.5 font-broadcast text-lg font-black text-black sm:text-2xl">
              VS
            </span>
            <span className="font-broadcast text-xl font-black uppercase text-amber-300 sm:text-3xl">
              {celebration.team.name}
            </span>
          </div>
        )}

        {celebration.pickKind === 'team_a' && (
          <p className="font-broadcast text-lg font-bold uppercase tracking-[0.2em] text-sky-300 sm:text-2xl">
            Spinning Next For Opponent...
          </p>
        )}

        {celebration.pickKind === 'bye' && (
          <p className="font-broadcast text-lg font-bold uppercase tracking-[0.2em] text-emerald-300 sm:text-2xl">
            Advances Straight to Next Stage!
          </p>
        )}

        <div className="mt-3 w-56 overflow-hidden rounded-full bg-slate-800/90 sm:w-72">
          <div className="animate-wheel-progress h-1.5 w-full rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-emerald-400" />
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-400">
          Returning to Wheel...
        </p>
      </div>
    </div>
  );
}

export function KnockoutLotteryWheel({
  tournamentId,
  tournamentName,
  draw,
  teamsById,
  interactive = false,
  ledMode = false,
  isP4 = false,
  onSpinPick,
  onAutoCompleteRound,
  onClose,
}: KnockoutLotteryWheelProps) {
  const [spinning, setSpinning] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [flapperKick, setFlapperKick] = useState(false);
  const [wheelTeamsSnapshot, setWheelTeamsSnapshot] = useState<string[]>(draw.remainingTeamIds);
  const [celebration, setCelebration] = useState<WheelCelebrationState | null>(null);
  const [ledScreenType, setLedScreenType] = useState<LedScreenType>('p4');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const rotationDegRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const flapperTimerRef = useRef<number | null>(null);
  const celebrationTimerRef = useRef<number | null>(null);
  const revealBeatTimerRef = useRef<number | null>(null);

  const prevNonceRef = useRef<number>(draw.spinNonce);
  const handledSpinNonceRef = useRef<number>(draw.spinNonce);
  const activeSpinIdRef = useRef<string | null>(null);
  const handledSpinIdsRef = useRef<Set<string>>(new Set());

  const latestDrawRef = useRef(draw);
  latestDrawRef.current = draw;
  const latestTeamsByIdRef = useRef(teamsById);
  latestTeamsByIdRef.current = teamsById;
  const onSpinPickRef = useRef(onSpinPick);
  onSpinPickRef.current = onSpinPick;
  const ledModeRef = useRef(ledMode);
  ledModeRef.current = ledMode;

  useEffect(() => {
    return () => {
      setWheelAmbienceDuck(false);
      if (rafIdRef.current !== null) window.cancelAnimationFrame(rafIdRef.current);
      if (flapperTimerRef.current !== null) window.clearTimeout(flapperTimerRef.current);
      if (celebrationTimerRef.current !== null) window.clearTimeout(celebrationTimerRef.current);
      if (revealBeatTimerRef.current !== null) window.clearTimeout(revealBeatTimerRef.current);
    };
  }, []);

  // When idle (not spinning and not celebrating a freshly drawn team), sync wheel slices to draw.remainingTeamIds
  useEffect(() => {
    if (!spinning && !celebration) {
      setWheelTeamsSnapshot(
        draw.remainingTeamIds.length > 0 ? draw.remainingTeamIds : draw.poolTeamIds
      );
    }
  }, [draw.remainingTeamIds, draw.poolTeamIds, spinning, celebration]);

  // Keep prevNonceRef synced when wheel_update arrives
  useEffect(() => {
    if (draw.spinNonce > prevNonceRef.current) {
      prevNonceRef.current = draw.spinNonce;
    }
  }, [draw.spinNonce]);

  const runSyncedSpin = useCallback((cmd: WheelSpinCommand, shouldCommitOnFinish: boolean) => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (celebrationTimerRef.current !== null) {
      window.clearTimeout(celebrationTimerRef.current);
      celebrationTimerRef.current = null;
    }
    if (revealBeatTimerRef.current !== null) {
      window.clearTimeout(revealBeatTimerRef.current);
      revealBeatTimerRef.current = null;
    }

    const pool = cmd.poolTeamIds.length > 0 ? cmd.poolTeamIds : latestDrawRef.current.remainingTeamIds;
    if (pool.length === 0) return;

    const safeIdx = Math.max(0, Math.min(pool.length - 1, cmd.chosenIndex));
    const sliceCount = Math.max(1, pool.length);
    const sliceAngle = 360 / sliceCount;
    const pegsPerSlice = sliceCount <= 3 ? 4 : sliceCount <= 6 ? 2 : 1;
    const totalPegs = sliceCount * pegsPerSlice;
    const pegStep = 360 / totalPegs;
    const pegOffsetDeg = pegsPerSlice === 1 ? 0 : pegStep / 2;

    // Exact center of chosenIndex slice lands at 0 deg (under top pointer)
    const centerOfSlice = safeIdx * sliceAngle + sliceAngle / 2;
    const targetMod = (360 - (centerOfSlice % 360)) % 360;
    const startRot = rotationDegRef.current;
    const startMod = ((startRot % 360) + 360) % 360;
    const deltaMod = (targetMod - startMod + 360) % 360;
    const totalDelta = 360 * 10 + deltaMod; // 10 full turns for dramatic 10s spin
    const endRot = startRot + totalDelta;

    const currentDrawSnapshot = latestDrawRef.current;
    const opponentTeamIdBeforeSpin =
      cmd.pickKind === 'team_b' ? currentDrawSnapshot.pendingTeamAId : null;
    const nextMatchNumber = currentDrawSnapshot.pairedMatches.length + 1;
    const roundNameSnapshot = currentDrawSnapshot.roundName;

    setCelebration(null);
    setWheelTeamsSnapshot(pool);
    setSpinning(true);
    setWheelAmbienceDuck(true);
    activeSpinIdRef.current = cmd.spinId;
    handledSpinIdsRef.current.add(cmd.spinId);

    const startTimePerf = performance.now();
    const duration = Math.max(2500, cmd.durationMs || WHEEL_SPIN_DURATION_MS);
    let lastPegBucket = Math.floor((startRot + pegOffsetDeg) / pegStep);
    let lastTickPerf = 0;

    const step = (nowPerf: number) => {
      const elapsed = nowPerf - startTimePerf;
      const t = Math.min(1, Math.max(0, elapsed / duration));
      // Smooth ease-out curve: fast spin initially, dramatic gradual deceleration over 10s
      const eased = 1 - Math.pow(1 - t, 3.6);
      const curRot = startRot + totalDelta * eased;

      rotationDegRef.current = curRot;
      if (svgRef.current) {
        svgRef.current.style.transform = `rotate(${curRot}deg)`;
      }

      // Trigger mechanical peg tick & pointer kick each time a rim peg crosses top pointer
      const pegBucket = Math.floor((curRot + pegOffsetDeg) / pegStep);
      if (pegBucket > lastPegBucket) {
        lastPegBucket = pegBucket;
        if (nowPerf - lastTickPerf >= 28) {
          lastTickPerf = nowPerf;
          const speedRatio = Math.max(0.08, Math.pow(1 - t, 2.2));
          playWheelTickSound(speedRatio, {
            respectBroadcastMute: ledModeRef.current,
          });
        }
        setFlapperKick(true);
        if (flapperTimerRef.current !== null) {
          window.clearTimeout(flapperTimerRef.current);
        }
        flapperTimerRef.current = window.setTimeout(() => {
          setFlapperKick(false);
        }, 48);
      }

      if (t < 1) {
        rafIdRef.current = window.requestAnimationFrame(step);
        return;
      }

      // Spin landed exactly on chosenIndex at 10s
      rafIdRef.current = null;
      rotationDegRef.current = endRot;
      if (svgRef.current) {
        svgRef.current.style.transform = `rotate(${endRot}deg)`;
      }
      setRotationDeg(endRot);
      setFlapperKick(false);
      setSpinning(false);
      handledSpinNonceRef.current = Math.max(handledSpinNonceRef.current, cmd.spinNonce);

      // Final crisp selection "TING!" sound right on stop
      playWheelSelectTing({ respectBroadcastMute: ledModeRef.current });

      // Commit the pick on the controller right as the wheel finishes
      if (shouldCommitOnFinish && onSpinPickRef.current) {
        void onSpinPickRef.current(safeIdx).finally(() => {
          if (activeSpinIdRef.current === cmd.spinId) {
            activeSpinIdRef.current = null;
          }
        });
      } else if (activeSpinIdRef.current === cmd.spinId) {
        activeSpinIdRef.current = null;
      }

      // Short beat so viewers see the pointer locked onto the winning slice, then launch Crackers + Big Name Celebration
      const pickedTeam = latestTeamsByIdRef.current[cmd.pickedTeamId];
      if (pickedTeam) {
        revealBeatTimerRef.current = window.setTimeout(() => {
          setCelebration({
            spinId: cmd.spinId,
            team: pickedTeam,
            pickKind: cmd.pickKind,
            opponentTeam: opponentTeamIdBeforeSpin
              ? latestTeamsByIdRef.current[opponentTeamIdBeforeSpin] ?? null
              : null,
            matchNumber: nextMatchNumber,
            roundName: roundNameSnapshot,
          });
          playCrackerCelebrationSound({
            respectBroadcastMute: ledModeRef.current,
            withCrowdRoar: false,
          });

          celebrationTimerRef.current = window.setTimeout(() => {
            setWheelAmbienceDuck(false);
            setCelebration(null);
            const latest = latestDrawRef.current;
            const nextRemaining =
              latest.remainingTeamIds.length > 0
                ? latest.remainingTeamIds
                : pool.filter((id) => id !== cmd.pickedTeamId);
            setWheelTeamsSnapshot(
              nextRemaining.length > 0 ? nextRemaining : latest.poolTeamIds
            );
          }, CELEBRATION_HOLD_MS);
        }, 280);
      } else {
        setWheelAmbienceDuck(false);
      }
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  }, []);

  // Remote LED / Cast Screen listener: starts 10s synced spin immediately when operator clicks Spin
  useEffect(() => {
    const unsub = subscribeWheelSpinStart(tournamentId, (cmd) => {
      if (handledSpinIdsRef.current.has(cmd.spinId)) return;
      if (activeSpinIdRef.current === cmd.spinId) return;
      if (interactive) return; // Controller runs its own initiated spin directly
      runSyncedSpin(cmd, false);
    });
    return () => unsub();
  }, [tournamentId, interactive, runSyncedSpin]);

  const wheelIds = useMemo(
    () => (wheelTeamsSnapshot.length > 0 ? wheelTeamsSnapshot : draw.poolTeamIds),
    [wheelTeamsSnapshot, draw.poolTeamIds]
  );

  const sliceCount = Math.max(1, wheelIds.length);
  const sliceAngle = 360 / sliceCount;
  const pegsPerSlice = sliceCount <= 3 ? 4 : sliceCount <= 6 ? 2 : 1;
  const pegStep = sliceAngle / pegsPerSlice;
  const pegOffsetDeg = pegsPerSlice === 1 ? 0 : pegStep / 2;
  const pegAngles = useMemo(() => {
    const list: number[] = [];
    const total = sliceCount * pegsPerSlice;
    for (let i = 0; i < total; i += 1) {
      list.push(i * pegStep + pegOffsetDeg);
    }
    return list;
  }, [sliceCount, pegsPerSlice, pegStep, pegOffsetDeg]);

  const triggerSingleSpin = async () => {
    if (!onSpinPick || spinning || autoRunning || celebration || draw.status === 'completed') {
      return;
    }
    const activePool = draw.remainingTeamIds;
    if (activePool.length === 0) return;

    await resumeWheelAudioContext();

    const chosenIndex = pickFairRandomIndex(activePool.length);
    const pickedTeamId = activePool[chosenIndex];
    const pickKind: 'bye' | 'team_a' | 'team_b' =
      draw.byeTeamIds.length < draw.pendingByesCount
        ? 'bye'
        : draw.pendingTeamAId
          ? 'team_b'
          : 'team_a';

    const cmd: WheelSpinCommand = {
      spinId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      spinNonce: draw.spinNonce + 1,
      poolTeamIds: [...activePool],
      chosenIndex,
      pickedTeamId,
      pickKind,
      durationMs: WHEEL_SPIN_DURATION_MS,
      startedAtMs: Date.now(),
    };

    void broadcastWheelSpinStart(tournamentId, cmd);
    runSyncedSpin(cmd, true);
  };

  const triggerAutoDraw = async () => {
    if (!onAutoCompleteRound || spinning || autoRunning || celebration || draw.status === 'completed') {
      return;
    }
    await resumeWheelAudioContext();
    setWheelAmbienceDuck(true);
    setAutoRunning(true);
    setSpinning(true);

    const startRot = rotationDegRef.current;
    const endRot = startRot + 360 * 5;
    rotationDegRef.current = endRot;
    setRotationDeg(endRot);
    if (svgRef.current) {
      svgRef.current.style.transition = 'transform 2.4s cubic-bezier(0.12, 0.85, 0.2, 1)';
      svgRef.current.style.transform = `rotate(${endRot}deg)`;
    }

    await new Promise((resolve) => window.setTimeout(resolve, 2450));
    if (svgRef.current) {
      svgRef.current.style.transition = '';
    }
    try {
      await onAutoCompleteRound();
      playWheelSelectTing({ respectBroadcastMute: ledMode });
    } finally {
      setWheelAmbienceDuck(false);
      setSpinning(false);
      setAutoRunning(false);
    }
  };

  const lastPickedTeam = draw.lastPickedTeamId ? teamsById[draw.lastPickedTeamId] : null;
  const pendingTeamA = draw.pendingTeamAId ? teamsById[draw.pendingTeamAId] : null;

  const nextActionLabel =
    draw.status === 'completed'
      ? `${draw.roundName} Complete!`
      : draw.byeTeamIds.length < draw.pendingByesCount
        ? `Spin Lucky Bye (${draw.byeTeamIds.length + 1} of ${draw.pendingByesCount})`
        : draw.pendingTeamAId
          ? `Spin Opponent vs ${pendingTeamA?.short_code ?? 'Team A'}`
          : `Spin Team A (Match ${draw.pairedMatches.length + 1})`;

  const panelSurface = ledMode
    ? isP4
      ? 'border-2 border-slate-700 bg-[#080d18]'
      : 'border border-slate-800 bg-[#0c1322]'
    : 'border border-slate-800 bg-[#0d1422]';

  return (
    <div className="relative w-full space-y-4">
      {/* Selected Team Crackers + Big Name Celebration Overlay */}
      {celebration && (
        <WheelPickCelebrationOverlay
          celebration={celebration}
          tournamentName={tournamentName}
          ledMode={ledMode}
          isP4={isP4}
        />
      )}

      {/* Top Stage Header Card */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 sm:px-5 ${panelSurface}`}
      >
        <div>
          <p className="font-display text-xs font-black uppercase tracking-widest text-amber-400">
            {tournamentName} · Live Lottery Draw
          </p>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-display text-xl font-black text-white sm:text-2xl">
              {draw.roundName}
            </h2>
            <span className="text-xs font-semibold text-slate-400">
              {draw.poolTeamIds.length} Qualified · {draw.pendingByesCount} Lucky Bye
              {draw.pendingByesCount === 1 ? '' : 's'} · {draw.pairedMatches.length} Match
              {draw.pairedMatches.length === 1 ? '' : 'es'} Drawn
            </span>
          </div>
        </div>

        {interactive && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
              {(
                [
                  { id: 'p4', label: 'P4 LED' },
                  { id: 'tv', label: 'Normal TV' },
                ] as { id: LedScreenType; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLedScreenType(opt.id)}
                  className={`min-h-[30px] rounded-md px-2 text-[11px] font-bold transition ${
                    ledScreenType === opt.id
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const url = buildTournamentCastUrl(tournamentId, ledScreenType);
                void navigator.clipboard?.writeText(url).then(() => {
                  setCopiedUrl(true);
                  window.setTimeout(() => setCopiedUrl(false), 1800);
                });
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-semibold text-slate-200 hover:text-white"
            >
              {copiedUrl ? (
                <Check className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedUrl ? 'Copied' : 'Copy Cast Link'}
            </button>
            <a
              href={buildTournamentCastUrl(tournamentId, ledScreenType)}
              target={UNIVERSAL_CAST_WINDOW_NAME}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
            >
              <Monitor className="h-3.5 w-3.5" />
              Universal Cast
            </a>
            {onClose && (
              <button
                type="button"
                onClick={() => void onClose()}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-700 text-slate-400 hover:text-white"
                aria-label="Close wheel"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Separated Two-Side Stage: Left = Standalone Bigger Wheel, Right = Matchups & Details */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        {/* LEFT SIDE: Separate Standalone Wheel */}
        <section
          className={`flex flex-col items-center justify-center gap-5 rounded-2xl p-5 sm:p-6 ${
            ledMode ? 'lg:col-span-7' : 'lg:col-span-6'
          } ${panelSurface}`}
        >
          <div className="relative flex items-center justify-center">
            {/* Top Spring Pointer / Flapper */}
            <div
              className={`absolute -top-4 z-20 flex flex-col items-center origin-top transition-transform duration-75 ${
                flapperKick ? '-rotate-[18deg] scale-105' : 'rotate-0'
              }`}
            >
              <div className="h-2.5 w-5 rounded-t-md border border-amber-200/70 bg-amber-500" />
              <div className="h-0 w-0 border-l-[16px] border-r-[16px] border-t-[28px] border-l-transparent border-r-transparent border-t-amber-400 drop-shadow-[0_4px_10px_rgba(251,191,36,0.85)]" />
            </div>

            <div
              className={`relative aspect-square rounded-full border-[5px] border-amber-400 shadow-[0_0_52px_rgba(251,191,36,0.22)] ${
                ledMode
                  ? 'w-[min(86vw,56vh,520px)]'
                  : 'w-[min(82vw,390px)]'
              }`}
            >
              <svg
                ref={svgRef}
                viewBox="0 0 360 360"
                className="h-full w-full rounded-full will-change-transform"
                style={{
                  transform: `rotate(${rotationDeg}deg)`,
                }}
              >
                {wheelIds.map((teamId, idx) => {
                  const team = teamsById[teamId];
                  const startAngle = idx * sliceAngle;
                  const endAngle = startAngle + sliceAngle;
                  const midAngle = startAngle + sliceAngle / 2;
                  const fill =
                    sliceCount === 1
                      ? '#1d2b45'
                      : SLICE_FILLS[idx % SLICE_FILLS.length];
                  const accentColor = normalizeTeamColor(team?.primary_color, '#fbbf24');
                  const fullName = (team?.name || team?.short_code || 'TEAM').trim();
                  const radius = sliceCount <= 4 ? 98 : sliceCount <= 8 ? 108 : 114;
                  const labelPos = polarToCartesian(180, 180, radius, midAngle);
                  const radialRot = midAngle > 180 ? midAngle + 90 : midAngle - 90;

                  const baseFontSize =
                    sliceCount <= 2
                      ? 16
                      : sliceCount <= 4
                        ? 14
                        : sliceCount <= 6
                          ? 12
                          : sliceCount <= 10
                            ? 10.5
                            : 9;
                  const lenPenalty = fullName.length > 16 ? 2 : fullName.length > 12 ? 1 : 0;
                  const fontSize = Math.max(8, baseFontSize - lenPenalty);

                  const words = fullName.split(/\s+/);
                  let line1 = fullName;
                  let line2 = '';
                  if (words.length >= 2 && fullName.length > 11 && sliceCount <= 8) {
                    const midIdx = Math.ceil(words.length / 2);
                    line1 = words.slice(0, midIdx).join(' ');
                    line2 = words.slice(midIdx).join(' ');
                  }
                  const clipLine = (s: string, maxLen: number) =>
                    s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
                  const maxChars = sliceCount <= 4 ? 17 : sliceCount <= 8 ? 15 : 12;

                  return (
                    <g key={`${teamId}-${idx}`}>
                      <path
                        d={buildWedgePath(180, 180, 174, startAngle, endAngle)}
                        fill={fill}
                        stroke="#fbbf24"
                        strokeWidth={1.6}
                      />
                      {sliceCount > 1 && (
                        <path
                          d={buildOuterArcPath(180, 180, 170, startAngle + 0.6, endAngle - 0.6)}
                          fill="none"
                          stroke={accentColor}
                          strokeWidth={5.5}
                          opacity={0.85}
                        />
                      )}
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        fill="#ffffff"
                        fontSize={fontSize}
                        fontWeight="800"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={`rotate(${radialRot}, ${labelPos.x}, ${labelPos.y})`}
                      >
                        {line2 ? (
                          <>
                            <tspan x={labelPos.x} dy="-0.45em">
                              {clipLine(line1, maxChars)}
                            </tspan>
                            <tspan x={labelPos.x} dy="1.15em">
                              {clipLine(line2, maxChars)}
                            </tspan>
                          </>
                        ) : (
                          clipLine(line1, maxChars)
                        )}
                      </text>
                    </g>
                  );
                })}

                {/* Outer Mechanical Rim Pegs */}
                {pegAngles.map((angle, pIdx) => {
                  const pt = polarToCartesian(180, 180, 172, angle);
                  return (
                    <circle
                      key={`peg-${pIdx}`}
                      cx={pt.x}
                      cy={pt.y}
                      r="3.2"
                      fill="#fde047"
                      stroke="#070b12"
                      strokeWidth="1.2"
                    />
                  );
                })}

                {/* Center Hub */}
                <circle cx="180" cy="180" r="28" fill="#fbbf24" stroke="#070b12" strokeWidth="5" />
                <text
                  x="180"
                  y="181"
                  fill="#070b12"
                  fontSize="11"
                  fontWeight="900"
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {spinning ? 'LIVE' : 'DRAW'}
                </text>
              </svg>
            </div>
          </div>

          {/* Last Pick Spotlight */}
          {lastPickedTeam && !spinning && (
            <div className="w-full max-w-md rounded-xl border border-amber-400/50 bg-amber-950/25 px-4 py-2.5 text-center">
              <p className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                {draw.lastPickKind === 'bye'
                  ? 'Last Pick · Lucky Bye!'
                  : draw.lastPickKind === 'team_a'
                    ? 'First Team Picked'
                    : 'Last Matchup Locked!'}
              </p>
              <p className="mt-0.5 font-display text-lg font-black text-white">
                {lastPickedTeam.name} ({lastPickedTeam.short_code})
              </p>
            </div>
          )}

          {spinning && (
            <div className="w-full max-w-md rounded-xl border border-amber-400/60 bg-amber-500/10 px-4 py-2.5 text-center">
              <p className="font-broadcast text-base font-black uppercase tracking-[0.2em] text-amber-300 animate-pulse sm:text-lg">
                Spinning Wheel · Slowing Down to Lock Winner...
              </p>
            </div>
          )}

          {/* Action Controls (Admin / Operator only) */}
          {interactive && (
            <div className="flex w-full max-w-md flex-col gap-2">
              {draw.status !== 'completed' ? (
                <>
                  <button
                    type="button"
                    disabled={spinning || autoRunning || Boolean(celebration)}
                    onClick={() => void triggerSingleSpin()}
                    className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-black text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.28)] transition hover:bg-amber-300 disabled:opacity-50"
                  >
                    <RotateCw className={`h-4 w-4 ${spinning ? 'animate-spin' : ''}`} />
                    {spinning ? 'Spinning Wheel (10s)...' : nextActionLabel}
                  </button>
                  <button
                    type="button"
                    disabled={spinning || autoRunning || Boolean(celebration)}
                    onClick={() => void triggerAutoDraw()}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-4 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    1-Click Draw Entire Round Automatically
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void onClose?.()}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-sm font-black text-slate-950 hover:bg-emerald-300"
                >
                  <Trophy className="h-4 w-4" />
                  Done — View {draw.roundName} Fixtures
                </button>
              )}
            </div>
          )}
        </section>

        {/* RIGHT SIDE: Separate Matchup & Draw Details Panel */}
        <section
          className={`flex flex-col justify-between gap-4 rounded-2xl p-5 sm:p-6 ${
            ledMode ? 'lg:col-span-5' : 'lg:col-span-6'
          } ${panelSurface}`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="font-display text-sm font-black uppercase tracking-wider text-amber-300 sm:text-base">
                Matchups &amp; Playing Order
              </h3>
              <span className="rounded bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                {draw.pairedMatches.length} Paired
              </span>
            </div>

            {pendingTeamA && (
              <div className="rounded-xl border-2 border-amber-400/65 bg-amber-950/25 p-4 shadow-[0_0_24px_rgba(251,191,36,0.12)]">
                <p className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                  Awaiting Opponent · Match {draw.pairedMatches.length + 1}
                </p>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <TeamCrest
                      name={pendingTeamA.name}
                      shortCode={pendingTeamA.short_code}
                      logoUrl={pendingTeamA.logo_url}
                      primaryColor={pendingTeamA.primary_color}
                      size="sm"
                    />
                    <span className="truncate font-display text-base font-black text-white sm:text-lg">
                      {pendingTeamA.name}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-md bg-amber-400 px-2.5 py-1 font-broadcast text-sm font-black tracking-wider text-black">
                    VS ???
                  </span>
                </div>
              </div>
            )}

            {draw.pendingByesCount > 0 && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4">
                <p className="mb-2 text-xs font-black uppercase tracking-wider text-emerald-300">
                  Lucky Byes ({draw.byeTeamIds.length} / {draw.pendingByesCount})
                </p>
                {draw.byeTeamIds.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Wheel will select {draw.pendingByesCount} Lucky Bye team
                    {draw.pendingByesCount === 1 ? '' : 's'} first so remaining teams pair evenly.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {draw.byeTeamIds.map((id) => {
                      const t = teamsById[id];
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-white"
                        >
                          {t && (
                            <TeamCrest
                              name={t.name}
                              shortCode={t.short_code}
                              logoUrl={t.logo_url}
                              primaryColor={t.primary_color}
                              size="sm"
                            />
                          )}
                          {t?.name ?? id}
                          <span className="text-[10px] font-black text-emerald-300">BYE</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              <p className="text-xs font-black uppercase tracking-wider text-slate-300">
                Who Plays With Whom
              </p>
              {draw.pairedMatches.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-500">
                  Spin the wheel to lock in each live matchup!
                </div>
              ) : (
                <div className="space-y-2.5">
                  {draw.pairedMatches.map((pair, idx) => {
                    const tA = teamsById[pair.teamAId];
                    const tB = teamsById[pair.teamBId];
                    return (
                      <div
                        key={`${pair.teamAId}-${pair.teamBId}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-700/90 bg-slate-950/85 px-3.5 py-3"
                      >
                        <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 font-mono-num text-xs font-bold text-amber-300">
                          M{idx + 1}
                        </span>
                        <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5 text-sm font-extrabold text-white">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {tA && (
                              <TeamCrest
                                name={tA.name}
                                shortCode={tA.short_code}
                                logoUrl={tA.logo_url}
                                primaryColor={tA.primary_color}
                                size="sm"
                              />
                            )}
                            <span className="truncate">{tA?.name ?? 'Team A'}</span>
                          </div>
                          <span className="shrink-0 rounded bg-amber-400 px-2 py-0.5 font-broadcast text-xs font-black text-black">
                            VS
                          </span>
                          <div className="flex min-w-0 items-center gap-1.5">
                            {tB && (
                              <TeamCrest
                                name={tB.name}
                                shortCode={tB.short_code}
                                logoUrl={tB.logo_url}
                                primaryColor={tB.primary_color}
                                size="sm"
                              />
                            )}
                            <span className="truncate">{tB?.name ?? 'Team B'}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Remaining Teams on Wheel */}
          {draw.status !== 'completed' && wheelIds.length > 0 && (
            <div className="border-t border-slate-800 pt-3">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Still on Wheel ({wheelIds.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {wheelIds.map((id) => {
                  const t = teamsById[id];
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-xs font-semibold text-slate-200"
                    >
                      {t && (
                        <TeamCrest
                          name={t.name}
                          shortCode={t.short_code}
                          logoUrl={t.logo_url}
                          primaryColor={t.primary_color}
                          size="sm"
                        />
                      )}
                      {t?.name ?? id}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
