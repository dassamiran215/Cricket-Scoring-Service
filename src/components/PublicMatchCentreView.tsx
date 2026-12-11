import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Award, CalendarDays, LogIn, Monitor } from 'lucide-react';
import { isKnockoutTournament } from '../engine/knockoutEngine';
import { getSupabaseClient } from '../lib/supabase';
import { listMatchesByTournament, type MatchWithTeams } from '../services/matchService';
import {
  buildTournamentCastUrl,
  loadLedMatchBundle,
  UNIVERSAL_CAST_WINDOW_NAME,
  type LedMatchBundle,
} from '../services/publicDisplayService';
import { listTournaments } from '../services/tournamentService';
import type { Tournament } from '../types/database';
import { BatBallLoader } from './BatBallLoader';
import { TeamCrest } from './TeamCrest';
import { TournamentStatsView } from './TournamentStatsView';

interface PublicMatchCentreViewProps {
  initialTournamentId?: string | null;
  initialMatchId?: string | null;
  onBackFromDetail?: () => void;
  onGoToSignIn?: () => void;
  standalone?: boolean;
}

export function PublicMatchCentreView({
  initialTournamentId = null,
  initialMatchId = null,
  onBackFromDetail,
  onGoToSignIn,
  standalone = true,
}: PublicMatchCentreViewProps) {
  const [tab, setTab] = useState<'matches' | 'stats'>('matches');
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(
    initialTournamentId
  );
  const [matches, setMatches] = useState<MatchWithTeams[]>([]);
  const [filter, setFilter] = useState<'all' | 'live' | 'scheduled' | 'completed'>('all');
  const [loading, setLoading] = useState(true);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(initialMatchId);
  const [matchDetail, setMatchDetail] = useState<LedMatchBundle | null>(null);
  const [detailInningsIdx, setDetailInningsIdx] = useState(0);

  const loadTournamentsAndMatches = useCallback(async () => {
    try {
      const tList = await listTournaments();
      setTournaments(tList);
      const targetId =
        selectedTournamentId && tList.some((t) => t.id === selectedTournamentId)
          ? selectedTournamentId
          : tList[0]?.id ?? null;
      if (targetId && targetId !== selectedTournamentId) {
        setSelectedTournamentId(targetId);
      }
      if (targetId) {
        const mList = await listMatchesByTournament(targetId);
        setMatches(mList);
      } else {
        setMatches([]);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTournamentId]);

  useEffect(() => {
    void loadTournamentsAndMatches();
  }, [loadTournamentsAndMatches]);

  const loadMatchScorecard = useCallback(async (mId: string) => {
    const data = await loadLedMatchBundle(mId);
    setMatchDetail(data);
    setDetailInningsIdx(Math.max(0, data.inningsBundles.length - 1));
  }, []);

  useEffect(() => {
    if (!selectedMatchId) {
      setMatchDetail(null);
      return;
    }
    void loadMatchScorecard(selectedMatchId);

    const client = getSupabaseClient();
    if (!client) return;
    const channel = client
      .channel(`public-match-${selectedMatchId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_innings', filter: `match_id=eq.${selectedMatchId}` },
        () => void loadMatchScorecard(selectedMatchId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'batting_scorecards', filter: `match_id=eq.${selectedMatchId}` },
        () => void loadMatchScorecard(selectedMatchId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bowling_scorecards', filter: `match_id=eq.${selectedMatchId}` },
        () => void loadMatchScorecard(selectedMatchId)
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [selectedMatchId, loadMatchScorecard]);

  const filteredMatches = matches.filter((m) => {
    if (filter === 'all') return true;
    if (filter === 'live') return m.status === 'live' || m.status === 'innings_break';
    if (filter === 'scheduled') return m.status === 'scheduled' || m.status === 'toss';
    return m.status === 'completed';
  });

  const activeDetailInnings =
    matchDetail?.inningsBundles[detailInningsIdx] ?? matchDetail?.inningsBundles[0] ?? null;

  const selectedTournamentObj =
    tournaments.find((t) => t.id === selectedTournamentId) ?? tournaments[0] ?? null;
  const isKnockout = isKnockoutTournament(selectedTournamentObj);

  return (
    <div className="min-h-screen bg-[#070b12] text-slate-100">
      {standalone && (
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#05080f]/95 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 sm:gap-6 px-4 sm:px-6">
            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
              Shop Steward Cricket
            </span>

            <nav className="flex items-center gap-4 sm:gap-6 text-sm font-medium">
              <button
                type="button"
                onClick={() => {
                  setSelectedMatchId(null);
                  setTab('matches');
                }}
                className={`border-b-2 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'matches'
                    ? 'border-amber-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                Match Centre
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedMatchId(null);
                  setTab('stats');
                }}
                className={`border-b-2 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'stats'
                    ? 'border-amber-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {isKnockout ? 'Bracket & Stats' : 'Points & Stats'}
              </button>
            </nav>

            {onGoToSignIn && (
              <button
                type="button"
                onClick={onGoToSignIn}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            )}
          </div>
        </header>
      )}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {selectedMatchId && matchDetail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  if (onBackFromDetail) {
                    onBackFromDetail();
                  } else {
                    setSelectedMatchId(null);
                  }
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0d1422] px-3 text-xs font-semibold text-slate-200 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Matches
              </button>

              <a
                href={buildTournamentCastUrl(matchDetail.tournament.id)}
                target={UNIVERSAL_CAST_WINDOW_NAME}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
              >
                <Monitor className="h-3.5 w-3.5" />
                Universal Cast
              </a>
            </div>

            {/* Match Header Summary */}
            <section className="rounded-xl border border-slate-800 bg-[#0d1422] p-5">
              <p className="text-xs text-slate-400">
                {matchDetail.tournament.name} · Match{' '}
                <span className="font-mono-num">{matchDetail.match.match_number}</span> ·{' '}
                {matchDetail.match.venue || 'Ground TBD'}
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[matchDetail.teamA, matchDetail.teamB].map((team) => {
                  const innBundle = matchDetail.inningsBundles.find(
                    (b) => b.innings.batting_team_id === team.id
                  );
                  return (
                    <div
                      key={team.id}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <TeamCrest
                          name={team.name}
                          shortCode={team.short_code}
                          logoUrl={team.logo_url}
                          primaryColor={team.primary_color}
                          size="sm"
                        />
                        <span className="font-display text-sm font-bold text-white">
                          {team.name}
                        </span>
                      </div>
                      <span className="font-mono-num text-base font-extrabold text-amber-400">
                        {innBundle
                          ? `${innBundle.innings.total_runs}/${innBundle.innings.wickets} (${Math.floor(innBundle.innings.legal_balls / 6)}.${innBundle.innings.legal_balls % 6})`
                          : 'Yet to bat'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {(matchDetail.match.result_summary || matchDetail.match.player_of_match_id) && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs">
                  <span className="font-semibold text-amber-300">
                    {matchDetail.match.result_summary}
                  </span>
                  {matchDetail.match.player_of_match_id &&
                    matchDetail.playersById[matchDetail.match.player_of_match_id] && (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                        <Award className="h-4 w-4" />
                        POTM:{' '}
                        {matchDetail.playersById[matchDetail.match.player_of_match_id].full_name}
                      </span>
                    )}
                </div>
              )}
            </section>

            {/* Innings Switcher */}
            {matchDetail.inningsBundles.length > 0 && (
              <>
                <div className="flex gap-2">
                  {matchDetail.inningsBundles.map((b, idx) => (
                    <button
                      key={b.innings.id}
                      type="button"
                      onClick={() => setDetailInningsIdx(idx)}
                      className={`min-h-[40px] rounded-lg px-4 text-xs font-bold ${
                        detailInningsIdx === idx
                          ? 'bg-amber-400 text-slate-950'
                          : 'border border-slate-800 bg-[#0d1422] text-slate-300'
                      }`}
                    >
                      {b.battingTeam.short_code}{' '}
                      {b.innings.innings_number >= 3 ? 'Super Over' : 'Innings'} ({b.innings.total_runs}/
                      {b.innings.wickets})
                    </button>
                  ))}
                </div>

                {activeDetailInnings && (
                  <div className="grid gap-5 lg:grid-cols-2">
                    {/* Batting Scorecard */}
                    <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1422]">
                      <div className="border-b border-slate-800 px-4 py-3">
                        <h2 className="font-display text-sm font-bold text-white">
                          {activeDetailInnings.battingTeam.name} Batting
                        </h2>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                              <th className="px-4 py-2.5">Batter</th>
                              <th className="px-2 py-2.5 text-right">R</th>
                              <th className="px-2 py-2.5 text-right">B</th>
                              <th className="px-2 py-2.5 text-right">4s</th>
                              <th className="px-2 py-2.5 text-right">6s</th>
                              <th className="px-4 py-2.5 text-right">SR</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {activeDetailInnings.battingRows.map((row) => (
                              <tr key={row.id}>
                                <td className="px-4 py-2.5">
                                  <p className="font-semibold text-white">
                                    {matchDetail.playersById[row.player_id]?.full_name ?? 'Batter'}
                                    {row.is_on_strike && <span className="ml-1 text-amber-400">*</span>}
                                  </p>
                                  <p className="text-[11px] text-slate-400">{row.dismissal_text}</p>
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num font-bold text-white">
                                  {row.runs}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                                  {row.balls_faced}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                                  {row.fours}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                                  {row.sixes}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono-num text-sky-300">
                                  {Number(row.strike_rate).toFixed(1)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="border-t border-slate-800 bg-slate-950/50 px-4 py-2.5 font-mono-num text-xs text-slate-300">
                        Extras: {activeDetailInnings.innings.extras_total} (Wd{' '}
                        {activeDetailInnings.innings.extras_wides}, Nb{' '}
                        {activeDetailInnings.innings.extras_no_balls}, B{' '}
                        {activeDetailInnings.innings.extras_byes}, LB{' '}
                        {activeDetailInnings.innings.extras_leg_byes})
                      </div>
                    </section>

                    {/* Bowling Scorecard */}
                    <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1422]">
                      <div className="border-b border-slate-800 px-4 py-3">
                        <h2 className="font-display text-sm font-bold text-white">
                          {activeDetailInnings.bowlingTeam.name} Bowling
                        </h2>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                              <th className="px-4 py-2.5">Bowler</th>
                              <th className="px-2 py-2.5 text-right">O</th>
                              <th className="px-2 py-2.5 text-right">M</th>
                              <th className="px-2 py-2.5 text-right">R</th>
                              <th className="px-2 py-2.5 text-right">W</th>
                              <th className="px-4 py-2.5 text-right">Econ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {activeDetailInnings.bowlingRows.map((row) => (
                              <tr key={row.id}>
                                <td className="px-4 py-2.5 font-semibold text-white">
                                  {matchDetail.playersById[row.player_id]?.full_name ?? 'Bowler'}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                                  {row.overs_display}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                                  {row.maidens}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                                  {row.runs_conceded}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono-num font-bold text-amber-400">
                                  {row.wickets}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono-num text-sky-300">
                                  {Number(row.economy).toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>
                )}
              </>
            )}
          </div>
        ) : tab === 'stats' ? (
          <TournamentStatsView
            tournaments={tournaments}
            selectedTournamentId={selectedTournamentId}
            onSelectTournament={setSelectedTournamentId}
          />
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  Public Match Centre
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  Live scores, upcoming fixtures, and completed match scorecards.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {tournaments.length > 0 && (
                  <select
                    value={selectedTournamentId ?? ''}
                    onChange={(e) => setSelectedTournamentId(e.target.value || null)}
                    className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white"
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

            <div className="flex flex-wrap gap-2">
              {(['all', 'live', 'scheduled', 'completed'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setFilter(statusKey)}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold capitalize ${
                    filter === statusKey
                      ? 'bg-amber-400 text-slate-950'
                      : 'border border-slate-800 bg-[#0d1422] text-slate-300 hover:text-white'
                  }`}
                >
                  {statusKey === 'scheduled' ? 'Upcoming' : statusKey}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="flex items-center justify-center rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center">
                <BatBallLoader size="md" label="Loading matches" />
              </div>
            ) : filteredMatches.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-10 text-center">
                <CalendarDays className="mx-auto h-9 w-9 text-slate-600" />
                <p className="mt-3 text-sm font-semibold text-white">No matches in this filter</p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredMatches.map((m) => (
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

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                      <span className="truncate text-xs text-slate-400">
                        {m.result_summary || m.venue || 'Venue TBD'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedMatchId(m.id)}
                        className="min-h-[36px] shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white hover:border-amber-400"
                      >
                        Scorecard
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
