import { getSupabaseClient } from '../lib/supabase';
import type {
  BattingScorecardRow,
  BowlingScorecardRow,
  Match,
  MatchDelivery,
  MatchEvent,
  MatchInnings,
  OverlayLayout,
  Player,
  Team,
  Tournament,
  TournamentPointRow,
} from '../types/database';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

export interface InningsScorecardBundle {
  innings: MatchInnings;
  battingTeam: Team;
  bowlingTeam: Team;
  battingRows: BattingScorecardRow[];
  bowlingRows: BowlingScorecardRow[];
  deliveries: MatchDelivery[];
}

export interface TournamentPointWithTeam extends TournamentPointRow {
  team: Team;
}

export interface LedMatchBundle {
  match: Match;
  tournament: Tournament;
  teamA: Team;
  teamB: Team;
  playersById: Record<string, Player>;
  inningsBundles: InningsScorecardBundle[];
  activeInningsBundle: InningsScorecardBundle | null;
  recentEvents: MatchEvent[];
  standings: TournamentPointWithTeam[];
  tournamentTeams: Team[];
  tournamentMatches: Match[];
}

export interface BattingLeaderRow {
  player: Player;
  team: Team;
  innings: number;
  notOuts: number;
  runs: number;
  balls: number;
  highestScore: number;
  highestNotOut: boolean;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  average: number;
  strikeRate: number;
}

export interface BowlingLeaderRow {
  player: Player;
  team: Team;
  innings: number;
  legalBalls: number;
  oversDisplay: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  bestWickets: number;
  bestRuns: number;
  economy: number;
}

export interface PotmAwardRow {
  matchId: string;
  matchNumber: number;
  stage: string;
  resultSummary: string;
  player: Player;
  team: Team;
}

export interface TournamentStatsBundle {
  tournament: Tournament;
  standings: TournamentPointWithTeam[];
  tournamentTeams: Team[];
  tournamentMatches: Match[];
  battingLeaders: BattingLeaderRow[];
  bowlingLeaders: BowlingLeaderRow[];
  potmAwards: PotmAwardRow[];
}

export interface LedWheelBundle {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
}

export type LedScreenType = 'p4' | 'tv';
export type LedDisplayScale = 'normal' | 'xl';

export interface LedDisplayConfig {
  screenType: LedScreenType;
  scale: LedDisplayScale;
  soundEnabled?: boolean;
  soundVolume?: number;
  brandLogoUrl?: string;
  activeCastMatchId?: string;
  activeCastUpdatedAt?: string;
}

export function sanitizeBrandLogoUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 260_000) {
      throw new Error('Logo file is too large after compression. Use an image under 180 KB.');
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new Error('Logo must be a valid https:// URL or uploaded PNG/JPG/WebP/SVG image.');
}

export function parseTournamentLedConfig(
  rulesJson: Record<string, unknown> | null | undefined
): Required<LedDisplayConfig> {
  const raw = rulesJson?.ledDisplay as Partial<LedDisplayConfig> | undefined;
  const rootLogo = typeof rulesJson?.brandLogoUrl === 'string' ? rulesJson.brandLogoUrl : '';
  const parsedVol =
    typeof raw?.soundVolume === 'number' && Number.isFinite(raw.soundVolume)
      ? Math.max(0, Math.min(100, Math.round(raw.soundVolume)))
      : 40;
  return {
    screenType: raw?.screenType === 'tv' ? 'tv' : 'p4',
    scale: raw?.scale === 'xl' ? 'xl' : 'normal',
    soundEnabled: raw?.soundEnabled !== false,
    soundVolume: parsedVol,
    brandLogoUrl: typeof raw?.brandLogoUrl === 'string' && raw.brandLogoUrl ? raw.brandLogoUrl : rootLogo,
    activeCastMatchId: typeof raw?.activeCastMatchId === 'string' ? raw.activeCastMatchId : '',
    activeCastUpdatedAt: typeof raw?.activeCastUpdatedAt === 'string' ? raw.activeCastUpdatedAt : '',
  };
}

