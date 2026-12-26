import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { CatClipName, CatCoatSpec } from './catcursor/catcursor.d.ts';
import type { SoundClipName } from './audio';

export type DirectionKey =
  | 'front'
  | 'frontLeft'
  | 'left'
  | 'backLeft'
  | 'back'
  | 'backRight'
  | 'right'
  | 'frontRight';

export type AnimalKind = 'sprite' | 'coat';

export type AudioPreset = 'cat' | 'dog' | 'wolf';

export interface AnimalFxTheme {
  style?: 'default' | 'destined-death' | 'sparkle';
  primary?: string;
  secondary?: string;
  accent?: string;
}

export interface AnimalSpeech {
  loud: string;
  soft: string;
}

export interface AnimalAudioSpec {
  preset?: AudioPreset;
  voicePitch?: number;
  clips?: Partial<Record<SoundClipName, string>>;
}

export interface AnimalSpriteSheetRef {
  file: string;
  cols: number;
  rows: number;
  count?: number;
}

export interface AnimalSpriteViewSpec {
  frames: string[];
  facing?: 'left' | 'right' | 'front' | 'back';
  anchor?: [number, number];
  fps?: number;
  sheet?: AnimalSpriteSheetRef;
}

export interface AnimalClipSpec {
  views: Partial<Record<DirectionKey, AnimalSpriteViewSpec>>;
}

export interface AnimalPackManifest {
  format: 'cursor-xii-animal';
  version: number;
  id: string;
  name: string;
  shortName: string;
  author?: string;
  description?: string;
  kind: AnimalKind;
  avatar?: string;
  scale?: number;
  anchor?: [number, number];
  stickerOutline?: boolean;
  outlineColor?: string;
  defaultFacing?: 'left' | 'right';
  speech?: AnimalSpeech;
  audio?: AnimalAudioSpec;
  fxTheme?: AnimalFxTheme;
  props?: {
    weapon?: string;
  };
  coat?: CatCoatSpec;
  views?: Partial<Record<DirectionKey, AnimalSpriteViewSpec>>;
  clips?: Partial<Record<CatClipName, AnimalClipSpec>>;
}

export interface AnimalPackParseReport {
  mode: 'manifest' | 'auto-discovered';
  warnings: string[];
  clipCount: number;
  viewCount: number;
  frameCount: number;
  soundCount: number;
  totalBytes: number;
  detectedClips: CatClipName[];
  detectedDirections: DirectionKey[];
}

export interface ParsedAnimalPack {
  id: string;
  manifest: AnimalPackManifest;
  files: Record<string, Uint8Array>;
  mimeTypes: Record<string, string>;
  source: 'bundled' | 'imported';
  filename: string;
  rawZip: Uint8Array;
  report: AnimalPackParseReport;
}

export class AnimalPackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnimalPackError';
  }
}

export const ALL_CLIP_NAMES: readonly CatClipName[] = [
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

export const ALL_DIRECTIONS: readonly DirectionKey[] = [
  'front',
  'frontLeft',
  'left',
  'backLeft',
  'back',
  'backRight',
  'right',
  'frontRight',
];

const IMAGE_EXT_MIME: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
};

const MAX_ZIP_BYTES = 64 * 1024 * 1024; // 64 MB safety guard
const MAX_ZIP_ENTRIES = 512;

function getExt(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx + 1).toLowerCase() : '';
}

function isImagePath(path: string): boolean {
  return getExt(path) in IMAGE_EXT_MIME;
}

function isAudioPath(path: string): boolean {
  return getExt(path) in AUDIO_EXT_MIME;
}

function guessMime(path: string): string {
  const ext = getExt(path);
  if (ext in IMAGE_EXT_MIME) return IMAGE_EXT_MIME[ext];
  if (ext in AUDIO_EXT_MIME) return AUDIO_EXT_MIME[ext];
  if (ext === 'json') return 'application/json';
  return 'application/octet-stream';
}

export function sanitizeAnimalId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\.zip$/i, '')
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!cleaned) {
    return `custom-pet-${Math.random().toString(36).slice(2, 8)}`;
  }
  // Keep ASCII-safe slugs when possible, otherwise preserve readable UTF-8 or hash cleanly
  return cleaned;
}

function normalizeEntryPath(rawPath: string): string | null {
  const p = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p || p.endsWith('/')) return null;
  const parts = p.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((seg) => seg === '..' || seg === '.')) return null;
  if (parts[0] === '__MACOSX') return null;
  const base = parts[parts.length - 1];
  if (base === '.DS_Store' || base === 'Thumbs.db' || base.startsWith('._')) return null;
  return parts.join('/');
}

/**
 * Strips a single common wrapper directory (e.g. `maliketh/manifest.json` -> `manifest.json`)
 * when all files in the archive live inside one top-level folder.
 */
function unwrapCommonRoot(entries: Record<string, Uint8Array>): {
  files: Record<string, Uint8Array>;
  wrapperName: string | null;
} {
  const keys = Object.keys(entries);
  if (keys.length === 0) return { files: {}, wrapperName: null };

  const firstParts = keys.map((k) => k.split('/'));
  const hasTopFolder = firstParts.every((p) => p.length > 1 && p[0] === firstParts[0][0]);
  if (!hasTopFolder) {
    return { files: entries, wrapperName: null };
  }

  const wrapper = firstParts[0][0];
  const unwrapped: Record<string, Uint8Array> = {};
  for (const k of keys) {
    unwrapped[k.slice(wrapper.length + 1)] = entries[k];
  }
  return { files: unwrapped, wrapperName: wrapper };
}

