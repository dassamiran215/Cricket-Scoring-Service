import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Edit3,
  Flag,
  RefreshCw,
  RotateCcw,
  WifiOff,
} from 'lucide-react';
import {
  computeMatchResult,
  replayInnings,
  type ComputedInningsState,
  type DeliveryInput,
} from '../engine/cricketEngine';
import { getSupabaseClient } from '../lib/supabase';
import {
  buildInningsRules,
  editDeliveryInDb,
  endInningsManually,
  finalizeMatchAndStandings,
  loadLiveMatchBundle,
  recordDeliveryInDb,
  startSecondInnings,
  undoLastDeliveryInDb,
  type LiveMatchBundle,
} from '../services/scoringService';
import type { ExtraType, Player, WicketType } from '../types/database';
import {
  BowlerSelectModal,
  EditDeliveriesModal,
  ExtrasModal,
  WicketModal,
} from './ScoringModals';
import { TeamCrest } from './TeamCrest';

interface LiveScoringViewProps {
  matchId: string;
  onExit: () => void;
}

type SyncState = 'synced' | 'syncing' | 'offline';

function getQueueKey(inningsId: string): string {
  return `cricpulse_queue_${inningsId}`;
}

function readPendingQueue(inningsId: string): DeliveryInput[] {
  try {
    const raw = window.localStorage.getItem(getQueueKey(inningsId));
    return raw ? (JSON.parse(raw) as DeliveryInput[]) : [];
  } catch {
    return [];
  }
}

function writePendingQueue(inningsId: string, queue: DeliveryInput[]): void {
  try {
    if (queue.length === 0) {
      window.localStorage.removeItem(getQueueKey(inningsId));
    } else {
      window.localStorage.setItem(getQueueKey(inningsId), JSON.stringify(queue));
    }
  } catch {
    // ignore storage quota issues
  }
}

