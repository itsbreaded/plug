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
  await openAppearance();
  const dark = await sample();
  assert.equal(dark.hue, 0);
  assert.deepEqual(await ev(`(() => {
    const s=document.querySelector('#plug-theme-hue');
    return [s.min,s.max,document.querySelector('.plug-hue-reset').disabled];
  })()`), ['0', '360', true]);
  await ev('document.querySelector("#plug-theme-hue").focus()');
  await cdp.key('ArrowRight', 'ArrowRight', 39);
  await wait('k.getState().themeHue===1', 'keyboard adjustment');
  assert.equal(await shift(120), 120, 'input previews synchronously');
  const tinted = await sample();
  assert.notEqual(tinted.css, dark.css);
  for (const key of ['background', 'danger', 'warning', 'ansi']) {
    assert.deepEqual(tinted[key], dark[key], key + ' kept its original color');
  }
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
  await ev('document.querySelector(".plug-hue-reset").click()');
  assert.deepEqual(await sample(), dark);
  await wait('k.getState().settings.themeHue?.dark===0', 'reset saved');
  await choose('light');
  assert.equal((await sample()).input, 210, 'reset did not affect another theme');
  console.log('Live preview, preserved colors, per-theme saves, restart, and reset passed at both widths.');
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
