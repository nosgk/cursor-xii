import {
  CatClips,
  CatPose,
  CatRig,
  getAnimalNameForCoat,
  type CatPoseData,
} from './catRuntime';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth01 = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

function clonePose(pose: CatPoseData): CatPoseData {
  return JSON.parse(JSON.stringify(pose)) as CatPoseData;
}

function mergeKey(
  base: CatPoseData,
  overrides: Record<string, Record<string, number> | null>
): CatPoseData {
  const clean: Record<string, Record<string, number>> = {};
  for (const [k, v] of Object.entries(overrides)) {
    if (v && typeof v === 'object') clean[k] = v;
  }
  return CatPose.merge(clonePose(base), clean);
}

export const LICK_PAW_DURATION = 3.15;
export const EAR_SCRATCH_DURATION = 3.5;

type KeyEntry = [number, CatPoseData, string];

interface GroomKeyTables {
  lickKeys: KeyEntry[];
  scratchKeys: KeyEntry[];
  speechlessKeys: KeyEntry[];
}

let cachedTables: GroomKeyTables | null = null;

function getTables(): GroomKeyTables {
  if (cachedTables) return cachedTables;

  const prevAnimal = CatClips.animal;
  CatClips.animal = 'cat';
  const sit = CatClips.clips.sit.pose(0);
  CatClips.animal = prevAnimal;

  // --- Sitting Paw-Lick (3.15s) adapted from SpaceX-Vision/CatCursor PR #3 ---
  const lickSettle = mergeKey(sit, {
    head: { yaw: 0.38, pitch: 0, roll: 0.12 },
    tail: { side: 2.15, curlSide: -1.9, curlUp: 0.12 },
  });
  const lickPrepare = mergeKey(sit, {
    head: { x: -2, y: 61, z: 10, yaw: 0.24, pitch: 2 * DEG, roll: -1 * DEG },
    legFL: { x: 9.5, y: 20, z: 23, curl: 0.48 },
    legFR: { z: 17 },
    tail: { lift: 8 * DEG, side: 1.95, curlUp: 10 * DEG, curlSide: -1.65 },
    eyes: { open: 1, happy: 0.05 },
  });
  const lickRaised = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 1.5, y: 57, z: 9, yaw: 2 * DEG, pitch: 3 * DEG, roll: 6 * DEG },
    legFL: { x: 1.5, y: 43, z: 30, curl: 0.34 },
    legFR: { z: 16 },
    earL: { pitch: 10 * DEG, splay: 2 * DEG },
    earR: { pitch: 10 * DEG, splay: 2 * DEG },
    tail: { lift: 35 * DEG, side: 2.0, curlUp: 20 * DEG, curlSide: -1.85 },
    eyes: { open: 0.96, happy: 0.05 },
    mouth: { open: 0.08 },
  });
  const lickContact = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 5.5, y: 55.5, z: 10.5, yaw: -1 * DEG, pitch: 8 * DEG, roll: 11 * DEG },
    legFL: { x: 1.5, y: 43, z: 30, curl: 0.34 },
    legFR: { z: 16 },
    earL: { pitch: 15 * DEG, splay: 1 * DEG },
    earR: { pitch: 8 * DEG, splay: 4 * DEG },
    tail: { lift: 38 * DEG, side: 1.82, curlUp: 26 * DEG, curlSide: -2.05 },
    eyes: { open: 0.7, happy: 0.24 },
    mouth: { open: 0.82 },
  });
  const lickAway = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 0, y: 56.5, z: 11, yaw: 4 * DEG, pitch: 4 * DEG, roll: 3 * DEG },
    legFL: { x: 1.5, y: 43, z: 30, curl: 0.34 },
    legFR: { z: 16 },
    earL: { pitch: 9 * DEG, splay: 5 * DEG },
    earR: { pitch: 12 * DEG, splay: 2 * DEG },
    tail: { lift: 38 * DEG, side: 1.82, curlUp: 26 * DEG, curlSide: -2.05 },
    eyes: { open: 0.9, happy: 0.11 },
    mouth: { open: 0.12 },
  });
  const lickLiftedPause = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 0.8, y: 58, z: 10, yaw: 3 * DEG, pitch: 1 * DEG, roll: 4 * DEG },
    legFL: { x: 1.5, y: 43, z: 30, curl: 0.34 },
    legFR: { z: 16 },
    earL: { pitch: 7 * DEG, splay: 3 * DEG },
    earR: { pitch: 14 * DEG, splay: 3 * DEG },
    tail: { lift: 38 * DEG, side: 1.82, curlUp: 26 * DEG, curlSide: -2.05 },
    eyes: { open: 1, happy: 0.04 },
    mouth: { open: 0.02 },
  });
  const lickLower = mergeKey(sit, {
    head: { x: -2, y: 61, z: 10, yaw: 0.29, pitch: 1 * DEG, roll: -1 * DEG },
    legFL: { x: 9.5, y: 17, z: 22, curl: 0.56 },
    legFR: { z: 17 },
    tail: { lift: 7 * DEG, side: 2.08, curlUp: 7 * DEG, curlSide: -1.9 },
    eyes: { open: 1, happy: 0 },
    mouth: { open: 0 },
  });

  const lickKeys: KeyEntry[] = [
    [0.0, lickSettle, 'settle'],
    [0.18, lickPrepare, 'prepare'],
    [0.48, lickRaised, 'raised'],
    [0.61, lickContact, 'lick1'],
    [0.75, lickAway, 'away1'],
    [0.88, lickContact, 'lick2'],
    [1.03, lickAway, 'away2'],
    [1.16, lickContact, 'lick3'],
    [1.31, lickAway, 'away3'],
    [1.52, lickLiftedPause, 'pause'],
    [1.95, lickLower, 'lower'],
    [2.36, lickSettle, 'settleEnd'],
    [LICK_PAW_DURATION, lickSettle, 'done'],
  ];

  // --- Sitting Ear-Scratch (3.5s) adapted from SpaceX-Vision/CatCursor PR #3 ---
  const scratchSettle = mergeKey(sit, {
    head: { yaw: 0.42, pitch: 0, roll: 0.13 },
    tail: { side: 2.15, curlSide: -1.92, curlUp: 0.12 },
    eyes: { open: 1, happy: 0 },
  });
  const scratchListen = mergeKey(sit, {
    head: { x: -2, y: 57, z: 15, yaw: 0.28, pitch: 4 * DEG, roll: -5 * DEG },
    earL: { pitch: 9 * DEG, splay: 11 * DEG },
    earR: { pitch: 4 * DEG, splay: 3 * DEG },
    tail: { side: 2.08, curlSide: -1.86, curlUp: 0.16 },
    eyes: { open: 1, happy: 0.04 },
  });
  const scratchLift = mergeKey(sit, {
    head: { x: -3, y: 54.5, z: 17, yaw: 0.24, pitch: 6 * DEG, roll: -8 * DEG },
    legFL: { x: 28, y: 38, z: 12, curl: 0.5 },
    earL: { pitch: 13 * DEG, splay: 14 * DEG },
    earR: { pitch: 5 * DEG, splay: 3 * DEG },
    tail: { side: 2.02, curlSide: -1.8, curlUp: 0.2 },
    eyes: { open: 1, happy: 0.06 },
  });
  const scratchReach = mergeKey(sit, {
    head: { x: -4, y: 51.5, z: 19, yaw: 0.18, pitch: 8 * DEG, roll: -10 * DEG },
    legFL: { x: 34, y: 53, z: 11, curl: 0.25 },
    earL: { pitch: 24 * DEG, splay: 18 * DEG },
    earR: { pitch: 6 * DEG, splay: 4 * DEG },
    tail: { side: 2, curlSide: -1.78, curlUp: 0.22 },
    eyes: { open: 1, happy: 0.1 },
  });
  const scratchComb = mergeKey(sit, {
    head: { x: -4.5, y: 50.5, z: 20, yaw: 0.15, pitch: 10 * DEG, roll: -11 * DEG },
    legFL: { x: 29, y: 58, z: 12, curl: 0.35 },
    earL: { pitch: 48 * DEG, splay: 22 * DEG },
    earR: { pitch: 5 * DEG, splay: 4 * DEG },
    tail: { side: 1.96, curlSide: -1.82, curlUp: 0.28 },
    eyes: { open: 1, happy: 0.14 },
  });
  const scratchRelease = mergeKey(sit, {
    head: { x: -4, y: 52, z: 19, yaw: 0.2, pitch: 8 * DEG, roll: -10 * DEG },
    legFL: { x: 35, y: 53, z: 11, curl: 0.25 },
    earL: { pitch: -8 * DEG, splay: 8 * DEG },
    earR: { pitch: 6 * DEG, splay: 4 * DEG },
    tail: { side: 2, curlSide: -1.8, curlUp: 0.22 },
    eyes: { open: 1, happy: 0.1 },
  });

  const scratchKeys: KeyEntry[] = [
    [0.0, scratchSettle, 'settle'],
    [0.3, scratchListen, 'listen'],
    [0.75, scratchLift, 'lift'],
    [0.98, scratchReach, 'reach'],
    [1.15, scratchComb, 'comb1'],
    [1.48, scratchRelease, 'release1'],
    [1.78, scratchComb, 'comb2'],
    [2.1, scratchRelease, 'release2'],
    [3.0, scratchSettle, 'lower'],
    [3.15, scratchSettle, 'settleEnd'],
    [EAR_SCRATCH_DURATION, scratchSettle, 'done'],
  ];

  // --- Sustained Speechless Pose adapted from SpaceX-Vision/CatCursor PR #3 ---
  const spSettle = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 0, y: 50, z: 22, yaw: 0.03, pitch: 0, roll: 0 },
    tail: { side: 2.08, curlSide: -1.84, curlUp: 0.12 },
    eyes: { open: 1, happy: 0 },
    mouth: { open: 0 },
  });
  const spFlatten = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 0, y: 50.7, z: 22.4, yaw: 0.02, pitch: -1.5 * DEG, roll: 1.2 * DEG },
    earL: { pitch: 4 * DEG, splay: 10 * DEG },
    earR: { pitch: 4 * DEG, splay: 4 * DEG },
    tail: { side: 2.08, curlSide: -1.82, curlUp: 0.06, wave: 0.01 },
    eyes: { open: 1, happy: 0 },
    mouth: { open: 0 },
  });
  const spDeadpan = mergeKey(sit, {
    root: { yaw: 0 },
    head: { x: 0, y: 50.2, z: 22.5, yaw: 0.015, pitch: -2 * DEG, roll: 1.4 * DEG },
    earL: { pitch: 5 * DEG, splay: 11 * DEG },
    earR: { pitch: 5 * DEG, splay: 4 * DEG },
    tail: { side: 2.08, curlSide: -1.81, curlUp: 0.05, wave: 0.008 },
    eyes: { open: 1, happy: 0 },
    mouth: { open: 0 },
  });

  const speechlessKeys: KeyEntry[] = [
    [0.0, spSettle, 'sit'],
    [0.18, spSettle, 'entering'],
    [0.42, spFlatten, 'flatten'],
    [0.7, spDeadpan, 'deadpan'],
    [2.34, spDeadpan, 'hold'],
  ];

  cachedTables = { lickKeys, scratchKeys, speechlessKeys };
  return cachedTables;
}

