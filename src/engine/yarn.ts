import { CatRig } from './catRuntime';

const TAU = Math.PI * 2;
const SE = Math.sin(CatRig.ELEVATION); // sin(22°) ≈ 0.3746
const CE = Math.cos(CatRig.ELEVATION); // cos(22°) ≈ 0.9272
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

interface TailNode {
  x: number;
  z: number;
}

interface StrandRing {
  ax: number;
  ay: number;
  az: number;
  offset: number; // latitude offset along normal (-0.75..0.75)
}

// 3D thread bundles wrapped cleanly around the sphere in multiple great/small-circle planes
const STRAND_RINGS: StrandRing[] = (() => {
  const axes: [number, number, number][] = [
    [0.25, 0.85, 0.46],
    [-0.82, 0.32, 0.48],
    [0.62, -0.45, 0.64],
    [0.12, 0.44, -0.89],
  ];
  const out: StrandRing[] = [];
  for (const [ax, ay, az] of axes) {
    const l = Math.hypot(ax, ay, az) || 1;
    for (const off of [-0.52, -0.18, 0.18, 0.52]) {
      out.push({ ax: ax / l, ay: ay / l, az: az / l, offset: off });
    }
  }
  return out;
})();

export type ToyBallVariant = 'yarn' | 'deathroot';

export interface YarnBounds {
  left: number;
  right: number;
  topFloorZ: number;
  bottomFloorZ: number;
}

/**
 * True 3D isometric yarn ball matching cat-cursor-xi.vercel.app:
 * - Lives on isometric floor coordinates (x, y >= 0 bounce height, z floor depth)
 * - 3x3 3D rotation matrix for realistic rolling thread bundles in every direction
 * - 15-vertex floor-resting tail string with natural sinusoidal curl
 * - Ballistic gravity, bounce, rolling friction, wall restitution, paw-kick impulse,
 *   walk/run chest collision pushing, and smooth paw-grip carrying.
 */
export class YarnBall {
  /** Floor X coordinate (CSS px). */
  x: number;
  /** Vertical bounce height above floor (>= 0). */
  y = 0;
  /** Floor depth Z coordinate (screen floor Y = z * sin(22°)). */
  z: number;

  vx = 0;
  vy = 0;
  vz = 0;

  /** Visual radius in CSS px (`17 * yarnScale`, ~20px at 1280x720). */
  radius = 20;
  dragging = false;
  /** Visual skin: classic golden yarn ball or Elden Ring pitch-black Deathroot (死根) for Maliketh. */
  variant: ToyBallVariant = 'yarn';

  /** 3x3 column/row orthonormal rotation matrix for 3D ball rolling. */
  private mat = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  private tail: TailNode[] = [];
  private dragOffX = 0;
  private dragOffZ = 0;

  constructor(screenX = 350, screenFloorY = 420, scale = 1.15) {
    this.radius = 17 * scale;
    this.x = screenX;
    this.z = screenFloorY / SE;
    this.resetTail();
  }

  /** Screen-space center of the yarn ball sphere. */
  get screenX(): number {
    return this.x;
  }

  get screenY(): number {
    return this.z * SE - (this.y + this.radius) * CE;
  }

  /** Screen-space floor contact point directly underneath the ball. */
  get floorY(): number {
    return this.z * SE;
  }

  /** Horizontal speed on the floor plane. */
  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  setVisualScale(scale: number): void {
    this.radius = clamp(17 * scale, 13, 28);
  }

  setVariant(variant: ToyBallVariant): void {
    this.variant = variant;
  }

  private getBounds(width: number, height: number): YarnBounds {
    const r = this.radius;
    const topPx = (width <= 520 ? 64 : 76) + r * 2.1;
    const bottomInset = width <= 1080 ? 222 : 148;
    const bottomPx = Math.max(topPx + 60, height - bottomInset);
    return {
      left: r + 14,
      right: Math.max(r + 30, width - r - 14),
      topFloorZ: topPx / SE,
      bottomFloorZ: bottomPx / SE,
    };
  }

