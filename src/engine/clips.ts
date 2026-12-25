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
  tailLift: number;     // 0=low on floor, 1=upright curved
  tailSway: number;     // lateral wag
  tailCurl: number;     // curl at tip
  tailWrapSide: number; // wrap around side for sit/sleep (-1..1)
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

function makeBaseStand(sp: SpeciesProfile): RawPose {
  const sx = sp.spineScale;
  const ly = 0.42 * sp.legScale + 0.12;
  const zSpread = 0.16 * sp.bodyRadius;
  return {
    pelvis: vec3(-0.34 * sx, ly + 0.02, 0),
    midBack: vec3(-0.1 * sx, ly + 0.04, 0),
    chest: vec3(0.18 * sx, ly + 0.05, 0),
    neck: vec3(0.32 * sx, ly + 0.19, 0),
    head: vec3(0.36 * sx, ly + 0.41, 0),
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    bodyYawOffset: 0,
    bodyOffset: vec3(0, 0, 0),
    earBounce: 0,
    earBack: 0,
    pawFL: vec3(0.24 * sx, 0.03, -zSpread),
    pawFR: vec3(0.24 * sx, 0.03, zSpread),
    pawBL: vec3(-0.3 * sx, 0.03, -zSpread),
    pawBR: vec3(-0.3 * sx, 0.03, zSpread),
    tailLift: 0.92,
    tailSway: 0,
    tailCurl: 0.32,
    tailWrapSide: 0,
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
  const breath = Math.sin(t * TAU) * 0.018;
  const zSpread = 0.15 * sp.bodyRadius;

  p.pelvis = vec3(-0.18 * sx, 0.21, 0);
  p.midBack = vec3(-0.08 * sx, 0.36 + breath * 0.5, 0);
  p.chest = vec3(0.05 * sx, 0.53 + breath, 0);
  p.neck = vec3(0.1 * sx, 0.67 + breath, 0);
  p.head = vec3(0.14 * sx, 0.89 + breath * 1.2, 0);

  p.pawFL = vec3(0.2 * sx, 0.03, -zSpread * 0.72);
  p.pawFR = vec3(0.2 * sx, 0.03, zSpread * 0.72);
  p.pawBL = vec3(-0.16 * sx, 0.04, -zSpread * 1.15);
  p.pawBR = vec3(-0.16 * sx, 0.04, zSpread * 1.15);

  p.tailLift = 0.14;
  p.tailSway = Math.sin(t * TAU) * 0.28;
  p.tailCurl = 0.45;
  p.tailWrapSide = 0.52;
  p.shadowScale = 0.92;

  // Natural blink twice during 4s cycle
  if ((t > 0.38 && t < 0.43) || (t > 0.84 && t < 0.89)) {
    p.eyeStyle = 'blink';
  }
  return p;
}

function makeSleepPose(sp: SpeciesProfile, t: number): RawPose {
  const p = makeBaseStand(sp);
  const sx = sp.spineScale;
  const breath = Math.sin(t * TAU) * 0.025;
  const zSpread = 0.15 * sp.bodyRadius;

  p.pelvis = vec3(-0.24 * sx, 0.15, 0.08);
  p.midBack = vec3(-0.05 * sx, 0.22 + breath, -0.05);
  p.chest = vec3(0.15 * sx, 0.2 + breath * 0.9, -0.02);
  p.neck = vec3(0.24 * sx, 0.21 + breath * 0.6, 0.06);
  p.head = vec3(0.28 * sx, 0.23 + breath * 0.5, 0.14);
  p.headYaw = 0.42;
  p.headPitch = -0.22;
  p.headRoll = 0.14;

  p.pawFL = vec3(0.26 * sx, 0.04, -zSpread * 0.35);
  p.pawFR = vec3(0.32 * sx, 0.04, zSpread * 0.55);
  p.pawBL = vec3(-0.18 * sx, 0.04, -zSpread * 0.85);
  p.pawBR = vec3(-0.12 * sx, 0.04, zSpread * 0.95);

  p.tailLift = 0.04;
  p.tailSway = Math.sin(t * TAU) * 0.05;
  p.tailCurl = 0.78;
  p.tailWrapSide = 0.95;
  p.eyeStyle = 'sleep';
  p.sleepZzzPhase = t;
  p.shadowScale = 1.08;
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
  const pull = Math.sin(t * TAU) * 0.5 + 0.5;
  const stretchAmt = 0.72 + pull * 0.28;

  p.pelvis = vec3(-0.32 * sx, 0.54 * sp.legScale + 0.14, 0);
  p.midBack = vec3(-0.06 * sx, 0.36 * sp.legScale + 0.08, 0);
  p.chest = vec3(0.22 * sx, 0.22 + 0.04 * (1 - pull), 0);
  p.neck = vec3(0.36 * sx, 0.31 + 0.04 * (1 - pull), 0);
  p.head = vec3(0.45 * sx, 0.45 + 0.03 * (1 - pull), 0);
  p.headPitch = 0.18;

  p.pawFL = vec3((0.46 + 0.12 * stretchAmt) * sx, 0.03, -zSpread * 0.85);
  p.pawFR = vec3((0.44 + 0.12 * stretchAmt) * sx, 0.03, zSpread * 0.85);
  p.pawBL = vec3(-0.34 * sx, 0.03, -zSpread);
  p.pawBR = vec3(-0.34 * sx, 0.03, zSpread);

  p.tailLift = 1.05;
  p.tailSway = Math.sin(t * TAU) * 0.18;
  p.tailCurl = 0.22;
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
      const b = Math.sin(t * TAU) * 0.02;
      p.midBack.y += b;
      p.chest.y += b * 1.2;
      p.neck.y += b * 1.2;
      p.head.y += b * 1.3;
      p.headYaw = Math.sin(t * TAU * 0.5) * 0.08;
      p.headRoll = Math.sin(t * TAU) * 0.04;
      p.tailSway = Math.sin(t * TAU) * 0.34;
      p.tailCurl = 0.34 + Math.sin(t * TAU * 2) * 0.08;
      if ((t > 0.42 && t < 0.47) || (t > 0.88 && t < 0.92)) {
        p.eyeStyle = 'blink';
      }
      return p;
    }

    case 'walk': {
      const p = makeBaseStand(sp);
      const isHopper = sp.id === 'rabbit';
      const stride = (isHopper ? 0.22 : 0.2) * Math.max(0.75, sp.legScale);
      const lift = (isHopper ? 0.15 : 0.13) * Math.max(0.7, sp.legScale);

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
        p.earBounce = -Math.cos(t * TAU) * 0.25;
        p.shadowScale = 1 - air * 0.9;
      } else {
        // Diagonal feline trot: FL + BR paired, FR + BL paired (slight stagger)
        p.pawFL = step(0.0, p.pawFL);
        p.pawBR = step(0.08, p.pawBR);
        p.pawFR = step(0.5, p.pawFR);
        p.pawBL = step(0.58, p.pawBL);

        const bob = Math.abs(Math.sin(t * TAU)) * 0.045;
        p.pelvis.y += bob * 0.8;
        p.midBack.y += bob;
        p.chest.y += bob * 0.9;
        p.neck.y += bob * 0.7;
        p.head.y += bob * 0.55;
        p.headRoll = Math.sin(t * TAU) * 0.05;
        p.bodyRoll = Math.sin(t * TAU) * 0.055;
        p.earBounce = Math.sin(t * TAU * 2) * 0.14;
      }
      p.tailLift = 0.98;
      p.tailSway = Math.sin(t * TAU) * 0.42;
      return p;
    }

    case 'run': {
      const p = makeBaseStand(sp);
      const a = t * TAU;
      const bound = Math.sin(a);
      const air = Math.max(0, Math.sin(a - 0.3)) * 0.2;
      const stretch = Math.cos(a) * 0.16 * sx;
      const stride = 0.3 * Math.max(0.75, sp.legScale);

      p.bodyOffset.y = air;
      p.bodyPitch = bound * 0.16;
      p.pelvis.x -= stretch * 0.5;
      p.chest.x += stretch * 0.5;
      p.neck.x += stretch * 0.65;
      p.head.x += stretch * 0.75;
      p.head.y -= 0.04;
      p.earBack = 0.28 + Math.max(0, bound) * 0.15;
      p.earBounce = bound * 0.22;

      const frontSwing = Math.sin(a);
      const backSwing = Math.sin(a + Math.PI * 0.85);
      p.pawFL = vec3(
        p.pawFL.x + frontSwing * stride,
        0.03 + Math.max(0, Math.cos(a)) * 0.18,
        -zSpread
      );
      p.pawFR = vec3(
        p.pawFR.x + Math.sin(a - 0.35) * stride,
        0.03 + Math.max(0, Math.cos(a - 0.35)) * 0.18,
        zSpread
      );
      p.pawBL = vec3(
        p.pawBL.x + backSwing * stride,
        0.03 + Math.max(0, Math.cos(a + Math.PI * 0.85)) * 0.18,
        -zSpread
      );
      p.pawBR = vec3(
        p.pawBR.x + Math.sin(a + Math.PI * 0.55) * stride,
        0.03 + Math.max(0, Math.cos(a + Math.PI * 0.55)) * 0.18,
        zSpread
      );

      p.tailLift = 0.42;
      p.tailSway = Math.sin(a) * 0.22;
      p.tailCurl = 0.12;
      p.eyeStyle = 'wide';
      p.shadowScale = clamp(1 - air * 1.15, 0.68, 1.05);
      return p;
    }

    case 'sit': {
      return makeSitPose(sp, t);
    }

    case 'loading': {
      const p = makeSitPose(sp, t);
      p.headPitch = -0.05 + Math.sin(t * TAU) * 0.04;
      p.headRoll = Math.sin(t * TAU) * 0.08;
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
      out.eyeStyle = k > 0.68 ? 'sleep' : 'open';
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
        mid.eyeStyle = t < 0.12 ? 'sleep' : 'wide';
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
      const p = makeSitPose(sp, 0);
      p.eyeStyle = 'open';
      const isLeft = clip === 'left-paw';
      const sideSign = isLeft ? -1 : 1;
      const hit = Math.sin(clamp(t * 1.25, 0, 1) * Math.PI);
      const windUp = smoothstep(0, 0.28, t) * (1 - smoothstep(0.28, 0.58, t));
      const strike = smoothstep(0.24, 0.52, t) * (1 - smoothstep(0.68, 1.0, t));

      // Lean body slightly up & turn toward swatting side
      p.chest.y += hit * 0.08;
      p.head.y += hit * 0.07;
      p.headYaw = sideSign * 0.18 * hit;
      p.bodyRoll = -sideSign * 0.12 * hit;
      p.tailLift = 0.72;
      p.tailWrapSide = 0.15;
      p.tailSway = -sideSign * 0.35 * hit;

      const reachPaw = vec3(
        (0.22 + strike * 0.36 - windUp * 0.08) * sx,
        0.04 + windUp * 0.36 + strike * 0.24,
        sideSign * (zSpread * 0.95 + strike * 0.12)
      );
      if (isLeft) {
        p.pawFL = reachPaw;
      } else {
        p.pawFR = reachPaw;
      }
      p.pawSwatSide = isLeft ? 'left' : 'right';
      p.pawSwatPhase = t;
      return p;
    }

    case 'both-paws': {
      const p = makeSitPose(sp, 0);
      const hop = Math.sin(t * Math.PI);
      p.bodyOffset.y = hop * 0.19;
      p.chest.y += hop * 0.12;
      p.neck.y += hop * 0.13;
      p.head.y += hop * 0.14;
      p.headPitch = 0.14 * hop;
      p.pawFL = vec3(0.36 * sx, 0.18 + hop * 0.36, -zSpread * 1.35);
      p.pawFR = vec3(0.36 * sx, 0.18 + hop * 0.36, zSpread * 1.35);
      p.pawBL = vec3(-0.22 * sx, 0.03 + hop * 0.06, -zSpread * 1.05);
      p.pawBR = vec3(-0.22 * sx, 0.03 + hop * 0.06, zSpread * 1.05);
      p.tailLift = 0.88;
      p.tailWrapSide = 0;
      p.eyeStyle = 'wide';
      p.pawSwatSide = 'both';
      p.pawSwatPhase = t;
      p.shadowScale = 1 - hop * 0.26;
      return p;
    }

    case 'spin-fall': {
      const p = makeBaseStand(sp);
      if (t < 0.28) {
        // Rapid dizzy spin!
        const k = t / 0.28;
        p.bodyYawOffset = easeOutCubic(k) * TAU * 1.5;
        p.bodyOffset.y = Math.sin(k * Math.PI) * 0.15;
        p.bodyRoll = Math.sin(k * TAU * 2) * 0.18;
        p.eyeStyle = 'dizzy';
        p.dizzyPhase = t;
        p.tailLift = 0.7;
        p.tailSway = Math.sin(k * TAU * 3) * 0.5;
      } else if (t < 0.82) {
        // Flopped upside down on back with kicking paws & stars!
        const fallIn = smoothstep(0.28, 0.42, t);
        const kick = (t - 0.28) * TAU * 5.5;
        p.bodyYawOffset = TAU * 1.5;
        p.bodyRoll = lerp(0, Math.PI, fallIn);
        p.bodyOffset.y = lerp(0.05, 0.36, fallIn);
        p.headRoll = Math.sin(kick * 0.5) * 0.12;
        p.pawFL = vec3(0.28 * sx, 0.02 + Math.sin(kick) * 0.09, -zSpread * 1.15);
        p.pawFR = vec3(0.24 * sx, 0.02 + Math.cos(kick) * 0.09, zSpread * 1.15);
        p.pawBL = vec3(-0.28 * sx, 0.02 + Math.cos(kick + 0.5) * 0.09, -zSpread * 1.1);
        p.pawBR = vec3(-0.32 * sx, 0.02 + Math.sin(kick + 0.5) * 0.09, zSpread * 1.1);
        p.tailLift = 0.25;
        p.tailSway = Math.sin(kick * 0.5) * 0.4;
        p.eyeStyle = 'dizzy';
        p.dizzyPhase = t;
        p.shadowScale = 1.18;
      } else {
        // Roll back upright
        const up = easeInOutSine((t - 0.82) / 0.18);
        p.bodyRoll = lerp(Math.PI, TAU, up);
        p.bodyOffset.y = lerp(0.36, 0, up) + Math.sin(up * Math.PI) * 0.1;
        p.eyeStyle = up > 0.7 ? 'open' : 'dizzy';
        p.dizzyPhase = up > 0.75 ? -1 : t;
      }
      return p;
    }

    case 'purr-turn': {
      const p = makeSitPose(sp, t);
      const sway = Math.sin(t * TAU * 2);
      const bounce = Math.abs(Math.sin(t * TAU * 2)) * 0.055;
      p.bodyYawOffset = sway * 0.42;
      p.bodyRoll = sway * 0.16;
      p.bodyOffset.y = bounce;
      p.headRoll = sway * 0.15;
      p.headPitch = 0.08 + bounce;
      p.pawFL = vec3(0.26 * sx, 0.14 + Math.max(0, sway) * 0.14, -zSpread * 0.95);
      p.pawFR = vec3(0.26 * sx, 0.14 + Math.max(0, -sway) * 0.14, zSpread * 0.95);
      p.tailLift = 1.02;
      p.tailWrapSide = 0;
      p.tailSway = sway * 0.55;
      p.eyeStyle = 'happy';
      p.purrPhase = t;
      return p;
    }

    case 'stretch': {
      return buildStretchRaw(sp, t);
    }

    case 'meow': {
      const p = makeSitPose(sp, t);
      const open = smoothstep(0.08, 0.24, t) * (1 - smoothstep(0.68, 0.94, t));
      p.chest.y += open * 0.04;
      p.head.y += open * 0.05;
      p.headPitch = 0.26 * open;
      p.earBounce = open * 0.2;
      p.mouthOpen = open;
      p.eyeStyle = open > 0.28 ? 'happy' : 'open';
      p.tailLift = 0.96;
      p.tailWrapSide = 0;
      p.tailSway = Math.sin(t * TAU * 2) * 0.22;
      p.meowBubble = smoothstep(0.06, 0.2, t) * (1 - smoothstep(0.82, 1.0, t));
      return p;
    }

    case 'roll': {
      const p = makeBaseStand(sp);
      p.rollCompact = 1.0;
      p.rollSpin = t * TAU;
      p.pelvis = vec3(-0.14, 0.28, 0);
      p.midBack = vec3(0, 0.34, 0);
      p.chest = vec3(0.14, 0.31, 0);
      p.neck = vec3(0.16, 0.38, 0);
      p.head = vec3(0.14, 0.43, 0);
      p.pawFL = vec3(0.12, 0.14, -zSpread * 0.65);
      p.pawFR = vec3(0.12, 0.14, zSpread * 0.65);
      p.pawBL = vec3(-0.12, 0.14, -zSpread * 0.65);
      p.pawBR = vec3(-0.12, 0.14, zSpread * 0.65);
      p.tailLift = 0.25;
      p.tailCurl = 0.9;
      p.eyeStyle = 'happy';
      p.bodyOffset.y = Math.abs(Math.sin(t * TAU)) * 0.04;
      p.shadowScale = 0.85;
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
      // Fluffy rabbit cotton-ball tail tucked tightly behind pelvis
      dx = -0.14 - u * 0.08;
      dy = 0.04 + Math.sin(u * Math.PI) * 0.05;
      dz = sway * 0.04 * u;
    } else if (sp.tailType === 'stub') {
      // Hamster tiny nubbin tail
      dx = -0.12 - u * 0.1;
      dy = 0.02 + u * 0.06;
      dz = sway * 0.05 * u;
    } else if (sp.tailType === 'curled') {
      // Pug tightly curled cinnamon-roll tail sitting on top of rump
      const angle = u * Math.PI * 1.85;
      const rad = 0.14 * (1 - u * 0.35);
      dx = -0.06 - Math.sin(angle) * rad;
      dy = 0.12 + (1 - Math.cos(angle)) * rad;
      dz = 0.06 + u * 0.04 + sway * 0.08 * u;
    } else if (wrapSide > 0.05) {
      // Curled along floor around side (Sit / Sleep)
      const angle = u * (1.2 + wrapSide * 1.4);
      dx = -Math.sin(angle) * totalLen * 0.42 - u * totalLen * 0.18 * (1 - wrapSide);
      dy = lerp(-0.08 * u, 0.12 * lift * u, lift) + Math.max(0, 0.04 - pelvis.y) * u;
      dz = (0.12 + (1 - Math.cos(angle)) * totalLen * 0.38) * wrapSide + Math.sin(u * Math.PI) * sway * 0.15;
    } else {
      // Classic S-curve cat or dog tail rising up & slightly forward at the hook tip
      const backSweep = -Math.sin(u * Math.PI * 0.85) * 0.38 * sp.tailLength;
      const tipHook = Math.pow(u, 2.2) * curl * 0.28 * sp.tailLength;
      dx = backSweep + tipHook - (1 - lift) * u * 0.42 * sp.tailLength;
      dy = u * totalLen * (0.32 + lift * 0.68) + Math.sin(u * Math.PI) * 0.08 * lift;
      dz = Math.sin(u * Math.PI * 1.2) * sway * 0.32 * sp.tailLength;
    }

    pts.push({
      x: pelvis.x + dx,
      y: Math.max(0.03, pelvis.y + dy),
      z: pelvis.z + dz,
    });
  }
  return pts;
}

