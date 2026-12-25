import './styles/main.css';
import type { PetConfig, SpeciesId } from './engine/types';
import { SPECIES_ORDER, resolveSpecies } from './engine/species';
import { renderPet } from './engine/renderer';
import { PetController } from './engine/controller';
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
import { TAU } from './engine/math3d';

type AppView = 'play' | 'sheet' | 'desktop' | 'square';

let config: PetConfig = loadLocalConfig();
let currentView: AppView = 'play';

const catCanvas = document.getElementById('cat') as HTMLCanvasElement;
const overCanvas = document.getElementById('over') as HTMLCanvasElement;

const controller = new PetController(window.innerWidth * 0.45, window.innerHeight * 0.42);
const yarn = new YarnBall(
  Math.max(120, window.innerWidth * 0.28),
  Math.max(220, window.innerHeight * 0.56)
);

const navPills = document.querySelectorAll<HTMLAnchorElement>('#main-nav .nav-pill');
const viewEls: Record<AppView, HTMLElement> = {
  play: document.getElementById('view-play') as HTMLElement,
  sheet: document.getElementById('view-sheet') as HTMLElement,
  desktop: document.getElementById('view-desktop') as HTMLElement,
  square: document.getElementById('view-square') as HTMLElement,
};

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

const header = new HeaderController({
  onSelectSpecies: (species: SpeciesId) => {
    applyConfigPatch({ species });
    controller.triggerMeow(config);
  },
  onToggleSound: () => {
    applyConfigPatch({ soundEnabled: !config.soundEnabled });
  },
});

new DesktopFileLayer((dragging) => {
  controller.setDragging(dragging);
});

const playView = new PlayView({
  onActionClick: (action) => {
    controller.triggerDockAction(action, config, { x: yarn.x, y: yarn.y });
  },
  onVolumeChange: (volume) => {
    applyConfigPatch({ volume, soundEnabled: volume > 0.01 });
    controller.triggerMeow(config);
  },
});

const sheetView = new SpriteSheetView();

const desktopView = new DesktopView({
  onConfigChange: (patch) => applyConfigPatch(patch),
  onCustomColorChange: (patch) => applyCustomColorPatch(patch),
  onTestMeow: () => controller.triggerMeow(config),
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
  onAction: (action) => controller.triggerDockAction(action, config),
  onCycleSpecies: () => {
    const idx = SPECIES_ORDER.indexOf(config.species);
    const next = SPECIES_ORDER[(idx + 1) % SPECIES_ORDER.length];
    applyConfigPatch({ species: next });
    squareView.rebuild(config);
  },
});

function onConfigUpdated(syncNative: boolean): void {
  header.sync(config);
  playView.syncVolume(config);
  sheetView.markDirty();
  if (currentView === 'desktop') {
    desktopView.sync(config);
  }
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

  if (currentView === 'desktop') {
    desktopView.sync(config);
  } else if (currentView === 'square') {
    if (hash === 'x-sheet') squareView.setTab('sheet', config);
    else if (hash === 'x-mechanism') squareView.setTab('mechanism', config);
    else squareView.setTab('play', config);
  }
}

window.addEventListener('hashchange', syncRoute);

// Pointer, Click, Drag Yarn, Wheel & Keyboard Interactions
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
  yarn.repositionIfNeeded(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', resizeCanvases);
resizeCanvases();

window.addEventListener('pointermove', (e) => {
  controller.onPointerMove(e.clientX, e.clientY);
  if (yarn.dragging) {
    yarn.moveDrag(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
  }
});

window.addEventListener('pointerdown', (e) => {
  controller.onPointerMove(e.clientX, e.clientY);
  const target = e.target as HTMLElement;

  if (currentView === 'play' && e.button === 0 && !target.closest('button, a, input, .file, .mm, .mw, #vol')) {
    if (yarn.hitTest(e.clientX, e.clientY)) {
      yarn.startDrag(e.clientX, e.clientY);
      controller.setDragging(true);
      return;
    }
  }

  if (e.button === 0) controller.onLeftClick(config);
  else if (e.button === 1) {
    e.preventDefault();
    controller.onMiddleClick(config);
  } else if (e.button === 2) {
    controller.onRightClick(config);
  }
});

window.addEventListener('pointerup', () => {
  if (yarn.dragging) {
    yarn.endDrag();
    controller.setDragging(false);
  }
});

window.addEventListener('contextmenu', (e) => {
  const target = e.target as HTMLElement;
  if (currentView === 'play' && !target.closest('.file, .mm, .mw, input')) {
    e.preventDefault();
  }
});

window.addEventListener(
  'wheel',
  () => {
    if (currentView === 'play') {
      controller.onScroll(config);
    }
  },
  { passive: true }
);

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (e.key === 'l' || e.key === 'L') {
    controller.setLoading(!controller.isLoading());
  } else if (e.key === 'm' || e.key === 'M') {
    controller.triggerMeow(config);
    if (currentView === 'play') playView.showVolumeBar();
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

header.sync(config);
syncRoute();

// Main 60fps animation loop
let lastFrameTime = performance.now();

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const catCtx = catCanvas.getContext('2d');
  const overCtx = overCanvas.getContext('2d');

  if (!config.paused) {
    controller.update(dt, config);
  }

  if (catCtx && overCtx) {
    catCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    overCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    catCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    overCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Yarn ball on Play view
    if (currentView === 'play') {
      yarn.update(dt, window.innerWidth, window.innerHeight);
      yarn.render(catCtx);
    }

    // Live cursor pet on Play, Sprite Sheet, and Square modes (just like reference!)
    const showLivePet =
      !config.paused && (currentView === 'play' || currentView === 'sheet' || currentView === 'square');
    if (showLivePet) {
      const sp = resolveSpecies(config.species, config.customColors);
      const pose = controller.getPose(config);

      // Soft feathered grey target dot shown ONLY while cursor moves ahead of the cat (matches original #play!)
      if (config.showHotspotDot && controller.pointerGap > 14) {
        const dotAlpha = Math.min(0.58, (controller.pointerGap - 14) / 70);
        const r = 6.5;
        const grad = overCtx.createRadialGradient(
          controller.pointerX,
          controller.pointerY,
          0.5,
          controller.pointerX,
          controller.pointerY,
          r
        );
        grad.addColorStop(0, `rgba(110, 110, 108, ${dotAlpha})`);
        grad.addColorStop(0.65, `rgba(110, 110, 108, ${dotAlpha * 0.45})`);
        grad.addColorStop(1, 'rgba(110, 110, 108, 0)');
        overCtx.save();
        overCtx.fillStyle = grad;
        overCtx.beginPath();
        overCtx.arc(controller.pointerX, controller.pointerY, r, 0, TAU);
        overCtx.fill();
        overCtx.restore();
      }

      const liveScale = (currentView === 'sheet' ? 42 : 52) * config.scale;
      renderPet(overCtx, {
        x: controller.petX,
        y: Math.max(liveScale * 1.15, controller.petY),
        scale: liveScale,
        yaw: controller.yaw,
        species: sp,
        pose,
        showShadow: true,
        outlinePx: Math.max(3.0, liveScale * 0.07),
      });
    }
  }

  if (currentView === 'play') {
    playView.update(dt, config, controller.getActiveAction(), controller.isLoading());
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
