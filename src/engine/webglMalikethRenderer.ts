/**
 * True 3D WebGL2 MRT Skeletal Renderer for Maliketh, the Black Blade (玛利喀斯 · 黑剑狼犬).
 *
 * Driven directly by Cursor XII's 3D `CatPose` / `CatRig.solve` across all 16 animations & 360° angles:
 *  - Athletic, slender wolf-hound anatomy (deep ribcage, tucked white lumbar waist, diagonal neck,
 *    4-segment forelimbs emerging cleanly from sleeveless cuirass armholes, 4-segment digitigrade
 *    wolf Z-hindlimbs with side-folded sitting haunches, elongated canine muzzle & hinged lower jaw)
 *  - 100% solid closed 3D geometry rasterized into a 24-bit hardware Z-buffer (ZERO painter clipping!)
 *  - Thick-walled watertight black-and-gold V-visor war helm + integrated cheek guards + 3D armored wolf ears
 *  - Multi-tier solid 3D windswept white lion-wolf mane cascading into a back V-cape
 *  - Sleeveless scalloped chest cuirass, pelvis V-armor, true 3D thick fluttering back sash (`ひらひら`),
 *    coaxial striped black-gold limb bracers, 3D beveled diamond knee shields, and tied-plume tail
 *  - True 3D diamond-beveled Black Blade with golden circular-eye crossguard & glowing crimson runes:
 *    slung cleanly above the back mane by default, unsheathed on attacks, resting on floor when sleeping
 *  - Crisp manga comic ink outlines (`#242226`) + unified `#F6F6F3` paper-sticker halo + warm cel shading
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
  type Vec3,
  type WebGLPetEngine,
} from './webglPetCore';

const TAU = Math.PI * 2;
const PI = Math.PI;
const LX = 0.34;
const LZ = 0.13;
const LH = 34;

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

// ==================== Part IDs for MRT Comic Outlines & Seamless Joint Fusion ====================

const PID_HEAD = 1;
const PID_BODY = 2;
const PID_LEGFL = 3;
const PID_LEGFR = 4;
const PID_LEGBL = 5;
const PID_LEGBR = 6;
const PID_TAIL = 7;
const PID_MANE_BACK = 8;
const PID_MANE_CROWN = 9;
const PID_HELM = 10;
const PID_EAR_L = 11;
const PID_EAR_R = 12;
const PID_CUIRASS = 13;
const PID_WAIST = 14;
const PID_SASH = 15;
const PID_ARM_L = 16;
const PID_ARM_R = 17;
const PID_LEG_ARMOR_L = 18;
const PID_LEG_ARMOR_R = 19;
const PID_TAIL_RING = 20;
const PID_WEAPON = 21;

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
  hx: Vec3;
  hy: Vec3;
  hz: Vec3;
  headScale: number;
  hp: (x: number, y: number, z: number) => Vec3;
  torsoFrame: { x: Vec3; y: Vec3; z: Vec3 };
  spineFrame: { x: Vec3; y: Vec3; z: Vec3 };
  up: number;
  isRoll: boolean;
  isSleep: boolean;
  isAttack: boolean;
  activeWolf: number;
  jawAngle: number;
  frontL: WolfFrontLeg;
  frontR: WolfFrontLeg;
  hindL: WolfHindLeg;
  hindR: WolfHindLeg;
  tailPts: Vec3[];
  tailR: (u: number) => number;
  spineSample: (t: number) => { c: Vec3; ax: Vec3; up: Vec3; side: Vec3; rx: number; ry: number };
  weapon: {
    visible: boolean;
    dropped: boolean;
    attack: boolean;
    o: Vec3;
    x: Vec3;
    y: Vec3;
    z: Vec3;
    sc: number;
    strikePoint: Vec3 | null;
  };
}

// ==================== Athletic Slender Wolf-Hound Anatomy Solver ====================

function solveWolfAnatomy(
  sk: CatSkeleton,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  stateTag: Rig3DStateTag,
  swayPhase: number
): WolfAnatomy {
  const K = (sk as unknown as { _: SkInternal })._;
  const F = K.F;
  const up = K.up;
  const floor = pose.root.y;

  const isRoll = stateTag === 'roll' || Math.abs(pose.root.pitch || 0) > 0.34;
  const isSleep = stateTag === 'sleep' || stateTag === 'lieDown' || stateTag === 'spinFall';
  const isAttack = stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth';
  const rollFlat = smooth(Math.abs(pose.root.roll || 0), 0.35, 1.05);
  const activeWolf = isRoll ? 0 : 1 - rollFlat;

  const skPel = toTup(sk.pelvis);
  const skChe = toTup(sk.chest);
  const skHead = toTup(sk.head);
  const rootFwd = toTup(F.dir({ x: 0, y: 0, z: 1 }));
  const rootUp = toTup(F.dir({ x: 0, y: 1, z: 0 }));
  const rawSpineDir = v3Nrm(v3Sub(skChe, skPel), rootFwd);
  const torsoHoriz = v3Nrm([rawSpineDir[0] * 0.5 + rootFwd[0] * 0.5, 0, rawSpineDir[2] * 0.5 + rootFwd[2] * 0.5], rootFwd);
  const torsoFrame = orthoFrame(torsoHoriz, rootUp);

  // Athletic wolf elevation & torso elongation when standing/walking/running,
  // smoothly grounding on floor for sit/lieDown/sleep/roll!
  const pelClear = smooth(skPel[1] - floor, 16, 24) * (1 - up) * activeWolf;
  const cheClear = smooth(skChe[1] - floor, 16, 24) * (1 - up) * activeWolf;

  const pelvis = v3AddScaled(v3AddScaled(skPel, [0, 1, 0], 5.6 * pelClear), torsoFrame.z, -2.8 * pelClear);
  const chest = v3AddScaled(
    v3AddScaled(skChe, [0, 1, 0], 6.4 * cheClear + 2.2 * up * activeWolf),
    torsoFrame.z,
    2.4 * cheClear
  );
  let head = v3AddScaled(
    v3AddScaled(skHead, [0, 1, 0], 6.8 * cheClear + 3.0 * up * activeWolf),
    torsoFrame.z,
    4.0 * cheClear + 1.4 * up * activeWolf
  );

  // During curled roll, pull head slightly inward for compact tangle-free somersault
  if (isRoll) {
    const midRoll = v3Lerp(pelvis, chest, 0.55);
    head = v3Lerp(head, midRoll, 0.14);
  }

  const spineDir = v3Nrm(v3Sub(chest, pelvis), torsoFrame.z);
  const spineFrame = orthoFrame(spineDir, toTup(K.back));

  // Slender tucked wolf lumbar waist + pronounced withers crest
  const waistLift = (3.0 * (1 - up * 0.72) + 0.8) * activeWolf;
  const lumbar = v3AddScaled(v3Lerp(pelvis, chest, 0.44), spineFrame.y, waistLift);
  const withers = v3AddScaled(
    v3AddScaled(chest, spineFrame.y, 5.4 * (1 - up * 0.55)),
    spineFrame.z,
    -2.2 * (1 - up)
  );

  // Normalized head frame + realistic athletic wolf head scale
  const hx = v3Nrm(toTup(sk.headAxes.x), [1, 0, 0]);
  const hy = v3Nrm(toTup(sk.headAxes.y), [0, 1, 0]);
  const hz = v3Nrm(toTup(sk.headAxes.z), [0, 0, 1]);
  const headScale = isRoll ? 0.76 : 0.84;

  const hp = (x: number, y: number, z: number): Vec3 => [
    head[0] + (hx[0] * x + hy[0] * y + hz[0] * z) * headScale,
    head[1] + (hx[1] * x + hy[1] * y + hz[1] * z) * headScale,
    head[2] + (hx[2] * x + hy[2] * y + hz[2] * z) * headScale,
  ];

  // Strong diagonal wolf neck connecting chest/withers into skull occiput
  const occiput = hp(0, -3.5, -5.5);
  const neckMid = v3AddScaled(
    v3Lerp(v3Lerp(chest, withers, 0.42), occiput, 0.5),
    torsoFrame.z,
    2.4 * (1 - up * 0.5) * activeWolf
  );

  // Athletic canine cross-sections: muscular croup -> SLENDER tucked lumbar -> deep vertical ribcage -> muscular neck
  const fat = clamp(Math.pow(30 / Math.max(v3Len(v3Sub(chest, pelvis)), 12), 0.2), 0.94, 1.08);
  const rp = mix(10.8, 13.8, up) * fat;
  const rm = mix(8.8, 12.2, up) * fat;
  const rc = mix(11.6, 13.0, up) * fat;
  const rn = mix(8.2, 9.2, up);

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

      const ribBell = Math.exp(-Math.pow((tc - 0.84) / 0.24, 2));
      const waistBell = Math.exp(-Math.pow((tc - 0.37) / 0.21, 2));
      // Deep sternum keel at ribcage, tucked dorsal waist at lumbar
      const ventralShift = (-1.8 * ribBell + 2.2 * waistBell) * (1 - up * 0.65) * activeWolf;
      c = v3AddScaled(c, upDir, ventralShift);

      const baseR = (1 - tc) * (1 - tc) * rp + 2 * tc * (1 - tc) * rm + tc * tc * rc;
      const rx = baseR * (1 - 0.16 * waistBell * activeWolf + 0.02 * ribBell);
      const ry = baseR * (1 - 0.22 * waistBell * (1 - up * 0.55) * activeWolf + 0.17 * ribBell * (1 - up * 0.45));
      return { c, ax, up: upDir, side: sideDir, rx, ry };
    }
    const tn = clamp((t - 1.0) / 0.6, 0, 1);
    const c = bez3(chest, neckMid, occiput, tn);
    const ax = v3Nrm(
      v3Sub(bez3(chest, neckMid, occiput, Math.min(1, tn + 0.05)), bez3(chest, neckMid, occiput, Math.max(0, tn - 0.05))),
      v3Nrm(v3Sub(occiput, chest), [0, 1, 0])
    );
    const upDir = v3Nrm(v3AddScaled(spineFrame.y, ax, -v3Dot(spineFrame.y, ax)), torsoFrame.y);
    const sideDir = v3Nrm(v3Cross(upDir, ax), torsoFrame.x);
    const r = mix(rc * 0.88, rn, Math.pow(tn, 0.72));
    return { c, ax, up: upDir, side: sideDir, rx: r * 0.94, ry: r * 1.02 };
  };

  // ---- 4-Segment Athletic Wolf Forelimbs ----
  const buildFrontLeg = (L: CatSkeleton['legFL'], side: number): WolfFrontLeg => {
    const scapula = v3AddScaled(
      v3AddScaled(v3AddScaled(chest, torsoFrame.x, side * 6.4), spineFrame.y, 4.6 * (1 - up * 0.45)),
      spineFrame.z,
      -2.4 * (1 - up)
    );
    // Anchored cleanly OUTSIDE the sleeveless cuirass armhole so white fur shoulder pops out cleanly!
    const canShoulder = v3AddScaled(
      v3AddScaled(v3AddScaled(chest, torsoFrame.x, side * 9.6), spineFrame.y, -2.6 * (1 - up * 0.5)),
      torsoFrame.z,
      3.4 * (1 - up * 0.35) + 3.2 * up
    );
    const shoulder = v3Lerp(toTup(L.hip), canShoulder, activeWolf);
    const paw = toTup(L.paw);
    const foot = toTup(L.foot);
    const toe = toTup(L.toe);

    const pawLift = smooth(paw[1] - floor, 3, 14);
    const wristDir = v3Lerp([0, 1, 0], v3Nrm(v3Sub(shoulder, paw), [0, 1, 0]), pawLift * 0.82);
    const wrist = v3AddScaled(paw, wristDir, 3.6);

    const lHum = mix(13.8, 12.0, up);
    const lFore = mix(15.8, 13.6, up);
    const elbowPole = v3Nrm(
      v3AddScaled(
        v3AddScaled(v3Mul(torsoFrame.z, -1.0), torsoFrame.y, -0.32 * (1 - up)),
        torsoFrame.x,
        side * 0.22
      ),
      [0, 0, -1]
    );
    const canElbow = solve2BoneIK(shoulder, wrist, lHum, lFore, elbowPole);
    const elbow = v3Lerp(toTup(L.knee), canElbow, activeWolf);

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
      rScap: 5.4,
      rShld: 5.6,
      rElb: 4.5,
      rWri: 3.6,
    };
  };

  // ---- 4-Segment Digitigrade Wolf Z-Hindlimbs ----
  const buildHindLeg = (L: CatSkeleton['legBL'], side: number): WolfHindLeg => {
    const canHip = v3AddScaled(
      v3AddScaled(v3AddScaled(pelvis, torsoFrame.x, side * (8.6 + 2.0 * up)), spineFrame.y, -0.5),
      torsoFrame.z,
      1.0 * (1 - up) + 1.8 * up
    );
    const hip = v3Lerp(toTup(L.hip), canHip, activeWolf);
    const paw = toTup(L.paw);
    const foot = toTup(L.foot);
    const toe = toTup(L.toe);

    const legVec = v3Sub(paw, hip);
    const legDist = Math.max(6, v3Len(legVec));
    const legDown = v3Nrm(legVec, [0, -1, 0]);
    let legFwd = v3AddScaled(torsoFrame.z, legDown, -v3Dot(torsoFrame.z, legDown));
    if (v3Len(legFwd) < 0.15) legFwd = v3AddScaled(spineFrame.z, legDown, -v3Dot(spineFrame.z, legDown));
    legFwd = v3Nrm(legFwd, torsoFrame.z);

    // Pronounced athletic wolf digitigrade Z-bend (forward muscular stifle -> backward protruding hock -> vertical metatarsus)
    const stretchRelax = 1 - smooth(legDist, 30, 48) * 0.5;
    const stifleStand = v3AddScaled(
      v3AddScaled(v3AddScaled(hip, legDown, legDist * 0.39), legFwd, 9.2 * stretchRelax),
      torsoFrame.x,
      side * 1.8
    );
    const hockStand = v3AddScaled(
      v3AddScaled(v3AddScaled(hip, legDown, legDist * 0.72), legFwd, -8.4 * stretchRelax),
      torsoFrame.x,
      side * 0.8
    );
    if (hockStand[1] < floor + 5.6 && activeWolf > 0.5) {
      hockStand[1] = mix(hockStand[1], floor + 5.6, 0.78);
    }

    // Authentic sitting wolf haunch fold: folded OUTSIDE torso flanks (ZERO clipping into belly/chest!)
    const stifleSit = v3AddScaled(
      v3AddScaled(v3AddScaled(hip, torsoFrame.z, 8.6), [0, 1, 0], 2.4),
      torsoFrame.x,
      side * 5.2
    );
    const hockSit = v3AddScaled(
      v3AddScaled([hip[0], floor + 4.5, hip[2]], torsoFrame.z, -2.4),
      torsoFrame.x,
      side * 3.2
    );

    const canStifle = v3Lerp(stifleStand, stifleSit, up);
    const canHock = v3Lerp(hockStand, hockSit, up);

    const fbHock = v3Lerp(toTup(L.knee), paw, 0.52);
    const stifle = v3Lerp(toTup(L.knee), canStifle, activeWolf);
    const hock = v3Lerp(fbHock, canHock, activeWolf);

    return {
      side,
      hip,
      stifle,
      hock,
      paw,
      foot,
      toe,
      dir: toTup(L.dir),
      rHip: mix(8.2, 9.6, up),
      rStifle: mix(6.1, 7.2, up),
      rHock: 4.1,
      rAnkle: 3.6,
    };
  };

  const frontL = buildFrontLeg(sk.legFL, 1);
  const frontR = buildFrontLeg(sk.legFR, -1);
  const hindL = buildHindLeg(sk.legBL, 1);
  const hindR = buildHindLeg(sk.legBR, -1);

  // ---- Tied Plume Wolf Tail ----
  const tn = sk.tail.length - 1;
  const bandU = sdf.tail.bandAt;
  const tailR = (u: number): number => {
    if (u <= bandU) {
      const k = u / bandU;
      const swell = Math.sin(k * PI * 0.85);
      const pinch = 1 - 0.68 * smooth(k, 0.72, 1.0);
      return Math.max(2.1, (3.4 + 5.0 * swell) * pinch);
    }
    return 2.0;
  };

  const tailPts: Vec3[] = [];
  const gndTail = (pose.tail.ground ?? 1) > 0.4;
  const wolfFlow = isRoll || isSleep ? 0 : 1 - up * 0.78;
  const tailOffset = v3Sub(pelvis, skPel);
  const tRoot = v3Add(toTup(sk.tail[0]), tailOffset);
  const rollCenter = v3Lerp(v3Lerp(pelvis, chest, 0.5), head, 0.35);

  for (let i = 0; i <= tn; i++) {
    const u = i / Math.max(1, tn);
    const raw = v3Add(toTup(sk.tail[i]), tailOffset);
    let pt: Vec3;
    if (isRoll) {
      // Hug curled ball cleanly during somersault so tail never pokes awkwardly through body
      const q = v3Lerp(raw, rollCenter, 0.12 + 0.16 * u);
      const df = v3Sub(q, rollCenter);
      const dl = v3Len(df);
      const maxR = 25.5;
      pt = dl > maxR ? v3AddScaled(rollCenter, df, maxR / dl) : q;
    } else if (wolfFlow > 0.02) {
      const sBack = 42.0 * u;
      const sUp = -3.8 * Math.sin(u * PI * 0.9) + 12.5 * Math.pow(u, 2.05) - 1.2 * u;
      const sSide =
        (8.0 * Math.sin(u * PI * 1.1 - 0.32) + 5.2 * Math.sin(swayPhase * 0.9 - u * 2.8)) * Math.pow(u, 1.15);
      const wolfP = v3AddScaled(
        v3AddScaled(v3AddScaled(tRoot, torsoFrame.z, -sBack), torsoFrame.y, sUp),
        torsoFrame.x,
        sSide
      );
      pt = v3Lerp(raw, wolfP, wolfFlow * 0.86);
      const minY = floor + tailR(u) + 0.8;
      if (gndTail && pt[1] < minY) pt[1] = minY;
    } else {
      pt = raw;
      const minY = floor + tailR(u) + 0.8;
      if (gndTail && pt[1] < minY) pt[1] = minY;
    }
    tailPts.push(pt);
  }

  // ---- Black Blade 3D Transform (Guaranteed Clear of Back Mane, Head & Sash!) ----
  let weapon: WolfAnatomy['weapon'] = {
    visible: false,
    dropped: false,
    attack: false,
    o: chest,
    x: [1, 0, 0],
    y: [0, 1, 0],
    z: [0, 0, 1],
    sc: 0.96,
    strikePoint: null,
  };

  if (sdf.weapon && sdf.weapon.style === 'black-blade' && !isRoll) {
    let wo: Vec3;
    let wx: Vec3;
    let wyW: Vec3;
    let wz: Vec3;
    let wsc: number;
    let strikePoint: Vec3 | null = null;

    if (isSleep) {
      // Resting flat on the floor clearly to the side & angled AWAY from snout (matching Ref Images 2 & 4!)
      const rootX = toTup(F.dir({ x: 1, y: 0, z: 0 }));
      const rootZ = toTup(F.dir({ x: 0, y: 0, z: 1 }));
      const fp = sdf.weapon.sleepFloorPos;
      wo = v3AddScaled(v3AddScaled([pose.root.x, floor + 3.0, pose.root.z], rootX, fp[0]), rootZ, fp[2]);
      wo[1] = floor + Math.max(3.0, fp[1]);
      wyW = v3Nrm(
        v3AddScaled(v3Mul(rootX, sdf.weapon.sleepDir[0]), rootZ, sdf.weapon.sleepDir[2]),
        [-0.72, 0, 0.69]
      );
      wz = [0, 1, 0];
      wx = v3Nrm(v3Cross(wz, wyW), [1, 0, 0]);
      wsc = 0.96;
    } else if (isAttack) {
      let anchor: Vec3;
      let slashDir: Vec3;
      if (stateTag === 'pawBoth') {
        // Dramatic sweeping diagonal two-paw cleave across the front (full broad blade silhouette at yaw=0!)
        anchor = v3Lerp(frontL.foot, frontR.foot, 0.5);
        anchor = v3AddScaled(
          v3AddScaled(v3AddScaled(anchor, torsoFrame.z, 12.5), torsoFrame.x, -8.5),
          [0, 1, 0],
          9.5
        );
        slashDir = v3Nrm(
          v3AddScaled(v3AddScaled(v3Mul(torsoFrame.x, 0.78), [0, 1, 0], 0.36), torsoFrame.z, 0.50)
        );
      } else {
        const leg = stateTag === 'pawLeft' ? frontL : frontR;
        const sSign = stateTag === 'pawLeft' ? 1 : -1;
        anchor = v3AddScaled(
          v3AddScaled(v3AddScaled(leg.foot, torsoFrame.z, 11.5), torsoFrame.x, sSign * 6.5),
          [0, 1, 0],
          6.8
        );
        slashDir = v3Nrm(
          v3AddScaled(v3AddScaled(torsoFrame.z, [0, 1, 0], 0.38), torsoFrame.x, sSign * 0.66)
        );
      }
      const af = orthoFrame(slashDir, [0, 1, 0]);
      wo = anchor;
      wyW = af.z;
      wx = af.x;
      wz = af.y;
      wsc = 1.15;
      strikePoint = v3AddScaled(anchor, wyW, 27);
    } else {
      // Slung diagonally across upper back CLEAR ABOVE mane V-cape and fluttering sash in all stances!
      const backC = v3Lerp(pelvis, chest, mix(0.62, 0.84, up));
      const dorsalLift = mix(23.5, 21.5, up);
      const sideOff = mix(10.8, 11.8, up);
      const fwdOff = mix(-3.2, -1.2, up);
      wo = v3AddScaled(
        v3AddScaled(v3AddScaled(backC, spineFrame.x, sideOff), spineFrame.y, dorsalLift),
        spineFrame.z,
        fwdOff
      );
      const axStand = v3AddScaled(
        v3AddScaled(v3Mul(spineFrame.x, -0.66), spineFrame.y, 0.06),
        spineFrame.z,
        -0.75
      );
      const axSit = v3AddScaled(
        v3AddScaled(v3Mul(spineFrame.x, -0.78), spineFrame.y, -0.14),
        spineFrame.z,
        -0.61
      );
      wyW = v3Nrm(v3Lerp(axStand, axSit, up));
      wz = v3Nrm(v3AddScaled(spineFrame.y, wyW, -v3Dot(spineFrame.y, wyW)), spineFrame.y);
      wx = v3Nrm(v3Cross(wyW, wz), spineFrame.x);
      wsc = 0.96;
    }

    weapon = {
      visible: true,
      dropped: isSleep,
      attack: isAttack,
      o: wo,
      x: wx,
      y: wyW,
      z: wz,
      sc: wsc,
      strikePoint,
    };
  }

  return {
    pelvis,
    lumbar,
    chest,
    withers,
    neckMid,
    occiput,
    head,
    hx,
    hy,
    hz,
    headScale,
    hp,
    torsoFrame,
    spineFrame,
    up,
    isRoll,
    isSleep,
    isAttack,
    activeWolf,
    jawAngle: clamp(pose.mouth?.open || 0, 0, 1.15) * 0.56,
    frontL,
    frontR,
    hindL,
    hindR,
    tailPts,
    tailR,
    spineSample,
    weapon,
  };
}

// ==================== 3D Solid Part Builders ====================

interface MalikethMats {
  fur: MatDef;
  armor: MatDef;
  armorInner: MatDef;
  gold: MatDef;
  blade: MatDef;
  crimson: MatDef;
  ink: MatDef;
  mouth: MatDef;
  tongue: MatDef;
  fang: MatDef;
  blush: MatDef;
  pad: MatDef;
}

function makeMalikethMats(pal: SdfRigSpec['palette']): MalikethMats {
  return {
    fur: { base: hexToRgb01(pal.fur), shade: hexToRgb01(pal.furShade), litMode: 1, matGroup: 1 },
    armor: { base: hexToRgb01(pal.armor), shade: hexToRgb01(pal.armorShade), litMode: 1, matGroup: 3 },
    armorInner: { base: hexToRgb01('#26252B'), shade: hexToRgb01('#17161B'), litMode: 1, matGroup: 3 },
    gold: {
      base: hexToRgb01(pal.gold),
      shade: hexToRgb01('#B38022'),
      spec: hexToRgb01(pal.goldHighlight),
      litMode: 2,
      matGroup: 2,
    },
    blade: {
      base: hexToRgb01(pal.blade),
      shade: hexToRgb01(pal.bladeShade),
      spec: hexToRgb01('#54505D'),
      litMode: 2,
      matGroup: 4,
    },
    crimson: { base: hexToRgb01(pal.crimson), shade: hexToRgb01('#8E1726'), litMode: 0, matGroup: 0 },
    ink: { base: hexToRgb01(pal.outline), shade: hexToRgb01('#151418'), litMode: 0, matGroup: 0 },
    mouth: { base: hexToRgb01(pal.mouth), shade: hexToRgb01('#48121D'), litMode: 0, matGroup: 0 },
    tongue: { base: hexToRgb01(pal.tongue), shade: hexToRgb01('#D06C7C'), litMode: 0, matGroup: 0 },
    fang: { base: [1, 1, 1], shade: [0.92, 0.9, 0.9], litMode: 0, matGroup: 0 },
    blush: { base: hexToRgb01(pal.blush), shade: hexToRgb01(pal.blush), litMode: 0, matGroup: 0 },
    pad: { base: hexToRgb01('#F49CAC'), shade: hexToRgb01('#DC7C90'), litMode: 0, matGroup: 0 },
  };
}

/** Build a solid 3D tapered curved fur lock (used for heroic lion-wolf mane & tail brush tufts!). */
function addSolidFurLock(
  eng: WebGLPetEngine,
  origin: Vec3,
  dir: Vec3,
  upHint: Vec3,
  length: number,
  wBase: number,
  tBase: number,
  curveUp: number,
  curveSide: number,
  floor: number,
  isRoll: boolean,
  mat: MatDef,
  partId: number,
  seg = 10
): void {
  const f0 = orthoFrame(dir, upHint);
  const steps = 6;
  const spine: Vec3[] = [];
  const rxList: number[] = [];
  const ryList: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const bendUp = curveUp * length * (u * u * 0.85 + Math.sin(u * PI) * 0.15);
    const bendSide = curveSide * length * (u * u);
    const p = v3AddScaled(
      v3AddScaled(v3AddScaled(origin, f0.z, u * length), f0.y, bendUp),
      f0.x,
      bendSide
    );
    if (!isRoll && p[1] < floor + 2.5) p[1] = floor + 2.5;
    spine.push(p);
    // Plump fuller body near base/mid, tapering sharply into crisp manga wolf spike tip
    const env = i === steps ? 0.08 : Math.pow(1 - u, 0.72) * (0.85 + 0.25 * Math.sin(u * PI));
    rxList.push(Math.max(0.15, wBase * env));
    ryList.push(Math.max(0.15, tBase * env));
  }

  const frames: EllipticalFrame[] = [];
  for (let i = 0; i <= steps; i++) {
    const tang = v3Nrm(v3Sub(spine[Math.min(steps, i + 1)], spine[Math.max(0, i - 1)]), f0.z);
    const fr = orthoFrame(tang, f0.y);
    frames.push({ c: spine[i], x: fr.x, y: fr.y, z: fr.z, rx: rxList[i], ry: ryList[i] });
  }
  eng.addEllipticalLoft(frames, mat, partId, seg, true, false);

  // Close sharp pointed tip cleanly
  eng.record(mat, partId, () => {
    const tip = spine[steps];
    const prev = frames[steps - 1];
    const ring: Vec3[] = [];
    const nrms: Vec3[] = [];
    for (let k = 0; k < seg; k++) {
      const a = (TAU * k) / seg;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ring.push([
        prev.c[0] + prev.x[0] * ca * prev.rx + prev.y[0] * sa * prev.ry,
        prev.c[1] + prev.x[1] * ca * prev.rx + prev.y[1] * sa * prev.ry,
        prev.c[2] + prev.x[2] * ca * prev.rx + prev.y[2] * sa * prev.ry,
      ]);
      nrms.push(v3Nrm([prev.x[0] * ca + prev.y[0] * sa, prev.x[1] * ca + prev.y[1] * sa, prev.x[2] * ca + prev.y[2] * sa]));
    }
    const tipN = prev.z;
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      eng.pushTri(tip, ring[k], ring[k2], tipN, nrms[k], nrms[k2]);
    }
  });
}

