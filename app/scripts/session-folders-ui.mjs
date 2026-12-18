import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-folders' });
run.env.PLUG_BACKGROUND_TEST = '1';
let host;
try {
  await startIsolatedCore(run);
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  console.log(run.screensDir);
  await ev(`window.api=window.__plug.kernel.getApi();
    window.$=s=>document.querySelector(s);
    api.setSettings({theme:'cyberpunk'})`);
  await ev("api.openOverlay('settings:plugins')");
  const gear = `$('[data-plugin-id=harness-support] button[aria-label="Harness Support settings"]')`;
  await cdp.waitFor('!!'+gear);
  await ev(gear+'.click()');
  await cdp.waitFor("!!$('.plug-session-folders input')");
  await ev(`window.switchHarness=value=>{
    const select=$('.folder-target label:last-child select');
    select.value=value;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }; switchHarness('omp')`);
  await cdp.waitFor("$('.folder-paths').textContent.includes('.omp')");
  for (const width of [1280,680,440]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(120);
    await cdp.screenshot(join(run.screensDir,'folders-'+width+'.png'));
    const layout = await ev(`(()=>{
      const c=$('.plug-session-folders');
      const [machine,harness]=c.querySelectorAll('select');
      return {overflow:c.scrollWidth-c.clientWidth, height:c.offsetHeight, paired:machine.offsetTop===harness.offsetTop};
    })()`);
    assert.equal(layout.overflow,0);
    assert.equal(layout.paired,width>440);
    if (width===1280) assert(layout.height<330);
  }
  await ev(`const field=$('.plug-session-folders input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'relative');
    field.dispatchEvent(new Event('input',{bubbles:true}))`);
  await cdp.waitFor("!$('.folder-add').disabled");
  await ev("$('.folder-add').click()");
  await cdp.waitFor("!!$('.plug-session-folders [role=alert]')");
  await ev("switchHarness('pi')");
  await cdp.waitFor("!$('.plug-session-folders [role=alert]') && !$('.plug-session-folders input').value");
  console.log('Session folder checks passed');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
