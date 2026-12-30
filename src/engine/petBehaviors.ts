import {
  CatClips,
  CatPose,
  CatRig,
  getAnimalFamily,
  getAnimalNameForCoat,
  getPetToyBallVariant,
  type BuiltInAnimalFamily,
  type CatPoseData,
} from './catRuntime';
import { YarnBall } from './yarn';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const SE = Math.sin(CatRig.ELEVATION);
const CE = Math.cos(CatRig.ELEVATION);

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth01 = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
/** C2-continuous quintic smoothstep for ultra-natural animation blending. */
const quintic01 = (v: number): number => {
  const t = clamp01(v);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const win = (t: number, a: number, b: number, edge: number): number =>
  smooth01((t - a) / Math.max(1e-4, edge)) * (1 - smooth01((t - (b - edge)) / Math.max(1e-4, edge)));

export function clonePose(pose: CatPoseData): CatPoseData {
  return {
    root: { ...pose.root },
    pelvis: { ...pose.pelvis },
    chest: { ...pose.chest },
    head: { ...pose.head },
    earL: { ...pose.earL },
    earR: { ...pose.earR },
    legFL: { ...pose.legFL },
    legFR: { ...pose.legFR },
    legBL: { ...pose.legBL },
    legBR: { ...pose.legBR },
    tail: { ...pose.tail },
    eyes: { ...pose.eyes },
    mouth: { ...pose.mouth },
    spinner: { ...pose.spinner },
    shadow: { ...pose.shadow },
    fx: { ...pose.fx },
  };
}

/**
 * Shortest-arc smooth blend between two CatPoseData snapshots with optional organic
 * tail follow-through lag so transitions between any pair of actions feel fluid & natural.
 */
export function blendPosesSmooth(
  from: CatPoseData,
  to: CatPoseData,
  bodyAlpha: number,
  tailAlpha = bodyAlpha
): CatPoseData {
  const b = clamp01(bodyAlpha);
  const ta = clamp01(tailAlpha);
  const blended = CatPose.lerp(from, to, b);
  if (Math.abs(ta - b) > 0.001) {
    const tailOnly = CatPose.lerp(from, to, ta);
    blended.tail = tailOnly.tail;
    blended.earL = tailOnly.earL;
    blended.earR = tailOnly.earR;
  }
  // Keep fx & eye channels cleanly clamped and prevent negative ground penetration when upright
  blended.eyes.open = clamp(blended.eyes.open, 0, 1.25);
  blended.eyes.happy = clamp01(blended.eyes.happy);
  blended.eyes.dizzy = clamp01(blended.eyes.dizzy);
  blended.mouth.open = clamp(blended.mouth.open, 0, 1.15);
  blended.fx.zzz = clamp01(blended.fx.zzz);
  blended.fx.hearts = clamp01(blended.fx.hearts);
  blended.fx.stars = clamp01(blended.fx.stars);
  blended.fx.purr = clamp01(blended.fx.purr);
  blended.fx.meow = clamp01(blended.fx.meow);
  if (Math.abs(blended.root.roll) < 0.12 && Math.abs(blended.root.pitch) < 0.12) {
    blended.legFL.y = Math.max(0, blended.legFL.y);
    blended.legFR.y = Math.max(0, blended.legFR.y);
    blended.legBL.y = Math.max(0, blended.legBL.y);
    blended.legBR.y = Math.max(0, blended.legBR.y);
  }
  return blended;
}

function isCrabAnimal(speciesOrCoat: string | undefined): boolean {
  return getAnimalNameForCoat(speciesOrCoat) === 'crab';
}

function isSpiderAnimal(speciesOrCoat: string | undefined): boolean {
  return getAnimalFamily(speciesOrCoat) === 'spider';
}

function isCanineLike(speciesOrCoat: string | undefined): boolean {
  const fam = getAnimalFamily(speciesOrCoat);
  const name = getAnimalNameForCoat(speciesOrCoat);
  return fam === 'dog' || name === 'fox';
}

// ============================================================================
// 1. UNIFIED POSE TRANSITION SMOOTHER (Natural Action-to-Action Transitions)
// ============================================================================

/**
 * Ensures buttery-smooth C2 quintic transitions whenever the pet switches between
 * ANY animation layer or action (controller states, sleep variants, wake-up,
 * petting variants, idle self-play, wool-ball play, grooming, speechless, entrance).
 */
export class PoseTransitionSmoother {
  private lastPose: CatPoseData | null = null;
  private lastKey = '';
  private blendFrom: CatPoseData | null = null;
  private blendElapsed = 0;
  private blendDur = 0.28;

  reset(): void {
    this.lastPose = null;
    this.lastKey = '';
    this.blendFrom = null;
    this.blendElapsed = 0;
  }

  /**
   * Computes a recommended blend duration based on the transition pair so
   * urgent interactions (clicks, running) feel snappy while posture changes
   * (rolling over, waking, settling to sleep, finishing play) feel lush and natural.
   */
  static pickDuration(fromKey: string, toKey: string): number {
    if (!fromKey || fromKey === toKey) return 0;
    const isUrgent =
      toKey.includes('paw') ||
      toKey.includes('spinFall') ||
      toKey.includes('stretch') ||
      toKey.includes('roll');
    if (isUrgent) return 0.16;
    const involvesSupineOrPlay =
      fromKey.includes('belly') ||
      toKey.includes('belly') ||
      fromKey.includes('idlePlay') ||
      toKey.includes('idlePlay') ||
      fromKey.includes('entrance') ||
      toKey.includes('entrance') ||
      fromKey.includes('groom') ||
      toKey.includes('groom');
    if (involvesSupineOrPlay) return 0.36;
    const involvesSleep =
      fromKey.includes('sleep') ||
      toKey.includes('sleep') ||
      fromKey.includes('lieDown') ||
      toKey.includes('lieDown') ||
      fromKey.includes('wake') ||
      toKey.includes('wake');
    if (involvesSleep) return 0.30;
    return 0.22;
  }

  /**
   * Advances the smoother by `dt` seconds. When `sourceKey` changes, captures the
   * exact previous rendered pose and crossfades smoothly into `targetPose`.
   */
  apply(
    targetPose: CatPoseData,
    sourceKey: string,
    dt: number,
    reducedMotion = false,
    explicitDuration?: number
  ): CatPoseData {
    if (reducedMotion || !this.lastPose) {
      const copy = clonePose(targetPose);
      this.lastPose = copy;
      this.lastKey = sourceKey;
      this.blendFrom = null;
      this.blendElapsed = 0;
      return copy;
    }

    if (sourceKey !== this.lastKey) {
      const dur = explicitDuration ?? PoseTransitionSmoother.pickDuration(this.lastKey, sourceKey);
      if (dur > 0.01) {
        this.blendFrom = clonePose(this.lastPose);
        this.blendElapsed = 0;
        this.blendDur = dur;
      } else {
        this.blendFrom = null;
      }
      this.lastKey = sourceKey;
    }

    if (!this.blendFrom) {
      const copy = clonePose(targetPose);
      this.lastPose = copy;
      return copy;
    }

    this.blendElapsed += Math.max(0.001, Math.min(0.05, dt));
    const bodyT = quintic01(this.blendElapsed / this.blendDur);
    // Slight organic tail/ear follow-through lag (1.28x slower than torso)
    const tailT = quintic01(this.blendElapsed / (this.blendDur * 1.28));
    const out = blendPosesSmooth(this.blendFrom, targetPose, bodyT, tailT);
    if (this.blendElapsed >= this.blendDur * 1.28) {
      this.blendFrom = null;
    }
    this.lastPose = clonePose(out);
    return out;
  }
}

// ============================================================================
// 2. SLEEP VARIANTS + LIGHT SLEEP -> DEEP SLEEP ("ZZZ") CONTROLLER
// ============================================================================

export type SleepVariantId = 'classic' | 'curledBall' | 'bellyUp' | 'sprawl';

export const DEEP_SLEEP_THRESHOLD_SEC = 6.5;
export const DEEP_SLEEP_RAMP_SEC = 1.1;

export interface SleepUpdateResult {
  pose: CatPoseData;
  variant: SleepVariantId;
  /** Seconds spent continuously in the `sleep` state. */
  sleepElapsedSec: number;
  /** 0 during light sleep; ramps 0 -> 1 once deeply asleep (`sleepElapsedSec >= DEEP_SLEEP_THRESHOLD_SEC`). */
  deepSleepAmount: number;
  isDeepSleeping: boolean;
}

/**
 * Evaluates a sleep pose variant around a base pose's `root.yaw`, keeping
 * all species anatomically valid and grounded.
 */
export function evalSleepVariantPose(
  baseSleepPose: CatPoseData,
  variant: SleepVariantId,
  sleepTimeSec: number,
  deepAmount: number,
  species: string | undefined,
  sideSign = 1
): CatPoseData {
  const pose = clonePose(baseSleepPose);
  const yaw = pose.root.yaw;
  const crab = isCrabAnimal(species);
  const spider = isSpiderAnimal(species);
  const family = getAnimalFamily(species);

  // Deeper, slightly slower breathing once in deep sleep
  const breathFreq = mix(0.28, 0.21, deepAmount);
  const breath = 0.5 - 0.5 * Math.cos(sleepTimeSec * TAU * breathFreq);
  const breathLag = 0.5 - 0.5 * Math.cos((sleepTimeSec - 0.22) * TAU * breathFreq);
  const breathScale = mix(0.85, 1.35, deepAmount);

  // Occasional cute dream twitch in deep sleep (every ~5.8s)
  const dreamCycle = (sleepTimeSec + 1.3) % 5.8;
  const dreamTwitch =
    deepAmount > 0.25 && dreamCycle < 0.48
      ? Math.sin((dreamCycle / 0.48) * Math.PI) ** 2 * deepAmount
      : 0;

  // Light-sleep subtle alert ear flick before entering deep sleep
  const lightCycle = (sleepTimeSec + 0.7) % 3.6;
  const lightFlick =
    deepAmount < 0.5 && lightCycle < 0.34
      ? Math.sin((lightCycle / 0.34) * Math.PI) ** 2 * (1 - deepAmount)
      : 0;

  if (variant === 'classic') {
    pose.chest.y += 0.55 * breath * breathScale;
    pose.pelvis.y += 0.35 * breath * breathScale;
    pose.root.squash = 1 + (0.025 + 0.022 * deepAmount) * breath;
    pose.earL.splay += 0.16 * lightFlick + 0.22 * dreamTwitch;
    pose.tail.curlSide += 0.14 * sideSign * dreamTwitch;
    pose.eyes.open = 0;
    pose.fx.zzz = deepAmount;
    pose.fx.phase = (sleepTimeSec * 0.28) % 1;
    return pose;
  }

  if (crab) {
    // Crab-safe sleep variants: cozy tucked shell nap or gentle tilted snooze
    if (variant === 'curledBall') {
      pose.pelvis.roll = 0.62;
      pose.tail.ground = 0.15;
      pose.tail.lift = -0.9;
      pose.tail.wave = -0.7;
      pose.pelvis.y -= 2;
      pose.chest.y -= 2;
    } else if (variant === 'bellyUp') {
      pose.root.roll = sideSign * 22 * DEG;
      pose.tail.lift = -0.5 + 0.12 * dreamTwitch;
      pose.earL.splay = 0.12;
      pose.earR.splay = 0.12;
    } else {
      pose.tail.lift = -1.0;
      pose.tail.ground = 0.45;
    }
    pose.chest.y += 1.4 * breath * breathScale;
    pose.pelvis.y += 1.4 * breath * breathScale;
    pose.eyes.open = 0;
    pose.fx.zzz = deepAmount;
    pose.fx.phase = (sleepTimeSec * 0.28) % 1;
    return pose;
  }

  if (spider) {
    // Spider-safe sleep variants: tight curled legs, cozy tilt, or relaxed splayed rest
    if (variant === 'curledBall') {
      pose.tail.wave = 0.94;
      pose.chest.y -= 2.5;
      pose.pelvis.y -= 2.5;
      pose.head.pitch = 10 * DEG;
    } else if (variant === 'bellyUp') {
      pose.root.pivotY = 20;
      pose.root.roll = sideSign * 166 * DEG;
      pose.root.y = 1.5;
      pose.tail.wave = 0.58 + 0.08 * breath;
      pose.legBL.y = -2 + 1.5 * dreamTwitch;
      pose.legBR.y = -2 - 1.5 * dreamTwitch;
    } else {
      pose.tail.wave = 0.18;
      pose.chest.y -= 4;
      pose.pelvis.y -= 4;
    }
    pose.root.squash = 1 + 0.032 * breath * breathScale;
    pose.eyes.open = 0;
    pose.fx.zzz = deepAmount;
    pose.fx.phase = (sleepTimeSec * 0.28) % 1;
    return pose;
  }

  if (variant === 'curledBall') {
    // Cozy tight C-curl / donut nap: head curved deeply back near the hind paws!
    const s = sideSign;
    const isDog = family === 'dog';
    const isSmall = family === 'hamster' || family === 'rabbit';
    pose.root.x = 0;
    pose.root.y = 0;
    pose.root.z = 0;
    pose.root.yaw = yaw;
    pose.root.pitch = 0;
    pose.root.roll = 0;
    pose.root.pivotY = 0;
    pose.root.squash = 1 + (0.03 + 0.02 * deepAmount) * breath;

    pose.pelvis = {
      x: s * (isSmall ? 6.5 : 11.5),
      y: (isSmall ? 18 : 11.2) + 0.95 * breath * breathScale,
      z: isSmall ? -7.5 : -10.5,
      roll: s * 14 * DEG,
    };
    pose.chest = {
      x: -s * (isSmall ? 4.5 : 7.5),
      y: (isSmall ? 17 : 11.6) + 1.25 * breath * breathScale,
      z: isSmall ? 3.5 : 6.0,
      roll: s * 9 * DEG,
    };
    pose.head = {
      x: s * (isDog ? 10.5 : isSmall ? 6.5 : 9.2),
      y: (isDog ? 18.2 : isSmall ? 14.5 : 13.8) + 0.65 * breathLag * breathScale - 0.8 * deepAmount,
      z: isDog ? 6.5 : isSmall ? 7.5 : 8.0,
      yaw: s * (isDog ? 124 : 112) * DEG,
      pitch: (isDog ? 14 : 12) * DEG,
      roll: s * 18 * DEG,
    };
    // Front paws tucked snugly under chin/cheek
    pose.legFL = { x: s * 4.0, y: 0, z: 14.5, curl: 0.95 };
    pose.legFR = { x: -s * 6.5, y: 0, z: 12.5, curl: 0.95 };
    // Hind paw brought close to head/nose so the pet curls right around its back feet!
    pose.legBL = {
      x: s * (isDog ? 16.5 : 15.0),
      y: 0.5 * dreamTwitch,
      z: isDog ? 4.5 : 3.5,
      curl: 0.88,
    };
    pose.legBR = { x: s * 4.0, y: 0, z: -9.5, curl: 0.8 };
    // Tail wraps warmly over nose & hind paws
    pose.tail = {
      lift: -10 * DEG,
      side: s * 92 * DEG,
      curlUp: 2 * DEG,
      curlSide: s * (168 + 8 * breath + 12 * dreamTwitch) * DEG,
      wave: 0,
      phase: 0,
      ground: 1,
    };
    pose.earL = { pitch: 12 * DEG, splay: 10 * DEG + 18 * DEG * lightFlick + 14 * DEG * dreamTwitch };
    pose.earR = { pitch: 10 * DEG, splay: 8 * DEG };
    pose.eyes = { open: 0, lookX: 0, lookY: 0, happy: 0.16 * deepAmount, dizzy: 0, phase: 0 };
    pose.mouth.open = 0;
    pose.shadow = { scale: 1.03, alpha: 1 };
    pose.fx.zzz = deepAmount;
    pose.fx.phase = (sleepTimeSec * 0.28) % 1;
    return pose;
  }

  if (variant === 'bellyUp') {
    // Adorable supine belly-up sleep: rolled on back, 4 soft curled paws floating in air!
    const s = sideSign;
    const sway = Math.sin(sleepTimeSec * 0.65) * 3.5 * DEG;
    const pawTwitch = Math.sin(sleepTimeSec * 14) * dreamTwitch;
    pose.root.x = 0;
    pose.root.y = 1.5;
    pose.root.z = 0;
    pose.root.yaw = yaw;
    pose.root.pitch = 0;
    pose.root.roll = s * (160 * DEG) + sway;
    pose.root.pivotY = 17.5;
    pose.root.squash = 1 + (0.032 + 0.025 * deepAmount) * breath;

    pose.pelvis = {
      x: s * 1.5,
      y: 17.5 + 0.9 * breath * breathScale,
      z: -14.5,
      roll: 0,
    };
    pose.chest = {
      x: -s * 1.0,
      y: 18.0 + 1.35 * breath * breathScale,
      z: 11.5,
      roll: 0,
    };
    pose.head = {
      x: s * 2.5,
      y: 25.5 + 0.55 * breathLag,
      z: 21.5,
      yaw: -s * 24 * DEG,
      pitch: 24 * DEG,
      roll: -s * 14 * DEG,
    };
    // Four relaxed, softly curled paws dangling up in the air above the exposed belly
    pose.legFL = {
      x: 13.5,
      y: 3.5 + 2.4 * pawTwitch,
      z: 14.5 + 1.8 * breath,
      curl: 0.92,
    };
    pose.legFR = {
      x: -13.5,
      y: 2.5 - 1.6 * pawTwitch,
      z: 17.0 - 1.2 * breath,
      curl: 0.88,
    };
    pose.legBL = {
      x: 15.0,
      y: 2.5 + 2.8 * pawTwitch,
      z: -14.0 - 1.4 * breath,
      curl: 0.82,
    };
    pose.legBR = {
      x: -15.0,
      y: 3.0 - 2.0 * pawTwitch,
      z: -16.5 + 1.2 * breath,
      curl: 0.85,
    };
    pose.tail = {
      lift: -14 * DEG,
      side: s * 38 * DEG,
      curlUp: -18 * DEG,
      curlSide: s * (48 + 14 * dreamTwitch) * DEG,
      wave: 0,
      phase: 0,
      ground: 1,
    };
    pose.earL = { pitch: 18 * DEG, splay: 22 * DEG + 14 * DEG * lightFlick };
    pose.earR = { pitch: 18 * DEG, splay: 22 * DEG };
    pose.eyes = { open: 0, lookX: 0, lookY: 0, happy: 0.25 * deepAmount, dizzy: 0, phase: 0 };
    pose.mouth.open = isCanineLike(species) ? 0.14 * deepAmount : 0;
    pose.shadow = { scale: 1.08, alpha: 1 };
    pose.fx.zzz = deepAmount;
    pose.fx.phase = (sleepTimeSec * 0.28) % 1;
    return pose;
  }

  // 'sprawl': flat sploot tummy-nap with chin resting on outstretched front paws
  const s = sideSign;
  pose.root.x = 0;
  pose.root.y = 0;
  pose.root.z = 0;
  pose.root.yaw = yaw;
  pose.root.pitch = 0;
  pose.root.roll = 0;
  pose.root.pivotY = 0;
  pose.root.squash = 1 + (0.03 + 0.02 * deepAmount) * breath;

  pose.pelvis = {
    x: 0,
    y: 10.6 + 0.9 * breath * breathScale,
    z: -17.0,
    roll: 0,
  };
  pose.chest = {
    x: 0,
    y: 11.2 + 1.3 * breath * breathScale,
    z: 9.5,
    roll: 0,
  };
  pose.head = {
    x: s * 2.2,
    y: (family === 'dog' ? 19.2 : 14.0) + 0.6 * breathLag - 0.6 * deepAmount,
    z: 24.5,
    yaw: s * 14 * DEG,
    pitch: 14 * DEG,
    roll: s * 10 * DEG,
  };
  pose.legFL = { x: 11.5, y: 0, z: 42.0, curl: 0.12 };
  pose.legFR = { x: -11.5, y: 0, z: 40.0, curl: 0.12 };
  pose.legBL = { x: 13.5, y: 0.5 * dreamTwitch, z: -32.0, curl: 0.1 };
  pose.legBR = { x: -13.5, y: 0, z: -31.0, curl: 0.1 };
  pose.tail = {
    lift: -14 * DEG,
    side: s * 26 * DEG,
    curlUp: -6 * DEG,
    curlSide: s * (38 + 16 * dreamTwitch) * DEG,
    wave: 0,
    phase: 0,
    ground: 1,
  };
  pose.earL = { pitch: 12 * DEG, splay: 16 * DEG + 18 * DEG * lightFlick };
  pose.earR = { pitch: 12 * DEG, splay: 16 * DEG };
  pose.eyes = { open: 0, lookX: 0, lookY: 0, happy: 0.1 * deepAmount, dizzy: 0, phase: 0 };
  pose.mouth.open = 0;
  pose.shadow = { scale: 1.1, alpha: 1 };
  pose.fx.zzz = deepAmount;
  pose.fx.phase = (sleepTimeSec * 0.28) % 1;
  return pose;
}

/**
 * Manages sleep pose variant selection, light-sleep -> deep-sleep ("ZZZ") gating,
 * and smooth transitions during `lieDown` -> `sleep` -> `wake`.
 */
export class SleepVariantController {
  private variant: SleepVariantId = 'classic';
  private lastVariant: SleepVariantId | null = null;
  private sideSign = 1;
  private prevState = 'idle';
  private lieElapsed = 0;
  private sleepElapsed = 0;
  private wakeElapsed = 0;
  private lastZzzBeforeWake = 0;
  private wakeFromPose: CatPoseData | null = null;

  constructor(private rng: () => number = Math.random) {}

  reset(): void {
    this.variant = 'classic';
    this.prevState = 'idle';
    this.lieElapsed = 0;
    this.sleepElapsed = 0;
    this.wakeElapsed = 0;
    this.lastZzzBeforeWake = 0;
    this.wakeFromPose = null;
  }

  get currentVariant(): SleepVariantId {
    return this.variant;
  }

  get sleepElapsedSec(): number {
    return this.sleepElapsed;
  }

  get isDeepSleeping(): boolean {
    return this.sleepElapsed >= DEEP_SLEEP_THRESHOLD_SEC;
  }

  get deepSleepAmount(): number {
    if (this.sleepElapsed < DEEP_SLEEP_THRESHOLD_SEC) return 0;
    return smooth01((this.sleepElapsed - DEEP_SLEEP_THRESHOLD_SEC) / DEEP_SLEEP_RAMP_SEC);
  }

  pickNextVariant(species?: string): SleepVariantId {
    const family = getAnimalFamily(species);
    // Weighted pool favoring expressive variants (especially curledBall & bellyUp for dogs/cats!)
    const pool: SleepVariantId[] =
      family === 'dog'
        ? ['curledBall', 'curledBall', 'bellyUp', 'bellyUp', 'sprawl', 'classic']
        : family === 'cat'
          ? ['curledBall', 'bellyUp', 'bellyUp', 'sprawl', 'classic']
          : ['curledBall', 'bellyUp', 'sprawl', 'classic'];

    const filtered = this.lastVariant ? pool.filter((v) => v !== this.lastVariant) : pool;
    const list = filtered.length > 0 ? filtered : pool;
    const idx = Math.min(list.length - 1, Math.floor(this.rng() * list.length));
    this.variant = list[idx];
    this.lastVariant = this.variant;
    this.sideSign = this.rng() < 0.5 ? 1 : -1;
    return this.variant;
  }

  update(
    state: string,
    basePose: CatPoseData,
    dt: number,
    species: string | undefined,
    reducedMotion = false
  ): SleepUpdateResult {
    const safeDt = clamp(dt, 0.001, 0.25);

    if (state === 'lieDown') {
      if (this.prevState !== 'lieDown') {
        this.pickNextVariant(species);
        this.lieElapsed = 0;
        this.sleepElapsed = 0;
        this.wakeElapsed = 0;
        this.wakeFromPose = null;
      }
      this.lieElapsed += safeDt;
      this.prevState = state;

      const lieDur = Math.max(0.8, CatClips.clips.lieDown.duration || 2.1);
      const u = clamp01(this.lieElapsed / lieDur);
      // Smoothly blend into the chosen sleep variant during the second half of lying down
      const targetSleep = evalSleepVariantPose(basePose, this.variant, 0, 0, species, this.sideSign);
      const blendW = reducedMotion ? 0 : quintic01((u - 0.42) / 0.55);
      const out = blendW > 0.001 ? blendPosesSmooth(basePose, targetSleep, blendW, blendW * 0.9) : clonePose(basePose);
      // Never show ZZZ while still lying down!
      out.fx.zzz = 0;
      this.wakeFromPose = out;
      return {
        pose: out,
        variant: this.variant,
        sleepElapsedSec: 0,
        deepSleepAmount: 0,
        isDeepSleeping: false,
      };
    }

    if (state === 'sleep') {
      if (this.prevState !== 'sleep') {
        if (this.prevState !== 'lieDown') {
          this.pickNextVariant(species);
        }
        this.sleepElapsed = 0;
        this.wakeElapsed = 0;
      }
      this.sleepElapsed += safeDt;
      this.prevState = state;

      const deep = this.deepSleepAmount;
      const out = reducedMotion
        ? clonePose(basePose)
        : evalSleepVariantPose(basePose, this.variant, this.sleepElapsed, deep, species, this.sideSign);
      out.fx.zzz = deep;
      this.lastZzzBeforeWake = deep;
      this.wakeFromPose = out;
      return {
        pose: out,
        variant: this.variant,
        sleepElapsedSec: this.sleepElapsed,
        deepSleepAmount: deep,
        isDeepSleeping: deep >= 0.01,
      };
    }

    if (state === 'wake') {
      if (this.prevState !== 'wake') {
        this.wakeElapsed = 0;
      }
      this.wakeElapsed += safeDt;
      this.prevState = state;

      const out = clonePose(basePose);
      // Unwind smoothly from our sleep variant (especially bellyUp roll!) into the upright wake pose
      if (!reducedMotion && this.wakeFromPose && this.variant !== 'classic' && this.wakeElapsed < 0.42) {
        const unwind = quintic01(this.wakeElapsed / 0.42);
        const mixed = blendPosesSmooth(this.wakeFromPose, out, unwind, unwind);
        mixed.fx.zzz = this.lastZzzBeforeWake * (1 - smooth01(this.wakeElapsed / 0.25));
        return {
          pose: mixed,
          variant: this.variant,
          sleepElapsedSec: 0,
          deepSleepAmount: 0,
          isDeepSleeping: false,
        };
      }
      // Fade ZZZ strictly from whatever level it had before waking (stays 0 if woken from light sleep!)
      out.fx.zzz = this.lastZzzBeforeWake * (1 - smooth01(this.wakeElapsed / 0.25));
      return {
        pose: out,
        variant: this.variant,
        sleepElapsedSec: 0,
        deepSleepAmount: 0,
        isDeepSleeping: false,
      };
    }

    this.prevState = state;
    this.sleepElapsed = 0;
    this.lieElapsed = 0;
    this.wakeElapsed = 0;
    this.lastZzzBeforeWake = 0;
    this.wakeFromPose = null;
    return {
      pose: basePose,
      variant: this.variant,
      sleepElapsedSec: 0,
      deepSleepAmount: 0,
      isDeepSleeping: false,
    };
  }
}

// ============================================================================
// 3. PETTING ("抚摸") ANIMATION VARIANTS CONTROLLER
// ============================================================================

export type PettingVariantId = 'tongueWiggle' | 'bellyRub' | 'nuzzleKnead' | 'classicSpin';

export interface PettingUpdateResult {
  active: boolean;
  variant: PettingVariantId;
  pose: CatPoseData;
  /** Non-zero (0..1) when pet is happily sticking out its tongue (used to paint cute cat blep). */
  tongueOut: number;
}

export function evalPettingVariantPose(
  basePose: CatPoseData,
  variant: PettingVariantId,
  progress01: number,
  species: string | undefined,
  sideSign = 1
): { pose: CatPoseData; tongueOut: number } {
  const u = clamp01(progress01);
  if (variant === 'classicSpin') {
    return { pose: clonePose(basePose), tongueOut: 0 };
  }

  const crab = isCrabAnimal(species);
  const spider = isSpiderAnimal(species);
  const canine = isCanineLike(species);
  const env = win(u, 0.02, 0.98, 0.14);
  const yaw = basePose.root.yaw;

  // Start from an upright neutral pose at the same heading so we don't inherit purr360's 360° root.yaw spin
  const neutral = CatClips.clips.idle.pose(0);
  neutral.root.yaw = yaw;
  const pose = clonePose(neutral);

  if (crab) {
    // Crab enjoys pets with happy claw waving & bouncy joyful wiggle!
    const sway = Math.sin(u * TAU * 5) * env;
    pose.chest.x += 5.5 * sway;
    pose.pelvis.x += 4.0 * sway;
    pose.chest.y += 4.0 * Math.abs(sway);
    pose.pelvis.y += 3.5 * Math.abs(sway);
    pose.tail.lift = 0.72 * env;
    pose.tail.side = 0.45 * sway;
    pose.earL.splay = 0.6 + 0.35 * Math.sin(u * TAU * 6);
    pose.earR.splay = 0.6 - 0.35 * Math.sin(u * TAU * 6);
    pose.eyes.happy = env;
    pose.fx.hearts = win(u, 0.1, 0.95, 0.12);
    pose.fx.purr = env * 0.8;
    pose.fx.phase = (u * 2.2) % 1;
    return { pose, tongueOut: 0 };
  }

  if (variant === 'tongueWiggle') {
    // 吐舌头摇身体享受抚摸: blissful tongue-out panting + whole-body happy wiggle + paw kneading!
    const wFreq = 6;
    const wiggle = Math.sin(u * TAU * wFreq) * env;
    const wiggleLag = Math.sin(u * TAU * wFreq - 0.55) * env;
    const bounce = Math.abs(Math.sin(u * TAU * wFreq)) * env;
    const pant = 0.5 + 0.5 * Math.sin(u * TAU * 9);

    pose.root.squash = 1 - 0.03 * bounce + 0.025 * env;
    pose.pelvis.x += 4.4 * wiggle;
    pose.pelvis.y += 1.8 * bounce;
    pose.pelvis.roll -= 10 * DEG * wiggle;

    pose.chest.x -= 3.2 * wiggleLag;
    pose.chest.y += 2.2 * bounce - 1.2 * env;
    pose.chest.roll += 9 * DEG * wiggleLag;

    pose.head.x += 2.4 * wiggle;
    pose.head.y += 2.6 * env + 1.4 * bounce;
    pose.head.pitch -= 12 * DEG * env; // tilts chin happily up into hand!
    pose.head.roll += 16 * DEG * wiggleLag;
    pose.head.yaw += 12 * DEG * wiggle;

    // Ears relaxed softly back in bliss
    pose.earL.pitch = 16 * DEG * env;
    pose.earR.pitch = 16 * DEG * env;
    pose.earL.splay = (22 + 8 * pant) * DEG * env;
    pose.earR.splay = (22 + 8 * pant) * DEG * env;

    // Happy front paw tippy-tap / gentle tread
    const stepL = Math.max(0, Math.sin(u * TAU * 5)) * env;
    const stepR = Math.max(0, -Math.sin(u * TAU * 5)) * env;
    pose.legFL.y += 6.5 * stepL;
    pose.legFL.curl = 0.45 * stepL;
    pose.legFR.y += 6.5 * stepR;
    pose.legFR.curl = 0.45 * stepR;

    // Enthusiastic happy wagging tail!
    pose.tail.lift = mix(pose.tail.lift, 68 * DEG, env);
    pose.tail.curlUp = mix(pose.tail.curlUp, 36 * DEG, env);
    pose.tail.side = 46 * DEG * Math.sin(u * TAU * 8) * env;
    pose.tail.curlSide = 56 * DEG * Math.sin(u * TAU * 8 - 0.5) * env;
    pose.tail.wave = 0.12 * env;
    pose.tail.phase = -TAU * 8 * u;

    pose.eyes.happy = env;
    // Dogs/foxes/Maliketh show native 3D drooping tongue at mouth.open ~0.72..0.92;
    // Cats keep mouth.open <= 0.30 (no screaming fangs!) + cute pink blep overlay!
    pose.mouth.open = (canine ? 0.68 + 0.22 * pant : 0.22 + 0.08 * pant) * env;
    pose.fx.meow = 0;
    pose.fx.purr = env;
    pose.fx.hearts = win(u, 0.1, 0.96, 0.12);
    pose.fx.phase = (u * 2.4) % 1;
    return { pose, tongueOut: env * (0.75 + 0.25 * pant) };
  }

  if (variant === 'bellyRub') {
    // 躺着露出肚皮享受抚摸: smoothly flops belly-up, wiggles happily on its back kicking paws!
    const s = sideSign;
    const flipIn = quintic01(u / 0.2);
    const flipOut = 1 - quintic01((u - 0.8) / 0.2);
    const onBack = flipIn * flipOut;
    const activeRub = win(u, 0.14, 0.86, 0.1);
    const squirm = Math.sin(u * TAU * 5) * activeRub;
    const kickL = Math.sin(u * TAU * 9) * activeRub;
    const kickR = Math.sin(u * TAU * 9 + Math.PI * 0.85) * activeRub;

    pose.root.pivotY = 17.5;
    pose.root.y = 1.8 * onBack + 2.2 * Math.sin(Math.PI * clamp01(u / 0.2)) * (u < 0.2 ? 1 : 0);
    pose.root.roll = s * (162 * DEG) * onBack + 12 * DEG * squirm;
    pose.root.squash = 1 + 0.04 * Math.sin(u * TAU * 5) * onBack;

    pose.pelvis = {
      x: mix(pose.pelvis.x, s * 2.0 + 3.2 * squirm, onBack),
      y: mix(pose.pelvis.y, 17.5, onBack),
      z: mix(pose.pelvis.z, -14.0, onBack),
      roll: -10 * DEG * squirm,
    };
    pose.chest = {
      x: mix(pose.chest.x, -s * 1.0 - 2.6 * squirm, onBack),
      y: mix(pose.chest.y, 18.2, onBack),
      z: mix(pose.chest.z, 11.5, onBack),
      roll: 12 * DEG * squirm,
    };
    pose.head = {
      x: mix(pose.head.x, s * 2.5 + 2.8 * squirm, onBack),
      y: mix(pose.head.y, 26.5, onBack),
      z: mix(pose.head.z, 21.0, onBack),
      yaw: -s * 18 * DEG * onBack + 14 * DEG * squirm,
      pitch: 20 * DEG * onBack,
      roll: -s * 12 * DEG * onBack + 10 * DEG * squirm,
    };

    // Paws happily paddling / kicking in mid-air during belly rub!
    pose.legFL = {
      x: mix(pose.legFL.x, 12.5, onBack),
      y: mix(pose.legFL.y, 5.0 + 4.5 * kickL, onBack),
      z: mix(pose.legFL.z, 14.5 + 4.0 * kickL, onBack),
      curl: mix(pose.legFL.curl, 0.85, onBack),
    };
    pose.legFR = {
      x: mix(pose.legFR.x, -12.5, onBack),
      y: mix(pose.legFR.y, 5.0 + 4.5 * kickR, onBack),
      z: mix(pose.legFR.z, 14.5 + 4.0 * kickR, onBack),
      curl: mix(pose.legFR.curl, 0.85, onBack),
    };
    // Classic dog/cat belly-rub hind-leg kick reflex!
    pose.legBL = {
      x: mix(pose.legBL.x, 15.0, onBack),
      y: mix(pose.legBL.y, 4.0 + 6.0 * kickR, onBack),
      z: mix(pose.legBL.z, -12.5 + 6.5 * kickR, onBack),
      curl: mix(pose.legBL.curl, 0.72, onBack),
    };
    pose.legBR = {
      x: mix(pose.legBR.x, -15.0, onBack),
      y: mix(pose.legBR.y, 4.0 + 6.0 * kickL, onBack),
      z: mix(pose.legBR.z, -12.5 + 6.5 * kickL, onBack),
      curl: mix(pose.legBR.curl, 0.72, onBack),
    };
    if (spider) {
      pose.tail.wave = 0.55 * onBack;
    } else {
      pose.tail = {
        lift: mix(pose.tail.lift, -10 * DEG, onBack),
        side: s * 32 * DEG * onBack + 36 * DEG * Math.sin(u * TAU * 7) * activeRub,
        curlUp: -10 * DEG * onBack,
        curlSide: 44 * DEG * Math.sin(u * TAU * 7 - 0.4) * activeRub,
        wave: 0.1 * activeRub,
        phase: -TAU * 7 * u,
        ground: 1,
      };
    }

    pose.earL = { pitch: 18 * DEG * onBack, splay: 26 * DEG * onBack };
    pose.earR = { pitch: 18 * DEG * onBack, splay: 26 * DEG * onBack };
    pose.eyes.happy = env;
    pose.mouth.open = (canine ? 0.62 + 0.18 * Math.sin(u * TAU * 8) : 0.18) * activeRub;
    pose.fx.meow = 0;
    pose.fx.purr = activeRub;
    pose.fx.hearts = win(u, 0.14, 0.94, 0.12);
    pose.fx.phase = (u * 2.2) % 1;
    return { pose, tongueOut: activeRub * 0.7 };
  }

  // 'nuzzleKnead': blissful back-arch ("elevator butt") + cheek nuzzle + rhythmic kneading paws!
  const nuzzle = Math.sin(u * TAU * 4) * env;
  const kneadL = Math.max(0, Math.sin(u * TAU * 6)) * env;
  const kneadR = Math.max(0, -Math.sin(u * TAU * 6)) * env;

  pose.pelvis.y += 5.5 * env;
  pose.chest.y -= 2.2 * env;
  pose.chest.roll += 7 * DEG * nuzzle;
  pose.head.y += 1.5 * env;
  pose.head.x += 4.2 * nuzzle;
  pose.head.roll += 18 * DEG * nuzzle;
  pose.head.yaw -= 14 * DEG * nuzzle;
  pose.head.pitch -= 10 * DEG * env;

  pose.legFL.y += 7.5 * kneadL;
  pose.legFL.z += 3.5 * kneadL;
  pose.legFL.curl = 0.68 * kneadL;
  pose.legFR.y += 7.5 * kneadR;
  pose.legFR.z += 3.5 * kneadR;
  pose.legFR.curl = 0.68 * kneadR;

  pose.earL.splay = 18 * DEG * env;
  pose.earR.splay = 18 * DEG * env;
  pose.tail.lift = mix(pose.tail.lift, 84 * DEG, env);
  pose.tail.curlUp = mix(pose.tail.curlUp, 24 * DEG, env);
  pose.tail.side = 22 * DEG * Math.sin(u * TAU * 7) * env;
  pose.tail.curlSide = 36 * DEG * Math.sin(u * TAU * 7 - 0.5) * env;
  pose.tail.wave = 0.14 * env;
  pose.tail.phase = -TAU * 9 * u;

  pose.eyes.happy = env;
  pose.fx.purr = env;
  pose.fx.hearts = win(u, 0.1, 0.96, 0.12);
  pose.fx.phase = (u * 2.2) % 1;
  return { pose, tongueOut: 0 };
}

/**
 * Selects and animates petting variants whenever the controller enters `purr360`.
 */
export class PettingVariantController {
  private active = false;
  private variant: PettingVariantId = 'tongueWiggle';
  private lastVariant: PettingVariantId | null = null;
  private sideSign = 1;
  private elapsed = 0;

  constructor(private rng: () => number = Math.random) {}

  reset(): void {
    this.active = false;
    this.elapsed = 0;
  }

  get currentVariant(): PettingVariantId {
    return this.variant;
  }

  pickNextVariant(): PettingVariantId {
    const pool: PettingVariantId[] = [
      'tongueWiggle',
      'tongueWiggle',
      'bellyRub',
      'bellyRub',
      'nuzzleKnead',
      'classicSpin',
    ];
    const filtered = this.lastVariant ? pool.filter((v) => v !== this.lastVariant) : pool;
    const list = filtered.length > 0 ? filtered : pool;
    const idx = Math.min(list.length - 1, Math.floor(this.rng() * list.length));
    this.variant = list[idx];
    this.lastVariant = this.variant;
    this.sideSign = this.rng() < 0.5 ? 1 : -1;
    return this.variant;
  }

  update(
    state: string,
    basePose: CatPoseData,
    dt: number,
    species: string | undefined,
    reducedMotion = false
  ): PettingUpdateResult {
    if (state !== 'purr360') {
      this.active = false;
      this.elapsed = 0;
      return { active: false, variant: this.variant, pose: basePose, tongueOut: 0 };
    }

    if (!this.active) {
      this.active = true;
      this.elapsed = 0;
      this.pickNextVariant();
    }

    const dur = Math.max(1.2, CatClips.clips.purr360.duration || 2.6);
    this.elapsed += clamp(dt, 0.001, 0.05);
    const u = clamp01(this.elapsed / dur);

    if (reducedMotion || this.variant === 'classicSpin') {
      return { active: true, variant: 'classicSpin', pose: basePose, tongueOut: 0 };
    }

    const { pose, tongueOut } = evalPettingVariantPose(basePose, this.variant, u, species, this.sideSign);
    return { active: true, variant: this.variant, pose, tongueOut };
  }
}

// ============================================================================
// 4. PET SWITCH Z-RUN ENTRANCE + AFFECTIONATE GREETING CONTROLLER
// ============================================================================

export const ENTRANCE_RUN_SEC = 1.55;
export const ENTRANCE_GREET_SEC = 1.55;
export const ENTRANCE_TOTAL_SEC = ENTRANCE_RUN_SEC + ENTRANCE_GREET_SEC;

export interface SwitchEntranceFrame {
  active: boolean;
  phase: 'run' | 'greet' | 'done';
  x: number;
  y: number;
  scaleMultiplier: number;
  alpha: number;
  pose: CatPoseData | null;
  tongueOut: number;
  /** True on the single frame when pet arrives & starts affectionate greeting. */
  justArrived: boolean;
}

/**
 * Evaluates the Z-shaped far-to-near path (`u` in `0..1`):
 * Starts far away (high on screen, small perspective scale `0.30x`),
 * runs in a clear 3-leg Z-shape curving closer (`1.0x`), arriving right at `(targetX, targetY)`.
 */
export function sampleZigZagEntrancePath(
  uRaw: number,
  targetX: number,
  targetY: number,
  sideSign: number,
  depthDist: number,
  zigAmp: number
): { x: number; y: number; vx: number; vy: number; scaleMul: number } {
  const evalAt = (u: number) => {
    const t = clamp01(u);
    const p = quintic01(t);
    // True perspective growth: far away = 0.30x, accelerating cleanly as it nears viewer -> 1.0x
    const scaleMul = 1 / (1 + (1 - p) * 2.33);
    const y = targetY - depthDist * (1 - p);

    // 3-leg playful Z-curve:
    // t=0.00 -> -side * 0.92 * zigAmp (far corner)
    // t=0.36 -> +side * 0.88 * zigAmp (first Z-bend)
    // t=0.72 -> -side * 0.56 * zigAmp (second Z-bend)
    // t=1.00 -> 0 (arrives right in front of user!)
    const knots: [number, number][] = [
      [0.0, -0.92],
      [0.36, 0.88],
      [0.72, -0.56],
      [1.0, 0.0],
    ];
    let seg = 0;
    while (seg < knots.length - 2 && t > knots[seg + 1][0]) seg++;
    const [t0, v0] = knots[seg];
    const [t1, v1] = knots[seg + 1];
    const local = smooth01((t - t0) / Math.max(1e-4, t1 - t0));
    const zigNorm = mix(v0, v1, local);
    // Scale horizontal spread mildly with perspective so far bend looks naturally further away
    const x = targetX + sideSign * zigNorm * zigAmp * mix(0.62, 1.05, scaleMul);
    return { x, y, scaleMul };
  };

  const cur = evalAt(uRaw);
  const eps = 0.008;
  const prev = evalAt(Math.max(0, uRaw - eps));
  const next = evalAt(Math.min(1, uRaw + eps));
  const span = Math.max(1e-4, Math.min(1, uRaw + eps) - Math.max(0, uRaw - eps));
  return {
    x: cur.x,
    y: cur.y,
    vx: (next.x - prev.x) / (span * ENTRANCE_RUN_SEC),
    vy: (next.y - prev.y) / (span * ENTRANCE_RUN_SEC),
    scaleMul: cur.scaleMul,
  };
}

/**
 * Builds the affectionate greeting pose looking warmly at the user (`g` in `0..1`):
 * Dogs & Maliketh sit excitedly wagging tail with mouth wide open & pink tongue panting;
 * Cats sit tall blinking affectionately & kneading; rabbits/hamsters/foxes/spiders/crabs each greet warmly!
 */
export function evalEntranceGreetPose(
  gRaw: number,
  species: string | undefined,
  sideSign: number
): { pose: CatPoseData; tongueOut: number } {
  const g = clamp01(gRaw);
  const family: BuiltInAnimalFamily = getAnimalFamily(species);
  const animal = getAnimalNameForCoat(species);
  const sitBase = CatClips.clips.sit.pose((g * 0.65) % 1);
  const pose = clonePose(sitBase);
  const env = smooth01(g / 0.2) * (1 - smooth01((g - 0.88) / 0.12));

  // Face user warmly (slight charming 3/4 front angle so both eyes, nose/tongue, and wagging tail shine!)
  pose.root.yaw = sideSign * 0.14;
  pose.fx.meow = 0;
  pose.fx.zzz = 0;
  pose.fx.hearts = win(g, 0.14, 0.94, 0.14);
  pose.fx.phase = (g * 1.8) % 1;

  if (family === 'dog' || animal === 'fox') {
    // Dog sits excitedly, fast tail wagging with hip wiggle, mouth wide open & tongue hanging out!
    const wag = Math.sin(g * TAU * 7.5);
    const pant = 0.5 + 0.5 * Math.sin(g * TAU * 6);
    const tilt = Math.sin(g * TAU * 1.5) * 14 * DEG;
    const tapL = Math.max(0, Math.sin(g * TAU * 4.5)) * env;
    const tapR = Math.max(0, -Math.sin(g * TAU * 4.5)) * env;

    pose.chest.y += 1.6 * env + 0.8 * pant;
    pose.pelvis.x += 2.2 * wag * env;
    pose.pelvis.roll -= 5 * DEG * wag * env;

    pose.head.yaw = -sideSign * 0.08 + 6 * DEG * Math.sin(g * TAU * 1.5);
    pose.head.pitch = -8 * DEG * env; // looks adorably up at the user!
    pose.head.roll = tilt * env;

    pose.legFL.y += 5.5 * tapL;
    pose.legFL.curl = 0.35 * tapL;
    pose.legFR.y += 5.5 * tapR;
    pose.legFR.curl = 0.35 * tapR;

    pose.earL.splay = (16 + 10 * pant) * DEG * env;
    pose.earR.splay = (16 + 10 * pant) * DEG * env;
    pose.tail.lift = 52 * DEG * env;
    pose.tail.side = 54 * DEG * wag * env;
    pose.tail.curlSide = 62 * DEG * Math.sin(g * TAU * 7.5 - 0.5) * env;
    pose.tail.curlUp = 32 * DEG * env;

    pose.eyes.open = 1.05;
    pose.eyes.lookX = 0;
    pose.eyes.lookY = 0.25;
    pose.eyes.happy = (0.45 + 0.45 * Math.sin(g * Math.PI)) * env;
    pose.mouth.open = (0.76 + 0.18 * pant) * env; // Wide happy smile + native 3D pink tongue!
    return { pose, tongueOut: env * (0.85 + 0.15 * pant) };
  }

  if (animal === 'crab') {
    const wave = Math.sin(g * TAU * 4.5) * env;
    pose.tail.lift = 0.85 * env;
    pose.tail.side = 0.4 * wave;
    pose.earL.splay = 0.7 + 0.3 * wave;
    pose.earR.splay = 0.7 - 0.3 * wave;
    pose.chest.y += 3 * Math.abs(wave);
    pose.eyes.happy = 0.8 * env;
    return { pose, tongueOut: 0 };
  }

  if (family === 'spider') {
    const wave = Math.sin(g * TAU * 5) * env;
    pose.earL.splay = 0.85 * env;
    pose.earR.splay = 0.85 * env;
    pose.legFL.y = 26 * env + 7 * wave;
    pose.legFR.y = 26 * env - 7 * wave;
    pose.legFL.z = 26;
    pose.legFR.z = 26;
    pose.head.roll = 10 * DEG * wave;
    pose.eyes.happy = 0.75 * env;
    return { pose, tongueOut: 0 };
  }

  if (family === 'hamster' || family === 'rabbit') {
    const bob = Math.sin(g * TAU * 3.5) * env;
    pose.chest.y += 3.5 * env;
    pose.head.y += 3.5 * env;
    pose.head.roll = 12 * DEG * Math.sin(g * TAU * 1.5) * env;
    pose.head.pitch = -8 * DEG * env;
    pose.legFL.y = 22 * env + 4 * bob;
    pose.legFR.y = 22 * env - 4 * bob;
    pose.legFL.z = 22;
    pose.legFR.z = 22;
    pose.earL.splay = 20 * DEG * env;
    pose.earR.splay = 20 * DEG * env;
    pose.eyes.happy = (0.5 + 0.4 * Math.sin(g * Math.PI)) * env;
    pose.mouth.open = 0.2 * env;
    return { pose, tongueOut: env * 0.55 };
  }

  // Cats & Red Panda: sits prettily looking up at user with affectionate slow blink, head tilt & purr!
  const sway = Math.sin(g * TAU * 2) * env;
  const kneadL = Math.max(0, Math.sin(g * TAU * 3.5)) * env;
  const kneadR = Math.max(0, -Math.sin(g * TAU * 3.5)) * env;
  pose.head.yaw = -sideSign * 0.08;
  pose.head.pitch = -9 * DEG * env;
  pose.head.roll = 14 * DEG * sway;
  pose.legFL.y += 5.5 * kneadL;
  pose.legFL.curl = 0.5 * kneadL;
  pose.legFR.y += 5.5 * kneadR;
  pose.legFR.curl = 0.5 * kneadR;
  pose.tail.lift = 62 * DEG * env;
  pose.tail.side = 34 * DEG * Math.sin(g * TAU * 3) * env;
  pose.tail.curlSide = 44 * DEG * Math.sin(g * TAU * 3 - 0.5) * env;
  pose.tail.curlUp = 42 * DEG * env;
  pose.eyes.open = 1;
  pose.eyes.lookX = 0;
  pose.eyes.lookY = 0.2;
  pose.eyes.happy = (0.45 + 0.5 * Math.sin(g * Math.PI)) * env;
  pose.mouth.open = 0.16 * env;
  pose.fx.purr = env * 0.85;
  return { pose, tongueOut: env * 0.45 };
}

/**
 * Orchestrates the pet-switch Z-pattern far-to-near entrance animation & user greeting.
 */
export class SwitchEntranceController {
  private active = false;
  private elapsed = 0;
  private targetX = 0;
  private targetY = 0;
  private depthDist = 200;
  private zigAmp = 140;
  private sideSign = 1;
  private runPhase = 0;
  private prevX = 0;
  private prevY = 0;
  private smoothYaw = 0;
  private arrivedEmitted = false;
  private baseScale = 1;

  constructor(private rng: () => number = Math.random) {}

  get isActive(): boolean {
    return this.active;
  }

  cancel(): void {
    this.active = false;
    this.elapsed = 0;
  }

  start(
    targetX: number,
    targetY: number,
    viewW: number,
    viewH: number,
    baseScale: number,
    reducedMotion = false
  ): void {
    if (reducedMotion) {
      this.active = false;
      return;
    }
    this.active = true;
    this.elapsed = 0;
    this.targetX = targetX;
    this.targetY = targetY;
    this.baseScale = Math.max(0.4, baseScale);
    this.arrivedEmitted = false;
    this.runPhase = 0;

    // Pick side with more horizontal breathing room
    const roomLeft = Math.max(0, targetX - 60);
    const roomRight = Math.max(0, viewW - targetX - 60);
    this.sideSign = roomLeft > roomRight ? 1 : roomRight > roomLeft ? -1 : this.rng() < 0.5 ? 1 : -1;

    // Depth distance upward so pet starts cleanly in the far distance inside the visible viewport
    const maxUp = Math.max(90, targetY - 96);
    this.depthDist = clamp(Math.min(maxUp, viewH * 0.34), 90, 260);
    this.zigAmp = clamp(Math.min(viewW * 0.22, Math.max(roomLeft, roomRight) * 0.72), 75, 175);

    const startPt = sampleZigZagEntrancePath(0, targetX, targetY, this.sideSign, this.depthDist, this.zigAmp);
    this.prevX = startPt.x;
    this.prevY = startPt.y;
    this.smoothYaw = Math.atan2(startPt.vx, startPt.vy / SE);
  }

  update(
    dt: number,
    species: string | undefined,
    opts: { targetX?: number; targetY?: number; interrupted?: boolean } = {}
  ): SwitchEntranceFrame {
    if (!this.active) {
      return {
        active: false,
        phase: 'done',
        x: this.targetX,
        y: this.targetY,
        scaleMultiplier: 1,
        alpha: 1,
        pose: null,
        tongueOut: 0,
        justArrived: false,
      };
    }

    if (opts.interrupted) {
      this.active = false;
      return {
        active: false,
        phase: 'done',
        x: this.prevX,
        y: this.prevY,
        scaleMultiplier: 1,
        alpha: 1,
        pose: null,
        tongueOut: 0,
        justArrived: false,
      };
    }

    const safeDt = clamp(dt, 0.001, 0.05);
    this.elapsed += safeDt;

    if (this.elapsed >= ENTRANCE_TOTAL_SEC) {
      this.active = false;
      return {
        active: false,
        phase: 'done',
        x: this.targetX,
        y: this.targetY,
        scaleMultiplier: 1,
        alpha: 1,
        pose: null,
        tongueOut: 0,
        justArrived: false,
      };
    }

    // Softly track minor target adjustments during run
    if (opts.targetX != null && Number.isFinite(opts.targetX) && this.elapsed < ENTRANCE_RUN_SEC * 0.7) {
      this.targetX = mix(this.targetX, opts.targetX, 1 - Math.exp(-safeDt * 2.5));
    }
    if (opts.targetY != null && Number.isFinite(opts.targetY) && this.elapsed < ENTRANCE_RUN_SEC * 0.7) {
      this.targetY = mix(this.targetY, opts.targetY, 1 - Math.exp(-safeDt * 2.5));
    }

    if (this.elapsed < ENTRANCE_RUN_SEC) {
      const u = clamp01(this.elapsed / ENTRANCE_RUN_SEC);
      const pt = sampleZigZagEntrancePath(u, this.targetX, this.targetY, this.sideSign, this.depthDist, this.zigAmp);
      const stepDist = Math.hypot((pt.x - this.prevX) / (this.baseScale * pt.scaleMul), (pt.y - this.prevY) / (SE * this.baseScale * pt.scaleMul));
      this.prevX = pt.x;
      this.prevY = pt.y;

      const stride = CatClips.strideLength.run || 100;
      this.runPhase = (this.runPhase + Math.max(safeDt * 2.2, stepDist / stride)) % 1;

      const desiredYaw =
        u > 0.86
          ? CatPose.wrap(
              this.smoothYaw +
                CatPose.wrap(this.sideSign * 0.14 - this.smoothYaw) * smooth01((u - 0.86) / 0.14)
            )
          : Math.atan2(pt.vx, Math.max(12, pt.vy) / SE);
      const yawDiff = CatPose.wrap(desiredYaw - this.smoothYaw);
      this.smoothYaw = CatPose.wrap(this.smoothYaw + yawDiff * (1 - Math.exp(-safeDt * 12)));

      const runPose = CatClips.clips.run.pose(this.runPhase);
      const brakeBlend = smooth01((u - 0.84) / 0.16);
      const greetStart = evalEntranceGreetPose(0.08, species, this.sideSign).pose;
      const pose = brakeBlend > 0.01 ? blendPosesSmooth(runPose, greetStart, brakeBlend, brakeBlend) : clonePose(runPose);
      pose.root.yaw = this.smoothYaw;
      // Playful corner banking into the Z-turns!
      const bank = clamp(-yawDiff * 0.25, -14 * DEG, 14 * DEG) * (1 - brakeBlend);
      pose.root.roll += bank;
      pose.eyes.happy = Math.max(pose.eyes.happy, 0.35 * smooth01(u / 0.25));
      if (isCanineLike(species)) {
        pose.mouth.open = Math.max(pose.mouth.open, 0.55);
      }

      const alpha = smooth01(this.elapsed / 0.16);
      return {
        active: true,
        phase: 'run',
        x: pt.x,
        y: pt.y,
        scaleMultiplier: pt.scaleMul,
        alpha,
        pose,
        tongueOut: isCanineLike(species) ? 0.5 : 0,
        justArrived: false,
      };
    }

    // Phase 2: Affectionate greeting looking at the user
    const g = clamp01((this.elapsed - ENTRANCE_RUN_SEC) / ENTRANCE_GREET_SEC);
    const justArrived = !this.arrivedEmitted;
    this.arrivedEmitted = true;
    const { pose, tongueOut } = evalEntranceGreetPose(g, species, this.sideSign);
    return {
      active: true,
      phase: 'greet',
      x: this.targetX,
      y: this.targetY,
      scaleMultiplier: 1,
      alpha: 1,
      pose,
      tongueOut,
      justArrived,
    };
  }
}

// ============================================================================
// 5. IDLE PROBABILISTIC PLAY CONTROLLER
//    (Self Belly-Roll Play OR Rolling Wool Ball: Hug-Roll / Nibble / Bat-Fly,
//     AND ALWAYS Rest & Sleep Immediately After Finishing!)
// ============================================================================

export type IdlePlayKind = 'selfBellyRoll' | 'ballHugRoll' | 'ballNibble' | 'ballBatFly';

/** Total continuous mouse stillness before rolling probabilistic idle play (seconds). */
export const IDLE_PLAY_STILL_SEC = 3.5;
/** Calm seated rest cooldown after finishing idle play before lying down to sleep (seconds). */
export const POST_PLAY_SLEEP_DELAY_SEC = 2.5;

export interface IdlePlayUpdateResult {
  active: boolean;
  kind: IdlePlayKind | null;
  pose: CatPoseData | null;
  tongueOut: number;
  /** True while waiting for the 3.5s check, actively playing, or resting 2.5s post-play. */
  suspendsSleep: boolean;
  /** True during the 2.5s calm post-play recovery window right before lying down to sleep. */
  inPostPlayRest?: boolean;
  /** True once the 2.5s post-play rest completes -> caller MUST transition to rest/sleep! */
  requestImmediateSleep: boolean;
  /** Active floating wool ball / Deathroot to render (including fade-out after bat-fly or interrupt). */
  ball: YarnBall | null;
  ballAlpha: number;
  /** Non-null on the exact strike frame of `ballBatFly` so audio can play paw pat! */
  batHitSide: 'left' | 'right' | null;
}

const PLAY_DURATIONS: Record<IdlePlayKind, number> = {
  selfBellyRoll: 4.2,
  ballHugRoll: 4.8,
  ballNibble: 4.4,
  ballBatFly: 3.4,
};

/**
 * Evaluates self belly-roll play pose (翻肚子打滚自己跟自己玩耍).
 */
export function evalSelfBellyRollPose(
  basePose: CatPoseData,
  uRaw: number,
  species: string | undefined,
  sideSign: number
): { pose: CatPoseData; tongueOut: number } {
  const u = clamp01(uRaw);
  const yaw = basePose.root.yaw;
  const sitPose = CatClips.clips.sit.pose(0);
  sitPose.root.yaw = yaw;
  const pose = clonePose(sitPose);

  const crab = isCrabAnimal(species);
  const canine = isCanineLike(species);

  if (crab) {
    const wave = Math.sin(u * TAU * 4);
    const env = win(u, 0.04, 0.96, 0.14);
    pose.root.roll = sideSign * 26 * DEG * Math.sin(u * TAU * 2) * env;
    pose.tail.lift = 0.75 * env;
    pose.tail.side = 0.5 * wave * env;
    pose.earL.splay = 0.5 + 0.45 * Math.sin(u * TAU * 6);
    pose.earR.splay = 0.5 - 0.45 * Math.sin(u * TAU * 6);
    pose.eyes.happy = env;
    return { pose, tongueOut: 0 };
  }

  // Smoothly flop onto back (0..0.18), roll playfully back-and-forth (0.18..0.80), roll upright (0.80..1.0)
  const flopIn = quintic01(u / 0.18);
  const flopOut = 1 - quintic01((u - 0.8) / 0.2);
  const onBack = flopIn * flopOut;
  const playEnv = win(u, 0.16, 0.82, 0.1);

  // Rolling belly rock left-right across 130°..195°!
  const rollRock = Math.sin(u * TAU * 2.5) * 32 * DEG * playEnv;
  const kickA = Math.sin(u * TAU * 7) * playEnv;
  const kickB = Math.sin(u * TAU * 7 + Math.PI * 0.75) * playEnv;

  pose.root.pivotY = 17.5;
  pose.root.y = 1.6 * onBack + 3.0 * Math.abs(Math.sin(u * TAU * 2.5)) * playEnv;
  pose.root.x = 6.5 * Math.sin(u * TAU * 2.5) * playEnv * sideSign;
  pose.root.roll = sideSign * 164 * DEG * onBack + rollRock;
  pose.root.squash = 1 + 0.04 * Math.sin(u * TAU * 5) * onBack;

  pose.pelvis = {
    x: mix(pose.pelvis.x, 2.5 * Math.sin(u * TAU * 2.5) * sideSign, onBack),
    y: mix(pose.pelvis.y, 17.5, onBack),
    z: mix(pose.pelvis.z, -14.0, onBack),
    roll: -14 * DEG * Math.sin(u * TAU * 2.5) * playEnv,
  };
  pose.chest = {
    x: mix(pose.chest.x, -2.0 * Math.sin(u * TAU * 2.5) * sideSign, onBack),
    y: mix(pose.chest.y, 18.2, onBack),
    z: mix(pose.chest.z, 11.5, onBack),
    roll: 16 * DEG * Math.sin(u * TAU * 2.5) * playEnv,
  };
  pose.head = {
    x: mix(pose.head.x, 3.0 * Math.sin(u * TAU * 2.5) * sideSign, onBack),
    y: mix(pose.head.y, 26.0, onBack),
    z: mix(pose.head.z, 21.0, onBack),
    yaw: 26 * DEG * Math.sin(u * TAU * 2.5) * playEnv,
    pitch: 22 * DEG * onBack,
    roll: -18 * DEG * Math.sin(u * TAU * 2.5) * playEnv,
  };

  // Playful swatting front paws & kicking hind paws
  pose.legFL = {
    x: mix(pose.legFL.x, 10.5 + 4 * kickA, onBack),
    y: mix(pose.legFL.y, 5.5 + 5.5 * kickA, onBack),
    z: mix(pose.legFL.z, 15.0 + 5.5 * kickA, onBack),
    curl: mix(pose.legFL.curl, 0.78, onBack),
  };
  pose.legFR = {
    x: mix(pose.legFR.x, -10.5 + 4 * kickB, onBack),
    y: mix(pose.legFR.y, 5.5 + 5.5 * kickB, onBack),
    z: mix(pose.legFR.z, 15.0 + 5.5 * kickB, onBack),
    curl: mix(pose.legFR.curl, 0.78, onBack),
  };
  pose.legBL = {
    x: mix(pose.legBL.x, 14.5, onBack),
    y: mix(pose.legBL.y, 4.5 + 6.5 * kickB, onBack),
    z: mix(pose.legBL.z, -12.0 + 6.5 * kickB, onBack),
    curl: mix(pose.legBL.curl, 0.7, onBack),
  };
  pose.legBR = {
    x: mix(pose.legBR.x, -14.5, onBack),
    y: mix(pose.legBR.y, 4.5 + 6.5 * kickA, onBack),
    z: mix(pose.legBR.z, -12.0 + 6.5 * kickA, onBack),
    curl: mix(pose.legBR.curl, 0.7, onBack),
  };

  pose.tail = {
    lift: mix(pose.tail.lift, -8 * DEG, onBack),
    side: 44 * DEG * Math.sin(u * TAU * 4.5) * playEnv,
    curlUp: -12 * DEG * onBack,
    curlSide: 54 * DEG * Math.sin(u * TAU * 4.5 - 0.5) * playEnv,
    wave: 0.14 * playEnv,
    phase: -TAU * 5 * u,
    ground: 1,
  };
  pose.eyes.happy = playEnv * 0.92;
  pose.mouth.open = (canine ? 0.55 : 0.16) * playEnv;
  pose.fx.zzz = 0;
  pose.fx.hearts = win(u, 0.25, 0.75, 0.14) * 0.75;
  pose.fx.phase = (u * 1.8) % 1;
  return { pose, tongueOut: playEnv * 0.55 };
}

/**
 * Schedules probabilistic idle play activities when the mouse stays stationary for `3.5s`:
 * - Direct sleep (~35%)
 * - Self belly-roll play (~30%)
 * - Side-rolling wool ball (~35%): hug-roll, nibble, or one-paw bat-flying!
 *
 * **Guarantee**: Whenever any play action completes uninterrupted, the pet calmly catches
 * its breath in `sit` for `2.5s` (`POST_PLAY_SLEEP_DELAY_SEC`), then ALWAYS signals
 * `requestImmediateSleep = true` so it smoothly lies down and goes to sleep!
 */
export class IdlePlayController {
  private decidedForCurrentIdle = false;
  private mustSleepAfterPlay = false;
  private waitingForDecision = false;
  private stillElapsed = 0;
  private inPostPlayRest = false;
  private postPlayRestElapsed = 0;
  private active: {
    kind: IdlePlayKind;
    elapsed: number;
    duration: number;
    side: number;
    baseYaw: number;
    anchorX: number;
    anchorY: number;
    batFired: boolean;
  } | null = null;

  private ball: YarnBall | null = null;
  private ballFadeTimer = -1;
  private ballFadeDur = 0.65;

  constructor(private rng: () => number = Math.random) {}

  reset(): void {
    this.decidedForCurrentIdle = false;
    this.mustSleepAfterPlay = false;
    this.waitingForDecision = false;
    this.stillElapsed = 0;
    this.inPostPlayRest = false;
    this.postPlayRestElapsed = 0;
    this.active = null;
    this.ball = null;
    this.ballFadeTimer = -1;
  }

  /** Called on user interaction (mouse move, click, drag, scroll, species switch). */
  onUserInterrupt(): void {
    this.decidedForCurrentIdle = false;
    this.mustSleepAfterPlay = false;
    this.waitingForDecision = false;
    this.stillElapsed = 0;
    this.inPostPlayRest = false;
    this.postPlayRestElapsed = 0;
    if (this.active) {
      this.active = null;
      if (this.ball) {
        this.ball.endDrag(false);
        this.ballFadeTimer = 0;
        this.ballFadeDur = 0.45;
      }
    }
  }

  get isActive(): boolean {
    return this.active !== null;
  }

  get isInPostPlayRest(): boolean {
    return this.inPostPlayRest;
  }

  get postPlayRestRemainingSec(): number {
    return this.inPostPlayRest ? Math.max(0, POST_PLAY_SLEEP_DELAY_SEC - this.postPlayRestElapsed) : 0;
  }

  get stillElapsedSec(): number {
    return this.stillElapsed;
  }

  get isSuspendingSleep(): boolean {
    return this.active !== null || this.inPostPlayRest || this.waitingForDecision;
  }

  get pendingForcedSleep(): boolean {
    return this.mustSleepAfterPlay;
  }

  get activeKind(): IdlePlayKind | null {
    return this.active?.kind ?? null;
  }

  get hasDecidedForCurrentIdle(): boolean {
    return this.decidedForCurrentIdle;
  }

  private rollDecision(): IdlePlayKind | 'directSleep' {
    const r = this.rng();
    if (r < 0.35) return 'directSleep';
    if (r < 0.65) return 'selfBellyRoll';
    // 35% wool-ball encounter -> choose among hug-roll, nibble, or bat-fly!
    const b = this.rng();
    if (b < 0.36) return 'ballHugRoll';
    if (b < 0.70) return 'ballNibble';
    return 'ballBatFly';
  }

  private startPlay(
    kind: IdlePlayKind,
    petX: number,
    petY: number,
    baseYaw: number,
    scale: number,
    species: string | undefined,
    boundsW: number
  ): void {
    // Pick approach side with more room on screen
    const side = petX > boundsW * 0.55 ? -1 : petX < boundsW * 0.45 ? 1 : this.rng() < 0.5 ? 1 : -1;
    this.waitingForDecision = false;
    this.inPostPlayRest = false;
    this.postPlayRestElapsed = 0;
    this.active = {
      kind,
      elapsed: 0,
      duration: PLAY_DURATIONS[kind],
      side,
      baseYaw,
      anchorX: petX,
      anchorY: petY,
      batFired: false,
    };

    if (kind !== 'selfBellyRoll') {
      const startDist = clamp(150 * scale, 110, 220);
      const bx = clamp(petX + side * startDist, 28, Math.max(40, boundsW - 28));
      const by = petY + 12 * scale;
      const ball = new YarnBall(bx, by, clamp(0.76 * scale, 0.58, 1.12));
      ball.setVariant(getPetToyBallVariant(species));
      this.ball = ball;
      this.ballFadeTimer = -1;
    } else {
      this.ball = null;
      this.ballFadeTimer = -1;
    }
  }

  update(params: {
    dt: number;
    state: string;
    basePose: CatPoseData;
    petX: number;
    petY: number;
    scale: number;
    species: string | undefined;
    idleSleepSec: number;
    boundsW: number;
    boundsH: number;
    enabled: boolean;
    interrupted: boolean;
    reducedMotion?: boolean;
  }): IdlePlayUpdateResult {
    const {
      dt,
      state,
      basePose,
      petX,
      petY,
      scale,
      species,
      boundsW,
      boundsH,
      enabled,
      interrupted,
      reducedMotion = false,
    } = params;
    const safeDt = clamp(dt, 0.001, 0.05);

    if (interrupted) {
      this.onUserInterrupt();
    }

    // Update any lingering fading ball (e.g. after bat-fly or user interrupt)
    const tickLingeringBall = (): { ball: YarnBall | null; alpha: number } => {
      if (!this.ball) return { ball: null, alpha: 0 };
      if (this.ballFadeTimer >= 0) {
        this.ballFadeTimer += safeDt;
        this.ball.update(safeDt, boundsW, boundsH, false);
        if (this.ballFadeTimer >= this.ballFadeDur) {
          this.ball = null;
          this.ballFadeTimer = -1;
          return { ball: null, alpha: 0 };
        }
        const alpha = 1 - smooth01(this.ballFadeTimer / this.ballFadeDur);
        return { ball: this.ball, alpha };
      }
      return { ball: this.ball, alpha: 1 };
    };

    if (!enabled || reducedMotion) {
      this.waitingForDecision = false;
      if (this.active || this.inPostPlayRest) this.onUserInterrupt();
      const lb = tickLingeringBall();
      return {
        active: false,
        kind: null,
        pose: null,
        tongueOut: 0,
        suspendsSleep: false,
        inPostPlayRest: false,
        requestImmediateSleep: false,
        ball: lb.ball,
        ballAlpha: lb.alpha,
        batHitSide: null,
      };
    }

    // Already finished play and now sleeping or lying down -> keep cycle marked complete
    if (state === 'lieDown' || state === 'sleep') {
      this.mustSleepAfterPlay = false;
      this.inPostPlayRest = false;
      this.postPlayRestElapsed = 0;
      this.waitingForDecision = false;
      const lb = tickLingeringBall();
      return {
        active: false,
        kind: null,
        pose: null,
        tongueOut: 0,
        suspendsSleep: false,
        inPostPlayRest: false,
        requestImmediateSleep: false,
        ball: lb.ball,
        ballAlpha: lb.alpha,
        batHitSide: null,
      };
    }

    // If an idle play action is actively running, advance it!
    if (this.active) {
      const act = this.active;
      act.elapsed += safeDt;
      const u = clamp01(act.elapsed / act.duration);

      if (act.elapsed >= act.duration) {
        // Finished naturally -> enter 2.5s calm post-play rest, THEN ALWAYS sleep!
        this.active = null;
        this.mustSleepAfterPlay = true;
        this.inPostPlayRest = true;
        this.postPlayRestElapsed = 0;
        this.waitingForDecision = false;
        if (this.ball && this.ballFadeTimer < 0) {
          this.ball.endDrag(false);
          this.ballFadeTimer = 0;
          this.ballFadeDur = 0.65;
        }
        const lb = tickLingeringBall();
        return {
          active: false,
          kind: null,
          pose: null,
          tongueOut: 0,
          suspendsSleep: true,
          inPostPlayRest: true,
          requestImmediateSleep: false,
          ball: lb.ball,
          ballAlpha: lb.alpha,
          batHitSide: null,
        };
      }

      if (act.kind === 'selfBellyRoll') {
        const { pose, tongueOut } = evalSelfBellyRollPose(basePose, u, species, act.side);
        return {
          active: true,
          kind: act.kind,
          pose,
          tongueOut,
          suspendsSleep: true,
          inPostPlayRest: false,
          requestImmediateSleep: false,
          ball: null,
          ballAlpha: 0,
          batHitSide: null,
        };
      }

      // Wool-ball interactions!
      const ball = this.ball!;
      ball.setVariant(getPetToyBallVariant(species));
      const ballRestX = act.anchorX + act.side * 34 * scale;
      const ballRestY = act.anchorY + 12 * scale;
      const approachDur = 1.05;
      const approachU = clamp01(act.elapsed / approachDur);
      const ballAlphaIn = smooth01(act.elapsed / 0.25);
      let ballAlpha = ballAlphaIn;
      let batHitSide: 'left' | 'right' | null = null;

      // Desired yaw turning smoothly to face the approaching ball
      const faceBallYaw = Math.atan2(act.side * 0.9, 0.45);
      const turnW = smooth01((act.elapsed - 0.15) / 0.35);
      const turnedYaw = CatPose.wrap(act.baseYaw + CatPose.wrap(faceBallYaw - act.baseYaw) * turnW);

      const pose = clonePose(CatClips.clips.sit.pose(0));
      pose.root.yaw = turnedYaw;
      pose.fx.zzz = 0;
      let tongueOut = 0;

      if (act.kind === 'ballHugRoll') {
        if (act.elapsed < approachDur) {
          const e = 1 - Math.pow(1 - approachU, 2.2);
          const startX = clamp(act.anchorX + act.side * clamp(150 * scale, 110, 220), 28, Math.max(40, boundsW - 28));
          ball.carry(mix(startX, ballRestX, e), ballRestY, safeDt, 0.85, boundsW, boundsH);
          pose.head.pitch = 16 * DEG * turnW;
          pose.head.yaw = act.side * 12 * DEG * (1 - approachU);
          pose.eyes.lookX = act.side * 0.4 * (1 - approachU);
          pose.eyes.lookY = -0.45 * turnW;
          pose.earL.pitch = -8 * DEG * turnW;
          pose.earR.pitch = -8 * DEG * turnW;
        } else if (act.elapsed < 3.95) {
          const holdU = clamp01((act.elapsed - approachDur) / (3.95 - approachDur));
          const rollIn = quintic01(holdU / 0.16);
          const rollOut = 1 - quintic01((holdU - 0.82) / 0.18);
          const rolling = rollIn * rollOut;
          const sway = Math.sin(holdU * TAU * 3.0) * rolling;
          const bunnyKick = Math.sin(holdU * TAU * 8.5) * rolling;

          pose.root.pivotY = 17.5;
          pose.root.roll = act.side * 138 * DEG * rolling + 22 * DEG * sway;
          pose.root.x = 4.5 * sway;
          pose.pelvis.y = mix(pose.pelvis.y, 17.0, rolling);
          pose.chest.y = mix(pose.chest.y, 17.5, rolling);
          pose.head.y = mix(pose.head.y, 26.5, rolling);
          pose.head.pitch = 22 * DEG * rolling;
          pose.head.yaw = -act.side * 14 * DEG * rolling;

          pose.legFL = { x: 8.5, y: mix(0, 12, rolling), z: 22, curl: 0.88 };
          pose.legFR = { x: -8.5, y: mix(0, 12, rolling), z: 22, curl: 0.88 };
          pose.legBL = { x: 11, y: 5 + 6 * bunnyKick, z: -4 + 8 * bunnyKick, curl: 0.72 };
          pose.legBR = { x: -11, y: 5 - 6 * bunnyKick, z: -4 - 8 * bunnyKick, curl: 0.72 };
          pose.tail.side = 36 * DEG * Math.sin(holdU * TAU * 5) * rolling;
          pose.eyes.happy = rolling * 0.9;
          pose.mouth.open = (isCanineLike(species) ? 0.45 : 0.15) * rolling;
          tongueOut = rolling * 0.45;
          pose.fx.hearts = win(holdU, 0.18, 0.82, 0.14) * 0.7;
          pose.fx.phase = (holdU * 1.8) % 1;

          const hugX = act.anchorX + act.side * mix(34, 10, rolling) * scale + 6 * sway * scale;
          const hugY = act.anchorY + mix(12, 4, rolling) * scale;
          ball.carry(hugX, hugY, safeDt, 0.72, boundsW, boundsH);
          ball.y = Math.max(0, 5.5 * rolling + 2 * Math.abs(sway));
        } else {
          const endU = clamp01((act.elapsed - 3.95) / (act.duration - 3.95));
          if (endU < 0.08 && ball.speed < 30) {
            ball.push(act.side * 160, 45, 0);
          }
          ball.update(safeDt, boundsW, boundsH, false);
          ballAlpha = 1 - smooth01(endU);
        }
      } else if (act.kind === 'ballNibble') {
        if (act.elapsed < approachDur) {
          const e = 1 - Math.pow(1 - approachU, 2.2);
          const startX = clamp(act.anchorX + act.side * clamp(150 * scale, 110, 220), 28, Math.max(40, boundsW - 28));
          ball.carry(mix(startX, ballRestX, e), ballRestY, safeDt, 0.85, boundsW, boundsH);
          pose.head.pitch = 16 * DEG * turnW;
          pose.eyes.lookY = -0.5 * turnW;
        } else if (act.elapsed < 3.75) {
          const nibU = clamp01((act.elapsed - approachDur) / (3.75 - approachDur));
          const nibEnv = win(nibU, 0.0, 1.0, 0.12);
          const chomp = 0.5 - 0.5 * Math.cos(nibU * TAU * 7.5);
          const tug = Math.sin(nibU * TAU * 3.75) * nibEnv;

          pose.pelvis.y = mix(pose.pelvis.y, 20.5, nibEnv);
          pose.chest.y = mix(pose.chest.y, 17.5 - 1.4 * chomp, nibEnv);
          pose.chest.z = mix(pose.chest.z, 14.5, nibEnv);
          pose.head.y = mix(pose.head.y, 26.5 - 3.6 * chomp, nibEnv);
          pose.head.z = mix(pose.head.z, 26.0 + 1.8 * chomp, nibEnv);
          pose.head.pitch = (32 + 12 * chomp) * DEG * nibEnv;
          pose.head.roll = 12 * DEG * tug;
          pose.head.yaw = 8 * DEG * tug;

          pose.legFL = { x: 10.5, y: 0, z: 28, curl: 0.35 };
          pose.legFR = { x: -10.5, y: 0, z: 28, curl: 0.35 };
          pose.tail.lift = 46 * DEG * nibEnv;
          pose.tail.side = 36 * DEG * Math.sin(nibU * TAU * 6) * nibEnv;
          pose.tail.curlSide = 44 * DEG * Math.sin(nibU * TAU * 6 - 0.4) * nibEnv;

          pose.eyes.happy = 0.65 * nibEnv;
          pose.mouth.open = (0.15 + 0.58 * chomp) * nibEnv;
          pose.fx.meow = 0;

          const pinX = act.anchorX + act.side * 30 * scale + 2.4 * tug * scale;
          const pinY = act.anchorY + 12 * scale;
          ball.carry(pinX, pinY, safeDt, 0.8, boundsW, boundsH);
          ball.y = 2.2 * chomp * nibEnv;
        } else {
          const endU = clamp01((act.elapsed - 3.75) / (act.duration - 3.75));
          if (endU < 0.08 && ball.speed < 30) {
            ball.push(act.side * 120, 30, 0);
          }
          ball.update(safeDt, boundsW, boundsH, false);
          ballAlpha = 1 - smooth01(endU);
        }
      } else {
        const strikeStart = 1.05;
        const strikeHit = 1.28;
        const strikeEnd = 1.62;
        const pawSide: 'left' | 'right' = act.side > 0 ? 'left' : 'right';

        if (act.elapsed < strikeStart) {
          const e = 1 - Math.pow(1 - approachU, 2.2);
          const startX = clamp(act.anchorX + act.side * clamp(150 * scale, 110, 220), 28, Math.max(40, boundsW - 28));
          ball.carry(mix(startX, ballRestX, e), ballRestY, safeDt, 0.85, boundsW, boundsH);
          const ready = smooth01((act.elapsed - 0.62) / 0.43);
          pose.chest.y -= 5.0 * ready;
          pose.head.y -= 4.5 * ready;
          pose.head.pitch = 14 * DEG * turnW;
          pose.earL.pitch = -12 * DEG * ready;
          pose.earR.pitch = -12 * DEG * ready;
          pose.tail.curlSide = 35 * DEG * Math.sin(act.elapsed * 14) * ready;
        } else if (act.elapsed < strikeEnd) {
          const pawU = clamp01((act.elapsed - strikeStart) / (strikeEnd - strikeStart));
          const clipName = pawSide === 'left' ? 'pawLeft' : 'pawRight';
          const swatPose = CatClips.clips[clipName].pose(pawU, turnedYaw);
          Object.assign(pose, clonePose(swatPose));
          pose.root.yaw = turnedYaw;

          if (!act.batFired && act.elapsed >= strikeHit) {
            act.batFired = true;
            batHitSide = pawSide;
            const launchVx = act.side * (880 + 220 * scale);
            const launchVz = -240 + (this.rng() - 0.5) * 260;
            ball.push(launchVx, launchVz, 310);
          }
          if (act.batFired) {
            ball.update(safeDt, boundsW, boundsH, false);
          } else {
            ball.carry(ballRestX, ballRestY, safeDt, 0.85, boundsW, boundsH);
          }
        } else {
          ball.update(safeDt, boundsW, boundsH, false);
          const watchU = clamp01((act.elapsed - strikeEnd) / (act.duration - strikeEnd));
          const watchEnv = 1 - smooth01((watchU - 0.65) / 0.35);
          pose.head.yaw = act.side * 34 * DEG * watchEnv;
          pose.head.pitch = -10 * DEG * watchEnv;
          pose.eyes.lookX = act.side * 0.85 * watchEnv;
          pose.tail.side = 24 * DEG * Math.sin(watchU * TAU * 2) * watchEnv;
          ballAlpha = 1 - smooth01((watchU - 0.45) / 0.55);
        }
      }

      return {
        active: true,
        kind: act.kind,
        pose,
        tongueOut,
        suspendsSleep: true,
        inPostPlayRest: false,
        requestImmediateSleep: false,
        ball,
        ballAlpha,
        batHitSide,
      };
    }

    // Post-play calm recovery window (2.5s): catch breath quietly in `sit`, then ALWAYS sleep!
    if (this.inPostPlayRest) {
      this.postPlayRestElapsed += safeDt;
      const lb = tickLingeringBall();
      if (this.postPlayRestElapsed >= POST_PLAY_SLEEP_DELAY_SEC) {
        this.inPostPlayRest = false;
        return {
          active: false,
          kind: null,
          pose: null,
          tongueOut: 0,
          suspendsSleep: false,
          inPostPlayRest: false,
          requestImmediateSleep: true,
          ball: lb.ball,
          ballAlpha: lb.alpha,
          batHitSide: null,
        };
      }
      return {
        active: false,
        kind: null,
        pose: null,
        tongueOut: 0,
        suspendsSleep: true,
        inPostPlayRest: true,
        requestImmediateSleep: false,
        ball: lb.ball,
        ballAlpha: lb.alpha,
        batHitSide: null,
      };
    }

    // Reset idle cycle decision cleanly whenever waking up from sleep
    if (state === 'wake') {
      this.decidedForCurrentIdle = false;
      this.mustSleepAfterPlay = false;
      this.waitingForDecision = false;
      this.stillElapsed = 0;
    }

    // Accumulate total continuous mouse stillness across `idle` + `sit` until 3.5s!
    const isCalmStillState = state === 'idle' || state === 'sit';
    if (isCalmStillState && !this.decidedForCurrentIdle && !this.mustSleepAfterPlay) {
      this.stillElapsed += safeDt;
      this.waitingForDecision = this.stillElapsed < IDLE_PLAY_STILL_SEC;
      if (state === 'sit' && this.stillElapsed >= IDLE_PLAY_STILL_SEC) {
        this.decidedForCurrentIdle = true;
        this.waitingForDecision = false;
        const choice = this.rollDecision();
        if (choice !== 'directSleep') {
          this.startPlay(choice, petX, petY, basePose.root.yaw, scale, species, boundsW);
          return this.update({ ...params, dt: 0.001 });
        }
      }
    } else if (!isCalmStillState) {
      this.stillElapsed = 0;
      this.waitingForDecision = false;
    } else {
      this.waitingForDecision = false;
    }

    const lb = tickLingeringBall();
    return {
      active: false,
      kind: null,
      pose: null,
      tongueOut: 0,
      suspendsSleep: this.waitingForDecision,
      inPostPlayRest: false,
      requestImmediateSleep: this.mustSleepAfterPlay && !this.inPostPlayRest && state === 'sit',
      ball: lb.ball,
      ballAlpha: lb.alpha,
      batHitSide: null,
    };
  }
}

// ============================================================================
// 6. CUTE PROTRUDING PINK TONGUE OVERLAY FOR NON-CANINE PETS (CATS / SMALL PETS)
// ============================================================================

/**
 * Draws an adorable soft pink protruding blep tongue on cats and small pets
 * during tongue-out petting or entrance greeting. (Dogs, foxes, and Maliketh
 * already draw their own built-in 3D drooping pink tongue via `pose.mouth.open`.)
 */
export function drawHappyTongueBlep(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  petX: number,
  petY: number,
  scale: number,
  tongueAmount: number,
  speciesOrCoat: string | undefined
): void {
  const amt = clamp01(tongueAmount);
  if (amt <= 0.05) return;
  if (isCanineLike(speciesOrCoat) || isCrabAnimal(speciesOrCoat) || isSpiderAnimal(speciesOrCoat)) {
    return;
  }
  const animal = getAnimalNameForCoat(speciesOrCoat);
  if (animal === 'maliketh') return;

  const sk = CatRig.solve(pose);
  // Only draw when head faces reasonably toward the camera!
  const facing = sk.headAxes.z.y * SE + sk.headAxes.z.z * CE;
  if (facing < 0.22) return;

  const dim = CatRig.ANIMALS[animal]?.dim ?? CatRig.DIM;
  const skull = (dim.skull as number[]) ?? [26, 20, 21.5];
  const hp = sk._.hp as ((x: number, y: number, z: number) => { x: number; y: number; z: number }) | undefined;
  if (!hp) return;

  const mouthPt = CatRig.project(hp(0, -skull[1] * 0.36, skull[2] * 0.96));
  const mx = petX + mouthPt.x * scale;
  const my = petY + mouthPt.y * scale;
  const faceAlpha = smooth01((facing - 0.22) / 0.35) * amt;
  const w = 3.5 * scale * (0.7 + 0.3 * amt);
  const h = 4.6 * scale * (0.55 + 0.45 * amt);

  ctx.save();
  ctx.globalAlpha *= faceAlpha;
  ctx.translate(mx, my);
  ctx.rotate(clamp(pose.head.roll * 0.65, -0.45, 0.45));

  // Rounded cute pink blep tongue with soft center crease
  ctx.fillStyle = '#F38896';
  ctx.strokeStyle = '#6D202C';
  ctx.lineWidth = Math.max(0.8, 1.05 * scale);
  ctx.beginPath();
  ctx.moveTo(-w, -h * 0.15);
  ctx.quadraticCurveTo(-w * 1.05, h * 0.95, 0, h);
  ctx.quadraticCurveTo(w * 1.05, h * 0.95, w, -h * 0.15);
  ctx.quadraticCurveTo(0, -h * 0.35, -w, -h * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tiny soft highlight & center tongue groove
  ctx.strokeStyle = 'rgba(130, 35, 50, 0.42)';
  ctx.lineWidth = Math.max(0.65, 0.75 * scale);
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.05);
  ctx.lineTo(0, h * 0.52);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 224, 230, 0.65)';
  ctx.beginPath();
  ctx.ellipse(-w * 0.32, h * 0.26, w * 0.22, h * 0.18, -0.2, 0, TAU);
  ctx.fill();

  ctx.restore();
}

