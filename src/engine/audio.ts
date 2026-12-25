import soundBank from './catcursor/sounds.json';

export type SoundClipName =
  | 'meow1'
  | 'meow2'
  | 'meow3'
  | 'meow4'
  | 'mew1'
  | 'mew2'
  | 'pat'
  | 'pats'
  | 'rub'
  | 'drop'
  | 'fall'
  | 'roll'
  | 'purr'
  | 'sleep';

export type LoopClipName = 'roll' | 'purr' | 'sleep';

export const SOUND_CLIPS = soundBank.clips as Record<SoundClipName, string>;
export const SOUND_LOOPS = soundBank.loops as Record<LoopClipName, [number, number]>;

const LOUD_MEOWS: SoundClipName[] = ['meow1', 'meow2', 'meow3', 'meow4'];
const SOFT_MEWS: SoundClipName[] = ['mew1', 'mew2'];

const COAT_PITCH: Record<string, number> = {
  black: 1.06,
  orange: 0.88,
  silver: 1.02,
  blue: 0.94,
  cream: 1.08,
  mocha: 0.90,
  ivory: 1.12,
  custom: 1.0,
};

interface ActiveLoop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  out: number;
  rate: number;
}

interface OneShotOpts {
  rate?: number;
  vary?: number;
  gain?: number;
  gap?: number;
  group?: string;
}

interface LoopOpts {
  rate?: number;
  fade?: number;
  out?: number;
  gain?: number;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Sample-based Web Audio engine matching cat-cursor-xi.vercel.app 1:1:
 * - Lazy AudioContext creation & decoding of all 14 cat MP3 samples on first user gesture
 * - Exact coat pitch multipliers (black: 1.06x, orange: 0.88x) & random pitch jitter
 * - Exact non-repeating loud meow cycling (0.7s gap) & soft mew (0.35s gap)
 * - Exact paw pat / double-paw pats (vary 0.16), stretch rub / drop, spinFall fall (vary 0)
 * - Exact seamless loop regions for roll, purr, and 14-second sleep breathing with fade-in/out
 * - Automatic fade-out & suspend on document.hidden or mute toggle
 */
export class PetAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<SoundClipName, AudioBuffer>();
  private decodingStarted = false;
  private enabled = true;
  private lastPlayedAt = new Map<string, number>();
  private loops = new Map<LoopClipName, ActiveLoop>();
  private fallSource: AudioBufferSourceNode | null = null;
  private lastLoudIdx = -1;
  private sleepEnteredAt = 0;
  private gesturesBound = false;

  constructor() {
    this.bindLifecycle();
  }

  private bindLifecycle(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined' || this.gesturesBound) {
      return;
    }
    this.gesturesBound = true;

    const unlock = () => {
      if (this.enabled && !document.hidden) {
        this.wake();
      }
    };

