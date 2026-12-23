import type { CopyRequest } from '../../shared/automation';
import { cellText, copyQuery, retainedGrid, type TextCore } from './retained-text';
import type { TerminalReadOptions, TerminalText } from '@plug/sdk';
import type { CellData, TerminalCore } from '@wterm/core';
import { WTerm } from '@wterm/dom';
import { GhosttyCore } from '@wterm/ghostty';
import { normalizeBytes, TerminalSurfaceError, validateSurface } from './contract';
import type { StoredVirtualGraphics, StoredVirtualImage } from './graphics-cache';
import { KittyVirtualTracker, type VirtualPlacement } from './kitty-virtual';
import { PLACEHOLDER_DIACRITICS } from './placeholder-diacritics';
import { terminalLinkAt, terminalViewportLink } from './terminal-link';
import { WheelSteps, wheelUnits } from './wheel';
import { Win32Input } from './win32-input';
import { OutputRedraw } from './output-scheduling';

const PLACEHOLDER = 0x10eeee;
const PLACEHOLDER_CHAR = String.fromCodePoint(PLACEHOLDER);
const DIACRITIC_INDEX = new Map<number, number>(PLACEHOLDER_DIACRITICS.map((cp, i) => [cp, i]));
const GRAPHICS_CANVAS_BUDGET = 32 * 1024 * 1024;
const FLAG_DIM = 0x02;
const FLAG_REVERSE = 0x20;
const FLAG_INVISIBLE = 0x40;

// WTerm 0.6.1 uses span opacity for SGR 2 and rejects dim cells from its
// full-row background fill. Ghostty supplies resolved RGB for explicit colors.
// Blend only the displayed ink, leaving the original VT cell untouched.
export function dimCellInk(cell: CellData, defaultInk: (reverse: boolean) => number): CellData {
  if (!(cell.flags & FLAG_DIM)) return cell;
  const reverse = Boolean(cell.flags & FLAG_REVERSE);
  const paper = reverse ? cell.fgRgb : cell.bgRgb;
  if (paper === undefined) return cell;
  const ink = (reverse ? cell.bgRgb : cell.fgRgb) ?? defaultInk(reverse);
  // Average packed RGB channels without carrying between adjacent bytes.
  const blended = (ink & paper) + (((ink ^ paper) & 0xfefefe) >>> 1);
  return { ...cell, flags: cell.flags & ~FLAG_DIM, [reverse ? 'bgRgb' : 'fgRgb']: blended };
}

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

function isKittyPlaceholder(cell: CellData): boolean {
  return cell.char === PLACEHOLDER || cell.chars?.startsWith(PLACEHOLDER_CHAR) === true;
}

export function readTerminalRows(
  core: TextCore,
  historyRows: number,
  offset: number,
  totalRows: number,
  { start, count = 256 }: TerminalReadOptions,
) {
  if (!Number.isSafeInteger(count) || count < 0 || (start !== undefined && (!Number.isSafeInteger(start) || start < 0)))
    throw new TypeError('Expected a nonnegative terminal row range');
  const limit = Math.min(count, 256);
  const first = Math.min(totalRows, start ?? Math.max(0, totalRows - limit));
  const end = Math.min(totalRows, first + limit);
  const grid = retainedGrid(core, historyRows);
  const rows: Array<{ text: string; wrapsToNext: boolean }> = [];
  let characters = 0;
  for (let index = first; index < end; index++) {
    const row = index + offset;
    const lineLength = grid.width(row);
    const wrapsToNext = grid.wraps(row);
    let text = '';
    for (let col = 0; col < lineLength; col++) {
      const cell = grid.cell(row, col);
      if (cell?.width === 0 || cell?.spacerHead) continue;
      text += cellText(cell);
      if (characters + text.length > 256 * 1024) return { start: first, rows, truncated: true };
    }
    if (!wrapsToNext) text = text.replace(/ +$/, '');
    characters += text.length;
    rows.push({ text, wrapsToNext });
  }
  return { start: first, rows, truncated: first > 0 || end < totalRows };
}

type ReadingAnchor = SurfaceScrollAnchor & { replayLines?: string[] };

function captureReplayContext(core: GhosttyCore, anchor: ReadingAnchor) {
  const row = anchor.resolve()?.row;
  const history = core.getScrollbackCount();
  if (!row || core.usingAltScreen()) return;
  // Include enough following text to distinguish repeated continuation rows.
  const lines = anchor.replayLines ?? readTerminalRows(core, history, 0, history + core.getRows(), {
    start: row, count: 12,
  }).rows.map(line => line.text);
  return { row, lines };
}

// A synchronized erase of saved lines (CSI 3 J) can move even a valid
// tracked position to row zero. The final J may arrive in its own chunk.
function beforePossibleReplay(core: GhosttyCore, anchor: ReadingAnchor, data: Uint8Array) {
  if (!data.includes(0x4a)) return;
  const context = captureReplayContext(core, anchor);
  if (!context) return;
  const generation = core.synchronizedOutputGeneration();
  const synchronized = core.synchronizedOutput();
  return () => {
    if (anchor.resolve()?.row || core.usingAltScreen()) return;
    if (!synchronized && !core.synchronizedOutput() && generation === core.synchronizedOutputGeneration()) return;
    return context;
  };
}

// A redraw may replay only a suffix of the conversation. Prefer the old
// index, then the closest matching context. Never relocate on blanks alone.
function findReplayedRow(core: GhosttyCore, row: number, lines: string[]): number | undefined {
  const history = core.getScrollbackCount();
  // Widening a pane can unwrap enough lines to move the reader's
  // paragraph out of scrollback and into the visible terminal grid.
  const total = history + core.getRows();
  const last = total - 1;
  const leading = lines.slice(0, 3);
  if (last < 0 || !leading.some(line => line.trim())) return undefined;
  const cache: string[] = [];
  const lineAt = (index: number) => {
    cache[index] ??= readTerminalRows(core, history, 0, total, { start: index, count: 1 }).rows[0]!.text;
    return cache[index];
  };
  const matches = (start: number, context: string[]) => start + context.length <= total &&
    context.every((text, i) => lineAt(start + i) === text);
  const center = Math.min(row, last);
  let partial: number | undefined;
  for (let delta = 0; delta <= Math.max(center, last - center); delta++) {
    for (const start of delta ? [center - delta, center + delta] : [center]) {
      if (start < 0 || start > last || !matches(start, leading)) continue;
      if (matches(start, lines)) return start;
      partial ??= start;
    }
  }
  // Codex redraws paragraphs with hard breaks at the new width. A tracked
  // continuation may now start inside a row. Keep blank paragraph separators
  // and map the matching text back to its physical row in the new grid.
  const compact = (text: string) => text.replace(/\s+/g, '') || '\n';
  const ends: number[] = [];
  let text = '';
  for (let i = 0; i < total; i++) {
    text += compact(lineAt(i));
    ends.push(text.length);
  }
  const reflowed = (context: string[]) => {
    const needle = context.map(compact).join('');
    let best: number | undefined;
    let candidate = 0;
    for (let pos = text.indexOf(needle); pos >= 0; pos = text.indexOf(needle, pos + 1)) {
      while (ends[candidate]! <= pos) candidate++;
      if (candidate >= total) break;
      if (best === undefined || Math.abs(candidate - row) < Math.abs(best - row)) best = candidate;
    }
    return best;
  };
  // A changed prompt near the live end can invalidate the longer context.
  return reflowed(lines) ?? partial ?? reflowed(leading);
}