export function evalLickPawPose(timeSec: number): CatPoseData {
  const { lickKeys } = getTables();
  const t = Math.max(0, Math.min(LICK_PAW_DURATION, timeSec));
  let idx = 0;
  while (idx < lickKeys.length - 2 && t > lickKeys[idx + 1][0]) idx++;
  const a = lickKeys[idx];
  const b = lickKeys[idx + 1];
  const amount = smooth01((t - a[0]) / Math.max(0.0001, b[0] - a[0]));
  const pose = CatPose.lerp(a[1], b[1], amount);
  const lift = smooth01((t - 0.34) / 0.14);
  const lower = smooth01((t - 1.52) / 0.3);
  const breathing = 1 - lift * (1 - lower);
  const breath = Math.sin((t * TAU) / 1.8) * breathing;
  pose.pelvis.y += breath * 0.16;
  pose.chest.y += breath * 0.2;
  pose.head.y += breath * 0.12;
  pose.tail.wave = 0.035 + 0.02 * Math.sin(t * 4.2);
  pose.tail.phase += t * 1.3;
  return pose;
}

export function evalEarScratchPose(timeSec: number): CatPoseData {
  const { scratchKeys } = getTables();
  const t = Math.max(0, Math.min(EAR_SCRATCH_DURATION, timeSec));
  let idx = 0;
  while (idx < scratchKeys.length - 2 && t > scratchKeys[idx + 1][0]) idx++;
  const a = scratchKeys[idx];
  const b = scratchKeys[idx + 1];
  const progress = clamp01((t - a[0]) / Math.max(0.0001, b[0] - a[0]));
  const amount =
    b[2] === 'lower'
      ? 0.45 * progress + 2.1 * progress * progress - 1.55 * progress * progress * progress
      : smooth01(progress);
  const pose = CatPose.lerp(a[1], b[1], amount);
  const scratch =
    Math.exp(-(((t - 1.15) / 0.08) ** 2)) + Math.exp(-(((t - 1.78) / 0.08) ** 2));
  pose.earL.pitch += scratch * 3 * DEG;
  pose.earL.splay += scratch * 3 * DEG;
  pose.head.roll -= scratch * 0.8 * DEG;
  pose.tail.wave = 0.028 + 0.014 * Math.sin(t * 4.5);
  pose.tail.phase += t * 1.1;
  return pose;
}

