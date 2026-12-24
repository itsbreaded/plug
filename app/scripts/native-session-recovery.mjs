import assert from 'node:assert/strict';
import fs from 'node:fs';
import { piProvider } from './pi-provider-fixture.mjs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { verifyIsolation } from '../src/main/isolation.ts';
import { hcCommand, prepareRun, resolveOmpPath, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const harness = process.argv[2];
assert.ok(harness === 'pi' || harness === 'omp', 'usage: node app/scripts/native-session-recovery.mjs pi|omp');
assert.equal(process.platform, 'win32');
const executable = harness === 'pi'
  ? execFileSync('where.exe', ['pi.cmd'], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/)[0]
  : resolveOmpPath();
assert.ok(executable, 'harness launcher not found');

const run = prepareRun({ prefix: `plug-session-${harness}`, runsDir: path.join(os.homedir(), '.cache', 'plug-session-runs') });
const work = path.join(run.workDir, 'native session');
fs.mkdirSync(work, { recursive: true });
const response = 'Fixture reply.';
const { agent, server, messages, sessions } = await piProvider(run, harness, () => response);

function call(...args) {
  const result = hcCommand(args, run.env, { timeout: 10_000 });
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  return result.stdout.trim();
}

const json = (...args) => JSON.parse(call(...args));
function identity(expected) {
  const manifest = verifyIsolation({ appHome: run.appHome, env: run.env });
  assert.equal(manifest.coreId, expected);
  assert.equal(json('server', 'status').core.id, expected);
}

async function waitFor(label, probe) {
  const deadline = Date.now() + 20_000;
  do {
    const result = probe();
    if (result) return result;
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

function transcript() {
  const files = fs.readdirSync(sessions, { recursive: true }).filter(name => name.endsWith('.jsonl'));
  if (files.length !== 1) return;
  const text = fs.readFileSync(path.join(sessions, files[0]), 'utf8');
  if (!text.includes(response)) return;
  const header = text.split('\n', 3).map(line => JSON.parse(line)).find(entry => entry.type === 'session');
  return header && { file: files[0], id: header.id };
}

console.log(`Isolated run: ${run.runDir}`);
let coreId;
try {
  coreId = (await startIsolatedCore(run)).manifest.coreId;
  identity(coreId);
  const args = harness === 'pi'
    ? ['--agent-dir', agent, '--approve', '--offline', '--no-prompt-templates', '--no-themes', '--no-context-files']
    : ['--offline', '--no-judge', '--no-spotlight'];
  const { address } = json('run', '--json', '--bg', '--keep', '--no-parent', '--cwd', work,
    '--', executable, '--session-dir', sessions, '--no-tools', '--no-extensions', '--no-skills',
    '--model', 'plug-fixture/fixture', ...args);
  assert.match(address, /^t[0-9a-z]+$/);
  const current = () => json('get', address);
  const first = 'Original isolated conversation';
  const second = 'Continue isolated conversation';
  await waitFor(`${harness} startup`, () => call('read', address).includes(harness === 'pi' ? 'fixture' : 'native session'))
    .catch(error => { throw new Error(error.message + '\n' + call('read', address), { cause: error }); });
  json('send', address, first);
  const saved = await waitFor('durable fixture conversation', transcript);
  assert.ok(saved.id);
  const { pid, created_ms } = current();
  identity(coreId);
  stopIsolatedCore(run);
  const expected = coreId;
  coreId = undefined;
  coreId = (await startIsolatedCore(run)).manifest.coreId;
  identity(expected);
  await waitFor('replacement process', () => current().pid && current().pid !== pid);
  assert.equal(current().created_ms, created_ms);
  await sleep(1200);
  json('send', address, second);
  const continued = await waitFor('a model request after recovery', () => messages.find(message => message.includes(second)));
  assert.ok(continued.includes(first), 'recovered process opened a different conversation');
  assert.deepEqual(await waitFor('same transcript after recovery', transcript), saved);
  console.log(JSON.stringify({ harness, address, initialAndRecoveredSession: saved.id, passed: true }));
} finally {
  try {
    if (coreId) {
      identity(coreId);
      stopIsolatedCore(run);
    }
  } finally {
    server.close();
  }
}
