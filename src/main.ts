import './styles/main.css';
import type { ActionId, PetConfig, SpeciesId } from './engine/types';
import {
  animalRegistry,
  CatController,
  CatRig,
  controllerStateToAction,
  drawPet,
  getActiveCoatKey,
  getAllSpeciesOrder,
  getAnimalScale,
  getCoatMeta,
  getPetToyBallVariant,
  isBuiltInSpecies,
  syncActiveAnimal,
  type CatFrame,
} from './engine/catRuntime';
import {
  drawEarScratchWink,
  drawSpeechlessOverlay,
  IdleGroomScheduler,
  SpeechlessTracker,
} from './engine/idleBehaviors';
import {
  applyOrganicPouncePose,
  DeepSleepInteractionController,
  drawHappyTongueBlep,
  IdlePlayController,
  LivingMotionLayer,
  PettingVariantController,
  PoseTransitionSmoother,
  SleepVariantController,
  SwitchEntranceController,
} from './engine/petBehaviors';
import { SpeedFollower } from './engine/pointerFeedback';
import { createCursorXIIPublicApi } from './engine/publicApi';
import { PetAudio } from './engine/audio';
import { installLocalizedDrawCall } from './engine/pointerMarks';
import { RippleSystem } from './engine/ripples';
import { YarnBall } from './engine/yarn';
import { sharedWebGLPetEngine } from './engine/webglPetCore';
import { HeaderController } from './ui/header';
import { DesktopFileLayer } from './ui/desktopFile';
import { PlayView } from './ui/playView';
import { SpriteSheetView } from './ui/sheetView';
import { PetsView } from './ui/petsView';
import { DesktopView } from './ui/desktopView';
import { SquareView } from './ui/squareView';
import {
  createTauriAnimalBridge,
  fetchHotkeyConflicts,
  fetchMainWindowActive,
  fetchNativeConfig,
  fetchRuntimeStatus,
  isTauriEnv,
  loadLocalConfig,
  pushMainStageState,
  pushNativeConfig,
  pushUiLanguage,
  subscribeGlobalInput,
  subscribeHotkeyConflicts,
  subscribeNativeConfig,
  triggerNativePauseToggle,
  triggerRelaunchAsAdmin,
} from './ui/tauriBridge';
import { applyDocumentMeta, getLocale, onLocaleChange, t } from './i18n';

applyDocumentMeta();
installLocalizedDrawCall(() => getLocale());
void pushUiLanguage(getLocale() === 'en' ? 'en' : 'zh-CN');

let localeFadeTimer = 0;
onLocaleChange((nextLocale) => {
  void pushUiLanguage(nextLocale === 'en' ? 'en' : 'zh-CN');
  const appEl = document.getElementById('app');
  if (appEl) {
    appEl.classList.remove('locale-switching');
    void appEl.offsetWidth;
    appEl.classList.add('locale-switching');
    window.clearTimeout(localeFadeTimer);
    localeFadeTimer = window.setTimeout(() => {
      appEl.classList.remove('locale-switching');
    }, 260);
  }
});

type AppView = 'play' | 'sheet' | 'pets' | 'desktop' | 'square';

const TAU = Math.PI * 2;
const SE = Math.sin(CatRig.ELEVATION);
const CE = Math.cos(CatRig.ELEVATION);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

let config: PetConfig = loadLocalConfig();
syncActiveAnimal(config.species, config.customColors, config);
let currentView: AppView = 'play';
const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const isReducedMotion = () => reducedMotionQuery?.matches ?? false;

const catCanvas = document.getElementById('cat') as HTMLCanvasElement;
const overCanvas = document.getElementById('over') as HTMLCanvasElement;
const audio = new PetAudio();
const ripples = new RippleSystem();

function syncCustomAudioRegistry(): void {
  for (const loaded of animalRegistry.listLoaded()) {
    const a = loaded.pack.manifest.audio;
    audio.registerCustomAudio(loaded.pack.id, {
      preset: a?.preset,
      voicePitch: a?.voicePitch,
      clips: loaded.audioFiles,
    });
  }
}

let toastTimer = 0;
function showToast(text: string, isError = false): void {
  let el = document.getElementById('animal-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'animal-toast';
    el.className = 'animal-toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.toggle('err', isError);
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el?.classList.remove('show');
  }, 4200);
}

const navPills = document.querySelectorAll<HTMLAnchorElement>('#main-nav .nav-pill');
const viewEls: Record<AppView, HTMLElement> = {
  play: document.getElementById('view-play') as HTMLElement,
  sheet: document.getElementById('view-sheet') as HTMLElement,
  pets: document.getElementById('view-pets') as HTMLElement,
  desktop: document.getElementById('view-desktop') as HTMLElement,
  square: document.getElementById('view-square') as HTMLElement,
};

function getBaseLiveScale(): number {
  const base =
    currentView === 'sheet'
      ? 0.66
      : window.innerWidth <= 520
        ? 0.90
        : 0.98;
  return base * clamp(config.scale, 0.5, 2.0) * getAnimalScale(config.species);
}

function getYarnScale(): number {
  const base = window.innerWidth < 560 ? 1.15 : 1.16;
  return base * clamp(config.scale, 0.7, 1.5);
}

const initX = window.innerWidth * 0.48;
const initY = window.innerHeight * 0.42;

const catCtrl = CatController.create({
  x: initX,
  y: initY,
  scale: getBaseLiveScale(),
  width: window.innerWidth,
  height: window.innerHeight,
  reducedMotion: isReducedMotion(),
});

const yarn = new YarnBall(
  Math.max(72, window.innerWidth * 0.28),
  Math.max(180, window.innerHeight * 0.56),
  getYarnScale()
);
yarn.setVariant(getPetToyBallVariant(config.species));

// Single-pet coordination with desktop overlay: when overlay is active in Tauri, only render
// the Playground's local pet while the cursor is inside this window (overlay yields simultaneously).
let mainStagePointerInside = !isTauriEnv();
function isLiveStageView(view: AppView): boolean {
  return view === 'play' || view === 'sheet' || view === 'square';
}
function isLocalPetYieldedToOverlay(): boolean {
  return (
    isTauriEnv() &&
    config.overlayEnabled &&
    !config.paused &&
    !mainStagePointerInside &&
    !dragDemoLocked &&
    !loadLocked
  );
}

// Interactive & Locking State
let loadLocked = false;
let dragDemoLocked = false;
let dragDemoPhase: 'approach' | 'drag' = 'approach';
let dragDemoT = 0;
let dragDemoOrigin = { x: yarn.x, y: yarn.floorY };
let dragDemoDir = 1;
let fileDragging = false;
let isTouchPointer = false;
let menuShrinkBlend = 0;
let yarnCarryTime = 0;
let yarnUnderCatLock = false;
let lastVolumeMeowAt = 0;

// Pending click-vs-drag yarn gesture (220ms hold or >4px mouse / >9px touch promotes to drag;
// quick release fires left-paw swat + kicks the yarn ball!)
interface PendingYarnPointer {
  pointerId: number;
  isTouch: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  promoted: boolean;
  holdTimer: number;
}
let pendingYarn: PendingYarnPointer | null = null;

// Prevent mouse hover noise after clicking Rest/dock buttons from immediately cancelling the action
let suppressStageHoverAnchor: { x: number; y: number } | null = null;
let lastPointerClient = { x: initX, y: initY };
let lastCatFrame: CatFrame | null = null;
let prevCatFloor = { x: initX, z: initY / SE };
const playGroom = new IdleGroomScheduler();
const playSpeechless = new SpeechlessTracker();
const playSleep = new SleepVariantController();
const playPetting = new PettingVariantController();
const playEntrance = new SwitchEntranceController();
const playIdlePlay = new IdlePlayController();
const playPoseSmoother = new PoseTransitionSmoother();
const playLivingMotion = new LivingMotionLayer();
const playDeepSleep = new DeepSleepInteractionController();
let playDeepSleepPointerId: number | null = null;
let playWakeAnchor: { x: number; y: number } | null = null;
const playFollower = new SpeedFollower();
const playRawShake = new CatController.Shake();
let playRawShakeHardCooldown = 0;
let playRawShakeSoftCooldown = 0;
let playPounceCrouch = 0;
let playPounceAir = 0;
let playPounceLand = 0;
let playPouncePhase = 0;
let playPounceDirX = 1;
let playPounceDirY = 0;
let playPointerActive = false;
let lastFedFollowPos = { x: initX, y: initY };
playFollower.advance(initX, initY, performance.now() / 1000, 1.0, false, false);
let lastKnownSpecies: SpeciesId = config.species;
let initialHydrationDone = false;
let pendingSwitchEntrance = false;
let playUserInterrupted = false;
let lastPointerInterruptPos = { x: initX, y: initY };

