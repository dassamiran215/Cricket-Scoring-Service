import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarPlus,
  Cast,
  Check,
  Copy,
  Dices,
  Film,
  Home,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Monitor,
  Music2,
  Pencil,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Trophy,
  Unlock,
  Upload,
  UserCheck,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import {
  computeKnockoutProgress,
  isKnockoutTournament,
  type TournamentFormatMode,
} from '../engine/knockoutEngine';
import {
  closeActiveWheelDraw,
  commitWheelSpinStep,
  createFinalMatchFromSemiWinners,
  lockRound1AndOpenWheel,
  openNextRoundWheel,
  setTournamentFormatMode,
} from '../services/knockoutService';
import {
  createMatchFixture,
  deleteMatchFixture,
  listMatchesByTournament,
  unlockMatchForAllScorers,
  unlockTournamentMatchesForScorers,
  type MatchWithTeams,
} from '../services/matchService';
import {
  broadcastLedConfig,
  buildTournamentCastUrl,
  cancelCountdownCast,
  cancelHomeBannerCast,
  cancelStatusCast,
  DEFAULT_KUTKI_BANNER_PATH,
  dismissChampionCelebration,
  dismissFinalistsReveal,
  isCountdownCastActive,
  parseChampionCelebration,
  parseCountdownCast,
  parseFinalistsReveal,
  parseTournamentLedConfig,
  parseYouTubeCast,
  persistCustomNoBallSound,
  persistTournamentBanner,
  persistTournamentBrandLogo,
  persistTournamentLedConfig,
  persistTransitionVideo,
  pinMatchToTournamentCast,
  resolveEffectiveTournamentBannerUrl,
  subscribeLedConfig,
  triggerCountdownCast,
  triggerHomeBannerCast,
  triggerStatusCast,
  UNIVERSAL_CAST_WINDOW_NAME,
  type ActiveAdTakeover,
  type ChampionCelebrationState,
  type CountdownCastState,
  type CustomSoundItem,
  type FinalistsRevealState,
  type LedDisplayScale,
  type LedScreenType,
  type YouTubeCastState,
} from '../services/publicDisplayService';
import { previewNoBallSirenSound } from '../services/ledSoundEngine';
import {
  createTournament,
  deleteTournament,
  FORMAT_PRESETS,
  listTeams,
  listTournaments,
  listTournamentTeams,
  registerTeamInTournament,
  removeTeamFromTournament,
  updateTournamentStatus,
  type TournamentTeamWithDetails,
} from '../services/tournamentService';
import {
  ACCEPTED_AD_FILE_INPUT,
  ACCEPTED_SOUND_FILE_INPUT,
  ACCEPTED_TRANSITION_VIDEO_INPUT,
  cancelAdTakeover,
  deleteAdMedia,
  formatAdFileSize,
  listAdMedia,
  pushAdTakeover,
  renameAdMedia,
  uploadAdMedia,
  uploadTournamentMediaAsset,
} from '../services/adMediaService';
import type {
  AdMediaItem,
  MatchFormat,
  MatchStage,
  Profile,
  Team,
  Tournament,
  TournamentStatus,
} from '../types/database';
import { KnockoutBracketView } from './KnockoutBracketView';
import { KnockoutLotteryWheel } from './KnockoutLotteryWheel';
import { LedRemoteControl } from './LedRemoteControl';
import { ShopStewardLogo } from './ShopStewardLogo';
import { SoundboardPanel } from './SoundboardPanel';
import { TeamCrest } from './TeamCrest';
import { YouTubeCastModal } from './YouTubeCastModal';

interface AdminDashboardViewProps {
  profile: Profile | null;
  schemaReady: boolean;
  initialTournaments?: Tournament[];
  selectedTournamentId: string | null;
  onSelectTournament: (id: string | null) => void;
  onOpenMatchSetup: (match: MatchWithTeams) => void;
  onScoreMatch: (matchId: string) => void;
  onTournamentListChanged?: () => Promise<void> | void;
  focusWheelSignal?: number;
  activeAd?: ActiveAdTakeover | null;
  cancellingAd?: boolean;
  onOpenPushAd?: () => void;
  onCancelAd?: () => void;
}

