export type BroadcastSoundEvent =
  | 'four'
  | 'six'
  | 'wicket'
  | 'wide'
  | 'no_ball'
  | 'milestone'
  | 'champion';

function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

const TRACK_URLS = {
  background: assetUrl(
    'assets/aistudio/ElevenLabs_audio_elevenlabs-sound-effects-v3_Energetic_India_2026-12-07T14_51_03_d6700a1a.mp3'
  ),
  eventCheerOpus: assetUrl(
    'assets/aistudio/Cricket_match_india_audiance_chearing_stadium_emer_fcaddd04.opus'
  ),
  eventCheerFallbackMp3: assetUrl(
    'assets/aistudio/Cricket_match_india_audiance_chearing_stadium_emer_fcaddd04_fallback.mp3'
  ),
  wideBall: assetUrl('assets/aistudio/wide_ball_02c5c807.mp3'),
  noBall: assetUrl('assets/aistudio/no_ball_c4c06479.mp3'),
  outCall: assetUrl('assets/aistudio/out_2b7fe6ba.mp3'),
} as const;

let sharedCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;

const decodedBufferCache = new Map<string, AudioBuffer>();
const inflightDecodes = new Map<string, Promise<AudioBuffer | null>>();

interface AmbienceNodes {
  source: AudioBufferSourceNode;
  masterGain: GainNode;
}

let ambienceNodes: AmbienceNodes | null = null;
let fallbackBgAudio: HTMLAudioElement | null = null;
let ambienceStarting = false;
let crowdEnabledState = true;
let crowdVolumeState = 40;
let sfxEnabledState = true;
let sfxVolumeState = 85;
let adAudioSilencedState = false;
let wheelAmbienceDuckedState = false;
let soundboardAmbienceDuckedState = false;
let activeSoundboardAudioEl: HTMLAudioElement | null = null;
let customNoBallSoundUrl = '';
let surgeUntilMs = 0;
let surgeRestoreTimer: number | null = null;

export function setCustomNoBallSoundUrl(url: string): void {
  const cleaned = url.trim();
  if (cleaned === customNoBallSoundUrl) return;
  customNoBallSoundUrl = cleaned;
  if (cleaned && sharedCtx) {
    void fetchAndDecodeAudio(sharedCtx, cleaned);
  }
}

type AudioBlockedListener = (blocked: boolean) => void;
const audioBlockedListeners = new Set<AudioBlockedListener>();

export function isBroadcastAudioBlocked(): boolean {
  if (typeof window === 'undefined') return false;
  if (adAudioSilencedState) return false;
  const wantsCrowd = crowdEnabledState && crowdVolumeState > 0;
  const wantsSfx = sfxEnabledState && sfxVolumeState > 0;
  if (!wantsCrowd && !wantsSfx) {
    return false;
  }
  if (wantsCrowd && !wantsSfx && fallbackBgAudio && !fallbackBgAudio.paused) {
    return false;
  }
  return !sharedCtx || sharedCtx.state !== 'running';
}

