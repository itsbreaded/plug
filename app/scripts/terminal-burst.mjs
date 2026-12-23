// Run after building. Measure local queue cost independently of SSH and the shell.
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-burst' });
run.env.PLUG_BACKGROUND_TEST = '1';
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor('!!window.__plug?.kernel?.manager');
  await cdp.evaluate("window.__plug.kernel.getApi().spaceNew({ name: 'Burst' })");
  await cdp.waitFor(`[...window.__plug.kernel.manager.records.values()].some(r =>
    r.attached && r.receivedPaint && r.container?.isConnected)`, { timeoutMs: 15000 });
  const samples = await cdp.evaluate(`(async () => {
    const manager = window.__plug.kernel.manager;
    const pane = [...manager.records.values()].find(r => r.attached && r.container?.isConnected);
    // Exercise the real surface and IPC with a retired address so synthetic bytes
    // never give the live shell unearned credit.
    const probe = { ...pane, address: 't-retired', writeQueue: Promise.resolve(),
      streamMeta: { ...pane.streamMeta, channel: 999999 } };
    const encoder = new TextEncoder();
    const samples = [];
    for (let trial = 0; trial < 5; trial++) {
      const marker = 'burstend' + trial;
      const start = performance.now();
      for (let i = 0; i < 512; i++) {
        manager.queueWrite(probe, encoder.encode('\\r' + (i === 511 ? marker : i)), true);
      }
      await probe.writeQueue;
      const drainMs = Math.round(performance.now() - start);
      while (!pane.surface.element.textContent.includes(marker)) {
        if (performance.now() - start > 3000) throw Error('Missing burst marker');
        await new Promise(requestAnimationFrame);
      }
      samples.push({ drainMs, visibleMs: Math.round(performance.now() - start) });
    }
    // A timer-free input task must run before a long chain of writes drains.
    const count = 8192;
    const chunk = encoder.encode('\\r' + 'background '.repeat(5));
    let consumed = 0;
    const write = pane.surface.write.bind(pane.surface);
    probe.surface = Object.create(pane.surface);
    probe.surface.write = (...args) => {
      consumed++;
      return write(...args);
    };
    for (let i = 0; i < count; i++) manager.queueWrite(probe, chunk, true);
    const atInput = await scheduler.postTask(() => consumed, { priority: 'user-blocking' });
    await probe.writeQueue;
    if (!atInput || atInput === count || consumed !== count) {
      throw Error('Input ran after ' + atInput + ' writes, drained ' + consumed);
    }
    manager.focus(pane.address);
    return samples;
  })()`);
  console.table(samples);
  for (const key of 'plugtest') {
    await cdp.key(key, 'Key' + key.toUpperCase(), key.toUpperCase().charCodeAt(0));
  }
  await cdp.waitFor("document.querySelector('.term-grid').textContent.includes('plugtest')");
  await cdp.evaluate("document.body.appendChild(document.createElement('input')).focus()");
  await cdp.key('a', 'KeyA', 65);
  await cdp.waitFor("document.activeElement.value === 'a'");
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
}
