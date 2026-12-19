import { afterEach, expect, it, vi } from 'vitest';
import { parse } from 'smol-toml';
import { compileManifests, parseCatalog, remoteRules } from '../packages/default-bundle/mods/harness-support/detection.mjs';
import { scheduleUpdates, updateRules } from '../packages/default-bundle/mods/harness-support/manifest-updates.mjs';
import data from '../packages/default-bundle/mods/harness-support/detection.json';

const entry = (name: string, path = name + '.toml') => '\n[[agents]]\nid="' + name + '"\npath="' + path + '"\n';
const index = 'schema_version=1' + entry('codex') + entry('pi');
const file = (name: string, version: string) =>
  'id="' + name + '"\nversion="' + version + '"\nmin_engine_version=3\n[[rules]]\nid="updated"\nstate="working"\ncontains=["review"]';
const cached = file('codex', '9999.9');
const newer = file('codex', '9999.10');
const validator = {
  catalog: (text: string) => parseCatalog(data.agents, text, parse),
  accept: (id: string, text: string, prior: string) =>
    !!remoteRules(data.agents.find(agent => agent.id === id), text, parse, prior),
  close: vi.fn(),
};

function fixture() {
  const controller = new AbortController();
  const files: Record<string, string> = { 'index.toml': index, 'codex.toml': newer, 'pi.toml': file('pi', '9999.5') };
  const request = vi.fn(async ({ url, redirect }: { url: string; redirect: string }) => {
    expect(redirect).toBe('error');
    expect(url).toMatch(/^https:\/\/herdr\.dev\/agent-detection\//);
    return { status: 200, body: files[url.split('/').at(-1)!] };
  });
  const ctx = {
    host: { request }, signal: controller.signal, getSetting: vi.fn(() => true),
    storage: { get: async () => ({ version: 1, entries: { codex: cached } }), set: vi.fn() },
    api: { isIsolated: () => false }, log: vi.fn(),
  };
  return { files, ctx, controller, request };
}

afterEach(() => vi.useRealTimers());

it('selects the newest compatible cache, below a valid local override', async () => {
  const { ctx } = fixture();
  const next = await updateRules(ctx, validator);
  expect(ctx.storage.set).toHaveBeenCalledWith(next, 'agent-detection');
  expect(next.entries.codex).toBe(newer);
  const source = (local?: string) => compileManifests(data.agents,
    new Map(local ? [['codex', local]] : []), parse, next.entries).manifests.find(row => row.agent === 'codex');
  expect(source()).toMatchObject({ activeVersion: '9999.10', sourceKind: 'remote' });
  expect(source(cached)).toMatchObject({ activeVersion: '9999.9', sourceKind: 'override', cachedRemoteVersion: '9999.10' });
  expect(source('bad')).toMatchObject({ sourceKind: 'remote', warning: expect.any(String) });
  expect(() => remoteRules(data.agents.find(a => a.id === 'codex'), file('codex', '1'), parse)).toThrow('Older');
});

it.each([cached + '\n', file('codex', '9999.9.0'), file('codex', '9999.8'), file('other', '9999.10'),
  newer.replace('min_engine_version=3', ''), newer.replace('version=3', 'version=4'),
  newer + '\nregex=["("]', 'x'.repeat(262145)])('keeps the previous version on rejected update %#', async invalid => {
  const { ctx, files } = fixture();
  files['codex.toml'] = invalid;
  const next = await updateRules(ctx, validator);
  expect(next.failed).toEqual(['codex']);
  expect(next.entries).toEqual({ codex: cached, pi: files['pi.toml'] });
});

it.each(['../unsafe', 'https://other.invalid/a.toml', '/outside.toml', '%2e%2e/a.toml', 'nested/a.toml?x',
  'valid.toml'])('rejects unsafe or duplicate catalog entries before any file requests %#', async path => {
  const { ctx, files, request } = fixture();
  files['index.toml'] = 'schema_version=1' + entry('pi', path) + (path === 'valid.toml' ? entry('pi') : '');
  await expect(updateRules(ctx, validator)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  expect(ctx.storage.set).not.toHaveBeenCalled();
});

it('retains the cache offline, checks again in 30 minutes and stops on unload', async () => {
  vi.useFakeTimers();
  const { ctx, controller, request } = fixture();
  const refresh = vi.fn();
  request.mockRejectedValueOnce(new Error('offline'));
  scheduleUpdates(ctx, async () => validator, refresh);
  await vi.advanceTimersByTimeAsync(0);
  expect(ctx.storage.set).not.toHaveBeenCalled();
  expect(ctx.log).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1800000);
  expect(refresh).toHaveBeenCalledOnce();
  controller.abort();
  expect(vi.getTimerCount()).toBe(0);
});

it('does not fetch in isolated profiles or commit after a user disables updates', async () => {
  const { ctx, request } = fixture();
  const start = vi.fn();
  scheduleUpdates({ ...ctx, api: { isIsolated: () => true } }, start, vi.fn());
  expect(start).not.toHaveBeenCalled();
  ctx.getSetting.mockReturnValueOnce(true).mockReturnValue(false);
  await updateRules(ctx, validator);
  expect(request).toHaveBeenCalledOnce();
  expect(ctx.storage.set).not.toHaveBeenCalled();
});
