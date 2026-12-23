import { terminalPeerId } from '../shared/terminal-identity';
import type { StreamGrid } from '../shared/bridge';
import { EventEmitter } from 'node:events';
import { StringDecoder } from 'node:string_decoder';
import { notificationProgram } from './terminal-notes';
import { olderCore, updateMachine } from './machine-update';
import { sshSuggestions } from './ssh-config';
import { stat } from 'node:fs/promises';
import os from 'node:os';
import type {
  AgentActivityObservation,
  LayoutNode,
  MachineDoc,
  MachineInfo,
  PaneBlock,
  SpaceDoc,
  SpaceDocValue,
  TabDoc,
  TerminalInfo,
  TerminalStatus,
  WorldSnapshot,
} from '@plug/sdk';
import { CoreClient, type CoreHello } from './core-client';
import {
  adoptTerminal,
  findPaneInDoc,
  findTab,
  listPanes,
  localTerminalId,
  newId,
  normalizeDoc,
  parseAddress,
  placeHelper,
  qualifyAddress,
  removePaneNode,
  splitPaneNode,
  visibleSpaces,
} from './doc-tree';
import { AutomationError } from '../shared/automation-error';

export interface StreamMeta {
  address: string;
  channel: number;
  automaticInput: boolean;
  resizeNotifications: boolean;
  sizeControl: boolean;
  preservedSize: boolean;
  cols: number;
  rows: number;
  terminal: RawTerminal | null;
  alreadyAttached: boolean;
}

interface TerminalFacts {
  foreground?: Record<string, unknown> | null;
  lastCwd?: string;
  status?: Record<string, unknown>;
  turn?: number;
  title?: string;
}

interface RawTerminal {
  address: string;
  parent?: string | null;
  template?: string | null;
  cols?: number;
  rows?: number;
  name?: string | null;
  title?: string | null;
  cwd?: string;
  argv?: string[];
  labels?: Record<string, string>;
  state?: string;
  reason?: string | null;
  exit_code?: number | null;
  status?: TerminalStatus | null;
  status_ms?: number | null;
  turn?: number;
  created_ms?: number;
  [key: string]: unknown;
}

function terminalFolder(t: RawTerminal): string | null {
  const foreground = isRecord(t.foreground) ? t.foreground.cwd : null;
  for (const path of [foreground, t.last_cwd, t.cwd]) {
    if (typeof path === 'string' && path.length) return path;
  }
  return null;
}

interface RawMachineView {
  name: string;
  target?: string;
  host?: string;
  version?: string;
  state?: string;
  why?: string | null;
  session?: string | null;
  temporary?: boolean;
  via?: boolean;
  [key: string]: unknown;
}

interface RawListResult {
  terminals: RawTerminal[];
  machines?: RawMachineView[];
}

interface RawAttachResult {
  channel: number;
  automatic_input?: boolean;
  resize_notifications?: boolean;
  size_control?: boolean;
  terminal?: RawTerminal;
}

interface RawDocResult {
  value?: unknown;
  version: number;
}

type StreamFrame = Buffer | StreamGrid;
const frameBytes = (frame: StreamFrame) => Buffer.isBuffer(frame) ? frame.length : 5;

interface StreamRecord {
  sizeControl: boolean;
  address: string;
  channel: number;
  automaticInput: boolean;
  cols: number;
  rows: number;
  pendingBytes: number;
  maxPendingBytes: number;
  preservedSize: boolean;
  traceUntil: number;
}

export interface ClipboardSnapshot {
  hasText: boolean;
  text: string;
  hasImage: boolean;
  imagePng: Buffer | null;
}

type ClipboardReader = () => Promise<ClipboardSnapshot>;

interface DocMutationOutcome<T> {
  changed: boolean;
  value?: unknown;
  result: T;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function argString(args: Record<string, unknown>, key: string, fallback = ''): string {
  const value = args[key];
  return typeof value === 'string' ? value : fallback;
}

function argOptionalString(args: Record<string, unknown>, key: string): string | null {
  const value = args[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function argBool(args: Record<string, unknown>, key: string, fallback = false): boolean {
  const value = args[key];
  return typeof value === 'boolean' ? value : fallback;
}

function isConflictError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const rpc = (e as Error & { rpc?: { data?: unknown; message?: string } }).rpc;
  const data = rpc?.data;
  const kind = isRecord(data) ? data.kind : data;
  if (kind === 'conflict' || kind === 'version_conflict') return true;
  return !!rpc && /conflict|version|stale/i.test(e.message);
}

function preserveDocumentFields(doc: SpaceDocValue, raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.spaces)) return doc;
  const merge = <T extends { id: string }>(items: T[], original: unknown[], update: (item: T, fields: Record<string, unknown>) => unknown) => {
    const byId = new Map(original.filter(isRecord).map((item) => [item.id, item]));
    const known = new Set(original.filter(isRecord).filter((item) => Array.isArray(item.tabs) || isRecord(item.root)).map((item) => item.id));
    return [
      ...items.map((item) => update(item, byId.get(item.id) ?? {})),
      ...original.filter((item) => !isRecord(item) || !known.has(item.id)),
    ];
  };
  return {
    ...raw,
    spaces: merge(doc.spaces, raw.spaces, (space, fields) => ({
      ...fields,
      ...space,
      tabs: merge(space.tabs, Array.isArray(fields.tabs) ? fields.tabs : [], (tab, original) => ({ ...original, ...tab })),
    })),
  };
}

function sanitizeDisplay(display: unknown): {
  fg: string | null;
  bg: string | null;
  cursor: string | null;
  cell: [number, number] | null;
} {
  const out: { fg: string | null; bg: string | null; cursor: string | null; cell: [number, number] | null } =
    {
      fg: null,
      bg: null,
      cursor: null,
      cell: null,
    };
  if (!isRecord(display)) return out;
  const color = (v: unknown): string | null =>
    typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null;
  out.fg = color(display.fg);
  out.bg = color(display.bg);
  out.cursor = color(display.cursor);
  const cell = display.cell;
  if (Array.isArray(cell) && cell.length === 2) {
    const w = Number(cell[0]);
    const h = Number(cell[1]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) out.cell = [Math.round(w), Math.round(h)];
  }
  return out;
}

function bracketedPaste(text: string): Buffer {
  return Buffer.from(`\x1b[200~${text}\x1b[201~`, 'utf8');
}

export class WorldService extends EventEmitter {
  private readonly updatingMachines = new Set<string>();
  private readonly pipePath: string;
  private readonly expectedCoreId: string | null;
  private readonly automationHome?: string;
  private readonly prepareLocalEnvironment?: (env: Record<string, string>) => void;
  private readonly clipboardReader: ClipboardReader;
  private client: CoreClient | null = null;
  private stopped = true;
  private connecting = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private statusChannel: number | null = null;
  private statusDecoder = new StringDecoder('utf8');
  private statusLine = '';
  private readonly replacedDuringRefresh = new Set<string>();
  private factsDuringRefresh = new Map<string, TerminalFacts>();
  private pollTimer: NodeJS.Timeout | null = null;
  private refreshPromise: Promise<void> | null = null;
  private periodicRefresh = false;
  private readonly docQueues = new Map<string, Promise<unknown>>();
  private readonly streams = new Map<string, StreamRecord>();
  private readonly channelToAddress = new Map<number, string>();
  private readonly attachInFlight = new Map<string, Promise<StreamMeta>>();
  private readonly detachEpochs = new Map<string, number>();
  private readonly newRemoteTerminals = new Set<string>();
  private readonly newRemoteTerminalSeen = new Map<string, number>();
  private supportsSizeControl = false;
  private readonly unclaimed = new Map<number, StreamFrame[]>();
  private unclaimedBytes = 0;
  // A single socket read can resolve the RPC and deliver DATA and CLOSE
  // before the awaiting caller gets to register its channel.
  private readonly openingChannels = new Set<Set<number>>();
  private readonly programNames: ReadonlyMap<string, string>;
  private readonly lastActivity = new Map<string, { sig: string; program?: string; created?: number; peerId: string | null; screen?: { identity: string; blocked: boolean; delivered: boolean } }>();
  private hasSnapshot = false;
  private snapshot: WorldSnapshot;
  private logSink: (entry: Record<string, unknown>) => void = () => {};

  constructor({
    programNames,
    pipePath,
    expectedCoreId,
    clipboardReader,
    automationHome,
    prepareLocalEnvironment,
  }: {
    programNames?: ReadonlyMap<string, string>;
    pipePath: string;
    expectedCoreId?: string | null;
    clipboardReader: ClipboardReader;
    automationHome?: string;
    prepareLocalEnvironment?: (env: Record<string, string>) => void;
  }) {
    super();
    this.programNames = programNames ?? new Map();
    this.pipePath = pipePath;
    this.expectedCoreId = expectedCoreId || null;
    this.clipboardReader = clipboardReader;
    this.automationHome = automationHome;
    this.prepareLocalEnvironment = prepareLocalEnvironment;
    this.snapshot = {
      connected: false,
      coreId: null,
      coreVersion: null,
      machines: [],
      terminals: [],
      docs: [],
      updatedAt: Date.now(),
      error: null,
    };
  }

  setLogSink(sink: (entry: Record<string, unknown>) => void): void {
    this.logSink = sink;
  }

  log(event: string, data: Record<string, unknown> = {}): void {
    this.logSink({ area: 'world', event, ...data });
  }

  getSnapshot(): WorldSnapshot {
    return this.snapshot;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    for (const stream of this.streams.values()) {
      try {
        this.client?.closeStream(stream.channel);
      } catch {}
    }
    this.streams.clear();
    this.channelToAddress.clear();
    for (const address of this.attachInFlight.keys()) {
      this.detachEpochs.set(address, (this.detachEpochs.get(address) ?? 0) + 1);
    }
    this.attachInFlight.clear();
    this.newRemoteTerminals.clear();
    this.newRemoteTerminalSeen.clear();
    this.openingChannels.clear();
    this.unclaimed.clear();
    this.unclaimedBytes = 0;
    const client = this.client;
    this.client = null;
    this.statusChannel = null;
    this.factsDuringRefresh.clear();
    if (client) {
      client.removeAllListeners();
      client.close();
    }
  }

