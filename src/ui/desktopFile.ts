const TAG_COLORS = [
  { name: 'Red', hex: '#ff453a' },
  { name: 'Orange', hex: '#ff9f0a' },
  { name: 'Yellow', hex: '#ffd60a' },
  { name: 'Green', hex: '#30d158' },
  { name: 'Blue', hex: '#0a84ff' },
  { name: 'Purple', hex: '#bf5af2' },
  { name: 'Gray', hex: '#8e8e93' },
];

const MEOW_TXT_CONTENT = `meow
meow meow
meow meow meow

To do
1. Nap
2. Catch the yarn
3. Nap again`;

interface VirtualFile {
  id: string;
  name: string;
  kind: 'txt' | 'zip' | 'alias';
  x: number;
  y: number;
  tagColor: string | null;
  selected: boolean;
  trashed: boolean;
  content: string;
  createdAt: string;
  el?: HTMLElement;
}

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
  private restoreBtn: HTMLButtonElement | null = null;
  private zTop = 31;
  private nextId = 2;

  constructor(private onDragState: (dragging: boolean) => void) {
    this.container = document.getElementById('desktop-files') as HTMLElement;
    const nowStr = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const initX = Math.max(40, window.innerWidth - 132);
    this.files.push({
      id: 'meow-1',
      name: 'meow.txt',
      kind: 'txt',
      x: initX,
      y: 12,
      tagColor: null,
      selected: false,
      trashed: false,
      content: MEOW_TXT_CONTENT,
      createdAt: nowStr,
    });

    this.renderFiles();

    window.addEventListener('resize', () => {
      for (const f of this.files) {
        f.x = Math.min(f.x, Math.max(24, window.innerWidth - 110));
        if (f.el) f.el.style.left = `${f.x}px`;
      }
    });

    document.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;
      if (this.activeMenu && !this.activeMenu.contains(target)) {
        this.closeMenu();
      }
      if (!target.closest('.file') && !target.closest('.mm')) {
        this.clearSelection();
      }
    });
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

    // Drag & select
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      e.stopPropagation();
      this.selectFile(file.id);

      const startX = e.clientX;
      const startY = e.clientY;
      const origX = file.x;
      const origY = file.y;
      let moved = false;

      const onMove = (me: PointerEvent) => {
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true;
          this.onDragState(true);
        }
        if (moved) {
          file.x = Math.max(12, Math.min(window.innerWidth - 104, origX + dx));
          file.y = Math.max(4, Math.min(window.innerHeight - 280, origY + dy));
          el.style.left = `${file.x}px`;
          el.style.top = `${file.y}px`;
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (moved) this.onDragState(false);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    el.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.openFileWindow(file);
    });

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.selectFile(file.id);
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

    addBtn('Open', () => this.openFileWindow(file));
    addBtn('Open With', () => this.openFileWindow(file), '›');
    addSep();
    addBtn('Move to Trash', () => this.trashFile(file));
    addSep();
    addBtn('Get Info', () => this.openInfoWindow(file));
    addBtn('Rename', () => this.beginRename(file));
    addBtn(`Compress "${file.name}"`, () => this.compressFile(file));
    addBtn('Duplicate', () => this.duplicateFile(file));
    addBtn('Make Alias', () => this.makeAlias(file));
    addBtn('Quick Look', () => this.openFileWindow(file));
    addSep();
    addBtn('Copy', () => {
      navigator.clipboard?.writeText(file.content).catch(() => {});
    });
    addSep();

    // 7 Color Tag Radio Dots
    const tagsRow = document.createElement('div');
    tagsRow.className = 'mm-tags';
    for (const t of TAG_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `mm-tag-dot${file.tagColor === t.hex ? ' active' : ''}`;
      dot.style.background = t.hex;
      dot.title = t.name;
      dot.setAttribute('aria-label', `${t.name} tag`);
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        file.tagColor = file.tagColor === t.hex ? null : t.hex;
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
      btn.textContent = 'Restore meow.txt';
      btn.addEventListener('click', () => {
        for (const f of this.files) f.trashed = false;
        btn.remove();
        this.restoreBtn = null;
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
    const m = /^(.+?)(\.[^.]+)?$/.exec(file.name);
    const nextName = m ? `${m[1]} copy${m[2] ?? ''}` : `${file.name} copy`;
    this.spawnDerivedFile(file, nextName, file.kind);
  }

  private makeAlias(file: VirtualFile): void {
    this.spawnDerivedFile(file, `${file.name} alias`, 'alias');
  }

  private spawnDerivedFile(source: VirtualFile, name: string, kind: VirtualFile['kind']): void {
    const nf: VirtualFile = {
      id: `meow-${this.nextId++}`,
      name,
      kind,
      x: Math.max(20, source.x - 98),
      y: source.y + 12,
      tagColor: source.tagColor,
      selected: true,
      trashed: false,
      content: source.content,
      createdAt: source.createdAt,
    };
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
    win.style.left = `${Math.max(40, Math.round(window.innerWidth * 0.5 - 155))}px`;
    win.style.top = `${Math.max(96, Math.round(window.innerHeight * 0.25))}px`;

    win.innerHTML = `
      <div class="mw-bar">
        <div class="mw-dots">
          <button type="button" class="mw-dot close" aria-label="Close"></button>
          <span class="mw-dot min"></span>
          <span class="mw-dot max"></span>
        </div>
        <span class="mw-title">${title}</span>
        <span style="width:48px"></span>
      </div>
      <div class="mw-body">${bodyHtml}</div>
    `;

    win.querySelector('.mw-dot.close')?.addEventListener('click', () => win.remove());
    win.addEventListener('pointerdown', () => {
      win.style.zIndex = String(++this.zTop);
    });

    const bar = win.querySelector('.mw-bar') as HTMLElement;
    bar.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const sx = e.clientX;
      const sy = e.clientY;
      const rect = win.getBoundingClientRect();
      const ox = rect.left;
      const oy = rect.top;
      this.onDragState(true);
      const onMove = (me: PointerEvent) => {
        win.style.left = `${Math.max(8, Math.min(window.innerWidth - rect.width - 8, ox + me.clientX - sx))}px`;
        win.style.top = `${Math.max(74, Math.min(window.innerHeight - 160, oy + me.clientY - sy))}px`;
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        this.onDragState(false);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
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
    const kindName =
      file.kind === 'zip'
        ? 'ZIP Archive'
        : file.kind === 'alias'
          ? 'Shortcut / Alias'
          : 'Plain Text Document';
    const html = `
      <div class="mw-info-grid">
        <span class="mw-info-k">Kind</span><span>${kindName}</span>
        <span class="mw-info-k">Size</span><span>74 bytes (4 KB on disk)</span>
        <span class="mw-info-k">Where</span><span>C:\\Users\\cat\\Desktop</span>
        <span class="mw-info-k">Created</span><span>${file.createdAt}</span>
        <span class="mw-info-k">Tags</span><span>${file.tagColor ? 'Tagged' : 'None'}</span>
      </div>
    `;
    this.createWindow(`${file.name} Info`, html);
  }
}
