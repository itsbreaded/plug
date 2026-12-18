import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix:'plug-settings' });
run.env.PLUG_BACKGROUND_TEST = '1';
await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code);
  console.log(run.screensDir);
  await ev(`window.k=__plug.kernel; window.api=k.getApi();
    window.$=s=>document.querySelector(s);
    window.clickTab=name=>[...document.querySelectorAll('.plug-settings-tab')].find(b=>b.textContent===name).click();
    api.openOverlay('settings'); true`);
  await wait("!!$('.plug-settings-tab')");
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    for (const name of ['Appearance','Terminal','Plugins','Machines','About','Key Bindings']) {
      await ev("clickTab('"+name+"')");
      await sleep(150);
      await cdp.screenshot(join(run.screensDir,name+'-'+width+'.png'));
      const info = await ev("(()=>{const c=$('.plug-settings-content');return [c.scrollWidth-c.clientWidth,c.scrollHeight-c.clientHeight]})()");
      console.log(width,name,info);
    }
  }
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
