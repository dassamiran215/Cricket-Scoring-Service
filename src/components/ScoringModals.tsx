import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ComputedDelivery, ComputedInningsState } from '../engine/cricketEngine';
import type { ExtraType, Player, WicketType } from '../types/database';

interface ExtrasModalProps {
  mode: 'wide' | 'no_ball' | 'bye' | 'leg_bye';
  wideBaseRuns: number;
  noBallBaseRuns: number;
  onClose: () => void;
  onSubmit: (payload: {
    extraType: ExtraType;
    runsOffBat: number;
    extraRuns: number;
    overthrowRuns: number;
    noBallExtraSubType?: 'none' | 'bye' | 'leg_bye';
  }) => void;
}

export function ExtrasModal({
  mode,
  wideBaseRuns,
  noBallBaseRuns,
  onClose,
  onSubmit,
}: ExtrasModalProps) {
  const [runsOffBat, setRunsOffBat] = useState(0);
  const [extraRuns, setExtraRuns] = useState(mode === 'bye' || mode === 'leg_bye' ? 1 : 0);
  const [overthrowRuns, setOverthrowRuns] = useState(0);
  const [nbSubType, setNbSubType] = useState<'none' | 'bye' | 'leg_bye'>('none');

  const title =
    mode === 'wide'
      ? `Wide Ball (+${wideBaseRuns} pen)`
      : mode === 'no_ball'
        ? `No Ball (+${noBallBaseRuns} pen)`
        : mode === 'bye'
          ? 'Byes'
          : 'Leg Byes';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-2xl border border-slate-700 bg-[#0d1422] p-5 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h3 className="font-display text-base font-bold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {mode === 'no_ball' && (
            <>
              <div>
                <p className="mb-2 text-xs font-medium text-slate-300">Runs Scored Off Bat</p>
                <div className="grid grid-cols-6 gap-2">
                  {[0, 1, 2, 3, 4, 6].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setRunsOffBat(r);
                        if (r > 0) setNbSubType('none');
                      }}
                      className={`min-h-[48px] rounded-lg border font-mono-num text-sm font-bold transition ${
                        runsOffBat === r
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-slate-700 bg-slate-950 text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {runsOffBat === 0 && (
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-300">
                    Additional Byes / Leg-Byes on No-Ball
                  </p>
                  <div className="mb-2 grid grid-cols-3 gap-2">
                    {(['none', 'bye', 'leg_bye'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setNbSubType(st)}
                        className={`min-h-[38px] rounded-lg border text-xs font-semibold capitalize ${
                          nbSubType === st
                            ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                            : 'border-slate-700 bg-slate-950 text-slate-300'
                        }`}
                      >
                        {st === 'none' ? 'None' : st.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                  {nbSubType !== 'none' && (
                    <div className="grid grid-cols-5 gap-2">
                      {[1, 2, 3, 4, 5].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setExtraRuns(r)}
                          className={`min-h-[44px] rounded-lg border font-mono-num text-sm font-bold ${
                            extraRuns === r
                              ? 'border-amber-400 bg-amber-400 text-slate-950'
                              : 'border-slate-700 bg-slate-950 text-white'
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {mode !== 'no_ball' && (
            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                {mode === 'wide' ? 'Additional Runs Ran / 4 Wides' : 'Runs Taken'}
              </p>
              <div className="grid grid-cols-5 gap-2">
                {(mode === 'wide' ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setExtraRuns(r)}
                    className={`min-h-[48px] rounded-lg border font-mono-num text-sm font-bold transition ${
                      extraRuns === r
                        ? 'border-amber-400 bg-amber-400 text-slate-950'
                        : 'border-slate-700 bg-slate-950 text-white'
                    }`}
                  >
                    {mode === 'wide' ? `+${r}` : r}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-medium text-slate-300">Overthrow Runs (Optional)</p>
            <div className="grid grid-cols-5 gap-2">
              {[0, 1, 2, 3, 4].map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setOverthrowRuns(o)}
                  className={`min-h-[40px] rounded-lg border font-mono-num text-xs font-bold ${
                    overthrowRuns === o
                      ? 'border-sky-400 bg-sky-400/20 text-sky-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  +{o}
                </button>
              ))}
            </div>
          </div>

          {mode === 'no_ball' && (
            <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-200">
              Free Hit Rule: Next delivery will be a <strong className="text-white">FREE HIT</strong>.
            </p>
          )}

          <button
            type="button"
            onClick={() =>
              onSubmit({
                extraType: mode,
                runsOffBat: mode === 'no_ball' ? runsOffBat : 0,
                extraRuns: mode === 'no_ball' && nbSubType === 'none' ? 0 : extraRuns,
                overthrowRuns,
                noBallExtraSubType: mode === 'no_ball' ? nbSubType : undefined,
              })
            }
            className="min-h-[48px] w-full rounded-xl bg-amber-400 text-sm font-bold text-slate-950 transition hover:bg-amber-300"
          >
            Record {title}
          </button>
        </div>
      </div>
    </div>
  );
}

interface WicketModalProps {
  state: ComputedInningsState;
  battingXIPlayers: Player[];
  bowlingXIPlayers: Player[];
  playersById: Record<string, Player>;
  maxWickets: number;
  onClose: () => void;
  onSubmit: (payload: {
    wicketType: WicketType;
    dismissedPlayerId: string;
    fielderId: string | null;
    newBatsmanId: string | null;
    pendingNewBatsman: boolean;
    runsOffBat: number;
    extraType: ExtraType;
    extraRuns: number;
    battersCrossed?: boolean;
  }) => void;
}

const WICKET_TYPES: { id: WicketType; label: string }[] = [
  { id: 'caught', label: 'Caught' },
  { id: 'bowled', label: 'Bowled' },
  { id: 'lbw', label: 'LBW' },
  { id: 'run_out', label: 'Run Out' },
  { id: 'stumped', label: 'Stumped' },
  { id: 'hit_wicket', label: 'Hit Wicket' },
  { id: 'retired_hurt', label: 'Retired Hurt' },
  { id: 'retired_out', label: 'Retired Out' },
];

const FREE_HIT_SAFE_TYPES = new Set<WicketType>(['bowled', 'caught', 'lbw', 'hit_wicket']);

export function WicketModal({
  state,
  battingXIPlayers,
  bowlingXIPlayers,
  playersById,
  maxWickets,
  onClose,
  onSubmit,
}: WicketModalProps) {
  const strikerId = state.strikerId ?? '';
  const nonStrikerId = state.nonStrikerId ?? '';
  const isFreeHit = Boolean(state.isFreeHit);

  const [wicketType, setWicketType] = useState<WicketType>(isFreeHit ? 'run_out' : 'caught');
  const [dismissedId, setDismissedId] = useState<string>(strikerId);
  const [fielderId, setFielderId] = useState<string>('');
  const [runsCompleted, setRunsCompleted] = useState(0);
  const [extraType, setExtraType] = useState<ExtraType>('none');
  const [extraRuns, setExtraRuns] = useState(0);
  const [crossed, setCrossed] = useState(false);

  const availableIncoming = battingXIPlayers.filter((p) => {
    if (p.id === strikerId || p.id === nonStrikerId) return false;
    const stat = state.batters[p.id];
    if (!stat) return true;
    return !stat.isOut; // Retired hurt players can return!
  });

  const isRetirement = wicketType === 'retired_hurt' || wicketType === 'retired_out';
  const isProtectedByFreeHit = isFreeHit && FREE_HIT_SAFE_TYPES.has(wicketType);
  const isLegalWicketBall = !isRetirement && extraType !== 'wide' && extraType !== 'no_ball';
  const maxLegalBalls = Math.max(1, state.legalBalls + state.ballsRemaining);
  const willOversComplete = isLegalWicketBall && state.legalBalls + 1 >= maxLegalBalls;
  const willInningsEnd =
    wicketType !== 'retired_hurt' &&
    !isProtectedByFreeHit &&
    (state.wickets + 1 >= maxWickets || availableIncoming.length === 0 || willOversComplete);

  useEffect(() => {
    if (!dismissedId || (dismissedId !== strikerId && dismissedId !== nonStrikerId)) {
      setDismissedId(strikerId);
    }
  }, [dismissedId, strikerId, nonStrikerId]);

  const needsFielder =
    wicketType === 'caught' || wicketType === 'run_out' || wicketType === 'stumped';

  const canChooseDismissed = wicketType === 'run_out' || isRetirement;
  const cannotSubmitRetiredHurt =
    wicketType === 'retired_hurt' && availableIncoming.length === 0;
  const submitDisabled = isProtectedByFreeHit || cannotSubmitRetiredHurt;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-700 bg-[#0d1422] p-5 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-bold text-white">Record Dismissal</h3>
            {isFreeHit && (
              <span className="rounded-md border border-amber-400/60 bg-amber-400/20 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                Free Hit Active
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {isFreeHit && (
            <div className="rounded-lg border border-amber-400/45 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <strong className="font-bold text-amber-300">FREE HIT BALL:</strong> Bowled, Caught,
              LBW &amp; Hit Wicket are <strong className="text-white">NOT OUT</strong> (score any
              runs on the keypad instead). <strong className="text-white">Run Out</strong> (striker
              or non-striker) &amp; <strong className="text-white">Stumped</strong> are{' '}
              <strong className="text-red-300">OUT</strong>.
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-medium text-slate-300">Dismissal Type</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {WICKET_TYPES.map((wt) => {
                const blockedOnFreeHit = isFreeHit && FREE_HIT_SAFE_TYPES.has(wt.id);
                return (
                  <button
                    key={wt.id}
                    type="button"
                    disabled={blockedOnFreeHit}
                    title={
                      blockedOnFreeHit
                        ? 'Not out on a Free Hit (only Run Out, Stumped & Retirements apply)'
                        : undefined
                    }
                    onClick={() => {
                      setWicketType(wt.id);
                      if (
                        wt.id !== 'run_out' &&
                        wt.id !== 'retired_hurt' &&
                        wt.id !== 'retired_out'
                      ) {
                        setDismissedId(strikerId);
                      }
                    }}
                    className={`min-h-[42px] rounded-lg border px-2 text-xs font-semibold transition ${
                      blockedOnFreeHit
                        ? 'cursor-not-allowed border-slate-800/80 bg-slate-950/40 text-slate-600 line-through'
                        : wicketType === wt.id
                          ? 'border-red-400 bg-red-500/20 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    {wt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {canChooseDismissed && (
            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">Dismissed Batter</p>
              <div className="grid grid-cols-2 gap-2">
                {[strikerId, nonStrikerId]
                  .filter(Boolean)
                  .map((pid) => (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => setDismissedId(pid)}
                      className={`min-h-[44px] truncate rounded-lg border px-3 text-xs font-semibold ${
                        dismissedId === pid
                          ? 'border-amber-400 bg-amber-400/15 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300'
                      }`}
                    >
                      {playersById[pid]?.full_name ?? 'Batter'}
                      {pid === strikerId ? ' *' : ''}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {needsFielder && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Fielder / Keeper (Optional)
              </label>
              <select
                value={fielderId}
                onChange={(e) => setFielderId(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="">Select fielder...</option>
                {bowlingXIPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {wicketType === 'stumped' && (
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={extraType === 'wide'}
                onChange={(e) => setExtraType(e.target.checked ? 'wide' : 'none')}
                className="h-4 w-4 accent-amber-400"
              />
              Stumped off a Wide delivery
            </label>
          )}

          {wicketType === 'run_out' && (
            <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-300">
                  Runs Completed Before Run-Out
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {[0, 1, 2, 3].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setRunsCompleted(r);
                        setCrossed(r % 2 === 1);
                      }}
                      className={`min-h-[40px] rounded-lg border font-mono-num text-xs font-bold ${
                        runsCompleted === r
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-slate-700 bg-slate-950 text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={crossed}
                    onChange={(e) => setCrossed(e.target.checked)}
                    className="h-4 w-4 accent-amber-400"
                  />
                  Batters crossed ends before wicket
                </label>
                <select
                  value={extraType}
                  onChange={(e) => {
                    const next = e.target.value as ExtraType;
                    setExtraType(next);
                    if (next === 'bye' || next === 'leg_bye') {
                      setExtraRuns(runsCompleted);
                    } else {
                      setExtraRuns(0);
                    }
                  }}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
                >
                  <option value="none">Bat Runs</option>
                  <option value="wide">Wide</option>
                  <option value="no_ball">No Ball</option>
                  <option value="bye">Byes</option>
                  <option value="leg_bye">Leg Byes</option>
                </select>
              </div>
            </div>
          )}

          {!willInningsEnd && !isProtectedByFreeHit && !cannotSubmitRetiredHurt && (
            <p className="rounded-lg border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200">
              Step 1: Confirm OUT first to flash <strong className="text-white">OUT</strong> on the Big Screen, then pick the next incoming batsman.
            </p>
          )}

          {willInningsEnd && (
            <p className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
              {willOversComplete
                ? 'Final ball of the innings — confirming this dismissal will complete the innings.'
                : availableIncoming.length === 0
                  ? 'Last wicket / no remaining batters — confirming this dismissal will complete the innings.'
                  : 'Final wicket — confirming this dismissal will complete the innings.'}
            </p>
          )}

          {cannotSubmitRetiredHurt && (
            <p className="rounded-lg border border-red-400/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
              No incoming batters remain for Retired Hurt. Use Retired Out if innings should end.
            </p>
          )}

          <button
            type="button"
            disabled={submitDisabled}
            onClick={() =>
              onSubmit({
                wicketType,
                dismissedPlayerId: dismissedId || strikerId,
                fielderId: fielderId || null,
                newBatsmanId: null,
                pendingNewBatsman: !willInningsEnd,
                runsOffBat:
                  wicketType === 'run_out' && (extraType === 'none' || extraType === 'no_ball')
                    ? runsCompleted
                    : 0,
                extraType,
                extraRuns:
                  extraType === 'bye' || extraType === 'leg_bye'
                    ? Math.max(extraRuns, runsCompleted)
                    : extraRuns,
                battersCrossed: wicketType === 'run_out' ? crossed : undefined,
              })
            }
            className="min-h-[48px] w-full rounded-xl bg-red-500 text-sm font-bold text-white transition hover:bg-red-400 disabled:opacity-50"
          >
            {willInningsEnd ? 'Confirm Dismissal' : 'Confirm OUT · Show on Big Screen'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface NextBatsmanModalProps {
  state: ComputedInningsState;
  battingXIPlayers: Player[];
  dismissedPlayerName?: string;
  wicketTypeLabel?: string;
  busy?: boolean;
  onSelect: (playerId: string) => void;
  onUndoWicket?: () => void;
}

export function NextBatsmanModal({
  state,
  battingXIPlayers,
  dismissedPlayerName,
  wicketTypeLabel,
  busy = false,
  onSelect,
  onUndoWicket,
}: NextBatsmanModalProps) {
  const strikerId = state.strikerId ?? '';
  const nonStrikerId = state.nonStrikerId ?? '';

  const availableIncoming = battingXIPlayers.filter((p) => {
    if (p.id === strikerId || p.id === nonStrikerId) return false;
    const stat = state.batters[p.id];
    if (!stat) return true;
    return !stat.isOut;
  });

  const [selectedId, setSelectedId] = useState<string>(availableIncoming[0]?.id ?? '');

  useEffect(() => {
    if (availableIncoming.length === 0) {
      if (selectedId) setSelectedId('');
      return;
    }
    if (!availableIncoming.some((p) => p.id === selectedId)) {
      setSelectedId(availableIncoming[0].id);
    }
  }, [availableIncoming, selectedId]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-amber-400/50 bg-[#0d1422] p-5 sm:rounded-2xl">
        <div className="border-b border-slate-800 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-md border border-red-400/50 bg-red-500/20 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-red-200">
              OUT Shown on Big Screen
            </span>
            {onUndoWicket && (
              <button
                type="button"
                disabled={busy}
                onClick={onUndoWicket}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50"
              >
                Undo Wicket
              </button>
            )}
          </div>
          <h3 className="mt-2 font-display text-lg font-bold text-white">Select Next Batsman</h3>
          <p className="mt-0.5 text-xs text-slate-300">
            {dismissedPlayerName
              ? `${dismissedPlayerName} (${wicketTypeLabel || 'Out'}) — choose the incoming batter to resume play.`
              : 'Choose the next incoming batter to take the vacated crease end.'}
          </p>
        </div>

        <div className="mt-4 max-h-[45vh] space-y-2 overflow-y-auto pr-1">
          {availableIncoming.length === 0 ? (
            <p className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-center text-xs text-slate-400">
              No remaining batters available. Use Undo Wicket or End Innings.
            </p>
          ) : (
            availableIncoming.map((p) => {
              const stat = state.batters[p.id];
              const isSelected = selectedId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                    isSelected
                      ? 'border-amber-400 bg-amber-400/15 text-white shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                      : 'border-slate-800 bg-slate-950 text-slate-200 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{p.full_name}</p>
                    <p className="text-[11px] text-slate-400">
                      {stat?.isRetiredHurt
                        ? `Returning (Retired Hurt on ${stat.runs}*)`
                        : p.batting_style
                          ? p.batting_style.replace(/_/g, ' ')
                          : p.role.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <span
                    className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                      isSelected ? 'border-amber-400 bg-amber-400' : 'border-slate-600'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          disabled={busy || !selectedId}
          onClick={() => {
            if (selectedId) onSelect(selectedId);
          }}
          className="mt-4 min-h-[48px] w-full rounded-xl bg-amber-400 text-sm font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
        >
          {busy ? 'Sending Batsman...' : 'Send Batsman to Crease'}
        </button>
      </div>
    </div>
  );
}

interface BowlerSelectModalProps {
  bowlingXIPlayers: Player[];
  state: ComputedInningsState;
  maxOversPerBowler: number;
  required: boolean;
  onClose: () => void;
  onSelect: (bowlerId: string) => void;
}

export function BowlerSelectModal({
  bowlingXIPlayers,
  state,
  maxOversPerBowler,
  required,
  onClose,
  onSelect,
}: BowlerSelectModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 sm:items-center sm:p-4">
      <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-700 bg-[#0d1422] p-5 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              {required ? 'Over Complete · Select Next Bowler' : 'Change Bowler'}
            </h3>
            <p className="text-xs text-slate-400">
              Max {maxOversPerBowler} overs per bowler · Consecutive overs blocked
            </p>
          </div>
          {!required && (
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:text-white"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <div className="mt-3 divide-y divide-slate-800/80">
          {bowlingXIPlayers.map((p) => {
            const stat = state.bowlers[p.id];
            const oversCompleted = stat ? Math.floor(stat.legalBalls / 6) : 0;
            const maxedOut = stat ? stat.legalBalls >= maxOversPerBowler * 6 : false;
            const bowledLastOver =
              state.awaitingNewBowler && state.lastCompletedOverBowlerId === p.id;
            const disabled = maxedOut || bowledLastOver;

            return (
              <button
                key={p.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelect(p.id)}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 px-2 py-2.5 text-left transition hover:bg-slate-900 disabled:opacity-40"
              >
                <div>
                  <p className="text-sm font-semibold text-white">{p.full_name}</p>
                  <p className="text-xs text-slate-400">
                    {bowledLastOver
                      ? 'Bowled previous over'
                      : maxedOut
                        ? `Quota complete (${oversCompleted}/${maxOversPerBowler})`
                        : p.bowling_style !== 'none'
                          ? p.bowling_style.replace(/_/g, ' ')
                          : 'Bowler'}
                  </p>
                </div>
                <span className="font-mono-num text-xs font-semibold text-amber-300">
                  {stat ? `${stat.oversDisplay} · ${stat.runsConceded}-${stat.wickets}` : '0.0 · 0-0'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface EditDeliveriesModalProps {
  deliveries: ComputedDelivery[];
  playersById: Record<string, Player>;
  onClose: () => void;
  onSaveEdit: (
    sequenceNo: number,
    patch: {
      runsOffBat: number;
      extraType: ExtraType;
      extraRuns: number;
      overthrowRuns: number;
    }
  ) => Promise<void>;
}

export function EditDeliveriesModal({
  deliveries,
  playersById,
  onClose,
  onSaveEdit,
}: EditDeliveriesModalProps) {
  const [editing, setEditing] = useState<ComputedDelivery | null>(null);
  const [runsOffBat, setRunsOffBat] = useState(0);
  const [extraType, setExtraType] = useState<ExtraType>('none');
  const [extraRuns, setExtraRuns] = useState(0);
  const [overthrowRuns, setOverthrowRuns] = useState(0);
  const [saving, setSaving] = useState(false);

  const openEdit = (d: ComputedDelivery) => {
    setEditing(d);
    setRunsOffBat(d.runsOffBat);
    setExtraType(d.extraType);
    setExtraRuns(d.extraRuns);
    setOverthrowRuns(d.overthrowRuns);
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await onSaveEdit(editing.sequenceNo, {
        runsOffBat,
        extraType,
        extraRuns,
        overthrowRuns,
      });
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-700 bg-[#0d1422] p-5 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h3 className="font-display text-base font-bold text-white">
            {editing
              ? `Edit Ball ${editing.overNumber}.${editing.ballInOver}`
              : 'Ball-by-Ball Audit & Edit'}
          </h3>
          <button
            type="button"
            onClick={editing ? () => setEditing(null) : onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {editing ? (
          <div className="mt-4 space-y-4">
            <p className="text-xs text-slate-400">
              Batter: {playersById[editing.strikerId]?.full_name} · Bowler:{' '}
              {playersById[editing.bowlerId]?.full_name}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Extra Type</label>
                <select
                  value={extraType}
                  onChange={(e) => {
                    const next = e.target.value as ExtraType;
                    setExtraType(next);
                    if (next === 'wide' || next === 'bye' || next === 'leg_bye') {
                      setRunsOffBat(0);
                    }
                  }}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white"
                >
                  <option value="none">Normal Ball</option>
                  <option value="wide">Wide</option>
                  <option value="no_ball">No Ball</option>
                  <option value="bye">Bye</option>
                  <option value="leg_bye">Leg Bye</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Runs Off Bat</label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  disabled={extraType === 'wide' || extraType === 'bye' || extraType === 'leg_bye'}
                  value={runsOffBat}
                  onChange={(e) => setRunsOffBat(Number(e.target.value))}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 font-mono-num text-sm text-white disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Additional Extra Runs</label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  disabled={extraType === 'none'}
                  value={extraRuns}
                  onChange={(e) => setExtraRuns(Number(e.target.value))}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 font-mono-num text-sm text-white disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Overthrows</label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  value={overthrowRuns}
                  onChange={(e) => setOverthrowRuns(Number(e.target.value))}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 font-mono-num text-sm text-white"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="min-h-[46px] w-full rounded-xl bg-amber-400 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
            >
              {saving ? 'Recalculating Scorecard...' : 'Save & Recalculate'}
            </button>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-slate-800/80">
            {deliveries.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No balls bowled yet.</p>
            ) : (
              deliveries
                .slice()
                .reverse()
                .map((d) => (
                  <button
                    key={d.clientDeliveryId}
                    type="button"
                    onClick={() => openEdit(d)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 px-2 py-2.5 text-left hover:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        <span className="font-mono-num text-amber-400">
                          {d.overNumber}.{d.ballInOver}
                        </span>{' '}
                        · {playersById[d.bowlerId]?.full_name} to{' '}
                        {playersById[d.strikerId]?.full_name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {d.isEdited ? 'Edited · ' : ''}Tap to modify
                      </p>
                    </div>
                    <span className="rounded bg-slate-800 px-2.5 py-1 font-mono-num text-xs font-bold text-white">
                      {d.label}
                    </span>
                  </button>
                ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
