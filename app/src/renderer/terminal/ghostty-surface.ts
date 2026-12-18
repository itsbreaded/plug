import type { CellData, TerminalCore } from '@wterm/core';
import { WTerm } from '@wterm/dom';
import { GhosttyCore } from '@wterm/ghostty';
import { normalizeBytes, TerminalSurfaceError, validateSurface } from './contract';
import { KittyVirtualTracker, type VirtualPlacement } from './kitty-virtual';
import { PLACEHOLDER_DIACRITICS } from './placeholder-diacritics';

const PLACEHOLDER = 0x10eeee;
const DIACRITIC_INDEX = new Map<number, number>(PLACEHOLDER_DIACRITICS.map((cp, i) => [cp, i]));
const GRAPHICS_CANVAS_BUDGET = 32 * 1024 * 1024;

const FLAG_REVERSE = 0x20;
const FLAG_INVISIBLE = 0x40;

function edgeBackground(cell: CellData, cols: number): string {
  if (cell.flags & FLAG_INVISIBLE) return '';
  const reverse = Boolean(cell.flags & FLAG_REVERSE);
  const rgb = reverse ? cell.fgRgb : cell.bgRgb;
  if (rgb === undefined && !reverse) return '';
  const color = rgb === undefined
    ? 'var(--term-app-fg, var(--term-fg))'
    : '#' + rgb.toString(16).padStart(6, '0');
  // Overlap the final cell so canvas and CSS rounding cannot open a seam.
  return `linear-gradient(to right, transparent calc(${cols - 0.5} * var(--term-cell-width)), ${color} 0)`;
}

export interface SurfaceTheme {
  background: string;
  foreground: string;
  cursor: string;
  selectionBg?: string;
  palette?: string[];
}

const DEFAULT_SURFACE_PALETTE = [
  '#1c2430',
  '#e06c75',
  '#98c379',
  '#e5c07b',
  '#61afef',
  '#c678dd',
  '#56b6c2',
  '#d0d7de',
  '#5c6370',
  '#ff7b86',
  '#b7e38f',
  '#f5d38e',
  '#82c4ff',
  '#e09cf5',
  '#7fd7e2',
  '#ffffff',
];

export const DEFAULT_SURFACE_THEME: SurfaceTheme = Object.freeze({
  background: '#0b0f14',
  foreground: '#e6edf3',
  cursor: '#58a6ff',
  selectionBg: 'rgba(88,166,255,0.32)',
  palette: DEFAULT_SURFACE_PALETTE,
});

function normalizePalette(palette: unknown): string[] {
  const source = Array.isArray(palette) ? palette : [];
  return Array.from({ length: 16 }, (_, index) => {
    const value = source[index];
    return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SURFACE_PALETTE[index]!;
  });
}

function themeColorInt(value: string | undefined, fallback: number): number {
  const text = String(value || '').trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const raw = hex[1]!;
    const full =
      raw.length === 3
        ? raw
            .split('')
            .map((c) => c + c)
            .join('')
        : raw;
    return Number.parseInt(full, 16) & 0xffffff;
  }
  const rgb = /^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i.exec(text);
  if (rgb) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgb[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgb[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgb[3]))));
    return (r << 16) | (g << 8) | b;
  }
  return fallback;
}

export interface SurfaceInitOptions {
  cols: number;
  rows: number;
}

export interface CellSize {
  0: number;
  1: number;
  length: number;
}

// @wterm/dom keeps a few integration hooks private in its declarations even though the
// proven spike depends on them at runtime. Narrow this interface once at the boundary.
interface WTermInternal {
  renderer: {
    cols: number;
    _buildRowContent: (
      row: HTMLElement,
      getCell: (col: number) => CellData,
      lineLength: number,
      cursorCol: number,
      rowIndex: number,
    ) => void;
  };
  _deliverInput?: (data: string, preserveScroll?: boolean) => void;
  _scrollToBottom?: () => void;
  _scheduleRender?: () => void;
  _measureRenderScroll: (frame: { followOutput: boolean; clientHeight: number; maxScrollTop: number }) => void;
  _charWidth?: number;
  _rowHeight?: number;
  _shouldScrollToBottom?: boolean;
  _pinnedToBottom?: boolean;
  _programmaticScrollTop?: number | null;
  _pendingResizeScrollTop?: number | null;
  _historySelection?: { active?: boolean; pending?: boolean };
  input?: {
    blur?: () => void;
    focus?: (options?: { preventScroll?: boolean }) => void;
    handleKeyDown?: (event: KeyboardEvent) => void;
    handleMouse?: (event: MouseEvent, kind: string) => void;
  };
  element: HTMLElement;
}

export interface SurfaceScrollAnchor {
  /** Row index from the oldest retained row at capture; diagnostics and fallbacks. */
  readonly index: number;
  /** Follows scrolling, reflow and eviction inside the core. Null once the row is pruned. */
  resolve(): { row: number; col: number } | null;
  dispose(): void;
}

export interface SurfaceSelectionState {
  owns: boolean;
  pending: boolean;
  available: boolean;
  text: string;
}

interface CachedImage {
  canvas: HTMLCanvasElement;
  bytes: number;
  descriptor: { imageId: number; version: number; width: number; height: number };
}

interface PrevPlaceholder {
  row: number;
  col: number;
  msb: number;
  fg: number;
  underline: number;
}

interface VirtualGroup {
  imageId: number;
  placementId: number;
  originRow: number;
  originCol: number;
  maxRow: number;
  maxCol: number;
  cells: number;
}

export interface VirtualStats {
  groups: number;
  images: number;
  cells: number;
  missingImages: string[];
  trackedPlacements: number;
  canvasCount: number;
  boxes: Array<{
    imageId: number;
    placementId: number;
    originRow: number;
    originCol: number;
    rows: number;
    cols: number;
  }>;
  scrollback: number;
  cell: [number, number];
}

let instanceSequence = 0;

// WTerm emits DEC mode 1004 focus reports as single input deliveries. A real key press
// cannot produce either sequence in one delivery, so these are protocol traffic, not typing.
const FOCUS_REPORT_IN = '\x1b[I';
const FOCUS_REPORT_OUT = '\x1b[O';

function nextFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let left = count;
    const step = () => {
      if (left <= 0) {
        resolve();
        return;
      }
      left -= 1;
      let fired = false;
      const tick = () => {
        if (fired) return;
        fired = true;
        step();
      };
      requestAnimationFrame(tick);
      setTimeout(tick, 80);
    };
    step();
  });
}

function assertInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new TerminalSurfaceError(`${label} must be an integer in 1..65535`);
  }
}

