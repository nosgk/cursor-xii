import type {
  CatClipName,
  CatDrawOptions,
  CatPoseData,
  CatSkeleton,
} from './catcursor/catcursor.d.ts';
import type { AnimalSpriteViewSpec, DirectionKey } from './animalPack';
import type { LoadedAnimalPack, LoadedSpriteAsset } from './animalStore';

const TAU = Math.PI * 2;
const PI = Math.PI;
const ELEVATION = (22 * PI) / 180;
const SE = Math.sin(ELEVATION);
const CE = Math.cos(ELEVATION);

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number, a: number, b: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrapAngle = (a: number) => {
  let r = (a + PI) % TAU;
  if (r < 0) r += TAU;
  return r - PI;
};

const DIR_YAW: Record<DirectionKey, number> = {
  front: 0,
  frontRight: PI * 0.25,
  right: PI * 0.5,
  backRight: PI * 0.75,
  back: PI,
  backLeft: -PI * 0.75,
  left: -PI * 0.5,
  frontLeft: -PI * 0.25,
};

const MIRROR_DIR: Record<DirectionKey, DirectionKey> = {
  front: 'front',
  back: 'back',
  left: 'right',
  right: 'left',
  frontLeft: 'frontRight',
  frontRight: 'frontLeft',
  backLeft: 'backRight',
  backRight: 'backLeft',
};

export interface SpriteDrawOptions extends CatDrawOptions {
  clip?: CatClipName | string;
  phase?: number;
}

/**
 * Infers the semantic animation clip from a live CatPoseData frame when the caller
 * did not pass an explicit clip name (e.g. during blended CatController states).
 */
export function inferClipFromPose(pose: CatPoseData, explicitClip?: string): CatClipName {
  if (explicitClip) {
    const valid: CatClipName[] = [
      'idle',
      'walk',
      'run',
      'sit',
      'loading',
      'lieDown',
      'sleep',
      'wake',
      'pawLeft',
      'pawRight',
      'pawBoth',
      'spinFall',
      'purr360',
      'stretch',
      'meow',
      'roll',
    ];
    if (valid.includes(explicitClip as CatClipName)) {
      return explicitClip as CatClipName;
    }
  }

  const fx = pose.fx;
  if ((fx.stars || 0) > 0.08 || (pose.eyes.dizzy || 0) > 0.35) return 'spinFall';
  if ((fx.zzz || 0) > 0.08) return 'sleep';
  if ((fx.hearts || 0) > 0.08 || (fx.purr || 0) > 0.08) return 'purr360';
  if ((pose.spinner.alpha || 0) > 0.12) return 'loading';
  if ((fx.impactL || 0) > 0.04 && (fx.impactR || 0) > 0.04) return 'pawBoth';
  if ((fx.impactL || 0) > 0.04) return 'pawLeft';
  if ((fx.impactR || 0) > 0.04) return 'pawRight';
  if ((fx.meow || 0) > 0.08 || (pose.mouth.open || 0) > 0.3) return 'meow';
  if (Math.abs(pose.root.pitch || 0) > 0.55) return 'roll';

  const flY = pose.legFL.y || 0;
  const frY = pose.legFR.y || 0;
  if (flY > 11 && frY > 11 && pose.chest.y > 32) return 'pawBoth';
  if (flY > 12 && frY < 5) return 'pawLeft';
  if (frY > 12 && flY < 5) return 'pawRight';
  if (pose.chest.z > 19 && pose.pelvis.z < -19) return 'stretch';

  if (pose.pelvis.y < 18) {
    if (pose.chest.y < 22 && pose.head.y < 32) return 'sleep';
    return 'sit';
  }

  const strideSpread =
    Math.abs((pose.legFL.z || 0) - (pose.legFR.z || 0)) +
    Math.abs((pose.legBL.z || 0) - (pose.legBR.z || 0));
  const pawLift = flY + frY + (pose.legBL.y || 0) + (pose.legBR.y || 0);
  if (strideSpread > 42 || (pose.root.y || 0) > 3.5 || (pose.pelvis.y > 30 && pawLift > 14)) {
    return 'run';
  }
  if (strideSpread > 6 || pawLift > 3.2) {
    return 'walk';
  }
  return 'idle';
}

interface ResolvedView {
  spec: AnimalSpriteViewSpec;
  dir: DirectionKey;
  flipX: boolean;
}

