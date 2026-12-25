import './styles/main.css';
import type { ActionId, PetConfig, SpeciesId } from './engine/types';
import {
  CatController,
  CatRig,
  COAT_ORDER,
  controllerStateToAction,
  getActiveCoatKey,
  getCoatMeta,
  type CatFrame,
} from './engine/catRuntime';
import { PetAudio } from './engine/audio';
import { YarnBall } from './engine/yarn';
import { HeaderController } from './ui/header';
import { DesktopFileLayer } from './ui/desktopFile';
import { PlayView } from './ui/playView';
import { SpriteSheetView } from './ui/sheetView';
import { DesktopView } from './ui/desktopView';
import { SquareView } from './ui/squareView';
import {
  fetchNativeConfig,
  loadLocalConfig,
  pushNativeConfig,
  subscribeNativeConfig,
  triggerNativePauseToggle,
} from './ui/tauriBridge';

type AppView = 'play' | 'sheet' | 'desktop' | 'square';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

let config: PetConfig = loadLocalConfig();
let currentView: AppView = 'play';

const catCanvas = document.getElementById('cat') as HTMLCanvasElement;
const overCanvas = document.getElementById('over') as HTMLCanvasElement;
const audio = new PetAudio();

const navPills = document.querySelectorAll<HTMLAnchorElement>('#main-nav .nav-pill');
const viewEls: Record<AppView, HTMLElement> = {
  play: document.getElementById('view-play') as HTMLElement,
  sheet: document.getElementById('view-sheet') as HTMLElement,
  desktop: document.getElementById('view-desktop') as HTMLElement,
  square: document.getElementById('view-square') as HTMLElement,
};

function getLiveScale(): number {
  const base =
    currentView === 'sheet'
      ? 0.66
      : window.innerWidth <= 520
        ? 0.88
        : 0.94;
  return base * clamp(config.scale, 0.5, 2.0);
}

const initX = window.innerWidth * 0.48;
const initY = window.innerHeight * 0.42;

const catCtrl = CatController.create({
  x: initX,
  y: initY,
  scale: getLiveScale(),
  width: window.innerWidth,
  height: window.innerHeight,
  reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
});

const yarn = new YarnBall(
  Math.max(72, window.innerWidth * 0.28),
  Math.max(150, window.innerHeight * 0.54)
);

// Interactive & Locking State
let loadLocked = false;
let dragDemoLocked = false;
let dragDemoPhase: 'approach' | 'drag' = 'approach';
let dragDemoAngle = 0.6;
let dragDemoTarget = { x: yarn.x, y: yarn.y };
let fileDragging = false;
let yarnPointerId: number | null = null;
let lastVolumeMeowAt = 0;

// Prevent mouse hover noise after clicking Rest/dock buttons from immediately cancelling the action
let suppressStageHoverAnchor: { x: number; y: number } | null = null;
let lastPointerClient = { x: initX, y: initY };

// Wire CatController events to PetAudio
catCtrl.on('hit', ({ side }) => {
  if (config.paused) return;
  audio.playPawTap(side === 'both');
});

catCtrl.on('meow', ({ loud }) => {
  if (config.paused) return;
  audio.playMeow(loud, getCoatMeta(config.species).voicePitch);
});

catCtrl.on('state', ({ state, prev }) => {
  if (config.paused) return;
  if (state === 'purr360' && prev !== 'purr360') audio.playPurr();
  else if (state === 'spinFall' && prev !== 'spinFall') audio.playDizzy();
  else if (state === 'roll' && prev !== 'roll') audio.playRoll();
});

function syncAudioSettings(): void {
  audio.setEnabled(config.soundEnabled);
  audio.setVolume(config.volume);
}

function applyConfigPatch(patch: Partial<PetConfig>, syncNative = true): void {
  config = { ...config, ...patch };
  onConfigUpdated(syncNative);
}

function applyCustomColorPatch(patch: Partial<PetConfig['customColors']>): void {
  config = {
    ...config,
    customColors: { ...config.customColors, ...patch },
  };
  onConfigUpdated(true);
}

