import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { CatCoatSpec } from './catcursor/catcursor.d.ts';
import type { SoundClipName } from './audio';
import type {
  Rig3DBoneName,
  Rig3DMaterialSpec,
  Rig3DModelSpec,
  Rig3DPrimitive,
} from './rig3dSchema';
import {
  normalizeExternalMeshes,
  parseGlbMesh,
  parseMtlLibrary,
  parseObjMesh,
  type CompiledMesh3D,
} from './meshLoaders';
import { MALIKETH_3D_MODEL } from './maliketh3dModel';
import {
  AI_PET_CREATOR_PROMPT,
  AI_PET_CREATOR_PROMPT_BLENDER_ZH,
  AI_PET_CREATOR_PROMPT_COAT_ZH,
  BLENDER_EXPORT_HELPER_PY,
} from './aiPetPrompt';
import { RIG3D_BONE_NAMES } from './rig3dSchema';

export type AnimalPackKind = 'rig3d' | 'coat';
export type AnimalToyBallVariant = 'yarn' | 'deathroot';
export type AnimalAudioPreset =
  | 'cat'
  | 'dog'
  | 'pug'
  | 'dachshund'
  | 'golden'
  | 'hamster'
  | 'rabbit'
  | 'fox'
  | 'redpanda'
  | 'crab'
  | 'wolf'
  | 'dragon';

export interface AnimalPackAudioSpec {
  preset?: AnimalAudioPreset;
  voicePitch?: number;
  clips?: Partial<Record<SoundClipName, string>>;
}

export interface AnimalPackManifest {
  format: 'cursor-xii-animal';
  version: 1 | 2;
  id: string;
  name: string;
  shortName: string;
  author?: string;
  packVersion?: string;
  license?: string;
  homepage?: string;
  tags?: string[];
  description?: string;
  /** Optional desktop/playground toy preference ('yarn' | 'deathroot'). */
  toyBall?: AnimalToyBallVariant;
  kind: AnimalPackKind;
  /** True 3D skeletal pet definition (for `kind: "rig3d"`). */
  rig3d?: Rig3DModelSpec;
  /** 3D SDF procedural cat coat palette (for `kind: "coat"`). */
  coat?: CatCoatSpec;
  /** Optional audio voice preset & custom audio clips inside the `.zip`. */
  audio?: AnimalPackAudioSpec;
}

export interface AnimalPackParseReport {
  mode: 'manifest' | 'auto-discovered';
  kind: AnimalPackKind;
  partCount: number;
  meshFileCount: number;
  triangleCount: number;
  soundCount: number;
  totalBytes: number;
  warnings: string[];
}

export interface ParsedAnimalPack {
  id: string;
  manifest: AnimalPackManifest;
  /** Normalized files map (stripped of redundant single root folder) */
  files: Record<string, Uint8Array>;
  /** Compiled external `.obj` / `.glb` 3D meshes indexed by normalized path */
  meshes: Map<string, CompiledMesh3D[]>;
  /** Raw `.zip` bytes for lossless persistence & export */
  rawZip: Uint8Array;
  source: 'bundled' | 'imported';
  filename?: string;
  report: AnimalPackParseReport;
}

export class AnimalPackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnimalPackError';
  }
}

const MAX_ZIP_BYTES = 40 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 80 * 1024 * 1024;
const MAX_FILES = 256;

const AUDIO_EXT_RE = /\.(wav|mp3|ogg|m4a|webm)$/i;
const MESH_EXT_RE = /\.(obj|glb)$/i;
const MTL_EXT_RE = /\.mtl$/i;

export const ANIMAL_PACK_SCHEMA_INFO = {
  specName: 'Cursor XII Open 3D Pet Spec v2.1',
  format: 'cursor-xii-animal',
  version: 2,
  supportedKinds: ['rig3d', 'coat'] as const,
  directImportExtensions: ['.zip', '.json', '.glb', '.obj', '.mtl'] as const,
  supportedFormats: [
    'manifest.json (kind: "rig3d" procedural 3D skeletal model JSON — paste raw AI output or drop .json/.zip)',
    'External 3D meshes (.glb binary glTF 2.0 / .obj + .mtl — drop directly or pack in .zip for auto-rigging)',
    'manifest.json (kind: "coat" 3D soft-lit breed & coat palette JSON)',
    'Optional sounds/*.wav|.mp3|.ogg|.m4a custom sound clips',
  ],
  bones: [
    'root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'earL', 'earR',
    'legFL_upper', 'legFL_lower', 'legFL_paw',
    'legFR_upper', 'legFR_lower', 'legFR_paw',
    'legBL_upper', 'legBL_lower', 'legBL_paw',
    'legBR_upper', 'legBR_lower', 'legBR_paw',
    'tail', 'weapon',
  ] as const,
  baseAnimations: [
    'idle', 'walk', 'run', 'sit', 'lieDown', 'sleep', 'wake',
    'pawLeft', 'pawRight', 'pawBoth', 'stretch', 'loading', 'roll',
    'meow', 'purr360', 'spinFall',
  ] as const,
  extraBehaviors: {
    sleepVariants: ['curledBall', 'bellyUp', 'sprawlFlat', 'classicLoaf'] as const,
    deepSleepInteraction: {
      thresholdSec: 6.5,
      ignoreNormalMouseMove: true,
      wakeByClicksOnPet: 4,
      wakeByContinuousPetting: true,
      freeDragAnywhere: true,
    },
    pettingVariants: ['tongueWiggle', 'bellyRub', 'nuzzleKnead', 'classicSpin'] as const,
    naturalOpenMouthTongue: 'Two-stage jaw-first opening -> curved drooping tongue -> smooth retract before jaw closes',
    switchEntrance: 'Far-to-near Z-shaped sprint entrance with affectionate greeting on pet switch',
    idleSelfPlay: '3.5s stillness -> probabilistic toy-ball bat/hug-roll/tail-chase -> 2.5s calm rest -> mandatory sleep',
    agilePounce: 'Fast-mouse stalking crouch butt-wiggle -> 3-phase parabolic forward leap -> cushioned landing',
    idleGrooming: ['lickPaw', 'earScratch'] as const,
    speechlessReaction: 'Deadpan sitting ellipsis (...) when outrun by rapid cursor sweeps',
    livingMotionLayer: [
      'dynamicBreathing',
      'aperiodicBlinking',
      'earRadar',
      'curiousHeadTilt',
      'turnBankingAndBrakeSettle',
      'secondarySpringTail',
    ] as const,
  },
  faceFields: [
    'eyes', 'eyeColor', 'pupilColor', 'blushColor',
    'mouth', 'mouthColor', 'tongueColor', 'fangs',
    'spinnerColors', 'speech',
  ] as const,
  audioPresets: [
    'cat', 'dog', 'pug', 'dachshund', 'golden',
    'wolf', 'fox', 'redpanda', 'hamster', 'rabbit', 'crab', 'dragon',
  ] as const,
  toyBalls: ['yarn', 'deathroot'] as const,
  ecosystemFields: ['author', 'packVersion', 'license', 'homepage', 'tags', 'toyBall'] as const,
};

