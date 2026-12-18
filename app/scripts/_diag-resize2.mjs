import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const fixture = String.raw`
const out = s => process.stdout.write(s);
let text = '';
for (let i = 0; i < 1400; i += 1) {
  if (i % 40 === 20) text += 'WRAP ' + String(i).padStart(4, '0') + ' ' + 'x'.repeat(260) + '\r\n';
  else text += 'LINE ' + String(i).padStart(4, '0') + '\r\n';
}
out(text + 'LINE_END\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', () => {});
`;

const run = prepareRun({ prefix: 'plug-diag-resize2' });
let core;
let host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor("!!window.__plug?.kernel?.manager", { timeoutMs: 20000, label: 'plug ready' });
  const ctx = 'window.__plug.kernel.getActiveContext()';
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'Diag2 Space' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'Diag2 Space'`, { label: 'diag space' });
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    return (await window.plug.action('tab.new', { spaceId: spaceEntry.space.id, machine, argv: ${JSON.stringify(['node', '-e', fixture])} })).terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some(t => t.address === ${addr})`, { label: 'terminal in world' });
  await cdp.evaluate(`window.__plug.dispatchAction('tab.next')`);
  const surface = `window.__plug.terminalStates().surfaces[${addr}]`;
  await cdp.waitFor(`${surface}?.attached && (${surface}.state.joinedText || '').includes('LINE_END')`, { timeoutMs: 20000, label: 'output' });
  await cdp.evaluate(`window.plugTest.setWindowSize(1040, 700)`);
  await sleep(350);
  const wterm = `document.querySelector(${JSON.stringify(`.plug-terminal-wrap[data-plug-terminal-address="${address}"] .wterm`)})`;
  const state = (tag) => cdp.evaluate(`(() => {
    const w = ${wterm};
    const s = ${surface};
    const rec = window.__plug.kernel.manager.records.get(${addr});
    const wt = rec?.surface?.wt;
    const cell = s.state.cell;
    const max = w.scrollHeight - w.clientHeight;
    return {
      tag: ${JSON.stringify(tag)},
      top: Math.round(w.scrollTop), max, clientH: w.clientHeight,
      fb: Number(((max - w.scrollTop) / cell[1]).toFixed(2)),
      cols: s.state.cols, rows: s.state.rows, sb: s.state.scrollbackCount,
      anchor: rec?.surface?.readingFromBottom,
      pending: rec?.surface?.resizeRestore ? { fb: rec.surface.resizeRestore.fromBottom, t: rec.surface.resizeRestore.target, c: rec.surface.resizeRestore.committed } : null,
      wtFlags: wt ? { should: wt._shouldScrollToBottom, pinned: wt._pinnedToBottom, pendingResize: wt._pendingResizeScrollTop, prog: wt._programmaticScrollTop } : null,
      first: (() => { const b = w.getBoundingClientRect(); const r = [...w.querySelectorAll('.term-row')].find(r => { const x = r.getBoundingClientRect(); return x.height > 0 && x.bottom > b.top + 2 && x.top < b.bottom - 2 && r.textContent.trim(); }); return r?.textContent.trim() || ''; })(),
    };
  })()`);
  await cdp.evaluate(`(() => { const w = ${wterm}; w.scrollTop = (w.scrollHeight - w.clientHeight) * 0.42; })()`);
  await sleep(250);
  console.log(JSON.stringify(await state('baseline')));
  const heights = [640, 600, 560, 590, 650, 700];
  for (let i = 0; i < heights.length; i += 1) {
    await cdp.evaluate(`window.plugTest.setWindowSize(1040, ${heights[i]})`);
    await sleep([18, 24, 30, 22, 28][i % 5]);
    console.log(JSON.stringify(await state(`step${i}`)));
  }
  await sleep(250);
  console.log(JSON.stringify(await state('settled')));
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
}
