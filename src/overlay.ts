import type {
  CursorHintValue,
  GlobalInputEvent,
  HotkeyActionId,
  PetConfig,
  PointerStyle,
} from './engine/types';
import {
  animalRegistry,
  CatRig,
  getActiveCoatKey,
  getAnimalNameForCoat,
  getAnimalScale,
  getAllSpeciesOrder,
  getCoatMeta,
  getPetToyBallVariant,
  renderPanelPetBitmap,
  syncActiveAnimal,
  type CatClipName,
} from './engine/catRuntime';
import { PetAudio } from './engine/audio';
import {
  OverlayChoreography,
  type OverlayPaintResult,
  type SleepMarksPlacement,
} from './engine/overlayChoreography';
import {
  ChasePosition,
  CursorHint,
  DragGestureRecognizer,
  PointerFeedbackController,
  SpeedFollower,
  SurfaceGate,
  TaskbarBand,
  type ScreenRect,
} from './engine/pointerFeedback';
import {
  drawRichPointerMark,
  installLocalizedDrawCall,
  isRichMarkStyle,
} from './engine/pointerMarks';
import { YarnBall } from './engine/yarn';
import { sharedWebGLPetEngine } from './engine/webglPetCore';
import { getLocale, getLocalizedSpeciesShortName, setLocale } from './i18n';
import {
  createTauriAnimalBridge,
  fetchNativeConfig,
  fetchOverlayBounds,
  isTauriEnv,
  loadLocalConfig,
  pushIdleCursorHidden,
  pushNativeConfig,
  pushOverlayStatus,
  pushPanelPetBitmap,
  pushQuickMenuState,
  subscribeGlobalInput,
  subscribeHotkeyAction,
  subscribeNativeConfig,
  subscribeQuickMenuCommand,
  type OverlayBounds,
} from './ui/tauriBridge';

const TAU = Math.PI * 2;
const HIDE_DELAY_SEC = 1.0;
const DOT_LEAD_SEC = 0.135;
const DEEP_SLEEP_SETTLE_SEC = 8.0;
const YARN_FADE_DURATION_SEC = 0.9;
const YARN_DRAG_OPACITY = 0.7;
const DOT_BOX_CSS = 96; // Compact GPU-composited pointer canvas (replaces 7680x2160 full-screen clear!)
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const HOTKEY_TO_CLIP: Record<HotkeyActionId, CatClipName> = {
  move: 'walk',
  click: 'pawLeft',
  drag: 'stretch',
  scroll: 'roll',
  shake: 'spinFall',
  purr: 'purr360',
  rest: 'lieDown',
  meow: 'meow',
  busy: 'loading',
};

const STATE_TO_REACTION: Record<string, HotkeyActionId | null> = {
  walk: 'move',
  run: 'move',
  pawLeft: 'click',
  pawRight: 'click',
  pawBoth: 'click',
  stretch: 'drag',
  roll: 'scroll',
  spinFall: 'shake',
  purr360: 'purr',
  meow: 'meow',
  sit: 'rest',
  lieDown: 'rest',
  sleep: 'rest',
  loading: 'busy',
};

const catCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const dotCanvas = document.getElementById('dot-canvas') as HTMLCanvasElement | null;
const sleepMarksEl = document.getElementById('sleep-marks') as HTMLElement | null;

// P1-4: Enable localized Chinese onomatopoeia bubbles when locale is zh-CN
installLocalizedDrawCall(() => getLocale());

const audio = new PetAudio();
const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const isReducedMotion = () => reducedMotionQuery?.matches ?? false;

let config: PetConfig = loadLocalConfig();
let bounds: OverlayBounds = {
  x: 0,
  y: 0,
  width: window.innerWidth,
  height: window.innerHeight,
  scaleFactor: window.devicePixelRatio || 1,
};

// Real pointer position (1:1 Windows system cursor ground truth) vs agile chased position
let targetX = window.innerWidth * 0.5;
let targetY = window.innerHeight * 0.5;
let lastSampledX = targetX;
let lastSampledY = targetY;

// Button bitmask: 1=left, 2=right, 4=middle
let buttonsMask = 0;
let pendingHit: 0 | 1 | 2 | 3 = 0;
let pendingRawLeftDown = false;
let pendingScrollX = 0;
let pendingScrollY = 0;
let pendingAction: '' | CatClipName = '';
let pendingReset = true;
let lastPressMs = -1e9;
let manualBusyUntilMs = 0;

// Win32 contextual cursor hint & monitor/taskbar geometry
let rawCursorHint: CursorHintValue = CursorHint.Plain;
let activeMonitorRect: ScreenRect | null = null;
let activeTaskbarBand: TaskbarBand | null = null;

// Idle pointer hiding (1s inactivity -> hide pointer & let cat catch/scoop dot)
let lastInputSec = performance.now() / 1000;
let idleHidden = false;
let pushedIdleHidden = false;

// System surface yield, Playground single-pet handoff, & real Windows drag payload detection
const surfaceGate = new SurfaceGate();
let latestSurfaceCovered = false;
let surfaceResumeTimer: ReturnType<typeof setTimeout> | null = null;
let inAppStage = false;
let dragPayloadActive = false;
let entrancePending = false;
let entranceStartSec: number | null = null;

// High-FPS rendering state + compact canvas backing-store cache + EMA auto-protection
let rafId: number | null = null;
let deepSleeping = false;
let sleepEnteredSec: number | null = null;
let lastCatPaintMs = 0;
let lastTickSec = performance.now() / 1000;
let lastResult: OverlayPaintResult | null = null;
let lastMarksAnchor: SleepMarksPlacement | null = null;
let dotCanvasDirty = false;
let lastReportedStatus: 'active' | 'sleeping' | 'paused' | null = null;
let drawMsEma = 2.0;

// Compact canvas geometry tracking (only resize canvas backing store when dimensions actually change!)
let catBoxW = 0;
let catBoxH = 0;
let catBoxDpr = 0;
let catBoxLeft = 0;
let catBoxTop = 0;
let catBoxShrinkSinceMs = 0;
let dotBoxDpr = 0;

// Panel sticker bitmap & quick menu deduplication keys
let lastPanelSkinKey = '';
let lastQuickMenuKey = '';
let panelBitmapTimer: ReturnType<typeof setTimeout> | null = null;

// Desktop translucent dragging yarn ball
let dragYarnBall: YarnBall | null = null;
let dragYarnHeld = false;
let dragYarnReleasedSec = -10;

const follower = new SpeedFollower();
const chase = new ChasePosition();
const dragRecognizer = new DragGestureRecognizer();
const pointerFeedback = new PointerFeedbackController();

const choreography = new OverlayChoreography({
  onHit: ({ side }) => {
    if (config.paused || surfaceGate.suspended || inAppStage) return;
    audio.paw(side, getActiveCoatKey(config));
  },
  onMeow: ({ loud }) => {
    if (config.paused || surfaceGate.suspended || inAppStage) return;
    audio.meow(loud, getActiveCoatKey(config));
  },
  onState: ({ state, prev }) => {
    if (config.paused || surfaceGate.suspended || inAppStage) return;
    audio.onStateChange(state, prev, getActiveCoatKey(config));
    syncQuickMenuNative(state);
  },
});