function stopDragDemo(dropGrip = true): void {
  if (!dragDemoLocked) return;
  dragDemoLocked = false;
  if (dropGrip && !yarn.dragging && !fileDragging) {
    catCtrl.drop();
  }
}

function startDragDemo(): void {
  dragDemoLocked = true;
  dragDemoPhase = 'approach';
  dragDemoTarget = { x: yarn.x, y: yarn.y };
  catCtrl.pointerMove(yarn.x, yarn.y + yarn.radius * 0.78, performance.now());
}

function handleDockAction(action: ActionId): void {
  if (action === 'load') {
    loadLocked = !loadLocked;
    catCtrl.setLoading(loadLocked);
    if (loadLocked) {
      stopDragDemo(true);
      suppressStageHoverAnchor = { ...lastPointerClient };
    }
    return;
  }

  if (action === 'drag') {
    if (dragDemoLocked) {
      stopDragDemo(true);
    } else {
      startDragDemo();
    }
    return;
  }

  // Any other explicit dock action exits Drag yarn lock
  stopDragDemo(true);

  switch (action) {
    case 'move':
      suppressStageHoverAnchor = null;
      catCtrl.trigger('walk');
      break;
    case 'left':
      catCtrl.trigger('pawLeft');
      break;
    case 'right':
      catCtrl.trigger('pawRight');
      break;
    case 'both':
      catCtrl.trigger('pawBoth');
      break;
    case 'scroll':
      catCtrl.trigger('roll');
      break;
    case 'volume': {
      playView.showVolumeBar(3400);
      const loud = config.soundEnabled ? config.volume : 0;
      catCtrl.meow(loud);
      break;
    }
    case 'gentle':
      suppressStageHoverAnchor = { ...lastPointerClient };
      catCtrl.trigger('purr360');
      break;
    case 'hard':
      suppressStageHoverAnchor = { ...lastPointerClient };
      catCtrl.trigger('spinFall');
      break;
    case 'rest':
      suppressStageHoverAnchor = { ...lastPointerClient };
      catCtrl.trigger('sit');
      break;
  }
}

const header = new HeaderController({
  onSelectSpecies: (species: SpeciesId) => {
    applyConfigPatch({ species });
    catCtrl.meow(config.soundEnabled ? Math.max(0.35, config.volume) : 0);
  },
  onToggleSound: () => {
    applyConfigPatch({ soundEnabled: !config.soundEnabled });
  },
});

new DesktopFileLayer((ev) => {
  const now = performance.now();
  if (ev.dragging) {
    stopDragDemo(false);
    fileDragging = true;
    catCtrl.pointerMove(ev.x, ev.y, now);
    catCtrl.grab({ height: 4, dy: 24 });
  } else {
    fileDragging = false;
    if (!yarn.dragging && !dragDemoLocked) {
      catCtrl.drop();
    }
  }
});

const playView = new PlayView({
  onActionClick: (action) => {
    handleDockAction(action);
  },
  onVolumeChange: ({ volume, clientX, clientY, dragging }) => {
    stopDragDemo(true);
    applyConfigPatch({ volume, soundEnabled: volume > 0.01 });
    const now = performance.now();
    // Bring the cat smoothly beside the vertical slider thumb
    const catTargetX = clamp(clientX + 94, 110, Math.max(120, window.innerWidth - 52));
    const catTargetY = clamp(clientY, 108, Math.max(120, window.innerHeight - 160));
    catCtrl.pointerMove(catTargetX, catTargetY, now);

    if (!dragging || now - lastVolumeMeowAt > 140 || volume <= 0.02 || volume >= 0.98) {
      lastVolumeMeowAt = now;
      catCtrl.meow(volume);
    }
  },
});

const sheetView = new SpriteSheetView();