export function evalEarScratchSquint(timeSec: number): number {
  const t = Math.max(0, Math.min(EAR_SCRATCH_DURATION, timeSec));
  const close = smooth01((t - 0.86) / 0.1);
  const open = smooth01((t - 2.18) / 0.16);
  return close * (1 - open);
}

export function evalSpeechlessHoldExpression(timeSec: number): number {
  return smooth01((Math.max(0, timeSec) - 0.16) / 0.23);
}

export function evalSpeechlessHoldDots(timeSec: number): [number, number, number] {
  const elapsed = Math.max(0, timeSec) - 0.34;
  if (elapsed < 0) return [0, 0, 0];
  const phase = elapsed % 1.48;
  const fade = 1 - smooth01((phase - 1.04) / 0.25);
  return [
    smooth01((phase - 0.02) / 0.18) * fade,
    smooth01((phase - 0.2) / 0.18) * fade,
    smooth01((phase - 0.38) / 0.18) * fade,
  ];
}

export function evalSpeechlessHoldPose(timeSec: number): CatPoseData {
  const { speechlessKeys } = getTables();
  const t = Math.max(0, timeSec);
  const active = Math.min(0.7, t);
  let idx = 0;
  while (idx < speechlessKeys.length - 2 && active > speechlessKeys[idx + 1][0]) idx++;
  const from = speechlessKeys[idx];
  const to = speechlessKeys[idx + 1];
  const amount = smooth01((active - from[0]) / Math.max(0.0001, to[0] - from[0]));
  const pose = CatPose.lerp(from[1], to[1], amount);
  pose.eyes.open = 1 - evalSpeechlessHoldExpression(t);
  pose.eyes.happy = 0;
  pose.mouth.open = 0;
  pose.tail.wave = 0.008 + 0.006 * Math.sin(t * 2.1);
  pose.tail.phase += t * 0.28;
  return pose;
}

