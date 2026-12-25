import type { ClipId, PetConfig } from '../engine/types';
import { CLIP_LIST, CLIP_MAP, evaluatePose } from '../engine/clips';
import { resolveSpecies } from '../engine/species';
import { renderPet } from '../engine/renderer';
import { CAM_PITCH, TAU } from '../engine/math3d';

interface CompassDir {
  label: string;
  yaw: number;
  arrow: string;
}

const COMPASS_GRID: (CompassDir | null)[] = [
  { label: 'Facing up left', yaw: -Math.PI * 0.75, arrow: '↖' },
  { label: 'Facing up', yaw: -Math.PI * 0.5, arrow: '↑' },
  { label: 'Facing up right', yaw: -Math.PI * 0.25, arrow: '↗' },
  { label: 'Facing left', yaw: Math.PI, arrow: '←' },
  null,
  { label: 'Facing right', yaw: 0, arrow: '→' },
  { label: 'Facing down left', yaw: Math.PI * 0.75, arrow: '↙' },
  { label: 'Facing down', yaw: Math.PI * 0.5, arrow: '↓' },
  { label: 'Facing down right', yaw: Math.PI * 0.25, arrow: '↘' },
];

const ICON_PAUSE = `<rect x="4.5" y="3.5" width="2.4" height="9" rx="1" fill="currentColor"/><rect x="9.1" y="3.5" width="2.4" height="9" rx="1" fill="currentColor"/>`;
const ICON_PLAY = `<path d="M5 3.4l8 4.6-8 4.6V3.4z" fill="currentColor"/>`;

export class SpriteSheetView {
  private stageCanvas: HTMLCanvasElement;
  private clipsEl: HTMLElement;
  private dirsEl: HTMLElement;
  private rowsEl: HTMLElement;
  private scrubEl: HTMLInputElement;
  private readoutEl: HTMLElement;
  private playIconEl: SVGSVGElement;
  private bonesBtn: HTMLButtonElement;
  private speedBtns: NodeListOf<HTMLButtonElement>;

  private clipButtons = new Map<ClipId, HTMLButtonElement>();
  private dirButtons: HTMLButtonElement[] = [];
  private stripCanvases = new Map<ClipId, HTMLCanvasElement[]>();
  private stripButtons = new Map<ClipId, HTMLButtonElement[]>();
  private activeStripKey = '';

  clip: ClipId = 'walk';
  yaw = Math.PI * 0.25; // Down-Right default matching reference screenshot
  playing = true;
  speed = 1;
  showBones = false;
  private frameFloat = 0;
  private stripsDirty = true;
  private lastSpeciesKey = '';

  constructor() {
    this.stageCanvas = document.getElementById('view') as HTMLCanvasElement;
    this.clipsEl = document.getElementById('clips') as HTMLElement;
    this.dirsEl = document.getElementById('dirs') as HTMLElement;
    this.rowsEl = document.getElementById('rows') as HTMLElement;
    this.scrubEl = document.getElementById('scrub') as HTMLInputElement;
    this.readoutEl = document.getElementById('frame-readout') as HTMLElement;
    this.playIconEl = document.getElementById('icon-play-pause') as unknown as SVGSVGElement;
    this.bonesBtn = document.getElementById('btn-bones') as HTMLButtonElement;
    this.speedBtns = document.querySelectorAll('#speed .pill-btn');

    this.buildClipButtons();
    this.buildCompass();
    this.buildTransport();
    this.buildSpriteStrips();
    this.syncControls();
  }

  private buildClipButtons(): void {
    this.clipsEl.innerHTML = '';
    for (const meta of CLIP_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn';
      btn.textContent = meta.label;
      btn.addEventListener('click', () => {
        this.selectClip(meta.id, 0);
      });
      this.clipButtons.set(meta.id, btn);
      this.clipsEl.appendChild(btn);
    }
  }

