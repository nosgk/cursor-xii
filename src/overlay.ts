import type { GlobalInputEvent, PetConfig } from './engine/types';
import {
  animalRegistry,
  CatClips,
  CatController,
  CatPose,
  CatRig,
  drawPet,
  getActiveCoatKey,
  type CatControllerInstance,
  type CatFrame,
  type CatPoseData,
} from './engine/catRuntime';
import { PetAudio } from './engine/audio';
import {
  createTauriAnimalBridge,
  fetchNativeConfig,
  fetchOverlayBounds,
  loadLocalConfig,
  subscribeGlobalInput,
  subscribeNativeConfig,
  type OverlayBounds,
} from './ui/tauriBridge';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const canvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const audio = new PetAudio();
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

let config: PetConfig = loadLocalConfig();
let bounds: OverlayBounds = {
  x: 0,
  y: 0,
  width: window.innerWidth,
  height: window.innerHeight,
  scaleFactor: window.devicePixelRatio || 1,
};

// Target cursor (raw OS pointer) and speed-limited follower position (inspired by 0xlau/CatCursor)
let targetX = window.innerWidth * 0.5;
let targetY = window.innerHeight * 0.5;
let followX = targetX;
let followY = targetY;

// Non-blocking drag gesture recognizer (ported from 0xlau/CatCursor Input.swift)
let leftDown = false;
let leftDownAt = 0;
let leftDownX = 0;
let leftDownY = 0;
let dragging = false;

// Drag paw stabilization & pointer clearance state (ported from 0xlau/CatCursor overlay.js)
let pull = 0;
let facing = -Math.PI / 4;
let smoothGap = 0;
let lastFrame: CatFrame | null = null;
let cat: CatControllerInstance = createOverlayController(targetX, targetY);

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

function createOverlayController(x: number, y: number, heading?: number): CatControllerInstance {
  const ctrl = CatController.create({
    x,
    y,
    scale: getOverlayScale(),
    heading,
    width: window.innerWidth,
    height: window.innerHeight,
    reducedMotion,
  });

  ctrl.on('hit', ({ side }) => {
    if (config.paused) return;
    audio.paw(side, getActiveCoatKey(config));
  });
  ctrl.on('meow', ({ loud }) => {
    if (config.paused) return;
    audio.meow(loud, getActiveCoatKey(config));
  });
  ctrl.on('state', ({ state, prev }) => {
    if (config.paused) return;
    audio.onStateChange(state, prev, getActiveCoatKey(config));
  });

  return ctrl;
}

function getOverlayScale(): number {
  return 0.88 * clamp(config.scale, 0.5, 2.0);
}

function syncAudio(): void {
  audio.setEnabled(config.soundEnabled);
  audio.setVolume(config.volume);
}

function projectedPawMidpoint(pose: CatPoseData): { x: number; y: number } {
  const sk = CatRig.solve(pose);
  const l = CatRig.project(sk.legFL.foot);
  const r = CatRig.project(sk.legFR.foot);
  return { x: (l.x + r.x) * 0.5, y: (l.y + r.y) * 0.5 };
}