/** Build a sculpted 3D wolf paw with 3 distinct rounded toes, dark sharp claws, and pink pads. */
function addWolfPaw(
  eng: WebGLPetEngine,
  foot: Vec3,
  dirLocal: Vec3,
  F: SkInternal['F'],
  mats: MalikethMats,
  partId: number,
  showPads: boolean
): void {
  const fd = v3Nrm(toTup(F.vec(toObj(dirLocal))), [0, 0, 1]);
  const sd = v3Nrm(toTup(F.vec(toObj(v3Nrm(v3Cross([0, 1, 0], dirLocal), [1, 0, 0])))), [1, 0, 0]);
  const ud = v3Nrm(v3Cross(fd, sd), [0, 1, 0]);
  const toW = (p: Vec3): Vec3 => [
    foot[0] + sd[0] * p[0] + ud[0] * p[1] + fd[0] * p[2],
    foot[1] + sd[1] * p[0] + ud[1] * p[1] + fd[1] * p[2],
    foot[2] + sd[2] * p[0] + ud[2] * p[1] + fd[2] * p[2],
  ];

  // Plush central wolf paw cushion
  eng.addEllipsoid(toW, [0, 0.2, 0.4], [4.3, 2.8, 4.4], mats.fur, partId, undefined, 14);

  // 3 distinct chubby wolf toes fanning cleanly forward + cute sharp dark claws
  const toeSpecs: Array<[number, number, number]> = [
    [-2.75, 3.0, 1.85],
    [0.0, 4.0, 2.05],
    [2.75, 3.0, 1.85],
  ];
  for (const [tx, tz, tr] of toeSpecs) {
    eng.addEllipsoid(toW, [tx, -0.35, tz], [tr, tr * 0.92, tr * 1.15], mats.fur, partId, undefined, 10);
    // Cute little 3D curved dark claw peeking out of each toe tip
    eng.addTube(
      [toW([tx, -0.5, tz + tr * 0.7]), toW([tx, -1.15, tz + tr * 1.65])],
      [0.82, 0.2],
      mats.ink,
      partId,
      6,
      1,
      true,
      true
    );
  }

  // Rosy pink central palm pad & 3 plump toe-beans (visible on sitting/raised/sleeping paws!)
  if (showPads) {
    eng.addEllipsoid(toW, [0, -1.7, 0.8], [2.4, 1.0, 2.1], mats.pad, partId, undefined, 10);
    for (const [tx, tz] of toeSpecs) {
      eng.addEllipsoid(toW, [tx * 0.95, -1.65, tz + 0.5], [1.15, 0.75, 1.2], mats.pad, partId, undefined, 8);
    }
  }
}