export type GroomKind = 'lickPaw' | 'earScratch';

export interface GroomUpdateResult {
  active: boolean;
  suspendsSleep: boolean;
  pose: CatPoseData | null;
  squintAmount: number;
  kind: GroomKind | null;
}

/**
 * Schedules random sitting grooming animations (`lickPaw` & `earScratch`) during idle wait
 * before sleeping whenever `idleSleepSec >= 5`.
 * Rules (from SpaceX-Vision/CatCursor PR #3):
 * - `< 5s`: never triggers
 * - `5..9s`: 1 random grooming move
 * - `>= 10s`: 1 random grooming move per complete 10-second block
 * - Same grooming animation never repeats more than 2 times consecutively
 * - Smooth 400ms blend back into sit + 350ms settle buffer before `lieDown`
 */
export class IdleGroomScheduler {
  private active: { kind: GroomKind; startedMs: number; baseYaw: number } | null = null;
  private transition: { startedMs: number; from: CatPoseData } | null = null;
  private settleUntilMs = 0;
  private sitStartedMs: number | null = null;
  private planSec: number[] = [];
  private lastKind: GroomKind | null = null;
  private streak = 0;
  private prevState: string | null = null;
  private plannedForSleepSec = -1;

  constructor(private rng: () => number = Math.random) {}

