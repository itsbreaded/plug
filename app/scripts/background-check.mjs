import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun();
run.env.PLUG_BACKGROUND_TEST = '1';
console.log(run.screensDir);
await startIsolatedCore(run);
const options = process.argv.includes('--portable') ? { packaged:join(appDir,'dist','Plug-win32-x64','Plug.exe') } : {};
let host;
try {
  host = await launchApp(run, options);
  const { cdp } = host;
  const surface = "document.querySelector('.terminal-surface')";
  const layer = "document.querySelector('.plug-shell > .plug-terminal-backdrop, .plug-workspace > .plug-terminal-backdrop, .plug-terminal-wrap > .plug-terminal-backdrop')";
  const checkPane = async () => {
    assert(await cdp.evaluate(`(() => {
      const art = ${layer};
      const pane = art.closest('.plug-pane');
      const header = pane.querySelector('.plug-pane-header');
      const grid = pane.querySelector('.terminal-surface').getBoundingClientRect();
      const bounds = art.getBoundingClientRect();
      const bar = header.getBoundingClientRect();
      return bounds.top === bar.top && bounds.bottom === grid.bottom &&
        grid.top === bar.bottom && getComputedStyle(art.parentElement).overflow === 'visible' &&
        header.contains(document.elementFromPoint(bar.left + 12, bar.top + 12));
    })()`));
  };
  const preview = "document.querySelector('.plug-background-preview .plug-terminal-backdrop')";
  if (!await cdp.evaluate('!!' + surface)) await cdp.evaluate("window.__plug.kernel.getApi().spaceNew({ name: 'Backdrop' })");
  await cdp.waitFor('!!' + surface);
  const instance = await cdp.evaluate(surface + '.dataset.instanceId');
  await cdp.evaluate("window.__plug.dispatchAction('app.settings')");
  await cdp.waitFor("!!document.querySelector('.plug-settings-tab')");
  assert.equal(await cdp.evaluate("[...document.querySelectorAll('.plug-settings-tab')].some(b=>b.textContent.trim()==='Terminal')"), false);
  const choose = async value => {
    const control = "document.querySelector('#plug-background-kind input[value="+value+"]')";
    await cdp.evaluate(control+'.click()');
    await cdp.waitFor(control+'.checked');
  };
  const capture = async name => {
    for (const width of [1280,650]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false});
      await cdp.evaluate("document.querySelector('#plug-background-kind').closest('section').scrollIntoView({block:'center'})");
      await sleep(180);
      assert(await cdp.evaluate("Array.from(document.querySelectorAll('.plug-settings-content, .plug-settings-pad')).every(e => e.scrollWidth <= e.clientWidth)"));
      assert(await cdp.evaluate("Array.from(document.querySelectorAll('#plug-background-kind label')).every(e => e.scrollWidth <= e.clientWidth)"));
      await cdp.screenshot(join(run.screensDir,name+width+'.png'));
    }
  };
  await cdp.waitFor("!!document.querySelector('#plug-background-kind')");
  assert.deepEqual(await cdp.evaluate("Array.from(document.querySelectorAll('#plug-background-kind label'), el => el.textContent.trim())"),
    ['Follow theme', 'Gradient', 'Image']);
  const follow = "document.querySelector('#plug-follow-background')";
  const locked = follow + '.getAttribute("aria-disabled")==="true"';
  const toggle = () => cdp.evaluate(follow+'.click()');
  const picker = "document.querySelector('#plug-userThemes')";
  const selectTheme = async id => {
    await cdp.evaluate(`(() => {
      const select = ${picker};
      select.value = ${JSON.stringify(id)};
      select.dispatchEvent(new Event('change', { bubbles:true }));
    })()`);
    await cdp.waitFor('api.getState().themeId===' + JSON.stringify(id));
  };
  await cdp.evaluate('window.api=__plug.kernel.getApi();true');
  await selectTheme('modern-dark');
  const hints = `[...document.querySelectorAll('#plug-background-kind label')].filter(label =>
    label.getAnimations().some(a => a.id === 'plug-background-hint') &&
    Number(getComputedStyle(label.querySelector('.plug-sparkles')).opacity) > .2
  ).map(label => label.querySelector('input').value)`;
  assert(await cdp.evaluate(locked + ' && !' + follow + '.disabled && !!document.querySelector(".plug-follow-lock")'));
  const savedBeforeHint = await cdp.evaluate('api.bridge.getSettings()');
  const point = await cdp.evaluate(`(() => {
    const box = ${follow}.getBoundingClientRect();
    return { x:box.left+10, y:box.top+8 };
  })()`);
  for (const type of ['mousePressed','mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type,...point, button:'left', clickCount:1 });
  }
  await cdp.waitFor(hints+'.length===2');
  assert.deepEqual(await cdp.evaluate(hints), ['gradient','image']);
  await cdp.screenshot(join(run.screensDir,'follow-hint.png'));
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await cdp.evaluate(follow+'.focus()');
  await cdp.key(' ', 'Space', 32);
  await cdp.waitFor(hints+'.length===2');
  assert(await cdp.evaluate(`[...document.querySelectorAll('#plug-background-kind .plug-sparkles')].every(el =>
    el.getAnimations().length===1 && getComputedStyle(el).transform==='none')`));
  await cdp.waitFor(hints+'.length===0');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  assert.deepEqual(await cdp.evaluate('api.bridge.getSettings()'),savedBeforeHint);
  assert(await cdp.evaluate(locked+' && !'+follow+'.checked && !!'+picker), 'Follow theme keeps the selected theme available');
  await selectTheme('dark');
  await cdp.evaluate("window.restore=__plug.kernel.suggestAppearance({terminalBackground:{kind:'gradient',from:'#111111',to:'#555555',opacity:0.12}});true");
  await cdp.waitFor(layer + "?.style.opacity==='0.12'");
  await choose('plain');
  await cdp.waitFor('!'+layer);
  assert.equal(await cdp.evaluate('api.getState().settings.terminalBackgrounds.all.kind'),'plain');
  await choose('inherit');
  await cdp.waitFor(layer+"?.style.opacity==='0.12'");
  await cdp.evaluate('restore()');
  await cdp.waitFor('!'+layer);
  await choose('gradient');
  await cdp.waitFor(preview + "?.style.backgroundImage.includes('gradient')");
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('gradient')");
  assert.equal(await cdp.evaluate('getComputedStyle(' + surface + ').backgroundColor'), 'rgba(0, 0, 0, 0)');
  const file = join(run.screensDir, 'sample.png');
  await cdp.screenshot(file);
  assert.equal(await cdp.evaluate("!!document.querySelector('#plug-background-scope')"),false);
  assert.equal(await cdp.evaluate(layer + '.style.opacity'),'0.05');
  await choose('image');
  const {root} = await cdp.send('DOM.getDocument');
  const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId, selector:'#plug-background-file'});
  const invalid = join(run.screensDir, 'invalid.png');
  writeFileSync(invalid, 'invalid');
  await cdp.send('DOM.setFileInputFiles', {nodeId, files:[invalid]});
  await cdp.waitFor("!!document.querySelector('.plug-background-preview [role=alert]')");
  assert(await cdp.evaluate("api.getState().settings.terminalBackgrounds.all.kind==='gradient'"));
  assert(await cdp.evaluate(preview + "?.style.backgroundImage.includes('gradient')"), 'invalid replacement keeps the active preview');
  await cdp.send('DOM.setFileInputFiles', {nodeId, files:[file]});
  await cdp.waitFor(preview + "?.style.backgroundImage.includes('blob:')");
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  await capture('image');
  assert(await cdp.evaluate(layer + ".parentElement.matches('.plug-shell')"));
  assert.equal(await cdp.evaluate("!!document.querySelector('#plug-pane-fit')"),false);
  await cdp.evaluate("document.querySelector('#plug-image-placement input[value=each]').click()");
  await cdp.waitFor("document.querySelector('#plug-pane-fit')?.value==='cover'");
  await cdp.waitFor("document.querySelectorAll('.plug-background-preview .plug-terminal-backdrop').length===2");
  for (const [fit, size] of [['cover','cover'], ['contain', 'contain'], ['stretch', '100% 100%'], ['tile', 'auto']]) {
    await cdp.evaluate(`(() => {
      const select = document.querySelector('#plug-pane-fit');
      select.value = '${fit}';
      select.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await cdp.waitFor(layer + "?.style.backgroundSize === '" + size + "'");
  }
  await cdp.evaluate("document.querySelector('#plug-image-placement input[value=span]').click()");
  await cdp.waitFor("!!document.querySelector('.plug-preview-art.span .plug-terminal-backdrop')");
  await cdp.evaluate("document.querySelector('#plug-image-placement input[value=each]').click()");
  await cdp.waitFor("document.querySelector('#plug-pane-fit')?.value==='tile'");
  await cdp.waitFor(layer + "?.style.backgroundSize==='auto'");
  assert.equal(await cdp.evaluate(layer + '.style.opacity'),'0.05');
  await choose('plain');
  await choose('image');
  await cdp.waitFor(preview + "?.style.backgroundSize==='auto'");
  await cdp.waitFor(layer + "?.style.backgroundSize==='auto'");
  assert.equal((await cdp.evaluate('api.bridge.getSettings()')).terminalBackgrounds.all.fit,'tile');
  assert.equal(await cdp.evaluate("document.querySelectorAll('#plug-background-kind input').length"),3);
  await choose('plain');
  await cdp.waitFor('!'+layer);
  assert.equal(await cdp.evaluate('api.getState().settings.terminalBackgrounds.all'),undefined);
  await choose('gradient');
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('gradient')");
  assert.equal(await cdp.evaluate(surface + '.dataset.instanceId'), instance);
  await cdp.evaluate(`(() => {
    const opacity = document.querySelector('.plug-settings-pad input[type=range]');
    for (const value of [10, 25, 37]) {
      opacity.value = value;
      opacity.dispatchEvent(new Event('input', {bubbles:true}));
    }
  })()`);
  await cdp.evaluate("api.openOverlay(null)");
  await cdp.waitFor(layer + "?.style.opacity==='0.37'");
  assert.equal((await cdp.evaluate('api.bridge.getSettings()')).terminalBackgrounds.all.opacity,0.37);
  await sleep(200);
  for (const width of [1280,650]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false});
    await sleep(180);
    await checkPane();
    await cdp.screenshot(join(run.screensDir, 'pane-gradient'+width+'.png'));
  }
  await cdp.evaluate("window.api=__plug.kernel.getApi();api.openOverlay('settings:appearance')");
  await cdp.waitFor("!!document.querySelector('#plug-userThemes')");
  const original = await cdp.evaluate('api.getState().themeId');
  await cdp.evaluate("api.setSettings({terminalBackgrounds:{...api.getState().settings.terminalBackgrounds,'machine:other':{kind:'plain'},'space:other':{kind:'plain'}}})");
  const themes = () => readdirSync(join(run.appHome,'themes'));
  const before = themes();
  const checkThemeRow = async enabled => {
    const row = await cdp.evaluate(`(() => {
      const input = ${follow};
      const row = input.closest('.plug-appearance-row');
      const label = row.firstElementChild;
      const center = el => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
      const state = api.getState();
      const target = document.querySelector('.plug-theme-target').textContent.trim();
      const info = row.querySelector('.plug-match-info')?.textContent;
      return [target.startsWith(input.checked ? (state.backgroundSource==='image'?'Image colors':'Gradient colors') : state.theme.name),
        !input.checked || (info.includes('Using '+state.backgroundSource+' colors') && info.includes('Turn off for '+state.theme.name)),
        label.textContent, input.checked, !!row.querySelector('#plug-userThemes'),
        !!row.querySelector('[aria-label="Open themes folder"]'),
        Math.abs(center(label) - center(input)) < 2, row.scrollWidth <= row.clientWidth];
    })()`);
    assert.deepEqual(row, [true, true, 'Theme', enabled, !enabled, !enabled, true, true]);
  };
  for (const width of [1280,650]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false});
    await cdp.evaluate("document.querySelector('.plug-settings-content').scrollTop=0");
    await sleep(150);
    await checkThemeRow(false);
    await cdp.screenshot(join(run.screensDir,'theme'+width+'.png'));
  }
  assert.equal(await cdp.evaluate(follow+'.checked'),false);
  assert(await cdp.evaluate(`!!document.querySelector('.plug-follow-background .plug-sparkles path')?.getAnimations().length`));
  assert.equal(await cdp.evaluate("!!document.querySelector('#plug-userThemes option[value=terminal-background]')"),false);
  await cdp.evaluate("api.previewThemeHue(45)");
  const fallback = await cdp.evaluate('api.getState().theme.accent');
  await toggle();
  await cdp.waitFor("api.getState().settings.followTerminalBackground===true && !document.querySelector('#plug-userThemes')");
  assert.equal(await cdp.evaluate("api.getPaletteItems().some(item=>item.group==='Themes')"),false);
  assert.equal(await cdp.evaluate("!!document.querySelector('[aria-label=\"Open themes folder\"]')"),false);
  await cdp.waitFor("api.getState().theme.accent!=="+JSON.stringify(fallback));
  assert.equal(await cdp.evaluate('api.getState().themeHue'), 0);
  await cdp.evaluate("api.previewThemeHue(75)");
  await toggle();
  await cdp.waitFor('api.getState().themeHue===45 && !!'+picker);
  assert.equal(await cdp.evaluate('api.getState().theme.accent'),fallback);
  await toggle();
  await cdp.waitFor('api.getState().themeHue===75 && !'+picker);
  const gradient = await cdp.evaluate('api.getState().theme.accent');
  await cdp.evaluate("const stop=document.querySelector('.plug-settings-pad input[type=color]');stop.value='#ff3311';stop.dispatchEvent(new Event('input',{bubbles:true}))");
  await cdp.waitFor("api.getState().theme.accent!=="+JSON.stringify(gradient));
  await capture('gradient');
  await choose('plain');
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(fallback));
  await cdp.waitFor('!'+layer);
  await checkThemeRow(false);
  assert(await cdp.evaluate(locked+' && !api.getState().settings.followTerminalBackground'));
  assert(await cdp.evaluate("api.getPaletteItems().some(item=>item.group==='Themes')"));
  await capture('plain');
  await cdp.evaluate("window.restore=__plug.kernel.suggestAppearance({terminalBackground:{kind:'gradient',from:'#ffffff',to:'#eeeeee',opacity:0.12}});true");
  await cdp.waitFor(layer+"?.style.opacity==='0.12'");
  await cdp.waitFor('!('+locked+')');
  await checkThemeRow(false);
  await toggle();
  await cdp.waitFor("api.getState().theme.colorScheme==='light'");
  await capture('default');
  await choose('plain');
  await cdp.waitFor('!'+layer);
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(fallback));
  await choose('inherit');
  await cdp.waitFor(layer+"?.style.opacity==='0.12'");
  await cdp.evaluate("restore()");
  await choose('gradient');
  assert.equal(await cdp.evaluate("document.querySelector('.plug-settings-pad input[type=color]').value"),'#ff3311');
  await cdp.waitFor("api.getState().settings.terminalBackgrounds.all?.from==='#ff3311'");
  await checkThemeRow(false);
  await toggle();
  await cdp.waitFor('api.getState().followingBackground');
  await choose('image');
  await cdp.waitFor("!!document.querySelector('#plug-background-file')");
  const image = new PNG({width:64,height:64});
  for(let i=0;i<image.data.length;i+=4)
    image.data.set(i%256<190 ? [22,42,65,255] : [249,102,7,255],i);
  const path = join(run.runDir,'Harbor.png');
  writeFileSync(path, PNG.sync.write(image));
  const doc = await cdp.send('DOM.getDocument');
  const input = await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#plug-background-file'});
  await cdp.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path]});
  await cdp.waitFor("api.getState().settings.terminalBackgrounds.all?.path==="+JSON.stringify(path));
  await cdp.waitFor("api.getState().theme.accent!=="+JSON.stringify(gradient)+" && api.getState().theme.accent!=="+JSON.stringify(fallback));
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  const accent = await cdp.evaluate('api.getState().theme.accent');
  assert.equal(await cdp.evaluate('api.getState().settings.terminalBackgrounds.all.kind'),'image');
  assert.deepEqual(themes(),before);
  for(const width of [1280,650]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false});
    await cdp.evaluate("document.querySelector('.plug-background-preview').scrollIntoView({block:'center'})");
    await sleep(200);
    assert(await cdp.evaluate("Array.from(document.querySelectorAll('.plug-settings-content, .plug-settings-pad')).every(e => e.scrollWidth <= e.clientWidth)"));
    await cdp.screenshot(join(run.screensDir,'palette'+width+'.png'));
    await cdp.evaluate("document.querySelector('.plug-settings-content').scrollTop=0");
    await sleep(200);
    await checkThemeRow(true);
    await cdp.screenshot(join(run.screensDir,'follow'+width+'.png'));
  }
  await cdp.waitFor("api.getState().settings.terminalBackgrounds.all.kind==='image'");
  await cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  assert.deepEqual(await cdp.evaluate('api.getState().settings.terminalBackgrounds'), {
    all:{kind:'image',path,opacity:0.05,fit:'app'},
  });
  assert.equal(await cdp.evaluate(surface + '.dataset.instanceId'),instance);
  await toggle();
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(fallback));
  await cdp.waitFor("!!document.querySelector('#plug-userThemes')");
  await checkThemeRow(false);
  assert(await cdp.evaluate("api.getPaletteItems().some(item=>item.group==='Themes')"));
  assert.equal(await cdp.evaluate('api.getState().themeId'),original);
  assert(await cdp.evaluate('!!'+layer));
  await toggle();
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(accent));
  assert.equal(await cdp.evaluate('api.getState().themeId'),original);
  const other = join(run.runDir,'Other.png');
  image.data.fill(255);
  writeFileSync(other, PNG.sync.write(image));
  await cdp.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[other]});
  await cdp.waitFor("api.getState().theme.colorScheme==='light'");
  await cdp.evaluate("api.openOverlay(null)");
  assert.equal((await cdp.evaluate('api.bridge.getSettings()')).terminalBackgrounds.all.path,other);
  assert.equal(await cdp.evaluate('api.getState().theme.colorScheme'),'light');
  await sleep(200);
  assert(await cdp.evaluate(layer + ".parentElement.matches('.plug-shell')"));
  await cdp.screenshot(join(run.screensDir,'applied.png'));
  const saved = await cdp.evaluate("api.getState().settings.terminalBackgrounds.all");
  const setImage = path => cdp.evaluate('api.setSettings({terminalBackgrounds:{all:'+JSON.stringify({...saved,path})+'}})');
  await setImage(other);
  await cdp.waitFor("api.getState().theme.colorScheme==='light'");
  await cdp.evaluate("api.openOverlay('settings:appearance')");
  await cdp.waitFor('!!'+follow);
  const transparent = join(run.runDir,'Transparent.png');
  image.data.fill(0);
  writeFileSync(transparent, PNG.sync.write(image));
  await setImage(transparent);
  await cdp.waitFor("api.getState().backgroundSource==='unavailable'");
  await checkThemeRow(false);
  assert(await cdp.evaluate(locked));
  await cdp.waitFor("document.querySelector('.plug-image-choice .plug-label')?.textContent.trim()==='Transparent.png'");
  await setImage(invalid);
  await cdp.waitFor("!!document.querySelector('.plug-background-preview [role=alert]')");
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(fallback));
  await cdp.waitFor("api.getState().backgroundSource==='unavailable'");
  await checkThemeRow(false);
  await setImage(path);
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(accent));
  await checkThemeRow(true);
  await cdp.waitFor("document.querySelector('.plug-image-choice .plug-label')?.textContent.trim()==='Harbor.png'");
  await cdp.evaluate("api.dispatchAction('theme.select:modern-dark')");
  await cdp.waitFor("api.getState().themeId==='modern-dark' && !!"+picker);
  await checkThemeRow(false);
  assert(await cdp.evaluate('!!'+layer));
  await selectTheme('dark');
  await toggle();
  await cdp.waitFor("api.getState().theme.accent==="+JSON.stringify(accent));
  assert.equal(await cdp.evaluate(surface + '.dataset.instanceId'),instance);
  await host.close();
  host = await launchApp(run, options);
  await host.cdp.waitFor("__plug.kernel.getState().theme.accent==="+JSON.stringify(accent));
  assert.deepEqual(themes(),before);
  await host.cdp.waitFor(layer + "?.style.backgroundImage.includes('blob:')");
  const gallery = host.cdp;
  await gallery.evaluate("window.api=__plug.kernel.getApi(); api.openOverlay('settings:appearance')");
  await gallery.waitFor("document.querySelectorAll('.plug-wallpaper .plug-terminal-backdrop').length===10");
  assert.equal(await gallery.evaluate("document.querySelectorAll('.plug-wallpaper[aria-pressed=true]').length"),0);
  const paths = new Set();
  for (let i=0; i<10; i++) {
    const button = "document.querySelectorAll('.plug-wallpaper')[" + i + "]";
    const old = await gallery.evaluate(layer + '.style.backgroundImage');
    await gallery.evaluate(button + '.click()');
    await gallery.waitFor("api.getState().backgroundSource==='image' && api.getState().followingBackground && " +
      layer + "?.style.backgroundImage.includes('blob:') && " + layer + ".style.backgroundImage!==" + JSON.stringify(old));
    const id = await gallery.evaluate("api.getState().settings.terminalBackgrounds.all.path");
    assert.match(id, /^bundled:[a-z-]+\.jpg$/);
    paths.add(id);
    assert.equal(await gallery.evaluate(button + '.ariaPressed'),'true');
  }
  assert.equal(paths.size,10);
  for (const width of [1280,650,440]) {
    await gallery.send('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
    await gallery.evaluate("document.querySelector('.plug-settings-content').scrollTop=0");
    await sleep(150);
    assert.ok(await gallery.evaluate("document.querySelector('.plug-wallpapers').scrollWidth<=document.querySelector('.plug-wallpapers').clientWidth"));
    assert.ok(await gallery.evaluate(`(() => {
      const choices = [...document.querySelectorAll('#plug-image-placement label')].map(el=>el.getBoundingClientRect());
      const row = document.querySelector('#plug-span-detached').closest('label').getBoundingClientRect();
      return choices.length===3 && choices.every(r => Math.abs(r.width-choices[0].width)<1 &&
        r.height===choices[0].height && r.bottom<=row.top);
    })()`));
    await gallery.screenshot(join(run.screensDir,'gallery-'+width+'.png'));
  }
  await gallery.evaluate("document.querySelector('#plug-span-detached').click()");
  await gallery.waitFor("api.getState().settings.spanDetachedWindows===true");
  if (process.platform === 'win32') {
    assert.equal(await gallery.evaluate("document.querySelector('#plug-window-border').checked"), true);
    await gallery.evaluate("document.querySelector('#plug-window-border').click()");
    await gallery.waitFor("api.getState().settings.windowBorder===false");
  }
  const last = await gallery.evaluate('api.getState().settings.terminalBackgrounds.all');
  await host.close();
  host = await launchApp(run, options);
  await host.cdp.waitFor("__plug.kernel.getState().followingBackground && " + layer + "?.style.backgroundImage.includes('blob:')");
  assert.deepEqual(await host.cdp.evaluate('__plug.kernel.getState().settings.terminalBackgrounds.all'),last);
  await host.cdp.evaluate("__plug.kernel.getApi().openOverlay('settings:appearance')");
  await host.cdp.waitFor("document.querySelector('.plug-wallpaper[aria-pressed=true]')?.title==='Abyss'");
  const split = host.cdp;
  if (process.platform === 'win32') {
    assert.equal(await split.evaluate("document.querySelector('#plug-window-border').checked"), false);
    assert.deepEqual(await split.evaluate('plugTest.windowAccents()'), [false]);
    await split.evaluate("document.querySelector('#plug-window-border').click()");
    await split.waitFor("__plug.kernel.getState().settings.windowBorder===true");
  } else assert.equal(await split.evaluate("document.querySelector('#plug-window-border')"), null);
  const changePlacement = placement => split.evaluate(`document.querySelector('#plug-image-placement input[value=${placement}]').click()`);
  assert.equal(last.fit,'app');
  assert.equal(await split.evaluate("document.querySelector('#plug-span-detached').checked"),true);
  await changePlacement('span');
  await split.waitFor("!document.querySelector('#plug-span-detached')");
  await split.waitFor("!!document.querySelector('.plug-workspace > .plug-terminal-backdrop')");
  await split.evaluate(`(() => {
    const opacity = document.querySelector('.plug-settings-pad input[type=range]');
    opacity.value = 65;
    opacity.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await split.waitFor(layer + "?.style.opacity==='0.65'");
  for (const mode of ['app','each','span']) {
    await changePlacement(mode);
    const scope = mode === 'each' ? 'left' : mode;
    await split.waitFor("!!document.querySelector('.plug-preview-art."+scope+" .plug-terminal-backdrop')");
    await split.evaluate("document.querySelector('.plug-background-preview').scrollIntoView({block:'end'})");
    await sleep(150);
    await split.screenshot(join(run.screensDir,'preview-'+mode+'.png'));
  }
  await split.evaluate("__plug.kernel.getApi().openOverlay(null)");
  for (const direction of ['right','down']) {
    await split.evaluate("__plug.dispatchAction('pane.split:" + direction + "')");
    await split.waitFor("document.querySelectorAll('.plug-workspace .terminal-surface').length===" + (direction==='right'?2:3));
  }
  for (const width of [1280,650]) {
    await split.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(300);
    assert(await split.evaluate(`(() => {
      const workspace = document.querySelector('.plug-workspace');
      const art = workspace.querySelector(':scope > .plug-terminal-backdrop');
      const clear = el => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)';
      return art && art.offsetWidth===workspace.clientWidth && art.offsetHeight===workspace.clientHeight &&
        art.style.backgroundSize==='cover' && art.style.backgroundRepeat==='no-repeat' &&
        workspace.querySelectorAll('.plug-terminal-backdrop').length===1 &&
        [...workspace.querySelectorAll('.plug-pane,.terminal-surface')].every(clear);
    })()`));
    await split.screenshot(join(run.screensDir,'span-'+width+'.png'));
  }
  await split.evaluate("__plug.kernel.getApi().openOverlay('settings:appearance')");
  await split.waitFor("!!document.querySelector('#plug-background-file')");
  const instances = "[...document.querySelectorAll('.plug-workspace .terminal-surface')].map(el=>el.dataset.instanceId)";
  const mounted = await split.evaluate(instances);
  await changePlacement('each');
  await split.waitFor("document.querySelectorAll('.plug-terminal-wrap > .plug-terminal-backdrop').length===3");
  await changePlacement('app');
  await split.waitFor("!!document.querySelector('.plug-shell > .plug-terminal-backdrop')");
  assert.deepEqual(await split.evaluate(instances),mounted);
  await split.evaluate("__plug.kernel.getApi().openOverlay(null)");
  for (const width of [650,1280]) {
    await split.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(250);
    assert(await split.evaluate(`(() => {
      const shell = document.querySelector('.plug-shell');
      const art = shell.querySelector(':scope > .plug-terminal-backdrop');
      return art && art.offsetWidth===shell.clientWidth && art.offsetHeight===shell.clientHeight &&
        !shell.querySelector('.plug-workspace .plug-terminal-backdrop') &&
        [...shell.querySelectorAll('.plug-pane,.terminal-surface,.plug-work-body')].every(el =>
          getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)');
    })()`));
    await split.screenshot(join(run.screensDir,'span-app-'+width+'.png'));
  }
  await host.close();
  host = await launchApp(run, options);
  await host.cdp.waitFor("!!document.querySelector('.plug-shell > .plug-terminal-backdrop')");
  await host.cdp.evaluate("__plug.kernel.getApi().openOverlay('settings:appearance')");
  await host.cdp.waitFor("!!document.querySelector('#plug-background-file')");
  const pickerDoc = await host.cdp.send('DOM.getDocument');
  const fileInput = await host.cdp.send('DOM.querySelector',{nodeId:pickerDoc.root.nodeId,selector:'#plug-background-file'});
  await host.cdp.send('DOM.setFileInputFiles',{nodeId:fileInput.nodeId,files:[path]});
  await host.cdp.waitFor("__plug.kernel.getState().settings.terminalBackgrounds.all.path===" + JSON.stringify(path));
  assert.equal(await host.cdp.evaluate("document.querySelectorAll('.plug-wallpaper[aria-pressed=true]').length"),0);
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
