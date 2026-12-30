import type { CursorHintValue, PointerStyle } from './types';

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const ease = (v: number): number => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};

export const CursorHint = {
  Plain: 0 as CursorHintValue,
  Link: 1 as CursorHintValue,
  ZoomIn: 2 as CursorHintValue,
  ZoomOut: 3 as CursorHintValue,
  Horizontal: 4 as CursorHintValue,
  Vertical: 5 as CursorHintValue,
  Descending: 6 as CursorHintValue,
  Ascending: 7 as CursorHintValue,
  Text: 8 as CursorHintValue,
  Move: 9 as CursorHintValue,
  Crosshair: 10 as CursorHintValue,
  Forbidden: 11 as CursorHintValue,
} as const;

export function isLensHint(hint: CursorHintValue): boolean {
  return hint === CursorHint.ZoomIn || hint === CursorHint.ZoomOut;
}

/**
 * Returns the resize axis angle in HTML5 Canvas 2D coordinates (Y-down).
 * - Horizontal (WE): 0
 * - Vertical (NS): +PI/2
 * - Descending (\ NWSE): +PI/4
 * - Ascending (/ NESW): -PI/4
 */
export function resizeAxisAngle(hint: CursorHintValue): number | null {
  switch (hint) {
    case CursorHint.Horizontal:
      return 0;
    case CursorHint.Vertical:
      return Math.PI / 2;
    case CursorHint.Descending:
      return Math.PI / 4;
    case CursorHint.Ascending:
      return -Math.PI / 4;
    default:
      return null;
  }
}

/** IEEE-754 remainder modulo PI in [-PI/2, +PI/2] for symmetric double-headed arrows. */
function remainderPi(value: number): number {
  let r = ((value % Math.PI) + Math.PI) % Math.PI;
  if (r > Math.PI * 0.5) r -= Math.PI;
  return r;
}

/**
 * Reversible vector glyph state for the native/overlay pointer dot & glowing red laser pointer.
 * Combines 0xlau/CatCursor PR #1 `PointerGlyph` with SpaceX-Vision/CatCursor PR #15 adaptive laser
 * shapes (I-beam, resize arrows, 4-way move, precision crosshair, forbidden ring, and link mouse).
 */
export class PointerGlyph {
  lens = 0;
  plus = 0;
  arrows = 0;
  angle = 0;
  beam = 0;
  moveAll = 0;
  cross = 0;
  forbidden = 0;
  linkMouse = 0;

  reset(): void {
    this.lens = 0;
    this.plus = 0;
    this.arrows = 0;
    this.angle = 0;
    this.beam = 0;
    this.moveAll = 0;
    this.cross = 0;
    this.forbidden = 0;
    this.linkMouse = 0;
  }

  advance(toward: CursorHintValue, dt: number, reduced: boolean): void {
    const move = (value: number, show: boolean, duration: number): number => {
      const step = reduced ? 1 : dt / duration;
      return show ? Math.min(1, value + step) : Math.max(0, value - step);
    };

    if (isLensHint(toward)) {
      const positive = toward === CursorHint.ZoomIn;
      this.plus = this.lens === 0 ? (positive ? 1 : 0) : move(this.plus, positive, 0.08);
    }

    const axis = resizeAxisAngle(toward);
    if (axis !== null) {
      const diff = remainderPi(axis - this.angle);
      const limit = dt * 18;
      if (this.arrows === 0 || reduced) {
        this.angle = axis;
      } else {
        this.angle += clamp(diff, -limit, limit);
      }
    }

    this.beam = move(this.beam, toward === CursorHint.Text, toward === CursorHint.Text ? 0.11 : 0.1);
    this.lens = move(this.lens, isLensHint(toward), isLensHint(toward) ? 0.12 : 0.1);
    this.arrows = move(this.arrows, axis !== null, axis !== null ? 0.125 : 0.1);
    this.moveAll = move(this.moveAll, toward === CursorHint.Move, toward === CursorHint.Move ? 0.12 : 0.1);
    this.cross = move(this.cross, toward === CursorHint.Crosshair, toward === CursorHint.Crosshair ? 0.11 : 0.1);
    this.forbidden = move(this.forbidden, toward === CursorHint.Forbidden, toward === CursorHint.Forbidden ? 0.12 : 0.1);
    this.linkMouse = move(this.linkMouse, toward === CursorHint.Link, toward === CursorHint.Link ? 0.12 : 0.1);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    diameter: number,
    offset: number,
    style: Exclude<PointerStyle, 'system'> = 'dot'
  ): void {
    const isLaser = style === 'laser';
    const edge = isLaser ? 'rgba(255, 42, 56, 0.48)' : 'rgba(255, 255, 255, 0.68)';
    const coreColor = isLaser ? '#ff1224' : '#000000';
    const hotCore = isLaser ? 'rgba(255, 255, 255, 0.92)' : null;
    const expanded = ease(this.lens) * (1 - ease(this.beam));
    const radius = clamp((diameter + offset) * 0.5, 1.5, 5.25);
    const r = radius + expanded * (6.9 + (diameter - 6) * 0.3 + offset * 0.31 - radius);

    const outlined = (trace: () => void, width: number): void => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (isLaser) {
        // Outer red laser bloom halo
        ctx.strokeStyle = 'rgba(255, 18, 36, 0.34)';
        ctx.lineWidth = width + 4.4;
        ctx.beginPath();
        trace();
        ctx.stroke();

        // Vivid laser body
        ctx.strokeStyle = '#ff1224';
        ctx.lineWidth = width + 0.9;
        ctx.beginPath();
        trace();
        ctx.stroke();

        // White-hot center core
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = Math.max(0.85, width * 0.45);
        ctx.beginPath();
        trace();
        ctx.stroke();
      } else {
        ctx.strokeStyle = edge;
        ctx.lineWidth = width + 1.1;
        ctx.beginPath();
        trace();
        ctx.stroke();

        ctx.strokeStyle = coreColor;
        ctx.lineWidth = width;
        ctx.beginPath();
        trace();
        ctx.stroke();
      }
    };

