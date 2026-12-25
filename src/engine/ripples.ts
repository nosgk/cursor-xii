import { CatRig } from './catRuntime';

const TAU = Math.PI * 2;
const SE = Math.sin(CatRig.ELEVATION);
const DURATION = 0.5;

export interface ClickRipple {
  x: number;
  y: number;
  scale: number;
  age: number;
}

/**
 * Floor-plane isometric click ripples spawned when the cat's paw lands (`hit` event),
 * matching cat-cursor-xi.vercel.app's exact timing, cubic ease-out, fill, and #F6F6F3 ring.
 */
export class RippleSystem {
  private ripples: ClickRipple[] = [];

  spawn(x: number, y: number, baseScale: number, side: 'left' | 'right' | 'both' = 'left'): void {
    const scale = side === 'both' ? baseScale * 1.4 : baseScale;
    this.ripples.push({ x, y, scale, age: 0 });
    if (this.ripples.length > 24) {
      this.ripples.shift();
    }
  }

  get count(): number {
    return this.ripples.length;
  }

  clear(): void {
    this.ripples.length = 0;
  }

  update(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].age += safeDt;
      if (this.ripples[i].age >= DURATION) {
        this.ripples.splice(i, 1);
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.ripples.length === 0) return;

    ctx.save();
    for (const rp of this.ripples) {
      const i = Math.min(1, Math.max(0, rp.age / DURATION));
      const inv = 1 - i;
      const h = 1 - inv * inv * inv; // cubic ease-out
      const rx = rp.scale * (8 + 34 * h);
      const ry = rx * SE;

      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rx, ry, 0, 0, TAU);
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.07 * inv).toFixed(4)})`;
      ctx.fill();

      ctx.strokeStyle = `rgba(246, 246, 243, ${inv.toFixed(4)})`;
      ctx.lineWidth = 2.5 * inv + 0.5;
      ctx.stroke();
    }
    ctx.restore();
  }
}