export async function broadcastLedConfig(
  channelTargetId: string,
  config: Partial<LedDisplayConfig>
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const channel = client.channel(`led-config-${channelTargetId}`);
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      void client.removeChannel(channel);
      resolve();
    };
    const timeout = window.setTimeout(finish, 900);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel
          .send({
            type: 'broadcast',
            event: 'led_config',
            payload: config,
          })
          .finally(() => {
            window.clearTimeout(timeout);
            window.setTimeout(finish, 120);
          });
      }
    });
  });
}

export async function persistTournamentLedConfig(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  config: Partial<LedDisplayConfig>
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const existing = (rulesJson?.ledDisplay as Partial<LedDisplayConfig> | undefined) ?? {};
  const cleaned: Partial<LedDisplayConfig> = { ...existing };
  if (config.screenType !== undefined) cleaned.screenType = config.screenType;
  if (config.scale !== undefined) cleaned.scale = config.scale;
  if (config.soundEnabled !== undefined) cleaned.soundEnabled = config.soundEnabled;
  if (typeof config.soundVolume === 'number' && Number.isFinite(config.soundVolume)) {
    cleaned.soundVolume = Math.max(0, Math.min(100, Math.round(config.soundVolume)));
  }
  if (config.brandLogoUrl !== undefined) cleaned.brandLogoUrl = config.brandLogoUrl;
  if (config.activeCastMatchId !== undefined) {
    cleaned.activeCastMatchId = config.activeCastMatchId;
    cleaned.activeCastUpdatedAt = config.activeCastUpdatedAt ?? new Date().toISOString();
  }
  const nextRules: Record<string, unknown> = {
    ...(rulesJson ?? {}),
    ledDisplay: cleaned,
  };
  await client.from('tournaments').update({ rules_json: nextRules }).eq('id', tournamentId);
}

export async function persistTournamentBrandLogo(
  tournamentId: string,
  rulesJson: Record<string, unknown> | null | undefined,
  rawLogoUrl: string
): Promise<Record<string, unknown>> {
  const client = requireClient();
  const safeLogo = sanitizeBrandLogoUrl(rawLogoUrl);
  const existingLed = (rulesJson?.ledDisplay as Partial<LedDisplayConfig> | undefined) ?? {};
  const nextRules: Record<string, unknown> = {
    ...(rulesJson ?? {}),
    brandLogoUrl: safeLogo,
    ledDisplay: {
      ...existingLed,
      brandLogoUrl: safeLogo,
    },
  };
  const { error } = await client
    .from('tournaments')
    .update({ rules_json: nextRules })
    .eq('id', tournamentId);
  if (error) throw error;
  return nextRules;
}

export function buildLedScreenUrl(
  matchId: string,
  screenType: LedScreenType = 'p4',
  scale: LedDisplayScale = 'normal'
): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ led: matchId, screen: screenType, size: scale });
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export function buildTournamentCastUrl(
  tournamentId: string,
  screenType: LedScreenType = 'p4',
  scale: LedDisplayScale = 'normal'
): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ cast: tournamentId, screen: screenType, size: scale });
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export interface CastResolutionResult {
  tournament: Tournament;
  activeMatchId: string | null;
  savedConfig: Required<LedDisplayConfig>;
}

