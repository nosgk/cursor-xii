/**
 * CatRig-Native Anatomical Canine Unified-Silhouette SDF Pet Renderer (`SdfRigRenderer` v4).
 *
 * Combines 100% compatibility with Cursor XII's built-in 3D `CatPose` / `CatClips` (all 16 animations)
 * with **true biological canine/wolf quadruped anatomy** (verified in Blender 5.2.5 LTS with
 * `blender-asset-qa`) and stylized chibi likeness of Maliketh, the Black Blade:
 *
 *   1. **Biological Canine / Lupine Anatomy Solver (`solveCanineAnatomy`)**:
 *      - Deep vertical ribcage (thorax + sternum keel + withers) tapering cleanly into a
 *        **tucked slender lumbar waist** and muscular sloping croup (pelvis) — never a uniform tube!
 *      - Muscular diagonal wolf neck flowing organically from chest/withers into the skull occiput
 *      - **4-segment canine forelimbs**: sloping scapula -> forward point of shoulder -> backward-angled
 *        humerus to true elbow under ribcage -> vertical forearm -> flexible wrist -> connected wolf paw
 *      - **4-segment digitigrade wolf Z-hindlimbs**: hip -> broad muscular thigh (femur) angling forward
 *        to stifle/knee -> tapered gaskin (tibia) angling **BACKWARD** to a protruding canine hock
 *        (tarsus) -> vertical metatarsus -> planted wolf paw (and real dog haunch-sitting fold when `sit`!)
 *      - Sleek canine cranium + **elongated protruding wolf muzzle** + **anatomically hinged 3D lower jaw**
 *        that physically drops open on `meow` (`AWOO!`)
 *   2. **100% Seamlessly Connected Organic Fur Union (Pass B Ink-Under + Pass C Fur-Over)**:
 *      - Core SDF body (spine, neck, skull, snout, hinged jaw, 4 anatomical limbs, teardrop tail),
 *        massive sweeping white lion-wolf mane, 3-toe wolf paws, and soft 3-tuft tail brush share ONE
 *        unified dark outer contour underneath ONE continuous creamy-white fur fill — zero cut lines!
 *   3. **Iconic Maliketh Details**:
 *      - Tall sharp-peaked wolf-knight V-hood helmet extending over the elongated snout bridge
 *        with ONLY two clean gold lines (V-visor rim + center crest) + cheek guards + alert armored wolf ears
 *      - Scalloped matte-charcoal chest cuirass exposing the tucked white belly, clean pelvis V-guard,
 *        continuous U-arched back sash with floating ink droplets (anchored cleanly to both chest flanks)
 *      - Matching plush white wolf paws with rosy-pink palm pads, toe-beans, and dark claws
 *      - Muscular thigh armor + gold-framed diamond knee plate squarely over the forward stifle +
 *        clean white furry hock + sleek charcoal-gold ankle greave on the vertical metatarsus
 *      - Plump teardrop tied-plume tail + chunky Black Blade with golden crossguard & crimson center jewel
 */

import type { CatPoseData, CatSkeleton } from './catcursor/catcursor.d.ts';
import type { Rig3DModelSpec, Rig3DStateTag, SdfRigSpec } from './rig3dSchema';

const VIEW_ELEV = 22;
const VIEW_HEAD = 0.8;
const E = (VIEW_ELEV * Math.PI) / 180;
const SE = Math.sin(E);
const CE = Math.cos(E);
const TAU = Math.PI * 2;
const PI = Math.PI;
const LX = 0.34;
const LZ = 0.13;
const LH = 34;

const LIGHT_CAM = (() => {
  const wx = -0.44;
  const wy = 0.76;
  const wz = 0.48;
  const lu = wx;
  const lv = wz * SE - wy * CE;
  const lw = wz * CE + wy * SE;
  const l = Math.hypot(lu, lv, lw);
  return { u: lu / l, v: lv / l, w: lw / l };
})();

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number, a: number, b: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

interface V3 {
  x: number;
  y: number;
  z: number;
}

const V = (x: number, y: number, z: number): V3 => ({ x, y, z });
const add = (a: V3, b: V3, k = 1): V3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: V3): number => Math.hypot(a.x, a.y, a.z);
const nrm = (a: V3, fb: V3 = V(0, 0, 1)): V3 => {
  const l = len(a);
  return l > 1e-6 ? { x: a.x / l, y: a.y / l, z: a.z / l } : fb;
};
const lerpV = (a: V3, b: V3, t: number): V3 => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
});
const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const bez = (a: V3, b: V3, c: V3, t: number): V3 => {
  const u = 1 - t;
  const p = u * u;
  const q = 2 * u * t;
  const r = t * t;
  return {
    x: a.x * p + b.x * q + c.x * r,
    y: a.y * p + b.y * q + c.y * r,
    z: a.z * p + b.z * q + c.z * r,
  };
};
const project = (p: V3) => ({
  x: p.x,
  y: p.z * SE - p.y * CE,
  depth: p.z * CE + p.y * SE,
});

