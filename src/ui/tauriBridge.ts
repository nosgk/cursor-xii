import { DEFAULT_PET_CONFIG, type GlobalInputEvent, type PetConfig } from '../engine/types';
import { normalizeSpeciesId } from '../engine/catRuntime';
import type { NativeAnimalBridge, StoredAnimalRecord } from '../engine/animalStore';

const STORAGE_KEY = 'cursor-xii:config:v1';

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function normalizeConfig(parsed: Partial<PetConfig>): PetConfig {
  const rawDiameter =
    typeof parsed.dotDiameter === 'number' && Number.isFinite(parsed.dotDiameter)
      ? Math.round(parsed.dotDiameter)
      : DEFAULT_PET_CONFIG.dotDiameter;
  const dotDiameter = Math.min(8, Math.max(4, rawDiameter));
  const rawOpacity =
    typeof parsed.opacity === 'number' && Number.isFinite(parsed.opacity)
      ? parsed.opacity
      : DEFAULT_PET_CONFIG.opacity;
  const opacity = Math.min(1, Math.max(0.25, rawOpacity));
  const rawSleep =
    typeof parsed.idleSleepSec === 'number' && Number.isFinite(parsed.idleSleepSec)
      ? parsed.idleSleepSec
      : DEFAULT_PET_CONFIG.idleSleepSec;
  const idleSleepSec = Math.min(60, Math.max(1.5, rawSleep));

  // Keep pointerStyle and legacy hideSystemCursor cleanly synchronized
  let pointerStyle = parsed.pointerStyle;
  if (pointerStyle !== 'system' && pointerStyle !== 'dot' && pointerStyle !== 'laser') {
    pointerStyle = parsed.hideSystemCursor ? 'dot' : 'system';
  }
  const hideSystemCursor =
    typeof parsed.hideSystemCursor === 'boolean'
      ? parsed.pointerStyle
        ? pointerStyle !== 'system'
        : parsed.hideSystemCursor
      : pointerStyle !== 'system';
  if (!parsed.pointerStyle && hideSystemCursor && pointerStyle === 'system') {
    pointerStyle = 'dot';
  }

  return {
    ...DEFAULT_PET_CONFIG,
    ...parsed,
    species: normalizeSpeciesId(parsed.species, true),
    opacity,
    idleSleepSec,
    pointerStyle,
    hideSystemCursor,
    pointerGap:
      typeof parsed.pointerGap === 'number' && Number.isFinite(parsed.pointerGap)
        ? parsed.pointerGap
        : DEFAULT_PET_CONFIG.pointerGap,
    dotDiameter,
    pointerFeedback:
      typeof parsed.pointerFeedback === 'boolean'
        ? parsed.pointerFeedback
        : DEFAULT_PET_CONFIG.pointerFeedback,
    hidePointerOnIdle:
      typeof parsed.hidePointerOnIdle === 'boolean'
        ? parsed.hidePointerOnIdle
        : DEFAULT_PET_CONFIG.hidePointerOnIdle,
    keepControlsClear:
      typeof parsed.keepControlsClear === 'boolean'
        ? parsed.keepControlsClear
        : DEFAULT_PET_CONFIG.keepControlsClear,
    lowPowerMode:
      typeof parsed.lowPowerMode === 'boolean'
        ? parsed.lowPowerMode
        : DEFAULT_PET_CONFIG.lowPowerMode,
    dragYarn:
      typeof parsed.dragYarn === 'boolean'
        ? parsed.dragYarn
        : DEFAULT_PET_CONFIG.dragYarn,
    idleGrooming:
      typeof parsed.idleGrooming === 'boolean'
        ? parsed.idleGrooming
        : DEFAULT_PET_CONFIG.idleGrooming,
    speechlessReaction:
      typeof parsed.speechlessReaction === 'boolean'
        ? parsed.speechlessReaction
        : DEFAULT_PET_CONFIG.speechlessReaction,
    customColors: {
      ...DEFAULT_PET_CONFIG.customColors,
      ...(parsed.customColors ?? {}),
    },
  };
}

