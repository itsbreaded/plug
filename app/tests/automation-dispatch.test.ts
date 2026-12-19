import type { WorldSnapshot } from '@plug/sdk';
import { describe, expect, it, vi } from 'vitest';
import { AutomationDispatcher } from '../src/main/automation-dispatch';
import { WorldService } from '../src/main/world-service';
import { checkAgent, methods, agentIdentity, validate } from '../src/shared/automation';

const fixture = () => {
  const service = new WorldService({ pipePath: 'fixture', clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }) });
  const doc = (machine: string | null) => ({
    machine, spaces: [{ id: 's', tabs: [{ id: 't', root: { id: 'p', type: 'block' as const, content: { terminal: 't1' } } }] }],
  });
  const snapshot: WorldSnapshot = {
    connected: true, coreId: 'core', coreVersion: 'fixture', machines: [{ name: 'remote', connected: true }],
    docs: [doc(null), doc('remote')], terminals: [], updatedAt: 0,
  };
  vi.spyOn(service, 'getSnapshot').mockReturnValue(snapshot);
  const action = vi.spyOn(service, 'action').mockResolvedValue({ ok: true });
  const render = vi.fn(async (): Promise<unknown> => ({ machine: 'remote', spaceId: 's', tabId: 't', paneId: 'p' }));
  const host = vi.fn(() => ({}));
  const dispatcher = new AutomationDispatcher(service, render, () => 'fixture', host);
  const dispatch = dispatcher.dispatch;
  const context = { caller: {}, signal: new AbortController().signal, emit: vi.fn(), started: vi.fn() };
  return { service, snapshot, dispatch, context, action, render, dispatcher, host };
};

describe('automation notifications', () => {
  it('requires a renderer and does not announce delivery if it is unavailable', async () => {
    const { dispatch, context, render, host } = fixture();
    render.mockRejectedValue(new Error('renderer unavailable'));
    expect(await dispatch('capabilities', {}, context)).toMatchObject({
      methods: { 'notification.show': { available: false, reason: 'renderer_unavailable' } },
    });
    await expect(dispatch('notification.show', { title: 'Ready', sound: 'done' }, context)).rejects.toThrow('renderer unavailable');
    expect(host).not.toHaveBeenCalled();
  });

  it('filters controls and bounds Unicode text before submitting a toast', async () => {
    const { dispatch, context, render, host } = fixture();
    await expect(dispatch('notification.show', { title: '\r\t\u0007\u0080' }, context)).rejects.toMatchObject({ code: 'invalid_params' });
    expect(context.started).not.toHaveBeenCalled();
    const symbol = String.fromCodePoint(0x1f680);
    render.mockResolvedValue({ shown: true, reason: 'shown' });
    await dispatch('notification.show', { title: 'B\u0000uild\t  ' + symbol.repeat(90), body: 'x'.repeat(300) }, context);
    expect(render).toHaveBeenCalledWith({ method: 'notification.show', params: {
      title: 'Build ' + symbol.repeat(74), body: 'x'.repeat(240), position: 'bottom-right', id: expect.any(String),
    } }, context.signal);
    expect(host).not.toHaveBeenCalled();
  });

  it.each([['done', 'done'], ['request', 'blocked']])('routes %s only after admission', async (sound, category) => {
    const { dispatch, context, render, host } = fixture();
    render.mockResolvedValueOnce({ shown: false, reason: 'busy' }).mockResolvedValueOnce({ shown: true, reason: 'shown' });
    const show = () => dispatch('notification.show', { title: 'Ready', sound }, context);
    expect(await show()).toMatchObject({ shown: false, reason: 'busy' });
    expect(host).not.toHaveBeenCalled();
    expect(await show()).toMatchObject({ shown: true, reason: 'shown' });
    expect(host).toHaveBeenCalledWith('notification.show', expect.objectContaining({ title: 'Ready', category }));
  });
});