export function AdminDashboardView({
  profile,
  schemaReady,
  initialTournaments = [],
  selectedTournamentId,
  onSelectTournament,
  onOpenMatchSetup,
  onScoreMatch,
  onTournamentListChanged,
  focusWheelSignal = 0,
  activeAd = null,
  cancellingAd = false,
  onOpenPushAd,
  onCancelAd,
}: AdminDashboardViewProps) {
  const isAdmin = profile?.role === 'admin';
  const canCreateMatch = profile?.role === 'admin' || profile?.role === 'scorer';

  const [tournaments, setTournaments] = useState<Tournament[]>(initialTournaments);
  const [allTeams, setAllTeams] = useState<Team[]>([]);
  const [enrolledTeams, setEnrolledTeams] = useState<TournamentTeamWithDetails[]>([]);
  const [matches, setMatches] = useState<MatchWithTeams[]>([]);
  const [matchFilter, setMatchFilter] = useState<'all' | 'scheduled' | 'live' | 'completed'>('all');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteConfirmStep, setDeleteConfirmStep] = useState<0 | 1 | 2>(0);
  const [deletingTournament, setDeletingTournament] = useState(false);
  const [ledScreenType, setLedScreenType] = useState<LedScreenType>('p4');
  const [ledScale, setLedScale] = useState<LedDisplayScale>('normal');
  const [ledSoundEnabled, setLedSoundEnabled] = useState<boolean>(true);
  const [ledSoundVolume, setLedSoundVolume] = useState<number>(40);
  const [ledSfxEnabled, setLedSfxEnabled] = useState<boolean>(true);
  const [ledSfxVolume, setLedSfxVolume] = useState<number>(85);
  const [brandLogoInput, setBrandLogoInput] = useState<string>('');
  const [savingBrandLogo, setSavingBrandLogo] = useState(false);
  const [bannerUrlInput, setBannerUrlInput] = useState<string>('');
  const [savingBanner, setSavingBanner] = useState(false);
  const [noBallSoundInput, setNoBallSoundInput] = useState<string>('');
  const [savingNoBallSound, setSavingNoBallSound] = useState(false);
  const [noBallUploadProgress, setNoBallUploadProgress] = useState<number | null>(null);
  const [noBallFeedback, setNoBallFeedback] = useState<string | null>(null);
  const [transitionVideoInput, setTransitionVideoInput] = useState<string>('');
  const [savingTransitionVideo, setSavingTransitionVideo] = useState(false);
  const [transitionUploadProgress, setTransitionUploadProgress] = useState<number | null>(null);
  const [transitionFeedback, setTransitionFeedback] = useState<string | null>(null);
  const [remoteMatch, setRemoteMatch] = useState<MatchWithTeams | null>(null);
  const [copiedCastLink, setCopiedCastLink] = useState(false);

  // Admin-only Advertisement Media Library state
  const [adMediaList, setAdMediaList] = useState<AdMediaItem[]>([]);
  const [adTitleInput, setAdTitleInput] = useState('');
  const [adUploadProgress, setAdUploadProgress] = useState<number | null>(null);
  const [adUploadSuccess, setAdUploadSuccess] = useState<string | null>(null);
  const [adError, setAdError] = useState<string | null>(null);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [editingAdTitle, setEditingAdTitle] = useState('');
  const [busyAdId, setBusyAdId] = useState<string | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [openingWheel, setOpeningWheel] = useState(false);
  const [creatingFinalMatch, setCreatingFinalMatch] = useState(false);
  const [ledStatusCast, setLedStatusCast] = useState(false);
  const [ledHomeBannerCast, setLedHomeBannerCast] = useState(false);
  const [ledCountdownCast, setLedCountdownCast] = useState<CountdownCastState | null>(null);
  const [countdownBusy, setCountdownBusy] = useState(false);
  const [castingHomeBusy, setCastingHomeBusy] = useState(false);
  const [finalistsReveal, setFinalistsReveal] = useState<FinalistsRevealState | null>(null);
  const [championCelebration, setChampionCelebration] =
    useState<ChampionCelebrationState | null>(null);
  const [youtubeCast, setYoutubeCast] = useState<YouTubeCastState | null>(null);
  const [customSounds, setCustomSounds] = useState<CustomSoundItem[]>([]);
  const [showYouTubeModal, setShowYouTubeModal] = useState(false);
  const [showSoundboardModal, setShowSoundboardModal] = useState(false);
  const [castingStatusBusy, setCastingStatusBusy] = useState(false);
  const [dismissingOverlay, setDismissingOverlay] = useState<'finalists' | 'champion' | null>(null);
  const wheelSectionRef = useRef<HTMLDivElement | null>(null);

  // Create tournament form
  const [showNewTournament, setShowNewTournament] = useState(false);
  const [tName, setTName] = useState('');
  const [tSeason, setTSeason] = useState('2026');
  const [tLocation, setTLocation] = useState('');
  const [tOrganizer, setTOrganizer] = useState('');
  const [tFormat, setTFormat] = useState<MatchFormat>('T10');
  const [tOvers, setTOvers] = useState(10);
  const [tMaxPerBowler, setTMaxPerBowler] = useState(2);
  const [tWideRuns, setTWideRuns] = useState(1);
  const [tNoBallRuns, setTNoBallRuns] = useState(1);
  const [tPlayersPerSide, setTPlayersPerSide] = useState(11);
  const [tFormatMode, setTFormatMode] = useState<TournamentFormatMode>('knockout');
  const [tRulesSummary, setTRulesSummary] = useState('');
  const [tBannerUrl, setTBannerUrl] = useState('');

  // Enroll team form
  const [teamToEnroll, setTeamToEnroll] = useState('');
  const [enrollGroup, setEnrollGroup] = useState('Group A');

  // Create fixture form
  const [showNewMatch, setShowNewMatch] = useState(false);
  const [mNumber, setMNumber] = useState(1);
  const [mStage, setMStage] = useState<MatchStage>('league');
  const [mVenue, setMVenue] = useState('');
  const [mScheduledAt, setMScheduledAt] = useState('');
  const [mTeamAId, setMTeamAId] = useState('');
  const [mTeamBId, setMTeamBId] = useState('');
  const [mFormat, setMFormat] = useState<MatchFormat>('T10');
  const [mOvers, setMOvers] = useState(10);
  const [mMaxBowler, setMMaxBowler] = useState(2);

  const selectedTournamentIdRef = useRef(selectedTournamentId);
  selectedTournamentIdRef.current = selectedTournamentId;
  const hasTournamentsRef = useRef(tournaments.length > 0);
  hasTournamentsRef.current = tournaments.length > 0;

  const loadTournamentsAndTeams = useCallback(async (forceRefresh = false) => {
    if (!schemaReady) return;
    if (!hasTournamentsRef.current) {
      setLoading(true);
    }
    setError(null);
    try {
      const [tList, teamList] = await Promise.all([
        listTournaments(forceRefresh),
        listTeams(forceRefresh),
      ]);
      setTournaments(tList);
      setAllTeams(teamList);

      const currentSel = selectedTournamentIdRef.current;
      if (tList.length > 0 && (!currentSel || !tList.some((t) => t.id === currentSel))) {
        onSelectTournament(tList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tournaments.');
    } finally {
      setLoading(false);
    }
  }, [schemaReady, onSelectTournament]);

  const loadTournamentDetails = useCallback(async () => {
    if (!schemaReady || !selectedTournamentId) {
      setEnrolledTeams([]);
      setMatches([]);
      setAdMediaList([]);
      return;
    }
    try {
      const [tt, mList, ads] = await Promise.all([
        listTournamentTeams(selectedTournamentId),
        listMatchesByTournament(selectedTournamentId),
        isAdmin ? listAdMedia().catch(() => [] as AdMediaItem[]) : Promise.resolve([] as AdMediaItem[]),
      ]);
      setEnrolledTeams(tt);
      setMatches(mList);
      setMNumber(mList.length + 1);
      if (isAdmin) {
        setAdMediaList(ads);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tournament details.');
    }
  }, [schemaReady, selectedTournamentId, isAdmin]);

  useEffect(() => {
    void loadTournamentsAndTeams();
  }, [loadTournamentsAndTeams]);

  useEffect(() => {
    void loadTournamentDetails();
  }, [loadTournamentDetails]);

  const activeTournament = tournaments.find((t) => t.id === selectedTournamentId) ?? null;

  useEffect(() => {
    setDeleteConfirmStep(0);
    if (activeTournament) {
      setMFormat(activeTournament.match_format);
      setMOvers(activeTournament.default_overs);
      setMMaxBowler(activeTournament.default_max_overs_per_bowler);
      setMVenue(activeTournament.location || '');
      const savedLed = parseTournamentLedConfig(activeTournament.rules_json);
      setLedScreenType(savedLed.screenType);
      setLedScale(savedLed.scale);
      setLedSoundEnabled(savedLed.soundEnabled);
      setLedSoundVolume(savedLed.soundVolume);
      setLedSfxEnabled(savedLed.sfxEnabled);
      setLedSfxVolume(savedLed.sfxVolume);
      setBrandLogoInput(savedLed.brandLogoUrl);
      const rawLedObj = activeTournament.rules_json?.ledDisplay as
        | { tournamentBannerUrl?: string }
        | undefined;
      if (typeof rawLedObj?.tournamentBannerUrl === 'string') {
        setBannerUrlInput(rawLedObj.tournamentBannerUrl);
      } else if (/kutki/i.test(activeTournament.name)) {
        setBannerUrlInput(DEFAULT_KUTKI_BANNER_PATH);
      } else {
        setBannerUrlInput('');
      }
      setLedStatusCast(savedLed.statusCast);
      setLedHomeBannerCast(savedLed.homeBannerCast);
      setLedCountdownCast(
        isCountdownCastActive(savedLed.countdownCast) ? savedLed.countdownCast : null
      );
      setFinalistsReveal(savedLed.finalistsReveal);
      setChampionCelebration(savedLed.championCelebration);
      setYoutubeCast(savedLed.youtubeCast);
      setCustomSounds(savedLed.customSounds);
      setNoBallSoundInput(savedLed.noBallSoundUrl);
      setTransitionVideoInput(savedLed.transitionVideoUrl);
      setNoBallFeedback(null);
      setTransitionFeedback(null);
    }
  }, [activeTournament]);

  useEffect(() => {
    if (!ledCountdownCast) return;
    const endAt =
      new Date(ledCountdownCast.startedAt).getTime() + ledCountdownCast.durationSec * 1000 + 2400;
    const msLeft = Math.max(250, endAt - Date.now());
    const t = window.setTimeout(() => setLedCountdownCast(null), msLeft);
    return () => window.clearTimeout(t);
  }, [ledCountdownCast]);

  useEffect(() => {
    if (!activeTournament) {
      setLedStatusCast(false);
      setLedHomeBannerCast(false);
      setLedCountdownCast(null);
      setFinalistsReveal(null);
      setChampionCelebration(null);
      setYoutubeCast(null);
      setCustomSounds([]);
      return;
    }
    const unsub = subscribeLedConfig(activeTournament.id, (cfg) => {
      if (typeof cfg.soundEnabled === 'boolean') {
        setLedSoundEnabled(cfg.soundEnabled);
      }
      if (typeof cfg.soundVolume === 'number') {
        setLedSoundVolume(cfg.soundVolume);
      }
      if (typeof cfg.sfxEnabled === 'boolean') {
        setLedSfxEnabled(cfg.sfxEnabled);
      }
      if (typeof cfg.sfxVolume === 'number') {
        setLedSfxVolume(cfg.sfxVolume);
      }
      if (typeof cfg.statusCast === 'boolean') {
        setLedStatusCast(cfg.statusCast);
      }
      if (typeof cfg.homeBannerCast === 'boolean') {
        setLedHomeBannerCast(cfg.homeBannerCast);
      }
      if ('countdownCast' in cfg) {
        const parsedCd = parseCountdownCast(cfg.countdownCast);
        setLedCountdownCast(isCountdownCastActive(parsedCd) ? parsedCd : null);
      }
      if ('finalistsReveal' in cfg) {
        setFinalistsReveal(parseFinalistsReveal(cfg.finalistsReveal));
      }
      if ('championCelebration' in cfg) {
        setChampionCelebration(parseChampionCelebration(cfg.championCelebration));
      }
      if ('youtubeCast' in cfg) {
        setYoutubeCast(parseYouTubeCast(cfg.youtubeCast));
      }
      if (Array.isArray(cfg.customSounds)) {
        setCustomSounds(cfg.customSounds);
      }
    });
    return () => unsub();
  }, [activeTournament]);

  const handleUpdateBackendLedConfig = (
    nextScreen: LedScreenType,
    nextScale: LedDisplayScale,
    nextSound: boolean = ledSoundEnabled,
    nextVolume: number = ledSoundVolume,
    nextSfxEnabled: boolean = ledSfxEnabled,
    nextSfxVolume: number = ledSfxVolume
  ) => {
    setLedScreenType(nextScreen);
    setLedScale(nextScale);
    setLedSoundEnabled(nextSound);
    setLedSoundVolume(nextVolume);
    setLedSfxEnabled(nextSfxEnabled);
    setLedSfxVolume(nextSfxVolume);
    if (!activeTournament) return;
    const cfg = {
      screenType: nextScreen,
      scale: nextScale,
      soundEnabled: nextSound,
      soundVolume: nextVolume,
      sfxEnabled: nextSfxEnabled,
      sfxVolume: nextSfxVolume,
      brandLogoUrl: brandLogoInput || undefined,
    };
    void broadcastLedConfig(activeTournament.id, cfg);
    for (const m of matches) {
      void broadcastLedConfig(m.id, cfg);
    }
    if (isAdmin) {
      void persistTournamentLedConfig(activeTournament.id, activeTournament.rules_json, cfg)
        .then((nextRules) => {
          if (nextRules) {
            setTournaments((prev) =>
              prev.map((t) =>
                t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
              )
            );
          }
        })
        .catch(() => {});
    }
  };

  const handleToggleHomeBannerCast = async () => {
    if (!activeTournament || castingHomeBusy) return;
    const targetMatchId =
      matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
      matches[0]?.id ||
      null;
    setCastingHomeBusy(true);
    setError(null);
    try {
      if (ledHomeBannerCast) {
        const { nextRules } = await cancelHomeBannerCast({
          tournamentId: activeTournament.id,
          matchId: targetMatchId,
          rulesJson: activeTournament.rules_json,
        });
        setLedHomeBannerCast(false);
        if (nextRules) {
          setTournaments((prev) =>
            prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
          );
        }
      } else {
        const { nextRules } = await triggerHomeBannerCast({
          tournamentId: activeTournament.id,
          matchId: targetMatchId,
          rulesJson: activeTournament.rules_json,
        });
        setLedHomeBannerCast(true);
        setLedStatusCast(false);
        setYoutubeCast(null);
        setFinalistsReveal(null);
        setChampionCelebration(null);
        if (nextRules) {
          setTournaments((prev) =>
            prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
          );
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to switch Tournament Home Screen banner.'
      );
    } finally {
      setCastingHomeBusy(false);
    }
  };

  const handleToggleCountdownCast = async () => {
    if (!activeTournament || countdownBusy) return;
    const targetMatchId =
      matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
      matches[0]?.id ||
      null;
    setCountdownBusy(true);
    setError(null);
    try {
      if (ledCountdownCast && isCountdownCastActive(ledCountdownCast)) {
        const { nextRules } = await cancelCountdownCast({
          tournamentId: activeTournament.id,
          matchId: targetMatchId,
          rulesJson: activeTournament.rules_json,
        });
        setLedCountdownCast(null);
        if (nextRules) {
          setTournaments((prev) =>
            prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
          );
        }
      } else {
        const { countdownCast: nextCountdown, nextRules } = await triggerCountdownCast({
          tournamentId: activeTournament.id,
          matchId: targetMatchId,
          rulesJson: activeTournament.rules_json,
          durationSec: 10,
        });
        setLedCountdownCast(nextCountdown);
        if (nextRules) {
          setTournaments((prev) =>
            prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
          );
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to trigger 10-to-1 Match Countdown.'
      );
    } finally {
      setCountdownBusy(false);
    }
  };

  const handleSaveBrandLogo = async (rawLogo: string) => {
    if (!activeTournament || !isAdmin) return;
    setSavingBrandLogo(true);
    setError(null);
    try {
      const nextRules = await persistTournamentBrandLogo(
        activeTournament.id,
        activeTournament.rules_json,
        rawLogo
      );
      const saved = parseTournamentLedConfig(nextRules);
      setBrandLogoInput(saved.brandLogoUrl);
      setTournaments((prev) =>
        prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
      );
      const cfg = {
        screenType: ledScreenType,
        scale: ledScale,
        soundEnabled: ledSoundEnabled,
        soundVolume: ledSoundVolume,
        sfxEnabled: ledSfxEnabled,
        sfxVolume: ledSfxVolume,
        brandLogoUrl: saved.brandLogoUrl,
      };
      void broadcastLedConfig(activeTournament.id, cfg);
      for (const m of matches) {
        void broadcastLedConfig(m.id, cfg);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save broadcast logo.');
    } finally {
      setSavingBrandLogo(false);
    }
  };

  const handleUploadBrandLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      if (file.type === 'image/svg+xml') {
        void handleSaveBrandLogo(dataUrl);
        return;
      }
      const img = new window.Image();
      img.onload = () => {
        const maxSide = 280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/png');
        void handleSaveBrandLogo(compressed);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const readCompressedBannerFile = (
    file: File,
    onDone: (compressedOrDataUrl: string) => void
  ) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      if (file.type === 'image/svg+xml') {
        onDone(dataUrl);
        return;
      }
      const img = new window.Image();
      img.onload = () => {
        const maxW = 1600;
        const maxH = 900;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const jpg = canvas.toDataURL('image/jpeg', 0.86);
        onDone(jpg.length <= 920_000 ? jpg : canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveTournamentBanner = async (rawBanner: string) => {
    if (!activeTournament || !isAdmin) return;
    setSavingBanner(true);
    setError(null);
    try {
      const nextRules = await persistTournamentBanner(
        activeTournament.id,
        activeTournament.rules_json,
        rawBanner
      );
      const saved = parseTournamentLedConfig(nextRules);
      setBannerUrlInput(saved.tournamentBannerUrl);
      setTournaments((prev) =>
        prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
      );
      const cfg = {
        screenType: ledScreenType,
        scale: ledScale,
        soundEnabled: ledSoundEnabled,
        soundVolume: ledSoundVolume,
        sfxEnabled: ledSfxEnabled,
        sfxVolume: ledSfxVolume,
        tournamentBannerUrl: saved.tournamentBannerUrl,
        tournamentBannerUpdatedAt: saved.tournamentBannerUpdatedAt,
      };
      void broadcastLedConfig(activeTournament.id, cfg);
      for (const m of matches) {
        void broadcastLedConfig(m.id, cfg);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save tournament banner.');
    } finally {
      setSavingBanner(false);
    }
  };

  const handleUploadActiveBannerFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    readCompressedBannerFile(file, (compressed) => {
      void handleSaveTournamentBanner(compressed);
    });
  };

  const handleUploadNewTournamentBannerFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    readCompressedBannerFile(file, (compressed) => {
      setTBannerUrl(compressed);
    });
  };

  const handleSaveNoBallSound = async (rawUrl: string) => {
    if (!activeTournament || !isAdmin) return;
    setSavingNoBallSound(true);
    setNoBallFeedback(null);
    setError(null);
    try {
      const nextRules = await persistCustomNoBallSound(
        activeTournament.id,
        activeTournament.rules_json,
        rawUrl
      );
      const saved = parseTournamentLedConfig(nextRules);
      setNoBallSoundInput(saved.noBallSoundUrl);
      setTournaments((prev) =>
        prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
      );
      const cfg = {
        screenType: ledScreenType,
        scale: ledScale,
        soundEnabled: ledSoundEnabled,
        soundVolume: ledSoundVolume,
        sfxEnabled: ledSfxEnabled,
        sfxVolume: ledSfxVolume,
        noBallSoundUrl: saved.noBallSoundUrl,
        noBallSoundUpdatedAt: saved.noBallSoundUpdatedAt,
      };
      void broadcastLedConfig(activeTournament.id, cfg);
      for (const m of matches) {
        void broadcastLedConfig(m.id, cfg);
      }
      setNoBallFeedback(
        saved.noBallSoundUrl ? 'Custom No-Ball siren saved to Big Screen.' : 'Reset to built-in stadium No-Ball siren.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save custom No-Ball sound.');
    } finally {
      setSavingNoBallSound(false);
    }
  };

  const handleUploadNoBallSoundFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTournament || !isAdmin) return;
    setNoBallFeedback(null);
    setError(null);
    setNoBallUploadProgress(5);
    try {
      const { publicUrl } = await uploadTournamentMediaAsset({
        tournamentId: activeTournament.id,
        folder: 'sounds',
        file,
        onProgress: (pct) => setNoBallUploadProgress(pct),
      });
      await handleSaveNoBallSound(publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload No-Ball siren audio.');
    } finally {
      setNoBallUploadProgress(null);
    }
  };

  const handleSaveTransitionVideo = async (rawUrl: string) => {
    if (!activeTournament || !isAdmin) return;
    setSavingTransitionVideo(true);
    setTransitionFeedback(null);
    setError(null);
    try {
      const nextRules = await persistTransitionVideo(
        activeTournament.id,
        activeTournament.rules_json,
        rawUrl
      );
      const saved = parseTournamentLedConfig(nextRules);
      setTransitionVideoInput(saved.transitionVideoUrl);
      setTournaments((prev) =>
        prev.map((t) => (t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t))
      );
      const cfg = {
        screenType: ledScreenType,
        scale: ledScale,
        soundEnabled: ledSoundEnabled,
        soundVolume: ledSoundVolume,
        sfxEnabled: ledSfxEnabled,
        sfxVolume: ledSfxVolume,
        transitionVideoUrl: saved.transitionVideoUrl,
        transitionVideoUpdatedAt: saved.transitionVideoUpdatedAt,
      };
      void broadcastLedConfig(activeTournament.id, cfg);
      for (const m of matches) {
        void broadcastLedConfig(m.id, cfg);
      }
      setTransitionFeedback(
        saved.transitionVideoUrl
          ? 'Custom transition video synced to Big Screen.'
          : 'Reset to built-in stadium broadcast wipe.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transition video.');
    } finally {
      setSavingTransitionVideo(false);
    }
  };

  const handleUploadTransitionVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTournament || !isAdmin) return;
    setTransitionFeedback(null);
    setError(null);
    setTransitionUploadProgress(5);
    try {
      const { publicUrl } = await uploadTournamentMediaAsset({
        tournamentId: activeTournament.id,
        folder: 'transitions',
        file,
        onProgress: (pct) => setTransitionUploadProgress(pct),
      });
      await handleSaveTransitionVideo(publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload transition video.');
    } finally {
      setTransitionUploadProgress(null);
    }
  };

  const handleUploadAdFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTournament || !isAdmin) return;
    setAdError(null);
    setAdUploadSuccess(null);
    setAdUploadProgress(1);
    try {
      const uploaded = await uploadAdMedia({
        tournamentId: activeTournament.id,
        file,
        customTitle: adTitleInput,
        onProgress: (pct) => setAdUploadProgress(pct),
      });
      setAdMediaList((prev) => [uploaded, ...prev]);
      setAdTitleInput('');
      setAdUploadSuccess(`Upload Complete: "${uploaded.title}"`);
    } catch (err) {
      setAdError(err instanceof Error ? err.message : 'Failed to upload advertisement.');
    } finally {
      setAdUploadProgress(null);
    }
  };

  const handleSaveRenameAd = async (adId: string) => {
    if (!isAdmin) return;
    const trimmed = editingAdTitle.trim();
    if (!trimmed) {
      setAdError('Advertisement name cannot be empty.');
      return;
    }
    setBusyAdId(adId);
    setAdError(null);
    try {
      const updated = await renameAdMedia(adId, trimmed);
      setAdMediaList((prev) => prev.map((item) => (item.id === adId ? updated : item)));
      setEditingAdId(null);
    } catch (err) {
      setAdError(err instanceof Error ? err.message : 'Failed to rename advertisement.');
    } finally {
      setBusyAdId(null);
    }
  };

  const handleDeleteAd = async (ad: AdMediaItem) => {
    if (!isAdmin) return;
    setBusyAdId(ad.id);
    setAdError(null);
    try {
      await deleteAdMedia(ad);
      setAdMediaList((prev) => prev.filter((item) => item.id !== ad.id));
      if (editingAdId === ad.id) {
        setEditingAdId(null);
      }
    } catch (err) {
      setAdError(err instanceof Error ? err.message : 'Failed to delete advertisement.');
    } finally {
      setBusyAdId(null);
    }
  };

  const handleFormatChange = (fmt: MatchFormat, target: 'tournament' | 'match') => {
    const preset = FORMAT_PRESETS[fmt];
    if (target === 'tournament') {
      setTFormat(fmt);
      setTOvers(preset.overs);
      setTMaxPerBowler(preset.maxPerBowler);
    } else {
      setMFormat(fmt);
      setMOvers(preset.overs);
      setMMaxBowler(preset.maxPerBowler);
    }
  };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await createTournament({
        name: tName,
        season: tSeason,
        location: tLocation,
        organizerName: tOrganizer,
        matchFormat: tFormat,
        defaultOvers: tOvers,
        defaultMaxOversPerBowler: tMaxPerBowler,
        wideRuns: tWideRuns,
        noBallRuns: tNoBallRuns,
        playersPerSide: tPlayersPerSide,
        pointsWin: 2,
        pointsTie: 1,
        pointsNoResult: 1,
        formatMode: tFormatMode,
        rulesSummary: tRulesSummary,
        bannerUrl: tBannerUrl.trim() ? tBannerUrl.trim() : undefined,
      });
      setTName('');
      setTBannerUrl('');
      setShowNewTournament(false);
      await loadTournamentsAndTeams();
      onSelectTournament(created.id);
      await onTournamentListChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tournament.');
    }
  };

  const handleConfirmDeleteTournament = async () => {
    if (!activeTournament) return;
    setDeletingTournament(true);
    setError(null);
    const deletingId = activeTournament.id;
    try {
      await deleteTournament(deletingId);
      const remaining = tournaments.filter((t) => t.id !== deletingId);
      setTournaments(remaining);
      setDeleteConfirmStep(0);
      onSelectTournament(remaining[0]?.id ?? null);
      await Promise.all([loadTournamentsAndTeams(), Promise.resolve(onTournamentListChanged?.())]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete tournament.');
      setDeleteConfirmStep(0);
    } finally {
      setDeletingTournament(false);
    }
  };

  const handleEnrollTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournamentId || !teamToEnroll) return;

    const tournamentId = selectedTournamentId;
    const targetTeamId = teamToEnroll;
    const targetGroup = enrollGroup.trim() || 'Group A';
    const teamObj = allTeams.find((t) => t.id === targetTeamId);

    setError(null);
    setTeamToEnroll('');

    if (teamObj) {
      const optimisticRow: TournamentTeamWithDetails = {
        id: `optimistic-${targetTeamId}`,
        tournament_id: tournamentId,
        team_id: targetTeamId,
        group_name: targetGroup,
        squad_player_ids: [],
        is_active: true,
        created_at: new Date().toISOString(),
        team: teamObj,
      };
      setEnrolledTeams((prev) =>
        prev.some((et) => et.team_id === targetTeamId) ? prev : [...prev, optimisticRow]
      );
    }

    try {
      const saved = await registerTeamInTournament(tournamentId, targetTeamId, targetGroup);
      if (teamObj) {
        setEnrolledTeams((prev) =>
          prev.map((et) =>
            et.team_id === targetTeamId ? { ...saved, team: teamObj } : et
          )
        );
      } else {
        const freshTeams = await listTournamentTeams(tournamentId);
        setEnrolledTeams(freshTeams);
      }
    } catch (err) {
      setEnrolledTeams((prev) => prev.filter((et) => et.team_id !== targetTeamId));
      setTeamToEnroll(targetTeamId);
      setError(err instanceof Error ? err.message : 'Failed to enroll team.');
    }
  };

  const handleRemoveEnrolledTeam = async (tournamentId: string, teamId: string) => {
    const prevEnrolled = enrolledTeams;
    setError(null);
    setEnrolledTeams((prev) => prev.filter((et) => et.team_id !== teamId));
    try {
      await removeTeamFromTournament(tournamentId, teamId);
    } catch (err) {
      setEnrolledTeams(prevEnrolled);
      setError(err instanceof Error ? err.message : 'Failed to remove team.');
    }
  };

  const handleCreateFixture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTournament) return;
    setError(null);
    try {
      await createMatchFixture({
        tournamentId: activeTournament.id,
        matchNumber: mNumber,
        stage: mStage,
        venue: mVenue,
        scheduledAt: mScheduledAt || undefined,
        matchFormat: mFormat,
        oversPerInnings: mOvers,
        maxOversPerBowler: mMaxBowler,
        playersPerSide: activeTournament.players_per_side,
        teamAId: mTeamAId,
        teamBId: mTeamBId,
      });
      setShowNewMatch(false);
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create match fixture.');
    }
  };

  const handleUnlockAllMatches = async () => {
    if (!activeTournament) return;
    setError(null);
    try {
      await unlockTournamentMatchesForScorers(activeTournament.id);
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlock matches for scorers.');
    }
  };

  const handleUnlockSingleMatch = async (matchId: string) => {
    setError(null);
    try {
      await unlockMatchForAllScorers(matchId);
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlock match for scorers.');
    }
  };

  const lockedMatchesCount = matches.filter((m) => Boolean(m.scorer_id)).length;

  const filteredMatches = matches.filter((m) => {
    if (matchFilter === 'all') return true;
    if (matchFilter === 'live') return m.status === 'live' || m.status === 'innings_break';
    if (matchFilter === 'scheduled') return m.status === 'scheduled' || m.status === 'toss';
    return m.status === 'completed' || m.status === 'abandoned';
  });

  const availableTeamsToEnroll = allTeams.filter(
    (team) => !enrolledTeams.some((et) => et.team_id === team.id)
  );

  const isKnockout = isKnockoutTournament(activeTournament);
  const knockoutProgress = useMemo(() => {
    if (!activeTournament || !isKnockout) return null;
    return computeKnockoutProgress({
      tournament: activeTournament,
      enrolledTeams: enrolledTeams.map((et) => et.team),
      matches,
    });
  }, [activeTournament, isKnockout, enrolledTeams, matches]);

  const enrolledTeamsById = useMemo(() => {
    const map: Record<string, Team> = {};
    for (const et of enrolledTeams) {
      map[et.team_id] = et.team;
    }
    return map;
  }, [enrolledTeams]);

  useEffect(() => {
    if (focusWheelSignal > 0 && wheelSectionRef.current) {
      wheelSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusWheelSignal, activeTournament?.id]);

  const handleSwitchFormatMode = async (nextMode: TournamentFormatMode) => {
    if (!activeTournament || !canCreateMatch) return;
    setSwitchingMode(true);
    setError(null);
    try {
      const updated = await setTournamentFormatMode(activeTournament, nextMode);
      setTournaments((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      await onTournamentListChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch tournament mode.');
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleOpenWheel = async () => {
    if (!activeTournament || !knockoutProgress || !canCreateMatch) return;
    setOpeningWheel(true);
    setError(null);
    try {
      const updated = !knockoutProgress.state.round1Locked
        ? await lockRound1AndOpenWheel({
            tournament: activeTournament,
            enrolledTeams: enrolledTeams.map((et) => et.team),
            matches,
          })
        : await openNextRoundWheel({
            tournament: activeTournament,
            enrolledTeams: enrolledTeams.map((et) => et.team),
            matches,
          });
      setTournaments((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      await loadTournamentDetails();
      window.setTimeout(() => {
        wheelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start lottery wheel draw.');
    } finally {
      setOpeningWheel(false);
    }
  };

  const handleCreateFinalMatch = async () => {
    if (!activeTournament || !canCreateMatch) return;
    setCreatingFinalMatch(true);
    setError(null);
    try {
      const res = await createFinalMatchFromSemiWinners({
        tournament: activeTournament,
        enrolledTeams: enrolledTeams.map((et) => et.team),
        matches,
      });
      setTournaments((prev) =>
        prev.map((t) => (t.id === res.tournament.id ? res.tournament : t))
      );
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Final match.');
    } finally {
      setCreatingFinalMatch(false);
    }
  };

  const handleSpinWheelPick = async (chosenIndex: number) => {
    if (!activeTournament || !canCreateMatch) return;
    setError(null);
    try {
      const res = await commitWheelSpinStep({
        tournament: activeTournament,
        matches,
        chosenIndex,
      });
      setTournaments((prev) => prev.map((t) => (t.id === res.tournament.id ? res.tournament : t)));
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record wheel draw pick.');
    }
  };

  const handleAutoCompleteWheel = async () => {
    if (!activeTournament || !canCreateMatch) return;
    setError(null);
    try {
      let currentT = activeTournament;
      let currentMatches = [...matches];
      let safety = 0;
      while (safety < 40) {
        safety += 1;
        const res = await commitWheelSpinStep({
          tournament: currentT,
          matches: currentMatches,
        });
        currentT = res.tournament;
        const extraMatches = [res.createdMatch, res.extraCreatedMatch].filter(
          (m): m is NonNullable<typeof m> => Boolean(m)
        );
        if (extraMatches.length > 0) {
          currentMatches = [
            ...currentMatches,
            ...extraMatches.map(
              (cm) =>
                ({
                  ...cm,
                  team_a: enrolledTeamsById[cm.team_a_id],
                  team_b: enrolledTeamsById[cm.team_b_id],
                }) as MatchWithTeams
            ),
          ];
        }
        if (res.draw.status === 'completed') break;
      }
      setTournaments((prev) => prev.map((t) => (t.id === currentT.id ? currentT : t)));
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete automatic draw.');
    }
  };

  const handleCloseWheel = async () => {
    if (!activeTournament || !canCreateMatch) return;
    setError(null);
    try {
      const updated = await closeActiveWheelDraw(activeTournament);
      setTournaments((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close wheel draw.');
    }
  };

  if (!schemaReady) {
    return (
      <div className="mx-auto max-w-6xl rounded-xl border border-slate-800 bg-[#0d1422] p-6 text-sm text-slate-300">
        Database connection is not available yet. Verify your Supabase environment secrets.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Tournament Operations &amp; Fixtures
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Configure formats, enroll teams, schedule fixtures, and launch live match setup.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {tournaments.length > 0 && (
            <select
              value={selectedTournamentId ?? ''}
              onChange={(e) => onSelectTournament(e.target.value || null)}
              className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
            >
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.match_format})
                </option>
              ))}
            </select>
          )}
          {isAdmin && activeTournament && (
            <button
              type="button"
              onClick={() => setDeleteConfirmStep(1)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-300 transition hover:bg-red-500/20 whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" />
              Delete Tournament
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowNewTournament((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              {showNewTournament ? 'Close Form' : 'New Tournament'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {showNewTournament && isAdmin && (
        <form
          onSubmit={handleCreateTournament}
          className="grid gap-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Tournament Name
            </label>
            <input
              type="text"
              required
              value={tName}
              onChange={(e) => setTName(e.target.value)}
              placeholder="Gramin Premier League 2026"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Location / Ground</label>
            <input
              type="text"
              value={tLocation}
              onChange={(e) => setTLocation(e.target.value)}
              placeholder="Taluka Stadium"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Season</label>
            <input
              type="text"
              value={tSeason}
              onChange={(e) => setTSeason(e.target.value)}
              placeholder="2026"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Format</label>
            <select
              value={tFormat}
              onChange={(e) => handleFormatChange(e.target.value as MatchFormat, 'tournament')}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              {Object.entries(FORMAT_PRESETS).map(([key, cfg]) => (
                <option key={key} value={key}>
                  {cfg.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Default Overs</label>
            <input
              type="number"
              min={1}
              max={50}
              value={tOvers}
              onChange={(e) => setTOvers(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Max Overs / Bowler
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={tMaxPerBowler}
              onChange={(e) => setTMaxPerBowler(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Players Per Side
            </label>
            <input
              type="number"
              min={2}
              max={11}
              value={tPlayersPerSide}
              onChange={(e) => setTPlayersPerSide(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Wide Penalty Runs</label>
            <select
              value={tWideRuns}
              onChange={(e) => setTWideRuns(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              <option value={1}>1 Run (Standard)</option>
              <option value={2}>2 Runs (Local Rule)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">No-Ball Penalty</label>
            <select
              value={tNoBallRuns}
              onChange={(e) => setTNoBallRuns(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              <option value={1}>1 Run (Standard)</option>
              <option value={2}>2 Runs (Local Rule)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Organizer</label>
            <input
              type="text"
              value={tOrganizer}
              onChange={(e) => setTOrganizer(e.target.value)}
              placeholder="Village Sports Committee"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Tournament Structure
            </label>
            <select
              value={tFormatMode}
              onChange={(e) => setTFormatMode(e.target.value as TournamentFormatMode)}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="knockout">Knockout (Elimination + Lottery Wheel)</option>
              <option value="league">League (Points Table + NRR)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Custom Rules Note</label>
            <input
              type="text"
              value={tRulesSummary}
              onChange={(e) => setTRulesSummary(e.target.value)}
              placeholder="Powerplay 3 overs, tennis ball"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Tournament Banner (Auto-shows on Big Screen when idle between matches)
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              {tBannerUrl && (
                <img
                  src={resolveEffectiveTournamentBannerUrl(null, tBannerUrl)}
                  alt="Tournament banner preview"
                  className="h-10 w-20 rounded-md border border-slate-700 object-cover"
                />
              )}
              <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs font-bold text-sky-300 hover:border-sky-400">
                <Upload className="h-3.5 w-3.5" />
                Upload Banner Image
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleUploadNewTournamentBannerFile}
                  className="sr-only"
                />
              </label>
              <input
                type="text"
                value={tBannerUrl}
                onChange={(e) => setTBannerUrl(e.target.value)}
                placeholder="Optional https:// banner URL or upload 16:9 image..."
                className="min-h-[42px] min-w-[220px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              {tBannerUrl && (
                <button
                  type="button"
                  onClick={() => setTBannerUrl('')}
                  className="min-h-[42px] rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-400 hover:text-red-300"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex justify-end sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-amber-400 px-5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
            >
              Create Tournament
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl border border-slate-800 bg-[#0d1422]" />
      ) : !activeTournament ? (
        <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center">
          <Trophy className="mx-auto h-9 w-9 text-slate-600" />
          <p className="mt-3 text-base font-semibold text-white">No tournaments created yet</p>
          <p className="mt-1 text-xs text-slate-400">
            {isAdmin
              ? 'Create your first tournament to enroll teams and schedule matches.'
              : 'Sign in as an admin on the Access tab to create a tournament.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Enrolled Tournament Teams & Rules */}
          <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 lg:col-span-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  {activeTournament.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {activeTournament.match_format} · {activeTournament.default_overs} Overs · Max{' '}
                  {activeTournament.default_max_overs_per_bowler}/bowler
                </p>
              </div>
              {isAdmin && (
                <select
                  value={activeTournament.status}
                  onChange={(e) =>
                    void updateTournamentStatus(
                      activeTournament.id,
                      e.target.value as TournamentStatus
                    ).then((updated) => {
                      setTournaments((prev) =>
                        prev.map((t) => (t.id === updated.id ? updated : t))
                      );
                      void onTournamentListChanged?.();
                    })
                  }
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-semibold text-amber-400 focus:outline-none"
                >
                  <option value="upcoming">upcoming</option>
                  <option value="live">live</option>
                  <option value="completed">completed</option>
                </select>
              )}
            </div>

            {isAdmin && (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <ImageIcon className="h-3.5 w-3.5 text-amber-400" />
                    LED Celebration Logo
                  </span>
                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 text-[11px] font-bold text-sky-300 hover:border-sky-400">
                      <Upload className="h-3 w-3" />
                      Upload
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={handleUploadBrandLogoFile}
                        className="sr-only"
                      />
                    </label>
                    {brandLogoInput && (
                      <button
                        type="button"
                        disabled={savingBrandLogo}
                        onClick={() => void handleSaveBrandLogo('')}
                        className="min-h-[28px] rounded-md border border-slate-700 px-2 text-[11px] font-semibold text-slate-400 hover:text-red-300"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <ShopStewardLogo
                    customLogoUrl={brandLogoInput || null}
                    size="sm"
                    showWordmark={false}
                  />
                  <input
                    type="text"
                    value={brandLogoInput}
                    onChange={(e) => setBrandLogoInput(e.target.value)}
                    placeholder="Paste logo https:// URL or upload..."
                    className="min-h-[34px] min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingBrandLogo}
                    onClick={() => void handleSaveBrandLogo(brandLogoInput)}
                    className="min-h-[34px] rounded-md bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    {savingBrandLogo ? '...' : 'Save'}
                  </button>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
                      Tournament Idle Banner
                    </span>
                    <p className="text-[10px] text-slate-400">
                      Click Home Screen anytime to show this banner; auto-clears when switching to any match, stats, or status.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={castingHomeBusy}
                      onClick={() => void handleToggleHomeBannerCast()}
                      className={`inline-flex min-h-[28px] items-center gap-1 rounded-md px-2 text-[11px] font-extrabold transition disabled:opacity-60 ${
                        ledHomeBannerCast
                          ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                          : 'border border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                      }`}
                    >
                      <Home className="h-3 w-3" />
                      {castingHomeBusy ? 'Switching...' : ledHomeBannerCast ? 'Home Live' : 'Show Home Screen'}
                    </button>
                    <label className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 text-[11px] font-bold text-sky-300 hover:border-sky-400">
                      <Upload className="h-3 w-3" />
                      Upload
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={handleUploadActiveBannerFile}
                        className="sr-only"
                      />
                    </label>
                    {bannerUrlInput && (
                      <button
                        type="button"
                        disabled={savingBanner}
                        onClick={() => void handleSaveTournamentBanner('')}
                        className="min-h-[28px] rounded-md border border-slate-700 px-2 text-[11px] font-semibold text-slate-400 hover:text-red-300"
                      >
                        Remove
                      </button>
                    )}
                    {!bannerUrlInput && /kutki/i.test(activeTournament.name) && (
                      <button
                        type="button"
                        disabled={savingBanner}
                        onClick={() => void handleSaveTournamentBanner(DEFAULT_KUTKI_BANNER_PATH)}
                        className="min-h-[28px] rounded-md border border-sky-500/40 bg-sky-500/10 px-2 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
                      >
                        Use Kutki Banner
                      </button>
                    )}
                  </div>
                </div>
                {resolveEffectiveTournamentBannerUrl(activeTournament, bannerUrlInput) && (
                  <div className="overflow-hidden rounded-md border border-slate-800 bg-black">
                    <img
                      src={resolveEffectiveTournamentBannerUrl(activeTournament, bannerUrlInput)}
                      alt={`${activeTournament.name} banner`}
                      className="h-24 w-full object-cover"
                    />
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={bannerUrlInput}
                    onChange={(e) => setBannerUrlInput(e.target.value)}
                    placeholder="Paste banner https:// URL or upload..."
                    className="min-h-[34px] min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingBanner}
                    onClick={() => void handleSaveTournamentBanner(bannerUrlInput)}
                    className="min-h-[34px] rounded-md bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    {savingBanner ? '...' : 'Save'}
                  </button>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Volume2 className="h-3.5 w-3.5 text-orange-400" />
                      No-Ball Siren Sound
                    </span>
                    <p className="text-[10px] text-slate-400">
                      Loud siren plays on Big Screen on No-Ball. Upload MP3/WAV/OGG to customize.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => previewNoBallSirenSound(noBallSoundInput)}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-orange-400/45 bg-orange-500/15 px-2 text-[11px] font-bold text-orange-200 hover:bg-orange-500/25"
                    >
                      <Play className="h-3 w-3" />
                      Test Siren
                    </button>
                    <label
                      className={`inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 text-[11px] font-bold text-sky-300 hover:border-sky-400 ${
                        noBallUploadProgress !== null ? 'pointer-events-none opacity-60' : ''
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      {noBallUploadProgress !== null ? `${noBallUploadProgress}%` : 'Upload'}
                      <input
                        type="file"
                        accept={ACCEPTED_SOUND_FILE_INPUT}
                        disabled={noBallUploadProgress !== null}
                        onChange={(ev) => void handleUploadNoBallSoundFile(ev)}
                        className="sr-only"
                      />
                    </label>
                    {noBallSoundInput && (
                      <button
                        type="button"
                        disabled={savingNoBallSound}
                        onClick={() => void handleSaveNoBallSound('')}
                        className="min-h-[28px] rounded-md border border-slate-700 px-2 text-[11px] font-semibold text-slate-400 hover:text-red-300"
                      >
                        Default
                      </button>
                    )}
                  </div>
                </div>
                {noBallFeedback && (
                  <p className="text-[11px] font-semibold text-emerald-300">{noBallFeedback}</p>
                )}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={noBallSoundInput}
                    onChange={(e) => setNoBallSoundInput(e.target.value)}
                    placeholder="Default: Built-in Stadium Siren + No Ball (or paste audio URL)"
                    className="min-h-[34px] min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingNoBallSound}
                    onClick={() => void handleSaveNoBallSound(noBallSoundInput)}
                    className="min-h-[34px] rounded-md bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    {savingNoBallSound ? '...' : 'Save'}
                  </button>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Film className="h-3.5 w-3.5 text-amber-400" />
                      Screen Transition Stinger
                    </span>
                    <p className="text-[10px] text-slate-400">
                      Full-screen wipe on every screen change. Upload MP4/WebM/MOV or use built-in.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label
                      className={`inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 text-[11px] font-bold text-sky-300 hover:border-sky-400 ${
                        transitionUploadProgress !== null ? 'pointer-events-none opacity-60' : ''
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      {transitionUploadProgress !== null
                        ? `${transitionUploadProgress}%`
                        : 'Upload Video'}
                      <input
                        type="file"
                        accept={ACCEPTED_TRANSITION_VIDEO_INPUT}
                        disabled={transitionUploadProgress !== null}
                        onChange={(ev) => void handleUploadTransitionVideoFile(ev)}
                        className="sr-only"
                      />
                    </label>
                    {transitionVideoInput && (
                      <button
                        type="button"
                        disabled={savingTransitionVideo}
                        onClick={() => void handleSaveTransitionVideo('')}
                        className="min-h-[28px] rounded-md border border-slate-700 px-2 text-[11px] font-semibold text-slate-400 hover:text-red-300"
                      >
                        Built-in
                      </button>
                    )}
                  </div>
                </div>
                {transitionUploadProgress !== null && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-150"
                      style={{ width: `${transitionUploadProgress}%` }}
                    />
                  </div>
                )}
                {transitionVideoInput && (
                  <div className="overflow-hidden rounded-md border border-slate-800 bg-black">
                    <video
                      src={transitionVideoInput}
                      controls
                      muted
                      playsInline
                      className="h-24 w-full object-cover"
                    />
                  </div>
                )}
                {transitionFeedback && (
                  <p className="text-[11px] font-semibold text-emerald-300">{transitionFeedback}</p>
                )}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={transitionVideoInput}
                    onChange={(e) => setTransitionVideoInput(e.target.value)}
                    placeholder="Default: Built-in Stadium Wipe (or paste MP4/WebM URL)"
                    className="min-h-[34px] min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingTransitionVideo}
                    onClick={() => void handleSaveTransitionVideo(transitionVideoInput)}
                    className="min-h-[34px] rounded-md bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    {savingTransitionVideo ? '...' : 'Save'}
                  </button>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Film className="h-3.5 w-3.5 text-rose-400" />
                      Stadium Ads &amp; Media (Admin Only)
                    </span>
                    <p className="text-[10px] text-slate-400">
                      MP4, M4V, MOV, WebM, GIF, Lottie JSON, PNG, JPG, WebP
                    </p>
                  </div>
                  <label
                    className={`inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-md bg-rose-500 px-2.5 text-[11px] font-bold text-white transition hover:bg-rose-400 ${
                      adUploadProgress !== null ? 'pointer-events-none opacity-60' : ''
                    }`}
                  >
                    <Upload className="h-3 w-3" />
                    {adUploadProgress !== null ? `Uploading ${adUploadProgress}%` : 'Upload Ad'}
                    <input
                      type="file"
                      accept={ACCEPTED_AD_FILE_INPUT}
                      disabled={adUploadProgress !== null}
                      onChange={(ev) => void handleUploadAdFile(ev)}
                      className="sr-only"
                    />
                  </label>
                </div>

                <input
                  type="text"
                  value={adTitleInput}
                  onChange={(e) => setAdTitleInput(e.target.value)}
                  placeholder="Optional ad name before selecting file..."
                  className="min-h-[34px] w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 text-[11px] text-white placeholder-slate-500 focus:border-rose-400 focus:outline-none"
                />

                {adUploadProgress !== null && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-300">
                      <span>Uploading to Backend Storage...</span>
                      <span className="font-mono-num text-amber-300">{adUploadProgress}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-150"
                        style={{ width: `${adUploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {adUploadSuccess && (
                  <div className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{adUploadSuccess}</span>
                  </div>
                )}

                {adError && (
                  <div className="rounded-md border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-200">
                    {adError}
                  </div>
                )}

                {adMediaList.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    No ads uploaded yet. Uploaded files appear in Push Ad on every LED controller.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                    {adMediaList.map((ad) => {
                      const isEditing = editingAdId === ad.id;
                      const isBusy = busyAdId === ad.id;
                      return (
                        <div
                          key={ad.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            {ad.media_type === 'video' ? (
                              <Film className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                            ) : ad.media_type === 'animation' ? (
                              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            ) : (
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            )}

                            {isEditing ? (
                              <div className="flex min-w-0 flex-1 items-center gap-1">
                                <input
                                  type="text"
                                  value={editingAdTitle}
                                  onChange={(e) => setEditingAdTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveRenameAd(ad.id);
                                    } else if (e.key === 'Escape') {
                                      setEditingAdId(null);
                                    }
                                  }}
                                  className="min-h-[26px] min-w-0 flex-1 rounded border border-amber-400 bg-slate-950 px-1.5 text-[11px] text-white focus:outline-none"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleSaveRenameAd(ad.id)}
                                  className="inline-flex h-6 items-center rounded bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingAdId(null)}
                                  className="inline-flex h-6 items-center rounded border border-slate-700 px-1.5 text-[10px] text-slate-300"
                                >
                                  Esc
                                </button>
                              </div>
                            ) : (
                              <div className="min-w-0">
                                <p className="truncate text-[11px] font-semibold text-white">
                                  {ad.title}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {ad.media_type.toUpperCase()} · {formatAdFileSize(ad.file_size_bytes)}
                                </p>
                              </div>
                            )}
                          </div>

                          {!isEditing && (
                            <div className="flex shrink-0 items-center gap-1">
                              {activeAd?.id === ad.id && onCancelAd ? (
                                <button
                                  type="button"
                                  disabled={cancellingAd}
                                  onClick={onCancelAd}
                                  title="Stop playing ad on LED screen"
                                  className="inline-flex h-6 items-center gap-1 rounded bg-rose-500 px-2 text-[10px] font-extrabold text-white hover:bg-rose-400 disabled:opacity-60"
                                >
                                  <Square className="h-2.5 w-2.5 fill-current" />
                                  Stop
                                </button>
                              ) : (
                                activeTournament && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyAdId(ad.id);
                                      setAdError(null);
                                      try {
                                        const targetMatchId =
                                          matches.find(
                                            (m) => m.status === 'live' || m.status === 'innings_break'
                                          )?.id ||
                                          matches[0]?.id ||
                                          null;
                                        const { nextRules } = await pushAdTakeover({
                                          tournamentId: activeTournament.id,
                                          matchId: targetMatchId,
                                          ad,
                                          rulesJson: activeTournament.rules_json,
                                        });
                                        if (nextRules) {
                                          setTournaments((prev) =>
                                            prev.map((t) =>
                                              t.id === activeTournament.id
                                                ? { ...t, rules_json: nextRules }
                                                : t
                                            )
                                          );
                                        }
                                      } catch (err) {
                                        setAdError(
                                          err instanceof Error
                                            ? err.message
                                            : 'Failed to push advertisement.'
                                        );
                                      } finally {
                                        setBusyAdId(null);
                                      }
                                    }}
                                    title="Show advertisement on LED screen now"
                                    className="inline-flex h-6 items-center gap-1 rounded bg-amber-400 px-2 text-[10px] font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
                                  >
                                    <Play className="h-2.5 w-2.5 fill-current" />
                                    Show
                                  </button>
                                )
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingAdId(ad.id);
                                  setEditingAdTitle(ad.title);
                                }}
                                title="Rename advertisement"
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-amber-300"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteAd(ad)}
                                title="Delete advertisement"
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-red-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isAdmin && (
              knockoutProgress && !knockoutProgress.canAddOrRemoveTeams ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2.5 text-xs text-amber-200">
                  <p className="inline-flex items-center gap-1.5 font-bold">
                    <Lock className="h-3.5 w-3.5" />
                    Round 1 Locked — No New Team Entry
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    All {enrolledTeams.length} knockout teams are locked before Round 2.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleEnrollTeam} className="space-y-2">
                  <label className="block text-xs font-medium text-slate-300">
                    {isKnockout
                      ? 'Rolling Round 1 Entry (Start with 2+, add as teams arrive)'
                      : 'Enroll Team in Tournament'}
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={teamToEnroll}
                      onChange={(e) => setTeamToEnroll(e.target.value)}
                      className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value="">Select team...</option>
                      {availableTeamsToEnroll.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.short_code})
                        </option>
                      ))}
                    </select>
                    {!isKnockout && (
                      <input
                        type="text"
                        value={enrollGroup}
                        onChange={(e) => setEnrollGroup(e.target.value)}
                        placeholder="Group A"
                        className="min-h-[40px] w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    )}
                    <button
                      type="submit"
                      disabled={!teamToEnroll}
                      className="min-h-[40px] rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-40"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )
            )}

            <div className="divide-y divide-slate-800/80 border-t border-slate-800 pt-2">
              {enrolledTeams.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">
                  No teams enrolled yet. Create teams in the Teams tab and enroll them here.
                </p>
              ) : (
                enrolledTeams.map((et) => {
                  const koTeam = knockoutProgress?.teamStatusById[et.team_id];
                  const canRemove =
                    isAdmin && (!knockoutProgress || knockoutProgress.canAddOrRemoveTeams);
                  return (
                    <div key={et.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <TeamCrest
                          name={et.team.name}
                          shortCode={et.team.short_code}
                          logoUrl={et.team.logo_url}
                          primaryColor={et.team.primary_color}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">{et.team.name}</p>
                          <p className="text-[11px] text-slate-400">
                            {isKnockout && koTeam ? (
                              <span
                                className={
                                  koTeam.status === 'qualified' || koTeam.status === 'bye'
                                    ? 'font-bold text-emerald-300'
                                    : koTeam.status === 'eliminated'
                                      ? 'font-bold text-red-300'
                                      : koTeam.status === 'champion'
                                        ? 'font-bold text-amber-300'
                                        : 'text-slate-400'
                                }
                              >
                                {koTeam.statusLabel}
                              </span>
                            ) : (
                              et.group_name
                            )}
                          </p>
                        </div>
                      </div>
                      {canRemove && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveEnrolledTeam(activeTournament.id, et.team_id)}
                          className="p-1.5 text-slate-500 hover:text-red-400"
                          aria-label={`Remove ${et.team.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Right: Fixtures & Schedule */}
          <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-1">
                {(['all', 'scheduled', 'live', 'completed'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setMatchFilter(tab)}
                    className={`min-h-[34px] rounded-md px-3 text-xs font-semibold capitalize transition ${
                      matchFilter === tab
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canCreateMatch && activeTournament && (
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
                          onClick={() => handleUpdateBackendLedConfig(opt.id, ledScale)}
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
                          onClick={() => handleUpdateBackendLedConfig(ledScreenType, opt.id, ledSoundEnabled)}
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
                    <div className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2">
                      <button
                        type="button"
                        onClick={() => {
                          const nextSound = !ledSoundEnabled;
                          const nextVol = nextSound && ledSoundVolume === 0 ? 40 : ledSoundVolume;
                          handleUpdateBackendLedConfig(ledScreenType, ledScale, nextSound, nextVol);
                        }}
                        className={`inline-flex items-center gap-1 text-[11px] font-bold transition ${
                          ledSoundEnabled && ledSoundVolume > 0
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }`}
                        title="Mute / Unmute continuous stadium crowd background loop"
                      >
                        {ledSoundEnabled && ledSoundVolume > 0 ? (
                          <Volume2 className="h-3.5 w-3.5" />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5" />
                        )}
                        {ledSoundEnabled && ledSoundVolume > 0 ? 'Crowd' : 'Crowd Off'}
                      </button>
                      <input
                        type="range"
                        aria-label="Stadium crowd background volume"
                        min={0}
                        max={100}
                        step={5}
                        value={ledSoundEnabled ? ledSoundVolume : 0}
                        onChange={(e) => {
                          const nextVol = Number(e.target.value);
                          handleUpdateBackendLedConfig(
                            ledScreenType,
                            ledScale,
                            nextVol > 0,
                            nextVol
                          );
                        }}
                        className="h-1.5 w-16 cursor-pointer accent-amber-400"
                      />
                      <span className="w-7 text-right font-mono-num text-[10px] font-bold text-slate-300">
                        {ledSoundEnabled ? `${ledSoundVolume}%` : '0%'}
                      </span>
                    </div>
                    <div className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2">
                      <button
                        type="button"
                        onClick={() => {
                          const nextSfx = !ledSfxEnabled;
                          const nextSfxVol = nextSfx && ledSfxVolume === 0 ? 85 : ledSfxVolume;
                          handleUpdateBackendLedConfig(
                            ledScreenType,
                            ledScale,
                            ledSoundEnabled,
                            ledSoundVolume,
                            nextSfx,
                            nextSfxVol
                          );
                        }}
                        className={`inline-flex items-center gap-1 text-[11px] font-bold transition ${
                          ledSfxEnabled && ledSfxVolume > 0
                            ? 'text-sky-300'
                            : 'text-slate-400'
                        }`}
                        title="Mute / Unmute 4/6/W, No-Ball siren, transitions & soundboard SFX"
                      >
                        {ledSfxEnabled && ledSfxVolume > 0 ? (
                          <Volume2 className="h-3.5 w-3.5" />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5" />
                        )}
                        {ledSfxEnabled && ledSfxVolume > 0 ? 'SFX' : 'SFX Off'}
                      </button>
                      <input
                        type="range"
                        aria-label="Sound effects and siren volume"
                        min={0}
                        max={100}
                        step={5}
                        value={ledSfxEnabled ? ledSfxVolume : 0}
                        onChange={(e) => {
                          const nextSfxVol = Number(e.target.value);
                          handleUpdateBackendLedConfig(
                            ledScreenType,
                            ledScale,
                            ledSoundEnabled,
                            ledSoundVolume,
                            nextSfxVol > 0,
                            nextSfxVol
                          );
                        }}
                        className="h-1.5 w-16 cursor-pointer accent-sky-400"
                      />
                      <span className="w-7 text-right font-mono-num text-[10px] font-bold text-slate-300">
                        {ledSfxEnabled ? `${ledSfxVolume}%` : '0%'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={castingHomeBusy}
                      onClick={() => void handleToggleHomeBannerCast()}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                        ledHomeBannerCast
                          ? 'bg-amber-400 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.35)] hover:bg-amber-300'
                          : 'border border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                      }`}
                    >
                      <Home className="h-3.5 w-3.5" />
                      {castingHomeBusy
                        ? 'Switching...'
                        : ledHomeBannerCast
                          ? 'Home Banner Live'
                          : 'Home Screen'}
                    </button>
                    <button
                      type="button"
                      disabled={countdownBusy}
                      onClick={() => void handleToggleCountdownCast()}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                        ledCountdownCast
                          ? 'bg-emerald-400 text-slate-950 shadow-[0_0_16px_rgba(52,211,153,0.35)] hover:bg-emerald-300'
                          : 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                    >
                      <Timer className="h-3.5 w-3.5" />
                      {countdownBusy
                        ? 'Starting...'
                        : ledCountdownCast
                          ? 'Stop Countdown'
                          : '10→1 Countdown'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const castUrl = buildTournamentCastUrl(
                          activeTournament.id,
                          ledScreenType,
                          ledScale
                        );
                        const markCopied = () => {
                          setCopiedCastLink(true);
                          window.setTimeout(() => setCopiedCastLink(false), 1800);
                        };
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(castUrl).then(markCopied).catch(() => {
                            const ta = document.createElement('textarea');
                            ta.value = castUrl;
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
                          ta.value = castUrl;
                          ta.style.position = 'fixed';
                          ta.style.opacity = '0';
                          document.body.appendChild(ta);
                          ta.select();
                          document.execCommand('copy');
                          document.body.removeChild(ta);
                          markCopied();
                        }
                      }}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-[11px] font-semibold text-slate-200 hover:text-white"
                    >
                      {copiedCastLink ? (
                        <Check className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedCastLink ? 'Cast Copied' : 'Copy Cast Link'}
                    </button>
                    <a
                      href={buildTournamentCastUrl(activeTournament.id, ledScreenType, ledScale)}
                      target={UNIVERSAL_CAST_WINDOW_NAME}
                      onClick={() => {
                        if (!canCreateMatch) return;
                        const targetMatchId =
                          matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
                          matches[0]?.id ||
                          null;
                        void cancelAdTakeover({
                          tournamentId: activeTournament.id,
                          matchId: targetMatchId,
                          rulesJson: activeTournament.rules_json,
                        })
                          .then(({ nextRules }) => {
                            if (nextRules) {
                              setTournaments((prev) =>
                                prev.map((t) =>
                                  t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
                                )
                              );
                            }
                          })
                          .catch(() => {});
                      }}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-sky-400 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-sky-300 whitespace-nowrap"
                    >
                      <Cast className="h-3.5 w-3.5" />
                      Universal Cast
                    </a>
                    {canCreateMatch && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowYouTubeModal(true)}
                          className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition whitespace-nowrap ${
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
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-400/15 px-2.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-400/25 whitespace-nowrap"
                        >
                          <Music2 className="h-3.5 w-3.5" />
                          Sounds
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={castingStatusBusy}
                      onClick={async () => {
                        const targetMatchId =
                          matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
                          matches[0]?.id;
                        setCastingStatusBusy(true);
                        setError(null);
                        try {
                          if (ledStatusCast) {
                            const { nextRules } = await cancelStatusCast({
                              tournamentId: activeTournament.id,
                              matchId: targetMatchId,
                              rulesJson: activeTournament.rules_json,
                            });
                            setLedStatusCast(false);
                            if (nextRules) {
                              setTournaments((prev) =>
                                prev.map((t) =>
                                  t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
                                )
                              );
                            }
                          } else {
                            const { nextRules } = await triggerStatusCast({
                              tournamentId: activeTournament.id,
                              matchId: targetMatchId,
                              rulesJson: activeTournament.rules_json,
                            });
                            setLedStatusCast(true);
                            setLedHomeBannerCast(false);
                            if (nextRules) {
                              setTournaments((prev) =>
                                prev.map((t) =>
                                  t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
                                )
                              );
                            }
                          }
                        } catch (err) {
                          setError(
                            err instanceof Error ? err.message : 'Unable to toggle Status cast.'
                          );
                        } finally {
                          setCastingStatusBusy(false);
                        }
                      }}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                        ledStatusCast
                          ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                          : 'border border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                      }`}
                    >
                      {ledStatusCast ? (
                        <Square className="h-2.5 w-2.5 fill-current" />
                      ) : (
                        <BarChart3 className="h-3.5 w-3.5" />
                      )}
                      {castingStatusBusy
                        ? 'Updating...'
                        : ledStatusCast
                          ? 'Cancel Status'
                          : 'Cast Status'}
                    </button>
                    {finalistsReveal && (
                      <button
                        type="button"
                        disabled={dismissingOverlay === 'finalists'}
                        onClick={async () => {
                          const targetMatchId =
                            matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
                            matches[0]?.id;
                          setDismissingOverlay('finalists');
                          try {
                            const { nextRules } = await dismissFinalistsReveal({
                              tournamentId: activeTournament.id,
                              matchId: targetMatchId,
                              rulesJson: activeTournament.rules_json,
                            });
                            setFinalistsReveal(null);
                            if (nextRules) {
                              setTournaments((prev) =>
                                prev.map((t) =>
                                  t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
                                )
                              );
                            }
                          } finally {
                            setDismissingOverlay(null);
                          }
                        }}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60 whitespace-nowrap"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        {dismissingOverlay === 'finalists' ? 'Hiding...' : 'Hide Finalists'}
                      </button>
                    )}
                    {championCelebration && (
                      <button
                        type="button"
                        disabled={dismissingOverlay === 'champion'}
                        onClick={async () => {
                          const targetMatchId =
                            matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
                            matches[0]?.id;
                          setDismissingOverlay('champion');
                          try {
                            const { nextRules } = await dismissChampionCelebration({
                              tournamentId: activeTournament.id,
                              matchId: targetMatchId,
                              rulesJson: activeTournament.rules_json,
                            });
                            setChampionCelebration(null);
                            if (nextRules) {
                              setTournaments((prev) =>
                                prev.map((t) =>
                                  t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
                                )
                              );
                            }
                          } finally {
                            setDismissingOverlay(null);
                          }
                        }}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-[11px] font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-60 whitespace-nowrap"
                      >
                        <Trophy className="h-3.5 w-3.5" />
                        {dismissingOverlay === 'champion' ? 'Stopping...' : 'End Celebration'}
                      </button>
                    )}
                    {onOpenPushAd && (
                      <button
                        type="button"
                        onClick={onOpenPushAd}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/15 px-2.5 text-[11px] font-extrabold text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                      >
                        <Megaphone className="h-3.5 w-3.5" />
                        Push Ad
                      </button>
                    )}
                    {activeAd && onCancelAd && (
                      <button
                        type="button"
                        disabled={cancellingAd}
                        onClick={onCancelAd}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-rose-500 px-2.5 text-[11px] font-extrabold text-white hover:bg-rose-400 disabled:opacity-60 whitespace-nowrap"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        {cancellingAd ? 'Stopping...' : `Cancel Ad (${activeAd.title})`}
                      </button>
                    )}
                  </div>
                )}

                {canCreateMatch && (
                  <button
                    type="button"
                    onClick={() => setShowNewMatch((v) => !v)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 whitespace-nowrap"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    {showNewMatch ? 'Cancel' : 'Create Fixture'}
                  </button>
                )}
              </div>
            </div>

            {showNewMatch && canCreateMatch && (
              <form
                onSubmit={handleCreateFixture}
                className="grid gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-3"
              >
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Team A</label>
                  <select
                    required
                    value={mTeamAId}
                    onChange={(e) => setMTeamAId(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">Select Team A</option>
                    {enrolledTeams.map((et) => (
                      <option key={et.team_id} value={et.team_id}>
                        {et.team.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Team B</label>
                  <select
                    required
                    value={mTeamBId}
                    onChange={(e) => setMTeamBId(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">Select Team B</option>
                    {enrolledTeams
                      .filter((et) => et.team_id !== mTeamAId)
                      .map((et) => (
                        <option key={et.team_id} value={et.team_id}>
                          {et.team.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Stage</label>
                  <select
                    value={mStage}
                    onChange={(e) => setMStage(e.target.value as MatchStage)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="league">League</option>
                    <option value="quarter_final">Quarter Final</option>
                    <option value="semi_final">Semi Final</option>
                    <option value="final">Final</option>
                    <option value="friendly">Friendly</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Match #</label>
                  <input
                    type="number"
                    min={1}
                    value={mNumber}
                    onChange={(e) => setMNumber(Number(e.target.value))}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Overs</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={mOvers}
                    onChange={(e) => setMOvers(Number(e.target.value))}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Max / Bowler
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={mMaxBowler}
                    onChange={(e) => setMMaxBowler(Number(e.target.value))}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white font-mono-num"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-300">Venue</label>
                  <input
                    type="text"
                    value={mVenue}
                    onChange={(e) => setMVenue(e.target.value)}
                    placeholder="Main Village Ground"
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Match Date
                  </label>
                  <input
                    type="date"
                    value={mScheduledAt}
                    onChange={(e) => setMScheduledAt(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white [color-scheme:dark] [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:brightness-0 [&::-webkit-calendar-picker-indicator]:invert [&::-webkit-calendar-picker-indicator]:opacity-100"
                  />
                </div>

                <div className="flex justify-end sm:col-span-3">
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                  >
                    Save Match Fixture
                  </button>
                </div>
              </form>
            )}

            {!isKnockout && activeTournament && canCreateMatch && (
              <div
                ref={wheelSectionRef}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 p-4"
              >
                <div>
                  <p className="font-display text-xs font-black uppercase tracking-wider text-slate-300">
                    League Mode · Points Table Active
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Want to pair advancing winners (like Semi-Finals &amp; Final) with the Knockout Lottery Wheel?
                  </p>
                </div>
                <button
                  type="button"
                  disabled={switchingMode}
                  onClick={() => void handleSwitchFormatMode('knockout')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                >
                  <Dices className="h-3.5 w-3.5" />
                  {switchingMode ? 'Enabling...' : 'Enable Knockout Lottery Wheel'}
                </button>
              </div>
            )}

            {isKnockout && knockoutProgress && (
              <div
                ref={wheelSectionRef}
                className="space-y-3 rounded-xl border border-amber-400/30 bg-slate-950/75 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-display text-xs font-black uppercase tracking-wider text-amber-400">
                      Knockout Mode · No Points Table
                    </p>
                    <p className="mt-0.5 text-xs text-slate-300">
                      {!knockoutProgress.state.round1Locked
                        ? `Round 1 Manual Pairing Open (${enrolledTeams.length} teams enrolled, ${knockoutProgress.unpairedRound1TeamIds.length} unpaired)`
                        : knockoutProgress.championTeamId
                          ? `Champion Crowned: ${enrolledTeamsById[knockoutProgress.championTeamId]?.name ?? 'Winner'}`
                          : knockoutProgress.isFinalAutoPair
                            ? 'Finalists Ready — 2 teams -> Auto Final Match (No Wheel)'
                            : knockoutProgress.nextDrawPlan
                              ? `Next: ${knockoutProgress.nextDrawPlan.roundName} — ${knockoutProgress.nextDrawPlan.teamCount} teams -> ${knockoutProgress.nextDrawPlan.matchesCount} match${knockoutProgress.nextDrawPlan.matchesCount === 1 ? '' : 'es'}${knockoutProgress.nextDrawPlan.byesCount > 0 ? ` + ${knockoutProgress.nextDrawPlan.byesCount} Lucky Bye${knockoutProgress.nextDrawPlan.byesCount === 1 ? '' : 's'}` : ''}`
                              : 'Knockout bracket in progress'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canCreateMatch &&
                      !knockoutProgress.state.round1Locked &&
                      knockoutProgress.rounds.length <= 1 &&
                      !knockoutProgress.state.activeWheelDraw && (
                        <button
                          type="button"
                          disabled={switchingMode}
                          onClick={() => void handleSwitchFormatMode('league')}
                          className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-300 hover:text-white disabled:opacity-50"
                        >
                          Switch to League
                        </button>
                      )}
                    <a
                      href={buildTournamentCastUrl(activeTournament.id, ledScreenType, ledScale)}
                      target={UNIVERSAL_CAST_WINDOW_NAME}
                      onClick={() => {
                        if (!canCreateMatch) return;
                        void cancelAdTakeover({
                          tournamentId: activeTournament.id,
                          matchId:
                            matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
                            matches[0]?.id ||
                            null,
                          rulesJson: activeTournament.rules_json,
                        }).catch(() => {});
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      Universal Cast
                    </a>
                    {canCreateMatch &&
                      !knockoutProgress.championTeamId &&
                      (knockoutProgress.isFinalAutoPair ? (
                        <button
                          type="button"
                          disabled={creatingFinalMatch}
                          onClick={() => void handleCreateFinalMatch()}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60"
                        >
                          <Trophy className="h-3.5 w-3.5" />
                          {creatingFinalMatch
                            ? 'Scheduling Final...'
                            : 'Create Final Match & Show Finalists'}
                        </button>
                      ) : (
                        !matches.some((m) => m.stage === 'final') && (
                          <button
                            type="button"
                            disabled={!knockoutProgress.canStartNextDraw || openingWheel}
                            onClick={() => void handleOpenWheel()}
                            title={
                              knockoutProgress.canStartNextDraw
                                ? 'Open and spin the live Knockout Lottery Wheel'
                                : knockoutProgress.nextDrawReason || 'Complete current round matches first'
                            }
                            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-extrabold transition ${
                              knockoutProgress.canStartNextDraw
                                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                                : 'cursor-not-allowed border border-slate-700 bg-slate-900 text-slate-400'
                            }`}
                          >
                            <Dices className="h-3.5 w-3.5" />
                            {openingWheel
                              ? 'Opening Wheel...'
                              : knockoutProgress.state.activeWheelDraw &&
                                  knockoutProgress.state.activeWheelDraw.status !== 'completed' &&
                                  knockoutProgress.state.activeWheelDraw.stage !== 'final'
                                ? 'Resume Lottery Wheel'
                                : !knockoutProgress.state.round1Locked
                                  ? knockoutProgress.nextDrawPlan
                                    ? `Lock R1 & Spin ${knockoutProgress.nextDrawPlan.roundName} Wheel`
                                    : 'Lock R1 & Spin Round 2 Wheel'
                                  : `Spin ${knockoutProgress.nextDrawPlan?.roundName ?? 'Next Round'} Wheel`}
                          </button>
                        )
                      ))}
                  </div>
                </div>

                {(() => {
                  const scheduledFinal = matches.find(
                    (m) => m.stage === 'final' && (m.status === 'scheduled' || m.status === 'toss' || m.status === 'live')
                  );
                  if (!scheduledFinal) return null;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs">
                      <span className="font-bold text-amber-200">
                        Final Match Auto-Scheduled: {scheduledFinal.team_a.name} vs{' '}
                        {scheduledFinal.team_b.name}
                      </span>
                      {canCreateMatch &&
                        (scheduledFinal.status === 'scheduled' || scheduledFinal.status === 'toss') && (
                          <button
                            type="button"
                            onClick={() => onOpenMatchSetup(scheduledFinal)}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-amber-400 px-2.5 text-[11px] font-extrabold text-slate-950 hover:bg-amber-300"
                          >
                            <Play className="h-3 w-3" />
                            Start Final Setup
                          </button>
                        )}
                    </div>
                  );
                })()}

                {!knockoutProgress.canStartNextDraw && knockoutProgress.nextDrawReason && (
                  <p className="text-[11px] font-medium text-amber-200/80">
                    {knockoutProgress.nextDrawReason}
                  </p>
                )}

                {canCreateMatch &&
                  !knockoutProgress.state.round1Locked &&
                  knockoutProgress.unpairedRound1TeamIds.length >= 2 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                      <p className="text-[11px] text-slate-300">
                        Unpaired Round 1 teams:{' '}
                        <span className="font-semibold text-white">
                          {knockoutProgress.unpairedRound1TeamIds
                            .map((id) => enrolledTeamsById[id]?.short_code || 'Team')
                            .join(', ')}
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setMTeamAId(knockoutProgress.unpairedRound1TeamIds[0]);
                          setMTeamBId(knockoutProgress.unpairedRound1TeamIds[1]);
                          setMStage('league');
                          setShowNewMatch(true);
                        }}
                        className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-400/20"
                      >
                        Pair Next 2 Teams in Round 1
                      </button>
                    </div>
                  )}
              </div>
            )}

            {isKnockout &&
              knockoutProgress?.state.activeWheelDraw &&
              knockoutProgress.state.activeWheelDraw.stage !== 'final' && (
                <KnockoutLotteryWheel
                  tournamentId={activeTournament.id}
                  tournamentName={activeTournament.name}
                  draw={knockoutProgress.state.activeWheelDraw}
                  teamsById={enrolledTeamsById}
                  interactive={canCreateMatch}
                  onSpinPick={handleSpinWheelPick}
                  onAutoCompleteRound={handleAutoCompleteWheel}
                  onClose={handleCloseWheel}
                />
              )}

            {isAdmin && lockedMatchesCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-100">
                <span>
                  {lockedMatchesCount} match{lockedMatchesCount === 1 ? ' is' : 'es are'} locked to a
                  specific creator/admin account and cannot be scored by other Scorer logins yet.
                </span>
                <button
                  type="button"
                  onClick={() => void handleUnlockAllMatches()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-amber-400 px-3 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  Unlock All for Scorers
                </button>
              </div>
            )}

            {filteredMatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                No matches found in this filter. Enroll at least 2 teams and create a fixture.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {filteredMatches.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs text-slate-400">
                        Match <span className="font-mono-num">{m.match_number}</span> ·{' '}
                        {m.stage.replace('_', ' ')} · {m.overs_per_innings} Overs ·{' '}
                        <span
                          className={
                            m.status === 'live'
                              ? 'font-semibold text-amber-400'
                              : m.status === 'completed'
                                ? 'text-slate-300'
                                : 'text-sky-300'
                          }
                        >
                          {m.status.replace('_', ' ')}
                        </span>
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-sm font-bold text-white">
                        <span className="inline-flex items-center gap-2">
                          <TeamCrest
                            name={m.team_a.name}
                            shortCode={m.team_a.short_code}
                            logoUrl={m.team_a.logo_url}
                            primaryColor={m.team_a.primary_color}
                            size="sm"
                          />
                          {m.team_a.name}
                        </span>
                        <span className="text-xs font-normal text-slate-500">vs</span>
                        <span className="inline-flex items-center gap-2">
                          <TeamCrest
                            name={m.team_b.name}
                            shortCode={m.team_b.short_code}
                            logoUrl={m.team_b.logo_url}
                            primaryColor={m.team_b.primary_color}
                            size="sm"
                          />
                          {m.team_b.name}
                        </span>
                      </div>
                      {m.result_summary && (
                        <p className="text-xs font-medium text-amber-300">{m.result_summary}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isAdmin && m.scorer_id && (
                        <button
                          type="button"
                          onClick={() => void handleUnlockSingleMatch(m.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-400/20 whitespace-nowrap"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Unlock Scorers
                        </button>
                      )}
                      {canCreateMatch && (
                        <button
                          type="button"
                          onClick={() => setRemoteMatch(m)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20 whitespace-nowrap"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          LED Remote
                        </button>
                      )}
                      <a
                        href={buildTournamentCastUrl(activeTournament.id, ledScreenType, ledScale)}
                        target={UNIVERSAL_CAST_WINDOW_NAME}
                        onClick={() => {
                          if (!canCreateMatch) return;
                          setLedHomeBannerCast(false);
                          void pinMatchToTournamentCast({
                            tournamentId: activeTournament.id,
                            matchId: m.id,
                            rulesJson: activeTournament.rules_json,
                            config: {
                              screenType: ledScreenType,
                              scale: ledScale,
                              soundEnabled: ledSoundEnabled,
                              soundVolume: ledSoundVolume,
                              sfxEnabled: ledSfxEnabled,
                              sfxVolume: ledSfxVolume,
                              layout: m.active_overlay_layout || 'tv',
                            },
                          })
                            .then(({ nextRules }) => {
                              if (nextRules) {
                                setTournaments((prev) =>
                                  prev.map((t) =>
                                    t.id === activeTournament.id ? { ...t, rules_json: nextRules } : t
                                  )
                                );
                              }
                            })
                            .catch(() => {});
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/20 whitespace-nowrap"
                      >
                        <Monitor className="h-3.5 w-3.5" />
                        Universal Cast
                      </a>
                      {canCreateMatch && (m.status === 'scheduled' || m.status === 'toss') && (
                        <button
                          type="button"
                          onClick={() => onOpenMatchSetup(m)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Match Setup
                        </button>
                      )}
                      {canCreateMatch && (m.status === 'live' || m.status === 'innings_break') && (
                        <button
                          type="button"
                          onClick={() => onScoreMatch(m.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3.5 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-400/25 whitespace-nowrap"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Score Live
                        </button>
                      )}
                      {isAdmin && m.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() =>
                            void deleteMatchFixture(m.id).then(loadTournamentDetails)
                          }
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:text-red-400"
                          aria-label={`Delete match ${m.match_number}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {isKnockout && (
            <div className="lg:col-span-12">
              <KnockoutBracketView
                tournament={activeTournament}
                enrolledTeams={enrolledTeams.map((et) => et.team)}
                matches={matches}
              />
            </div>
          )}
        </div>
      )}

      {deleteConfirmStep > 0 && activeTournament && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-tournament-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-xl border border-red-500/40 bg-[#0d1422] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-400">
                  <AlertTriangle className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">
                    Confirmation {deleteConfirmStep} of 2
                  </p>
                  <h2
                    id="delete-tournament-title"
                    className="font-display text-lg font-bold text-white"
                  >
                    {deleteConfirmStep === 1
                      ? 'Delete Tournament?'
                      : 'Final Delete Confirmation'}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingTournament}
                onClick={() => setDeleteConfirmStep(0)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
                aria-label="Close delete confirmation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteConfirmStep === 1 ? (
              <div className="mt-4 space-y-2 text-sm text-slate-300">
                <p>
                  Are you sure you want to delete{' '}
                  <span className="font-bold text-white">{activeTournament.name}</span>?
                </p>
                <p className="text-xs text-slate-400">
                  Currently enrolled: {enrolledTeams.length} teams · {matches.length} matches.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2 rounded-lg border border-red-500/30 bg-red-950/30 p-3.5 text-sm text-red-100">
                <p className="font-semibold">
                  Are you 100% sure you want to permanently erase{' '}
                  <span className="text-white">{activeTournament.name}</span>?
                </p>
                <p className="text-xs text-red-200/80">
                  All fixtures, live innings, ball-by-ball records, stats, and knockout brackets in
                  this tournament will be deleted forever. This cannot be undone.
                </p>
              </div>
            )}

            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                disabled={deletingTournament}
                onClick={() => setDeleteConfirmStep(0)}
                className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 disabled:opacity-50"
              >
                Cancel
              </button>
              {deleteConfirmStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setDeleteConfirmStep(2)}
                  className="min-h-[42px] rounded-lg bg-red-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-400"
                >
                  Yes, Continue
                </button>
              ) : (
                <button
                  type="button"
                  disabled={deletingTournament}
                  onClick={() => void handleConfirmDeleteTournament()}
                  className="min-h-[42px] rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-60"
                >
                  {deletingTournament ? 'Deleting...' : 'Delete Forever'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {canCreateMatch && remoteMatch && activeTournament && (
        <LedRemoteControl
          variant="modal"
          match={remoteMatch}
          tournament={activeTournament}
          teamA={remoteMatch.team_a}
          teamB={remoteMatch.team_b}
          onLayoutChanged={(nextLayout) => {
            setMatches((prev) =>
              prev.map((item) =>
                item.id === remoteMatch.id
                  ? { ...item, active_overlay_layout: nextLayout }
                  : item
              )
            );
            setRemoteMatch((prev) =>
              prev ? { ...prev, active_overlay_layout: nextLayout } : null
            );
          }}
          onTournamentRulesUpdated={(tId, nextRules) => {
            setTournaments((prev) =>
              prev.map((item) =>
                item.id === tId ? { ...item, rules_json: nextRules } : item
              )
            );
          }}
          onClose={() => setRemoteMatch(null)}
        />
      )}

      {canCreateMatch && activeTournament && (
        <>
          <YouTubeCastModal
            open={showYouTubeModal}
            tournamentId={activeTournament.id}
            matchId={
              matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
              matches[0]?.id ||
              null
            }
            rulesJson={activeTournament.rules_json}
            youtubeCast={youtubeCast}
            onYouTubeChanged={(nextYt, nextRules) => {
              setYoutubeCast(nextYt);
              if (nextYt) {
                setLedHomeBannerCast(false);
              }
              if (nextRules) {
                setTournaments((prev) =>
                  prev.map((item) =>
                    item.id === activeTournament.id ? { ...item, rules_json: nextRules } : item
                  )
                );
              }
            }}
            onClose={() => setShowYouTubeModal(false)}
          />
          <SoundboardPanel
            open={showSoundboardModal}
            tournamentId={activeTournament.id}
            matchId={
              matches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
              matches[0]?.id ||
              null
            }
            rulesJson={activeTournament.rules_json}
            customSounds={customSounds}
            volume={ledSfxEnabled ? ledSfxVolume : 0}
            onCustomSoundsChanged={(nextSounds, nextRules) => {
              setCustomSounds(nextSounds);
              if (nextRules) {
                setTournaments((prev) =>
                  prev.map((item) =>
                    item.id === activeTournament.id ? { ...item, rules_json: nextRules } : item
                  )
                );
              }
            }}
            onClose={() => setShowSoundboardModal(false)}
          />
        </>
      )}
    </div>
  );
}