export function LiveScoringView({ matchId, onExit }: LiveScoringViewProps) {
  const [bundle, setBundle] = useState<LiveMatchBundle | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryInput[]>([]);
  const [pendingQueue, setPendingQueue] = useState<DeliveryInput[]>([]);
  const [selectedBowlerId, setSelectedBowlerId] = useState<string>('');
  const [overthrowPending, setOverthrowPending] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('synced');

  // Modals
  const [extrasModal, setExtrasModal] = useState<'wide' | 'no_ball' | 'bye' | 'leg_bye' | null>(
    null
  );
  const [showWicketModal, setShowWicketModal] = useState(false);
  const [showBowlerModal, setShowBowlerModal] = useState<'required' | 'optional' | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);

  // 2nd innings openers & match result state
  const [inn2StrikerId, setInn2StrikerId] = useState('');
  const [inn2NonStrikerId, setInn2NonStrikerId] = useState('');
  const [inn2BowlerId, setInn2BowlerId] = useState('');
  const [potmId, setPotmId] = useState('');
  const [transitioning, setTransitioning] = useState(false);

  const flushingRef = useRef(false);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const data = await loadLiveMatchBundle(matchId);
      setBundle(data);

      const innId = data.activeInnings?.id;
      const queued = innId ? readPendingQueue(innId) : [];
      setPendingQueue(queued);

      // Merge DB deliveries + any unsynced local deliveries deduplicated by clientDeliveryId
      const seen = new Set(data.deliveries.map((d) => d.clientDeliveryId));
      const merged = [...data.deliveries, ...queued.filter((q) => !seen.has(q.clientDeliveryId))];
      setDeliveries(merged);

      if (data.activeInnings?.current_bowler_id) {
        setSelectedBowlerId(data.activeInnings.current_bowler_id);
      }
      if (queued.length > 0) {
        setSyncState('offline');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load match.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Compute deterministic innings state from rules + deliveries
  const { rules, state } = useMemo(() => {
    if (!bundle || !bundle.activeInnings) {
      return { rules: null, state: null };
    }
    const r = buildInningsRules(
      bundle.tournament,
      bundle.match,
      bundle.activeInnings,
      deliveries
    );
    try {
      const s = replayInnings(r, deliveries, {
        declared:
          bundle.activeInnings.is_completed &&
          bundle.activeInnings.completion_reason === 'declared',
      });
      return { rules: r, state: s };
    } catch (err) {
      return { rules: r, state: null, replayError: err };
    }
  }, [bundle, deliveries]);

  // Keep selected bowler aligned with computed state and auto-prompt at end of over
  useEffect(() => {
    if (!state) return;
    if (state.awaitingNewBowler) {
      setShowBowlerModal('required');
    } else if (state.currentBowlerId && !selectedBowlerId) {
      setSelectedBowlerId(state.currentBowlerId);
    }
  }, [state?.awaitingNewBowler, state?.legalBalls]);

  // Pre-fill 2nd innings openers when 1st innings completes
  useEffect(() => {
    if (!bundle || !state || !bundle.activeInnings) return;
    if (state.isCompleted && bundle.activeInnings.innings_number === 1) {
      const nextBattingIsA = bundle.activeInnings.bowling_team_id === bundle.teamA.id;
      const nextBatXIIds = nextBattingIsA
        ? bundle.match.team_a_playing_xi
        : bundle.match.team_b_playing_xi;
      const nextBowlXIIds = nextBattingIsA
        ? bundle.match.team_b_playing_xi
        : bundle.match.team_a_playing_xi;

      const nextBatters = (nextBattingIsA ? bundle.teamAPlayers : bundle.teamBPlayers).filter(
        (p) => nextBatXIIds.length === 0 || nextBatXIIds.includes(p.id)
      );
      const nextBowlers = (nextBattingIsA ? bundle.teamBPlayers : bundle.teamAPlayers).filter(
        (p) => nextBowlXIIds.length === 0 || nextBowlXIIds.includes(p.id)
      );

      if (nextBatters.length >= 2) {
        if (!inn2StrikerId) setInn2StrikerId(nextBatters[0].id);
        if (!inn2NonStrikerId) setInn2NonStrikerId(nextBatters[1].id);
      }
      if (nextBowlers.length >= 1 && !inn2BowlerId) {
        setInn2BowlerId(nextBowlers[0].id);
      }
    }
  }, [bundle, state?.isCompleted]);

  // Flush queued offline deliveries when network returns
  const flushOfflineQueue = useCallback(async () => {
    if (!bundle || !bundle.activeInnings || !rules || flushingRef.current) return;
    const innId = bundle.activeInnings.id;
    const queue = readPendingQueue(innId);
    if (queue.length === 0) return;

    flushingRef.current = true;
    setSyncState('syncing');
    try {
      let currentPrior = deliveries.filter(
        (d) => !queue.some((q) => q.clientDeliveryId === d.clientDeliveryId)
      );
      const remaining = [...queue];

      while (remaining.length > 0) {
        const nextItem = remaining[0];
        const res = await recordDeliveryInDb({
          tournament: bundle.tournament,
          match: bundle.match,
          innings: bundle.activeInnings,
          rules,
          priorDeliveries: currentPrior,
          newDelivery: nextItem,
          playersById: bundle.playersById,
        });
        currentPrior = res.updatedDeliveries;
        remaining.shift();
        writePendingQueue(innId, remaining);
        setPendingQueue([...remaining]);
      }
      setSyncState('synced');
      await loadData();
    } catch {
      setSyncState('offline');
    } finally {
      flushingRef.current = false;
    }
  }, [bundle, rules, deliveries, loadData]);

  useEffect(() => {
    const onOnline = () => {
      void flushOfflineQueue();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushOfflineQueue]);

  // Realtime sync across multiple scoring/viewing devices
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    const channel = client
      .channel(`live-scorer-${matchId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_deliveries', filter: `match_id=eq.${matchId}` },
        () => {
          if (!flushingRef.current && pendingQueue.length === 0) {
            void loadData();
          }
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [matchId, pendingQueue.length, loadData]);

  const submitDelivery = async (partial: {
    runsOffBat: number;
    extraType: ExtraType;
    extraRuns: number;
    overthrowRuns?: number;
    noBallExtraSubType?: 'none' | 'bye' | 'leg_bye';
    isWicket?: boolean;
    wicketType?: WicketType | null;
    dismissedPlayerId?: string | null;
    fielderId?: string | null;
    newBatsmanId?: string | null;
    battersCrossed?: boolean;
  }) => {
    if (!bundle || !bundle.activeInnings || !rules || !state) return;
    if (state.isCompleted) return;

    const bowlerToUse =
      state.awaitingNewBowler || !selectedBowlerId
        ? selectedBowlerId
        : selectedBowlerId || state.currentBowlerId || '';

    if (
      state.awaitingNewBowler &&
      (!bowlerToUse || bowlerToUse === state.lastCompletedOverBowlerId)
    ) {
      setShowBowlerModal('required');
      return;
    }

    const nextSeq =
      deliveries.filter((d) => !d.isUndone).reduce((max, d) => Math.max(max, d.sequenceNo), 0) + 1;

    const newDelivery: DeliveryInput = {
      clientDeliveryId: crypto.randomUUID(),
      sequenceNo: nextSeq,
      bowlerId: bowlerToUse,
      runsOffBat: partial.runsOffBat,
      extraType: partial.extraType,
      extraRuns: partial.extraRuns,
      overthrowRuns: partial.overthrowRuns ?? overthrowPending,
      noBallExtraSubType: partial.noBallExtraSubType,
      isWicket: partial.isWicket,
      wicketType: partial.wicketType ?? null,
      dismissedPlayerId: partial.dismissedPlayerId ?? null,
      fielderId: partial.fielderId ?? null,
      newBatsmanId: partial.newBatsmanId ?? null,
      battersCrossed: partial.battersCrossed,
    };

    setOverthrowPending(0);

    // Validate optimistically before writing
    try {
      replayInnings(rules, [...deliveries, newDelivery]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid delivery.');
      return;
    }

    setError(null);
    const prior = deliveries;
    const optimistic = [...deliveries, newDelivery];
    setDeliveries(optimistic);
    setSyncState('syncing');

    try {
      const res = await recordDeliveryInDb({
        tournament: bundle.tournament,
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        priorDeliveries: prior,
        newDelivery,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      setSyncState('synced');
    } catch {
      const innId = bundle.activeInnings.id;
      const updatedQueue = [...readPendingQueue(innId), newDelivery];
      writePendingQueue(innId, updatedQueue);
      setPendingQueue(updatedQueue);
      setSyncState('offline');
    }
  };

  const handleUndo = async () => {
    if (!bundle || !bundle.activeInnings || !rules) return;
    if (pendingQueue.length > 0) {
      // Remove last queued delivery locally if offline
      const nextQ = pendingQueue.slice(0, -1);
      writePendingQueue(bundle.activeInnings.id, nextQ);
      setPendingQueue(nextQ);
      setDeliveries(deliveries.slice(0, -1));
      if (nextQ.length === 0) setSyncState('synced');
      return;
    }

    setSyncState('syncing');
    setError(null);
    try {
      const res = await undoLastDeliveryInDb({
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        deliveries,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      if (res.state.currentBowlerId) {
        setSelectedBowlerId(res.state.currentBowlerId);
      }
      setSyncState('synced');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to undo last ball.');
      setSyncState('offline');
    }
  };

  const handleEditBall = async (
    sequenceNo: number,
    patch: {
      runsOffBat: number;
      extraType: ExtraType;
      extraRuns: number;
      overthrowRuns: number;
    }
  ) => {
    if (!bundle || !bundle.activeInnings || !rules) return;
    setSyncState('syncing');
    setError(null);
    try {
      const res = await editDeliveryInDb({
        match: bundle.match,
        innings: bundle.activeInnings,
        rules,
        deliveries,
        sequenceNo,
        patch,
        playersById: bundle.playersById,
      });
      setDeliveries(res.updatedDeliveries);
      setSyncState('synced');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to edit delivery.');
      setSyncState('offline');
    }
  };

  const handleEndInningsManual = async () => {
    if (!bundle || !bundle.activeInnings || !state) return;
    setTransitioning(true);
    try {
      await endInningsManually({
        match: bundle.match,
        innings: bundle.activeInnings,
        state,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to end innings.');
    } finally {
      setTransitioning(false);
    }
  };

  const handleStartSecondInnings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !bundle.activeInnings) return;
    setTransitioning(true);
    setError(null);
    try {
      await startSecondInnings({
        match: bundle.match,
        firstInnings: bundle.activeInnings,
        openingStrikerId: inn2StrikerId,
        openingNonStrikerId: inn2NonStrikerId,
        openingBowlerId: inn2BowlerId,
      });
      setSelectedBowlerId(inn2BowlerId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start 2nd innings.');
    } finally {
      setTransitioning(false);
    }
  };

  const handleFinalizeMatch = async () => {
    if (!bundle || !state) return;
    setTransitioning(true);
    setError(null);
    try {
      const updatedInningsList = bundle.inningsList.map((i) =>
        i.id === bundle.activeInnings?.id
          ? {
              ...i,
              total_runs: state.totalRuns,
              wickets: state.wickets,
              legal_balls: state.legalBalls,
              is_completed: true,
            }
          : i
      );
      await finalizeMatchAndStandings({
        tournament: bundle.tournament,
        match: bundle.match,
        teamA: bundle.teamA,
        teamB: bundle.teamB,
        inningsList: updatedInningsList,
        playerOfMatchId: potmId || null,
      });
      onExit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finalize match.');
    } finally {
      setTransitioning(false);
    }
  };

  if (loading || !bundle || !bundle.activeInnings || !state) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Matches
        </button>
        <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-8 text-center text-sm text-slate-300">
          {error || 'Loading live scoring console...'}
        </div>
      </div>
    );
  }

  const { match, tournament, teamA, teamB, activeInnings, playersById } = bundle;
  const battingTeam = activeInnings.batting_team_id === teamA.id ? teamA : teamB;
  const bowlingTeam = activeInnings.bowling_team_id === teamA.id ? teamA : teamB;

  const battingXIIds =
    battingTeam.id === teamA.id ? match.team_a_playing_xi : match.team_b_playing_xi;
  const bowlingXIIds =
    bowlingTeam.id === teamA.id ? match.team_a_playing_xi : match.team_b_playing_xi;

  const battingXIPlayers = (
    battingTeam.id === teamA.id ? bundle.teamAPlayers : bundle.teamBPlayers
  ).filter((p) => battingXIIds.length === 0 || battingXIIds.includes(p.id));

  const bowlingXIPlayers = (
    bowlingTeam.id === teamA.id ? bundle.teamAPlayers : bundle.teamBPlayers
  ).filter((p) => bowlingXIIds.length === 0 || bowlingXIIds.includes(p.id));

  const striker = state.strikerId ? state.batters[state.strikerId] : null;
  const nonStriker = state.nonStrikerId ? state.batters[state.nonStrikerId] : null;
  const activeBowlerId = selectedBowlerId || state.currentBowlerId || '';
  const activeBowler = activeBowlerId ? state.bowlers[activeBowlerId] : null;

  const inn1Summary = bundle.inningsList.find((i) => i.innings_number === 1);
  const chaseSummary =
    activeInnings.innings_number === 2 && inn1Summary
      ? computeMatchResult({
          team1Id: inn1Summary.batting_team_id,
          team1Name: inn1Summary.batting_team_id === teamA.id ? teamA.name : teamB.name,
          team1Runs: inn1Summary.total_runs,
          team2Id: activeInnings.batting_team_id,
          team2Name: battingTeam.name,
          team2Runs: state.totalRuns,
          team2Wickets: state.wickets,
          playersPerSide: match.players_per_side,
        })
      : null;

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-6">
      {/* Top Bar + Real Sync Indicator */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Matches
        </button>

        <div className="flex items-center gap-2">
          {syncState === 'synced' ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-lime-400">
              <CheckCircle2 className="h-4 w-4" />
              Synced
            </span>
          ) : syncState === 'syncing' ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Syncing...
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void flushOfflineQueue()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 text-xs font-semibold text-amber-300"
            >
              <WifiOff className="h-3.5 w-3.5" />
              Offline · {pendingQueue.length} pending (Retry)
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Broadcast Scoreboard Header */}
      <section className="rounded-xl border border-slate-800 bg-[#0d1422] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <TeamCrest
              name={battingTeam.name}
              shortCode={battingTeam.short_code}
              logoUrl={battingTeam.logo_url}
              primaryColor={battingTeam.primary_color}
              size="md"
            />
            <div>
              <p className="text-xs text-slate-400">
                Match {match.match_number} ·{' '}
                {activeInnings.innings_number === 1 ? '1st Innings' : '2nd Innings'} · vs{' '}
                {bowlingTeam.short_code}
              </p>
              <h1 className="font-display text-lg font-bold text-white">{battingTeam.name}</h1>
            </div>
          </div>

          <div className="text-right">
            <p className="font-mono-num text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              {state.totalRuns}
              <span className="text-lime-400">/{state.wickets}</span>
            </p>
            <p className="font-mono-num text-xs text-slate-300">
              Overs {state.oversDisplay} / {match.overs_per_innings} · CRR{' '}
              {state.currentRunRate.toFixed(2)}
            </p>
          </div>
        </div>

        {state.targetRuns !== null && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
            <span className="font-semibold text-lime-300">
              Target <span className="font-mono-num">{state.targetRuns}</span> · Need{' '}
              <span className="font-mono-num">{state.runsRequired}</span> off{' '}
              <span className="font-mono-num">{state.ballsRemaining}</span> balls
            </span>
            {state.requiredRunRate !== null && (
              <span className="font-mono-num text-slate-300">
                RRR {state.requiredRunRate.toFixed(2)}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Active Batters & Bowler */}
      {!state.isCompleted && (
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#0d1422] p-4">
            {[striker, nonStriker].map((b, idx) =>
              b ? (
                <div
                  key={b.playerId}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${
                    idx === 0 ? 'bg-slate-900/90' : 'bg-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">
                      {playersById[b.playerId]?.full_name ?? 'Batter'}
                      {idx === 0 && <span className="ml-1 text-lime-400">*</span>}
                    </p>
                    <p className="font-mono-num text-[11px] text-slate-400">
                      4s: {b.fours} · 6s: {b.sixes} · SR {b.strikeRate.toFixed(1)}
                    </p>
                  </div>
                  <p className="font-mono-num text-base font-bold text-white">
                    {b.runs}
                    <span className="ml-1 text-xs font-normal text-slate-400">
                      ({b.ballsFaced})
                    </span>
                  </p>
                </div>
              ) : null
            )}
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0d1422] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-400">Current Bowler</p>
                <p className="truncate text-sm font-bold text-white">
                  {playersById[activeBowlerId]?.full_name ?? 'Select Bowler'}
                </p>
                <p className="mt-1 font-mono-num text-xs text-slate-300">
                  {activeBowler
                    ? `${activeBowler.oversDisplay}-${activeBowler.maidens}-${activeBowler.runsConceded}-${activeBowler.wickets} · Econ ${activeBowler.economy.toFixed(2)}`
                    : '0.0-0-0-0'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBowlerModal('optional')}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:border-lime-400/50"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Change
              </button>
            </div>

            <div className="mt-3 border-t border-slate-800/80 pt-2.5">
              <p className="mb-1.5 text-[11px] text-slate-400">
                This Over ({state.currentOverDeliveries.length} balls)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {state.currentOverDeliveries.length === 0 ? (
                  <span className="text-xs text-slate-500">New over starting</span>
                ) : (
                  state.currentOverDeliveries.map((d) => (
                    <span
                      key={d.clientDeliveryId}
                      className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-md px-2 font-mono-num text-xs font-bold ${
                        d.isWicket
                          ? 'bg-red-500/25 text-red-200 border border-red-400/40'
                          : d.isBoundarySix
                            ? 'bg-lime-400 text-slate-950'
                            : d.isBoundaryFour
                              ? 'bg-sky-400/20 text-sky-200 border border-sky-400/40'
                              : 'bg-slate-900 text-slate-200 border border-slate-700'
                      }`}
                    >
                      {d.label}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Scoring Keypad OR Innings Transition / Match Result */}
      {state.isCompleted ? (
        activeInnings.innings_number === 1 ? (
          <section className="space-y-4 rounded-xl border border-lime-500/30 bg-[#0d1422] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  1st Innings Complete ({state.totalRuns}/{state.wickets})
                </h2>
                <p className="text-xs text-lime-300">
                  Target for {bowlingTeam.name}:{' '}
                  <strong className="font-mono-num">{state.totalRuns + 1}</strong> runs in{' '}
                  {match.overs_per_innings} overs
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last Ball
              </button>
            </div>

            <form onSubmit={handleStartSecondInnings} className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Striker
                </label>
                <select
                  required
                  value={inn2StrikerId}
                  onChange={(e) => setInn2StrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {bowlingTeam.short_code} Non-Striker
                </label>
                <select
                  required
                  value={inn2NonStrikerId}
                  onChange={(e) => setInn2NonStrikerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {bowlingXIPlayers
                    .filter((p) => p.id !== inn2StrikerId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {battingTeam.short_code} Opening Bowler
                </label>
                <select
                  required
                  value={inn2BowlerId}
                  onChange={(e) => setInn2BowlerId(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                >
                  {battingXIPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={transitioning}
                className="min-h-[48px] rounded-xl bg-lime-400 text-sm font-bold text-slate-950 hover:bg-lime-300 disabled:opacity-50 sm:col-span-3"
              >
                {transitioning ? 'Starting 2nd Innings...' : 'Start 2nd Innings'}
              </button>
            </form>
          </section>
        ) : (
          <section className="space-y-4 rounded-xl border border-lime-500/30 bg-[#0d1422] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  {chaseSummary?.summaryText ?? 'Match Completed'}
                </h2>
                <p className="text-xs text-slate-400">
                  Confirm Player of the Match and finalize tournament points table
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last Ball
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Player of the Match (Optional)
              </label>
              <select
                value={potmId}
                onChange={(e) => setPotmId(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white"
              >
                <option value="">Select Player of the Match...</option>
                {[...bundle.teamAPlayers, ...bundle.teamBPlayers].map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={transitioning}
              onClick={() => void handleFinalizeMatch()}
              className="min-h-[48px] w-full rounded-xl bg-lime-400 text-sm font-bold text-slate-950 hover:bg-lime-300 disabled:opacity-50"
            >
              {transitioning ? 'Updating Points Table...' : 'Declare Result & Update Points'}
            </button>
          </section>
        )
      ) : (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-[#0d1422] p-4">
          {overthrowPending > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-sky-400/40 bg-sky-950/30 px-3 py-2 text-xs text-sky-200">
              <span>+{overthrowPending} Overthrow runs will be added to next ball</span>
              <button
                type="button"
                onClick={() => setOverthrowPending(0)}
                className="font-bold text-white"
              >
                Clear
              </button>
            </div>
          )}

          {/* Primary Runs Pad */}
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {[0, 1, 2, 3, 4, 6].map((runs) => (
              <button
                key={runs}
                type="button"
                onClick={() =>
                  void submitDelivery({
                    runsOffBat: runs,
                    extraType: 'none',
                    extraRuns: 0,
                  })
                }
                className={`min-h-[60px] rounded-xl border font-mono-num text-xl font-extrabold transition active:scale-[0.97] ${
                  runs === 4
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                    : runs === 6
                      ? 'border-lime-400 bg-lime-400 text-slate-950 hover:bg-lime-300'
                      : 'border-slate-700 bg-slate-950 text-white hover:border-slate-500'
                }`}
              >
                {runs}
              </button>
            ))}
          </div>

          {/* Extras & Wicket Pad */}
          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => setExtrasModal('wide')}
              className="min-h-[52px] rounded-xl border border-amber-400/40 bg-amber-500/10 text-xs font-extrabold text-amber-200 active:scale-[0.97]"
            >
              WD
            </button>
            <button
              type="button"
              onClick={() => setExtrasModal('no_ball')}
              className="min-h-[52px] rounded-xl border border-amber-400/40 bg-amber-500/10 text-xs font-extrabold text-amber-200 active:scale-[0.97]"
            >
              NB
            </button>
            <button
              type="button"
              onClick={() => setExtrasModal('bye')}
              className="min-h-[52px] rounded-xl border border-slate-700 bg-slate-900 text-xs font-bold text-slate-200 active:scale-[0.97]"
            >
              BYE
            </button>
            <button
              type="button"
              onClick={() => setExtrasModal('leg_bye')}
              className="min-h-[52px] rounded-xl border border-slate-700 bg-slate-900 text-xs font-bold text-slate-200 active:scale-[0.97]"
            >
              LB
            </button>
            <button
              type="button"
              onClick={() => setShowWicketModal(true)}
              className="min-h-[52px] rounded-xl border border-red-500 bg-red-600 text-sm font-extrabold text-white hover:bg-red-500 active:scale-[0.97]"
            >
              W
            </button>
          </div>

          {/* Utility Row */}
          <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
            <button
              type="button"
              disabled={deliveries.filter((d) => !d.isUndone).length === 0}
              onClick={() => void handleUndo()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200 hover:text-white disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo Ball
            </button>
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200 hover:text-white"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Balls
            </button>
            <button
              type="button"
              onClick={() => setOverthrowPending((v) => (v + 1) % 5)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-sky-300 hover:text-white"
            >
              Overthrow +{overthrowPending}
            </button>
            <button
              type="button"
              disabled={transitioning}
              onClick={() => void handleEndInningsManual()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-amber-300 hover:text-amber-200 disabled:opacity-40"
            >
              <Flag className="h-3.5 w-3.5" />
              End Innings
            </button>
          </div>
        </section>
      )}

      {/* Modals */}
      {extrasModal && (
        <ExtrasModal
          mode={extrasModal}
          wideBaseRuns={tournament.wide_runs}
          noBallBaseRuns={tournament.no_ball_runs}
          onClose={() => setExtrasModal(null)}
          onSubmit={(payload) => {
            setExtrasModal(null);
            void submitDelivery(payload);
          }}
        />
      )}

      {showWicketModal && (
        <WicketModal
          state={state}
          battingXIPlayers={battingXIPlayers}
          bowlingXIPlayers={bowlingXIPlayers}
          playersById={playersById}
          maxWickets={Math.max(1, match.players_per_side - 1)}
          onClose={() => setShowWicketModal(false)}
          onSubmit={(payload) => {
            setShowWicketModal(false);
            void submitDelivery({
              runsOffBat: payload.runsOffBat,
              extraType: payload.extraType,
              extraRuns: payload.extraRuns,
              isWicket: true,
              wicketType: payload.wicketType,
              dismissedPlayerId: payload.dismissedPlayerId,
              fielderId: payload.fielderId,
              newBatsmanId: payload.newBatsmanId,
              battersCrossed: payload.battersCrossed,
            });
          }}
        />
      )}

      {showBowlerModal && (
        <BowlerSelectModal
          bowlingXIPlayers={bowlingXIPlayers}
          state={state}
          maxOversPerBowler={match.max_overs_per_bowler}
          required={showBowlerModal === 'required'}
          onClose={() => setShowBowlerModal(null)}
          onSelect={(bowlerId) => {
            setSelectedBowlerId(bowlerId);
            setShowBowlerModal(null);
          }}
        />
      )}

      {showEditModal && (
        <EditDeliveriesModal
          deliveries={state.deliveries}
          playersById={playersById}
          onClose={() => setShowEditModal(false)}
          onSaveEdit={handleEditBall}
        />
      )}
    </div>
  );
}
