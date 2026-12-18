import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const fixture = String.raw`
const out = s => process.stdout.write(s);
let text = '';
for (let i = 0; i < 1200; i += 1) text += 'LINE ' + String(i).padStart(4, '0') + '\r\n';
out(text + 'LINE_END\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', () => {});
`;

const run = prepareRun({ prefix: 'plug-diag-resize' });
let core;
let host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor("!!window.__plug?.kernel?.manager", { timeoutMs: 20000, label: 'plug ready' });
  const ctx = 'window.__plug.kernel.getActiveContext()';
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'Diag Space' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'Diag Space'`, { label: 'diag space' });
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    return (await window.plug.action('tab.new', { spaceId: spaceEntry.space.id, machine, argv: ${JSON.stringify(['node', '-e', fixture])} })).terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some(t => t.address === ${addr})`, { label: 'terminal in world' });
  await cdp.evaluate(`window.__plug.dispatchAction('tab.next')`);
  const surface = `window.__plug.terminalStates().surfaces[${addr}]`;
  await cdp.waitFor(`${surface}?.attached && (${surface}.state.joinedText || '').includes('LINE_END')`, { timeoutMs: 20000, label: 'output' });
  await sleep(400);
  const wterm = `document.querySelector(${JSON.stringify(`.plug-terminal-wrap[data-plug-terminal-address="${address}"] .wterm`)})`;
  const state = () => cdp.evaluate(`(() => {
    const w = ${wterm};
    const s = ${surface};
    const rect = w.getBoundingClientRect();
    const cell = s.state.cell;
    const max = w.scrollHeight - w.clientHeight;
    return {
      cols: s.state.cols, rows: s.state.rows,
      client: [Math.round(rect.width), Math.round(rect.height)],
      scrollHeight: w.scrollHeight, scrollTop: w.scrollTop, max,
      fromBottom: (max - w.scrollTop) / cell[1],
      atBottom: max - w.scrollTop < 5,
      scrollback: s.state.scrollbackCount,
    };
  })()`);
  const visible = () => cdp.evaluate(`(() => {
    const w = ${wterm};
    const box = w.getBoundingClientRect();
    const rows = [...w.querySelectorAll('.term-row')].filter(row => {
      const b = row.getBoundingClientRect();
      return b.height > 0 && b.bottom > box.top + 2 && b.top < box.bottom - 2;
    });
    return rows.map(r => r.textContent.trim()).filter(Boolean);
  })()`);
  const setSize = async (width, height) => {
    await cdp.evaluate(`window.plugTest.setWindowSize(${width}, ${height})`);
  };

  // Put into history.
  await cdp.evaluate(`(() => { const w = ${wterm}; w.scrollTop = (w.scrollHeight - w.clientHeight) * 0.45; })()`);
  await sleep(200);
  const initial = await state();
  const initialVisible = await visible();
  console.log('INITIAL', JSON.stringify({ state: initial, top: initialVisible.slice(0, 3), count: initialVisible.length }));

  const steps = [];
  const heights = [720, 680, 640, 600, 560, 520, 560, 600, 640, 680, 720, 760, 800];
  for (let i = 0; i < 40; i += 1) {
    const h = heights[i % heights.length] + ((i % 3) - 1) * 15;
    const delay = [25, 45, 90, 180][i % 4];
    await setSize(1040, h);
    await sleep(delay);
    const s = await state();
    const v = await visible();
    steps.push({ i, h, delay, top: s.scrollTop, fb: Number(s.fromBottom.toFixed(2)), rows: s.rows, client: s.client[1], sb: s.scrollback, first: v[0] || '' });
  }
  await sleep(250);
  const settled = await state();
  const settledVisible = await visible();
  console.log('STEPS', JSON.stringify(steps));
  console.log('SETTLED', JSON.stringify({ state: settled, top: settledVisible.slice(0, 3), count: settledVisible.length }));
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
}
