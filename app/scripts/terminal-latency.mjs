// Windows, after build. Both ends use disposable cores. Pass one-way ms or --jitter.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const delayMs = process.argv[2] === '--jitter' ? [60, 145, 85, 60, 110] : Number(process.argv[2] ?? 100);
const spacing = Array.isArray(delayMs) ? 100 : delayMs;
assert.ok(Number.isInteger(spacing) && spacing > 0 && spacing <= 500);
const run = prepareRun({ prefix: 'plug-echo' });
const peer = prepareRun({ prefix: 'plug-echo-peer' });
run.env.PLUG_BACKGROUND_TEST = '1';
let core, other, host;
try {
  core = await startIsolatedCore(run);
  other = await startIsolatedCore(peer);
  assert.notEqual(core.manifest.coreId, other.manifest.coreId);
  const link = connectSessionPeer(run, peer, { delayMs });
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const wait = expr => cdp.waitFor(expr, { timeoutMs: 20000 });
  const connected = "window.__plug?.kernel?.getState().world.machines.some(m => m.name === 'peer' && m.connected)";
  await wait(connected);
  const rows = [1000, 4000, 8000, 16000, 24000, 40000];
  const fixture = `
    process.stdin.setRawMode(true);
    let sequence = 0;
    process.stdin.on('data', bytes => {
      for (const key of bytes.toString()) {
        if (key === 'x') process.stdout.write('\\rmarker' + (++sequence) + 'end\\r\\n');
        else process.stdout.write(('0123456789'.repeat(7) + '\\r').repeat(${JSON.stringify(rows)}[Number(key)]));
      }
    });
    process.stdout.write('ready');
  `;
  const options = { name: 'Echo', folder: peer.workDir, machine: 'peer', argv: ['node', '-e', fixture] };
  await cdp.evaluate("window.plug.action('space.new'," + JSON.stringify(options) + ")");
  await cdp.evaluate(`window.k = window.__plug.kernel;
    window.pane = () => k.manager.records.get(k.getActiveContext()?.address); true`);
  await wait("pane()?.address.startsWith('peer/') && pane().surface.element.textContent.includes('ready')");
  await cdp.evaluate(`window.timings = []; window.received = 0;
    window.plug.onStreamData(event => {
      if (event.address === pane()?.address) received += event.data.byteLength;
    }); true`);
  const observe = () => cdp.evaluate(`(() => {
    const surface = pane().surface;
    k.manager.focus(pane().address);
    if (window.observed === surface) return;
    window.observed = surface;
    surface.onHumanInput(bytes => {
      if (bytes[0] === 120) timings.push({ start: performance.now() });
    });
    new MutationObserver(() => {
      const sample = timings.at(-1);
      if (sample && !sample.ms && surface.element.textContent.includes('marker' + timings.length + 'end')) {
        sample.ms = Math.round(performance.now() - sample.start);
      }
    }).observe(surface.element, { childList: true, characterData: true, subtree: true });
  })()`);
  await observe();
  let sequence = 0;
  async function echo(label) {
    await cdp.key('x', 'KeyX', 88);
    await wait(`timings.length === ${++sequence} && timings.at(-1).ms > 0`).catch(async error => {
      console.error(await cdp.evaluate('[timings, pane()?.attached, pane()?.surface === observed, pane()?.surface.element.textContent.trim().slice(-80)]'));
      throw error;
    });
    console.log(label, await cdp.evaluate('timings.at(-1).ms'), 'ms to DOM');
    await sleep(400);
  }
  await echo('idle');
  for (const [index, count] of rows.entries()) {
    const before = await cdp.evaluate('received');
    await cdp.key(String(index), 'Digit' + index, 48 + index);
    await sleep(2.4 * spacing);
    await echo(count * 71 + ' bytes');
    assert.ok(await cdp.evaluate('received') - before >= count * 71, 'missing burst output');
  }
  await cdp.evaluate(`window.oldGrid = observed.element.querySelector('.term-grid');
    window.oldRow = document.querySelector('[data-space-key="' + CSS.escape(k.getActiveContext().spaceEntry.key) + '"]');
    window.oldChannel = pane().streamMeta.channel; true`);
  link.disconnect();
  await wait('!(' + connected + ')');
  await wait("!!document.querySelector('.plug-reconnecting') && !!oldGrid.closest('[inert]')");
  assert.equal(await cdp.evaluate('k.getActiveAddress()'), null);
  await cdp.key('x', 'KeyX', 88);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    assert.ok(await cdp.evaluate(`oldGrid.isConnected && oldGrid.clientWidth > 0 &&
      oldGrid.textContent.includes('marker${sequence}end') && oldRow.isConnected && !!oldRow.closest('[inert]') &&
      !document.querySelector('.plug-terminal-overlay') && timings.length === ${sequence}`));
    await cdp.screenshot(join(run.screensDir, 'reconnecting-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  link.reconnect();
  await wait(connected);
  await wait(`pane()?.attached && pane().container?.isConnected && pane().surface.element.textContent.includes('marker${sequence}end')`);
  assert.ok(await cdp.evaluate(`pane().surface === observed && pane().streamMeta.channel !== oldChannel &&
    oldGrid.isConnected && oldRow.isConnected && !oldGrid.closest('[inert]')`));
  await echo('reconnected');
  console.log('Screenshots', run.screensDir);
  assert.doesNotMatch(host.getOutput().err, /terminal:credit|credit failed/);
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
  if (other) stopIsolatedCore(peer);
}
