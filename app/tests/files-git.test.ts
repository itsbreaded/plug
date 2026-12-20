import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, symlinkSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeText } from '../packages/default-bundle/mods/files-git/files.js';
import filesGit, { migratePreferences } from '../packages/default-bundle/mods/files-git/main.js';
import { feedback, reference } from '../packages/default-bundle/mods/files-git/feedback.js';
import { readImports } from '../packages/default-bundle/mods/files-git/views/files-git/exploration.js';
import gitModule from '../packages/default-bundle/mods/files-git/views/files-git/git.js';
import diffData from '../packages/default-bundle/mods/files-git/views/files-git/diff-data.js';
import diffLoad from '../packages/default-bundle/mods/files-git/views/files-git/diff-load.js';

it('offers HTML preview only on existing HTML endpoints, including renamed and reversed comparisons', () => {
  const data = diffData({});
  const { htmlSides } = diffLoad({
    diffData: data, actions: {}, paths: {}, fileAccess: {}, imagePreview: {}, imageFormat: {},
    markdown: {}, panelSettings: {}, textUtils: {},
  });
  const context = { snapshot: { head: 'abc' } };
  const file = { path: 'report.HTM', status: 'M' };
  const request = { context, file, group: 'changes' };
  expect(htmlSides(request)).toEqual(['Base', 'Target']);
  expect(htmlSides({ ...request, file: { ...file, status: 'D' } })).toEqual(['Base']);
  expect(htmlSides({ ...request, file: { ...file, status: 'A' } })).toEqual(['Target']);
  expect(htmlSides({ ...request, group: 'conflicts' })).toEqual([]);
  expect(htmlSides({ ...request, group: 'staged', context: {} })).toEqual(['Target']);
  const renamed = { context, comparison: { base: null, target: 'abc' },
    file: { oldPath: 'dir/original.html', path: 'report.txt', status: 'R' } };
  expect(htmlSides(renamed)).toEqual(['Base']);
  expect(data.previewSide(renamed, true)).toEqual({ path: 'dir/original.html', revision: null });
  expect(htmlSides({ ...request, group: 'commit', commit: { sha: 'abc' } })).toEqual(['Target']);
});