    for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const) {
      window.addEventListener(ev, unlock, { capture: true, passive: true });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.silenceAll(0.05);
        if (this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else if (this.enabled) {
        this.wake();
      }
    });
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.enabled === next) return;
    this.enabled = next;
    if (!next) {
      this.silenceAll(0.08);
    } else if (typeof document === 'undefined' || !document.hidden) {
      this.wake();
    }
  }

  /** Kept for config compatibility; master gain remains 1.0 matching original sound engine. */
  setVolume(_vol: number): void {
    // Original #vol HUD adjusts loud/soft meow state without scaling master AudioContext gain.
  }

  private wake(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 1.0;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return;
      }
    }

    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.decodingStarted) {
      this.decodingStarted = true;
      this.decodeAllSamples();
    }
  }

  private decodeAllSamples(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    for (const [key, b64] of Object.entries(SOUND_CLIPS) as [SoundClipName, string][]) {
      try {
        const arrBuf = base64ToArrayBuffer(b64);
        ctx
          .decodeAudioData(arrBuf)
          .then((decoded) => {
            this.buffers.set(key, decoded);
          })
          .catch(() => {
            // Ignore malformed decode in headless/non-codec environments
          });
      } catch {
        // Ignore
      }
    }
  }

  private coatRate(coatKey: string): number {
    return COAT_PITCH[coatKey] ?? 1.0;
  }

  private canPlay(name: SoundClipName): AudioBuffer | null {
    if (!this.enabled) return null;
    if (typeof document !== 'undefined' && document.hidden) return null;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return null;
    return this.buffers.get(name) ?? null;
  }

  private playOneShot(name: SoundClipName, opts: OneShotOpts = {}): AudioBufferSourceNode | null {
    const buffer = this.canPlay(name);
    if (!buffer || !this.ctx || !this.masterGain) return null;

    const nowSec = this.ctx.currentTime;
    const group = opts.group ?? name;
    const gap = opts.gap ?? 0.04;
    const prev = this.lastPlayedAt.get(group) ?? -1e9;
    if (nowSec - prev < gap) return null;
    this.lastPlayedAt.set(group, nowSec);

    const vary = opts.vary == null ? 0.1 : opts.vary;
    const rate = (opts.rate ?? 1) * (1 + (Math.random() - 0.5) * vary);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = Math.max(0.25, rate);

    const gain = this.ctx.createGain();
    gain.gain.value = opts.gain ?? 1;

    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(nowSec);
    return src;
  }

  private setLoop(name: LoopClipName, active: boolean, opts: LoopOpts = {}): void {
    const existing = this.loops.get(name);
    if (!active) {
      if (existing && this.ctx) {
        const now = this.ctx.currentTime;
        const out = opts.out ?? existing.out ?? 0.2;
        try {
          existing.gain.gain.cancelScheduledValues(now);
          existing.gain.gain.setTargetAtTime(0, now, Math.max(0.01, out / 3));
          existing.src.stop(now + out * 2);
        } catch {
          // Ignore already-stopped source
        }
        this.loops.delete(name);
      }
      return;
    }

    if (existing) return;

    const buffer = this.canPlay(name);
    if (!buffer || !this.ctx || !this.masterGain) return;

    const [loopStart, loopDur] = SOUND_LOOPS[name];
    const now = this.ctx.currentTime;
    const rate = opts.rate ?? 1;
    const fade = opts.fade ?? 0.2;
    const targetGain = opts.gain ?? 1;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = loopStart;
    src.loopEnd = Math.min(buffer.duration, loopStart + loopDur);
    src.playbackRate.value = Math.max(0.25, rate);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(1e-4, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + fade);

    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, loopStart);

    this.loops.set(name, {
      src,
      gain,
      out: opts.out ?? 0.2,
      rate,
    });
  }

  private silenceAll(outSec = 0.05): void {
    for (const name of [...this.loops.keys()]) {
      this.setLoop(name, false, { out: outSec });
    }
    if (this.fallSource) {
      try {
        this.fallSource.stop();
      } catch {
        // Ignore
      }
      this.fallSource = null;
    }
  }

  /** Fade out coat-pitched loops smoothly when switching cat coats. */
  swapCoat(): void {
    this.setLoop('purr', false, { out: 0.15 });
    this.setLoop('sleep', false, { out: 0.15 });
  }

  /** Left/Right (`pat`) or Middle (`pats`) paw impact sound with ±8% pitch jitter. */
  paw(side: 'left' | 'right' | 'both'): void {
    this.playOneShot(side === 'both' ? 'pats' : 'pat', { vary: 0.16 });
  }

  /** Loud meow (`meow1`–`meow4`, 0.7s cooldown) vs soft mew (`mew1`–`mew2`, 0.35s cooldown). */
  meow(loud: number, coatKey = 'black'): void {
    const rate = this.coatRate(coatKey);
    if (loud > 0.5) {
      const next =
        this.lastLoudIdx < 0
          ? Math.floor(Math.random() * LOUD_MEOWS.length)
          : (this.lastLoudIdx + 1 + Math.floor(Math.random() * 2)) % LOUD_MEOWS.length;
      this.lastLoudIdx = next;
      this.playOneShot(LOUD_MEOWS[next], {
        rate,
        vary: 0.1,
        gap: 0.7,
        group: 'meow',
        gain: 1,
      });
    } else {
      const pick = SOFT_MEWS[Math.floor(Math.random() * SOFT_MEWS.length)];
      this.playOneShot(pick, {
        rate,
        vary: 0.1,
        gap: 0.35,
        group: 'meow',
        gain: 1,
      });
    }
  }

  /** State transition one-shots: grab `rub`, release `drop`, dizzy `fall`, sleep timer reset. */
  onStateChange(state: string, prev: string): void {
    if (state === 'stretch' && prev !== 'stretch') {
      this.playOneShot('rub');
    } else if (prev === 'stretch' && state !== 'stretch' && state !== 'spinFall') {
      this.playOneShot('drop');
    }

    if (state === 'spinFall' && prev !== 'spinFall') {
      if (this.fallSource) {
        try {
          this.fallSource.stop();
        } catch {
          // Ignore
        }
      }
      this.fallSource = this.playOneShot('fall', { vary: 0 });
    } else if (prev === 'spinFall' && state !== 'spinFall') {
      this.fallSource = null;
    }

    if (state === 'sleep' && prev !== 'sleep') {
      this.sleepEnteredAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
  }

  /** Per-frame continuous loop controller for `purr360`, `roll`, and 14s `sleep`. */
  frame(state: string, coatKey = 'black'): void {
    if (!this.enabled || !state) {
      this.setLoop('purr', false, { out: 0.2 });
      this.setLoop('roll', false, { out: 0.12 });
      this.setLoop('sleep', false, { out: 0.4 });
      return;
    }

    const rate = this.coatRate(coatKey);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.setLoop('purr', state === 'purr360', { rate, fade: 0.35, out: 0.6 });
    this.setLoop('roll', state === 'roll', { rate: 1, fade: 0.08, out: 0.12 });
    this.setLoop('sleep', state === 'sleep' && nowMs - this.sleepEnteredAt < 14000, {
      rate,
      fade: 1.2,
      out: 1.6,
    });
  }
}
