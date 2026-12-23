import { terminalPeerId } from '../../../shared/terminal-identity';
import { OutputBudget } from '../../terminal/output-scheduling';
import type { CopyRequest } from '../../../shared/automation';
import type { TerminalOutputEvent, TerminalReadOptions, TerminalSelection, TerminalText, WorldSnapshot } from '@plug/sdk';
import type { StreamAttachResult, StreamGrid } from '@shared/bridge';
import {
  GhosttySurface,
  type RetainedVirtualGraphics,
  type SurfaceScrollAnchor,
  type SurfaceSelectionState,
  type SurfaceTheme,
} from '../../terminal/ghostty-surface';
import {
  deleteTerminalGraphics,
  loadTerminalGraphics,
  saveTerminalGraphics,
} from '../../terminal/graphics-cache';
import {
  type GridSize,
  resolvePreservedGrid,
  shouldAwaitFirstPaint,
  shouldDeferFit,
} from './viewport-geometry';

export interface Appearance {
  fontFamily: string;
  fontSize: number;
  theme: SurfaceTheme;
}

type HistoryViewport = {
  scrollTop: number;
  fromBottom: number;
  scrollback: number;
  /** User viewport gestures already applied when this position was captured. */
  inputSeq: number;
  anchor: SurfaceScrollAnchor | null;
};
type ScrollRestore =
  | {
      scrollTop: number;
      scrollback: number;
      /** Gesture baseline from the capture that formed this intent. */
      inputSeq: number;
      anchor: SurfaceScrollAnchor | null;
    }
  | { fromBottom: number; inputSeq: number };

export type CopySelectionReason = 'copied' | 'empty' | 'pending' | 'unavailable' | 'failed';

export interface CopySelectionResult {
  copied: boolean;
  reason: CopySelectionReason;
}

interface SelectionGesture {
  insideScrollSeq?: number;
  clickCount: number;
  startX: number;
  startY: number;
  moved: boolean;
  altKey: boolean;
  shiftKey: boolean;
  mouseTracking: number;
}

interface PendingChunk {
  grid?: StreamGrid;
  channel: number;
  data: Uint8Array;
}

interface SurfaceRecord {
  address: string;
  suspended?: boolean;
  identity?: string;
  surface: GhosttySurface;
  initialized: boolean;
  attached: boolean;
  attachInFlight: boolean;
  streamMeta: StreamAttachResult | null;
  /** The retained grid can outlive the stream that painted its links. */
  paintedStream?: StreamAttachResult;
  leadsGrid?: boolean;
  pending: PendingChunk[];
  writeQueue: Promise<void>;
  creditBatch?: { stream: StreamAttachResult; pending: number; sending: boolean };
  container: HTMLElement | null;
  resizeObserver: ResizeObserver | null;
  fitScheduled: boolean;
  /** Timestamp of the previous observed container resize. */
  lastObserverFitAt: number | null;
  /** Pending fit after a transient or drastic shrink has settled. */
  fitSettleTimer: number | null;
  disposed: boolean;
  error: string | null;
  onError: ((message: string | null) => void) | null;
  lastSentCols: number;
  lastSentRows: number;
  streamFocused: boolean;
  /** Channel and value of the last FOCUS frame sent; a new channel must be re-synced. */
  focusSent: { channel: number; focused: boolean } | null;
  gesture: SelectionGesture | null;
  gestureCleanup: (() => void) | null;
  autoCopyTimer: number | null;
  retryTimer: number | null;
  retries: number;
  receivedPaint: boolean;
  awaitingFirstPaint: boolean;
  /** No saved position: the first content frame must commit at the live end. */
  initialLive: boolean;
  startupFit: { cols: number; rows: number } | null;
  viewport: HistoryViewport | null;
  scrollRestore: ScrollRestore | null;
  scrollRestoreFrame: number | null;
  /** Incremented on every mount/unmount so stale frames cannot touch a replacement host. */
  mountGeneration: number;
  /** Mount generation whose geometry was last fitted. */
  fittedMountGeneration: number;
  cleanup: Array<() => void>;
  graphicsRestored: boolean;
  graphicsPersistPending: boolean;
  graphicsPersistRunning: boolean;
  graphicsCleared: boolean;
}

function asUint8Array(data: Uint8Array | ArrayBuffer | number[] | ArrayLike<number>): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return Uint8Array.from(data);
  if (data && typeof (data as ArrayLike<number>).length === 'number') {
    return Uint8Array.from(data as ArrayLike<number>);
  }
  return new Uint8Array(0);
}

const outputBudget = new OutputBudget();

export class TerminalManager {
  private readonly records = new Map<string, SurfaceRecord>();
  /** The only record allowed to own DOM focus and the stream FOCUS frame. */
  private focusOwner: string | null = null;
  private readonly globalPending = new Map<string, PendingChunk[]>();
  private readonly hiddenPool: HTMLDivElement;
  private readonly appearance: () => Appearance;
  private readonly isActiveTerminal: (address: string) => boolean;
  private childDrag: {
    stream: StreamAttachResult;
    mount: number;
    x: number;
    y: number;
    expires: number;
  } | null = null;
  private readonly writeClipboard: (text: string) => Promise<boolean>;
  private readonly liveAddresses = new Set<string>();
  private readonly allAddresses = new Set<string>();
  private readonly terminalIdentities = new Map<string, string>();
  private peerKeys = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private readonly pendingReplacement = new Map<
    string,
    { fromBottom: number; graphics: RetainedVirtualGraphics }
  >();
  private connected = false;
  private disposed = false;
  private clipboardAttempts = 0;
  private clipboardSuccesses = 0;
  private clipboardFailures = 0;

  constructor({
    appearance,
    isActiveTerminal = () => false,
    writeClipboard,
  }: {
    appearance: () => Appearance;
    isActiveTerminal?: (address: string) => boolean;
    writeClipboard?: (text: string) => Promise<boolean>;
  }) {
    this.appearance = appearance;
    this.isActiveTerminal = isActiveTerminal;
    this.writeClipboard =
      writeClipboard ??
      (async (text: string) => {
        const result = await window.plug.writeClipboardText(text);
        return !!result && result.ok === true;
      });
    this.hiddenPool = document.createElement('div');
    this.hiddenPool.id = 'plug-terminal-pool';
    this.hiddenPool.setAttribute('aria-hidden', 'true');
    this.hiddenPool.style.cssText =
      'position:fixed;left:-10000px;top:0;width:900px;height:600px;overflow:hidden;visibility:hidden;pointer-events:none;';
    document.body.appendChild(this.hiddenPool);
    document.addEventListener('focusin', this.onDocumentFocusIn);
    document.addEventListener('pointerdown', this.onDocumentPointerDown, true);
    window.addEventListener('mouseup', this.onChildRelease, true);
    window.addEventListener('blur', this.onWindowBlur);
    window.plug.onStreamData((event) => {
      this.handleData(event.address, event.channel, asUint8Array(event.data), event.grid);
    });
    window.plug.onStreamClosed((event) => {
      this.handleStreamClosed(event.address, event.channel, event.reason);
    });
  }

  /** Focus moved outside a terminal: drop the owner and release stream focus. */
  private releaseFocusOutside(target: EventTarget | null, pane: Element | null): void {
    for (const record of this.records.values()) {
      if (target instanceof Node && record.surface.element.contains(target)) continue;
      // A press inside the same pane (for example its header) keeps its terminal focused.
      if (pane && record.surface.element.closest('.plug-pane') === pane) continue;
      if (this.focusOwner === record.address) this.focusOwner = null;
      this.setStreamFocused(record, false);
    }
  }

