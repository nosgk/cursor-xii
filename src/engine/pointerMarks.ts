/**
 * Species-aware vector pointer marks (`paw` paw-print & `fish` dried-fish pointer)
 * plus localized Chinese comic call bubble renderer (`installLocalizedDrawCall`).
 */

import type { PointerStyle } from './types';

const PAW_LIGHT = '#F4F4F1';
const PAW_DARK = '#26231F';

interface PawShapeDef {
  pad: number[][];
  toes: number[][];
  claw?: [number, number];
}

const DEFAULT_PAW_SHAPES: Record<string, PawShapeDef> = {
  cat: {
    pad: [
      [0, -5, 17, 13],
      [0, 4, 20, 9],
      [0, 10, 8, 9.5],
      [15, 9, 9.5, 9],
    ],
    toes: [
      [10.5, -34, 8.6, 12, 6],
      [28.5, -20, 7.8, 11, 26],
    ],
  },
  dog: {
    pad: [[0, 2, 19, 15.5]],
    toes: [
      [10.5, -30, 9.2, 11.5, 5],
      [29, -15, 8.8, 11, 24],
    ],
    claw: [6, 5],
  },
  pug: {
    pad: [[0, 3, 23, 14.5]],
    toes: [
      [11.5, -27, 10, 10.2, 4],
      [33, -13, 9.6, 10.2, 26],
    ],
    claw: [5, 5],
  },
  dachshund: {
    pad: [[0, 2, 17.5, 16.5]],
    toes: [
      [8.8, -30, 7.8, 10.5, 3],
      [25.5, -18, 7.4, 10.5, 18],
    ],
    claw: [13, 5.4],
  },
  golden: {
    pad: [[0, 2, 20.5, 16.5]],
    toes: [
      [11, -31, 10, 12, 5],
      [31, -15, 9.4, 11.4, 25],
    ],
    claw: [6, 5],
  },
  fox: {
    pad: [[0, 3, 14.5, 12.5]],
    toes: [
      [8.6, -32, 7.4, 11.5, 4],
      [23.5, -13, 7, 11, 20],
    ],
    claw: [9, 4.6],
  },
  redpanda: {
    pad: [[0, 2, 23, 12.5]],
    toes: [
      [0, -25, 6.4, 8.6],
      [14, -22, 6.4, 8.6, 10],
      [27.5, -12, 6.2, 8.4, 28],
    ],
    claw: [9, 4.6],
  },
  crab: {
    pad: [[0, 2, 15, 10]],
    toes: [
      [9, -20, 3.6, 10, 14],
      [21, -13, 3.6, 10, 42],
      [27, 1, 3.6, 10, 76],
    ],
  },
  hamster: {
    pad: [
      [0, -1, 13, 11],
      [0, 5, 13, 9],
      [7.5, 8, 7, 6.5, 20],
    ],
    toes: [
      [6.5, -17, 3.6, 12, 16],
      [9.6, -27.5, 4.2, 5, 16],
      [15, -7, 3.6, 12, 60],
      [24.5, -12.5, 4.2, 5, 60],
    ],
  },
  rabbit: {
    pad: [
      [0, 2, 16, 29],
      [0, -8, 18, 17],
      [13, 2, 4, 9, 24],
      [12, 14, 4, 9, 22],
      [8.5, 25, 4, 8, 18],
    ],
    toes: [
      [6.8, -40, 5.8, 9, 4],
      [20, -32, 5.4, 8.6, 18],
    ],
  },
};

interface CompiledPaw {
  path: Path2D;
  tall: number;
}

const pawCache = new Map<string, CompiledPaw>();

