// Runs on the destination under Node. File contents travel only over stdin.
function saveFile(fs, execFileSync, path, expectedSize, expectedHash, draftHash) {
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const text = fs.readFileSync(0);
  if (hash(text) !== draftHash) throw Error('Incomplete file transfer. Your draft was not saved.');
  const conflict = 'The file changed on disk. Reload or compare the draft.';
  // Serialize independent processes as well as views. Never take over a
  // directory left by an interrupted save: it may contain the only original.
  const folder = path + '.plug-save';
  try {
    fs.mkdirSync(folder, 0o700);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw Error('A save is in progress or was interrupted. Check ' + folder + ' before retrying.');
  }
  const draft = folder + '/draft';
  const original = folder + '/original';
  let needsRecovery = false;
  // Some Windows drives lack hard links. File.Move also refuses to replace
  // a concurrent creation. Pass the paths as data, including quotes and spaces.
  function moveOnWindows(from, to) {
    execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference='Stop'; [IO.File]::Move($env:PLUG_SAVE_FROM, $env:PLUG_SAVE_TO)",
    ], { windowsHide: true, env: { ...process.env, PLUG_SAVE_FROM: from, PLUG_SAVE_TO: to } });
  }
  try {
    const fd = fs.openSync(draft, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (expectedHash === '-') {
      fs.linkSync(draft, path);
      return;
    }
    const info = fs.lstatSync(path, { bigint: true });
    if (!info.isFile() || info.nlink !== 1n) throw Error('Expected a regular, unlinked file');
    fs.accessSync(path, fs.constants.W_OK);
    fs.chmodSync(draft, Number(info.mode & 0o777n));
    if (info.size !== BigInt(expectedSize) || hash(fs.readFileSync(path)) !== expectedHash)
      throw Error(conflict);

    // Probe exclusive publication before moving anything out of the way.
    let publish = fs.linkSync;
    try {
      publish(draft, original);
    } catch (error) {
      if (process.platform !== 'win32' || !['ENOTSUP', 'ENOSYS', 'EPERM', 'EINVAL', 'UNKNOWN'].includes(error.code))
        throw error;
      publish = moveOnWindows;
      const probe = folder + '/probe';
      fs.writeFileSync(probe, '', { flag: 'wx' });
      try { publish(probe, original); } finally { fs.rmSync(probe, { force: true }); }
    }

    // A rename over path would silently replace a later edit. Claim the
    // actual entry first, then compare its identity and bytes in private.
    function verifyOriginal() {
      const held = fs.lstatSync(original, { bigint: true });
      if (!held.isFile() || held.nlink !== 1n || held.dev !== info.dev || held.ino !== info.ino ||
          held.mode !== info.mode || held.size !== info.size || hash(fs.readFileSync(original)) !== expectedHash)
        throw Error(conflict);
    }
    // Windows readers can temporarily deny a rename. Retry only the claim,
    // before publication, and still verify the exact entry we obtained.
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(path, original);
        break;
      } catch (error) {
        if (process.platform !== 'win32' || attempt >= 4 || !['EPERM', 'EBUSY'].includes(error.code)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * 2 ** attempt);
      }
    }
    try {
      verifyOriginal();
      publish(draft, path);
    } catch (error) {
      try {
        publish(original, path);
      } catch {
        needsRecovery = true;
        throw Error('Could not restore the file at its original path. Previous file preserved at ' + original);
      }
      throw error;
    }
    // Moving the entry does not invalidate a writer's existing handle.
    // Once published we must not roll back over the now-visible file.
    try {
      verifyOriginal();
    } catch {
      needsRecovery = true;
      throw Error('The draft is on disk, but the original could not be verified. Previous file preserved at ' + original);
    }
  } finally {
    if (!needsRecovery) {
      fs.rmSync(draft, { force: true });
      fs.rmSync(original, { force: true });
      fs.rmdirSync(folder);
    }
  }
}

