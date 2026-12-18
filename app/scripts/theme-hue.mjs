import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-theme-hue' });
const settingsFile = join(run.appHome, 'settings.json');
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run);
  let cdp = host.cdp;
  const ev = code => cdp.evaluate(code);
  const wait = (condition, label) => cdp.waitFor(condition, { label });
  const openAppearance = async () => {
    await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")', 'shell');
    await ev('window.k=window.__plug.kernel; k.dispatchAction("app.settings").then(()=>true)');
    await wait('!!document.querySelector(".plug-settings-tab")', 'settings');
    await ev('[...document.querySelectorAll(".plug-settings-tab")].find(el=>el.textContent.trim()==="Appearance").click()');
    await wait('!!document.querySelector("#plug-theme-hue")', 'hue slider');
  };
  const shift = value => ev(`(() => {
    const input=document.querySelector('#plug-theme-hue');
    input.value=${JSON.stringify(value)};
    input.dispatchEvent(new Event('input',{bubbles:true}));
    return k.getState().themeHue;
  })()`);
  const choose = async id => {
    await ev(`(() => {
      const input=document.querySelector('#plug-userThemes');
      input.value=${JSON.stringify(id)};
      input.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await wait(`k.getState().themeId===${JSON.stringify(id)}`, 'theme ' + id);
  };
  const sample = () => ev(`(() => {
    const {theme, themeHue}=k.getState();
    const el=document.createElement('span');
    el.style.color='var(--plug-accent)';
    document.body.append(el);
    const css=getComputedStyle(el).color;
    el.remove();
    return {css, hue:themeHue, accent:theme.accent, background:theme.background, danger:theme.danger,
      warning:theme.warning, ansi:theme.ansi, input:document.querySelector('#plug-theme-hue').valueAsNumber};
  })()`);
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")', 'shell');
  await ev('window.k=window.__plug.kernel; void k.getApi().spaceNew({name:"Hue preview"})');
  await wait('k.getActiveContext().spaceEntry?.space.name==="Hue preview"', 'terminal space');
  const fixture = String.raw`process.stdin.resume();
    process.stdout.write('DEFAULT \x1b[31mINDEXED\x1b[38;2;12;34;56m TRUECOLOR\x1b[0m');`;
  await ev(`k.dispatchAction('pane.split:right',{argv:${JSON.stringify(['node','-e',fixture])}}).then(()=>true)`);
  await wait('[...document.querySelectorAll(".wterm")].some(el=>el.textContent.includes("TRUECOLOR"))', 'rendered indexed and truecolor text');
  await ev(`window.hueSurface=k.manager.records.get(k.getActiveContext().address).surface;
    window.terminalHueColors=()=> {
      const active=k.manager.records.get(k.getActiveContext().address).surface;
      const el=active.element;
      const row=[...el.querySelectorAll('.term-row')].find(r=>r.textContent.includes('TRUECOLOR'));
      const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);
      const text=[]; while(walker.nextNode()) text.push(walker.currentNode);
      const color=word=>getComputedStyle(text.find(n=>n.textContent.includes(word)).parentElement).color;
      const css=getComputedStyle(el);
      return { sameSurface:active===hueSurface, indexed:color('INDEXED'), fixed:color('TRUECOLOR'),
        foreground:color('DEFAULT'), background:css.getPropertyValue('--term-bg').trim(),
        cursor:css.getPropertyValue('--term-cursor').trim(), palette:css.getPropertyValue('--term-color-1').trim() };
    }; true`);
  await openAppearance();
  const dark = await sample();
  const terminalBefore = await ev('terminalHueColors()');
  assert.equal(dark.hue, 0);
  assert.deepEqual(await ev(`(() => {
    const s=document.querySelector('#plug-theme-hue');
    return [s.min,s.max,document.querySelector('.plug-hue-reset').disabled];
  })()`), ['0', '360', true]);
  await ev('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  await ev('document.querySelector("#plug-theme-hue").focus()');
  await wait('document.activeElement?.id==="plug-theme-hue"', 'slider focused');
  await cdp.key('ArrowRight', 'ArrowRight', 39);
  await wait('k.getState().themeHue===1', 'keyboard adjustment');
  assert.equal(await shift(120), 120, 'input previews synchronously');
  const tinted = await sample();
  assert.notEqual(tinted.css, dark.css);
  for (const key of ['background', 'danger', 'warning', 'ansi']) {
    assert.notDeepEqual(tinted[key], dark[key], key + ' rotated');
  }
  await wait(`terminalHueColors().indexed!==${JSON.stringify(terminalBefore.indexed)}`, 'repainted ANSI text');
  const terminalTinted = await ev('terminalHueColors()');
  assert.equal(terminalTinted.sameSurface, true);
  assert.equal(terminalTinted.palette, tinted.ansi[1]);
  assert.equal(terminalTinted.background, tinted.background);
  assert.equal(terminalTinted.cursor, tinted.accent);
  assert.notEqual(terminalTinted.foreground, terminalBefore.foreground);
  assert.equal(terminalTinted.fixed, terminalBefore.fixed);
  assert.equal(await shift(360), 360);
  assert.equal((await sample()).css, dark.css, 'full rotation returns to the original color');
  assert.equal(await shift(95), 95);
  await choose('light');
  assert.equal((await sample()).input, 0);
  assert.equal(await shift(210), 210);
  await wait('k.getState().settings.themeHue?.dark===95 && k.getState().settings.themeHue?.light===210', 'both themes saved');
  assert.deepEqual(JSON.parse(readFileSync(settingsFile, 'utf8')).themeHue, { dark: 95, light: 210 });
  await choose('dark');
  assert.equal((await sample()).input, 95);
  for (const width of [1400, 940]) {
    await ev(`window.plugTest.setWindowSize(${width},800)`);
    await wait(`innerWidth===${width}`, 'window width');
    await cdp.screenshot(join(resultsDir, `theme-hue-${width}.png`));
  }
  await host.close();
  host = await launchApp(run);
  cdp = host.cdp;
  await openAppearance();
  assert.equal((await sample()).input, 95, 'restored across app launch');
  await wait('[...document.querySelectorAll(".wterm")].some(el=>el.textContent.includes("TRUECOLOR"))', 'terminal after restart');
  const restoredBackground = await ev(`(() => {
    const terminal=[...document.querySelectorAll('.wterm')].find(el=>el.textContent.includes('TRUECOLOR'));
    return getComputedStyle(terminal).getPropertyValue('--term-bg').trim();
  })()`);
  assert.equal(restoredBackground, (await sample()).background, 'terminal opened with the saved palette');
  await ev('document.querySelector(".plug-hue-reset").click()');
  assert.deepEqual(await sample(), dark);
  await wait('k.getState().settings.themeHue?.dark===0', 'reset saved');
  await choose('light');
  assert.equal((await sample()).input, 210, 'reset did not affect another theme');
  console.log('Full-palette live preview, indexed terminal recoloring, per-theme saves, restart, and reset passed at both widths.');
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
