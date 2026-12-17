'use strict';
const { app, BrowserWindow, ipcMain, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { CoreClient, KIND } = require('./core-client.cjs');
const { Osc5522Tap, parseMetadata } = require('./osc5522.cjs');

const argv = process.argv.slice(1);
function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}
function hasFlag(name) { return argv.includes(`--${name}`); }

const engine = arg('terminal-engine');
const appHome = arg('app-home');
const mode = arg('mode', 'live');
const fixtureName = arg('fixture', null);
const ompSpec = arg('omp', null);
const workload = arg('workload', 'fixed');
let pastePath = arg('paste-path', 'native'); // native (empty bracketed paste) or osc5522 (diagnostic/remote path)
let savedClipboard = null;

function fail(message) {
  console.error('[spike] isolation refusal:', message);
  try { process.stderr.write(`ISOLATION_REFUSED: ${message}\n`); } catch {}
  app.exit(2);
}

function verifyIsolation() {
  if (!engine || !['xterm', 'ghostty'].includes(engine)) fail('missing/invalid --terminal-engine=xterm|ghostty');
  if (!appHome) fail('missing --app-home');
  if (!app.isPackaged) {
    // no-op; keeps app identity check below
  }
  const home = os.homedir();
  const appResolved = path.resolve(appHome);
  if (appResolved === path.resolve(home)) fail('app home is the user home');
  const manifestPath = path.join(appResolved, 'isolation.json');
  if (!fs.existsSync(manifestPath)) fail(`missing isolation manifest: ${manifestPath}`);
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch (e) { fail('bad isolation manifest: ' + e.message); }
  const sock = process.env.HC_SOCKET || '';
  if (!manifest || manifest.schema !== 'plug-terminal-spike-isolation-v1') fail('manifest schema mismatch');
  if (manifest.appHome !== appResolved) fail('manifest appHome mismatch');
  if (!sock || sock !== manifest.socketPath) fail(`HC_SOCKET mismatch (${sock} != ${manifest.socketPath})`);
  if (!/^\\\\\.\\pipe\\plug-spike-[a-z0-9-]+$/i.test(sock)) fail('socket is not a dedicated plug-spike pipe');
  if (/-default\.sock$/i.test(sock) || sock.includes('herdr-core-')) fail('socket looks like the default core pipe');
  if (!process.env.HC_SESSION || process.env.HC_SESSION !== manifest.session) fail('HC_SESSION mismatch');
  if (!/^plug-spike-/.test(manifest.session)) fail('HC_SESSION is not dedicated');
  const runResolved = path.resolve(manifest.runDir);
  if (!manifest.runDir || !appResolved.startsWith(runResolved + path.sep)) fail('app home is not under run dir');
  if (!manifest.stateDir || !path.resolve(manifest.stateDir).startsWith(runResolved + path.sep)) fail('core state dir is not under run dir');
  if (path.resolve(manifest.configDir).indexOf(runResolved + path.sep) !== 0) fail('core config dir is not under run dir');
  const coreJson = path.join(manifest.stateDir, 'core.json');
  if (!fs.existsSync(coreJson)) fail('isolated core state not initialized');
  try {
    const core = JSON.parse(fs.readFileSync(coreJson, 'utf8'));
    const id = core && (core.info ? core.info.id : core.id);
    if (!id) fail('cannot read isolated core id from core.json');
    if (manifest.coreId && id !== manifest.coreId) fail('core.json id disagrees with manifest coreId');
  } catch (e) { fail('bad core.json: ' + e.message); }
  for (const key of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR']) {
    const v = process.env[key] || process.env[key.toUpperCase()];
    if (key === 'HOME' || key === 'USERPROFILE' || key.startsWith('XDG_')) {
      if (!v || !path.resolve(v).startsWith(runResolved)) fail(`${key} is not inside the isolated run dir`);
    }
  }
  return manifest;
}

let manifest;
try { manifest = verifyIsolation(); } catch (e) { fail(e && e.message ? e.message : String(e)); }

app.setName('plug-terminal-spike');
app.setPath('userData', path.join(appHome, 'electron-user-data'));
app.setPath('sessionData', path.join(appHome, 'electron-session'));
app.setPath('cache', path.join(appHome, 'electron-cache'));
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

