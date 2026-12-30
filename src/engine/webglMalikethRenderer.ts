/**
 * Crisp 2x-SSAA WebGL2 MRT Skeletal Renderer for Maliketh (玛利喀斯).
 *
 * Built from `b008b10`'s beloved canine-anatomy silhouette with hardware 24-bit Z-buffer:
 *  - Proud, upright athletic wolf-hound stance (taller pelvis & upright digitigrade Z-hindlegs,
 *    NEVER crouched/sprawled, while still grounding naturally on sit/sleep/lieDown/roll)
 *  - Classic canine wolf head & prominent snout with sculpted gothic crown gable + smooth
 *    flush world-space gothic kite V-hood visor + elongated gold-trimmed cheek guards + rosy blush
 *    (NO protruding black ear flaps, clean ear-free spiky lion-wolf silhouette)
 *  - Flush procedural GPU `fwidth()` skin-texture armor on torso, limbs, and tied-plume tail
 *  - Unified fluffy white lion-wolf cloud mane (`PID_MANE = 8`) with ZERO internal spiderweb lines
 *  - Living secondary motion (organic chest breathing, stride spine undulation, real-time damped
 *    spring inertia on mane/tail/head, gentle head micro-motion, traveling tail wag wave, paw flex)
 */

import type { CatPoseData, CatSkeleton } from './catcursor/catcursor.d.ts';
import type { Rig3DModelSpec, Rig3DStateTag, SdfRigSpec } from './rig3dSchema';
import type { SdfDrawOptions, SdfExternalFxHooks } from './sdfRigRenderer';
import {
  COS_E,
  hexToRgb01,
  sharedWebGLPetEngine,
  SIN_E,
  v3Add,
  v3AddScaled,
  v3Cross,
  v3Dot,
  v3Len,
  v3Lerp,
  v3Mul,
  v3Nrm,
  v3RotAxis,
  v3Sub,
  type EllipticalFrame,
  type MatDef,
  type SkinPalette,
  type Vec3,
  type Vec4,
  type WebGLPetEngine,
} from './webglPetCore';

