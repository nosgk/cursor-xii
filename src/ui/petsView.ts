import type { PetConfig, SpeciesId } from '../engine/types';
import {
  animalRegistry,
  BUILTIN_PET_ORDER,
  getCoatMeta,
  MALIKETH_SPECIES_ID,
  renderCoatAvatar,
} from '../engine/catRuntime';
import type { AnimalPackParseReport } from '../engine/animalPack';
import { AI_PET_CREATOR_PROMPT } from '../engine/aiPetPrompt';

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
  }

  setImportStatus(ok: boolean, text: string): void {
    this.statusMessage = { ok, text };
    if (this.built && this.lastConfig) {
      this.renderDom(this.lastConfig);
    }
  }

  private renderBuiltInGridHtml(cfg: PetConfig): string {
    return BUILTIN_PET_ORDER.map((id, index) => {
      const meta = getCoatMeta(id);
      const isActive = cfg.species === id;
      const isMaliketh = id === MALIKETH_SPECIES_ID;
      const malikethLoaded = isMaliketh ? animalRegistry.get(MALIKETH_SPECIES_ID) : null;
      const badge = isMaliketh ? '艾尔登法环 · 3D 建模' : '3D 骨骼';
      const subText = isMaliketh
        ? '真 3D 骨骼建模 · 背负黑剑 · 命定之死特效'
        : `内置 #${index + 1} · 3D 投影骨骼模型`;

      return `
        <div class="pet-card ${isActive ? 'active' : ''} ${isMaliketh ? 'featured' : ''}" data-pet-card="${escapeHtml(id)}">
          <div class="pet-card-top">
            <canvas class="pet-card-avatar" width="112" height="112" data-pet-avatar="${escapeHtml(id)}"></canvas>
            <div class="pet-card-info">
              <div class="pack-title-row">
                <strong>${escapeHtml(meta.shortName)}</strong>
                <span class="pack-badge ${isMaliketh ? 'featured' : ''}">${escapeHtml(badge)}</span>
              </div>
              <div class="pack-desc">${escapeHtml(meta.label)}</div>
              <div class="pack-meta">${escapeHtml(subText)}</div>
            </div>
          </div>
          <div class="pet-card-actions">
            <button type="button" class="pill-btn ${isActive ? 'active' : ''}" data-pet-use="${escapeHtml(id)}" data-pet-active="${isActive ? '1' : '0'}">
              ${isActive ? '使用中 · 去互动' : '切换宠物'}
            </button>
            ${
              isMaliketh && malikethLoaded
                ? `<button type="button" class="pill-btn" data-pet-export="${escapeHtml(id)}">导出 3D .zip</button>`
                : ''
            }
          </div>
        </div>
      `;
    }).join('');
  }

  private renderImportedHtml(cfg: PetConfig): string {
    const imported = animalRegistry
      .listLoaded()
      .filter((l) => l.pack.source === 'imported');

    if (imported.length === 0) {
      return `<div class="pack-empty">尚未导入自定义 3D 宠物。可拖入任意 <code>rig3d</code> JSON 3D 骨骼模型包或 <code>.obj / .glb</code> 3D 网格压缩包，也可点击「下载 3D 模板 .zip」立刻试玩，或使用下方 AI 提示词让 AI 帮你生成！</div>`;
    }

    return imported
      .map((loaded) => {
        const m = loaded.pack.manifest;
        const r = loaded.pack.report;
        const isActive = cfg.species === loaded.pack.id;
        const badgeText = r.mode === 'manifest' ? '3D Rig ZIP' : '自动绑骨 3D 网格';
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
                ${isActive ? '使用中 · 去互动' : '切换'}
              </button>
              <button type="button" class="pill-btn" data-pet-export="${escapeHtml(loaded.pack.id)}">导出 .zip</button>
              <button type="button" class="pill-btn pack-del-btn" data-pet-delete="${escapeHtml(loaded.pack.id)}">删除</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderDom(cfg: PetConfig): void {
    this.lastConfig = cfg;
    const importedCount = animalRegistry
      .listLoaded()
      .filter((l) => l.pack.source === 'imported').length;

    this.root.innerHTML = `
      <section class="desk-card" id="pets-import-card">
        <div class="desk-card-head">
          <div>
            <h2>导入自定义 3D 宠物（.zip 压缩包）</h2>
            <p class="desk-sub">与内置 3D 猫咪同源的<strong>真 3D 骨骼建模</strong>导入接口：支持程序化 3D 骨骼模型（<code>manifest.json</code> <code>kind: "rig3d"</code>）与外部 3D 网格（<code>.obj + .mtl</code> / <code>.glb</code> 自动绑骨），导入后自动支持 360° 实时旋转与全部 16 组骨骼动画。</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="pets-btn-template">下载 3D 模板 .zip</button>
            <button type="button" class="primary-pill amber" id="pets-btn-import">选择 .zip 导入 3D 宠物</button>
            <input type="file" id="pets-inp-zip" accept=".zip,application/zip,application/x-zip-compressed" style="display:none" />
          </div>
        </div>

        <div class="zip-dropzone" id="pets-dropzone" tabindex="0" role="button" aria-label="拖拽或点击导入 .zip 自定义 3D 宠物压缩包">
          <strong>拖拽 3D 宠物 .zip 压缩包到此处，或点击选择文件</strong>
          <span>自动解析 <code>manifest.json (rig3d)</code> / 外部 <code>.obj + .mtl</code> 与 <code>.glb</code> 3D 网格 / <code>sounds/*</code> 音效</span>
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
          <strong>开放接口（Open JS / Tauri API）：</strong>
          <code>await window.CursorXII.importAnimalZip(zipFile)</code> ·
          <code>window.CursorXII.parseAnimalZip(uint8Array)</code> ·
          <code>window.CursorXII.getAiPrompt()</code> ·
          <code>window.CursorXII.listAnimals()</code>
        </div>
      </section>

      <section class="desk-card" id="pets-ai-card">
        <div class="desk-card-head">
          <div>
            <h2>AI 生成自建 3D 宠物提示词</h2>
            <p class="desk-sub">一键复制下方提示词发给任意 AI（Gemini / ChatGPT / Claude），在末尾写下你想要的宠物描述，即可生成可直接打包为 <code>.zip</code> 导入的 <code>rig3d</code> 3D 骨骼模型或 Blender <code>.obj / .glb</code> 导出脚本。</p>
          </div>
          <div class="desk-actions">
            <button type="button" class="pill-btn" id="pets-btn-toggle-prompt">${this.promptExpanded ? '收起提示词' : '展开查看提示词'}</button>
            <button type="button" class="primary-pill ${this.copySuccess ? 'amber' : ''}" id="pets-btn-copy-prompt">${this.copySuccess ? '已复制提示词 ✓' : '一键复制 AI 提示词'}</button>
          </div>
        </div>

        ${
          this.promptExpanded
            ? `<pre class="ai-prompt-pre">${escapeHtml(AI_PET_CREATOR_PROMPT)}</pre>`
            : `<div class="ai-prompt-steps">
                <span><strong>1.</strong> 点击「一键复制 AI 提示词」</span>
                <span><strong>2.</strong> 粘贴给 AI 并把末尾【】改成你想做的 3D 宠物</span>
                <span><strong>3.</strong> 将 AI 输出的 <code>manifest.json</code>（或 <code>.obj/.glb</code>）压缩成 <code>.zip</code> 拖入上方即可互动</span>
              </div>`
        }
      </section>

      <section class="desk-card" id="builtin-pets-card">
        <div class="desk-card-head">
          <div>
            <h2>内置 8 只宠物${importedCount > 0 ? ` · 已额外导入 ${importedCount} 只` : ''}</h2>
            <p class="desk-sub">包含 7 只经典 3D 骨骼猫咪与艾尔登法环 3D 骨骼建模「玛利喀斯 · 黑剑大狗狗」，点击任意宠物卡片即可切换并前往游乐场互动。</p>
          </div>
          <button type="button" class="primary-pill" id="pets-btn-go-play">返回 Play 互动</button>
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
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(AI_PET_CREATOR_PROMPT);
      } else {
        const ta = document.createElement('textarea');
        ta.value = AI_PET_CREATOR_PROMPT;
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
