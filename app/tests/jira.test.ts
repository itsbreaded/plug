import { afterEach, expect, it, vi } from 'vitest';
import { siteUrl, statuses, ticketKey } from '../packages/default-bundle/mods/jira/status.js';
import { invokeHost } from '../src/main/plugin-host';

afterEach(() => { vi.useRealTimers(); });

it('uses the first eligible label and normalizes Jira keys', () => {
  expect(ticketKey(['abc-3 work', 'feature/OPS-1', 'APP-2'], [])).toBe('ABC-3');
  expect(ticketKey(['abc-3', 'feature/OPS-1', 'APP-2'], ['OPS-'])).toBe('OPS-1');
  expect(ticketKey(['APP-2x', 'unrelated'], [])).toBeUndefined();
});

it('rejects insecure sites and unsafe external links', async () => {
  expect(siteUrl('https://example.invalid/')).toBe('https://example.invalid');
  for (const url of ['file:///etc', 'http://example.invalid', 'https://user@example.invalid']) {
    expect(() => siteUrl(url)).toThrow();
    await expect(invokeHost({ kind: 'openExternal', url }, new AbortController().signal)).rejects.toThrow();
  }
});

function fixture() {
  vi.useFakeTimers();
  const entries = [
    { key: 'a', machine: null, space: { name: 'app-1', folder: 'local', tabs: [{ name: 'OPS-3' }] } },
    { key: 'b', machine: 'ssh', space: { name: 'work', folder: '/work', branch: 'feature/OPS-4', tabs: [{ name: 'APP-1' }, { name: 'OPS-2' }] } },
  ];
  const run = vi.fn(async () => ({ code: 1 }));
  const action = vi.fn(async () => ({ code: 0, stdout: 'feature/APP-1' }));
  const request = vi.fn(async () => ({ status: 200, body: JSON.stringify({
    fields: { summary: 'A summary', status: { name: 'Closed', statusCategory: { key: 'done' } } },
  }) }));
  let change = () => {};
  const unsubscribe = vi.fn();
  const publish = vi.fn();
  const stop = statuses({
    api: { action, listSpaces: () => entries, bridge: { onWorld(fn: () => void) { change = fn; return unsubscribe; } } },
    host: { request, run }, secrets: { get: async () => 'fake' },
  }, { site: 'https://example.invalid', email: 'test', prefixes: '', minutes: 15 }, publish);
  return { stop, request, run, action, entries, unsubscribe, publish, change,
    row: (key: string) => publish.mock.lastCall?.[0].get(key) };
}

it('matches Space then Tab names without local or remote commands and shares Jira refreshes', async () => {
  const f = fixture();
  await vi.advanceTimersByTimeAsync(200);
  expect(f.run).not.toHaveBeenCalled();
  expect(f.action).not.toHaveBeenCalled();
  expect(f.row('a').key).toBe('APP-1');
  expect(f.row('b')).toMatchObject({ key: 'APP-1', label: 'Closed', tone: 'done', summary: 'A summary' });
  expect(f.request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(f.request).toHaveBeenCalledTimes(2);
  f.entries[1]!.space.tabs.shift();
  f.entries[0]!.space.name = 'work';
  f.change();
  await vi.advanceTimersByTimeAsync(200);
  expect(f.row('b').key).toBe('OPS-2');
  expect(f.row('a').key).toBe('OPS-3');
  for (const entry of f.entries) entry.space.tabs = [];
  f.change();
  await vi.advanceTimersByTimeAsync(60_200);
  expect(f.row('a')).toBeUndefined();
  expect(f.row('b')).toBeUndefined();
  expect(f.request).toHaveBeenCalledTimes(4);
  expect(f.run).not.toHaveBeenCalled();
  expect(f.action).not.toHaveBeenCalled();
  f.stop();
  expect(f.unsubscribe).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('discards late results when disabled during a refresh', async () => {
  const f = fixture();
  const pending = Promise.withResolvers<{ status: number; body: string }>();
  f.request.mockReturnValue(pending.promise);
  await vi.advanceTimersByTimeAsync(200);
  expect(f.request).toHaveBeenCalledOnce();
  f.stop();
  f.publish.mockClear();
  pending.resolve({ status: 401, body: '' });
  await vi.advanceTimersByTimeAsync(200);
  expect(f.publish).not.toHaveBeenCalled();
});

it('retains legacy prefix matching and deduplicates picker input', async () => {
  const { projectPrefixes, ticketKey } = await import('../packages/default-bundle/mods/jira/status.js');
  const saved = projectPrefixes('app, OPS- app');
  expect(saved).toEqual(['APP', 'OPS-']);
  expect(ticketKey(['APPLE-42'], saved)).toBe('APPLE-42');
  expect(ticketKey(['OPSX-42'], saved)).toBeUndefined();
  expect(projectPrefixes('')).toEqual([]);
});
