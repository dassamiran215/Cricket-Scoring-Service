import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Play, Radio } from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { ConnectionAndAuthView } from './components/ConnectionAndAuthView';
import { LiveScoringView } from './components/LiveScoringView';
import { MatchSetupWizard } from './components/MatchSetupWizard';
import { TeamCrest } from './components/TeamCrest';
import { TeamsManagerView } from './components/TeamsManagerView';
import { TopNav, type AppRoute } from './components/TopNav';
import { getSupabaseClient } from './lib/supabase';
import {
  checkHasAnyAdmin,
  fetchCurrentProfile,
  listProfiles,
  verifySchemaReadiness,
  type SchemaVerificationResult,
} from './services/authService';
import { listMatchesByTournament, type MatchWithTeams } from './services/matchService';
import { listTournaments } from './services/tournamentService';
import type { Profile, Tournament } from './types/database';

export default function App() {
  const [route, setRoute] = useState<AppRoute>('matches');
  const [schemaStatus, setSchemaStatus] = useState<SchemaVerificationResult | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [allProfiles, setAllProfiles] = useState<Profile[]>([]);

  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null);
  const [setupMatch, setSetupMatch] = useState<MatchWithTeams | null>(null);
  const [scoringMatchId, setScoringMatchId] = useState<string | null>(null);

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [overviewMatches, setOverviewMatches] = useState<MatchWithTeams[]>([]);

  const schemaReady = Boolean(
    schemaStatus?.configured &&
      schemaStatus.connected &&
      schemaStatus.missingTables.length === 0
  );

  const loadSessionAndSchema = useCallback(async () => {
    try {
      const readiness = await verifySchemaReadiness();
      setSchemaStatus(readiness);

      if (readiness.configured && readiness.connected && readiness.missingTables.length === 0) {
        const [currentProf, adminExists, tList] = await Promise.all([
          fetchCurrentProfile().catch(() => null),
          checkHasAnyAdmin().catch(() => null),
          listTournaments().catch(() => [] as Tournament[]),
        ]);
        setProfile(currentProf);
        setHasAdmin(adminExists);
        setTournaments(tList);

        if (tList.length > 0 && !selectedTournamentId) {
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
      setLoadingInit(false);
    }
  }, [selectedTournamentId]);

  useEffect(() => {
    void loadSessionAndSchema();
    const client = getSupabaseClient();
    if (!client) return;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange(() => {
      void loadSessionAndSchema();
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [loadSessionAndSchema]);

  useEffect(() => {
    if (!schemaReady || !selectedTournamentId || !profile) {
      setOverviewMatches([]);
      return;
    }
    listMatchesByTournament(selectedTournamentId)
      .then(setOverviewMatches)
      .catch(() => setOverviewMatches([]));
  }, [schemaReady, selectedTournamentId, profile, route, setupMatch, scoringMatchId]);

  if (loadingInit) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070b12] text-sm text-slate-400">
        Loading CricPulse...
      </div>
    );
  }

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
        />
      </div>
    );
  }

  const canManageMatches = profile.role === 'admin' || profile.role === 'scorer';

  return (
    <div className="min-h-screen bg-[#070b12] pb-20 text-slate-100 md:pb-8">
      <TopNav
        activeRoute={route}
        onNavigate={(next) => {
          setSetupMatch(null);
          setScoringMatchId(null);
          setRoute(next);
        }}
        profile={profile}
        onPrimaryAction={() => {
          setSetupMatch(null);
          setScoringMatchId(null);
          setRoute('account');
        }}
      />

      <main className="px-4 py-6 sm:px-6">
        {scoringMatchId ? (
          <LiveScoringView
            matchId={scoringMatchId}
            onExit={() => setScoringMatchId(null)}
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
        ) : route === 'tournaments' ? (
          <AdminDashboardView
            profile={profile}
            schemaReady={schemaReady}
            selectedTournamentId={selectedTournamentId}
            onSelectTournament={setSelectedTournamentId}
            onOpenMatchSetup={(m) => setSetupMatch(m)}
            onScoreMatch={(id) => setScoringMatchId(id)}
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
              {tournaments.length > 0 && (
                <select
                  value={selectedTournamentId ?? ''}
                  onChange={(e) => setSelectedTournamentId(e.target.value || null)}
                  className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-lime-400 focus:outline-none"
                >
                  {tournaments.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.match_format})
                    </option>
                  ))}
                </select>
              )}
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
                  className="mt-4 min-h-[42px] rounded-lg bg-lime-400 px-5 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300"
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
                              ? 'font-semibold text-lime-400'
                              : m.status === 'completed'
                                ? 'text-slate-300'
                                : 'text-amber-300'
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

                    <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3">
                      <span className="truncate text-xs text-slate-400">
                        {m.result_summary || m.venue || 'Venue TBD'}
                      </span>
                      {canManageMatches && (m.status === 'scheduled' || m.status === 'toss') && (
                        <button
                          type="button"
                          onClick={() => setSetupMatch(m)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-lime-300 whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Setup
                        </button>
                      )}
                      {canManageMatches && (m.status === 'live' || m.status === 'innings_break') && (
                        <button
                          type="button"
                          onClick={() => setScoringMatchId(m.id)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-lime-400/50 bg-lime-400/15 px-3 py-1.5 text-xs font-bold text-lime-300 hover:bg-lime-400/25 whitespace-nowrap"
                        >
                          <Radio className="h-3.5 w-3.5" />
                          Score Live
                        </button>
                      )}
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
