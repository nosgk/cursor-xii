import type { CursorHintValue, PetConfig, PointerStyle, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  getActiveCoatKey,
  getAnimalScale,
  getClipPose,
  getCoatMeta,
  renderCoatAvatar,
} from '../engine/catRuntime';
import type { AnimalPackParseReport } from '../engine/animalPack';
import {
  drawPetWithProfileFix,
  OverlayChoreography,
} from '../engine/overlayChoreography';
import {
  CursorHint,
  drawSystemArrowPreview,
  PointerFeedbackController,
} from '../engine/pointerFeedback';
import {
  getLocale,
  getLocalizedSpeciesDescription,
  getLocalizedSpeciesLabel,
  onLocaleChange,
  t,
} from '../i18n';
import { isTauriEnv, type NativeRuntimeStatus } from './tauriBridge';

const TAU = Math.PI * 2;

type PreviewDemoMode = 'static' | 'link' | 'text' | 'zoom' | 'resize' | 'extras' | 'catch';

export interface DesktopViewCallbacks {
  onConfigChange: (patch: Partial<PetConfig>) => void;
  onCustomColorChange: (patch: Partial<PetConfig['customColors']>) => void;
  onTestMeow: () => void;
  onTogglePause: () => void;
  onRelaunchAsAdmin?: () => Promise<boolean> | void;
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

function resolvePointerStyle(cfg: PetConfig): PointerStyle {
  if (cfg.pointerStyle === 'system' || cfg.pointerStyle === 'dot' || cfg.pointerStyle === 'laser') {
    return cfg.pointerStyle;
  }
  return cfg.hideSystemCursor ? 'dot' : 'system';
}

export class DesktopView {
  private root: HTMLElement;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewTime = 0;
  private built = false;
  private lastConfig: PetConfig | null = null;
  private statusMessage: { ok: boolean; text: string } | null = null;
  private runtimeStatus: NativeRuntimeStatus | null = null;

  // Live preview of configurable dot / red laser pointer, contextual feedback glyphs, and idle dot catch
  private previewMode: PreviewDemoMode = 'static';
  private previewPressed = false;
  private previewFeedback = new PointerFeedbackController();
  private catchChoreo = new OverlayChoreography();
  private catchClock = 0;
  private catchReset = true;