function isPlayDeepSleepLocked(): boolean {
  return (
    !config.paused &&
    isLiveStageView(currentView) &&
    !playEntrance.isActive &&
    lastCatFrame?.state === 'sleep' &&
    playSleep.isDeepSleeping
  );
}

function resetPlayDeepSleep(): void {
  playDeepSleep.reset();
  playDeepSleepPointerId = null;
  playWakeAnchor = null;
  if (document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing') {
    document.body.style.cursor = '';
  }
}

function relocatePlayCatTo(targetX: number, targetY: number, scale: number): void {
  const sc = Math.max(0.25, scale || getBaseLiveScale());
  const root = catCtrl._.root as { x: number; z: number } | undefined;
  const feet = catCtrl._.feet as
    | Record<string, { x: number; z: number; step?: { x: number; z: number; tx?: number; tz?: number } | null }>
    | undefined;
  if (root) {
    const newMx = targetX / sc;
    const newMz = targetY / (sc * SE);
    const dMx = newMx - root.x;
    const dMz = newMz - root.z;
    root.x = newMx;
    root.z = newMz;
    if (feet) {
      for (const leg of Object.values(feet)) {
        if (!leg) continue;
        leg.x += dMx;
        leg.z += dMz;
        if (leg.step) {
          leg.step.x += dMx;
          leg.step.z += dMz;
          if (typeof leg.step.tx === 'number') leg.step.tx += dMx;
          if (typeof leg.step.tz === 'number') leg.step.tz += dMz;
        }
      }
    }
  }
  prevCatFloor = { x: targetX, z: targetY / SE };
}

function wakePlayFromDeepSleep(x: number, y: number, now: number, reason: 'clicks' | 'petting'): void {
  const sc = lastCatFrame?.scale ?? getBaseLiveScale();
  relocatePlayCatTo(x, y, sc);
  playFollower.snapTo(x, y, now / 1000);
  lastFedFollowPos = { x, y };
  playRawShake.reset();
  playDeepSleepPointerId = null;
  playWakeAnchor = { x, y };
  if (document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing') {
    document.body.style.cursor = '';
  }
  catCtrl.pointerMove(x, y, now);
  catCtrl.trigger('wake');
  if (reason === 'petting' && !isLocalPetYieldedToOverlay()) {
    audio.meow(0.26, getActiveCoatKey(config));
  }
}

function startSwitchEntranceAtStage(): void {
  const tx = clamp(
    lastCatFrame?.x ?? lastPointerClient.x ?? window.innerWidth * 0.48,
    110,
    Math.max(120, window.innerWidth - 110)
  );
  const ty = clamp(
    lastCatFrame?.y ?? lastPointerClient.y ?? window.innerHeight * 0.46,
    150,
    Math.max(160, window.innerHeight - 160)
  );
  playGroom.cancel();
  playIdlePlay.onUserInterrupt();
  playSpeechless.reset();
  playSleep.reset();
  playPetting.reset();
  playPoseSmoother.reset();
  resetPlayDeepSleep();
  suppressStageHoverAnchor = { ...lastPointerClient };
  playEntrance.start(tx, ty, window.innerWidth, window.innerHeight, getBaseLiveScale(), isReducedMotion());
}

// Wire CatController events to PetAudio, Click Ripples, and Yarn Ball Batting!
catCtrl.on('hit', ({ side, x, y }) => {
  if (config.paused || isLocalPetYieldedToOverlay()) return;
  audio.paw(side, getActiveCoatKey(config));

  if (currentView === 'play') {
    const scale = getBaseLiveScale();
    if (!isReducedMotion()) {
      ripples.spawn(x, y, scale * (1 - 0.42 * menuShrinkBlend), side);
    }
    const catYaw = lastCatFrame ? lastCatFrame.pose.root.yaw : catCtrl._.yaw;
    if (!yarn.dragging && !dragDemoLocked) {
      yarn.applyPawHit(x, y, catYaw, side, scale);
    }
  }
});

catCtrl.on('meow', ({ loud }) => {
  if (config.paused || isLocalPetYieldedToOverlay()) return;
  audio.meow(loud, getActiveCoatKey(config));
});

