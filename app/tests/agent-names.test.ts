import { describe, expect, it, vi } from 'vitest';
import plugin from '../packages/default-bundle/mods/harness-support/main.js';

function fixture() {
  const machine = { name: 'peer', connected: true, raw: { id: 'original' } };
  const terminals = [null, 'peer'].map(machine => ({
    machine, id: 't1', address: machine ? 'peer/t1' : 't1', state: 'live', created_ms: 10,
    raw: { pid: 11 }, status: { app: 'fixture', state: 'working' },
  }));
  const docs = terminals.map(({ machine }) => ({ machine, spaces: [{ id: 's', tabs: [
    { id: 'tab', root: { type: 'block', id: 'p', content: { terminal: 't1' } } },
  ] }] }));
  const world = { connected: true, coreId: 'core', machines: [machine], terminals, docs };
  let stored: unknown;
  const storage = { get: async () => stored, set: vi.fn(async value => { stored = value; }) };
  const activate = async () => {
    let observe: (next: typeof world) => void;
    const ctx = {
      storage, signal: new AbortController().signal,
      api: { isIsolated: () => true, appHome: () => undefined, action: async () => ({}), getState: () => ({ world }),
        bridge: { onWorld(fn: typeof observe) { observe = fn; } } },
    };
    const stop = await plugin.activate(ctx);
    const list = () => plugin.commands['agent.list'].run(ctx);
    const rename = (name: string, index = 0, expectedName: string | null = null) => {
      const { machine, address } = terminals[index]!;
      return plugin.commands['agent.rename'].run({ ...ctx, placement: { machine, address, paneId: 'p' },
        args: { name, expectedName } });
    };
    return { list, rename, stop, update: () => observe(world) };
  };
  return { activate, world, machine, terminals, storage };
}

describe('reported agent aliases', () => {
  it('stops background sampling even when alias storage is unreadable', async () => {
    vi.useFakeTimers();
    try {
      const { world } = fixture();
      const read = vi.fn(() => ({ world }));
      const stop = await plugin.activate({
        storage: { get: async () => { throw Error('unreadable'); } },
        signal: new AbortController().signal, terminal: {},
        api: { isIsolated: () => true, appHome: () => undefined, action: async () => ({}), getState: read },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);
      read.mockClear();
      await vi.advanceTimersByTimeAsync(1000);
      expect(read).toHaveBeenCalled();
      await stop();
      expect(vi.getTimerCount()).toBe(0);
      read.mockClear();
      await vi.advanceTimersByTimeAsync(3000);
      expect(read).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps aliases through reload, rejects conflicting assignments and permits explicit clearing', async () => {
    const f = fixture();
    const first = await f.activate();
    const claim = first.rename('reviewer_1');
    await expect(first.rename('reviewer_1', 1)).resolves.toEqual({ error: 'agent_name_taken' });
    await expect(claim).resolves.toMatchObject({ name: 'reviewer_1' });
    await first.stop();
    const next = await f.activate();
    expect(next.list()[0].name).toBe('reviewer_1');
    await expect(next.rename('other')).resolves.toEqual({ error: 'target_gone' });
    await expect(next.rename('', 0, 'reviewer_1')).resolves.toMatchObject({ name: null });
    await expect(next.rename('reviewer_1', 1)).resolves.toMatchObject({ name: 'reviewer_1' });
  });

  it.each(['quit', 'harness', 'pid', 'terminal', 'peer', 'core'])('retires the name after %s replacement', async kind => {
    const f = fixture(), p = await f.activate();
    const t = f.terminals[1]!;
    await p.rename('audit', 1);
    f.machine.connected = false;
    p.update();
    f.machine.connected = true;
    expect(p.list()[1].name).toBe('audit');
    if (kind === 'quit') t.status.app = '';
    if (kind === 'harness') t.status.app = 'other';
    if (kind === 'pid') t.raw.pid++;
    if (kind === 'terminal') t.created_ms++;
    if (kind === 'peer') f.machine.raw.id = 'new';
    if (kind === 'core') f.world.coreId = 'new';
    p.update();
    if (kind === 'quit') t.status.app = 'fixture';
    expect(p.list()[1].name).toBeNull();
    await expect(p.rename('audit')).resolves.toMatchObject({ name: 'audit' });
  });

  it('reserves a disconnected peer name until removal and reports a failed save', async () => {
    const f = fixture(), p = await f.activate();
    await p.rename('audit', 1);
    f.machine.connected = false;
    p.update();
    await expect(p.rename('audit')).resolves.toEqual({ error: 'agent_name_taken' });
    f.world.machines.length = 0;
    p.update();
    await p.stop();
    f.storage.set.mockRejectedValueOnce(Error('disk full'));
    await expect(p.rename('audit')).resolves.toEqual({ error: 'outcome_unknown' });
    expect(p.list()[0].name).toBeNull();
  });

  it('refuses an assignment if the original process changed during persistence', async () => {
    const f = fixture(), p = await f.activate();
    f.storage.set.mockImplementationOnce(async () => { f.terminals[0]!.raw.pid++; });
    await expect(p.rename('review')).resolves.toEqual({ error: 'target_gone' });
    expect(p.list()[0].name).toBeNull();
  });
});
