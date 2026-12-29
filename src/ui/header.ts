import type { PetConfig, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  getAllSpeciesOrder,
  getCoatMeta,
  renderCoatAvatar,
  resolveCoatKey,
  type SpeciesCategory,
} from '../engine/catRuntime';
import {
  getLocale,
  getLocalizedSpeciesLabel,
  getLocalizedSpeciesShortName,
  onLocaleChange,
  setLocale,
  t,
  type Locale,
} from '../i18n';

const SPEAKER_ON_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const SPEAKER_OFF_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
const IMPORT_PLUS_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const CHEVRON_DOWN_SVG = `<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.25L6 7.75l3.5-3.5"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 6.3l2.4 2.4 5.2-5.4"/></svg>`;

const CATEGORY_ORDER: SpeciesCategory[] = ['cats', 'dogs', 'small', 'wild', 'spiders', 'custom'];

export interface HeaderCallbacks {
  onSelectSpecies: (species: SpeciesId) => void;
  onToggleSound: () => void;
  onImportZipFile?: (file: File) => void;
}

export class HeaderController {
  private topbarEl: HTMLElement | null;
  private soundBtn: HTMLButtonElement;
  private catsEl: HTMLElement;
  private triggerBtn: HTMLButtonElement;
  private langSwitch: HTMLElement | null;
  private langBtns: NodeListOf<HTMLButtonElement>;
  private buttons = new Map<SpeciesId, HTMLButtonElement>();
  private nameEls = new Map<SpeciesId, HTMLElement>();
  private canvases = new Map<SpeciesId, HTMLCanvasElement>();
  private sectionTitleEls = new Map<SpeciesCategory, HTMLElement>();
  private menuTitleEl: HTMLElement | null = null;
  private menuCountEl: HTMLElement | null = null;
  private importBtn: HTMLButtonElement | null = null;
  private triggerCanvas: HTMLCanvasElement;
  private fileInput: HTMLInputElement;
  private lastSpeciesListKey = '';
  private lastTriggerKey = '';
  private lastCustomColorKey = '';
  private lastCustomPaintedSpecies: SpeciesId | null = null;
  private renderedStaticIds = new Set<SpeciesId>();
  private lastConfig: PetConfig | null = null;

