/**
 * True 3D Cel-Shaded Skeletal Pet Renderer (`Rig3DRenderer`).
 *
 * Driven by the exact same 3D skeleton (`CatPose` -> `CatRig.solve`) as the built-in 3D cats:
 * - Full 360° real-time isometric 3D projection (22° elevation, identical to CatRig)
 * - Smooth organic 3D fur chains (torso, 4 IK legs, 12-segment spline tail) with zero bead seams
 * - True 3D triangle meshes (inline declarative meshes + external `.obj`/`.glb` meshes) with
 *   back-face culling, two-tone hand-drawn cel shading, automatic silhouette/crease cartoon ink
 *   outlines, and gleaming metallic trim edges
 * - Unified `#F6F6F3` paper-sticker outer border & real 3D projected floor shadow
 * - Dynamic weapon mounting (back-slung by default, unsheathed & swung in 3D on attacks with
 *   Destined Death energy slash VFX, dropped on 3D floor on sleep/lieDown/spinFall)
 * - 3D skull-projected canine snout, nose, fangs, tongue, blush, dizzy spirals, loading spinner,
 *   full-alphabet hand-drawn comic speech bubbles, and `Show bones` 3D skeleton overlay.
 */

import type { CatPoseData, CatSkeleton } from './catcursor/catcursor.d.ts';
import type {
  Rig3DBandPart,
  Rig3DBoneName,
  Rig3DCapsulePart,
  Rig3DEllipsoidPart,
  Rig3DMaterialSpec,
  Rig3DMeshFilePart,
  Rig3DMeshPart,
  Rig3DModelSpec,
  Rig3DPrimitive,
  Rig3DRibbonPart,
  Rig3DStateTag,
  Rig3DTuftPart,
  Vec3Tuple,
} from './rig3dSchema';
import { shadeHex, type CompiledMesh3D } from './meshLoaders';
import { drawSdfRigAnimal } from './sdfRigRenderer';
import { drawWebGLMalikethAnimal } from './webglMalikethRenderer';

const E = (22 * Math.PI) / 180;
const SE = Math.sin(E);
const CE = Math.cos(E);
const TAU = Math.PI * 2;
const LX = 0.34;
const LZ = 0.13;
const LH = 34;

// Upper-left key light in world space (consistent with CatRig's floor shadow direction)
const LIGHT = (() => {
  const x = -0.42;
  const y = 0.78;
  const z = 0.46;
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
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

const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z });
const add3 = (a: V3, b: V3, k = 1): V3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot3 = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const len3 = (a: V3): number => Math.hypot(a.x, a.y, a.z);
const nrm3 = (a: V3, fallback: V3 = v3(0, 1, 0)): V3 => {
  const l = len3(a);
  return l > 1e-6 ? { x: a.x / l, y: a.y / l, z: a.z / l } : fallback;
};
const cross3 = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const lerp3 = (a: V3, b: V3, t: number): V3 => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
});
const bez3 = (a: V3, b: V3, c: V3, t: number): V3 => {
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

interface Proj {
  u: number;
  v: number;
  d: number;
}

function project(p: V3): Proj {
  return {
    u: p.x,
    v: p.z * SE - p.y * CE,
    d: p.z * CE + p.y * SE,
  };
}

function projectShadow(p: V3, floorY: number): { u: number; v: number; h: number } {
  const h = Math.max(0, p.y - floorY);
  const hs = LH * (1 - Math.exp(-h / LH));
  const sx = p.x + LX * hs;
  const sz = p.z + LZ * hs;
  return { u: sx, v: sz * SE - floorY * CE, h };
}

interface BoneFrame {
  o: V3;
  x: V3;
  y: V3;
  z: V3;
  /** Optional segment start/end & radii for wrapped bands and limb capsules */
  a?: V3;
  b?: V3;
  r0?: number;
  r1?: number;
  length?: number;
}

function framePoint(f: BoneFrame, p: Vec3Tuple): V3 {
  return {
    x: f.o.x + f.x.x * p[0] + f.y.x * p[1] + f.z.x * p[2],
    y: f.o.y + f.x.y * p[0] + f.y.y * p[1] + f.z.y * p[2],
    z: f.o.z + f.x.z * p[0] + f.y.z * p[1] + f.z.z * p[2],
  };
}

function frameDir(f: BoneFrame, p: Vec3Tuple): V3 {
  return {
    x: f.x.x * p[0] + f.y.x * p[1] + f.z.x * p[2],
    y: f.x.y * p[0] + f.y.y * p[1] + f.z.y * p[2],
    z: f.x.z * p[0] + f.y.z * p[1] + f.z.z * p[2],
  };
}

function rotateEuler(p: Vec3Tuple, rot?: Vec3Tuple): Vec3Tuple {
  if (!rot || (rot[0] === 0 && rot[1] === 0 && rot[2] === 0)) return p;
  let [x, y, z] = p;
  const [rx, ry, rz] = rot;
  if (rx) {
    const c = Math.cos(rx), s = Math.sin(rx);
    const y1 = y * c - z * s;
    const z1 = y * s + z * c;
    y = y1;
    z = z1;
  }
  if (ry) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const x1 = x * c + z * s;
    const z1 = -x * s + z * c;
    x = x1;
    z = z1;
  }
  if (rz) {
    const c = Math.cos(rz), s = Math.sin(rz);
    const x1 = x * c - y * s;
    const y1 = x * s + y * c;
    x = x1;
    y = y1;
  }
  return [x, y, z];
}

function makeFrameFromZUp(o: V3, zDir: V3, upHint: V3): BoneFrame {
  const z = nrm3(zDir, v3(0, 0, 1));
  let y = add3(upHint, z, -dot3(upHint, z));
  if (len3(y) < 1e-4) {
    const alt = Math.abs(z.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0);
    y = add3(alt, z, -dot3(alt, z));
  }
  y = nrm3(y, v3(0, 1, 0));
  const x = nrm3(cross3(y, z), v3(1, 0, 0));
  return { o, x, y, z };
}

function makeFrameFromYForward(o: V3, yDir: V3, fwdHint: V3): BoneFrame {
  const y = nrm3(yDir, v3(0, 1, 0));
  let z = add3(fwdHint, y, -dot3(fwdHint, y));
  if (len3(z) < 1e-4) {
    const alt = Math.abs(y.z) < 0.9 ? v3(0, 0, 1) : v3(1, 0, 0);
    z = add3(alt, y, -dot3(alt, y));
  }
  z = nrm3(z, v3(0, 0, 1));
  const x = nrm3(cross3(y, z), v3(1, 0, 0));
  return { o, x, y, z };
}

/**
 * Infer active clip/action tag from a live CatPose when explicit `opts.clip` isn't provided.
 */
export function inferRig3DState(pose: CatPoseData, explicitClip?: string): Rig3DStateTag {
  if (explicitClip) {
    const known: Rig3DStateTag[] = [
      'idle', 'walk', 'run', 'sit', 'lieDown', 'sleep', 'wake',
      'pawLeft', 'pawRight', 'pawBoth', 'stretch', 'loading', 'roll',
      'meow', 'purr360', 'spinFall',
    ];
    if (known.includes(explicitClip as Rig3DStateTag)) {
      return explicitClip as Rig3DStateTag;
    }
  }
  const fx = pose.fx || ({} as CatPoseData['fx']);
  if ((fx.zzz || 0) > 0.08) return 'sleep';
  if ((pose.spinner?.alpha || 0) > 0.12) return 'loading';
  if ((pose.eyes?.dizzy || 0) > 0.25 || (fx.stars || 0) > 0.12) return 'spinFall';
  if ((fx.meow || 0) > 0.08) return 'meow';
  if ((fx.hearts || 0) > 0.1 || (fx.purr || 0) > 0.12 || (pose.eyes?.happy || 0) > 0.4) return 'purr360';
  if ((pose.mouth?.open || 0) > 0.32) return 'meow';

  const impL = fx.impactL || 0;
  const impR = fx.impactR || 0;
  if (impL > 0.05 && impR > 0.05) return 'pawBoth';
  if (impL > 0.05) return 'pawLeft';
  if (impR > 0.05) return 'pawRight';
  if (pose.legFL.y > 14 && pose.legFR.y > 14) return 'pawBoth';
  if (pose.legFL.y > 14 && pose.legFL.z > 22) return 'pawLeft';
  if (pose.legFR.y > 14 && pose.legFR.z > 22) return 'pawRight';

  if (Math.abs(pose.root.pitch || 0) > 0.55) return 'roll';
  const spineDy = pose.chest.y - pose.pelvis.y;
  const spineDz = pose.chest.z - pose.pelvis.z;
  if (spineDy > 14 && spineDz < 22) return 'sit';
  if (pose.pelvis.y < 18 && pose.chest.y < 20) return 'lieDown';
  if (pose.chest.z - pose.pelvis.z > 33) return 'stretch';
  if (pose.legFL.y > 4 || pose.legFR.y > 4 || pose.legBL.y > 4 || pose.legBR.y > 4) {
    return Math.abs(pose.legFL.z - pose.legBL.z) > 46 ? 'run' : 'walk';
  }
  return 'idle';
}

function resolveMaterial(
  model: Rig3DModelSpec,
  key: string,
  overrideShade?: string,
  overrideTrim?: string
): Rig3DMaterialSpec {
  const base = model.materials[key];
  if (base) {
    return {
      ...base,
      shade: overrideShade ?? base.shade ?? shadeHex(base.fill, 0.8, 0.35),
      trim: overrideTrim ?? base.trim,
    };
  }
  const fill = key.startsWith('#') ? key : '#f6f4f2';
  return {
    fill,
    shade: overrideShade ?? shadeHex(fill, 0.82, 0.35),
    trim: overrideTrim,
    outline: model.skeleton.outlineColor ?? '#242226',
  };
}

// ==================== 3D Render Item Types ====================

interface ShadowPrimitive {
  kind: 'ellipse' | 'poly';
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  rot?: number;
  pts?: [number, number][];
  h: number;
}

interface DrawItem {
  depth: number;
  render: (ctx: CanvasRenderingContext2D) => void;
  /** Emits silhouette path for unified `#F6F6F3` paper-sticker pass */
  sticker: (ctx: CanvasRenderingContext2D) => void;
}

interface ProjectedMeshFace {
  pts: [number, number, number, number, number, number];
  depth: number;
  fill: string;
}

interface ProjectedEdge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depth: number;
  color: string;
  width: number;
}

/**
 * Draw a smooth tapered 2D capsule hull between circle (x0,y0,r0) and (x1,y1,r1).
 */
function traceCapsulePath(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  if (d <= Math.abs(r0 - r1) + 0.05) {
    const big = r0 >= r1 ? { x: x0, y: y0, r: r0 } : { x: x1, y: y1, r: r1 };
    ctx.moveTo(big.x + big.r, big.y);
    ctx.arc(big.x, big.y, big.r, 0, TAU);
    return;
  }
  const baseAng = Math.atan2(dy, dx);
  const cosA = clamp((r0 - r1) / d, -0.995, 0.995);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const a1 = baseAng + Math.atan2(sinA, cosA);
  const a2 = baseAng - Math.atan2(sinA, cosA);
  ctx.moveTo(x0 + Math.cos(a1) * r0, y0 + Math.sin(a1) * r0);
  ctx.arc(x0, y0, r0, a1, a2, false);
  ctx.arc(x1, y1, r1, a2, a1, false);
  ctx.closePath();
}

/**
 * Compute analytical 2D projected ellipse for a 3D ellipsoid at center `c` with orthogonal world axes `ax, ay, az`
 * scaled by `rx, ry, rz`.
 */
function projectEllipsoid2D(
  c: V3,
  ax: V3,
  ay: V3,
  az: V3,
  rx: number,
  ry: number,
  rz: number
): { cx: number; cy: number; rx: number; ry: number; rot: number; depth: number; rAvg: number } {
  const sx = rx * rx;
  const sy = ry * ry;
  const sz = rz * rz;
  const xx = ax.x * ax.x * sx + ay.x * ay.x * sy + az.x * az.x * sz;
  const xy = ax.x * ax.y * sx + ay.x * ay.y * sy + az.x * az.y * sz;
  const xz = ax.x * ax.z * sx + ay.x * ay.z * sy + az.x * az.z * sz;
  const yy = ax.y * ax.y * sx + ay.y * ay.y * sy + az.y * az.y * sz;
  const yz = ax.y * ax.z * sx + ay.y * ay.z * sy + az.y * az.z * sz;
  const zz = ax.z * ax.z * sx + ay.z * ay.z * sy + az.z * az.z * sz;

  const a = xx;
  const b = xz * SE - xy * CE;
  const d = zz * SE * SE - 2 * yz * SE * CE + yy * CE * CE;

  const mid = (a + d) * 0.5;
  const diff = (a - d) * 0.5;
  const disc = Math.hypot(diff, b);
  const major = Math.sqrt(Math.max(0.25, mid + disc));
  const minor = Math.sqrt(Math.max(0.25, mid - disc));
  const rot = 0.5 * Math.atan2(2 * b, a - d);
  const p = project(c);
  return { cx: p.u, cy: p.v, rx: major, ry: minor, rot, depth: p.d, rAvg: (major + minor) * 0.5 };
}

/**
 * Draw a cel-shaded 2D ellipse with thick cartoon ink outline and warm shadow crescent.
 */
function drawCelEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  mat: Rig3DMaterialSpec,
  outlineW: number,
  outlineColor: string,
  drawOutline = true
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  if (drawOutline && outlineW > 0) {
    ctx.fillStyle = mat.outline ?? outlineColor;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx + outlineW, ry + outlineW, 0, 0, TAU);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
  ctx.fillStyle = mat.fill;
  ctx.fill();

  if (!mat.unlit && mat.shade && mat.shade !== mat.fill) {
    // Rotate world lower-right shadow offset into ellipse local frame
    const cosR = Math.cos(-rot);
    const sinR = Math.sin(-rot);
    const lx = 0.32 * rx;
    const ly = 0.36 * ry;
    const ox = lx * cosR - ly * sinR;
    const oy = lx * sinR + ly * cosR;
    ctx.save();
    ctx.clip();
    ctx.fillStyle = mat.shade;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.04, ry * 1.04, 0, 0, TAU);
    ctx.ellipse(-ox, -oy, rx * 0.98, ry * 0.94, 0, 0, TAU, true);
    ctx.fill('evenodd');
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draw a smooth organic connected chain of 3D spheres/capsules with ONE unified outer dark ink contour
 * and smooth cel-shaded fill (zero bead seams between segments!).
 */
