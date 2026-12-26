import type { PetConfig, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  getAllSpeciesOrder,
  getCoatMeta,
  renderCoatAvatar,
  resolveCoatKey,
} from '../engine/catRuntime';
import {
  getLocale,
  getLocalizedSpeciesLabel,
  onLocaleChange,
  setLocale,
  t,
  type Locale,
} from '../i18n';

const SPEAKER_ON_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const SPEAKER_OFF_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
const IMPORT_PLUS_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;

export interface HeaderCallbacks {
  onSelectSpecies: (species: SpeciesId) => void;
  onToggleSound: () => void;
  onImportZipFile?: (file: File) => void;
}

export class HeaderController {
  private soundBtn: HTMLButtonElement;
  private catsEl: HTMLElement;
  private triggerBtn: HTMLButtonElement;
  private langSwitch: HTMLElement | null;
  private langBtns: NodeListOf<HTMLButtonElement>;
  private buttons = new Map<SpeciesId, HTMLButtonElement>();
  private canvases = new Map<SpeciesId, HTMLCanvasElement>();
  private importBtn: HTMLButtonElement | null = null;
  private triggerCanvas: HTMLCanvasElement;
  private fileInput: HTMLInputElement;
  private lastRenderKey = '';
  private lastSpeciesListKey = '';
  private lastConfig: PetConfig | null = null;

