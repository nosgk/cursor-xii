/**
 * Crisp 2x-SSAA WebGL2 MRT Skeletal Renderer for Maliketh (玛利喀斯).
 *
 * Built from `b008b10`'s beloved canine-anatomy silhouette with hardware 24-bit Z-buffer:
 *  - Proud, upright athletic wolf-hound stance (taller pelvis & upright digitigrade Z-hindlegs,
 *    NEVER crouched/sprawled, while still grounding naturally on sit/sleep/lieDown/roll)
 *  - Enlarged expressive wolf head & prominent snout with sculpted gothic crown peak + smooth
 *    flush world-space gothic visor mask (sweeping eye-arch, sharp nose-bridge beak, broad curved
 *    cheek shields, crisp uniform gold rim & single center crest — ZERO forehead dots, ZERO back strap)
 *  - Flush procedural GPU `fwidth()` skin-texture armor on torso, limbs, ears, and tied-plume tail
 *  - Unified fluffy white lion-wolf cloud mane (`PID_MANE = 8`) with ZERO internal spiderweb lines
 *  - 6-layer living-creature secondary motion (organic chest breathing, stride spine undulation,
 *    real-time damped spring inertia on mane/tail/head, expressive ear bounce & listening micro-twitches,
 *    natural traveling tail wag wave, and dynamic canine paw wrist flexion)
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
const HEAD_BOOST = 1.18; // Enlarged bold wolf head & snout (+18% over base CatRig head scale!)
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

interface LiveSpringState {
  lastMs: number;
  lastYaw: number;
  lastChestY: number;
  lastX: number;
  lastY: number;
  turnDrag: number;
  bounceDrag: number;
  speedDrag: number;
}

interface LivingMotion {
  /** Smooth respiratory expansion (-1..+1) */
  breath: number;
  /** Slight phase-lagged breath for head/mane follow-through (-1..+1) */
  breathLag: number;
  /** Continuous harmonic clock (radians) for wagging & mane wave */
  wagRad: number;
  /** Continuous mane ripple clock (radians) */
  maneRad: number;
  /** Damped lateral turn drag (-1..+1) so mane & tail trail organically behind turns */
  turnDrag: number;
  /** Damped vertical bounce follow-through (-1..+1) for ears, mane & tail */
  bounceDrag: number;
  /** Forward motion wind-stream factor (0..1) */
  speedDrag: number;
  /** Expressive ear micro-pitch & splay adjustments for Left & Right ears */
  earLOff: { pitch: number; splay: number };
  earROff: { pitch: number; splay: number };
  /** Gentle curious micro head roll/pitch/yaw */
  headRollAdd: number;
  headPitchAdd: number;
  headYawAdd: number;
  /** Subtle living lateral weight shift */
  weightShift: number;
  /** Subtle jaw relaxation / happy doggy breathing */
  jawBreath: number;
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

  let breathRad: number;
  let wagRad: number;
  let maneRad: number;
  let earRad: number;
  let turnDrag = 0;
  let bounceDrag = 0;
  let speedDrag = isRun ? 0.85 : isWalk ? 0.35 : 0;

  if (isDeterministic) {
    // Pure seamless loop driven by opts.phase (0..1) so 16-frame Sprite Sheets & Dock icons loop with ZERO pop!
    const ph = opts.phase || 0;
    breathRad = ph * TAU * (isSleep ? 1 : 2);
    wagRad = ph * TAU * (isExcited ? 2 : 1);
    maneRad = ph * TAU * (isRun || isWalk ? 2 : 1);
    earRad = ph * TAU;
    bounceDrag = isRun ? Math.sin(ph * TAU * 2 - 0.6) * 0.55 : isWalk ? Math.sin(ph * TAU * 2 - 0.5) * 0.25 : 0;
  } else {
    // Real-time interactive Play & Desktop Overlay: smooth wall-clock living micro-motions + spring physics!
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tSec = nowMs * 0.001;
    const ox = opts.x || 0;
    const oy = opts.y || 0;
    const yaw = pose.root.yaw || 0;
    const chestY = (pose.chest?.y || 28) + (pose.root?.y || 0);

    let st = liveDynamicsMap.get(ctx);
    if (!st || nowMs - st.lastMs > 400) {
      st = {
        lastMs: nowMs,
        lastYaw: yaw,
        lastChestY: chestY,
        lastX: ox,
        lastY: oy,
        turnDrag: 0,
        bounceDrag: 0,
        speedDrag: isRun ? 0.8 : isWalk ? 0.35 : 0,
      };
      liveDynamicsMap.set(ctx, st);
    } else {
      const dt = clamp((nowMs - st.lastMs) * 0.001, 0.004, 0.05);
      const dYaw = wrapAngleDelta(yaw, st.lastYaw);
      const dChestY = chestY - st.lastChestY;
      const movePx = Math.hypot(ox - st.lastX, oy - st.lastY) / Math.max(0.25, opts.scale || 1);

      const targetTurn = clamp(-dYaw / dt * 0.22, -1, 1);
      const targetBounce = clamp(-dChestY / dt * 0.022, -1, 1);
      const targetSpeed = clamp((movePx / dt) * 0.0045 + (isRun ? 0.72 : isWalk ? 0.28 : 0), 0, 1);

      const kTurn = 1 - Math.exp(-9.5 * dt);
      const kBounce = 1 - Math.exp(-11.0 * dt);
      const kSpeed = 1 - Math.exp(-7.0 * dt);
      st.turnDrag += (targetTurn - st.turnDrag) * kTurn;
      st.bounceDrag += (targetBounce - st.bounceDrag) * kBounce;
      st.speedDrag += (targetSpeed - st.speedDrag) * kSpeed;

      st.lastMs = nowMs;
      st.lastYaw = yaw;
      st.lastChestY = chestY;
      st.lastX = ox;
      st.lastY = oy;
    }

    turnDrag = st.turnDrag;
    bounceDrag = st.bounceDrag;
    speedDrag = st.speedDrag;

    const breathHz = isSleep ? 0.26 : isRun ? 1.05 : isExcited ? 0.75 : 0.44;
    const wagHz = isExcited ? 2.1 : isSit ? 0.92 : isRun ? 1.55 : isWalk ? 1.15 : isSleep ? 0.26 : 0.68;
    breathRad = tSec * TAU * breathHz;
    wagRad = tSec * TAU * wagHz;
    maneRad = tSec * TAU * (isRun ? 2.1 : isWalk ? 1.4 : 0.72);
    earRad = tSec * TAU * 0.34;
  }

  const breath = Math.sin(breathRad);
  const breathLag = Math.sin(breathRad - 0.55);

  // Expressive independent canine ear micro-twitches & stride bounce!
  const activeEar = isRoll ? 0 : 1;
  const twitchPulseL = Math.pow(Math.max(0, Math.sin(earRad * 1.13 + 0.4)), 14);
  const twitchPulseR = Math.pow(Math.max(0, Math.sin(earRad * 0.87 + 2.7)), 14);
  const runSweep = speedDrag * 0.28;
  const sleepDroop = isSleep ? 0.24 : 0;
  const alertPerk = isExcited ? -0.14 : 0;

  const earLOff = {
    pitch: (runSweep + bounceDrag * 0.16 + alertPerk + twitchPulseL * 0.16) * activeEar,
    splay: (sleepDroop + bounceDrag * 0.10 + twitchPulseL * 0.26 + turnDrag * 0.08) * activeEar,
  };
  const earROff = {
    pitch: (runSweep + bounceDrag * 0.16 + alertPerk + twitchPulseR * 0.16) * activeEar,
    splay: (sleepDroop + bounceDrag * 0.10 + twitchPulseR * 0.26 - turnDrag * 0.08) * activeEar,
  };

  // Gentle curious micro head-tilt, nod & living weight shift in calm poses
  const calm = isRoll || isSleep || stateTag === 'spinFall' ? 0 : isWalk || isRun ? 0.25 : 1.0;
  const headRollAdd = calm * (0.042 * Math.sin(earRad * 0.75) + turnDrag * 0.08);
  const headPitchAdd = calm * (0.028 * breathLag - bounceDrag * 0.06);
  const headYawAdd = calm * (0.048 * Math.sin(earRad * 0.52 + 1.1) - turnDrag * 0.14);
  const weightShift = calm * (isSit ? 0.55 : 0.95) * Math.sin(breathRad * 0.5 + 0.3);
  const jawBreath = isSleep || isRoll || (pose.mouth?.open || 0) > 0.1 ? 0 : (0.5 + 0.5 * breath) * (isSit || isExcited ? 0.065 : 0.025);

  return {
    breath,
    breathLag,
    wagRad,
    maneRad,
    turnDrag,
    bounceDrag,
    speedDrag,
    earLOff,
    earROff,
    headRollAdd,
    headPitchAdd,
    headYawAdd,
    weightShift,
    jawBreath,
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
const PID_EAR_L = 11;
const PID_EAR_R = 12;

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

  // Standing clearance: lift BOTH pelvis and chest cleanly higher so hindlegs stand tall & athletic (ZERO crouching!)
  // Meanwhile sit (up~1) stays solidly seated and sleep/lieDown/roll (y < 16) stay flat on floor!
  const pelClear = smooth(skPel[1] - floor, 16, 25) * (1 - up) * activeCanine;
  const cheClear = smooth(skChe[1] - floor, 16, 25) * (1 - up) * activeCanine;

  // Living breathing lift + subtle weight shift + playful paw-attack forward lean
  const breathLiftPel = (isRoll ? 0 : 0.45 * motion.breath) * (1 - up * 0.7);
  const breathLiftChe = isRoll ? 0 : 1.15 * motion.breath;
  const breathLiftHead = isRoll ? 0 : 1.10 * motion.breathLag;
  const attackLean = isAttack ? 2.6 * activeCanine : 0;

  const pelvis = v3AddScaled(
    v3AddScaled(
      v3AddScaled(skPel, [0, 1, 0], 10.6 * pelClear + breathLiftPel),
      torsoFrame.z,
      -1.4 * pelClear
    ),
    torsoFrame.x,
    motion.weightShift * 0.75 * activeCanine
  );

  const chest = v3AddScaled(
    v3AddScaled(
      v3AddScaled(skChe, [0, 1, 0], 9.2 * cheClear + 2.2 * up * activeCanine + breathLiftChe),
      torsoFrame.z,
      1.8 * cheClear + attackLean
    ),
    torsoFrame.x,
    motion.weightShift * activeCanine
  );

  const head = v3AddScaled(
    v3AddScaled(
      v3AddScaled(skHead, [0, 1, 0], 10.6 * cheClear + 3.4 * up * activeCanine + breathLiftHead),
      torsoFrame.z,
      4.4 * cheClear + 2.2 * up * activeCanine + attackLean * 1.15
    ),
    torsoFrame.x,
    motion.weightShift * 0.85 * activeCanine
  );

  const spineDir = v3Nrm(v3Sub(chest, pelvis), torsoFrame.z);
  const spineFrame = orthoFrame(spineDir, toTup(K.back));

  // Fluid stride spine flexion: lumbar arches softly during gathered stride & breathing, flattens on extended reach!
  const spineSpan = v3Len(v3Sub(chest, pelvis));
  const gatherFlex = clamp((31 - spineSpan) * 0.18, -1.6, 2.8) * activeCanine;
  const waistLift = (3.2 * (1 - up * 0.72) + 1.0 + gatherFlex + 0.55 * motion.breath) * activeCanine;
  const lumbar = v3AddScaled(v3Lerp(pelvis, chest, 0.45), spineFrame.y, waistLift);
  const withers = v3AddScaled(
    v3AddScaled(chest, spineFrame.y, 6.4 * (1 - up * 0.55) + 0.45 * motion.breath),
    spineFrame.z,
    -2.4 * (1 - up)
  );

  // Enlarged bold wolf head axes (`HEAD_BOOST = 1.18`) + lively subtle micro head-tilt/nod/turn-lead!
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

  // ---- 4-Segment Upright Athletic Canine Forelimbs ----
  const buildFrontLeg = (L: CatSkeleton['legFL'], side: number): WolfFrontLeg => {
    const scapula = v3AddScaled(
      v3AddScaled(v3AddScaled(chest, torsoFrame.x, side * 7.2), spineFrame.y, 5.4 * (1 - up * 0.45)),
      spineFrame.z,
      -2.6 * (1 - up)
    );
    const canShoulder = v3AddScaled(
      v3AddScaled(v3AddScaled(chest, torsoFrame.x, side * 8.8), spineFrame.y, -3.0 * (1 - up * 0.5)),
      torsoFrame.z,
      4.0 * (1 - up * 0.35) + 3.6 * up
    );
    const shoulder = v3Lerp(toTup(L.hip), canShoulder, activeCanine);
    const paw = toTup(L.paw);
    const foot = toTup(L.foot);
    const toe = toTup(L.toe);

    const pawLift = smooth(paw[1] - floor, 2.5, 13);
    const wristOffset = v3Lerp([0, 4.0, 0], v3Nrm(v3Sub(shoulder, paw), [0, 1, 0]), pawLift * 0.82);
    const wrist = v3AddScaled(paw, wristOffset, pawLift > 0.2 ? 3.5 : 1.0);

    // Taller athletic forelimb lengths matching lifted upright chest & hindquarters
    const lHum = mix(15.2, 12.6, up);
    const lFore = mix(17.6, 14.2, up);
    const elbowPole = v3Nrm(
      v3AddScaled(
        v3AddScaled(v3Mul(torsoFrame.z, -1.0), torsoFrame.y, -0.20 * (1 - up)),
        torsoFrame.x,
        side * (0.14 + 0.12 * pawLift)
      ),
      [0, 0, -1]
    );
    const canElbow = solve2BoneIK(shoulder, wrist, lHum, lFore, elbowPole);
    const elbow = v3Lerp(toTup(L.knee), canElbow, activeCanine);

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
      rScap: sdf.legs.front[0] * 0.92,
      rShld: sdf.legs.front[0] * 0.96,
      rElb: sdf.legs.front[1] * 0.88,
      rWri: sdf.legs.front[2] * 0.86,
    };
  };

  // ---- 4-Segment Proud Upright Digitigrade Wolf Hindlimbs (ZERO Crouching/Sprawling!) ----
  const buildHindLeg = (L: CatSkeleton['legBL'], poseLeg: CatPoseData['legBL'], side: number): WolfHindLeg => {
    const canHip = v3AddScaled(
      v3AddScaled(v3AddScaled(pelvis, torsoFrame.x, side * (9.2 + 1.6 * up)), spineFrame.y, -0.4),
      torsoFrame.z,
      1.0 * (1 - up) + 2.0 * up
    );
    const hip = v3Lerp(toTup(L.hip), canHip, activeCanine);
    const paw = toTup(L.paw);
    const foot = toTup(L.foot);
    const toe = toTup(L.toe);

    const pawLift = smooth(paw[1] - floor, 2.5, 13);
    const legCurl = clamp(poseLeg?.curl || 0, 0, 1);

    const legVec = v3Sub(paw, hip);
    const legDist = Math.max(8, v3Len(legVec));
    const legDown = v3Nrm(legVec, [0, -1, 0]);
    let legFwd = v3AddScaled(torsoFrame.z, legDown, -v3Dot(torsoFrame.z, legDown));
    if (v3Len(legFwd) < 0.15) legFwd = v3AddScaled(spineFrame.z, legDown, -v3Dot(spineFrame.z, legDown));
    legFwd = v3Nrm(legFwd, torsoFrame.z);

    // Tall, proud, springy digitigrade stance (gentle upright Z-angle, flexes dynamically during swing curl!)
    const stretchRelax = 1 - smooth(legDist, 32, 52) * 0.50;
    const stifleStand = v3AddScaled(
      v3AddScaled(
        v3AddScaled(hip, legDown, legDist * (0.35 - 0.05 * legCurl)),
        legFwd,
        4.8 * stretchRelax + 2.4 * legCurl
      ),
      torsoFrame.x,
      side * 1.4
    );
    const hockStand: Vec3 = v3AddScaled(
      v3AddScaled(
        v3AddScaled(hip, legDown, legDist * (0.63 - 0.06 * legCurl)),
        legFwd,
        -4.5 * stretchRelax - 1.2 * legCurl
      ),
      torsoFrame.x,
      side * 0.45
    );
    // Keep standing/walking hock cleanly elevated off the floor (proud upright metatarsus!)
    const minHockY = floor + (10.8 + 3.0 * legCurl) * pelClear + 4.8 * (1 - pelClear);
    if (hockStand[1] < minHockY && activeCanine > 0.5 && up < 0.45) {
      hockStand[1] = mix(hockStand[1], minHockY, 0.85);
    }

    // Authentic sitting dog haunch fold when up -> 1
    const stifleSit = v3AddScaled(
      v3AddScaled(v3AddScaled(hip, torsoFrame.z, 9.2), [0, 1, 0], 2.6),
      torsoFrame.x,
      side * 4.5
    );
    const hockSit = v3AddScaled(
      v3AddScaled([hip[0], floor + 4.6, hip[2]], torsoFrame.z, -2.2),
      torsoFrame.x,
      side * 2.6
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
      rHip: mix(sdf.legs.back[0], sdf.legs.backSit[0], up),
      rStifle: mix(sdf.legs.back[1], sdf.legs.backSit[1], up),
      rHock: sdf.legs.back[2] * 0.88,
      rAnkle: sdf.legs.back[2] * 0.84,
    };
  };

  // ---- Expressive Living Wolf Tail (Preserves CatClips Choreography + Traveling Organic Wag Wave!) ----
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
        ? 1.4
        : stateTag === 'purr360' || isAttack
          ? 10.5
          : up > 0.5
            ? 7.2
            : stateTag === 'run'
              ? 6.0
              : 7.5;
  const wagAmpUp = isRoll || isSleep ? 0.6 : stateTag === 'run' ? 5.5 : 3.2;

  for (let i = 0; i <= tn; i++) {
    const u = i / Math.max(1, tn);
    const raw = v3Add(toTup(sk.tail[i]), tailOffset);
    const uPow = Math.pow(u, 1.28);
    // Organic traveling S-wave from tail base -> fluffy brush tip + turn/bounce follow-through!
    const waveSide = (Math.sin(motion.wagRad - u * 2.9) * wagAmpSide + motion.turnDrag * 11.5) * uPow;
    const waveUp = (Math.cos(motion.wagRad * 2.0 - u * 2.4) * wagAmpUp + motion.bounceDrag * 7.5) * uPow;

    let pt: Vec3;
    if (wolfFlow > 0.02) {
      const sBack = 43.0 * u;
      const sUp = -2.4 * Math.sin(u * PI * 0.90) + 14.5 * Math.pow(u, 2.0) - 0.5 * u;
      const sSide = 5.2 * Math.sin(u * PI * 1.08 - 0.3) * uPow;
      const wolfP = v3AddScaled(
        v3AddScaled(v3AddScaled(tRoot, torsoFrame.z, -sBack), torsoFrame.y, sUp),
        torsoFrame.x,
        sSide
      );
      // Preserve 58% of CatClips's expressive per-clip tail animation while blending smooth wolf arc (42%)!
      pt = v3Lerp(raw, wolfP, wolfFlow * 0.44);
    } else {
      pt = raw;
    }

    pt = v3AddScaled(v3AddScaled(pt, torsoFrame.x, waveSide), torsoFrame.y, waveUp);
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
    jawAngle: clamp(pose.mouth?.open || 0, 0, 1.15) * 0.52 + motion.jawBreath,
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

// ==================== 3D Leaf-Curved Armored Wolf Ear & Dynamic 3D Wolf Paw ====================

function addArmoredLeafEar(
  eng: WebGLPetEngine,
  anat: WolfAnatomy,
  side: number,
  earPose: { pitch?: number; splay?: number },
  earOff: { pitch: number; splay: number },
  sdf: SdfRigSpec,
  mat: MatDef,
  partId: number
): void {
  const bLoc: Vec3 = [side * sdf.ears.base[0], sdf.ears.base[1], sdf.ears.base[2]];
  let tLoc: Vec3 = [side * sdf.ears.tip[0], sdf.ears.tip[1], sdf.ears.tip[2]];
  const dv = v3Sub(tLoc, bLoc);
  const a = -((earPose.pitch || 0) + earOff.pitch);
  const b = -((earPose.splay || 0) + earOff.splay) * side;
  let dy = dv[1] * Math.cos(a) - dv[2] * Math.sin(a);
  const dz = dv[1] * Math.sin(a) + dv[2] * Math.cos(a);
  const dx = dv[0] * Math.cos(b) - dy * Math.sin(b);
  dy = dv[0] * Math.sin(b) + dy * Math.cos(b);
  tLoc = [bLoc[0] + dx, bLoc[1] + dy, bLoc[2] + dz];

  // Anchor ear root seamlessly into the upper-outer corner of the gothic visor mask
  const rootLoc = v3Lerp(bLoc, [0, 8.4, 4.2], 0.14);
  const ebW = anat.hp(rootLoc[0], rootLoc[1], rootLoc[2]);
  const etW = anat.hp(tLoc[0], tLoc[1], tLoc[2]);
  const eAxis = v3Nrm(v3Sub(etW, ebW), anat.hy);
  const rawLat = v3Nrm(v3Cross(anat.hz, eAxis), anat.hy);
  const rawFwd = v3Nrm(v3Cross(eAxis, rawLat), anat.hz);
  const fwdSign = v3Dot(rawFwd, anat.hz) >= 0 ? 1 : -1;
  const fDir0 = v3Mul(rawFwd, fwdSign);
  const cTilt = Math.cos(0.46);
  const sTilt = Math.sin(0.46) * side;
  const eLat = v3Nrm(v3AddScaled(v3Mul(rawLat, cTilt), fDir0, -sTilt));
  const fDir = v3Nrm(v3AddScaled(v3Mul(fDir0, cTilt), rawLat, sTilt));

  const wLeaf = 6.4 * EFF_HEAD_SCALE;
  const tLeaf = 2.5 * EFF_HEAD_SCALE;
  const vSteps = 7;
  const uSeg = 12;

  const grid: Vec3[][] = [];
  const nGrid: Vec3[][] = [];
  const uvGrid: Vec4[][] = [];

  for (let i = 0; i <= vSteps; i++) {
    const v = i / vSteps;
    const widthProfile = Math.sin(Math.pow(v, 0.72) * PI * 0.94) * (1 - 0.14 * v) + 0.16 * (1 - v);
    const w = wLeaf * (v >= 0.999 ? 0.04 : widthProfile);
    const th = tLeaf * (1 - 0.76 * v);
    const center = v3AddScaled(v3Lerp(ebW, etW, v), fDir, -0.5 * v * v);
    const row: Vec3[] = [];
    const nRow: Vec3[] = [];
    const uRow: Vec4[] = [];
    for (let k = 0; k < uSeg; k++) {
      const ang = (TAU * k) / uSeg;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const cup = sa > 0 ? -0.45 * th * (1 - ca * ca) * Math.sin(v * PI) : 0;
      const pt = v3AddScaled(v3AddScaled(center, eLat, ca * w * side), fDir, sa * th + cup);
      const nrm = v3Nrm(v3AddScaled(v3Mul(eLat, ca * side * 0.45), fDir, sa));
      row.push(pt);
      nRow.push(nrm);
      uRow.push([6, v, ca, sa]);
    }
    grid.push(row);
    nGrid.push(nRow);
    uvGrid.push(uRow);
  }

  eng.record(mat, partId, () => {
    for (let i = 0; i < vSteps; i++) {
      for (let k = 0; k < uSeg; k++) {
        const k2 = (k + 1) % uSeg;
        eng.pushQuad(
          grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k],
          nGrid[i][k], nGrid[i][k2], nGrid[i + 1][k2], nGrid[i + 1][k],
          uvGrid[i][k], uvGrid[i][k2], uvGrid[i + 1][k2], uvGrid[i + 1][k]
        );
      }
    }
    const tipN = eAxis;
    const tipUV: Vec4 = [6, 1, 0, 0];
    for (let k = 0; k < uSeg; k++) {
      const k2 = (k + 1) % uSeg;
      eng.pushTri(etW, grid[vSteps][k], grid[vSteps][k2], tipN, nGrid[vSteps][k], nGrid[vSteps][k2], tipUV, uvGrid[vSteps][k], uvGrid[vSteps][k2]);
    }
  });
}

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

  // Plush white wolf paw palm + 3 rounded toes
  eng.addEllipsoid(toW, [0, 0.2, 0.2], [4.7, 3.3, 5.1], matFur, partId, { n: 14 });
  const toeSpecs: Array<[number, number, number]> = [
    [-2.85, 2.85, 2.32],
    [0.0, 3.95, 2.52],
    [2.85, 2.85, 2.32],
  ];
  for (const [ox, oz, r] of toeSpecs) {
    eng.addEllipsoid(toW, [ox, -0.35, oz], [r * 0.96, r * 0.85, r * 1.05], matFur, partId, { n: 10 });
    eng.addTube(
      [toW([ox, -0.7, oz + r * 0.72]), toW([ox, -1.55, oz + r * 1.48])],
      [0.74, 0.16],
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
  const matAccessory: MatDef = {
    base: hexToRgb01(pal.armor),
    shade: hexToRgb01(pal.armorShade),
    litMode: 1,
    matGroup: 2,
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
  const matTongue: MatDef = {
    base: hexToRgb01(pal.tongue || '#F08A98'),
    shade: hexToRgb01(pal.tongue || '#F08A98'),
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

    const wispDefs = [
      { len: 20.5, w: 5.7, spreadX: 0.04, curlX: 4.2, curlY: 2.8 },
      { len: 16.5, w: 4.8, spreadX: 0.48, curlX: 6.2, curlY: -1.4 },
      { len: 15.8, w: 4.6, spreadX: -0.44, curlX: -5.2, curlY: -2.2 },
    ];
    for (const wd of wispDefs) {
      const dir0 = v3Nrm(v3AddScaled(v3AddScaled(endDir, tf.x, wd.spreadX), tf.y, wd.curlY * 0.04));
      const samples = [0.0, 0.22, 0.46, 0.70, 0.88, 1.0];
      const wScale = [0.24, 0.88, 1.0, 0.76, 0.42, 0.10];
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

  // Smooth cranium sculpted with Maliketh's iconic pointed gothic crown gable (^) & subtle brow bevel!
  eng.addEllipsoid(headToW, [0, 0, 0], sdf.skull, matFur, PID_HEAD, {
    n: 30,
    shapeFn: (dx, dy, dz) => {
      const gable = Math.exp(-Math.pow(dx / 0.30, 2)) * Math.max(0, dy - 0.25) * Math.max(0, dz + 0.18);
      const cheekPinch = Math.exp(-Math.pow((Math.abs(dx) - 0.78) / 0.28, 2)) * Math.max(0, -dy) * 0.05;
      return [dx * (1 + cheekPinch), dy + gable * 0.28, dz + gable * 0.09];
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

    // Hinged 3D Lower Jaw (Mandible) pivoting smoothly on meow / howl + subtle living doggy breathing!
    const jAng = anat.jawAngle;
    const cj = Math.cos(jAng);
    const sj = Math.sin(jAng);
    const hY = -6.8;
    const hZ = 6.4;
    const jawToW = (lp: Vec3): Vec3 => {
      const ly = hY + lp[1] * cj - lp[2] * sj;
      const lz = hZ + lp[1] * sj + lp[2] * cj;
      return anat.hp(lp[0], ly, lz);
    };
    eng.addEllipsoid(
      jawToW,
      [0, -2.4, 12.2],
      [sdf.snout.radius[0] * 0.74, sdf.snout.radius[1] * 0.60, sdf.snout.radius[2] * 0.74],
      matFur,
      PID_HEAD,
      { n: 18 }
    );

    // Prominent Glossy Dark Canine Nose
    const nPos = sdf.snout.nosePos;
    const nR = sdf.snout.noseRadius;
    eng.addEllipsoid(headToW, nPos, [nR * 1.14, nR * 0.80, nR * 0.88], matInk, PID_HEAD, { n: 14 });

    // Expressive Wolf Mouth: Cute `ω` Smile + Happy Pink Blep OR Open Howling Maw + Pink Tongue + 4 White Fangs!
    const mOpen = clamp(pose.mouth?.open || 0, 0, 1.15);
    const mSmile = clamp(pose.eyes?.happy || 0, 0, 1);
    const isHappySit = stateTag === 'sit' || stateTag === 'purr360' || mSmile > 0.28;

    if (mOpen > 0.14) {
      eng.addEllipsoid(
        jawToW,
        [0, 0.3, 13.0],
        [5.4, 3.4 + mOpen * 2.0, 5.8],
        matMouth,
        PID_HEAD,
        { n: 14 }
      );
      eng.addEllipsoid(
        jawToW,
        [0, -0.35, 15.8],
        [3.7, 1.6, 4.9],
        matTongue,
        PID_HEAD,
        { n: 12 }
      );
      for (const s of [1, -1]) {
        eng.addTube(
          [headToW([s * 3.5, -6.4, 25.8]), headToW([s * 3.3, -9.0, 26.2])],
          [1.05, 0.22],
          matFang,
          PID_HEAD,
          6,
          1
        );
        eng.addTube(
          [jawToW([s * 2.7, 0.25, 17.8]), jawToW([s * 2.6, 2.25, 18.2])],
          [0.90, 0.20],
          matFang,
          PID_HEAD,
          6,
          1
        );
      }
    } else {
      eng.addTube(
        [headToW([0, nPos[1] - 1.6, nPos[2] - 0.5]), headToW([0, nPos[1] - 4.4, nPos[2] - 1.5])],
        [0.46, 0.40],
        matInk,
        PID_HEAD,
        6,
        1
      );
      for (const s of [1, -1]) {
        eng.addTube(
          [
            headToW([0, nPos[1] - 4.4, nPos[2] - 1.5]),
            headToW([s * 2.7, nPos[1] - 5.1, nPos[2] - 2.5]),
            headToW([s * 5.1, nPos[1] - 4.0 + mSmile * 0.8, nPos[2] - 4.2]),
          ],
          [0.40, 0.44, 0.34],
          matInk,
          PID_HEAD,
          6,
          2
        );
      }
      if (isHappySit) {
        eng.addEllipsoid(
          headToW,
          [0, nPos[1] - 5.7, nPos[2] - 1.8],
          [2.35, 1.5, 2.1],
          matTongue,
          PID_HEAD,
          { n: 10 }
        );
      }
    }
  }

  // ==================== 5. UNIFIED FLOWING WHITE LION-WOLF MANE (PID_MANE = 8, Living Wind & Bounce!) ====================
  const maneSc = anat.isRoll ? 0.34 : 1.0;
  const flutterAmp = anat.isRoll ? 0 : 0.08 + motion.speedDrag * 0.09;

  // Plump occipital/neck fur cloud core behind mask so 180° & +132° back views are lush & seamless
  eng.addEllipsoid(
    headToW,
    [0, 4.0, -12.2],
    [14.6 * maneSc, 13.8 * maneSc, 10.8 * maneSc],
    matFur,
    PID_MANE,
    { n: 18 }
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
      const phaseOff = pi * 0.72 + sgn * 0.85;
      const flutter = Math.sin(motion.maneRad + phaseOff) * flutterAmp;
      const bounceLift = motion.bounceDrag * 0.14 + motion.breathLag * 0.04;
      const dx = pl.dir[0] * sgn + flutter * 0.35 + motion.turnDrag * 0.16;
      const dy = pl.dir[1] + flutter * 0.25 + bounceLift;
      const dz = pl.dir[2] - motion.speedDrag * 0.16;

      if (pl.bone === 'head') {
        orig = anat.hp(pl.pos[0] * sgn, pl.pos[1], pl.pos[2]);
        wdir = v3Nrm(
          v3AddScaled(v3AddScaled(v3Mul(anat.hx, dx), anat.hy, dy), anat.hz, dz),
          v3Mul(anat.hz, -1)
        );
        wup = anat.hy;
        wside = anat.hx;
        scB = EFF_HEAD_SCALE * 0.94 * maneSc;
      } else {
        const anchor = pl.bone === 'neck' ? anat.neckMid : anat.withers;
        orig = v3AddScaled(
          v3AddScaled(v3AddScaled(anchor, anat.torsoFrame.x, pl.pos[0] * sgn), anat.torsoFrame.y, pl.pos[1]),
          anat.torsoFrame.z,
          pl.pos[2] - 2.0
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
        scB = maneSc * 1.04;
      }

      const Ltot = pl.length * 1.10 * scB;
      const wBase = pl.radii[0] * 0.92 * scB;
      const uList = [0.0, 0.22, 0.46, 0.70, 0.88, 1.0];
      const wMult = [0.96, 0.92, 0.76, 0.48, 0.24, 0.06];
      const pts: Vec3[] = [];
      const rads: number[] = [];
      for (let si = 0; si < uList.length; si++) {
        const u = uList[si];
        // Progressive tip ripple + damped inertia drag so mane locks billow organically!
        const tipRippleY = Math.sin(motion.maneRad - u * 2.6 + phaseOff) * (1.8 + motion.speedDrag * 1.6) * u * u;
        const tipRippleX = (Math.cos(motion.maneRad * 0.85 - u * 2.2 + phaseOff) * 1.4 + motion.turnDrag * 4.5) * u * u;
        const bend = pl.curve * Ltot * (u * u * 0.85 + Math.sin(u * PI) * 0.16) + tipRippleY;
        const pCur = v3AddScaled(v3AddScaled(v3AddScaled(orig, wdir, u * Ltot), wup, bend), wside, tipRippleX);
        if (!anat.isRoll && pCur[1] < anat.floor + 3.2) pCur[1] = anat.floor + 3.2;
        pts.push(pCur);
        rads.push(wBase * wMult[si]);
      }
      eng.addTube(pts, rads, matFur, PID_MANE, 12, 2);
    }
  }

  // ==================== 6. Expressive Swept-Back Armored Wolf Ears (Bounce + Listening Twitches!) ====================
  addArmoredLeafEar(eng, anat, 1, pose.earL || {}, motion.earLOff, sdf, matAccessory, PID_EAR_L);
  addArmoredLeafEar(eng, anat, -1, pose.earR || {}, motion.earROff, sdf, matAccessory, PID_EAR_R);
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
  line([anat.pelvis, anat.lumbar, anat.chest, anat.neckMid, anat.occiput, anat.head, anat.hp(0, -1.5, 30.8)], '#EAB73C');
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

  // Clean orthographic frustum accommodating enlarged head, proud upright hindlegs & flowing mane
  const camW = 242;
  const camH = 242;
  const upOff = 50;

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
    inkWidth: model.skeleton.outlineWidth ?? 1.9,
    stickerWidth: model.skeleton.stickerWidth ?? 2.8,
    inkColor: pal.outline,
    stickerColor: pal.sticker,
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
