import type { ClipId, ClipMeta, EyeStyle, LegJoints, RigPose, Vec3 } from './types';
import type { SpeciesProfile } from './species';
import {
  TAU,
  add3,
  clamp,
  easeInOutSine,
  easeOutCubic,
  lerp,
  lerp3,
  rotX,
  rotY,
  rotZ,
  smoothstep,
  solveLegChain,
  vec3,
} from './math3d';

export const CLIP_LIST: ClipMeta[] = [
  { id: 'idle', label: 'Idle', stripFrames: 16, totalFrames: 32, durationSec: 4.0, loop: true },
  { id: 'walk', label: 'Walk', stripFrames: 16, totalFrames: 16, durationSec: 0.72, loop: true },
  { id: 'run', label: 'Run', stripFrames: 12, totalFrames: 12, durationSec: 0.44, loop: true },
  { id: 'sit', label: 'Sit', stripFrames: 16, totalFrames: 32, durationSec: 4.0, loop: true },
  { id: 'loading', label: 'Loading', stripFrames: 16, totalFrames: 32, durationSec: 3.2, loop: true },
  { id: 'lie-down', label: 'Lie down', stripFrames: 16, totalFrames: 32, durationSec: 2.1, loop: false },
  { id: 'sleep', label: 'Sleep', stripFrames: 16, totalFrames: 32, durationSec: 3.6, loop: true },
  { id: 'wake-up', label: 'Wake up', stripFrames: 16, totalFrames: 42, durationSec: 2.8, loop: false },
  { id: 'left-paw', label: 'Left paw', stripFrames: 16, totalFrames: 16, durationSec: 0.42, loop: false },
  { id: 'right-paw', label: 'Right paw', stripFrames: 16, totalFrames: 16, durationSec: 0.42, loop: false },
  { id: 'both-paws', label: 'Both paws', stripFrames: 16, totalFrames: 20, durationSec: 0.52, loop: false },
  { id: 'spin-fall', label: 'Spin and fall', stripFrames: 16, totalFrames: 48, durationSec: 3.6, loop: false },
  { id: 'purr-turn', label: 'Purr and turn', stripFrames: 16, totalFrames: 40, durationSec: 2.6, loop: true },
  { id: 'stretch', label: 'Stretch', stripFrames: 16, totalFrames: 24, durationSec: 2.8, loop: true },
  { id: 'meow', label: 'Meow', stripFrames: 16, totalFrames: 28, durationSec: 1.1, loop: false },
  { id: 'roll', label: 'Roll', stripFrames: 16, totalFrames: 24, durationSec: 0.64, loop: true },
];

export const CLIP_MAP: Record<ClipId, ClipMeta> = Object.fromEntries(
  CLIP_LIST.map((c) => [c.id, c])
) as Record<ClipId, ClipMeta>;

const TAIL_SEGMENTS = 12;

interface RawPose {
  pelvis: Vec3;
  midBack: Vec3;
  chest: Vec3;
  neck: Vec3;
  head: Vec3;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  bodyRoll: number;
  bodyPitch: number;
  bodyYawOffset: number;
  bodyOffset: Vec3;
  earBounce: number;
  earBack: number;
  pawFL: Vec3;
  pawFR: Vec3;
  pawBL: Vec3;
  pawBR: Vec3;
  tailLift: number;     // 0=flat on ground, 1=upright curved
  tailSway: number;     // lateral wag
  tailCurl: number;     // hook curl at tip
  tailWrapSide: number; // wrap around side for sit/sleep (0..1)
  tailStraight: number; // 0..1 straight vertical tail
  eyeStyle: EyeStyle;
  mouthOpen: number;
  pawSwatSide: 'none' | 'left' | 'right' | 'both';
  pawSwatPhase: number;
  loadingPhase: number;
  meowBubble: number;
  purrPhase: number;
  dizzyPhase: number;
  sleepZzzPhase: number;
  rollCompact: number;
  rollSpin: number;
  shadowScale: number;
}

/**
 * Plush low-belly chibi standing posture matching reference silhouette:
 * - Low belly clearance (~0.32), short rounded stubby paws, large snugly-seated head.
 */
function makeBaseStand(sp: SpeciesProfile): RawPose {
  const sx = sp.spineScale;
  const ly = 0.25 * sp.legScale + 0.14; // Low, chunky, plush center of gravity!
  const zSpread = 0.16 * sp.bodyRadius;
  return {
    pelvis: vec3(-0.3 * sx, ly + 0.03, 0),
    midBack: vec3(-0.08 * sx, ly + 0.05, 0),
    chest: vec3(0.15 * sx, ly + 0.06, 0),
    neck: vec3(0.24 * sx, ly + 0.18, 0),
    head: vec3(0.28 * sx, ly + 0.37, 0),
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    bodyYawOffset: 0,
    bodyOffset: vec3(0, 0, 0),
    earBounce: 0,
    earBack: 0,
    pawFL: vec3(0.22 * sx, 0.05, -zSpread),
    pawFR: vec3(0.22 * sx, 0.05, zSpread),
    pawBL: vec3(-0.27 * sx, 0.05, -zSpread),
    pawBR: vec3(-0.27 * sx, 0.05, zSpread),
    tailLift: 0.94,
    tailSway: 0,
    tailCurl: 0.26,
    tailWrapSide: 0,
    tailStraight: 0,
    eyeStyle: 'open',
    mouthOpen: 0,
    pawSwatSide: 'none',
    pawSwatPhase: 0,
    loadingPhase: -1,
    meowBubble: 0,
    purrPhase: -1,
    dizzyPhase: -1,
    sleepZzzPhase: -1,
    rollCompact: 0,
    rollSpin: 0,
    shadowScale: 1.0,
  };
}