function getEffectivePointerStyle(): PointerStyle {
  if (
    config.pointerStyle === 'laser' ||
    config.pointerStyle === 'dot' ||
    config.pointerStyle === 'paw' ||
    config.pointerStyle === 'fish' ||
    config.pointerStyle === 'system'
  ) {
    return config.pointerStyle;
  }
  return config.hideSystemCursor ? 'dot' : 'system';
}

function getEffectiveOpacity(): number {
  return clamp(config.opacity ?? 1, 0.25, 1.0);
}

function syncCustomAudio(): void {
  for (const loaded of animalRegistry.listLoaded()) {
    const a = loaded.pack.manifest.audio;
    audio.registerCustomAudio(loaded.pack.id, {
      preset: a?.preset,
      voicePitch: a?.voicePitch,
      clips: loaded.audioFiles,
    });
  }
}

function getOverlayScale(): number {
  return 0.88 * clamp(config.scale, 0.5, 2.0) * getAnimalScale(config.species);
}

function syncAudio(): void {
  syncActiveAnimal(config.species, config.customColors, config);
  audio.setEnabled(config.soundEnabled);
  audio.setVolume(config.volume);
}

function schedulePanelBitmapSync(): void {
  if (!isTauriEnv() || !config.panelCursorComposite) return;
  const key = JSON.stringify([
    config.species,
    config.scale,
    config.renderLook,
    config.outlineWidth,
    config.stripesEnabled,
    config.stripeColor,
    config.customColors,
  ]);
  if (key === lastPanelSkinKey) return;
  lastPanelSkinKey = key;
  if (panelBitmapTimer !== null) clearTimeout(panelBitmapTimer);
  panelBitmapTimer = setTimeout(() => {
    panelBitmapTimer = null;
    try {
      const bmp = renderPanelPetBitmap(config);
      if (bmp) {
        void pushPanelPetBitmap(bmp.rgba, bmp.sizePct);
      }
    } catch {
      // Non-critical fallback
    }
  }, 80);
}

function syncQuickMenuNative(rawState?: string): void {
  if (!isTauriEnv()) return;
  const loc = getLocale();
  const activeState = rawState ?? lastResult?.rawState ?? 'idle';
  const rawAction = STATE_TO_REACTION[activeState] ?? null;
  const currentAction =
    rawAction && !config.disabledActions.includes(rawAction) ? rawAction : null;
  const pets = getAllSpeciesOrder().map((id) => {
    const meta = getCoatMeta(id);
    return {
      id,
      label: getLocalizedSpeciesShortName(id, meta.shortName, loc),
    };
  });
  const key = JSON.stringify([
    loc,
    config.overlayEnabled && !config.paused,
    config.species,
    currentAction,
    config.middleMenuEnabled,
    pets.length,
  ]);
  if (key === lastQuickMenuKey) return;
  lastQuickMenuKey = key;
  void pushQuickMenuState({
    language: loc === 'en' ? 'en' : 'zh-CN',
    enabled: config.overlayEnabled && !config.paused,
    activeSpecies: config.species,
    currentAction,
    middleMenuEnabled: config.middleMenuEnabled,
    pets,
  });
}

function syncIdleCursorNative(nextHidden: boolean): void {
  if (pushedIdleHidden === nextHidden) return;
  pushedIdleHidden = nextHidden;
  void pushIdleCursorHidden(nextHidden);
}

function reportOverlayStatus(next: 'active' | 'sleeping' | 'paused'): void {
  if (lastReportedStatus === next) return;
  lastReportedStatus = next;
  void pushOverlayStatus(next);
}

function scheduleNextFrame(): void {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(tick);
}

function stopLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function wakeLoop(): void {
  deepSleeping = false;
  sleepEnteredSec = null;
  lastCatPaintMs = 0;
  scheduleNextFrame();
}

function hideSleepMarks(): void {
  if (sleepMarksEl && !sleepMarksEl.hidden) {
    sleepMarksEl.hidden = true;
  }
  lastMarksAnchor = null;
}

function updateSleepMarks(placement: SleepMarksPlacement): void {
  if (!sleepMarksEl) return;
  if (!placement.visible) {
    hideSleepMarks();
    return;
  }
  if (
    !lastMarksAnchor ||
    Math.abs(placement.x - lastMarksAnchor.x) > 0.25 ||
    Math.abs(placement.y - lastMarksAnchor.y) > 0.25 ||
    placement.scale !== lastMarksAnchor.scale ||
    placement.side !== lastMarksAnchor.side
  ) {
    sleepMarksEl.style.transform = `translate3d(${placement.x}px, ${placement.y}px, 0) scale(${placement.scale})`;
    sleepMarksEl.hidden = false;
    lastMarksAnchor = { ...placement };
  }
  if (!lastMarksAnchor || Math.abs(placement.opacity - lastMarksAnchor.opacity) > 0.005) {
    sleepMarksEl.style.opacity = String(clamp(placement.opacity, 0, 1));
    if (lastMarksAnchor) lastMarksAnchor.opacity = placement.opacity;
  }
}

function ensureDotCanvasSize(dpr: number): void {
  if (!dotCanvas) return;
  const px = Math.round(DOT_BOX_CSS * dpr);
  const exactCss = px / dpr;
  if (dotCanvas.width !== px || dotCanvas.height !== px || dotBoxDpr !== dpr) {
    dotBoxDpr = dpr;
    dotCanvas.width = px;
    dotCanvas.height = px;
    dotCanvas.style.width = `${exactCss}px`;
    dotCanvas.style.height = `${exactCss}px`;
  }
}

function ensureCatCanvasBox(
  leftCss: number,
  topCss: number,
  widthCss: number,
  heightCss: number,
  dpr: number
): void {
  const viewW = Math.max(256, window.innerWidth || 1280);
  const viewH = Math.max(256, window.innerHeight || 720);
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const safeW = Number.isFinite(widthCss) ? widthCss : 384;
  const safeH = Number.isFinite(heightCss) ? heightCss : 384;
  const safeLeft = Number.isFinite(leftCss) ? leftCss : 0;
  const safeTop = Number.isFinite(topCss) ? topCss : 0;

  // Snap size upward to 64px buckets with shrink hysteresis so GPU backing textures never thrash!
  const neededW = Math.min(viewW, Math.max(256, Math.ceil(safeW / 64) * 64));
  const neededH = Math.min(viewH, Math.max(256, Math.ceil(safeH / 64) * 64));
  let bucketW = neededW;
  let bucketH = neededH;
  const nowMs = performance.now();
  if (catBoxDpr === safeDpr && catBoxW > 0 && catBoxH > 0) {
    const growNeeded = neededW > catBoxW + 0.5 || neededH > catBoxH + 0.5;
    if (!growNeeded) {
      const muchSmaller = catBoxW - neededW >= 128 || catBoxH - neededH >= 128;
      if (!muchSmaller) {
        bucketW = catBoxW;
        bucketH = catBoxH;
        catBoxShrinkSinceMs = 0;
      } else {
        if (catBoxShrinkSinceMs === 0) catBoxShrinkSinceMs = nowMs;
        if (nowMs - catBoxShrinkSinceMs < 1500) {
          bucketW = catBoxW;
          bucketH = catBoxH;
        } else {
          catBoxShrinkSinceMs = 0;
        }
      }
    } else {
      catBoxShrinkSinceMs = 0;
      bucketW = Math.max(neededW, catBoxW);
      bucketH = Math.max(neededH, catBoxH);
    }
  }
  const physW = Math.round(bucketW * safeDpr);
  const physH = Math.round(bucketH * safeDpr);
  const exactCssW = physW / safeDpr;
  const exactCssH = physH / safeDpr;
  if (catCanvas.width !== physW || catCanvas.height !== physH || catBoxDpr !== safeDpr) {
    catBoxDpr = safeDpr;
    catBoxW = exactCssW;
    catBoxH = exactCssH;
    catCanvas.width = physW;
    catCanvas.height = physH;
    catCanvas.style.width = `${exactCssW}px`;
    catCanvas.style.height = `${exactCssH}px`;
  }
  const clampedLeft =
    Math.round(clamp(safeLeft, 0, Math.max(0, viewW - catBoxW)) * safeDpr) / safeDpr;
  const clampedTop =
    Math.round(clamp(safeTop, 0, Math.max(0, viewH - catBoxH)) * safeDpr) / safeDpr;
  if (clampedLeft !== catBoxLeft || clampedTop !== catBoxTop) {
    catBoxLeft = clampedLeft;
    catBoxTop = clampedTop;
    catCanvas.style.transform = `translate3d(${clampedLeft}px, ${clampedTop}px, 0)`;
  }
}

