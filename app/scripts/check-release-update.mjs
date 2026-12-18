import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const version = process.argv[2];
assert.match(version, /^\d+\.\d+\.\d+$/);

const root = await mkdtemp(join(process.env.RUNNER_TEMP, 'plug-update-'));
const install = join(root, 'installed');
const home = join(root, 'home');
const installer = resolve(`release/Plug-Setup-${version}-x64.exe`);
await promisify(execFile)(installer, ['/S', `/D=${install}`], { timeout: 120_000, windowsHide: true });
const executable = join(install, 'Plug.exe');
const manifest = join(install, 'resources', 'app', 'package.json');
const installed = JSON.parse(await readFile(manifest, 'utf8'));
assert.equal(installed.version, version);
// Simulate a previous installed version on the disposable hosted runner.
await writeFile(manifest, JSON.stringify({ ...installed, version: '0.0.0' }));

const listener = createServer();
await new Promise((resolvePort, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolvePort));
const port = listener.address().port;
await promisify(listener.close.bind(listener))();

async function waitFor(description, timeout, probe) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result) return result;
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

await waitFor('the public GitHub release feed', 60_000, async () => {
  const latest = await fetch('https://api.github.com/repos/itsbreaded/plug/releases/latest');
  const atom = await fetch('https://github.com/itsbreaded/plug/releases.atom');
  return latest.ok && (await latest.json()).tag_name === `v${version}` &&
    atom.ok && (await atom.text()).includes(`/releases/tag/v${version}`);
});

const env = { ...process.env, PLUG_HOME: home, HC_SOCKET: `\\\\.\\pipe\\plug-update-${process.pid}` };
const plug = spawn(executable, [`--remote-debugging-port=${port}`], { env, windowsHide: true, stdio: 'ignore' });
try {
  const logPath = join(home, 'logs', 'plug.log');
  const entries = async () => {
    const contents = await readFile(logPath, 'utf8').catch(() => '');
    return contents.trimEnd().split('\n').filter(Boolean).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  };
  await waitFor('the GitHub release download', 180_000, async () => {
    if (plug.exitCode !== null) throw new Error(`Plug exited with code ${plug.exitCode}`);
    const events = await entries();
    const updater = events.filter(event => event.area === 'app-update');
    if (updater.some(event => event.event === 'failed')) throw new Error(JSON.stringify(updater));
    return updater.some(event => event.event === 'downloaded' && event.version === version);
  });
  assert.equal(JSON.parse(await readFile(manifest, 'utf8')).version, '0.0.0');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(target => target.type === 'page');
  assert.ok(page, 'Plug window was open after downloading the update');
  const websocket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((open, reject) => {
    websocket.addEventListener('open', open, { once: true });
    websocket.addEventListener('error', reject, { once: true });
  });
  try {
    websocket.send(JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression: 'window.plug.windowClose()' },
    }));
    await waitFor('normal exit and installation', 120_000, async () => {
      if (plug.exitCode !== 0) return false;
      const contents = await readFile(manifest, 'utf8').catch(() => '');
      return contents.includes(`"version": "${version}"`);
    });
    const started = async () => (await entries()).filter(event => event.area === 'app' && event.event === 'started');
    const before = (await started()).length;
    const restarted = spawn(executable, { env, windowsHide: true, stdio: 'ignore' });
    try {
      await waitFor('the updated app to reopen with the same home', 30_000, async () =>
        (await started()).length > before);
    } finally {
      restarted.kill();
    }
    console.log(`Plug downloaded and installed ${version} on normal exit.`);
  } finally {
    websocket.close();
  }
} finally {
  if (plug.exitCode === null) plug.kill();
}