// Serialize saves per destination across overlapping views. A queued writer must
// compare again after the previous publication, even if its input looked current.
const saving = new Map();
export async function writeText(host, path, text, expected, check = () => {}, on = null) {
  const destination = /^(?:[a-z]:|[\\/]{2})/i.test(path) ? path.replaceAll('\\', '/').toLowerCase() : path;
  const key = JSON.stringify([on, destination]);
  const pending = saving.get(key) ?? Promise.resolve();
  const next = pending
    .catch(() => {})
    .then(() => {
      check();
      return publish(host, path, text, expected, check, on);
    });
  saving.set(key, next);
  try {
    await next;
  } finally {
    if (saving.get(key) === next) saving.delete(key);
  }
}

async function fingerprint(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function publish(host, path, text, expected, check, on) {
  if (typeof text !== 'string' || (expected !== null && typeof expected !== 'string'))
    throw Error('Invalid text save');
  const encoder = new TextEncoder();
  const before = expected === null ? null : encoder.encode(expected);
  const [oldHash, draftHash] = await Promise.all([
    before ? fingerprint(before) : '-', fingerprint(encoder.encode(text)),
  ]);
  const script =
    'const fs=require("node:fs"),crypto=require("node:crypto"); (' +
    saveFile.toString() + ')(fs, require("node:child_process").execFileSync, ...process.argv.slice(1))';
  const args = ['-e', script, '--', path, String(before?.length ?? 0), oldHash, draftHash];
  check();
  const child = on
    ? await host.spawn('hc', ['exec', '--on', on, '--stdin', '--timeout', '120', '--', 'node', ...args])
    : await host.spawn('node', args);
  const result = await pipeText(child, text, check, on ? 120000 : 30000);
  if (result.code !== 0) {
    if (on && result.stderr.includes('spawn_failed'))
      throw Error('Cannot start Node.js on ' + on + '. The draft was not saved.');
    throw Error(result.stderr.match(/^Error: (.+)$/m)?.[1] || result.stderr.trim() || 'Could not save file');
  }
}

export async function pipeText(child, text, check = () => {}, timeout = 30000) {
  const timer = setTimeout(() => child.cancel().catch(() => {}), timeout);
  const drain = (async () => {
    const output = { stdout: '', stderr: '' };
    const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
    for await (const { stream, bytes } of child.output)
      output[stream] += decoders[stream].decode(bytes, { stream: true });
    for (const stream of Object.keys(output)) output[stream] += decoders[stream].decode();
    return output;
  })();
  const bytes = new TextEncoder().encode(text);
  try {
    for (let start = 0; start < bytes.length; start += 65536) {
      check();
      await child.write(bytes.subarray(start, start + 65536));
    }
    check();
    await child.end();
    const [result, output] = await Promise.all([child.completed, drain]);
    return { ...result, ...output };
  } catch (error) {
    await child.cancel().catch(() => {});
    await Promise.allSettled([child.completed, drain]);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Workspace watches stream F (files) or G (Git only). A vault watch still
// completes on its first file change. Bound output even during a large checkout.
const folderWatcher = String.raw`
  const fs = require('node:fs'), path = require('node:path');
  const [, root, mode] = process.argv;
  let pending;
  function signal(kind) {
    if (mode === 'once') {
      if (kind === 'F') process.exit(0);
      return;
    }
    if (!pending) setTimeout(() => {
      process.stdout.write(pending);
      pending = null;
    }, 100);
    if (!pending || kind === 'F') pending = kind;
  }
  function metadata(name) {
    if (!name || /^(HEAD|index|packed-refs|config|refs(?:\/.*)?)$/.test(name)) signal('G');
  }
  const normalize = name => name?.split(path.sep).join('/');
  fs.watch(root, {recursive:true}, (event, name) => {
    const file = normalize(name);
    // Windows also reports a directory change when Git creates index.lock.
    // Keep directory creation/removal and linked worktree pointer edits.
    if (file === '.git' && event === 'change' &&
        fs.statSync(path.join(root, file), {throwIfNoEntry:false})?.isDirectory()) return;
    if (file?.startsWith('.git/')) metadata(file.slice(5));
    else signal('F');
  });
  // A linked worktree keeps its index and HEAD outside the checkout,
  // and shares branch refs with the main repository.
  if (mode === 'workspace' && fs.statSync(path.join(root, '.git'), {throwIfNoEntry:false})?.isFile()) {
    const git = require('node:child_process').execFileSync('git',
      ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
      {cwd:root, encoding:'utf8', windowsHide:true, timeout:5000});
    for (const dir of new Set(git.trimEnd().split(/\r?\n/))) {
      fs.watch(dir, {recursive:true}, (_, name) => metadata(normalize(name)));
    }
  }
`;

// The guest owns cache naming and pruning. Keep its files outside herdr-app.
export async function imageCache(ctx, cx) {
  let result;
  try {
    result = await ctx.host.run('node', ['-e', 'process.stdout.write(require("node:os").tmpdir())']);
  } catch (error) {
    throw Error('This view requires Node.js on PATH. ' + error.message);
  }
  cx.check();
  if (result.code || !result.stdout) throw Error('Cannot locate the local temporary directory');
  const home = result.stdout.replaceAll('\\', '/') + '/plug-files-git-' + crypto.randomUUID();
  const urls = new Map();
  const watchers = new Set();
  function watchFolder(folder, onChange) {
    cx.check();
    let cancelled = false,
      child;
    const cancel = () => {
      cancelled = true;
      child?.cancel().catch(() => {});
    };
    watchers.add(cancel);
    const pending = (async () => {
      try {
        child = await ctx.host.spawn('node', ['-e', folderWatcher, folder, onChange ? 'workspace' : 'once']);
        if (cancelled) cancel();
        for await (const { stream, bytes } of child.output) {
          if (!cancelled && onChange && stream === 'stdout') onChange(bytes.includes('F'.charCodeAt(0)));
        }
        const { code } = await child.completed;
        if (code !== 0 || cancelled) throw Error('Folder watcher stopped');
        return [folder];
      } finally {
        watchers.delete(cancel);
      }
    })();
    pending.cancel = cancel;
    return pending;
  }
  async function run(code, path) {
    cx.check();
    if (!path.startsWith(home + '/') || path.includes('..') || path.includes('\\'))
      throw Error('Unexpected cache path');
    const res = await ctx.host.run('node', [
      '-e',
      'const fs=require("node:fs"),path=process.argv[1];' + code,
      path,
    ]);
    if (res.code) throw Error(res.stderr);
    return res.stdout;
  }
  function release(path) {
    if (urls.has(path)) URL.revokeObjectURL(urls.get(path));
    urls.delete(path);
  }
  cx.cleanup = () => {
    for (const cancel of watchers) cancel();
    for (const path of urls.keys()) release(path);
    ctx.host
      .run('node', [
        '-e',
        `
      const path=require('node:path'),dir=path.resolve(process.argv[1]);
      if(path.dirname(dir)===path.resolve(require('node:os').tmpdir()) && /^plug-files-git-[a-f0-9-]{36}$/.test(path.basename(dir)))
        require('node:fs').rmSync(dir,{recursive:true,force:true});
    `,
        home,
      ])
      .catch(() => {});
  };
  return {
    home,
    urls,
    watchFolder,
    fs: {
      mkdir: (path) => run('fs.mkdirSync(path,{recursive:true})', path),
      exists: async (path) =>
        (await run('process.stdout.write(String(fs.existsSync(path)))', path)) === 'true',
      writeFile: (path, data) => {
        cx.check();
        return ctx.host.writeText(path, data);
      },
      unlink: (path) => {
        release(path);
        return run('fs.unlinkSync(path)', path);
      },
      readFile: async (path) => {
        const data = await run('process.stdout.write(fs.readFileSync(path).toString("base64"))', path);
        cx.check();
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const ext = path.split('.').pop().toLowerCase();
        const mime = { jpg: 'jpeg', svg: 'svg+xml', ico: 'x-icon' }[ext] || ext;
        release(path);
        urls.set(path, URL.createObjectURL(new Blob([bytes], { type: 'image/' + mime })));
        return bytes;
      },
    },
  };
}
