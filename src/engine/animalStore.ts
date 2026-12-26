import type { CatCoatSpec } from './catcursor/catcursor.d.ts';
import type { SoundClipName } from './audio';
import {
  AnimalPackError,
  parseAnimalZip,
  type AnimalPackManifest,
  type AnimalPackParseReport,
  type ParsedAnimalPack,
} from './animalPack';

export interface LoadedSpriteAsset {
  path: string;
  image: HTMLImageElement;
  outlined: HTMLCanvasElement | null;
  width: number;
  height: number;
}

export interface LoadedAnimalPack {
  pack: ParsedAnimalPack;
  sprites: Map<string, LoadedSpriteAsset>;
  avatar: LoadedSpriteAsset | null;
  weapon: LoadedSpriteAsset | null;
  audioFiles: Partial<Record<SoundClipName, Uint8Array>>;
  ready: boolean;
  objectUrls: string[];
}

export interface StoredAnimalRecord {
  id: string;
  filename: string;
  bytes: Uint8Array;
  importedAt: number;
}

export interface AnimalRegistrySummary {
  id: string;
  name: string;
  shortName: string;
  author?: string;
  description?: string;
  kind: 'builtin-coat' | 'sprite' | 'coat';
  source: 'builtin' | 'bundled' | 'imported';
  report?: AnimalPackParseReport;
  filename?: string;
}

const DB_NAME = 'cursor-xii-animals-v1';
const STORE_NAME = 'packs';
const BROADCAST_CHANNEL = 'cursor-xii:animals:v1';

type RegistryListener = () => void;

export interface NativeAnimalBridge {
  listPacks: () => Promise<StoredAnimalRecord[]>;
  savePack: (record: StoredAnimalRecord) => Promise<void>;
  deletePack: (id: string) => Promise<void>;
  subscribe?: (onUpdate: () => void) => Promise<() => void>;
}

function createOutlinedCanvas(
  img: HTMLImageElement,
  outlineColor: string
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;

  const pad = Math.max(4, Math.round(Math.max(w, h) * 0.022));
  const out = document.createElement('canvas');
  out.width = w + pad * 2;
  out.height = h + pad * 2;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  // Build tinted solid silhouette once
  const sil = document.createElement('canvas');
  sil.width = w;
  sil.height = h;
  const sctx = sil.getContext('2d');
  if (!sctx) return null;
  sctx.drawImage(img, 0, 0, w, h);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = outlineColor;
  sctx.fillRect(0, 0, w, h);

  // Stamp smooth circular halo around perimeter
  const steps = 16;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ctx.drawImage(sil, pad + Math.cos(a) * pad, pad + Math.sin(a) * pad);
  }
  // Inner ring to avoid any micro-gap on sharp corners
  const inner = pad * 0.55;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.drawImage(sil, pad + Math.cos(a) * inner, pad + Math.sin(a) * inner);
  }
  ctx.drawImage(img, pad, pad, w, h);
  return out;
}

