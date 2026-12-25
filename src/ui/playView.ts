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
  iconPhase: number;
  shortcut?: string;
}

export const DOCK_ACTIONS: DockActionDef[] = [
  { id: 'move', label: 'Move', clip: 'walk', yaw: Math.PI * 0.3, iconPhase: 0.36 },
  { id: 'left', label: 'Left click', clip: 'left-paw', yaw: Math.PI * 0.5, iconPhase: 0.44 },
  { id: 'right', label: 'Right click', clip: 'right-paw', yaw: Math.PI * 0.5, iconPhase: 0.44 },
  { id: 'both', label: 'Middle click', clip: 'both-paws', yaw: Math.PI * 0.5, iconPhase: 0.48 },
  { id: 'drag', label: 'Drag yarn', clip: 'stretch', yaw: Math.PI * 0.74, iconPhase: 0.35 },
  { id: 'load', label: 'Load', clip: 'loading', yaw: Math.PI * 0.5, iconPhase: 0.15, shortcut: 'L' },
  { id: 'scroll', label: 'Scroll', clip: 'roll', yaw: Math.PI * 0.64, iconPhase: 0.0 },
  { id: 'volume', label: 'Volume', clip: 'meow', yaw: Math.PI * 0.44, iconPhase: 0.42 },
  { id: 'gentle', label: 'Shake gently', clip: 'purr-turn', yaw: Math.PI * 0.5, iconPhase: 0.12 },
  { id: 'hard', label: 'Shake hard', clip: 'spin-fall', yaw: Math.PI * 0.94, iconPhase: 0.56 },
  { id: 'rest', label: 'Rest', clip: 'sleep', yaw: Math.PI * 0.42, iconPhase: 0.25 },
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

      // 2x HiDPI backing store for crisp 124 x 92 CSS px dock tiles
      const cv = document.createElement('canvas');
      cv.width = 248;
      cv.height = 184;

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
      // Match original: inactive icons stay calm on iconic readable keyframes, active icon animates!
      const phase = isActive ? (this.previewTime * 0.9) % 1 : act.iconPhase;
      const pose = evaluatePose(act.clip, phase, sp);

      renderPet(ctx, {
        x: cv.width * 0.5,
        y: act.id === 'hard' ? cv.height * 0.84 : cv.height * 0.82,
        scale: cv.height * 0.44, // Big lush ~60-68 CSS px tall icons filling the 124x92 dock cleanly!
        yaw: act.yaw,
        species: sp,
        pose,
        showShadow: !isActive,
        outlinePx: 4.5,
        vfxScale: 0.95,
      });
    }
  }
}