function naturalSort(paths: string[]): string[] {
  return [...paths].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

function resolveFilePath(
  ref: string,
  allPaths: string[],
  lowerMap: Map<string, string>,
  baseMap: Map<string, string[]>
): string | null {
  const norm = ref.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (lowerMap.has(norm.toLowerCase())) {
    return lowerMap.get(norm.toLowerCase())!;
  }
  const base = norm.split('/').pop()?.toLowerCase() ?? '';
  const hits = baseMap.get(base);
  if (hits && hits.length === 1) {
    return hits[0];
  }
  const suffix = '/' + norm.toLowerCase();
  const suffixHit = allPaths.find((p) => p.toLowerCase().endsWith(suffix));
  return suffixHit ?? null;
}

const DIRECTION_ALIASES: Array<[RegExp, DirectionKey]> = [
  [/(^|[_\-\/\s])(front[_\-\s]?left|down[_\-\s]?left|south[_\-\s]?west|fl|sw|dl|左前)($|[_\-\/\s.0-9])/i, 'frontLeft'],
  [/(^|[_\-\/\s])(front[_\-\s]?right|down[_\-\s]?right|south[_\-\s]?east|fr|se|dr|右前)($|[_\-\/\s.0-9])/i, 'frontRight'],
  [/(^|[_\-\/\s])(back[_\-\s]?left|up[_\-\s]?left|north[_\-\s]?west|rear[_\-\s]?left|bl|nw|ul|左后)($|[_\-\/\s.0-9])/i, 'backLeft'],
  [/(^|[_\-\/\s])(back[_\-\s]?right|up[_\-\s]?right|north[_\-\s]?east|rear[_\-\s]?right|br|ne|ur|右后)($|[_\-\/\s.0-9])/i, 'backRight'],
  [/(^|[_\-\/\s])(front|down|south|forward|正面|正视|前)($|[_\-\/\s.0-9])/i, 'front'],
  [/(^|[_\-\/\s])(back|rear|up|north|behind|背面|背视|后)($|[_\-\/\s.0-9])/i, 'back'],
  [/(^|[_\-\/\s])(left|west|side[_\-\s]?l|左|左侧)($|[_\-\/\s.0-9])/i, 'left'],
  [/(^|[_\-\/\s])(right|east|side[_\-\s]?r|右|右侧)($|[_\-\/\s.0-9])/i, 'right'],
];

const CLIP_ALIASES: Array<[RegExp, CatClipName]> = [
  [/(^|[_\-\/\s])(paw[_\-\s]?both|both|slam|smash|double|middle|jump[_\-\s]?attack|双爪|重击)($|[_\-\/\s.0-9])/i, 'pawBoth'],
  [/(^|[_\-\/\s])(paw[_\-\s]?left|left[_\-\s]?paw|left[_\-\s]?click|slash|attack[_\-\s]?left|swat[_\-\s]?left|左爪|挥剑|斩击)($|[_\-\/\s.0-9])/i, 'pawLeft'],
  [/(^|[_\-\/\s])(paw[_\-\s]?right|right[_\-\s]?paw|right[_\-\s]?click|rune[_\-\s]?paw|claw|attack[_\-\s]?right|swat[_\-\s]?right|右爪|符文)($|[_\-\/\s.0-9])/i, 'pawRight'],
  [/(^|[_\-\/\s])(spin[_\-\s]?fall|dizzy|stun|fall|faint|hard[_\-\s]?shake|knockout|眩晕|摔倒)($|[_\-\/\s.0-9])/i, 'spinFall'],
  [/(^|[_\-\/\s])(purr360|purr|happy|joy|dance|cheer|gentle[_\-\s]?shake|love|开心|撒娇)($|[_\-\/\s.0-9])/i, 'purr360'],
  [/(^|[_\-\/\s])(lie[_\-\s]?down|liedown|lie|lay|prone|趴)($|[_\-\/\s.0-9])/i, 'lieDown'],
  [/(^|[_\-\/\s])(sleep|nap|snooze|zzz|rest|睡|打盹)($|[_\-\/\s.0-9])/i, 'sleep'],
  [/(^|[_\-\/\s])(wake|wakeup|yawn|醒)($|[_\-\/\s.0-9])/i, 'wake'],
  [/(^|[_\-\/\s])(loading|load|busy|wait|think|加载|等待)($|[_\-\/\s.0-9])/i, 'loading'],
  [/(^|[_\-\/\s])(sit|sitting|seat|坐)($|[_\-\/\s.0-9])/i, 'sit'],
  [/(^|[_\-\/\s])(stretch|drag|grab|pull|carry|伸展|拖拽)($|[_\-\/\s.0-9])/i, 'stretch'],
  [/(^|[_\-\/\s])(roll|scroll|tumble|curl|ball|spin|翻滚|滚轮)($|[_\-\/\s.0-9])/i, 'roll'],
  [/(^|[_\-\/\s])(meow|bark|woof|howl|roar|voice|volume|shout|叫|嚎)($|[_\-\/\s.0-9])/i, 'meow'],
  [/(^|[_\-\/\s])(run|sprint|gallop|dash|charge|pounce|跑|奔跑|冲刺)($|[_\-\/\s.0-9])/i, 'run'],
  [/(^|[_\-\/\s])(walk|move|trot|step|stride|走|行走)($|[_\-\/\s.0-9])/i, 'walk'],
  [/(^|[_\-\/\s])(idle|stand|standing|default|hero|main|待机|站立)($|[_\-\/\s.0-9])/i, 'idle'],
];

const SOUND_ALIASES: Array<[RegExp, SoundClipName]> = [
  [/(^|[_\-\/\s])(meow1|bark1|woof1|howl1|loud1)/i, 'meow1'],
  [/(^|[_\-\/\s])(meow2|bark2|woof2|howl2|loud2)/i, 'meow2'],
  [/(^|[_\-\/\s])(meow3|bark3|woof3|howl3|loud3)/i, 'meow3'],
  [/(^|[_\-\/\s])(meow4|bark4|woof4|howl4|loud4)/i, 'meow4'],
  [/(^|[_\-\/\s])(mew1|soft1|yip1)/i, 'mew1'],
  [/(^|[_\-\/\s])(mew2|soft2|yip2)/i, 'mew2'],
  [/(^|[_\-\/\s])(meow|bark|woof|howl|roar|voice)/i, 'meow1'],
  [/(^|[_\-\/\s])(mew|soft|whine|yip)/i, 'mew1'],
  [/(^|[_\-\/\s])(pats|slam|double|both)/i, 'pats'],
  [/(^|[_\-\/\s])(pat|paw|slash|hit|click|tap)/i, 'pat'],
  [/(^|[_\-\/\s])(rub|grab|drag)/i, 'rub'],
  [/(^|[_\-\/\s])(drop|release)/i, 'drop'],
  [/(^|[_\-\/\s])(fall|dizzy|thud)/i, 'fall'],
  [/(^|[_\-\/\s])(roll|scroll|spin)/i, 'roll'],
  [/(^|[_\-\/\s])(purr|happy|pant)/i, 'purr'],
  [/(^|[_\-\/\s])(sleep|snore|breathe)/i, 'sleep'],
];

function normalizeDirectionKey(raw: string): DirectionKey | null {
  const k = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const map: Record<string, DirectionKey> = {
    front: 'front',
    down: 'front',
    south: 'front',
    s: 'front',
    frontleft: 'frontLeft',
    downleft: 'frontLeft',
    southwest: 'frontLeft',
    fl: 'frontLeft',
    sw: 'frontLeft',
    left: 'left',
    west: 'left',
    w: 'left',
    backleft: 'backLeft',
    upleft: 'backLeft',
    northwest: 'backLeft',
    bl: 'backLeft',
    nw: 'backLeft',
    back: 'back',
    rear: 'back',
    up: 'back',
    north: 'back',
    n: 'back',
    backright: 'backRight',
    upright: 'backRight',
    northeast: 'backRight',
    br: 'backRight',
    ne: 'backRight',
    right: 'right',
    east: 'right',
    e: 'right',
    frontright: 'frontRight',
    downright: 'frontRight',
    southeast: 'frontRight',
    fr: 'frontRight',
    se: 'frontRight',
  };
  return map[k] ?? null;
}

function normalizeClipName(raw: string): CatClipName | null {
  const k = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const exact: Record<string, CatClipName> = {
    idle: 'idle',
    walk: 'walk',
    run: 'run',
    sit: 'sit',
    loading: 'loading',
    load: 'loading',
    liedown: 'lieDown',
    lie: 'lieDown',
    sleep: 'sleep',
    rest: 'sleep',
    wake: 'wake',
    pawleft: 'pawLeft',
    left: 'pawLeft',
    slash: 'pawLeft',
    pawright: 'pawRight',
    right: 'pawRight',
    pawboth: 'pawBoth',
    both: 'pawBoth',
    slam: 'pawBoth',
    spinfall: 'spinFall',
    dizzy: 'spinFall',
    hard: 'spinFall',
    purr360: 'purr360',
    purr: 'purr360',
    happy: 'purr360',
    gentle: 'purr360',
    stretch: 'stretch',
    drag: 'stretch',
    meow: 'meow',
    bark: 'meow',
    howl: 'meow',
    volume: 'meow',
    roll: 'roll',
    scroll: 'roll',
  };
  return exact[k] ?? null;
}

function detectSpriteSheetGrid(path: string): { cols: number; rows: number } | null {
  const m = /(?:^|[_\-\s])(\d+)x(\d+)(?:[_\-\s.]|$)/i.exec(path);
  if (!m) return null;
  const cols = Number(m[1]);
  const rows = Number(m[2]);
  if (cols >= 1 && cols <= 32 && rows >= 1 && rows <= 16 && cols * rows > 1) {
    return { cols, rows };
  }
  return null;
}

function normalizeViewInput(
  raw: unknown,
  allPaths: string[],
  lowerMap: Map<string, string>,
  baseMap: Map<string, string[]>,
  warnings: string[]
): AnimalSpriteViewSpec | null {
  if (!raw) return null;

  if (typeof raw === 'string') {
    const resolved = resolveFilePath(raw, allPaths, lowerMap, baseMap);
    if (!resolved) {
      warnings.push(`Missing sprite file referenced in manifest: ${raw}`);
      return null;
    }
    const grid = detectSpriteSheetGrid(resolved);
    return grid
      ? { frames: [resolved], sheet: { file: resolved, cols: grid.cols, rows: grid.rows } }
      : { frames: [resolved] };
  }

  if (Array.isArray(raw)) {
    const frames: string[] = [];
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const resolved = resolveFilePath(item, allPaths, lowerMap, baseMap);
      if (resolved) frames.push(resolved);
      else warnings.push(`Missing frame referenced in manifest: ${item}`);
    }
    return frames.length > 0 ? { frames } : null;
  }

  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const frames: string[] = [];
    if (Array.isArray(obj.frames)) {
      for (const f of obj.frames) {
        if (typeof f !== 'string') continue;
        const resolved = resolveFilePath(f, allPaths, lowerMap, baseMap);
        if (resolved) frames.push(resolved);
        else warnings.push(`Missing frame referenced in manifest: ${f}`);
      }
    } else if (typeof obj.file === 'string') {
      const resolved = resolveFilePath(obj.file, allPaths, lowerMap, baseMap);
      if (resolved) frames.push(resolved);
      else warnings.push(`Missing sprite file referenced in manifest: ${obj.file}`);
    } else if (typeof obj.src === 'string') {
      const resolved = resolveFilePath(obj.src, allPaths, lowerMap, baseMap);
      if (resolved) frames.push(resolved);
    }

    let sheet: AnimalSpriteSheetRef | undefined;
    if (obj.sheet && typeof obj.sheet === 'object') {
      const sh = obj.sheet as Record<string, unknown>;
      const fileRef = typeof sh.file === 'string' ? sh.file : frames[0];
      const resolved = fileRef ? resolveFilePath(fileRef, allPaths, lowerMap, baseMap) : null;
      const cols = Math.max(1, Math.round(Number(sh.cols) || 1));
      const rows = Math.max(1, Math.round(Number(sh.rows) || 1));
      if (resolved) {
        if (frames.length === 0) frames.push(resolved);
        sheet = {
          file: resolved,
          cols,
          rows,
          count: typeof sh.count === 'number' ? Math.max(1, Math.round(sh.count)) : undefined,
        };
      }
    }

    if (frames.length === 0) return null;

    const anchor: [number, number] | undefined =
      Array.isArray(obj.anchor) && obj.anchor.length >= 2
        ? [Number(obj.anchor[0]) || 0.5, Number(obj.anchor[1]) || 0.9]
        : obj.anchor && typeof obj.anchor === 'object'
          ? [
              Number((obj.anchor as Record<string, unknown>).x) || 0.5,
              Number((obj.anchor as Record<string, unknown>).y) || 0.9,
            ]
          : undefined;

    const facing =
      obj.facing === 'left' || obj.facing === 'right' || obj.facing === 'front' || obj.facing === 'back'
        ? obj.facing
        : undefined;

    return {
      frames,
      facing,
      anchor,
      fps: typeof obj.fps === 'number' && obj.fps > 0 ? obj.fps : undefined,
      sheet,
    };
  }

  return null;
}