const VALID_BONE_SET: ReadonlySet<string> = new Set(RIG3D_BONE_NAMES);

const BONE_ALIASES: Record<string, Rig3DBoneName> = {
  body: 'chest',
  torso: 'chest',
  upperbody: 'chest',
  upper_body: 'chest',
  back: 'chest',
  hip: 'pelvis',
  hips: 'pelvis',
  waist: 'pelvis',
  rump: 'pelvis',
  mid: 'spine',
  skull: 'head',
  face: 'head',
  helm: 'head',
  helmet: 'head',
  hat: 'head',
  ear_l: 'earL',
  left_ear: 'earL',
  earleft: 'earL',
  ear_r: 'earR',
  right_ear: 'earR',
  earright: 'earR',
  legfl: 'legFL_upper',
  leg_fl: 'legFL_upper',
  front_left: 'legFL_upper',
  arm_l: 'legFL_upper',
  forearm_l: 'legFL_lower',
  paw_fl: 'legFL_paw',
  pawfl: 'legFL_paw',
  hand_l: 'legFL_paw',
  legfr: 'legFR_upper',
  leg_fr: 'legFR_upper',
  front_right: 'legFR_upper',
  arm_r: 'legFR_upper',
  forearm_r: 'legFR_lower',
  paw_fr: 'legFR_paw',
  pawfr: 'legFR_paw',
  hand_r: 'legFR_paw',
  legbl: 'legBL_upper',
  leg_bl: 'legBL_upper',
  back_left: 'legBL_upper',
  hind_left: 'legBL_upper',
  paw_bl: 'legBL_paw',
  pawbl: 'legBL_paw',
  legbr: 'legBR_upper',
  leg_br: 'legBR_upper',
  back_right: 'legBR_upper',
  hind_right: 'legBR_upper',
  paw_br: 'legBR_paw',
  pawbr: 'legBR_paw',
  plume: 'tail',
  sword: 'weapon',
  blade: 'weapon',
  staff: 'weapon',
  wand: 'weapon',
  prop: 'weapon',
};

/**
 * Normalizes official 3D bone names and tolerates common AI / Blender aliases so creator packs
 * import cleanly with helpful diagnostics instead of failing silently.
 */
export function normalizeBoneName(raw: unknown): { bone: Rig3DBoneName; remappedFrom?: string } {
  if (typeof raw !== 'string') return { bone: 'chest', remappedFrom: String(raw ?? '') };
  const trimmed = raw.trim();
  if (VALID_BONE_SET.has(trimmed)) {
    return { bone: trimmed as Rig3DBoneName };
  }
  const lowered = trimmed.toLowerCase().replace(/[\s-]+/g, '_');
  const exactCi = RIG3D_BONE_NAMES.find((b) => b.toLowerCase() === lowered.replace(/_/g, ''));
  if (exactCi) {
    return { bone: exactCi, remappedFrom: trimmed };
  }
  const aliased = BONE_ALIASES[lowered] ?? BONE_ALIASES[lowered.replace(/_/g, '')];
  if (aliased) {
    return { bone: aliased, remappedFrom: trimmed };
  }
  return { bone: 'chest', remappedFrom: trimmed };
}

/**
 * Extracts a clean JSON object string from raw pasted AI output (handles BOM, markdown ```json
 * code fences, and conversational prose before/after the JSON payload).
 */
export function extractManifestJsonText(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new AnimalPackError('粘贴内容为空，请粘贴完整的 manifest.json 或 AI 回复中的 JSON 代码块。');
  }
  const fenceMatch = /```(?:json|jsonc)?\s*([\s\S]*?)```/i.exec(cleaned);
  const candidate = (fenceMatch ? fenceMatch[1] : cleaned).trim();
  if (candidate.startsWith('{') && candidate.endsWith('}')) {
    return candidate;
  }
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

function sanitizeTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const t = item.trim().slice(0, 24);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 8) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim().slice(0, maxLen);
  return t || undefined;
}

function isZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
}

function sanitizeId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\.zip$/i, '')
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || `pet-${Date.now().toString(36)}`;
}

function normalizeZipPath(rawPath: string): string | null {
  const p = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p || p.endsWith('/')) return null;
  const parts = p.split('/');
  if (parts.some((seg) => seg === '..' || seg === '.')) {
    throw new AnimalPackError(`压缩包包含不安全路径：${rawPath}`);
  }
  if (parts[0] === '__MACOSX' || parts.some((seg) => seg.startsWith('._') || seg === '.DS_Store' || seg === 'Thumbs.db')) {
    return null;
  }
  return parts.join('/');
}

