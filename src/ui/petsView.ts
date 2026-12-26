import type { PetConfig, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  BUILTIN_PET_ORDER,
  getCoatMeta,
  MALIKETH_SPECIES_ID,
  renderCoatAvatar,
} from '../engine/catRuntime';
import type { AnimalPackParseReport } from '../engine/animalPack';
import { getAiPetCreatorPrompt } from '../engine/aiPetPrompt';
import {
  getLocale,
  getLocalizedSpeciesLabel,
  getLocalizedSpeciesShortName,
  onLocaleChange,
  t,
} from '../i18n';

export interface PetsViewCallbacks {
  onSelectSpecies: (species: SpeciesId) => void;
  onGoPlay: () => void;
  onImportZipFile: (file: File) => Promise<{
    ok: boolean;
    message: string;
    report?: AnimalPackParseReport;
  }>;
  onExportAnimalZip: (id: string) => void;
  onDownloadTemplateZip: () => void;
  onRemoveAnimal: (id: string) => Promise<void>;
}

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

export class PetsView {
  private root: HTMLElement;
  private lastConfig: PetConfig | null = null;
  private statusMessage: { ok: boolean; text: string } | null = null;
  private promptExpanded = false;
  private copySuccess = false;
  private copyTimer = 0;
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

  setImportStatus(ok: boolean, text: string): void {
    this.statusMessage = { ok, text };
    if (this.built && this.lastConfig) {
      this.renderDom(this.lastConfig);
    }
  }

  private renderBuiltInGridHtml(cfg: PetConfig): string {
    const locale = getLocale();
    const s = t(locale);
    const p = s.pets;

    return BUILTIN_PET_ORDER.map((id, index) => {
      const meta = getCoatMeta(id);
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
    }).join('');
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
        const badgeText = r.mode === 'manifest' ? p.badgeRigZip : p.badgeAutoMesh;
        const stats = [
          m.kind === 'rig3d' ? p.statParts(r.partCount) : p.statCoat,
          m.kind === 'rig3d' && r.triangleCount > 0 ? p.statTriangles(r.triangleCount) : null,
          r.meshFileCount > 0 ? p.statMeshes(r.meshFileCount) : null,
          r.soundCount > 0 ? p.statSounds(r.soundCount) : null,
          formatKb(r.totalBytes),
        ]
          .filter(Boolean)
          .join(' · ');

        return `
          <div class="pack-item ${isActive ? 'active' : ''}" data-pack-id="${escapeHtml(loaded.pack.id)}">
            <canvas class="pack-avatar" width="96" height="96" data-pet-avatar="${escapeHtml(loaded.pack.id)}"></canvas>
            <div class="pack-info">
              <div class="pack-title-row">
                <strong>${escapeHtml(m.name)}</strong>
                <span class="pack-badge">${escapeHtml(badgeText)}</span>
              </div>
              <div class="pack-desc">${escapeHtml(m.description || `ID: ${loaded.pack.id}`)}</div>
              <div class="pack-meta">${escapeHtml(stats)}</div>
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
    const p = t(locale).pets;
    const aiPrompt = getAiPetCreatorPrompt(locale);
    const importedCount = animalRegistry
      .listLoaded()
      .filter((l) => l.pack.source === 'imported').length;

    this.root.innerHTML = `
      <header class="view-intro">
        <span class="view-eyebrow">${escapeHtml(p.eyebrow)}</span>
        <h2 class="view-heading">${escapeHtml(p.title)}</h2>
        <p class="view-subtitle">${escapeHtml(p.subtitle)}</p>
      </header>

      <section class="desk-card stagger-card" style="--stagger: 0" id="pets-import-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(p.importTitle)}</h3>
            <p class="desk-sub">${p.importSub}</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="pets-btn-template">${escapeHtml(p.downloadTemplate)}</button>
            <button type="button" class="primary-pill amber" id="pets-btn-import">${escapeHtml(p.chooseZip)}</button>
            <input type="file" id="pets-inp-zip" accept=".zip,application/zip,application/x-zip-compressed" style="display:none" />
          </div>
        </div>

        <div class="zip-dropzone" id="pets-dropzone" tabindex="0" role="button" aria-label="${escapeHtml(p.dropzoneAria)}">
          <strong>${escapeHtml(p.dropzoneStrong)}</strong>
          <span>${p.dropzoneSpan}</span>
        </div>

        ${
          this.statusMessage
            ? `<div class="pack-status ${this.statusMessage.ok ? 'ok' : 'err'}">${escapeHtml(this.statusMessage.text)}</div>`
            : ''
        }

        <div class="pack-list">
          ${this.renderImportedHtml(cfg)}
        </div>

        <div class="api-hint">
          <strong>${escapeHtml(p.apiHintLabel)}</strong>
          <code>await window.CursorXII.importAnimalZip(zipFile)</code> ·
          <code>window.CursorXII.parseAnimalZip(uint8Array)</code> ·
          <code>window.CursorXII.getAiPrompt()</code> ·
          <code>window.CursorXII.listAnimals()</code>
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

        ${
          this.promptExpanded
            ? `<pre class="ai-prompt-pre prompt-reveal">${escapeHtml(aiPrompt)}</pre>`
            : `<div class="ai-prompt-steps">
                <span><strong>1.</strong> ${p.aiStep1}</span>
                <span><strong>2.</strong> ${p.aiStep2}</span>
                <span><strong>3.</strong> ${p.aiStep3}</span>
              </div>`
        }
      </section>

      <section class="desk-card stagger-card" style="--stagger: 2" id="builtin-pets-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(p.builtinTitle(importedCount))}</h3>
            <p class="desk-sub">${escapeHtml(p.builtinSub)}</p>
          </div>
          <button type="button" class="primary-pill" id="pets-btn-go-play">${escapeHtml(p.backToPlay)}</button>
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

  private async handleZipFile(file: File): Promise<void> {
    const res = await this.callbacks.onImportZipFile(file);
    this.setImportStatus(res.ok, res.message);
  }

  private async copyAiPrompt(): Promise<void> {
    const promptText = getAiPetCreatorPrompt(getLocale());
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(promptText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = promptText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      this.copySuccess = true;
      window.clearTimeout(this.copyTimer);
      if (this.lastConfig) this.renderDom(this.lastConfig);
      this.copyTimer = window.setTimeout(() => {
        this.copySuccess = false;
        if (this.built && this.lastConfig) this.renderDom(this.lastConfig);
      }, 2400);
    } catch {
      this.promptExpanded = true;
      if (this.lastConfig) this.renderDom(this.lastConfig);
    }
  }

  private bindEvents(): void {
    const inp = this.root.querySelector<HTMLInputElement>('#pets-inp-zip');
    const dropzone = this.root.querySelector<HTMLElement>('#pets-dropzone');

    this.root.querySelector('#pets-btn-import')?.addEventListener('click', () => inp?.click());
    this.root.querySelector('#pets-btn-template')?.addEventListener('click', () => {
      this.callbacks.onDownloadTemplateZip();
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

    inp?.addEventListener('change', () => {
      const f = inp.files?.[0];
      if (f) void this.handleZipFile(f);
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
        const f = e.dataTransfer?.files?.[0];
        if (f) void this.handleZipFile(f);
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

  sync(cfg: PetConfig): void {
    this.renderDom(cfg);
  }
}