function parseAutoDiscoveredManifest(
  files: Record<string, Uint8Array>,
  fallbackName: string,
  warnings: string[]
): AnimalPackManifest {
  const allPaths = naturalSort(Object.keys(files));
  const imagePaths = allPaths.filter(isImagePath);
  const audioPaths = allPaths.filter(isAudioPath);

  if (imagePaths.length === 0) {
    throw new AnimalPackError(
      '压缩包中未检测到可用的动物图片（支持 PNG/WebP/JPG/GIF/SVG）或 manifest.json 配置。'
    );
  }

  let avatar: string | undefined;
  let weaponProp: string | undefined;
  const views: Partial<Record<DirectionKey, AnimalSpriteViewSpec>> = {};
  const clips: Partial<Record<CatClipName, AnimalClipSpec>> = {};

  const pushClipFrame = (clip: CatClipName, dir: DirectionKey, path: string) => {
    if (!clips[clip]) clips[clip] = { views: {} };
    const existing = clips[clip]!.views[dir];
    const grid = detectSpriteSheetGrid(path);
    if (existing) {
      existing.frames.push(path);
    } else {
      clips[clip]!.views[dir] = grid
        ? { frames: [path], sheet: { file: path, cols: grid.cols, rows: grid.rows } }
        : { frames: [path] };
    }
  };

  const unassigned: string[] = [];

  for (const p of imagePaths) {
    if (/(^|[_\-\/\s])(avatar|icon|portrait|thumb|head|头像)($|[_\-\/\s.0-9])/i.test(p)) {
      if (!avatar) avatar = p;
      continue;
    }
    if (/(^|[_\-\/\s])(blade|sword|weapon|prop|武器|黑剑)($|[_\-\/\s.0-9])/i.test(p) && !/slash|attack|idle|walk|run/i.test(p)) {
      if (!weaponProp) weaponProp = p;
      continue;
    }

    let matchedClip: CatClipName | null = null;
    for (const [re, name] of CLIP_ALIASES) {
      if (re.test(p)) {
        matchedClip = name;
        break;
      }
    }

    let matchedDir: DirectionKey | null = null;
    for (const [re, dir] of DIRECTION_ALIASES) {
      if (re.test(p)) {
        matchedDir = dir;
        break;
      }
    }

    if (matchedClip) {
      pushClipFrame(matchedClip, matchedDir ?? 'frontLeft', p);
    } else if (matchedDir) {
      const existing = views[matchedDir];
      if (existing) existing.frames.push(p);
      else views[matchedDir] = { frames: [p] };
    } else {
      unassigned.push(p);
    }
  }

  // If any images didn't match a clip or direction name, bind them as idle frames
  if (unassigned.length > 0) {
    if (!clips.idle && Object.keys(views).length === 0) {
      clips.idle = { views: { frontLeft: { frames: unassigned } } };
    } else {
      for (const u of unassigned) {
        pushClipFrame('idle', 'frontLeft', u);
      }
    }
  }

  // Populate top-level views fallback from idle or first discovered clip
  if (Object.keys(views).length === 0) {
    const seedClip = clips.idle ?? Object.values(clips)[0];
    if (seedClip) {
      for (const [d, spec] of Object.entries(seedClip.views) as [DirectionKey, AnimalSpriteViewSpec][]) {
        views[d] = { ...spec, frames: [...spec.frames] };
      }
    }
  }

  // Auto-discover sounds
  const soundClips: Partial<Record<SoundClipName, string>> = {};
  for (const ap of audioPaths) {
    for (const [re, snd] of SOUND_ALIASES) {
      if (re.test(ap) && !soundClips[snd]) {
        soundClips[snd] = ap;
        break;
      }
    }
  }

  const displayName = fallbackName.replace(/\.zip$/i, '').replace(/[_\-]+/g, ' ').trim() || 'Custom Pet';
  warnings.push(
    `未找到 manifest.json，已根据目录与文件名自动解析出 ${imagePaths.length} 张图片${
      audioPaths.length > 0 ? `、${audioPaths.length} 个音频` : ''
    }。`
  );

  return {
    format: 'cursor-xii-animal',
    version: 1,
    id: sanitizeAnimalId(displayName),
    name: displayName,
    shortName: displayName.slice(0, 14),
    kind: 'sprite',
    avatar: avatar ?? imagePaths[0],
    scale: 1.08,
    anchor: [0.5, 0.9],
    stickerOutline: true,
    outlineColor: '#F6F6F3',
    defaultFacing: 'left',
    props: weaponProp ? { weapon: weaponProp } : undefined,
    audio: Object.keys(soundClips).length > 0 ? { preset: 'cat', clips: soundClips } : undefined,
    views,
    clips,
  };
}