  private buildCompass(): void {
    this.dirsEl.innerHTML = '';
    this.dirButtons = [];
    for (const item of COMPASS_GRID) {
      if (!item) {
        const dot = document.createElement('div');
        dot.className = 'dir-center';
        dot.setAttribute('aria-hidden', 'true');
        this.dirsEl.appendChild(dot);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'circle-btn';
      btn.textContent = item.arrow;
      btn.title = item.label;
      btn.setAttribute('aria-label', item.label);
      btn.dataset.yaw = String(item.yaw);
      btn.addEventListener('click', () => {
        this.yaw = item.yaw;
        this.stripsDirty = true;
        this.syncControls();
      });
      this.dirButtons.push(btn);
      this.dirsEl.appendChild(btn);
    }
  }

  private buildTransport(): void {
    document.getElementById('btn-prev')?.addEventListener('click', () => {
      const total = CLIP_MAP[this.clip].totalFrames;
      this.playing = false;
      this.frameFloat = (Math.floor(this.frameFloat) - 1 + total) % total;
      this.syncControls();
    });

    document.getElementById('btn-next')?.addEventListener('click', () => {
      const total = CLIP_MAP[this.clip].totalFrames;
      this.playing = false;
      this.frameFloat = (Math.floor(this.frameFloat) + 1) % total;
      this.syncControls();
    });

    document.getElementById('btn-play')?.addEventListener('click', () => {
      this.playing = !this.playing;
      this.syncControls();
    });

    this.scrubEl.addEventListener('input', () => {
      this.playing = false;
      this.frameFloat = Number(this.scrubEl.value);
      this.syncControls();
    });

    this.speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.speed = Number(btn.dataset.speed) || 1;
        this.syncControls();
      });
    });

    this.bonesBtn.addEventListener('click', () => {
      this.showBones = !this.showBones;
      this.stripsDirty = true;
      this.syncControls();
    });
  }

  private buildSpriteStrips(): void {
    this.rowsEl.innerHTML = '';
    this.stripButtons.clear();
    for (const meta of CLIP_LIST) {
      const row = document.createElement('article');
      row.className = 'strip-row';

      const head = document.createElement('div');
      head.className = 'strip-head';
      const frameText =
        meta.stripFrames === meta.totalFrames
          ? `${meta.totalFrames} frames, ${meta.durationSec} s`
          : `${meta.stripFrames} of ${meta.totalFrames} frames, ${meta.durationSec} s`;
      head.innerHTML = `<span class="strip-title">${meta.label}</span><span class="strip-meta">${frameText}</span>`;

      const grid = document.createElement('div');
      grid.className = 'strip-grid';
      const canvases: HTMLCanvasElement[] = [];
      const btns: HTMLButtonElement[] = [];

      const count = Math.min(16, meta.totalFrames);
      for (let i = 0; i < count; i++) {
        const frameBtn = document.createElement('button');
        frameBtn.type = 'button';
        frameBtn.className = 'strip-frame';
        frameBtn.title = `${meta.label} — Frame ${Math.round((i / count) * meta.totalFrames) + 1}`;

        const pad = document.createElement('i');
        pad.className = 'strip-pad';
        pad.setAttribute('aria-hidden', 'true');

        const cv = document.createElement('canvas');
        cv.width = 148;
        cv.height = 152;
        frameBtn.append(pad, cv);
        frameBtn.addEventListener('click', () => {
          const targetFrame = Math.floor((i / count) * meta.totalFrames);
          this.selectClip(meta.id, targetFrame);
          this.playing = false;
          this.syncControls();
          document.getElementById('player')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        grid.appendChild(frameBtn);
        canvases.push(cv);
        btns.push(frameBtn);
      }

      row.append(head, grid);
      this.rowsEl.appendChild(row);
      this.stripCanvases.set(meta.id, canvases);
      this.stripButtons.set(meta.id, btns);
    }
  }

  selectClip(clip: ClipId, startFrame = 0): void {
    this.clip = clip;
    this.frameFloat = startFrame;
    this.syncControls();
  }

  markDirty(): void {
    this.stripsDirty = true;
  }

  private syncActiveStripFrame(): void {
    const meta = CLIP_MAP[this.clip];
    const btns = this.stripButtons.get(this.clip);
    if (!btns || btns.length === 0) return;
    const stripIdx = Math.floor(((this.frameFloat % meta.totalFrames) / meta.totalFrames) * btns.length) % btns.length;
    const nextKey = `${this.clip}:${stripIdx}`;
    if (nextKey === this.activeStripKey) return;
    this.activeStripKey = nextKey;

    for (const [clipId, list] of this.stripButtons) {
      for (let i = 0; i < list.length; i++) {
        list[i].classList.toggle('active', clipId === this.clip && i === stripIdx);
      }
    }
  }

  private syncControls(): void {
    const meta = CLIP_MAP[this.clip];
    for (const [id, btn] of this.clipButtons) {
      btn.classList.toggle('active', id === this.clip);
    }

    for (const btn of this.dirButtons) {
      const y = Number(btn.dataset.yaw);
      btn.classList.toggle('active', Math.abs(y - this.yaw) < 0.01);
    }

    this.speedBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.speed) === this.speed);
    });

    this.bonesBtn.classList.toggle('active', this.showBones);
    this.bonesBtn.setAttribute('aria-pressed', String(this.showBones));
    this.playIconEl.innerHTML = this.playing ? ICON_PAUSE : ICON_PLAY;

    this.scrubEl.max = String(meta.totalFrames - 1);
    const frameIdx = Math.floor(this.frameFloat) % meta.totalFrames;
    this.scrubEl.value = String(frameIdx);
    this.readoutEl.textContent = `Frame ${frameIdx + 1} of ${meta.totalFrames}`;
    this.syncActiveStripFrame();
  }

  update(dt: number, cfg: PetConfig): void {
    const meta = CLIP_MAP[this.clip];
    if (this.playing) {
      const fps = meta.totalFrames / meta.durationSec;
      this.frameFloat = (this.frameFloat + dt * fps * this.speed) % meta.totalFrames;
      const frameIdx = Math.floor(this.frameFloat) % meta.totalFrames;
      this.scrubEl.value = String(frameIdx);
      this.readoutEl.textContent = `Frame ${frameIdx + 1} of ${meta.totalFrames}`;
      this.syncActiveStripFrame();
    }

    const spKey = `${cfg.species}:${JSON.stringify(cfg.customColors)}:${this.showBones}:${this.yaw.toFixed(2)}`;
    if (spKey !== this.lastSpeciesKey) {
      this.lastSpeciesKey = spKey;
      this.stripsDirty = true;
    }

    this.renderStage(cfg);
    if (this.stripsDirty) {
      this.stripsDirty = false;
      this.renderAllStrips(cfg);
    }
  }

  private renderStage(cfg: PetConfig): void {
    const cv = this.stageCanvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = cv.getBoundingClientRect();
    const targetW = Math.max(300, Math.round(rect.width * dpr));
    const targetH = Math.max(280, Math.round(rect.height * dpr));
    if (cv.width !== targetW || cv.height !== targetH) {
      cv.width = targetW;
      cv.height = targetH;
    }

    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);

    const cx = cv.width * 0.5;
    const floorY = cv.height * 0.72;
    const dialRx = Math.min(cv.width * 0.34, cv.height * 0.44);
    const dialRy = dialRx * Math.sin(CAM_PITCH);

    // Circular floor dial with 8 directional tick marks + amber active indicator
    ctx.save();
    ctx.fillStyle = '#e0e0dd';
    ctx.beginPath();
    ctx.ellipse(cx, floorY, dialRx, dialRy, 0, 0, TAU);
    ctx.fill();

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * TAU;
      const tx = cx + Math.cos(ang) * (dialRx * 0.87);
      const ty = floorY + Math.sin(ang) * (dialRy * 0.87);
      const diff = Math.abs(Math.atan2(Math.sin(ang - this.yaw), Math.cos(ang - this.yaw)));
      const isSelected = diff < 0.2;
      ctx.fillStyle = isSelected ? '#e9b53a' : '#bdbdba';
      ctx.beginPath();
      ctx.ellipse(
        tx,
        ty,
        isSelected ? dialRx * 0.044 : dialRx * 0.022,
        isSelected ? dialRy * 0.056 : dialRy * 0.028,
        0,
        0,
        TAU
      );
      ctx.fill();
    }
    ctx.restore();

    const sp = resolveSpecies(cfg.species, cfg.customColors);
    const meta = CLIP_MAP[this.clip];
    const phase = (this.frameFloat % meta.totalFrames) / meta.totalFrames;
    const pose = evaluatePose(this.clip, phase, sp);

    renderPet(ctx, {
      x: cx,
      y: floorY - dialRy * 0.04,
      scale: Math.min(cv.width, cv.height) * 0.31,
      yaw: this.yaw,
      species: sp,
      pose,
      showBones: this.showBones,
      showShadow: true,
    });
  }

  private renderAllStrips(cfg: PetConfig): void {
    const sp = resolveSpecies(cfg.species, cfg.customColors);
    for (const meta of CLIP_LIST) {
      const canvases = this.stripCanvases.get(meta.id);
      if (!canvases) continue;
      const count = canvases.length;
      for (let i = 0; i < count; i++) {
        const cv = canvases[i];
        const ctx = cv.getContext('2d');
        if (!ctx) continue;
        ctx.clearRect(0, 0, cv.width, cv.height);
        const phase = i / count;
        const pose = evaluatePose(meta.id, phase, sp);
        renderPet(ctx, {
          x: cv.width * 0.5,
          y: cv.height * 0.79,
          scale: cv.width * 0.35,
          yaw: this.yaw,
          species: sp,
          pose,
          showBones: this.showBones,
          showShadow: true,
          outlinePx: 3.4,
          vfxScale: 0.8,
        });
      }
    }
  }
}