  constructor(private callbacks: HeaderCallbacks) {
    this.soundBtn = document.getElementById('sound') as HTMLButtonElement;
    this.catsEl = document.getElementById('cats') as HTMLElement;
    this.triggerBtn = document.getElementById('cats-trigger') as HTMLButtonElement;
    this.langSwitch = document.getElementById('lang-switch');
    this.langBtns = document.querySelectorAll<HTMLButtonElement>('#lang-switch .lang-btn');

    this.triggerCanvas = document.createElement('canvas');
    this.triggerCanvas.width = 88;
    this.triggerCanvas.height = 88;
    this.triggerCanvas.style.width = '38px';
    this.triggerCanvas.style.height = '38px';
    this.triggerBtn.appendChild(this.triggerCanvas);

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.zip,application/zip,application/x-zip-compressed';
    this.fileInput.style.display = 'none';
    document.body.appendChild(this.fileInput);
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0];
      if (f && this.callbacks.onImportZipFile) {
        this.callbacks.onImportZipFile(f);
      }
      this.fileInput.value = '';
    });

    this.soundBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleSound();
    });

    this.langBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const lang = btn.dataset.lang as Locale | undefined;
        if (lang === 'zh' || lang === 'en') {
          setLocale(lang);
        }
      });
    });

    this.triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = this.catsEl.classList.toggle('open');
      this.triggerBtn.setAttribute('aria-expanded', String(open));
    });

    document.addEventListener('pointerdown', (e) => {
      const tNode = e.target as Node;
      if (this.catsEl.classList.contains('open') && !this.catsEl.contains(tNode) && !this.triggerBtn.contains(tNode)) {
        this.catsEl.classList.remove('open');
        this.triggerBtn.setAttribute('aria-expanded', 'false');
      }
    });

    this.buildCoatButtons();
    this.syncLocale();

    animalRegistry.onChange(() => {
      this.lastSpeciesListKey = '';
      this.lastRenderKey = '';
      this.buildCoatButtons();
      if (this.lastConfig) {
        this.sync(this.lastConfig);
      }
    });

    onLocaleChange(() => {
      this.syncLocale();
      if (this.lastConfig) {
        this.sync(this.lastConfig);
      }
    });
  }

  syncLocale(): void {
    const locale = getLocale();
    const s = t(locale);

    if (this.langSwitch) {
      this.langSwitch.dataset.locale = locale;
      this.langSwitch.setAttribute('aria-label', s.langSwitcherAria);
    }
    this.langBtns.forEach((btn) => {
      const active = btn.dataset.lang === locale;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const brandLink = document.getElementById('brand-link');
    const brandTitle = document.getElementById('brand-title');
    const mainNav = document.getElementById('main-nav');
    if (brandLink) brandLink.setAttribute('aria-label', s.brandAriaLabel);
    if (brandTitle) brandTitle.textContent = s.brandTitle;
    if (mainNav) mainNav.setAttribute('aria-label', s.navAriaLabel);

    document.querySelectorAll<HTMLElement>('[data-nav-key]').forEach((el) => {
      const key = el.dataset.navKey as keyof typeof s.nav | undefined;
      if (key && key in s.nav) {
        el.textContent = s.nav[key];
      }
    });

    this.soundBtn.setAttribute('aria-label', s.header.soundToggleAria);
    this.triggerBtn.setAttribute('aria-label', s.header.catsTriggerAria);
    this.triggerBtn.title = s.header.catsTriggerTitle;
    this.catsEl.setAttribute('aria-label', s.header.catsGroupAria);

    for (const [id, btn] of this.buttons) {
      const meta = getCoatMeta(id);
      const label = getLocalizedSpeciesLabel(id, meta.label, locale);
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }

    if (this.importBtn) {
      this.importBtn.title = s.header.importZipTitle;
      this.importBtn.setAttribute('aria-label', s.header.importZipAria);
    }
  }

  private buildCoatButtons(): void {
    const order = getAllSpeciesOrder();
    const listKey = order.join(',');
    if (listKey === this.lastSpeciesListKey && this.buttons.size === order.length) return;
    this.lastSpeciesListKey = listKey;

    const locale = getLocale();
    const s = t(locale);

    this.catsEl.innerHTML = '';
    this.buttons.clear();
    this.canvases.clear();
    this.importBtn = null;

    for (const id of order) {
      const meta = getCoatMeta(id);
      const label = getLocalizedSpeciesLabel(id, meta.label, locale);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'coat-btn';
      if (meta.source === 'bundled') {
        btn.classList.add('featured-pet');
      } else if (meta.source === 'imported') {
        btn.classList.add('custom-pet');
      }
      btn.dataset.coat = id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', label);
      btn.title = label;

      const cv = document.createElement('canvas');
      cv.width = 88;
      cv.height = 88;
      btn.appendChild(cv);

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onSelectSpecies(id);
        this.catsEl.classList.remove('open');
        this.triggerBtn.setAttribute('aria-expanded', 'false');
      });

      this.buttons.set(id, btn);
      this.canvases.set(id, cv);
      this.catsEl.appendChild(btn);
    }

    if (this.callbacks.onImportZipFile) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.id = 'btn-import-animal-top';
      addBtn.className = 'coat-btn coat-import-btn';
      addBtn.title = s.header.importZipTitle;
      addBtn.setAttribute('aria-label', s.header.importZipAria);
      addBtn.innerHTML = IMPORT_PLUS_SVG;
      addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.catsEl.classList.remove('open');
        this.triggerBtn.setAttribute('aria-expanded', 'false');
        this.fileInput.click();
      });
      this.importBtn = addBtn;
      this.catsEl.appendChild(addBtn);
    }
  }

  sync(cfg: PetConfig): void {
    this.lastConfig = cfg;
    this.buildCoatButtons();

    const s = t();
    this.soundBtn.setAttribute('aria-pressed', String(cfg.soundEnabled));
    this.soundBtn.title = cfg.soundEnabled ? s.header.soundOn : s.header.soundOff;
    this.soundBtn.innerHTML = cfg.soundEnabled ? SPEAKER_ON_SVG : SPEAKER_OFF_SVG;

    const order = getAllSpeciesOrder();
    for (const id of order) {
      const btn = this.buttons.get(id);
      if (!btn) continue;
      const isActive = cfg.species === id;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', String(isActive));
    }

    const customIdsKey = animalRegistry
      .listLoaded()
      .map((l) => `${l.pack.id}:${l.pack.report.partCount}:${l.meshes.size}`)
      .join('|');
    const renderKey = `${cfg.species}:${cfg.customColors.enabled}:${cfg.customColors.primary}:${cfg.customColors.secondary}:${cfg.customColors.eye}:${cfg.customColors.accent}:${customIdsKey}`;
    if (renderKey === this.lastRenderKey) return;
    this.lastRenderKey = renderKey;

    for (const id of order) {
      const cv = this.canvases.get(id);
      if (!cv) continue;
      const isActive = cfg.species === id;
      const coatKey = resolveCoatKey(id, isActive ? cfg.customColors : undefined);
      const ctx = cv.getContext('2d');
      if (ctx) {
        renderCoatAvatar(ctx, cv.width, coatKey);
      }
    }

    const activeCoat = resolveCoatKey(cfg.species, cfg.customColors);
    const tCtx = this.triggerCanvas.getContext('2d');
    if (tCtx) {
      renderCoatAvatar(tCtx, this.triggerCanvas.width, activeCoat);
    }
  }
}
