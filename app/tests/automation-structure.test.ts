import { closeTarget } from '../src/shared/close-target';
import { visibleSpaces } from '../src/main/doc-tree';
import { describe, expect, it, vi } from 'vitest';
import { WorldService } from '../src/main/world-service';

const leaf = (id: string, terminal: string) => ({ id, type: 'block' as const, content: { terminal } });
const space = (id: string, panes: ReturnType<typeof leaf>[]) => ({
  id, tabs: [{ id: `${id}-tab`, root: { id: `${id}-root`, type: 'row', children: panes } }],
});
const conflict = () => Object.assign(new Error('version conflict'), { rpc: { data: { kind: 'conflict' } } });
const setup = (request: (method: string, params?: Record<string, unknown>) => unknown, live: string[] = []) => {
  const service = new WorldService({ pipePath: 'fixture', clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }) });
  const rpc = vi.fn(async (method: string, params?: Record<string, unknown>) => method === 'terminal.list'
    ? { machines: [], terminals: live.map(address => ({ address })) } : request(method, params));
  Object.assign(service, { client: { isConnected: true, request: rpc } });
  return { service, rpc };
};

describe('desktop terminal adoption', () => {
  it.each(['denied', 'replaced', 'parked', 'finished', 'conflict', 'success'])('handles %s without duplicate or stale writes', async mode => {
    const { service } = setup(() => {});
    const t = { address: 't2', state: mode === 'finished' ? 'finished' : 'live',
      created_ms: 20, keep: false, labels: { 'herdr.space': 's', 'herdr.tab': 's-tab' } };
    let value = { extra: true, spaces: [space('s', [leaf('p','t1')])] };
    const actions: string[] = [];
    let reads = 0;
    const request = async (method: string, params: Record<string, unknown>) => {
      if (method === 'terminal.list') {
        if (reads++) {
          if (mode === 'replaced') t.created_ms++;
          if (mode === 'parked') t.labels['herdr.space'] = '';
        }
        return { machines: [], terminals: [{ address: 't1', state: 'live' }, structuredClone(t)] };
      }
      if (method === 'doc.get') return { value: structuredClone(value) };
      actions.push(method);
      if (method === 'doc.set') {
        if (mode === 'denied') throw Error('Write refused');
        value = params.value as typeof value;
        if (mode === 'conflict') throw conflict(); // another client committed the same placement
      }
      if (method === 'terminal.keep') t.keep = true;
      return {};
    };
    Object.assign(service, { client: { isConnected: true, request } });
    await service.refresh();
    expect(value.extra).toBe(true);
    const children = value.spaces[0]!.tabs[0]!.root.children;
    if (mode === 'success' || mode === 'conflict') {
      await service.refresh();
      expect(actions).toEqual(['doc.set', 'terminal.keep']);
      expect(children.map(p => p.content.terminal)).toEqual(['t1', 't2']);
    } else {
      expect(actions).toEqual(mode === 'denied' ? ['doc.set'] : []);
      expect(children).toHaveLength(1);
      expect(t.keep).toBe(false);
    }
  });
});

