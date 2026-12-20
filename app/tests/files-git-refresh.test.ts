import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imageCache } from '../packages/default-bundle/mods/files-git/files.js';
import create from '../packages/default-bundle/mods/files-git/views/files-git/context.js';

afterEach(() => vi.restoreAllMocks());

it('streams linked worktree file, index, HEAD and shared ref changes from one process', async () => {
  const root = mkdtempSync(join(tmpdir(), 'plug-linked-'));
  const main = join(root, 'main'), linked = join(root, 'linked');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, windowsHide: true });
  let ready = Promise.withResolvers<void>();
  const host = {
    async run() { return { code: 0, stdout: root }; },
    async spawn(_program: string, args: string[]) {
      args[1] += "\nprocess.stderr.write('ready');";
      const child = spawn(process.execPath, args, { windowsHide: true });
      child.stderr.once('data', () => ready.resolve());
      const completed = once(child, 'close').then(([code]) => ({ code }));
      const output = (async function* () {
        for await (const bytes of child.stdout) yield { stream: 'stdout', bytes };
      })();
      return { output, completed, cancel: async () => child.kill() };
    },
  };
  const cache = await imageCache({ host }, { check() {} });
  const events: boolean[] = [];
  let pending;
  try {
    git('init', '-q', '-b', 'main', main);
    git('-C', main, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
      'commit', '--no-gpg-sign', '--allow-empty', '-qm', 'Base');
    git('-C', main, 'worktree', 'add', '-q', '-b', 'linked', linked);
    pending = cache.watchFolder(main, (files: boolean) => events.push(files));
    await Promise.race([ready.promise, pending]);
    const lock = join(main, '.git', 'index.lock');
    writeFileSync(lock, '');
    rmSync(lock);
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(events).toEqual([]);
    pending.cancel();
    await pending.catch(() => {});
    ready = Promise.withResolvers<void>();
    pending = cache.watchFolder(linked, (files: boolean) => events.push(files));
    await Promise.race([ready.promise, pending]);
    const next = async (files: boolean) => {
      await vi.waitFor(() => expect(events.length).toBeGreaterThan(0), { timeout: 3000 });
      expect(events.shift()).toBe(files);
    };
    writeFileSync(join(linked, 'sample'), 'sample');
    await next(true);
    git('-C', linked, 'add', 'sample');
    await next(false);
    git('-C', linked, 'symbolic-ref', 'HEAD', 'refs/heads/next');
    await next(false);
    git('-C', main, 'branch', 'shared');
    await next(false);
  } finally {
    pending?.cancel();
    await pending?.catch(() => {});
    rmSync(root, { recursive: true, force: true });
  }
}, 18000);

function workspace(machine: string | null) {
  let now = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const window = { active: true, visible: true };
  const panel = { id: 'files-git-panel', hidden: false };
  const agent = (terminal: string, space = 'here') => ({ terminal, space, status: { state: 'working' } });
  const panes = [agent('other', 'elsewhere')];
  const changes: boolean[] = [];
  const watches: { emit: (files: boolean) => void, cancel: () => void }[] = [];
  const watchFolder = vi.fn((_root, emit) => {
    const pending = Promise.withResolvers<void>();
    const cancel = vi.fn(() => pending.reject(Error('Stopped')));
    watches.push({ emit, cancel });
    return Object.assign(pending.promise, { cancel });
  });
  const { WorkspaceContext } = create({
    actions: {
      window: () => window, layout: () => panel, panes: () => panes, focused: () => null, watchFolder,
      spaces: () => [{ active: true, id: 'here', machine, tabs: [], folder: '/work' }],
    },
    paths: { normalizePath: String },
    git: { GitRepository: class {
      async result() { return { code: 1, stderr: 'not a git repository' }; }
    } },
    panelSettings: { panelSettings: () => ({ refreshSeconds: 30 }) },
  });
  const context = new WorkspaceContext({ getPin: () => null }, () => {},
    (_context: unknown, _task: unknown, files: boolean) => { changes.push(files); });
  const tasks: Promise<void>[] = [];
  const cx = { notify() {}, spawn(fn: (task: unknown) => Promise<void>) { tasks.push(fn(cx)); } };
  const tick = async (ms = 0) => {
    now += ms;
    context.tick(cx);
    await Promise.all(tasks.splice(0));
  };
  return { tick, window, panel, panes, agent, changes, watches };
}

it('uses the saved idle interval, follows agents only in this Space and catches each completion', async () => {
  const { tick, panes, agent, changes, watches, window, panel } = workspace('peer');
  await tick();
  await tick(29_999);
  expect(changes).toHaveLength(1);
  await tick(1);
  panes.push(agent('codex'), agent('claude'));
  await tick(2499);
  expect(changes).toHaveLength(2);
  await tick(1);
  expect(changes).toHaveLength(3);
  panes.pop();
  await tick();
  panes.pop();
  await tick();
  await tick(3000);
  expect(changes).toHaveLength(5);
  for (const hide of ['inactive', 'hidden', 'minimized']) {
    window.active = hide !== 'inactive';
    panel.hidden = hide === 'hidden';
    window.visible = hide !== 'minimized';
    const count = changes.length;
    await tick(60_000);
    expect(changes).toHaveLength(count);
    panel.hidden = false;
    window.active = window.visible = true;
    await tick();
    expect(changes).toHaveLength(count + 1);
  }
  expect(changes.every(Boolean)).toBe(true);
  expect(watches).toHaveLength(0);
});

it('coalesces changes, keeps events during scans and retries a failed local watch', async () => {
  const { tick, panel, changes, watches } = workspace(null);
  await tick();
  const first = watches[0]!;
  first.emit(false);
  const scan = tick(30_000);
  first.emit(true);
  first.emit(false);
  await scan;
  await tick();
  expect(changes).toEqual([true, false, true]);
  first.emit(false);
  await tick(59_999);
  await tick(1);
  expect(changes.slice(3)).toEqual([false, true]);
  expect(watches).toHaveLength(1);
  first.cancel();
  await Promise.resolve();
  await tick(8000);
  expect(watches).toHaveLength(2);
  panel.hidden = true;
  await tick();
  expect(watches[1]!.cancel).toHaveBeenCalledOnce();
  panel.hidden = false;
  await tick();
  expect(watches).toHaveLength(3);
  first.emit(true);
  await tick();
  expect(changes).toHaveLength(7);
});
