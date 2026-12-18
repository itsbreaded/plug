// Hosted runners only. Patch a disposable installed copy after all ordinary tests.
// The release archive is never modified and contains no feed or privilege overrides.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const { DESKTOP: desktop, ARCHIVE: archive } = process.env;
const linux = process.platform === 'linux';
const bundle = resolve(dirname(desktop), linux ? '.' : '../..');
const app = join(bundle, linux ? 'resources/app' : 'Contents/Resources/app');
const entry = join(app, 'out/main/index.js');
const original = readFileSync(entry, 'utf8');
const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
const file = readFileSync(archive);
const asset = { name: basename(archive), size: file.length, digest: 'sha256:' + createHash('sha256').update(file).digest('hex') };
let downloads = 0;
const server = createServer((req, res) => {
  if (req.url === '/latest') res.end(JSON.stringify({ tag_name: 'v' + version, assets: [asset] }));
  else if (req.url === '/v' + version + '/' + asset.name) {
    downloads++;
    createReadStream(archive).pipe(res);
  } else res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const fixture = original
  .replace('https://api.github.com/repos/itsbreaded/plug/releases/latest', base + '/latest')
  .replace('https://github.com/itsbreaded/plug/releases/download/', base + '/')
  .replace(/const currentVersion = [\w.]+\.getVersion\(\);/, 'const currentVersion = "0.0.0";')
  .replace('/usr/bin/pkexec', '/usr/bin/sudo');
assert.ok(fixture.includes('const currentVersion = "0.0.0"') && fixture.includes(base + '/latest'));
if (linux) execFileSync('sudo', ['tee', entry], { input: fixture, stdio: ['pipe','ignore','inherit'] });
else {
  writeFileSync(entry, fixture);
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--preserve-metadata=entitlements,flags', bundle]);
}
const run = prepareRun({ prefix: 'plug-update' });
const { manifest } = await startIsolatedCore(run);
let host;
const log = join(run.appHome, 'logs', 'plug.log');
try {
  const dir = join(run.env.XDG_RUNTIME_DIR, 'herdr-core');
  mkdirSync(dir, { mode: 0o700 });
  symlinkSync(run.socketPath, join(dir, run.session + '.sock'));
  const custom = join(run.appHome, 'user-fixture.txt');
  writeFileSync(custom, 'preserved');
  host = await launchApp(run, { packaged: desktop, testMode: false, discoverUnix: true });
  const button = 'document.querySelector(".plug-app-update:not(:disabled)")';
  await host.cdp.waitFor('!!' + button, { label: 'startup update notification', timeoutMs: 30000 });
  assert.equal(downloads, 0);
  await host.cdp.evaluate(button + '.click(); true');
  const cli = join(dirname(desktop), 'bin/plug');
  let verified = false;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (host.child.exitCode !== 0) continue;
    const starts = readFileSync(log, 'utf8').split('\n').filter(line => line.includes('"event":"started"'));
    if (starts.length < 2) continue;
    const discovery = join(run.appHome, 'automation-v1.json');
    if (!existsSync(discovery)) continue;
    const info = JSON.parse(readFileSync(discovery, 'utf8'));
    assert.notEqual(info.pid, host.child.pid);
    const result = JSON.parse(execFileSync(cli, ['--app-home', run.appHome, '--json', 'ping'], { env: run.env })).result;
    if (!result.connected) continue;
    assert.equal(JSON.parse(starts.at(-1)).endpoint, join(dir, run.session + '.sock'));
    assert.equal(readFileSync(entry, 'utf8'), original);
    assert.equal(readFileSync(custom, 'utf8'), 'preserved');
    assert.equal(downloads, 1);
    console.log('PASS automatic check, click, verified install and relaunch', version, manifest.coreId);
    // This new process belongs to the disposable profile and has answered on its socket.
    assert.ok(Number.isSafeInteger(info.pid) && info.pid > 1);
    process.kill(info.pid, 'SIGTERM');
    verified = true;
    break;
  }
  assert.ok(verified, 'No verified restart');
} catch (error) {
  console.error(readFileSync(log, 'utf8').split('\n').filter(line => /app-update|started/.test(line)).slice(-12));
  throw error;
} finally {
  server.close();
  await host?.close();
  stopIsolatedCore(run);
}