function buildEarChain(
  head: Vec3,
  sideSign: number, // -1 left, +1 right
  raw: RawPose,
  sp: SpeciesProfile
): [Vec3, Vec3] {
  const hr = 0.31 * sp.headRadius;
  const spread = 0.16 * sp.earSpread * sp.headRadius;
  const len = 0.29 * sp.earLength * sp.headRadius;

  let baseLocal = vec3(0.02, hr * 0.72, sideSign * spread);
  let tipLocal: Vec3;

  if (sp.earType === 'floppy') {
    baseLocal = vec3(-0.02, hr * 0.58, sideSign * (spread * 1.18));
    tipLocal = vec3(
      -0.06 - raw.earBack * 0.1,
      hr * 0.58 - len * 0.92 + Math.abs(raw.earBounce) * 0.14,
      sideSign * (spread * 1.48 + Math.abs(raw.earBounce) * 0.1)
    );
  } else if (sp.earType === 'folded') {
    baseLocal = vec3(0.0, hr * 0.68, sideSign * (spread * 1.1));
    tipLocal = vec3(
      0.06,
      hr * 0.42 + raw.earBounce * 0.06,
      sideSign * (spread * 1.42)
    );
  } else if (sp.earType === 'round') {
    baseLocal = vec3(-0.02, hr * 0.7, sideSign * (spread * 1.1));
    tipLocal = vec3(
      -0.04,
      hr * 0.7 + len * 0.65,
      sideSign * (spread * 1.28)
    );
  } else if (sp.earType === 'bunny') {
    baseLocal = vec3(-0.04, hr * 0.78, sideSign * (spread * 0.85));
    tipLocal = vec3(
      -0.14 - raw.earBack * 0.24,
      hr * 0.78 + len * 0.96 - Math.abs(raw.earBounce) * 0.12,
      sideSign * (spread * 1.08 + raw.earBounce * 0.08)
    );
  } else {
    // Classic sharp cute cat ears
    tipLocal = vec3(
      -0.04 - raw.earBack * 0.14,
      hr * 0.72 + len + raw.earBounce * 0.05,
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

function applyWholeBodyTransform(p: Vec3, raw: RawPose, pivotY = 0.34): Vec3 {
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

  const rootFL = vec3(raw.chest.x + 0.03, raw.chest.y - 0.06, -zShoulder);
  const rootFR = vec3(raw.chest.x + 0.03, raw.chest.y - 0.06, zShoulder);
  const rootBL = vec3(raw.pelvis.x - 0.02, raw.pelvis.y - 0.05, -zHip);
  const rootBR = vec3(raw.pelvis.x - 0.02, raw.pelvis.y - 0.05, zHip);

  const fl = solveLegChain(rootFL, raw.pawFL, -0.5, -1, sp.legScale);
  const fr = solveLegChain(rootFR, raw.pawFR, -0.5, 1, sp.legScale);
  const bl = solveLegChain(rootBL, raw.pawBL, 0.75, -1, sp.legScale);
  const br = solveLegChain(rootBR, raw.pawBR, 0.75, 1, sp.legScale);

  const leftEarRaw = buildEarChain(raw.head, -1, raw, sp);
  const rightEarRaw = buildEarChain(raw.head, 1, raw, sp);
  const tailRaw = buildTailSpline(
    raw.pelvis,
    raw.tailLift,
    raw.tailSway,
    raw.tailCurl,
    raw.tailWrapSide,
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
