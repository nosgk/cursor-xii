import soundBank from './catcursor/sounds.json';

export type SoundClipName = keyof typeof soundBank.clips;

export type LoopClipName = keyof typeof soundBank.loops;

export type VoiceProfileName = keyof typeof soundBank.voices;

export interface VoiceProfile {
  loud: SoundClipName[];
  soft: SoundClipName[];
  happy: LoopClipName;
  sleep: LoopClipName;
  wait?: number;
  again?: number;
}

export type CustomAudioPresetName = VoiceProfileName | 'wolf' | 'dragon';

export const SOUND_CLIPS = soundBank.clips as Record<SoundClipName, string>;
export const SOUND_LOOPS = soundBank.loops as Record<LoopClipName, [number, number]>;
export const SOUND_VOICES = soundBank.voices as Record<VoiceProfileName, VoiceProfile>;

const COAT_PITCH: Record<string, number> = {
  black: 1.06,
  orange: 0.88,
  calico: 1.04,
  goldenShaded: 0.92,
  mainecoon: 0.86,
  siamese: 1.08,
  silver: 1.02,
  blue: 0.94,
  cream: 1.08,
  mocha: 0.9,
  ivory: 1.12,
  dog: 1.0,
  pug: 1.0,
  dachshund: 1.0,
  golden: 1.0,
  maliketh: 0.74,
  'maliketh-black-blade': 0.74,
  hamster: 1.0,
  mouse: 1.16,
  rabbit: 1.0,
  fox: 1.0,
  redpanda: 1.0,
  crab: 1.0,
  jumping: 1.14,
  'jumping-spider': 1.14,
  tarantula: 0.88,
  widow: 1.04,
  'black-widow': 1.04,
  custom: 1.0,
};

