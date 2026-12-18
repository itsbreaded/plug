import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  countPixels,
  decodePng,
  fixturesDir,
  launchApp,
  prepareRun,
  startIsolatedCore,
  stopIsolatedCore,
} from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-kitty' });
async function assertFixturePixels(cdp, rect, filename) {
  const png = decodePng(await cdp.screenshot(join(run.runDir, filename)));
  assert.ok(countPixels(png, rect, (r, g, b) => r > 150 && g < 100 && b > 100) > 10, 'magenta image pixels must remain visible');
  assert.ok(countPixels(png, rect, (r, g, b) => r < 100 && g > 150 && b > 120) > 10, 'cyan image pixels must remain visible');
}
const gate = join(run.workDir, 'ready');
const next = join(run.workDir, 'scroll');
const redraw = join(run.workDir, 'redraw');
const program = join(run.workDir, 'fixture.cjs');
writeFileSync(program, `
  const fs = require('node:fs');
  const timer = setInterval(() => {
    if (!fs.existsSync(${JSON.stringify(gate)})) return;
    clearInterval(timer);
    process.stdout.write(fs.readFileSync(${JSON.stringify(join(fixturesDir, 'placeholder-u1.bin'))}));
    process.stdout.write('\\x1b[1;30H\\u{10eeee}\\u0305\\u0305\\x1b[10;1Hbefore\\u{10eeee}\\u0305\\u0305after');
    const repaint = setInterval(() => {
      if (!fs.existsSync(${JSON.stringify(redraw)})) return;
      clearInterval(repaint);
      process.stdout.write(fs.readFileSync(${JSON.stringify(join(fixturesDir, 'placeholder-u1.bin'))}));
      process.stdout.write('\\x1b[10;1Hbefore\\u{10eeee}\\u0305\\u0305after redraw-ready');
    }, 50);
    const scroll = setInterval(() => {
      if (!fs.existsSync(${JSON.stringify(next)})) return;
      clearInterval(scroll);
      process.stdout.write('\\x1b[11;1H' + '\\r\\n'.repeat(50) + 'history-ready');
    }, 50);
    setInterval(() => {}, 1000);
  }, 50);
`);