  constructor(private callbacks: HeaderCallbacks) {
    this.topbarEl = document.getElementById('topbar');
    this.soundBtn = document.getElementById('sound') as HTMLButtonElement;
    this.catsEl = document.getElementById('cats') as HTMLElement;
    this.triggerBtn = document.getElementById('cats-trigger') as HTMLButtonElement;
    this.langSwitch = document.getElementById('lang-switch');
    this.langBtns = document.querySelectorAll<HTMLButtonElement>('#lang-switch .lang-btn');

    this.triggerBtn.innerHTML = '';
    this.triggerCanvas = document.createElement('canvas');
    this.triggerCanvas.className = 'coat-trigger-avatar';
    this.triggerCanvas.width = 88;
    this.triggerCanvas.height = 88;
    this.triggerBtn.appendChild(this.triggerCanvas);

    const badge = document.createElement('span');
    badge.className = 'coat-trigger-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = CHEVRON_DOWN_SVG;
    this.triggerBtn.appendChild(badge);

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
      this.setMenuOpen(!this.isMenuOpen());
    });

    document.addEventListener('pointerdown', (e) => {
      const tNode = e.target as Node;
      if (this.isMenuOpen() && !this.catsEl.contains(tNode) && !this.triggerBtn.contains(tNode)) {
        this.setMenuOpen(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isMenuOpen()) {
        e.preventDefault();
        this.setMenuOpen(false);
        this.triggerBtn.focus();
      }
    });

    this.buildCoatButtons();
    this.syncLocale();

    animalRegistry.onChange(() => {
      this.lastSpeciesListKey = '';
      this.lastTriggerKey = '';
      this.renderedStaticIds.clear();
      this.lastCustomPaintedSpecies = null;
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

  private isMenuOpen(): boolean {
    return this.catsEl.classList.contains('open');
  }

  private setMenuOpen(open: boolean): void {
    this.catsEl.classList.toggle('open', open);
    this.catsEl.setAttribute('aria-hidden', String(!open));
    this.triggerBtn.classList.toggle('open', open);
    this.triggerBtn.setAttribute('aria-expanded', String(open));
    this.topbarEl?.classList.toggle('pet-menu-open', open);

    if (open && this.lastConfig) {
      this.paintMenuAvatars(this.lastConfig);
      const activeBtn = this.buttons.get(this.lastConfig.species);
      if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
        requestAnimationFrame(() => {
          activeBtn.scrollIntoView({ block: 'nearest' });
        });
      }
    }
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
    this.catsEl.setAttribute('aria-label', s.header.catsGroupAria);
    this.updateTriggerTooltip(this.lastConfig?.species);

    if (this.menuTitleEl) {
      this.menuTitleEl.textContent = s.header.petMenuTitle;
    }
    if (this.menuCountEl) {
      this.menuCountEl.textContent = s.header.petMenuCount(this.buttons.size);
    }

    for (const [category, el] of this.sectionTitleEls) {
      el.textContent = s.header.petCategories[category];
    }

    for (const [id, btn] of this.buttons) {
      const meta = getCoatMeta(id);
      const label = getLocalizedSpeciesLabel(id, meta.label, locale);
      const shortName = getLocalizedSpeciesShortName(id, meta.shortName, locale);
      btn.setAttribute('aria-label', label);
      btn.title = label;
      const nameEl = this.nameEls.get(id);
      if (nameEl) nameEl.textContent = shortName;
    }

    if (this.importBtn) {
      this.importBtn.title = s.header.importZipTitle;
      this.importBtn.setAttribute('aria-label', s.header.importZipAria);
      const labelSpan = this.importBtn.querySelector<HTMLElement>('.pet-menu-import-label');
      if (labelSpan) labelSpan.textContent = s.header.importZipShort;
    }
  }

  private updateTriggerTooltip(species?: SpeciesId): void {
    const locale = getLocale();
    const s = t(locale);
    if (!species) {
      this.triggerBtn.setAttribute('aria-label', s.header.catsTriggerAria);
      this.triggerBtn.title = s.header.catsTriggerTitle;
      return;
    }
    const meta = getCoatMeta(species);
    const shortName = getLocalizedSpeciesShortName(species, meta.shortName, locale);
    const tip = s.header.catsTriggerCurrent(shortName);
    this.triggerBtn.setAttribute('aria-label', tip);
    this.triggerBtn.title = tip;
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
    this.nameEls.clear();
    this.canvases.clear();
    this.sectionTitleEls.clear();
    this.renderedStaticIds.clear();
    this.importBtn = null;

    // Popover sticky header
    const head = document.createElement('div');
    head.className = 'pet-menu-head';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'pet-menu-title-group';

    const titleEl = document.createElement('span');
    titleEl.className = 'pet-menu-title';
    titleEl.textContent = s.header.petMenuTitle;
    this.menuTitleEl = titleEl;

    const countEl = document.createElement('span');
    countEl.className = 'pet-menu-count';
    countEl.textContent = s.header.petMenuCount(order.length);
    this.menuCountEl = countEl;

    titleGroup.appendChild(titleEl);
    titleGroup.appendChild(countEl);
    head.appendChild(titleGroup);

    if (this.callbacks.onImportZipFile) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.id = 'btn-import-animal-top';
      addBtn.className = 'pet-menu-import-btn';
      addBtn.title = s.header.importZipTitle;
      addBtn.setAttribute('aria-label', s.header.importZipAria);
      addBtn.innerHTML = `${IMPORT_PLUS_SVG}<span class="pet-menu-import-label">${s.header.importZipShort}</span>`;
      addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setMenuOpen(false);
        this.fileInput.click();
      });
      this.importBtn = addBtn;
      head.appendChild(addBtn);
    }

    this.catsEl.appendChild(head);

    // Group pets cleanly by category
    const grouped = new Map<SpeciesCategory, SpeciesId[]>();
    for (const cat of CATEGORY_ORDER) grouped.set(cat, []);
    for (const id of order) {
      const meta = getCoatMeta(id);
      const list = grouped.get(meta.category) ?? grouped.get('custom')!;
      list.push(id);
    }

    const body = document.createElement('div');
    body.className = 'pet-menu-body';
    body.setAttribute('role', 'radiogroup');
    body.setAttribute('aria-label', s.header.catsGroupAria);

    for (const category of CATEGORY_ORDER) {
      const ids = grouped.get(category);
      if (!ids || ids.length === 0) continue;

      const section = document.createElement('section');
      section.className = 'pet-menu-section';
      section.dataset.petCategory = category;

      const secHead = document.createElement('div');
      secHead.className = 'pet-menu-section-head';

      const secTitle = document.createElement('span');
      secTitle.className = 'pet-menu-section-title';
      secTitle.textContent = s.header.petCategories[category];
      this.sectionTitleEls.set(category, secTitle);

      const secCount = document.createElement('span');
      secCount.className = 'pet-menu-section-count';
      secCount.textContent = String(ids.length);

      secHead.appendChild(secTitle);
      secHead.appendChild(secCount);
      section.appendChild(secHead);

      const grid = document.createElement('div');
      grid.className = 'pet-menu-grid';

      for (const id of ids) {
        const meta = getCoatMeta(id);
        const label = getLocalizedSpeciesLabel(id, meta.label, locale);
        const shortName = getLocalizedSpeciesShortName(id, meta.shortName, locale);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'coat-btn pet-tile';
        if (meta.source === 'bundled') {
          btn.classList.add('featured-pet');
        } else if (meta.source === 'imported') {
          btn.classList.add('custom-pet');
        }
        btn.dataset.coat = id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.setAttribute('aria-label', label);
        btn.title = label;

        const avatarWrap = document.createElement('span');
        avatarWrap.className = 'pet-tile-avatar';

        const cv = document.createElement('canvas');
        cv.width = 96;
        cv.height = 96;
        avatarWrap.appendChild(cv);

        const check = document.createElement('span');
        check.className = 'pet-tile-check';
        check.setAttribute('aria-hidden', 'true');
        check.innerHTML = CHECK_SVG;

        const nameEl = document.createElement('span');
        nameEl.className = 'pet-tile-name';
        nameEl.textContent = shortName;

        btn.appendChild(avatarWrap);
        btn.appendChild(check);
        btn.appendChild(nameEl);

        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onSelectSpecies(id);
          this.setMenuOpen(false);
        });

        this.buttons.set(id, btn);
        this.nameEls.set(id, nameEl);
        this.canvases.set(id, cv);
        grid.appendChild(btn);
      }

      section.appendChild(grid);
      body.appendChild(section);
    }

    this.catsEl.appendChild(body);
  }

  private paintSingleTile(id: SpeciesId, cfg: PetConfig): void {
    const cv = this.canvases.get(id);
    if (!cv) return;
    const isActive = cfg.species === id;
    const coatKey = resolveCoatKey(id, isActive ? cfg.customColors : undefined);
    const ctx = cv.getContext('2d');
    if (ctx) {
      renderCoatAvatar(ctx, cv.width, coatKey);
    }
  }

  private paintMenuAvatars(cfg: PetConfig): void {
    const order = getAllSpeciesOrder();
    const customColorKey = `${cfg.customColors.enabled}:${cfg.customColors.primary}:${cfg.customColors.secondary}:${cfg.customColors.eye}:${cfg.customColors.accent}`;
    const customChanged = customColorKey !== this.lastCustomColorKey;
    const activeSpeciesChanged = this.lastCustomPaintedSpecies !== cfg.species;

    for (const id of order) {
      if (!this.renderedStaticIds.has(id)) {
        this.paintSingleTile(id, cfg);
        this.renderedStaticIds.add(id);
      }
    }

    if (customChanged || (cfg.customColors.enabled && activeSpeciesChanged)) {
      if (this.lastCustomPaintedSpecies && this.lastCustomPaintedSpecies !== cfg.species) {
        this.paintSingleTile(this.lastCustomPaintedSpecies, cfg);
      }
      this.paintSingleTile(cfg.species, cfg);
      this.lastCustomColorKey = customColorKey;
      this.lastCustomPaintedSpecies = cfg.customColors.enabled ? cfg.species : null;
    } else if (!cfg.customColors.enabled && this.lastCustomPaintedSpecies) {
      this.paintSingleTile(this.lastCustomPaintedSpecies, cfg);
      this.lastCustomPaintedSpecies = null;
    }
  }

  sync(cfg: PetConfig): void {
    this.lastConfig = cfg;
    this.buildCoatButtons();

    const s = t();
    this.soundBtn.setAttribute('aria-pressed', String(cfg.soundEnabled));
    this.soundBtn.title = cfg.soundEnabled ? s.header.soundOn : s.header.soundOff;
    this.soundBtn.innerHTML = cfg.soundEnabled ? SPEAKER_ON_SVG : SPEAKER_OFF_SVG;

    const activeMeta = getCoatMeta(cfg.species);
    this.triggerBtn.classList.toggle('featured-pet', activeMeta.source === 'bundled');
    this.updateTriggerTooltip(cfg.species);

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
    const triggerKey = `${cfg.species}:${cfg.customColors.enabled}:${cfg.customColors.primary}:${cfg.customColors.secondary}:${cfg.customColors.eye}:${cfg.customColors.accent}:${customIdsKey}`;
    if (triggerKey !== this.lastTriggerKey) {
      this.lastTriggerKey = triggerKey;
      const activeCoat = resolveCoatKey(cfg.species, cfg.customColors);
      const tCtx = this.triggerCanvas.getContext('2d');
      if (tCtx) {
        renderCoatAvatar(tCtx, this.triggerCanvas.width, activeCoat);
      }
    }

    // Paint popover avatars only while menu is open (instant click-to-switch with zero main-thread stutter)
    if (this.isMenuOpen()) {
      this.paintMenuAvatars(cfg);
    }
  }
}