const desktopView = new DesktopView({
  onConfigChange: (patch) => applyConfigPatch(patch),
  onCustomColorChange: (patch) => applyCustomColorPatch(patch),
  onTestMeow: () => {
    catCtrl.meow(config.soundEnabled ? Math.max(0.45, config.volume) : 0);
  },
  onTogglePause: async () => {
    const res = await triggerNativePauseToggle();
    if (res === null) {
      applyConfigPatch({ paused: !config.paused });
    } else {
      applyConfigPatch({ paused: res }, false);
    }
  },
});

const squareView = new SquareView({
  onAction: (action) => handleDockAction(action),
  onCycleSpecies: () => {
    const idx = COAT_ORDER.indexOf(config.species);
    const next = COAT_ORDER[(idx + 1) % COAT_ORDER.length];
    applyConfigPatch({ species: next });
    squareView.rebuild(config);
  },
});

function onConfigUpdated(syncNative: boolean): void {
  syncAudioSettings();
  catCtrl.setScale(getLiveScale());
  header.sync(config);
  playView.syncVolume(config);
  sheetView.markDirty();
  if (currentView === 'desktop') {
    desktopView.sync(config);
  }
  const isLiveCursor = currentView === 'play' || currentView === 'sheet' || currentView === 'square';
  document.documentElement.classList.toggle('live', isLiveCursor && !config.paused);
  if (syncNative) {
    void pushNativeConfig(config);
  }
}

function resolveRouteFromHash(): AppView {
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'sheet') return 'sheet';
  if (hash === 'desktop' || hash === 'win11') return 'desktop';
  if (hash === 'x' || hash === 'x-sheet' || hash === 'x-mechanism') return 'square';
  return 'play';
}

function syncRoute(): void {
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  currentView = resolveRouteFromHash();

  for (const [k, el] of Object.entries(viewEls)) {
    el.classList.toggle('active', k === currentView);
  }
  navPills.forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.view === currentView);
  });

  const isLiveCursor = currentView === 'play' || currentView === 'sheet' || currentView === 'square';
  document.documentElement.classList.toggle('live', isLiveCursor && !config.paused);
  document.documentElement.classList.toggle('play', currentView === 'play');
  document.documentElement.classList.toggle('post', currentView === 'square');
  catCtrl.setScale(getLiveScale());

  if (currentView !== 'play') {
    stopDragDemo(true);
    playView.hideVolumeBar();
  }

  if (currentView === 'desktop') {
    desktopView.sync(config);
  } else if (currentView === 'square') {
    if (hash === 'x-sheet') squareView.setTab('sheet', config);
    else if (hash === 'x-mechanism') squareView.setTab('mechanism', config);
    else squareView.setTab('play', config);
  }
}

window.addEventListener('hashchange', syncRoute);

