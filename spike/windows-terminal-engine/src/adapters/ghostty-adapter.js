// Pinned Ghostty-backed adapter: @wterm/dom 0.6.1 + @wterm/ghostty 0.6.1 (libghostty WASM).
// Consumes raw bytes only; never starts a PTY.
import { WTerm } from '/node_modules/@wterm/dom/dist/index.js';
import { GhosttyCore } from '/node_modules/@wterm/ghostty/dist/index.js';
import { PLACEHOLDER_DIACRITICS } from './placeholder-diacritics.js';
import { KittyVirtualTracker } from './kitty-virtual.js';

const PLACEHOLDER = 0x10eeee;
const DIACRITIC_INDEX = new Map(PLACEHOLDER_DIACRITICS.map((cp, i) => [cp, i]));
const GRAPHICS_CANVAS_BUDGET = 32 * 1024 * 1024;

export class GhosttyAdapter {
  constructor() {
    this.name = 'ghostty';
    this.version = '@wterm/dom 0.6.1 + @wterm/ghostty 0.6.1 (libghostty-vt WASM)';
    this.instanceId = 'ghostty-' + Math.random().toString(36).slice(2, 10);
    this.humanCb = null;
    this.replyCb = null;
    this.resizeCb = null;
    this.virtualTracker = new KittyVirtualTracker();
    this.virtualLayer = null;
    this.virtualCanvases = new Map();
    this.virtualImageCache = new Map();
    this.virtualCacheBytes = 0;
    this._virtualRenderScheduled = false;
    this._virtualStats = { groups: 0, images: 0, cells: 0, missingImages: [] };
  }