function orthoFrame(zDir: V3, upHint: V3 = V(0, 1, 0)): { x: V3; y: V3; z: V3 } {
  const z = nrm(zDir, V(0, 0, 1));
  let y = add(upHint, z, -dot(upHint, z));
  if (len(y) < 1e-4) {
    const alt = Math.abs(z.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
    y = add(alt, z, -dot(alt, z));
  }
  y = nrm(y, V(0, 1, 0));
  const x = nrm(cross(y, z), V(1, 0, 0));
  return { x, y, z };
}

/** Analytical 2-bone 3D IK with graceful over-extension & zero flipping. */
function solve2BoneIK(origin: V3, target: V3, l1: number, l2: number, pole: V3): V3 {
  const d = sub(target, origin);
  const L = len(d);
  const n = nrm(d, V(0, -1, 0));
  let s1 = l1;
  let s2 = l2;
  const maxReach = (s1 + s2) * 0.985;
  if (L > maxReach) {
    const sc = L / maxReach;
    s1 *= sc;
    s2 *= sc;
  }
  const Lc = Math.max(L, Math.abs(s1 - s2) + 0.35);
  let p = add(pole, n, -dot(pole, n));
  if (len(p) < 0.05) p = add(V(0, 1, 0), n, -n.y);
  p = nrm(p, V(0, 1, 0));
  const a = clamp((s1 * s1 - s2 * s2 + Lc * Lc) / (2 * Lc), -s1, s1);
  const h = Math.sqrt(Math.max(0, s1 * s1 - a * a));
  return add(add(origin, n, a), p, h);
}

// ==================== Part Constants & Pre-Allocated Analytical Buffers ====================

const PART_COUNT = 7;
const P_BODY = 0;
const P_LEGFL = 1;
const P_LEGFR = 2;
const P_LEGBL = 3;
const P_LEGBR = 4;
const P_TAIL = 5;
const P_SKULL = 6;

const CORE_FUR_MASK =
  (1 << P_BODY) |
  (1 << P_LEGFL) |
  (1 << P_LEGFR) |
  (1 << P_LEGBL) |
  (1 << P_LEGBR) |
  (1 << P_TAIL) |
  (1 << P_SKULL);

const MAX = 220;
const cu = new Float64Array(MAX);
const cv = new Float64Array(MAX);
const cw = new Float64Array(MAX);
const wy = new Float64Array(MAX);
const R2 = new Float64Array(MAX);
const rad = new Float64Array(MAX);
const quu = new Float64Array(MAX);
const quv = new Float64Array(MAX);
const qvv = new Float64Array(MAX);
const ia = new Float64Array(MAX);
const ib = new Float64Array(MAX);
const ic = new Float64Array(MAX);
const gu = new Float64Array(MAX);
const gv = new Float64Array(MAX);
const sg = new Float64Array(MAX);
const fx = new Float64Array(MAX);
const fz = new Float64Array(MAX);
const fxx = new Float64Array(MAX);
const fxz = new Float64Array(MAX);
const fzz = new Float64Array(MAX);
const fmn = new Float64Array(MAX);
const part = new Uint8Array(MAX);
const isBridge = new Uint8Array(MAX);

const NDIR = 48;
const CS = new Float64Array(NDIR);
const SN = new Float64Array(NDIR);
for (let i = 0; i < NDIR; i++) {
  CS[i] = Math.cos((i / NDIR) * TAU);
  SN[i] = Math.sin((i / NDIR) * TAU);
}
const HU = new Float64Array(MAX * NDIR);
const HV = new Float64Array(MAX * NDIR);
const HH = new Float64Array(MAX * NDIR);
const HX_ = new Float64Array(MAX * NDIR);

interface ChainRec {
  part: number;
  a: number;
  b: number;
  rim: number;
  meltK?: number;
}

let N = 0;
let chains: ChainRec[] = [];

const PAD = 8;
const FAR = 34;
let gw = 0;
let gh = 0;
let gx = 0;
let gy = 0;
let gs = 1;
let cap = 0;
let field: Float32Array[] = [];
let furSum = new Float32Array(0);
let litBuf = new Float32Array(0);
let furZBuf = new Float32Array(0);
let tmpBuf = new Float32Array(0);
let linkBuf = new Int32Array(0);

function addSlice(
  pt: number,
  c: V3,
  xx: number,
  xy: number,
  xz: number,
  yy: number,
  yz: number,
  zz: number,
  floor?: number,
  bridge = false
): number {
  if (N >= MAX) return MAX - 1;
  const i = N++;
  isBridge[i] = bridge ? 1 : 0;
  if (floor !== undefined) {
    const ry = Math.sqrt(Math.max(1e-6, yy));
    const h = c.y - floor;
    if (h < ry) {
      const f = Math.max(0.32, h / ry);
      const s = Math.pow(f, -0.2);
      xy *= f * s;
      yz *= f * s;
      yy *= f * f;
      xx *= s * s;
      xz *= s * s;
      zz *= s * s;
    }
  }
  part[i] = pt;
  wy[i] = c.y;
  cu[i] = c.x;
  cv[i] = c.z * SE - c.y * CE;
  cw[i] = c.z * CE + c.y * SE;

  const a = xx;
  const b = xz * SE - xy * CE;
  const d = zz * SE * SE - 2 * yz * SE * CE + yy * CE * CE;
  const e = xz * CE + xy * SE;
  const f = zz * SE * CE + yz * (SE * SE - CE * CE) - yy * SE * CE;
  const w = zz * CE * CE + 2 * yz * SE * CE + yy * SE * SE;

  quu[i] = a;
  quv[i] = b;
  qvv[i] = d;
  const det = Math.max(a * d - b * b, 1e-6);
  ia[i] = d / det;
  ib[i] = -b / det;
  ic[i] = a / det;
  gu[i] = ia[i] * e + ib[i] * f;
  gv[i] = ib[i] * e + ic[i] * f;
  sg[i] = Math.max(0, w - (gu[i] * e + gv[i] * f));
  R2[i] = a + d + 1e-3;
  rad[i] = Math.sqrt((a + d) * 0.5);

  const hq = Math.exp(-Math.max(0, c.y) / LH);
  const kx = LX * hq;
  const kz = LZ * hq;
  const hs = LH * (1 - hq);
  fx[i] = c.x + LX * hs;
  fz[i] = c.z + LZ * hs;
  fxx[i] = xx + 2 * kx * xy + kx * kx * yy;
  fxz[i] = xz + kx * yz + kz * xy + kx * kz * yy;
  fzz[i] = zz + 2 * kz * yz + kz * kz * yy;
  const p = (fxx[i] + fzz[i]) * 0.5;
  const q = Math.hypot((fxx[i] - fzz[i]) * 0.5, fxz[i]);
  fmn[i] = Math.sqrt(Math.max(0, p - q));
  return i;
}

function addEllipsoid(
  pt: number,
  c: V3,
  ax: V3,
  ay: V3,
  az: V3,
  rx: number,
  ry: number,
  rz: number,
  floor?: number,
  bridge = false
): number {
  const x = rx * rx;
  const y = ry * ry;
  const z = rz * rz;
  return addSlice(
    pt,
    c,
    ax.x * ax.x * x + ay.x * ay.x * y + az.x * az.x * z,
    ax.x * ax.y * x + ay.x * ay.y * y + az.x * az.y * z,
    ax.x * ax.z * x + ay.x * ay.z * y + az.x * az.z * z,
    ax.y * ax.y * x + ay.y * ay.y * y + az.y * az.y * z,
    ax.y * ax.z * x + ay.y * ay.z * y + az.y * az.z * z,
    ax.z * ax.z * x + ay.z * ay.z * y + az.z * az.z * z,
    floor,
    bridge
  );
}

function depthAt(u: number, v: number, skipMask: number, ignoreBridges = false): number {
  let best = -1e9;
  for (let i = 0; i < N; i++) {
    if ((skipMask >>> part[i]) & 1) continue;
    if (ignoreBridges && isBridge[i]) continue;
    const x = u - cu[i];
    const y = v - cv[i];
    if (x * x + y * y > R2[i]) continue;
    const m = 1 - (x * x * ia[i] + 2 * x * y * ib[i] + y * y * ic[i]);
    if (m <= 0) continue;
    const w = cw[i] + gu[i] * x + gv[i] * y + Math.sqrt(m * sg[i]);
    if (w > best) best = w;
  }
  return best;
}

// ==================== Anatomical Canine Joint & Geometry Structures ====================

interface SkInternal {
  F: {
    dir: (v: V3) => V3;
    vec: (v: V3) => V3;
    pt: (v: V3) => V3;
  };
  mid: V3;
  neckCtl: V3;
  back: V3;
  up: number;
  sl: number;
  hp: (x: number, y: number, z: number) => V3;
}

interface CanineFrontLeg {
  side: number;
  scapula: V3;
  shoulder: V3;
  elbow: V3;
  wrist: V3;
  paw: V3;
  foot: V3;
  toe: V3;
  dir: V3;
  rScap: number;
  rShld: number;
  rElb: number;
  rWri: number;
}

interface CanineHindLeg {
  side: number;
  hip: V3;
  stifle: V3; // forward canine knee!
  hock: V3; // backward-protruding canine ankle/heel (tarsus)!
  paw: V3;
  foot: V3;
  toe: V3;
  dir: V3;
  rHip: number;
  rStifle: number;
  rHock: number;
  rAnkle: number;
}

interface CanineAnatomy {
  pelvis: V3;
  lumbar: V3; // tucked slender waist!
  chest: V3; // deep broad ribcage
  withers: V3;
  neckMid: V3;
  occiput: V3;
  head: V3;
  hp: (x: number, y: number, z: number) => V3;
  jawAngle: number; // radians, downward opening of mandible
  torsoFrame: { x: V3; y: V3; z: V3 };
  spineFrame: { x: V3; y: V3; z: V3 };
  headUnit: { x: V3; y: V3; z: V3 };
  standBlend: number;
  frontL: CanineFrontLeg;
  frontR: CanineFrontLeg;
  hindL: CanineHindLeg;
  hindR: CanineHindLeg;
  spineSample: (t: number) => { c: V3; ax: V3; up: V3; side: V3; rx: number; ry: number };
}

interface CloudLobeGeom {
  pts: Array<{ x: number; y: number }>;
  shadePts: Array<{ x: number; y: number }>;
  depth: number;
  behindBody: boolean;
}

interface EarGeom {
  outer: Array<{ x: number; y: number }>;
  inner: Array<{ x: number; y: number }>;
  depth: number;
  behindHead: boolean;
  facingFront: boolean;
}

interface SashSegGeom {
  poly: Array<{ x: number; y: number }>;
  edgeA: [{ x: number; y: number }, { x: number; y: number }];
  edgeB: [{ x: number; y: number }, { x: number; y: number }];
  depth: number;
  behindBody: boolean;
  droplet?: { x: number; y: number; rx: number; ry: number; rot: number };
}

interface SculptedPawGeom {
  legIndex: number;
  partId: number;
  center: V3;
  depth: number;
  showFullPad: boolean;
  occluded: boolean;
  toes: Array<{ x: number; y: number; rx: number; ry: number; rot: number }>;
  palm: { x: number; y: number; rx: number; ry: number; rot: number };
  claws: Array<[{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }]>;
  padPalm: { x: number; y: number; rx: number; ry: number; rot: number };
  padBeans: Array<{ x: number; y: number; r: number }>;
}

interface WeaponRenderFrame {
  visible: boolean;
  dropped: boolean;
  attack: boolean;
  behindBody: boolean;
  depth: number;
  o: V3;
  x: V3;
  y: V3;
  z: V3;
  sc: number;
  strikePoint: V3 | null;
}

interface BuiltScene {
  K: SkInternal;
  anat: CanineAnatomy;
  up: number;
  chestAt: number;
  viewingBack: boolean;
  tailPts: V3[];
  tailR: (u: number) => number;
  maneLobes: CloudLobeGeom[];
  tailLobes: CloudLobeGeom[];
  ears: EarGeom[];
  sashSegs: SashSegGeom[];
  paws: SculptedPawGeom[];
  weapon: WeaponRenderFrame;
}

/**
 * Compute full biological canine quadruped anatomy on top of `CatRig.solve(pose)`:
 * - Deep ribcage + tucked slender lumbar waist + sloping croup + diagonal neck
 * - 4-segment canine forelimbs (scapula -> shoulder -> backward elbow -> forearm -> wrist -> paw)
 * - 4-segment digitigrade wolf Z-hindlimbs (hip -> forward muscular thigh -> stifle -> backward hock -> metatarsus -> paw)
 * - Hinged 3D canine lower jaw driven directly by `pose.mouth.open`
 */
function solveCanineAnatomy(
  sk: CatSkeleton,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  stateTag: Rig3DStateTag
): CanineAnatomy {
  const K = (sk as unknown as { _: SkInternal })._;
  const F = K.F;
  const up = K.up;
  const floor = pose.root.y;
  const isRoll = stateTag === 'roll';
  const rollFlat = smooth(Math.abs(pose.root.roll || 0), 0.35, 1.05);
  const activeCanine = isRoll ? 0 : 1 - rollFlat;

  const rawSpineDir = nrm(sub(sk.chest, sk.pelvis), V(0, 0, 1));
  const rootFwd = F.dir(V(0, 0, 1));
  const rootUp = F.dir(V(0, 1, 0));
  const torsoHoriz = nrm(V(rawSpineDir.x * 0.5 + rootFwd.x * 0.5, 0, rawSpineDir.z * 0.5 + rootFwd.z * 0.5), rootFwd);
  const torsoFrame = orthoFrame(torsoHoriz, rootUp);

  // Per-joint clearance so standing lifts cleanly into athletic wolf proportions, play-bow keeps pelvis high & chest low,
  // and sitting/sleeping stay solidly grounded on y = floor!
  const pelClear = smooth(sk.pelvis.y - floor, 18, 26) * (1 - up) * activeCanine;
  const cheClear = smooth(sk.chest.y - floor, 18, 26) * (1 - up) * activeCanine;
  const standBlend = Math.min(pelClear, cheClear);

  const pelvis = add(
    add(sk.pelvis, V(0, 1, 0), 4.6 * pelClear),
    torsoFrame.z,
    -2.2 * pelClear
  );
  const chest = add(
    add(sk.chest, V(0, 1, 0), 5.0 * cheClear + 1.8 * up * activeCanine),
    torsoFrame.z,
    1.4 * cheClear
  );
  const head = add(
    add(sk.head, V(0, 1, 0), 5.2 * cheClear + 2.2 * up * activeCanine),
    torsoFrame.z,
    3.6 * cheClear + 1.4 * up * activeCanine
  );

  const spineDir = nrm(sub(chest, pelvis), torsoFrame.z);
  const spineFrame = orthoFrame(spineDir, K.back);

  // Tucked lumbar waist arches slightly upward between deep ribcage and muscular croup!
  const waistLift = (2.8 * (1 - up * 0.72) + 1.0) * activeCanine;
  const lumbar = add(lerpV(pelvis, chest, 0.45), spineFrame.y, waistLift);
  const withers = add(add(chest, spineFrame.y, 6.2 * (1 - up * 0.55)), spineFrame.z, -2.5 * (1 - up));

  const A = sk.headAxes;
  const headUnit = { x: nrm(A.x), y: nrm(A.y), z: nrm(A.z) };
  const hp = (x: number, y: number, z: number): V3 => ({
    x: head.x + A.x.x * x + A.y.x * y + A.z.x * z,
    y: head.y + A.x.y * x + A.y.y * y + A.z.y * z,
    z: head.z + A.x.z * x + A.y.z * y + A.z.z * z,
  });

  // Muscular diagonal wolf neck flowing cleanly from chest/withers into the base of the skull (occiput)!
  const occiput = hp(0, -3.6, -5.2);
  const neckMid = add(
    lerpV(lerpV(chest, withers, 0.42), occiput, 0.52),
    torsoFrame.z,
    2.2 * (1 - up * 0.5) * activeCanine
  );

  // Continuous anatomical torso cross-section function: croup -> tucked lumbar waist -> deep vertical ribcage -> neck
  const fat = clamp(Math.pow(30 / Math.max(len(sub(chest, pelvis)), 10), 0.22), 0.94, 1.1);
  const rp = mix(sdf.torso.rp[0], sdf.torso.rp[1], up) * fat;
  const rm = mix(sdf.torso.rm[0], sdf.torso.rm[1], up) * fat;
  const rc = mix(sdf.torso.rc[0], sdf.torso.rc[1], up) * fat;
  const rn = mix(sdf.torso.rn[0], sdf.torso.rn[1], up);

  const spineSample = (t: number) => {
    if (t <= 1.0) {
      const tc = clamp(t, 0, 1);
      // Spine centerline with tucked lumbar & deep sternum keel drop at ribcage (t ~ 0.85)
      let c = bez(pelvis, lumbar, chest, tc);
      const ax = nrm(sub(bez(pelvis, lumbar, chest, Math.min(1, tc + 0.04)), bez(pelvis, lumbar, chest, Math.max(0, tc - 0.04))), spineDir);
      const upDir = nrm(add(spineFrame.y, ax, -dot(spineFrame.y, ax)), spineFrame.y);
      const sideDir = nrm(cross(upDir, ax), spineFrame.x);

      // Ribcage keel drops slightly ventral while waist tucks cleanly dorsal!
      const ribBell = Math.exp(-Math.pow((tc - 0.84) / 0.24, 2));
      const waistBell = Math.exp(-Math.pow((tc - 0.36) / 0.22, 2));
      const ventralShift = (-1.6 * ribBell + 1.9 * waistBell) * (1 - up * 0.65) * activeCanine;
      c = add(c, upDir, ventralShift);

      // Transverse width (rx) vs vertical depth (ry): deep chest, narrow tucked waist!
      const baseR = (1 - tc) * (1 - tc) * rp + 2 * tc * (1 - tc) * rm + tc * tc * rc;
      const rx = baseR * (1 - 0.14 * waistBell * activeCanine + 0.04 * ribBell);
      const ry = baseR * (1 - 0.19 * waistBell * (1 - up * 0.55) * activeCanine + 0.14 * ribBell * (1 - up * 0.45));
      return { c, ax, up: upDir, side: sideDir, rx, ry };
    }
    // Muscular neck loft (t in 1..1.6) from chest -> neckMid -> occiput
    const tn = clamp((t - 1.0) / 0.6, 0, 1);
    const c = bez(chest, neckMid, occiput, tn);
    const ax = nrm(
      sub(bez(chest, neckMid, occiput, Math.min(1, tn + 0.05)), bez(chest, neckMid, occiput, Math.max(0, tn - 0.05))),
      nrm(sub(occiput, chest))
    );
    const upDir = nrm(add(spineFrame.y, ax, -dot(spineFrame.y, ax)), torsoFrame.y);
    const sideDir = nrm(cross(upDir, ax), torsoFrame.x);
    const r = mix(rc * 0.92, rn, Math.pow(tn, 0.75));
    return { c, ax, up: upDir, side: sideDir, rx: r * 0.96, ry: r * 1.02 };
  };

  // ---- 4-Segment Canine Forelimbs (Scapula -> Shoulder -> Backward Elbow -> Forearm -> Wrist -> Paw) ----
  const buildFrontLeg = (L: CatSkeleton['legFL'], side: number): CanineFrontLeg => {
    const scapula = add(
      add(add(chest, torsoFrame.x, side * 6.8), spineFrame.y, 5.2 * (1 - up * 0.45)),
      spineFrame.z,
      -2.8 * (1 - up)
    );
    // Point of shoulder sits slightly forward at chest front; smoothly blends to CatRig hip when curled/rolled
    const canShoulder = add(
      add(add(chest, torsoFrame.x, side * 8.4), spineFrame.y, -3.2 * (1 - up * 0.5)),
      torsoFrame.z,
      3.8 * (1 - up * 0.35) + 3.5 * up
    );
    const shoulder = lerpV(L.hip, canShoulder, activeCanine);
    const paw = L.paw;
    const foot = L.foot;
    const toe = L.toe;

    // Wrist sits cleanly above paw (or along limb when raised in air)
    const pawLift = smooth(paw.y - floor, 3, 14);
    const wristOffset = lerpV(V(0, 3.6, 0), nrm(sub(shoulder, paw), V(0, 1, 0)), pawLift * 0.85);
    const wrist = add(paw, wristOffset, pawLift > 0.2 ? 3.2 : 1.0);

    // Solve true canine elbow pointing BACKWARD & DOWN under the ribcage!
    const lHum = mix(12.8, 11.5, up);
    const lFore = mix(14.5, 13.0, up);
    const elbowPole = nrm(
      add(
        add(add(V(0, 0, 0), torsoFrame.z, -1.0), torsoFrame.y, -0.32 * (1 - up)),
        torsoFrame.x,
        side * 0.16
      ),
      V(0, 0, -1)
    );
    const canElbow = solve2BoneIK(shoulder, wrist, lHum, lFore, elbowPole);
    const elbow = lerpV(L.knee, canElbow, activeCanine);

    return {
      side,
      scapula,
      shoulder,
      elbow,
      wrist,
      paw,
      foot,
      toe,
      dir: L.dir,
      rScap: sdf.legs.front[0] * 0.92,
      rShld: sdf.legs.front[0] * 0.96,
      rElb: sdf.legs.front[1] * 0.88,
      rWri: sdf.legs.front[2] * 0.84,
    };
  };

  // ---- 4-Segment Digitigrade Wolf Z-Hindlimbs (Hip -> Forward Stifle -> Backward Hock -> Metatarsus -> Paw) ----
  const buildHindLeg = (L: CatSkeleton['legBL'], side: number): CanineHindLeg => {
    const canHip = add(
      add(add(pelvis, torsoFrame.x, side * (8.8 + 1.6 * up)), spineFrame.y, -0.6),
      torsoFrame.z,
      1.2 * (1 - up) + 2.0 * up
    );
    const hip = lerpV(L.hip, canHip, activeCanine);
    const paw = L.paw;
    const foot = L.foot;
    const toe = L.toe;

    const legVec = sub(paw, hip);
    const legDist = Math.max(6, len(legVec));
    const legDown = nrm(legVec, V(0, -1, 0));
    // Forward axis orthogonal to the hip->paw chord so Z-bend never collapses on steep strides!
    let legFwd = add(torsoFrame.z, legDown, -dot(torsoFrame.z, legDown));
    if (len(legFwd) < 0.15) legFwd = add(spineFrame.z, legDown, -dot(spineFrame.z, legDown));
    legFwd = nrm(legFwd, torsoFrame.z);

    // Standing/walking/running/stretching digitigrade Z-bend (opens naturally when extended during gallop!)
    const stretchRelax = 1 - smooth(legDist, 28, 46) * 0.52;
    const stifleStand = add(
      add(add(hip, legDown, legDist * 0.40), legFwd, 8.6 * stretchRelax),
      torsoFrame.x,
      side * 1.4
    );
    const hockStand = add(
      add(add(hip, legDown, legDist * 0.72), legFwd, -7.8 * stretchRelax),
      torsoFrame.x,
      side * 0.5
    );
    if (hockStand.y < floor + 5.2 && activeCanine > 0.5) {
      hockStand.y = mix(hockStand.y, floor + 5.2, 0.75);
    }

    // Authentic sitting dog haunch fold: thigh forward-out, hock low near floor behind hip, metatarsus flat forward!
    const stifleSit = add(
      add(add(hip, torsoFrame.z, 8.8), V(0, 1, 0), 2.4),
      torsoFrame.x,
      side * 4.4
    );
    const hockSit = add(
      add(V(hip.x, floor + 4.4, hip.z), torsoFrame.z, -2.2),
      torsoFrame.x,
      side * 2.6
    );

    const canStifle = lerpV(stifleStand, stifleSit, up);
    const canHock = lerpV(hockStand, hockSit, up);

    // Blend smoothly with CatRig fallback only when rolled/flipped on back
    const fbHock = lerpV(L.knee, paw, 0.52);
    const stifle = lerpV(L.knee, canStifle, activeCanine);
    const hock = lerpV(fbHock, canHock, activeCanine);

    return {
      side,
      hip,
      stifle,
      hock,
      paw,
      foot,
      toe,
      dir: L.dir,
      rHip: mix(sdf.legs.back[0], sdf.legs.backSit[0], up),
      rStifle: mix(sdf.legs.back[1], sdf.legs.backSit[1], up),
      rHock: sdf.legs.back[2] * 0.88,
      rAnkle: sdf.legs.back[2] * 0.82,
    };
  };

  const frontL = buildFrontLeg(sk.legFL, 1);
  const frontR = buildFrontLeg(sk.legFR, -1);
  const hindL = buildHindLeg(sk.legBL, 1);
  const hindR = buildHindLeg(sk.legBR, -1);
  const jawAngle = clamp(pose.mouth?.open || 0, 0, 1.15) * 0.52;

  return {
    pelvis,
    lumbar,
    chest,
    withers,
    neckMid,
    occiput,
    head,
    hp,
    jawAngle,
    torsoFrame,
    spineFrame,
    headUnit,
    standBlend,
    frontL,
    frontR,
    hindL,
    hindR,
    spineSample,
  };
}

function buildProjectedLobe(
  spine: V3[],
  widths: number[],
  depthRef: number,
  behindBody: boolean
): CloudLobeGeom {
  const n = spine.length;
  const proj = spine.map(project);
  const left: Array<{ x: number; y: number }> = [];
  const right: Array<{ x: number; y: number }> = [];
  const midLine: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < n; i++) {
    const prev = proj[Math.max(0, i - 1)];
    const next = proj[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    const w = widths[i];
    if (i === n - 1) {
      left.push({ x: proj[i].x, y: proj[i].y });
      midLine.push({ x: proj[i].x, y: proj[i].y });
    } else {
      left.push({ x: proj[i].x + nx * w, y: proj[i].y + ny * w });
      right.push({ x: proj[i].x - nx * w, y: proj[i].y - ny * w });
      midLine.push({ x: proj[i].x + nx * (w * 0.14), y: proj[i].y + ny * (w * 0.14) });
    }
  }

  const p0 = proj[0];
  const pTip = proj[n - 1];
  const vx = pTip.x - p0.x;
  const vy = pTip.y - p0.y;
  const vl = Math.hypot(vx, vy) || 1;
  const lnx = -vy / vl;
  const lny = vx / vl;
  const leftIsShadow = lnx * 0.6 + lny * 0.8 > 0;
  const shadowEdge = leftIsShadow ? left.slice(0, -1) : right;
  const shadePts = [...midLine, ...shadowEdge.slice().reverse()];

  // Round the root cap behind proj[0] so back-view (180°) overlapping mane lobes never expose a flat base crease
  const baseCap = { x: p0.x - (vx / vl) * (widths[0] * 0.52), y: p0.y - (vy / vl) * (widths[0] * 0.52) };
  const pts = [...left, ...right.reverse(), baseCap];
  const midIdx = Math.min(n - 1, Math.floor(n * 0.45));
  const avgDepth = proj[0].depth * 0.45 + proj[midIdx].depth * 0.55;
  void depthRef;
  return { pts, shadePts, depth: avgDepth, behindBody };
}

function buildScene(
  sk: CatSkeleton,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  stateTag: Rig3DStateTag,
  swayPhase: number,
  hi: boolean
): BuiltScene {
  N = 0;
  chains = [];

  const K = (sk as unknown as { _: SkInternal })._;
  const F = K.F;
  const up = K.up;
  const floor = pose.root.y;
  const isRoll = stateTag === 'roll';
  const isSleep = stateTag === 'sleep' || stateTag === 'lieDown' || stateTag === 'spinFall';
  const isAttack = stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth';

  const anat = solveCanineAnatomy(sk, pose, sdf, stateTag);
  const { torsoFrame, spineFrame, headUnit } = anat;

  const X = F.vec(V(1, 0, 0));
  const Y = F.vec(V(0, 1, 0));
  const Z = F.vec(V(0, 0, 1));
  const cArr = [X, Y, Z];
  const cov = (a: 'x' | 'y' | 'z', b: 'x' | 'y' | 'z') =>
    cArr[0][a] * cArr[0][b] + cArr[1][a] * cArr[1][b] + cArr[2][a] * cArr[2][b];
  const U = [cov('x', 'x'), cov('x', 'y'), cov('x', 'z'), cov('y', 'y'), cov('y', 'z'), cov('z', 'z')];
  const ball = (pt: number, p: V3, r: number, fl?: number, bridge = false) => {
    const q = r * r;
    return addSlice(pt, p, U[0] * q, U[1] * q, U[2] * q, U[3] * q, U[4] * q, U[5] * q, fl, bridge);
  };
  const pushChain = (pt: number, from: number, rim: number, meltK?: number) => {
    if (N > from) chains.push({ part: pt, a: from, b: N - 1, rim, meltK });
  };

  const A = sk.headAxes;
  const hs = VIEW_HEAD;
  const headDepth = project(anat.head).depth;
  const bodyMidDepth = project(anat.lumbar).depth;
  const headFacing = headUnit.z.y * SE + headUnit.z.z * CE;
  const viewingBack = headFacing < -0.18;

  // ==================== 1. Anatomical Canine Spine, Deep Ribcage, Tucked Waist & Diagonal Neck ====================
  let s0 = N;
  const nb = hi ? 10 : 7;
  const nn = hi ? 6 : 4;
  for (let i = 0; i <= nb; i++) {
    const t = i / nb;
    const sp = anat.spineSample(t);
    addEllipsoid(P_BODY, sp.c, sp.side, sp.up, sp.ax, sp.rx, sp.ry, (sp.rx + sp.ry) * 0.5, floor);
  }
  const chestAt = s0 + nb;
  // Subtle canine withers crest seamlessly joining ribcage, scapulae, and diagonal neck
  addEllipsoid(P_BODY, anat.withers, spineFrame.x, spineFrame.y, spineFrame.z, 8.6, 7.6, 8.4, floor, true);
  for (let i = 1; i <= nn; i++) {
    const t = 1.0 + (i / nn) * 0.6;
    const sp = anat.spineSample(t);
    addEllipsoid(P_BODY, sp.c, sp.side, sp.up, sp.ax, sp.rx, sp.ry, (sp.rx + sp.ry) * 0.5, floor);
  }
  pushChain(P_BODY, s0, 0);

  // ==================== 2. Four Anatomical Canine Limbs + Seamlessly Connected 3-Toe Wolf Paws ====================
  const paws: SculptedPawGeom[] = [];

  const sampleSegChain = (
    partId: number,
    pts: V3[],
    radii: number[],
    subSteps: number[],
    bridgeSeg0: boolean
  ) => {
    for (let seg = 0; seg < pts.length - 1; seg++) {
      const steps = subSteps[seg];
      const a = pts[seg];
      const b = pts[seg + 1];
      const r0 = radii[seg];
      const r1 = radii[seg + 1];
      const startI = seg === 0 ? 0 : 1;
      for (let i = startI; i <= steps; i++) {
        const t = i / steps;
        const p = lerpV(a, b, t);
        const r = mix(r0, r1, t);
        const isBr = bridgeSeg0 && (seg === 0 || (seg === 1 && t <= 0.42));
        ball(partId, p, r, floor, isBr);
      }
    }
  };

  const pushPaw = (li: number, partId: number, foot: V3, dirLocal: V3, isFront: boolean) => {
    const fd = nrm(F.vec(dirLocal), V(0, 0, 1));
    const sd = nrm(F.vec(nrm(cross(V(0, 1, 0), dirLocal), V(1, 0, 0))), V(1, 0, 0));
    const ud = nrm(cross(fd, sd), V(0, 1, 0));
    addEllipsoid(partId, foot, sd, ud, fd, 4.7, 3.4, 5.2, floor);

    const pawProj = project(foot);
    const pawFacing = fd.y * SE + fd.z * CE;
    const isFlipped = Math.abs(pose.root.roll || 0) > 0.65;
    const isRaised = foot.y > floor + 8.5;
    const showFullPad =
      isFlipped ||
      isRaised ||
      stateTag === 'sit' ||
      stateTag === 'loading' ||
      stateTag === 'sleep' ||
      stateTag === 'lieDown' ||
      stateTag === 'purr360' ||
      (isFront && pawFacing > 0.35 && stateTag === 'stretch');

    const sdQ = project(add(foot, sd, 1));
    const rot = Math.atan2(sdQ.y - pawProj.y, sdQ.x - pawProj.x);

    const toes = (
      [
        [-3.0, 2.7, 2.35],
        [0.0, 3.8, 2.55],
        [3.0, 2.7, 2.35],
      ] as Array<[number, number, number]>
    ).map(([ox, oz, r]) => {
      const tp = project(add(add(foot, sd, ox), fd, oz));
      return { x: tp.x, y: tp.y, rx: r * 1.04, ry: r * 0.88, rot };
    });

    const palmPt = project(add(foot, fd, -0.3));
    const palm = { x: palmPt.x, y: palmPt.y, rx: 4.8, ry: 3.5, rot };

    const claws: Array<[{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }]> = [];
    for (const [ox, oz] of [
      [-3.0, 4.5],
      [0.0, 5.6],
      [3.0, 4.5],
    ]) {
      const cBase = add(add(add(foot, sd, ox), fd, oz), ud, -0.6);
      claws.push([
        project(add(cBase, sd, -0.6)),
        project(add(cBase, sd, 0.6)),
        project(add(add(cBase, fd, 2.15), ud, -0.9)),
      ]);
    }

    const padCenterW = isFlipped
      ? add(add(foot, ud, -1.35), fd, 0.35)
      : add(add(foot, fd, 1.9), ud, -0.45);
    const padC = project(padCenterW);
    const padPalm = { x: padC.x, y: padC.y + 0.3, rx: 2.85, ry: 2.15, rot };
    const padBeans = [
      [-2.75, 2.3],
      [0.0, 3.15],
      [2.75, 2.3],
    ].map(([ox, oz]) => {
      const bp = project(add(add(add(foot, sd, ox), fd, oz + 0.65), ud, isFlipped ? -1.25 : -0.3));
      return { x: bp.x, y: bp.y, r: 1.48 };
    });

    // All four paws are matching plush white wolf paws with rosy-pink pads & cute dark claws!
    paws.push({
      legIndex: li,
      partId,
      center: foot,
      depth: pawProj.depth,
      showFullPad,
      occluded: false,
      toes,
      palm,
      claws,
      padPalm,
      padBeans,
    });
  };

  // Front Left & Right: Scapula -> Shoulder -> Elbow -> Wrist -> Paw
  for (const [li, fl] of [
    [0, anat.frontL],
    [1, anat.frontR],
  ] as Array<[number, CanineFrontLeg]>) {
    const pid = P_LEGFL + li;
    s0 = N;
    sampleSegChain(
      pid,
      [fl.scapula, fl.shoulder, fl.elbow, fl.wrist, fl.paw],
      [fl.rScap, fl.rShld, fl.rElb, fl.rWri, fl.rWri * 1.05],
      hi ? [2, 3, 4, 1] : [1, 2, 2, 1],
      true
    );
    pushPaw(li, pid, fl.foot, fl.dir, true);
    pushChain(pid, s0, 1);
  }

  // Hind Left & Right: TRUE DIGITIGRADE WOLF Z-LEG (Hip -> Forward Stifle -> Backward Hock -> Metatarsus -> Paw!)
  for (const [li, hl] of [
    [2, anat.hindL],
    [3, anat.hindR],
  ] as Array<[number, CanineHindLeg]>) {
    const pid = P_LEGFL + li;
    s0 = N;
    sampleSegChain(
      pid,
      [hl.hip, hl.stifle, hl.hock, hl.paw],
      [hl.rHip, hl.rStifle, hl.rHock, hl.rAnkle],
      hi ? [4, 4, 3] : [2, 2, 2],
      true
    );
    pushPaw(li, pid, hl.foot, hl.dir, false);
    pushChain(pid, s0, 1);
  }

  // ==================== 3. Supple Plump Teardrop Tied-Plume Tail + Soft 3-Tuft Brush ====================
  const tn = sk.tail.length - 1;
  const bandU = sdf.tail.bandAt;
  const tailR = (u: number): number => {
    if (sdf.tail.style === 'tied-plume') {
      if (u <= bandU) {
        const k = u / bandU;
        const swell = Math.sin(k * PI * 0.86);
        const pinch = 1 - sdf.tail.pinch * smooth(k, 0.7, 1.0);
        return Math.max(2.0, (sdf.tail.baseR + sdf.tail.swellR * swell) * pinch);
      }
      return 2.0;
    }
    return mix(sdf.tail.baseR, 1.8, Math.pow(u, 0.9));
  };

  const tailPts: V3[] = [];
  const gndTail = (pose.tail.ground ?? 1) > 0.4;
  const wolfFlow = isRoll || isSleep ? 0 : 1 - up * 0.82;
  // Root tail smoothly inside the lifted croup/pelvis!
  const tailOffset = sub(anat.pelvis, sk.pelvis);
  const tRoot = add(sk.tail[0], tailOffset);
  for (let i = 0; i <= tn; i++) {
    const u = i / Math.max(1, tn);
    const raw = add(sk.tail[i], tailOffset);
    if (wolfFlow > 0.02) {
      const sBack = 42.0 * u;
      const sUp = -4.2 * Math.sin(u * PI * 0.92) + 12.0 * Math.pow(u, 2.15) - 1.5 * u;
      const sSide =
        (8.5 * Math.sin(u * PI * 1.12 - 0.35) + 5.8 * Math.sin(swayPhase * 0.9 - u * 2.8)) * Math.pow(u, 1.15);
      const wolfP = add(add(add(tRoot, torsoFrame.z, -sBack), torsoFrame.y, sUp), torsoFrame.x, sSide);
      const blended = lerpV(raw, wolfP, wolfFlow * 0.85);
      const minY = floor + tailR(u) + 0.6;
      if (gndTail && blended.y < minY) blended.y = minY;
      tailPts.push(blended);
    } else {
      const p = raw.y < floor + tailR(u) + 0.5 && gndTail ? V(raw.x, floor + tailR(u) + 0.5, raw.z) : raw;
      tailPts.push(p);
    }
  }

  s0 = N;
  const maxSeg = sdf.tail.style === 'tied-plume' ? Math.max(2, Math.round(bandU * tn)) : tn;
  for (let i = 0; i <= maxSeg; i++) {
    ball(P_TAIL, tailPts[i], tailR(i / tn));
    if (hi && i < maxSeg) {
      const a = tailPts[Math.max(0, i - 1)];
      const b = tailPts[i];
      const d = tailPts[i + 1];
      const e = tailPts[Math.min(tn, i + 2)];
      ball(
        P_TAIL,
        V((9 * (b.x + d.x) - a.x - e.x) / 16, (9 * (b.y + d.y) - a.y - e.y) / 16, (9 * (b.z + d.z) - a.z - e.z) / 16),
        tailR((i + 0.5) / tn)
      );
    }
  }
  pushChain(P_TAIL, s0, 1);

  // Soft organic curved 3-tuft tail brush (ZERO internal fork lines!)
  const tailLobes: CloudLobeGeom[] = [];
  if (sdf.tail.style === 'tied-plume' && tn >= 4) {
    const bIdx = Math.min(tn - 2, Math.max(1, Math.round(bandU * tn)));
    const bPos = tailPts[bIdx];
    const pMid = tailPts[Math.min(tn, bIdx + 2)];
    const pEnd = tailPts[tn];
    const baseDir = nrm(sub(pMid, tailPts[Math.max(0, bIdx - 1)]), V(0, 0, -1));
    const endDir = nrm(sub(pEnd, pMid), baseDir);
    const tf = orthoFrame(endDir, V(0, 1, 0));
    const tailTipBehind = project(bPos).depth < bodyMidDepth;

    const wispDefs: Array<{ len: number; w: number; spreadX: number; curlX: number; curlY: number }> = [
      { len: 21.0, w: 6.4, spreadX: 0.04, curlX: 4.6, curlY: 3.2 },
      { len: 17.0, w: 5.4, spreadX: 0.48, curlX: 6.8, curlY: -1.6 },
      { len: 16.0, w: 5.1, spreadX: -0.42, curlX: -5.4, curlY: -2.6 },
    ];
    for (const wd of wispDefs) {
      const dir0 = nrm(add(add(endDir, tf.x, wd.spreadX), tf.y, wd.curlY * 0.04));
      const spinePts: V3[] = [];
      const widths: number[] = [];
      const samples = [0.0, 0.2, 0.42, 0.64, 0.84, 1.0];
      const wScale = [0.46, 0.96, 1.0, 0.78, 0.42, 0.0];
      for (let si = 0; si < samples.length; si++) {
        const u = samples[si];
        const q = add(
          add(add(bPos, dir0, 0.4 + u * wd.len), tf.x, wd.curlX * u * u),
          tf.y,
          wd.curlY * Math.sin(u * PI * 0.68)
        );
        if (gndTail && q.y < floor + 2.0) q.y = floor + 2.0;
        spinePts.push(q);
        widths.push(wd.w * wScale[si]);
      }
      tailLobes.push(buildProjectedLobe(spinePts, widths, bodyMidDepth, tailTipBehind));
    }
  }

  // ==================== 4. Canine Cranium + Elongated Wolf Muzzle + Hinged 3D Lower Jaw ====================
  s0 = N;
  const S = sdf.skull;
  addEllipsoid(P_SKULL, anat.head, A.x, A.y, A.z, S[0], S[1], S[2]);
  pushChain(P_SKULL, s0, 2);

  if (sdf.snout) {
    // Upper elongated canine muzzle (maxilla + nasal bridge)
    s0 = N;
    const snPos = anat.hp(sdf.snout.pos[0], sdf.snout.pos[1], sdf.snout.pos[2]);
    addEllipsoid(P_SKULL, snPos, A.x, A.y, A.z, sdf.snout.radius[0], sdf.snout.radius[1], sdf.snout.radius[2]);
    // Tapered nose-bridge extension forward
    const bridgePos = anat.hp(0, sdf.snout.pos[1] + 0.8, sdf.snout.pos[2] + sdf.snout.radius[2] * 0.52);
    addEllipsoid(
      P_SKULL,
      bridgePos,
      A.x,
      A.y,
      A.z,
      sdf.snout.radius[0] * 0.68,
      sdf.snout.radius[1] * 0.72,
      sdf.snout.radius[2] * 0.58
    );
    pushChain(P_SKULL, s0, 2, 2.8);

    // Real anatomical Lower Jaw (Mandible) hinging downward smoothly when `pose.mouth.open > 0`!
    const jAng = anat.jawAngle;
    const cj = Math.cos(jAng);
    const sj = Math.sin(jAng);
    // Rotate jaw offset about local X from hinge [0, -6.5, 6.0]
    const hY = -6.5;
    const hZ = 6.0;
    const jOffY = -2.2;
    const jOffZ = 10.6;
    const jY = hY + jOffY * cj - jOffZ * sj;
    const jZ = hZ + jOffY * sj + jOffZ * cj;
    const jAy = add(V(A.y.x * cj, A.y.y * cj, A.y.z * cj), A.z, -sj);
    const jAz = add(V(A.y.x * sj, A.y.y * sj, A.y.z * sj), A.z, cj);
    s0 = N;
    addEllipsoid(
      P_SKULL,
      anat.hp(0, jY, jZ),
      A.x,
      jAy,
      jAz,
      sdf.snout.radius[0] * 0.74,
      sdf.snout.radius[1] * 0.60,
      sdf.snout.radius[2] * 0.74
    );
    pushChain(P_SKULL, s0, 2, 2.2);
  }

  // Mark occluded back paws after all core SDF slices exist
  for (const paw of paws) {
    const qC = project(paw.center);
    paw.occluded = depthAt(qC.x, qC.y, 1 << paw.partId) > qC.depth + 3.2;
  }

  // ==================== 5. MASSIVE UNIFIED SWEEPING WHITE LION-WOLF MANE ====================
  const maneLobes: CloudLobeGeom[] = [];
  const maneSc = isRoll ? 0.34 : 1.0;
  const swayAmp = isRoll ? 0 : 0.04;

  for (const pl of sdf.mane) {
    const passes = pl.mirrorX ? [1, -1] : [1];
    for (const sgn of passes) {
      let orig: V3;
      let wdir: V3;
      let wup: V3;
      let scB: number;
      const swayS = Math.sin(swayPhase + sgn * 0.65) * swayAmp;
      const dx = pl.dir[0] * sgn + swayS * 0.32;
      const dy = pl.dir[1] + swayS * 0.24;
      const dz = pl.dir[2];

      if (pl.bone === 'head') {
        orig = anat.hp(pl.pos[0] * sgn, pl.pos[1], pl.pos[2] - 1.5);
        wdir = nrm(add(add(V(headUnit.x.x * dx, headUnit.x.y * dx, headUnit.x.z * dx), headUnit.y, dy), headUnit.z, dz));
        wup = headUnit.y;
        scB = hs * maneSc;
      } else {
        const anchor = pl.bone === 'neck' ? anat.neckMid : anat.withers;
        orig = add(
          add(add(anchor, torsoFrame.x, pl.pos[0] * sgn), torsoFrame.y, pl.pos[1]),
          torsoFrame.z,
          pl.pos[2] - 2.0
        );
        wdir = nrm(
          add(
            add(V(torsoFrame.x.x * dx, torsoFrame.x.y * dx, torsoFrame.x.z * dx), torsoFrame.y, dy),
            torsoFrame.z,
            dz
          )
        );
        wup = torsoFrame.y;
        scB = maneSc;
      }

      const Ltot = pl.length * 1.15 * scB;
      const wBase = pl.radii[0] * 1.05 * scB;
      // 6-sample sweeping S-curve plume so mane tufts look hand-drawn & windswept (never flat straight triangles!)
      const spinePts: V3[] = [];
      const widths: number[] = [];
      const uList = [0.0, 0.22, 0.46, 0.70, 0.88, 1.0];
      const wMult = [1.0, 0.95, 0.78, 0.50, 0.24, 0.0];
      for (let si = 0; si < uList.length; si++) {
        const u = uList[si];
        // Gentle S-flick: bills softly out near middle, curls gracefully at tip!
        const bend = pl.curve * Ltot * (u * u * 0.85 + Math.sin(u * PI) * 0.16);
        const pCur = add(add(orig, wdir, u * Ltot), wup, bend);
        if (!isRoll && pCur.y < floor + 3.0) pCur.y = floor + 3.0;
        spinePts.push(pCur);
        widths.push(wBase * wMult[si]);
      }
      maneLobes.push(buildProjectedLobe(spinePts, widths, headDepth, !viewingBack));
    }
  }
  maneLobes.sort((a, b) => a.depth - b.depth);

  // ==================== 6. Alert Crisp Armored Wolf Ears (Mounted Prominently on Upper-Temple of Helm) ====================
  const ears: EarGeom[] = [];
  for (const [side, ep] of [
    [1, pose.earL || {}],
    [-1, pose.earR || {}],
  ] as Array<[number, { pitch?: number; splay?: number }]>) {
    const bLoc = V(side * sdf.ears.base[0], sdf.ears.base[1], sdf.ears.base[2]);
    let tLoc = V(side * sdf.ears.tip[0], sdf.ears.tip[1], sdf.ears.tip[2]);
    const dv = sub(tLoc, bLoc);
    const a = -(ep.pitch || 0);
    const b = -(ep.splay || 0) * side;
    let dy = dv.y * Math.cos(a) - dv.z * Math.sin(a);
    const dz = dv.y * Math.sin(a) + dv.z * Math.cos(a);
    const dx = dv.x * Math.cos(b) - dy * Math.sin(b);
    dy = dv.x * Math.sin(b) + dy * Math.cos(b);
    tLoc = add(bLoc, V(dx, dy, dz));

    const ebW = anat.hp(bLoc.x, bLoc.y, bLoc.z);
    const etW = anat.hp(tLoc.x, tLoc.y, tLoc.z);
    const eMid1 = lerpV(ebW, etW, 0.34);
    const eMid2 = lerpV(ebW, etW, 0.70);
    const eAxis = nrm(sub(etW, ebW), headUnit.y);
    const eLat = nrm(cross(headUnit.z, eAxis), headUnit.y);
    const wLeaf = 6.2 * hs;

    // Soft leaf-curved armored wolf ear matching chibi silhouette!
    const outer = [
      project(add(ebW, eLat, wLeaf * 0.72 * side)),
      project(add(eMid1, eLat, wLeaf * 0.84 * side)),
      project(add(eMid2, eLat, wLeaf * 0.52 * side)),
      project(etW),
      project(add(eMid2, eLat, -wLeaf * 0.42 * side)),
      project(add(eMid1, eLat, -wLeaf * 0.66 * side)),
      project(add(ebW, eLat, -wLeaf * 0.56 * side)),
    ];
    const inBase = add(ebW, headUnit.z, 1.2);
    const inMid = add(eMid1, headUnit.z, 0.85);
    const inner = [
      project(add(inBase, eLat, wLeaf * 0.34 * side)),
      project(add(inMid, eLat, wLeaf * 0.36 * side)),
      project(lerpV(ebW, etW, 0.72)),
      project(add(inMid, eLat, -wLeaf * 0.28 * side)),
      project(add(inBase, eLat, -wLeaf * 0.24 * side)),
    ];

    const earDepth = (project(ebW).depth + project(etW).depth) * 0.5;
    ears.push({
      outer,
      inner,
      depth: earDepth,
      behindHead: earDepth < headDepth - 2.2,
      facingFront: headFacing > -0.1,
    });
  }

  // ==================== 7. Maliketh's Continuous U-Arched Back Sash (Connected to BOTH Chest Flanks!) ====================
  const sashSegs: SashSegGeom[] = [];
  if (sdf.ribbons && !isRoll) {
    const halfPts = sdf.ribbons.points;
    const halfW = sdf.ribbons.widths;
    const fullCtrl: Array<{ pt: V3; w: number }> = [];
    const midAnchor = lerpV(anat.pelvis, anat.chest, 0.48);

    const toWorldSash = (p: [number, number, number], sgn: number, uArch: number): V3 => {
      const sw = Math.sin(swayPhase * 1.1 - uArch * PI * 2) * 1.6 * Math.sin(uArch * PI);
      const q = add(
        add(add(midAnchor, torsoFrame.x, p[0] * sgn), torsoFrame.y, p[1] + sw - up * 3.8 * Math.sin(uArch * PI)),
        torsoFrame.z,
        p[2] - up * 4.2 * Math.sin(uArch * PI)
      );
      if (q.y < floor + 3.2) q.y = floor + 3.2;
      return q;
    };

    const mHalf = halfPts.length;
    for (let i = 0; i < mHalf; i++) {
      fullCtrl.push({ pt: toWorldSash(halfPts[i], 1, i / ((mHalf - 1) * 2)), w: halfW[i] });
    }
    for (let i = mHalf - 2; i >= 0; i--) {
      fullCtrl.push({
        pt: toWorldSash(halfPts[i], -1, 1 - i / ((mHalf - 1) * 2)),
        w: halfW[i],
      });
    }

    const subN = 20;
    const samplePts: V3[] = [];
    const sampleW: number[] = [];
    for (let s = 0; s <= subN; s++) {
      const t = (s / subN) * (fullCtrl.length - 1);
      const i0 = Math.min(fullCtrl.length - 2, Math.floor(t));
      const f = t - i0;
      samplePts.push(lerpV(fullCtrl[i0].pt, fullCtrl[i0 + 1].pt, f));
      sampleW.push(mix(fullCtrl[i0].w, fullCtrl[i0 + 1].w, f));
    }

    const projS = samplePts.map(project);
    const outTop: Array<{ x: number; y: number }> = [];
    const outBot: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= subN; i++) {
      const prev = projS[Math.max(0, i - 1)];
      const next = projS[Math.min(subN, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const u = i / subN;
      // Iconic scalloped flutter wave along the outer sash hem!
      const scallop = Math.abs(Math.sin(u * PI * 6)) * 1.15 * Math.sin(u * PI);
      const w = sampleW[i];
      outTop.push({ x: projS[i].x + nx * (w + scallop), y: projS[i].y + ny * (w + scallop) });
      outBot.push({ x: projS[i].x - nx * (w * 0.85), y: projS[i].y - ny * (w * 0.85) });
    }

    for (let i = 0; i < subN; i++) {
      const worldMid = lerpV(samplePts[i], samplePts[i + 1], 0.5);
      const qMid = project(worldMid);
      const bodyD = depthAt(qMid.x, qMid.y, 0, true);
      // Far half of the back-arch sash (deeper than torso centerline) ALWAYS layers cleanly BEHIND the body!
      const behindBody =
        qMid.depth < bodyMidDepth - 1.2 || (bodyD > -1e8 && qMid.depth < bodyD - 0.35);

      let droplet: SashSegGeom['droplet'];
      if (i === 4 || i === 8 || i === 11) {
        const mx = (outTop[i].x + outTop[i + 1].x) * 0.5;
        const my = (outTop[i].y + outTop[i + 1].y) * 0.5;
        const cx = (outBot[i].x + outBot[i + 1].x) * 0.5;
        const cy = (outBot[i].y + outBot[i + 1].y) * 0.5;
        const odx = mx - cx;
        const ody = my - cy;
        const ol = Math.hypot(odx, ody) || 1;
        droplet = {
          x: mx + (odx / ol) * 4.2,
          y: my + (ody / ol) * 4.2,
          rx: 2.0,
          ry: 1.15,
          rot: Math.atan2(ody, odx),
        };
      }

      sashSegs.push({
        poly: [outTop[i], outTop[i + 1], outBot[i + 1], outBot[i]],
        edgeA: [outTop[i], outTop[i + 1]],
        edgeB: [outBot[i], outBot[i + 1]],
        depth: qMid.depth,
        behindBody,
        droplet,
      });
    }
  }

  // ==================== 8. Chunky Maliketh Black Blade ====================
  let weapon: WeaponRenderFrame = {
    visible: false,
    dropped: false,
    attack: false,
    behindBody: true,
    depth: -1e9,
    o: anat.chest,
    x: V(1, 0, 0),
    y: V(0, 1, 0),
    z: V(0, 0, 1),
    sc: 1,
    strikePoint: null,
  };

  if (sdf.weapon && sdf.weapon.style === 'black-blade' && !isRoll) {
    const ws = sdf.weapon;
    let wo: V3;
    let wx: V3;
    let wyW: V3;
    let wz: V3;
    let wsc: number;
    let strikePoint: V3 | null = null;

    if (isSleep) {
      const rootX = F.dir(V(1, 0, 0));
      const rootZ = F.dir(V(0, 0, 1));
      const fp = ws.sleepFloorPos;
      wo = add(add(V(pose.root.x, floor + fp[1], pose.root.z), rootX, fp[0]), rootZ, fp[2]);
      wo.y = floor + Math.max(3.2, fp[1]);
      wyW = nrm(add(V(rootX.x * ws.sleepDir[0], 0, rootX.z * ws.sleepDir[0]), rootZ, ws.sleepDir[2]), V(0, 0, 1));
      wz = V(0, 1, 0);
      wx = nrm(cross(wz, wyW), V(1, 0, 0));
      wsc = ws.scale;
    } else if (isAttack) {
      let anchor: V3;
      let slashDir: V3;
      if (stateTag === 'pawBoth') {
        anchor = lerpV(anat.frontL.foot, anat.frontR.foot, 0.5);
        anchor = add(add(anchor, torsoFrame.z, 8), V(0, 8, 0));
        slashDir = nrm(add(torsoFrame.z, V(0, 0.55, 0)));
      } else {
        const leg = stateTag === 'pawLeft' ? anat.frontL : anat.frontR;
        const sSign = stateTag === 'pawLeft' ? 1 : -1;
        anchor = add(add(add(leg.foot, torsoFrame.z, 7.5), torsoFrame.x, sSign * 4.5), V(0, 4.5, 0));
        slashDir = nrm(add(add(torsoFrame.z, V(0, 0.34, 0)), torsoFrame.x, sSign * 0.42));
      }
      const af = orthoFrame(slashDir, V(0, 1, 0));
      wo = anchor;
      wyW = af.z;
      wx = af.x;
      wz = af.y;
      wsc = ws.scale * 1.1;
      strikePoint = add(anchor, wyW, 24);
    } else {
      const backC = lerpV(anat.pelvis, anat.chest, ws.backSpineT);
      const bo = ws.backOffset;
      const bu = ws.backUpBoost;
      wo = add(
        add(add(backC, spineFrame.x, bo[0] + bu[0] * up), spineFrame.y, bo[1] + bu[1] * up),
        spineFrame.z,
        bo[2] + bu[2] * up
      );
      const ba = ws.backAxis;
      wyW = nrm(
        add(
          add(V(spineFrame.x.x * ba[0], spineFrame.x.y * ba[0], spineFrame.x.z * ba[0]), spineFrame.y, ba[1]),
          spineFrame.z,
          ba[2]
        )
      );
      wz = nrm(add(spineFrame.y, wyW, -dot(spineFrame.y, wyW)), spineFrame.y);
      wx = nrm(cross(wyW, wz), spineFrame.x);
      wsc = ws.scale;
    }

    const bladeMid = add(wo, wyW, 8 * wsc);
    const wpDepth = project(bladeMid).depth;
    const behindBody = !isAttack && !isSleep && wpDepth < bodyMidDepth + 1.2;

    weapon = {
      visible: true,
      dropped: isSleep,
      attack: isAttack,
      behindBody,
      depth: wpDepth,
      o: wo,
      x: wx,
      y: wyW,
      z: wz,
      sc: wsc,
      strikePoint,
    };
  }

  return {
    K,
    anat,
    up,
    chestAt,
    viewingBack,
    tailPts,
    tailR,
    maneLobes,
    tailLobes,
    ears,
    sashSegs,
    paws,
    weapon,
  };
}

// ==================== CatRig 2D Support Functions, SDF Grid & Marching Squares ====================

function computeSupports(step: number): void {
  for (let i = 0; i < N; i++) {
    const a = quu[i];
    const b = quv[i];
    const d = qvv[i];
    const x = cu[i];
    const y = cv[i];
    const o = i * NDIR;
    for (let j = 0; j < NDIR; j += step) {
      const c = CS[j];
      const s = SN[j];
      const pu = a * c + b * s;
      const pv = b * c + d * s;
      const h = Math.sqrt(Math.max(1e-9, pu * c + pv * s));
      HU[o + j] = x + pu / h;
      HV[o + j] = y + pv / h;
      HH[o + j] = x * c + y * s + h;
    }
  }
}

function allocGrid(px: number): void {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (let i = 0; i < N; i++) {
    const a = Math.sqrt(Math.max(0, quu[i]));
    const b = Math.sqrt(Math.max(0, qvv[i]));
    x0 = Math.min(x0, cu[i] - a);
    x1 = Math.max(x1, cu[i] + a);
    y0 = Math.min(y0, cv[i] - b);
    y1 = Math.max(y1, cv[i] + b);
  }
  gs = px > 3 ? 0.65 : clamp(3.0 / Math.max(px, 0.5), 1.0, 1.3);
  gx = Math.floor((x0 - PAD) / gs) * gs;
  gy = Math.floor((y0 - PAD) / gs) * gs;
  gw = Math.ceil((x1 + PAD - gx) / gs) + 1;
  gh = Math.ceil((y1 + PAD - gy) / gs) + 1;
  const n = gw * gh;
  if (n > cap) {
    cap = Math.ceil(n * 1.35);
    field = Array.from({ length: PART_COUNT }, () => new Float32Array(cap));
    furSum = new Float32Array(cap);
    litBuf = new Float32Array(cap);
    furZBuf = new Float32Array(cap);
    tmpBuf = new Float32Array(cap);
    linkBuf = new Int32Array(cap * 2);
  }
}

function meltHull(f: Float32Array, a: number, b: number, step: number, k: number, inset = 0): void {
  const o1 = a * NDIR;
  const o2 = b * NDIR;
  const H = HX_;
  const c8 = NDIR / 8;
  for (let j = 0; j < NDIR; j += step) H[j] = Math.max(HH[o1 + j], HH[o2 + j]) - inset;
  const x0 = Math.max(0, Math.floor((-H[NDIR / 2] - PAD - gx) / gs));
  const x1 = Math.min(gw - 1, Math.ceil((H[0] + PAD - gx) / gs));
  const y0 = Math.max(0, Math.floor((-H[(NDIR * 3) / 4] - PAD - gy) / gs));
  const y1 = Math.min(gh - 1, Math.ceil((H[NDIR / 4] + PAD - gy) / gs));
  const h0 = H[0];
  const h1 = H[c8];
  const h2 = H[2 * c8];
  const h3 = H[3 * c8];
  const h4 = H[4 * c8];
  const h5 = H[5 * c8];
  const h6 = H[6 * c8];
  const h7 = H[7 * c8];
  const mx = (cu[a] + cu[b]) * 0.5;
  const my = (cv[a] + cv[b]) * 0.5;
  const far =
    Math.max(
      Math.sqrt(Math.max(quu[a], qvv[a]) + Math.abs(quv[a])),
      Math.sqrt(Math.max(quu[b], qvv[b]) + Math.abs(quv[b]))
    ) +
    Math.hypot(cu[a] - cu[b], cv[a] - cv[b]) * 0.5 -
    inset;

  for (let y = y0; y <= y1; y++) {
    const v = gy + y * gs;
    const vv = (v - my) * (v - my);
    for (let x = x0; x <= x1; x++) {
      const u = gx + x * gs;
      const q = y * gw + x;
      const old = f[q];
      if (old < -7) continue;
      const lim = far + (old + k < PAD ? old + k : PAD);
      if (lim < 0 || (u - mx) * (u - mx) + vv > lim * lim) continue;

      const p = (u + v) * Math.SQRT1_2;
      const m = (v - u) * Math.SQRT1_2;
      let best = u - h0;
      let at = 0;
      let d = p - h1;
      if (d > best) { best = d; at = c8; }
      d = v - h2;
      if (d > best) { best = d; at = 2 * c8; }
      d = m - h3;
      if (d > best) { best = d; at = 3 * c8; }
      d = -u - h4;
      if (d > best) { best = d; at = 4 * c8; }
      d = -p - h5;
      if (d > best) { best = d; at = 5 * c8; }
      d = -v - h6;
      if (d > best) { best = d; at = 6 * c8; }
      d = -m - h7;
      if (d > best) { best = d; at = 7 * c8; }
      if (best > old + k || best > PAD) continue;

      let j = at + step;
      if (j === NDIR) j = 0;
      let r = u * CS[j] + v * SN[j] - H[j];
      j = at ? at - step : NDIR - step;
      let l = u * CS[j] + v * SN[j] - H[j];
      if (r > best) {
        do {
          l = best;
          best = r;
          at = at + step === NDIR ? 0 : at + step;
          j = at + step === NDIR ? 0 : at + step;
          r = u * CS[j] + v * SN[j] - H[j];
        } while (r > best);
      } else {
        while (l > best) {
          r = best;
          best = l;
          at = at ? at - step : NDIR - step;
          j = at ? at - step : NDIR - step;
          l = u * CS[j] + v * SN[j] - H[j];
        }
      }
      const bend = 2 * best - l - r;
      if (bend > 1e-6) best += ((r - l) * (r - l)) / (8 * bend);
      if (k > 0) {
        const hh = Math.max(k - Math.abs(best - old), 0) / k;
        f[q] = Math.min(best, old) - (hh * hh * k) / 4;
      } else if (best < old) {
        f[q] = best;
      }
    }
  }
}

function soften(f: Float32Array, times: number, box?: [number, number, number, number]): void {
  const [x0, y0, x1, y1] = box ?? [0, 0, gw - 1, gh - 1];
  for (; times > 0; times--) {
    for (let y = y0; y <= y1; y++) {
      const o = y * gw + x0;
      const e = y * gw + x1;
      tmpBuf[o] = f[o];
      tmpBuf[e] = f[e];
      for (let q = o + 1; q < e; q++) tmpBuf[q] = (f[q - 1] + 2 * f[q] + f[q + 1]) * 0.25;
    }
    for (let y = y0 + 1; y < y1; y++) {
      for (let q = y * gw + x0, e = y * gw + x1; q <= e; q++) {
        f[q] = (tmpBuf[q - gw] + 2 * tmpBuf[q] + tmpBuf[q + gw]) * 0.25;
      }
    }
  }
}

function traceIso(f: Float32Array, iso: number, passes: number, box?: [number, number, number, number]): number[][] {
  const n = gw * gh;
  const out: number[][] = [];
  linkBuf.fill(-1, 0, n * 2);
  const [x0, y0, x1, y1] = box ?? [0, 0, gw - 1, gh - 1];
  for (let y = y0; y < y1; y++) {
    for (let q = y * gw + x0, e = y * gw + x1; q < e; q++) {
      const m =
        (f[q] < iso ? 1 : 0) |
        (f[q + 1] < iso ? 2 : 0) |
        (f[q + gw + 1] < iso ? 4 : 0) |
        (f[q + gw] < iso ? 8 : 0);
      if (m === 0 || m === 15) continue;
      const T = q * 2;
      const R = (q + 1) * 2 + 1;
      const B = (q + gw) * 2;
      const L = q * 2 + 1;
      switch (m) {
        case 1: linkBuf[L] = T; break;
        case 2: linkBuf[T] = R; break;
        case 3: linkBuf[L] = R; break;
        case 4: linkBuf[R] = B; break;
        case 6: linkBuf[T] = B; break;
        case 7: linkBuf[L] = B; break;
        case 8: linkBuf[B] = L; break;
        case 9: linkBuf[B] = T; break;
        case 11: linkBuf[B] = R; break;
        case 12: linkBuf[R] = L; break;
        case 13: linkBuf[R] = T; break;
        case 14: linkBuf[T] = L; break;
        case 5: linkBuf[L] = T; linkBuf[R] = B; break;
        case 10: linkBuf[T] = R; linkBuf[B] = L; break;
      }
    }
  }
  const endS = Math.min(n, (y1 + 1) * gw) * 2;
  for (let s = y0 * gw * 2; s < endS; s++) {
    if (linkBuf[s] < 0) continue;
    let p: number[] = [];
    for (let e = s; e >= 0 && linkBuf[e] >= 0; ) {
      const q = e >> 1;
      const dn = e & 1;
      const a = f[q];
      const b = f[dn ? q + gw : q + 1];
      const t = clamp((iso - a) / (b - a || 1e-6), 0, 1);
      const x = q % gw;
      const y = (q - x) / gw;
      p.push(gx + (x + (dn ? 0 : t)) * gs, gy + (y + (dn ? t : 0)) * gs);
      const nx = linkBuf[e];
      linkBuf[e] = -1;
      e = nx;
    }
    if (p.length < 10) continue;
    for (let k = 0; k < passes; k++) {
      const m = p.length;
      const r = new Array<number>(m);
      for (let i = 0; i < m; i++) r[i] = (p[(i - 2 + m) % m] + 2 * p[i] + p[(i + 2) % m]) * 0.25;
      p = r;
    }
    out.push(p);
  }
  return out;
}

function traceCurves(ctx: CanvasRenderingContext2D, loops: number[][]): void {
  ctx.beginPath();
  for (const p of loops) {
    const m = p.length;
    ctx.moveTo((p[m - 2] + p[0]) * 0.5, (p[m - 1] + p[1]) * 0.5);
    for (let i = 0; i < m; i += 2) {
      const k = (i + 2) % m;
      ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[k]) * 0.5, (p[i + 1] + p[k + 1]) * 0.5);
    }
    ctx.closePath();
  }
}