// Canvas sizing & viewport bounds
function resizeCanvases(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(window.innerWidth * dpr);
  const h = Math.round(window.innerHeight * dpr);
  for (const cv of [catCanvas, overCanvas]) {
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
  }
  catCtrl.setBounds(window.innerWidth, window.innerHeight);
  catCtrl.setScale(getLiveScale());
  yarn.repositionIfNeeded(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', resizeCanvases);
resizeCanvases();

// ==================== UNIFIED MOUSE + TOUCH GESTURE ENGINE ====================
// Mirrors CatController.attach() exact touch semantics (44px touchLift, 480ms long-press,
// 2-finger tap/swipe scroll, 3-finger both-paws, coalesced shake events) while cleanly
// isolating UI controls (#topbar, #moves, #vol, .file, .mm, .mw) and Yarn Ball dragging.

const TOUCH_LIFT = 44;
const TOUCH_SLOP = 10;
const LONG_PRESS_MS = 480;

interface TouchTrack {
  x0: number;
  y0: number;
  x: number;
  y: number;
  t: number;
  drag: boolean;
  done: boolean;
}

const activeTouches = new Map<number, TouchTrack>();
let primaryTouch: TouchTrack | null = null;
let pairGesture: { x: number; y: number; moved: boolean; three?: boolean } | null = null;
let longPressTimer = 0;
let lastRightAt = -1e9;

function eventTime(e: Event): number {
  return e.timeStamp > 0 ? e.timeStamp : performance.now();
}

function eachCoalesced(e: PointerEvent, fn: (pe: PointerEvent) => void): void {
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
  if (list && list.length > 0) {
    for (const q of list) fn(q);
  } else {
    fn(e);
  }
}

function isInteractiveUiTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  return Boolean(
    el.closest('#topbar, #moves, #vol, .file, .mm, .mw, #cats-wrap, .restore-pill, button, a, input, select, textarea')
  );
}

function triggerRightPaw(x: number, y: number, t: number): void {
  if (t - lastRightAt < 60) return;
  lastRightAt = t;
  catCtrl.press('right', x, y, t);
}

function clearTouchState(): void {
  activeTouches.clear();
  primaryTouch = null;
  pairGesture = null;
  window.clearTimeout(longPressTimer);
  longPressTimer = 0;
}

window.addEventListener(
  'pointermove',
  (e) => {
    const t = eventTime(e);

    // 1. Active manual Yarn Ball drag (mouse or touch)
    if (yarn.dragging && (yarnPointerId === null || e.pointerId === yarnPointerId)) {
      yarn.moveDrag(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
      catCtrl.pointerMove(yarn.x, yarn.y + yarn.radius * 0.78, t);
      return;
    }

    if (fileDragging || playView.isVolumeDragging) return;
    if (currentView === 'desktop') return;

    // 2. Touch gestures on Play stage
    if (e.pointerType === 'touch') {
      if (currentView !== 'play') return;
      const p = activeTouches.get(e.pointerId);
      if (!p) return;

      if (pairGesture) {
        const dx = p.x - e.clientX;
        const dy = p.y - e.clientY;
        p.x = e.clientX;
        p.y = e.clientY;
        if (!pairGesture.moved && Math.hypot(p.x - p.x0, p.y - p.y0) > TOUCH_SLOP) {
          pairGesture.moved = true;
        }
        if (pairGesture.moved) {
          stopDragDemo(true);
          catCtrl.scroll(dx, dy, t);
        }
        return;
      }

      if (p !== primaryTouch) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!p.drag && Math.hypot(p.x - p.x0, p.y - p.y0) > TOUCH_SLOP) {
        p.drag = true;
        window.clearTimeout(longPressTimer);
        stopDragDemo(true);
      }
      if (p.drag) {
        eachCoalesced(e, (q) => {
          catCtrl.pointerMove(q.clientX, Math.max(72, q.clientY - TOUCH_LIFT), eventTime(q));
        });
      }
      return;
    }

    // 3. Mouse / Pen pointer tracking
    lastPointerClient = { x: e.clientX, y: e.clientY };

    // While Drag yarn demo is locked, passive mouse hover does NOT break the lock!
    if (dragDemoLocked) return;

    // After clicking Rest / Shake / Load on dock, require genuine movement before waking/cancelling
    if (suppressStageHoverAnchor) {
      const movedFromAnchor = Math.hypot(
        e.clientX - suppressStageHoverAnchor.x,
        e.clientY - suppressStageHoverAnchor.y
      );
      if (movedFromAnchor < 22 || isInteractiveUiTarget(e.target)) {
        return;
      }
      suppressStageHoverAnchor = null;
    }

    eachCoalesced(e, (q) => {
      catCtrl.pointerMove(q.clientX, q.clientY, eventTime(q));
    });
  },
  { passive: true }
);

window.addEventListener('pointerdown', (e) => {
  const t = eventTime(e);
  if (currentView === 'desktop') return;

  // Never trigger stage clicks/swats when interacting with header, dock, volume bar, or desktop files
  if (isInteractiveUiTarget(e.target)) return;

  const isTouch = e.pointerType === 'touch';

  // Check manual Yarn Ball grab on Play view
  if (currentView === 'play' && (isTouch || e.button === 0)) {
    if (yarn.hitTest(e.clientX, e.clientY, isTouch)) {
      stopDragDemo(false);
      suppressStageHoverAnchor = null;
      yarnPointerId = e.pointerId;
      yarn.startDrag(e.clientX, e.clientY);
      const liveScale = getLiveScale();
      catCtrl.pointerMove(yarn.x, yarn.y + yarn.radius * 0.78, t);
      catCtrl.grab({ height: 22 / liveScale, dy: yarn.radius * 0.78 });
      return;
    }
  }

  // On Play stage, tapping empty space unlocks Drag yarn demo & Rest hover suppression
  if (currentView === 'play') {
    stopDragDemo(true);
    suppressStageHoverAnchor = null;
  }

  if (!isTouch) {
    lastPointerClient = { x: e.clientX, y: e.clientY };
    if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
      triggerRightPaw(e.clientX, e.clientY, t);
    } else if (e.button === 1) {
      e.preventDefault();
      catCtrl.press('both', e.clientX, e.clientY, t);
    } else if (e.button === 0) {
      catCtrl.press('left', e.clientX, e.clientY, t);
    }
    return;
  }

  // Touch gesture state machine on Play view (1-finger tap/drag/long-press, 2-finger right/scroll, 3-finger both)
  if (currentView !== 'play') return;

  const p: TouchTrack = {
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
    t,
    drag: false,
    done: false,
  };
  activeTouches.set(e.pointerId, p);
  window.clearTimeout(longPressTimer);

  if (activeTouches.size === 1) {
    primaryTouch = p;
    longPressTimer = window.setTimeout(() => {
      if (primaryTouch !== p || p.drag) return;
      catCtrl.pointerMove(p.x, Math.max(72, p.y - TOUCH_LIFT), performance.now());
      longPressTimer = window.setTimeout(() => {
        if (primaryTouch === p && !p.drag && !p.done) {
          p.done = true;
          triggerRightPaw(p.x, Math.max(72, p.y - TOUCH_LIFT), performance.now());
        }
      }, LONG_PRESS_MS - 160);
    }, 160);
  } else if (
    activeTouches.size === 2 &&
    primaryTouch &&
    !primaryTouch.drag &&
    !primaryTouch.done &&
    p.t - primaryTouch.t < 320
  ) {
    primaryTouch.done = p.done = true;
    pairGesture = { x: primaryTouch.x, y: primaryTouch.y, moved: false };
  } else if (activeTouches.size === 3 && pairGesture && !pairGesture.moved) {
    pairGesture.three = true;
  }
});