export interface SurfaceTheme {
  backgroundOpacity?: number;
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
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}(?:[0-9a-f]{2})?)$/i.exec(text);
  if (hex) {
    const raw = hex[1]!.slice(0, hex[1]!.length <= 4 ? 3 : 6);
    const full =
      raw.length === 3
        ? raw
            .split('')
            .map((c) => c + c)
            .join('')
        : raw;
    return Number.parseInt(full, 16) & 0xffffff;
  }
  const rgb = /^rgba?\(\s*([0-9.]+%?)[,\s]+([0-9.]+%?)[,\s]+([0-9.]+%?)/i.exec(text);
  if (rgb) {
    const channel = (value: string) => {
      const n = value.endsWith('%') ? (Number.parseFloat(value) * 255) / 100 : Number(value);
      return Math.max(0, Math.min(255, Math.round(n)));
    };
    return (channel(rgb[1]!) << 16) | (channel(rgb[2]!) << 8) | channel(rgb[3]!);
  }
  return fallback;
}

export interface SurfaceInitOptions {
  cols: number;
  rows: number;
}

interface WTermRenderFrame {
  followOutput: boolean;
  clientHeight: number;
  maxScrollTop: number;
  scrollTop: number;
  restoreScroll: boolean;
  rowHeight: number;
}

// @wterm/dom keeps a few integration hooks private in its declarations even though the
// proven spike depends on them at runtime. Narrow this interface once at the boundary.
interface WTermInternal {
  renderer: {
    cols: number;
    positionAt(target: Element, x: number, width: number): { row: number; col: number } | null;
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
  _readRender: () => WTermRenderFrame | null;
  _measureRenderScroll: (frame: WTermRenderFrame) => void;
  _finishRender?: () => void;
  _doRender?: () => void;
  _measureCharSize(): unknown;
  _charWidth?: number;
  _rowHeight?: number;
  _shouldScrollToBottom?: boolean;
  _pinnedToBottom?: boolean;
  _programmaticScrollTop?: number | null;
  _pendingResizeScrollTop?: number | null;
  _synchronizedOutputState?: string;
  _historySelection?: { active?: boolean; pending?: boolean };
  input?: {
    blur?: () => void;
    focus?: (options?: { preventScroll?: boolean }) => void;
    handleKeyDown?: (event: KeyboardEvent) => void;
    handleMouse?: (event: MouseEvent, kind: string) => void;
    positionTextarea?: () => void;
  };
  element: HTMLElement;
}

export interface SurfaceScrollAnchor {
  /** Row index from the oldest retained row at capture; diagnostics and fallbacks. */
  readonly index: number;
  /** Pixels into the anchored row, negative when the viewport still shows top padding. */
  readonly offset: number;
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
  blob?: Blob;
}

export interface RetainedVirtualGraphics {
  images: Map<number, CachedImage>;
  placements: VirtualPlacement[];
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
  private contentVersion = 0;
  readonly element: HTMLDivElement;
  fontFamily: string;
  fontSize: number;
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
  private readonly win32Input = new Win32Input();
  private inHuman = false;
  private deliverPreserveScroll = false;
  private mouseProtocol = false;
  private mouseHover = false;
  private wheelCopies = 1;
  private readonly wheelSteps = new WheelSteps();
  private scrollInputSeq = 0;
  /** One-shot cold presentation intent; owned here, never restarted by the manager. */
  private coldState: 'idle' | 'pending' | 'gated' | 'cancelled' = 'idle';
  private firstPaintCheckFrame: number | null = null;
  /** A resize may change the core before synchronized output lets WTerm paint it. */
  private resizeRestore: {
    fromBottom: number;
    trackedTop?: number | null;
    replay?: { row: number; lines: string[] };
  } | null = null;
  /** Keep the same cell even when a wrap continuation moves into the middle of a wider row. */
  private readingAnchor: ReadingAnchor | null = null;
  /** Settled reading position in rows from the live end; null follows output. */
  private readingFromBottom: number | null = null;
  private lastViewportTop = 0;
  private lastViewportHeight = 0;
  /** Scroll position applied programmatically; matching scroll events keep the anchor. */
  private expectedScrollTop: number | null = null;
  private firstPaintStartedAt = 0;
  private lastInitialWriteAt = 0;
  private readonly humanListeners = new Set<
    (bytes: Uint8Array, meta?: { preserveScroll?: boolean }) => void
  >();
  private readonly replyListeners = new Set<(bytes: Uint8Array) => void>();
  private readonly resizeListeners = new Set<(cols: number, rows: number) => void>();
  private readonly onGraphicsChange?: () => void;
  private retainedImages = new Map<number, CachedImage>();
  private readonly virtualTracker = new KittyVirtualTracker(
    (imageId) => {
      if (imageId === null) this.retainedImages.clear();
      else this.retainedImages.delete(imageId);
      this.onGraphicsChange?.();
    },
    () => this.onGraphicsChange?.(),
  );
  private virtualLayer: HTMLDivElement | null = null;
  private readonly virtualCanvases = new Map<string, HTMLCanvasElement>();
  private readonly virtualImageCache = new Map<string, CachedImage>();
  private virtualCacheBytes = 0;
  // U+10EEEE starts with F4 in UTF-8. Keep this sticky across split writes,
  // history and replay, even when placement metadata was omitted.
  private mayHavePlaceholders = false;
  private virtualRenderScheduled = false;
  private renderingPaused = false;
  private writingOutput = false;
  private outputRedraw?: OutputRedraw;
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
  private onWheelCapture: ((event: WheelEvent, selecting?: boolean) => void) | null = null;
  private onScroll: (() => void) | null = null;