catCtrl.on('state', ({ state, prev }) => {
  if (config.paused || isLocalPetYieldedToOverlay()) return;
  audio.onStateChange(state, prev, getActiveCoatKey(config));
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

function grabYarnWithCat(): void {
  const scale = getBaseLiveScale();
  catCtrl.grab({
    height: (yarn.radius * 1.45) / Math.max(0.4, scale),
    dy: yarn.radius * CE,
  });
  yarnCarryTime = 0;
  yarnUnderCatLock = true;
}

function stopDragDemo(dropGrip = true): void {
  if (!dragDemoLocked) return;
  dragDemoLocked = false;
  dragDemoPhase = 'approach';
  dragDemoT = 0;
  if (dropGrip && !yarn.dragging && !fileDragging) {
    catCtrl.drop();
    yarn.endDrag(true);
  }
}

function startDragDemo(): void {
  dragDemoLocked = true;
  dragDemoPhase = 'approach';
  dragDemoT = 0;
  yarn.endDrag(true);
  catCtrl.pointerMove(yarn.screenX, yarn.screenY, performance.now());
}

function handleDockAction(action: ActionId): void {
  playGroom.cancel();
  playIdlePlay.onUserInterrupt();
  playEntrance.cancel();
  resetPlayDeepSleep();
  playUserInterrupted = true;
  playSpeechless.requestExit(performance.now());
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
      catCtrl.meow(1);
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

const publicApi = createCursorXIIPublicApi({
  onSelectSpecies: (species: SpeciesId) => {
    audio.swapCoat();
    applyConfigPatch({ species });
  },
  onAfterRemove: (removedId: string) => {
    audio.unregisterCustomAudio(removedId);
    if (config.species === removedId) {
      applyConfigPatch({ species: 'black-cat' });
    }
  },
});

function formatImportSuccess(res: {
  name: string;
  kind: 'rig3d' | 'coat';
  report: { mode: 'manifest' | 'auto-discovered'; partCount: number; triangleCount: number; meshFileCount: number; warnings: string[] };
}) {
  const tr = t().toast;
  const r = res.report;
  const modeLabel = r.mode === 'manifest' ? tr.modeManifest : tr.modeAutoMesh;
  const detail =
    res.kind === 'rig3d'
      ? tr.detailRig(r.partCount, r.triangleCount, r.meshFileCount)
      : tr.detailCoat;
  return tr.imported(res.name, modeLabel, detail);
}

async function handleImportFiles(files: File[] | FileList) {
  const tr = t().toast;
  try {
    const res = await publicApi.importAnimalFiles(files, { select: true });
    const msg = formatImportSuccess(res);
    showToast(msg, false);
    desktopView.setImportStatus(true, msg);
    petsView.setImportStatus(true, msg, res.report.warnings);
    return { ok: true, message: msg, report: res.report };
  } catch (err) {
    const msg = err instanceof Error ? err.message : tr.importFailed;
    showToast(msg, true);
    desktopView.setImportStatus(false, msg);
    petsView.setImportStatus(false, msg);
    return { ok: false, message: msg };
  }
}

async function handleImportJsonText(rawText: string) {
  const tr = t().toast;
  try {
    const res = await publicApi.importAnimalJson(rawText, { select: true });
    const msg = formatImportSuccess(res);
    showToast(msg, false);
    desktopView.setImportStatus(true, msg);
    petsView.setImportStatus(true, msg, res.report.warnings);
    return { ok: true, message: msg, report: res.report };
  } catch (err) {
    const msg = err instanceof Error ? err.message : tr.importFailed;
    showToast(msg, true);
    desktopView.setImportStatus(false, msg);
    petsView.setImportStatus(false, msg);
    return { ok: false, message: msg };
  }
}

async function handleImportZipFile(file: File) {
  return handleImportFiles([file]);
}

const header = new HeaderController({
  onSelectSpecies: (species: SpeciesId) => {
    audio.swapCoat(getActiveCoatKey({ ...config, species }));
    applyConfigPatch({ species });
  },
  onToggleSound: () => {
    applyConfigPatch({ soundEnabled: !config.soundEnabled });
  },
  onImportZipFile: (file) => {
    void handleImportZipFile(file);
  },
});

const desktopFiles = new DesktopFileLayer((ev) => {
  const now = performance.now();
  if (ev.kind === 'drag-end') {
    fileDragging = false;
    if (!yarn.dragging && !dragDemoLocked && !isPlayDeepSleepLocked()) {
      catCtrl.drop();
    }
    return;
  }
  if (isPlayDeepSleepLocked()) return;
  if (ev.kind === 'click') {
    stopDragDemo(true);
    suppressStageHoverAnchor = null;
    catCtrl.press(ev.side, ev.x, ev.y, now);
    return;
  }

  const lift = ev.isTouch ? TOUCH_LIFT : 0;
  const cy = Math.max(70, ev.y - lift);
  if (ev.kind === 'drag-start') {
    stopDragDemo(false);
    suppressStageHoverAnchor = null;
    fileDragging = true;
    catCtrl.pointerMove(ev.x, cy, now);
    catCtrl.grab({ height: 2, dy: 0 });
  } else if (ev.kind === 'drag-move') {
    catCtrl.pointerMove(ev.x, cy, now);
  }
});

const playView = new PlayView({
  onActionClick: (action) => {
    handleDockAction(action);
  },
  onVolumeChange: ({ volume, clientX, clientY, dragging }) => {
    stopDragDemo(true);
    const prevVol = config.volume;
    applyConfigPatch({ volume });
    const now = performance.now();
    const catTargetX = clamp(clientX + 94, 110, Math.max(120, window.innerWidth - 52));
    const catTargetY = clamp(clientY, 108, Math.max(120, window.innerHeight - 160));
    catCtrl.pointerMove(catTargetX, catTargetY, now);

    // Turning volume UP triggers loud vocalization; turning DOWN or 0 triggers soft vocalization
    const loud =
      volume <= 0.02
        ? 0
        : volume >= 0.98
          ? 1
          : volume > prevVol
            ? 1
            : volume < prevVol
              ? 0
              : volume > 0.5
                ? 1
                : 0;
    const pctChanged = Math.round(volume * 100) !== Math.round(prevVol * 100);
    if (!dragging || (pctChanged && now - lastVolumeMeowAt > 120)) {
      lastVolumeMeowAt = now;
      catCtrl.meow(loud);
    }
  },
});

const sheetView = new SpriteSheetView();

const petsView = new PetsView({
  onSelectSpecies: (species: SpeciesId) => {
    audio.swapCoat(getActiveCoatKey({ ...config, species }));
    applyConfigPatch({ species });
  },
  onGoPlay: () => {
    window.location.hash = '#play';
  },
  onImportFiles: (files) => handleImportFiles(files),
  onImportJsonText: (rawText) => handleImportJsonText(rawText),
  onExportAnimalZip: (id) => {
    publicApi.downloadAnimalZip(id);
  },
  onDownloadTemplateZip: () => {
    publicApi.downloadTemplateZip();
  },
  onRemoveAnimal: async (id) => {
    const removed = await publicApi.removeAnimal(id);
    if (removed) {
      showToast(t().toast.removedCustom, false);
    }
  },
});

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
  onRelaunchAsAdmin: () => triggerRelaunchAsAdmin(),
  onImportZipFile: (file) => handleImportZipFile(file),
  onExportAnimalZip: (id) => {
    publicApi.downloadAnimalZip(id);
  },
  onDownloadTemplateZip: () => {
    publicApi.downloadTemplateZip();
  },
  onRemoveAnimal: async (id) => {
    const removed = await publicApi.removeAnimal(id);
    if (removed) {
      showToast(t().toast.removedCustom, false);
    }
  },
  onImportProfileConfig: (nextCfg) => {
    config = nextCfg;
    onConfigUpdated(true);
    showToast(t().desktop.profileImported, false);
  },
});

void fetchHotkeyConflicts().then((report) => {
  desktopView.setHotkeyConflicts(report);
});
void subscribeHotkeyConflicts((report) => {
  desktopView.setHotkeyConflicts(report);
});

const squareView = new SquareView({
  onAction: (action) => handleDockAction(action),
  onCycleSpecies: () => {
    const order = getAllSpeciesOrder();
    const idx = order.indexOf(config.species);
    const next = order[(idx + 1 + order.length) % order.length];
    audio.swapCoat(getActiveCoatKey({ ...config, species: next }));
    applyConfigPatch({ species: next });
    squareView.rebuild(config);
  },
});

function onConfigUpdated(syncNative: boolean): void {
  const speciesChanged = config.species !== lastKnownSpecies;
  lastKnownSpecies = config.species;
  syncActiveAnimal(config.species, config.customColors, config);
  syncAudioSettings();
  yarn.setVisualScale(getYarnScale());
  yarn.setVariant(getPetToyBallVariant(config.species));
  catCtrl.setScale(getBaseLiveScale() * (1 - 0.42 * menuShrinkBlend));
  header.sync(config);
  playView.syncVolume(config);
  sheetView.markDirty();
  if (currentView === 'desktop') {
    desktopView.sync(config);
  } else if (currentView === 'pets') {
    petsView.sync(config);
  }
  const isLiveCursor = currentView === 'play' || currentView === 'sheet' || currentView === 'square';
  document.documentElement.classList.toggle('live', isLiveCursor && !config.paused);
  if (speciesChanged && initialHydrationDone) {
    if (currentView === 'play' || currentView === 'square') {
      pendingSwitchEntrance = false;
      startSwitchEntranceAtStage();
    } else {
      pendingSwitchEntrance = true;
    }
  }
  if (syncNative) {
    void pushNativeConfig(config);
  }
}

function resolveRouteFromHash(): AppView {
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'sheet') return 'sheet';
  if (hash === 'pets' || hash === 'import' || hash === 'custom') return 'pets';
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

  const isLiveCursor = isLiveStageView(currentView);
  document.documentElement.classList.toggle('live', isLiveCursor && !config.paused);
  document.documentElement.classList.toggle('play', currentView === 'play');
  document.documentElement.classList.toggle('post', currentView === 'square');
  catCtrl.setScale(getBaseLiveScale());
  void pushMainStageState(isLiveCursor, isLiveCursor ? mainStagePointerInside : false);

  if (currentView !== 'play') {
    stopDragDemo(true);
    ripples.clear();
    playView.hideVolumeBar();
    playGroom.reset();
    playIdlePlay.reset();
    playSpeechless.reset();
    playSleep.reset();
    playPetting.reset();
    playPoseSmoother.reset();
    playLivingMotion.reset();
    resetPlayDeepSleep();
    playFollower.reset();
    playRawShake.reset();
    playPounceCrouch = 0;
    playPounceAir = 0;
    playPounceLand = 0;
    playPointerActive = false;
  }
  if (currentView !== 'play' && currentView !== 'square') {
    playEntrance.cancel();
  } else if (pendingSwitchEntrance) {
    pendingSwitchEntrance = false;
    startSwitchEntranceAtStage();
  }

  if (currentView === 'desktop') {
    desktopView.sync(config);
  } else if (currentView === 'pets') {
    petsView.sync(config);
  } else if (currentView === 'square') {
    if (hash === 'x-sheet') squareView.setTab('sheet', config);
    else if (hash === 'x-mechanism') squareView.setTab('mechanism', config);
    else squareView.setTab('play', config);
  }
  syncMainLoopLifecycle();
}

window.addEventListener('hashchange', syncRoute);

