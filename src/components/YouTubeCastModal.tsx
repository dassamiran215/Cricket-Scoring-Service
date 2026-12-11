import { useState } from 'react';
import {
  Pause,
  Play,
  Search,
  Square,
  Tv,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import {
  controlYouTubeCast,
  stopYouTubeCast,
  triggerYouTubeCast,
  type YouTubeCastState,
} from '../services/publicDisplayService';
import {
  searchYouTubeVideos,
  type YouTubeSearchItem,
} from '../services/youtubeSearchService';

interface YouTubeCastModalProps {
  open?: boolean;
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
  youtubeCast?: YouTubeCastState | null;
  activeYouTubeCast?: YouTubeCastState | null;
  onYouTubeChanged?: (
    nextYt: YouTubeCastState | null,
    nextRules?: Record<string, unknown> | null
  ) => void;
  onUpdated?: (
    nextYt: YouTubeCastState | null,
    nextRules?: Record<string, unknown> | null
  ) => void;
  onClose: () => void;
}

export function YouTubeCastModal({
  open = true,
  tournamentId,
  matchId,
  rulesJson,
  youtubeCast,
  activeYouTubeCast,
  onYouTubeChanged,
  onUpdated,
  onClose,
}: YouTubeCastModalProps) {
  const currentYouTubeCast = youtubeCast ?? activeYouTubeCast ?? null;
  const emitUpdate = onYouTubeChanged ?? onUpdated;
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<YouTubeSearchItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    try {
      const items = await searchYouTubeVideos(q);
      setResults(items);
      if (items.length === 0) {
        setError('No matching YouTube videos found. Try another search or paste a YouTube link.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'YouTube search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handlePlayItem = async (item: YouTubeSearchItem) => {
    setBusyId(item.videoId);
    setError(null);
    try {
      const { youtubeCast: nextYt, nextRules } = await triggerYouTubeCast({
        tournamentId,
        matchId,
        rulesJson,
        videoId: item.videoId,
        title: item.title,
        channel: item.channel,
        muted: currentYouTubeCast?.muted ?? false,
      });
      emitUpdate?.(nextYt, nextRules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cast YouTube video.');
    } finally {
      setBusyId(null);
    }
  };

  const handleControl = async (patch: { action?: 'play' | 'pause'; muted?: boolean }) => {
    if (!currentYouTubeCast) return;
    setBusyId('control');
    setError(null);
    try {
      const { youtubeCast: nextYt, nextRules } = await controlYouTubeCast({
        tournamentId,
        matchId,
        rulesJson,
        current: currentYouTubeCast,
        action: patch.action,
        muted: patch.muted,
      });
      emitUpdate?.(nextYt, nextRules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update YouTube playback.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStop = async () => {
    setBusyId('stop');
    setError(null);
    try {
      const { nextRules } = await stopYouTubeCast({
        tournamentId,
        matchId,
        rulesJson,
      });
      emitUpdate?.(null, nextRules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop YouTube video.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-sm sm:p-4"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-rose-500/35 bg-[#0d1422] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600/20 text-rose-400">
              <Youtube className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-white">YouTube on Universal Cast</h3>
              <p className="text-[11px] text-slate-400">
                Search any video or paste a YouTube link to play on the big screen
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
            aria-label="Close YouTube controller"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {/* Now Playing Remote Bar */}
          {currentYouTubeCast && (
            <div className="space-y-2.5 rounded-xl border border-rose-500/40 bg-rose-950/25 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-rose-300">
                    <Tv className="h-3.5 w-3.5" />
                    {currentYouTubeCast.action === 'pause'
                      ? 'Paused on Universal Cast'
                      : 'Playing Live on Universal Cast'}
                  </div>
                  <p className="truncate text-sm font-bold text-white">{currentYouTubeCast.title}</p>
                  {currentYouTubeCast.channel && (
                    <p className="truncate text-[11px] text-slate-400">{currentYouTubeCast.channel}</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() =>
                    void handleControl({
                      action: currentYouTubeCast.action === 'pause' ? 'play' : 'pause',
                    })
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-extrabold text-slate-950 hover:bg-slate-200 disabled:opacity-50"
                >
                  {currentYouTubeCast.action === 'pause' ? (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5 fill-current" />
                      Pause
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleControl({ muted: !currentYouTubeCast.muted })}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-200 hover:text-white disabled:opacity-50"
                >
                  {currentYouTubeCast.muted ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5 text-amber-400" />
                      Unmute
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                      Mute
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleStop()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-600/20 px-3 text-xs font-bold text-rose-200 hover:bg-rose-600/35 disabled:opacity-50"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop &amp; Return to Match
                </button>
              </div>
            </div>
          )}

          {/* Typing-Safe Search Form */}
          <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Type song, cricket highlights, IPL anthem, or paste YouTube URL..."
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-extrabold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {error && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
              {error}
            </div>
          )}

          {/* Search Results */}
          {results.length > 0 ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {results.map((item) => {
                const isActive = currentYouTubeCast?.videoId === item.videoId;
                return (
                  <div
                    key={item.videoId}
                    className={`flex flex-col justify-between gap-2 rounded-xl border p-2.5 transition ${
                      isActive
                        ? 'border-rose-400 bg-rose-500/10'
                        : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex gap-2.5">
                      <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-slate-900">
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-1 right-1 rounded bg-slate-950/90 px-1 py-0.5 font-mono-num text-[10px] font-bold text-white">
                          {item.duration}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-bold leading-snug text-white">
                          {item.title}
                        </p>
                        <p className="mt-1 truncate text-[11px] text-slate-400">{item.channel}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handlePlayItem(item)}
                      className={`inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition disabled:opacity-50 ${
                        isActive
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-rose-600 text-white hover:bg-rose-500'
                      }`}
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      {busyId === item.videoId
                        ? 'Casting...'
                        : isActive
                          ? 'Playing on Screen'
                          : 'Play on Universal Cast'}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-400">
              Type any search query above and press <strong>Search</strong>, or paste any YouTube video URL directly. Videos play inside your single <strong>Universal Cast</strong> tab without opening extra browser tabs.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
