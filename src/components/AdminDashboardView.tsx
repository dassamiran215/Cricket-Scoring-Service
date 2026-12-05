import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Play, Plus, Trash2, Trophy, UserCheck } from 'lucide-react';
import {
  createMatchFixture,
  deleteMatchFixture,
  listMatchesByTournament,
  type MatchWithTeams,
} from '../services/matchService';
import {
  createTournament,
  FORMAT_PRESETS,
  listTeams,
  listTournaments,
  listTournamentTeams,
  registerTeamInTournament,
  removeTeamFromTournament,
  updateTournamentStatus,
  type TournamentTeamWithDetails,
} from '../services/tournamentService';
import type {
  MatchFormat,
  MatchStage,
  MatchStatus,
  Profile,
  Team,
  Tournament,
  TournamentStatus,
} from '../types/database';
import { TeamCrest } from './TeamCrest';

interface AdminDashboardViewProps {
  profile: Profile | null;
  schemaReady: boolean;
  selectedTournamentId: string | null;
  onSelectTournament: (id: string | null) => void;
  onOpenMatchSetup: (match: MatchWithTeams) => void;
  onScoreMatch: (matchId: string) => void;
}

export function AdminDashboardView({
  profile,
  schemaReady,
  selectedTournamentId,
  onSelectTournament,
  onOpenMatchSetup,
  onScoreMatch,
}: AdminDashboardViewProps) {
  const isAdmin = profile?.role === 'admin';
  const canCreateMatch = profile?.role === 'admin' || profile?.role === 'scorer';

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [allTeams, setAllTeams] = useState<Team[]>([]);
  const [enrolledTeams, setEnrolledTeams] = useState<TournamentTeamWithDetails[]>([]);
  const [matches, setMatches] = useState<MatchWithTeams[]>([]);
  const [matchFilter, setMatchFilter] = useState<'all' | 'scheduled' | 'live' | 'completed'>('all');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
  const [tRulesSummary, setTRulesSummary] = useState('');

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

  const loadTournamentsAndTeams = useCallback(async () => {
    if (!schemaReady) return;
    setLoading(true);
    setError(null);
    try {
      const [tList, teamList] = await Promise.all([listTournaments(), listTeams()]);
      setTournaments(tList);
      setAllTeams(teamList);

      if (tList.length > 0 && (!selectedTournamentId || !tList.some((t) => t.id === selectedTournamentId))) {
        onSelectTournament(tList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tournaments.');
    } finally {
      setLoading(false);
    }
  }, [schemaReady, selectedTournamentId, onSelectTournament]);

  const loadTournamentDetails = useCallback(async () => {
    if (!schemaReady || !selectedTournamentId) {
      setEnrolledTeams([]);
      setMatches([]);
      return;
    }
    try {
      const [tt, mList] = await Promise.all([
        listTournamentTeams(selectedTournamentId),
        listMatchesByTournament(selectedTournamentId),
      ]);
      setEnrolledTeams(tt);
      setMatches(mList);
      setMNumber(mList.length + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tournament details.');
    }
  }, [schemaReady, selectedTournamentId]);

  useEffect(() => {
    void loadTournamentsAndTeams();
  }, [loadTournamentsAndTeams]);

  useEffect(() => {
    void loadTournamentDetails();
  }, [loadTournamentDetails]);

  const activeTournament = tournaments.find((t) => t.id === selectedTournamentId) ?? null;

  useEffect(() => {
    if (activeTournament) {
      setMFormat(activeTournament.match_format);
      setMOvers(activeTournament.default_overs);
      setMMaxBowler(activeTournament.default_max_overs_per_bowler);
      setMVenue(activeTournament.location || '');
    }
  }, [activeTournament]);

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
        rulesSummary: tRulesSummary,
      });
      setTName('');
      setShowNewTournament(false);
      await loadTournamentsAndTeams();
      onSelectTournament(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tournament.');
    }
  };

  const handleEnrollTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournamentId || !teamToEnroll) return;
    setError(null);
    try {
      await registerTeamInTournament(selectedTournamentId, teamToEnroll, enrollGroup);
      setTeamToEnroll('');
      await loadTournamentDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enroll team.');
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

  const filteredMatches = matches.filter((m) => {
    if (matchFilter === 'all') return true;
    if (matchFilter === 'live') return m.status === 'live' || m.status === 'innings_break';
    if (matchFilter === 'scheduled') return m.status === 'scheduled' || m.status === 'toss';
    return m.status === 'completed' || m.status === 'abandoned';
  });

  const availableTeamsToEnroll = allTeams.filter(
    (team) => !enrolledTeams.some((et) => et.team_id === team.id)
  );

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
              className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-lime-400 focus:outline-none"
            >
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.match_format})
                </option>
              ))}
            </select>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowNewTournament((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-lime-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300 whitespace-nowrap"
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
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Location / Ground</label>
            <input
              type="text"
              value={tLocation}
              onChange={(e) => setTLocation(e.target.value)}
              placeholder="Taluka Stadium"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Season</label>
            <input
              type="text"
              value={tSeason}
              onChange={(e) => setTSeason(e.target.value)}
              placeholder="2026"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Format</label>
            <select
              value={tFormat}
              onChange={(e) => handleFormatChange(e.target.value as MatchFormat, 'tournament')}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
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
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num focus:border-lime-400 focus:outline-none"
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
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num focus:border-lime-400 focus:outline-none"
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
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num focus:border-lime-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Wide Penalty Runs</label>
            <select
              value={tWideRuns}
              onChange={(e) => setTWideRuns(Number(e.target.value))}
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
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
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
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
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Custom Rules Note</label>
            <input
              type="text"
              value={tRulesSummary}
              onChange={(e) => setTRulesSummary(e.target.value)}
              placeholder="Powerplay 3 overs, tennis ball"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
            />
          </div>

          <div className="flex justify-end sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-lime-400 px-5 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300"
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
                    ).then(loadTournamentsAndTeams)
                  }
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-semibold text-lime-400 focus:outline-none"
                >
                  <option value="upcoming">upcoming</option>
                  <option value="live">live</option>
                  <option value="completed">completed</option>
                </select>
              )}
            </div>

            {isAdmin && (
              <form onSubmit={handleEnrollTeam} className="space-y-2">
                <label className="block text-xs font-medium text-slate-300">
                  Enroll Team in Tournament
                </label>
                <div className="flex gap-2">
                  <select
                    value={teamToEnroll}
                    onChange={(e) => setTeamToEnroll(e.target.value)}
                    className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                  >
                    <option value="">Select team...</option>
                    {availableTeamsToEnroll.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.short_code})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={enrollGroup}
                    onChange={(e) => setEnrollGroup(e.target.value)}
                    placeholder="Group A"
                    className="min-h-[40px] w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!teamToEnroll}
                    className="min-h-[40px] rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-800/80 border-t border-slate-800 pt-2">
              {enrolledTeams.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">
                  No teams enrolled yet. Create teams in the Teams tab and enroll them here.
                </p>
              ) : (
                enrolledTeams.map((et) => (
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
                        <p className="text-[11px] text-slate-400">{et.group_name}</p>
                      </div>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          void removeTeamFromTournament(activeTournament.id, et.team_id).then(
                            loadTournamentDetails
                          )
                        }
                        className="p-1.5 text-slate-500 hover:text-red-400"
                        aria-label={`Remove ${et.team.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))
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

              {canCreateMatch && (
                <button
                  type="button"
                  onClick={() => setShowNewMatch((v) => !v)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-lime-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300 whitespace-nowrap"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  {showNewMatch ? 'Cancel' : 'Create Fixture'}
                </button>
              )}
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
                    Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    value={mScheduledAt}
                    onChange={(e) => setMScheduledAt(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  />
                </div>

                <div className="flex justify-end sm:col-span-3">
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-lime-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-lime-300"
                  >
                    Save Match Fixture
                  </button>
                </div>
              </form>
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
                              ? 'font-semibold text-lime-400'
                              : m.status === 'completed'
                                ? 'text-slate-300'
                                : 'text-amber-300'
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
                        <p className="text-xs font-medium text-lime-300">{m.result_summary}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {canCreateMatch && (m.status === 'scheduled' || m.status === 'toss') && (
                        <button
                          type="button"
                          onClick={() => onOpenMatchSetup(m)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-lime-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300 whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Match Setup
                        </button>
                      )}
                      {canCreateMatch && (m.status === 'live' || m.status === 'innings_break') && (
                        <button
                          type="button"
                          onClick={() => onScoreMatch(m.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-lime-400/50 bg-lime-400/15 px-3.5 py-2 text-xs font-bold text-lime-300 transition hover:bg-lime-400/25 whitespace-nowrap"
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
        </div>
      )}
    </div>
  );
}