// ============================================================================
// 7. LIVING PROCEDURAL MOTION LAYER ("有生命真实的桌面宠物，而非死板机械")
// ============================================================================

export interface LivingMotionInput {
  dt: number;
  /** Raw locomotion/behavior state (e.g. 'idle', 'walk', 'run', 'sit', 'sleep', 'stretch', ...). */
  state: string;
  petX: number;
  petY: number;
  pointerX: number;
  pointerY: number;
  scale: number;
  species?: string;
  reducedMotion?: boolean;
  /** Smoothly mute organic overlays (e.g. while dragging, sleeping, or playing a custom full-body clip). */
  suppressed?: boolean;
  /** Extra exertion impulse (0..1) from pouncing, rolling, or idle play. */
  extraExertion?: number;
  /** Subtle calm drowsy hint during the 2.5s post-play recovery before sleep. */
  drowsyHint?: number;
}

/** Deterministic Weyl quasi-random helper in [0, 1) — organic non-repeating timing with 100% test determinism. */
function weyl01(n: number, offset = 0): number {
  const x = (n * 0.6180339887498949 + offset) % 1;
  return x < 0 ? x + 1 : x;
}

/**
 * Adds lifelike biological micro-motion & secondary physics on top of any skeletal pose:
 * 1. Exertion-coupled physiological breathing (faster after running/playing, gradually calming at rest).
 * 2. Natural aperiodic blinking with occasional cute double-blinks (never mechanical fixed loops).
 * 3. Independent curious ear radar swiveling toward pointer movement + occasional single-ear micro-flicks.
 * 4. Curious head-tilt ("歪头杀") & subtle live gaze saccades when watching nearby pointer motion.
 * 5. Centripetal turn banking with horizon-stabilized head + acceleration lean & braking follow-through.
 * 6. Secondary damped-spring tail physics trailing naturally into curves + dual-harmonic idle sway.
 */
