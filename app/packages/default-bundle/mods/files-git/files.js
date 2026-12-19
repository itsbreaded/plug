// Runs on the destination under Node. File contents travel only over stdin.
function saveFile(fs, path, expectedSize, expectedHash, draftHash) {
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const text = fs.readFileSync(0);
  if (hash(text) !== draftHash) throw Error('Incomplete file transfer. Your draft was not saved.');
  const temp = path + '.plug-' + crypto.randomUUID();
  let owned = false;
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    owned = true;
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (expectedHash === '-') {
      // Publish without replacing a file created while the draft was open.
      fs.linkSync(temp, path);
      return;
    }
    const info = fs.lstatSync(path);
    if (!info.isFile() || info.nlink !== 1) throw Error('Expected a regular, unlinked file');
    fs.accessSync(path, fs.constants.W_OK);
    fs.chmodSync(temp, info.mode & 0o777);
    if (info.size !== Number(expectedSize) || hash(fs.readFileSync(path)) !== expectedHash)
      throw Error('The file changed on disk. Reload or compare the draft.');
    // Rename publishes the complete file. A concurrent writer can still race this final step.
    const latest = fs.lstatSync(path);
    if (
      latest.dev !== info.dev ||
      latest.ino !== info.ino ||
      latest.ctimeMs !== info.ctimeMs ||
      latest.nlink !== 1
    )
      throw Error('The file changed on disk. Reload or compare the draft.');
    fs.renameSync(temp, path);
    owned = false;
  } finally {
    if (owned) fs.unlinkSync(temp);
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
    saveFile.toString() + ')(fs, ...process.argv.slice(1))';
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
  function watchFolder(folder) {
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
        child = await ctx.host.spawn('node', [
          '-e',
          `
          const watcher=require('node:fs').watch(process.argv[1],{recursive:true},(_,name)=>{
            if(name && name.replaceAll(String.fromCharCode(92),'/').split('/').includes('.git'))return;
            watcher.close();
          });
        `,
          folder,
        ]);
        if (cancelled) cancel();
        for await (const _ of child.output) {
          /* drain diagnostics before exit */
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
