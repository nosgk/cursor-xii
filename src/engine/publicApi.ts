import type { SpeciesId } from './types';
import {
  ANIMAL_PACK_SCHEMA_INFO,
  buildAnimalZip,
  createStarterTemplateZip,
  parseAnimalJson,
  parseAnimalZip,
  type AnimalPackKind,
  type AnimalPackManifest,
  type AnimalPackParseReport,
  type ParsedAnimalPack,
} from './animalPack';
import { getAiPetCreatorPrompt, type AiPetPromptMode } from './aiPetPrompt';
import { getLocale } from '../i18n';
import { animalRegistry, type AnimalRegistrySummary } from './animalStore';
import { getAllSpeciesOrder, listAllAnimalSummaries } from './catRuntime';

export interface ImportAnimalResult {
  id: string;
  name: string;
  shortName: string;
  kind: AnimalPackKind;
  report: AnimalPackParseReport;
}

export interface CursorXIIPublicApi {
  readonly version: string;
  /** Import a custom 3D animal from a `.zip` File, Blob, ArrayBuffer, Uint8Array, or URL. */
  importAnimalZip(
    input: File | Blob | ArrayBuffer | Uint8Array | string,
    options?: { filename?: string; select?: boolean }
  ): Promise<ImportAnimalResult>;
  /** Import directly from raw AI JSON text (supports markdown ```json fences) or a manifest object. */
  importAnimalJson(
    input: string | AnimalPackManifest | Record<string, unknown>,
    options?: { filename?: string; select?: boolean }
  ): Promise<ImportAnimalResult>;
  /** Import directly from dropped/selected `.zip`, `.json`, `.glb`, `.obj` (+ `.mtl`) files without pre-zipping. */
  importAnimalFiles(
    files: File[] | FileList,
    options?: { select?: boolean }
  ): Promise<ImportAnimalResult>;
  /** Parse & validate a `.zip` 3D animal archive without registering it. */
  parseAnimalZip(data: ArrayBuffer | Uint8Array, filename?: string): ParsedAnimalPack;
  /** Parse & validate raw AI JSON / manifest object without registering it. */
  parseAnimalJson(input: string | Record<string, unknown>, filename?: string): ParsedAnimalPack;
  /** Build a `.zip` archive from a manifest and optional `.obj`/`.mtl`/`.glb`/audio file map. */
  buildAnimalZip: typeof buildAnimalZip;
  /** Export a bundled or imported custom 3D animal pack back to `.zip` bytes. */
  exportAnimalZip(id: string): Uint8Array | null;
  /** Trigger browser download of a custom 3D animal `.zip` pack. */
  downloadAnimalZip(id: string): boolean;
  /** Trigger browser download of the 3D starter `.zip` template (includes AI prompts, Blender script & .obj example). */
  downloadTemplateZip(): void;
  /** List all 25 built-in 3D pets plus any user-imported 3D packs. */
  listAnimals(): AnimalRegistrySummary[];
  /** Get metadata summary for a single animal by ID. */
  getAnimal(id: string): AnimalRegistrySummary | null;
  /** Switch the active pet by species/animal ID. */
  selectAnimal(id: SpeciesId): boolean;
  /** Remove a user-imported custom animal by ID. */
  removeAnimal(id: string): Promise<boolean>;
  /** Subscribe to animal registry updates (import / remove / sync). */
  onAnimalsChanged(listener: (animals: AnimalRegistrySummary[]) => void): () => void;
  /** Inspect the open `.zip` 3D Animal Pack v2 specification. */
  getSchemaInfo(): typeof ANIMAL_PACK_SCHEMA_INFO;
  /** Return a ready-to-copy AI creator prompt (`rig3d-json` | `blender-mesh` | `coat-quick`). */
  getAiPrompt(locale?: 'zh' | 'en', mode?: AiPetPromptMode): string;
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
    version: '2.1.0',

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

    async importAnimalJson(input, options = {}) {
      const loaded = await animalRegistry.importJson(
        input as string | Record<string, unknown>,
        options.filename
      );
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

    async importAnimalFiles(files, options = {}) {
      const loaded = await animalRegistry.importFiles(files);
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

    parseAnimalJson(input, filename) {
      return parseAnimalJson(input, { filename });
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
      triggerBytesDownload(bytes, 'cursor-xii-3d-pet-template.zip');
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

    getAiPrompt(locale?: 'zh' | 'en', mode: AiPetPromptMode = 'rig3d-json') {
      return getAiPetCreatorPrompt(locale ?? getLocale(), mode);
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
