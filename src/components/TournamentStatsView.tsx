import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Cast,
  Eye,
  EyeOff,
  Flame,
  Home,
  Megaphone,
  Monitor,
  Sparkles,
  Square,
  Trophy,
  Tv,
} from 'lucide-react';
import { isKnockoutTournament } from '../engine/knockoutEngine';
import { cancelAdTakeover } from '../services/adMediaService';
import {
  buildTournamentCastUrl,
  cancelAwardsCast,
  cancelHomeBannerCast,
  cancelStatsCast,
  cancelStatusCast,
  loadTournamentStats,
  parseAwardsCast,
  parseStatsCastTab,
  resolveTournamentCastMatchId,
  subscribeLedConfig,
  triggerAwardsCast,
  triggerHomeBannerCast,
  triggerStatsCast,
  triggerStatusCast,
  UNIVERSAL_CAST_WINDOW_NAME,
  type ActiveAdTakeover,
  type AwardsCastKind,
  type AwardShowcaseEntry,
  type AwardsCastState,
  type LedDisplayScale,
  type LedScreenType,
  type StatsCastTab,
  type TournamentStatsBundle,
} from '../services/publicDisplayService';
import type { Tournament } from '../types/database';
import { BatBallLoader } from './BatBallLoader';
import { KnockoutBracketView } from './KnockoutBracketView';
import { CastDisplayView } from './LedDisplayView';
import { TeamCrest } from './TeamCrest';

interface TournamentStatsViewProps {
  tournaments: Tournament[];
  selectedTournamentId: string | null;
  onSelectTournament: (id: string | null) => void;
  canManageAds?: boolean;
  activeAd?: ActiveAdTakeover | null;
  cancellingAd?: boolean;
  onOpenPushAd?: () => void;
  onCancelAd?: () => void;
}

type BatSortKey = 'runs' | 'highest' | 'sixes' | 'fours' | 'sr';
type BowlSortKey = 'wickets' | 'economy' | 'best';

