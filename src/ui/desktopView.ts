import type { CursorHintValue, PetConfig, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  CatClips,
  getActiveCoatKey,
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
import { isTauriEnv } from './tauriBridge';

const TAU = Math.PI * 2;

type PreviewDemoMode = 'static' | 'text' | 'zoom' | 'resize' | 'catch';

export interface DesktopViewCallbacks {
  onConfigChange: (patch: Partial<PetConfig>) => void;
  onCustomColorChange: (patch: Partial<PetConfig['customColors']>) => void;
  onTestMeow: () => void;
  onTogglePause: () => void;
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

export class DesktopView {
  private root: HTMLElement;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewTime = 0;
  private built = false;
  private lastConfig: PetConfig | null = null;
  private statusMessage: { ok: boolean; text: string } | null = null;

  // Live preview of PR #1 configurable dot, contextual feedback glyphs, and idle dot catch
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
  }

  setImportStatus(ok: boolean, text: string): void {
    this.statusMessage = { ok, text };
    if (this.built && this.lastConfig) {
      this.renderDom(this.lastConfig);
    }
  }

  private renderCustomPacksHtml(cfg: PetConfig): string {
    const loadedPacks = animalRegistry.listLoaded();
    if (loadedPacks.length === 0) {
      return `<div class="pack-empty">暂未导入自定义动物包。拖入任意 <code>.zip</code> 动物压缩包即可自动解析。</div>`;
    }

    return loadedPacks
      .map((loaded) => {
        const m = loaded.pack.manifest;
        const r = loaded.pack.report;
        const isActive = cfg.species === loaded.pack.id;
        const isBundled = loaded.pack.source === 'bundled';
        const badgeText = isBundled
          ? '内置 3D 建模'
          : r.mode === 'manifest'
            ? '3D Rig ZIP'
            : '自动绑骨 3D 网格';
        const stats = [
          m.kind === 'rig3d' ? `${r.partCount} 3D 部件` : '3D 涂装',
          m.kind === 'rig3d' && r.triangleCount > 0 ? `${r.triangleCount} 三角面` : null,
          r.meshFileCount > 0 ? `${r.meshFileCount} OBJ/GLB` : null,
          r.soundCount > 0 ? `${r.soundCount} 音效` : null,
          formatKb(r.totalBytes),
        ]
          .filter(Boolean)
          .join(' · ');

        return `
          <div class="pack-item ${isActive ? 'active' : ''}" data-pack-id="${escapeHtml(loaded.pack.id)}">
            <canvas class="pack-avatar" width="96" height="96" data-pack-avatar="${escapeHtml(loaded.pack.id)}"></canvas>
            <div class="pack-info">
              <div class="pack-title-row">
                <strong>${escapeHtml(m.name)}</strong>
                <span class="pack-badge ${isBundled ? 'featured' : ''}">${escapeHtml(badgeText)}</span>
              </div>
              <div class="pack-desc">${escapeHtml(m.description || `ID: ${loaded.pack.id}`)}</div>
              <div class="pack-meta">${escapeHtml(stats)}</div>
            </div>
            <div class="pack-actions">
              <button type="button" class="pill-btn ${isActive ? 'active' : ''}" data-pack-select="${escapeHtml(loaded.pack.id)}">
                ${isActive ? '使用中' : '切换'}
              </button>
              <button type="button" class="pill-btn" data-pack-export="${escapeHtml(loaded.pack.id)}" title="导出 3D .zip 压缩包">
                导出 .zip
              </button>
              ${
                isBundled
                  ? ''
                  : `<button type="button" class="pill-btn pack-del-btn" data-pack-delete="${escapeHtml(loaded.pack.id)}" title="移除此动物">删除</button>`
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderDom(cfg: PetConfig): void {
    this.lastConfig = cfg;
    const native = isTauriEnv();
    const meta = getCoatMeta(cfg.species);
    const speedLabel = cfg.followSpeed >= 1.98 ? 'Instant' : `${cfg.followSpeed.toFixed(2)}x`;
    const isRig3D = meta.kind === 'rig3d';
    const dotMode = cfg.hideSystemCursor;
    const diameter = Math.min(8, Math.max(4, Math.round(cfg.dotDiameter || 6)));
    const pointerLabel = dotMode ? `小黑点 ${diameter}px` : '系统光标';

    this.root.innerHTML = `
      <section class="desk-hero">
        <div class="desk-card">
          <div class="desk-card-head">
            <div>
              <h2>Windows 11 Desktop Pet</h2>
              <p class="desk-sub">透明穿透多屏覆盖层，集成可配置小黑点、交互光标形态反馈、静止 1 秒按球入睡、任务栏与操作区避让以及原生 Win32 鼠标/音量联动。</p>
            </div>
            <span class="env-badge">
              <span class="env-dot ${native ? 'native' : ''}"></span>
              ${native ? 'Win11 Native' : 'Web Preview'}
            </span>
          </div>

          <div class="setting-list">
            ${this.switchHtml('overlayEnabled', 'Desktop pet overlay', 'Show your pet roaming across all Windows 11 monitors', cfg.overlayEnabled)}
            ${this.switchHtml('paused', 'Pause pet (Ctrl + Alt + P)', 'Freeze overlay and immediately restore native system cursor', cfg.paused)}

            <div class="setting-row">
              <div class="setting-label">
                <strong>光标样式 · Pointer style</strong>
                <span>选择保留系统箭头，或使用低延迟精准小黑点</span>
              </div>
              <div class="seg-group" role="radiogroup" aria-label="Pointer style">
                <button type="button" class="seg-btn ${!dotMode ? 'active' : ''}" data-pointer-style="system" aria-checked="${!dotMode}">系统光标</button>
                <button type="button" class="seg-btn ${dotMode ? 'active' : ''}" data-pointer-style="dot" aria-checked="${dotMode}">小黑点</button>
              </div>
            </div>

            <div class="setting-row ${!dotMode ? 'disabled' : ''}">
              <div class="setting-label">
                <strong>黑点大小 · Dot size</strong>
                <span>仅在「小黑点」模式下生效（4px / 6px / 8px）</span>
              </div>
              <div class="seg-group" role="radiogroup" aria-label="Dot size">
                <button type="button" class="seg-btn ${diameter <= 4 ? 'active' : ''}" data-dot-size="4" ${!dotMode ? 'disabled' : ''}>小</button>
                <button type="button" class="seg-btn ${diameter > 4 && diameter < 8 ? 'active' : ''}" data-dot-size="6" ${!dotMode ? 'disabled' : ''}>中</button>
                <button type="button" class="seg-btn ${diameter >= 8 ? 'active' : ''}" data-dot-size="8" ${!dotMode ? 'disabled' : ''}>大</button>
              </div>
            </div>

            ${this.switchHtml(
              'pointerFeedback',
              '交互提示 · Pointer feedback',
              '点击时回弹，悬停链接放大，选字（I-Beam）、缩放或调整窗口时改变黑点形状',
              cfg.pointerFeedback,
              !dotMode
            )}
            ${this.switchHtml(
              'hidePointerOnIdle',
              '静止 1 秒后隐藏光标 · Hide pointer after 1s idle',
              '停下 1 秒后小猫按住小黑点并拨到身下入睡；轻挪低头找球，快移立刻追赶',
              cfg.hidePointerOnIdle
            )}
            ${this.switchHtml(
              'keepControlsClear',
              '避让操作区域 · Keep controls clear',
              '让小猫避开光标、窗口控制按钮、任务栏图标与文本选区',
              cfg.keepControlsClear
            )}
            ${this.switchHtml('launchAtStartup', 'Launch on Windows startup', 'Start minimized in the Windows 11 system tray on sign-in', cfg.launchAtStartup)}
          </div>

          <div class="desk-actions">
            <button type="button" class="primary-pill amber" id="desk-btn-meow">${isRig3D ? 'Play Voice!' : 'Say MEOW!'}</button>
            <button type="button" class="primary-pill" id="desk-btn-pause">${cfg.paused ? 'Resume pet' : 'Pause pet'}</button>
            ${
              native
                ? ''
                : `<a class="primary-pill" href="https://github.com/nosgk/cursor-xii/releases" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;text-decoration:none">Download for Windows 11</a>`
            }
          </div>
        </div>

        <div class="desk-card desk-preview-box">
          <canvas id="desk-preview-canvas" width="520" height="420" title="点击测试小黑点按压回弹"></canvas>
          <div style="text-align:center">
            <strong style="font-size:16px">${!isRig3D && cfg.customColors.enabled ? 'Custom coat' : escapeHtml(meta.label)}</strong>
            <div class="desk-sub" style="margin-top:2px">${escapeHtml(pointerLabel)} · Scale ${cfg.scale.toFixed(2)}x · Speed ${speedLabel} · Gap ${Math.round(cfg.pointerGap)} px</div>
          </div>
          <div class="preview-demo-bar" role="group" aria-label="Pointer preview cues">
            <button type="button" class="pill-btn ${this.previewMode === 'static' ? 'active' : ''}" data-preview-mode="static">常规</button>
            <button type="button" class="pill-btn ${this.previewMode === 'text' ? 'active' : ''}" data-preview-mode="text">选字</button>
            <button type="button" class="pill-btn ${this.previewMode === 'zoom' ? 'active' : ''}" data-preview-mode="zoom">缩放</button>
            <button type="button" class="pill-btn ${this.previewMode === 'resize' ? 'active' : ''}" data-preview-mode="resize">调窗</button>
            <button type="button" class="pill-btn ${this.previewMode === 'catch' ? 'active' : ''}" data-preview-mode="catch">演示抓点</button>
          </div>
        </div>
      </section>

      <section class="desk-card" id="custom-animal-card">
        <div class="desk-card-head">
          <div>
            <h2>内置 8 只 3D 宠物 &amp; 自定义 3D 模型导入（.zip）</h2>
            <p class="desk-sub">应用已内置 8 只 3D 骨骼宠物（7 只经典 3D 猫咪 + 艾尔登法环 3D 建模「玛利喀斯 · 黑剑大狗狗」），并支持导入任意 <code>.zip</code> 3D 宠物包（<code>rig3d</code> JSON 骨骼建模或外部 <code>.obj</code> / <code>.glb</code> 3D 网格自动绑骨）。</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="btn-download-template">下载 3D 模板 .zip</button>
            <button type="button" class="primary-pill amber" id="btn-import-zip">导入 3D .zip 宠物</button>
            <input type="file" id="inp-animal-zip" accept=".zip,application/zip,application/x-zip-compressed" style="display:none" />
          </div>
        </div>

        <div class="zip-dropzone" id="zip-dropzone" tabindex="0" role="button" aria-label="拖拽或点击导入 .zip 自定义 3D 宠物压缩包">
          <strong>拖拽 3D 宠物 .zip 压缩包到此处，或点击选择文件</strong>
          <span>自动解析 <code>manifest.json (kind: "rig3d")</code>、外部 <code>.obj/.mtl</code> 与 <code>.glb</code> 3D 网格以及 <code>sounds/*</code> 音效</span>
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
          <strong>开放接口 (Open JS &amp; Tauri API)：</strong>
          <code>await window.CursorXII.importAnimalZip(zipFile)</code> ·
          <code>window.CursorXII.parseAnimalZip(uint8Array)</code> ·
          <code>window.CursorXII.getAiPrompt()</code> ·
          <code>window.CursorXII.listAnimals()</code>
        </div>
      </section>

      <section class="desk-grid-2">
        <div class="desk-card">
          <h2>Size, Physics &amp; Triggers</h2>
          <div class="setting-list">
            <div class="range-row">
              <div class="range-head"><strong>Pet size</strong><span id="val-scale">${cfg.scale.toFixed(2)}x</span></div>
              <input class="clean-range" type="range" id="rng-scale" min="0.5" max="2.0" step="0.05" value="${cfg.scale}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>Follow speed</strong><span id="val-speed">${speedLabel}</span></div>
              <input class="clean-range" type="range" id="rng-speed" min="0.5" max="2.0" step="0.05" value="${cfg.followSpeed}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>Pointer clearance (gap)</strong><span id="val-gap">${Math.round(cfg.pointerGap)} px</span></div>
              <input class="clean-range" type="range" id="rng-gap" min="0" max="60" step="2" value="${cfg.pointerGap}" />
            </div>
            <div class="range-row">
              <div class="range-head"><strong>Sound volume</strong><span id="val-vol">${Math.round(cfg.volume * 100)}%</span></div>
              <input class="clean-range" type="range" id="rng-vol" min="0" max="1" step="0.02" value="${cfg.volume}" />
            </div>

            ${this.switchHtml('reactClicks', 'React to global clicks', 'Left, right & middle clicks swat paws anywhere in Windows', cfg.reactClicks)}
            ${this.switchHtml('reactScroll', 'React to scroll wheel', 'Curl into a rolling ball when scrolling any window', cfg.reactScroll)}
            ${this.switchHtml('reactBusyCursor', 'Detect Windows loading cursor', 'Sit with spinning forehead dots when Windows shows busy ring', cfg.reactBusyCursor)}
            ${this.switchHtml('reactSystemVolume', 'React to system volume keys', 'Speak when Windows master audio volume changes', cfg.reactSystemVolume)}
          </div>
        </div>

        <div class="desk-card">
          <div class="desk-card-head">
            <div>
              <h2>Custom Coat Palette</h2>
              <p class="desk-sub">Paint the 3D SDF cat rig with your own fur, tabby stripes, eyes, and accent colours.</p>
            </div>
            <button type="button" class="pill-btn" id="btn-reset-colors">Reset</button>
          </div>

          <div class="setting-list">
            ${this.switchHtml('customColorsEnabled', 'Enable custom colours', 'Apply custom palette across Play, Sprite sheet, and Windows 11 overlay', cfg.customColors.enabled)}
          </div>

          <div class="color-swatches">
            <label class="color-item"><span>Fur colour</span><input type="color" id="col-primary" value="${cfg.customColors.primary}" /></label>
            <label class="color-item"><span>Tabby stripes</span><input type="color" id="col-secondary" value="${cfg.customColors.secondary}" /></label>
            <label class="color-item"><span>Eye colour</span><input type="color" id="col-eye" value="${cfg.customColors.eye}" /></label>
            <label class="color-item"><span>Mouth accent</span><input type="color" id="col-accent" value="${cfg.customColors.accent}" /></label>
          </div>

          <div style="margin-top:auto;padding-top:8px;border-top:1px solid var(--line);font-size:12.5px;color:var(--text);line-height:1.5">
            <strong>Windows 11 Safety Guarantee:</strong> 当开启「小黑点」或「静止 1 秒后隐藏光标」时，退出、暂停（<code>Ctrl+Alt+P</code>）、关闭覆盖层或切换至系统弹窗/开始菜单都会自动通过 <code>SPI_SETCURSORS</code> 即时恢复原版 Windows 光标。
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
          <strong>${title}</strong>
          <span>${desc}</span>
        </div>
        <button type="button" class="switch" role="switch" data-switch="${key}" aria-checked="${checked}" aria-label="${title}" ${disabled ? 'disabled' : ''}></button>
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
        const useDot = btn.dataset.pointerStyle === 'dot';
        this.callbacks.onConfigChange({ hideSystemCursor: useDot });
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
    bindRange('#rng-speed', '#val-speed', (v) => (v >= 1.98 ? 'Instant' : `${v.toFixed(2)}x`), (v) =>
      this.callbacks.onConfigChange({ followSpeed: v })
    );
    bindRange('#rng-gap', '#val-gap', (v) => `${Math.round(v)} px`, (v) =>
      this.callbacks.onConfigChange({ pointerGap: v })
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
    const scale = 0.92 * Math.min(1.22, Math.max(0.65, cfg.scale));
    const diameter = Math.min(8, Math.max(4, Math.round(cfg.dotDiameter || 6)));
    const gap = Math.min(44, Math.max(0, cfg.pointerGap * 0.75));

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
        idleAge,
        diameter,
        nowMs: 10000 + t * 1000,
      });
      this.catchReset = false;

      if (idleAge < 0) {
        this.previewFeedback.sample(px, py, this.previewTime, this.previewPressed, () => CursorHint.Plain);
        this.previewFeedback.animate(this.previewTime, this.previewPressed, false);
        this.previewFeedback.glyph.draw(ctx, px, py, diameter, this.previewFeedback.offset);
      }
      return;
    }

    // Standard PR #1 preview: pet + pointer spacing & live dot/glyph feedback
    const pointerX = cx - 24 * scale - gap * 0.5;
    const pointerY = cy + 6 * scale;
    const petX = pointerX + gap + 28 * scale;
    const petY = pointerY - 4 * scale;

    const pose = CatClips.clips.idle.pose(0.12);
    pose.root.yaw = -0.8 + Math.sin(this.previewTime * 0.85) * 0.12;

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

    if (cfg.hideSystemCursor || this.previewMode !== 'static') {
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
      this.previewFeedback.glyph.draw(ctx, pointerX, pointerY, diameter, offset);
    } else {
      drawSystemArrowPreview(ctx, pointerX, pointerY - 8);
    }
  }
}