function notifyAudioBlockedListeners(): void {
  const blocked = isBroadcastAudioBlocked();
  for (const cb of audioBlockedListeners) {
    try {
      cb(blocked);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeBroadcastAudioState(listener: AudioBlockedListener): () => void {
  audioBlockedListeners.add(listener);
  listener(isBroadcastAudioBlocked());
  return () => {
    audioBlockedListeners.delete(listener);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
    sharedCtx.addEventListener('statechange', () => {
      notifyAudioBlockedListeners();
    });
  }
  return sharedCtx;
}

function getMasterOutput(ctx: AudioContext): AudioNode {
  if (!sharedCompressor || sharedCompressor.context !== ctx) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-12, ctx.currentTime);
    comp.knee.setValueAtTime(16, ctx.currentTime);
    comp.ratio.setValueAtTime(5, ctx.currentTime);
    comp.attack.setValueAtTime(0.004, ctx.currentTime);
    comp.release.setValueAtTime(0.22, ctx.currentTime);
    comp.connect(ctx.destination);
    sharedCompressor = comp;
  }
  return sharedCompressor;
}

function computeBaselineCrowdGain(volume: number): number {
  const clamped = Math.max(0, Math.min(100, volume));
  if (clamped <= 0) return 0.0001;
  const norm = clamped / 100;
  return 0.12 + Math.pow(norm, 1.05) * 0.78;
}

function computeEffectiveCrowdGain(volume: number): number {
  const base = computeBaselineCrowdGain(volume);
  const isDucked = wheelAmbienceDuckedState || soundboardAmbienceDuckedState;
  return isDucked ? Math.max(0.005, base * 0.14) : base;
}

function computeEffectiveFallbackVolume(volume: number): number {
  const base = Math.max(0.05, Math.min(1, volume / 100));
  const isDucked = wheelAmbienceDuckedState || soundboardAmbienceDuckedState;
  return isDucked ? Math.max(0.01, base * 0.14) : base;
}

function applyCrowdAmbienceDuckState(fast: boolean): void {
  if (fallbackBgAudio) {
    fallbackBgAudio.volume = computeEffectiveFallbackVolume(crowdVolumeState);
  }
  const ctx = getAudioContext();
  if (!ctx || !ambienceNodes || ambienceNodes.masterGain.context !== ctx) return;
  ambienceNodes.masterGain.gain.cancelScheduledValues(ctx.currentTime);
  ambienceNodes.masterGain.gain.setTargetAtTime(
    computeEffectiveCrowdGain(crowdVolumeState),
    ctx.currentTime,
    fast ? 0.1 : 0.35
  );
}

function buildSeamlessCrowdLoop(ctx: AudioContext, buf: AudioBuffer): AudioBuffer {
  const sr = buf.sampleRate;
  // Trim the 0.45s initial MP3 fade-in and 0.08s trailing encoder padding
  const trimStart = Math.min(Math.floor(0.45 * sr), Math.floor(buf.length * 0.15));
  const trimEnd = Math.max(trimStart + 1, buf.length - Math.floor(0.08 * sr));
  const coreLen = trimEnd - trimStart;

  // Fallback for very short clips
  if (coreLen < Math.floor(sr * 1.6)) {
    const fadeSamples = Math.min(Math.floor(sr * 0.25), Math.floor(coreLen / 3));
    const out = ctx.createBuffer(buf.numberOfChannels, coreLen - fadeSamples, sr);
    for (let ch = 0; ch < buf.numberOfChannels; ch += 1) {
      const src = buf.getChannelData(ch);
      const dst = out.getChannelData(ch);
      for (let i = 0; i < out.length; i += 1) {
        if (i < fadeSamples) {
          const t = i / fadeSamples;
          const a = src[trimStart + i] * Math.sin(t * Math.PI * 0.5);
          const b = src[trimStart + out.length + i] * Math.cos(t * Math.PI * 0.5);
          dst[i] = a + b;
        } else {
          dst[i] = src[trimStart + i];
        }
      }
    }
    return out;
  }

  // Build Pass A (steady core) + Pass B (half-rotated core) joined with long equal-power crossfades
  const mid = Math.floor(coreLen * 0.52);
  const midXfade = Math.min(Math.floor(0.9 * sr), Math.floor(coreLen * 0.25));
  const lenA = coreLen;
  const lenB = coreLen - midXfade;
  const xfade = Math.min(Math.floor(1.35 * sr), Math.floor(Math.min(lenA, lenB) * 0.35));
  const outLen = lenA - xfade + (lenB - xfade);

  const out = ctx.createBuffer(buf.numberOfChannels, outLen, sr);

  for (let ch = 0; ch < buf.numberOfChannels; ch += 1) {
    const src = buf.getChannelData(ch);
    const partA = src.subarray(trimStart, trimEnd);

    // Construct rotated Pass B from second half -> first half with equal-power splice
    const l1 = coreLen - mid;
    const partB = new Float32Array(lenB);
    for (let i = 0; i < lenB; i += 1) {
      if (i < l1 - midXfade) {
        partB[i] = partA[mid + i];
      } else if (i < l1) {
        const idxInX = i - (l1 - midXfade);
        const t = idxInX / midXfade;
        partB[i] =
          partA[mid + i] * Math.cos(t * Math.PI * 0.5) +
          partA[idxInX] * Math.sin(t * Math.PI * 0.5);
      } else {
        partB[i] = partA[i - (l1 - midXfade)];
      }
    }

    // Wrap Pass A and Pass B together with sample-exact circular equal-power crossfades
    const dst = out.getChannelData(ch);
    const aPureEnd = lenA - xfade;
    for (let i = 0; i < outLen; i += 1) {
      if (i < xfade) {
        const t = i / xfade;
        dst[i] =
          partB[lenB - xfade + i] * Math.cos(t * Math.PI * 0.5) +
          partA[i] * Math.sin(t * Math.PI * 0.5);
      } else if (i < aPureEnd) {
        dst[i] = partA[i];
      } else if (i < lenA) {
        const idxInX = i - aPureEnd;
        const t = idxInX / xfade;
        dst[i] =
          partA[i] * Math.cos(t * Math.PI * 0.5) +
          partB[idxInX] * Math.sin(t * Math.PI * 0.5);
      } else {
        dst[i] = partB[i - aPureEnd];
      }
    }
  }

  return out;
}

async function fetchAndDecodeAudio(
  ctx: AudioContext,
  url: string,
  smoothLoop = false
): Promise<AudioBuffer | null> {
  const cached = decodedBufferCache.get(url);
  if (cached && cached.sampleRate === ctx.sampleRate) {
    return cached;
  }
  const existing = inflightDecodes.get(url);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      const finalBuf = smoothLoop ? buildSeamlessCrowdLoop(ctx, decoded) : decoded;
      decodedBufferCache.set(url, finalBuf);
      return finalBuf;
    } catch {
      return null;
    } finally {
      inflightDecodes.delete(url);
    }
  })();

  inflightDecodes.set(url, task);
  return task;
}

async function loadEventCheerBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  const opusBuf = await fetchAndDecodeAudio(ctx, TRACK_URLS.eventCheerOpus);
  if (opusBuf) return opusBuf;
  return fetchAndDecodeAudio(ctx, TRACK_URLS.eventCheerFallbackMp3);
}

function preloadAllTracks(ctx: AudioContext): void {
  void fetchAndDecodeAudio(ctx, TRACK_URLS.background, true);
  void loadEventCheerBuffer(ctx);
  void fetchAndDecodeAudio(ctx, TRACK_URLS.wideBall);
  void fetchAndDecodeAudio(ctx, TRACK_URLS.noBall);
  void fetchAndDecodeAudio(ctx, TRACK_URLS.outCall);
}

function stopFallbackBgAudio() {
  if (!fallbackBgAudio) return;
  try {
    fallbackBgAudio.pause();
    fallbackBgAudio.currentTime = 0;
  } catch {
    // ignore teardown errors
  }
  fallbackBgAudio = null;
}

function startFallbackBgAudio() {
  if (typeof Audio === 'undefined') return;
  if (!crowdEnabledState || crowdVolumeState <= 0 || adAudioSilencedState) return;
  if (!fallbackBgAudio) {
    const el = new Audio(TRACK_URLS.background);
    el.loop = true;
    fallbackBgAudio = el;
  }
  fallbackBgAudio.volume = computeEffectiveFallbackVolume(crowdVolumeState);
  void fallbackBgAudio
    .play()
    .then(() => {
      notifyAudioBlockedListeners();
    })
    .catch(() => {
      notifyAudioBlockedListeners();
    });
}