  reset(): void {
    this.active = null;
    this.transition = null;
    this.settleUntilMs = 0;
    this.sitStartedMs = null;
    this.planSec = [];
    this.prevState = null;
    this.plannedForSleepSec = -1;
  }

  cancel(): void {
    this.active = null;
    this.transition = null;
    this.settleUntilMs = 0;
    this.sitStartedMs = null;
    this.planSec = [];
    this.prevState = null;
    this.plannedForSleepSec = -1;
  }

  get isSuspendingSleep(): boolean {
    return this.active !== null || this.transition !== null || this.settleUntilMs > 0;
  }

  private buildPlan(sleepAfterSec: number): number[] {
    const out: number[] = [];
    if (sleepAfterSec < 5) return out;
    const reserve = 3.9;
    if (sleepAfterSec < 10) {
      out.push(this.rng() * Math.max(0, sleepAfterSec - reserve));
      return out;
    }
    for (let block = 0; block + 10 <= sleepAfterSec; block += 10) {
      const latest = Math.min(block + 10, sleepAfterSec) - reserve;
      if (latest >= block) {
        out.push(block + this.rng() * (latest - block));
      }
    }
    out.sort((a, b) => a - b);
    return out;
  }

  pickNextKind(): GroomKind {
    let kind: GroomKind;
    if (this.lastKind && this.streak >= 2) {
      kind = this.lastKind === 'lickPaw' ? 'earScratch' : 'lickPaw';
    } else {
      kind = this.rng() < 0.5 ? 'lickPaw' : 'earScratch';
    }
    if (kind === this.lastKind) {
      this.streak++;
    } else {
      this.lastKind = kind;
      this.streak = 1;
    }
    return kind;
  }

  update(
    nowMs: number,
    state: string,
    basePose: CatPoseData,
    sleepAfterSec: number,
    enabled: boolean,
    interrupted: boolean
  ): GroomUpdateResult {
    if (!enabled || interrupted || sleepAfterSec < 5) {
      if (this.active || this.transition || this.settleUntilMs || this.sitStartedMs !== null) {
        this.cancel();
      }
      this.prevState = state;
      return { active: false, suspendsSleep: false, pose: null, squintAmount: 0, kind: null };
    }

    if (this.active) {
      const dur = this.active.kind === 'lickPaw' ? LICK_PAW_DURATION : EAR_SCRATCH_DURATION;
      const elapsedSec = (nowMs - this.active.startedMs) / 1000;
      if (elapsedSec >= dur) {
        const finalPose =
          this.active.kind === 'lickPaw'
            ? evalLickPawPose(LICK_PAW_DURATION)
            : evalEarScratchPose(EAR_SCRATCH_DURATION);
        finalPose.root.yaw = this.active.baseYaw;
        this.active = null;
        this.transition = { startedMs: nowMs, from: finalPose };
        this.settleUntilMs = nowMs + 750;
      } else {
        const pose =
          this.active.kind === 'lickPaw'
            ? evalLickPawPose(elapsedSec)
            : evalEarScratchPose(elapsedSec);
        pose.root.yaw = this.active.baseYaw;
        const squint = this.active.kind === 'earScratch' ? evalEarScratchSquint(elapsedSec) : 0;
        if (squint > 0.01) {
          pose.eyes.happy = Math.max(pose.eyes.happy, squint * 0.25);
        }
        this.prevState = state;
        return {
          active: true,
          suspendsSleep: true,
          pose,
          squintAmount: squint,
          kind: this.active.kind,
        };
      }
    }

    if (this.transition) {
      const progress = clamp01((nowMs - this.transition.startedMs) / 400);
      const blend = smooth01(progress);
      const blended = CatPose.lerp(this.transition.from, basePose, blend);
      if (progress >= 1) {
        this.transition = null;
      }
      this.prevState = state;
      return {
        active: true,
        suspendsSleep: true,
        pose: blended,
        squintAmount: 0,
        kind: null,
      };
    }

    if (this.settleUntilMs > 0) {
      if (nowMs < this.settleUntilMs) {
        this.prevState = state;
        return { active: false, suspendsSleep: true, pose: null, squintAmount: 0, kind: null };
      }
      this.settleUntilMs = 0;
    }

    if (state !== 'sit') {
      if (this.prevState === 'sit') {
        this.sitStartedMs = null;
        this.planSec = [];
      }
      this.prevState = state;
      return { active: false, suspendsSleep: false, pose: null, squintAmount: 0, kind: null };
    }

    if (this.sitStartedMs === null || this.plannedForSleepSec !== sleepAfterSec) {
      this.sitStartedMs = nowMs;
      this.plannedForSleepSec = sleepAfterSec;
      this.planSec = this.buildPlan(sleepAfterSec);
    }

    const sitElapsedSec = (nowMs - this.sitStartedMs) / 1000;
    if (this.planSec.length > 0 && sitElapsedSec >= this.planSec[0]) {
      this.planSec.shift();
      const kind = this.pickNextKind();
      this.active = { kind, startedMs: nowMs, baseYaw: basePose.root.yaw };
      const pose = kind === 'lickPaw' ? evalLickPawPose(0) : evalEarScratchPose(0);
      pose.root.yaw = basePose.root.yaw;
      this.prevState = state;
      return { active: true, suspendsSleep: true, pose, squintAmount: 0, kind };
    }

    this.prevState = state;
    return { active: false, suspendsSleep: false, pose: null, squintAmount: 0, kind: null };
  }
}

