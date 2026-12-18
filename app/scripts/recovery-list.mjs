import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-recovery-list' });
run.env.PLUG_BACKGROUND_TEST = '1';
const dir = join(run.appHome, 'mods', 'long-list');
mkdirSync(dir, { recursive: true });
copyFileSync(join(appDir, 'packages/default-bundle/mods/session-restoration/recovery-list.mjs'), join(dir, 'recovery-list.mjs'));
writeFileSync(join(dir, 'mod.json'), JSON.stringify({
  id: 'long-list', title: 'Session Restoration',
  description: 'Recovery list fixture.\n' + 'Long description with plenty of detail. '.repeat(40) + 'x'.repeat(300),
}));
writeFileSync(join(dir, 'main.js'), `
  import { RecoveryList } from './recovery-list.mjs';
  const panes = Array.from({length:253}, (_, i) => ({
    machine:null, paneId:String(i), address:'t'+i, status:['kept','not_kept','finished','unknown'][i%4],
    space:i === 2 ? 'LongFolder'.repeat(35) : 'Workspace '+(i+1),
  }));
  export default { panels: { report: { slot:'plugin.info', title:'Recovery list',
    render: ctx => ctx.React.createElement(RecoveryList, {ctx, panes})
  } } };
`);
await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run);
  const { cdp } = host;
  console.log(run.screensDir);
  const ev = code => cdp.evaluate(code);
  await ev("window.api=__plug.kernel.getApi(); window.$=s=>document.querySelector(s); api.openOverlay('settings:plugins'); true");
  await cdp.waitFor("!!$('[data-plugin-id=long-list] .plug-plugin-info-button')");
  for (const [width,height] of [[1280,800],[440,540]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await ev("$('[data-plugin-id=long-list] .plug-plugin-info-button').click()");
    await cdp.waitFor("!!$('dialog[open] li')");
    assert.equal(await ev("!!$('dialog .plug-modal-body button, dialog .plug-modal-body input')"),false);
    await ev(`window.body=$('dialog .plug-modal-body'); window.header=$('dialog .plug-modal-head');
      window.headerTop=header.getBoundingClientRect().top;
      body.scrollTop=body.scrollHeight;true`);
    await sleep(100);
    assert.equal(await ev("body.querySelectorAll('li').length"),253);
    assert.deepEqual(await ev("[...body.querySelectorAll('li')].slice(0,4).map(row=>row.lastElementChild.innerText.trim())"),
      ['Enabled','Off','Finished','Unknown']);
    assert.equal(await ev("body.querySelector('li').offsetHeight <= 32"),true);
    assert.equal(await ev('body.scrollWidth <= body.clientWidth && body.scrollTop > 0 && header.getBoundingClientRect().top === headerTop'),true);
    assert.equal(await ev("body.querySelector('li:last-child').getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom + 1"),true);
    await cdp.screenshot(join(run.screensDir,'bottom-'+width+'.png'));
    await ev("body.querySelector('li').scrollIntoView({block:'start'}); true");
    await sleep(100);
    await cdp.screenshot(join(run.screensDir,'long-'+width+'.png'));
    await ev("$('dialog .plug-modal-close').click()");
    await cdp.waitFor("!$('dialog')");
  }
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