  private emitSnapshot(): void {
    this.emit('snapshot', this.snapshot);
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.connecting) return;
    this.connecting = true;
    this.reconnectTimer = null;
    const client = new CoreClient({ pipePath: this.pipePath, expectedCoreId: this.expectedCoreId });
    try {
      const hello = await client.connect();
      if (this.stopped) {
        client.close();
        return;
      }
      this.client = client;
      this.bindClient(client);
      this.onConnected(hello);
      this.startPolling();
      void this.subscribeStatus(client);
      await this.refresh();
    } catch (e) {
      client.removeAllListeners();
      try {
        client.close();
      } catch {}
      this.client = null;
      this.statusChannel = null;
      this.factsDuringRefresh.clear();
      this.snapshot = {
        ...this.snapshot,
        connected: false,
        coreId: null,
        coreVersion: null,
        updatedAt: Date.now(),
        error: errorMessage(e),
      };
      this.emitSnapshot();
      this.emit('connection', { connected: false, error: errorMessage(e) });
      this.log('connect-failed', { error: errorMessage(e) });
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, 1000);
    if (typeof this.reconnectTimer.unref === 'function') this.reconnectTimer.unref();
  }

  private onConnected(hello: CoreHello): void {
    this.supportsSizeControl = Array.isArray(hello.features) && hello.features.includes('size_control');
    const coreId = typeof hello.core?.id === 'string' ? hello.core.id : null;
    const coreVersion = typeof hello.version === 'string' ? hello.version : null;
    // A successful hello does not validate the previous terminal list. Only
    // publish a connected snapshot after the new client has read placement.
    const replaced = coreId !== this.snapshot.coreId;
    if (replaced) {
      this.hasSnapshot = false;
      this.lastActivity.clear();
    }
    this.snapshot = {
      ...this.snapshot,
      ...(replaced ? { machines: [], terminals: [], docs: [] } : {}),
      connected: false,
      coreId,
      coreVersion,
      error: null,
      updatedAt: Date.now(),
    };
    this.log('connected', { coreId, coreVersion });
    this.emit('connection', { connected: true, coreId, coreVersion });
  }

  private bindClient(client: CoreClient): void {
    client.on('stream-data', (channel: number, payload: Buffer) => this.onStreamData(channel, payload));
    client.on('stream-close', (channel: number, reason: unknown) => this.onStreamClose(channel, reason));
    client.on('stream-resize', (channel: number, size: { cols: number; rows: number }) => {
      const address = this.channelToAddress.get(channel);
      if (address) this.emit('stream-resize', { address, ...size });
    });
    client.on('size-control', (channel: number, grid: StreamGrid) => {
      if (client === this.client && grid.cols && grid.rows) this.onStreamData(channel, grid);
    });
    client.on('transport-error', (err: Error) => this.log('transport-error', { error: errorMessage(err) }));
    client.on('close', (info: { reason?: string }) => this.onDisconnected(client, info?.reason || 'closed'));
  }

  private takeUnclaimed(channel: number): StreamFrame[] {
    const chunks = this.unclaimed.get(channel) ?? [];
    this.unclaimed.delete(channel);
    for (const chunk of chunks) this.unclaimedBytes -= frameBytes(chunk);
    return chunks;
  }

  private async subscribeStatus(client: CoreClient): Promise<void> {
    const closed = new Set<number>();
    this.openingChannels.add(closed);
    try {
      const { channel } = await client.request<{ channel?: number }>('events.subscribe');
      if (this.client !== client || typeof channel !== 'number' || channel <= 0) return;
      if (closed.has(channel)) throw new Error('status channel closed while subscribing');
      this.statusChannel = channel;
      this.statusDecoder = new StringDecoder('utf8');
      this.statusLine = '';
      for (const chunk of this.takeUnclaimed(channel)) this.onStreamData(channel, chunk);
    } catch (error) {
      // Older cores or a lost subscription still have terminal-list polling.
      if (this.client === client) this.log('status-subscribe-failed', { error: errorMessage(error) });
    } finally {
      this.openingChannels.delete(closed);
    }
  }

  private mergeTerminalFacts(
    terminal: TerminalInfo,
    facts: TerminalFacts,
  ): TerminalInfo {
    const raw = isRecord(terminal.raw) ? terminal.raw : {};
    const update = facts.status;
    const since = typeof update?.status_ms === 'number' ? update.status_ms : terminal.status_ms;
    const acceptsStatus = !!update && (since ?? 0) >= (terminal.status_ms ?? 0);
    const turn = facts.turn === undefined ? terminal.turn : Math.max(terminal.turn ?? 0, facts.turn);
    const title = facts.title ?? terminal.title;
    if (!acceptsStatus && turn === terminal.turn && title === terminal.title && facts.foreground === undefined) return terminal;
    return {
      ...terminal,
      title,
      ...(facts.lastCwd ? { cwd: facts.lastCwd } : {}),
      ...(acceptsStatus ? {
        status: isRecord(update.status) ? update.status as TerminalStatus : null,
        status_ms: since,
      } : {}),
      turn,
      raw: {
        ...raw,
        ...(acceptsStatus ? update : {}),
        ...(facts.foreground !== undefined ? { foreground: facts.foreground } : {}),
        ...(facts.lastCwd ? { last_cwd: facts.lastCwd } : {}),
        title,
        turn,
      },
    };
  }

  private onStatusData(channel: number, payload: Buffer): void {
    const lines = (this.statusLine + this.statusDecoder.write(payload)).split('\n');
    this.statusLine = lines.pop() ?? '';
    for (const line of lines) {
      let message: unknown;
      try { message = JSON.parse(line); } catch { continue; }
      if (!isRecord(message)) continue;
      if (message.method === 'missed') {
        void this.refresh().catch(() => {});
        continue;
      }
      const event = message.params;
      if (message.method !== 'event' || !isRecord(event) || typeof event.terminal !== 'string') continue;
      let facts: TerminalFacts;
      if (event.type === 'foreground') {
        const leader = event.data;
        if (leader === null) facts = { foreground: null };
        else if (isRecord(leader) && typeof leader.pid === 'number' && Number.isSafeInteger(leader.pid) && leader.pid > 0 &&
            typeof leader.name === 'string' && typeof leader.cwd === 'string' &&
            Array.isArray(leader.argv) && leader.argv.every(arg => typeof arg === 'string')) {
          // Keep the last folder even when the process exits during the same poll.
          facts = { foreground: leader, ...(leader.cwd ? { lastCwd: leader.cwd } : {}) };
        } else continue;
      } else if (!isRecord(event.data)) continue;
      else if (event.type === 'title' && typeof event.data.title === 'string') facts = { title: event.data.title };
      else if (event.type === 'status') facts = { status: event.data };
      else if (event.type === 'turn' && typeof event.data.turn === 'number') facts = { turn: event.data.turn };
      else continue;
      if (this.refreshPromise) {
        this.factsDuringRefresh.set(event.terminal, { ...this.factsDuringRefresh.get(event.terminal), ...facts });
        if (this.replacedDuringRefresh.has(event.terminal)) continue;
      }
      if (!this.snapshot.connected) continue;
      const terminal = this.snapshot.terminals.find(t => t.address === event.terminal);
      if (!terminal) continue;
      const next = this.mergeTerminalFacts(terminal, facts);
      if (next === terminal) continue;
      const terminals = this.snapshot.terminals.map(t => t === terminal ? next : t);
      this.snapshot = { ...this.snapshot, terminals, updatedAt: Date.now() };
      // Animated titles can change many times a second. A title alone
      // doesn't warrant a workspace broadcast or activity notifications.
      if (facts.title !== undefined) {
        this.emit('terminal-title', { address: terminal.address, title: facts.title });
        continue;
      }
      this.trackActivity(terminals);
      this.emitSnapshot();
    }
    try { this.client?.credit(channel, payload.length); } catch { /* Connection closed. */ }
  }

  private onDisconnected(client: CoreClient, reason: string): void {
    if (this.client !== client) return;
    this.client = null;
    this.statusChannel = null;
    this.factsDuringRefresh.clear();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    for (const stream of this.streams.values()) {
      this.emit('stream-closed', {
        address: stream.address,
        channel: stream.channel,
        reason: `core-disconnected:${reason}`,
      });
    }
    this.streams.clear();
    this.channelToAddress.clear();
    for (const address of this.attachInFlight.keys()) {
      this.detachEpochs.set(address, (this.detachEpochs.get(address) ?? 0) + 1);
    }
    this.attachInFlight.clear();
    this.newRemoteTerminals.clear();
    this.newRemoteTerminalSeen.clear();
    this.openingChannels.clear();
    this.unclaimed.clear();
    this.unclaimedBytes = 0;
    this.snapshot = {
      ...this.snapshot,
      connected: false,
      updatedAt: Date.now(),
      error: `core connection ${reason}`,
    };
    this.log('disconnected', { reason });
    this.emit('connection', { connected: false, error: reason });
    this.emitSnapshot();
    this.scheduleReconnect();
  }

  private startPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => {
      if (!this.stopped && this.client?.isConnected && !this.refreshPromise) {
        void this.refresh(true).catch((e) => this.log('poll-error', { error: errorMessage(e) }));
      }
    }, 800);
    if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
  }

  refresh(periodic = false): Promise<void> {
    // Explicit reads must not join a timer tick that can skip remote reads.
    if (!periodic && this.refreshPromise && this.periodicRefresh) {
      return this.refreshPromise.then(() => this.refresh());
    }
    if (this.refreshPromise) return this.refreshPromise;
    this.periodicRefresh = periodic;
    const promise = this.doRefresh(periodic)
      .catch((e) => {
        this.log('refresh-failed', { error: errorMessage(e) });
        throw e;
      })
      .finally(() => {
        if (this.refreshPromise === promise) {
          this.replacedDuringRefresh.clear();
          this.periodicRefresh = false;
          this.refreshPromise = null;
        }
      });
    this.refreshPromise = promise;
    return promise;
  }

  private async fetchDoc(machine: string | null): Promise<MachineDoc> {
    const client = this.client;
    if (!client?.isConnected) return { machine, spaces: [], error: 'core not connected' };
    try {
      const result = await client.request<RawDocResult>('doc.get', {
        name: 'herdr-app',
        on: machine || null,
      });
      const doc = normalizeDoc(result?.value);
      return { machine, spaces: doc.spaces };
    } catch (e) {
      return { machine, spaces: [], error: errorMessage(e) };
    }
  }

  private async adoptLabeled(client: CoreClient, doc: MachineDoc, terminals: TerminalInfo[], peers: RawMachineView[]) {
    if (doc.error) return;
    const machine = doc.machine;
    const candidates = terminals.filter(t => t.machine === machine && t.state === 'live' &&
      Number.isSafeInteger(t.created_ms) && t.labels['herdr.space']);
    if (!candidates.length) return;
    const bindings = (spaces: SpaceDoc[]) => spaces.flatMap(s => s.tabs.flatMap(tab => listPanes(tab.root)));
    const panes = bindings(doc.spaces);
    const pending = candidates.filter(t => {
      const pane = panes.find(p => p.content.terminal === t.id);
      return !pane || (pane.id === 'adopt:p:' + t.id && isRecord(t.raw) && t.raw.keep === false);
    });
    if (!pending.length) return;
    const peerId = peers.find(m => m.name === machine && m.state === 'connected')?.id;
    if (machine && !peerId) return;
    const verify = async () => {
      const fresh = await client.request<RawListResult>('terminal.list', { all: false });
      if (client !== this.client || !client.isConnected || (machine && !fresh.machines?.some(m =>
        m.name === machine && m.state === 'connected' && m.id === peerId))) throw Error('Machine changed during placement');
      return fresh.terminals.filter(t => t.state === 'live' && t.labels?.['herdr.space'] && pending.some(c =>
        t.address === c.address && t.created_ms === c.created_ms && t.labels?.['herdr.space'] === c.labels['herdr.space'] &&
        t.labels?.['herdr.tab'] === c.labels['herdr.tab']));
    };
    const changed = await this.withDoc(machine, async (latest, raw) => {
      if (raw != null && (!isRecord(raw) || !Array.isArray(raw.spaces))) throw Error('Unreadable desktop document');
      let changed = false;
      for (const t of await verify()) {
        const space = t.labels?.['herdr.space'];
        if (space && adoptTerminal(latest, localTerminalId(t.address), space, t.labels?.['herdr.tab'], terminalFolder(t) ?? '', t.labels))
          changed = true;
      }
      return { changed, result: changed };
    });
    if (changed) {
      const saved = await this.fetchDoc(machine);
      if (saved.error) return;
      doc.spaces = saved.spaces;
    }
    // Only retain confirmed placements. Serialize with park/close, outside
    // the retryable write, so conflicts and failed writes cannot change keep.
    await this.withDoc(machine, async latest => {
      const placed = bindings(latest.spaces);
      for (const t of await verify()) {
        const id = localTerminalId(t.address);
        if (t.keep === false && placed.some(p => p.content.terminal === id && p.id === 'adopt:p:' + id))
          await client.request('terminal.keep', { terminal: t.address, keep: true });
      }
      return { changed: false, result: undefined };
    });
  }

  private async doRefresh(periodic: boolean): Promise<void> {
    const client = this.client;
    if (!client?.isConnected) return;
    this.factsDuringRefresh.clear();
    const list = await client.request<RawListResult>('terminal.list', { all: false });
    if (this.client !== client) return;
    const rawMachines = Array.isArray(list.machines) ? list.machines : [];
    const machines: MachineInfo[] = rawMachines.map((m) => ({
      name: String(m.name),
      target: typeof m.target === 'string' ? m.target : null,
      host: typeof m.host === 'string' ? m.host : null,
      via: m.via === true,
      temporary: m.temporary === true,
      session: typeof m.session === 'string' ? m.session : null,
      connected: m.state === 'connected',
      version: typeof m.version === 'string' ? m.version : null,
      state: typeof m.state === 'string' ? m.state : null,
      error: typeof m.why === 'string' ? m.why : null,
      raw: m,
    }));
    const rawTerminals = Array.isArray(list.terminals) ? list.terminals : [];
    const terminals: TerminalInfo[] = rawTerminals.map((t) => {
      const parsed = parseAddress(String(t.address));
      const labels: Record<string, string> = {};
      if (isRecord(t.labels)) {
        for (const [k, v] of Object.entries(t.labels)) {
          if (typeof v === 'string') labels[k] = v;
        }
      }
      return {
        address: String(t.address),
        id: parsed.localId,
        parent: typeof t.parent === 'string' ? t.parent : null,
        template: typeof t.template === 'string' ? t.template : null,
        machine: parsed.machine,
        name: typeof t.name === 'string' ? t.name : null,
        title: typeof t.title === 'string' ? t.title : null,
        cwd: terminalFolder(t),
        argv: Array.isArray(t.argv) ? t.argv.filter((x): x is string => typeof x === 'string') : [],
        labels,
        state: typeof t.state === 'string' ? t.state : undefined,
        reason: typeof t.reason === 'string' ? t.reason : null,
        exit_code: typeof t.exit_code === 'number' ? t.exit_code : null,
        status: isRecord(t.status) ? (t.status as TerminalStatus) : null,
        status_ms: typeof t.status_ms === 'number' ? t.status_ms : null,
        turn: typeof t.turn === 'number' ? t.turn : undefined,
        created_ms: typeof t.created_ms === 'number' ? t.created_ms : undefined,
        raw: t,
      };
    });

    for (const t of terminals) {
      if (t.state !== 'finished') continue;
      this.newRemoteTerminals.delete(t.address);
      this.newRemoteTerminalSeen.delete(t.address);
    }
    // Address-only events on a fresh connection belong to that connection.
    // During a live poll, fence replacements at the list reply. Later reports
    // belong to the new terminal and must wait for its placement to publish.
    const changedPeers = new Set<string | null>();
    if (this.snapshot.connected) {
      const prior = new Map(this.snapshot.terminals.map(t => [t.address, t]));
      for (const terminal of terminals) {
        const old = prior.get(terminal.address);
        prior.delete(terminal.address);
        if (!old || old.created_ms !== terminal.created_ms || old.state !== terminal.state ||
            old.cwd !== terminal.cwd) changedPeers.add(terminal.machine);
        if (!old || (old.created_ms === terminal.created_ms &&
            terminalPeerId(this.snapshot.machines, old.machine) === terminalPeerId(machines, terminal.machine))) continue;
        this.factsDuringRefresh.delete(terminal.address);
        this.replacedDuringRefresh.add(terminal.address);
      }
      for (const [address, removed] of prior) {
        changedPeers.add(removed.machine);
        this.replacedDuringRefresh.add(address);
      }
    }
    const liveAddresses = new Set(terminals.filter(t => t.state !== 'finished').map((terminal) => terminal.address));
    const now = Date.now();
    for (const address of [...this.newRemoteTerminals]) {
      const seen = this.newRemoteTerminalSeen.get(address) ?? 0;
      if (!liveAddresses.has(address) && now - seen > 30_000) {
        this.newRemoteTerminals.delete(address);
        this.newRemoteTerminalSeen.delete(address);
      }
    }

    // doc.get transfers the whole document over SSH. On an intermediate timer
    // tick reuse a complete projection only while its inputs remain stable.
    const remoteDoc = (name: string) => {
      const peer = terminalPeerId(machines, name);
      const previous = this.snapshot.docs.find(doc => doc.machine === name);
      if (periodic && this.snapshot.connected && peer && peer === terminalPeerId(this.snapshot.machines, name) &&
          !changedPeers.has(name) && previous?.polledAt && now >= previous.polledAt &&
          now - previous.polledAt < 1200 && !previous.error && !previous.omittedSpaces?.length &&
          !previous.spaces.some(space => space.omitted?.length)) return previous;
      return this.fetchDoc(name);
    };
    const docs: MachineDoc[] = [];
    const connectedMachines = machines.filter((m) => m.connected).map((m) => m.name);
    const [localDoc, ...remoteDocs] = await Promise.all([
      this.fetchDoc(null),
      ...connectedMachines.map(remoteDoc),
    ]);
    if (localDoc) docs.push(localDoc);
    for (const d of remoteDocs) docs.push(d);

    if (this.client !== client) return;
    const freshDocs = docs.filter(doc => doc.polledAt === undefined);
    await Promise.all(freshDocs.map(doc => this.adoptLabeled(client, doc, terminals, rawMachines)
      .catch(error => this.log('terminal-adoption-failed', { machine: doc.machine, error: errorMessage(error) }))));
    if (this.client !== client) return;
    const currentTerminals = terminals.map(terminal => {
      const facts = this.factsDuringRefresh.get(terminal.address);
      return facts ? this.mergeTerminalFacts(terminal, facts) : terminal;
    });
    this.factsDuringRefresh.clear();

    // Resolve stale bindings before a Layout can mount or attach them.
    const folders = new Map(currentTerminals.filter(t => t.state !== 'finished').map(t => [t.address, t.cwd]));
    for (const doc of freshDocs) {
      const original = doc.spaces;
      doc.spaces = visibleSpaces(original, id => {
        const address = qualifyAddress(doc.machine, id);
        return liveAddresses.has(address) || this.newRemoteTerminals.has(address);
      });
      if (doc.machine && !doc.error) {
        doc.polledAt = Date.now();
        if (original.length !== doc.spaces.length) {
          const visible = new Set(doc.spaces.map(space => space.id));
          doc.omittedSpaces = original.filter(space => !visible.has(space.id)).map(space => space.id);
        }
      }
      for (const space of doc.spaces) {
        const first = space.tabs[0];
        const root = first && listPanes(first.root)[0]?.content.terminal;
        if (root) space.folder = folders.get(qualifyAddress(doc.machine, root)) || space.folder;
      }
    }
    const newSnapshot: WorldSnapshot = {
      ...this.snapshot,
      connected: true,
      machines,
      terminals: currentTerminals,
      docs,
      updatedAt: Date.now(),
      error: null,
    };
    for (const address of this.replacedDuringRefresh) {
      if (this.streams.has(address) || this.attachInFlight.has(address)) {
        this.attachInFlight.delete(address);
        this.closeStreamForAddress(address, 'terminal-closed');
      }
    }
    this.snapshot = newSnapshot;
    this.trackActivity(currentTerminals);
    this.hasSnapshot = true;
    this.emitSnapshot();
  }

  private processIdentity(t: TerminalInfo) {
    const raw = isRecord(t.raw) ? t.raw : {};
    const peerId = terminalPeerId(this.snapshot.machines, t.machine);
    const foreground = isRecord(raw.foreground) ? raw.foreground.pid : null;
    return { peerId, pid: raw.pid, foreground: foreground ?? null };
  }

  observeActivity(row: AgentActivityObservation, attention: boolean): void {
    if (!row?.coreId || row.coreId !== this.snapshot.coreId || !this.snapshot.connected ||
        typeof row.harness !== 'string' || !['working', 'idle', 'blocked'].includes(row.state)) return;
    const t = this.snapshot.terminals.find(item => item.address === row.address);
    const previous = this.lastActivity.get(row.address);
    if (!t || t.status || t.state !== 'live' || !previous || !Number.isSafeInteger(row.createdMs) ||
        t.created_ms !== row.createdMs || previous.created !== row.createdMs) return;
    const { peerId, pid, foreground } = this.processIdentity(t);
    if ((t.machine !== null && !peerId) || peerId !== row.peerId || !(row.pid > 0) ||
        pid !== row.pid || foreground !== row.foregroundPid) return;
    const program = notificationProgram({ ...t, status: { app: row.harness } }, this.programNames);
    const identity = JSON.stringify([peerId, pid, foreground, program ?? row.harness]);
    const prior = previous.screen;
    const blocked = row.state === 'blocked';
    if (prior?.identity === identity && prior.blocked === blocked) return;
    const delivered = blocked && attention === true && prior?.identity === identity;
    previous.screen = { identity, blocked, delivered };
    if (!delivered) return;
    this.emit('terminal-note', {
      terminalAddress: t.address, terminalCreatedMs: t.created_ms,
      category: 'blocked', title: `${program ?? 'Agent'} needs attention`, tone: 'warning',
    });
  }

  private trackActivity(terminals: TerminalInfo[]): void {
    const seen = new Set<string>();
    for (const t of terminals) {
      seen.add(t.address);
      const statusState = t.status?.state ? String(t.status.state) : '';
      const sig = `${t.state || ''}:${statusState}:${t.reason || ''}`;
      const previous = this.lastActivity.get(t.address);
      // Some updates omit the app, and core may clear status at exit.
      const peerId = terminalPeerId(this.snapshot.machines, t.machine);
      const sameTerminal = previous && previous.created === t.created_ms && previous.peerId === peerId;
      const program = notificationProgram(t, this.programNames)
        ?? (sameTerminal && !t.status?.app && (statusState || t.state === 'finished') ? previous.program : undefined);
      const screen = sameTerminal ? previous.screen : undefined;
      this.lastActivity.set(t.address, { sig, program, created: t.created_ms, peerId,
        screen: t.status || t.state !== 'live' ? undefined : screen });
      if (statusState === 'blocked' && screen?.delivered && t.state === 'live') {
        const { pid, foreground } = this.processIdentity(t);
        if (screen.identity === JSON.stringify([peerId, pid, foreground, program ?? t.status?.app])) continue;
      }
      if (!this.hasSnapshot || previous === undefined || (sameTerminal && previous.sig === sig)) continue;
      if (
        t.state === 'live' &&
        (statusState === 'done' || statusState === 'blocked' || statusState === 'error')
      ) {
        const event = statusState === 'done' ? 'finished' : statusState === 'blocked' ? 'needs attention' : 'reported an error';
        this.emit('terminal-note', {
          terminalAddress: t.address,
          terminalCreatedMs: t.created_ms,
          ...(t.parent && {
            body: `${t.name || t.template || t.address} · Helper of ${t.parent}`,
          }),
          category: statusState,
          title: `${program ?? 'Agent'} ${event}`,
          tone: statusState === 'error' ? 'error' : statusState === 'blocked' ? 'warning' : 'success',
        });
      } else if (t.state === 'finished') {
        this.emit('terminal-note', {
          terminalAddress: t.address,
          terminalCreatedMs: t.created_ms,
          category: 'exit',
          title: `${program ?? 'Terminal'} exited`,
          tone: 'info',
        });
      }
    }
    for (const address of [...this.lastActivity.keys()]) {
      if (!seen.has(address)) this.lastActivity.delete(address);
    }
  }

  private withDoc<T>(
    machine: string | null,
    mutate: (doc: SpaceDocValue, raw: unknown) => DocMutationOutcome<T> | Promise<DocMutationOutcome<T>>,
    signal?: AbortSignal,
  ): Promise<T> {
    const key = machine || '';
    const previous = this.docQueues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(() => this.performDocMutation(machine, mutate, signal));
    this.docQueues.set(
      key,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  private async performDocMutation<T>(
    machine: string | null,
    mutate: (doc: SpaceDocValue, raw: unknown) => DocMutationOutcome<T> | Promise<DocMutationOutcome<T>>,
    signal?: AbortSignal,
  ): Promise<T> {
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    for (let attempt = 0; attempt < 6; attempt++) {
      signal?.throwIfAborted();
      const got = await client.request<RawDocResult>('doc.get', { name: 'herdr-app', on: machine || null });
      signal?.throwIfAborted();
      const doc = structuredClone(normalizeDoc(got?.value));
      const outcome = await mutate(doc, got?.value);
      signal?.throwIfAborted();
      if (!outcome.changed) {
        return outcome.result;
      }
      const value = outcome.value === doc || outcome.value === undefined ? preserveDocumentFields(doc, got?.value) : outcome.value;
      try {
        await client.request('doc.set', {
          name: 'herdr-app',
          on: machine || null,
          value,
          version: got?.version ?? 0,
        });
        return outcome.result;
      } catch (e) {
        if (isConflictError(e)) continue;
        if (isRecord(e) && e.rpc) throw e;
        throw new AutomationError('outcome_unknown', 'Core did not acknowledge the shared document write', { stage: 'commit' });
      }
    }
    throw new AutomationError('conflict', 'Shared document changed repeatedly', { stage: 'commit' });
  }

  private async refreshAfterMutation(): Promise<boolean> {
    try {
      await this.refreshPromise?.catch(() => {});
      await this.refresh();
      return true;
    } catch { return false; }
  }

  private async currentDocSpaces(machine: string | null): Promise<SpaceDoc[]> {
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    const got = await client.request<RawDocResult>('doc.get', { name: 'herdr-app', on: machine || null });
    return normalizeDoc(got?.value).spaces;
  }

  private async runTerminal({
    machine,
    cwd,
    inheritedCwd,
    labels,
    argv,
    env,
  }: {
    machine: string | null;
    cwd?: string;
    inheritedCwd?: boolean;
    labels: Record<string, string>;
    argv?: string[];
    env?: Record<string, string>;
  }): Promise<RawTerminal> {
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    const params: Record<string, unknown> = {
      labels,
      keep: true,
      no_notify: true,
      no_parent: true,
    };
    if (machine) params.on = machine;
    if (cwd) params.cwd = cwd;
    const cleanEnv = Object.fromEntries(Object.entries(env ?? {}).filter(([key]) =>
      !['PLUG', 'PLUG_CLI', 'PLUG_HOME', 'PLUG_PANE_ID', 'PLUG_SPACE_ID', 'PLUG_TAB_ID', 'HC_TERMINAL_ID'].includes(key.toUpperCase())));
    if (!machine && this.automationHome && labels['plug.pane']) {
      Object.assign(cleanEnv, {
        PLUG_HOME: this.automationHome,
        PLUG_PANE_ID: labels['plug.pane'],
        PLUG_SPACE_ID: labels['plug.space'],
        PLUG_TAB_ID: labels['plug.tab'],
      });
      this.prepareLocalEnvironment?.(cleanEnv);
    }
    if (argv && argv.length) params.argv = argv;
    if (Object.keys(cleanEnv).length) params.env = cleanEnv;
    const launch = async () => {
      try {
        return await client.request<RawTerminal>('terminal.run', params);
      } catch (error) {
        const data = isRecord(error) && isRecord(error.rpc) && isRecord(error.rpc.data) ? error.rpc.data : null;
        const message = data && typeof data.message === 'string' ? data.message : errorMessage(error);
        if (inheritedCwd && cwd && cwd !== this.defaultFolder(machine) && data?.kind === 'spawn_failed' &&
          /\(os error 267\)|\bENOTDIR\b/.test(message)) {
          const home = this.defaultFolder(machine);
          if (home) params.cwd = home;
          else delete params.cwd;
          return client.request<RawTerminal>('terminal.run', params);
        }
        throw error;
      }
    };
    const run = await launch().catch((error: unknown) => {
      if (isRecord(error) && error.rpc) {
        const data = isRecord(error.rpc) && isRecord(error.rpc.data) ? error.rpc.data : {};
        throw new AutomationError('launch_failed', 'Core rejected the terminal launch', { core: data });
      }
      throw new AutomationError('outcome_unknown', 'Core did not acknowledge terminal launch', { stage: 'launch' });
    });
    if (!run || typeof run.address !== 'string') throw new Error('terminal.run returned no address');
    if (machine) {
      this.newRemoteTerminals.add(run.address);
      this.newRemoteTerminalSeen.set(run.address, Date.now());
    }
    return run;
  }

  private async handleCreateFailure(
    error: unknown, machine: string | null, spaceId: string, tabId: string, paneId: string, localId: string,
  ): Promise<void> {
    const terminal = qualifyAddress(machine, localId);
    if (error instanceof AutomationError && error.code === 'outcome_unknown') {
      const spaces = await this.currentDocSpaces(machine).catch(() => null);
      const hit = spaces && findPaneInDoc({ spaces }, spaceId, tabId, paneId);
      if (hit?.pane.content.terminal === localId) return;
      throw new AutomationError('outcome_unknown', 'Launch confirmed but structure commit is unknown', {
        stage: 'commit', launched: true, terminal, spaceId, tabId, paneId,
      });
    }
    const cleaned = await this.killTerminalQuiet(terminal);
    throw new AutomationError('partial_effect', 'The program launched but the structure was not created', {
      stage: 'commit', launched: true, terminal, cleaned, cause: error instanceof AutomationError ? error.code : 'rejected',
    });
  }

  private async killTerminalQuiet(address: string): Promise<boolean> {
    const client = this.client;
    if (!client?.isConnected) return false;
    try {
      await client.request('terminal.kill', { terminal: address });
      return true;
    } catch (e) {
      this.log('kill-quiet-failed', { address, error: errorMessage(e) });
      return false;
    } finally {
      this.newRemoteTerminals.delete(address);
      this.newRemoteTerminalSeen.delete(address);
    }
  }

  async automationTerminal(
    target: import('../shared/automation').Target,
    operation: 'process' | 'read' | 'keys' | 'input' | 'run',
    value: number | string | string[] | Buffer,
    signal: AbortSignal,
    started: () => void,
  ): Promise<unknown> {
    const { machine, spaceId, tabId, paneId, terminal } = target;
    const client = this.client;
    if (!client?.isConnected) throw new AutomationError('unavailable', 'Core is disconnected');
    if (!terminal) throw new AutomationError('target_gone', 'Pane has no terminal');
    const checkBinding = async () => {
      const hit = findPaneInDoc({ spaces: await this.currentDocSpaces(machine) }, spaceId, tabId ?? '', paneId ?? '');
      if (client !== this.client || !hit?.pane.content.terminal || qualifyAddress(machine, hit.pane.content.terminal) !== terminal) {
        throw new AutomationError('target_gone', 'Pane binding changed');
      }
    };
    await checkBinding();
    signal.throwIfAborted();
    if (operation === 'process') {
      const t = await client.request<RawTerminal>('terminal.get', { terminal });
      signal.throwIfAborted();
      if (client !== this.client || t?.address !== terminal || t.state !== 'live')
        throw new AutomationError('target_gone', 'The terminal has exited or changed');
      // A PID belongs to the target machine. Never look it up on the Plug host.
      const leader = isRecord(t.foreground) ? t.foreground : null;
      const argv = (args: unknown) => Array.isArray(args) && args.every(a => typeof a === 'string') ? args : null;
      return {
        source: 'core', machine, terminal, pid: typeof t.pid === 'number' ? t.pid : null,
        cwd: typeof t.cwd === 'string' ? t.cwd : null, argv: argv(t.argv),
        foreground: leader && typeof leader.pid === 'number' ? {
          pid: leader.pid, name: typeof leader.name === 'string' ? leader.name : null,
          cwd: typeof leader.cwd === 'string' ? leader.cwd : null, argv: argv(leader.argv),
        } : null,
        capabilities: { processGroupMembers: false, tty: false },
      };
    }
    if (operation === 'read') {
      const output = await client.request<{ text?: string; output?: string }>('terminal.read', { terminal, lines: value });
      const text = output.text ?? output.output ?? '';
      return { source: 'core', terminal, lines: value, text: text.slice(-200000), truncated: text.length > 200000 };
    }
    if (operation === 'input' && !this.streams.has(terminal)) {
      // A missing renderer must not turn literal input into terminal.send (which submits).
      // A resumed, zero-grid viewer leaves the current grid intact. Never publish it to the renderer.
      const closed = new Set<number>();
      this.openingChannels.add(closed);
      let channel: number | undefined;
      try {
        const attached = await client.request<RawAttachResult>('terminal.attach', {
          terminal, observe: false, resumed: true, cols: 0, rows: 0, history: 0,
        }, signal).catch(error => {
          signal.throwIfAborted();
          const kind = isRecord(error) && isRecord(error.rpc) && isRecord(error.rpc.data) && error.rpc.data.kind;
          if (kind === 'not_found' || kind === 'finished')
            throw new AutomationError('target_gone', 'Terminal unavailable');
          throw new AutomationError('unavailable', 'Could not attach a temporary input stream');
        });
        if (!Number.isInteger(attached?.channel) || attached.channel <= 0) {
          throw new AutomationError('unavailable', 'Core did not open a writable stream');
        }
        channel = attached.channel;
        if (attached.terminal?.address !== terminal || attached.terminal.state !== 'live')
          throw new AutomationError('target_gone', 'Terminal unavailable');
        await checkBinding();
        signal.throwIfAborted();
        if (!client.isConnected || closed.has(channel))
          throw new AutomationError('target_gone', 'Input stream closed');
        started();
        try {
          client.sendData(channel, value as Buffer);
        } catch {
          throw new AutomationError('outcome_unknown', 'Inspect the terminal before retrying input');
        }
        return { terminal, delivered: true };
      } finally {
        this.openingChannels.delete(closed);
        if (channel !== undefined && client === this.client) {
          this.takeUnclaimed(channel);
          if (client.isConnected && !closed.has(channel)) {
            try { client.closeStream(channel); } catch { /* Disconnect retires the channel. */ }
          }
        }
      }
    }
    started();
    if (operation === 'keys' || operation === 'run') {
      try {
        // Core may hold a prompt for a draft beyond the ordinary RPC timeout.
        if (operation === 'keys') await client.request('terminal.keys', { terminal, keys: value }, signal);
        else await client.request('terminal.send', { terminal, text: value }, signal);
      } catch (error) {
        if (isRecord(error) && isRecord(error.rpc) && isRecord(error.rpc.data)) {
          const kind = error.rpc.data.kind;
          if (kind === 'blocked') throw new AutomationError('blocked', 'Resolve the pending dialog before sending input');
          if (kind === 'not_found' || kind === 'finished') throw new AutomationError('target_gone', 'Terminal unavailable');
        }
        throw new AutomationError('outcome_unknown', 'Input may have arrived. Inspect the terminal before retrying');
      }
    }
    if (operation === 'input') this.sendInput(terminal, value as Buffer);
    return { terminal, delivered: true };
  }

  private defaultFolder(machine: string | null, requested?: string | null): string | undefined {
    if (requested) return requested;
    if (machine) return undefined;
    return os.homedir();
  }

  private spaceFolder(machine: string | null, spaceId: unknown) {
    return this.snapshot.docs.find(doc => doc.machine === machine)?.spaces.find(s => s.id === spaceId)?.folder;
  }

  private async creationFolder(machine: string | null, requested: string | null, source: unknown, fallback?: string | null) {
    if (requested) return requested;
    let inherited = fallback;
    if (isRecord(source)) {
      const { spaceId, tabId, paneId, address } = source;
      if (typeof address !== 'string' || parseAddress(address).machine !== machine) {
        throw new AutomationError('target_gone', 'Creation source machine or address changed');
      }
      const verify = async () => {
        const space = (await this.currentDocSpaces(machine)).find((entry) => entry.id === spaceId);
        const tab = space?.tabs.find((entry) => entry.id === tabId);
        const pane = tab && listPanes(tab.root).find((entry) => entry.id === paneId);
        if (!pane?.content.terminal || qualifyAddress(machine, pane.content.terminal) !== address) {
          throw new AutomationError('target_gone', 'Creation source pane changed');
        }
      };
      const client = this.client;
      if (!client?.isConnected) throw new Error('core not connected');
      const terminal = await client.request<RawTerminal>('terminal.get', { terminal: address });
      if (!terminal || terminal.address !== address || terminal.state === 'finished') {
        throw new AutomationError('target_gone', 'Creation source terminal changed');
      }
      await verify();
      inherited = terminalFolder(terminal) || this.spaceFolder(machine, spaceId) || fallback;
    }
    if (inherited && !machine) {
      try {
        if (!(await stat(inherited)).isDirectory()) inherited = null;
      } catch (error) {
        if (isRecord(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) inherited = null;
        else throw error;
      }
    }
    return this.defaultFolder(machine, inherited);
  }

  async action(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (name) {
      case 'space.new':
        return this.actionSpaceNew(args);
      case 'space.close':
        return this.closeStructure('space', args);
      case 'space.rename':
        return this.actionSpaceRename(args);
      case 'space.move_block':
        return this.actionSpaceMoveBlock(args);
      case 'space.move':
        return this.actionSpaceMove(args);
      case 'tab.new':
        return this.actionTabNew(args);
      case 'tab.close':
        return this.closeStructure('tab', args);
      case 'tab.move':
        return this.actionTabMove(args);
      case 'tab.rename':
        return this.actionTabRename(args);
      case 'pane.rename':
        return this.actionPaneRename(args);
      case 'pane.split':
        return this.actionPaneSplit(args);
      case 'pane.close':
        return this.closeStructure('pane', args);
      case 'terminal.kill':
        return this.actionTerminalKill(args);
      case 'terminal.keep':
      case 'terminal.park':
        return this.actionHelperPlacement(args, name === 'terminal.park');
      case 'terminal.pin': {
        const address = argString(args, 'address');
        const client = this.client;
        if (!client?.isConnected) throw new Error('core not connected');
        if (!this.snapshot.terminals.some((terminal) => terminal.address === address && terminal.state !== 'finished')) {
          throw new Error('Agent is no longer available');
        }
        await client.request('terminal.label', {
          terminal: address,
          labels: { 'herdr.pinned': args.pinned === true ? '1' : '' },
        });
        return { ok: true, refreshed: await this.refreshAfterMutation() };
      }
      case 'terminal.paste':
        return this.pasteInto(args, 'text');
      case 'terminal.paste_image':
        return this.pasteInto(args, 'image');
      case 'machine.suggestions':
        return sshSuggestions(this.snapshot.machines);
      case 'machine.updates':
        return this.snapshot.machines.filter(m => olderCore(m.version, this.snapshot.coreVersion)).map(m => m.name);
      case 'machine.update': {
        const machine = argString(args, 'name');
        if (!this.client?.isConnected) throw new Error('core not connected');
        if (this.updatingMachines.has(machine)) throw new Error('Update already in progress');
        this.updatingMachines.add(machine);
        try {
          const entry = this.snapshot.machines.find(m => m.name === machine);
          const version = this.snapshot.coreVersion;
          const id = isRecord(entry?.raw) ? entry.raw.id : null;
          const client = this.client;
          const result = await updateMachine(entry, version, this.pipePath, async () => {
            if (!id) return false;
            for (const delay of [0, 500, 1000, 2000, 3000, 4000]) {
              if (delay) await new Promise(resolve => setTimeout(resolve, delay));
              if (!client.isConnected) return false;
              const list = await client.request<{ machines: RawMachineView[] }>('machine.list', {}, 2000)
                .catch(() => null);
              const current = list?.machines.find(m => m.name === machine);
              if (current && current.id !== id) return false;
              if (current?.state === 'connected' && current.version === version) return true;
            }
            return false;
          });
          await this.refresh().catch(e => this.log('machine-update-refresh-failed', { machine, error: errorMessage(e) }));
          return result;
        } finally {
          this.updatingMachines.delete(machine);
        }
      }
      case 'machine.rename': {
        if (!this.client?.isConnected) throw new Error('core not connected');
        const machine = argString(args, 'name');
        const new_name = argString(args, 'newName').trim();
        await this.client.request('machine.rename', { machine, new_name });
        await this.refresh();
        return { ok: true };
      }
      case 'machine.add':
        return this.actionMachineAdd(args);
      case 'machine.exec': {
        const machine = argString(args, 'machine');
        const argv = args.argv;
        if (!machine || !Array.isArray(argv) || !argv.length || argv.some((value) => typeof value !== 'string')) {
          throw new AutomationError('invalid_params', 'Remote exec requires a machine and argument array');
        }
        const client = this.client;
        if (!client?.isConnected || !this.snapshot.machines.some((entry) => entry.name === machine && entry.connected)) {
          throw new AutomationError('unavailable', 'Remote machine is unavailable');
        }
        const timeout = args.write === true ? 60 : 10;
        const result = await client.request<{
          code: number | null; stdout: string; stderr: string; timed_out: boolean; truncated: boolean;
        }>('machine.exec', { on: machine, argv, timeout }, (timeout + 5) * 1000);
        return {
          ...result,
          stdout: Buffer.from(result.stdout, 'base64').toString('utf8'),
          stderr: Buffer.from(result.stderr, 'base64').toString('utf8'),
        };
      }
      case 'machine.remove':
        return this.actionMachineRemove(args);
      case 'world.refresh':
        await this.refresh();
        return { ok: true };
      default:
        throw new Error(`unknown action: ${name}`);
    }
  }

  private async actionSpaceNew(args: Record<string, unknown>): Promise<unknown> {
    if (args.automationSignal instanceof AbortSignal) args.automationSignal.throwIfAborted();
    const machine = argOptionalString(args, 'machine');
    const requestedFolder = argOptionalString(args, 'folder');
    const name = argString(args, 'name', '');
    const folder = await this.creationFolder(machine, requestedFolder, args.source);
    if (args.automationSignal instanceof AbortSignal) args.automationSignal.throwIfAborted();
    const argv = Array.isArray(args.argv)
      ? args.argv.filter((x): x is string => typeof x === 'string')
      : undefined;
    const env = isRecord(args.env)
      ? Object.fromEntries(
          Object.entries(args.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : undefined;
    const spaceId = newId('sp');
    const tabId = newId('tb');
    const paneId = newId('p');
    const term = await this.runTerminal({
      machine,
      cwd: folder,
      inheritedCwd: !requestedFolder,
      argv,
      env,
      labels: { 'plug.space': spaceId, 'plug.tab': tabId, 'plug.pane': paneId },
    });
    const localId = localTerminalId(String(term.address));
    try {
      await this.withDoc(machine, (doc) => {
        const block: PaneBlock = {
          id: paneId,
          type: 'block',
          content: { terminal: localId },
          size: { weight: 1 },
        };
        const space: SpaceDoc = {
          id: spaceId,
          name,
          folder: typeof term.cwd === 'string' ? term.cwd : folder || '',
          tabs: [
            {
              id: tabId,
              name: '',
              root: { id: tabId, type: 'row', children: [block] },
            },
          ],
        };
        doc.spaces.push(space);
        return { changed: true, value: doc, result: true };
      });
    } catch (e) {
      await this.handleCreateFailure(e, machine, spaceId, tabId, paneId, localId);
    }
    const refreshed = await this.refreshAfterMutation();
    return { spaceId, tabId, paneId, terminal: term, refreshed };
  }

  private async actionTabNew(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const requestedFolder = argOptionalString(args, 'folder');
    const name = argString(args, 'name', '');
    const argv = Array.isArray(args.argv)
      ? args.argv.filter((x): x is string => typeof x === 'string')
      : undefined;
    const env = isRecord(args.env)
      ? Object.fromEntries(
          Object.entries(args.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : undefined;
    const spaces = await this.currentDocSpaces(machine);
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) throw new Error(`space not found: ${spaceId}`);
    if (args.automationSignal instanceof AbortSignal) args.automationSignal.throwIfAborted();
    const folder = await this.creationFolder(machine, requestedFolder, args.source, this.spaceFolder(machine, spaceId) || space.folder);
    if (args.automationSignal instanceof AbortSignal) args.automationSignal.throwIfAborted();
    const tabId = newId('tb');
    const paneId = newId('p');
    const term = await this.runTerminal({
      machine,
      cwd: folder,
      inheritedCwd: !requestedFolder,
      argv,
      env,
      labels: { 'plug.space': spaceId, 'plug.tab': tabId, 'plug.pane': paneId },
    });
    const localId = localTerminalId(String(term.address));
    try {
      await this.withDoc(machine, (doc) => {
        const target = doc.spaces.find((s) => s.id === spaceId);
        if (!target) throw new Error(`space not found: ${spaceId}`);
        const block: PaneBlock = {
          id: paneId,
          type: 'block',
          content: { terminal: localId },
          size: { weight: 1 },
        };
        const tab: TabDoc = { id: tabId, name, root: { id: tabId, type: 'row', children: [block] } };
        target.tabs.push(tab);
        return { changed: true, value: doc, result: true };
      });
    } catch (e) {
      await this.handleCreateFailure(e, machine, spaceId, tabId, paneId, localId);
    }
    const refreshed = await this.refreshAfterMutation();
    return { spaceId, tabId, paneId, terminal: term, refreshed };
  }

  private async actionPaneSplit(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const paneId = argString(args, 'paneId');
    const direction = argString(args, 'direction', 'right') === 'down' ? 'down' : 'right';
    const ratio = typeof args.ratio === 'number' ? args.ratio : undefined;
    const argv = Array.isArray(args.argv)
      ? args.argv.filter((x): x is string => typeof x === 'string')
      : undefined;
    const spaces = await this.currentDocSpaces(machine);
    const tab = spaces.find((s) => s.id === spaceId)?.tabs.find((t) => t.id === tabId);
    if (!tab) throw new Error(`tab not found: ${tabId}`);
    const target = listPanes(tab.root).find((p) => p.id === paneId);
    if (!target) throw new Error(`pane not found: ${paneId}`);
    if (args.automationSignal instanceof AbortSignal) {
      args.automationSignal.throwIfAborted();
      if (!target.content.terminal || qualifyAddress(machine, target.content.terminal) !== args.terminal) {
        throw new AutomationError('target_gone', 'Split target binding changed before launch');
      }
    }
    const spaceFolder = spaces.find((s) => s.id === spaceId)?.folder || null;
    const source = target.content.terminal
      ? { spaceId, tabId, paneId, address: qualifyAddress(machine, target.content.terminal) }
      : null;
    const requestedFolder = argOptionalString(args, 'folder');
    const folder = await this.creationFolder(machine, requestedFolder, source, spaceFolder);
    if (args.automationSignal instanceof AbortSignal) args.automationSignal.throwIfAborted();
    const env = isRecord(args.env) ? args.env as Record<string, string> : undefined;
    const newPaneId = newId('p');
    const newContainerId = newId('n');
    const term = await this.runTerminal({
      machine,
      cwd: folder,
      inheritedCwd: !requestedFolder,
      argv,
      env,
      labels: { 'plug.space': spaceId, 'plug.tab': tabId, 'plug.pane': newPaneId },
    });
    const localId = localTerminalId(String(term.address));
    try {
      await this.withDoc(machine, (doc) => {
        const hit = findTab(doc, spaceId, tabId);
        const binding = hit && listPanes(hit.tab.root).find((pane) => pane.id === paneId);
        if (!hit || !binding || binding.content.terminal !== target.content.terminal) {
          throw new AutomationError('target_gone', 'Split target moved or changed terminal');
        }
        const newBlock: PaneBlock = {
          id: newPaneId,
          type: 'block',
          content: { terminal: localId },
          size: { weight: 1 },
        };
        const next = splitPaneNode(hit.tab.root, paneId, direction, newBlock, newContainerId, ratio);
        if (!next) throw new Error(`pane not found: ${paneId}`);
        hit.tab.root = next;
        return { changed: true, value: doc, result: true };
      });
    } catch (e) {
      await this.handleCreateFailure(e, machine, spaceId, tabId, newPaneId, localId);
    }
    const refreshed = await this.refreshAfterMutation();
    return { spaceId, tabId, paneId: newPaneId, containerId: newContainerId, terminal: term, refreshed };
  }

  private pruneTerminalFromDoc(machine: string | null, localId: string): Promise<void> {
    return this.withDoc(machine, (doc) => {
      let changed = false;
      for (const space of [...doc.spaces]) {
        if (!space.tabs.length) continue;
        for (const tab of [...space.tabs]) {
          const panes = listPanes(tab.root);
          if (!panes.some((p) => p.content.terminal === localId)) continue;
          // Remove every pane bound to this terminal id (usually exactly one).
          let root: LayoutNode | null = tab.root;
          for (const pane of panes) {
            if (pane.content.terminal !== localId || !root) continue;
            const result = removePaneNode(root, pane.id);
            root = result.node;
            changed = true;
          }
          if (!root) {
            space.tabs = space.tabs.filter((t) => t.id !== tab.id);
          } else {
            tab.root = root;
          }
        }
        if (space.tabs.length === 0) {
          doc.spaces = doc.spaces.filter((s) => s.id !== space.id);
          changed = true;
        }
      }
      return { changed, value: changed ? doc : undefined, result: undefined };
    });
  }

  private async closeStructure(
    kind: 'space' | 'tab' | 'pane',
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const paneId = argString(args, 'paneId');
    let original: string | undefined;
    const removed = await this.withDoc(machine, async (doc) => {
      const space = doc.spaces.find((entry) => entry.id === spaceId);
      const tab = space?.tabs.find((entry) => entry.id === tabId);
      const pane = tab && findPaneInDoc(doc, spaceId, tabId, paneId)?.pane;
      if (!space || (kind !== 'space' && !tab) || (kind === 'pane' && !pane)) {
        throw new AutomationError('target_gone', 'Close target no longer exists');
      }
      const tabs = kind === 'space' ? space.tabs : [tab!];
      const bindings = tabs.flatMap((entry) =>
        (pane ? [pane] : listPanes(entry.root)).map((leaf) => ({
          tabId: entry.id,
          paneId: leaf.id,
          terminal: leaf.content.terminal ?? null,
        })),
      );
      const membership = JSON.stringify({
        tabs: tabs.map((entry) => entry.id).sort(),
        bindings: [...bindings].sort((a, b) => a.paneId.localeCompare(b.paneId)),
      });
      const absent = new Set<string>();
      if (Array.isArray(args.closeMembers)) {
        const liveMembers = bindings.map(({ tabId, paneId, terminal }) => [tabId, paneId,
          terminal ? qualifyAddress(machine, terminal) : null]).sort();
        const omitted = Array.isArray(args.omitted) ? args.omitted : [];
        const expected = [...args.closeMembers, ...omitted].sort();
        if (JSON.stringify(liveMembers) !== JSON.stringify(expected)) {
          throw new AutomationError('conflict', 'Close target membership changed since lookup');
        }
        if (omitted.length) {
          const list = await this.client?.request<RawListResult>('terminal.list', { all: false });
          if (!Array.isArray(list?.terminals) || (machine && !list.machines?.some(m =>
            m.name === machine && m.state === 'connected'))) {
            throw new AutomationError('unavailable', 'Cannot verify missing terminals');
          }
          for (const [, , address] of omitted) {
            if (this.newRemoteTerminals.has(address) || list.terminals.some(t => t.address === address))
              throw new AutomationError('conflict', 'A hidden terminal returned');
            absent.add(address);
          }
        }
      }
      if (original !== undefined && original !== membership) {
        throw new AutomationError('conflict', 'Close target membership changed');
      }
      original = membership;
      const collapsed: string[] = [];
      if (kind === 'pane') {
        const next = removePaneNode(tab!.root, paneId);
        if (next.node) tab!.root = next.node;
        else {
          space.tabs = space.tabs.filter((entry) => entry.id !== tabId);
          collapsed.push(tabId);
        }
      }
      if (kind === 'tab') space.tabs = space.tabs.filter((entry) => entry.id !== tabId);
      if (kind === 'space' || !space.tabs.length) {
        doc.spaces = doc.spaces.filter((entry) => entry.id !== spaceId);
        if (kind !== 'space') collapsed.push(spaceId);
      }
      const retained = new Set(doc.spaces.flatMap((entry) => entry.tabs.flatMap((item) =>
        listPanes(item.root).map((leaf) => leaf.content.terminal))));
      const terminals = [...new Set(bindings.flatMap(({ terminal }) => terminal && !retained.has(terminal) && !absent.has(qualifyAddress(machine, terminal))
        ? [qualifyAddress(machine, terminal)] : []))];
      return { changed: true, value: doc, result: { bindings, collapsed, terminals } };
    }, args.automationSignal instanceof AbortSignal ? args.automationSignal : undefined);
    const cleanupFailures: string[] = [];
    for (const terminal of removed.terminals) {
      if (!(await this.killTerminalQuiet(terminal))) cleanupFailures.push(terminal);
    }
    const refreshed = await this.refreshAfterMutation();
    return { ok: true, machine, spaceId, removed: removed.bindings, collapsed: removed.collapsed, cleanupFailures, refreshed };
  }

  private async actionSpaceRename(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const name = argString(args, 'name');
    await this.withDoc(machine, (doc) => {
      const space = doc.spaces.find((s) => s.id === spaceId);
      if (!space) throw new AutomationError('target_gone', 'Rename target no longer exists');
      space.name = name;
      return { changed: true, value: doc, result: undefined };
    });
    return { ok: true, refreshed: await this.refreshAfterMutation() };
  }

  private async actionSpaceMoveBlock(args: Record<string, unknown>) {
    const { machine, spaceIds, beforeSpaceId: before } = args;
    if ((machine !== null && (typeof machine !== 'string' || !machine.trim())) ||
        !Array.isArray(spaceIds) || !spaceIds.length || spaceIds.some(id => typeof id !== 'string' || !id) ||
        (before !== undefined && (typeof before !== 'string' || !before)))
      throw new AutomationError('invalid_params', 'Choose a machine and at least one Space');
    const ids = new Set<string>(spaceIds);
    if (ids.size !== spaceIds.length || (before !== undefined && ids.has(before)))
      throw new AutomationError('invalid_params', 'Space IDs must be distinct from each other and the destination');
    const moved = await this.withDoc(machine, (doc, raw) => {
      // Re-resolve every ID on conflict. Never reconstruct an entry from the
      // normalized subset, which omits fields owned by other desktop clients.
      if (!isRecord(raw) || !Array.isArray(raw.spaces))
        throw new AutomationError('target_gone', 'Space document unavailable');
      const entries = new Map<string, unknown>();
      const others: unknown[] = [];
      let insertAt = -1;
      for (const entry of raw.spaces) {
        const id = isRecord(entry) && typeof entry.id === 'string' ? entry.id : null;
        if (id && (ids.has(id) || id === before)) {
          if (entries.has(id) || !isRecord(entry) || !Array.isArray(entry.tabs))
            throw new AutomationError('conflict', 'Ambiguous or malformed Space');
          entries.set(id, entry);
          if (id === before) insertAt = others.length;
          else continue;
        }
        others.push(entry);
      }
      const available = new Set(doc.spaces.map(s => s.id));
      if (entries.size !== ids.size + Number(before !== undefined) || [...entries.keys()].some(id => !available.has(id)))
        throw new AutomationError('target_gone', 'A selected Space or destination is missing on this machine');
      const index = insertAt < 0 ? others.length : insertAt;
      const spaces = [...others.slice(0, index), ...spaceIds.map(id => entries.get(id)), ...others.slice(index)];
      const original = raw.spaces;
      if (spaces.every((entry, i) => entry === original[i])) return { changed: false, result: false };
      return { changed: true, value: { ...raw, spaces }, result: true };
    }, args.automationSignal instanceof AbortSignal ? args.automationSignal : undefined);
    return { ok: true, moved, refreshed: moved ? await this.refreshAfterMutation() : false };
  }

  private async actionSpaceMove(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const targetId = argString(args, 'targetId');
    const position = args.position;
    if (!spaceId || !targetId || (position !== 'before' && position !== 'after')) {
      throw new Error('space.move requires a source, target and insertion position');
    }
    const moved = await this.withDoc(machine, (doc, raw) => {
      const from = doc.spaces.findIndex((space) => space.id === spaceId);
      const target = doc.spaces.findIndex((space) => space.id === targetId);
      const offset = position === 'after' ? 1 : 0;
      const to = target + offset - Number(from < target);
      if (from < 0 || target < 0 || !isRecord(raw) || !Array.isArray(raw.spaces)) {
        throw new AutomationError('target_gone', 'Space move target no longer exists');
      }
      if (from === target || from === to) return { changed: false, result: false };
      // Keep desktop fields outside Plug's normalized view intact.
      const spaces = [...raw.spaces];
      const rawFrom = spaces.findIndex((space) => isRecord(space) && space.id === spaceId && Array.isArray(space.tabs));
      const rawTarget = spaces.findIndex((space) => isRecord(space) && space.id === targetId && Array.isArray(space.tabs));
      const [entry] = spaces.splice(rawFrom, 1);
      spaces.splice(rawTarget + offset - Number(rawFrom < rawTarget), 0, entry);
      return { changed: true, value: { ...raw, spaces }, result: true };
    });
    return { ok: true, moved, refreshed: moved ? await this.refreshAfterMutation() : false };
  }

  async transferPane(source: import('../shared/automation').Target, destination:
    | { kind: 'tab'; anchor: import('../shared/automation').Target; direction: 'right' | 'down'; ratio?: number }
    | { kind: 'new_tab'; spaceId: string; tabName: string }
    | { kind: 'new_space'; spaceName: string; tabName: string },
    signal: AbortSignal, verify: () => void) {
    const { machine, spaceId, tabId, paneId, terminal } = source;
    const client = this.client;
    if (!client?.isConnected || !terminal || !tabId || !paneId)
      throw new AutomationError('target_gone', 'Missing transfer source');
    const result = await this.withDoc(machine, async doc => {
      verify();
      const resolve = (target: typeof source) => {
        const hit = findPaneInDoc(doc, target.spaceId, target.tabId!, target.paneId!);
        if (target.machine !== machine || !hit?.pane.content.terminal ||
            qualifyAddress(machine, hit.pane.content.terminal) !== target.terminal)
          throw new AutomationError('target_gone', 'Transfer pane binding changed');
        return hit;
      };
      const from = resolve(source);
      const anchor = destination.kind === 'tab' ? resolve(destination.anchor) : null;
      if (anchor?.tab === from.tab) throw new AutomationError('invalid_params', 'Use pane.move within a Tab');
      const targetSpace = destination.kind === 'new_space'
        ? { id: newId('sp'), folder: from.space.folder, name: destination.spaceName, tabs: [] as TabDoc[] }
        : destination.kind === 'tab' ? anchor!.space : doc.spaces.find(s => s.id === destination.spaceId);
      if (!targetSpace) throw new AutomationError('target_gone', 'Destination Space disappeared');
      if (targetSpace.tabs.some(t => t !== from.tab && listPanes(t.root).some(p => p.id === paneId)))
        throw new AutomationError('invalid_params', 'Destination already contains the pane ID');
      const live = async (address: string) => {
        const observed = this.snapshot.terminals.find(t => t.machine === machine && t.address === address);
        const current = await client.request<RawTerminal>('terminal.get', { terminal: address }, signal).catch(error => {
          signal.throwIfAborted();
          const kind = isRecord(error) && isRecord(error.rpc) && isRecord(error.rpc.data) && error.rpc.data.kind;
          if (kind === 'not_found' || kind === 'finished')
            throw new AutomationError('target_gone', 'Transfer terminal disappeared');
          throw new AutomationError('unavailable', 'Could not verify the transfer terminal');
        });
        if (current.address !== address || current.state !== 'live' || this.client !== client ||
            (observed?.created_ms != null && current.created_ms !== observed.created_ms))
          throw new AutomationError('target_gone', 'Transfer terminal was replaced or exited');
        return current;
      };
      const [current] = await Promise.all([live(terminal), destination.kind === 'tab' ? live(destination.anchor.terminal!) : null]);
      if (destination.kind === 'new_space') {
        targetSpace.folder = terminalFolder(current) || from.space.folder;
        doc.spaces.push(targetSpace);
      }
      const { node } = removePaneNode(from.tab.root, paneId);
      if (node) from.tab.root = node;
      else from.space.tabs = from.space.tabs.filter(t => t !== from.tab);
      const closedSpace = targetSpace !== from.space && !from.space.tabs.length;
      if (closedSpace) doc.spaces = doc.spaces.filter(s => s !== from.space);
      // Keep the shared block, including its title and desktop extensions. Size belongs to its new slot.
      const block = { ...from.pane, size: { weight: 1 } };
      let targetTabId: string;
      if (destination.kind === 'tab') {
        const next = splitPaneNode(anchor!.tab.root, anchor!.pane.id, destination.direction, block, newId('n'), destination.ratio);
        if (!next) throw new AutomationError('target_gone', 'Transfer destination changed');
        anchor!.tab.root = next;
        targetTabId = anchor!.tab.id;
      } else {
        targetTabId = newId('tb');
        targetSpace.tabs.push({ id: targetTabId, name: destination.tabName,
          root: { id: targetTabId, type: 'row', children: [block] } });
      }
      verify();
      return { changed: true, value: doc, result: {
        moved: true, spaceId: targetSpace.id, tabId: targetTabId, paneId, terminal: { address: terminal },
        removedTabId: node ? null : tabId, removedSpaceId: closedSpace ? spaceId : null,
      } };
    }, signal);
    return { ...result, refreshed: await this.refreshAfterMutation() };
  }

  private async actionTabMove(args: Record<string, unknown>) {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const targetId = argString(args, 'targetId');
    const position = args.position;
    if (!spaceId || !tabId || !targetId || (position !== 'before' && position !== 'after'))
      throw Error('Invalid tab move');
    const moved = await this.withDoc(machine, (doc, raw) => {
      if (!findTab(doc, spaceId, tabId) || !findTab(doc, spaceId, targetId) ||
          !isRecord(raw) || !Array.isArray(raw.spaces))
        throw new AutomationError('target_gone', 'Tab move target no longer exists');
      const space = raw.spaces.find(s => isRecord(s) && s.id === spaceId);
      if (!isRecord(space) || !Array.isArray(space.tabs)) throw Error('Missing tab list');
      const tabs = [...space.tabs];
      const from = tabs.findIndex(t => isRecord(t) && t.id === tabId);
      const target = tabs.findIndex(t => isRecord(t) && t.id === targetId);
      if (from < 0 || target < 0) throw Error('Missing tab');
      const to = target + Number(position === 'after') - Number(from < target);
      if (from === target || from === to) return { changed: false, result: false };
      tabs.splice(to, 0, ...tabs.splice(from, 1));
      const spaces = raw.spaces.map(s => s === space ? { ...space, tabs } : s);
      return { changed: true, value: { ...raw, spaces }, result: true };
    });
    return { ok: true, moved, refreshed: moved ? await this.refreshAfterMutation() : false };
  }

  private async actionPaneRename(args: Record<string, unknown>) {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const paneId = argString(args, 'paneId');
    if (typeof args.name !== 'string') throw new AutomationError('invalid_params', 'Pane name is required');
    const name = args.name.trim();
    await this.withDoc(machine, doc => {
      const pane = findPaneInDoc(doc, spaceId, tabId, paneId)?.pane;
      const terminal = pane?.content.terminal ? qualifyAddress(machine, pane.content.terminal) : null;
      if (!pane || terminal !== args.terminal) {
        throw new AutomationError('target_gone', 'Rename target binding changed');
      }
      const changed = pane.title !== (name || undefined);
      if (name) pane.title = name;
      else delete pane.title;
      return { changed, value: doc, result: undefined };
    }, args.automationSignal instanceof AbortSignal ? args.automationSignal : undefined);
    return { ok: true, name, refreshed: await this.refreshAfterMutation() };
  }

  private async actionTabRename(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const name = argString(args, 'name');
    await this.withDoc(machine, (doc) => {
      const hit = findTab(doc, spaceId, tabId);
      if (!hit) throw new AutomationError('target_gone', 'Rename target no longer exists');
      hit.tab.name = name;
      return { changed: true, value: doc, result: undefined };
    });
    return { ok: true, refreshed: await this.refreshAfterMutation() };
  }

  private async actionHelperPlacement(args: Record<string, unknown>, park: boolean) {
    const address = argString(args, 'address');
    const { machine, localId } = parseAddress(address);
    const place = park ? 'park' : argString(args, 'place', 'tab');
    if (place !== 'tab' && place !== 'right' && place !== 'down' && !(park && place === 'park'))
      throw Error('Invalid helper placement.');
    if (!address || machine !== (args.machine ?? null) || !Number.isSafeInteger(args.created_ms))
      throw Error('Invalid helper destination or identity.');
    const client = this.client;
    if (!client?.isConnected) throw Error('Core not connected.');
    const verify = async () => {
      const list = await client.request<RawListResult>('terminal.list', { all: false });
      const terminal = list.terminals.find(t => t.address === address);
      if (client !== this.client || !client.isConnected || args.coreId !== this.snapshot.coreId ||
          (machine && (typeof args.peerId !== 'string' || !args.peerId ||
            !list.machines?.some(m => m.name === machine && m.state === 'connected' && m.id === args.peerId))) ||
          !terminal?.parent || terminal.parent !== args.parent || terminal.state !== 'live' ||
          terminal.created_ms !== args.created_ms || typeof terminal.keep !== 'boolean')
        throw Error('The helper changed or disconnected. Reopen it and try again.');
      return terminal;
    };
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const paneId = argString(args, 'paneId');
    const anchor = argString(args, 'anchor');
    let changedKeep = false;
    let cleared: Record<string, string> | undefined;
    try {
      const result = await this.withDoc(machine, async doc => {
        const t = await verify();
        const position = placeHelper(doc, localId, { spaceId, tabId, paneId, place, anchor },
          t.name || t.template || address);
        const labels = t.labels ?? {};
        if ((labels['herdr.space'] && labels['herdr.space'] !== spaceId) ||
            (labels['herdr.tab'] && labels['herdr.tab'] !== position.tabId))
          throw Error('Another client has assigned this helper to a different location.');
        // Clear adoption labels before parking so desktop cannot immediately re-adopt it.
        if (park && (labels['herdr.space'] || labels['herdr.tab'])) {
          const saved = { 'herdr.space': labels['herdr.space'] || '', 'herdr.tab': labels['herdr.tab'] || '' };
          await client.request('terminal.label', { terminal: address, labels: { 'herdr.space': '', 'herdr.tab': '' } });
          cleared = saved;
          await verify();
        }
        if (t.keep !== !park) {
          await client.request('terminal.keep', { terminal: address, keep: !park });
          changedKeep = true;
        }
        if (changedKeep || cleared) await verify();
        return { changed: true, result: position };
      });
      return { ...result, refreshed: await this.refreshAfterMutation() };
    } catch (error) {
      // A lost acknowledgement may mean the placement already committed.
      // Only undo our own metadata when the original binding still holds.
      if (changedKeep || cleared) {
        try {
          const spaces = await this.currentDocSpaces(machine);
          const bound = spaces.some(s => s.tabs.some(tab =>
            listPanes(tab.root).some(p => p.content.terminal === localId)));
          const t = await verify();
          if (bound === park) {
            if (changedKeep && t.keep === !park)
              await client.request('terminal.keep', { terminal: address, keep: park });
            if (cleared && !t.labels?.['herdr.space'] && !t.labels?.['herdr.tab'])
              await client.request('terminal.label', { terminal: address, labels: cleared });
          }
        } catch (rollback) {
          throw new AutomationError('partial_effect', 'Could not verify helper placement after an error. Check its current location.', {
            cause: errorMessage(error), rollback: errorMessage(rollback),
          });
        } finally {
          await this.refreshAfterMutation();
        }
      }
      throw error;
    }
  }

  // Only explicit kill walks the family. Ordinary close and rollback must let
  // core apply die_with_parent without pursuing independent helpers.
  private async actionTerminalKill(args: Record<string, unknown>): Promise<unknown> {
    const address = argString(args, 'address');
    if (!address) throw new Error('terminal.kill requires an address');
    const client = this.client;
    const core = this.snapshot.coreId;
    if (!client?.isConnected) throw new Error('core not connected');
    const connected = () => client === this.client && client.isConnected && this.snapshot.coreId === core;
    const selected = this.snapshot.terminals.find(t => t.address === address);
    const peer = parseAddress(address).machine;
    const peers = new Map<string, string>();
    for (const machine of this.snapshot.machines) {
      if (machine.connected && isRecord(machine.raw) && typeof machine.raw.id === 'string' && machine.raw.id)
        peers.set(machine.name, machine.raw.id);
    }
    // Bind to the selection made by the caller, before planning any descendant kills.
    if (!core || args.coreId !== core || !Number.isSafeInteger(args.created_ms) ||
        selected?.state !== 'live' || selected.created_ms !== args.created_ms ||
        (peer && (!peers.has(peer) || peers.get(peer) !== args.peerId))) {
      throw new AutomationError('target_gone', 'Refresh the terminal selection before killing it');
    }
    const list = async () => {
      if (!connected()) throw new Error('Core connection changed');
      const result = await client.request<RawListResult>('terminal.list', { all: false });
      const machines = new Set(result.machines?.filter(m =>
        m.state === 'connected' && peers.has(m.name) && peers.get(m.name) === m.id).map(m => m.name));
      return new Map(result.terminals.filter(t => {
        const machine = parseAddress(t.address).machine;
        return t.state === 'live' && (!machine || machines.has(machine));
      }).map(t => [t.address, t]));
    };
    const initial = await list();
    const root = initial.get(address);
    if (!root || !Number.isSafeInteger(root.created_ms) ||
        selected.created_ms !== root.created_ms) {
      throw new AutomationError('target_gone', 'The selected terminal has exited or changed');
    }

    // Use the shared document, not the visible tab or an attached peek.
    const placements = async (machine: string | null) => {
      // Do not normalize away unreadable placements on this destructive path.
      const { value } = await client.request<{ value: SpaceDocValue | null }>('doc.get', {
        name: 'herdr-app', on: machine,
      });
      const placed = new Set<string>();
      if (value === null) return placed;
      for (const space of value.spaces) {
        for (const tab of space.tabs) {
          for (const pane of listPanes(tab.root)) {
            if (pane.content.terminal) placed.add(qualifyAddress(machine, pane.content.terminal));
          }
        }
      }
      return placed;
    };
    const children = new Map<string, RawTerminal[]>();
    for (const t of initial.values()) {
      if (!t.parent || Object.hasOwn(t.labels ?? {}, 'herdr.space')) continue;
      const siblings = children.get(t.parent) ?? [];
      siblings.push(t);
      children.set(t.parent, siblings);
    }
    const failures: string[] = [];
    const plan = [root];
    const visited = new Set([address]);
    const docs = new Map<string | null, Set<string> | null>();
    for (const parent of plan) {
      for (const child of children.get(parent.address) ?? []) {
        if (visited.has(child.address)) continue;
        visited.add(child.address);
        const { machine } = parseAddress(child.address);
        if (!docs.has(machine)) docs.set(machine, await placements(machine).catch(() => null));
        const placed = docs.get(machine);
        if (!placed || !Number.isSafeInteger(child.created_ms)) failures.push(child.address);
        else if (!placed.has(child.address)) plan.push(child);
      }
    }

    // Visit leaves first while their ancestry can still be verified. A newly
    // placed ancestor protects its entire branch, even across machine hops.
    const verify = async (target: RawTerminal) => {
      const path: RawTerminal[] = [];
      let cursor = target;
      while (cursor !== root) {
        path.push(cursor);
        const parent = cursor.parent && initial.get(cursor.parent);
        if (!parent) return false;
        cursor = parent;
      }
      const machines = new Set(path.map(t => parseAddress(t.address).machine));
      const fresh = new Map(await Promise.all([...machines].map(async machine =>
        [machine, await placements(machine)] as const)));
      const current = await list();
      for (const t of [...path, root]) {
        const now = current.get(t.address);
        if (!now || now.created_ms !== t.created_ms) return false;
        if (t === root) continue;
        const { machine } = parseAddress(t.address);
        if (now.parent !== t.parent || Object.hasOwn(now.labels ?? {}, 'herdr.space') ||
            fresh.get(machine)?.has(t.address) !== false) return false;
      }
      return connected();
    };
    const killed: string[] = [];
    for (const target of plan.reverse()) {
      const verified = await verify(target).catch(error => {
        this.log('kill-verification-failed', { address: target.address, error: errorMessage(error) });
        return false;
      });
      if (!verified || !connected() || !(await this.killTerminalQuiet(target.address))) {
        failures.push(target.address);
        continue;
      }
      killed.push(target.address);
      this.closeStreamForAddress(target.address, 'terminal-closed');
    }
    if (killed.includes(address) && connected()) {
      const { machine, localId } = parseAddress(address);
      try {
        await this.pruneTerminalFromDoc(machine, localId);
      } catch (error) {
        failures.push(address);
        this.log('prune-after-kill-failed', { address, error: errorMessage(error) });
      }
    }
    const refreshed = await this.refreshAfterMutation();
    if (failures.length) {
      throw new AutomationError(killed.length ? 'partial_effect' : 'conflict',
        'Could not verify or finish terminal cleanup for ' + failures.join(', '), { killed, failures, refreshed });
    }
    return { ok: true, killed, refreshed };
  }

  private async actionMachineAdd(args: Record<string, unknown>): Promise<unknown> {
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    const params: Record<string, unknown> = {};
    const name = argOptionalString(args, 'name');
    const target = argOptionalString(args, 'target');
    const session = argOptionalString(args, 'session');
    if (name) params.name = name;
    if (target) params.target = target;
    if (session) params.session = session;
    if (argBool(args, 'temporary')) params.temporary = true;
    if (argBool(args, 'via')) params.via = true;
    const result = await client.request<RawMachineView>('machine.add', params);
    await this.refresh();
    return result;
  }

  private async actionMachineRemove(args: Record<string, unknown>): Promise<unknown> {
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    const name = argString(args, 'name');
    if (!name) throw new Error('machine.remove requires a name');
    await client.request('machine.rm', { machine: name });
    await this.refresh();
    return { ok: true };
  }

  private async pasteInto(args: Record<string, unknown>, mode: 'text' | 'image'): Promise<unknown> {
    const address = argString(args, 'address');
    if (!address) throw new Error('paste requires a terminal address');
    const stream = this.streams.get(address);
    if (!stream) throw new Error('clipboard is served only to an attached/focused terminal');
    const clip = await this.clipboardReader();
    const parsed = parseAddress(address);
    const remote = parsed.machine !== null;
    if (mode === 'image' && clip.hasImage && clip.imagePng) {
      if (remote) {
        const client = this.client;
        if (!client?.isConnected) throw new Error('core not connected');
        const put = await client.request<{ path: string; bytes: number }>('terminal.put', {
          terminal: address,
          name: 'clipboard.png',
          data: clip.imagePng.toString('base64'),
        });
        if (!put || typeof put.path !== 'string') throw new Error('terminal.put returned no path');
        this.sendInput(address, bracketedPaste(put.path));
        return { pasted: 'image-file', path: put.path, bytes: put.bytes };
      }
      // Windows local programs (including stock OMP) read the OS clipboard on paste.
      this.sendInput(address, bracketedPaste(''));
      return { pasted: 'image-native' };
    }
    if (clip.hasText) {
      this.sendInput(address, args.bracketedPaste === true ? bracketedPaste(clip.text) : Buffer.from(clip.text, 'utf8'));
      return { pasted: 'text', length: clip.text.length };
    }
    return { pasted: 'none' };
  }

  attachTerminal(
    address: string,
    opts: { cols: number; rows: number; display?: unknown; history?: number },
  ): Promise<StreamMeta> {
    const existing = this.streams.get(address);
    if (existing) {
      const meta: StreamMeta = {
        address,
        channel: existing.channel,
        automaticInput: existing.automaticInput,
        resizeNotifications: false,
        sizeControl: existing.sizeControl,
        preservedSize: existing.preservedSize,
        cols: existing.cols,
        rows: existing.rows,
        terminal: null,
        alreadyAttached: true,
      };
      return Promise.resolve(meta);
    }
    const pending = this.attachInFlight.get(address);
    if (pending) return pending;
    const epoch = this.detachEpochs.get(address) ?? 0;
    let task: Promise<StreamMeta>;
    task = this.performAttach(address, opts, epoch).finally(() => {
      if (this.attachInFlight.get(address) === task) this.attachInFlight.delete(address);
    });
    task.catch(() => {});
    this.attachInFlight.set(address, task);
    return task;
  }

  private async performAttach(
    address: string,
    opts: { cols: number; rows: number; display?: unknown; history?: number },
    epoch: number,
  ): Promise<StreamMeta> {
    const cols = Math.trunc(Number(opts.cols));
    const rows = Math.trunc(Number(opts.rows));
    if (
      !Number.isInteger(cols) ||
      cols < 1 ||
      cols > 0xffff ||
      !Number.isInteger(rows) ||
      rows < 1 ||
      rows > 0xffff
    ) {
      throw new RangeError('attach cols/rows must be integers in 1..65535');
    }
    const history = Math.max(0, Math.min(100000, Math.trunc(opts.history ?? 1000)));
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    const remote = parseAddress(address).machine !== null;
    // Remote terminals may arrive after the initial world snapshot. Preserve
    // cold attaches unless this Plug process explicitly launched the program.
    const current =
      remote && history > 0 && !this.newRemoteTerminals.has(address)
        ? await client.request<RawTerminal>('terminal.get', { terminal: address })
        : null;
    if ((this.detachEpochs.get(address) ?? 0) !== epoch) {
      throw new Error('terminal detached while attaching');
    }
    // A detached remote terminal falls back to herdr-core's 200x120 headless
    // grid. That is not a TUI layout to preserve: attaching at the pane
    // dimensions lets the child repaint and avoids showing the blank tail.
    const headlessGrid = current?.cols === 200 && current?.rows === 120;
    const keepRemoteGrid = !!(current?.cols && current.rows) && !headlessGrid;
    const attachCols = keepRemoteGrid ? (current?.cols ?? cols) : cols;
    const attachRows = keepRemoteGrid ? (current?.rows ?? rows) : rows;
    const closed = new Set<number>();
    this.openingChannels.add(closed);
    let response: RawAttachResult;
    try {
      response = await client.request<RawAttachResult>('terminal.attach', {
        terminal: address,
        cols: attachCols,
        rows: attachRows,
        display: sanitizeDisplay(opts.display),
        history: Number.isFinite(history) ? history : 1000,
        observe: false,
        resize_notifications: false,
        ...(this.supportsSizeControl && { size_control: true }),
        resumed: false,
      });
    } finally {
      this.openingChannels.delete(closed);
    }
    if (!response || !Number.isInteger(response.channel) || response.channel <= 0) {
      throw new Error('terminal.attach did not return a valid stream channel');
    }
    const channel = response.channel;
    if (this.client !== client || closed.has(channel)) throw new Error('terminal stream closed while attaching');
    const buffered = this.takeUnclaimed(channel);
    if ((this.detachEpochs.get(address) ?? 0) !== epoch) {
      try {
        client.closeStream(channel);
      } catch {}
      throw new Error('terminal detached while attaching');
    }
    this.newRemoteTerminals.delete(address);
    this.newRemoteTerminalSeen.delete(address);
    // hc starts with 256 KiB. Keep up to 2 MiB in flight per remote viewer
    // so bursts and cold replay don't need an SSH round trip every 256 KiB.
    const extraCredit = remote ? (2048 - 256) * 1024 : 0;
    const record: StreamRecord = {
      address,
      channel,
      automaticInput: response.automatic_input !== false,
      sizeControl: this.supportsSizeControl && response.size_control === true,
      cols: response.terminal?.cols ?? attachCols,
      rows: response.terminal?.rows ?? attachRows,
      pendingBytes: 0,
      maxPendingBytes: 0,
      preservedSize: keepRemoteGrid,
      traceUntil: remote && process.env.ELECTRON_RENDERER_URL ? Date.now() + 3000 : 0,
    };
    this.streams.set(address, record);
    this.channelToAddress.set(channel, address);
    if (extraCredit) client.credit(channel, extraCredit);
    this.log('attached', {
      address,
      channel,
      automaticInput: record.automaticInput,
      cols: record.cols,
      rows: record.rows,
      requestedCols: cols,
      requestedRows: rows,
      preservedSize: record.preservedSize,
      history,
      extraCredit,
    });
    for (const chunk of buffered) this.onStreamData(channel, chunk);
    return {
      address,
      channel,
      automaticInput: record.automaticInput,
      resizeNotifications: response.resize_notifications === true,
      sizeControl: record.sizeControl,
      preservedSize: record.preservedSize,
      cols: record.cols,
      rows: record.rows,
      terminal: response.terminal ?? null,
      alreadyAttached: false,
    };
  }

  private closeStreamForAddress(address: string, reason: string): void {
    this.detachEpochs.set(address, (this.detachEpochs.get(address) ?? 0) + 1);
    const stream = this.streams.get(address);
    if (!stream) return;
    this.streams.delete(address);
    this.channelToAddress.delete(stream.channel);
    try {
      if (this.client?.isConnected) this.client.closeStream(stream.channel);
    } catch {}
    this.emit('stream-closed', { address, channel: stream.channel, reason });
  }

  detachTerminal(address: string): void {
    this.closeStreamForAddress(address, 'detached');
  }

  // DATA and SIZE_CONTROL can arrive in the same read as the attach reply.
  private onStreamData(channel: number, buf: StreamFrame): void {
    if (channel === this.statusChannel) {
      if (Buffer.isBuffer(buf)) this.onStatusData(channel, buf);
      return;
    }
    const address = this.channelToAddress.get(channel);
    if (!address) {
      if (!this.openingChannels.size) return;
      const list = this.unclaimed.get(channel) || [];
      list.push(buf);
      this.unclaimedBytes += frameBytes(buf);
      this.unclaimed.set(channel, list);
      while (this.unclaimedBytes > 32 * 1024 * 1024 && list.length) {
        const dropped = list.shift();
        if (dropped) this.unclaimedBytes -= frameBytes(dropped);
      }
      return;
    }
    const stream = this.streams.get(address);
    if (!stream) return;
    if (!Buffer.isBuffer(buf)) {
      if (!stream.sizeControl) return;
      stream.cols = buf.cols;
      stream.rows = buf.rows;
      this.emit('size-control', { address, channel, grid: buf });
      return;
    }
    stream.pendingBytes += buf.length;
    stream.maxPendingBytes = Math.max(stream.maxPendingBytes, stream.pendingBytes);
    if (stream.traceUntil > Date.now()) {
      this.log('initial-stream-data', { address, channel, bytes: buf.length, pending: stream.pendingBytes });
    }
    this.emit('stream-data', { address, channel, data: buf });
  }

  private onStreamClose(channel: number, reason: unknown): void {
    if (channel === this.statusChannel) {
      this.statusChannel = null;
      if (this.client?.isConnected) void this.subscribeStatus(this.client);
      return;
    }
    const address = this.channelToAddress.get(channel);
    if (!address) {
      this.takeUnclaimed(channel);
      for (const closed of this.openingChannels) closed.add(channel);
      return;
    }
    const stream = this.streams.get(address);
    if (stream) {
      this.streams.delete(address);
      this.channelToAddress.delete(channel);
    }
    this.emit('stream-closed', { address, channel, reason: reason ?? null });
  }

  sendInput(address: string, bytes: Uint8Array | Buffer): void {
    const stream = this.streams.get(address);
    if (!stream) throw new Error(`terminal is not attached: ${address}`);
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    client.sendData(stream.channel, Buffer.from(bytes));
  }

  sendReply(address: string, bytes: Uint8Array | Buffer): void {
    const stream = this.streams.get(address);
    if (!stream) throw new Error(`terminal is not attached: ${address}`);
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    // Mode 2048 reports are generated by the negotiated core. Keep other
    // automatic replies, including adjacent responses in the same write.
    if (stream.sizeControl && bytes.includes(0x1b)) {
      bytes = Buffer.from(Buffer.from(bytes).toString('latin1').replace(/\x1b\[48;\d+;\d+;\d+;\d+t/g, ''), 'latin1');
      if (!bytes.length) return;
    }
    if (stream.automaticInput) client.sendAutomatic(stream.channel, Buffer.from(bytes));
    else client.sendData(stream.channel, Buffer.from(bytes));
  }

  resizeStream(address: string, cols: number, rows: number): void {
    const stream = this.streams.get(address);
    if (!stream) return;
    const client = this.client;
    if (!client?.isConnected) return;
    const c = Math.trunc(cols);
    const r = Math.trunc(rows);
    if (!Number.isInteger(c) || c < 1 || c > 0xffff || !Number.isInteger(r) || r < 1 || r > 0xffff) return;
    if (stream.sizeControl) {
      // A preference must not take control from another client.
      client.facts(stream.channel, { size: { cols: c, rows: r } });
      return;
    }
    if (stream.cols === c && stream.rows === r) return;
    stream.cols = c;
    stream.rows = r;
    client.resize(stream.channel, c, r);
    if (stream.traceUntil > Date.now()) this.log('initial-stream-resize', { address, cols: c, rows: r });
  }

  focusStream(address: string, focused: boolean): void {
    const stream = this.streams.get(address);
    if (!stream) return;
    const client = this.client;
    if (!client?.isConnected) return;
    client.focus(stream.channel, focused);
  }

  sendFacts(address: string, facts: Record<string, unknown>): void {
    const stream = this.streams.get(address);
    if (!stream) return;
    const client = this.client;
    if (!client?.isConnected) return;
    client.facts(stream.channel, facts);
  }

  credit(address: string, channel: number, bytes: number): void {
    const stream = this.streams.get(address);
    const client = this.client;
    // A frame can finish painting after its stream closed or was replaced.
    if (!stream || stream.channel !== channel || !client?.isConnected) return;
    const n = Math.trunc(Number(bytes));
    if (!Number.isInteger(n) || n <= 0) throw new RangeError('credit bytes must be a positive integer');
    if (n > stream.pendingBytes) {
      throw new Error(`credit ${n} exceeds pending consumed backlog ${stream.pendingBytes}`);
    }
    stream.pendingBytes -= n;
    client.credit(stream.channel, n);
  }
}