export class LivingMotionLayer {
  private timeSec = 0;
  private hasLast = false;
  private lastPetX = 0;
  private lastPetY = 0;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private lastYaw = 0;

  private smoothVx = 0;
  private smoothVy = 0;
  private smoothSpeed = 0;
  private smoothFwdAccel = 0;
  private smoothLatAccel = 0;
  private smoothYawRate = 0;
  private ptrSpeed = 0;

  private exertion = 0;
  private breathPhase = 0;
  private activeWeight = 1;

  // Aperiodic blinking state
  private blinkIndex = 1;
  private nextBlinkAt = 2.6;
  private blinkElapsed = -1;
  private blinkDur = 0.165;
  private doubleBlinkQueued = false;

  // Independent asynchronous ear micro-twitch state
  private earIndex = 1;
  private nextEarAt = 3.4;
  private earElapsed = -1;
  private earSide: 1 | -1 = 1;

  // Curiosity & secondary spring physics
  private curiousTilt = 0;
  private curiousLookX = 0;
  private curiousLookY = 0;
  private tailLag = 0;
  private tailVel = 0;
  private brakeFollow = 0;

  reset(): void {
    this.timeSec = 0;
    this.hasLast = false;
    this.smoothVx = 0;
    this.smoothVy = 0;
    this.smoothSpeed = 0;
    this.smoothFwdAccel = 0;
    this.smoothLatAccel = 0;
    this.smoothYawRate = 0;
    this.ptrSpeed = 0;
    this.exertion = 0;
    this.breathPhase = 0;
    this.activeWeight = 1;
    this.blinkIndex = 1;
    this.nextBlinkAt = 2.6;
    this.blinkElapsed = -1;
    this.doubleBlinkQueued = false;
    this.earIndex = 1;
    this.nextEarAt = 3.4;
    this.earElapsed = -1;
    this.earSide = 1;
    this.curiousTilt = 0;
    this.curiousLookX = 0;
    this.curiousLookY = 0;
    this.tailLag = 0;
    this.tailVel = 0;
    this.brakeFollow = 0;
  }