function stopAmbienceNodes(ctx: AudioContext | null) {
  stopFallbackBgAudio();
  if (!ambienceNodes) return;
  const nodes = ambienceNodes;
  ambienceNodes = null;
  if (surgeRestoreTimer !== null) {
    window.clearTimeout(surgeRestoreTimer);
    surgeRestoreTimer = null;
  }
  const now = ctx ? ctx.currentTime : 0;
  try {
    nodes.masterGain.gain.cancelScheduledValues(now);
    nodes.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
    window.setTimeout(() => {
      try {
        nodes.source.stop();
        nodes.source.disconnect();
        nodes.masterGain.disconnect();
      } catch {
        // already stopped
      }
    }, 260);
  } catch {
    // ignore teardown errors
  }
}

async function ensureAmbienceRunning(ctx: AudioContext): Promise<AmbienceNodes | null> {
  if (ctx.state !== 'running') return null;
  if (ambienceNodes && ambienceNodes.masterGain.context === ctx) {
    return ambienceNodes;
  }
  if (ambienceStarting) return ambienceNodes;

  ambienceStarting = true;
  try {
    const buffer = await fetchAndDecodeAudio(ctx, TRACK_URLS.background, true);
    if (
      !crowdEnabledState ||
      crowdVolumeState <= 0 ||
      adAudioSilencedState ||
      ctx.state !== 'running'
    ) {
      return null;
    }
    if (!buffer) {
      // Fallback to native HTMLAudioElement loop if WebAudio decoding failed
      startFallbackBgAudio();
      return null;
    }
    if (ambienceNodes && ambienceNodes.masterGain.context === ctx) {
      return ambienceNodes;
    }
    if (ambienceNodes) {
      stopAmbienceNodes(ctx);
    }

    stopFallbackBgAudio();
    const out = getMasterOutput(ctx);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.setTargetAtTime(
      computeEffectiveCrowdGain(crowdVolumeState),
      ctx.currentTime,
      0.25
    );

    source.connect(masterGain);
    masterGain.connect(out);
    source.start(ctx.currentTime);

    ambienceNodes = { source, masterGain };
    notifyAudioBlockedListeners();
    return ambienceNodes;
  } finally {
    ambienceStarting = false;
  }
}

export function setCrowdAmbience(params: { enabled: boolean; volume: number }): void {
  crowdEnabledState = params.enabled;
  crowdVolumeState = Math.max(0, Math.min(100, Math.round(params.volume)));

  const ctx = getAudioContext();
  if (!ctx) return;

  if (!crowdEnabledState || crowdVolumeState <= 0 || adAudioSilencedState) {
    stopAmbienceNodes(ctx);
    notifyAudioBlockedListeners();
    return;
  }

  preloadAllTracks(ctx);

  if (ctx.state === 'suspended') {
    notifyAudioBlockedListeners();
    // Try resuming automatically if browser already permits sticky activation
    void ctx
      .resume()
      .then(() => {
        if (
          ctx.state === 'running' &&
          crowdEnabledState &&
          crowdVolumeState > 0 &&
          !adAudioSilencedState
        ) {
          void ensureAmbienceRunning(ctx);
        }
        notifyAudioBlockedListeners();
      })
      .catch(() => {
        notifyAudioBlockedListeners();
      });
    return;
  }

  if (fallbackBgAudio) {
    fallbackBgAudio.volume = computeEffectiveFallbackVolume(crowdVolumeState);
  }

  if (ambienceNodes && ambienceNodes.masterGain.context === ctx) {
    if (Date.now() >= surgeUntilMs) {
      ambienceNodes.masterGain.gain.setTargetAtTime(
        computeEffectiveCrowdGain(crowdVolumeState),
        ctx.currentTime,
        0.2
      );
    }
    notifyAudioBlockedListeners();
  } else {
    void ensureAmbienceRunning(ctx);
  }
}

export function setStadiumAmbience(params: { enabled: boolean; volume: number }): void {
  setCrowdAmbience(params);
}

export function setSfxSettings(params: { enabled: boolean; volume: number }): void {
  sfxEnabledState = params.enabled;
  sfxVolumeState = Math.max(0, Math.min(100, Math.round(params.volume)));

  if (!sfxEnabledState || sfxVolumeState <= 0) {
    stopSoundboardAudio();
  } else if (activeSoundboardAudioEl) {
    activeSoundboardAudioEl.volume = Math.max(0.05, Math.min(1, sfxVolumeState / 100));
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  if (sfxEnabledState && sfxVolumeState > 0 && !adAudioSilencedState) {
    preloadAllTracks(ctx);
    if (ctx.state === 'suspended') {
      notifyAudioBlockedListeners();
      void ctx
        .resume()
        .then(() => {
          notifyAudioBlockedListeners();
        })
        .catch(() => {
          notifyAudioBlockedListeners();
        });
      return;
    }
  }
  notifyAudioBlockedListeners();
}

export function setWheelAmbienceDuck(ducked: boolean): void {
  wheelAmbienceDuckedState = ducked;
  applyCrowdAmbienceDuckState(ducked);
}

export function setAdAudioSilenced(silenced: boolean): void {
  if (adAudioSilencedState === silenced) return;
  adAudioSilencedState = silenced;
  if (silenced) {
    stopSoundboardAudio();
    stopCountdownAudio();
  }
  const ctx = getAudioContext();
  if (!ctx) return;
  if (silenced) {
    stopAmbienceNodes(ctx);
    notifyAudioBlockedListeners();
  } else if (crowdEnabledState && crowdVolumeState > 0) {
    setCrowdAmbience({ enabled: crowdEnabledState, volume: crowdVolumeState });
  } else {
    notifyAudioBlockedListeners();
  }
}

export async function unlockBroadcastAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    preloadAllTracks(ctx);
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const ok = ctx.state === 'running';
    if (ok && crowdEnabledState && crowdVolumeState > 0 && !adAudioSilencedState) {
      setCrowdAmbience({ enabled: crowdEnabledState, volume: crowdVolumeState });
    }
    notifyAudioBlockedListeners();
    return ok;
  } catch {
    notifyAudioBlockedListeners();
    return false;
  }
}