export async function resolveTournamentCastMatchId(
  tournamentId: string
): Promise<CastResolutionResult> {
  const client = requireClient();
  const [{ data: tData, error: tErr }, { data: mData, error: mErr }] = await Promise.all([
    client.from('tournaments').select('*').eq('id', tournamentId).single(),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', tournamentId)
      .order('match_number', { ascending: true }),
  ]);
  if (tErr) throw tErr;
  if (mErr) throw mErr;

  const tournament = tData as Tournament;
  const matches = (mData ?? []) as Match[];
  const savedConfig = parseTournamentLedConfig(tournament.rules_json);

  const liveMatches = matches.filter(
    (m) => m.status === 'live' || m.status === 'innings_break'
  );
  const liveMatch =
    liveMatches.length > 0
      ? [...liveMatches].sort(
          (a, b) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
            b.match_number - a.match_number
        )[0]
      : null;

  const pinnedMatch = savedConfig.activeCastMatchId
    ? matches.find((m) => m.id === savedConfig.activeCastMatchId) ?? null
    : null;

  let activeMatchId: string | null = null;

  if (liveMatch) {
    if (
      pinnedMatch &&
      pinnedMatch.id !== liveMatch.id &&
      savedConfig.activeCastUpdatedAt &&
      new Date(savedConfig.activeCastUpdatedAt).getTime() >
        new Date(liveMatch.updated_at).getTime()
    ) {
      activeMatchId = pinnedMatch.id;
    } else {
      activeMatchId = liveMatch.id;
    }
  } else if (pinnedMatch) {
    activeMatchId = pinnedMatch.id;
  } else {
    const completed = matches
      .filter((m) => m.status === 'completed')
      .sort(
        (a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
          b.match_number - a.match_number
      );
    if (completed.length > 0) {
      activeMatchId = completed[0].id;
    } else {
      const upcoming = matches.find((m) => m.status === 'scheduled' || m.status === 'toss');
      activeMatchId = upcoming?.id ?? matches[0]?.id ?? null;
    }
  }

  return {
    tournament,
    activeMatchId,
    savedConfig,
  };
}

export function buildWheelLedScreenUrl(
  tournamentId: string,
  screenType: LedScreenType = 'p4',
  scale: LedDisplayScale = 'normal'
): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ wheel: tournamentId, screen: screenType, size: scale });
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export async function loadLedWheelBundle(tournamentId: string): Promise<LedWheelBundle> {
  const client = requireClient();
  const [{ data: tData, error: tErr }, { data: ttData, error: ttErr }, { data: mData, error: mErr }] =
    await Promise.all([
      client.from('tournaments').select('*').eq('id', tournamentId).single(),
      client
        .from('tournament_teams')
        .select('team:teams(*)')
        .eq('tournament_id', tournamentId)
        .order('created_at', { ascending: true }),
      client
        .from('matches')
        .select('*')
        .eq('tournament_id', tournamentId)
        .order('match_number', { ascending: true }),
    ]);
  if (tErr) throw tErr;
  if (ttErr) throw ttErr;
  if (mErr) throw mErr;

  const teams = ((ttData ?? []) as unknown as { team: Team | null }[])
    .map((r) => r.team)
    .filter((t): t is Team => Boolean(t));

  return {
    tournament: tData as Tournament,
    teams,
    matches: (mData ?? []) as Match[],
  };
}