function emitOrganicChain(
  items: DrawItem[],
  shadows: ShadowPrimitive[],
  pts: Array<{ p: V3; r: number }>,
  mat: Rig3DMaterialSpec,
  outlineW: number,
  outlineColor: string,
  floorY: number,
  depthOverride?: number,
  depthBias = 0
): void {
  if (pts.length === 0) return;
  const projs = pts.map((q) => ({ ...project(q.p), r: q.r, w: q.p }));
  let depthSum = 0;
  for (const q of projs) depthSum += q.d;
  const depth = (depthOverride !== undefined ? depthOverride : depthSum / projs.length) + depthBias;

  // Floor shadows
  for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 4))) {
    const sh = projectShadow(pts[i].p, floorY);
    shadows.push({
      kind: 'ellipse',
      cx: sh.u,
      cy: sh.v,
      rx: pts[i].r * 1.05,
      ry: pts[i].r * 1.05 * SE,
      rot: 0,
      h: sh.h,
    });
  }

  const traceChain = (ctx: CanvasRenderingContext2D, expand: number) => {
    ctx.beginPath();
    if (projs.length === 1) {
      const a = projs[0];
      ctx.arc(a.u, a.v, Math.max(0.4, a.r + expand), 0, TAU);
      return;
    }
    for (let i = 0; i < projs.length - 1; i++) {
      const a = projs[i];
      const b = projs[i + 1];
      traceCapsulePath(ctx, a.u, a.v, Math.max(0.4, a.r + expand), b.u, b.v, Math.max(0.4, b.r + expand));
    }
  };

  items.push({
    depth,
    sticker: (ctx) => {
      traceChain(ctx, 0);
      ctx.fill();
      ctx.stroke();
    },
    render: (ctx) => {
      // 1. Unified dark cartoon ink outline around the whole smooth chain
      if (outlineW > 0) {
        ctx.fillStyle = mat.outline ?? outlineColor;
        traceChain(ctx, outlineW);
        ctx.fill();
      }
      // 2. Lit base fill
      ctx.fillStyle = mat.fill;
      traceChain(ctx, 0);
      ctx.fill();

      // 3. Soft warm cel-shading along lower-right underside of chain
      if (!mat.unlit && mat.shade && mat.shade !== mat.fill) {
        ctx.save();
        traceChain(ctx, 0);
        ctx.clip();
        ctx.fillStyle = mat.shade;
        ctx.fillRect(-2000, -2000, 4000, 4000);
        // Carve out lit upper-left area cleanly with lit fill shifted toward light
        ctx.fillStyle = mat.fill;
        ctx.beginPath();
        for (let i = 0; i < projs.length - 1; i++) {
          const a = projs[i];
          const b = projs[i + 1];
          const offA = a.r * 0.28;
          const offB = b.r * 0.28;
          traceCapsulePath(
            ctx,
            a.u - offA * 0.72,
            a.v - offA * 0.92,
            Math.max(0.4, a.r * 0.93),
            b.u - offB * 0.72,
            b.v - offB * 0.92,
            Math.max(0.4, b.r * 0.93)
          );
        }
        if (projs.length === 1) {
          const a = projs[0];
          ctx.arc(a.u - a.r * 0.2, a.v - a.r * 0.26, a.r * 0.93, 0, TAU);
        }
        ctx.fill();
        ctx.restore();
      }
    },
  });
}

/**
 * Render a compiled 3D triangle mesh transformed into world space with:
 * - Back-face culling (unless doubleSided)
 * - Automatic 3D silhouette & sharp-crease cartoon ink outlines (no wireframe clutter!)
 * - Two-tone cel shading per face
 * - Optional bright gold/accent trim edges
 */
function emitTriangleMesh(
  items: DrawItem[],
  shadows: ShadowPrimitive[],
  worldVerts: V3[],
  triangles: Uint32Array | number[],
  faceMats: Uint16Array | number[] | null,
  materials: Rig3DMaterialSpec[],
  outlineW: number,
  outlineColor: string,
  floorY: number,
  options: {
    doubleSided?: boolean;
    depthBias?: number;
    trimEdges?: Uint32Array | [number, number][];
    trimColor?: string;
    trimWidth?: number;
    drawOutline?: boolean;
    outlineScale?: number;
    castShadow?: boolean;
  } = {}
): void {
  const triCount = Math.floor(triangles.length / 3);
  if (triCount === 0 || worldVerts.length === 0) return;

  const projs = worldVerts.map(project);
  const doubleSided = Boolean(options.doubleSided);
  const depthBias = options.depthBias ?? 0;
  const drawOutline = options.drawOutline !== false;
  const effOutlineW = outlineW * (options.outlineScale ?? 1);

  const faceFront = new Uint8Array(triCount);
  const faceNormals: V3[] = new Array(triCount);
  const visibleFaces: ProjectedMeshFace[] = [];

  // Track edge adjacency to detect exact 3D silhouette edges & sharp creases
  const edgeMap = new Map<string, { a: number; b: number; faces: number[] }>();
  const addEdge = (a: number, b: number, fi: number) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = `${lo}:${hi}`;
    let entry = edgeMap.get(key);
    if (!entry) {
      entry = { a: lo, b: hi, faces: [] };
      edgeMap.set(key, entry);
    }
    entry.faces.push(fi);
  };

  let minD = Infinity;
  let maxD = -Infinity;
  let sumD = 0;
  let visCount = 0;

  for (let fi = 0; fi < triCount; fi++) {
    const i0 = triangles[fi * 3];
    const i1 = triangles[fi * 3 + 1];
    const i2 = triangles[fi * 3 + 2];
    const p0 = worldVerts[i0];
    const p1 = worldVerts[i1];
    const p2 = worldVerts[i2];
    if (!p0 || !p1 || !p2) continue;

    const e1 = sub3(p1, p0);
    const e2 = sub3(p2, p0);
    const rawN = cross3(e1, e2);
    const nLen = len3(rawN);
    if (nLen < 1e-6) continue;
    let n: V3 = { x: rawN.x / nLen, y: rawN.y / nLen, z: rawN.z / nLen };
    const facing = n.y * SE + n.z * CE;
    const isFront = facing >= -0.015;
    if (!isFront && !doubleSided) {
      faceNormals[fi] = n;
      addEdge(i0, i1, fi);
      addEdge(i1, i2, fi);
      addEdge(i2, i0, fi);
      continue;
    }
    if (!isFront && doubleSided) {
      n = { x: -n.x, y: -n.y, z: -n.z };
    }

    faceFront[fi] = 1;
    faceNormals[fi] = n;
    addEdge(i0, i1, fi);
    addEdge(i1, i2, fi);
    addEdge(i2, i0, fi);

    const matIdx = faceMats ? faceMats[fi] ?? 0 : 0;
    const mat = materials[matIdx] ?? materials[0];
    const ndl = dot3(n, LIGHT);
    let fill = mat.fill;
    if (!mat.unlit) {
      if (ndl < 0.22 && mat.shade) fill = mat.shade;
      else if (ndl > 0.78 && mat.highlight) fill = mat.highlight;
    }

    const q0 = projs[i0];
    const q1 = projs[i1];
    const q2 = projs[i2];
    const d = (q0.d + q1.d + q2.d) / 3;
    if (d < minD) minD = d;
    if (d > maxD) maxD = d;
    sumD += d;
    visCount++;

    visibleFaces.push({
      pts: [q0.u, q0.v, q1.u, q1.v, q2.u, q2.v],
      depth: d,
      fill,
    });
  }

  if (visCount === 0) return;
  visibleFaces.sort((a, b) => a.depth - b.depth);

  // Compute silhouette & crease edges
  const silhouetteEdges: ProjectedEdge[] = [];
  const creaseEdges: ProjectedEdge[] = [];
  const meshOutlineCol = materials[0]?.outline ?? outlineColor;

  if (drawOutline && effOutlineW > 0) {
    for (const edge of edgeMap.values()) {
      const f0 = edge.faces[0];
      const f1 = edge.faces[1];
      const qa = projs[edge.a];
      const qb = projs[edge.b];
      if (!qa || !qb) continue;

      if (edge.faces.length === 1) {
        if (faceFront[f0]) {
          silhouetteEdges.push({
            x0: qa.u,
            y0: qa.v,
            x1: qb.u,
            y1: qb.v,
            depth: (qa.d + qb.d) * 0.5,
            color: meshOutlineCol,
            width: effOutlineW,
          });
        }
      } else if (edge.faces.length >= 2) {
        const aFront = faceFront[f0] === 1;
        const bFront = faceFront[f1] === 1;
        if (aFront !== bFront) {
          silhouetteEdges.push({
            x0: qa.u,
            y0: qa.v,
            x1: qb.u,
            y1: qb.v,
            depth: (qa.d + qb.d) * 0.5,
            color: meshOutlineCol,
            width: effOutlineW,
          });
        } else if (aFront && bFront && faceNormals[f0] && faceNormals[f1]) {
          const dihedral = dot3(faceNormals[f0], faceNormals[f1]);
          if (dihedral < 0.45) {
            creaseEdges.push({
              x0: qa.u,
              y0: qa.v,
              x1: qb.u,
              y1: qb.v,
              depth: (qa.d + qb.d) * 0.5,
              color: meshOutlineCol,
              width: effOutlineW * 0.72,
            });
          }
        }
      }
    }
  }

  // Compute explicit gold/accent trim edges (only if at least one adjacent face is visible or no adjacency)
  const trimLines: ProjectedEdge[] = [];
  const trimColor = options.trimColor ?? materials[0]?.trim;
  if (trimColor && options.trimEdges) {
    const tw = options.trimWidth ?? Math.max(1.5, effOutlineW * 0.92);
    const pushTrim = (a: number, b: number) => {
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const entry = edgeMap.get(`${lo}:${hi}`);
      if (entry && !entry.faces.some((fi) => faceFront[fi] === 1)) return;
      const qa = projs[a];
      const qb = projs[b];
      if (!qa || !qb) return;
      trimLines.push({
        x0: qa.u,
        y0: qa.v,
        x1: qb.u,
        y1: qb.v,
        depth: (qa.d + qb.d) * 0.5,
        color: trimColor,
        width: tw,
      });
    };

    if (options.trimEdges instanceof Uint32Array) {
      for (let i = 0; i + 1 < options.trimEdges.length; i += 2) {
        pushTrim(options.trimEdges[i], options.trimEdges[i + 1]);
      }
    } else {
      for (const [a, b] of options.trimEdges) {
        pushTrim(a, b);
      }
    }
  }

  // Approximate compact shadow ellipse for mesh
  if (options.castShadow !== false) {
    let sx = 0, sy = 0, sz = 0;
    for (const p of worldVerts) {
      sx += p.x;
      sy += p.y;
      sz += p.z;
    }
    const c = v3(sx / worldVerts.length, sy / worldVerts.length, sz / worldVerts.length);
    let maxR = 0;
    for (const p of worldVerts) {
      const r = Math.hypot(p.x - c.x, p.z - c.z);
      if (r > maxR) maxR = r;
    }
    const sh = projectShadow(c, floorY);
    if (maxR > 2.5) {
      shadows.push({
        kind: 'ellipse',
        cx: sh.u,
        cy: sh.v,
        rx: maxR * 0.82,
        ry: maxR * 0.82 * SE,
        rot: 0,
        h: sh.h,
      });
    }
  }

  const groupDepth = sumD / visCount + depthBias;

  items.push({
    depth: groupDepth,
    sticker: (ctx) => {
      ctx.beginPath();
      for (const f of visibleFaces) {
        ctx.moveTo(f.pts[0], f.pts[1]);
        ctx.lineTo(f.pts[2], f.pts[3]);
        ctx.lineTo(f.pts[4], f.pts[5]);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
    },
    render: (ctx) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 1. Thick outer cartoon silhouette stroke underneath the faces
      if (drawOutline && silhouetteEdges.length > 0) {
        ctx.strokeStyle = meshOutlineCol;
        ctx.lineWidth = effOutlineW * 2.05;
        ctx.beginPath();
        for (const e of silhouetteEdges) {
          ctx.moveTo(e.x0, e.y0);
          ctx.lineTo(e.x1, e.y1);
        }
        ctx.stroke();
      }

      // 2. Depth-sorted cel-shaded triangle fills (tiny matching stroke eliminates AA seams)
      ctx.lineWidth = 0.65;
      for (const f of visibleFaces) {
        ctx.fillStyle = f.fill;
        ctx.strokeStyle = f.fill;
        ctx.beginPath();
        ctx.moveTo(f.pts[0], f.pts[1]);
        ctx.lineTo(f.pts[2], f.pts[3]);
        ctx.lineTo(f.pts[4], f.pts[5]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // 3. Sharp architectural crease ink lines
      if (creaseEdges.length > 0) {
        ctx.strokeStyle = meshOutlineCol;
        ctx.lineWidth = effOutlineW * 0.72;
        ctx.beginPath();
        for (const e of creaseEdges) {
          ctx.moveTo(e.x0, e.y0);
          ctx.lineTo(e.x1, e.y1);
        }
        ctx.stroke();
      }

      // 4. Explicit gleaming metallic/gold trim edges (crisp thin dark halo keeps charcoal armor readable)
      if (trimLines.length > 0 && trimColor) {
        const tw = trimLines[0].width;
        if (tw >= 1.25) {
          ctx.strokeStyle = meshOutlineCol;
          ctx.lineWidth = tw + effOutlineW * 0.52;
          ctx.beginPath();
          for (const e of trimLines) {
            ctx.moveTo(e.x0, e.y0);
            ctx.lineTo(e.x1, e.y1);
          }
          ctx.stroke();
        }

        ctx.strokeStyle = trimColor;
        ctx.lineWidth = tw;
        ctx.beginPath();
        for (const e of trimLines) {
          ctx.moveTo(e.x0, e.y0);
          ctx.lineTo(e.x1, e.y1);
        }
        ctx.stroke();
      }

      ctx.restore();
    },
  });
}

// ==================== Procedural 3D Primitive Mesh Generators ====================

/**
 * Generates a 3D curved spiky fur tuft / mane blade / horn mesh in world space.
 */
function buildTuftMesh(
  frame: BoneFrame,
  part: Rig3DTuftPart,
  mirror: boolean,
  swayPhase: number
): { verts: V3[]; tris: number[]; trimEdges: [number, number][] } {
  const mx = mirror ? -1 : 1;
  const pos: Vec3Tuple = [part.pos[0] * mx, part.pos[1], part.pos[2]];
  const rawDir = nrm3(v3(part.dir[0] * mx, part.dir[1], part.dir[2]), v3(0, 0, -1));
  const swayAmt = (part.sway ?? 0) * Math.sin(swayPhase);
  const dir = nrm3(add3(rawDir, v3(0, swayAmt * 0.3, swayAmt * 0.2)), rawDir);

  const upHint = Math.abs(dir.y) < 0.85 ? v3(0, 1, 0) : v3(0, 0, 1);
  const side = nrm3(cross3(upHint, dir), v3(1, 0, 0));
  const up = nrm3(cross3(dir, side), v3(0, 1, 0));

  const w = part.width;
  const th = part.thickness ?? w * 0.52;
  const L = part.length;
  const curve = part.curve ?? 0.22;

  // 3-ring diamond cross-section tapering smoothly to a crisp 3D tip
  const ringSpecs = [
    { t: 0.0, s: 1.0 },
    { t: 0.45, s: 0.72 },
    { t: 0.78, s: 0.34 },
  ];

  const localVerts: Vec3Tuple[] = [];
  for (const ring of ringSpecs) {
    const bend = curve * ring.t * ring.t * L;
    const cx = pos[0] + dir.x * (L * ring.t) + up.x * bend;
    const cy = pos[1] + dir.y * (L * ring.t) + up.y * bend;
    const cz = pos[2] + dir.z * (L * ring.t) + up.z * bend;
    const rw = w * ring.s;
    const rt = th * ring.s;
    localVerts.push(
      [cx + side.x * rw, cy + side.y * rw, cz + side.z * rw],
      [cx + up.x * rt, cy + up.y * rt, cz + up.z * rt],
      [cx - side.x * rw, cy - side.y * rw, cz - side.z * rw],
      [cx - up.x * rt, cy - up.y * rt, cz - up.z * rt]
    );
  }
  // Tip vertex
  const tipBend = curve * L;
  const tipIdx = localVerts.length;
  localVerts.push([
    pos[0] + dir.x * L + up.x * tipBend,
    pos[1] + dir.y * L + up.y * tipBend,
    pos[2] + dir.z * L + up.z * tipBend,
  ]);

  const tris: number[] = [];
  const pushTri = (a: number, b: number, c: number) => {
    if (mirror) tris.push(a, c, b);
    else tris.push(a, b, c);
  };

  for (let r = 0; r < ringSpecs.length - 1; r++) {
    const o0 = r * 4;
    const o1 = (r + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      pushTri(o0 + k, o0 + kn, o1 + kn);
      pushTri(o0 + k, o1 + kn, o1 + k);
    }
  }
  const lastO = (ringSpecs.length - 1) * 4;
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) % 4;
    pushTri(lastO + k, lastO + kn, tipIdx);
  }

  const verts = localVerts.map((p) => framePoint(frame, p));
  const trimEdges: [number, number][] = part.trim
    ? [
        [1, 5],
        [5, 9],
        [9, tipIdx],
      ]
    : [];
  return { verts, tris, trimEdges };
}

