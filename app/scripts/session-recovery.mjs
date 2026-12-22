import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyIsolation } from '../src/main/isolation.ts';
import { connectSessionPeer } from './session-test-peer.mjs';
import {
  hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore,
  verifyNoDefaultEndpoint,
} from './lib-run.mjs';

const script = fileURLToPath(import.meta.url);
const argsToPreserve = ['two words', 'café & echo', '$(echo unexpected)'];

function report(fields, { valid = true, age = 0 } = {}) {
  const token = process.env.OSC7577_TOKEN;
  assert.ok(token, 'disposable PTY did not supply an OSC 7577 token');
  const body = `pid=${process.pid}:time=${Math.floor(Date.now() / 1000) - age}:${fields}`;
  const mac = valid ? createHash('sha256').update(`${body}:${token}`).digest('hex') : '0'.repeat(64);
  process.stdout.write(`\x1b]7577;${body}:mac=${mac}\x1b\\`);
}

function register(log, id, { executable = process.execPath, cwd = process.cwd(), ...auth } = {}) {
  const encode = value => Buffer.from(value).toString('base64');
  const argv = [executable, script, '--reporter', log, 'resume', id, ...argsToPreserve];
  report(`argv=${argv.map(encode).join(',')}:cwd=${encode(cwd)}`, auth);
}

