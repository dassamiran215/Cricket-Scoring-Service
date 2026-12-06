import { Trophy } from 'lucide-react';
import { computeKnockoutProgress } from '../engine/knockoutEngine';
import type { Match, Team, Tournament } from '../types/database';
import { TeamCrest } from './TeamCrest';

interface KnockoutBracketViewProps {
  tournament: Tournament;
  enrolledTeams: Team[];
  matches: Match[];
  ledMode?: boolean;
  isP4?: boolean;
}

export function KnockoutBracketView({
  tournament,
  enrolledTeams,
  matches,
  ledMode = false,
  isP4 = false,
}: KnockoutBracketViewProps) {
  const progress = computeKnockoutProgress({ tournament, enrolledTeams, matches });
  const teamsById = new Map<string, Team>(enrolledTeams.map((t) => [t.id, t]));
  const championTeam = progress.championTeamId
    ? teamsById.get(progress.championTeamId) ?? null
    : null;

  const surfaceClass = ledMode
    ? isP4
      ? 'border-2 border-slate-700 bg-[#0A0F1A]'
      : 'border border-slate-800 bg-[#0d1422]'
    : 'border border-slate-800 bg-[#0d1422]';

  if (enrolledTeams.length === 0 && matches.length === 0) {
    return (
      <div className={`rounded-xl p-10 text-center ${surfaceClass}`}>
        <Trophy className="mx-auto h-9 w-9 text-slate-600" />
        <p className="mt-3 text-base font-semibold text-white">Knockout Bracket Not Started</p>
        <p className="mt-1 text-xs text-slate-400">
          Enroll teams and schedule Round 1 matches to see live Qualified and Eliminated status.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {championTeam && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-amber-400 bg-amber-950/25 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400 text-slate-950">
              <Trophy className="h-6 w-6" />
            </div>
            <div>
              <p className="font-display text-xs font-black uppercase tracking-widest text-amber-300">
                Tournament Champion
              </p>
              <p className="font-display text-xl font-black text-white sm:text-2xl">
                {championTeam.name}
              </p>
            </div>
          </div>
          <TeamCrest
            name={championTeam.name}
            shortCode={championTeam.short_code}
            logoUrl={championTeam.logo_url}
            primaryColor={championTeam.primary_color}
            size="md"
          />
        </div>
      )}

      {/* Round-by-Round Bracket Columns */}
      <div className="flex gap-4 overflow-x-auto pb-2">
        {progress.rounds.map((round) => (
          <section
            key={round.roundNumber}
            className={`min-w-[270px] flex-1 space-y-3 rounded-xl p-4 ${surfaceClass}`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div>
                <p className="font-display text-sm font-black uppercase tracking-wide text-amber-400">
                  {round.name}
                </p>
                <p className="font-mono-num text-[11px] text-slate-400">
                  {round.matches.length} Match{round.matches.length === 1 ? '' : 'es'}
                  {round.byeTeamIds.length > 0
                    ? ` · ${round.byeTeamIds.length} Bye${round.byeTeamIds.length === 1 ? '' : 's'}`
                    : ''}
                </p>
              </div>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                  round.isComplete
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : round.locked
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-slate-800 text-slate-300'
                }`}
              >
                {round.isComplete ? 'Done' : round.locked ? 'Locked' : 'Rolling Entry'}
              </span>
            </div>

            {round.matches.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No matches paired yet in this round.
              </p>
            ) : (
              <div className="space-y-3">
                {round.matches.map((m) => {
                  const teamA = teamsById.get(m.team_a_id);
                  const teamB = teamsById.get(m.team_b_id);
                  const isDone = m.status === 'completed' && Boolean(m.winner_team_id);

                  return (
                    <div
                      key={m.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/75 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-mono-num font-bold">Match {m.match_number}</span>
                        <span
                          className={
                            m.status === 'live'
                              ? 'font-bold text-amber-400'
                              : isDone
                                ? 'text-slate-400'
                                : 'text-sky-300'
                          }
                        >
                          {m.result_type === 'super_over'
                            ? 'Super Over'
                            : m.status.replace('_', ' ')}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {[
                          { id: m.team_a_id, team: teamA },
                          { id: m.team_b_id, team: teamB },
                        ].map(({ id, team }) => {
                          const won = isDone && m.winner_team_id === id;
                          const lost = isDone && m.winner_team_id !== id;
                          return (
                            <div
                              key={id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                                won
                                  ? 'border-emerald-500/45 bg-emerald-950/35'
                                  : lost
                                    ? 'border-red-500/35 bg-red-950/25 opacity-80'
                                    : 'border-slate-800/80 bg-slate-900/50'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                {team && (
                                  <TeamCrest
                                    name={team.name}
                                    shortCode={team.short_code}
                                    logoUrl={team.logo_url}
                                    primaryColor={team.primary_color}
                                    size="sm"
                                  />
                                )}
                                <span
                                  className={`truncate text-xs font-bold ${
                                    lost ? 'text-slate-400 line-through' : 'text-white'
                                  }`}
                                >
                                  {team?.name ?? 'Team'}
                                </span>
                              </div>
                              {won ? (
                                <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300">
                                  Qualified
                                </span>
                              ) : lost ? (
                                <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider bg-red-500/20 text-red-300">
                                  Eliminated
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>

                      {m.result_summary && (
                        <p className="mt-2 truncate text-[11px] font-medium text-amber-300">
                          {m.result_summary}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {round.byeTeamIds.length > 0 && (
              <div className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  Lucky Bye (Auto-Qualified)
                </p>
                {round.byeTeamIds.map((bid) => {
                  const team = teamsById.get(bid);
                  return (
                    <div
                      key={bid}
                      className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5"
                    >
                      <span className="truncate text-xs font-bold text-white">
                        {team?.name ?? 'Team'}
                      </span>
                      <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black uppercase text-emerald-300">
                        Bye · Qualified
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Team Qualification Status Board (hidden on LED compact view to keep P4 readable) */}
      {!ledMode && enrolledTeams.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-[#0d1422] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <h3 className="font-display text-sm font-bold text-white">
              All Enrolled Teams ({enrolledTeams.length})
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="text-emerald-300">Green = Qualified</span>
              <span className="text-red-300">Red = Eliminated</span>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {Object.values(progress.teamStatusById).map((rec) => {
              const badgeClass =
                rec.status === 'champion'
                  ? 'border-amber-400 bg-amber-400 text-slate-950'
                  : rec.status === 'qualified' || rec.status === 'bye'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : rec.status === 'eliminated'
                      ? 'border-red-500/40 bg-red-500/15 text-red-300'
                      : rec.status === 'paired'
                        ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300';

              return (
                <div
                  key={rec.team.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <TeamCrest
                      name={rec.team.name}
                      shortCode={rec.team.short_code}
                      logoUrl={rec.team.logo_url}
                      primaryColor={rec.team.primary_color}
                      size="sm"
                    />
                    <span className="truncate text-xs font-bold text-white">{rec.team.name}</span>
                  </div>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-black uppercase ${badgeClass}`}
                  >
                    {rec.statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