    ctx.save();

    // 1. Forbidden circle-slash glyph (IDC_NO)
    if (this.forbidden > 0.01 && this.beam < 0.8) {
      const f = ease(this.forbidden) * (1 - ease(this.beam));
      const ringR = 7.4 * f + r * (1 - f);
      const d = ringR * 0.66;
      outlined(() => {
        ctx.arc(cx, cy, ringR, 0, TAU);
      }, 1.75);
      outlined(() => {
        ctx.moveTo(cx - d, cy - d);
        ctx.lineTo(cx + d, cy + d);
      }, 1.65);
      ctx.restore();
      return;
    }

    // 2. Precision crosshair glyph (IDC_CROSS)
    if (this.cross > 0.01 && this.beam < 0.8) {
      const f = ease(this.cross) * (1 - ease(this.beam));
      const arm = 9.5 * f;
      outlined(() => {
        ctx.moveTo(cx - arm, cy);
        ctx.lineTo(cx + arm, cy);
        ctx.moveTo(cx, cy - arm);
        ctx.lineTo(cx, cy + arm);
      }, 1.45);
      ctx.restore();
      return;
    }

    // 3. 4-way Move arrows glyph (IDC_SIZEALL)
    if (this.moveAll > 0.01 && this.beam < 0.8) {
      const f = ease(this.moveAll) * (1 - ease(this.beam));
      const tip = r + 8.6 * f;
      const barb = 3.0 * f;
      outlined(() => {
        ctx.moveTo(cx - tip, cy);
        ctx.lineTo(cx + tip, cy);
        ctx.moveTo(cx, cy - tip);
        ctx.lineTo(cx, cy + tip);
        for (const [ux, uy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const vx = -uy;
          const vy = ux;
          ctx.moveTo(cx + ux * (tip - barb) + vx * barb, cy + uy * (tip - barb) + vy * barb);
          ctx.lineTo(cx + ux * tip, cy + uy * tip);
          ctx.lineTo(cx + ux * (tip - barb) - vx * barb, cy + uy * (tip - barb) - vy * barb);
        }
      }, 1.5);
      ctx.restore();
      return;
    }

    // 4. Cute glowing red laser mouse on Link hover in laser mode (SpaceX-Vision PR #15!)
    if (isLaser && this.linkMouse > 0.15 && this.beam < 0.5 && expanded < 0.2 && this.arrows < 0.2) {
      const f = ease(this.linkMouse);
      const s = (0.72 + 0.04 * (diameter - 6)) * (0.75 + 0.25 * f);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      // Soft ambient laser glow behind mouse
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 16);
      glow.addColorStop(0, `rgba(255, 20, 38, ${0.42 * f})`);
      glow.addColorStop(1, 'rgba(255, 20, 38, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, TAU);
      ctx.fill();

      // Tail curl
      outlined(() => {
        ctx.moveTo(-7.2, 3.6);
        ctx.quadraticCurveTo(-12.4, 2.2, -12.0, -0.8);
        ctx.quadraticCurveTo(-11.6, -3.4, -10.0, -3.8);
      }, 1.35);

      // Oval mouse body, round head, snout, and two round ears
      ctx.fillStyle = '#ff1224';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(-1.4, 2.1, 6.4, 4.1, -0.1, 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(6.0, 1.3, 3.4, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // Pointed snout
      ctx.beginPath();
      ctx.moveTo(8.0, 0.1);
      ctx.lineTo(11.4, 2.5);
      ctx.lineTo(7.4, 3.3);
      ctx.closePath();
      ctx.fill();

      // Two cute round ears with bright inner core
      for (const [ex, ey, er] of [
        [5.4, -3.2, 2.5],
        [1.5, -3.7, 2.3],
      ]) {
        ctx.fillStyle = '#ff1224';
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(ex, ey, er * 0.48, 0, TAU);
        ctx.stroke();
      }

      // White-hot spine highlight
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5.2, 2.4);
      ctx.quadraticCurveTo(2.4, 1.6, 10.2, 2.4);
      ctx.stroke();

      ctx.restore();
      ctx.restore();
      return;
    }

    // Double-headed resize arrows
    if (this.arrows > 0 && this.beam < 1) {
      const fraction = ease(this.arrows) * (1 - ease(this.beam));
      const tip = r + 9.6 * fraction;
      const c = Math.cos(this.angle);
      const s = Math.sin(this.angle);

      outlined(() => {
        for (const dir of [-1, 1]) {
          const rx = (x: number, y: number) => cx + dir * (x * c - y * s);
          const ry = (x: number, y: number) => cy + dir * (x * s + y * c);
          ctx.moveTo(rx(0, 0), ry(0, 0));
          ctx.lineTo(rx(tip, 0), ry(tip, 0));
          ctx.moveTo(rx(tip - 3.2 * fraction, 3.2 * fraction), ry(tip - 3.2 * fraction, 3.2 * fraction));
          ctx.lineTo(rx(tip, 0), ry(tip, 0));
          ctx.lineTo(rx(tip - 3.2 * fraction, -3.2 * fraction), ry(tip - 3.2 * fraction, -3.2 * fraction));
        }
      }, 1.55);
    }

    // Magnifying glass handle (bottom-right in Canvas Y-down)
    if (expanded > 0) {
      const end = (r + 5.3 * expanded) / Math.SQRT2;
      outlined(() => {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + end, cy + end);
      }, 2.6 * expanded);
    }

    // Text I-beam caret
    if (this.beam > 0) {
      const narrow = ease(Math.min(1, this.beam / 0.8));
      const width = 2 * r + (1.15 - 2 * r) * narrow;
      const height = 7.45 * ease(this.beam);
      const serif = 2.65 * ease(Math.max(0, (this.beam - 0.38) / 0.62));
      outlined(() => {
        ctx.moveTo(cx, cy - height);
        ctx.lineTo(cx, cy + height);
        if (serif > 0) {
          ctx.moveTo(cx - serif, cy - height);
          ctx.lineTo(cx + serif, cy - height);
          ctx.moveTo(cx - serif, cy + height);
          ctx.lineTo(cx + serif, cy + height);
        }
      }, width);
      ctx.restore();
      return;
    }

    // Core dot: either SpaceX-Vision red laser glow or crisp monochrome black dot
    if (isLaser) {
      const glowR = r * 3.1 + 3.5;
      const grad = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, glowR);
      grad.addColorStop(0, 'rgba(255, 16, 32, 0.82)');
      grad.addColorStop(0.5, 'rgba(255, 16, 32, 0.28)');
      grad.addColorStop(1, 'rgba(255, 16, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1.0, 0, TAU);
      ctx.fill();

      ctx.fillStyle = coreColor;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();

      if (hotCore && expanded < 0.2) {
        ctx.fillStyle = hotCore;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.0, r * 0.42), 0, TAU);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = edge;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 0.5, 0, TAU);
      ctx.fill();

