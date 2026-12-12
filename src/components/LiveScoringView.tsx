import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Award,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Flag,
  Home,
  Megaphone,
  Monitor,
  Music2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import {
  computeAutoMotm,
  computeMatchResult,
  computeSuperOverResult,
  replayInnings,
  type AutoMotmCandidate,
  type DeliveryInput,
} from '../engine/cricketEngine';
import { isKnockoutTournament } from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import { cancelAdTakeover } from '../services/adMediaService';
import { BatBallLoader } from './BatBallLoader';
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
  triggerAwardsCast,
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
import { LedRemoteControl } from './LedRemoteControl';
import { PushAdModal } from './PushAdModal';
import { SoundboardPanel } from './SoundboardPanel';
import { YouTubeCastModal } from './YouTubeCastModal';
import {
  assignNewBatsmanInDb,
  buildInningsRules,
  editDeliveryInDb,
  endInningsManually,
  finalizeMatchAndStandings,
  loadLiveMatchBundle,
  loadMatchMotmPerformances,
  recordDeliveryInDb,
  startSecondInnings,
  startSuperOverInnings1,
  startSuperOverInnings2,
  undoLastDeliveryInDb,
  type LiveMatchBundle,
} from '../services/scoringService';
import type { ExtraType, OverlayLayout, WicketType } from '../types/database';
import {
  BowlerSelectModal,
  EditDeliveriesModal,
  ExtrasModal,
  NextBatsmanModal,
  WicketModal,
} from './ScoringModals';
import { TeamCrest } from './TeamCrest';

interface LiveScoringViewProps {
  matchId: string;
  onExit: () => void;
}

type SyncState = 'online' | 'saving';

function formatErrorMessage(err: unknown, fallback: string): string {
  let raw = '';
  if (err instanceof Error && err.message) {
    raw = err.message;
  } else if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; details?: unknown; hint?: unknown };
    const parts = [obj.message, obj.details, obj.hint]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (parts.length > 0) {
      raw = parts.join(' — ');
    }
  }
  if (/row-level security/i.test(raw)) {
    return "This match is locked to the Admin who created it. Ask an Admin to open Tournaments → Fixtures and tap 'Unlock All for Scorers' (or run 004_fix_scorer_permissions.sql in Supabase).";
  }
  return raw || fallback;
}

function generateClientUuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch {
    // fallback below
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function clearLegacyOfflineQueue(inningsId?: string): void {
  try {
    if (inningsId) {
      window.localStorage.removeItem(`cricpulse_queue_${inningsId}`);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('cricpulse_queue_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access issues
  }
}

export function LiveScoringView({ matchId, onExit }: LiveScoringViewProps) {
  const [bundle, setBundle] = useState<LiveMatchBundle | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryInput[]>([]);
  const [selectedBowlerId, setSelectedBowlerId] = useState<string>('');
  const [overthrowPending, setOverthrowPending] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('online');

  // Modals
  const [extrasModal, setExtrasModal] = useState<'wide' | 'no_ball' | 'bye' | 'leg_bye' | null>(
    null
  );
  const [showWicketModal, setShowWicketModal] = useState(false);
  const [showBowlerModal, setShowBowlerModal] = useState<'required' | 'optional' | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);

  // 2nd innings / Super Over openers & match result state
  const [inn2StrikerId, setInn2StrikerId] = useState('');
  const [inn2NonStrikerId, setInn2NonStrikerId] = useState('');
  const [inn2BowlerId, setInn2BowlerId] = useState('');
  const [soStrikerId, setSoStrikerId] = useState('');
  const [soNonStrikerId, setSoNonStrikerId] = useState('');
  const [soBowlerId, setSoBowlerId] = useState('');
  const [tieBreakWinnerId, setTieBreakWinnerId] = useState('');
  const [tieBreakReason, setTieBreakReason] = useState('boundary count');
  const [potmId, setPotmId] = useState('');
  const [transitioning, setTransitioning] = useState(false);

  // Remote P4 LED / Normal TV Screen layout state
  const [ledLayout, setLedLayout] = useState<OverlayLayout>('tv');
  const [screenType, setScreenType] = useState<LedScreenType>('p4');
  const [ledScale, setLedScale] = useState<LedDisplayScale>('normal');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [soundVolume, setSoundVolume] = useState<number>(40);
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(true);
  const [sfxVolume, setSfxVolume] = useState<number>(85);
  const soundPersistTimerRef = useRef<number | null>(null);
  const [copiedLedUrl, setCopiedLedUrl] = useState(false);
  const [finalizedMode, setFinalizedMode] = useState(false);
  const [activeAd, setActiveAd] = useState<ActiveAdTakeover | null>(null);
  const [showPushAdModal, setShowPushAdModal] = useState(false);
  const [cancellingAd, setCancellingAd] = useState(false);
  const [statusCast, setStatusCast] = useState(false);
  const [statsCastTab, setStatsCastTab] = useState<StatsCastTab | null>(null);
  const [finalistsReveal, setFinalistsReveal] = useState<FinalistsRevealState | null>(null);
  const [championCelebration, setChampionCelebration] =
    useState<ChampionCelebrationState | null>(null);
  const [matchIntroBanner, setMatchIntroBanner] = useState<MatchIntroBannerState | null>(null);
  const [awardsCast, setAwardsCast] = useState<AwardsCastState | null>(null);
  const [homeBannerCast, setHomeBannerCast] = useState(false);
  const [castingHomeBusy, setCastingHomeBusy] = useState(false);
  const [countdownCast, setCountdownCast] = useState<CountdownCastState | null>(null);
  const [countdownBusy, setCountdownBusy] = useState(false);
  const [youtubeCast, setYoutubeCast] = useState<YouTubeCastState | null>(null);
  const [customSounds, setCustomSounds] = useState<CustomSoundItem[]>([]);
  const [showYouTubeModal, setShowYouTubeModal] = useState(false);
  const [showSoundboardModal, setShowSoundboardModal] = useState(false);
  const [castingStatusBusy, setCastingStatusBusy] = useState(false);
  const [cancellingStatsCast, setCancellingStatsCast] = useState(false);
  const [goingLiveBusy, setGoingLiveBusy] = useState(false);
  const [dismissingOverlay, setDismissingOverlay] = useState<'finalists' | 'champion' | null>(null);
  const [dismissingAwards, setDismissingAwards] = useState(false);
  const [autoMotmCandidate, setAutoMotmCandidate] = useState<AutoMotmCandidate | null>(null);
  const [castingMotmBusy, setCastingMotmBusy] = useState(false);
  const manualPotmEditedRef = useRef<boolean>(false);
  const autoCastSyncedForMatchRef = useRef<string | null>(null);
  const homeBannerCastRef = useRef<boolean>(false);
  const awardsCastRef = useRef<AwardsCastState | null>(null);

  useEffect(() => {
    homeBannerCastRef.current = homeBannerCast;
  }, [homeBannerCast]);

  useEffect(() => {
    awardsCastRef.current = awardsCast;
  }, [awardsCast]);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const data = await loadLiveMatchBundle(matchId);
      setBundle(data);
      clearLegacyOfflineQueue(data.activeInnings?.id);
      setDeliveries(data.deliveries);
      setLedLayout(data.match.active_overlay_layout || 'tv');
      const savedLed = parseTournamentLedConfig(data.tournament.rules_json);
      setScreenType(savedLed.screenType);
      setLedScale(savedLed.scale);
      setSoundEnabled(savedLed.soundEnabled);
      setSoundVolume(savedLed.soundVolume);
      setSfxEnabled(savedLed.sfxEnabled);
      setSfxVolume(savedLed.sfxVolume);
      setActiveAd(sanitizeHydratedAd(savedLed.activeAd));
      setStatusCast(savedLed.statusCast);
      setStatsCastTab(savedLed.statsCastTab);
      setFinalistsReveal(savedLed.finalistsReveal);
      setChampionCelebration(savedLed.championCelebration);
      setMatchIntroBanner(savedLed.matchIntroBanner);
      setAwardsCast(savedLed.awardsCast);
      setHomeBannerCast(savedLed.homeBannerCast);
      setCountdownCast(
        isCountdownCastActive(savedLed.countdownCast) ? savedLed.countdownCast : null
      );
      setYoutubeCast(savedLed.youtubeCast);
      setCustomSounds(savedLed.customSounds);

      if (data.match.player_of_match_id && !manualPotmEditedRef.current) {
        setPotmId(data.match.player_of_match_id);
      }

      if (data.activeInnings?.current_bowler_id) {
        setSelectedBowlerId(data.activeInnings.current_bowler_id);
      }
      setSyncState('online');
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to load match.'));
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeTournamentIdForAd = bundle?.tournament.id ?? null;
  useEffect(() => {
    if (!activeTournamentIdForAd) return;
    const unsub = subscribeLedConfig(activeTournamentIdForAd, (cfg) => {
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
      if ('countdownCast' in cfg) {
        const parsedCd = parseCountdownCast(cfg.countdownCast);
        setCountdownCast(isCountdownCastActive(parsedCd) ? parsedCd : null);
      }
      if ('youtubeCast' in cfg) {
        setYoutubeCast(parseYouTubeCast(cfg.youtubeCast));
      }
      if (Array.isArray(cfg.customSounds)) {
        setCustomSounds(cfg.customSounds);
      }
    });
    return () => unsub();
  }, [activeTournamentIdForAd]);

  useEffect(() => {
    if (!countdownCast) return;
    const endAt =
      new Date(countdownCast.startedAt).getTime() + countdownCast.durationSec * 1000 + 2400;
    const msLeft = Math.max(250, endAt - Date.now());
    const t = window.setTimeout(() => setCountdownCast(null), msLeft);
    return () => window.clearTimeout(t);
  }, [countdownCast]);

  const syncActiveLiveCast = useCallback(
    (forceLiveLayout = false) => {
      if (!bundle) return;
      const targetLayout: OverlayLayout =
        forceLiveLayout || ledLayout === 'result' ? 'tv' : ledLayout;
      if (targetLayout !== ledLayout) {
        setLedLayout(targetLayout);
        void updateMatchLedLayout(bundle.match.id, targetLayout).catch(() => {});
      }
      setActiveAd(null);
      setMatchIntroBanner(null);
      setHomeBannerCast(false);
      setAwardsCast(null);
      setStatusCast(false);
      setStatsCastTab(null);
      setYoutubeCast(null);
      autoCastSyncedForMatchRef.current = bundle.match.id;
      void pinMatchToTournamentCast({
        tournamentId: bundle.tournament.id,
        matchId: bundle.match.id,
        rulesJson: bundle.tournament.rules_json,
        config: {
          screenType,
          scale: ledScale,
          soundEnabled,
          soundVolume,
          sfxEnabled,
          sfxVolume,
          layout: targetLayout,
          matchIntroBanner: null,
        },
      }).catch(() => {});
    },
    [bundle, ledLayout, screenType, ledScale, soundEnabled, soundVolume, sfxEnabled, sfxVolume]
  );

  const isIntroBannerShowing = Boolean(
    bundle && matchIntroBanner && matchIntroBanner.matchId === bundle.match.id
  );

  const handleGoLiveToScoreboard = useCallback(async () => {
    if (!bundle) return;
    setGoingLiveBusy(true);
    setError(null);
    setActiveAd(null);
    setMatchIntroBanner(null);
    setHomeBannerCast(false);
    setAwardsCast(null);
    setStatusCast(false);
    setStatsCastTab(null);
    setYoutubeCast(null);
    setLedLayout('tv');
    autoCastSyncedForMatchRef.current = bundle.match.id;
    try {
      const { nextRules } = await dismissMatchIntroBanner({
        tournamentId: bundle.tournament.id,
        matchId: bundle.match.id,
        rulesJson: bundle.tournament.rules_json,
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
        setBundle((prev) =>
          prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
        );
      }
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to switch display to live match scoreboard.'));
    } finally {
      setGoingLiveBusy(false);
    }
  }, [bundle, screenType, ledScale, soundEnabled, soundVolume, sfxEnabled, sfxVolume]);

  // Compute deterministic innings state from rules + deliveries
  const { rules, state } = useMemo(() => {
    if (!bundle || !bundle.activeInnings) {
      return { rules: null, state: null };
    }
    const baseInnNum =
      bundle.activeInnings.innings_number === 2
        ? 1
        : bundle.activeInnings.innings_number === 4
          ? 3
          : null;
    const baseInn = baseInnNum
      ? bundle.inningsList.find((i) => i.innings_number === baseInnNum)
      : undefined;
    const normalizedActiveInnings =
      baseInn && bundle.activeInnings.target_runs !== baseInn.total_runs + 1
        ? { ...bundle.activeInnings, target_runs: baseInn.total_runs + 1 }
        : bundle.activeInnings;

    const r = buildInningsRules(
      bundle.tournament,
      bundle.match,
      normalizedActiveInnings,
      deliveries
    );
    try {
      const s = replayInnings(r, deliveries, {
        declared:
          bundle.activeInnings.is_completed &&
          bundle.activeInnings.completion_reason === 'declared',
      });
      return { rules: r, state: s };
    } catch (err) {
      return { rules: r, state: null, replayError: err };
    }
  }, [bundle, deliveries]);

  // Keep selected bowler aligned with computed state and auto-prompt at end of over
  // Wait until awaitingNewBatsman resolves so NextBatsmanModal comes before BowlerSelectModal
  useEffect(() => {
    if (!state) return;
    if (state.awaitingNewBatsman) {
      return;
    }
    if (state.awaitingNewBowler) {
      setShowBowlerModal('required');
    } else if (state.currentBowlerId && !selectedBowlerId) {
      setSelectedBowlerId(state.currentBowlerId);
    }
  }, [state?.awaitingNewBatsman, state?.awaitingNewBowler, state?.legalBalls]);

  // Pre-fill next-innings openers when Innings 1, 2 (tied -> Super Over), or 3 (Super Over 1st) completes
  useEffect(() => {
    if (!bundle || !state || !bundle.activeInnings) return;
    const innNum = bundle.activeInnings.innings_number;
    if (!state.isCompleted || (innNum !== 1 && innNum !== 2 && innNum !== 3)) return;

    // For inn 1 -> inn 2: batting = inn1.bowling_team_id
    // For inn 2 (tie -> SO1): batting = inn2.batting_team_id (chasing team bats 1st in SO)
    // For inn 3 (SO1 -> SO2): batting = inn3.bowling_team_id
    const nextBattingTeamId =
      innNum === 2 ? bundle.activeInnings.batting_team_id : bundle.activeInnings.bowling_team_id;
    const nextBattingIsA = nextBattingTeamId === bundle.teamA.id;

    const nextBatXIIds = nextBattingIsA
      ? bundle.match.team_a_playing_xi
      : bundle.match.team_b_playing_xi;
    const nextBowlXIIds = nextBattingIsA
      ? bundle.match.team_b_playing_xi
      : bundle.match.team_a_playing_xi;

    const nextBatters = (nextBattingIsA ? bundle.teamAPlayers : bundle.teamBPlayers).filter(
      (p) => nextBatXIIds.length === 0 || nextBatXIIds.includes(p.id)
    );
    const nextBowlers = (nextBattingIsA ? bundle.teamBPlayers : bundle.teamAPlayers).filter(
      (p) => nextBowlXIIds.length === 0 || nextBowlXIIds.includes(p.id)
    );

    if (innNum === 1) {
      if (nextBatters.length >= 2) {
        if (!inn2StrikerId) setInn2StrikerId(nextBatters[0].id);
        if (!inn2NonStrikerId) setInn2NonStrikerId(nextBatters[1].id);
      }
      if (nextBowlers.length >= 1 && !inn2BowlerId) {
        setInn2BowlerId(nextBowlers[0].id);
      }
    } else {
      if (nextBatters.length >= 2) {
        setSoStrikerId(nextBatters[0].id);
        setSoNonStrikerId(nextBatters[1].id);
      }
      if (nextBowlers.length >= 1) {
        setSoBowlerId(nextBowlers[0].id);
      }
    }
  }, [bundle, state?.isCompleted]);

  // Auto-select Man of the Match across all innings as soon as the match finishes
  useEffect(() => {
    if (!bundle || !state || !bundle.activeInnings) return;
    if (!state.isCompleted) return;
    const innNum = bundle.activeInnings.innings_number;
    const inn1 = bundle.inningsList.find((i) => i.innings_number === 1);
    const isEndOfMatch =
      (innNum === 2 && inn1 && state.totalRuns !== inn1.total_runs) ||
      innNum === 4;
    if (!isEndOfMatch) return;

    const inn1WinnerCheck =
      inn1
        ? computeMatchResult({
            team1Id: inn1.batting_team_id,
            team1Name: inn1.batting_team_id === bundle.teamA.id ? bundle.teamA.name : bundle.teamB.name,
            team1Runs: inn1.total_runs,
            team2Id: bundle.activeInnings.batting_team_id,
            team2Name:
              bundle.activeInnings.batting_team_id === bundle.teamA.id
                ? bundle.teamA.name
                : bundle.teamB.name,
            team2Runs: state.totalRuns,
            team2Wickets: state.wickets,
            playersPerSide: bundle.match.players_per_side,
          })
        : null;
    const resolvedWinnerId =
      innNum === 2
        ? inn1WinnerCheck?.winnerTeamId ?? null
        : tieBreakWinnerId || bundle.match.winner_team_id || null;

    let cancelled = false;
    void loadMatchMotmPerformances(bundle.match.id, bundle.playersById)
      .then((performances) => {
        if (cancelled) return;
        const { recommended } = computeAutoMotm({
          performances,
          winnerTeamId: resolvedWinnerId,
        });
        setAutoMotmCandidate(recommended);
        if (recommended && !manualPotmEditedRef.current && !bundle.match.player_of_match_id) {
          setPotmId((prev) => prev || recommended.playerId);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    bundle,
    state?.isCompleted,
    state?.totalRuns,
    state?.wickets,
    tieBreakWinnerId,
  ]);

  // Realtime sync across multiple scoring/viewing devices
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    const channel = client
      .channel(`live-scorer-${matchId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_deliveries', filter: `match_id=eq.${matchId}` },
        () => {
          if (syncState !== 'saving') {
            void loadData();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_innings', filter: `match_id=eq.${matchId}` },
        () => {
          if (syncState !== 'saving') {
            void loadData();
          }
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [matchId, syncState, loadData]);

  const submitDelivery = async (partial: {
    runsOffBat: number;
    extraType: ExtraType;
    extraRuns: number;
    overthrowRuns?: number;
    noBallExtraSubType?: 'none' | 'bye' | 'leg_bye';
    isWicket?: boolean;
    wicketType?: WicketType | null;
    dismissedPlayerId?: string | null;
    fielderId?: string | null;
    newBatsmanId?: string | null;
    pendingNewBatsman?: boolean;
    battersCrossed?: boolean;
  }) => {
    if (!bundle || !bundle.activeInnings || !rules || !state) return;
    if (state.isCompleted || state.awaitingNewBatsman || syncState === 'saving') return;

    const validBowlerIds = new Set(bowlingXIPlayers.map((p) => p.id));
    const candidateBowler =
      selectedBowlerId && validBowlerIds.has(selectedBowlerId)
        ? selectedBowlerId
        : state.currentBowlerId && validBowlerIds.has(state.currentBowlerId)
          ? state.currentBowlerId
          : '';
    const bowlerToUse = state.awaitingNewBowler
      ? candidateBowler
      : candidateBowler || bowlingXIPlayers[0]?.id || '';

    if (
      state.awaitingNewBowler &&
      (!bowlerToUse || bowlerToUse === state.lastCompletedOverBowlerId)
    ) {
      setShowBowlerModal('required');
      return;
    }

    const nextSeq =
      deliveries.filter((d) => !d.isUndone).reduce((max, d) => Math.max(max, d.sequenceNo), 0) + 1;

    const appliedOverthrow = partial.overthrowRuns ?? overthrowPending;
    const newDelivery: DeliveryInput = {
      clientDeliveryId: generateClientUuid(),
      sequenceNo: nextSeq,
      bowlerId: bowlerToUse,
      runsOffBat: partial.runsOffBat,
      extraType: partial.extraType,
      extraRuns: partial.extraRuns,
      overthrowRuns: appliedOverthrow,
      noBallExtraSubType: partial.noBallExtraSubType,
      isWicket: partial.isWicket,
      wicketType: partial.wicketType ?? null,
      dismissedPlayerId: partial.dismissedPlayerId ?? null,
      fielderId: partial.fielderId ?? null,
      newBatsmanId: partial.newBatsmanId ?? null,
      pendingNewBatsman: partial.pendingNewBatsman,
      battersCrossed: partial.battersCrossed,
    };

    // Validate before writing online
    try {
      replayInnings(rules, [...deliveries, newDelivery]);
    } catch (err) {
      setError(formatErrorMessage(err, 'Invalid delivery.'));
      return;
    }

    setError(null);
    setOverthrowPending(0);
    const prior = deliveries;
    setDeliveries([...deliveries, newDelivery]);
    setSyncState('saving');

    try {
      const res = await recordDeliveryInDb({
        tournament: bundle.tournament,
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        priorDeliveries: prior,
        newDelivery,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      setBundle((prev) => {
        if (!prev || !prev.activeInnings) return prev;
        const updatedInn = {
          ...prev.activeInnings,
          total_runs: res.state.totalRuns,
          wickets: res.state.wickets,
          legal_balls: res.state.legalBalls,
          striker_id: res.state.strikerId,
          non_striker_id: res.state.nonStrikerId,
          current_bowler_id: res.state.currentBowlerId,
          is_completed: res.state.isCompleted,
          completion_reason: res.state.completionReason,
        };
        return {
          ...prev,
          activeInnings: updatedInn,
          inningsList: prev.inningsList.map((i) => (i.id === updatedInn.id ? updatedInn : i)),
        };
      });
      setSyncState('online');
      if (
        autoCastSyncedForMatchRef.current !== bundle.match.id &&
        !homeBannerCastRef.current &&
        !awardsCastRef.current
      ) {
        syncActiveLiveCast(false);
      }

      // Fire instant LED broadcast FX for 4, 6, Wicket, Wide, and No-Ball
      const lastComputed = res.state.deliveries.find(
        (d) => d.clientDeliveryId === newDelivery.clientDeliveryId
      );
      if (lastComputed) {
        const fxClient = getSupabaseClient();
        const fxKinds: string[] = [];
        if (lastComputed.isWicket && lastComputed.wicketType !== 'retired_hurt') {
          fxKinds.push('wicket');
        } else if (lastComputed.isBoundarySix) {
          fxKinds.push('six');
        } else if (lastComputed.isBoundaryFour) {
          fxKinds.push('four');
        }
        if (lastComputed.extraType === 'wide') fxKinds.push('wide');
        if (lastComputed.extraType === 'no_ball') fxKinds.push('no_ball');

        if (fxClient && fxKinds.length > 0) {
          const strikerName = bundle.playersById[lastComputed.strikerId]?.full_name ?? 'Batter';
          const bowlerName = bundle.playersById[lastComputed.bowlerId]?.full_name ?? 'Bowler';
          const dismissedName = lastComputed.dismissedPlayerId
            ? bundle.playersById[lastComputed.dismissedPlayerId]?.full_name ?? strikerName
            : strikerName;
          const fxChannel = fxClient.channel(`led-fx-${matchId}`);
          fxChannel.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              void fxChannel
                .send({
                  type: 'broadcast',
                  event: 'delivery_fx',
                  payload: {
                    clientDeliveryId: lastComputed.clientDeliveryId,
                    fxKinds,
                    totalRuns: lastComputed.totalRuns,
                    strikerName,
                    bowlerName,
                    dismissedName,
                    wicketType: lastComputed.wicketType,
                  },
                })
                .finally(() => {
                  window.setTimeout(() => void fxClient.removeChannel(fxChannel), 250);
                });
            }
          });
        }
      }
    } catch (err) {
      setDeliveries(prior);
      setOverthrowPending(appliedOverthrow);
      setSyncState('online');
      setError(formatErrorMessage(err, 'Failed to save delivery online. Check connection and retry.'));
    }
  };

  const handleAssignNextBatsman = async (newBatsmanId: string) => {
    if (!bundle || !bundle.activeInnings || !rules || syncState === 'saving') return;
    setSyncState('saving');
    setError(null);
    try {
      const res = await assignNewBatsmanInDb({
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        deliveries,
        newBatsmanId,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      setBundle((prev) => {
        if (!prev || !prev.activeInnings) return prev;
        const updatedInn = {
          ...prev.activeInnings,
          total_runs: res.state.totalRuns,
          wickets: res.state.wickets,
          legal_balls: res.state.legalBalls,
          striker_id: res.state.strikerId,
          non_striker_id: res.state.nonStrikerId,
          current_bowler_id: res.state.currentBowlerId,
          is_completed: res.state.isCompleted,
          completion_reason: res.state.completionReason,
        };
        return {
          ...prev,
          activeInnings: updatedInn,
          inningsList: prev.inningsList.map((i) => (i.id === updatedInn.id ? updatedInn : i)),
        };
      });
      setSyncState('online');
    } catch (err) {
      setSyncState('online');
      setError(formatErrorMessage(err, 'Failed to set incoming batsman online.'));
    }
  };

  const handleUndo = async () => {
    if (!bundle || !bundle.activeInnings || !rules || syncState === 'saving') return;

    setSyncState('saving');
    setError(null);
    try {
      const res = await undoLastDeliveryInDb({
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        deliveries,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      setBundle((prev) => {
        if (!prev || !prev.activeInnings) return prev;
        const updatedInn = {
          ...prev.activeInnings,
          total_runs: res.state.totalRuns,
          wickets: res.state.wickets,
          legal_balls: res.state.legalBalls,
          striker_id: res.state.strikerId,
          non_striker_id: res.state.nonStrikerId,
          current_bowler_id: res.state.currentBowlerId,
          is_completed: res.state.isCompleted,
          completion_reason: res.state.completionReason,
        };
        return {
          ...prev,
          activeInnings: updatedInn,
          inningsList: prev.inningsList.map((i) => (i.id === updatedInn.id ? updatedInn : i)),
        };
      });
      if (res.state.currentBowlerId) {
        setSelectedBowlerId(res.state.currentBowlerId);
      }
      setSyncState('online');
      if (
        autoCastSyncedForMatchRef.current !== bundle.match.id &&
        !homeBannerCastRef.current &&
        !awardsCastRef.current
      ) {
        syncActiveLiveCast(false);
      }
    } catch (err) {
      setSyncState('online');
      setError(formatErrorMessage(err, 'Failed to undo last ball online.'));
    }
  };

  const handleEditBall = async (
    sequenceNo: number,
    patch: {
      runsOffBat: number;
      extraType: ExtraType;
      extraRuns: number;
      overthrowRuns: number;
    }
  ) => {
    if (!bundle || !bundle.activeInnings || !rules || syncState === 'saving') return;
    setSyncState('saving');
    setError(null);
    try {
      const res = await editDeliveryInDb({
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        deliveries,
        sequenceNo,
        patch,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      setBundle((prev) => {
        if (!prev || !prev.activeInnings) return prev;
        const updatedInn = {
          ...prev.activeInnings,
          total_runs: res.state.totalRuns,
          wickets: res.state.wickets,
          legal_balls: res.state.legalBalls,
          striker_id: res.state.strikerId,
          non_striker_id: res.state.nonStrikerId,
          current_bowler_id: res.state.currentBowlerId,
          is_completed: res.state.isCompleted,
          completion_reason: res.state.completionReason,
        };
        return {
          ...prev,
          activeInnings: updatedInn,
          inningsList: prev.inningsList.map((i) => (i.id === updatedInn.id ? updatedInn : i)),
        };
      });
      setSyncState('online');
      if (
        autoCastSyncedForMatchRef.current !== bundle.match.id &&
        !homeBannerCastRef.current &&
        !awardsCastRef.current
      ) {
        syncActiveLiveCast(false);
      }
    } catch (err) {
      setSyncState('online');
      setError(formatErrorMessage(err, 'Failed to edit delivery online.'));
    }
  };

  const handleEndInningsManual = async () => {
    if (!bundle || !bundle.activeInnings || !state) return;
    setTransitioning(true);
    try {
      await endInningsManually({
        match: bundle.match,
        innings: bundle.activeInnings,
        state,
      });
      await loadData();
    } catch (err) {
      setError(formatErrorMessage(err, 'Unable to end innings.'));
    } finally {
      setTransitioning(false);
    }
  };

  const handleStartSecondInnings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !bundle.activeInnings) return;
    setTransitioning(true);
    setError(null);
    try {
      await startSecondInnings({
        match: bundle.match,
        firstInnings: {
          ...bundle.activeInnings,
          total_runs: state?.totalRuns ?? bundle.activeInnings.total_runs,
          wickets: state?.wickets ?? bundle.activeInnings.wickets,
          legal_balls: state?.legalBalls ?? bundle.activeInnings.legal_balls,
        },
        openingStrikerId: inn2StrikerId,
        openingNonStrikerId: inn2NonStrikerId,
        openingBowlerId: inn2BowlerId,
      });
      setSelectedBowlerId(inn2BowlerId);
      syncActiveLiveCast(true);
      await loadData();
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to start 2nd innings.'));
    } finally {
      setTransitioning(false);
    }
  };

  const handleStartSuperOver1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !bundle.activeInnings) return;
    const inn1 = bundle.inningsList.find((i) => i.innings_number === 1);
    if (!inn1) return;
    setTransitioning(true);
    setError(null);
    try {
      await startSuperOverInnings1({
        match: bundle.match,
        firstInnings: inn1,
        secondInnings: bundle.activeInnings,
        openingStrikerId: soStrikerId,
        openingNonStrikerId: soNonStrikerId,
        openingBowlerId: soBowlerId,
      });
      setSelectedBowlerId(soBowlerId);
      syncActiveLiveCast(true);
      await loadData();
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to start Super Over.'));
    } finally {
      setTransitioning(false);
    }
  };

  const handleStartSuperOver2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !bundle.activeInnings) return;
    setTransitioning(true);
    setError(null);
    try {
      await startSuperOverInnings2({
        match: bundle.match,
        superOverInnings1: {
          ...bundle.activeInnings,
          total_runs: state?.totalRuns ?? bundle.activeInnings.total_runs,
          wickets: state?.wickets ?? bundle.activeInnings.wickets,
          legal_balls: state?.legalBalls ?? bundle.activeInnings.legal_balls,
        },
        openingStrikerId: soStrikerId,
        openingNonStrikerId: soNonStrikerId,
        openingBowlerId: soBowlerId,
      });
      setSelectedBowlerId(soBowlerId);
      syncActiveLiveCast(true);
      await loadData();
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to start Super Over chase.'));
    } finally {
      setTransitioning(false);
    }
  };

  const handleFinalizeMatch = async () => {
    if (!bundle || !state) return;
    setTransitioning(true);
    setError(null);
    try {
      const updatedInningsList = bundle.inningsList.map((i) =>
        i.id === bundle.activeInnings?.id
          ? {
              ...i,
              total_runs: state.totalRuns,
              wickets: state.wickets,
              legal_balls: state.legalBalls,
              is_completed: true,
            }
          : i
      );
      const selectedMotmId = potmId || autoMotmCandidate?.playerId || null;
      await finalizeMatchAndStandings({
        tournament: bundle.tournament,
        match: bundle.match,
        teamA: bundle.teamA,
        teamB: bundle.teamB,
        inningsList: updatedInningsList,
        playerOfMatchId: selectedMotmId,
        tieBreakerWinnerId: tieBreakWinnerId || null,
        tieBreakerReason: tieBreakReason,
      });
      setMatchIntroBanner(null);
      setHomeBannerCast(false);
      setAwardsCast(null);
      setStatusCast(false);
      setStatsCastTab(null);
      setYoutubeCast(null);
      void pinMatchToTournamentCast({
        tournamentId: bundle.tournament.id,
        matchId: bundle.match.id,
        rulesJson: bundle.tournament.rules_json,
        config: {
          screenType,
          scale: ledScale,
          soundEnabled,
          soundVolume,
          sfxEnabled,
          sfxVolume,
          layout: 'result',
          matchIntroBanner: null,
        },
      }).catch(() => {});
      setLedLayout('result');
      setFinalizedMode(true);
      await loadData();
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to finalize match.'));
    } finally {
      setTransitioning(false);
    }
  };

  if (loading || !bundle || !bundle.activeInnings || !state) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Matches
        </button>
        <div className="flex items-center justify-center rounded-xl border border-slate-800 bg-[#0d1422] p-8 text-center text-sm text-slate-300">
          {error ? error : <BatBallLoader size="md" label="Loading live scoring console" />}
        </div>
      </div>
    );
  }

  const { match, tournament, teamA, teamB, activeInnings, playersById } = bundle;
  const battingTeam = activeInnings.batting_team_id === teamA.id ? teamA : teamB;
  const bowlingTeam = activeInnings.bowling_team_id === teamA.id ? teamA : teamB;

  const battingXIIds =
    battingTeam.id === teamA.id ? match.team_a_playing_xi : match.team_b_playing_xi;
  const bowlingXIIds =
    bowlingTeam.id === teamA.id ? match.team_a_playing_xi : match.team_b_playing_xi;

  const battingXIPlayers = (
    battingTeam.id === teamA.id ? bundle.teamAPlayers : bundle.teamBPlayers
  ).filter((p) => battingXIIds.length === 0 || battingXIIds.includes(p.id));

  const bowlingXIPlayers = (
    bowlingTeam.id === teamA.id ? bundle.teamAPlayers : bundle.teamBPlayers
  ).filter((p) => bowlingXIIds.length === 0 || bowlingXIIds.includes(p.id));

  const striker = state.strikerId ? state.batters[state.strikerId] : null;
  const nonStriker = state.nonStrikerId ? state.batters[state.nonStrikerId] : null;
  const activeBowlerId = selectedBowlerId || state.currentBowlerId || '';
  const activeBowler = activeBowlerId ? state.bowlers[activeBowlerId] : null;

  const inn1Summary = bundle.inningsList.find((i) => i.innings_number === 1);
  const inn3Summary = bundle.inningsList.find((i) => i.innings_number === 3);
  const isKnockout = isKnockoutTournament(tournament);
  const isSuperOverInnings = activeInnings.innings_number >= 3;
  const displayMaxOvers = isSuperOverInnings ? 1 : match.overs_per_innings;

  const chaseSummary =
    activeInnings.innings_number === 2 && inn1Summary
      ? computeMatchResult({
          team1Id: inn1Summary.batting_team_id,
          team1Name: inn1Summary.batting_team_id === teamA.id ? teamA.name : teamB.name,
          team1Runs: inn1Summary.total_runs,
          team2Id: activeInnings.batting_team_id,
          team2Name: battingTeam.name,
          team2Runs: state.totalRuns,
          team2Wickets: state.wickets,
          playersPerSide: match.players_per_side,
        })
      : activeInnings.innings_number === 4 && inn3Summary
        ? computeSuperOverResult({
            team1Id: inn3Summary.batting_team_id,
            team1Name: inn3Summary.batting_team_id === teamA.id ? teamA.name : teamB.name,
            team1Runs: inn3Summary.total_runs,
            team2Id: activeInnings.batting_team_id,
            team2Name: battingTeam.name,
            team2Runs: state.totalRuns,
            tieBreakerWinnerId: tieBreakWinnerId || null,
            tieBreakerReason: tieBreakReason,
          })
        : null;

  const isTiedInnings2 =
    activeInnings.innings_number === 2 && state.isCompleted && chaseSummary?.resultType === 'tie';
  const isTiedSuperOver =
    activeInnings.innings_number === 4 &&
    state.isCompleted &&
    inn3Summary !== undefined &&
    state.totalRuns === inn3Summary.total_runs;

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-6">
      {/* Top Bar + Real Sync Indicator */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Matches
        </button>

        <div className="flex items-center gap-2">
          {syncState === 'online' ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400">
              <CheckCircle2 className="h-4 w-4" />
              Online
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Saving...
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Backend LED Screen Remote Controller (P4 LED / Normal TV, Size, & View Mode) */}
      <section className="space-y-2 rounded-xl border border-slate-800 bg-[#0d1422] px-3.5 py-2.5">
        {isIntroBannerShowing && matchIntroBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/45 bg-emerald-500/10 px-3 py-2">
            <div className="min-w-0 text-xs">
              <span className="font-extrabold uppercase tracking-wider text-emerald-300">
                Pre-Match Intro / Playing Lineup On Screen:
              </span>{' '}
              <span className="font-semibold text-white">
                {matchIntroBanner.tossWinnerName} won toss &amp; opted to{' '}
                {matchIntroBanner.tossDecision === 'bat' ? 'Bat' : 'Bowl'}
              </span>
            </div>
            <button
              type="button"
              disabled={goingLiveBusy}
              onClick={() => void handleGoLiveToScoreboard()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-400 px-3.5 text-xs font-black uppercase tracking-wider text-slate-950 shadow-[0_0_20px_rgba(52,211,153,0.45)] transition hover:bg-emerald-300 disabled:opacity-60 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {goingLiveBusy ? 'Switching...' : "Go Live · Let's Play"}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Monitor className="h-3.5 w-3.5 text-amber-400" />
              LED Screen:
            </span>
            <button
              type="button"
              disabled={goingLiveBusy}
              onClick={() => void handleGoLiveToScoreboard()}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                isIntroBannerShowing
                  ? 'bg-emerald-400 text-slate-950 shadow-[0_0_18px_rgba(52,211,153,0.4)] hover:bg-emerald-300'
                  : 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {goingLiveBusy ? 'Starting...' : "Go Live · Let's Play"}
            </button>
            {(
              [
                { id: 'tv', label: 'Live' },
                { id: 'full', label: 'Scorecard' },
                { id: 'compact', label: 'Qualified' },
                { id: 'result', label: 'Result' },
              ] as { id: OverlayLayout; label: string }[]
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  setActiveAd(null);
                  setLedLayout(mode.id);
                  setMatchIntroBanner(null);
                  setHomeBannerCast(false);
                  setAwardsCast(null);
                  setStatusCast(false);
                  setStatsCastTab(null);
                  setYoutubeCast(null);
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
                      layout: mode.id,
                      matchIntroBanner: null,
                    },
                  }).catch(() => {});
                  void updateMatchLedLayout(match.id, mode.id).catch((err) => {
                    setError(formatErrorMessage(err, 'Failed to switch LED screen mode.'));
                  });
                }}
                className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition ${
                  ledLayout === mode.id && !isIntroBannerShowing && !homeBannerCast
                    ? 'bg-amber-400 text-slate-950'
                    : 'border border-slate-700 bg-slate-950 text-slate-300 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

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
                  const nextCfg = {
                    screenType: opt.id,
                    scale: ledScale,
                    soundEnabled,
                    soundVolume,
                    sfxEnabled,
                    sfxVolume,
                  };
                  void broadcastLedConfig(match.id, nextCfg);
                  void broadcastLedConfig(tournament.id, nextCfg);
                  void persistTournamentLedConfig(tournament.id, tournament.rules_json, nextCfg).catch(
                    () => {}
                  );
                }}
                className={`min-h-[30px] rounded-md px-2 text-[11px] font-bold transition ${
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
                  const nextCfg = {
                    screenType,
                    scale: opt.id,
                    soundEnabled,
                    soundVolume,
                    sfxEnabled,
                    sfxVolume,
                  };
                  void broadcastLedConfig(match.id, nextCfg);
                  void broadcastLedConfig(tournament.id, nextCfg);
                  void persistTournamentLedConfig(tournament.id, tournament.rules_json, nextCfg).catch(
                    () => {}
                  );
                }}
                className={`min-h-[30px] rounded-md px-2 text-[11px] font-bold transition ${
                  ledScale === opt.id
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Operator Crowd Background & Sound Effects Separate Controllers */}
          <div className="inline-flex min-h-[34px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5">
            <button
              type="button"
              onClick={() => {
                const nextSound = !soundEnabled;
                const nextVol = nextSound && soundVolume === 0 ? 40 : soundVolume;
                setSoundEnabled(nextSound);
                setSoundVolume(nextVol);
                const nextCfg = {
                  screenType,
                  scale: ledScale,
                  soundEnabled: nextSound,
                  soundVolume: nextVol,
                  sfxEnabled,
                  sfxVolume,
                };
                void broadcastLedConfig(match.id, nextCfg);
                void broadcastLedConfig(tournament.id, nextCfg);
                void persistTournamentLedConfig(tournament.id, tournament.rules_json, nextCfg).catch(
                  () => {}
                );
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
              <span className="hidden sm:inline">
                {soundEnabled && soundVolume > 0 ? 'Crowd' : 'Crowd Off'}
              </span>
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
                const nextCfg = {
                  screenType,
                  scale: ledScale,
                  soundEnabled: nextSound,
                  soundVolume: nextVol,
                  sfxEnabled,
                  sfxVolume,
                };
                void broadcastLedConfig(match.id, nextCfg);
                void broadcastLedConfig(tournament.id, nextCfg);
                if (soundPersistTimerRef.current) {
                  window.clearTimeout(soundPersistTimerRef.current);
                }
                soundPersistTimerRef.current = window.setTimeout(() => {
                  void persistTournamentLedConfig(tournament.id, tournament.rules_json, nextCfg).catch(
                    () => {}
                  );
                }, 350);
              }}
              className="h-1.5 w-16 cursor-pointer accent-amber-400 sm:w-20"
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
                const nextVol = nextSfx && sfxVolume === 0 ? 85 : sfxVolume;
                setSfxEnabled(nextSfx);
                setSfxVolume(nextVol);
                const nextCfg = {
                  screenType,
                  scale: ledScale,
                  soundEnabled,
                  soundVolume,
                  sfxEnabled: nextSfx,
                  sfxVolume: nextVol,
                };
                void broadcastLedConfig(match.id, nextCfg);
                void broadcastLedConfig(tournament.id, nextCfg);
                void persistTournamentLedConfig(tournament.id, tournament.rules_json, nextCfg).catch(
                  () => {}
                );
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
              <span className="hidden sm:inline">
                {sfxEnabled && sfxVolume > 0 ? 'SFX' : 'SFX Off'}
              </span>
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
                const nextCfg = {
                  screenType,
                  scale: ledScale,
                  soundEnabled,
                  soundVolume,
                  sfxEnabled: nextSfx,
                  sfxVolume: nextVol,
                };
                void broadcastLedConfig(match.id, nextCfg);
                void broadcastLedConfig(tournament.id, nextCfg);
                if (soundPersistTimerRef.current) {
                  window.clearTimeout(soundPersistTimerRef.current);
                }
                soundPersistTimerRef.current = window.setTimeout(() => {
                  void persistTournamentLedConfig(tournament.id, tournament.rules_json, nextCfg).catch(
                    () => {}
                  );
                }, 350);
              }}
              className="h-1.5 w-16 cursor-pointer accent-sky-400 sm:w-20"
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
              try {
                if (homeBannerCast) {
                  const { nextRules } = await cancelHomeBannerCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setHomeBannerCast(false);
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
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
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                }
              } catch (err) {
                setError(formatErrorMessage(err, 'Unable to toggle Tournament Home Screen banner.'));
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
              setError(null);
              try {
                if (countdownCast && isCountdownCastActive(countdownCast)) {
                  const { nextRules } = await cancelCountdownCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setCountdownCast(null);
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                } else {
                  const { countdownCast: nextCountdown, nextRules } = await triggerCountdownCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                    durationSec: 10,
                  });
                  setCountdownCast(nextCountdown);
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                }
              } catch (err) {
                setError(formatErrorMessage(err, 'Unable to trigger Match Starter Countdown.'));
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
            {countdownBusy ? 'Starting...' : countdownCast ? 'Stop Countdown' : '10→1 Countdown'}
          </button>

          <button
            type="button"
            onClick={() => {
              const url = buildTournamentCastUrl(tournament.id, screenType, ledScale);
              const markCopied = () => {
                setCopiedLedUrl(true);
                window.setTimeout(() => setCopiedLedUrl(false), 1800);
              };
              if (navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(url).then(markCopied).catch(() => {
                  const ta = document.createElement('textarea');
                  ta.value = url;
                  ta.style.position = 'fixed';
                  ta.style.opacity = '0';
                  document.body.appendChild(ta);
                  ta.select();
                  document.execCommand('copy');
                  document.body.removeChild(ta);
                  markCopied();
                });
              } else {
                const ta = document.createElement('textarea');
                ta.value = url;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
                markCopied();
              }
            }}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-semibold text-slate-200 hover:text-white"
          >
            {copiedLedUrl ? <Check className="h-3.5 w-3.5 text-amber-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedLedUrl ? 'Copied' : 'Copy Cast'}
          </button>
          <a
            href={buildTournamentCastUrl(tournament.id, screenType, ledScale)}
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
              }).catch(() => {});
            }}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
          >
            <Monitor className="h-3.5 w-3.5" />
            Universal Cast
          </a>
          <button
            type="button"
            disabled={castingStatusBusy}
            onClick={async () => {
              setCastingStatusBusy(true);
              try {
                if (statusCast) {
                  const { nextRules } = await cancelStatusCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setStatusCast(false);
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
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
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                }
              } catch (err) {
                setError(formatErrorMessage(err, 'Unable to toggle Status cast on LED screen.'));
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
            {castingStatusBusy ? 'Updating...' : statusCast ? 'Cancel Status' : 'Cast Status'}
          </button>
          {statsCastTab && (
            <button
              type="button"
              disabled={cancellingStatsCast}
              onClick={async () => {
                setCancellingStatsCast(true);
                try {
                  const { nextRules } = await cancelStatsCast({
                    tournamentId: tournament.id,
                    matchId: match.id,
                    rulesJson: tournament.rules_json,
                  });
                  setStatsCastTab(null);
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                } catch (err) {
                  setError(formatErrorMessage(err, 'Unable to stop Stats cast on LED screen.'));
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
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                } finally {
                  setDismissingOverlay(null);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60 whitespace-nowrap"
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
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                } finally {
                  setDismissingOverlay(null);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-60 whitespace-nowrap"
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
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                } finally {
                  setDismissingAwards(false);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60 whitespace-nowrap"
            >
              <Award className="h-3.5 w-3.5" />
              {dismissingAwards ? 'Hiding...' : 'Hide Awards'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowYouTubeModal(true)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold whitespace-nowrap transition ${
              youtubeCast
                ? 'bg-red-600 text-white shadow-[0_0_16px_rgba(220,38,38,0.45)] hover:bg-red-500'
                : 'border border-red-500/50 bg-red-500/15 text-red-200 hover:bg-red-500/25'
            }`}
          >
            <Youtube className="h-3.5 w-3.5" />
            {youtubeCast ? 'YouTube Live' : 'YouTube'}
          </button>
          <button
            type="button"
            onClick={() => setShowSoundboardModal(true)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 text-xs font-bold text-amber-200 hover:bg-amber-400/25 whitespace-nowrap"
          >
            <Music2 className="h-3.5 w-3.5" />
            Sounds
          </button>
          <button
            type="button"
            onClick={() => setShowPushAdModal(true)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3 text-xs font-bold text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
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
                  if (nextRules) {
                    setBundle((prev) =>
                      prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
                    );
                  }
                } finally {
                  setCancellingAd(false);
                }
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-500 px-3 text-xs font-extrabold text-white hover:bg-rose-400 disabled:opacity-60 whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              {cancellingAd ? 'Stopping...' : `Cancel Ad (${activeAd.title})`}
            </button>
          )}
          </div>
        </div>
      </section>

      <PushAdModal
        open={showPushAdModal}
        tournamentId={tournament.id}
        matchId={match.id}
        rulesJson={tournament.rules_json}
        activeAd={activeAd}
        onActiveAdChanged={(nextAd, nextRules) => {
          setActiveAd(nextAd);
          if (nextRules) {
            setBundle((prev) =>
              prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
            );
          }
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
          if (nextRules) {
            setBundle((prev) =>
              prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
            );
          }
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
          if (nextRules) {
            setBundle((prev) =>
              prev ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } } : null
            );
          }
        }}
        onClose={() => setShowSoundboardModal(false)}
      />

      {/* Broadcast Scoreboard Header */}
      <section className="rounded-xl border border-slate-800 bg-[#0d1422] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <TeamCrest
              name={battingTeam.name}
              shortCode={battingTeam.short_code}
              logoUrl={battingTeam.logo_url}
              primaryColor={battingTeam.primary_color}
              size="md"
            />
            <div>
              <p className="text-xs text-slate-400">
                Match {match.match_number} ·{' '}
                {activeInnings.innings_number === 1
                  ? '1st Innings'
                  : activeInnings.innings_number === 2
                    ? '2nd Innings'
                    : activeInnings.innings_number === 3
                      ? 'Super Over · 1st Inns'
                      : 'Super Over · Chase'}{' '}
                · vs {bowlingTeam.short_code}
              </p>
              <h1 className="font-display text-lg font-bold text-white">{battingTeam.name}</h1>
            </div>
          </div>

          <div className="text-right">
            <p className="font-mono-num text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              {state.totalRuns}
              <span className="text-amber-400">/{state.wickets}</span>
            </p>
            <p className="font-mono-num text-xs text-slate-300">
              Overs {state.oversDisplay} / {displayMaxOvers} · CRR{' '}
              {state.currentRunRate.toFixed(2)}
            </p>
          </div>
        </div>

        {state.targetRuns !== null && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
            <span className="font-semibold text-amber-300">
              Target <span className="font-mono-num">{state.targetRuns}</span> · Need{' '}
              <span className="font-mono-num">{state.runsRequired}</span> off{' '}
              <span className="font-mono-num">{state.ballsRemaining}</span> balls
            </span>
            {state.requiredRunRate !== null && (
              <span className="font-mono-num text-slate-300">
                RRR {state.requiredRunRate.toFixed(2)}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Active Batters & Bowler */}
      {!state.isCompleted && (
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#0d1422] p-4">
            {[striker, nonStriker].map((b, idx) =>
              b ? (
                <div
                  key={b.playerId}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${
                    idx === 0 ? 'bg-slate-900/90' : 'bg-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">
                      {playersById[b.playerId]?.full_name ?? 'Batter'}
                      {idx === 0 && <span className="ml-1 text-amber-400">*</span>}
                    </p>
                    <p className="font-mono-num text-[11px] text-slate-400">
                      4s: {b.fours} · 6s: {b.sixes} · SR {b.strikeRate.toFixed(1)}
                    </p>
                  </div>
                  <p className="font-mono-num text-base font-bold text-white">
                    {b.runs}
                    <span className="ml-1 text-xs font-normal text-slate-400">
                      ({b.ballsFaced})
                    </span>
                  </p>
                </div>
              ) : (
                <div
                  key={`pending-batter-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-amber-400/45 bg-amber-400/10 px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-amber-200">
                      Next Batter Entering...
                    </p>
                    <p className="text-[11px] text-amber-300/80">
                      Select incoming batsman to resume play
                    </p>
                  </div>
                  <span className="font-mono-num text-xs font-bold uppercase tracking-wider text-amber-300">
                    --
                  </span>
                </div>
              )
            )}
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0d1422] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-400">Current Bowler</p>
                <p className="truncate text-sm font-bold text-white">
                  {playersById[activeBowlerId]?.full_name ?? 'Select Bowler'}
                </p>
                <p className="mt-1 font-mono-num text-xs text-slate-300">
                  {activeBowler
                    ? `${activeBowler.oversDisplay}-${activeBowler.maidens}-${activeBowler.runsConceded}-${activeBowler.wickets} · Econ ${activeBowler.economy.toFixed(2)}`
                    : '0.0-0-0-0'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBowlerModal('optional')}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Change
              </button>
            </div>

            <div className="mt-3 border-t border-slate-800/80 pt-2.5">
              <p className="mb-1.5 text-[11px] text-slate-400">
                This Over ({state.currentOverDeliveries.length} balls)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {state.currentOverDeliveries.length === 0 ? (
                  <span className="text-xs text-slate-500">New over starting</span>
                ) : (
                  state.currentOverDeliveries.map((d) => (
                    <span
                      key={d.clientDeliveryId}
                      className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-md px-2 font-mono-num text-xs font-bold ${
                        d.isWicket
                          ? 'bg-red-500/25 text-red-200 border border-red-400/40'
                          : d.isBoundarySix
                            ? 'bg-amber-400 text-slate-950'
                            : d.isBoundaryFour
                              ? 'bg-sky-400/20 text-sky-200 border border-sky-400/40'
                              : 'bg-slate-900 text-slate-200 border border-slate-700'
                      }`}
                    >
                      {d.label}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Post-Match Remote (Always Shown After Match Finalized) OR Keypad / Transition */}
      {finalizedMode || match.status === 'completed' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/20 px-4 py-3">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                Match Completed &amp; Saved
              </p>
              <p className="mt-0.5 text-sm font-bold text-white">
                {match.result_summary || chaseSummary?.summaryText || 'Official Result Recorded'}
              </p>
            </div>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-400 px-4 text-xs font-bold text-slate-950 hover:bg-amber-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Matches
            </button>
          </div>

          <LedRemoteControl
            match={match}
            tournament={tournament}
            teamA={teamA}
            teamB={teamB}
            variant="inline"
            title="Post-Match LED Screen Remote"
            subtitle={match.result_summary || chaseSummary?.summaryText}
            onLayoutChanged={(nextLayout) => setLedLayout(nextLayout)}
            onTournamentRulesUpdated={(_tId, nextRules) => {
              setBundle((prev) =>
                prev
                  ? {
                      ...prev,
                      tournament: { ...prev.tournament, rules_json: nextRules },
                    }
                  : null
              );
            }}
          />
        </section>
      ) : state.isCompleted ? (
        activeInnings.innings_number === 1 ? (
          <section className="space-y-4 rounded-xl border border-amber-500/30 bg-[#0d1422] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  1st Innings Complete ({state.totalRuns}/{state.wickets})
                </h2>
                <p className="text-xs text-amber-300">
                  Target for {bowlingTeam.name}:{' '}
                  <strong className="font-mono-num">{state.totalRuns + 1}</strong> runs in{' '}
                  {match.overs_per_innings} overs
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last Ball
              </button>
            </div>

            <form onSubmit={handleStartSecondInnings} className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Striker
                </label>
                <select
                  required
                  value={inn2StrikerId}
                  onChange={(e) => setInn2StrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Non-Striker
                </label>
                <select
                  required
                  value={inn2NonStrikerId}
                  onChange={(e) => setInn2NonStrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers
                    .filter((p) => p.id !== inn2StrikerId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {battingTeam.short_code} Opening Bowler
                </label>
                <select
                  required
                  value={inn2BowlerId}
                  onChange={(e) => setInn2BowlerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {battingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={transitioning}
                className="min-h-[48px] rounded-xl bg-amber-400 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 sm:col-span-3"
              >
                {transitioning ? 'Starting 2nd Innings...' : 'Start 2nd Innings'}
              </button>
            </form>
          </section>
        ) : activeInnings.innings_number === 3 ? (
          <section className="space-y-4 rounded-xl border border-sky-400/40 bg-[#0d1422] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Super Over 1st Innings Complete ({state.totalRuns}/{state.wickets})
                </h2>
                <p className="text-xs text-sky-300">
                  Target for {bowlingTeam.name}:{' '}
                  <strong className="font-mono-num">{state.totalRuns + 1}</strong> runs in 1 Over
                  (2 wickets max)
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last Ball
              </button>
            </div>

            <form onSubmit={handleStartSuperOver2} className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Striker
                </label>
                <select
                  required
                  value={soStrikerId}
                  onChange={(e) => setSoStrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Non-Striker
                </label>
                <select
                  required
                  value={soNonStrikerId}
                  onChange={(e) => setSoNonStrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers
                    .filter((p) => p.id !== soStrikerId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {battingTeam.short_code} Super Over Bowler
                </label>
                <select
                  required
                  value={soBowlerId}
                  onChange={(e) => setSoBowlerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {battingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={transitioning}
                className="min-h-[48px] rounded-xl bg-amber-400 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 sm:col-span-3"
              >
                {transitioning ? 'Starting Super Over Chase...' : 'Start Super Over Chase'}
              </button>
            </form>
          </section>
        ) : isTiedInnings2 ? (
          <section className="space-y-4 rounded-xl border border-sky-400/50 bg-[#0d1422] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-amber-400">
                  Match Tied ({inn1Summary?.total_runs} vs {state.totalRuns}) — Super Over!
                </h2>
                <p className="text-xs text-slate-300">
                  {battingTeam.name} (chasing side) bats 1st in the 1-over Super Over (2 wickets max).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last Ball
              </button>
            </div>

            <form onSubmit={handleStartSuperOver1} className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {battingTeam.short_code} Striker
                </label>
                <select
                  required
                  value={soStrikerId}
                  onChange={(e) => setSoStrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {battingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {battingTeam.short_code} Non-Striker
                </label>
                <select
                  required
                  value={soNonStrikerId}
                  onChange={(e) => setSoNonStrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {battingXIPlayers
                    .filter((p) => p.id !== soStrikerId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Super Over Bowler
                </label>
                <select
                  required
                  value={soBowlerId}
                  onChange={(e) => setSoBowlerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={transitioning}
                className="min-h-[48px] rounded-xl bg-amber-400 text-sm font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50 sm:col-span-3"
              >
                {transitioning ? 'Starting Super Over...' : 'Start Super Over (1 Over)'}
              </button>
            </form>

            {!isKnockout && (
              <div className="border-t border-slate-800 pt-3">
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={() => void handleFinalizeMatch()}
                  className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Or End League Match as Tie (Share Points)
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-4 rounded-xl border border-amber-500/30 bg-[#0d1422] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  {chaseSummary?.summaryText ?? 'Match Completed'}
                </h2>
                <p className="text-xs text-slate-400">
                  {isKnockout
                    ? 'Confirm Player of the Match and advance the winner in the Knockout Bracket'
                    : 'Confirm Player of the Match and finalize tournament points table'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last Ball
              </button>
            </div>

            {isTiedSuperOver && (
              <div className="space-y-3 rounded-lg border border-amber-400/40 bg-amber-950/20 p-3.5">
                <p className="text-xs font-bold text-amber-300">
                  Super Over Also Tied! Select tie-breaker winner to advance:
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    required
                    value={tieBreakWinnerId}
                    onChange={(e) => setTieBreakWinnerId(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                  >
                    <option value="">Select Winning Team...</option>
                    <option value={teamA.id}>{teamA.name}</option>
                    <option value={teamB.id}>{teamB.name}</option>
                  </select>
                  <input
                    type="text"
                    value={tieBreakReason}
                    onChange={(e) => setTieBreakReason(e.target.value)}
                    placeholder="boundary count / coin toss"
                    className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
                  <span>Player of the Match</span>
                  {autoMotmCandidate && potmId === autoMotmCandidate.playerId && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      <Award className="h-3 w-3" />
                      Auto-Selected
                    </span>
                  )}
                </label>

                {(potmId || autoMotmCandidate?.playerId) && (
                  <button
                    type="button"
                    disabled={castingMotmBusy}
                    onClick={async () => {
                      const targetPlayerId = potmId || autoMotmCandidate?.playerId || '';
                      const targetPlayer = playersById[targetPlayerId];
                      if (!targetPlayer) return;
                      const pTeam = targetPlayer.team_id === teamA.id ? teamA : teamB;
                      setCastingMotmBusy(true);
                      try {
                        if (awardsCast?.kind === 'motm' && awardsCast.matchId === match.id) {
                          const { nextRules } = await cancelAwardsCast({
                            tournamentId: tournament.id,
                            matchId: match.id,
                            rulesJson: tournament.rules_json,
                          });
                          setAwardsCast(null);
                          if (nextRules) {
                            setBundle((prev) =>
                              prev
                                ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } }
                                : null
                            );
                          }
                        } else {
                          const statParts: string[] = [];
                          if (autoMotmCandidate && autoMotmCandidate.playerId === targetPlayer.id) {
                            if (autoMotmCandidate.runs > 0 || autoMotmCandidate.ballsFaced > 0) {
                              statParts.push(
                                `${autoMotmCandidate.runs} (${autoMotmCandidate.ballsFaced})`
                              );
                            }
                            if (autoMotmCandidate.wickets > 0 || autoMotmCandidate.legalBallsBowled > 0) {
                              statParts.push(
                                `${autoMotmCandidate.wickets}/${autoMotmCandidate.runsConceded}`
                              );
                            }
                            if (autoMotmCandidate.fieldingDismissals > 0) {
                              statParts.push(`${autoMotmCandidate.fieldingDismissals} catches`);
                            }
                          }
                          const { awardsCast: nextAwards, nextRules } = await triggerAwardsCast({
                            tournamentId: tournament.id,
                            matchId: match.id,
                            rulesJson: tournament.rules_json,
                            awardsCast: {
                              kind: 'motm',
                              title: 'Man of the Match',
                              subtitle: `Match ${match.match_number} · ${chaseSummary?.summaryText ?? `${teamA.short_code} vs ${teamB.short_code}`}`,
                              matchId: match.id,
                              primary: {
                                playerId: targetPlayer.id,
                                playerName: targetPlayer.full_name,
                                teamId: pTeam.id,
                                teamName: pTeam.name,
                                teamShortCode: pTeam.short_code,
                                teamLogoUrl: pTeam.logo_url || '',
                                teamColor: pTeam.primary_color || '#f59e0b',
                                photoUrl: targetPlayer.photo_url || '',
                                headlineStat: statParts[0] || targetPlayer.role || 'Match Winner',
                                subStat: statParts.slice(1).join(' · ') || `${pTeam.name}`,
                                impactPoints:
                                  autoMotmCandidate?.playerId === targetPlayer.id
                                    ? autoMotmCandidate.impactPoints
                                    : undefined,
                              },
                              castedAt: new Date().toISOString(),
                            },
                          });
                          setAwardsCast(nextAwards);
                          setHomeBannerCast(false);
                          setStatusCast(false);
                          setStatsCastTab(null);
                          if (nextRules) {
                            setBundle((prev) =>
                              prev
                                ? { ...prev, tournament: { ...prev.tournament, rules_json: nextRules } }
                                : null
                            );
                          }
                        }
                      } catch (err) {
                        setError(formatErrorMessage(err, 'Unable to cast MOTM to Big Screen.'));
                      } finally {
                        setCastingMotmBusy(false);
                      }
                    }}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-bold transition disabled:opacity-60 ${
                      awardsCast?.kind === 'motm' && awardsCast.matchId === match.id
                        ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        : 'border border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                    {castingMotmBusy
                      ? 'Updating...'
                      : awardsCast?.kind === 'motm' && awardsCast.matchId === match.id
                        ? 'Stop MOTM Cast'
                        : 'Show MOTM on Big Screen'}
                  </button>
                )}
              </div>

              {autoMotmCandidate && playersById[autoMotmCandidate.playerId] && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/5 px-3 py-1.5 text-[11px] text-emerald-200">
                  <span>
                    Top Impact: <strong className="text-white">{playersById[autoMotmCandidate.playerId].full_name}</strong>
                    {autoMotmCandidate.runs > 0 || autoMotmCandidate.ballsFaced > 0
                      ? ` · ${autoMotmCandidate.runs}(${autoMotmCandidate.ballsFaced})`
                      : ''}
                    {autoMotmCandidate.wickets > 0 || autoMotmCandidate.legalBallsBowled > 0
                      ? ` · ${autoMotmCandidate.wickets}/${autoMotmCandidate.runsConceded}`
                      : ''}
                    {autoMotmCandidate.fieldingDismissals > 0
                      ? ` · ${autoMotmCandidate.fieldingDismissals} catches`
                      : ''}
                  </span>
                  <span className="font-mono-num font-bold text-emerald-300">
                    {autoMotmCandidate.impactPoints} pts
                  </span>
                </div>
              )}

              <select
                value={potmId}
                onChange={(e) => {
                  manualPotmEditedRef.current = true;
                  setPotmId(e.target.value);
                }}
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white"
              >
                <option value="">Select Player of the Match...</option>
                {[...bundle.teamAPlayers, ...bundle.teamBPlayers].map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                    {autoMotmCandidate?.playerId === p.id ? ' ★ (Auto Top Impact)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={transitioning || (isTiedSuperOver && !tieBreakWinnerId)}
              onClick={() => void handleFinalizeMatch()}
              className="min-h-[48px] w-full rounded-xl bg-amber-400 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
            >
              {transitioning
                ? 'Saving Result...'
                : isKnockout
                  ? 'Declare Winner & Advance Bracket'
                  : 'Declare Result & Update Points'}
            </button>
          </section>
        )
      ) : (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-[#0d1422] p-4">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs font-semibold text-red-200">
              {error}
            </div>
          )}
          {state.isFreeHit && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400 bg-gradient-to-r from-amber-400/20 via-yellow-500/15 to-orange-500/20 px-3 py-2 text-xs font-extrabold text-amber-200">
              <span className="uppercase tracking-wider text-amber-300">
                FREE HIT ACTIVE — Bowled, Caught, LBW &amp; Hit Wicket do NOT count!
              </span>
              <span className="text-[11px] font-bold text-amber-100">
                Runs count · Run Out &amp; Stumped still out
              </span>
            </div>
          )}
          {overthrowPending > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-sky-400/40 bg-sky-950/30 px-3 py-2 text-xs text-sky-200">
              <span>+{overthrowPending} Overthrow runs will be added to next ball</span>
              <button
                type="button"
                onClick={() => setOverthrowPending(0)}
                className="font-bold text-white"
              >
                Clear
              </button>
            </div>
          )}

          {state.awaitingNewBatsman && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/60 bg-amber-400/15 px-3 py-2 text-xs font-bold text-amber-200">
              <span>OUT is live on Big Screen — select the incoming batsman before scoring the next ball.</span>
            </div>
          )}

          {/* Primary Runs Pad */}
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {[0, 1, 2, 3, 4, 6].map((runs) => (
              <button
                key={runs}
                type="button"
                disabled={syncState === 'saving' || state.awaitingNewBatsman}
                onClick={() =>
                  void submitDelivery({
                    runsOffBat: runs,
                    extraType: 'none',
                    extraRuns: 0,
                  })
                }
                className={`min-h-[60px] rounded-xl border font-mono-num text-xl font-extrabold transition active:scale-[0.97] disabled:opacity-60 ${
                  runs === 4
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                    : runs === 6
                      ? 'border-amber-400 bg-amber-400 text-slate-950 hover:bg-amber-300'
                      : 'border-slate-700 bg-slate-950 text-white hover:border-slate-500'
                }`}
              >
                {runs}
              </button>
            ))}
          </div>

          {/* Extras & Wicket Pad */}
          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              disabled={syncState === 'saving' || state.awaitingNewBatsman}
              onClick={() => setExtrasModal('wide')}
              className="min-h-[52px] rounded-xl border border-orange-400/40 bg-orange-500/15 text-xs font-extrabold text-orange-200 active:scale-[0.97] disabled:opacity-60"
            >
              WD
            </button>
            <button
              type="button"
              disabled={syncState === 'saving' || state.awaitingNewBatsman}
              onClick={() => setExtrasModal('no_ball')}
              className="min-h-[52px] rounded-xl border border-orange-400/40 bg-orange-500/15 text-xs font-extrabold text-orange-200 active:scale-[0.97] disabled:opacity-60"
            >
              NB
            </button>
            <button
              type="button"
              disabled={syncState === 'saving' || state.awaitingNewBatsman}
              onClick={() => setExtrasModal('bye')}
              className="min-h-[52px] rounded-xl border border-slate-700 bg-slate-900 text-xs font-bold text-slate-200 active:scale-[0.97] disabled:opacity-60"
            >
              BYE
            </button>
            <button
              type="button"
              disabled={syncState === 'saving' || state.awaitingNewBatsman}
              onClick={() => setExtrasModal('leg_bye')}
              className="min-h-[52px] rounded-xl border border-slate-700 bg-slate-900 text-xs font-bold text-slate-200 active:scale-[0.97] disabled:opacity-60"
            >
              LB
            </button>
            <button
              type="button"
              disabled={syncState === 'saving' || state.awaitingNewBatsman}
              onClick={() => setShowWicketModal(true)}
              className="min-h-[52px] rounded-xl border border-red-500 bg-red-600 text-sm font-extrabold text-white hover:bg-red-500 active:scale-[0.97] disabled:opacity-60"
            >
              W
            </button>
          </div>

          {/* Utility Row */}
          <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
            <button
              type="button"
              disabled={syncState === 'saving' || deliveries.filter((d) => !d.isUndone).length === 0}
              onClick={() => void handleUndo()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200 hover:text-white disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo Ball
            </button>
            <button
              type="button"
              disabled={syncState === 'saving'}
              onClick={() => setShowEditModal(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200 hover:text-white disabled:opacity-40"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Balls
            </button>
            <button
              type="button"
              disabled={syncState === 'saving'}
              onClick={() => setOverthrowPending((v) => (v + 1) % 5)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-sky-300 hover:text-white disabled:opacity-40"
            >
              Overthrow +{overthrowPending}
            </button>
            <button
              type="button"
              disabled={transitioning || syncState === 'saving'}
              onClick={() => void handleEndInningsManual()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-orange-300 hover:text-orange-200 disabled:opacity-40"
            >
              <Flag className="h-3.5 w-3.5" />
              End Innings
            </button>
          </div>
        </section>
      )}

      {/* Modals */}
      {extrasModal && (
        <ExtrasModal
          mode={extrasModal}
          wideBaseRuns={tournament.wide_runs}
          noBallBaseRuns={tournament.no_ball_runs}
          onClose={() => setExtrasModal(null)}
          onSubmit={(payload) => {
            setExtrasModal(null);
            void submitDelivery(payload);
          }}
        />
      )}

      {showWicketModal && (
        <WicketModal
          state={state}
          battingXIPlayers={battingXIPlayers}
          bowlingXIPlayers={bowlingXIPlayers}
          playersById={playersById}
          maxWickets={Math.min(
            rules?.maxWickets ?? Math.max(1, match.players_per_side - 1),
            Math.max(1, battingXIPlayers.length - 1)
          )}
          onClose={() => setShowWicketModal(false)}
          onSubmit={(payload) => {
            setShowWicketModal(false);
            void submitDelivery({
              runsOffBat: payload.runsOffBat,
              extraType: payload.extraType,
              extraRuns: payload.extraRuns,
              isWicket: true,
              wicketType: payload.wicketType,
              dismissedPlayerId: payload.dismissedPlayerId,
              fielderId: payload.fielderId,
              newBatsmanId: payload.newBatsmanId,
              pendingNewBatsman: payload.pendingNewBatsman,
              battersCrossed: payload.battersCrossed,
            });
          }}
        />
      )}

      {!state.isCompleted && state.awaitingNewBatsman && (() => {
        const pendingWicket = [...state.deliveries]
          .reverse()
          .find((d) => d.isWicket && !d.newBatsmanId);
        const dismissedName = pendingWicket?.dismissedPlayerId
          ? playersById[pendingWicket.dismissedPlayerId]?.full_name
          : undefined;
        const wicketLabel = pendingWicket?.wicketType
          ? pendingWicket.wicketType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
          : undefined;
        return (
          <NextBatsmanModal
            state={state}
            battingXIPlayers={battingXIPlayers}
            dismissedPlayerName={dismissedName}
            wicketTypeLabel={wicketLabel}
            busy={syncState === 'saving'}
            onSelect={(playerId) => void handleAssignNextBatsman(playerId)}
            onUndoWicket={() => void handleUndo()}
          />
        );
      })()}

      {showBowlerModal && (
        <BowlerSelectModal
          bowlingXIPlayers={bowlingXIPlayers}
          state={state}
          maxOversPerBowler={rules?.maxOversPerBowler ?? match.max_overs_per_bowler}
          required={showBowlerModal === 'required'}
          onClose={() => setShowBowlerModal(null)}
          onSelect={(bowlerId) => {
            setSelectedBowlerId(bowlerId);
            setShowBowlerModal(null);
          }}
        />
      )}

      {showEditModal && (
        <EditDeliveriesModal
          deliveries={state.deliveries}
          playersById={playersById}
          onClose={() => setShowEditModal(false)}
          onSaveEdit={handleEditBall}
        />
      )}
    </div>
  );
}