  get currentExertion(): number {
    return this.exertion;
  }

  apply(basePose: CatPoseData, input: LivingMotionInput): CatPoseData {
    const dt = clamp(input.dt, 0.001, 0.05);
    const { state, petX, petY, pointerX, pointerY, species, reducedMotion = false } = input;
    const safeScale = Math.max(0.45, input.scale || 1);
    const yaw = basePose.root.yaw;

    this.timeSec += dt;

    if (!this.hasLast) {
      this.hasLast = true;
      this.lastPetX = petX;
      this.lastPetY = petY;
      this.lastPtrX = pointerX;
      this.lastPtrY = pointerY;
      this.lastYaw = yaw;
    }

    // Estimate smoothed world-space velocity, acceleration, and angular yaw rate
    const rawVx = (petX - this.lastPetX) / dt;
    const rawVy = (petY - this.lastPetY) / dt;
    const rawPtrSpd = Math.hypot(pointerX - this.lastPtrX, pointerY - this.lastPtrY) / dt;
    const rawYawRate = clamp(CatPose.wrap(yaw - this.lastYaw) / dt, -14, 14);
    this.lastPetX = petX;
    this.lastPetY = petY;
    this.lastPtrX = pointerX;
    this.lastPtrY = pointerY;
    this.lastYaw = yaw;

    const prevVx = this.smoothVx;
    const prevVy = this.smoothVy;
    const velAlpha = 1 - Math.exp(-dt / 0.055);
    this.smoothVx += (clamp(rawVx, -2400, 2400) - this.smoothVx) * velAlpha;
    this.smoothVy += (clamp(rawVy, -2400, 2400) - this.smoothVy) * velAlpha;
    const curSpeed = Math.hypot(this.smoothVx, this.smoothVy);
    this.smoothSpeed += (curSpeed - this.smoothSpeed) * (1 - Math.exp(-dt / 0.06));
    this.ptrSpeed += (Math.min(rawPtrSpd, 3000) - this.ptrSpeed) * (1 - Math.exp(-dt / 0.08));
    this.smoothYawRate += (rawYawRate - this.smoothYawRate) * (1 - Math.exp(-dt / 0.065));

    const ax = (this.smoothVx - prevVx) / dt;
    const ay = (this.smoothVy - prevVy) / dt;
    // Project screen velocity/acceleration onto pet's heading basis (x = sin(yaw), z = cos(yaw))
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const ayFloor = ay / Math.max(0.35, SE);
    const fwdAccelRaw = clamp((ax * sinY + ayFloor * cosY) / safeScale, -2600, 2600);
    const latAccelRaw = clamp((ax * cosY - ayFloor * sinY) / safeScale, -2600, 2600);
    const accAlpha = 1 - Math.exp(-dt / 0.065);
    this.smoothFwdAccel += (fwdAccelRaw - this.smoothFwdAccel) * accAlpha;
    this.smoothLatAccel += (latAccelRaw - this.smoothLatAccel) * accAlpha;

    // Braking settle follow-through impulse when slowing sharply from trot/run
    const brakeSignal =
      this.smoothFwdAccel < -240 && this.smoothSpeed > 55
        ? clamp((-this.smoothFwdAccel - 240) / 1400, 0, 1)
        : 0;
    this.brakeFollow +=
      (brakeSignal - this.brakeFollow) * (1 - Math.exp(-dt / (brakeSignal > this.brakeFollow ? 0.045 : 0.14)));

    // Exertion model: rises smoothly during running/pouncing/playing, recovers gently at rest
    const runDrive =
      state === 'run'
        ? 0.92
        : state === 'walk'
          ? clamp(this.smoothSpeed / (520 * safeScale), 0.12, 0.48)
          : 0;
    const targetExertion = clamp(Math.max(runDrive, input.extraExertion ?? 0), 0, 1);
    const exTau = targetExertion > this.exertion ? 0.65 : 3.4;
    this.exertion += (targetExertion - this.exertion) * (1 - Math.exp(-dt / exTau));

    // Advance continuous breathing phase (never phase-jumps when exertion changes!)
    const drowsy = clamp01(input.drowsyHint ?? 0);
    const breathHz = mix(mix(0.34, 0.84, this.exertion), 0.25, drowsy * 0.65);
    this.breathPhase = (this.breathPhase + dt * TAU * breathHz) % (TAU * 128);

    // Secondary 2nd-order damped spring for organic tail lag during turns & lateral motion
    const tailDrive = clamp(this.smoothYawRate * 0.085 + this.smoothLatAccel * 0.00018, -0.75, 0.75);
    const springK = 95;
    const springD = 12.5;
    const tailAcc = (tailDrive - this.tailLag) * springK - this.tailVel * springD;
    this.tailVel = clamp(this.tailVel + tailAcc * dt, -9, 9);
    this.tailLag = clamp(this.tailLag + this.tailVel * dt, -0.85, 0.85);

    // Smoothly mute during sleep, lieDown, spinFall, purr360, drag, or explicit suppression
    const autoMuted =
      reducedMotion ||
      Boolean(input.suppressed) ||
      state === 'sleep' ||
      state === 'lieDown' ||
      state === 'wake' ||
      state === 'spinFall' ||
      state === 'purr360' ||
      state === 'stretch' ||
      state === 'roll';
    const targetActive = autoMuted ? 0 : 1;
    this.activeWeight +=
      (targetActive - this.activeWeight) * (1 - Math.exp(-dt / (targetActive < this.activeWeight ? 0.05 : 0.14)));
    if (this.activeWeight < 0.004 || reducedMotion) {
      return basePose;
    }

    const w = this.activeWeight;
    const pose = clonePose(basePose);
    const crab = isCrabAnimal(species);
    const spider = isSpiderAnimal(species);
    const canine = isCanineLike(species);
    const isCalm = state === 'idle' || state === 'sit' || state === 'loading';
    const isMoving = state === 'walk' || state === 'run';

    // Dual-harmonic physiological breathing wave
    const breathMain = 0.5 - 0.5 * Math.cos(this.breathPhase);
    const breathLag = 0.5 - 0.5 * Math.cos(this.breathPhase - 0.55);
    const breathAmp = mix(1.0, 1.48, this.exertion) * w;

    // 1. Species-safe physiological breathing & turn banking
    if (crab) {
      const bank = isMoving ? clamp(-this.smoothYawRate * 0.025, -0.14, 0.14) * w : 0;
      pose.chest.y += 0.75 * breathMain * breathAmp;
      pose.pelvis.y += 0.6 * breathMain * breathAmp;
      pose.root.roll += bank;
      pose.earL.splay += 0.06 * Math.sin(this.timeSec * 1.37) * w;
      pose.earR.splay += 0.06 * Math.sin(this.timeSec * 1.73 + 1.1) * w;
      return pose;
    }

    // Chest & pelvis breathing with subtle volume-preserving rib expansion
    const breathScale = spider ? 0.55 : 1.0;
    pose.chest.y += (0.72 * breathMain + 0.1 * Math.sin(this.breathPhase * 2)) * breathAmp * breathScale;
    pose.pelvis.y += 0.42 * breathLag * breathAmp * breathScale;
    pose.head.y += 0.32 * breathLag * breathAmp * breathScale;
    pose.root.squash = clamp(
      pose.root.squash + (0.016 * breathMain - 0.008) * breathAmp * breathScale,
      0.82,
      1.22
    );

    // Canine happy light post-run panting while recovering from exertion
    if (canine && isCalm && this.exertion > 0.36 && pose.mouth.open < 0.35) {
      const pantStrength = smooth01((this.exertion - 0.36) / 0.45) * w;
      const pantWave = 0.5 + 0.5 * Math.sin(this.breathPhase * 2.2);
      pose.mouth.open = clamp(Math.max(pose.mouth.open, (0.14 + 0.24 * pantWave) * pantStrength), 0, 0.9);
    }

    // 2. Natural aperiodic blinking (with occasional cute double-blink)
    const canBlink =
      (isCalm || state === 'walk') &&
      pose.eyes.open > 0.62 &&
      pose.eyes.dizzy < 0.08 &&
      pose.eyes.happy < 0.48;
    if (canBlink) {
      if (this.blinkElapsed < 0 && this.timeSec >= this.nextBlinkAt) {
        this.blinkElapsed = 0;
        this.blinkDur = 0.155 + 0.035 * weyl01(this.blinkIndex, 0.31);
        this.doubleBlinkQueued = !this.doubleBlinkQueued && weyl01(this.blinkIndex, 0.77) < 0.22;
        this.blinkIndex += 1;
      }
      if (this.blinkElapsed >= 0) {
        this.blinkElapsed += dt;
        const bu = clamp01(this.blinkElapsed / this.blinkDur);
        // Fast eyelid close (0..0.34), soft gentle open (0.34..1.0)
        const shut =
          bu < 0.34 ? smooth01(bu / 0.34) : 1 - smooth01((bu - 0.34) / 0.66);
        pose.eyes.open = clamp(pose.eyes.open * (1 - 0.92 * shut * w), 0.04, 1.25);
        if (this.blinkElapsed >= this.blinkDur) {
          this.blinkElapsed = -1;
          if (this.doubleBlinkQueued) {
            this.doubleBlinkQueued = false;
            this.nextBlinkAt = this.timeSec + 0.14;
          } else {
            const gap = mix(2.35, 5.15, weyl01(this.blinkIndex, 0.19));
            this.nextBlinkAt = this.timeSec + (drowsy > 0.2 ? gap * 0.62 : gap);
          }
        }
      }
      // Gentle sleepy heavy-lid droop during post-play calm rest
      if (drowsy > 0.05) {
        const droop = 0.32 * drowsy * (0.65 + 0.35 * breathMain) * w;
        pose.eyes.open = clamp(pose.eyes.open - droop, 0.18, 1.25);
      }
    } else if (this.blinkElapsed >= 0) {
      this.blinkElapsed = -1;
    }

    // 3. Curiosity radar: pointer bearing relative to pet's body yaw
    const ptrDx = (pointerX - petX) / safeScale;
    const ptrDz = (pointerY - petY) / (safeScale * Math.max(0.35, SE));
    const ptrDist = Math.hypot(ptrDx, ptrDz);
    const relBearing = ptrDist > 12 ? CatPose.wrap(Math.atan2(ptrDx, ptrDz) - yaw) : 0;

    // Independent asynchronous ear micro-flicks
    if (!spider) {
      if (this.earElapsed < 0 && isCalm && this.timeSec >= this.nextEarAt) {
        this.earElapsed = 0;
        this.earSide = weyl01(this.earIndex, 0.41) < 0.5 ? 1 : -1;
        this.earIndex += 1;
        this.nextEarAt = this.timeSec + mix(3.1, 6.8, weyl01(this.earIndex, 0.63));
      }
      let earFlick = 0;
      if (this.earElapsed >= 0) {
        this.earElapsed += dt;
        const eu = clamp01(this.earElapsed / 0.22);
        earFlick = Math.sin(Math.PI * eu) ** 2 * w;
        if (this.earElapsed >= 0.22) this.earElapsed = -1;
      }

      // Subtle ear radar orienting toward cursor sound/motion
      const radar = clamp(relBearing, -1.2, 1.2) * (isCalm ? 0.11 : 0.06) * w;
      pose.earL.splay += Math.max(0, radar) * 0.6 + (this.earSide > 0 ? 0.18 * earFlick : 0);
      pose.earR.splay += Math.max(0, -radar) * 0.6 + (this.earSide < 0 ? 0.18 * earFlick : 0);
      pose.earL.pitch += -Math.max(0, radar) * 0.45 + (this.earSide > 0 ? 0.12 * earFlick : 0);
      pose.earR.pitch += -Math.max(0, -radar) * 0.45 + (this.earSide < 0 ? 0.12 * earFlick : 0);
    }

    // 4. Curious head tilt ("歪头杀") & subtle live gaze saccades while calm
    const curiousProximity =
      isCalm && ptrDist > 38 && ptrDist < 290 && this.ptrSpeed > 18 && this.ptrSpeed < 540
        ? smooth01((ptrDist - 38) / 45) * (1 - smooth01((ptrDist - 220) / 70))
        : 0;
    const targetTilt =
      curiousProximity * clamp(relBearing * 0.26, -0.17, 0.17) * (1 - drowsy * 0.7);
    this.curiousTilt += (targetTilt - this.curiousTilt) * (1 - Math.exp(-dt / 0.22));

    // Gentle non-repeating micro-glance wander so calm sitting/idling feels alive
    const microGlanceX =
      isCalm && ptrDist < 420
        ? (Math.sin(this.timeSec * 0.73) * 0.07 + Math.sin(this.timeSec * 1.91 + 1.3) * 0.035) *
          (1 - drowsy * 0.6)
        : 0;
    const microGlanceY =
      isCalm
        ? (Math.sin(this.timeSec * 0.57 + 0.7) * 0.05 + Math.sin(this.timeSec * 1.43) * 0.025) *
          (1 - drowsy * 0.6)
        : 0;
    this.curiousLookX += (microGlanceX - this.curiousLookX) * (1 - Math.exp(-dt / 0.18));
    this.curiousLookY += (microGlanceY - this.curiousLookY) * (1 - Math.exp(-dt / 0.18));

    pose.head.roll += this.curiousTilt * w;
    pose.eyes.lookX = clamp(pose.eyes.lookX + this.curiousLookX * w, -1, 1);
    pose.eyes.lookY = clamp(pose.eyes.lookY + this.curiousLookY * w, -1, 1);

    // 5. Centripetal turn banking, acceleration lean & braking follow-through
    const speedFactor = clamp(this.smoothSpeed / (320 * safeScale), 0, 1.35);
    const bank = isMoving
      ? clamp(-this.smoothYawRate * speedFactor * 0.028, -0.17, 0.17) * w
      : 0;
    if (Math.abs(bank) > 0.001) {
      pose.root.roll += bank * 0.42;
      pose.chest.roll += bank * 0.72;
      pose.pelvis.roll += bank * 0.48;
      // Real animals keep their head level with the horizon while their body banks into a turn!
      pose.head.roll -= bank * 0.34;
    }

    // Subtle forward takeoff lean & cushioned braking inertia settle
    const accelLean = isMoving ? clamp(this.smoothFwdAccel / 2200, -0.11, 0.09) * w : 0;
    const brakeDip = this.brakeFollow * w;
    if (Math.abs(accelLean) > 0.001 || brakeDip > 0.005) {
      pose.chest.z += accelLean * 12 + brakeDip * 2.1;
      pose.chest.y -= Math.abs(accelLean) * 4.5 + brakeDip * 1.4;
      pose.head.z += accelLean * 14 + brakeDip * 2.8;
      pose.head.y -= brakeDip * 1.2;
      pose.head.pitch += accelLean * 0.45 + brakeDip * 0.08;
    }

    // 6. Secondary spring tail physics + organic dual-harmonic idle tail life
    if (!spider) {
      pose.tail.side -= this.tailLag * 0.42 * w;
      pose.tail.curlSide -= this.tailLag * 0.92 * w;
      if (isCalm) {
        const swayAmp = mix(0.085, 0.17, this.exertion) * (1 - drowsy * 0.45) * w;
        const tSway =
          Math.sin(this.timeSec * 1.18) * swayAmp +
          Math.sin(this.timeSec * 2.67 + 0.9) * swayAmp * 0.48;
        pose.tail.side += tSway;
        pose.tail.curlSide += tSway * 1.65;
        pose.tail.lift += 0.04 * breathMain * w;
      }
    }

    return pose;
  }
}

