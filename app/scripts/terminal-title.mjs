import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-title-rate' });
run.env.PLUG_BACKGROUND_TEST = '1';
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  const fixture = `
    process.stdout.write('\\x1b]7501;state=working:app=codex\\x07');
    let frame = 0;
    setInterval(() => process.stdout.write('\\x1b]0;RateProbe ' + (++frame) + '\\x07'), 80);
  `;
  const created = await cdp.evaluate(`plug.action('space.new', ${JSON.stringify({
    name: 'Probe', folder: run.workDir, argv: [process.execPath, '-e', fixture],
  })})`);
  await cdp.evaluate(`__plug.kernel.selectSpace(${JSON.stringify(created.spaceId)}); __plug.kernel.setOverlay('palette')`);
  await cdp.waitFor('!!document.querySelector(".plug-palette-input")');
  await cdp.evaluate(`(() => {
    const input = document.querySelector('.plug-palette-input');
    input.value = 'RateProbe';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const selectors = ['.plug-pane-title', '.plug-agent-title', '.plug-palette-item span'];
  await cdp.waitFor(`${JSON.stringify(selectors)}.every(s => document.querySelector(s)?.textContent.startsWith('RateProbe '))`);
  for (const width of [1300, 940]) {
    await cdp.evaluate(`plugTest.setWindowSize(${width}, 780)`);
    const frames = await cdp.evaluate(`new Promise(resolve => {
      const selectors = ${JSON.stringify(selectors)};
      const history = selectors.map(() => []);
      const start = performance.now();
      function sample() {
        selectors.forEach((selector, index) => {
          const text = document.querySelector(selector)?.textContent;
          const frame = Number(text?.split(' ')[1]);
          if (frame !== history[index].at(-1)) history[index].push(frame);
        });
        if (performance.now() - start < 2000) requestAnimationFrame(sample);
        else resolve(history);
      }
      sample();
    })`);
    console.log(width, frames.map(series => series.length), run.screensDir);
    for (const series of frames) {
      assert.ok(series.length >= 12, 'Title changes still limited by polling');
      assert.ok(series.every((n, i) => n > (series[i - 1] ?? 0)), 'Title moved backwards or disappeared');
    }
    await cdp.screenshot(join(run.screensDir, 'titles-' + width + '.png'));
  }
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