const COAT_TO_VOICE: Record<string, VoiceProfileName> = {
  black: 'cat',
  'black-cat': 'cat',
  orange: 'cat',
  'orange-cat': 'cat',
  calico: 'cat',
  'calico-cat': 'cat',
  goldenShaded: 'cat',
  'golden-shaded-cat': 'cat',
  mainecoon: 'cat',
  siamese: 'cat',
  silver: 'cat',
  'silver-cat': 'cat',
  blue: 'cat',
  'blue-cat': 'cat',
  cream: 'cat',
  'cream-cat': 'cat',
  mocha: 'cat',
  'mocha-cat': 'cat',
  ivory: 'cat',
  'ivory-cat': 'cat',
  dog: 'dog',
  'brown-dog': 'dog',
  pug: 'pug',
  dachshund: 'dachshund',
  golden: 'golden',
  'golden-retriever': 'golden',
  maliketh: 'dog',
  'maliketh-black-blade': 'dog',
  hamster: 'hamster',
  'golden-hamster': 'hamster',
  mouse: 'hamster',
  rabbit: 'rabbit',
  'grey-rabbit': 'rabbit',
  fox: 'fox',
  redpanda: 'redpanda',
  'red-panda': 'redpanda',
  crab: 'crab',
  jumping: 'spider',
  'jumping-spider': 'spider',
  tarantula: 'spider',
  widow: 'spider',
  'black-widow': 'spider',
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

function isVoiceProfileName(v: string): v is VoiceProfileName {
  return v in SOUND_VOICES;
}

/**
 * Multi-animal sample-based Web Audio engine matching cat-cursor-xi.vercel.app 1:1:
 * - Lazy AudioContext creation & decoding of all 65 real MP3 samples across 10 animal voice banks
 *   (cat, dog, pug, dachshund, golden, hamster, rabbit + fox, redpanda, crab voice banks)
 * - Exact coat pitch multipliers (black: 1.06x, orange: 0.88x, non-cat animals: 1.0x) & random pitch jitter
 * - Exact non-repeating loud vocalization cycling (0.7s gap), soft vocalization (0.35s gap),
 *   optional pre-delay (`wait`, e.g. rabbit thump 0.1s), and cute double-call follow-up (`again` @ 0.8 gain)
 * - Exact paw pat / double-paw pats (vary 0.16), stretch rub / drop, spinFall fall (vary 0)
 * - Exact seamless loop regions for roll and every animal's happy (purr/pant/nibble/munch/foxchatter/bamboo/bubbles)
 *   and 14-second sleep breathing (sleep/dogsleep/hamsleep/rabbitsleep/tide) loops
 * - Automatic fade-out & suspend on document.hidden, mute toggle, or pet switching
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
  private lastLoudIdx = 0;
  private sleepEnteredAt = 0;
  private gesturesBound = false;
  private activeVoiceKey: VoiceProfileName = 'cat';
  private pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  private customBuffers = new Map<string, Map<SoundClipName, AudioBuffer>>();
  private customRawAudio = new Map<string, Partial<Record<SoundClipName, Uint8Array>>>();
  private customPresets = new Map<string, { preset: CustomAudioPresetName; pitch: number }>();

  constructor() {
    this.bindLifecycle();
  }

  /** Register custom sound clips and/or voice preset from an imported animal `.zip` pack. */
  registerCustomAudio(
    animalId: string,
    opts: {
      preset?: CustomAudioPresetName;
      voicePitch?: number;
      clips?: Partial<Record<SoundClipName, Uint8Array>>;
    }
  ): void {
    const rawPreset: CustomAudioPresetName = opts.preset ?? 'cat';
    const defaultPitch = rawPreset === 'dragon' ? 0.62 : 1.0;
    this.customPresets.set(animalId, {
      preset: rawPreset,
      pitch: opts.voicePitch ?? defaultPitch,
    });
    if (opts.clips && Object.keys(opts.clips).length > 0) {
      this.customRawAudio.set(animalId, opts.clips);
      if (this.ctx) {
        this.decodeCustomClipsFor(animalId, opts.clips);
      }
    } else {
      this.customRawAudio.delete(animalId);
      this.customBuffers.delete(animalId);
    }
  }

  unregisterCustomAudio(animalId: string): void {
    this.customPresets.delete(animalId);
    this.customRawAudio.delete(animalId);
    this.customBuffers.delete(animalId);
  }

  private clearPendingTimers(): void {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      fn();
    }, delayMs);
    this.pendingTimers.add(timer);
  }

  private decodeCustomClipsFor(
    animalId: string,
    clips: Partial<Record<SoundClipName, Uint8Array>>
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    let map = this.customBuffers.get(animalId);
    if (!map) {
      map = new Map();
      this.customBuffers.set(animalId, map);
    }
    for (const [key, bytes] of Object.entries(clips) as [SoundClipName, Uint8Array][]) {
      if (!bytes || bytes.byteLength === 0) continue;
      try {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        ctx
          .decodeAudioData(copy.buffer)
          .then((decoded) => {
            map!.set(key, decoded);
          })
          .catch(() => {
            // Ignore undecodable audio format
          });
      } catch {
        // Ignore
      }
    }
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
    // Original #vol HUD adjusts loud/soft vocalization state without scaling master AudioContext gain.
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
      for (const [id, clips] of this.customRawAudio.entries()) {
        this.decodeCustomClipsFor(id, clips);
      }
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

  /** Resolve the voice profile key for any built-in coat, species ID, or custom pack ID. */
  resolveVoiceKey(coatKey = 'black'): VoiceProfileName {
    const custom = this.customPresets.get(coatKey);
    if (custom) {
      if (isVoiceProfileName(custom.preset)) return custom.preset;
      if (custom.preset === 'wolf' || custom.preset === 'dragon') return 'dog';
    }
    const direct = COAT_TO_VOICE[coatKey];
    if (direct) return direct;
    if (isVoiceProfileName(coatKey)) return coatKey;

    const rig = (globalThis as unknown as {
      CatRig?: { COATS?: Record<string, { animal?: string }>; ANIMALS?: Record<string, { kind?: string }> };
    }).CatRig;
    const coatAnimal = rig?.COATS?.[coatKey]?.animal;
    if (coatAnimal) {
      if (isVoiceProfileName(coatAnimal)) return coatAnimal;
      const kind = rig?.ANIMALS?.[coatAnimal]?.kind;
      if (kind && isVoiceProfileName(kind)) return kind;
    }
    return 'cat';
  }

  getVoiceProfile(coatKey = 'black'): VoiceProfile {
    return SOUND_VOICES[this.resolveVoiceKey(coatKey)] ?? SOUND_VOICES.cat;
  }

  private coatRate(coatKey: string): number {
    const custom = this.customPresets.get(coatKey);
    if (custom) return custom.pitch;
    return COAT_PITCH[coatKey] ?? 1.0;
  }

  private canPlay(name: SoundClipName, animalKey?: string): AudioBuffer | null {
    if (!this.enabled) return null;
    if (typeof document !== 'undefined' && document.hidden) return null;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return null;
    if (animalKey) {
      const custom = this.customBuffers.get(animalKey)?.get(name);
      if (custom) return custom;
    }
    return this.buffers.get(name) ?? null;
  }

  private playOneShot(
    name: SoundClipName,
    opts: OneShotOpts = {},
    animalKey?: string
  ): AudioBufferSourceNode | null {
    const buffer = this.canPlay(name, animalKey);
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

  /** Synthesized playful-yet-noble wolf/dragon howl for `wolf` / `dragon` custom 3D packs (e.g. Maliketh). */
  private synthWolfVoice(loud: number, pitch: number): boolean {
    if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return false;
    }
    const now = this.ctx.currentTime;
    const prev = this.lastPlayedAt.get('meow') ?? -1e9;
    const gap = loud > 0.5 ? 0.55 : 0.32;
    if (now - prev < gap) return true;
    this.lastPlayedAt.set('meow', now);

    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    const jitter = 1 + (Math.random() - 0.5) * 0.08;
    const baseF = 175 * pitch * jitter;
    const dur = loud > 0.5 ? 0.44 : 0.16;

    osc.type = 'sawtooth';
    sub.type = 'triangle';

    if (loud > 0.5) {
      osc.frequency.setValueAtTime(baseF * 0.92, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.65, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.15, now + dur);
      sub.frequency.setValueAtTime(baseF * 0.46, now);
      sub.frequency.exponentialRampToValueAtTime(baseF * 0.82, now + 0.14);
      sub.frequency.exponentialRampToValueAtTime(baseF * 0.58, now + dur);
    } else {
      osc.frequency.setValueAtTime(baseF * 1.4, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.72, now + dur);
      sub.frequency.setValueAtTime(baseF * 0.7, now);
      sub.frequency.exponentialRampToValueAtTime(baseF * 0.38, now + dur);
    }

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(loud > 0.5 ? 640 : 480, now);
    filter.Q.setValueAtTime(2.6, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(loud > 0.5 ? 0.24 : 0.14, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    sub.start(now);
    osc.stop(now + dur + 0.02);
    sub.stop(now + dur + 0.02);
    return true;
  }

  private setLoop(name: LoopClipName, active: boolean, opts: LoopOpts = {}, animalKey?: string): void {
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

    const customBuf = animalKey ? this.customBuffers.get(animalKey)?.get(name) : undefined;
    const buffer = customBuf ?? this.canPlay(name);
    if (!buffer || !this.ctx || !this.masterGain) return;

    const [loopStart, loopDur] = customBuf
      ? [0, Math.max(0.1, buffer.duration)]
      : SOUND_LOOPS[name];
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
    this.clearPendingTimers();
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

  /** Fade out previous animal's happy/sleep loops smoothly when switching pets or coats. */
  swapCoat(nextCoatKey?: string): void {
    this.clearPendingTimers();
    const keepVoice = nextCoatKey ? this.getVoiceProfile(nextCoatKey) : null;
    if (nextCoatKey) {
      this.activeVoiceKey = this.resolveVoiceKey(nextCoatKey);
    }
    for (const voice of Object.values(SOUND_VOICES)) {
      if (!keepVoice || voice.happy !== keepVoice.happy) {
        this.setLoop(voice.happy, false, { out: 0.15 });
      }
      if (!keepVoice || voice.sleep !== keepVoice.sleep) {
        this.setLoop(voice.sleep, false, { out: 0.15 });
      }
    }
  }

  /** Left/Right (`pat`) or Middle (`pats`) paw impact sound with ±8% pitch jitter. */
  paw(side: 'left' | 'right' | 'both', animalKey?: string): void {
    this.playOneShot(side === 'both' ? 'pats' : 'pat', { vary: 0.16 }, animalKey);
  }

  private triggerVoiceNow(loud: number, coatKey: string, voiceKey: VoiceProfileName): void {
    const customMap = this.customBuffers.get(coatKey);
    const customPreset = this.customPresets.get(coatKey);

    // Custom uploaded audio clip inside a user `.zip` takes top priority
    if (customMap && (customMap.has('meow1') || customMap.has('mew1'))) {
      const target: SoundClipName = loud > 0.5 && customMap.has('meow1') ? 'meow1' : 'mew1';
      this.playOneShot(
        customMap.has(target) ? target : 'meow1',
        { rate: this.coatRate(coatKey), vary: 0.1, gap: loud > 0.5 ? 0.6 : 0.35, group: 'meow' },
        coatKey
      );
      return;
    }

    // Synthesized howl for `wolf` / `dragon` custom 3D packs (e.g. Maliketh)
    if (customPreset && (customPreset.preset === 'wolf' || customPreset.preset === 'dragon')) {
      if (this.synthWolfVoice(loud, customPreset.pitch)) {
        return;
      }
    }

    const voice = SOUND_VOICES[voiceKey] ?? SOUND_VOICES.cat;
    const loudList = voice.loud;
    const rate = this.coatRate(coatKey);
    let pick: SoundClipName;
    if (loud > 0.5) {
      this.lastLoudIdx = (this.lastLoudIdx + 1 + Math.floor(Math.random() * 2)) % loudList.length;
      pick = loudList[this.lastLoudIdx];
    } else {
      pick = voice.soft[Math.floor(Math.random() * voice.soft.length)];
    }

    const played = this.playOneShot(pick, {
      rate,
      vary: 0.1,
      gap: loud > 0.5 ? 0.7 : 0.35,
      group: 'meow',
      gain: 1,
    });

    if (!played || !voice.again || loud <= 0.5) return;

    const followUp = loudList[(this.lastLoudIdx + 1) % loudList.length];
    this.scheduleTimer(() => {
      if (this.enabled && this.activeVoiceKey === voiceKey) {
        this.playOneShot(followUp, { rate, gain: 0.8 });
      }
    }, voice.again * 1000);
  }

  /**
   * Animal-aware vocalization (meow / bark / arf / ruff / wuf / squeak / thump / yip / huff / clack),
   * including exact upstream `wait` delay (rabbit/crab) and `again` follow-up call timing.
   */
  meow(loud: number, coatKey = 'black'): void {
    const voiceKey = this.resolveVoiceKey(coatKey);
    this.activeVoiceKey = voiceKey;
    const voice = SOUND_VOICES[voiceKey] ?? SOUND_VOICES.cat;
    if (voice.wait) {
      this.scheduleTimer(() => {
        if (this.enabled && this.activeVoiceKey === voiceKey) {
          this.triggerVoiceNow(loud, coatKey, voiceKey);
        }
      }, voice.wait * 1000);
    } else {
      this.triggerVoiceNow(loud, coatKey, voiceKey);
    }
  }

  /** State transition one-shots: grab `rub`, release `drop`, dizzy `fall`, sleep timer reset. */
  onStateChange(state: string, prev: string, animalKey?: string): void {
    if (state === 'stretch' && prev !== 'stretch') {
      this.playOneShot('rub', {}, animalKey);
    } else if (prev === 'stretch' && state !== 'stretch' && state !== 'spinFall') {
      this.playOneShot('drop', {}, animalKey);
    }

    if (state === 'spinFall' && prev !== 'spinFall') {
      if (this.fallSource) {
        try {
          this.fallSource.stop();
        } catch {
          // Ignore
        }
      }
      this.fallSource = this.playOneShot('fall', { vary: 0 }, animalKey);
    } else if (prev === 'spinFall' && state !== 'spinFall') {
      this.fallSource = null;
    }

    if (state === 'sleep' && prev !== 'sleep') {
      this.sleepEnteredAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
  }

  /** Per-frame continuous loop controller for `purr360`, `roll`, and 14s `sleep` across all animals. */
  frame(state: string, coatKey = 'black'): void {
    const voiceKey = this.resolveVoiceKey(coatKey);
    this.activeVoiceKey = voiceKey;
    const voice = SOUND_VOICES[voiceKey] ?? SOUND_VOICES.cat;

    if (!this.enabled || !state) {
      for (const name of [...this.loops.keys()]) {
        const out = name === 'roll' ? 0.12 : name === voice.sleep ? 0.4 : 0.2;
        this.setLoop(name, false, { out });
      }
      return;
    }

    // Ensure loops from previously active animals are stopped cleanly
    for (const activeName of [...this.loops.keys()]) {
      if (activeName !== 'roll' && activeName !== voice.happy && activeName !== voice.sleep) {
        this.setLoop(activeName, false, { out: 0.15 });
      }
    }

    const rate = this.coatRate(coatKey);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.setLoop(voice.happy, state === 'purr360', { rate, fade: 0.35, out: 0.6 }, coatKey);
    this.setLoop('roll', state === 'roll', { rate: 1, fade: 0.08, out: 0.12 }, coatKey);
    this.setLoop(
      voice.sleep,
      state === 'sleep' && nowMs - this.sleepEnteredAt < 14000,
      { rate, fade: 1.2, out: 1.6 },
      coatKey
    );
  }
}
