import { useState } from 'react';
import {
  Music2,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  SOUND_BOARD_PRESETS,
  playSoundboardFx,
  resumeWheelAudioContext,
  stopSoundboardAudio,
} from '../services/ledSoundEngine';
import {
  persistCustomSounds,
  stopSoundFx,
  triggerSoundFx,
  type CustomSoundItem,
} from '../services/publicDisplayService';
import {
  ACCEPTED_SOUND_FILE_INPUT,
  uploadTournamentMediaAsset,
} from '../services/adMediaService';

interface SoundboardPanelProps {
  open?: boolean;
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
  customSounds: CustomSoundItem[];
  volume?: number;
  onCustomSoundsChanged?: (
    sounds: CustomSoundItem[],
    nextRules?: Record<string, unknown> | null
  ) => void;
  onCustomSoundsUpdated?: (
    sounds: CustomSoundItem[],
    nextRules?: Record<string, unknown> | null
  ) => void;
  onClose: () => void;
}

export function SoundboardPanel({
  open = true,
  tournamentId,
  matchId,
  rulesJson,
  customSounds,
  volume = 90,
  onCustomSoundsChanged,
  onCustomSoundsUpdated,
  onClose,
}: SoundboardPanelProps) {
  const emitSoundsUpdated = onCustomSoundsChanged ?? onCustomSoundsUpdated;
  const [playingRowId, setPlayingRowId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newUrlInput, setNewUrlInput] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handlePlayRow = async (row: {
    id: string;
    presetId?: string;
    audioUrl?: string;
    title: string;
  }) => {
    setPlayingRowId(row.id);
    setError(null);
    setFeedback(null);
    try {
      await resumeWheelAudioContext();
      await triggerSoundFx({
        tournamentId,
        matchId,
        id: row.id,
        presetId: row.presetId,
        audioUrl: row.audioUrl,
        title: row.title,
      });
      setFeedback(`Playing "${row.title}" on Universal Cast screen`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to trigger sound on cast screen.');
    }
  };

  const handleStopAudio = async () => {
    setPlayingRowId(null);
    setError(null);
    stopSoundboardAudio();
    try {
      await stopSoundFx({ tournamentId, matchId });
      setFeedback('Stopped audio playback on Universal Cast screen');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to stop sound on cast screen.');
    }
  };

  const handleLocalPreview = async (row: {
    id: string;
    presetId?: string;
    audioUrl?: string;
  }) => {
    setPlayingRowId(row.id);
    await resumeWheelAudioContext();
    playSoundboardFx({
      presetId: row.presetId,
      audioUrl: row.audioUrl,
      volume,
      respectBroadcastMute: false,
    });
  };

  const saveSoundsList = async (nextList: CustomSoundItem[], successMsg: string) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await persistCustomSounds({
        tournamentId,
        rulesJson,
        sounds: nextList,
        matchId,
      });
      emitSoundsUpdated?.(res.sounds, res.nextRules);
      setFeedback(successMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save custom sound track.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadSoundFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setFeedback(null);
    setUploadProgress(5);
    try {
      const { publicUrl } = await uploadTournamentMediaAsset({
        tournamentId,
        folder: 'sounds',
        file,
        onProgress: (pct: number) => setUploadProgress(pct),
      });
      const fallbackTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const item: CustomSoundItem = {
        id: `sound-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: newTitle.trim() || fallbackTitle || 'Custom Sound',
        audioUrl: publicUrl,
        createdAt: new Date().toISOString(),
      };
      await saveSoundsList([item, ...customSounds], `Uploaded "${item.title}" to Soundboard`);
      setNewTitle('');
      setNewUrlInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload custom sound.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleAddUrlSound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrlInput.trim()) return;
    const item: CustomSoundItem = {
      id: `sound-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: newTitle.trim() || 'IPL / Custom Sound',
      audioUrl: newUrlInput.trim(),
      createdAt: new Date().toISOString(),
    };
    await saveSoundsList([item, ...customSounds], `Added "${item.title}" to Soundboard`);
    setNewTitle('');
    setNewUrlInput('');
  };

  const handleDeleteCustom = async (id: string) => {
    const nextList = customSounds.filter((s) => s.id !== id);
    await saveSoundsList(nextList, 'Removed sound from Soundboard');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-sm sm:p-4"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#0d1422] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
              <Music2 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-white">Stadium Soundboard &amp; SFX</h3>
              <p className="text-[11px] text-slate-400">
                Every sound row plays on the Universal Cast screen — upload IPL horn or custom audio tracks
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleStopAudio()}
              className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-500/45 bg-rose-500/15 px-3 text-xs font-extrabold text-rose-200 hover:bg-rose-500/25"
              title="Stop any currently playing MP3 song or preview"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop Sound
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
              aria-label="Close stadium soundboard"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {feedback && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/30 px-3 py-2 text-xs font-semibold text-emerald-200">
              {feedback}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-red-500/35 bg-red-950/30 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* Upload / Add Custom Sound (e.g. IPL Sound) */}
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                Add Custom Track (IPL Sound, Horn, DJ Anthem)
              </span>
              {uploadProgress !== null && (
                <span className="font-mono-num text-[11px] font-bold text-amber-300">
                  Uploading {uploadProgress}%
                </span>
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Sound name (e.g. IPL Trumpet Sound)"
                className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs text-white placeholder:text-slate-500"
              />
              <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300">
                <Upload className="h-3.5 w-3.5" />
                {uploadProgress !== null ? 'Uploading...' : 'Upload Audio File'}
                <input
                  type="file"
                  accept={ACCEPTED_SOUND_FILE_INPUT}
                  disabled={uploadProgress !== null || saving}
                  onChange={(e) => void handleUploadSoundFile(e)}
                  className="hidden"
                />
              </label>
            </div>

            <form onSubmit={(e) => void handleAddUrlSound(e)} className="flex gap-2">
              <input
                type="url"
                value={newUrlInput}
                onChange={(e) => setNewUrlInput(e.target.value)}
                placeholder="Or paste direct https:// MP3/WAV audio link..."
                className="min-h-[36px] flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={saving || !newUrlInput.trim()}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-200 hover:text-white disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Link
              </button>
            </form>
          </div>

          {/* Custom Uploaded Tracks */}
          {customSounds.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                Custom Uploaded Sounds ({customSounds.length})
              </h4>
              <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60">
                {customSounds.map((sound) => (
                  <div
                    key={sound.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-extrabold text-white">
                          {sound.title}
                        </span>
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">
                          CUSTOM
                        </span>
                      </div>
                      <p className="truncate text-[10px] text-slate-500">{sound.audioUrl}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void handleLocalPreview({ id: sound.id, audioUrl: sound.audioUrl })
                        }
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-300 hover:text-white"
                        title="Preview locally on this controller"
                      >
                        <Volume2 className="h-3 w-3" />
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handlePlayRow({
                            id: sound.id,
                            audioUrl: sound.audioUrl,
                            title: sound.title,
                          })
                        }
                        className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-3 text-[11px] font-extrabold transition ${
                          playingRowId === sound.id
                            ? 'bg-emerald-400 text-slate-950'
                            : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                        }`}
                      >
                        <Play className="h-3 w-3 fill-current" />
                        {playingRowId === sound.id ? 'Playing!' : 'Play'}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteCustom(sound.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:text-rose-400 disabled:opacity-40"
                        title="Delete sound"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Built-in Stadium Sound Presets */}
          <div className="space-y-2">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              Built-in Stadium Soundboard
            </h4>
            <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60">
              {SOUND_BOARD_PRESETS.map((preset) => (
                <div
                  key={preset.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-white">{preset.title}</span>
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-300">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{preset.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void handleLocalPreview({ id: preset.id, presetId: preset.id })
                      }
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-300 hover:text-white"
                      title="Preview locally on this controller"
                    >
                      <Volume2 className="h-3 w-3" />
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handlePlayRow({
                          id: preset.id,
                          presetId: preset.id,
                          title: preset.title,
                        })
                      }
                      className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-3 text-[11px] font-extrabold transition ${
                        playingRowId === preset.id
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                      }`}
                    >
                      <Play className="h-3 w-3 fill-current" />
                      {playingRowId === preset.id ? 'Playing!' : 'Play'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