const spikeDir = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.map': 'application/json',
};

let window = null;
let core = null;
let terminal = null; // {address, channel, automaticInput}
let tap = new Osc5522Tap();
let focused = false;
let pasteSession = null;
let backlog = { pending: 0, maxPending: 0, bytes: 0, frames: 0, credits: 0 };
let hostClipboard = { text: '', imagePng: null, mime: null };
let logEntries = [];
let startedTerminal = false;
let attachInFlight = false;
let orphanData = new Map();

function log(entry) {
  const item = { t: Date.now(), ...entry };
  logEntries.push(item);
  if (logEntries.length > 5000) logEntries.shift();
}

function sendInputBytes(bytes) {
  if (!terminal || !core) throw new Error('no attached terminal');
  core.sendData(terminal.channel, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes));
}
function sendReplyBytes(bytes) {
  if (!terminal || !core) throw new Error('no attached terminal');
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (terminal.automaticInput) core.sendAutomatic(terminal.channel, buf);
  else core.sendData(terminal.channel, buf);
  log({ event: 'reply', bytes: buf.length, automatic: !!terminal.automaticInput });
  return { automatic: !!terminal.automaticInput, bytes: buf.length };
}

function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }

async function ensureSavedClipboard() {
  if (savedClipboard) return savedClipboard;
  const prevText = await clipboard.readText().catch(() => '');
  let prevPngPath = null;
  try {
    const items = await clipboard.read();
    for (const item of items) {
      if (item.types.includes('image/png')) {
        const blob = await item.getType('image/png');
        const buf = Buffer.from(await blob.arrayBuffer());
        prevPngPath = path.join(manifest.runDir, 'clipboard-previous.png');
        fs.writeFileSync(prevPngPath, buf);
        break;
      }
    }
  } catch {}
  savedClipboard = { prevText: prevText || '', prevPngPath };
  return savedClipboard;
}

function handleOsc52(body) {
  // OSC 52: <targets>;<base64-text>. Handle clipboard 'c' (and empty targets as c).
  const semi = body.indexOf(';');
  if (semi < 0) return;
  const targets = body.slice(0, semi);
  if (targets && !targets.includes('c')) return;
  const payload = body.slice(semi + 1);
  if (payload === '?') return; // clipboard read queries are not served without explicit paste
  let text;
  try { text = Buffer.from(payload, 'base64').toString('utf8'); } catch { return; }
  hostClipboard.text = text;
  log({ event: 'osc52-write', textLength: text.length, bytes: payload.length });
}

function osc5522PasteFrames(text) { return Buffer.from(text, 'utf8'); }

function startPaste() {
  if (!terminal || !core) return { ok: false, reason: 'no terminal' };
  if (!focused) return { ok: false, reason: 'terminal not focused' };
  const hasImage = !!hostClipboard.imagePng;
  const hasText = !!hostClipboard.text;
  if (!hasImage && !hasText) return { ok: false, reason: 'clipboard empty' };
  if (tap.mode && pastePath === 'osc5522') {
    // Explicit user paste: send an OSC 5522 clipboard listing into the focused terminal.
    const mimes = [];
    if (hasImage) mimes.push(hostClipboard.mime || 'image/png');
    if (hasText) mimes.push('text/plain');
    let data = '\x1b]5522;type=read:status=OK\x07';
    for (const m of mimes) data += `\x1b]5522;type=read:status=DATA:mime=${b64(m)}\x07`;
    data += '\x1b]5522;type=read:status=DONE\x07';
    pasteSession = {
      token: Date.now() + Math.random(),
      mimes: new Set(mimes),
      startedAt: Date.now(),
      requests: 0,
      finished: false,
    };
    sendInputBytes(Buffer.from(data, 'utf8'));
    log({ event: 'paste-init', path: 'osc5522', mimes, bytes: data.length });
    return { ok: true, path: 'osc5522', mimes };
  }
  if (hasImage) {
    // Local native clipboard path: an empty bracketed paste tells the app to read its own
    // OS clipboard for an image (OMP #3601). The OS clipboard is populated separately.
    const emptyPaste = '\x1b[200~\x1b[201~';
    sendInputBytes(Buffer.from(emptyPaste, 'utf8'));
    log({ event: 'paste-init', path: 'native-empty-bracketed-paste', bytes: emptyPaste.length });
    return { ok: true, path: 'native-empty-bracketed-paste' };
  }
  // Plain text paste through bracketed paste.
  const paste = `\x1b[200~${hostClipboard.text}\x1b[201~`;
  sendInputBytes(Buffer.from(paste, 'utf8'));
  log({ event: 'paste-init', path: 'bracketed-text', bytes: paste.length });
  return { ok: true, path: 'bracketed-text' };
}

