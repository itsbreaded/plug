import { Buffer } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import { WorldService } from '../src/main/world-service';

interface MockFunction<Args extends unknown[] = unknown[], Result = unknown> {
  (...args: Args): Result;
  mock: { calls: Args[] };
  mockImplementation(fn: (...args: Args) => Result): this;
}

interface FakeClient {
  isConnected: boolean;
  request: MockFunction<[string, Record<string, unknown>?], Promise<unknown>>;
  credit: MockFunction<[number, number], void>;
  closeStream: MockFunction<[number], void>;
}

interface StreamState {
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

interface ServiceInternals {
  client: FakeClient;
  unclaimedBytes: number;
  statusChannel: number | null;
  subscribeStatus(client: FakeClient): Promise<void>;
  streams: Map<string, StreamState>;
  channelToAddress: Map<number, string>;
  newRemoteTerminals: Set<string>;
  on(event: string, listener: (event: Record<string, unknown>) => void): void;
  runTerminal(args: Record<string, unknown>): Promise<{ address: string }>;
  killTerminalQuiet(address: string): Promise<void>;
  onConnected(hello: { core: { id: string }; version: string; features?: string[] }): void;
  onStatusData(channel: number, payload: Buffer): void;
  onStreamData(channel: number, payload: Buffer | { cols: number; rows: number; leads: boolean }): void;
  onStreamClose(channel: number, reason: unknown): void;
}

function createService() {
  const service = new WorldService({
    pipePath: '\\\\.\\pipe\\plug-world-service-test',
    clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }),
  });
  const client: FakeClient = {
    isConnected: true,
    request: vi.fn(),
    credit: vi.fn(),
    closeStream: vi.fn(),
  };
  const internals = service as unknown as ServiceInternals;
  internals.client = client;
  return { service, internals, client };
}

describe('ordered grid negotiation', () => {
  it.each([[true, true], [true, false], [false, true], [false, false]])(
    'requires both hello (%s) and attach (%s), including frames before the response', async (hello, attach) => {
      const { service, client, internals } = createService();
      internals.onConnected({ core: { id: 'core' }, version: '0.1.23', features: hello ? ['size_control'] : [] });
      const facts = vi.fn(), resize = vi.fn(), sendAutomatic = vi.fn();
      Object.assign(client, { facts, resize, sendAutomatic });
      const events: unknown[] = [];
      service.on('stream-data', event => events.push(event.data.toString()));
      service.on('size-control', event => events.push(event.grid.cols));
      client.request.mockImplementation(async () => ({
        channel: 33, automatic_input: true, size_control: attach, terminal: { cols: 80, rows: 24 },
      }));
      const pending = service.attachTerminal('t1', { cols: 80, rows: 24 });
      internals.onStreamData(33, { cols: 80, rows: 24, leads: true });
      internals.onStreamData(33, Buffer.from('abc'));
      internals.onStreamData(33, { cols: 96, rows: 30, leads: false });
      internals.onStreamData(33, Buffer.from('def'));
      const negotiated = hello && attach;
      expect((await pending).sizeControl).toBe(negotiated);
      expect(client.request.mock.calls[0]?.[1]?.size_control).toBe(hello || undefined);
      expect(events).toEqual(negotiated ? [80, 'abc', 96, 'def'] : ['abc', 'def']);
      expect(internals.unclaimedBytes).toBe(0);
      expect(internals.streams.get('t1')?.pendingBytes).toBe(6);
      const current = await service.attachTerminal('t1', { cols: 80, rows: 24 });
      expect(current).toMatchObject({ sizeControl: negotiated, cols: negotiated ? 96 : 80 });
      service.resizeStream('t1', 120, 36);
      expect(facts.mock.calls).toEqual(negotiated ? [[33, { size: { cols: 120, rows: 36 } }]] : []);
      expect(resize.mock.calls).toEqual(negotiated ? [] : [[33, 120, 36]]);
      const geometry = '\x1b[48;30;96;480;768t';
      const cursor = '\x1b[1;2R';
      service.sendReply('t1', Buffer.from(geometry));
      service.sendReply('t1', Buffer.from(cursor + geometry));
      expect(sendAutomatic.mock.calls.map(([, data]) => data.toString()))
        .toEqual(negotiated ? [cursor] : [geometry, cursor + geometry]);
    });
});