      ctx.fillStyle = coreColor;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();
    }

    // Plus / minus sign inside zoom lens
    if (expanded > 0) {
      const half = 3.15 * expanded;
      ctx.strokeStyle = `rgba(255, 255, 255, ${expanded})`;
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.55;
      ctx.beginPath();
      ctx.moveTo(cx - half, cy);
      ctx.lineTo(cx + half, cy);
      if (this.plus > 0) {
        const v = half * ease(this.plus);
        ctx.moveTo(cx, cy - v);
        ctx.lineTo(cx, cy + v);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}

/**
 * Tracks contextual cursor hints, click shrink + spring rebound, and link hover focus.
 * Ported from 0xlau/CatCursor PR #1 `CursorFeedback.swift`.
 */
export class PointerFeedbackController {
  private nextSample = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private settlingUntil = 0;
  private modifiers = 0;
  private held = false;
  private downAt = -1;
  private upAt = -1;
  private lastFrame = 0;
  private focus = 0;

  hint: CursorHintValue = CursorHint.Plain;
  offset = 0;
  readonly glyph = new PointerGlyph();

  reset(): void {
    this.nextSample = 0;
    this.lastX = Number.NaN;
    this.lastY = Number.NaN;
    this.settlingUntil = 0;
    this.modifiers = 0;
    this.held = false;
    this.downAt = -1;
    this.upAt = -1;
    this.lastFrame = 0;
    this.focus = 0;
    this.hint = CursorHint.Plain;
    this.offset = 0;
    this.glyph.reset();
  }

  /**
   * Samples the current cursor hint while preserving text selection & resize axes across a drag.
   */
  sample(
    x: number,
    y: number,
    timeSec: number,
    pressed: boolean,
    readHint: () => CursorHintValue,
    modifierMask = 0
  ): void {
    if (x !== this.lastX || y !== this.lastY) {
      this.lastX = x;
      this.lastY = y;
      this.settlingUntil = timeSec + 0.35;
    }
    if (this.held !== pressed || modifierMask !== this.modifiers) {
      this.nextSample = 0;
      this.settlingUntil = timeSec + 0.35;
      this.modifiers = modifierMask;
    }
    // Keep insertion point or resize axis locked during a drag even if the app swaps cursors on mousedown
    if (
      pressed &&
      (this.held || resizeAxisAngle(this.hint) !== null || this.hint === CursorHint.Text)
    ) {
      return;
    }
    if (timeSec < this.nextSample || timeSec > this.settlingUntil) return;
    this.hint = readHint();
    const activeTool =
      isLensHint(this.hint) ||
      resizeAxisAngle(this.hint) !== null ||
      this.hint === CursorHint.Text ||
      this.hint === CursorHint.Move ||
      this.hint === CursorHint.Crosshair ||
      this.hint === CursorHint.Forbidden;
    this.nextSample = timeSec + (activeTool ? 0.05 : 0.085);
  }

  animate(timeSec: number, pressed: boolean, reduced: boolean): void {
    const dt = clamp(this.lastFrame === 0 ? 1 / 60 : timeSec - this.lastFrame, 0, 0.04);
    this.lastFrame = timeSec;
    this.glyph.advance(this.hint, dt, reduced);

    if (pressed !== this.held) {
      this.held = pressed;
      if (pressed) this.downAt = timeSec;
      else this.upAt = timeSec;
    }

    const target = this.hint === CursorHint.Link ? 1.0 : 0.0;
    this.focus += (target - this.focus) * (1 - Math.exp(-dt / 0.045));
    if (Math.abs(target - this.focus) < 0.01) this.focus = target;

    if (reduced) {
      this.offset = pressed ? -1 : target;
      return;
    }

    const release = Math.max(this.upAt, this.downAt + 0.052);
    let size = 1.6 * this.focus;
    if (this.held || timeSec < release) {
      size = -1.35;
    } else if (timeSec - release < 0.19) {
      const u = (timeSec - release) / 0.19;
      size += (1 - u) * (1 - u) * (8 * Math.sin(Math.PI * u) - 1.35 - size);
    }
    this.offset = Math.round(size * 8) / 8;
  }
}

/**
 * Limits large jumps of the pet follower independently of the real pointer dot.
 * Short moves remain 1:1; clicks/drags snap immediately with `lock = true`.
 * Enhanced with fast agile catch-up ceiling so rapid mouse flicks never leave the pet stranded.
 */
export class ChasePosition {
  private prevX: number | null = null;
  private prevY: number | null = null;
  private lastTime = 0;

  reset(): void {
    this.prevX = null;
    this.prevY = null;
    this.lastTime = 0;
  }

  snapTo(x: number, y: number, timeSec?: number): void {
    this.prevX = x;
    this.prevY = y;
    if (timeSec !== undefined && Number.isFinite(timeSec)) {
      this.lastTime = timeSec;
    }
  }

  sample(
    targetX: number,
    targetY: number,
    timeSec: number,
    lock: boolean,
    agile = false
  ): { x: number; y: number } {
    const dt = clamp(timeSec - this.lastTime, 0, 1 / 30);
    this.lastTime = timeSec;
    let nextX = targetX;
    let nextY = targetY;
    if (this.prevX !== null && this.prevY !== null && !lock) {
      const dx = targetX - this.prevX;
      const dy = targetY - this.prevY;
      const d = Math.hypot(dx, dy);
      if (d > 0) {
        const baseline = (agile ? 1450 : 1120) * dt;
        const tau = agile && d > 120 ? 0.028 : 0.038;
        const maxPerSec = agile ? 3400 : 2400;
        const travel = baseline + Math.max(0, d - baseline) * (1 - Math.exp(-dt / tau));
        const fraction = Math.min(1, Math.min(maxPerSec * dt, travel) / d);
        nextX = this.prevX + dx * fraction;
        nextY = this.prevY + dy * fraction;
      }
    }
    this.prevX = nextX;
    this.prevY = nextY;
    return { x: nextX, y: nextY };
  }
}

export interface FollowerStepResult {
  x: number;
  y: number;
  /** Stalking crouch anticipation intensity (0..1) while pausing after a rapid cursor flick. */
  pounceCharge: number;
  /** Airborne forward pounce intensity (0..1) while leaping to the cursor's resting spot. */
  pounceIntensity: number;
  /** Normalized progress (0..1) through the parabolic pounce leap (0 when not leaping). */
  pouncePhase?: number;
  pounceDirX: number;
  pounceDirY: number;
  lagDist: number;
}

/**
 * Speed-limited organic follower with lifelike **brief-pause → forward-pounce** behavior:
 * - Zero cross-screen teleporting: smooth acceleration/deceleration momentum in follow mode,
 *   bounded sprint catch-up on far drags/reversals, and committed landing targets during pounces.
 * - Responsive pounce judgment: triggers crisply on playful laser-dart flicks from calm rest OR
 *   decisive cross-screen flicks, cancels cleanly into an organic sprint if the user keeps cruising
 *   steadily without stopping, and respects a natural post-landing cooldown.
 */
export class SpeedFollower {
  private curX: number | null = null;
  private curY: number | null = null;
  private velX = 0;
  private velY = 0;
  private lastTime = 0;
  private lastTargetX: number | null = null;
  private lastTargetY: number | null = null;
  private smoothPtrSpeed = 0;
  private calmElapsed = 0;
  private mode: 'follow' | 'wait' | 'pounce' = 'follow';
  private waitElapsed = 0;
  private settleElapsed = 0;
  private pounceStartX = 0;
  private pounceStartY = 0;
  private pounceTargetX = 0;
  private pounceTargetY = 0;
  private pounceElapsed = 0;
  private pounceDuration = 0.28;
  private pouncePhase = 0;
  private pounceCharge = 0;
  private pounceLevel = 0;
  private pounceCooldownUntil = -1;
  private sprintBoostUntil = -1;
  private lastDirX = 1;
  private lastDirY = 0;
  private lastMoveDirX = 0;
  private lastMoveDirY = 0;
  private flickDirX = 0;
  private flickDirY = 0;
  private reversalTimes: number[] = [];
  private shakeBypassUntil = -1;

  reset(): void {
    this.curX = null;
    this.curY = null;
    this.velX = 0;
    this.velY = 0;
    this.lastTime = 0;
    this.lastTargetX = null;
    this.lastTargetY = null;
    this.smoothPtrSpeed = 0;
    this.calmElapsed = 0;
    this.mode = 'follow';
    this.waitElapsed = 0;
    this.settleElapsed = 0;
    this.pounceStartX = 0;
    this.pounceStartY = 0;
    this.pounceTargetX = 0;
    this.pounceTargetY = 0;
    this.pounceElapsed = 0;
    this.pounceDuration = 0.28;
    this.pouncePhase = 0;
    this.pounceCharge = 0;
    this.pounceLevel = 0;
    this.pounceCooldownUntil = -1;
    this.sprintBoostUntil = -1;
    this.lastDirX = 1;
    this.lastDirY = 0;
    this.lastMoveDirX = 0;
    this.lastMoveDirY = 0;
    this.flickDirX = 0;
    this.flickDirY = 0;
    this.reversalTimes.length = 0;
    this.shakeBypassUntil = -1;
  }

  snapTo(x: number, y: number, timeSec?: number): void {
    this.curX = x;
    this.curY = y;
    this.velX = 0;
    this.velY = 0;
    this.lastTargetX = x;
    this.lastTargetY = y;
    this.smoothPtrSpeed = 0;
    this.calmElapsed = 0.2;
    this.mode = 'follow';
    this.waitElapsed = 0;
    this.settleElapsed = 0;
    this.pounceCharge = 0;
    this.pounceLevel = 0;
    this.pouncePhase = 0;
    this.reversalTimes.length = 0;
    if (timeSec !== undefined && Number.isFinite(timeSec)) {
      this.lastTime = timeSec;
    }
  }

  private stepOrganicToward(
    targetX: number,
    targetY: number,
    dt: number,
    maxSpeedPx: number,
    accelPx: number
  ): void {
    if (this.curX === null || this.curY === null) {
      this.curX = targetX;
      this.curY = targetY;
      this.velX = 0;
      this.velY = 0;
      return;
    }
    const dx = targetX - this.curX;
    const dy = targetY - this.curY;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5 && Math.hypot(this.velX, this.velY) < 12) {
      this.curX = targetX;
      this.curY = targetY;
      this.velX = 0;
      this.velY = 0;
      return;
    }
    const ux = dist > 1e-4 ? dx / dist : 0;
    const uy = dist > 1e-4 ? dy / dist : 0;
    // Smooth arrival braking curve: fast cruise when far, soft ease-in settle when near
    const decel = accelPx * 1.15;
    const arriveSpeed = Math.min(maxSpeedPx, Math.sqrt(2 * decel * dist));
    const nearFactor = dist < 20 ? 0.5 + 0.5 * (dist / 20) : 1;
    const wantSpeed = Math.min(maxSpeedPx, arriveSpeed * nearFactor + Math.min(dist / Math.max(dt, 0.012), 95));
    const wantVx = ux * wantSpeed;
    const wantVy = uy * wantSpeed;
    const dvx = wantVx - this.velX;
    const dvy = wantVy - this.velY;
    const dv = Math.hypot(dvx, dvy);
    const maxDv = accelPx * dt;
    if (dv > maxDv && dv > 1e-4) {
      this.velX += (dvx / dv) * maxDv;
      this.velY += (dvy / dv) * maxDv;
    } else {
      this.velX = wantVx;
      this.velY = wantVy;
    }
    const stepX = this.velX * dt;
    const stepY = this.velY * dt;
    const stepLen = Math.hypot(stepX, stepY);
    if (dist <= stepLen + 0.35 && stepLen <= maxSpeedPx * dt * 1.05) {
      this.curX = targetX;
      this.curY = targetY;
      this.velX *= 0.45;
      this.velY *= 0.45;
    } else {
      this.curX += stepX;
      this.curY += stepY;
    }
  }

  advance(
    targetX: number,
    targetY: number,
    timeSec: number,
    followSpeed: number,
    dragging: boolean,
    pounceCatchup = true
  ): FollowerStepResult {
    const dt = clamp(timeSec - this.lastTime, 0, 0.05);
    this.lastTime = timeSec;

    const ptrDx = this.lastTargetX !== null ? targetX - this.lastTargetX : 0;
    const ptrDy = this.lastTargetY !== null ? targetY - this.lastTargetY : 0;
    const ptrMove = Math.hypot(ptrDx, ptrDy);
    const instSpeed = dt > 0.0005 ? ptrMove / dt : 0;
    const cappedSpeed = Math.min(instSpeed, 4500);
    const wasCalmBefore = this.calmElapsed >= 0.14 || (this.smoothPtrSpeed < 190 && ptrMove > 18);
    const speedTau = instSpeed < 220 ? 0.018 : 0.042;
    this.smoothPtrSpeed += (cappedSpeed - this.smoothPtrSpeed) * (1 - Math.exp(-dt / speedTau));
    if (this.smoothPtrSpeed < 190 && instSpeed < 220) {
      this.calmElapsed = Math.min(2, this.calmElapsed + dt);
    } else if (instSpeed > 420) {
      this.calmElapsed = 0;
    }
    this.lastTargetX = targetX;
    this.lastTargetY = targetY;

    // Detect back-and-forth shaking (reversals!) so shake gestures (spinFall / purr360) NEVER get
    // swallowed by the single-direction fast-flick pause!
    let reversedAgainstFlick = false;
    let sharpCurveNow = false;
    while (this.reversalTimes.length > 0 && timeSec - this.reversalTimes[0] > 0.72) {
      this.reversalTimes.shift();
    }
    if (ptrMove >= 7) {
      const ux = ptrDx / ptrMove;
      const uy = ptrDy / ptrMove;
      if (this.lastMoveDirX !== 0 || this.lastMoveDirY !== 0) {
        const moveDot = ux * this.lastMoveDirX + uy * this.lastMoveDirY;
        if (moveDot < -0.3) {
          this.reversalTimes.push(timeSec);
        } else if (moveDot < 0.35 && ptrMove >= 10) {
          sharpCurveNow = true;
        }
      }
      if (this.mode === 'wait' && (this.flickDirX !== 0 || this.flickDirY !== 0)) {
        if (ux * this.flickDirX + uy * this.flickDirY < -0.3 && ptrMove >= 10) {
          reversedAgainstFlick = true;
        }
      }
      this.lastMoveDirX = ux;
      this.lastMoveDirY = uy;
    }

    const isShakingNow = this.reversalTimes.length >= 2 || reversedAgainstFlick;
    if (isShakingNow) {
      this.shakeBypassUntil = Math.max(this.shakeBypassUntil, timeSec + 0.9);
      this.mode = 'follow';
      this.pounceCharge = 0;
      this.pounceLevel = 0;
      this.pouncePhase = 0;
    }
    const shakeBypassActive = timeSec < this.shakeBypassUntil;

    // Initial placement (first frame ever)
    if (this.curX === null || this.curY === null) {
      this.curX = targetX;
      this.curY = targetY;
      this.velX = 0;
      this.velY = 0;
      this.mode = 'follow';
      this.waitElapsed = 0;
      this.settleElapsed = 0;
      this.pounceCharge = 0;
      this.pounceLevel = 0;
      this.pouncePhase = 0;
      return {
        x: targetX,
        y: targetY,
        pounceCharge: 0,
        pounceIntensity: 0,
        pouncePhase: 0,
        pounceDirX: this.lastDirX,
        pounceDirY: this.lastDirY,
        lagDist: 0,
      };
    }

    const dx0 = targetX - this.curX;
    const dy0 = targetY - this.curY;
    const dist0 = Math.hypot(dx0, dy0);
    if (dist0 > 1) {
      this.lastDirX = dx0 / dist0;
      this.lastDirY = dy0 / dist0;
    }

    // Drag or active shake bypass: keep tight 1:1 tracking when already near the cursor,
    // NEVER teleport across the monitor if far away!
    if (dragging || shakeBypassActive) {
      this.mode = 'follow';
      this.waitElapsed = 0;
      this.settleElapsed = 0;
      this.pounceCharge = 0;
      this.pounceLevel = 0;
      this.pouncePhase = 0;
      if (dist0 <= 190) {
        this.curX = targetX;
        this.curY = targetY;
        this.velX = dt > 0.001 ? dx0 / dt : 0;
        this.velY = dt > 0.001 ? dy0 / dt : 0;
      } else {
        this.stepOrganicToward(targetX, targetY, dt, dragging ? 2600 : 2100, 9500);
      }
      return {
        x: this.curX,
        y: this.curY,
        pounceCharge: 0,
        pounceIntensity: 0,
        pouncePhase: 0,
        pounceDirX: this.lastDirX,
        pounceDirY: this.lastDirY,
        lagDist: Math.hypot(targetX - this.curX, targetY - this.curY),
      };
    }

    const dist = dist0;

    if (!pounceCatchup) {
      this.mode = 'follow';
      this.pounceCharge = 0;
      this.pounceLevel = 0;
      this.pouncePhase = 0;
    }

    // Detect intentional predatory flick -> brief stalking crouch ('wait') before pouncing!
    // Responsive for playful laser-darts from calm rest (~95px+ dart), while resisting false
    // triggers during steady casual browsing or circular swirling.
    if (
      pounceCatchup &&
      this.mode === 'follow' &&
      timeSec >= this.pounceCooldownUntil &&
      this.reversalTimes.length === 0 &&
      !sharpCurveNow
    ) {
      const dartFromCalm =
        wasCalmBefore &&
        dist >= 92 &&
        (instSpeed >= 880 || this.smoothPtrSpeed >= 780 || ptrMove >= 88);
      const fastCrossFlick =
        ((instSpeed >= 1300 || this.smoothPtrSpeed >= 1120) && dist >= 135) ||
        (ptrMove >= 135 && dist >= 120);
      if (dartFromCalm || fastCrossFlick) {
        this.mode = 'wait';
        this.waitElapsed = 0;
        this.settleElapsed = 0;
        this.velX *= 0.25;
        this.velY *= 0.25;
        this.flickDirX = this.lastDirX;
        this.flickDirY = this.lastDirY;
      }
    }

    // Phase 1: Brief stalking pause — stay planted, lock gaze & crouch-wiggle until cursor slows/stops
    if (this.mode === 'wait') {
      this.waitElapsed += dt;
      const cursorSettled = instSpeed < 260 && this.smoothPtrSpeed < 360;
      const cursorStillCruising = instSpeed > 420 && this.smoothPtrSpeed > 480;
      if (cursorSettled) {
        this.settleElapsed += dt;
      } else {
        this.settleElapsed = Math.max(0, this.settleElapsed - dt * 2.0);
      }

      // Smooth anticipation crouch ramp
      this.pounceCharge += (1 - this.pounceCharge) * (1 - Math.exp(-dt / 0.06));
      this.pounceLevel *= Math.exp(-dt / 0.05);
      this.pouncePhase = 0;

      if (dist < 72) {
        // User brought the mouse right back to the pet -> cancel pause cleanly
        this.mode = 'follow';
      } else if (this.settleElapsed >= 0.14 && dist >= 72) {
        // Cursor paused/slowed like prey -> launch crisp parabolic forward pounce!
        this.mode = 'pounce';
        this.pounceStartX = this.curX;
        this.pounceStartY = this.curY;
        this.pounceTargetX = targetX;
        this.pounceTargetY = targetY;
        this.pounceElapsed = 0;
        this.pounceDuration = clamp(0.24 + dist / 4600, 0.24, 0.37);
        this.pouncePhase = 0;
      } else if (this.waitElapsed >= 0.2 && cursorStillCruising && this.settleElapsed <= 0.02) {
        // Cursor is steadily cruising away rather than teasing/stopping -> seamlessly sprint after it!
        this.mode = 'follow';
        this.sprintBoostUntil = Math.max(this.sprintBoostUntil, timeSec + 0.6);
        this.pounceCooldownUntil = Math.max(this.pounceCooldownUntil, timeSec + 0.65);
      } else if (this.waitElapsed >= 0.44 && dist >= 95) {
        // Slowing down after extended stalk -> launch forward pounce!
        this.mode = 'pounce';
        this.pounceStartX = this.curX;
        this.pounceStartY = this.curY;
        this.pounceTargetX = targetX;
        this.pounceTargetY = targetY;
        this.pounceElapsed = 0;
        this.pounceDuration = clamp(0.24 + dist / 4600, 0.24, 0.37);
        this.pouncePhase = 0;
      }

      if (this.mode !== 'follow') {
        return {
          x: this.curX,
          y: this.curY,
          pounceCharge: this.pounceCharge,
          pounceIntensity: this.pounceLevel,
          pouncePhase: 0,
          pounceDirX: this.lastDirX,
          pounceDirY: this.lastDirY,
          lagDist: dist,
        };
      }
    }

    // Phase 2: Committed parabolic forward pounce (with gentle mid-air steering, NEVER snapping!)
    if (this.mode === 'pounce') {
      this.pounceElapsed += dt;
      const u = clamp(this.pounceElapsed / Math.max(0.1, this.pounceDuration), 0, 1);
      this.pouncePhase = u;

      // Gently steer landing point if user nudged cursor slightly during leap, without teleporting
      const tdx = targetX - this.pounceTargetX;
      const tdy = targetY - this.pounceTargetY;
      const td = Math.hypot(tdx, tdy);
      if (td > 0.5) {
        const steerLimit = (u < 0.7 ? 720 : 280) * dt;
        const f = Math.min(1, steerLimit / td);
        this.pounceTargetX += tdx * f;
        this.pounceTargetY += tdy * f;
      }

      // Smooth C1 takeoff -> athletic mid-flight -> cushioned landing deceleration
      const s = u * u * (3 - 2 * u);
      const e = s * 0.42 + (1 - Math.pow(1 - u, 2.35)) * 0.58;
      const prevX = this.curX;
      const prevY = this.curY;
      this.curX = this.pounceStartX + (this.pounceTargetX - this.pounceStartX) * e;
      this.curY = this.pounceStartY + (this.pounceTargetY - this.pounceStartY) * e;
      if (dt > 0.001) {
        this.velX = (this.curX - prevX) / dt;
        this.velY = (this.curY - prevY) / dt;
      }
      this.pounceCharge *= Math.exp(-dt / 0.03);
      if (this.pounceCharge < 0.01) this.pounceCharge = 0;
      this.pounceLevel = Math.sin(Math.PI * u);

      const leapDx = this.pounceTargetX - this.pounceStartX;
      const leapDy = this.pounceTargetY - this.pounceStartY;
      const leapD = Math.hypot(leapDx, leapDy);
      if (leapD > 1) {
        this.lastDirX = leapDx / leapD;
        this.lastDirY = leapDy / leapD;
      }

      if (u >= 1) {
        // Land cleanly at committed landing point (never snap to a far newly-moved cursor!)
        this.curX = this.pounceTargetX;
        this.curY = this.pounceTargetY;
        this.velX *= 0.25;
        this.velY *= 0.25;
        this.mode = 'follow';
        this.pounceLevel = 0;
        this.pounceCharge = 0;
        this.pouncePhase = 0;
        this.smoothPtrSpeed = 0;
        this.pounceCooldownUntil = timeSec + 0.72;
      }

      return {
        x: this.curX,
        y: this.curY,
        pounceCharge: this.pounceCharge,
        pounceIntensity: this.pounceLevel,
        pouncePhase: this.pouncePhase,
        pounceDirX: this.lastDirX,
        pounceDirY: this.lastDirY,
        lagDist: Math.hypot(targetX - this.curX, targetY - this.curY),
      };
    }

    // Phase 0: Organic momentum-based follow (smooth push-off, natural sprint catch-up, zero teleports!)
    this.pounceCharge *= Math.exp(-dt / 0.075);
    if (this.pounceCharge < 0.01) this.pounceCharge = 0;
    this.pounceLevel *= Math.exp(-dt / 0.09);
    if (this.pounceLevel < 0.01) this.pounceLevel = 0;
    this.pouncePhase = 0;

    const speedNorm = clamp(followSpeed, 0.5, 2.0);
    const sprinting = timeSec < this.sprintBoostUntil;
    const sprintBoost = sprinting ? 1.45 : 1.0;
    const sprintAccelBoost = sprinting ? 1.55 : 1.0;
    // Scale gracefully with distance so far catch-ups feel like lively sprinting while near motion is calm
    const distBoost = 1 + clamp((dist - 160) / 520, 0, 0.55);
    const baseSpeedPx =
      speedNorm >= 1.98
        ? 2200 * distBoost
        : (420 + (speedNorm - 0.5) * 1180) * sprintBoost * distBoost;
    const accelPx =
      speedNorm >= 1.98 ? 9200 : (3600 + (speedNorm - 0.5) * 2800) * sprintAccelBoost;

    this.stepOrganicToward(targetX, targetY, dt, Math.min(2650, baseSpeedPx), accelPx);

    return {
      x: this.curX,
      y: this.curY,
      pounceCharge: this.pounceCharge,
      pounceIntensity: this.pounceLevel,
      pouncePhase: 0,
      pounceDirX: this.lastDirX,
      pounceDirY: this.lastDirY,
      lagDist: Math.hypot(targetX - this.curX, targetY - this.curY),
    };
  }
}