function clearCanvas(cv: HTMLCanvasElement | null): void {
  if (!cv) return;
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
}

/**
 * Temporarily hides the overlay for a higher-Z system surface (Start Menu, UAC, Lock Screen)
 * WITHOUT wiping `choreography` or deep-sleep state — so returning from a system panel NEVER
 * mysteriously wakes a deeply sleeping pet!
 */
function suspendOverlayForSurface(): void {
  stopLoop();
  buttonsMask = 0;
  idleHidden = false;
  syncIdleCursorNative(false);
  pendingHit = 0;
  pendingRawLeftDown = false;
  pendingScrollX = 0;
  pendingScrollY = 0;
  pendingAction = '';
  dragYarnBall = null;
  dragYarnHeld = false;
  dragPayloadActive = false;
  dragRecognizer.reset();
  pointerFeedback.reset();
  hideSleepMarks();
  clearCanvas(catCanvas);
  clearCanvas(dotCanvas);
  dotCanvasDirty = false;
  audio.frame('', getActiveCoatKey(config));
  sharedWebGLPetEngine.releaseGpuMemory();
}

function stopOverlaySession(): void {
  stopLoop();
  deepSleeping = false;
  sleepEnteredSec = null;
  idleHidden = false;
  syncIdleCursorNative(false);
  pendingHit = 0;
  pendingScrollX = 0;
  pendingScrollY = 0;
  pendingAction = '';
  pendingReset = true;
  entranceStartSec = null;
  lastResult = null;
  dragYarnBall = null;
  dragYarnHeld = false;
  dragYarnReleasedSec = -10;
  dragPayloadActive = false;
  pendingRawLeftDown = false;
  dragRecognizer.reset();
  follower.reset();
  chase.reset();
  pointerFeedback.reset();
  choreography.reset();
  hideSleepMarks();
  clearCanvas(catCanvas);
  clearCanvas(dotCanvas);
  dotCanvasDirty = false;
  audio.frame('', getActiveCoatKey(config));
  sharedWebGLPetEngine.releaseGpuMemory();
  reportOverlayStatus('paused');
}

function resizeOverlay(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  ensureDotCanvasSize(dpr);
  catBoxDpr = 0; // force re-evaluation on next tick
  dotCanvasDirty = false;
  if (config.overlayEnabled && !config.paused && !surfaceGate.suspended && !inAppStage) {
    wakeLoop();
  }
}

window.addEventListener('resize', resizeOverlay);
resizeOverlay();

function toLocalCoord(screenPxX: number, screenPxY: number): { x: number; y: number } {
  const sf = bounds.scaleFactor || window.devicePixelRatio || 1;
  return {
    x: clamp((screenPxX - bounds.x) / sf, 0, window.innerWidth),
    y: clamp((screenPxY - bounds.y) / sf, 0, window.innerHeight),
  };
}

function markInputNow(timeSec: number): void {
  lastInputSec = timeSec;
  if (idleHidden) {
    idleHidden = false;
    syncIdleCursorNative(false);
  }
  if (deepSleeping || rafId === null) {
    wakeLoop();
  } else {
    lastCatPaintMs = 0;
  }
}

function clearSurfaceResumeTimer(): void {
  if (surfaceResumeTimer !== null) {
    clearTimeout(surfaceResumeTimer);
    surfaceResumeTimer = null;
  }
}

function isPointerNearSleepingPet(px: number, py: number): boolean {
  if (!lastResult || !lastResult.deepSleeping) return true;
  if (!Number.isFinite(lastResult.x) || !Number.isFinite(lastResult.y)) return true;
  const reach = Math.max(115, 130 * (lastResult.scale || 1));
  return Math.hypot(px - lastResult.x, py - lastResult.y) <= reach;
}

function applySurfaceObservation(covered: boolean | null, nowSec: number): void {
  const prevSuspended = surfaceGate.suspended;
  surfaceGate.observe(covered, nowSec, buttonsMask);
  if (prevSuspended !== surfaceGate.suspended) {
    clearSurfaceResumeTimer();
    if (surfaceGate.suspended) {
      suspendOverlayForSurface();
    } else {
      const wasDeepSleeping = Boolean(lastResult?.deepSleeping);
      entrancePending =
        !wasDeepSleeping &&
        config.overlayEnabled &&
        !config.paused &&
        getEffectivePointerStyle() !== 'system';
      if (!wasDeepSleeping) {
        lastInputSec = nowSec;
      }
      wakeLoop();
    }
    return;
  }

  // `cursor_watch` emits edge-triggered surface transitions only once (`false` when leaving
  // taskbar/tray/Start). Re-evaluate `SurfaceGate` after its 120ms debounce window so the
  // overlay never stays permanently suspended waiting for a second `surfaceCovered: false`.
  if (surfaceGate.suspended && !latestSurfaceCovered && buttonsMask === 0) {
    if (surfaceResumeTimer === null) {
      surfaceResumeTimer = setTimeout(() => {
        surfaceResumeTimer = null;
        if (surfaceGate.suspended && !latestSurfaceCovered) {
          applySurfaceObservation(false, performance.now() / 1000);
        }
      }, 135);
    }
  } else if (latestSurfaceCovered) {
    clearSurfaceResumeTimer();
  }
}