function scheduleCrowdGainModulation(
  ctx: AudioContext,
  targetGain: number,
  holdMs: number
): void {
  if (!crowdEnabledState || crowdVolumeState <= 0) return;

  void ensureAmbienceRunning(ctx).then((nodes) => {
    if (!nodes) return;
    const now = ctx.currentTime;
    surgeUntilMs = Date.now() + holdMs;

    nodes.masterGain.gain.cancelScheduledValues(now);
    nodes.masterGain.gain.setValueAtTime(nodes.masterGain.gain.value, now);
    nodes.masterGain.gain.linearRampToValueAtTime(targetGain, now + 0.12);

    if (surgeRestoreTimer !== null) {
      window.clearTimeout(surgeRestoreTimer);
    }
    surgeRestoreTimer = window.setTimeout(() => {
      surgeRestoreTimer = null;
      if (!sharedCtx || !ambienceNodes) return;
      if (!crowdEnabledState || crowdVolumeState <= 0) {
        stopAmbienceNodes(sharedCtx);
        return;
      }
      ambienceNodes.masterGain.gain.setTargetAtTime(
        computeEffectiveCrowdGain(crowdVolumeState),
        sharedCtx.currentTime,
        0.45
      );
    }, holdMs);
  });
}

function playDecodedBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  gainLevel: number,
  delaySec = 0
): void {
  const out = getMasterOutput(ctx);
  const startAt = ctx.currentTime + delaySec;
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.01, gainLevel), startAt);

  src.connect(gain);
  gain.connect(out);
  src.start(startAt);
}

function playHtmlAudioFallback(urls: string[], volume01: number): void {
  if (typeof Audio === 'undefined') return;
  const tryIdx = (idx: number) => {
    if (idx >= urls.length) return;
    const el = new Audio(urls[idx]);
    el.volume = Math.max(0, Math.min(1, volume01));
    el.onerror = () => tryIdx(idx + 1);
    void el.play().catch(() => tryIdx(idx + 1));
  };
  tryIdx(0);
}

