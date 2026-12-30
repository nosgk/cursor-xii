import type { ActionId, PetConfig } from '../engine/types';
import {
  animalRegistry,
  CatClips,
  drawPet,
  getActiveCoatKey,
  getAnimalScale,
  getClipPose,
  type CatClipName,
} from '../engine/catRuntime';
import { onLocaleChange, t } from '../i18n';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export interface DockActionDef {
  id: ActionId;
  label: string;
  touchLabel?: string;
  clip: CatClipName;
  yaw: number;
  iconPhase: number;
  scaleRatio: number;
  yRatio: number;
  shortcut?: string;
}

export const DOCK_ACTIONS: DockActionDef[] = [
  { id: 'move', label: 'Move', touchLabel: 'Walk', clip: 'walk', yaw: -0.62, iconPhase: 0.36, scaleRatio: 0.0064, yRatio: 0.80 },
  { id: 'left', label: 'Left click', touchLabel: 'Tap', clip: 'pawLeft', yaw: -0.58, iconPhase: 0.24, scaleRatio: 0.0063, yRatio: 0.81 },
  { id: 'right', label: 'Right click', touchLabel: 'Long press', clip: 'pawRight', yaw: -0.58, iconPhase: 0.24, scaleRatio: 0.0063, yRatio: 0.81 },
  { id: 'both', label: 'Middle click', touchLabel: 'Three fingers', clip: 'pawBoth', yaw: -0.26, iconPhase: 0.27, scaleRatio: 0.0060, yRatio: 0.82 },
  { id: 'drag', label: 'Drag yarn', clip: 'stretch', yaw: -0.78, iconPhase: 0.35, scaleRatio: 0.0062, yRatio: 0.80 },
  { id: 'load', label: 'Load', clip: 'loading', yaw: -0.22, iconPhase: 0.14, scaleRatio: 0.0062, yRatio: 0.81, shortcut: 'L' },
  { id: 'scroll', label: 'Scroll', touchLabel: 'Two fingers', clip: 'roll', yaw: -0.42, iconPhase: 0.90, scaleRatio: 0.0065, yRatio: 0.80 },
  { id: 'volume', label: 'Volume', clip: 'meow', yaw: -0.58, iconPhase: 0.42, scaleRatio: 0.0058, yRatio: 0.87 },
  { id: 'gentle', label: 'Pet', clip: 'purr360', yaw: -0.32, iconPhase: 0.30, scaleRatio: 0.0062, yRatio: 0.80 },
  { id: 'hard', label: 'Dizzy', clip: 'spinFall', yaw: -0.62, iconPhase: 0.72, scaleRatio: 0.0060, yRatio: 0.81 },
  { id: 'rest', label: 'Rest', clip: 'sleep', yaw: -0.58, iconPhase: 0.32, scaleRatio: 0.0064, yRatio: 0.80 },
];

export interface VolumeSlideEvent {
  volume: number;
  clientX: number;
  clientY: number;
  dragging: boolean;
}

export interface PlayViewCallbacks {
  onActionClick: (action: ActionId) => void;
  onVolumeChange: (ev: VolumeSlideEvent) => void;
}

export interface PlayDockState {
  activeAction: ActionId;
  loadLocked: boolean;
  dragLocked: boolean;
  animateIcons?: boolean;
}

export class PlayView {
  private movesEl: HTMLElement;
  private volPill: HTMLElement;
  private volTrack: HTMLElement;
  private volFill: HTMLElement;
  private volIcon: HTMLElement;
  private buttons = new Map<ActionId, HTMLButtonElement>();
  private labels = new Map<ActionId, HTMLSpanElement>();
  private canvases = new Map<ActionId, HTMLCanvasElement>();
  private volHideTimer: number | null = null;
  private volDragging = false;
  private hoveredAction: ActionId | null = null;
  private touchMode = false;
  private previewTime = 0;
  private animAccum = 0;
  private lastStaticKey = '';
  private lastActiveId: ActionId | null = null;