  resetTail(): void {
    const r = this.radius;
    this.tail = [];
    for (let u = 0; u < 15; u++) {
      this.tail.push({
        x: this.x + r * 0.2 + u * r * 0.2,
        z: this.z + r * 0.5 + Math.sin(u * 0.62) * r * 0.42,
      });
    }
  }

  repositionIfNeeded(width: number, height: number): void {
    const b = this.getBounds(width, height);
    if (this.x < b.left || this.x > b.right || this.z < b.topFloorZ || this.z > b.bottomFloorZ) {
      this.x = clamp(width * 0.28, b.left, b.right);
      this.z = clamp((height * 0.56) / SE, b.topFloorZ, b.bottomFloorZ);
      this.y = 0;
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.resetTail();
    }
  }

  /**
   * Exact hit-testing matching cat-cursor-xi:
   * - `mode === 'aim'`: generous `r + 34` aim zone (prevents accidental body bump when aiming to click)
   * - Moving yarn (`speed > 25`): wide catch zone `r + 130`
   * - Normal: `r + 14` (mouse) / `r + 20` (touch), OR within `12px` of any tail vertex.
   */
  hitTest(px: number, py: number, mode: 'mouse' | 'touch' | 'aim' = 'mouse'): boolean {
    const cx = this.screenX;
    const cy = this.screenY;
    const dist = Math.hypot(px - cx, py - cy);
    if (mode === 'aim') return dist < this.radius + 34;
    if (this.speed > 25 && dist < this.radius + 130) return true;
    const pad = mode === 'touch' ? 20 : 14;
    if (dist < this.radius + pad) return true;
    for (const node of this.tail) {
      if (Math.hypot(px - node.x, py - (node.z * SE - 1.5)) <= 12) return true;
    }
    return false;
  }