const SPEECHLESS_LAG_LIMIT = 260;
const SPEECHLESS_SPEED_LIMIT = 1400;
const SPEECHLESS_TRIGGER_MS = 2000;
const SPEECHLESS_STOP_SPEED = 80;
const SPEECHLESS_STOP_MS = 250;
const SPEECHLESS_BLEND_MS = 400;

const SPEECHLESS_INTERRUPT_STATES = new Set([
  'purr360',
  'spinFall',
  'roll',
  'meow',
  'stretch',
  'loading',
  'pawLeft',
  'pawRight',
  'pawBoth',
]);

export interface SpeechlessFrame {
  active: boolean;
  pose: CatPoseData | null;
  eyes: number;
  dots: [number, number, number] | null;
}

/**
 * Sustained "Speechless" (`无语 ···`) state adapted from SpaceX-Vision/CatCursor PR #3:
 * Triggers when pointer speed > 1400 px/s and pet lag > 260 px continuously for 2 seconds.
 * Smoothly sits down with flat horizontal eyes and pulsing `···` ellipsis dots, and exits smoothly
 * 250ms after the pointer stops or immediately on click/scroll/drag/shake.
 */
export class SpeechlessTracker {
  private samples: { x: number; y: number; t: number }[] = [];
  private failedSinceMs: number | null = null;
  private state: {
    startedMs: number;
    fromPose: CatPoseData;
    lastPose: CatPoseData | null;
    exiting: boolean;
    exitStartedMs: number;
    exitFromPose: CatPoseData | null;
    stopSinceMs: number | null;
    yaw: number;
  } | null = null;

  reset(): void {
    this.samples.length = 0;
    this.failedSinceMs = null;
    this.state = null;
  }

  get isActive(): boolean {
    return this.state !== null;
  }

  recordPointer(x: number, y: number, nowMs: number): void {
    const prev = this.samples[this.samples.length - 1];
    if (!prev || prev.x !== x || prev.y !== y) {
      this.samples.push({ x, y, t: nowMs });
    }
    while (this.samples.length > 2 && nowMs - this.samples[0].t > 220) {
      this.samples.shift();
    }
  }

  pointerSpeedAt(nowMs: number): number {
    while (this.samples.length > 2 && nowMs - this.samples[0].t > 220) {
      this.samples.shift();
    }
    if (this.samples.length < 2 || nowMs - this.samples[this.samples.length - 1].t > 120) {
      return 0;
    }
    let path = 0;
    for (let i = 1; i < this.samples.length; i++) {
      path += Math.hypot(this.samples[i].x - this.samples[i - 1].x, this.samples[i].y - this.samples[i - 1].y);
    }
    const durMs = this.samples[this.samples.length - 1].t - this.samples[0].t;
    return durMs > 16 ? path / (durMs / 1000) : 0;
  }

  requestExit(nowMs: number): void {
    if (!this.state || this.state.exiting) return;
    this.state.exiting = true;
    this.state.exitStartedMs = nowMs;
    this.state.exitFromPose = clonePose(this.state.lastPose ?? this.state.fromPose);
    this.failedSinceMs = null;
  }