function resizeCanvases(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(window.innerWidth * dpr);
  const h = Math.round(window.innerHeight * dpr);
  for (const cv of [catCanvas, overCanvas]) {
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
  }
  catCtrl.setBounds(window.innerWidth, window.innerHeight);
  yarn.setVisualScale(getYarnScale());
  catCtrl.setScale(getBaseLiveScale() * (1 - 0.42 * menuShrinkBlend));
  yarn.repositionIfNeeded(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', resizeCanvases);
resizeCanvases();

// ==================== UNIFIED MOUSE + TOUCH GESTURE ENGINE ====================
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

function promotePendingYarnToDrag(p: PendingYarnPointer, t: number): void {
  if (p.promoted) return;
  p.promoted = true;
  window.clearTimeout(p.holdTimer);
  stopDragDemo(false);
  suppressStageHoverAnchor = null;
  const lift = p.isTouch ? TOUCH_LIFT : 0;
  const cy = Math.max(70, p.curY - lift);
  yarn.startDrag(p.curX, cy);
  catCtrl.pointerMove(p.curX, cy, t);
  grabYarnWithCat();
}

function cancelPendingYarn(): void {
  if (!pendingYarn) return;
  window.clearTimeout(pendingYarn.holdTimer);
  if (pendingYarn.promoted) {
    yarn.endDrag(false);
    if (!dragDemoLocked && !fileDragging) {
      catCtrl.drop();
    }
  }
  pendingYarn = null;
}

function clearTouchState(): void {
  activeTouches.clear();
  primaryTouch = null;
  pairGesture = null;
  window.clearTimeout(longPressTimer);
  longPressTimer = 0;
  cancelPendingYarn();
}

window.addEventListener(
  'pointermove',
  (e) => {
    const t = eventTime(e);

    // Track pointer mode (switching dock hints on real touch vs mouse)
    const isTouch = e.pointerType === 'touch';
    if (isTouch !== isTouchPointer) {
      isTouchPointer = isTouch;
      playView.setTouchMode(isTouch);
    }

    // Drop synthetic (0,0) mouse moves emitted on non-hover mobile devices
    if (!isTouch && e.clientX === 0 && e.clientY === 0 && window.matchMedia?.('(any-hover: none)').matches) {
      return;
    }

    // 1. Pending / Active manual Yarn Ball click-or-drag
    if (pendingYarn && e.pointerId === pendingYarn.pointerId) {
      pendingYarn.curX = e.clientX;
      pendingYarn.curY = e.clientY;
      const slop = pendingYarn.isTouch ? 9 : 4;
      if (
        !pendingYarn.promoted &&
        Math.hypot(e.clientX - pendingYarn.startX, e.clientY - pendingYarn.startY) > slop
      ) {
        promotePendingYarnToDrag(pendingYarn, t);
      }
      if (pendingYarn.promoted) {
        const lift = pendingYarn.isTouch ? TOUCH_LIFT : 0;
        const cy = Math.max(70, e.clientY - lift);
        catCtrl.pointerMove(e.clientX, cy, t);
      }
      return;
    }

    if (fileDragging || playView.isVolumeDragging) return;
    if (currentView === 'desktop' || currentView === 'pets') return;

    // 1.5 Deep-sleep interaction guard: normal mouse moves do NOT wake the sleeping pet;
    // track pointer coordinates for free drag & continuous petting in tick()!
    if (isPlayDeepSleepLocked()) {
      lastPointerClient = { x: e.clientX, y: e.clientY };
      if (!isTouch && !mainStagePointerInside && isLiveStageView(currentView)) {
        mainStagePointerInside = true;
        void pushMainStageState(true);
      }
      return;
    }

    // 2. Touch gestures on Play stage
    if (isTouch) {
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
        playIdlePlay.onUserInterrupt();
        playUserInterrupted = true;
        eachCoalesced(e, (q) => {
          const ty = Math.max(72, q.clientY - TOUCH_LIFT);
          const qt = eventTime(q);
          playSpeechless.recordPointer(q.clientX, ty, qt);
          catCtrl.pointerMove(q.clientX, ty, qt);
        });
      }
      return;
    }

    // 3. Mouse / Pen pointer tracking
    lastPointerClient = { x: e.clientX, y: e.clientY };
    if (!mainStagePointerInside && isLiveStageView(currentView)) {
      mainStagePointerInside = true;
      void pushMainStageState(true);
    }

    if (dragDemoLocked) return;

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

    if (Math.hypot(e.clientX - lastPointerInterruptPos.x, e.clientY - lastPointerInterruptPos.y) > 5) {
      lastPointerInterruptPos = { x: e.clientX, y: e.clientY };
      playUserInterrupted = true;
      playIdlePlay.onUserInterrupt();
    }

    playPointerActive = true;
    const reduced = isReducedMotion();
    eachCoalesced(e, (q) => {
      const qt = eventTime(q);
      if (currentView === 'play') {
        playSpeechless.recordPointer(q.clientX, q.clientY, qt);
      }
      if (!reduced && !config.paused && playRawShake.add(q.clientX, q.clientY, qt)) {
        const rd = playRawShake.read(qt);
        if (
          rd.kind === 'hard' &&
          !config.disabledActions.includes('shake') &&
          qt >= playRawShakeHardCooldown &&
          catCtrl.state !== 'spinFall'
        ) {
          playRawShake.reset();
          playRawShakeHardCooldown = qt + 4500;
          playPounceCrouch = 0;
          playPounceAir = 0;
          catCtrl.trigger('spinFall');
        } else if (
          rd.kind === 'soft' &&
          !config.disabledActions.includes('purr') &&
          qt >= playRawShakeSoftCooldown &&
          catCtrl.state !== 'spinFall' &&
          catCtrl.state !== 'purr360'
        ) {
          playRawShake.reset();
          playRawShakeSoftCooldown = qt + 1800;
          playPounceCrouch = 0;
          playPounceAir = 0;
          catCtrl.trigger('purr360');
        }
      }
      // On sprite-sheet view or reducedMotion, pass straight through; on Play/Square, SpeedFollower drives smooth pursuit + pounce in tick()
      if (currentView === 'sheet' || reduced) {
        catCtrl.pointerMove(q.clientX, q.clientY, qt);
      }
    });
  },
  { passive: true }
);

window.addEventListener('pointerdown', (e) => {
  const t = eventTime(e);
  const isTouch = e.pointerType === 'touch';
  if (isTouch !== isTouchPointer) {
    isTouchPointer = isTouch;
    playView.setTouchMode(isTouch);
  }

  if (currentView === 'desktop' || currentView === 'pets') return;
  if (isInteractiveUiTarget(e.target)) return;

  // Deep-sleep interaction guard: only clicking ON the pet (4 times to wake) or dragging ON the pet
  // interacts with it; off-pet clicks must NOT disturb deep sleep!
  if (isPlayDeepSleepLocked() && lastCatFrame) {
    lastPointerClient = { x: e.clientX, y: e.clientY };
    if (isTouch || e.button === 0) {
      if (!playDeepSleep.isLocked) {
        playDeepSleep.step({
          active: true,
          dt: 0.016,
          nowMs: t,
          petX: lastCatFrame.x,
          petY: lastCatFrame.y,
          pointerX: e.clientX,
          pointerY: e.clientY,
          pointerPressed: false,
          scale: lastCatFrame.scale,
          boundsW: window.innerWidth,
          boundsH: window.innerHeight,
        });
      }
      if (playDeepSleep.handlePointerDown(e.clientX, e.clientY, t, lastCatFrame.scale)) {
        playDeepSleepPointerId = e.pointerId;
        stopDragDemo(true);
        document.body.style.cursor = 'grabbing';
      }
    }
    return;
  }

  playGroom.cancel();
  playIdlePlay.onUserInterrupt();
  playEntrance.cancel();
  playUserInterrupted = true;
  playSpeechless.requestExit(t);

  // Check Yarn Ball hit on Play view:
  // - Left click / Touch tap starts 220ms/4px(9px touch) click-vs-drag detector so
  //   quick click swats & kicks the ball while hold/drag grips & pulls it!
  // - Right click / Middle click directly swats & bats the ball!
  if (currentView === 'play' && yarn.hitTest(e.clientX, e.clientY, isTouch ? 'touch' : 'mouse')) {
    stopDragDemo(true);
    suppressStageHoverAnchor = null;

    if (!isTouch && (e.button === 2 || (e.button === 0 && e.ctrlKey))) {
      triggerRightPaw(yarn.screenX, yarn.floorY, t);
      return;
    }
    if (!isTouch && e.button === 1) {
      e.preventDefault();
      catCtrl.press('both', yarn.screenX, yarn.floorY, t);
      return;
    }
    if (isTouch || e.button === 0) {
      cancelPendingYarn();
      const pending: PendingYarnPointer = {
        pointerId: e.pointerId,
        isTouch,
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        promoted: false,
        holdTimer: 0,
      };
      pending.holdTimer = window.setTimeout(() => {
        if (pendingYarn === pending) {
          promotePendingYarnToDrag(pending, performance.now());
        }
      }, 220);
      pendingYarn = pending;
      return;
    }
  }

  // Tapping empty Play stage exits Drag yarn lock & Rest hover suppression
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

  // Resolve deep-sleep drag drop or poke click (4th click wakes in place!)
  if (playDeepSleepPointerId !== null && e.pointerId === playDeepSleepPointerId) {
    playDeepSleepPointerId = null;
    const upRes = playDeepSleep.handlePointerUp(e.clientX, e.clientY, t);
    if (upRes.woke) {
      const pos = playDeepSleep.position;
      wakePlayFromDeepSleep(pos.x, pos.y, t, 'clicks');
    } else if (upRes.pokeTriggered) {
      const pos = playDeepSleep.position;
      if (!isLocalPetYieldedToOverlay()) {
        audio.paw('left', getActiveCoatKey(config));
        if (!isReducedMotion()) {
          ripples.spawn(pos.x, pos.y, (lastCatFrame?.scale ?? getBaseLiveScale()) * 0.68, 'left');
        }
      }
      document.body.style.cursor = playDeepSleep.isHoveringPet ? 'grab' : '';
    } else {
      document.body.style.cursor = playDeepSleep.isHoveringPet ? 'grab' : '';
    }
    return;
  }

  // Resolve pending Yarn Ball click-vs-drag
  if (pendingYarn && e.pointerId === pendingYarn.pointerId) {
    const p = pendingYarn;
    window.clearTimeout(p.holdTimer);
    pendingYarn = null;
    if (p.promoted) {
      yarn.endDrag(false);
      if (!dragDemoLocked && !fileDragging) {
        catCtrl.drop();
      }
    } else {
      // Crisp click / tap on the yarn ball -> cat runs over, swats with ripple & bats yarn flying!
      catCtrl.press('left', yarn.screenX, yarn.floorY, t);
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
  if (playDeepSleepPointerId !== null && e.pointerId === playDeepSleepPointerId) {
    playDeepSleepPointerId = null;
    playDeepSleep.handlePointerUp(lastPointerClient.x, lastPointerClient.y, performance.now());
    if (document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing') {
      document.body.style.cursor = '';
    }
  }
  if (pendingYarn && e.pointerId === pendingYarn.pointerId) {
    cancelPendingYarn();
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
    if (isPlayDeepSleepLocked()) return;
    stopDragDemo(true);
    const t = eventTime(e);
    playGroom.cancel();
    playIdlePlay.onUserInterrupt();
    playEntrance.cancel();
    playUserInterrupted = true;
    playSpeechless.requestExit(t);
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1;
    catCtrl.scroll(e.deltaX * k, e.deltaY * k, t);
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

document.documentElement.addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'touch') {
    const live = isLiveStageView(currentView);
    if (live) {
      mainStagePointerInside = true;
      void pushMainStageState(true);
      if (!dragDemoLocked) {
        lastPointerClient = { x: e.clientX, y: e.clientY };
        if (!isPlayDeepSleepLocked()) {
          catCtrl.pointerMove(e.clientX, e.clientY, eventTime(e));
        }
      }
    }
  }
});

document.documentElement.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'touch') {
    mainStagePointerInside = false;
    void pushMainStageState(isLiveStageView(currentView), false);
    catCtrl.pointerLeave();
  }
});