/** Build Maliketh's iconic thick-walled watertight 3D Black-Gold Gothic V-Hood Helm & Cheek Guards! */
function addMalikethHelm(eng: WebGLPetEngine, anat: WolfAnatomy, mats: MalikethMats): void {
  const S: Vec3 = [14.8, 13.6, 15.6];

  const helmSurface = (az: number, el: number, extraR: number): [Vec3, Vec3] => {
    const dx = Math.sin(az) * Math.cos(el);
    const dy = Math.sin(el);
    const dz = Math.cos(az) * Math.cos(el);
    const rx = S[0] + extraR;
    const ry = S[1] + extraR;
    const rz = S[2] + extraR;
    const k = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2);
    let lx = dx * k;
    let ly = dy * k;
    let lz = dz * k;

    // Long pointed wolf-knight V-visor beak sweeping forward over the entire elongated snout bridge!
    const snoutBridge = Math.exp(-az * az * 2.8) * smooth(el, -0.36, 0.14) * (1 - smooth(el, 0.30, 1.02));
    lz += snoutBridge * 13.8;
    ly -= snoutBridge * 1.1;

    // Gothic temple wing flares above ears/cheeks
    const browWing = Math.exp(-Math.pow((Math.abs(az) - 0.74) / 0.24, 2)) * (1 - smooth(Math.abs(el - 0.22), 0.12, 0.52));
    lx += Math.sign(az || 1) * browWing * 2.8;
    lz += browWing * 1.6;

    // Dramatic sharp gothic central crown peak curving gracefully back (matching Reference Images 1 & 5!)
    const crownPeak = Math.exp(-az * az * 5.0) * smooth(el, 0.36, 1.24);
    ly += crownPeak * 5.8;
    lz += crownPeak * 1.4;

    const nx = lx / (rx * rx);
    const ny = ly / (ry * ry);
    const nz = lz / (rz * rz);
    const nW = v3Nrm([
      anat.hx[0] * nx + anat.hy[0] * ny + anat.hz[0] * nz,
      anat.hx[1] * nx + anat.hy[1] * ny + anat.hz[1] * nz,
      anat.hx[2] * nx + anat.hy[2] * ny + anat.hz[2] * nz,
    ]);
    return [anat.hp(lx, ly, lz), nW];
  };

  const rimEl = (az: number) => {
    const a = Math.abs(az);
    if (a < 0.76) {
      // Sharp V-beak dip right over nose, sweeping high over eyes to temple wing
      return mix(-0.14, 0.23, Math.pow(a / 0.76, 0.76));
    }
    const u = Math.min(1, (a - 0.76) / (1.72 - 0.76));
    return mix(0.23, 0.68, u * u);
  };

  const nAz = 24;
  const nEl = 6;
  const outP: Vec3[][] = [];
  const outN: Vec3[][] = [];
  const inP: Vec3[][] = [];

  for (let ei = 0; ei <= nEl; ei++) {
    const ru = ei / nEl;
    const rowO: Vec3[] = [];
    const rowNO: Vec3[] = [];
    const rowI: Vec3[] = [];
    for (let ai = 0; ai <= nAz; ai++) {
      const az = mix(-1.72, 1.72, ai / nAz);
      const el = mix(rimEl(az), PI * 0.48, ru);
      const [po, no] = helmSurface(az, el, 2.05);
      const [pi] = helmSurface(az, el, 0.65);
      rowO.push(po);
      rowNO.push(no);
      rowI.push(pi);
    }
    outP.push(rowO);
    outN.push(rowNO);
    inP.push(rowI);
  }

  // Closed thick-walled solid helm mesh (outer wall + inner wall + sealed rim border -> ZERO cracks!)
  eng.record(mats.armor, PID_HELM, () => {
    for (let ei = 0; ei < nEl; ei++) {
      for (let ai = 0; ai < nAz; ai++) {
        // Outer shell
        eng.pushQuad(
          outP[ei][ai], outP[ei][ai + 1], outP[ei + 1][ai + 1], outP[ei + 1][ai],
          outN[ei][ai], outN[ei][ai + 1], outN[ei + 1][ai + 1], outN[ei + 1][ai]
        );
        // Inner dark lining
        const nIn00 = v3Mul(outN[ei][ai], -1);
        const nIn10 = v3Mul(outN[ei][ai + 1], -1);
        const nIn11 = v3Mul(outN[ei + 1][ai + 1], -1);
        const nIn01 = v3Mul(outN[ei + 1][ai], -1);
        eng.pushQuad(inP[ei][ai], inP[ei + 1][ai], inP[ei + 1][ai + 1], inP[ei][ai + 1], nIn00, nIn01, nIn11, nIn10);
      }
    }
    // Stitch front/lower rim thickness wall
    for (let ai = 0; ai < nAz; ai++) {
      eng.pushFlatQuad(inP[0][ai], inP[0][ai + 1], outP[0][ai + 1], outP[0][ai]);
    }
    // Stitch rear side borders
    for (let ei = 0; ei < nEl; ei++) {
      eng.pushFlatQuad(outP[ei][0], outP[ei + 1][0], inP[ei + 1][0], inP[ei][0]);
      eng.pushFlatQuad(inP[ei][nAz], inP[ei + 1][nAz], outP[ei + 1][nAz], outP[ei][nAz]);
    }
  });

  // Solid thick integrated armored Cheek Guards descending cleanly from both helm temple rims!
  for (const s of [1, -1]) {
    const cgGridO: Vec3[][] = [];
    const cgGridI: Vec3[][] = [];
    const cgNrm: Vec3[][] = [];
    const rows = 4;
    const cols = 3;
    for (let r = 0; r <= rows; r++) {
      const rv = r / rows;
      const rO: Vec3[] = [];
      const rI: Vec3[] = [];
      const rN: Vec3[] = [];
      for (let c = 0; c <= cols; c++) {
        const cu = c / cols;
        // Taper gracefully from wide temple attachment down to sharp curved point along jaw!
        const halfSpan = mix(0.22, 0.03, Math.pow(rv, 1.15));
        const azCenter = s * mix(0.80, 0.72, rv);
        const az = azCenter + s * (cu * 2 - 1) * halfSpan;
        const elTop = rimEl(az) + 0.08;
        const el = mix(elTop, -0.60, rv);
        const [po, no] = helmSurface(az, el, 2.25);
        const [pi] = helmSurface(az, el, 0.85);
        rO.push(po);
        rI.push(pi);
        rN.push(no);
      }
      cgGridO.push(rO);
      cgGridI.push(rI);
      cgNrm.push(rN);
    }

    eng.record(mats.armor, PID_HELM, () => {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          eng.pushQuad(
            cgGridO[r][c], cgGridO[r][c + 1], cgGridO[r + 1][c + 1], cgGridO[r + 1][c],
            cgNrm[r][c], cgNrm[r][c + 1], cgNrm[r + 1][c + 1], cgNrm[r + 1][c]
          );
          const n0 = v3Mul(cgNrm[r][c], -1);
          const n1 = v3Mul(cgNrm[r][c + 1], -1);
          const n2 = v3Mul(cgNrm[r + 1][c + 1], -1);
          const n3 = v3Mul(cgNrm[r + 1][c], -1);
          eng.pushQuad(cgGridI[r][c], cgGridI[r + 1][c], cgGridI[r + 1][c + 1], cgGridI[r][c + 1], n0, n3, n2, n1);
        }
      }
      for (let r = 0; r < rows; r++) {
        eng.pushFlatQuad(cgGridO[r][0], cgGridO[r + 1][0], cgGridI[r + 1][0], cgGridI[r][0]);
        eng.pushFlatQuad(cgGridI[r][cols], cgGridI[r + 1][cols], cgGridO[r + 1][cols], cgGridO[r][cols]);
      }
    });

    // Continuous 3D gold rim outlining each cheek guard (front edge -> bottom tip -> back edge)
    const cgTrim: Vec3[] = [];
    for (let r = 0; r <= rows; r++) cgTrim.push(v3AddScaled(cgGridO[r][0], cgNrm[r][0], 0.35));
    for (let r = rows; r >= 0; r--) cgTrim.push(v3AddScaled(cgGridO[r][cols], cgNrm[r][cols], 0.35));
    eng.addTube(cgTrim, cgTrim.map(() => 0.78), mats.gold, PID_HELM, 8, 1, true, true);
  }

  // ---- Raised 3D Solid Gold Trim Strips on Helm (Same Parametric Surface -> ZERO Clipping!) ----
  // 1. Full V-visor lower gold border
  const visorTrim: Vec3[] = [];
  for (let ai = 0; ai <= nAz; ai++) {
    const az = mix(-1.66, 1.66, ai / nAz);
    const [p, n] = helmSurface(az, rimEl(az) + 0.015, 2.38);
    visorTrim.push(v3AddScaled(p, n, 0.25));
  }
  eng.addTube(visorTrim, visorTrim.map(() => 0.92), mats.gold, PID_HELM, 8, 1, true, true);

  // 2. Sharp gothic center crest gold ridge from V-beak tip up over crown peak
  const crestTrim: Vec3[] = [];
  for (let i = 0; i <= 12; i++) {
    const el = mix(-0.14, 1.38, i / 12);
    const [p, n] = helmSurface(0, el, 2.42);
    crestTrim.push(v3AddScaled(p, n, 0.32));
  }
  eng.addTube(crestTrim, crestTrim.map((_, i) => (i < 2 || i > 10 ? 0.65 : 0.92)), mats.gold, PID_HELM, 8, 1, true, true);

  // 3. Signature curved gothic gold brow filigree waves (matching Reference Image 5!)
  for (const s of [1, -1]) {
    const filigree: Vec3[] = [];
    for (let i = 0; i <= 7; i++) {
      const u = i / 7;
      const az = s * mix(0.14, 0.68, u);
      const el = mix(0.08, 0.44, u) + 0.09 * Math.sin(u * PI * 2);
      const [p, n] = helmSurface(az, el, 2.36);
      filigree.push(v3AddScaled(p, n, 0.22));
    }
    eng.addTube(filigree, filigree.map(() => 0.62), mats.gold, PID_HELM, 6, 1, true, true);
  }
}