describe('foreground process updates', () => {
  it.each(['t1', 'peer/t1'])('tracks %s before the next poll and across a pending refresh', async address => {
    const { service, internals, client } = createService();
    const machine = address === 't1' ? null : 'peer';
    const leader = { pid: 42, name: 'codex', argv: ['codex'], cwd: '/project' };
    const terminal = { address, machine, id: 't1', labels: {}, created_ms: 1, state: 'live', cwd: '/old' };
    Object.assign(service.getSnapshot(), { connected: true, coreId: 'core', terminals: [terminal],
      machines: [{ name: 'peer', connected: true, raw: { id: 'peer-id' } }] });
    const doc = Promise.withResolvers<unknown>();
    client.request.mockImplementation(async method => method === 'doc.get' ? doc.promise :
      { machines: [{ name: 'peer', state: 'connected', id: 'peer-id' }], terminals: [terminal] });
    const send = (data: unknown) => internals.onStatusData(1, Buffer.from(JSON.stringify({
      method: 'event', params: { type: 'foreground', terminal: address, data },
    }) + '\n'));
    const polling = service.refresh();
    send(leader);
    const current = () => service.getSnapshot().terminals[0];
    expect(current()).toMatchObject({ cwd: '/project', raw: { foreground: leader } });
    send({ ...leader, pid: -1 });
    expect(current()?.raw).toMatchObject({ foreground: leader });
    send(null);
    expect(current()).toMatchObject({ cwd: '/project', raw: { foreground: null } });
    doc.resolve({ value: { spaces: [] } });
    await polling;
    expect(current()).toMatchObject({ cwd: '/project', raw: { foreground: null, last_cwd: '/project' } });
  });
});

describe('core reconnection', () => {
  it('discards an already closed status subscription and its early reports', async () => {
    const { internals, client } = createService();
    client.request.mockImplementation(async () => ({ channel: 40 }));
    const subscribing = internals.subscribeStatus(client);
    internals.onStreamData(40, Buffer.from('stale'));
    internals.onStreamClose(40, 'gone');
    await subscribing;
    expect(internals.statusChannel).toBeNull();
    expect(internals.unclaimedBytes).toBe(0);
    internals.onStreamData(40, Buffer.from('late'));
    expect(internals.unclaimedBytes).toBe(0);
  });

  it.each(['existing', 'replacement'])('waits for fresh placement before publishing a connected %s core', async id => {
    const { service, client, internals } = createService();
    const stale = { address: 't1', id: 't1', machine: null, labels: {}, state: 'live', created_ms: 1,
      status: { app: 'old', state: 'working' } };
    Object.assign(service.getSnapshot(), { coreId: 'existing', terminals: [stale] });
    const seen: string[] = [];
    service.on('snapshot', world => {
      if (world.connected) seen.push(world.terminals[0]?.status?.app);
    });
    const doc = Promise.withResolvers<unknown>();
    client.request.mockImplementation(async method => method === 'doc.get' ? doc.promise :
      { machines: [], terminals: [{ ...stale, created_ms: 2, status: null }] });
    internals.onConnected({ core: { id }, version: 'fixture' });
    const polling = service.refresh();
    internals.onStatusData(1, Buffer.from(JSON.stringify({ method: 'event', params: {
      type: 'status', terminal: 't1', data: { status: { app: 'fresh', state: 'working' }, status_ms: 20 },
    } }) + '\n'));
    expect(service.getSnapshot().connected).toBe(false);
    expect(seen).toEqual([]);
    doc.resolve({ value: { spaces: [] } });
    await polling;
    expect(seen).toEqual(['fresh']);
    expect(service.getSnapshot().terminals[0]?.created_ms).toBe(2);
  });
});

describe('remote document polling', () => {
  it('halves stable timer reads without counting cached data as recovery evidence', async () => {
    const { service, client } = createService();
    const peer = { name: 'm', id: 'one', state: 'connected' };
    const terminals: { address: string; created_ms: number }[] = [];
    let reads = 0;
    let fail = false;
    client.request.mockImplementation(async (method, params) => {
      if (method === 'terminal.list') return structuredClone({ machines: [peer], terminals });
      if (params.on === 'm') {
        reads++;
        if (fail) throw Error('offline');
      }
      return { value: { spaces: [] } };
    });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10000);
    try {
      await service.refresh();
      clock.mockReturnValue(10800);
      await service.refresh(true);
      expect(reads).toBe(1);
      expect(service.getSnapshot().docs[1]?.polledAt).toBe(10000);
      clock.mockReturnValue(11600);
      await service.refresh(true);
      expect(reads).toBe(2);
      expect(service.getSnapshot().docs[1]?.polledAt).toBe(11600);
      await Promise.all([service.refresh(true), service.refresh()]);
      expect(reads).toBe(3);
      terminals.push({ address: 'm/t1', created_ms: 1 });
      await service.refresh(true);
      terminals[0]!.created_ms++;
      await service.refresh(true);
      terminals.pop();
      await service.refresh(true);
      expect(reads).toBe(6);
      peer.id = 'two';
      fail = true;
      await service.refresh(true);
      expect(service.getSnapshot().docs[1]?.error).toBe('offline');
      fail = false;
      await service.refresh(true);
      expect(reads).toBe(8);
      peer.state = 'disconnected';
      await service.refresh(true);
      expect(service.getSnapshot().docs).toHaveLength(1);
      peer.state = 'connected';
      await service.refresh(true);
      expect(reads).toBe(9);
    } finally {
      clock.mockRestore();
    }
  });
});

