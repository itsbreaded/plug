import { describe, expect, it, vi } from 'vitest';
import { CoreClient } from '../src/main/core-client';
import { WorldService } from '../src/main/world-service';

function fixture() {
  const client = new CoreClient({ pipePath: 'fixture' });
  const write = vi.fn();
  Object.assign(client, { framed: true, closed: false, socket: { write } });
  const reply = (id: number, body: object) =>
    client['onFrame'](0, 0, Buffer.from(JSON.stringify({ id, ...body })));
  return { client, write, reply };
}

it('keeps terminal launch facts separate from missing or replaced foreground processes', async () => {
  const world = new WorldService({ pipePath: 'fixture', clipboardReader: async () =>
    ({ hasText: false, text: '', hasImage: false, imagePng: null }) });
  const root = { id: 'p', type: 'block', content: { terminal: 't1' } };
  const target = { machine: null, spaceId: 's', tabId: 'tab', paneId: 'p', terminal: 't1' };
  const current = { address: 't1', state: 'live', pid: 11, cwd: 'launch', argv: ['shell'], env: { secret: 'private' } };
  const request = vi.fn(async (method: string) => {
    if (method === 'doc.get') return { value: { spaces: [{ id: 's', tabs: [{ id: 'tab', root }] }] } };
    if (method === 'terminal.get') return current;
    throw Error(method);
  });
  Object.assign(world, { client: { isConnected: true, request } });
  const read = () => world.automationTerminal(target, 'process', 0, new AbortController().signal, vi.fn());
  const initial = await read();
  expect(initial).toMatchObject({ pid: 11, foreground: null, cwd: 'launch' });
  expect(initial).not.toHaveProperty('env');
  const foreground = { pid: 12, cwd: 'other', name: 'editor', argv: ['editor', 'a b'] };
  Object.assign(current, { foreground });
  expect(await read()).toMatchObject({ pid: 11, cwd: 'launch', foreground });
  current.state = 'finished';
  await expect(read()).rejects.toMatchObject({ code: 'target_gone' });
});

describe('background pane input', () => {
  it('releases a late viewer after cancellation without closing an unrelated channel', async () => {
    const { client, reply } = fixture();
    const close = vi.spyOn(client, 'closeStream');
    const controller = new AbortController();
    const result = client.request('terminal.attach', {}, controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    reply(2, { result: { channel: 8 } });
    reply(1, { result: { channel: 9 } });
    expect(close).toHaveBeenCalledExactlyOnceWith(9);
  });

  it.each(['success', 'rebound', 'cancelled', 'closed', 'wrong address', 'finished', 'offline'])('handles %s while attaching', async mode => {
    const world = new WorldService({ pipePath: 'fixture', clipboardReader: async () =>
      ({ hasText: false, text: '', hasImage: false, imagePng: null }) });
    const root = { id: 'p', type: 'block', content: { terminal: 't1' } };
    const target = { machine: null, spaceId: 's', tabId: 'tab', paneId: 'p', terminal: 't1' };
    const controller = new AbortController();
    const request = vi.fn(async (method: string) => {
      if (method === 'doc.get') return { value: { spaces: [{ id: 's', tabs: [{ id: 'tab', root }] }] } };
      if (method !== 'terminal.attach') throw Error(method);
      if (mode === 'finished') throw { rpc: { data: { kind: 'finished' } } };
      if (mode === 'offline') throw Error('connection lost');
      if (mode === 'rebound') root.content.terminal = 't2';
      if (mode === 'cancelled') controller.abort();
      if (mode === 'closed') world['onStreamClose'](7, null);
      return { channel: 7, terminal: { address: mode === 'wrong address' ? 't2' : 't1', state: 'live' } };
    });
    const sendData = vi.fn(), closeStream = vi.fn(), started = vi.fn();
    Object.assign(world, { client: { isConnected: true, request, sendData, closeStream } });
    const bytes = Buffer.from([1, 2]);
    const result = world.automationTerminal(target, 'input', bytes, controller.signal, started);
    if (mode === 'success') {
      await expect(result).resolves.toEqual({ terminal: 't1', delivered: true });
      expect(sendData).toHaveBeenCalledExactlyOnceWith(7, bytes);
      expect(started).toHaveBeenCalledOnce();
    } else {
      await expect(result).rejects.toMatchObject(mode === 'cancelled' ? { name: 'AbortError' } :
        { code: mode === 'offline' ? 'unavailable' : 'target_gone' });
      expect(started).not.toHaveBeenCalled();
      expect(sendData).not.toHaveBeenCalled();
    }
    expect(request).toHaveBeenCalledWith('terminal.attach', {
      terminal: 't1', observe: false, resumed: true, cols: 0, rows: 0, history: 0,
    }, controller.signal);
    if (['closed', 'finished', 'offline'].includes(mode)) expect(closeStream).not.toHaveBeenCalled();
    else expect(closeStream).toHaveBeenCalledExactlyOnceWith(7);
    expect(world['streams'].size).toBe(0);
  });
});

describe('core prompt delivery', () => {
  it('waits through a draft past the ordinary RPC timeout without replaying', async () => {
    vi.useFakeTimers();
    try {
      const { client, write, reply } = fixture();
      const controller = new AbortController();
      const result = client.request('terminal.send', {}, controller.signal);
      vi.advanceTimersByTime(61000);
      reply(1, { result: { started: true } });
      await expect(result).resolves.toEqual({ started: true });
      expect(write).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('drops the pending observer on abort and never writes an already cancelled send', async () => {
    const { client, write } = fixture();
    const controller = new AbortController();
    const result = client.request('terminal.send', {}, controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await expect(client.request('terminal.send', {}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(client['pending'].size).toBe(0);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it.each(['blocked', 'outcome_unknown'])('reports %s without retrying or forcing Enter', async (code) => {
    const world = new WorldService({ pipePath: 'fixture', clipboardReader: async () =>
      ({ hasText: false, text: '', hasImage: false, imagePng: null }) });
    const root = { id: 'p', type: 'block', content: { terminal: 't1' } };
    const request = vi.fn(async (method: string) => {
      if (method === 'doc.get') return { value: { spaces: [{ id: 's', tabs: [{ id: 'tab', root }] }] } };
      if (code === 'blocked') throw Object.assign(Error(), { rpc: { data: { kind: code } } });
      throw Error('connection closed');
    });
    Object.assign(world, { client: { isConnected: true, request } });
    const target = { machine: null, spaceId: 's', tabId: 'tab', paneId: 'p', terminal: 't1' };
    const { signal } = new AbortController();
    await expect(world.automationTerminal(target, 'run', 'hello', signal, vi.fn())).rejects.toMatchObject({ code });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith('terminal.send', { terminal: 't1', text: 'hello' }, signal);
  });
});