/** Build plush convex-backed + front-cupped true 3D armored wolf ears with raised 3D gold rims! */
function addMalikethEar(
  eng: WebGLPetEngine,
  anat: WolfAnatomy,
  side: 1 | -1,
  earPose: { pitch?: number; splay?: number },
  mats: MalikethMats
): void {
  const partId = side > 0 ? PID_EAR_L : PID_EAR_R;
  const bc: Vec3 = [12.4, 11.4, 0.6];
  const ev = v3Nrm([0.82, 0.50, -0.28]); // sleek outward-swept armored wolf ears (matching Reference Images 1-5!)
  const euRaw = v3Nrm([0.52, -0.82, -0.22]);
  const eu = v3Nrm(v3AddScaled(euRaw, ev, -v3Dot(euRaw, ev)));
  let ew = v3Nrm(v3Cross(ev, eu));
  if (ew[2] < 0) ew = v3Mul(ew, -1);

  const earLen = 17.2;
  const baseHW = 5.9;
  const pi = -(earPose.pitch || 0) * 0.58 - (anat.isRoll ? 0.42 : 0);
  const sp = -(earPose.splay || 0) * 0.55;

  const earW = (lp: Vec3): Vec3 => {
    let r = v3Sub(lp, bc);
    r = v3RotAxis(r, [1, 0, 0], pi);
    r = v3RotAxis(r, [0, 0, 1], sp);
    const p = v3Add(bc, r);
    return anat.hp(side * p[0], p[1], p[2]);
  };

  const earProfile = (v: number): [number, number, number, number, number] => {
    // Sleek leaf-curved wolf ear silhouette (matching Reference Images 1-5!)
    const wh = baseHW * Math.pow(Math.max(0, 1 - Math.pow(v, 1.55)), 0.62) * (0.86 + 0.24 * Math.sin(v * PI));
    const uShift = 0.8 * Math.sin(v * PI);
    const tBack = 4.6 * Math.pow(Math.max(0, 1 - Math.pow(v, 1.45)), 0.6);
    const tFront = 2.6 * Math.pow(Math.max(0, 1 - Math.pow(v, 1.55)), 0.6);
    const wSweep = -1.2 * Math.pow(v, 1.6);
    return [wh, uShift, tBack, tFront, wSweep];
  };

  // 1. Solid closed 3D outer armored ear shell
  const NV = 12;
  const NA = 16;
  eng.record(mats.armor, partId, () => {
    const grid: Vec3[][] = [];
    const nGrid: Vec3[][] = [];
    for (let j = 0; j <= NV; j++) {
      const v = Math.sin((j / NV) * PI * 0.5);
      const [wh, us, tb, tf, ws] = earProfile(v);
      const row: Vec3[] = [];
      const nRow: Vec3[] = [];
      const center = v3AddScaled(bc, ev, v * earLen);
      const cW = earW(center);
      for (let k = 0; k < NA; k++) {
        const a = (TAU * k) / NA;
        const cu = Math.cos(a);
        const sw = Math.sin(a);
        const dw = sw >= 0 ? sw * tf - 0.9 * Math.sin(v * PI) * (1 - cu * cu) : sw * tb;
        const p = v3AddScaled(v3AddScaled(v3AddScaled(bc, ev, v * earLen), eu, us + cu * wh), ew, ws + dw);
        const wp = earW(p);
        row.push(wp);
        nRow.push(v3Nrm(v3Sub(wp, cW), anat.hy));
      }
      grid.push(row);
      nGrid.push(nRow);
    }
    for (let j = 0; j < NV; j++) {
      for (let k = 0; k < NA; k++) {
        const k2 = (k + 1) % NA;
        eng.pushQuad(
          grid[j][k], grid[j + 1][k], grid[j + 1][k2], grid[j][k2],
          nGrid[j][k], nGrid[j + 1][k], nGrid[j + 1][k2], nGrid[j][k2]
        );
      }
    }
  });

  // 2. Recessed dark inner ear concave bowl (conforming strictly to front surface!)
  eng.record(mats.armorInner, partId, () => {
    const NR = 5;
    const NK = 16;
    const grid: Vec3[][] = [];
    const nFront = v3Nrm(v3Sub(earW(v3Add(bc, ew)), earW(bc)), anat.hz);
    const vb = 0.08;
    const vt = 0.80;
    for (let ri = 0; ri <= NR; ri++) {
      const rd = ri / NR;
      const row: Vec3[] = [];
      for (let k = 0; k < NK; k++) {
        const a = (TAU * k) / NK;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const v = vb + (vt - vb) * (0.5 + 0.5 * sa * rd);
        const [wo, us, , tf, ws] = earProfile(v);
        const tv = clamp((v - vb) / (vt - vb), 0, 1);
        const env = Math.sqrt(Math.max(0, 1 - (2 * tv - 1) ** 2));
        const ui = ca * rd * (wo * 0.62) * (0.45 + 0.55 * Math.pow(env, 0.45));
        const up = us + ui;
        const uf = clamp((up - us) / Math.max(1e-4, wo), -0.9, 0.9);
        const sw = Math.sqrt(Math.max(0, 1 - uf * uf));
        const dw = sw * tf - 0.9 * Math.sin(v * PI) * (1 - uf * uf) + 0.52;
        row.push(earW(v3AddScaled(v3AddScaled(v3AddScaled(bc, ev, v * earLen), eu, up), ew, ws + dw)));
      }
      grid.push(row);
    }
    for (let ri = 0; ri < NR; ri++) {
      for (let k = 0; k < NK; k++) {
        const k2 = (k + 1) % NK;
        eng.pushQuad(grid[ri][k], grid[ri + 1][k], grid[ri + 1][k2], grid[ri][k2], nFront, nFront, nFront, nFront);
      }
    }
  });

  // 3. Signature raised 3D gold outer rim tracing the leaf ear contour (matching Images 1-5!)
  const rimPts: Vec3[] = [];
  const rimSteps = 10;
  for (let i = 0; i <= rimSteps; i++) {
    const v = i / rimSteps;
    const [wh, us, , , ws] = earProfile(v);
    rimPts.push(earW(v3AddScaled(v3AddScaled(v3AddScaled(bc, ev, v * earLen), eu, us + wh + 0.25), ew, ws + 0.3)));
  }
  for (let i = rimSteps - 1; i >= 0; i--) {
    const v = i / rimSteps;
    const [wh, us, , , ws] = earProfile(v);
    rimPts.push(earW(v3AddScaled(v3AddScaled(v3AddScaled(bc, ev, v * earLen), eu, us - wh - 0.25), ew, ws + 0.3)));
  }
  eng.addTube(rimPts, rimPts.map(() => 0.72), mats.gold, partId, 8, 1, true, true);
}

