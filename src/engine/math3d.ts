import type { Vec3 } from './types';

export const TAU = Math.PI * 2;
export const CAM_PITCH = 0.44; // ~25.2 deg downward tilt matching circular floor dial

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;
}

export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

/** Rotate around X axis (roll around animal forward axis) */
export function rotX(v: Vec3, rad: number): Vec3 {
  if (Math.abs(rad) < 1e-6) return v;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: v.x,
    y: v.y * c - v.z * s,
    z: v.y * s + v.z * c,
  };
}

/** Rotate around Z axis (pitch nose up/down) */
export function rotZ(v: Vec3, rad: number): Vec3 {
  if (Math.abs(rad) < 1e-6) return v;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: v.x * c - v.y * s,
    y: v.x * s + v.y * c,
    z: v.z,
  };
}

/** Rotate around Y axis (yaw facing direction) */
export function rotY(v: Vec3, rad: number): Vec3 {
  if (Math.abs(rad) < 1e-6) return v;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: v.x * c - v.z * s,
    y: v.y,
    z: v.x * s + v.z * c,
  };
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number; // larger = closer to viewer
  persp: number; // gentle perspective scale factor
}

/**
 * Project a 3D point in animal-local coordinates (+x forward, +y up, +z animal-right)
 * to 2D canvas screen coordinates given facing yaw:
 *   yaw = 0       -> facing screen Right
 *   yaw = +PI/2   -> facing screen Down (toward camera)
 *   yaw = PI      -> facing screen Left
 *   yaw = -PI/2   -> facing screen Up (away from camera)
 */
export function projectPoint(
  p: Vec3,
  yaw: number,
  originX: number,
  originY: number,
  scale: number,
  camPitch = CAM_PITCH
): ProjectedPoint {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const wx = p.x * cy - p.z * sy;
  const wz = p.x * sy + p.z * cy;
  const wy = p.y;

  const cp = Math.cos(camPitch);
  const sp = Math.sin(camPitch);

  const depth = wz * cp + wy * sp;
  const persp = 1 / (1 - clamp(depth * 0.085, -0.35, 0.35));

  return {
    x: originX + wx * scale * persp,
    y: originY + (-wy * cp + wz * sp) * scale * persp,
    depth,
    persp,
  };
}

/**
 * Project a 3D direction vector (for face normal visibility & foreshortening).
 */
export function projectDirection(dir: Vec3, yaw: number, camPitch = CAM_PITCH): Vec3 {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const wx = dir.x * cy - dir.z * sy;
  const wz = dir.x * sy + dir.z * cy;
  const wy = dir.y;
  const cp = Math.cos(camPitch);
  const sp = Math.sin(camPitch);
  return {
    x: wx,
    y: -wy * cp + wz * sp,
    z: wz * cp + wy * sp,
  };
}

/**
 * Simple 2-bone analytical IK solver in animal space for legs, keeping joints natural.
 */
export function solveLegChain(
  root: Vec3,
  paw: Vec3,
  kneeForwardBias: number,
  outwardBias: number,
  legScale = 1
): { root: Vec3; mid: Vec3; lower: Vec3; paw: Vec3 } {
  const d = sub3(paw, root);
  const dist = Math.hypot(d.x, d.y, d.z) || 0.001;
  const maxLen = 0.56 * legScale;
  const bend = clamp(1 - dist / maxLen, 0.06, 0.65);

  const mid = {
    x: lerp(root.x, paw.x, 0.38) + kneeForwardBias * bend * 0.24 * legScale,
    y: lerp(root.y, paw.y, 0.36) + 0.03 * legScale,
    z: lerp(root.z, paw.z, 0.42) + outwardBias * 0.03,
  };
  const lower = {
    x: lerp(root.x, paw.x, 0.72) - kneeForwardBias * bend * 0.14 * legScale,
    y: lerp(root.y, paw.y, 0.72) + 0.015 * legScale,
    z: lerp(root.z, paw.z, 0.76) + outwardBias * 0.015,
  };
  return { root, mid, lower, paw };
}