function makeSitPose(sp: SpeciesProfile, t: number): RawPose {
  const p = makeBaseStand(sp);
  const sx = sp.spineScale;
  const breath = Math.sin(t * TAU) * 0.015;
  const zSpread = 0.15 * sp.bodyRadius;

  p.pelvis = vec3(-0.14 * sx, 0.22, 0);
  p.midBack = vec3(-0.06 * sx, 0.36 + breath * 0.5, 0);
  p.chest = vec3(0.04 * sx, 0.52 + breath, 0);
  p.neck = vec3(0.08 * sx, 0.63 + breath, 0);
  p.head = vec3(0.11 * sx, 0.82 + breath * 1.1, 0);

  p.pawFL = vec3(0.16 * sx, 0.05, -zSpread * 0.68);
  p.pawFR = vec3(0.16 * sx, 0.05, zSpread * 0.68);
  p.pawBL = vec3(-0.14 * sx, 0.06, -zSpread * 1.08);
  p.pawBR = vec3(-0.14 * sx, 0.06, zSpread * 1.08);

  p.tailLift = 0.06;
  p.tailSway = Math.sin(t * TAU) * 0.2;
  p.tailCurl = 0.32;
  p.tailWrapSide = 0.64;
  p.shadowScale = 0.94;

  if ((t > 0.38 && t < 0.43) || (t > 0.84 && t < 0.89)) {
    p.eyeStyle = 'blink';
  }
  return p;
}

function makeStandingRearPose(sp: SpeciesProfile): RawPose {
  const p = makeBaseStand(sp);
  const sx = sp.spineScale;
  const zSpread = 0.17 * sp.bodyRadius;

  // Cute bipedal standing pose on wide-planted stubby hind feet (arms kept below chin!)
  p.pelvis = vec3(-0.08 * sx, 0.25, 0);
  p.midBack = vec3(-0.03 * sx, 0.44, 0);
  p.chest = vec3(0.02 * sx, 0.62, 0);
  p.neck = vec3(0.04 * sx, 0.76, 0);
  p.head = vec3(0.06 * sx, 0.96, 0);

  p.pawBL = vec3(-0.06 * sx, 0.05, -zSpread * 1.12);
  p.pawBR = vec3(-0.06 * sx, 0.05, zSpread * 1.12);
  p.pawFL = vec3(0.14 * sx, 0.42, -zSpread * 1.55);
  p.pawFR = vec3(0.14 * sx, 0.42, zSpread * 1.55);

  p.tailLift = 0.96;
  p.tailStraight = 0.8;
  p.shadowScale = 0.86;
  return p;
}

function makeSleepPose(sp: SpeciesProfile, t: number): RawPose {
  const p = makeBaseStand(sp);
  const sx = sp.spineScale;
  const breath = Math.sin(t * TAU) * 0.022;
  const zSpread = 0.14 * sp.bodyRadius;

  // Compact cozy sleeping loaf with head tucked on paws
  p.pelvis = vec3(-0.24 * sx, 0.19, 0.05);
  p.midBack = vec3(-0.04 * sx, 0.25 + breath, -0.05);
  p.chest = vec3(0.15 * sx, 0.22 + breath * 0.85, -0.02);
  p.neck = vec3(0.23 * sx, 0.22 + breath * 0.6, 0.04);
  p.head = vec3(0.27 * sx, 0.24 + breath * 0.5, 0.11);
  p.headYaw = 0.36;
  p.headPitch = -0.18;
  p.headRoll = 0.1;

  p.pawFL = vec3(0.24 * sx, 0.05, -zSpread * 0.3);
  p.pawFR = vec3(0.3 * sx, 0.05, zSpread * 0.55);
  p.pawBL = vec3(-0.18 * sx, 0.05, -zSpread * 0.75);
  p.pawBR = vec3(-0.12 * sx, 0.05, zSpread * 0.85);

  p.tailLift = 0.03;
  p.tailSway = Math.sin(t * TAU) * 0.04;
  p.tailCurl = 0.84;
  p.tailWrapSide = 0.96;
  p.eyeStyle = 'sleep';
  p.sleepZzzPhase = t;
  p.shadowScale = 1.1;
  return p;
}

