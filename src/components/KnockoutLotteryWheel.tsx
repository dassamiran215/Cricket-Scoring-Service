import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Monitor, RotateCw, Sparkles, Trophy, X } from 'lucide-react';
import {
  pickFairRandomIndex,
  type KnockoutWheelDrawState,
} from '../engine/knockoutEngine';
import { buildWheelLedScreenUrl, type LedScreenType } from '../services/publicDisplayService';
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

const SLICE_FILLS = ['#111a2c', '#18243b', '#0d1422', '#1d2b45'];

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
  const [wheelTeamsSnapshot, setWheelTeamsSnapshot] = useState<string[]>(draw.remainingTeamIds);
  const [ledScreenType, setLedScreenType] = useState<LedScreenType>('p4');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const prevNonceRef = useRef<number>(draw.spinNonce);

  // When NOT currently mid-spin animation, keep wheel slices synced to remaining teams
  useEffect(() => {
    if (!spinning) {
      setWheelTeamsSnapshot(
        draw.remainingTeamIds.length > 0 ? draw.remainingTeamIds : draw.poolTeamIds
      );
    }
  }, [draw.remainingTeamIds, draw.poolTeamIds, spinning]);

  // Animate remote LED wheel when spinNonce advances from operator
  useEffect(() => {
    if (!ledMode) return;
    if (draw.spinNonce > prevNonceRef.current) {
      prevNonceRef.current = draw.spinNonce;
      setRotationDeg((prev) => prev + 3600 + Math.floor(Math.random() * 180));
    }
  }, [draw.spinNonce, ledMode]);

  const wheelIds = useMemo(
    () => (wheelTeamsSnapshot.length > 0 ? wheelTeamsSnapshot : draw.poolTeamIds),
    [wheelTeamsSnapshot, draw.poolTeamIds]
  );

  const sliceCount = Math.max(1, wheelIds.length);
  const sliceAngle = 360 / sliceCount;

  const triggerSingleSpin = async () => {
    if (!onSpinPick || spinning || autoRunning || draw.status === 'completed') return;
    const activePool = draw.remainingTeamIds;
    if (activePool.length === 0) return;

    const chosenIndex = pickFairRandomIndex(activePool.length);
    setWheelTeamsSnapshot(activePool);
    setSpinning(true);

    // Align center of chosen slice cleanly under top pointer (0 deg) after ~4.6s suspense spin
    const centerOfSlice = chosenIndex * (360 / activePool.length) + 180 / activePool.length;
    const targetMod = (360 - (centerOfSlice % 360)) % 360;
    const baseTurns = rotationDeg - (rotationDeg % 360) + 3600;
    setRotationDeg(baseTurns + targetMod);

    await new Promise((resolve) => window.setTimeout(resolve, 4650));

    try {
      await onSpinPick(chosenIndex);
    } finally {
      setSpinning(false);
    }
  };

  const triggerAutoDraw = async () => {
    if (!onAutoCompleteRound || spinning || autoRunning || draw.status === 'completed') return;
    setAutoRunning(true);
    setSpinning(true);
    setRotationDeg((prev) => prev + 3600);
    await new Promise((resolve) => window.setTimeout(resolve, 4500));
    try {
      await onAutoCompleteRound();
    } finally {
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

  const cardSurface = ledMode
    ? isP4
      ? 'border-2 border-slate-700 bg-[#0A0F1A]'
      : 'border border-slate-800 bg-[#0d1422]'
    : 'border border-amber-400/40 bg-[#0d1422]';

  return (
    <section className={`rounded-2xl p-4 sm:p-6 ${cardSurface}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <p className="font-display text-xs font-black uppercase tracking-widest text-amber-400">
            {tournamentName} · Live Lottery Draw
          </p>
          <h2 className="font-display text-xl font-black text-white sm:text-2xl">
            {draw.roundName}
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            {draw.poolTeamIds.length} Qualified Teams · {draw.pendingByesCount} Lucky Bye
            {draw.pendingByesCount === 1 ? '' : 's'} · {draw.pairedMatches.length} Match
            {draw.pairedMatches.length === 1 ? '' : 'es'} Drawn
          </p>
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
                const url = buildWheelLedScreenUrl(tournamentId, ledScreenType);
                void navigator.clipboard?.writeText(url).then(() => {
                  setCopiedUrl(true);
                  window.setTimeout(() => setCopiedUrl(false), 1800);
                });
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-semibold text-slate-200 hover:text-white"
            >
              {copiedUrl ? <Check className="h-3.5 w-3.5 text-amber-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUrl ? 'Copied' : 'Copy LED Link'}
            </button>
            <a
              href={buildWheelLedScreenUrl(tournamentId, ledScreenType)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
            >
              <Monitor className="h-3.5 w-3.5" />
              Cast Wheel to LED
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

      {/* Main Split: Wheel Left, Live Fixtures + Byes Right */}
      <div className="mt-5 grid items-center gap-6 lg:grid-cols-12">
        {/* Left: Spinning SVG Wheel */}
        <div className="flex flex-col items-center gap-4 lg:col-span-6">
          <div className="relative flex items-center justify-center">
            {/* Top Pointer */}
            <div className="absolute -top-3 z-20 flex flex-col items-center">
              <div className="h-0 w-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent border-t-amber-400 drop-shadow-[0_2px_8px_rgba(251,191,36,0.75)]" />
            </div>

            <div
              className="relative rounded-full border-4 border-amber-400 shadow-[0_0_40px_rgba(251,191,36,0.18)]"
              style={{ width: ledMode ? 380 : 300, height: ledMode ? 380 : 300 }}
            >
              <svg
                viewBox="0 0 320 320"
                className="h-full w-full rounded-full"
                style={{
                  transform: `rotate(${rotationDeg}deg)`,
                  transition: 'transform 4.6s cubic-bezier(0.10, 0.88, 0.18, 1)',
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
                  const fullName = (team?.name || team?.short_code || 'TEAM').trim();
                  const radius = sliceCount <= 4 ? 90 : sliceCount <= 8 ? 96 : 102;
                  const labelPos = polarToCartesian(160, 160, radius, midAngle);
                  // Keep spoke labels oriented so text reads cleanly and never upside-down
                  const radialRot = midAngle > 180 ? midAngle + 90 : midAngle - 90;

                  const baseFontSize =
                    sliceCount <= 2
                      ? 14
                      : sliceCount <= 4
                        ? 12
                        : sliceCount <= 6
                          ? 10.5
                          : sliceCount <= 10
                            ? 9
                            : 7.8;
                  const lenPenalty = fullName.length > 16 ? 2 : fullName.length > 12 ? 1 : 0;
                  const fontSize = Math.max(7, baseFontSize - lenPenalty);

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
                        d={buildWedgePath(160, 160, 158, startAngle, endAngle)}
                        fill={fill}
                        stroke="#fbbf24"
                        strokeWidth={1.5}
                      />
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
                <circle cx="160" cy="160" r="24" fill="#fbbf24" stroke="#070b12" strokeWidth="4" />
                <text
                  x="160"
                  y="161"
                  fill="#070b12"
                  fontSize="10"
                  fontWeight="900"
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  DRAW
                </text>
              </svg>
            </div>
          </div>

          {/* Last Pick Spotlight */}
          {lastPickedTeam && (
            <div className="w-full max-w-sm rounded-xl border border-amber-400/50 bg-amber-950/25 px-4 py-3 text-center">
              <p className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                {draw.lastPickKind === 'bye'
                  ? 'Lucky Bye Drawn!'
                  : draw.lastPickKind === 'team_a'
                    ? 'First Team Picked'
                    : 'Matchup Locked!'}
              </p>
              <p className="mt-0.5 font-display text-lg font-black text-white">
                {lastPickedTeam.name} ({lastPickedTeam.short_code})
              </p>
            </div>
          )}

          {/* Action Controls (Admin / Operator only) */}
          {interactive && (
            <div className="flex w-full max-w-sm flex-col gap-2">
              {draw.status !== 'completed' ? (
                <>
                  <button
                    type="button"
                    disabled={spinning || autoRunning}
                    onClick={() => void triggerSingleSpin()}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                  >
                    <RotateCw className={`h-4 w-4 ${spinning ? 'animate-spin' : ''}`} />
                    {spinning ? 'Spinning Wheel...' : nextActionLabel}
                  </button>
                  <button
                    type="button"
                    disabled={spinning || autoRunning}
                    onClick={() => void triggerAutoDraw()}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-4 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    1-Click Draw Entire Round Automatically
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void onClose?.()}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-sm font-black text-slate-950 hover:bg-emerald-300"
                >
                  <Trophy className="h-4 w-4" />
                  Done — View {draw.roundName} Fixtures
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Lucky Byes & Paired Matchups */}
        <div className="space-y-4 lg:col-span-6">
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
                        {t?.name ?? id}
                        <span className="text-[10px] font-black text-emerald-300">BYE</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {pendingTeamA && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-950/20 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Awaiting Opponent
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <TeamCrest
                    name={pendingTeamA.name}
                    shortCode={pendingTeamA.short_code}
                    logoUrl={pendingTeamA.logo_url}
                    primaryColor={pendingTeamA.primary_color}
                    size="sm"
                  />
                  <span className="font-display text-base font-black text-white">
                    {pendingTeamA.name}
                  </span>
                </div>
                <span className="font-display text-sm font-black text-amber-400">vs ???</span>
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <p className="text-xs font-black uppercase tracking-wider text-slate-300">
              Drawn Matchups
            </p>
            {draw.pairedMatches.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-500">
                Spin the wheel to draw each matchup live!
              </div>
            ) : (
              <div className="space-y-2">
                {draw.pairedMatches.map((pair, idx) => {
                  const tA = teamsById[pair.teamAId];
                  const tB = teamsById[pair.teamBId];
                  return (
                    <div
                      key={`${pair.teamAId}-${pair.teamBId}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-3"
                    >
                      <span className="font-mono-num text-xs font-bold text-slate-400">
                        M{idx + 1}
                      </span>
                      <div className="flex min-w-0 flex-1 items-center justify-center gap-3 text-sm font-extrabold text-white">
                        <span className="truncate">{tA?.name ?? 'Team A'}</span>
                        <span className="text-xs font-black text-amber-400">VS</span>
                        <span className="truncate">{tB?.name ?? 'Team B'}</span>
                      </div>
                      <span className="shrink-0 rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-300">
                        Scheduled
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