const TAU = Math.PI * 2;
const PI = Math.PI;
const LX = 0.34;
const LZ = 0.13;
const LH = 34;
const VIEW_HEAD = 0.8;
const HEAD_BOOST = 1.0; // Exact b008b10 chibi canine head scale (no oversized inflation!)
const EFF_HEAD_SCALE = VIEW_HEAD * HEAD_BOOST;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number, a: number, b: number) => {
  const t = clamp((v - a) / Math.max(1e-6, b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

interface V3Obj {
  x: number;
  y: number;
  z: number;
}

const toTup = (v: V3Obj): Vec3 => [v.x, v.y, v.z];
const toObj = (v: Vec3): V3Obj => ({ x: v[0], y: v[1], z: v[2] });

const bez3 = (a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 => {
  const u = 1 - t;
  const p = u * u;
  const q = 2 * u * t;
  const r = t * t;
  return [
    a[0] * p + b[0] * q + c[0] * r,
    a[1] * p + b[1] * q + c[1] * r,
    a[2] * p + b[2] * q + c[2] * r,
  ];
};

function orthoFrame(zDir: Vec3, upHint: Vec3 = [0, 1, 0]): { x: Vec3; y: Vec3; z: Vec3 } {
  const z = v3Nrm(zDir, [0, 0, 1]);
  let y = v3AddScaled(upHint, z, -v3Dot(upHint, z));
  if (v3Len(y) < 1e-4) {
    const alt: Vec3 = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    y = v3AddScaled(alt, z, -v3Dot(alt, z));
  }
  y = v3Nrm(y, [0, 1, 0]);
  const x = v3Nrm(v3Cross(y, z), [1, 0, 0]);
  return { x, y, z };
}

function solve2BoneIK(origin: Vec3, target: Vec3, l1: number, l2: number, pole: Vec3): Vec3 {
  const d = v3Sub(target, origin);
  const L = v3Len(d);
  const n = v3Nrm(d, [0, -1, 0]);
  let s1 = l1;
  let s2 = l2;
  const maxReach = (s1 + s2) * 0.985;
  if (L > maxReach) {
    const sc = L / maxReach;
    s1 *= sc;
    s2 *= sc;
  }
  const Lc = Math.max(L, Math.abs(s1 - s2) + 0.35);
  let p = v3AddScaled(pole, n, -v3Dot(pole, n));
  if (v3Len(p) < 0.05) p = v3AddScaled([0, 1, 0], n, -n[1]);
  p = v3Nrm(p, [0, 1, 0]);
  const a = clamp((s1 * s1 - s2 * s2 + Lc * Lc) / (2 * Lc), -s1, s1);
  const h = Math.sqrt(Math.max(0, s1 * s1 - a * a));
  return v3AddScaled(v3AddScaled(origin, n, a), p, h);
}

function project2D(p: Vec3): { x: number; y: number; depth: number } {
  return {
    x: p[0],
    y: p[2] * SIN_E - p[1] * COS_E,
    depth: p[2] * COS_E + p[1] * SIN_E,
  };
}

function wrapAngleDelta(a: number, b: number): number {
  let d = a - b;
  while (d > PI) d -= TAU;
  while (d < -PI) d += TAU;
  return d;
}

// ==================== Real-Time Damped Spring Secondary Motion (Per-Canvas Isolated!) ====================

export interface MalikethMouthTargets {
  jawTarget: number;
  tongueDesire: number;
  isHowl: boolean;
  fangFactor: number;
}

/**
 * Pure two-stage mouth & tongue intent solver for Maliketh:
 * - Never shows a floating tongue under a closed mouth.
 * - Distinguishes fierce howling (`meow`) from warm joyful open-mouth panting (`sit`/`purr360`/petting).
 * - Guarantees the lower jaw opens FIRST before the tongue slides out, and the tongue retracts
 *   cleanly BEFORE the jaw closes.
 */
export function computeMalikethMouthTargets(
  pose: CatPoseData,
  stateTag: Rig3DStateTag
): MalikethMouthTargets {
  const rawOpen = clamp(pose.mouth?.open || 0, 0, 1.15);
  const happy = clamp(pose.eyes?.happy || 0, 0, 1);
  const purr = clamp(pose.fx?.purr || 0, 0, 1);
  const hearts = clamp(pose.fx?.hearts || 0, 0, 1);
  const meowFx = clamp(pose.fx?.meow || 0, 0, 1);

  const isRestClosed =
    stateTag === 'sleep' ||
    stateTag === 'lieDown' ||
    stateTag === 'roll' ||
    stateTag === 'spinFall';

  const joySignal = clamp(Math.max(happy, purr * 0.94, hearts * 0.94), 0, 1);
  const isHowl =
    meowFx > 0.08 ||
    (stateTag === 'meow' && joySignal < 0.25);

  if (isRestClosed && rawOpen < 0.35 && meowFx <= 0.05) {
    return { jawTarget: 0, tongueDesire: 0, isHowl: false, fangFactor: 0 };
  }

  if (isHowl) {
    const jawTarget = clamp(Math.max(rawOpen, meowFx * 0.92), 0, 1.05);
    return {
      jawTarget,
      tongueDesire: 0,
      isHowl: true,
      fangFactor: smooth(jawTarget, 0.22, 0.62),
    };
  }

  const joyOpen = smooth(joySignal, 0.22, 0.72) * 0.54;
  const jawTarget = clamp(Math.max(rawOpen, joyOpen), 0, 1.0);
  const pantDesire = smooth(rawOpen, 0.24, 0.72) * 0.84;
  const joyTongueDesire =
    smooth(Math.max(joySignal, stateTag === 'purr360' ? 0.78 : 0), 0.28, 0.76) * 0.96;
  const tongueDesire = clamp(Math.max(joyTongueDesire, pantDesire), 0, 1);
  // Subtle friendly upper canine hint when smiling wide, full fangs reserved for howling
  const fangFactor = smooth(jawTarget, 0.38, 0.86) * 0.45;
  return { jawTarget, tongueDesire, isHowl: false, fangFactor };
}

/**
 * Computes the jaw-gated tongue extension ratio so the tongue ONLY glides out once the jaw has opened
 * past the clearance threshold (`jawOpen > 0.18`), and retracts cleanly before the jaw closes.
 */
export function gateTongueByJaw(jawOpen: number, tongueDesire: number): number {
  const jawGate = smooth(jawOpen, 0.18, 0.48);
  return clamp(tongueDesire * jawGate, 0, 1);
}

interface LiveSpringState {
  lastMs: number;
  lastYaw: number;
  lastChestY: number;
  lastX: number;
  lastY: number;
  turnDrag: number;
  bounceDrag: number;
  speedDrag: number;
  // C1-continuous integrated phases (ZERO violent jumps when switching idle/walk/run/sit!)
  breathPhase: number;
  wagPhase: number;
  manePhase: number;
  microPhase: number;
  pantPhase: number;
  emberLevel: number;
  // Two-stage smooth mouth & tongue springs (jaw opens first -> tongue glides out -> tongue retracts -> jaw closes)
  jawOpen: number;
  tongueOut: number;
  timeSec: number;
}

interface LivingMotion {
  breath: number;
  breathLag: number;
  wagRad: number;
  maneRad: number;
  turnDrag: number;
  bounceDrag: number;
  speedDrag: number;
  headRollAdd: number;
  headPitchAdd: number;
  headYawAdd: number;
  weightShift: number;
  jawBreath: number;
  jawOpen: number;
  tongueOut: number;
  pantRad: number;
  isHowl: boolean;
  fangFactor: number;
  ember: number;
  timeSec: number;
}

const liveDynamicsMap = new WeakMap<CanvasRenderingContext2D, LiveSpringState>();

function sampleLivingMotion(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  stateTag: Rig3DStateTag,
  opts: SdfDrawOptions
): LivingMotion {
  const isDeterministic = opts.phase != null;
  const isSleep = stateTag === 'sleep' || stateTag === 'lieDown';
  const isRun = stateTag === 'run';
  const isWalk = stateTag === 'walk';
  const isRoll = stateTag === 'roll';
  const isSit = stateTag === 'sit' || stateTag === 'loading';
  const isExcited =
    stateTag === 'purr360' ||
    stateTag === 'pawLeft' ||
    stateTag === 'pawRight' ||
    stateTag === 'pawBoth' ||
    stateTag === 'meow';

  const mouthTargets = computeMalikethMouthTargets(pose, stateTag);

  let breathRad: number;
  let wagRad: number;
  let maneRad: number;
  let microRad: number;
  let pantRad: number;
  let turnDrag = 0;
  let bounceDrag = 0;
  let speedDrag = isRun ? 0.65 : isWalk ? 0.25 : 0;
  let ember = isExcited ? 0.92 : isRun ? 0.72 : isSleep ? 0.16 : 0.34;
  let jawOpen = mouthTargets.jawTarget;
  let tongueOut = gateTongueByJaw(jawOpen, mouthTargets.tongueDesire);
  let timeSec = 0;

  if (isDeterministic) {
    const ph = opts.phase || 0;
    breathRad = ph * TAU * (isSleep ? 1 : 2);
    wagRad = ph * TAU * (isExcited ? 2 : 1);
    maneRad = ph * TAU * (isRun || isWalk ? 2 : 1);
    microRad = ph * TAU;
    pantRad = ph * TAU * 4;
    bounceDrag = isRun ? Math.sin(ph * TAU * 2 - 0.6) * 0.22 : isWalk ? Math.sin(ph * TAU * 2 - 0.5) * 0.12 : 0;
    timeSec = ph * 2.0;
  } else {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const ox = opts.x || 0;
    const oy = opts.y || 0;
    const yaw = pose.root.yaw || 0;
    const chestY = (pose.chest?.y || 28) + (pose.root?.y || 0);

    const breathHz = isSleep ? 0.24 : isRun ? 0.92 : isExcited ? 0.68 : 0.40;
    const wagHz = isExcited ? 1.75 : isSit ? 0.82 : isRun ? 1.35 : isWalk ? 1.0 : isSleep ? 0.22 : 0.58;
    const maneHz = isRun ? 1.65 : isWalk ? 1.1 : 0.58;
    const targetEmber = isExcited ? 0.96 : isRun ? 0.76 : isSleep ? 0.16 : 0.34;

    let st = liveDynamicsMap.get(ctx);
    if (!st || nowMs - st.lastMs > 450) {
      const initJaw = mouthTargets.jawTarget;
      st = {
        lastMs: nowMs,
        lastYaw: yaw,
        lastChestY: chestY,
        lastX: ox,
        lastY: oy,
        turnDrag: 0,
        bounceDrag: 0,
        speedDrag: isRun ? 0.6 : isWalk ? 0.24 : 0,
        breathPhase: 0,
        wagPhase: 0,
        manePhase: 0,
        microPhase: 0,
        pantPhase: 0,
        emberLevel: targetEmber,
        jawOpen: initJaw,
        tongueOut: gateTongueByJaw(initJaw, mouthTargets.tongueDesire),
        timeSec: 0,
      };
      liveDynamicsMap.set(ctx, st);
    } else {
      const dt = clamp((nowMs - st.lastMs) * 0.001, 0.002, 0.045);
      // Clamp extreme single-frame yaw flips so turns never whip the head/mane/tail violently!
      const rawDYaw = wrapAngleDelta(yaw, st.lastYaw);
      const yawVel = clamp(rawDYaw / dt, -3.4, 3.4);
      const chestVel = clamp((chestY - st.lastChestY) / dt, -65, 65);
      const movePx = Math.hypot(ox - st.lastX, oy - st.lastY) / Math.max(0.3, opts.scale || 1);

      const targetTurn = clamp(-yawVel * 0.065, -0.32, 0.32);
      const targetBounce = clamp(-chestVel * 0.0024, -0.22, 0.22);
      const targetSpeed = clamp((movePx / dt) * 0.002 + (isRun ? 0.55 : isWalk ? 0.20 : 0), 0, 0.8);

      const kTurn = 1 - Math.exp(-5.0 * dt);
      const kBounce = 1 - Math.exp(-5.4 * dt);
      const kSpeed = 1 - Math.exp(-4.8 * dt);
      const kEmber = 1 - Math.exp(-4.5 * dt);
      st.turnDrag += (targetTurn - st.turnDrag) * kTurn;
      st.bounceDrag += (targetBounce - st.bounceDrag) * kBounce;
      st.speedDrag += (targetSpeed - st.speedDrag) * kSpeed;
      st.emberLevel += (targetEmber - st.emberLevel) * kEmber;

      // Two-stage asymmetric mouth & tongue springs:
      // 1) Jaw hinges open smoothly; closes slightly more gradually so tongue always tucks in first!
      const jawTau = mouthTargets.jawTarget > st.jawOpen ? 0.082 : 0.11;
      // Hold jaw gently propped while tongue is still retracting so teeth never clip through tongue!
      const effectiveJawTarget = Math.max(mouthTargets.jawTarget, st.tongueOut * 0.34);
      st.jawOpen += (effectiveJawTarget - st.jawOpen) * (1 - Math.exp(-dt / jawTau));
      if (st.jawOpen < 0.004 && effectiveJawTarget === 0) st.jawOpen = 0;

      // 2) Tongue slides smoothly out ONLY after jaw opens past clearance, and retracts promptly!
      const gatedTongueTarget = gateTongueByJaw(st.jawOpen, mouthTargets.tongueDesire);
      const tongueTau = gatedTongueTarget > st.tongueOut ? 0.095 : 0.048;
      st.tongueOut += (gatedTongueTarget - st.tongueOut) * (1 - Math.exp(-dt / tongueTau));
      st.tongueOut = Math.min(st.tongueOut, smooth(st.jawOpen, 0.14, 0.44));
      if (st.tongueOut < 0.004 && gatedTongueTarget === 0) st.tongueOut = 0;

      // C1 continuous phase integration (100% glitch-free transitions!)
      const pantHz = st.tongueOut > 0.06 ? mix(2.3, 3.4, st.tongueOut) : 1.4;
      st.breathPhase = (st.breathPhase + dt * TAU * breathHz) % (TAU * 64);
      st.wagPhase = (st.wagPhase + dt * TAU * wagHz) % (TAU * 64);
      st.manePhase = (st.manePhase + dt * TAU * maneHz) % (TAU * 64);
      st.microPhase = (st.microPhase + dt * TAU * 0.30) % (TAU * 64);
      st.pantPhase = (st.pantPhase + dt * TAU * pantHz) % (TAU * 64);
      st.timeSec += dt;

      st.lastMs = nowMs;
      st.lastYaw = yaw;
      st.lastChestY = chestY;
      st.lastX = ox;
      st.lastY = oy;
    }

    turnDrag = st.turnDrag;
    bounceDrag = st.bounceDrag;
    speedDrag = st.speedDrag;
    breathRad = st.breathPhase;
    wagRad = st.wagPhase;
    maneRad = st.manePhase;
    microRad = st.microPhase;
    pantRad = st.pantPhase;
    ember = st.emberLevel;
    jawOpen = st.jawOpen;
    tongueOut = st.tongueOut;
    timeSec = st.timeSec;
  }

  const breath = Math.sin(breathRad);
  const breathLag = Math.sin(breathRad - 0.55);

  // Keep head & torso steady while walking/running (no bobblehead wobble!), lively micro-motion when calm
  const isLocomoting = isWalk || isRun;
  const calm = isRoll || isSleep || stateTag === 'spinFall' ? 0 : isLocomoting ? 0.06 : 0.65;
  const headRollAdd = calm * (0.02 * Math.sin(microRad * 0.75) + turnDrag * 0.024);
  const headPitchAdd = calm * (0.015 * breathLag - bounceDrag * 0.02);
  const headYawAdd = calm * (0.024 * Math.sin(microRad * 0.52 + 1.1) - turnDrag * 0.032);
  const weightShift = isLocomoting ? 0 : calm * (isSit ? 0.22 : 0.36) * Math.sin(breathRad * 0.5 + 0.3);
  const jawBreath =
    isSleep || isRoll || jawOpen > 0.12
      ? 0
      : (0.5 + 0.5 * breath) * (isSit || isExcited ? 0.032 : 0.012);

  return {
    breath,
    breathLag,
    wagRad,
    maneRad,
    turnDrag,
    bounceDrag,
    speedDrag,
    headRollAdd,
    headPitchAdd,
    headYawAdd,
    weightShift,
    jawBreath,
    jawOpen,
    tongueOut,
    pantRad,
    isHowl: mouthTargets.isHowl,
    fangFactor: mouthTargets.fangFactor,
    ember,
    timeSec,
  };
}

// ==================== Part IDs for MRT Comic Outlines & Unified Mane Fusion ====================

const PID_HEAD = 1;
const PID_BODY = 2;
const PID_LEGFL = 3;
const PID_LEGFR = 4;
const PID_LEGBL = 5;
const PID_LEGBR = 6;
const PID_TAIL = 7;
const PID_MANE = 8; // ONE single unified ID so all mane plumes fuse into one fluffy white cloud!
const PID_EARL = 9;
const PID_EARR = 10;

interface SkInternal {
  F: {
    dir: (v: V3Obj) => V3Obj;
    vec: (v: V3Obj) => V3Obj;
    pt: (v: V3Obj) => V3Obj;
  };
  back: V3Obj;
  up: number;
}

interface WolfFrontLeg {
  side: number;
  scapula: Vec3;
  shoulder: Vec3;
  elbow: Vec3;
  wrist: Vec3;
  paw: Vec3;
  foot: Vec3;
  toe: Vec3;
  dir: Vec3;
  pawLift: number;
  rScap: number;
  rShld: number;
  rElb: number;
  rWri: number;
}

interface WolfHindLeg {
  side: number;
  hip: Vec3;
  stifle: Vec3;
  hock: Vec3;
  paw: Vec3;
  foot: Vec3;
  toe: Vec3;
  dir: Vec3;
  pawLift: number;
  rHip: number;
  rStifle: number;
  rHock: number;
  rAnkle: number;
}

interface WolfAnatomy {
  pelvis: Vec3;
  lumbar: Vec3;
  chest: Vec3;
  withers: Vec3;
  neckMid: Vec3;
  occiput: Vec3;
  head: Vec3;
  axX: Vec3;
  axY: Vec3;
  axZ: Vec3;
  hx: Vec3;
  hy: Vec3;
  hz: Vec3;
  hp: (x: number, y: number, z: number) => Vec3;
  torsoFrame: { x: Vec3; y: Vec3; z: Vec3 };
  spineFrame: { x: Vec3; y: Vec3; z: Vec3 };
  F: SkInternal['F'];
  up: number;
  floor: number;
  isRoll: boolean;
  isSleep: boolean;
  activeCanine: number;
  jawAngle: number;
  motion: LivingMotion;
  frontL: WolfFrontLeg;
  frontR: WolfFrontLeg;
  hindL: WolfHindLeg;
  hindR: WolfHindLeg;
  tailPts: Vec3[];
  tailR: (u: number) => number;
  spineSample: (t: number) => { c: Vec3; ax: Vec3; up: Vec3; side: Vec3; rx: number; ry: number };
}

// ==================== Proud Upright Canine Anatomy Solver with Living Secondary Motion ====================

function solveWolfAnatomy(
  sk: CatSkeleton,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  stateTag: Rig3DStateTag,
  motion: LivingMotion
): WolfAnatomy {
  const K = (sk as unknown as { _: SkInternal })._;
  const F = K.F;
  const up = K.up;
  const floor = pose.root.y;

  const isRoll = stateTag === 'roll' || Math.abs(pose.root.pitch || 0) > 0.34;
  const isSleep = stateTag === 'sleep' || stateTag === 'lieDown' || stateTag === 'spinFall';
  const isAttack = stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth';
  const rollFlat = smooth(Math.abs(pose.root.roll || 0), 0.35, 1.05);
  const activeCanine = isRoll ? 0 : 1 - rollFlat;

  const skPel = toTup(sk.pelvis);
  const skChe = toTup(sk.chest);
  const skHead = toTup(sk.head);
  const rootFwd = toTup(F.dir({ x: 0, y: 0, z: 1 }));
  const rootUp = toTup(F.dir({ x: 0, y: 1, z: 0 }));
  const rawSpineDir = v3Nrm(v3Sub(skChe, skPel), rootFwd);
  const torsoHoriz = v3Nrm(
    [rawSpineDir[0] * 0.5 + rootFwd[0] * 0.5, 0, rawSpineDir[2] * 0.5 + rootFwd[2] * 0.5],
    rootFwd
  );
  const torsoFrame = orthoFrame(torsoHoriz, rootUp);

  // Grounded, proud athletic standing clearance (steady stride without over-stretching legs)
  const pelClear = smooth(skPel[1] - floor, 18, 26) * (1 - up) * activeCanine;
  const cheClear = smooth(skChe[1] - floor, 18, 26) * (1 - up) * activeCanine;

  const breathLiftPel = (isRoll ? 0 : 0.22 * motion.breath) * (1 - up * 0.7);
  const breathLiftChe = isRoll ? 0 : 0.46 * motion.breath;
  const breathLiftHead = isRoll ? 0 : 0.42 * motion.breathLag;
  const attackLean = isAttack ? 1.4 * activeCanine : 0;

  const pelvis = v3AddScaled(
    v3AddScaled(
      v3AddScaled(skPel, [0, 1, 0], 2.1 * pelClear + breathLiftPel),
      torsoFrame.z,
      -1.0 * pelClear
    ),
    torsoFrame.x,
    motion.weightShift * 0.55 * activeCanine
  );

  const chest = v3AddScaled(
    v3AddScaled(
      v3AddScaled(skChe, [0, 1, 0], 2.4 * cheClear + 1.0 * up * activeCanine + breathLiftChe),
      torsoFrame.z,
      0.8 * cheClear + attackLean
    ),
    torsoFrame.x,
    motion.weightShift * 0.72 * activeCanine
  );

  const head = v3AddScaled(
    v3AddScaled(
      v3AddScaled(skHead, [0, 1, 0], 2.6 * cheClear + 1.3 * up * activeCanine + breathLiftHead),
      torsoFrame.z,
      2.2 * cheClear + 0.9 * up * activeCanine + attackLean * 1.05
    ),
    torsoFrame.x,
    motion.weightShift * 0.65 * activeCanine
  );

  const spineDir = v3Nrm(v3Sub(chest, pelvis), torsoFrame.z);
  const spineFrame = orthoFrame(spineDir, toTup(K.back));

  // Disciplined stride spine flexion (natural, never exaggerated bouncy hunching)
  const spineSpan = v3Len(v3Sub(chest, pelvis));
  const gatherFlex = clamp((31 - spineSpan) * 0.09, -1.0, 1.5) * activeCanine;
  const waistLift = (2.8 * (1 - up * 0.72) + 0.8 + gatherFlex + 0.35 * motion.breath) * activeCanine;
  const lumbar = v3AddScaled(v3Lerp(pelvis, chest, 0.45), spineFrame.y, waistLift);
  const withers = v3AddScaled(
    v3AddScaled(chest, spineFrame.y, 6.4 * (1 - up * 0.55) + 0.45 * motion.breath),
    spineFrame.z,
    -2.4 * (1 - up)
  );

  // Classic b008b10 wolf head axes (`HEAD_BOOST = 1.0`) + lively subtle micro head-tilt/nod/turn-lead!
  let hx = v3Nrm(toTup(sk.headAxes.x), [1, 0, 0]);
  let hy = v3Nrm(toTup(sk.headAxes.y), [0, 1, 0]);
  let hz = v3Nrm(toTup(sk.headAxes.z), [0, 0, 1]);
  const rawHeadLen = Math.max(0.2, v3Len(toTup(sk.headAxes.x)));
  const headScale = rawHeadLen * HEAD_BOOST;

  if (Math.abs(motion.headYawAdd) > 1e-4) {
    hx = v3RotAxis(hx, hy, motion.headYawAdd);
    hz = v3RotAxis(hz, hy, motion.headYawAdd);
  }
  if (Math.abs(motion.headPitchAdd) > 1e-4) {
    hy = v3RotAxis(hy, hx, motion.headPitchAdd);
    hz = v3RotAxis(hz, hx, motion.headPitchAdd);
  }
  if (Math.abs(motion.headRollAdd) > 1e-4) {
    hx = v3RotAxis(hx, hz, motion.headRollAdd);
    hy = v3RotAxis(hy, hz, motion.headRollAdd);
  }
  hx = v3Nrm(hx, [1, 0, 0]);
  hy = v3Nrm(v3AddScaled(hy, hx, -v3Dot(hy, hx)), [0, 1, 0]);
  hz = v3Nrm(v3Cross(hx, hy), [0, 0, 1]);

  const axX = v3Mul(hx, headScale);
  const axY = v3Mul(hy, headScale);
  const axZ = v3Mul(hz, headScale);

  const hp = (x: number, y: number, z: number): Vec3 => [
    head[0] + axX[0] * x + axY[0] * y + axZ[0] * z,
    head[1] + axX[1] * x + axY[1] * y + axZ[1] * z,
    head[2] + axX[2] * x + axY[2] * y + axZ[2] * z,
  ];

  const occiput = hp(0, -3.4, -5.0);
  const neckMid = v3AddScaled(
    v3Lerp(v3Lerp(chest, withers, 0.42), occiput, 0.52),
    torsoFrame.z,
    2.4 * (1 - up * 0.5) * activeCanine
  );

  // Heroic wolf-hound torso cross-section with real respiratory ribcage expansion!
  const fat = clamp(Math.pow(30 / Math.max(spineSpan, 10), 0.22), 0.94, 1.1);
  const rp = mix(sdf.torso.rp[0], sdf.torso.rp[1], up) * fat;
  const rm = mix(sdf.torso.rm[0], sdf.torso.rm[1], up) * fat;
  const rc = mix(sdf.torso.rc[0], sdf.torso.rc[1], up) * fat;
  const rn = mix(sdf.torso.rn[0], sdf.torso.rn[1], up);

  const spineSample = (t: number) => {
    if (t <= 1.0) {
      const tc = clamp(t, 0, 1);
      let c = bez3(pelvis, lumbar, chest, tc);
      const ax = v3Nrm(
        v3Sub(bez3(pelvis, lumbar, chest, Math.min(1, tc + 0.04)), bez3(pelvis, lumbar, chest, Math.max(0, tc - 0.04))),
        spineDir
      );
      const upDir = v3Nrm(v3AddScaled(spineFrame.y, ax, -v3Dot(spineFrame.y, ax)), spineFrame.y);
      const sideDir = v3Nrm(v3Cross(upDir, ax), spineFrame.x);

      const ribBell = Math.exp(-Math.pow((tc - 0.82) / 0.24, 2));
      const waistBell = Math.exp(-Math.pow((tc - 0.36) / 0.22, 2));
      const withersBell = Math.exp(-Math.pow((tc - 0.92) / 0.16, 2));
      const ventralShift = (-1.6 * ribBell + 2.0 * waistBell + 0.9 * withersBell) * (1 - up * 0.65) * activeCanine;
      c = v3AddScaled(c, upDir, ventralShift);

      // Subtle living ribcage breath swell!
      const breathExp = 1 + (isRoll ? 0 : 0.044 * motion.breath * ribBell);
      const baseR = (1 - tc) * (1 - tc) * rp + 2 * tc * (1 - tc) * rm + tc * tc * rc;
      const rx = baseR * (1 - 0.14 * waistBell * activeCanine + 0.05 * ribBell) * breathExp;
      const ry = baseR * (1 - 0.19 * waistBell * (1 - up * 0.55) * activeCanine + 0.15 * ribBell * (1 - up * 0.45)) * breathExp;
      return { c, ax, up: upDir, side: sideDir, rx, ry };
    }
    const tn = clamp((t - 1.0) / 0.6, 0, 1);
    const c = bez3(chest, neckMid, occiput, tn);
    const ax = v3Nrm(
      v3Sub(bez3(chest, neckMid, occiput, Math.min(1, tn + 0.05)), bez3(chest, neckMid, occiput, Math.max(0, tn - 0.05))),
      v3Nrm(v3Sub(occiput, chest))
    );
    const upDir = v3Nrm(v3AddScaled(spineFrame.y, ax, -v3Dot(spineFrame.y, ax)), torsoFrame.y);
    const sideDir = v3Nrm(v3Cross(upDir, ax), torsoFrame.x);
    const r = mix(rc * 0.94, rn, Math.pow(tn, 0.72));
    return { c, ax, up: upDir, side: sideDir, rx: r * 0.98, ry: r * 1.04 };
  };

  // ---- 4-Segment Straight-Tracking Canine Forelimbs (C1-Smooth Wrist & Natural Stride Plane) ----
  const buildFrontLeg = (L: CatSkeleton['legFL'], side: number): WolfFrontLeg => {
    const scapula = v3AddScaled(
      v3AddScaled(v3AddScaled(chest, torsoFrame.x, side * 6.8), spineFrame.y, 4.2 * (1 - up * 0.45)),
      spineFrame.z,
      -2.0 * (1 - up)
    );
    const canShoulder = v3AddScaled(
      v3AddScaled(v3AddScaled(chest, torsoFrame.x, side * 7.8), spineFrame.y, -2.2 * (1 - up * 0.5)),
      torsoFrame.z,
      2.2 * (1 - up * 0.35) + 2.6 * up
    );
    const shoulder = v3Lerp(toTup(L.hip), canShoulder, activeCanine);
    const paw = toTup(L.paw);
    const foot = toTup(L.foot);
    const toe = toTup(L.toe);

    // Strictly C1-continuous wrist height (fixes 3.2x single-frame teleport twitch at pawLift==0.2!)
    const pawLift = smooth(paw[1] - floor, 2.0, 12.5);
    const wristDir = v3Nrm(
      v3Lerp([0, 1, 0], v3Nrm(v3Sub(shoulder, paw), [0, 1, 0]), pawLift * 0.5),
      [0, 1, 0]
    );
    const wrist = v3AddScaled(paw, wristDir, mix(3.2, 4.3, pawLift));

    // Consistent anatomical humerus/forearm lengths (no rubber-stretching mid-stride)
    const lHum = mix(13.6, 11.8, up);
    const lFore = mix(14.8, 12.8, up);
    const elbowPole = v3Nrm(
      v3AddScaled(
        v3AddScaled(v3Mul(torsoFrame.z, -1.0), torsoFrame.y, -0.15 * (1 - up)),
        torsoFrame.x,
        side * (0.14 + 0.08 * pawLift)
      ),
      [0, 0, -1]
    );
    const canElbow = solve2BoneIK(shoulder, wrist, lHum, lFore, elbowPole);
    let elbow = v3Lerp(toTup(L.knee), canElbow, activeCanine);

    // Soft continuous ribcage clearance (no hard snap kinks during stride!)
    if (activeCanine > 0.35 && !isRoll) {
      const rel = v3Sub(elbow, chest);
      const lat = v3Dot(rel, torsoFrame.x) * side;
      const minLat = rc * 0.68;
      if (lat < minLat) {
        const push = (minLat - lat) * smooth(minLat - lat, 0, 2.5);
        elbow = v3AddScaled(elbow, torsoFrame.x, side * push);
      }
    }

    return {
      side,
      scapula,
      shoulder,
      elbow,
      wrist,
      paw,
      foot,
      toe,
      dir: toTup(L.dir),
      pawLift,
      rScap: sdf.legs.front[0] * 0.88,
      rShld: sdf.legs.front[0] * 0.92,
      rElb: sdf.legs.front[1] * 0.84,
      rWri: sdf.legs.front[2] * 0.82,
    };
  };

  // ---- 4-Segment Straight-Tracking Digitigrade Wolf Hindlimbs (Clean Natural Canine Gait!) ----
  const buildHindLeg = (L: CatSkeleton['legBL'], poseLeg: CatPoseData['legBL'], side: number): WolfHindLeg => {
    const canHip = v3AddScaled(
      v3AddScaled(v3AddScaled(pelvis, torsoFrame.x, side * (8.2 + 1.5 * up)), spineFrame.y, -0.6),
      torsoFrame.z,
      0.5 * (1 - up) + 1.6 * up
    );
    const hip = v3Lerp(toTup(L.hip), canHip, activeCanine);
    const paw = toTup(L.paw);
    const foot = toTup(L.foot);
    const toe = toTup(L.toe);

    const pawLift = smooth(paw[1] - floor, 2.0, 12.5);
    const legCurl = clamp(poseLeg?.curl || 0, 0, 1);

    // 1. Place hock naturally above & slightly behind the paw in the stride plane (no sideways splay)
    const ankleDir = v3Nrm(
      v3AddScaled(v3AddScaled([0, 1, 0], torsoFrame.z, -0.26 - 0.1 * legCurl), torsoFrame.x, side * 0.05),
      [0, 1, 0]
    );
    const metatarsalLen = mix(9.4, 7.8, up) * (1 - 0.12 * legCurl);
    let hockStand = v3AddScaled(paw, ankleDir, metatarsalLen);
    // Smooth floor clearance for hock instead of hard clamp discontinuity
    const hockMinY = floor + 4.8;
    if (hockStand[1] < hockMinY + 2.4 && activeCanine > 0.35 && up < 0.5) {
      const blend = smooth(hockMinY + 2.4 - hockStand[1], 0, 2.4) * (1 - smooth(up, 0.25, 0.5));
      hockStand = [hockStand[0], mix(hockStand[1], Math.max(hockStand[1], hockMinY), blend), hockStand[2]];
    }

    // 2. Solve stifle (knee) with consistent femur/tibia lengths & straight forward pole (no bow-legged kick!)
    const lFemur = 13.4;
    const lTibia = 13.6;
    const stiflePole = v3Nrm(
      v3AddScaled(v3AddScaled(torsoFrame.z, torsoFrame.x, side * 0.16), torsoFrame.y, 0.1),
      torsoFrame.z
    );
    let stifleStand = solve2BoneIK(hip, hockStand, lFemur, lTibia, stiflePole);

    // Soft continuous waist clearance (prevents belly clipping without frog-leg splaying!)
    if (activeCanine > 0.35 && !isRoll) {
      const midTorso = v3Lerp(pelvis, lumbar, 0.5);
      const rel = v3Sub(stifleStand, midTorso);
      const lat = v3Dot(rel, torsoFrame.x) * side;
      const minLat = rm * 0.72;
      if (lat < minLat) {
        const push = (minLat - lat) * smooth(minLat - lat, 0, 2.5);
        stifleStand = v3AddScaled(stifleStand, torsoFrame.x, side * push);
      }
    }

    // Authentic sitting dog haunch fold when up -> 1 (cleanly outside pelvis!)
    const stifleSit = v3AddScaled(
      v3AddScaled(v3AddScaled(hip, torsoFrame.z, 8.2), [0, 1, 0], 2.0),
      torsoFrame.x,
      side * 3.8
    );
    const hockSit = v3AddScaled(
      v3AddScaled([hip[0], floor + 4.8, hip[2]], torsoFrame.z, -1.6),
      torsoFrame.x,
      side * 2.5
    );

    const canStifle = v3Lerp(stifleStand, stifleSit, up);
    const canHock = v3Lerp(hockStand, hockSit, up);

    const fbHock = v3Lerp(toTup(L.knee), paw, 0.52);
    const stifle = v3Lerp(toTup(L.knee), canStifle, activeCanine);
    const hock = v3Lerp(fbHock, canHock, activeCanine);

    return {
      side,
      hip,
      stifle,
      hock,
      paw,
      foot,
      toe,
      dir: toTup(L.dir),
      pawLift,
      rHip: mix(sdf.legs.back[0] * 0.92, sdf.legs.backSit[0] * 0.9, up),
      rStifle: mix(sdf.legs.back[1] * 0.92, sdf.legs.backSit[1] * 0.9, up),
      rHock: sdf.legs.back[2] * 0.84,
      rAnkle: sdf.legs.back[2] * 0.80,
    };
  };

  // ---- Plush Fluffy Wolf Tail (Restored Lush Plume Matching Reference Art!) ----
  const tn = sk.tail.length - 1;
  const bandU = sdf.tail.bandAt;
  const tailR = (u: number): number => {
    if (sdf.tail.style === 'tied-plume') {
      if (u <= bandU) {
        const k = u / bandU;
        const swell = Math.sin(k * PI * 0.86);
        const pinch = 1 - sdf.tail.pinch * smooth(k, 0.7, 1.0);
        return Math.max(2.1, (sdf.tail.baseR + sdf.tail.swellR * swell) * pinch);
      }
      return 2.1;
    }
    return mix(sdf.tail.baseR, 1.8, Math.pow(u, 0.9));
  };

  const tailPts: Vec3[] = [];
  const gndTail = (pose.tail.ground ?? 1) > 0.4;
  const wolfFlow = isRoll || isSleep ? 0 : 1 - up * 0.82;
  const tailOffset = v3Sub(pelvis, skPel);
  const tRoot = v3Add(toTup(sk.tail[0]), tailOffset);

  const wagAmpSide =
    isRoll || stateTag === 'spinFall'
      ? 0
      : isSleep
        ? 0.9
        : stateTag === 'purr360' || isAttack
          ? 7.0
          : up > 0.5
            ? 5.2
            : stateTag === 'run'
              ? 4.2
              : 5.0;
  const wagAmpUp = isRoll || isSleep ? 0.4 : stateTag === 'run' ? 3.2 : 2.0;

  for (let i = 0; i <= tn; i++) {
    const u = i / Math.max(1, tn);
    const raw = v3Add(toTup(sk.tail[i]), tailOffset);
    const uPow = Math.pow(u, 1.32);
    const waveSide = (Math.sin(motion.wagRad - u * 2.4) * wagAmpSide + motion.turnDrag * 6.0) * uPow;
    const waveUp = (Math.cos(motion.wagRad * 2.0 - u * 2.1) * wagAmpUp + motion.bounceDrag * 3.8) * uPow;

    let pt: Vec3;
    if (wolfFlow > 0.02) {
      const sBack = 42.0 * u;
      const sUp = -1.6 * Math.sin(u * PI * 0.88) + 13.5 * Math.pow(u, 2.0);
      const sSide = 3.8 * Math.sin(u * PI * 1.05 - 0.25) * uPow;
      const wolfP = v3AddScaled(
        v3AddScaled(v3AddScaled(tRoot, torsoFrame.z, -sBack), torsoFrame.y, sUp),
        torsoFrame.x,
        sSide
      );
      pt = v3Lerp(raw, wolfP, wolfFlow * 0.46);
    } else {
      pt = raw;
    }

    pt = v3AddScaled(v3AddScaled(pt, torsoFrame.x, waveSide), torsoFrame.y, waveUp);

    // Anti-clip pushout: keep tail outside pelvis & rear body when turning or sitting!
    if (i > 0 && !isRoll) {
      const relPel = v3Sub(pt, pelvis);
      const fwdDot = v3Dot(relPel, torsoFrame.z);
      if (fwdDot > -rp * 0.45) {
        const pushBack = rp * 0.45 + fwdDot;
        pt = v3AddScaled(pt, torsoFrame.z, -pushBack * 0.72);
      }
    }

    const minY = floor + tailR(u) + 0.6;
    if (gndTail && pt[1] < minY) pt[1] = minY;
    tailPts.push(pt);
  }

  return {
    pelvis,
    lumbar,
    chest,
    withers,
    neckMid,
    occiput,
    head,
    axX,
    axY,
    axZ,
    hx,
    hy,
    hz,
    hp,
    torsoFrame,
    spineFrame,
    F,
    up,
    floor,
    isRoll,
    isSleep,
    activeCanine,
    jawAngle: motion.jawOpen * 0.56 + motion.jawBreath,
    motion,
    frontL: buildFrontLeg(sk.legFL, 1),
    frontR: buildFrontLeg(sk.legFR, -1),
    hindL: buildHindLeg(sk.legBL, pose.legBL, 1),
    hindR: buildHindLeg(sk.legBR, pose.legBR, -1),
    tailPts,
    tailR,
    spineSample,
  };
}

// ==================== Dynamic 3D Plush Wolf Paw ====================

function addWolfPaw3D(
  eng: WebGLPetEngine,
  anat: WolfAnatomy,
  pose: CatPoseData,
  stateTag: Rig3DStateTag,
  foot: Vec3,
  dirLocal: Vec3,
  pawLift: number,
  partId: number,
  matFur: MatDef,
  matPad: MatDef,
  matInk: MatDef
): void {
  let fd = v3Nrm(toTup(anat.F.vec(toObj(dirLocal))), [0, 0, 1]);
  const sdLocal = v3Nrm(v3Cross([0, 1, 0], dirLocal), [1, 0, 0]);
  const sd = v3Nrm(toTup(anat.F.vec(toObj(sdLocal))), [1, 0, 0]);
  let ud = v3Nrm(v3Cross(fd, sd), [0, 1, 0]);

  // Natural canine wrist droop when paw swings through the air (gives elastic live footfalls!)
  if (pawLift > 0.04 && !anat.isRoll && !anat.isSleep) {
    const droopAng = 0.36 * pawLift;
    fd = v3Nrm(v3RotAxis(fd, sd, droopAng), fd);
    ud = v3Nrm(v3Cross(fd, sd), ud);
  }

  const toW = (lp: Vec3): Vec3 => [
    foot[0] + sd[0] * lp[0] + ud[0] * lp[1] + fd[0] * lp[2],
    foot[1] + sd[1] * lp[0] + ud[1] * lp[1] + fd[1] * lp[2],
    foot[2] + sd[2] * lp[0] + ud[2] * lp[1] + fd[2] * lp[2],
  ];

  // Bright fluffy white wolf paw palm + 3 plump rounded toes + subtle neat claw tips (never muddy dark!)
  eng.addEllipsoid(toW, [0, 0.25, 0.25], [5.0, 3.5, 5.4], matFur, partId, { n: 14 });
  const toeSpecs: Array<[number, number, number]> = [
    [-2.95, 2.95, 2.46],
    [0.0, 4.10, 2.66],
    [2.95, 2.95, 2.46],
  ];
  for (const [ox, oz, r] of toeSpecs) {
    eng.addEllipsoid(toW, [ox, -0.30, oz], [r * 0.98, r * 0.88, r * 1.06], matFur, partId, { n: 10 });
    eng.addTube(
      [toW([ox, -0.75, oz + r * 0.86]), toW([ox, -1.35, oz + r * 1.48])],
      [0.52, 0.14],
      matInk,
      partId,
      6,
      1
    );
  }

  const isFlipped = Math.abs(pose.root.roll || 0) > 0.65;
  const isRaised = foot[1] > anat.floor + 8.5;
  const showFrontBeans =
    isFlipped ||
    isRaised ||
    stateTag === 'sit' ||
    stateTag === 'loading' ||
    stateTag === 'sleep' ||
    stateTag === 'lieDown' ||
    stateTag === 'purr360';

  if (showFrontBeans) {
    const padY = isFlipped ? -2.4 : -1.25;
    const padZ = isFlipped ? 0.6 : 2.85;
    eng.addEllipsoid(toW, [0, padY, padZ], [2.55, 1.38, 1.95], matPad, partId, { n: 10 });
    for (const [ox, oz] of [
      [-2.65, 3.1],
      [0.0, 4.25],
      [2.65, 3.1],
    ]) {
      eng.addEllipsoid(toW, [ox, isFlipped ? -2.25 : -0.95, oz + (isFlipped ? 0.2 : 1.0)], [1.32, 1.0, 1.18], matPad, partId, { n: 8 });
    }
  } else {
    for (const [ox, oz] of [
      [-2.65, 3.3],
      [0.0, 4.4],
      [2.65, 3.3],
    ]) {
      eng.addEllipsoid(toW, [ox, -1.35, oz + 0.55], [1.18, 0.84, 0.98], matPad, partId, { n: 8 });
    }
  }
}

// ==================== Complete Skin-Textured Maliketh 3D Mesh Assembly ====================

function buildMalikethMesh(
  eng: WebGLPetEngine,
  anat: WolfAnatomy,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  stateTag: Rig3DStateTag
): void {
  const pal = sdf.palette;
  const { motion } = anat;

  const matFur: MatDef = {
    base: hexToRgb01(pal.fur),
    shade: hexToRgb01(pal.furShade),
    litMode: 1,
    matGroup: 1,
  };
  const matInk: MatDef = {
    base: hexToRgb01(pal.outline),
    shade: hexToRgb01(pal.outline),
    litMode: 0,
    matGroup: 0,
  };
  const matPad: MatDef = {
    base: hexToRgb01(sdf.legs.pawPadColor || pal.blush || '#F598AC'),
    shade: hexToRgb01(sdf.legs.pawPadColor || pal.blush || '#F598AC'),
    litMode: 0,
    matGroup: 0,
  };
  const matMouth: MatDef = {
    base: hexToRgb01(pal.mouth || '#782232'),
    shade: hexToRgb01(pal.mouth || '#782232'),
    litMode: 0,
    matGroup: 0,
  };
  const tongueBaseRgb = hexToRgb01(pal.tongue || '#F28A9C');
  const matTongue: MatDef = {
    base: tongueBaseRgb,
    shade: [tongueBaseRgb[0] * 0.84, tongueBaseRgb[1] * 0.72, tongueBaseRgb[2] * 0.78],
    litMode: 1,
    matGroup: 0,
  };
  const matTongueGroove: MatDef = {
    base: [tongueBaseRgb[0] * 0.74, tongueBaseRgb[1] * 0.56, tongueBaseRgb[2] * 0.64],
    shade: [tongueBaseRgb[0] * 0.64, tongueBaseRgb[1] * 0.46, tongueBaseRgb[2] * 0.54],
    litMode: 0,
    matGroup: 0,
  };
  const matFang: MatDef = {
    base: [1, 1, 1],
    shade: [0.95, 0.93, 0.95],
    litMode: 0,
    matGroup: 0,
  };

  // ==================== 1. Torso & Diagonal Neck (Flush Skin-Texture Cuirass + White Belly + Waist V-Armor) ====================
  const torsoFrames: EllipticalFrame[] = [];
  const nb = 16;
  const nn = 8;
  for (let i = 0; i <= nb; i++) {
    const t = i / nb;
    const sp = anat.spineSample(t);
    torsoFrames.push({ c: sp.c, x: sp.side, y: sp.up, z: sp.ax, rx: sp.rx, ry: sp.ry, u: t });
  }
  for (let i = 1; i <= nn; i++) {
    const t = 1.0 + (i / nn) * 0.6;
    const sp = anat.spineSample(t);
    torsoFrames.push({ c: sp.c, x: sp.side, y: sp.up, z: sp.ax, rx: sp.rx, ry: sp.ry, u: t });
  }
  eng.addEllipticalLoft(torsoFrames, matFur, PID_BODY, 26, true, true, (u, ca, sa) => [1, u, ca, sa]);

  // ==================== 1b. Iconic 4 Short Rear Armored Tasset Strips (above fluffy tail, per art!) ====================
  if (!anat.isRoll) {
    const matAccessory: MatDef = {
      base: hexToRgb01(pal.armor),
      shade: hexToRgb01(pal.armorShade),
      litMode: 1,
      matGroup: 2,
    };
    const rumpFrame = anat.spineSample(0.06);
    const tassetOffsets = [-0.66, -0.22, 0.22, 0.66];
    for (let ti = 0; ti < tassetOffsets.length; ti++) {
      const ang = tassetOffsets[ti];
      const lateral = Math.sin(ang);
      const dorsal = Math.cos(ang);
      const rootPt = v3AddScaled(
        v3AddScaled(
          v3AddScaled(rumpFrame.c, rumpFrame.side, lateral * rumpFrame.rx * 0.86),
          rumpFrame.up,
          dorsal * rumpFrame.ry * 0.86
        ),
        rumpFrame.ax,
        -1.5
      );
      const flutter = Math.sin(motion.wagRad * 1.1 + ti * 0.95) * 0.08 + motion.turnDrag * 0.12;
      const outDir = v3Nrm(
        v3AddScaled(
          v3AddScaled(
            v3Mul(rumpFrame.ax, -1.0),
            rumpFrame.up,
            0.38 * dorsal + 0.12 + motion.bounceDrag * 0.15
          ),
          rumpFrame.side,
          lateral * 0.42 + flutter
        ),
        v3Mul(rumpFrame.ax, -1)
      );
      const lenTab = 8.4 + (1 - Math.abs(lateral)) * 1.4;
      const pts: Vec3[] = [
        rootPt,
        v3AddScaled(rootPt, outDir, lenTab * 0.48),
        v3AddScaled(v3AddScaled(rootPt, outDir, lenTab), rumpFrame.up, -0.9),
      ];
      eng.addSkinRibbon(
        pts,
        [1.95, 1.85, 1.55],
        0.55,
        rumpFrame.side,
        0,
        0,
        matAccessory,
        PID_BODY
      );
    }
  }

  // ==================== 2. Four Upright Athletic Canine Limbs (Flush Skin-Texture Armor + Dynamic Paw Flex) ====================
  for (const [pid, fl] of [
    [PID_LEGFL, anat.frontL],
    [PID_LEGFR, anat.frontR],
  ] as Array<[number, WolfFrontLeg]>) {
    eng.addTube(
      [fl.scapula, fl.shoulder, fl.elbow, fl.wrist, fl.paw],
      [fl.rScap, fl.rShld, fl.rElb, fl.rWri, fl.rWri * 1.04],
      matFur,
      pid,
      18,
      3,
      {
        uKeys: [0.0, 0.25, 0.52, 0.88, 1.0],
        uvFn: (u, ca, sa) => [2, u, ca, sa],
      }
    );
    addWolfPaw3D(eng, anat, pose, stateTag, fl.foot, fl.dir, fl.pawLift, pid, matFur, matPad, matInk);
  }

  for (const [pid, hl] of [
    [PID_LEGBL, anat.hindL],
    [PID_LEGBR, anat.hindR],
  ] as Array<[number, WolfHindLeg]>) {
    const kneeOut = v3Nrm(
      v3AddScaled(
        v3AddScaled(v3Sub(hl.stifle, v3Lerp(hl.hip, hl.hock, 0.45)), anat.torsoFrame.x, hl.side * 3.8),
        anat.torsoFrame.z,
        2.2
      ),
      anat.torsoFrame.z
    );
    eng.addTube(
      [hl.hip, hl.stifle, hl.hock, hl.paw],
      [hl.rHip, hl.rStifle, hl.rHock, hl.rAnkle],
      matFur,
      pid,
      18,
      4,
      {
        uKeys: [0.0, 0.37, 0.70, 1.0],
        refDir: kneeOut,
        uvFn: (u, ca, sa) => [3, u, ca, sa],
      }
    );
    addWolfPaw3D(eng, anat, pose, stateTag, hl.foot, hl.dir, hl.pawLift, pid, matFur, matPad, matInk);
  }

  // ==================== 3. Plump Tied-Plume Tail (Flush Tie Ring + Responsive Flowing 3-Tuft Brush) ====================
  const tn = anat.tailPts.length - 1;
  const bandU = sdf.tail.bandAt;
  const maxIdx = sdf.tail.style === 'tied-plume' ? Math.max(2, Math.min(tn, Math.round((bandU + 0.08) * tn))) : tn;
  const tailMainPts = anat.tailPts.slice(0, maxIdx + 1);
  const tailMainR = tailMainPts.map((_, i) => anat.tailR(i / Math.max(1, tn)));
  const maxU = maxIdx / Math.max(1, tn);
  eng.addTube(tailMainPts, tailMainR, matFur, PID_TAIL, 16, 3, {
    uStart: 0,
    uEnd: maxU,
    uvFn: (u) => [4, u, bandU, 0],
  });

  if (sdf.tail.style === 'tied-plume' && tn >= 4) {
    const bIdx = Math.min(tn - 2, Math.max(1, Math.round(bandU * tn)));
    const bPos = anat.tailPts[bIdx];
    const pMid = anat.tailPts[Math.min(tn, bIdx + 2)];
    const pEnd = anat.tailPts[tn];
    const baseDir = v3Nrm(v3Sub(pMid, anat.tailPts[Math.max(0, bIdx - 1)]), [0, 0, -1]);
    const endDir = v3Nrm(v3Sub(pEnd, pMid), baseDir);
    const tf = orthoFrame(endDir, [0, 1, 0]);
    const gndTail = (pose.tail.ground ?? 1) > 0.4;
    const tipLagX = Math.sin(motion.wagRad - 3.6) * 2.8 + motion.turnDrag * 3.5;
    const tipLagY = Math.cos(motion.wagRad * 2.0 - 3.2) * 1.6 + motion.bounceDrag * 2.2;

    // Restored lush splayed 3-petal fluffy white tail plume (matching reference art!)
    const wispDefs = [
      { len: 20.2, w: 5.3, spreadX: 0.02, spreadY: 0.24, curlX: 1.6, curlY: 3.4 },
      { len: 17.2, w: 4.7, spreadX: 0.42, spreadY: -0.06, curlX: 5.4, curlY: -1.4 },
      { len: 16.6, w: 4.5, spreadX: -0.38, spreadY: -0.22, curlX: -5.0, curlY: -3.2 },
    ];
    for (const wd of wispDefs) {
      const dir0 = v3Nrm(v3AddScaled(v3AddScaled(endDir, tf.x, wd.spreadX), tf.y, wd.spreadY));
      const samples = [0.0, 0.22, 0.46, 0.70, 0.88, 1.0];
      const wScale = [0.22, 0.88, 1.0, 0.74, 0.36, 0.04];
      const pts: Vec3[] = [];
      const rads: number[] = [];
      for (let si = 0; si < samples.length; si++) {
        const u = samples[si];
        const q = v3AddScaled(
          v3AddScaled(v3AddScaled(bPos, dir0, 2.3 + u * wd.len), tf.x, (wd.curlX + tipLagX) * u * u),
          tf.y,
          wd.curlY * Math.sin(u * PI * 0.68) + tipLagY * u * u
        );
        if (gndTail && q[1] < anat.floor + 2.2) q[1] = anat.floor + 2.2;
        pts.push(q);
        rads.push(wd.w * wScale[si]);
      }
      eng.addTube(pts, rads, matFur, PID_TAIL, 12, 2);
    }
  }

  // ==================== 4. Enlarged Wolf Cranium & Snout + Redesigned Gothic Visor Mask ====================
  const headToW = (lp: Vec3): Vec3 => anat.hp(lp[0], lp[1], lp[2]);
  const headSkinUV = (lp: Vec3): Vec4 => [5, lp[0], lp[1], lp[2]];

  // Smooth cranium sculpted with Maliketh's iconic pointed gothic crown gable (^) & subtle cheek contour!
  eng.addEllipsoid(headToW, [0, 0, 0], sdf.skull, matFur, PID_HEAD, {
    n: 30,
    shapeFn: (dx, dy, dz) => {
      const gable = Math.exp(-Math.pow(dx / 0.28, 2)) * Math.max(0, dy - 0.20) * Math.max(0, dz + 0.22);
      const cheekPinch = Math.exp(-Math.pow((Math.abs(dx) - 0.78) / 0.28, 2)) * Math.max(0, -dy) * 0.05;
      return [dx * (1 + cheekPinch), dy + gable * 0.34, dz + gable * 0.12];
    },
    uvFn: headSkinUV,
  });

  if (sdf.snout) {
    // Enlarged elongated wolf muzzle with sleek tapered dorsal nose bridge (shares head-local skinId=5!)
    eng.addEllipsoid(headToW, sdf.snout.pos, sdf.snout.radius, matFur, PID_HEAD, {
      n: 26,
      shapeFn: (dx, dy, dz) => {
        const ridge = Math.exp(-Math.pow(dx / 0.42, 2)) * Math.max(0, dy) * Math.max(0, dz + 0.3);
        return [dx, dy + ridge * 0.14, dz];
      },
      uvFn: headSkinUV,
    });
    const bridgePos: Vec3 = [0, sdf.snout.pos[1] + 0.85, sdf.snout.pos[2] + sdf.snout.radius[2] * 0.54];
    const bridgeRad: Vec3 = [
      sdf.snout.radius[0] * 0.66,
      sdf.snout.radius[1] * 0.70,
      sdf.snout.radius[2] * 0.56,
    ];
    eng.addEllipsoid(headToW, bridgePos, bridgeRad, matFur, PID_HEAD, {
      n: 22,
      uvFn: headSkinUV,
    });

    // Hinged 3D Lower Jaw (tucked cleanly inside snout when closed -> ZERO Z-fighting flicker!)
    const jAng = anat.jawAngle;
    const cj = Math.cos(jAng);
    const sj = Math.sin(jAng);
    const hY = -6.8;
    const hZ = 5.4;
    const jawToW = (lp: Vec3): Vec3 => {
      const ly = hY + lp[1] * cj - lp[2] * sj;
      const lz = hZ + lp[1] * sj + lp[2] * cj;
      return anat.hp(lp[0], ly, lz);
    };
    const jawOpen = motion.jawOpen;
    const tongueOut = motion.tongueOut;
    const jawFit = mix(0.87, 1.01, smooth(jawOpen, 0.02, 0.28));
    eng.addEllipsoid(
      jawToW,
      [0, -2.5, 9.8],
      [
        sdf.snout.radius[0] * 0.68 * jawFit,
        sdf.snout.radius[1] * 0.52 * jawFit,
        sdf.snout.radius[2] * 0.68 * jawFit,
      ],
      matFur,
      PID_HEAD,
      { n: 16 }
    );

    // ==================== 4b. Sculpted 3D Pointed Charcoal-Gold Armored Wolf Ears (Reference Art!) ====================
    const matEarArmor: MatDef = {
      base: hexToRgb01(pal.armor),
      shade: hexToRgb01(pal.armorShade),
      litMode: 1,
      matGroup: 2,
    };
    for (const sgn of [1, -1] as const) {
      const earPose = sgn > 0 ? pose.earL : pose.earR;
      const earPid = sgn > 0 ? PID_EARL : PID_EARR;
      const ePitch = clamp((earPose?.pitch || 0) * 0.75 + motion.speedDrag * 0.18, -0.45, 0.85);
      const eSplay = clamp((earPose?.splay || 0) * 0.72, -0.3, 0.7);

      const baseL: Vec3 = [sgn * 10.4, 10.2, 2.8];
      let relTip: Vec3 = [sgn * 12.6, 11.4, -4.4];
      // Pitch tilts ear backward/forward around head X; splay flares outward around head Z
      relTip = v3RotAxis(relTip, [1, 0, 0], ePitch);
      relTip = v3RotAxis(relTip, [0, 0, 1], -sgn * eSplay);
      const tipL = v3Add(baseL, relTip);

      const eAxis = v3Nrm(relTip, [sgn * 0.6, 0.7, -0.3]);
      // Front face of the leaf ear faces forward-outward (+Z, +sgn*X)
      const fwdHint: Vec3 = v3Nrm([sgn * 0.28, 0.14, 0.95], [0, 0, 1]);
      let frontDir = v3Nrm(v3AddScaled(fwdHint, eAxis, -v3Dot(fwdHint, eAxis)), [0, 0, 1]);
      const sideDir = v3Nrm(v3Cross(eAxis, frontDir), [1, 0, 0]);
      frontDir = v3Nrm(v3Cross(sideDir, eAxis), frontDir);

      const vSteps = 7;
      const uSteps = 8;
      const wMax = 5.6;
      const thMax = 2.15;
      eng.record(matEarArmor, earPid, () => {
        const gridP: Vec3[][] = [];
        const gridN: Vec3[][] = [];
        const gridUV: Vec4[][] = [];
        for (let vi = 0; vi <= vSteps; vi++) {
          const v = vi / vSteps; // 0 = base, 1 = sharp ear tip
          // Leaf-shaped pointed wolf ear width profile
          const width = wMax * Math.sin(Math.pow(v, 0.68) * PI * 0.94 + 0.18) * (1 - 0.88 * Math.pow(v, 1.85));
          const thick = thMax * (1 - 0.82 * v);
          const archBack = -1.6 * Math.sin(v * PI);
          const cL = v3AddScaled(v3Lerp(baseL, tipL, v), frontDir, archBack);

          const rowP: Vec3[] = [];
          const rowN: Vec3[] = [];
          const rowUV: Vec4[] = [];
          for (let ui = 0; ui < uSteps; ui++) {
            const ang = (TAU * ui) / uSteps;
            const ca = Math.cos(ang); // edge (-1..+1)
            const sa = Math.sin(ang); // front (+1) vs back (-1)
            const hollow = sa > 0 ? 0.55 : 1.0;
            const lp = v3AddScaled(v3AddScaled(cL, sideDir, ca * width), frontDir, sa * thick * hollow);
            const wp = headToW(lp);
            const nLocal = v3Nrm(
              v3AddScaled(v3Mul(sideDir, ca / Math.max(0.4, width)), frontDir, sa / Math.max(0.4, thick))
            );
            const wn = v3Nrm(
              v3AddScaled(v3AddScaled(v3Mul(anat.hx, nLocal[0]), anat.hy, nLocal[1]), anat.hz, nLocal[2])
            );
            rowP.push(wp);
            rowN.push(wn);
            rowUV.push([6, v, ca, sa]);
          }
          gridP.push(rowP);
          gridN.push(rowN);
          gridUV.push(rowUV);
        }
        for (let vi = 0; vi < vSteps; vi++) {
          for (let ui = 0; ui < uSteps; ui++) {
            const u2 = (ui + 1) % uSteps;
            eng.pushQuad(
              gridP[vi][ui],
              gridP[vi][u2],
              gridP[vi + 1][u2],
              gridP[vi + 1][ui],
              gridN[vi][ui],
              gridN[vi][u2],
              gridN[vi + 1][u2],
              gridN[vi + 1][ui],
              gridUV[vi][ui],
              gridUV[vi][u2],
              gridUV[vi + 1][u2],
              gridUV[vi + 1][ui]
            );
          }
        }
        const tipW = headToW(tipL);
        const tipN = v3Nrm(
          v3AddScaled(v3AddScaled(v3Mul(anat.hx, eAxis[0]), anat.hy, eAxis[1]), anat.hz, eAxis[2])
        );
        const topRow = gridP[vSteps];
        const topN = gridN[vSteps];
        const topUV = gridUV[vSteps];
        for (let ui = 0; ui < uSteps; ui++) {
          const u2 = (ui + 1) % uSteps;
          eng.pushTri(tipW, topRow[ui], topRow[u2], tipN, topN[ui], topN[u2], [6, 1, 0, 0], topUV[ui], topUV[u2]);
        }
      });
    }

    // Prominent Glossy Dark Canine Nose (with soft pink upper tip touch like the reference art)
    const nPos = sdf.snout.nosePos;
    const nR = sdf.snout.noseRadius;
    eng.addEllipsoid(headToW, nPos, [nR * 1.14, nR * 0.80, nR * 0.88], matInk, PID_HEAD, { n: 14 });

    // Expressive Continuous Canine Mouth:
    // 1) Upper philtrum & `ω` lip lines stay continuous and lift/widen organically as jaw opens (NO flicker!)
    const mSmile = clamp(pose.eyes?.happy || 0, 0, 1);
    const lipPart = smooth(jawOpen, 0.04, 0.55);
    const lipSpread = mix(1.0, 1.24, lipPart);
    const lipLift = lipPart * 0.75 + mSmile * 0.85;
    const philtrumEndY = nPos[1] - mix(4.0, 3.25, lipPart);
    const philtrumEndZ = nPos[2] - mix(1.2, 0.95, lipPart);

    eng.addTube(
      [headToW([0, nPos[1] - 1.35, nPos[2] - 0.3]), headToW([0, philtrumEndY, philtrumEndZ])],
      [0.58, 0.48],
      matInk,
      PID_HEAD,
      6,
      1
    );
    for (const s of [1, -1]) {
      eng.addTube(
        [
          headToW([0, philtrumEndY, philtrumEndZ]),
          headToW([s * 2.55 * lipSpread, nPos[1] - mix(4.85, 3.85, lipPart), nPos[2] - mix(2.1, 1.85, lipPart)]),
          headToW([s * 5.0 * lipSpread, nPos[1] - 3.6 + lipLift, nPos[2] - mix(3.6, 3.9, lipPart)]),
        ],
        [0.50, 0.54, 0.40],
        matInk,
        PID_HEAD,
        6,
        2
      );
    }

    // 2) Smoothly opening dark inner mouth cavity (scales from zero with jawOpen -> ZERO hard pop!)
    if (jawOpen > 0.035) {
      const cavOpen = smooth(jawOpen, 0.035, 0.88);
      const cavW = mix(1.9, 5.15, Math.pow(cavOpen, 0.72));
      const cavH = mix(0.65, 4.95, cavOpen);
      const cavD = mix(2.2, 5.5, Math.pow(cavOpen, 0.8));
      eng.addEllipsoid(
        jawToW,
        [0, 0.38 - cavOpen * 0.25, mix(10.2, 11.4, cavOpen)],
        [cavW, cavH, cavD],
        matMouth,
        PID_HEAD,
        { n: 14 }
      );
    }

    // 3) Sculpted 3D Curved Drooping Pink Tongue (ONLY emerges AFTER jaw opens cleanly!)
    //    Glides forward from the open jaw floor over the lower lip and drapes softly with panting bob.
    if (jawOpen > 0.10) {
      const baseVis = smooth(jawOpen, 0.10, 0.34);
      const ext = tongueOut; // already jaw-gated: 0 while jawOpen < 0.18, smoothly 0..1 when open!
      const pantBob = Math.sin(motion.pantRad) * 0.62 * ext;
      const sideSway =
        clamp(motion.turnDrag * 2.1 + Math.sin(motion.pantRad * 0.5) * 0.42, -1.55, 1.55) * ext;

      const tCount = 8;
      const ptsW: Vec3[] = [];
      const rxList: number[] = [];
      const ryList: number[] = [];
      const reachZ = mix(3.4, 11.8, ext);
      const droopY = 5.4 * ext;
      const widthScale = mix(0.70, 1.0, ext) * baseVis;
      const thickScale = mix(0.74, 1.0, ext) * baseVis;

      for (let i = 0; i < tCount; i++) {
        const u = i / (tCount - 1);
        const uTip = smooth(u, 0.34, 1.0);
        // Starts deep inside jaw floor (z=9.6), arches gently over lower lip, then droops downward
        const lx = sideSway * u * u;
        const archLip = Math.sin(u * PI) * mix(0.45, 1.35, ext);
        const ly = 0.22 + archLip - droopY * Math.pow(uTip, 1.45) + pantBob * u * u;
        const lz = 9.6 + reachZ * Math.pow(u, 0.94) - 1.15 * ext * Math.pow(uTip, 2.0);
        ptsW.push(jawToW([lx, ly, lz]));

        // Natural flat-spoon canine tongue cross-section (wide rounded blade, gently tapered tip)
        const rx = (2.05 + 1.32 * Math.sin(Math.pow(u, 0.72) * PI * 0.88)) * (1 - 0.36 * u * u * u) * widthScale;
        const ry = mix(1.06, 0.58, u) * thickScale;
        rxList.push(Math.max(0.28, rx));
        ryList.push(Math.max(0.22, ry));
      }

      const tongueFrames: EllipticalFrame[] = [];
      const groovePts: Vec3[] = [];
      for (let i = 0; i < tCount; i++) {
        const pPrev = ptsW[Math.max(0, i - 1)];
        const pNext = ptsW[Math.min(tCount - 1, i + 1)];
        const zDir = v3Nrm(v3Sub(pNext, pPrev), anat.hz);
        // Keep tongue flat width aligned with head horizontal axis (`anat.hx`)
        let xDir = v3AddScaled(anat.hx, zDir, -v3Dot(anat.hx, zDir));
        xDir = v3Nrm(xDir, anat.hx);
        const yDir = v3Nrm(v3Cross(zDir, xDir), anat.hy);
        tongueFrames.push({
          c: ptsW[i],
          x: xDir,
          y: yDir,
          z: zDir,
          rx: rxList[i],
          ry: ryList[i],
          u: i / (tCount - 1),
        });
        if (i >= 2 && i <= tCount - 2) {
          groovePts.push(v3AddScaled(ptsW[i], yDir, ryList[i] * 0.84));
        }
      }

      eng.addEllipticalLoft(tongueFrames, matTongue, PID_HEAD, 14, true, true);

      // Subtle rose median crease along the exposed upper surface of the drooping tongue
      if (ext > 0.22 && groovePts.length >= 3) {
        const gW = smooth(ext, 0.22, 0.75);
        eng.addTube(
          groovePts,
          groovePts.map((_, idx) => (idx === groovePts.length - 1 ? 0.14 : 0.24) * gW),
          matTongueGroove,
          PID_HEAD,
          5,
          1
        );
      }
    }

    // 4) Smoothly Scaled White Canine Fangs (full 4 fangs when howling; soft cute upper hints on wide smiles)
    if (motion.fangFactor > 0.04) {
      const fSc = motion.fangFactor;
      const upperLen = 2.4 * fSc;
      const upperBaseR = 0.92 * mix(0.62, 1.0, fSc);
      for (const s of [1, -1]) {
        eng.addTube(
          [headToW([s * 3.15, -5.9, 23.1]), headToW([s * 2.95, -5.9 - upperLen, 23.5])],
          [upperBaseR, 0.16],
          matFang,
          PID_HEAD,
          6,
          1
        );
        if (motion.isHowl && fSc > 0.18) {
          const lowerLen = 1.85 * fSc;
          eng.addTube(
            [jawToW([s * 2.4, 0.25, 15.6]), jawToW([s * 2.3, 0.25 + lowerLen, 16.0])],
            [0.80 * fSc, 0.16],
            matFang,
            PID_HEAD,
            6,
            1
          );
        }
      }
    }
  }

  // ==================== 5. DISCIPLINED FLOWING WHITE LION-WOLF MANE (Anti-Helm & Anti-Chest Clipping!) ====================
  const maneSc = anat.isRoll ? 0.34 : 1.0;
  const flutterAmp = anat.isRoll ? 0 : 0.036 + motion.speedDrag * 0.045;

  // Compact occipital/neck fur core strictly behind visor plane (`z = -12.6`)
  eng.addEllipsoid(
    headToW,
    [0, 2.8, -12.8],
    [12.4 * maneSc, 11.4 * maneSc, 9.2 * maneSc],
    matFur,
    PID_MANE,
    { n: 16 }
  );

  for (let pi = 0; pi < sdf.mane.length; pi++) {
    const pl = sdf.mane[pi];
    const passes = pl.mirrorX ? [1, -1] : [1];
    for (const sgn of passes) {
      let orig: Vec3;
      let wdir: Vec3;
      let wup: Vec3;
      let wside: Vec3;
      let scB: number;
      const phaseOff = pi * 0.68 + sgn * 0.75;
      const flutter = Math.sin(motion.maneRad + phaseOff) * flutterAmp;
      const bounceLift = motion.bounceDrag * 0.065 + motion.breathLag * 0.022;
      const dx = pl.dir[0] * sgn + flutter * 0.20 + motion.turnDrag * 0.075;
      const dy = pl.dir[1] + flutter * 0.14 + bounceLift;
      const dz = Math.min(-0.35, pl.dir[2] - motion.speedDrag * 0.10);

      if (pl.bone === 'head') {
        // Anchor safely behind helmet rear edge so mane locks NEVER poke through the visor!
        orig = anat.hp(pl.pos[0] * sgn, pl.pos[1], Math.min(-5.8, pl.pos[2] - 2.2));
        wdir = v3Nrm(
          v3AddScaled(v3AddScaled(v3Mul(anat.hx, dx), anat.hy, dy), anat.hz, dz),
          v3Mul(anat.hz, -1)
        );
        wup = anat.hy;
        wside = anat.hx;
        scB = EFF_HEAD_SCALE * 0.88 * maneSc;
      } else {
        const anchor = pl.bone === 'neck' ? anat.neckMid : anat.withers;
        orig = v3AddScaled(
          v3AddScaled(v3AddScaled(anchor, anat.torsoFrame.x, pl.pos[0] * sgn), anat.torsoFrame.y, pl.pos[1] + 0.8),
          anat.torsoFrame.z,
          pl.pos[2] - 3.6
        );
        wdir = v3Nrm(
          v3AddScaled(
            v3AddScaled(v3Mul(anat.torsoFrame.x, dx), anat.torsoFrame.y, dy),
            anat.torsoFrame.z,
            dz
          ),
          v3Mul(anat.torsoFrame.z, -1)
        );
        wup = anat.torsoFrame.y;
        wside = anat.torsoFrame.x;
        scB = maneSc * 0.94;
      }

      const Ltot = pl.length * 1.08 * scB;
      const wBase = pl.radii[0] * 0.82 * scB;
      const uList = [0.0, 0.24, 0.48, 0.72, 0.89, 1.0];
      const wMult = [0.92, 0.86, 0.68, 0.42, 0.18, 0.03];
      const pts: Vec3[] = [];
      const rads: number[] = [];
      for (let si = 0; si < uList.length; si++) {
        const u = uList[si];
        const tipRippleY = Math.sin(motion.maneRad - u * 2.2 + phaseOff) * (0.9 + motion.speedDrag * 0.8) * u * u;
        const tipRippleX = (Math.cos(motion.maneRad * 0.82 - u * 1.9 + phaseOff) * 0.75 + motion.turnDrag * 2.2) * u * u;
        const bend = pl.curve * Ltot * (u * u * 0.82 + Math.sin(u * PI) * 0.14) + tipRippleY;
        let pCur = v3AddScaled(v3AddScaled(v3AddScaled(orig, wdir, u * Ltot), wup, bend), wside, tipRippleX);

        // Hard anti-clip planes: never poke forward into visor/face or downward through chest core!
        if (!anat.isRoll) {
          const headFwd = v3Dot(v3Sub(pCur, anat.head), anat.hz);
          if (pl.bone === 'head' && headFwd > -3.0) {
            pCur = v3AddScaled(pCur, anat.hz, -(headFwd + 3.0));
          }
          if (pCur[1] < anat.floor + 3.8) pCur[1] = anat.floor + 3.8;
        }
        pts.push(pCur);
        rads.push(wBase * wMult[si]);
      }
      eng.addTube(pts, rads, matFur, PID_MANE, 10, 2);
    }
  }
}

// ==================== Soft 2D Contact Shadows, Overlays & Debug Bones ====================

function drawSoftShadowEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  alpha: number
): void {
  if (rx <= 0.5 || ry <= 0.5 || alpha <= 0.004) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
  g.addColorStop(0, `rgba(38, 32, 42, ${alpha.toFixed(3)})`);
  g.addColorStop(0.62, `rgba(38, 32, 42, ${(alpha * 0.58).toFixed(3)})`);
  g.addColorStop(1, 'rgba(38, 32, 42, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawWolfGroundShadow(ctx: CanvasRenderingContext2D, pose: CatPoseData, anat: WolfAnatomy): void {
  const floor = pose.root.y;
  const air = Math.max(0, floor);
  const shA = clamp(1 - air / 120, 0.16, 1);
  const shS = clamp(1 - air / 260, 0.62, 1);

  const projGround = (p: Vec3) => {
    const h = Math.max(0, p[1] - floor);
    const k = h / LH;
    const gx = p[0] + LX * LH * k;
    const gz = p[2] + LZ * LH * k;
    return { x: gx, y: gz * SIN_E - floor * COS_E, h };
  };

  const gPel = projGround(anat.pelvis);
  const gChe = projGround(anat.chest);
  const cx = (gPel.x + gChe.x) * 0.5;
  const cy = (gPel.y + gChe.y) * 0.5;
  const span = Math.hypot(gChe.x - gPel.x, gChe.y - gPel.y);
  const ang = Math.atan2(gChe.y - gPel.y, gChe.x - gPel.x);

  drawSoftShadowEllipse(
    ctx,
    cx,
    cy + 2.0,
    (25 + span * 0.48) * shS,
    (13.5 + 3.2 * (1 - anat.up)) * shS,
    ang * 0.35,
    0.26 * shA
  );

  for (const paw of [anat.frontL.foot, anat.frontR.foot, anat.hindL.foot, anat.hindR.foot]) {
    const g = projGround(paw);
    const hf = Math.max(0.25, 1 - g.h / 42);
    drawSoftShadowEllipse(ctx, g.x, g.y + 1.0, 8.6 * shS * hf, 4.4 * shS * hf, 0, 0.2 * shA * hf);
  }
}

function drawHead2DOverlays(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  anat: WolfAnatomy,
  pal: SdfRigSpec['palette']
): void {
  const headFacing = anat.hz[1] * SIN_E + anat.hz[2] * COS_E;

  // Dizzy golden spirals peeking below visor arch on spinFall
  const dizzy = clamp(pose.eyes?.dizzy || 0, 0, 1);
  if (dizzy > 0.3 && headFacing > 0.05) {
    const vis = smooth(headFacing, 0.05, 0.3) * dizzy;
    ctx.save();
    ctx.globalAlpha *= vis;
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    for (const s of [1, -1]) {
      const eq = project2D(anat.hp(s * 8.6, -2.0, 20.5));
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const t = i / 26;
        const a = t * TAU * 2 + (pose.eyes.phase || 0) * s;
        const r = 4.2 * (0.12 + 0.88 * t);
        const x = eq.x + Math.cos(a) * r * s;
        const y = eq.y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Golden Forehead Loading Spinner right over the gothic crown gable
  const sp = pose.spinner;
  const spAlpha = clamp(sp?.alpha || 0, 0, 1) * smooth(headFacing, -0.35, 0.15);
  if (spAlpha > 0.02) {
    const cq = project2D(anat.hp(0, 11.8, 19.2));
    const lead = (((sp.phase || 0) % 1) + 1) % 1;
    ctx.save();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU - PI / 2;
      const age = (((lead - k / 8) % 1) + 1) % 1;
      ctx.globalAlpha = spAlpha * mix(1, 0.25, age);
      ctx.strokeStyle = age < 0.3 ? '#FFF4C2' : pal.gold;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cq.x + Math.cos(a) * 3.8, cq.y + Math.sin(a) * 3.8);
      ctx.lineTo(cq.x + Math.cos(a) * 7.8, cq.y + Math.sin(a) * 7.8);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawCanineDebugBones(ctx: CanvasRenderingContext2D, anat: WolfAnatomy, scale: number): void {
  const px = 1 / Math.max(0.25, scale);
  const line = (list: Vec3[], col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.1, 1.4 * px);
    ctx.beginPath();
    list.forEach((p, i) => {
      const q = project2D(p);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.stroke();
    ctx.fillStyle = '#fff';
    list.forEach((p) => {
      const q = project2D(p);
      ctx.beginPath();
      ctx.arc(q.x, q.y, Math.max(1.15, 1.5 * px), 0, TAU);
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, 0.7 * px);
      ctx.stroke();
    });
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  line([anat.withers, anat.frontL.scapula, anat.frontL.shoulder, anat.frontL.elbow, anat.frontL.wrist, anat.frontL.toe], '#33b5e5');
  line([anat.pelvis, anat.hindL.hip, anat.hindL.stifle, anat.hindL.hock, anat.hindL.paw, anat.hindL.toe], '#33b5e5');
  line([anat.withers, anat.frontR.scapula, anat.frontR.shoulder, anat.frontR.elbow, anat.frontR.wrist, anat.frontR.toe], '#ff5d73');
  line([anat.pelvis, anat.hindR.hip, anat.hindR.stifle, anat.hindR.hock, anat.hindR.paw, anat.hindR.toe], '#ff5d73');
  line([anat.pelvis, ...anat.tailPts], '#b07cff');
  line([anat.pelvis, anat.lumbar, anat.chest, anat.neckMid, anat.occiput, anat.head, anat.hp(0, -1.2, 27.6)], '#EAB73C');
  ctx.restore();
}

// ==================== Main Unified Entry Point ====================

export interface WebGLMalikethHooks extends SdfExternalFxHooks {
  fallback?: (
    ctx: CanvasRenderingContext2D,
    model: Rig3DModelSpec,
    sdf: SdfRigSpec,
    pose: CatPoseData,
    stateTag: Rig3DStateTag,
    opts: SdfDrawOptions,
    solveSkeleton: (p: CatPoseData) => CatSkeleton,
    hooks: SdfExternalFxHooks
  ) => CatSkeleton;
}

export function drawWebGLMalikethAnimal(
  ctx: CanvasRenderingContext2D,
  model: Rig3DModelSpec,
  sdf: SdfRigSpec,
  pose: CatPoseData,
  stateTag: Rig3DStateTag,
  opts: SdfDrawOptions,
  solveSkeleton: (p: CatPoseData) => CatSkeleton,
  hooks: WebGLMalikethHooks = {}
): CatSkeleton {
  if (!sharedWebGLPetEngine.ensureReady()) {
    if (hooks.fallback) {
      return hooks.fallback(ctx, model, sdf, pose, stateTag, opts, solveSkeleton, hooks);
    }
    return solveSkeleton(pose);
  }

  const userScale = opts.scale ?? 1;
  const scale = userScale * (sdf.scale ?? model.skeleton.scale ?? 1);
  const sk = solveSkeleton(pose);
  const motion = sampleLivingMotion(ctx, pose, stateTag, opts);
  const anat = solveWolfAnatomy(sk, pose, sdf, stateTag, motion);
  const pal = sdf.palette;
  const ox = opts.x || 0;
  const oy = opts.y || 0;

  sharedWebGLPetEngine.beginFrame();
  buildMalikethMesh(sharedWebGLPetEngine, anat, pose, sdf, stateTag);

  // Clean orthographic frustum snugly framing b008b10 canine proportions & sweeping white mane
  const camW = 224;
  const camH = 224;
  const upOff = 44;

  // 1. Soft 2D projected ground shadow & native back-layer FX
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  if (opts.shadow !== false) {
    drawWolfGroundShadow(ctx, pose, anat);
  }
  if (opts.fx !== false && hooks.drawCatFx) {
    hooks.drawCatFx(ctx, pose, { layer: 'back' }, sk);
  }
  ctx.restore();

  // 2. Rasterize & composite 2x-SSAA hardware Z-buffered Maliketh with redesigned mask & flush skin armor!
  const skinPal: SkinPalette = {
    fur: hexToRgb01(pal.fur),
    furShade: hexToRgb01(pal.furShade),
    armor: hexToRgb01(pal.armor),
    armorShade: hexToRgb01(pal.armorShade),
    gold: hexToRgb01(pal.gold),
    ink: hexToRgb01(pal.outline),
    blush: hexToRgb01(pal.blush || '#F498AA'),
  };
  const isHappy = stateTag === 'sit' || stateTag === 'purr360' || (pose.eyes?.happy || 0) > 0.25 ? 1 : 0;

  sharedWebGLPetEngine.flushTo2D(ctx, ox, oy, scale, camW, camH, upOff, skinPal, {
    sitUp: anat.up,
    happy: isHappy,
    outline: opts.outline !== false,
    rim: opts.rim !== false,
    inkWidth: 1.95,
    stickerWidth: 0,
    inkColor: '#1C1A20',
    stickerColor: pal.sticker,
    auraMode: 'black-ink',
    ember: motion.ember,
    timeSec: motion.timeSec,
  });

  // 3. 2D Front Overlays (dizzy spirals, forehead spinner, native CatFX, AWOO! speech, Show bones)
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  drawHead2DOverlays(ctx, pose, anat, pal);

  if (opts.fx !== false) {
    const fx = pose.fx || ({} as CatPoseData['fx']);
    const customSpeech = model.face?.speech;
    const viewLocal: [number, number, number, number] | undefined = opts.view
      ? [
          (opts.view[0] - ox) / scale,
          (opts.view[1] - oy) / scale,
          (opts.view[2] - ox) / scale,
          (opts.view[3] - oy) / scale,
        ]
      : undefined;

    if (hooks.drawCatFx) {
      const fxPose = customSpeech ? { ...pose, fx: { ...fx, meow: 0 } } : pose;
      hooks.drawCatFx(ctx, fxPose, { layer: 'front', view: viewLocal }, sk);
    }

    if (customSpeech && (fx.meow || 0) > 0.01 && hooks.drawSpeech) {
      const loud = fx.loud == null ? 1 : clamp(fx.loud, 0, 1);
      const word = loud > 0.5 ? customSpeech.loud : customSpeech.soft;
      hooks.drawSpeech(
        ctx,
        toObj(anat.head),
        sk.headAxes.z.x,
        word,
        clamp(fx.meow, 0, 1),
        loud,
        fx.boil || 0,
        viewLocal
      );
    }
  }

  if (opts.debug) {
    drawCanineDebugBones(ctx, anat, scale);
  }

  ctx.restore();
  return sk;
}
