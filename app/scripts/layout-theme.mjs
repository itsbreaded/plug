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
  process.stdin.on('data', () => report('blocked'));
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
  await evaluate(`window.plug.sendInput(${JSON.stringify(workingAddress)}, [120])`);
  await cdp.waitFor('!!document.querySelector(".plug-agent-mark.blocked")');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".plug-agent-mark.blocked")).color'), 'rgb(151, 104, 21)');
  console.log('Pane, tab, and Agents indicators, live theme reload, reduced motion, blocked color, native controls, scrim, and shadow passed.');
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
