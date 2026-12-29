import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyAppearanceConfig,
  BUILTIN_PET_ORDER,
  CatController,
  CatRig,
  drawPet,
  getActiveCoatKey,
  getAnimalScale,
  renderCoatAvatar,
  syncActiveAnimal,
} from '../engine/catRuntime';
import { OverlayChoreography } from '../engine/overlayChoreography';
import { SurfaceGate } from '../engine/pointerFeedback';
import { DEFAULT_PET_CONFIG, type PetConfig } from '../engine/types';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.OffscreenCanvas === 'undefined') {
    g.OffscreenCanvas = class MockOffscreenCanvas {
      width: number;
      height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return createRichMockCtx();
      }
    };
  }
  if (typeof g.Path2D === 'undefined') {
    g.Path2D = class MockPath2D {
      moveTo() {}
      lineTo() {}
      quadraticCurveTo() {}
      bezierCurveTo() {}
      arc() {}
      closePath() {}
    };
  }
});

function createRichMockCtx(): CanvasRenderingContext2D {
  const noop = () => {};
  const grad = { addColorStop: noop } as unknown as CanvasGradient;
  let drawCalls = 0;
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
    fill: () => {
      drawCalls += 1;
    },
    stroke: () => {
      drawCalls += 1;
    },
    fillRect: () => {
      drawCalls += 1;
    },
    strokeRect: noop,
    clearRect: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    transform: noop,
    setTransform: noop,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) as DOMMatrix,
    setLineDash: noop,
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
    }),
    putImageData: noop,
    drawImage: () => {
      drawCalls += 1;
    },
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
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    font: '12px sans-serif',
    get _drawCalls() {
      return drawCalls;
    },
  } as unknown as CanvasRenderingContext2D;
}

