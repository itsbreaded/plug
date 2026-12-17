// Pinned xterm.js adapter: @xterm/xterm 6.1.0-beta.340 + @xterm/addon-image 0.10.0-beta.335.
// Consumes raw bytes only; never starts a PTY.
import { Terminal } from '/node_modules/@xterm/xterm/lib/xterm.mjs';
import { ImageAddon } from '/node_modules/@xterm/addon-image/lib/addon-image.mjs';

export class XtermAdapter {
  constructor() {
    this.name = 'xterm';
    this.version = '@xterm/xterm 6.1.0-beta.340 + @xterm/addon-image 0.10.0-beta.335';
    this.instanceId = 'xterm-' + Math.random().toString(36).slice(2, 10);
    this.humanCb = null;
    this.replyCb = null;
    this.resizeCb = null;
  }

  async init({ host, cols, rows, fontFamily, fontSize, theme }) {
    this.host = host;
    while (host.firstChild) host.removeChild(host.firstChild);
    this.term = new Terminal({
      cols, rows,
      fontFamily,
      fontSize,
      lineHeight: 1.15,
      letterSpacing: 0,
      cursorBlink: false,
      scrollback: 1000,
      allowProposedApi: true,
      drawBoldTextInBrightColors: false,
      theme: {
        background: theme.background,
        foreground: theme.foreground,
        cursor: theme.cursor,
        selectionBackground: '#264f78',
      },
    });
    this.imageAddon = new ImageAddon({
      enableSizeReports: true,
      kittySupport: true,
      kittySizeLimit: 32 * 1024 * 1024,
      sixelSupport: false,
      iipSupport: false,
      storageLimit: 32,
      pixelLimit: 16 * 1024 * 1024,
      showPlaceholder: true,
    });
    this.term.loadAddon(this.imageAddon);
    this.term.open(host);

    // Route terminal-generated replies separately from human input.
    // xterm.js calls coreService.triggerDataEvent(data, wasUserInput); parser replies use false.
    const core = this.term._core;
    const svc = core && core.coreService;
    this._hooked = false;
    if (svc && typeof svc.triggerDataEvent === 'function') {
      const self = this;
      const origData = svc.triggerDataEvent.bind(svc);
      svc.triggerDataEvent = function (data, userInput = false) {
        if (userInput) self._emitHuman(data);
        else self._emitReply(data);
      };
      const origBinary = svc.triggerBinaryEvent ? svc.triggerBinaryEvent.bind(svc) : null;
      if (origBinary) {
        svc.triggerBinaryEvent = function (data) {
          self._emitHuman(data);
        };
      }
      this._hooked = true;
    } else {
      // Fallback: classify onData during write as reply, otherwise human.
      this._parsing = false;
      this.term.onData((data) => {
        if (this._parsing) this._emitReply(data);
        else this._emitHuman(data);
      });
    }
    // onData is not registered when hooked; ensure binary? hook covered.
    this.term.onResize(({ cols: c, rows: r }) => {
      this.cols = c; this.rows = r;
      if (this.resizeCb) this.resizeCb(c, r);
    });
    this.cols = this.term.cols;
    this.rows = this.term.rows;
    this._lastFitSize = `${this.cols}x${this.rows}`;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 120);
    });
  }

  _emitHuman(data) { if (this.humanCb) this.humanCb(data); }
  _emitReply(data) { if (this.replyCb) this.replyCb(data); }

  onHumanData(cb) { this.humanCb = cb; }
  onReply(cb) { this.replyCb = cb; }
  onResize(cb) { this.resizeCb = cb; }

  write(bytes) {
    return new Promise((resolve) => {
      if (typeof bytes === 'string') {
        this.term.write(bytes, resolve);
        return;
      }
      // xterm.js public write accepts strings; decode UTF-8 for binary chunks. To keep
      // arbitrary bytes (including split UTF-8/OSC), decode with stream:true? xterm string
      // write cannot carry NUL/latin1 bytes cleanly, so use the internal write path for
      // Uint8Array exactly like its own API does.
      const bin = typeof TextDecoder !== 'undefined' ? null : null;
      // xterm 6 supports Uint8Array through writeSync? The public typing accepts Uint8Array.
      this.term.write(bytes, resolve);
    });
  }

  resize(cols, rows) {
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
  }

  focus() { this.term.focus(); }
  blur() { this.term.blur(); }
  getSelectedText() { return this.term.hasSelection() ? this.term.getSelection() : ''; }
  clearSelection() { this.term.clearSelection(); }
  scrollLines(n) { this.term.scrollLines(n); }
  scrollToTop() { this.term.scrollToTop(); }
  scrollToBottom() { this.term.scrollToBottom(); }

  getCellSize() {
    try {
      const d = this.term._core._renderService.dimensions.css.cell;
      if (d && d.width && d.height) return [Math.round(d.width), Math.round(d.height)];
    } catch {}
    return [9, 17];
  }

  getGridOrigin() {
    const screen = this.host.querySelector('.xterm-screen');
    const r = screen ? screen.getBoundingClientRect() : this.host.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }

  getState() {
    const buf = this.term.buffer.active;
    const lines = [];
    for (let y = 0; y < this.term.rows; y++) {
      const line = buf.getLine(buf.viewportY + y);
      lines.push(line ? line.translateToString(true) : '');
    }
    return {
      engine: this.name,
      instanceId: this.instanceId,
      version: this.version,
      cols: this.term.cols,
      rows: this.term.rows,
      cursor: { x: buf.cursorX, y: buf.cursorY, viewportY: buf.viewportY },
      text: lines,
      joinedText: lines.join('\n'),
      cell: this.getCellSize(),
      gridOrigin: this.getGridOrigin(),
      hooked: this._hooked,
      mouseTracking: (() => { try { return this.term.modes.mouseTrackingMode; } catch { return null; } })(),
      bracketedPaste: (() => { try { return this.term.modes.bracketedPasteMode; } catch { return null; } })(),
      hostRect: (() => { const r = this.host.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })(),
      domCanvasCount: this.host.querySelectorAll('canvas').length,
      imageAddonStorageUsage: this.imageAddon ? this.imageAddon.storageUsage : null,
    };
  }

  dispose() {
    try { this.term.dispose(); } catch {}
    while (this.host && this.host.firstChild) this.host.removeChild(this.host.firstChild);
  }
}
