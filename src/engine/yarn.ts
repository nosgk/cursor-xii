import { TAU, clamp } from './math3d';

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
  radius = 23;
  rotation = 0;
  dragging = false;
  private dragOffX = 0;
  private dragOffY = 0;
  private tail: StringNode[] = [];
  private readonly segLen = 9;

  constructor(x = 340, y = 410) {
    this.x = x;
    this.y = y;
    this.resetTail();
  }

  resetTail(): void {
    this.tail = [];
    for (let i = 0; i < 10; i++) {
      const nx = this.x + this.radius * 0.6 + i * this.segLen;
      const ny = this.y + this.radius * 0.72 + Math.sin(i * 0.85) * 4;
      this.tail.push({ x: nx, y: ny, ox: nx, oy: ny });
    }
  }

  repositionIfNeeded(width: number, height: number): void {
    const margin = 56;
    const maxY = Math.max(140, height - 180);
    if (this.x > width - margin || this.y > maxY) {
      this.x = clamp(width * 0.28, margin, width - margin);
      this.y = clamp(height * 0.56, 120, maxY);
      this.resetTail();
    }
  }

  hitTest(px: number, py: number): boolean {
    return Math.hypot(px - this.x, py - this.y) <= this.radius + 10;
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
    const nx = clamp(px + this.dragOffX, 34, boundsW - 34);
    const ny = clamp(py + this.dragOffY, 92, Math.max(120, boundsH - 150));
    this.vx = (nx - this.x) * 0.5;
    this.vy = (ny - this.y) * 0.5;
    this.rotation += (nx - this.x) * 0.032;
    this.x = nx;
    this.y = ny;
  }

  endDrag(): void {
    this.dragging = false;
  }

  update(dt: number, boundsW: number, boundsH: number): void {
    const safeDt = clamp(dt, 0, 0.05);
    const minY = 92;
    const maxY = Math.max(140, boundsH - 152);

    if (!this.dragging) {
      this.x += this.vx * safeDt * 60;
      this.y += this.vy * safeDt * 60;
      this.vx *= 0.9;
      this.vy *= 0.9;
      this.rotation += this.vx * 0.025;

      if (this.x < 34) {
        this.x = 34;
        this.vx = Math.abs(this.vx) * 0.55;
      } else if (this.x > boundsW - 34) {
        this.x = boundsW - 34;
        this.vx = -Math.abs(this.vx) * 0.55;
      }
      if (this.y < minY) {
        this.y = minY;
        this.vy = Math.abs(this.vy) * 0.55;
      } else if (this.y > maxY) {
        this.y = maxY;
        this.vy = -Math.abs(this.vy) * 0.55;
      }
    }

    // Verlet integration for loose yarn tail string
    if (this.tail.length > 0) {
      this.tail[0].x = this.x + this.radius * 0.35;
      this.tail[0].y = this.y + this.radius * 0.72;
      for (let i = 1; i < this.tail.length; i++) {
        const n = this.tail[i];
        const dx = (n.x - n.ox) * 0.82;
        const dy = (n.y - n.oy) * 0.82;
        n.ox = n.x;
        n.oy = n.y;
        n.x += dx;
        n.y += dy + 0.14; // gentle gravity drape
      }
      for (let iter = 0; iter < 5; iter++) {
        this.tail[0].x = this.x + this.radius * 0.35;
        this.tail[0].y = this.y + this.radius * 0.72;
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
          // Floor rest line
          if (b.y > this.y + this.radius + 8) {
            b.y = this.y + this.radius + 8;
          }
        }
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const r = this.radius;

    // Ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(15, 15, 18, 0.12)';
    ctx.beginPath();
    ctx.ellipse(this.x + 2, this.y + r * 0.85, r * 1.08, r * 0.34, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Pass 1: White sticker outline for tail + ball
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8.5;
    this.traceTail(ctx);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.08)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r + 4, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Pass 2: Golden yarn string tail
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#e0a92b';
    ctx.lineWidth = 3.2;
    this.traceTail(ctx);
    ctx.stroke();
    ctx.restore();

    // Pass 3: Yarn ball body + wrapped strand grooves
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);

    ctx.fillStyle = '#dda424';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();

    // Clip yarn strand curves inside the sphere
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.clip();

    ctx.strokeStyle = '#a87212';
    ctx.lineWidth = 1.8;
    // Diagonal wrapping band 1
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(i * 6 - 10, -8, r * 1.15, 0.2, 2.2);
      ctx.stroke();
    }
    // Cross wrapping band 2
    ctx.strokeStyle = '#b98118';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.arc(14, i * 6 + 6, r * 1.05, Math.PI * 0.65, Math.PI * 1.55);
      ctx.stroke();
    }
    // Subtle sunlit highlight arc
    ctx.strokeStyle = 'rgba(255, 240, 195, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-4, -4, r * 0.72, Math.PI * 1.05, Math.PI * 1.55);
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