export function TournamentStatsView({
  tournaments,
  selectedTournamentId,
  onSelectTournament,
  canManageAds = false,
  activeAd = null,
  cancellingAd = false,
  onOpenPushAd,
  onCancelAd,
}: TournamentStatsViewProps) {
  const [stats, setStats] = useState<TournamentStatsBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<StatsCastTab>('points');
  const [batSort, setBatSort] = useState<BatSortKey>('runs');
  const [bowlSort, setBowlSort] = useState<BowlSortKey>('wickets');
  const [statusCast, setStatusCast] = useState(false);
  const [statsCastTab, setStatsCastTab] = useState<StatsCastTab | null>(null);
  const [statusScreenType, setStatusScreenType] = useState<LedScreenType>('p4');
  const [statusScale, setStatusScale] = useState<LedDisplayScale>('normal');
  const [castingStatusBusy, setCastingStatusBusy] = useState(false);
  const [castingStatsBusy, setCastingStatsBusy] = useState(false);
  const [awardsCast, setAwardsCast] = useState<AwardsCastState | null>(null);
  const [castingAwardsBusy, setCastingAwardsBusy] = useState(false);
  const [homeBannerCast, setHomeBannerCast] = useState(false);
  const [castingHomeBusy, setCastingHomeBusy] = useState(false);
  const [showInlineCast, setShowInlineCast] = useState(false);

  const activeTournamentId = selectedTournamentId || tournaments[0]?.id || null;

  const fetchStats = useCallback(async () => {
    if (!activeTournamentId) {
      setStats(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await loadTournamentStats(activeTournamentId);
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tournament statistics.');
    } finally {
      setLoading(false);
    }
  }, [activeTournamentId]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    if (!activeTournamentId) {
      setStatusCast(false);
      setStatsCastTab(null);
      setAwardsCast(null);
      setHomeBannerCast(false);
      return;
    }
    let cancelled = false;
    void resolveTournamentCastMatchId(activeTournamentId)
      .then((res) => {
        if (cancelled) return;
        setStatusCast(res.savedConfig.statusCast);
        setStatsCastTab(res.savedConfig.statsCastTab);
        setAwardsCast(res.savedConfig.awardsCast);
        setHomeBannerCast(res.savedConfig.homeBannerCast);
        setStatusScreenType(res.savedConfig.screenType);
        setStatusScale(res.savedConfig.scale);
      })
      .catch(() => {});

    const unsub = subscribeLedConfig(activeTournamentId, (cfg) => {
      if (typeof cfg.statusCast === 'boolean') {
        setStatusCast(cfg.statusCast);
      }
      if ('statsCastTab' in cfg) {
        setStatsCastTab(parseStatsCastTab(cfg.statsCastTab));
      }
      if ('awardsCast' in cfg) {
        setAwardsCast(parseAwardsCast(cfg.awardsCast));
      }
      if (typeof cfg.homeBannerCast === 'boolean') {
        setHomeBannerCast(cfg.homeBannerCast);
      }
      if (cfg.screenType === 'p4' || cfg.screenType === 'tv') {
        setStatusScreenType(cfg.screenType);
      }
      if (cfg.scale === 'normal' || cfg.scale === 'xl') {
        setStatusScale(cfg.scale);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeTournamentId]);

  const sortedBatters = useMemo(() => {
    if (!stats) return [];
    const list = [...stats.battingLeaders];
    switch (batSort) {
      case 'highest':
        return list.sort((a, b) => b.highestScore - a.highestScore || b.runs - a.runs);
      case 'sixes':
        return list.sort((a, b) => b.sixes - a.sixes || b.runs - a.runs);
      case 'fours':
        return list.sort((a, b) => b.fours - a.fours || b.runs - a.runs);
      case 'sr':
        return list.sort((a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs);
      default:
        return list.sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate);
    }
  }, [stats, batSort]);

  const sortedBowlers = useMemo(() => {
    if (!stats) return [];
    const list = [...stats.bowlingLeaders];
    switch (bowlSort) {
      case 'economy':
        return list
          .filter((b) => b.legalBalls >= 6)
          .sort((a, b) => a.economy - b.economy || b.wickets - a.wickets);
      case 'best':
        return list.sort(
          (a, b) => b.bestWickets - a.bestWickets || a.bestRuns - b.bestRuns || b.wickets - a.wickets
        );
      default:
        return list.sort((a, b) => b.wickets - a.wickets || a.economy - a.economy);
    }
  }, [stats, bowlSort]);

  if (tournaments.length === 0) {
    return (
      <div className="mx-auto max-w-5xl rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center">
        <BarChart3 className="mx-auto h-9 w-9 text-slate-600" />
        <p className="mt-3 text-base font-semibold text-white">No tournaments yet</p>
        <p className="mt-1 text-xs text-slate-400">
          Tournament points tables and player leaderboards will appear here once matches are played.
        </p>
      </div>
    );
  }

  const activeTournamentObj = tournaments.find((t) => t.id === activeTournamentId) ?? stats?.tournament ?? null;
  const isKnockout = isKnockoutTournament(activeTournamentObj);
  const activeTabShortLabel =
    tab === 'points'
      ? isKnockout
        ? 'Bracket'
        : 'Points Table'
      : tab === 'batting'
        ? 'Batting Leaders'
        : tab === 'bowling'
          ? 'Bowling Leaders'
          : 'POTM';

  const targetMatchIdForCast =
    stats?.tournamentMatches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
    stats?.tournamentMatches[0]?.id;

  const handleToggleStatusCast = async () => {
    if (!activeTournamentObj || castingStatusBusy) return;
    setCastingStatusBusy(true);
    setError(null);
    try {
      if (statusCast) {
        await cancelStatusCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setStatusCast(false);
      } else {
        await triggerStatusCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setStatusCast(true);
        setStatsCastTab(null);
        setAwardsCast(null);
        setHomeBannerCast(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Status cast on LED screen.');
    } finally {
      setCastingStatusBusy(false);
    }
  };

  const handleToggleHomeBannerCast = async () => {
    if (!activeTournamentObj || castingHomeBusy) return;
    setCastingHomeBusy(true);
    setError(null);
    try {
      if (homeBannerCast) {
        await cancelHomeBannerCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setHomeBannerCast(false);
      } else {
        await triggerHomeBannerCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setHomeBannerCast(true);
        setStatusCast(false);
        setStatsCastTab(null);
        setAwardsCast(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle Home Screen banner.');
    } finally {
      setCastingHomeBusy(false);
    }
  };

  const handleCastActiveTab = async () => {
    if (!activeTournamentObj || castingStatsBusy) return;
    setCastingStatsBusy(true);
    setError(null);
    try {
      if (statsCastTab === tab) {
        await cancelStatsCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setStatsCastTab(null);
      } else {
        await triggerStatsCast({
          tournamentId: activeTournamentObj.id,
          tab,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setStatsCastTab(tab);
        setStatusCast(false);
        setAwardsCast(null);
        setHomeBannerCast(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cast Stats tab to stadium screen.');
    } finally {
      setCastingStatsBusy(false);
    }
  };

  const handleStopAnyStatsCast = async () => {
    if (!activeTournamentObj || castingStatsBusy) return;
    setCastingStatsBusy(true);
    setError(null);
    try {
      await cancelStatsCast({
        tournamentId: activeTournamentObj.id,
        matchId: targetMatchIdForCast,
        rulesJson: activeTournamentObj.rules_json,
      });
      setStatsCastTab(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to stop Stats cast.');
    } finally {
      setCastingStatsBusy(false);
    }
  };

  const toShowcaseFromMvp = (row: NonNullable<TournamentStatsBundle['manOfTheSeries']>): AwardShowcaseEntry => {
    const parts: string[] = [];
    if (row.runs > 0) parts.push(`${row.runs} Runs`);
    if (row.wickets > 0) parts.push(`${row.wickets} Wkts`);
    if (row.fieldingDismissals > 0) parts.push(`${row.fieldingDismissals} Catches`);
    if (row.motmAwards > 0) parts.push(`${row.motmAwards} MOTM`);
    return {
      playerId: row.player.id,
      playerName: row.player.full_name,
      teamId: row.team.id,
      teamName: row.team.name,
      teamShortCode: row.team.short_code,
      teamLogoUrl: row.team.logo_url || '',
      teamColor: row.team.primary_color || '#f59e0b',
      photoUrl: row.player.photo_url || '',
      headlineStat: `${row.impactPoints} Impact Pts`,
      subStat: parts.join(' · ') || row.team.name,
      impactPoints: row.impactPoints,
    };
  };

  const toShowcaseFromBat = (row: NonNullable<TournamentStatsBundle['orangeCap']>): AwardShowcaseEntry => ({
    playerId: row.player.id,
    playerName: row.player.full_name,
    teamId: row.team.id,
    teamName: row.team.name,
    teamShortCode: row.team.short_code,
    teamLogoUrl: row.team.logo_url || '',
    teamColor: row.team.primary_color || '#f97316',
    photoUrl: row.player.photo_url || '',
    headlineStat: `${row.runs} Runs`,
    subStat: `${row.innings} Inns · SR ${row.strikeRate.toFixed(1)} · HS ${row.highestScore}${row.highestNotOut ? '*' : ''}`,
  });

  const toShowcaseFromBowl = (row: NonNullable<TournamentStatsBundle['purpleCap']>): AwardShowcaseEntry => ({
    playerId: row.player.id,
    playerName: row.player.full_name,
    teamId: row.team.id,
    teamName: row.team.name,
    teamShortCode: row.team.short_code,
    teamLogoUrl: row.team.logo_url || '',
    teamColor: row.team.primary_color || '#a855f7',
    photoUrl: row.player.photo_url || '',
    headlineStat: `${row.wickets} Wickets`,
    subStat: `Best ${row.bestWickets}/${row.bestRuns} · Econ ${row.economy.toFixed(2)}`,
  });

  const handleToggleAwardsCast = async (params: {
    kind: AwardsCastKind;
    title: string;
    subtitle: string;
    primary: AwardShowcaseEntry;
    entries?: AwardShowcaseEntry[];
    matchId?: string;
  }) => {
    if (!activeTournamentObj || castingAwardsBusy) return;
    setCastingAwardsBusy(true);
    setError(null);
    const isSameActive =
      awardsCast &&
      awardsCast.kind === params.kind &&
      (params.kind !== 'motm' || awardsCast.matchId === params.matchId);
    try {
      if (isSameActive) {
        await cancelAwardsCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
        });
        setAwardsCast(null);
      } else {
        const res = await triggerAwardsCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchIdForCast,
          rulesJson: activeTournamentObj.rules_json,
          awardsCast: {
            kind: params.kind,
            title: params.title,
            subtitle: params.subtitle,
            matchId: params.matchId,
            primary: params.primary,
            entries: params.entries,
            castedAt: new Date().toISOString(),
          },
        });
        setAwardsCast(res.awardsCast);
        setStatusCast(false);
        setStatsCastTab(null);
        setHomeBannerCast(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cast award to Big Screen.');
    } finally {
      setCastingAwardsBusy(false);
    }
  };

  const handleStopAwardsCast = async () => {
    if (!activeTournamentObj || castingAwardsBusy) return;
    setCastingAwardsBusy(true);
    setError(null);
    try {
      await cancelAwardsCast({
        tournamentId: activeTournamentObj.id,
        matchId: targetMatchIdForCast,
        rulesJson: activeTournamentObj.rules_json,
      });
      setAwardsCast(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to hide award overlay.');
    } finally {
      setCastingAwardsBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            {isKnockout ? 'Knockout Bracket & Tournament Stats' : 'Points Table & Tournament Stats'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {isKnockout
              ? 'Live elimination bracket (Qualified / Eliminated), batting & bowling leaders, and Player of the Match.'
              : 'Net Run Rate standings, batting and bowling leaderboards, and Player of the Match honors.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTournamentObj && (
            <>
              <button
                type="button"
                disabled={castingStatsBusy}
                onClick={() => void handleCastActiveTab()}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                  statsCastTab === tab
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                }`}
              >
                {statsCastTab === tab ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Cast className="h-3.5 w-3.5" />
                )}
                {castingStatsBusy
                  ? 'Updating...'
                  : statsCastTab === tab
                    ? `Stop Casting (${activeTabShortLabel})`
                    : statsCastTab
                      ? `Switch Screen to ${activeTabShortLabel}`
                      : `Cast ${activeTabShortLabel} to Screen`}
              </button>
              {statsCastTab && statsCastTab !== tab && (
                <button
                  type="button"
                  disabled={castingStatsBusy}
                  onClick={() => void handleStopAnyStatsCast()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop Stats Cast
                </button>
              )}
              <button
                type="button"
                disabled={castingHomeBusy}
                onClick={() => void handleToggleHomeBannerCast()}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                  homeBannerCast
                    ? 'bg-amber-400 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.35)] hover:bg-amber-300'
                    : 'border border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                }`}
              >
                <Home className="h-3.5 w-3.5" />
                {castingHomeBusy
                  ? 'Switching...'
                  : homeBannerCast
                    ? 'Home Banner Live'
                    : 'Home Screen'}
              </button>
              <button
                type="button"
                disabled={castingStatusBusy}
                onClick={() => void handleToggleStatusCast()}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                  statusCast
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'border border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                }`}
              >
                {statusCast ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Cast className="h-3.5 w-3.5" />
                )}
                {castingStatusBusy
                  ? 'Updating...'
                  : statusCast
                    ? 'Cancel Status Cast'
                    : 'Cast Status'}
              </button>
              <button
                type="button"
                onClick={() => setShowInlineCast((prev) => !prev)}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition whitespace-nowrap ${
                  showInlineCast
                    ? 'border border-amber-400 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30'
                    : 'border border-amber-400/50 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
                }`}
              >
                {showInlineCast ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showInlineCast ? 'Hide Cast View' : 'Show Cast Here'}
              </button>
              <a
                href={buildTournamentCastUrl(activeTournamentObj.id, statusScreenType, statusScale)}
                target={UNIVERSAL_CAST_WINDOW_NAME}
                onClick={() => {
                  if (!canManageAds) return;
                  void cancelAdTakeover({
                    tournamentId: activeTournamentObj.id,
                    matchId: targetMatchIdForCast,
                    rulesJson: activeTournamentObj.rules_json,
                  }).catch(() => {});
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-200 hover:border-amber-400/50 hover:text-white whitespace-nowrap"
                title="Open Universal Cast Screen in one dedicated tab"
              >
                <Tv className="h-3.5 w-3.5" />
                Universal Cast
              </a>
              {canManageAds && onOpenPushAd && (
                <button
                  type="button"
                  onClick={onOpenPushAd}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3 text-xs font-extrabold text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                >
                  <Megaphone className="h-3.5 w-3.5" />
                  Push Ad
                </button>
              )}
              {canManageAds && activeAd && onCancelAd && (
                <button
                  type="button"
                  disabled={cancellingAd}
                  onClick={onCancelAd}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-rose-500 px-3 text-xs font-extrabold text-white hover:bg-rose-400 disabled:opacity-60 whitespace-nowrap"
                >
                  <Square className="h-3 w-3 fill-current" />
                  {cancellingAd ? 'Stopping...' : `Cancel Ad (${activeAd.title})`}
                </button>
              )}
            </>
          )}
          <select
            value={activeTournamentId ?? ''}
            onChange={(e) => onSelectTournament(e.target.value || null)}
            className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.match_format})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Same-Page Live Stadium Cast Monitor */}
      {showInlineCast && activeTournamentObj && (
        <section className="space-y-2.5 rounded-xl border border-amber-400/35 bg-[#090f1c] p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tv className="h-4 w-4 text-amber-400" />
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Same-Screen Stadium Cast Monitor
              </p>
              <span className="text-xs text-slate-400">
                {awardsCast
                  ? `Casting: ${awardsCast.title}`
                  : statsCastTab
                    ? `Casting: ${
                        statsCastTab === 'points'
                          ? isKnockout
                            ? 'Knockout Bracket'
                            : 'Points Table'
                          : statsCastTab === 'batting'
                            ? 'Batting Leaders'
                            : statsCastTab === 'bowling'
                              ? 'Bowling Leaders'
                              : 'Player of the Match'
                      }`
                    : statusCast
                      ? 'Casting: Tournament Status'
                      : 'Live Display Feed'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={buildTournamentCastUrl(activeTournamentObj.id, statusScreenType, statusScale)}
                target={UNIVERSAL_CAST_WINDOW_NAME}
                onClick={() => {
                  if (!canManageAds) return;
                  void cancelAdTakeover({
                    tournamentId: activeTournamentObj.id,
                    matchId: targetMatchIdForCast,
                    rulesJson: activeTournamentObj.rules_json,
                  }).catch(() => {});
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-white"
              >
                <Tv className="h-3.5 w-3.5" />
                Open Universal Cast
              </a>
              <button
                type="button"
                onClick={() => setShowInlineCast(false)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <EyeOff className="h-3.5 w-3.5" />
                Hide
              </button>
            </div>
          </div>
          <div className="transform-gpu relative aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-black shadow-2xl">
            <CastDisplayView
              tournamentId={activeTournamentObj.id}
              initialScreenType={statusScreenType}
              initialScale={statusScale}
              embedded
            />
          </div>
        </section>
      )}

      {/* Auto-Selected Tournament Honors (Man of the Series, Orange Cap, Purple Cap) */}
      {stats && (stats.manOfTheSeries || stats.orangeCap || stats.purpleCap) && (
        <section className="space-y-3 rounded-xl border border-amber-400/30 bg-[#0d1422] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-base font-bold text-white">
                  {stats.tournament.status === 'completed'
                    ? 'Official Tournament Awards (Auto-Selected)'
                    : 'Tournament Cap & MVP Leaders (Auto-Calculated)'}
                </h2>
              </div>
              <p className="text-xs text-slate-400">
                Automatically ranks Man of the Series, Orange Cap (top runs), and Purple Cap (top wickets) across all matches.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {stats.manOfTheSeries && (
                <button
                  type="button"
                  disabled={castingAwardsBusy}
                  onClick={() => {
                    const mvpEntry = stats.manOfTheSeries ? toShowcaseFromMvp(stats.manOfTheSeries) : null;
                    const orangeEntry = stats.orangeCap ? toShowcaseFromBat(stats.orangeCap) : null;
                    const purpleEntry = stats.purpleCap ? toShowcaseFromBowl(stats.purpleCap) : null;
                    if (!mvpEntry) return;
                    const entries = [mvpEntry, orangeEntry, purpleEntry].filter(
                      (e): e is AwardShowcaseEntry => Boolean(e)
                    );
                    void handleToggleAwardsCast({
                      kind: 'tournament_awards',
                      title: `${stats.tournament.name} · Tournament Honors`,
                      subtitle: stats.tournament.status === 'completed' ? 'Final Season Awards' : 'Season Award Leaders',
                      primary: mvpEntry,
                      entries,
                    });
                  }}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-extrabold transition disabled:opacity-60 whitespace-nowrap ${
                    awardsCast?.kind === 'tournament_awards'
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  }`}
                >
                  {awardsCast?.kind === 'tournament_awards' ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Monitor className="h-3.5 w-3.5" />
                  )}
                  {awardsCast?.kind === 'tournament_awards'
                    ? 'Stop Awards Podium'
                    : 'Show All Awards on Screen'}
                </button>
              )}
              {awardsCast && (
                <button
                  type="button"
                  disabled={castingAwardsBusy}
                  onClick={() => void handleStopAwardsCast()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Hide Award Cast
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {/* Man of the Series */}
            {stats.manOfTheSeries && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-400/40 bg-gradient-to-br from-amber-500/12 via-slate-950 to-slate-950 p-4">
                <div className="flex items-start gap-3">
                  <TeamCrest
                    name={stats.manOfTheSeries.team.name}
                    shortCode={stats.manOfTheSeries.team.short_code}
                    logoUrl={stats.manOfTheSeries.team.logo_url}
                    primaryColor={stats.manOfTheSeries.team.primary_color}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-amber-300">
                      <Sparkles className="h-3 w-3" />
                      Man of the Series
                    </span>
                    <p className="mt-0.5 truncate font-display text-lg font-extrabold text-white">
                      {stats.manOfTheSeries.player.full_name}
                    </p>
                    <p className="text-xs font-semibold text-slate-300">
                      {stats.manOfTheSeries.team.name}
                    </p>
                    <p className="mt-1.5 font-mono-num text-xs font-bold text-amber-300">
                      {stats.manOfTheSeries.impactPoints} MVP Pts · {stats.manOfTheSeries.runs}R ·{' '}
                      {stats.manOfTheSeries.wickets}W
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={castingAwardsBusy}
                  onClick={() => {
                    if (!stats.manOfTheSeries) return;
                    void handleToggleAwardsCast({
                      kind: 'man_of_series',
                      title: 'Man of the Series',
                      subtitle: stats.tournament.name,
                      primary: toShowcaseFromMvp(stats.manOfTheSeries),
                    });
                  }}
                  className={`inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition disabled:opacity-60 ${
                    awardsCast?.kind === 'man_of_series'
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'border border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {awardsCast?.kind === 'man_of_series' ? 'Stop Casting' : 'Show on Big Screen'}
                </button>
              </div>
            )}

            {/* Orange Cap */}
            {stats.orangeCap && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-orange-400/40 bg-gradient-to-br from-orange-500/12 via-slate-950 to-slate-950 p-4">
                <div className="flex items-start gap-3">
                  <TeamCrest
                    name={stats.orangeCap.team.name}
                    shortCode={stats.orangeCap.team.short_code}
                    logoUrl={stats.orangeCap.team.logo_url}
                    primaryColor={stats.orangeCap.team.primary_color}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-orange-300">
                      <Flame className="h-3 w-3" />
                      Orange Cap · Top Scorer
                    </span>
                    <p className="mt-0.5 truncate font-display text-lg font-extrabold text-white">
                      {stats.orangeCap.player.full_name}
                    </p>
                    <p className="text-xs font-semibold text-slate-300">
                      {stats.orangeCap.team.name}
                    </p>
                    <p className="mt-1.5 font-mono-num text-xs font-bold text-orange-300">
                      {stats.orangeCap.runs} Runs · SR {stats.orangeCap.strikeRate.toFixed(1)} · HS{' '}
                      {stats.orangeCap.highestScore}
                      {stats.orangeCap.highestNotOut ? '*' : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={castingAwardsBusy}
                  onClick={() => {
                    if (!stats.orangeCap) return;
                    void handleToggleAwardsCast({
                      kind: 'orange_cap',
                      title: 'Orange Cap · Leading Run Scorer',
                      subtitle: stats.tournament.name,
                      primary: toShowcaseFromBat(stats.orangeCap),
                    });
                  }}
                  className={`inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition disabled:opacity-60 ${
                    awardsCast?.kind === 'orange_cap'
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'border border-orange-400/50 bg-orange-500/15 text-orange-200 hover:bg-orange-500/25'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {awardsCast?.kind === 'orange_cap' ? 'Stop Casting' : 'Show on Big Screen'}
                </button>
              </div>
            )}

            {/* Purple Cap */}
            {stats.purpleCap && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-purple-400/40 bg-gradient-to-br from-purple-500/12 via-slate-950 to-slate-950 p-4">
                <div className="flex items-start gap-3">
                  <TeamCrest
                    name={stats.purpleCap.team.name}
                    shortCode={stats.purpleCap.team.short_code}
                    logoUrl={stats.purpleCap.team.logo_url}
                    primaryColor={stats.purpleCap.team.primary_color}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-purple-300">
                      <Award className="h-3 w-3" />
                      Purple Cap · Top Wickets
                    </span>
                    <p className="mt-0.5 truncate font-display text-lg font-extrabold text-white">
                      {stats.purpleCap.player.full_name}
                    </p>
                    <p className="text-xs font-semibold text-slate-300">
                      {stats.purpleCap.team.name}
                    </p>
                    <p className="mt-1.5 font-mono-num text-xs font-bold text-purple-300">
                      {stats.purpleCap.wickets} Wickets · Best {stats.purpleCap.bestWickets}/
                      {stats.purpleCap.bestRuns} · Econ {stats.purpleCap.economy.toFixed(2)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={castingAwardsBusy}
                  onClick={() => {
                    if (!stats.purpleCap) return;
                    void handleToggleAwardsCast({
                      kind: 'purple_cap',
                      title: 'Purple Cap · Leading Wicket Taker',
                      subtitle: stats.tournament.name,
                      primary: toShowcaseFromBowl(stats.purpleCap),
                    });
                  }}
                  className={`inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition disabled:opacity-60 ${
                    awardsCast?.kind === 'purple_cap'
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'border border-purple-400/50 bg-purple-500/15 text-purple-200 hover:bg-purple-500/25'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {awardsCast?.kind === 'purple_cap' ? 'Stop Casting' : 'Show on Big Screen'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'points', label: isKnockout ? 'Knockout Bracket' : 'Points Table' },
            { id: 'batting', label: 'Batting Leaders' },
            { id: 'bowling', label: 'Bowling Leaders' },
            { id: 'potm', label: 'Player of the Match' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[40px] rounded-lg px-4 text-xs font-bold transition ${
              tab === item.id
                ? 'bg-amber-400 text-slate-950'
                : 'border border-slate-800 bg-[#0d1422] text-slate-300 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading && !stats ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center">
          <BatBallLoader size="md" label="Loading tournament statistics" />
        </div>
      ) : !stats ? null : tab === 'points' ? (
        isKnockout ? (
          <KnockoutBracketView
            tournament={stats.tournament}
            enrolledTeams={stats.tournamentTeams}
            matches={stats.tournamentMatches}
          />
        ) : (
        <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1422]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Team</th>
                  <th className="px-3 py-3 text-right">M</th>
                  <th className="px-3 py-3 text-right">W</th>
                  <th className="px-3 py-3 text-right">L</th>
                  <th className="px-3 py-3 text-right">T</th>
                  <th className="px-3 py-3 text-right">NR</th>
                  <th className="px-4 py-3 text-right text-amber-400">Pts</th>
                  <th className="px-4 py-3 text-right">NRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {stats.standings.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-slate-900/50">
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <TeamCrest
                          name={row.team.name}
                          shortCode={row.team.short_code}
                          logoUrl={row.team.logo_url}
                          primaryColor={row.team.primary_color}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-bold text-white">{row.team.name}</p>
                          <p className="text-[11px] text-slate-400">{row.group_name}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-200">
                      {row.matches_played}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-sky-300">{row.won}</td>
                    <td className="px-3 py-3 text-right font-mono-num text-red-300">{row.lost}</td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-300">{row.tied}</td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-300">
                      {row.no_result}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-extrabold text-amber-400">
                      {row.points}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono-num font-semibold ${
                        Number(row.net_run_rate) >= 0 ? 'text-sky-300' : 'text-orange-300'
                      }`}
                    >
                      {Number(row.net_run_rate) >= 0 ? '+' : ''}
                      {Number(row.net_run_rate).toFixed(3)}
                    </td>
                  </tr>
                ))}
                {stats.standings.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                      Standings will populate once teams are enrolled and matches are completed.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        )
      ) : tab === 'batting' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'runs', label: 'Most Runs' },
                { id: 'highest', label: 'Highest Score' },
                { id: 'sixes', label: 'Most Sixes' },
                { id: 'fours', label: 'Most Fours' },
                { id: 'sr', label: 'Best Strike Rate' },
              ] as { id: BatSortKey; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBatSort(opt.id)}
                className={`min-h-[34px] rounded-md px-3 text-xs font-semibold ${
                  batSort === opt.id
                    ? 'border border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1422]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Batter</th>
                    <th className="px-3 py-3 text-right">Inns</th>
                    <th className="px-3 py-3 text-right text-amber-400">Runs</th>
                    <th className="px-3 py-3 text-right">HS</th>
                    <th className="px-3 py-3 text-right">Avg</th>
                    <th className="px-3 py-3 text-right">SR</th>
                    <th className="px-3 py-3 text-right">4s</th>
                    <th className="px-4 py-3 text-right">6s</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-sm">
                  {sortedBatters.map((row, idx) => (
                    <tr key={row.player.id} className="hover:bg-slate-900/50">
                      <td className="px-4 py-3 font-mono-num text-xs text-slate-400">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <TeamCrest
                            name={row.team.name}
                            shortCode={row.team.short_code}
                            logoUrl={row.team.logo_url}
                            primaryColor={row.team.primary_color}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-bold text-white">{row.player.full_name}</p>
                            <p className="text-[11px] text-slate-400">{row.team.short_code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-300">
                        {row.innings}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-extrabold text-amber-400">
                        {row.runs}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-200">
                        {row.highestScore}
                        {row.highestNotOut ? '*' : ''}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-300">
                        {row.average.toFixed(1)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-sky-300">
                        {row.strikeRate.toFixed(1)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-200">
                        {row.fours}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-amber-300">
                        {row.sixes}
                      </td>
                    </tr>
                  ))}
                  {sortedBatters.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                        No batting records yet in this tournament.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : tab === 'bowling' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'wickets', label: 'Most Wickets' },
                { id: 'best', label: 'Best Figures' },
                { id: 'economy', label: 'Best Economy (min 1 ov)' },
              ] as { id: BowlSortKey; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBowlSort(opt.id)}
                className={`min-h-[34px] rounded-md px-3 text-xs font-semibold ${
                  bowlSort === opt.id
                    ? 'border border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1422]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Bowler</th>
                    <th className="px-3 py-3 text-right">Ov</th>
                    <th className="px-3 py-3 text-right">M</th>
                    <th className="px-3 py-3 text-right">Runs</th>
                    <th className="px-3 py-3 text-right text-amber-400">Wkts</th>
                    <th className="px-3 py-3 text-right">Best</th>
                    <th className="px-4 py-3 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-sm">
                  {sortedBowlers.map((row, idx) => (
                    <tr key={row.player.id} className="hover:bg-slate-900/50">
                      <td className="px-4 py-3 font-mono-num text-xs text-slate-400">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <TeamCrest
                            name={row.team.name}
                            shortCode={row.team.short_code}
                            logoUrl={row.team.logo_url}
                            primaryColor={row.team.primary_color}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-bold text-white">{row.player.full_name}</p>
                            <p className="text-[11px] text-slate-400">{row.team.short_code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-200">
                        {row.oversDisplay}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-300">
                        {row.maidens}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-300">
                        {row.runsConceded}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-extrabold text-amber-400">
                        {row.wickets}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-amber-300">
                        {row.bestWickets}/{row.bestRuns}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-sky-300">
                        {row.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {sortedBowlers.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-xs text-slate-400">
                        No bowling records yet in this tournament.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stats.potmAwards.map((award) => {
            const isThisMotmCasting =
              awardsCast?.kind === 'motm' && awardsCast.matchId === award.matchId;
            return (
              <div
                key={award.matchId}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-[#0d1422] p-5"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-400/15 text-amber-300">
                    <Award className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-400">
                      Match <span className="font-mono-num">{award.matchNumber}</span> ·{' '}
                      {award.stage.replace('_', ' ')}
                    </p>
                    <p className="mt-1 truncate font-display text-base font-bold text-white">
                      {award.player.full_name}
                    </p>
                    <p className="text-xs font-semibold text-amber-400">{award.team.name}</p>
                    {award.resultSummary && (
                      <p className="mt-1.5 text-xs text-slate-400">{award.resultSummary}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={castingAwardsBusy}
                  onClick={() =>
                    void handleToggleAwardsCast({
                      kind: 'motm',
                      title: 'Man of the Match',
                      subtitle: `Match ${award.matchNumber} · ${award.resultSummary || award.stage.replace('_', ' ')}`,
                      matchId: award.matchId,
                      primary: {
                        playerId: award.player.id,
                        playerName: award.player.full_name,
                        teamId: award.team.id,
                        teamName: award.team.name,
                        teamShortCode: award.team.short_code,
                        teamLogoUrl: award.team.logo_url || '',
                        teamColor: award.team.primary_color || '#f59e0b',
                        photoUrl: award.player.photo_url || '',
                        headlineStat: award.player.role || 'Man of the Match',
                        subStat: `Match ${award.matchNumber} · ${award.team.name}`,
                      },
                    })
                  }
                  className={`inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition disabled:opacity-60 ${
                    isThisMotmCasting
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'border border-amber-400/45 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {isThisMotmCasting ? 'Stop Casting' : 'Show MOTM on Big Screen'}
                </button>
              </div>
            );
          })}
          {stats.potmAwards.length === 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center sm:col-span-2 lg:col-span-3">
              <Trophy className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-2 text-xs text-slate-400">
                Player of the Match awards appear here as matches finish.
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
