import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { appDir, sleep, launchApp, prepareRun, startIsolatedCore, testSshTarget, stopIsolatedCore } from './lib-run.mjs';

import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-links' });
// Reattach at the same dimensions. A different test can leave a narrower
// shared window state, which clips alternate-screen rows before first paint.
const windowState = join(run.runDir, 'window.json');
writeFileSync(windowState, JSON.stringify({ x: 100, y: 100, width: 1200, height: 760, maximized: false }));
const remote = process.argv.includes('--remote');
const peer = process.argv.includes('--peer') ? prepareRun({ prefix: 'plug-link-peer' }) : null;
assert.ok(!remote || !peer, 'Choose --peer or --remote');
const connected = "k.getState().world.machines.some(m=>m.name==='peer' && m.connected)";
let link, peerCore, connectRemote;
const SSH_TARGET = remote ? testSshTarget(run) : null;
const session = 'plug-links-' + randomUUID().slice(0, 12);
const ssh = (command) =>
  execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', SSH_TARGET, command], {
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
  }).trim();
const hc = `HC_SESSION=${session} ~/.local/bin/hc`;
const socket = `/herdr-core/${session}.sock`;
let host,
  core,
  started = false;
try {
  core = await startIsolatedCore(run);
  if (peer) {
    peerCore = await startIsolatedCore(peer);
    assert.notEqual(peerCore.manifest.coreId, core.manifest.coreId);
    link = connectSessionPeer(run, peer);
  }
  // Keep browser and clipboard handoffs inside the disposable Electron process.
  const entry = join(run.runDir, 'capture.cjs');
  const wire = join(run.runDir, 'fixture.bin');
  writeFileSync(entry, `
    const { clipboard } = require('electron');
    let writes = 0;
    clipboard.readText = () => 'fixture-' + writes;
    for (const method of ['write', 'writeText', 'clear']) clipboard[method] = () => { writes++; };
    require('electron').shell.openExternal = async url => console.log('OPENED', url);
    require('electron').app.on('web-contents-created', (_, contents) => {
      const send = contents.send.bind(contents);
      contents.send = (channel, ...args) => {
        if (channel === 'plug:stream-data') {
          require('node:fs').appendFileSync(${JSON.stringify(wire)}, args[0].data);
        }
        return send(channel, ...args);
      };
    });
    require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
  `);
  const plugin = join(run.appHome, 'mods', 'fixture-links');
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, 'mod.json'), JSON.stringify({ id: 'fixture-links' }));
  writeFileSync(join(plugin, 'main.js'), `export default {
    linkHandlers: [{ id:'docs', pattern:/^https:[/][/]example[.]org[/]/, command:'follow' }],
    commands: { follow: {
      title:'Follow', automation:{description:'Fixture',target:'pane',effects:[],input:{type:'object'},output:{type:'null'}},
      run({args,placement}) {
        (window.linkClicks ??= []).push([args.url, placement.address, placement.machine]);
        return null;
      }
    } }
  }`);
  host = await launchApp(run, { entry, windowState });
  const ev = (expr) => host.cdp.evaluate(expr);
  const wait = (expr, label) =>
    host.cdp.waitFor(expr, { label, timeoutMs: remote || peer ? 30000 : 10000, intervalMs: 25 });
  const initialize = async () => {
    await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")', 'shell');
    await ev('window.plugTest.setWindowSize(1200,760)');
    await ev(`window.k=window.__plug.kernel; window.ctx=()=>k.getActiveContext();
      window.active=()=>k.manager.records.get(ctx().address)?.surface;
      true`);
  };
  await initialize();
  if (peer) await wait(connected, 'peer connected');
  if (remote) {
    const status = JSON.parse(ssh(`${hc} server status --json`));
    assert.equal(status.live, 0);
    assert.ok(ssh(`grep -F '${socket}' /proc/net/unix`).endsWith(socket));
    started = true;
    console.log('SSH session', session, status.core.id);
    connectRemote = async () => {
      const machine = await ev(
        `window.plug.action('machine.add',{name:'test-remote',target: ${JSON.stringify(SSH_TARGET)},session:'${session}'})`,
      );
      assert.equal(machine.session, session);
      await wait(
        `k.getState().world.machines.some(m=>m.name==='test-remote' && m.session==='${session}' && m.connected && m.raw.id==='${status.core.id}')`,
        'SSH machine',
      );
    };
    await connectRemote();
  }
  const plain = 'http://localhost:8080/docs?q=1#here';
  const label = 'https://example.org/path?a=b&c=d';
  const wrapped = 'https://example.org/' + 'x'.repeat(150) + '?end=1';
  const screen = process.argv.includes('--primary') ? '' : '\\x1b[?1049h';
  const fixture = String.raw`
    process.stdin.setRawMode(true);
    process.stdout.write('ready');
    process.stdin.resume();
    process.stdin.once('data', () => {
      process.stdout.write('${screen}\x1b[?1003h\x1b[?1006h\x1b[H' +
        'See (${plain}).\r\n\x1b]8;;${label}\x07Docs\x1b]8;;\x07\r\nfile:///tmp/test\r\n${wrapped}');
    });
  `;
  const options = { name: 'Links', folder: remote ? '/tmp' : peer?.workDir ?? run.workDir,
    machine: remote ? 'test-remote' : peer ? 'peer' : undefined, argv: [remote ? '/usr/bin/node' : 'node', '-e', fixture] };
  await ev(`window.plug.action('space.new',${JSON.stringify(options)})`);
  await wait("ctx()?.address && active()?.element.textContent.includes('ready')", 'ready');
  await ev('window.plug.sendInput(ctx().address,[112])');
  await wait("ctx()?.address && active()?.element.textContent.includes('file:///tmp/test')", 'fixture');
  if (peer) assert.ok(await ev("ctx().address.startsWith('peer/')"));
  if (remote) assert.ok(await ev("ctx().address.startsWith('test-remote/')"));
  await sleep(350);
  await ev("window.inputs=[]; active().onHumanInput(bytes=>inputs.push(String.fromCharCode(...bytes))); true");
  const regions = await ev(`(() => {
    const surface = active();
    const viewport = surface.readText(ctx().address, {area:'viewport'});
    const at = (row, col) => k.manager.viewportLink(ctx().address, row, col);
    return { stamp: viewport.contentRevision, cols: surface.core.getCols(),
      plain: at(0,9), label: at(1,2), file: at(2,2), wrapped: at(4,2) };
  })()`);
  assert.equal(regions.plain.contentRevision, regions.stamp);
  assert.deepEqual(regions.plain.regions, [{ row: 0, startCol: 5, endCol: 4 + plain.length }]);
  assert.deepEqual(regions.label.regions, []);
  assert.equal(regions.label.url, label);
  assert.equal(regions.plain.url, plain);
  assert.equal(regions.file.url, null);
  assert.equal(regions.wrapped.url, wrapped);
  assert.deepEqual(regions.file.regions, []);
  const expected = [];
  for (let i=0; i<wrapped.length; i+=regions.cols) {
    expected.push({ row: 3 + i/regions.cols, startCol: 0, endCol: Math.min(wrapped.length-i, regions.cols)-1 });
  }
  assert.deepEqual(regions.wrapped.regions, expected);
  const activate = (row, col) => ev(`(() => {
    const { machine, spaceEntry, tabEntry, pane, address } = ctx();
    const target = {machine, spaceId:spaceEntry.space.id, tabId:tabEntry.tab.id, paneId:pane.id, terminal:address};
    return k.automation({method:'pane.link.activate', target, params:{viewportRow:${row},col:${col}}}, new AbortController().signal);
  })()`);
  assert.deepEqual(await activate(0,9), { url: plain, handled: false });
  assert.deepEqual(await activate(1,2), { url: label, handled: true });
  assert.deepEqual(await activate(2,2), { url: null, handled: false });
  assert.deepEqual(await activate(4,2), { url: wrapped, handled: true });
  const { address, machine } = await ev('({address:ctx().address,machine:ctx().machine})');
  const expectedCalls = [[label,address,machine], [wrapped,address,machine]];
  assert.deepEqual(await ev('window.linkClicks'), expectedCalls);
  const click = async (row, modifiers=2, drag=false, whilePressed) => {
    const { x, y } = await ev(`(()=>{
      const s=active(), rect=s.element.querySelectorAll('.term-row')[${row}].getBoundingClientRect();
      return {x:rect.left+s.getCellSize()[0]*(${row}===0?9:2), y:rect.top+rect.height/2};
    })()`);
    const send = (type, dx=0) => host.cdp.send('Input.dispatchMouseEvent',
      {type, x:x+dx, y, button:'left', buttons:type==='mouseReleased'?0:1, clickCount:1, modifiers});
    await send('mousePressed');
    if (whilePressed) await whilePressed();
    if (drag) await send('mouseMoved', 30);
    await send('mouseReleased',drag?30:0);
  };
  const opened = () => [...host.getOutput().out.matchAll(/OPENED (\S+)/g)].map(m=>m[1]);
  await click(0);
  await click(1);
  await click(4);
  await sleep(200);
  assert.deepEqual(opened(),[plain,label,wrapped]);
  assert.deepEqual(await ev('inputs'),[]);
  assert.deepEqual(await ev('window.linkClicks'), expectedCalls);
  await click(0,2,true);
  await click(2);
  await ev('inputs.length=0');
  await click(0,0);
  await sleep(200);
  assert.equal(await ev('inputs.length'),2);
  assert.equal(await ev("window.plug.openTerminalLink('file:///tmp/test')"),false);
  assert.deepEqual(opened(),[plain,label,wrapped]);
  const selected = await ev(`(async () => {
    const {machine, spaceEntry, tabEntry, pane, address} = ctx();
    const target = {machine, spaceId:spaceEntry.space.id, tabId:tabEntry.tab.id, paneId:pane.id, terminal:address};
    const before = await window.plugTest.readClipboard();
    const focused = document.activeElement;
    if (!await k.manager.selectAll(address)) throw Error('selection failed');
    const read = () => k.automation({method:'pane.selection.read', params:{}, target}, new AbortController().signal);
    const selection = await read();
    const query = (method, params) => k.automation({method, params, target}, new AbortController().signal);
    const {contentRevision} = await query('pane.read', {});
    const result = await query('pane.copy_search', {cursor:{row:0,col:0}, direction:'backward',
      query:'Docs', contentRevision});
    if (result.total !== 1) throw Error('missing retained label');
    const {start, end} = result.matches[result.current];
    const move = await query('pane.copy_motion', {cursor:start, contentRevision, motion:'next_word_end'});
    if (move.cursor.row !== end.row || move.cursor.col !== end.col) throw Error('word end mismatch');
    const after = await window.plugTest.readClipboard();
    const same = (await read()).text === selection.text;
    k.manager.clearSelection(address);
    return {same, available:selection.available, includes:selection.text.includes('Docs'),
      focus:focused === document.activeElement, clipboard:before.text === after.text};
  })()`);
  assert.deepEqual(selected, {same:true, available:true, includes:true, focus:true, clipboard:true});
  // Capture the actual stream before the renderer parses it. A visible label
  // alone cannot tell us whether the destination was supplied by core.
  assert.ok(readFileSync(wire).includes(label), 'live OSC 8 destination');
  const missing = [];
  const phases = ['reattach', 'restart'];
  if (peer || remote) phases.push('reconnect');
  for (const phase of phases) {
    const offset = readFileSync(wire).length;
    if (phase === 'reattach') {
      assert.equal(await ev('k.manager.freshReattach(ctx().address)'), true);
    } else if (phase === 'reconnect' && remote) {
      const address = await ev('ctx().address');
      await ev("window.plug.action('machine.remove',{name:'test-remote'})");
      await wait("!k.getState().world.machines.some(m=>m.name==='test-remote')", 'SSH removed');
      await connectRemote();
      await wait(`k.getState().world.terminals.some(t=>t.address===${JSON.stringify(address)})`, 'SSH terminal');
      await ev(`k.focusTerminalAddress(${JSON.stringify(address)})`);
    } else if (phase === 'reconnect') {
      link.disconnect();
      await wait('!(' + connected + ')', 'peer disconnected');
      link.reconnect();
      await wait(connected, 'peer reconnected');
    } else {
      await host.close();
      host = await launchApp(run, { entry, windowState });
      await initialize();
    }
    // Retained text can predate the new channel. Wait for replay to be
    // consumed before testing links at the displayed cell coordinates.
    await wait(`(() => {
      const record = k.manager.records.get(ctx()?.address);
      return record?.attached && record.paintedStream === record.streamMeta &&
        active()?.element.textContent.includes('file:///tmp/test');
    })()`, phase);
    await ev('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    const frame = readFileSync(wire).subarray(offset);
    assert.ok(frame.includes('Docs'), phase + ' replayed label');
    const hasTarget = frame.includes(label);
    const hasWrap = frame.includes(wrapped);
    const negotiated = await ev('k.manager.records.get(ctx().address).streamMeta?.sizeControl');
    if (negotiated) assert.ok(hasWrap, phase + ' negotiated replay must retain soft wraps');
    if (!hasWrap) assert.ok(frame.toString().replaceAll('\r\n', '').includes(wrapped),
      phase + ' URL text survived across a hard break');
    const before = opened().length;
    await click(0);
    await click(1);
    await click(4);
    await sleep(200);
    const expected = [plain];
    if (hasTarget) expected.push(label);
    if (hasWrap) expected.push(wrapped);
    assert.deepEqual(opened().slice(before), expected, phase);
    if (!hasTarget) missing.push(phase + ' OSC 8 target');
    if (!hasWrap) missing.push(phase + ' soft wrap');
  }
  // Hold the renderer queue across a real stream replacement. The old grid is
  // still visible while the new channel is attached but has yet to paint.
  const stale = await ev(`(async () => {
    const record = k.manager.records.get(ctx().address);
    await record.writeQueue;
    const previous = record.streamMeta.channel;
    await window.plug.detachTerminal(record.address);
    if (record.attached) throw Error('detach event missing');
    record.writeQueue = new Promise(resolve => { window.releaseFrame = resolve; });
    await k.manager.attachStream(record);
    if (!record.attached || previous === record.streamMeta.channel) throw Error('stream was not replaced');
    return k.manager.viewportLink(record.address, 0, 9);
  })()`);
  assert.equal(stale, null, 'replacement stream must paint before link resolution');
  const previousOpens = opened().length;
  await click(0);
  await sleep(100);
  assert.equal(opened().length, previousOpens, 'previous screen must not open a browser');
  await ev('window.releaseFrame(); true');
  await wait("k.manager.viewportLink(ctx().address, 0, 9)?.url === " + JSON.stringify(plain), 'link after stream paint');
  await click(0);
  await sleep(150);
  assert.deepEqual(opened().slice(previousOpens), [plain]);
  // A press on a valid target cannot complete on another stream, even if
  // the same URL appears at the same coordinates after replay.
  await click(0, 2, false, async () => {
    await ev(`(async () => {
      const record = k.manager.records.get(ctx().address);
      const previous = record.streamMeta;
      await window.plug.detachTerminal(record.address);
      await k.manager.attachStream(record);
      if (!record.attached || record.streamMeta === previous) throw Error('stream was not replaced');
    })()`);
    await wait("k.manager.viewportLink(ctx().address, 0, 9)?.url === " + JSON.stringify(plain), 'repaint during press');
  });
  await sleep(150);
  assert.deepEqual(opened().slice(previousOpens), [plain], 'press must not cross streams');
  console.log('Verified link gating during stream replacement');
  // Hold the same host element across an address being reused. Neither the
  // visible grid nor a hidden surface can migrate to its new occupant.
  const replaced = await ev(`(() => {
    const address = ctx().address;
    const manager = k.manager;
    const original = manager.records.get(address);
    const world = structuredClone(k.getState().world);
    const terminal = world.terminals.find(t => t.address === address);
    const host = original.container;
    if (terminal.machine) world.machines.find(m => m.name === terminal.machine).raw.id += '-replacement';
    else terminal.created_ms += 1;
    manager.updateWorld(world);
    const next = manager.records.get(address);
    const visible = original.disposed && next !== original && next?.container === host &&
      next.identity && next.identity !== original.identity &&
      !manager.viewportLink(address, 0, 9);
    manager.unmount(address, host);
    world.coreId += '-replacement';
    manager.updateWorld(world);
    return { visible, hidden: next?.disposed && !manager.records.has(address) };
  })()`);
  assert.deepEqual(replaced, { visible: true, hidden: true });
  console.log('Verified surface retirement on terminal and core replacement');
  if (missing.length) {
    const gap = 'Missing from core replay: ' + missing.join(', ');
    if (process.argv.includes('--require-replay')) assert.fail(gap);
    console.warn(gap);
  }
  console.log('Terminal link dispatch passed', remote ? 'SSH' : peer ? 'peer' : 'local');
} finally {
  try {
    await host?.close();
  } finally {
    try {
      if (core) stopIsolatedCore(run);
    } finally {
      if (peerCore) stopIsolatedCore(peer);
      if (started) {
        assert.ok(JSON.parse(ssh(`${hc} server stop`)).stopped);
        assert.equal(ssh(`grep -F '${socket}' /proc/net/unix || true`), '');
        console.log('SSH test socket closed');
      }
    }
  }
}
