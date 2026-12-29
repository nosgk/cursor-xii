import type { CatCoatSpec } from './catcursor/catcursor.d.ts';
import type { SoundClipName } from './audio';
import type { CompiledMesh3D } from './meshLoaders';
import {
  AnimalPackError,
  createMaliketh3DZip,
  packageLooseFilesAsAnimalZip,
  parseAnimalJson,
  parseAnimalZip,
  type AnimalPackKind,
  type AnimalPackParseReport,
  type AnimalToyBallVariant,
  type ParsedAnimalPack,
} from './animalPack';

export interface LoadedAnimalPack {
  pack: ParsedAnimalPack;
  meshes: Map<string, CompiledMesh3D[]>;
  audioFiles: Partial<Record<SoundClipName, Uint8Array>>;
  ready: boolean;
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
  packVersion?: string;
  license?: string;
  homepage?: string;
  tags?: string[];
  description?: string;
  toyBall?: AnimalToyBallVariant;
  kind: 'builtin-coat' | AnimalPackKind;
  source: 'builtin' | 'bundled' | 'imported';
  report?: AnimalPackParseReport;
  filename?: string;
}

const DB_NAME = 'cursor-xii-animals-v2';
const STORE_NAME = 'packs';
const BROADCAST_CHANNEL = 'cursor-xii:animals:v2';

type RegistryListener = () => void;

