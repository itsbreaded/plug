// Isolated run helpers for the Plug Phase 1 foundation.
// Safety: every run uses a fresh app home and dedicated herdr-core pipe/state under
// the system temporary directory. Default and unverified endpoints are refused.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { ownRun, retryInterruptedRuns, trackRunProcess } from './run-cleanup.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');

export const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const runsDir = process.platform === 'win32'
  ? join(os.tmpdir(), 'plug-runs')
  : fs.realpathSync('/tmp');
export const testWindowStatePath = join(os.homedir(), '.cache', 'plug', 'test-window-state.json');
export const fixturesDir = join(appDir, 'fixtures');
export const resultsDir = join(os.homedir(), '.cache', 'plug', 'results');

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function sanitizeBaseEnv() {
  const env = {};
  const drop = /^(HC_|HERDR_|OMP_|PI_|BUN_OPTIONS$|NODE_OPTIONS$|OMPCODE$|CLAUDE|ELECTRON_)/i;
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (drop.test(k)) continue;
    env[k] = v;
  }
  for (const key of ['SystemRoot', 'ComSpec', 'windir']) {
    if (!env[key] && process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function assignEnv(env, key, value) {
  for (const existing of Object.keys(env)) {
    if (existing.toLowerCase() === key.toLowerCase()) delete env[existing];
  }
  env[key] = value;
}

export function makeIsolatedEnv(run) {
  const env = sanitizeBaseEnv();
  assignEnv(env, 'HOME', join(run.runDir, 'home'));
  assignEnv(env, 'USERPROFILE', join(run.runDir, 'home'));
  assignEnv(env, 'APPDATA', join(run.runDir, 'config'));
  assignEnv(env, 'LOCALAPPDATA', join(run.runDir, 'localappdata'));
  assignEnv(env, 'XDG_CONFIG_HOME', join(run.runDir, 'config'));
  assignEnv(env, 'XDG_STATE_HOME', join(run.runDir, 'state'));
  assignEnv(env, 'XDG_DATA_HOME', join(run.runDir, 'data'));
  assignEnv(env, 'XDG_CACHE_HOME', join(run.runDir, 'cache'));
  assignEnv(env, 'XDG_RUNTIME_DIR', join(run.runDir, 'runtime'));
  assignEnv(env, 'HC_SESSION', run.session);
  assignEnv(env, 'HC_SOCKET', run.socketPath);
  assignEnv(env, 'PI_CODING_AGENT_DIR', join(run.runDir, 'omp-agent'));
  assignEnv(env, 'PI_CONFIG_DIR', '.omp');
  assignEnv(env, 'OMP_AUTO_UPDATE', '0');
  assignEnv(env, 'OMP_DISABLE_AUTO_UPDATE', '1');
  return env;
}

export function testSshTarget(run) {
  const target = process.env.PLUG_TEST_SSH_TARGET?.trim();
  if (!target || target.startsWith('-') || /\s/.test(target))
    throw new Error('Set PLUG_TEST_SSH_TARGET to a test SSH host alias');
  // Git's OpenSSH resolves ~/.ssh against HOME. Use a disposable profile
  // with absolute IdentityFile and UserKnownHostsFile paths in the fixture.
  const config = process.env.PLUG_TEST_SSH_CONFIG;
  if (run && config) {
    verifyNoDefaultEndpoint(run);
    const folder = join(run.runDir, 'home', '.ssh');
    fs.mkdirSync(folder, { mode: 0o700 });
    fs.copyFileSync(config, join(folder, 'config'), fs.constants.COPYFILE_EXCL);
  }
  return target;
}

export function resolveOmpPath() {
  const candidates = [
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'omp', 'omp.exe') : '',
    process.env.USERPROFILE ? join(process.env.USERPROFILE, '.local', 'bin', 'omp.exe') : '',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

// Derived test Layouts need their own copy of the default Layout's local modules.
export function deriveLayout(run, id, source) {
  const layouts = join(appDir, 'packages/default-bundle/layouts');
  const target = join(run.appHome, 'layouts', id);
  fs.cpSync(join(layouts, 'default'), target, { recursive: true });
  return (source ?? fs.readFileSync(join(layouts, 'default.js'), 'utf8'))
    .replaceAll('./default/', './' + id + '/');
}

export function prepareRun(options = {}) {
  const prefix = options.prefix || 'plug-app';
  const runId = options.runId || `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  if (!/^plug-[a-z0-9-]+$/i.test(runId)) throw new Error('invalid isolated runId: ' + runId);
  const parent = options.runsDir || runsDir;
  fs.mkdirSync(parent, { recursive: true });
  fs.mkdirSync(resultsDir, { recursive: true });
  const root = fs.realpathSync(parent);
  retryInterruptedRuns(root);
  const runDir = join(root, runId);
  if (fs.existsSync(runDir)) throw new Error('run dir already exists: ' + runDir);
  fs.mkdirSync(runDir, { mode: 0o700 });
  ownRun(runDir, options.keepScreens === true || process.env.PLUG_KEEP_SCREENS === '1', prefix);
  const run = {
    runId,
    runDir,
    session: runId,
    socketPath: process.platform === 'win32' ? `\\\\.\\pipe\\${runId}` : join(runDir, 'hc.sock'),
    appHome: join(runDir, 'app-home'),
  };
  for (const d of ['app-home', 'home', 'config', 'state', 'data', 'runtime', 'cache', 'localappdata', 'work', 'screens', 'omp-agent']) {
    fs.mkdirSync(join(runDir, d), { recursive: true });
  }
  // The Windows shell resolves Desktop even when a native picker starts
  // elsewhere. A missing Desktop raises a modal before the picker opens.
  if (process.platform === 'win32') fs.mkdirSync(join(runDir, 'home', 'Desktop'));
  else fs.chmodSync(join(runDir, 'runtime'), 0o700);
  run.env = makeIsolatedEnv(run);
  run.stateDir = join(run.env.XDG_STATE_HOME, 'herdr-core', run.env.HC_SESSION);
  run.configDir = join(run.env.XDG_CONFIG_HOME, 'herdr-core');
  run.workDir = join(runDir, 'work');
  run.screensDir = join(runDir, 'screens');
  return run;
}

export function hcCommand(args, env, extra = {}) {
  return spawnSync('hc', args, {
    env,
    encoding: 'utf8',
    timeout: extra.timeout || 30000,
    windowsHide: true,
  });
}

export function verifyNoDefaultEndpoint(run) {
  const ownerDefault = process.env.HC_TERMINAL_SOCKET || process.env.HC_SOCKET || '';
  if (ownerDefault && run.socketPath.toLowerCase() === ownerDefault.toLowerCase()) {
    throw new Error('isolated socket equals the default core socket');
  }
  if (/-default\.sock$/i.test(run.socketPath) || /herdr-core/i.test(run.socketPath) || /default/i.test(run.socketPath)) {
    throw new Error('isolated socket looks like a default pipe');
  }
  if (process.platform !== 'win32') {
    const dir = fs.lstatSync(run.runDir);
    if (!dir.isDirectory() || dir.uid !== process.getuid() || dir.mode & 0o077 ||
        fs.realpathSync(run.runDir) !== run.runDir || run.socketPath !== join(run.runDir, 'hc.sock') ||
        run.env.HC_SOCKET !== run.socketPath || run.env.HC_SESSION !== run.runId) throw Error('Invalid isolated Unix endpoint');
  } else if (!/^\\\\\.\\pipe\\plug-[a-z0-9-]+$/i.test(run.socketPath)) {
    throw new Error('isolated socket is not a dedicated plug pipe');
  }
  const home = resolve(os.homedir());
  if (resolve(run.appHome).toLowerCase() === home.toLowerCase()) throw new Error('app home is user home');
  if (!resolve(run.appHome).toLowerCase().startsWith(resolve(run.runDir).toLowerCase() + sep)) {
    throw new Error('app home outside run dir');
  }
  if (!resolve(run.stateDir).toLowerCase().startsWith(resolve(run.runDir).toLowerCase() + sep)) {
    throw new Error('core state dir outside run dir');
  }
  if (!resolve(run.configDir).toLowerCase().startsWith(resolve(run.runDir).toLowerCase() + sep)) {
    throw new Error('core config dir outside run dir');
  }
}

function pkgVersion(name) {
  const file = join(appDir, 'node_modules', ...name.split('/'), 'package.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).version;
}

export function collectVersions() {
  const hcVersion = (hcCommand(['--version'], sanitizeBaseEnv()).stdout || '').trim();
  const electronPath = require('electron');
  return {
    hc: hcVersion,
    electron: pkgVersion('electron'),
    node: process.version,
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    adapters: {
      ghostty: `@wterm/dom ${pkgVersion('@wterm/dom')} + @wterm/ghostty ${pkgVersion('@wterm/ghostty')} (@wterm/core ${pkgVersion('@wterm/core')})`,
    },
    pngjs: pkgVersion('pngjs'),
    electronPath,
  };
}

function verifyFramedHello(pipePath, expectedCoreId) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    let settled = false;
    const socket = net.connect(pipePath);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error('isolated endpoint hello timed out'));
    }, 10000);
    const done = (err, hello) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch {}
      if (err) reject(err);
      else resolve(hello);
    };
    socket.on('connect', () => {
      socket.write(JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'hello', params: { framed: true, generation: 1 } }) + '\n');
    });
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const nl = buf.indexOf(0x0a);
      if (nl < 0) return;
      let reply;
      try { reply = JSON.parse(buf.subarray(0, nl).toString('utf8')); } catch (e) { return done(new Error('bad hello response')); }
      const hello = reply.result;
      if (!hello || hello.framed !== true || !hello.core || hello.core.id !== expectedCoreId) {
        return done(new Error('isolated endpoint hello verification failed'));
      }
      done(null, hello);
    });
    socket.on('error', (e) => done(new Error('isolated hello error: ' + e.message)));
  });
}

export async function startIsolatedCore(run) {
  verifyNoDefaultEndpoint(run);
  if (process.platform !== 'win32' && fs.lstatSync(run.socketPath, { throwIfNoEntry: false })) throw Error('Socket already exists');
  // Missing test dependencies must fail before a disposable server is left running.
  const versions = collectVersions();
  const res = hcCommand(['server', 'start'], run.env);
  if (res.status !== 0) {
    throw new Error('isolated hc server start failed: ' + (res.stderr || res.stdout));
  }
  let status;
  try {
    status = JSON.parse(res.stdout.trim().split('\n').pop());
  } catch {
    throw new Error('bad hc server start output: ' + res.stdout);
  }
  const coreId = status.core && status.core.id;
  trackRunProcess(run, status.pid);
  if (!coreId) throw new Error('no core id from isolated server');
  const coreJsonPath = join(run.stateDir, 'core.json');
  if (!fs.existsSync(coreJsonPath)) throw new Error('isolated state dir not initialized: ' + run.stateDir);
  const coreJson = JSON.parse(fs.readFileSync(coreJsonPath, 'utf8'));
  const jsonId = coreJson.info ? coreJson.info.id : coreJson.id;
  if (jsonId !== coreId) throw new Error('state core.json id mismatch');

  // Real framed hello on the dedicated pipe; verifies core id before any app attaches.
  const hello = await verifyFramedHello(run.socketPath, coreId);
  if (!hello.framed || !hello.core || hello.core.id !== coreId) {
    throw new Error('isolated endpoint hello verification failed');
  }

  const manifest = {
    schema: 'plug-app-isolation-v1',
    runId: run.runId,
    runDir: run.runDir,
    appHome: run.appHome,
    stateDir: run.stateDir,
    configDir: run.configDir,
    workDir: run.workDir,
    socketPath: run.socketPath,
    session: run.session,
    coreId,
    corePid: status.pid,
    coreVersion: status.version,
    createdAt: new Date().toISOString(),
    versions,
  };
  fs.writeFileSync(join(run.appHome, 'isolation.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(
    join(run.runDir, 'isolation-report.json'),
    JSON.stringify(
      {
        ok: true,
        ownerDefaultSocketEnv: process.env.HC_TERMINAL_SOCKET || null,
        socketPath: run.socketPath,
        stateDir: run.stateDir,
        appHome: run.appHome,
        coreId,
        corePid: status.pid,
        coreVersion: status.version,
        checks: {
          distinctFromDefault: run.socketPath !== (process.env.HC_TERMINAL_SOCKET || ''),
          appHomeUnderRunDir: true,
          stateDirUnderRunDir: true,
          helloVerifiedCoreId: coreId,
          coreJsonMatches: true,
        },
        versions,
      },
      null,
      2,
    ),
  );
  return { manifest, status, versions };
}

export function stopIsolatedCore(run) {
  const coreJson = join(run.stateDir, 'core.json');
  if (!fs.existsSync(coreJson)) return { skipped: true };
  const res = hcCommand(['server', 'stop'], run.env);
  let parsed = null;
  try {
    parsed = JSON.parse((res.stdout || '').trim());
  } catch {}
  if (!parsed || parsed.stopped !== true) {
    throw new Error('isolated core stop failed: ' + (res.stderr || res.stdout));
  }
  return parsed;
}

export function freePort() {
  return new Promise((resolveP, reject) => {
    const net = require('node:net');
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolveP(p));
    });
    s.on('error', reject);
  });
}

export async function launchApp(run, options = {}) {
  const electronPath = options.packaged || run.versions?.electronPath || require('electron');
  const cdpPort = await freePort();
  const args = [...(options.packaged ? [] : [options.entry ?? '.']), `--remote-debugging-port=${cdpPort}`, '--mute-audio'];
  const env = { ...run.env, ELECTRON_ENABLE_LOGGING: '1' };
  // Keep the runner and isolated core unchanged when checking desktop dependencies.
  if (options.withoutSystemNode) {
    for (const key of Object.keys(env)) {
      if (key.toUpperCase() !== 'PATH') continue;
      env[key] = env[key].split(delimiter).filter(dir =>
        dir && !fs.existsSync(join(dir, process.platform === 'win32' ? 'node.exe' : 'node'))).join(delimiter);
    }
  }
  if (options.mockKeychain) {
    if (process.platform !== 'darwin' || options.sharedDev || options.discoverUnix || !options.packaged) {
      throw Error('Mock Keychain requires a packaged, isolated Mac test');
    }
    args.push('--use-mock-keychain');
  }
  if (options.discoverUnix) {
    verifyNoDefaultEndpoint(run);
    const endpoint = join(env.XDG_RUNTIME_DIR, 'herdr-core', run.session + '.sock');
    if (process.platform === 'win32' || fs.realpathSync(endpoint) !== run.socketPath) throw Error('Unexpected discovery target');
    delete env.HC_SOCKET;
    env.PLUG_HOME = run.appHome;
  } else if (options.sharedDev) {
    verifyNoDefaultEndpoint(run);
    env.PLUG_HOME = run.appHome;
    env.HC_SOCKET = run.socketPath;
    env.ELECTRON_RENDERER_URL = pathToFileURL(join(appDir, 'out', 'renderer', 'index.html')).href;
    args.push(`--dev-runtime-home=${fs.mkdtempSync(join(run.runDir, 'dev-'))}`);
  } else args.push(`--app-home=${run.appHome}`);
  args.push(`--window-state=${options.windowState || testWindowStatePath}`);
  if (options.testMode !== false) args.push('--plug-test-mode');
  if (options.safeMode) args.push('--safe-mode');
  if (options.noBundledMods) args.push('--no-bundled-mods');
  if (options.userDataDir) args.push(`--user-data-dir=${options.userDataDir}`);
  const child = spawn(electronPath, args, {
    cwd: appDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });
  trackRunProcess(run, child.pid);
  let out = '';
  let err = '';
  const logName = `host-${options.mode || 'live'}-${Date.now()}.log`;
  const logStream = fs.createWriteStream(join(run.runDir, logName));
  child.stdout.on('data', (d) => {
    out += d.toString();
    logStream.write(d);
  });
  child.stderr.on('data', (d) => {
    err += d.toString();
    logStream.write(d);
  });
  const exited = new Promise((resolveExit) => child.on('exit', (code, signal) => resolveExit({ code, signal })));
  let page = null;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`host exited early (${child.exitCode}): ${err.slice(-2000)}`);
    }
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await r.json();
      page = list.find((t) => t.type === 'page' && t.url !== 'about:blank' && t.webSocketDebuggerUrl) || null;
      if (page) break;
    } catch {}
    await sleep(150);
  }
  if (!page) {
    try {
      child.kill();
    } catch {}
    throw new Error('no CDP page target; stderr=' + err.slice(-2000));
  }
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  try {
    if (run.env.PLUG_BACKGROUND_TEST !== '1') await cdp.send('Page.bringToFront').catch(() => {});
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    if (options.testMode === false) {
      await cdp.waitFor("!!document.querySelector('.plug-shell, .plug-recovery')", {label: 'normal renderer'});
    } else await waitForRenderer(cdp, child, () => err);
  } catch (e) {
    try {
      cdp.close();
    } catch {}
    try {
      child.kill();
    } catch {}
    try {
      logStream.end();
    } catch {}
    throw new Error(String((e && e.message) || e) + '; stderr=' + err.slice(-1500) + '; stdout=' + out.slice(-800));
  }
  return {
    child,
    cdp,
    cdpPort,
    exited,
    logStream,
    getOutput: () => ({ out, err }),
    async close() {
      try {
        cdp.close();
      } catch {}
      try {
        if (child.exitCode === null) child.kill();
      } catch {}
      const done = await Promise.race([exited, sleep(3000).then(() => null)]);
      if (done === null && child.exitCode === null) {
        try {
          if (process.platform !== 'win32') child.kill('SIGKILL');
          else spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
        } catch {}
        await Promise.race([exited, sleep(1000)]);
      }
      try {
        logStream.end();
      } catch {}
    },
  };
}

export async function waitForRenderer(cdp, child, getErr, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('host exited before renderer ready: ' + getErr().slice(-2000));
    }
    try {
      const probe = `(window.__plug && typeof window.__plug.getState === 'function' ? (() => { const s = window.__plug.getState(); return { ready: s.ready === true, err: s.fatalError || null, hasPlug: typeof window.plug === 'object', hasTest: typeof window.plugTest === 'object', worldConnected: s.world.connected, layout: s.layout ? { id: s.layout.id, error: s.layout.error, hasComponent: !!s.layout.Component } : null, recovery: !!document.querySelector('.plug-recovery'), rootChildren: document.getElementById('root')?.childElementCount || 0 }; })() : { ready: false, err: null, hasPlug: typeof window.plug === 'object', hasTest: typeof window.plugTest === 'object' })`;
      const r = await cdp.evaluate(probe);
      if (r && r.err) throw new Error('renderer init error: ' + r.err);
      if (r && r.ready) return r;
    } catch (e) {
      if (String(e).includes('renderer init error')) throw e;
    }
    await sleep(100);
  }
  throw new Error('renderer did not become ready');
}

export class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.ws = null;
  }

  connect() {
    return new Promise((resolveP, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolveP());
      ws.addEventListener('error', (e) => reject(new Error('CDP WebSocket error: ' + (e.message || e))));
      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject: rejectP } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rejectP(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      });
      ws.addEventListener('close', () => {
        for (const p of this.pending.values()) p.reject(new Error('CDP closed'));
        this.pending.clear();
      });
    });
  }

  send(method, params = {}) {
    if (this.ws?.readyState !== 1) return Promise.reject(new Error('CDP closed'));
    return new Promise((resolveP, rejectP) => {
      const id = ++this.id;
      this.pending.set(id, { resolve: resolveP, reject: rejectP });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        this.pending.delete(id);
        rejectP(e);
      }
    });
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue,
      userGesture: true,
    });
    if (res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
      throw new Error('evaluate failed: ' + desc);
    }
    return res.result ? res.result.value : undefined;
  }

  async waitFor(expression, { timeoutMs = 5000, intervalMs = 100, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      last = await this.evaluate(expression);
      if (last) return last;
      await sleep(intervalMs);
    }
    throw new Error('timed out waiting for ' + label + '; last=' + JSON.stringify(last));
  }

  async screenshotBytes() {
    const res = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    return Buffer.from(res.data, 'base64');
  }

  async screenshot(file) {
    const buf = await this.screenshotBytes();
    fs.mkdirSync(dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
    return buf;
  }

  async key(key, code, keyCode, opts = {}) {
    const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, ...opts };
    // Let preventDefault on keydown suppress text insertion, as on a physical keyboard.
    const printable = key.length === 1 && !opts.ctrlKey && !opts.altKey && !opts.metaKey && !(opts.modifiers & 7);
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text: printable ? key : '', ...base });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  close() {
    try {
      if (this.ws) this.ws.close();
    } catch {}
  }
}

export function decodePng(buf) {
  return PNG.sync.read(buf);
}

export function countPixels(png, rectCss, predicate, dpr = 1) {
  const x0 = Math.max(0, Math.floor(rectCss.x * dpr));
  const y0 = Math.max(0, Math.floor(rectCss.y * dpr));
  const x1 = Math.min(png.width, Math.ceil((rectCss.x + rectCss.width) * dpr));
  const y1 = Math.min(png.height, Math.ceil((rectCss.y + rectCss.height) * dpr));
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (png.width * y + x) * 4;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      if (predicate(r, g, b)) n++;
    }
  }
  return n;
}

export const isStrongRed = (r, g, b) => r > 150 && g < 110 && b < 110;
export const isStrongGreen = (r, g, b) => g > 150 && r < 110 && b < 110;
export const isScreenshotPixel = (r, g, b) =>
  (r > 220 && g < 60 && b > 220) ||
  (r > 220 && g > 220 && b < 60) ||
  (r < 60 && g > 220 && b > 220);

export function writeReport(name, data) {
  fs.mkdirSync(resultsDir, { recursive: true });
  const file = join(resultsDir, name);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  return file;
}