function stripCommonRootFolder(entries: Record<string, Uint8Array>): {
  files: Record<string, Uint8Array>;
  rootFolder: string | null;
} {
  const keys = Object.keys(entries);
  if (keys.length === 0) return { files: {}, rootFolder: null };
  const firstSegs = new Set(keys.map((k) => (k.includes('/') ? k.split('/')[0] : '')));
  if (firstSegs.size === 1) {
    const [only] = [...firstSegs];
    if (only && keys.every((k) => k.startsWith(`${only}/`))) {
      const stripped: Record<string, Uint8Array> = {};
      for (const [k, v] of Object.entries(entries)) {
        stripped[k.slice(only.length + 1)] = v;
      }
      return { files: stripped, rootFolder: only };
    }
  }
  return { files: entries, rootFolder: null };
}

function inferSoundSlot(path: string): SoundClipName | null {
  const base = path.split('/').pop()?.toLowerCase().replace(/\.[^.]+$/, '') ?? '';
  if (/^(meow|howl|bark|woof|roar|voice)[_-]?1?$/.test(base)) return 'meow1';
  if (/^(meow|howl|bark|woof|roar)[_-]?2$/.test(base)) return 'meow2';
  if (/^(meow|howl|bark|woof|roar)[_-]?3$/.test(base)) return 'meow3';
  if (/^(meow|howl|bark|woof|roar)[_-]?4$/.test(base)) return 'meow4';
  if (/^(mew|yip|soft)[_-]?1?$/.test(base)) return 'mew1';
  if (/^(mew|yip|soft)[_-]?2$/.test(base)) return 'mew2';
  if (/(pats|slam|both|double)/.test(base)) return 'pats';
  if (/(pat|paw|hit|slash|swipe|attack)/.test(base)) return 'pat';
  if (/(purr|happy)/.test(base)) return 'purr';
  if (/(sleep|snore|zzz)/.test(base)) return 'sleep';
  if (/(roll|spin)/.test(base)) return 'roll';
  if (/(fall|dizzy|bonk)/.test(base)) return 'fall';
  if (/(drop|land)/.test(base)) return 'drop';
  if (/(rub|stretch|drag)/.test(base)) return 'rub';
  return null;
}

function compileExternalMeshesFromFiles(
  files: Record<string, Uint8Array>,
  warnings: string[]
): Map<string, CompiledMesh3D[]> {
  // 1. Parse all .mtl libraries first so .obj files can resolve materials seamlessly
  const combinedMtl: Record<string, Rig3DMaterialSpec> = {};
  for (const [path, bytes] of Object.entries(files)) {
    if (MTL_EXT_RE.test(path)) {
      try {
        Object.assign(combinedMtl, parseMtlLibrary(strFromU8(bytes)));
      } catch {
        warnings.push(`未能解析材质文件 ${path}，已使用默认赛璐璐材质`);
      }
    }
  }

  // 2. Parse all .obj and .glb 3D mesh files
  const meshes = new Map<string, CompiledMesh3D[]>();
  for (const [path, bytes] of Object.entries(files)) {
    if (!MESH_EXT_RE.test(path)) continue;
    const baseName = path.split('/').pop()?.replace(/\.[^.]+$/, '') || 'mesh';
    try {
      const parsed = /\.glb$/i.test(path)
        ? parseGlbMesh(bytes, baseName)
        : parseObjMesh(strFromU8(bytes), combinedMtl, baseName);
      if (parsed.length > 0) {
        meshes.set(path, parsed);
      } else {
        warnings.push(`3D 网格文件 ${path} 不包含有效三角面`);
      }
    } catch (err) {
      warnings.push(
        `解析 3D 网格 ${path} 失败：${err instanceof Error ? err.message : '格式不支持'}`
      );
    }
  }
  return meshes;
}

function countTrianglesInModel(
  model: Rig3DModelSpec | undefined,
  meshes: Map<string, CompiledMesh3D[]>
): number {
  let count = 0;
  if (model) {
    const visit = (parts: Rig3DPrimitive[]) => {
      for (const p of parts) {
        if (p.type === 'mesh') {
          for (const f of p.faces) count += Math.max(0, f.length - 2);
        } else if (p.type === 'tuft') {
          count += 20;
        } else if (p.type === 'ribbon') {
          count += Math.max(0, (p.points.length - 1) * 2);
        } else if (p.type === 'band') {
          count += 28;
        }
      }
    };
    visit(model.parts);
    if (model.weapon) visit(model.weapon.parts);
  }
  for (const list of meshes.values()) {
    for (const cm of list) {
      count += Math.floor(cm.triangles.length / 3);
    }
  }
  return count;
}

/**
 * Automatically builds a `Rig3DModelSpec` from zero-config `.obj`/`.glb` files in a `.zip` archive.
 */
