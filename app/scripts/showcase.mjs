import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import { join } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-showcase' });
run.env.PLUG_BACKGROUND_TEST = '1';
console.log(run.runDir);
const layouts = join(run.appHome, 'layouts');
const folder = join(layouts, 'showcase');
const leaf = join(folder, 'lib', 'label.js');
fs.mkdirSync(join(folder, 'lib'), { recursive: true });
fs.copyFileSync(new URL('./fixtures/showcase.js', import.meta.url), join(layouts, 'showcase.js'));
function label(text) {
  fs.writeFileSync(leaf, 'export const label = ' + JSON.stringify(text));
}
function badge(width) {
  fs.writeFileSync(join(folder, 'badge.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="16"><path fill="#90ead7" d="M1 15V9h3v6zm6 0V5h3v10zm6 0V1h3v14z"/></svg>`);
}
badge(18);
const dot = new PNG({ width: 1, height: 1 });
dot.data.set([255, 185, 91, 255]);
fs.writeFileSync(join(folder, 'dot.png'), PNG.sync.write(dot));
fs.copyFileSync(join(process.env.WINDIR, 'Fonts', 'consola.ttf'), join(folder, 'mono.ttf'));
const tone = Buffer.alloc(844);
tone.write('RIFF');
tone.writeUInt32LE(tone.length - 8, 4);
tone.write('WAVEfmt ', 8);
tone.writeUInt32LE(16, 16);
tone.writeUInt16LE(1, 20);
tone.writeUInt16LE(1, 22);
tone.writeUInt32LE(8000, 24);
tone.writeUInt32LE(8000, 28);
tone.writeUInt16LE(1, 32);
tone.writeUInt16LE(8, 34);
tone.write('data', 36);
tone.writeUInt32LE(800, 40);
for (let i = 0; i < 800; i++) tone[i + 44] = 128 + 20 * Math.sin(i * Math.PI / 8);
fs.writeFileSync(join(folder, 'tone.wav'), tone);
label('Signal');
fs.writeFileSync(join(run.appHome, 'keys.json'), JSON.stringify({ 'layout:showcase': { 'ctrl-shift-f8': 'desktop' } }));
const reporter = join(run.runDir, 'reporter.cjs');
fs.writeFileSync(reporter, `
  const report = state => process.stdout.write('\\x1b]7501;state=' + state + ':app=codex\\x07');
  report('working');
  process.stdin.setRawMode(true);
  process.stdin.on('data', () => report('blocked'));
`);
if (process.argv.includes('--portable')) {
  run.versions = { ...run.versions, electronPath: join(import.meta.dirname, '../dist/Plug-win32-x64/Plug.exe') };
}
const core = await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const ev = expression => cdp.evaluate(expression);
  const wait = expression => cdp.waitFor(expression, { label: expression, timeoutMs: 12000 });
  const click = text => ev(`[...document.querySelectorAll('.signal button')].find(b=>b.textContent===${JSON.stringify(text)}).click()`);
  await ev(`window.sampleAudio = []; window.Audio = class extends Audio {
    constructor() { super(); window.sampleAudio.push(this); }
  }; true`);
  const created = await ev("window.plug.action('space.new', { name: 'Observatory' })");
  const surface = `window.__plug.terminalStates().surfaces[${JSON.stringify(created.terminal.address)}]`;
  await wait(surface + '?.attached');
  const id = await ev(surface + '.instanceId');
  await ev("window.__plug.setSettings({ layout: 'showcase' })");
  await wait("document.querySelector('.signal strong')?.textContent==='Signal'");
  label('Signal desk');
  const ready = "document.querySelector('.signal strong')?.textContent==='Signal desk'";
  await wait(ready);
  const icon = "document.querySelector('.signal img')";
  await wait(icon + '?.naturalWidth===18');
  await wait('window.sampleAudio.at(-1)?.readyState >= 2');
  const old = await ev(icon + '.src');
  badge(24);
  await wait(icon + '?.naturalWidth===24');
  assert.ok(await ev("document.querySelectorAll('.signal img')[1].naturalWidth===1"));
  assert.ok(await ev("window.sampleAudio.at(-2).paused && !window.sampleAudio.at(-2).getAttribute('src')"));
  assert.ok(await ev("fetch(" + JSON.stringify(old) + ").then(()=>false,()=>true)"));
  fs.writeFileSync(join(folder, 'mono.ttf'), 'broken');
  await wait("[...document.fonts].some(f=>f.family==='SignalMono' && f.status==='loaded') && window.sampleAudio.length>=4");
  fs.copyFileSync(join(process.env.WINDIR, 'Fonts', 'consola.ttf'), join(folder, 'mono.ttf'));
  await wait("window.sampleAudio.length>=5 && window.sampleAudio.at(-1)?.readyState>=2");
  fs.writeFileSync(leaf, 'export const label = ;');
  await wait('window.__plug.getState().layout.keptOld');
  assert.ok(await ev(ready));
  label('Signal desk');
  await wait('!window.__plug.getState().layout.error && ' + ready);
  await ev("document.querySelector('.plug-toast-close')?.click()");
  const state = 'window.__plug.getState()';
  const font = "parseFloat(getComputedStyle(document.querySelector('.signal .terminal-surface')).getPropertyValue('--term-font-size'))";
  await wait(state + ".themeId==='graphite-aqua' && " + font + '<12');
  await wait(surface + '.state.cell[1]===14');
  const smallCols = await ev(surface + '.state.cols');
  await click('2x');
  await wait(font + '===22.857');
  assert.match(await ev("getComputedStyle(document.querySelector('.signal .terminal-surface')).backgroundColor"), /, 0\)$|\/ 0\)$/);
  const chord = async (key, modifiers = 10) => {
    for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key, code:key, modifiers,
      windowsVirtualKeyCode: key === 'Escape' ? 27 : key === 'F8' ? 119 : 120 });
  };
  await wait(surface + '.state.cell[1]===29 && ' + surface + '.state.cols<' + smallCols);
  await chord('F9');
  assert.ok(await ev("!!document.querySelector('.signal article')"));
  await chord('F8');
  await wait("!document.querySelector('.signal article')");
  await cdp.send('Input.insertText', { text: 'hidden-input' });
  await click('Observatory');
  await wait("!!document.querySelector('.signal article')");
  assert.ok(!(await ev("document.body.innerText.includes('hidden-input')")));
  await click('1x');
  await click('Split');
  const count = "document.querySelectorAll('.signal article').length";
  await wait(count + '===2');
  await click('Zoom');
  await wait(count + '===1');
  await click('Zoom');
  await wait(count + '===2');
  await click('Tools');
  await wait("document.querySelectorAll('.signal aside').length===2");
  for (const width of [1280, 560]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(450);
    await cdp.screenshot(join(run.screensDir, 'desk-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  for (const index of [0, 1]) {
    const tool = `document.querySelectorAll('.signal aside')[${index}]`;
    const [left, top] = await ev(`[${tool}.offsetLeft, ${tool}.offsetTop]`);
    for (const [type, delta] of [['mousePressed', 0], ['mouseMoved', 15], ['mouseReleased', 15]]) {
      await cdp.send('Input.dispatchMouseEvent', { type, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1,
        x: left + 25 + delta, y: top + 25 + delta, clickCount: 1 });
    }
    await wait(`${tool}.offsetLeft===${left + 15} && ${tool}.offsetTop===${top + 15}`);
  }
  await ev("document.querySelector('.signal aside').focus()");
  await chord('F8');
  assert.equal(await ev(count), 2);
  await ev("document.querySelector('.signal aside input').focus()");
  await chord('F8');
  assert.equal(await ev(count), 2);
  await chord('Escape', 0);
  await wait("!document.querySelector('.signal aside')");
  await click('Run');
  await wait("document.querySelector('.signal main')?.textContent.includes('Signal ready')");
  const runTab = await ev("window.__plug.kernel.getActiveContext().tabEntry.tab.id");
  // Core may remove an exited Pane before React paints. Exercise the retained-exit snapshot deterministically.
  await ev(`(() => {
    const kernel = window.__plug.kernel;
    const world = kernel.getState().world;
    const address = kernel.getActiveAddress();
    kernel.handleWorldSnapshot({...world, terminals:world.terminals.map(t =>
      t.address === address ? {...t,state:'finished',exit_code:7} : t)});
  })()`);
  await wait("document.querySelector('.signal .ended')?.textContent.includes('finished')");
  await click('Hide');
  await wait(count + '===0');
  await ev(`window.plug.action('tab.close', ${JSON.stringify({ spaceId: created.spaceId, tabId: runTab })})`);
  await wait(count + '===2');
  await ev(`window.__plug.dispatchAction('pane.split:right',{argv:${JSON.stringify([process.execPath, reporter])}})`);
  const agent = state + ".world.terminals.find(t => t.status?.app==='codex')";
  await wait(agent + "?.status.state==='working'");
  await click('Hide');
  await wait(count + '===0');
  await ev(`window.plug.sendInput(${agent}.address,new TextEncoder().encode('!'))`);
  await wait("document.body.innerText.includes('Agent alert')");
  await click('Agent alert');
  await wait(count + '===3');
  await ev("window.__plug.setSettings({layout:'minimal'})");
  await wait(state + ".themeId==='dark' && " + surface + '.state.cell[1]===18');
  await ev("window.__plug.setSettings({layout:'showcase'})");
  await wait(state + ".themeId==='graphite-aqua'");
  await wait("!!document.querySelector('.signal img')");
  // Render an invalid child so this goes through the real React boundary.
  fs.writeFileSync(leaf, 'export const label = { invalid: true }');
  await wait("!!document.querySelector('.plug-recovery') && " + state + ".themeId==='dark'");
  await wait("!document.querySelector('#plug-layout-css')?.textContent && !window.__plug.kernel.layoutShortcut('ctrl-shift-f8')");
  assert.equal(await ev(surface + '.instanceId'), id);
  label('Signal desk');
  await wait(ready + " && " + state + ".themeId==='graphite-aqua'");
  await ev("window.__plug.setSettings({theme:'light',terminalFontSize:17})");
  await wait(state + ".themeId==='light' && " + font + '===17');
  await ev(`window.plug.sendInput(${JSON.stringify(created.terminal.address)}, new TextEncoder().encode("1..12 | ForEach-Object { echo FLOW-$_; Start-Sleep -Milliseconds 100 }\\r"))`);
  await wait(surface + ".state.joinedText.includes('FLOW-1')");
  await ev("window.__plug.setSettings({layout:'default'})");
  await wait(surface + ".state.joinedText.includes('FLOW-12')");
  await wait("!window.__plug.kernel.layoutShortcut('ctrl-shift-f8')");
  await wait("window.__plug.getState().layout.id==='default' && " + surface + '.attached');
  assert.equal(await ev(surface + '.instanceId'), id);
  console.log('Showcase passed');
} catch (error) {
  console.error(await host?.cdp.evaluate("({error:window.__plug?.getState().layout.error,text:document.body.innerText.slice(0,500)})").catch(() => null));
  throw error;
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