export function playBroadcastSound(event: BroadcastSoundEvent, volume = sfxVolumeState): void {
  const clampedVol = Math.max(0, Math.min(100, volume));
  if (!sfxEnabledState || clampedVol <= 0 || adAudioSilencedState) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const baseCrowd = computeBaselineCrowdGain(crowdVolumeState);
  const eventGain = Math.max(0.68, Math.min(1.25, 0.58 + (clampedVol / 100) * 0.67));

  const run = async () => {
    switch (event) {
      case 'four':
      case 'six':
      case 'milestone': {
        const surgeTarget = Math.min(1.0, Math.max(0.65, baseCrowd * 2.6 + 0.35));
        const holdMs = event === 'six' ? 4200 : 3600;
        scheduleCrowdGainModulation(ctx, surgeTarget, holdMs);

        const cheerBuf = await loadEventCheerBuffer(ctx);
        if (cheerBuf) {
          playDecodedBuffer(ctx, cheerBuf, event === 'six' ? eventGain * 1.08 : eventGain);
        } else {
          playHtmlAudioFallback(
            [TRACK_URLS.eventCheerOpus, TRACK_URLS.eventCheerFallbackMp3],
            Math.min(1, eventGain)
          );
        }
        break;
      }
      case 'wicket': {
        const surgeTarget = Math.min(1.0, Math.max(0.7, baseCrowd * 2.7 + 0.38));
        scheduleCrowdGainModulation(ctx, surgeTarget, 4400);

        const [outBuf, cheerBuf] = await Promise.all([
          fetchAndDecodeAudio(ctx, TRACK_URLS.outCall),
          loadEventCheerBuffer(ctx),
        ]);
        if (outBuf) {
          playDecodedBuffer(ctx, outBuf, Math.min(1.3, eventGain * 1.12), 0);
        } else {
          playHtmlAudioFallback([TRACK_URLS.outCall], 1);
        }
        if (cheerBuf) {
          // Layer the .opus stadium eruption right behind the crisp "OUT" voice
          playDecodedBuffer(ctx, cheerBuf, eventGain * 0.95, 0.18);
        } else {
          playHtmlAudioFallback(
            [TRACK_URLS.eventCheerOpus, TRACK_URLS.eventCheerFallbackMp3],
            Math.min(1, eventGain * 0.95)
          );
        }
        break;
      }
      case 'wide': {
        // Slightly duck crowd temporarily so the "Wide ball" call is crystal clear
        scheduleCrowdGainModulation(ctx, Math.max(0.02, baseCrowd * 0.35), 1400);
        const wideBuf = await fetchAndDecodeAudio(ctx, TRACK_URLS.wideBall);
        if (wideBuf) {
          playDecodedBuffer(ctx, wideBuf, Math.min(1.25, eventGain * 1.05));
        } else {
          playHtmlAudioFallback([TRACK_URLS.wideBall], Math.min(1, eventGain));
        }
        break;
      }
      case 'no_ball': {
        // Strongly duck crowd temporarily so the stadium siren + No-Ball alert cuts through loud and clear
        scheduleCrowdGainModulation(ctx, Math.max(0.005, baseCrowd * 0.12), 2300);

        const activeCustomUrl = customNoBallSoundUrl.trim();
        if (activeCustomUrl) {
          const customBuf = await fetchAndDecodeAudio(ctx, activeCustomUrl);
          if (customBuf) {
            playDecodedBuffer(ctx, customBuf, Math.min(1.55, Math.max(1.15, eventGain * 1.32)));
          } else {
            playHtmlAudioFallback([activeCustomUrl], 1);
          }
        } else {
          // Loud dual-oscillator rising/falling stadium No-Ball siren + crisp voice call
          playSynthesizedNoBallSiren(ctx, Math.min(1.55, Math.max(1.12, eventGain * 1.28)));
          const nbBuf = await fetchAndDecodeAudio(ctx, TRACK_URLS.noBall);
          if (nbBuf) {
            playDecodedBuffer(ctx, nbBuf, Math.min(1.3, eventGain * 1.1), 0.24);
          } else {
            window.setTimeout(() => {
              playHtmlAudioFallback([TRACK_URLS.noBall], Math.min(1, eventGain));
            }, 240);
          }
        }
        break;
      }
      case 'champion': {
        // Massive stadium crowd roar + staggered eruption tail for Championship win
        const surgeTarget = 1.0;
        scheduleCrowdGainModulation(ctx, surgeTarget, 6800);

        const cheerBuf = await loadEventCheerBuffer(ctx);
        const champGain = Math.min(1.35, Math.max(0.95, eventGain * 1.18));
        if (cheerBuf) {
          playDecodedBuffer(ctx, cheerBuf, champGain, 0);
          playDecodedBuffer(ctx, cheerBuf, champGain * 0.9, 0.55);
        } else {
          playHtmlAudioFallback(
            [TRACK_URLS.eventCheerOpus, TRACK_URLS.eventCheerFallbackMp3],
            1
          );
          window.setTimeout(() => {
            playHtmlAudioFallback(
              [TRACK_URLS.eventCheerOpus, TRACK_URLS.eventCheerFallbackMp3],
              0.92
            );
          }, 550);
        }
        break;
      }
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(() => void run()).catch(() => {});
  } else {
    void run();
  }
}

function getNoiseBurstBuffer(ctx: AudioContext, durationSec = 0.08): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const len = Math.max(64, Math.floor(sampleRate * durationSec));
  const buf = ctx.createBuffer(1, len, sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

export async function resumeWheelAudioContext(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

function resolveWheelEffectLevel(options?: {
  respectBroadcastMute?: boolean;
  volume?: number;
}): number | null {
  const respectMute = options?.respectBroadcastMute ?? false;
  if (respectMute && (!sfxEnabledState || adAudioSilencedState)) {
    return null;
  }
  const rawVol =
    options?.volume ?? (respectMute ? sfxVolumeState : Math.max(82, sfxVolumeState));
  const clamped = Math.max(0, Math.min(100, rawVol));
  if (clamped <= 0) return null;
  return 0.72 + (clamped / 100) * 0.96;
}

export function playWheelTickSound(
  speedRatio = 1,
  options?: { respectBroadcastMute?: boolean; volume?: number }
): void {
  const level = resolveWheelEffectLevel(options);
  if (level === null) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const s = Math.max(0.05, Math.min(1, speedRatio));
  const out = getMasterOutput(ctx);
  const now = ctx.currentTime;

  // 1. Louder snappy mechanical peg-flapper click (wood/acrylic clack)
  const osc = ctx.createOscillator();
  const oscGain = ctx.createGain();
  osc.type = 'triangle';
  const startFreq = 780 + s * 440;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(175, now + 0.026);

  const clickGain = level * (0.48 + s * 0.24);
  oscGain.gain.setValueAtTime(0.0001, now);
  oscGain.gain.linearRampToValueAtTime(clickGain, now + 0.002);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

  osc.connect(oscGain);
  oscGain.connect(out);
  osc.start(now);
  osc.stop(now + 0.032);

  // 2. Micro noise snap for authentic mechanical ratchet crispness
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBurstBuffer(ctx, 0.02);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1450 + s * 980, now);
  bp.Q.setValueAtTime(2.0, now);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(level * 0.42, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

  noiseSrc.connect(bp);
  bp.connect(noiseGain);
  noiseGain.connect(out);
  noiseSrc.start(now);
  noiseSrc.stop(now + 0.022);
}

export function playWheelSelectTing(options?: {
  respectBroadcastMute?: boolean;
  volume?: number;
}): void {
  const level = resolveWheelEffectLevel(options);
  if (level === null) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const fire = () => {
    const out = getMasterOutput(ctx);
    const now = ctx.currentTime;
    const partials = [
      { freq: 1318.51, gain: 0.56, decay: 1.2 }, // E6 bell
      { freq: 1975.53, gain: 0.36, decay: 1.0 }, // B6 chime
      { freq: 2637.02, gain: 0.22, decay: 0.78 }, // E7 shimmer
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(level * p.gain, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + p.decay + 0.05);
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(fire).catch(() => {});
  } else {
    fire();
  }
}

export function playCrackerCelebrationSound(options?: {
  respectBroadcastMute?: boolean;
  volume?: number;
  withCrowdRoar?: boolean;
}): void {
  const level = resolveWheelEffectLevel(options);
  if (level === null) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const fire = () => {
    const out = getMasterOutput(ctx);
    const now = ctx.currentTime;

    if (options?.withCrowdRoar && sfxEnabledState && !adAudioSilencedState) {
      playBroadcastSound('champion', options?.volume ?? sfxVolumeState);
    }

    // Staggered firework launches + cracker bursts over ~2.1s
    const bursts = [0.06, 0.28, 0.56, 0.88, 1.25, 1.68];
    bursts.forEach((offset, idx) => {
      const t0 = now + offset;

      // Short firework boom punch
      const boomOsc = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(145 - idx * 6, t0);
      boomOsc.frequency.exponentialRampToValueAtTime(36, t0 + 0.16);
      boomGain.gain.setValueAtTime(0.0001, t0);
      boomGain.gain.linearRampToValueAtTime(level * 0.48, t0 + 0.008);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
      boomOsc.connect(boomGain);
      boomGain.connect(out);
      boomOsc.start(t0);
      boomOsc.stop(t0 + 0.21);

      // Sharp crackle burst + fizzle tail
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = getNoiseBurstBuffer(ctx, 0.24);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1900 + (idx % 3) * 700, t0);
      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0001, t0);
      crackGain.gain.linearRampToValueAtTime(level * 0.46, t0 + 0.006);
      crackGain.gain.exponentialRampToValueAtTime(level * 0.12, t0 + 0.07);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.23);
      crackSrc.connect(hp);
      hp.connect(crackGain);
      crackGain.connect(out);
      crackSrc.start(t0);
      crackSrc.stop(t0 + 0.24);

      // Micro-pops trailing each shell
      for (let m = 1; m <= 3; m += 1) {
        const tm = t0 + 0.05 + m * 0.042;
        const popSrc = ctx.createBufferSource();
        popSrc.buffer = getNoiseBurstBuffer(ctx, 0.025);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3200 + m * 650, tm);
        const popG = ctx.createGain();
        popG.gain.setValueAtTime(level * 0.28, tm);
        popG.gain.exponentialRampToValueAtTime(0.0001, tm + 0.022);
        popSrc.connect(bp);
        bp.connect(popG);
        popG.connect(out);
        popSrc.start(tm);
        popSrc.stop(tm + 0.025);
      }
    });
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(fire).catch(() => {});
  } else {
    fire();
  }
}