describe('remote attach preservation', () => {
  it.each(['m/t1', 't1'])('grants extra credit only to a remote viewer even without history (%s)', async address => {
    const { service, client } = createService();
    client.request.mockImplementation(async () => ({ channel: 7 }));
    await service.attachTerminal(address, { cols: 80, rows: 24, history: 0 });
    expect(client.credit.mock.calls).toEqual(address === 't1' ? [] : [[7, 1792 * 1024]]);
  });

  it.each(['active', 'pending', 'missing'])('retires the %s viewer when a peer alias changes or disappears', async phase => {
    const { service, client } = createService();
    const address = 'm/t1';
    const opts = { cols: 80, rows: 24, history: 0 };
    const first = Promise.withResolvers<unknown>();
    const terminal = { address, machine: 'm', id: 't1', labels: {}, state: 'live', created_ms: 1 };
    Object.assign(service.getSnapshot(), { connected: true, coreId: 'core', terminals: [terminal],
      machines: [{ name: 'm', connected: true, raw: { id: 'old' } }] });
    let missing = phase === 'missing';
    let calls = 0;
    client.request.mockImplementation(async method => {
      if (method === 'terminal.list' && missing) return { machines: [], terminals: [] };
      if (method === 'terminal.attach') return ++calls === 1 ? first.promise : { channel: 32 };
      if (method === 'terminal.list') return { machines: [{ name: 'm', id: 'new', state: 'connected' }], terminals: [terminal] };
      if (method === 'doc.get') return { value: { spaces: [] } };
      throw Error(method);
    });
    const old = service.attachTerminal(address, opts);
    if (phase !== 'pending') {
      first.resolve({ channel: 31 });
      await old;
    }
    await service.refresh();
    if (missing) {
      missing = false;
      await service.refresh();
    }
    const next = service.attachTerminal(address, opts);
    first.resolve({ channel: 31 });
    if (phase === 'pending') await expect(old).rejects.toThrow('detached');
    expect((await next).channel).toBe(32);
    expect(client.closeStream.mock.calls).toEqual([[31]]);
    await service.refresh();
    expect((await service.attachTerminal(address, opts)).alreadyAttached).toBe(true);
    expect(calls).toBe(2);
  });
  it('rejects a close in the attach reply batch without losing a concurrent paint', async () => {
    const { service, internals, client } = createService();
    const paint: string[] = [];
    service.on('stream-data', event => paint.push(event.data.toString()));
    let channel = 40;
    client.request.mockImplementation(async () => ({ channel: ++channel }));
    const opts = { cols: 80, rows: 24, history: 0 };
    const first = service.attachTerminal('t1', opts);
    const other = service.attachTerminal('t2', opts);
    internals.onStreamData(41, Buffer.from('stale'));
    internals.onStreamData(42, Buffer.from('other'));
    internals.onStreamClose(41, 'gone');
    await expect(first).rejects.toThrow('closed while attaching');
    await expect(other).resolves.toMatchObject({ channel: 42 });
    expect(internals.unclaimedBytes).toBe(0);
    const retry = service.attachTerminal('t1', opts);
    internals.onStreamData(43, Buffer.from('new'));
    await expect(retry).resolves.toMatchObject({ channel: 43, alreadyAttached: false });
    expect(paint).toEqual(['other', 'new']);
  });

  it('deduplicates concurrent attaches and preserves a remote grid', async () => {
    const { service, client } = createService();
    const get = Promise.withResolvers<{ cols: number; rows: number }>();
    client.request.mockImplementation((method: string) => {
      if (method === 'terminal.get') return get.promise;
      if (method === 'terminal.attach') {
        return Promise.resolve({
          channel: 11,
          automatic_input: true,
          resize_notifications: false,
          terminal: { address: 'm/t1', cols: 80, rows: 30 },
        });
      }
      return Promise.resolve(undefined);
    });
    const first = service.attachTerminal('m/t1', { cols: 100, rows: 40, history: 1000 });
    const second = service.attachTerminal('m/t1', { cols: 100, rows: 40, history: 1000 });
    expect(second).toBe(first);
    get.resolve({ cols: 80, rows: 30 });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(a).toMatchObject({ channel: 11, cols: 80, rows: 30, preservedSize: true });
    const attachCall = client.request.mock.calls.find(([method]) => method === 'terminal.attach');
    expect(attachCall?.[1]).toMatchObject({ cols: 80, rows: 30, history: 1000 });
    expect(client.credit.mock.calls).toEqual([[11, 1792 * 1024]]);
  });

  it('fits a detached remote terminal whose grid is the 200x120 headless default', async () => {
    const { service, client } = createService();
    client.request.mockImplementation((method: string) => {
      if (method === 'terminal.get') return Promise.resolve({ cols: 200, rows: 120 });
      if (method === 'terminal.attach') {
        return Promise.resolve({
          channel: 12,
          automatic_input: true,
          resize_notifications: false,
          terminal: { address: 'm/t2', cols: 100, rows: 40 },
        });
      }
      return Promise.resolve(undefined);
    });
    const meta = await service.attachTerminal('m/t2', { cols: 100, rows: 40, history: 1000 });
    expect(meta).toMatchObject({ cols: 100, rows: 40, preservedSize: false });
    const attachCall = client.request.mock.calls.find(([method]) => method === 'terminal.attach');
    expect(attachCall?.[1]).toMatchObject({ cols: 100, rows: 40 });
  });

  it('rejects an attach that was detached while terminal.get was in flight', async () => {
    const { service, client } = createService();
    const get = Promise.withResolvers<{ cols: number; rows: number }>();
    client.request.mockImplementation((method: string) => {
      if (method === 'terminal.get') return get.promise;
      return Promise.resolve({ channel: 13, terminal: { address: 'm/t3', cols: 80, rows: 30 } });
    });
    const attaching = service.attachTerminal('m/t3', { cols: 100, rows: 40, history: 1000 });
    service.detachTerminal('m/t3');
    get.resolve({ cols: 80, rows: 30 });
    await expect(attaching).rejects.toThrow('terminal detached while attaching');
    expect(
      client.request.mock.calls.some(([method]) => method === 'terminal.attach'),
    ).toBe(false);
  });

  it('removes a Plug-launched remote terminal from first-attach tracking when killed', async () => {
    const { internals, client } = createService();
    client.request.mockImplementation((method: string) => {
      if (method === 'terminal.run') return Promise.resolve({ address: 'm/t4' });
      return Promise.resolve(undefined);
    });
    await internals.runTerminal({ machine: 'm', labels: {} });
    expect(internals.newRemoteTerminals.has('m/t4')).toBe(true);
    await internals.killTerminalQuiet('m/t4');
    expect(internals.newRemoteTerminals.has('m/t4')).toBe(false);
  });
});

