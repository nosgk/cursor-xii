import { describe, expect, it } from 'vitest';
import { CatPose, CatRig, MALIKETH_SPECIES_ID } from '../engine/catRuntime';
import {
  OverlayChoreography,
  projectedPawMidpoint,
} from '../engine/overlayChoreography';
import {
  ChasePosition,
  CursorHint,
  DragGestureRecognizer,
  PointerFeedbackController,
  PointerGlyph,
  SpeedFollower,
  SurfaceGate,
  TaskbarBand,
  resizeAxisAngle,
} from '../engine/pointerFeedback';
import {
  exportConfigProfileJson,
  isReservedCombo,
  parseImportedProfileJson,
} from '../ui/tauriBridge';
import { DEFAULT_PET_CONFIG } from '../engine/types';
import {
  IdleGroomScheduler,
  SpeechlessTracker,
  drawEarScratchWink,
  drawSpeechlessOverlay,
  evalEarScratchPose,
  evalEarScratchSquint,
  evalLickPawPose,
} from '../engine/idleBehaviors';
import type { CursorHintValue } from '../engine/types';

function createMockCanvasCtx(): CanvasRenderingContext2D {
  const noop = () => {};
  const grad = { addColorStop: noop } as unknown as CanvasGradient;
  return {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    transform: noop,
    setTransform: noop,
    setLineDash: noop,
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
    measureText: () => ({ width: 10 }),
    fillText: noop,
    strokeText: noop,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
  } as unknown as CanvasRenderingContext2D;
}

describe('PR #1 ChasePosition, DragGestureRecognizer, TaskbarBand & SurfaceGate', () => {
  it('eases large jumps across 30/60/120 Hz while keeping short moves 1:1 and snapping on lock', () => {
    for (const hz of [30, 60, 120]) {
      const chase = new ChasePosition();
      const p0 = chase.sample(0, 0, 0, false);
      expect(p0).toEqual({ x: 0, y: 0 });

      const p1 = chase.sample(3, 4, 1 / hz, false);
      expect(p1).toEqual({ x: 3, y: 4 });

      const step = chase.sample(-2400, 700, 2 / hz, false);
      expect(step.x).toBeLessThan(3);
      expect(step.y).toBeGreaterThan(4);
      expect(Math.hypot(step.x - 3, step.y - 4)).toBeLessThanOrEqual(5400 / hz + 0.001);

      const locked = chase.sample(-2400, 700, 3 / hz, true);
      expect(locked).toEqual({ x: -2400, y: 700 });
    }
  });

  it('promotes left-button drags on hold duration or travel distance', () => {
    const drag = new DragGestureRecognizer();
    expect(drag.sample(100, 100, true, 1.0)).toBe(false);
    expect(drag.sample(101, 100, true, 1.1)).toBe(false);
    // >= 0.14s with >= 4px promotes
    expect(drag.sample(105, 100, true, 1.15)).toBe(true);
    expect(drag.sample(105, 100, false, 1.2)).toBe(false);

    // >= 12px promotes immediately
    expect(drag.sample(200, 200, true, 2.0)).toBe(false);
    expect(drag.sample(213, 200, true, 2.01)).toBe(true);
    expect(drag.sample(213, 200, false, 2.05)).toBe(false);

    // >= 0.22s hold promotes even without motion
    expect(drag.sample(300, 300, true, 3.0)).toBe(false);
    expect(drag.sample(300, 300, true, 3.23)).toBe(true);
  });

  it('detects taskbar band proximity and enforces debounced SurfaceGate recovery', () => {
    const screen = { left: 0, top: 0, right: 1920, bottom: 1080 };
    const bottomBar = new TaskbarBand(screen, { left: 0, top: 0, right: 1920, bottom: 1032 });
    expect(bottomBar.bottom).toBe(48);
    expect(bottomBar.near(960, 540, screen, 60)).toBe(false);
    expect(bottomBar.near(960, 1070, screen, 60)).toBe(true);
    expect(bottomBar.near(10, 540, screen, 60)).toBe(false);

    const hiddenBar = new TaskbarBand(screen, screen);
    expect(hiddenBar.near(960, 1075, screen, 60)).toBe(true);
    expect(hiddenBar.near(5, 540, screen, 60)).toBe(true);

    const gate = new SurfaceGate();
    expect(gate.observe(true, 10.0, 0)).toBe(true);
    expect(gate.observe(false, 10.05, 0)).toBe(true); // starts 0.12s clear timer
    expect(gate.observe(false, 10.12, 1)).toBe(true); // button held resets timer
    expect(gate.observe(false, 10.15, 0)).toBe(true); // starts clear timer again
    expect(gate.observe(false, 10.28, 0)).toBe(false); // >= 0.12s elapsed -> restored
  });
});

