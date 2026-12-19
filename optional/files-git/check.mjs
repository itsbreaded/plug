import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from '../../app/scripts/lib-run.mjs';
import { stage } from './stage.mjs';

const run = prepareRun({ prefix: 'plug-files-git' });
run.env.PLUG_BACKGROUND_TEST = '1';
const id = 'imported-multiagent-git';
const mods = join(run.appHome, 'mods');
fs.mkdirSync(mods, { recursive: true });
await stage(process.argv[2], join(mods, id));
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: [id] }));
fs.mkdirSync(run.workDir, { recursive: true });
execFileSync('git', ['init', '-q'], { cwd: run.workDir });
const file = join(run.workDir, 'sample.js');
const initial = '\ufeffconst greeting = "hello \u{1F30E}";\r\nconsole.log(greeting);\r\n';
fs.writeFileSync(file, initial);
console.log(run.screensDir);
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run);
  const { cdp } = host;
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 8500 });
  await cdp.evaluate("window.plug.action('space.new',{name:'Files',folder:" + JSON.stringify(run.workDir) + "})");
  const button = `document.querySelector('[aria-label="Files & Git"]')`;
  await wait(button);
  await cdp.evaluate(button + '.click()');
  const explorer = `document.querySelector('[data-gpui="workspace-explorer"]')`;
  await wait(explorer);
  await cdp.evaluate(explorer + '.click()');
  const row = `document.querySelector('[data-gpui="explorer-sample.js"]')`;
  await wait(row);
  const engineLoaded = "performance.getEntriesByType('resource').some(e => e.name.includes('/engine.js'))";
  assert.equal(await cdp.evaluate(engineLoaded), false);
  await cdp.evaluate(row + '.click()');
  const editor = `document.querySelector('[data-gpui="git-file-source"]')?.shadowRoot`;
  await wait(editor + "?.querySelector('.view-lines')?.textContent.includes('greeting')");
  assert.equal(await cdp.evaluate(engineLoaded), true);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    assert.equal(await cdp.evaluate('innerWidth'), width);
    await sleep(450);
    await cdp.screenshot(join(run.screensDir, width + '.png'));
  }
  const point = await cdp.evaluate(editor + ".querySelector('.view-lines').getBoundingClientRect().toJSON()");
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: point.x + 8, y: point.y + 8, button: 'left', clickCount: 1 });
  await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
  await cdp.key('t', 'KeyT', 84);
  await cdp.key('e', 'KeyE', 69);
  await cdp.key('s', 'KeyS', 83);
  await cdp.key('t', 'KeyT', 84);
  await wait(editor + "?.querySelector('.view-lines')?.textContent.includes('test')");
  await cdp.key('z', 'KeyZ', 90, { modifiers: 2, ctrlKey: true });
  await wait("!" + editor + "?.querySelector('.view-lines')?.textContent.includes('test')");
  await cdp.key('y', 'KeyY', 89, { modifiers: 2, ctrlKey: true });
  await wait(editor + "?.querySelector('.view-lines')?.textContent.includes('test')");
  await cdp.key('s', 'KeyS', 83, { modifiers: 2, ctrlKey: true });
  for (let i = 0; i < 60 && fs.readFileSync(file, 'utf8') === initial; i++) await sleep(100);
  assert.equal(fs.readFileSync(file, 'utf8'), initial.replace('const', 'testconst'));
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  await wait(`document.querySelector('[data-gpui="file-find-bar"] input')`);
  console.log('PASS: Monaco open, edit, undo, redo, save and Find');
} catch (error) {
  console.error(await host?.cdp.evaluate(`document.querySelector('[data-gpui="git-file-source"]')?.shadowRoot?.querySelector('.view-lines')?.textContent`));
  console.error(await host?.cdp.evaluate('document.body.innerText.slice(-450)'));
  console.error(host?.getOutput().err.slice(-1200));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
