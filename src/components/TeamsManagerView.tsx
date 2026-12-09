import { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Plus, Trash2, UserPlus, Users, X } from 'lucide-react';
import {
  createPlayer,
  createTeam,
  deletePlayer,
  deleteTeam,
  listPlayersByTeam,
  listTeams,
  updateTeamLogo,
} from '../services/tournamentService';
import type { BattingStyle, Player, PlayerRole, Profile, Team } from '../types/database';
import { TeamCrest } from './TeamCrest';

async function processLogoImageFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  const isPng = file.type === 'image/png' || lower.endsWith('.png');
  const isJpg =
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg');

  if (!isPng && !isJpg) {
    throw new Error('Please upload a PNG or JPG image file.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });

    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const targetW = Math.max(1, Math.round((img.width || maxDim) * scale));
    const targetH = Math.max(1, Math.round((img.height || maxDim) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas unavailable for image upload.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    return isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface TeamsManagerViewProps {
  profile: Profile | null;
  schemaReady: boolean;
}

const COLOR_SWATCHES = ['#fbbf24', '#38bdf8', '#f43f5e', '#a78bfa', '#fb923c', '#e2e8f0'];

export function TeamsManagerView({ profile, schemaReady }: TeamsManagerViewProps) {
  const canEdit = profile?.role === 'admin' || profile?.role === 'scorer';

  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [loadingPlayers, setLoadingPlayers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New team form
  const [showNewTeam, setShowNewTeam] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [homeVillage, setHomeVillage] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoFileName, setLogoFileName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#fbbf24');
  const [savingTeam, setSavingTeam] = useState(false);
  const [updatingSquadLogo, setUpdatingSquadLogo] = useState(false);

  // New player form
  const [playerName, setPlayerName] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState('');
  const [battingStyle, setBattingStyle] = useState<BattingStyle>('right_hand');
  const [bowlingStyle, setBowlingStyle] = useState('right_arm_medium');
  const [playerRole, setPlayerRole] = useState<PlayerRole>('all_rounder');
  const [isCaptain, setIsCaptain] = useState(false);
  const [isWicketKeeper, setIsWicketKeeper] = useState(false);
  const [savingPlayer, setSavingPlayer] = useState(false);

  const loadTeams = useCallback(async () => {
    if (!schemaReady) return;
    setLoadingTeams(true);
    setError(null);
    try {
      const list = await listTeams();
      setTeams(list);
      setSelectedTeamId((prev) =>
        prev && list.some((t) => t.id === prev) ? prev : list[0]?.id ?? null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load teams.');
    } finally {
      setLoadingTeams(false);
    }
  }, [schemaReady]);

  const loadPlayers = useCallback(async () => {
    if (!schemaReady || !selectedTeamId) {
      setPlayers([]);
      return;
    }
    setLoadingPlayers(true);
    try {
      const list = await listPlayersByTeam(selectedTeamId);
      setPlayers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load squad players.');
    } finally {
      setLoadingPlayers(false);
    }
  }, [schemaReady, selectedTeamId]);

  useEffect(() => {
    void loadTeams();
  }, [loadTeams]);

  useEffect(() => {
    void loadPlayers();
  }, [loadPlayers]);

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTeam(true);
    setError(null);
    try {
      const created = await createTeam({
        name: teamName,
        shortCode,
        homeVillage,
        logoUrl,
        primaryColor,
      });
      setTeamName('');
      setShortCode('');
      setHomeVillage('');
      setLogoUrl('');
      setLogoFileName('');
      setShowNewTeam(false);
      await loadTeams();
      setSelectedTeamId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create team.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleNewTeamLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await processLogoImageFile(file);
      setLogoUrl(dataUrl);
      setLogoFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load logo image.');
    }
  };

  const handleUpdateSelectedTeamLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!selectedTeamId) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUpdatingSquadLogo(true);
    setError(null);
    try {
      const dataUrl = await processLogoImageFile(file);
      const updated = await updateTeamLogo(selectedTeamId, dataUrl);
      setTeams((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update team logo.');
    } finally {
      setUpdatingSquadLogo(false);
    }
  };

  const handleDeleteTeam = async (teamId: string) => {
    setError(null);
    try {
      await deleteTeam(teamId);
      await loadTeams();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot delete team with existing matches.');
    }
  };

  const handleCreatePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    setSavingPlayer(true);
    setError(null);
    try {
      await createPlayer({
        teamId: selectedTeamId,
        fullName: playerName,
        jerseyNumber: jerseyNumber ? Number(jerseyNumber) : null,
        battingStyle,
        bowlingStyle,
        role: playerRole,
        isCaptain,
        isWicketKeeper,
      });
      setPlayerName('');
      setJerseyNumber('');
      setIsCaptain(false);
      setIsWicketKeeper(false);
      await loadPlayers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add player.');
    } finally {
      setSavingPlayer(false);
    }
  };

  const handleDeletePlayer = async (playerId: string) => {
    setError(null);
    try {
      await deletePlayer(playerId);
      await loadPlayers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove player.');
    }
  };

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;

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
            Club Teams &amp; Player Squads
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Register village and club teams with logos, colors, and full playing squads.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowNewTeam((v) => !v)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            {showNewTeam ? 'Close Form' : 'New Team'}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {showNewTeam && canEdit && (
        <form
          onSubmit={handleCreateTeam}
          className="grid gap-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Team Name</label>
            <input
              type="text"
              required
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Royal Village Strikers"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Short Code (2–6 chars)
            </label>
            <input
              type="text"
              required
              maxLength={6}
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase())}
              placeholder="RVS"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm uppercase text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Village / Town
            </label>
            <input
              type="text"
              value={homeVillage}
              onChange={(e) => setHomeVillage(e.target.value)}
              placeholder="Pune Rural"
              className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Team Logo (PNG / JPG)
            </label>
            <div className="flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5">
              {logoUrl && (
                <img
                  src={logoUrl}
                  alt="Logo preview"
                  className="h-7 w-7 shrink-0 rounded object-cover border border-slate-700"
                />
              )}
              <label className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-200 hover:text-amber-300">
                <ImagePlus className="h-4 w-4 shrink-0 text-amber-400" />
                <span className="truncate">
                  {logoFileName ? logoFileName : 'Upload PNG / JPG (auto logo if empty)'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                  onChange={(e) => void handleNewTeamLogoChange(e)}
                  className="sr-only"
                />
              </label>
              {logoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setLogoUrl('');
                    setLogoFileName('');
                  }}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-white"
                  aria-label="Remove logo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-2 lg:col-span-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-400">Broadcast Accent:</span>
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setPrimaryColor(swatch)}
                  className={`h-7 w-7 rounded-md border-2 transition ${
                    primaryColor === swatch ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: swatch }}
                  aria-label={`Select color ${swatch}`}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={savingTeam}
              className="min-h-[42px] rounded-lg bg-amber-400 px-5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
            >
              {savingTeam ? 'Creating...' : 'Save Team'}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Teams List */}
        <section className="rounded-xl border border-slate-800 bg-[#0d1422] lg:col-span-5">
          <div className="border-b border-slate-800 px-4 py-3">
            <h2 className="font-display text-sm font-bold text-white">
              Registered Teams ({teams.length})
            </h2>
          </div>

          {loadingTeams ? (
            <div className="space-y-2 p-4">
              <div className="h-12 animate-pulse rounded-lg bg-slate-900" />
              <div className="h-12 animate-pulse rounded-lg bg-slate-900" />
            </div>
          ) : teams.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-2 text-sm font-medium text-slate-300">No teams created yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Create your first club or village team to start building squads.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {teams.map((team) => {
                const active = team.id === selectedTeamId;
                return (
                  <div
                    key={team.id}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition ${
                      active ? 'bg-slate-900/90' : 'hover:bg-slate-900/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedTeamId(team.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <TeamCrest
                        name={team.name}
                        shortCode={team.short_code}
                        logoUrl={team.logo_url}
                        primaryColor={team.primary_color}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{team.name}</p>
                        <p className="truncate text-xs text-slate-400">
                          {team.short_code}
                          {team.home_village ? ` · ${team.home_village}` : ''}
                        </p>
                      </div>
                    </button>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteTeam(team.id)}
                        className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 transition hover:text-red-400"
                        aria-label={`Delete ${team.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Squad Roster */}
        <section className="rounded-xl border border-slate-800 bg-[#0d1422] lg:col-span-7">
          {!selectedTeam ? (
            <div className="p-8 text-center text-sm text-slate-400">
              Select a team to view and manage its player roster.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
                <div className="flex items-center gap-3">
                  <TeamCrest
                    name={selectedTeam.name}
                    shortCode={selectedTeam.short_code}
                    logoUrl={selectedTeam.logo_url}
                    primaryColor={selectedTeam.primary_color}
                    size="sm"
                  />
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">
                      {selectedTeam.name} Squad
                    </h2>
                    <p className="text-xs text-slate-400 font-mono-num">
                      {players.length} Players
                    </p>
                  </div>
                </div>
                {canEdit && (
                  <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/60 hover:text-amber-300">
                    <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
                    <span>{updatingSquadLogo ? 'Uploading...' : 'Upload Logo (PNG/JPG)'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      disabled={updatingSquadLogo}
                      onChange={(e) => void handleUpdateSelectedTeamLogo(e)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>

              {canEdit && (
                <form
                  onSubmit={handleCreatePlayer}
                  className="grid gap-3 border-b border-slate-800 bg-slate-950/50 p-4 sm:grid-cols-6"
                >
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      required
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Player full name"
                      className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={jerseyNumber}
                      onChange={(e) => setJerseyNumber(e.target.value)}
                      placeholder="No."
                      className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none font-mono-num"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <select
                      value={playerRole}
                      onChange={(e) => setPlayerRole(e.target.value as PlayerRole)}
                      className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value="batsman">Batsman</option>
                      <option value="bowler">Bowler</option>
                      <option value="all_rounder">All-Rounder</option>
                      <option value="wicket_keeper">Wicket-Keeper</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <select
                      value={battingStyle}
                      onChange={(e) => setBattingStyle(e.target.value as BattingStyle)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
                    >
                      <option value="right_hand">Right-Hand Bat</option>
                      <option value="left_hand">Left-Hand Bat</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <select
                      value={bowlingStyle}
                      onChange={(e) => setBowlingStyle(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
                    >
                      <option value="right_arm_medium">Right-Arm Medium</option>
                      <option value="right_arm_fast">Right-Arm Fast</option>
                      <option value="right_arm_offbreak">Right-Arm Off-Spin</option>
                      <option value="right_arm_legbreak">Right-Arm Leg-Spin</option>
                      <option value="left_arm_medium">Left-Arm Medium/Fast</option>
                      <option value="left_arm_orthodox">Left-Arm Orthodox</option>
                      <option value="none">Non-Bowler</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:col-span-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={isCaptain}
                        onChange={(e) => setIsCaptain(e.target.checked)}
                        className="h-4 w-4 accent-amber-400"
                      />
                      Capt
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={isWicketKeeper}
                        onChange={(e) => setIsWicketKeeper(e.target.checked)}
                        className="h-4 w-4 accent-amber-400"
                      />
                      WK
                    </label>
                    <button
                      type="submit"
                      disabled={savingPlayer}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50 whitespace-nowrap"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </form>
              )}

              {loadingPlayers ? (
                <div className="space-y-2 p-4">
                  <div className="h-10 animate-pulse rounded bg-slate-900" />
                  <div className="h-10 animate-pulse rounded bg-slate-900" />
                </div>
              ) : players.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No players added to {selectedTeam.name} yet. Add at least 11 players for full
                  matches.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">#</th>
                        <th className="px-4 py-2.5 font-medium">Player</th>
                        <th className="px-4 py-2.5 font-medium">Role</th>
                        <th className="px-4 py-2.5 font-medium">Style</th>
                        {canEdit && <th className="px-4 py-2.5 text-right font-medium">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {players.map((p, idx) => (
                        <tr key={p.id} className="hover:bg-slate-900/40">
                          <td className="px-4 py-2.5 font-mono-num text-slate-400">
                            {p.jersey_number ?? idx + 1}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-white">
                            {p.full_name}
                            {p.is_captain && (
                              <span className="ml-1.5 text-amber-400">(C)</span>
                            )}
                            {p.is_wicket_keeper && (
                              <span className="ml-1.5 text-sky-400">(WK)</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-300 capitalize">
                            {p.role.replace('_', ' ')}
                          </td>
                          <td className="px-4 py-2.5 text-slate-400">
                            {p.batting_style === 'left_hand' ? 'LHB' : 'RHB'}
                            {p.bowling_style !== 'none' ? ` · ${p.bowling_style.replace(/_/g, ' ')}` : ''}
                          </td>
                          {canEdit && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => void handleDeletePlayer(p.id)}
                                className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded text-slate-500 hover:text-red-400"
                                aria-label={`Remove ${p.full_name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