function lerpRawPose(a: RawPose, b: RawPose, t: number): RawPose {
  const k = clamp(t, 0, 1);
  return {
    pelvis: lerp3(a.pelvis, b.pelvis, k),
    midBack: lerp3(a.midBack, b.midBack, k),
    chest: lerp3(a.chest, b.chest, k),
    neck: lerp3(a.neck, b.neck, k),
    head: lerp3(a.head, b.head, k),
    headYaw: lerp(a.headYaw, b.headYaw, k),
    headPitch: lerp(a.headPitch, b.headPitch, k),
    headRoll: lerp(a.headRoll, b.headRoll, k),
    bodyRoll: lerp(a.bodyRoll, b.bodyRoll, k),
    bodyPitch: lerp(a.bodyPitch, b.bodyPitch, k),
    bodyYawOffset: lerp(a.bodyYawOffset, b.bodyYawOffset, k),
    bodyOffset: lerp3(a.bodyOffset, b.bodyOffset, k),
    earBounce: lerp(a.earBounce, b.earBounce, k),
    earBack: lerp(a.earBack, b.earBack, k),
    pawFL: lerp3(a.pawFL, b.pawFL, k),
    pawFR: lerp3(a.pawFR, b.pawFR, k),
    pawBL: lerp3(a.pawBL, b.pawBL, k),
    pawBR: lerp3(a.pawBR, b.pawBR, k),
    tailLift: lerp(a.tailLift, b.tailLift, k),
    tailSway: lerp(a.tailSway, b.tailSway, k),
    tailCurl: lerp(a.tailCurl, b.tailCurl, k),
    tailWrapSide: lerp(a.tailWrapSide, b.tailWrapSide, k),
    tailStraight: lerp(a.tailStraight, b.tailStraight, k),
    eyeStyle: k < 0.5 ? a.eyeStyle : b.eyeStyle,
    mouthOpen: lerp(a.mouthOpen, b.mouthOpen, k),
    pawSwatSide: k < 0.5 ? a.pawSwatSide : b.pawSwatSide,
    pawSwatPhase: lerp(a.pawSwatPhase, b.pawSwatPhase, k),
    loadingPhase: k < 0.5 ? a.loadingPhase : b.loadingPhase,
    meowBubble: lerp(a.meowBubble, b.meowBubble, k),
    purrPhase: k < 0.5 ? a.purrPhase : b.purrPhase,
    dizzyPhase: k < 0.5 ? a.dizzyPhase : b.dizzyPhase,
    sleepZzzPhase: k < 0.5 ? a.sleepZzzPhase : b.sleepZzzPhase,
    rollCompact: lerp(a.rollCompact, b.rollCompact, k),
    rollSpin: lerp(a.rollSpin, b.rollSpin, k),
    shadowScale: lerp(a.shadowScale, b.shadowScale, k),
  };
}

function buildStretchRaw(sp: SpeciesProfile, t: number): RawPose {
  const p = makeBaseStand(sp);
  const sx = sp.spineScale;
  const zSpread = 0.15 * sp.bodyRadius;
  const tug = Math.sin(t * TAU) * 0.5 + 0.5;

  // Classic play-bow: rump high, straight upright tail, chest low, front paws stretched far forward!
  p.pelvis = vec3(-0.3 * sx, 0.5 + tug * 0.04, 0);
  p.midBack = vec3(-0.04 * sx, 0.34, 0);
  p.chest = vec3(0.22 * sx, 0.21 + (1 - tug) * 0.03, 0);
  p.neck = vec3(0.32 * sx, 0.29, 0);
  p.head = vec3(0.39 * sx, 0.42 + (1 - tug) * 0.02, 0);
  p.headPitch = 0.15;

  p.pawFL = vec3((0.49 + tug * 0.11) * sx, 0.04, -zSpread * 0.85);
  p.pawFR = vec3((0.46 + tug * 0.11) * sx, 0.04, zSpread * 0.85);
  p.pawBL = vec3(-0.32 * sx, 0.05, -zSpread);
  p.pawBR = vec3(-0.32 * sx, 0.05, zSpread);

  p.tailLift = 1.05;
  p.tailStraight = 0.92;
  p.tailSway = Math.sin(t * TAU) * 0.15;
  p.shadowScale = 1.12;
  return p;
}