function handleOsc5522(body) {
  log({ event: 'osc5522-request', body: body.slice(0, 160) });
  const { meta } = parseMetadata(body);
  if (meta.get('type') !== 'read') {
    log({ event: 'osc5522-other', type: meta.get('type') || null });
    return;
  }
  if (!pasteSession || !terminal || !focused) {
    log({ event: 'osc5522-ignored', reason: 'no active paste or not focused' });
    return;
  }
  if (Date.now() - pasteSession.startedAt > 15000) {
    pasteSession = null;
    log({ event: 'osc5522-ignored', reason: 'paste session expired' });
    return;
  }
  const encodedMime = meta.get('mime');
  if (!encodedMime) return;
  let mime;
  try { mime = Buffer.from(encodedMime, 'base64').toString('utf8'); } catch { return; }
  if (!pasteSession.mimes.has(mime)) {
    log({ event: 'osc5522-ignored', reason: 'mime not offered', mime });
    return;
  }
  let bytes = null;
  if (mime.startsWith('image/') && hostClipboard.imagePng) bytes = hostClipboard.imagePng;
  else if (mime === 'text/plain' && hostClipboard.text) bytes = Buffer.from(hostClipboard.text, 'utf8');
  if (!bytes) {
    sendInputBytes(Buffer.from('\x1b]5522;type=read:status=ENOENT\x07', 'utf8'));
    return;
  }
  pasteSession.requests++;
  // Only serve now, after the app picked a MIME type from our explicit paste listing.
  const packets = [`\x1b]5522;type=read:status=OK\x07`];
  const chunk = 3072;
  for (let at = 0; at < bytes.length; at += chunk) {
    const slice = bytes.subarray(at, at + chunk).toString('base64');
    packets.push(`\x1b]5522;type=read:status=DATA:mime=${encodedMime};${slice}\x07`);
  }
  packets.push('\x1b]5522;type=read:status=DONE\x07');
  const out = packets.join('');
  sendInputBytes(Buffer.from(out, 'utf8'));
  log({ event: 'osc5522-served', mime, rawBytes: bytes.length, packets: packets.length });
  if (pasteSession.requests >= 1) pasteSession = null;
}

function onCoreStreamData(channel, buf) {
  if (!terminal || channel !== terminal.channel) {
    // A first paint can share the socket read with the attach response, before the
    // response promise continuation sets `terminal`. Buffer it while an attach is in flight.
    if (attachInFlight) {
      const list = orphanData.get(channel) || [];
      list.push(buf);
      orphanData.set(channel, list);
    }
    return;
  }
  processStreamData(channel, buf);
}

function flushOrphan(channel) {
  const list = orphanData.get(channel);
  orphanData.delete(channel);
  if (list) for (const buf of list) processStreamData(channel, buf);
}

function processStreamData(channel, buf) {
  backlog.bytes += buf.length;
  backlog.frames++;
  backlog.pending += buf.length;
  if (backlog.pending > backlog.maxPending) backlog.maxPending = backlog.pending;
  for (const ev of tap.feed(buf)) {
    if (ev.type === 'mode') log({ event: 'mode5522', enabled: ev.enabled });
    else if (ev.type === 'osc5522') handleOsc5522(ev.body);
    else if (ev.type === 'osc52') handleOsc52(ev.body);
  }
  if (window && !window.isDestroyed()) window.webContents.send('spike:core-data', buf);
}

function staticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, 'http://127.0.0.1');
        let rel = decodeURIComponent(url.pathname);
        if (rel === '/') rel = '/src/renderer.html';
        const file = path.resolve(spikeDir, '.' + rel);
        if (!file.startsWith(spikeDir + path.sep) && file !== spikeDir) {
          res.writeHead(403); res.end('forbidden'); return;
        }
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
          res.writeHead(404); res.end('not found: ' + rel); return;
        }
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME[ext] || 'application/octet-stream',
          'cache-control': 'no-store',
          'cross-origin-opener-policy': 'same-origin',
          'cross-origin-embedder-policy': 'require-corp',
        });
        fs.createReadStream(file).pipe(res);
      } catch (e) {
        res.writeHead(500); res.end(String(e));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function setupIpc() {
  ipcMain.handle('spike:info', () => ({
    engine, mode, fixtureName, workload,
    omp: ompSpec,
    runId: manifest.runId,
    appHome, runDir: manifest.runDir,
    socketPath: manifest.socketPath,
    coreId: manifest.coreId,
    versions: manifest.versions || {},
    pastePath,
    isolation: {
      verified: true,
      coreId: manifest.coreId,
      socketPath: manifest.socketPath,
      stateDir: manifest.stateDir,
      appHome,
    },
  }));

  ipcMain.handle('spike:start-terminal', async (_e, opts) => {
    if (startedTerminal) return { ok: false, error: 'terminal already created' };
    startedTerminal = true;
    const name = `plug-spike-${manifest.runId}`.slice(0, 32);
    let argvList;
    let cwd = manifest.workDir;
    if (mode === 'omp') {
      const spec = JSON.parse(Buffer.from(ompSpec, 'base64').toString('utf8'));
      argvList = spec.argv;
      cwd = spec.cwd || cwd;
    } else if (mode === 'live') {
      const script = arg('run', null);
      if (script) argvList = ['cmd.exe', '/d', '/s', '/c', script];
      else argvList = ['cmd.exe', '/d', '/s', '/c', 'echo SPIKE-READY && title plug-spike && cmd.exe /k'];
    } else {
      return { ok: false, error: 'fixture mode has no live terminal' };
    }
    const display = opts.display || {};
    const run = await core.request('terminal.run', {
      argv: argvList,
      cwd,
      name,
      size: { cols: opts.cols, rows: opts.rows },
      display,
      env: (ompSpec && mode === 'omp') ? (JSON.parse(Buffer.from(ompSpec, 'base64').toString('utf8')).env || {}) : {},
      no_parent: true,
      no_notify: true,
      wait: false,
      keep: false,
    }, 30000);
    log({ event: 'terminal-run', address: run.address, name, argv: argvList, cwd });
    const attach = await attachTo(run.address, opts);
    window.webContents.send('spike:terminal-started', { address: run.address, ...attach });
    return { ok: true, address: run.address, ...attach };
  });

  ipcMain.handle('spike:create-terminal', async (_e, opts) => {
    // Used by measurement/replay-with-core: create a terminal that prints a fixture script.
    const name = `plug-spike-${manifest.runId}`.slice(0, 32);
    const run = await core.request('terminal.run', {
      argv: opts.argv,
      cwd: opts.cwd || manifest.workDir,
      name,
      size: { cols: opts.cols, rows: opts.rows },
      display: opts.display || {},
      no_parent: true, no_notify: true, wait: false, keep: false,
    }, 30000);
    log({ event: 'terminal-run', address: run.address, name, argv: opts.argv });
    return { ok: true, address: run.address, terminal: run };
  });

  ipcMain.handle('spike:attach-terminal', async (_e, opts) => {
    return attachTo(opts.address, opts);
  });

  ipcMain.handle('spike:send-input', (_e, bytes) => {
    const buf = Buffer.from(bytes);
    sendInputBytes(buf);
    return { bytes: buf.length };
  });
  ipcMain.handle('spike:send-reply', (_e, bytes) => sendReplyBytes(Buffer.from(bytes)));
  ipcMain.handle('spike:send-resize', async (_e, { cols, rows }) => {
    if (!terminal || !core) return { ok: false };
    core.resize(terminal.channel, cols, rows);
    return { ok: true };
  });
  ipcMain.handle('spike:send-focus', (_e, isFocused) => {
    if (!terminal || !core) return { ok: false };
    core.focus(terminal.channel, !!isFocused);
    return { ok: true };
  });
  ipcMain.handle('spike:send-facts', (_e, facts) => {
    if (!terminal || !core) return { ok: false };
    core.facts(terminal.channel, facts);
    return { ok: true };
  });
  ipcMain.handle('spike:credit', (_e, n) => {
    if (!terminal || !core) return { ok: false };
    backlog.pending = Math.max(0, backlog.pending - n);
    backlog.credits += n;
    core.credit(terminal.channel, n);
    return { ok: true };
  });
  ipcMain.handle('spike:note-focus', (_e, isFocused) => {
    focused = !!isFocused;
    if (terminal && core) core.focus(terminal.channel, focused);
    log({ event: 'focus', focused });
    return { ok: true };
  });
  ipcMain.handle('spike:reattach', async (_e, opts) => {
    if (!terminal) return { ok: false, error: 'no terminal' };
    const address = terminal.address;
    const oldChannel = terminal.channel;
    try { core.sendFrame(oldChannel, KIND.CLOSE, Buffer.alloc(0)); } catch {}
    terminal = null;
    const res = await attachTo(address, opts);
    return { ok: true, address, ...res };
  });
  ipcMain.handle('spike:detach', async () => {
    if (!terminal) return { ok: false };
    try { core.sendFrame(terminal.channel, KIND.CLOSE, Buffer.alloc(0)); } catch {}
    terminal = null;
    return { ok: true };
  });
  ipcMain.handle('spike:paste-clipboard', () => startPaste());
  ipcMain.handle('spike:set-paste-path', (_e, p) => {
    if (p !== 'native' && p !== 'osc5522') throw new Error('paste path must be native or osc5522');
    pastePath = p;
    log({ event: 'paste-path', path: pastePath });
    return { ok: true, path: pastePath };
  });
  ipcMain.handle('spike:set-os-clipboard-image-file', async (_e, file) => {
    // Electron 45 clipboard is async/W3C-style (ClipboardItem). Save and restore the
    // user's clipboard around the synthetic test image.
    await ensureSavedClipboard();
    const bytes = fs.readFileSync(file);
    const item = new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) });
    await clipboard.write([item]);
    log({ event: 'os-clipboard-image', file, bytes: bytes.length });
    return { ok: true, saved: { hadText: savedClipboard.prevText.length > 0, hadImage: !!savedClipboard.prevPngPath } };
  });
  ipcMain.handle('spike:set-os-clipboard-text', async (_e, text) => {
    await ensureSavedClipboard();
    await clipboard.writeText(String(text ?? ''));
    log({ event: 'os-clipboard-text', textLength: String(text ?? '').length });
    return { ok: true };
  });
  ipcMain.handle('spike:restore-os-clipboard', async () => {
    if (!savedClipboard) return { ok: false };
    try {
      if (savedClipboard.prevPngPath) {
        const bytes = fs.readFileSync(savedClipboard.prevPngPath);
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
      } else if (savedClipboard.prevText) {
        await clipboard.writeText(savedClipboard.prevText);
      } else {
        clipboard.clear();
      }
      log({ event: 'os-clipboard-restored' });
    } catch (e) { log({ event: 'os-clipboard-restore-failed', message: String(e) }); }
    savedClipboard = null;
    return { ok: true };
  });
  ipcMain.handle('spike:set-clipboard-image-file', (_e, file) => {
    const bytes = fs.readFileSync(file);
    if (bytes[0] !== 0x89 || bytes[1] !== 0x50) throw new Error('not a PNG: ' + file);
    hostClipboard.imagePng = bytes;
    hostClipboard.mime = 'image/png';
    log({ event: 'clipboard-image', file, bytes: bytes.length });
    return { ok: true, bytes: bytes.length, mime: 'image/png' };
  });
  ipcMain.handle('spike:set-clipboard-text', (_e, text) => {
    hostClipboard.text = String(text ?? '');
    log({ event: 'clipboard-text', bytes: hostClipboard.text.length });
    return { ok: true };
  });
  ipcMain.handle('spike:clipboard-summary', () => ({
    hasImage: !!hostClipboard.imagePng,
    imageBytes: hostClipboard.imagePng ? hostClipboard.imagePng.length : 0,
    mime: hostClipboard.mime,
    textLength: hostClipboard.text.length,
    mode5522: tap.mode,
    focused,
  }));
  ipcMain.handle('spike:log', (_e, entry) => {
    log(entry || {});
    return { ok: true };
  });
}

