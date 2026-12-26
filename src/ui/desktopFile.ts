import { getLocale, onLocaleChange, t } from '../i18n';

const TAG_COLORS = [
  { key: 'Red', hex: '#ff453a' },
  { key: 'Orange', hex: '#ff9f0a' },
  { key: 'Yellow', hex: '#ffd60a' },
  { key: 'Green', hex: '#30d158' },
  { key: 'Blue', hex: '#0a84ff' },
  { key: 'Purple', hex: '#bf5af2' },
  { key: 'Gray', hex: '#8e8e93' },
];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

interface VirtualFile {
  id: string;
  name: string;
  kind: 'txt' | 'zip' | 'alias';
  /** Normalized [0..1] desktop coordinates so resizing never misplaces icons. */
  nx: number;
  ny: number;
  x: number;
  y: number;
  tagColor: string | null;
  selected: boolean;
  trashed: boolean;
  content: string;
  isDefaultContent?: boolean;
  createdDate: Date;
  el?: HTMLElement;
}

export type FileInteractionEvent =
  | { kind: 'click'; side: 'left' | 'right'; x: number; y: number }
  | { kind: 'drag-start' | 'drag-move' | 'drag-end'; x: number; y: number; isTouch: boolean };

function makeFileIconSvg(kind: VirtualFile['kind']): string {
  if (kind === 'zip') {
    return `<svg viewBox="0 0 48 58" width="48" height="58" aria-hidden="true">
      <path d="M6 3h24l12 12v38a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z" fill="#f7f7f4" stroke="#c8c8c4" stroke-width="1.5"/>
      <path d="M30 3v12h12" fill="#e5e5e1" stroke="#c8c8c4" stroke-width="1.5"/>
      <rect x="21" y="10" width="5" height="22" rx="1.5" fill="#d4d4d0"/>
      <rect x="22" y="13" width="3" height="2.5" fill="#777"/>
      <rect x="22" y="18" width="3" height="2.5" fill="#777"/>
      <rect x="22" y="23" width="3" height="2.5" fill="#777"/>
      <text x="24" y="48" text-anchor="middle" font-size="9.5" font-weight="700" fill="#6b6b68" font-family="Figtree, Segoe UI, sans-serif">ZIP</text>
    </svg>`;
  }
  return `<svg viewBox="0 0 48 58" width="48" height="58" aria-hidden="true">
    <path d="M6 3h24l12 12v38a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z" fill="#f9f9f6" stroke="#c8c8c4" stroke-width="1.5"/>
    <path d="M30 3v12h12" fill="#e7e7e3" stroke="#c8c8c4" stroke-width="1.5"/>
    <line x1="11" y1="21" x2="35" y2="21" stroke="#d5d5d1" stroke-width="2" stroke-linecap="round"/>
    <line x1="11" y1="27" x2="35" y2="27" stroke="#d5d5d1" stroke-width="2" stroke-linecap="round"/>
    <line x1="11" y1="33" x2="29" y2="33" stroke="#d5d5d1" stroke-width="2" stroke-linecap="round"/>
    <text x="24" y="48" text-anchor="middle" font-size="9.5" font-weight="700" fill="#6b6b68" font-family="Figtree, Segoe UI, sans-serif">${kind === 'alias' ? 'LNK' : 'TXT'}</text>
  </svg>`;
}

export class DesktopFileLayer {
  private container: HTMLElement;
  private files: VirtualFile[] = [];
  private activeMenu: HTMLElement | null = null;
  private activeMenuFileId: string | null = null;
  private restoreBtn: HTMLButtonElement | null = null;
  private zTop = 31;
  private nextId = 2;

