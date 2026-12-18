import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { execFile, spawn } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { checkBundledMods } from './check-bundled-mods.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const version = process.argv[2];
assert.match(version, /^\d+\.\d+\.\d+$/);

const root = await mkdtemp(join(process.env.RUNNER_TEMP, 'plug-update-'));
const install = join(root, 'installed');
// NSIS relaunches through the Windows shell, outside the fixture's process environment.
// This is a new GitHub-hosted VM. Require a fresh, disposable default profile.
assert.ok(!process.env.PLUG_HOME);
const home = join(homedir(), '.config', 'plug');
await mkdir(dirname(home), { recursive: true });
await mkdir(home);
const previousTag = process.env.PLUG_PREVIOUS_TAG;
const previous = previousTag ? previousTag.slice(1) : '0.0.0';
assert.match(previous, /^\d+\.\d+\.\d+$/);
const installerName = `Plug-Setup-${previousTag ? previous : version}-x64.exe`;
const installer = previousTag ? join(root, installerName) : resolve('release', installerName);
if (previousTag) {
  const asset = await fetch(`https://github.com/itsbreaded/plug/releases/download/v${previous}/${installerName}`);
  assert.ok(asset.ok && asset.body, `Could not download Plug ${previous}: HTTP ${asset.status}`);
  await pipeline(asset.body, createWriteStream(installer));
}
await promisify(execFile)(installer, ['/S', `/D=${install}`], { timeout: 120_000, windowsHide: true });
const executable = join(install, 'Plug.exe');
const bundle = join(install, 'resources', 'app');
const manifest = join(bundle, 'package.json');
const installed = JSON.parse(await readFile(manifest, 'utf8'));
assert.equal(installed.version, previousTag ? previous : version);
if (!previousTag) {
  // Seed the first release's smoke test when there is no previous installer.
  await writeFile(manifest, JSON.stringify({ ...installed, version: previous }));
}

// Mark the previous bundle and keep independent mods in a disposable user home.
const oldBundle = join(bundle, 'packages', 'default-bundle');
await appendFile(join(oldBundle, 'layouts', 'default.js'), '\n// previous version fixture\n');
await writeFile(join(oldBundle, 'themes', 'retired-release-fixture.json'), '{"name":"Retired release fixture"}');
const custom = {
  'layouts/release-fixture.js': "export default () => ({ title: 'Release fixture', Component: () => null });",
  'themes/release-fixture.json': '{"name":"Release fixture","background":"#101010"}',
  'mods/release-fixture/mod.json': '{"id":"release-fixture","title":"Release fixture"}',
  'mods/release-fixture/main.js': 'export default {};',
};
for (const [file, contents] of Object.entries(custom)) {
  const target = join(home, file);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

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

const env = { ...process.env, HC_SOCKET: `\\\\.\\pipe\\plug-update-${process.pid}` };
const plug = spawn(executable, [`--remote-debugging-port=${port}`], { env, windowsHide: true, stdio: 'ignore' });
try {
  const logPath = join(home, 'logs', 'plug.log');
  const entries = async () => {
    const contents = await readFile(logPath, 'utf8').catch(() => '');
    return contents.trimEnd().split('\n').filter(Boolean).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  };
  const installMode = await waitFor('an available or downloaded GitHub release', 180_000, async () => {
    if (plug.exitCode !== null) throw new Error(`Plug exited with code ${plug.exitCode}`);
    const events = await entries();
    const updater = events.filter(event => event.area === 'app-update');
    if (updater.some(event => event.event === 'failed')) throw new Error(JSON.stringify(updater));
    if (updater.some(event => event.event === 'available' && event.version === version)) return 'button';
    return updater.some(event => event.event === 'downloaded' && event.version === version) ? 'on-exit' : null;
  });
  assert.equal(JSON.parse(await readFile(manifest, 'utf8')).version, previous);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(target => target.type === 'page');
  assert.ok(page, 'Plug window is open with an update available');
  const websocket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((open, reject) => {
    websocket.addEventListener('open', open, { once: true });
    websocket.addEventListener('error', reject, { once: true });
  });
  try {
    const started = async () => (await entries()).filter(event => event.area === 'app' && event.event === 'started');
    const before = (await started()).length;
    const evaluate = (expression) => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        websocket.removeEventListener('message', onMessage);
        reject(new Error('Timed out evaluating the update action'));
      }, 5000);
      function onMessage(event) {
        const reply = JSON.parse(event.data);
        if (reply.id !== 1) return;
        clearTimeout(timeout);
        websocket.removeEventListener('message', onMessage);
        if (reply.error || reply.result?.exceptionDetails) reject(new Error(JSON.stringify(reply)));
        else resolve(reply.result.result.value);
      }
      websocket.addEventListener('message', onMessage);
      websocket.send(JSON.stringify({
        id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true },
      }));
    });
    if (installMode === 'button') {
      await waitFor('the Search bar update button', 30_000, () => evaluate(
        '!!document.querySelector(".plug-app-update:not(:disabled)")'
      ));
      assert.equal(await evaluate('document.querySelector(".plug-app-update").click(); true'), true);
    } else {
      await evaluate('window.plug.windowClose(); true');
    }
    await waitFor('installation and exit of the previous version', 180_000, async () => {
      if (plug.exitCode !== 0) return false;
      const contents = await readFile(manifest, 'utf8').catch(() => '');
      return contents.includes(`"version": "${version}"`);
    });
    const installerProcess = `Plug-Setup-${version}-x64.exe`;
    await waitFor('the Windows setup process to exit', 60_000, async () => {
      const { stdout } = await promisify(execFile)(
        'tasklist.exe', ['/FI', `IMAGENAME eq ${installerProcess}`, '/FO', 'CSV', '/NH'],
        { windowsHide: true },
      );
      return !stdout.includes(installerProcess);
    });
    await checkBundledMods(bundle);
    for (const [file, contents] of Object.entries(custom)) {
      assert.equal(await readFile(join(home, file), 'utf8'), contents, `User mod changed during update: ${file}`);
    }
    if (installMode === 'button') {
      try {
        await waitFor('Plug to relaunch after clicking the update button', 60_000,
          async () => (await started()).length > before);
      } catch (error) {
        const { stdout } = await promisify(execFile)('tasklist.exe', ['/FI', 'IMAGENAME eq Plug.exe']);
        console.error('Running Plug processes', stdout, 'last events', (await entries()).slice(-5));
        throw error;
      }
      console.log('Restart endpoint', (await started()).at(-1).endpoint);
      console.log(`Plug ${previous} installed ${version} from Search and relaunched with the same home.`);
    } else {
      let lastExit = '';
      let restarted;
      try {
        await waitFor('the updated app to reopen with the same home', 45_000, async () => {
          if ((await started()).length > before) return true;
          if (!restarted?.pid || restarted.exitCode !== null || restarted.signalCode !== null) {
            restarted = spawn(executable, { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
            restarted.on('error', error => { lastExit = error.message; });
            restarted.stderr.on('data', data => { lastExit = data.toString().slice(-2000); });
          }
          return false;
        });
      } catch (error) {
        throw new Error(`${error.message}; exit=${restarted?.exitCode}; stderr=${lastExit}`);
      } finally {
        restarted?.kill();
      }
      console.log(`Plug ${previous} installed ${version} on normal exit and reopened with the same home.`);
    }
  } finally {
    websocket.close();
  }
} finally {
  if (plug.exitCode === null) plug.kill();
}