export interface NativeAnimalBridge {
  listPacks: () => Promise<StoredAnimalRecord[]>;
  savePack: (record: StoredAnimalRecord) => Promise<void>;
  deletePack: (id: string) => Promise<void>;
  subscribe?: (onUpdate: () => void) => Promise<() => void>;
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

function buildLoadedPack(parsed: ParsedAnimalPack): LoadedAnimalPack {
  const audioFiles: Partial<Record<SoundClipName, Uint8Array>> = {};
  if (parsed.manifest.audio?.clips) {
    for (const [slot, path] of Object.entries(parsed.manifest.audio.clips) as [SoundClipName, string | undefined][]) {
      if (path && parsed.files[path]) {
        audioFiles[slot] = parsed.files[path];
      }
    }
  }
  return {
    pack: parsed,
    meshes: parsed.meshes,
    audioFiles,
    ready: true,
  };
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
    // Synchronously register the bundled 3D Maliketh pet at t=0 (zero network wait, instant render!)
    this.ensureBundledMalikethSync();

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

  private ensureBundledMalikethSync(): void {
    if (this.packs.has('maliketh-black-blade')) return;
    try {
      const bytes = createMaliketh3DZip();
      const parsed = parseAnimalZip(bytes, {
        filename: 'maliketh-black-blade.zip',
        source: 'bundled',
      });
      const loaded = buildLoadedPack(parsed);
      this.packs.set(parsed.id, loaded);
      if (!this.order.includes(parsed.id)) {
        this.order.unshift(parsed.id);
      }
    } catch {
      // Fallback safely if unexpected error occurs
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
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private broadcastSync(): void {
    try {
      this.channel?.postMessage({ type: 'animals-updated', at: Date.now() });
    } catch {
      // Ignore broadcast errors
    }
  }

  has(id: string): boolean {
    return this.packs.has(id);
  }

  get(id: string): LoadedAnimalPack | undefined {
    return this.packs.get(id);
  }

  listIds(): string[] {
    return [...this.order];
  }

  listLoaded(): LoadedAnimalPack[] {
    return this.order
      .map((id) => this.packs.get(id))
      .filter((x): x is LoadedAnimalPack => Boolean(x));
  }

  exportZipBytes(id: string): Uint8Array | null {
    return this.packs.get(id)?.pack.rawZip ?? null;
  }

  async registerParsedPack(
    parsed: ParsedAnimalPack,
    options: { persist?: boolean; notify?: boolean } = {}
  ): Promise<LoadedAnimalPack> {
    const loaded = buildLoadedPack(parsed);
    this.packs.set(parsed.id, loaded);
    if (!this.order.includes(parsed.id)) {
      this.order.push(parsed.id);
    }

    if (parsed.manifest.kind === 'coat' && parsed.manifest.coat && this.coatRegistrar) {
      this.coatRegistrar(parsed.id, parsed.manifest.coat);
    }

    if (options.persist && parsed.source === 'imported') {
      const record: StoredAnimalRecord = {
        id: parsed.id,
        filename: parsed.filename || `${parsed.id}.zip`,
        bytes: parsed.rawZip,
        importedAt: Date.now(),
      };
      await idbPut(record);
      if (this.nativeBridge) {
        try {
          await this.nativeBridge.savePack(record);
        } catch {
          // Non-fatal in web mode
        }
      }
      this.broadcastSync();
    }

    if (options.notify !== false) {
      this.emitChange();
    }
    return loaded;
  }

  async importZip(
    input: File | Blob | ArrayBuffer | Uint8Array | string,
    filename?: string
  ): Promise<LoadedAnimalPack> {
    let bytes: Uint8Array;
    let resolvedName = filename;

    if (typeof input === 'string') {
      const res = await fetch(input);
      if (!res.ok) {
        throw new AnimalPackError(`无法下载动物压缩包（HTTP ${res.status}）：${input}`);
      }
      bytes = new Uint8Array(await res.arrayBuffer());
      resolvedName = resolvedName || input.split('/').pop()?.split('?')[0] || 'animal.zip';
    } else if (input instanceof Uint8Array) {
      bytes = input;
    } else if (input instanceof ArrayBuffer) {
      bytes = new Uint8Array(input);
    } else {
      bytes = new Uint8Array(await input.arrayBuffer());
      if (!resolvedName && 'name' in input && typeof input.name === 'string') {
        resolvedName = input.name;
      }
    }

    const parsed = parseAnimalZip(bytes, {
      filename: resolvedName || 'custom-3d-pet.zip',
      source: 'imported',
    });
    return this.registerParsedPack(parsed, { persist: true, notify: true });
  }

  async importJson(
    input: string | Record<string, unknown>,
    filename?: string
  ): Promise<LoadedAnimalPack> {
    const parsed = parseAnimalJson(input, {
      filename: filename || 'ai-custom-pet.zip',
      source: 'imported',
    });
    return this.registerParsedPack(parsed, { persist: true, notify: true });
  }

  async importFiles(files: File[] | FileList): Promise<LoadedAnimalPack> {
    const list = Array.from(files);
    if (list.length === 0) {
      throw new AnimalPackError('未选择任何可导入文件。');
    }
    const items = await Promise.all(
      list.map(async (f) => ({
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
      }))
    );
    const { zipBytes, filename } = packageLooseFilesAsAnimalZip(items);
    const parsed = parseAnimalZip(zipBytes, {
      filename,
      source: 'imported',
    });
    return this.registerParsedPack(parsed, { persist: true, notify: true });
  }

  async remove(id: string): Promise<boolean> {
    const existing = this.packs.get(id);
    if (!existing || existing.pack.source === 'bundled') return false;
    this.packs.delete(id);
    this.order = this.order.filter((k) => k !== id);

    await idbDelete(id);
    if (this.nativeBridge) {
      try {
        await this.nativeBridge.deletePack(id);
      } catch {
        // Ignore native delete error
      }
    }
    this.broadcastSync();
    this.emitChange();
    return true;
  }

  async reloadPersisted(): Promise<void> {
    const records: StoredAnimalRecord[] = [];
    if (this.nativeBridge) {
      try {
        const nativeList = await this.nativeBridge.listPacks();
        records.push(...nativeList);
      } catch {
        // Fall back to IndexedDB
      }
    }
    const idbList = await idbGetAll();
    const seen = new Set(records.map((r) => r.id));
    for (const r of idbList) {
      if (!seen.has(r.id)) records.push(r);
    }

    const keepImportedIds = new Set<string>();
    for (const rec of records) {
      try {
        const parsed = parseAnimalZip(rec.bytes, {
          filename: rec.filename,
          source: 'imported',
        });
        // Built-in bundled Maliketh always comes from the current app bundle so stale cached copies never mask updates
        if (parsed.id === 'maliketh-black-blade') continue;
        keepImportedIds.add(parsed.id);
        await this.registerParsedPack(parsed, { persist: false, notify: false });
      } catch {
        // Skip incompatible legacy v1 2D-sprite packs safely without crashing
      }
    }

    // Remove imported items deleted in another tab/window
    for (const [id, loaded] of [...this.packs.entries()]) {
      if (loaded.pack.source === 'imported' && !keepImportedIds.has(id)) {
        this.packs.delete(id);
        this.order = this.order.filter((k) => k !== id);
      }
    }

    this.ensureBundledMalikethSync();
    this.emitChange();
  }

  async hydrate(): Promise<void> {
    this.ensureBundledMalikethSync();
    if (this.hydrated) return;
    this.hydrated = true;
    await this.reloadPersisted();
  }

  clearImportedForTest(): void {
    for (const [id, loaded] of [...this.packs.entries()]) {
      if (loaded.pack.source === 'imported') {
        this.packs.delete(id);
        this.order = this.order.filter((k) => k !== id);
      }
    }
    this.ensureBundledMalikethSync();
  }
}

export const animalRegistry = new CustomAnimalRegistry();
