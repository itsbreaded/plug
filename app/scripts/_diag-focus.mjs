import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const FOCUS_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
let focusIn = 0, focusOut = 0, mouse = 0, inputs = 0, queries = 0, mouseOn = false, focusOn = true;
const print = (tag, n) => {
  let s = '';
  for (let i = 0; i < n; i += 1) s += tag + ' ' + String(i).padStart(3, '0') + '\r\n';
  return s;
};
out('\x1b[?1004h');
out(print('FV', 200) + 'FV_READY\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', (bytes) => {
  const text = bytes.toString('binary');
  if (text === 'q') { queries += 1; out('COUNTS n=' + queries + ' in=' + focusIn + ' out=' + focusOut + ' mouse=' + mouse + ' inputs=' + inputs + '\r\n'); return; }
  if (text === 'm') { mouseOn = !mouseOn; out('\x1b[?' + (mouseOn ? '1000h' : '1000l') + '\x1b[?' + (mouseOn ? '1006h' : '1006l') + 'MOUSE ' + (mouseOn ? 'on' : 'off') + '\r\n'); return; }
  if (text === 'f') { focusOn = !focusOn; out('\x1b[?' + (focusOn ? '1004h' : '1004l') + 'FOCUS ' + (focusOn ? 'on' : 'off') + '\r\n'); return; }
  if (text === 'e') { out(print('EV', 2200) + 'EVICT_END\r\n'); return; }
  if (text === '~') { out('\x1b[H\x1b[2J\x1b[3J' + 'CLEAR_MARK\r\n'); return; }
  if (text === ';') { let block = ''; for (let i = 0; i < 260; i += 1) block += 'WRAP ' + String(i).padStart(4, '0') + ' ' + 'x'.repeat(90) + '\r\n'; out(block + 'WRAP_END\r\n'); return; }
  focusIn += (text.match(/\x1b\[I/g) || []).length;
  focusOut += (text.match(/\x1b\[O/g) || []).length;
  mouse += (text.match(/\x1b\[(?:M[\s\S]{3}|<\d+;\d+;\d+[Mm])/g) || []).length;
  const rest = text.replace(/\x1b\[I/g, '').replace(/\x1b\[O/g, '').replace(/\x1b\[(?:M[\s\S]{3}|<\d+;\d+;\d+[Mm])/g, '');
  if (rest) { inputs += 1; out('IN ' + Buffer.from(rest, 'binary').toString('hex') + '\r\n'); }
});
`;

const run = prepareRun({ prefix: 'plug-diag-focus' });
let core;
let host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor("!!window.__plug?.kernel?.manager", { timeoutMs: 20000, label: 'plug ready' });
  const ctx = 'window.__plug.kernel.getActiveContext()';
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'Diag Focus' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'Diag Focus'`, { label: 'space' });
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    return (await window.plug.action('tab.new', { spaceId: spaceEntry.space.id, machine, argv: ${JSON.stringify(['node', '-e', FOCUS_FIXTURE])} })).terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some(t => t.address === ${addr})`, { label: 'world' });
  await cdp.evaluate(`window.__plug.dispatchAction('tab.next')`);
  const surface = `window.__plug.terminalStates().surfaces[${addr}]`;
  const wrap = `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  await cdp.waitFor(`${surface}?.attached && (${surface}.state.joinedText || '').includes('FV_READY')`, { label: 'ready' });
  await sleep(300);
  const evalState = () => cdp.evaluate(`(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
    const w = document.querySelector(${JSON.stringify(`${wrap} .wterm`)});
    const s = ${surface};
    const row = s.state.cell[1];
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    const wrapEl = document.querySelector(${JSON.stringify(wrap)});
    const box = wrapEl.getBoundingClientRect();
    const rows = [...w.querySelectorAll('.term-row')].filter(r => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.bottom > box.top + 2 && b.top < box.bottom - 2 && r.textContent.trim();
    }).map(r => r.textContent.trim());
    return {
      top: w.scrollTop, max: w.scrollHeight - w.clientHeight, gap,
      fromBottom: gap / row, sb: s.state.scrollbackCount, rows: s.state.rows,
      first: rows[0], last: rows[rows.length-1], count: rows.length,
      joinedTail: (s.state.joinedText || '').slice(-60),
    };
  })()`);
  await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right')`);
  await cdp.waitFor(`document.querySelectorAll('.plug-workspace .plug-terminal-wrap').length >= 2`, { label: 'split' });
  await cdp.evaluate(`(() => { const w = document.querySelector(${JSON.stringify(`${wrap} .wterm`)}); w.scrollTop = (w.scrollHeight - w.clientHeight) * 0.45; })()`);
  const clickAt = async (pt) => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', buttons: 1, clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', buttons: 0, clickCount: 1 });
  };
  console.log('SPLIT', JSON.stringify(await evalState()));
  const shellAddress = await cdp.evaluate(`${ctx}.address`);
  const shellPoint = await cdp.evaluate(`(() => {
    const b = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="${shellAddress}"]').getBoundingClientRect();
    return { x: b.x + Math.min(120, b.width / 3), y: b.y + Math.min(60, b.height / 3) };
  })()`);
  await clickAt(shellPoint);
  await sleep(20);
  console.log('SHELL', JSON.stringify(await evalState()));
  const rowPoint = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrap)});
    const wr = wrap.getBoundingClientRect();
    const rows = [...wrap.querySelectorAll('.term-row')].filter(r => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2 && r.textContent.trim();
    });
    const b = rows[0].getBoundingClientRect();
    return { x: b.x + Math.min(60, b.width / 3), y: b.y + b.height / 2 };
  })()`);
  await clickAt(rowPoint);
  console.log('CLICK_IMMEDIATE', JSON.stringify(await cdp.evaluate(`(async () => {
    for (let i = 0; i < 0; i += 1) await new Promise(requestAnimationFrame);
    const w = document.querySelector(${JSON.stringify(`${wrap} .wterm`)});
    const s = ${surface};
    return { top: w.scrollTop, sb: s.state.scrollbackCount };
  })()`)));
  await sleep(140);
  console.log('REACQUIRE', JSON.stringify(await evalState()));
  await clickAt(rowPoint);
  await sleep(120);
  console.log('REDUNDANT', JSON.stringify(await evalState()));
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
}
