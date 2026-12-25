import './catcursor/pose.js';
import './catcursor/rig.js';
import './catcursor/clips.js';
import './catcursor/controller.js';
import type {
  CatClipName,
  CatClipsApi,
  CatCoatSpec,
  CatControllerApi,
  CatPoseApi,
  CatRigApi,
} from './catcursor/catcursor.d.ts';
import type { ActionId, CustomColors, PetConfig, SpeciesId } from './types';

const g = globalThis as unknown as {
  CatPose: CatPoseApi;
  CatRig: CatRigApi;
  CatClips: CatClipsApi;
  CatController: CatControllerApi;
};

export const CatPose: CatPoseApi = g.CatPose;
export const CatRig: CatRigApi = g.CatRig;
export const CatClips: CatClipsApi = g.CatClips;
export const CatController: CatControllerApi = g.CatController;

export interface CoatMeta {
  id: SpeciesId;
  coatKey: string;
  label: string;
  shortName: string;
  voicePitch: number;
  spec: CatCoatSpec;
}

// Register 5 additional authentic CatRig coats alongside the exact built-in 'black' and 'orange' coats
const EXTRA_COATS: Record<string, CatCoatSpec> = {
  silver: {
    label: 'Silver tabby',
    fur: '#AEB4BE',
    rim: '#636975',
    eye: '#FFFDF7',
    lid: '#2C323C',
    pupil: '#161A22',
    spin: [
      [255, 255, 255],
      [96, 102, 114],
    ],
    stripe: '#6E7582',
    mouth: '#882434',
  },
  blue: {
    label: 'Russian blue',
    fur: '#586678',
    rim: '#36404D',
    eye: '#B9EA6A',
    lid: '#B9EA6A',
    pupil: '#192218',
    spin: [
      [255, 255, 255],
      [62, 74, 90],
    ],
    stripe: null,
    mouth: '#8A2435',
  },
  cream: {
    label: 'Cream tabby',
    fur: '#ECD9B8',
    rim: '#AE8B57',
    eye: '#FFFDF8',
    lid: '#4B371C',
    pupil: '#22180E',
    spin: [
      [255, 255, 255],
      [170, 140, 96],
    ],
    stripe: '#C9A46E',
    mouth: '#A23442',
  },
  mocha: {
    label: 'Mocha tabby',
    fur: '#8D6448',
    rim: '#523522',
    eye: '#FFF3D6',
    lid: '#341F13',
    pupil: '#1A0E08',
    spin: [
      [255, 255, 255],
      [118, 80, 56],
    ],
    stripe: '#5C3B26',
    mouth: '#761B28',
  },
  ivory: {
    label: 'Snow cat',
    fur: '#DCDAD3',
    rim: '#9E998E',
    eye: '#64B4F6',
    lid: '#545B66',
    pupil: '#13263A',
    spin: [
      [255, 255, 255],
      [142, 148, 158],
    ],
    stripe: null,
    mouth: '#B03A4A',
  },
};

for (const [k, spec] of Object.entries(EXTRA_COATS)) {
  if (!CatRig.COATS[k]) {
    CatRig.COATS[k] = spec;
  }
}

export const COAT_ORDER: SpeciesId[] = [
  'black-cat',
  'orange-cat',
  'silver-cat',
  'blue-cat',
  'cream-cat',
  'mocha-cat',
  'ivory-cat',
];

const COAT_META_MAP: Record<SpeciesId, CoatMeta> = {
  'black-cat': {
    id: 'black-cat',
    coatKey: 'black',
    label: 'Black cat',
    shortName: 'Black cat',
    voicePitch: 1.0,
    spec: CatRig.COATS.black,
  },
  'orange-cat': {
    id: 'orange-cat',
    coatKey: 'orange',
    label: 'Orange striped cat',
    shortName: 'Orange cat',
    voicePitch: 1.12,
    spec: CatRig.COATS.orange,
  },
  'silver-cat': {
    id: 'silver-cat',
    coatKey: 'silver',
    label: 'Silver tabby',
    shortName: 'Silver tabby',
    voicePitch: 1.06,
    spec: CatRig.COATS.silver,
  },
  'blue-cat': {
    id: 'blue-cat',
    coatKey: 'blue',
    label: 'Russian blue',
    shortName: 'Russian blue',
    voicePitch: 0.94,
    spec: CatRig.COATS.blue,
  },
  'cream-cat': {
    id: 'cream-cat',
    coatKey: 'cream',
    label: 'Cream tabby',
    shortName: 'Cream cat',
    voicePitch: 1.18,
    spec: CatRig.COATS.cream,
  },
  'mocha-cat': {
    id: 'mocha-cat',
    coatKey: 'mocha',
    label: 'Mocha tabby',
    shortName: 'Mocha cat',
    voicePitch: 0.92,
    spec: CatRig.COATS.mocha,
  },
  'ivory-cat': {
    id: 'ivory-cat',
    coatKey: 'ivory',
    label: 'Snow cat',
    shortName: 'Snow cat',
    voicePitch: 1.24,
    spec: CatRig.COATS.ivory,
  },
};