function autoDiscover3DPack(
  files: Record<string, Uint8Array>,
  meshes: Map<string, CompiledMesh3D[]>,
  fallbackName: string,
  warnings: string[]
): AnimalPackManifest {
  const allParts: CompiledMesh3D[] = [];
  for (const list of meshes.values()) allParts.push(...list);

  if (allParts.length === 0) {
    throw new AnimalPackError(
      '压缩包中未发现 manifest.json，也未找到任何 .obj / .glb 3D 模型文件。请放入 rig3d manifest.json 或 .obj / .glb 3D 网格文件。'
    );
  }

  // Normalize external mesh scale into Cursor XII's ~86-unit standing space
  normalizeExternalMeshes(allParts, 86);

  const uniqueBones = new Set<Rig3DBoneName>(allParts.map((m) => m.bone));
  const isAccessoryOnly =
    uniqueBones.size <= 2 &&
    [...uniqueBones].every((b) => b === 'weapon' || b === 'earL' || b === 'earR');

  const rigParts: Rig3DPrimitive[] = [];
  const weaponParts: Rig3DPrimitive[] = [];

  for (const [filePath, list] of meshes.entries()) {
    const primaryBone = list[0]?.bone ?? 'chest';
    const part: Rig3DPrimitive = {
      type: 'meshFile',
      bone: primaryBone,
      material: 'auto',
      file: filePath,
      scale: 1,
    };
    if (primaryBone === 'weapon') {
      weaponParts.push(part);
    } else {
      rigParts.push(part);
    }
  }

  // Auto-discover optional sounds
  const audioClips: Partial<Record<SoundClipName, string>> = {};
  for (const path of Object.keys(files)) {
    if (!AUDIO_EXT_RE.test(path)) continue;
    const slot = inferSoundSlot(path);
    if (slot && !audioClips[slot]) {
      audioClips[slot] = path;
    }
  }

  const id = sanitizeId(fallbackName);
  const displayName = fallbackName.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim() || id;

  if (!isAccessoryOnly && allParts.length === 1) {
    warnings.push('检测到单个整体 3D 网格，已自动绑定至躯干骨骼并启用 360° 缩放与倾斜动作');
  }

  const rig3d: Rig3DModelSpec = {
    skeleton: {
      scale: 1.0,
      hideDefaultBody: !isAccessoryOnly,
      outlineWidth: 2.2,
      outlineColor: '#242226',
      stickerColor: '#F6F6F3',
      stickerWidth: 3.0,
    },
    materials: {
      fur: { fill: '#F7F4F0', shade: '#DCD3CE', outline: '#242226' },
    },
    face: isAccessoryOnly
      ? { eyes: 'classic', mouth: true, speech: { loud: 'WOOF!', soft: 'WOOF' } }
      : { eyes: 'none', mouth: false, speech: { loud: 'RAWWR!', soft: 'ROAR' } },
    parts: rigParts,
    weapon:
      weaponParts.length > 0
        ? {
            defaultMount: 'back',
            drawOnAttack: true,
            dropOnStates: ['sleep', 'lieDown', 'spinFall'],
            hideOnRoll: true,
            parts: weaponParts,
          }
        : undefined,
  };

  return {
    format: 'cursor-xii-animal',
    version: 2,
    id,
    name: displayName,
    shortName: displayName.slice(0, 12),
    description: `自动解析 3D 网格宠物（${meshes.size} 个模型文件，共 ${allParts.length} 个骨骼部件）`,
    kind: 'rig3d',
    rig3d,
    audio: Object.keys(audioClips).length > 0 ? { preset: 'dog', clips: audioClips } : { preset: 'dog' },
  };
}