describe('placing a running helper', () => {
  const target = { address: 't2', parent: 't1', coreId: null, created_ms: 12,
    spaceId: 's', tabId: 's-tab', paneId: 'p', place: 'right', anchor: 't1' };

  function fixture() {
    const helper = { ...target, state: 'live', keep: false, labels: {} };
    const doc = { spaces: [space('s', [leaf('p', 't1')])] };
    const { service } = setup(() => {});
    const writes: boolean[] = [];
    const rpc = vi.fn(async (method: string, params: Record<string, unknown>) => {
      if (method === 'terminal.list') return { terminals: [structuredClone(helper)] };
      if (method === 'doc.get') return { version: 1, value: structuredClone(doc) };
      if (method === 'terminal.keep') {
        helper.keep = Boolean(params.keep);
        writes.push(helper.keep);
        return helper;
      }
      if (method === 'doc.set') {
        doc.spaces[0]!.tabs[0]!.root.children = [leaf('p', 't3')];
        throw conflict();
      }
      throw Error('Unexpected call ' + method);
    });
    Object.assign(service, { client: { isConnected: true, request: rpc } });
    return { service, rpc, helper, doc, writes };
  }

  it('restores keep after a split destination changes during commit without touching the process', async () => {
    const { service, rpc, writes } = fixture();
    await expect(service.action('terminal.keep', target)).rejects.toThrow('destination changed');
    expect(writes).toEqual([true, false]);
    expect(rpc.mock.calls.map(([method]) => method)).not.toContain('terminal.kill');
  });

  it('rejects peer alias reuse before keeping or parking an otherwise identical helper', async () => {
    const { service, rpc } = fixture();
    const remote = { ...target, address: 'peer/t2', parent: 'peer/t1', machine: 'peer', peerId: 'original' };
    rpc.mockImplementation(async method => {
      if (method === 'doc.get') return { version: 1, value: { spaces: [space('s', [leaf('p', 't1')])] } };
      if (method === 'terminal.list') return {
        machines: [{ name: 'peer', id: 'replacement', state: 'connected' }],
        terminals: [{ ...remote, state: 'live', keep: false, labels: {} }],
      };
      throw Error('Unexpected write ' + method);
    });
    for (const action of ['terminal.keep', 'terminal.park'] as const)
      await expect(service.action(action, remote)).rejects.toThrow('changed or disconnected');
    expect(rpc.mock.calls.every(([method]) => ['terminal.list', 'doc.get'].includes(method))).toBe(true);
  });

  it('refuses stale helpers, wrong machines and duplicate placements before mutation', async () => {
    const { service, doc, rpc } = fixture();
    await expect(service.action('terminal.keep', { ...target, created_ms: 11 })).rejects.toThrow('changed');
    await expect(service.action('terminal.keep', { ...target, machine: 'peer' })).rejects.toThrow('Invalid');
    doc.spaces[0]!.tabs[0]!.root.children.push(leaf('another', 't2'));
    await expect(service.action('terminal.keep', target)).rejects.toThrow('already has');
    doc.spaces[0]!.tabs[0]!.root.children.push(leaf('third', 't2'));
    await expect(service.action('terminal.park', { ...target, paneId: 'another' })).rejects.toThrow('multiple');
    expect(rpc.mock.calls.every(([method]) => ['terminal.list', 'doc.get'].includes(method))).toBe(true);
  });
});