function evaluateRaw(clip: ClipId, rawPhase: number, sp: SpeciesProfile): RawPose {
  const t = ((rawPhase % 1) + 1) % 1;
  const sx = sp.spineScale;
  const zSpread = 0.16 * sp.bodyRadius;

  switch (clip) {
    case 'idle': {
      const p = makeBaseStand(sp);
      const b = Math.sin(t * TAU) * 0.018;
      p.midBack.y += b;
      p.chest.y += b * 1.1;
      p.neck.y += b * 1.1;
      p.head.y += b * 1.2;
      p.headYaw = Math.sin(t * TAU * 0.5) * 0.07;
      p.headRoll = Math.sin(t * TAU) * 0.035;
      p.tailSway = Math.sin(t * TAU) * 0.28;
      p.tailCurl = 0.26 + Math.sin(t * TAU * 2) * 0.06;
      if ((t > 0.34 && t < 0.39) || (t > 0.84 && t < 0.89)) {
        p.eyeStyle = 'blink';
      }
      return p;
    }

    case 'walk': {
      const p = makeBaseStand(sp);
      const isHopper = sp.id === 'rabbit';
      const stride = (isHopper ? 0.22 : 0.2) * Math.max(0.75, sp.legScale);
      const lift = (isHopper ? 0.15 : 0.1) * Math.max(0.7, sp.legScale);

      const step = (phaseOffset: number, base: Vec3): Vec3 => {
        const ph = (t + phaseOffset) % 1;
        const swing = ph < 0.5 ? ph * 2 : 1 - (ph - 0.5) * 2;
        const xOff = lerp(-stride, stride, swing);
        const yOff = ph < 0.5 ? Math.sin(ph * 2 * Math.PI) * lift : 0;
        return vec3(base.x + xOff, base.y + yOff, base.z);
      };

      if (isHopper) {
        const hop = Math.sin(t * TAU);
        const air = Math.max(0, hop) * 0.16;
        p.pawFL = step(0.0, p.pawFL);
        p.pawFR = step(0.04, p.pawFR);
        p.pawBL = step(0.45, p.pawBL);
        p.pawBR = step(0.49, p.pawBR);
        p.bodyOffset.y = air;
        p.bodyPitch = Math.cos(t * TAU) * 0.14;
        p.earBounce = -Math.cos(t * TAU) * 0.24;
        p.shadowScale = 1 - air * 0.9;
      } else {
        p.pawFL = step(0.0, p.pawFL);
        p.pawBR = step(0.08, p.pawBR);
        p.pawFR = step(0.5, p.pawFR);
        p.pawBL = step(0.58, p.pawBL);

        const bob = Math.abs(Math.sin(t * TAU)) * 0.036;
        p.pelvis.y += bob * 0.8;
        p.midBack.y += bob;
        p.chest.y += bob * 0.9;
        p.neck.y += bob * 0.7;
        p.head.y += bob * 0.5;
        p.headRoll = Math.sin(t * TAU) * 0.045;
        p.bodyRoll = Math.sin(t * TAU) * 0.05;
        p.earBounce = Math.sin(t * TAU * 2) * 0.1;
      }
      p.tailLift = 0.98;
      p.tailSway = Math.sin(t * TAU) * 0.34;
      return p;
    }

    case 'run': {
      const p = makeBaseStand(sp);
      const a = t * TAU;
      const bound = Math.sin(a);
      const air = Math.max(0, Math.sin(a - 0.3)) * 0.22;
      const stretch = Math.cos(a) * 0.2 * sx;
      const stride = 0.32 * Math.max(0.75, sp.legScale);

      p.bodyOffset.y = air;
      p.bodyPitch = bound * 0.18;
      p.pelvis.x -= stretch * 0.55;
      p.chest.x += stretch * 0.55;
      p.neck.x += stretch * 0.65;
      p.head.x += stretch * 0.78;
      p.head.y -= 0.03;
      p.earBack = 0.3 + Math.max(0, bound) * 0.14;
      p.earBounce = bound * 0.2;

      const frontSwing = Math.sin(a);
      const backSwing = Math.sin(a + Math.PI * 0.85);
      p.pawFL = vec3(
        p.pawFL.x + frontSwing * stride,
        0.04 + Math.max(0, Math.cos(a)) * 0.16,
        -zSpread
      );
      p.pawFR = vec3(
        p.pawFR.x + Math.sin(a - 0.32) * stride,
        0.04 + Math.max(0, Math.cos(a - 0.32)) * 0.16,
        zSpread
      );
      p.pawBL = vec3(
        p.pawBL.x + backSwing * stride,
        0.04 + Math.max(0, Math.cos(a + Math.PI * 0.85)) * 0.16,
        -zSpread
      );
      p.pawBR = vec3(
        p.pawBR.x + Math.sin(a + Math.PI * 0.55) * stride,
        0.04 + Math.max(0, Math.cos(a + Math.PI * 0.55)) * 0.16,
        zSpread
      );

      p.tailLift = 0.44;
      p.tailSway = Math.sin(a) * 0.22;
      p.tailCurl = 0.1;
      p.eyeStyle = 'wide';
      p.shadowScale = clamp(1 - air * 1.15, 0.66, 1.04);
      return p;
    }

    case 'sit': {
      return makeSitPose(sp, t);
    }

    case 'loading': {
      const p = makeSitPose(sp, t);
      p.headPitch = -0.04 + Math.sin(t * TAU) * 0.03;
      p.headRoll = Math.sin(t * TAU) * 0.06;
      p.eyeStyle = 'open';
      p.loadingPhase = t;
      return p;
    }

    case 'lie-down': {
      const sit = makeSitPose(sp, 0);
      const slp = makeSleepPose(sp, 0);
      slp.sleepZzzPhase = -1;
      const k = easeInOutSine(t);
      const out = lerpRawPose(sit, slp, k);
      // Half-lidded squinting eyes as cat settles into loaf before full Sleep!
      out.eyeStyle = k < 0.35 ? 'open' : k < 0.85 ? 'squint' : 'sleep';
      out.sleepZzzPhase = -1;
      return out;
    }

    case 'sleep': {
      return makeSleepPose(sp, t);
    }

    case 'wake-up': {
      const slp = makeSleepPose(sp, 0);
      slp.sleepZzzPhase = -1;
      const stretch = buildStretchRaw(sp, 0.35);
      const stand = makeBaseStand(sp);
      if (t < 0.25) {
        const k = easeInOutSine(t / 0.25);
        const mid = lerpRawPose(slp, stand, k * 0.35);
        mid.eyeStyle = t < 0.1 ? 'sleep' : t < 0.18 ? 'squint' : 'wide';
        mid.sleepZzzPhase = -1;
        return mid;
      } else if (t < 0.68) {
        const k = smoothstep(0.25, 0.52, t);
        const out = lerpRawPose(lerpRawPose(slp, stand, 0.35), stretch, k);
        out.eyeStyle = t > 0.34 && t < 0.56 ? 'happy' : 'open';
        out.sleepZzzPhase = -1;
        return out;
      } else {
        const k = easeInOutSine((t - 0.68) / 0.32);
        const out = lerpRawPose(stretch, stand, k);
        out.eyeStyle = 'open';
        out.sleepZzzPhase = -1;
        return out;
      }
    }

    case 'left-paw':
    case 'right-paw': {
      // Iconic bipedal stance batting briskly OUT to the side below chin height (never blocking eyes!)
      const p = makeStandingRearPose(sp);
      const isLeft = clip === 'left-paw';
      const sideSign = isLeft ? -1 : 1;
      const swing = Math.sin(clamp(t * 1.15, 0, 1) * Math.PI);
      const strike = smoothstep(0.16, 0.46, t) * (1 - smoothstep(0.68, 1.0, t));

      p.headYaw = sideSign * 0.14 * swing;
      p.bodyRoll = -sideSign * 0.14 * swing;
      p.bodyOffset.y = swing * 0.04;
      p.tailSway = -sideSign * 0.25 * swing;

      const strikePaw = vec3(
        (0.14 + strike * 0.2) * sx,
        0.46 + strike * 0.14,
        sideSign * (zSpread * 1.65 + strike * 0.46)
      );
      const guardPaw = vec3(0.08 * sx, 0.36, -sideSign * zSpread * 1.32);

      if (isLeft) {
        p.pawFL = strikePaw;
        p.pawFR = guardPaw;
      } else {
        p.pawFR = strikePaw;
        p.pawFL = guardPaw;
      }
      p.pawSwatSide = isLeft ? 'left' : 'right';
      p.pawSwatPhase = t;
      return p;
    }

    case 'both-paws': {
      // Playful upright jump with BOTH stubby front paws flung wide to the sides!
      const p = makeStandingRearPose(sp);
      const hop = Math.sin(t * Math.PI);
      p.bodyOffset.y = 0.05 + hop * 0.2;
      p.headPitch = 0.1 * hop;
      p.pawFL = vec3(0.08 * sx, 0.48 + hop * 0.2, -zSpread * (1.75 + hop * 0.65));
      p.pawFR = vec3(0.08 * sx, 0.48 + hop * 0.2, zSpread * (1.75 + hop * 0.65));
      p.pawBL = vec3(-0.08 * sx, 0.05 + hop * 0.08, -zSpread * 1.08);
      p.pawBR = vec3(-0.08 * sx, 0.05 + hop * 0.08, zSpread * 1.08);
      p.eyeStyle = 'wide';
      p.pawSwatSide = 'both';
      p.pawSwatPhase = t;
      p.shadowScale = clamp(0.86 - hop * 0.24, 0.56, 1.0);
      return p;
    }

    case 'spin-fall': {
      const p = makeBaseStand(sp);
      if (t < 0.24) {
        const k = t / 0.24;
        p.bodyYawOffset = easeOutCubic(k) * TAU * 1.25;
        p.bodyOffset.y = Math.sin(k * Math.PI) * 0.16;
        p.bodyRoll = Math.sin(k * TAU * 2) * 0.22;
        p.eyeStyle = 'dizzy';
        p.dizzyPhase = t;
        p.tailLift = 0.72;
        p.tailSway = Math.sin(k * TAU * 3) * 0.45;
      } else if (t < 0.84) {
        // Stretched flat upside-down on its back, all 4 stubby paws clearly kicking straight UP!
        const fallIn = smoothstep(0.24, 0.36, t);
        const kick = (t - 0.24) * TAU * 5.2;
        p.bodyYawOffset = TAU;
        p.bodyRoll = lerp(0, Math.PI, fallIn);
        p.bodyOffset.y = lerp(0.04, 0.06, fallIn);
        p.pelvis = vec3(-0.38 * sx, 0.46, 0);
        p.midBack = vec3(-0.08 * sx, 0.48, 0);
        p.chest = vec3(0.2 * sx, 0.47, 0);
        p.neck = vec3(0.36 * sx, 0.48, 0);
        p.head = vec3(0.48 * sx, 0.5, 0);
        p.headPitch = -0.14;
        p.headRoll = Math.sin(kick * 0.5) * 0.08;

        // With bodyRoll = PI around pivotY=0.32, local y = -0.14 maps to world y = +0.78 (kicking straight up!)
        p.pawFL = vec3(0.24 * sx, -0.04 + Math.sin(kick) * 0.08, -zSpread * 1.05);
        p.pawFR = vec3(0.16 * sx, -0.06 + Math.cos(kick) * 0.08, zSpread * 1.05);
        p.pawBL = vec3(-0.3 * sx, -0.04 + Math.cos(kick + 0.5) * 0.08, -zSpread * 1.05);
        p.pawBR = vec3(-0.38 * sx, -0.06 + Math.sin(kick + 0.5) * 0.08, zSpread * 1.05);

        p.tailLift = 0.06;
        p.tailSway = Math.sin(kick * 0.45) * 0.22;
        p.eyeStyle = 'dizzy';
        p.dizzyPhase = t;
        p.shadowScale = 1.32;
      } else {
        const up = easeInOutSine((t - 0.84) / 0.16);
        p.bodyRoll = lerp(Math.PI, TAU, up);
        p.bodyOffset.y = Math.sin(up * Math.PI) * 0.12;
        p.eyeStyle = up > 0.7 ? 'open' : 'dizzy';
        p.dizzyPhase = up > 0.72 ? -1 : t;
      }
      return p;
    }

    case 'purr-turn': {
      const p = makeStandingRearPose(sp);
      const sway = Math.sin(t * TAU * 2);
      const bounce = Math.abs(Math.sin(t * TAU * 2)) * 0.05;
      p.bodyYawOffset = sway * 0.36;
      p.bodyRoll = sway * 0.15;
      p.bodyOffset.y = bounce;
      p.headRoll = sway * 0.16;
      p.headPitch = 0.06 + bounce;
      p.pawFL = vec3(0.14 * sx, 0.4 + Math.max(0, sway) * 0.12, -zSpread * 1.35);
      p.pawFR = vec3(0.14 * sx, 0.4 + Math.max(0, -sway) * 0.12, zSpread * 1.35);
      p.tailLift = 1.0;
      p.tailStraight = 0.85;
      p.tailSway = sway * 0.44;
      p.eyeStyle = 'happy';
      p.purrPhase = t;
      return p;
    }

    case 'stretch': {
      return buildStretchRaw(sp, t);
    }

    case 'meow': {
      const p = makeSitPose(sp, t);
      const open = smoothstep(0.08, 0.24, t) * (1 - smoothstep(0.7, 0.94, t));
      p.chest.y += open * 0.05;
      p.neck.y += open * 0.05;
      p.head.y += open * 0.06;
      p.headPitch = 0.24 * open;
      p.earBounce = open * 0.18;
      p.mouthOpen = open;
      p.eyeStyle = open > 0.24 ? 'happy' : 'open';
      p.tailLift = 0.98;
      p.tailWrapSide = 0;
      p.tailStraight = 0.7;
      p.tailSway = Math.sin(t * TAU * 2) * 0.18;
      p.meowBubble = smoothstep(0.06, 0.2, t) * (1 - smoothstep(0.84, 1.0, t));
      return p;
    }

    case 'roll': {
      const p = makeBaseStand(sp);
      p.rollCompact = 1.0;
      p.rollSpin = t * TAU;
      p.pelvis = vec3(-0.12, 0.26, 0);
      p.midBack = vec3(0, 0.34, 0);
      p.chest = vec3(0.12, 0.31, 0);
      p.neck = vec3(0.14, 0.42, 0);
      p.head = vec3(0.14, 0.52, 0);
      p.pawFL = vec3(0.1, 0.12, -zSpread * 0.55);
      p.pawFR = vec3(0.1, 0.12, zSpread * 0.55);
      p.pawBL = vec3(-0.1, 0.12, -zSpread * 0.55);
      p.pawBR = vec3(-0.1, 0.12, zSpread * 0.55);
      p.tailLift = 0.1;
      p.tailCurl = 0.92;
      p.tailWrapSide = 0.9;
      p.eyeStyle = 'open';
      p.bodyOffset.y = Math.abs(Math.sin(t * TAU)) * 0.04;
      p.shadowScale = 0.86;
      return p;
    }
  }
}

