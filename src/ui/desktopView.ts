import type { PetConfig } from '../engine/types';
import {
  CatClips,
  CatRig,
  getActiveCoatKey,
  getCoatMeta,
} from '../engine/catRuntime';
import { isTauriEnv } from './tauriBridge';

const TAU = Math.PI * 2;

export interface DesktopViewCallbacks {
  onConfigChange: (patch: Partial<PetConfig>) => void;
  onCustomColorChange: (patch: Partial<PetConfig['customColors']>) => void;
  onTestMeow: () => void;
  onTogglePause: () => void;
}

export class DesktopView {
  private root: HTMLElement;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewTime = 0;
  private built = false;

  constructor(private callbacks: DesktopViewCallbacks) {
    this.root = document.getElementById('view-desktop') as HTMLElement;
  }

  private renderDom(cfg: PetConfig): void {
    const native = isTauriEnv();
    const meta = getCoatMeta(cfg.species);
    const speedLabel = cfg.followSpeed >= 1.98 ? 'Instant' : `${cfg.followSpeed.toFixed(2)}x`;

    this.root.innerHTML = `
      <section class="desk-hero">
        <div class="desk-card">
          <div class="desk-card-head">
            <div>
              <h2>Windows 11 Desktop Pet</h2>
              <p class="desk-sub">Runs transparently above all windows with native Win32 mouse, wheel, drag-grip, busy-cursor, and Core Audio volume hooks.</p>
            </div>
            <span class="env-badge">
              <span class="env-dot ${native ? 'native' : ''}"></span>
              ${native ? 'Win11 Native' : 'Web Preview'}
            </span>
          </div>

          <div class="setting-list">
            ${this.switchHtml('overlayEnabled', 'Desktop pet overlay', 'Show your cat roaming across all Windows 11 monitors', cfg.overlayEnabled)}
            ${this.switchHtml('paused', 'Pause pet (Ctrl + Alt + P)', 'Freeze overlay and immediately restore native system cursor', cfg.paused)}
            ${this.switchHtml('hideSystemCursor', 'Replace system cursor', 'Hide Windows arrow and use the crisp hotspot dot (auto-restores on exit)', cfg.hideSystemCursor)}
            ${this.switchHtml('showHotspotDot', 'Show precision click dot', 'Display the subtle pointer tip when the cursor moves ahead of your cat', cfg.showHotspotDot)}
            ${this.switchHtml('launchAtStartup', 'Launch on Windows startup', 'Start minimized in the Windows 11 system tray on sign-in', cfg.launchAtStartup)}
          </div>

          <div class="desk-actions">
            <button type="button" class="primary-pill amber" id="desk-btn-meow">Say MEOW!</button>
            <button type="button" class="primary-pill" id="desk-btn-pause">${cfg.paused ? 'Resume pet' : 'Pause pet'}</button>
            ${
              native
                ? ''
                : `<a class="primary-pill" href="https://github.com/nosgk/cursor-xii/releases" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;text-decoration:none">Download for Windows 11</a>`
            }
          </div>
        </div>

        <div class="desk-card desk-preview-box">
          <canvas id="desk-preview-canvas" width="520" height="420"></canvas>
          <div style="text-align:center">
            <strong style="font-size:16px">${cfg.customColors.enabled ? 'Custom coat' : meta.label}</strong>
            <div class="desk-sub" style="margin-top:2px">Scale ${cfg.scale.toFixed(2)}x · Speed ${speedLabel} · Gap ${Math.round(cfg.pointerGap)} px</div>
          </div>
        </div>
      </section>

      <section class="desk-grid-2">
        <div class="desk-card">
          <h2>Size, Physics &amp; Triggers</h2>
          <div class="setting-list">
            <div class="range-row">
              <div class="range-head"><strong>Cat size</strong><span id="val-scale">${cfg.scale.toFixed(2)}x</span></div>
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
            ${this.switchHtml('reactSystemVolume', 'React to system volume keys', 'Meow when Windows master audio volume changes', cfg.reactSystemVolume)}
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
            <strong>Windows 11 Safety Guarantee:</strong> When <em>Replace system cursor</em> is enabled, exiting, pausing (<code>Ctrl+Alt+P</code>), or closing the app automatically restores the default Windows cursors via <code>SPI_SETCURSORS</code>.
          </div>
        </div>
      </section>
    `;

    this.previewCanvas = this.root.querySelector('#desk-preview-canvas') as HTMLCanvasElement | null;
    this.bindEvents();
    this.built = true;
  }

  private switchHtml(key: string, title: string, desc: string, checked: boolean): string {
    return `
      <div class="setting-row">
        <div class="setting-label">
          <strong>${title}</strong>
          <span>${desc}</span>
        </div>
        <button type="button" class="switch" role="switch" data-switch="${key}" aria-checked="${checked}" aria-label="${title}"></button>
      </div>
    `;
  }

  private bindEvents(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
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
  }

  sync(cfg: PetConfig): void {
    this.renderDom(cfg);
  }

  update(dt: number, cfg: PetConfig): void {
    if (!this.built) this.renderDom(cfg);
    this.previewTime += dt;
    const cv = this.previewCanvas;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, cv.width, cv.height);
    const cx = cv.width * 0.5;
    const cy = cv.height * 0.75;

    // Iconic amber mat inspired by catcursor.space showcase
    ctx.save();
    ctx.fillStyle = '#e9b53a';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 12, cv.width * 0.36, cv.height * 0.14, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    const coatKey = getActiveCoatKey(cfg);
    const pose = CatClips.clips.sit.pose((this.previewTime * 0.25) % 1);
    pose.root.yaw += -0.62 + Math.sin(this.previewTime * 0.7) * 0.14;

    CatRig.draw(ctx, pose, {
      x: cx,
      y: cy,
      scale: cv.height * 0.0054 * Math.min(1.22, Math.max(0.75, cfg.scale)),
      coat: coatKey,
      shadow: true,
      outline: true,
      rim: true,
      fx: false,
    });
  }
}
