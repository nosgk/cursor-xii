import type { SpeciesId } from './types';
import {
  ANIMAL_PACK_SCHEMA_INFO,
  buildAnimalZip,
  createStarterTemplateZip,
  parseAnimalZip,
  type AnimalPackParseReport,
  type ParsedAnimalPack,
} from './animalPack';
import {
  animalRegistry,
  type AnimalRegistrySummary,
} from './animalStore';
import {
  getAllSpeciesOrder,
  listAllAnimalSummaries,
} from './catRuntime';

export interface ImportAnimalResult {
  id: string;
  name: string;
  shortName: string;
  kind: 'sprite' | 'coat';
  report: AnimalPackParseReport;
}

export interface CursorXIIPublicApi {
  readonly version: string;
  /** Import a custom animal from a `.zip` File, Blob, ArrayBuffer, Uint8Array, or URL. */
  importAnimalZip(
    input: File | Blob | ArrayBuffer | Uint8Array | string,
    options?: { filename?: string; select?: boolean }
  ): Promise<ImportAnimalResult>;
  /** Parse & validate a `.zip` animal archive without registering it. */
  parseAnimalZip(data: ArrayBuffer | Uint8Array, filename?: string): ParsedAnimalPack;
  /** Build a `.zip` archive from a manifest and file map. */
  buildAnimalZip: typeof buildAnimalZip;
  /** Export a bundled or imported custom animal pack back to `.zip` bytes. */
  exportAnimalZip(id: string): Uint8Array | null;
  /** Trigger browser download of a custom animal `.zip` pack. */
  downloadAnimalZip(id: string): boolean;
  /** Trigger browser download of a starter `.zip` template for creating custom animals. */
  downloadTemplateZip(): void;
  /** List all built-in, bundled, and imported animals. */
  listAnimals(): AnimalRegistrySummary[];
  /** Get metadata summary for a single animal by ID. */
  getAnimal(id: string): AnimalRegistrySummary | null;
  /** Switch the active pet by species/animal ID. */
  selectAnimal(id: SpeciesId): boolean;
  /** Remove a user-imported custom animal by ID. */
  removeAnimal(id: string): Promise<boolean>;
  /** Subscribe to animal registry updates (import / remove / sync). */
  onAnimalsChanged(listener: (animals: AnimalRegistrySummary[]) => void): () => void;
  /** Inspect the open `.zip` Animal Pack v1 specification. */
  getSchemaInfo(): typeof ANIMAL_PACK_SCHEMA_INFO;
}

function triggerBytesDownload(bytes: Uint8Array, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.zip') ? filename : `${filename}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function createCursorXIIPublicApi(hooks: {
  onSelectSpecies: (id: SpeciesId) => void;
  onAfterRemove?: (removedId: string) => void;
}): CursorXIIPublicApi {
  const api: CursorXIIPublicApi = {
    version: '1.1.0',

    async importAnimalZip(input, options = {}) {
      const loaded = await animalRegistry.importZip(input, options.filename);
      if (options.select !== false) {
        hooks.onSelectSpecies(loaded.pack.id);
      }
      return {
        id: loaded.pack.id,
        name: loaded.pack.manifest.name,
        shortName: loaded.pack.manifest.shortName,
        kind: loaded.pack.manifest.kind,
        report: loaded.pack.report,
      };
    },

    parseAnimalZip(data, filename) {
      return parseAnimalZip(data, { filename });
    },

    buildAnimalZip,

    exportAnimalZip(id) {
      return animalRegistry.exportZipBytes(id);
    },

    downloadAnimalZip(id) {
      const loaded = animalRegistry.get(id);
      if (!loaded) return false;
      triggerBytesDownload(loaded.pack.rawZip, loaded.pack.filename || `${id}.zip`);
      return true;
    },

    downloadTemplateZip() {
      const bytes = createStarterTemplateZip();
      triggerBytesDownload(bytes, 'cursor-xii-animal-template.zip');
    },

    listAnimals() {
      return listAllAnimalSummaries();
    },

    getAnimal(id) {
      return listAllAnimalSummaries().find((a) => a.id === id) ?? null;
    },

    selectAnimal(id) {
      const valid = getAllSpeciesOrder();
      if (!valid.includes(id)) return false;
      hooks.onSelectSpecies(id);
      return true;
    },

    async removeAnimal(id) {
      const removed = await animalRegistry.remove(id);
      if (removed && hooks.onAfterRemove) {
        hooks.onAfterRemove(id);
      }
      return removed;
    },

    onAnimalsChanged(listener) {
      return animalRegistry.onChange(() => {
        listener(listAllAnimalSummaries());
      });
    },

    getSchemaInfo() {
      return ANIMAL_PACK_SCHEMA_INFO;
    },
  };

  if (typeof window !== 'undefined') {
    (window as unknown as { CursorXII?: CursorXIIPublicApi }).CursorXII = api;
  }

  return api;
}

declare global {
  interface Window {
    CursorXII?: CursorXIIPublicApi;
  }
}