it('refuses an incomplete save or unavailable peer runtime without publishing partial data', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plug-save-'));
  const path = join(dir, 'a file.txt');
  const original = 'original text';
  const draft = 'new draft'.repeat(18000);
  writeFileSync(path, original);
  const host = saveHost(original, draft);
  host.mode = 'short';
  const save = () => writeText(host, path, draft, original, () => {}, 'peer');
  try {
    await expect(save()).rejects.toThrow('Incomplete file transfer');
    host.mode = 'missing';
    await expect(save()).rejects.toThrow('Cannot start Node.js on peer');
    expect(readFileSync(path, 'utf8')).toBe(original);
    host.mode = 'ok';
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

function saveHost(original: string, draft: string, prelude = '') {
  return {
    mode: 'ok',
    async spawn(file: string, args: string[]) {
      expect(file).toBe('hc');
      expect(args.slice(0, 4)).toEqual(['exec', '--on', 'peer', '--stdin']);
      expect(args.join(' ')).not.toContain(original);
      expect(args.join(' ')).not.toContain(draft);
      const mode = this.mode;
      const chunks: Buffer[] = [];
      const output: { stream: string; bytes: Buffer }[] = [];
      const completed = Promise.withResolvers<{ code: number }>();
      return {
        write(chunk: Uint8Array) { chunks.push(Buffer.from(chunk)); },
        end() {
          const input = Buffer.concat(chunks);
          const command = args.slice(args.indexOf('node') + 1);
          command[1] = prelude + command[1];
          const result = mode === 'missing' ? { status: 1, stderr: Buffer.from('{"error":{"kind":"spawn_failed"}}') }
            : spawnSync(process.execPath, command, {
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
}

// Keep the real filesystem and destination program. Interpose only at the
// contested syscall, so these checks don't depend on scheduling or I/O speed.
function saveFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'plug-save-'));
  const path = join(dir, "a file 'with' spaces.txt");
  const original = 'text before saving';
  const draft = 'the draft to publish';
  writeFileSync(path, original);
  const save = (prelude = '', expected: string | null = original) => {
    const host = saveHost(original, draft, prelude);
    return writeText(host, path, draft, expected, () => {}, 'peer');
  };
  const read = (file = path) => readFileSync(file, 'utf8');
  const clean = () => rmSync(dir, { recursive: true, force: true });
  return { path, original, draft, read, save, clean };
}

const interceptClaim = (before: string, after = '') => `{
  const io = require('node:fs'), rename = io.renameSync, file = process.argv[1];
  io.renameSync = (from, to) => {
    if (from !== file) return rename(from, to);
    ${before}
    rename(from, to);
    ${after}
  };
}`;

it('restores a replacement and rolls back failed publication without discarding a draft', async () => {
  const { path, original, draft, read, save, clean } = saveFixture();
  try {
    await expect(save(interceptClaim(`
      io.writeFileSync(file + '.swap', 'replacement');
      rename(file + '.swap', file);
    `))).rejects.toThrow('changed on disk');
    expect(read()).toBe('replacement');
    writeFileSync(path, original);
    await expect(save(`{
      const io = require('node:fs'), link = io.linkSync;
      io.linkSync = (source, target) => {
        if (target === process.argv[1] && source.endsWith('/draft')) throw Error('publish failed');
        link(source, target);
      };
    }`)).rejects.toThrow('publish failed');
    expect(read()).toBe(original);
    await save();
    expect(read()).toBe(draft);
    await expect(save('', null)).rejects.toThrow();
    expect(read()).toBe(draft);
  } finally { clean(); }
});

it.runIf(process.platform === 'win32')('retries a transient sharing failure and verifies the delayed claim', async () => {
  const { draft, read, save, clean } = saveFixture();
  const busy = (edit = '') => interceptClaim(`
    io.renameSync = rename;
    ${edit}
    throw Object.assign(Error('busy'), { code: 'EPERM' });
  `);
  try {
    await save(busy());
    expect(read()).toBe(draft);
    await expect(save(busy("io.writeFileSync(file, 'late');"), draft))
      .rejects.toThrow('changed on disk');
    expect(read()).toBe('late');
  } finally { clean(); }
});

it('never overwrites a new occupant, even during rollback', async () => {
  const { path, read, save, clean, draft } = saveFixture();
  try {
    await expect(save(interceptClaim("io.writeFileSync(file, 'changed')", "io.writeFileSync(file, 'new owner')")))
      .rejects.toThrow('Previous file preserved at');
    expect(read()).toBe('new owner');
    expect(read(join(path + '.plug-save', 'original'))).toBe('changed');
    expect(read(join(path + '.plug-save', 'draft'))).toBe(draft);
  } finally { clean(); }
});

it('preserves a late write through an open handle while publishing the draft', async () => {
  const { path, draft, read, save, clean } = saveFixture();
  try {
    await expect(save(`{
      const io = require('node:fs'), link = io.linkSync, file = process.argv[1];
      const fd = io.openSync(file, 'r+');
      io.linkSync = (source, target) => {
        if (target === file) {
          io.writeSync(fd, 'late');
          io.closeSync(fd);
        }
        link(source, target);
      };
    }`)).rejects.toThrow('Previous file preserved at');
    expect(read()).toBe(draft);
    expect(read(join(path + '.plug-save', 'original'))).toBe('late before saving');
  } finally { clean(); }
});

it('retains both files across interruption and refuses to reuse the recovery directory', async () => {
  const { path, original, draft, read, save, clean } = saveFixture();
  try {
    await expect(save(interceptClaim('', 'process.exit(23);'))).rejects.toThrow();
    await expect(save('', null)).rejects.toThrow('interrupted');
    expect(read(join(path + '.plug-save', 'original'))).toBe(original);
    expect(read(join(path + '.plug-save', 'draft'))).toBe(draft);
  } finally { clean(); }
});

it.runIf(process.platform === 'win32')('uses exclusive Windows moves when hard links are unavailable', async () => {
  const { path, draft, read, save, clean } = saveFixture();
  const noLinks = "require('node:fs').linkSync = () => { throw Object.assign(Error('no links'), { code: 'ENOTSUP' }); };";
  try {
    await save(noLinks);
    expect(read()).toBe(draft);
    await expect(save(noLinks + interceptClaim('', "io.writeFileSync(file, 'another writer')"), draft))
      .rejects.toThrow('Previous file preserved at');
    expect(read()).toBe('another writer');
    expect(read(join(path + '.plug-save', 'original'))).toBe(draft);
  } finally { clean(); }
}, 15000);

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

it('keeps worktree commands out of the Files & Git palette', () => {
  expect(filesGit.panels.markdownFolders.slot).toBe('settings.plugin');
  expect(filesGit.panels['files-git'].slot).toBe('workspace.right');
  const ids = ['toggle', 'focus', 'expand', 'detach', 'dock', 'settings', 'refresh', 'browser-preview', 'browser-close']
    .map(action => 'files-git.' + action);
  expect(Object.keys(filesGit.commands)).toEqual([...ids, 'worktree.prepare', 'worktree.list',
    'worktree.resolve', 'worktree.create', 'worktree.open', 'worktree.remove']);
  expect(filesGit.palette.map(({ command }) => command)).toEqual(ids);
});

it('copies prior Files & Git preferences once without replacing new choices or reviving removed values', () => {
  const old = 'compat:imported-multiagent-git';
  const storage: Record<string, unknown> = {
    [old + '/multiagent-git:multiagent-git.bookmarks']: 'saved',
    [old + ':shared:multiagent-git.notes']: 'notes',
    [old + '/multiagent-git:shared:multiagent-git.notes']: 'view notes',
    [old + '/multiagent-git:multiagent-git.roots']: 'old',
    [old + '-other:key']: 'unrelated',
    'plug:files-git/files-git:files-git.roots': 'new',
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = value; },
  };
  migratePreferences(storage);
  const bookmarks = 'plug:files-git/files-git:files-git.bookmarks';
  expect(storage[bookmarks]).toBe('saved');
  expect(storage['plug:files-git:shared:files-git.notes']).toBeUndefined();
  expect(storage['plug:files-git/files-git:shared:files-git.notes']).toBeUndefined();
  expect(storage[old + ':shared:multiagent-git.notes']).toBe('notes');
  expect(storage[old + '/multiagent-git:shared:multiagent-git.notes']).toBe('view notes');
  expect(storage['plug:files-git/files-git:files-git.roots']).toBe('new');
  expect(storage['plug:files-git-other:key']).toBeUndefined();
  delete storage[bookmarks];
  migratePreferences(storage);
  expect(storage[bookmarks]).toBeUndefined();
  expect(storage[old + '/multiagent-git:multiagent-git.bookmarks']).toBe('saved');
});

it('searches literal Git text and decodes NUL-delimited paths, line numbers and UTF-16 columns', async () => {
  const { GitRepository } = gitModule({ textUtils: { utf8Length: Buffer.byteLength } });
  const repo = new GitRepository(async (_file: string, args: string[]) => {
    expect(args.slice(-3)).toEqual(['-e', '-[a]', '--']);
    return { code: 0, stdout: ['a:b\nc.ts', '42', '6', '\u{1F30E} -[A]\nother.ts', '7', '1', '-[a]\n'].join('\0') };
  }, '/repo');
  expect(await repo.searchText('-[a]', 1)).toEqual([
    { path: 'a:b\nc.ts', lineNumber: 42, column: 4, snippet: '\u{1F30E} -[A]' },
  ]);
  const empty = new GitRepository(async () => ({ code: 1, stdout: '' }), '/repo');
  expect(await empty.searchText('missing', 10)).toEqual([]);
  const failed = new GitRepository(async () => ({ code: 128, stderr: 'offline' }), '/repo');
  await expect(failed.searchText('missing', 10)).rejects.toThrow('offline');
});

it('reads only bounded regular imports inside the working directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plug-imports-'));
  try {
    const cwd = join(dir, 'workspace');
    mkdirSync(cwd);
    writeFileSync(join(cwd, 'valid.ts'), 'export const x = 1;');
    writeFileSync(join(dir, 'outside.ts'), 'excluded');
    writeFileSync(join(cwd, 'large.ts'), 'x'.repeat(131073));
    symlinkSync(dir, join(cwd, 'linked'), 'junction');
    const result = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify((' + readImports + ')()))'], {
      cwd, encoding: 'utf8', windowsHide: true,
      input: JSON.stringify([['missing.ts', 'valid.ts'], ['../outside.ts'], ['linked/outside.ts'], ['large.ts']]),
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([['valid.ts', 'export const x = 1;']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('never submits feedback, rejects replaced terminals and excludes column-one selection endpoints', async () => {
  const terminal = { address: 'a', state: 'live', created_ms: 10 };
  let bracketed = false;
  const sent: string[] = [], copied: string[] = [], errors: string[] = [];
  const actions = feedback({
    notify: (_title: string, body: string) => errors.push(body),
    api: {
      getActiveAddress: () => 'a',
      getState: () => ({ world: { coreId: 'test', connected: true, terminals: [terminal] } }),
      bridge: {
        acceptsBracketedPaste: () => bracketed,
        writeClipboardText: (text: string) => { copied.push(text); return { ok: true }; },
        sendInput: (_address: string, bytes: Uint8Array) => { sent.push(new TextDecoder().decode(bytes)); return { ok: true }; },
      },
    },
  });
  const range = { startLineNumber: 3, endLineNumber: 6, endColumn: 1 };
  const message = reference('src/a.ts', range, 'one\ntwo\nthree\n');
  expect(message).toBe('src/a.ts:3-5\none\ntwo\nthree\n');
  const target = actions.target();
  expect(await actions.deliver(message, undefined)).toBe(true);
  expect(copied).toEqual([message]);
  await actions.deliver(message, target);
  expect(sent[0]).toBe('src/a.ts:3-5\\none\\ntwo\\nthree\\n');
  bracketed = true;
  await actions.deliver('a\x1b[201~\rb', target);
  expect(sent[1]).toBe('\x1b[200~a[201~\nb\x1b[201~');
  terminal.created_ms++;
  expect(await actions.deliver('stale', target)).toBe(false);
  expect(sent).toHaveLength(2);
  expect(errors[0]).toMatch(/replaced/);
});