describe('stream credit accounting', () => {
  it('maintains the window, ignores stale channels, and bounds credit', () => {
    const { service, internals, client } = createService();
    const stream: StreamState = {
      address: 'm/t5',
      channel: 21,
      automaticInput: true,
      cols: 80,
      rows: 24,
      pendingBytes: 1000,
      maxPendingBytes: 1000,
      preservedSize: false,
      traceUntil: 0,
    };
    internals.streams.set('m/t5', stream);
    service.credit('m/t5', 21, 50);
    expect(stream.pendingBytes).toBe(950);
    expect(client.credit).toHaveBeenCalledWith(21, 50);
    service.credit('m/t5', 21, 200);
    expect(stream.pendingBytes).toBe(750);
    expect(client.credit).toHaveBeenCalledWith(21, 200);
    service.credit('m/t5', 99, 50);
    client.isConnected = false;
    service.credit('m/t5', 21, 50);
    client.isConnected = true;
    expect(client.credit).toHaveBeenCalledTimes(2);
    expect(stream.pendingBytes).toBe(750);
    expect(() => service.credit('m/t5', 21, 1000)).toThrow('exceeds pending consumed backlog');
  });

  it('tags data and close with the channel and ignores credit arriving after close', () => {
    const { service, internals, client } = createService();
    internals.streams.set('m/t6', {
      address: 'm/t6',
      channel: 31,
      automaticInput: true,
      cols: 80,
      rows: 24,
      pendingBytes: 0,
      maxPendingBytes: 0,
      preservedSize: false,
      traceUntil: 0,
    });
    internals.channelToAddress.set(31, 'm/t6');
    const data: Array<Record<string, unknown>> = [];
    const closed: Array<Record<string, unknown>> = [];
    internals.on('stream-data', (event) => data.push(event));
    internals.on('stream-closed', (event) => closed.push(event));
    internals.onStreamData(31, Buffer.from('abc'));
    internals.onStreamClose(31, 'closed');
    expect(data[0]).toMatchObject({ address: 'm/t6', channel: 31 });
    expect(data[0]?.data).toEqual(Buffer.from('abc'));
    expect(closed[0]).toMatchObject({ address: 'm/t6', channel: 31, reason: 'closed' });
    service.credit('m/t6', 31, 3);
    expect(client.credit).not.toHaveBeenCalled();
  });
});