let app;
let core;
try {
  core = await startIsolatedCore(run);
  app = await launchApp(run);
  const { cdp } = app;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 650, deviceScaleFactor: 1, mobile: false });
  await cdp.evaluate(`window.plug.action('space.new', ${JSON.stringify({
    name: 'Kitty test', folder: run.workDir, argv: [process.execPath, program],
  })})`);
  const record = 'Object.values(window.__plug.terminalStates().surfaces).find(s => s.attached && s.initialized)';
  const surface = `(${record})?.state`;
  await cdp.waitFor(surface, { timeoutMs: 20000 });
  // Exercise the actual canvas insertion path with small synthetic allocations.
  // Keep fake descriptors and callbacks off the attached terminal.
  const cache = await cdp.evaluate(`(() => {
    const surface = [...window.__plug.kernel.manager.records.values()].find(r => r.attached).surface;
    const probe = Object.create(Object.getPrototypeOf(surface));
    const limit = 32 * 1024 * 1024;
    probe.virtualImageCache = new Map([
      ['a', { bytes: 4 }], ['b', { bytes: 4 }], ['c', { bytes: limit - 8 }],
    ]);
    probe.virtualCacheBytes = limit;
    probe.core = {
      getGraphicsState: () => ({ images: [{ imageId: 1, version: 1 }] }),
      getGraphicsImage: () => ({ width: 2, height: 1, rgba: new Uint8Array(8) }),
    };
    probe.imageCanvas(1);
    return { keys: [...probe.virtualImageCache.keys()], bytes: probe.virtualCacheBytes };
  })()`);
  assert.deepEqual(cache, { keys: ['c', '1:1'], bytes: 32 * 1024 * 1024 });
  writeFileSync(gate, '');
  await cdp.waitFor(`(${surface})?.joinedText.includes('after') && document.querySelector('.term-virtual-image') !== null`);
  const { instanceId } = await cdp.evaluate(record);
  let previousCols = 0;
  let previousWidth = 1000;
  for (const [step, width] of [1000, 670, 900, 670, 1000, 1000].entries()) {
    if (step === 5) {
      writeFileSync(redraw, '');
      await cdp.waitFor(`(${surface})?.domVisibleText.includes('redraw-ready')`);
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 650, deviceScaleFactor: 1, mobile: false });
    const rect = await cdp.waitFor(`(() => {
      if (innerWidth !== ${width}) return null;
      const state = ${surface};
      if (!state || Math.sign(state.cols - ${previousCols}) !== ${Math.sign(width - previousWidth)} && ${width !== previousWidth}) return null;
      const canvas = document.querySelector('.term-virtual-image');
      if (!canvas || !canvas.checkVisibility({ opacityProperty: true })) return null;
      const rect = canvas.getBoundingClientRect();
      return rect.width && rect.toJSON();
    })()`);
    const { state, instanceId: currentId } = await cdp.evaluate(record);
    assert.equal(currentId, instanceId, 'resize and redraw should keep the same emulator');
    if (step > 0 && step < 5) assert.notEqual(state.cols, previousCols, 'terminal grid must resize');
    console.log(`${step === 5 ? 'Redraw' : 'Viewport'} ${width}px: ${state.cols}×${state.rows}`);
    previousCols = state.cols;
    previousWidth = width;
    assert.ok(state.placeholderGlyphCount > 1, 'Ghostty still holds the placement graphemes');
    assert.match(state.domVisibleText, /before after/);
    assert.doesNotMatch(state.domVisibleText, /\u{10eeee}|\u0305/u);
    await assertFixturePixels(cdp, rect, `kitty-${step}-${width}.png`);
  }
  writeFileSync(next, '');
  await cdp.waitFor(`(${surface})?.domVisibleText.includes('history-ready')`);
  await cdp.evaluate(`document.querySelector('.wterm').scrollTop = 0`);
  const history = await cdp.waitFor(`Array.from(document.querySelectorAll('.term-scrollback-row'), row => row.textContent).find(text => text.includes('before'))`);
  assert.match(history, /before after/);
  assert.doesNotMatch(history, /\u{10eeee}|\u0305/u);
  await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
  await cdp.waitFor(`(() => {
    const terminal = ${record};
    return terminal?.instanceId !== ${JSON.stringify(instanceId)} && terminal?.state.domVisibleText.includes('history-ready');
  })()`, { label: 'history replay on a fresh emulator' });
  await cdp.evaluate(`document.querySelector('.wterm').scrollTop = 0`);
  const fresh = await cdp.waitFor(`(() => {
    const viewport = document.querySelector('.wterm');
    const row = Array.from(viewport.querySelectorAll('.term-scrollback-row'))
      .find(row => row.textContent.includes('before'));
    const canvas = viewport.querySelector('.term-virtual-image');
    if (!row || !canvas?.checkVisibility({ opacityProperty: true })) return null;
    const rect = canvas.getBoundingClientRect();
    const box = viewport.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if (rowBox.bottom <= box.top || rowBox.top >= box.bottom) return null;
    const x = Math.max(rect.left, box.left);
    const y = Math.max(rect.top, box.top);
    const width = Math.min(rect.right, box.right) - x;
    const height = Math.min(rect.bottom, box.bottom) - y;
    return width > 0 && height > 0 ? { text: row.textContent, rect: { x, y, width, height } } : null;
  })()`, { label: 'restored Kitty image in visible history without a producer redraw' });
  assert.match(fresh.text, /before after/);
  assert.doesNotMatch(fresh.text, /\u{10eeee}|\u0305/u);
  await assertFixturePixels(cdp, fresh.rect, 'kitty-fresh-history.png');
  await app.close();
  app = await launchApp(run);
  const coldCdp = app.cdp;
  await coldCdp.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 650, deviceScaleFactor: 1, mobile: false });
  const coldRecord = 'Object.values(window.__plug.terminalStates().surfaces).find(s => s.attached && s.initialized)';
  const coldSurface = `(${coldRecord})?.state`;
  await coldCdp.waitFor(coldSurface, { timeoutMs: 20000 });
  await coldCdp.waitFor(`(${coldSurface})?.domVisibleText.includes('history-ready')`);
  // The DOM can contain replay rows before the first visible frame. Exercise
  // scrolling once the user can see the live screen, including on slow hosts.
  await coldCdp.waitFor(`(() => {
    const w = document.querySelector('.wterm');
    return w && w.checkVisibility({ opacityProperty: true }) &&
      w.scrollHeight > w.clientHeight && w.scrollHeight - w.clientHeight - w.scrollTop < 5;
  })()`, { label: 'visible cold Kitty viewport with retained history' });
  await coldCdp.evaluate(`document.querySelector('.wterm').scrollTop = 0`);
  const cold = await coldCdp.waitFor(`(() => {
    const viewport = document.querySelector('.wterm');
    const row = Array.from(viewport.querySelectorAll('.term-scrollback-row'))
      .find(row => row.textContent.includes('before'));
    const canvas = viewport.querySelector('.term-virtual-image');
    if (!row || !canvas?.checkVisibility({ opacityProperty: true })) return null;
    const rect = canvas.getBoundingClientRect();
    const box = viewport.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if (rowBox.bottom <= box.top || rowBox.top >= box.bottom) return null;
    const x = Math.max(rect.left, box.left);
    const y = Math.max(rect.top, box.top);
    const width = Math.min(rect.right, box.right) - x;
    const height = Math.min(rect.bottom, box.bottom) - y;
    return width > 0 && height > 0 ? { text: row.textContent, rect: { x, y, width, height } } : null;
  })()`, { label: 'restored Kitty image after a full Plug cold launch' }).catch(async error => {
    console.error(await coldCdp.evaluate(`(() => {
      const s = ${coldSurface};
      const w = document.querySelector('.wterm');
      return { graphics: s.virtualPlaceholderState, top: w.scrollTop, height: w.scrollHeight,
        visible: w.querySelector('.term-scrollback-row')?.textContent,
        canvas: w.querySelector('.term-virtual-image')?.getBoundingClientRect().toJSON() };
    })()`));
    throw error;
  });
  await assertFixturePixels(coldCdp, cold.rect, 'kitty-cold-launch.png');
  console.log(`Kitty image pixel and glyph checks passed: ${run.runDir}`);
} finally {
  try {
    await app?.close();
  } finally {
    if (core) stopIsolatedCore(run);
  }
}