function internalWTerm(wt: WTerm): WTermInternal {
  // Reason: @wterm/dom exposes no public blur/hook API for its internal input and metrics.
  return wt as unknown as WTermInternal;
}

export class GhosttySurface {
  readonly name = 'ghostty';
  readonly version = '@wterm/dom 0.6.1 + @wterm/ghostty 0.6.1 (libghostty-vt WASM)';
  readonly instanceId: string;
  readonly element: HTMLDivElement;
  readonly fontFamily: string;
  readonly fontSize: number;
  theme: SurfaceTheme;
  cols = 80;
  rows = 24;
  initialized = false;
  disposed = false;
  private clipboardSink?: (text: string) => void;
  lastVirtualError: string | null = null;
  private wt: WTerm | null = null;
  private core: GhosttyCore | null = null;
  private themeQueryMatch = 0;
  private themeEnableMatch = 0;
  private themeDisableMatch = 0;
  private colorSchemeReportsEnabled = false;
  private inHuman = false;
  private deliverPreserveScroll = false;
  private mouseProtocol = false;
  private mouseHover = false;
  private scrollInputSeq = 0;
  /** One-shot cold presentation intent; owned here, never restarted by the manager. */
  private coldState: 'idle' | 'pending' | 'gated' | 'cancelled' = 'idle';
  private firstPaintCheckFrame: number | null = null;
  private firstPaintChecks = 0;
  private firstPaintStartedAt = 0;
  private lastInitialWriteAt = 0;
  private readonly humanListeners = new Set<
    (bytes: Uint8Array, meta?: { preserveScroll?: boolean }) => void
  >();
  private readonly replyListeners = new Set<(bytes: Uint8Array) => void>();
  private readonly resizeListeners = new Set<(cols: number, rows: number) => void>();
  private readonly virtualTracker = new KittyVirtualTracker();
  private virtualLayer: HTMLDivElement | null = null;
  private readonly virtualCanvases = new Map<string, HTMLCanvasElement>();
  private readonly virtualImageCache = new Map<string, CachedImage>();
  private virtualCacheBytes = 0;
  private virtualRenderScheduled = false;
  private virtualStats: VirtualStats = {
    groups: 0,
    images: 0,
    cells: 0,
    missingImages: [],
    trackedPlacements: 0,
    canvasCount: 0,
    boxes: [],
    scrollback: 0,
    cell: [9, 17],
  };
  private onWheelCapture: ((event: WheelEvent) => void) | null = null;
  private onScroll: (() => void) | null = null;

  constructor({
    fontFamily = '"Cascadia Mono", "Consolas", "Courier New", monospace',
    fontSize = 14,
    theme = DEFAULT_SURFACE_THEME,
  }: { fontFamily?: string; fontSize?: number; theme?: Partial<SurfaceTheme> } = {}) {
    instanceSequence += 1;
    this.instanceId = `ghostty-${Date.now().toString(36)}-${instanceSequence}-${Math.random().toString(36).slice(2, 7)}`;
    this.fontFamily = fontFamily;
    this.fontSize = fontSize;
    this.theme = {
      ...DEFAULT_SURFACE_THEME,
      ...theme,
      palette: normalizePalette(theme.palette ?? DEFAULT_SURFACE_THEME.palette),
    };
    this.element = document.createElement('div');
    this.element.className = 'terminal-surface';
    this.element.dataset.instanceId = this.instanceId;
    this.element.setAttribute('role', 'application');
    this.element.setAttribute('aria-label', 'Terminal');
    this.element.addEventListener('wheel', this.onUserWheel, { passive: true, capture: true });
    this.element.addEventListener('pointerdown', this.onUserPointerDown, true);
  }

  private readonly onUserWheel = (): void => {
    this.scrollInputSeq += 1;
    this.cancelColdGate();
  };