function normalizeManifestFromJson(
  rawObj: Record<string, unknown>,
  files: Record<string, Uint8Array>,
  fallbackName: string,
  warnings: string[]
): AnimalPackManifest {
  const allPaths = naturalSort(Object.keys(files));
  const lowerMap = new Map<string, string>();
  const baseMap = new Map<string, string[]>();
  for (const p of allPaths) {
    lowerMap.set(p.toLowerCase(), p);
    const base = p.split('/').pop()!.toLowerCase();
    const arr = baseMap.get(base) ?? [];
    arr.push(p);
    baseMap.set(base, arr);
  }

  const name =
    typeof rawObj.name === 'string' && rawObj.name.trim()
      ? rawObj.name.trim()
      : fallbackName.replace(/\.zip$/i, '').trim() || 'Custom Pet';
  const shortName =
    typeof rawObj.shortName === 'string' && rawObj.shortName.trim()
      ? rawObj.shortName.trim()
      : name.slice(0, 14);
  const id = sanitizeAnimalId(typeof rawObj.id === 'string' && rawObj.id.trim() ? rawObj.id : name);

  const kind: AnimalKind = rawObj.kind === 'coat' ? 'coat' : 'sprite';

  let avatar: string | undefined;
  if (typeof rawObj.avatar === 'string') {
    const resolved = resolveFilePath(rawObj.avatar, allPaths, lowerMap, baseMap);
    if (resolved) avatar = resolved;
    else warnings.push(`Missing avatar file: ${rawObj.avatar}`);
  }

  const views: Partial<Record<DirectionKey, AnimalSpriteViewSpec>> = {};
  if (rawObj.views && typeof rawObj.views === 'object' && !Array.isArray(rawObj.views)) {
    for (const [rawDir, val] of Object.entries(rawObj.views as Record<string, unknown>)) {
      const dir = normalizeDirectionKey(rawDir);
      if (!dir) {
        warnings.push(`Ignored unknown direction key "${rawDir}" in views.`);
        continue;
      }
      const parsed = normalizeViewInput(val, allPaths, lowerMap, baseMap, warnings);
      if (parsed) views[dir] = parsed;
    }
  }

  const clips: Partial<Record<CatClipName, AnimalClipSpec>> = {};
  if (rawObj.clips && typeof rawObj.clips === 'object' && !Array.isArray(rawObj.clips)) {
    for (const [rawClip, rawVal] of Object.entries(rawObj.clips as Record<string, unknown>)) {
      const clipName = normalizeClipName(rawClip);
      if (!clipName) {
        warnings.push(`Ignored unknown clip key "${rawClip}" in clips.`);
        continue;
      }
      if (!rawVal) continue;

      if (typeof rawVal === 'string' || Array.isArray(rawVal)) {
        const v = normalizeViewInput(rawVal, allPaths, lowerMap, baseMap, warnings);
        if (v) clips[clipName] = { views: { frontLeft: v } };
      } else if (typeof rawVal === 'object') {
        const cObj = rawVal as Record<string, unknown>;
        const clipViews: Partial<Record<DirectionKey, AnimalSpriteViewSpec>> = {};

        // Format A: { views: { frontLeft: ..., backRight: ... } }
        if (cObj.views && typeof cObj.views === 'object' && !Array.isArray(cObj.views)) {
          for (const [dKey, dVal] of Object.entries(cObj.views as Record<string, unknown>)) {
            const dir = normalizeDirectionKey(dKey);
            if (!dir) continue;
            const parsed = normalizeViewInput(dVal, allPaths, lowerMap, baseMap, warnings);
            if (parsed) clipViews[dir] = parsed;
          }
        } else if ('frames' in cObj || 'file' in cObj || 'src' in cObj || 'sheet' in cObj) {
          // Format B: direct view spec object on clip
          const parsed = normalizeViewInput(cObj, allPaths, lowerMap, baseMap, warnings);
          if (parsed) clipViews.frontLeft = parsed;
        } else {
          // Format C: shorthand direction keys directly under clip
          for (const [dKey, dVal] of Object.entries(cObj)) {
            const dir = normalizeDirectionKey(dKey);
            if (!dir) continue;
            const parsed = normalizeViewInput(dVal, allPaths, lowerMap, baseMap, warnings);
            if (parsed) clipViews[dir] = parsed;
          }
        }

        if (Object.keys(clipViews).length > 0) {
          clips[clipName] = { views: clipViews };
        }
      }
    }
  }

  let weaponProp: string | undefined;
  if (rawObj.props && typeof rawObj.props === 'object') {
    const pObj = rawObj.props as Record<string, unknown>;
    if (typeof pObj.weapon === 'string') {
      const resolved = resolveFilePath(pObj.weapon, allPaths, lowerMap, baseMap);
      if (resolved) weaponProp = resolved;
    }
  }

  let audio: AnimalAudioSpec | undefined;
  if (rawObj.audio && typeof rawObj.audio === 'object') {
    const aObj = rawObj.audio as Record<string, unknown>;
    const preset: AudioPreset | undefined =
      aObj.preset === 'dog' || aObj.preset === 'wolf' || aObj.preset === 'cat'
        ? aObj.preset
        : undefined;
    const voicePitch =
      typeof aObj.voicePitch === 'number' && Number.isFinite(aObj.voicePitch)
        ? Math.max(0.4, Math.min(2.0, aObj.voicePitch))
        : undefined;
    const soundClips: Partial<Record<SoundClipName, string>> = {};
    if (aObj.clips && typeof aObj.clips === 'object') {
      for (const [k, v] of Object.entries(aObj.clips as Record<string, unknown>)) {
        if (typeof v !== 'string') continue;
        const resolved = resolveFilePath(v, allPaths, lowerMap, baseMap);
        if (resolved) soundClips[k as SoundClipName] = resolved;
        else warnings.push(`Missing audio clip referenced in manifest: ${v}`);
      }
    }
    audio = {
      preset,
      voicePitch,
      clips: Object.keys(soundClips).length > 0 ? soundClips : undefined,
    };
  }

  // Also auto-attach audio files from sounds/ if not explicitly listed
  const extraAudios = allPaths.filter(isAudioPath);
  if (extraAudios.length > 0) {
    const clipsMap = { ...(audio?.clips ?? {}) };
    for (const ap of extraAudios) {
      for (const [re, snd] of SOUND_ALIASES) {
        if (re.test(ap) && !clipsMap[snd]) {
          clipsMap[snd] = ap;
          break;
        }
      }
    }
    if (Object.keys(clipsMap).length > 0) {
      audio = { ...(audio ?? {}), clips: clipsMap };
    }
  }

  const anchor: [number, number] =
    Array.isArray(rawObj.anchor) && rawObj.anchor.length >= 2
      ? [Number(rawObj.anchor[0]) || 0.5, Number(rawObj.anchor[1]) || 0.9]
      : rawObj.anchor && typeof rawObj.anchor === 'object'
        ? [
            Number((rawObj.anchor as Record<string, unknown>).x) || 0.5,
            Number((rawObj.anchor as Record<string, unknown>).y) || 0.9,
          ]
        : [0.5, 0.9];

  const speech: AnimalSpeech | undefined =
    rawObj.speech && typeof rawObj.speech === 'object'
      ? {
          loud: String((rawObj.speech as Record<string, unknown>).loud || 'MEOW!').slice(0, 14),
          soft: String((rawObj.speech as Record<string, unknown>).soft || 'MEOW').slice(0, 14),
        }
      : undefined;

  const fxTheme: AnimalFxTheme | undefined =
    rawObj.fxTheme && typeof rawObj.fxTheme === 'object'
      ? {
          style:
            (rawObj.fxTheme as Record<string, unknown>).style === 'destined-death' ||
            (rawObj.fxTheme as Record<string, unknown>).style === 'sparkle'
              ? ((rawObj.fxTheme as Record<string, unknown>).style as AnimalFxTheme['style'])
              : 'default',
          primary:
            typeof (rawObj.fxTheme as Record<string, unknown>).primary === 'string'
              ? String((rawObj.fxTheme as Record<string, unknown>).primary)
              : undefined,
          secondary:
            typeof (rawObj.fxTheme as Record<string, unknown>).secondary === 'string'
              ? String((rawObj.fxTheme as Record<string, unknown>).secondary)
              : undefined,
          accent:
            typeof (rawObj.fxTheme as Record<string, unknown>).accent === 'string'
              ? String((rawObj.fxTheme as Record<string, unknown>).accent)
              : undefined,
        }
      : undefined;

  let coat: CatCoatSpec | undefined;
  if (kind === 'coat') {
    const rawCoat = rawObj.coat as Partial<CatCoatSpec> | undefined;
    if (!rawCoat || typeof rawCoat.fur !== 'string') {
      throw new AnimalPackError('kind 为 "coat" 时，manifest.json 必须包含有效的 coat.fur 颜色配置。');
    }
    coat = {
      label: rawCoat.label || name,
      fur: rawCoat.fur,
      rim: rawCoat.rim || '#414141',
      eye: rawCoat.eye || '#EAB73C',
      lid: rawCoat.lid || rawCoat.eye || '#EAB73C',
      pupil: rawCoat.pupil === undefined ? null : rawCoat.pupil,
      spin: rawCoat.spin ?? [
        [255, 255, 255],
        [80, 80, 80],
      ],
      stripe: rawCoat.stripe ?? null,
      mouth: rawCoat.mouth || '#A32A38',
    };
  }

  if (kind === 'sprite' && Object.keys(views).length === 0 && Object.keys(clips).length === 0) {
    // Manifest didn't specify sprites directly; fall back to auto-discovering images in ZIP
    const auto = parseAutoDiscoveredManifest(files, name, warnings);
    return {
      ...auto,
      id,
      name,
      shortName,
      author: typeof rawObj.author === 'string' ? rawObj.author : undefined,
      description: typeof rawObj.description === 'string' ? rawObj.description : undefined,
      avatar: avatar ?? auto.avatar,
      scale: typeof rawObj.scale === 'number' ? rawObj.scale : auto.scale,
      anchor,
      stickerOutline: rawObj.stickerOutline !== false,
      outlineColor: typeof rawObj.outlineColor === 'string' ? rawObj.outlineColor : '#F6F6F3',
      speech: speech ?? auto.speech,
      audio: audio ?? auto.audio,
      fxTheme: fxTheme ?? auto.fxTheme,
      props: weaponProp ? { weapon: weaponProp } : auto.props,
    };
  }

  return {
    format: 'cursor-xii-animal',
    version: typeof rawObj.version === 'number' ? rawObj.version : 1,
    id,
    name,
    shortName,
    author: typeof rawObj.author === 'string' ? rawObj.author : undefined,
    description: typeof rawObj.description === 'string' ? rawObj.description : undefined,
    kind,
    avatar,
    scale:
      typeof rawObj.scale === 'number' && Number.isFinite(rawObj.scale)
        ? Math.max(0.4, Math.min(2.5, rawObj.scale))
        : 1.08,
    anchor,
    stickerOutline: rawObj.stickerOutline !== false,
    outlineColor: typeof rawObj.outlineColor === 'string' ? rawObj.outlineColor : '#F6F6F3',
    defaultFacing: rawObj.defaultFacing === 'right' ? 'right' : 'left',
    speech,
    audio,
    fxTheme,
    props: weaponProp ? { weapon: weaponProp } : undefined,
    coat,
    views: Object.keys(views).length > 0 ? views : undefined,
    clips: Object.keys(clips).length > 0 ? clips : undefined,
  };
}