function handleGlobalEvent(ev: GlobalInputEvent): void {
  const nowMs = performance.now();
  const nowSec = nowMs / 1000;

  if (ev.kind === 'bounds' && ev.overlayBounds) {
    const [bx, by, bw, bh, bsf] = ev.overlayBounds;
    bounds = { x: bx, y: by, width: bw, height: bh, scaleFactor: bsf || 1 };
    resizeOverlay();
    return;
  }

  if (ev.kind === 'elevated_window') {
    return;
  }

  if (ev.kind === 'app_stage') {
    const nextInStage = Boolean(ev.inAppStage);
    if (nextInStage !== inAppStage) {
      inAppStage = nextInStage;
      if (inAppStage) {
        buttonsMask = 0;
        dragPayloadActive = false;
        stopOverlaySession();
      } else if (config.overlayEnabled && !config.paused && !surfaceGate.suspended) {
        pendingReset = true;
        lastInputSec = nowSec;
        wakeLoop();
      }
    }
    return;
  }

  if (ev.kind === 'drag_payload') {
    dragPayloadActive = Boolean(ev.dragPayload);
    if (dragPayloadActive) {
      dragYarnBall = null;
      dragYarnHeld = false;
    }
    return;
  }

  if (ev.kind === 'surface') {
    latestSurfaceCovered = Boolean(ev.surfaceCovered);
    applySurfaceObservation(ev.surfaceCovered ?? null, nowSec);
    return;
  }

  if (ev.kind === 'metrics') {
    const sf = bounds.scaleFactor || window.devicePixelRatio || 1;
    if (ev.monitorRect) {
      const [ml, mt, mr, mb] = ev.monitorRect;
      activeMonitorRect = {
        left: (ml - bounds.x) / sf,
        top: (mt - bounds.y) / sf,
        right: (mr - bounds.x) / sf,
        bottom: (mb - bounds.y) / sf,
      };
    }
    if (ev.taskbarInsets) {
      const [il, ir, it, ib] = ev.taskbarInsets;
      activeTaskbarBand = TaskbarBand.fromInsets([il / sf, ir / sf, it / sf, ib / sf]);
    }
    return;
  }

  if (ev.kind === 'cursor_hint') {
    const nextHint = (ev.cursorHint ?? 0) as CursorHintValue;
    if (nextHint !== rawCursorHint) {
      rawCursorHint = nextHint;
      if (config.overlayEnabled && !config.paused && !surfaceGate.suspended && !inAppStage && !deepSleeping) {
        scheduleNextFrame();
      }
    }
    return;
  }

  if (inAppStage) {
    if (ev.kind === 'move') {
      const { x: lx, y: ly } = toLocalCoord(ev.x, ev.y);
      targetX = lx;
      targetY = ly;
    } else if (ev.kind === 'left_up') {
      buttonsMask &= ~1;
      dragPayloadActive = false;
    } else if (ev.kind === 'right_up') {
      buttonsMask &= ~2;
    } else if (ev.kind === 'middle_up') {
      buttonsMask &= ~4;
    }
    return;
  }

  // Always keep button bitmask synced & allow SurfaceGate to settle after leaving a shell panel
  if (surfaceGate.suspended) {
    if (ev.kind === 'left_up') buttonsMask &= ~1;
    else if (ev.kind === 'right_up') buttonsMask &= ~2;
    else if (ev.kind === 'middle_up') buttonsMask &= ~4;
    if (!latestSurfaceCovered) {
      applySurfaceObservation(false, nowSec);
    }
    if (surfaceGate.suspended) return;
  }

  if (config.paused || !config.overlayEnabled) return;

  const { x: localX, y: localY } = toLocalCoord(ev.x, ev.y);
  const clicksEnabled = config.reactClicks && !config.disabledActions.includes('click');
  const scrollEnabled = config.reactScroll && !config.disabledActions.includes('scroll');
  const busyEnabled = config.reactBusyCursor && !config.disabledActions.includes('busy');
  const volumeEnabled = config.reactSystemVolume && !config.disabledActions.includes('meow');

  switch (ev.kind) {
    case 'move': {
      const distMoved = Math.hypot(localX - targetX, localY - targetY);
      targetX = localX;
      targetY = localY;
      // Zero-CPU fast path while deeply asleep: moving the mouse far away from the sleeping pet
      // updates only the tiny pointer dot layer (if active) without waking the 3D WebGL render loop!
      if (
        deepSleeping &&
        lastResult?.deepSleeping &&
        buttonsMask === 0 &&
        !isPointerNearSleepingPet(localX, localY)
      ) {
        if (idleHidden) {
          idleHidden = false;
          syncIdleCursorNative(false);
        }
        if (getEffectivePointerStyle() !== 'system' || config.showHotspotDot) {
          drawPointerDotLayer(nowMs, nowSec, isReducedMotion(), false);
        }
        break;
      }
      if (distMoved > 0.25) {
        markInputNow(nowSec);
      }
      break;
    }
    case 'left_down':
      targetX = localX;
      targetY = localY;
      buttonsMask |= 1;
      pendingRawLeftDown = true;
      lastPressMs = nowMs;
      markInputNow(nowSec);
      if (clicksEnabled) pendingHit = 1;
      break;
    case 'left_up':
      buttonsMask &= ~1;
      dragPayloadActive = false;
      markInputNow(nowSec);
      break;
    case 'right_down':
      targetX = localX;
      targetY = localY;
      buttonsMask |= 2;
      lastPressMs = nowMs;
      markInputNow(nowSec);
      if (clicksEnabled && !dragRecognizer.dragging) pendingHit = 2;
      break;
    case 'right_up':
      buttonsMask &= ~2;
      markInputNow(nowSec);
      break;
    case 'middle_down':
      targetX = localX;
      targetY = localY;
      buttonsMask |= 4;
      lastPressMs = nowMs;
      markInputNow(nowSec);
      if (clicksEnabled && !dragRecognizer.dragging) pendingHit = 3;
      break;
    case 'middle_up':
      buttonsMask &= ~4;
      markInputNow(nowSec);
      break;
    case 'wheel':
      markInputNow(nowSec);
      if (scrollEnabled && !dragRecognizer.dragging) {
        const dy = typeof ev.delta === 'number' && Number.isFinite(ev.delta) ? ev.delta : 0;
        const dx = typeof ev.deltaX === 'number' && Number.isFinite(ev.deltaX) ? ev.deltaX : 0;
        pendingScrollX += dx;
        pendingScrollY += dy || (dx === 0 ? 120 : 0);
      }
      break;
    case 'busy':
      if (busyEnabled && nowMs >= manualBusyUntilMs) {
        choreography.setLoading(Boolean(ev.busy));
        wakeLoop();
      }
      break;
    case 'volume':
      if (volumeEnabled) {
        if (typeof ev.volume === 'number') {
          config = { ...config, volume: ev.volume, soundEnabled: !ev.muted && ev.volume > 0.01 };
          syncAudio();
        }
        if (!dragRecognizer.dragging) {
          choreography.meow(ev.muted ? 0 : (ev.volume ?? config.volume));
          wakeLoop();
        }
      }
      break;
  }
}