// ============================================================================
// 8. SHARED ORGANIC POUNCE BIOMECHANICS (Crouch Wiggle -> 3-Phase Leap -> Cushion)
// ============================================================================

export interface OrganicPouncePoseInput {
  crouch: number;
  air: number;
  /** Normalized flight phase u ∈ [0, 1] for takeoff stretch -> apex tuck -> pre-landing reach. */
  phase: number;
  land: number;
  dirX: number;
  dirY: number;
  nowMs: number;
}

/**
 * Applies expressive quadruped stalking-crouch (with escalating butt-wiggle!),
 * 3-phase parabolic leap (takeoff pitch -> airborne stretch -> pre-landing reach),
 * and cushioned forepaw landing follow-through. Shared by Overlay and Playground!
 */
export function applyOrganicPouncePose(
  basePose: CatPoseData,
  input: OrganicPouncePoseInput
): CatPoseData {
  const { crouch, air, phase, land, dirX, dirY, nowMs } = input;
  if (crouch <= 0.015 && air <= 0.015 && land <= 0.015) return basePose;

  let pose = clonePose(basePose);
  const leapYaw = Math.atan2(dirX, Math.max(-0.85, dirY / Math.max(0.35, SE)));

  // 1. Stalking anticipation crouch with authentic cat/dog butt-wiggle right before spring-off!
  if (crouch > 0.015 && air < 0.35) {
    const cr = smooth01(crouch) * (1 - smooth01(air / 0.35));
    const yawDelta = CatPose.wrap(leapYaw - pose.root.yaw);
    // Escalating wiggle frequency as charge builds (classic predatory butt wiggle!)
    const wiggleFreq = 0.022 + 0.012 * cr;
    const wiggle = Math.sin(nowMs * wiggleFreq) * cr;
    const tailTwitch = Math.sin(nowMs * 0.036 + 0.8) * cr;

    pose.root.yaw += yawDelta * cr * 0.78;
    pose.root.pitch += 0.11 * cr;
    pose.root.squash = clamp(pose.root.squash - 0.095 * cr, 0.82, 1.2);

    pose.pelvis.x += 2.2 * wiggle;
    pose.pelvis.y += 2.4 * cr;
    pose.pelvis.z -= 4.4 * cr;
    pose.pelvis.roll += 0.12 * wiggle;

    pose.chest.y -= 7.4 * cr;
    pose.chest.z += 3.2 * cr;

    pose.head.y -= 5.8 * cr;
    pose.head.z += 4.2 * cr;
    pose.head.pitch -= 0.12 * cr;
    pose.head.yaw *= 1 - cr * 0.75;

    pose.eyes.lookX = clamp(yawDelta * 0.9 * cr + pose.eyes.lookX * (1 - cr), -1, 1);
    pose.earL.pitch -= 0.18 * cr;
    pose.earL.splay += 0.14 * cr;
    pose.earR.pitch -= 0.18 * cr;
    pose.earR.splay += 0.14 * cr;

    pose.legFL.z += 3.6 * cr;
    pose.legFL.y *= 1 - cr * 0.75;
    pose.legFR.z += 3.6 * cr;
    pose.legFR.y *= 1 - cr * 0.75;
    pose.legBL.z -= 4.2 * cr;
    pose.legBR.z -= 4.2 * cr;

    pose.tail.lift -= 0.12 * cr;
    pose.tail.curlUp += 0.22 * cr;
    pose.tail.curlSide += 0.56 * tailTwitch;
  }

  // 2. Three-phase airborne parabolic leap & cushioned forepaw landing
  if (air > 0.015 || land > 0.015) {
    const a = smooth01(air);
    const u = clamp01(phase > 0 ? phase : 0.5);
    const takeoff = (1 - smooth01(u / 0.4)) * a;
    const preLand = smooth01((u - 0.62) / 0.38) * a;
    const lnd = Math.sin(clamp01(land) * Math.PI) * clamp01(land);
    const yawDelta = CatPose.wrap(leapYaw - pose.root.yaw);

    // Takeoff pitches nose UP, apex levels into athletic stretch, pre-land tips forward to catch!
    const flightPitch = -0.32 * takeoff - 0.14 * a + 0.22 * preLand + 0.11 * lnd;

    pose.root.yaw += yawDelta * a * 0.88;
    pose.root.y += a * 24.0 - lnd * 3.2;
    pose.root.pitch += flightPitch;
    pose.root.squash = clamp(pose.root.squash + 0.18 * a - 0.16 * lnd, 0.76, 1.26);

    pose.pelvis.z -= (5.4 - 1.4 * preLand) * a;
    pose.pelvis.y += 3.4 * a - 2.8 * lnd;

    pose.chest.z += (6.8 + 1.2 * preLand) * a;
    pose.chest.y += 2.6 * a - 4.4 * lnd;

    pose.head.z += 6.2 * a + 1.8 * lnd;
    pose.head.y += 2.0 * a - 3.0 * lnd;
    pose.head.pitch += 0.16 * a - 0.16 * lnd;

    pose.earL.pitch += 0.32 * a - 0.08 * lnd;
    pose.earL.splay += 0.12 * a;
    pose.earR.pitch += 0.32 * a - 0.08 * lnd;
    pose.earR.splay += 0.12 * a;

    // Front paws tuck at takeoff, stretch forward through apex, reach down at pre-land & spread on landing!
    pose.legFL.z += (11.5 + 7.5 * (1 - takeoff)) * a + 5.2 * lnd;
    pose.legFL.y += (11.0 * takeoff + 7.5 * (1 - preLand)) * a;
    pose.legFL.curl = pose.legFL.curl * (1 - a * 0.7) + (0.42 * takeoff + 0.14 * (1 - takeoff)) * a;

    pose.legFR.z += (10.5 + 7.5 * (1 - takeoff)) * a + 5.2 * lnd;
    pose.legFR.y += (11.8 * takeoff + 8.0 * (1 - preLand)) * a;
    pose.legFR.curl = pose.legFR.curl * (1 - a * 0.7) + (0.42 * takeoff + 0.14 * (1 - takeoff)) * a;

    // Hind legs kick fully back on push-off, tuck slightly forward for landing
    pose.legBL.z -= (17.5 - 6.0 * preLand) * a;
    pose.legBL.y += 6.0 * a;
    pose.legBL.curl *= 1 - a * 0.8;

    pose.legBR.z -= (16.5 - 6.0 * preLand) * a;
    pose.legBR.y += 5.5 * a;
    pose.legBR.curl *= 1 - a * 0.8;

    // Tail streams back for aerodynamic balance in flight, flicks up slightly on cushioned landing
    pose.tail.lift = pose.tail.lift * (1 - a * 0.75) + 0.14 * a + 0.24 * lnd;
    pose.tail.wave *= 1 - a * 0.7;
  }

  return pose;
}