/** Build sleeveless scalloped 3D chest cuirass (with real shoulder armholes!) + pelvis V-guard + 3D back sash (`ひらひら`). */
function addTorsoArmorAndSash(
  eng: WebGLPetEngine,
  anat: WolfAnatomy,
  mats: MalikethMats,
  swayPhase: number,
  floor: number
): void {
  const torsoPt = (t: number, ang: number, extraR: number): [Vec3, Vec3] => {
    const sp = anat.spineSample(t);
    const ca = Math.cos(ang); // +1 = ventral belly/sternum, -1 = dorsal back
    const sa = Math.sin(ang); // ±1 = left/right flanks
    const rx = sp.rx + extraR;
    const ry = sp.ry + extraR;
    const p = v3AddScaled(v3AddScaled(sp.c, sp.up, -ca * ry), sp.side, sa * rx);
    const n = v3Nrm(v3AddScaled(v3Mul(sp.up, -ca / ry), sp.side, sa / rx));
    return [p, n];
  };

  // ---- 1. Sleeveless Scalloped Chest Cuirass (Exposes Fluffy White Belly & Shoulders!) ----
  const cSegs = 28;
  const cRings = 5;
  const cOutP: Vec3[][] = [];
  const cOutN: Vec3[][] = [];
  const cInP: Vec3[][] = [];

  for (let ri = 0; ri < cRings; ri++) {
    const ru = ri / (cRings - 1);
    const rO: Vec3[] = [];
    const rN: Vec3[] = [];
    const rI: Vec3[] = [];
    for (let i = 0; i <= cSegs; i++) {
      const ang = (i / cSegs) * TAU;
      const frontW = Math.max(0, Math.cos(ang)); // sternum/belly
      const backW = Math.max(0, -Math.cos(ang)); // dorsal back
      const scallop = Math.cos(ang * 6) * 0.042;
      // Sleeveless armhole arch on flanks (ang ≈ ±80°) so white shoulders emerge cleanly without clipping!
      const shoulderZone = Math.exp(-Math.pow((Math.abs(Math.sin(ang)) - 0.94) / 0.27, 2)) * (0.45 + 0.55 * frontW);
      const tLow = 0.50 + frontW * 0.12 + scallop + shoulderZone * 0.20;
      const tHigh = 1.06 + frontW * 0.18 + backW * 0.06 - shoulderZone * 0.22;
      const t = mix(tLow, Math.max(tLow + 0.08, tHigh), ru);
      const [po, no] = torsoPt(t, ang, 1.45);
      const [pi] = torsoPt(t, ang, -0.35);
      rO.push(po);
      rN.push(no);
      rI.push(pi);
    }
    cOutP.push(rO);
    cOutN.push(rN);
    cInP.push(rI);
  }

  eng.record(mats.armor, PID_CUIRASS, () => {
    for (let ri = 0; ri < cRings - 1; ri++) {
      for (let i = 0; i < cSegs; i++) {
        eng.pushQuad(
          cOutP[ri][i], cOutP[ri][i + 1], cOutP[ri + 1][i + 1], cOutP[ri + 1][i],
          cOutN[ri][i], cOutN[ri][i + 1], cOutN[ri + 1][i + 1], cOutN[ri + 1][i]
        );
      }
    }
    // Seal lower scalloped hem & upper collar wall for solid forged thickness
    for (let i = 0; i < cSegs; i++) {
      eng.pushFlatQuad(cInP[0][i], cInP[0][i + 1], cOutP[0][i + 1], cOutP[0][i]);
      eng.pushFlatQuad(cOutP[cRings - 1][i], cOutP[cRings - 1][i + 1], cInP[cRings - 1][i + 1], cInP[cRings - 1][i]);
    }
  });

  // Raised 3D Gold Trim Bands on Cuirass: scalloped lower hem + curved V-chest stripe + neck collar!
  for (const [ringIdx, rad] of [
    [0, 0.78],
    [2, 0.72],
    [cRings - 1, 0.92],
  ] as Array<[number, number]>) {
    const pts = cOutP[ringIdx].map((p, idx) => v3AddScaled(p, cOutN[ringIdx][idx], 0.34));
    eng.addTube(pts, pts.map(() => rad), mats.gold, PID_CUIRASS, 8, 1, false, false);
  }

  // ---- 2. Pelvis Waist V-Armor (Lateral Hip Cutout + Crisp Front V-Dip!) ----
  const wOutP: Vec3[][] = [];
  const wOutN: Vec3[][] = [];
  const wInP: Vec3[][] = [];
  for (let ri = 0; ri < 3; ri++) {
    const ru = ri / 2;
    const rO: Vec3[] = [];
    const rN: Vec3[] = [];
    const rI: Vec3[] = [];
    for (let i = 0; i <= cSegs; i++) {
      const ang = (i / cSegs) * TAU;
      const frontV = Math.pow(Math.max(0, Math.cos(ang)), 1.6) * 0.14;
      const hipCut = Math.exp(-Math.pow((Math.abs(Math.sin(ang)) - 0.92) / 0.25, 2)) * 0.08;
      const tLow = -0.02 - frontV + hipCut;
      const tHigh = 0.20 - frontV * 0.22;
      const t = mix(tLow, Math.max(tLow + 0.06, tHigh), ru);
      const [po, no] = torsoPt(t, ang, 1.38);
      const [pi] = torsoPt(t, ang, -0.35);
      rO.push(po);
      rN.push(no);
      rI.push(pi);
    }
    wOutP.push(rO);
    wOutN.push(rN);
    wInP.push(rI);
  }

  eng.record(mats.armor, PID_WAIST, () => {
    for (let ri = 0; ri < 2; ri++) {
      for (let i = 0; i < cSegs; i++) {
        eng.pushQuad(
          wOutP[ri][i], wOutP[ri][i + 1], wOutP[ri + 1][i + 1], wOutP[ri + 1][i],
          wOutN[ri][i], wOutN[ri][i + 1], wOutN[ri + 1][i + 1], wOutN[ri + 1][i]
        );
      }
    }
    for (let i = 0; i < cSegs; i++) {
      eng.pushFlatQuad(wInP[0][i], wInP[0][i + 1], wOutP[0][i + 1], wOutP[0][i]);
      eng.pushFlatQuad(wOutP[2][i], wOutP[2][i + 1], wInP[2][i + 1], wInP[2][i]);
    }
  });
  for (const [ringIdx, rad] of [
    [0, 0.68],
    [2, 0.84],
  ] as Array<[number, number]>) {
    const pts = wOutP[ringIdx].map((p, idx) => v3AddScaled(p, wOutN[ringIdx][idx], 0.34));
    eng.addTube(pts, pts.map(() => rad), mats.gold, PID_WAIST, 8, 1, false, false);
  }

  // ---- 3. Iconic 3D Thick Fluttering Back Sash (`ひらひら`, Reference Images 2 & 4!) ----
  if (!anat.isRoll) {
    const halfCtrl: Array<[Vec3, number]> = [
      [[10.6, 0.8, 3.8], 1.9],
      [[16.2, 1.8, -5.2], 2.9],
      [[17.4, 6.0, -13.8], 3.4],
      [[11.2, 10.6, -19.8], 3.3],
      [[0.0, 12.0, -21.8], 3.0],
    ];
    const midAnchor = v3Lerp(anat.pelvis, anat.chest, 0.36);
    const up = anat.up;
    const toWorldSash = (p: Vec3, sgn: number, uArch: number): Vec3 => {
      const env = Math.sin(uArch * PI);
      const flutter = Math.sin(swayPhase * 1.2 - uArch * PI * 2) * 2.1 * env;
      const q = v3AddScaled(
        v3AddScaled(
          v3AddScaled(midAnchor, anat.torsoFrame.x, p[0] * sgn),
          anat.torsoFrame.y,
          p[1] + flutter - up * 5.2 * env
        ),
        anat.torsoFrame.z,
        p[2] - up * 2.4 * env
      );
      if (q[1] < floor + 4.2) q[1] = floor + 4.2;
      return q;
    };

    const fullCtrl: Array<{ pt: Vec3; w: number }> = [];
    const mHalf = halfCtrl.length;
    for (let i = 0; i < mHalf; i++) {
      fullCtrl.push({ pt: toWorldSash(halfCtrl[i][0], 1, i / ((mHalf - 1) * 2)), w: halfCtrl[i][1] });
    }
    for (let i = mHalf - 2; i >= 0; i--) {
      fullCtrl.push({ pt: toWorldSash(halfCtrl[i][0], -1, 1 - i / ((mHalf - 1) * 2)), w: halfCtrl[i][1] });
    }

    const subN = 20;
    const sashPts: Vec3[] = [];
    const sashW: number[] = [];
    for (let s = 0; s <= subN; s++) {
      const t = (s / subN) * (fullCtrl.length - 1);
      const i0 = Math.min(fullCtrl.length - 2, Math.floor(t));
      const f = t - i0;
      sashPts.push(v3Lerp(fullCtrl[i0].pt, fullCtrl[i0 + 1].pt, f));
      sashW.push(mix(fullCtrl[i0].w, fullCtrl[i0 + 1].w, f));
    }

    eng.addThickRibbon(sashPts, sashW, 1.05, anat.torsoFrame.y, 1.55, 7, mats.armor, PID_SASH, mats.gold);
  }
}

