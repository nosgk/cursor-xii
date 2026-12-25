const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

interface StringNode {
  x: number;
  y: number;
  ox: number;
  oy: number;
}

export class YarnBall {
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  radius = 20; // ~40px diameter matching original cat-cursor-xi yarn ball
  rotation = 0;
  dragging = false;
  private dragOffX = 0;
  private dragOffY = 0;
  private tail: StringNode[] = [];
  private readonly segLen = 6.2;

  constructor(x = 350, y = 415) {
    this.x = x;
    this.y = y;
    this.resetTail();
  }

  private bottomInset(boundsW: number): number {
    return boundsW <= 1080 ? 228 : 156;
  }

  private restingTarget(i: number): { x: number; y: number } {
    const u = i / 9;
    return {
      x: this.x + this.radius * 0.48 + i * this.segLen * 0.92,
      y: this.y + this.radius * 0.88 - Math.sin(u * Math.PI * 1.95) * 4.5 + u * 2.5,
    };
  }

  resetTail(): void {
    this.tail = [];
    for (let i = 0; i < 10; i++) {
      const t = this.restingTarget(i);
      this.tail.push({ x: t.x, y: t.y, ox: t.x, oy: t.y });
    }
  }

  repositionIfNeeded(width: number, height: number): void {
    const margin = 44;
    const minY = 92;
    const maxY = Math.max(minY + 40, height - this.bottomInset(width));
    if (this.x < margin || this.x > width - margin || this.y < minY || this.y > maxY) {
      this.x = clamp(width * 0.28, margin, Math.max(margin, width - margin));
      this.y = clamp(height * 0.54, minY, maxY);
      this.resetTail();
    }
  }

  hitTest(px: number, py: number, isTouch = false): boolean {
    const pad = isTouch ? 24 : 14;
    return Math.hypot(px - this.x, py - this.y) <= this.radius + pad;
  }

  startDrag(px: number, py: number): void {
    this.dragging = true;
    this.dragOffX = this.x - px;
    this.dragOffY = this.y - py;
    this.vx = 0;
    this.vy = 0;
  }

  moveDrag(px: number, py: number, boundsW: number, boundsH: number): void {
    if (!this.dragging) return;
    const minY = 88;
    const maxY = Math.max(minY + 40, boundsH - this.bottomInset(boundsW));
    const nx = clamp(px + this.dragOffX, 34, Math.max(34, boundsW - 34));
    const ny = clamp(py + this.dragOffY, minY, maxY);
    this.vx = (nx - this.x) * 0.45;
    this.vy = (ny - this.y) * 0.45;
    this.rotation += (nx - this.x) * 0.042;
    this.x = nx;
    this.y = ny;
  }

  endDrag(): void {
    this.dragging = false;
  }

  /**
   * Moves the yarn ball directly underneath the cat's gripping front paws
   * during autonomous "Drag yarn" choreography or physical paw grip.
   */
  followGrip(targetX: number, targetY: number, strength: number, boundsW: number, boundsH: number): void {
    const minY = 88;
    const maxY = Math.max(minY + 40, boundsH - this.bottomInset(boundsW));
    const cx = clamp(targetX, 34, Math.max(34, boundsW - 34));
    const cy = clamp(targetY, minY, maxY);
    const k = clamp(strength, 0.15, 1);
    const nx = this.x + (cx - this.x) * k;
    const ny = this.y + (cy - this.y) * k;
    const dx = nx - this.x;
    const dy = ny - this.y;
    this.vx = dx * 0.35;
    this.vy = dy * 0.35;
    this.rotation += (dx + dy * 0.25) * 0.045;
    this.x = nx;
    this.y = ny;
  }