function validateRig3DManifest(
  manifest: AnimalPackManifest,
  files: Record<string, Uint8Array>,
  meshes: Map<string, CompiledMesh3D[]>,
  warnings: string[]
): void {
  if (!manifest.rig3d) {
    throw new AnimalPackError('manifest.json 的 kind 为 "rig3d"，但缺少 rig3d 3D 骨骼建模定义。');
  }
  if (!manifest.rig3d.skeleton) {
    manifest.rig3d.skeleton = {};
  }
  if (!manifest.rig3d.materials) {
    manifest.rig3d.materials = {
      fur: { fill: '#FCF9F7', shade: '#DFCDD1', outline: '#242226' },
    };
  }
  if (!Array.isArray(manifest.rig3d.parts)) {
    manifest.rig3d.parts = [];
  }
  const matKeys = Object.keys(manifest.rig3d.materials);
  const fallbackMat = matKeys.includes('fur') ? 'fur' : matKeys[0] || 'fur';
  if (matKeys.length === 0) {
    manifest.rig3d.materials.fur = { fill: '#FCF9F7', shade: '#DFCDD1', outline: '#1C1A20' };
  }

  // Normalize bone aliases, validate material references, and guard mesh indices & meshFile paths
  const checkParts = (parts: Rig3DPrimitive[], isWeapon = false) => {
    for (const p of parts) {
      if (!isWeapon) {
        const norm = normalizeBoneName(p.bone);
        if (norm.remappedFrom) {
          warnings.push(`已自动修正骨骼名称：${norm.remappedFrom} → ${norm.bone}`);
        }
        p.bone = norm.bone;
      } else {
        p.bone = 'weapon';
      }
      if (p.material !== 'auto' && !manifest.rig3d!.materials[p.material]) {
        warnings.push(`未定义材质 "${p.material}"，已自动回退为 "${fallbackMat}"`);
        p.material = fallbackMat;
      }
      if (p.trim && !manifest.rig3d!.materials[p.trim]) {
        p.trim = undefined;
      }
      if (p.type === 'mesh') {
        const vLen = Array.isArray(p.vertices) ? p.vertices.length : 0;
        if (Array.isArray(p.faces)) {
          const before = p.faces.length;
          p.faces = p.faces.filter(
            (face) =>
              Array.isArray(face) &&
              face.length >= 3 &&
              face.every((idx) => Number.isInteger(idx) && idx >= 0 && idx < vLen)
          );
          if (p.faces.length < before) {
            warnings.push(`部件 "${p.id || p.bone}" 包含 ${before - p.faces.length} 个越界多边形面，已自动跳过`);
          }
        }
      }
      if (p.type === 'meshFile') {
        const clean = p.file.replace(/^\.\//, '');
        p.file = clean;
        if (!meshes.has(clean)) {
          warnings.push(`未找到引用的 3D 网格文件：${clean}`);
        }
      }
    }
  };
  checkParts(manifest.rig3d.parts, false);
  if (manifest.rig3d.weapon?.parts) {
    checkParts(manifest.rig3d.weapon.parts, true);
  }

  // Validate audio clips if declared
  if (manifest.audio?.clips) {
    for (const [slot, path] of Object.entries(manifest.audio.clips)) {
      if (path && !files[path]) {
        warnings.push(`音频文件缺失：${slot} -> ${path}`);
      }
    }
  }
}

/**
 * Parse and validate a custom 3D animal `.zip` archive (either manifest `rig3d` / `coat`
 * or zero-config `.obj`/`.glb` 3D meshes).
 */
export function parseAnimalZip(
  input: ArrayBuffer | Uint8Array,
  options: { filename?: string; source?: 'bundled' | 'imported' } = {}
): ParsedAnimalPack {
  const rawZip = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (rawZip.byteLength === 0) {
    throw new AnimalPackError('压缩包为空。');
  }
  if (rawZip.byteLength > MAX_ZIP_BYTES) {
    throw new AnimalPackError(`压缩包体积超过限制（最大 ${Math.round(MAX_ZIP_BYTES / 1024 / 1024)} MB）。`);
  }
  if (!isZipSignature(rawZip)) {
    throw new AnimalPackError('文件不是有效的 .zip 压缩包格式。');
  }

  let rawEntries: Record<string, Uint8Array>;
  try {
    rawEntries = unzipSync(rawZip);
  } catch (err) {
    throw new AnimalPackError(`无法解压 .zip 文件：${err instanceof Error ? err.message : '压缩包已损坏'}`);
  }

  const sanitized: Record<string, Uint8Array> = {};
  let totalUnpacked = 0;
  let fileCount = 0;

  for (const [k, v] of Object.entries(rawEntries)) {
    const clean = normalizeZipPath(k);
    if (!clean) continue;
    fileCount++;
    if (fileCount > MAX_FILES) {
      throw new AnimalPackError(`压缩包内文件过多（最多支持 ${MAX_FILES} 个文件）。`);
    }
    totalUnpacked += v.byteLength;
    if (totalUnpacked > MAX_UNPACKED_BYTES) {
      throw new AnimalPackError(`解压后总大小超过限制（最大 ${Math.round(MAX_UNPACKED_BYTES / 1024 / 1024)} MB）。`);
    }
    sanitized[clean] = v;
  }

  if (fileCount === 0) {
    throw new AnimalPackError('压缩包内未包含任何有效文件。');
  }

  const { files, rootFolder } = stripCommonRootFolder(sanitized);
  const warnings: string[] = [];
  const meshes = compileExternalMeshesFromFiles(files, warnings);

  const manifestPath =
    files['manifest.json']
      ? 'manifest.json'
      : files['animal3d.json']
        ? 'animal3d.json'
        : files['animal.json']
          ? 'animal.json'
          : null;

  let manifest: AnimalPackManifest;
  let mode: 'manifest' | 'auto-discovered' = 'auto-discovered';

  if (manifestPath) {
    mode = 'manifest';
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(strFromU8(files[manifestPath]));
    } catch {
      throw new AnimalPackError(`${manifestPath} JSON 格式错误，请检查引号与逗号。`);
    }
    if (!rawJson || typeof rawJson !== 'object') {
      throw new AnimalPackError(`${manifestPath} 顶层必须为 JSON 对象。`);
    }

    const obj = rawJson as Omit<Partial<AnimalPackManifest>, 'kind'> & { kind?: unknown };
    if (obj.kind === 'sprite') {
      throw new AnimalPackError(
        'Cursor XII 已升级为纯 3D 骨骼建模宠物格式，不再使用 2D 贴图精灵包。请使用 kind: "rig3d" 3D 模型 JSON 或 .obj / .glb 3D 网格文件。'
      );
    }

    const kind: AnimalPackKind = obj.kind === 'coat' ? 'coat' : 'rig3d';
    const fallbackName = rootFolder || options.filename || 'custom-3d-pet';
    const id = sanitizeId(obj.id || obj.name || fallbackName);
    const name = (obj.name || fallbackName.replace(/\.(zip|json)$/i, '')).trim();
    const shortName = (obj.shortName || name).trim().slice(0, 16);
    const toyBall = obj.toyBall === 'deathroot' || obj.toyBall === 'yarn' ? obj.toyBall : undefined;

    manifest = {
      format: 'cursor-xii-animal',
      version: Number(obj.version) === 1 ? 1 : 2,
      id,
      name,
      shortName,
      author: sanitizeOptionalText(obj.author, 48),
      packVersion: sanitizeOptionalText(obj.packVersion, 24),
      license: sanitizeOptionalText(obj.license, 32),
      homepage: sanitizeOptionalText(obj.homepage, 200),
      tags: sanitizeTags(obj.tags),
      description: sanitizeOptionalText(obj.description, 240),
      toyBall,
      kind,
      rig3d: obj.rig3d,
      coat: obj.coat,
      audio: obj.audio,
    };

    if (kind === 'rig3d') {
      validateRig3DManifest(manifest, files, meshes, warnings);
    } else if (kind === 'coat' && !manifest.coat) {
      throw new AnimalPackError('manifest.json 的 kind 为 "coat"，但缺少 coat 毛色配置。');
    }
  } else {
    const fallbackName = rootFolder || options.filename || 'custom-3d-pet';
    manifest = autoDiscover3DPack(files, meshes, fallbackName, warnings);
  }

  const audioClipCount = Object.keys(manifest.audio?.clips ?? {}).filter((k) => {
    const p = manifest.audio?.clips?.[k as SoundClipName];
    return Boolean(p && files[p]);
  }).length;

  const partCount =
    manifest.kind === 'rig3d'
      ? (manifest.rig3d?.parts.length ?? 0) + (manifest.rig3d?.weapon?.parts.length ?? 0)
      : 1;

  return {
    id: manifest.id,
    manifest,
    files,
    meshes,
    rawZip,
    source: options.source ?? 'imported',
    filename: options.filename ?? `${manifest.id}.zip`,
    report: {
      mode,
      kind: manifest.kind,
      partCount,
      meshFileCount: meshes.size,
      triangleCount: countTrianglesInModel(manifest.rig3d, meshes),
      soundCount: audioClipCount,
      totalBytes: rawZip.byteLength,
      warnings,
    },
  };
}

