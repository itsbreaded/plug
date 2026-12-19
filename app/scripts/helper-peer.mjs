import assert from 'node:assert/strict';
import { hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-child-owner' });
const peer = prepareRun({ prefix: 'plug-child-peer' });
const fixture = String.raw`process.stdin.setRawMode(true);
process.stdout.write('\x1b]7501;state=working:app=codex\x07fixture-ready');
process.stdin.resume()`;
const replacement = prepareRun({ prefix: 'plug-replaced' });
let host, remote, replacementCore;
const hc = (...args) => {
  const r = hcCommand(args, peer.env);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
await startIsolatedCore(run);
try {
  remote = await startIsolatedCore(peer);
  const link = connectSessionPeer(run, peer);
  host = await launchApp(run);
  const ev = code => host.cdp.evaluate(code);
  const wait = code => host.cdp.waitFor(code, { label: code, timeoutMs: 12000 });
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev(`window.k=__plug.kernel; window.q=s=>document.querySelector(s);
    window.world=()=>k.getState().world;window.machine=()=>world().machines.find(m=>m.name==='peer');true`);
  await wait('machine()?.connected');
  assert.notEqual(await ev('world().coreId'), remote.manifest.coreId);
  const space = await ev("window.plug.action('space.new',"+JSON.stringify({
    machine:'peer', name:'Review', folder:peer.workDir, argv:[process.execPath,'-e',fixture],
  })+")");
  const parent = space.terminal.address;
  assert.match(parent, /^peer\//);
  const id = hc('run','--bg','--no-notify','--name','review','--parent',parent.slice(5),
    '--cwd',peer.workDir,'--',process.execPath,'-e',fixture).address;
  const address = 'peer/' + id;
  const original = hc('get', id);
  const open = async () => {
    await wait(`!!q('[data-helper="${address}"]')`);
    await ev(`q('[data-helper="${address}"]').click()`);
    await wait("!!q('.plug-helper-peek .terminal-surface')?.textContent.includes('fixture-ready')");
  };
  await open();
  await ev(`window.target={address:'${address}',coreId:world().coreId,peerId:machine().raw.id,
    created_ms:world().terminals.find(t=>t.address==='${address}').created_ms};true`);
  link.disconnect();
  await wait('!machine()?.connected');
  await wait("!q('.plug-helper-peek')");
  await assert.rejects(ev("window.plug.action('terminal.kill',target)"), /Refresh the terminal selection/);
  assert.equal(hc('get',id).pid,original.pid);
  link.reconnect();
  await wait('machine()?.connected');
  await open();
  await ev("q('[data-helper-place=tab]').click()");
  await wait(`k.getActiveAddress()==='${address}' && !!q('[data-helper-park="${address}"]')`);
  await ev(`q('[data-helper-park="${address}"]').click()`);
  await wait(`k.getActiveAddress()==='${parent}'`);
  assert.equal(hc('get',id).pid,original.pid);
  await assert.rejects(ev("window.plug.action('terminal.kill',{...target,peerId:'replaced'})"), /Refresh the terminal selection/);
  assert.equal(hc('get',id).pid,original.pid);
  const result = await ev("window.plug.action('terminal.kill',target)");
  assert.deepEqual(result.killed,[address]);
  await wait(`!q('[data-helper="${address}"]')`);
  assert.equal(hc('get',parent.slice(5)).state,'live');

  // Reuse both the alias and terminal addresses on a different real core.
  // Match the new birth time too, so only the old peer identity can reject it.
  replacementCore = await startIsolatedCore(replacement);
  assert.notEqual(replacementCore.manifest.coreId, remote.manifest.coreId);
  const removed = hcCommand(['machine', 'rm', 'peer'], run.env);
  assert.equal(removed.status, 0, removed.stderr);
  await wait('!machine()');
  connectSessionPeer(run, replacement);
  await wait(`machine()?.connected && machine().raw.id==='${replacementCore.manifest.coreId}'`);
  const next = await ev("window.plug.action('space.new'," + JSON.stringify({
    machine: 'peer', name: 'Replacement', folder: replacement.workDir, argv: [process.execPath, '-e', fixture],
  }) + ")");
  assert.equal(next.terminal.address, parent);
  const child = hcCommand(['run', '--bg', '--no-notify', '--name', 'replacement', '--parent', parent.slice(5),
    '--cwd', replacement.workDir, '--', process.execPath, '-e', fixture], replacement.env);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(JSON.parse(child.stdout).address, id);
  await open();
  await assert.rejects(ev(`window.plug.action('terminal.kill',{...target,
    created_ms:world().terminals.find(t=>t.address===target.address).created_ms})`), /Refresh the terminal selection/);
  assert.equal(JSON.parse(hcCommand(['get', id], replacement.env).stdout).state, 'live');
  assert.equal(hc('get', parent.slice(5)).state, 'live');
  console.log('Peer helper reconnect and replacement passed', run.runDir);
} finally {
  try { await host?.close(); } finally {
    stopIsolatedCore(run);
    if (remote) stopIsolatedCore(peer);
    if (replacementCore) stopIsolatedCore(replacement);
  }
}
