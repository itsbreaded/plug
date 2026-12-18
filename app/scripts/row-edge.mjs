import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { decodePng, launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-row-edge' });
const band = '\x1b[48;2;51;54;58m';
const reset = '\x1b[0m';
function fixture(cols) {
  const tab = '  \x1b[48;2;88;88;88m Overview ' + band + '\x1b[2m';
  const rows = [
    'Session status'.padEnd(cols),
    tab + ' Configuration  Session'.padEnd(cols - 12),
    reset + 'plain' + band + ' '.repeat(cols - 5),
    'partial'.padEnd(cols - 2) + reset + '  ',
    reset + 'wide' + band + ' '.repeat(cols - 6) + '界',
    reset + 'reverse' + '\x1b[38;2;51;54;58;7m' + ' '.repeat(cols - 7),
  ];
  return '\x1b[?25l\x1b[2J' + rows.map((text, i) =>
    '\x1b[' + (i + 2) + ';1H' + band + text + reset).join('');
}

let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await cdp.evaluate('window.k=window.__plug.kernel; k.getApi().spaceNew({name:"Row edge"})');
  await cdp.waitFor('k.getActiveContext().spaceEntry?.space.name==="Row edge"');
  await cdp.evaluate(`k.dispatchAction('pane.split:right',{argv:['node','-e','process.stdin.resume();console.log("edge-ready")']})`);
  await cdp.waitFor('document.body.textContent.includes("edge-ready")');
  await cdp.evaluate('window.s=k.manager.records.get(k.getActiveContext().address).surface; true');
  for (const [width, zoom] of [[1400, 1], [940, 1], [1400, 1.1], [940, 0.9]]) {
    await cdp.evaluate(`window.plugTest.setWindowSize(${width},800); k.setSettings({zoom:${zoom}})`);
    await sleep(650);
    // Use the mounted grid's exact width, independent of ConPTY resize timing.
    const cols = await cdp.evaluate('s.core.getCols()');
    await cdp.evaluate(`s.write(${JSON.stringify(fixture(cols))})`);
    await cdp.waitFor('s.element.textContent.includes("Overview")');
    const { rows, cell, scale } = await cdp.evaluate(`({
      rows: [...s.element.querySelectorAll('.term-row:not(.term-scrollback-row)')].slice(0,7)
        .map(r=>r.getBoundingClientRect().toJSON()),
      cell:s.getCellSize()[0],scale:devicePixelRatio
    })`);
    const png = decodePng(await cdp.screenshot(join(resultsDir, 'row-edge-' + width + '-' + zoom + '.png')));
    const pixel = (line, x) => {
      const row = rows[line - 1];
      const y = Math.floor(scale * (row.top + row.height / 2));
      const i = (png.width * y + x) * 4;
      return [...png.data.subarray(i, i + 3)];
    };
    // Chromium dithers gradient pixels by one RGB level at fractional zoom.
    const isGray = rgb => rgb.every((v, i) => Math.abs(v - [51, 54, 58][i]) <= 1);
    const xAt = col => Math.floor(scale * (rows[2].left + col * cell));
    // Chromium rounds the painted edge at fractional zoom. Use the uniform
    // reference row to locate its last physical pixel, then scan the join.
    let right = Math.ceil(scale * rows[2].right);
    while (right > xAt(cols - 1) && !isGray(pixel(2, right))) right--;
    console.log(width, zoom, cols, 'columns, spare pixels', right + 1 - xAt(cols));
    assert.ok(right >= xAt(cols), 'fixture must leave spare pixels');
    for (let x = xAt(cols - 1); x <= right; x++) {
      for (const line of [3, 4, 7]) assert.ok(isGray(pixel(line, x)), 'right edge of line ' + line);
      assert.deepEqual(pixel(5, x), pixel(1, x));
    }
    assert.ok(isGray(pixel(6, right)));
    assert.deepEqual(pixel(3, xAt(2.5)), [88, 88, 88]);
    assert.ok(isGray(pixel(3, xAt(1))));
    // Redraw the same row with a default-colored tail. A recycled row must
    // lose its previous edge even when both frames have mixed backgrounds.
    await cdp.evaluate(`s.write(${JSON.stringify('\x1b[3;1H' + band + 'Changed' + reset + ' '.repeat(cols - 7))})`);
    await cdp.waitFor('s.element.textContent.includes("Changed")');
    assert.equal(await cdp.evaluate(`s.element.querySelectorAll('.term-row:not(.term-scrollback-row)')[2].style.backgroundImage`), '');
  }
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