/**
 * Package a `AnimalPackManifest` and optional extra files (`.obj`, `.mtl`, `.glb`, audio, docs)
 * into a standard `.zip` archive ready for import or sharing.
 */
export function buildAnimalZip(
  manifest: AnimalPackManifest,
  extraFiles: Record<string, Uint8Array | string> = {}
): Uint8Array {
  const archive: Record<string, Uint8Array> = {
    'manifest.json': strToU8(`${JSON.stringify(manifest, null, 2)}\n`),
  };
  for (const [k, v] of Object.entries(extraFiles)) {
    archive[k] = typeof v === 'string' ? strToU8(v) : v;
  }
  return zipSync(archive, { level: 6 });
}

/**
 * Parse raw AI-generated JSON text (including markdown ```json code blocks) or a plain JS
 * manifest object, auto-wrap it as a canonical `.zip` archive, and return a validated `ParsedAnimalPack`.
 */
export function parseAnimalJson(
  input: string | Record<string, unknown>,
  options: { filename?: string; source?: 'bundled' | 'imported' } = {}
): ParsedAnimalPack {
  let obj: Record<string, unknown>;
  if (typeof input === 'string') {
    const jsonText = extractManifestJsonText(input);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      throw new AnimalPackError(
        `JSON 解析失败（请检查括号、引号或去掉多余注释）：${err instanceof Error ? err.message : '语法错误'}`
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AnimalPackError('顶层必须是 JSON 对象（{ ... }）。');
    }
    obj = parsed as Record<string, unknown>;
  } else {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AnimalPackError('manifest 必须是有效 JSON 对象。');
    }
    obj = input;
  }

  const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id : typeof obj.name === 'string' ? obj.name : options.filename || 'ai-custom-pet';
  const safeId = sanitizeId(rawId);
  const zipBytes = zipSync(
    { 'manifest.json': strToU8(`${JSON.stringify(obj, null, 2)}\n`) },
    { level: 6 }
  );
  return parseAnimalZip(zipBytes, {
    filename: options.filename?.replace(/\.json$/i, '.zip') || `${safeId}.zip`,
    source: options.source ?? 'imported',
  });
}

/**
 * Package one or more directly dropped/selected files (`.zip`, `.json`, `.glb`, `.obj`, `.mtl`,
 * and optional audio files) into a canonical Cursor XII `.zip` archive so creators don't have
 * to manually zip files before testing!
 */
export function packageLooseFilesAsAnimalZip(
  items: Array<{ name: string; bytes: Uint8Array }>,
  fallbackName?: string
): { zipBytes: Uint8Array; filename: string } {
  if (!items || items.length === 0) {
    throw new AnimalPackError('未选择任何可导入文件。');
  }

  // Single .zip file passes straight through untouched
  if (items.length === 1 && (/\.zip$/i.test(items[0].name) || isZipSignature(items[0].bytes))) {
    return { zipBytes: items[0].bytes, filename: items[0].name || 'custom-3d-pet.zip' };
  }

  // Single .json file -> tolerate AI markdown code fences cleanly
  if (items.length === 1 && /\.json$/i.test(items[0].name)) {
    const parsed = parseAnimalJson(strFromU8(items[0].bytes), { filename: items[0].name });
    return { zipBytes: parsed.rawZip, filename: parsed.filename || `${parsed.id}.zip` };
  }

  const archive: Record<string, Uint8Array> = {};
  let primaryBase = fallbackName || '';

  for (const item of items) {
    const baseName = item.name.replace(/\\/g, '/').split('/').pop()?.trim() || '';
    if (!baseName) continue;
    if (/\.json$/i.test(baseName)) {
      const jsonText = extractManifestJsonText(strFromU8(item.bytes));
      archive['manifest.json'] = strToU8(jsonText);
      if (!primaryBase) primaryBase = baseName.replace(/\.json$/i, '');
    } else if (MESH_EXT_RE.test(baseName) || MTL_EXT_RE.test(baseName)) {
      archive[baseName] = item.bytes;
      if (!primaryBase && MESH_EXT_RE.test(baseName)) {
        primaryBase = baseName.replace(MESH_EXT_RE, '');
      }
    } else if (AUDIO_EXT_RE.test(baseName)) {
      archive[`sounds/${baseName}`] = item.bytes;
    }
  }

  if (Object.keys(archive).length === 0) {
    throw new AnimalPackError(
      '不支持的文件格式。支持直接拖入 .zip 宠物包、manifest.json、.glb 或 .obj（可附带 .mtl 与音效文件）。'
    );
  }

  const safeBase = sanitizeId(primaryBase || 'custom-3d-pet');
  return {
    zipBytes: zipSync(archive, { level: 6 }),
    filename: `${safeBase}.zip`,
  };
}

/**
 * Build the official bundled 3D Maliketh the Black Blade `.zip` pack (`maliketh-black-blade.zip`).
 */