// ============================================================================
// 9. DEEP-SLEEP INTERACTION CONTROLLER
//    (Ignore Normal Mouse Move -> Wake via 4 Clicks or Continuous Petting,
//     AND Freely Drag Sleeping Pet to Any Screen / Stage Position!)
// ============================================================================

export const DEEP_SLEEP_WAKE_CLICKS = 4;
export const DEEP_SLEEP_CLICK_WINDOW_MS = 8500;
export const DEEP_SLEEP_DRAG_SLOP_PX = 6;
export const DEEP_SLEEP_PET_DURATION_SEC = 1.2;
export const DEEP_SLEEP_PET_MIN_REVERSALS = 2;
export const DEEP_SLEEP_PET_MIN_PATH_PX = 160;

export type DeepSleepWakeReason = 'clicks' | 'petting' | null;

export interface DeepSleepStepInput {
  /** Whether the pet is currently in deep sleep (ZZZ active). */
  active: boolean;
  /** Frame delta time in seconds. */
  dt: number;
  /** Current monotonic timestamp in ms. */
  nowMs: number;
  /** Initial / fallback pet anchor position when entering deep sleep. */
  petX: number;
  petY: number;
  /** Current raw cursor/pointer position in the same coordinate space as petX/petY. */
  pointerX: number;
  pointerY: number;
  /** Whether primary mouse button (or touch) is currently held down. */
  pointerPressed: boolean;
  /** True on the exact frame a primary click/press happened (covers fast down+up within 1 frame). */
  pointerClick?: boolean;
  /** Current visual pet scale. */
  scale: number;
  /** Viewport bounds for clamping dragged position (<= 0 disables clamping). */
  boundsW?: number;
  boundsH?: number;
}

