import './catcursor/pose.js';
import './catcursor/rig.js';
import './catcursor/clips.js';
import './catcursor/controller.js';
import type {
  CatClipName,
  CatClipsApi,
  CatCoatSpec,
  CatControllerApi,
  CatDrawOptions,
  CatPoseApi,
  CatPoseData,
  CatRigApi,
  CatSkeleton,
} from './catcursor/catcursor.d.ts';
import type { ActionId, BuiltInSpeciesId, CustomColors, PetConfig, SpeciesId } from './types';
import { animalRegistry, type AnimalRegistrySummary, type LoadedAnimalPack } from './animalStore';
import { drawRig3DAnimal, renderRig3DAvatar, type Rig3DDrawOptions } from './rig3dRenderer';
import { MALIKETH_3D_MODEL } from './maliketh3dModel';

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
  kind: 'builtin-coat' | 'rig3d' | 'coat';
  source: 'builtin' | 'bundled' | 'imported';
  description?: string;
  author?: string;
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

// Wire custom coat-based ZIP packs straight into CatRig.COATS
animalRegistry.setCoatRegistrar((id, spec) => {
  CatRig.COATS[id] = spec;
});

export const MALIKETH_SPECIES_ID = 'maliketh-black-blade' as const;

export const COAT_ORDER: BuiltInSpeciesId[] = [
  'black-cat',
  'orange-cat',
  'silver-cat',
  'blue-cat',
  'cream-cat',
  'mocha-cat',
  'ivory-cat',
];

/** All 8 built-in 3D pets (7 classic 3D procedural cats + 3D Maliketh the Black Blade). */
export const BUILTIN_PET_ORDER: SpeciesId[] = [...COAT_ORDER, MALIKETH_SPECIES_ID];

const MALIKETH_META: CoatMeta = {
  id: MALIKETH_SPECIES_ID,
  coatKey: MALIKETH_SPECIES_ID,
  label: '玛利喀斯 · 黑剑大狗狗 (Maliketh)',
  shortName: '玛利喀斯',
  voicePitch: 0.74,
  kind: 'rig3d',
  source: 'bundled',
  author: 'Cursor XII 3D Rig',
  description:
    '艾尔登法环玛利喀斯 — 真 3D 骨骼建模大狗狗，哥特黑金面甲与贴肤甲冑纹理、蓬松白鬃、可爱白肚皮与金环白尾，自然流畅无穿模。',
  spec: CatRig.COATS.black,
};

const COAT_META_MAP: Record<BuiltInSpeciesId, CoatMeta> = {
  'black-cat': {
    id: 'black-cat',
    coatKey: 'black',
    label: '黑猫 · Black cat',
    shortName: '黑猫',
    voicePitch: 1.0,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.black,
  },
  'orange-cat': {
    id: 'orange-cat',
    coatKey: 'orange',
    label: '橘猫 · Orange striped cat',
    shortName: '橘猫',
    voicePitch: 1.12,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.orange,
  },
  'silver-cat': {
    id: 'silver-cat',
    coatKey: 'silver',
    label: '银渐层 · Silver tabby',
    shortName: '银渐层',
    voicePitch: 1.06,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.silver,
  },
  'blue-cat': {
    id: 'blue-cat',
    coatKey: 'blue',
    label: '俄蓝猫 · Russian blue',
    shortName: '俄蓝猫',
    voicePitch: 0.94,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.blue,
  },
  'cream-cat': {
    id: 'cream-cat',
    coatKey: 'cream',
    label: '奶油猫 · Cream tabby',
    shortName: '奶油猫',
    voicePitch: 1.18,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.cream,
  },
  'mocha-cat': {
    id: 'mocha-cat',
    coatKey: 'mocha',
    label: '摩卡猫 · Mocha tabby',
    shortName: '摩卡猫',
    voicePitch: 0.92,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.mocha,
  },
  'ivory-cat': {
    id: 'ivory-cat',
    coatKey: 'ivory',
    label: '雪猫 · Snow cat',
    shortName: '雪猫',
    voicePitch: 1.24,
    kind: 'builtin-coat',
    source: 'builtin',
    spec: CatRig.COATS.ivory,
  },
};