function playSynthesizedNoBallSiren(ctx: AudioContext, level: number): void {
  const out = getMasterOutput(ctx);
  const now = ctx.currentTime;

  // 3 punchy rising/falling stadium alarm sweeps over ~1.45s
  const pulses = [
    { start: 0, dur: 0.44 },
    { start: 0.49, dur: 0.44 },
    { start: 0.98, dur: 0.5 },
  ];

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1150, now);
  bp.Q.setValueAtTime(1.15, now);
  bp.connect(out);

  for (const p of pulses) {
    const t0 = now + p.start;
    const tPeak = t0 + p.dur * 0.56;
    const tEnd = t0 + p.dur;

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.setValueAtTime(510, t0);
    oscMain.frequency.exponentialRampToValueAtTime(980, tPeak);
    oscMain.frequency.exponentialRampToValueAtTime(590, tEnd);

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.setValueAtTime(255, t0);
    oscSub.frequency.exponentialRampToValueAtTime(490, tPeak);
    oscSub.frequency.exponentialRampToValueAtTime(295, tEnd);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(Math.min(0.95, level * 0.62), t0 + 0.035);
    env.gain.setValueAtTime(Math.min(0.95, level * 0.58), tEnd - 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    oscMain.connect(env);
    oscSub.connect(env);
    env.connect(bp);

    oscMain.start(t0);
    oscSub.start(t0);
    oscMain.stop(tEnd + 0.02);
    oscSub.stop(tEnd + 0.02);
  }
}

export function previewNoBallSirenSound(
  urlOverride?: string,
  volume = Math.max(85, sfxVolumeState)
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const fire = async () => {
    const clampedVol = Math.max(25, Math.min(100, volume));
    const gainLevel = 0.72 + (clampedVol / 100) * 0.68;
    const customUrl = (urlOverride ?? customNoBallSoundUrl).trim();
    if (customUrl) {
      const buf = await fetchAndDecodeAudio(ctx, customUrl);
      if (buf) {
        playDecodedBuffer(ctx, buf, Math.min(1.5, gainLevel));
      } else {
        playHtmlAudioFallback([customUrl], Math.min(1, clampedVol / 100));
      }
      return;
    }

    playSynthesizedNoBallSiren(ctx, gainLevel);
    const nbBuf = await fetchAndDecodeAudio(ctx, TRACK_URLS.noBall);
    if (nbBuf) {
      playDecodedBuffer(ctx, nbBuf, Math.min(1.25, gainLevel * 0.9), 0.24);
    } else {
      window.setTimeout(() => {
        playHtmlAudioFallback([TRACK_URLS.noBall], 0.95);
      }, 240);
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(() => void fire()).catch(() => {});
  } else {
    void fire();
  }
}

export function playBroadcastTransitionSfx(volume = sfxVolumeState): void {
  if (!sfxEnabledState || adAudioSilencedState || volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const out = getMasterOutput(ctx);
  const now = ctx.currentTime;
  const level = 0.35 + (Math.max(0, Math.min(100, volume)) / 100) * 0.55;

  // Smooth 3.1s broadcast whoosh sweep matching the extended screen transition
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBurstBuffer(ctx, 3.1);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(2.0, now);
  filter.frequency.setValueAtTime(200, now);
  filter.frequency.exponentialRampToValueAtTime(2600, now + 1.45);
  filter.frequency.exponentialRampToValueAtTime(420, now + 3.05);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, now);
  noiseGain.gain.linearRampToValueAtTime(level * 0.42, now + 0.85);
  noiseGain.gain.setValueAtTime(level * 0.36, now + 1.95);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.08);

  noiseSrc.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(out);
  noiseSrc.start(now);
  noiseSrc.stop(now + 3.12);

  // Mid-wipe warm low sub punch
  const subOsc = ctx.createOscillator();
  const subGain = ctx.createGain();
  subOsc.type = 'sine';
  subOsc.frequency.setValueAtTime(135, now + 0.55);
  subOsc.frequency.exponentialRampToValueAtTime(42, now + 1.75);
  subGain.gain.setValueAtTime(0.0001, now + 0.55);
  subGain.gain.linearRampToValueAtTime(level * 0.38, now + 0.72);
  subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);

  subOsc.connect(subGain);
  subGain.connect(out);
  subOsc.start(now + 0.55);
  subOsc.stop(now + 1.9);
}

export type SoundboardPresetId =
  | 'crackers'
  | 'ipl_horn'
  | 'no_ball'
  | 'six'
  | 'four'
  | 'wicket'
  | 'champion';

export interface SoundboardPreset {
  id: SoundboardPresetId;
  title: string;
  subtitle: string;
  badge: string;
}