/** Build true 3D beveled diamond knee shield seated cleanly on the forward wolf stifle! */
function addDiamondKneeShield(
  eng: WebGLPetEngine,
  hl: WolfHindLeg,
  anat: WolfAnatomy,
  F: SkInternal['F'],
  mats: MalikethMats,
  partId: number
): void {
  const thighAx = v3Nrm(v3Sub(hl.stifle, hl.hip), [0, -1, 0]);
  const rawOut = toTup(F.dir({ x: hl.side * 0.56, y: 0.14, z: 0.82 }));
  const kneeOut = v3Nrm(v3AddScaled(rawOut, thighAx, -v3Dot(rawOut, thighAx)), anat.torsoFrame.z);
  const kneeSide = v3Nrm(v3Cross(thighAx, kneeOut), anat.torsoFrame.x);

  const cBase = v3AddScaled(hl.stifle, kneeOut, hl.rStifle + 1.25);
  const cPeak = v3AddScaled(cBase, kneeOut, 2.5);
  const cBack = v3AddScaled(cBase, kneeOut, -0.9);
  const vTop = v3AddScaled(cBase, thighAx, -5.2);
  const vBot = v3AddScaled(cBase, thighAx, 5.2);
  const vL = v3AddScaled(cBase, kneeSide, 4.3);
  const vR = v3AddScaled(cBase, kneeSide, -4.3);

  eng.record(mats.armor, partId, () => {
    // Raised faceted front pyramid
    eng.pushFlatTri(cPeak, vTop, vL);
    eng.pushFlatTri(cPeak, vL, vBot);
    eng.pushFlatTri(cPeak, vBot, vR);
    eng.pushFlatTri(cPeak, vR, vTop);
    // Solid back cap
    eng.pushFlatTri(cBack, vL, vTop);
    eng.pushFlatTri(cBack, vBot, vL);
    eng.pushFlatTri(cBack, vR, vBot);
    eng.pushFlatTri(cBack, vTop, vR);
  });

  // Raised 3D gold diamond border frame!
  const framePts = [vTop, vL, vBot, vR, vTop].map((p) => v3AddScaled(p, kneeOut, 0.35));
  eng.addTube(framePts, framePts.map(() => 0.72), mats.gold, partId, 6, 1, true, true);
}

/** Build true 3D solid diamond-beveled Maliketh Black Blade with golden circular-eye crossguard & glowing crimson rune! */
function addSolidBlackBlade(eng: WebGLPetEngine, W: WolfAnatomy['weapon'], mats: MalikethMats): void {
  if (!W.visible) return;
  const wp = (x: number, y: number, z: number): Vec3 => [
    W.o[0] + (W.x[0] * x + W.y[0] * y + W.z[0] * z) * W.sc,
    W.o[1] + (W.x[1] * x + W.y[1] * y + W.z[1] * z) * W.sc,
    W.o[2] + (W.x[2] * x + W.y[2] * y + W.z[2] * z) * W.sc,
  ];

  // 1. Solid 3D Diamond-Beveled Obsidian Greatsword Blade (true ±2.3 spine thickness!)
  const bV: Vec3[] = [
    wp(0, 2.8, 2.3),    // 0: base ridge front
    wp(0, 2.8, -2.3),   // 1: base ridge back
    wp(5.6, 3.2, 0),    // 2: base left edge
    wp(-5.6, 3.2, 0),   // 3: base right edge
    wp(4.6, 11.2, 0),   // 4: left Maliketh notch indent
    wp(-6.2, 12.2, 0),  // 5: right edge flare
    wp(0, 16.8, 2.5),   // 6: mid ridge front
    wp(0, 16.8, -2.5),  // 7: mid ridge back
    wp(7.0, 18.2, 0),   // 8: wide upper left edge
    wp(-6.6, 20.2, 0),  // 9: wide upper right edge
    wp(0, 35.8, 0),     // 10: sharp greatsword tip
  ];
  const bFaces: Array<[number, number, number]> = [
    // Front (+Z)
    [0, 2, 4], [0, 4, 6], [0, 6, 5], [0, 5, 3],
    [6, 4, 8], [6, 8, 10], [6, 10, 9], [6, 9, 5],
    // Back (-Z)
    [1, 4, 2], [1, 7, 4], [1, 5, 7], [1, 3, 5],
    [7, 8, 4], [7, 10, 8], [7, 9, 10], [7, 5, 9],
    // Base seal
    [0, 3, 1], [0, 1, 2],
  ];
  eng.record(mats.blade, PID_WEAPON, () => {
    for (const [i0, i1, i2] of bFaces) {
      eng.pushFlatTri(bV[i0], bV[i1], bV[i2]);
    }
  });

  // Glowing crimson Destined Death fuller rune ridges along BOTH front & back center spines!
  eng.addTube([wp(0, 5.2, 2.45), wp(0, 16.8, 2.65), wp(0, 29.0, 0.9)], [0.85, 0.95, 0.32], mats.crimson, PID_WEAPON, 6, 1, true, true);
  eng.addTube([wp(0, 5.2, -2.45), wp(0, 16.8, -2.65), wp(0, 29.0, -0.9)], [0.85, 0.95, 0.32], mats.crimson, PID_WEAPON, 6, 1, true, true);

  // 2. Solid 3D Curved Golden Crossguard (true ±2.7 thickness!)
  const gV: Vec3[] = [
    wp(0, -2.2, 2.7),    // 0: bot front
    wp(0, -2.2, -2.7),   // 1: bot back
    wp(0, 3.8, 2.7),     // 2: top front
    wp(0, 3.8, -2.7),    // 3: top back
    wp(10.6, 2.6, 0),    // 4: left wing tip
    wp(-10.6, 2.6, 0),   // 5: right wing tip
    wp(8.6, -1.6, 0),    // 6: left lower corner
    wp(-8.6, -1.6, 0),   // 7: right lower corner
  ];
  const gFaces: Array<[number, number, number]> = [
    [0, 6, 4], [0, 4, 2], [0, 2, 5], [0, 5, 7],
    [1, 4, 6], [1, 3, 4], [1, 5, 3], [1, 7, 5],
    [2, 4, 3], [2, 3, 5], [0, 1, 6], [0, 7, 1],
  ];
  eng.record(mats.gold, PID_WEAPON, () => {
    for (const [i0, i1, i2] of gFaces) {
      eng.pushFlatTri(gV[i0], gV[i1], gV[i2]);
    }
  });

  // Central sculpted dark-eye ring + glowing crimson jewel on both sides of crossguard
  eng.addEllipsoid((p) => wp(p[0], p[1], p[2]), [0, 0.8, 0], [2.8, 2.8, 3.1], mats.armor, PID_WEAPON, undefined, 14);
  eng.addEllipsoid((p) => wp(p[0], p[1], p[2]), [0, 0.8, 0], [1.75, 1.75, 3.35], mats.crimson, PID_WEAPON, undefined, 12);

  // 3. Solid 3D Golden Hilt Grip & Spherical Pommel
  eng.addTube([wp(0, -13.2, 0), wp(0, -1.6, 0)], [2.0 * W.sc, 2.2 * W.sc], mats.gold, PID_WEAPON, 10, 1, true, true);
  eng.addEllipsoid((p) => wp(p[0], p[1], p[2]), [0, -14.2, 0], [3.3, 3.2, 3.0], mats.gold, PID_WEAPON, undefined, 14);
}

// ==================== Complete 3D Scene Assembly ====================

