export type BroadcastSoundEvent = 'four' | 'six' | 'wicket' | 'wide' | 'no_ball' | 'milestone';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

export async function unlockBroadcastAudio(): Promise<boolean> {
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

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  peakGain: number
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playCrowdNoiseBurst(ctx: AudioContext, startOffset: number, duration: number, peakGain: number, bandFreq = 1200) {
  const sampleRate = ctx.sampleRate;
  const frameCount = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const now = ctx.currentTime + startOffset;
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(bandFreq, now);
  filter.Q.setValueAtTime(1.1, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + Math.min(0.08, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(now);
  source.stop(now + duration + 0.02);
}

export function playBroadcastSound(event: BroadcastSoundEvent): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const run = () => {
    switch (event) {
      case 'four': {
        // Bat hit + bright ascending stadium fanfare + crowd cheer
        playCrowdNoiseBurst(ctx, 0, 0.08, 0.25, 2200);
        playCrowdNoiseBurst(ctx, 0.08, 0.9, 0.14, 1400);
        playTone(ctx, 523.25, 523.25, 0.02, 0.16, 'triangle', 0.22); // C5
        playTone(ctx, 659.25, 659.25, 0.11, 0.18, 'triangle', 0.22); // E5
        playTone(ctx, 783.99, 783.99, 0.2, 0.25, 'triangle', 0.24); // G5
        playTone(ctx, 1046.5, 1046.5, 0.29, 0.45, 'sawtooth', 0.16); // C6
        break;
      }
      case 'six': {
        // Heavy crack + rocket sweep + championship major chord + crowd roar
        playTone(ctx, 150, 55, 0, 0.2, 'sine', 0.35);
        playCrowdNoiseBurst(ctx, 0.04, 1.35, 0.22, 1600);
        playTone(ctx, 280, 960, 0.04, 0.32, 'sawtooth', 0.12);
        playTone(ctx, 392.0, 392.0, 0.18, 0.55, 'triangle', 0.22); // G4
        playTone(ctx, 493.88, 493.88, 0.25, 0.55, 'triangle', 0.2); // B4
        playTone(ctx, 587.33, 587.33, 0.32, 0.65, 'sawtooth', 0.16); // D5
        playTone(ctx, 783.99, 783.99, 0.4, 0.75, 'sawtooth', 0.18); // G5
        break;
      }
      case 'wicket': {
        // Timber rattle + dramatic descending stadium horn
        playCrowdNoiseBurst(ctx, 0, 0.12, 0.32, 2800);
        playCrowdNoiseBurst(ctx, 0.07, 0.14, 0.26, 1900);
        playTone(ctx, 220, 65, 0.02, 0.35, 'sawtooth', 0.22);
        playTone(ctx, 440, 293.66, 0.16, 0.42, 'sawtooth', 0.2);
        playTone(ctx, 293.66, 146.83, 0.42, 0.65, 'triangle', 0.24);
        break;
      }
      case 'wide': {
        // Twin crisp umpire whistle chirp
        playTone(ctx, 1780, 2120, 0, 0.13, 'sine', 0.18);
        playTone(ctx, 1850, 2240, 0.16, 0.16, 'sine', 0.18);
        break;
      }
      case 'no_ball': {
        // Double stadium alert siren buzz
        playTone(ctx, 580, 520, 0, 0.18, 'square', 0.12);
        playTone(ctx, 580, 520, 0.24, 0.22, 'square', 0.12);
        break;
      }
      case 'milestone': {
        playCrowdNoiseBurst(ctx, 0.05, 1.0, 0.18, 1500);
        playTone(ctx, 523.25, 523.25, 0.02, 0.22, 'triangle', 0.22);
        playTone(ctx, 659.25, 659.25, 0.14, 0.25, 'triangle', 0.22);
        playTone(ctx, 783.99, 783.99, 0.26, 0.5, 'triangle', 0.24);
        break;
      }
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(run).catch(() => {});
  } else {
    run();
  }
}