window.addEventListener('blur', () => {
  mainStagePointerInside = false;
  void pushMainStageState(isLiveStageView(currentView), false);
  clearTouchState();
  catCtrl.pointerLeave();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    mainStagePointerInside = false;
    void pushMainStageState(false, false);
    clearTouchState();
    catCtrl.pointerLeave();
    audio.frame('', getActiveCoatKey(config));
    stopMainLoopAndReleaseGpu();
  } else {
    void pushMainStageState(isLiveStageView(currentView), mainStagePointerInside);
    syncMainLoopLifecycle();
  }
});

// Global drag-and-drop `.zip` animal pack importer
let globalDragDepth = 0;
function setGlobalDropBanner(visible: boolean): void {
  let overlay = document.getElementById('global-zip-drop');
  if (!overlay && visible) {
    overlay = document.createElement('div');
    overlay.id = 'global-zip-drop';
    overlay.className = 'global-zip-drop';
    overlay.innerHTML = `<div class="global-zip-drop-box"><strong></strong><span></span></div>`;
    document.body.appendChild(overlay);
  }
  if (overlay && visible) {
    const gd = t().globalDrop;
    const titleEl = overlay.querySelector('strong');
    const subEl = overlay.querySelector('span');
    if (titleEl) titleEl.textContent = gd.title;
    if (subEl) subEl.textContent = gd.subtitle;
  }
  overlay?.classList.toggle('show', visible);
}

window.addEventListener('dragenter', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) {
    globalDragDepth += 1;
    setGlobalDropBanner(true);
  }
});

window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) {
    e.preventDefault();
  }
});

window.addEventListener('dragleave', () => {
  globalDragDepth = Math.max(0, globalDragDepth - 1);
  if (globalDragDepth === 0) setGlobalDropBanner(false);
});

window.addEventListener('drop', (e) => {
  globalDragDepth = 0;
  setGlobalDropBanner(false);
  const files = e.dataTransfer?.files;
  if (!files || files.length === 0) return;
  const list = Array.from(files);
  const hasSupported = list.some((f) => /\.(zip|json|glb|obj|mtl)$/i.test(f.name) || f.type.includes('zip') || f.type.includes('json'));
  if (hasSupported || list.length > 0) {
    e.preventDefault();
    void handleImportFiles(list);
  }
});

// Sync custom animal packs (bundled Maliketh + IndexedDB + Tauri disk) & native config
animalRegistry.onChange(() => {
  syncCustomAudioRegistry();
  header.sync(config);
  sheetView.markDirty();
  if (currentView === 'desktop') {
    desktopView.sync(config);
  } else if (currentView === 'pets') {
    petsView.sync(config);
  } else if (currentView === 'square') {
    squareView.rebuild(config);
  }
});

const nativeAnimalBridge = createTauriAnimalBridge();
if (nativeAnimalBridge) {
  animalRegistry.setNativeBridge(nativeAnimalBridge);
}

// ==================== MAIN 60FPS ANIMATION LOOP ====================
let lastFrameTime = performance.now();
let lastMainPaintMs = 0;
let mainRafId: number | null = null;
let mainWindowActive = true;
let mainCanvasCleared = false;

void (async () => {
  await animalRegistry.hydrate();
  syncCustomAudioRegistry();

  // Optional URL param ?pet=<id> to open directly with a chosen animal (e.g. maliketh-black-blade)
  const urlPet = new URLSearchParams(window.location.search).get('pet');
  if (urlPet && (isBuiltInSpecies(urlPet) || animalRegistry.has(urlPet))) {
    config = { ...config, species: urlPet };
  } else if (!isBuiltInSpecies(config.species) && !animalRegistry.has(config.species)) {
    config = { ...config, species: 'black-cat' };
  }
  lastKnownSpecies = config.species;
  onConfigUpdated(false);

  const [nativeCfg, runtimeStatus, nativeMainActive] = await Promise.all([
    fetchNativeConfig(),
    fetchRuntimeStatus(),
    fetchMainWindowActive(),
  ]);
  if (typeof nativeMainActive === 'boolean') {
    mainWindowActive = nativeMainActive;
    syncMainLoopLifecycle();
  }
  let latestRuntimeStatus = runtimeStatus;
  if (latestRuntimeStatus) {
    desktopView.setRuntimeStatus(latestRuntimeStatus);
  }
  if (nativeCfg) {
    config = nativeCfg;
    lastKnownSpecies = config.species;
    onConfigUpdated(false);
    syncRoute();
  }
  await subscribeNativeConfig((nextCfg) => {
    config = nextCfg;
    onConfigUpdated(false);
  });
  await subscribeGlobalInput((ev) => {
    if (ev.kind === 'main_window' && typeof ev.mainWindowActive === 'boolean') {
      mainWindowActive = ev.mainWindowActive;
      if (!mainWindowActive) {
        mainStagePointerInside = false;
        void pushMainStageState(false, false);
        clearTouchState();
        catCtrl.pointerLeave();
        audio.frame('', getActiveCoatKey(config));
      }
      syncMainLoopLifecycle();
      return;
    }
    if (ev.kind === 'app_stage' && typeof ev.inAppStage === 'boolean') {
      mainStagePointerInside = ev.inAppStage;
      return;
    }
    if (ev.kind === 'elevated_window' && typeof ev.elevated === 'boolean') {
      latestRuntimeStatus = {
        elevated: latestRuntimeStatus?.elevated ?? false,
        elevatedForeground: ev.elevated,
        remoteSession: latestRuntimeStatus?.remoteSession ?? false,
      };
      desktopView.setRuntimeStatus(latestRuntimeStatus);
    }
  });
})();

syncAudioSettings();
header.sync(config);
syncRoute();
initialHydrationDone = true;

function shouldRunMainLoop(): boolean {
  return mainWindowActive && !document.hidden && currentView !== 'pets';
}

function stopMainLoopAndReleaseGpu(): void {
  if (mainRafId !== null) {
    cancelAnimationFrame(mainRafId);
    mainRafId = null;
  }
  sharedWebGLPetEngine.releaseGpuMemory();
}

function syncMainLoopLifecycle(): void {
  if (!shouldRunMainLoop()) {
    stopMainLoopAndReleaseGpu();
  } else {
    lastFrameTime = performance.now();
    lastMainPaintMs = 0;
    scheduleMainTick();
  }
}

function scheduleMainTick(): void {
  if (mainRafId === null && shouldRunMainLoop()) {
    mainRafId = requestAnimationFrame(tick);
  }
}