describe('Space presentation metadata', () => {
  const local = { machine: null, spaceId: 's' };
  const remote = { ...local, machine: 'remote' };
  const report = (tokens: Record<string, string | null>, seq?: number) => ({ ...local, source: 'ci', tokens, seq });

  it('retains per-source ordering after expiry and cancels obsolete deadlines', async () => {
    vi.useFakeTimers();
    try {
      const { dispatch, context, action } = fixture();
      const update = (params: object) => dispatch('space.report_metadata', { ...params }, context);
      await update({ ...report({ a: 'old', b: 'temp' }, 2), ttlMs: 20 });
      await update({ ...report({ a: '  a\nb  ' }, 1), source: 'other' });
      await vi.advanceTimersByTimeAsync(20);
      await update(report({ b: 'late' }, 2));
      expect(await dispatch('space.get', local, context)).toMatchObject({ tokens: { a: 'ab' } });
      await update(report({ a: null }, 3));
      await update(report({ b: 'late' }, 1));
      expect(await dispatch('space.get', local, context)).not.toHaveProperty('tokens');
      expect(action).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('isolates machines and retires entries on close, peer change and core replacement', async () => {
    const { dispatch, context, service, snapshot } = fixture();
    const refresh = () => service.emit('snapshot', structuredClone(snapshot));
    const set = (target: typeof local | typeof remote) =>
      dispatch('space.report_metadata', { ...report({ tag: 'one' }, 1), ...target }, context);
    await set(local);
    expect(await dispatch('space.get', remote, context)).not.toHaveProperty('tokens');
    await set(remote);
    snapshot.machines[0].raw = { id: 'replacement' };
    refresh();
    expect(await dispatch('space.get', remote, context)).not.toHaveProperty('tokens');
    expect(await dispatch('space.get', local, context)).toHaveProperty('tokens.tag', 'one');
    const space = snapshot.docs[0].spaces.pop()!;
    refresh();
    snapshot.docs[0].spaces.push(space);
    refresh();
    expect(await dispatch('space.get', local, context)).not.toHaveProperty('tokens');
    await set(local);
    snapshot.coreId = 'replacement';
    refresh();
    expect(await dispatch('space.get', local, context)).not.toHaveProperty('tokens');
  });

  it('bounds patches and sources atomically, including clearing and adding at capacity', async () => {
    const { dispatch, context } = fixture();
    const update = (params: object) => dispatch('space.report_metadata', { ...params }, context);
    const batch = (start: number, count = 16) => Object.fromEntries(Array.from({ length: count }, (_, i) => ['k' + (i + start), 'v']));
    for (const tokens of [{}, { 'bad key': 'v' }, batch(0, 17)]) {
      await expect(update(report(tokens))).rejects.toMatchObject({ code: 'invalid_params' });
    }
    await update(report(batch(0), 0));
    await update(report(batch(16), 1));
    await expect(update(report({ extra: 'x' }, 2))).rejects.toMatchObject({ code: 'metadata_token_limit' });
    const value = String.fromCodePoint(0x1f310);
    await update(report({ k0: '', extra: value.repeat(81) }, 2));
    expect(await dispatch('space.get', local, context)).toHaveProperty('tokens.extra', value.repeat(80));
    for (let i = 1; i < 32; i++) await update({ ...report({ k1: 'a' }, 0), source: 's' + i });
    await expect(update({ ...report({ k1: 'b' }, 0), source: 'overflow' }))
      .rejects.toMatchObject({ code: 'metadata_sequence_source_limit' });
    expect(await dispatch('space.get', local, context)).toHaveProperty('tokens.k1', 'a');
  });
});

function outputFixture() {
  const f = fixture();
  f.snapshot.terminals = [null, 'remote'].map(machine => ({
    address: machine ? 'remote/t1' : 't1', id: 't1', machine, labels: {}, state: 'live', created_ms: 10,
  }));
  f.snapshot.machines[0].raw = { id: 'peer' };
  return f;
}

describe('Pane presentation metadata', () => {
  const local = { machine: null, paneId: 'p' };
  const report = (params: object) => ({ ...local, source: 'ci', ...params });

  it('projects local presentation without overwriting native status, title or replacement data', async () => {
    const { dispatch, dispatcher, context, snapshot } = outputFixture();
    const terminal = snapshot.terminals[0];
    terminal.status = { app: 'codex', state: 'working', tokens: { team: 'base' } };
    terminal.title = 'native';
    const original = structuredClone(snapshot);
    await dispatch('pane.report_metadata', report({ title: 'Local', displayAgent: 'Review',
      stateLabels: { working: 'Checking' }, tokens: { team: 'custom' } }), context);
    const view = dispatcher.presentedWorld();
    expect(view.terminals[0]).toMatchObject({ ...terminal, presentation: {
      title: 'Local', displayAgent: 'Review', stateLabels: { working: 'Checking' }, tokens: { team: 'custom' },
    } });
    expect(view.terminals[1]).toBe(snapshot.terminals[1]);
    expect(snapshot).toEqual(original);
    terminal.created_ms = 11;
    expect(dispatcher.presentedWorld().terminals[0]).not.toHaveProperty('presentation');
  });

  it('follows the terminal across placements, publishes expiry on the new pane and rejects replacement', async () => {
    vi.useFakeTimers();
    try {
      const { dispatch, context, service, snapshot } = outputFixture();
      const update = (params: object) => dispatch('pane.report_metadata', report(params), context);
      await update({ title: 'First', tokens: { build: 'ready' }, seq: 1 });
      await update({ title: 'Latest', source: 'other', displayAgent: 'Review', ttlMs: 100, tokens: { temp: 'yes' } });
      await update({ clearTitle: true, seq: 1 });
      expect(await dispatch('pane.get', local, context)).toMatchObject({ title: 'Latest' });
      expect(await dispatch('pane.get', { ...local, machine: 'remote' }, context)).not.toHaveProperty('title');
      snapshot.docs[0].spaces[0].tabs[0].root.id = 'moved';
      service.emit('snapshot', structuredClone(snapshot));
      const moved = { ...local, paneId: 'moved' };
      const expiry = dispatch('events.wait', { ...moved, family: 'pane.metadata_updated' }, context);
      await vi.advanceTimersByTimeAsync(100);
      await expect(expiry).resolves.toMatchObject({ data: { ...moved, title: 'First', tokens: { build: 'ready' } } });
      const result = await dispatch('pane.get', moved, context);
      expect(result).not.toHaveProperty('displayAgent');
      expect(result).not.toHaveProperty('tokens.temp');
      snapshot.terminals[0].created_ms = 11;
      service.emit('snapshot', structuredClone(snapshot));
      expect(await dispatch('pane.get', moved, context)).not.toHaveProperty('tokens');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('merges the newest field across sources and scopes clears to the reporting source', async () => {
    const { dispatch, context } = outputFixture();
    const update = (params: object) => dispatch('pane.report_metadata', report(params), context);
    await update({ title: 'Base', stateLabels: { working: 'Build', idle: 'Ready' } });
    await update({ source: 'override', stateLabels: { Working: 'Review' }, title: 'New' });
    await update({ source: 'override', clearTitle: true });
    expect(await dispatch('pane.get', local, context)).toMatchObject({
      title: 'Base', stateLabels: { working: 'Review', idle: 'Ready' },
    });
    await update({ source: 'override', displayAgent: 'Preview' });
    expect(await dispatch('pane.get', local, context)).toMatchObject({
      displayAgent: 'Preview', stateLabels: { working: 'Build', idle: 'Ready' },
    });
    for (const params of [{ clearTitle: true, title: 'bad' }, { stateLabels: { wrong: 'invalid' } }, { agent: ' ', title: 'bad' }, {}]) {
      await expect(update(params)).rejects.toMatchObject({ code: 'invalid_params' });
    }
  });

  it('gates presentation on a native agent and keeps plain tokens independent of agent exit', async () => {
    const { dispatch, context, service, snapshot } = outputFixture();
    const setAgent = (app: string) => {
      snapshot.terminals[0].status = { app, state: 'idle' };
      service.emit('snapshot', structuredClone(snapshot));
    };
    setAgent('other');
    await dispatch('pane.report_metadata', report({ agent: 'codex', title: 'Task', tokens: { key: 'value' } }), context);
    expect(await dispatch('pane.get', local, context)).not.toHaveProperty('title');
    setAgent('codex');
    expect(await dispatch('pane.get', local, context)).toHaveProperty('title', 'Task');
    setAgent('');
    await dispatch('pane.report_metadata', report({ agent: 'codex', title: 'Late', tokens: { key: 'late' } }), context);
    await dispatch('pane.report_metadata', report({ source: 'herdr:codex', title: 'Stale' }), context);
    setAgent('codex');
    const result = await dispatch('pane.get', local, context);
    expect(result).not.toHaveProperty('title');
    expect(result).toHaveProperty('tokens.key', 'value');
  });
});

describe('automation event streams', () => {
  it.each(['disconnect', 'offline peer', 'closed', 'rebound', 'new terminal', 'new peer', 'new core'])(
    'rejects stale viewport output on %s during a read', async change => {
      const { render, dispatch, context, snapshot } = outputFixture();
      render.mockImplementationOnce(async () => {
        switch (change) {
          case 'disconnect': snapshot.connected = false; break;
          case 'offline peer': snapshot.machines[0].connected = false; break;
          case 'closed': snapshot.terminals[1].state = 'finished'; break;
          case 'rebound': snapshot.docs[1].spaces[0].tabs = []; break;
          case 'new terminal': snapshot.terminals[1].created_ms = 20; break;
          case 'new peer': snapshot.machines[0].raw = { id: 'replacement' }; break;
          case 'new core': snapshot.coreId = 'replacement'; break;
        }
        return { source: 'visible', text: 'ready' };
      });
      const result = dispatch('pane.wait_for_output', { machine: 'remote', paneId: 'p', source: 'visible', match: 'ready' }, context);
      const disconnected = change === 'disconnect' || change === 'offline peer';
      await expect(result).rejects.toMatchObject({ code: disconnected ? 'unavailable' : 'target_gone', retryable: disconnected });
      expect(render).toHaveBeenCalledOnce();
    },
  );

  it.each(['not_found', 'finished', 'unavailable'])('handles %s before the world refresh', async kind => {
    const { service, dispatch, context } = outputFixture();
    vi.spyOn(service, 'automationTerminal').mockRejectedValue({ rpc: { data: { kind } } });
    const result = dispatch('pane.wait_for_output', { machine: 'remote', paneId: 'p', match: 'ready' }, context);
    await expect(result).rejects.toMatchObject({
      code: kind === 'unavailable' ? 'unavailable' : 'target_gone', retryable: kind === 'unavailable',
    });
  });

  it('rechecks a burst during the initial read without waiting for polling', async () => {
    vi.useFakeTimers();
    try {
      const { dispatch, context, service } = outputFixture();
      const read = vi.spyOn(service, 'automationTerminal').mockImplementationOnce(async () => {
        service.emit('stream-data', { address: 'remote/t1' });
        service.emit('stream-data', { address: 'remote/t1' });
        return { source: 'core', text: 'rea' };
      }).mockResolvedValue({ source: 'core', text: 'ready' });
      const result = dispatch('pane.wait_for_output', { machine: 'remote', paneId: 'p', match: 'ready' }, context);
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(2);
      await expect(result).resolves.toMatchObject({ terminal: 'remote/t1', excerpt: 'ready' });
      service.emit('stream-data', { address: 'remote/t1' });
      await vi.advanceTimersByTimeAsync(500);
      expect(read).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops pending output checks when cancelled during a read', async () => {
    vi.useFakeTimers();
    try {
      const { dispatch, context, service } = outputFixture();
      const controller = new AbortController();
      const read = vi.spyOn(service, 'automationTerminal').mockImplementation(async () => {
        service.emit('stream-data', { address: 't1' });
        controller.abort();
        return { source: 'core', text: 'ready' };
      });
      const result = dispatch('pane.wait_for_output', { machine: null, paneId: 'p', match: 'ready' },
        { ...context, signal: controller.signal });
      await expect(result).rejects.toMatchObject({ code: 'cancelled' });
      service.emit('stream-data', { address: 't1' });
      await vi.advanceTimersByTimeAsync(500);
      expect(read).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps changes made during renderer selection and deduplicates repeated snapshots', async () => {
    const { dispatch, dispatcher, service, snapshot, context } = fixture();
    const controller = new AbortController();
    const stream = dispatch('events.subscribe', {}, { ...context, signal: controller.signal });
    const next = structuredClone(snapshot);
    const space = next.docs[0].spaces[0];
    space.tabs[0].root.size = { px: 250 };
    space.tabs.unshift({ id: 'first', root: { type: 'block', id: 'other', content: {} } });
    next.docs[0].spaces.unshift({ id: 'before', tabs: [] });
    dispatcher.localChange('provider.changed', { revision: 1 });
    vi.mocked(service.getSnapshot).mockReturnValue(next);
    service.emit('snapshot', next);
    await vi.waitFor(() => expect(context.emit).toHaveBeenCalled());
    const calls = context.emit.mock.calls;
    expect(calls[0]).toMatchObject(['session.snapshot', 0, { seq: 0, spaces: [{ spaceId: 's' }, { spaceId: 's' }] }]);
    expect(calls[1]).toEqual(['provider.changed', 1, { revision: 1 }]);
    expect(context.emit).toHaveBeenCalledWith('space.changed', expect.any(Number), expect.objectContaining({ spaceId: 's', index: 1 }));
    expect(context.emit).toHaveBeenCalledWith('tab.changed', expect.any(Number), expect.objectContaining({ tabId: 't', index: 1 }));
    expect(calls.map(call => call[1])).toEqual(calls.map((_, index) => index));
    const count = calls.length;
    service.emit('snapshot', structuredClone(next));
    expect(calls).toHaveLength(count);
    const resize = structuredClone(next);
    resize.docs[0].spaces[1].tabs[1].root.size = { px: 275 };
    service.emit('snapshot', resize);
    expect(calls.slice(count)).toMatchObject([['tab.changed', count, { root: { px: 275 } }]]);
    controller.abort();
    await expect(stream).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('routes same-timestamp agent changes to their exact pane without leaking private fields', async () => {
    const { dispatch, service, snapshot, context } = fixture();
    const controller = new AbortController();
    const stream = dispatch('events.subscribe', { machine: 'remote', paneId: 'p', family: 'agent' },
      { ...context, signal: controller.signal });
    const next = structuredClone(snapshot);
    next.terminals = [null, 'remote'].map(machine => ({
      address: machine ? 'remote/t1' : 't1', id: 't1', machine, labels: {}, state: 'live', status_ms: 10,
      status: { app: 'codex', state: 'working', detail: 'private' }, argv: ['private'], raw: { secret: 'private' },
    }));
    service.emit('snapshot', next);
    const done = structuredClone(next);
    done.terminals[1]!.status!.state = 'done';
    service.emit('snapshot', done);
    service.emit('snapshot', structuredClone(done));
    const clear = structuredClone(done);
    clear.terminals[1]!.status = null;
    service.emit('snapshot', clear);
    await vi.waitFor(() => expect(context.emit).toHaveBeenCalledTimes(4));
    const events = context.emit.mock.calls.slice(1);
    expect(events.map(([event, , data]) => [event, data.harness, data.status])).toEqual([
      ['agent.changed', 'codex', 'working'], ['agent.changed', 'codex', 'done'], ['agent.changed', null, null],
    ]);
    for (const [, , data] of events) expect(data).toMatchObject({
      machine: 'remote', spaceId: 's', tabId: 't', paneId: 'p', terminal: 'remote/t1',
    });
    expect(JSON.stringify(events)).not.toContain('private');
    controller.abort();
    await expect(stream).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('tracks each binding separately and does not report removal on a lost connection', async () => {
    const { dispatch, service, snapshot, context } = fixture();
    snapshot.docs[0]!.spaces[0]!.tabs.push({ id: 'b', root: { type: 'block', id: 'other', content: { terminal: 't1' } } });
    snapshot.terminals = [{ machine: null, id: 't1', address: 't1', labels: {}, state: 'live',
      status: { app: 'codex', state: 'working', detail: 'private' }, argv: ['private'] }];
    const controller = new AbortController();
    const stream = dispatch('events.subscribe', { family: 'agent' }, { ...context, signal: controller.signal });
    await vi.waitFor(() => expect(context.emit).toHaveBeenCalledOnce());
    const initial = context.emit.mock.calls[0]![2];
    expect(initial.terminals.map((t: { paneId: string }) => t.paneId)).toEqual(['p', 'other']);
    expect(JSON.stringify(initial.terminals)).not.toContain('private');
    const next = structuredClone(snapshot);
    next.docs[0]!.spaces[0]!.tabs.pop();
    service.emit('snapshot', next);
    expect(context.emit.mock.calls[1]).toMatchObject(['agent.changed', expect.any(Number),
      { terminal: 't1', paneId: 'other', removed: true, harness: null }]);
    service.emit('snapshot', { ...next, connected: false, terminals: [] });
    expect(context.emit).toHaveBeenCalledTimes(2);
    controller.abort();
    await expect(stream).rejects.toMatchObject({ code: 'cancelled' });
  });

  it.each(['offline', 'document error', 'replacement', 'core retry', 'new core'])('reconciles a pane transfer after %s', async reason => {
    const { dispatch, service, snapshot, context } = fixture();
    snapshot.machines[0]!.raw = { id: 'peer' };
    snapshot.terminals = [{ machine: 'remote', address: 'remote/t1', id: 't1', labels: {}, state: 'live',
      status: { app: 'codex', state: 'working' }, raw: { secret: 'private' } }];
    const controller = new AbortController();
    const stream = dispatch('events.subscribe', { machine: 'remote', paneId: 'p' },
      { ...context, signal: controller.signal });
    await vi.waitFor(() => expect(context.emit).toHaveBeenCalledTimes(1));
    const missing = structuredClone(snapshot);
    if (reason === 'document error') missing.docs[1] = { machine: 'remote', spaces: [], error: 'read failed' };
    else {
      missing.docs.pop();
      missing.machines[0]!.connected = false;
      missing.terminals = [];
    }
    service.emit('snapshot', missing);
    service.emit('snapshot', structuredClone(missing));
    expect(context.emit).toHaveBeenCalledTimes(1);
    if (reason === 'core retry' || reason === 'new core') {
      service.emit('snapshot', { ...missing, connected: false, coreId: null });
    }
    const next = structuredClone(snapshot);
    if (reason === 'new core') next.coreId = 'fresh';
    if (reason === 'replacement') next.machines[0]!.raw = { id: 'different' };
    next.docs[1]!.spaces[0]!.tabs[0]!.id = 'destination';
    service.emit('snapshot', next);
    service.emit('snapshot', structuredClone(next));
    const changes = context.emit.mock.calls.slice(1);
    expect(changes.filter(([, , row]) => row.tabId === 'destination').map(([event]) => event))
      .toEqual(['pane.created', 'terminal.state', 'agent.changed']);
    const old = changes.filter(([, , row]) => row.tabId === 't');
    expect(old.map(([event]) => event)).toEqual(reason === 'replacement' || reason === 'new core' ? [] :
      ['pane.closed', 'terminal.state', 'agent.changed']);
    for (const [, , row] of old.slice(1)) expect(row).toMatchObject({ removed: true, terminal: 'remote/t1' });
    expect(JSON.stringify(changes)).not.toContain('private');
    controller.abort();
    await expect(stream).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('does not confirm unqualified absence from a partial machine list', async () => {
    const { dispatch, service, snapshot, context } = fixture();
    snapshot.docs.pop();
    snapshot.machines[0]!.connected = false;
    let finished = false;
    const result = dispatch('events.wait', { paneId: 'gone', present: false }, context)
      .then(value => { finished = true; return value; });
    await expect(dispatch('events.wait', { machine: null, paneId: 'gone', present: false }, context))
      .resolves.toMatchObject({ present: false });
    expect(finished).toBe(false);
    snapshot.machines[0]!.connected = true;
    snapshot.docs.push({ machine: 'remote', spaces: [] });
    service.emit('snapshot', structuredClone(snapshot));
    await expect(result).resolves.toMatchObject({ present: false });
  });

  it('waits for a readable document before resolving absence even without a structural event', async () => {
    const { dispatch, service, snapshot, context } = fixture();
    snapshot.docs[1] = { machine: 'remote', spaces: [], error: 'read failed' };
    const result = dispatch('events.wait', { machine: 'remote', paneId: 'p', present: false }, context);
    snapshot.docs[1] = { machine: 'remote', spaces: [] };
    service.emit('snapshot', structuredClone(snapshot));
    await expect(result).resolves.toMatchObject({ present: false });
  });

  it('reports a remote disconnect to the selected machine without disclosing raw machine data', async () => {
    const { dispatch, service, snapshot, context } = fixture();
    const controller = new AbortController();
    const wait = dispatch('events.wait', { machine: 'remote', family: 'machine' },
      { ...context, signal: controller.signal });
    service.emit('snapshot', { ...snapshot, machines: [{ name: 'remote', connected: false, raw: { private: true } }] });
    controller.abort();
    await expect(wait).resolves.toMatchObject({ event: 'machine.connectivity', data: { machine: 'remote', connected: false } });
    expect(JSON.stringify(await wait)).not.toContain('private');
  });

  it.each(['count', 'bytes'])('ends a subscription on %s overflow during the snapshot', async limit => {
    const { dispatch, dispatcher, context } = fixture();
    const stream = dispatch('events.subscribe', {}, context);
    if (limit === 'bytes') dispatcher.localChange('view.changed', { activeSpace: 'x'.repeat(1024 * 1024) });
    else for (let i = 0; i < 257; i++) dispatcher.localChange('provider.changed', { revision: i });
    await expect(stream).rejects.toMatchObject({ code: 'events_lost' });
    expect(context.emit).not.toHaveBeenCalled();
  });
});

describe('automation targeting', () => {
  it('inherits the caller directory only on the matching machine', async () => {
    const { dispatch, context, action } = fixture();
    const caller = { ...context, caller: { paneId: 'p', terminal: 't1' } };
    await dispatch('space.create', {}, caller);
    expect(action).toHaveBeenLastCalledWith('space.new', expect.objectContaining({
      source: { spaceId: 's', tabId: 't', paneId: 'p', address: 't1' },
    }));
    await dispatch('tab.create', { machine: 'remote', spaceId: 's' }, caller);
    expect(action).toHaveBeenLastCalledWith('tab.new', expect.objectContaining({ source: undefined }));
  });

  it('requires disambiguation for colliding IDs and preserves machine scope', async () => {
    const { dispatch, context, action } = fixture();
    await expect(dispatch('pane.close', { paneId: 'p' }, context)).rejects.toMatchObject({ code: 'ambiguous_target' });
    expect(action).not.toHaveBeenCalled();
    await dispatch('pane.close', { paneId: 'p', machine: 'remote' }, context);
    expect(action).toHaveBeenCalledWith('pane.close', expect.objectContaining({ machine: 'remote', terminal: 'remote/t1' }));
  });

  it('refuses stale caller context and recognizes explicit focused selection', async () => {
    const { dispatch, context } = fixture();
    const stale = { ...context, caller: { paneId: 'p', terminal: 't0' } };
    await expect(dispatch('pane.current', { current: true }, stale)).rejects.toMatchObject({ code: 'target_gone' });
    await expect(dispatch('pane.current', {}, stale)).rejects.toMatchObject({ code: 'target_gone' });
    await expect(dispatch('pane.current', { focused: true }, stale)).resolves.toMatchObject({ terminal: 'remote/t1' });
    await expect(dispatch('pane.current', { current: true }, { ...context, caller: { paneId: 'p', terminal: 't1' } }))
      .resolves.toMatchObject({ terminal: 't1' });
  });

  it('checks presence against initial state and cancels a future wait', async () => {
    const { dispatch, context } = fixture();
    await expect(dispatch('events.wait', { paneId: 'p', machine: null, present: true }, context))
      .resolves.toMatchObject({ present: true, target: { terminal: 't1' } });
    const controller = new AbortController();
    const promise = dispatch('events.wait', { family: 'tab' }, { ...context, signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('refuses a remote prompt without routing to local delivery', async () => {
    const { dispatch, context, service } = fixture();
    const send = vi.spyOn(service, 'automationTerminal');
    await expect(dispatch('agent.prompt', { machine: 'remote', paneId: 'p', sessionId: 'expected', text: 'fixture' }, context))
      .rejects.toMatchObject({ code: 'unavailable', details: { inputWritten: false } });
    expect(send).not.toHaveBeenCalled();
    expect(context.started).not.toHaveBeenCalled();
  });

  it('writes no keys to a replacement shell at the address of a previously reported agent', async () => {
    const { dispatch, context, service, snapshot, render } = fixture();
    const old = { machine: null, spaceId: 's', tabId: 't', paneId: 'p', terminal: 't1', sessionId: 'old', fresh: true };
    render.mockResolvedValueOnce([old]);
    snapshot.terminals = [{ machine: null, id: 't1', address: 't1', labels: {}, argv: ['powershell.exe'], state: 'live' }];
    const send = vi.spyOn(service, 'automationTerminal').mockResolvedValue({ delivered: true });
    await expect(dispatch('agent.send_keys', { machine: null, paneId: 'p', keys: ['enter'] }, context))
      .rejects.toMatchObject({ code: 'unavailable', details: { inputWritten: false } });
    expect(send).not.toHaveBeenCalled();
    expect(context.started).not.toHaveBeenCalled();
    await dispatch('pane.send_keys', { machine: null, paneId: 'p', keys: ['enter'] }, context);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ terminal: 't1' }), 'keys', ['enter'], context.signal, context.started);
  });

  it.each(['literal\r', 'literal\n', 'literal\t', '\x1b[200~literal', '\x9bliteral', 'one\u2028two'])(
    'rejects control-bearing literal input before writes', async (text) => {
      const { dispatch, context, service } = fixture();
      const send = vi.spyOn(service, 'automationTerminal');
      const params = { machine: null, paneId: 'p', text };
      expect(() => validate(methods['pane.send_text'].params, params)).toThrow('Invalid params.text');
      await expect(dispatch('pane.send_text', params, context)).rejects.toMatchObject({ code: 'invalid_params' });
      expect(send).not.toHaveBeenCalled();
      expect(context.started).not.toHaveBeenCalled();
    },
  );
});

describe('screen-detected agent targeting', () => {
  const selector = { machine: null, paneId: 'p' };
  const target = { ...selector, spaceId: 's', tabId: 't', terminal: 't1' };
  function setup() {
    const f = fixture();
    const raw = { pid: 101, foreground: { pid: 102 } };
    f.snapshot.terminals.push({ id: 't1', address: 't1', machine: null, labels: {}, created_ms: 10, state: 'live', raw });
    const entry = { ...target, coreId: 'core', peerId: null, source: 'screen', harness: 'codex', terminalCreatedMs: 10, fresh: false,
      state: 'working', pid: 101, foregroundPid: 102 };
    f.render.mockResolvedValueOnce([entry]);
    return { ...f, raw, entry };
  }

  it('refuses a stale detection before focus even when the parent shell survives', async () => {
    const f = setup();
    f.entry.foregroundPid = 99;
    await expect(f.dispatch('agent.focus', selector, f.context)).rejects.toMatchObject({ code: 'target_gone' });
    expect(f.context.started).not.toHaveBeenCalled();
    expect(f.render).toHaveBeenCalledTimes(1);
  });

  it('refuses a detection from a replaced peer with matching process IDs', async () => {
    const f = setup();
    f.snapshot.machines[0]!.raw = { id: 'new' };
    Object.assign(f.snapshot.terminals[0]!, { machine: 'remote', address: 'remote/t1' });
    Object.assign(f.entry, { machine: 'remote', terminal: 'remote/t1', peerId: 'old' });
    await expect(f.dispatch('agent.focus', { machine: 'remote', paneId: 'p' }, f.context))
      .rejects.toMatchObject({ code: 'target_gone' });
    expect(f.context.started).not.toHaveBeenCalled();
  });

  it('discards an in-flight screen read on a native takeover', async () => {
    const f = setup();
    f.render.mockImplementationOnce(async () => {
      f.snapshot.terminals[0]!.status = { app: 'codex', state: 'working' };
      return { text: 'new agent' };
    });
    await expect(f.dispatch('agent.read', { ...selector, source: 'visible' }, f.context))
      .rejects.toMatchObject({ code: 'target_gone' });
    expect(f.render).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'pane.read',
      agent: expect.objectContaining({ pid: 101, foregroundPid: 102 }) }), f.context.signal);
  });

  it('checks the foreground again in the renderer before switching panes', () => {
    const f = setup();
    const identity = agentIdentity(f.snapshot, target, true)!;
    expect(agentIdentity(f.snapshot, target)).toBeUndefined();
    checkAgent(f.snapshot, target, identity);
    f.raw.foreground.pid++;
    expect(() => checkAgent(f.snapshot, target, identity)).toThrow('Agent or terminal changed');
  });

  it.each(['agent.rename', 'agent.wait'] as const)('never authorizes %s from a screen', async method => {
    const f = setup();
    await expect(f.dispatch(method, { ...selector, name: 'test' }, f.context)).rejects.toMatchObject({ code: 'unavailable' });
    expect(f.render).not.toHaveBeenCalled();
    expect(f.context.started).not.toHaveBeenCalled();
  });
});

describe('agent.wait', () => {
  function setup() {
    const f = fixture();
    const status = { app: 'fixture', state: 'working' };
    f.snapshot.terminals.push({ id: 't1', address: 't1', machine: null, labels: {}, created_ms: 10, state: 'live', status });
    const entry = () => [{ machine: null, spaceId: 's', tabId: 't', paneId: 'p', terminal: 't1',
      coreId: 'core', peerId: null, source: 'osc7501', terminalCreatedMs: 10, fresh: true, state: status.state, harness: status.app }];
    f.render.mockImplementation(async () => entry());
    const controller = new AbortController();
    const wait = () => f.dispatch('agent.wait', { machine: null, paneId: 'p' }, { ...f.context, signal: controller.signal });
    const changed = () => f.service.emit('snapshot', f.snapshot);
    return { ...f, status, entry, wait, changed, controller };
  }

  it('returns a native error immediately and accepts an explicit error filter', async () => {
    const f = setup();
    f.status.state = 'error';
    validate(methods['agent.wait'].params, { paneId: 'p', until: ['error'] });
    await expect(f.wait()).resolves.toMatchObject({ state: 'error' });
  });

  it.each(['agent.get', 'agent.focus', 'agent.explain', 'agent.read'] as const)(
    'rejects a same-address replacement during %s without acting on it', async method => {
      const f = setup();
      f.render.mockImplementationOnce(async () => {
        f.snapshot.terminals[0].created_ms = 11;
        return f.entry();
      });
      await expect(f.dispatch(method, { machine: null, paneId: 'p' }, f.context))
        .rejects.toMatchObject({ code: 'target_gone' });
      expect(f.context.started).not.toHaveBeenCalled();
      expect(f.render).toHaveBeenCalledTimes(1);
    });

  it('refuses to rename a new process in the same terminal', async () => {
    const f = setup();
    f.snapshot.terminals[0]!.raw = { pid: 11 };
    f.render.mockImplementationOnce(async () => {
      f.snapshot.terminals[0]!.raw = { pid: 12 };
      return [{ ...f.entry()[0], pid: 11 }];
    });
    await expect(f.dispatch('agent.rename', { machine: null, paneId: 'p', name: 'review' }, f.context))
      .rejects.toMatchObject({ code: 'target_gone' });
    expect(f.context.started).not.toHaveBeenCalled();
    expect(f.render).toHaveBeenCalledTimes(1);
  });

  it('guards an alias lookup against a subsequent reassignment', async () => {
    const f = setup();
    f.render.mockResolvedValueOnce([{ ...f.entry()[0], name: 'review' }]);
    await expect(f.dispatch('agent.focus', { agent: 'review' }, f.context))
      .rejects.toMatchObject({ code: 'target_gone' });
    expect(f.context.started).not.toHaveBeenCalled();
    expect(f.render).toHaveBeenCalledTimes(2);
  });

  it('marks a report from an earlier core stale in agent.list', async () => {
    const f = setup();
    f.render.mockResolvedValueOnce([{ ...f.entry()[0], coreId: 'old' }]);
    await expect(f.dispatch('agent.list', {}, f.context)).resolves.toMatchObject([{ fresh: false }]);
  });

  it.each(['turn', 'reportedAt'])('wait skips an old idle report after %s changes', async field => {
    const f = setup();
    f.status.state = 'idle';
    const current = { ...f.entry()[0], turn: 2, reportedAt: 55 };
    f.render.mockImplementationOnce(async () => {
      Object.assign(f.snapshot.terminals[0]!, { turn: 2, status_ms: 55 });
      f.changed();
      return [{ ...current, [field]: 1 }];
    }).mockResolvedValueOnce([current]);
    await expect(f.wait()).resolves.toEqual(current);
    expect(f.render).toHaveBeenCalledTimes(2);
  });

  it('rejects a delayed native report from a previous core during wait', async () => {
    const f = setup();
    f.status.state = 'idle';
    f.render.mockResolvedValueOnce([{ ...f.entry()[0], coreId: 'old' }]);
    await expect(f.wait()).rejects.toMatchObject({ code: 'target_gone' });
  });

  it('rejects a delayed native report from the previous SSH peer before focus', async () => {
    const f = setup();
    f.status.app = 'codex';
    f.snapshot.machines[0]!.raw = { id: 'new' };
    Object.assign(f.snapshot.terminals[0]!, { machine: 'remote', address: 'remote/t1' });
    f.render.mockResolvedValueOnce([{ ...f.entry()[0], machine: 'remote', terminal: 'remote/t1', peerId: 'old' }]);
    await expect(f.dispatch('agent.focus', { machine: 'remote', paneId: 'p' }, f.context))
      .rejects.toMatchObject({ code: 'target_gone' });
    expect(f.context.started).not.toHaveBeenCalled();
  });

  it('rejects an old renderer report for a reused terminal address', async () => {
    const f = setup();
    f.status.state = 'idle';
    f.render.mockResolvedValueOnce([{ ...f.entry()[0], terminalCreatedMs: 9 }]);
    await expect(f.wait()).rejects.toMatchObject({ code: 'target_gone' });
  });

  it('rejects a peer replacement between resolving the agent and focusing the pane', () => {
    const f = setup();
    const target = { machine: 'remote', terminal: 'remote/t1', spaceId: 's', tabId: 't', paneId: 'p' };
    f.snapshot.terminals.push({ ...f.snapshot.terminals[0], address: 'remote/t1', machine: 'remote' });
    f.snapshot.machines[0].raw = { id: 'original' };
    const expected = agentIdentity(f.snapshot, target)!;
    expect(expected.peerId).toBe('original');
    checkAgent(f.snapshot, target, expected);
    f.snapshot.machines[0].raw = { id: 'replacement' };
    expect(() => checkAgent(f.snapshot, target, expected)).toThrow('Agent or terminal changed');
  });

  it('discards a read if the agent changed while the output was in flight', async () => {
    const f = setup();
    f.render.mockResolvedValueOnce(f.entry()).mockImplementationOnce(async () => {
      f.status.app = 'replacement';
      return { text: 'unrelated output' };
    });
    await expect(f.dispatch('agent.read', { machine: null, paneId: 'p', source: 'visible' }, f.context))
      .rejects.toMatchObject({ code: 'target_gone' });
    expect(f.render).toHaveBeenLastCalledWith(expect.objectContaining({
      method: 'pane.read', agent: { coreId: 'core', terminalCreatedMs: 10, harness: 'fixture', peerId: undefined },
    }), f.context.signal);
  });

  it('rechecks state changes during a provider read without stealing focus', async () => {
    const f = setup();
    const listeners = f.service.listenerCount('snapshot');
    f.render.mockImplementationOnce(async () => {
      const previous = f.entry();
      f.status.state = 'done';
      f.changed();
      return previous;
    });
    await expect(f.wait()).resolves.toMatchObject({ state: 'done' });
    expect(f.service.listenerCount('snapshot')).toBe(listeners);
    expect(f.context.started).not.toHaveBeenCalled();
  });

  it.each(['birth', 'harness', 'connection', 'cancel'])('stops on %s and releases the subscription', async reason => {
    const f = setup();
    const listeners = f.service.listenerCount('snapshot');
    const waiting = f.wait();
    await vi.waitFor(() => expect(f.render).toHaveBeenCalled());
    if (reason === 'cancel') f.controller.abort();
    else {
      if (reason === 'birth') f.snapshot.terminals[0].created_ms = 11;
      if (reason === 'connection') f.snapshot.connected = false;
      if (reason === 'harness') f.status.app = 'another';
      f.status.state = 'done';
      f.changed();
    }
    await expect(waiting).rejects.toMatchObject(reason === 'cancel' ? { name: 'AbortError' } : { code: 'target_gone' });
    expect(f.service.listenerCount('snapshot')).toBe(listeners);
  });
});