describe('PR #1 PointerFeedbackController & PointerGlyph', () => {
  it('animates text I-beam entry, drag lock, partial retraction, and reduced motion', () => {
    for (const hz of [30, 60, 120]) {
      const dt = 1 / hz;
      const fb = new PointerFeedbackController();
      for (let n = 0; n < hz; n++) {
        const time = 1 + n * dt;
        const down = n >= Math.floor(hz / 4) && n < Math.floor(hz / 2);
        const prev = fb.glyph.beam;
        fb.sample(n, 40, time, down, () => {
          if (down) throw new Error('I-beam resampled during selection drag');
          return n < Math.floor(hz / 2) ? CursorHint.Text : CursorHint.Plain;
        });
        fb.animate(time, down, false);
        const beam = fb.glyph.beam;
        if (down) {
          expect(fb.hint).toBe(CursorHint.Text);
          expect(beam).toBe(1);
        }
        if (n < Math.floor(hz / 2)) expect(beam).toBeGreaterThanOrEqual(prev);
        else expect(beam).toBeLessThanOrEqual(prev);
        if (n === Math.floor(hz / 2)) {
          expect(beam).toBeGreaterThan(0);
          expect(beam).toBeLessThan(1);
        }
        if (n > Math.floor((3 * hz) / 4)) expect(beam).toBe(0);
      }
    }

    const partial = new PointerGlyph();
    partial.advance(CursorHint.Text, 0.04, false);
    const extent = partial.beam;
    partial.advance(CursorHint.Plain, 0.01, false);
    expect(partial.beam).toBeGreaterThan(0);
    expect(partial.beam).toBeLessThan(extent);
    partial.advance(CursorHint.Text, 0.01, true);
    expect(partial.beam).toBe(1);
    partial.advance(CursorHint.Plain, 0.01, true);
    expect(partial.beam).toBe(0);
  });

  it('handles zoom signs, resize axes, drag lock, click shrink + rebound, and canvas drawing', () => {
    const fb = new PointerFeedbackController();
    fb.sample(0, 0, 1, false, () => CursorHint.ZoomIn);
    fb.animate(1, false, true);
    expect(fb.glyph.lens).toBe(1);
    expect(fb.glyph.plus).toBe(1);

    fb.sample(0, 0, 2, false, () => CursorHint.ZoomOut, 1);
    fb.animate(2, false, false);
    expect(fb.glyph.lens).toBe(1);
    expect(fb.glyph.plus).toBeCloseTo(0.5, 4);

    fb.sample(0, 0, 3, false, () => CursorHint.Horizontal, 0);
    fb.animate(3, false, true);
    fb.sample(0, 0, 3.1, true, () => CursorHint.Plain, 0);
    fb.animate(3.1, true, false);
    expect(fb.hint).toBe(CursorHint.Horizontal);
    expect(fb.glyph.arrows).toBe(1);

    fb.sample(0, 0, 3.2, false, () => CursorHint.Plain, 0);
    fb.animate(3.2, false, false);
    expect(fb.hint).toBe(CursorHint.Plain);
    expect(fb.glyph.arrows).toBeGreaterThan(0);
    expect(fb.glyph.arrows).toBeLessThan(1);

    // Link hover enlarge, click shrink, release rebound, and stationary read throttle
    const linkFb = new PointerFeedbackController();
    let reads = 0;
    for (let i = 0; i <= 240; i++) {
      const t = i / 120;
      linkFb.sample(0, 0, t, false, () => {
        reads++;
        return CursorHint.Link;
      });
      linkFb.animate(t, false, false);
    }
    expect(reads).toBeLessThanOrEqual(5);
    expect(linkFb.offset).toBeGreaterThan(1);

    linkFb.animate(2.01, true, false);
    expect(linkFb.offset).toBeLessThan(-1);
    linkFb.animate(2.03, false, false);
    expect(linkFb.offset).toBeLessThan(0);
    linkFb.animate(2.12, false, false);
    expect(linkFb.offset).toBeGreaterThan(2);
    linkFb.animate(2.3, false, false);
    expect(linkFb.offset).toBeLessThanOrEqual(1.7);

    // Ensure all contextual glyph shapes draw cleanly onto a 2D context in both dot and laser styles
    const ctx = createMockCanvasCtx();
    const hints: CursorHintValue[] = [
      CursorHint.Plain,
      CursorHint.Link,
      CursorHint.ZoomIn,
      CursorHint.ZoomOut,
      CursorHint.Horizontal,
      CursorHint.Vertical,
      CursorHint.Descending,
      CursorHint.Ascending,
      CursorHint.Text,
      CursorHint.Move,
      CursorHint.Crosshair,
      CursorHint.Forbidden,
    ];
    for (const style of ['dot', 'laser'] as const) {
      for (const h of hints) {
        const g = new PointerGlyph();
        g.advance(h, 0.2, true);
        if (resizeAxisAngle(h) !== null) {
          expect(g.arrows).toBe(1);
          expect(g.angle).toBe(resizeAxisAngle(h));
        }
        expect(() => g.draw(ctx, 120, 120, 6, 0, style)).not.toThrow();
      }
    }
  });
});

function withFastCatRigDraw<T>(fn: () => T): T {
  const orig = CatRig.draw;
  CatRig.draw = ((_ctx, pose) => CatRig.solve(pose)) as typeof CatRig.draw;
  try {
    return fn();
  } finally {
    CatRig.draw = orig;
  }
}

