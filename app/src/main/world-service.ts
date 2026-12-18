import { EventEmitter } from 'node:events';
import { StringDecoder } from 'node:string_decoder';
import { notificationProgram } from './terminal-notes';
import { olderCore, updateMachine } from './machine-update';
import { sshSuggestions } from './ssh-config';
import os from 'node:os';
import type {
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
  emptyDoc,
  findPaneByTerminal,
  findPaneInDoc,
  findTab,
  listPanes,
  localTerminalId,
  newId,
  normalizeDoc,
  parseAddress,
  qualifyAddress,
  removePaneNode,
  splitPaneNode,
  swapPaneNodes,
  terminalIdsInSpace,
  terminalIdsInTab,
} from './doc-tree';

export interface StreamMeta {
  address: string;
  channel: number;
  automaticInput: boolean;
  resizeNotifications: boolean;
  cols: number;
  rows: number;
  terminal: RawTerminal | null;
  alreadyAttached: boolean;
}

interface RawTerminal {
  address: string;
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
  terminal?: RawTerminal;
}

interface RawDocResult {
  value?: unknown;
  version: number;
}

interface StreamRecord {
  address: string;
  channel: number;
  automaticInput: boolean;
  cols: number;
  rows: number;
  pendingBytes: number;
  maxPendingBytes: number;
  startupCredit: number;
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
  value?: SpaceDocValue;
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
  return /conflict|version|stale/i.test(e.message);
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

function stripTrailingSlashes(folder: string): string {
  return folder.replace(/[\\/]+$/, '');
}

export class WorldService extends EventEmitter {
  private readonly updatingMachines = new Set<string>();
  private readonly pipePath: string;
  private readonly expectedCoreId: string | null;
  private readonly clipboardReader: ClipboardReader;
  private client: CoreClient | null = null;
  private stopped = true;
  private connecting = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private statusChannel: number | null = null;
  private statusDecoder = new StringDecoder('utf8');
  private statusLine = '';
  private factsDuringRefresh = new Map<string, { status?: Record<string, unknown>; turn?: number }>();
  private pollTimer: NodeJS.Timeout | null = null;
  private refreshPromise: Promise<void> | null = null;
  private readonly docQueues = new Map<string, Promise<unknown>>();
  private readonly streams = new Map<string, StreamRecord>();
  private readonly channelToAddress = new Map<number, string>();
  private readonly unclaimed = new Map<number, Buffer[]>();
  private unclaimedBytes = 0;
  private readonly programNames: ReadonlyMap<string, string>;
  private readonly lastActivity = new Map<string, { sig: string; program?: string; created?: number }>();
  private hasSnapshot = false;
  private snapshot: WorldSnapshot;
  private docCache = new Map<string, unknown>();
  private logSink: (entry: Record<string, unknown>) => void = () => {};