function buildMaliketh3DMesh(
  eng: WebGLPetEngine,
  anat: WolfAnatomy,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  stateTag: Rig3DStateTag,
  swayPhase: number
): void {
  const mats = makeMalikethMats(sdf.palette);
  const floor = pose.root.y;
  const K = (pose as unknown as Record<string, unknown>);
  void K;

  // 1. Athletic Slender Canine Torso + Deep Ribcage + Tucked Lumbar + Diagonal Muscular Neck (`PID_BODY`)
  const spineFrames: EllipticalFrame[] = [];
  const nBody = 12;
  const nNeck = 6;
  for (let i = 0; i <= nBody; i++) {
    const sp = anat.spineSample(i / nBody);
    spineFrames.push({ c: sp.c, x: sp.side, y: sp.up, z: sp.ax, rx: sp.rx, ry: sp.ry });
  }
  for (let i = 1; i <= nNeck; i++) {
    const sp = anat.spineSample(1.0 + (i / nNeck) * 0.6);
    spineFrames.push({ c: sp.c, x: sp.side, y: sp.up, z: sp.ax, rx: sp.rx, ry: sp.ry });
  }
  eng.addEllipticalLoft(spineFrames, mats.fur, PID_BODY, 18, true, true);

  // 2. Four Athletic Canine Limbs + Sculpted 3D Wolf Paws + Coaxial Striped Armor
  const showPadsAll =
    stateTag === 'sit' ||
    stateTag === 'loading' ||
    stateTag === 'sleep' ||
    stateTag === 'lieDown' ||
    stateTag === 'purr360' ||
    Math.abs(pose.root.roll || 0) > 0.65;

  const frontSpecs: Array<[WolfFrontLeg, number, number]> = [
    [anat.frontL, PID_LEGFL, PID_ARM_L],
    [anat.frontR, PID_LEGFR, PID_ARM_R],
  ];
  for (const [fl, pidFur, pidArm] of frontSpecs) {
    // Tuck scapula cleanly inside chest for seamless shoulder fusion
    const rootIn = v3Lerp(fl.scapula, anat.chest, 0.35);
    eng.addTube(
      [rootIn, fl.shoulder, fl.elbow, fl.wrist, fl.paw],
      [fl.rScap, fl.rShld, fl.rElb, fl.rWri, fl.rWri * 1.02],
      mats.fur,
      pidFur,
      14,
      2,
      true,
      true
    );
    const pawRaised = fl.foot[1] > floor + 8.5;
    addWolfPaw(
      eng,
      fl.foot,
      fl.dir,
      (anat as unknown as { _F?: SkInternal['F'] })._F!,
      mats,
      pidFur,
      showPadsAll || pawRaised
    );

    // Striped black-and-gold upper-arm cuff + bold forearm bracer (matching Reference Images 1-4!)
    eng.addCoaxialArmorCuff(
      fl.shoulder,
      fl.elbow,
      fl.rShld,
      fl.rElb,
      0.34,
      0.80,
      1.15,
      mats.armor,
      pidArm,
      mats.gold,
      [0.24, 0.78],
      14
    );
    eng.addCoaxialArmorCuff(
      fl.elbow,
      fl.wrist,
      fl.rElb,
      fl.rWri,
      0.16,
      0.86,
      1.18,
      mats.armor,
      pidArm,
      mats.gold,
      [0.18, 0.52, 0.84],
      14
    );
  }

  const hindSpecs: Array<[WolfHindLeg, number, number]> = [
    [anat.hindL, PID_LEGBL, PID_LEG_ARMOR_L],
    [anat.hindR, PID_LEGBR, PID_LEG_ARMOR_R],
  ];
  for (const [hl, pidFur, pidArm] of hindSpecs) {
    const hipIn = v3Lerp(hl.hip, anat.pelvis, 0.32);
    eng.addTube(
      [hipIn, hl.hip, hl.stifle, hl.hock, hl.paw],
      [hl.rHip * 0.96, hl.rHip, hl.rStifle, hl.rHock, hl.rAnkle],
      mats.fur,
      pidFur,
      14,
      2,
      true,
      true
    );
    const pawRaised = hl.foot[1] > floor + 8.5;
    addWolfPaw(
      eng,
      hl.foot,
      hl.dir,
      (anat as unknown as { _F?: SkInternal['F'] })._F!,
      mats,
      pidFur,
      showPadsAll || pawRaised
    );

    // Broad muscular striped thigh armor along femur (`hip -> stifle`)
    eng.addCoaxialArmorCuff(
      hl.hip,
      hl.stifle,
      hl.rHip,
      hl.rStifle,
      0.18,
      0.86,
      1.2,
      mats.armor,
      pidArm,
      mats.gold,
      [0.22, 0.56, 0.86],
      16
    );
    // Iconic 3D beveled diamond knee shield squarely on forward stifle!
    addDiamondKneeShield(
      eng,
      hl,
      anat,
      (anat as unknown as { _F?: SkInternal['F'] })._F!,
      mats,
      pidArm
    );
    // Clean white furry hock gap -> striped charcoal-and-gold ankle greave on vertical metatarsus!
    eng.addCoaxialArmorCuff(
      hl.hock,
      hl.paw,
      hl.rHock,
      hl.rAnkle,
      0.24,
      0.78,
      1.12,
      mats.armor,
      pidArm,
      mats.gold,
      [0.26, 0.78],
      14
    );
  }

  // 3. Sleeveless Scalloped Chest Cuirass + Pelvis Waist V-Armor + 3D Thick Back Sash (`ひらひら`)
  addTorsoArmorAndSash(eng, anat, mats, swayPhase, floor);

  // 4. Plump Teardrop Tied-Plume Tail + Coaxial Gold Tie Ring + 3 Solid 3D Tail Brush Tufts!
  const tn = anat.tailPts.length - 1;
  const bandIdx = Math.max(2, Math.min(tn - 2, Math.round(sdf.tail.bandAt * tn)));
  const mainTailPts = anat.tailPts.slice(0, bandIdx + 1);
  const mainTailR = mainTailPts.map((_, i) => anat.tailR(i / tn));
  eng.addTube(mainTailPts, mainTailR, mats.fur, PID_TAIL, 14, 2, true, true);

  // Coaxial charcoal-and-gold tie ring right at the tail pinch!
  const tBefore = anat.tailPts[Math.max(0, bandIdx - 1)];
  const tPinch = anat.tailPts[bandIdx];
  const tAfter = anat.tailPts[Math.min(tn, bandIdx + 1)];
  const pinchDir = v3Nrm(v3Sub(tAfter, tBefore), [0, 0, -1]);
  const rPinch = anat.tailR(sdf.tail.bandAt);
  eng.addCoaxialArmorCuff(
    v3AddScaled(tPinch, pinchDir, -2.5),
    v3AddScaled(tPinch, pinchDir, 2.5),
    rPinch,
    rPinch,
    0.05,
    0.95,
    1.18,
    mats.armor,
    PID_TAIL_RING,
    mats.gold,
    [0.22, 0.78],
    14
  );

  // 3 solid 3D curved fluffy white brush tufts fanning past the gold tie ring (matching Images 2-5!)
  const endDir = v3Nrm(v3Sub(anat.tailPts[tn], tPinch), pinchDir);
  const tf = orthoFrame(endDir, [0, 1, 0]);
  const brushDefs: Array<{ len: number; w: number; t: number; spX: number; spY: number; cUp: number; cSide: number }> = [
    { len: 18.5, w: 5.0, t: 3.8, spX: 0.04, spY: 0.06, cUp: 0.16, cSide: 0.14 },
    { len: 15.2, w: 4.1, t: 3.1, spX: 0.44, spY: -0.06, cUp: -0.08, cSide: 0.24 },
    { len: 14.5, w: 3.9, t: 3.0, spX: -0.42, spY: -0.10, cUp: -0.12, cSide: -0.22 },
  ];
  for (const bd of brushDefs) {
    const d0 = v3Nrm(v3AddScaled(v3AddScaled(endDir, tf.x, bd.spX), tf.y, bd.spY));
    addSolidFurLock(
      eng,
      v3AddScaled(tPinch, pinchDir, 1.4),
      d0,
      tf.y,
      bd.len,
      bd.w,
      bd.t,
      bd.cUp,
      bd.cSide,
      floor,
      anat.isRoll,
      mats.fur,
      PID_TAIL,
      10
    );
  }

  // 5. Sleek Canine Cranium + Elongated Wolf Muzzle + Hinged 3D Lower Jaw + Fangs/Tongue/Nose/Blush
  const hToW = (p: Vec3) => anat.hp(p[0], p[1], p[2]);
  eng.addEllipsoid(hToW, [0, 0, 0], [14.8, 13.6, 15.6], mats.fur, PID_HEAD, undefined, 22);
  // Elongated upper wolf muzzle + tapered nasal bridge
  eng.addEllipsoid(hToW, [0, -2.8, 13.8], [7.6, 5.2, 11.4], mats.fur, PID_HEAD, undefined, 18);
  eng.addEllipsoid(hToW, [0, -2.0, 20.6], [4.9, 3.8, 6.2], mats.fur, PID_HEAD, undefined, 14);
  // Fluffy white jowl/cheek puffs peeking below cheek guards
  for (const s of [1, -1]) {
    eng.addEllipsoid(hToW, [s * 9.2, -5.8, 7.6], [5.4, 4.4, 6.2], mats.fur, PID_HEAD, undefined, 12);
  }
  // Cute dark 3D canine nose right on the tip of the elongated wolf muzzle!
  eng.addEllipsoid(hToW, [0, -1.0, 26.6], [2.6, 1.9, 1.75], mats.ink, PID_HEAD, undefined, 12);

  // Hinged 3D Lower Jaw (rotates open on `meow` / `AWOO!`!)
  const jAng = anat.jawAngle;
  const jawLocal = (p: Vec3): Vec3 => {
    const hinge: Vec3 = [0, -5.4, 5.4];
    const r = v3Sub(p, hinge);
    const rr = v3RotAxis(r, [1, 0, 0], jAng);
    return anat.hp(hinge[0] + rr[0], hinge[1] + rr[1], hinge[2] + rr[2]);
  };
  eng.addEllipsoid(jawLocal, [0, -7.2, 15.6], [5.8, 3.1, 8.6], mats.fur, PID_HEAD, undefined, 14);

  const mo = clamp(pose.mouth?.open || 0, 0, 1.15);
  const happy = clamp(pose.eyes?.happy || 0, 0, 1);
  if (mo > 0.08) {
    // True 3D recessed dark crimson canine maw + curved pink tongue + 4 sharp 3D white fangs!
    eng.addEllipsoid(jawLocal, [0, -4.4, 15.4], [4.9, 2.8 + mo * 1.4, 7.4], mats.mouth, PID_HEAD, undefined, 12);
    eng.addEllipsoid(jawLocal, [0, -5.1, 17.6], [3.4, 1.35, 5.4], mats.tongue, PID_HEAD, undefined, 10);
    if (mo > 0.20) {
      for (const s of [1, -1]) {
        // Upper wolf fangs hanging down from upper palate
        eng.addTube([hToW([s * 3.8, -5.0, 21.8]), hToW([s * 3.6, -8.2, 22.0])], [1.05, 0.12], mats.fang, PID_HEAD, 6, 1, true, true);
        // Lower wolf fangs rising from hinged mandible
        eng.addTube([jawLocal([s * 3.0, -5.0, 21.2]), jawLocal([s * 2.9, -2.5, 21.6])], [0.82, 0.1], mats.fang, PID_HEAD, 6, 1, true, true);
      }
    }
  } else {
    // Closed muzzle: cute little 3D wolf smile & rosy pink blep tongue when happy/sitting!
    const smilePts: Vec3[] = [
      hToW([-4.4, -4.6, 22.8]),
      hToW([-2.2, -5.4, 24.4]),
      hToW([0.0, -4.4, 25.4]),
      hToW([2.2, -5.4, 24.4]),
      hToW([4.4, -4.6, 22.8]),
    ];
    eng.addTube(smilePts, smilePts.map(() => 0.44), mats.ink, PID_HEAD, 6, 1, true, true);
    eng.addTube([hToW([0, -2.4, 26.2]), hToW([0, -4.4, 25.4])], [0.42, 0.42], mats.ink, PID_HEAD, 6, 1, true, true);
    if (happy > 0.25 || stateTag === 'sit' || stateTag === 'purr360') {
      eng.addEllipsoid(hToW, [0, -6.2, 24.2], [2.2, 1.5, 1.8], mats.tongue, PID_HEAD, undefined, 10);
    }
  }

  // Cute anime pink blush ticks (`///`) right under the V-visor on white wolf cheeks (matching Image 2!)
  for (const s of [1, -1]) {
    for (const off of [-1.2, 0, 1.2]) {
      const p0 = hToW([s * (8.4 + off * 0.7), -2.8, 17.8 - off * 0.4]);
      const p1 = hToW([s * (9.0 + off * 0.7), -1.3, 17.6 - off * 0.4]);
      eng.addTube([p0, p1], [0.36, 0.36], mats.blush, PID_HEAD, 6, 1, true, true);
    }
  }

  // 6. Watertight Solid 3D Black-Gold Gothic V-Hood Helm + Cheek Guards + True 3D Armored Wolf Ears
  addMalikethHelm(eng, anat, mats);
  addMalikethEar(eng, anat, 1, pose.earL || {}, mats);
  addMalikethEar(eng, anat, -1, pose.earR || {}, mats);

  // 7. Massive Heroic 3D Flowing White Lion-Wolf Mane (Wide Crown Halo + Neck Mantle + Back V-Cape!)
  const maneSc = anat.isRoll ? 0.42 : 1.0;
  const swayA = anat.isRoll ? 0 : 0.05;

  const headLocks: Array<{ pos: Vec3; dir: Vec3; len: number; w: number; t: number; cUp: number; cSide: number; mirror: boolean }> = [
    // Dramatic crown spike & wide spiky halo framing the black-gold helm (strictly z <= -2.0 -> ZERO visor clipping!)
    { pos: [0, 13.8, -2.6], dir: [0, 0.80, -0.60], len: 27.5, w: 7.6, t: 5.4, cUp: -0.22, cSide: 0.0, mirror: false },
    { pos: [0, 5.2, -5.6], dir: [0, 0.16, -0.98], len: 25.0, w: 9.2, t: 6.0, cUp: -0.22, cSide: 0.0, mirror: false },
    { pos: [8.4, 11.8, -2.6], dir: [0.64, 0.56, -0.52], len: 28.5, w: 7.4, t: 5.2, cUp: -0.18, cSide: 0.08, mirror: true },
    // Wide outward lion-mane side flares so Front 0° & 3/4 views have Maliketh's iconic fluffy white halo (Ref #3, #4, #5!)
    { pos: [12.4, 5.8, -2.6], dir: [0.88, 0.24, -0.41], len: 25.5, w: 6.8, t: 4.8, cUp: -0.12, cSide: 0.06, mirror: true },
    { pos: [12.8, -1.6, -2.4], dir: [0.90, -0.10, -0.42], len: 23.0, w: 6.4, t: 4.6, cUp: -0.10, cSide: 0.05, mirror: true },
    { pos: [11.6, -7.2, -1.2], dir: [0.82, -0.28, -0.50], len: 16.5, w: 5.2, t: 3.8, cUp: 0.06, cSide: 0.04, mirror: true },
    // Deep rear diagonal sweeps filling side & back-3/4 silhouette lushly
    { pos: [10.4, 4.0, -4.4], dir: [0.52, 0.12, -0.84], len: 26.5, w: 7.2, t: 5.0, cUp: -0.18, cSide: 0.05, mirror: true },
  ];

  for (const lk of headLocks) {
    const passes = lk.mirror ? [1, -1] : [1];
    for (const sgn of passes) {
      const sw = Math.sin(swayPhase + sgn * 0.7) * swayA;
      const orig = anat.hp(lk.pos[0] * sgn, lk.pos[1], lk.pos[2]);
      const dx = lk.dir[0] * sgn + sw * 0.35;
      const dy = lk.dir[1] + sw * 0.2;
      const dz = lk.dir[2];
      const wDir = v3Nrm([
        anat.hx[0] * dx + anat.hy[0] * dy + anat.hz[0] * dz,
        anat.hx[1] * dx + anat.hy[1] * dy + anat.hz[1] * dz,
        anat.hx[2] * dx + anat.hy[2] * dy + anat.hz[2] * dz,
      ]);
      addSolidFurLock(
        eng,
        orig,
        wDir,
        anat.hy,
        lk.len * anat.headScale * maneSc,
        lk.w * anat.headScale * maneSc,
        lk.t * anat.headScale * maneSc,
        lk.cUp,
        lk.cSide * sgn,
        floor,
        anat.isRoll,
        mats.fur,
        PID_MANE_CROWN,
        10
      );
    }
  }

  // Tier 2 & 3: Flowing Neck Mantle & Heroic Pointed Back V-Cape (kept neatly below back-slung blade!)
  const torsoLocks: Array<{ bone: 'neck' | 'back'; pos: Vec3; dir: Vec3; len: number; w: number; t: number; cUp: number; mirror: boolean }> = [
    { bone: 'neck', pos: [0, 6.2, -2.5], dir: [0, 0.06, -0.99], len: 27.5, w: 8.4, t: 5.0, cUp: -0.20, mirror: false },
    { bone: 'neck', pos: [8.4, 4.4, -2.0], dir: [0.54, 0.02, -0.84], len: 24.5, w: 7.2, t: 4.8, cUp: -0.16, mirror: true },
    // Back V-cape sweeping cleanly over the dorsal cuirass into a dramatic pointed white V (Ref #5!)
    { bone: 'back', pos: [0, 5.0, -2.5], dir: [0, -0.08, -0.99], len: 28.0, w: 8.0, t: 4.4, cUp: -0.16, mirror: false },
    { bone: 'back', pos: [7.4, 3.6, -2.2], dir: [0.34, -0.08, -0.94], len: 22.0, w: 6.4, t: 4.0, cUp: -0.14, mirror: true },
  ];

  for (const lk of torsoLocks) {
    const passes = lk.mirror ? [1, -1] : [1];
    const anchor = lk.bone === 'neck' ? anat.neckMid : anat.withers;
    const fr = lk.bone === 'neck' ? anat.torsoFrame : anat.spineFrame;
    for (const sgn of passes) {
      const sw = Math.sin(swayPhase * 1.1 + sgn * 0.6) * swayA;
      const orig = v3AddScaled(
        v3AddScaled(v3AddScaled(anchor, fr.x, lk.pos[0] * sgn), fr.y, lk.pos[1]),
        fr.z,
        lk.pos[2]
      );
      const dx = lk.dir[0] * sgn + sw * 0.3;
      const dy = lk.dir[1] + sw * 0.2;
      const dz = lk.dir[2];
      const wDir = v3Nrm([
        fr.x[0] * dx + fr.y[0] * dy + fr.z[0] * dz,
        fr.x[1] * dx + fr.y[1] * dy + fr.z[1] * dz,
        fr.x[2] * dx + fr.y[2] * dy + fr.z[2] * dz,
      ]);
      addSolidFurLock(
        eng,
        orig,
        wDir,
        fr.y,
        lk.len * maneSc,
        lk.w * maneSc,
        lk.t * maneSc,
        lk.cUp,
        0,
        floor,
        anat.isRoll,
        mats.fur,
        PID_MANE_BACK,
        10
      );
    }
  }

  // 8. True 3D Solid Faceted Black Blade!
  addSolidBlackBlade(eng, anat.weapon, mats);
}