  constructor({
    fontFamily = '"Cascadia Mono", "Consolas", "Courier New", monospace',
    fontSize = 14,
    theme = DEFAULT_SURFACE_THEME,
    onGraphicsChange,
  }: {
    fontFamily?: string;
    fontSize?: number;
    theme?: Partial<SurfaceTheme>;
    onGraphicsChange?: () => void;
  } = {}) {
    this.onGraphicsChange = onGraphicsChange;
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

  private isHorizontalPan(event: WheelEvent): boolean {
    const el = this.element;
    return Math.abs(event.deltaX) > Math.abs(event.deltaY) &&
      el.classList.contains('plug-preserved-grid') && el.scrollWidth > el.clientWidth;
  }

  private readonly onUserWheel = (event: WheelEvent): void => {
    if (!this.isHorizontalPan(event)) this.beginUserScroll();
  };

  private beginUserScroll(): void {
    this.scrollInputSeq += 1;
    this.expectedScrollTop = null;
    this.clearResizeAnchor();
    this.cancelColdGate();
  }

  private readonly onUserPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.wt) return;
    const element = internalWTerm(this.wt).element;
    // A press past the content box is a scrollbar drag, which also owns the viewport.
    if (event.target === element && event.offsetX > element.clientWidth) {
      this.beginUserScroll();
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
    if (this.coldState !== 'gated' || this.disposed || this.renderingPaused) return;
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
    // Presentation readiness only: the committed viewport is the live end and its screen
    // occupies the bottom with core-matching edge rows. This is not proof the replay is
    // complete; later chunks advance the live viewport normally.
    const committed = atBottom && screenAtBottom && liveFirst === coreFirst && liveLast === coreLast;
    const now = performance.now();
    // An attach snapshot shares the byte stream with live output and can span
    // multiple remote network turns. Batch short startup gaps, but bound the
    // wait so continuous output cannot prevent presenting a committed screen.
    const initialBurstReady = now - this.lastInitialWriteAt >= 100 || now - this.firstPaintStartedAt >= 250;
    // Never fall back to atBottom alone: a transient stale live-row layer can
    // satisfy scrollTop == max while showing content that no longer matches the core.
    if (committed && initialBurstReady) {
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
      text += isKittyPlaceholder(cell)
        ? ' '
        : cell.chars || (cell.char > 0 ? String.fromCodePoint(cell.char) : ' ');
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
    this.writeFontStyles();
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
    const surfaceWt = this.wt;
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
        const intentionalReturn = !this.deliverPreserveScroll && !this.mouseProtocol;
        // Typed or pasted input is an intentional return to live. A pending remount restore
        // must not pull the viewport back into history afterwards.
        if (intentionalReturn) {
          this.scrollInputSeq += 1;
          this.clearResizeAnchor();
          this.cancelColdGate();
        }
        // Mouse reporting is protocol traffic too. Deliver it without WTerm's follow-end
        // pin, so a click in history reaches the child without snapping the viewport.
        const result = originalDeliver.call(
          this.wt,
          data === '\x1b' ? this.win32Input.escape(this.core!.kittyKeyboardFlags()) : data,
          this.deliverPreserveScroll || this.mouseProtocol,
        );
        if (intentionalReturn) {
          this.readingFromBottom = null;
          this.expectedScrollTop = null;
        }
        return result;
      } finally {
        this.inHuman = false;
        this.deliverPreserveScroll = false;
      }
    };

