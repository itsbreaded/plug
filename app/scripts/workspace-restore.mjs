import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-restore-view' });
const peer = prepareRun({ prefix: 'plug-restore-peer' });
run.env.PLUG_BACKGROUND_TEST = '1';
const argv = [process.execPath, '-e', "process.stdout.write('\\x1b]7501;state=idle:app=codex\\x07ready');process.stdin.resume()"];
const ev = code => host.cdp.evaluate(code);
const wait = code => host.cdp.waitFor(code, { label: code, timeoutMs: 12000 });
const action = (name, args) => ev(`plug.action('${name}', ${JSON.stringify({ folder: run.workDir, argv, ...args })})`);
let host;
async function open() {
  host = await launchApp(run, { windowState: join(run.appHome, 'window-state.json') });
  await ev(`window.k=__plug.kernel; window.q=s=>document.querySelector(s); window.ctx=()=>k.getActiveContext(); true`);
  await wait('!!q(".plug-sidebar")');
}
async function close(code = '') {
  await ev(`${code}; setTimeout(()=>plug.windowClose(),0); true`);
  await Promise.race([host.exited, sleep(5000)]);
  assert.equal(host.child.exitCode, 0);
  await host.close();
  host = null;
}
function remove(address) {
  assert.match(address, /^t[0-9]+$/);
  for (const name of ['kill', 'rm']) {
    const res = hcCommand([name, address, '--json'], run.env);
    assert.equal(res.status, 0, res.stderr || res.stdout);
  }
}
const focus = pane => `k.focusPane('${pane.spaceId}','${pane.tabId}','${pane.paneId}')`;
const active = pane => wait(`ctx().address === '${pane.terminal.address}' && !!q('.plug-pane.active .wterm')`);
async function mark(space) {
  const selector = `[data-space-id="${space.spaceId}"] .plug-space-mark`;
  await wait(`!!q('${selector}')`);
  return ev(`getComputedStyle(q('${selector}')).backgroundColor`);
}
const core = await startIsolatedCore(run);
let remote;
try {
  remote = await startIsolatedCore(peer);
  assert.notEqual(core.manifest.coreId, remote.manifest.coreId);
  const connector = join(run.runDir, 'peer.cjs');
  const env = Object.fromEntries(Object.entries(peer.env).filter(([key]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)));
  writeFileSync(connector, `require('node:child_process').spawn('hc.exe', ['connect','--session',${JSON.stringify(peer.session)}],
    {env:{...process.env,...${JSON.stringify(env)}},stdio:'inherit',windowsHide:true});`);
  const added = hcCommand(['machine', 'add', '--via', `"${process.execPath}" "${connector}"`,
    '--name', 'peer', '--session', peer.session, '--temp', '--json'], run.env);
  assert.equal(added.status, 0, added.stderr);
  const plugin = join(run.appHome, 'mods', 'restore-fixture');
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, 'mod.json'), JSON.stringify({ id: 'restore-fixture' }));
  writeFileSync(join(plugin, 'main.js'), `export default { panels: { files: {
    slot:'workspace.tab', title:'Files fixture', render: ctx => ctx.html\`<div id="files-fixture">Files</div>\`
  } } };`);
  await open();
  const first = await action('space.new', { name: 'First' });
  const middle = await action('tab.new', { spaceId: first.spaceId });
  const { spaceId, tabId, paneId } = middle;
  const right = await action('pane.split', { spaceId, tabId, paneId });
  const last = await action('tab.new', { spaceId });
  const other = await action('space.new', { name: 'Other' });
  const color = await mark(other);
  assert.notEqual(await mark(first), color);
  await wait('document.querySelectorAll(".plug-machine-head").length === 2');
  await ev(focus(other));
  await ev(focus(last));
  await active(last);
  await wait('!!q(".plug-agent-section-head.idle")');
  await ev(`q('.plug-agent-section-head.idle').click(); q('.plug-machine-head').click(); true`);
  await ev(`document.querySelectorAll('.plug-machine-head')[1].click(); true`);
  await wait('!!q(".plug-agent-row") && !q(".plug-space")');
  await ev(focus(middle));
  await active(middle);
  await wait(`!!q('[data-plug-pane-id="${right.paneId}"] .plug-terminal-wrap')`);
  const point = await ev(`(() => {
    const r = q('[data-plug-pane-id="${right.paneId}"] .plug-terminal-wrap').getBoundingClientRect();
    return {x:r.x+30,y:r.y+30};
  })()`);
  for (const type of ['mousePressed','mouseReleased']) {
    await host.cdp.send('Input.dispatchMouseEvent', { type, ...point, button:'left', clickCount:1 });
  }
  await active(right);
  await close(`localStorage.clear(); k.setWeights(ctx().tabEntry.tabKey, {'${paneId}': 2, '${right.paneId}': 1})`);
  await open();
  await active(right);
  await wait('!!q(".plug-agent-row") && !q(".plug-space")');
  assert.equal(await ev(`k.getState().view.weights[ctx().tabEntry.tabKey + ':${paneId}']`), 2);
  await wait(`document.querySelectorAll('.plug-machine-head[aria-expanded="false"]').length === 2`);
  await ev('plugTest.setWindowSize(940,600)');
  await ev(`(() => {
    const divider = q('.plug-sidebar-split');
    const r = divider.parentElement.getBoundingClientRect();
    divider.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}));
    window.dispatchEvent(new PointerEvent('pointermove', {clientY:r.bottom-121}));
    window.dispatchEvent(new PointerEvent('pointerup'));
  })()`);
  await ev(`q('.plug-sidebar-panel.agents').scrollTop = 32`);
  await wait(`k.getState().view.layoutState.default['plug.sidebar.scroll']?.agents === 32`);
  await ev(`[...document.querySelectorAll('.plug-tools .plug-btn')].find(t=>t.textContent==='Files fixture').click()`);
  await wait('!!q("#files-fixture")');
  await close();
  await open();
  await wait('!!q("#files-fixture") && q(".plug-sidebar-panel.agents").scrollTop === 32');
  await ev(`document.querySelectorAll('.plug-tab-name')[1].closest('[role=tab]').click()`);
  await ev(focus(right));
  await active(right);
  await ev('k.setSettings({sidebarCollapsed:true, sidebarWidth:304})');
  await close(`k.toggleZoom('${spaceId}', '${tabId}', '${right.paneId}')`);
  await open();
  await active(right);
  assert.equal(await ev('document.querySelectorAll(".plug-pane").length'), 1);
  await wait('!!q(".plug-sidebar.collapsed")');
  await ev('k.setSettings({sidebarCollapsed:false})');
  await close();
  remove(right.terminal.address);
  await open();
  await active(middle);
  await wait('q(".plug-sidebar").getBoundingClientRect().width === 304');
  for (const width of [1300, 940]) {
    assert.equal((await ev(`plugTest.setWindowSize(${width},780)`)).width, width);
    await sleep(300);
    await wait(`document.querySelectorAll('.plug-pane').length === 1 &&
      q('.plug-pane').clientWidth >= q('.plug-workspace').clientWidth - 5`);
    assert.equal(await ev(`!!q('.plug-toast, .plug-terminal-error, .plug-recovery')`), false);
    await host.cdp.screenshot(join(run.screensDir, 'survivor-' + width + '.png'));
  }
  remove(middle.terminal.address);
  await active(last);
  assert.equal(await ev('ctx().spaceEntry.space.tabs.length'), 2);
  await close();
  remove(first.terminal.address);
  remove(last.terminal.address);
  await open();
  await active(other);
  assert.equal(await ev('k.getState().world.docs[0].spaces.length'), 1);
  await ev("q('.plug-machine-head').click()");
  assert.equal(await mark(other), color);
  let previous = color;
  for (let i = 0; i < 6; i++) {
    const next = await mark(await action('space.new', { name: 'Color ' + i }));
    assert.notEqual(next, previous);
    previous = next;
  }
  for (const width of [1280, 680]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 840, deviceScaleFactor: 1, mobile: false });
    await wait(`window.innerWidth === ${width}`);
    await host.cdp.screenshot(join(run.screensDir, 'space-colors-' + width + '.png'));
  }
  console.log('PASS workspace restart, sidebar, split, zoom and missing terminals', run.screensDir);
} finally {
  await host?.close();
  stopIsolatedCore(run);
  if (remote) stopIsolatedCore(peer);
}