function buildTailSpline(
  pelvis: Vec3,
  lift: number,
  sway: number,
  curl: number,
  wrapSide: number,
  straight: number,
  sp: SpeciesProfile
): Vec3[] {
  const pts: Vec3[] = [];
  const totalLen = 0.96 * sp.tailLength;
  const count = TAIL_SEGMENTS;

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    let dx = 0;
    let dy = 0;
    let dz = 0;

    if (sp.tailType === 'cotton') {
      dx = -0.16 - u * 0.08;
      dy = 0.04 + Math.sin(u * Math.PI) * 0.05;
      dz = sway * 0.04 * u;
    } else if (sp.tailType === 'stub') {
      dx = -0.14 - u * 0.1;
      dy = 0.02 + u * 0.06;
      dz = sway * 0.05 * u;
    } else if (sp.tailType === 'curled') {
      const angle = u * Math.PI * 1.85;
      const rad = 0.14 * (1 - u * 0.35);
      dx = -0.08 - Math.sin(angle) * rad;
      dy = 0.14 + (1 - Math.cos(angle)) * rad;
      dz = 0.06 + u * 0.04 + sway * 0.08 * u;
    } else if (wrapSide > 0.72) {
      // Cozy Sleep / Roll croissant wrap: hugs snugly forward around the side & front!
      const ang = u * Math.PI * 1.15;
      dx = -Math.sin(ang * 0.55) * 0.18 + Math.pow(u, 1.3) * 0.58 * sp.tailLength;
      dy = -0.08 * u;
      dz = Math.sin(ang) * 0.36 * sp.tailLength + u * 0.12;
    } else if (wrapSide > 0.05) {
      // Neat Sit tail sweep curling gracefully beside the hip on the ground
      const angle = u * (1.2 + wrapSide * 1.3);
      dx = -Math.sin(angle * 0.8) * totalLen * 0.34 - (1 - wrapSide) * u * 0.15;
      dy = lerp(-0.08 * u, 0.08 * lift * u, lift);
      dz = (0.14 + (1 - Math.cos(angle)) * totalLen * 0.36) * wrapSide + Math.sin(u * Math.PI) * sway * 0.12;
    } else {
      const backSweep = -Math.sin(u * Math.PI * 0.85) * 0.32 * (1 - straight * 0.65) * sp.tailLength;
      const tipHook = Math.pow(u, 2.2) * curl * (1 - straight * 0.7) * 0.24 * sp.tailLength;
      dx = backSweep + tipHook - (1 - lift) * u * 0.38 * sp.tailLength;
      dy = u * totalLen * (0.34 + lift * 0.66) + Math.sin(u * Math.PI) * 0.06 * lift;
      dz = Math.sin(u * Math.PI * 1.15) * sway * 0.28 * sp.tailLength;
    }

    pts.push({
      x: pelvis.x + dx,
      y: Math.max(0.05, pelvis.y + dy),
      z: pelvis.z + dz,
    });
  }
  return pts;
}

