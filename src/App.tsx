import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Cast, Check, Copy, Dices, Megaphone, Monitor, Play, Radio, SlidersHorizontal, Square } from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { BatBallLoader } from './components/BatBallLoader';
import { ConnectionAndAuthView } from './components/ConnectionAndAuthView';
import { CastDisplayView, LedDisplayView, LedWheelDisplayView } from './components/LedDisplayView';
import { LedRemoteControl } from './components/LedRemoteControl';
import { LiveScoringView } from './components/LiveScoringView';
import { MatchSetupWizard } from './components/MatchSetupWizard';
import { PublicMatchCentreView } from './components/PublicMatchCentreView';
import { PushAdModal } from './components/PushAdModal';
import { TeamCrest } from './components/TeamCrest';
import { TeamsManagerView } from './components/TeamsManagerView';
import { TopNav, type AppRoute } from './components/TopNav';
import { TournamentStatsView } from './components/TournamentStatsView';
import { getSupabaseClient } from './lib/supabase';
import { cancelAdTakeover } from './services/adMediaService';
import {
  checkHasAnyAdmin,
  fetchCurrentProfile,
  listProfiles,
  verifySchemaReadiness,
  type SchemaVerificationResult,
} from './services/authService';
import { listMatchesByTournament, type MatchWithTeams } from './services/matchService';
import {
  buildTournamentCastUrl,
  parseActiveAdTakeover,
  parseTournamentLedConfig,
  pinMatchToTournamentCast,
  resolveTournamentCastMatchId,
  sanitizeHydratedAd,
  subscribeLedConfig,
  UNIVERSAL_CAST_WINDOW_NAME,
  type ActiveAdTakeover,
  type LedDisplayScale,
  type LedScreenType,
} from './services/publicDisplayService';
import { listTournaments } from './services/tournamentService';
import type { Profile, Tournament } from './types/database';