/**
 * Generates a 3D curved fluttering armor ribbon / cape-tasset strip with optional wavy gold trim.
 */
function buildRibbonMesh(
  frame: BoneFrame,
  part: Rig3DRibbonPart,
  mirror: boolean,
  swayPhase: number
): { verts: V3[]; tris: number[]; trimEdges: [number, number][] } {
  const pts = part.points;
  if (pts.length < 2) return { verts: [], tris: [], trimEdges: [] };
  const mx = mirror ? -1 : 1;
  const upHint = part.up ? nrm3(v3(part.up[0] * mx, part.up[1], part.up[2])) : v3(0, 1, 0);
  const sway = part.sway ?? 0;

  const localVerts: Vec3Tuple[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const wave = sway * t * t * Math.sin(swayPhase - t * 2.4);
    const p: Vec3Tuple = [
      pts[i][0] * mx + wave * 0.55 * mx,
      pts[i][1] + wave * 0.45,
      pts[i][2] - Math.abs(wave) * 0.2,
    ];
    const prev = i > 0 ? pts[i - 1] : pts[0];
    const next = i < n - 1 ? pts[i + 1] : pts[n - 1];
    const tangent = nrm3(v3((next[0] - prev[0]) * mx, next[1] - prev[1], next[2] - prev[2]), v3(0, 0, -1));
    const widthDir = nrm3(cross3(tangent, upHint), v3(0, 1, 0));
    const hw = (part.widths[i] ?? part.widths[part.widths.length - 1] ?? 5) * (1 + (part.scallop ? 0.16 * Math.sin(t * Math.PI * 5) : 0));

    localVerts.push(
      [p[0] + widthDir.x * hw, p[1] + widthDir.y * hw, p[2] + widthDir.z * hw],
      [p[0] - widthDir.x * hw, p[1] - widthDir.y * hw, p[2] - widthDir.z * hw]
    );
  }

  const tris: number[] = [];
  const trimEdges: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) {
    const a0 = i * 2;
    const a1 = i * 2 + 1;
    const b0 = (i + 1) * 2;
    const b1 = (i + 1) * 2 + 1;
    if (mirror) {
      tris.push(a0, b0, b1, a0, b1, a1);
    } else {
      tris.push(a0, b1, b0, a0, a1, b1);
    }
    if (part.trim) {
      trimEdges.push([a0, b0], [a1, b1]);
    }
  }
  if (part.trim) {
    trimEdges.push([(n - 1) * 2, (n - 1) * 2 + 1]);
  }

  return {
    verts: localVerts.map((p) => framePoint(frame, p)),
    tris,
    trimEdges,
  };
}

/**
 * Generates a true 3D cylindrical armor band / bracer / collar / tail-tie wrapped around a bone segment.
 */
function buildBandMesh(
  a: V3,
  b: V3,
  rA: number,
  rB: number,
  t: number,
  width: number,
  radiusScale: number,
  radiusOverride?: number,
  hasTrim = false
): { verts: V3[]; tris: number[]; trimEdges: [number, number][] } {
  const seg = sub3(b, a);
  const segLen = Math.max(1e-3, len3(seg));
  const axis = nrm3(seg, v3(0, -1, 0));
  const ref = Math.abs(axis.y) < 0.85 ? v3(0, 1, 0) : v3(1, 0, 0);
  const e1 = nrm3(cross3(ref, axis), v3(1, 0, 0));
  const e2 = nrm3(cross3(axis, e1), v3(0, 0, 1));

  const halfT = (width * 0.5) / segLen;
  const t0 = clamp(t - halfT, 0, 1);
  const t1 = clamp(t + halfT, 0, 1);
  const c0 = lerp3(a, b, t0);
  const c1 = lerp3(a, b, t1);
  const rad0 = radiusOverride ?? mix(rA, rB, t0) * radiusScale;
  const rad1 = radiusOverride ?? mix(rA, rB, t1) * radiusScale;

  const segs = 14;
  const verts: V3[] = [];
  for (let i = 0; i < segs; i++) {
    const ang = (i / segs) * TAU;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const radial = add3(v3(e1.x * ca, e1.y * ca, e1.z * ca), e2, sa);
    verts.push(add3(c0, radial, rad0));
    verts.push(add3(c1, radial, rad1));
  }

  const tris: number[] = [];
  const trimEdges: [number, number][] = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    const a0 = i * 2;
    const a1 = i * 2 + 1;
    const b0 = j * 2;
    const b1 = j * 2 + 1;
    tris.push(a0, b0, b1, a0, b1, a1);
    if (hasTrim) {
      trimEdges.push([a0, b0], [a1, b1]);
    }
  }
  return { verts, tris, trimEdges };
}

/**
 * Generates an armored or furry 3D wolf/cat ear mesh aligned to the `earL` or `earR` bone.
 */
function buildEarMesh(
  earBase: V3,
  earTip: V3,
  headAxes: { x: V3; y: V3; z: V3 },
  side: 1 | -1,
  style: 'cat' | 'wolf' | 'round' | 'floppy',
  earScale: Vec3Tuple
): {
  verts: V3[];
  tris: number[];
  faceMats: number[];
  trimEdges: [number, number][];
} {
  const dir = sub3(earTip, earBase);
  const h = Math.max(8, len3(dir)) * earScale[1];
  const yAx = nrm3(dir, v3(0, 1, 0));
  const zAx = nrm3(add3(headAxes.z, yAx, -dot3(headAxes.z, yAx)), v3(0, 0, 1));
  const xAx = nrm3(cross3(yAx, zAx), v3(1, 0, 0));

  const wBase = (style === 'wolf' ? 9.5 : style === 'round' ? 11.5 : 8.5) * earScale[0];
  const thBase = (style === 'wolf' ? 6.5 : 5.5) * earScale[2];

  const pt = (x: number, y: number, z: number): V3 => ({
    x: earBase.x + xAx.x * x + yAx.x * y + zAx.x * z,
    y: earBase.y + xAx.y * x + yAx.y * y + zAx.y * z,
    z: earBase.z + xAx.z * x + yAx.z * y + zAx.z * z,
  });

  // Base ring (4 pts), mid ring (4 pts), tip (1 pt)
  const droop = style === 'floppy' ? -0.45 * h : 0;
  const s = side;
  const verts: V3[] = [
    // Base ring: 0=outer, 1=front, 2=inner, 3=back
    pt(s * wBase, -2, -1),
    pt(0, -1, thBase * 0.72),
    pt(-s * wBase * 0.78, -2, -1),
    pt(0, -2, -thBase),
    // Mid ring: 4=outer, 5=front, 6=inner, 7=back
    pt(s * wBase * 0.68, h * 0.56, 0.5),
    pt(0, h * 0.52, thBase * 0.45),
    pt(-s * wBase * 0.48, h * 0.56, 0.5),
    pt(0, h * 0.54, -thBase * 0.68),
    // Tip: 8
    pt(s * (style === 'wolf' ? 2.4 : 0.8), h + droop, style === 'floppy' ? 6 : 1.6),
  ];

  // Ensure consistent outward winding for both +1 and -1 sides
  const tris: number[] = [];
  const faceMats: number[] = []; // 0 = outer ear / armor, 1 = inner ear front
  const push = (a: number, b: number, c: number, mat: number) => {
    if (side > 0) tris.push(a, c, b);
    else tris.push(a, b, c);
    faceMats.push(mat);
  };

  // Lower band
  push(0, 1, 5, 1);
  push(0, 5, 4, 1);
  push(1, 2, 6, 1);
  push(1, 6, 5, 1);
  push(2, 3, 7, 0);
  push(2, 7, 6, 0);
  push(3, 0, 4, 0);
  push(3, 4, 7, 0);
  // Upper tip cone
  push(4, 5, 8, 1);
  push(5, 6, 8, 1);
  push(6, 7, 8, 0);
  push(7, 4, 8, 0);

  const trimEdges: [number, number][] = [
    [0, 4],
    [4, 8],
    [8, 6],
    [6, 2],
  ];

  return { verts, tris, faceMats, trimEdges };
}

// ==================== Hand-Drawn Vector Speech Bubble (Full A-Z) ====================

