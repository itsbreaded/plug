import { describe, expect, it, vi } from 'vitest';
import { WorldService } from '../src/main/world-service';

const leaf = (id: string, terminal: string) => ({ id, type: 'block' as const, content: { terminal } });
const space = (id: string, panes: ReturnType<typeof leaf>[]) => ({
  id, tabs: [{ id: `${id}-tab`, root: { id: `${id}-root`, type: 'row', children: panes } }],
});
const conflict = () => Object.assign(new Error('version conflict'), { rpc: { data: { kind: 'conflict' } } });
const setup = (request: (method: string, params?: Record<string, unknown>) => unknown) => {
  const service = new WorldService({ pipePath: 'fixture', clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }) });
  const rpc = vi.fn(async (method: string, params?: Record<string, unknown>) => method === 'terminal.list'
    ? { machines: [], terminals: [] } : request(method, params));
  Object.assign(service, { client: { isConnected: true, request: rpc } });
  return { service, rpc };
};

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
});