  constructor(private callbacks: PlayViewCallbacks) {
    this.movesEl = document.getElementById('moves') as HTMLElement;
    this.volPill = document.getElementById('vol') as HTMLElement;
    this.volTrack = this.volPill.querySelector('.vol-track') as HTMLElement;
    this.volFill = this.volPill.querySelector('.vol-fill') as HTMLElement;
    this.volIcon = this.volPill.querySelector('.vol-icon') as HTMLElement;

    this.volIcon.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>`;

    this.buildDock();
    this.bindVolumeBar();
    this.syncLocale();

    onLocaleChange(() => {
      this.syncLocale();
    });
  }

  get isVolumeOpen(): boolean {
    return this.volPill.classList.contains('open');
  }

  get isVolumeDragging(): boolean {
    return this.volDragging;
  }

  syncLocale(): void {
    const s = t();
    this.volPill.setAttribute('aria-label', s.play.volumeAria);
    this.movesEl.setAttribute('aria-label', s.play.petActionsAria);
    const desktopFilesEl = document.getElementById('desktop-files');
    if (desktopFilesEl) desktopFilesEl.setAttribute('aria-label', s.play.desktopItemsAria);

    for (const act of DOCK_ACTIONS) {
      const span = this.labels.get(act.id);
      if (span) {
        const entry = s.dock[act.id];
        span.textContent = this.touchMode && entry.touchLabel ? entry.touchLabel : entry.label;
      }
    }
  }

  setTouchMode(isTouch: boolean): void {
    if (this.touchMode === isTouch) return;
    this.touchMode = isTouch;
    this.syncLocale();
  }

  private buildDock(): void {
    this.movesEl.innerHTML = '';
    const s = t();
    for (const act of DOCK_ACTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `move-${act.id}`;
      btn.className = 'move-btn';
      if (act.shortcut) {
        btn.setAttribute('aria-keyshortcuts', act.shortcut);
        btn.setAttribute('aria-pressed', 'false');
      }
      if (act.id === 'drag') {
        btn.setAttribute('aria-pressed', 'false');
      }

      const pad = document.createElement('i');
      pad.className = 'pad';
      pad.setAttribute('aria-hidden', 'true');

      // 2x HiDPI backing store for crisp dock icons on desktop and mobile
      const cv = document.createElement('canvas');
      cv.width = 220;
      cv.height = 176;

      const label = document.createElement('span');
      const entry = s.dock[act.id];
      label.textContent = this.touchMode && entry.touchLabel ? entry.touchLabel : entry.label;

      btn.append(pad, cv, label);

      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'touch') this.hoveredAction = act.id;
      });
      btn.addEventListener('pointerleave', () => {
        if (this.hoveredAction === act.id) this.hoveredAction = null;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (act.id === 'volume') {
          this.showVolumeBar(3400);
        }
        this.callbacks.onActionClick(act.id);
      });

      this.buttons.set(act.id, btn);
      this.labels.set(act.id, label);
      this.canvases.set(act.id, cv);
      this.movesEl.appendChild(btn);
    }
  }

  private bindVolumeBar(): void {
    const emitFromClientY = (clientY: number, dragging: boolean) => {
      const rect = this.volTrack.getBoundingClientRect();
      const frac = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
      this.callbacks.onVolumeChange({
        volume: frac,
        clientX: rect.right,
        clientY: clamp(clientY, rect.top, rect.bottom),
        dragging,
      });
    };

    this.volPill.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const pointerId = e.pointerId;
      this.volDragging = true;
      this.volPill.classList.add('open', 'held');
      this.volPill.setAttribute('aria-hidden', 'false');
      if (this.volHideTimer !== null) {
        window.clearTimeout(this.volHideTimer);
        this.volHideTimer = null;
      }

      try {
        this.volPill.setPointerCapture(pointerId);
      } catch {
        // Ignore on synthetic events
      }

      emitFromClientY(e.clientY, true);

      const onMove = (me: PointerEvent) => {
        if (!this.volDragging || me.pointerId !== pointerId) return;
        me.preventDefault();
        emitFromClientY(me.clientY, true);
      };

      const finish = (ue: PointerEvent) => {
        if (ue.pointerId !== pointerId) return;
        this.volDragging = false;
        this.volPill.classList.remove('held');
        this.volPill.removeEventListener('pointermove', onMove);
        this.volPill.removeEventListener('pointerup', finish);
        this.volPill.removeEventListener('pointercancel', finish);
        try {
          if (this.volPill.hasPointerCapture(pointerId)) {
            this.volPill.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore
        }
        emitFromClientY(ue.clientY, false);
        this.showVolumeBar(3000);
      };

      this.volPill.addEventListener('pointermove', onMove);
      this.volPill.addEventListener('pointerup', finish);
      this.volPill.addEventListener('pointercancel', finish);
    });

    this.volPill.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const cur = Number(this.volPill.getAttribute('aria-valuenow') || '72') / 100;
      const next = clamp(cur + (e.key === 'ArrowUp' ? 0.08 : -0.08), 0, 1);
      const rect = this.volTrack.getBoundingClientRect();
      this.showVolumeBar(3200);
      this.callbacks.onVolumeChange({
        volume: next,
        clientX: rect.right,
        clientY: rect.bottom - next * rect.height,
        dragging: false,
      });
    });
  }

  showVolumeBar(durationMs = 3400): void {
    this.volPill.classList.add('open');
    this.volPill.setAttribute('aria-hidden', 'false');
    if (this.volHideTimer !== null) {
      window.clearTimeout(this.volHideTimer);
    }
    this.volHideTimer = window.setTimeout(() => {
      if (!this.volDragging) {
        this.volPill.classList.remove('open', 'held');
        this.volPill.setAttribute('aria-hidden', 'true');
      }
    }, durationMs);
  }

  hideVolumeBar(): void {
    if (this.volDragging) return;
    if (this.volHideTimer !== null) {
      window.clearTimeout(this.volHideTimer);
      this.volHideTimer = null;
    }
    this.volPill.classList.remove('open', 'held');
    this.volPill.setAttribute('aria-hidden', 'true');
  }

  syncVolume(cfg: PetConfig): void {
    const level = clamp(cfg.volume, 0, 1);
    this.volFill.style.transform = `scaleY(${level})`;
    this.volPill.classList.toggle('muted', level <= 0.01);
    this.volPill.setAttribute('aria-valuenow', String(Math.round(level * 100)));
  }

  private renderDockIcon(
    act: DockActionDef,
    cv: HTMLCanvasElement,
    cfg: PetConfig,
    coatKey: string,
    phase: number,
    isActive: boolean,
    volLevel: number
  ): void {
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, cv.width, cv.height);
    const pose = getClipPose(act.clip, phase, act.yaw, cfg.species);
    pose.root.yaw += act.yaw;

    if (act.id === 'volume') {
      if (volLevel <= 0.01) {
        pose.fx.meow = 0;
        pose.fx.loud = 0;
      } else {
        pose.fx.loud = volLevel > 0.5 ? 1 : 0;
      }
    }

    const scale = cv.height * act.scaleRatio * getAnimalScale(cfg.species);
    drawPet(ctx, pose, {
      x: cv.width * 0.5,
      y: cv.height * act.yRatio,
      scale,
      species: cfg.species,
      customColors: cfg.customColors,
      coat: coatKey,
      clip: act.clip,
      phase,
      shadow: !isActive,
      outline: true,
      rim: true,
      fx: true,
      view: [6, 4, cv.width - 6, cv.height - 4],
    });
  }

  update(dt: number, cfg: PetConfig, dock: PlayDockState): void {
    this.previewTime += dt;
    this.animAccum += dt;
    this.syncVolume(cfg);

    const coatKey = getActiveCoatKey(cfg);
    const volLevel = clamp(cfg.volume, 0, 1);
    const volBucket = volLevel <= 0.01 ? '0' : volLevel > 0.5 ? '2' : '1';
    const loadedPack = animalRegistry.get(cfg.species);
    const packStamp = loadedPack
      ? `${loadedPack.pack.id}:${loadedPack.pack.report.partCount}:${loadedPack.meshes.size}`
      : '';
    const staticKey = `${cfg.species}:${coatKey}:${packStamp}:${volBucket}:${cfg.customColors.enabled ? cfg.customColors.primary + cfg.customColors.secondary + cfg.customColors.eye : ''}`;

    const fullRedraw = staticKey !== this.lastStaticKey;
    const activeChanged = dock.activeAction !== this.lastActiveId;
    const tickActive = this.animAccum >= 1 / 30;
    if (tickActive) this.animAccum = 0;

    for (const act of DOCK_ACTIONS) {
      const btn = this.buttons.get(act.id);
      const cv = this.canvases.get(act.id);
      if (!btn || !cv) continue;

      const isActive = act.id === dock.activeAction;
      btn.classList.toggle('active', isActive);
      btn.classList.toggle('on', isActive);
      if (isActive) {
        btn.setAttribute('aria-current', 'true');
      } else {
        btn.removeAttribute('aria-current');
      }
      if (act.id === 'load') {
        btn.setAttribute('aria-pressed', String(dock.loadLocked));
      }
      if (act.id === 'drag') {
        btn.setAttribute('aria-pressed', String(dock.dragLocked));
      }

      const wasPrevActive = activeChanged && act.id === this.lastActiveId;
      const allowAnim = dock.animateIcons !== false;
      const isAnimating = allowAnim && (isActive || this.hoveredAction === act.id);

      if (fullRedraw || wasPrevActive || (isAnimating && tickActive)) {
        const clipDef = CatClips.clips[act.clip];
        const phase = isAnimating
          ? ((this.previewTime / Math.max(0.45, clipDef.duration)) % 1 + 1) % 1
          : act.iconPhase;
        this.renderDockIcon(act, cv, cfg, coatKey, phase, isActive, volLevel);
      }
    }

    this.lastStaticKey = staticKey;
    this.lastActiveId = dock.activeAction;
  }
}