function buildEarChain(
  head: Vec3,
  sideSign: number,
  raw: RawPose,
  sp: SpeciesProfile
): [Vec3, Vec3] {
  const hr = 0.36 * sp.headRadius;
  const spread = 0.18 * sp.earSpread * sp.headRadius;
  const len = 0.31 * sp.earLength * sp.headRadius;

  let baseLocal = vec3(0.01, hr * 0.56, sideSign * spread);
  let tipLocal: Vec3;

  if (sp.earType === 'floppy') {
    baseLocal = vec3(-0.02, hr * 0.5, sideSign * (spread * 1.16));
    tipLocal = vec3(
      -0.06 - raw.earBack * 0.1,
      hr * 0.5 - len * 0.9 + Math.abs(raw.earBounce) * 0.14,
      sideSign * (spread * 1.46 + Math.abs(raw.earBounce) * 0.1)
    );
  } else if (sp.earType === 'folded') {
    baseLocal = vec3(0.0, hr * 0.62, sideSign * (spread * 1.1));
    tipLocal = vec3(0.06, hr * 0.38 + raw.earBounce * 0.06, sideSign * (spread * 1.42));
  } else if (sp.earType === 'round') {
    baseLocal = vec3(-0.02, hr * 0.64, sideSign * (spread * 1.08));
    tipLocal = vec3(-0.04, hr * 0.64 + len * 0.62, sideSign * (spread * 1.24));
  } else if (sp.earType === 'bunny') {
    baseLocal = vec3(-0.04, hr * 0.72, sideSign * (spread * 0.82));
    tipLocal = vec3(
      -0.14 - raw.earBack * 0.24,
      hr * 0.72 + len * 0.98 - Math.abs(raw.earBounce) * 0.12,
      sideSign * (spread * 1.06 + raw.earBounce * 0.08)
    );
  } else {
    // Seamless wide-based cat ears that rise directly from outer head sides!
    baseLocal = vec3(-0.01, hr * 0.52, sideSign * (spread * 1.06));
    tipLocal = vec3(
      -0.04 - raw.earBack * 0.14,
      hr * 0.52 + len * 1.15 + raw.earBounce * 0.05,
      sideSign * (spread * 1.18)
    );
  }

  const transformHeadLocal = (v: Vec3): Vec3 => {
    let r = rotX(v, raw.headRoll);
    r = rotZ(r, raw.headPitch);
    r = rotY(r, raw.headYaw);
    return add3(head, r);
  };

  return [transformHeadLocal(baseLocal), transformHeadLocal(tipLocal)];
}

