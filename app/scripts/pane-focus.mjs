import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-focus' });
run.env.PLUG_BACKGROUND_TEST = '1';
const fixture = "process.stdout.write('\\x1b]7501;state=working:app=codex\\x07agent ready'); process.stdin.resume()";
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code);
  console.log(run.screensDir);
  await ev(`window.k=__plug.kernel; window.api=k.getApi();
    window.effects=()=>document.getAnimations().filter(a=>a.id.startsWith('plug-focus-'));
    window.playing=()=>effects().map(a=>a.id.slice(11));
    window.active=()=>k.getActiveContext().address;
    window.clickToggle=()=>document.querySelector('#plug-focus-clicks');
    window.choice=()=>document.querySelector('#plug-focus-choice');
    api.spaceNew({name:'Pane focus'})`);
  await wait("!!active()");
  await ev('window.first=active(); true');
  await ev(`k.dispatchAction('pane.split:right', {argv:${JSON.stringify([process.execPath, '-e', fixture])}})`);
  await wait("active()!==first && !!document.querySelector('.plug-agent-row .working')");
  await ev('window.second=active(); true');
  await sleep(600);
  assert.deepEqual(await ev('playing()'), []);
  await ev("k.dispatchAction('pane.go:left')");
  await wait("active()===first && playing().includes('trace')");
  await ev("document.querySelector('.plug-agent-row').click()");
  await wait("active()===second && playing().includes('trace')");
  await sleep(550);
  await ev(`document.querySelector('.plug-pane:not(.active) .plug-terminal-wrap').dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}))`);
  await wait("active()===first && playing().includes('trace')");
  await ev(`window.focusedClickEffect=effects()[0];
    document.querySelector('.plug-pane.active .plug-terminal-wrap').dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}))`);
  await wait("active()===first && !playing().length && focusedClickEffect.playState==='idle'");
  await ev(`(() => { const header=document.querySelector('.plug-pane.active .plug-pane-header');
    header.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,pointerId:21}));
    window.dispatchEvent(new PointerEvent('pointerup',{button:0,bubbles:true,pointerId:21})); return true; })()`);
  await sleep(90);
  assert.equal(await ev('active()'), await ev('first'));
  assert.deepEqual(await ev('playing()'), []);
  if (await ev("typeof k.activateNote==='function'")) {
    await ev("k.activateNote({terminalAddress:second}); true");
  } else {
    console.log('Notification activation unavailable in this build, testing the address route');
    await ev("api.focusTerminalAddress(second); true");
  }
  await wait("active()===second && playing().includes('trace')");
  await ev("k.dispatchAction('app.settings')");
  await wait("!!choice()");
  assert.equal(await ev('choice().value'), 'trace');
  await ev(`window.previewButtons=()=>[...document.querySelectorAll('.plug-focus-preview button')];
    window.previewEffects=()=>effects().filter(a=>a.effect.target.closest('.plug-focus-preview'));
    previewButtons()[0].click()`);
  await wait("previewEffects()[0]?.effect.target.closest('button')===previewButtons()[0]");
  await ev("window.firstPreview=previewEffects()[0]; previewButtons()[0].click()");
  await wait("previewEffects()[0] && previewEffects()[0]!==firstPreview && firstPreview.playState==='idle'");
  await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await ev('previewButtons()[1].focus()');
  await wait('document.activeElement===previewButtons()[1]');
  await cdp.key(' ', 'Space', 32);
  await wait("previewEffects()[0]?.effect.target.closest('button')===previewButtons()[1]");
  assert.equal(await ev('active()'), await ev('second'));

  assert.equal(await ev('clickToggle().closest("label").textContent.trim()'), 'Hide direct pane clicks');
  assert.equal(await ev('clickToggle().checked'), false);
  assert.deepEqual(await ev("[...document.querySelectorAll('.plug-appearance h3')].map(h=>h.textContent)"), ['Layout and theme','Pane focus','General']);
  const themeSelect = "document.querySelectorAll('.plug-appearance select')[1]";
  if (await ev("[..." + themeSelect + ".options].some(o=>o.value==='cyberpunk')")) {
    await ev(themeSelect + ".value='cyberpunk';" + themeSelect + ".dispatchEvent(new Event('change',{bubbles:true}))");
    await wait("k.getState().themeId==='cyberpunk'");
  }
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {width,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(150);
    assert(await ev("choice().getBoundingClientRect().width>80"));
    assert(await ev("document.querySelector('.plug-settings-content').scrollWidth <= document.querySelector('.plug-settings-content').clientWidth"));
    await cdp.screenshot(join(run.screensDir, 'appearance-' + width + '.png'));
  }
  await ev('clickToggle().click()');
  await wait('clickToggle().checked && k.getState().settings.animatePaneClicks===false');
  for (const [index,key] of [[0,'sidebarCollapsed'],[1,'sounds.enabled']]) {
    const check = 'k.getState().settings.' + key;
    const initial = await ev(check);
    const toggle = "document.querySelectorAll('.plug-appearance section:last-child input')[" + index + "].click()";
    await ev(toggle);
    await wait(check + '!==' + initial);
    await ev(toggle);
    await wait(check + '===' + initial);
  }
  await ev("document.querySelector('.plug-appearance-zoom button:last-child').click()");
  await wait("k.getState().settings.zoom>1");
  await ev("document.querySelector('.plug-appearance-zoom button:nth-child(2)').click()");
  await wait("k.getState().settings.zoom===1");
  for (const effect of ['pulse', 'flash', 'trace', 'spotlight', 'none', 'glow']) {
    await ev(`choice().value='${effect}'; choice().dispatchEvent(new Event('change',{bubbles:true})); true`);
    await wait(`k.getState().settings.paneFocusAnimation==='${effect}'`);
    assert.equal(await ev('clickToggle().disabled'), effect === 'none');
    if (effect === 'none') {
      await ev('previewButtons()[0].click()');
      await wait("previewButtons()[0].classList.contains('active') && previewButtons()[0].getAttribute('aria-pressed')==='true'");
      assert.deepEqual(await ev('previewEffects().map(animation=>animation.id)'), []);
      await ev('previewButtons()[1].click()');
      await wait("previewButtons()[1].classList.contains('active') && !previewButtons()[0].classList.contains('active')");
      assert.deepEqual(await ev('previewEffects().map(animation=>animation.id)'), []);
    }
    if (effect !== 'none') await wait(`playing().includes('${effect}')`);
    await ev('api.openOverlay(null); true');
    await wait('!choice()');
    await ev("api.focusTerminalAddress(second); true");
    if (effect === 'none') {
      await sleep(100);
      assert.deepEqual(await ev('playing()'), []);
    } else {
      await wait(`playing().includes('${effect}')`);
      const detail = await ev(`(() => {
        const a=effects()[0];
        a.pause(); a.currentTime=180;
        const el=a.effect.target;
        return {active:el.closest('.plug-pane').classList.contains('active'),duration:a.effect.getTiming().duration,
          pointer:getComputedStyle(el).pointerEvents, opacity:getComputedStyle(el).opacity};
      })()`);
      assert.equal(detail.duration, 500);
      assert.equal(detail.active, effect !== 'spotlight');
      assert.equal(detail.pointer, 'none');
      assert(Number(detail.opacity)>0);
      await cdp.screenshot(join(run.screensDir, effect + '.png'));
      await ev("effects().forEach(a=>a.play()); true");
    }
    await ev("k.dispatchAction('app.settings')");
    await wait('!!choice()');
    assert.equal(await ev('choice().value'), effect);
    assert.equal(JSON.parse(readFileSync(join(run.appHome,'settings.json'),'utf8')).paneFocusAnimation, effect);
  }
  await ev("api.openOverlay(null); true");
  await wait('!choice()');
  await cdp.send('Emulation.setDeviceMetricsOverride', {width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await ev("api.setSettings({theme:'light'})");
  await wait("k.getState().themeId==='light'");
  await ev("api.openOverlay('palette'); true");
  await wait("!!document.querySelector('.plug-palette-item')");
  await ev("[...document.querySelectorAll('.plug-palette-item')].find(b=>b.firstElementChild.textContent==='New tab').click()");
  await wait("playing().includes('glow')");
  await wait('active() && active()!==second && active()!==first');
  await sleep(600);
  await ev("document.querySelector('.plug-agent-row').click()");
  await wait("active()===second && playing().includes('glow')");
  await ev("window.previousEffect=effects()[0]; api.focusTerminalAddress(second); true");
  await wait("effects()[0] && effects()[0]!==previousEffect");
  assert.equal(await ev("previousEffect.playState"), 'idle');
  await ev("effects()[0].pause(); effects()[0].currentTime=180; true");
  assert.match(await ev("getComputedStyle(effects()[0].effect.target).boxShadow"), /31, 111, 214/);
  await cdp.screenshot(join(run.screensDir, 'theme-wide.png'));
  await ev(`const header=document.querySelector('.plug-pane:not(.active) .plug-pane-header');
    header.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,pointerId:7}));
    window.dispatchEvent(new PointerEvent('pointerup',{button:0,bubbles:true,pointerId:7})); true`);
  await wait("active()===first");
  await sleep(90);
  assert.deepEqual(await ev("playing()"), []);
  await ev("api.openOverlay('settings'); true");
  await wait('!!clickToggle()');
  await ev('clickToggle().click()');
  await wait('!clickToggle().checked && k.getState().settings.animatePaneClicks===true');
  assert.equal(JSON.parse(readFileSync(join(run.appHome,'settings.json'),'utf8')).animatePaneClicks, true);
  await ev('api.openOverlay(null); true');
  await wait('!choice()');
  const pressTerminal = "document.querySelector('.plug-pane:not(.active) .plug-terminal-wrap').dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}))";
  await ev(pressTerminal);
  await wait("active()===second && playing().includes('glow')");
  await sleep(550);
  await ev(`const other=document.querySelector('.plug-pane:not(.active) .plug-pane-header');
    other.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,pointerId:8}));
    window.dispatchEvent(new PointerEvent('pointerup',{button:0,bubbles:true,pointerId:8})); true`);
  await wait("active()===first && playing().includes('glow')");
  await ev("api.openOverlay('settings'); true");
  await wait('clickToggle()?.checked === false');
  await ev("choice().value='none'; choice().dispatchEvent(new Event('change',{bubbles:true})); true");
  await wait('clickToggle().disabled && !clickToggle().checked');
  await ev('api.openOverlay(null); true');
  await wait('!choice()');
  await ev(pressTerminal);
  await wait('active()===second');
  await sleep(90);
  assert.deepEqual(await ev('playing()'), []);
  await ev("api.openOverlay('settings'); true");
  await wait('clickToggle()?.disabled && !clickToggle().checked');
  await ev("choice().value='glow'; choice().dispatchEvent(new Event('change',{bubbles:true})); true");
  await wait('!clickToggle().disabled && !clickToggle().checked');
  await ev('clickToggle().click()');
  await wait('clickToggle().checked && k.getState().settings.animatePaneClicks===false');
  assert.equal(JSON.parse(readFileSync(join(run.appHome,'settings.json'),'utf8')).animatePaneClicks, false);
  await ev('api.openOverlay(null); true');
  await wait('!choice()');
  await ev(pressTerminal);
  await wait('active()===first');
  await sleep(90);
  assert.deepEqual(await ev('playing()'), []);
  await ev("k.dispatchAction('pane.go:right')");
  await wait("active()===second && playing().includes('glow')");
  console.log('Pane navigation, clicks, preview and saved effects passed');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
