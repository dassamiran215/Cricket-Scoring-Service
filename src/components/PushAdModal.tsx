import { useCallback, useEffect, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  Megaphone,
  Play,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../lib/supabase';
import {
  cancelAdTakeover,
  formatAdFileSize,
  listAdMedia,
  pushAdTakeover,
} from '../services/adMediaService';
import {
  subscribeLedConfig,
  type ActiveAdTakeover,
} from '../services/publicDisplayService';
import type { AdMediaItem } from '../types/database';

interface PushAdModalProps {
  open: boolean;
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
  activeAd: ActiveAdTakeover | null;
  onActiveAdChanged: (
    nextAd: ActiveAdTakeover | null,
    nextRules?: Record<string, unknown> | null
  ) => void;
  onClose: () => void;
}

export function PushAdModal({
  open,
  tournamentId,
  matchId,
  rulesJson,
  activeAd,
  onActiveAdChanged,
  onClose,
}: PushAdModalProps) {
  const [items, setItems] = useState<AdMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAdMedia();
      setItems(list);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load advertisements. Ensure the ad-media SQL migration has been run.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadLibrary();

    const unsubCfg = subscribeLedConfig(tournamentId, (cfg) => {
      if (cfg.activeAd !== undefined) {
        onActiveAdChanged(cfg.activeAd ?? null);
      }
    });

    const client = getSupabaseClient();
    const channel = client
      ? client
          .channel(`ad-media-picker-${tournamentId}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'ad_media' },
            () => {
              void loadLibrary();
            }
          )
          .subscribe()
      : null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      unsubCfg();
      if (client && channel) void client.removeChannel(channel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, tournamentId, loadLibrary, onActiveAdChanged, onClose]);

  if (!open) return null;

  const handleShowAd = async (ad: AdMediaItem) => {
    setError(null);
    setBusyId(ad.id);
    try {
      const { activeAd: pushed, nextRules } = await pushAdTakeover({
        tournamentId,
        matchId,
        ad,
        rulesJson,
      });
      onActiveAdChanged(pushed, nextRules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to push advertisement live.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelAd = async () => {
    setError(null);
    setCancelling(true);
    try {
      const { nextRules } = await cancelAdTakeover({
        tournamentId,
        matchId,
        rulesJson,
      });
      onActiveAdChanged(null, nextRules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel active advertisement.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0d1422] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-rose-300">
                <Megaphone className="h-3.5 w-3.5" />
                Push Advertisement
              </span>
              {activeAd && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                  Live Now
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Select any video, animation, or image to take over the live LED / Cast screen immediately.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Push Ad window"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active Live Ad Banner + Controller-side Cancel Ad CTA */}
        {activeAd && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-950/30 px-5 py-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                Currently Playing on Big Screen
              </p>
              <p className="truncate text-sm font-bold text-white">{activeAd.title}</p>
            </div>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancelAd()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-500 px-4 text-xs font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-60"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              {cancelling ? 'Stopping...' : 'Cancel Ad'}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-16 animate-pulse rounded-xl border border-slate-800 bg-slate-950/70"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-8 text-center">
              <Film className="mx-auto h-9 w-9 text-slate-600" />
              <p className="mt-2.5 text-sm font-bold text-white">No advertisements uploaded yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Ask an Admin to upload MP4, MOV, WebM, GIF, Lottie JSON, or image files in the Tournaments Admin panel.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const isLive = activeAd?.id === item.id;
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition ${
                      isLive
                        ? 'border-rose-400/60 bg-rose-950/20'
                        : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-black">
                        {item.media_type === 'image' ||
                        (item.media_type === 'animation' && item.mime_type === 'image/gif') ? (
                          <img
                            src={item.public_url}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                        ) : item.media_type === 'video' ? (
                          <Film className="h-5 w-5 text-sky-400" />
                        ) : (
                          <Sparkles className="h-5 w-5 text-amber-400" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">{item.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 font-semibold uppercase text-slate-200">
                            {item.media_type === 'video' ? (
                              <Film className="h-3 w-3 text-sky-400" />
                            ) : item.media_type === 'animation' ? (
                              <Sparkles className="h-3 w-3 text-amber-400" />
                            ) : (
                              <ImageIcon className="h-3 w-3 text-emerald-400" />
                            )}
                            {item.media_type}
                          </span>
                          <span>{formatAdFileSize(item.file_size_bytes)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isLive ? (
                        <button
                          type="button"
                          disabled={cancelling}
                          onClick={() => void handleCancelAd()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 text-xs font-extrabold text-white hover:bg-rose-400 disabled:opacity-60"
                        >
                          <Square className="h-3.5 w-3.5 fill-current" />
                          {cancelling ? 'Stopping...' : 'Cancel Ad'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleShowAd(item)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          {isBusy ? 'Pushing...' : 'Show Ad'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
