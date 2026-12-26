import type { ActionId, PetConfig } from '../engine/types';
import {
  CatClips,
  drawPet,
  getAllSpeciesOrder,
  getAnimalFamily,
  getAnimalScale,
  getClipPose,
  SHEET_CLIPS,
  getActiveCoatKey,
  getCoatMeta,
  type CatClipName,
} from '../engine/catRuntime';
import {
  getLocale,
  getLocalizedClipLabel,
  getLocalizedSpeciesShortName,
  onLocaleChange,
  t,
} from '../i18n';
import { DOCK_ACTIONS } from './playView';

type SqTab = 'play' | 'sheet' | 'mechanism';

export interface SquareViewCallbacks {
  onAction: (action: ActionId) => void;
  onCycleSpecies: () => void;
}

export class SquareView {
  private contentEl: HTMLElement;
  private tabBtns: NodeListOf<HTMLButtonElement>;
  private activeTab: SqTab = 'play';
  private mechClip: CatClipName = 'walk';
  private mechBones = true;
  private mechYaw = Math.PI * 0.25;
  private time = 0;
  private animAccum = 0;
  private mechCanvas: HTMLCanvasElement | null = null;
  private dockCanvases = new Map<ActionId, HTMLCanvasElement>();
  private lastConfig: PetConfig | undefined;

