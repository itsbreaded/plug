import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const local = prepareRun({ prefix: 'plug-events' });
const peer = prepareRun({ prefix: 'plug-events-peer' });
const dist = join(appDir, 'dist', 'Plug-win32-x64');
const exe = join(dist, 'bin', 'plug.exe');
const options = run => ({ env: run.env, encoding: 'utf8', windowsHide: true });
const args = (run, words) => ['--app-home', run.appHome, '--json', ...words];
function call(run, ...words) {
  const r = spawnSync(exe, args(run, words), { ...options(run), timeout: 15000 });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout).result;
}

let remote, host, owner, watcher, timer;
const core = await startIsolatedCore(local);
try {
  remote = await startIsolatedCore(peer);
  assert.notEqual(core.manifest.coreId, remote.manifest.coreId);
  assert.notEqual(core.manifest.socketPath, remote.manifest.socketPath);
  const link = connectSessionPeer(local, peer);
  const launch = { packaged: join(dist, 'Plug.exe') };
  owner = await launchApp(peer, launch);
  const source = call(peer, 'space', 'create', '--cwd', peer.workDir);
  host = await launchApp(local, launch);
  const connected = "window.__plug.getState().world.machines.some(m => m.name === 'peer' && m.connected)";
  const wait = (code, label) => host.cdp.waitFor(code, { label, timeoutMs: 30000 });
  await wait(connected, 'initial peer connection');
  const filter = ['--machine', 'peer', '--pane', source.paneId];
  watcher = spawn(exe, args(local, ['events', 'subscribe', '--family', 'pane', ...filter]), options(local));
  const lines = createInterface({ input: watcher.stdout })[Symbol.asyncIterator]();
  timer = setTimeout(() => watcher.kill(), 45000);
  const read = async () => {
    const line = await lines.next();
    assert.ok(!line.done, 'Subscription ended before both placements arrived');
    return JSON.parse(line.value);
  };
  const snapshot = await read();
  assert.equal(snapshot.event, 'session.snapshot');
  assert.ok(snapshot.data.panes.some(p => p.machine === 'peer' && p.paneId === source.paneId && p.tabId === source.tabId));
  link.disconnect();
  await wait('!(' + connected + ')', 'peer unavailable');
  const absent = ['events', 'wait', '--pane', source.paneId, '--no-present', '--timeout-ms', '600'];
  assert.equal(call(local, ...absent, '--machine', 'local').present, false);
  const unknown = spawnSync(exe, args(local, absent), { ...options(local), timeout: 5000 });
  assert.equal(unknown.status, 6, unknown.stderr || unknown.stdout);
  assert.equal(JSON.parse(unknown.stdout).error.code, 'timeout');
  const moved = call(peer, 'pane', 'transfer', '--pane', source.paneId, '--destination', 'new_space');
  assert.equal(moved.removedSpaceId, source.spaceId);
  link.reconnect();
  await wait(connected, 'peer reconnect');
  const events = [await read(), await read()];
  assert.ok(snapshot.seq < events[0].seq && events[0].seq < events[1].seq);
  for (const [event, expected] of [['pane.closed', source], ['pane.created', moved]]) {
    const row = events.find(e => e.event === event)?.data;
    assert.equal(row?.spaceId, expected.spaceId, JSON.stringify(events));
    assert.equal(row.tabId, expected.tabId);
    assert.equal(row.paneId, source.paneId);
    assert.equal(row.terminal, 'peer/' + source.terminal);
  }
  assert.equal(call(local, 'pane', 'get', ...filter).spaceId, moved.spaceId);
  assert.equal(call(local, ...absent, '--machine', 'peer', '--tab', source.tabId).present, false);
  console.log('Peer transfer events verified', local.runId);
} finally {
  clearTimeout(timer);
  watcher?.kill();
  await host?.close();
  await owner?.close();
  try {
    stopIsolatedCore(local);
  } finally {
    if (remote) stopIsolatedCore(peer);
  }
}