  constructor(private callbacks: DesktopViewCallbacks) {
    this.root = document.getElementById('view-desktop') as HTMLElement;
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

  setRuntimeStatus(status: NativeRuntimeStatus | null): void {
    this.runtimeStatus = status;
    if (this.built && this.lastConfig) {
      this.renderDom(this.lastConfig);
    }
  }

  private renderCustomPacksHtml(cfg: PetConfig): string {
    const locale = getLocale();
    const s = t(locale);
    const d = s.desktop;
    const p = s.pets;
    const loadedPacks = animalRegistry.listLoaded();
    if (loadedPacks.length === 0) {
      return `<div class="pack-empty">${d.packsEmpty}</div>`;
    }

    return loadedPacks
      .map((loaded) => {
        const m = loaded.pack.manifest;
        const r = loaded.pack.report;
        const isActive = cfg.species === loaded.pack.id;
        const isBundled = loaded.pack.source === 'bundled';
        const displayName = getLocalizedSpeciesLabel(loaded.pack.id, m.name, locale);
        const displayDesc =
          getLocalizedSpeciesDescription(loaded.pack.id, m.description, locale) ||
          `ID: ${loaded.pack.id}`;
        const badgeText = isBundled
          ? p.badgeBundled
          : r.mode === 'manifest'
            ? p.badgeRigZip
            : p.badgeAutoMesh;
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
            <canvas class="pack-avatar" width="96" height="96" data-pack-avatar="${escapeHtml(loaded.pack.id)}"></canvas>
            <div class="pack-info">
              <div class="pack-title-row">
                <strong>${escapeHtml(displayName)}</strong>
                <span class="pack-badge ${isBundled ? 'featured' : ''}">${escapeHtml(badgeText)}</span>
              </div>
              <div class="pack-desc">${escapeHtml(displayDesc)}</div>
              <div class="pack-meta">${escapeHtml(stats)}</div>
            </div>
            <div class="pack-actions">
              <button type="button" class="pill-btn ${isActive ? 'active' : ''}" data-pack-select="${escapeHtml(loaded.pack.id)}">
                ${isActive ? escapeHtml(d.inUse) : escapeHtml(p.switchShort)}
              </button>
              <button type="button" class="pill-btn" data-pack-export="${escapeHtml(loaded.pack.id)}" title="${escapeHtml(d.exportZipTitle)}">
                ${escapeHtml(p.exportZip)}
              </button>
              ${
                isBundled
                  ? ''
                  : `<button type="button" class="pill-btn pack-del-btn" data-pack-delete="${escapeHtml(loaded.pack.id)}" title="${escapeHtml(d.deletePetTitle)}">${escapeHtml(p.deleteBtn)}</button>`
              }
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
    const d = s.desktop;
    const p = s.pets;
    const native = isTauriEnv();
    const meta = getCoatMeta(cfg.species);
    const localizedPetName = getLocalizedSpeciesLabel(cfg.species, meta.label, locale);
    const speedLabel = cfg.followSpeed >= 1.98 ? d.speedInstant : `${cfg.followSpeed.toFixed(2)}x`;
    const isRig3D = meta.kind === 'rig3d';
    const pointerStyle = resolvePointerStyle(cfg);
    const customPointer = pointerStyle !== 'system';
    const diameter = Math.min(8, Math.max(4, Math.round(cfg.dotDiameter || 6)));
    const opacity = Math.min(1, Math.max(0.25, cfg.opacity ?? 1));
    const idleSleepSec = Math.min(60, Math.max(1.5, cfg.idleSleepSec ?? 5));
    const pointerLabel =
      pointerStyle === 'laser'
        ? d.pointerSummaryLaser(diameter)
        : pointerStyle === 'dot'
          ? d.pointerSummaryDot(diameter)
          : d.pointerSummarySystem;
    const isAdmin = Boolean(this.runtimeStatus?.elevated);
    const elevatedFg = Boolean(this.runtimeStatus?.elevatedForeground);
    const remoteSafe = Boolean(this.runtimeStatus?.remoteSession);

    this.root.innerHTML = `
      <header class="view-intro">
        <span class="view-eyebrow">${escapeHtml(d.eyebrow)}</span>
        <h2 class="view-heading">${escapeHtml(d.title)}</h2>
        <p class="view-subtitle">${escapeHtml(d.subtitle)}</p>
      </header>

      <section class="desk-hero">
        <div class="desk-card stagger-card" style="--stagger: 0">
          <div class="desk-card-head">
            <div>
              <h3>${escapeHtml(d.cardTitle)}</h3>
              <p class="desk-sub">${escapeHtml(d.cardSub)}</p>
            </div>
            <div class="env-badges">
              <span class="env-badge">
                <span class="env-dot ${native ? 'native' : ''}"></span>
                ${escapeHtml(native ? d.envNative : d.envWeb)}
              </span>
              ${
                native && isAdmin
                  ? `<span class="env-badge"><span class="env-dot admin"></span>${escapeHtml(d.adminBadge)}</span>`
                  : ''
              }
              ${
                native && remoteSafe
                  ? `<span class="env-badge"><span class="env-dot remote"></span>${escapeHtml(d.remoteBadge)}</span>`
                  : ''
              }
            </div>
          </div>

          ${
            native && !isAdmin
              ? `
            <div class="runtime-banner ${elevatedFg ? 'alert' : ''}">
              <div>
                <strong>${escapeHtml(d.adminTitle)}</strong>
                <span>${escapeHtml(elevatedFg ? d.adminElevatedHint : d.adminDesc)}</span>
              </div>
              <button type="button" class="pill-btn ${elevatedFg ? 'active' : ''}" id="btn-relaunch-admin">${escapeHtml(d.adminBtn)}</button>
            </div>
          `
              : ''
          }

          <div class="setting-list">
            ${this.switchHtml('overlayEnabled', d.overlayTitle, d.overlayDesc, cfg.overlayEnabled)}
            ${this.switchHtml('paused', d.pauseTitle, d.pauseDesc, cfg.paused)}

            <div class="setting-row">
              <div class="setting-label">
                <strong>${escapeHtml(d.pointerStyleTitle)}</strong>
                <span>${escapeHtml(d.pointerStyleDesc)}</span>
              </div>
              <div class="seg-group" role="radiogroup" aria-label="${escapeHtml(d.pointerStyleAria)}">
                <button type="button" class="seg-btn ${pointerStyle === 'system' ? 'active' : ''}" data-pointer-style="system" aria-checked="${pointerStyle === 'system'}">${escapeHtml(d.pointerSystem)}</button>
                <button type="button" class="seg-btn ${pointerStyle === 'dot' ? 'active' : ''}" data-pointer-style="dot" aria-checked="${pointerStyle === 'dot'}">${escapeHtml(d.pointerDot)}</button>
                <button type="button" class="seg-btn ${pointerStyle === 'laser' ? 'active' : ''}" data-pointer-style="laser" aria-checked="${pointerStyle === 'laser'}">${escapeHtml(d.pointerLaser)}</button>
              </div>
            </div>

            <div class="setting-row ${!customPointer ? 'disabled' : ''}">
              <div class="setting-label">
                <strong>${escapeHtml(d.dotSizeTitle)}</strong>
                <span>${escapeHtml(d.dotSizeDesc)}</span>
              </div>
              <div class="seg-group" role="radiogroup" aria-label="${escapeHtml(d.dotSizeAria)}">
                <button type="button" class="seg-btn ${diameter <= 4 ? 'active' : ''}" data-dot-size="4" ${!customPointer ? 'disabled' : ''}>${escapeHtml(d.sizeSmall)}</button>
                <button type="button" class="seg-btn ${diameter > 4 && diameter < 8 ? 'active' : ''}" data-dot-size="6" ${!customPointer ? 'disabled' : ''}>${escapeHtml(d.sizeMedium)}</button>
                <button type="button" class="seg-btn ${diameter >= 8 ? 'active' : ''}" data-dot-size="8" ${!customPointer ? 'disabled' : ''}>${escapeHtml(d.sizeLarge)}</button>
              </div>
            </div>

            ${this.switchHtml('pointerFeedback', d.feedbackTitle, d.feedbackDesc, cfg.pointerFeedback, !customPointer)}
            ${this.switchHtml('hidePointerOnIdle', d.idleHideTitle, d.idleHideDesc, cfg.hidePointerOnIdle)}
            ${this.switchHtml('keepControlsClear', d.keepClearTitle, d.keepClearDesc, cfg.keepControlsClear)}
            ${this.switchHtml('lowPowerMode', d.lowPowerTitle, d.lowPowerDesc, Boolean(cfg.lowPowerMode))}
            ${this.switchHtml('dragYarn', d.dragYarnTitle, d.dragYarnDesc, cfg.dragYarn !== false)}
            ${this.switchHtml('idleGrooming', d.idleGroomingTitle, d.idleGroomingDesc, cfg.idleGrooming !== false)}
            ${this.switchHtml('speechlessReaction', d.speechlessTitle, d.speechlessDesc, cfg.speechlessReaction !== false)}
            ${this.switchHtml('launchAtStartup', d.startupTitle, d.startupDesc, cfg.launchAtStartup)}
          </div>

          <div class="desk-actions">
            <button type="button" class="primary-pill amber" id="desk-btn-meow">${escapeHtml(isRig3D ? d.playVoice : d.sayMeow)}</button>
            <button type="button" class="primary-pill" id="desk-btn-pause">${escapeHtml(cfg.paused ? d.resumePet : d.pausePet)}</button>
            ${
              native
                ? ''
                : `<a class="primary-pill" href="https://github.com/nosgk/cursor-xii/releases" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;text-decoration:none">${escapeHtml(d.downloadWin11)}</a>`
            }
          </div>
        </div>

        <div class="desk-card desk-preview-box stagger-card" style="--stagger: 1">
          <canvas id="desk-preview-canvas" width="520" height="420" title="${escapeHtml(d.previewCanvasTitle)}"></canvas>
          <div style="text-align:center">
            <strong style="font-size:16px">${escapeHtml(!isRig3D && cfg.customColors.enabled ? d.customCoatName : localizedPetName)}</strong>
            <div class="desk-sub" style="margin-top:4px">${escapeHtml(d.previewMeta(pointerLabel, `${cfg.scale.toFixed(2)}x`, speedLabel, Math.round(cfg.pointerGap)))}</div>
          </div>
          <div class="preview-demo-bar" role="group" aria-label="${escapeHtml(d.previewCuesAria)}">
            <button type="button" class="pill-btn ${this.previewMode === 'static' ? 'active' : ''}" data-preview-mode="static">${escapeHtml(d.demoStatic)}</button>
            <button type="button" class="pill-btn ${this.previewMode === 'link' ? 'active' : ''}" data-preview-mode="link">${escapeHtml(d.demoLink)}</button>
            <button type="button" class="pill-btn ${this.previewMode === 'text' ? 'active' : ''}" data-preview-mode="text">${escapeHtml(d.demoText)}</button>
            <button type="button" class="pill-btn ${this.previewMode === 'zoom' ? 'active' : ''}" data-preview-mode="zoom">${escapeHtml(d.demoZoom)}</button>
            <button type="button" class="pill-btn ${this.previewMode === 'resize' ? 'active' : ''}" data-preview-mode="resize">${escapeHtml(d.demoResize)}</button>
            <button type="button" class="pill-btn ${this.previewMode === 'extras' ? 'active' : ''}" data-preview-mode="extras">${escapeHtml(d.demoExtras)}</button>
            <button type="button" class="pill-btn ${this.previewMode === 'catch' ? 'active' : ''}" data-preview-mode="catch">${escapeHtml(d.demoCatch)}</button>
          </div>
        </div>
      </section>

      <section class="desk-card stagger-card" style="--stagger: 2" id="custom-animal-card">
        <div class="desk-card-head">
          <div>
            <h3>${escapeHtml(d.packsTitle)}</h3>
            <p class="desk-sub">${d.packsSub}</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="btn-download-template">${escapeHtml(p.downloadTemplate)}</button>
            <button type="button" class="primary-pill amber" id="btn-import-zip">${escapeHtml(d.importZipBtn)}</button>
            <input type="file" id="inp-animal-zip" accept=".zip,application/zip,application/x-zip-compressed" style="display:none" />
          </div>
        </div>

        <div class="zip-dropzone" id="zip-dropzone" tabindex="0" role="button" aria-label="${escapeHtml(p.dropzoneAria)}">
          <strong>${escapeHtml(d.dropzoneStrong)}</strong>
          <span>${d.dropzoneSpan}</span>
        </div>

        ${
          this.statusMessage
            ? `<div class="pack-status ${this.statusMessage.ok ? 'ok' : 'err'}">${escapeHtml(this.statusMessage.text)}</div>`
            : ''
        }

        <div class="pack-list" id="pack-list">
          ${this.renderCustomPacksHtml(cfg)}
        </div>

        <div class="api-hint">
          <strong>${escapeHtml(p.apiHintLabel)}</strong>
          <code>await window.CursorXII.importAnimalZip(zipFile)</code> ·
          <code>window.CursorXII.parseAnimalZip(uint8Array)</code> ·
          <code>window.CursorXII.getAiPrompt()</code> ·
          <code>window.CursorXII.listAnimals()</code>
        </div>
      </section>

      <section class="desk-grid-2">
        <div class="desk-card stagger-card" style="--stagger: 3">
          <h3>${escapeHtml(d.physicsTitle)}</h3>
          <div class="setting-list">
            <div class="range-row">
              <div class="range-head"><strong>${escapeHtml(d.petSize)}</strong><span id="val-scale">${cfg.scale.toFixed(2)}x</span></div>
              <input class="clean-range" type="range" id="rng-scale" min="0.5" max="2.0" step="0.05" value="${cfg.scale}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>${escapeHtml(d.petOpacity)}</strong><span id="val-opacity">${Math.round(opacity * 100)}%</span></div>
              <input class="clean-range" type="range" id="rng-opacity" min="0.25" max="1.0" step="0.05" value="${opacity}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>${escapeHtml(d.followSpeed)}</strong><span id="val-speed">${escapeHtml(speedLabel)}</span></div>
              <input class="clean-range" type="range" id="rng-speed" min="0.5" max="2.0" step="0.05" value="${cfg.followSpeed}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>${escapeHtml(d.pointerGap)}</strong><span id="val-gap">${Math.round(cfg.pointerGap)} px</span></div>
              <input class="clean-range" type="range" id="rng-gap" min="0" max="60" step="2" value="${cfg.pointerGap}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>${escapeHtml(d.idleSleepSec)}</strong><span id="val-sleep">${Math.round(idleSleepSec)} s</span></div>
              <input class="clean-range" type="range" id="rng-sleep" min="2" max="60" step="1" value="${Math.round(idleSleepSec)}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>${escapeHtml(d.soundVolume)}</strong><span id="val-vol">${Math.round(cfg.volume * 100)}%</span></div>
              <input class="clean-range" type="range" id="rng-vol" min="0" max="1" step="0.02" value="${cfg.volume}" />
            </div>

            ${this.switchHtml('reactClicks', d.reactClicksTitle, d.reactClicksDesc, cfg.reactClicks)}
            ${this.switchHtml('reactScroll', d.reactScrollTitle, d.reactScrollDesc, cfg.reactScroll)}
            ${this.switchHtml('reactBusyCursor', d.reactBusyTitle, d.reactBusyDesc, cfg.reactBusyCursor)}
            ${this.switchHtml('reactSystemVolume', d.reactVolumeTitle, d.reactVolumeDesc, cfg.reactSystemVolume)}
          </div>
        </div>

        <div class="desk-card stagger-card" style="--stagger: 4">
          <div class="desk-card-head">
            <div>
              <h3>${escapeHtml(d.paletteTitle)}</h3>
              <p class="desk-sub">${escapeHtml(d.paletteSub)}</p>
            </div>
            <button type="button" class="pill-btn" id="btn-reset-colors">${escapeHtml(d.resetBtn)}</button>
          </div>

          <div class="setting-list">
            ${this.switchHtml('customColorsEnabled', d.enableCustomTitle, d.enableCustomDesc, cfg.customColors.enabled)}
          </div>

          <div class="color-swatches">
            <label class="color-item"><span>${escapeHtml(d.furColor)}</span><input type="color" id="col-primary" value="${cfg.customColors.primary}" /></label>
            <label class="color-item"><span>${escapeHtml(d.tabbyStripes)}</span><input type="color" id="col-secondary" value="${cfg.customColors.secondary}" /></label>
            <label class="color-item"><span>${escapeHtml(d.eyeColor)}</span><input type="color" id="col-eye" value="${cfg.customColors.eye}" /></label>
            <label class="color-item"><span>${escapeHtml(d.mouthAccent)}</span><input type="color" id="col-accent" value="${cfg.customColors.accent}" /></label>
          </div>

          <div class="safety-note">
            <strong>${escapeHtml(d.safetyTitle)}</strong> ${d.safetyBody}
          </div>
        </div>
      </section>
    `;

    this.previewCanvas = this.root.querySelector('#desk-preview-canvas') as HTMLCanvasElement | null;
    this.paintPackAvatars();
    this.bindEvents();
    this.built = true;
  }

  private paintPackAvatars(): void {
    this.root.querySelectorAll<HTMLCanvasElement>('[data-pack-avatar]').forEach((cv) => {
      const id = cv.dataset.packAvatar;
      if (!id) return;
      const ctx = cv.getContext('2d');
      if (ctx) {
        renderCoatAvatar(ctx, cv.width, id);
      }
    });
  }

  private switchHtml(
    key: string,
    title: string,
    desc: string,
    checked: boolean,
    disabled = false
  ): string {
    return `
      <div class="setting-row ${disabled ? 'disabled' : ''}">
        <div class="setting-label">
          <strong>${escapeHtml(title)}</strong>
          <span>${escapeHtml(desc)}</span>
        </div>
        <button type="button" class="switch" role="switch" data-switch="${key}" aria-checked="${checked}" aria-label="${escapeHtml(title)}" ${disabled ? 'disabled' : ''}></button>
      </div>
    `;
  }

  private async handleZipFile(file: File): Promise<void> {
    const res = await this.callbacks.onImportZipFile(file);
    this.setImportStatus(res.ok, res.message);
  }

  private bindEvents(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const key = btn.dataset.switch!;
        const next = btn.getAttribute('aria-checked') !== 'true';
        if (key === 'customColorsEnabled') {
          this.callbacks.onCustomColorChange({ enabled: next });
        } else if (key === 'paused') {
          this.callbacks.onTogglePause();
        } else {
          this.callbacks.onConfigChange({ [key]: next } as Partial<PetConfig>);
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pointer-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const style = btn.dataset.pointerStyle as PointerStyle;
        if (style === 'system' || style === 'dot' || style === 'laser') {
          this.callbacks.onConfigChange({
            pointerStyle: style,
            hideSystemCursor: style !== 'system',
          });
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-dot-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const size = Number(btn.dataset.dotSize);
        if (Number.isFinite(size)) {
          this.callbacks.onConfigChange({ dotDiameter: size });
        }
      });
    });

    this.root.querySelector('#btn-relaunch-admin')?.addEventListener('click', () => {
      void this.callbacks.onRelaunchAsAdmin?.();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-preview-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.previewMode as PreviewDemoMode;
        this.previewMode = mode;
        if (mode === 'catch') {
          this.catchClock = 0;
          this.catchReset = true;
          this.catchChoreo.reset();
        }
        if (this.lastConfig) this.renderDom(this.lastConfig);
      });
    });

    this.previewCanvas?.addEventListener('pointerdown', () => {
      this.previewPressed = true;
    });
    const releasePreviewPress = () => {
      this.previewPressed = false;
    };
    this.previewCanvas?.addEventListener('pointerup', releasePreviewPress);
    this.previewCanvas?.addEventListener('pointerleave', releasePreviewPress);

    const bindRange = (id: string, valId: string, fmt: (v: number) => string, apply: (v: number) => void) => {
      const inp = this.root.querySelector<HTMLInputElement>(id);
      const out = this.root.querySelector<HTMLElement>(valId);
      inp?.addEventListener('input', () => {
        const v = Number(inp.value);
        if (out) out.textContent = fmt(v);
        apply(v);
      });
    };

    bindRange('#rng-scale', '#val-scale', (v) => `${v.toFixed(2)}x`, (v) =>
      this.callbacks.onConfigChange({ scale: v })
    );
    bindRange('#rng-opacity', '#val-opacity', (v) => `${Math.round(v * 100)}%`, (v) =>
      this.callbacks.onConfigChange({ opacity: v })
    );
    bindRange('#rng-speed', '#val-speed', (v) => (v >= 1.98 ? t().desktop.speedInstant : `${v.toFixed(2)}x`), (v) =>
      this.callbacks.onConfigChange({ followSpeed: v })
    );
    bindRange('#rng-gap', '#val-gap', (v) => `${Math.round(v)} px`, (v) =>
      this.callbacks.onConfigChange({ pointerGap: v })
    );
    bindRange('#rng-sleep', '#val-sleep', (v) => `${Math.round(v)} s`, (v) =>
      this.callbacks.onConfigChange({ idleSleepSec: v })
    );
    bindRange('#rng-vol', '#val-vol', (v) => `${Math.round(v * 100)}%`, (v) =>
      this.callbacks.onConfigChange({ volume: v, soundEnabled: v > 0.01 })
    );

    const bindColor = (id: string, field: keyof Omit<PetConfig['customColors'], 'enabled'>) => {
      const inp = this.root.querySelector<HTMLInputElement>(id);
      inp?.addEventListener('input', () => {
        this.callbacks.onCustomColorChange({ enabled: true, [field]: inp.value });
      });
    };

    bindColor('#col-primary', 'primary');
    bindColor('#col-secondary', 'secondary');
    bindColor('#col-eye', 'eye');
    bindColor('#col-accent', 'accent');

    this.root.querySelector('#btn-reset-colors')?.addEventListener('click', () => {
      this.callbacks.onCustomColorChange({
        enabled: false,
        primary: '#ee8e35',
        secondary: '#c55f14',
        eye: '#eab73c',
        accent: '#a32a38',
      });
    });

    this.root.querySelector('#desk-btn-meow')?.addEventListener('click', () => {
      this.callbacks.onTestMeow();
    });
    this.root.querySelector('#desk-btn-pause')?.addEventListener('click', () => {
      this.callbacks.onTogglePause();
    });

    // Custom Animal ZIP Import / Export / Template / Delete controls
    const zipInput = this.root.querySelector<HTMLInputElement>('#inp-animal-zip');
    const dropzone = this.root.querySelector<HTMLElement>('#zip-dropzone');

    this.root.querySelector('#btn-import-zip')?.addEventListener('click', () => {
      zipInput?.click();
    });
    this.root.querySelector('#btn-download-template')?.addEventListener('click', () => {
      this.callbacks.onDownloadTemplateZip();
    });
    zipInput?.addEventListener('change', () => {
      const f = zipInput.files?.[0];
      if (f) void this.handleZipFile(f);
      zipInput.value = '';
    });

    if (dropzone) {
      dropzone.addEventListener('click', () => zipInput?.click());
      dropzone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          zipInput?.click();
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

    this.root.querySelectorAll<HTMLButtonElement>('[data-pack-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.packSelect as SpeciesId;
        this.callbacks.onConfigChange({ species: id });
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-pack-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.packExport!;
        this.callbacks.onExportAnimalZip(id);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-pack-delete]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.packDelete!;
        void this.callbacks.onRemoveAnimal(id);
      });
    });
  }

  sync(cfg: PetConfig): void {
    this.renderDom(cfg);
  }

  private getDemoHint(t: number): CursorHintValue {
    switch (this.previewMode) {
      case 'link':
        return CursorHint.Link;
      case 'text':
        return CursorHint.Text;
      case 'zoom':
        return Math.floor(t / 1.4) % 2 === 0 ? CursorHint.ZoomIn : CursorHint.ZoomOut;
      case 'resize': {
        const seq: CursorHintValue[] = [
          CursorHint.Horizontal,
          CursorHint.Descending,
          CursorHint.Vertical,
          CursorHint.Ascending,
        ];
        return seq[Math.floor(t / 1.1) % seq.length];
      }
      case 'extras': {
        const seq: CursorHintValue[] = [
          CursorHint.Move,
          CursorHint.Crosshair,
          CursorHint.Forbidden,
        ];
        return seq[Math.floor(t / 1.2) % seq.length];
      }
      default:
        return CursorHint.Plain;
    }
  }

  update(dt: number, cfg: PetConfig): void {
    if (!this.built) this.renderDom(cfg);
    this.previewTime += dt;
    const cv = this.previewCanvas;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    // 2x HiDPI backing store (520x420 -> 260x210 CSS px)
    const W = cv.width * 0.5;
    const H = cv.height * 0.5;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const cx = W * 0.5;
    const cy = H * 0.72;

    // Warm amber mat
    ctx.save();
    ctx.fillStyle = '#e9b53a';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 8, W * 0.38, H * 0.16, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    const coatKey = getActiveCoatKey(cfg);
    const scale = 0.92 * Math.min(1.22, Math.max(0.65, cfg.scale)) * getAnimalScale(cfg.species);
    const diameter = Math.min(8, Math.max(4, Math.round(cfg.dotDiameter || 6)));
    const gap = Math.min(44, Math.max(0, cfg.pointerGap * 0.75));
    const opacity = Math.min(1, Math.max(0.25, cfg.opacity ?? 1));
    const pointerStyle = resolvePointerStyle(cfg);
    const glyphStyle = pointerStyle === 'laser' ? 'laser' : 'dot';

    if (this.previewMode === 'catch') {
      // Loop a complete 5.2s cycle: sit -> 1s idle dot pin/scoop -> sleep -> gentle nudge peek!
      const cycleSec = 5.2;
      this.catchClock += dt;
      if (this.catchClock >= cycleSec) {
        this.catchClock = 0;
        this.catchReset = true;
      }
      const t = this.catchClock;
      const dotX = cx - 22;
      const dotY = cy - 16;
      const wake = t >= 4.1;
      const wakeShift = wake ? Math.min(18, (t - 4.1) * 28) : 0;
      const px = dotX - wakeShift;
      const py = dotY;
      const idleAge = t >= 1.0 && !wake ? t - 1.0 : -1;

      this.catchChoreo.paint(ctx, {
        screenX: 5000 + (px - dotX),
        screenY: 5000,
        anchorCanvasX: px,
        anchorCanvasY: py,
        hotspotCanvasX: px,
        hotspotCanvasY: py,
        reset: this.catchReset,
        species: cfg.species,
        coatKey,
        customColors: cfg.customColors,
        scale: scale * 0.85,
        distance: gap * 0.5,
        drag: false,
        margins: [200, 200, 200, 200],
        clear: false,
        dotVisible: true,
        pointerStyle: glyphStyle,
        idleAge,
        diameter,
        opacity,
        nowMs: 10000 + t * 1000,
      });
      this.catchReset = false;

      if (idleAge < 0) {
        this.previewFeedback.sample(px, py, this.previewTime, this.previewPressed, () => CursorHint.Plain);
        this.previewFeedback.animate(this.previewTime, this.previewPressed, false);
        this.previewFeedback.glyph.draw(ctx, px, py, diameter, this.previewFeedback.offset, glyphStyle);
      }
      return;
    }

    // Standard preview: pet (with opacity) + pointer spacing & live dot/laser/glyph feedback
    const pointerX = cx - 24 * scale - gap * 0.5;
    const pointerY = cy + 6 * scale;
    const petX = pointerX + gap + 28 * scale;
    const petY = pointerY - 4 * scale;

    const pose = getClipPose('idle', 0.12, 0, cfg.species);
    pose.root.yaw = -0.8 + Math.sin(this.previewTime * 0.85) * 0.12;

    ctx.save();
    ctx.globalAlpha = opacity;
    drawPetWithProfileFix(ctx, pose, {
      x: petX,
      y: petY,
      scale,
      species: cfg.species,
      coatKey,
      customColors: cfg.customColors,
      clip: 'idle',
      fx: false,
    });
    ctx.restore();

    if (pointerStyle !== 'system' || this.previewMode !== 'static') {
      const hint = cfg.pointerFeedback ? this.getDemoHint(this.previewTime) : CursorHint.Plain;
      this.previewFeedback.sample(
        this.previewTime,
        0,
        this.previewTime,
        this.previewPressed,
        () => hint
      );
      this.previewFeedback.animate(this.previewTime, this.previewPressed, false);
      const offset = cfg.pointerFeedback ? this.previewFeedback.offset : 0;
      this.previewFeedback.glyph.draw(ctx, pointerX, pointerY, diameter, offset, glyphStyle);
    } else {
      drawSystemArrowPreview(ctx, pointerX, pointerY - 8);
    }
  }
}