window.addEventListener('pointerup', (e) => {
  const t = eventTime(e);

  if (yarn.dragging && (yarnPointerId === null || e.pointerId === yarnPointerId)) {
    yarn.endDrag();
    yarnPointerId = null;
    if (!dragDemoLocked && !fileDragging) {
      catCtrl.drop();
    }
    return;
  }

  const p = activeTouches.get(e.pointerId);
  if (!p) return;
  activeTouches.delete(e.pointerId);

  if (pairGesture) {
    if (!pairGesture.moved) {
      pairGesture.moved = true;
      if (pairGesture.three) {
        catCtrl.press('both', pairGesture.x, pairGesture.y, t);
      } else {
        triggerRightPaw(pairGesture.x, pairGesture.y, t);
      }
    }
    if (activeTouches.size === 0) {
      pairGesture = null;
      primaryTouch = null;
    }
    return;
  }

  if (p !== primaryTouch) return;
  window.clearTimeout(longPressTimer);
  primaryTouch = null;
  if (!p.drag && !p.done && t - p.t < LONG_PRESS_MS) {
    catCtrl.press('left', p.x, p.y, t);
  }
});

window.addEventListener('pointercancel', (e) => {
  if (yarn.dragging && (yarnPointerId === null || e.pointerId === yarnPointerId)) {
    yarn.endDrag();
    yarnPointerId = null;
    if (!dragDemoLocked && !fileDragging) catCtrl.drop();
  }
  if (activeTouches.delete(e.pointerId)) {
    clearTouchState();
  }
  catCtrl.pointerLeave();
});

window.addEventListener('mousedown', (e) => {
  if (e.button === 1 && currentView === 'play') {
    e.preventDefault();
  }
});

