import assert from 'node:assert/strict';
import { hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-adopt' });
run.env.PLUG_BACKGROUND_TEST = '1';
const peer = prepareRun({ prefix: 'plug-adopt-peer' });
let host, peerCore;
const core = await startIsolatedCore(run);
try {
  peerCore = await startIsolatedCore(peer);
  assert.notEqual(peerCore.manifest.coreId, core.manifest.coreId);
  const link = connectSessionPeer(run, peer);
  host = await launchApp(run);
  const ev = code => host.cdp.evaluate(code);
  const wait = code => host.cdp.waitFor(code, { label: code, timeoutMs: 10000 });
  await wait('!!window.__plug?.getState().world?.machines.some(m=>m.connected && m.name==="peer")');
  const initialize = () => ev(`window.k=__plug.kernel;window.world=()=>k.getState().world;
    window.panes=n=>n.type==='block'?[n.content.terminal]:n.children.flatMap(panes);
    window.tree=machine=>world().docs.find(doc=>doc.machine===machine)?.spaces.map(s=>[s.id,s.tabs.map(t=>[t.id,panes(t.root)])]); true`);
  await initialize();
  const space = await ev("window.plug.action('space.new',{name:'Visibility',folder:" + JSON.stringify(run.workDir) + "})");
  const parent = space.terminal.address;
  const [[id, [[tab]]]] = await ev('tree(null)');
  const hc = (target, ...args) => {
    const res = hcCommand(args, target.env);
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };
  const launch = (target, ...args) => hc(target, 'run', '--bg', '--no-notify', '--cwd', target.workDir,
    ...args, '--', process.execPath, '-e', 'process.stdin.resume()').address;
  const hidden = launch(run, '--no-parent', '--keep');
  const tabOnly = launch(run, '--no-parent', '--label', 'herdr.tab=' + tab);
  const separate = launch(run, '--no-parent', '--label', 'herdr.space=' + id);
  const child = launch(run, '--parent', parent, '--label', 'herdr.space=' + id, '--label', 'herdr.tab=' + tab);
  const external = launch(peer, '--no-parent', '--label', 'herdr.space=external', '--label', 'herdr.tab=tools');
  const expected = [[id, [[tab,[parent,child]],['adopt:tb:' + separate,[separate]]]]];
  const remote = [['external',[['tools',[external]]]]];
  const matches = (machine, value) => 'JSON.stringify(tree(' + JSON.stringify(machine) + '))===' + JSON.stringify(JSON.stringify(value));
  await wait(matches(null,expected));
  await wait(matches('peer',remote));
  assert.equal(await ev('k.getActiveAddress()'), parent);
  assert.equal(hc(run, 'get', tabOnly).keep, false);
  assert.equal(hc(run, 'get', hidden).state, 'live');
  for (const [target, address] of [[run,child],[run,separate],[peer,external]]) {
    assert.equal(hc(target, 'get', address).keep, true);
  }
  await host.close();
  host = await launchApp(run);
  await wait('window.__plug?.getState().world?.docs?.length===2');
  await initialize();
  await wait(matches(null,expected));
  await wait(matches('peer',remote));
  for (const address of [separate,child]) hc(run,'kill',address);
  await wait(matches(null,[[id,[[tab,[parent]]]]]));
  assert.equal(hc(run,'get',child).state,'finished');
  await wait(matches('peer',remote));
  const address = 'peer/' + external;
  await ev(`k.focusTerminalAddress(${JSON.stringify(address)}); true`);
  await wait(`k.getActiveAddress()===${JSON.stringify(address)}`);
  const selected = await ev('k.getState().view.activeSpace');
  link.disconnect();
  await wait('!world().machines.some(m=>m.name==="peer" && m.connected)');
  assert.equal(await ev('k.getActiveAddress()'), null, 'offline Space must not focus a local terminal');
  assert.equal(await ev('k.getState().view.activeSpace'), selected);
  await wait('document.querySelector(".plug-empty-state h2")?.textContent==="Space unavailable"');
  link.reconnect();
  await host.cdp.waitFor(`k.getActiveAddress()===${JSON.stringify(address)}`, { label: 'original peer pane', timeoutMs: 30000 });
  link.disconnect();
  await wait('!world().machines.some(m=>m.name==="peer" && m.connected)');
  await ev(`window.plug.sendPluginNote('fixture',{event:'done',title:'Local completion',terminalAddress:${JSON.stringify(parent)}})`);
  await wait('!!document.querySelector(".plug-toast-action")');
  assert.equal(await ev('k.getActiveAddress()'), null);
  await ev('document.querySelector(".plug-toast-action").click(); true');
  assert.equal(await ev('k.getActiveAddress()'), parent);
  link.reconnect();
  await host.cdp.waitFor(matches('peer',remote), { label: 'peer returns after explicit selection', timeoutMs: 30000 });
  assert.equal(await ev('k.getActiveAddress()'), parent);
  console.log('Desktop visibility passed',run.runDir);
} finally {
  try { await host?.close(); } finally {
    stopIsolatedCore(run);
    if (peerCore) stopIsolatedCore(peer);
  }
}
