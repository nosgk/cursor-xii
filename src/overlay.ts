import type { CursorHintValue, GlobalInputEvent, PetConfig, PointerStyle } from './engine/types';
import {
  animalRegistry,
  getActiveCoatKey,
  getAnimalScale,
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
import { YarnBall } from './engine/yarn';
import {
  createTauriAnimalBridge,
  fetchNativeConfig,
  fetchOverlayBounds,
  isTauriEnv,
  loadLocalConfig,
  pushIdleCursorHidden,
  pushOverlayStatus,
  subscribeGlobalInput,
  subscribeNativeConfig,
  type OverlayBounds,
} from './ui/tauriBridge';

const TAU = Math.PI * 2;
const HIDE_DELAY_SEC = 1.0;
const DOT_LEAD_SEC = 0.135;
const DEEP_SLEEP_SETTLE_SEC = 8.0;
const YARN_FADE_DURATION_SEC = 0.9;
const YARN_DRAG_OPACITY = 0.7; // PR #15: 70% translucent yarn during drag so selection stays readable
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const catCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const dotCanvas = document.getElementById('dot-canvas') as HTMLCanvasElement | null;
const sleepMarksEl = document.getElementById('sleep-marks') as HTMLElement | null;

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

// Real pointer position (1:1 for the dot/laser) vs chased follower position
let targetX = window.innerWidth * 0.5;
let targetY = window.innerHeight * 0.5;
let lastSampledX = targetX;
let lastSampledY = targetY;

// Button bitmask: 1=left, 2=right, 4=middle
let buttonsMask = 0;
let pendingHit: 0 | 1 | 2 | 3 = 0;
let pendingScrollX = 0;
let pendingScrollY = 0;
let pendingAction: '' | CatClipName = '';
let pendingReset = true;

// Win32 contextual cursor hint & monitor/taskbar geometry
let rawCursorHint: CursorHintValue = CursorHint.Plain;
let activeMonitorRect: ScreenRect | null = null;
let activeTaskbarBand: TaskbarBand | null = null;

// Idle pointer hiding (1s inactivity -> hide pointer & let cat catch/scoop dot)
let lastInputSec = performance.now() / 1000;
let idleHidden = false;
let pushedIdleHidden = false;

// System surface yield & stride-driven entrance after UAC / Start / Task View
const surfaceGate = new SurfaceGate();
let entrancePending = false;
let entranceStartSec: number | null = null;

// Power management & sleep hibernation (PR #13: 30 FPS eco mode + zero-draw deep sleep & pause)
let rafId: number | null = null;
let deepSleeping = false;
let sleepEnteredSec: number | null = null;
let lastCatPaintMs = 0;
let lastTickSec = performance.now() / 1000;
let lastResult: OverlayPaintResult | null = null;
let lastMarksAnchor: SleepMarksPlacement | null = null;
let dotCanvasDirty = false;
let lastReportedStatus: 'active' | 'sleeping' | 'paused' | null = null;

// Desktop translucent dragging yarn ball (SpaceX-Vision desktop.js + PR #15 70% opacity)
let dragYarnBall: YarnBall | null = null;
let dragYarnHeld = false;
let dragYarnReleasedSec = -10;

const follower = new SpeedFollower();
const chase = new ChasePosition();
const dragRecognizer = new DragGestureRecognizer();
const pointerFeedback = new PointerFeedbackController();

const choreography = new OverlayChoreography({
  onHit: ({ side }) => {
    if (config.paused || surfaceGate.suspended) return;
    audio.paw(side, getActiveCoatKey(config));
  },
  onMeow: ({ loud }) => {
    if (config.paused || surfaceGate.suspended) return;
    audio.meow(loud, getActiveCoatKey(config));
  },
  onState: ({ state, prev }) => {
    if (config.paused || surfaceGate.suspended) return;
    audio.onStateChange(state, prev, getActiveCoatKey(config));
  },
});

function getEffectivePointerStyle(): PointerStyle {
  if (config.pointerStyle === 'laser' || config.pointerStyle === 'dot' || config.pointerStyle === 'system') {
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
  syncActiveAnimal(config.species, config.customColors);
  audio.setEnabled(config.soundEnabled);
  audio.setVolume(config.volume);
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
    sleepMarksEl.style.transform = `translate(${placement.x}px, ${placement.y}px) scale(${placement.scale})`;
    sleepMarksEl.hidden = false;
    lastMarksAnchor = { ...placement };
  }
  if (!lastMarksAnchor || Math.abs(placement.opacity - lastMarksAnchor.opacity) > 0.005) {
    sleepMarksEl.style.opacity = String(clamp(placement.opacity, 0, 1));
    if (lastMarksAnchor) lastMarksAnchor.opacity = placement.opacity;
  }
}

function clearCanvas(cv: HTMLCanvasElement | null): void {
  if (!cv) return;
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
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
  reportOverlayStatus('paused');
}

function resizeOverlay(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(window.innerWidth * dpr);
  const h = Math.round(window.innerHeight * dpr);
  catCanvas.width = w;
  catCanvas.height = h;
  if (dotCanvas) {
    dotCanvas.width = w;
    dotCanvas.height = h;
  }
  dotCanvasDirty = false;
  if (config.overlayEnabled && !config.paused && !surfaceGate.suspended) {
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

function handleGlobalEvent(ev: GlobalInputEvent): void {
  const nowSec = performance.now() / 1000;

  if (ev.kind === 'bounds' && ev.overlayBounds) {
    const [bx, by, bw, bh, bsf] = ev.overlayBounds;
    bounds = { x: bx, y: by, width: bw, height: bh, scaleFactor: bsf || 1 };
    resizeOverlay();
    return;
  }

  if (ev.kind === 'elevated_window') {
    return;
  }

  if (ev.kind === 'surface') {
    const prevSuspended = surfaceGate.suspended;
    surfaceGate.observe(ev.surfaceCovered ?? null, nowSec, buttonsMask);
    if (prevSuspended !== surfaceGate.suspended) {
      if (surfaceGate.suspended) {
        buttonsMask = 0;
        stopOverlaySession();
      } else {
        entrancePending =
          config.overlayEnabled && !config.paused && getEffectivePointerStyle() !== 'system';
        lastInputSec = nowSec;
        wakeLoop();
      }
    }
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
      if (config.overlayEnabled && !config.paused && !surfaceGate.suspended && !deepSleeping) {
        scheduleNextFrame();
      }
    }
    return;
  }

  if (config.paused || !config.overlayEnabled || surfaceGate.suspended) return;

  const { x: localX, y: localY } = toLocalCoord(ev.x, ev.y);

  switch (ev.kind) {
    case 'move':
      if (Math.hypot(localX - targetX, localY - targetY) > 0.25) {
        markInputNow(nowSec);
      }
      targetX = localX;
      targetY = localY;
      break;
    case 'left_down':
      targetX = localX;
      targetY = localY;
      buttonsMask |= 1;
      markInputNow(nowSec);
      if (config.reactClicks) pendingHit = 1;
      break;
    case 'left_up':
      buttonsMask &= ~1;
      markInputNow(nowSec);
      break;
    case 'right_down':
      targetX = localX;
      targetY = localY;
      buttonsMask |= 2;
      markInputNow(nowSec);
      if (config.reactClicks && !dragRecognizer.dragging) pendingHit = 2;
      break;
    case 'right_up':
      buttonsMask &= ~2;
      markInputNow(nowSec);
      break;
    case 'middle_down':
      targetX = localX;
      targetY = localY;
      buttonsMask |= 4;
      markInputNow(nowSec);
      if (config.reactClicks && !dragRecognizer.dragging) pendingHit = 3;
      break;
    case 'middle_up':
      buttonsMask &= ~4;
      markInputNow(nowSec);
      break;
    case 'wheel':
      markInputNow(nowSec);
      if (config.reactScroll && !dragRecognizer.dragging) {
        const dy = typeof ev.delta === 'number' && Number.isFinite(ev.delta) ? ev.delta : 0;
        const dx = typeof ev.deltaX === 'number' && Number.isFinite(ev.deltaX) ? ev.deltaX : 0;
        pendingScrollX += dx;
        pendingScrollY += dy || (dx === 0 ? 120 : 0);
      }
      break;
    case 'busy':
      if (config.reactBusyCursor) {
        choreography.setLoading(Boolean(ev.busy));
        wakeLoop();
      }
      break;
    case 'volume':
      if (config.reactSystemVolume) {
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

// Standalone browser preview support when opening /overlay.html outside Tauri
if (!isTauriEnv()) {
  window.addEventListener('pointermove', (e) => {
    const nowSec = performance.now() / 1000;
    targetX = e.clientX;
    targetY = e.clientY;
    markInputNow(nowSec);
  });
  window.addEventListener('pointerdown', (e) => {
    const nowSec = performance.now() / 1000;
    targetX = e.clientX;
    targetY = e.clientY;
    buttonsMask |= e.button === 0 ? 1 : e.button === 2 ? 2 : 4;
    markInputNow(nowSec);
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
  if (config.overlayEnabled && !config.paused && !surfaceGate.suspended) {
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
  if (config.overlayEnabled && !config.paused) {
    wakeLoop();
  } else {
    stopOverlaySession();
  }

  await subscribeNativeConfig((nextCfg) => {
    const prevSpecies = config.species;
    const wasActive = config.overlayEnabled && !config.paused;
    config = nextCfg;
    if (nextCfg.species !== prevSpecies) audio.swapCoat(getActiveCoatKey(nextCfg));
    syncAudio();
    const isActive = config.overlayEnabled && !config.paused;
    if (!isActive && wasActive) {
      stopOverlaySession();
    } else if (isActive) {
      if (!config.hidePointerOnIdle && idleHidden) {
        idleHidden = false;
        syncIdleCursorNative(false);
      }
      wakeLoop();
    }
  });

  await subscribeGlobalInput((ev) => {
    handleGlobalEvent(ev);
  });
})();

function computeEntrance(timeSec: number, interrupt: boolean, reduced: boolean): { entry: number; alpha: number } {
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

function drawPointerDotLayer(timeSec: number, reduced: boolean, dragging: boolean): void {
  if (!dotCanvas) return;
  const ctx = dotCanvas.getContext('2d');
  if (!ctx) return;

  const pointerStyle = getEffectivePointerStyle();
  const hideForLaserDrag = pointerStyle === 'laser' && dragging && config.dragYarn;
  const showDot =
    config.overlayEnabled &&
    !config.paused &&
    !surfaceGate.suspended &&
    pointerStyle !== 'system' &&
    !idleHidden &&
    !hideForLaserDrag;

  const showHotspotCompanion =
    config.overlayEnabled &&
    !config.paused &&
    !surfaceGate.suspended &&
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

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  dotCanvasDirty = true;

  const pressed = buttonsMask !== 0;
  const diameter = clamp(Math.round(config.dotDiameter || 6), 4, 8);

  if (showDot) {
    const drawStyle = pointerStyle === 'laser' ? 'laser' : 'dot';
    if (config.pointerFeedback) {
      pointerFeedback.sample(targetX, targetY, timeSec, pressed, () => rawCursorHint);
      pointerFeedback.animate(timeSec, pressed, reduced);
      pointerFeedback.glyph.draw(ctx, targetX, targetY, diameter, pointerFeedback.offset, drawStyle);
    } else {
      pointerFeedback.reset();
      pointerFeedback.glyph.draw(ctx, targetX, targetY, diameter, 0, drawStyle);
    }
    return;
  }

  pointerFeedback.reset();

  // Subtle precision click dot when system pointer leads ahead of the cat
  if (showHotspotCompanion && lastResult) {
    const away = Math.hypot(targetX - lastResult.x, targetY - lastResult.y);
    const dotAlpha = Math.min(0.45, (away - 48) / 110);
    const grad = ctx.createRadialGradient(targetX, targetY, 0.5, targetX, targetY, 6.5);
    grad.addColorStop(0, `rgba(110, 110, 108, ${dotAlpha})`);
    grad.addColorStop(1, 'rgba(110, 110, 108, 0)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(targetX, targetY, 6.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function updateAndDrawDragYarn(
  ctx: CanvasRenderingContext2D,
  held: boolean,
  timeSec: number,
  dt: number,
  scale: number,
  baseOpacity: number
): boolean {
  if (!config.dragYarn) {
    dragYarnBall = null;
    dragYarnHeld = false;
    return false;
  }

  if (held && !dragYarnHeld) {
    dragYarnHeld = true;
    dragYarnBall = new YarnBall(targetX, targetY + 14 * scale, clamp(0.92 * scale, 0.65, 1.35));
    dragYarnBall.startDrag(targetX, targetY);
  } else if (!held && dragYarnHeld) {
    dragYarnHeld = false;
    dragYarnReleasedSec = timeSec;
    dragYarnBall?.endDrag(false);
  }

  if (!dragYarnBall) return false;

  if (dragYarnHeld) {
    dragYarnBall.setVisualScale(clamp(0.92 * scale, 0.65, 1.35));
    dragYarnBall.carry(targetX, targetY + 14 * scale, dt, 0.68, window.innerWidth, window.innerHeight);
    dragYarnBall.render(ctx, YARN_DRAG_OPACITY * baseOpacity);
    return true;
  }

  const sinceDrop = timeSec - dragYarnReleasedSec;
  if (sinceDrop >= YARN_FADE_DURATION_SEC) {
    dragYarnBall = null;
    return false;
  }

  dragYarnBall.update(dt, window.innerWidth, window.innerHeight, false);
  const fade = clamp((YARN_FADE_DURATION_SEC - sinceDrop) / 0.5, 0, 1);
  dragYarnBall.render(ctx, YARN_DRAG_OPACITY * fade * baseOpacity);
  return true;
}

function tick(nowMs: number): void {
  rafId = null;
  const timeSec = nowMs / 1000;
  const frameDt = clamp(timeSec - lastTickSec, 0.001, 0.05);
  lastTickSec = timeSec;
  const reduced = isReducedMotion();

  if (!config.overlayEnabled || config.paused || surfaceGate.suspended) {
    if (lastResult !== null || pushedIdleHidden || dotCanvasDirty) {
      stopOverlaySession();
    }
    return;
  }

  // Detect idle hiding threshold (1 second of inactivity with no buttons held)
  const moved = targetX !== lastSampledX || targetY !== lastSampledY;
  const hasInput = moved || pendingHit !== 0 || pendingScrollX !== 0 || pendingScrollY !== 0;
  if (hasInput || buttonsMask !== 0) {
    lastInputSec = timeSec;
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
    deepSleeping = false;
    lastCatPaintMs = 0;
  }

  const held = dragRecognizer.sample(targetX, targetY, (buttonsMask & 1) !== 0, timeSec);

  // 1. Paint pointer dot / glowing red laser layer at display refresh rate when visible
  drawPointerDotLayer(timeSec, reduced, held);

  // 2. Dual-rate & Low-Power (30 FPS) cadence + PR #13 Zero-Draw Deep Sleep hibernation
  const dragYarnActive = Boolean(dragYarnBall);
  const isSleepingQuiet =
    Boolean(lastResult?.sleeping) &&
    !lastResult?.ballActive &&
    !lastResult?.groomingActive &&
    !lastResult?.speechlessActive &&
    !dragYarnActive &&
    !hasInput &&
    buttonsMask === 0 &&
    timeSec - lastInputSec > HIDE_DELAY_SEC &&
    !entrancePending &&
    entranceStartSec === null;

  if (isSleepingQuiet) {
    if (sleepEnteredSec === null) sleepEnteredSec = timeSec;
    if (timeSec - sleepEnteredSec >= DEEP_SLEEP_SETTLE_SEC) {
      // PR #13: Hold the sleeping pose and stop RAF completely until input arrives!
      deepSleeping = true;
      reportOverlayStatus('sleeping');
      return;
    }
  } else {
    sleepEnteredSec = null;
    reportOverlayStatus('active');
  }

  const activeIntervalMs = config.lowPowerMode ? 33.3 : 15;
  const minIntervalMs = isSleepingQuiet ? 125 : activeIntervalMs;
  if (!pendingReset && nowMs - lastCatPaintMs < minIntervalMs) {
    scheduleNextFrame();
    return;
  }
  lastCatPaintMs = nowMs;

  const followed = follower.advance(targetX, targetY, timeSec, config.followSpeed, held);
  const chased = chase.sample(followed.x, followed.y, timeSec, held || buttonsMask !== 0);

  const scale = getOverlayScale();
  const gap = clamp(config.pointerGap || 0, 0, 60);
  const diameter = clamp(Math.round(config.dotDiameter || 6), 4, 8);
  const pointerStyle = getEffectivePointerStyle();

  // Compute per-monitor margins and taskbar clearance band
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
      held ||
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

  const ctx = catCanvas.getContext('2d');
  if (ctx) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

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
      drag: held,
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
    });

    updateAndDrawDragYarn(ctx, held, timeSec, frameDt, scale, combinedOpacity);

    lastResult = result;
    updateSleepMarks(result.sleepMarks);
    audio.frame(result.rawState, getActiveCoatKey(config));
  }

  pendingHit = 0;
  pendingScrollX = 0;
  pendingScrollY = 0;
  pendingAction = '';
  pendingReset = false;

  scheduleNextFrame();
}

scheduleNextFrame();