  async init({ host, cols, rows, fontFamily, fontSize, theme }) {
    this.host = host;
    while (host.firstChild) host.removeChild(host.firstChild);
    host.style.setProperty('--term-font-family', fontFamily);
    host.style.setProperty('--term-font-size', `${fontSize}px`);
    host.style.setProperty('--term-row-height', `${Math.round(fontSize * 1.25)}px`);
    host.style.setProperty('--term-line-height', '1.25');
    host.style.padding = '0';
    host.style.borderRadius = '0';
    host.style.boxShadow = 'none';
    host.style.background = theme.background;
    this.core = await GhosttyCore.load({
      wasmPath: '/node_modules/@wterm/ghostty/wasm/ghostty-vt.wasm',
      scrollbackLines: 1000,
      foregroundColor: theme.foreground,
      backgroundColor: theme.background,
      imageStorageLimit: 32 * 1024 * 1024,
    });
    const self = this;
    this.wt = new WTerm(host, {
      core: this.core,
      cols,
      rows,
      autoResize: false,
      scrollbackLines: 1000,
      maxImageWidth: 2000,
      maxImageHeight: 2000,
      debug: false,
      onData: (data) => {
        // _deliverInput is wrapped below; everything else is a terminal-generated reply.
        if (self._inHuman) self._emitHuman(data);
        else self._emitReply(data);
      },
      onBinary: (data) => {
        self._emitHuman(data);
      },
      onResize: (c, r) => {
        self.cols = c; self.rows = r;
        if (self.resizeCb) self.resizeCb(c, r);
      },
      onClipboardWrite: (text) => {
        self.lastClipboardWrite = text;
      },
    });
    // Wrap the user-input path so replies can be distinguished from human input.
    const origDeliver = this.wt._deliverInput.bind(this.wt);
    this.wt._deliverInput = (data, preserveScroll) => {
      this._inHuman = true;
      try { return origDeliver(data, preserveScroll); }
      finally { this._inHuman = false; }
    };
    await this.wt.init();
    this.cols = this.wt.cols || cols;
    this.rows = this.wt.rows || rows;
    this._setupVirtualLayer();
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 120);
    });
  }

  _setupVirtualLayer() {
    const grid = this.host.querySelector('.term-grid');
    if (!grid) return;
    const layer = document.createElement('div');
    layer.className = 'term-virtual-placeholders';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:visible;z-index:4;';
    grid.appendChild(layer);
    this.virtualLayer = layer;
    const el = this.wt.element || this.host;
    el.addEventListener('scroll', () => this._scheduleVirtualRender(), { passive: true });
    // WTerm ignores wheel input when the app has not enabled mouse tracking; provide
    // local scrollback scrolling for that normal terminal mode.
    this._onWheelCapture = (ev) => {
      const tracking = this.core.mouseTracking ? this.core.mouseTracking() : 0;
      if (tracking === 0) {
        const delta = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX;
        const scale = ev.deltaMode === 1 ? (this.wt._rowHeight || 18) : ev.deltaMode === 2 ? el.clientHeight : 1;
        if (delta !== 0) {
          el.scrollTop += delta * scale;
          ev.preventDefault();
          ev.stopPropagation();
          this._scheduleVirtualRender();
        }
      }
    };
    el.addEventListener('wheel', this._onWheelCapture, { passive: false, capture: true });
  }

  _scheduleVirtualRender() {
    if (this._virtualRenderScheduled) return;
    this._virtualRenderScheduled = true;
    let ran = false;
    const run = () => {
      if (ran) return;
      ran = true;
      this._virtualRenderScheduled = false;
      try { this._renderVirtualPlaceholders(); } catch (e) { this.lastVirtualError = String(e && e.stack || e); }
    };
    requestAnimationFrame(run);
    setTimeout(run, 80);
  }

  _imageCanvas(imageId) {
    const state = this.core.getGraphicsState ? this.core.getGraphicsState() : null;
    if (!state) return null;
    let descriptor = null;
    for (const img of state.images) {
      if (img.imageId === imageId && (!descriptor || img.version > descriptor.version)) descriptor = img;
    }
    if (!descriptor) return null;
    const key = `${descriptor.imageId}:${descriptor.version}`;
    let cached = this.virtualImageCache.get(key);
    if (cached) return cached;
    const data = this.core.getGraphicsImage(descriptor.imageId, descriptor.version);
    if (!data || !data.rgba || !data.width || !data.height) return null;
    const canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const rgba = new Uint8ClampedArray(data.rgba.buffer, data.rgba.byteOffset, data.rgba.byteLength);
    ctx.putImageData(new ImageData(rgba, data.width, data.height), 0, 0);
    const bytes = data.width * data.height * 4;
    if (this.virtualCacheBytes + bytes > GRAPHICS_CANVAS_BUDGET) {
      const first = this.virtualImageCache.keys().next().value;
      if (first) {
        const old = this.virtualImageCache.get(first);
        this.virtualImageCache.delete(first);
        this.virtualCacheBytes -= old.bytes;
      }
    }
    cached = { canvas, bytes, descriptor };
    this.virtualImageCache.set(key, cached);
    this.virtualCacheBytes += bytes;
    return cached;
  }

  _renderVirtualPlaceholders() {
    if (!this.virtualLayer || !this.core) return;
    const rows = this.core.getRows();
    const cols = this.core.getCols();
    const [charW, rowH] = this.getCellSize();
    const scrollback = this.core.getScrollbackCount ? this.core.getScrollbackCount() : 0;
    const grid = this.host.querySelector('.term-grid');
    const layer = this.virtualLayer;
    if (!grid || !layer) return;
    const wanted = new Set();
    const groups = new Map();
    let placeholderCells = 0;
    const fgKey = (id, placement) => `${id}:${placement}`;
    const totalRows = scrollback + rows;
    for (let retainedRow = 0; retainedRow < totalRows; retainedRow++) {
      let prev = null;
      for (let col = 0; col < cols; col++) {
        let cell;
        if (retainedRow < scrollback) {
          const offset = scrollback - 1 - retainedRow;
          cell = this.core.getScrollbackCell ? this.core.getScrollbackCell(offset, col) : null;
        } else {
          cell = this.core.getCell(retainedRow - scrollback, col);
        }
        if (!cell) { prev = null; continue; }
        let cps = null;
        if (cell.char === PLACEHOLDER || (cell.chars && cell.chars.includes(String.fromCodePoint(PLACEHOLDER)))) {
          const text = cell.chars && cell.chars.includes(String.fromCodePoint(PLACEHOLDER))
            ? cell.chars
            : String.fromCodePoint(cell.char);
          cps = [];
          for (const ch of text) cps.push(ch.codePointAt(0));
        }
        if (!cps) { prev = null; continue; }
        const baseAt = cps.indexOf(PLACEHOLDER);
        if (baseAt < 0) { prev = null; continue; }
        const marks = [];
        for (let i = baseAt + 1; i < cps.length; i++) {
          const idx = DIACRITIC_INDEX.get(cps[i]);
          if (idx !== undefined) marks.push(idx);
        }
        const fg = (cell.fgRgb ?? 0) & 0xffffff;
        const underline = (cell.underlineRgb ?? 0) & 0xffffff;
        let rowIdx, colIdx, msb;
        if (marks.length >= 3) {
          [rowIdx, colIdx, msb] = marks;
        } else if (marks.length === 2) {
          [rowIdx, colIdx] = marks;
          msb = (prev && prev.fg === fg && prev.underline === underline && prev.row === rowIdx && prev.col + 1 === colIdx) ? prev.msb : 0;
        } else if (marks.length === 1) {
          rowIdx = marks[0];
          if (prev && prev.fg === fg && prev.underline === underline && prev.row === rowIdx) {
            colIdx = prev.col + 1;
            msb = prev.msb;
          } else { colIdx = 0; msb = 0; }
        } else {
          if (prev && prev.fg === fg && prev.underline === underline) {
            rowIdx = prev.row; colIdx = prev.col + 1; msb = prev.msb;
          } else { rowIdx = 0; colIdx = 0; msb = 0; }
        }
        prev = { row: rowIdx, col: colIdx, msb, fg, underline };
        if (fg === 0) continue;
        const imageId = fg | (msb << 24);
        const placementId = underline;
        const key = fgKey(imageId, placementId);
        let group = groups.get(key);
        const originRow = retainedRow - rowIdx;
        const originCol = col - colIdx;
        if (!group) {
          group = { imageId, placementId, originRow, originCol, maxRow: rowIdx, maxCol: colIdx, cells: 0 };
          groups.set(key, group);
        } else {
          group.originRow = Math.min(group.originRow, originRow);
          group.originCol = Math.min(group.originCol, originCol);
          group.maxRow = Math.max(group.maxRow, rowIdx);
          group.maxCol = Math.max(group.maxCol, colIdx);
        }
        group.cells++;
        placeholderCells++;
      }
    }
    const missingImages = [];
    const imageCounts = new Set();
    for (const [key, group] of groups) {
      const placement = this.virtualTracker.get(group.imageId, group.placementId) || {};
      const columns = placement.columns || (group.maxCol + 1);
      const rowsCount = placement.rows || (group.maxRow + 1);
      if (!columns || !rowsCount) continue;
      const source = this._imageCanvas(group.imageId);
      if (!source) { missingImages.push(key); continue; }
      wanted.add(key);
      imageCounts.add(`${group.imageId}:${source.descriptor.version}`);
      let canvas = this.virtualCanvases.get(key);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'term-virtual-image';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = 'position:absolute;display:block;pointer-events:none;user-select:none;';
        this.virtualLayer.appendChild(canvas);
        this.virtualCanvases.set(key, canvas);
      }
      const imgW = source.descriptor.width;
      const imgH = source.descriptor.height;
      const sx = placement.sourceX || 0;
      const sy = placement.sourceY || 0;
      const sw = placement.sourceWidth || (imgW - sx);
      const sh = placement.sourceHeight || (imgH - sy);
      const boxW = columns * charW;
      const boxH = rowsCount * rowH;
      const scale = Math.min(boxW / sw, boxH / sh);
      const destW = Math.max(1, sw * scale);
      const destH = Math.max(1, sh * scale);
      const dpr = window.devicePixelRatio || 1;
      const pixelW = Math.max(1, Math.ceil(destW * dpr));
      const pixelH = Math.max(1, Math.ceil(destH * dpr));
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, pixelW, pixelH);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(source.canvas, sx, sy, sw, sh, 0, 0, pixelW, pixelH);
      }
      const left = group.originCol * charW + (placement.offsetX || 0);
      const top = group.originRow * rowH + (placement.offsetY || 0);
      canvas.style.left = `${left}px`;
      canvas.style.top = `${top}px`;
      canvas.style.width = `${destW}px`;
      canvas.style.height = `${destH}px`;
      canvas.style.zIndex = '4';
    }
    for (const [key, canvas] of [...this.virtualCanvases]) {
      if (!wanted.has(key)) {
        canvas.remove();
        this.virtualCanvases.delete(key);
      }
    }
    const known = new Set(imageCounts);
    for (const key of [...this.virtualImageCache.keys()]) {
      if (!known.has(key)) {
        const old = this.virtualImageCache.get(key);
        this.virtualCacheBytes -= old.bytes;
        this.virtualImageCache.delete(key);
      }
    }
    this._virtualStats = {
      groups: groups.size,
      images: imageCounts.size,
      cells: placeholderCells,
      missingImages,
      trackedPlacements: this.virtualTracker.placements.size,
      canvasCount: this.virtualCanvases.size,
      boxes: [...groups.values()].slice(0, 8).map((g) => ({ imageId: g.imageId, placementId: g.placementId, originRow: g.originRow, originCol: g.originCol, rows: g.maxRow + 1, cols: g.maxCol + 1 })),
      scrollback,
      cell: [charW, rowH],
    };
  }

  _emitHuman(data) { if (this.humanCb) this.humanCb(data); }
  _emitReply(data) { if (this.replyCb) this.replyCb(data); }

  onHumanData(cb) { this.humanCb = cb; }
  onReply(cb) { this.replyCb = cb; }
  onResize(cb) { this.resizeCb = cb; }

  write(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes));
    this.virtualTracker.feed(data);
    this.wt.write(data);
    this._scheduleVirtualRender();
    return Promise.resolve();
  }

  resize(cols, rows) {
    if (cols !== this.wt.cols || rows !== this.wt.rows) {
      this.wt.resize(cols, rows);
      this._scheduleVirtualRender();
    }
  }

  focus() { this.wt.focus(); }
  blur() { try { this.wt.input?.blur?.(); } catch {} }
  getSelectedText() { try { return this.wt.getSelectionText?.() || ''; } catch { return ''; } }
  clearSelection() { try { this.wt.clearSelection?.(); } catch {} }
  scrollLines(n) {
    // WTerm renders history in a scrollable host; wheel input adjusts its scrollTop.
    const el = this.wt.element || this.host;
    const rowH = this.wt._rowHeight || this.getCellSize()[1];
    const before = el.scrollTop;
    el.scrollTop = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, before + n * rowH));
    el.dispatchEvent(new Event('scroll'));
    return el.scrollTop !== before;
  }
  scrollToTop() { const el = this.wt.element || this.host; el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); }
  scrollToBottom() { const el = this.wt.element || this.host; el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); }

  getCellSize() {
    try {
      const cw = this.wt._charWidth, ch = this.wt._rowHeight;
      if (cw && ch) return [Math.round(cw * 100) / 100, Math.round(ch * 100) / 100];
      const r = this.host.getBoundingClientRect();
      const cols = this.core ? this.core.getCols() : this.wt.cols;
      const rows = this.core ? this.core.getRows() : this.wt.rows;
      if (cols && rows) return [Math.round((r.width / cols) * 100) / 100, Math.round((r.height / rows) * 100) / 100];
    } catch {}
    return [9, 17];
  }

  getGridOrigin() {
    const grid = this.host.querySelector('.term-grid');
    const r = grid ? grid.getBoundingClientRect() : this.host.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }

  async getState() {
    const core = this.core;
    const cols = core.getCols(), rows = core.getRows();
    let lines = [];
    try {
      for (let y = 0; y < rows; y++) {
        let s = '';
        for (let x = 0; x < cols; x++) {
          const cell = core.getCell(y, x);
          if (!cell) { s += ' '; continue; }
          if (cell.width === 0) continue; // wide-glyph continuation cell
          const cp = cell.char;
          const ch = cell.chars || (cp > 0 ? String.fromCodePoint(cp) : ' ');
          s += ch;
        }
        lines.push(s.replace(/\s+$/, ''));
      }
    } catch (e) { lines = ['<cell read error: ' + e.message + '>']; }
    const graphics = core.getGraphicsState ? core.getGraphicsState() : null;
    const rawCursor = core.getCursor ? core.getCursor() : null;
    const cursor = rawCursor ? { x: rawCursor.col, y: rawCursor.row, visible: rawCursor.visible, shape: rawCursor.shape, blinking: rawCursor.blinking } : null;
    return {
      engine: this.name,
      instanceId: this.instanceId,
      version: this.version,
      cols, rows,
      cursor,
      text: lines,
      joinedText: lines.join('\n'),
      cell: this.getCellSize(),
      gridOrigin: this.getGridOrigin(),
      graphics,
      resourceState: core.getResourceState ? core.getResourceState() : null,
      mouseTracking: core.mouseTracking ? core.mouseTracking() : null,
      mouseEncoding: core.mouseEncoding ? core.mouseEncoding() : null,
      bracketedPaste: core.bracketedPaste ? core.bracketedPaste() : null,
      virtualPlaceholderState: this._virtualStats,
      virtualPlacementElements: this.host.querySelectorAll('.term-virtual-image').length,
      usingAltScreen: core.usingAltScreen ? core.usingAltScreen() : null,
      scrollbackCount: core.getScrollbackCount ? core.getScrollbackCount() : null,
      domScroll: (() => { const e = this.wt.element || this.host; return { scrollHeight: e.scrollHeight, clientHeight: e.clientHeight, scrollTop: e.scrollTop, className: e.className }; })(),
      domVisibleText: [...this.host.querySelectorAll('.term-grid .term-row')].map((r) => r.textContent || '').join('\n'),
      hostRect: (() => { const r = this.host.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })(),
      canvasCount: this.host.querySelectorAll('canvas').length,
      imageElementCount: this.host.querySelectorAll('.term-image').length,
      placeholderGlyphCount: (lines.join('').match(/\u{10EEEE}/gu) || []).length,
    };
  }

  dispose() {
    try { this.virtualLayer?.remove(); } catch {}
    this.virtualLayer = null;
    this.virtualCanvases.clear();
    this.virtualImageCache.clear();
    try { this.wt.destroy(); } catch {}
    try { this.core.dispose(); } catch {}
    while (this.host && this.host.firstChild) this.host.removeChild(this.host.firstChild);
  }
}