const PEN_LETTERS: Record<string, [number, ...Array<Array<[number, number]>>]> = {
  A: [8.4, [[0.3, 10], [4.2, 0], [8.1, 10]], [[1.8, 6.4], [6.6, 6.2]]],
  B: [7.6, [[0.5, 0], [0.5, 10]], [[0.5, 0.3], [5.8, 0.6], [6.8, 2.5], [5.5, 4.7], [0.6, 4.9], [6.2, 5.2], [7.2, 7.6], [5.6, 9.8], [0.5, 9.9]]],
  C: [7.4, [[7.0, 1.8], [4.5, 0.1], [1.4, 1.4], [0.3, 5.1], [1.6, 8.7], [4.8, 9.9], [7.2, 8.2]]],
  D: [7.8, [[0.6, 0.1], [0.6, 9.9]], [[0.6, 0.3], [5.0, 0.6], [7.3, 3.2], [7.3, 6.8], [5.0, 9.5], [0.6, 9.8]]],
  E: [6.6, [[6.3, 0.2], [0.5, 0], [0, 9.8], [6.6, 10.1]], [[-0.3, 5.1], [5.3, 4.6]]],
  F: [6.4, [[6.2, 0.2], [0.6, 0.1], [0.4, 10]], [[0.5, 5.0], [5.2, 4.8]]],
  G: [8.0, [[7.2, 1.8], [4.6, 0.1], [1.5, 1.6], [0.4, 5.2], [1.7, 8.8], [5.0, 9.9], [7.5, 8.2], [7.5, 5.2], [4.4, 5.2]]],
  H: [7.8, [[0.6, 0], [0.6, 10]], [[7.2, 0], [7.2, 10]], [[0.6, 5.0], [7.2, 4.9]]],
  I: [3.2, [[1.6, 0.1], [1.6, 9.9]]],
  J: [6.4, [[5.4, 0.1], [5.2, 7.8], [3.5, 9.8], [1.2, 9.3], [0.4, 7.4]]],
  K: [7.6, [[0.6, 0], [0.6, 10]], [[7.2, 0.2], [0.8, 5.2], [7.4, 9.9]]],
  L: [6.2, [[0.6, 0], [0.5, 9.8], [6.1, 9.8]]],
  M: [10.6, [[0.2, 10.3], [0.9, 0.1], [4.7, 6.6], [8.5, -0.3], [9.5, 10]]],
  N: [8.0, [[0.5, 10], [0.7, 0.1], [7.3, 9.9], [7.5, 0]]],
  O: [9.0, [[5.1, -0.1], [1.5, 1.0], [0.0, 5.1], [1.7, 9.3], [5.0, 10.0], [8.3, 8.0], [8.8, 4.0], [7.0, 0.7], [4.0, 0.1]]],
  P: [7.2, [[0.6, 10], [0.6, 0.1], [5.4, 0.4], [6.8, 2.5], [5.6, 5.1], [0.6, 5.3]]],
  Q: [9.0, [[5.1, -0.1], [1.5, 1.0], [0.0, 5.1], [1.7, 9.3], [5.0, 10.0], [8.3, 8.0], [8.8, 4.0], [7.0, 0.7], [4.0, 0.1]], [[5.6, 7.2], [8.8, 10.4]]],
  R: [7.6, [[0.6, 10], [0.6, 0.1], [5.5, 0.4], [6.8, 2.6], [5.4, 5.0], [0.6, 5.2]], [[4.2, 5.1], [7.3, 10]]],
  S: [7.2, [[6.6, 1.5], [4.2, 0.1], [1.4, 1.2], [1.2, 3.6], [5.8, 5.6], [6.6, 8.2], [4.0, 9.9], [0.8, 8.8]]],
  T: [7.4, [[0.2, 0.3], [7.2, 0.2]], [[3.7, 0.3], [3.7, 10]]],
  U: [7.8, [[0.6, 0.1], [0.7, 7.4], [2.4, 9.7], [5.4, 9.7], [7.1, 7.4], [7.2, 0.1]]],
  V: [8.0, [[0.3, 0.1], [4.0, 9.9], [7.7, 0.1]]],
  W: [11.6, [[0, -0.2], [2.7, 10.0], [5.8, 2.6], [8.7, 9.8], [11.6, -0.5]]],
  X: [7.6, [[0.4, 0.2], [7.2, 9.8]], [[7.2, 0.2], [0.4, 9.8]]],
  Y: [7.6, [[0.4, 0.1], [3.8, 5.1], [7.2, 0.1]], [[3.8, 5.1], [3.8, 10]]],
  Z: [7.2, [[0.4, 0.3], [6.8, 0.3], [0.5, 9.7], [6.9, 9.7]]],
  '!': [1.6, [[0.9, -0.8], [0.5, 6.3]], [[0.3, 9.6], [0.6, 10.0]]],
  '?': [6.6, [[0.8, 2.1], [2.8, 0.2], [5.6, 1.2], [5.8, 3.8], [3.3, 5.6], [3.3, 7.0]], [[3.2, 9.5], [3.4, 9.9]]],
  '~': [7.4, [[0.3, 5.4], [2.3, 3.6], [5.0, 6.4], [7.1, 4.5]]],
};

