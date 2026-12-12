import { useEffect, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Cast,
  Check,
  Copy,
  Home,
  Megaphone,
  Monitor,
  Music2,
  Play,
  Square,
  Timer,
  Trophy,
  Tv,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import { cancelAdTakeover } from '../services/adMediaService';
import {
  broadcastLedConfig,
  buildTournamentCastUrl,
  cancelAwardsCast,
  cancelCountdownCast,
  cancelHomeBannerCast,
  cancelStatsCast,
  cancelStatusCast,
  dismissChampionCelebration,
  dismissFinalistsReveal,
  dismissMatchIntroBanner,
  isCountdownCastActive,
  parseAwardsCast,
  parseChampionCelebration,
  parseCountdownCast,
  parseFinalistsReveal,
  parseMatchIntroBanner,
  parseStatsCastTab,
  parseTournamentLedConfig,
  parseYouTubeCast,
  persistTournamentLedConfig,
  pinMatchToTournamentCast,
  sanitizeHydratedAd,
  subscribeLedConfig,
  triggerCountdownCast,
  triggerHomeBannerCast,
  triggerStatusCast,
  UNIVERSAL_CAST_WINDOW_NAME,
  updateMatchLedLayout,
  type ActiveAdTakeover,
  type AwardsCastState,
  type ChampionCelebrationState,
  type CountdownCastState,
  type CustomSoundItem,
  type FinalistsRevealState,
  type LedDisplayScale,
  type LedScreenType,
  type MatchIntroBannerState,
  type StatsCastTab,
  type YouTubeCastState,
} from '../services/publicDisplayService';
import type { Match, OverlayLayout, Team, Tournament } from '../types/database';
import { PushAdModal } from './PushAdModal';
import { SoundboardPanel } from './SoundboardPanel';
import { TeamCrest } from './TeamCrest';
import { YouTubeCastModal } from './YouTubeCastModal';

export interface LedRemoteControlProps {
  match: Match;
  tournament: Tournament;
  teamA: Team;
  teamB: Team;
  variant?: 'inline' | 'modal';
  title?: string;
  subtitle?: string;
  onLayoutChanged?: (nextLayout: OverlayLayout) => void;
  onTournamentRulesUpdated?: (
    tournamentId: string,
    nextRules: Record<string, unknown>
  ) => void;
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
  onTournamentRulesUpdated,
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
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(saved.sfxEnabled);
  const [sfxVolume, setSfxVolume] = useState<number>(saved.sfxVolume);
  const persistTimerRef = useRef<number | null>(null);
  const [castingNow, setCastingNow] = useState<boolean>(
    saved.activeCastMatchId === match.id
  );
  const [copiedCast, setCopiedCast] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [busyCast, setBusyCast] = useState(false);
  const [busyMode, setBusyMode] = useState<OverlayLayout | null>(null);
  const [activeAd, setActiveAd] = useState<ActiveAdTakeover | null>(
    sanitizeHydratedAd(saved.activeAd)
  );
  const [showPushAdModal, setShowPushAdModal] = useState(false);
  const [youtubeCast, setYoutubeCast] = useState<YouTubeCastState | null>(saved.youtubeCast);
  const [customSounds, setCustomSounds] = useState<CustomSoundItem[]>(saved.customSounds);
  const [showYouTubeModal, setShowYouTubeModal] = useState(false);
  const [showSoundboardModal, setShowSoundboardModal] = useState(false);
  const [cancellingAd, setCancellingAd] = useState(false);
  const [statusCast, setStatusCast] = useState<boolean>(saved.statusCast);
  const [statsCastTab, setStatsCastTab] = useState<StatsCastTab | null>(saved.statsCastTab);
  const [finalistsReveal, setFinalistsReveal] = useState<FinalistsRevealState | null>(
    saved.finalistsReveal
  );
  const [championCelebration, setChampionCelebration] =
    useState<ChampionCelebrationState | null>(saved.championCelebration);
  const [matchIntroBanner, setMatchIntroBanner] =
    useState<MatchIntroBannerState | null>(saved.matchIntroBanner);
  const [awardsCast, setAwardsCast] = useState<AwardsCastState | null>(saved.awardsCast);
  const [homeBannerCast, setHomeBannerCast] = useState<boolean>(saved.homeBannerCast);
  const [countdownCast, setCountdownCast] = useState<CountdownCastState | null>(() =>
    isCountdownCastActive(saved.countdownCast) ? saved.countdownCast : null
  );
  const [countdownBusy, setCountdownBusy] = useState(false);
  const [castingHomeBusy, setCastingHomeBusy] = useState(false);
  const [castingStatusBusy, setCastingStatusBusy] = useState(false);
  const [cancellingStatsCast, setCancellingStatsCast] = useState(false);
  const [goingLiveBusy, setGoingLiveBusy] = useState(false);
  const [dismissingOverlay, setDismissingOverlay] = useState<'finalists' | 'champion' | null>(null);
  const [dismissingAwards, setDismissingAwards] = useState(false);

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
    setSfxEnabled(nextSaved.sfxEnabled);
    setSfxVolume(nextSaved.sfxVolume);
    setCastingNow(nextSaved.activeCastMatchId === match.id);
    setActiveAd(sanitizeHydratedAd(nextSaved.activeAd));
    setStatusCast(nextSaved.statusCast);
    setStatsCastTab(nextSaved.statsCastTab);
    setFinalistsReveal(nextSaved.finalistsReveal);
    setChampionCelebration(nextSaved.championCelebration);
    setMatchIntroBanner(nextSaved.matchIntroBanner);
    setAwardsCast(nextSaved.awardsCast);
    setHomeBannerCast(nextSaved.homeBannerCast);
    setYoutubeCast(nextSaved.youtubeCast);
    setCountdownCast(
      isCountdownCastActive(nextSaved.countdownCast) ? nextSaved.countdownCast : null
    );
    setCustomSounds(nextSaved.customSounds);
  }, [match.id, match.status, match.active_overlay_layout, tournament.rules_json]);

  useEffect(() => {
    if (!countdownCast) return;
    const endAt =
      new Date(countdownCast.startedAt).getTime() + countdownCast.durationSec * 1000 + 2400;
    const msLeft = Math.max(250, endAt - Date.now());
    const t = window.setTimeout(() => setCountdownCast(null), msLeft);
    return () => window.clearTimeout(t);
  }, [countdownCast]);

  useEffect(() => {
    const unsub = subscribeLedConfig(tournament.id, (cfg) => {
      if (typeof cfg.soundEnabled === 'boolean') {
        setSoundEnabled(cfg.soundEnabled);
      }
      if (typeof cfg.soundVolume === 'number') {
        setSoundVolume(cfg.soundVolume);
      }
      if (typeof cfg.sfxEnabled === 'boolean') {
        setSfxEnabled(cfg.sfxEnabled);
      }
      if (typeof cfg.sfxVolume === 'number') {
        setSfxVolume(cfg.sfxVolume);
      }
      if (cfg.activeAd !== undefined) {
        setActiveAd(cfg.activeAd ?? null);
      }
      if (typeof cfg.statusCast === 'boolean') {
        setStatusCast(cfg.statusCast);
      }
      if ('statsCastTab' in cfg) {
        setStatsCastTab(parseStatsCastTab(cfg.statsCastTab));
      }
      if ('finalistsReveal' in cfg) {
        setFinalistsReveal(parseFinalistsReveal(cfg.finalistsReveal));
      }
      if ('championCelebration' in cfg) {
        setChampionCelebration(parseChampionCelebration(cfg.championCelebration));
      }
      if ('matchIntroBanner' in cfg) {
        setMatchIntroBanner(parseMatchIntroBanner(cfg.matchIntroBanner));
      }
      if ('awardsCast' in cfg) {
        setAwardsCast(parseAwardsCast(cfg.awardsCast));
      }
      if (typeof cfg.homeBannerCast === 'boolean') {
        setHomeBannerCast(cfg.homeBannerCast);
      }
      if ('youtubeCast' in cfg) {
        setYoutubeCast(parseYouTubeCast(cfg.youtubeCast));
      }
      if ('countdownCast' in cfg) {
        const parsedCd = parseCountdownCast(cfg.countdownCast);
        setCountdownCast(isCountdownCastActive(parsedCd) ? parsedCd : null);
      }
      if (Array.isArray(cfg.customSounds)) {
        setCustomSounds(cfg.customSounds);
      }
    });
    return () => unsub();
  }, [tournament.id]);

  useEffect(() => {
    if (variant !== 'modal' || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showPushAdModal && !showYouTubeModal && !showSoundboardModal) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [variant, onClose, showPushAdModal, showYouTubeModal, showSoundboardModal]);

  const pushConfigOnly = (
    nextScreen: LedScreenType,
    nextScale: LedDisplayScale,
    nextSound: boolean,
    nextVolume: number,
    debouncePersist = false,
    nextSfxEnabled: boolean = sfxEnabled,
    nextSfxVolume: number = sfxVolume
  ) => {
    const cfg = {
      screenType: nextScreen,
      scale: nextScale,
      soundEnabled: nextSound,
      soundVolume: nextVolume,
      sfxEnabled: nextSfxEnabled,
      sfxVolume: nextSfxVolume,
    };
    void broadcastLedConfig(match.id, cfg);
    void broadcastLedConfig(tournament.id, cfg);
    const runPersist = () => {
      void persistTournamentLedConfig(tournament.id, tournament.rules_json, cfg)
        .then((nextRules) => {
          if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
        })
        .catch(() => {
          // Scorers still apply updates via live broadcast
        });
    };
    if (debouncePersist) {
      if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = window.setTimeout(runPersist, 350);
    } else {
      runPersist();
    }
  };

  const isIntroBannerShowing = Boolean(
    matchIntroBanner && matchIntroBanner.matchId === match.id
  );

  const handleGoLiveToScoreboard = async () => {
    setStatusError(null);
    setStatusNotice(null);
    setGoingLiveBusy(true);
    setActiveAd(null);
    setMatchIntroBanner(null);
    setHomeBannerCast(false);
    setAwardsCast(null);
    setStatusCast(false);
    setStatsCastTab(null);
    setYoutubeCast(null);
    setLedLayout('tv');
    setCastingNow(true);
    try {
      const { nextRules } = await dismissMatchIntroBanner({
        tournamentId: tournament.id,
        matchId: match.id,
        rulesJson: tournament.rules_json,
        config: {
          screenType,
          scale: ledScale,
          soundEnabled,
          soundVolume,
          sfxEnabled,
          sfxVolume,
        },
      });
      if (nextRules) {
        onTournamentRulesUpdated?.(tournament.id, nextRules);
      }
      onLayoutChanged?.('tv');
      setStatusNotice(`Match ${match.match_number} is now LIVE on the Big Screen scoreboard.`);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to switch Big Screen to live scoreboard.'
      );
    } finally {
      setGoingLiveBusy(false);
    }
  };

  const handleSelectLayout = async (mode: OverlayLayout) => {
    setStatusError(null);
    setStatusNotice(null);
    setBusyMode(mode);
    setActiveAd(null);
    setLedLayout(mode);
    setCastingNow(true);
    setMatchIntroBanner(null);
    setHomeBannerCast(false);
    setAwardsCast(null);
    setStatusCast(false);
    setStatsCastTab(null);
    setYoutubeCast(null);
    try {
      await updateMatchLedLayout(match.id, mode);
      const { nextRules } = await pinMatchToTournamentCast({
        tournamentId: tournament.id,
        matchId: match.id,
        rulesJson: tournament.rules_json,
        config: {
          screenType,
          scale: ledScale,
          soundEnabled,
          soundVolume,
          sfxEnabled,
          sfxVolume,
          layout: mode,
          matchIntroBanner: null,
        },
      });
      if (nextRules) {
        onTournamentRulesUpdated?.(tournament.id, nextRules);
      }
      onLayoutChanged?.(mode);
      setStatusNotice(`Sent Match ${match.match_number} (${mode === 'tv' ? 'Live' : mode === 'full' ? 'Scorecard' : mode === 'compact' ? 'Qualified' : 'Result'}) to Big Screen.`);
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
    setStatusNotice(null);
    setBusyCast(true);
    setActiveAd(null);
    setCastingNow(true);
    setMatchIntroBanner(null);
    setHomeBannerCast(false);
    setAwardsCast(null);
    setStatusCast(false);
    setStatsCastTab(null);
    setYoutubeCast(null);
    try {
      await updateMatchLedLayout(match.id, ledLayout);
      const { nextRules } = await pinMatchToTournamentCast({
        tournamentId: tournament.id,
        matchId: match.id,
        rulesJson: tournament.rules_json,
        config: {
          screenType,
          scale: ledScale,
          soundEnabled,
          soundVolume,
          sfxEnabled,
          sfxVolume,
          layout: ledLayout,
          matchIntroBanner: null,
        },
      });
      if (nextRules) {
        onTournamentRulesUpdated?.(tournament.id, nextRules);
      }
      onLayoutChanged?.(ledLayout);
      setStatusNotice(
        `Now casting Match ${match.match_number} on Big Screen. Keep Permanent Cast Screen open or click Open Cast Screen below.`
      );
    } catch (err) {
      setCastingNow(false);
      setStatusError(
        err instanceof Error ? err.message : 'Unable to cast match to LED display.'
      );
    } finally {
      setBusyCast(false);
    }
  };

  const castUrl = buildTournamentCastUrl(tournament.id, screenType, ledScale);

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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={goingLiveBusy}
            onClick={() => void handleGoLiveToScoreboard()}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
              isIntroBannerShowing
                ? 'bg-emerald-400 text-slate-950 shadow-[0_0_20px_rgba(52,211,153,0.45)] hover:bg-emerald-300'
                : 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {goingLiveBusy ? 'Going Live...' : "Go Live · Let's Play"}
          </button>

          <button
            type="button"
            disabled={busyCast}
            onClick={() => void handleCastThisMatch()}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition disabled:opacity-60 ${
              castingNow
                ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
            }`}
          >
            <Cast className="h-3.5 w-3.5" />
            {busyCast
              ? 'Casting...'
              : castingNow
                ? 'Casting on Big Screen'
                : 'Cast Match on Big Screen'}
          </button>
        </div>
      </div>

      {isIntroBannerShowing && matchIntroBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/45 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
          <div className="min-w-0">
            <span className="font-extrabold uppercase tracking-wider text-emerald-300">
              Pre-Match Intro / Playing Lineup On Screen:
            </span>{' '}
            <span className="font-semibold text-white">
              {matchIntroBanner.tossWinnerName} won the toss &amp; opted to{' '}
              {matchIntroBanner.tossDecision === 'bat' ? 'Bat' : 'Bowl'}
            </span>
          </div>
          <span className="font-semibold text-emerald-200">
            Click Go Live · Let&apos;s Play to switch to Match Scoreboard
          </span>
        </div>
      )}

      {statusError && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
          {statusError}
        </div>
      )}
      {statusNotice && !statusError && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
          {statusNotice}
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
                  pushConfigOnly(opt.id, ledScale, soundEnabled, soundVolume);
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
                  pushConfigOnly(screenType, opt.id, soundEnabled, soundVolume);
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
                pushConfigOnly(screenType, ledScale, nextSound, nextVol);
              }}
              className={`inline-flex items-center gap-1 text-xs font-bold transition ${
                soundEnabled && soundVolume > 0 ? 'text-amber-300' : 'text-slate-400'
              }`}
              title="Mute / Unmute continuous stadium crowd background loop"
            >
              {soundEnabled && soundVolume > 0 ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{soundEnabled && soundVolume > 0 ? 'Crowd' : 'Crowd Off'}</span>
            </button>
            <input
              type="range"
              aria-label="Stadium crowd background volume"
              min={0}
              max={100}
              step={5}
              value={soundEnabled ? soundVolume : 0}
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                const nextSound = nextVol > 0;
                setSoundVolume(nextVol);
                setSoundEnabled(nextSound);
                pushConfigOnly(screenType, ledScale, nextSound, nextVol, true);
              }}
              className="h-1.5 w-20 cursor-pointer accent-amber-400"
            />
            <span className="w-8 text-right font-mono-num text-[11px] font-bold text-slate-300">
              {soundEnabled ? `${soundVolume}%` : '0%'}
            </span>
          </div>

          <div className="inline-flex min-h-[34px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5">
            <button
              type="button"
              onClick={() => {
                const nextSfx = !sfxEnabled;
                const nextSfxVol = nextSfx && sfxVolume === 0 ? 85 : sfxVolume;
                setSfxEnabled(nextSfx);
                setSfxVolume(nextSfxVol);
                pushConfigOnly(screenType, ledScale, soundEnabled, soundVolume, false, nextSfx, nextSfxVol);
              }}
              className={`inline-flex items-center gap-1 text-xs font-bold transition ${
                sfxEnabled && sfxVolume > 0 ? 'text-sky-300' : 'text-slate-400'
              }`}
              title="Mute / Unmute 4/6/W, No-Ball siren, transitions & soundboard SFX"
            >
              {sfxEnabled && sfxVolume > 0 ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{sfxEnabled && sfxVolume > 0 ? 'SFX' : 'SFX Off'}</span>
            </button>
            <input
              type="range"
              aria-label="Sound effects and siren volume"
              min={0}
              max={100}
              step={5}
              value={sfxEnabled ? sfxVolume : 0}
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                const nextSfx = nextVol > 0;
                setSfxVolume(nextVol);
                setSfxEnabled(nextSfx);
                pushConfigOnly(screenType, ledScale, soundEnabled, soundVolume, true, nextSfx, nextVol);
              }}
              className="h-1.5 w-20 cursor-pointer accent-sky-400"
            />
            <span className="w-8 text-right font-mono-num text-[11px] font-bold text-slate-300">
              {sfxEnabled ? `${sfxVolume}%` : '0%'}
            </span>
          </div>

          <button
            type="button"
            disabled={castingHomeBusy}
            onClick={async () => {
              setCastingHomeBusy(true);
              setStatusError(null);
              try {
                if (homeBannerCast) {
                  const { nextRules } = await cancelHomeBannerCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setHomeBannerCast(false);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                  setStatusNotice('Exited Tournament Home Screen back to live feed.');
                } else {
                  const { nextRules } = await triggerHomeBannerCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setHomeBannerCast(true);
                  setStatusCast(false);
                  setStatsCastTab(null);
                  setAwardsCast(null);
                  setYoutubeCast(null);
                  setActiveAd(null);
                  setMatchIntroBanner(null);
                  setFinalistsReveal(null);
                  setChampionCelebration(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                  setStatusNotice('Showing Tournament Idle Banner on Home Screen.');
                }
              } catch (err) {
                setStatusError(
                  err instanceof Error ? err.message : 'Unable to switch Tournament Home Screen.'
                );
              } finally {
                setCastingHomeBusy(false);
              }
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
              homeBannerCast
                ? 'bg-amber-400 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.35)] hover:bg-amber-300'
                : 'border border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            {castingHomeBusy ? 'Switching...' : homeBannerCast ? 'Home Banner Live' : 'Home Screen'}
          </button>

          <button
            type="button"
            disabled={countdownBusy}
            onClick={async () => {
              setCountdownBusy(true);
              setStatusError(null);
              try {
                if (countdownCast && isCountdownCastActive(countdownCast)) {
                  const { nextRules } = await cancelCountdownCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setCountdownCast(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                  setStatusNotice('Stopped Match Starter Countdown.');
                } else {
                  const { countdownCast: nextCountdown, nextRules } = await triggerCountdownCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                    durationSec: 10,
                  });
                  setCountdownCast(nextCountdown);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                  setStatusNotice("Started 10 → 1 → LET'S GO! Countdown on Big Screen.");
                }
              } catch (err) {
                setStatusError(
                  err instanceof Error ? err.message : 'Unable to trigger Match Countdown.'
                );
              } finally {
                setCountdownBusy(false);
              }
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
              countdownCast
                ? 'bg-emerald-400 text-slate-950 shadow-[0_0_16px_rgba(52,211,153,0.4)] hover:bg-emerald-300'
                : 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            <Timer className="h-3.5 w-3.5" />
            {countdownBusy
              ? 'Starting...'
              : countdownCast
                ? 'Stop Countdown'
                : '10→1 Countdown'}
          </button>

          <button
            type="button"
            disabled={castingStatusBusy}
            onClick={async () => {
              setCastingStatusBusy(true);
              setStatusError(null);
              try {
                if (statusCast) {
                  const { nextRules } = await cancelStatusCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setStatusCast(false);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                } else {
                  const { nextRules } = await triggerStatusCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setStatusCast(true);
                  setStatsCastTab(null);
                  setAwardsCast(null);
                  setHomeBannerCast(false);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                }
              } catch (err) {
                setStatusError(
                  err instanceof Error ? err.message : 'Unable to toggle Status cast.'
                );
              } finally {
                setCastingStatusBusy(false);
              }
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
              statusCast
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'border border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
            }`}
          >
            {statusCast ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <BarChart3 className="h-3.5 w-3.5" />
            )}
            {castingStatusBusy
              ? 'Updating...'
              : statusCast
                ? 'Cancel Status'
                : 'Cast Status'}
          </button>
          {statsCastTab && (
            <button
              type="button"
              disabled={cancellingStatsCast}
              onClick={async () => {
                setCancellingStatsCast(true);
                setStatusError(null);
                try {
                  const { nextRules } = await cancelStatsCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setStatsCastTab(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                } catch (err) {
                  setStatusError(
                    err instanceof Error ? err.message : 'Unable to stop Stats cast.'
                  );
                } finally {
                  setCancellingStatsCast(false);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              {cancellingStatsCast ? 'Stopping...' : `Stop Stats (${statsCastTab.toUpperCase()})`}
            </button>
          )}

          {finalistsReveal && (
            <button
              type="button"
              disabled={dismissingOverlay === 'finalists'}
              onClick={async () => {
                setDismissingOverlay('finalists');
                try {
                  const { nextRules } = await dismissFinalistsReveal({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setFinalistsReveal(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                } finally {
                  setDismissingOverlay(null);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60 whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              {dismissingOverlay === 'finalists' ? 'Hiding...' : 'Hide Finalists'}
            </button>
          )}

          {championCelebration && (
            <button
              type="button"
              disabled={dismissingOverlay === 'champion'}
              onClick={async () => {
                setDismissingOverlay('champion');
                try {
                  const { nextRules } = await dismissChampionCelebration({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setChampionCelebration(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                } finally {
                  setDismissingOverlay(null);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60 whitespace-nowrap"
            >
              <Trophy className="h-3.5 w-3.5" />
              {dismissingOverlay === 'champion' ? 'Stopping...' : 'End Celebration'}
            </button>
          )}

          {awardsCast && (
            <button
              type="button"
              disabled={dismissingAwards}
              onClick={async () => {
                setDismissingAwards(true);
                try {
                  const { nextRules } = await cancelAwardsCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setAwardsCast(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                } finally {
                  setDismissingAwards(false);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60 whitespace-nowrap"
            >
              <Award className="h-3.5 w-3.5" />
              {dismissingAwards ? 'Hiding...' : 'Hide Awards'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowYouTubeModal(true)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition whitespace-nowrap ${
              youtubeCast
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'border border-red-500/50 bg-red-500/15 text-red-200 hover:bg-red-500/25'
            }`}
          >
            <Youtube className="h-3.5 w-3.5" />
            {youtubeCast ? 'YouTube Live' : 'YouTube'}
          </button>

          <button
            type="button"
            onClick={() => setShowSoundboardModal(true)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 text-xs font-bold text-amber-200 transition hover:bg-amber-400/25 whitespace-nowrap"
          >
            <Music2 className="h-3.5 w-3.5" />
            Sounds
          </button>

          <button
            type="button"
            onClick={() => setShowPushAdModal(true)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25"
          >
            <Megaphone className="h-3.5 w-3.5" />
            Push Ad
          </button>

          {activeAd && (
            <button
              type="button"
              disabled={cancellingAd}
              onClick={async () => {
                setCancellingAd(true);
                try {
                  const { nextRules } = await cancelAdTakeover({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setActiveAd(null);
                  if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                } finally {
                  setCancellingAd(false);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-500 px-3 text-xs font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-60"
            >
              <Square className="h-3 w-3 fill-current" />
              {cancellingAd ? 'Stopping...' : `Cancel Ad (${activeAd.title})`}
            </button>
          )}
        </div>
      </div>

      {/* Single Universal Cast Display */}
      <div className="space-y-2 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-white">Universal Cast Screen</p>
            <p className="text-[11px] text-slate-400">
              Single Big Screen tab controlled from here. Follows every match, wheel, scorecard, YouTube video &amp; stats without opening extra tabs.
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
              target={UNIVERSAL_CAST_WINDOW_NAME}
              onClick={() => {
                setActiveAd(null);
                setHomeBannerCast(false);
                setAwardsCast(null);
                void pinMatchToTournamentCast({
                  tournamentId: tournament.id,
                  matchId: match.id,
                  rulesJson: tournament.rules_json,
                  config: {
                    screenType,
                    scale: ledScale,
                    soundEnabled,
                    soundVolume,
                    sfxEnabled,
                    sfxVolume,
                    layout: ledLayout,
                  },
                })
                  .then(({ nextRules }) => {
                    if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
                  })
                  .catch(() => {});
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
            >
              <Tv className="h-3.5 w-3.5" />
              Universal Cast
            </a>
          </div>
        </div>
      </div>
    </div>
  );

  const modalOrInline =
    variant === 'modal' ? (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose?.();
        }}
      >
        <div className="w-full max-w-2xl">{card}</div>
      </div>
    ) : (
      card
    );

  return (
    <>
      {modalOrInline}
      <PushAdModal
        open={showPushAdModal}
        tournamentId={tournament.id}
        matchId={match.id}
        rulesJson={tournament.rules_json}
        activeAd={activeAd}
        onActiveAdChanged={(nextAd, nextRules) => {
          setActiveAd(nextAd);
          if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
        }}
        onClose={() => setShowPushAdModal(false)}
      />
      <YouTubeCastModal
        open={showYouTubeModal}
        tournamentId={tournament.id}
        matchId={match.id}
        rulesJson={tournament.rules_json}
        youtubeCast={youtubeCast}
        onYouTubeChanged={(nextYt, nextRules) => {
          setYoutubeCast(nextYt);
          if (nextYt) {
            setHomeBannerCast(false);
            setAwardsCast(null);
          }
          if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
        }}
        onClose={() => setShowYouTubeModal(false)}
      />
      <SoundboardPanel
        open={showSoundboardModal}
        tournamentId={tournament.id}
        matchId={match.id}
        rulesJson={tournament.rules_json}
        customSounds={customSounds}
        volume={sfxEnabled ? sfxVolume : 0}
        onCustomSoundsChanged={(nextSounds, nextRules) => {
          setCustomSounds(nextSounds);
          if (nextRules) onTournamentRulesUpdated?.(tournament.id, nextRules);
        }}
        onClose={() => setShowSoundboardModal(false)}
      />
    </>
  );
}