describe('PR #1 OverlayChoreography (TestOverlay.cjs full behavioral suite)', () => {
  it('renders real CatRig SDF frames with profile skull adjustment and always restores CatRig.DIM.skull', () => {
    const ctx = createMockCanvasCtx();
    const dims = (CatRig.DIM.skull as number[]).slice();
    const choreo = new OverlayChoreography();
    let t = 5000;
    for (let i = 0; i < 6; i++) {
      t += 1000 / 60;
      const res = choreo.paint(ctx, {
        screenX: 500 + i * 12,
        screenY: 400,
        reset: i === 0,
        species: 'orange-cat',
        coatKey: 'orange',
        scale: 0.85,
        distance: 6,
        drag: false,
        margins: [500, 500, 400, 400],
        clear: true,
        dotVisible: false,
        nowMs: t,
      });
      expect(Number.isFinite(res.x + res.y)).toBe(true);
      expect(CatRig.DIM.skull).toEqual(dims);
    }
  });

  it('pins the idle dot without premature roll, restores CatRig.DIM.skull, handles interrupts, and sleeps', () => {
    withFastCatRigDraw(() => {
    const ctx = createMockCanvasCtx();
    const dims = (CatRig.DIM.skull as number[]).slice();

    for (const scale of [0.5, 0.695, 1, 1.5]) {
      for (const stop of ['finish', 'click', 'drag', 'nudge', 'reduced'] as const) {
        const choreo = new OverlayChoreography();
        let t = 10000;
        const hx = 18;
        const hy = -11;
        const diameter = scale > 1 ? 8 : 4;
        const seen = new Set<string>();
        let contact = false;

        for (let i = 0; i < 225; i++) {
          t += 1000 / 60;
          const interrupt = i >= 75 && stop !== 'finish' && stop !== 'reduced';
          const age = i < 60 || interrupt ? -1 : (i - 60) / 60;
          const hit: 0 | 1 = i === 75 && stop === 'click' ? 1 : 0;
          const shift = interrupt && stop === 'nudge' ? 2 : 0;

          const res = choreo.paint(ctx, {
            screenX: 4000 + shift,
            screenY: 5000,
            anchorCanvasX: 240 + hx + shift,
            anchorCanvasY: 240 + hy,
            hotspotCanvasX: 240 + hx + shift,
            hotspotCanvasY: 240 + hy,
            hit,
            reset: i === 0,
            species: scale === 1 ? 'orange-cat' : 'black-cat',
            coatKey: scale === 1 ? 'orange' : 'black',
            scale,
            distance: 0,
            drag: stop === 'drag' && interrupt,
            margins: [800, 800, 500, 500],
            clear: true,
            dotVisible: true,
            idleAge: age,
            diameter,
            reducedMotion: stop === 'reduced',
            nowMs: t,
          });
          seen.add(res.state);
          expect(CatRig.DIM.skull).toEqual(dims);

          const b = choreo.catchBall;
          if (i < 60 || i >= 107 || interrupt || stop === 'reduced') {
            expect(b, `stale catchBall ${stop} ${scale} ${i}`).toBeNull();
            expect(choreo.oldBall, `stale oldBall ${stop} ${scale} ${i}`).toBeNull();
          } else {
            expect(b).not.toBeNull();
            if (b) {
              expect(Number.isFinite(b.x + b.y)).toBe(true);
              if (i === 60) {
                expect([b.x, b.y, b.radius]).toEqual([240 + hx, 240 + hy, diameter / 2]);
              }
              if (i >= 60 && i <= 85) {
                expect([b.x, b.y]).toEqual([240 + hx, 240 + hy]);
              }
              if (i === 74 || i === 81) {
                const foot = CatRig.project(CatRig.solve(res.pose)[b.key].foot);
                expect(Math.hypot(b.x - res.x - scale * foot.x, b.y - res.y - scale * foot.y)).toBeLessThan(
                  5 * scale
                );
                contact = true;
              }
            }
          }
        }
        if (stop !== 'reduced') expect(contact).toBe(true);
        if (stop === 'finish') {
          expect(seen.has('sit')).toBe(true);
          expect(seen.has('sleep')).toBe(true);
        }
      }
    }
    });
  });

  it('completes directional catches, ground roll under belly, gentle wake pat, and immediate fast escape', () => {
    withFastCatRigDraw(() => {
    const ctx = createMockCanvasCtx();

    for (const mode of ['near', 'fast', 'click', 'drag', 'reduce'] as const) {
      const choreo = new OverlayChoreography();
      let t = 10000;
      const scale = 0.695;
      let contactX = 0;
      let stroke = 0;
      let wasPatting = false;
      let peak = 0;

      for (let i = 0; i <= 300; i++) {
        t += 1000 / 60;
        const wake = i >= 246;
        const reduced = mode === 'reduce' && wake;
        const distance = mode === 'fast' ? 18 : mode === 'near' ? 1 : 0;
        const x = 5000 - (wake ? Math.min(18, i - 245) * distance : 0);

        const res = choreo.paint(ctx, {
          screenX: x,
          screenY: 5000,
          anchorCanvasX: 240,
          anchorCanvasY: 240,
          hotspotCanvasX: 240,
          hotspotCanvasY: 240,
          hit: i === 246 && mode === 'click' ? 1 : 0,
          reset: i === 0,
          species: 'black-cat',
          coatKey: 'black',
          scale,
          distance: 0,
          drag: wake && mode === 'drag',
          margins: [500, 500, 500, 500],
          clear: true,
          dotVisible: true,
          idleAge: i >= 60 && !wake ? (i - 60) / 60 : -1,
          diameter: 6,
          reducedMotion: reduced,
          nowMs: t,
        });

        if (i === 74) contactX = choreo.catchBall?.x ?? 0;
        if (i === 101) {
          const b = choreo.catchBall!;
          expect(b).not.toBeNull();
          expect(b.behind).toBeGreaterThan(0.95);
          expect(b.opacity).toBe(0);
          expect(b.x).toBeGreaterThan(contactX);
          expect(Math.abs(b.y - res.y)).toBeLessThan(scale * 3);
          expect(Math.abs(b.x - res.x)).toBeLessThan(scale * 7);
        }
        if (i === 245) {
          expect(choreo.orbit?.guarding).toBe(true);
          expect(choreo.catFrame?.state).toBe('sleep');
          expect(choreo.oldBall).toBeNull();
        }
        if (wake) {
          expect(choreo.orbit?.guarding).toBe(false);
          expect(choreo.catchBall).toBeNull();
          expect(choreo.oldBall).toBeNull();
          const pat = choreo.orbit?.search?.pat ?? 0;
          if (pat > 0.1 && !wasPatting) stroke++;
          wasPatting = pat > 0.1;
          peak = Math.max(peak, pat);
        }
      }

      if (mode === 'near') {
        expect(stroke).toBe(1);
        expect(peak).toBeGreaterThan(0.9);
      } else {
        expect(peak).toBe(0);
      }
    }
    });
  });

  it('flows directly from scoop into sleep without sitting back up and wakes cleanly on tiny vs fast movement', () => {
    withFastCatRigDraw(() => {
    const ctx = createMockCanvasCtx();

    for (const [vx, vy] of [
      [1100, 0],
      [-1100, 0],
      [0, 850],
      [0, -850],
      [0, 0],
    ]) {
      for (const gap of [0, 60]) {
        const choreo = new OverlayChoreography();
        let t = 10000;
        const hz = 60;
        let x = 100000;
        let y = 100000;
        let extra: number | null = null;
        let asleep = false;

        for (let i = -hz; i < 3 * hz; i++) {
          t += 1000 / hz;
          if (i <= 0) {
            x += vx / hz;
            y += vy / hz;
          }
          const age = i >= hz ? (i - hz) / hz : -1;
          const res = choreo.paint(ctx, {
            screenX: x,
            screenY: y,
            anchorCanvasX: 240,
            anchorCanvasY: 240,
            hotspotCanvasX: 240,
            hotspotCanvasY: 240,
            reset: i === -hz,
            species: 'black-cat',
            coatKey: 'black',
            scale: 0.695,
            distance: gap,
            drag: false,
            margins: [900, 900, 600, 600],
            clear: true,
            dotVisible: true,
            idleAge: age,
            diameter: 6,
            nowMs: t,
          });

          if (age >= 0 && extra === null) extra = choreo.catchBall?.extra ?? null;
          if (extra !== null && age >= 0.66 + extra) {
            expect(res.pose.head.y).toBeLessThan(34);
            expect(res.pose.chest.y).toBeLessThan(17);
            if (age < 1.61 + extra && res.state === 'sleep') asleep = true;
          }
        }
        expect(extra).not.toBeNull();
        expect(asleep).toBe(true);
      }
    }

    // One-point nudge peek under paws vs fast chase & acceleration
    for (const kind of ['tiny', 'gentle', 'fast', 'accelerate'] as const) {
      const choreo = new OverlayChoreography();
      let t = 10000;
      let x = 5000;
      let down: ReturnType<typeof CatPose.clone> | null = null;
      let up: ReturnType<typeof CatPose.clone> | null = null;
      let dip = 0;
      let runAt: number | null = null;

      for (let i = 0; i < 246; i++) {
        const wake = i - 201;
        t += wake === 0 ? 125 : 1000 / 60;
        if (wake >= 0) {
          if (kind === 'fast' || (kind === 'accelerate' && wake >= 9)) x -= 16;
          else if (kind === 'tiny') x -= wake === 0 ? 1 : 0;
          else if (wake < 15) x -= 0.6;
        }
        const res = choreo.paint(ctx, {
          screenX: x,
          screenY: 5000,
          anchorCanvasX: 240,
          anchorCanvasY: 240,
          hotspotCanvasX: 240,
          hotspotCanvasY: 240,
          reset: i === 0,
          species: 'black-cat',
          coatKey: 'black',
          scale: 0.695,
          distance: 0,
          drag: false,
          margins: [700, 700, 600, 600],
          clear: true,
          dotVisible: true,
          idleAge: i >= 60 && wake < 0 ? (i - 60) / 60 : -1,
          diameter: 6,
          nowMs: t,
        });
        if (wake === -1) expect(res.state).toBe('sleep');
        if (wake < 0) continue;
        if (res.state === 'run' && runAt === null) runAt = wake;
        if (wake === 10) down = res.pose;
        if (wake === 6) dip = res.pose.head.y;
        if (wake === 29) up = res.pose;
        if (kind === 'fast') expect(choreo.orbit?.search).toBeNull();
        if (kind === 'accelerate' && wake > 15) expect(choreo.orbit?.search).toBeNull();
      }
      if (kind === 'tiny' || kind === 'gentle') {
        expect(down!.head.y).toBeLessThan(dip);
        expect(down!.head.pitch).toBeGreaterThan(0.38);
        expect(down!.eyes.lookY).toBeLessThan(-0.55);
        expect(down!.chest.y).toBeLessThan(16);
        expect(up!.head.y).toBeGreaterThan(43);
        expect(up!.eyes.open).toBeGreaterThan(0.65);
        expect(up!.head.yaw).toBeLessThan(down!.head.yaw - 0.45);
      } else {
        expect(runAt).not.toBeNull();
        expect(runAt!).toBeLessThanOrEqual(kind === 'fast' ? 13 : 22);
      }
    }
    });
  });

  it('cycles all 3 settling gestures & dream flicks, honors link glance, stride entrance, and taskbar clearance', () => {
    withFastCatRigDraw(() => {
    const ctx = createMockCanvasCtx();

    // 1. Three settling gestures + 17s dream ear/tail flicks
    const sharedChoreo = new OverlayChoreography();
    const kinds = new Set<number>();
    let t = 10000;
    for (const deg of [-76, -24, 54]) {
      const a = (deg * Math.PI) / 180;
      let dream = false;
      let restInfo: { kind: number; start: number } | undefined;
      for (let i = -85; i < 240; i++) {
        t += i < 155 ? 1000 / 60 : 125;
        const d = Math.min(0, i) * 2;
        const age = i < 60 ? -1 : (Math.min(i, 154) - 60) / 60 + Math.max(0, i - 154) / 8;
        const res = sharedChoreo.paint(ctx, {
          screenX: 5000 + d * Math.sin(a),
          screenY: 5000 + d * Math.cos(a),
          anchorCanvasX: 240,
          anchorCanvasY: 240,
          hotspotCanvasX: 240,
          hotspotCanvasY: 240,
          reset: i === -85,
          species: 'black-cat',
          coatKey: 'black',
          scale: 1,
          distance: 0,
          drag: false,
          margins: [600, 600, 600, 600],
          clear: true,
          dotVisible: true,
          idleAge: age,
          diameter: 7,
          nowMs: t,
        });
        if (i === 114) {
          restInfo = sharedChoreo.orbit?.rest;
          expect(res.state).toBe('lieDown');
          expect(restInfo).toBeDefined();
          kinds.add(restInfo!.kind);
        }
        if (i >= 150 && restInfo) {
          expect(res.state).toBe('sleep');
          const base = sharedChoreo.catFrame!.pose;
          const twitch =
            res.pose.earL.splay + res.pose.earR.splay - base.earL.splay - base.earR.splay > 0.12 ||
            Math.abs(Math.abs(res.pose.tail.curlSide) - Math.abs(base.tail.curlSide)) > 0.12;
          if (twitch) {
            expect(Math.abs(age - restInfo.start - 6 - 2 * restInfo.kind)).toBeLessThan(1.25);
            dream = true;
          }
        }
      }
      expect(dream).toBe(true);
    }
    expect(kinds.size).toBe(3);

    // 2. One-shot link hover glance
    const runLinkHover = (enabled: boolean) => {
      const choreo = new OverlayChoreography();
      let now = 20000;
      const rows: { x: number; y: number; h: number; state: string }[] = [];
      for (let i = 0; i < 88; i++) {
        now += 1000 / 60;
        const res = choreo.paint(ctx, {
          screenX: 800,
          screenY: 600,
          anchorCanvasX: 240,
          anchorCanvasY: 240,
          hotspotCanvasX: 240,
          hotspotCanvasY: 240,
          hit: i === 82 ? 1 : 0,
          reset: i === 0,
          species: 'black-cat',
          coatKey: 'black',
          scale: 0.695,
          distance: 0,
          drag: false,
          margins: [800, 600, 500, 500],
          clear: true,
          dotVisible: true,
          hint: enabled && i >= 22 ? CursorHint.Link : CursorHint.Plain,
          nowMs: now,
        });
        rows.push({ x: res.x, y: res.y, h: res.pose.head.y, state: res.state });
      }
      return rows;
    };
    const regular = runLinkHover(false);
    const link = runLinkHover(true);
    for (const idx of [22, 30, 49, 80, 83]) {
      expect(link[idx].x).toBeCloseTo(regular[idx].x, 5);
      expect(link[idx].y).toBeCloseTo(regular[idx].y, 5);
      expect(link[idx].state).toBe(regular[idx].state);
    }
    expect(link[30].h).toBeLessThan(regular[30].h - 1.5);
    expect(Math.abs(link[49].h - regular[49].h)).toBeLessThan(0.1);
    expect(link.some((r) => r.state === 'pawLeft')).toBe(true);

    // 3. Stride-driven entrance from both left and right edges
    for (const side of [1, -1]) {
      const choreo = new OverlayChoreography();
      let now = 30000;
      const margins: [number, number, number, number] =
        side > 0 ? [600, 600, 500, 500] : [1100, 10, 500, 500];
      const xs: number[] = [];
      const paws: number[] = [];
      let lastHeadPitch = 0;
      for (let i = 0; i < 60; i++) {
        now += 1000 / 60;
        const age = Math.max(0, i / 60 - 0.135);
        const res = choreo.paint(ctx, {
          screenX: 5000,
          screenY: 5000,
          anchorCanvasX: 240,
          anchorCanvasY: 240,
          hotspotCanvasX: 240,
          hotspotCanvasY: 240,
          reset: i === 0,
          species: 'black-cat',
          coatKey: 'black',
          scale: 0.695,
          distance: 0,
          drag: false,
          margins,
          clear: true,
          dotVisible: true,
          entry: age,
          nowMs: now,
        });
        if (age <= 0) continue;
        xs.push((res.x - 240) * side);
        paws.push(res.pose.legFL.z);
        lastHeadPitch = res.pose.head.pitch;
      }
      expect(xs[0] - xs[xs.length - 1]).toBeGreaterThan(40);
      expect(xs[xs.length - 1]).toBeGreaterThan(25);
      expect(lastHeadPitch).toBeGreaterThan(0.16);
      expect(Math.max(...paws) - Math.min(...paws)).toBeGreaterThan(12);
    }

    // 4. Taskbar/Dock clearance plus drag front-paw anchor handoff
    for (const side of [-1, 0, 1] as const) {
      const choreo = new OverlayChoreography();
      let now = 40000;
      const inset = 59;
      const scale = 0.695;
      const dock: [number, number, number] = [
        side === 1 ? inset : 0,
        side === -1 ? inset : 0,
        side ? 0 : inset,
      ];
      for (let i = 0; i < 195; i++) {
        const off = Math.max(12, 190 - i * 3) + (i > 177 ? (i - 177) * 3 : 0);
        const slide = 355 + Math.min(i, 100) * 2;
        const x = side === 1 ? off : side === -1 ? 1512 - off : slide;
        const y = side ? slide : 982 - off;
        const held = i >= 164;
        now += 1000 / 60;
        const res = choreo.paint(ctx, {
          screenX: x,
          screenY: y,
          anchorCanvasX: 240,
          anchorCanvasY: 240,
          hotspotCanvasX: 240,
          hotspotCanvasY: 240,
          hit: i === 115 ? 1 : 0,
          reset: i === 0,
          species: 'black-cat',
          coatKey: 'black',
          scale,
          distance: 0,
          drag: held,
          margins: [x, 1512 - x, y, 982 - y],
          clear: true,
          dotVisible: true,
          dock,
          nowMs: now,
        });
        if (off < inset && !held) {
          const clearance = off + (side ? side * (res.x - 240) : 240 - res.y) - inset;
          expect(clearance).toBeGreaterThanOrEqual((side ? 54 : 17) * scale);
        }
        if (held && i > 170) {
          const a = projectedPawMidpoint(res.pose);
          expect(Math.hypot(res.x + a.x * scale - 240, res.y + a.y * scale - 240)).toBeLessThan(0.001);
        }
      }
    }
    });
  });

  it('supports custom 3D skeletal models (Maliketh) through full choreography and idle dot catch', () => {
    const ctx = createMockCanvasCtx();
    const choreo = new OverlayChoreography();
    let t = 50000;
    let sawBall = false;
    let sawSleep = false;

    for (let i = 0; i < 200; i++) {
      t += 1000 / 60;
      const age = i >= 60 ? (i - 60) / 60 : -1;
      const res = choreo.paint(ctx, {
        screenX: 640,
        screenY: 360,
        reset: i === 0,
        species: MALIKETH_SPECIES_ID,
        coatKey: MALIKETH_SPECIES_ID,
        scale: 0.85,
        distance: 8,
        drag: false,
        margins: [640, 640, 360, 360],
        clear: true,
        dotVisible: true,
        idleAge: age,
        diameter: 6,
        nowMs: t,
      });
      expect(Number.isFinite(res.x)).toBe(true);
      expect(Number.isFinite(res.y)).toBe(true);
      if (res.ballActive) sawBall = true;
      if (res.sleeping) sawSleep = true;
    }
    expect(sawBall).toBe(true);
    expect(sawSleep).toBe(true);
  });
});