    // WTerm 0.6.1 unconditionally focuses its input in init(). If another
    // pane owns focus this would blur it before the manager can intervene.
    const wasInert = this.element.inert;
    this.element.inert = true;
    try {
      await this.wt.init();
    } finally {
      this.element.inert = wasInert;
    }
    const renderer = internal.renderer;
    const buildRowContent = renderer._buildRowContent.bind(renderer);
    renderer._buildRowContent = (row, getCell, lineLength, cursorCol, rowIndex) => {
      const cols = renderer.cols;
      let edge: CellData | undefined;
      let defaults: ReturnType<GhosttyCore['getColorOverrides']> | undefined;
      const defaultInk = (reverse: boolean) => {
        defaults ??= this.core?.getColorOverrides() ?? {};
        return reverse
          ? defaults.background ?? themeColorInt(this.theme.background, 0x0b0f14)
          : defaults.foreground ?? themeColorInt(this.theme.foreground, 0xe6edf3);
      };
      // Like herdr, blank the whole placeholder grapheme in the text pass, even
      // when no image covers it. Graphics resolution still reads the original cells.
      buildRowContent(
        row,
        (col) => {
          const cell = dimCellInk(getCell(col), defaultInk);
          if (col + (cell.width ?? 1) === cols) edge = cell;
          return isKittyPlaceholder(cell) ? { ...cell, char: 0x20, chars: ' ' } : cell;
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
    // Only pace frames requested by VT output. Keep WTerm's own scheduling
    // for selection, resizing, scrolling, synchronized output and first paint.
    const schedule = internal._scheduleRender?.bind(internal);
    if (schedule) {
      const redraw = this.outputRedraw = new OutputRedraw(schedule);
      internal._scheduleRender = () => {
        if (this.writingOutput && !this.renderingPaused && this.coldState !== 'gated') redraw.request();
        else schedule();
      };
    }
    const readRender = internal._readRender.bind(internal);
    internal._readRender = () => {
      const frame = readRender();
      const pending = this.resizeRestore;
      // A queued output or scroll render can run before ResizeObserver.
      // A smaller client box alone must not turn live output into history.
      if (frame && !pending && this.readingFromBottom === null &&
          frame.clientHeight !== this.lastViewportHeight) {
        frame.followOutput = true;
        internal._shouldScrollToBottom = true;
      }
      if (!frame || !pending) return frame;
      // Choose the history region before WTerm virtualizes it. Resolve here, not in
      // resize(), because output can still move or evict rows before a held frame paints.
      const replayRow = pending.replay && this.core
        ? findReplayedRow(this.core, pending.replay.row, pending.replay.lines)
        : undefined;
      if (pending.replay && replayRow !== undefined && this.readingAnchor && this.core) {
        // The old tracker points at row zero after CSI 3 J. Rebind even
        // when the new row is too low to put at the top until unzoom.
        const tracked = this.core.trackPosition({ row: replayRow, col: 0 });
        if (tracked) {
          this.readingAnchor.dispose();
          this.readingAnchor = {
            index: replayRow, offset: this.readingAnchor.offset, replayLines: pending.replay.lines,
            resolve: () => tracked.resolve(), dispose: () => tracked.dispose(),
          };
        }
      }
      pending.replay = undefined;
      pending.trackedTop = this.readingAnchor
        ? (this.anchorScrollTop(this.readingAnchor, frame.rowHeight, internal.element, replayRow) ?? 0)
        : null;
      frame.scrollTop = this.resizeScrollTop(pending, frame.maxScrollTop, frame.rowHeight);
      frame.restoreScroll = true;
      frame.followOutput = false;
      return frame;
    };
    // WTerm normally measures actual scroll range only for image flow. Text replay
    // and reflow can also change the DOM range after its row-based estimate. Resolve
    // follow-end from the committed layout, before WTerm's scroll phase in this frame.
    let followFrame = false;
    const measureRenderScroll = internal._measureRenderScroll.bind(internal);
    internal._measureRenderScroll = (frame) => {
      // The hidden input is absolutely positioned at the terminal cursor and counts
      // toward the scroll height. A clear/reflow (for example a TUI `/new`) can shrink
      // the grid below a stale input offset, leaving the measured range taller than the
      // content and the viewport parked past it until a click repositions the input.
      // Re-anchor it to the committed screen before measuring this frame's range.
      this.anchorInput();
      const el = internal.element;
      const pending = this.resizeRestore;
      followFrame = frame.followOutput && !pending;
      if (!frame.followOutput && !pending) {
        measureRenderScroll(frame);
        return;
      }
      frame.maxScrollTop = Math.max(0, el.scrollHeight - frame.clientHeight);
      if (pending) {
        frame.scrollTop = this.resizeScrollTop(pending, frame.maxScrollTop, frame.rowHeight);
      }
    };
    const finishRender = internal._finishRender?.bind(internal);
    if (finishRender) {
      internal._finishRender = () => {
        finishRender();
        if (this.wt !== surfaceWt) return;
        const el = internal.element;
        if (el.clientHeight === 0) return;
        const rowHeight = internal._rowHeight || 18;
        const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
        const pending = this.resizeRestore;
        // Cursor positioning can extend the actual range after the scroll phase.
        // Honor this frame's intent before learning a new anchor from the DOM.
        if (followFrame && !pending && maxScrollTop - el.scrollTop >= 1) {
          el.scrollTop = maxScrollTop;
          internal._programmaticScrollTop = el.scrollTop;
          internal._pinnedToBottom = internal._shouldScrollToBottom = true;
        }
        if (pending?.trackedTop !== undefined) {
          // Finishing the render can reposition the input and change the actual range.
          const desired = this.resizeScrollTop(pending, maxScrollTop, rowHeight);
          if (Math.abs(el.scrollTop - desired) > 0.01) {
            el.scrollTop = desired;
            internal._programmaticScrollTop = el.scrollTop;
          }
          if (
            pending.trackedTop !== null &&
            pending.trackedTop - maxScrollTop >= 1 &&
            this.getScrollbackCount() > 0
          ) {
            // A taller viewport can show the anchor but not put it at the top.
            // Keep the original cell and restore it when the scroll range allows.
            this.lastViewportTop = el.scrollTop;
            this.lastViewportHeight = el.clientHeight;
            internal._pinnedToBottom = false;
            internal._shouldScrollToBottom = false;
            return;
          }
          this.resizeRestore = null;
          internal._pinnedToBottom = maxScrollTop - el.scrollTop < 5;
          internal._shouldScrollToBottom = internal._pinnedToBottom;
        } else if (this.preserveClampedReading(internal, maxScrollTop)) {
          return;
        }
        this.updateReadingPosition(internal, maxScrollTop);
        // Under continuous output the next RAF can already see newer core rows.
        // Check readiness at the commit boundary while both layers still agree.
        if (this.coldState === 'gated' && performance.now() - this.firstPaintStartedAt >= 250) {
          this.checkColdFirstPaint();
        }
      };
    }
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

  private writeFontStyles(): void {
    this.element.style.setProperty('--term-font-family', this.fontFamily);
    this.element.style.setProperty('--term-font-size', `${this.fontSize}px`);
    this.element.style.setProperty('--term-row-height', `${Math.round(this.fontSize * 1.25)}px`);
  }

  setFont(family: string, size: number): void {
    this.fontFamily = family;
    this.fontSize = size;
    this.writeFontStyles();
    this.measureFont();
  }

  measureFont(): void {
    if (this.wt && this.initialized) internalWTerm(this.wt)._measureCharSize();
  }

  private applyThemeStyles(): void {
    const opacity = this.theme.backgroundOpacity ?? 1;
    this.element.style.background = opacity === 1 ? this.theme.background :
      `color-mix(in srgb, ${this.theme.background} ${opacity * 100}%, transparent)`;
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
      // Ghostty handles mode 2031. Alternate-screen apps may treat unsolicited reports as typing.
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
    this.onScroll = () => {
      // A scroll can expose or clamp a stale hidden-input offset; re-anchor before the
      // next paint so the scroll range always ends at real terminal content.
      this.anchorInput();
      this.syncReadingAnchorFromScroll();
      // Virtual canvases live inside the scrolling grid. Pure scrolling moves
      // them with the text without changing any retained placement.
    };
    // Capture sees WTerm's programmatic scroll marker before its own scroll listener
    // clears it; user scrolls (wheel, scrollbar drag, scripted scrollTop) have no marker.
    el.addEventListener('scroll', this.onScroll, { passive: true, capture: true });
    this.onWheelCapture = (event: WheelEvent, selecting = false) => {
      const core = this.core;
      if (!core || !this.wt || event.defaultPrevented || this.isHorizontalPan(event)) return;
      const internal = internalWTerm(this.wt);
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      const local = selecting || (max > 0 && (event.shiftKey || max - el.scrollTop > 5));
      const route = local ? 'history' : core.mouseTracking() ? 'mouse' :
        core.usingAltScreen() ? 'arrows' : 'history';
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (horizontal && route !== 'mouse' && !event.shiftKey) return;
      const delta = horizontal ? event.deltaX : event.deltaY;
      if (!delta) return;
      const [width, height] = this.getCellSize();
      const across = horizontal && route === 'mouse';
      const page = across ? this.cols : this.rows;
      const units = wheelUnits(delta, event.deltaMode, page, across ? width : height,
        navigator.platform.startsWith('Win') ? window.devicePixelRatio : 0);
      const steps = this.wheelSteps.take(units, route, across, event.timeStamp, page);
      // Own the event even while accumulating a fraction. WTerm's bubble
      // listener would otherwise deliver a second, single-step report.
      event.stopImmediatePropagation();
      if (route === 'mouse' && steps) {
        this.wheelCopies = Math.abs(steps);
        try {
          internal.input?.handleMouse?.(event, 'wheel');
        } finally {
          this.wheelCopies = 1;
        }
        return;
      }
      event.preventDefault();
      if (!steps) return;
      if (route === 'arrows') {
        const arrow = (core.cursorKeysApp() ? '\x1bO' : '\x1b[') + (steps < 0 ? 'A' : 'B');
        this.emitHuman(arrow.repeat(Math.abs(steps)), { preserveScroll: true });
        return;
      }
      this.anchorInput();
      this.expectedScrollTop = null;
      el.scrollTop += steps * height;
      this.readingFromBottom = this.anchorFromGap(el.scrollHeight - el.clientHeight, el.scrollTop, height);
      internal._pinnedToBottom = this.readingFromBottom === null;
      internal._shouldScrollToBottom = internal._pinnedToBottom;
    };
    el.addEventListener('wheel', this.onWheelCapture, { passive: false, capture: true });
  }

  /** While selecting, wheel input belongs to this viewport, even over a different child. */
  scrollSelection(event: WheelEvent): void {
    this.onUserWheel(event);
    this.onWheelCapture?.(event, true);
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  /**
   * Rows hidden below the viewport, measured from the live end. Null means the viewport is
   * following the live end. The threshold matches WTerm's own bottom-pin tolerance.
   */
  private anchorFromGap(maxScrollTop: number, scrollTop: number, rowHeight: number): number | null {
    const gap = maxScrollTop - scrollTop;
    if (gap < 5) return null;
    return Math.max(0, gap / rowHeight);
  }

  /** Reject Chromium's selection autoscroll before either scroll listener learns it. */
  preventSelectionScroll(): boolean {
    if (!this.wt || this.disposed || this.resizeRestore) return false;
    const { element, _programmaticScrollTop } = internalWTerm(this.wt);
    if (element.clientHeight !== this.lastViewportHeight || element.scrollTop === this.lastViewportTop ||
        element.scrollTop === _programmaticScrollTop || element.scrollTop === this.expectedScrollTop) return false;
    element.scrollTop = this.lastViewportTop;
    return element.scrollTop === this.lastViewportTop;
  }

  /** Update the persistent anchor only for real, settled scroll changes. */
  private syncReadingAnchorFromScroll(): void {
    if (this.disposed || !this.wt) return;
    const internal = internalWTerm(this.wt);
    const el = internal.element;
    if (el.clientHeight === 0) return;
    const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    // Chromium can clamp the old frame on growth, then deliver that scroll
    // after a shrink but before ResizeObserver. The intermediate top no
    // longer matches either the old pin or the current maximum. Wheel and
    // explicit scroll requests already update readingFromBottom directly.
    if (this.readingFromBottom === null && el.clientHeight !== this.lastViewportHeight) {
      this.scrollToBottom();
      return;
    }
    const expected = this.expectedScrollTop ?? internal._programmaticScrollTop;
    this.expectedScrollTop = null;
    if (expected != null && Math.abs(el.scrollTop - expected) <= 1) return;
    if (Math.abs(el.scrollTop - Math.min(this.lastViewportTop, maxScrollTop)) < 1) {
      this.preserveClampedReading(internal, maxScrollTop);
      return;
    }
    if (this.resizeRestore) {
      // Native scrollbar changes do not necessarily dispatch pointerdown to the page.
      // Cancel the stale resize, but wait for paint to capture a row in the new grid.
      this.scrollInputSeq += 1;
      this.clearResizeAnchor();
      this.lastViewportTop = el.scrollTop;
      this.lastViewportHeight = el.clientHeight;
      this.readingFromBottom = this.anchorFromGap(
        maxScrollTop,
        el.scrollTop,
        internal._rowHeight || 18,
      );
      return;
    }
    this.updateReadingPosition(internal, maxScrollTop);
  }

  private preserveClampedReading(internal: WTermInternal, maxScrollTop?: number): boolean {
    const el = internal.element;
    if (
      this.readingFromBottom === null ||
      !this.readingAnchor ||
      el.clientHeight === this.lastViewportHeight
    ) {
      return false;
    }
    const max = maxScrollTop ?? Math.max(0, el.scrollHeight - el.clientHeight);
    if (this.lastViewportTop - max < 1 || Math.abs(el.scrollTop - max) >= 1) return false;
    // The browser clamped the old grid while the resize was still settling.
    // That does not change which row the user was reading.
    this.resizeRestore ??= { fromBottom: this.readingFromBottom };
    internal._pinnedToBottom = false;
    internal._shouldScrollToBottom = false;
    return true;
  }

  private updateReadingPosition(internal: WTermInternal, maxScrollTop: number): void {
    const el = internal.element;
    this.lastViewportTop = el.scrollTop;
    this.lastViewportHeight = el.clientHeight;
    this.readingFromBottom = this.anchorFromGap(
      maxScrollTop,
      el.scrollTop,
      internal._rowHeight || 18,
    );
    const next =
      this.readingFromBottom === null ? null : this.trackViewportRow(internal, this.readingAnchor);
    if (next !== this.readingAnchor) {
      this.readingAnchor?.dispose();
      this.readingAnchor = next;
    }
  }

  private scheduleVirtualRender(): void {
    if (!this.mayHavePlaceholders || this.virtualRenderScheduled || this.renderingPaused) return;
    this.virtualRenderScheduled = true;
    requestAnimationFrame(() => {
      this.virtualRenderScheduled = false;
      if (this.renderingPaused) return;
      try {
        this.renderVirtualPlaceholders();
      } catch (e) {
        this.lastVirtualError = e instanceof Error ? e.stack || e.message : String(e);
      }
    });
  }

  captureVirtualGraphics(): RetainedVirtualGraphics {
    const images = new Map<number, CachedImage>();
    const placements: VirtualPlacement[] = [];
    const visited = new Set<number>();
    let bytes = 0;
    for (const placement of this.virtualTracker.placements.values()) {
      const { imageId } = placement;
      if (!visited.has(imageId)) {
        visited.add(imageId);
        const image = this.imageCanvas(imageId) ?? this.retainedImages.get(imageId);
        if (image && bytes + image.bytes <= GRAPHICS_CANVAS_BUDGET) {
          images.set(imageId, image);
          bytes += image.bytes;
        }
      }
      if (images.has(imageId)) placements.push(placement);
    }
    return { images, placements };
  }

  restoreVirtualGraphics(graphics: RetainedVirtualGraphics): void {
    this.retainedImages = graphics.images;
    for (const placement of graphics.placements) {
      this.virtualTracker.placements.set(`${placement.imageId}:${placement.placementId}`, placement);
    }
    this.scheduleVirtualRender();
  }

  async capturePersistedGraphics(): Promise<StoredVirtualGraphics> {
    const { images, placements } = this.captureVirtualGraphics();
    const storedImages: StoredVirtualImage[] = [];
    for (const image of images.values()) {
      const { canvas, descriptor } = image;
      if (!image.blob) {
        image.blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('cannot encode Kitty image'));
          }, 'image/png');
        }).catch(() => undefined);
      }
      if (image.blob) storedImages.push({ ...descriptor, blob: image.blob });
    }
    return { images: storedImages, placements };
  }