const LEGACY_SPECIES_ALIAS: Record<string, BuiltInSpeciesId> = {
  black: 'black-cat',
  orange: 'orange-cat',
  'brown-dog': 'mocha-cat',
  pug: 'cream-cat',
  dachshund: 'silver-cat',
  hamster: 'blue-cat',
  rabbit: 'ivory-cat',
};

export function isBuiltInSpecies(id: string | undefined): boolean {
  return Boolean(id && (id in COAT_META_MAP || id === MALIKETH_SPECIES_ID));
}

/**
 * Returns all selectable species IDs in display order:
 * all 8 built-in 3D pets (7 procedural cats + 3D Maliketh the Black Blade) followed by user-imported `.zip` 3D pets.
 */
export function getAllSpeciesOrder(): SpeciesId[] {
  const customIds = animalRegistry
    .listIds()
    .filter((id) => !(id in COAT_META_MAP) && id !== MALIKETH_SPECIES_ID);
  return [...BUILTIN_PET_ORDER, ...customIds];
}

export function listAllAnimalSummaries(): AnimalRegistrySummary[] {
  const builtins: AnimalRegistrySummary[] = COAT_ORDER.map((id) => {
    const m = COAT_META_MAP[id];
    return {
      id: m.id,
      name: m.label,
      shortName: m.shortName,
      kind: 'builtin-coat',
      source: 'builtin',
    };
  });

  const malikethLoaded = animalRegistry.get(MALIKETH_SPECIES_ID);
  const malikethSummary: AnimalRegistrySummary = malikethLoaded
    ? {
        id: malikethLoaded.pack.id,
        name: malikethLoaded.pack.manifest.name,
        shortName: malikethLoaded.pack.manifest.shortName,
        author: malikethLoaded.pack.manifest.author,
        description: malikethLoaded.pack.manifest.description,
        kind: malikethLoaded.pack.manifest.kind,
        source: 'bundled',
        report: malikethLoaded.pack.report,
        filename: malikethLoaded.pack.filename,
      }
    : {
        id: MALIKETH_SPECIES_ID,
        name: MALIKETH_META.label,
        shortName: MALIKETH_META.shortName,
        author: MALIKETH_META.author,
        description: MALIKETH_META.description,
        kind: 'rig3d',
        source: 'bundled',
        filename: 'maliketh-black-blade.zip',
      };

  const imported: AnimalRegistrySummary[] = animalRegistry
    .listLoaded()
    .filter((l) => l.pack.id !== MALIKETH_SPECIES_ID)
    .map((loaded) => ({
      id: loaded.pack.id,
      name: loaded.pack.manifest.name,
      shortName: loaded.pack.manifest.shortName,
      author: loaded.pack.manifest.author,
      description: loaded.pack.manifest.description,
      kind: loaded.pack.manifest.kind,
      source: loaded.pack.source,
      report: loaded.pack.report,
      filename: loaded.pack.filename,
    }));

  return [...builtins, malikethSummary, ...imported];
}

export function normalizeSpeciesId(id: string | undefined, preservePendingCustom = true): SpeciesId {
  if (!id || !id.trim()) return 'black-cat';
  const trimmed = id.trim();
  if (trimmed in COAT_META_MAP) return trimmed as BuiltInSpeciesId;
  if (trimmed === MALIKETH_SPECIES_ID) return MALIKETH_SPECIES_ID;
  if (trimmed in LEGACY_SPECIES_ALIAS) return LEGACY_SPECIES_ALIAS[trimmed];
  if (animalRegistry.has(trimmed)) return trimmed;
  if (preservePendingCustom && /^[a-z0-9\u4e00-\u9fff_-]{2,48}$/i.test(trimmed)) {
    return trimmed;
  }
  return 'black-cat';
}

export function getCustomAnimalPack(id: string | undefined): LoadedAnimalPack | undefined {
  if (!id) return undefined;
  return animalRegistry.get(id);
}

export function isRig3DAnimal(id: string | undefined): boolean {
  if (id === MALIKETH_SPECIES_ID) return true;
  const loaded = getCustomAnimalPack(id);
  return Boolean(loaded && loaded.pack.manifest.kind === 'rig3d');
}

