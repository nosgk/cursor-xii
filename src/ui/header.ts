import type { PetConfig, SpeciesId } from '../engine/types';
import { SPECIES_ORDER, resolveSpecies } from '../engine/species';
import { evaluatePose } from '../engine/clips';
import { renderSpeciesAvatar } from '../engine/renderer';

const SPEAKER_ON_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const SPEAKER_OFF_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

export interface HeaderCallbacks {
  onSelectSpecies: (species: SpeciesId) => void;
  onToggleSound: () => void;
}

export class HeaderController {
  private soundBtn: HTMLButtonElement;
  private catsEl: HTMLElement;
  private triggerBtn: HTMLButtonElement;
  private buttons = new Map<SpeciesId, HTMLButtonElement>();
  private canvases = new Map<SpeciesId, HTMLCanvasElement>();
  private triggerCanvas: HTMLCanvasElement;

  constructor(private callbacks: HeaderCallbacks) {
    this.soundBtn = document.getElementById('sound') as HTMLButtonElement;
    this.catsEl = document.getElementById('cats') as HTMLElement;
    this.triggerBtn = document.getElementById('cats-trigger') as HTMLButtonElement;

    this.triggerCanvas = document.createElement('canvas');
    this.triggerCanvas.width = 76;
    this.triggerCanvas.height = 76;
    this.triggerCanvas.style.width = '38px';
    this.triggerCanvas.style.height = '38px';
    this.triggerBtn.appendChild(this.triggerCanvas);

    this.soundBtn.addEventListener('click', () => {
      this.callbacks.onToggleSound();
    });

    this.triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = this.catsEl.classList.toggle('open');
      this.triggerBtn.setAttribute('aria-expanded', String(open));
    });

    document.addEventListener('click', (e) => {
      if (!this.catsEl.contains(e.target as Node) && e.target !== this.triggerBtn) {
        this.catsEl.classList.remove('open');
        this.triggerBtn.setAttribute('aria-expanded', 'false');
      }
    });

    this.buildCoatButtons();
  }

  private buildCoatButtons(): void {
    this.catsEl.innerHTML = '';
    for (const id of SPECIES_ORDER) {
      const sp = resolveSpecies(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'coat-btn';
      btn.dataset.coat = id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', sp.name);
      btn.title = sp.name;

      const cv = document.createElement('canvas');
      cv.width = 88;
      cv.height = 88;
      btn.appendChild(cv);

      btn.addEventListener('click', () => {
        this.callbacks.onSelectSpecies(id);
        this.catsEl.classList.remove('open');
        this.triggerBtn.setAttribute('aria-expanded', 'false');
      });

      this.buttons.set(id, btn);
      this.canvases.set(id, cv);
      this.catsEl.appendChild(btn);
    }
  }

  sync(cfg: PetConfig): void {
    // Sound icon
    this.soundBtn.setAttribute('aria-pressed', String(cfg.soundEnabled));
    this.soundBtn.title = cfg.soundEnabled ? 'Sound on' : 'Sound off';
    this.soundBtn.innerHTML = cfg.soundEnabled ? SPEAKER_ON_SVG : SPEAKER_OFF_SVG;

    // Render all 7 animal icons cleanly
    for (const id of SPECIES_ORDER) {
      const btn = this.buttons.get(id);
      const cv = this.canvases.get(id);
      if (!btn || !cv) continue;
      const isActive = cfg.species === id;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', String(isActive));

      const sp = resolveSpecies(id, isActive ? cfg.customColors : undefined);
      const pose = evaluatePose('sit', 0.12, sp);
      const ctx = cv.getContext('2d');
      if (ctx) {
        renderSpeciesAvatar(ctx, cv.width, sp, pose);
      }
    }

    // Trigger canvas for compact mobile header
    const activeSp = resolveSpecies(cfg.species, cfg.customColors);
    const tCtx = this.triggerCanvas.getContext('2d');
    if (tCtx) {
      renderSpeciesAvatar(tCtx, this.triggerCanvas.width, activeSp, evaluatePose('sit', 0.12, activeSp));
    }
  }
}
