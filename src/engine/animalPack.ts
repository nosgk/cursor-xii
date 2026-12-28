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
import { AI_PET_CREATOR_PROMPT } from './aiPetPrompt';

export type AnimalPackKind = 'rig3d' | 'coat';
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
  description?: string;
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
  format: 'cursor-xii-animal',
  version: 2,
  supportedKinds: ['rig3d', 'coat'] as const,
  supportedFormats: [
    'manifest.json (kind: "rig3d" 3D skeletal model JSON)',
    'External 3D meshes (.obj + .mtl / binary glTF 2.0 .glb) auto-bound to 3D skeleton bones',
    'manifest.json (kind: "coat" 3D SDF cat coat palette)',
    'Optional sounds/*.wav|.mp3|.ogg custom sound clips',
  ],
  bones: [
    'root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'earL', 'earR',
    'legFL_upper', 'legFL_lower', 'legFL_paw',
    'legFR_upper', 'legFR_lower', 'legFR_paw',
    'legBL_upper', 'legBL_lower', 'legBL_paw',
    'legBR_upper', 'legBR_lower', 'legBR_paw',
    'tail', 'weapon',
  ] as const,
};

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

  // Verify any meshFile references resolve inside the ZIP
  const checkParts = (parts: Rig3DPrimitive[]) => {
    for (const p of parts) {
      if (p.type === 'meshFile') {
        const clean = p.file.replace(/^\.\//, '');
        p.file = clean;
        if (!meshes.has(clean)) {
          warnings.push(`未找到引用的 3D 网格文件：${clean}`);
        }
      }
    }
  };
  checkParts(manifest.rig3d.parts);
  if (manifest.rig3d.weapon?.parts) {
    checkParts(manifest.rig3d.weapon.parts);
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
    const name = (obj.name || fallbackName.replace(/\.zip$/i, '')).trim();
    const shortName = (obj.shortName || name).trim().slice(0, 16);

    manifest = {
      format: 'cursor-xii-animal',
      version: obj.version === 1 ? 1 : 2,
      id,
      name,
      shortName,
      author: obj.author,
      description: obj.description,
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
    description:
      '艾尔登法环玛利喀斯 — 沿用本机经典狼犬造型，转换至 WebGL2 双通道 MRT + 2x-SSAA 贴肤甲冑渲染：V 形黑金战盔与护颊、10 簇一体化蓬松白鬃、露肚皮波浪胸甲、菱形护膝与金环白尾，融合犬科步态与 6 层呼吸/惯性次级动态。',
    kind: 'rig3d',
    rig3d: MALIKETH_3D_MODEL,
    audio: {
      preset: 'wolf',
      voicePitch: 0.74,
    },
  };

  const readme = [
    'Cursor XII — 玛利喀斯 · 黑剑大狗狗 (Maliketh 3D Rig Pack)',
    '==========================================================',
    '这是一个标准的 Cursor XII 真 3D 骨骼模型压缩包（非 2D 贴图）。',
    '你可以直接编辑 manifest.json 中的 3D 骨骼、材质、盔甲网格与武器参数，',
    '或者将 AI_PROMPT.md 中的提示词发给任意 AI，让 AI 照着本规范生成全新 3D 宠物并打包为 .zip 导入！',
  ].join('\n');

  return buildAnimalZip(manifest, {
    'AI_PROMPT.md': AI_PET_CREATOR_PROMPT,
    'README.txt': readme,
  });
}

/**
 * Build a ready-to-import 3D Pet Starter Template `.zip` (`starter-shiba-knight.zip`)
 * showcasing BOTH procedural `rig3d` parts AND an external `.obj`/`.mtl` 3D accessory mesh,
 * plus `AI_PROMPT.md` so users can immediately generate their own custom 3D pets with AI.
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
    author: 'Cursor XII 3D Template',
    description:
      '可直接导入测试的 3D 骨骼宠物示范包：包含程序化 3D 柴犬身体、红披风飘带、背负小木剑，以及外部 .obj 3D 金冠挂件与 AI 生成提示词。',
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
    'Cursor XII — 3D 骨骼宠物自定义模板 (.zip)',
    '=========================================',
    '1. 本模板可以直接原样拖入 Cursor XII「导入宠物」页面进行体验！',
    '2. 支持两种 3D 建模导入方式：',
    '   - 方式 A：编辑 manifest.json（kind: "rig3d"）自由定义 3D 骨骼、毛发尖簇、盔甲环、飘带、多边形网格与背负武器；',
    '   - 方式 B：将外部建模软件（Blender / Blockbench）导出的 .obj (+.mtl) 或 .glb 打包进 .zip（可参考 meshes/crown.obj）。',
    '3. 打开 AI_PROMPT.md 复制提示词发给任意 AI，即可让 AI 自动为你生成全新的 3D 骨骼宠物！',
  ].join('\n');

  return buildAnimalZip(templateManifest, {
    'meshes/crown.obj': crownObj,
    'meshes/crown.mtl': crownMtl,
    'AI_PROMPT.md': AI_PET_CREATOR_PROMPT,
    'README.txt': readme,
  });
}