  private readonly onDocumentFocusIn = (event: FocusEvent): void => {
    const target = event.target;
    const pane = target instanceof Element ? target.closest('.plug-pane') : null;
    this.releaseFocusOutside(target, pane);
  };

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    this.childDrag = null;
    // A release outside the window may never have reached the previous pane.
    if (event.button === 0) {
      for (const record of this.records.values()) {
        if (record.gesture) this.retireGesture(record);
      }
    }
    const target = event.target;
    const pane = target instanceof Element ? target.closest('.plug-pane') : null;
    this.releaseFocusOutside(target, pane);
  };

  private readonly onChildRelease = (event: MouseEvent): void => {
    const drag = this.childDrag;
    if (!drag || drag.expires || !event.isTrusted || event.button !== 0) return;
    // Applications can send their selection via OSC 52 on release. Allow one
    // response over the same stream, leaving mouse reporting entirely to WTerm.
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) {
      this.childDrag = null;
      return;
    }
    drag.expires = performance.now() + 1500;
  };

  private readonly onWindowBlur = (): void => {
    this.childDrag = null;
    for (const record of [...this.records.values()]) {
      if (record.gesture) this.finishGesture(record, false);
      else this.cancelAutoCopy(record);
    }
  };

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {}
    }
  }

  applyFont(family: string, size: number): void {
    for (const record of this.records.values()) {
      if (record.disposed) continue;
      if (record.container) {
        this.captureViewport(record);
        if (record.viewport?.anchor && !record.scrollRestore) {
          const { anchor, scrollTop, scrollback, inputSeq } = record.viewport;
          record.scrollRestore = { anchor, scrollTop, scrollback, inputSeq };
          record.viewport.anchor = null;
        }
      }
      record.surface.setFont(family, size);
      record.startupFit = null;
      if (record.container) this.scheduleFit(record);
    }
  }

  applyTheme(theme: SurfaceTheme): void {
    for (const record of this.records.values()) {
      if (!record.disposed) record.surface.setTheme(theme);
    }
  }

  isSuspended(address: string): boolean {
    return this.records.get(address)?.suspended === true;
  }

  updateWorld(snapshot: WorldSnapshot, incompletePeer?: string | null): void {
    const wasConnected = this.connected;
    this.connected = snapshot.connected;
    this.liveAddresses.clear();
    this.allAddresses.clear();
    if (snapshot.connected) this.terminalIdentities.clear();
    for (const terminal of snapshot.terminals) {
      this.allAddresses.add(terminal.address);
      if (snapshot.connected && snapshot.coreId) {
        const peer = terminalPeerId(snapshot.machines, terminal.machine);
        this.terminalIdentities.set(terminal.address, JSON.stringify([
          snapshot.coreId, peer, terminal.address, terminal.created_ms,
        ]));
      }
      if (terminal.state !== 'finished') this.liveAddresses.add(terminal.address);
    }
    // Only retain a display for a known peer still registered with the same core.
    // A removed machine, changed identity or authoritative close retires it.
    const peers = new Map<string, string>();
    const unavailable = new Set<string>();
    for (const machine of snapshot.machines) {
      const raw = machine.raw;
      if (!snapshot.coreId || !raw || typeof raw !== 'object' || !('id' in raw) ||
          typeof raw.id !== 'string' || !raw.id) continue;
      const key = JSON.stringify([snapshot.coreId, raw.id]);
      const incomplete = machine.name === incompletePeer ||
        snapshot.docs.some(doc => doc.machine === machine.name && doc.error);
      if ((!machine.connected || incomplete) && this.peerKeys.get(machine.name) === key) {
        unavailable.add(machine.name);
      }
      if (machine.connected || unavailable.has(machine.name)) peers.set(machine.name, key);
    }
    this.peerKeys = peers;
    for (const [address, record] of [...this.records]) {
      const resumed = record.suspended;
      const slash = address.indexOf('/');
      record.suspended = !this.allAddresses.has(address) && slash > 0 && unavailable.has(address.slice(0, slash));
      if (record.suspended) {
        if (!resumed) {
          this.blur(address);
          if (record.retryTimer !== null) window.clearTimeout(record.retryTimer);
          record.retryTimer = null;
          record.retries = 0;
          record.pending = [];
        }
        continue;
      }
      const identity = this.terminalIdentities.get(address);
      const replaced = identity && record.identity && identity !== record.identity;
      if (replaced || (!this.allAddresses.has(address) && record.initialized)) {
        const { container, onError } = record;
        this.globalPending.delete(address);
        this.pendingReplacement.delete(address);
        if (this.focusOwner === address) this.focusOwner = null;
        record.graphicsCleared = true;
        this.disposeRecord(record, false);
        if (record.identity) void deleteTerminalGraphics(record.identity).catch(() => {});
        if (replaced && container?.isConnected && this.liveAddresses.has(address)) {
          this.mount(address, container, onError ? { onError } : {});
        }
        continue;
      }
      record.identity ??= identity;
      if (
        record.initialized &&
        !record.attached &&
        !record.attachInFlight &&
        !record.disposed &&
        this.liveAddresses.has(address) &&
        (snapshot.connected || record.retries > 0)
      ) {
        if (snapshot.connected && (resumed || !wasConnected || record.retries > 0)) {
          this.attachStream(record);
        }
      }
    }
    this.notify();
  }

  mount(
    address: string,
    container: HTMLElement,
    opts: { onError?: (message: string | null) => void } = {},
  ): void {
    if (this.disposed) return;
    let record = this.records.get(address);
    if (!record) {
      const appearance = this.appearance();
      const surface = new GhosttySurface({
        fontFamily: appearance.fontFamily,
        fontSize: appearance.fontSize,
        theme: appearance.theme,
        onGraphicsChange: () => {
          const current = this.records.get(address);
          if (current?.surface === surface) this.scheduleGraphicsPersist(current);
        },
      });
      container.appendChild(surface.element);
      const replacement = this.pendingReplacement.get(address);
      if (replacement) surface.restoreVirtualGraphics(replacement.graphics);
      const pendingRestore = replacement?.fromBottom || null;
      const created: SurfaceRecord = {
        address,
        identity: this.terminalIdentities.get(address),
        surface,
        initialized: false,
        attached: false,
        attachInFlight: false,
        streamMeta: null,
        pending: [],
        writeQueue: Promise.resolve(),
        container,
        resizeObserver: null,
        fitScheduled: false,
        lastObserverFitAt: null,
        fitSettleTimer: null,
        disposed: false,
        error: null,
        onError: opts.onError ?? null,
        lastSentCols: 0,
        lastSentRows: 0,
        streamFocused: false,
        focusSent: null,
        gesture: null,
        gestureCleanup: null,
        autoCopyTimer: null,
        retryTimer: null,
        retries: 0,
        receivedPaint: false,
        awaitingFirstPaint: true,
        initialLive: pendingRestore === null,
        startupFit: null,
        viewport: null,
        scrollRestore:
          pendingRestore === null
            ? null
            : {
                fromBottom: pendingRestore,
                inputSeq: 0,
              },
        scrollRestoreFrame: null,
        mountGeneration: 0,
        fittedMountGeneration: -1,
        cleanup: [],
        graphicsRestored: replacement !== undefined,
        graphicsPersistPending: false,
        graphicsPersistRunning: false,
        graphicsCleared: false,
      };
      record = created;
      this.pendingReplacement.delete(address);
      this.records.set(address, created);
      this.wireSurface(created);
      const globalPending = this.globalPending.get(address);
      if (globalPending) {
        created.pending.push(...globalPending);
        this.globalPending.delete(address);
      }
      void this.initializeRecord(created);
    } else {
      record.onError = opts.onError ?? record.onError;
      if (record.container !== container) {
        if (record.container) this.cancelScrollRestore(record);
        record.mountGeneration += 1;
        record.fittedMountGeneration = -1;
        if (!record.scrollRestore && !(record.initialLive && record.awaitingFirstPaint)) {
          // Keep the position captured before unmount: the hidden host may have re-clamped.
          const viewport = record.viewport;
          if (viewport?.anchor) {
            record.scrollRestore = {
              scrollTop: viewport.scrollTop,
              scrollback: viewport.scrollback,
              inputSeq: viewport.inputSeq,
              anchor: viewport.anchor,
            };
            viewport.anchor = null;
          } else {
            record.scrollRestore = {
              fromBottom: viewport?.fromBottom ?? 0,
              inputSeq: viewport?.inputSeq ?? record.surface.getScrollInputSeq(),
            };
          }
        }
        record.container = container;
        container.appendChild(record.surface.element);
        record.surface.setRenderingPaused(false);
        record.surface.measureFont();
        const restore = record.scrollRestore;
        // Reparenting can reset scrollTop to zero. Restore a painted grid
        // before the first frame, then let normal resize anchoring own the fit.
        if (record.receivedPaint && !record.awaitingFirstPaint && restore && record.surface.element.clientHeight &&
            restore.inputSeq === record.surface.getScrollInputSeq()) {
          // Consume WTerm's pending history eviction before resolving the tracked
          // row. Otherwise its next paint subtracts those discarded rows again.
          if ('anchor' in restore) record.surface.paintRemount();
          this.applyScrollRestore(record, restore);
          record.surface.paintRemount();
        }
      }
      if (record.error && opts.onError) opts.onError(record.error);
    }
    this.observeContainer(record, container);
    this.scheduleFit(record);
    this.scheduleScrollRestore(record);
    if (
      record.attached &&
      this.focusOwner === address &&
      !this.hasActiveGesture() &&
      record.container?.isConnected
    ) {
      record.surface.focus();
      this.setStreamFocused(record, true);
    }
    this.notify();
  }

  unmount(address: string, container: HTMLElement, transient = false): void {
    const record = this.records.get(address);
    if (!record || record.disposed) return;
    if (record.container !== container) return;
    this.retireGesture(record);
    this.cancelAutoCopy(record);
    if (record.streamFocused) {
      record.surface.blur();
      this.setStreamFocused(record, false);
    }
    if (this.focusOwner === address) this.focusOwner = null;
    if (!transient) this.captureViewport(record);
    this.cancelScrollRestore(record);
    record.mountGeneration += 1;
    record.fittedMountGeneration = -1;
    record.container = null;
    record.surface.setRenderingPaused(true);
    record.onError = null;
    record.resizeObserver?.disconnect();
    record.resizeObserver = null;
    if (record.fitSettleTimer !== null) {
      window.clearTimeout(record.fitSettleTimer);
      record.fitSettleTimer = null;
    }
    if (record.surface.element.parentElement === container) {
      this.hiddenPool.appendChild(record.surface.element);
    }
    if (transient) {
      // A placement may take over the same surface in this render.
      queueMicrotask(() => {
        if (!record.container && !record.disposed) this.disposeRecord(record, true);
      });
    }
    this.notify();
  }

  private wireSurface(record: SurfaceRecord): void {
    const { surface, address } = record;
    record.cleanup.push(
      surface.onHumanInput((bytes, meta) => {
        if (record.suspended) return;
        if (!meta?.preserveScroll) {
          this.cancelAutoCopy(record);
          record.surface.clearSelection();
        }
        void window.plug.sendInput(address, bytes).catch((e) => {
          this.setError(record, e instanceof Error ? e.message : String(e));
        });
      }),
    );
    record.cleanup.push(
      surface.onAutomaticReply((bytes) => {
        void window.plug.sendReply(address, bytes).catch((e) => {
          console.error('[plug] reply failed', e);
        });
      }),
    );
    const onViewportScroll = () => {
      if (record.gesture?.insideScrollSeq === surface.getScrollInputSeq() && surface.preventSelectionScroll()) return;
      this.captureViewport(record);
    };
    surface.element.addEventListener('scroll', onViewportScroll, true);
    record.cleanup.push(() => surface.element.removeEventListener('scroll', onViewportScroll, true));
    let pendingSize: number | undefined;
    record.cleanup.push(() => window.clearTimeout(pendingSize));
    record.cleanup.push(
      surface.onResize((cols, rows) => {
        window.clearTimeout(pendingSize);
        const stream = record.streamMeta;
        if (!record.attached || record.disposed || stream?.sizeControl) return;
        if (cols === record.lastSentCols && rows === record.lastSentRows) return;
        const send = () => {
          if (!record.attached || record.disposed || record.streamMeta !== stream) return;
          record.lastSentCols = cols;
          record.lastSentRows = rows;
          void window.plug.resizeStream(address, cols, rows).catch(() => {});
        };
        // Fit the viewport every frame, but let window drags settle before
        // asking the child to repaint. Repeated shrink/redraw cycles push the
        // same screen into scrollback until they evict the reader's anchor.
        if (surface.getScrollbackCount() > 0) {
          pendingSize = window.setTimeout(send, 120);
        } else {
          send();
        }
      }),
    );
    const onFocusIn = () => {
      if (!record.initialized || record.gesture) return;
      this.focusOwner = address;
      this.releaseOtherStreamFocus(address);
      this.setStreamFocused(record, true);
    };
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && surface.element.contains(next)) return;
      if (record.gesture) return;
      this.setStreamFocused(record, false);
    };
    surface.element.addEventListener('focusin', onFocusIn);
    surface.element.addEventListener('focusout', onFocusOut);
    record.cleanup.push(() => {
      surface.element.removeEventListener('focusin', onFocusIn);
      surface.element.removeEventListener('focusout', onFocusOut);
    });
    const modified = (event: MouseEvent) =>
      navigator.platform.startsWith('Mac') ? event.metaKey : event.ctrlKey;
    let press: { url: string; x: number; y: number; mount: number; stream: StreamAttachResult } | null = null;
    const cancelLink = () => { press = null; };
    const moved = (event: MouseEvent) => press &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4;
    const onMove = (event: MouseEvent) => {
      if (press && (event.buttons & 1)) event.stopPropagation();
      if (moved(event)) cancelLink();
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (press || (modified(event) && target.closest('.term-link'))) event.preventDefault();
      const start = press;
      const dragged = moved(event);
      cancelLink();
      if (!start || dragged || !event.isTrusted || !modified(event) || event.button !== 0 ||
          !record.attached || start.stream !== record.streamMeta || start.mount !== record.mountGeneration ||
          surface.linkAt(target, event.clientX) !== start.url) return;
      void window.plug.openTerminalLink(start.url).catch(() => {});
    };
    const onMouseDown = (event: MouseEvent) => {
      cancelLink();
      if (event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest('.term-grid')) return;
      if (modified(event) && event.isTrusted) {
        const url = surface.linkAt(target, event.clientX);
        if (url) {
          const stream = record.streamMeta;
          if (record.attached && stream && stream === record.paintedStream) {
            press = { url, x: event.clientX, y: event.clientY, mount: record.mountGeneration, stream };
          }
          // Keep WTerm from starting a child mouse gesture or a native anchor drag.
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
      const tracking = surface.getMouseTracking();
      if (tracking !== 0 && !event.shiftKey && !event.altKey) {
        if (event.isTrusted && record.attached && record.streamMeta && !event.ctrlKey && !event.metaKey) {
          this.childDrag = {
            stream: record.streamMeta, mount: record.mountGeneration,
            x: event.clientX, y: event.clientY, expires: 0,
          };
        }
        return;
      }
      this.beginGesture(record, event, tracking);
      // Chromium treats Shift+press as extending the hidden textarea's caret.
      // Release it after registering the gesture so focus recovery stays suspended.
      if (event.shiftKey && !event.altKey && !surface.getSelectionState().owns) {
        surface.blur();
        document.getSelection()?.removeAllRanges();
      }
    };
    surface.element.addEventListener('mousedown', onMouseDown, true);
    surface.element.addEventListener('click', onClick, true);
    surface.element.addEventListener('mousemove', onMove, true);
    surface.element.addEventListener('mouseleave', cancelLink);
    record.cleanup.push(() => {
      surface.element.removeEventListener('mousedown', onMouseDown, true);
      surface.element.removeEventListener('click', onClick, true);
      surface.element.removeEventListener('mousemove', onMove, true);
      surface.element.removeEventListener('mouseleave', cancelLink);
    });
  }

  private setStreamFocused(record: SurfaceRecord, focused: boolean): void {
    if (!focused && this.childDrag?.stream === record.streamMeta) this.childDrag = null;
    if (record.streamFocused !== focused) record.streamFocused = focused;
    this.syncStreamFocus(record);
  }

  /** Send the desired focus when it differs from what the current stream channel knows. */
  private syncStreamFocus(record: SurfaceRecord): void {
    if (!record.attached || record.disposed) return;
    const channel = record.streamMeta?.channel;
    if (channel === undefined) return;
    const sent = record.focusSent;
    if (sent && sent.channel === channel && sent.focused === record.streamFocused) return;
    record.focusSent = { channel, focused: record.streamFocused };
    void window.plug.focusStream(record.address, record.streamFocused).catch(() => {});
  }

  private releaseOtherStreamFocus(address: string): void {
    for (const record of this.records.values()) {
      if (record.address === address || !record.streamFocused) continue;
      this.setStreamFocused(record, false);
    }
  }

  private hasActiveGesture(): boolean {
    for (const record of this.records.values()) {
      if (record.gesture) return true;
    }
    return false;
  }

  private detachGestureListeners(record: SurfaceRecord): void {
    const cleanup = record.gestureCleanup;
    record.gestureCleanup = null;
    if (!cleanup) return;
    try {
      cleanup();
    } catch {}
  }

  private retireGesture(record: SurfaceRecord): void {
    const hadGesture = record.gesture !== null;
    record.gesture = null;
    this.detachGestureListeners(record);
    if (hadGesture) this.cancelAutoCopy(record);
  }

  private beginGesture(record: SurfaceRecord, event: MouseEvent, mouseTracking: number): void {
    this.retireGesture(record);
    this.cancelAutoCopy(record);
    const gesture: SelectionGesture = {
      clickCount: Math.max(1, event.detail || 1),
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      mouseTracking,
    };
    record.gesture = gesture;
    const element = record.surface.element;
    let x = event.clientX;
    let y = event.clientY;
    let frame = 0;
    if (!gesture.altKey) element.classList.add('plug-selecting');
    // Chromium's native range belongs to the whole document. Keep its original
    // anchor and project the moving end back onto the source terminal's text.
    const constrain = (force = false) => {
      if (gesture.altKey || !gesture.moved || !element.isConnected) return;
      const selection = document.getSelection();
      if (!selection || !element.contains(selection.anchorNode)) return;
      if (!force && element.contains(selection.focusNode)) return;
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const left = box.left + parseFloat(style.paddingLeft);
      const top = box.top + parseFloat(style.paddingTop);
      const right = box.left + element.clientWidth - parseFloat(style.paddingRight);
      const bottom = box.top + element.clientHeight - parseFloat(style.paddingBottom);
      const point = document.caretPositionFromPoint(
        Math.max(left, Math.min(x, right - 1)), Math.max(top, Math.min(y, bottom - 1)),
      );
      if (point && element.contains(point.offsetNode)) {
        if (point.offsetNode !== selection.focusNode || point.offset !== selection.focusOffset) {
          selection.extend(point.offsetNode, point.offset);
        }
      } else if (!element.contains(selection.focusNode)) {
        selection.collapse(selection.anchorNode, selection.anchorOffset);
      }
    };
    const onMove = (ev: MouseEvent) => {
      if (!record.gesture) return;
      if (ev.buttons === 0) {
        this.finishGesture(record, false);
        return;
      }
      x = ev.clientX;
      y = ev.clientY;
      if (Math.hypot(x - gesture.startX, y - gesture.startY) >= 4) {
        gesture.moved = true;
      }
      // Chromium starts scrolling a native selection while the pointer is
      // still inside the first or last row. Allow it only past the edge.
      // Alt rectangles have their own scrolling in WTerm.
      if (!gesture.altKey) {
        const bounds = element.getBoundingClientRect();
        gesture.insideScrollSeq = ev.clientY >= bounds.top && ev.clientY < bounds.bottom
          ? record.surface.getScrollInputSeq() : undefined;
        cancelAnimationFrame(frame);
        if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) {
          frame = requestAnimationFrame(() => constrain(true));
        }
      }
    };
    const onUp = (ev: MouseEvent) => {
      if (ev.button !== 0 || !record.gesture) return;
      const target = ev.target instanceof Element ? ev.target.closest('.terminal-surface') : null;
      constrain(target !== element);
      this.finishGesture(record, !gesture.moved || !!target);
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    if (!gesture.altKey) {
      document.addEventListener('selectionchange', () => constrain(), { signal });
      element.addEventListener('scroll', () => constrain(true), { signal });
    }
    window.addEventListener('mousemove', onMove, { signal, capture: true });
    window.addEventListener('wheel', ev => record.surface.scrollSelection(ev), { signal, capture: true, passive: false });
    window.addEventListener('mouseup', onUp, { signal, capture: true });
    window.addEventListener('pointercancel', () => this.finishGesture(record, false), { signal, capture: true });
    record.gestureCleanup = () => {
      listeners.abort();
      cancelAnimationFrame(frame);
      element.classList.remove('plug-selecting');
    };
  }

  private finishGesture(record: SurfaceRecord, completed: boolean): void {
    const gesture = record.gesture;
    if (!gesture) return;
    record.gesture = null;
    this.detachGestureListeners(record);
    this.cancelAutoCopy(record);
    if (!completed || record.disposed || !record.container?.isConnected) return;
    // A drag is final on release (the click event follows in the same input
    // turn). Multi-click expansion runs on click, so wait out a click chain
    // and write once with the final expanded range.
    const delay = gesture.clickCount >= 2 && !gesture.moved ? 500 : 0;
    record.autoCopyTimer = window.setTimeout(() => {
      record.autoCopyTimer = null;
      if (record.gesture || record.disposed) return;
      if (!record.container?.isConnected) return;
      void this.copySelection(record.address);
    }, delay);
  }

  private cancelAutoCopy(record: SurfaceRecord): void {
    if (record.autoCopyTimer === null) return;
    window.clearTimeout(record.autoCopyTimer);
    record.autoCopyTimer = null;
  }

  private async initializeRecord(record: SurfaceRecord): Promise<void> {
    const { surface } = record;
    try {
      const container = record.container ?? this.hiddenPool;
      const rect = container.getBoundingClientRect();
      const roughCols = Math.max(20, Math.min(300, Math.floor((rect.width || 900) / 9)));
      const roughRows = Math.max(5, Math.min(120, Math.floor((rect.height || 520) / 17)));
      await surface.init({ cols: roughCols, rows: roughRows });
      if (record.disposed) return;
      if (!record.container) surface.setRenderingPaused(true);
      if (!record.graphicsRestored && record.identity) {
        const stored = await loadTerminalGraphics(record.identity).catch(() => null);
        if (record.disposed) return;
        if (stored) {
          await surface.restorePersistedGraphics(stored).catch(() => {});
          if (record.disposed) return;
          record.graphicsRestored = true;
        }
      }
      record.initialized = true;
      if (record.container) this.observeContainer(record, record.container);
      if (record.initialLive) {
        // Cold first content: keep WTerm's follow-end pin on until the first content frame
        // lands (or genuine viewport input cancels it).
        surface.beginInitialLive();
      }
      // Every new record attaches with measured pane geometry, including saved-history
      // reattaches. Rough init dimensions must not become the preserved-grid baseline.
      this.fit(record);
      // Re-parent if the layout moved the terminal while the emulator was loading.
      const target = record.container;
      if (target && surface.element.parentElement !== target) target.appendChild(surface.element);
      // WTerm focuses its input during init; suppress that until the pane asks
      // for focus and never let late init steal focus during a pointer gesture.
      if (this.focusOwner !== record.address || this.hasActiveGesture()) surface.blur();
      this.scheduleFit(record);
      await this.attachStream(record);
      this.notify();
    } catch (e) {
      this.setError(record, `Terminal initialization failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private setError(record: SurfaceRecord, message: string | null): void {
    record.error = message;
    record.onError?.(message);
    this.notify();
  }

  private observeContainer(record: SurfaceRecord, container: HTMLElement): void {
    record.resizeObserver?.disconnect();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      // ResizeObserver runs after layout and before paint. Fit now and let the surface
      // commit its resize render synchronously so no frame mixes the old grid with the
      // new container height. Rapid history drags still coalesce via the 70 ms timer.
      this.fit(record, false, true);
    });
    observer.observe(container);
    const probe = record.surface.element.querySelector('.term-size-probe');
    if (probe) observer.observe(probe);
    record.resizeObserver = observer;
  }

  private scheduleFit(record: SurfaceRecord): void {
    if (!record.initialized) return;
    // Output can request scroll restoration on every write. A pending
    // geometry timer already owns the next fit and will resume restoration.
    if (record.fitScheduled || record.disposed || record.fitSettleTimer !== null) return;
    record.fitScheduled = true;
    requestAnimationFrame(() => {
      record.fitScheduled = false;
      if (record.fitSettleTimer === null) this.fit(record);
    });
  }

  private fit(record: SurfaceRecord, settled = false, fromObserver = false): void {
    const size = this.measureFit(record);
    if (!size) return;
    const { cols, rows } = size;
    const current = { cols: record.surface.cols, rows: record.surface.rows };
    // A history reader must not reflow on every frame of a window drag: each
    // reflow rebuilds the renderer and moves the scrollbar and reading anchor.
    // Wait for the drag to settle, then apply one resize through the content anchor.
    const now = performance.now();
    const rapidObserver =
      fromObserver &&
      record.lastObserverFitAt !== null &&
      now - record.lastObserverFitAt < 80;
    if (fromObserver) record.lastObserverFitAt = now;
    const historyReading = rapidObserver && cols !== current.cols && record.surface.isReadingHistory();
    // Even a moderate shrink on return can leave a TUI drawn for the
    // temporary height. Keep the retained grid until the first stable fit.
    const returning = record.receivedPaint && record.fittedMountGeneration !== record.mountGeneration;
    const deferShrink = shouldDeferFit(current, size, settled, returning);
    if (!settled && (historyReading || deferShrink)) {
      // A large shrink can change the scroll range even while the old grid
      // is retained. Keep live output pinned through that intermediate frame.
      record.surface.resize(current.cols, current.rows);
      if (record.fitSettleTimer !== null) window.clearTimeout(record.fitSettleTimer);
      record.fitSettleTimer = window.setTimeout(
        () => {
          record.fitSettleTimer = null;
          if (!record.disposed && record.initialized) this.fit(record, true);
        },
        deferShrink ? 150 : 70,
      );
      return;
    }
    // A recovered host cancels a pending tiny fit immediately.
    if (record.fitSettleTimer !== null) {
      window.clearTimeout(record.fitSettleTimer);
      record.fitSettleTimer = null;
    }
    if (record.startupFit?.cols === cols && record.startupFit.rows === rows) {
      record.surface.resize(current.cols, current.rows);
    } else {
      record.startupFit = null;
      record.surface.element.classList.remove('plug-preserved-grid');
      // Even with the same grid, a settled fit can restore a viewport the browser
      // clamped while the host geometry was in flux.
      if (record.streamMeta?.sizeControl) {
        if (cols !== record.lastSentCols || rows !== record.lastSentRows) {
          record.lastSentCols = cols;
          record.lastSentRows = rows;
          void window.plug.resizeStream(record.address, cols, rows).catch(() => {});
        }
        // Keep rendering the actual grid until its ordered notice arrives.
        if (rows === current.rows) {
          this.syncGridHeight(record, rows);
          record.surface.resize(current.cols, current.rows);
        }
      } else {
        record.surface.resize(cols, rows);
      }
    }
    record.fittedMountGeneration = record.mountGeneration;
    this.scheduleScrollRestore(record);
  }

  // Keep scrollTop and the rendered rows on the same geometry while the
  // preferred size travels to core. Only the host tracks the pending height.
  private syncGridHeight(record: SurfaceRecord, rows: number): void {
    const element = record.surface.element;
    if (!record.leadsGrid || !record.container) {
      element.style.removeProperty('height');
      return;
    }
    const style = getComputedStyle(element);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const cell = record.surface.getCellSize()[1];
    const host = record.container.clientHeight;
    const height = Math.floor((host - padding) / cell) === rows ? host : Math.ceil(rows * cell + padding);
    element.style.setProperty('height', height + 'px', 'important');
  }

  private measureFit(record: SurfaceRecord): GridSize | null {
    if (record.disposed || !record.initialized) return null;
    const container = record.container;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    const el = record.surface.element;
    // Chromium can lay out several window sizes before delivering a single
    // ResizeObserver callback. A 100% scroller gets clamped at the tallest
    // intermediate size, even if the window returns to the original height.
    // Commit its height together with the grid, before the next paint.
    if (record.streamMeta && !record.streamMeta.sizeControl) {
      el.style.setProperty('height', container.clientHeight + 'px', 'important');
    }
    const style = getComputedStyle(el);
    // client size excludes borders and reserved scrollbar space, but includes padding.
    const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    // Compare the preserved grid with the normal pane fit. Its own horizontal
    // scrollbar disappears on release and must not itself trigger a release.
    const normalHeight = record.streamMeta?.sizeControl && record.leadsGrid ? container.clientHeight : el.classList.contains('plug-preserved-grid')
      ? el.offsetHeight - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth)
      : el.clientHeight;
    const height = normalHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (!(width > 0 && height > 0)) return null;
    const [cellW, cellH] = record.surface.getCellSize();
    if (!cellW || !cellH) return null;
    return {
      // A settled narrow pane must not send an invisible right margin to the PTY.
      // Keep room for one double-width character. Transient shrinks defer in fit().
      cols: Math.max(2, Math.min(500, Math.floor(width / cellW))),
      rows: Math.max(1, Math.min(300, Math.floor(height / cellH))),
    };
  }

  private captureViewport(record: SurfaceRecord): void {
    // React can remove the host before effect cleanup. Read the surface from its mount
    // container even if detached; an unmounted record has no live host to sample.
    if (record.disposed || record.scrollRestore || !record.container) return;
    const viewport = record.surface.getScrollState();
    if (!viewport.clientHeight) return;
    // While clamped, the DOM can be at the end even though the reader is in history.
    const pending = record.surface.copyPendingAnchor();
    const previousAnchor = record.viewport?.anchor ?? null;
    record.viewport = viewport.atBottom && !pending
      ? null
      : {
          scrollTop: viewport.scrollTop,
          fromBottom: viewport.fromBottom,
          scrollback: record.surface.getScrollbackCount(),
          inputSeq: record.surface.getScrollInputSeq(),
          anchor: pending ?? record.surface.createScrollAnchor(),
        };
    if (record.viewport) record.initialLive = false;
    previousAnchor?.dispose();
  }

  private cancelScrollRestore(record: SurfaceRecord): void {
    if (record.scrollRestoreFrame !== null) cancelAnimationFrame(record.scrollRestoreFrame);
    record.scrollRestoreFrame = null;
  }

  private disposeScrollRestore(record: SurfaceRecord): void {
    if (record.scrollRestore && 'anchor' in record.scrollRestore) {
      record.scrollRestore.anchor?.dispose();
      record.scrollRestore.anchor = null;
    }
    record.scrollRestore = null;
  }

  private applyScrollRestore(record: SurfaceRecord, restore: ScrollRestore): void {
    if ('scrollTop' in restore) record.surface.restoreViewport(restore);
    else record.surface.setScrollFromBottom(restore.fromBottom);
    record.scrollRestore = null;
    this.captureViewport(record);
  }

  private scheduleScrollRestore(record: SurfaceRecord): void {
    if (!record.scrollRestore || record.awaitingFirstPaint || !record.container?.isConnected) return;
    if (record.scrollRestoreFrame !== null || record.disposed) return;
    if (record.fittedMountGeneration !== record.mountGeneration) {
      this.scheduleFit(record);
      return;
    }
    const generation = record.mountGeneration;
    const inputSeq = record.scrollRestore.inputSeq;
    // Let WTerm's paint after this mount's fit update the scroll range before applying.
    record.scrollRestoreFrame = requestAnimationFrame(() => {
      record.scrollRestoreFrame = requestAnimationFrame(() => {
        record.scrollRestoreFrame = null;
        const restore = record.scrollRestore;
        if (!restore || record.disposed || record.awaitingFirstPaint) return;
        if (generation !== record.mountGeneration || !record.container?.isConnected) {
          // Unmounted or remounted since this frame was scheduled; the new mount owns it.
          return;
        }
        if (record.fittedMountGeneration !== record.mountGeneration) {
          this.scheduleFit(record);
          return;
        }
        const rect = record.container.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) {
          this.scheduleFit(record);
          return;
        }
        if (record.surface.getScrollInputSeq() !== inputSeq) {
          // A newer user gesture owns the viewport; never let an older intent override it.
          this.disposeScrollRestore(record);
          this.captureViewport(record);
          return;
        }
        this.applyScrollRestore(record, restore);
      });
    });
  }

  private async attachStream(record: SurfaceRecord): Promise<void> {
    if (record.suspended || record.attachInFlight || record.attached || record.disposed || !record.initialized) return;
    const address = record.address;
    if (this.allAddresses.has(address) && !this.liveAddresses.has(address)) return;
    record.attachInFlight = true;
    try {
      const display = record.surface.getDisplayFacts();
      const requestFit = this.measureFit(record);
      // A deferred shrink means the surface may still hold an earlier size;
      // the request must describe the pane the terminal is about to occupy.
      const cols = requestFit?.cols ?? record.surface.cols;
      const rows = requestFit?.rows ?? record.surface.rows;
      const history = record.receivedPaint ? 0 : 1000;
      const meta = await window.plug.attachTerminal({
        address,
        cols,
        rows,
        display,
        history,
      });
      record.attachInFlight = false;
      if (record.suspended) return;
      if (meta === null) {
        record.retries = 0;
        if (!record.disposed && record.error) this.setError(record, null);
        return;
      }
      if (record.disposed) {
        // A replacement record may own the address now; never detach its stream.
        if (!this.records.has(address)) void window.plug.detachTerminal(address).catch(() => {});
        return;
      }
      if (record.receivedPaint && !meta.alreadyAttached && !record.scrollRestore) {
        // A hidden reconnect has no host to recapture. Keep the retained content anchor
        // instead of rebuilding a rows-from-bottom position that has already drifted.
        this.captureViewport(record);
        const viewport = record.viewport;
        if (viewport?.anchor) {
          record.scrollRestore = {
            scrollTop: viewport.scrollTop,
            scrollback: viewport.scrollback,
            inputSeq: viewport.inputSeq,
            anchor: viewport.anchor,
          };
          viewport.anchor = null;
        } else {
          record.scrollRestore = {
            fromBottom: viewport?.fromBottom ?? 0,
            inputSeq: viewport?.inputSeq ?? record.surface.getScrollInputSeq(),
          };
        }
      }
      record.awaitingFirstPaint = shouldAwaitFirstPaint(meta.alreadyAttached, record.receivedPaint);
      record.streamMeta = meta;
      if (meta.sizeControl && !record.leadsGrid) record.surface.element.style.removeProperty('height');
      if (!meta.sizeControl && record.leadsGrid) {
        record.leadsGrid = false;
        this.syncGridHeight(record, meta.rows);
      }
      record.attached = true;
      record.retries = 0;
      if (record.error) this.setError(record, null);
      record.lastSentCols = meta.cols || cols;
      record.lastSentRows = meta.rows || rows;
      const preservedGrid = resolvePreservedGrid(meta, { cols, rows }, requestFit, record.startupFit);
      if (preservedGrid) {
        record.startupFit = preservedGrid.startupFit;
        record.surface.element.classList.toggle('plug-preserved-grid', preservedGrid.preserved);
      }
      if (
        !meta.sizeControl && meta.cols &&
        meta.rows &&
        (meta.cols !== record.surface.cols || meta.rows !== record.surface.rows)
      ) {
        record.surface.resize(meta.cols, meta.rows);
      }
      this.flushPending(record);
      this.scheduleFit(record);
      this.scheduleScrollRestore(record);
      if (
        record.container &&
        this.focusOwner === address &&
        !this.hasActiveGesture() &&
        record.container.isConnected
      ) {
        record.surface.focus();
        this.setStreamFocused(record, true);
      }
      // A replacement channel starts from no FOCUS state; sync the desired one.
      this.syncStreamFocus(record);
      this.notify();
    } catch (e) {
      record.attachInFlight = false;
      if (record.disposed || record.suspended) return;
      const message = e instanceof Error ? e.message : String(e);
      if (record.retries < 3 && this.liveAddresses.has(address)) {
        record.retries += 1;
        this.scheduleRetry(record);
      } else {
        this.setError(record, `Terminal attach failed: ${message}`);
      }
    }
  }

  private scheduleRetry(record: SurfaceRecord): void {
    if (record.retryTimer !== null) window.clearTimeout(record.retryTimer);
    record.retryTimer = window.setTimeout(() => {
      record.retryTimer = null;
      this.attachStream(record);
    }, 700);
  }

  private handleData(address: string, channel: number, data: Uint8Array, grid?: StreamGrid): void {
    if (!data.length && !grid) return;
    const record = this.records.get(address);
    if (!record) {
      const list = this.globalPending.get(address) ?? [];
      list.push({ channel, data, grid });
      this.globalPending.set(address, list);
      return;
    }
    if (!record.attached || !record.initialized) {
      record.pending.push({ channel, data, grid });
      return;
    }
    if (record.streamMeta?.channel !== channel) return;
    this.queueWrite(record, data, true, grid);
  }

  private flushPending(record: SurfaceRecord): void {
    if (!record.pending.length) return;
    const chunks = record.pending;
    record.pending = [];
    const channel = record.streamMeta?.channel;
    if (channel === undefined) return;
    for (const chunk of chunks) {
      if (chunk.channel === channel) this.queueWrite(record, chunk.data, false, chunk.grid);
    }
  }

  private traceColdFrames(record: SurfaceRecord): void {
    const start = performance.now();
    const surface = record.surface;
    let lastGeometry = '';
    let previousRows = '';
    const frames: {
      ms: number;
      top: number;
      max: number;
      cols: number;
      rows: number;
      contentChanged: boolean;
    }[] = [];
    const sample = () => {
      if (record.disposed || !surface.element.isConnected || performance.now() - start >= 2500) {
        console.info(`plug:viewport-trace ${JSON.stringify({ address: record.address, frames })}`);
        return;
      }
      if (surface.element.style.opacity !== '0' && frames.length < 60) {
        const viewport = surface.getScrollState();
        const box = surface.element.getBoundingClientRect();
        const visible = Array.from(surface.element.querySelectorAll('.term-row'))
          .filter((row) => {
            const bounds = row.getBoundingClientRect();
            return bounds.height > 0 && bounds.bottom > box.top + 2 && bounds.top < box.bottom - 2;
          })
          .map((row) => row.textContent)
          .join('\n');
        if (visible.trim()) {
          const max = viewport.scrollHeight - viewport.clientHeight;
          const geometry = `${viewport.scrollTop}:${max}:${surface.cols}:${surface.rows}`;
          const contentChanged = visible !== previousRows;
          if (geometry !== lastGeometry || contentChanged) {
            frames.push({
              ms: Math.round(performance.now() - start),
              top: viewport.scrollTop,
              max,
              cols: surface.cols,
              rows: surface.rows,
              contentChanged,
            });
          }
          lastGeometry = geometry;
          previousRows = visible;
        }
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }

  private readonly outputWatchers = new Map<string, {
    listeners: Set<(event: TerminalOutputEvent) => void>;
    timer?: number;
    pending?: SurfaceRecord;
  }>();

  onOutput(address: string, listener: (event: TerminalOutputEvent) => void): () => void {
    if (!address || typeof address !== 'string') throw new TypeError('Expected a terminal address');
    const watch = this.outputWatchers.get(address) ?? { listeners: new Set(), timer: undefined };
    this.outputWatchers.set(address, watch);
    watch.listeners.add(listener);
    return () => {
      if (watch.listeners.delete(listener) && !watch.listeners.size) {
        window.clearTimeout(watch.timer);
        this.outputWatchers.delete(address);
      }
    };
  }

  private outputWritten(record: SurfaceRecord): void {
    const { address } = record;
    const watch = this.outputWatchers.get(address);
    if (!watch) return;
    watch.pending = record;
    if (watch.timer !== undefined) return;
    // Use a fixed window so a continuously writing process cannot starve its observers.
    watch.timer = window.setTimeout(() => {
      watch.timer = undefined;
      const latest = watch.pending;
      watch.pending = undefined;
      if (!latest || latest.disposed || this.records.get(address) !== latest) return;
      for (const listener of watch.listeners) listener({ address, instanceId: latest.surface.instanceId });
    }, 32);
  }

  // hc relays each credit over SSH. Keep small echoes off the input path by
  // holding less than 32 KiB, well below even the 256 KiB initial window.
  private async returnCredit(record: SurfaceRecord, stream: StreamAttachResult, bytes: number): Promise<void> {
    if (record.creditBatch?.stream !== stream) {
      record.creditBatch = { stream, pending: 0, sending: false };
    }
    const batch = record.creditBatch;
    batch.pending += bytes;
    const threshold = record.address.includes('/') ? 32 * 1024 : 1;
    if (batch.sending || batch.pending < threshold) return;
    batch.sending = true;
    while (batch.pending >= threshold && !record.disposed && record.streamMeta === stream) {
      const consumed = batch.pending;
      batch.pending = 0;
      try {
        await window.plug.creditStream(record.address, stream.channel, consumed);
      } catch (e) {
        // Retrying an ambiguous IPC failure could grant the same bytes twice.
        console.error('[plug] credit failed', e);
      }
    }
    batch.sending = false;
  }

  private queueWrite(record: SurfaceRecord, data: Uint8Array, live = false, grid?: StreamGrid): void {
    const stream = record.streamMeta;
    if (!stream) return;
    const mount = record.mountGeneration;
    const drag = this.childDrag;
    const userDrag = () => drag !== null && drag === this.childDrag && drag.stream === stream &&
      drag.mount === mount && drag.expires > performance.now();
    const eligible = () =>
      record.streamMeta === stream && record.attached && !record.disposed &&
      record.mountGeneration === mount && record.streamFocused &&
      userDrag() && this.isActiveTerminal(record.address) && document.hasFocus() &&
      record.surface.element.contains(document.activeElement) &&
      record.container?.isConnected && record.container.getClientRects().length > 0;
    const clipboard = live && !record.awaitingFirstPaint && eligible()
      ? (text: string) => {
          if (!text || text.length > 1_048_576 || /[\x00\ufffd]/.test(text) || !eligible()) return;
          this.childDrag = null;
          void this.writeClipboard(text).catch(() => {});
        }
      : undefined;
    outputBudget.enqueue();
    record.writeQueue = record.writeQueue
      .then(async () => {
        const resume = outputBudget.beforeWrite();
        if (resume) await resume;
        if (record.disposed || record.streamMeta !== stream) return;
        if (grid) {
          if (stream.sizeControl) {
            record.leadsGrid = grid.leads;
            this.syncGridHeight(record, grid.rows);
            record.surface.resize(grid.cols, grid.rows);
            this.scheduleScrollRestore(record);
          }
          return;
        }
        const firstPaint = record.awaitingFirstPaint;
        if (firstPaint && record.initialLive) {
          record.surface.armColdFirstPaint();
          if (import.meta.env.DEV && record.address.includes('/')) this.traceColdFrames(record);
        }
        await record.surface.write(data, clipboard);
        if (firstPaint) {
          record.receivedPaint = true;
          if (record.streamMeta === stream) record.awaitingFirstPaint = false;
          record.initialLive = false;
        }
        if (record.disposed || record.streamMeta !== stream) return;
        record.paintedStream = stream;
        // Preserve remote transcripts, but let fullscreen programs redraw for
        // this pane. The alternate-screen switch can arrive late in replay.
        if (record.startupFit && record.surface.usingAlternateScreen()) {
          record.startupFit = null;
          this.scheduleFit(record);
        }
        this.outputWritten(record);
        this.scheduleScrollRestore(record);
        void this.returnCredit(record, stream, data.byteLength);
      })
      .catch((e) => {
        if (!record.disposed) {
          this.setError(record, `Terminal write failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      })
      .finally(() => outputBudget.finish());
  }

  private handleStreamClosed(address: string, channel: number | undefined, reason: unknown): void {
    const record = this.records.get(address);
    if (!record) return;
    if (channel !== undefined && record.streamMeta && record.streamMeta.channel !== channel) return;
    const wasAttached = record.attached;
    record.attached = false;
    record.streamMeta = null;
    record.focusSent = null;
    const reasonText = typeof reason === 'string' ? reason : reason ? JSON.stringify(reason) : '';
    if (reasonText === 'detached' || reasonText === 'terminal-closed') {
      this.retireGesture(record);
      this.cancelAutoCopy(record);
      record.surface.clearSelection();
      this.setStreamFocused(record, false);
      this.notify();
      return;
    }
    if (wasAttached && this.liveAddresses.has(address) && !record.disposed && record.retries < 3) {
      record.retries += 1;
      this.scheduleRetry(record);
    }
    this.notify();
  }

  focus(address: string): void {
    const record = this.records.get(address);
    if (!record || record.disposed || record.suspended || this.hasActiveGesture()) return;
    this.focusOwner = address;
    this.releaseOtherStreamFocus(address);
    if (!record.container?.isConnected) return;
    if (record.initialized) {
      const active = document.activeElement;
      if (!(active instanceof Node) || !record.surface.element.contains(active)) {
        record.surface.focus();
      }
      if (record.attached) this.setStreamFocused(record, true);
    }
  }

  blur(address: string): void {
    const record = this.records.get(address);
    if (!record) return;
    if (this.focusOwner === address) this.focusOwner = null;
    record.surface.blur();
    this.setStreamFocused(record, false);
  }

  mouseTracking(address: string): boolean {
    const record = this.records.get(address);
    return !!record?.attached && record.surface.getMouseTracking() !== 0;
  }

  usingAlternateScreen(address: string): boolean {
    return this.records.get(address)?.surface.usingAlternateScreen() ?? false;
  }

  acceptsBracketedPaste(address: string): boolean {
    return this.records.get(address)?.surface.acceptsBracketedPaste() ?? false;
  }

  getSelectedText(address: string): string {
    return this.records.get(address)?.surface.getSelectedText() ?? '';
  }

  clearSelection(address: string): void {
    const record = this.records.get(address);
    if (!record) return;
    this.cancelAutoCopy(record);
    record.surface.clearSelection();
  }

  getSelectionState(address: string): SurfaceSelectionState {
    const record = this.records.get(address);
    if (!record || record.disposed || !record.container?.isConnected) {
      return { owns: false, pending: false, available: false, text: '' };
    }
    return record.surface.getSelectionState();
  }

  readSelection(address: string): TerminalSelection {
    const record = this.records.get(address);
    if (!record || record.disposed) return { status: 'unavailable', address, reason: 'missing' };
    if (!record.initialized) return { status: 'unavailable', address, reason: 'initializing' };
    if (!record.container?.isConnected) return { status: 'unavailable', address, reason: 'unmounted' };
    return { status: 'ready', address, instanceId: record.surface.instanceId, ...record.surface.getSelectionState() };
  }

  scrollbackText(address: string): string | null {
    const record = this.records.get(address);
    if (!record?.container?.isConnected || !record.attached || record.awaitingFirstPaint) return null;
    // Drain bounded reads synchronously so a write cannot shift the history
    // between pages. Preserve soft wraps even across a page boundary.
    const lines: string[] = [];
    for (let start = 0; ; ) {
      const page = this.readText(address, { area: 'retained', start });
      if (page.status !== 'ready' || page.start !== start) return null;
      for (const row of page.rows) lines.push(row.text, row.wrapsToNext ? '' : '\n');
      start += page.rows.length;
      if (start === page.totalRows) return lines.join('');
      if (!page.rows.length) return null;
    }
  }

  readText(address: string, options?: TerminalReadOptions): TerminalText {
    const record = this.records.get(address);
    if (!record || record.disposed) return { status: 'unavailable', address, reason: 'missing' };
    if (!record.initialized) return { status: 'unavailable', address, reason: 'initializing' };
    return record.surface.readText(address, options);
  }

  copyRequest(address: string, request: CopyRequest) {
    const record = this.records.get(address);
    if (!record?.initialized || !record.attached || record.awaitingFirstPaint || record.disposed) return null;
    return record.surface.copyRequest(request);
  }

  viewportLink(address: string, row: number, col: number) {
    const record = this.records.get(address);
    if (!record?.initialized || !record.attached || !record.container?.isConnected || record.disposed) return null;
    if (record.paintedStream !== record.streamMeta) return null;
    return record.surface.viewportLink(row, col);
  }

  scrollToEdge(address: string, edge: 'top' | 'bottom'): void {
    const record = this.records.get(address);
    if (!record?.initialized || !record.container?.isConnected || record.disposed) return;
    record.surface.scrollToEdge(edge);
  }

  scrollRows(address: string, rows: number): number | null {
    const record = this.records.get(address);
    if (!record?.initialized || !record.container?.isConnected || record.disposed) return null;
    const current = record.surface.getScrollState();
    record.surface.setScrollTop(current.scrollTop + rows * record.surface.getCellSize()[1]);
    return record.surface.getScrollState().scrollTop;
  }

  getSelectionOwner(): string | null {
    for (const record of this.records.values()) {
      if (record.disposed || !record.container?.isConnected) continue;
      if (record.surface.getSelectionState().owns) return record.address;
    }
    return null;
  }

  hasSelection(address: string): boolean {
    return this.getSelectionState(address).owns;
  }

  async selectAll(address: string): Promise<boolean> {
    const record = this.records.get(address);
    if (!record || record.disposed || !record.container?.isConnected) return false;
    this.cancelAutoCopy(record);
    return record.surface.selectAll();
  }

  async copySelection(address: string): Promise<CopySelectionResult> {
    const record = this.records.get(address);
    if (!record || record.disposed || !record.container?.isConnected) {
      return { copied: false, reason: 'unavailable' };
    }
    const state = record.surface.getSelectionState();
    if (state.pending) return { copied: false, reason: 'pending' };
    if (!state.owns || !state.available) return { copied: false, reason: 'unavailable' };
    if (state.text.length === 0) return { copied: false, reason: 'empty' };
    this.clipboardAttempts += 1;
    try {
      const ok = await this.writeClipboard(state.text);
      if (ok) {
        this.clipboardSuccesses += 1;
        return { copied: true, reason: 'copied' };
      }
    } catch {}
    this.clipboardFailures += 1;
    return { copied: false, reason: 'failed' };
  }

  /** A DOM blur can leave the page as the key target without a focus handoff. */
  getInputOwner(): string | null {
    return this.hasActiveGesture() ? null : this.focusOwner;
  }

  restoreInputAndHandleKey(address: string, event: KeyboardEvent | string): boolean {
    const record = this.records.get(address);
    if (!record || record.disposed || this.hasActiveGesture()) return false;
    if (!record.container?.isConnected || !record.initialized) return false;
    return record.surface.focusAndHandleKeyDown(event);
  }

  getClipboardDebug(): { attempts: number; successes: number; failures: number } {
    return {
      attempts: this.clipboardAttempts,
      successes: this.clipboardSuccesses,
      failures: this.clipboardFailures,
    };
  }

  async freshReattach(address: string): Promise<boolean> {
    const record = this.records.get(address);
    if (!record || record.disposed) return false;
    if (!record.container?.isConnected) return false;
    if (record.attachInFlight) return false;
    if (record.retryTimer !== null) {
      window.clearTimeout(record.retryTimer);
      record.retryTimer = null;
    }
    this.captureViewport(record);
    const fromBottom =
      record.scrollRestore && 'fromBottom' in record.scrollRestore
        ? record.scrollRestore.fromBottom
        : (record.viewport?.fromBottom ?? 0);
    try {
      await window.plug.detachTerminal(address);
    } catch {}
    if (record.disposed || this.records.get(address) !== record) return false;
    if (!record.container?.isConnected) {
      record.attached = false;
      record.streamMeta = null;
      record.focusSent = null;
      void this.attachStream(record);
      return false;
    }
    const { container, onError } = record;
    onError?.(null);
    const graphics = record.surface.captureVirtualGraphics();
    await this.persistGraphicsNow(record);
    if (record.disposed || this.records.get(address) !== record) return false;
    if (!record.container?.isConnected) {
      record.attached = false;
      record.streamMeta = null;
      record.focusSent = null;
      void this.attachStream(record);
      return false;
    }
    this.disposeRecord(record, false);
    if (container.isConnected) {
      this.pendingReplacement.set(address, { fromBottom, graphics });
      this.mount(address, container, onError ? { onError } : {});
    }
    return true;
  }

  private scheduleGraphicsPersist(record: SurfaceRecord): void {
    if (record.disposed) return;
    record.graphicsPersistPending = true;
    if (record.graphicsPersistRunning) return;
    record.graphicsPersistRunning = true;
    void (async () => {
      try {
        while (record.graphicsPersistPending && !record.disposed) {
          record.graphicsPersistPending = false;
          await this.persistGraphicsNow(record);
        }
      } finally {
        record.graphicsPersistRunning = false;
      }
    })();
  }

  private async persistGraphicsNow(record: SurfaceRecord): Promise<void> {
    if (record.graphicsCleared) return;
    try {
      const graphics = await record.surface.capturePersistedGraphics();
      if (record.graphicsCleared || !record.identity) return;
      await saveTerminalGraphics(record.identity, graphics);
    } catch {}
  }

  private disposeRecord(record: SurfaceRecord, detach: boolean): void {
    if (record.disposed) return;
    record.disposed = true;
    this.retireGesture(record);
    this.cancelAutoCopy(record);
    record.surface.clearSelection();
    this.setStreamFocused(record, false);
    if (record.retryTimer !== null) window.clearTimeout(record.retryTimer);
    record.retryTimer = null;
    this.cancelScrollRestore(record);
    this.disposeScrollRestore(record);
    record.viewport?.anchor?.dispose();
    if (record.viewport) record.viewport.anchor = null;
    record.resizeObserver?.disconnect();
    record.resizeObserver = null;
    if (record.fitSettleTimer !== null) window.clearTimeout(record.fitSettleTimer);
    record.fitSettleTimer = null;
    for (const fn of record.cleanup) {
      try {
        fn();
      } catch {}
    }
    record.cleanup = [];
    this.records.delete(record.address);
    if (detach) void window.plug.detachTerminal(record.address).catch(() => {});
    try {
      record.surface.dispose();
    } catch {}
    this.notify();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const watch of this.outputWatchers.values()) window.clearTimeout(watch.timer);
    this.outputWatchers.clear();
    this.focusOwner = null;
    document.removeEventListener('focusin', this.onDocumentFocusIn);
    document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
    window.removeEventListener('mouseup', this.onChildRelease, true);
    window.removeEventListener('blur', this.onWindowBlur);
    for (const record of [...this.records.values()]) {
      this.disposeRecord(record, true);
    }
    this.hiddenPool.remove();
  }

  debugState(): Record<string, unknown> {
    const surfaces: Record<string, unknown> = {};
    for (const [address, record] of this.records) {
      surfaces[address] = {
        instanceId: record.surface.instanceId,
        attached: record.attached,
        initialized: record.initialized,
        error: record.error,
        pending: record.pending.length,
        hasContainer: !!record.container,
        parentId: record.surface.element.parentElement?.id || null,
        state: record.surface.getState(),
      };
    }
    return { surfaces, connected: this.connected };
  }
}