function applyWholeBodyTransform(p: Vec3, raw: RawPose, pivotY = 0.32): Vec3 {
  let v = vec3(p.x, p.y - pivotY, p.z);
  if (raw.rollCompact > 0.01) {
    v = rotZ(v, -raw.rollSpin);
  }
  v = rotX(v, raw.bodyRoll);
  v = rotZ(v, raw.bodyPitch);
  v = rotY(v, raw.bodyYawOffset);
  return {
    x: v.x + raw.bodyOffset.x,
    y: v.y + pivotY + raw.bodyOffset.y,
    z: v.z + raw.bodyOffset.z,
  };
}

function transformLeg(leg: LegJoints, raw: RawPose): LegJoints {
  return {
    root: applyWholeBodyTransform(leg.root, raw),
    mid: applyWholeBodyTransform(leg.mid, raw),
    lower: applyWholeBodyTransform(leg.lower, raw),
    paw: applyWholeBodyTransform(leg.paw, raw),
  };
}

export function evaluatePose(clip: ClipId, phase: number, sp: SpeciesProfile): RigPose {
  const raw = evaluateRaw(clip, phase, sp);
  const zHip = 0.15 * sp.bodyRadius;
  const zShoulder = 0.15 * sp.bodyRadius;

  const rootFL = vec3(raw.chest.x + 0.02, raw.chest.y - 0.04, -zShoulder);
  const rootFR = vec3(raw.chest.x + 0.02, raw.chest.y - 0.04, zShoulder);
  const rootBL = vec3(raw.pelvis.x - 0.02, raw.pelvis.y - 0.04, -zHip);
  const rootBR = vec3(raw.pelvis.x - 0.02, raw.pelvis.y - 0.04, zHip);

  const fl = solveLegChain(rootFL, raw.pawFL, -0.32, -1, sp.legScale);
  const fr = solveLegChain(rootFR, raw.pawFR, -0.32, 1, sp.legScale);
  const bl = solveLegChain(rootBL, raw.pawBL, 0.45, -1, sp.legScale);
  const br = solveLegChain(rootBR, raw.pawBR, 0.45, 1, sp.legScale);

  const leftEarRaw = buildEarChain(raw.head, -1, raw, sp);
  const rightEarRaw = buildEarChain(raw.head, 1, raw, sp);
  const tailRaw = buildTailSpline(
    raw.pelvis,
    raw.tailLift,
    raw.tailSway,
    raw.tailCurl,
    raw.tailWrapSide,
    raw.tailStraight,
    sp
  );

  return {
    spine: [
      applyWholeBodyTransform(raw.pelvis, raw),
      applyWholeBodyTransform(raw.midBack, raw),
      applyWholeBodyTransform(raw.chest, raw),
      applyWholeBodyTransform(raw.neck, raw),
    ],
    head: applyWholeBodyTransform(raw.head, raw),
    headYaw: raw.headYaw,
    headPitch: raw.headPitch,
    headRoll: raw.headRoll,
    bodyRoll: raw.bodyRoll,
    bodyPitch: raw.bodyPitch,
    bodyYawOffset: raw.bodyYawOffset,
    bodyOffset: raw.bodyOffset,
    leftEar: [
      applyWholeBodyTransform(leftEarRaw[0], raw),
      applyWholeBodyTransform(leftEarRaw[1], raw),
    ],
    rightEar: [
      applyWholeBodyTransform(rightEarRaw[0], raw),
      applyWholeBodyTransform(rightEarRaw[1], raw),
    ],
    frontLeft: transformLeg(fl, raw),
    frontRight: transformLeg(fr, raw),
    backLeft: transformLeg(bl, raw),
    backRight: transformLeg(br, raw),
    tail: tailRaw.map((pt) => applyWholeBodyTransform(pt, raw)),
    eyeStyle: raw.eyeStyle,
    mouthOpen: raw.mouthOpen,
    pawSwatSide: raw.pawSwatSide,
    pawSwatPhase: raw.pawSwatPhase,
    loadingPhase: raw.loadingPhase,
    meowBubble: raw.meowBubble,
    purrPhase: raw.purrPhase,
    dizzyPhase: raw.dizzyPhase,
    sleepZzzPhase: raw.sleepZzzPhase,
    rollCompact: raw.rollCompact,
    rollSpin: raw.rollSpin,
    shadowScale: raw.shadowScale,
  };
}