  private readonly onUserPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.wt) return;
    const element = internalWTerm(this.wt).element;
    // A press past the content box is a scrollbar drag, which also owns the viewport.
    if (event.target === element && event.offsetX > element.clientWidth) {
      this.scrollInputSeq += 1;
      this.cancelColdGate();
    }
  };

  /** A real viewport takeover wins over the cold gate; reveal without repinning or scrolling. */
  private cancelColdGate(): void {
    this.coldState = 'cancelled';
    if (this.firstPaintCheckFrame !== null) cancelAnimationFrame(this.firstPaintCheckFrame);
    this.firstPaintCheckFrame = null;
    this.element.style.opacity = '';
  }

  /**
   * A cold surface has no reading position yet: the first content-bearing frame must commit
   * at the live end with history above it, not at the top of replayed history. WTerm already
   * applies follow-end and the bottom offset inside one render frame; this only keeps its
   * pin true until genuine viewport input takes over.
   */
  beginInitialLive(): void {
    if (this.disposed || !this.wt) return;
    if (this.coldState !== 'idle') return;
    this.coldState = 'pending';
    this.keepInitialLive();
  }

  /**
   * The pinned renderer commits scrollback and the live text layer in separate passes, so an
   * intermediate frame can show stale live rows. Keep cold content hidden (an empty pane is
   * the loading state) until a frame commits the live end with the DOM screen matching the
   * core; warm surfaces are never gated.
   */
  armColdFirstPaint(): void {
    if (this.disposed || this.coldState !== 'pending') return;
    this.coldState = 'gated';
    this.firstPaintChecks = 0;
    this.firstPaintStartedAt = this.lastInitialWriteAt = performance.now();
    this.element.style.opacity = '0';
    this.scheduleFirstPaintCheck();
  }

  private scheduleFirstPaintCheck(): void {
    if (this.coldState !== 'gated' || this.firstPaintCheckFrame !== null || this.disposed) return;
    this.firstPaintCheckFrame = requestAnimationFrame(() => {
      this.firstPaintCheckFrame = null;
      this.checkColdFirstPaint();
    });
  }

  private checkColdFirstPaint(): void {
    if (this.coldState !== 'gated' || this.disposed) return;
    if (!this.wt || !this.core) {
      this.revealColdFirstPaint();
      return;
    }
    const internal = internalWTerm(this.wt);
    const element = internal.element;
    const atBottom = element.scrollHeight - element.clientHeight - element.scrollTop < 5;
    const liveRows = this.element.querySelectorAll('.term-row:not(.term-scrollback-row)');
    const liveFirst = liveRows.length ? (liveRows[0]?.textContent ?? '').replace(/\s+$/, '') : '';
    const liveLast = liveRows.length
      ? (liveRows[liveRows.length - 1]?.textContent ?? '').replace(/\s+$/, '')
      : '';
    const coreRows = this.core.getRows();
    const coreFirst = this.coreRowText(0);
    const coreLast = this.coreRowText(coreRows - 1);
    const viewport = element.getBoundingClientRect();
    const allRows = this.element.querySelectorAll('.term-row');
    let lastVisibleRow: Element | null = null;
    for (let index = allRows.length - 1; index >= 0; index -= 1) {
      const row = allRows[index];
      if (!row) continue;
      const bounds = row.getBoundingClientRect();
      if (bounds.height > 0 && bounds.bottom > viewport.top + 2 && bounds.top < viewport.bottom - 2) {
        lastVisibleRow = row;
        break;
      }
    }
    const lastScreenRow = liveRows.length ? liveRows[liveRows.length - 1] : null;
    const screenAtBottom = lastScreenRow !== null && lastVisibleRow === lastScreenRow;
    this.firstPaintChecks += 1;
    // Presentation readiness only: the committed viewport is the live end and its screen
    // occupies the bottom with core-matching edge rows. This is not proof the replay is
    // complete; later chunks advance the live viewport normally.
    const committed = atBottom && screenAtBottom && liveFirst === coreFirst && liveLast === coreLast;
    const now = performance.now();
    // An attach snapshot shares the byte stream with live output and can span
    // multiple remote network turns. Batch short startup gaps, but bound the
    // wait so continuous output cannot prevent presenting a committed screen.
    const initialBurstReady = now - this.lastInitialWriteAt >= 100 || now - this.firstPaintStartedAt >= 250;
    if ((committed && initialBurstReady) || (atBottom && this.firstPaintChecks >= 120)) {
      this.revealColdFirstPaint();
      return;
    }
    this.scheduleFirstPaintCheck();
  }

  private revealColdFirstPaint(): void {
    this.coldState = 'cancelled';
    if (this.firstPaintCheckFrame !== null) cancelAnimationFrame(this.firstPaintCheckFrame);
    this.firstPaintCheckFrame = null;
    this.element.style.opacity = '';
  }

  private coreRowText(row: number): string {
    const core = this.core;
    if (!core) return '';
    const cols = core.getCols ? core.getCols() : this.cols;
    let text = '';
    for (let col = 0; col < cols; col += 1) {
      const cell = core.getCell(row, col);
      if (!cell || cell.width === 0) continue;
      text += cell.chars || (cell.char > 0 ? String.fromCodePoint(cell.char) : ' ');
    }
    return text.replace(/\s+$/, '');
  }

  private keepInitialLive(): void {
    if ((this.coldState !== 'pending' && this.coldState !== 'gated') || !this.wt) return;
    const internal = internalWTerm(this.wt);
    internal._pinnedToBottom = true;
    internal._shouldScrollToBottom = true;
    internal._pendingResizeScrollTop = null;
  }

  mount(container: HTMLElement): this {
    if (this.disposed) throw new TerminalSurfaceError('surface disposed');
    if (!(container instanceof HTMLElement))
      throw new TerminalSurfaceError('terminal container must be an HTMLElement');
    if (this.element.parentElement !== container) container.appendChild(this.element);
    return this;
  }

  reparent(container: HTMLElement): this {
    return this.mount(container);
  }

  async init({ cols, rows }: SurfaceInitOptions): Promise<this> {
    if (this.disposed) throw new TerminalSurfaceError('surface disposed');
    if (this.initialized) throw new TerminalSurfaceError('surface already initialized');
    if (!this.element.parentElement) throw new TerminalSurfaceError('mount surface before init');
    assertInteger(cols, 'cols');
    assertInteger(rows, 'rows');
    this.cols = cols;
    this.rows = rows;
    this.element.style.setProperty('--term-font-family', this.fontFamily);
    this.element.style.setProperty('--term-font-size', `${this.fontSize}px`);
    this.element.style.setProperty('--term-row-height', `${Math.round(this.fontSize * 1.25)}px`);
    this.element.style.setProperty('--term-line-height', '1.25');
    this.element.style.padding = '0';
    this.element.style.borderRadius = '0';
    this.element.style.boxShadow = 'none';
    this.applyThemeStyles();

    const initialColors = this.themeColors();
    const toHex = (color: number) => '#' + color.toString(16).padStart(6, '0');
    this.core = await GhosttyCore.load({
      wasmPath: new URL('./ghostty-vt.wasm', window.location.href).href,
      scrollbackLines: 2000,
      foregroundColor: toHex(initialColors.foreground),
      backgroundColor: toHex(initialColors.background),
      imageStorageLimit: 32 * 1024 * 1024,
    });
    this.wt = new WTerm(this.element, {
      core: this.core,
      cols,
      rows,
      autoResize: false,
      scrollbackLines: 2000,
      maxImageWidth: 2000,
      maxImageHeight: 2000,
      debug: false,
      onData: (data: string) => {
        if (this.disposed) return;
        if (this.inHuman) this.emitHuman(data, { preserveScroll: this.deliverPreserveScroll || this.mouseHover });
        else this.emitReply(data);
      },
      onBinary: (data: Uint8Array) => {
        if (!this.disposed) this.emitHuman(data, { preserveScroll: this.mouseHover });
      },
      onResize: (c: number, r: number) => {
        this.cols = c;
        this.rows = r;
        this.emitResize(c, r);
      },
      onClipboardWrite: (text: string) => {
        this.clipboardSink?.(text);
      },
    });

    const internal = internalWTerm(this.wt);
    const originalDeliver = internal._deliverInput;
    if (typeof originalDeliver !== 'function') {
      try {
        this.wt.destroy();
      } catch {}
      try {
        this.core.dispose();
      } catch {}
      this.wt = null;
      this.core = null;
      throw new TerminalSurfaceError('pinned WTerm _deliverInput hook is unavailable');
    }
    internal._deliverInput = (data: string, preserveScroll?: boolean) => {
      if (data === FOCUS_REPORT_IN || data === FOCUS_REPORT_OUT) {
        // Focus reports are protocol traffic, not typing. herdr-core owns them through the
        // stream's FOCUS frame (already sent by the manager); WTerm's own report would be a
        // duplicate and its delivery would move the reading position.
        return;
      }
      this.inHuman = true;
      this.deliverPreserveScroll = preserveScroll === true;
      try {
        // Typed or pasted input is an intentional return to live. A pending remount restore
        // must not pull the viewport back into history afterwards.
        if (!this.deliverPreserveScroll && !this.mouseProtocol) {
          this.scrollInputSeq += 1;
          this.cancelColdGate();
        }
        // Mouse reporting is protocol traffic too. Deliver it without WTerm's follow-end
        // pin, so a click in history reaches the child without snapping the viewport.
        return originalDeliver.call(this.wt, data, this.deliverPreserveScroll || this.mouseProtocol);
      } finally {
        this.inHuman = false;
        this.deliverPreserveScroll = false;
      }
    };

    await this.wt.init();
    const renderer = internal.renderer;
    const buildRowContent = renderer._buildRowContent.bind(renderer);
    renderer._buildRowContent = (row, getCell, lineLength, cursorCol, rowIndex) => {
      const cols = renderer.cols;
      let edge: CellData | undefined;
      buildRowContent(
        row,
        (col) => {
          const cell = getCell(col);
          if (col + (cell.width ?? 1) === cols) edge = cell;
          return cell;
        },
        lineLength,
        cursorCol,
        rowIndex,
      );
      // WTerm fills uniform rows, but mixed backgrounds can live on the cell
      // canvas, which stops at the last column. Paint only the spare pixels.
      // Clear the image on reused rows, including short history lines.
      if (!row.style.backgroundColor) {
        const image = lineLength >= cols && edge ? edgeBackground(edge, cols) : '';
        if (image || row.style.backgroundImage) row.style.backgroundImage = image;
      }
    };
    // WTerm normally measures actual scroll range only for image flow. Text replay
    // and reflow can also change the DOM range after its row-based estimate. Resolve
    // follow-end from the committed layout, before WTerm's scroll phase in this frame.
    const measureRenderScroll = internal._measureRenderScroll.bind(internal);
    internal._measureRenderScroll = (frame) => {
      if (frame.followOutput) {
        frame.maxScrollTop = Math.max(0, internal.element.scrollHeight - frame.clientHeight);
      } else {
        measureRenderScroll(frame);
      }
    };
    this.installMouseBoundary();
    try {
      this.wt.setThemeColors(this.themeColors());
    } catch {}
    if (Number.isInteger(this.wt.cols)) this.cols = this.wt.cols;
    if (Number.isInteger(this.wt.rows)) this.rows = this.wt.rows;
    this.setupVirtualLayer();
    this.initialized = true;
    await nextFrames(2);
    return validateSurface(this) as this;
  }

  /**
   * WTerm's scroll-to-bottom also fires on mouse protocol delivery (including the legacy
   * binary path). Suppress it only while a mouse event is being delivered to the child.
   */
  private installMouseBoundary(): void {
    const input = this.wt ? internalWTerm(this.wt).input : null;
    if (!this.wt || !input || typeof input.handleMouse !== 'function') return;
    const internal = internalWTerm(this.wt);
    const original = input.handleMouse.bind(input);
    input.handleMouse = (event: MouseEvent, kind: string) => {
      this.mouseProtocol = true;
      // DECSET 1003 sends passive motion after a drag. Like key-up reports,
      // it must reach the child without clearing selection or cancelling copy.
      this.mouseHover = kind === 'move' && event.buttons === 0;
      const scrollToBottom = internal._scrollToBottom;
      internal._scrollToBottom = () => {};
      try {
        return original(event, kind);
      } finally {
        if (scrollToBottom) internal._scrollToBottom = scrollToBottom;
        else delete internal._scrollToBottom;
        this.mouseHover = false;
        this.mouseProtocol = false;
      }
    };
  }

  private applyThemeStyles(): void {
    this.element.style.background = this.theme.background;
    this.element.style.setProperty(
      '--term-selection-bg',
      this.theme.selectionBg ||
        `color-mix(in srgb, ${this.theme.cursor || this.theme.foreground} 32%, transparent)`,
    );
    this.element.style.setProperty(
      '--plug-scrollbar',
      `color-mix(in srgb, ${this.theme.foreground} 26%, transparent)`,
    );
    this.element.style.setProperty(
      '--plug-scrollbar-hover',
      `color-mix(in srgb, ${this.theme.foreground} 46%, transparent)`,
    );
  }

  private themeColors() {
    const palette = normalizePalette(this.theme.palette);
    return {
      foreground: themeColorInt(this.theme.foreground, 0xe6edf3),
      background: themeColorInt(this.theme.background, 0x0b0f14),
      cursor: themeColorInt(this.theme.cursor, 0x58a6ff),
      palette: palette.map((color, index) =>
        themeColorInt(color, themeColorInt(DEFAULT_SURFACE_PALETTE[index], 0)),
      ),
    };
  }

  setTheme(theme: Partial<SurfaceTheme>): void {
    if (this.disposed) return;
    this.theme = {
      ...this.theme,
      ...theme,
      palette: normalizePalette(theme.palette ?? this.theme.palette),
    };
    this.applyThemeStyles();
    if (this.wt && this.initialized) {
      try {
        this.wt.setThemeColors(this.themeColors());
      } catch {}
      if (!this.colorSchemeReportsEnabled && (this.wt.bridge?.usingAltScreen?.() ?? false)) {
        // A full-screen TUI that queried support before this build may still be
        // running without mode 2031 enabled. Send the color-scheme report directly
        // so it repaints now instead of requiring an agent restart. Main-screen
        // shells are skipped so the report cannot leak into a command line.
        const bg = themeColorInt(this.theme.background, 0x0b0f14);
        const r = (bg >> 16) & 0xff;
        const g = (bg >> 8) & 0xff;
        const b = bg & 0xff;
        const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
        const report = `\x1b[?997;${dark ? 1 : 2}n`;
        window.setTimeout(() => {
          if (!this.disposed) this.emitReply(report);
        }, 16);
      }
      this.scheduleVirtualRender();
    }
  }

  private ensureVirtualLayer(): HTMLDivElement | null {
    const grid = this.element.querySelector('.term-grid');
    if (!grid) return null;
    if (!this.virtualLayer) {
      const layer = document.createElement('div');
      layer.className = 'term-virtual-placeholders';
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:visible;z-index:4;';
      this.virtualLayer = layer;
    }
    if (this.virtualLayer.parentElement !== grid) grid.appendChild(this.virtualLayer);
    return this.virtualLayer;
  }

  private setupVirtualLayer(): void {
    const layer = this.ensureVirtualLayer();
    if (!layer) return;
    const el = this.wt?.element || this.element;
    this.onScroll = () => this.scheduleVirtualRender();
    el.addEventListener('scroll', this.onScroll, { passive: true });
    this.onWheelCapture = (event: WheelEvent) => {
      const core = this.core;
      const tracking = core?.mouseTracking ? core.mouseTracking() : 0;
      if (tracking === 0) {
        const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        const internal = this.wt ? internalWTerm(this.wt) : null;
        const rowHeight = internal?._rowHeight || 18;
        const scale = event.deltaMode === 1 ? rowHeight : event.deltaMode === 2 ? el.clientHeight : 1;
        if (delta !== 0) {
          el.scrollTop += delta * scale;
          event.preventDefault();
          event.stopPropagation();
          this.scheduleVirtualRender();
        }
      }
    };
    el.addEventListener('wheel', this.onWheelCapture, { passive: false, capture: true });
  }

  private scheduleVirtualRender(): void {
    if (this.virtualRenderScheduled) return;
    this.virtualRenderScheduled = true;
    requestAnimationFrame(() => {
      this.virtualRenderScheduled = false;
      try {
        this.renderVirtualPlaceholders();
      } catch (e) {
        this.lastVirtualError = e instanceof Error ? e.stack || e.message : String(e);
      }
    });
  }

  private imageCanvas(imageId: number): CachedImage | null {
    const core = this.core;
    if (!core) return null;
    const state = core.getGraphicsState ? core.getGraphicsState() : null;
    if (!state) return null;
    let descriptor: { imageId: number; version: number; width: number; height: number } | null = null;
    for (const img of state.images) {
      if (img.imageId === imageId && (!descriptor || img.version > descriptor.version)) descriptor = img;
    }
    if (!descriptor) return null;
    const key = `${descriptor.imageId}:${descriptor.version}`;
    const cached = this.virtualImageCache.get(key);
    if (cached) return cached;
    const data = core.getGraphicsImage(descriptor.imageId, descriptor.version);
    if (!data || !data.rgba || !data.width || !data.height) return null;
    const canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const rgba = new Uint8ClampedArray(data.rgba.length);
    rgba.set(data.rgba);
    ctx.putImageData(new ImageData(rgba, data.width, data.height), 0, 0);
    const bytes = data.width * data.height * 4;
    if (this.virtualCacheBytes + bytes > GRAPHICS_CANVAS_BUDGET) {
      const first = this.virtualImageCache.keys().next().value;
      if (first) {
        const old = this.virtualImageCache.get(first);
        if (old) {
          this.virtualImageCache.delete(first);
          this.virtualCacheBytes -= old.bytes;
        }
      }
    }
    const entry: CachedImage = { canvas, bytes, descriptor };
    this.virtualImageCache.set(key, entry);
    this.virtualCacheBytes += bytes;
    return entry;
  }

  private renderVirtualPlaceholders(): void {
    const core = this.core;
    const layer = this.ensureVirtualLayer();
    if (!layer || !core) return;
    const rows = core.getRows();
    const cols = core.getCols();
    const [charW, rowH] = this.getCellSize();
    const scrollback = core.getScrollbackCount ? core.getScrollbackCount() : 0;
    const grid = this.element.querySelector('.term-grid');
    if (!grid) return;
    const wanted = new Set<string>();
    const groups = new Map<string, VirtualGroup>();
    let placeholderCells = 0;
    const totalRows = scrollback + rows;
    for (let retainedRow = 0; retainedRow < totalRows; retainedRow++) {
      let prev: PrevPlaceholder | null = null;
      for (let col = 0; col < cols; col++) {
        let cell: CellData | null;
        if (retainedRow < scrollback) {
          const offset = scrollback - 1 - retainedRow;
          cell = core.getScrollbackCell ? core.getScrollbackCell(offset, col) : null;
        } else {
          cell = core.getCell(retainedRow - scrollback, col);
        }
        if (!cell) {
          prev = null;
          continue;
        }
        let cps: number[] | null = null;
        const placeholderChar = String.fromCodePoint(PLACEHOLDER);
        if (cell.char === PLACEHOLDER || (cell.chars && cell.chars.includes(placeholderChar))) {
          const text =
            cell.chars && cell.chars.includes(placeholderChar) ? cell.chars : String.fromCodePoint(cell.char);
          cps = [];
          for (const ch of text) cps.push(ch.codePointAt(0) ?? 0);
        }
        if (!cps) {
          prev = null;
          continue;
        }
        const baseAt = cps.indexOf(PLACEHOLDER);
        if (baseAt < 0) {
          prev = null;
          continue;
        }
        const marks: number[] = [];
        for (let i = baseAt + 1; i < cps.length; i++) {
          const idx = DIACRITIC_INDEX.get(cps[i] ?? 0);
          if (idx !== undefined) marks.push(idx);
        }
        const fg = (cell.fgRgb ?? 0) & 0xffffff;
        const underline = (cell.underlineRgb ?? 0) & 0xffffff;
        let rowIdx: number;
        let colIdx: number;
        let msb: number;
        if (marks.length >= 3) {
          [rowIdx, colIdx, msb] = [marks[0] ?? 0, marks[1] ?? 0, marks[2] ?? 0];
        } else if (marks.length === 2) {
          rowIdx = marks[0] ?? 0;
          colIdx = marks[1] ?? 0;
          msb =
            prev &&
            prev.fg === fg &&
            prev.underline === underline &&
            prev.row === rowIdx &&
            prev.col + 1 === colIdx
              ? prev.msb
              : 0;
        } else if (marks.length === 1) {
          rowIdx = marks[0] ?? 0;
          if (prev && prev.fg === fg && prev.underline === underline && prev.row === rowIdx) {
            colIdx = prev.col + 1;
            msb = prev.msb;
          } else {
            colIdx = 0;
            msb = 0;
          }
        } else if (prev && prev.fg === fg && prev.underline === underline) {
          rowIdx = prev.row;
          colIdx = prev.col + 1;
          msb = prev.msb;
        } else {
          rowIdx = 0;
          colIdx = 0;
          msb = 0;
        }
        prev = { row: rowIdx, col: colIdx, msb, fg, underline };
        if (fg === 0) continue;
        const imageId = fg | (msb << 24);
        const placementId = underline;
        const key = `${imageId}:${placementId}`;
        const originRow = retainedRow - rowIdx;
        const originCol = col - colIdx;
        let group = groups.get(key);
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
    const missingImages: string[] = [];
    const imageCounts = new Set<string>();
    for (const [key, group] of groups) {
      const placement: Partial<VirtualPlacement> =
        this.virtualTracker.get(group.imageId, group.placementId) || {};
      const columns = placement.columns || group.maxCol + 1;
      const rowsCount = placement.rows || group.maxRow + 1;
      if (!columns || !rowsCount) continue;
      const source = this.imageCanvas(group.imageId);
      if (!source) {
        missingImages.push(key);
        continue;
      }
      wanted.add(key);
      imageCounts.add(`${group.imageId}:${source.descriptor.version}`);
      let canvas = this.virtualCanvases.get(key);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'term-virtual-image';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = 'position:absolute;display:block;pointer-events:none;user-select:none;';
        layer.appendChild(canvas);
        this.virtualCanvases.set(key, canvas);
      }
      const imgW = source.descriptor.width;
      const imgH = source.descriptor.height;
      const sx = placement.sourceX || 0;
      const sy = placement.sourceY || 0;
      const sw = placement.sourceWidth || imgW - sx;
      const sh = placement.sourceHeight || imgH - sy;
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
      canvas.style.left = `${group.originCol * charW + (placement.offsetX || 0)}px`;
      canvas.style.top = `${group.originRow * rowH + (placement.offsetY || 0)}px`;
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
    for (const key of [...this.virtualImageCache.keys()]) {
      if (!imageCounts.has(key)) {
        const old = this.virtualImageCache.get(key);
        if (old) this.virtualCacheBytes -= old.bytes;
        this.virtualImageCache.delete(key);
      }
    }
    this.virtualStats = {
      groups: groups.size,
      images: imageCounts.size,
      cells: placeholderCells,
      missingImages,
      trackedPlacements: this.virtualTracker.placements.size,
      canvasCount: this.virtualCanvases.size,
      boxes: [...groups.values()].slice(0, 8).map((g) => ({
        imageId: g.imageId,
        placementId: g.placementId,
        originRow: g.originRow,
        originCol: g.originCol,
        rows: g.maxRow + 1,
        cols: g.maxCol + 1,
      })),
      scrollback,
      cell: [charW, rowH],
    };
  }

  private assertAlive(): void {
    if (this.disposed) throw new TerminalSurfaceError('surface disposed');
    if (!this.initialized || !this.wt) throw new TerminalSurfaceError('surface not initialized');
  }

  async write(bytes: Uint8Array | number[] | ArrayBuffer | string, clipboardSink?: (text: string) => void): Promise<void> {
    this.assertAlive();
    const data = normalizeBytes(bytes);
    if (!data.length) return;
    if (this.coldState === 'gated') this.lastInitialWriteAt = performance.now();
    this.scanColorSchemeQuery(data);
    this.virtualTracker.feed(data);
    this.keepInitialLive();
    // WTerm drains OSC effects synchronously inside write. Never retain a payload for diagnostics.
    this.clipboardSink = clipboardSink;
    try {
      this.wt!.write(data);
    } finally {
      this.clipboardSink = undefined;
    }
    this.scheduleVirtualRender();
  }

  /**
   * libghostty-vt accepts mode 2031 and emits CSI ?997;Nn reports, but this
   * WASM build does not answer the DECRPM capability query `CSI ?2031$p`.
   * OMP and other TUIs only enable color-scheme reports after a DECRPM reply,
   * so without this they never receive the report and keep stale truecolor
   * cells after a light/dark switch. Answer status 2 (reset but recognized).
   */
  private scanColorSchemeQuery(data: Uint8Array): void {
    const query = [0x1b, 0x5b, 0x3f, 0x32, 0x30, 0x33, 0x31, 0x24, 0x70];
    const enable = [0x1b, 0x5b, 0x3f, 0x32, 0x30, 0x33, 0x31, 0x68];
    const disable = [0x1b, 0x5b, 0x3f, 0x32, 0x30, 0x33, 0x31, 0x6c];
    const advance = (pattern: number[], state: number, byte: number): number => {
      if (byte === pattern[state]) return state + 1;
      return byte === pattern[0] ? 1 : 0;
    };
    for (const byte of data) {
      this.themeQueryMatch = advance(query, this.themeQueryMatch, byte);
      if (this.themeQueryMatch === query.length) {
        this.themeQueryMatch = 0;
        this.emitReply('\x1b[?2031;2$y');
      }
      this.themeEnableMatch = advance(enable, this.themeEnableMatch, byte);
      if (this.themeEnableMatch === enable.length) {
        this.themeEnableMatch = 0;
        this.colorSchemeReportsEnabled = true;
      }
      this.themeDisableMatch = advance(disable, this.themeDisableMatch, byte);
      if (this.themeDisableMatch === disable.length) {
        this.themeDisableMatch = 0;
        this.colorSchemeReportsEnabled = false;
      }
    }
  }

  getScrollState(): {
    fromBottom: number;
    atBottom: boolean;
    scrollTop: number;
    scrollHeight: number;
    clientHeight: number;
  } {
    if (this.disposed || !this.wt) {
      return {
        fromBottom: 0,
        atBottom: true,
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 0,
      };
    }
    const internal = internalWTerm(this.wt);
    const el = internal.element;
    const rowHeight = internal._rowHeight || 18;
    const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    const fromBottom = Math.max(0, maxScrollTop - el.scrollTop) / rowHeight;
    return {
      fromBottom,
      atBottom: maxScrollTop - el.scrollTop < 5,
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
  }

  getScrollbackCount(): number {
    try {
      return this.core?.getScrollbackCount ? this.core.getScrollbackCount() : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Track the top visible retained row in the core. Core positions follow scrolling, reflow
   * and eviction, so repeated or blank rows keep their identity and a narrowed wrap does not
   * invalidate the anchor. Returns null at the live end (follow output) or without tracking.
   */
  createScrollAnchor(): SurfaceScrollAnchor | null {
    const core = this.core;
    if (this.disposed || !this.wt || !core || typeof core.trackPosition !== 'function') {
      return null;
    }
    const internal = internalWTerm(this.wt);
    const element = internal.element;
    const rowHeight = internal._rowHeight;
    if (!rowHeight) return null;
    if (element.scrollHeight - element.clientHeight - element.scrollTop < 5) return null;
    const index = Math.max(0, Math.floor(element.scrollTop / rowHeight));
    const tracked = core.trackPosition({ row: index, col: 0 });
    if (!tracked) return null;
    return { index, resolve: () => tracked.resolve(), dispose: () => tracked.dispose() };
  }

  /** Count of user viewport gestures; stale restores must not override a newer one. */
  getScrollInputSeq(): number {
    return this.scrollInputSeq;
  }

  /**
   * Restore a reading position captured while mounted. History evicted meanwhile shifts the
   * retained rows; compensate by that many rows so the same content stays visible, and clamp
   * to the oldest retained history rather than jumping to the live end.
   */
  restoreViewport(viewport: {
    scrollTop: number;
    scrollback: number;
    anchor?: SurfaceScrollAnchor | null;
  }): void {
    if (this.disposed || !this.wt) return;
    const rowHeight = internalWTerm(this.wt)._rowHeight || 18;
    const anchor = viewport.anchor;
    if (anchor) {
      const position = anchor.resolve();
      anchor.dispose();
      // The core reports null when the tracked row was pruned or its screen was replaced.
      if (position) {
        const subRow = Math.min(rowHeight - 1, Math.max(0, viewport.scrollTop - anchor.index * rowHeight));
        this.setScrollTop(Math.max(0, position.row) * rowHeight + subRow);
      } else {
        this.setScrollTop(0);
      }
      return;
    }
    // Core without position tracking: compensate retained rows evicted from the oldest end.
    const evicted = Math.max(0, viewport.scrollback - this.getScrollbackCount());
    this.setScrollTop(Math.max(0, viewport.scrollTop - evicted * rowHeight));
  }

  /** Restore a history viewport measured in rows from the live end. 0 follows output. */
  setScrollFromBottom(rowsFromBottom: number): void {
    if (this.disposed || !this.wt) return;
    const internal = internalWTerm(this.wt);
    const el = internal.element;
    const rowHeight = internal._rowHeight || 18;
    const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    const distance = Number.isFinite(rowsFromBottom) ? Math.max(0, rowsFromBottom) : 0;
    this.applyScrollTop(internal, Math.max(0, maxScrollTop - distance * rowHeight), maxScrollTop);
  }

  scrollToBottom(): void {
    this.setScrollFromBottom(0);
  }

  /** Restore an absolute history-viewport offset captured while the pane was hidden. */
  setScrollTop(scrollTop: number): void {
    if (this.disposed || !this.wt) return;
    const internal = internalWTerm(this.wt);
    const el = internal.element;
    const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    const target = Math.max(0, Math.min(Number.isFinite(scrollTop) ? scrollTop : 0, maxScrollTop));
    this.applyScrollTop(internal, target, maxScrollTop);
  }

  private applyScrollTop(internal: WTermInternal, target: number, maxScrollTop: number): void {
    internal.element.scrollTop = target;
    const actual = internal.element.scrollTop;
    const atBottom = maxScrollTop - actual < 5;
    // WTerm uses the pin for the next write, and ignores its own scroll event.
    if (!atBottom && (this.coldState === 'pending' || this.coldState === 'gated')) {
      this.cancelColdGate();
    }
    internal._pinnedToBottom = atBottom;
    internal._shouldScrollToBottom = atBottom;
    internal._programmaticScrollTop = actual;
    internal._scheduleRender?.();
    this.scheduleVirtualRender();
  }

  resize(cols: number, rows: number): void {
    if (this.disposed || !this.initialized || !this.wt) return;
    assertInteger(cols, 'cols');
    assertInteger(rows, 'rows');
    if (this.cols === cols && this.rows === rows) return;
    this.cols = cols;
    this.rows = rows;
    if (this.wt.cols !== cols || this.wt.rows !== rows) {
      const viewport = this.getScrollState();
      const cold = this.coldState === 'pending' || this.coldState === 'gated';
      this.wt.resize(cols, rows);
      if (cold || viewport.atBottom) {
        // The scroll range still describes the old grid until WTerm renders. Carry
        // live intent into that commit instead of scrolling against stale geometry.
        const internal = internalWTerm(this.wt);
        internal._pinnedToBottom = true;
        internal._shouldScrollToBottom = true;
        internal._pendingResizeScrollTop = null;
      } else {
        this.setScrollFromBottom(viewport.fromBottom);
      }
      this.scheduleVirtualRender();
    }
  }

  focus(): void {
    if (this.disposed || !this.initialized || !this.wt) return;
    try {
      this.wt.focus();
    } catch {
      const input = this.element.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea');
      input?.focus({ preventScroll: true });
    }
  }

  blur(): void {
    if (this.disposed || !this.initialized || !this.wt) return;
    try {
      const input = internalWTerm(this.wt).input;
      if (input && typeof input.blur === 'function') input.blur();
      else if (
        document.activeElement instanceof HTMLElement &&
        this.element.contains(document.activeElement)
      ) {
        document.activeElement.blur();
      }
    } catch {}
  }

  getCellSize(): [number, number] {
    try {
      const internal = this.wt ? internalWTerm(this.wt) : null;
      const cw = internal?._charWidth;
      const ch = internal?._rowHeight;
      if (cw && ch) return [Math.round(cw * 100) / 100, Math.round(ch * 100) / 100];
      const rect = this.element.getBoundingClientRect();
      const cols = this.core ? this.core.getCols() : this.wt ? this.wt.cols : this.cols;
      const rows = this.core ? this.core.getRows() : this.wt ? this.wt.rows : this.rows;
      if (cols && rows) {
        return [Math.round((rect.width / cols) * 100) / 100, Math.round((rect.height / rows) * 100) / 100];
      }
    } catch {}
    return [9, 17];
  }

  getDisplayFacts(): { fg: string; bg: string; cursor: string; cell: [number, number] } {
    const cell = this.getCellSize();
    return {
      fg: this.theme.foreground,
      bg: this.theme.background,
      cursor: this.theme.cursor,
      cell: [Math.round(cell[0]), Math.round(cell[1])],
    };
  }

  getGridOrigin(): { x: number; y: number; width: number; height: number } {
    const grid = this.element.querySelector('.term-grid');
    const rect = grid ? grid.getBoundingClientRect() : this.element.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }

  getState(): Record<string, unknown> {
    if (this.disposed) {
      return {
        engine: this.name,
        instanceId: this.instanceId,
        disposed: true,
        initialized: false,
        cols: this.cols,
        rows: this.rows,
        text: [],
        joinedText: '',
        cursor: null,
        cell: this.getCellSize(),
        displayFacts: this.getDisplayFacts(),
        elementParent: this.element.parentElement ? this.element.parentElement.id : null,
      };
    }
    const core: TerminalCore | null = this.core;
    const cols = core ? core.getCols() : this.cols;
    const rows = core ? core.getRows() : this.rows;
    let lines: string[] = [];
    try {
      for (let y = 0; y < rows; y++) {
        let s = '';
        for (let x = 0; x < cols; x++) {
          const cell = core?.getCell(y, x);
          if (!cell) {
            s += ' ';
            continue;
          }
          if (cell.width === 0) continue;
          const cp = cell.char;
          s += cell.chars || (cp > 0 ? String.fromCodePoint(cp) : ' ');
        }
        lines.push(s.replace(/\s+$/, ''));
      }
    } catch (e) {
      lines = [`<cell read error: ${e instanceof Error ? e.message : String(e)}>`];
    }
    const rawCursor = core && core.getCursor ? core.getCursor() : null;
    const cursor = rawCursor
      ? {
          x: rawCursor.col,
          y: rawCursor.row,
          visible: rawCursor.visible,
          shape: rawCursor.shape,
          blinking: rawCursor.blinking,
        }
      : null;
    const elementRect = this.element.getBoundingClientRect();
    const rect = this.getGridOrigin();
    const wtEl: HTMLElement | null = this.wt ? internalWTerm(this.wt).element : null;
    return {
      engine: this.name,
      version: this.version,
      instanceId: this.instanceId,
      disposed: false,
      initialized: this.initialized,
      cols,
      rows,
      cursor,
      text: lines,
      joinedText: lines.join('\n'),
      cell: this.getCellSize(),
      displayFacts: this.getDisplayFacts(),
      gridOrigin: rect,
      hostRect: {
        x: elementRect.left,
        y: elementRect.top,
        width: elementRect.width,
        height: elementRect.height,
      },
      elementParent: this.element.parentElement ? this.element.parentElement.id : null,
      activeElementInside: !!(document.activeElement && this.element.contains(document.activeElement)),
      graphics: core && core.getGraphicsState ? core.getGraphicsState() : null,
      resourceState: core && core.getResourceState ? core.getResourceState() : null,
      mouseTracking: core && core.mouseTracking ? core.mouseTracking() : null,
      mouseEncoding: core && core.mouseEncoding ? core.mouseEncoding() : null,
      bracketedPaste: core && core.bracketedPaste ? core.bracketedPaste() : null,
      usingAltScreen: core && core.usingAltScreen ? core.usingAltScreen() : null,
      scrollbackCount: core && core.getScrollbackCount ? core.getScrollbackCount() : null,
      domScroll: wtEl
        ? {
            scrollHeight: wtEl.scrollHeight,
            clientHeight: wtEl.clientHeight,
            scrollTop: wtEl.scrollTop,
            className: wtEl.className,
          }
        : null,
      domVisibleText: [...this.element.querySelectorAll('.term-grid .term-row')]
        .map((r) => r.textContent || '')
        .join('\n'),
      virtualPlaceholderState: this.virtualStats,
      virtualPlacementElements: this.element.querySelectorAll('.term-virtual-image').length,
      lastVirtualError: this.lastVirtualError,
      selectedText: this.getSelectedText(),
      imageElementCount: this.element.querySelectorAll('.term-image').length,
      canvasCount: this.element.querySelectorAll('canvas').length,
      placeholderGlyphCount: (lines.join('').match(/\u{10EEEE}/gu) || []).length,
    };
  }

  private emitHuman(
    data: Uint8Array | number[] | ArrayBuffer | string,
    meta?: { preserveScroll?: boolean },
  ): void {
    const bytes = normalizeBytes(data);
    for (const cb of this.humanListeners) {
      try {
        cb(bytes, meta);
      } catch (e) {
        console.error('human listener failed', e);
      }
    }
  }

  private emitReply(data: Uint8Array | number[] | ArrayBuffer | string): void {
    const bytes = normalizeBytes(data);
    for (const cb of this.replyListeners) {
      try {
        cb(bytes);
      } catch (e) {
        console.error('reply listener failed', e);
      }
    }
  }

  private emitResize(cols: number, rows: number): void {
    for (const cb of this.resizeListeners) {
      try {
        cb(cols, rows);
      } catch (e) {
        console.error('resize listener failed', e);
      }
    }
  }

  onHumanInput(callback: (bytes: Uint8Array, meta?: { preserveScroll?: boolean }) => void): () => void {
    this.humanListeners.add(callback);
    return () => this.humanListeners.delete(callback);
  }

  onAutomaticReply(callback: (bytes: Uint8Array) => void): () => void {
    this.replyListeners.add(callback);
    return () => this.replyListeners.delete(callback);
  }

  onResize(callback: (cols: number, rows: number) => void): () => void {
    this.resizeListeners.add(callback);
    return () => this.resizeListeners.delete(callback);
  }

  getSelectionState(): SurfaceSelectionState {
    if (this.disposed || !this.wt) {
      return { owns: false, pending: false, available: false, text: '' };
    }
    const internal = internalWTerm(this.wt);
    const history = internal._historySelection;
    const pending = !!history?.pending;
    const customActive = !!history?.active;
    const doc = this.element.ownerDocument;
    const selection = doc.getSelection();
    let nativeOwned = false;
    if (selection && !selection.isCollapsed && selection.rangeCount === 1) {
      const range = selection.getRangeAt(0);
      nativeOwned = this.element.contains(range.startContainer) && this.element.contains(range.endContainer);
    }
    const owns = pending || customActive || nativeOwned;
    if (!owns) return { owns: false, pending, available: false, text: '' };
    let text: string | null = null;
    if (!pending) {
      try {
        text = this.wt.getSelectionText();
      } catch {
        text = null;
      }
    }
    return {
      owns,
      pending,
      available: text !== null,
      text: text ?? '',
    };
  }

  hasSelection(): boolean {
    return this.getSelectionState().owns;
  }

  selectAll(): Promise<boolean> {
    if (this.disposed || !this.wt) return Promise.resolve(false);
    try {
      return this.wt.selectAll();
    } catch {
      return Promise.resolve(false);
    }
  }

  getMouseTracking(): number {
    try {
      return this.core?.mouseTracking ? this.core.mouseTracking() : 0;
    } catch {
      return 0;
    }
  }

  /** Focus the input and let WTerm process one keyboard event (first key after a blurred selection). */
  focusAndHandleKeyDown(event: KeyboardEvent): boolean {
    if (this.disposed || !this.initialized || !this.wt) return false;
    this.focus();
    const input = internalWTerm(this.wt).input;
    if (typeof input?.handleKeyDown !== 'function') return false;
    try {
      input.handleKeyDown(event);
      return true;
    } catch {
      return false;
    }
  }

  getSelectedText(): string {
    try {
      return this.wt && this.wt.getSelectionText ? this.wt.getSelectionText() || '' : '';
    } catch {
      return '';
    }
  }

  clearSelection(): void {
    try {
      this.wt?.clearSelection();
    } catch {}
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;
    if (this.firstPaintCheckFrame !== null) cancelAnimationFrame(this.firstPaintCheckFrame);
    this.firstPaintCheckFrame = null;
    this.humanListeners.clear();
    this.replyListeners.clear();
    this.resizeListeners.clear();
    try {
      const el = this.wt?.element;
      if (el && this.onWheelCapture) el.removeEventListener('wheel', this.onWheelCapture, true);
      if (el && this.onScroll) el.removeEventListener('scroll', this.onScroll);
    } catch {}
    try {
      this.virtualLayer?.remove();
    } catch {}
    this.virtualLayer = null;
    this.virtualCanvases.clear();
    this.virtualImageCache.clear();
    try {
      this.wt?.destroy();
    } catch {}
    try {
      this.core?.dispose();
    } catch {}
    this.wt = null;
    this.core = null;
    this.element.remove();
  }
}
