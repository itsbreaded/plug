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
      assert.equal(info[0],0,name);
    }
  }
  await wait("!$('.plug-key-cap').disabled");
  assert.equal(await ev("!!$('.plug-settings-content textarea') || $('.plug-settings-content').textContent.includes('keys.json')"),false);
  await ev(`window.keyRow=id=>$('[data-action="'+id+'"]');
    window.record=(key,code)=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
      key,code,ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true
    }));
    window.filterKeys=text=>{
      const input=$('.plug-settings-search-input');
      input.value=text;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    };true`);
  const start = async (id,button='.plug-key-cap') => {
    await ev("keyRow('"+id+"').querySelector('"+button+"').click()");
    await wait("!!$('.plug-record') && document.activeElement === $('.plug-record')");
  };
  await start('tab.new');
  await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))");
  await wait("!$('.plug-record') && !!$('.plug-shortcuts')");
  await start('tab.new');
  await ev("record('P','KeyP')");
  await wait("$('.plug-key-edit .primary')?.textContent.trim()==='Reassign'");
  assert.match(await ev("$('.plug-key-edit').textContent"),/Command palette/);
  await cdp.screenshot(join(run.screensDir,'conflict.png'));
  await ev("$('.plug-key-edit .primary').click()");
  await wait("api.getState().keys.global['ctrl-shift-p']==='tab.new' && !$('.plug-record')");
  const saved = await ev("api.bridge.getKeys()");
  assert.equal(saved.global['ctrl-shift-p'],'tab.new');
  assert.equal(saved.global['ctrl-shift-t'],undefined);
  await ev("filterKeys('Ctrl + V')");
  await wait("document.querySelectorAll('.plug-key-entry').length===1 && !!keyRow('terminal.paste_image')");
  await start('terminal.paste_image');
  await ev("$('.plug-key-edit .danger').click()");
  await wait("!api.getState().keys.terminal['ctrl-v']");
  assert.equal((await ev("api.bridge.getKeys()")).terminal['ctrl-v'],undefined);
  await ev("filterKeys('')");
  await wait("!!keyRow('sidebar.toggle')");
  await start('sidebar.toggle','.plug-key-add');
  await ev("record('Y','KeyY')");
  await wait("$('.plug-key-edit .primary')?.disabled===false");
  await ev("$('.plug-key-edit .primary').click()");
  await wait("api.getState().keys.global['ctrl-shift-y']==='sidebar.toggle'");
  const before = await ev("api.getState().settings.sidebarCollapsed");
  await ev("api.openOverlay(null)");
  await wait("!$('.plug-settings-tab')");
  await ev("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Y',code:'KeyY',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))");
  await wait("api.getState().settings.sidebarCollapsed !== "+before);
  await ev("api.openOverlay('settings:keys')");
  await wait("!!$('.plug-key-tools button') && !$('.plug-key-tools button').disabled");
  await ev("$('.plug-key-tools button').click()");
  await wait("!!$('.plug-shortcuts .primary')");
  await ev("$('.plug-shortcuts .primary').click()");
  await wait("api.getState().keys.global['ctrl-shift-p']==='app.palette'");
  assert.deepEqual(await ev("api.bridge.getKeys()"),await ev("api.bridge.getKeys(true)"));
  console.log('Shortcut editing passed');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
