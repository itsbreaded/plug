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
const STEPS = [640,600,560,590,650,700,660,610,570,540,580,630,690,720,680,620,580,660,710,670,610,550,600,650,700,730,690,630,570,610,660,640];

const run = prepareRun({ prefix: 'plug-diag-resize3' });
let core;
let host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor("!!window.__plug?.kernel?.manager", { timeoutMs: 20000, label: 'plug ready' });
  const ctx = 'window.__plug.kernel.getActiveContext()';
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'Diag3 Space' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'Diag3 Space'`, { label: 'space' });
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    return (await window.plug.action('tab.new', { spaceId: spaceEntry.space.id, machine, argv: ${JSON.stringify(['node', '-e', fixture])} })).terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some(t => t.address === ${addr})`, { label: 'world' });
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
    return { tag: ${JSON.stringify(tag)}, top: w.scrollTop, max, fb: Number(((max - w.scrollTop) / cell[1]).toFixed(3)), rows: s.state.rows, sb: s.state.scrollbackCount, anchor: rec?.surface?.readingFromBottom, pending: rec?.surface?.resizeRestore?.committed ?? null };
  })()`);
  await cdp.evaluate(`(() => {
    const rec = window.__plug.kernel.manager.records.get(${addr});
    const wt = rec.surface.wt;
    window.__measureLogs = [];
    const orig = wt._measureRenderScroll;
    wt._measureRenderScroll = (frame) => {
      const el = wt.element;
      const before = { sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop, fch: frame.clientHeight, fst: frame.viewportScrollTop, follow: frame.followOutput, restore: frame.restoreScroll };
      orig(frame);
      window.__measureLogs.push({
        before,
        after: { frameTop: frame.scrollTop, frameMax: frame.maxScrollTop, restore: frame.restoreScroll, follow: frame.followOutput },
        now: { sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop },
        rowH: wt._rowHeight,
        anchor: rec.surface.readingFromBottom,
        pending: rec.surface.resizeRestore ? { fb: rec.surface.resizeRestore.fromBottom, t: rec.surface.resizeRestore.target } : null,
      });
      if (window.__measureLogs.length > 20) window.__measureLogs.shift();
    };
  })()`);
  await cdp.evaluate(`(() => { const w = ${wterm}; w.scrollTop = (w.scrollHeight - w.clientHeight) * 0.42; })()`);
  await sleep(250);
  console.log(JSON.stringify(await state('baseline')));
  let firstDiff = 0;
  const slow = [590,650,700,660,610,570,540,580,630,690,720,680,620,580,660,710];
  for (let i = 0; i < slow.length; i += 1) {
    const h = slow[i];
    await cdp.evaluate(`window.plugTest.setWindowSize(1040, ${h})`);
    await sleep(130);
    const s = await state(`i${i}`);
    console.log(JSON.stringify(s));
    if (firstDiff === 0 && Math.abs(s.fb - 580.722) > 0.01) {
      firstDiff = i + 1;
      const logs = await cdp.evaluate('window.__measureLogs');
      console.log('LOGS_AT_DIFF', JSON.stringify(logs));
    }
  }
  await cdp.evaluate(`window.plugTest.setWindowSize(1040, 700)`);
  await sleep(140);
  console.log(JSON.stringify(await state('end')));
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
}