const LEGACY_SPECIES_ALIAS: Record<string, SpeciesId> = {
  black: 'black-cat',
  orange: 'orange-cat',
  'brown-dog': 'mocha-cat',
  pug: 'cream-cat',
  dachshund: 'silver-cat',
  hamster: 'blue-cat',
  rabbit: 'ivory-cat',
};

export function normalizeSpeciesId(id: string | undefined): SpeciesId {
  if (!id) return 'black-cat';
  if (id in COAT_META_MAP) return id as SpeciesId;
  if (id in LEGACY_SPECIES_ALIAS) return LEGACY_SPECIES_ALIAS[id];
  return 'black-cat';
}

export function getCoatMeta(id: string | undefined): CoatMeta {
  return COAT_META_MAP[normalizeSpeciesId(id)];
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [90, 90, 90];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function darkenHex(hex: string, factor: number): string {
  const [r, g2, b] = hexToRgb(hex);
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((1 << 24) | (clampByte(r * factor) << 16) | (clampByte(g2 * factor) << 8) | clampByte(b * factor))
    .toString(16)
    .slice(1)}`;
}

function luminance(hex: string): number {
  const [r, g2, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g2 + 0.114 * b) / 255;
}

export function resolveCoatKey(species: string | undefined, custom?: CustomColors): string {
  const meta = getCoatMeta(species);
  if (!custom || !custom.enabled) return meta.coatKey;

  const isDark = luminance(custom.primary) < 0.25;
  const hasStripe = custom.secondary.toLowerCase() !== custom.primary.toLowerCase();
  const [sr, sg, sb] = hexToRgb(darkenHex(custom.primary, 0.72));

  CatRig.COATS.custom = {
    label: 'Custom coat',
    fur: custom.primary,
    rim: isDark ? '#444444' : darkenHex(custom.primary, 0.65),
    eye: isDark ? custom.eye : '#FFFDF6',
    lid: isDark ? custom.eye : darkenHex(custom.primary, 0.35),
    pupil: isDark ? null : custom.eye,
    spin: [
      [255, 255, 255],
      [sr, sg, sb],
    ],
    stripe: hasStripe ? custom.secondary : null,
    mouth: custom.accent || '#A32A38',
  };
  return 'custom';
}

export function getActiveCoatKey(cfg: Pick<PetConfig, 'species' | 'customColors'>): string {
  return resolveCoatKey(cfg.species, cfg.customColors);
}

/**
 * Renders a circular close-up avatar of any CatRig coat matching the header badges
 * on cat-cursor-xi.vercel.app.
 */
export function renderCoatAvatar(
  ctx: CanvasRenderingContext2D,
  size: number,
  coatKey: string
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.48, 0, Math.PI * 2);
  ctx.clip();

  const pose = CatClips.clips.sit.pose(0.08);
  pose.root.yaw = -0.34;
  pose.head.yaw = 0.12;
  pose.head.pitch = -0.04;

  CatRig.draw(ctx, pose, {
    x: size * 0.49,
    y: size * 1.46,
    scale: size * 0.0148,
    coat: coatKey,
    shadow: false,
    fx: false,
    outline: true,
    rim: true,
  });

  ctx.restore();
}

export interface SheetClipInfo {
  name: CatClipName;
  label: string;
  duration: number;
  frames: number;
  stripFrames: number;
  loop: boolean;
}

export const SHEET_CLIPS: SheetClipInfo[] = CatClips.names.map((name) => {
  const def = CatClips.clips[name];
  return {
    name,
    label: def.label,
    duration: def.duration,
    frames: def.frames,
    stripFrames: Math.min(16, def.frames),
    loop: def.loop,
  };
});

export const SHEET_CLIP_MAP: Record<CatClipName, SheetClipInfo> = Object.fromEntries(
  SHEET_CLIPS.map((c) => [c.name, c])
) as Record<CatClipName, SheetClipInfo>;

/**
 * Maps CatController.state values to the corresponding Play dock action button.
 */
export function controllerStateToAction(
  state: string,
  options: { dragLocked?: boolean; volumeOpen?: boolean } = {}
): ActionId {
  if (options.dragLocked) return 'drag';
  switch (state) {
    case 'walk':
    case 'run':
      return 'move';
    case 'pawLeft':
      return 'left';
    case 'pawRight':
      return 'right';
    case 'pawBoth':
      return 'both';
    case 'stretch':
      return 'drag';
    case 'loading':
      return 'load';
    case 'roll':
      return 'scroll';
    case 'meow':
      return 'volume';
    case 'purr360':
      return 'gentle';
    case 'spinFall':
      return 'hard';
    case 'sit':
    case 'lieDown':
    case 'sleep':
    case 'wake':
      return 'rest';
    default:
      return options.volumeOpen ? 'volume' : 'move';
  }
}

export type { CatClipName, CatCoatSpec, CatPoseData, CatFrame, CatControllerInstance } from './catcursor/catcursor.d.ts';