  async restorePersistedGraphics(stored: StoredVirtualGraphics): Promise<void> {
    const images = new Map<number, CachedImage>();
    for (const item of stored.images) {
      try {
        const bitmap = await createImageBitmap(item.blob);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = item.width;
          canvas.height = item.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.drawImage(bitmap, 0, 0);
          images.set(item.imageId, {
            canvas,
            bytes: item.width * item.height * 4,
            descriptor: {
              imageId: item.imageId,
              version: item.version,
              width: item.width,
              height: item.height,
            },
            blob: item.blob,
          });
        } finally {
          bitmap.close();
        }
      } catch {}
    }
    if (this.disposed) return;
    this.restoreVirtualGraphics({ images, placements: stored.placements });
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
    const entry: CachedImage = { canvas, bytes, descriptor };
    if (bytes > GRAPHICS_CANVAS_BUDGET) return entry;
    for (const [oldKey, old] of this.virtualImageCache) {
      if (this.virtualCacheBytes + bytes <= GRAPHICS_CANVAS_BUDGET) break;
      this.virtualImageCache.delete(oldKey);
      this.virtualCacheBytes -= old.bytes;
    }
    this.virtualImageCache.set(key, entry);
    this.virtualCacheBytes += bytes;
    this.onGraphicsChange?.();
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
        const text = cell.chars;
        if (!isKittyPlaceholder(cell)) {
          prev = null;
          continue;
        }
        const marks: number[] = [];
        if (text?.startsWith(PLACEHOLDER_CHAR)) {
          for (const mark of text.slice(PLACEHOLDER_CHAR.length)) {
            const idx = DIACRITIC_INDEX.get(mark.codePointAt(0)!);
            if (idx !== undefined) marks.push(idx);
          }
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
      const tracked = this.virtualTracker.get(group.imageId, group.placementId);
      const placement: Partial<VirtualPlacement> = tracked ?? {};
      const columns = placement.columns || group.maxCol + 1;
      const rowsCount = placement.rows || group.maxRow + 1;
      if (!columns || !rowsCount) continue;
      // Attach replay can contain the cells but omit the image transmission.
      const source = this.imageCanvas(group.imageId) ?? this.retainedImages.get(group.imageId);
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
    this.win32Input.observe(data);
    this.mayHavePlaceholders ||= data.includes(0xf4);
    this.virtualTracker.feed(data);
    this.keepInitialLive();
    // WTerm drains OSC effects synchronously inside write. Never retain a payload for diagnostics.
    this.clipboardSink = clipboardSink;
    try {
      this.contentVersion++;
      const anchor = this.readingAnchor;
      const detectReplay = anchor && this.core && !this.resizeRestore?.replay
        ? beforePossibleReplay(this.core, anchor, data) : undefined;
      this.writingOutput = true;
      this.wt!.write(data);
      const replay = anchor === this.readingAnchor && detectReplay?.();
      if (replay && this.readingFromBottom !== null) {
        this.resizeRestore ??= { fromBottom: this.readingFromBottom };
        this.resizeRestore.replay = replay;
      }
    } finally {
      this.writingOutput = false;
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
    for (let i = 0; i < data.length; i++) {
      if (!this.themeQueryMatch) {
        i = data.indexOf(0x1b, i);
        if (i < 0) return;
      }
      const byte = data[i]!;
      this.themeQueryMatch = byte === query[this.themeQueryMatch] ? this.themeQueryMatch + 1 : byte === 0x1b ? 1 : 0;
      if (this.themeQueryMatch === query.length) {
        this.themeQueryMatch = 0;
        this.emitReply('\x1b[?2031;2$y');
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

  /** Give the manager an independent position while the viewport is clamped. */
  copyPendingAnchor(): ReadingAnchor | null {
    const anchor = this.readingAnchor;
    if (!this.resizeRestore || !anchor || !this.core) return null;
    const position = anchor.resolve();
    const tracked = position && this.core.trackPosition(position);
    if (!tracked) return null;
    return {
      index: position.row,
      offset: anchor.offset,
      replayLines: anchor.replayLines,
      resolve: () => tracked.resolve(),
      dispose: () => tracked.dispose(),
    };
  }

  /**
   * Track the top visible retained row in the core. Core positions follow scrolling, reflow
   * and eviction, so repeated or blank rows keep their identity and a narrowed wrap does not
   * invalidate the anchor. Returns null at the live end (follow output) or without tracking.
   */
  createScrollAnchor(): ReadingAnchor | null {
    if (this.disposed || !this.wt) return null;
    const internal = internalWTerm(this.wt);
    const el = internal.element;
    if (el.scrollHeight - el.clientHeight - el.scrollTop < 5) return null;
    const anchor = this.trackViewportRow(internal);
    // Zoom remounts the split tree. Keep the original continuation text
    // even when it now starts in the middle of a wider row.
    if (anchor && this.readingAnchor?.resolve()?.row === anchor.index) {
      anchor.replayLines = this.readingAnchor.replayLines;
    }
    return anchor;
  }

  private trackViewportRow(
    internal: WTermInternal,
    reuse: SurfaceScrollAnchor | null = null,
  ): ReadingAnchor | null {
    const core = this.core;
    const { element, _rowHeight: rowHeight } = internal;
    if (!core || !rowHeight) return null;
    const paddingTop = parseFloat(getComputedStyle(element).paddingTop) || 0;
    const relative = element.scrollTop - paddingTop;
    const index = Math.floor(Math.max(0, relative) / rowHeight);
    const offset = relative - index * rowHeight;
    if (reuse && Math.abs(offset - reuse.offset) < 1 && reuse.resolve()?.row === index) return reuse;
    const tracked = core.trackPosition({ row: index, col: 0 });
    if (!tracked) return null;
    return { index, offset, resolve: () => tracked.resolve(), dispose: () => tracked.dispose() };
  }

  /** Count of user viewport gestures; stale restores must not override a newer one. */
  getScrollInputSeq(): number {
    return this.scrollInputSeq;
  }

  /** Keep parsing hidden output, including terminal replies and retained images. */
  setRenderingPaused(paused: boolean): void {
    this.renderingPaused = paused;
    if (paused) this.outputRedraw?.cancel();
    this.wt?.setRenderingPaused(paused);
    if (!paused) {
      this.scheduleVirtualRender();
      this.scheduleFirstPaintCheck();
    }
  }

  /** Commit virtualized rows at the restored position before the pane appears. */
  paintRemount(): void {
    if (this.wt && !this.disposed) internalWTerm(this.wt)._doRender?.();
  }

  /** Whether the settled viewport is reading retained history instead of following live output. */
  isReadingHistory(): boolean {
    return this.readingFromBottom !== null;
  }

  /**
   * Restore a reading position captured while mounted. History evicted meanwhile shifts the
   * retained rows; compensate by that many rows so the same content stays visible, and clamp
   * to the oldest retained history rather than jumping to the live end.
   */
  restoreViewport(viewport: {
    scrollTop: number;
    scrollback: number;
    anchor?: ReadingAnchor | null;
  }): void {
    if (this.disposed || !this.wt) return;
    const internal = internalWTerm(this.wt);
    const rowHeight = internal._rowHeight || 18;
    const anchor = viewport.anchor;
    if (anchor) {
      const top = this.anchorScrollTop(anchor, rowHeight, internal.element);
      if (top !== null && top > internal.element.scrollHeight - internal.element.clientHeight &&
          this.getScrollbackCount() > 0) {
        this.clearResizeAnchor();
        this.readingAnchor = anchor;
        this.readingFromBottom = 0;
        this.resizeRestore = { fromBottom: 0 };
        internal._pinnedToBottom = internal._shouldScrollToBottom = false;
        internal._scheduleRender?.();
        return;
      }
      anchor.dispose();
      // The core reports null when the tracked row was pruned or its screen was replaced.
      this.setScrollTop(top ?? 0);
      if (top !== null && this.readingAnchor) this.readingAnchor.replayLines = anchor.replayLines;
      return;
    }
    // Core without position tracking: compensate retained rows evicted from the oldest end.
    const evicted = Math.max(0, viewport.scrollback - this.getScrollbackCount());
    this.setScrollTop(Math.max(0, viewport.scrollTop - evicted * rowHeight));
  }

  /** Restore a history viewport measured in rows from the live end. 0 follows output. */
  setScrollFromBottom(rowsFromBottom: number): void {
    if (this.disposed || !this.wt) return;
    this.clearResizeAnchor();
    const internal = internalWTerm(this.wt);
    const el = internal.element;
    const rowHeight = internal._rowHeight || 18;
    const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    const distance = Number.isFinite(rowsFromBottom) ? Math.max(0, rowsFromBottom) : 0;
    this.applyScrollTop(internal, Math.max(0, maxScrollTop - distance * rowHeight), maxScrollTop);
  }

  scrollToEdge(edge: 'top' | 'bottom'): void {
    this.beginUserScroll();
    if (edge === 'top') this.setScrollTop(0);
    else this.scrollToBottom();
  }

  usingAlternateScreen(): boolean {
    return this.core?.usingAltScreen() ?? false;
  }

  scrollToBottom(): void {
    this.setScrollFromBottom(0);
  }

  /** Restore an absolute history-viewport offset captured while the pane was hidden. */
  setScrollTop(scrollTop: number): void {
    if (this.disposed || !this.wt) return;
    this.clearResizeAnchor();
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
    this.expectedScrollTop = actual;
    this.updateReadingPosition(internal, maxScrollTop);
    // WTerm uses the pin for the next write, and ignores its own scroll event.
    if (!atBottom && (this.coldState === 'pending' || this.coldState === 'gated')) {
      this.cancelColdGate();
    }
    internal._pinnedToBottom = atBottom;
    internal._shouldScrollToBottom = atBottom;
    internal._programmaticScrollTop = actual;
    internal._scheduleRender?.();
  }

  resize(cols: number, rows: number): void {
    if (this.disposed || !this.initialized || !this.wt) return;
    assertInteger(cols, 'cols');
    assertInteger(rows, 'rows');
    const internal = internalWTerm(this.wt);
    if (this.wt.cols === cols && this.wt.rows === rows) {
      // A drag can end at its starting size without reflowing the grid at all.
      if (!this.resizeRestore && !this.preserveClampedReading(internal)) {
        // A sub-row shrink increases the DOM range without changing PTY size.
        const el = internal.element;
        if (this.readingFromBottom === null && el.clientHeight !== this.lastViewportHeight) {
          // Growth may have clamped scrollTop. Record that top immediately so
          // its delayed scroll event cannot masquerade as a gesture on shrink.
          this.scrollToBottom();
        }
        return;
      }
    } else {
      const cold = this.coldState === 'pending' || this.coldState === 'gated';
      // The host can already have resized and clamped scrollTop. Use the last
      // committed reading position, not an anchor sampled from that transient DOM.
      const fromBottom = cold ? null : this.readingFromBottom;
      if (fromBottom === null) this.clearResizeAnchor();
      else {
        // Keep the original words across repeated width changes. Sampling
        // the start of each newly wrapped row drifts backwards on every pass.
        if (this.readingAnchor && this.core && this.wt.cols !== cols) {
          this.readingAnchor.replayLines ??= captureReplayContext(this.core, this.readingAnchor)?.lines;
        }
        this.resizeRestore ??= { fromBottom };
      }
      this.contentVersion++;
      this.wt.resize(cols, rows);
      // Carry the follow intent into the render; WTerm's resize reads stale geometry.
      internal._pinnedToBottom = fromBottom === null;
      internal._shouldScrollToBottom = fromBottom === null;
    }
    const following = this.readingFromBottom === null && !this.resizeRestore;
    // ResizeObserver/fit runs before the frame's paint; commit the renderer setup and
    // scroll now so the old grid never paints against the new container height.
    internal._doRender?.();
    // Synchronized output can hold the render while the browser has already
    // resized the old frame. Pin that frame too, before a delayed scroll event
    // can turn its transient gap into a history anchor.
    if (following && (this.readingFromBottom !== null ||
        internal.element.clientHeight !== this.lastViewportHeight)) this.scrollToBottom();
    this.scheduleVirtualRender();
  }

  /** CSS scrollTop that places the anchored row back at the viewport top. */
  private anchorScrollTop(
    anchor: SurfaceScrollAnchor,
    rowHeight: number,
    element: HTMLElement,
    replayRow?: number,
  ): number | null {
    const row = replayRow ?? anchor.resolve()?.row;
    if (row === undefined) return null;
    const paddingTop = parseFloat(getComputedStyle(element).paddingTop) || 0;
    return paddingTop + row * rowHeight + anchor.offset;
  }

  private resizeScrollTop(
    pending: NonNullable<GhosttySurface['resizeRestore']>,
    maxScrollTop: number,
    rowHeight: number,
  ): number {
    const top = pending.trackedTop ?? maxScrollTop - pending.fromBottom * rowHeight;
    return Math.max(0, Math.min(top, maxScrollTop));
  }

  private clearResizeAnchor(): void {
    this.readingAnchor?.dispose();
    this.readingAnchor = null;
    this.resizeRestore = null;
    if (this.wt) internalWTerm(this.wt)._pendingResizeScrollTop = null;
  }

  /** Re-anchor WTerm's hidden cursor input; its absolute offset counts toward scrollHeight. */
  private anchorInput(): void {
    if (this.disposed || !this.wt) return;
    try {
      // The cursor already belongs to the incoming grid. Applying it to the
      // old rows would change the scroll range in the middle of a held frame.
      const internal = internalWTerm(this.wt);
      if (internal._synchronizedOutputState !== 'held') internal.input?.positionTextarea?.();
    } catch {}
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
      if (cw && ch) return [cw, ch];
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
    let bytes = normalizeBytes(data);
    if (this.wheelCopies > 1) {
      // Batch the encoded report, including binary X10, into one stream write.
      const batch = new Uint8Array(bytes.length * this.wheelCopies);
      for (let i = 0; i < this.wheelCopies; i++) batch.set(bytes, i * bytes.length);
      bytes = batch;
    }
    if (bytes.length && !meta?.preserveScroll) this.outputRedraw?.input();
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

  readText(address: string, options: TerminalReadOptions = {}): TerminalText {
    const core = this.core;
    if (this.disposed || !core || !this.wt) return { status: 'unavailable', address, reason: 'initializing' };
    const area = options.area ?? 'screen';
    if (area !== 'screen' && area !== 'retained' && area !== 'viewport') throw new TypeError('Unknown terminal read area');
    const buffer = core.usingAltScreen() ? 'alternate' : 'primary';
    const historyRows = buffer === 'alternate' ? 0 : core.getScrollbackCount();
    let offset = area === 'retained' ? 0 : historyRows;
    let totalRows = area === 'retained' ? historyRows + core.getRows() : core.getRows();
    const viewport = area === 'viewport' ? this.visibleGrid() : null;
    if (area === 'viewport') {
      if (!viewport) return { status: 'unavailable', address, reason: 'unmounted' };
      offset = viewport.offset;
      totalRows = viewport.totalRows;
    }
    return {
      status: 'ready', address, instanceId: this.instanceId, buffer, area, totalRows, historyRows,
      ...viewport?.stamp,
      ...readTerminalRows(core, historyRows, offset, totalRows, options),
    };
  }

  private visibleGrid() {
    if (!this.wt || !this.core || this.disposed) return null;
    const { element, _rowHeight: height } = internalWTerm(this.wt);
    if (!element.isConnected || !height || !element.clientHeight || !element.clientWidth) return null;
    const history = this.core.usingAltScreen() ? 0 : this.core.getScrollbackCount();
    const padding = parseFloat(getComputedStyle(element).paddingTop) || 0;
    const top = Math.max(0, element.scrollTop - padding);
    const offset = Math.min(history, Math.floor(top / height));
    const totalRows = Math.min(history + this.core.getRows() - offset, Math.ceil((top % height + element.clientHeight) / height));
    return { offset, totalRows, stamp: {
      contentRevision: this.instanceId + '-' + this.contentVersion,
      offsetFromBottom: history - offset,
    } };
  }

  copyRequest(request: CopyRequest) {
    if (!this.core || this.disposed) return null;
    const history = this.core.usingAltScreen() ? 0 : this.core.getScrollbackCount();
    return copyQuery(retainedGrid(this.core, history), request, this.instanceId + '-' + this.contentVersion);
  }

  viewportLink(row: number, col: number) {
    const grid = this.visibleGrid();
    if (!grid || !this.core) return null;
    return { ...grid.stamp, ...terminalViewportLink(this.core, grid.offset, grid.totalRows, row, col) };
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

  linkAt(target: Element, x: number): string | null {
    if (!this.wt || !this.core || this.disposed) return null;
    const pos = internalWTerm(this.wt).renderer.positionAt(target, x, this.getCellSize()[0]);
    return pos && terminalLinkAt(this.core, pos.row, pos.col);
  }

  getMouseTracking(): number {
    try {
      return this.core?.mouseTracking ? this.core.mouseTracking() : 0;
    } catch {
      return 0;
    }
  }

  /** Focus the input and let WTerm process one keyboard event (first key after a blurred selection). */
  focusAndHandleKeyDown(event: KeyboardEvent | string): boolean {
    if (this.disposed || !this.initialized || !this.wt) return false;
    this.focus();
    const input = internalWTerm(this.wt).input;
    if (typeof input?.handleKeyDown !== 'function') return false;
    try {
      if (typeof event === 'string') internalWTerm(this.wt)._deliverInput!(event);
      else input.handleKeyDown(event);
      return true;
    } catch {
      return false;
    }
  }

  acceptsBracketedPaste(): boolean {
    return !!this.core?.bracketedPaste?.();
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
    this.outputRedraw?.cancel();
    this.clearResizeAnchor();
    this.initialized = false;
    if (this.firstPaintCheckFrame !== null) cancelAnimationFrame(this.firstPaintCheckFrame);
    this.firstPaintCheckFrame = null;
    this.humanListeners.clear();
    this.replyListeners.clear();
    this.resizeListeners.clear();
    try {
      const el = this.wt?.element;
      if (el && this.onWheelCapture) el.removeEventListener('wheel', this.onWheelCapture, true);
      if (el && this.onScroll) el.removeEventListener('scroll', this.onScroll, true);
    } catch {}
    try {
      this.virtualLayer?.remove();
    } catch {}
    this.virtualLayer = null;
    this.virtualCanvases.clear();
    this.virtualImageCache.clear();
    this.retainedImages.clear();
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