  constructor(private onInteraction: (ev: FileInteractionEvent) => void) {
    this.container = document.getElementById('desktop-files') as HTMLElement;

    const initial: VirtualFile = {
      id: 'meow-1',
      name: 'meow.txt',
      kind: 'txt',
      nx: 1,
      ny: 0,
      x: 0,
      y: 0,
      tagColor: null,
      selected: false,
      trashed: false,
      content: t().desktopFile.meowContent,
      isDefaultContent: true,
      createdDate: new Date(),
    };
    this.files.push(initial);
    this.layoutFiles();
    this.renderFiles();

    onLocaleChange(() => {
      const df = t().desktopFile;
      for (const f of this.files) {
        if (f.isDefaultContent) f.content = df.meowContent;
      }
      if (this.restoreBtn) {
        this.restoreBtn.textContent = df.restoreBtn;
      }
      this.closeMenu();
    });

    window.addEventListener('resize', () => {
      this.layoutFiles();
      for (const f of this.files) {
        if (f.el) {
          f.el.style.left = `${f.x}px`;
          f.el.style.top = `${f.y}px`;
        }
      }
    });

    document.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;
      if (this.activeMenu && !this.activeMenu.contains(target) && !target.closest('.file')) {
        this.closeMenu();
      }
      if (!target.closest('.file') && !target.closest('.mm')) {
        this.clearSelection();
      }
    });
  }

  /** Whether a mouse point currently hovers an open Finder menu (.mm) for 0.58x cat shrink. */
  isOverMenu(x: number, y: number): boolean {
    if (!this.activeMenu) return false;
    const r = this.activeMenu.getBoundingClientRect();
    return x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4;
  }

  private getUsableRect(): { minX: number; maxX: number; minY: number; maxY: number } {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const topMargin = 8;
    const rightMargin = W <= 520 ? 10 : 18;
    const bottomInset = W <= 1080 ? 290 : 230;
    const minX = 12;
    const maxX = Math.max(minX, W - 86 - rightMargin);
    const minY = topMargin;
    const maxY = Math.max(minY + 12, H - bottomInset - 92);
    return { minX, maxX, minY, maxY };
  }

  private layoutFiles(): void {
    const r = this.getUsableRect();
    const spanX = Math.max(1, r.maxX - r.minX);
    const spanY = Math.max(1, r.maxY - r.minY);
    for (const f of this.files) {
      f.x = Math.round(r.minX + clamp(f.nx, 0, 1) * spanX);
      f.y = Math.round(r.minY + clamp(f.ny, 0, 1) * spanY);
    }
  }

  private updateNormalized(file: VirtualFile): void {
    const r = this.getUsableRect();
    const spanX = Math.max(1, r.maxX - r.minX);
    const spanY = Math.max(1, r.maxY - r.minY);
    file.nx = clamp((file.x - r.minX) / spanX, 0, 1);
    file.ny = clamp((file.y - r.minY) / spanY, 0, 1);
  }

  private renderFiles(): void {
    this.container.innerHTML = '';
    for (const f of this.files) {
      if (f.trashed) continue;
      const el = this.createFileElement(f);
      f.el = el;
      this.container.appendChild(el);
    }
    this.syncRestorePill();
  }

  private createFileElement(file: VirtualFile): HTMLElement {
    const el = document.createElement('div');
    el.className = 'file';
    el.style.left = `${file.x}px`;
    el.style.top = `${file.y}px`;
    el.dataset.id = file.id;

    el.innerHTML = `
      <div class="file-icon">${makeFileIconSvg(file.kind)}</div>
      <div class="file-name-wrap">
        <span class="file-tag-dot"></span>
        <span class="file-label"></span>
      </div>
    `;

    this.updateFileVisual(file, el);

    // 220ms hold / 4px mouse (9px touch) drag promotion matching cat-cursor-xi:
    // - Short click/tap -> cat swats the file + opens Finder context menu
    // - Hold >= 220ms or move > threshold -> cat grips & drags file (.drag opacity 0.8)
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' && e.button !== 0) return;
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      e.stopPropagation();

      const wasOpenForThis = this.activeMenu !== null && this.activeMenuFileId === file.id;
      this.closeMenu();
      this.selectFile(file.id);

      const pointerId = e.pointerId;
      const isTouch = e.pointerType === 'touch';
      const moveSlop = isTouch ? 9 : 4;
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = file.x;
      const origY = file.y;
      let dragging = false;
      let moved = false;

      try {
        el.setPointerCapture(pointerId);
      } catch {
        // Ignore on synthetic events
      }

      const startDrag = (cx: number, cy: number) => {
        if (dragging) return;
        dragging = true;
        el.classList.add('drag');
        this.onInteraction({ kind: 'drag-start', x: cx, y: cy, isTouch });
      };

      const holdTimer = window.setTimeout(() => {
        startDrag(startX, startY);
      }, 220);

      const onMove = (me: PointerEvent) => {
        if (me.pointerId !== pointerId) return;
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > moveSlop) {
          moved = true;
          window.clearTimeout(holdTimer);
          startDrag(me.clientX, me.clientY);
        }
        if (dragging) {
          const r = this.getUsableRect();
          file.x = clamp(origX + dx, r.minX, r.maxX);
          file.y = clamp(origY + dy, r.minY, r.maxY);
          this.updateNormalized(file);
          el.style.left = `${file.x}px`;
          el.style.top = `${file.y}px`;
          this.onInteraction({ kind: 'drag-move', x: me.clientX, y: me.clientY, isTouch });
        }
      };

      const finish = (ue: PointerEvent) => {
        if (ue.pointerId !== pointerId) return;
        window.clearTimeout(holdTimer);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', finish);
        el.removeEventListener('pointercancel', finish);
        try {
          if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
        } catch {
          // Ignore
        }

        if (dragging) {
          el.classList.remove('drag');
          this.onInteraction({ kind: 'drag-end', x: ue.clientX, y: ue.clientY, isTouch });
        } else {
          // Crisp click / tap -> cat runs over and swats meow.txt + opens Finder menu
          this.onInteraction({ kind: 'click', side: 'left', x: ue.clientX, y: ue.clientY });
          if (!wasOpenForThis) {
            const rect = el.getBoundingClientRect();
            this.openContextMenu(file, rect.left - 8, rect.bottom + 6);
          }
        }
      };

      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', finish);
      el.addEventListener('pointercancel', finish);
    });

    el.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.closeMenu();
      this.openFileWindow(file);
    });

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.selectFile(file.id);
      this.onInteraction({ kind: 'click', side: 'right', x: e.clientX, y: e.clientY });
      this.openContextMenu(file, e.clientX, e.clientY);
    });

    return el;
  }

  private updateFileVisual(file: VirtualFile, el = file.el): void {
    if (!el) return;
    el.classList.toggle('sel', file.selected);
    const label = el.querySelector('.file-label');
    if (label) label.textContent = file.name;
    const dot = el.querySelector('.file-tag-dot') as HTMLElement | null;
    if (dot) {
      if (file.tagColor) {
        dot.style.display = 'inline-block';
        dot.style.background = file.tagColor;
      } else {
        dot.style.display = 'none';
      }
    }
  }

  private selectFile(id: string): void {
    for (const f of this.files) {
      f.selected = f.id === id;
      this.updateFileVisual(f);
    }
  }

  private clearSelection(): void {
    for (const f of this.files) {
      if (f.selected) {
        f.selected = false;
        this.updateFileVisual(f);
      }
    }
  }

  private closeMenu(): void {
    if (this.activeMenu) {
      this.activeMenu.remove();
      this.activeMenu = null;
      this.activeMenuFileId = null;
    }
  }

  private openContextMenu(file: VirtualFile, cx: number, cy: number): void {
    this.closeMenu();
    const menu = document.createElement('div');
    menu.className = 'mm';

    const addBtn = (label: string, onClick: () => void, suffix = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mm-item';
      btn.innerHTML = `<span>${label}</span>${suffix ? `<span style="opacity:.5">${suffix}</span>` : ''}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onInteraction({ kind: 'click', side: 'left', x: e.clientX, y: e.clientY });
        this.closeMenu();
        onClick();
      });
      menu.appendChild(btn);
    };

    const addSep = () => {
      const sep = document.createElement('div');
      sep.className = 'mm-sep';
      menu.appendChild(sep);
    };

    const df = t().desktopFile;

    addBtn(df.open, () => this.openFileWindow(file));
    addBtn(df.openWith, () => this.openFileWindow(file), '›');
    addSep();
    addBtn(df.moveToTrash, () => this.trashFile(file));
    addSep();
    addBtn(df.getInfo, () => this.openInfoWindow(file));
    addBtn(df.rename, () => this.beginRename(file));
    addBtn(df.compress(file.name), () => this.compressFile(file));
    addBtn(df.duplicate, () => this.duplicateFile(file));
    addBtn(df.makeAlias, () => this.makeAlias(file));
    addBtn(df.quickLook, () => this.openFileWindow(file));
    addSep();
    addBtn(df.copy, () => {
      navigator.clipboard?.writeText(file.content).catch(() => {});
    });
    addSep();

    const tagsRow = document.createElement('div');
    tagsRow.className = 'mm-tags';
    for (const tag of TAG_COLORS) {
      const colorLabel = df.tagColors[tag.key] ?? tag.key;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `mm-tag-dot${file.tagColor === tag.hex ? ' active' : ''}`;
      dot.style.background = tag.hex;
      dot.title = colorLabel;
      dot.setAttribute('aria-label', df.tagAria(colorLabel));
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onInteraction({ kind: 'click', side: 'left', x: e.clientX, y: e.clientY });
        file.tagColor = file.tagColor === tag.hex ? null : tag.hex;
        this.updateFileVisual(file);
        this.closeMenu();
      });
      tagsRow.appendChild(dot);
    }
    menu.appendChild(tagsRow);

    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    const left = Math.min(cx, window.innerWidth - rect.width - 10);
    const top = Math.min(cy, window.innerHeight - rect.height - 10);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
    this.activeMenu = menu;
    this.activeMenuFileId = file.id;
  }

  private trashFile(file: VirtualFile): void {
    file.trashed = true;
    if (file.el) {
      file.el.classList.add('gone');
      setTimeout(() => {
        file.el?.remove();
        this.syncRestorePill();
      }, 280);
    }
  }

  private syncRestorePill(): void {
    const anyVisible = this.files.some((f) => !f.trashed);
    if (!anyVisible && !this.restoreBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'restore-pill';
      btn.textContent = t().desktopFile.restoreBtn;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        for (const f of this.files) f.trashed = false;
        btn.remove();
        this.restoreBtn = null;
        this.layoutFiles();
        this.renderFiles();
      });
      this.container.appendChild(btn);
      this.restoreBtn = btn;
    } else if (anyVisible && this.restoreBtn) {
      this.restoreBtn.remove();
      this.restoreBtn = null;
    }
  }

  private beginRename(file: VirtualFile): void {
    if (!file.el) return;
    const wrap = file.el.querySelector('.file-name-wrap');
    if (!wrap) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'file-rename-input';
    input.value = file.name;
    wrap.replaceChildren(input);
    input.focus();
    input.select();

    const finish = () => {
      const next = input.value.trim();
      if (next) file.name = next;
      wrap.innerHTML = `<span class="file-tag-dot"></span><span class="file-label"></span>`;
      this.updateFileVisual(file);
    };

    input.addEventListener('blur', finish);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') {
        input.value = file.name;
        input.blur();
      }
    });
  }

  private compressFile(file: VirtualFile): void {
    const base = file.name.replace(/\.[^.]+$/, '');
    this.spawnDerivedFile(file, `${base}.zip`, 'zip');
  }

  private duplicateFile(file: VirtualFile): void {
    const suffix = t().desktopFile.copySuffix;
    const m = /^(.+?)(\.[^.]+)?$/.exec(file.name);
    const nextName = m ? `${m[1]}${suffix}${m[2] ?? ''}` : `${file.name}${suffix}`;
    this.spawnDerivedFile(file, nextName, file.kind);
  }

  private makeAlias(file: VirtualFile): void {
    const suffix = t().desktopFile.aliasSuffix;
    this.spawnDerivedFile(file, `${file.name}${suffix}`, 'alias');
  }

  private spawnDerivedFile(source: VirtualFile, name: string, kind: VirtualFile['kind']): void {
    const r = this.getUsableRect();
    const nxPx = clamp(source.x - 96, r.minX, r.maxX);
    const nyPx = clamp(source.y + 10, r.minY, r.maxY);
    const nf: VirtualFile = {
      id: `meow-${this.nextId++}`,
      name,
      kind,
      nx: 0,
      ny: 0,
      x: nxPx,
      y: nyPx,
      tagColor: source.tagColor,
      selected: true,
      trashed: false,
      content: source.content,
      isDefaultContent: source.isDefaultContent,
      createdDate: source.createdDate,
    };
    this.updateNormalized(nf);
    this.files.push(nf);
    const el = this.createFileElement(nf);
    nf.el = el;
    this.container.appendChild(el);
    this.selectFile(nf.id);
  }

  private createWindow(title: string, bodyHtml: string): void {
    const win = document.createElement('div');
    win.className = 'mw';
    win.style.zIndex = String(++this.zTop);
    const winW = Math.min(310, window.innerWidth - 24);
    win.style.width = `${winW}px`;
    win.style.left = `${Math.max(12, Math.round(window.innerWidth * 0.5 - winW * 0.5))}px`;
    win.style.top = `${Math.max(82, Math.round(window.innerHeight * 0.22))}px`;

    win.innerHTML = `
      <div class="mw-bar">
        <div class="mw-dots">
          <button type="button" class="mw-dot close" aria-label="${t().desktopFile.closeAria}"></button>
          <span class="mw-dot min"></span>
          <span class="mw-dot max"></span>
        </div>
        <span class="mw-title">${title}</span>
        <span style="width:48px"></span>
      </div>
      <div class="mw-body">${bodyHtml}</div>
    `;

    win.querySelector<HTMLButtonElement>('.mw-dot.close')?.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      this.onInteraction({ kind: 'click', side: 'left', x: e.clientX, y: e.clientY });
      win.remove();
    });
    win.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      win.style.zIndex = String(++this.zTop);
    });

    const bar = win.querySelector('.mw-bar') as HTMLElement;
    bar.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.stopPropagation();
      const pointerId = e.pointerId;
      const isTouch = e.pointerType === 'touch';
      const sx = e.clientX;
      const sy = e.clientY;
      const rect = win.getBoundingClientRect();
      const ox = rect.left;
      const oy = rect.top;
      try {
        bar.setPointerCapture(pointerId);
      } catch {
        // Ignore
      }
      this.onInteraction({ kind: 'drag-start', x: sx, y: sy, isTouch });

      const onMove = (me: PointerEvent) => {
        if (me.pointerId !== pointerId) return;
        win.style.left = `${Math.max(8, Math.min(window.innerWidth - rect.width - 8, ox + me.clientX - sx))}px`;
        win.style.top = `${Math.max(66, Math.min(window.innerHeight - 160, oy + me.clientY - sy))}px`;
        this.onInteraction({ kind: 'drag-move', x: me.clientX, y: me.clientY, isTouch });
      };
      const onUp = (ue: PointerEvent) => {
        if (ue.pointerId !== pointerId) return;
        bar.removeEventListener('pointermove', onMove);
        bar.removeEventListener('pointerup', onUp);
        bar.removeEventListener('pointercancel', onUp);
        try {
          if (bar.hasPointerCapture(pointerId)) bar.releasePointerCapture(pointerId);
        } catch {
          // Ignore
        }
        this.onInteraction({ kind: 'drag-end', x: ue.clientX, y: ue.clientY, isTouch });
      };
      bar.addEventListener('pointermove', onMove);
      bar.addEventListener('pointerup', onUp);
      bar.addEventListener('pointercancel', onUp);
    });

    document.body.appendChild(win);
  }

  private openFileWindow(file: VirtualFile): void {
    const escaped = file.content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    this.createWindow(file.name, escaped);
  }

  private openInfoWindow(file: VirtualFile): void {
    const df = t().desktopFile;
    const dateLocale = getLocale() === 'zh' ? 'zh-CN' : 'en-US';
    const createdStr = file.createdDate.toLocaleDateString(dateLocale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const kindName =
      file.kind === 'zip'
        ? df.kindZip
        : file.kind === 'alias'
          ? df.kindAlias
          : df.kindTxt;
    const html = `
      <div class="mw-info-grid">
        <span class="mw-info-k">${df.infoKind}</span><span>${kindName}</span>
        <span class="mw-info-k">${df.infoSize}</span><span>${df.infoSizeVal}</span>
        <span class="mw-info-k">${df.infoWhere}</span><span>C:\\Users\\cat\\Desktop</span>
        <span class="mw-info-k">${df.infoCreated}</span><span>${createdStr}</span>
        <span class="mw-info-k">${df.infoTags}</span><span>${file.tagColor ? df.tagged : df.tagNone}</span>
      </div>
    `;
    this.createWindow(df.infoTitle(file.name), html);
  }
}