/**
 * Non-blocking left-drag recognizer (promoted on >=0.22s hold, >=0.14s + 4px, or >=12px).
 */
export class DragGestureRecognizer {
  private down = false;
  private downAt = 0;
  private downX = 0;
  private downY = 0;
  dragging = false;

  reset(): void {
    this.down = false;
    this.downAt = 0;
    this.downX = 0;
    this.downY = 0;
    this.dragging = false;
  }

  sample(x: number, y: number, isDown: boolean, timeSec: number): boolean {
    if (!isDown) {
      this.down = false;
      this.dragging = false;
      return false;
    }
    if (!this.down) {
      this.down = true;
      this.downAt = timeSec;
      this.downX = x;
      this.downY = y;
      this.dragging = false;
      return false;
    }
    if (!this.dragging) {
      const elapsed = timeSec - this.downAt;
      const dist = Math.hypot(x - this.downX, y - this.downY);
      if (elapsed >= 0.22 || (elapsed >= 0.14 && dist >= 4) || dist >= 12) {
        this.dragging = true;
      }
    }
    return this.dragging;
  }
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Reserved taskbar / Dock edge band computed from full monitor rect vs work area rect.
 * Ported from 0xlau/CatCursor PR #1 `SystemSurface.swift` (`DockBand`) in screen Y-down coords.
 */
export class TaskbarBand {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;