function buildReport(
  manifest: AnimalPackManifest,
  mode: 'manifest' | 'auto-discovered',
  warnings: string[],
  rawZipLength: number
): AnimalPackParseReport {
  const detectedClips = new Set<CatClipName>();
  const detectedDirections = new Set<DirectionKey>();
  let viewCount = 0;
  let frameCount = 0;

  if (manifest.views) {
    for (const [d, v] of Object.entries(manifest.views) as [DirectionKey, AnimalSpriteViewSpec][]) {
      detectedDirections.add(d);
      viewCount += 1;
      frameCount += v.sheet ? (v.sheet.count ?? v.sheet.cols * v.sheet.rows) : v.frames.length;
    }
  }

  if (manifest.clips) {
    for (const [c, clipSpec] of Object.entries(manifest.clips) as [CatClipName, AnimalClipSpec][]) {
      detectedClips.add(c);
      for (const [d, v] of Object.entries(clipSpec.views) as [DirectionKey, AnimalSpriteViewSpec][]) {
        detectedDirections.add(d);
        viewCount += 1;
        frameCount += v.sheet ? (v.sheet.count ?? v.sheet.cols * v.sheet.rows) : v.frames.length;
      }
    }
  }

  const soundCount = manifest.audio?.clips ? Object.keys(manifest.audio.clips).length : 0;

  return {
    mode,
    warnings,
    clipCount: detectedClips.size,
    viewCount,
    frameCount,
    soundCount,
    totalBytes: rawZipLength,
    detectedClips: [...detectedClips],
    detectedDirections: [...detectedDirections],
  };
}

