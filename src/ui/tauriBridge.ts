import { DEFAULT_PET_CONFIG, type GlobalInputEvent, type PetConfig } from '../engine/types';

const STORAGE_KEY = 'cursor-xii:config:v1';

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function loadLocalConfig(): PetConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PET_CONFIG, customColors: { ...DEFAULT_PET_CONFIG.customColors } };
    const parsed = JSON.parse(raw) as Partial<PetConfig>;
    return {
      ...DEFAULT_PET_CONFIG,
      ...parsed,
      customColors: {
        ...DEFAULT_PET_CONFIG.customColors,
        ...(parsed.customColors ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_PET_CONFIG, customColors: { ...DEFAULT_PET_CONFIG.customColors } };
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
    return await invoke<PetConfig>('get_config');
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

export async function subscribeNativeConfig(
  onConfig: (cfg: PetConfig) => void
): Promise<() => void> {
  if (!isTauriEnv()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<PetConfig>('pet://config', (ev) => {
      onConfig(ev.payload);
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