  constructor(screen: ScreenRect, work: ScreenRect) {
    this.left = Math.max(0, work.left - screen.left);
    this.right = Math.max(0, screen.right - work.right);
    this.top = Math.max(0, work.top - screen.top);
    this.bottom = Math.max(0, screen.bottom - work.bottom);
  }

  static fromInsets(insets: [number, number, number, number]): TaskbarBand {
    return new TaskbarBand(
      { left: 0, top: 0, right: 1000, bottom: 1000 },
      {
        left: insets[0],
        top: insets[2],
        right: 1000 - insets[1],
        bottom: 1000 - insets[3],
      }
    );
  }

  /** Returns `[left, right, bottom]` tuple matching PR #1 overlay dock clearance input. */
  toDockTuple(): [number, number, number] {
    return [this.left, this.right, this.bottom];
  }

  near(x: number, y: number, screen: ScreenRect, reach: number): boolean {
    const hidden = Math.max(this.left, this.right, this.bottom) < 6;
    return (
      ((this.left > 0 || hidden) && x - screen.left < this.left + reach) ||
      ((this.right > 0 || hidden) && screen.right - x < this.right + reach) ||
      ((this.bottom > 0 || hidden) && screen.bottom - y < this.bottom + reach)
    );
  }
}

/**
 * Debounced gate for yielding overlay & cursor hiding to system prompts/Start/Task View.
 * Requires 0.12s of clear observations with no mouse buttons pressed before reclaiming the cursor.
 * Ported from 0xlau/CatCursor PR #1 `SystemSurface.swift` (`SurfaceGate`).
 */
export class SurfaceGate {
  suspended = false;
  private clearAt: number | null = null;

  reset(): void {
    this.suspended = false;
    this.clearAt = null;
  }

  observe(covered: boolean | null, timeSec: number, pressedMask: number): boolean {
    if (covered === true) {
      this.suspended = true;
      this.clearAt = null;
    } else if (this.suspended) {
      if (covered !== false || pressedMask !== 0) {
        this.clearAt = null;
        return this.suspended;
      }
      if (this.clearAt === null) {
        this.clearAt = timeSec + 0.12;
      }
      if (timeSec >= this.clearAt) {
        this.suspended = false;
        this.clearAt = null;
      }
    }
    return this.suspended;
  }
}

/**
 * Helper for drawing a crisp macOS/Win vector arrow cursor in preview canvases.
 */
export function drawSystemArrowPreview(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  const pts: [number, number][] = [
    [0, 0],
    [1, 21],
    [6, 16],
    [10, 24],
    [14, 22],
    [10, 14],
    [18, 14],
  ];
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#171717';
  ctx.fill();
  ctx.restore();
}