function decodeImageBytes(bytes: Uint8Array, mime: string): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
      reject(new Error('Image decoding is unavailable in non-browser environment'));
      return;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image asset'));
    };
    img.src = url;
  });
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetAll(): Promise<StoredAnimalRecord[]> {
  const db = await openIdb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as Array<Record<string, unknown>>;
        resolve(
          rows
            .filter((r) => typeof r.id === 'string' && r.bytes)
            .map((r) => ({
              id: r.id as string,
              filename: typeof r.filename === 'string' ? r.filename : `${r.id}.zip`,
              bytes: r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes as ArrayBuffer),
              importedAt: typeof r.importedAt === 'number' ? r.importedAt : Date.now(),
            }))
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPut(record: StoredAnimalRecord): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(id: string): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

class CustomAnimalRegistry {
  private packs = new Map<string, LoadedAnimalPack>();
  private order: string[] = [];
  private listeners = new Set<RegistryListener>();
  private coatRegistrar: ((id: string, spec: CatCoatSpec) => void) | null = null;
  private nativeBridge: NativeAnimalBridge | null = null;
  private channel: BroadcastChannel | null = null;
  private hydrated = false;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(BROADCAST_CHANNEL);
        this.channel.onmessage = () => {
          void this.reloadPersisted();
        };
      } catch {
        this.channel = null;
      }
    }
  }

  setCoatRegistrar(fn: (id: string, spec: CatCoatSpec) => void): void {
    this.coatRegistrar = fn;
    for (const loaded of this.packs.values()) {
      if (loaded.pack.manifest.kind === 'coat' && loaded.pack.manifest.coat) {
        fn(loaded.pack.id, loaded.pack.manifest.coat);
      }
    }
  }

  setNativeBridge(bridge: NativeAnimalBridge): void {
    this.nativeBridge = bridge;
    if (bridge.subscribe) {
      void bridge.subscribe(() => {
        void this.reloadPersisted();
      });
    }
  }

  onChange(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (err) {
        console.warn('[AnimalRegistry] listener error:', err);
      }
    }
  }

  private notifyPeers(): void {
    try {
      this.channel?.postMessage({ type: 'updated', at: Date.now() });
    } catch {
      // Ignore
    }
  }

  listIds(): string[] {
    return [...this.order];
  }

  get(id: string): LoadedAnimalPack | undefined {
    return this.packs.get(id);
  }

  has(id: string): boolean {
    return this.packs.has(id);
  }

  listLoaded(): LoadedAnimalPack[] {
    return this.order.map((id) => this.packs.get(id)!).filter(Boolean);
  }

  private collectReferencedImages(manifest: AnimalPackManifest): Set<string> {
    const paths = new Set<string>();
    if (manifest.avatar) paths.add(manifest.avatar);
    if (manifest.props?.weapon) paths.add(manifest.props.weapon);
    if (manifest.views) {
      for (const v of Object.values(manifest.views)) {
        if (!v) continue;
        for (const f of v.frames) paths.add(f);
        if (v.sheet?.file) paths.add(v.sheet.file);
      }
    }
    if (manifest.clips) {
      for (const c of Object.values(manifest.clips)) {
        if (!c) continue;
        for (const v of Object.values(c.views)) {
          if (!v) continue;
          for (const f of v.frames) paths.add(f);
          if (v.sheet?.file) paths.add(v.sheet.file);
        }
      }
    }
    return paths;
  }

  async registerParsedPack(
    pack: ParsedAnimalPack,
    options: { persist?: boolean; notifyPeers?: boolean } = {}
  ): Promise<LoadedAnimalPack> {
    // Dispose previous URLs if replacing an existing pack with the same ID
    const prev = this.packs.get(pack.id);
    if (prev) {
      for (const u of prev.objectUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore
        }
      }
    }

    const audioFiles: Partial<Record<SoundClipName, Uint8Array>> = {};
    if (pack.manifest.audio?.clips) {
      for (const [k, path] of Object.entries(pack.manifest.audio.clips) as [SoundClipName, string][]) {
        if (path && pack.files[path]) {
          audioFiles[k] = pack.files[path];
        }
      }
    }

    const loaded: LoadedAnimalPack = {
      pack,
      sprites: new Map(),
      avatar: null,
      weapon: null,
      audioFiles,
      ready: false,
      objectUrls: [],
    };

    if (pack.manifest.kind === 'coat' && pack.manifest.coat && this.coatRegistrar) {
      this.coatRegistrar(pack.id, pack.manifest.coat);
    }

    // Decode referenced images in parallel when running in browser
    const imagePaths = [...this.collectReferencedImages(pack.manifest)].filter((p) => Boolean(pack.files[p]));
    const useOutline = pack.manifest.stickerOutline !== false;
    const outlineColor = pack.manifest.outlineColor || '#F6F6F3';

    if (typeof Image !== 'undefined' && imagePaths.length > 0) {
      await Promise.all(
        imagePaths.map(async (path) => {
          try {
            const bytes = pack.files[path];
            const mime = pack.mimeTypes[path] || 'image/png';
            const { img, url } = await decodeImageBytes(bytes, mime);
            loaded.objectUrls.push(url);
            const outlined =
              useOutline && path !== pack.manifest.avatar
                ? createOutlinedCanvas(img, outlineColor)
                : null;
            loaded.sprites.set(path, {
              path,
              image: img,
              outlined,
              width: img.naturalWidth || img.width,
              height: img.naturalHeight || img.height,
            });
          } catch (err) {
            console.warn(`[AnimalRegistry] failed to decode sprite ${path}:`, err);
          }
        })
      );
    }

    if (pack.manifest.avatar) {
      loaded.avatar = loaded.sprites.get(pack.manifest.avatar) ?? null;
    }
    if (!loaded.avatar && loaded.sprites.size > 0) {
      loaded.avatar = loaded.sprites.values().next().value ?? null;
    }
    if (pack.manifest.props?.weapon) {
      loaded.weapon = loaded.sprites.get(pack.manifest.props.weapon) ?? null;
    }
    loaded.ready = true;

    this.packs.set(pack.id, loaded);
    if (!this.order.includes(pack.id)) {
      // Keep bundled packs before user-imported packs
      if (pack.source === 'bundled') {
        const firstImportedIdx = this.order.findIndex(
          (existingId) => this.packs.get(existingId)?.pack.source === 'imported'
        );
        if (firstImportedIdx >= 0) {
          this.order.splice(firstImportedIdx, 0, pack.id);
        } else {
          this.order.push(pack.id);
        }
      } else {
        this.order.push(pack.id);
      }
    }

    if (options.persist && pack.source === 'imported') {
      const record: StoredAnimalRecord = {
        id: pack.id,
        filename: pack.filename,
        bytes: pack.rawZip,
        importedAt: Date.now(),
      };
      await idbPut(record);
      if (this.nativeBridge) {
        await this.nativeBridge.savePack(record);
      }
    }

    this.emitChange();
    if (options.notifyPeers) {
      this.notifyPeers();
    }
    return loaded;
  }

  async importZip(
    input: File | Blob | ArrayBuffer | Uint8Array | string,
    filename?: string
  ): Promise<LoadedAnimalPack> {
    let bytes: Uint8Array;
    let resolvedName = filename || 'custom-animal.zip';

    if (typeof input === 'string') {
      const res = await fetch(input);
      if (!res.ok) {
        throw new AnimalPackError(`无法下载压缩包 (${res.status} ${res.statusText}): ${input}`);
      }
      bytes = new Uint8Array(await res.arrayBuffer());
      if (!filename) {
        resolvedName = input.split('/').pop()?.split('?')[0] || resolvedName;
      }
    } else if (typeof File !== 'undefined' && input instanceof File) {
      bytes = new Uint8Array(await input.arrayBuffer());
      resolvedName = filename || input.name || resolvedName;
    } else if (typeof Blob !== 'undefined' && input instanceof Blob) {
      bytes = new Uint8Array(await input.arrayBuffer());
    } else if (input instanceof Uint8Array) {
      bytes = input;
    } else if (input instanceof ArrayBuffer) {
      bytes = new Uint8Array(input);
    } else {
      throw new AnimalPackError('不支持的输入类型，请提供 .zip 文件、Blob、ArrayBuffer、Uint8Array 或 URL。');
    }

    const parsed = parseAnimalZip(bytes, { filename: resolvedName, source: 'imported' });
    return this.registerParsedPack(parsed, { persist: true, notifyPeers: true });
  }

  async loadBundledZipUrl(url: string, filename?: string): Promise<LoadedAnimalPack | null> {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const bytes = new Uint8Array(await res.arrayBuffer());
      const parsed = parseAnimalZip(bytes, {
        filename: filename || url.split('/').pop() || 'bundled-animal.zip',
        source: 'bundled',
      });
      return await this.registerParsedPack(parsed, { persist: false, notifyPeers: false });
    } catch (err) {
      console.warn(`[AnimalRegistry] failed to load bundled pack ${url}:`, err);
      return null;
    }
  }

  async remove(id: string): Promise<boolean> {
    const existing = this.packs.get(id);
    if (!existing || existing.pack.source === 'bundled') {
      return false;
    }
    for (const u of existing.objectUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // Ignore
      }
    }
    this.packs.delete(id);
    this.order = this.order.filter((k) => k !== id);
    await idbDelete(id);
    if (this.nativeBridge) {
      await this.nativeBridge.deletePack(id);
    }
    this.emitChange();
    this.notifyPeers();
    return true;
  }

  exportZipBytes(id: string): Uint8Array | null {
    const loaded = this.packs.get(id);
    return loaded ? loaded.pack.rawZip : null;
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;

    // 1. Load bundled featured animal pack (Elden Ring Maliketh the Black Blade!)
    const base =
      (typeof import.meta !== 'undefined' &&
        (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL) ||
      './';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    if (typeof fetch !== 'undefined') {
      await this.loadBundledZipUrl(
        `${normalizedBase}animals/maliketh-black-blade.zip`,
        'maliketh-black-blade.zip'
      );
    }

    // 2. Load user-imported persisted packs from IndexedDB + Tauri disk
    await this.reloadPersisted();
  }

  async reloadPersisted(): Promise<void> {
    const merged = new Map<string, StoredAnimalRecord>();
    const localRows = await idbGetAll();
    for (const r of localRows) merged.set(r.id, r);

    if (this.nativeBridge) {
      try {
        const nativeRows = await this.nativeBridge.listPacks();
        for (const r of nativeRows) merged.set(r.id, r);
      } catch {
        // Ignore native read errors
      }
    }

    // Remove imported packs that were deleted in another window
    for (const [id, loaded] of [...this.packs.entries()]) {
      if (loaded.pack.source === 'imported' && !merged.has(id)) {
        for (const u of loaded.objectUrls) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            // Ignore
          }
        }
        this.packs.delete(id);
        this.order = this.order.filter((k) => k !== id);
      }
    }

    for (const rec of merged.values()) {
      const existing = this.packs.get(rec.id);
      if (existing && existing.pack.rawZip.byteLength === rec.bytes.byteLength) {
        continue;
      }
      try {
        const parsed = parseAnimalZip(rec.bytes, {
          filename: rec.filename,
          source: 'imported',
        });
        await this.registerParsedPack(parsed, { persist: false, notifyPeers: false });
      } catch (err) {
        console.warn(`[AnimalRegistry] failed to restore persisted pack ${rec.id}:`, err);
      }
    }
    this.emitChange();
  }

  /** Used in tests to reset imported packs cleanly. */
  clearImportedForTest(): void {
    for (const [id, loaded] of [...this.packs.entries()]) {
      if (loaded.pack.source === 'imported') {
        this.packs.delete(id);
        this.order = this.order.filter((k) => k !== id);
      }
    }
    this.emitChange();
  }
}

export const animalRegistry = new CustomAnimalRegistry();