function applyConfigUpdate(nextCfg: PetConfig): void {
  const prevSpecies = config.species;
  const wasActive = config.overlayEnabled && !config.paused;
  config = nextCfg;
  const speciesChanged = nextCfg.species !== prevSpecies;
  if (speciesChanged) {
    audio.swapCoat(getActiveCoatKey(nextCfg));
    // Wake the newly switched pet immediately and force clean canvas box sizing for its scale
    catBoxDpr = 0;
    lastCatPaintMs = 0;
    deepSleeping = false;
    sleepEnteredSec = null;
    lastInputSec = performance.now() / 1000;
    if (idleHidden) {
      idleHidden = false;
      syncIdleCursorNative(false);
    }
    if (nextCfg.overlayEnabled && !nextCfg.paused && !surfaceGate.suspended && !inAppStage) {
      choreography.triggerSwitchEntrance(
        lastResult?.x ?? targetX,
        lastResult?.y ?? targetY,
        window.innerWidth,
        window.innerHeight,
        getOverlayScale(),
        isReducedMotion()
      );
    }
  }
  syncAudio();
  schedulePanelBitmapSync();
  syncQuickMenuNative();
  const isActive = config.overlayEnabled && !config.paused;
  if (!isActive && wasActive) {
    stopOverlaySession();
  } else if (isActive) {
    if (!config.hidePointerOnIdle && idleHidden) {
      idleHidden = false;
      syncIdleCursorNative(false);
    }
    if (surfaceGate.suspended && !latestSurfaceCovered) {
      applySurfaceObservation(false, performance.now() / 1000);
    }
    if (!surfaceGate.suspended && !inAppStage) {
      wakeLoop();
    }
  }
}

// Sync UI language switches from Control Center (`main`) into the overlay window & quick menu
window.addEventListener('storage', (e) => {
  if (e.key === 'cursor-xii-lang' && (e.newValue === 'zh' || e.newValue === 'en')) {
    setLocale(e.newValue);
    lastQuickMenuKey = '';
    syncQuickMenuNative();
  }
});

// Standalone browser preview support when opening /overlay.html outside Tauri
if (!isTauriEnv()) {
  window.addEventListener('storage', (e) => {
    if (e.key === 'cursor-xii:config:v1' && e.newValue) {
      applyConfigUpdate(loadLocalConfig());
    }
  });
  window.addEventListener('pointermove', (e) => {
    const nowSec = performance.now() / 1000;
    targetX = e.clientX;
    targetY = e.clientY;
    markInputNow(nowSec);
  });
  window.addEventListener('pointerdown', (e) => {
    const nowMs = performance.now();
    targetX = e.clientX;
    targetY = e.clientY;
    buttonsMask |= e.button === 0 ? 1 : e.button === 2 ? 2 : 4;
    if (e.button === 0) pendingRawLeftDown = true;
    lastPressMs = nowMs;
    markInputNow(nowMs / 1000);
    if (config.reactClicks) pendingHit = e.button === 0 ? 1 : e.button === 2 ? 2 : 3;
  });
  window.addEventListener('pointerup', (e) => {
    buttonsMask &= ~(e.button === 0 ? 1 : e.button === 2 ? 2 : 4);
    markInputNow(performance.now() / 1000);
  });
  window.addEventListener(
    'wheel',
    (e) => {
      markInputNow(performance.now() / 1000);
      if (config.reactScroll && !dragRecognizer.dragging) {
        pendingScrollX += e.deltaX;
        pendingScrollY += e.deltaY;
      }
    },
    { passive: true }
  );
}

animalRegistry.onChange(() => {
  syncCustomAudio();
  lastPanelSkinKey = '';
  schedulePanelBitmapSync();
  syncQuickMenuNative();
  if (config.overlayEnabled && !config.paused && !surfaceGate.suspended && !inAppStage) {
    wakeLoop();
  }
});

const nativeAnimals = createTauriAnimalBridge();
if (nativeAnimals) {
  animalRegistry.setNativeBridge(nativeAnimals);
}

void (async () => {
  await animalRegistry.hydrate();
  syncCustomAudio();

  const [nativeCfg, nativeBounds] = await Promise.all([
    fetchNativeConfig(),
    fetchOverlayBounds(),
  ]);
  if (nativeCfg) config = nativeCfg;
  if (nativeBounds) bounds = nativeBounds;
  syncAudio();
  schedulePanelBitmapSync();
  syncQuickMenuNative();
  if (config.overlayEnabled && !config.paused) {
    wakeLoop();
  } else {
    stopOverlaySession();
  }

  await subscribeNativeConfig((nextCfg) => {
    applyConfigUpdate(nextCfg);
  });

  await subscribeGlobalInput((ev) => {
    handleGlobalEvent(ev);
  });

  // P2-1: Trigger pet actions directly from native Win32 global action hotkeys
  await subscribeHotkeyAction((actionId) => {
    if (!config.overlayEnabled || config.paused || surfaceGate.suspended) return;
    const clip = HOTKEY_TO_CLIP[actionId];
    if (!clip) return;
    const nowMs = performance.now();
    if (actionId === 'busy') {
      manualBusyUntilMs = nowMs + 4000;
      choreography.setLoading(true);
      setTimeout(() => {
        if (performance.now() >= manualBusyUntilMs - 20) {
          choreography.setLoading(false);
        }
      }, 4050);
    } else if (actionId === 'meow') {
      choreography.meow(config.volume);
    } else {
      pendingAction = clip;
    }
    markInputNow(nowMs / 1000);
    wakeLoop();
  });

  // P2-2: Handle middle-mouse-button native quick menu selections
  await subscribeQuickMenuCommand((cmd) => {
    if (cmd === 'hide' || cmd === 'show') {
      const next: PetConfig = { ...config, paused: cmd === 'hide', overlayEnabled: true };
      void pushNativeConfig(next);
    } else if (cmd.startsWith('animal:')) {
      const id = cmd.slice(7);
      const next: PetConfig = { ...config, species: id, paused: false, overlayEnabled: true };
      void pushNativeConfig(next);
    } else if (cmd.startsWith('disable:')) {
      const act = cmd.slice(8) as HotkeyActionId;
      if (!config.disabledActions.includes(act)) {
        const next: PetConfig = {
          ...config,
          disabledActions: [...config.disabledActions, act],
        };
        void pushNativeConfig(next);
      }
    }
  });
})();

function computeEntrance(
  timeSec: number,
  interrupt: boolean,
  reduced: boolean
): { entry: number; alpha: number } {
  if (!entrancePending && entranceStartSec === null) {
    return { entry: -1, alpha: 1 };
  }
  if (interrupt || getEffectivePointerStyle() === 'system' || reduced) {
    entrancePending = false;
    entranceStartSec = null;
    return { entry: -1, alpha: 1 };
  }
  if (entranceStartSec === null) {
    entrancePending = false;
    entranceStartSec = timeSec;
    lastInputSec = timeSec;
  }
  const age = Math.max(0, timeSec - entranceStartSec - DOT_LEAD_SEC);
  if (timeSec - entranceStartSec < DOT_LEAD_SEC) {
    return { entry: 0, alpha: 0 };
  }
  const u = Math.min(1, age / 0.26);
  const alpha = u * u * (3 - 2 * u);
  if (age >= HIDE_DELAY_SEC - DOT_LEAD_SEC) {
    entranceStartSec = null;
    return { entry: -1, alpha: 1 };
  }
  return { entry: age, alpha };
}