export const SOUND_BOARD_PRESETS: SoundboardPreset[] = [
  {
    id: 'crackers',
    title: 'Crackers & Fireworks',
    subtitle: 'Staggered stadium firework booms & celebratory crackle',
    badge: 'FIREWORKS',
  },
  {
    id: 'ipl_horn',
    title: 'IPL Trumpet Fanfare',
    subtitle: 'T20 brass bugle charge + dhol stadium beat',
    badge: 'IPL STYLE',
  },
  {
    id: 'no_ball',
    title: 'No-Ball Siren',
    subtitle: 'Loud rising alarm siren + No-Ball call',
    badge: 'SIREN',
  },
  {
    id: 'six',
    title: 'Maximum 6 Roar',
    subtitle: 'Stadium crowd eruption for big sixes',
    badge: '6 RUNS',
  },
  {
    id: 'four',
    title: 'Boundary 4 Cheer',
    subtitle: 'Excited crowd cheer surge for boundaries',
    badge: '4 RUNS',
  },
  {
    id: 'wicket',
    title: 'Wicket Appeal & Out',
    subtitle: 'Umpire OUT call layered with crowd roar',
    badge: 'WICKET',
  },
  {
    id: 'champion',
    title: 'Victory Anthem Roar',
    subtitle: 'Double-wave championship crowd celebration',
    badge: 'CHAMPION',
  },
];

export function playIplStadiumFanfare(options?: {
  respectBroadcastMute?: boolean;
  volume?: number;
}): void {
  const level = resolveWheelEffectLevel(options);
  if (level === null) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const fire = () => {
    const out = getMasterOutput(ctx);
    const now = ctx.currentTime;

    // Classic upbeat T20 stadium trumpet sequence (C5 - E5 - G5 - C6 fanfare)
    const notes: Array<{ freq: number; start: number; dur: number }> = [
      { freq: 523.25, start: 0.0, dur: 0.14 },
      { freq: 523.25, start: 0.18, dur: 0.14 },
      { freq: 659.25, start: 0.36, dur: 0.16 },
      { freq: 783.99, start: 0.56, dur: 0.22 },
      { freq: 659.25, start: 0.84, dur: 0.15 },
      { freq: 783.99, start: 1.04, dur: 0.2 },
      { freq: 1046.5, start: 1.3, dur: 0.55 },
    ];

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800, now);
    lp.Q.setValueAtTime(1.2, now);
    lp.connect(out);

    for (const n of notes) {
      const t0 = now + n.start;
      const tEnd = t0 + n.dur;
      const brass1 = ctx.createOscillator();
      brass1.type = 'sawtooth';
      brass1.frequency.setValueAtTime(n.freq, t0);

      const brass2 = ctx.createOscillator();
      brass2.type = 'triangle';
      brass2.frequency.setValueAtTime(n.freq * 0.5, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.min(0.82, level * 0.48), t0 + 0.02);
      g.gain.setValueAtTime(Math.min(0.76, level * 0.44), tEnd - 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      brass1.connect(g);
      brass2.connect(g);
      g.connect(lp);
      brass1.start(t0);
      brass2.start(t0);
      brass1.stop(tEnd + 0.02);
      brass2.stop(tEnd + 0.02);
    }

    // Driving dhol kick hits underneath the fanfare
    const beats = [0.0, 0.36, 0.56, 1.04, 1.3];
    for (const b of beats) {
      const t0 = now + b;
      const drum = ctx.createOscillator();
      const drumG = ctx.createGain();
      drum.type = 'sine';
      drum.frequency.setValueAtTime(140, t0);
      drum.frequency.exponentialRampToValueAtTime(48, t0 + 0.14);
      drumG.gain.setValueAtTime(0.0001, t0);
      drumG.gain.linearRampToValueAtTime(Math.min(0.9, level * 0.55), t0 + 0.008);
      drumG.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      drum.connect(drumG);
      drumG.connect(out);
      drum.start(t0);
      drum.stop(t0 + 0.18);
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(fire).catch(() => {});
  } else {
    fire();
  }
}

export function stopSoundboardAudio(): void {
  if (activeSoundboardAudioEl) {
    const el = activeSoundboardAudioEl;
    activeSoundboardAudioEl = null;
    try {
      el.onended = null;
      el.onpause = null;
      el.onerror = null;
      el.pause();
      el.currentTime = 0;
      el.removeAttribute('src');
      el.load();
    } catch {
      // ignore media teardown errors
    }
  }
  if (soundboardAmbienceDuckedState) {
    soundboardAmbienceDuckedState = false;
    applyCrowdAmbienceDuckState(false);
  }
}

export function stopCountdownAudio(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore speech synthesis cancellation errors
    }
  }
}

const COUNTDOWN_SPOKEN_WORDS: Record<number, string> = {
  10: 'Ten',
  9: 'Nine',
  8: 'Eight',
  7: 'Seven',
  6: 'Six',
  5: 'Five',
  4: 'Four',
  3: 'Three',
  2: 'Two',
  1: 'One',
};

function speakCountdownText(phrase: string, volume01: number): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(phrase);
    utter.lang = 'en-US';
    utter.rate = phrase.length > 5 ? 1.02 : 1.08;
    utter.pitch = phrase.length > 5 ? 1.12 : 1.02;
    utter.volume = Math.max(0.2, Math.min(1, volume01));
    const voices = synth.getVoices();
    const preferredVoice =
      voices.find((v) => /en[-_]IN/i.test(v.lang)) ??
      voices.find((v) => /en[-_]US|en[-_]GB/i.test(v.lang)) ??
      voices.find((v) => /^en/i.test(v.lang));
    if (preferredVoice) {
      utter.voice = preferredVoice;
    }
    synth.speak(utter);
  } catch {
    // ignore speech synthesis blocked/unavailable errors
  }
}