function getCandidateViews(
  loaded: LoadedAnimalPack,
  clip: CatClipName
): Partial<Record<DirectionKey, AnimalSpriteViewSpec>> {
  const manifest = loaded.pack.manifest;
  const clipEntry = manifest.clips?.[clip];
  if (clipEntry && Object.keys(clipEntry.views).length > 0) {
    return clipEntry.views;
  }

  // Smart fallback chain when a custom pack only provides a subset of clips
  const fallbacks: Partial<Record<CatClipName, CatClipName[]>> = {
    run: ['walk', 'idle'],
    walk: ['run', 'idle'],
    loading: ['sit', 'idle'],
    lieDown: ['sleep', 'sit', 'idle'],
    sleep: ['lieDown', 'sit', 'idle'],
    wake: ['sit', 'idle'],
    pawLeft: ['pawBoth', 'idle'],
    pawRight: ['pawLeft', 'idle'],
    pawBoth: ['pawLeft', 'idle'],
    stretch: ['walk', 'idle'],
    roll: ['sleep', 'idle'],
    meow: ['sit', 'idle'],
    purr360: ['idle', 'sit'],
    spinFall: ['sit', 'sleep', 'idle'],
    sit: ['idle'],
  };

  for (const fb of fallbacks[clip] ?? []) {
    const fbEntry = manifest.clips?.[fb];
    if (fbEntry && Object.keys(fbEntry.views).length > 0) {
      return fbEntry.views;
    }
  }

  if (manifest.views && Object.keys(manifest.views).length > 0) {
    return manifest.views;
  }

  // Ultimate fallback: first clip with any views
  if (manifest.clips) {
    for (const c of Object.values(manifest.clips)) {
      if (c && Object.keys(c.views).length > 0) return c.views;
    }
  }
  return {};
}

export function selectDirectionalView(
  loaded: LoadedAnimalPack,
  clip: CatClipName,
  yaw: number
): ResolvedView | null {
  const views = getCandidateViews(loaded, clip);
  const entries = Object.entries(views) as [DirectionKey, AnimalSpriteViewSpec][];
  if (entries.length === 0) return null;

  const targetYaw = wrapAngle(yaw);
  const defaultFacing = loaded.pack.manifest.defaultFacing ?? 'left';

  let best: ResolvedView | null = null;
  let bestScore = Infinity;

  for (const [dir, spec] of entries) {
    const nativeYaw = DIR_YAW[dir];
    const scoreDirect = Math.abs(wrapAngle(targetYaw - nativeYaw));
    if (scoreDirect < bestScore) {
      bestScore = scoreDirect;
      best = { spec, dir, flipX: false };
    }

    const mirrorDir = MIRROR_DIR[dir];
    if (mirrorDir !== dir) {
      const mirrorYaw = DIR_YAW[mirrorDir];
      const scoreMirror = Math.abs(wrapAngle(targetYaw - mirrorYaw)) + 0.015;
      if (scoreMirror < bestScore) {
        bestScore = scoreMirror;
        best = { spec, dir: mirrorDir, flipX: true };
      }
    } else if (entries.length === 1) {
      // Single front/back sprite: mirror naturally based on horizontal heading
      const facing = spec.facing ?? defaultFacing;
      const sinY = Math.sin(targetYaw);
      const wantFlip = facing === 'left' ? sinY > 0.12 : sinY < -0.12;
      best = { spec, dir, flipX: wantFlip };
    }
  }

  return best;
}

function drawCustomBubble(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  facingSign: number,
  text: string,
  intensity: number,
  loud: number,
  boil: number,
  viewBox: [number, number, number, number] | undefined,
  accentStroke: string
): void {
  const e = clamp(intensity, 0, 1);
  if (e <= 0.02) return;
  const s = mix(0.76, 1.0, loud) * mix(0.4, 1.0, e);

  ctx.save();
  ctx.font = `700 ${Math.round(13.5 * s)}px 'Figtree', 'Segoe UI', system-ui, sans-serif`;
  const metrics = ctx.measureText(text);
  const textW = Math.max(36 * s, metrics.width);
  const w = textW * 0.5 + 14 * s;
  const h = 15.5 * s;

  let x = headX + facingSign * 26;
  let y = headY - 42 - 4 * loud;
  if (viewBox) {
    x = clamp(x, viewBox[0] + w + 5, viewBox[2] - w - 5);
    y = clamp(y, viewBox[1] + h + 5, viewBox[3] - h - 5);
  }

  const k = (boil || 0) * 19;
  const drawWobblyOval = (cx: number, cy: number, rx: number, ry: number, wob: number, lineW: number) => {
    const n = 48;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const r = 1 + wob * (Math.sin(2 * a + k) * 0.5 + Math.sin(3 * a + k * 1.4) * 0.35);
      const px = cx + Math.cos(a) * rx * r;
      const py = cy + Math.sin(a) * ry * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = accentStroke;
    ctx.lineWidth = lineW;
    ctx.stroke();
  };

  ctx.globalAlpha *= smooth(e, 0.05, 0.35);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Two trailing comic thought dots
  const bx = x + clamp((headX - x) * 0.45, -w * 0.55, w * 0.55);
  drawWobblyOval(bx + (headX - bx) * 0.3, y + h + 5.5 * s, 4.1 * s, 3.1 * s, 0.08, 1.8 * s);
  drawWobblyOval(bx + (headX - bx) * 0.72, y + h + 12.0 * s, 2.5 * s, 2.0 * s, 0.08, 1.5 * s);
  drawWobblyOval(x, y, w, h, 0.04, 2.7 * s);

  ctx.fillStyle = accentStroke;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5 * s);
  ctx.restore();
}

