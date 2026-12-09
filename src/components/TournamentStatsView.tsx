import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, BarChart3, Cast, Megaphone, Square, Trophy, Tv } from 'lucide-react';
import { isKnockoutTournament } from '../engine/knockoutEngine';
import {
  buildTournamentCastUrl,
  cancelStatusCast,
  loadTournamentStats,
  resolveTournamentCastMatchId,
  subscribeLedConfig,
  triggerStatusCast,
  type ActiveAdTakeover,
  type LedDisplayScale,
  type LedScreenType,
  type TournamentStatsBundle,
} from '../services/publicDisplayService';
import type { Tournament } from '../types/database';
import { BatBallLoader } from './BatBallLoader';
import { KnockoutBracketView } from './KnockoutBracketView';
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

  const [tab, setTab] = useState<'points' | 'batting' | 'bowling' | 'potm'>('points');
  const [batSort, setBatSort] = useState<BatSortKey>('runs');
  const [bowlSort, setBowlSort] = useState<BowlSortKey>('wickets');
  const [statusCast, setStatusCast] = useState(false);
  const [statusScreenType, setStatusScreenType] = useState<LedScreenType>('p4');
  const [statusScale, setStatusScale] = useState<LedDisplayScale>('normal');
  const [castingStatusBusy, setCastingStatusBusy] = useState(false);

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
      return;
    }
    let cancelled = false;
    void resolveTournamentCastMatchId(activeTournamentId)
      .then((res) => {
        if (cancelled) return;
        setStatusCast(res.savedConfig.statusCast);
        setStatusScreenType(res.savedConfig.screenType);
        setStatusScale(res.savedConfig.scale);
      })
      .catch(() => {});

    const unsub = subscribeLedConfig(activeTournamentId, (cfg) => {
      if (typeof cfg.statusCast === 'boolean') {
        setStatusCast(cfg.statusCast);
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
        return list.sort((a, b) => b.runs - a.runs || b.strikeRate - b.strikeRate);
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

  const handleToggleStatusCast = async () => {
    if (!activeTournamentObj || castingStatusBusy) return;
    const targetMatchId =
      stats?.tournamentMatches.find((m) => m.status === 'live' || m.status === 'innings_break')?.id ||
      stats?.tournamentMatches[0]?.id;
    setCastingStatusBusy(true);
    setError(null);
    try {
      if (statusCast) {
        await cancelStatusCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchId,
          rulesJson: activeTournamentObj.rules_json,
        });
        setStatusCast(false);
      } else {
        await triggerStatusCast({
          tournamentId: activeTournamentObj.id,
          matchId: targetMatchId,
          rulesJson: activeTournamentObj.rules_json,
        });
        setStatusCast(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Status cast on LED screen.');
    } finally {
      setCastingStatusBusy(false);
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
                    : 'Cast Status to LED'}
              </button>
              <a
                href={buildTournamentCastUrl(activeTournamentObj.id, statusScreenType, statusScale)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 text-xs font-bold text-amber-200 hover:bg-amber-400/25 whitespace-nowrap"
              >
                <Tv className="h-3.5 w-3.5" />
                Open Cast Screen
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
          {stats.potmAwards.map((award) => (
            <div
              key={award.matchId}
              className="flex items-start gap-3.5 rounded-xl border border-slate-800 bg-[#0d1422] p-5"
            >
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
          ))}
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
