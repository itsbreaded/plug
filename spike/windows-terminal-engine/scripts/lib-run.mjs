// Shared runner helpers: isolated app home + dedicated herdr-core endpoint/state,
// Electron launch, CDP control, and screenshot pixel helpers.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, sep } from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';

const require = createRequire(import.meta.url);
const { CoreClient } = require('../src/core-client.cjs');
const { PNG } = require('pngjs');

export const spikeDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const runsDir = join(spikeDir, '.runs');
export const fixturesDir = join(spikeDir, 'fixtures');

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

export function sanitizeBaseEnv() {
  const env = {};
  const drop = /^(HC_|HERDR_|OMP_|PI_|BUN_OPTIONS$|NODE_OPTIONS$|OMPCODE$|CLAUDE|ELECTRON_)/i;
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (drop.test(k)) continue;
    env[k] = v;
  }
  // Ensure essential Windows keys exist with their canonical casing.
  if (!env.SystemRoot && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  if (!env.ComSpec && process.env.ComSpec) env.ComSpec = process.env.ComSpec;
  if (!env.windir && process.env.windir) env.windir = process.env.windir;
  return env;
}

export function makeIsolatedEnv(run) {
  const env = sanitizeBaseEnv();
  const assign = (k, v) => {
    // Replace any existing key case-insensitively.
    for (const existing of Object.keys(env)) {
      if (existing.toLowerCase() === k.toLowerCase()) delete env[existing];
    }
    env[k] = v;
  };
  assign('HOME', join(run.runDir, 'home'));
  assign('USERPROFILE', join(run.runDir, 'home'));
  assign('APPDATA', join(run.runDir, 'config'));
  assign('LOCALAPPDATA', join(run.runDir, 'localappdata'));
  assign('XDG_CONFIG_HOME', join(run.runDir, 'config'));
  assign('XDG_STATE_HOME', join(run.runDir, 'state'));
  assign('XDG_DATA_HOME', join(run.runDir, 'data'));
  assign('XDG_CACHE_HOME', join(run.runDir, 'cache'));
  assign('XDG_RUNTIME_DIR', join(run.runDir, 'runtime'));
  assign('HC_SESSION', run.session);
  assign('HC_SOCKET', run.socketPath);
  // Keep OMP state out of the owner's home too.
  assign('PI_CODING_AGENT_DIR', join(run.runDir, 'omp-agent'));
  assign('PI_CONFIG_DIR', '.omp');
  assign('OMP_AUTO_UPDATE', '0');
  assign('OMP_DISABLE_AUTO_UPDATE', '1');
  assign('OMP_SKIP_SETUP', '1');
  return env;
}