const penNoise = (n: number) => {
  const s = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

function drawHandBubble(
  ctx: CanvasRenderingContext2D,
  headPos: V3,
  headFwdX: number,
  word: string,
  strength: number,
  loud: number,
  boil: number,
  view?: [number, number, number, number]
): void {
  const cleanWord = word.toUpperCase().replace(/[^A-Z!?~]/g, '') || 'AWOO!';
  const gap = 2.8;
  const k = boil * 31;
  const s = mix(0.74, 1.0, loud) * mix(0.35, 1.0, strength);
  const chars = [...cleanWord];
  const totalLen = chars.reduce((acc, ch) => acc + (PEN_LETTERS[ch]?.[0] ?? 6.5) + gap, -gap);
  const w = (totalLen / 2 + 10.5) * s;
  const h = 13.6 * s;

  const hd = project(headPos);
  const fw = clamp(headFwdX * 1.6, -1, 1);
  let x = hd.u + fw * 24;
  let y = hd.v - 56 - 4 * loud;
  if (view) {
    x = clamp(x, view[0] + w + 5, view[2] - w - 5);
    y = clamp(y, view[1] + h + 4.5, view[3]);
  }

  const oval = (cx: number, cy: number, rx: number, ry: number, a: number, n: number, wob: number) => {
    const c = Math.cos(a);
    const q = Math.sin(a);
    const r = 1 + wob * (Math.sin(2 * a + n) * 0.5 + Math.sin(3 * a + n * 1.7) * 0.35);
    const p = rx > 9 * s ? 0.86 : 1;
    return [
      cx + Math.sign(c) * Math.pow(Math.abs(c), p) * rx * r,
      cy + Math.sign(q) * Math.pow(Math.abs(q), p) * ry * r,
    ];
  };

  const drawRing = (cx: number, cy: number, rx: number, ry: number, n: number, wob: number, wd: number) => {
    const segs = rx > 9 * s ? 48 : 20;
    ctx.beginPath();
    for (let i = 0; i < segs; i++) {
      const q = oval(cx, cy, rx, ry, (i / segs) * TAU, n, wob);
      if (i === 0) ctx.moveTo(q[0], q[1]);
      else ctx.lineTo(q[0], q[1]);
    }
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    if (rx < 9 * s) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = wd + 2.6 * s;
      ctx.stroke();
    }
    ctx.strokeStyle = '#141316';
    ctx.lineWidth = wd;
    ctx.stroke();
  };

  ctx.save();
  ctx.globalAlpha *= smooth(strength, 0.05, 0.4);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const tx = hd.u + fw * 5;
  const bx = x + clamp((tx - x) * 0.55, -w * 0.62, w * 0.62);
  const under = h * Math.sqrt(Math.max(0, 1 - Math.pow((bx - x) / w, 2))) + 1.2 * s;
  const sx = clamp(tx - bx, -8, 8) * s;

  drawRing(bx + sx * 0.35, y + under + 4.8 * s, 3.8 * s, 2.9 * s, 1.3 + k, 0.09, 1.8 * s);
  drawRing(bx + sx, y + under + 11.4 * s, 2.2 * s, 1.8 * s, 4.1 + k, 0.09, 1.5 * s);
  drawRing(x, y, w, h, 0.6 + k * 0.4, 0.045, 2.8 * s);

  ctx.strokeStyle = '#141316';
  let u = x - (totalLen / 2) * s;
  chars.forEach((ch, i) => {
    const def = PEN_LETTERS[ch];
    if (!def) {
      u += (6.5 + gap) * s;
      return;
    }
    const [wd, ...strokes] = def;
    const tilt = (((i % 2 === 0 ? -5 : 5) + 1.8 * penNoise(i + k)) * Math.PI) / 180;
    const c = Math.cos(tilt);
    const q = Math.sin(tilt);
    const rise = (i % 2 === 0 ? 0.6 : -0.6) * s;
    strokes.forEach((stroke, m) => {
      ctx.lineWidth = (2.35 + 0.3 * penNoise(i * 3 + m)) * s;
      ctx.beginPath();
      stroke.forEach(([a, b], z) => {
        const v = i * 37 + m * 9 + z + k;
        const X = (a - wd / 2 + penNoise(v) * 0.28) * s;
        const Y = (b - 5 + penNoise(v + 0.5) * 0.28) * s;
        const px = u + (wd / 2) * s + X * c - Y * q;
        const py = y + rise + X * q + Y * c;
        if (z === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });
    u += (wd + gap) * s;
  });

  ctx.restore();
}

// ==================== Destined Death & Custom Combat VFX ====================

function drawDestinedDeathSlash(
  ctx: CanvasRenderingContext2D,
  center: V3,
  yaw: number,
  strength: number,
  isBoth: boolean,
  primary: string,
  secondary: string,
  accent: string
): void {
  if (strength < 0.04) return;
  const p = project(center);
  const radius = (isBoth ? 44 : 33) * (0.72 + 0.36 * (1 - strength));
  const startA = yaw - (isBoth ? 2.1 : 1.5);
  const endA = yaw + (isBoth ? 2.1 : 1.2);

  ctx.save();
  ctx.translate(p.u, p.v);
  ctx.scale(1, 0.58);
  ctx.globalAlpha *= clamp(strength * 1.4, 0, 0.92);
  ctx.lineCap = 'round';

  // Dark Destined Death shadow blade trail
  ctx.strokeStyle = secondary;
  ctx.lineWidth = (isBoth ? 14 : 10) * strength;
  ctx.beginPath();
  ctx.arc(0, 0, radius, startA, endA);
  ctx.stroke();

  // Crimson inner rune blaze
  ctx.strokeStyle = primary;
  ctx.lineWidth = (isBoth ? 6.5 : 4.8) * strength;
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1.5, startA + 0.14, endA - 0.12);
  ctx.stroke();

  // Bright gold/white core sparks
  for (let i = 0; i < (isBoth ? 7 : 4); i++) {
    const t = i / (isBoth ? 6 : 3);
    const a = mix(startA, endA, t);
    const rr = radius + (i % 2 === 0 ? 7 : -6) * (1 - strength * 0.4);
    ctx.fillStyle = i % 2 === 0 ? primary : accent;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, (2.2 + (i % 2)) * strength, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ==================== Main 3D Bone Frame Extraction ====================

interface SkInternals {
  back?: V3;
  up?: number;
  sl?: number;
  mid?: V3;
  neckCtl?: V3;
}

function getSkInternals(sk: CatSkeleton): SkInternals {
  return (sk as unknown as { _?: SkInternals })._ ?? {};
}

function computeBoneFrames(
  sk: CatSkeleton,
  pose: CatPoseData,
  model: Rig3DModelSpec,
  stateTag: Rig3DStateTag
): { frames: Record<Rig3DBoneName, BoneFrame>; tailFrames: BoneFrame[]; weaponVisible: boolean; weaponStrikePoint: V3 | null } {
  const skInt = getSkInternals(sk);
  const rootPt = v3(pose.root.x, pose.root.y, pose.root.z);
  const spineDir = sub3(sk.chest, sk.pelvis);
  const up = smooth(nrm3(spineDir).y, 0.05, 0.85);
  const rawUp: V3 = skInt.back ?? v3(0, 1, 0);

  const rootX = v3(Math.cos(pose.root.yaw), 0, -Math.sin(pose.root.yaw));
  const rootZ = v3(Math.sin(pose.root.yaw), 0, Math.cos(pose.root.yaw));
  const rootFrame: BoneFrame = { o: rootPt, x: rootX, y: v3(0, 1, 0), z: rootZ };

  const torsoForward = nrm3(add3(spineDir, rootZ, 0.25), rootZ);
  const pelvisF = makeFrameFromZUp(sk.pelvis, torsoForward, rawUp);
  const spineF = makeFrameFromZUp(sk.spine, torsoForward, rawUp);
  const chestF = makeFrameFromZUp(sk.chest, torsoForward, rawUp);
  const neckF = makeFrameFromZUp(sk.neck, sub3(sk.head, sk.chest), rawUp);

  // Head frame preserves CatRig's exact headAxes scaling (0.8) so skull dimensions match 1:1
  const headF: BoneFrame = {
    o: sk.head,
    x: sk.headAxes.x,
    y: sk.headAxes.y,
    z: sk.headAxes.z,
  };

  const earLF = makeFrameFromYForward(sk.earL.base, sub3(sk.earL.tip, sk.earL.base), sk.headAxes.z);
  earLF.a = sk.earL.base;
  earLF.b = sk.earL.tip;
  earLF.length = len3(sub3(sk.earL.tip, sk.earL.base));

  const earRF = makeFrameFromYForward(sk.earR.base, sub3(sk.earR.tip, sk.earR.base), sk.headAxes.z);
  earRF.a = sk.earR.base;
  earRF.b = sk.earR.tip;
  earRF.length = len3(sub3(sk.earR.tip, sk.earR.base));

  const legFR = model.skeleton.legFrontRadii ?? [7.8, 6.8, 5.4];
  const legBR = model.skeleton.legBackRadii ?? [9.2, 7.6, 5.4];

  const makeLegFrames = (L: CatSkeleton['legFL'], isFront: boolean) => {
    const r0 = isFront ? legFR[0] : mix(legBR[0], legBR[0] * 1.28, up);
    const r1 = isFront ? legFR[1] : mix(legBR[1], legBR[1] * 1.2, up);
    const r2 = isFront ? legFR[2] : legBR[2];
    const upper = makeFrameFromYForward(L.hip, sub3(L.hip, L.knee), torsoForward);
    upper.a = L.hip;
    upper.b = L.knee;
    upper.r0 = r0;
    upper.r1 = r1;
    upper.length = len3(sub3(L.hip, L.knee));

    const lower = makeFrameFromYForward(L.knee, sub3(L.knee, L.paw), torsoForward);
    lower.a = L.knee;
    lower.b = L.paw;
    lower.r0 = r1;
    lower.r1 = r2;
    lower.length = len3(sub3(L.knee, L.paw));

    const paw = makeFrameFromZUp(L.foot, L.dir, v3(0, 1, 0));
    paw.a = L.paw;
    paw.b = L.toe;
    return { upper, lower, paw };
  };

  const fl = makeLegFrames(sk.legFL, true);
  const fr = makeLegFrames(sk.legFR, true);
  const bl = makeLegFrames(sk.legBL, false);
  const br = makeLegFrames(sk.legBR, false);

  // Tail parallel-transport frames
  const tailFrames: BoneFrame[] = [];
  let prevUp = v3(0, 1, 0);
  for (let i = 0; i < sk.tail.length; i++) {
    const a = sk.tail[Math.max(0, i - 1)];
    const b = sk.tail[Math.min(sk.tail.length - 1, i + 1)];
    const f = makeFrameFromZUp(sk.tail[i], sub3(b, a), prevUp);
    prevUp = f.y;
    tailFrames.push(f);
  }
  const tailMid = tailFrames[Math.floor(tailFrames.length / 2)] ?? pelvisF;

  // Dynamic Weapon Frame (back-slung by default, drawn on attack, dropped on sleep/lieDown/spinFall)
  let weaponF: BoneFrame = { ...chestF };
  let weaponVisible = Boolean(model.weapon && model.weapon.parts.length > 0 && model.weapon.defaultMount !== 'none');
  let weaponStrikePoint: V3 | null = null;

  if (model.weapon && weaponVisible) {
    const ws = model.weapon;
    const isAttack =
      ws.drawOnAttack && (stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth');
    const isDropped = Boolean(ws.dropOnStates?.includes(stateTag));

    if (ws.hideOnRoll && stateTag === 'roll') {
      weaponVisible = false;
    } else if (isDropped) {
      // Drop onto 3D ground beside pet!
      const ft = ws.floorTransform ?? { pos: [-30, 3.6, 14], yaw: 0.45, pitch: Math.PI * 0.5, roll: 0.15, scale: 0.92 };
      const yaw = pose.root.yaw + (ft.yaw ?? 0.45);
      const groundO = add3(
        rootPt,
        add3(v3(rootX.x * ft.pos[0], ft.pos[1], rootX.z * ft.pos[0]), rootZ, ft.pos[2])
      );
      groundO.y = pose.root.y + Math.max(3.2, ft.pos[1]);
      const sc = ft.scale ?? 0.92;
      // Lay sword flat on the 3D ground along heading `yaw`
      const bladeDir = v3(Math.sin(yaw), 0.05, Math.cos(yaw));
      const flatUp = v3(0, 1, 0);
      const bladeSide = nrm3(cross3(flatUp, bladeDir), v3(1, 0, 0));
      weaponF = {
        o: groundO,
        x: add3(v3(0, 0, 0), bladeSide, sc),
        y: add3(v3(0, 0, 0), nrm3(bladeDir), sc),
        z: add3(v3(0, 0, 0), flatUp, sc),
      };
    } else if (isAttack) {
      // Unsheathe into active paw and slash!
      const pt = ws.pawTransform ?? { pos: [0, 2, 4], rot: [0.35, 0, 0], scale: 1.05 };
      const sc = pt.scale ?? 1.05;
      let anchor: V3;
      let slashDir: V3;
      if (stateTag === 'pawBoth') {
        anchor = lerp3(sk.legFL.paw, sk.legFR.paw, 0.5);
        anchor.y += 10;
        slashDir = nrm3(add3(torsoForward, v3(0, 0.85, 0)));
      } else {
        const activeLeg = stateTag === 'pawLeft' ? sk.legFL : sk.legFR;
        anchor = lerp3(activeLeg.paw, activeLeg.toe, 0.45);
        const sideSign = stateTag === 'pawLeft' ? 1 : -1;
        slashDir = nrm3(add3(add3(torsoForward, v3(0, 0.48, 0)), rootX, sideSign * 0.35));
      }
      const wf = makeFrameFromYForward(anchor, slashDir, v3(0, 1, 0));
      weaponF = {
        o: framePoint(wf, pt.pos),
        x: add3(v3(0, 0, 0), wf.x, sc),
        y: add3(v3(0, 0, 0), wf.y, sc),
        z: add3(v3(0, 0, 0), wf.z, sc),
      };
      weaponStrikePoint = add3(anchor, slashDir, 22);
    } else if (ws.defaultMount === 'back') {
      // Slung diagonally across Maliketh's back (dorsal chest/spine)
      const bt = ws.backTransform ?? { pos: [-4, 15.5, -5], rot: [-0.28, 0.12, 0.92], scale: 0.96 };
      const sc = bt.scale ?? 0.96;
      const origin = framePoint(chestF, bt.pos);
      const axX = frameDir(chestF, rotateEuler([sc, 0, 0], bt.rot));
      const axY = frameDir(chestF, rotateEuler([0, sc, 0], bt.rot));
      const axZ = frameDir(chestF, rotateEuler([0, 0, sc], bt.rot));
      weaponF = { o: origin, x: axX, y: axY, z: axZ };
    } else {
      const activePaw = ws.defaultMount === 'pawLeft' ? fl.paw : fr.paw;
      const pt = ws.pawTransform ?? { pos: [0, 3, 2], rot: [0.3, 0, 0], scale: 0.95 };
      const sc = pt.scale ?? 0.95;
      weaponF = {
        o: framePoint(activePaw, pt.pos),
        x: frameDir(activePaw, rotateEuler([sc, 0, 0], pt.rot)),
        y: frameDir(activePaw, rotateEuler([0, sc, 0], pt.rot)),
        z: frameDir(activePaw, rotateEuler([0, 0, sc], pt.rot)),
      };
    }
  }

  const frames: Record<Rig3DBoneName, BoneFrame> = {
    root: rootFrame,
    pelvis: pelvisF,
    spine: spineF,
    chest: chestF,
    neck: neckF,
    head: headF,
    earL: earLF,
    earR: earRF,
    legFL_upper: fl.upper,
    legFL_lower: fl.lower,
    legFL_paw: fl.paw,
    legFR_upper: fr.upper,
    legFR_lower: fr.lower,
    legFR_paw: fr.paw,
    legBL_upper: bl.upper,
    legBL_lower: bl.lower,
    legBL_paw: bl.paw,
    legBR_upper: br.upper,
    legBR_lower: br.lower,
    legBR_paw: br.paw,
    tail: tailMid,
    weapon: weaponF,
  };

  return { frames, tailFrames, weaponVisible, weaponStrikePoint };
}

// ==================== 3D Face Decals & Loading Spinner ====================

function skullSurfacePoint(
  sk: CatSkeleton,
  skullR: Vec3Tuple,
  az: number,
  el: number
): { p: V3; n: V3; t: V3; b: V3 } {
  const dx = Math.sin(az) * Math.cos(el);
  const dy = Math.sin(el);
  const dz = Math.cos(az) * Math.cos(el);
  const k = 1 / Math.sqrt((dx / skullR[0]) ** 2 + (dy / skullR[1]) ** 2 + (dz / skullR[2]) ** 2);
  const lx = dx * k;
  const ly = dy * k;
  const lz = dz * k;
  const ln = nrm3(v3(lx / (skullR[0] ** 2), ly / (skullR[1] ** 2), lz / (skullR[2] ** 2)));
  const lt = nrm3(v3(ln.z, 0, -ln.x), v3(1, 0, 0));
  const lb = cross3(ln, lt);
  const A = sk.headAxes;
  const toWorld = (x: number, y: number, z: number): V3 => ({
    x: sk.head.x + A.x.x * x + A.y.x * y + A.z.x * z,
    y: sk.head.y + A.x.y * x + A.y.y * y + A.z.y * z,
    z: sk.head.z + A.x.z * x + A.y.z * y + A.z.z * z,
  });
  const toWorldDir = (x: number, y: number, z: number): V3 =>
    nrm3({
      x: A.x.x * x + A.y.x * y + A.z.x * z,
      y: A.x.y * x + A.y.y * y + A.z.y * z,
      z: A.x.z * x + A.y.z * y + A.z.z * z,
    });
  return {
    p: toWorld(lx, ly, lz),
    n: toWorldDir(ln.x, ln.y, ln.z),
    t: toWorldDir(lt.x, lt.y, lt.z),
    b: toWorldDir(lb.x, lb.y, lb.z),
  };
}

function drawRig3DFace(
  ctx: CanvasRenderingContext2D,
  sk: CatSkeleton,
  pose: CatPoseData,
  model: Rig3DModelSpec,
  headF: BoneFrame,
  outlineColor: string
): void {
  const face = model.face;
  if (!face) return;

  const skullR = model.skeleton.skull ?? [24, 19, 20];
  const snout = model.skeleton.snout;
  const headFacing = nrm3(headF.z).y * SE + nrm3(headF.z).z * CE;

  // 1. Snout nose + puppy mouth + wide-open howl mouth with fangs & tongue
  if (snout && headFacing > -0.15) {
    const noseOff: Vec3Tuple = snout.noseOffset ?? [
      snout.offset[0],
      snout.offset[1] + snout.radius[1] * 0.34,
      snout.offset[2] + snout.radius[2] * 0.92,
    ];
    const noseW = framePoint(headF, noseOff);
    const noseQ = project(noseW);
    const noseR = (snout.noseRadius ?? 3.4) * smooth(headFacing, -0.15, 0.25);

    if (noseR > 0.6) {
      ctx.save();
      ctx.fillStyle = snout.noseColor ?? '#262328';
      ctx.beginPath();
      ctx.ellipse(noseQ.u, noseQ.v, noseR * 1.15, noseR * 0.8, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    const rawMo = clamp(pose.mouth?.open || 0, 0, 1.15);
    const happyMouth = clamp(
      Math.max(pose.eyes?.happy || 0, (pose.fx?.purr || 0) * 0.92, (pose.fx?.hearts || 0) * 0.92),
      0,
      1
    );
    const isMeowOpen = (pose.fx?.meow || 0) > 0.08;
    const mo = isMeowOpen ? rawMo : clamp(Math.max(rawMo, smooth(happyMouth, 0.28, 0.78) * 0.50), 0, 1.0);
    const tongueExt = isMeowOpen
      ? 0
      : clamp(
          Math.max(smooth(happyMouth, 0.32, 0.80), smooth(rawMo, 0.26, 0.72) * 0.85) * smooth(mo, 0.18, 0.48),
          0,
          1
        );
    const mouthAnchor = framePoint(headF, [
      snout.offset[0],
      snout.offset[1] - snout.radius[1] * 0.42,
      snout.offset[2] + snout.radius[2] * 0.72,
    ]);
    const mq = project(mouthAnchor);
    const mVis = smooth(headFacing, -0.05, 0.28);

    if (mVis > 0.05 && face.mouth !== false) {
      ctx.save();
      ctx.globalAlpha *= mVis;
      if (mo > 0.04) {
        const cav = smooth(mo, 0.04, 0.92);
        const mw = mix(2.6, 8.6, Math.sqrt(cav));
        const mh = mix(1.4, 10.8, cav);
        // Smoothly scaling dark mouth interior
        ctx.fillStyle = face.mouthColor ?? '#5A1B27';
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = 1.55;
        ctx.beginPath();
        ctx.ellipse(mq.u, mq.v + mh * 0.32, mw, mh * 0.72, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();

        // Natural pink tongue: rests inside mouth when slightly open, glides out & droops over lip when happy/panting!
        if (mo > 0.10) {
          const tVis = smooth(mo, 0.10, 0.32);
          const tW = mw * mix(0.50, 0.62, tongueExt) * tVis;
          const tTopY = mq.v + mh * mix(0.45, 0.32, tongueExt);
          const tDropY = mq.v + mh * 0.85 + 4.8 * tongueExt;
          ctx.fillStyle = face.tongueColor ?? '#EC8693';
          ctx.beginPath();
          ctx.moveTo(mq.u - tW, tTopY);
          ctx.quadraticCurveTo(mq.u - tW * 1.05, tDropY, mq.u, tDropY + 1.4 * tongueExt);
          ctx.quadraticCurveTo(mq.u + tW * 1.05, tDropY, mq.u + tW, tTopY);
          ctx.quadraticCurveTo(mq.u, tTopY - 1.2 * tVis, mq.u - tW, tTopY);
          ctx.closePath();
          ctx.fill();
          if (tongueExt > 0.18) {
            ctx.strokeStyle = outlineColor;
            ctx.lineWidth = 1.2 * smooth(tongueExt, 0.18, 0.55);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(165, 58, 82, 0.40)';
            ctx.lineWidth = 1.05;
            ctx.beginPath();
            ctx.moveTo(mq.u, mix(tTopY, tDropY, 0.18));
            ctx.lineTo(mq.u, mix(tTopY, tDropY, 0.76));
            ctx.stroke();
          }
        }

        // Smoothly scaled canine fangs (prominent on meow, gentle hint on happy smile)
        const fangFac = isMeowOpen ? smooth(mo, 0.22, 0.60) : smooth(mo, 0.42, 0.88) * 0.42;
        if (face.fangs !== false && fangFac > 0.08) {
          ctx.fillStyle = '#FFFFFF';
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(mq.u + s * mw * 0.62, mq.v - mh * 0.14);
            ctx.lineTo(mq.u + s * mw * 0.28, mq.v - mh * 0.20);
            ctx.lineTo(mq.u + s * mw * 0.44, mq.v + mix(-mh * 0.14, mh * 0.28, fangFac));
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      // Continuous cute puppy 'ω' upper lip line
      const lipPart = smooth(mo, 0.04, 0.52);
      const wSpan = mix(3.6, 4.4, lipPart);
      const wDip = mix(2.0, 0.65, lipPart);
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mq.u - wSpan, mq.v - 0.5 - lipPart * 0.6);
      ctx.quadraticCurveTo(mq.u - wSpan * 0.5, mq.v + wDip, mq.u, mq.v - lipPart * 0.35);
      ctx.quadraticCurveTo(mq.u + wSpan * 0.5, mq.v + wDip, mq.u + wSpan, mq.v - 0.5 - lipPart * 0.6);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2. Eyes (either visor-hidden with happy blush/dizzy peeks, or full expressive eyes)
  const e = pose.eyes;
  const happy = clamp(e.happy || 0, 0, 1);
  const dizzy = clamp(e.dizzy || 0, 0, 1);
  const open = clamp(e.open ?? 1, 0, 1.25);

  if (face.eyes === 'visor-hidden') {
    // Maliketh's iconic helm hides his eyes, while happy shows cute pink cheek blush & ^ ^,
    // and dizzy pops cute comic spirals peeking right below the visor!
    if (happy > 0.18 && headFacing > 0.05) {
      const vis = smooth(headFacing, 0.05, 0.3) * happy;
      ctx.save();
      ctx.globalAlpha *= vis * 0.78;
      ctx.fillStyle = face.blushColor ?? '#F398A6';
      for (const s of [-1, 1]) {
        const bp = framePoint(headF, [s * 12.5, -4.5, 16.5]);
        const bq = project(bp);
        ctx.beginPath();
        ctx.ellipse(bq.u, bq.v, 4.4, 2.5, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
    if (dizzy > 0.35 && headFacing > 0.05) {
      const vis = smooth(headFacing, 0.05, 0.3);
      ctx.save();
      ctx.globalAlpha *= vis;
      ctx.strokeStyle = face.eyeColor ?? '#EAB73C';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        const ep = framePoint(headF, [s * 9.5, 1.5, 19.5]);
        const eq = project(ep);
        ctx.beginPath();
        for (let i = 0; i <= 26; i++) {
          const t = i / 26;
          const a = t * TAU * 2 + (e.phase || 0) * s;
          const r = 4.6 * (0.1 + 0.9 * t);
          const x = eq.u + Math.cos(a) * r * s;
          const y = eq.v + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (face.eyes !== 'none') {
    const eyeAz = face.eyeAz ?? 0.46;
    const eyeEl = face.eyeEl ?? 0.14;
    const eyeR = face.eyeR ?? 4.8;
    for (const s of [1, -1]) {
      const sp = skullSurfacePoint(
        sk,
        skullR,
        s * eyeAz + clamp(e.lookX || 0, -1, 1) * 0.09,
        eyeEl + clamp(e.lookY || 0, -1, 1) * 0.08
      );
      const facing = sp.n.y * SE + sp.n.z * CE;
      const vis = smooth(facing, 0.08, 0.28);
      if (vis <= 0.02) continue;

      const eq = project(sp.p);
      ctx.save();
      ctx.globalAlpha *= vis;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (dizzy > 0.45) {
        ctx.strokeStyle = face.lidColor ?? outlineColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= 26; i++) {
          const t = i / 26;
          const a = t * TAU * 2.1 + (e.phase || 0) * s;
          const r = eyeR * (0.1 + 0.9 * t);
          const x = eq.u + Math.cos(a) * r * s;
          const y = eq.v + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (happy > 0.45) {
        ctx.strokeStyle = face.lidColor ?? outlineColor;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.arc(eq.u, eq.v + 1.5, eyeR * 0.82, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      } else if (open < 0.32) {
        ctx.strokeStyle = face.lidColor ?? outlineColor;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.arc(eq.u, eq.v - 1.0, eyeR * 0.78, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      } else {
        const ry = eyeR * clamp(open, 0.35, 1.15) * (face.eyes === 'almond' ? 0.76 : 0.94);
        ctx.fillStyle = face.eyeColor ?? '#EAB73C';
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = 1.45;
        ctx.beginPath();
        ctx.ellipse(eq.u, eq.v, eyeR * 0.88, ry, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();

        if (face.pupilColor !== null) {
          ctx.fillStyle = face.pupilColor ?? '#161418';
          ctx.beginPath();
          ctx.ellipse(eq.u, eq.v, eyeR * 0.42, ry * 0.62, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(eq.u - eyeR * 0.22, eq.v - ry * 0.28, eyeR * 0.2, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  // 3. Forehead loading spinner (visible from front/3/4 angles)
  const sp = pose.spinner;
  const spAlpha = clamp(sp?.alpha || 0, 0, 1) * smooth(headFacing, -0.3, 0.15);
  if (spAlpha > 0.02) {
    const cPt = framePoint(headF, [0, skullR[1] * 0.56, skullR[2] * 1.05]);
    const cq = project(cPt);
    const lead = (((sp.phase || 0) % 1) + 1) % 1;
    const newest = face.spinnerColors?.[0] ?? '#FFF4C2';
    const oldest = face.spinnerColors?.[1] ?? '#B88320';
    ctx.save();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU - Math.PI / 2;
      const age = ((((lead - k / 8) % 1) + 1) % 1);
      ctx.globalAlpha = spAlpha * mix(1, 0.28, age);
      ctx.strokeStyle = age < 0.3 ? newest : oldest;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cq.u + Math.cos(a) * 3.8, cq.v + Math.sin(a) * 3.8);
      ctx.lineTo(cq.u + Math.cos(a) * 7.6, cq.v + Math.sin(a) * 7.6);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ==================== Debug 3D Bones Overlay ====================

function drawRig3DBones(
  ctx: CanvasRenderingContext2D,
  sk: CatSkeleton,
  weaponF: BoneFrame,
  weaponVisible: boolean,
  scale: number
): void {
  const px = 1 / Math.max(0.25, scale);
  const line = (list: V3[], col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.1, 1.4 * px);
    ctx.beginPath();
    list.forEach((p, i) => {
      const q = project(p);
      if (i === 0) ctx.moveTo(q.u, q.v);
      else ctx.lineTo(q.u, q.v);
    });
    ctx.stroke();
    ctx.fillStyle = '#fff';
    list.forEach((p) => {
      const q = project(p);
      ctx.beginPath();
      ctx.arc(q.u, q.v, Math.max(1.15, 1.5 * px), 0, TAU);
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, 0.7 * px);
      ctx.stroke();
    });
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  line([sk.chest, sk.legFL.hip, sk.legFL.knee, sk.legFL.paw, sk.legFL.toe], '#33b5e5');
  line([sk.pelvis, sk.legBL.hip, sk.legBL.knee, sk.legBL.paw, sk.legBL.toe], '#33b5e5');
  line([sk.chest, sk.legFR.hip, sk.legFR.knee, sk.legFR.paw, sk.legFR.toe], '#ff5d73');
  line([sk.pelvis, sk.legBR.hip, sk.legBR.knee, sk.legBR.paw, sk.legBR.toe], '#ff5d73');
  line([sk.pelvis, ...sk.tail], '#b07cff');
  line([sk.head, sk.earL.base, sk.earL.tip], '#5fd38d');
  line([sk.head, sk.earR.base, sk.earR.tip], '#5fd38d');
  line([sk.pelvis, sk.spine, sk.chest, sk.neck, sk.head], '#EAB73C');
  if (weaponVisible) {
    line([framePoint(weaponF, [0, -14, 0]), weaponF.o, framePoint(weaponF, [0, 34, 0])], '#d92638');
  }
  ctx.restore();
}

// ==================== Main Unified Draw Function ====================

export interface Rig3DDrawOptions {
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

export function drawRig3DAnimal(
  ctx: CanvasRenderingContext2D,
  model: Rig3DModelSpec,
  externalMeshes: Map<string, CompiledMesh3D[]>,
  pose: CatPoseData,
  opts: Rig3DDrawOptions,
  solveSkeleton: (p: CatPoseData) => CatSkeleton,
  drawCatFx?: (ctx: CanvasRenderingContext2D, pose: CatPoseData, o: Record<string, unknown>, sk: CatSkeleton) => void
): CatSkeleton {
  const stateTag = inferRig3DState(pose, opts.clip);

  // Route Maliketh / canine SDF rig models to the crisp 2x-SSAA WebGL2 MRT 3D renderer
  // (gracefully falling back to native CatRig.addAnimal('maliketh') or drawSdfRigAnimal in non-WebGL headless environments).
  if (model.sdfRig) {
    return drawWebGLMalikethAnimal(ctx, model, model.sdfRig, pose, stateTag, opts, solveSkeleton, {
      drawCatFx,
      drawSlash: drawDestinedDeathSlash,
      drawSpeech: drawHandBubble,
      fallback: (fCtx, fModel, fSdf, fPose, fState, fOpts, fSolve, fHooks) => {
        const globalRig = (globalThis as unknown as {
          CatRig?: {
            COATS?: Record<string, unknown>;
            draw?: (c: CanvasRenderingContext2D, p: CatPoseData, o: Record<string, unknown>) => CatSkeleton;
            setMalikethDrawHint?: (h: Record<string, unknown> | null) => void;
          };
        }).CatRig;
        if (fSdf.armorStyle === 'maliketh' && globalRig?.COATS?.maliketh && globalRig.draw) {
          globalRig.setMalikethDrawHint?.({
            ctx: fCtx,
            x: fOpts.x,
            y: fOpts.y,
            scale: fOpts.scale,
            clip: fOpts.clip,
            phase: fOpts.phase,
          });
          try {
            return globalRig.draw(fCtx, fPose, { ...fOpts, coat: 'maliketh' });
          } finally {
            globalRig.setMalikethDrawHint?.(null);
            // Keep global CatRig.DIM consistent with the WebGL2 path (prevent leaking custom skull dims)
            fSolve(fPose);
          }
        }
        return drawSdfRigAnimal(fCtx, fModel, fSdf, fPose, fState, fOpts, fSolve, fHooks);
      },
    });
  }

  const sk = solveSkeleton(pose);
  const skInt = getSkInternals(sk);
  const skel = model.skeleton;
  const userScale = opts.scale ?? 1;
  const scale = userScale * (skel.scale ?? 1);
  const floorY = pose.root.y;
  const outlineW = skel.outlineWidth ?? 2.35;
  const outlineColor = skel.outlineColor ?? '#242226';
  const stickerColor = skel.stickerColor ?? '#F6F6F3';
  const stickerW = skel.stickerWidth ?? 3.1;

  const { frames, tailFrames, weaponVisible, weaponStrikePoint } = computeBoneFrames(sk, pose, model, stateTag);
  const items: DrawItem[] = [];
  const shadows: ShadowPrimitive[] = [];
  const swayPhase =
    (pose.tail?.phase || 0) * 1.4 +
    ((opts.phase ?? pose.fx?.phase) || 0) * TAU +
    (pose.root.yaw || 0) * 0.5;

  const furMat = resolveMaterial(model, 'fur');
  const pawMat = resolveMaterial(model, skel.pawMaterial ?? 'fur');
  const tailMat = resolveMaterial(model, skel.tailMaterial ?? 'fur');

  // 1. Default 3D Organic Anatomy (unless hidden for pure full-body external mesh packs)
  if (!skel.hideDefaultBody) {
    const up = skInt.up ?? 0;
    const mid: V3 = skInt.mid ?? sk.spine;
    const neckCtl: V3 = skInt.neckCtl ?? sk.neck;
    const [rPel, rMid, rChe, rNeck] = skel.torsoRadii ?? [16.5, 16.0, 16.5, 12.2];
    const fat = clamp(Math.pow(28 / Math.max(skInt.sl ?? 28, 8), 0.22), 0.94, 1.12);

    // Torso + Neck smooth furry chain
    const torsoPts: Array<{ p: V3; r: number }> = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const r =
        ((1 - t) * (1 - t) * mix(rPel, rPel * 1.18, up) +
          2 * t * (1 - t) * mix(rMid, rMid * 1.18, up) +
          t * t * mix(rChe, rChe * 1.08, up)) *
        fat;
      torsoPts.push({ p: bez3(sk.pelvis, mid, sk.chest, t), r });
    }
    for (let i = 1; i <= 3; i++) {
      const t = i / 3;
      torsoPts.push({ p: bez3(sk.chest, neckCtl, sk.head, t * 0.72), r: mix(rChe * fat, rNeck, Math.sqrt(t)) });
    }
    emitOrganicChain(items, shadows, torsoPts, furMat, outlineW, outlineColor, floorY, undefined, 0);

    // Four Legs (smooth furry IK chains + round fluffy paws with toes & pink toe-beans)
    const legNames: Array<{ key: 'legFL' | 'legFR' | 'legBL' | 'legBR'; front: boolean }> = [
      { key: 'legFL', front: true },
      { key: 'legFR', front: true },
      { key: 'legBL', front: false },
      { key: 'legBR', front: false },
    ];
    const [fR0, fR1, fR2] = skel.legFrontRadii ?? [7.8, 6.8, 5.4];
    const [bR0, bR1, bR2] = skel.legBackRadii ?? [9.4, 7.8, 5.5];
    const pawR = skel.pawRadii ?? [6.8, 5.2, 7.8];

    for (const { key, front } of legNames) {
      const L = sk[key];
      const top = lerp3(L.hip, front ? sk.chest : sk.pelvis, 0.18);
      const ctl = v3(
        L.knee.x * 1.65 - (L.hip.x + L.paw.x) * 0.325,
        L.knee.y * 1.65 - (L.hip.y + L.paw.y) * 0.325,
        L.knee.z * 1.65 - (L.hip.z + L.paw.z) * 0.325
      );
      const r0 = front ? fR0 : mix(bR0, bR0 * 1.24, up);
      const r1 = front ? fR1 : mix(bR1, bR1 * 1.18, up);
      const r2 = front ? fR2 : bR2;

      const lPts: Array<{ p: V3; r: number }> = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const r = (1 - t) * (1 - t) * r0 + 2 * t * (1 - t) * r1 + t * t * r2;
        lPts.push({ p: bez3(top, ctl, L.paw, t), r });
      }
      emitOrganicChain(items, shadows, lPts, furMat, outlineW, outlineColor, floorY, undefined, 0.4);

      // Fluffy 3D Paw
      const pawF = frames[`${key}_paw` as Rig3DBoneName];
      const pawEll = projectEllipsoid2D(pawF.o, pawF.x, pawF.y, pawF.z, pawR[0], pawR[1], pawR[2]);
      const pawSh = projectShadow(pawF.o, floorY);
      shadows.push({
        kind: 'ellipse',
        cx: pawSh.u,
        cy: pawSh.v,
        rx: pawR[0] * 1.1,
        ry: pawR[2] * 0.9 * SE,
        rot: 0,
        h: pawSh.h,
      });

      const showPinkPads =
        Boolean(skel.pawPadColor) &&
        (stateTag === 'spinFall' ||
          Math.abs(pose.root.roll || 0) > 0.7 ||
          L.paw.y - floorY > 12);

      items.push({
        depth: pawEll.depth + 0.85,
        sticker: (ctx) => {
          ctx.beginPath();
          ctx.ellipse(pawEll.cx, pawEll.cy, pawEll.rx, pawEll.ry, pawEll.rot, 0, TAU);
          ctx.fill();
          ctx.stroke();
        },
        render: (ctx) => {
          drawCelEllipse(ctx, pawEll.cx, pawEll.cy, pawEll.rx, pawEll.ry, pawEll.rot, pawMat, outlineW, outlineColor, true);
          if (showPinkPads && skel.pawPadColor) {
            ctx.save();
            ctx.translate(pawEll.cx, pawEll.cy);
            ctx.rotate(pawEll.rot);
            ctx.fillStyle = skel.pawPadColor;
            ctx.beginPath();
            ctx.ellipse(0, pawEll.ry * 0.16, pawEll.rx * 0.36, pawEll.ry * 0.3, 0, 0, TAU);
            ctx.fill();
            for (const tx of [-0.42, 0, 0.42]) {
              ctx.beginPath();
              ctx.arc(pawEll.rx * tx, -pawEll.ry * 0.28, Math.max(1.2, pawEll.rAvg * 0.18), 0, TAU);
              ctx.fill();
            }
            ctx.restore();
          } else if (skel.showToes !== false) {
            // Subtle cute cartoon toe divider ticks on front of paw
            const toeTip = project(add3(pawF.o, pawF.z, pawR[2] * 0.52));
            const toeL = project(add3(add3(pawF.o, pawF.z, pawR[2] * 0.44), pawF.x, pawR[0] * 0.34));
            const toeR = project(add3(add3(pawF.o, pawF.z, pawR[2] * 0.44), pawF.x, -pawR[0] * 0.34));
            ctx.save();
            ctx.strokeStyle = outlineColor;
            ctx.lineWidth = Math.max(1.1, outlineW * 0.56);
            ctx.lineCap = 'round';
            for (const pt of [toeL, toeTip, toeR]) {
              ctx.beginPath();
              ctx.moveTo(pt.u, pt.v - 1.2);
              ctx.lineTo(pt.u, pt.v + 2.6);
              ctx.stroke();
            }
            ctx.restore();
          }
        },
      });
    }

    // Fluffy / Tied-Plume 12-segment 3D Tail (split cleanly if wrapping behind <-> in front of torso)
    if (skel.tailStyle !== 'none' && sk.tail.length >= 2) {
      const tStyle = skel.tailStyle ?? 'taper';
      const [tr0, tr1] = skel.tailRadii ?? [5.4, 2.2];
      const bandAt = skel.tailBand?.at ?? 0.72;
      const tailRadius = (u: number): number => {
        if (tStyle === 'bob') return mix(tr0 * 1.3, tr1 * 1.1, u) * (u < 0.45 ? 1 : 0.2);
        if (tStyle === 'fluffy') return mix(tr0, tr1, u * 0.4) * (0.78 + 0.55 * Math.sin(u * Math.PI * 0.92));
        if (tStyle === 'tied-plume') {
          if (u < bandAt) {
            // Swells into lush fluffy white puff, pinches cleanly at the gold band!
            const k = u / bandAt;
            const swell = Math.sin(k * Math.PI * 0.88);
            const pinch = 1 - 0.58 * smooth(k, 0.72, 1.0);
            return Math.max(2.6, (tr0 * 0.85 + tr0 * 0.96 * swell) * pinch);
          }
          // Taper down cleanly past the tie-band where 3 spiky 3D fur tufts fan out
          const k = (u - bandAt) / Math.max(0.08, 1 - bandAt);
          return Math.max(1.2, tr0 * 0.42 * (1 - k * 0.65));
        }
        return mix(tr0, tr1, Math.pow(u, 0.9));
      };

      const pelvisDepth = project(sk.pelvis).d;
      const segCount = tStyle === 'bob' ? Math.min(5, sk.tail.length) : sk.tail.length;
      const allTailPts: Array<{ p: V3; r: number; d: number; u: number }> = [];
      for (let i = 0; i < segCount; i++) {
        const u = i / Math.max(1, segCount - 1);
        const r = tailRadius(u);
        allTailPts.push({ p: sk.tail[i], r, d: project(sk.tail[i]).d, u });
      }

      // Split into contiguous back/front runs relative to pelvis depth so tail wraps naturally around body
      let run: Array<{ p: V3; r: number }> = [];
      let runFront = allTailPts[0].d >= pelvisDepth;
      const flushTailRun = () => {
        if (run.length === 0) return;
        emitOrganicChain(
          items,
          shadows,
          run,
          tailMat,
          outlineW,
          outlineColor,
          floorY,
          undefined,
          runFront ? 0.5 : -0.6
        );
      };
      for (let i = 0; i < allTailPts.length; i++) {
        const isFront = allTailPts[i].d >= pelvisDepth;
        if (i > 0 && isFront !== runFront) {
          run.push({ p: allTailPts[i].p, r: allTailPts[i].r });
          flushTailRun();
          run = [{ p: allTailPts[i - 1].p, r: allTailPts[i - 1].r }, { p: allTailPts[i].p, r: allTailPts[i].r }];
          runFront = isFront;
        } else {
          run.push({ p: allTailPts[i].p, r: allTailPts[i].r });
        }
      }
      flushTailRun();

      // Iconic black-and-gold tail tie-band + spiky 3D flared fur brush past the tie-band!
      if (skel.tailBand && segCount >= 4) {
        const idxF = clamp(bandAt * (segCount - 1), 1, segCount - 2);
        const i0 = Math.floor(idxF);
        const i1 = Math.min(segCount - 1, i0 + 1);
        const frac = idxF - i0;
        const pA = sk.tail[Math.max(0, i0 - 1)];
        const pB = sk.tail[Math.min(segCount - 1, i1 + 1)];
        const bandCenter = lerp3(sk.tail[i0], sk.tail[i1], frac);
        const bandDir = nrm3(sub3(pB, pA), v3(0, 0, -1));
        const hw = skel.tailBand.width * 0.5;
        const bRad = tailRadius(bandAt) * 1.16;
        const bandMat = resolveMaterial(model, skel.tailBand.material);
        const trimMat = skel.tailBand.trimMaterial ? resolveMaterial(model, skel.tailBand.trimMaterial) : null;
        const bm = buildBandMesh(
          add3(bandCenter, bandDir, -hw),
          add3(bandCenter, bandDir, hw),
          bRad,
          bRad,
          0.5,
          skel.tailBand.width,
          1.0,
          bRad,
          Boolean(trimMat)
        );
        emitTriangleMesh(items, shadows, bm.verts, bm.tris, null, [bandMat], outlineW, outlineColor, floorY, {
          depthBias: 1.4,
          trimEdges: bm.trimEdges,
          trimColor: trimMat?.fill,
          trimWidth: 1.25,
          outlineScale: 0.85,
          castShadow: false,
        });

        // Emit 3 spiky 3D flared fur tufts bursting cleanly past the gold band!
        if (tStyle === 'tied-plume') {
          const tipF = makeFrameFromZUp(add3(bandCenter, bandDir, hw * 0.6), bandDir, v3(0, 1, 0));
          const tipTufts: Array<{ dir: Vec3Tuple; len: number; w: number; curve: number }> = [
            { dir: [0, 0.14, 0.98], len: 21, w: 6.4, curve: 0.15 },
            { dir: [0.46, 0.24, 0.85], len: 16.5, w: 5.2, curve: 0.2 },
            { dir: [-0.46, 0.2, 0.86], len: 16.5, w: 5.2, curve: 0.18 },
          ];
          for (const tt of tipTufts) {
            const tm = buildTuftMesh(
              tipF,
              {
                type: 'tuft',
                bone: 'tail',
                material: 'fur',
                pos: [0, 0, 0],
                dir: tt.dir,
                length: tt.len,
                width: tt.w,
                thickness: tt.w * 0.65,
                curve: tt.curve,
                sway: 0.15,
              },
              false,
              swayPhase
            );
            emitTriangleMesh(items, shadows, tm.verts, tm.tris, null, [tailMat], outlineW, outlineColor, floorY, {
              depthBias: 0.9,
              outlineScale: 0.9,
              castShadow: false,
            });
          }
        }
      }
    }

    // 3D Skull + Protruding Canine Snout
    const skullR = skel.skull ?? [24, 19, 20];
    const headF = frames.head;
    const skullEll = projectEllipsoid2D(headF.o, headF.x, headF.y, headF.z, skullR[0], skullR[1], skullR[2]);
    const headSh = projectShadow(headF.o, floorY);
    shadows.push({
      kind: 'ellipse',
      cx: headSh.u,
      cy: headSh.v,
      rx: skullR[0] * 0.85,
      ry: skullR[2] * 0.85 * SE,
      rot: 0,
      h: headSh.h,
    });

    items.push({
      depth: skullEll.depth + 0.4,
      sticker: (ctx) => {
        ctx.beginPath();
        ctx.ellipse(skullEll.cx, skullEll.cy, skullEll.rx, skullEll.ry, skullEll.rot, 0, TAU);
        ctx.fill();
        ctx.stroke();
      },
      render: (ctx) => {
        drawCelEllipse(ctx, skullEll.cx, skullEll.cy, skullEll.rx, skullEll.ry, skullEll.rot, furMat, outlineW, outlineColor, true);
      },
    });

    if (skel.snout) {
      const snoutMat = resolveMaterial(model, skel.snout.material ?? 'fur');
      const snoutCenter = framePoint(headF, skel.snout.offset);
      const snoutEll = projectEllipsoid2D(
        snoutCenter,
        headF.x,
        headF.y,
        headF.z,
        skel.snout.radius[0],
        skel.snout.radius[1],
        skel.snout.radius[2]
      );
      items.push({
        depth: snoutEll.depth + 0.7,
        sticker: (ctx) => {
          ctx.beginPath();
          ctx.ellipse(snoutEll.cx, snoutEll.cy, snoutEll.rx, snoutEll.ry, snoutEll.rot, 0, TAU);
          ctx.fill();
          ctx.stroke();
        },
        render: (ctx) => {
          drawCelEllipse(ctx, snoutEll.cx, snoutEll.cy, snoutEll.rx, snoutEll.ry, snoutEll.rot, snoutMat, outlineW, outlineColor, true);
        },
      });
    }

    // 3D Ears (armored wolf ears / cat ears / round / floppy)
    if (skel.earStyle !== 'none') {
      const earStyle = skel.earStyle ?? 'cat';
      const earScale = skel.earScale ?? [1, 1, 1];
      const earOuterMat = resolveMaterial(model, skel.earMaterial ?? 'fur');
      const earInnerMat = resolveMaterial(model, skel.earInnerMaterial ?? skel.earMaterial ?? 'fur');
      const earTrimMat = skel.earTrimMaterial ? resolveMaterial(model, skel.earTrimMaterial) : null;

      for (const [earObj, side] of [
        [sk.earL, 1],
        [sk.earR, -1],
      ] as const) {
        const em = buildEarMesh(earObj.base, earObj.tip, sk.headAxes, side, earStyle, earScale);
        emitTriangleMesh(
          items,
          shadows,
          em.verts,
          em.tris,
          em.faceMats,
          [earOuterMat, earInnerMat],
          outlineW,
          outlineColor,
          floorY,
          {
            depthBias: 1.5,
            trimEdges: em.trimEdges,
            trimColor: earTrimMat?.fill,
            trimWidth: 1.85,
            outlineScale: 0.92,
            castShadow: false,
          }
        );
      }
    }
  }

  // 2. Emit All Declarative 3D Parts + Dynamic Weapon Parts
  const emitPrimitive = (part: Rig3DPrimitive, overrideBone?: Rig3DBoneName) => {
    if (part.visibleWhen && !part.visibleWhen.includes(stateTag)) return;
    if (part.hiddenWhen && part.hiddenWhen.includes(stateTag)) return;

    const boneName = overrideBone ?? part.bone;
    const mirrorPasses = part.mirrorX ? [false, true] : [false];

    for (const mirror of mirrorPasses) {
      let targetBone = boneName;
      if (mirror) {
        if (targetBone.startsWith('legFL')) targetBone = targetBone.replace('legFL', 'legFR') as Rig3DBoneName;
        else if (targetBone.startsWith('legFR')) targetBone = targetBone.replace('legFR', 'legFL') as Rig3DBoneName;
        else if (targetBone.startsWith('legBL')) targetBone = targetBone.replace('legBL', 'legBR') as Rig3DBoneName;
        else if (targetBone.startsWith('legBR')) targetBone = targetBone.replace('legBR', 'legBL') as Rig3DBoneName;
        else if (targetBone === 'earL') targetBone = 'earR';
        else if (targetBone === 'earR') targetBone = 'earL';
      }

      const f = frames[targetBone];
      if (!f) continue;

      const mat = resolveMaterial(model, part.material, part.shade, part.trim);
      const trimMat = part.trim ? resolveMaterial(model, part.trim) : null;
      const trimColor = trimMat ? trimMat.fill : mat.trim;
      const bias = part.depthBias ?? 0;
      const doOutline = part.outline !== false;
      const outW = outlineW * (part.outlineScale ?? 1);
      // Only mirror coordinates within symmetric center bones; paired limb bones already sit on opposite X sides!
      const mirrorCoords =
        mirror && targetBone === boneName;
      const mx = mirrorCoords ? -1 : 1;

      if (part.type === 'ellipsoid') {
        const p = part as Rig3DEllipsoidPart;
        const c = framePoint(f, [p.pos[0] * mx, p.pos[1], p.pos[2]]);
        const rot: Vec3Tuple | undefined = p.rot
          ? [p.rot[0], p.rot[1] * mx, p.rot[2] * mx]
          : undefined;
        const ax = frameDir(f, rotateEuler([1, 0, 0], rot));
        const ay = frameDir(f, rotateEuler([0, 1, 0], rot));
        const az = frameDir(f, rotateEuler([0, 0, 1], rot));
        const ell = projectEllipsoid2D(c, ax, ay, az, p.radius[0], p.radius[1], p.radius[2]);
        const sh = projectShadow(c, floorY);
        shadows.push({ kind: 'ellipse', cx: sh.u, cy: sh.v, rx: p.radius[0] * 0.9, ry: p.radius[2] * 0.9 * SE, rot: 0, h: sh.h });
        items.push({
          depth: ell.depth + bias,
          sticker: (ctx) => {
            ctx.beginPath();
            ctx.ellipse(ell.cx, ell.cy, ell.rx, ell.ry, ell.rot, 0, TAU);
            ctx.fill();
            ctx.stroke();
          },
          render: (ctx) => {
            drawCelEllipse(ctx, ell.cx, ell.cy, ell.rx, ell.ry, ell.rot, mat, doOutline ? outW : 0, outlineColor, doOutline);
          },
        });
      } else if (part.type === 'capsule') {
        const p = part as Rig3DCapsulePart;
        const a = framePoint(f, [p.from[0] * mx, p.from[1], p.from[2]]);
        const b = framePoint(f, [p.to[0] * mx, p.to[1], p.to[2]]);
        emitOrganicChain(
          items,
          shadows,
          [
            { p: a, r: p.r0 },
            { p: b, r: p.r1 },
          ],
          mat,
          doOutline ? outW : 0,
          outlineColor,
          floorY,
          undefined,
          bias
        );
      } else if (part.type === 'tuft') {
        const p = part as Rig3DTuftPart;
        const tm = buildTuftMesh(f, p, mirrorCoords, swayPhase);
        emitTriangleMesh(items, shadows, tm.verts, tm.tris, null, [mat], outlineW, outlineColor, floorY, {
          depthBias: bias,
          trimEdges: tm.trimEdges,
          trimColor,
          drawOutline: doOutline,
          outlineScale: part.outlineScale ?? 0.9,
          castShadow: true,
        });
      } else if (part.type === 'ribbon') {
        const p = part as Rig3DRibbonPart;
        const rm = buildRibbonMesh(f, p, mirrorCoords, swayPhase);
        emitTriangleMesh(items, shadows, rm.verts, rm.tris, null, [mat], outlineW, outlineColor, floorY, {
          doubleSided: p.doubleSided !== false,
          depthBias: bias,
          trimEdges: rm.trimEdges,
          trimColor,
          trimWidth: 2.0,
          drawOutline: doOutline,
          outlineScale: part.outlineScale ?? 0.9,
          castShadow: false,
        });
      } else if (part.type === 'band') {
        const p = part as Rig3DBandPart;
        let a = f.a;
        let b = f.b;
        let r0 = f.r0 ?? 7.5;
        let r1 = f.r1 ?? 6.2;
        if (!a || !b) {
          if (targetBone === 'chest' || targetBone === 'spine' || targetBone === 'pelvis') {
            a = sk.pelvis;
            b = sk.chest;
            r0 = skel.torsoRadii?.[0] ?? 16.5;
            r1 = skel.torsoRadii?.[2] ?? 16.5;
          } else if (targetBone === 'neck') {
            a = sk.chest;
            b = sk.head;
            r0 = skel.torsoRadii?.[2] ?? 15.5;
            r1 = skel.torsoRadii?.[3] ?? 12.0;
          } else if (targetBone === 'tail' && tailFrames.length >= 2) {
            const idx = clamp(Math.floor(p.t * (tailFrames.length - 2)), 0, tailFrames.length - 2);
            a = sk.tail[idx];
            b = sk.tail[idx + 1];
            r0 = 5.5;
            r1 = 5.5;
          } else {
            a = add3(f.o, f.y, -6);
            b = add3(f.o, f.y, 6);
          }
        }
        const bm = buildBandMesh(a, b, r0, r1, p.t, p.width, p.radiusScale ?? 1.09, p.radius, Boolean(trimColor));
        emitTriangleMesh(items, shadows, bm.verts, bm.tris, null, [mat], outlineW, outlineColor, floorY, {
          depthBias: bias + 1.1,
          trimEdges: bm.trimEdges,
          trimColor,
          trimWidth: p.trimWidth ?? 1.75,
          drawOutline: doOutline,
          outlineScale: part.outlineScale ?? 0.82,
          castShadow: false,
        });
      } else if (part.type === 'mesh') {
        const p = part as Rig3DMeshPart;
        const sc: Vec3Tuple = Array.isArray(p.scale)
          ? p.scale
          : [p.scale ?? 1, p.scale ?? 1, p.scale ?? 1];
        const pos = p.pos ?? [0, 0, 0];
        const rot: Vec3Tuple | undefined = p.rot
          ? [p.rot[0], p.rot[1] * mx, p.rot[2] * mx]
          : undefined;
        const worldVerts = p.vertices.map((v) => {
          const scaled: Vec3Tuple = [v[0] * sc[0] * mx, v[1] * sc[1], v[2] * sc[2]];
          const rotated = rotateEuler(scaled, rot);
          return framePoint(f, [rotated[0] + pos[0] * mx, rotated[1] + pos[1], rotated[2] + pos[2]]);
        });
        const tris: number[] = [];
        for (const face of p.faces) {
          for (let i = 1; i < face.length - 1; i++) {
            if (mirrorCoords) tris.push(face[0], face[i + 1], face[i]);
            else tris.push(face[0], face[i], face[i + 1]);
          }
        }
        emitTriangleMesh(items, shadows, worldVerts, tris, null, [mat], outlineW, outlineColor, floorY, {
          doubleSided: p.doubleSided,
          depthBias: bias,
          trimEdges: p.trimEdges,
          trimColor,
          trimWidth: p.id === 'blade-obsidian' ? 1.05 : 1.45,
          drawOutline: doOutline,
          outlineScale: part.outlineScale ?? 0.95,
          castShadow: true,
        });
      } else if (part.type === 'meshFile') {
        const p = part as Rig3DMeshFilePart;
        const compiledList = externalMeshes.get(p.file);
        if (!compiledList) continue;
        const sc: Vec3Tuple = Array.isArray(p.scale)
          ? p.scale
          : [p.scale ?? 1, p.scale ?? 1, p.scale ?? 1];
        const pos = p.pos ?? [0, 0, 0];
        const rot: Vec3Tuple | undefined = p.rot
          ? [p.rot[0], p.rot[1] * mx, p.rot[2] * mx]
          : undefined;

        for (const cm of compiledList) {
          const vCount = cm.vertices.length / 3;
          const worldVerts: V3[] = new Array(vCount);
          for (let i = 0; i < vCount; i++) {
            const scaled: Vec3Tuple = [
              cm.vertices[i * 3] * sc[0] * mx,
              cm.vertices[i * 3 + 1] * sc[1],
              cm.vertices[i * 3 + 2] * sc[2],
            ];
            const rotated = rotateEuler(scaled, rot);
            worldVerts[i] = framePoint(f, [rotated[0] + pos[0] * mx, rotated[1] + pos[1], rotated[2] + pos[2]]);
          }
          const tris = mirrorCoords
            ? (() => {
                const flipped = new Uint32Array(cm.triangles.length);
                for (let i = 0; i < cm.triangles.length; i += 3) {
                  flipped[i] = cm.triangles[i];
                  flipped[i + 1] = cm.triangles[i + 2];
                  flipped[i + 2] = cm.triangles[i + 1];
                }
                return flipped;
              })()
            : cm.triangles;

          const useMats = p.material && p.material !== 'auto' ? [mat] : cm.materials;
          const useFaceMats = p.material && p.material !== 'auto' ? null : cm.faceMaterials;

          emitTriangleMesh(items, shadows, worldVerts, tris, useFaceMats, useMats, outlineW, outlineColor, floorY, {
            doubleSided: p.doubleSided ?? cm.doubleSided,
            depthBias: bias + (cm.depthBias ?? 0),
            trimEdges: cm.trimEdges,
            trimColor,
            drawOutline: doOutline,
            outlineScale: part.outlineScale ?? cm.outlineScale ?? 0.9,
            castShadow: true,
          });
        }
      }
    }
  };

  for (const part of model.parts) {
    emitPrimitive(part);
  }
  if (weaponVisible && model.weapon) {
    for (const part of model.weapon.parts) {
      emitPrimitive(part, 'weapon');
    }
  }

  // Sort all 3D primitives back-to-front by true isometric camera depth
  items.sort((a, b) => a.depth - b.depth);

  // ==================== EXECUTE CANVAS RENDER PASSES ====================
  ctx.save();
  ctx.translate(opts.x || 0, opts.y || 0);
  ctx.scale(scale, scale);

  // Pass 1: Soft True-3D Projected Ground Shadow
  if (opts.shadow !== false) {
    const shAlpha = clamp(pose.shadow?.alpha ?? 1, 0, 1) * 0.16;
    const shScale = pose.shadow?.scale ?? 1;
    if (shAlpha > 0.002 && shadows.length > 0) {
      const layers = 4;
      const ox = pose.root.x;
      const oz = pose.root.z * SE - floorY * CE;
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(1 - shAlpha, 1 / layers)).toFixed(4)})`;
      for (let l = 0; l < layers; l++) {
        const expand = mix(-1.8, 3.2, l / (layers - 1));
        ctx.beginPath();
        for (const sh of shadows) {
          if (sh.kind === 'ellipse' && sh.cx !== undefined && sh.cy !== undefined) {
            const rx = Math.max(1.5, (sh.rx ?? 10) * shScale + expand * (0.6 + sh.h / 45));
            const ry = Math.max(1.0, (sh.ry ?? 4) * shScale + expand * SE * (0.6 + sh.h / 45));
            const cx = ox + (sh.cx - ox) * shScale;
            const cy = oz + (sh.cy - oz) * shScale;
            ctx.moveTo(cx + rx, cy);
            ctx.ellipse(cx, cy, rx, ry, sh.rot ?? 0, 0, TAU);
          }
        }
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Pass 2: Back FX (stars behind head, purr arcs, rear paw burst)
  if (opts.fx !== false && drawCatFx) {
    drawCatFx(ctx, pose, { layer: 'back' }, sk);
  }

  // Pass 3: Unified `#F6F6F3` Paper-Sticker Halo around entire 3D silhouette
  if (opts.outline !== false && stickerW > 0) {
    ctx.save();
    ctx.fillStyle = stickerColor;
    ctx.strokeStyle = stickerColor;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = (outlineW + stickerW) * 2;
    for (const item of items) {
      item.sticker(ctx);
    }
    ctx.restore();
  }

  // Pass 4: Back-to-Front Depth-Sorted 3D Body, Fur, Mane, Armor, Tail, & Weapon
  for (const item of items) {
    item.render(ctx);
  }

  // Pass 5: 3D Skull-Projected Face (Snout Nose, Open Mouth & Fangs, Eyes/Blush/Dizzy, Spinner)
  drawRig3DFace(ctx, sk, pose, model, frames.head, outlineColor);

  // Pass 6: Front FX (Destined Death Slash, Custom Hand-Drawn Comic Speech Bubble, Hearts/Stars/Zzz)
  if (opts.fx !== false) {
    const fx = pose.fx || ({} as CatPoseData['fx']);
    const impL = fx.impactL || 0;
    const impR = fx.impactR || 0;
    const isAttackState = stateTag === 'pawLeft' || stateTag === 'pawRight' || stateTag === 'pawBoth';
    const slashPower = Math.max(impL, impR, isAttackState ? 0.55 : 0);

    if (model.fxTheme?.style === 'destined-death' && slashPower > 0.05 && weaponStrikePoint) {
      drawDestinedDeathSlash(
        ctx,
        weaponStrikePoint,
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

    if (drawCatFx) {
      // Suppress CatRig's hardcoded 'MEOW!' when our 3D pet defines custom speech words (e.g. 'AWOO!')
      const fxPose = customSpeech
        ? { ...pose, fx: { ...fx, meow: 0 } }
        : pose;
      drawCatFx(ctx, fxPose, { layer: 'front', view: viewLocal }, sk);
    }

    if (customSpeech && (fx.meow || 0) > 0.01) {
      const loud = fx.loud == null ? 1 : clamp(fx.loud, 0, 1);
      const word = loud > 0.5 ? customSpeech.loud : customSpeech.soft;
      drawHandBubble(
        ctx,
        sk.head,
        sk.headAxes.z.x,
        word,
        clamp(fx.meow, 0, 1),
        loud,
        fx.boil || 0,
        viewLocal
      );
    }
  }

  // Pass 7: Real 3D Skeleton Debug Overlay (`Show bones`)
  if (opts.debug) {
    drawRig3DBones(ctx, sk, frames.weapon, weaponVisible, scale);
  }

  ctx.restore();
  return sk;
}

/**
 * Renders a crisp real-time 3D close-up portrait avatar of any `rig3d` pet (for topbar, `#pets` cards, etc.).
 */
export function renderRig3DAvatar(
  ctx: CanvasRenderingContext2D,
  size: number,
  model: Rig3DModelSpec,
  externalMeshes: Map<string, CompiledMesh3D[]>,
  sitPose: CatPoseData,
  solveSkeleton: (p: CatPoseData) => CatSkeleton
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.48, 0, TAU);
  ctx.clip();

  // Warm subtle medallion backdrop so white-furred 3D pets pop sharply in circular buttons
  const useDarkBg = model.sdfRig?.armorStyle === 'maliketh' || model.fxTheme?.style === 'destined-death';
  const bg = useDarkBg ? ['#362229', '#1b151a'] : ['#dcdad5', '#c8c5be'];
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.44, size * 0.08, size * 0.5, size * 0.5, size * 0.52);
  grad.addColorStop(0, bg[0]);
  grad.addColorStop(1, bg[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const pose: CatPoseData = {
    ...sitPose,
    root: { ...sitPose.root, yaw: -0.44 },
    head: { ...sitPose.head, yaw: 0.14, pitch: -0.06 },
  };

  drawRig3DAnimal(
    ctx,
    model,
    externalMeshes,
    pose,
    {
      x: size * (model.sdfRig ? 0.45 : 0.5),
      y: size * (model.sdfRig ? 1.24 : 1.38),
      scale: size * (model.sdfRig ? 0.0124 : 0.0132),
      clip: 'sit',
      shadow: false,
      outline: true,
      fx: false,
    },
    solveSkeleton
  );

  ctx.restore();
}
