import type { ActionId, ClipId, PetConfig } from '../engine/types';
import { CLIP_LIST, evaluatePose } from '../engine/clips';
import { SPECIES_ORDER, resolveSpecies } from '../engine/species';
import { renderPet } from '../engine/renderer';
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
  private mechClip: ClipId = 'walk';
  private mechBones = true;
  private mechYaw = Math.PI * 0.25;
  private time = 0;
  private mechCanvas: HTMLCanvasElement | null = null;
  private dockCanvases = new Map<ActionId, HTMLCanvasElement>();

  constructor(private callbacks: SquareViewCallbacks) {
    this.contentEl = document.getElementById('sq-content') as HTMLElement;
    this.tabBtns = document.querySelectorAll('#tabs .tab-pill');
    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTab((btn.dataset.sq as SqTab) || 'play');
      });
    });
  }

  setTab(tab: SqTab, cfg?: PetConfig): void {
    this.activeTab = tab;
    this.tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.sq === tab));
    this.rebuild(cfg);
  }

  rebuild(cfg?: PetConfig): void {
    this.dockCanvases.clear();
    this.mechCanvas = null;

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
        lbl.textContent = act.label;
        lbl.style.fontSize = '11.5px';
        btn.append(cv, lbl);
        btn.addEventListener('click', () => this.callbacks.onAction(act.id));
        this.dockCanvases.set(act.id, cv);
        grid.appendChild(btn);
      }

      // 12th slot: Swap animal button (matching #swap on #x)
      const swapBtn = document.createElement('button');
      swapBtn.type = 'button';
      swapBtn.id = 'swap';
      swapBtn.className = 'move-btn';
      swapBtn.style.height = '102px';
      const nextName = cfg
        ? resolveSpecies(
            SPECIES_ORDER[(SPECIES_ORDER.indexOf(cfg.species) + 1) % SPECIES_ORDER.length]
          ).shortName
        : 'Next pet';
      swapBtn.innerHTML = `<span style="background:var(--paper);padding:8px 12px;border-radius:999px;font-weight:700;color:var(--ink)">${nextName}</span>`;
      swapBtn.addEventListener('click', () => this.callbacks.onCycleSpecies());
      grid.appendChild(swapBtn);

      this.contentEl.replaceChildren(grid);
    } else if (this.activeTab === 'sheet') {
      const grid = document.createElement('div');
      grid.className = 'sq-clips-grid';
      for (const clip of CLIP_LIST) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'sq-clip-card';
        card.innerHTML = `<span>${clip.label}</span><span style="font-weight:500;color:var(--text);font-size:12px">${clip.totalFrames}f · ${clip.durationSec}s</span>`;
        card.addEventListener('click', () => {
          this.mechClip = clip.id;
          this.setTab('mechanism', cfg);
        });
        grid.appendChild(card);
      }
      this.contentEl.replaceChildren(grid);
    } else {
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
      bonesBtn.textContent = 'Show bones';
      bonesBtn.addEventListener('click', () => {
        this.mechBones = !this.mechBones;
        bonesBtn.classList.toggle('active', this.mechBones);
      });

      const rotBtn = document.createElement('button');
      rotBtn.type = 'button';
      rotBtn.className = 'pill-btn';
      rotBtn.textContent = 'Rotate 45°';
      rotBtn.addEventListener('click', () => {
        this.mechYaw += Math.PI * 0.25;
      });

      row.append(bonesBtn, rotBtn);
      for (const c of CLIP_LIST.slice(0, 8)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `pill-btn${c.id === this.mechClip ? ' active' : ''}`;
        b.textContent = c.label;
        b.addEventListener('click', () => {
          this.mechClip = c.id;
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
    const sp = resolveSpecies(cfg.species, cfg.customColors);

    if (this.activeTab === 'play') {
      for (const act of DOCK_ACTIONS) {
        const cv = this.dockCanvases.get(act.id);
        if (!cv) continue;
        const ctx = cv.getContext('2d');
        if (!ctx) continue;
        ctx.clearRect(0, 0, cv.width, cv.height);
        const pose = evaluatePose(act.clip, (this.time * 0.4) % 1, sp);
        renderPet(ctx, {
          x: cv.width * 0.5,
          y: cv.height * 0.78,
          scale: cv.width * 0.27,
          yaw: act.yaw,
          species: sp,
          pose,
          outlinePx: 3,
          vfxScale: 0.85,
        });
      }
    } else if (this.activeTab === 'mechanism' && this.mechCanvas) {
      const ctx = this.mechCanvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, this.mechCanvas.width, this.mechCanvas.height);
      const pose = evaluatePose(this.mechClip, (this.time * 0.8) % 1, sp);
      renderPet(ctx, {
        x: this.mechCanvas.width * 0.5,
        y: this.mechCanvas.height * 0.72,
        scale: 120,
        yaw: this.mechYaw,
        species: sp,
        pose,
        showBones: this.mechBones,
      });
    }
  }
}