function compilePawShape(def: PawShapeDef): CompiledPaw {
  const path = new Path2D();
  const deg = Math.PI / 180;
  let minY = 0;
  let maxY = 0;

  const addEllipse = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rotDeg: number,
    isToe: boolean
  ) => {
    const c = Math.cos(rotDeg * deg);
    const s = Math.sin(rotDeg * deg);
    const rot = (x: number, y: number): [number, number] => [cx + x * c - y * s, cy + x * s + y * c];
    const halfH = Math.hypot(rx * s, ry * c);
    const [mx, my] = rot(rx, 0);
    path.moveTo(mx, my);
    path.ellipse(cx, cy, rx, ry, rotDeg * deg, 0, Math.PI * 2);
    minY = Math.min(minY, cy - halfH);
    maxY = Math.max(maxY, cy + halfH);

    if (!isToe || !def.claw) return;
    const [clLen, clWid] = def.claw;
    const clawY = -ry - 4 - clLen / 2;
    const [ux, uy] = rot(0, clawY);
    const [cmx, cmy] = rot(clWid / 2, clawY);
    path.moveTo(cmx, cmy);
    path.ellipse(ux, uy, clWid / 2, clLen / 2, rotDeg * deg, 0, Math.PI * 2);
    minY = Math.min(minY, uy - clLen / 2);
  };

  for (const group of [def.pad, def.toes]) {
    const isToe = group === def.toes;
    for (const entry of group) {
      const [cx, cy, rx, ry, rotDeg = 0] = entry;
      addEllipse(cx, cy, rx, ry, rotDeg, isToe);
      if (cx !== 0) addEllipse(-cx, cy, rx, ry, -rotDeg, isToe);
    }
  }

  return { path, tall: Math.max(10, maxY - minY) };
}

function getCompiledPaw(animal: string): CompiledPaw {
  const key = animal || 'cat';
  const cached = pawCache.get(key);
  if (cached) return cached;

  const gRig = (globalThis as unknown as { CatRig?: { ANIMALS?: Record<string, { print?: PawShapeDef }> } }).CatRig;
  const specPrint = gRig?.ANIMALS?.[key]?.print;
  const def =
    specPrint ??
    DEFAULT_PAW_SHAPES[key] ??
    (key === 'calicoCat' || key === 'goldenCat' || key === 'mainecoon' || key === 'siamese'
      ? DEFAULT_PAW_SHAPES.cat
      : key === 'maliketh'
        ? DEFAULT_PAW_SHAPES.dog
        : key === 'mouse'
          ? DEFAULT_PAW_SHAPES.hamster
          : DEFAULT_PAW_SHAPES.cat);

  const compiled = compilePawShape(def);
  pawCache.set(key, compiled);
  return compiled;
}

function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [43, 43, 46];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luma([r, g, b]: [number, number, number]): number {
  return (0.3 * r + 0.59 * g + 0.11 * b) / 255;
}

export function matchCoatPointerInk(coatKey: string): string {
  const gRig = (globalThis as unknown as {
    CatRig?: { COATS?: Record<string, { fur?: string; rim?: string }> };
  }).CatRig;
  const coat = gRig?.COATS?.[coatKey];
  if (!coat?.fur) return '#3A353B';
  let rgb = parseHex(coat.fur);
  if (luma(rgb) > 0.5 && coat.rim) {
    rgb = parseHex(coat.rim);
  }
  const scale = Math.min(1, 0.48 / Math.max(0.01, luma(rgb)));
  return (
    '#' +
    rgb
      .map((c) => Math.min(255, Math.max(0, Math.round(c * scale))).toString(16).padStart(2, '0'))
      .join('')
  );
}

export const POINTER_INK_PRESETS = [
  null,
  '#D63C32',
  '#E2711D',
  '#B98200',
  '#2E9150',
  '#1C7FC4',
  '#7650C9',
  '#D94A8C',
] as const;

let driedFishPath: Path2D | null = null;
let driedFishStripes: Path2D | null = null;

function ensureFishPaths(): { fish: Path2D; stripes: Path2D } {
  if (!driedFishPath) {
    driedFishPath = new Path2D(
      'M-19 4C-19-21 22-35 55-4Q64-15 79-17Q86-17 82-10L75 4L82 18Q85 25 79 25Q65 23 55 12C21 43-19 28-19 4Z'
    );
    driedFishStripes = new Path2D('M20-10Q26-3 20 5M34-6Q38-2 34 4');
  }
  return { fish: driedFishPath, stripes: driedFishStripes! };
}

/**
 * Draws a cute dried-fish pointer with the fish eye centered directly on the click hotspot `(x, y)`.
 */
