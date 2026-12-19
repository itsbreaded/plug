import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-layout-theme' });
const themes = join(run.appHome, 'themes');
mkdirSync(themes, { recursive: true });
const file = join(themes, 'coverage.json');
const light = JSON.parse(readFileSync(new URL('../packages/default-bundle/themes/light.json', import.meta.url)));
const fixture = {
  ...light, name: 'Coverage', workingIndicator: 'pulse', working: '#ac107e', blocked: '#976815',
  shadow: '#20324d66', scrim: '#20324d80',
};
writeFileSync(file, JSON.stringify(fixture));
const argv = ['node', '-e', String.raw`
  const report = state => process.stdout.write('\x1b]7501;state=' + state + ':app=omp:msg=Theme test\x1b\\');
  process.stdin.setRawMode(true);
  process.stdin.on('data', bytes => report({ e: 'error', b: 'blocked', d: 'done' }[bytes.toString()] || 'working'));
  report('working');
`];
let host, core;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run);
  const { cdp } = host;
  const evaluate = (expression) => cdp.evaluate(expression);
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await evaluate('window.k=window.__plug.kernel; void k.getApi().spaceNew({name:"Theme coverage"})');
  await cdp.waitFor('k.getActiveContext().spaceEntry?.space.name==="Theme coverage"');
  await evaluate(`window.plug.action('tab.new', {spaceId:k.getActiveContext().spaceEntry.space.id,argv:${JSON.stringify(argv)}}).then(()=>true)`);
  await evaluate('k.dispatchAction("tab.next").then(()=>true)');
  await cdp.waitFor('!!document.querySelector(".plug-agent-mark .plug-working-indicator") && !!document.querySelector(".plug-tab-working .plug-working-indicator")');
  const indicators = () => evaluate(`[...document.querySelectorAll('.plug-working-indicator')].map(el => ({
    color:getComputedStyle(el).color, pulse:el.classList.contains('pulse'),
    animation:el.classList.contains('pulse') ? getComputedStyle(el,'::before').animationName : getComputedStyle(el.firstElementChild).animationName,
  }))`);
  const expectIndicators = async (color, pulse, animation) => {
    assert.deepEqual(await indicators(), Array.from({ length: 3 }, () => ({ color, pulse, animation })));
  };
  await expectIndicators('rgb(88, 166, 255)', false, 'plug-spin');
  await evaluate('k.setSettings({theme:"coverage"}).then(()=>true)');
  await cdp.waitFor('k.getState().themeId==="coverage" && !!document.querySelector(".plug-working-indicator.pulse")');
  await expectIndicators('rgb(172, 16, 126)', true, 'plug-pulse');
  assert.equal(await evaluate('getComputedStyle(document.documentElement).colorScheme'), 'light');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await expectIndicators('rgb(172, 16, 126)', true, 'none');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await evaluate('k.dispatchAction("app.palette").then(()=>true)');
  await cdp.waitFor('!!document.querySelector(".plug-palette-input")');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".plug-overlay")).backgroundColor'), 'rgba(32, 50, 77, 0.5)');
  assert.match(await evaluate('getComputedStyle(document.querySelector(".plug-palette")).boxShadow'), /rgba\(32, 50, 77, 0\.4\)/);
  for (const width of [1400, 940]) {
    await evaluate(`window.plugTest.setWindowSize(${width},800)`);
    await cdp.waitFor(`innerWidth===${width}`);
    await cdp.screenshot(join(resultsDir, `layout-theme-${width}.png`));
  }
  writeFileSync(file, JSON.stringify({ ...fixture, working: '#207ac1', workingIndicator: 'spinner', colorScheme: 'dark' }));
  await cdp.waitFor('k.getState().theme.working==="#207ac1" && !document.querySelector(".plug-working-indicator.pulse")');
  await expectIndicators('rgb(32, 122, 193)', false, 'plug-spin');
  assert.equal(await evaluate('getComputedStyle(document.documentElement).colorScheme'), 'dark');
  const workingAddress = await evaluate('k.getState().world.terminals.find(t=>t.status?.state==="working").address');
  // Exercise actual terminal notes on the existing Layout, including a theme
  // change while the notification is visible. Keep the reporting Tab in back.
  const other = await evaluate('k.getState().world.terminals.find(t=>!t.status)?.address');
  assert.ok(other && other !== workingAddress);
  writeFileSync(file, JSON.stringify(fixture));
  await cdp.waitFor('k.getState().theme.colorScheme==="light"');
  await evaluate('k.setOverlay(null); k.focusTerminalAddress(' + JSON.stringify(other) + '); true');
  await cdp.waitFor('k.getActiveAddress()===' + JSON.stringify(other));
  const report = async (key, state, tone) => {
    await evaluate('window.plug.sendInput(' + JSON.stringify(workingAddress) + ',[' + key.charCodeAt(0) + '])');
    await cdp.waitFor("!!document.querySelector('.plug-agent-mark." + state +
      "') && !!document.querySelector('.plug-toast." + tone + " .plug-toast-action')");
  };
  const checkColor = async (selector, property, token) => {
    const actual = await evaluate('getComputedStyle(document.querySelector(' + JSON.stringify(selector) + ')).' + property);
    const expected = await evaluate("(() => { const el=document.createElement('span');el.style.color='var(--plug-" +
      token + ")';document.body.append(el);const value=getComputedStyle(el).color;el.remove();return value })()");
    assert.equal(actual, expected, selector + ' ' + property + ' should use ' + token);
  };
  // Inspect Chromium's CSS states without sending any desktop input.
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const pseudo = async (selector, state, test) => {
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    assert.ok(nodeId, selector);
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [state] });
    try { await test(); }
    finally { await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }); }
  };
  await report('e', 'error', 'error');
  assert.equal(await evaluate("document.querySelector('.plug-agent-mark.error').innerText.trim().endsWith('Error')"), true);
  await checkColor('.plug-agent-mark.error', 'color', 'danger');
  await checkColor('.plug-toast.error .plug-toast-icon', 'color', 'danger');
  await report('b', 'blocked', 'warning');
  await checkColor('.plug-agent-mark.blocked', 'color', 'blocked');
  await checkColor('.plug-toast.warning .plug-toast-icon', 'color', 'blocked');
  await report('d', 'done', 'success');
  for (const [theme, width] of [['coverage', 1240], ['dark', 720]]) {
    await evaluate('k.setSettings({theme:' + JSON.stringify(theme) + '}).then(()=>true)');
    await cdp.waitFor('k.getState().themeId===' + JSON.stringify(theme));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.waitFor('innerWidth===' + width);
    await checkColor('.plug-agent-mark.done .plug-agent-status', 'color', 'done');
    await checkColor('.plug-agent-section-head.done', 'color', 'done');
    await checkColor('.plug-agent-title', 'color', 'foreground');
    await checkColor('.plug-toast.success', 'backgroundColor', 'raised');
    await checkColor('.plug-toast.success', 'borderTopColor', 'border');
    await checkColor('.plug-toast.success .plug-toast-action', 'color', 'foreground');
    await checkColor('.plug-toast.success .plug-toast-icon', 'color', 'done');
    await checkColor('.plug-toast.success .plug-toast-close', 'color', 'muted');
    await checkColor('.plug-toast.error .plug-toast-icon', 'color', 'danger');
    await checkColor('.plug-toast.warning .plug-toast-icon', 'color', 'blocked');
    const row = '.plug-agent-row:not(.active)';
    await pseudo(row, 'hover', () => checkColor(row, 'backgroundColor', 'hover'));
    for (const selector of ['.plug-agent-primary', '.plug-agent-section-head.done', '.plug-agent-pin',
      '.plug-toast.success .plug-toast-action', '.plug-toast.success .plug-toast-close']) {
      await pseudo(selector, 'focus-visible', async () => {
        await checkColor(selector, 'outlineColor', 'accent');
        assert.notEqual(await evaluate("getComputedStyle(document.querySelector('" + selector + "')).outlineStyle"), 'none');
      });
    }
    await cdp.screenshot(join(run.screensDir, 'notifications-' + theme + '.png'));
  }
  console.log(run.runId, 'Live theme changes, activity, reduced motion, alert colors, hover and keyboard focus passed.');
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