function boxOfMask(mask: number, padExtra = 4): [number, number, number, number] {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (let i = 0; i < N; i++) {
    if (!((mask >>> part[i]) & 1)) continue;
    const r = rad[i] * 1.45 + padExtra;
    x0 = Math.min(x0, cu[i] - r);
    x1 = Math.max(x1, cu[i] + r);
    y0 = Math.min(y0, cv[i] - r);
    y1 = Math.max(y1, cv[i] + r);
  }
  if (x0 > x1) return [0, 0, 0, 0];
  return [
    Math.max(0, Math.floor((x0 - gx) / gs)),
    Math.max(0, Math.floor((y0 - gy) / gs)),
    Math.min(gw - 1, Math.ceil((x1 - gx) / gs)),
    Math.min(gh - 1, Math.ceil((y1 - gy) / gs)),
  ];
}

function smin(a: number, b: number, k: number): number {
  const h = k - Math.abs(a - b);
  return (a < b ? a : b) - (h > 0 ? (h * h) / k / 4 : 0);
}

function skinCoreBody(px: number, step: number, pose: CatPoseData, sc: BuiltScene): void {
  allocGrid(px);
  const n = gw * gh;
  const used = new Array<boolean>(PART_COUNT).fill(false);
  for (let p = 0; p < PART_COUNT; p++) field[p].fill(FAR, 0, n);

  for (const ch of chains) {
    used[ch.part] = true;
    const f = field[ch.part];
    const e = Math.max(ch.b, ch.a + 1);
    const isLeg = ch.part >= P_LEGFL && ch.part <= P_LEGBR;
    for (let k = ch.a; k < e; k++) {
      meltHull(f, k, Math.min(k + 1, ch.b), step, ch.meltK ?? (isLeg && k === e - 1 ? 1.8 : 0));
    }
  }

  // Only bridge floor paws lightly when curled/sleeping (keep standing/sitting wolf legs crisp!)
  const floor = pose.root.y;
  const rest =
    (1 - smooth(sc.anat.pelvis.y - floor, 14, 21)) *
    (1 - sc.up * 0.72) *
    (1 - smooth(Math.abs(pose.root.roll), 0.2, 0.6));
  if (rest > 0.04) {
    const feet = chains
      .filter((c) => c.part >= P_LEGFL && c.part <= P_LEGBR)
      .map((c) => ({ i: c.b, up: Math.max(0, wy[c.b] - floor - 5) }));
    for (let a = 0; a < feet.length; a++) {
      for (let b = a + 1; b < feet.length; b++) {
        meltHull(field[P_BODY], feet[a].i, feet[b].i, step, 0, 14 * (1 - rest) + 1.2 * Math.max(feet[a].up, feet[b].up));
      }
    }
  }

  const times = (sigma: number) => Math.max(1, Math.round((2 * sigma * sigma) / (gs * gs)));
  // Keep leg softening subtle (0.75) so the canine elbow & digitigrade hock angles stay crisp and legible!
  for (let p = P_LEGFL; p <= P_LEGBR; p++) {
    if (used[p]) soften(field[p], times(0.75), boxOfMask(1 << p));
  }

  const kl = 1.2 + 2.4 * (1 - rest);
  const fBody = field[P_BODY];
  const fSkull = field[P_SKULL];
  const fTail = field[P_TAIL];

  for (let q = 0; q < n; q++) {
    const b = fBody[q];
    let c = smin(b, fSkull[q], 3.2);
    for (let p = P_LEGFL; p <= P_LEGBR; p++) {
      const t = smin(b, field[p][q], kl);
      if (t < c) c = t;
    }
    furSum[q] = smin(c, fTail[q], 3.2);
  }
  soften(furSum, times(0.95));
}