describe('explicit terminal kill', () => {
  function tree() {
    const terminal = (address: string, parent?: string) => ({
      address, parent, state: 'live', created_ms: 10, labels: {} as Record<string, string>,
    });
    const root = terminal('t1');
    const child = terminal('remote/t1', 't1');
    const leaf = terminal('t2', 'remote/t1');
    const terminals = [root, child, leaf];
    const killed: string[] = [];
    const service = new WorldService({ pipePath: 'fixture', clipboardReader: async () => ({
      hasText: false, text: '', hasImage: false, imagePng: null,
    }) });
    const fixture = {
      root, child, leaf, killed, service,
      onList: (_count: number) => {},
      doc: (_machine: unknown, _count: number): unknown => ({ spaces: [] }),
      fail: '',
    };
    let lists = 0, reads = 0;
    const request = async (method: string, params: Record<string, unknown>) => {
      if (method === 'terminal.list') {
        fixture.onList(++lists);
        return { machines: [{ name: 'remote', state: 'connected', id: 'peer' }], terminals: structuredClone(terminals) };
      }
      if (method === 'doc.get') return { version: 1, value: fixture.doc(params.on, ++reads) };
      if (method === 'terminal.kill') {
        if (params.terminal === fixture.fail) throw Error('failed');
        killed.push(String(params.terminal));
        return {};
      }
      throw Error('Unexpected ' + method);
    };
    const snapshot = { coreId: 'core', terminals: structuredClone(terminals), machines: [
      { name: 'remote', connected: true, raw: { id: 'peer' } },
    ] };
    Object.assign(service, { client: { isConnected: true, request }, snapshot });
    return Object.assign(fixture, { snapshot });
  }

  it('rejects stale, incomplete or replaced selections before walking descendants', async () => {
    for (const args of [
      { address: 't1' },
      { address: 't1', coreId: 'old', created_ms: 10 },
      { address: 't1', coreId: 'core', created_ms: 9 },
      { address: 'remote/t1', coreId: 'core', created_ms: 10, peerId: 'replaced' },
    ]) {
      const f = tree();
      f.onList = vi.fn();
      await expect(f.service.action('terminal.kill', args)).rejects.toMatchObject({ code: 'target_gone' });
      expect(f.onList).not.toHaveBeenCalled();
      expect(f.killed).toEqual([]);
    }
  });

  it('requires the original remote core even when the alias and birth time match', async () => {
    const f = tree();
    f.snapshot.machines[0].raw.id = 'old';
    await expect(f.service.action('terminal.kill', {
      address: 'remote/t1', coreId: 'core', created_ms: 10, peerId: 'old',
    })).rejects.toMatchObject({ code: 'target_gone' });
    expect(f.killed).toEqual([]);
  });

  it('walks qualified parent links leaves first and stops at a pane or Space label', async () => {
    for (const boundary of ['none', 'pane', 'label']) {
      const f = tree();
      if (boundary === 'label') f.child.labels['herdr.space'] = 'placed';
      if (boundary === 'pane') f.doc = machine => ({ spaces: machine ? [space('s', [leaf('p', 't1')])] : [] });
      await f.service.action('terminal.kill', { address: 't1', coreId: 'core', created_ms: 10 });
      expect(f.killed).toEqual(boundary === 'none' ? ['t2', 'remote/t1', 't1'] : ['t1']);
    }
  });

  it.each(['placement', 'replacement', 'reparent', 'label', 'unreadable'])(
    'rechecks the whole path before killing a descendant after %s', async change => {
      const f = tree();
      f.onList = count => {
        if (count !== 2) return;
        if (change === 'replacement') f.child.created_ms++;
        if (change === 'reparent') f.child.parent = 'other';
        if (change === 'label') f.child.labels['herdr.space'] = 'moved';
      };
      f.doc = (machine, count) => {
        if (machine && change === 'unreadable') throw Error('offline');
        return { spaces: machine && change === 'placement' && count > 2 ? [space('s', [leaf('p', 't1')])] : [] };
      };
      await expect(f.service.action('terminal.kill', { address: 't1', coreId: 'core', created_ms: 10 })).rejects.toMatchObject({
        code: 'partial_effect', details: { killed: ['t1'], failures: expect.arrayContaining(['remote/t1']) },
      });
      expect(f.killed).toEqual(['t1']);
    },
  );

  it('refuses a replaced root and reports failed calls without retrying', async () => {
    const stale = tree();
    stale.onList = count => { if (count === 2) stale.root.created_ms++; };
    await expect(stale.service.action('terminal.kill', { address: 't1', coreId: 'core', created_ms: 10 })).rejects.toMatchObject({ code: 'conflict' });
    expect(stale.killed).toEqual([]);
    const f = tree();
    f.fail = 't1';
    await expect(f.service.action('terminal.kill', { address: 't1', coreId: 'core', created_ms: 10 })).rejects.toMatchObject({
      code: 'partial_effect', details: { killed: ['t2', 'remote/t1'], failures: ['t1'] },
    });
  });
});