function updateDragYarnDemo(dt: number, now: number, prevFrame: CatFrame | null): void {
  if (!dragDemoLocked || currentView !== 'play') return;

  const W = window.innerWidth;
  const H = window.innerHeight;
  const topSafe = (W <= 520 ? 68 : 82) + yarn.radius * 2.2;
  const bottomSafe = H - (W <= 1080 ? 236 : 162);

  dragDemoT += dt;

  if (dragDemoPhase === 'approach') {
    catCtrl.pointerMove(yarn.screenX, yarn.screenY, now);
    if ((prevFrame && prevFrame.away <= 40) || dragDemoT >= 2.5) {
      dragDemoPhase = 'drag';
      dragDemoT = 0;
      dragDemoOrigin = {
        x: clamp(yarn.x, 56, Math.max(60, W - 56)),
        y: clamp(yarn.screenY, topSafe + 24, Math.max(topSafe + 40, bottomSafe - 24)),
      };
      dragDemoDir = dragDemoOrigin.x < W * 0.5 ? 1 : -1;
      grabYarnWithCat();
    }
    return;
  }

  // Exact smooth figure-arc choreography from cat-cursor-xi, looping seamlessly while locked
  const arcDuration = 2.9;
  const pauseBeforeArc = 0.35;
  const cycleDuration = pauseBeforeArc + arcDuration + 0.35;
  if (dragDemoT >= cycleDuration) {
    dragDemoT = 0;
    dragDemoOrigin = {
      x: clamp(yarn.x, 56, Math.max(60, W - 56)),
      y: clamp(yarn.screenY, topSafe + 24, Math.max(topSafe + 40, bottomSafe - 24)),
    };
    dragDemoDir = dragDemoOrigin.x < W * 0.5 ? 1 : -1;
  }

  const e = clamp((dragDemoT - pauseBeforeArc) / arcDuration, 0, 1);
  const s = e * e * (3 - 2 * e) * TAU;
  const spanW = Math.min(300, W * 0.44);
  const spanH = Math.min(110, Math.max(46, (dragDemoOrigin.y - topSafe) * 0.55));
  const tx = clamp(
    dragDemoOrigin.x + dragDemoDir * spanW * ((1 - Math.cos(s)) * 0.5),
    48,
    Math.max(52, W - 48)
  );
  const ty = clamp(
    dragDemoOrigin.y - spanH * ((1 - Math.cos(s)) * 0.5) - spanH * 0.35 * Math.sin(s),
    topSafe,
    Math.max(topSafe + 20, bottomSafe)
  );

  catCtrl.pointerMove(tx, ty, now);
  if (!prevFrame?.grip?.on) {
    grabYarnWithCat();
  }
}

