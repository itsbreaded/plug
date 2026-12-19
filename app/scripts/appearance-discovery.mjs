import assert from 'node:assert/strict';
import { copyFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, deriveLayout, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({prefix:'plug-appearance'});
run.env.PLUG_BACKGROUND_TEST = '1';
const bundle = join(appDir, 'packages', 'default-bundle');
const layout = join(run.appHome, 'layouts', 'test-layout.js');
const theme = join(run.appHome, 'themes', 'test-theme.json');
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const {cdp} = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code);
  console.log(run.screensDir);
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.state=()=>k.getState();
    window.pick=kind=>document.querySelector('#plug-user'+kind);
    window.has=(kind,id)=>[...pick(kind).options].some(o=>o.value===id);
    window.choose=(kind,id)=>{pick(kind).value=id;pick(kind).dispatchEvent(new Event('change',{bubbles:true}))};
    window.folders=[]; api.openFolder=async kind=>folders.push(kind);
    api.setSettings({disabledMods:['layout:default','theme:dark','layout:test-layout','theme:test-theme','test-theme','plugin:example']})`);
  await ev("api.openOverlay('settings:mods'); true");
  await wait("!!pick('Layouts') && !!pick('Themes')");
  assert.deepEqual(await ev("[...document.querySelectorAll('.plug-settings-tab')].map(b=>b.textContent.trim())"),
    ['Appearance','Notifications','Plugins','Machines','Key Bindings','Updates','About']);
  assert(await ev("has('Layouts','default') && has('Themes','dark')"));
  assert.deepEqual(await ev("document.querySelectorAll('.plug-appearance-picker button').forEach(b=>b.click()); folders"), ['userLayouts','userThemes']);
  writeFileSync(layout, deriveLayout(run, 'test-layout'));
  copyFileSync(join(bundle,'themes','light.json'),theme);
  await wait("has('Layouts','test-layout') && has('Themes','test-theme')");
  await ev("choose('Themes','test-theme')");
  await wait("state().themeId==='test-theme'");
  await ev("choose('Layouts','test-layout')");
  await wait("state().layout.id==='test-layout' && !state().layout.loading && !state().overlay");
  assert(await ev("state().settings.disabledMods.includes('test-theme')"));
  const blocked = await ev("Promise.all(['layout','theme'].map(kind=>api.toggleMod(kind,'default').then(()=>false,()=>true)))");
  assert.deepEqual(blocked,[true,true]);
  unlinkSync(theme);
  await wait("state().themeId==='dark'");
  unlinkSync(layout);
  await wait("state().layout.id==='default' && !state().layout.loading");
  await ev("api.openOverlay('settings'); true");
  await wait("!!pick('Layouts') && !has('Layouts','test-layout') && !has('Themes','test-theme')");
  assert(await ev("pick('Layouts').value==='default' && pick('Themes').value==='dark'"));
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(200);
    assert(await ev("[...document.querySelectorAll('.plug-appearance-picker')].every(p=>p.scrollWidth<=p.clientWidth)"));
    await cdp.screenshot(join(run.screensDir,width+'.png'));
  }
  await ev("api.toggleMod('plugin','example')");
  assert(await ev("!state().settings.disabledMods.includes('plugin:example')"));
  await ev("api.toggleMod('plugin','example')");
  assert(await ev("state().settings.disabledMods.includes('plugin:example')"));
  console.log('Appearance discovery, removal, fallbacks, folder routing and plugin toggles passed');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