export function createMaliketh3DZip(): Uint8Array {
  const manifest: AnimalPackManifest = {
    format: 'cursor-xii-animal',
    version: 2,
    id: 'maliketh-black-blade',
    name: '玛利喀斯 · 黑剑大狗狗 (Maliketh)',
    shortName: '玛利喀斯',
    author: 'Cursor XII 3D Rig',
    packVersion: '2.2.0',
    license: 'MIT',
    tags: ['elden-ring', 'wolf', 'knight', '3d'],
    description:
      '艾尔登法环玛利喀斯 — WebGL2 片元内 2×2 SSAA 立体建模：黑金尖狼耳战盔与眉际眼缝、自然张嘴弯曲吐舌动画、蓬松白鬃与三瓣白毛大尾巴、手绘黑边轮廓、专属 Q 版死根玩具，完整适配全部额外互动动作与熟睡自由拖拽。',
    toyBall: 'deathroot',
    kind: 'rig3d',
    rig3d: MALIKETH_3D_MODEL,
    audio: {
      preset: 'wolf',
      voicePitch: 0.74,
    },
  };

  const readme = [
    'Cursor XII — 玛利喀斯 · 黑剑大狗狗 (Maliketh 3D Rig Pack · Open Pet Spec v2.1)',
    '===============================================================================',
    '这是一个标准的 Cursor XII Open Pet Spec v2.1 真 3D 骨骼宠物包，已全面同步所有额外动作生态：',
    '- 4 种随机睡姿（团成球 / 四脚朝天 / 摊平大字 / 趴睡）+ 熟睡防误触（点击 4 次或持续抚摸唤醒，且可拖拽至屏幕任意位置）',
    '- 4 种抚摸变体（含自然先张嘴再弯曲吐舌动画、翻肚皮蹬腿、拱手踩奶、转圈撒娇）',
    '- 切宠 Z 字奔跑登场打招呼、3.5s 静止自娱自乐玩专属死根玩具后自动入睡、蓄力扭屁股前扑、理毛、无语 (...) 与 6 层有机微动态',
    '',
    '你可以直接参考或修改 manifest.json 进行二创，',
    '或者将 AI_PROMPT.md 发给任意 AI，复制生成的 JSON 粘贴进「导入宠物」页即可秒创建新 3D 宠物！',
  ].join('\n');

  return buildAnimalZip(manifest, {
    'AI_PROMPT.md': AI_PET_CREATOR_PROMPT,
    'OPEN_SPEC.json': `${JSON.stringify(ANIMAL_PACK_SCHEMA_INFO, null, 2)}\n`,
    'README.txt': readme,
  });
}

/**
 * Build a ready-to-import 3D Pet Starter Template `.zip` (`starter-shiba-knight.zip`)
 * showcasing BOTH procedural `rig3d` parts AND an external `.obj`/`.mtl` 3D accessory mesh,
 * full open-mouth/tongue & belly-up anatomy adaptation, plus `AI_PROMPT.md` & `OPEN_SPEC.json`.
 */