  update(dt: number, boundsW: number, boundsH: number, externallyHeld = false): void {
    const safeDt = clamp(dt, 0, 0.05);
    const minY = 88;
    const maxY = Math.max(minY + 40, boundsH - this.bottomInset(boundsW));

    if (!this.dragging && !externallyHeld) {
      this.x += this.vx * safeDt * 60;
      this.y += this.vy * safeDt * 60;
      this.vx *= 0.88;
      this.vy *= 0.88;
      this.rotation += this.vx * 0.028;

      if (this.x < 34) {
        this.x = 34;
        this.vx = Math.abs(this.vx) * 0.5;
      } else if (this.x > boundsW - 34) {
        this.x = Math.max(34, boundsW - 34);
        this.vx = -Math.abs(this.vx) * 0.5;
      }
      if (this.y < minY) {
        this.y = minY;
        this.vy = Math.abs(this.vy) * 0.5;
      } else if (this.y > maxY) {
        this.y = maxY;
        this.vy = -Math.abs(this.vy) * 0.5;
      }
    }

    if (this.tail.length > 0) {
      this.tail[0].x = this.x + this.radius * 0.35;
      this.tail[0].y = this.y + this.radius * 0.82;
      const settled = !this.dragging && !externallyHeld && Math.hypot(this.vx, this.vy) < 0.35;

      for (let i = 1; i < this.tail.length; i++) {
        const n = this.tail[i];
        const dx = (n.x - n.ox) * 0.8;
        const dy = (n.y - n.oy) * 0.8;
        n.ox = n.x;
        n.oy = n.y;
        n.x += dx;
        n.y += dy + (settled ? 0 : 0.14);

        if (settled) {
          const rest = this.restingTarget(i);
          n.x += (rest.x - n.x) * 0.06;
          n.y += (rest.y - n.y) * 0.06;
        }
      }

      for (let iter = 0; iter < 5; iter++) {
        this.tail[0].x = this.x + this.radius * 0.35;
        this.tail[0].y = this.y + this.radius * 0.82;
        for (let i = 1; i < this.tail.length; i++) {
          const a = this.tail[i - 1];
          const b = this.tail[i];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 0.001;
          const diff = (d - this.segLen) / d;
          if (i === 1) {
            b.x -= dx * diff;
            b.y -= dy * diff;
          } else {
            a.x += dx * diff * 0.35;
            a.y += dy * diff * 0.35;
            b.x -= dx * diff * 0.65;
            b.y -= dy * diff * 0.65;
          }
        }
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const r = this.radius;

    // Soft feathered ground shadow matching CatRig floor shadow
    ctx.save();
    const grad = ctx.createRadialGradient(
      this.x + 2,
      this.y + r * 0.85,
      2,
      this.x + 2,
      this.y + r * 0.85,
      r * 1.25
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.15)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(this.x + 2, this.y + r * 0.85, r * 1.25, r * 0.38, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Pass 1: Continuous off-white sticker outline (#F6F6F3 matching CatRig)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#F6F6F3';
    ctx.lineWidth = 8.4;
    this.traceTail(ctx);
    ctx.stroke();

    ctx.fillStyle = '#F6F6F3';
    ctx.beginPath();
    ctx.arc(this.x, this.y, r + 3.4, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Pass 2: Wavy ochre-gold yarn tail
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#d8a326';
    ctx.lineWidth = 3.0;
    this.traceTail(ctx);
    ctx.stroke();
    ctx.restore();

    // Pass 3: Yarn sphere + rich curved thread bundles
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);

    ctx.fillStyle = '#d49f23';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.clip();

    ctx.strokeStyle = '#9c6a10';
    ctx.lineWidth = 1.65;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(i * 5.2 - 11, -7, r * 1.18, 0.18, 2.25);
      ctx.stroke();
    }
    ctx.strokeStyle = '#b47d16';
    for (let i = -2; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(13, i * 5.2 + 5, r * 1.06, Math.PI * 0.62, Math.PI * 1.56);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 241, 198, 0.52)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(-3.5, -3.5, r * 0.72, Math.PI * 1.08, Math.PI * 1.55);
    ctx.stroke();

    ctx.restore();
  }

  private traceTail(ctx: CanvasRenderingContext2D): void {
    if (this.tail.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(this.tail[0].x, this.tail[0].y);
    for (let i = 1; i < this.tail.length - 1; i++) {
      const xc = (this.tail[i].x + this.tail[i + 1].x) * 0.5;
      const yc = (this.tail[i].y + this.tail[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(this.tail[i].x, this.tail[i].y, xc, yc);
    }
    const last = this.tail[this.tail.length - 1];
    ctx.lineTo(last.x, last.y);
  }
}