export interface DeepSleepStepResult {
  /** True while deep sleep lock is actively guarding the pet against normal mouse moves. */
  locked: boolean;
  /** Current anchored pet position (updated live while dragging the sleeping pet). */
  x: number;
  y: number;
  /** Non-null on the exact frame the pet wakes via 4 clicks or continuous petting. */
  wakeReason: DeepSleepWakeReason;
  /** True while the user is actively dragging the deeply sleeping pet. */
  dragging: boolean;
  /** True while the user is hovering the sleeping pet (useful for grab cursor affordance). */
  hoveringPet: boolean;
  /** True on the single frame a poke click (1..3) landed on the sleeping pet. */
  pokeTriggered: boolean;
  /** Current accumulated poke click count (0..4). */
  clickCount: number;
  /** Continuous petting progress toward waking (0..1). */
  petProgress: number;
  /** True while drag, poke stir, drop settle, or petting visual feedback needs smooth high-FPS rendering. */
  animatingFeedback: boolean;
}

/**
 * Manages all interactions during deep sleep (`熟睡状态`):
 * - Normal mouse movement, off-pet clicks, and off-pet drags do NOT wake the pet.
 * - Clicking ON the pet 4 times wakes it up in place (clicks 1..3 give cute drowsy stirs).
 * - Continuously petting (back-and-forth / circular rubbing) ON the pet wakes it happily in place.
 * - Pressing and dragging ON the pet moves the sleeping pet smoothly to ANY position without waking it!
 */
export class DeepSleepInteractionController {
  private active = false;
  private posX = 0;
  private posY = 0;

  private clickCount = 0;
  private lastClickMs = -1e9;
  private pokePulse = 0;
  private pokeSide: 1 | -1 = 1;
  private settlePulse = 0;

  private prevPressed = false;
  private pressPending = false;
  private dragging = false;
  private downX = 0;
  private downY = 0;
  private downMs = 0;
  private grabOffsetX = 0;
  private grabOffsetY = 0;
  private dragLift = 0;
  private dragVelX = 0;
  private dragVelY = 0;

  private petProgress = 0;
  private petActiveTime = 0;
  private petPath = 0;
  private petReversals = 0;
  private petIdleTime = 0;
  private lastPtrX = Number.NaN;
  private lastPtrY = Number.NaN;
  private strokeStartX = Number.NaN;
  private strokeStartY = Number.NaN;
  private lastStrokeUx = 0;
  private lastStrokeUy = 0;
  private hoveringPet = false;
  private feedbackClock = 0;

  reset(): void {
    this.active = false;
    this.clickCount = 0;
    this.lastClickMs = -1e9;
    this.pokePulse = 0;
    this.settlePulse = 0;
    this.prevPressed = false;
    this.pressPending = false;
    this.dragging = false;
    this.dragLift = 0;
    this.dragVelX = 0;
    this.dragVelY = 0;
    this.resetPetting();
    this.hoveringPet = false;
    this.lastPtrX = Number.NaN;
    this.lastPtrY = Number.NaN;
  }

  private resetPetting(): void {
    this.petProgress = 0;
    this.petActiveTime = 0;
    this.petPath = 0;
    this.petReversals = 0;
    this.petIdleTime = 0;
    this.strokeStartX = Number.NaN;
    this.strokeStartY = Number.NaN;
    this.lastStrokeUx = 0;
    this.lastStrokeUy = 0;
  }

  get isLocked(): boolean {
    return this.active;
  }

  get isDragging(): boolean {
    return this.active && this.dragging;
  }

  get isHoveringPet(): boolean {
    return this.active && this.hoveringPet;
  }

  get currentClickCount(): number {
    return this.clickCount;
  }

