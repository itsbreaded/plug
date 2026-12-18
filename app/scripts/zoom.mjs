import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { decodePng, launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-zoom' });
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ zoom: 1.1 }));
const fixture = String.raw`
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdout.write('\x1b[?1049h');
  function draw() {
    const { rows, columns } = process.stdout;
    const block = Array.from({ length: rows - 3 }, (_, i) =>
      '\x1b[' + (i + 2) + ';1H\x1b[48;2;51;54;58m' +
      ('Message ' + (i + 1)).padEnd(columns - (i < rows / 2 ? 0 : 4)) + '\x1b[0m'
    ).join('');
    process.stdout.write('\x1b[2J\x1b[HGrid ' + columns + 'x' + rows +
      block +
      '\x1b[' + rows + ';1H> testing terminal harnesses');
  }
  draw();
  setInterval(draw, 150);
`;

let host, core;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const ev = (expr) => cdp.evaluate(expr);
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev('window.plugTest.setWindowSize(1400,900)');
  await ev('window.k=window.__plug.kernel; k.getApi().spaceNew({name:"Zoom"})');
  await cdp.waitFor('k.getActiveContext().spaceEntry?.space.name==="Zoom"');
  await ev(`k.dispatchAction('pane.split:right',{argv:${JSON.stringify(['node', '-e', fixture])}})`);
  await cdp.waitFor('document.querySelector(".term-cursor") && document.body.textContent.includes("harnesses")');
  await ev(`window.measure=()=>{
    const el=k.manager.records.get(k.getActiveContext().address).surface.element;
    const cursor=el.querySelector('.term-cursor');
    const row=cursor?.closest('.term-row');
    if(!row?.textContent.includes('harnesses')) return null;
    const range=document.createRange();
    // Measure the glyph run itself, since a fixed-width span can hide cursor drift.
    const text=cursor.previousSibling?.lastChild;
    if(text?.nodeType!==Node.TEXT_NODE || !text.data.endsWith('harnesses')) return null;
    range.selectNodeContents(text);
    const gap=el.getBoundingClientRect().bottom-row.getBoundingClientRect().bottom-parseFloat(getComputedStyle(el).paddingBottom);
    const lines=el.querySelectorAll('.term-row:not(.term-scrollback-row)');
    const first=lines[1].getBoundingClientRect();
    const last=lines[lines.length-3].getBoundingClientRect();
    return {gap, height:row.getBoundingClientRect().height,
      x:first.left+first.width/2, top:first.top, bottom:last.bottom,
      drift:cursor.getBoundingClientRect().left-range.getBoundingClientRect().right,
      scale:devicePixelRatio,grid:el.textContent.match(/Grid [0-9]+x[0-9]+/)?.[0]};
  };true`);
  // Scan across every row boundary in the blank part of the gray message band.
  function checkBand(png, m) {
    const x = Math.round(m.x * m.scale);
    for (let y = Math.ceil(m.top * m.scale) + 1; y < Math.floor(m.bottom * m.scale) - 1; y++) {
      const i = 4 * (y * png.width + x);
      assert.deepEqual([...png.data.subarray(i, i + 3)], [51, 54, 58], `seam at ${x},${y} scale ${m.scale}`);
    }
  }
  let base;
  for (const zoom of [1.1,1,0.7,0.8,0.9,1.05,1.1,1.2,1.3,1.4,1.5,1.6,1.1]) {
    if (base) await ev(`k.setSettings({zoom:${zoom}})`);
    await sleep(650);
    await cdp.waitFor('!!measure()', {label:'fullscreen prompt'});
    const m=await ev('measure()');
    base ??= m.scale/zoom;
    console.log(zoom,m);
    assert.ok(Math.abs(m.scale/base-zoom)<0.001);
    assert.ok(m.gap>=-1 && m.gap<m.height+1);
    assert.ok(Math.abs(m.drift)<1);
    checkBand(decodePng(await cdp.screenshotBytes()), m);
  }
  for (const width of [1400,900]) {
    await ev(`window.plugTest.setWindowSize(${width},900)`);
    await sleep(650);
    const png = decodePng(await cdp.screenshot(join(resultsDir, 'zoom-'+width+'.png')));
    checkBand(png, await ev('measure()'));
  }
} finally {
  try { await host?.close(); } finally { if(core) stopIsolatedCore(run); }
}