function lerpLeg(a: LegJoints, b: LegJoints, k: number): LegJoints {
  return {
    root: lerp3(a.root, b.root, k),
    mid: lerp3(a.mid, b.mid, k),
    lower: lerp3(a.lower, b.lower, k),
    paw: lerp3(a.paw, b.paw, k),
  };
}

/**
 * Smoothly crossfade every 3D joint between two RigPoses (eliminates jarring snaps on clip changes).
 */
export function lerpRigPose(a: RigPose, b: RigPose, alpha: number): RigPose {
  const k = easeInOutSine(clamp(alpha, 0, 1));
  const tailLen = Math.min(a.tail.length, b.tail.length);
  const tail: Vec3[] = [];
  for (let i = 0; i < tailLen; i++) {
    tail.push(lerp3(a.tail[i], b.tail[i], k));
  }
  return {
    spine: [
      lerp3(a.spine[0], b.spine[0], k),
      lerp3(a.spine[1], b.spine[1], k),
      lerp3(a.spine[2], b.spine[2], k),
      lerp3(a.spine[3], b.spine[3], k),
    ],
    head: lerp3(a.head, b.head, k),
    headYaw: lerp(a.headYaw, b.headYaw, k),
    headPitch: lerp(a.headPitch, b.headPitch, k),
    headRoll: lerp(a.headRoll, b.headRoll, k),
    bodyRoll: lerp(a.bodyRoll, b.bodyRoll, k),
    bodyPitch: lerp(a.bodyPitch, b.bodyPitch, k),
    bodyYawOffset: lerp(a.bodyYawOffset, b.bodyYawOffset, k),
    bodyOffset: lerp3(a.bodyOffset, b.bodyOffset, k),
    leftEar: [lerp3(a.leftEar[0], b.leftEar[0], k), lerp3(a.leftEar[1], b.leftEar[1], k)],
    rightEar: [lerp3(a.rightEar[0], b.rightEar[0], k), lerp3(a.rightEar[1], b.rightEar[1], k)],
    frontLeft: lerpLeg(a.frontLeft, b.frontLeft, k),
    frontRight: lerpLeg(a.frontRight, b.frontRight, k),
    backLeft: lerpLeg(a.backLeft, b.backLeft, k),
    backRight: lerpLeg(a.backRight, b.backRight, k),
    tail,
    eyeStyle: k < 0.45 ? a.eyeStyle : b.eyeStyle,
    mouthOpen: lerp(a.mouthOpen, b.mouthOpen, k),
    pawSwatSide: k < 0.35 ? a.pawSwatSide : b.pawSwatSide,
    pawSwatPhase: k < 0.35 ? a.pawSwatPhase : b.pawSwatPhase,
    loadingPhase: b.loadingPhase >= 0 ? b.loadingPhase : -1,
    meowBubble: lerp(a.meowBubble, b.meowBubble, k),
    purrPhase: b.purrPhase >= 0 ? b.purrPhase : -1,
    dizzyPhase: b.dizzyPhase >= 0 ? b.dizzyPhase : -1,
    sleepZzzPhase: b.sleepZzzPhase >= 0 ? b.sleepZzzPhase : -1,
    rollCompact: lerp(a.rollCompact, b.rollCompact, k),
    rollSpin: lerp(a.rollSpin, b.rollSpin, k),
    shadowScale: lerp(a.shadowScale, b.shadowScale, k),
  };
}