function drawPointerDotLayer(
  nowMs: number,
  timeSec: number,
  reduced: boolean,
  dragging: boolean
): void {
  if (!dotCanvas) return;
  const ctx = dotCanvas.getContext('2d');
  if (!ctx) return;

  const pointerStyle = getEffectivePointerStyle();
  const hideForLaserDrag = pointerStyle === 'laser' && dragging && config.dragYarn;
  const showDot =
    config.overlayEnabled &&
    !config.paused &&
    !surfaceGate.suspended &&
    !inAppStage &&
    pointerStyle !== 'system' &&
    !idleHidden &&
    !hideForLaserDrag;

  const showHotspotCompanion =
    config.overlayEnabled &&
    !config.paused &&
    !surfaceGate.suspended &&
    !inAppStage &&
    pointerStyle === 'system' &&
    !idleHidden &&
    config.showHotspotDot &&
    Boolean(lastResult) &&
    !dragging &&
    lastResult !== null &&
    Math.hypot(targetX - lastResult.x, targetY - lastResult.y) > 48;

  if (!showDot && !showHotspotCompanion) {
    pointerFeedback.reset();
    if (dotCanvasDirty) {
      clearCanvas(dotCanvas);
      dotCanvasDirty = false;
    }
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  ensureDotCanvasSize(dpr);

  // Position compact 96x96 pointer canvas directly on the real cursor via GPU translate3d!
  const half = DOT_BOX_CSS * 0.5;
  const boxX = Math.round((targetX - half) * dpr) / dpr;
  const boxY = Math.round((targetY - half) * dpr) / dpr;
  dotCanvas.style.transform = `translate3d(${boxX}px, ${boxY}px, 0)`;

  const localCx = targetX - boxX;
  const localCy = targetY - boxY;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, DOT_BOX_CSS, DOT_BOX_CSS);
  dotCanvasDirty = true;

  const pressed = buttonsMask !== 0;
  const diameter = clamp(Math.round(config.dotDiameter || 6), 4, 8);

  if (showDot) {
    // Rich vector Paw Print or Dried Fish pointer (P1-3)
    if (isRichMarkStyle(pointerStyle)) {
      const pressPulse = pressed ? 1 : Math.max(0, 1 - (nowMs - lastPressMs) / 120);
      const baseSize = Math.max(18, 25 * Math.sqrt(clamp(config.scale, 0.5, 2.0)));
      const markSize = baseSize * clamp(config.pointerScale || 1, 0.7, 1.5);
      const coatKey = getActiveCoatKey(config);
      drawRichPointerMark(ctx, pointerStyle, {
        x: localCx,
        y: localCy,
        size: markSize,
        press: pressPulse,
        animal: getAnimalNameForCoat(coatKey),
        coatKey,
        color: config.pointerColor,
      });
      return;
    }

    const drawStyle = pointerStyle === 'laser' ? 'laser' : 'dot';
    if (config.pointerFeedback) {
      pointerFeedback.sample(targetX, targetY, timeSec, pressed, () => rawCursorHint);
      pointerFeedback.animate(timeSec, pressed, reduced);
      pointerFeedback.glyph.draw(ctx, localCx, localCy, diameter, pointerFeedback.offset, drawStyle);
    } else {
      pointerFeedback.reset();
      pointerFeedback.glyph.draw(ctx, localCx, localCy, diameter, 0, drawStyle);
    }
    return;
  }

  pointerFeedback.reset();

  if (showHotspotCompanion && lastResult) {
    const away = Math.hypot(targetX - lastResult.x, targetY - lastResult.y);
    const dotAlpha = Math.min(0.42, (away - 48) / 110);
    const grad = ctx.createRadialGradient(localCx, localCy, 0.5, localCx, localCy, 6.5);
    grad.addColorStop(0, `rgba(110, 110, 108, ${dotAlpha})`);
    grad.addColorStop(1, 'rgba(110, 110, 108, 0)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(localCx, localCy, 6.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function updateDragYarnPhysics(
  held: boolean,
  suppressedByPayload: boolean,
  timeSec: number,
  dt: number,
  scale: number
): boolean {
  if (!config.dragYarn || config.disabledActions.includes('drag') || suppressedByPayload) {
    dragYarnBall = null;
    dragYarnHeld = false;
    return false;
  }

  const ballVariant = getPetToyBallVariant(config.species);

  if (held && !dragYarnHeld) {
    dragYarnHeld = true;
    dragYarnBall = new YarnBall(targetX, targetY + 14 * scale, clamp(0.92 * scale, 0.65, 1.35));
    dragYarnBall.setVariant(ballVariant);
    dragYarnBall.startDrag(targetX, targetY);
  } else if (!held && dragYarnHeld) {
    dragYarnHeld = false;
    dragYarnReleasedSec = timeSec;
    dragYarnBall?.endDrag(false);
  }

  if (!dragYarnBall) return false;
  dragYarnBall.setVariant(ballVariant);

  if (dragYarnHeld) {
    dragYarnBall.setVisualScale(clamp(0.92 * scale, 0.65, 1.35));
    dragYarnBall.carry(
      targetX,
      targetY + 14 * scale,
      dt,
      0.68,
      window.innerWidth,
      window.innerHeight
    );
    return true;
  }

  const sinceDrop = timeSec - dragYarnReleasedSec;
  if (sinceDrop >= YARN_FADE_DURATION_SEC) {
    dragYarnBall = null;
    return false;
  }

  dragYarnBall.update(dt, window.innerWidth, window.innerHeight, false);
  return true;
}

function tick(nowMs: number): void {
  rafId = null;
  try {
    const timeSec = nowMs / 1000;
    const frameDt = clamp(timeSec - lastTickSec, 0.001, 0.05);
    lastTickSec = timeSec;
    const reduced = isReducedMotion();

    if (!config.overlayEnabled || config.paused || surfaceGate.suspended || inAppStage) {
      if (lastResult !== null || pushedIdleHidden || dotCanvasDirty) {
        stopOverlaySession();
      }
      return;
    }

    const moved = targetX !== lastSampledX || targetY !== lastSampledY;
    const isDeepSleepingNow = Boolean(lastResult?.deepSleeping);
    const isDizzyNow = lastResult?.rawState === 'spinFall';
    const nearSleepingPet = isDeepSleepingNow && isPointerNearSleepingPet(targetX, targetY);
    const hasInput = moved || pendingHit !== 0 || pendingScrollX !== 0 || pendingScrollY !== 0;
    const hasPetWakeInput = isDeepSleepingNow
      ? Boolean(
          lastResult?.deepSleepDragging ||
            lastResult?.deepSleepAnimating ||
            lastResult?.deepSleepHovering ||
            nearSleepingPet
        )
      : hasInput || buttonsMask !== 0;
    if (hasInput || buttonsMask !== 0) {
      lastInputSec = timeSec;
    }
    if (hasPetWakeInput) {
      deepSleeping = false;
      sleepEnteredSec = null;
    }
    lastSampledX = targetX;
    lastSampledY = targetY;

    const shouldIdleHide =
      config.hidePointerOnIdle && buttonsMask === 0 && timeSec - lastInputSec >= HIDE_DELAY_SEC;
    if (idleHidden !== shouldIdleHide) {
      idleHidden = shouldIdleHide;
      syncIdleCursorNative(idleHidden);
      if (!isDeepSleepingNow) {
        deepSleeping = false;
        lastCatPaintMs = 0;
      }
    }

    const leftDown = (buttonsMask & 1) !== 0;
    const rawHeld =
      !isDeepSleepingNow &&
      !isDizzyNow &&
      !config.disabledActions.includes('drag') &&
      (dragRecognizer.sample(targetX, targetY, leftDown, timeSec) ||
        (leftDown && dragPayloadActive));
    // Automatically hide the fake yarn ball / Deathroot during real file/window/text/OLE drags,
    // while KEEPING the pet's adorable two-paw pushing posture when dragging files, icons, or windows!
    const isRealPayloadDrag =
      dragPayloadActive || (rawHeld && rawCursorHint !== CursorHint.Plain);
    const isTextOrResizeCursor =
      rawCursorHint === CursorHint.Text ||
      rawCursorHint === CursorHint.Horizontal ||
      rawCursorHint === CursorHint.Vertical ||
      rawCursorHint === CursorHint.Descending ||
      rawCursorHint === CursorHint.Ascending;
    const showDragYarn = !isDeepSleepingNow && !isDizzyNow && rawHeld && !isRealPayloadDrag;
    const petDragPose = !isDeepSleepingNow && !isDizzyNow && rawHeld && !isTextOrResizeCursor;

    // 1. Paint compact pointer layer at full display refresh rate
    drawPointerDotLayer(nowMs, timeSec, reduced, showDragYarn);

    // 2. Smart VSync pacing (60 FPS active, 30 FPS calm idle, 8 FPS light sleep, 0 FPS deep sleep!)
    const dragYarnActive = Boolean(dragYarnBall);
    const deepSleepInteractive =
      isDeepSleepingNow &&
      (Boolean(lastResult?.deepSleepDragging) ||
        Boolean(lastResult?.deepSleepAnimating) ||
        Boolean(lastResult?.deepSleepHovering) ||
        (leftDown && nearSleepingPet) ||
        (pendingRawLeftDown && nearSleepingPet) ||
        (moved && nearSleepingPet));
    const isSleepingQuiet =
      Boolean(lastResult?.sleeping) &&
      !lastResult?.ballActive &&
      !lastResult?.groomingActive &&
      !lastResult?.speechlessActive &&
      !lastResult?.idlePlayActive &&
      !lastResult?.entranceActive &&
      !lastResult?.deepSleepDragging &&
      !lastResult?.deepSleepAnimating &&
      !dragYarnActive &&
      !entrancePending &&
      entranceStartSec === null &&
      (isDeepSleepingNow
        ? !deepSleepInteractive
        : !hasInput && !pendingRawLeftDown && buttonsMask === 0 && timeSec - lastInputSec > HIDE_DELAY_SEC);

    const isDeepSleepReadyForSuspend =
      isSleepingQuiet &&
      isDeepSleepingNow &&
      (reduced || (lastResult?.sleepMarks.opacity ?? 0) >= 0.95);

    if (isDeepSleepReadyForSuspend) {
      if (sleepEnteredSec === null) sleepEnteredSec = timeSec;
      if (timeSec - sleepEnteredSec >= Math.min(1.2, DEEP_SLEEP_SETTLE_SEC)) {
        deepSleeping = true;
        sharedWebGLPetEngine.releaseGpuMemory();
        reportOverlayStatus('sleeping');
        return;
      }
    } else {
      sleepEnteredSec = null;
      reportOverlayStatus('active');
    }

    const isCalmStationary =
      !moved &&
      !hasInput &&
      buttonsMask === 0 &&
      !dragYarnActive &&
      !lastResult?.ballActive &&
      !lastResult?.entranceActive &&
      !lastResult?.idlePlayActive &&
      !isDizzyNow &&
      (lastResult?.rawState === 'idle' || lastResult?.rawState === 'sit');

    // Cap active desktop 3D rendering to smooth 60 FPS (or 30 FPS in low-power / calm idle)
    // instead of blasting 165-240Hz WebGL uploads over Mojo IPC.
    const baseActiveMs = drawMsEma > 10.5 ? 24 : 15.5;
    const activeIntervalMs = config.lowPowerMode ? 33.3 : baseActiveMs;
    const minIntervalMs = isSleepingQuiet
      ? 125
      : isDeepSleepingNow && !deepSleepInteractive
        ? 125
        : isCalmStationary
          ? Math.max(activeIntervalMs, 33.3)
          : activeIntervalMs;
    if (!pendingReset && minIntervalMs > 0 && nowMs - lastCatPaintMs < minIntervalMs) {
      scheduleNextFrame();
      return;
    }
    lastCatPaintMs = nowMs;

    const pounceEnabled = config.pounceCatchup !== false;
    const inShakeReaction =
      lastResult?.rawState === 'spinFall' || lastResult?.rawState === 'purr360';
    let followed: ReturnType<SpeedFollower['advance']>;
    let chased: { x: number; y: number };
    if (
      (isDeepSleepingNow || isDizzyNow) &&
      lastResult &&
      Number.isFinite(lastResult.x) &&
      Number.isFinite(lastResult.y)
    ) {
      follower.snapTo(lastResult.x, lastResult.y, timeSec);
      chase.snapTo(lastResult.x, lastResult.y, timeSec);
      followed = {
        x: lastResult.x,
        y: lastResult.y,
        lagDist: 0,
        pounceCharge: 0,
        pounceIntensity: 0,
        pouncePhase: 0,
        pounceDirX: 1,
        pounceDirY: 0,
      };
      chased = { x: lastResult.x, y: lastResult.y };
    } else {
      followed = follower.advance(
        targetX,
        targetY,
        timeSec,
        config.followSpeed,
        petDragPose,
        pounceEnabled && !inShakeReaction
      );
      const isPouncingNow = followed.pounceIntensity > 0.02;
      chased = chase.sample(
        followed.x,
        followed.y,
        timeSec,
        petDragPose || isPouncingNow,
        pounceEnabled
      );
    }

    const scale = getOverlayScale();
    const gap = clamp(config.pointerGap || 0, 0, 60);
    const diameter = clamp(Math.round(config.dotDiameter || 6), 4, 8);
    const pointerStyle = getEffectivePointerStyle();

    const mon: ScreenRect = activeMonitorRect ?? {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
    };
    const margins: [number, number, number, number] = [
      Math.max(0, chased.x - mon.left),
      Math.max(0, mon.right - chased.x),
      Math.max(0, chased.y - mon.top),
      Math.max(0, mon.bottom - chased.y),
    ];
    let edge: -1 | 0 | 1 = 0;
    if (margins[0] < 100 * scale) edge = -1;
    else if (margins[1] < 100 * scale) edge = 1;

    let dock: [number, number, number] | null = null;
    if (activeTaskbarBand && config.keepControlsClear) {
      const reach = 82 * scale + gap;
      if (activeTaskbarBand.near(targetX, targetY, mon, reach)) {
        dock = activeTaskbarBand.toDockTuple();
      }
    }

    const interrupt = Boolean(
      buttonsMask !== 0 ||
        pendingHit !== 0 ||
        petDragPose ||
        pendingScrollX !== 0 ||
        pendingScrollY !== 0 ||
        pendingAction !== ''
    );
    const { entry, alpha } = computeEntrance(timeSec, interrupt, reduced);
    const combinedOpacity = clamp(alpha * getEffectiveOpacity(), 0, 1);
    const idleAge = idleHidden ? Math.max(0, timeSec - lastInputSec - HIDE_DELAY_SEC) : -1;
    const dotVisible = pointerStyle !== 'system' || idleHidden;
    const effectiveHint: CursorHintValue =
      pointerStyle !== 'system' && config.pointerFeedback && !idleHidden
        ? pointerFeedback.hint
        : rawCursorHint;

    const hasYarn = updateDragYarnPhysics(showDragYarn, isRealPayloadDrag, timeSec, frameDt, scale);

    // Compute tight GPU-composited bounding box for `catCanvas` (95%+ less VRAM fill rate on 4K/multi-monitor!)
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const halfPetW = Math.ceil(220 * Math.max(0.85, scale));
    const topPetH = Math.ceil(245 * Math.max(0.85, scale));
    const botPetH = Math.ceil(140 * Math.max(0.85, scale));
    const centerX = lastResult && Number.isFinite(lastResult.x) ? lastResult.x : chased.x;
    const centerY = lastResult && Number.isFinite(lastResult.y) ? lastResult.y : chased.y;

    let minX: number;
    let maxX: number;
    let minY: number;
    let maxY: number;
    if ((isDeepSleepingNow && !lastResult?.deepSleepDragging && !leftDown) || isDizzyNow) {
      // Keep catCanvas compact around the sleeping or dizzy pet even while the cursor moves across distant monitors
      minX = centerX - halfPetW;
      maxX = centerX + halfPetW;
      minY = centerY - topPetH;
      maxY = centerY + botPetH;
    } else if (lastResult?.ballActive) {
      minX = Math.min(centerX, chased.x, targetX) - halfPetW;
      maxX = Math.max(centerX, chased.x, targetX) + halfPetW;
      minY = Math.min(centerY, chased.y, targetY) - topPetH;
      maxY = Math.max(centerY, chased.y, targetY) + botPetH;
    } else {
      minX = Math.min(centerX, chased.x) - halfPetW;
      maxX = Math.max(centerX, chased.x) + halfPetW;
      minY = Math.min(centerY, chased.y) - topPetH;
      maxY = Math.max(centerY, chased.y) + botPetH;
    }

    if (lastResult?.entranceActive) {
      const spanX = Math.ceil(320 * Math.max(0.85, scale));
      const spanY = Math.ceil(340 * Math.max(0.85, scale));
      minX = Math.min(minX, chased.x - spanX);
      maxX = Math.max(maxX, chased.x + spanX);
      minY = Math.min(minY, chased.y - spanY);
    }

    if (lastResult?.idleBallPos) {
      minX = Math.min(minX, lastResult.idleBallPos.x - 110 * scale);
      maxX = Math.max(maxX, lastResult.idleBallPos.x + 110 * scale);
      minY = Math.min(minY, lastResult.idleBallPos.y - 110 * scale);
      maxY = Math.max(maxY, lastResult.idleBallPos.y + 110 * scale);
    }

    if (hasYarn && dragYarnBall) {
      minX = Math.min(minX, dragYarnBall.x - 80 * scale);
      maxX = Math.max(maxX, dragYarnBall.x + 80 * scale);
      minY = Math.min(minY, dragYarnBall.y - 80 * scale);
      maxY = Math.max(maxY, dragYarnBall.y + 80 * scale);
    }

    ensureCatCanvasBox(minX, minY, maxX - minX, maxY - minY, dpr);

    const ctx = catCanvas.getContext('2d');
    if (ctx) {
      const paintStartMs = performance.now();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, catBoxW, catBoxH);

      // Translate world coordinates into our compact GPU-positioned canvas!
      ctx.save();
      ctx.translate(-catBoxLeft, -catBoxTop);

      const result = choreography.paint(ctx, {
        screenX: chased.x,
        screenY: chased.y,
        anchorCanvasX: chased.x,
        anchorCanvasY: chased.y,
        hotspotCanvasX: targetX,
        hotspotCanvasY: targetY,
        hit: pendingHit,
        reset: pendingReset,
        species: config.species,
        coatKey: getActiveCoatKey(config),
        customColors: config.customColors,
        scale,
        distance: gap,
        drag: petDragPose,
        scrollX: pendingScrollX,
        scrollY: pendingScrollY,
        action: pendingAction,
        edge,
        margins,
        clear: config.keepControlsClear,
        clearTopRight: true,
        clearTopStrip: config.keepControlsClear,
        dotVisible,
        pointerStyle,
        idleAge,
        diameter,
        entry,
        dock,
        hint: effectiveHint,
        reducedMotion: reduced,
        nowMs,
        viewBounds: [8, 8, window.innerWidth - 8, window.innerHeight - 8],
        useExternalSleepMarks: true,
        opacity: combinedOpacity,
        idleSleepSec: config.idleSleepSec,
        idleGrooming: config.idleGrooming,
        speechlessReaction: config.speechlessReaction,
        keepOnTextCursor: config.keepOnTextCursor,
        pounceCharge: followed.pounceCharge,
        pounceIntensity: followed.pounceIntensity,
        pouncePhase: followed.pouncePhase ?? 0,
        pounceDirX: followed.pounceDirX,
        pounceDirY: followed.pounceDirY,
        disabledActions: config.disabledActions,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        sleepVariants: true,
        pettingVariants: true,
        idlePlay: !config.disabledActions.includes('rest'),
        livingMotion: true,
        pointerPressed: leftDown,
        pointerClick: pendingRawLeftDown,
        appearance: {
          renderLook: config.renderLook,
          outlineWidth: config.outlineWidth,
          stripesEnabled: config.stripesEnabled,
          stripeColor: config.stripeColor,
        },
      });

      if (hasYarn && dragYarnBall) {
        const yarnFade = dragYarnHeld
          ? 1
          : clamp((YARN_FADE_DURATION_SEC - (timeSec - dragYarnReleasedSec)) / 0.5, 0, 1);
        dragYarnBall.render(ctx, YARN_DRAG_OPACITY * yarnFade * combinedOpacity);
      }

      ctx.restore();

      const paintElapsed = performance.now() - paintStartMs;
      drawMsEma += (paintElapsed - drawMsEma) * 0.08;
      if (drawMsEma > 18.0 && CatRig.detail > 0.6) {
        CatRig.detail = 0.5;
      } else if (drawMsEma < 8.0 && CatRig.detail < 0.9) {
        CatRig.detail = 1.0;
      }

      if (Number.isFinite(result.x) && Number.isFinite(result.y)) {
        lastResult = result;
        if (result.deepSleeping || result.rawState === 'wake' || result.rawState === 'spinFall') {
          follower.snapTo(result.x, result.y, timeSec);
          chase.snapTo(result.x, result.y, timeSec);
        }
        updateSleepMarks(result.sleepMarks);
        audio.frame(result.rawState, getActiveCoatKey(config));
      } else {
        lastResult = null;
        pendingReset = true;
        scheduleNextFrame();
        return;
      }
    }

    pendingHit = 0;
    pendingRawLeftDown = false;
    pendingScrollX = 0;
    pendingScrollY = 0;
    pendingAction = '';
    pendingReset = false;

    scheduleNextFrame();
  } catch (err) {
    console.error('[overlay] tick error (recovering):', err);
    pendingHit = 0;
    pendingRawLeftDown = false;
    pendingScrollX = 0;
    pendingScrollY = 0;
    pendingAction = '';
    pendingReset = true;
    lastResult = null;
    catBoxDpr = 0;
    if (config.overlayEnabled && !config.paused && !surfaceGate.suspended && !inAppStage) {
      scheduleNextFrame();
    }
  }
}

scheduleNextFrame();