export function createStarterTemplateZip(): Uint8Array {
  const crownObj = [
    '# Mini 3D Golden Crown Accessory (head-local coordinates, +Y up, +Z forward)',
    'mtllib crown.mtl',
    'o head_crown',
    'usemtl gold_crown',
    'v -7 19 5',
    'v 7 19 5',
    'v 7 19 -5',
    'v -7 19 -5',
    'v -8 27 5',
    'v 0 30 6',
    'v 8 27 5',
    'v 8 26 -5',
    'v -8 26 -5',
    'f 1 2 6',
    'f 1 6 5',
    'f 2 7 6',
    'f 2 3 8 7',
    'f 3 4 9 8',
    'f 4 1 5 9',
  ].join('\n');

  const crownMtl = [
    'newmtl gold_crown',
    'Kd 0.92 0.72 0.24',
  ].join('\n');

  const templateManifest: AnimalPackManifest = {
    format: 'cursor-xii-animal',
    version: 2,
    id: 'starter-shiba-knight',
    name: '柴犬小骑士模板 · Shiba Knight (3D)',
    shortName: '柴犬模板',
    author: 'Cursor XII Open Ecosystem',
    packVersion: '2.1.0',
    license: 'CC-BY-4.0',
    tags: ['starter', 'shiba', 'knight', 'obj', '3d'],
    description:
      '可直接导入与二创的 Open Pet Spec v2.1 示范包：含程序化 3D 柴犬骨架、翻肚皮浅色肚皮毛、自然张嘴吐舌嘴型配色、翻滚自动隐藏红披风、背负小木剑、外部 .obj 3D 金冠挂件，以及同步升级的 Blender 导出脚本与三套 AI 提示词。',
    toyBall: 'yarn',
    kind: 'rig3d',
    audio: { preset: 'dog', voicePitch: 1.05 },
    rig3d: {
      skeleton: {
        scale: 1.0,
        torsoRadii: [16.2, 15.6, 16.4, 12.2],
        skull: [24.0, 19.2, 20.0],
        snout: {
          offset: [0, -5.0, 17.5],
          radius: [10.4, 7.6, 9.6],
          material: 'cream',
          noseColor: '#242226',
          noseRadius: 3.4,
        },
        earStyle: 'wolf',
        earScale: [0.95, 0.88, 0.95],
        earMaterial: 'fur',
        earInnerMaterial: 'cream',
        legFrontRadii: [7.8, 6.8, 5.4],
        legBackRadii: [9.6, 7.8, 5.4],
        pawRadii: [7.0, 5.0, 8.0],
        pawMaterial: 'cream',
        pawPadColor: '#F4A6B3',
        showToes: true,
        tailStyle: 'fluffy',
        tailRadii: [7.0, 3.4],
        tailMaterial: 'fur',
        outlineWidth: 2.3,
        outlineColor: '#242226',
        stickerColor: '#F6F6F3',
        stickerWidth: 3.1,
      },
      materials: {
        fur: { fill: '#E59B4E', shade: '#C07430', highlight: '#F6BA75', outline: '#242226' },
        cream: { fill: '#FCF7EE', shade: '#E2D4C4', outline: '#242226' },
        scarf: { fill: '#D93B48', shade: '#A4222F', outline: '#242226', trim: '#F0C24B' },
        wood: { fill: '#8B5E3C', shade: '#633F24', outline: '#242226', trim: '#E8B840' },
        gold: { fill: '#E8B840', shade: '#B98722', outline: '#242226' },
      },
      face: {
        eyes: 'classic',
        eyeColor: '#2B221D',
        pupilColor: '#120E0C',
        blushColor: '#F396A5',
        mouth: true,
        mouthColor: '#691D2E',
        tongueColor: '#F38A9C',
        fangs: false,
        speech: { loud: 'WOOF!', soft: 'YIP' },
      },
      parts: [
        {
          id: 'shiba-cheeks',
          type: 'ellipsoid',
          bone: 'head',
          material: 'cream',
          mirrorX: true,
          pos: [14.5, -7.5, 11.5],
          radius: [9.5, 7.2, 8.2],
          depthBias: 0.6,
        },
        {
          id: 'shiba-belly',
          type: 'ellipsoid',
          bone: 'chest',
          material: 'cream',
          pos: [0, -5.5, 9.5],
          radius: [11.5, 10.5, 9.5],
          depthBias: 0.6,
        },
        {
          id: 'red-collar',
          type: 'band',
          bone: 'neck',
          material: 'scarf',
          trim: 'gold',
          t: 0.35,
          width: 6.2,
          radiusScale: 1.12,
          trimWidth: 1.5,
        },
        {
          id: 'red-cape',
          type: 'ribbon',
          bone: 'chest',
          material: 'scarf',
          trim: 'gold',
          points: [
            [0, 12, -2],
            [0, 13, -15],
            [0, 10, -28],
          ],
          widths: [11.5, 13.5, 10.0],
          sway: 2.8,
          doubleSided: true,
          depthBias: 0.9,
          hiddenWhen: ['roll'],
        },
        {
          id: 'external-obj-crown',
          type: 'meshFile',
          bone: 'head',
          material: 'auto',
          file: 'meshes/crown.obj',
          pos: [0, 0, 0],
          scale: 1,
          depthBias: 2.0,
        },
      ],
      weapon: {
        defaultMount: 'back',
        drawOnAttack: true,
        dropOnStates: ['sleep', 'lieDown', 'spinFall'],
        hideOnRoll: true,
        backTransform: { pos: [-3, 15.5, -5], rot: [-0.25, 0.12, 0.85], scale: 0.86 },
        parts: [
          { type: 'capsule', bone: 'weapon', material: 'gold', from: [0, -11, 0], to: [0, 0, 0], r0: 1.8, r1: 2.0 },
          { type: 'capsule', bone: 'weapon', material: 'gold', from: [-6, 1, 0], to: [6, 1, 0], r0: 1.8, r1: 1.8 },
          { type: 'capsule', bone: 'weapon', material: 'wood', from: [0, 2, 0], to: [0, 26, 0], r0: 3.4, r1: 1.2 },
        ],
      },
      fxTheme: { style: 'holy-gold', primary: '#E8B840', secondary: '#242226', accent: '#FFF4C2' },
    },
  };

  const readme = [
    'Cursor XII — 开放 3D 宠物生态创作模板包 (Open Pet Spec v2.1)',
    '============================================================',
    '1. 本模板可以直接原样拖入 Cursor XII「导入宠物」页面立即试玩，也支持导出分享给社区！',
    '2. 导入后自动继承 16 组基础骨骼动画 + 全套宠物额外动作与交互（无需额外手写动画）：',
    '   - 4 种随机睡姿（团成球 / 四脚朝天翻肚皮 / 摊平大字 / 趴睡）与熟睡防误触保护：',
    '     熟睡后正常移动鼠标不会唤醒，需点击宠物 4 次或持续抚摸才会原地醒来，且支持按住自由拖拽到任意位置；',
    '   - 4 种抚摸变体：自然先张嘴再弯曲吐舌摇身、翻肚皮蹬腿、拱手踩奶、转圈撒娇（通过 face.mouthColor / tongueColor 自定义）；',
    '   - 切宠 Z 字奔跑登场打招呼 + 静止 3.5 秒概率自娱自乐玩毛线球/死根、追尾巴，休息 2.5 秒后必然入睡；',
    '   - 疾速跟鼠蓄力扭屁股前扑、坐姿舔爪与眨眼挠耳、无语 (...) 反应与 6 层有机呼吸/眨眼/耳雷达/弹簧尾微动态。',
    '3. 支持四种零门槛创作与导入方式：',
    '   - 方式 A（最快）：复制 AI_PROMPT.md 发给任意 AI，直接把 AI 输出粘贴进「粘贴 AI JSON 导入」秒运行；',
    '   - 方式 B（直拖 .json）：编辑 manifest.json（kind: "rig3d" 或 "coat"）后直接拖入，无需手动打 zip；',
    '   - 方式 C（3D 建模）：用 Blender / Blockbench / Tripo3D / Meshy 导出 .glb 或 .obj(+.mtl) 直接拖入自动绑骨（附 BLENDER_EXPORT_GUIDE.py）；',
    '   - 方式 D（完整发行包）：将 manifest.json + meshes/* + sounds/* 打包成 .zip 分享给他人一键导入。',
  ].join('\n');

  const combinedPrompts = [
    '# Cursor XII Open 3D Pet Ecosystem (Spec v2.1) — AI 提示词合集',
    '',
    '## 模式 1：零工具直出 3D 骨骼 JSON（推荐）',
    AI_PET_CREATOR_PROMPT,
    '',
    '---',
    '',
    '## 模式 2：Blender / GLB 外部 3D 模型脚本',
    AI_PET_CREATOR_PROMPT_BLENDER_ZH,
    '',
    '---',
    '',
    '## 模式 3：极速 2.5D 品种换色涂装',
    AI_PET_CREATOR_PROMPT_COAT_ZH,
  ].join('\n');

  return buildAnimalZip(templateManifest, {
    'meshes/crown.obj': crownObj,
    'meshes/crown.mtl': crownMtl,
    'AI_PROMPT.md': combinedPrompts,
    'BLENDER_EXPORT_GUIDE.py': BLENDER_EXPORT_HELPER_PY,
    'OPEN_SPEC.json': `${JSON.stringify(ANIMAL_PACK_SCHEMA_INFO, null, 2)}\n`,
    'README.txt': readme,
  });
}