// ==================== Soft 2D Isometric Ground Shadow & 2D Overlay FX ====================

function drawSoftShadowEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  alpha: number
): void {
  if (rx < 0.8 || ry < 0.8 || alpha <= 0.005) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.16, 0, 0, rx);
  g.addColorStop(0, `rgba(60, 48, 54, ${alpha.toFixed(3)})`);
  g.addColorStop(0.65, `rgba(60, 48, 54, ${(alpha * 0.45).toFixed(3)})`);
  g.addColorStop(1, 'rgba(60, 48, 54, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawWolfGroundShadow(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  anat: WolfAnatomy
): void {
  const shA = clamp(pose.shadow?.alpha ?? 1, 0, 1);
  if (shA <= 0.01) return;
  const shS = pose.shadow?.scale == null ? 1 : clamp(pose.shadow.scale, 0.55, 1.35);
  const floor = pose.root.y;

  const projGround = (p: Vec3) => {
    const h = Math.max(0, p[1] - floor);
    const hs = LH * (1 - Math.exp(-h / LH));
    const sx = p[0] + LX * hs;
    const sz = p[2] + LZ * hs;
    return { x: sx, y: sz * SIN_E - floor * COS_E, h };
  };

  // Main torso shadow pool
  const mid = projGround(v3Lerp(anat.pelvis, anat.chest, 0.5));
  const pelG = projGround(anat.pelvis);
  const cheG = projGround(anat.chest);
  const ang = Math.atan2(cheG.y - pelG.y, cheG.x - pelG.x);
  const span = Math.hypot(cheG.x - pelG.x, cheG.y - pelG.y);
  drawSoftShadowEllipse(
    ctx,
    mid.x,
    mid.y + 1.2,
    (23 + span * 0.48) * shS,
    (12.5 + 3.2 * (1 - anat.up)) * shS,
    ang * 0.35,
    0.26 * shA
  );

  // 4 subtle paw contact shadows so paws look solidly grounded
  for (const paw of [anat.frontL.foot, anat.frontR.foot, anat.hindL.foot, anat.hindR.foot]) {
    const g = projGround(paw);
    const hf = Math.max(0.25, 1 - g.h / 42);
    drawSoftShadowEllipse(ctx, g.x, g.y + 1.0, 8.2 * shS * hf, 4.2 * shS * hf, 0, 0.2 * shA * hf);
  }

  // Dropped Black Blade shadow when sleeping/resting
  if (anat.weapon.visible && anat.weapon.dropped) {
    const wMid = projGround(v3AddScaled(anat.weapon.o, anat.weapon.y, 9 * anat.weapon.sc));
    const wTip = projGround(v3AddScaled(anat.weapon.o, anat.weapon.y, 24 * anat.weapon.sc));
    const wAng = Math.atan2(wTip.y - wMid.y, wTip.x - wMid.x);
    drawSoftShadowEllipse(ctx, wMid.x, wMid.y + 1.0, 22 * anat.weapon.sc * shS, 6.2 * shS, wAng, 0.22 * shA);
  }
}

function drawHead2DOverlays(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  anat: WolfAnatomy,
  pal: SdfRigSpec['palette']
): void {
  const headFacing = anat.hz[1] * SIN_E + anat.hz[2] * COS_E;

  // Dizzy golden spirals peeking below visor on spinFall
  const dizzy = clamp(pose.eyes?.dizzy || 0, 0, 1);
  if (dizzy > 0.3 && headFacing > 0.05) {
    const vis = smooth(headFacing, 0.05, 0.3) * dizzy;
    ctx.save();
    ctx.globalAlpha *= vis;
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 1.9;
    ctx.lineCap = 'round';
    for (const s of [1, -1]) {
      const eq = project2D(anat.hp(s * 8.2, -2.0, 19.2));
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const t = i / 26;
        const a = t * TAU * 2 + (pose.eyes.phase || 0) * s;
        const r = 4.0 * (0.12 + 0.88 * t);
        const x = eq.x + Math.cos(a) * r * s;
        const y = eq.y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Golden Forehead Loading Spinner right over the gothic helm crest!
  const sp = pose.spinner;
  const spAlpha = clamp(sp?.alpha || 0, 0, 1) * smooth(headFacing, -0.35, 0.15);
  if (spAlpha > 0.02) {
    const cq = project2D(anat.hp(0, 11.2, 18.2));
    const lead = (((sp.phase || 0) % 1) + 1) % 1;
    ctx.save();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU - PI / 2;
      const age = (((lead - k / 8) % 1) + 1) % 1;
      ctx.globalAlpha = spAlpha * mix(1, 0.25, age);
      ctx.strokeStyle = age < 0.3 ? '#FFF4C2' : pal.gold;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cq.x + Math.cos(a) * 3.6, cq.y + Math.sin(a) * 3.6);
      ctx.lineTo(cq.x + Math.cos(a) * 7.4, cq.y + Math.sin(a) * 7.4);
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
  line([anat.pelvis, anat.lumbar, anat.chest, anat.neckMid, anat.occiput, anat.head, anat.hp(0, -1, 26.5)], '#EAB73C');
  if (anat.weapon.visible) {
    line(
      [
        v3AddScaled(anat.weapon.o, anat.weapon.y, -13 * anat.weapon.sc),
        anat.weapon.o,
        v3AddScaled(anat.weapon.o, anat.weapon.y, 35 * anat.weapon.sc),
      ],
      '#d92638'
    );
  }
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
  // Graceful fallback for headless non-WebGL2 environments (e.g. Vitest/jsdom)
  if (!sharedWebGLPetEngine.ensureReady()) {
    if (hooks.fallback) {
      return hooks.fallback(ctx, model, sdf, pose, stateTag, opts, solveSkeleton, hooks);
    }
    return solveSkeleton(pose);
  }

  const userScale = opts.scale ?? 1;
  const scale = userScale * (sdf.scale ?? model.skeleton.scale ?? 1);
  const sk = solveSkeleton(pose);
  const K = (sk as unknown as { _: SkInternal })._;
  const swayPhase =
    (pose.tail?.phase || 0) * 1.4 + ((opts.phase ?? pose.fx?.phase) || 0) * TAU + (pose.root.yaw || 0) * 0.5;

  const anat = solveWolfAnatomy(sk, pose, sdf, stateTag, swayPhase);
  (anat as unknown as { _F: SkInternal['F'] })._F = K.F;

  const pal = sdf.palette;
  const ox = opts.x || 0;
  const oy = opts.y || 0;

  // Build full true 3D closed geometry in WebGL2 engine
  sharedWebGLPetEngine.beginFrame();
  buildMaliketh3DMesh(sharedWebGLPetEngine, anat, pose, sdf, stateTag, swayPhase);

  // Compute generous orthographic frustum covering elongated wolf body, flowing mane, tail & dropped sword
  const camW = anat.weapon.dropped || anat.isAttack ? 270 : 230;
  const camH = 225;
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

  // 2. Rasterize & composite hardware Z-buffered 3D Maliketh with comic ink outlines + paper-sticker border!
  sharedWebGLPetEngine.flushTo2D(ctx, ox, oy, scale, camW, camH, upOff, {
    isLive: scale >= 0.45,
    outline: opts.outline !== false,
    rim: opts.rim !== false,
    inkWidth: model.skeleton.outlineWidth ?? 1.95,
    stickerWidth: model.skeleton.stickerWidth ?? 2.85,
    inkColor: pal.outline,
    stickerColor: pal.sticker,
  });

  // 3. 2D Front Overlays (dizzy spirals, forehead spinner, Destined Death slash, AWOO! speech bubble, Show bones)
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  drawHead2DOverlays(ctx, pose, anat, pal);

  if (opts.fx !== false) {
    const fx = pose.fx || ({} as CatPoseData['fx']);
    const impL = fx.impactL || 0;
    const impR = fx.impactR || 0;
    const slashPower = Math.max(impL, impR, anat.isAttack ? 0.55 : 0);

    if (
      model.fxTheme?.style === 'destined-death' &&
      slashPower > 0.05 &&
      anat.weapon.strikePoint &&
      hooks.drawSlash
    ) {
      hooks.drawSlash(
        ctx,
        toObj(anat.weapon.strikePoint),
        pose.root.yaw || 0,
        slashPower,
        stateTag === 'pawBoth' || (impL > 0.05 && impR > 0.05),
        model.fxTheme.primary ?? '#D92638',
        model.fxTheme.secondary ?? '#1A1216',
        model.fxTheme.accent ?? '#E8BE40'
      );
    }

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
