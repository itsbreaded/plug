import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { provideMenu } from '../packages/default-bundle/mods/files-git/worktrees/menu.js';

it('keeps worktree dependencies out of the default Layout and runtime services', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const sources = readdirSync(root + 'src', { recursive: true, encoding: 'utf8' })
    .filter(file => /\.[jt]sx?$/.test(file)).map(file => 'src/' + file);
  for (const file of [...sources, 'packages/default-bundle/layouts/default.js']) {
    expect(readFileSync(root + file, 'utf8'), file).not.toMatch(/\bworktrees?\b/i);
  }
});

function fixture() {
  const invokeCommand = vi.fn().mockResolvedValue({ worktrees: [] });
  const openOverlay = vi.fn();
  const entry = { key: 'peer/s', machine: 'peer', space: { folder: '/saved' },
    terminals: [{ state: 'live', cwd: '/launch', raw: { foreground: { cwd: '/live' } } }] };
  const listSpaces = vi.fn(() => [entry]);
  const getSetting = vi.fn().mockReturnValue(true);
  const ctx = { getSetting, api: { invokeCommand, listSpaces }, views: { slots: () => ['workspace.overlay'], openOverlay } };
  const load = (machine = 'peer') => provideMenu(ctx, 'space', { spaceKey: entry.key, machine }, new AbortController().signal);
  return { load, invokeCommand, listSpaces, openOverlay, getSetting };
}

it('binds discovery and both dialog actions to the clicked Space', async () => {
  const { load, invokeCommand, listSpaces, openOverlay } = fixture();
  expect(await load('other')).toEqual([]);
  expect(invokeCommand).not.toHaveBeenCalled();
  const actions = await load();
  expect(invokeCommand).toHaveBeenCalledWith('worktree.list', { machine: 'peer', repo: '/live' }, expect.any(AbortSignal));
  expect(actions.map(item => item.title)).toEqual(['New worktree', 'Open worktree']);
  actions[0].run();
  expect(openOverlay).toHaveBeenCalledWith('checkout');
  listSpaces.mockReturnValue([]);
  actions[1].run();
  expect(openOverlay).toHaveBeenCalledTimes(1);
});

it('skips disabled Worktree discovery and refuses stale menu actions', async () => {
  const { load, invokeCommand, openOverlay, getSetting } = fixture();
  getSetting.mockReturnValue(false);
  expect(await load()).toEqual([]);
  expect(invokeCommand).not.toHaveBeenCalled();

  getSetting.mockReturnValue(true);
  const actions = await load();
  getSetting.mockReturnValue(false);
  actions[0].run();
  expect(openOverlay).not.toHaveBeenCalled();
});

it('hides non-repositories and reports an enabled provider failure without actions', async () => {
  const { load, invokeCommand } = fixture();
  invokeCommand.mockResolvedValueOnce({ error: 'not_repository' });
  expect(await load()).toEqual([]);
  invokeCommand.mockResolvedValueOnce({ error: 'git_unavailable' });
  expect(await load()).toEqual([{ title: 'Git unavailable on this machine' }]);
});
