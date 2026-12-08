import { useEffect, useRef, useState } from 'react';
import {
  Cast,
  Check,
  Copy,
  Monitor,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  broadcastLedConfig,
  buildLedScreenUrl,
  buildTournamentCastUrl,
  parseTournamentLedConfig,
  persistTournamentLedConfig,
  updateMatchLedLayout,
  type LedDisplayScale,
  type LedScreenType,
} from '../services/publicDisplayService';
import type { Match, OverlayLayout, Team, Tournament } from '../types/database';
import { TeamCrest } from './TeamCrest';

export interface LedRemoteControlProps {
  match: Match;
  tournament: Tournament;
  teamA: Team;
  teamB: Team;
  variant?: 'inline' | 'modal';
  title?: string;
  subtitle?: string;
  onLayoutChanged?: (nextLayout: OverlayLayout) => void;
  onClose?: () => void;
}

function copyTextSafely(text: string, onSuccess: () => void): void {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard
      .writeText(text)
      .then(onSuccess)
      .catch(() => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        onSuccess();
      });
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    onSuccess();
  }
}

export function LedRemoteControl({
  match,
  tournament,
  teamA,
  teamB,
  variant = 'inline',
  title,
  subtitle,
  onLayoutChanged,
  onClose,
}: LedRemoteControlProps) {
  const saved = parseTournamentLedConfig(tournament.rules_json);
  const initialMode: OverlayLayout =
    match.status === 'completed' && match.active_overlay_layout === 'tv'
      ? 'result'
      : match.active_overlay_layout || 'tv';

  const [ledLayout, setLedLayout] = useState<OverlayLayout>(initialMode);
  const [screenType, setScreenType] = useState<LedScreenType>(saved.screenType);
  const [ledScale, setLedScale] = useState<LedDisplayScale>(saved.scale);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(saved.soundEnabled);
  const [soundVolume, setSoundVolume] = useState<number>(saved.soundVolume);
  const persistTimerRef = useRef<number | null>(null);
  const [castingNow, setCastingNow] = useState<boolean>(
    saved.activeCastMatchId === match.id
  );
  const [copiedCast, setCopiedCast] = useState(false);
  const [copiedMatch, setCopiedMatch] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<OverlayLayout | null>(null);

  useEffect(() => {
    const nextSaved = parseTournamentLedConfig(tournament.rules_json);
    setLedLayout(
      match.status === 'completed' && match.active_overlay_layout === 'tv'
        ? 'result'
        : match.active_overlay_layout || 'tv'
    );
    setScreenType(nextSaved.screenType);
    setLedScale(nextSaved.scale);
    setSoundEnabled(nextSaved.soundEnabled);
    setSoundVolume(nextSaved.soundVolume);
    setCastingNow(nextSaved.activeCastMatchId === match.id);
  }, [match.id, match.status, match.active_overlay_layout, tournament.rules_json]);

  useEffect(() => {
    if (variant !== 'modal' || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [variant, onClose]);

  const pushConfigAndCast = (
    nextScreen: LedScreenType,
    nextScale: LedDisplayScale,
    nextSound: boolean,
    nextVolume: number,
    pinMatch: boolean,
    debouncePersist = false
  ) => {
    const nowIso = new Date().toISOString();
    const cfg = {
      screenType: nextScreen,
      scale: nextScale,
      soundEnabled: nextSound,
      soundVolume: nextVolume,
      ...(pinMatch
        ? { activeCastMatchId: match.id, activeCastUpdatedAt: nowIso }
        : {}),
    };
    if (pinMatch) setCastingNow(true);
    void broadcastLedConfig(match.id, cfg);
    void broadcastLedConfig(tournament.id, cfg);
    if (debouncePersist) {
      if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = window.setTimeout(() => {
        void persistTournamentLedConfig(tournament.id, tournament.rules_json, cfg).catch(() => {});
      }, 350);
    } else {
      void persistTournamentLedConfig(tournament.id, tournament.rules_json, cfg).catch(() => {
        // Scorer logins update via live broadcast even when tournament row is admin-locked
      });
    }
  };

  const handleSelectLayout = async (mode: OverlayLayout) => {
    setStatusError(null);
    setBusyMode(mode);
    setLedLayout(mode);
    try {
      await updateMatchLedLayout(match.id, mode);
      pushConfigAndCast(screenType, ledScale, soundEnabled, soundVolume, true);
      onLayoutChanged?.(mode);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to switch LED screen mode.'
      );
    } finally {
      setBusyMode(null);
    }
  };

  const handleCastThisMatch = async () => {
    setStatusError(null);
    try {
      await updateMatchLedLayout(match.id, ledLayout);
      pushConfigAndCast(screenType, ledScale, soundEnabled, soundVolume, true);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to cast match to LED display.'
      );
    }
  };

  const castUrl = buildTournamentCastUrl(tournament.id, screenType, ledScale);
  const matchLedUrl = buildLedScreenUrl(match.id, screenType, ledScale);

  const modeOptions: { id: OverlayLayout; label: string; hint: string }[] = [
    { id: 'tv', label: 'Live', hint: 'Live HUD' },
    { id: 'full', label: 'Scorecard', hint: 'Bat & Bowl Stats' },
    { id: 'compact', label: 'Qualified', hint: 'Qualified / Eliminated' },
    { id: 'result', label: 'Result', hint: 'Winner, Stats & Status' },
  ];

  const card = (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-[#0d1422] p-4 sm:p-5 text-slate-100 shadow-2xl">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <Monitor className="h-3.5 w-3.5" />
              Private LED Remote
            </span>
            <span className="text-xs font-semibold text-slate-400">
              Match {match.match_number} · {match.status.replace('_', ' ')}
            </span>
          </div>
          <h2 className="mt-1.5 font-display text-base font-bold text-white sm:text-lg">
            {title || `${teamA.name} vs ${teamB.name}`}
          </h2>
          {(subtitle || match.result_summary) && (
            <p className="mt-0.5 text-xs font-medium text-amber-300">
              {subtitle || match.result_summary}
            </p>
          )}
        </div>

        {variant === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close LED remote"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Team strip + Cast Match CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <TeamCrest
            name={teamA.name}
            shortCode={teamA.short_code}
            logoUrl={teamA.logo_url}
            primaryColor={teamA.primary_color}
            size="sm"
          />
          <span className="text-xs font-bold text-white">{teamA.short_code}</span>
          <span className="text-[11px] text-slate-500">vs</span>
          <TeamCrest
            name={teamB.name}
            shortCode={teamB.short_code}
            logoUrl={teamB.logo_url}
            primaryColor={teamB.primary_color}
            size="sm"
          />
          <span className="text-xs font-bold text-white">{teamB.short_code}</span>
        </div>

        <button
          type="button"
          onClick={() => void handleCastThisMatch()}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition ${
            castingNow
              ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
              : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
          }`}
        >
          <Cast className="h-3.5 w-3.5" />
          {castingNow ? 'Casting on Big Screen' : 'Cast Match on Big Screen'}
        </button>
      </div>

      {statusError && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
          {statusError}
        </div>
      )}

      {/* Big Screen View Mode Buttons */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Show on Stadium LED / TV
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {modeOptions.map((mode) => {
            const active = ledLayout === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                disabled={busyMode === mode.id}
                onClick={() => void handleSelectLayout(mode.id)}
                className={`flex min-h-[54px] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? 'border-amber-400 bg-amber-400 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.2)]'
                    : 'border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-500 hover:text-white'
                }`}
              >
                <span className="text-xs font-extrabold">{mode.label}</span>
                <span
                  className={`text-[10px] font-medium ${
                    active ? 'text-slate-900' : 'text-slate-400'
                  }`}
                >
                  {mode.hint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Screen Type, Scale, Sound */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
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
                onClick={() => {
                  setScreenType(opt.id);
                  pushConfigAndCast(opt.id, ledScale, soundEnabled, soundVolume, false);
                }}
                className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-bold transition ${
                  screenType === opt.id
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            {(
              [
                { id: 'normal', label: 'Normal' },
                { id: 'xl', label: 'XL Size' },
              ] as { id: LedDisplayScale; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setLedScale(opt.id);
                  pushConfigAndCast(screenType, opt.id, soundEnabled, soundVolume, false);
                }}
                className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-bold transition ${
                  ledScale === opt.id
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex min-h-[34px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5">
            <button
              type="button"
              onClick={() => {
                const nextSound = !soundEnabled;
                const nextVol = nextSound && soundVolume === 0 ? 40 : soundVolume;
                setSoundEnabled(nextSound);
                setSoundVolume(nextVol);
                pushConfigAndCast(screenType, ledScale, nextSound, nextVol, false);
              }}
              className={`inline-flex items-center gap-1 text-xs font-bold transition ${
                soundEnabled && soundVolume > 0 ? 'text-amber-300' : 'text-slate-400'
              }`}
              title="Mute / Unmute stadium sound"
            >
              {soundEnabled && soundVolume > 0 ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{soundEnabled && soundVolume > 0 ? 'Crowd' : 'Muted'}</span>
            </button>
            <input
              type="range"
              aria-label="Stadium crowd and celebration volume"
              min={0}
              max={100}
              step={5}
              value={soundEnabled ? soundVolume : 0}
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                const nextSound = nextVol > 0;
                setSoundVolume(nextVol);
                setSoundEnabled(nextSound);
                pushConfigAndCast(screenType, ledScale, nextSound, nextVol, false, true);
              }}
              className="h-1.5 w-24 cursor-pointer accent-amber-400"
            />
            <span className="w-8 text-right font-mono-num text-[11px] font-bold text-slate-300">
              {soundEnabled ? `${soundVolume}%` : '0%'}
            </span>
          </div>
        </div>
      </div>

      {/* Public Display Links (Permanent Cast URL + Direct Match LED URL) */}
      <div className="space-y-2 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-white">Permanent Cast Screen</p>
            <p className="text-[11px] text-slate-400">
              Open once on your stadium LED or TV. Automatically follows every match &amp; post-match view with no backend controls shown.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                copyTextSafely(castUrl, () => {
                  setCopiedCast(true);
                  window.setTimeout(() => setCopiedCast(false), 1800);
                })
              }
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:text-white"
            >
              {copiedCast ? (
                <Check className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedCast ? 'Copied Cast Link' : 'Copy Cast Link'}
            </button>
            <a
              href={castUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
            >
              <Tv className="h-3.5 w-3.5" />
              Open Cast Screen
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
          <span className="text-[11px] text-slate-400">Direct link for this match only:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                copyTextSafely(matchLedUrl, () => {
                  setCopiedMatch(true);
                  window.setTimeout(() => setCopiedMatch(false), 1800);
                })
              }
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 text-[11px] font-semibold text-slate-300 hover:text-white"
            >
              {copiedMatch ? (
                <Check className="h-3 w-3 text-amber-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedMatch ? 'Copied' : 'Copy Match URL'}
            </button>
            <a
              href={matchLedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/15 px-2.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25 whitespace-nowrap"
            >
              <Monitor className="h-3 w-3" />
              Open Match LED
            </a>
          </div>
        </div>
      </div>
    </div>
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose?.();
        }}
      >
        <div className="w-full max-w-2xl">{card}</div>
      </div>
    );
  }

  return card;
}