export function drawDriedFishPointer(
  ctx: CanvasRenderingContext2D,
  opts: { x: number; y: number; size: number; press?: number; color: string }
): void {
  if (typeof Path2D === 'undefined') return;
  const { fish, stripes } = ensureFishPaths();
  const { x, y, size, press = 0, color } = opts;
  const rgb = parseHex(color);
  const contrast = luma(rgb) > 0.58 ? PAW_DARK : PAW_LIGHT;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.rotate(0.55);
  ctx.scale(1 + 0.06 * press, 1 - 0.18 * press);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = contrast;
  ctx.lineWidth = Math.max(9, 200 / size);
  ctx.stroke(fish);
  ctx.fillStyle = color;
  ctx.fill(fish);
  ctx.fillStyle = contrast;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(6, 115 / size), 0, Math.PI * 2);
  ctx.fill();
  if (size >= 16) {
    ctx.lineWidth = 5;
    ctx.stroke(stripes);
  }
  ctx.restore();
}

/**
 * Draws a species-specific vector paw-print / spider-print / crab-print pointer mark.
 */
export function drawPawPrintPointer(
  ctx: CanvasRenderingContext2D,
  opts: { x: number; y: number; size: number; press?: number; animal: string; coatKey: string; color?: string | null }
): void {
  if (typeof Path2D === 'undefined') return;
  const { x, y, size, press = 0, animal, coatKey, color } = opts;
  const { path, tall } = getCompiledPaw(animal);
  const strokeW = Math.max(1.4, size * 0.05);
  const sc = (size - 2 * strokeW) / tall;
  const fillCol = color || matchCoatPointerInk(coatKey);
  const contrast = luma(parseHex(fillCol)) > 0.58 ? PAW_DARK : PAW_LIGHT;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sc * (1 + 0.08 * press), sc * (1 - 0.16 * press));
  ctx.lineJoin = 'round';
  ctx.lineWidth = (2 * strokeW) / sc;
  ctx.strokeStyle = contrast;
  ctx.stroke(path);
  ctx.fillStyle = fillCol;
  ctx.fill(path);
  ctx.restore();

  // Crisp center hotspot bead
  ctx.save();
  ctx.fillStyle = contrast;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1.5, size * 0.065), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function isRichMarkStyle(style: PointerStyle): style is 'paw' | 'fish' {
  return style === 'paw' || style === 'fish';
}

export function drawRichPointerMark(
  ctx: CanvasRenderingContext2D,
  style: 'paw' | 'fish',
  opts: {
    x: number;
    y: number;
    size: number;
    press?: number;
    animal: string;
    coatKey: string;
    color?: string | null;
  }
): void {
  if (style === 'fish') {
    drawDriedFishPointer(ctx, {
      x: opts.x,
      y: opts.y,
      size: opts.size,
      press: opts.press,
      color: opts.color || matchCoatPointerInk(opts.coatKey),
    });
  } else {
    drawPawPrintPointer(ctx, opts);
  }
}

// ==================== Localized Chinese Onomatopoeia Speech Bubbles (`CatDrawCall`) ====================

const ZH_CALL_MAP: Record<string, string> = {
  MEOW: '喵',
  MRROW: '喵呜',
  WOOF: '汪',
  ARF: '汪',
  AWOO: '嗷呜',
  SQUEAK: '吱吱',
  EEK: '吱',
  TAP: '哒',
  THUMP: '咚',
  YIP: '嗷',
  HUFF: '呼',
  SNAP: '咔嚓',
};

export function installLocalizedDrawCall(getLocale: () => string): void {
  const g = globalThis as unknown as {
    CatDrawCall?: (
      ctx: CanvasRenderingContext2D,
      word: string,
      x: number,
      y: number,
      scale: number,
      width: number
    ) => boolean;
  };
  g.CatDrawCall = (ctx, word, x, y, scale, width) => {
    const loc = getLocale();
    if (loc !== 'zh' && loc !== 'zh-CN') return false;
    const bare = word.replace(/!+$/, '').toUpperCase();
    const zh = ZH_CALL_MAP[bare];
    if (!zh) return false;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ctx.strokeStyle || '#1a1a1a';
    ctx.font = 'bold 16px "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(zh + (word.endsWith('!') ? '!' : '～'), 0, 0, Math.max(24, width * 1.4));
    ctx.restore();
    return true;
  };
}
