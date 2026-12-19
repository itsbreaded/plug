import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeText } from '../packages/default-bundle/mods/files-git/files.js';
import filesGit, { migratePreferences } from '../packages/default-bundle/mods/files-git/main.js';
import gitModule from '../packages/default-bundle/mods/files-git/views/files-git/git.js';

it('refuses an incomplete save or unavailable peer runtime without publishing partial data', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plug-save-'));
  const path = join(dir, 'a file.txt');
  const original = 'original text';
  const draft = 'new draft'.repeat(18000);
  writeFileSync(path, original);
  let mode = 'short';
  const host = {
    async spawn(file: string, args: string[]) {
      expect(file).toBe('hc');
      expect(args.slice(0, 4)).toEqual(['exec', '--on', 'peer', '--stdin']);
      expect(args.join(' ')).not.toContain(original);
      expect(args.join(' ')).not.toContain(draft);
      const chunks: Buffer[] = [];
      const output: { stream: string; bytes: Buffer }[] = [];
      const completed = Promise.withResolvers<{ code: number }>();
      return {
        write(chunk: Uint8Array) { chunks.push(Buffer.from(chunk)); },
        end() {
          const input = Buffer.concat(chunks);
          const result = mode === 'missing' ? { status: 1, stderr: Buffer.from('{"error":{"kind":"spawn_failed"}}') }
            : spawnSync(process.execPath, args.slice(args.indexOf('node') + 1), {
              windowsHide: true, input: mode === 'short' ? input.subarray(0, 60000) : input,
            });
          output.push({ stream: 'stderr', bytes: result.stderr });
          completed.resolve({ code: result.status ?? 1 });
        },
        completed: completed.promise,
        output: (async function* () { await completed.promise; yield* output; })(),
      };
    },
  };
  const save = () => writeText(host, path, draft, original, () => {}, 'peer');
  try {
    await expect(save()).rejects.toThrow('Incomplete file transfer');
    mode = 'missing';
    await expect(save()).rejects.toThrow('Cannot start Node.js on peer');
    expect(readFileSync(path, 'utf8')).toBe(original);
    mode = 'ok';
    const first = save();
    const second = save();
    await first;
    await expect(second).rejects.toThrow('changed on disk');
    expect(readFileSync(path, 'utf8')).toBe(draft);
    expect(readdirSync(dir)).toEqual(['a file.txt']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reads Git metadata while waiting for the index, then runs status once after the fingerprint', async () => {
  const { GitRepository } = gitModule({ textUtils: { utf8Length: Buffer.byteLength } });
  const index = Promise.withResolvers<string>();
  const calls: string[] = [];
  const repo = new GitRepository(async (_file: string, args: string[]) => {
    if (args.includes('write-tree')) {
      calls.push('index');
      return { code: 0, stdout: await index.promise };
    }
    if (args.includes('symbolic-ref')) {
      calls.push('branch');
      return { code: 0, stdout: 'main\n' };
    }
    if (args.includes('status')) {
      calls.push('status');
      return { code: 0, stdout: '?? draft.txt\0' };
    }
    return { code: 1, stdout: '' };
  }, '/repo');
  const snapshot = repo.snapshot();
  expect(calls).toEqual(['index', 'branch']);
  index.resolve('abc\n');
  expect(await snapshot).toMatchObject({
    branch: 'main', fingerprint: 'tree:abc', changes: [{ path: 'draft.txt' }], upstream: null, unpushed: [],
  });
  expect(calls).toEqual(['index', 'branch', 'status']);
});

it('exposes only native Files & Git workspace and preview commands', () => {
  expect(Object.keys(filesGit.panels)).toEqual(['files-git']);
  expect(filesGit.panels['files-git'].slot).toBe('workspace.right');
  expect(Object.keys(filesGit.commands)).toEqual(['files-git.browser-preview', 'files-git.browser-close']);
});

it('copies prior Files & Git preferences once without replacing new choices or reviving removed values', () => {
  const old = 'compat:imported-multiagent-git';
  const storage: Record<string, unknown> = {
    [old + '/multiagent-git:multiagent-git.bookmarks']: 'saved',
    [old + ':shared:multiagent-git.notes']: 'notes',
    [old + '/multiagent-git:multiagent-git.roots']: 'old',
    [old + '-other:key']: 'unrelated',
    'plug:files-git/files-git:files-git.roots': 'new',
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = value; },
  };
  migratePreferences(storage);
  const bookmarks = 'plug:files-git/files-git:files-git.bookmarks';
  expect(storage[bookmarks]).toBe('saved');
  expect(storage['plug:files-git:shared:files-git.notes']).toBe('notes');
  expect(storage['plug:files-git/files-git:files-git.roots']).toBe('new');
  expect(storage['plug:files-git-other:key']).toBeUndefined();
  delete storage[bookmarks];
  migratePreferences(storage);
  expect(storage[bookmarks]).toBeUndefined();
  expect(storage[old + '/multiagent-git:multiagent-git.bookmarks']).toBe('saved');
});
