import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix:'plug-note-prefs' });
run.env.PLUG_BACKGROUND_TEST = '1';
let host;
const ev = code => host.cdp.evaluate(code);
const wait = code => host.cdp.waitFor(code);
async function open() {
  host = await launchApp(run);
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.q=sel=>document.querySelector(sel);
    window.prefs=()=>k.getState().settings.notifications;
    window.change=(id,v)=>{const el=q('#plug-note-'+id);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))};
    api.openOverlay('settings:notifications');true`);
  await wait('!!q("#plug-note-enabled")');
}
await startIsolatedCore(run);
try {
  console.log(run.screensDir);
  await open();
  assert.equal(await ev("q('.plug-notes-page details').open"),false);
  await wait("q('#plug-note-display').options.length>3");
  for (const [width, theme] of [[1280,'dark'],[620,'light']]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride',{width,height:880,deviceScaleFactor:1,mobile:false});
    await ev(`k.setSettings({theme:'${theme}'})`);
    await wait(`k.getState().themeId==='${theme}'`);
    for (const part of ['general','events']) {
      await ev(`q('.plug-notes-page details').open=${part==='events'};
        window.pane=q('.plug-settings-content'); pane.scrollTop=${part==='events'?'pane.scrollHeight':'0'};true`);
      await sleep(180);
      assert(await ev(`[...document.querySelectorAll('.plug-settings-content,.plug-note-event,.plug-note-pair')].every(el=>el.scrollWidth<=el.clientWidth)`));
      await host.cdp.screenshot(join(run.screensDir,part+'-'+width+'.png'));
    }
  }
  await ev("q('#plug-note-enabled').click()");
  await wait("!prefs().enabled && q('.plug-note-event input').disabled");
  assert.deepEqual(await ev(`k.automation({method:'notification.show',params:{id:'muted',title:'Muted'}},
    new AbortController().signal)`), { shown:false, reason:'disabled' });
  await ev("q('#plug-note-enabled').click()");
  await wait("prefs().enabled");
  await ev("q('[aria-label=\"Agent finished on desktop\"]').click()");
  await wait("prefs().events.done?.desktop===false");
  await ev("q('[aria-label=\"Agent finished in app\"]').click()");
  await wait("prefs().events.done?.inApp===false && !prefs().events.done.desktop");
  await ev("change('duration',3)");
  await wait("prefs().duration===3");
  await ev("q('#plug-note-sticky').click()");
  await wait('prefs().sticky');
  await ev(`const input=q('.plug-settings-search-input');input.value='focused pane';
    input.dispatchEvent(new Event('input',{bubbles:true}))`);
  await wait("!!q('.plug-settings-result')");
  await ev("q('.plug-settings-result').click()");
  await wait("document.activeElement.id==='plug-note-focused' && q('.plug-notes-page details').open");
  await ev("q('#plug-note-focused').click()");
  await wait("prefs().focused");
  const saved = await ev('prefs()');
  await host.close();
  await open();
  assert.deepEqual(await ev('prefs()'),saved);
  await ev(`window.add=(key,title)=>k.addToast({title,delivered:true,category:key});
    add('blocked','Needs attention');add('blocked','Needs attention');add('exit','Exit')`);
  await wait("q('.plug-toast-count')?.textContent==='×2'");
  await ev(`window.last=q('.plug-toast:last-child'); last.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))`);
  await sleep(3400);
  assert.equal(await ev('k.getState().toasts.length'),2,'hover and sticky survive expiry');
  await ev("last.dispatchEvent(new MouseEvent('mouseout',{bubbles:true}))");
  await wait("k.getState().toasts.length===1 && !!q('.plug-toast-count')");
  await ev("q('.plug-toast-close').click()");
  await wait("!q('.plug-toast')");
  await ev("change('limit',2)");
  await wait('prefs().limit===2');
  await ev("q('#plug-note-group').click()");
  await wait("!prefs().group");
  await ev("add('done','One');add('exit','Two');add('exit','Two')");
  await wait("document.querySelectorAll('.plug-toast').length===2");
  assert.deepEqual(await ev('k.getState().toasts.map(t=>t.title)'),['Two','Two']);
  console.log('Notification preferences passed');
} finally {
  try { await host?.close(); } finally { await stopIsolatedCore(run); }
}