function resizeOverlay(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  cat.setBounds(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', resizeOverlay);
resizeOverlay();

function beginDesktopDrag(): void {
  if (dragging) return;
  dragging = true;
  if (!pull) {
    facing = lastFrame?.pose.root.yaw ?? -Math.PI / 4;
  }
  if (!cat.grab({ height: 2, dy: 0 })) {
    cat = createOverlayController(followX, followY, facing);
    cat.grab({ height: 2, dy: 0 });
  }
}

function endDesktopDrag(): void {
  if (!dragging) return;
  dragging = false;
  cat.drop();
}

function handleGlobalEvent(ev: GlobalInputEvent): void {
  if (config.paused || !config.overlayEnabled) return;

  const now = performance.now();
  const scaleFactor = bounds.scaleFactor || window.devicePixelRatio || 1;
  const localX = clamp((ev.x - bounds.x) / scaleFactor, 0, window.innerWidth);
  const localY = clamp((ev.y - bounds.y) / scaleFactor, 0, window.innerHeight);

  switch (ev.kind) {
    case 'move': {
      targetX = localX;
      targetY = localY;
      if (leftDown && !dragging) {
        const elapsed = (now - leftDownAt) / 1000;
        const dist = Math.hypot(localX - leftDownX, localY - leftDownY);
        if (elapsed >= 0.22 || (elapsed >= 0.14 && dist >= 4) || dist >= 12) {
          beginDesktopDrag();
        }
      }
      break;
    }
    case 'left_down':
      targetX = localX;
      targetY = localY;
      leftDown = true;
      leftDownAt = now;
      leftDownX = localX;
      leftDownY = localY;
      if (config.reactClicks) {
        cat.press('left', followX, followY, now);
      }
      break;
    case 'left_up':
      leftDown = false;
      endDesktopDrag();
      break;
    case 'right_down':
      targetX = localX;
      targetY = localY;
      if (config.reactClicks && !dragging) {
        cat.press('right', followX, followY, now);
      }
      break;
    case 'middle_down':
      targetX = localX;
      targetY = localY;
      if (config.reactClicks && !dragging) {
        cat.press('both', followX, followY, now);
      }
      break;
    case 'wheel':
      if (config.reactScroll && !dragging) {
        const delta = typeof ev.delta === 'number' && Number.isFinite(ev.delta) ? ev.delta : 120;
        cat.scroll(0, delta, now);
      }
      break;
    case 'busy':
      if (config.reactBusyCursor) {
        cat.setLoading(Boolean(ev.busy));
      }
      break;
    case 'volume':
      if (config.reactSystemVolume) {
        if (typeof ev.volume === 'number') {
          config = { ...config, volume: ev.volume, soundEnabled: !ev.muted && ev.volume > 0.01 };
          syncAudio();
        }
        cat.meow(ev.muted ? 0 : (ev.volume ?? config.volume));
      }
      break;
  }
}

animalRegistry.onChange(() => {
  syncCustomAudio();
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
  cat.setScale(getOverlayScale());

  await subscribeNativeConfig((nextCfg) => {
    if (nextCfg.species !== config.species) audio.swapCoat();
    config = nextCfg;
    syncAudio();
    cat.setScale(getOverlayScale());
  });

  await subscribeGlobalInput((ev) => {
    handleGlobalEvent(ev);
  });
})();

let lastNow = performance.now();

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    if (config.overlayEnabled && !config.paused) {
      // Promote held left button to drag after 0.22s even before cursor moves
      if (leftDown && !dragging && (now - leftDownAt) / 1000 >= 0.22) {
        beginDesktopDrag();
      }

      // Speed-limited follower (2.0x = instant; lower values smoothly cap chase speed in px/s)
      if (config.followSpeed >= 1.98 || dragging) {
        followX = targetX;
        followY = targetY;
      } else {
        const maxSpeedPx = 360 + (clamp(config.followSpeed, 0.5, 2.0) - 0.5) * 1400;
        const dx = targetX - followX;
        const dy = targetY - followY;
        const dist = Math.hypot(dx, dy);
        const step = maxSpeedPx * dt;
        if (dist <= step || dist < 0.5) {
          followX = targetX;
          followY = targetY;
        } else {
          followX += (dx / dist) * step;
          followY += (dy / dist) * step;
        }
      }

      const scale = getOverlayScale();
      cat.setScale(scale);
      cat.pointerMove(followX, followY, now);

      const frame = (lastFrame = cat.update(dt, now));
      audio.frame(frame.state, getActiveCoatKey(config));

      // Pointer clearance gap collapses smoothly to 0 during paw swats so paws land on the exact click
      const targetGap = clamp(config.pointerGap || 0, 0, 60);
      const isSwat = frame.state.startsWith('paw');
      smoothGap += ((isSwat ? 0 : targetGap) - smoothGap) * (1 - Math.exp(-dt / 0.065));

      const relX = frame.x - followX;
      const relY = frame.y - followY;
      const relLen = Math.hypot(relX, relY);
      let drawX = frame.x + smoothGap * (relLen > 2 ? relX / relLen : 1);
      let drawY = frame.y + smoothGap * (relLen > 2 ? relY / relLen : 0);

      // Drag paw stabilization (ported from 0xlau/CatCursor overlay.js)
      pull = reducedMotion ? (dragging ? 1 : 0) : clamp(pull + dt * (dragging ? 12 : -6), 0, 1);
      const w = pull * pull * (3 - 2 * pull);
      let pose: CatPoseData = frame.pose;

      if (w > 0) {
        const edgeMargin = 95 * scale;
        const edge = followX < edgeMargin ? 1 : followX > window.innerWidth - edgeMargin ? -1 : 0;
        const reach = CatClips.stretchAt(0, 2);
        const yaw = pose.root.yaw;
        const targetYaw = edge && edge * Math.sin(yaw) < 0.35 ? edge * 0.88 : yaw;
        const turn = CatPose.wrap(targetYaw - facing);
        facing += clamp(turn, -dt * 17, dt * 17);

        pose = {
          ...pose,
          root: { ...pose.root, yaw: yaw + CatPose.wrap(facing - yaw) * w },
        };
        for (const key of ['legFL', 'legFR'] as const) {
          const leg = { ...pose[key] };
          for (const axis of ['x', 'y', 'z', 'curl'] as const) {
            leg[axis] += (reach[key][axis] - leg[axis]) * w;
          }
          pose[key] = leg;
        }
        const anchor = projectedPawMidpoint(pose);
        const dx = drawX - followX;
        const dy = drawY - followY;
        drawX = followX + dx * (1 - w) - anchor.x * scale * w;
        drawY = followY + dy * (1 - w) - anchor.y * scale * w;
      }

      // Optional replacement dot / hotspot indicator
      if (config.hideSystemCursor) {
        ctx.save();
        ctx.fillStyle = '#050505';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 4.2, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (config.showHotspotDot && frame.away > 18 && !dragging) {
        const dotAlpha = Math.min(0.55, (frame.away - 18) / 72);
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

      drawPet(ctx, pose, {
        x: drawX,
        y: drawY,
        scale,
        species: config.species,
        customColors: config.customColors,
        coat: getActiveCoatKey(config),
        clip: frame.state,
        shadow: true,
        outline: true,
        rim: true,
        fx: true,
        view: [8, 8, window.innerWidth - 8, window.innerHeight - 8],
      });
    } else {
      audio.frame('', getActiveCoatKey(config));
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
