const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class PetAudio {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private volume = 0.72;
  private lastSoundAt = 0;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || this.volume <= 0.005) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private canPlay(minGapMs = 60): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastSoundAt < minGapMs) return false;
    this.lastSoundAt = now;
    return true;
  }

  playMeow(loud = 1, pitch = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.canPlay(150)) return;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    const intensity = clamp(0.28 + 0.72 * loud, 0.15, 1);
    const masterVol = this.volume * 0.25 * intensity;
    const p = pitch * (0.94 + 0.14 * loud);
    const dur = 0.34 + 0.28 * loud;

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();

    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(510 * p, t);
    osc.frequency.exponentialRampToValueAtTime((720 + 140 * loud) * p, t + dur * 0.26);
    osc.frequency.exponentialRampToValueAtTime(640 * p, t + dur * 0.62);
    osc.frequency.exponentialRampToValueAtTime(420 * p, t + dur);

    osc2.frequency.setValueAtTime(1020 * p, t);
    osc2.frequency.exponentialRampToValueAtTime((1440 + 280 * loud) * p, t + dur * 0.26);
    osc2.frequency.exponentialRampToValueAtTime(840 * p, t + dur);

    filter.type = 'bandpass';
    filter.Q.value = 3.0;
    filter.frequency.setValueAtTime(1020 * p, t);
    filter.frequency.exponentialRampToValueAtTime((1750 + 420 * loud) * p, t + dur * 0.3);
    filter.frequency.exponentialRampToValueAtTime(900 * p, t + dur);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(masterVol, t + 0.05);
    gain.gain.exponentialRampToValueAtTime(masterVol * 0.72, t + dur * 0.62);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.04);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.06);
    osc2.stop(t + dur + 0.06);
  }

  playPawTap(both = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.canPlay(50)) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(both ? 260 : 210, t);
    osc.frequency.exponentialRampToValueAtTime(75, t + 0.08);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(this.volume * 0.18, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  playPurr(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.canPlay(420)) return;
    const t = ctx.currentTime;
    const carrier = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const outGain = ctx.createGain();

    carrier.type = 'triangle';
    carrier.frequency.setValueAtTime(92, t);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(26, t);
    lfoGain.gain.setValueAtTime(this.volume * 0.07, t);

    outGain.gain.setValueAtTime(0.001, t);
    outGain.gain.linearRampToValueAtTime(this.volume * 0.12, t + 0.08);
    outGain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);

    lfo.connect(lfoGain);
    lfoGain.connect(outGain.gain);
    carrier.connect(outGain);
    outGain.connect(ctx.destination);

    carrier.start(t);
    lfo.start(t);
    carrier.stop(t + 0.68);
    lfo.stop(t + 0.68);
  }

  playRoll(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.canPlay(130)) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(480, t + 0.1);
    osc.frequency.exponentialRampToValueAtTime(260, t + 0.22);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(this.volume * 0.11, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  playDizzy(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.canPlay(500)) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.16);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.3);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.55);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(this.volume * 0.15, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.6);
  }
}