export function buildPublicCentreUrl(tournamentId?: string | null): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams({ public: '1' });
  if (tournamentId) params.set('t', tournamentId);
  if (typeof window === 'undefined') {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${window.location.origin}${normalizedBase}?${params.toString()}`;
}

export async function updateMatchLedLayout(
  matchId: string,
  layout: OverlayLayout
): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('matches')
    .update({ active_overlay_layout: layout })
    .eq('id', matchId);
  if (error) throw error;
}

export async function loadLedMatchBundle(matchId: string): Promise<LedMatchBundle> {
  const client = requireClient();

  const { data: matchData, error: matchErr } = await client
    .from('matches')
    .select(
      '*, team_a:teams!matches_team_a_id_fkey(*), team_b:teams!matches_team_b_id_fkey(*), tournament:tournaments(*)'
    )
    .eq('id', matchId)
    .single();

  if (matchErr) throw matchErr;

  const matchRow = matchData as Match & {
    team_a: Team;
    team_b: Team;
    tournament: Tournament;
  };

  const [
    { data: playersData, error: playersErr },
    { data: inningsData, error: innErr },
    { data: batData, error: batErr },
    { data: bowlData, error: bowlErr },
    { data: delData, error: delErr },
    { data: evtData, error: evtErr },
    { data: ptsData, error: ptsErr },
    { data: ttData, error: ttErr },
    { data: allMData, error: allMErr },
  ] = await Promise.all([
    client
      .from('players')
      .select('*')
      .in('team_id', [matchRow.team_a_id, matchRow.team_b_id]),
    client
      .from('match_innings')
      .select('*')
      .eq('match_id', matchId)
      .order('innings_number', { ascending: true }),
    client
      .from('batting_scorecards')
      .select('*')
      .eq('match_id', matchId)
      .order('batting_position', { ascending: true }),
    client
      .from('bowling_scorecards')
      .select('*')
      .eq('match_id', matchId)
      .order('bowling_order', { ascending: true }),
    client
      .from('match_deliveries')
      .select('*')
      .eq('match_id', matchId)
      .eq('is_undone', false)
      .order('sequence_no', { ascending: true }),
    client
      .from('match_events')
      .select('*')
      .eq('match_id', matchId)
      .order('created_at', { ascending: false })
      .limit(12),
    client
      .from('tournament_points')
      .select('*, team:teams(*)')
      .eq('tournament_id', matchRow.tournament_id)
      .order('points', { ascending: false })
      .order('net_run_rate', { ascending: false }),
    client
      .from('tournament_teams')
      .select('team:teams(*)')
      .eq('tournament_id', matchRow.tournament_id)
      .order('created_at', { ascending: true }),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', matchRow.tournament_id)
      .order('match_number', { ascending: true }),
  ]);

  if (playersErr) throw playersErr;
  if (innErr) throw innErr;
  if (batErr) throw batErr;
  if (bowlErr) throw bowlErr;
  if (delErr) throw delErr;
  if (evtErr) throw evtErr;
  if (ptsErr) throw ptsErr;
  if (ttErr) throw ttErr;
  if (allMErr) throw allMErr;

  const playersById: Record<string, Player> = {};
  for (const p of (playersData ?? []) as Player[]) {
    playersById[p.id] = p;
  }

  const inningsList = (inningsData ?? []) as MatchInnings[];
  const batRows = (batData ?? []) as BattingScorecardRow[];
  const bowlRows = (bowlData ?? []) as BowlingScorecardRow[];
  const deliveries = (delData ?? []) as MatchDelivery[];

  const normalizedInnings = inningsList.map((inn) => {
    const innDeliveries = deliveries.filter((d) => d.innings_id === inn.id);
    if (innDeliveries.length > 0) {
      const delRuns = innDeliveries.reduce((sum, d) => sum + (d.total_runs ?? 0), 0);
      return { ...inn, total_runs: delRuns };
    }
    return { ...inn };
  });

  const inn1Normalized = normalizedInnings.find((i) => i.innings_number === 1);
  const inn3Normalized = normalizedInnings.find((i) => i.innings_number === 3);

  const inningsBundles: InningsScorecardBundle[] = normalizedInnings.map((inn) => {
    const battingTeam = inn.batting_team_id === matchRow.team_a_id ? matchRow.team_a : matchRow.team_b;
    const bowlingTeam = inn.bowling_team_id === matchRow.team_a_id ? matchRow.team_a : matchRow.team_b;
    const normalizedTarget =
      inn.innings_number === 2 && inn1Normalized
        ? inn1Normalized.total_runs + 1
        : inn.innings_number === 4 && inn3Normalized
          ? inn3Normalized.total_runs + 1
          : inn.target_runs;
    return {
      innings: { ...inn, target_runs: normalizedTarget },
      battingTeam,
      bowlingTeam,
      battingRows: batRows.filter((b) => b.innings_id === inn.id),
      bowlingRows: bowlRows.filter((b) => b.innings_id === inn.id),
      deliveries: deliveries.filter((d) => d.innings_id === inn.id),
    };
  });

  const activeInningsBundle =
    inningsBundles.find((b) => b.innings.innings_number === matchRow.current_innings_number) ??
    inningsBundles[inningsBundles.length - 1] ??
    null;

  const tournamentTeams = ((ttData ?? []) as unknown as { team: Team | null }[])
    .map((r) => r.team)
    .filter((t): t is Team => Boolean(t));

  return {
    match: matchRow,
    tournament: matchRow.tournament,
    teamA: matchRow.team_a,
    teamB: matchRow.team_b,
    playersById,
    inningsBundles,
    activeInningsBundle,
    recentEvents: (evtData ?? []) as MatchEvent[],
    standings: (ptsData ?? []) as TournamentPointWithTeam[],
    tournamentTeams,
    tournamentMatches: (allMData ?? []) as Match[],
  };
}

export async function loadTournamentStats(tournamentId: string): Promise<TournamentStatsBundle> {
  const client = requireClient();

  const [
    { data: tournamentData, error: tErr },
    { data: ptsData, error: ptsErr },
    { data: batData, error: batErr },
    { data: bowlData, error: bowlErr },
    { data: matchesData, error: mErr },
    { data: teamsData, error: teamErr },
    { data: ttData, error: ttErr },
    { data: playersData, error: playerErr },
  ] = await Promise.all([
    client.from('tournaments').select('*').eq('id', tournamentId).single(),
    client
      .from('tournament_points')
      .select('*, team:teams(*)')
      .eq('tournament_id', tournamentId)
      .order('points', { ascending: false })
      .order('net_run_rate', { ascending: false }),
    client.from('batting_scorecards').select('*').eq('tournament_id', tournamentId),
    client.from('bowling_scorecards').select('*').eq('tournament_id', tournamentId),
    client
      .from('matches')
      .select('*')
      .eq('tournament_id', tournamentId)
      .order('match_number', { ascending: true }),
    client.from('teams').select('*'),
    client
      .from('tournament_teams')
      .select('team_id')
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: true }),
    client.from('players').select('*'),
  ]);

  if (tErr) throw tErr;
  if (ptsErr) throw ptsErr;
  if (batErr) throw batErr;
  if (bowlErr) throw bowlErr;
  if (mErr) throw mErr;
  if (teamErr) throw teamErr;
  if (ttErr) throw ttErr;
  if (playerErr) throw playerErr;

  const teamsById = new Map<string, Team>();
  for (const t of (teamsData ?? []) as Team[]) {
    teamsById.set(t.id, t);
  }

  const tournamentTeams = ((ttData ?? []) as { team_id: string }[])
    .map((r) => teamsById.get(r.team_id))
    .filter((t): t is Team => Boolean(t));

  const playersById = new Map<string, Player>();
  for (const p of (playersData ?? []) as Player[]) {
    playersById.set(p.id, p);
  }

  // Batting aggregation
  const batAgg = new Map<
    string,
    {
      innings: number;
      notOuts: number;
      runs: number;
      balls: number;
      highestScore: number;
      highestNotOut: boolean;
      fours: number;
      sixes: number;
      fifties: number;
      hundreds: number;
    }
  >();

  for (const row of (batData ?? []) as BattingScorecardRow[]) {
    const played = row.balls_faced > 0 || row.runs > 0 || row.is_out || row.is_retired_hurt;
    if (!played) continue;

    const cur = batAgg.get(row.player_id) ?? {
      innings: 0,
      notOuts: 0,
      runs: 0,
      balls: 0,
      highestScore: 0,
      highestNotOut: false,
      fours: 0,
      sixes: 0,
      fifties: 0,
      hundreds: 0,
    };

    cur.innings += 1;
    if (!row.is_out) cur.notOuts += 1;
    cur.runs += row.runs;
    cur.balls += row.balls_faced;
    cur.fours += row.fours;
    cur.sixes += row.sixes;
    if (row.runs >= 100) cur.hundreds += 1;
    else if (row.runs >= 50) cur.fifties += 1;

    if (
      row.runs > cur.highestScore ||
      (row.runs === cur.highestScore && !row.is_out && !cur.highestNotOut)
    ) {
      cur.highestScore = row.runs;
      cur.highestNotOut = !row.is_out;
    }

    batAgg.set(row.player_id, cur);
  }

  const battingLeaders: BattingLeaderRow[] = [];
  for (const [playerId, s] of batAgg.entries()) {
    const player = playersById.get(playerId);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;

    const dismissals = s.innings - s.notOuts;
    const average = dismissals > 0 ? s.runs / dismissals : s.runs;
    const strikeRate = s.balls > 0 ? (s.runs / s.balls) * 100 : 0;

    battingLeaders.push({
      player,
      team,
      ...s,
      average,
      strikeRate,
    });
  }
  battingLeaders.sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate);

  // Bowling aggregation
  const bowlAgg = new Map<
    string,
    {
      innings: number;
      legalBalls: number;
      maidens: number;
      runsConceded: number;
      wickets: number;
      bestWickets: number;
      bestRuns: number;
    }
  >();

  for (const row of (bowlData ?? []) as BowlingScorecardRow[]) {
    if (row.legal_balls === 0 && row.runs_conceded === 0 && row.wickets === 0) continue;

    const cur = bowlAgg.get(row.player_id) ?? {
      innings: 0,
      legalBalls: 0,
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      bestWickets: -1,
      bestRuns: 9999,
    };

    cur.innings += 1;
    cur.legalBalls += row.legal_balls;
    cur.maidens += row.maidens;
    cur.runsConceded += row.runs_conceded;
    cur.wickets += row.wickets;

    if (
      row.wickets > cur.bestWickets ||
      (row.wickets === cur.bestWickets && row.runs_conceded < cur.bestRuns)
    ) {
      cur.bestWickets = row.wickets;
      cur.bestRuns = row.runs_conceded;
    }

    bowlAgg.set(row.player_id, cur);
  }

  const bowlingLeaders: BowlingLeaderRow[] = [];
  for (const [playerId, s] of bowlAgg.entries()) {
    const player = playersById.get(playerId);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;

    const oversDisplay = `${Math.floor(s.legalBalls / 6)}.${s.legalBalls % 6}`;
    const economy = s.legalBalls > 0 ? (s.runsConceded / s.legalBalls) * 6 : 0;

    bowlingLeaders.push({
      player,
      team,
      innings: s.innings,
      legalBalls: s.legalBalls,
      oversDisplay,
      maidens: s.maidens,
      runsConceded: s.runsConceded,
      wickets: s.wickets,
      bestWickets: Math.max(0, s.bestWickets),
      bestRuns: s.bestWickets >= 0 ? s.bestRuns : 0,
      economy,
    });
  }
  bowlingLeaders.sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const potmAwards: PotmAwardRow[] = [];
  for (const m of (matchesData ?? []) as Match[]) {
    if (!m.player_of_match_id) continue;
    const player = playersById.get(m.player_of_match_id);
    const team = player ? teamsById.get(player.team_id) : undefined;
    if (!player || !team) continue;
    potmAwards.push({
      matchId: m.id,
      matchNumber: m.match_number,
      stage: m.stage,
      resultSummary: m.result_summary,
      player,
      team,
    });
  }

  return {
    tournament: tournamentData as Tournament,
    standings: (ptsData ?? []) as TournamentPointWithTeam[],
    tournamentTeams,
    tournamentMatches: (matchesData ?? []) as Match[],
    battingLeaders,
    bowlingLeaders,
    potmAwards,
  };
}
