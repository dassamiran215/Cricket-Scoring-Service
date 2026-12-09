import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Play } from 'lucide-react';
import { saveMatchSetupAndStart, type MatchWithTeams } from '../services/matchService';
import { pinMatchToTournamentCast } from '../services/publicDisplayService';
import { listPlayersByTeams } from '../services/tournamentService';
import type { Player } from '../types/database';
import { TeamCrest } from './TeamCrest';

interface MatchSetupWizardProps {
  match: MatchWithTeams;
  onCancel: () => void;
  onStarted: () => void;
}

export function MatchSetupWizard({ match, onCancel, onStarted }: MatchSetupWizardProps) {
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [oversPerInnings, setOversPerInnings] = useState(match.overs_per_innings);
  const [maxOversPerBowler, setMaxOversPerBowler] = useState(match.max_overs_per_bowler);
  const [playersPerSide, setPlayersPerSide] = useState(match.players_per_side);

  const [teamAXI, setTeamAXI] = useState<string[]>(match.team_a_playing_xi ?? []);
  const [teamBXI, setTeamBXI] = useState<string[]>(match.team_b_playing_xi ?? []);

  const [tossWinnerId, setTossWinnerId] = useState<string>(
    match.toss_winner_team_id ?? match.team_a_id
  );
  const [tossDecision, setTossDecision] = useState<'bat' | 'bowl'>(match.toss_decision ?? 'bat');

  const [strikerId, setStrikerId] = useState('');
  const [nonStrikerId, setNonStrikerId] = useState('');
  const [bowlerId, setBowlerId] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    listPlayersByTeams([match.team_a_id, match.team_b_id])
      .then((list) => {
        if (!active) return;
        setPlayers(list);
        if (teamAXI.length === 0) {
          setTeamAXI(
            list
              .filter((p) => p.team_id === match.team_a_id)
              .slice(0, match.players_per_side)
              .map((p) => p.id)
          );
        }
        if (teamBXI.length === 0) {
          setTeamBXI(
            list
              .filter((p) => p.team_id === match.team_b_id)
              .slice(0, match.players_per_side)
              .map((p) => p.id)
          );
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load squad players.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [match.id, match.team_a_id, match.team_b_id, match.players_per_side]);

  const teamAPlayers = players.filter((p) => p.team_id === match.team_a_id);
  const teamBPlayers = players.filter((p) => p.team_id === match.team_b_id);

  const battingFirstTeamId =
    tossDecision === 'bat'
      ? tossWinnerId
      : tossWinnerId === match.team_a_id
        ? match.team_b_id
        : match.team_a_id;

  const bowlingFirstTeamId =
    battingFirstTeamId === match.team_a_id ? match.team_b_id : match.team_a_id;

  const battingXIIds = battingFirstTeamId === match.team_a_id ? teamAXI : teamBXI;
  const bowlingXIIds = bowlingFirstTeamId === match.team_a_id ? teamAXI : teamBXI;

  const battingXIPlayers = players.filter((p) => battingXIIds.includes(p.id));
  const bowlingXIPlayers = players.filter((p) => bowlingXIIds.includes(p.id));

  // Keep default opener selections synchronized with XI changes
  useEffect(() => {
    if (battingXIPlayers.length >= 2) {
      if (!battingXIIds.includes(strikerId)) {
        setStrikerId(battingXIPlayers[0].id);
      }
      if (!battingXIIds.includes(nonStrikerId) || nonStrikerId === strikerId) {
        const second = battingXIPlayers.find((p) => p.id !== (strikerId || battingXIPlayers[0].id));
        setNonStrikerId(second?.id ?? '');
      }
    }
    if (bowlingXIPlayers.length >= 1 && !bowlingXIIds.includes(bowlerId)) {
      const preferred = bowlingXIPlayers.find(
        (p) => p.role === 'bowler' || p.role === 'all_rounder'
      );
      setBowlerId((preferred ?? bowlingXIPlayers[0]).id);
    }
  }, [battingXIIds, bowlingXIIds, battingXIPlayers, bowlingXIPlayers, strikerId, nonStrikerId, bowlerId]);

  const togglePlayer = (team: 'A' | 'B', playerId: string) => {
    const current = team === 'A' ? teamAXI : teamBXI;
    const setter = team === 'A' ? setTeamAXI : setTeamBXI;
    if (current.includes(playerId)) {
      setter(current.filter((id) => id !== playerId));
    } else if (current.length < playersPerSide) {
      setter([...current, playerId]);
    }
  };

  const handleStartMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveMatchSetupAndStart({
        match,
        oversPerInnings,
        maxOversPerBowler,
        playersPerSide,
        teamAPlayingXI: teamAXI,
        teamBPlayingXI: teamBXI,
        tossWinnerTeamId: tossWinnerId,
        tossDecision,
        openingStrikerId: strikerId,
        openingNonStrikerId: nonStrikerId,
        openingBowlerId: bowlerId,
      });
      void pinMatchToTournamentCast({
        tournamentId: match.tournament_id,
        matchId: match.id,
        config: { layout: 'tv' },
      }).catch(() => {});
      onStarted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start match.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
            aria-label="Back to fixtures"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="font-display text-xl font-bold text-white">
              Match {match.match_number} Pre-Match Setup
            </h1>
            <p className="text-xs text-slate-400">
              {match.team_a.name} vs {match.team_b.name} · Select Playing XI, Toss &amp; Openers
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-56 animate-pulse rounded-xl border border-slate-800 bg-[#0d1422]" />
      ) : (
        <form onSubmit={handleStartMatch} className="space-y-6">
          {/* 1. Match Rules */}
          <section className="grid gap-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Total Overs Per Innings
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={oversPerInnings}
                onChange={(e) => setOversPerInnings(Number(e.target.value))}
                className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Max Overs Per Bowler
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={maxOversPerBowler}
                onChange={(e) => setMaxOversPerBowler(Number(e.target.value))}
                className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num"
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
                value={playersPerSide}
                onChange={(e) => setPlayersPerSide(Number(e.target.value))}
                className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono-num"
              />
            </div>
          </section>

          {/* 2. Playing XI Selection */}
          <section className="grid gap-6 lg:grid-cols-2">
            {[
              {
                label: 'A' as const,
                team: match.team_a,
                roster: teamAPlayers,
                selected: teamAXI,
              },
              {
                label: 'B' as const,
                team: match.team_b,
                roster: teamBPlayers,
                selected: teamBXI,
              },
            ].map((side) => (
              <div
                key={side.team.id}
                className="rounded-xl border border-slate-800 bg-[#0d1422] p-5"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <TeamCrest
                      name={side.team.name}
                      shortCode={side.team.short_code}
                      logoUrl={side.team.logo_url}
                      primaryColor={side.team.primary_color}
                      size="sm"
                    />
                    <h2 className="font-display text-sm font-bold text-white">
                      {side.team.name} Playing XI
                    </h2>
                  </div>
                  <span className="text-xs font-semibold text-amber-400 font-mono-num">
                    {side.selected.length} / {playersPerSide}
                  </span>
                </div>

                {side.roster.length === 0 ? (
                  <p className="py-6 text-xs text-amber-300">
                    No players found in {side.team.name}. Add players on the Teams tab first.
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {side.roster.map((p) => {
                      const picked = side.selected.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePlayer(side.label, p.id)}
                          className={`flex min-h-[44px] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                            picked
                              ? 'border-amber-400/60 bg-amber-400/10 text-white'
                              : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span className="truncate font-medium">
                            {p.full_name}
                            {p.is_captain ? ' (C)' : ''}
                            {p.is_wicket_keeper ? ' (WK)' : ''}
                          </span>
                          {picked && <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </section>

          {/* 3. Toss & Opening Lineup */}
          <section className="grid gap-6 rounded-xl border border-slate-800 bg-[#0d1422] p-5 lg:grid-cols-2">
            <div className="space-y-4">
              <h2 className="font-display text-sm font-bold text-white">Toss Result</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Toss Won By
                  </label>
                  <select
                    value={tossWinnerId}
                    onChange={(e) => setTossWinnerId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value={match.team_a_id}>{match.team_a.name}</option>
                    <option value={match.team_b_id}>{match.team_b.name}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Elected To
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['bat', 'bowl'] as const).map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => setTossDecision(choice)}
                        className={`min-h-[42px] rounded-lg border text-xs font-bold uppercase transition ${
                          tossDecision === choice
                            ? 'border-amber-400 bg-amber-400 text-slate-950'
                            : 'border-slate-700 bg-slate-950 text-slate-300'
                        }`}
                      >
                        {choice}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Batting First:{' '}
                <strong className="text-white">
                  {battingFirstTeamId === match.team_a_id
                    ? match.team_a.name
                    : match.team_b.name}
                </strong>{' '}
                · Bowling First:{' '}
                <strong className="text-white">
                  {bowlingFirstTeamId === match.team_a_id
                    ? match.team_a.name
                    : match.team_b.name}
                </strong>
              </p>
            </div>

            <div className="space-y-4">
              <h2 className="font-display text-sm font-bold text-white">Opening Pair &amp; Bowler</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Striker</label>
                  <select
                    required
                    value={strikerId}
                    onChange={(e) => setStrikerId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">Select...</option>
                    {battingXIPlayers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Non-Striker
                  </label>
                  <select
                    required
                    value={nonStrikerId}
                    onChange={(e) => setNonStrikerId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">Select...</option>
                    {battingXIPlayers
                      .filter((p) => p.id !== strikerId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Opening Bowler
                  </label>
                  <select
                    required
                    value={bowlerId}
                    onChange={(e) => setBowlerId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">Select...</option>
                    {bowlingXIPlayers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[44px] rounded-lg border border-slate-700 px-5 py-2 text-xs font-semibold text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || battingXIPlayers.length < 2 || bowlingXIPlayers.length < 1}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber-400 px-6 py-2 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {saving ? 'Starting Match...' : 'Start Match'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