export function playCountdownStepSound(
  step: number | 'go',
  options?: { respectBroadcastMute?: boolean; volume?: number }
): void {
  const respectMute = options?.respectBroadcastMute ?? true;
  if (respectMute && (!sfxEnabledState || adAudioSilencedState)) {
    return;
  }
  const rawVol = options?.volume ?? sfxVolumeState;
  if (respectMute && rawVol <= 0) {
    return;
  }
  const vol = Math.max(20, Math.min(100, rawVol));
  const vol01 = vol / 100;
  const ctx = getAudioContext();

  if (step === 'go') {
    speakCountdownText("Let's go!", vol01);
    playIplStadiumFanfare({ respectBroadcastMute: respectMute, volume: vol });
    playCrackerCelebrationSound({
      respectBroadcastMute: respectMute,
      volume: vol,
      withCrowdRoar: true,
    });
    return;
  }

  const word = COUNTDOWN_SPOKEN_WORDS[step] ?? String(step);
  speakCountdownText(word, vol01);

  if (!ctx) return;
  const fireTick = () => {
    const out = getMasterOutput(ctx);
    const now = ctx.currentTime;
    const baseCrowd = computeBaselineCrowdGain(crowdVolumeState);
    if (crowdEnabledState && crowdVolumeState > 0) {
      scheduleCrowdGainModulation(ctx, Math.max(0.02, baseCrowd * 0.25), 1350);
    }

    const level = 0.52 + vol01 * 0.58;
    const isFinalThree = step <= 3;
    const toneFreq =
      step === 1 ? 880 : step === 2 ? 783.99 : step === 3 ? 659.25 : 493.88;

    // Punchy broadcast stadium pulse
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isFinalThree ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(toneFreq, now);
    osc.frequency.exponentialRampToValueAtTime(toneFreq * 0.85, now + 0.16);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(level * (isFinalThree ? 0.58 : 0.44), now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.24);

    // Deep arena kick hit underneath
    const kick = ctx.createOscillator();
    const kg = ctx.createGain();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(isFinalThree ? 150 : 120, now);
    kick.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    kg.gain.setValueAtTime(0.0001, now);
    kg.gain.linearRampToValueAtTime(level * 0.5, now + 0.006);
    kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    kick.connect(kg);
    kg.connect(out);
    kick.start(now);
    kick.stop(now + 0.18);
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(fireTick).catch(() => {});
  } else {
    fireTick();
  }
}

export function playSoundboardFx(params: {
  action?: 'play' | 'stop';
  presetId?: string;
  audioUrl?: string;
  volume?: number;
  respectBroadcastMute?: boolean;
}): void {
  if (params.action === 'stop' || params.presetId === '__stop__') {
    stopSoundboardAudio();
    return;
  }

  const respectMute = params.respectBroadcastMute ?? true;
  if (respectMute && (!sfxEnabledState || adAudioSilencedState)) {
    return;
  }

  const rawVol = params.volume ?? sfxVolumeState;
  if (respectMute && rawVol <= 0) {
    return;
  }
  const vol = Math.max(10, Math.min(100, rawVol));

  if (params.audioUrl && params.audioUrl.trim()) {
    const cleanUrl = params.audioUrl.trim();
    stopSoundboardAudio();

    if (typeof Audio !== 'undefined') {
      const el = new Audio(cleanUrl);
      el.preload = 'auto';
      el.volume = Math.max(0.05, Math.min(1, vol / 100));
      activeSoundboardAudioEl = el;
      soundboardAmbienceDuckedState = true;
      applyCrowdAmbienceDuckState(true);

      const cleanupIfCurrent = () => {
        if (activeSoundboardAudioEl !== el) return;
        activeSoundboardAudioEl = null;
        soundboardAmbienceDuckedState = false;
        applyCrowdAmbienceDuckState(false);
      };

      el.onended = cleanupIfCurrent;
      el.onpause = () => {
        if (el.ended || el.currentTime === 0) cleanupIfCurrent();
      };
      el.onerror = () => {
        cleanupIfCurrent();
      };

      void el.play().catch(() => {
        // Fallback to WebAudio buffer only if HTMLAudioElement playback failed unexpectedly
        if (activeSoundboardAudioEl === el) {
          cleanupIfCurrent();
        }
        const ctx = getAudioContext();
        if (!ctx) return;
        const playBufFallback = async () => {
          const buf = await fetchAndDecodeAudio(ctx, cleanUrl);
          if (buf) {
            const baseCrowd = computeBaselineCrowdGain(crowdVolumeState);
            scheduleCrowdGainModulation(ctx, Math.max(0.02, baseCrowd * 0.2), 4000);
            const gainLevel = Math.min(1.5, Math.max(0.65, 0.6 + (vol / 100) * 0.7));
            playDecodedBuffer(ctx, buf, gainLevel);
          }
        };
        if (ctx.state === 'suspended') {
          void ctx.resume().then(() => void playBufFallback()).catch(() => {});
        } else {
          void playBufFallback();
        }
      });
      return;
    }

    const ctx = getAudioContext();
    if (ctx) {
      const fireCustom = async () => {
        const baseCrowd = computeBaselineCrowdGain(crowdVolumeState);
        scheduleCrowdGainModulation(ctx, Math.max(0.02, baseCrowd * 0.25), 4000);
        const buf = await fetchAndDecodeAudio(ctx, cleanUrl);
        if (buf) {
          const gainLevel = Math.min(1.5, Math.max(0.65, 0.6 + (vol / 100) * 0.7));
          playDecodedBuffer(ctx, buf, gainLevel);
        }
      };
      if (ctx.state === 'suspended') {
        void ctx.resume().then(() => void fireCustom()).catch(() => {});
      } else {
        void fireCustom();
      }
    }
    return;
  }

  switch (params.presetId) {
    case 'crackers':
      playCrackerCelebrationSound({
        respectBroadcastMute: respectMute,
        volume: vol,
        withCrowdRoar: true,
      });
      break;
    case 'ipl_horn':
      playIplStadiumFanfare({
        respectBroadcastMute: respectMute,
        volume: vol,
      });
      break;
    case 'no_ball':
      if (!respectMute) {
        previewNoBallSirenSound(undefined, vol);
      } else {
        playBroadcastSound('no_ball', vol);
      }
      break;
    case 'six':
      playBroadcastSound('six', vol);
      break;
    case 'four':
      playBroadcastSound('four', vol);
      break;
    case 'wicket':
      playBroadcastSound('wicket', vol);
      break;
    case 'champion':
      playBroadcastSound('champion', vol);
      break;
  }
}