  constructor({
    programNames,
    pipePath,
    expectedCoreId,
    clipboardReader,
  }: {
    programNames?: ReadonlyMap<string, string>;
    pipePath: string;
    expectedCoreId?: string | null;
    clipboardReader: ClipboardReader;
  }) {
    super();
    this.programNames = programNames ?? new Map();
    this.pipePath = pipePath;
    this.expectedCoreId = expectedCoreId || null;
    this.clipboardReader = clipboardReader;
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

  getClient(): CoreClient | null {
    return this.client;
  }

  getDocFromCache(machine: string | null): unknown {
    return this.docCache.get(machine || '') ?? null;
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
    const coreId = typeof hello.core?.id === 'string' ? hello.core.id : null;
    const coreVersion = typeof hello.version === 'string' ? hello.version : null;
    this.snapshot = {
      ...this.snapshot,
      connected: true,
      coreId,
      coreVersion,
      error: null,
      updatedAt: Date.now(),
    };
    this.log('connected', { coreId, coreVersion });
    this.emit('connection', { connected: true, coreId, coreVersion });
    this.emitSnapshot();
  }

  private bindClient(client: CoreClient): void {
    client.on('stream-data', (channel: number, payload: Buffer) => this.onStreamData(channel, payload));
    client.on('stream-close', (channel: number, reason: unknown) => this.onStreamClose(channel, reason));
    client.on('stream-resize', (channel: number, size: { cols: number; rows: number }) => {
      const address = this.channelToAddress.get(channel);
      if (address) this.emit('stream-resize', { address, ...size });
    });
    client.on('size-control', (channel: number, info: { cols: number; rows: number; leads: boolean }) => {
      const address = this.channelToAddress.get(channel);
      if (address) this.emit('size-control', { address, ...info });
    });
    client.on('transport-error', (err: Error) => this.log('transport-error', { error: errorMessage(err) }));
    client.on('close', (info: { reason?: string }) => this.onDisconnected(client, info?.reason || 'closed'));
  }

  private async subscribeStatus(client: CoreClient): Promise<void> {
    try {
      const { channel } = await client.request<{ channel?: number }>('events.subscribe');
      if (this.client !== client || typeof channel !== 'number' || channel <= 0) return;
      this.statusChannel = channel;
      this.statusDecoder = new StringDecoder('utf8');
      this.statusLine = '';
      const buffered = this.unclaimed.get(channel);
      this.unclaimed.delete(channel);
      for (const chunk of buffered ?? []) {
        this.unclaimedBytes -= chunk.length;
        this.onStreamData(channel, chunk);
      }
    } catch (error) {
      // Older cores or a lost subscription still have terminal-list polling.
      if (this.client === client) this.log('status-subscribe-failed', { error: errorMessage(error) });
    }
  }

  private mergeTerminalFacts(
    terminal: TerminalInfo,
    facts: { status?: Record<string, unknown>; turn?: number },
  ): TerminalInfo {
    const raw = isRecord(terminal.raw) ? terminal.raw : {};
    const update = facts.status;
    const since = typeof update?.status_ms === 'number' ? update.status_ms : terminal.status_ms;
    const acceptsStatus = !!update && (since ?? 0) >= (terminal.status_ms ?? 0);
    const turn = facts.turn === undefined ? terminal.turn : Math.max(terminal.turn ?? 0, facts.turn);
    if (!acceptsStatus && turn === terminal.turn) return terminal;
    return {
      ...terminal,
      ...(acceptsStatus ? {
        status: isRecord(update.status) ? update.status as TerminalStatus : null,
        status_ms: since,
      } : {}),
      turn,
      raw: {
        ...raw,
        ...(acceptsStatus ? update : {}),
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
      if (message.method !== 'event' || !isRecord(event) || typeof event.terminal !== 'string' ||
          !isRecord(event.data)) continue;
      const terminal = this.snapshot.terminals.find(t => t.address === event.terminal);
      if (event.type !== 'status' && event.type !== 'turn') continue;
      const facts = {
        ...(event.type === 'status' ? { status: event.data } : {}),
        ...(event.type === 'turn' && typeof event.data.turn === 'number' ? { turn: event.data.turn } : {}),
      };
      if (this.refreshPromise) {
        this.factsDuringRefresh.set(event.terminal, { ...this.factsDuringRefresh.get(event.terminal), ...facts });
      }
      if (!terminal) continue;
      const next = this.mergeTerminalFacts(terminal, facts);
      if (next === terminal) continue;
      const terminals = this.snapshot.terminals.map(t => t === terminal ? next : t);
      this.snapshot = { ...this.snapshot, terminals, updatedAt: Date.now() };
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
      this.emit('stream-closed', { address: stream.address, reason: `core-disconnected:${reason}` });
    }
    this.streams.clear();
    this.channelToAddress.clear();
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
        void this.refresh().catch((e) => this.log('poll-error', { error: errorMessage(e) }));
      }
    }, 800);
    if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
  }