function parsePublicLocation(): {
  ledMatchId: string | null;
  ledWheelTournamentId: string | null;
  castTournamentId: string | null;
  screenType: LedScreenType;
  displayScale: LedDisplayScale;
  hasScreenParam: boolean;
  hasSizeParam: boolean;
  publicCentre: boolean;
  tournamentParam: string | null;
} {
  if (typeof window === 'undefined') {
    return {
      ledMatchId: null,
      ledWheelTournamentId: null,
      castTournamentId: null,
      screenType: 'p4',
      displayScale: 'normal',
      hasScreenParam: false,
      hasSizeParam: false,
      publicCentre: false,
      tournamentParam: null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const screenParam: LedScreenType = params.get('screen') === 'tv' ? 'tv' : 'p4';
  const scaleParam: LedDisplayScale = params.get('size') === 'xl' ? 'xl' : 'normal';
  const hasScreenParam = params.has('screen');
  const hasSizeParam = params.has('size');
  const queryCast = params.get('cast');
  if (queryCast) {
    return {
      ledMatchId: null,
      ledWheelTournamentId: null,
      castTournamentId: queryCast,
      screenType: screenParam,
      displayScale: scaleParam,
      hasScreenParam,
      hasSizeParam,
      publicCentre: false,
      tournamentParam: null,
    };
  }
  const queryWheel = params.get('wheel');
  if (queryWheel) {
    return {
      ledMatchId: null,
      ledWheelTournamentId: queryWheel,
      castTournamentId: null,
      screenType: screenParam,
      displayScale: scaleParam,
      hasScreenParam,
      hasSizeParam,
      publicCentre: false,
      tournamentParam: null,
    };
  }
  const queryLed = params.get('led') || params.get('overlay');
  if (queryLed) {
    return {
      ledMatchId: queryLed,
      ledWheelTournamentId: null,
      castTournamentId: null,
      screenType: screenParam,
      displayScale: scaleParam,
      hasScreenParam,
      hasSizeParam,
      publicCentre: false,
      tournamentParam: null,
    };
  }

  const pathMatch = window.location.pathname.match(/\/(?:led|overlay)\/([^/]+)\/?$/i);
  if (pathMatch?.[1]) {
    return {
      ledMatchId: decodeURIComponent(pathMatch[1]),
      ledWheelTournamentId: null,
      castTournamentId: null,
      screenType: screenParam,
      displayScale: scaleParam,
      hasScreenParam,
      hasSizeParam,
      publicCentre: false,
      tournamentParam: null,
    };
  }

  const publicParam = params.get('public');
  const isPublic =
    publicParam === '1' ||
    publicParam === 'true' ||
    /\/public\/?$/i.test(window.location.pathname);

  return {
    ledMatchId: null,
    ledWheelTournamentId: null,
    castTournamentId: null,
    screenType: screenParam,
    displayScale: scaleParam,
    hasScreenParam,
    hasSizeParam,
    publicCentre: isPublic,
    tournamentParam: params.get('t'),
  };
}

export default function App() {
  const initialPublic = parsePublicLocation();
  const [ledMatchId] = useState<string | null>(initialPublic.ledMatchId);
  const [ledWheelTournamentId] = useState<string | null>(
    initialPublic.ledWheelTournamentId
  );
  const [castTournamentId] = useState<string | null>(initialPublic.castTournamentId);
  const [ledScreenType] = useState<LedScreenType>(initialPublic.screenType);
  const [ledDisplayScale] = useState<LedDisplayScale>(initialPublic.displayScale);
  const [publicCentreMode, setPublicCentreMode] = useState<boolean>(initialPublic.publicCentre);

  const [route, setRoute] = useState<AppRoute>('matches');
  const [schemaStatus, setSchemaStatus] = useState<SchemaVerificationResult | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [allProfiles, setAllProfiles] = useState<Profile[]>([]);

  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(
    initialPublic.tournamentParam
  );
  const [setupMatch, setSetupMatch] = useState<MatchWithTeams | null>(null);
  const [scoringMatchId, setScoringMatchId] = useState<string | null>(null);
  const [inspectMatchId, setInspectMatchId] = useState<string | null>(null);
  const [remoteMatch, setRemoteMatch] = useState<MatchWithTeams | null>(null);
  const [copiedCastUrl, setCopiedCastUrl] = useState(false);
  const [focusWheelSignal, setFocusWheelSignal] = useState(0);
  const [globalActiveAd, setGlobalActiveAd] = useState<ActiveAdTakeover | null>(null);
  const [showGlobalPushAd, setShowGlobalPushAd] = useState(false);
  const [cancellingGlobalAd, setCancellingGlobalAd] = useState(false);

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [overviewMatches, setOverviewMatches] = useState<MatchWithTeams[]>([]);

  const schemaReady = Boolean(
    schemaStatus?.configured &&
      schemaStatus.connected &&
      schemaStatus.missingTables.length === 0
  );

  const initInFlightRef = useRef<Promise<void> | null>(null);
  const selectedTournamentIdRef = useRef<string | null>(selectedTournamentId);
  selectedTournamentIdRef.current = selectedTournamentId;

  const loadSessionAndSchema = useCallback(async () => {
    if (initInFlightRef.current) {
      return initInFlightRef.current;
    }
    const task = (async () => {
      let timeoutId: number | undefined;
      try {
        const bootPromise = Promise.all([
          verifySchemaReadiness(),
          fetchCurrentProfile().catch(() => null),
          checkHasAnyAdmin().catch(() => null),
          listTournaments().catch(() => [] as Tournament[]),
        ]);
        const timeoutFallback = new Promise<
          [SchemaVerificationResult, Profile | null, boolean | null, Tournament[]]
        >((resolve) => {
          timeoutId = window.setTimeout(() => {
            resolve([
              {
                configured: true,
                connected: false,
                missingTables: [],
                verifiedTables: [],
                errorMessage: 'Connection timed out. Please check internet and tap Retry.',
              },
              null,
              null,
              [],
            ]);
          }, 9000);
        });

        const [readiness, currentProf, adminExists, tList] = await Promise.race([
          bootPromise,
          timeoutFallback,
        ]);
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        setSchemaStatus(readiness);

        if (readiness.configured && readiness.connected && readiness.missingTables.length === 0) {
          setProfile(currentProf);
          setHasAdmin(adminExists);
          setTournaments(tList);

          const currentSel = selectedTournamentIdRef.current;
          if (tList.length === 0) {
            setSelectedTournamentId(null);
          } else if (!currentSel || !tList.some((t) => t.id === currentSel)) {
            setSelectedTournamentId(tList[0].id);
          }

          if (currentProf?.role === 'admin') {
            const users = await listProfiles().catch(() => []);
            setAllProfiles(users);
          } else {
            setAllProfiles([]);
          }
        } else {
          setProfile(null);
          setAllProfiles([]);
          setTournaments([]);
        }
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        setLoadingInit(false);
        initInFlightRef.current = null;
      }
    })();

    initInFlightRef.current = task;
    return task;
  }, []);

  const refreshTournamentsList = useCallback(async () => {
    const tList = await listTournaments(true).catch(() => null);
    if (!tList) return;
    setTournaments(tList);
    const currentSel = selectedTournamentIdRef.current;
    if (tList.length === 0) {
      setSelectedTournamentId(null);
    } else if (!currentSel || !tList.some((t) => t.id === currentSel)) {
      setSelectedTournamentId(tList[0].id);
    }
  }, []);

  useEffect(() => {
    // Public P4 LED & Permanent Cast screen views load directly without waiting for auth bootstrap
    if (ledMatchId || ledWheelTournamentId || castTournamentId) {
      setLoadingInit(false);
      return;
    }

    void loadSessionAndSchema();
    const client = getSupabaseClient();
    if (!client) return;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;
      void loadSessionAndSchema();
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [ledMatchId, ledWheelTournamentId, castTournamentId, loadSessionAndSchema]);

  const loadedMatchesTournamentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!schemaReady || !selectedTournamentId || !profile) {
      loadedMatchesTournamentRef.current = null;
      setOverviewMatches([]);
      return;
    }
    const tournamentChanged = loadedMatchesTournamentRef.current !== selectedTournamentId;
    if (!tournamentChanged && (route !== 'matches' || setupMatch || scoringMatchId)) {
      return;
    }
    loadedMatchesTournamentRef.current = selectedTournamentId;
    listMatchesByTournament(selectedTournamentId)
      .then(setOverviewMatches)
      .catch(() => setOverviewMatches([]));
  }, [schemaReady, selectedTournamentId, profile, route, setupMatch, scoringMatchId]);

  const activeAdTournamentId = selectedTournamentId || tournaments[0]?.id || null;
  const activeAdTournament = tournaments.find((t) => t.id === activeAdTournamentId) ?? null;

  useEffect(() => {
    if (!schemaReady || !activeAdTournamentId || !profile) {
      setGlobalActiveAd(null);
      return;
    }
    let cancelled = false;
    if (activeAdTournament) {
      const saved = parseTournamentLedConfig(activeAdTournament.rules_json);
      setGlobalActiveAd(sanitizeHydratedAd(saved.activeAd));
    } else {
      void resolveTournamentCastMatchId(activeAdTournamentId)
        .then((res) => {
          if (!cancelled) {
            setGlobalActiveAd(sanitizeHydratedAd(res.savedConfig.activeAd));
          }
        })
        .catch(() => {});
    }

    const unsub = subscribeLedConfig(activeAdTournamentId, (cfg) => {
      if ('activeAd' in cfg) {
        setGlobalActiveAd(cfg.activeAd ? parseActiveAdTakeover(cfg.activeAd) : null);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [schemaReady, activeAdTournamentId, activeAdTournament, profile]);

  // 1a. Unauthenticated Permanent Cast LED Route (?cast=TOURNAMENT_ID)
  if (castTournamentId) {
    return (
      <CastDisplayView
        tournamentId={castTournamentId}
        initialScreenType={ledScreenType}
        initialScale={ledDisplayScale}
        hasExplicitScreenParam={initialPublic.hasScreenParam}
        hasExplicitSizeParam={initialPublic.hasSizeParam}
      />
    );
  }

  // 1b. Unauthenticated P4 LED / Normal TV Knockout Wheel & Bracket Route (?wheel=TOURNAMENT_ID)
  if (ledWheelTournamentId) {
    return (
      <LedWheelDisplayView
        tournamentId={ledWheelTournamentId}
        initialScreenType={ledScreenType}
        initialScale={ledDisplayScale}
        hasExplicitScreenParam={initialPublic.hasScreenParam}
        hasExplicitSizeParam={initialPublic.hasSizeParam}
      />
    );
  }

  // 1c. Unauthenticated P4 LED / Normal LED TV Display Route (?led=MATCH_ID or /led/MATCH_ID)
  if (ledMatchId) {
    return (
      <LedDisplayView
        matchId={ledMatchId}
        initialScreenType={ledScreenType}
        initialScale={ledDisplayScale}
        hasExplicitScreenParam={initialPublic.hasScreenParam}
        hasExplicitSizeParam={initialPublic.hasSizeParam}
      />
    );
  }

  if (loadingInit) {
    return <BatBallLoader fullscreen />;
  }

  // 2. Unauthenticated Public Match Centre Route (?public=1)
  if (!profile && publicCentreMode) {
    return (
      <PublicMatchCentreView
        initialTournamentId={selectedTournamentId}
        onGoToSignIn={() => setPublicCentreMode(false)}
        standalone
      />
    );
  }

  // 3. Default Sign In Portal
  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070b12] px-4 py-10 text-slate-100">
        <ConnectionAndAuthView
          schemaStatus={schemaStatus}
          profile={null}
          hasAdmin={hasAdmin}
          allProfiles={[]}
          onRefresh={loadSessionAndSchema}
          standaloneLogin
          onOpenPublicCentre={() => setPublicCentreMode(true)}
        />
      </div>
    );
  }

  const canManageMatches = profile.role === 'admin' || profile.role === 'scorer';
  const fallbackAdMatchId =
    scoringMatchId ||
    overviewMatches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
    overviewMatches[0]?.id ||
    null;

  const handleCancelGlobalAd = async () => {
    if (!activeAdTournamentId || cancellingGlobalAd) return;
    setCancellingGlobalAd(true);
    try {
      const { nextRules } = await cancelAdTakeover({
        tournamentId: activeAdTournamentId,
        matchId: fallbackAdMatchId,
        rulesJson: activeAdTournament?.rules_json,
      });
      setGlobalActiveAd(null);
      if (nextRules) {
        setTournaments((prev) =>
          prev.map((item) =>
            item.id === activeAdTournamentId ? { ...item, rules_json: nextRules } : item
          )
        );
      }
    } finally {
      setCancellingGlobalAd(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070b12] pb-20 text-slate-100 md:pb-8">
      <TopNav
        activeRoute={route}
        onNavigate={(next) => {
          setSetupMatch(null);
          setScoringMatchId(null);
          setInspectMatchId(null);
          setRoute(next);
        }}
        profile={profile}
        onPrimaryAction={() => {
          setSetupMatch(null);
          setScoringMatchId(null);
          setInspectMatchId(null);
          setRoute('account');
        }}
        canPushAd={canManageMatches && Boolean(activeAdTournamentId)}
        activeAdTitle={globalActiveAd?.title ?? null}
        cancellingAd={cancellingGlobalAd}
        onOpenPushAd={() => setShowGlobalPushAd(true)}
        onCancelAd={() => void handleCancelGlobalAd()}
      />

      <main className="px-4 py-6 sm:px-6">
        {scoringMatchId ? (
          <LiveScoringView
            matchId={scoringMatchId}
            onExit={() => setScoringMatchId(null)}
          />
        ) : inspectMatchId ? (
          <PublicMatchCentreView
            initialTournamentId={selectedTournamentId}
            initialMatchId={inspectMatchId}
            onBackFromDetail={() => setInspectMatchId(null)}
            standalone={false}
          />
        ) : setupMatch ? (
          <MatchSetupWizard
            match={setupMatch}
            onCancel={() => setSetupMatch(null)}
            onStarted={() => {
              const startedId = setupMatch.id;
              setSetupMatch(null);
              setScoringMatchId(startedId);
            }}
          />
        ) : route === 'account' ? (
          <ConnectionAndAuthView
            schemaStatus={schemaStatus}
            profile={profile}
            hasAdmin={hasAdmin}
            allProfiles={allProfiles}
            onRefresh={loadSessionAndSchema}
          />
        ) : route === 'stats' ? (
          <TournamentStatsView
            tournaments={tournaments}
            selectedTournamentId={selectedTournamentId}
            onSelectTournament={setSelectedTournamentId}
            canManageAds={canManageMatches}
            activeAd={globalActiveAd}
            cancellingAd={cancellingGlobalAd}
            onOpenPushAd={() => setShowGlobalPushAd(true)}
            onCancelAd={() => void handleCancelGlobalAd()}
          />
        ) : route === 'tournaments' ? (
          <AdminDashboardView
            profile={profile}
            schemaReady={schemaReady}
            initialTournaments={tournaments}
            selectedTournamentId={selectedTournamentId}
            onSelectTournament={setSelectedTournamentId}
            onOpenMatchSetup={(m) => setSetupMatch(m)}
            onScoreMatch={(id) => setScoringMatchId(id)}
            onTournamentListChanged={refreshTournamentsList}
            focusWheelSignal={focusWheelSignal}
            activeAd={globalActiveAd}
            cancellingAd={cancellingGlobalAd}
            onOpenPushAd={() => setShowGlobalPushAd(true)}
            onCancelAd={() => void handleCancelGlobalAd()}
          />
        ) : route === 'teams' ? (
          <TeamsManagerView profile={profile} schemaReady={schemaReady} />
        ) : (
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  Tournament Matches
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  Live, upcoming, and completed fixtures synchronized with Supabase.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canManageMatches && selectedTournamentId && (() => {
                  const selT = tournaments.find((t) => t.id === selectedTournamentId);
                  const savedCfg = parseTournamentLedConfig(selT?.rules_json);
                  const castUrl = buildTournamentCastUrl(
                    selectedTournamentId,
                    savedCfg.screenType,
                    savedCfg.scale
                  );
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setFocusWheelSignal((n) => n + 1);
                          setRoute('tournaments');
                        }}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
                      >
                        <Dices className="h-3.5 w-3.5" />
                        Knockout Wheel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const markCopied = () => {
                            setCopiedCastUrl(true);
                            window.setTimeout(() => setCopiedCastUrl(false), 1800);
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
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:text-white whitespace-nowrap"
                      >
                        {copiedCastUrl ? (
                          <Check className="h-3.5 w-3.5 text-amber-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedCastUrl ? 'Cast Link Copied' : 'Copy Cast Link'}
                      </button>
                      <a
                        href={castUrl}
                        target={UNIVERSAL_CAST_WINDOW_NAME}
                        onClick={() => {
                          setGlobalActiveAd(null);
                          void cancelAdTakeover({
                            tournamentId: selectedTournamentId,
                            matchId: fallbackAdMatchId,
                            rulesJson: selT?.rules_json,
                          })
                            .then(({ nextRules }) => {
                              if (nextRules) {
                                setTournaments((prev) =>
                                  prev.map((item) =>
                                    item.id === selectedTournamentId
                                      ? { ...item, rules_json: nextRules }
                                      : item
                                  )
                                );
                              }
                            })
                            .catch(() => {});
                        }}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-sky-400 px-3.5 text-xs font-bold text-slate-950 hover:bg-sky-300 whitespace-nowrap"
                      >
                        <Cast className="h-3.5 w-3.5" />
                        Universal Cast
                      </a>
                      <button
                        type="button"
                        onClick={() => setShowGlobalPushAd(true)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3.5 text-xs font-extrabold text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                      >
                        <Megaphone className="h-3.5 w-3.5" />
                        Push Ad
                      </button>
                      {globalActiveAd && (
                        <button
                          type="button"
                          disabled={cancellingGlobalAd}
                          onClick={() => void handleCancelGlobalAd()}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 text-xs font-extrabold text-white hover:bg-rose-400 disabled:opacity-60 whitespace-nowrap"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          {cancellingGlobalAd
                            ? 'Stopping...'
                            : `Cancel Ad (${globalActiveAd.title})`}
                        </button>
                      )}
                    </>
                  );
                })()}
                {tournaments.length > 0 && (
                  <select
                    value={selectedTournamentId ?? ''}
                    onChange={(e) => setSelectedTournamentId(e.target.value || null)}
                    className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
                  >
                    {tournaments.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.match_format})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {overviewMatches.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center">
                <CalendarDays className="mx-auto h-9 w-9 text-slate-600" />
                <p className="mt-3 text-base font-semibold text-white">No fixtures scheduled yet</p>
                <p className="mt-1 text-xs text-slate-400">
                  Create a tournament, register teams, and schedule your first match.
                </p>
                <button
                  type="button"
                  onClick={() => setRoute('tournaments')}
                  className="mt-4 min-h-[42px] rounded-lg bg-amber-400 px-5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
                >
                  Open Tournament Admin
                </button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {overviewMatches.map((m) => (
                  <article
                    key={m.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0d1422] p-5"
                  >
                    <div className="space-y-3">
                      <p className="text-xs text-slate-400">
                        Match <span className="font-mono-num">{m.match_number}</span> ·{' '}
                        {m.match_format} · {m.overs_per_innings} Overs ·{' '}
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

                      <div className="space-y-2.5">
                        {[m.team_a, m.team_b].map((team) => {
                          const inn = m.innings?.find((i) => i.batting_team_id === team.id);
                          return (
                            <div key={team.id} className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <TeamCrest
                                  name={team.name}
                                  shortCode={team.short_code}
                                  logoUrl={team.logo_url}
                                  primaryColor={team.primary_color}
                                  size="sm"
                                />
                                <span className="truncate text-sm font-bold text-white">
                                  {team.name}
                                </span>
                              </div>
                              <span className="font-mono-num text-sm font-bold text-slate-200">
                                {inn
                                  ? `${inn.total_runs}/${inn.wickets} (${Math.floor(inn.legal_balls / 6)}.${inn.legal_balls % 6})`
                                  : '—'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                      <span className="min-w-0 flex-1 truncate text-xs text-slate-400">
                        {m.result_summary || m.venue || 'Venue TBD'}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {canManageMatches && (
                          <button
                            type="button"
                            onClick={() => setRemoteMatch(m)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-400/20 whitespace-nowrap"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            LED Remote
                          </button>
                        )}
                        {(() => {
                          const tRow = tournaments.find((item) => item.id === m.tournament_id);
                          const cfg = parseTournamentLedConfig(tRow?.rules_json);
                          return (
                            <a
                              href={buildTournamentCastUrl(m.tournament_id, cfg.screenType, cfg.scale)}
                              target={UNIVERSAL_CAST_WINDOW_NAME}
                              onClick={() => {
                                if (!canManageMatches) return;
                                setGlobalActiveAd(null);
                                void pinMatchToTournamentCast({
                                  tournamentId: m.tournament_id,
                                  matchId: m.id,
                                  rulesJson: tRow?.rules_json ?? null,
                                  config: {
                                    screenType: cfg.screenType,
                                    scale: cfg.scale,
                                    soundEnabled: cfg.soundEnabled,
                                    soundVolume: cfg.soundVolume,
                                    sfxEnabled: cfg.sfxEnabled,
                                    sfxVolume: cfg.sfxVolume,
                                    layout: m.active_overlay_layout || 'tv',
                                  },
                                })
                                  .then(({ nextRules }) => {
                                    if (nextRules) {
                                      setTournaments((prev) =>
                                        prev.map((item) =>
                                          item.id === m.tournament_id
                                            ? { ...item, rules_json: nextRules }
                                            : item
                                        )
                                      );
                                    }
                                  })
                                  .catch(() => {});
                              }}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-500/20 whitespace-nowrap"
                            >
                              <Monitor className="h-3.5 w-3.5" />
                              Cast
                            </a>
                          );
                        })()}
                        {m.innings && m.innings.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setInspectMatchId(m.id)}
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 whitespace-nowrap"
                          >
                            Card
                          </button>
                        )}
                        {canManageMatches && (m.status === 'scheduled' || m.status === 'toss') && (
                          <button
                            type="button"
                            onClick={() => setSetupMatch(m)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Setup
                          </button>
                        )}
                        {canManageMatches && (m.status === 'live' || m.status === 'innings_break') && (
                          <button
                            type="button"
                            onClick={() => setScoringMatchId(m.id)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-400/25 whitespace-nowrap"
                          >
                            <Radio className="h-3.5 w-3.5" />
                            Score Live
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {canManageMatches &&
        remoteMatch &&
        (() => {
          const t =
            tournaments.find((item) => item.id === remoteMatch.tournament_id) ?? tournaments[0];
          if (!t) return null;
          return (
            <LedRemoteControl
              variant="modal"
              match={remoteMatch}
              tournament={t}
              teamA={remoteMatch.team_a}
              teamB={remoteMatch.team_b}
              onLayoutChanged={(nextLayout) => {
                setOverviewMatches((prev) =>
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
          );
        })()}

      {canManageMatches && activeAdTournamentId && (
        <PushAdModal
          open={showGlobalPushAd}
          tournamentId={activeAdTournamentId}
          matchId={fallbackAdMatchId}
          rulesJson={activeAdTournament?.rules_json}
          activeAd={globalActiveAd}
          onActiveAdChanged={(nextAd, nextRules) => {
            setGlobalActiveAd(nextAd);
            if (nextRules) {
              setTournaments((prev) =>
                prev.map((item) =>
                  item.id === activeAdTournamentId ? { ...item, rules_json: nextRules } : item
                )
              );
            }
          }}
          onClose={() => setShowGlobalPushAd(false)}
        />
      )}
    </div>
  );
}