// ==================== Floor Shadow ====================

function drawSdfShadow(ctx: CanvasRenderingContext2D, pose: CatPoseData, sc: BuiltScene, hi: boolean): void {
  const al = clamp(pose.shadow.alpha, 0, 1) * 0.16;
  if (al <= 0.002) return;
  const sSc = pose.shadow.scale == null ? 1 : pose.shadow.scale;
  const L = hi ? 9 : 6;
  const ox = pose.root.x;
  const oz = pose.root.z;
  const ST = 4;

  ctx.save();
  ctx.transform(1, 0, 0, SE, 0, 0);
  for (let i = 0; i < N; i++) {
    const o = i * NDIR;
    const x = ox + (fx[i] - ox) * sSc;
    const y = oz + (fz[i] - oz) * sSc;
    const a = fxx[i] * sSc * sSc;
    const b = fxz[i] * sSc * sSc;
    const d = fzz[i] * sSc * sSc;
    for (let j = 0; j < NDIR; j += ST) {
      const c = CS[j];
      const s = SN[j];
      const pu = a * c + b * s;
      const pv = b * c + d * s;
      const h = Math.sqrt(Math.max(1e-9, pu * c + pv * s));
      HU[o + j] = x + pu / h;
      HV[o + j] = y + pv / h;
      HH[o + j] = x * c + y * s + h;
      HX_[o + j] = h * 0.95;
    }
  }
  ctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(1 - al, 1 / L)).toFixed(5)})`;
  for (let l = 0; l < L; l++) {
    const g0 = mix(-4.5, 4.5, l / (L - 1));
    ctx.beginPath();
    for (const ch of chains) {
      const jump = ch.a === ch.b ? 1 : ch.part === P_TAIL ? 2 : 1;
      const e = Math.max(ch.b, ch.a + 1);
      for (let k = ch.a; k < e; k += jump) {
        const k2 = Math.min(k + jump, ch.b);
        const o1 = k * NDIR;
        const o2 = k2 * NDIR;
        const g1 = g0 * (0.55 + Math.max(0, wy[k]) / 38);
        const g2 = g0 * (0.55 + Math.max(0, wy[k2]) / 38);
        if (g1 < -fmn[k] && g2 < -fmn[k2]) continue;
        for (let j = 0; j < NDIR; j += ST) {
          const c = CS[j];
          const s = SN[j];
          const h1 = HH[o1 + j];
          const h2 = HH[o2 + j];
          const q1 = Math.max(g1, -HX_[o1 + j]);
          const q2 = Math.max(g2, -HX_[o2 + j]);
          const f = h1 + q1 >= h2 + q2;
          const o = (f ? o1 : o2) + j;
          const q = f ? q1 : q2;
          if (j) ctx.lineTo(HU[o] + c * q, HV[o] + s * q);
          else ctx.moveTo(HU[o] + c * q, HV[o] + s * q);
        }
        ctx.closePath();
      }
    }
    if (sc.weapon.visible && sc.weapon.dropped) {
      const wpMid = add(sc.weapon.o, sc.weapon.y, 10 * sc.weapon.sc);
      const sx = ox + (wpMid.x + 2 - ox) * sSc;
      const sz = oz + (wpMid.z + 1 - oz) * sSc;
      const ang = Math.atan2(sc.weapon.y.z, sc.weapon.y.x);
      ctx.moveTo(sx + Math.cos(ang) * (20 + g0), sz + Math.sin(ang) * (20 + g0));
      ctx.ellipse(sx, sz, Math.max(4, 22 * sc.weapon.sc + g0), Math.max(3, 7 * sc.weapon.sc + g0 * 0.6), ang, 0, TAU);
    }
    ctx.fill();
  }
  ctx.restore();
}

// ==================== Fast BBox Analytical Normal Cel Shading for Core Fur ====================

function drawFurCelShadow(ctx: CanvasRenderingContext2D, shadowColor: string): void {
  const n = gw * gh;
  litBuf.fill(1.0, 0, n);
  furZBuf.fill(-1e9, 0, n);

  for (let i = 0; i < N; i++) {
    if (!((CORE_FUR_MASK >>> part[i]) & 1)) continue;
    const rx = Math.sqrt(Math.max(0, quu[i])) + 0.5;
    const ry = Math.sqrt(Math.max(0, qvv[i])) + 0.5;
    const x0 = Math.max(0, Math.floor((cu[i] - rx - gx) / gs));
    const x1 = Math.min(gw - 1, Math.ceil((cu[i] + rx - gx) / gs));
    const y0 = Math.max(0, Math.floor((cv[i] - ry - gy) / gs));
    const y1 = Math.min(gh - 1, Math.ceil((cv[i] + ry - gy) / gs));
    const cui = cu[i];
    const cvi = cv[i];
    const cwi = cw[i];
    const iai = ia[i];
    const ibi = ib[i];
    const ici = ic[i];
    const gui = gu[i];
    const gvi = gv[i];
    const sgi = sg[i];

    for (let y = y0; y <= y1; y++) {
      const dy = gy + y * gs - cvi;
      const rowOff = y * gw;
      for (let x = x0; x <= x1; x++) {
        const q = rowOff + x;
        if (furSum[q] > 2.0) continue;
        const dx = gx + x * gs - cui;
        const m = 1 - (dx * dx * iai + 2 * dx * dy * ibi + dy * dy * ici);
        if (m <= 0) continue;
        const h = Math.sqrt(m * sgi);
        const w = cwi + gui * dx + gvi * dy + h;
        if (w > furZBuf[q]) {
          furZBuf[q] = w;
          const nu = sgi * (iai * dx + ibi * dy) - gui * h;
          const nv = sgi * (ibi * dx + ici * dy) - gvi * h;
          const nl = Math.hypot(nu, nv, h);
          const ndl = nl > 1e-6 ? (nu * LIGHT_CAM.u + nv * LIGHT_CAM.v + h * LIGHT_CAM.w) / nl : 0.25;
          litBuf[q] = ndl - 0.14;
        }
      }
    }
  }

  soften(litBuf, 2);
  const shadowLoops = traceIso(litBuf, 0, 2);
  if (shadowLoops.length > 0) {
    ctx.fillStyle = shadowColor;
    traceCurves(ctx, shadowLoops);
    ctx.fill();
  }
}

// ==================== Unified Silhouette Helpers (Pass B Ink-Under + Pass C Fur-Over!) ====================

function traceSmoothPoly(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>, closed = true): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (closed) ctx.closePath();
}

/** Smooth organic quadratic-spline trace for hand-drawn fur plumes & curved wolf ears (preserves sharp tip!). */
function traceOrganicPlume(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>): void {
  const n = pts.length;
  if (n < 3) {
    traceSmoothPoly(ctx, pts, true);
    return;
  }
  ctx.beginPath();
  ctx.moveTo((pts[n - 1].x + pts[0].x) * 0.5, (pts[n - 1].y + pts[0].y) * 0.5);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) * 0.5, (p.y + next.y) * 0.5);
  }
  ctx.closePath();
}

function drawUnifiedFurCloud(
  ctx: CanvasRenderingContext2D,
  lobes: CloudLobeGeom[],
  pal: SdfRigSpec['palette'],
  outlineW: number
): void {
  if (lobes.length === 0) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.fillStyle = pal.outline;
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = outlineW * 2.05;
  for (const lb of lobes) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = pal.fur;
  for (const lb of lobes) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
  }

  ctx.fillStyle = pal.furShade;
  for (const lb of lobes) {
    ctx.save();
    traceOrganicPlume(ctx, lb.pts);
    ctx.clip();
    traceOrganicPlume(ctx, lb.shadePts);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function tracePawShape(ctx: CanvasRenderingContext2D, paw: SculptedPawGeom, expand = 0): void {
  ctx.beginPath();
  ctx.ellipse(paw.palm.x, paw.palm.y, paw.palm.rx + expand, paw.palm.ry + expand, paw.palm.rot, 0, TAU);
  for (const t of paw.toes) {
    ctx.moveTo(t.x + t.rx + expand, t.y);
    ctx.ellipse(t.x, t.y, t.rx + expand, t.ry + expand, t.rot, 0, TAU);
  }
}

function drawPawDetails(
  ctx: CanvasRenderingContext2D,
  paw: SculptedPawGeom,
  pal: SdfRigSpec['palette'],
  padColor: string
): void {
  if (paw.occluded) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Soft rosy-pink toe-pad blush clipped cleanly inside every white wolf paw!
  ctx.save();
  tracePawShape(ctx, paw, 0);
  ctx.clip();
  ctx.fillStyle = padColor;
  ctx.globalAlpha *= paw.showFullPad ? 0.28 : 0.62;
  for (const b of paw.padBeans) {
    ctx.beginPath();
    ctx.arc(b.x, b.y + 0.55, b.r * 1.15, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Crisp little comic toe divider ticks separating the 3 chubby wolf toes
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 2; i++) {
    const a = paw.toes[i];
    const b = paw.toes[i + 1];
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    ctx.beginPath();
    ctx.moveTo(mx, my - 1.0);
    ctx.lineTo(mx, my + 1.8);
    ctx.stroke();
  }

  // Adorable rosy-pink central palm pad + 3 plump pink toe-beans!
  if (paw.showFullPad) {
    ctx.fillStyle = padColor;
    ctx.strokeStyle = '#6A3843';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.ellipse(paw.padPalm.x, paw.padPalm.y, paw.padPalm.rx, paw.padPalm.ry, paw.padPalm.rot, 0, TAU);
    ctx.fill();
    ctx.stroke();
    for (const b of paw.padBeans) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 3 cute little sharp dark wolf claws peeking neatly out the front of the toes
  ctx.fillStyle = pal.outline;
  for (const [cL, cR, cTip] of paw.claws) {
    ctx.beginPath();
    ctx.moveTo(cL.x, cL.y);
    ctx.lineTo(cTip.x, cTip.y);
    ctx.lineTo(cR.x, cR.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawEar(ctx: CanvasRenderingContext2D, ear: EarGeom, pal: SdfRigSpec['palette'], outlineW: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  traceOrganicPlume(ctx, ear.outer);
  ctx.fillStyle = pal.armor;
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = outlineW;
  ctx.stroke();

  ctx.save();
  traceOrganicPlume(ctx, ear.outer);
  ctx.clip();
  ctx.strokeStyle = pal.gold;
  ctx.lineWidth = 2.0;
  traceOrganicPlume(ctx, ear.outer);
  ctx.stroke();
  if (ear.facingFront) {
    traceOrganicPlume(ctx, ear.inner);
    ctx.fillStyle = pal.armorShade;
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

function drawSashLayer(
  ctx: CanvasRenderingContext2D,
  segs: SashSegGeom[],
  targetBehind: boolean,
  pal: SdfRigSpec['palette'],
  outlineW: number
): void {
  const list = segs.filter((s) => s.behindBody === targetBehind);
  if (list.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = outlineW * 1.9;
  for (const s of list) {
    ctx.beginPath();
    ctx.moveTo(s.edgeA[0].x, s.edgeA[0].y);
    ctx.lineTo(s.edgeA[1].x, s.edgeA[1].y);
    ctx.moveTo(s.edgeB[0].x, s.edgeB[0].y);
    ctx.lineTo(s.edgeB[1].x, s.edgeB[1].y);
    ctx.stroke();
  }

  ctx.fillStyle = pal.armor;
  ctx.strokeStyle = pal.armor;
  ctx.lineWidth = 0.8;
  for (const s of list) {
    traceSmoothPoly(ctx, s.poly, true);
    ctx.fill();
    ctx.stroke();
  }

  ctx.strokeStyle = pal.gold;
  ctx.lineWidth = 1.25;
  for (const s of list) {
    ctx.beginPath();
    ctx.moveTo(s.edgeA[0].x, s.edgeA[0].y);
    ctx.lineTo(s.edgeA[1].x, s.edgeA[1].y);
    ctx.moveTo(s.edgeB[0].x, s.edgeB[0].y);
    ctx.lineTo(s.edgeB[1].x, s.edgeB[1].y);
    ctx.stroke();
  }

  ctx.fillStyle = pal.outline;
  for (const s of list) {
    if (!s.droplet) continue;
    ctx.beginPath();
    ctx.ellipse(s.droplet.x, s.droplet.y, s.droplet.rx, s.droplet.ry, s.droplet.rot, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBlackBlade(
  ctx: CanvasRenderingContext2D,
  W: WeaponRenderFrame,
  pal: SdfRigSpec['palette'],
  outlineW: number
): void {
  if (!W.visible) return;
  const wp = (x: number, y: number, z: number) =>
    project(add(add(add(W.o, W.x, x * W.sc), W.y, y * W.sc), W.z, z * W.sc));

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const bOutline = [
    wp(-5.4, 2.0, 0),
    wp(-6.2, 11.5, 0),
    wp(-7.0, 18.0, 0),
    wp(-4.6, 25.5, 0),
    wp(0, 33.5, 0),
    wp(4.6, 25.5, 0),
    wp(6.8, 17.8, 0),
    wp(6.0, 11.2, 0),
    wp(5.4, 2.0, 0),
  ];
  const bCenter0 = wp(0, 2.2, 1.8);
  const bTip = wp(0, 33.5, 0);

  traceSmoothPoly(ctx, bOutline, true);
  ctx.fillStyle = pal.blade;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(bCenter0.x, bCenter0.y);
  ctx.lineTo(bTip.x, bTip.y);
  for (let i = 5; i < bOutline.length; i++) ctx.lineTo(bOutline[i].x, bOutline[i].y);
  ctx.closePath();
  ctx.fillStyle = pal.bladeShade;
  ctx.fill();

  traceSmoothPoly(ctx, bOutline, true);
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = outlineW;
  ctx.stroke();

  const grip0 = wp(0, -12.8, 0);
  const grip1 = wp(0, -1.0, 0);
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 6.0 * W.sc;
  ctx.beginPath();
  ctx.moveTo(grip0.x, grip0.y);
  ctx.lineTo(grip1.x, grip1.y);
  ctx.stroke();
  ctx.strokeStyle = pal.gold;
  ctx.lineWidth = 3.1 * W.sc;
  ctx.beginPath();
  ctx.moveTo(grip0.x, grip0.y);
  ctx.lineTo(grip1.x, grip1.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(grip0.x, grip0.y, 3.4 * W.sc, 0, TAU);
  ctx.fillStyle = pal.gold;
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = outlineW;
  ctx.stroke();

  const gPoly = [
    wp(-10.8, 2.5, 0),
    wp(-8.8, -1.8, 0),
    wp(0, -2.5, 0),
    wp(8.8, -1.8, 0),
    wp(10.8, 2.5, 0),
    wp(5.8, 3.6, 0),
    wp(0, 4.0, 0),
    wp(-5.8, 3.6, 0),
  ];
  traceSmoothPoly(ctx, gPoly, true);
  ctx.fillStyle = pal.gold;
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = outlineW;
  ctx.stroke();

  const eyeC = wp(0, 0.7, 1.4);
  ctx.beginPath();
  ctx.arc(eyeC.x, eyeC.y, 2.35 * W.sc, 0, TAU);
  ctx.fillStyle = pal.crimson;
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

function drawUnifiedStickerHalos(
  ctx: CanvasRenderingContext2D,
  sc: BuiltScene,
  stickerCol: string,
  haloWidth: number
): void {
  ctx.save();
  ctx.fillStyle = stickerCol;
  ctx.strokeStyle = stickerCol;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = haloWidth;

  for (const lb of sc.maneLobes) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
    ctx.stroke();
  }
  for (const lb of sc.tailLobes) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
    ctx.stroke();
  }
  for (const ear of sc.ears) {
    traceOrganicPlume(ctx, ear.outer);
    ctx.fill();
    ctx.stroke();
  }
  for (const s of sc.sashSegs) {
    traceSmoothPoly(ctx, s.poly, true);
    ctx.fill();
    ctx.stroke();
  }
  for (const paw of sc.paws) {
    if (paw.occluded) continue;
    tracePawShape(ctx, paw, 0);
    ctx.fill();
    ctx.stroke();
  }
  if (sc.weapon.visible) {
    const W = sc.weapon;
    const wp = (x: number, y: number, z: number) =>
      project(add(add(add(W.o, W.x, x * W.sc), W.y, y * W.sc), W.z, z * W.sc));
    const poly = [wp(-6.2, 2, 0), wp(-7.0, 18.0, 0), wp(0, 33.5, 0), wp(6.8, 17.8, 0), wp(6.2, 2, 0)];
    traceSmoothPoly(ctx, poly, true);
    ctx.fill();
    ctx.stroke();
    const g0 = wp(-10.8, 0.5, 0);
    const g1 = wp(10.8, 0.5, 0);
    const p0 = wp(0, -12.8, 0);
    const p1 = wp(0, 1.0, 0);
    ctx.beginPath();
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.restore();
}

// ==================== Clean, Anatomical Maliketh Surface Armor & Wolf-Knight V-Hood Helmet ====================

function drawSurfaceBand(
  ctx: CanvasRenderingContext2D,
  at: (k: number) => { p: V3; n: V3; t: V3 },
  halfWidth: number,
  steps: number,
  skipMask: number,
  tol: number,
  fillCol: string,
  outlineCol?: string,
  outlineW = 1.35
): void {
  type Sample = { k: number; s: { p: V3; n: V3; t: V3 }; q: { x: number; y: number; depth: number }; no: number };
  let run: Sample[] = [];

  const look = (k: number): Sample => {
    const s = at(k);
    const q = project(s.p);
    const facing = s.n.y * SE + s.n.z * CE;
    const no = facing < -0.1 ? 1 : depthAt(q.x, q.y, skipMask, true) > q.depth + tol ? 2 : 0;
    return { k, s, q, no };
  };

  const edge = (seen: Sample, hid: Sample) => {
    let a = seen;
    let b = hid;
    for (let i = 0; i < 4; i++) {
      const c = look((a.k + b.k) * 0.5);
      if (c.no) b = c;
      else a = c;
    }
    return a;
  };

  const flush = () => {
    const m = run.length;
    if (m < 2) {
      run = [];
      return;
    }
    const A: Array<{ x: number; y: number }> = [];
    const B: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < m; i++) {
      const r = run[i];
      A.push(project(add(r.s.p, r.s.t, halfWidth)));
      B.push(project(add(r.s.p, r.s.t, -halfWidth)));
    }
    ctx.beginPath();
    ctx.moveTo(A[0].x, A[0].y);
    for (let i = 1; i < m; i++) {
      ctx.quadraticCurveTo(A[i - 1].x, A[i - 1].y, (A[i - 1].x + A[i].x) * 0.5, (A[i - 1].y + A[i].y) * 0.5);
    }
    ctx.lineTo(A[m - 1].x, A[m - 1].y);
    B.reverse();
    ctx.lineTo(B[0].x, B[0].y);
    for (let i = 1; i < m; i++) {
      ctx.quadraticCurveTo(B[i - 1].x, B[i - 1].y, (B[i - 1].x + B[i].x) * 0.5, (B[i - 1].y + B[i].y) * 0.5);
    }
    ctx.lineTo(B[m - 1].x, B[m - 1].y);
    ctx.closePath();
    ctx.fillStyle = fillCol;
    ctx.fill();
    if (outlineCol && outlineW > 0) {
      ctx.strokeStyle = outlineCol;
      ctx.lineWidth = outlineW;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    run = [];
  };

  let last: Sample | null = null;
  for (let i = 0; i <= steps; i++) {
    const c = look((i / steps) * 2 - 1);
    if (!c.no) {
      if (last && last.no) {
        const e = edge(c, last);
        if (e !== c) run.push(e);
      }
      run.push(c);
    } else if (last && !last.no) {
      const e = edge(last, c);
      if (e !== last) run.push(e);
      flush();
    }
    last = c;
  }
  flush();
}

function strokeOccludedCurve(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ p: V3; n: V3 }>,
  skipMask: number,
  tol: number,
  color: string,
  width: number,
  closed = false,
  ignoreBridges = false
): void {
  const proj = pts.map((pt) => {
    const q = project(pt.p);
    const facing = pt.n.y * SE + pt.n.z * CE;
    const ok = facing > -0.08 && depthAt(q.x, q.y, skipMask, ignoreBridges) < q.depth + tol;
    return { u: q.x, v: q.y, ok };
  });
  const n = proj.length;
  let vis = 0;
  for (const q of proj) if (q.ok) vis++;
  if (vis < 2) return;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (closed && vis === n) {
    proj.forEach((q, i) => (i ? ctx.lineTo(q.u, q.v) : ctx.moveTo(q.u, q.v)));
    ctx.closePath();
  } else {
    let start = 0;
    if (closed) while (start < n && proj[start].ok) start++;
    let pen = false;
    for (let i = 0; i < n; i++) {
      const q = proj[(start + i) % n];
      if (q.ok) {
        if (pen) ctx.lineTo(q.u, q.v);
        else ctx.moveTo(q.u, q.v);
        pen = true;
      } else {
        pen = false;
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawOccludedPatch(
  ctx: CanvasRenderingContext2D,
  rings: Array<Array<{ p: V3; n: V3 }>>,
  skipMask: number,
  tol: number,
  fillCol: string,
  shadeCol: string,
  ignoreBridges = false
): void {
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const m = r0.length;
    for (let i = 0; i < m - 1; i++) {
      const c00 = r0[i];
      const c10 = r0[i + 1];
      const c11 = r1[i + 1];
      const c01 = r1[i];

      const nAvg = nrm(add(add(add(c00.n, c10.n), c11.n), c01.n));
      const facing = nAvg.y * SE + nAvg.z * CE;
      if (facing < -0.14) continue;

      const midP = lerpV(lerpV(c00.p, c10.p, 0.5), lerpV(c01.p, c11.p, 0.5), 0.5);
      const qMid = project(midP);
      if (depthAt(qMid.x, qMid.y, skipMask, ignoreBridges) > qMid.depth + tol) continue;

      const q00 = project(c00.p);
      const q10 = project(c10.p);
      const q11 = project(c11.p);
      const q01 = project(c01.p);

      const nu = nAvg.x;
      const nv = nAvg.z * SE - nAvg.y * CE;
      const nw = nAvg.z * CE + nAvg.y * SE;
      const ndl = nu * LIGHT_CAM.u + nv * LIGHT_CAM.v + nw * LIGHT_CAM.w;
      const col = ndl < 0.1 ? shadeCol : fillCol;

      ctx.fillStyle = col;
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(q00.x, q00.y);
      ctx.lineTo(q10.x, q10.y);
      ctx.lineTo(q11.x, q11.y);
      ctx.lineTo(q01.x, q01.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
}

/**
 * Clean, calm, anatomically fitted Maliketh armor:
 *   - Scalloped deep-chest cuirass exposing the tucked white lumbar belly
 *   - Pelvis waist V-guard
 *   - Forearm gauntlets along elbow->wrist
 *   - Broad thigh armor along hip->stifle + diamond knee shield squarely on forward stifle +
 *     clean white furry hock + sleek ankle greave along vertical metatarsus (hock->paw)!
 */
function drawBodySurfaceArmor(
  ctx: CanvasRenderingContext2D,
  sdf: SdfRigSpec,
  sc: BuiltScene,
  hi: boolean
): void {
  if (sdf.armorStyle !== 'maliketh') return;
  const pal = sdf.palette;
  const { anat } = sc;
  const F = sc.K.F;
  const viewDir = V(0, SE, CE);

  const tubeRing = (c: V3, axis: V3, mid: V3, r: number, span: number) => {
    const e1 = nrm(add(mid, axis, -dot(mid, axis)), V(0, 1, 0));
    const e2 = cross(axis, e1);
    return (k: number) => {
      const a = k * span;
      const d = add(V(e1.x * Math.cos(a), e1.y * Math.cos(a), e1.z * Math.cos(a)), e2, Math.sin(a));
      return { p: add(c, d, r), n: d, t: axis };
    };
  };

  // Elliptical torso surface point matching our deep-ribcage / tucked-waist canine cross-section!
  const torsoPt = (t: number, ang: number) => {
    const sp = anat.spineSample(t);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    // ang = 0 is ventral (belly/sternum), ang = PI is dorsal (back/withers)
    const p = add(add(sp.c, sp.up, -ca * (sp.ry + 0.35)), sp.side, sa * (sp.rx + 0.35));
    const n = nrm(add(V(-sp.up.x * ca / sp.ry, -sp.up.y * ca / sp.ry, -sp.up.z * ca / sp.ry), sp.side, sa / sp.rx));
    return { p, n };
  };

  const cSegs = hi ? 36 : 24;
  const bodySkip = 1 << P_BODY;

  // ---- 1. Scalloped Deep-Chest Cuirass (Iconic Wavy Hem + Subtle Relief Wave, Exposes Tucked White Belly!) ----
  const cuirassRings: Array<Array<{ p: V3; n: V3 }>> = [];
  for (const ru of [0, 0.28, 0.56, 0.82, 1.0]) {
    const row: Array<{ p: V3; n: V3 }> = [];
    for (let i = 0; i <= cSegs; i++) {
      const ang = (i / cSegs) * TAU;
      const frontW = Math.max(0, Math.cos(ang));
      const scallop = Math.cos(ang * 6) * 0.048;
      const tLow = 0.50 + frontW * 0.11 + scallop;
      const tHigh = 1.05 + frontW * 0.24;
      row.push(torsoPt(mix(tLow, tHigh, ru), ang));
    }
    cuirassRings.push(row);
  }
  drawOccludedPatch(ctx, cuirassRings, bodySkip, 0.55, pal.armor, pal.armorShade, true);
  // Crisp wavy lower hem + subtle dark interior scallop line
  strokeOccludedCurve(ctx, cuirassRings[0], bodySkip, 0.55, pal.outline, 1.85, true, true);
  strokeOccludedCurve(ctx, cuirassRings[1], bodySkip, 0.55, pal.armorShade, 1.3, true, true);
  // Refined chest gold V-band + gold neck collar!
  strokeOccludedCurve(ctx, cuirassRings[2], bodySkip, 0.55, pal.gold, 1.05, true, true);
  strokeOccludedCurve(ctx, cuirassRings[4], bodySkip, 0.55, pal.outline, 1.85, true, true);
  strokeOccludedCurve(ctx, cuirassRings[4], bodySkip, 0.55, pal.gold, 1.25, true, true);

  // Cute tiny belly mark on exposed tucked white tummy
  const bellyPt = torsoPt(0.36, 0);
  const bFacing = bellyPt.n.y * SE + bellyPt.n.z * CE;
  const bQ = project(bellyPt.p);
  if (bFacing > 0.16 && depthAt(bQ.x, bQ.y, bodySkip, true) < bQ.depth + 0.55) {
    ctx.save();
    ctx.strokeStyle = '#A89A9E';
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bQ.x - 1.3, bQ.y - 0.35);
    ctx.quadraticCurveTo(bQ.x, bQ.y + 0.95, bQ.x + 1.3, bQ.y - 0.35);
    ctx.stroke();
    ctx.restore();
  }

  // ---- 2. Clean Pelvis Waist V-Guard ----
  const waistRings: Array<Array<{ p: V3; n: V3 }>> = [];
  for (const ru of [0, 0.5, 1.0]) {
    const row: Array<{ p: V3; n: V3 }> = [];
    for (let i = 0; i <= cSegs; i++) {
      const ang = (i / cSegs) * TAU;
      const vDip = Math.pow(Math.max(0, Math.cos(ang)), 1.5) * 0.12;
      row.push(torsoPt(mix(-0.02 - vDip, 0.18 - vDip * 0.2, ru), ang));
    }
    waistRings.push(row);
  }
  drawOccludedPatch(ctx, waistRings, bodySkip, 0.55, pal.armor, pal.armorShade, true);
  strokeOccludedCurve(ctx, waistRings[0], bodySkip, 0.55, pal.outline, 1.65, true, true);
  strokeOccludedCurve(ctx, waistRings[2], bodySkip, 0.55, pal.outline, 1.65, true, true);
  strokeOccludedCurve(ctx, waistRings[2], bodySkip, 0.55, pal.gold, 1.05, true, true);

  // ---- 3. Anatomical Forearm Bracers (Clean Dual Thin Gold Cuffs) ----
  for (const [li, fl] of [
    [0, anat.frontL],
    [1, anat.frontR],
  ] as Array<[number, CanineFrontLeg]>) {
    const legSkip = 1 << (P_LEGFL + li);
    const c = lerpV(fl.elbow, fl.wrist, 0.54);
    const ax = nrm(sub(fl.wrist, fl.elbow), V(0, -1, 0));
    const r = mix(fl.rElb, fl.rWri, 0.54) + 0.3;
    const hw = Math.min(4.7, len(sub(fl.wrist, fl.elbow)) * 0.35);
    const rf = tubeRing(c, ax, viewDir, r, 1.76);
    drawSurfaceBand(ctx, rf, hw, hi ? 14 : 10, legSkip, 0.55, pal.armor, pal.outline, 1.35);
    for (const off of [-hw * 0.65, hw * 0.68]) {
      const gRing: Array<{ p: V3; n: V3 }> = [];
      for (let k = -1; k <= 1.001; k += 0.2) {
        const s = rf(k);
        gRing.push({ p: add(s.p, s.t, off), n: s.n });
      }
      strokeOccludedCurve(ctx, gRing, legSkip, 0.55, pal.gold, 0.95, false, true);
    }
  }

  // ---- 4. Anatomical Hind-Leg Armor: Muscular Thigh Wrap + Stifle Diamond Shield + Metatarsus Ankle Greave! ----
  for (const [li, hl] of [
    [2, anat.hindL],
    [3, anat.hindR],
  ] as Array<[number, CanineHindLeg]>) {
    const legSkip = 1 << (P_LEGFL + li);
    const side = hl.side;

    // Broad muscular thigh wrap on Femur (`hip -> stifle`)
    const thighVec = sub(hl.stifle, hl.hip);
    const thighAx = nrm(thighVec, V(0, -1, 0));
    const thighC = lerpV(hl.hip, hl.stifle, 0.52);
    const thighR = mix(hl.rHip, hl.rStifle, 0.52) + 0.3;
    const thighHW = Math.min(5.2, len(thighVec) * 0.38);
    const rfThigh = tubeRing(thighC, thighAx, viewDir, thighR, 1.78);
    drawSurfaceBand(ctx, rfThigh, thighHW, hi ? 14 : 10, legSkip, 0.55, pal.armor, pal.outline, 1.35);
    const gThigh: Array<{ p: V3; n: V3 }> = [];
    for (let k = -1; k <= 1.001; k += 0.2) {
      const s = rfThigh(k);
      gThigh.push({ p: add(s.p, s.t, thighHW * 0.62), n: s.n });
    }
    strokeOccludedCurve(ctx, gThigh, legSkip, 0.55, pal.gold, 1.05, false, true);

    // Iconic Gold-Bordered Diamond Knee Plate squarely on the forward Stifle (Knee)!
    const kneeOut = nrm(
      add(F.dir(V(side * 0.62, 0.08, 0.78)), thighAx, -dot(F.dir(V(side * 0.62, 0.08, 0.78)), thighAx)),
      anat.torsoFrame.z
    );
    const kneeSide = nrm(cross(thighAx, kneeOut), anat.torsoFrame.x);
    const kCenter = add(hl.stifle, kneeOut, hl.rStifle + 0.48);
    const kProj = project(kCenter);
    const kFacing = kneeOut.y * SE + kneeOut.z * CE;
    if (kFacing > 0.05 && depthAt(kProj.x, kProj.y, legSkip, true) < kProj.depth + 0.95) {
      const pts = [
        project(add(kCenter, thighAx, -3.9)),
        project(add(kCenter, kneeSide, 3.4)),
        project(add(kCenter, thighAx, 3.9)),
        project(add(kCenter, kneeSide, -3.4)),
      ];
      ctx.save();
      traceSmoothPoly(ctx, pts, true);
      ctx.fillStyle = pal.armor;
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = pal.outline;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.35;
      ctx.stroke();
      ctx.restore();
    }

    // Sleek lower shin/ankle greave on vertical Metatarsus (`hock -> paw`), leaving a clean white furry wolf hock above!
    const metaVec = sub(hl.paw, hl.hock);
    const metaAx = nrm(metaVec, V(0, -1, 0));
    const metaC = lerpV(hl.hock, hl.paw, 0.52);
    const metaR = mix(hl.rHock, hl.rAnkle, 0.52) + 0.28;
    const metaHW = Math.min(2.6, len(metaVec) * 0.28);
    const rfMeta = tubeRing(metaC, metaAx, viewDir, metaR, 1.76);
    drawSurfaceBand(ctx, rfMeta, metaHW, hi ? 12 : 8, legSkip, 0.55, pal.armor, pal.outline, 1.3);
    const gMeta: Array<{ p: V3; n: V3 }> = [];
    for (let k = -1; k <= 1.001; k += 0.2) {
      const s = rfMeta(k);
      gMeta.push({ p: add(s.p, s.t, metaHW * 0.55), n: s.n });
    }
    strokeOccludedCurve(ctx, gMeta, legSkip, 0.55, pal.gold, 1.0, false, true);
  }

  // ---- 5. Tail Tie-Ring ----
  const tn = sc.tailPts.length - 1;
  if (sdf.tail.style === 'tied-plume' && tn >= 4) {
    const idxF = clamp(sdf.tail.bandAt * tn, 1, tn - 1);
    const i0 = Math.floor(idxF);
    const c = lerpV(sc.tailPts[i0], sc.tailPts[Math.min(tn, i0 + 1)], idxF - i0);
    const ax = nrm(sub(sc.tailPts[Math.min(tn, i0 + 1)], sc.tailPts[Math.max(0, i0 - 1)]), V(0, 1, 0));
    const r = sc.tailR(sdf.tail.bandAt) + 0.55;
    const rf = tubeRing(c, ax, viewDir, r, 1.85);
    const tailSkip = 1 << P_TAIL;
    drawSurfaceBand(ctx, rf, 1.8, 12, tailSkip, 0.8, pal.armor, pal.outline, 1.45);
    const gMid: Array<{ p: V3; n: V3 }> = [];
    for (let k = -1; k <= 1.001; k += 0.2) {
      const s = rf(k);
      gMid.push({ p: s.p, n: s.n });
    }
    strokeOccludedCurve(ctx, gMid, tailSkip, 0.8, pal.gold, 1.25, false, true);
  }
}

/**
 * Maliketh's Iconic Sharp-Peaked Wolf-Knight V-Hood Helmet extending right over the elongated wolf snout:
 *   - Tall sharp central gothic crown peak
 *   - Long pointed V-visor sweeping cleanly forward along the wolf snout bridge right above the nose
 *   - ONLY two clean gold lines (V-visor lower border + center ridge) + cute gold brow dots + cheek guards!
 */
function drawMalikethWolfHelm(
  ctx: CanvasRenderingContext2D,
  sdf: SdfRigSpec,
  sc: BuiltScene,
  hi: boolean
): void {
  if (sdf.armorStyle !== 'maliketh') return;
  const pal = sdf.palette;
  const { anat } = sc;
  const axH = anat.headUnit;
  const headFacing = axH.z.y * SE + axH.z.z * CE;
  if (headFacing < -0.45) return;

  const S = sdf.skull;
  const skullSkip = 1 << P_SKULL;

  const hoodPt = (az: number, el: number, extraR = 0.9) => {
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

    // Long pointed wolf-knight V-visor extending forward right along the elongated wolf snout bridge!
    const snoutBridge = Math.exp(-az * az * 3.0) * smooth(el, -0.34, 0.14) * (1 - smooth(el, 0.28, 1.02));
    lz += snoutBridge * 13.0;
    ly -= snoutBridge * 1.4;
    // Crisp sculpted gothic brow wing flares above temples
    const browWing = Math.exp(-Math.pow((Math.abs(az) - 0.76) / 0.24, 2)) * (1 - smooth(Math.abs(el - 0.22), 0.12, 0.5));
    lx += Math.sign(az || 1) * browWing * 2.6;
    lz += browWing * 1.8;
    // Tall sharp central gothic crown peak!
    const crownPeak = Math.exp(-az * az * 6.0) * smooth(el, 0.42, 1.28);
    ly += crownPeak * 6.4;
    lz += crownPeak * 2.2;

    const nx = lx / (rx * rx);
    const ny = ly / (ry * ry);
    const nz = lz / (rz * rz);
    const nW = nrm(add(add(V(axH.x.x * nx, axH.x.y * nx, axH.x.z * nx), axH.y, ny), axH.z, nz));
    return { p: anat.hp(lx, ly, lz), n: nW };
  };

  const hSegs = hi ? 30 : 22;
  const helmRings: Array<Array<{ p: V3; n: V3 }>> = [];
  const rimEl = (az: number) => {
    const a = Math.abs(az);
    if (a < 0.78) {
      const u = a / 0.78;
      // Crisp V-dip over nose rising sharply to brow wing!
      return mix(-0.14, 0.22, Math.pow(u, 0.78));
    }
    const u = Math.min(1, (a - 0.78) / (1.72 - 0.78));
    return mix(0.22, 0.64, u * u);
  };
  for (const ru of [0, 0.34, 0.68, 0.98]) {
    const row: Array<{ p: V3; n: V3 }> = [];
    for (let i = 0; i <= hSegs; i++) {
      const az = mix(-1.72, 1.72, i / hSegs);
      row.push(hoodPt(az, mix(rimEl(az), PI * 0.47, ru), 0.92));
    }
    helmRings.push(row);
  }

  drawOccludedPatch(ctx, helmRings, skullSkip, 0.7, pal.armor, pal.armorShade, true);

  // Seamlessly connected pointed Cheek Guards descending directly from the brow-wing rim (ZERO gap!)
  for (const s of [1, -1]) {
    const cgVerts = [
      hoodPt(s * 0.62, rimEl(0.62) + 0.04, 0.98),
      hoodPt(s * 0.94, rimEl(0.94) + 0.04, 0.98),
      hoodPt(s * 0.80, -0.50, 0.98),
    ];
    const nAvg = nrm(add(add(cgVerts[0].n, cgVerts[1].n), cgVerts[2].n));
    const facing = nAvg.y * SE + nAvg.z * CE;
    const qMid = project(lerpV(cgVerts[0].p, cgVerts[2].p, 0.5));
    if (facing > 0.06 && depthAt(qMid.x, qMid.y, skullSkip, true) < qMid.depth + 1.1) {
      const qs = cgVerts.map((v) => project(v.p));
      ctx.save();
      traceSmoothPoly(ctx, qs, true);
      ctx.fillStyle = pal.armor;
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = pal.outline;
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Clean outer dark rim + signature gold V-visor trim drawn ON TOP so visor & cheek-guards unite cleanly!
  strokeOccludedCurve(ctx, helmRings[0], skullSkip, 0.95, pal.outline, 2.35, false, true);
  strokeOccludedCurve(ctx, helmRings[0], skullSkip, 0.95, pal.gold, 1.45, false, true);

  // Single crisp gold center crest line from snout tip up over the sharp gothic crown peak!
  const crestPts: Array<{ p: V3; n: V3 }> = [];
  for (let i = 0; i <= 12; i++) {
    crestPts.push(hoodPt(0, mix(-0.14, 1.32, i / 12), 1.22));
  }
  strokeOccludedCurve(ctx, crestPts, skullSkip, 0.95, pal.gold, 1.4, false, true);

  // Cute subtle golden eyebrow dots on front view
  for (const s of [1, -1]) {
    const dp = hoodPt(s * 0.24, 0.16, 1.22);
    const dq = project(dp.p);
    const f = dp.n.y * SE + dp.n.z * CE;
    if (f > 0.2 && depthAt(dq.x, dq.y, skullSkip, true) < dq.depth + 1.0) {
      ctx.save();
      ctx.fillStyle = pal.gold;
      ctx.beginPath();
      ctx.ellipse(dq.x, dq.y, 1.65, 1.0, s * 0.22, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
}

// ==================== True 3D Wolf Muzzle & Hinged-Jaw Face ====================

function drawSdfFace(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  sdf: SdfRigSpec,
  sc: BuiltScene,
  stateTag: Rig3DStateTag
): void {
  const pal = sdf.palette;
  const { anat } = sc;
  const headFwd = anat.headUnit.z;
  const headFacing = headFwd.y * SE + headFwd.z * CE;
  const skullSkip = 1 << P_SKULL;

  if (sdf.snout && headFacing > -0.22) {
    const nPos = anat.hp(sdf.snout.nosePos[0], sdf.snout.nosePos[1], sdf.snout.nosePos[2]);
    const nq = project(nPos);
    const vis = smooth(headFacing, -0.22, 0.18);
    if (vis > 0.05 && depthAt(nq.x, nq.y, skullSkip, true) < nq.depth + 2.8) {
      ctx.save();
      ctx.globalAlpha *= vis;
      ctx.fillStyle = sdf.snout.noseColor ?? pal.outline;
      // Cute rounded-triangle canine nose!
      const nr = sdf.snout.noseRadius;
      ctx.beginPath();
      ctx.moveTo(nq.x - nr * 1.12, nq.y - nr * 0.35);
      ctx.quadraticCurveTo(nq.x, nq.y - nr * 0.82, nq.x + nr * 1.12, nq.y - nr * 0.35);
      ctx.quadraticCurveTo(nq.x + nr * 0.85, nq.y + nr * 0.55, nq.x, nq.y + nr * 0.88);
      ctx.quadraticCurveTo(nq.x - nr * 0.85, nq.y + nr * 0.55, nq.x - nr * 1.12, nq.y - nr * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const rawMo = clamp(pose.mouth?.open || 0, 0, 1.15);
    const happy = clamp(pose.eyes?.happy || 0, 0, 1);
    const purr = clamp(pose.fx?.purr || 0, 0, 1);
    const hearts = clamp(pose.fx?.hearts || 0, 0, 1);
    const meowFx = clamp(pose.fx?.meow || 0, 0, 1);
    const isRestClosed =
      stateTag === 'sleep' || stateTag === 'lieDown' || stateTag === 'roll' || stateTag === 'spinFall';
    const joySignal = clamp(Math.max(happy, purr * 0.94, hearts * 0.94), 0, 1);
    const isHowl = meowFx > 0.08 || (stateTag === 'meow' && joySignal < 0.25);
    const mo = isRestClosed && rawMo < 0.35 && meowFx <= 0.05
      ? 0
      : isHowl
        ? clamp(Math.max(rawMo, meowFx * 0.92), 0, 1.05)
        : clamp(Math.max(rawMo, smooth(joySignal, 0.22, 0.72) * 0.54), 0, 1.0);
    const tongueDesire = isRestClosed || isHowl
      ? 0
      : clamp(
          Math.max(
            smooth(Math.max(joySignal, stateTag === 'purr360' ? 0.78 : 0), 0.28, 0.76) * 0.96,
            smooth(rawMo, 0.24, 0.72) * 0.84
          ),
          0,
          1
        );
    const tongueExt = clamp(tongueDesire * smooth(mo, 0.18, 0.48), 0, 1);
    const fangFac = isHowl ? smooth(mo, 0.22, 0.62) : smooth(mo, 0.38, 0.86) * 0.42;
    const sPos = sdf.snout.pos;
    const sRad = sdf.snout.radius;

    // Project cleanly underneath the protruding wolf nose & inside the hinged lower jaw gap!
    const mouth3D = (u: number, v: number, zExtra = 0.45) => {
      const nx = u / Math.max(1, sRad[0]);
      const ny = (v + 0.8) / Math.max(1, sRad[1]);
      const rad2 = nx * nx + ny * ny;
      const lz = sRad[2] * 0.74 * Math.sqrt(Math.max(0.14, 1 - Math.min(0.86, rad2 * 0.84))) + zExtra;
      return project(anat.hp(sPos[0] + u, sPos[1] - sRad[1] * 0.45 - mo * 0.8 + v, sPos[2] + lz));
    };

    const mCenter = mouth3D(0, -1.0);
    const mVis = smooth(headFacing, -0.12, 0.22);

    if (mVis > 0.05 && depthAt(mCenter.x, mCenter.y, skullSkip, true) < mCenter.depth + 3.0) {
      ctx.save();
      ctx.globalAlpha *= mVis;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (mo > 0.04) {
        // Real open canine maw seated inside the hinged upper-muzzle / lower-jaw gap!
        const cav = smooth(mo, 0.04, 0.92);
        const mw = mix(2.8, 7.2, Math.sqrt(cav));
        const mhTop = mix(0.45, 1.55, cav);
        const mhBot = mix(0.95, 9.2, cav);
        const segs = 24;
        const rimPts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < segs; i++) {
          const a = (i / segs) * TAU;
          const s = Math.sin(a);
          const u = Math.cos(a) * mw * (s < 0 ? 0.88 : 1.0);
          const v = (s > 0 ? s * mhTop : s * mhBot) + 0.5;
          rimPts.push(mouth3D(u, v, 0.45));
        }
        traceSmoothPoly(ctx, rimPts, true);
        ctx.fillStyle = pal.mouth;
        ctx.fill();

        // Inner tongue base smoothly expanding into a curved drooping tongue over the lower lip!
        if (mo > 0.10) {
          const tVis = smooth(mo, 0.10, 0.34);
          const tW = mw * mix(0.48, 0.62, tongueExt) * tVis;
          const tTop = mix(-mhBot * 0.22, -mhBot * 0.10, tongueExt);
          const tBot = -mhBot * mix(0.76, 0.88, tongueExt) - 4.4 * tongueExt;
          const tPts: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < 18; i++) {
            const a = (i / 18) * TAU;
            const ca = Math.cos(a);
            const sa = Math.sin(a);
            const u = ca * tW * (sa < 0 ? mix(0.92, 0.82, -sa) : 0.96);
            const v = sa > 0 ? mix(tTop, (tTop + tBot) * 0.45, 1 - sa) : mix((tTop + tBot) * 0.45, tBot, -sa);
            tPts.push(mouth3D(u, v, 0.55 + 0.45 * tongueExt * Math.max(0, -sa)));
          }
          traceSmoothPoly(ctx, tPts, true);
          ctx.fillStyle = pal.tongue;
          ctx.fill();
          if (tongueExt > 0.18) {
            ctx.strokeStyle = pal.outline;
            ctx.lineWidth = 1.25 * smooth(tongueExt, 0.18, 0.55);
            ctx.stroke();
            const g0 = mouth3D(0, mix(tTop, tBot, 0.18), 0.72);
            const g1 = mouth3D(0, mix(tTop, tBot, 0.76), 0.85);
            ctx.strokeStyle = 'rgba(165, 58, 82, 0.42)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(g0.x, g0.y);
            ctx.lineTo(g1.x, g1.y);
            ctx.stroke();
          }
        }

        if (fangFac > 0.06) {
          ctx.fillStyle = '#FFFFFF';
          for (const s of [1, -1]) {
            // Upper wolf fangs scaled smoothly
            const f0 = mouth3D(s * mw * 0.64, mhTop * 0.42, 0.6);
            const f1 = mouth3D(s * mw * 0.28, mhTop * 0.62, 0.6);
            const f2 = mouth3D(s * mw * 0.46, mix(mhTop * 0.35, -mhBot * 0.32, fangFac), 0.6);
            ctx.beginPath();
            ctx.moveTo(f0.x, f0.y);
            ctx.lineTo(f1.x, f1.y);
            ctx.lineTo(f2.x, f2.y);
            ctx.closePath();
            ctx.fill();
            if (isHowl && fangFac > 0.22) {
              const lf0 = mouth3D(s * mw * 0.48, -mhBot * 0.82, 0.6);
              const lf1 = mouth3D(s * mw * 0.22, -mhBot * 0.88, 0.6);
              const lf2 = mouth3D(s * mw * 0.35, mix(-mhBot * 0.8, -mhBot * 0.44, fangFac), 0.6);
              ctx.beginPath();
              ctx.moveTo(lf0.x, lf0.y);
              ctx.lineTo(lf1.x, lf1.y);
              ctx.lineTo(lf2.x, lf2.y);
              ctx.closePath();
              ctx.fill();
            }
          }
        }

        traceSmoothPoly(ctx, rimPts, true);
        ctx.strokeStyle = pal.outline;
        ctx.lineWidth = 1.55;
        ctx.stroke();
      }

      // Continuous upper philtrum & `ω` lip line (smoothly lifts as mouth opens -> ZERO jump!)
      const lipPart = smooth(mo, 0.04, 0.52);
      const spread = mix(1.0, 1.18, lipPart);
      const lift = lipPart * 0.95 + happy * 0.5;
      const mL = mouth3D(4.4 * spread, 0.5 + lift);
      const mCL = mouth3D(2.2 * spread, mix(-2.0, -0.35, lipPart) + lift * 0.35);
      const mM = mouth3D(0.0, 0.25 + lift * 0.55);
      const mCR = mouth3D(-2.2 * spread, mix(-2.0, -0.35, lipPart) + lift * 0.35);
      const mR = mouth3D(-4.4 * spread, 0.5 + lift);
      ctx.strokeStyle = pal.outline;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(nq.x, nq.y + sdf.snout.noseRadius * 0.72);
      ctx.lineTo(mM.x, mM.y);
      ctx.moveTo(mL.x, mL.y);
      ctx.quadraticCurveTo(mCL.x, mCL.y, mM.x, mM.y);
      ctx.quadraticCurveTo(mCR.x, mCR.y, mR.x, mR.y);
      ctx.stroke();
      ctx.restore();
    }

    // Rosy pink anime blush ticks (`///`) right beneath the V-visor on the white cheeks!
    if (headFacing > 0.08) {
      const bVis = smooth(headFacing, 0.08, 0.32) * mix(0.62, 0.92, happy);
      ctx.save();
      ctx.globalAlpha *= bVis;
      ctx.strokeStyle = pal.blush;
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      for (const s of [1, -1]) {
        const bp = anat.hp(s * 9.8, -2.4, 17.5);
        const bq = project(bp);
        if (depthAt(bq.x, bq.y, skullSkip, true) < bq.depth + 2.8) {
          for (const dx of [-1.6, 0, 1.6]) {
            ctx.beginPath();
            ctx.moveTo(bq.x + dx - 0.5, bq.y + 1.1);
            ctx.lineTo(bq.x + dx + 0.5, bq.y - 1.1);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }

  // Dizzy golden spirals peeking below V-visor on spinFall
  const dizzy = clamp(pose.eyes?.dizzy || 0, 0, 1);
  if (dizzy > 0.3 && headFacing > 0.05) {
    const vis = smooth(headFacing, 0.05, 0.3) * dizzy;
    ctx.save();
    ctx.globalAlpha *= vis;
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    for (const s of [1, -1]) {
      const ep = anat.hp(s * 8.4, 0.5, 19.5);
      const eq = project(ep);
      if (depthAt(eq.x, eq.y, skullSkip, true) < eq.depth + 3.0) {
        ctx.beginPath();
        for (let i = 0; i <= 26; i++) {
          const t = i / 26;
          const a = t * TAU * 2 + (pose.eyes.phase || 0) * s;
          const r = 4.2 * (0.1 + 0.9 * t);
          const x = eq.x + Math.cos(a) * r * s;
          const y = eq.y + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Golden Forehead Loading Spinner
  const sp = pose.spinner;
  const spAlpha = clamp(sp?.alpha || 0, 0, 1) * smooth(headFacing, -0.3, 0.15);
  if (spAlpha > 0.02) {
    const cPt = anat.hp(0, sdf.skull[1] * 0.62, sdf.skull[2] * 1.15);
    const cq = project(cPt);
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

// ==================== Exact CatRig Internal Rim Separation Lines ====================

function drawSdfRims(ctx: CanvasRenderingContext2D, px: number, rimColor: string): void {
  const base = Math.max(1.15, 1.35 / Math.max(px, 0.5));
  ctx.fillStyle = rimColor;
  ctx.beginPath();

  for (const ch of chains) {
    if (!ch.rim) continue;
    const t = ch.rim;
    const me = 1 << ch.part;
    const g0 = t === 2 ? 0.9 : 0.7;
    const g1 = t === 2 ? 5.2 : 3.8;
    const box = boxOfMask(me);
    const loops = traceIso(field[ch.part], 0, 3, box);

    for (const p of loops) {
      const m = p.length / 2;
      let r = new Float32Array(m);
      const nx = new Float32Array(m);
      const ny = new Float32Array(m);
      let any = false;

      for (let i = 0; i < m; i++) {
        const a = (i - 2 + m) % m;
        const b = (i + 2) % m;
        const dx = p[b * 2] - p[a * 2];
        const dy = p[b * 2 + 1] - p[a * 2 + 1];
        const l = Math.hypot(dx, dy) || 1;
        nx[i] = dy / l;
        ny[i] = -dx / l;

        const u = p[i * 2];
        const v = p[i * 2 + 1];
        let w = 0;
        let ws = 0;
        for (let k = ch.a; k <= ch.b; k++) {
          const x = u - cu[k];
          const y = v - cv[k];
          const z = Math.sqrt(x * x + y * y) - rad[k];
          if (z > 12) continue;
          const g = z > 0 ? Math.exp(-z / 1.5) : 1;
          w += g * (cw[k] + gu[k] * x + gv[k] * y);
          ws += g;
        }
        if (ws < 1e-9) continue;
        w /= ws;

        const d = depthAt(u + nx[i] * 0.6, v + ny[i] * 0.6, me);
        const deep =
          -furSum[
            clamp(Math.round((v - gy) / gs), 0, gh - 1) * gw + clamp(Math.round((u - gx) / gs), 0, gw - 1)
          ];
        if (d > -1e8 && d < w + 0.4) {
          r[i] = smooth(w - d, g0, g1) * smooth(deep, 0.8, 2.6);
          if (r[i] > 0) any = true;
        }
      }
      if (!any) continue;

      const span = Math.max(1, Math.round(2.4 / gs));
      const morph = (pick: (a: number, b: number) => number) => {
        const o = new Float32Array(m);
        for (let i = 0; i < m; i++) {
          let z = r[i];
          for (let k = -span; k <= span; k++) z = pick(z, r[(i + k + m) % m]);
          o[i] = z;
        }
        r = o;
      };
      morph(Math.max);
      morph(Math.min);
      morph(Math.min);
      morph(Math.max);
      for (let z = 0; z < 2; z++) {
        const o = new Float32Array(m);
        for (let i = 0; i < m; i++) {
          let c = 0;
          for (let k = -span; k <= span; k++) c += r[(i + k + m) % m];
          o[i] = c / (2 * span + 1);
        }
        r = o;
      }

      let s = 0;
      while (s < m && r[s] > 0.04) s++;
      if (s === m) s = 0;
      for (let i = 0; i < m; ) {
        if (r[(s + i) % m] <= 0.04) {
          i++;
          continue;
        }
        let e = i;
        let Llen = 0;
        let top = 0;
        while (e < m && r[(s + e) % m] > 0.04) {
          const a = (s + e) % m;
          const b = (a + 1) % m;
          Llen += Math.hypot(p[b * 2] - p[a * 2], p[b * 2 + 1] - p[a * 2 + 1]);
          top = Math.max(top, r[a]);
          e++;
        }
        if (Llen > 8 && top > 0.4) {
          for (let k = i; k < e; k++) {
            const a = (s + k) % m;
            if (k === i) ctx.moveTo(p[a * 2], p[a * 2 + 1]);
            else ctx.lineTo(p[a * 2], p[a * 2 + 1]);
          }
          for (let k = e - 1; k >= i; k--) {
            const a = (s + k) % m;
            const q = r[a] * base;
            ctx.lineTo(p[a * 2] - nx[a] * q, p[a * 2 + 1] - ny[a] * q);
          }
          ctx.closePath();
        }
        i = e;
      }
    }
  }
  ctx.fill();
}

/** True Canine Anatomical Skeleton Debug Overlay (`Show bones`): scapula->shoulder->elbow->wrist AND hip->stifle->hock->paw! */
function drawCanineBones(
  ctx: CanvasRenderingContext2D,
  anat: CanineAnatomy,
  tailPts: V3[],
  weapon: WeaponRenderFrame,
  scale: number
): void {
  const px = 1 / Math.max(0.25, scale);
  const line = (list: V3[], col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.1, 1.4 * px);
    ctx.beginPath();
    list.forEach((p, i) => {
      const q = project(p);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.stroke();
    ctx.fillStyle = '#fff';
    list.forEach((p) => {
      const q = project(p);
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
  // Left limbs (cyan): true 4-segment forelimb & digitigrade Z-hindlimb!
  line([anat.withers, anat.frontL.scapula, anat.frontL.shoulder, anat.frontL.elbow, anat.frontL.wrist, anat.frontL.toe], '#33b5e5');
  line([anat.pelvis, anat.hindL.hip, anat.hindL.stifle, anat.hindL.hock, anat.hindL.paw, anat.hindL.toe], '#33b5e5');
  // Right limbs (coral)
  line([anat.withers, anat.frontR.scapula, anat.frontR.shoulder, anat.frontR.elbow, anat.frontR.wrist, anat.frontR.toe], '#ff5d73');
  line([anat.pelvis, anat.hindR.hip, anat.hindR.stifle, anat.hindR.hock, anat.hindR.paw, anat.hindR.toe], '#ff5d73');
  // Tail
  line([anat.pelvis, ...tailPts], '#b07cff');
  // Spine -> Withers -> Diagonal Neck -> Occiput -> Skull -> Elongated Snout
  line([anat.pelvis, anat.lumbar, anat.chest, anat.neckMid, anat.occiput, anat.head, anat.hp(0, -1, 27)], '#EAB73C');
  if (weapon.visible) {
    line(
      [add(weapon.o, weapon.y, -13 * weapon.sc), weapon.o, add(weapon.o, weapon.y, 33 * weapon.sc)],
      '#d92638'
    );
  }
  ctx.restore();
}

// ==================== Main Unified Entry Point ====================

export interface SdfDrawOptions {
  x?: number;
  y?: number;
  scale?: number;
  clip?: string;
  phase?: number;
  shadow?: boolean;
  outline?: boolean;
  rim?: boolean;
  fx?: boolean;
  debug?: boolean;
  view?: [number, number, number, number];
}

export interface SdfExternalFxHooks {
  drawCatFx?: (ctx: CanvasRenderingContext2D, pose: CatPoseData, o: Record<string, unknown>, sk: CatSkeleton) => void;
  drawSlash?: (
    ctx: CanvasRenderingContext2D,
    center: V3,
    yaw: number,
    strength: number,
    isBoth: boolean,
    primary: string,
    secondary: string,
    accent: string
  ) => void;
  drawSpeech?: (
    ctx: CanvasRenderingContext2D,
    headPos: V3,
    headFwdX: number,
    word: string,
    strength: number,
    loud: number,
    boil: number,
    view?: [number, number, number, number]
  ) => void;
}

export function drawSdfRigAnimal(
  ctx: CanvasRenderingContext2D,
  model: Rig3DModelSpec,
  sdf: SdfRigSpec,
  pose: CatPoseData,
  stateTag: Rig3DStateTag,
  opts: SdfDrawOptions,
  solveSkeleton: (p: CatPoseData) => CatSkeleton,
  hooks: SdfExternalFxHooks = {}
): CatSkeleton {
  const userScale = opts.scale ?? 1;
  const scale = userScale * (sdf.scale ?? model.skeleton.scale ?? 1);
  let px = scale;
  if (ctx.getTransform) {
    const m = ctx.getTransform();
    px *= Math.hypot(m.a, m.b) || 1;
  }
  const hi = px > 2.6;
  const step = hi ? 1 : 2;
  const sk = solveSkeleton(pose);
  const swayPhase =
    (pose.tail?.phase || 0) * 1.4 + ((opts.phase ?? pose.fx?.phase) || 0) * TAU + (pose.root.yaw || 0) * 0.5;

  const pal = sdf.palette;
  const outlineW = model.skeleton.outlineWidth ?? 2.0;
  const stickerW = model.skeleton.stickerWidth ?? 3.0;
  const padColor = sdf.legs.pawPadColor ?? pal.blush;

  const sc = buildScene(sk, pose, sdf, stateTag, swayPhase, hi);

  ctx.save();
  ctx.translate(opts.x || 0, opts.y || 0);
  ctx.scale(scale, scale);

  // Pass 1: Soft analytical 3D projected floor shadow
  if (opts.shadow !== false) {
    drawSdfShadow(ctx, pose, sc, hi);
  }

  // Pass 2: Back FX
  if (opts.fx !== false && hooks.drawCatFx) {
    hooks.drawCatFx(ctx, pose, { layer: 'back' }, sk);
  }

  // Pass 3: Core anatomical canine SDF grid
  computeSupports(step);
  skinCoreBody(px, step, pose, sc);
  const furLoops = traceIso(furSum, 0, 1);

  // Pass 4: ONE Unified `#F6F6F3` Paper-Sticker Halo wrapping the entire connected silhouette!
  if (opts.outline !== false) {
    ctx.fillStyle = pal.sticker;
    traceCurves(ctx, traceIso(furSum, outlineW + stickerW, 5));
    ctx.fill();
    drawUnifiedStickerHalos(ctx, sc, pal.sticker, (outlineW + stickerW) * 2);
  }

  // Pass 5: BACK-LAYER accessories behind body/mane
  if (sc.weapon.visible && sc.weapon.behindBody) {
    drawBlackBlade(ctx, sc.weapon, pal, outlineW);
  }
  drawSashLayer(ctx, sc.sashSegs, true, pal, outlineW);
  for (const ear of sc.ears) {
    if (ear.behindHead) drawEar(ctx, ear, pal, outlineW);
  }

  // ==================== PASS 6: 100% SEAMLESSLY CONNECTED WHITE FUR UNION ====================
  const backMane = sc.maneLobes.filter((l) => l.behindBody);
  const frontMane = sc.maneLobes.filter((l) => !l.behindBody);
  const visiblePaws = sc.paws.filter((p) => !p.occluded).sort((a, b) => a.depth - b.depth);

  // 6a. ALL dark outer comic ink contours FIRST (underneath!)
  ctx.save();
  ctx.fillStyle = pal.outline;
  ctx.strokeStyle = pal.outline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = outlineW * 2.05;

  traceCurves(ctx, traceIso(furSum, outlineW, 2));
  ctx.fill();
  for (const lb of backMane) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
    ctx.stroke();
  }
  for (const lb of sc.tailLobes) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
    ctx.stroke();
  }
  for (const paw of visiblePaws) {
    tracePawShape(ctx, paw, outlineW);
    ctx.fill();
  }
  ctx.restore();

  // 6b. ALL creamy-white fur fills ON TOP (erases EVERY internal seam between head, mane, torso, legs, paws & tail!)
  ctx.fillStyle = pal.fur;
  for (const lb of backMane) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
  }
  ctx.fillStyle = pal.furShade;
  for (const lb of backMane) {
    ctx.save();
    traceOrganicPlume(ctx, lb.pts);
    ctx.clip();
    traceOrganicPlume(ctx, lb.shadePts);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = pal.fur;
  for (const lb of sc.tailLobes) {
    traceOrganicPlume(ctx, lb.pts);
    ctx.fill();
  }
  ctx.fillStyle = pal.furShade;
  for (const lb of sc.tailLobes) {
    ctx.save();
    traceOrganicPlume(ctx, lb.pts);
    ctx.clip();
    traceOrganicPlume(ctx, lb.shadePts);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = pal.fur;
  traceCurves(ctx, furLoops);
  ctx.fill();
  for (const paw of visiblePaws) {
    tracePawShape(ctx, paw, 0);
    ctx.fill();
  }

  // Warm dusty-rose cel shading + clean faithful Maliketh armor clipped strictly inside core body!
  ctx.save();
  traceCurves(ctx, furLoops);
  ctx.clip();
  drawFurCelShadow(ctx, pal.furShade);
  drawBodySurfaceArmor(ctx, sdf, sc, hi);
  ctx.restore();

  // Pass 7: Crisp internal CatRig rim separation lines (ONLY where a foreground limb/head/tail genuinely overlaps!)
  if (opts.rim !== false) {
    drawSdfRims(ctx, px, pal.rim);
  }

  // Pass 8: Interior paw details (asymmetric dark right gauntlet, left crimson Rune dot, pink paw pads & dark claws!)
  for (const paw of visiblePaws) {
    drawPawDetails(ctx, paw, pal, padColor);
  }

  // Pass 9: Sharp-Peaked Wolf-Knight V-Hood Helmet + Cheek Guards + True 3D Canine Muzzle & Hinged-Jaw Face
  drawMalikethWolfHelm(ctx, sdf, sc, hi);
  drawSdfFace(ctx, pose, sdf, sc, stateTag);

  // Pass 10: FRONT-LAYER accessories (front ears, back-view unified cloud mane, front back-arch sash, front sword)
  for (const ear of sc.ears) {
    if (!ear.behindHead) drawEar(ctx, ear, pal, outlineW);
  }
  if (frontMane.length > 0) {
    drawUnifiedFurCloud(ctx, frontMane, pal, outlineW);
  }
  drawSashLayer(ctx, sc.sashSegs, false, pal, outlineW);
  if (sc.weapon.visible && !sc.weapon.behindBody) {
    drawBlackBlade(ctx, sc.weapon, pal, outlineW);
  }

  // Pass 11: Front FX (Destined Death slash VFX, custom AWOO!/WOOF hand-drawn comic bubble, hearts/zzz/stars)
  if (opts.fx !== false) {
    const fx = pose.fx || ({} as CatPoseData['fx']);
    const impL = fx.impactL || 0;
    const impR = fx.impactR || 0;
    const isAttackState = stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth';
    const slashPower = Math.max(impL, impR, isAttackState ? 0.55 : 0);

    if (
      model.fxTheme?.style === 'destined-death' &&
      slashPower > 0.05 &&
      sc.weapon.strikePoint &&
      hooks.drawSlash
    ) {
      hooks.drawSlash(
        ctx,
        sc.weapon.strikePoint,
        pose.root.yaw || 0,
        slashPower,
        stateTag === 'pawBoth' || (impL > 0.05 && impR > 0.05),
        model.fxTheme.primary ?? '#D92638',
        model.fxTheme.secondary ?? '#1A1216',
        model.fxTheme.accent ?? '#E8BE42'
      );
    }

    const customSpeech = model.face?.speech;
    const viewLocal: [number, number, number, number] | undefined = opts.view
      ? [
          (opts.view[0] - (opts.x || 0)) / scale,
          (opts.view[1] - (opts.y || 0)) / scale,
          (opts.view[2] - (opts.x || 0)) / scale,
          (opts.view[3] - (opts.y || 0)) / scale,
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
        sc.anat.head,
        sk.headAxes.z.x,
        word,
        clamp(fx.meow, 0, 1),
        loud,
        fx.boil || 0,
        viewLocal
      );
    }
  }

  // Pass 12: Real Anatomical Canine Skeleton Debug Overlay (`Show bones`)
  if (opts.debug) {
    drawCanineBones(ctx, sc.anat, sc.tailPts, sc.weapon, scale);
  }

  ctx.restore();
  return sk;
}
