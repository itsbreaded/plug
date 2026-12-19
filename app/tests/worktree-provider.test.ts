import { expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import provider from '../packages/default-bundle/mods/files-git/worktrees/main.js';

it('reports an acknowledged Git add with its destination after a failed verification', async () => {
  const run = vi.fn()
    .mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' })
    .mockRejectedValueOnce(new Error('post-add lookup failed'));
  const result = await provider.commands['worktree.create'].run({
    args: { repo: 'C:/repo', path: 'C:\\trees\\sub\\..\\topic', branch: 'topic' },
    signal: new AbortController().signal,
    host: { run },
  });
  expect(result).toEqual({ path: 'C:/trees/topic', branch: 'topic', verificationPending: true });
  expect(run.mock.calls.filter(([, args]) => args.includes('add'))).toEqual([
    ['git', ['-C', 'C:/repo', 'worktree', 'add', '-b', 'topic', '--', 'C:/trees/topic']],
  ]);
});

function gitFixture() {
  const home = mkdtempSync(join(tmpdir(), 'plug-worktree-review-'));
  const repo = join(home, 'repo');
  mkdirSync(repo);
  const run = vi.fn((file, args) => {
    const result = spawnSync(file, args, { encoding: 'utf8', windowsHide: true });
    if (result.error) throw result.error;
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  });
  const git = (...args: string[]) => {
    const result = run('git', ['-C', repo, ...args]);
    expect(result.code, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  const commit = (message: string) => git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', message);
  git('init', '--quiet');
  commit('tag commit');
  return { home, repo, run, git, commit, dispose: () => rmSync(home, { recursive: true, force: true }) };
}

it('refuses a deleted previewed branch when a same-name tag points at different code', async () => {
  const fixture = gitFixture();
  try {
    const { git, repo, home, run, commit } = fixture;
    git('tag', 'stale');
    commit('branch commit');
    git('branch', 'stale');
    expect(git('rev-parse', 'refs/tags/stale')).not.toBe(git('rev-parse', 'refs/heads/stale'));
    const ctx = { signal: new AbortController().signal, host: { run } };
    const preview = await provider.commands['worktree.prepare'].run({ ...ctx, args: { repo, branch: 'stale', root: home } });
    expect(preview).toMatchObject({ branch: null, expectedBranch: 'stale', ref: 'stale' });
    git('branch', '-D', 'stale');
    expect(await provider.commands['worktree.create'].run({
      ...ctx, args: { repo, path: preview.path, ref: preview.ref, expectedBranch: preview.expectedBranch },
    })).toEqual({ error: 'branch_changed' });
    expect(run.mock.calls.filter(([, args]) => args[2] === 'worktree' && args[3] === 'add')).toHaveLength(0);
    expect(git('worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    expect(await provider.commands['worktree.create'].run({
      ...ctx, args: { repo, path: preview.path, ref: 'refs/tags/stale' },
    })).toMatchObject({ branch: null, head: git('rev-parse', 'refs/tags/stale') });
  } finally { fixture.dispose(); }
});

it('keeps the intended branch and destination if Git reports a detached checkout after add', async () => {
  const responses = ['', '', '/repo/.git\n', '', '/repo/.git\n', '/trees/topic\n',
    'worktree /repo\0HEAD a\0branch refs/heads/main\0\0worktree /trees/topic\0HEAD b\0detached\0\0'];
  const run = vi.fn(async () => ({ code: 0, stdout: responses.shift(), stderr: '' }));
  expect(await provider.commands['worktree.create'].run({
    args: { repo: '/repo', path: '/trees/topic', ref: 'topic', expectedBranch: 'topic' },
    signal: new AbortController().signal, host: { run },
  })).toEqual({ path: '/trees/topic', branch: 'topic', verificationPending: true, verificationError: 'branch_changed' });
});

it('rechecks local activity and connection before dispatching worktree removal', async () => {
  const fixture = gitFixture();
  try {
    const { home, repo, run, git } = fixture;
    const checkout = join(home, 'checked out');
    const alias = join(home, 'linked');
    git('worktree', 'add', '-b', 'check-removal', checkout);
    symlinkSync(checkout, alias, 'junction');
    const initial = { connected: true, coreId: 'original', docs: [{ machine: null, spaces: [{ folder: repo }] }], terminals: [] };
    for (const [change, error] of [
      [{ docs: [{ machine: null, spaces: [{ folder: alias }] }] }, 'conflict'],
      [{ terminals: [{ machine: null, state: 'live', cwd: checkout }] }, 'conflict'],
      [{ terminals: [{ machine: null, state: 'live', cwd: repo, raw: { foreground: { cwd: alias } } }] }, 'conflict'],
      [{ connected: false }, 'unavailable'],
      [{ coreId: 'replacement' }, 'unavailable'],
      [{ docs: [{ machine: null, error: 'unreadable', spaces: [] }] }, 'unavailable'],
    ] as const) {
      let world: unknown = initial;
      const resolve = async (folder: string) => {
        const resolved = await realpath(folder);
        if (folder === repo) world = { ...initial, ...change };
        return resolved;
      };
      const result = await provider.commands['worktree.remove'].run({
        args: { repo, path: checkout }, signal: new AbortController().signal, host: { run, realpath: resolve },
        api: { getState: () => ({ world }) },
      });
      expect(result).toEqual({ error });
    }
    // A second unrelated change during the retry must not trigger a third scan or a removal.
    const getState = vi.fn()
      .mockReturnValueOnce({ world: initial })
      .mockReturnValueOnce({ world: initial })
      .mockReturnValueOnce({ world: { ...initial, docs: [{ machine: null, spaces: [{ folder: home }] }] } })
      .mockReturnValue({ world: initial });
    expect(await provider.commands['worktree.remove'].run({
      args: { repo, path: checkout }, signal: new AbortController().signal, host: { run, realpath }, api: { getState },
    })).toEqual({ error: 'unavailable' });
    expect(run.mock.calls.some(([, args]) => args.includes('remove'))).toBe(false);
  } finally { fixture.dispose(); }
});

it.runIf(process.platform === 'win32')('refuses local removal through either spelling of an active checkout junction', async () => {
  const fixture = gitFixture();
  try {
    const { home, repo, run, git } = fixture;
    const checkout = join(home, 'checkout');
    const junction = join(home, 'alias');
    // The active cwd needs to exist in the clean checkout itself. Git does
    // not track an empty subdirectory created in the temporary worktree.
    mkdirSync(join(repo, 'sub'));
    writeFileSync(join(repo, 'sub', 'tracked.txt'), 'fixture\n');
    git('add', '--', 'sub/tracked.txt');
    fixture.commit('Track the nested working directory');
    git('worktree', 'add', '-b', 'topic', checkout);
    symlinkSync(checkout, junction, 'junction');
    expect(await realpath(join(junction, 'sub'))).toBe(await realpath(join(checkout, 'sub')));
    const cases = [
      { spaces: [{ folder: junction }], terminals: [] },
      { spaces: [], terminals: [{ machine: null, state: 'live', cwd: join(junction, 'sub') }] },
      { spaces: [], terminals: [{ machine: null, state: 'live', cwd: repo, raw: { foreground: { cwd: join(junction, 'sub') } } }] },
    ];
    for (const path of [checkout, junction]) {
      for (const { spaces, terminals } of cases) {
        const resolve = vi.fn((folder: string) => realpath(folder));
        const result = await provider.commands['worktree.remove'].run({
          args: { repo, path }, signal: new AbortController().signal, host: { run, realpath: resolve },
          api: { getState: () => ({ world: { connected: true, docs: [{ machine: null, spaces }], terminals } }) },
        });
        // Surface the OS error if a junction could not be resolved during the guard.
        for (const read of resolve.mock.results) await read.value;
        expect(result).toEqual({ error: 'conflict' });
      }
    }
    const inaccessible = join(home, 'unresolvable');
    expect(await provider.commands['worktree.remove'].run({
      args: { repo, path: checkout }, signal: new AbortController().signal, host: { run, realpath },
      api: { getState: () => ({ world: { connected: true, docs: [{ machine: null, spaces: [{ folder: inaccessible }] }], terminals: [] } }) },
    })).toEqual({ error: 'unavailable' });
    expect(run.mock.calls.filter(([, args]) => args[2] === 'worktree' && args[3] === 'remove')).toHaveLength(0);
    expect(await provider.commands['worktree.remove'].run({
      args: { repo, path: checkout, machine: 'peer' }, signal: new AbortController().signal, host: { run, realpath },
    })).toEqual({ error: 'unavailable' });
  } finally { fixture.dispose(); }
});