/**
 * Automatically parses a `.zip` custom animal archive into a validated `ParsedAnimalPack`.
 * Supports both explicit `manifest.json` (`animal.json`/`pet.json`) and zero-config
 * filename/folder auto-discovery.
 */
export function parseAnimalZip(
  input: ArrayBuffer | Uint8Array,
  options: { filename?: string; source?: 'bundled' | 'imported' } = {}
): ParsedAnimalPack {
  const rawZip = input instanceof Uint8Array ? input : new Uint8Array(input);
  const filename = options.filename || 'custom-animal.zip';
  const source = options.source || 'imported';

  if (rawZip.byteLength < 22) {
    throw new AnimalPackError('压缩包文件过小或已损坏，请提供有效的 .zip 动物压缩包。');
  }
  if (rawZip.byteLength > MAX_ZIP_BYTES) {
    throw new AnimalPackError('压缩包体积超过 64 MB 限制，请压缩图片尺寸后再导入。');
  }
  // Check ZIP local header / empty archive signature: PK\x03\x04 or PK\x05\x06
  if (!(rawZip[0] === 0x50 && rawZip[1] === 0x4b && (rawZip[2] === 0x03 || rawZip[2] === 0x05))) {
    throw new AnimalPackError('仅支持标准 .zip 压缩包格式文件（未检测到有效的 ZIP 文件头）。');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(rawZip);
  } catch (err) {
    throw new AnimalPackError(
      `无法解压 .zip 文件：${err instanceof Error ? err.message : '归档格式损坏'}`
    );
  }

  const cleanedEntries: Record<string, Uint8Array> = {};
  let entryCount = 0;
  for (const [rawKey, data] of Object.entries(unzipped)) {
    const norm = normalizeEntryPath(rawKey);
    if (!norm) continue;
    entryCount += 1;
    if (entryCount > MAX_ZIP_ENTRIES) {
      throw new AnimalPackError(`压缩包内文件数量超过上限（${MAX_ZIP_ENTRIES}）。`);
    }
    cleanedEntries[norm] = data;
  }

  if (entryCount === 0) {
    throw new AnimalPackError('压缩包内没有任何有效文件。');
  }

  const { files, wrapperName } = unwrapCommonRoot(cleanedEntries);
  const fallbackName = wrapperName || filename.replace(/\.zip$/i, '');

  const mimeTypes: Record<string, string> = {};
  for (const k of Object.keys(files)) {
    mimeTypes[k] = guessMime(k);
  }

  const warnings: string[] = [];
  const manifestPath = Object.keys(files).find((k) =>
    /^(manifest|animal|pet)\.json$/i.test(k)
  );

  let manifest: AnimalPackManifest;
  let mode: 'manifest' | 'auto-discovered';

  if (manifestPath) {
    mode = 'manifest';
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(strFromU8(files[manifestPath]));
    } catch (err) {
      throw new AnimalPackError(
        `${manifestPath} 不是有效的 JSON：${err instanceof Error ? err.message : String(err)}`
      );
    }
    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
      throw new AnimalPackError(`${manifestPath} 根节点必须为 JSON 对象。`);
    }
    manifest = normalizeManifestFromJson(
      parsedJson as Record<string, unknown>,
      files,
      fallbackName,
      warnings
    );
  } else {
    mode = 'auto-discovered';
    manifest = parseAutoDiscoveredManifest(files, fallbackName, warnings);
  }

  const report = buildReport(manifest, mode, warnings, rawZip.byteLength);

  return {
    id: manifest.id,
    manifest,
    files,
    mimeTypes,
    source,
    filename,
    rawZip,
    report,
  };
}