  /** Apply an impulse push/kick in floor coordinates + upward hop velocity. */
  push(dvx: number, dvz: number, dvy = 0): void {
    this.vx += dvx;
    this.vz += dvz;
    if (dvy > 0) this.vy = Math.max(this.vy, dvy);
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 1500) {
      const k = 1500 / sp;
      this.vx *= k;
      this.vz *= k;
    }
  }

  /**
   * Bat / kick the yarn ball when the cat's paw strikes near it (`controller.on('hit')`).
   * Matches exact cat-cursor-xi impulse math (`Q = (760 + 160*scale) * (both ? 1.4 : 1)`, `vy = 210`).
   */
  applyPawHit(
    hitX: number,
    hitY: number,
    catYaw: number,
    side: 'left' | 'right' | 'both',
    catScale: number
  ): boolean {
    const hitZ = hitY / SE;
    const dx = this.x - hitX;
    const dz = this.z - hitZ;
    const dist = Math.hypot(dx, dz);
    if (dist > this.radius + 26 * catScale) return false;

    const sideOff = side === 'both' ? 0 : side === 'left' ? -0.22 : 0.22;
    const ang = catYaw + sideOff;
    let dirX = Math.sin(ang);
    let dirZ = Math.cos(ang);
    if (dist > 4) {
      dirX += (dx / dist) * 0.45;
      dirZ += (dz / dist) * 0.45;
    }
    const len = Math.hypot(dirX, dirZ) || 1;
    dirX /= len;
    dirZ /= len;

    this.vx *= 0.2;
    this.vz *= 0.2;
    const q = (760 + 160 * catScale) * (side === 'both' ? 1.4 : 1);
    this.push(dirX * q, dirZ * q, 210);
    return true;
  }

  /**
   * Collide and nudge/push the yarn ball when the cat walks or runs into it.
   */
  collideWithCat(
    catX: number,
    catFloorY: number,
    catYaw: number,
    catVx: number,
    catVz: number,
    catScale: number,
    boundsW: number,
    boundsH: number
  ): boolean {
    if (this.y > this.radius * 1.5) return false;
    const chestX = catX + Math.sin(catYaw) * 6 * catScale;
    const chestZ = catFloorY / SE + Math.cos(catYaw) * 6 * catScale;
    const dx = this.x - chestX;
    const dz = this.z - chestZ;
    const minDist = 13 * catScale + this.radius;
    const dist = Math.hypot(dx, dz);
    if (dist >= minDist || dist < 1e-4) return false;

    const nx = dx / dist;
    const nz = dz / dist;
    const overlap = minDist - dist;
    const ox = this.x;
    const oz = this.z;

    const b = this.getBounds(boundsW, boundsH);
    this.x = clamp(this.x + nx * overlap, b.left, b.right);
    this.z = clamp(this.z + nz * overlap, b.topFloorZ, b.bottomFloorZ);
    this.rollBy(this.x - ox, this.z - oz);

    // Closing relative speed along normal
    const relSpeed = (catVx - this.vx) * nx + (catVz - this.vz) * nz;
    if (relSpeed > 0) {
      this.push(nx * relSpeed * 1.12, nz * relSpeed * 1.12, relSpeed > 500 ? 90 : 0);
    }
    this.updateTail();
    return true;
  }

  startDrag(px: number, py: number): void {
    this.dragging = true;
    this.dragOffX = this.x - px;
    this.dragOffZ = this.z - (py + this.radius * CE) / SE;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.y = 0;
  }

  /**
   * Smoothly carries the yarn ball while gripped by the cat's front paws
   * (used for both manual drag and autonomous `Drag yarn` demo).
   */
  carry(
    targetFloorX: number,
    targetFloorY: number,
    dt: number,
    blendAlpha: number,
    boundsW: number,
    boundsH: number
  ): void {
    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    const b = this.getBounds(boundsW, boundsH);
    const tx = clamp(targetFloorX, b.left, b.right);
    const tz = clamp(targetFloorY / SE, b.topFloorZ, b.bottomFloorZ);
    const k = clamp(blendAlpha, 0.08, 1);
    const ox = this.x;
    const oz = this.z;
    this.x += (tx - this.x) * k;
    this.z += (tz - this.z) * k;
    this.y *= Math.exp(-safeDt / 0.04);
    this.vy = 0;

    const dx = this.x - ox;
    const dz = this.z - oz;
    // Estimate instantaneous carry velocity so releasing lets the user fling the yarn
    const instVx = dx / safeDt;
    const instVz = dz / safeDt;
    const velSmooth = 1 - Math.exp(-safeDt / 0.04);
    this.vx += (instVx - this.vx) * velSmooth;
    this.vz += (instVz - this.vz) * velSmooth;
    this.rollBy(dx, dz);
    this.updateTail();
  }

  moveDrag(px: number, py: number, dt: number, boundsW: number, boundsH: number): void {
    if (!this.dragging) return;
    const targetX = px + this.dragOffX;
    const targetFloorY = (py + this.radius * CE) + this.dragOffZ * SE - this.radius * CE;
    this.carry(targetX, targetFloorY, dt, 0.85, boundsW, boundsH);
  }

  endDrag(zeroVelocity = false): void {
    this.dragging = false;
    if (zeroVelocity) {
      this.vx = 0;
      this.vz = 0;
      this.vy = 0;
      return;
    }
    const sp = Math.hypot(this.vx, this.vz);
    if (sp < 60) {
      this.vx = 0;
      this.vz = 0;
    } else if (sp > 1100) {
      const k = 1100 / sp;
      this.vx *= k;
      this.vz *= k;
    }
  }

  /** Rotate 3x3 orientation matrix around horizontal floor axis perpendicular to displacement `(dx, dz)`. */
  private rollBy(dx: number, dz: number): void {
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return;
    const angle = dist / Math.max(6, this.radius);
    // Rolling along +x rotates around +z; rolling along +z rotates around -x
    const ux = -dz / dist;
    const uy = 0;
    const uz = dx / dist;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const t = 1 - c;

    // Rodrigues rotation matrix R
    const r00 = t * ux * ux + c;
    const r01 = t * ux * uy - s * uz;
    const r02 = t * ux * uz + s * uy;
    const r10 = t * ux * uy + s * uz;
    const r11 = t * uy * uy + c;
    const r12 = t * uy * uz - s * ux;
    const r20 = t * ux * uz - s * uy;
    const r21 = t * uy * uz + s * ux;
    const r22 = t * uz * uz + c;

    const m = this.mat;
    const next = [
      r00 * m[0] + r01 * m[3] + r02 * m[6],
      r00 * m[1] + r01 * m[4] + r02 * m[7],
      r00 * m[2] + r01 * m[5] + r02 * m[8],
      r10 * m[0] + r11 * m[3] + r12 * m[6],
      r10 * m[1] + r11 * m[4] + r12 * m[7],
      r10 * m[2] + r11 * m[5] + r12 * m[8],
      r20 * m[0] + r21 * m[3] + r22 * m[6],
      r20 * m[1] + r21 * m[4] + r22 * m[7],
      r20 * m[2] + r21 * m[5] + r22 * m[8],
    ];
    this.mat = next;
  }

  private updateTail(): void {
    if (this.tail.length === 0) return;
    const r = this.radius;
    let px = this.x;
    let pz = this.z;

    for (let u = 0; u < this.tail.length; u++) {
      const node = this.tail[u];
      const segLen = u === 0 ? r * 0.55 : r * 0.24;
      const dx = node.x - px;
      const dz = node.z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist > segLen && dist > 1e-4) {
        const ux = dx / dist;
        const uz = dz / dist;
        const stretch = Math.min(dist - segLen, segLen);
        const curl = stretch * 0.5 * Math.sin(u * 0.75);
        node.x = px + ux * segLen - uz * curl;
        node.z = pz + uz * segLen + ux * curl;
      }
      px = node.x;
      pz = node.z;
    }
  }

  update(dt: number, boundsW: number, boundsH: number, externallyCarried = false): void {
    const safeDt = clamp(dt, 0, 0.05);
    const b = this.getBounds(boundsW, boundsH);

    if (!this.dragging && !externallyCarried) {
      // Gravity & floor bounce
      if (this.y > 0 || this.vy !== 0) {
        this.vy -= 1500 * safeDt;
        this.y += this.vy * safeDt;
        if (this.y <= 0) {
          this.y = 0;
          if (this.vy < -90) {
            this.vy = -this.vy * 0.42;
          } else {
            this.vy = 0;
          }
        }
      }

      // Exponential + linear rolling friction on the floor
      const sp = Math.hypot(this.vx, this.vz);
      if (sp > 1e-3) {
        const nextSp = Math.max(0, sp * Math.exp(-1.05 * safeDt) - 46 * safeDt);
        const k = nextSp / sp;
        this.vx *= k;
        this.vz *= k;
      } else {
        this.vx = 0;
        this.vz = 0;
      }

      const ox = this.x;
      const oz = this.z;
      this.x += this.vx * safeDt;
      this.z += this.vz * safeDt;

      // Wall bounce with 0.72 restitution
      if (this.x < b.left) {
        this.x = b.left;
        this.vx = Math.abs(this.vx) * 0.72;
      } else if (this.x > b.right) {
        this.x = b.right;
        this.vx = -Math.abs(this.vx) * 0.72;
      }
      if (this.z < b.topFloorZ) {
        this.z = b.topFloorZ;
        this.vz = Math.abs(this.vz) * 0.72;
      } else if (this.z > b.bottomFloorZ) {
        this.z = b.bottomFloorZ;
        this.vz = -Math.abs(this.vz) * 0.72;
      }

      this.rollBy(this.x - ox, this.z - oz);
      this.updateTail();
    }
  }

  private traceTail(ctx: CanvasRenderingContext2D): void {
    if (this.tail.length === 0) return;
    ctx.beginPath();
    const startX = this.x;
    const startY = this.z * SE - 2;
    ctx.moveTo(startX, startY);
    for (let i = 0; i < this.tail.length - 1; i++) {
      const cur = this.tail[i];
      const nxt = this.tail[i + 1];
      const cx = cur.x;
      const cy = cur.z * SE - 1.5;
      const mx = (cur.x + nxt.x) * 0.5;
      const my = ((cur.z + nxt.z) * 0.5) * SE - 1.5;
      ctx.quadraticCurveTo(cx, cy, mx, my);
    }
    const last = this.tail[this.tail.length - 1];
    ctx.lineTo(last.x, last.z * SE - 1.5);
  }

  render(ctx: CanvasRenderingContext2D, alpha = 1): void {
    const safeAlpha = clamp(alpha, 0, 1);
    if (safeAlpha <= 0.005) return;

    if (this.variant === 'deathroot') {
      this.renderDeathroot(ctx, safeAlpha);
      return;
    }

    const r = this.radius;
    const cx = this.screenX;
    const cy = this.screenY;

    ctx.save();
    if (safeAlpha < 0.999) {
      ctx.globalAlpha *= safeAlpha;
    }

    // 1. 6-layer concentric soft isometric floor shadow (shifts subtly with bounce height y)
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.03)';
    const sx = this.x + r * 0.5 + this.y * 0.34;
    const sy = this.z * SE + r * 0.1 + this.y * 0.08;
    const airScale = Math.max(0.55, 1 - this.y * 0.004);
    for (let k = 0; k < 6; k++) {
      const rx = r * (1.22 - 0.12 * k) * airScale;
      const ry = rx * SE;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // 2. Unified #F6F6F3 sticker outline for floor tail + ball
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#F6F6F3';
    ctx.lineWidth = r * 0.135 + 5;
    this.traceTail(ctx);
    ctx.stroke();

    ctx.fillStyle = '#F6F6F3';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3.4, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 3. Floor-resting gold yarn tail
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#E9B53A';
    ctx.lineWidth = Math.max(2.2, r * 0.135);
    this.traceTail(ctx);
    ctx.stroke();
    ctx.restore();

    // 4. Yarn sphere + clipped 3D back-face-culled strand arcs
    ctx.save();
    ctx.fillStyle = '#E9B53A';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.clip();

    const m = this.mat;
    ctx.strokeStyle = '#B98717';
    ctx.lineWidth = Math.max(1.3, r * 0.085);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const steps = 22;
    for (const ring of STRAND_RINGS) {
      // Transform ring normal into world space via 3x3 mat
      const nx = m[0] * ring.ax + m[1] * ring.ay + m[2] * ring.az;
      const ny = m[3] * ring.ax + m[4] * ring.ay + m[5] * ring.az;
      const nz = m[6] * ring.ax + m[7] * ring.ay + m[8] * ring.az;

      // Orthonormal basis (u, v) perpendicular to normal n
      const refX = Math.abs(ny) < 0.9 ? 0 : 1;
      const refY = Math.abs(ny) < 0.9 ? 1 : 0;
      let ux = refY * nz;
      let uy = -refX * nz;
      let uz = refX * ny - refY * nx;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul;
      uy /= ul;
      uz /= ul;
      const vx = ny * uz - nz * uy;
      const vy = nz * ux - nx * uz;
      const vz = nx * uy - ny * ux;

      const ringR = Math.sqrt(Math.max(0.05, 1 - ring.offset * ring.offset));
      const offX = nx * ring.offset;
      const offY = ny * ring.offset;
      const offZ = nz * ring.offset;

      let drawing = false;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * TAU;
        const ca = Math.cos(a) * ringR;
        const sa = Math.sin(a) * ringR;
        const px3 = offX + ux * ca + vx * sa;
        const py3 = offY + uy * ca + vy * sa;
        const pz3 = offZ + uz * ca + vz * sa;
        // Isometric camera look direction is (0, SE, CE)
        const facing = py3 * SE + pz3 * CE;
        if (facing > -0.05) {
          const sx2 = cx + px3 * r;
          const sy2 = cy + (pz3 * SE - py3 * CE) * r;
          if (!drawing) {
            ctx.moveTo(sx2, sy2);
            drawing = true;
          } else {
            ctx.lineTo(sx2, sy2);
          }
        } else if (drawing) {
          ctx.stroke();
          ctx.beginPath();
          drawing = false;
        }
      }
      if (drawing) ctx.stroke();
    }

    ctx.restore();
    ctx.restore();
  }

  /**
   * Renders a single chibi charcoal-black Elden Ring **Deathroot (死根)** bulb matching the
   * reference illustration:
   * - Plump matte charcoal-black teardrop/onion bulb with crisp hand-drawn black ink outline
   * - Cute curling top root sprout that sways naturally with motion & rolling momentum
   * - 5 short stubby black root hairs along the bottom base
   * - Subtle upper-left matte highlight crescent & two tiny cute dark dot eyes on the front
   */
  private renderDeathroot(ctx: CanvasRenderingContext2D, safeAlpha: number): void {
    const r = this.radius;
    const cx = this.screenX;
    const cy = this.screenY;
    const m = this.mat;

    ctx.save();
    if (safeAlpha < 0.999) {
      ctx.globalAlpha *= safeAlpha;
    }

    // 1. Soft isometric contact shadow on the floor underneath the single Deathroot bulb
    ctx.save();
    const sx = this.x + r * 0.36 + this.y * 0.32;
    const sy = this.z * SE + r * 0.14 + this.y * 0.08;
    const airScale = Math.max(0.55, 1 - this.y * 0.004);
    ctx.fillStyle = 'rgba(20, 18, 24, 0.045)';
    for (let k = 0; k < 6; k++) {
      const rx = r * (1.22 - 0.11 * k) * airScale;
      const ry = rx * SE;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Gentle lively tilt from rolling/velocity (keeps the iconic upright teardrop silhouette readable!)
    const rollAngle = clamp(Math.atan2(m[1], m[4]) * 0.22 + this.vx * 0.00055, -0.42, 0.42);
    const sway = clamp(-this.vx * 0.0014 + Math.sin(m[0] * 3.1 + m[8] * 2.3) * 0.24, -0.65, 0.65);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rollAngle);

    // Helper: trace the cute plump onion/garlic teardrop bulb silhouette
    const traceBulb = (pad = 0) => {
      const rx = r * 1.0 + pad;
      const botY = r * 0.9 + pad;
      const topY = -r * 1.18 - pad;
      ctx.beginPath();
      ctx.moveTo(0, topY);
      ctx.bezierCurveTo(rx * 0.34, -r * 0.62, rx * 1.16, -r * 0.12, rx * 0.98, r * 0.42);
      ctx.bezierCurveTo(rx * 0.84, botY * 1.02, rx * 0.38, botY, 0, botY);
      ctx.bezierCurveTo(-rx * 0.38, botY, -rx * 0.84, botY * 1.02, -rx * 0.98, r * 0.42);
      ctx.bezierCurveTo(-rx * 1.16, -r * 0.12, -rx * 0.34, -r * 0.62, 0, topY);
      ctx.closePath();
    };

    const inkW = Math.max(1.9, r * 0.115);

    // 2. Short stubby black root hairs poking cleanly out of the bottom base (5 tiny bristles)
    ctx.save();
    ctx.strokeStyle = '#19171E';
    ctx.lineWidth = Math.max(1.5, r * 0.09);
    ctx.lineCap = 'round';
    const rootlets: Array<[number, number, number, number]> = [
      [-0.56, 0.72, -0.74, 1.08],
      [-0.28, 0.84, -0.34, 1.22],
      [0.0, 0.88, -0.02, 1.24],
      [0.28, 0.84, 0.36, 1.21],
      [0.55, 0.72, 0.74, 1.06],
    ];
    for (const [x0, y0, x1, y1] of rootlets) {
      ctx.beginPath();
      ctx.moveTo(x0 * r, y0 * r);
      ctx.quadraticCurveTo(
        ((x0 + x1) * 0.5 + sway * 0.08) * r,
        ((y0 + y1) * 0.5) * r,
        (x1 + sway * 0.12) * r,
        y1 * r
      );
      ctx.stroke();
    }
    ctx.restore();

    // 3. Cute curling whip-like top sprout curving gently out of the pointed crown!
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const tipCurlX = (0.34 + sway * 0.55) * r;
    const tipCurlY = -r * 1.72;
    const ctrl1X = (-0.18 + sway * 0.25) * r;
    const ctrl1Y = -r * 1.48;
    const ctrl2X = (-0.52 + sway * 0.52) * r;
    const ctrl2Y = -r * 1.88;

    // Subtle crisp paper-edge contrast halo behind thin sprout for dark wallpapers
    ctx.strokeStyle = 'rgba(246, 246, 243, 0.35)';
    ctx.lineWidth = inkW + 2.0;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.06);
    ctx.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, tipCurlX, tipCurlY);
    ctx.stroke();

    ctx.strokeStyle = '#19171E';
    ctx.lineWidth = Math.max(1.8, r * 0.11);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.06);
    ctx.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, tipCurlX, tipCurlY);
    ctx.stroke();
    ctx.restore();

    // 4. Subtle dark-wallpaper separation rim + matte charcoal-black bulb fill
    ctx.save();
    traceBulb(1.4);
    ctx.fillStyle = 'rgba(246, 246, 243, 0.28)';
    ctx.fill();

    traceBulb(0);
    const bodyGrad = ctx.createRadialGradient(
      -r * 0.28,
      -r * 0.2,
      r * 0.12,
      r * 0.06,
      r * 0.12,
      r * 1.25
    );
    bodyGrad.addColorStop(0, '#55525C');
    bodyGrad.addColorStop(0.45, '#3E3C43');
    bodyGrad.addColorStop(1, '#28262D');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Soft hand-drawn cel shadow crescent along lower-right curve & subtle vertical onion crease
    ctx.save();
    traceBulb(0);
    ctx.clip();

    ctx.fillStyle = 'rgba(22, 20, 27, 0.34)';
    ctx.beginPath();
    ctx.arc(r * 0.28, r * 0.32, r * 1.02, 0, TAU);
    ctx.fill();
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(-r * 0.18, -r * 0.14, r * 0.94, 0, TAU);
    ctx.fill();

    // Subtle organic matte vertical bulb sheen matching hand-drawn graphite texture
    ctx.strokeStyle = 'rgba(130, 126, 138, 0.28)';
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, -r * 0.38);
    ctx.quadraticCurveTo(-r * 0.56, r * 0.12, -r * 0.32, r * 0.58);
    ctx.stroke();

    // Two tiny cute chibi dot eyes (`. .`) in the lower-mid front (straight from the reference art!)
    const eyeShiftX = clamp(m[2] * r * 0.18, -r * 0.18, r * 0.18);
    const eyeY = r * 0.24;
    const eyeGap = r * 0.16;
    const eyeR = Math.max(0.85, r * 0.055);
    ctx.fillStyle = '#121016';
    ctx.beginPath();
    ctx.arc(eyeShiftX - eyeGap, eyeY, eyeR, 0, TAU);
    ctx.arc(eyeShiftX + eyeGap, eyeY, eyeR, 0, TAU);
    ctx.fill();

    ctx.fillStyle = 'rgba(232, 228, 222, 0.55)';
    ctx.beginPath();
    ctx.arc(eyeShiftX - eyeGap - eyeR * 0.22, eyeY - eyeR * 0.25, eyeR * 0.36, 0, TAU);
    ctx.arc(eyeShiftX + eyeGap - eyeR * 0.22, eyeY - eyeR * 0.25, eyeR * 0.36, 0, TAU);
    ctx.fill();

    ctx.restore();

    // Crisp hand-drawn black ink outer contour around the entire Deathroot bulb
    traceBulb(0);
    ctx.strokeStyle = '#19171E';
    ctx.lineWidth = inkW;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }
}
