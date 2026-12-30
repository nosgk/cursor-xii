import type { PetConfig } from '../engine/types';
import {
  animalRegistry,
  CatRig,
  drawPet,
  getAnimalFamily,
  getAnimalScale,
  getClipPose,
  SHEET_CLIPS,
  SHEET_CLIP_MAP,
  getActiveCoatKey,
  type BuiltInAnimalFamily,
  type CatClipName,
} from '../engine/catRuntime';
import { getLocalizedClipLabel, onLocaleChange, t } from '../i18n';

const TAU = Math.PI * 2;

type CompassKey =
  | 'upLeft'
  | 'up'
  | 'upRight'
  | 'left'
  | 'right'
  | 'downLeft'
  | 'down'
  | 'downRight';

interface CompassDir {
  key: CompassKey;
  yaw: number;
  arrow: string;
}

// CatRig coordinate system: +Z = down toward viewer (yaw = 0), +X = screen right (yaw = +PI/2)
const COMPASS_GRID: (CompassDir | null)[] = [
  { key: 'upLeft', yaw: -Math.PI * 0.75, arrow: '↖' },
  { key: 'up', yaw: Math.PI, arrow: '↑' },
  { key: 'upRight', yaw: Math.PI * 0.75, arrow: '↗' },
  { key: 'left', yaw: -Math.PI * 0.5, arrow: '←' },
  null,
  { key: 'right', yaw: Math.PI * 0.5, arrow: '→' },
  { key: 'downLeft', yaw: -Math.PI * 0.25, arrow: '↙' },
  { key: 'down', yaw: 0, arrow: '↓' },
  { key: 'downRight', yaw: Math.PI * 0.25, arrow: '↘' },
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

  private clipButtons = new Map<CatClipName, HTMLButtonElement>();
  private dirButtons: { btn: HTMLButtonElement; key: CompassKey }[] = [];
  private stripCanvases = new Map<CatClipName, HTMLCanvasElement[]>();
  private stripButtons = new Map<CatClipName, HTMLButtonElement[]>();
  private stripTitles = new Map<CatClipName, HTMLElement>();
  private stripMetas = new Map<CatClipName, HTMLElement>();
  private activeStripKey = '';

  clip: CatClipName = 'walk';
  yaw = Math.PI * 0.25; // Facing down-right default matching reference screenshot
  playing = true;
  speed = 1;
  showBones = false;
  private frameFloat = 0;
  private pendingStripRow = 0;
  private stripsDirty = true;
  private lastSpeciesKey = '';
  private lastStageKey = '';
  private activeFamily: BuiltInAnimalFamily = 'cat';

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
    this.syncLocale();
    this.syncControls();

    onLocaleChange(() => {
      this.syncLocale();
      this.syncControls();
    });
  }

  syncLocale(): void {
    const s = t();
    const sh = s.sheet;

    const eyebrow = document.getElementById('sheet-eyebrow');
    const heading = document.getElementById('sheet-heading');
    const subtitle = document.getElementById('sheet-subtitle');
    if (eyebrow) eyebrow.textContent = sh.eyebrow;
    if (heading) heading.textContent = sh.title;
    if (subtitle) subtitle.textContent = sh.subtitle;

    document.getElementById('player')?.setAttribute('aria-label', sh.playerAria);
    this.clipsEl.setAttribute('aria-label', sh.clipsAria);
    this.scrubEl.setAttribute('aria-label', sh.scrubberAria);
    this.dirsEl.setAttribute('aria-label', sh.compassAria);
    document.getElementById('speed')?.setAttribute('aria-label', sh.speedAria);
    this.rowsEl.setAttribute('aria-label', sh.rowsAria);

    const prevBtn = document.getElementById('btn-prev');
    const playBtn = document.getElementById('btn-play');
    const nextBtn = document.getElementById('btn-next');
    if (prevBtn) {
      prevBtn.title = sh.prevFrame;
      prevBtn.setAttribute('aria-label', sh.prevFrame);
    }
    if (playBtn) {
      playBtn.title = sh.playPause;
      playBtn.setAttribute('aria-label', sh.playPause);
    }
    if (nextBtn) {
      nextBtn.title = sh.nextFrame;
      nextBtn.setAttribute('aria-label', sh.nextFrame);
    }

    for (const meta of SHEET_CLIPS) {
      const clipLabel = getLocalizedClipLabel(meta.name, this.activeFamily);
      const btn = this.clipButtons.get(meta.name);
      if (btn) btn.textContent = clipLabel;

      const titleEl = this.stripTitles.get(meta.name);
      if (titleEl) titleEl.textContent = clipLabel;

      const metaEl = this.stripMetas.get(meta.name);
      if (metaEl) {
        const durStr = String(meta.duration);
        metaEl.textContent =
          meta.stripFrames === meta.frames
            ? sh.stripMetaFull(meta.frames, durStr)
            : sh.stripMetaSampled(meta.stripFrames, meta.frames, durStr);
      }

      const frameBtns = this.stripButtons.get(meta.name);
      if (frameBtns) {
        const count = frameBtns.length;
        for (let i = 0; i < count; i++) {
          const frameTitle = sh.stripFrameTitle(clipLabel, Math.round((i / count) * meta.frames) + 1);
          frameBtns[i].title = frameTitle;
          frameBtns[i].setAttribute('aria-label', frameTitle);
        }
      }
    }

    for (const item of this.dirButtons) {
      const lbl = sh.compass[item.key];
      item.btn.title = lbl;
      item.btn.setAttribute('aria-label', lbl);
    }
  }

  private buildClipButtons(): void {
    this.clipsEl.innerHTML = '';
    const s = t();
    for (const meta of SHEET_CLIPS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn';
      btn.textContent = s.clips[meta.name] ?? meta.label;
      btn.addEventListener('click', () => {
        this.selectClip(meta.name, 0);
      });
      this.clipButtons.set(meta.name, btn);
      this.clipsEl.appendChild(btn);
    }
  }

  private buildCompass(): void {
    this.dirsEl.innerHTML = '';
    this.dirButtons = [];
    const sh = t().sheet;
    for (const item of COMPASS_GRID) {
      if (!item) {
        const dot = document.createElement('div');
        dot.className = 'dir-center';
        dot.setAttribute('aria-hidden', 'true');
        this.dirsEl.appendChild(dot);
        continue;
      }
      const lbl = sh.compass[item.key];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'circle-btn';
      btn.textContent = item.arrow;
      btn.title = lbl;
      btn.setAttribute('aria-label', lbl);
      btn.dataset.yaw = String(item.yaw);
      btn.addEventListener('click', () => {
        this.yaw = item.yaw;
        this.markDirty();
        this.syncControls();
      });
      this.dirButtons.push({ btn, key: item.key });
      this.dirsEl.appendChild(btn);
    }
  }

  private buildTransport(): void {
    document.getElementById('btn-prev')?.addEventListener('click', () => {
      const total = SHEET_CLIP_MAP[this.clip].frames;
      this.playing = false;
      this.frameFloat = (Math.floor(this.frameFloat) - 1 + total) % total;
      this.syncControls();
    });

    document.getElementById('btn-next')?.addEventListener('click', () => {
      const total = SHEET_CLIP_MAP[this.clip].frames;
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
      this.markDirty();
      this.syncControls();
    });
  }

  private buildSpriteStrips(): void {
    this.rowsEl.innerHTML = '';
    this.stripButtons.clear();
    this.stripCanvases.clear();
    this.stripTitles.clear();
    this.stripMetas.clear();

    const s = t();
    const sh = s.sheet;

    for (let rowIdx = 0; rowIdx < SHEET_CLIPS.length; rowIdx++) {
      const meta = SHEET_CLIPS[rowIdx];
      const clipLabel = s.clips[meta.name] ?? meta.label;
      const row = document.createElement('article');
      row.className = 'strip-row';
      row.style.setProperty('--row-index', String(Math.min(rowIdx, 8)));

      const head = document.createElement('div');
      head.className = 'strip-head';
      const durStr = String(meta.duration);
      const frameText =
        meta.stripFrames === meta.frames
          ? sh.stripMetaFull(meta.frames, durStr)
          : sh.stripMetaSampled(meta.stripFrames, meta.frames, durStr);

      const titleSpan = document.createElement('span');
      titleSpan.className = 'strip-title';
      titleSpan.textContent = clipLabel;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'strip-meta';
      metaSpan.textContent = frameText;

      head.append(titleSpan, metaSpan);
      this.stripTitles.set(meta.name, titleSpan);
      this.stripMetas.set(meta.name, metaSpan);

      const grid = document.createElement('div');
      grid.className = 'strip-grid';
      const canvases: HTMLCanvasElement[] = [];
      const btns: HTMLButtonElement[] = [];

      const count = meta.stripFrames;
      for (let i = 0; i < count; i++) {
        const frameBtn = document.createElement('button');
        frameBtn.type = 'button';
        frameBtn.className = 'strip-frame';
        frameBtn.title = sh.stripFrameTitle(clipLabel, Math.round((i / count) * meta.frames) + 1);

        const pad = document.createElement('i');
        pad.className = 'strip-pad';
        pad.setAttribute('aria-hidden', 'true');

        const cv = document.createElement('canvas');
        cv.width = 148;
        cv.height = 152;
        frameBtn.append(pad, cv);
        frameBtn.addEventListener('click', () => {
          const targetFrame = Math.floor((i / count) * meta.frames);
          this.selectClip(meta.name, targetFrame);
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
      this.stripCanvases.set(meta.name, canvases);
      this.stripButtons.set(meta.name, btns);
    }
  }

  selectClip(clip: CatClipName, startFrame = 0): void {
    this.clip = clip;
    this.frameFloat = startFrame;
    this.syncControls();
  }

  markDirty(): void {
    this.stripsDirty = true;
    this.pendingStripRow = 0;
  }

  private syncActiveStripFrame(): void {
    const meta = SHEET_CLIP_MAP[this.clip];
    const btns = this.stripButtons.get(this.clip);
    if (!btns || btns.length === 0) return;
    const stripIdx = Math.floor(((this.frameFloat % meta.frames) / meta.frames) * btns.length) % btns.length;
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
    const meta = SHEET_CLIP_MAP[this.clip];
    const sh = t().sheet;

    for (const [id, btn] of this.clipButtons) {
      btn.classList.toggle('active', id === this.clip);
    }

    for (const { btn } of this.dirButtons) {
      const y = Number(btn.dataset.yaw);
      const diff = Math.abs(Math.atan2(Math.sin(y - this.yaw), Math.cos(y - this.yaw)));
      btn.classList.toggle('active', diff < 0.05);
    }

    this.speedBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.speed) === this.speed);
    });

    this.bonesBtn.classList.toggle('active', this.showBones);
    this.bonesBtn.setAttribute('aria-pressed', String(this.showBones));
    this.bonesBtn.textContent = this.showBones ? sh.hideBones : sh.showBones;
    this.playIconEl.innerHTML = this.playing ? ICON_PAUSE : ICON_PLAY;

    this.scrubEl.max = String(meta.frames - 1);
    const frameIdx = Math.floor(this.frameFloat) % meta.frames;
    this.scrubEl.value = String(frameIdx);
    this.readoutEl.textContent = sh.frameReadout(frameIdx + 1, meta.frames);
    this.syncActiveStripFrame();
  }

  update(dt: number, cfg: PetConfig): void {
    const meta = SHEET_CLIP_MAP[this.clip];
    if (this.playing) {
      const fps = meta.frames / meta.duration;
      this.frameFloat = (this.frameFloat + dt * fps * this.speed) % meta.frames;
      const frameIdx = Math.floor(this.frameFloat) % meta.frames;
      this.scrubEl.value = String(frameIdx);
      this.readoutEl.textContent = t().sheet.frameReadout(frameIdx + 1, meta.frames);
      this.syncActiveStripFrame();
    }

    const nextFamily = getAnimalFamily(cfg.species);
    if (nextFamily !== this.activeFamily) {
      this.activeFamily = nextFamily;
      this.syncLocale();
    }

    const loadedPack = animalRegistry.get(cfg.species);
    const packStamp = loadedPack
      ? `${loadedPack.pack.id}:${loadedPack.pack.report.partCount}:${loadedPack.meshes.size}`
      : '';
    const spKey = `${cfg.species}:${packStamp}:${JSON.stringify(cfg.customColors)}:${this.showBones}:${this.yaw.toFixed(2)}`;
    if (spKey !== this.lastSpeciesKey) {
      this.lastSpeciesKey = spKey;
      this.markDirty();
    }

    const stageKey = `${spKey}:${this.clip}:${Math.floor(this.frameFloat * 10)}`;
    if (this.playing || stageKey !== this.lastStageKey) {
      this.lastStageKey = stageKey;
      this.renderStage(cfg);
    }
    if (this.stripsDirty) {
      this.renderStripBatch(cfg, 2);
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
    const dialRy = dialRx * Math.sin(CatRig.ELEVATION);

    // Isometric circular floor dial with 8 directional tick marks + amber active dot
    ctx.save();
    ctx.fillStyle = '#e0e0dd';
    ctx.beginPath();
    ctx.ellipse(cx, floorY, dialRx, dialRy, 0, 0, TAU);
    ctx.fill();

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * TAU;
      const tx = cx + Math.sin(ang) * (dialRx * 0.87);
      const ty = floorY + Math.cos(ang) * (dialRy * 0.87);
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

    const coatKey = getActiveCoatKey(cfg);
    const meta = SHEET_CLIP_MAP[this.clip];
    const phase = (this.frameFloat % meta.frames) / meta.frames;
    const pose = getClipPose(this.clip, phase, this.yaw, cfg.species);
    pose.root.yaw += this.yaw;

    const stageScale = Math.min(cv.width, cv.height) * 0.0053 * getAnimalScale(cfg.species);
    drawPet(ctx, pose, {
      x: cx,
      y: floorY - dialRy * 0.02,
      scale: stageScale,
      species: cfg.species,
      customColors: cfg.customColors,
      coat: coatKey,
      clip: this.clip,
      phase,
      debug: this.showBones,
      shadow: true,
      outline: true,
      rim: true,
      fx: true,
      view: [12, 12, cv.width - 12, cv.height - 12],
    });
  }

  private renderStripBatch(cfg: PetConfig, rowsPerTick: number): void {
    const coatKey = getActiveCoatKey(cfg);
    const animalScale = getAnimalScale(cfg.species);
    const endRow = Math.min(SHEET_CLIPS.length, this.pendingStripRow + rowsPerTick);

    for (let r = this.pendingStripRow; r < endRow; r++) {
      const meta = SHEET_CLIPS[r];
      const canvases = this.stripCanvases.get(meta.name);
      if (!canvases) continue;
      const count = canvases.length;

      for (let i = 0; i < count; i++) {
        const cv = canvases[i];
        const ctx = cv.getContext('2d');
        if (!ctx) continue;
        ctx.clearRect(0, 0, cv.width, cv.height);
        const phase = i / count;
        const pose = getClipPose(meta.name, phase, this.yaw, cfg.species);
        pose.root.yaw += this.yaw;

        drawPet(ctx, pose, {
          x: cv.width * 0.5,
          y: cv.height * 0.80,
          scale: cv.width * 0.0074 * animalScale,
          species: cfg.species,
          customColors: cfg.customColors,
          coat: coatKey,
          clip: meta.name,
          phase,
          debug: this.showBones,
          shadow: true,
          outline: true,
          rim: true,
          fx: true,
          view: [4, 4, cv.width - 4, cv.height - 4],
        });
      }
    }

    this.pendingStripRow = endRow;
    if (this.pendingStripRow >= SHEET_CLIPS.length) {
      this.stripsDirty = false;
    }
  }
}
