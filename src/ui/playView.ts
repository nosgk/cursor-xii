import type { ActionId, ClipId, PetConfig } from '../engine/types';
import { resolveSpecies } from '../engine/species';
import { evaluatePose } from '../engine/clips';
import { renderPet } from '../engine/renderer';
import { clamp } from '../engine/math3d';

export interface DockActionDef {
  id: ActionId;
  label: string;
  clip: ClipId;
  yaw: number;
  shortcut?: string;
}

export const DOCK_ACTIONS: DockActionDef[] = [
  { id: 'move', label: 'Move', clip: 'walk', yaw: Math.PI * 0.28 },
  { id: 'left', label: 'Left click', clip: 'left-paw', yaw: Math.PI * 0.36 },
  { id: 'right', label: 'Right click', clip: 'right-paw', yaw: Math.PI * 0.64 },
  { id: 'both', label: 'Middle click', clip: 'both-paws', yaw: Math.PI * 0.5 },
  { id: 'drag', label: 'Drag yarn', clip: 'stretch', yaw: Math.PI * 0.72 },
  { id: 'load', label: 'Load', clip: 'loading', yaw: Math.PI * 0.5, shortcut: 'L' },
  { id: 'scroll', label: 'Scroll', clip: 'roll', yaw: Math.PI * 0.32 },
  { id: 'volume', label: 'Volume', clip: 'meow', yaw: Math.PI * 0.42 },
  { id: 'gentle', label: 'Shake gently', clip: 'purr-turn', yaw: Math.PI * 0.5 },
  { id: 'hard', label: 'Shake hard', clip: 'spin-fall', yaw: Math.PI * 0.5 },
  { id: 'rest', label: 'Rest', clip: 'sleep', yaw: Math.PI * 0.44 },
];

export interface PlayViewCallbacks {
  onActionClick: (action: ActionId) => void;
  onVolumeChange: (volume: number) => void;
}

export class PlayView {
  private movesEl: HTMLElement;
  private volPill: HTMLElement;
  private volTrack: HTMLElement;
  private volFill: HTMLElement;
  private volIcon: HTMLElement;
  private buttons = new Map<ActionId, HTMLButtonElement>();
  private canvases = new Map<ActionId, HTMLCanvasElement>();
  private volHideTimer: number | null = null;
  private volDragging = false;
  private lastActive: ActionId = 'move';
  private previewTime = 0;

  constructor(private callbacks: PlayViewCallbacks) {
    this.movesEl = document.getElementById('moves') as HTMLElement;
    this.volPill = document.getElementById('vol') as HTMLElement;
    this.volTrack = this.volPill.querySelector('.vol-track') as HTMLElement;
    this.volFill = this.volPill.querySelector('.vol-fill') as HTMLElement;
    this.volIcon = this.volPill.querySelector('.vol-icon') as HTMLElement;

    this.volIcon.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>`;

    this.buildDock();
    this.bindVolumeBar();
  }

  private buildDock(): void {
    this.movesEl.innerHTML = '';
    for (const act of DOCK_ACTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `move-${act.id}`;
      btn.className = 'move-btn';
      if (act.shortcut) {
        btn.setAttribute('aria-keyshortcuts', act.shortcut);
        btn.setAttribute('aria-pressed', 'false');
      }

      const pad = document.createElement('i');
      pad.className = 'pad';
      pad.setAttribute('aria-hidden', 'true');

      const cv = document.createElement('canvas');
      cv.width = 204;
      cv.height = 172;

      const label = document.createElement('span');
      label.textContent = act.label;

      btn.append(pad, cv, label);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (act.id === 'volume') {
          this.showVolumeBar();
        }
        this.callbacks.onActionClick(act.id);
      });

      this.buttons.set(act.id, btn);
      this.canvases.set(act.id, cv);
      this.movesEl.appendChild(btn);
    }
  }

  private bindVolumeBar(): void {
    const updateFromClientY = (clientY: number) => {
      const rect = this.volTrack.getBoundingClientRect();
      const frac = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
      this.callbacks.onVolumeChange(frac);
    };

    this.volPill.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.volDragging = true;
      this.showVolumeBar(4500);
      updateFromClientY(e.clientY);

      const onMove = (me: PointerEvent) => {
        if (!this.volDragging) return;
        updateFromClientY(me.clientY);
        this.showVolumeBar(4500);
      };
      const onUp = () => {
        this.volDragging = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  showVolumeBar(durationMs = 3600): void {
    this.volPill.classList.add('open');
    this.volPill.setAttribute('aria-hidden', 'false');
    if (this.volHideTimer !== null) {
      window.clearTimeout(this.volHideTimer);
    }
    this.volHideTimer = window.setTimeout(() => {
      if (!this.volDragging) {
        this.volPill.classList.remove('open');
        this.volPill.setAttribute('aria-hidden', 'true');
      }
    }, durationMs);
  }

  syncVolume(cfg: PetConfig): void {
    const effective = cfg.soundEnabled ? cfg.volume : 0;
    this.volFill.style.transform = `scaleY(${clamp(effective, 0, 1)})`;
    this.volPill.classList.toggle('muted', !cfg.soundEnabled || cfg.volume <= 0.01);
    this.volPill.setAttribute('aria-valuenow', String(Math.round(effective * 100)));
  }

  update(dt: number, cfg: PetConfig, activeAction: ActionId, loadPressed: boolean): void {
    this.previewTime += dt;
    this.syncVolume(cfg);

    if (activeAction !== this.lastActive) {
      this.lastActive = activeAction;
    }

    const sp = resolveSpecies(cfg.species, cfg.customColors);

    for (const act of DOCK_ACTIONS) {
      const btn = this.buttons.get(act.id);
      const cv = this.canvases.get(act.id);
      if (!btn || !cv) continue;

      const isActive = act.id === activeAction;
      btn.classList.toggle('active', isActive);
      if (act.id === 'load') {
        btn.setAttribute('aria-pressed', String(loadPressed));
      }

      const ctx = cv.getContext('2d');
      if (!ctx) continue;

      ctx.clearRect(0, 0, cv.width, cv.height);
      // Animate actively when selected, or gently cycle iconic keyframe for crystal readability
      const phase = isActive
        ? (this.previewTime * 0.85) % 1
        : act.id === 'left' || act.id === 'right' || act.id === 'both'
          ? 0.44
          : act.id === 'volume'
            ? 0.42
            : act.id === 'hard'
              ? 0.56
              : act.id === 'gentle'
                ? (this.previewTime * 0.42) % 1
                : (this.previewTime * 0.35) % 1;

      const pose = evaluatePose(act.clip, phase, sp);
      renderPet(ctx, {
        x: cv.width * 0.5,
        y: cv.height * 0.78,
        scale: cv.width * 0.25,
        yaw: act.yaw,
        species: sp,
        pose,
        showShadow: !isActive,
        outlinePx: 3.4,
        vfxScale: 0.92,
      });
    }
  }
}