describe('structural automation and UI action retries', () => {
  it.each(['space', 'tab', 'pane'])('does not kill moved terminals after a %s close conflict', async (kind) => {
    const pane = leaf('pane', 't1');
    let version = 0;
    const { service, rpc } = setup((method) => {
      if (method === 'doc.get') return { version, value: { spaces: version ? [space('moved', [pane])] : [space('source', [pane])] } };
      if (method === 'doc.set') { version++; throw conflict(); }
    });
    await expect(service.action(`${kind}.close`, { spaceId: 'source', tabId: 'source-tab', paneId: 'pane' })).rejects.toMatchObject({ code: 'target_gone' });
    expect(rpc.mock.calls.filter(([method]) => method === 'terminal.kill')).toHaveLength(0);
  });

  it('refuses to close a Tab after a concurrent Pane addition', async () => {
    let version = 0;
    const { service, rpc } = setup((method) => {
      const panes = [leaf('p1', 't1')];
      if (version) panes.push(leaf('p2', 't2'));
      if (method === 'doc.get') return { version, value: { spaces: [space('s', panes)] } };
      if (method === 'doc.set') { version++; throw conflict(); }
    });
    await expect(service.action('tab.close', { spaceId: 's', tabId: 's-tab' })).rejects.toMatchObject({ code: 'conflict' });
    expect(rpc.mock.calls.filter(([method]) => method === 'terminal.kill')).toHaveLength(0);
  });

  it('reports a child launch after a split target is rebound, and never launches twice', async () => {
    let launched = false;
    const { service, rpc } = setup((method) => {
      if (method === 'doc.get') return { version: Number(launched), value: { spaces: [space('s', [leaf('p', launched ? 't3' : 't1')])] } };
      if (method === 'terminal.get') return { address: 't1' };
      if (method === 'terminal.run') { launched = true; return { address: 't2' }; }
    });
    await expect(service.action('pane.split', { spaceId: 's', tabId: 's-tab', paneId: 'p', argv: ['fixture'] })).rejects.toMatchObject({
      code: 'partial_effect', details: { launched: true, terminal: 't2', cleaned: true, cause: 'target_gone' },
    });
    expect(rpc.mock.calls.filter(([method]) => method === 'terminal.run')).toHaveLength(1);
    expect(rpc.mock.calls.filter(([method]) => method === 'terminal.kill')).toEqual([['terminal.kill', { terminal: 't2' }]]);
    expect(rpc.mock.calls.filter(([method]) => method === 'doc.set')).toHaveLength(0);
  });

  it('re-reads a lost commit acknowledgement and preserves the committed terminal and raw fields', async () => {
    let raw: unknown = { extra: 17, spaces: [] };
    const { service, rpc } = setup((method, params) => {
      if (method === 'doc.get') return { version: 0, value: raw };
      if (method === 'terminal.run') return { address: 't1' };
      if (method === 'doc.set') { raw = params?.value; throw Error('transport interrupted'); }
    });
    await expect(service.action('space.new', {})).resolves.toMatchObject({ terminal: { address: 't1' } });
    expect(raw).toMatchObject({ extra: 17 });
    expect(rpc.mock.calls.filter(([method]) => method === 'terminal.kill')).toHaveLength(0);
  });

  it('reports failed cleanup after acknowledged close', async () => {
    const { service } = setup((method) => {
      if (method === 'doc.get') return { version: 0, value: { spaces: [space('s', [leaf('p', 't1')])] } };
      if (method === 'terminal.kill') throw Error('kill failed');
    });
    await expect(service.action('space.close', { spaceId: 's' })).resolves.toMatchObject({ cleanupFailures: ['t1'] });
  });
  it.each(['space', 'tab', 'pane'])('guards %s close before the first document read', async kind => {
    const displayed = space('s', [leaf('p', 't1')]);
    const replacement = space('s', [leaf('p', 't3')]);
    const { service, rpc } = setup(() => ({ value: { spaces: [replacement] } }));
    const guard = closeTarget(null, displayed, kind === 'space' ? undefined : 's-tab', kind === 'pane' ? 'p' : undefined);
    await expect(service.action(kind + '.close', guard)).rejects.toMatchObject({ code: 'conflict' });
    expect(rpc.mock.calls.map(([method]) => method)).toEqual(['doc.get']);
  });

  it.each(['space','tab'])('closes a partially visible %s without killing hidden bindings', async kind => {
    const raw = space('s', [leaf('p', 't1'), leaf('q', 't2')]);
    const displayed = visibleSpaces([raw], id => id === 't1')[0]!;
    const guard = closeTarget(null, displayed, kind === 'tab' ? 's-tab' : undefined);
    for (const revived of [true, false]) {
      const { service, rpc } = setup(() => ({ value: { spaces: [raw] } }), revived ? ['t1','t2'] : ['t1']);
      const action = service.action(kind + '.close', guard);
      if (revived) await expect(action).rejects.toMatchObject({ code: 'conflict' });
      else await expect(action).resolves.toMatchObject({ ok: true });
      expect(rpc.mock.calls.filter(([m]) => m === 'doc.set')).toHaveLength(revived ? 0 : 1);
      expect(rpc.mock.calls.filter(([m]) => m === 'terminal.kill')).toEqual(revived ? [] : [['terminal.kill', { terminal: 't1' }]]);
    }
  });

  it.each([true, false])('rejects missing Tab rename after conflict = %s', async retry => {
    let present = retry;
    const { service } = setup(method => {
      if (method === 'doc.set') { present = false; throw conflict(); }
      return { value: { spaces: present ? [space('s',[leaf('p','t1')])] : [] } };
    });
    await expect(service.action('tab.rename', { spaceId:'s', tabId:'s-tab', name:'new' }))
      .rejects.toMatchObject({ code:'target_gone' });
  });

  it.each(['t1', 't2'])('refuses a replacement process at %s even if pane IDs still match', async replaced => {
    const raw = { spaces: [space('a', [leaf('p', 't1')]), space('b', [leaf('q', 't2')])] };
    const { service, rpc } = setup((method, params) => {
      if (method === 'doc.get') return { value: raw };
      if (method === 'terminal.get') return {
        address: params!.terminal, state: 'live', created_ms: params!.terminal === replaced ? 22 : 11,
      };
      throw Error(method);
    });
    Object.assign(service.getSnapshot(), {
      terminals: ['t1', 't2'].map(address => ({ machine: null, address, created_ms: 11 })),
    });
    await expect(service.transferPane(
      { machine: null, spaceId: 'a', tabId: 'a-tab', paneId: 'p', terminal: 't1' },
      { kind: 'tab', direction: 'right',
        anchor: { machine: null, spaceId: 'b', tabId: 'b-tab', paneId: 'q', terminal: 't2' } },
      new AbortController().signal, vi.fn())).rejects.toMatchObject({ code: 'target_gone' });
    expect(rpc.mock.calls.map(([method]) => method)).not.toContain('doc.set');
  });

  it.each(['source', 'anchor', 'neither'])('rechecks %s after a transfer conflict', async replaced => {
    const a = space('a', [leaf('p', 't1'), leaf('remain', 't3')]);
    const b = space('b', [leaf('q', 't2')]);
    const source = a.tabs[0]!.root.children[0]!;
    const anchor = b.tabs[0]!.root.children[0]!;
    Object.assign(source, { title: 'Keep me', extra: true, size: { px: 300, weight: 2 } });
    const raw = { spaces: [a, b], extension: 'old' };
    let writes = 0;
    let saved: unknown;
    const { service, rpc } = setup((method, params) => {
      if (method === 'doc.get') return { version: writes, value: saved ?? raw };
      if (method === 'terminal.get') return { address: params!.terminal, state: 'live', created_ms: 10 };
      if (method === 'doc.set') {
        if (++writes === 1) {
          raw.extension = 'new';
          if (replaced === 'source') source.content.terminal = 't4';
          if (replaced === 'anchor') anchor.content.terminal = 't4';
          throw conflict();
        }
        saved = params!.value;
      }
      return {};
    }, ['t1', 't2', 't3']);
    const result = service.transferPane(
      { machine: null, spaceId: 'a', tabId: 'a-tab', paneId: 'p', terminal: 't1' },
      { kind: 'tab', direction: 'down', ratio: 0.6,
        anchor: { machine: null, spaceId: 'b', tabId: 'b-tab', paneId: 'q', terminal: 't2' } },
      new AbortController().signal, vi.fn());
    if (replaced === 'neither') {
      await expect(result).resolves.toMatchObject({ paneId: 'p', spaceId: 'b', removedTabId: null });
      expect(saved).toMatchObject({ extension: 'new', spaces: [
        { tabs: [{ root: { id: 'remain' } }] },
        { tabs: [{ root: { type: 'column', children: [
          { id: 'q', size: { weight: 1.2 } },
          { id: 'p', content: { terminal: 't1' }, title: 'Keep me', extra: true, size: { weight: 0.8 } },
        ] } }] },
      ] });
    } else {
      await expect(result).rejects.toMatchObject({ code: 'target_gone' });
      expect(writes).toBe(1);
      expect(saved).toBeUndefined();
    }
    expect(rpc.mock.calls.map(([method]) => method)).not.toContain('terminal.kill');
    expect(rpc.mock.calls.map(([method]) => method)).not.toContain('terminal.run');
  });

  it('moves tabs by identity without dropping desktop fields and rejects a stale target', async () => {
    const a = space('a', [leaf('p', 't1')]).tabs[0]!;
    const b = space('b', [leaf('q', 't2')]).tabs[0]!;
    const original = { extra: true, spaces: [{ id: 's', tabs: [{ ...a, icon: 'a' }, b] }] };
    let raw = original;
    const { service } = setup((method, args) => {
      if (method === 'doc.set') { raw = args!.value as typeof raw; return {}; }
      return { value: raw };
    }, ['t1', 't2']);
    const move = { spaceId: 's', tabId: a.id, targetId: b.id, position: 'after' };
    await expect(service.action('tab.move', move)).resolves.toMatchObject({ moved: true });
    expect(raw).toEqual({ extra: true, spaces: [{ id: 's', tabs: [b, { ...a, icon: 'a' }] }] });
    await expect(service.action('tab.move', { ...move, targetId: 'gone' })).rejects.toMatchObject({ code: 'target_gone' });
  });

  it.each(['source', 'destination', 'neither'])('rechecks a Space move after losing %s on conflict', async lost => {
    const a = { ...space('a', [leaf('p', 't1')]), desktop: { color: 'blue' } };
    const b = { ...space('b', [leaf('q', 't2')]), desktop: { color: 'red' } };
    const updated = { ...b, desktop: { color: 'green' } };
    let raw: unknown = { spaces: [a, b] };
    let writes = 0;
    const { service } = setup((method, args) => {
      if (method === 'doc.get') return { version: writes, value: structuredClone(raw) };
      if (method === 'doc.set') {
        if (++writes === 1) {
          raw = { spaces: lost === 'source' ? [updated] : lost === 'destination' ? [a] : [a, updated], extension: 42 };
          throw conflict();
        }
        raw = args!.value;
      }
      return {};
    });
    const move = { spaceId: 'a', targetId: 'b', position: 'after' };
    const result = service.action('space.move', move);
    if (lost !== 'neither') {
      await expect(result).rejects.toMatchObject({ code: 'target_gone' });
      expect(writes).toBe(1);
      return;
    }
    await expect(result).resolves.toMatchObject({ moved: true });
    expect(raw).toEqual({ spaces: [updated, a], extension: 42 });
    await expect(service.action('space.move', move)).resolves.toMatchObject({ moved: false });
    expect(writes).toBe(2);
  });

  it('moves nonadjacent Spaces in caller order, retrying against the latest shared document', async () => {
    const entries = ['a','b','c','d'].map(id => ({ ...space(id, [leaf(id, 't' + id)]), desktop: id }));
    const [a,b,c,d] = entries;
    const added = space('e', [leaf('e','te')]);
    let raw: unknown = { spaces: entries, extension: 'old' };
    let writes = 0;
    const { service } = setup((method, args) => {
      if (method === 'doc.get') return { version: writes, value: structuredClone(raw) };
      if (method === 'doc.set') {
        if (!writes++) {
          raw = { spaces: [a,added,b,c,d], extension: 'new' };
          throw conflict();
        }
        raw = args!.value;
        return {};
      }
      return {};
    });
    const move = { machine: null, spaceIds: ['d','b'], beforeSpaceId: 'a' };
    await expect(service.action('space.move_block', move)).resolves.toMatchObject({ moved: true });
    expect(raw).toEqual({ spaces: [d,b,a,added,c], extension: 'new' });
    await expect(service.action('space.move_block', move)).resolves.toMatchObject({ moved: false });
    for (const invalid of [{ spaceIds: [] }, { spaceIds: ['d','d'] }, { beforeSpaceId: 'd' }])
      await expect(service.action('space.move_block', { ...move, ...invalid })).rejects.toMatchObject({ code: 'invalid_params' });
    for (const missing of [{ spaceIds: ['b','gone'] }, { beforeSpaceId: 'gone' }])
      await expect(service.action('space.move_block', { ...move, ...missing })).rejects.toMatchObject({ code: 'target_gone' });
    expect(writes).toBe(2);
    await service.action('space.move_block', { machine: null, spaceIds: ['d','b'] });
    expect(raw).toEqual({ spaces: [a,added,c,d,b], extension: 'new' });
  });

  it('refuses a pane rename if a conflict changed the terminal binding', async () => {
    let terminal = 't1';
    const { service, rpc } = setup(method => {
      if (method === 'doc.get') return { value: { spaces: [space('s', [leaf('p', terminal)])] } };
      if (method === 'doc.set') { terminal = 't2'; throw conflict(); }
      throw Error(method);
    });
    await expect(service.action('pane.rename', {
      spaceId: 's', tabId: 's-tab', paneId: 'p', terminal: 't1', name: 'review',
    })).rejects.toMatchObject({ code: 'target_gone' });
    expect(rpc.mock.calls.filter(([m]) => m === 'doc.set')).toHaveLength(1);
  });

  it.each(['space.rename','tab.rename','pane.rename','space.move'])('reads back %s after an overlapping poll', async method => {
    for (const fail of [false, true]) {
      let raw = { spaces: [space('s',[leaf('p','t1')]), space('b',[leaf('q','t2')])] };
      const held = Promise.withResolvers<unknown>();
      const started = Promise.withResolvers<void>();
      const committed = Promise.withResolvers<void>();
      let first = true;
      const { service, rpc } = setup((m, args) => {
        if (m === 'doc.set') { raw = args!.value as typeof raw; committed.resolve(); return {}; }
        if (first) { first = false; started.resolve(); return held.promise; }
        return { value: raw };
      }, ['t1','t2']);
      const old = structuredClone(raw);
      const poll = service.refresh().catch(() => {});
      await started.promise;
      const change = service.action(method, { spaceId:'s', tabId:'s-tab', paneId:'p', terminal:'t1', name:'new', targetId:'b', position:'after' });
      await committed.promise;
      if (fail) held.reject(Error('stale read'));
      else held.resolve({value:old});
      await poll;
      await expect(change).resolves.toMatchObject({ok:true,refreshed:true});
      expect(rpc.mock.calls.filter(([m]) => m === 'doc.set')).toHaveLength(1);
      expect(rpc.mock.calls.filter(([m]) => m === 'doc.get')).toHaveLength(3);
      const current = service.getSnapshot().docs[0]!.spaces[0]!;
      if (method === 'pane.rename') {
        const named = { ...leaf('p','t1'), title: 'new' };
        expect(raw.spaces[0]!.tabs[0]!.root.children).toEqual([named]);
        expect(current.tabs[0]?.root).toMatchObject(named);
        continue;
      }
      expect(method === 'space.move' ? current.id : method === 'tab.rename' ? current.tabs[0]?.name : current.name)
        .toBe(method === 'space.move' ? 'b' : 'new');
    }
  });
});