async function attachTo(address, opts) {
  const display = opts.display || {};
  attachInFlight = true;
  let attach;
  try {
    attach = await core.request('terminal.attach', {
      terminal: address,
      cols: opts.cols,
      rows: opts.rows,
      display,
      history: opts.history || 0,
      observe: false,
      resize_notifications: false,
      resumed: false,
    }, 30000);
  } finally {
    attachInFlight = false;
  }
  terminal = {
    address,
    channel: attach.channel,
    automaticInput: !!attach.automatic_input,
    resizeNotifications: !!attach.resize_notifications,
    identity: attach.terminal && attach.terminal.identity,
    state: attach.terminal && attach.terminal.state,
  };
  log({ event: 'terminal-attach', address, channel: attach.channel, automatic_input: attach.automatic_input, identity: attach.terminal && attach.terminal.identity });
  flushOrphan(attach.channel);
  return {
    channel: attach.channel,
    automaticInput: !!attach.automatic_input,
    resizeNotifications: !!attach.resize_notifications,
    identity: attach.terminal ? attach.terminal.identity : null,
    cols: attach.terminal ? attach.terminal.cols : opts.cols,
    rows: attach.terminal ? attach.terminal.rows : opts.rows,
  };
}

async function initCore() {
  core = new CoreClient(manifest.socketPath, manifest.coreId);
  core.on('stream-data', (channel, buf) => onCoreStreamData(channel, buf));
  core.on('stream-close', (channel, reason) => {
    log({ event: 'stream-close', channel, reason });
    if (window && !window.isDestroyed()) window.webContents.send('spike:core-close', { channel, reason });
  });
  core.on('stream-resize', (channel, info) => {
    if (window && !window.isDestroyed()) window.webContents.send('spike:core-resize', info);
  });
  core.on('size-control', (channel, info) => {
    if (window && !window.isDestroyed()) window.webContents.send('spike:core-size-control', info);
  });
  core.on('error', (e) => log({ event: 'core-error', message: String(e && e.message || e) }));
  const hello = await core.connect();
  if (!hello || !hello.core || hello.core.id !== manifest.coreId) {
    throw new Error('hello core id verification failed');
  }
  log({ event: 'core-hello', coreId: hello.core.id, version: hello.version, generation: hello.generation });
  return hello;
}