/**
 * Packs a manifest + binary asset files into a standard `.zip` archive.
 */
export function buildAnimalZip(
  manifest: AnimalPackManifest,
  files: Record<string, Uint8Array> = {}
): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  };
  for (const [k, bytes] of Object.entries(files)) {
    if (k === 'manifest.json') continue;
    entries[k] = bytes;
  }
  return zipSync(entries, { level: 6 });
}

/**
 * Creates a ready-to-edit starter `.zip` template so creators can immediately
 * inspect the open specification, replace the placeholder sprites, and re-import.
 */
export function createStarterTemplateZip(): Uint8Array {
  const makeSvg = (title: string, tint: string, poseNote: string) =>
    strToU8(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <ellipse cx="128" cy="148" rx="74" ry="62" fill="${tint}" stroke="#1a1a1a" stroke-width="8"/>
  <polygon points="74,98 62,40 108,76" fill="${tint}" stroke="#1a1a1a" stroke-width="8" stroke-linejoin="round"/>
  <polygon points="182,98 194,40 148,76" fill="${tint}" stroke="#1a1a1a" stroke-width="8" stroke-linejoin="round"/>
  <circle cx="102" cy="134" r="10" fill="#1a1a1a"/>
  <circle cx="154" cy="134" r="10" fill="#1a1a1a"/>
  <path d="M116 156 Q128 168 140 156" fill="none" stroke="#1a1a1a" stroke-width="7" stroke-linecap="round"/>
  <text x="128" y="232" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="700" fill="#1a1a1a">${title} · ${poseNote}</text>
</svg>`
    );

  const manifest: AnimalPackManifest = {
    format: 'cursor-xii-animal',
    version: 1,
    id: 'starter-shiba-template',
    name: 'Starter Shiba (示例模板)',
    shortName: '示例柴犬',
    author: 'You',
    description: 'Cursor XII 自定义动物 .zip 标准模板 — 替换 sprites/ 中的透明 PNG 即可一键导入！',
    kind: 'sprite',
    avatar: 'avatar.svg',
    scale: 1.08,
    anchor: [0.5, 0.9],
    stickerOutline: true,
    outlineColor: '#F6F6F3',
    defaultFacing: 'left',
    speech: { loud: 'WOOF!', soft: 'yip' },
    audio: { preset: 'dog', voicePitch: 1.0 },
    views: {
      frontLeft: { frames: ['sprites/idle.svg'], facing: 'left' },
      left: { frames: ['sprites/walk.svg'], facing: 'left' },
      backRight: { frames: ['sprites/back.svg'], facing: 'right' },
    },
    clips: {
      idle: { views: { frontLeft: { frames: ['sprites/idle.svg'], facing: 'left' } } },
      walk: { views: { left: { frames: ['sprites/walk.svg'], facing: 'left' } } },
      sit: { views: { frontLeft: { frames: ['sprites/sit.svg'], facing: 'left' } } },
      sleep: { views: { frontRight: { frames: ['sprites/sleep.svg'], facing: 'right' } } },
    },
  };

  const readme = strToU8(`Cursor XII — Custom Animal .zip Format (v1)
==========================================

1. Replace the placeholder images in sprites/ with transparent PNG / WebP / SVG files.
   - Supported clips: idle, walk, run, sit, loading, lieDown, sleep, wake,
     pawLeft, pawRight, pawBoth, spinFall, purr360, stretch, meow, roll
   - Supported directions: front, frontLeft, left, backLeft, back, backRight, right, frontRight
     (Left/right directions mirror automatically!)
2. Edit manifest.json (or omit manifest.json to use automatic filename discovery!).
3. Optional: drop custom .mp3/.wav/.ogg audio clips into sounds/ (e.g. meow1.mp3, pat.wav, purr.mp3).
4. Re-zip the folder as .zip and drag-and-drop it into Cursor XII, or call:
   window.CursorXII.importAnimalZip(file)
`);

  return buildAnimalZip(manifest, {
    'README.txt': readme,
    'avatar.svg': makeSvg('Shiba', '#F2B863', 'Avatar'),
    'sprites/idle.svg': makeSvg('Shiba', '#F2B863', 'Idle'),
    'sprites/walk.svg': makeSvg('Shiba', '#F5C478', 'Walk'),
    'sprites/back.svg': makeSvg('Shiba', '#E5A650', 'Back'),
    'sprites/sit.svg': makeSvg('Shiba', '#F2B863', 'Sit'),
    'sprites/sleep.svg': makeSvg('Shiba', '#EAC086', 'Sleep'),
  });
}

export const ANIMAL_PACK_SCHEMA_INFO = {
  format: 'cursor-xii-animal',
  version: 1,
  supportedArchiveFormats: ['.zip'],
  supportedImageFormats: Object.keys(IMAGE_EXT_MIME),
  supportedAudioFormats: Object.keys(AUDIO_EXT_MIME),
  supportedClips: [...ALL_CLIP_NAMES],
  supportedDirections: [...ALL_DIRECTIONS],
  supportsZeroConfigAutoDiscovery: true,
};