  constructor(private callbacks: SquareViewCallbacks) {
    this.contentEl = document.getElementById('sq-content') as HTMLElement;
    this.tabBtns = document.querySelectorAll('#tabs .tab-pill');
    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTab((btn.dataset.sq as SqTab) || 'play', this.lastConfig);
      });
    });

    this.syncTabLabels();
    onLocaleChange(() => {
      this.syncTabLabels();
      if (this.lastConfig) {
        this.rebuild(this.lastConfig);
      }
    });
  }

  private syncTabLabels(): void {
    const sq = t().square;
    this.tabBtns.forEach((btn) => {
      if (btn.dataset.sq === 'play') btn.textContent = sq.tabPlay;
      else if (btn.dataset.sq === 'sheet') btn.textContent = sq.tabSheet;
      else if (btn.dataset.sq === 'mechanism') btn.textContent = sq.tabMechanism;
    });
  }

  setTab(tab: SqTab, cfg?: PetConfig): void {
    this.activeTab = tab;
    this.tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.sq === tab));
    this.rebuild(cfg);
  }

  rebuild(cfg?: PetConfig): void {
    if (cfg) this.lastConfig = cfg;
    this.dockCanvases.clear();
    this.mechCanvas = null;

    const locale = getLocale();
    const s = t(locale);
    const sq = s.square;

    if (this.activeTab === 'play') {
      const grid = document.createElement('div');
      grid.className = 'sq-moves-grid';
      for (const act of DOCK_ACTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'move-btn';
        btn.style.height = '102px';
        btn.innerHTML = `<i class="pad"></i>`;
        const cv = document.createElement('canvas');
        cv.width = 160;
        cv.height = 136;
        cv.style.width = '78px';
        cv.style.height = '64px';
        const lbl = document.createElement('span');
        lbl.textContent = s.dock[act.id].label;
        lbl.style.fontSize = '11.5px';
        btn.append(cv, lbl);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onAction(act.id);
        });
        this.dockCanvases.set(act.id, cv);
        grid.appendChild(btn);
      }

      const swapBtn = document.createElement('button');
      swapBtn.type = 'button';
      swapBtn.id = 'swap';
      swapBtn.className = 'move-btn';
      swapBtn.style.height = '102px';
      const order = getAllSpeciesOrder();
      const nextId = cfg ? order[(order.indexOf(cfg.species) + 1) % order.length] : null;
      const nextName = nextId
        ? getLocalizedSpeciesShortName(nextId, getCoatMeta(nextId).shortName, locale)
        : sq.nextPet;
      swapBtn.innerHTML = `<span style="background:var(--paper);padding:8px 12px;border-radius:999px;font-weight:700;color:var(--ink)">${nextName}</span>`;
      swapBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onCycleSpecies();
      });
      grid.appendChild(swapBtn);

      this.contentEl.replaceChildren(grid);
    } else if (this.activeTab === 'sheet') {
      const family = getAnimalFamily(cfg?.species);
      const grid = document.createElement('div');
      grid.className = 'sq-clips-grid';
      for (const clip of SHEET_CLIPS) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'sq-clip-card';
        const clipLabel = getLocalizedClipLabel(clip.name, family, locale);
        card.innerHTML = `<span>${clipLabel}</span><span style="font-weight:500;color:var(--text);font-size:12px">${sq.clipMeta(clip.frames, clip.duration)}</span>`;
        card.addEventListener('click', () => {
          this.mechClip = clip.name;
          this.setTab('mechanism', cfg);
        });
        grid.appendChild(card);
      }
      this.contentEl.replaceChildren(grid);
    } else {
      const family = getAnimalFamily(cfg?.species);
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.alignItems = 'center';
      wrap.style.gap = '12px';

      const cv = document.createElement('canvas');
      cv.width = 480;
      cv.height = 380;
      cv.style.width = '100%';
      cv.style.maxWidth = '420px';
      cv.style.height = '320px';
      this.mechCanvas = cv;

      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.flexWrap = 'wrap';
      row.style.justifyContent = 'center';
      row.style.gap = '6px';

      const bonesBtn = document.createElement('button');
      bonesBtn.type = 'button';
      bonesBtn.className = `pill-btn${this.mechBones ? ' active' : ''}`;
      bonesBtn.textContent = this.mechBones ? sq.hideBones : sq.showBones;
      bonesBtn.addEventListener('click', () => {
        this.mechBones = !this.mechBones;
        bonesBtn.classList.toggle('active', this.mechBones);
        bonesBtn.textContent = this.mechBones ? sq.hideBones : sq.showBones;
      });

      const rotBtn = document.createElement('button');
      rotBtn.type = 'button';
      rotBtn.className = 'pill-btn';
      rotBtn.textContent = sq.rotate45;
      rotBtn.addEventListener('click', () => {
        this.mechYaw += Math.PI * 0.25;
      });

      row.append(bonesBtn, rotBtn);
      for (const c of SHEET_CLIPS.slice(0, 8)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `pill-btn${c.name === this.mechClip ? ' active' : ''}`;
        b.textContent = getLocalizedClipLabel(c.name, family, locale);
        b.addEventListener('click', () => {
          this.mechClip = c.name;
          this.rebuild(cfg);
        });
        row.appendChild(b);
      }

      wrap.append(cv, row);
      this.contentEl.replaceChildren(wrap);
    }
  }

  update(dt: number, cfg: PetConfig): void {
    this.time += dt;
    this.animAccum += dt;
    const coatKey = getActiveCoatKey(cfg);
    const animalScale = getAnimalScale(cfg.species);

    if (this.activeTab === 'play') {
      if (this.animAccum < 1 / 20) return;
      this.animAccum = 0;
      for (const act of DOCK_ACTIONS) {
        const cv = this.dockCanvases.get(act.id);
        if (!cv) continue;
        const ctx = cv.getContext('2d');
        if (!ctx) continue;
        ctx.clearRect(0, 0, cv.width, cv.height);
        const clipDef = CatClips.clips[act.clip];
        const phase = (this.time / Math.max(0.5, clipDef.duration)) % 1;
        const pose = getClipPose(act.clip, phase, act.yaw, cfg.species);
        pose.root.yaw += act.yaw;
        drawPet(ctx, pose, {
          x: cv.width * 0.5,
          y: cv.height * act.yRatio,
          scale: cv.height * act.scaleRatio * animalScale,
          species: cfg.species,
          customColors: cfg.customColors,
          coat: coatKey,
          clip: act.clip,
          phase,
          shadow: true,
          outline: true,
          rim: true,
          fx: true,
          view: [4, 4, cv.width - 4, cv.height - 4],
        });
      }
    } else if (this.activeTab === 'mechanism' && this.mechCanvas) {
      const ctx = this.mechCanvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, this.mechCanvas.width, this.mechCanvas.height);
      const clipDef = CatClips.clips[this.mechClip];
      const phase = (this.time / Math.max(0.5, clipDef.duration)) % 1;
      const pose = getClipPose(this.mechClip, phase, this.mechYaw, cfg.species);
      pose.root.yaw += this.mechYaw;
      drawPet(ctx, pose, {
        x: this.mechCanvas.width * 0.5,
        y: this.mechCanvas.height * 0.74,
        scale: 2.35 * animalScale,
        species: cfg.species,
        customColors: cfg.customColors,
        coat: coatKey,
        clip: this.mechClip,
        phase,
        debug: this.mechBones,
        shadow: true,
        outline: true,
        rim: true,
        fx: true,
        view: [8, 8, this.mechCanvas.width - 8, this.mechCanvas.height - 8],
      });
    }
  }
}