  update(
    nowMs: number,
    pointerX: number,
    pointerY: number,
    petX: number,
    petY: number,
    petState: string,
    basePose: CatPoseData,
    opts: { enabled: boolean; dragging: boolean; interrupted: boolean }
  ): SpeechlessFrame {
    if (!opts.enabled) {
      if (this.state || this.failedSinceMs !== null) this.reset();
      return { active: false, pose: null, eyes: 0, dots: null };
    }

    const speed = this.pointerSpeedAt(nowMs);
    if (!this.state) {
      const lag = Math.hypot(pointerX - petX, pointerY - petY);
      const cannotCatch =
        !opts.dragging &&
        !opts.interrupted &&
        !SPEECHLESS_INTERRUPT_STATES.has(petState) &&
        speed > SPEECHLESS_SPEED_LIMIT &&
        lag > SPEECHLESS_LAG_LIMIT;
      if (!cannotCatch) {
        this.failedSinceMs = null;
        return { active: false, pose: null, eyes: 0, dots: null };
      }
      if (this.failedSinceMs === null) {
        this.failedSinceMs = nowMs;
      }
      if (nowMs - this.failedSinceMs >= SPEECHLESS_TRIGGER_MS) {
        this.state = {
          startedMs: nowMs,
          fromPose: clonePose(basePose),
          lastPose: null,
          exiting: false,
          exitStartedMs: 0,
          exitFromPose: null,
          stopSinceMs: null,
          yaw: 0,
        };
        this.failedSinceMs = null;
      } else {
        return { active: false, pose: null, eyes: 0, dots: null };
      }
    }

    const st = this.state;
    if (st.exiting) {
      if (nowMs - st.exitStartedMs >= SPEECHLESS_BLEND_MS) {
        this.state = null;
        return { active: false, pose: null, eyes: 0, dots: null };
      }
    } else if (opts.dragging || opts.interrupted || SPEECHLESS_INTERRUPT_STATES.has(petState)) {
      this.requestExit(nowMs);
    } else if (speed < SPEECHLESS_STOP_SPEED) {
      if (st.stopSinceMs === null) st.stopSinceMs = nowMs;
      if (nowMs - st.stopSinceMs >= SPEECHLESS_STOP_MS) {
        this.requestExit(nowMs);
      }
    } else {
      st.stopSinceMs = null;
    }

    const elapsedSec = (nowMs - st.startedMs) / 1000;
    const target = evalSpeechlessHoldPose(elapsedSec);
    const enter = smooth01((nowMs - st.startedMs) / SPEECHLESS_BLEND_MS);
    let pose = CatPose.lerp(st.fromPose, target, enter);
    let eyes = evalSpeechlessHoldExpression(elapsedSec);
    let dots = evalSpeechlessHoldDots(elapsedSec);

    if (st.exiting && st.exitFromPose) {
      const exit = smooth01((nowMs - st.exitStartedMs) / SPEECHLESS_BLEND_MS);
      pose = CatPose.lerp(st.exitFromPose, basePose, exit);
      eyes *= 1 - exit;
      dots = [dots[0] * (1 - exit), dots[1] * (1 - exit), dots[2] * (1 - exit)];
    }

    st.lastPose = pose;
    return { active: true, pose, eyes, dots };
  }
}

function projectHeadEyePoint(
  rig: ReturnType<typeof CatRig.solve>,
  skull: number[],
  azimuth: number,
  elevation: number
): { x: number; y: number } {
  const sinAz = Math.sin(azimuth);
  const cosAz = Math.cos(azimuth);
  const cosEl = Math.cos(elevation);
  const sinEl = Math.sin(elevation);
  const h = sinAz * cosEl;
  const p = sinEl;
  const t = cosAz * cosEl;
  const s = 1 / Math.hypot(h / skull[0], p / skull[1], t / skull[2]);
  const hp = rig._.hp as ((x: number, y: number, z: number) => { x: number; y: number; z: number }) | undefined;
  if (!hp) return CatRig.project(rig.head);
  const pt = hp(h * s, p * s, t * s);
  return CatRig.project(pt);
}

/**
 * Draws the deadpan horizontal eyes (`— —`) and pulsing white-outlined black `···` ellipsis dots
 * above the pet's head when in the sustained Speechless state.
 */