describe('SpaceX-Vision absorbed behaviors: grooming, speechless, top-strip clearance & new 3D cats', () => {
  it('enforces IdleGroomScheduler rules (<5s off, 5-9s once, >=10s per block, max 2 consecutive repeats)', () => {
    const basePose = evalLickPawPose(0);

    // < 5s sleep delay: never schedules grooming
    const shortSched = new IdleGroomScheduler(() => 0.1);
    for (let ms = 0; ms <= 4500; ms += 100) {
      const r = shortSched.update(ms, 'sit', basePose, 4, true, false);
      expect(r.active).toBe(false);
    }

    // 5..9s sleep delay: schedules 1 grooming animation & blends smoothly back
    const medSched = new IdleGroomScheduler(() => 0.25);
    let activeCount = 0;
    let sawLickOrScratch = false;
    for (let ms = 0; ms <= 8000; ms += 50) {
      const r = medSched.update(ms, 'sit', basePose, 6, true, false);
      if (r.active) {
        activeCount++;
        if (r.kind) sawLickOrScratch = true;
        expect(r.pose).not.toBeNull();
      }
    }
    expect(activeCount).toBeGreaterThan(20);
    expect(sawLickOrScratch).toBe(true);

    // Max 2 consecutive repeats even with constant 0.0 RNG (which always prefers 'lickPaw')
    const repeatSched = new IdleGroomScheduler(() => 0.0);
    const picks = Array.from({ length: 6 }, () => repeatSched.pickNextKind());
    expect(picks).toEqual(['lickPaw', 'lickPaw', 'earScratch', 'lickPaw', 'lickPaw', 'earScratch']);

    // Ear scratch squint peaks during comb strokes and settles to 0 at edges
    expect(evalEarScratchSquint(0)).toBe(0);
    expect(evalEarScratchSquint(1.4)).toBeGreaterThan(0.9);
    expect(evalEarScratchSquint(3.4)).toBe(0);
    const scratchPose = evalEarScratchPose(1.15);
    expect(Number.isFinite(scratchPose.earL.pitch)).toBe(true);

    const ctx = createMockCanvasCtx();
    expect(() => drawEarScratchWink(ctx, scratchPose, 200, 200, 1, 0.9, 'calico')).not.toThrow();
  });

  it('triggers SpeechlessTracker after 2s of fast uncatchable motion and exits smoothly once stopped', () => {
    const tracker = new SpeechlessTracker();
    const basePose = evalLickPawPose(0);
    let now = 1000;
    let px = 0;
    let activatedAt: number | null = null;
    let sawDots = false;

    // Move pointer at ~3000 px/s while pet stays stuck at (0, 0) (>260px behind)
    for (let i = 0; i < 160; i++) {
      now += 20;
      px += 60;
      tracker.recordPointer(px, 100, now);
      const frame = tracker.update(now, px, 100, 0, 100, 'run', basePose, {
        enabled: true,
        dragging: false,
        interrupted: false,
      });
      if (frame.active && activatedAt === null) {
        activatedAt = now;
      }
      if (frame.dots && frame.dots.some((d) => d > 0.1)) {
        sawDots = true;
      }
    }

    expect(activatedAt).not.toBeNull();
    expect(activatedAt! - 1000).toBeGreaterThanOrEqual(2000);
    expect(sawDots).toBe(true);

    const ctx = createMockCanvasCtx();
    const activeFrame = tracker.update(now + 20, px, 100, 0, 100, 'run', basePose, {
      enabled: true,
      dragging: false,
      interrupted: false,
    });
    expect(() =>
      drawSpeechlessOverlay(ctx, activeFrame.pose!, 200, 200, 1, activeFrame.eyes, activeFrame.dots, now, 'goldenShaded')
    ).not.toThrow();

    // Stop moving pointer -> exits cleanly after 250ms stop + 400ms blend
    let exited = false;
    for (let i = 0; i < 60; i++) {
      now += 20;
      const frame = tracker.update(now, px, 100, 0, 100, 'sit', basePose, {
        enabled: true,
        dragging: false,
        interrupted: false,
      });
      if (!frame.active) {
        exited = true;
        break;
      }
    }
    expect(exited).toBe(true);
  });

  it('pushes pet clear of the top 44px window titlebar strip and paints Calico & Golden Shaded cats in laser mode', () => {
    const ctx = createMockCanvasCtx();
    const dims = (CatRig.DIM.skull as number[]).slice();

    // 1. Top 44px titlebar safety strip clearance
    const choreoTop = new OverlayChoreography();
    let t = 60000;
    let lastRes = choreoTop.paint(ctx, {
      screenX: 900,
      screenY: 16,
      anchorCanvasX: 900,
      anchorCanvasY: 16,
      hotspotCanvasX: 900,
      hotspotCanvasY: 16,
      reset: true,
      species: 'black-cat',
      coatKey: 'black',
      scale: 0.85,
      distance: 0,
      drag: false,
      margins: [900, 1020, 16, 1064],
      clear: true,
      clearTopStrip: true,
      dotVisible: true,
      pointerStyle: 'laser',
      nowMs: t,
    });
    for (let i = 0; i < 30; i++) {
      t += 1000 / 60;
      lastRes = choreoTop.paint(ctx, {
        screenX: 900,
        screenY: 16,
        anchorCanvasX: 900,
        anchorCanvasY: 16,
        hotspotCanvasX: 900,
        hotspotCanvasY: 16,
        reset: false,
        species: 'black-cat',
        coatKey: 'black',
        scale: 0.85,
        distance: 0,
        drag: false,
        margins: [900, 1020, 16, 1064],
        clear: true,
        clearTopStrip: true,
        dotVisible: true,
        pointerStyle: 'laser',
        nowMs: t,
      });
    }
    expect(lastRes.y).toBeGreaterThan(56);

    // 2. Calico & Golden Shaded 3D cats paint cleanly with laser ball and custom opacity
    for (const [species, coatKey, expectedSkull] of [
      ['calico-cat', 'calico', [26, 20, 21.5]],
      ['golden-shaded-cat', 'goldenShaded', [28, 22.5, 23]],
    ] as const) {
      const c = new OverlayChoreography();
      let now = 70000;
      for (let i = 0; i < 5; i++) {
        now += 1000 / 60;
        const r = c.paint(ctx, {
          screenX: 600 + i * 10,
          screenY: 420,
          reset: i === 0,
          species,
          coatKey,
          scale: 0.85,
          distance: 6,
          drag: false,
          margins: [600, 600, 420, 420],
          clear: true,
          dotVisible: true,
          pointerStyle: 'laser',
          opacity: 0.75,
          idleAge: i >= 3 ? 0.1 : -1,
          diameter: 6,
          nowMs: now,
        });
        expect(Number.isFinite(r.x + r.y)).toBe(true);
        expect(CatRig.DIM.skull).toEqual([...expectedSkull]);
      }
    }
    expect(dims).toEqual([26, 20, 21.5]);
  });

  it('pauses briefly to lock on during fast flicks, then pounces forward to the stopped cursor, with smart text offset and JSON profile round-trip', () => {
    // 1. SpeedFollower brief-pause -> lock-on crouch -> parabolic forward pounce to stopped cursor
    const follower = new SpeedFollower();
    follower.advance(100, 300, 0, 1.0, false, true);
    let peakChargeDuringPause = 0;
    let maxMovedDuringPause = 0;
    let peakPounce = 0;
    let cur = { x: 100, y: 300 };

    // Fast flick at t=1/60 to (1700, 300), then mouse stays stopped there for 0.6s (36 frames)
    for (let i = 1; i <= 36; i++) {
      const tSec = i / 60;
      const step = follower.advance(1700, 300, tSec, 1.0, false, true);
      cur = step;
      if (tSec <= 0.12) {
        // Pet stays planted & crouches in anticipation during the initial pause beat
        peakChargeDuringPause = Math.max(peakChargeDuringPause, step.pounceCharge);
        maxMovedDuringPause = Math.max(maxMovedDuringPause, Math.hypot(step.x - 100, step.y - 300));
      }
      peakPounce = Math.max(peakPounce, step.pounceIntensity);
    }
    expect(maxMovedDuringPause).toBeLessThan(10);
    expect(peakChargeDuringPause).toBeGreaterThan(0.5);
    expect(peakPounce).toBeGreaterThan(0.6);
    expect(cur.x).toBeGreaterThan(1650);

    // 2. OverlayChoreography applies stalking crouch (pounceCharge), airborne leap (pounceIntensity),
    //    and text-cursor avoidance in system pointer mode
    const ctx = createMockCanvasCtx();
    const choreo = new OverlayChoreography();
    let t = 80000;
    let crouchChestY = Infinity;
    let peakAirY = 0;
    for (let i = 0; i < 16; i++) {
      t += 1000 / 60;
      const crouching = i >= 1 && i <= 5;
      const leaping = i >= 7 && i <= 12;
      const r = choreo.paint(ctx, {
        screenX: 400 + (leaping ? (i - 6) * 60 : 0),
        screenY: 400,
        reset: i === 0,
        species: 'fox',
        coatKey: 'fox',
        scale: 0.9,
        distance: 0,
        drag: false,
        margins: [400, 1000, 400, 500],
        clear: true,
        dotVisible: false,
        pointerStyle: 'system',
        keepOnTextCursor: true,
        hint: CursorHint.Text,
        pounceCharge: crouching ? 0.95 : 0,
        pounceIntensity: leaping ? 0.9 : 0,
        pounceDirX: 1,
        pounceDirY: 0,
        nowMs: t,
      });
      if (crouching) crouchChestY = Math.min(crouchChestY, r.pose.chest.y);
      peakAirY = Math.max(peakAirY, r.pose.root.y);
      expect(Number.isFinite(r.x + r.y)).toBe(true);
    }
    expect(crouchChestY).toBeLessThan(26);
    expect(peakAirY).toBeGreaterThan(10);

    // 3. Settings JSON profile export / import round-trip & reserved hotkey check
    const raw = exportConfigProfileJson({
      ...DEFAULT_PET_CONFIG,
      species: 'redpanda',
      pointerStyle: 'fish',
      hideOnScreenshot: true,
      toggleHotkey: 'Alt+Shift+C',
    });
    const parsed = parseImportedProfileJson(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config.species).toBe('redpanda');
      expect(parsed.config.pointerStyle).toBe('fish');
      expect(parsed.config.hideOnScreenshot).toBe(true);
      expect(parsed.config.toggleHotkey).toBe('Alt+Shift+C');
    }
    expect(isReservedCombo('Ctrl+C')).toBe(true);
    expect(isReservedCombo('Alt+F4')).toBe(true);
    expect(isReservedCombo('Ctrl+Alt+P')).toBe(false);
  });

  it('bypasses fast-flick pounce on rapid back-and-forth shaking and triggers spinFall dizzy reaction', () => {
    // 1. Rapid back-and-forth mouse reversals immediately cancel pounce pause so strokes flow 1:1
    const follower = new SpeedFollower();
    follower.advance(500, 400, 0, 1.0, false, true);
    let maxFollowDeltaAfterReversal = 0;
    let chargeAfterReversal = 0;
    let x = 500;
    const targets = [760, 420, 780, 400, 760, 420, 760, 400];
    let tSec = 0;
    for (let s = 0; s < targets.length; s++) {
      const dst = targets[s];
      for (let k = 1; k <= 4; k++) {
        tSec += 1 / 60;
        x = x + ((dst - x) * k) / 4;
        const out = follower.advance(x, 400, tSec, 1.0, false, true);
        if (s >= 2) {
          maxFollowDeltaAfterReversal = Math.max(maxFollowDeltaAfterReversal, Math.abs(out.x - x));
          chargeAfterReversal = Math.max(chargeAfterReversal, out.pounceCharge);
        }
      }
    }
    expect(chargeAfterReversal).toBe(0);
    expect(maxFollowDeltaAfterReversal).toBeLessThan(2);

    // 2. OverlayChoreography triggers spinFall (眩晕) from raw hotspot shaking even if screenX is paused/charging
    withFastCatRigDraw(() => {
      const ctx = createMockCanvasCtx();
      const choreo = new OverlayChoreography();
      let now = 90000;
      let sawSpinFall = false;
      for (let i = 0; i < 65; i++) {
        now += 1000 / 60;
        // Vigorous left-right vigorous mouse shaking (>= 260px amplitude, >= 1600px/s)
        const stroke = Math.floor(i / 5);
        const phase = (i % 5) / 4;
        const dir = stroke % 2 === 0 ? 1 : -1;
        const rawX = 600 + dir * (-170 + 340 * phase);
        const res = choreo.paint(ctx, {
          screenX: 600, // simulate paused followed position during pounce wait!
          screenY: 420,
          anchorCanvasX: 600,
          anchorCanvasY: 420,
          hotspotCanvasX: rawX,
          hotspotCanvasY: 420,
          reset: i === 0,
          species: 'orange-cat',
          coatKey: 'orange',
          scale: 0.9,
          distance: 0,
          drag: false,
          margins: [600, 1000, 420, 500],
          clear: true,
          dotVisible: false,
          pounceCharge: 0.85,
          nowMs: now,
        });
        if (res.rawState === 'spinFall') {
          sawSpinFall = true;
          break;
        }
      }
      expect(sawSpinFall).toBe(true);
    });
  });

  it('maintains rhythmic two-paw pushing posture locked to cursor during continuous file drags', () => {
    withFastCatRigDraw(() => {
      const ctx = createMockCanvasCtx();
      const choreo = new OverlayChoreography();
      let now = 95000;
      const scale = 0.85;
      let sawStretch = false;
      let pawYMin = Infinity;
      let pawYMax = -Infinity;

      for (let i = 0; i < 45; i++) {
        now += 1000 / 60;
        const x = 360 + i * 7;
        const res = choreo.paint(ctx, {
          screenX: x,
          screenY: 420,
          anchorCanvasX: x,
          anchorCanvasY: 420,
          hotspotCanvasX: x,
          hotspotCanvasY: 420,
          reset: i === 0,
          species: 'orange-cat',
          coatKey: 'orange',
          scale,
          distance: 0,
          drag: i >= 4,
          margins: [x, 1600 - x, 420, 600],
          clear: true,
          dotVisible: false,
          nowMs: now,
        });
        if (i >= 16) {
          if (res.rawState === 'stretch') sawStretch = true;
          pawYMin = Math.min(pawYMin, res.pose.legFL.y);
          pawYMax = Math.max(pawYMax, res.pose.legFL.y);
          const a = projectedPawMidpoint(res.pose);
          expect(Math.hypot(res.x + a.x * scale - x, res.y + a.y * scale - 420)).toBeLessThan(0.001);
        }
      }
      expect(sawStretch).toBe(true);
      expect(pawYMax - pawYMin).toBeGreaterThan(0.05);
    });
  });
});