export function getCoatMeta(id: string | undefined): CoatMeta {
  const norm = normalizeSpeciesId(id);
  if (norm in COAT_META_MAP) {
    return COAT_META_MAP[norm as BuiltInSpeciesId];
  }
  const custom = animalRegistry.get(norm);
  if (custom) {
    const m = custom.pack.manifest;
    return {
      id: custom.pack.id,
      coatKey: custom.pack.id,
      label: m.name,
      shortName: m.shortName,
      voicePitch: m.audio?.voicePitch ?? 1.0,
      kind: m.kind,
      source: custom.pack.source,
      description: m.description,
      author: m.author,
      spec: m.coat ?? CatRig.COATS.black,
    };
  }
  if (norm === MALIKETH_SPECIES_ID) {
    return MALIKETH_META;
  }
  return COAT_META_MAP['black-cat'];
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
  const loaded = getCustomAnimalPack(species);
  if (loaded) {
    if (loaded.pack.manifest.kind === 'rig3d') {
      return loaded.pack.id;
    }
    if (loaded.pack.manifest.coat && !custom?.enabled) {
      CatRig.COATS[loaded.pack.id] = loaded.pack.manifest.coat;
      return loaded.pack.id;
    }
  }

  const meta = getCoatMeta(species);
  if (meta.kind === 'rig3d' || !custom || !custom.enabled) return meta.coatKey;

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

export interface PetDrawOptions extends Rig3DDrawOptions {
  species?: SpeciesId;
  customColors?: CustomColors;
  coat?: string;
}

/**
 * Unified 3D pet renderer:
 * - For `rig3d` 3D skeletal models (Maliketh the Black Blade + user/AI imported 3D `.zip` / `.obj` / `.glb` pets):
 *   renders via the true 3D cel-shaded skeletal renderer (`drawRig3DAnimal`).
 * - For built-in 3D cats and custom coat packs: renders via `CatRig.draw`.
 */
export function drawPet(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseData,
  opts: PetDrawOptions = {}
): CatSkeleton {
  const speciesId = opts.species ?? opts.coat;
  const customPack = getCustomAnimalPack(speciesId);
  if (customPack && customPack.pack.manifest.kind === 'rig3d' && customPack.pack.manifest.rig3d) {
    return drawRig3DAnimal(
      ctx,
      customPack.pack.manifest.rig3d,
      customPack.meshes,
      pose,
      opts,
      (p) => CatRig.solve(p),
      (c, p, o, sk) => CatRig.drawFx(c, p, o, sk)
    );
  }

  if (speciesId === MALIKETH_SPECIES_ID) {
    return drawRig3DAnimal(
      ctx,
      MALIKETH_3D_MODEL,
      new Map(),
      pose,
      opts,
      (p) => CatRig.solve(p),
      (c, p, o, sk) => CatRig.drawFx(c, p, o, sk)
    );
  }

  const coatKey = opts.species
    ? resolveCoatKey(opts.species, opts.customColors)
    : opts.coat && CatRig.COATS[opts.coat]
      ? opts.coat
      : 'black';
  return CatRig.draw(ctx, pose, { ...(opts as CatDrawOptions), coat: coatKey });
}

/**
 * Renders a circular live-3D close-up portrait avatar of any built-in or imported 3D pet.
 */
export function renderCoatAvatar(
  ctx: CanvasRenderingContext2D,
  size: number,
  coatKey: string
): void {
  const rigPack = getCustomAnimalPack(coatKey);
  if (rigPack && rigPack.pack.manifest.kind === 'rig3d' && rigPack.pack.manifest.rig3d) {
    renderRig3DAvatar(
      ctx,
      size,
      rigPack.pack.manifest.rig3d,
      rigPack.meshes,
      CatClips.clips.sit.pose(0.08),
      (p) => CatRig.solve(p)
    );
    return;
  }

  if (coatKey === MALIKETH_SPECIES_ID) {
    renderRig3DAvatar(
      ctx,
      size,
      MALIKETH_3D_MODEL,
      new Map(),
      CatClips.clips.sit.pose(0.08),
      (p) => CatRig.solve(p)
    );
    return;
  }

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
    coat: CatRig.COATS[coatKey] ? coatKey : 'black',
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

export { animalRegistry };
export type {
  CatClipName,
  CatCoatSpec,
  CatPoseData,
  CatFrame,
  CatControllerInstance,
} from './catcursor/catcursor.d.ts';
