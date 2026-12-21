import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-reopen' });
const peer = prepareRun({ prefix: 'plug-reopen-peer' });
run.env.PLUG_BACKGROUND_TEST = '1';
const windowState = join(run.runDir, 'window.json');
const primary = process.argv.includes('--primary');
const fixture = String.raw`
  process.stdin.setRawMode(true);
  process.stdin.resume();
  function fullscreen() {
    process.stdout.write('\x1b[?1049h');
    draw();
  }
  function draw() {
    const rows = process.stdout.rows;
    process.stdout.write('\x1b[2J\x1b[HHEADER\x1b[' + rows + ';1HFOOTER-' + rows);
  }
  process.stdout.on('resize', draw);
  if (${primary}) {
    draw();
    process.stdin.once('data', fullscreen);
  } else fullscreen();
`;
let core, remote, host, viewer;
const ev = code => host.cdp.evaluate(code);
async function open() {
  host = await launchApp(run, { windowState });
  await host.cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev(`window.k=window.__plug.kernel; window.record=()=>k.manager.records.get(k.getActiveContext()?.address); true`);
  await host.cdp.waitFor("k.getState().world.machines.some(m=>m.name==='peer' && m.connected)");
}
async function inspect(label, alternate, expectedRows) {
  await host.cdp.waitFor(`(() => {
    const r = record();
    if (!r?.attached || r.surface.usingAlternateScreen() !== ${alternate}) return false;
    const rows = ${expectedRows ?? 'k.manager.measureFit(r)?.rows'};
    return r.surface.rows === rows && r.surface.element.textContent.includes('FOOTER-' + rows);
  })()`, { timeoutMs: 15000, label });
  const state = await ev(`(() => {
    const r=record(), s=r.surface;
    return { address: r.address, fit: k.manager.measureFit(r), rows: s.rows, cols: s.cols,
      footer: s.readText(r.address).rows.at(-1).text, preserved: r.streamMeta.preservedSize,
      attachedRows: r.streamMeta.rows, pinned: !!r.startupFit };
  })()`);
  console.log(label, state);
  assert.match(state.address, /^peer\//);
  assert.equal(state.footer, 'FOOTER-' + state.rows);
  if (alternate) {
    assert.equal(state.pinned, false);
    assert.deepEqual({ cols: state.cols, rows: state.rows }, state.fit);
  }
  await host.cdp.screenshot(join(run.screensDir, label + '.png'));
  return state;
}
try {
  core = await startIsolatedCore(run);
  remote = await startIsolatedCore(peer);
  assert.notEqual(remote.manifest.coreId, core.manifest.coreId);
  connectSessionPeer(run, peer);
  const bounds = { x: 100, y: 100, width: 908, height: 1040, maximized: false };
  writeFileSync(windowState, JSON.stringify(bounds));
  await open();
  const opts = { name: 'Fullscreen', machine: 'peer', folder: peer.workDir, argv: ['node', '-e', fixture] };
  await ev(`window.plug.action('space.new',${JSON.stringify(opts)})`);
  const before = await inspect('before', !primary);
  await host.close();
  // Keep a wider, shorter live grid on the peer while reopening the same Plug window.
  peer.env.PLUG_BACKGROUND_TEST = '1';
  const small = join(peer.runDir, 'small.json');
  writeFileSync(small, JSON.stringify({ ...bounds, width: 1020, height: 914 }));
  viewer = await launchApp(peer, { windowState: small });
  const peerRows = await viewer.cdp.waitFor(`(() => {
    const k = window.__plug?.kernel;
    const r = k?.manager.records.get(k.getActiveContext()?.address);
    const rows = r && k.manager.measureFit(r)?.rows;
    return rows && r.surface.element.textContent.includes('FOOTER-' + rows) && rows;
  })()`);
  assert.ok(peerRows < before.rows);
  await open();
  const after = await inspect('after', !primary, primary ? peerRows : before.rows);
  assert.equal(after.address, before.address);
  assert.deepEqual(after.fit, before.fit);
  assert.equal(after.preserved, true);
  assert.equal(after.attachedRows, peerRows);
  if (primary) {
    assert.ok(after.pinned);
    await ev("window.plug.sendInput(record().address, [120])");
    await inspect('late-fullscreen', true, before.rows);
  }
} finally {
  try { await host?.close(); await viewer?.close(); } finally {
    if (core) stopIsolatedCore(run);
    if (remote) stopIsolatedCore(peer);
  }
}