window.addEventListener('contextmenu', (e) => {
  const target = e.target as HTMLElement;
  if (currentView === 'play' && !target.closest('.file, .mm, .mw, input, textarea')) {
    e.preventDefault();
  }
});

window.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || currentView !== 'play') return;
    stopDragDemo(true);
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1;
    catCtrl.scroll(e.deltaX * k, e.deltaY * k, eventTime(e));
  },
  { passive: true }
);

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (e.key === 'l' || e.key === 'L') {
    handleDockAction('load');
  } else if (e.key === 'm' || e.key === 'M') {
    handleDockAction('volume');
  } else {
    const volKey = /Volume(Up|Down|Mute)$/.exec(e.key || '') || /Volume(Up|Down|Mute)$/.exec(e.code || '');
    if (volKey) {
      const loud = volKey[1] === 'Up' ? 1 : 0;
      if (currentView === 'play') playView.showVolumeBar(3000);
      catCtrl.meow(loud);
    }
  }
});

document.documentElement.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'touch') catCtrl.pointerLeave();
});

window.addEventListener('blur', () => {
  clearTouchState();
  catCtrl.pointerLeave();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTouchState();
    catCtrl.pointerLeave();
  }
});

// Sync with Tauri native backend if available
void (async () => {
  const nativeCfg = await fetchNativeConfig();
  if (nativeCfg) {
    config = nativeCfg;
    onConfigUpdated(false);
    syncRoute();
  }
  await subscribeNativeConfig((nextCfg) => {
    config = nextCfg;
    onConfigUpdated(false);
    syncRoute();
  });
})();

syncAudioSettings();
header.sync(config);
syncRoute();

// ==================== MAIN 60FPS ANIMATION LOOP ====================
let lastFrameTime = performance.now();

function updateDragYarnDemo(dt: number, now: number, prevFrame: CatFrame | null): void {
  if (!dragDemoLocked || currentView !== 'play') return;

  const W = window.innerWidth;
  const H = window.innerHeight;
  const liveScale = getLiveScale();
  const minX = Math.min(W * 0.22, 86);
  const maxX = Math.max(minX + 60, W - minX);
  const minY = 128;
  const bottomDock = W <= 1080 ? 238 : 168;
  const maxY = Math.max(minY + 60, H - bottomDock);

  const yarnFloorY = yarn.y + yarn.radius * 0.78;

  if (dragDemoPhase === 'approach') {
    catCtrl.pointerMove(yarn.x, yarnFloorY, now);
    const dist = prevFrame
      ? Math.hypot(prevFrame.x - yarn.x, prevFrame.y - yarnFloorY)
      : 999;
    if (dist < 105 * liveScale || (prevFrame && prevFrame.away < 28)) {
      dragDemoPhase = 'drag';
      dragDemoTarget = { x: yarn.x, y: yarnFloorY };
      catCtrl.grab({ height: 22 / liveScale, dy: yarn.radius * 0.78 });
    }
    return;
  }

  // Smooth autonomous wandering loop while holding the yarn ball
  dragDemoAngle += dt * 0.62;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rx = Math.max(36, (maxX - minX) * 0.42);
  const ry = Math.max(36, (maxY - minY) * 0.38);

  const goalX = cx + Math.sin(dragDemoAngle) * rx;
  const goalY = cy + Math.sin(dragDemoAngle * 1.45 + 0.6) * ry;
  const follow = 1 - Math.exp(-dt * 2.1);
  dragDemoTarget.x += (goalX - dragDemoTarget.x) * follow;
  dragDemoTarget.y += (goalY - dragDemoTarget.y) * follow;

  catCtrl.pointerMove(dragDemoTarget.x, dragDemoTarget.y, now);
  if (!prevFrame?.grip?.on) {
    catCtrl.grab({ height: 22 / liveScale, dy: yarn.radius * 0.78 });
  }
}