function reporter(log, mode, id, args) {
  fs.appendFileSync(log, JSON.stringify({ mode, id, cwd: process.cwd(), args, pid: process.pid }) + '\n');
  const destination = mode === 'missing-cwd' ? { cwd: args[0] } : {};
  if (mode === 'missing-executable') destination.executable = args[0];
  register(log, id, { ...destination, valid: mode !== 'invalid' });
  if (mode === 'replace') {
    register(log, 'replacement');
    register(log, 'unauthenticated', { valid: false });
    register(log, 'expired', { age: 120 });
  }
  if (mode === 'clear') report('clear=1');
  if (mode === 'exit') {
    process.stdout.write('SESSION_FIXTURE_EXIT\n');
    return;
  }
  process.stdout.write('SESSION_FIXTURE_READY\n');
  const timer = setInterval(() => {
    const exitRequest = log + '.exit';
    if (!fs.existsSync(exitRequest)) return;
    report('clear=1');
    process.stdout.write('SESSION_FIXTURE_CLEARED\n');
    clearInterval(timer);
  }, 100);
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
  const folder = path.join(run.workDir, 'same folder café & fixture');
  fs.mkdirSync(folder);
  const missingFolder = path.join(run.workDir, 'directory removed after reporting');
  fs.mkdirSync(missingFolder);
  run.env.PLUG_BACKGROUND_TEST = '1';
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  fs.mkdirSync(run.configDir, { recursive: true });
  fs.writeFileSync(path.join(run.configDir, 'config.toml'), `shell = ${JSON.stringify([powershell, '-NoLogo', '-NoProfile'])}\n`);
  console.log(`Isolated run: ${run.runDir}`);

  function call(...args) {
    const result = hcCommand(args, run.env, { timeout: 10_000 });
    assert.equal(result.status, 0, [args.slice(0, 2).join(' '), result.error?.message, result.stderr, result.stdout].filter(Boolean).join('\n'));
    return result.stdout.trim();
  }

  const json = (...args) => JSON.parse(call(...args));
  const launches = ({ log }) => fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));

  function identity(target = run) {
    verifyNoDefaultEndpoint(target);
    const manifest = verifyIsolation({ appHome: target.appHome, env: target.env });
    const response = hcCommand(['server', 'status'], target.env, { timeout: 10_000 });
    assert.equal(response.status, 0, 'cannot verify the running isolated core');
    const status = JSON.parse(response.stdout);
    assert.equal(status.core?.id, manifest.coreId, 'running endpoint identity disagrees with isolation manifest');
    return manifest.coreId;
  }

  function fixtureFor(mode, id) {
    const log = path.join(run.workDir, `${id}.jsonl`);
    return { log, mode, id, argv: [process.execPath, script, '--reporter', log, mode, id] };
  }

  function start(mode, id, ...args) {
    const fixture = fixtureFor(mode, id);
    const result = json('run', '--json', '--bg', '--keep', '--no-parent', '--cwd', folder,
      '--', ...fixture.argv, ...args);
    assert.match(result.address, /^t[0-9a-z]+$/);
    return { ...fixture, address: result.address };
  }

  async function startShellChild() {
    const fixture = fixtureFor('set', 'shell-child');
    const { address } = json('run', '--json', '--bg', '--keep', '--no-parent', '--cwd', folder);
    assert.match(address, /^t[0-9a-z]+$/);
    await waitFor('disposable PowerShell prompt', () => call('read', address).includes('PS '));
    const command = '& ' + fixture.argv.map(arg => "'" + arg.replaceAll("'", "''") + "'").join(' ');
    json('send', address, command);
    return { ...fixture, address };
  }

  async function startSpace(mode, id, machine = null) {
    const fixture = fixtureFor(mode, id);
    const options = { name: id, machine, folder, argv: fixture.argv };
    const created = await host.cdp.evaluate(`window.plug.action('space.new', ${JSON.stringify(options)})`);
    assert.match(created.terminal.address, machine ? /^peer\/t[0-9a-z]+$/ : /^t[0-9a-z]+$/);
    if (machine === null) {
      const space = JSON.stringify(created.spaceId);
      await host.cdp.waitFor(`window.__plug.getState().world.docs.some(doc =>
        doc.machine === null && doc.spaces.some(space => space.id === ${space}))`);
      await host.cdp.evaluate(`window.__plug.kernel.selectSpace(${space})`);
      await host.cdp.waitFor(`window.__plug.kernel.getActiveAddress() === ${JSON.stringify(created.terminal.address)}`);
      await host.cdp.waitFor(`window.plug.getView().then(view => view.activeSpace === ${space})`);
    }
    return { ...fixture, address: created.terminal.address, paneId: created.paneId, tabId: created.tabId, spaceId: created.spaceId };
  }

  async function openPlug() {
    host = await launchApp(run, { windowState: path.join(run.runDir, 'window-state.json') });
    await host.cdp.waitFor('window.__plug.getState().world.connected');
  }

  async function closePlug() {
    if (host) await host.close();
    host = null;
  }

  async function checkRemoteRecovery(localId) {
    const peer = prepareRun({ prefix: 'plug-session-peer', runsDir: path.dirname(run.runDir) });
    const remote = (...args) => {
      const response = hcCommand(args, peer.env, { timeout: 10_000 });
      assert.equal(response.status, 0, response.stderr);
      return response.stdout;
    };
    const localAddresses = () => json('ls').terminals
      .map(item => item.address)
      .filter(address => /^t[0-9a-z]+$/.test(address));
    let peerRunning = false;
    let link;
    try {
      const { manifest } = await startIsolatedCore(peer);
      peerRunning = true;
      assert.notEqual(identity(peer), localId);
      assert.equal(identity(), localId);
      link = connectSessionPeer(run, peer);
      await openPlug();
      const connected = 'window.__plug.getState().world.machines.some(machine => machine.name === "peer" && machine.connected)';
      await host.cdp.waitFor(connected, { label: 'isolated peer connected' });
      const session = await startSpace('set', 'remote-session', 'peer');
      const address = session.address.slice('peer/'.length);
      await waitFor('peer reporter', () => remote('read', address).includes('SESSION_FIXTURE_READY'));
      const before = JSON.parse(remote('get', address));
      const localTerminals = localAddresses();
      link.disconnect();
      await host.cdp.waitFor(`!(${connected})`, { label: 'isolated link disconnected' });
      assert.equal(identity(peer), manifest.coreId);
      assert.equal(JSON.parse(remote('get', address)).pid, before.pid);
      assert.equal(launches(session).length, 1, 'transport loss relaunched the remote session');
      assert.deepEqual(localAddresses(), localTerminals, 'transport loss launched a local substitute');
      link.reconnect();
      await host.cdp.waitFor(connected, { label: 'isolated peer reconnected', timeoutMs: 30000 });
      assert.equal(JSON.parse(remote('get', address)).pid, before.pid);
      link.disconnect();
      await host.cdp.waitFor(`!(${connected})`, { label: 'isolated link disconnected again' });
      assert.equal(identity(peer), manifest.coreId);
      stopIsolatedCore(peer);
      peerRunning = false;
      await startIsolatedCore(peer);
      peerRunning = true;
      assert.equal(identity(peer), manifest.coreId);
      const resumed = await waitFor('isolated peer recovery while offline', () => launches(session).find(item => item.mode === 'resume'));
      assert.equal(resumed.id, session.id);
      assert.equal(JSON.parse(remote('get', address)).created_ms, before.created_ms);
      link.reconnect();
      await host.cdp.waitFor(connected, { label: 'isolated peer reconnected after loss', timeoutMs: 30000 });
      await host.cdp.waitFor(`(() => { const root = window.__plug.getState().world.docs.find(doc => doc.machine === 'peer')?.spaces
        .find(space => space.id === ${JSON.stringify(session.spaceId)})?.tabs
        .find(tab => tab.id === ${JSON.stringify(session.tabId)})?.root;
        return root?.type === 'block' && root.id === ${JSON.stringify(session.paneId)} && root.content.terminal === ${JSON.stringify(address)}; })()`,
      { label: 'original peer pane' });
      assert.equal(launches(session).length, 2);
      assert.deepEqual(localAddresses(), localTerminals);
    } finally {
      // Block reconnects before stopping the peer. Otherwise the still-live
      // local core can start another peer server after teardown.
      link?.disconnect();
      await closePlug();
      if (peerRunning) {
        identity(peer);
        stopIsolatedCore(peer);
      }
    }
  }

  async function checkPlacement(first, second) {
    const [spaces, active] = await host.cdp.evaluate(`(() => {
      const kernel = window.__plug.kernel;
      return [kernel.getState().world.docs.find(doc => doc.machine === null).spaces, kernel.getActiveAddress()];
    })()`);
    const selected = spaces.filter(space => [first.spaceId, second.spaceId].includes(space.id));
    assert.deepEqual(selected.map(space => space.id), [first.spaceId, second.spaceId], 'shared Space order changed');
    for (const [fixture, space] of [[first, selected[0]], [second, selected[1]]]) {
      assert.equal(space.folder, folder);
      const tab = space.tabs.find(tab => tab.id === fixture.tabId);
      assert.deepEqual(tab.root, {
        id: fixture.paneId,
        type: 'block',
        content: { terminal: fixture.address },
        size: { weight: 1 },
      });
    }
    assert.equal(active, second.address, 'recovery changed the active pane');
  }

  function terminal({ address }) {
    return json('get', address);
  }

  let running = false;
  let host = null;
  async function parkAndStart(coreId) {
    assert.equal(identity(), coreId);
    stopIsolatedCore(run);
    running = false;
    await startIsolatedCore(run);
    running = true;
    assert.equal(identity(), coreId);
  }

  try {
    await startIsolatedCore(run);
    running = true;
    const coreId = identity();
    await openPlug();
    const first = await startSpace('set', 'first');
    const second = await startSpace('replace', 'second');
    await checkPlacement(first, second);
    const fixtures = [
      start('clear', 'cleared'), start('invalid', 'invalid'),
      start('exit', 'exited'), start('set', 'killed'),
      start('missing-cwd', 'missing-cwd', missingFolder),
      start('missing-executable', 'missing-executable', path.join(run.workDir, 'nonexistent-launcher.exe')),
    ];
    const [cleared, invalid, exited, killed, noFolder, noExecutable] = fixtures;
    const shellChild = await startShellChild();
    const allFixtures = [first, second, ...fixtures, shellChild];
    for (const fixture of allFixtures) {
      const marker = fixture === exited ? 'SESSION_FIXTURE_EXIT' : 'SESSION_FIXTURE_READY';
      await waitFor(`${fixture.id} PTY output`, () => call('read', fixture.address).includes(marker));
      assert.equal(launches(fixture).length, 1);
    }
    await waitFor('normal exit', () => terminal(exited).exit_code === 0);
    json('kill', killed.address);
    fs.rmdirSync(missingFolder);
    const original = [first, second, shellChild].map(terminal);

    await closePlug();
    await openPlug();
    await checkPlacement(first, second);
    for (const fixture of [first, second]) assert.equal(launches(fixture).length, 1, 'Plug reopen relaunched reporter');

    await closePlug();
    identity();
    json('server', 'restart');
    assert.equal(identity(), coreId);
    for (const [index, fixture] of [first, second, shellChild].entries()) {
      assert.equal(terminal(fixture).pid, original[index].pid, 'surviving restart changed process');
      assert.equal(launches(fixture).length, 1, 'surviving restart relaunched reporter');
    }

    await parkAndStart(coreId);

    const expected = [[first, 'first'], [second, 'replacement'], [shellChild, 'shell-child']];
    for (const [index, [fixture, id]] of expected.entries()) {
      const resumed = await waitFor(`${id} recovery`, () => launches(fixture).find(row => row.mode === 'resume'));
      assert.deepEqual({ id: resumed.id, cwd: resumed.cwd, args: resumed.args }, { id, cwd: folder, args: argsToPreserve });
      assert.notEqual(resumed.pid, launches(fixture)[0].pid);
      const current = terminal(fixture);
      assert.ok(current.pid);
      assert.notEqual(current.pid, original[index].pid);
      assert.equal(current.created_ms, original[index].created_ms);
    }
    for (const fixture of [cleared, invalid, noFolder, noExecutable]) {
      await waitFor(`${fixture.id} fallback shell`, () => {
        const current = terminal(fixture);
        return current.pid && current.pid !== launches(fixture)[0].pid;
      });
    }
    for (const fixture of [exited, killed]) assert.ok(Number.isInteger(terminal(fixture).exit_code), fixture.id + ' is still live');
    await openPlug();
    await checkPlacement(first, second);
    await host.cdp.waitFor(`window.__plug.terminalStates().surfaces[${JSON.stringify(second.address)}]?.attached`);
    for (const fixture of allFixtures) {
      assert.equal(launches(fixture).length, expected.some(([item]) => item === fixture) ? 2 : 1, fixture.id);
    }

    const shellBeforeExit = terminal(shellChild);
    fs.writeFileSync(shellChild.log + '.exit', '');
    await waitFor('shell child clear', () => call('read', shellChild.address).includes('SESSION_FIXTURE_CLEARED'));
    // Run a harmless expression only after the recovered child has returned to our shell.
    json('send', shellChild.address, "Write-Output ('SHELL' + '_AFTER_CLEAR')");
    await waitFor('retained shell accepts a command', () => call('read', shellChild.address).includes('SHELL_AFTER_CLEAR'));
    assert.equal(terminal(shellChild).pid, shellBeforeExit.pid);
    await closePlug();
    await parkAndStart(coreId);
    await waitFor('shell recovery after child exit', () => {
      const current = terminal(shellChild);
      const screen = call('read', shellChild.address);
      return current.pid !== shellBeforeExit.pid && screen.trimEnd().endsWith('>');
    });
    assert.equal(terminal(shellChild).created_ms, shellBeforeExit.created_ms);
    assert.equal(launches(shellChild).length, 2, 'cleared shell child relaunched');
    await checkRemoteRecovery(coreId);
    console.log('Passed: exact recovery, background Space placement, Plug reopen, surviving restart, replacement, authentication, clear, exit, kill, PowerShell child recovery, and separate-core disconnect and loss.');
  } finally {
    await closePlug();
    if (running) {
      identity();
      stopIsolatedCore(run);
    }
  }
}

const [mode, ...args] = process.argv.slice(2);
if (mode === '--reporter') reporter(args[0], args[1], args[2], args.slice(3));
else await exercise();
