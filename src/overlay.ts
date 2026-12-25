import type { GlobalInputEvent, PetConfig } from './engine/types';
import { resolveSpecies } from './engine/species';
import { renderPet } from './engine/renderer';
import { PetController } from './engine/controller';
import { TAU } from './engine/math3d';
import {
  fetchNativeConfig,
  fetchOverlayBounds,
  loadLocalConfig,
  subscribeGlobalInput,
  subscribeNativeConfig,
  type OverlayBounds,
} from './ui/tauriBridge';

const canvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const controller = new PetController(320, 240);

let config: PetConfig = loadLocalConfig();
let bounds: OverlayBounds = {
  x: 0,
  y: 0,
  width: window.innerWidth,
  height: window.innerHeight,
  scaleFactor: window.devicePixelRatio || 1,
};

let leftButtonDown = false;
let leftDownX = 0;
let leftDownY = 0;

function resizeOverlay(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}

window.addEventListener('resize', resizeOverlay);
resizeOverlay();

function handleGlobalEvent(ev: GlobalInputEvent): void {
  if (config.paused || !config.overlayEnabled) return;

  // Convert physical desktop screen coordinates into overlay CSS pixel coordinates
  const scale = bounds.scaleFactor || window.devicePixelRatio || 1;
  const localX = (ev.x - bounds.x) / scale;
  const localY = (ev.y - bounds.y) / scale;

  switch (ev.kind) {
    case 'move':
      controller.onPointerMove(localX, localY);
      if (leftButtonDown && Math.hypot(localX - leftDownX, localY - leftDownY) > 10) {
        controller.setDragging(true);
      }
      break;
    case 'left_down':
      leftButtonDown = true;
      leftDownX = localX;
      leftDownY = localY;
      controller.onPointerMove(localX, localY);
      controller.onLeftClick(config);
      break;
    case 'left_up':
      leftButtonDown = false;
      controller.setDragging(false);
      break;
    case 'right_down':
      controller.onPointerMove(localX, localY);
      controller.onRightClick(config);
      break;
    case 'middle_down':
      controller.onPointerMove(localX, localY);
      controller.onMiddleClick(config);
      break;
    case 'wheel':
      controller.onScroll(config);
      break;
    case 'busy':
      if (config.reactBusyCursor) {
        controller.setLoading(Boolean(ev.busy));
      }
      break;
    case 'volume':
      if (config.reactSystemVolume) {
        if (typeof ev.volume === 'number') {
          config = { ...config, volume: ev.volume, soundEnabled: !ev.muted && ev.volume > 0.01 };
        }
        controller.triggerMeow(config);
      }
      break;
  }
}

void (async () => {
  const [nativeCfg, nativeBounds] = await Promise.all([
    fetchNativeConfig(),
    fetchOverlayBounds(),
  ]);
  if (nativeCfg) config = nativeCfg;
  if (nativeBounds) bounds = nativeBounds;

  await subscribeNativeConfig((nextCfg) => {
    config = nextCfg;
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
      controller.update(dt, config);
      const sp = resolveSpecies(config.species, config.customColors);
      const pose = controller.getPose(config);

      if (config.hideSystemCursor) {
        ctx.save();
        ctx.fillStyle = '#050505';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(controller.pointerX, controller.pointerY, 4.2, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (config.showHotspotDot && controller.pointerGap > 14) {
        const dotAlpha = Math.min(0.55, (controller.pointerGap - 14) / 70);
        const grad = ctx.createRadialGradient(
          controller.pointerX,
          controller.pointerY,
          0.5,
          controller.pointerX,
          controller.pointerY,
          6.5
        );
        grad.addColorStop(0, `rgba(110, 110, 108, ${dotAlpha})`);
        grad.addColorStop(1, 'rgba(110, 110, 108, 0)');
        ctx.save();
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(controller.pointerX, controller.pointerY, 6.5, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      const liveScale = 50 * config.scale;
      renderPet(ctx, {
        x: controller.petX,
        y: controller.petY,
        scale: liveScale,
        yaw: controller.yaw,
        species: sp,
        pose,
        showShadow: true,
        outlinePx: Math.max(3.0, liveScale * 0.068),
      });
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
