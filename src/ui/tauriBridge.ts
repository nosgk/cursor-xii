import {
  DEFAULT_PET_CONFIG,
  HOTKEY_ACTIONS,
  type GlobalInputEvent,
  type HotkeyActionId,
  type PetConfig,
  type PointerStyle,
} from '../engine/types';
import { normalizeSpeciesId } from '../engine/catRuntime';
import type { NativeAnimalBridge, StoredAnimalRecord } from '../engine/animalStore';

const STORAGE_KEY = 'cursor-xii:config:v1';
const VALID_POINTER_STYLES: ReadonlySet<PointerStyle> = new Set([
  'system',
  'dot',
  'laser',
  'paw',
  'fish',
]);
const HEX_RE = /^#[0-9a-f]{6}$/i;
const VALID_ACTION_SET: ReadonlySet<string> = new Set(HOTKEY_ACTIONS);

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function cleanHex(v: unknown): string | null {
  return typeof v === 'string' && HEX_RE.test(v.trim()) ? v.trim() : null;
}

export function isReservedCombo(combo: string): boolean {
  return /^(?:(?:Ctrl|Control|Meta|Win)\+(?:Key)?[ACVXZQW]|Alt\+F4)$/i.test(combo.trim());
}

export function normalizeConfig(parsed: Partial<PetConfig>): PetConfig {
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
  const outlineWidth =
    typeof parsed.outlineWidth === 'number' && Number.isFinite(parsed.outlineWidth)
      ? Math.min(6.2, Math.max(0, parsed.outlineWidth))
      : DEFAULT_PET_CONFIG.outlineWidth;
  const pointerScale =
    typeof parsed.pointerScale === 'number' && Number.isFinite(parsed.pointerScale)
      ? Math.min(1.5, Math.max(0.7, parsed.pointerScale))
      : DEFAULT_PET_CONFIG.pointerScale;

  let pointerStyle: PointerStyle =
    typeof parsed.pointerStyle === 'string' &&
    VALID_POINTER_STYLES.has(parsed.pointerStyle as PointerStyle)
      ? (parsed.pointerStyle as PointerStyle)
      : parsed.hideSystemCursor
        ? 'dot'
        : 'system';

  const hideSystemCursor =
    typeof parsed.hideSystemCursor === 'boolean'
      ? parsed.pointerStyle
        ? pointerStyle !== 'system'
        : parsed.hideSystemCursor
      : pointerStyle !== 'system';
  if (!parsed.pointerStyle && hideSystemCursor && pointerStyle === 'system') {
    pointerStyle = 'dot';
  }

  const rawActions = parsed.actionHotkeys;
  const actionHotkeys: Partial<Record<HotkeyActionId, string>> = {};
  if (rawActions && typeof rawActions === 'object') {
    const seen = new Set<string>();
    for (const id of HOTKEY_ACTIONS) {
      const val = rawActions[id];
      if (
        typeof val === 'string' &&
        val.trim().length > 0 &&
        val.trim().length <= 48 &&
        !isReservedCombo(val) &&
        !seen.has(val.trim())
      ) {
        actionHotkeys[id] = val.trim();
        seen.add(val.trim());
      }
    }
  }

  const disabledActions: HotkeyActionId[] = [];
  if (Array.isArray(parsed.disabledActions)) {
    for (const item of parsed.disabledActions) {
      if (
        typeof item === 'string' &&
        VALID_ACTION_SET.has(item) &&
        !disabledActions.includes(item as HotkeyActionId)
      ) {
        disabledActions.push(item as HotkeyActionId);
      }
    }
  }

  const toggleHotkey =
    typeof parsed.toggleHotkey === 'string'
      ? parsed.toggleHotkey.trim().slice(0, 48)
      : DEFAULT_PET_CONFIG.toggleHotkey;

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
        ? Math.min(60, Math.max(0, parsed.pointerGap))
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
    hideOnScreenshot:
      typeof parsed.hideOnScreenshot === 'boolean'
        ? parsed.hideOnScreenshot
        : DEFAULT_PET_CONFIG.hideOnScreenshot,
    panelCursorComposite:
      typeof parsed.panelCursorComposite === 'boolean'
        ? parsed.panelCursorComposite
        : DEFAULT_PET_CONFIG.panelCursorComposite,
    renderLook: parsed.renderLook === 'flat' ? 'flat' : 'lit',
    outlineWidth,
    stripesEnabled:
      typeof parsed.stripesEnabled === 'boolean' ? parsed.stripesEnabled : null,
    stripeColor: cleanHex(parsed.stripeColor),
    pointerColor: cleanHex(parsed.pointerColor),
    pointerScale,
    keepOnTextCursor:
      typeof parsed.keepOnTextCursor === 'boolean'
        ? parsed.keepOnTextCursor
        : DEFAULT_PET_CONFIG.keepOnTextCursor,
    pounceCatchup:
      typeof parsed.pounceCatchup === 'boolean'
        ? parsed.pounceCatchup
        : DEFAULT_PET_CONFIG.pounceCatchup,
    toggleHotkey,
    globalShortcutsEnabled:
      typeof parsed.globalShortcutsEnabled === 'boolean'
        ? parsed.globalShortcutsEnabled
        : DEFAULT_PET_CONFIG.globalShortcutsEnabled,
    actionHotkeys,
    disabledActions,
    middleMenuEnabled:
      typeof parsed.middleMenuEnabled === 'boolean'
        ? parsed.middleMenuEnabled
        : DEFAULT_PET_CONFIG.middleMenuEnabled,
    customColors: {
      ...DEFAULT_PET_CONFIG.customColors,
      ...(parsed.customColors ?? {}),
    },
  };
}