function drawDestinedDeathImpact(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facingSign: number,
  strength: number,
  both: boolean,
  primary: string,
  secondary: string
): void {
  const s = clamp(strength, 0, 1);
  if (s <= 0.02) return;
  ctx.save();
  ctx.globalAlpha *= clamp(s * 1.6, 0, 1);
  ctx.lineCap = 'round';

  const r = (both ? 30 : 21) + (1 - s) * 14;
  // Ground crimson-black isometric shockwave ellipse
  ctx.beginPath();
  ctx.ellipse(x + facingSign * 14, y - 4, r, r * SE * 1.15, 0, 0, TAU);
  ctx.strokeStyle = primary;
  ctx.lineWidth = 4.2 * s + 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(x + facingSign * 14, y - 4, r * 0.78, r * 0.78 * SE * 1.15, 0, 0, TAU);
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2.0 * s + 0.6;
  ctx.stroke();

  // Radiating crimson-black sparks
  const rays = both ? 7 : 5;
  for (let i = 0; i < rays; i++) {
    const ang = -PI * 0.8 + (i / (rays - 1)) * PI * 1.6 + (facingSign > 0 ? 0 : PI);
    const r0 = r * 0.75;
    const r1 = r + 7 + 8 * s;
    const x0 = x + facingSign * 14 + Math.cos(ang) * r0;
    const y0 = y - 4 + Math.sin(ang) * r0 * SE * 1.2;
    const x1 = x + facingSign * 14 + Math.cos(ang) * r1;
    const y1 = y - 4 + Math.sin(ang) * r1 * SE * 1.2;

    ctx.strokeStyle = primary;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawDestinedDeathRunEmbers(
  ctx: CanvasRenderingContext2D,
  facingSign: number,
  phase: number,
  primary: string,
  secondary: string
): void {
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const t = ((phase * 2.2 + i * 0.25) % 1 + 1) % 1;
    const alpha = Math.sin(t * PI) * 0.85;
    if (alpha < 0.04) continue;
    const ex = -facingSign * (24 + t * 34) + Math.sin(t * 9 + i) * 3;
    const ey = -18 - i * 9 - t * 14;
    const rad = mix(4.2, 1.4, t);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.arc(ex, ey, rad + 1.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.arc(ex, ey, rad * 0.55, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawLoadingRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  alpha: number,
  phase: number,
  isDestinedDeath: boolean,
  primary: string,
  accent: string
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha, 0, 1);

  // Clean subtle backing pill halo so spinner pops on any sprite
  ctx.fillStyle = isDestinedDeath ? 'rgba(20, 14, 18, 0.72)' : 'rgba(246, 246, 243, 0.88)';
  ctx.beginPath();
  ctx.arc(cx, cy, 13.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = isDestinedDeath ? accent : '#050505';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const lead = ((phase % 1) + 1) % 1;
  const r = 7.6;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU - PI * 0.5;
    const age = (((lead - k / 8) % 1) + 1) % 1;
    const fade = 1 - smooth(age, 0.1, 0.96);
    const sx = cx + Math.cos(a) * r;
    const sy = cy + Math.sin(a) * r;
    ctx.fillStyle = isDestinedDeath
      ? age < 0.35
        ? accent
        : primary
      : `rgba(25, 25, 25, ${0.22 + 0.78 * fade})`;
    ctx.globalAlpha = clamp(alpha, 0, 1) * (0.25 + 0.75 * fade);
    ctx.beginPath();
    ctx.arc(sx, sy, isDestinedDeath ? 2.2 : 2.0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawOverlayFx(
  ctx: CanvasRenderingContext2D,
  loaded: LoadedAnimalPack,
  pose: CatPoseData,
  clip: CatClipName,
  facingSign: number,
  headX: number,
  headY: number,
  viewBox: [number, number, number, number] | undefined
): void {
  const f = pose.fx || {};
  const ph = ((f.phase || 0) % 1 + 1) % 1;
  const theme = loaded.pack.manifest.fxTheme;
  const isDD = theme?.style === 'destined-death';
  const primary = theme?.primary || '#D92638';
  const secondary = theme?.secondary || '#1A1216';
  const accent = theme?.accent || '#E9B53A';
  const sticker = loaded.pack.manifest.outlineColor || '#F6F6F3';

  const drawStickerShape = (drawPath: () => void, fill: string | null, stroke: string | null, w: number) => {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = sticker;
    ctx.lineWidth = (stroke ? w : 0) + 3.2;
    drawPath();
    ctx.stroke();
    if (fill) {
      ctx.fillStyle = fill;
      drawPath();
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w;
      drawPath();
      ctx.stroke();
    }
  };

  // Orbiting dizzy golden stars
  if ((f.stars || 0) > 0.01) {
    const n = 5;
    const R = 28 * (0.7 + 0.3 * f.stars);
    for (let i = 0; i < n; i++) {
      const a = (i / n + ph) * TAU;
      const sx = headX + Math.cos(a) * R;
      const sy = headY - 12 + Math.sin(a) * R * SE * 1.15;
      const r = 4.6 * mix(0.45, 1, f.stars);
      ctx.save();
      ctx.globalAlpha *= clamp(f.stars * 1.5, 0, 1);
      drawStickerShape(
        () => {
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const ka = -PI / 2 + (k * PI) / 5;
            const m = k & 1 ? r * 0.5 : r;
            if (k === 0) ctx.moveTo(sx + Math.cos(ka) * m, sy + Math.sin(ka) * m);
            else ctx.lineTo(sx + Math.cos(ka) * m, sy + Math.sin(ka) * m);
          }
          ctx.closePath();
        },
        accent,
        null,
        0
      );
      ctx.restore();
    }
  }

  // Sleeping Zzz
  if ((f.zzz || 0) > 0.01) {
    for (let i = 0; i < 3; i++) {
      const t = (ph + i / 3) % 1;
      const a = smooth(t, 0, 0.18) * (1 - smooth(t, 0.72, 1)) * f.zzz;
      if (a < 0.02) continue;
      const s = mix(2.6, 5.8, t);
      const zx = headX + 18 + t * 18 + Math.sin(t * 7) * 2.2;
      const zy = headY - 8 - t * 32;
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.translate(zx, zy);
      ctx.rotate(-0.14 + 0.1 * Math.sin(t * 6));
      drawStickerShape(
        () => {
          ctx.beginPath();
          ctx.moveTo(-s * 0.8, -s);
          ctx.lineTo(s * 0.8, -s);
          ctx.lineTo(-s * 0.8, s);
          ctx.lineTo(s * 0.8, s);
        },
        null,
        '#3a3a3a',
        mix(1.6, 2.4, t)
      );
      ctx.restore();
    }
  }

  // Happy hearts
  if ((f.hearts || 0) > 0.01) {
    for (let i = 0; i < 3; i++) {
      const t = (ph + i / 3) % 1;
      const a = smooth(t, 0, 0.15) * (1 - smooth(t, 0.7, 1)) * f.hearts;
      if (a < 0.02) continue;
      const sd = i === 1 ? -1 : 1;
      const s = mix(2.8, 5.2, smooth(t, 0, 0.5));
      const hx = headX + sd * (26 + 9 * t + 2.5 * Math.sin(t * 9 + i));
      const hy = headY - 6 - t * 34;
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.translate(hx, hy);
      ctx.rotate(0.16 * Math.sin(t * 8 + i));
      ctx.scale(s, s);
      const hp = () => {
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.bezierCurveTo(-1.5, -0.05, -1.15, -1.15, -0.5, -1.05);
        ctx.bezierCurveTo(-0.2, -1, 0, -0.75, 0, -0.5);
        ctx.bezierCurveTo(0, -0.75, 0.2, -1, 0.5, -1.05);
        ctx.bezierCurveTo(1.15, -1.15, 1.5, -0.05, 0, 1);
        ctx.closePath();
      };
      ctx.lineJoin = 'round';
      ctx.strokeStyle = sticker;
      ctx.lineWidth = 2.6 / s;
      hp();
      ctx.stroke();
      ctx.fillStyle = isDD ? primary : accent;
      ctx.fill();
      ctx.restore();
    }
  }

  // Purr vibration arcs
  if ((f.purr || 0) > 0.01) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const sd of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const t = (ph * 2 + i / 3) % 1;
        const r = 34 + t * 12;
        const a = smooth(t, 0, 0.25) * (1 - smooth(t, 0.55, 1)) * f.purr;
        if (a < 0.02) continue;
        ctx.globalAlpha = a;
        ctx.strokeStyle = isDD ? accent : '#8d8d8d';
        ctx.lineWidth = 1.8;
        const w = 0.28;
        ctx.beginPath();
        ctx.arc(sd * 14, headY + 24, r, sd > 0 ? -w : PI - w, sd > 0 ? w : PI + w);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Forehead / floating loading spinner
  if ((pose.spinner.alpha || 0) > 0.01) {
    drawLoadingRing(
      ctx,
      headX,
      headY + 4,
      pose.spinner.alpha,
      pose.spinner.phase || 0,
      isDD,
      primary,
      accent
    );
  }

  // Paw impact bursts
  const il = f.impactL || 0;
  const ir = f.impactR || 0;
  if (il > 0.01 || ir > 0.01) {
    const both = il > 0.01 && ir > 0.01;
    drawDestinedDeathImpact(
      ctx,
      0,
      0,
      facingSign,
      Math.max(il, ir),
      both,
      isDD ? primary : '#2b2b2b',
      isDD ? secondary : sticker
    );
  }

  // Speech bubble (custom loud/soft text, e.g. AWOO! / WOOF for Maliketh)
  if ((f.meow || 0) > 0.01) {
    const loud = f.loud == null ? 1 : clamp(f.loud, 0, 1);
    const speech = loaded.pack.manifest.speech ?? { loud: 'MEOW!', soft: 'MEOW' };
    const text = loud > 0.5 ? speech.loud : speech.soft;
    drawCustomBubble(
      ctx,
      headX,
      headY,
      facingSign,
      text,
      f.meow,
      loud,
      f.boil || 0,
      viewBox,
      isDD ? secondary : '#050505'
    );
  }

  // Destined Death ember trail while running
  if (isDD && clip === 'run') {
    const runPh = ((pose.tail.phase || 0) / TAU + (pose.fx.phase || 0)) % 1;
    drawDestinedDeathRunEmbers(ctx, facingSign, runPh, primary, secondary);
  }
}

function resolveFrameRect(
  view: AnimalSpriteViewSpec,
  asset: LoadedSpriteAsset,
  phase: number,
  useOutlined: boolean
): {
  source: HTMLImageElement | HTMLCanvasElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  drawW: number;
  drawH: number;
} {
  if (view.sheet && view.sheet.cols * view.sheet.rows > 1) {
    const cols = Math.max(1, view.sheet.cols);
    const rows = Math.max(1, view.sheet.rows);
    const total = Math.max(1, Math.min(cols * rows, view.sheet.count ?? cols * rows));
    const idx = Math.floor((((phase % 1) + 1) % 1) * total) % total;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const fw = asset.width / cols;
    const fh = asset.height / rows;
    return {
      source: asset.image,
      sx: col * fw,
      sy: row * fh,
      sw: fw,
      sh: fh,
      drawW: fw,
      drawH: fh,
    };
  }

  const src = useOutlined && asset.outlined ? asset.outlined : asset.image;
  const sw = src instanceof HTMLCanvasElement ? src.width : asset.width;
  const sh = src instanceof HTMLCanvasElement ? src.height : asset.height;
  return {
    source: src,
    sx: 0,
    sy: 0,
    sw,
    sh,
    drawW: asset.width,
    drawH: asset.height,
  };
}

/**
 * Renders any sprite-based custom animal pack onto Canvas2D driven seamlessly by
 * the live 3D CatPoseData skeleton, directional heading, secondary motion, and custom VFX.
 */
export function drawSpriteAnimal(
  ctx: CanvasRenderingContext2D,
  loaded: LoadedAnimalPack,
  pose: CatPoseData,
  opts: SpriteDrawOptions = {},
  solveFallback?: (pose: CatPoseData) => CatSkeleton
): CatSkeleton | null {
  const scale = opts.scale || 1;
  const ox = opts.x || 0;
  const oy = opts.y || 0;
  const clip = inferClipFromPose(pose, opts.clip);
  const resolved = selectDirectionalView(loaded, clip, pose.root.yaw);
  const sk = solveFallback ? solveFallback(pose) : null;

  if (!resolved) return sk;

  const { spec, flipX } = resolved;
  const totalFrames = spec.sheet
    ? Math.max(1, spec.sheet.count ?? spec.sheet.cols * spec.sheet.rows)
    : Math.max(1, spec.frames.length);

  let phase: number;
  if (typeof opts.phase === 'number' && Number.isFinite(opts.phase)) {
    phase = opts.phase;
  } else if (clip === 'walk' || clip === 'run') {
    // Lock multi-frame walk/run stride directly to the 3D controller's front leg cycle!
    const dz = (pose.legFL.z || 0) - (pose.legFR.z || 0);
    const dy = (pose.legFL.y || 0) - (pose.legFR.y || 0);
    if (Math.hypot(dz, dy) > 0.5) {
      phase = ((Math.atan2(dy, dz) / TAU) % 1 + 1) % 1;
    } else {
      const nowSec = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
      phase = ((nowSec * (spec.fps ?? (clip === 'run' ? 8 : 5))) / totalFrames) % 1;
    }
  } else if ((pose.fx.phase || 0) > 0) {
    phase = pose.fx.phase;
  } else {
    const nowSec = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
    phase = ((nowSec * (spec.fps ?? 4)) / totalFrames) % 1;
  }

  const frameIdx =
    spec.frames.length > 1
      ? Math.floor((((phase % 1) + 1) % 1) * spec.frames.length) % spec.frames.length
      : 0;
  const framePath = spec.frames[frameIdx] ?? spec.frames[0];
  const asset = loaded.sprites.get(framePath) ?? loaded.sprites.values().next().value;
  if (!asset) return sk;

  const manifest = loaded.pack.manifest;
  const baseScale = manifest.scale ?? 1.08;
  const anchor = spec.anchor ?? manifest.anchor ?? [0.5, 0.9];
  const useOutline = opts.outline !== false && manifest.stickerOutline !== false;

  const rect = resolveFrameRect(spec, asset, phase, useOutline);
  const diag = Math.hypot(rect.drawW, rect.drawH) * 0.72 || 1;
  const targetUnits = 104 * baseScale;
  const unitFactor = targetUnits / diag;

  // Include outline padding seamlessly so visual size stays identical with or without sticker halo
  const padScaleX = rect.sw / Math.max(1, rect.drawW);
  const padScaleY = rect.sh / Math.max(1, rect.drawH);
  const w = rect.drawW * unitFactor * padScaleX;
  const h = rect.drawH * unitFactor * padScaleY;

  // Compute lively pose-driven secondary motion (squash/stretch, bounce, lean, spin, jump!)
  const rootYaw = wrapAngle(pose.root.yaw);
  const facingSign = Math.sin(rootYaw) >= 0 ? 1 : -1;
  const jumpLift = Math.max(0, (pose.root.y || 0) * CE);
  const rootOffX = pose.root.x || 0;
  const rootOffY = (pose.root.z || 0) * SE - jumpLift;

  let sx = 1;
  let sy = 1;
  let rot = 0;
  let dx = 0;
  let dy = 0;

  const baseSquash = clamp(pose.root.squash == null ? 1 : pose.root.squash, 0.7, 1.35);
  sy *= mix(1, baseSquash, 0.55);
  sx /= Math.sqrt(mix(1, baseSquash, 0.55));

  if (clip === 'idle') {
    const breath = clamp((pose.chest.y - 29.5) * 0.025, -0.04, 0.05);
    sy *= 1 + breath;
    sx *= 1 - breath * 0.5;
    rot += (pose.head.roll || 0) * 0.35;
  } else if (clip === 'walk') {
    const bob = clamp((pose.chest.y - 29) * 1.15, -3.5, 4.5);
    dy -= Math.max(0, bob) * 0.9;
    rot += (pose.chest.roll || 0) * 0.55;
    sx *= 1 + Math.abs(bob) * 0.008;
    sy *= 1 - Math.abs(bob) * 0.006;
  } else if (clip === 'run') {
    const air = clamp((pose.pelvis.y - 26) * 0.9, 0, 12);
    dy -= air * 1.15;
    rot += facingSign * (-0.07 - air * 0.008);
    sx *= 1.06 + air * 0.005;
    sy *= 0.95 - air * 0.003;
  } else if (clip === 'sit' || clip === 'loading') {
    const breath = clamp((pose.chest.y - 33) * 0.025, -0.04, 0.05);
    sy *= 1 + breath;
    sx *= 1 - breath * 0.4;
    rot += (pose.head.roll || 0) * 0.55;
  } else if (clip === 'sleep' || clip === 'lieDown') {
    const breath = clamp((pose.chest.y - 12) * 0.032, -0.03, 0.06);
    sy *= 1 + breath;
    sx *= 1 + breath * 0.35;
  } else if (clip === 'pawLeft' || clip === 'pawRight') {
    const imp = Math.max(pose.fx.impactL || 0, pose.fx.impactR || 0);
    const lift = Math.max(pose.legFL.y || 0, pose.legFR.y || 0);
    const lunge = clamp(imp * 14 + lift * 0.35, 0, 16);
    dx += facingSign * lunge;
    dy -= clamp(lift * 0.28, 0, 8);
    rot += facingSign * (imp > 0.05 ? 0.14 * imp : -0.08 * clamp(lift / 16, 0, 1));
    sx *= 1 + imp * 0.09;
    sy *= 1 - imp * 0.06;
  } else if (clip === 'pawBoth') {
    const imp = Math.max(pose.fx.impactL || 0, pose.fx.impactR || 0);
    const lift = Math.max(pose.legFL.y || 0, pose.legFR.y || 0);
    dy -= clamp(lift * 0.85, 0, 20);
    dx += facingSign * imp * 12;
    rot += facingSign * (imp > 0.05 ? 0.18 * imp : -0.1 * clamp(lift / 20, 0, 1));
    sx *= 1 + imp * 0.12;
    sy *= 1 - imp * 0.08;
  } else if (clip === 'stretch') {
    sx *= 1.11;
    sy *= 0.92;
    dx += facingSign * 8;
    rot += facingSign * 0.06;
  } else if (clip === 'roll') {
    // Smooth 360-degree somersault spin driven by pose.root.pitch!
    rot = facingSign * (pose.root.pitch || phase * TAU);
    dy -= 28 + Math.abs(Math.sin(rot * 2)) * 5;
  } else if (clip === 'meow') {
    const mo = clamp(pose.mouth.open || pose.fx.meow || 0, 0, 1.1);
    sy *= 1 + mo * 0.09;
    sx *= 1 - mo * 0.04;
    rot += -facingSign * mo * 0.11;
    dy -= mo * 4;
  } else if (clip === 'purr360') {
    const ph2 = (pose.fx.phase || phase) * TAU;
    dy -= Math.abs(Math.sin(ph2 * 2)) * 9;
    rot += Math.sin(ph2 * 2) * 0.14;
    sy *= 1 + Math.sin(ph2 * 4) * 0.04;
  } else if (clip === 'spinFall') {
    const rollRad = clamp(pose.root.roll || 0, -1.35, 1.35);
    rot += rollRad * 0.45 + Math.sin((pose.fx.phase || phase) * TAU * 2) * 0.12;
    dy -= Math.max(0, (pose.root.y || 0) * 0.6);
  }

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  // 1. Soft isometric floor shadow (scales down smoothly when leaping)
  if (opts.shadow !== false) {
    const shAlpha = clamp(pose.shadow.alpha ?? 1, 0, 1) * 0.17;
    const shScale = (pose.shadow.scale ?? 1) * clamp(1 - jumpLift * 0.008, 0.55, 1.15);
    if (shAlpha > 0.005) {
      const shRx = Math.max(24, w * 0.34) * shScale;
      const shRy = shRx * SE * 1.05;
      const grad = ctx.createRadialGradient(
        rootOffX + dx * 0.45,
        (pose.root.z || 0) * SE + 2,
        shRx * 0.15,
        rootOffX + dx * 0.45,
        (pose.root.z || 0) * SE + 2,
        shRx
      );
      grad.addColorStop(0, `rgba(0,0,0,${shAlpha.toFixed(4)})`);
      grad.addColorStop(0.7, `rgba(0,0,0,${(shAlpha * 0.55).toFixed(4)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(rootOffX + dx * 0.45, (pose.root.z || 0) * SE + 2, shRx, shRy, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  // 2. Comical dropped Black Blade prop beside Maliketh during dizzy spinFall!
  if (clip === 'spinFall' && loaded.weapon) {
    const wp = loaded.weapon;
    const wpSrc = useOutline && wp.outlined ? wp.outlined : wp.image;
    const wpH = 44 * baseScale;
    const wpW = wpH * (wp.width / Math.max(1, wp.height));
    ctx.save();
    ctx.translate(rootOffX - facingSign * 44, (pose.root.z || 0) * SE - 4);
    ctx.rotate(facingSign * 1.18 + Math.sin((pose.fx.phase || phase) * TAU) * 0.06);
    ctx.drawImage(wpSrc, -wpW * 0.5, -wpH * 0.5, wpW, wpH);
    ctx.restore();
  }

  // 3. Draw main sprite with anchor-locked transform
  ctx.save();
  ctx.translate(rootOffX + dx, rootOffY + dy);
  ctx.rotate(rot);
  ctx.scale((flipX ? -1 : 1) * sx, sy);
  ctx.drawImage(
    rect.source,
    rect.sx,
    rect.sy,
    rect.sw,
    rect.sh,
    -w * anchor[0],
    -h * anchor[1],
    w,
    h
  );
  ctx.restore();

  // 4. Overlay FX (stars, Zzz, hearts, purr, Destined Death impact/embers, loading spinner, speech bubble)
  if (opts.fx !== false) {
    const headX = rootOffX + dx;
    const headY = rootOffY + dy - h * anchor[1] + 10;
    const viewLocal: [number, number, number, number] | undefined = opts.view
      ? [
          (opts.view[0] - ox) / scale,
          (opts.view[1] - oy) / scale,
          (opts.view[2] - ox) / scale,
          (opts.view[3] - oy) / scale,
        ]
      : undefined;
    drawOverlayFx(ctx, loaded, pose, clip, facingSign, headX, headY, viewLocal);
  }

  // 5. Optional 3D debug bones overlay for #sheet "Show bones" mode
  if (opts.debug && sk) {
    const proj = (p: { x: number; y: number; z: number }) => ({
      x: p.x,
      y: p.z * SE - p.y * CE,
    });
    const px = 1 / scale;
    const drawBoneChain = (list: { x: number; y: number; z: number }[], col: string) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.2, 1.5 * px);
      ctx.beginPath();
      list.forEach((p, i) => {
        const q = proj(p);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.stroke();
      ctx.fillStyle = '#fff';
      list.forEach((p) => {
        const q = proj(p);
        ctx.beginPath();
        ctx.arc(q.x, q.y, Math.max(1.3, 1.6 * px), 0, TAU);
        ctx.fill();
        ctx.lineWidth = Math.max(0.6, 0.8 * px);
        ctx.stroke();
      });
    };
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawBoneChain([sk.chest, sk.legFL.hip, sk.legFL.knee, sk.legFL.paw, sk.legFL.toe], '#33b5e5');
    drawBoneChain([sk.pelvis, sk.legBL.hip, sk.legBL.knee, sk.legBL.paw, sk.legBL.toe], '#33b5e5');
    drawBoneChain([sk.chest, sk.legFR.hip, sk.legFR.knee, sk.legFR.paw, sk.legFR.toe], '#ff5d73');
    drawBoneChain([sk.pelvis, sk.legBR.hip, sk.legBR.knee, sk.legBR.paw, sk.legBR.toe], '#ff5d73');
    drawBoneChain([sk.pelvis, ...sk.tail], '#b07cff');
    drawBoneChain([sk.head, sk.earL.base, sk.earL.tip], '#5fd38d');
    drawBoneChain([sk.head, sk.earR.base, sk.earR.tip], '#5fd38d');
    drawBoneChain([sk.pelvis, sk.spine, sk.chest, sk.neck, sk.head], '#EAB73C');
    ctx.restore();
  }

  ctx.restore();
  return sk;
}

/**
 * Renders a crisp circular avatar portrait for a sprite-based custom animal pack.
 */
export function renderSpriteAvatar(
  ctx: CanvasRenderingContext2D,
  size: number,
  loaded: LoadedAnimalPack
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.48, 0, TAU);
  ctx.clip();

  const theme = loaded.pack.manifest.fxTheme;
  if (theme?.style === 'destined-death') {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.46,
      size * 0.08,
      size * 0.5,
      size * 0.5,
      size * 0.52
    );
    grad.addColorStop(0, '#3a2228');
    grad.addColorStop(1, '#191418');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.fillStyle = '#eeeeea';
    ctx.fillRect(0, 0, size, size);
  }

  const asset = loaded.avatar ?? loaded.sprites.values().next().value;
  if (asset) {
    const pad = size * 0.04;
    const avail = size - pad * 2;
    const ratio = Math.min(avail / Math.max(1, asset.width), avail / Math.max(1, asset.height));
    const dw = asset.width * ratio;
    const dh = asset.height * ratio;
    ctx.drawImage(asset.image, (size - dw) * 0.5, (size - dh) * 0.5 + size * 0.03, dw, dh);
  }
  ctx.restore();
}
