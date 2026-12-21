import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix:'plug-settings' });
run.env.PLUG_BACKGROUND_TEST = '1';
const fixturePlugin = join(run.appHome, 'mods', 'settings-fixture');
mkdirSync(fixturePlugin, { recursive: true });
writeFileSync(join(fixturePlugin, 'mod.json'), JSON.stringify({ id: 'settings-fixture', title: 'Settings fixture', description: 'Fixture summary.\nExtra fixture information.' }));
writeFileSync(join(fixturePlugin, 'main.js'), `export default {
  activate() { if (window.holdReload) return new Promise(resolve => { window.finishReload = resolve; }); },
  settings: [{ key: 'sample', label: 'Sample setting', type: 'boolean', default: false }],
  panels: {
    preferences: {
      slot: 'settings.plugin',
      title: 'Fixture preferences',
      render: ctx => ctx.React.createElement('p', { id: 'fixture-preferences' }, 'Fixture preferences')
    }
  }
};`);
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
  assert.doesNotMatch(await ev("$('.plug-appearance').textContent"), /show sidebar/i);
  assert.equal(await ev("!!$('#plug-notification-sounds')"), false);
  await ev("clickTab('Notifications')");
  await wait("!!$('#plug-notification-sounds')");
  const events = ['done', 'blocked', 'error', 'exit'];
  const options = ['System', 'Chime', 'Droplet', 'Pulse', 'Knock', 'Warning', 'Fade', 'Silent'];
  for (const event of events) {
    assert.deepEqual(await ev(`[...$('#plug-sound-${event}').options].map(option=>option.value)`), options);
  }
  assert.deepEqual(await ev("[...document.querySelectorAll('[id^=plug-sound-]')].map(el=>el.value)"),
    ['Chime', 'Knock', 'Warning', 'Fade']);
  // Exercise Web Audio without playing anything through the owner's speakers.
  await ev(`window.originalAudio = AudioContext;
    window.samples = [];
    window.AudioContext = class extends originalAudio {
      constructor() {
        super();
        const sink = this.createGain();
        sink.gain.value = 0;
        sink.connect(this.destination);
        Object.defineProperty(this, 'destination', { value:sink });
        this.notes = [];
        samples.push(this);
      }
      createOscillator() {
        const oscillator = super.createOscillator();
        this.notes.push(oscillator);
        return oscillator;
      }
    };
    $('#plug-notification-sounds').click(); true`);
  await wait("!api.getState().settings.sounds.enabled");
  const choose = async (event, tone) => {
    await ev(`$('#plug-sound-${event}').value='${tone}'; $('#plug-sound-${event}').dispatchEvent(new Event('change',{bubbles:true}))`);
    await wait(`api.getState().settings.sounds.events?.${event}==='${tone}'`);
  };
  await choose('blocked','Silent');
  assert.ok(await ev("$('#plug-sound-blocked + button').disabled"));
  for (const [event, tone, notes] of [
    ['exit','Droplet',[1047,784,523]], ['done','Pulse',[440,440]], ['done','Chime',[659,988]],
    ['blocked','Knock',[392,494]], ['error','Warning',[740,554,740]], ['exit','Fade',[494,330]],
  ]) {
    await choose(event, tone);
    const before = await ev('samples.length');
    await ev(`$('#plug-sound-${event} + button').click()`);
    await wait(`samples.length===${before + 1} && samples.at(-1).state==='closed'`);
    assert.deepEqual(await ev('samples.at(-1).notes.map(note=>note.frequency.value)'), notes);
    assert.equal(await ev('api.getState().settings.sounds.enabled'), false);
  }
  await ev("window.AudioContext=originalAudio; $('#plug-notification-sounds').click(); true");
  await wait("api.getState().settings.sounds.enabled");
  assert.deepEqual(await ev('api.bridge.getSettings().then(s=>s.sounds)'), { enabled:true, events:{ done:'Chime', blocked:'Knock', error:'Warning', exit:'Fade' } });
  for (const width of [1280, 620]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await ev("$('#plug-sound-exit').scrollIntoView({block:'nearest'})");
    await sleep(150);
    assert.equal(await ev("$('.plug-settings-content').scrollWidth - $('.plug-settings-content').clientWidth"), 0);
    await cdp.screenshot(join(run.screensDir,'notification-tone-'+width+'.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  console.log('Notification tones passed');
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
  await search('agent error', 'Agent error');
  await ev("$('.plug-settings-result').click()");
  await wait("document.activeElement.id==='plug-sound-error'");
  await search('show sidebar', undefined);
  await search('subagents', 'Helpers');
  await ev("$('.plug-settings-result').click()");
  await wait("document.activeElement.id==='plug-helpers'");
  await search('Machines','Machines');
  await ev("$('.plug-settings-search-input').focus()");
  await cdp.key('ArrowDown','ArrowDown',40);
  await wait("document.activeElement.getAttribute('aria-activedescendant')==='plug-setting-1' && $('#plug-setting-1').ariaSelected==='true'");
  await cdp.key('ArrowUp','ArrowUp',38);
  await wait("$('#plug-setting-0').ariaSelected==='true'");
  assert.equal(await ev("[...document.querySelectorAll('.plug-settings-result-sub')].slice(1).every(row=>row.textContent.startsWith('Machines'))"),true);
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(100);
    await cdp.screenshot(join(run.screensDir,'search-machines-'+width+'.png'));
  }
  await ev("$('.plug-settings-search-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await wait("!!$('.plug-machines') && !$('.plug-settings-search-input').value");
  for (const name of ['Appearance','Plugins','Key Bindings','About']) await search(name,name);
  await search('theme image','Match background');
  await search('follow theme','Follow theme');
  await search('  maCHine  ','Machines');
  await search('  CONFIG   ssh ', 'From SSH config');
  await search('size font','Terminal font size');
  await search('pane-focus','Pane focus animation');
  await search('keybindings','Key Bindings');
  await search('zoom','Zoom');
  await search('Group changes by folder', 'Group changes by folder');
  await ev("$('.plug-settings-result').click()");
  await wait("document.activeElement === $('[data-setting-key=sourceTree] input')");
  await search('startup guidance', undefined);
  await search('Extra fixture information', 'About Settings fixture');
  await ev("$('.plug-settings-result').click()");
  await wait("!!$('dialog.plug-plugin-info[open]') && $('dialog').textContent.includes('Extra fixture information.')");
  const initialTheme = await ev("api.getState().settings.theme");
  const oldSurface = await ev("getComputedStyle($('dialog')).backgroundColor");
  await ev("api.setSettings({theme:'cyberpunk'})");
  await wait("getComputedStyle($('dialog')).backgroundColor !== " + JSON.stringify(oldSurface));
  await cdp.screenshot(join(run.screensDir, 'plugin-info-theme.png'));
  await ev("$('dialog .plug-modal-close').click()");
  await wait("!$('dialog') && $('.plug-settings-search-input').value==='Extra fixture information'");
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
    for (const name of ['Appearance','Plugins','Machines','About','Key Bindings']) {
      await ev("clickTab('"+name+"')");
      await sleep(150);
      await cdp.screenshot(join(run.screensDir,name+'-'+width+'.png'));
      const info = await ev("(()=>{const c=$('.plug-settings-content');return [c.scrollWidth-c.clientWidth,c.scrollHeight-c.clientHeight]})()");
      console.log(width,name,info);
      assert.equal(info[0],0,name);
    }
  }
  await ev("clickTab('Appearance')");
  await wait("$('.plug-font-trigger span')?.textContent.startsWith('Default')");
  assert(await ev("!$('.plug-appearance #plug-save-font, .plug-font-reset, #plug-background-save, #plug-background-revert')"));
  assert(await ev("['.plug-settings-head','.plug-settings-search'].every(s=>getComputedStyle($(s)).borderBottomWidth==='0px')"));
  const defaults = await ev("api.bridge.getSettings(true)");
  assert.match(await ev("$('.plug-font-trigger span').textContent"),/^Default/);
  await ev("$('.plug-font-trigger').scrollIntoView({block:'center'});$('.plug-font-trigger').click()");
  await wait("document.querySelectorAll('#plug-font-list [role=option]').length>2");
  const fonts = await ev("[...document.querySelectorAll('#plug-font-list span')].map(s=>s.textContent)");
  console.log('Font choices',fonts);
  assert(!fonts.includes('Arial'));
  const checkFontEdges = async () => {
    const offsets = await ev(`(()=>{
      const search=$('.plug-font-menu input').getBoundingClientRect();
      const row=$('#plug-font-list [role=option]').getBoundingClientRect();
      return [row.left-search.left,search.right-row.right];
    })()`);
    assert.deepEqual(offsets,[0,0],'Font highlight insets '+offsets);
  };
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(150);
    await cdp.screenshot(join(run.screensDir,'font-picker-'+width+'.png'));
    await checkFontEdges();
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
  await checkFontEdges();
  await ev("$('#plug-font-list [role=option]').click()");
  await ev(`$('[aria-label="Increase font size"]').click()`);
  await wait("$('.plug-font-sample').style.fontSize==='"+(defaults.terminalFontSize+1)+"px'");
  assert((await ev("$('.plug-font-sample').style.fontFamily")).includes(choice));
  const matchingSamples = `(()=>{
    const font=$('.plug-font-sample'), background=$('.plug-background-preview');
    const a=getComputedStyle(font), b=getComputedStyle(background);
    return font.closest('section').previousElementSibling===background.closest('section')
      && a.fontFamily===b.fontFamily && a.fontSize===b.fontSize;
  })()`;
  assert(await ev(matchingSamples));
  await wait("api.getState().settings.terminalFontSize==="+(defaults.terminalFontSize+1));
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await ev("$('.plug-background-preview').closest('section').scrollIntoView({block:'start'})");
    await sleep(150);
    await cdp.screenshot(join(run.screensDir,'font-background-'+width+'.png'));
  }
  assert((await ev("api.bridge.getSettings()")).terminalFontFamily.includes(choice));
  await ev("api.openOverlay(null)");
  await wait("!$('.plug-settings-tab')");
  await ev("api.openOverlay('settings:terminal')");
  await wait("$('.plug-font-trigger span')?.textContent==="+JSON.stringify(choice));
  await ev("$('.plug-font-trigger').click()");
  await wait("$('#plug-font-list span')?.textContent.startsWith('Default')");
  await ev("$('#plug-font-list [role=option]').click()");
  await wait("$('.plug-font-trigger span').textContent.startsWith('Default')");
  assert(await ev(matchingSamples));
  await ev("$('.plug-font-size button').click()");
  await wait("api.getState().settings.terminalFontSize==="+defaults.terminalFontSize);
  assert.equal((await ev("api.bridge.getSettings()")).terminalFontFamily,defaults.terminalFontFamily);
  console.log('Font picker passed');
  await ev("clickTab('Key Bindings')");
  await wait("!!$('.plug-key-cap')");
  await ev("clickTab('Plugins')");
  await wait("!!$('[data-plugin-id=settings-fixture]')");
  const openGear = id => ev(`$('[data-plugin-id="${id}"]').querySelector('button[aria-label$=" settings"]').click()`);
  const openInfo = async id => {
    await ev(`$('[data-plugin-id="${id}"] .plug-plugin-info-button').click()`);
    await wait("!!$('dialog.plug-plugin-info[open]')");
  };
  const closeInfo = async () => {
    await ev("$('dialog.plug-plugin-info .plug-modal-close').click()");
    await wait("!$('dialog.plug-plugin-info')");
  };
  assert.equal(await ev("[...document.querySelectorAll('.plug-plugin-row')].every(row => row.querySelector('.plug-plugin-info-button'))"), true);
  assert.deepEqual(await ev("[...document.querySelectorAll('.plug-plugin-gear')].map(button => button.closest('[data-plugin-id]').dataset.pluginId).sort()"), ['files-git', 'harness-support', 'session-restoration', 'settings-fixture']);
  await ev(`window.holdReload = true;
    window.pluginRow = $('[data-plugin-id=settings-fixture]');
    window.revisionText = pluginRow.innerText;
    window.reloadButton = pluginRow.querySelector('.plug-refresh');
    reloadButton.focus(); reloadButton.click(); true`);
  await wait("!!window.finishReload && reloadButton.ariaBusy === 'true'");
  assert.equal(await ev("pluginRow.innerText === revisionText && document.activeElement === reloadButton"), true);
  await ev("window.holdReload = false; finishReload(); true");
  await wait("reloadButton.ariaBusy === 'false' && pluginRow.innerText !== revisionText");
  await openInfo('files-git');
  await wait("$('dialog').textContent.includes('stashing changes')");
  await closeInfo();
  await openGear('files-git');
  await wait("$('.plug-settings-content').textContent.includes('Worktrees')");
  await ev(`window.gitWorktreesToggle = () => $('[data-setting-key="worktrees.enabled"] input'); true`);
  assert.equal(await ev("!!$('[data-setting-key=refreshSeconds] select') && !!$('[data-setting-key=vaults]')"), true);
  assert.equal(await ev("gitWorktreesToggle().checked"), true);
  await ev("gitWorktreesToggle().click(); true");
  await wait("!gitWorktreesToggle().checked && !api.getPluginCommands().some(command => command.pluginId === 'files-git' && command.id.startsWith('worktree.'))");
  assert.equal(await ev("k.plugins.has('files-git') && api.getPluginPalette().some(entry => entry.command === 'files-git.toggle') && !api.getPluginPalette().some(entry => entry.command.startsWith('worktree.'))"), true);
  assert.deepEqual(await ev("k.automation({ method: 'command.list', params: { owner: 'files-git' } }, new AbortController().signal)"), []);
  assert.equal(await ev(`api.invokePluginCommand('files-git', 'worktree.list', { repo: 'unused' }, new AbortController().signal)
    .then(() => 'unexpected', error => error.code)`), 'unavailable');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    assert.equal(await ev("$('.plug-settings-content').scrollWidth - $('.plug-settings-content').clientWidth"), 0);
    await cdp.screenshot(join(run.screensDir, 'git-settings-' + width + '.png'));
    await ev("$('[data-setting-key=vaults]').scrollIntoView({block:'end'})");
    await sleep(150);
    await cdp.screenshot(join(run.screensDir, 'editor-settings-' + width + '.png'));
    await ev("$('.plug-settings-content').scrollTop=0");
  }
  await ev("gitWorktreesToggle().click(); true");
  await wait("gitWorktreesToggle().checked && api.getPluginCommands().some(command => command.pluginId === 'files-git' && command.id.startsWith('worktree.'))");
  await ev("api.openOverlay('settings:plugins'); true");
  await wait("!!$('[data-plugin-id=harness-support]')");
  await openInfo('harness-support');
  const detectionInfo = await ev("$('dialog').innerText");
  assert.match(detectionInfo, /terminal title and visible text/);
  assert.match(detectionInfo, /herdr\.dev at startup and every 30 minutes/);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    assert.equal(await ev("$('dialog').scrollWidth - $('dialog').clientWidth"), 0);
    await cdp.screenshot(join(run.screensDir, 'detection-info-' + width + '.png'));
  }
  await closeInfo();
  await openGear('harness-support');
  await ev(`window.updateToggle = () => [...document.querySelectorAll('.plug-settings-content label')]
    .find(label => label.textContent.includes('herdr.dev'))?.querySelector('input'); true`);
  await wait('updateToggle()?.checked');
  await ev('updateToggle().click()');
  await wait("k.getPluginSetting('harness-support', 'manifestUpdates') === false");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.screenshot(join(run.screensDir, 'detection-settings-' + width + '.png'));
    assert.equal(await ev("$('.plug-settings-content').scrollWidth - $('.plug-settings-content').clientWidth"), 0);
  }
  await ev('updateToggle().click()');
  await wait("k.getPluginSetting('harness-support', 'manifestUpdates') === true");
  // Run a second provider against a deterministic catalog. The isolated app
  // itself must never start a network check or write to the default profile.
  const remoteRules = 'id="codex"\nmin_engine_version=3\nversion="9999.1"\n[[rules]]\nid="test"\nstate="idle"\ncontains=["fixture"]';
  const downloaded = await ev(`(async () => {
    const { module, ctx } = window.__plug.kernel.plugins.get('harness-support');
    if (!ctx.api.isIsolated() || await ctx.storage.get('agent-detection')) throw Error('Unexpected check');
    const controller = new AbortController();
    const files = {
      'index.toml': 'schema_version=1\\n[[agents]]\\nid="codex"\\npath="codex.toml"',
      'codex.toml': ${JSON.stringify(remoteRules)},
    };
    const fixture = { ...ctx, terminal: null, signal: controller.signal,
      api: { ...ctx.api, isIsolated: () => false, bridge: { onWorld() {} } },
      host: { ...ctx.host, request: async ({url, redirect}) => {
        if (redirect !== 'error' || !url.startsWith('https://herdr.dev/agent-detection/')) throw Error('Unexpected request');
        return { status: 200, body: files[url.split('/').pop()] };
      } },
    };
    const stop = await module.activate(fixture);
    try {
      for (let i = 0; i < 80; i++) {
        if (await ctx.storage.get('agent-detection')) return true;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return false;
    } finally { controller.abort(); await stop(); }
  })()`);
  assert.equal(downloaded, true);
  assert.deepEqual(await ev("(async()=> (await k.plugins.get('harness-support').ctx.storage.get('agent-detection')).entries)()"), {codex:remoteRules});
  await ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Back to plugins').click()");
  await wait("!!$('[data-plugin-id=harness-support]')");
  await openInfo('settings-fixture');
  await wait("$('dialog').textContent.includes('Extra fixture information.')");
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await cdp.screenshot(join(run.screensDir,'info-'+width+'.png'));
    assert.equal(await ev("$('dialog').scrollWidth - $('dialog').clientWidth"),0);
  }
  await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait("!$('dialog') && document.activeElement.getAttribute('aria-label')==='About Settings fixture'");
  await openGear('settings-fixture');
  await wait("!!$('#fixture-preferences') && $('.plug-settings-content').textContent.includes('Sample setting')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.screenshot(join(run.screensDir, 'plugin-settings-' + width + '.png'));
    assert.equal(await ev("$('.plug-settings-content').scrollWidth - $('.plug-settings-content').clientWidth"), 0);
  }
  await ev("$('.plug-settings-content input[type=checkbox]').click()");
  await wait("k.getState().settings.pluginSettings['settings-fixture'].sample === true");
  await ev("$('.plug-settings-content h3 .plug-plugin-info-button').click()");
  await wait("$('dialog')?.textContent.includes('Extra fixture information.')");
  await closeInfo();
  assert.equal(await ev("$('.plug-settings-content input[type=checkbox]').checked"), true);
  await ev("$('.plug-settings-content h3 > button').click()");
  await wait("document.activeElement.getAttribute('aria-label') === 'Settings fixture settings'");
  await ev("$('[data-plugin-id=settings-fixture] button:last-child').click()");
  await wait("$('[data-plugin-id=settings-fixture] button:last-child').textContent.trim() === 'Enable'");
  await wait("!$('[data-plugin-id=settings-fixture] .plug-plugin-gear')");
  await openInfo('settings-fixture');
  await wait("$('dialog').textContent.includes('Extra fixture information.')");
  await closeInfo();
  await ev("clickTab('Key Bindings')");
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
  for (const action of ['scroll_top', 'scroll_bottom', 'input_start', 'input_end', 'delete_word_forward']) {
    const id = 'terminal.' + action;
    assert.equal(await ev(`keyRow("${id}")?.closest('section')?.querySelector('h3')?.textContent`), 'Terminal', id);
  }
  assert.equal(await ev("keyRow('tab.close').closest('section').querySelector('h3').textContent"), 'Tabs');
  assert.equal(await ev("keyRow('tab.close').querySelectorAll('.plug-key-cap').length"), 0);
  await start('tab.close', '.plug-key-add');
  await ev("record('W','KeyW')");
  await wait("$('.plug-key-edit .primary')?.disabled===false");
  await ev("$('.plug-key-edit .primary').click()");
  await wait("api.getState().keys.global['ctrl-shift-w']==='tab.close' && !$('.plug-record')");
  assert.equal((await ev("api.bridge.getKeys()")).global['ctrl-shift-w'], 'tab.close');
  await start('terminal.copy_when_selected');
  await ev("$('.plug-key-edit .danger').click()");
  await wait("!api.getState().keys.terminal['ctrl-c'] && !$('.plug-record')");
  assert.equal((await ev("api.bridge.getKeys()")).terminal['ctrl-c'], undefined);
  await start('terminal.clear_selection');
  await ev("$('.plug-key-edit .danger').click()");
  await wait("!api.getState().keys.terminal.esc && !$('.plug-record')");
  await start('terminal.clear_selection','.plug-key-add');
  await ev("[...document.querySelectorAll('.plug-key-edit button')].find(b => b.textContent.trim()==='Use Esc').click()");
  await wait("!$('.plug-key-edit .primary').disabled");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await ev("$('.plug-key-edit').scrollIntoView({block:'center'})");
    await cdp.screenshot(join(run.screensDir, 'terminal-key-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await ev("$('.plug-key-edit .primary').click()");
  await wait("api.getState().keys.terminal.esc==='terminal.clear_selection' && !$('.plug-record')");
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
  assert.equal(await ev("api.getState().keys.terminal['ctrl-c']"), 'terminal.copy_when_selected');
  assert.deepEqual(await ev("api.bridge.getKeys()"),await ev("api.bridge.getKeys(true)"));
  await ev("clickTab('Plugins')");
  await wait("Boolean($('[data-plugin-id=session-restoration]'))");
  await openInfo('session-restoration');
  await wait("$('dialog').textContent.includes('Terminal recovery')");
  await ev("api.openOverlay(null); true");
  const reporter = [process.execPath, '-e',
    'process.stdout.write(String.fromCharCode(27)+"]7501;state=working:app=pi"+String.fromCharCode(7));process.stdin.resume()'];
  await ev(`api.bridge.action('space.new',{name:'Recovery fixture', folder:${JSON.stringify(run.workDir)},argv:${JSON.stringify(reporter)}})`);
  await wait("k.getActiveContext().address != null");
  await ev("api.openOverlay('settings:plugins'); true");
  await wait("Boolean($('[data-plugin-id=session-restoration]'))");
  await openInfo('session-restoration');
  await wait("$('dialog li')?.textContent.includes('Enabled')");
  assert.ok(await ev("$('dialog').textContent.includes('the terminal reopens as a shell')"));
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.screenshot(join(run.screensDir, 'session-restoration-' + width + '.png'));
    assert.equal(await ev("$('.plug-settings-content').scrollWidth - $('.plug-settings-content').clientWidth"), 0);
  }
  await ev("api.openOverlay(null); true");
  await ev("for (const { id } of k.getState().toasts) k.dismissToast(id); true");
  await ev("api.openOverlay('palette'); true");
  await wait("!!$('.plug-palette-item')");
  assert.equal(await ev("document.body.innerText.includes('List harness startup coverage')"), false);
  assert.equal(await ev("[...document.querySelectorAll('.plug-palette-item')].some(item => item.textContent.includes('Browse sessions'))"), false);
  console.log('Shortcut editing passed');
  await ev(`api.openOverlay(null); window.installRequests = 0;
    api.bridge = { ...api.bridge, installAppUpdate: async () => { window.installRequests++; } };
    k.patch({ appUpdate: { phase: 'available', currentVersion: '0.1.4', availableVersion: '0.2.0' } }); true`);
  await wait("!!$('.plug-rail .plug-app-update')");
  await ev("api.setSettings({ sidebarCollapsed: false })");
  await wait("!!$('.plug-search-bar .plug-app-update') && !$('.plug-toast-action')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.screenshot(join(run.screensDir, 'search-update-' + width + '.png'));
    assert.equal(await ev("$('.plug-search-bar').scrollWidth - $('.plug-search-bar').clientWidth"), 0);
  }
  await ev("$('.plug-app-update').click(); true");
  await wait("window.installRequests === 1 && api.getState().overlay === null");
  await ev("k.patch({ appUpdate: { phase: 'downloading', currentVersion: '0.1.4', availableVersion: '0.2.0', progress: 35 } }); true");
  await wait("$('.plug-app-update').disabled && $('.plug-app-update').title.includes('35%')");
  await ev("api.openOverlay('settings:updates'); true");
  await wait("$('.plug-settings-content').textContent.includes('35%')");
  await ev("k.patch({ appUpdate: { phase: 'installing', currentVersion: '0.1.4', availableVersion: '0.2.0' } }); true");
  await wait("$('.plug-settings-content').textContent.includes('and restarting')");
  await ev("api.openOverlay(null); k.patch({ appUpdate: { phase: 'error', currentVersion: '0.1.4', availableVersion: '0.2.0' } }); true");
  await wait("!$('.plug-app-update').disabled && $('.plug-app-update').title.startsWith('Retry')");
  await ev("$('.plug-app-update').click(); true");
  await wait("window.installRequests === 2");
  await ev("k.patch({ appUpdate: { phase: 'current', currentVersion: '0.2.0' } }); true");
  await wait("!$('.plug-app-update') && !$('.plug-toast-action')");
  console.log('Search bar update action, progress, retry and Settings status passed');
  async function copyDiagnostics(button, field) {
    await wait('!!' + button);
    await ev("for (const { id } of k.getState().toasts) k.dismissToast(id); plugTest.setClipboardText('')");
    await ev(button + '.click()');
    await wait(`plugTest.readClipboard().then(({text}) => text && !!JSON.parse(text).${field})`);
    assert.deepEqual(await ev('k.getState().toasts.map(t => t.title)'), []);
  }
  await ev("api.openOverlay('settings:about'); true");
  await copyDiagnostics("$('#plug-diagnostics button')", 'info');
  await ev("api.openOverlay(null); k.reportLayoutError('Recovery clipboard fixture'); true");
  await copyDiagnostics("[...document.querySelectorAll('.plug-recovery-actions button')].find(b=>b.textContent==='Copy diagnostics')", 'core');
  console.log('Settings and recovery copied diagnostics silently');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
