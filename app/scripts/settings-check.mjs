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
  await ev("api.openOverlay('settings:appearance')");
  await wait("!!$('.plug-settings-search-input') && !!$('.plug-appearance')");
  const search = async (query,first) => {
    await ev(`(() => {
      const input=$('.plug-settings-search-input');
      input.value=${JSON.stringify(query)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await sleep(120);
    const titles = await ev("[...document.querySelectorAll('.plug-settings-result-title')].map(node=>node.textContent)");
    assert.equal(titles[0],first,query+' returned '+JSON.stringify(titles.slice(0,5)));
  };
  await search('Machines','Machines');
  assert.equal(await ev("[...document.querySelectorAll('.plug-settings-result-sub')].slice(1).every(row=>row.textContent.startsWith('Machines'))"),true);
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(100);
    await cdp.screenshot(join(run.screensDir,'search-machines-'+width+'.png'));
  }
  await ev("$('.plug-settings-search-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await wait("!!$('.plug-machines') && !$('.plug-settings-search-input').value");
  for (const name of ['Appearance','Terminal','Plugins','Key Bindings','About']) await search(name,name);
  await search('  maCHine  ','Machines');
  await search('  CONFIG   ssh ', 'From SSH config');
  await search('size font','Terminal font size');
  await search('pane-focus','Pane focus animation');
  await search('keybindings','Key Bindings');
  await search('zoom','Zoom');
  await search('startup guidance', 'About Harness Support');
  await ev(`window.infoHeights = new Set();
    window.infoObserver = new MutationObserver(() => {
      const dialog = $('dialog.plug-plugin-info[open]');
      if (dialog) infoHeights.add(dialog.offsetHeight);
    });
    infoObserver.observe(document.body, { subtree:true, childList:true, attributes:true, attributeFilter:['open'] });
    true`);
  await ev("$('.plug-settings-result').click()");
  await wait("!!$('dialog.plug-plugin-info[open]') && $('dialog').textContent.includes('Manual guidance')");
  const heights = await ev("infoObserver.disconnect(); [...infoHeights]");
  assert.equal(heights.length, 1, 'Harness Support changed height while opening: ' + heights);
  const initialTheme = await ev("api.getState().settings.theme");
  const oldSurface = await ev("getComputedStyle($('dialog')).backgroundColor");
  await ev("api.setSettings({theme:'cyberpunk'})");
  await wait("getComputedStyle($('dialog')).backgroundColor !== " + JSON.stringify(oldSurface));
  await cdp.screenshot(join(run.screensDir, 'plugin-info-theme.png'));
  await ev("$('dialog .plug-modal-close').click()");
  await wait("!$('dialog') && $('.plug-settings-search-input').value==='startup guidance'");
  await ev("api.setSettings({theme:" + JSON.stringify(initialTheme) + "})");
  await search('nonsense-xyz',undefined);
  await ev("clickTab('Key Bindings')");
  await search('Machines','Machines');
  await search('Command palette','Command palette');
  await ev("$('.plug-settings-result').click()");
  await wait("!!$('[data-action=\"app.palette\"]') && document.querySelectorAll('.plug-key-entry').length===1");
  await ev("clickTab('Appearance')");
  console.log('Settings search passed');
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
  await ev(`window.fontListRequested=false;
    const original=window.queryLocalFonts?.bind(window);
    window.queryLocalFonts=()=>new Promise((resolve,reject)=>{
      window.fontListRequested=true;
      window.releaseFonts=()=>original ? original().then(resolve,reject) : reject(new Error('Font list unavailable'));
    }); true`);
  await ev("clickTab('Terminal')");
  await wait("!!$('.plug-font-reset') && !$('.plug-font-reset').disabled");
  const defaults = await ev("api.bridge.getSettings(true)");
  const firstLabel = await ev("$('.plug-font-trigger span').textContent");
  assert.match(firstLabel,/^Default \(.+\)$/);
  assert.equal(await ev('fontListRequested'), false);
  await ev("$('.plug-font-trigger').click()");
  await wait('fontListRequested');
  assert.equal(await ev("$('#plug-font-list [aria-selected=true] span')?.textContent"),firstLabel);
  await ev('releaseFonts(); true');
  await wait("document.querySelectorAll('#plug-font-list [role=option]').length>2");
  assert.equal(await ev("$('.plug-font-trigger span').textContent"),firstLabel);
  const fonts = await ev("[...document.querySelectorAll('#plug-font-list span')].map(s=>s.textContent)");
  console.log('Font choices',fonts);
  assert(!fonts.includes('Arial'));
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(150);
    await cdp.screenshot(join(run.screensDir,'font-picker-'+width+'.png'));
    assert.equal(await ev("$('.plug-settings-content').scrollWidth-$('.plug-settings-content').clientWidth"),0);
  }
  await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
  await wait("!$('.plug-font-menu') && !!$('.plug-font-trigger')");
  await ev("$('.plug-font-trigger').click()");
  await wait("!!$('.plug-font-menu input')");
  const choice = fonts.includes('Consolas') ? 'Consolas' : fonts[2];
  await ev(`const searchFont=$('.plug-font-menu input');searchFont.value=${JSON.stringify(choice)};
    searchFont.dispatchEvent(new Event('input',{bubbles:true}))`);
  await wait("$('#plug-font-list span')?.textContent==="+JSON.stringify(choice));
  await ev("$('#plug-font-list [role=option]').click()");
  await ev(`$('[aria-label="Increase font size"]').click()`);
  await wait("$('.plug-font-sample').style.fontSize==='"+(defaults.terminalFontSize+1)+"px'");
  assert((await ev("$('.plug-font-sample').style.fontFamily")).includes(choice));
  await ev("$('.plug-settings-actions .primary').click()");
  await wait("api.getState().settings.terminalFontSize==="+(defaults.terminalFontSize+1));
  assert((await ev("api.bridge.getSettings()")).terminalFontFamily.includes(choice));
  await ev("api.openOverlay(null)");
  await wait("!$('.plug-settings-tab')");
  await ev("api.openOverlay('settings:terminal')");
  await wait("$('.plug-font-trigger span')?.textContent==="+JSON.stringify(choice));
  await ev("$('.plug-font-reset').click()");
  await wait("$('.plug-font-trigger span').textContent.startsWith('Default')");
  await ev("$('.plug-settings-actions .primary').click()");
  await wait("api.getState().settings.terminalFontSize==="+defaults.terminalFontSize);
  assert.equal((await ev("api.bridge.getSettings()")).terminalFontFamily,defaults.terminalFontFamily);
  console.log('Font picker passed');
  await ev("clickTab('Key Bindings')");
  await wait("!!$('.plug-key-cap')");
  await wait("!$('.plug-key-cap').disabled");
  assert.equal(await ev("!!$('.plug-settings-content textarea') || $('.plug-settings-content').textContent.includes('keys.json')"),false);
  await ev(`window.keyRow=id=>$('[data-action="'+id+'"]');
    window.record=(key,code)=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
      key,code,ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true
    }));
    window.filterKeys=text=>{
      const input=$('.plug-key-tools .plug-input');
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