function tick(now: number): void {
  mainRafId = null;
  if (!shouldRunMainLoop()) {
    sharedWebGLPetEngine.releaseGpuMemory();
    return;
  }
  // Smart frame pacing: 60 FPS when actively interacting with the Control Center stage,
  // 25 FPS when unfocused / yielded to desktop overlay / preview tabs (eliminates 144Hz background burn!)
  const focused = document.hasFocus();
  const yielded = isLocalPetYieldedToOverlay();
  const targetIntervalMs =
    currentView === 'desktop'
      ? focused
        ? 40
        : 100
      : currentView === 'sheet'
        ? focused
          ? 32
          : 80
        : yielded
          ? focused
            ? 33
            : 120
          : 15.5;
  if (lastMainPaintMs > 0 && now - lastMainPaintMs < targetIntervalMs) {
    scheduleMainTick();
    return;
  }
  lastMainPaintMs = now;

  try {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    // Non-stage views (#desktop) do NOT need live Playground cat simulation or full-window canvas clears!
    if (currentView === 'desktop') {
      if (!mainCanvasCleared) {
        const cCtx = catCanvas.getContext('2d');
        const oCtx = overCanvas.getContext('2d');
        cCtx?.setTransform(1, 0, 0, 1, 0, 0);
        oCtx?.setTransform(1, 0, 0, 1, 0, 0);
        cCtx?.clearRect(0, 0, catCanvas.width, catCanvas.height);
        oCtx?.clearRect(0, 0, overCanvas.width, overCanvas.height);
        mainCanvasCleared = true;
      }
      audio.frame('', getActiveCoatKey(config));
      desktopView.update(dt, config);
      return;
    }
    mainCanvasCleared = false;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const catCtx = catCanvas.getContext('2d');
    const overCtx = overCanvas.getContext('2d');

    // Smoothly shrink cat to 0.58x when mouse hovers an open Finder menu (.mm)
    const overMenu =
      currentView === 'play' &&
      !isTouchPointer &&
      desktopFiles.isOverMenu(lastPointerClient.x, lastPointerClient.y);
    menuShrinkBlend += ((overMenu ? 1 : 0) - menuShrinkBlend) * (1 - Math.exp(-dt / 0.07));
    if (menuShrinkBlend < 0.002) menuShrinkBlend = 0;

    let groomPose: CatFrame['pose'] | null = null;
    let groomSquint = 0;
    let speechlessPose: CatFrame['pose'] | null = null;
    let speechlessEyes = 0;
    let speechlessDots: [number, number, number] | null = null;
    let composedPose: CatFrame['pose'] | null = null;
    let drawX = lastCatFrame?.x ?? initX;
    let drawY = lastCatFrame?.y ?? initY;
    let drawScale = lastCatFrame?.scale ?? getBaseLiveScale();
    let drawAlphaMul = 1;
    let drawClip = lastCatFrame?.state ?? 'idle';
    let tongueOut = 0;
    let idlePlayBall: YarnBall | null = null;
    let idlePlayBallAlpha = 0;
    let idlePlayKind: string | null = null;

    if (!config.paused) {
      const reduced = isReducedMotion();
      syncActiveAnimal(config.species, config.customColors, config);
      catCtrl.setScale(getBaseLiveScale() * (1 - 0.42 * menuShrinkBlend));
      updateDragYarnDemo(dt, now, lastCatFrame);

      // Deep-sleep guard & free drag/petting interaction in Playground
      const deepSleepActiveNow = isPlayDeepSleepLocked();
      let deepSleepDraggingNow = false;
      if (deepSleepActiveNow && lastCatFrame) {
        const ds = playDeepSleep.step({
          active: true,
          dt,
          nowMs: now,
          petX: lastCatFrame.x,
          petY: lastCatFrame.y,
          pointerX: lastPointerClient.x,
          pointerY: lastPointerClient.y,
          pointerPressed: playDeepSleepPointerId !== null,
          scale: lastCatFrame.scale,
          boundsW: window.innerWidth,
          boundsH: window.innerHeight,
        });
        deepSleepDraggingNow = ds.dragging;
        if (ds.dragging) {
          relocatePlayCatTo(ds.x, ds.y, lastCatFrame.scale);
          playFollower.snapTo(ds.x, ds.y, now / 1000);
          lastFedFollowPos = { x: ds.x, y: ds.y };
        }
        if (ds.wakeReason !== null) {
          wakePlayFromDeepSleep(ds.x, ds.y, now, ds.wakeReason);
        } else {
          const desiredCursor = ds.dragging ? 'grabbing' : ds.hoveringPet ? 'grab' : '';
          if (document.body.style.cursor !== desiredCursor && (desiredCursor || document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing')) {
            document.body.style.cursor = desiredCursor;
          }
        }
      } else if (playDeepSleep.isLocked) {
        playDeepSleep.reset();
        playDeepSleepPointerId = null;
        if (document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing') {
          document.body.style.cursor = '';
        }
      }

      // Drive smooth anti-teleport organic pursuit + predatory stalking-crouch/pounce on Play/Square
      const directControlBusy =
        playDeepSleep.isLocked ||
        yarn.dragging ||
        dragDemoLocked ||
        fileDragging ||
        loadLocked ||
        playView.isVolumeDragging ||
        isTouchPointer ||
        Boolean(suppressStageHoverAnchor) ||
        currentView === 'sheet';
      const inShakeNow =
        lastCatFrame?.state === 'spinFall' || lastCatFrame?.state === 'purr360';
      if (lastCatFrame?.state === 'spinFall') {
        // Keep dizzy pet firmly planted in place in Playground while mouse moves freely!
        playFollower.snapTo(lastCatFrame.x, lastCatFrame.y, now / 1000);
        lastFedFollowPos = { x: lastCatFrame.x, y: lastCatFrame.y };
        playPounceCrouch = 0;
        playPounceAir = 0;
      } else if (playPointerActive && !directControlBusy && !reduced && isLiveStageView(currentView)) {
        const followed = playFollower.advance(
          lastPointerClient.x,
          lastPointerClient.y,
          now / 1000,
          config.followSpeed,
          false,
          config.pounceCatchup !== false && !inShakeNow && !playEntrance.isActive
        );
        const stepMoved = Math.hypot(
          followed.x - lastFedFollowPos.x,
          followed.y - lastFedFollowPos.y
        );
        if (stepMoved > 0.25) {
          lastFedFollowPos = { x: followed.x, y: followed.y };
          catCtrl.pointerMove(followed.x, followed.y, now);
        }
        const pounceEligible =
          !inShakeNow &&
          !playEntrance.isActive &&
          lastCatFrame?.state !== 'sleep' &&
          lastCatFrame?.state !== 'lieDown';
        const targetCrouch =
          pounceEligible && followed.pounceCharge > 0.02 ? clamp(followed.pounceCharge, 0, 1) : 0;
        playPounceCrouch +=
          (targetCrouch - playPounceCrouch) *
          (1 - Math.exp(-dt / (targetCrouch > playPounceCrouch ? 0.048 : 0.075)));
        if (playPounceCrouch < 0.008) playPounceCrouch = 0;

        const prevAir = playPounceAir;
        const targetAir =
          pounceEligible && followed.pounceIntensity > 0.02
            ? clamp(followed.pounceIntensity, 0, 1)
            : 0;
        playPounceAir +=
          (targetAir - playPounceAir) *
          (1 - Math.exp(-dt / (targetAir > playPounceAir ? 0.036 : 0.085)));
        if (playPounceAir < 0.008) playPounceAir = 0;
        playPouncePhase = followed.pouncePhase ?? 0;
        playPounceDirX = followed.pounceDirX;
        playPounceDirY = followed.pounceDirY;

        if (prevAir > 0.25 && playPounceAir <= 0.25 && targetAir < 0.15) {
          playPounceLand = Math.max(playPounceLand, clamp(prevAir * 1.15, 0.35, 1.0));
        }
      } else {
        playPounceCrouch *= Math.exp(-dt / 0.06);
        playPounceAir *= Math.exp(-dt / 0.06);
        if (playPounceCrouch < 0.008) playPounceCrouch = 0;
        if (playPounceAir < 0.008) playPounceAir = 0;
      }
      if (playPounceLand > 0) {
        playPounceLand = Math.max(0, playPounceLand - dt * 5.2);
      }

      // Respect user-configured sleep delay & suspend sleep during grooming / idle play / post-play rest / entrance
      const tune = catCtrl._.TUNE as { sleepAfter?: number };
      const savedSleepAfter = tune.sleepAfter;
      const desiredSleep = clamp(config.idleSleepSec ?? 5, 1.5, 60);
      const suspendSleep =
        playGroom.isSuspendingSleep ||
        playIdlePlay.isSuspendingSleep ||
        playSpeechless.isActive ||
        playEntrance.isActive;
      tune.sleepAfter = suspendSleep ? 1e9 : desiredSleep;
      try {
        lastCatFrame = catCtrl.update(dt, now);
      } finally {
        tune.sleepAfter = savedSleepAfter;
      }

      ripples.update(dt);

      const localYielded = isLocalPetYieldedToOverlay();
      const coatKey = getActiveCoatKey(config);

      if (lastCatFrame) {
        drawX = lastCatFrame.x;
        drawY = lastCatFrame.y;
        drawScale = lastCatFrame.scale;
        drawClip = lastCatFrame.state;

        if (playDeepSleep.isLocked && lastCatFrame.state === 'sleep') {
          drawX = playDeepSleep.position.x;
          drawY = playDeepSleep.position.y;
        } else if (lastCatFrame.state === 'wake' && playWakeAnchor) {
          drawX = playWakeAnchor.x;
          drawY = playWakeAnchor.y;
        } else if (
          lastCatFrame.state !== 'wake' &&
          lastCatFrame.state !== 'sleep' &&
          lastCatFrame.state !== 'lieDown'
        ) {
          playWakeAnchor = null;
        }

        const entranceFrame =
          currentView === 'play' || currentView === 'square'
            ? playEntrance.update(dt, config.species, {
                targetX: clamp(lastCatFrame.x, 100, Math.max(110, window.innerWidth - 100)),
                targetY: clamp(lastCatFrame.y, 140, Math.max(150, window.innerHeight - 140)),
              })
            : {
                active: false,
                phase: 'done' as const,
                x: lastCatFrame.x,
                y: lastCatFrame.y,
                scaleMultiplier: 1,
                alpha: 1,
                pose: null,
                tongueOut: 0,
                justArrived: false,
              };

        if (entranceFrame.justArrived && !localYielded) {
          audio.meow(0.42, coatKey);
        }

        const activeAudioState =
          !localYielded && isLiveStageView(currentView)
            ? entranceFrame.active
              ? entranceFrame.phase === 'run'
                ? 'run'
                : 'idle'
              : lastCatFrame.state
            : '';
        audio.frame(activeAudioState, coatKey);

        let rawPose: CatFrame['pose'] = lastCatFrame.pose;
        let sourceKey = 'ctrl';
        let idlePlayInPostPlayRest = false;
        let idlePlayActiveNow = false;

        if (entranceFrame.active && entranceFrame.pose) {
          rawPose = entranceFrame.pose;
          sourceKey = `entrance:${entranceFrame.phase}`;
          drawX = entranceFrame.x;
          drawY = entranceFrame.y;
          drawScale = lastCatFrame.scale * entranceFrame.scaleMultiplier;
          drawAlphaMul = entranceFrame.alpha;
          drawClip = entranceFrame.phase === 'run' ? 'run' : 'sit';
          tongueOut = entranceFrame.tongueOut;
          playGroom.cancel();
          playIdlePlay.onUserInterrupt();
        } else {
          if (currentView === 'play') {
            const curCatZ = lastCatFrame.y / SE;
            const catVx = (lastCatFrame.x - prevCatFloor.x) / dt;
            const catVz = (curCatZ - prevCatFloor.z) / dt;
            prevCatFloor = { x: lastCatFrame.x, z: curCatZ };

            const carryingYarn =
              yarn.dragging || (dragDemoLocked && dragDemoPhase === 'drag');
            const busyInteracting = carryingYarn || fileDragging || loadLocked || playView.isVolumeDragging;

            const spFrame = playSpeechless.update(
              now,
              lastPointerClient.x,
              lastPointerClient.y,
              lastCatFrame.x,
              lastCatFrame.y,
              lastCatFrame.state,
              lastCatFrame.pose,
              {
                enabled: config.speechlessReaction !== false && playPounceAir < 0.15 && playPounceCrouch < 0.15,
                dragging: carryingYarn || fileDragging,
                interrupted: loadLocked || playView.isVolumeDragging,
              }
            );

            if (spFrame.active && spFrame.pose) {
              speechlessPose = spFrame.pose;
              speechlessEyes = spFrame.eyes;
              speechlessDots = spFrame.dots;
              playGroom.cancel();
              playIdlePlay.onUserInterrupt();
            } else {
              // Probabilistic idle play before sleep (3.5s stillness -> play -> 2.5s rest -> MUST sleep!)
              const idleRes = playIdlePlay.update({
                dt,
                state: lastCatFrame.state,
                basePose: lastCatFrame.pose,
                petX: lastCatFrame.x,
                petY: lastCatFrame.y,
                scale: lastCatFrame.scale,
                species: config.species,
                idleSleepSec: desiredSleep,
                boundsW: window.innerWidth,
                boundsH: window.innerHeight,
                enabled: !busyInteracting,
                interrupted: playUserInterrupted || busyInteracting,
                reducedMotion: reduced,
              });
              idlePlayBall = idleRes.ball;
              idlePlayBallAlpha = idleRes.ballAlpha;
              idlePlayKind = idleRes.kind;
              idlePlayInPostPlayRest = Boolean(idleRes.inPostPlayRest);
              idlePlayActiveNow = idleRes.active;

              if (idleRes.batHitSide && !localYielded) {
                audio.paw(idleRes.batHitSide, coatKey);
                if (idleRes.ball && !reduced) {
                  ripples.spawn(
                    idleRes.ball.screenX,
                    idleRes.ball.floorY,
                    lastCatFrame.scale,
                    idleRes.batHitSide
                  );
                }
              }

              if (idleRes.requestImmediateSleep) {
                // Guarantee: always go straight to rest/sleep after 2.5s post-play calm rest!
                playGroom.cancel();
                catCtrl.trigger('lieDown');
              }

              if (idleRes.active && idleRes.pose) {
                playGroom.cancel();
                rawPose = idleRes.pose;
                sourceKey = `idlePlay:${idleRes.kind}`;
                tongueOut = idleRes.tongueOut;
                drawClip = idleRes.kind === 'ballBatFly' ? 'pawLeft' : 'sit';
              } else if (!idleRes.suspendsSleep && !playIdlePlay.pendingForcedSleep) {
                const grFrame = playGroom.update(
                  now,
                  lastCatFrame.state,
                  lastCatFrame.pose,
                  desiredSleep,
                  config.idleGrooming !== false,
                  busyInteracting
                );
                if (grFrame.active && grFrame.pose) {
                  groomPose = grFrame.pose;
                  groomSquint = grFrame.squintAmount;
                }
              } else {
                playGroom.cancel();
              }
            }

            if (carryingYarn) {
              yarnCarryTime += dt;
              const r = yarn.radius;
              const yaw = lastCatFrame.pose.root.yaw;
              const hsX = lastCatFrame.hotspot.x;
              const hsFloorY = lastCatFrame.hotspot.y + r * CE;

              let targetFloorX = hsX;
              let targetFloorY = hsFloorY;
              if (lastCatFrame.grip && lastCatFrame.grip.g > 0.01) {
                const g = lastCatFrame.grip.g;
                const gripFloorX = lastCatFrame.grip.x + Math.sin(yaw) * r * 0.85;
                const gripFloorY = lastCatFrame.grip.y + Math.cos(yaw) * r * 0.85 * SE;
                targetFloorX = hsX + (gripFloorX - hsX) * g;
                targetFloorY = hsFloorY + (gripFloorY - hsFloorY) * g;
              }
              const blendAlpha = Math.max(1 - Math.exp(-dt / 0.035), Math.min(1, yarnCarryTime / 0.3));
              yarn.carry(targetFloorX, targetFloorY, dt, blendAlpha, window.innerWidth, window.innerHeight);
              yarnUnderCatLock = true;
            } else {
              yarn.update(dt, window.innerWidth, window.innerHeight, false);

              // Cat chest collision nudges/pushes the yarn ball when walking or running into it!
              const aimingAtYarn = yarn.hitTest(
                lastCatFrame.hotspot.x,
                lastCatFrame.hotspot.y,
                'aim'
              );
              if (!aimingAtYarn && !fileDragging && !playView.isVolumeDragging && !playDeepSleep.isLocked) {
                yarn.collideWithCat(
                  lastCatFrame.x,
                  lastCatFrame.y,
                  lastCatFrame.pose.root.yaw,
                  catVx,
                  catVz,
                  lastCatFrame.scale,
                  window.innerWidth,
                  window.innerHeight
                );
              }

              // Release under-cat lock once yarn separates cleanly past cat's front reach
              if (yarnUnderCatLock) {
                const sep = Math.hypot(yarn.x - lastCatFrame.x, yarn.floorY - lastCatFrame.y);
                if (sep > 30 * lastCatFrame.scale + yarn.radius) {
                  yarnUnderCatLock = false;
                }
              }
            }
          }

          // Update petting variants and sleep variants (with deep-sleep ZZZ gating)
          const petRes = playPetting.update(
            lastCatFrame.state,
            lastCatFrame.pose,
            dt,
            config.species,
            reduced
          );
          const sleepRes = playSleep.update(
            lastCatFrame.state,
            lastCatFrame.pose,
            dt,
            config.species,
            reduced
          );

          if (speechlessPose) {
            rawPose = speechlessPose;
            sourceKey = 'speechless';
          } else if (sourceKey.startsWith('idlePlay:')) {
            // Keep active idle play pose
          } else if (groomPose) {
            rawPose = groomPose;
            sourceKey = 'groom';
          } else if (petRes.active) {
            rawPose = petRes.pose;
            sourceKey = `petting:${petRes.variant}`;
            tongueOut = petRes.tongueOut;
          } else if (
            lastCatFrame.state === 'lieDown' ||
            lastCatFrame.state === 'sleep' ||
            lastCatFrame.state === 'wake'
          ) {
            rawPose = sleepRes.pose;
            if (playDeepSleep.isLocked && lastCatFrame.state === 'sleep') {
              rawPose = playDeepSleep.applyPoseFeedback(rawPose, config.species);
            }
            sourceKey =
              lastCatFrame.state === 'wake'
                ? 'sleep:wake'
                : `sleep:${sleepRes.variant}`;
          } else {
            rawPose = lastCatFrame.pose;
            sourceKey = 'ctrl';
            if (!reduced && (playPounceCrouch > 0.015 || playPounceAir > 0.015 || playPounceLand > 0.015)) {
              rawPose = applyOrganicPouncePose(rawPose, {
                crouch: playPounceCrouch,
                air: playPounceAir,
                phase: playPouncePhase,
                land: playPounceLand,
                dirX: playPounceDirX,
                dirY: playPounceDirY,
                nowMs: now,
              });
            }
          }

          // Apply living procedural micro-life layer (breathing, aperiodic blinking, ear radar,
          // curious head tilt, turn banking, braking follow-through, and secondary spring tail)
          if (!reduced) {
            const muteLiving =
              Boolean(speechlessPose) ||
              idlePlayActiveNow ||
              Boolean(groomPose) ||
              petRes.active ||
              deepSleepDraggingNow ||
              yarn.dragging ||
              fileDragging ||
              playPounceAir > 0.12 ||
              playPounceCrouch > 0.25;
            rawPose = playLivingMotion.apply(rawPose, {
              dt,
              state: lastCatFrame.state,
              petX: drawX,
              petY: drawY,
              pointerX: lastPointerClient.x,
              pointerY: lastPointerClient.y,
              scale: drawScale,
              species: config.species,
              reducedMotion: reduced,
              suppressed: muteLiving,
              extraExertion: playPounceAir > 0.05 ? 0.88 : idlePlayActiveNow ? 0.65 : 0,
              drowsyHint: idlePlayInPostPlayRest ? 0.72 : 0,
            });
          }
        }

        composedPose = playPoseSmoother.apply(rawPose, sourceKey, dt, reduced);
      }
      playUserInterrupted = false;
    } else {
      audio.frame('', getActiveCoatKey(config));
    }

    if (catCtx && overCtx) {
      catCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      overCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      catCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      overCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      const isPlay = currentView === 'play';
      const showLivePet =
        !config.paused &&
        !isLocalPetYieldedToOverlay() &&
        lastCatFrame !== null &&
        isLiveStageView(currentView);
      const yarnAlpha = yarn.dragging || (dragDemoLocked && dragDemoPhase === 'drag') ? 0.7 : 1;

      // Floor click ripples render on #cat underneath cat & yarn
      if (isPlay) {
        ripples.render(catCtx);
      }

      if (showLivePet && lastCatFrame) {
        const coatKey = getActiveCoatKey(config);
        const isRig3D = getCoatMeta(config.species).kind === 'rig3d';
        const petOpacity = clamp((config.opacity ?? 1) * drawAlphaMul, 0, 1);
        const renderPose = composedPose ?? speechlessPose ?? groomPose ?? lastCatFrame.pose;
        const viewBox: [number, number, number, number] = [
          10,
          66,
          window.innerWidth - 10,
          window.innerHeight - 10,
        ];

        // Subtle feathered hotspot dot only when pointer leads ahead of the cat
        if (
          config.showHotspotDot &&
          !playEntrance.isActive &&
          !playDeepSleep.isLocked &&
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
          ctx.save();
          ctx.globalAlpha = petOpacity;
          drawPet(ctx, renderPose, {
            x: drawX,
            y: drawY,
            scale: drawScale,
            species: config.species,
            customColors: config.customColors,
            coat: coatKey,
            clip: drawClip,
            shadow: true,
            outline: true,
            rim: true,
            fx: true,
            view: viewBox,
          });
          if (!isRig3D && tongueOut > 0.05) {
            drawHappyTongueBlep(
              ctx,
              renderPose,
              drawX,
              drawY,
              drawScale,
              tongueOut,
              coatKey
            );
          }
          if (!isRig3D && groomSquint > 0.01) {
            drawEarScratchWink(
              ctx,
              renderPose,
              drawX,
              drawY,
              drawScale,
              groomSquint,
              coatKey
            );
          }
          if (speechlessPose) {
            drawSpeechlessOverlay(
              ctx,
              renderPose,
              drawX,
              drawY,
              drawScale,
              isRig3D ? 0 : speechlessEyes,
              speechlessDots,
              now,
              coatKey
            );
          }
          ctx.restore();
        };

        if (isPlay) {
          const idleBallInFront =
            idlePlayBall !== null &&
            idlePlayBallAlpha > 0.01 &&
            (idlePlayKind === 'ballHugRoll' || idlePlayBall.floorY >= drawY - 2);
          const yarnInFront = !yarnUnderCatLock && yarn.floorY > drawY;

          if (!yarnInFront) {
            yarn.render(catCtx, yarnAlpha);
          }
          if (idlePlayBall && idlePlayBallAlpha > 0.01 && !idleBallInFront) {
            idlePlayBall.render(catCtx, idlePlayBallAlpha * petOpacity);
          }
          drawCat(overCtx);
          if (yarnInFront) {
            yarn.render(overCtx, yarnAlpha);
          }
          if (idlePlayBall && idlePlayBallAlpha > 0.01 && idleBallInFront) {
            idlePlayBall.render(overCtx, idlePlayBallAlpha * petOpacity);
          }
        } else {
          drawCat(overCtx);
        }
      } else if (isPlay) {
        yarn.render(catCtx, yarnAlpha);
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
        animateIcons: focused || !yielded,
      });
    } else if (currentView === 'sheet') {
      sheetView.update(dt, config);
    } else if (currentView === 'square') {
      squareView.update(dt, config);
    }
  } catch (err) {
    console.error('[main] tick error (recovering):', err);
  } finally {
    scheduleMainTick();
  }
}

scheduleMainTick();
