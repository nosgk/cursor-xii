import type { PetConfig, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  BUILTIN_PET_ORDER,
  getCoatMeta,
  MALIKETH_SPECIES_ID,
  renderCoatAvatar,
  type SpeciesCategory,
} from '../engine/catRuntime';
import { ANIMAL_PACK_SCHEMA_INFO, type AnimalPackParseReport } from '../engine/animalPack';
import { getAiPetCreatorPrompt, type AiPetPromptMode } from '../engine/aiPetPrompt';
import {
  getLocale,
  getLocalizedSpeciesLabel,
  getLocalizedSpeciesShortName,
  onLocaleChange,
  t,
} from '../i18n';

export interface PetsImportResult {
  ok: boolean;
  message: string;
  report?: AnimalPackParseReport;
}

export interface PetsViewCallbacks {
  onSelectSpecies: (species: SpeciesId) => void;
  onGoPlay: () => void;
  onImportFiles: (files: File[] | FileList) => Promise<PetsImportResult>;
  onImportJsonText: (rawText: string) => Promise<PetsImportResult>;
  onExportAnimalZip: (id: string) => void;
  onDownloadTemplateZip: () => void;
  onRemoveAnimal: (id: string) => Promise<void>;
}

const BUILTIN_FILTER_ORDER: Array<'all' | Exclude<SpeciesCategory, 'custom'>> = [
  'all',
  'cats',
  'dogs',
  'small',
  'wild',
  'spiders',
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

export class PetsView {
  private root: HTMLElement;
  private lastConfig: PetConfig | null = null;
  private statusMessage: { ok: boolean; text: string; warnings?: string[] } | null = null;
  private pasteOpen = false;
  private pasteDraft = '';
  private aiMode: AiPetPromptMode = 'rig3d-json';
  private promptExpanded = false;
  private extraActionsOpen = true;
  private copySuccess = false;
  private copySchemaSuccess = false;
  private copyTimer = 0;
  private copySchemaTimer = 0;
  private builtinCategory: 'all' | Exclude<SpeciesCategory, 'custom'> = 'all';
  private built = false;

  constructor(private callbacks: PetsViewCallbacks) {
    this.root = document.getElementById('view-pets') as HTMLElement;

    animalRegistry.onChange(() => {
      if (this.built && this.lastConfig) {
        this.renderDom(this.lastConfig);
      }
    });

    onLocaleChange(() => {
      if (this.built && this.lastConfig) {
        this.renderDom(this.lastConfig);
      }
    });
  }

  setImportStatus(ok: boolean, text: string, warnings?: string[]): void {
    this.statusMessage = { ok, text, warnings };
    if (this.built && this.lastConfig) {
      this.renderDom(this.lastConfig);
    }
  }

  private renderBuiltInGridHtml(cfg: PetConfig): string {
    const locale = getLocale();
    const s = t(locale);
    const p = s.pets;

    return BUILTIN_PET_ORDER.map((id, index) => ({ id, index, meta: getCoatMeta(id) }))
      .filter(({ meta }) => this.builtinCategory === 'all' || meta.category === this.builtinCategory)
      .map(({ id, index, meta }) => {
        const isActive = cfg.species === id;
        const isMaliketh = id === MALIKETH_SPECIES_ID;
        const malikethLoaded = isMaliketh ? animalRegistry.get(MALIKETH_SPECIES_ID) : null;
        const shortName = getLocalizedSpeciesShortName(id, meta.shortName, locale);
        const fullLabel = getLocalizedSpeciesLabel(id, meta.label, locale);
        const badge = isMaliketh ? s.maliketh.badge : p.builtinBadge;
        const subText = isMaliketh ? s.maliketh.subText : p.builtinSubText(index);

        return `
          <div class="pet-card ${isActive ? 'active' : ''} ${isMaliketh ? 'featured' : ''}" data-pet-card="${escapeHtml(id)}" style="--card-index: ${index}">
            <div class="pet-card-top">
              <canvas class="pet-card-avatar" width="112" height="112" data-pet-avatar="${escapeHtml(id)}"></canvas>
              <div class="pet-card-info">
                <div class="pack-title-row">
                  <strong>${escapeHtml(shortName)}</strong>
                  <span class="pack-badge ${isMaliketh ? 'featured' : ''}">${escapeHtml(badge)}</span>
                </div>
                <div class="pack-desc">${escapeHtml(fullLabel)}</div>
                <div class="pack-meta">${escapeHtml(subText)}</div>
              </div>
            </div>
            <div class="pet-card-actions">
              <button type="button" class="pill-btn ${isActive ? 'active' : ''}" data-pet-use="${escapeHtml(id)}" data-pet-active="${isActive ? '1' : '0'}">
                ${isActive ? escapeHtml(p.activeGoPlay) : escapeHtml(p.switchPet)}
              </button>
              ${
                isMaliketh && malikethLoaded
                  ? `<button type="button" class="pill-btn" data-pet-export="${escapeHtml(id)}">${escapeHtml(p.export3dZip)}</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderImportedHtml(cfg: PetConfig): string {
    const p = t().pets;
    const imported = animalRegistry
      .listLoaded()
      .filter((l) => l.pack.source === 'imported');

    if (imported.length === 0) {
      return `<div class="pack-empty">${p.emptyImported}</div>`;
    }

    return imported
      .map((loaded) => {
        const m = loaded.pack.manifest;
        const r = loaded.pack.report;
        const isActive = cfg.species === loaded.pack.id;
        const badgeText =
          m.kind === 'coat'
            ? p.badgeCoatZip
            : r.mode === 'manifest'
              ? p.badgeRigZip
              : p.badgeAutoMesh;
        const stats = [
          m.author ? `@${m.author}` : null,
          m.packVersion ? `v${m.packVersion}` : null,
          m.license || null,
          m.kind === 'rig3d' ? p.statParts(r.partCount) : p.statCoat,
          m.kind === 'rig3d' && r.triangleCount > 0 ? p.statTriangles(r.triangleCount) : null,
          r.meshFileCount > 0 ? p.statMeshes(r.meshFileCount) : null,
          r.soundCount > 0 ? p.statSounds(r.soundCount) : null,
          formatKb(r.totalBytes),
        ]
          .filter(Boolean)
          .join(' · ');

        const tagsHtml =
          m.tags && m.tags.length > 0
            ? `<div class="pack-tags">${m.tags
                .map((tag) => `<span class="pack-tag">#${escapeHtml(tag)}</span>`)
                .join('')}</div>`
            : '';

        const warnBadge =
          r.warnings.length > 0
            ? `<span class="pack-badge warn" title="${escapeHtml(r.warnings.join('\n'))}">${escapeHtml(p.warningsBadge(r.warnings.length))}</span>`
            : '';

        return `
          <div class="pack-item ${isActive ? 'active' : ''}" data-pack-id="${escapeHtml(loaded.pack.id)}">
            <canvas class="pack-avatar" width="96" height="96" data-pet-avatar="${escapeHtml(loaded.pack.id)}"></canvas>
            <div class="pack-info">
              <div class="pack-title-row">
                <strong>${escapeHtml(m.name)}</strong>
                <span class="pack-badge">${escapeHtml(badgeText)}</span>
                ${warnBadge}
              </div>
              <div class="pack-desc">${escapeHtml(m.description || `ID: ${loaded.pack.id}`)}</div>
              <div class="pack-meta">${escapeHtml(stats)}</div>
              ${tagsHtml}
            </div>
            <div class="pack-actions">
              <button type="button" class="pill-btn ${isActive ? 'active' : ''}" data-pet-use="${escapeHtml(loaded.pack.id)}" data-pet-active="${isActive ? '1' : '0'}">
                ${isActive ? escapeHtml(p.activeGoPlay) : escapeHtml(p.switchShort)}
              </button>
              <button type="button" class="pill-btn" data-pet-export="${escapeHtml(loaded.pack.id)}">${escapeHtml(p.exportZip)}</button>
              <button type="button" class="pill-btn pack-del-btn" data-pet-delete="${escapeHtml(loaded.pack.id)}">${escapeHtml(p.deleteBtn)}</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderDom(cfg: PetConfig): void {
    this.lastConfig = cfg;
    const locale = getLocale();
    const s = t(locale);
    const p = s.pets;
    const aiPrompt = getAiPetCreatorPrompt(locale, this.aiMode);
    const aiSteps = p.aiModeSteps[this.aiMode];
    const importedCount = animalRegistry
      .listLoaded()
      .filter((l) => l.pack.source === 'imported').length;

    const filterButtonsHtml = BUILTIN_FILTER_ORDER.map((cat) => {
      const label = cat === 'all' ? p.categoryAll : s.header.petCategories[cat];
      const active = this.builtinCategory === cat ? 'active' : '';
      return `<button type="button" class="pill-btn ${active}" data-builtin-cat="${cat}">${escapeHtml(label)}</button>`;
    }).join('');

    const statusHtml = this.statusMessage
      ? `<div class="pack-status ${this.statusMessage.ok ? 'ok' : 'err'}" role="status" aria-live="polite">
          <div>${escapeHtml(this.statusMessage.text)}</div>
          ${
            this.statusMessage.warnings && this.statusMessage.warnings.length > 0
              ? `<ul class="pack-warnings">${this.statusMessage.warnings
                  .slice(0, 4)
                  .map((w) => `<li>${escapeHtml(w)}</li>`)
                  .join('')}</ul>`
              : ''
          }
        </div>`
      : '';

    const extraActionsHtml = p.extraActions
      .map(
        (item) => `
          <article class="eco-action-item">
            <div class="eco-action-head">
              <span class="eco-action-badge">${escapeHtml(item.badge)}</span>
              <strong class="eco-action-title">${escapeHtml(item.title)}</strong>
            </div>
            <p class="eco-action-desc">${escapeHtml(item.desc)}</p>
            <p class="eco-action-tip">${escapeHtml(item.tip)}</p>
          </article>
        `,
      )
      .join('');

    this.root.innerHTML = `
      <header class="view-intro">
        <span class="view-eyebrow">${escapeHtml(p.eyebrow)}</span>
        <h2 class="view-heading">${escapeHtml(p.title)}</h2>
        <p class="view-subtitle">${escapeHtml(p.subtitle)}</p>
        <div class="eco-spec-bar">
          ${p.ecoPills.map((pill) => `<span class="eco-pill">${escapeHtml(pill)}</span>`).join('')}
        </div>
      </header>

      <section class="desk-card stagger-card" style="--stagger: 0" id="pets-import-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(p.importTitle)}</h3>
            <p class="desk-sub">${p.importSub}</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="pets-btn-template">${escapeHtml(p.downloadTemplate)}</button>
            <button type="button" class="pill-btn ${this.pasteOpen ? 'active' : ''}" id="pets-btn-paste-toggle">${escapeHtml(this.pasteOpen ? p.pasteJsonClose : p.pasteJsonOpen)}</button>
            <button type="button" class="primary-pill amber" id="pets-btn-import">${escapeHtml(p.chooseZip)}</button>
            <input type="file" id="pets-inp-zip" accept=".zip,.json,.glb,.obj,.mtl,.wav,.mp3,.ogg,.m4a,application/zip,application/json" multiple style="display:none" />
          </div>
        </div>

        <div class="zip-dropzone" id="pets-dropzone" tabindex="0" role="button" aria-label="${escapeHtml(p.dropzoneAria)}">
          <strong>${escapeHtml(p.dropzoneStrong)}</strong>
          <span>${p.dropzoneSpan}</span>
        </div>

        ${
          this.pasteOpen
            ? `<div class="json-paste-panel prompt-reveal">
                <div class="json-paste-head">
                  <strong>${escapeHtml(p.pasteJsonTitle)}</strong>
                  <span>${escapeHtml(p.pasteJsonHint)}</span>
                </div>
                <textarea id="pets-json-textarea" class="json-paste-area" rows="8" spellcheck="false" placeholder="${escapeHtml(p.pasteJsonPlaceholder)}">${escapeHtml(this.pasteDraft)}</textarea>
                <div class="json-paste-footer">
                  <button type="button" class="pill-btn" id="pets-btn-json-clear">${escapeHtml(p.pasteJsonClear)}</button>
                  <button type="button" class="primary-pill amber" id="pets-btn-json-submit">${escapeHtml(p.pasteJsonSubmit)}</button>
                </div>
              </div>`
            : ''
        }

        ${statusHtml}

        <div class="pack-list">
          ${this.renderImportedHtml(cfg)}
        </div>

        <div class="api-hint api-hint-row">
          <div class="api-hint-code">
            <strong>${escapeHtml(p.apiHintLabel)}</strong>
            <code>CursorXII.importAnimalJson(text)</code> ·
            <code>CursorXII.importAnimalFiles(files)</code> ·
            <code>CursorXII.importAnimalZip(zip)</code> ·
            <code>CursorXII.getSchemaInfo()</code> ·
            <code>CursorXII.getAiPrompt(locale, mode)</code>
          </div>
          <button type="button" class="pill-btn ${this.copySchemaSuccess ? 'active' : ''}" id="pets-btn-copy-schema">${escapeHtml(this.copySchemaSuccess ? p.copiedSchemaBtn : p.copySchemaBtn)}</button>
        </div>
      </section>

      <section class="desk-card stagger-card" style="--stagger: 1" id="pets-ai-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(p.aiTitle)}</h3>
            <p class="desk-sub">${p.aiSub}</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="pets-btn-toggle-prompt">${escapeHtml(this.promptExpanded ? p.collapsePrompt : p.expandPrompt)}</button>
            <button type="button" class="primary-pill ${this.copySuccess ? 'amber' : ''}" id="pets-btn-copy-prompt">${escapeHtml(this.copySuccess ? p.copiedPrompt : p.copyPrompt)}</button>
          </div>
        </div>

        <div class="ai-mode-tabs" role="tablist">
          <button type="button" role="tab" aria-selected="${this.aiMode === 'rig3d-json'}" class="pill-btn ai-mode-tab ${this.aiMode === 'rig3d-json' ? 'active' : ''}" data-ai-mode="rig3d-json">${escapeHtml(p.aiModeRig3d)}</button>
          <button type="button" role="tab" aria-selected="${this.aiMode === 'blender-mesh'}" class="pill-btn ai-mode-tab ${this.aiMode === 'blender-mesh' ? 'active' : ''}" data-ai-mode="blender-mesh">${escapeHtml(p.aiModeBlender)}</button>
          <button type="button" role="tab" aria-selected="${this.aiMode === 'coat-quick'}" class="pill-btn ai-mode-tab ${this.aiMode === 'coat-quick' ? 'active' : ''}" data-ai-mode="coat-quick">${escapeHtml(p.aiModeCoat)}</button>
        </div>

        ${
          this.promptExpanded
            ? `<pre class="ai-prompt-pre prompt-reveal" role="region" tabindex="0" aria-label="${escapeHtml(p.promptPreviewAria)}"><code>${escapeHtml(aiPrompt)}</code></pre>`
            : `<div class="ai-prompt-steps">
                <span><strong>1.</strong> ${aiSteps[0]}</span>
                <span><strong>2.</strong> ${aiSteps[1]}</span>
                <span><strong>3.</strong> ${aiSteps[2]}</span>
              </div>`
        }
      </section>

      <section class="desk-card stagger-card" style="--stagger: 2" id="pets-actions-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(p.extraActionsTitle)}</h3>
            <p class="desk-sub">${p.extraActionsSub}</p>
          </div>
        </div>

        <details class="eco-actions-details" id="pets-extra-actions-details" ${this.extraActionsOpen ? 'open' : ''}>
          <summary class="eco-actions-summary">${escapeHtml(p.extraActionsSummary)}</summary>
          <div class="eco-actions-grid">
            ${extraActionsHtml}
          </div>
        </details>
      </section>

      <section class="desk-card stagger-card" style="--stagger: 3" id="builtin-pets-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(p.builtinTitle(importedCount))}</h3>
            <p class="desk-sub">${escapeHtml(p.builtinSub)}</p>
          </div>
          <button type="button" class="primary-pill" id="pets-btn-go-play">${escapeHtml(p.backToPlay)}</button>
        </div>

        <div class="pet-filter-row" role="tablist">
          ${filterButtonsHtml}
        </div>

        <div class="builtin-pets-grid">
          ${this.renderBuiltInGridHtml(cfg)}
        </div>
      </section>
    `;

    this.paintAvatars();
    this.bindEvents();
    this.built = true;
  }

  private paintAvatars(): void {
    this.root.querySelectorAll<HTMLCanvasElement>('[data-pet-avatar]').forEach((cv) => {
      const id = cv.dataset.petAvatar;
      if (!id) return;
      const ctx = cv.getContext('2d');
      if (ctx) {
        const meta = getCoatMeta(id);
        renderCoatAvatar(ctx, cv.width, meta.coatKey);
      }
    });
  }

  private async handleFiles(files: File[] | FileList): Promise<void> {
    const res = await this.callbacks.onImportFiles(files);
    this.setImportStatus(res.ok, res.message, res.report?.warnings);
  }

  private async handleJsonSubmit(): Promise<void> {
    const res = await this.callbacks.onImportJsonText(this.pasteDraft);
    if (res.ok) {
      this.pasteDraft = '';
      this.pasteOpen = false;
    }
    this.setImportStatus(res.ok, res.message, res.report?.warnings);
  }

  private async copyAiPrompt(): Promise<void> {
    const promptText = getAiPetCreatorPrompt(getLocale(), this.aiMode);
    const ok = await copyTextSafe(promptText);
    if (ok) {
      this.copySuccess = true;
      window.clearTimeout(this.copyTimer);
      if (this.lastConfig) this.renderDom(this.lastConfig);
      this.copyTimer = window.setTimeout(() => {
        this.copySuccess = false;
        if (this.built && this.lastConfig) this.renderDom(this.lastConfig);
      }, 2400);
    } else {
      this.promptExpanded = true;
      if (this.lastConfig) this.renderDom(this.lastConfig);
    }
  }

  private async copyOpenSchema(): Promise<void> {
    const ok = await copyTextSafe(`${JSON.stringify(ANIMAL_PACK_SCHEMA_INFO, null, 2)}\n`);
    if (ok) {
      this.copySchemaSuccess = true;
      window.clearTimeout(this.copySchemaTimer);
      if (this.lastConfig) this.renderDom(this.lastConfig);
      this.copySchemaTimer = window.setTimeout(() => {
        this.copySchemaSuccess = false;
        if (this.built && this.lastConfig) this.renderDom(this.lastConfig);
      }, 2400);
    }
  }

  private bindEvents(): void {
    const inp = this.root.querySelector<HTMLInputElement>('#pets-inp-zip');
    const dropzone = this.root.querySelector<HTMLElement>('#pets-dropzone');
    const jsonArea = this.root.querySelector<HTMLTextAreaElement>('#pets-json-textarea');

    this.root.querySelector('#pets-btn-import')?.addEventListener('click', () => inp?.click());
    this.root.querySelector('#pets-btn-template')?.addEventListener('click', () => {
      this.callbacks.onDownloadTemplateZip();
    });
    this.root.querySelector('#pets-btn-paste-toggle')?.addEventListener('click', () => {
      this.pasteOpen = !this.pasteOpen;
      if (this.lastConfig) this.renderDom(this.lastConfig);
      if (this.pasteOpen) {
        this.root.querySelector<HTMLTextAreaElement>('#pets-json-textarea')?.focus();
      }
    });
    jsonArea?.addEventListener('input', () => {
      this.pasteDraft = jsonArea.value;
    });
    this.root.querySelector('#pets-btn-json-clear')?.addEventListener('click', () => {
      this.pasteDraft = '';
      if (jsonArea) {
        jsonArea.value = '';
        jsonArea.focus();
      }
    });
    this.root.querySelector('#pets-btn-json-submit')?.addEventListener('click', () => {
      if (jsonArea) this.pasteDraft = jsonArea.value;
      void this.handleJsonSubmit();
    });
    this.root.querySelector('#pets-btn-copy-schema')?.addEventListener('click', () => {
      void this.copyOpenSchema();
    });
    this.root.querySelector('#pets-btn-go-play')?.addEventListener('click', () => {
      this.callbacks.onGoPlay();
    });
    this.root.querySelector('#pets-btn-copy-prompt')?.addEventListener('click', () => {
      void this.copyAiPrompt();
    });
    this.root.querySelector('#pets-btn-toggle-prompt')?.addEventListener('click', () => {
      this.promptExpanded = !this.promptExpanded;
      if (this.lastConfig) this.renderDom(this.lastConfig);
    });
    const extraActionsDetails = this.root.querySelector<HTMLDetailsElement>('#pets-extra-actions-details');
    extraActionsDetails?.addEventListener('toggle', () => {
      this.extraActionsOpen = extraActionsDetails.open;
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-ai-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.aiMode as AiPetPromptMode;
        if (mode && mode !== this.aiMode) {
          this.aiMode = mode;
          this.copySuccess = false;
          if (this.lastConfig) this.renderDom(this.lastConfig);
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-builtin-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.dataset.builtinCat as 'all' | Exclude<SpeciesCategory, 'custom'>;
        if (cat && cat !== this.builtinCategory) {
          this.builtinCategory = cat;
          if (this.lastConfig) this.renderDom(this.lastConfig);
        }
      });
    });

    inp?.addEventListener('change', () => {
      if (inp.files && inp.files.length > 0) {
        void this.handleFiles(Array.from(inp.files));
      }
      inp.value = '';
    });

    if (dropzone) {
      dropzone.addEventListener('click', () => inp?.click());
      dropzone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inp?.click();
        }
      });
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('over');
      });
      dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('over');
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('over');
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          void this.handleFiles(Array.from(e.dataTransfer.files));
        }
      });
    }

    this.root.querySelectorAll<HTMLButtonElement>('[data-pet-use]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.dataset.petActive === '1') {
          this.callbacks.onGoPlay();
          return;
        }
        const id = btn.dataset.petUse as SpeciesId;
        this.callbacks.onSelectSpecies(id);
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-pet-card]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.petCard as SpeciesId;
        this.callbacks.onSelectSpecies(id);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pet-export]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.petExport!;
        this.callbacks.onExportAnimalZip(id);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pet-delete]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.petDelete!;
        void this.callbacks.onRemoveAnimal(id);
      });
    });
  }

  private updateActiveStatesInPlace(cfg: PetConfig): void {
    const p = t().pets;
    this.root.querySelectorAll<HTMLElement>('[data-pet-card]').forEach((card) => {
      const id = card.dataset.petCard;
      const isActive = cfg.species === id;
      card.classList.toggle('active', isActive);
    });
    this.root.querySelectorAll<HTMLElement>('[data-pack-id]').forEach((item) => {
      const id = item.dataset.packId;
      const isActive = cfg.species === id;
      item.classList.toggle('active', isActive);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-pet-use]').forEach((btn) => {
      const id = btn.dataset.petUse;
      const isActive = cfg.species === id;
      const isCustom = Boolean(btn.closest('[data-pack-id]'));
      btn.classList.toggle('active', isActive);
      btn.dataset.petActive = isActive ? '1' : '0';
      btn.textContent = isActive ? p.activeGoPlay : isCustom ? p.switchShort : p.switchPet;
    });
  }

  sync(cfg: PetConfig): void {
    const prev = this.lastConfig;
    this.lastConfig = cfg;
    if (this.built && prev) {
      this.updateActiveStatesInPlace(cfg);
      return;
    }
    this.renderDom(cfg);
  }
}