export function prepareRun(options = {}) {
  const runId = options.runId || `plug-spike-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  if (!/^plug-spike-[a-z0-9-]+$/i.test(runId)) throw new Error('invalid isolated runId');
  const parent = options.runsDir || runsDir;
  fs.mkdirSync(parent, { recursive: true });
  const runDir = join(parent, runId);
  if (fs.existsSync(runDir)) throw new Error('run dir already exists: ' + runDir);
  fs.mkdirSync(runDir, { recursive: true });
  const run = { runId, runDir, session: runId, socketPath: `\\\\.\\pipe\\${runId}`, appHome: join(runDir, 'app-home'), hcBin: options.hcBin || process.env.PLUG_SPIKE_HC || 'hc' };
  for (const d of ['app-home', 'home', 'config', 'state', 'data', 'runtime', 'cache', 'localappdata', 'omp-agent', 'work', 'screens']) {
    fs.mkdirSync(join(runDir, d), { recursive: true });
  }
  run.env = makeIsolatedEnv(run);
  run.stateDir = join(run.env.XDG_STATE_HOME, 'herdr-core', run.env.HC_SESSION);
  run.configDir = join(run.env.XDG_CONFIG_HOME, 'herdr-core');
  run.workDir = join(runDir, 'work');
  return run;
}

export function hcCommand(args, env, extra = {}) {
  return spawnSync(extra.hc || process.env.PLUG_SPIKE_HC || 'hc', args, {
    env,
    encoding: 'utf8',
    timeout: extra.timeout || 30000,
    windowsHide: true,
  });
}

export function verifyNoDefaultEndpoint(run) {
  const defaultSock = process.env.HC_TERMINAL_SOCKET || '';
  if (run.socketPath === defaultSock) throw new Error('isolated socket equals the default core socket');
  if (/-default\.sock$/i.test(run.socketPath)) throw new Error('isolated socket looks like a default pipe');
  if (defaultSock && run.socketPath.toLowerCase() === defaultSock.toLowerCase()) throw new Error('socket collision with default');
  const home = resolve(os.homedir());
  if (resolve(run.appHome) === home) throw new Error('app home is user home');
  if (!resolve(run.appHome).startsWith(resolve(run.runDir) + sep)) throw new Error('app home outside run dir');
}

// Read a package version without relying on package exports allowing ./package.json.
function pkgVersion(name) {
  const file = join(spikeDir, 'node_modules', ...name.split('/'), 'package.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).version;
}

export async function startIsolatedCore(run) {
  verifyNoDefaultEndpoint(run);
  const res = hcCommand(['server', 'start'], run.env, { hc: run.hcBin });
  if (res.status !== 0) throw new Error('isolated hc server start failed: ' + (res.stderr || res.stdout));
  let status;
  try { status = JSON.parse(res.stdout.trim().split('\n').pop()); } catch (e) { throw new Error('bad hc server start output: ' + res.stdout); }
  const coreId = status.core && status.core.id;
  if (!coreId) throw new Error('no core id from isolated server');
  const coreJsonPath = join(run.stateDir, 'core.json');
  if (!fs.existsSync(coreJsonPath)) throw new Error('isolated state dir not initialized: ' + run.stateDir);
  const coreJson = JSON.parse(fs.readFileSync(coreJsonPath, 'utf8'));
  const jsonId = coreJson.info ? coreJson.info.id : coreJson.id;
  if (jsonId !== coreId) throw new Error('state core.json id mismatch');
  // Verify endpoint identity by a real hello handshake on the dedicated pipe.
  const client = new CoreClient(run.socketPath, coreId);
  const hello = await client.connect();
  client.close();
  if (!hello.framed || hello.core.id !== coreId) throw new Error('isolated endpoint hello verification failed');
  const hcVersion = (hcCommand(['--version'], run.env, { hc: run.hcBin }).stdout || '').trim();
  const ompPath = resolveOmpPath(process.env);
  const ompVersion = ompPath ? (spawnSync(ompPath, ['--version'], { env: run.env, encoding: 'utf8', windowsHide: true }).stdout || '').trim() : null;
  const electronPath = require('electron');
  const versions = {
    hc: hcVersion,
    omp: ompVersion,
    electron: require('electron/package.json').version,
    node: process.version,
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    adapters: {
      xterm: pkgVersion('@xterm/xterm') + ' + addon-image ' + pkgVersion('@xterm/addon-image'),
      ghostty: '@wterm/dom ' + pkgVersion('@wterm/dom') + ' + @wterm/ghostty ' + pkgVersion('@wterm/ghostty'),
    },
    electronPath,
    ompPath,
  };
  const manifest = {
    schema: 'plug-terminal-spike-isolation-v1',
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
    hcBin: run.hcBin,
    versions,
  };
  fs.writeFileSync(join(run.appHome, 'isolation.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(join(run.runDir, 'isolation-report.json'), JSON.stringify({
    ok: true,
    defaultSocketEnv: process.env.HC_TERMINAL_SOCKET || null,
    socketPath: run.socketPath,
    stateDir: run.stateDir,
    appHome: run.appHome,
    coreId,
    corePid: status.pid,
    coreVersion: status.version,
    hcBin: run.hcBin,
    coreTerminalsAtStart: status.live,
    checks: {
      distinctFromDefault: run.socketPath !== (process.env.HC_TERMINAL_SOCKET || ''),
      appHomeUnderRunDir: true,
      stateDirUnderRunDir: true,
      helloVerifiedCoreId: coreId,
      coreJsonMatches: true,
    },
    versions,
  }, null, 2));
  return { manifest, status, versions };
}

export function stopIsolatedCore(run) {
  if (!fs.existsSync(join(run.stateDir, 'core.json'))) return { skipped: true };
  const res = hcCommand(['server', 'stop'], run.env, { hc: run.hcBin });
  let parsed = null;
  try { parsed = JSON.parse((res.stdout || '').trim()); } catch {}
  if (!parsed || parsed.stopped !== true) throw new Error('isolated core stop failed: ' + (res.stderr || res.stdout));
  return parsed;
}

export function resolveOmpPath(env) {
  const candidates = ['omp'];
  if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, 'omp', 'omp.exe'));
  for (const c of candidates) {
    if (c.includes('\\') && fs.existsSync(c)) return c;
    const r = spawnSync('where', [c], { encoding: 'utf8', env, windowsHide: true });
    if (r.status === 0) return r.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
  }
  return null;
}

export function freePort() {
  return new Promise((resolveP, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolveP(p)); });
    s.on('error', reject);
  });
}

export async function launchHost(run, options = {}) {
  const electronPath = run.versions?.electronPath || require('electron');
  const port = await freePort();
  const cdpPort = await freePort();
  const args = [
    '.',
    `--terminal-engine=${options.engine}`,
    `--app-home=${run.appHome}`,
    `--mode=${options.mode || 'live'}`,
    `--remote-debugging-port=${cdpPort}`,
    `--force-device-scale-factor=${options.scale || 1}`,
  ];
  if (options.fixture) args.push(`--fixture=${options.fixture}`);
  if (options.run) args.push(`--run=${options.run}`);
  if (options.omp) args.push(`--omp=${options.omp}`);
  if (options.workload) args.push(`--workload=${options.workload}`);
  const child = spawn(electronPath, args, {
    cwd: spikeDir,
    env: { ...run.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });
  let out = '', err = '';
  const logStream = fs.createWriteStream(join(run.runDir, `host-${options.engine}-${options.mode || 'live'}.log`));
  child.stdout.on('data', (d) => { out += d.toString(); logStream.write(d); });
  child.stderr.on('data', (d) => { err += d.toString(); logStream.write(d); });
  const exited = new Promise((resolveExit) => child.on('exit', (code, signal) => resolveExit({ code, signal })));
  // Wait for CDP target.
  let targets = null;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`host exited early (${child.exitCode}): ${err.slice(-2000)}`);
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) { targets = page; break; }
    } catch {}
    await sleep(150);
  }
  if (!targets) { try { child.kill(); } catch {} throw new Error('no CDP page target; stderr=' + err.slice(-2000)); }
  const cdp = new Cdp(targets.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  try {
    await cdp.send('Page.bringToFront').catch(() => {});
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    await waitForRenderer(cdp, child, () => err);
  } catch (e) {
    try { cdp.close(); } catch {}
    try { child.kill(); } catch {}
    try { logStream.end(); } catch {}
    throw new Error(String(e && e.message || e) + '; stderr=' + err.slice(-1500) + '; stdout=' + out.slice(-800));
  }
  return { child, cdp, cdpPort, exited, logStream, getOutput: () => ({ out, err }), async close() {
    try { cdp.close(); } catch {}
    try { child.kill(); } catch {}
    await Promise.race([exited, sleep(3000)]);
    try { logStream.end(); } catch {}
  } };
}

export async function waitForRenderer(cdp, child, getErr, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('host exited before renderer ready: ' + getErr().slice(-2000));
    try {
      const r = await cdp.evaluate(`({ has: typeof window.__spike === 'object', err: window.__spikeError || null, diag: document.getElementById('diag')?.textContent || '' })`);
      if (r && r.err) throw new Error('renderer init error: ' + r.err);
      if (r && r.has) return r;
    } catch (e) {
      if (String(e).includes('renderer init error')) throw e;
    }
    await sleep(100);
  }
  throw new Error('renderer did not expose __spike');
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
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      });
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression, { awaitPromise = true, returnByValue = true } = {}) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue, userGesture: true });
    if (res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
      throw new Error('evaluate failed: ' + desc);
    }
    return res.result ? res.result.value : undefined;
  }
  async screenshotBytes() {
    const res = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    return Buffer.from(res.data, 'base64');
  }
  async screenshot(path) {
    const buf = await this.screenshotBytes();
    fs.writeFileSync(path, buf);
    return buf;
  }
  async key(key, code, keyCode, opts = {}) {
    const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, ...opts };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
    if (key.length === 1 && !opts.ctrlKey && !opts.altKey && !opts.metaKey) {
      await this.send('Input.dispatchKeyEvent', { type: 'char', text: key, ...base });
    }
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }
  async pressCtrlV() {
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86, modifiers: 2 });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86, modifiers: 2 });
  }
  close() { try { this.ws && this.ws.close(); } catch {} }
}

// PNG pixel helpers. Coordinates are CSS pixels relative to the viewport; screenshot is scaled by DPR.
export function p95Of(arr) {
  if (!arr || !arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
}

export function decodePng(buf) { return PNG.sync.read(buf); }

export function countPixels(png, rectCss, predicate, dpr = 1) {
  const x0 = Math.max(0, Math.floor(rectCss.x * dpr));
  const y0 = Math.max(0, Math.floor(rectCss.y * dpr));
  const x1 = Math.min(png.width, Math.ceil((rectCss.x + rectCss.width) * dpr));
  const y1 = Math.min(png.height, Math.ceil((rectCss.y + rectCss.height) * dpr));
  let n = 0;
  const samples = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (png.width * y + x) * 4;
      const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
      if (predicate(r, g, b)) {
        n++;
        if (samples.length < 5) samples.push([x, y, r, g, b]);
      }
    }
  }
  return { count: n, samples, area: { x0, y0, x1, y1 } };
}

// Fixture image quadrants: strong red/green with blue 230 (top) or 120 (bottom); excludes
// the default blue cursor (#58a6ff = 88,166,255) and terminal foreground text.
export const isFixtureImagePixel = (r, g, b) => (r > 185 && g < 110) || (g > 185 && r < 110);
export const isStrongRed = (r, g, b) => r > 150 && g < 110 && b < 110;
export const isStrongGreen = (r, g, b) => g > 150 && r < 110 && b < 110;
// Synthetic screenshot blocks: pure magenta/yellow/cyan not used by OMP UI chrome.
export const isScreenshotPixel = (r, g, b) =>
  (r > 220 && g < 60 && b > 220) ||
  (r > 220 && g > 220 && b < 60) ||
  (r < 60 && g > 220 && b > 220);