// Global control for test scripts: read metrics and logs via CDP -> window.__spike exposes these too.
ipcMain.handle('spike:metrics', () => ({
  backlog: { ...backlog },
  memory: process.memoryUsage(),
  appMetrics: app.getAppMetrics().map((m) => ({
    pid: m.pid, type: m.type, creationTime: m.creationTime,
    workingSetSize: m.memory.workingSetSize, peakWorkingSetSize: m.memory.peakWorkingSetSize,
    privateBytes: m.memory.privateBytes,
  })),
  terminal,
  logCount: logEntries.length,
}));
ipcMain.handle('spike:logs', () => logEntries.slice());
  ipcMain.handle('spike:write-clipboard-image', async (_e, file) => {
    const bytes = fs.readFileSync(file);
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
    return { ok: true, bytes: bytes.length };
  });

async function createWindow(port) {
  window = new BrowserWindow({
    width: 1180, height: 860, useContentSize: true, show: true,
    backgroundColor: '#0b0f14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      webSecurity: true,
    },
  });
  window.on('page-title-updated', (e) => e.preventDefault());
  const params = new URLSearchParams({ engine, mode, fixture: fixtureName || '', workload });
  await window.loadURL(`http://127.0.0.1:${port}/?${params.toString()}`);
  window.on('closed', () => { window = null; });
}

app.whenReady().then(async () => {
  try {
    setupIpc();
    // Provide metrics/logs to preload via generic invoke? preload lacks these; page uses window.__spike from renderer via ipc? Expose through extra handlers below.
    const server = await staticServer();
    const port = server.address().port;
    if (mode !== 'fixture') {
      await initCore();
    }
    await createWindow(port);
    console.log(`[spike] ready engine=${engine} mode=${mode} port=${port} coreId=${manifest.coreId}`);
  } catch (e) {
    console.error('[spike] fatal:', e && e.stack || e);
    app.exit(1);
  }
});

app.on('window-all-closed', () => {
  try { core && core.close(); } catch {}
  app.quit();
});
