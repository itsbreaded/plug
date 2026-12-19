import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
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
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('.plug-settings-tab')].some(b=>b.textContent.trim()==='Terminal')"), false);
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
  await cdp.evaluate("window.api=__plug.kernel.getApi();api.openOverlay('settings:appearance')");
  await cdp.waitFor("!!document.querySelector('#plug-image-theme')");
  const original = await cdp.evaluate('api.getState().themeId');
  await cdp.evaluate("api.setSettings({terminalBackgrounds:{...api.getState().settings.terminalBackgrounds,'machine:other':{kind:'plain'},'space:other':{kind:'plain'}}})");
  const image = new PNG({width:64,height:64});
  for(let i=0;i<image.data.length;i+=4)
    image.data.set(i%256<190 ? [22,42,65,255] : [249,102,7,255],i);
  const path = join(run.runDir,'Harbor.png');
  writeFileSync(path, PNG.sync.write(image));
  const doc = await cdp.send('DOM.getDocument');
  const input = await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#plug-theme-image-file'});
  await cdp.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path]});
  await cdp.waitFor("!!document.querySelector('#plug-create-theme')");
  assert.equal(await cdp.evaluate('api.getState().themeId'),original);
  for(const width of [1280,650]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false});
    await cdp.evaluate("document.querySelector('.plug-background-preview').scrollIntoView({block:'center'})");
    await sleep(200);
    assert(await cdp.evaluate("Array.from(document.querySelectorAll('.plug-settings-content, .plug-settings-pad')).every(e => e.scrollWidth <= e.clientWidth)"));
    await cdp.screenshot(join(run.screensDir,'palette'+width+'.png'));
  }
  await cdp.evaluate("document.querySelector('#plug-create-theme').click()");
  await cdp.waitFor("api.getState().theme.name==='Harbor'");
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  const id = await cdp.evaluate('api.getState().themeId');
  const saved = JSON.parse(readFileSync(join(run.appHome,'themes',id+'.json'),'utf8'));
  assert.deepEqual(saved.terminalBackground, {kind:'image',path,opacity:0.25,fit:'cover'});
  assert.equal(saved.ansi.length,16);
  assert.deepEqual(await cdp.evaluate('api.getState().settings.terminalBackgrounds'), {
    'machine:other':{kind:'plain'}, 'space:other':{kind:'plain'},
  });
  assert.equal(await cdp.evaluate(surface + '.dataset.instanceId'),instance);
  await cdp.evaluate("api.openOverlay(null)");
  await sleep(200);
  await cdp.screenshot(join(run.screensDir,'applied.png'));
  await cdp.evaluate(`api.setSettings({theme:${JSON.stringify(original)}})`);
  await cdp.waitFor('!'+layer);
  await cdp.evaluate(`api.setSettings({theme:${JSON.stringify(id)}})`);
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  await host.close();
  host = await launchApp(run);
  await host.cdp.waitFor("__plug.kernel.getState().theme.name==='Harbor'");
  await host.cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