/** Exports the active configuration as a clean portable JSON profile (P2-3). */
export function exportConfigProfileJson(cfg: PetConfig): string {
  return JSON.stringify(
    {
      format: 'cursor-xii-profile',
      version: 2,
      exportedAt: new Date().toISOString(),
      settings: normalizeConfig(cfg),
    },
    null,
    2
  );
}

/** Validates and normalizes an imported JSON settings profile (P2-3). */
export function parseImportedProfileJson(raw: string): { ok: true; config: PetConfig } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as { settings?: Partial<PetConfig> } & Partial<PetConfig>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Invalid JSON profile' };
    }
    const settings =
      parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)
        ? parsed.settings
        : parsed;
    return { ok: true, config: normalizeConfig(settings) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to parse JSON' };
  }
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

export async function pushMainStageState(
  stageActive: boolean,
  pointerInside?: boolean
): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_main_stage_state', {
      stageActive,
      pointerInside: pointerInside ?? null,
    });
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

export async function pushPanelPetBitmap(rgba: Uint8Array, sizePct: number): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_panel_pet_bitmap', {
      rgba: Array.from(rgba),
      sizePct: Math.min(180, Math.max(40, Math.round(sizePct))),
    });
  } catch {
    // Ignore if unavailable
  }
}

export interface HotkeyConflictReport {
  failedToggle: boolean;
  failedActions: string[];
}

export async function pushHotkeyRecording(recording: boolean): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_hotkey_recording', { recording });
  } catch {
    // Ignore
  }
}

export async function fetchHotkeyConflicts(): Promise<HotkeyConflictReport> {
  if (!isTauriEnv()) return { failedToggle: false, failedActions: [] };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<HotkeyConflictReport>('get_hotkey_conflicts');
  } catch {
    return { failedToggle: false, failedActions: [] };
  }
}

export interface QuickMenuStatePayload {
  language: string;
  enabled: boolean;
  activeSpecies: string;
  currentAction: string | null;
  middleMenuEnabled: boolean;
  pets: Array<{ id: string; label: string }>;
}

export async function pushQuickMenuState(menuState: QuickMenuStatePayload): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('sync_quick_menu_state', { menuState });
  } catch {
    // Ignore
  }
}

export async function pushUiLanguage(language: 'zh-CN' | 'en'): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_ui_language', { language });
  } catch {
    // Ignore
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

export async function fetchMainWindowActive(): Promise<boolean | null> {
  if (!isTauriEnv()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('get_main_window_active');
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
    return await listen<PetConfig>('pet://config', (ev) => {
      onConfig(normalizeConfig(ev.payload));
    });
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
    return await listen<GlobalInputEvent>('pet://input', (ev) => {
      onInput(ev.payload);
    });
  } catch {
    return () => {};
  }
}

export async function subscribeHotkeyAction(
  onAction: (actionId: HotkeyActionId) => void
): Promise<() => void> {
  if (!isTauriEnv()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<string>('pet://hotkey-action', (ev) => {
      if (VALID_ACTION_SET.has(ev.payload)) {
        onAction(ev.payload as HotkeyActionId);
      }
    });
  } catch {
    return () => {};
  }
}

export async function subscribeHotkeyConflicts(
  onConflicts: (report: HotkeyConflictReport) => void
): Promise<() => void> {
  if (!isTauriEnv()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<HotkeyConflictReport>('pet://hotkey-conflicts', (ev) => {
      onConflicts(ev.payload);
    });
  } catch {
    return () => {};
  }
}

export async function subscribeQuickMenuCommand(
  onCommand: (cmd: string) => void
): Promise<() => void> {
  if (!isTauriEnv()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<string>('pet://quick-menu', (ev) => {
      if (typeof ev.payload === 'string') onCommand(ev.payload);
    });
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
