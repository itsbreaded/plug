import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-git' });
run.env.PLUG_BACKGROUND_TEST = '1';
const id = 'files-git';
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: [id] }));
fs.mkdirSync(run.workDir, { recursive: true });
execFileSync('git', ['init', '-q'], { cwd: run.workDir });
const file = join(run.workDir, 'sample.js');
const initial = '\ufeffconst greeting = "hello \u{1F30E}";\r\nconsole.log(greeting);\r\n';
fs.writeFileSync(file, initial);
fs.writeFileSync(join(run.workDir, 'mixed.js'), 'one\r\ntwo\n');
fs.writeFileSync(join(run.workDir, 'other.js'), 'const other = 42;');
fs.writeFileSync(join(run.workDir, 'page.html'), '<h1>Local preview</h1>');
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
  const plugins = `window.__plug.getState().mods.plugins.filter(p => p.id === '${id}')`;
  assert.deepEqual(await cdp.evaluate(plugins + '.map(p => [p.source, p.enabledByDefault])'),
    [['bundled', false]]);
  assert.equal(await cdp.evaluate(`document.querySelectorAll('[aria-label="Files & Git"]').length`), 1);
  await cdp.evaluate(button + '.click()');
  const explorer = `document.querySelector('[data-gpui="workspace-explorer"]')`;
  await wait(explorer);
  await cdp.evaluate(explorer + '.click()');
  const row = `document.querySelector('[data-gpui="explorer-sample.js"]')`;
  await wait(row);
  const engineLoaded = "performance.getEntriesByType('resource').some(e => e.name.includes('/engine.js'))";
  assert.equal(await cdp.evaluate(engineLoaded), false);
  await cdp.evaluate(row + '.click()');
  const source = `document.querySelector('[data-gpui="git-file-source"]')`;
  const editor = source + '?.shadowRoot';
  const text = editor + "?.querySelector('.view-lines')?.textContent";
  await wait(text + "?.includes('greeting')");
  assert.equal(await cdp.evaluate(engineLoaded), true);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    assert.equal(await cdp.evaluate('innerWidth'), width);
    await sleep(450);
    await cdp.screenshot(join(run.screensDir, width + '.png'));
  }
  const target = editor + ".querySelector('.view-lines')";
  const focusEditor = async () => {
    const point = await cdp.evaluate(target + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent', { type, x: point.x + 8, y: point.y + 8, button: 'left', clickCount: 1 });
  };
  await focusEditor();
  await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
  await cdp.key('t', 'KeyT', 84);
  await cdp.key('e', 'KeyE', 69);
  await cdp.key('s', 'KeyS', 83);
  await cdp.key('t', 'KeyT', 84);
  await wait(text + "?.includes('test')");
  const openFile = async name => {
    const back = `document.querySelector('[data-gpui="explorer-list-back"]')`;
    await wait(back);
    await cdp.evaluate(back + '.click()');
    const fileRow = `document.querySelector('[data-gpui="explorer-${name}"]')`;
    await wait(fileRow);
    await cdp.evaluate(fileRow + '.click()');
  };
  await openFile('other.js');
  await wait(text + "?.includes('other')");
  await openFile('sample.js');
  await wait(text + "?.includes('testconst')");
  await focusEditor();
  await cdp.key('z', 'KeyZ', 90, { modifiers: 2, ctrlKey: true });
  await wait("!" + text + "?.includes('test')");
  await cdp.key('y', 'KeyY', 89, { modifiers: 2, ctrlKey: true });
  await wait(text + "?.includes('test')");
  await cdp.key('s', 'KeyS', 83, { modifiers: 2, ctrlKey: true });
  for (let i = 0; i < 60 && fs.readFileSync(file, 'utf8') === initial; i++) await sleep(100);
  assert.equal(fs.readFileSync(file, 'utf8'), initial.replace('const', 'testconst'));
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  await wait(`document.querySelector('[data-gpui="file-find-bar"] input')`);
  console.log('PASS:', 'bundled Monaco', 'open, edit, undo, redo, save and Find');
  await openFile('mixed.js');
  await wait(source + "?.tagName === 'TEXTAREA' && " + source + '?.readOnly');
  assert.equal(fs.readFileSync(join(run.workDir, 'mixed.js'), 'utf8'), 'one\r\ntwo\n');
  await openFile('page.html');
  await wait(text + "?.includes('preview')");
  await cdp.evaluate(`document.querySelector('[data-gpui="file-html-pane"]').click()`);
  await wait(`document.querySelector('iframe[sandbox]')?.srcdoc.includes('Local preview')`);
  console.log('PASS: sandboxed HTML preview');
  await host.close();
  host = await launchApp(run);
  await host.cdp.waitFor(`!!${button}`);
  assert.deepEqual(await host.cdp.evaluate(plugins + '.map(p => p.source)'), ['bundled']);
  await host.cdp.evaluate(`if (${button}.getAttribute('aria-pressed') !== 'true') ${button}.click()`);
  await host.cdp.waitFor(`!!${explorer}`);
  console.log('PASS: bundled activation across restart');
} catch (error) {
  console.error(await host?.cdp.evaluate(`document.querySelector('[data-gpui="git-file-source"]')?.shadowRoot?.querySelector('.view-lines')?.textContent`));
  console.error(await host?.cdp.evaluate('document.body.innerText.slice(-450)'));
  console.error(host?.getOutput().err.slice(-1200));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
