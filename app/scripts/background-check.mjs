import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun();
run.env.PLUG_BACKGROUND_TEST = '1';
console.log(run.screensDir);
await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run);
  const { cdp } = host;
  const surface = "document.querySelector('.terminal-surface')";
  const layer = "document.querySelector('.plug-terminal-wrap > .plug-terminal-backdrop')";
  const preview = "document.querySelector('.plug-background-preview .plug-terminal-backdrop')";
  if (!await cdp.evaluate('!!' + surface)) await cdp.evaluate("window.__plug.kernel.getApi().spaceNew({ name: 'Backdrop' })");
  await cdp.waitFor('!!' + surface);
  const instance = await cdp.evaluate(surface + '.dataset.instanceId');
  await cdp.evaluate("window.__plug.dispatchAction('app.settings')");
  await cdp.waitFor("!!document.querySelector('.plug-settings-tab')");
  await cdp.evaluate("[...document.querySelectorAll('.settings-modal button')].find(b => b.textContent.trim() === 'Terminal').click()");
  const choose = (id, value) => cdp.evaluate(`(() => {
    const select = document.querySelector('#plug-background-' + '${id}');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  const save = () => cdp.evaluate("document.querySelector('.plug-background-preview + div button').click()");
  await cdp.waitFor("!!document.querySelector('#plug-background-kind')");
  await choose('kind', 'gradient');
  await cdp.waitFor(preview + "?.style.backgroundImage.includes('gradient')");
  await save();
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('gradient')");
  assert.equal(await cdp.evaluate('getComputedStyle(' + surface + ').backgroundColor'), 'rgba(0, 0, 0, 0)');
  const file = join(run.screensDir, 'sample.png');
  await cdp.screenshot(file);
  await choose('scope', 'space');
  await choose('kind', 'image');
  const {root} = await cdp.send('DOM.getDocument');
  const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId, selector:'#plug-background-file'});
  const invalid = join(run.screensDir, 'invalid.png');
  writeFileSync(invalid, 'invalid');
  await cdp.send('DOM.setFileInputFiles', {nodeId, files:[invalid]});
  await cdp.waitFor("!!document.querySelector('.plug-background-preview [role=alert]')");
  assert(await cdp.evaluate("document.querySelector('.plug-background-preview + div button').disabled"));
  await cdp.send('DOM.setFileInputFiles', {nodeId, files:[file]});
  await cdp.waitFor(preview + "?.style.backgroundImage.includes('blob:')");
  await save();
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  for (const width of [1280, 650]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    await cdp.evaluate("document.querySelector('.plug-background-preview').scrollIntoView({block:'center'})");
    await sleep(250);
    assert(await cdp.evaluate("Array.from(document.querySelectorAll('.plug-settings-content, .plug-settings-pad')).every(e => e.scrollWidth <= e.clientWidth)"));
    await cdp.screenshot(join(run.screensDir, width + '.png'));
  }
  for (const [fit, size] of [['contain', 'contain'], ['stretch', '100% 100%'], ['tile', 'auto']]) {
    await cdp.evaluate(`(() => {
      const select = document.querySelector('#plug-background-file').parentElement.parentElement.querySelector('select');
      select.value = '${fit}';
      select.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await cdp.waitFor(preview + ".style.backgroundSize === '" + size + "'");
  }
  await choose('kind', 'inherit');
  await save();
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('gradient')");
  assert.equal(await cdp.evaluate(surface + '.dataset.instanceId'), instance);
  await cdp.evaluate("window.__plug.kernel.getApi().openOverlay(null)");
  await sleep(200);
  await cdp.screenshot(join(run.screensDir, 'gradient.png'));
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