export function loadLocalConfig(): PetConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeConfig({});
    const parsed = JSON.parse(raw) as Partial<PetConfig>;
    return normalizeConfig(parsed);
  } catch {
    return normalizeConfig({});
  }
}

export function saveLocalConfig(cfg: PetConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore quota/sandbox errors
  }
}

export async function fetchNativeConfig(): Promise<PetConfig | null> {
  if (!isTauriEnv()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<PetConfig>('get_config');
    return normalizeConfig(raw);
  } catch {
    return null;
  }
}

export async function pushNativeConfig(cfg: PetConfig): Promise<void> {
  saveLocalConfig(cfg);
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('update_config', { config: cfg });
  } catch (err) {
    console.warn('[tauriBridge] update_config failed:', err);
  }
}

export async function triggerNativePauseToggle(): Promise<boolean | null> {
  if (!isTauriEnv()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('toggle_pause');
  } catch {
    return null;
  }
}

export async function pushIdleCursorHidden(hidden: boolean): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_idle_cursor_hidden', { hidden });
  } catch {
    // Ignore if command unavailable
  }
}

export async function pushOverlayStatus(status: 'active' | 'sleeping' | 'paused'): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_overlay_status', { status });
  } catch {
    // Ignore if command unavailable
  }
}

export interface NativeRuntimeStatus {
  elevated: boolean;
  elevatedForeground: boolean;
  remoteSession: boolean;
}

export async function fetchRuntimeStatus(): Promise<NativeRuntimeStatus | null> {
  if (!isTauriEnv()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<NativeRuntimeStatus>('get_runtime_status');
  } catch {
    return null;
  }
}

export async function triggerRelaunchAsAdmin(): Promise<boolean> {
  if (!isTauriEnv()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('relaunch_as_admin');
    return true;
  } catch (err) {
    console.warn('[tauriBridge] relaunch_as_admin failed:', err);
    return false;
  }
}

export async function subscribeNativeConfig(
  onConfig: (cfg: PetConfig) => void
): Promise<() => void> {
  if (!isTauriEnv()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<PetConfig>('pet://config', (ev) => {
      onConfig(normalizeConfig(ev.payload));
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

export async function subscribeGlobalInput(
  onInput: (ev: GlobalInputEvent) => void
): Promise<() => void> {
  if (!isTauriEnv()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<GlobalInputEvent>('pet://input', (ev) => {
      onInput(ev.payload);
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

export interface OverlayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
}

export async function fetchOverlayBounds(): Promise<OverlayBounds | null> {
  if (!isTauriEnv()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<OverlayBounds>('get_overlay_bounds');
  } catch {
    return null;
  }
}

interface NativeAnimalPackDto {
  id: string;
  filename: string;
  base64: string;
  importedAt: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Native Tauri bridge for persisting & syncing custom `.zip` animal packs
 * across the Control Center (`main`) and Windows 11 Overlay (`overlay`) windows.
 */
export function createTauriAnimalBridge(): NativeAnimalBridge | null {
  if (!isTauriEnv()) return null;
  return {
    async listPacks(): Promise<StoredAnimalRecord[]> {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const rows = await invoke<NativeAnimalPackDto[]>('list_animal_packs');
        return rows.map((r) => ({
          id: r.id,
          filename: r.filename,
          bytes: base64ToBytes(r.base64),
          importedAt: r.importedAt,
        }));
      } catch {
        return [];
      }
    },
    async savePack(record: StoredAnimalRecord): Promise<void> {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('import_animal_pack', {
          id: record.id,
          filename: record.filename,
          base64: bytesToBase64(record.bytes),
        });
      } catch (err) {
        console.warn('[tauriBridge] import_animal_pack failed:', err);
      }
    },
    async deletePack(id: string): Promise<void> {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('delete_animal_pack', { id });
      } catch (err) {
        console.warn('[tauriBridge] delete_animal_pack failed:', err);
      }
    },
    async subscribe(onUpdate: () => void): Promise<() => void> {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        return await listen('pet://animals', () => {
          onUpdate();
        });
      } catch {
        return () => {};
      }
    },
  };
}
