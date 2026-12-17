import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyIsolation } from '../src/main/isolation.ts';
import {
  hcCommand, prepareRun, sleep, startIsolatedCore, stopIsolatedCore,
  verifyNoDefaultEndpoint,
} from './lib-run.mjs';

const script = fileURLToPath(import.meta.url);
const argsToPreserve = ['two words', 'café & echo', '$(echo unexpected)'];

function report(fields, valid = true) {
  const token = process.env.OSC7577_TOKEN;
  assert.ok(token, 'disposable PTY did not supply an OSC 7577 token');
  const body = `pid=${process.pid}:time=${Math.floor(Date.now() / 1000)}:${fields}`;
  const mac = valid ? createHash('sha256').update(`${body}:${token}`).digest('hex') : '0'.repeat(64);
  process.stdout.write(`\x1b]7577;${body}:mac=${mac}\x1b\\`);
}

function register(log, id, valid) {
  const encode = value => Buffer.from(value).toString('base64');
  const argv = [process.execPath, script, '--reporter', log, 'resume', id, ...argsToPreserve];
  report(`argv=${argv.map(encode).join(',')}:cwd=${encode(process.cwd())}`, valid);
}

function reporter(log, mode, id, args) {
  fs.appendFileSync(log, JSON.stringify({ mode, id, cwd: process.cwd(), args, pid: process.pid }) + '\n');
  register(log, id, mode !== 'invalid');
  if (mode === 'replace') {
    register(log, 'replacement', true);
    register(log, 'unauthenticated', false);
  }
  if (mode === 'clear') report('clear=1');
  if (mode === 'exit') {
    process.stdout.write('SESSION_FIXTURE_EXIT\n');
    return;
  }
  process.stdout.write('SESSION_FIXTURE_READY\n');
  setInterval(() => {}, 60_000);
}

async function waitFor(label, predicate) {
  const deadline = Date.now() + 15_000;
  do {
    const result = predicate();
    if (result) return result;
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

async function exercise() {
  assert.equal(process.platform, 'win32', 'this fixture uses Windows core isolation');
  // Windows core enables OSC 7577 only when its state is inside the account profile.
  const run = prepareRun({
    prefix: 'plug-session',
    runsDir: path.join(os.homedir(), '.cache', 'plug-session-runs'),
  });
  const folder = path.join(run.workDir, 'same folder');
  fs.mkdirSync(folder);
  console.log(`Isolated run: ${run.runDir}`);

  function call(...args) {
    const result = hcCommand(args, run.env, { timeout: 10_000 });
    assert.equal(result.status, 0, [args.slice(0, 2).join(' '), result.error?.message, result.stderr, result.stdout].filter(Boolean).join('\n'));
    return result.stdout.trim();
  }

  const json = (...args) => JSON.parse(call(...args));
  const launches = ({ log }) => fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));

  function identity() {
    verifyNoDefaultEndpoint(run);
    const manifest = verifyIsolation({ appHome: run.appHome, env: run.env });
    const status = json('server', 'status');
    assert.equal(status.core?.id, manifest.coreId, 'running endpoint identity disagrees with isolation manifest');
    return manifest.coreId;
  }

  function start(mode, id) {
    const log = path.join(run.workDir, `${id}.jsonl`);
    const result = json('run', '--json', '--bg', '--keep', '--no-parent', '--cwd', folder,
      '--', process.execPath, script, '--reporter', log, mode, id);
    assert.match(result.address, /^t[0-9a-z]+$/);
    return { address: result.address, log, mode, id };
  }

  function terminal({ address }) {
    return json('get', address);
  }

  let running = false;
  try {
    await startIsolatedCore(run);
    running = true;
    const coreId = identity();
    const fixtures = [
      start('set', 'first'), start('replace', 'second'),
      start('clear', 'cleared'), start('invalid', 'invalid'),
      start('exit', 'exited'), start('set', 'killed'),
    ];
    const [first, second, cleared, invalid, exited, killed] = fixtures;
    for (const fixture of fixtures) {
      const marker = fixture === exited ? 'SESSION_FIXTURE_EXIT' : 'SESSION_FIXTURE_READY';
      await waitFor(`${fixture.id} PTY output`, () => call('read', fixture.address).includes(marker));
      assert.equal(launches(fixture).length, 1);
    }
    await waitFor('normal exit', () => terminal(exited).exit_code === 0);
    json('kill', killed.address);
    const original = [terminal(first), terminal(second)];

    identity();
    json('server', 'restart');
    assert.equal(identity(), coreId);
    for (const [index, fixture] of [first, second].entries()) {
      assert.equal(terminal(fixture).pid, original[index].pid, 'surviving restart changed process');
      assert.equal(launches(fixture).length, 1, 'surviving restart relaunched reporter');
    }

    identity();
    stopIsolatedCore(run);
    running = false;
    await startIsolatedCore(run);
    running = true;
    assert.equal(identity(), coreId);

    for (const [index, [fixture, id]] of [[first, 'first'], [second, 'replacement']].entries()) {
      const resumed = await waitFor(`${id} recovery`, () => launches(fixture).find(row => row.mode === 'resume'));
      assert.deepEqual({ id: resumed.id, cwd: resumed.cwd, args: resumed.args }, { id, cwd: folder, args: argsToPreserve });
      assert.notEqual(resumed.pid, launches(fixture)[0].pid);
      const current = terminal(fixture);
      assert.ok(current.pid);
      assert.notEqual(current.pid, original[index].pid);
      assert.equal(current.created_ms, original[index].created_ms);
    }
    for (const fixture of [cleared, invalid]) {
      await waitFor(`${fixture.id} fallback shell`, () => {
        const current = terminal(fixture);
        return current.pid && current.pid !== launches(fixture)[0].pid;
      });
    }
    for (const fixture of [exited, killed]) assert.ok(Number.isInteger(terminal(fixture).exit_code), fixture.id + ' is still live');
    for (const fixture of fixtures) {
      assert.equal(launches(fixture).length, fixture === first || fixture === second ? 2 : 1, fixture.id);
    }
    console.log('Passed: exact recovery, replacement, authentication, clear, exit, kill, and surviving restart.');
  } finally {
    if (running) {
      identity();
      stopIsolatedCore(run);
    }
  }
}

const [mode, ...args] = process.argv.slice(2);
if (mode === '--reporter') reporter(args[0], args[1], args[2], args.slice(3));
else await exercise();