  get currentPetProgress(): number {
    return this.petProgress;
  }

  get position(): { x: number; y: number } {
    return { x: this.posX, y: this.posY };
  }

  /** Generous elliptical hit-test centered on the sleeping pet's visual body. */
  hitTest(px: number, py: number, scale: number, marginMul = 1.0): boolean {
    const sc = Math.max(0.45, scale || 1);
    const cx = this.posX;
    const cy = this.posY - 14 * sc;
    const rx = Math.max(46, 56 * sc) * marginMul;
    const ry = Math.max(38, 46 * sc) * marginMul;
    const nx = (px - cx) / rx;
    const ny = (py - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }

  private clampPos(x: number, y: number, scale: number, boundsW = 0, boundsH = 0): { x: number; y: number } {
    if (boundsW <= 0 || boundsH <= 0) return { x, y };
    const sc = Math.max(0.45, scale || 1);
    const padX = clamp(24 * sc, 16, Math.max(16, boundsW * 0.25));
    const padTop = clamp(32 * sc, 20, Math.max(20, boundsH * 0.25));
    const padBot = clamp(14 * sc, 10, Math.max(10, boundsH * 0.25));
    return {
      x: clamp(x, padX, Math.max(padX, boundsW - padX)),
      y: clamp(y, padTop, Math.max(padTop, boundsH - padBot)),
    };
  }

  private registerPoke(nowMs: number, px: number): { woke: boolean } {
    if (nowMs - this.lastClickMs > DEEP_SLEEP_CLICK_WINDOW_MS) {
      this.clickCount = 0;
    }
    this.clickCount += 1;
    this.lastClickMs = nowMs;
    this.pokePulse = 1.0;
    this.pokeSide = px >= this.posX ? -1 : 1;
    if (this.clickCount >= DEEP_SLEEP_WAKE_CLICKS) {
      return { woke: true };
    }
    return { woke: false };
  }

  /**
   * Direct DOM-event helper for Playground (`main.ts`) pointerdown.
   * Returns `true` if the press hit the deeply sleeping pet (and should be consumed by sleep drag/poke).
   */
  handlePointerDown(
    x: number,
    y: number,
    nowMs: number,
    scale: number
  ): boolean {
    if (!this.active) return false;
    this.lastPtrX = x;
    this.lastPtrY = y;
    if (!this.hitTest(x, y, scale, 1.05)) {
      return false;
    }
    this.pressPending = true;
    this.dragging = false;
    this.downX = x;
    this.downY = y;
    this.downMs = nowMs;
    this.grabOffsetX = this.posX - x;
    this.grabOffsetY = this.posY - y;
    this.prevPressed = true;
    return true;
  }

  /**
   * Direct DOM-event helper for Playground (`main.ts`) pointerup.
   * Returns `{ consumed, woke, pokeTriggered, dropped }`.
   */
  handlePointerUp(
    x: number,
    y: number,
    nowMs: number
  ): { consumed: boolean; woke: boolean; pokeTriggered: boolean; dropped: boolean } {
    this.prevPressed = false;
    if (!this.active || !this.pressPending) {
      this.pressPending = false;
      this.dragging = false;
      return { consumed: false, woke: false, pokeTriggered: false, dropped: false };
    }
    this.pressPending = false;
    if (this.dragging) {
      this.dragging = false;
      this.settlePulse = 1.0;
      return { consumed: true, woke: false, pokeTriggered: false, dropped: true };
    }
    const heldMs = nowMs - this.downMs;
    const moveDist = Math.hypot(x - this.downX, y - this.downY);
    if (heldMs <= 650 && moveDist <= DEEP_SLEEP_DRAG_SLOP_PX * 3) {
      const { woke } = this.registerPoke(nowMs, x);
      if (woke) {
        this.active = false;
        return { consumed: true, woke: true, pokeTriggered: true, dropped: false };
      }
      return { consumed: true, woke: false, pokeTriggered: true, dropped: false };
    }
    return { consumed: true, woke: false, pokeTriggered: false, dropped: false };
  }

  /**
   * Advances deep-sleep lock, drag-to-any-position, 4-click wake, and continuous petting wake.
   * Safe to call every frame in both OverlayChoreography and Playground!
   */
  step(input: DeepSleepStepInput): DeepSleepStepResult {
    const dt = clamp(input.dt, 0.001, 0.05);
    const {
      active,
      nowMs,
      petX,
      petY,
      pointerX,
      pointerY,
      pointerPressed,
      pointerClick = false,
      scale,
      boundsW = 0,
      boundsH = 0,
    } = input;

    this.feedbackClock += dt;

    if (!active) {
      if (this.active) {
        this.reset();
      }
      this.posX = petX;
      this.posY = petY;
      return {
        locked: false,
        x: petX,
        y: petY,
        wakeReason: null,
        dragging: false,
        hoveringPet: false,
        pokeTriggered: false,
        clickCount: 0,
        petProgress: 0,
        animatingFeedback: false,
      };
    }

    if (!this.active) {
      this.active = true;
      this.posX = petX;
      this.posY = petY;
      this.clickCount = 0;
      this.lastClickMs = -1e9;
      this.pokePulse = 0;
      this.settlePulse = 0;
      this.pressPending = false;
      this.dragging = false;
      this.dragLift = 0;
      this.dragVelX = 0;
      this.dragVelY = 0;
      this.resetPetting();
      this.prevPressed = pointerPressed;
      this.lastPtrX = pointerX;
      this.lastPtrY = pointerY;
    }

    // Expire stale poke counter cleanly after quiet window
    if (this.clickCount > 0 && nowMs - this.lastClickMs > DEEP_SLEEP_CLICK_WINDOW_MS) {
      this.clickCount = 0;
    }

    // Decay transient stir & settle pulses
    if (this.pokePulse > 0) {
      this.pokePulse = Math.max(0, this.pokePulse - dt / 0.34);
    }
    if (this.settlePulse > 0) {
      this.settlePulse = Math.max(0, this.settlePulse - dt / 0.28);
    }

    let wakeReason: DeepSleepWakeReason = null;
    let pokeTriggered = false;

    // 1. Handle primary press / drag / click-release transitions
    const justPressed = pointerPressed && !this.prevPressed;
    const justReleased = !pointerPressed && this.prevPressed;
    const quickOneFrameClick = pointerClick && !pointerPressed && !this.pressPending;

    if (quickOneFrameClick) {
      if (this.hitTest(pointerX, pointerY, scale, 1.05)) {
        pokeTriggered = true;
        const { woke } = this.registerPoke(nowMs, pointerX);
        if (woke) {
          wakeReason = 'clicks';
        }
      }
    } else if (justPressed) {
      if (this.hitTest(pointerX, pointerY, scale, 1.05)) {
        this.pressPending = true;
        this.dragging = false;
        this.downX = pointerX;
        this.downY = pointerY;
        this.downMs = nowMs;
        this.grabOffsetX = this.posX - pointerX;
        this.grabOffsetY = this.posY - pointerY;
      }
    }

    if (this.pressPending && pointerPressed) {
      const moveFromDown = Math.hypot(pointerX - this.downX, pointerY - this.downY);
      if (!this.dragging && moveFromDown >= DEEP_SLEEP_DRAG_SLOP_PX) {
        this.dragging = true;
        this.resetPetting();
      }
      if (this.dragging) {
        const clamped = this.clampPos(
          pointerX + this.grabOffsetX,
          pointerY + this.grabOffsetY,
          scale,
          boundsW,
          boundsH
        );
        const vx = (clamped.x - this.posX) / dt;
        const vy = (clamped.y - this.posY) / dt;
        const vAlpha = 1 - Math.exp(-dt / 0.045);
        this.dragVelX += (clamp(vx, -2400, 2400) - this.dragVelX) * vAlpha;
        this.dragVelY += (clamp(vy, -2400, 2400) - this.dragVelY) * vAlpha;
        this.posX = clamped.x;
        this.posY = clamped.y;
      }
    } else {
      const vDecay = Math.exp(-dt / 0.06);
      this.dragVelX *= vDecay;
      this.dragVelY *= vDecay;
    }

    if (justReleased && this.pressPending) {
      this.pressPending = false;
      if (this.dragging) {
        this.dragging = false;
        this.settlePulse = 1.0;
      } else if (nowMs - this.downMs <= 650) {
        pokeTriggered = true;
        const { woke } = this.registerPoke(nowMs, pointerX);
        if (woke) {
          wakeReason = 'clicks';
        }
      }
    }
    this.prevPressed = pointerPressed;

    // Smooth lift blend while carrying/dragging the sleeping pet
    const liftTarget = this.dragging ? 1 : 0;
    this.dragLift += (liftTarget - this.dragLift) * (1 - Math.exp(-dt / (this.dragging ? 0.055 : 0.075)));
    if (this.dragLift < 0.004) this.dragLift = 0;

    // 2. Continuous petting detection ON the pet (only when not dragging/pressing and not already woken)
    const onPet = this.hitTest(pointerX, pointerY, scale, this.petProgress > 0.05 ? 1.24 : 1.06);
    this.hoveringPet = onPet || this.dragging;

    if (!wakeReason && !this.dragging && !this.pressPending) {
      const hasLast = Number.isFinite(this.lastPtrX) && Number.isFinite(this.lastPtrY);
      const dx = hasLast ? pointerX - this.lastPtrX : 0;
      const dy = hasLast ? pointerY - this.lastPtrY : 0;
      const stepDist = Math.hypot(dx, dy);
      const instSpeed = stepDist / dt;

      if (onPet && stepDist >= 0.7 && instSpeed >= 18 && instSpeed <= 2400) {
        this.petIdleTime = 0;
        this.petPath += stepDist;
        this.petActiveTime += dt;

        if (!Number.isFinite(this.strokeStartX) || !Number.isFinite(this.strokeStartY)) {
          this.strokeStartX = pointerX;
          this.strokeStartY = pointerY;
        } else {
          const sx = pointerX - this.strokeStartX;
          const sy = pointerY - this.strokeStartY;
          const sLen = Math.hypot(sx, sy);
          const minStroke = Math.max(10, 12 * Math.max(0.55, scale));
          if (sLen >= minStroke) {
            const ux = sx / sLen;
            const uy = sy / sLen;
            if (this.lastStrokeUx !== 0 || this.lastStrokeUy !== 0) {
              const dot = ux * this.lastStrokeUx + uy * this.lastStrokeUy;
              if (dot < 0.35) {
                this.petReversals += 1;
                this.lastStrokeUx = ux;
                this.lastStrokeUy = uy;
                this.strokeStartX = pointerX;
                this.strokeStartY = pointerY;
              } else if (sLen >= minStroke * 2.2) {
                this.lastStrokeUx = ux;
                this.lastStrokeUy = uy;
                this.strokeStartX = pointerX;
                this.strokeStartY = pointerY;
              }
            } else {
              this.lastStrokeUx = ux;
              this.lastStrokeUy = uy;
              this.strokeStartX = pointerX;
              this.strokeStartY = pointerY;
            }
          }
        }

        const minPath = DEEP_SLEEP_PET_MIN_PATH_PX * Math.max(0.75, scale);
        const timeNorm = clamp01(this.petActiveTime / DEEP_SLEEP_PET_DURATION_SEC);
        const pathNorm = clamp01(this.petPath / minPath);
        const revNorm = clamp01(this.petReversals / DEEP_SLEEP_PET_MIN_REVERSALS);

        if (this.petReversals === 0) {
          // Single straight pass over the pet gives only a gentle stir and NEVER wakes it!
          const cap = Math.min(0.18, Math.min(timeNorm, pathNorm) * 0.45);
          this.petProgress = Math.max(this.petProgress, cap);
        } else {
          const target = clamp01(timeNorm * 0.45 + pathNorm * 0.35 + revNorm * 0.2);
          this.petProgress = Math.max(this.petProgress, target);
          if (
            this.petReversals >= DEEP_SLEEP_PET_MIN_REVERSALS &&
            this.petActiveTime >= DEEP_SLEEP_PET_DURATION_SEC * 0.85 &&
            this.petPath >= minPath
          ) {
            this.petProgress = 1;
            wakeReason = 'petting';
          }
        }
      } else {
        this.petIdleTime += dt;
        const graceSec = onPet ? 0.45 : 0.25;
        if (!onPet) {
          this.strokeStartX = Number.NaN;
          this.strokeStartY = Number.NaN;
        }
        if (this.petIdleTime > graceSec && this.petProgress > 0) {
          const decayRate = onPet ? 0.42 : 0.68;
          this.petProgress = Math.max(0, this.petProgress - dt * decayRate);
          if (this.petProgress <= 0.01) {
            this.resetPetting();
          }
        }
      }
    }

    this.lastPtrX = pointerX;
    this.lastPtrY = pointerY;

    const outX = this.posX;
    const outY = this.posY;
    const outClickCount = this.clickCount;
    const outPetProgress = this.petProgress;
    const animatingFeedback =
      this.dragging ||
      this.dragLift > 0.01 ||
      this.pokePulse > 0.01 ||
      this.settlePulse > 0.01 ||
      this.petProgress > 0.01;

    if (wakeReason) {
      this.reset();
      this.posX = outX;
      this.posY = outY;
      return {
        locked: false,
        x: outX,
        y: outY,
        wakeReason,
        dragging: false,
        hoveringPet: false,
        pokeTriggered,
        clickCount: outClickCount,
        petProgress: outPetProgress,
        animatingFeedback: true,
      };
    }

    return {
      locked: true,
      x: outX,
      y: outY,
      wakeReason: null,
      dragging: this.dragging,
      hoveringPet: this.hoveringPet,
      pokeTriggered,
      clickCount: outClickCount,
      petProgress: outPetProgress,
      animatingFeedback,
    };
  }

  /**
   * Applies cute drowsy feedback (drag carry lift/sway, drop settle cushion, poke stir,
   * click-3 half-cracked peek, and continuous petting blissful purr/hearts) onto the sleep pose.
   */
  applyPoseFeedback(basePose: CatPoseData, species?: string): CatPoseData {
    if (
      this.dragLift <= 0.005 &&
      this.settlePulse <= 0.005 &&
      this.pokePulse <= 0.005 &&
      this.petProgress <= 0.02
    ) {
      return basePose;
    }

    const pose = clonePose(basePose);
    const crab = isCrabAnimal(species);
    const spider = isSpiderAnimal(species);

    // 1. Gentle sleepy carry lift & drag-velocity sway while moving the sleeping pet
    if (this.dragLift > 0.005) {
      const l = smooth01(this.dragLift);
      pose.root.y += 5.5 * l;
      const sway = clamp(this.dragVelX * 0.00018, -0.14, 0.14) * l;
      pose.root.roll += sway;
      pose.head.roll -= sway * 0.45;
      if (!spider) {
        pose.tail.curlSide += clamp(-this.dragVelX * 0.00055, -0.35, 0.35) * l;
      }
      pose.shadow.scale *= 1 - 0.06 * l;
      pose.shadow.alpha *= 1 - 0.22 * l;
    }

    // 2. Soft cushioned drop settle when released at the new position
    if (this.settlePulse > 0.005) {
      const s = Math.sin(this.settlePulse * Math.PI) * this.settlePulse;
      pose.root.squash = clamp(pose.root.squash + 0.06 * s, 0.84, 1.2);
    }

    // 3. Cute drowsy stir on clicks 1..3 (click 3 gives a brief half-open sleepy eye peek!)
    if (this.pokePulse > 0.005) {
      const stir = Math.sin(this.pokePulse * Math.PI) * this.pokePulse;
      const intensity = 0.65 + 0.2 * Math.min(3, this.clickCount);
      pose.root.squash = clamp(pose.root.squash + 0.05 * stir * intensity, 0.84, 1.22);
      if (!crab) {
        pose.head.roll += this.pokeSide * 10 * DEG * stir * intensity;
        pose.head.y += 1.2 * stir * intensity;
      }
      pose.earL.splay += 24 * DEG * stir * intensity;
      pose.earR.splay += 16 * DEG * stir * intensity;
      if (!spider) {
        pose.tail.curlSide += this.pokeSide * 22 * DEG * stir * intensity;
      }
      if (this.clickCount >= DEEP_SLEEP_WAKE_CLICKS - 1) {
        pose.eyes.open = Math.max(pose.eyes.open, 0.26 * stir);
      }
    }

    // 4. Blissful purr, happy smile, tiny hearts & fading ZZZ while being continuously petted
    if (this.petProgress > 0.02) {
      const p = smooth01(this.petProgress);
      const purrWave = Math.sin(this.feedbackClock * 9.5);
      pose.eyes.happy = Math.max(pose.eyes.happy, 0.78 * p);
      if (!crab) {
        pose.head.roll += purrWave * 7.5 * DEG * p;
        pose.chest.y += 0.7 * (0.5 + 0.5 * purrWave) * p;
      }
      if (!spider) {
        pose.tail.curlSide += Math.sin(this.feedbackClock * 10.5) * 18 * DEG * p;
      }
      pose.fx.purr = Math.max(pose.fx.purr, 0.82 * p);
      pose.fx.hearts = Math.max(pose.fx.hearts, smooth01((this.petProgress - 0.22) / 0.55) * 0.88);
      pose.fx.zzz *= 1 - 0.85 * smooth01((this.petProgress - 0.35) / 0.65);
    }

    return pose;
  }
}