export function drawSpeechlessOverlay(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  petX: number,
  petY: number,
  scale: number,
  eyeAmount: number,
  dots: [number, number, number] | null,
  nowMs: number,
  coatKey: string
): void {
  const expression = clamp01(eyeAmount);
  const hasDots = Boolean(dots && dots.some((d) => d > 0.01));
  if (expression <= 0.01 && !hasDots) return;

  const rig = CatRig.solve(pose);
  const animal = getAnimalNameForCoat(coatKey);
  const dim = CatRig.ANIMALS[animal]?.dim ?? CatRig.DIM;
  const skull = (dim.skull as number[]) ?? [26, 20, 21.5];
  const eyeAz = typeof dim.eyeAz === 'number' ? dim.eyeAz : 0.485;
  const eyeEl = typeof dim.eyeEl === 'number' ? dim.eyeEl : 0.12;
  const coat = CatRig.COATS[coatKey] ?? CatRig.COATS.black;

  if (expression > 0.01 && coat) {
    const maskSmooth = smooth01((expression - 0.52) / 0.2);
    const lineSmooth = smooth01((expression - 0.68) / 0.22);
    const prevAlpha = ctx.globalAlpha;
    ctx.save();
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const center = projectHeadEyePoint(rig, skull, side * eyeAz, eyeEl);
      const cx = petX + center.x * scale;
      const cy = petY + center.y * scale;
      if (maskSmooth > 0.01) {
        ctx.globalAlpha = prevAlpha * maskSmooth;
        ctx.fillStyle = coat.fur;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 7.0 * scale, 4.1 * scale, 0, 0, TAU);
        ctx.fill();
      }
      if (lineSmooth > 0.01) {
        ctx.globalAlpha = prevAlpha * lineSmooth;
        ctx.strokeStyle = coat.lid;
        ctx.lineWidth = Math.max(1.2, 1.65 * scale);
        ctx.beginPath();
        ctx.moveTo(cx - 5.15 * scale * lineSmooth, cy);
        ctx.lineTo(cx + 5.15 * scale * lineSmooth, cy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  if (hasDots && dots) {
    const head = CatRig.project(rig.head);
    const centerX = petX + (head.x + 22.7) * scale;
    const centerY = petY + (head.y - 44) * scale;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const amount = clamp01(dots[i]);
      if (amount <= 0.01) continue;
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.0056 - i * 0.9);
      const radius = 2.33 * scale * amount * (1 + 0.045 * pulse);
      const x = centerX + (i - 1) * 7.67 * scale;
      const y = centerY - 0.27 * scale * pulse * amount;
      ctx.fillStyle = '#050505';
      ctx.strokeStyle = '#F7F7F3';
      ctx.lineWidth = Math.max(0.9, 1.07 * scale);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Draws an ipsilateral closed-eye wink mask over the paw-side eye during ear-scratching
 * so the cat keeps one eye open while blissfully squinting the scratched-ear side.
 */
export function drawEarScratchWink(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  petX: number,
  petY: number,
  scale: number,
  squintAmount: number,
  coatKey: string
): void {
  const amt = clamp01(squintAmount);
  if (amt <= 0.05) return;
  const rig = CatRig.solve(pose);
  const animal = getAnimalNameForCoat(coatKey);
  const dim = CatRig.ANIMALS[animal]?.dim ?? CatRig.DIM;
  const skull = (dim.skull as number[]) ?? [26, 20, 21.5];
  const eyeAz = typeof dim.eyeAz === 'number' ? dim.eyeAz : 0.485;
  const eyeEl = typeof dim.eyeEl === 'number' ? dim.eyeEl : 0.12;
  const coat = CatRig.COATS[coatKey] ?? CatRig.COATS.black;
  if (!coat) return;

  // legFL is on side +1; wink that same eye gently with a happy curved lid
  const center = projectHeadEyePoint(rig, skull, eyeAz, eyeEl);
  const cx = petX + center.x * scale;
  const cy = petY + center.y * scale;
  const prevAlpha = ctx.globalAlpha;

  ctx.save();
  ctx.globalAlpha = prevAlpha * amt;
  ctx.fillStyle = coat.fur;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 6.8 * scale, 4.4 * scale, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = coat.lid;
  ctx.lineWidth = Math.max(1.2, 1.6 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy + 1.8 * scale, 4.6 * scale, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();
}