  refresh(): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise;
    const promise = this.doRefresh()
      .catch((e) => {
        this.log('refresh-failed', { error: errorMessage(e) });
        throw e;
      })
      .finally(() => {
        if (this.refreshPromise === promise) this.refreshPromise = null;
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
      this.docCache.set(machine || '', result?.value ?? null);
      return { machine, spaces: doc.spaces };
    } catch (e) {
      return { machine, spaces: [], error: errorMessage(e) };
    }
  }

  private async doRefresh(): Promise<void> {
    const client = this.client;
    if (!client?.isConnected) return;
    this.factsDuringRefresh.clear();
    const list = await client.request<RawListResult>('terminal.list', { all: false });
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

    const docs: MachineDoc[] = [];
    const connectedMachines = machines.filter((m) => m.connected).map((m) => m.name);
    const [localDoc, ...remoteDocs] = await Promise.all([
      this.fetchDoc(null),
      ...connectedMachines.map((name) => this.fetchDoc(name)),
    ]);
    if (localDoc) docs.push(localDoc);
    for (const d of remoteDocs) docs.push(d);

    if (this.client !== client) return;
    const currentTerminals = terminals.map(terminal => {
      const facts = this.factsDuringRefresh.get(terminal.address);
      return facts ? this.mergeTerminalFacts(terminal, facts) : terminal;
    });
    this.factsDuringRefresh.clear();

    // Only project live directories onto normalized copies, never the shared document.
    const folders = new Map(currentTerminals.filter(t => t.state !== 'finished').map(t => [t.address, t.cwd]));
    for (const doc of docs) {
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
    this.snapshot = newSnapshot;
    this.trackActivity(currentTerminals);
    this.hasSnapshot = true;
    this.emitSnapshot();
  }

  private trackActivity(terminals: TerminalInfo[]): void {
    const seen = new Set<string>();
    for (const t of terminals) {
      seen.add(t.address);
      const statusState = t.status?.state ? String(t.status.state) : '';
      const sig = `${t.state || ''}:${statusState}:${t.reason || ''}`;
      const previous = this.lastActivity.get(t.address);
      // Some updates omit the app, and core may clear status at exit.
      const sameTerminal = previous && previous.created === t.created_ms;
      const program = notificationProgram(t, this.programNames)
        ?? (sameTerminal && !t.status?.app && (statusState || t.state === 'finished') ? previous.program : undefined);
      this.lastActivity.set(t.address, { sig, program, created: t.created_ms });
      if (!this.hasSnapshot || previous === undefined || previous.sig === sig) continue;
      if (
        t.state === 'live' &&
        (statusState === 'done' || statusState === 'blocked' || statusState === 'error')
      ) {
        const event = statusState === 'done' ? 'finished' : statusState === 'blocked' ? 'needs attention' : 'reported an error';
        this.emit('terminal-note', {
          address: t.address,
          title: `${program ?? 'Agent'} ${event}`,
          tone: statusState === 'blocked' || statusState === 'error' ? 'warning' : 'success',
        });
      } else if (t.state === 'finished') {
        this.emit('terminal-note', {
          address: t.address,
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
    mutate: (doc: SpaceDocValue, raw: unknown) => DocMutationOutcome<T>,
  ): Promise<T> {
    const key = machine || '';
    const previous = this.docQueues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(() => this.performDocMutation(machine, mutate));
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
    mutate: (doc: SpaceDocValue, raw: unknown) => DocMutationOutcome<T>,
  ): Promise<T> {
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const got = await client.request<RawDocResult>('doc.get', { name: 'herdr-app', on: machine || null });
      const doc = normalizeDoc(got?.value);
      const outcome = mutate(structuredClone(doc), got?.value);
      if (!outcome.changed) {
        this.docCache.set(machine || '', got?.value ?? null);
        return outcome.result;
      }
      try {
        await client.request('doc.set', {
          name: 'herdr-app',
          on: machine || null,
          value: outcome.value ?? doc,
          version: got?.version ?? 0,
        });
        this.docCache.set(machine || '', outcome.value ?? doc);
        return outcome.result;
      } catch (e) {
        lastError = e;
        if (isConflictError(e)) continue;
        throw e;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('doc mutation conflicted repeatedly');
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
    labels,
    argv,
    env,
  }: {
    machine: string | null;
    cwd?: string;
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
    if (argv && argv.length) params.argv = argv;
    if (env && Object.keys(env).length) params.env = env;
    const run = await client.request<RawTerminal>('terminal.run', params);
    if (!run || typeof run.address !== 'string') throw new Error('terminal.run returned no address');
    return run;
  }

  private async killTerminalQuiet(address: string): Promise<void> {
    const client = this.client;
    if (!client?.isConnected) return;
    try {
      await client.request('terminal.kill', { terminal: address });
    } catch (e) {
      this.log('kill-quiet-failed', { address, error: errorMessage(e) });
    }
  }

  private async killTerminals(addresses: string[]): Promise<void> {
    for (const address of addresses) {
      await this.killTerminalQuiet(address);
    }
  }

  private terminalInfo(address: string): TerminalInfo | null {
    return this.snapshot.terminals.find((t) => t.address === address) ?? null;
  }

  private defaultFolder(machine: string | null, requested?: string | null): string | undefined {
    if (requested) return requested;
    if (machine) return undefined;
    return os.homedir();
  }

  async action(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (name) {
      case 'space.new':
        return this.actionSpaceNew(args);
      case 'space.close':
        return this.actionSpaceClose(args);
      case 'space.rename':
        return this.actionSpaceRename(args);
      case 'tab.new':
        return this.actionTabNew(args);
      case 'tab.close':
        return this.actionTabClose(args);
      case 'tab.rename':
        return this.actionTabRename(args);
      case 'pane.split':
        return this.actionPaneSplit(args);
      case 'pane.close':
        return this.actionPaneClose(args);
      case 'pane.swap':
        return this.actionPaneSwap(args);
      case 'terminal.kill':
        return this.actionTerminalKill(args);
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
    const machine = argOptionalString(args, 'machine');
    const requestedFolder = argOptionalString(args, 'folder');
    const name = argString(args, 'name', '');
    const folder = this.defaultFolder(machine, requestedFolder);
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
          folder: stripTrailingSlashes(typeof term.cwd === 'string' ? term.cwd : folder || ''),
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
      await this.killTerminalQuiet(qualifyAddress(machine, localId));
      throw e;
    }
    await this.refresh();
    return { spaceId, tabId, paneId, terminal: term };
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
    const folder = this.defaultFolder(machine, requestedFolder || space.folder || null);
    const tabId = newId('tb');
    const paneId = newId('p');
    const term = await this.runTerminal({
      machine,
      cwd: folder,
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
      await this.killTerminalQuiet(qualifyAddress(machine, localId));
      throw e;
    }
    await this.refresh();
    return { spaceId, tabId, paneId, terminal: term };
  }

  private async actionPaneSplit(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const paneId = argString(args, 'paneId');
    const direction = argString(args, 'direction', 'right') === 'down' ? 'down' : 'right';
    const argv = Array.isArray(args.argv)
      ? args.argv.filter((x): x is string => typeof x === 'string')
      : undefined;
    const spaces = await this.currentDocSpaces(machine);
    const tab = spaces.find((s) => s.id === spaceId)?.tabs.find((t) => t.id === tabId);
    if (!tab) throw new Error(`tab not found: ${tabId}`);
    const target = listPanes(tab.root).find((p) => p.id === paneId);
    if (!target) throw new Error(`pane not found: ${paneId}`);
    const targetTerminal = target.content.terminal
      ? this.terminalInfo(qualifyAddress(machine, target.content.terminal))
      : null;
    const spaceFolder = spaces.find((s) => s.id === spaceId)?.folder || null;
    const folder = this.defaultFolder(machine, targetTerminal?.cwd || spaceFolder);
    const newPaneId = newId('p');
    const newContainerId = newId('n');
    const term = await this.runTerminal({
      machine,
      cwd: folder,
      argv,
      labels: { 'plug.space': spaceId, 'plug.tab': tabId, 'plug.pane': newPaneId },
    });
    const localId = localTerminalId(String(term.address));
    try {
      await this.withDoc(machine, (doc) => {
        const hit = findTab(doc, spaceId, tabId);
        if (!hit) throw new Error(`tab not found: ${tabId}`);
        const newBlock: PaneBlock = {
          id: newPaneId,
          type: 'block',
          content: { terminal: localId },
          size: { weight: 1 },
        };
        const next = splitPaneNode(hit.tab.root, paneId, direction, newBlock, newContainerId);
        if (!next) throw new Error(`pane not found: ${paneId}`);
        hit.tab.root = next;
        return { changed: true, value: doc, result: true };
      });
    } catch (e) {
      await this.killTerminalQuiet(qualifyAddress(machine, localId));
      throw e;
    }
    await this.refresh();
    return { spaceId, tabId, paneId: newPaneId, terminal: term };
  }

  private pruneTerminalFromDoc(machine: string | null, localId: string): Promise<void> {
    return this.withDoc(machine, (doc) => {
      let changed = false;
      for (const space of [...doc.spaces]) {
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

  private async actionPaneClose(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const paneId = argString(args, 'paneId');
    let terminalId: string | null = null;
    await this.withDoc(machine, (doc) => {
      const hit = findPaneInDoc(doc, spaceId, tabId, paneId);
      if (!hit) return { changed: false, result: undefined };
      terminalId = hit.pane.content.terminal || null;
      const result = removePaneNode(hit.tab.root, paneId);
      if (!result.removed) return { changed: false, result: undefined };
      if (result.node) {
        hit.tab.root = result.node;
      } else {
        hit.space.tabs = hit.space.tabs.filter((t) => t.id !== tabId);
        if (hit.space.tabs.length === 0) {
          doc.spaces = doc.spaces.filter((s) => s.id !== spaceId);
        }
      }
      return { changed: true, value: doc, result: undefined };
    });
    if (terminalId) await this.killTerminalQuiet(qualifyAddress(machine, terminalId));
    await this.refresh();
    return { ok: true };
  }

  private async actionTabClose(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    let terminals: string[] = [];
    await this.withDoc(machine, (doc) => {
      const hit = findTab(doc, spaceId, tabId);
      if (!hit) return { changed: false, result: undefined };
      terminals = terminalIdsInTab(hit.tab);
      hit.space.tabs = hit.space.tabs.filter((t) => t.id !== tabId);
      if (hit.space.tabs.length === 0) {
        doc.spaces = doc.spaces.filter((s) => s.id !== spaceId);
      }
      return { changed: true, value: doc, result: undefined };
    });
    await this.killTerminals(terminals.map((id) => qualifyAddress(machine, id)));
    await this.refresh();
    return { ok: true };
  }

  private async actionSpaceClose(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    let terminals: string[] = [];
    await this.withDoc(machine, (doc) => {
      const space = doc.spaces.find((s) => s.id === spaceId);
      if (!space) return { changed: false, result: undefined };
      terminals = terminalIdsInSpace(space);
      doc.spaces = doc.spaces.filter((s) => s.id !== spaceId);
      return { changed: true, value: doc, result: undefined };
    });
    await this.killTerminals(terminals.map((id) => qualifyAddress(machine, id)));
    await this.refresh();
    return { ok: true };
  }

  private async actionSpaceRename(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const name = argString(args, 'name');
    await this.withDoc(machine, (doc) => {
      const space = doc.spaces.find((s) => s.id === spaceId);
      if (!space) return { changed: false, result: undefined };
      space.name = name;
      return { changed: true, value: doc, result: undefined };
    });
    await this.refresh();
    return { ok: true };
  }

  private async actionTabRename(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const name = argString(args, 'name');
    await this.withDoc(machine, (doc) => {
      const hit = findTab(doc, spaceId, tabId);
      if (!hit) return { changed: false, result: undefined };
      hit.tab.name = name;
      return { changed: true, value: doc, result: undefined };
    });
    await this.refresh();
    return { ok: true };
  }

  private async actionPaneSwap(args: Record<string, unknown>): Promise<unknown> {
    const machine = argOptionalString(args, 'machine');
    const spaceId = argString(args, 'spaceId');
    const tabId = argString(args, 'tabId');
    const a = argString(args, 'a');
    const b = argString(args, 'b');
    if (!a || !b || a === b) return { ok: false };
    await this.withDoc(machine, (doc) => {
      const hit = findTab(doc, spaceId, tabId);
      if (!hit) return { changed: false, result: undefined };
      const result = swapPaneNodes(hit.tab.root, a, b);
      if (!result.swapped) return { changed: false, result: undefined };
      hit.tab.root = result.node;
      return { changed: true, value: doc, result: undefined };
    });
    await this.refresh();
    return { ok: true };
  }

  private async actionTerminalKill(args: Record<string, unknown>): Promise<unknown> {
    const address = argString(args, 'address');
    if (!address) throw new Error('terminal.kill requires an address');
    const parsed = parseAddress(address);
    await this.killTerminalQuiet(address);
    try {
      await this.pruneTerminalFromDoc(parsed.machine, parsed.localId);
    } catch (e) {
      this.log('prune-after-kill-failed', { address, error: errorMessage(e) });
    }
    this.closeStreamForAddress(address, 'terminal-closed');
    await this.refresh();
    return { ok: true };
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
      this.sendInput(address, bracketedPaste(clip.text));
      return { pasted: 'text', length: clip.text.length };
    }
    return { pasted: 'none' };
  }

  attachTerminal(
    address: string,
    opts: { cols: number; rows: number; display?: unknown; history?: number; preserveSize?: boolean },
  ): Promise<StreamMeta> {
    const existing = this.streams.get(address);
    if (existing) {
      const meta: StreamMeta = {
        address,
        channel: existing.channel,
        automaticInput: existing.automaticInput,
        resizeNotifications: false,
        cols: existing.cols,
        rows: existing.rows,
        terminal: null,
        alreadyAttached: true,
      };
      return Promise.resolve(meta);
    }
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
      return Promise.reject(new RangeError('attach cols/rows must be integers in 1..65535'));
    }
    const history = Math.max(0, Math.min(100000, Math.trunc(opts.history ?? 1000)));
    const client = this.client;
    if (!client?.isConnected) return Promise.reject(new Error('core not connected'));
    return (async () => {
      const remote = parseAddress(address).machine !== null;
      const current = opts.preserveSize && remote
        ? await client.request<RawTerminal>('terminal.get', { terminal: address })
        : null;
      const attachCols = current?.cols || cols;
      const attachRows = current?.rows || rows;
      const response = await client.request<RawAttachResult>('terminal.attach', {
        terminal: address,
        cols: attachCols,
        rows: attachRows,
        display: sanitizeDisplay(opts.display),
        history: Number.isFinite(history) ? history : 1000,
        observe: false,
        resize_notifications: false,
        resumed: false,
      });
      if (!response || !Number.isInteger(response.channel) || response.channel <= 0) {
        throw new Error('terminal.attach did not return a valid stream channel');
      }
      const channel = response.channel;
      // A remote cold replay can exceed the initial 256 KiB wire window. Let it
      // arrive without waiting for a renderer acknowledgement to cross SSH.
      // Reclaim the extra credit as the renderer consumes the initial output.
      const startupCredit = history > 0 && remote ? 256 * 1024 : 0;
      const record: StreamRecord = {
        address,
        channel,
        automaticInput: response.automatic_input !== false,
        cols: response.terminal?.cols ?? attachCols,
        rows: response.terminal?.rows ?? attachRows,
        pendingBytes: 0,
        maxPendingBytes: 0,
        startupCredit,
        traceUntil: startupCredit && process.env.ELECTRON_RENDERER_URL ? Date.now() + 3000 : 0,
      };
      this.streams.set(address, record);
      this.channelToAddress.set(channel, address);
      if (startupCredit) client.credit(channel, startupCredit);
      this.log('attached', { address, channel, automaticInput: record.automaticInput, cols: record.cols, rows: record.rows, requestedCols: cols, requestedRows: rows, history, startupCredit });
      const buffered = this.unclaimed.get(channel);
      if (buffered) {
        this.unclaimed.delete(channel);
        for (const chunk of buffered) {
          this.unclaimedBytes -= chunk.length;
          this.onStreamData(channel, chunk);
        }
      }
      return {
        address,
        channel,
        automaticInput: record.automaticInput,
        resizeNotifications: response.resize_notifications === true,
        cols: record.cols,
        rows: record.rows,
        terminal: response.terminal ?? null,
        alreadyAttached: false,
      };
    })();
  }

  private closeStreamForAddress(address: string, reason: string): void {
    const stream = this.streams.get(address);
    if (!stream) return;
    this.streams.delete(address);
    this.channelToAddress.delete(stream.channel);
    try {
      if (this.client?.isConnected) this.client.closeStream(stream.channel);
    } catch {}
    this.emit('stream-closed', { address, reason });
  }

  detachTerminal(address: string): void {
    this.closeStreamForAddress(address, 'detached');
  }

  private onStreamData(channel: number, payload: Buffer): void {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    if (channel === this.statusChannel) {
      this.onStatusData(channel, buf);
      return;
    }
    const address = this.channelToAddress.get(channel);
    if (!address) {
      const list = this.unclaimed.get(channel) || [];
      list.push(buf);
      this.unclaimedBytes += buf.length;
      this.unclaimed.set(channel, list);
      while (this.unclaimedBytes > 32 * 1024 * 1024 && list.length) {
        const dropped = list.shift();
        if (dropped) this.unclaimedBytes -= dropped.length;
      }
      return;
    }
    const stream = this.streams.get(address);
    if (!stream) return;
    stream.pendingBytes += buf.length;
    stream.maxPendingBytes = Math.max(stream.maxPendingBytes, stream.pendingBytes);
    if (stream.traceUntil > Date.now()) {
      this.log('initial-stream-data', { address, channel, bytes: buf.length, pending: stream.pendingBytes });
    }
    this.emit('stream-data', { address, data: buf });
  }

  private onStreamClose(channel: number, reason: unknown): void {
    if (channel === this.statusChannel) {
      this.statusChannel = null;
      if (this.client?.isConnected) void this.subscribeStatus(this.client);
      return;
    }
    const address = this.channelToAddress.get(channel);
    if (!address) return;
    const stream = this.streams.get(address);
    if (stream) {
      this.streams.delete(address);
      this.channelToAddress.delete(channel);
    }
    this.emit('stream-closed', { address, reason: reason ?? null });
  }

  hasStream(address: string): boolean {
    return this.streams.has(address);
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

  credit(address: string, bytes: number): void {
    const stream = this.streams.get(address);
    if (!stream) throw new Error(`terminal is not attached: ${address}`);
    const client = this.client;
    if (!client?.isConnected) throw new Error('core not connected');
    const n = Math.trunc(Number(bytes));
    if (!Number.isInteger(n) || n <= 0) throw new RangeError('credit bytes must be a positive integer');
    if (n > stream.pendingBytes) {
      throw new Error(`credit ${n} exceeds pending consumed backlog ${stream.pendingBytes}`);
    }
    stream.pendingBytes -= n;
    const reclaimed = Math.min(stream.startupCredit, n);
    stream.startupCredit -= reclaimed;
    if (n > reclaimed) client.credit(stream.channel, n - reclaimed);
  }
}