describe('Live species switching across all 25 built-in pets', () => {
  it('switches sequentially through all 25 built-in species in OverlayChoreography without throwing or NaN', () => {
    const ctx = createRichMockCtx();
    const choreo = new OverlayChoreography();
    let now = 10000;

    for (const renderLook of ['lit', 'flat'] as const) {
      for (const species of BUILTIN_PET_ORDER) {
        const cfg: PetConfig = { ...DEFAULT_PET_CONFIG, species, renderLook };
        const coatKey = getActiveCoatKey(cfg);
        const scale = 0.88 * getAnimalScale(species);

        // Simulate multiple frames + interactions on this species
        for (let f = 0; f < 8; f++) {
          now += 16.67;
          const res = choreo.paint(ctx, {
            screenX: 600 + f * 6,
            screenY: 420 + (f % 2) * 3,
            hit: f === 3 ? 1 : 0,
            reset: false,
            species,
            coatKey,
            customColors: cfg.customColors,
            scale,
            distance: 0,
            drag: f === 5,
            scrollY: f === 6 ? 120 : 0,
            margins: [600, 600, 420, 420],
            clear: true,
            dotVisible: false,
            nowMs: now,
            appearance: {
              renderLook,
              outlineWidth: cfg.outlineWidth,
              stripesEnabled: cfg.stripesEnabled,
              stripeColor: cfg.stripeColor,
            },
          });
          expect(Number.isFinite(res.x), `NaN x on ${species} (${renderLook})`).toBe(true);
          expect(Number.isFinite(res.y), `NaN y on ${species} (${renderLook})`).toBe(true);
          expect(Number.isFinite(res.scale), `NaN scale on ${species} (${renderLook})`).toBe(true);
        }
      }
    }
  });

  it('switches through all 25 species on a single CatController + drawPet + renderCoatAvatar', () => {
    const ctx = createRichMockCtx();
    const avatarCtx = createRichMockCtx();
    const ctrl = CatController.create({ x: 400, y: 300, scale: 1, width: 1280, height: 800 });
    let now = 20000;

    for (const species of BUILTIN_PET_ORDER) {
      const cfg: PetConfig = { ...DEFAULT_PET_CONFIG, species };
      syncActiveAnimal(cfg.species, cfg.customColors, cfg);
      const coatKey = getActiveCoatKey(cfg);

      // Render all 25 avatars like HeaderController.sync() does
      for (const id of BUILTIN_PET_ORDER) {
        const ck = getActiveCoatKey({ ...cfg, species: id });
        renderCoatAvatar(avatarCtx, 88, ck);
      }

      // Now update controller & draw active species WITHOUT re-calling syncActiveAnimal first
      // (tests whether renderCoatAvatar polluted CatRig.coat or CatClips.animal!)
      now += 16.67;
      ctrl.pointerMove(450, 320, now);
      const frame = ctrl.update(1 / 60, now);
      expect(Number.isFinite(frame.x + frame.y), `NaN frame on ${species}`).toBe(true);

      const sk = drawPet(ctx, frame.pose, {
        x: frame.x,
        y: frame.y,
        scale: frame.scale,
        species,
        customColors: cfg.customColors,
        coat: coatKey,
        clip: frame.state,
      });
      expect(sk).toBeTruthy();
      expect(Number.isFinite(sk.head.x + sk.head.y + sk.head.z), `NaN head on ${species}`).toBe(true);
    }
  });

  it('keeps CatRig.LIT valid across repeated applyAppearanceConfig + dye + eyes cycles', () => {
    const ctx = createRichMockCtx();
    for (const customEnabled of [false, true, false]) {
      for (const species of BUILTIN_PET_ORDER) {
        const cfg: PetConfig = {
          ...DEFAULT_PET_CONFIG,
          species,
          customColors: { ...DEFAULT_PET_CONFIG.customColors, enabled: customEnabled },
        };
        const coatKey = syncActiveAnimal(cfg.species, cfg.customColors, cfg);
        const pose = CatRig.solve({
          root: { x: 0, y: 0, z: 0, yaw: -0.7, pitch: 0, roll: 0, squash: 1, pivotY: 0 },
          pelvis: { x: 0, y: 28, z: -16.5, roll: 0 },
          chest: { x: 0, y: 29.5, z: 14, roll: 0 },
          head: { x: 0, y: 53, z: 23, yaw: 0, pitch: 0, roll: 0 },
          earL: { pitch: 0, splay: 0 },
          earR: { pitch: 0, splay: 0 },
          legFL: { x: 8.6, y: 0, z: 17, curl: 0 },
          legFR: { x: -8.6, y: 0, z: 17, curl: 0 },
          legBL: { x: 8.6, y: 0, z: -17, curl: 0 },
          legBR: { x: -8.6, y: 0, z: -17, curl: 0 },
          tail: { lift: 0.8, side: 0, curlUp: 0.9, curlSide: 0, wave: 0, phase: 0, ground: 1 },
          eyes: { open: 1, lookX: 0, lookY: 0, happy: 0, dizzy: 0, phase: 0 },
          mouth: { open: 0 },
          spinner: { alpha: 0, phase: 0 },
          fx: { zzz: 0, hearts: 0, stars: 0, impactL: 0, impactR: 0, purr: 0, meow: 0, loud: 1, boil: 0, phase: 0 },
          shadow: { scale: 1, alpha: 1 },
        });
        expect(Number.isFinite(pose.head.x), `solve failed for ${species} custom=${customEnabled}`).toBe(true);
        expect(coatKey.length).toBeGreaterThan(0);
        renderCoatAvatar(ctx, 88, coatKey);
      }
    }
  });

  it('memoizes applyAppearanceConfig so per-frame calls do not wipe CatRig.LIT caches', () => {
    const cfg: PetConfig = { ...DEFAULT_PET_CONFIG, species: 'black-cat', renderLook: 'lit' };
    applyAppearanceConfig(cfg);
    // Simulate CatRig populating its cached lit coat object
    const litBlack = CatRig.LIT.black as { made?: unknown };
    const sentinel = { cached: true };
    litBlack.made = sentinel;
    applyAppearanceConfig(cfg);
    expect(litBlack.made).toBe(sentinel);
  });

  it('recovers SurfaceGate cleanly after a single edge-triggered taskbar leave once debounce elapses', () => {
    const gate = new SurfaceGate();
    // Cursor enters taskbar / tray
    expect(gate.observe(true, 10.0, 0)).toBe(true);
    // Cursor leaves taskbar: first observation arms 120ms debounce
    expect(gate.observe(false, 10.1, 0)).toBe(true);
    // Before 120ms, stays suspended
    expect(gate.observe(false, 10.18, 0)).toBe(true);
    // After >=120ms with no buttons held, overlay resumes!
    expect(gate.observe(false, 10.23, 0)).toBe(false);
  });
});