let lastCatFrame: CatFrame | null = null;

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const catCtx = catCanvas.getContext('2d');
  const overCtx = overCanvas.getContext('2d');

  if (!config.paused) {
    updateDragYarnDemo(dt, now, lastCatFrame);
    lastCatFrame = catCtrl.update(dt, now);

    // Couple YarnBall directly to the cat's physical gripping paws during autonomous Drag yarn demo
    if (
      currentView === 'play' &&
      dragDemoLocked &&
      dragDemoPhase === 'drag' &&
      lastCatFrame.grip &&
      lastCatFrame.grip.g > 0.08
    ) {
      yarn.followGrip(
        lastCatFrame.grip.x,
        lastCatFrame.grip.y - yarn.radius * 0.78,
        Math.min(1, lastCatFrame.grip.g * 0.72 + 0.22),
        window.innerWidth,
        window.innerHeight
      );
    }
  }

  if (catCtx && overCtx) {
    catCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    overCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    catCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    overCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    const isPlay = currentView === 'play';
    const showLivePet =
      !config.paused &&
      lastCatFrame !== null &&
      (currentView === 'play' || currentView === 'sheet' || currentView === 'square');

    if (isPlay) {
      yarn.update(
        dt,
        window.innerWidth,
        window.innerHeight,
        dragDemoLocked && dragDemoPhase === 'drag'
      );
    }

    if (showLivePet && lastCatFrame) {
      const coatKey = getActiveCoatKey(config);
      const viewBox: [number, number, number, number] = [
        10,
        66,
        window.innerWidth - 10,
        window.innerHeight - 10,
      ];

      // Subtle feathered target dot only when pointer leads ahead of the cat
      if (
        config.showHotspotDot &&
        lastCatFrame.away > 18 &&
        !dragDemoLocked &&
        !yarn.dragging &&
        !fileDragging
      ) {
        const dotAlpha = Math.min(0.56, (lastCatFrame.away - 18) / 72);
        const r = 6.5;
        const hx = lastCatFrame.hotspot.x;
        const hy = lastCatFrame.hotspot.y;
        const grad = overCtx.createRadialGradient(hx, hy, 0.5, hx, hy, r);
        grad.addColorStop(0, `rgba(110, 110, 108, ${dotAlpha})`);
        grad.addColorStop(0.65, `rgba(110, 110, 108, ${dotAlpha * 0.45})`);
        grad.addColorStop(1, 'rgba(110, 110, 108, 0)');
        overCtx.save();
        overCtx.fillStyle = grad;
        overCtx.beginPath();
        overCtx.arc(hx, hy, r, 0, TAU);
        overCtx.fill();
        overCtx.restore();
      }

      const drawCat = (ctx: CanvasRenderingContext2D) => {
        CatRig.draw(ctx, lastCatFrame!.pose, {
          x: lastCatFrame!.x,
          y: lastCatFrame!.y,
          scale: lastCatFrame!.scale,
          coat: coatKey,
          shadow: true,
          outline: true,
          rim: true,
          fx: true,
          view: viewBox,
        });
      };

      if (isPlay) {
        const grippingYarn =
          yarn.dragging || dragDemoLocked || Boolean(lastCatFrame.grip && lastCatFrame.grip.g > 0.05);
        const catBehindYarn = !grippingYarn && lastCatFrame.y < yarn.y + yarn.radius * 0.78;
        if (catBehindYarn) {
          drawCat(overCtx);
          yarn.render(overCtx);
        } else {
          yarn.render(catCtx);
          drawCat(overCtx);
        }
      } else {
        drawCat(overCtx);
      }
    } else if (isPlay) {
      yarn.render(catCtx);
    }
  }

  if (currentView === 'play') {
    const activeAction = controllerStateToAction(lastCatFrame?.state ?? 'idle', {
      dragLocked: dragDemoLocked || yarn.dragging || fileDragging,
      volumeOpen: playView.isVolumeOpen,
    });
    playView.update(dt, config, {
      activeAction,
      loadLocked,
      dragLocked: dragDemoLocked,
    });
  } else if (currentView === 'sheet') {
    sheetView.update(dt, config);
  } else if (currentView === 'desktop') {
    desktopView.update(dt, config);
  } else if (currentView === 'square') {
    squareView.update(dt, config);
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
