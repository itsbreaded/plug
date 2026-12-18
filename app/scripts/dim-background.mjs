import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { decodePng, launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-dim' });
const fixture = String.raw`
  process.stdin.resume();
  function draw() {
    const cols = process.stdout.columns;
    const band = '\x1b[48;2;51;54;58m';
    const dim = '\x1b[2m';
    const normal = '\x1b[22m';
    const line = (n, text) => '\x1b[' + n + ';1H' + band + text + '\x1b[0m';
    process.stdout.write('\x1b[?25l\x1b[2J' +
      line(2, ' '.repeat(cols)) +
      line(3, '> ' + dim + 'Ask Codex'.padEnd(18) + normal + ' '.repeat(cols - 20)) +
      line(4, '> typed'.padEnd(cols)) +
      line(6, dim + '› ' + normal + 'sent message'.padEnd(cols - 2)) +
      line(7, dim + 'partial' + '\x1b[0m' + ' normal'.padEnd(cols - 7)) + '\x1b[9;1Hready');
  }
  draw();
  setInterval(draw, 200);
`;
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await cdp.evaluate('window.k=window.__plug.kernel; k.getApi().spaceNew({name:"Dim text"})');
  await cdp.waitFor('k.getActiveContext().spaceEntry?.space.name==="Dim text"');
  await cdp.evaluate(`k.dispatchAction('pane.split:right',{argv:${JSON.stringify(['node', '-e', fixture])}})`);
  await cdp.waitFor('document.body.textContent.includes("sent message")');
  for (const width of [1400, 940]) {
    await cdp.evaluate(`window.plugTest.setWindowSize(${width},800)`);
    await sleep(700);
    const { rows, cell, viewport } = await cdp.evaluate(`(() => {
      const s = k.manager.records.get(k.getActiveContext().address).surface;
      return {rows: [...s.element.querySelectorAll('.term-row')].slice(0,7).map(r=>r.getBoundingClientRect().toJSON()),
        cell:s.getCellSize()[0],viewport:innerWidth};
    })()`);
    const png = decodePng(await cdp.screenshot(join(resultsDir, 'dim-' + width + '.png')));
    const scale = png.width / viewport;
    const pixel = (line, col) => {
      const row = rows[line - 1];
      const x = Math.floor(scale * (col ? row.left + cell * (col - 0.5) : row.right - 1));
      const y = Math.floor(scale * (row.top + row.height / 2));
      const i = (png.width * y + x) * 4;
      return [...png.data.subarray(i, i + 3)];
    };
    const gray = [51, 54, 58];
    console.log(width, 'placeholder, chevron, right edge', pixel(3, 15), pixel(6, 2), pixel(3));
    for (const line of [2, 3, 4, 6]) assert.deepEqual(pixel(line), gray, 'right edge of line ' + line);
    assert.deepEqual(pixel(3, 15), gray);
    assert.deepEqual(pixel(6, 2), gray);
    assert.notDeepEqual(pixel(7), gray);
  }
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
