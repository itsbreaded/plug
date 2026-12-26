import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-git-actions' });
run.env.PLUG_BACKGROUND_TEST = '1';
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
const path = name => join(run.workDir, name);
const read = name => fs.readFileSync(path(name), 'utf8');
fs.mkdirSync(path('nested'), { recursive: true });
fs.mkdirSync(path('outside'));
fs.mkdirSync(path('denied'));
fs.symlinkSync(path('outside'), path('linked'), 'junction');
fs.writeFileSync(path('sample.txt'), 'keep');
fs.writeFileSync(path('draft.txt'), 'initial');
execFileSync('git', ['init', '-q'], { cwd: run.workDir, windowsHide: true });
console.log(run.screensDir);
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { packaged: process.argv[2], withoutSystemNode: true });
  const { cdp } = host;
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 9000 });
  const select = id => 'document.querySelector(\'[data-files-id="' + id + '"]\')';
  const click = async id => {
    const item = select('explorer-' + id);
    await wait(item + ' && !' + item + '.disabled');
    await cdp.evaluate(item + '.click()');
  };
  const menu = async (file, action) => {
    const row = select('explorer-' + file);
    await wait(row);
    await cdp.evaluate(row + ".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:390,clientY:190}))");
    if (action) await click(action);
  };
  const typeName = async name => {
    const input = "document.querySelector('dialog[open] input[name=filename]')";
    await wait(input);
    await cdp.evaluate(input + '.value = ' + JSON.stringify(name));
  };
  const dialog = "document.querySelector('dialog[open]')";
  const error = fragment => wait(dialog + '?.querySelector("[role=alert]")?.textContent.includes(' + JSON.stringify(fragment) + ')');
  const confirm = async () => {
    await click('confirm');
    await wait('!' + dialog);
  };
  await cdp.evaluate("window.plug.action('space.new',{name:'Explorer',folder:" + JSON.stringify(run.workDir) + "})");
  const plugin = 'document.querySelector(\'[aria-label="Files & Git"]\')';
  await wait(plugin);
  await cdp.evaluate(plugin + '.click()');
  await wait(select('workspace-explorer'));
  await cdp.evaluate(select('workspace-explorer') + '.click()');
  await wait(select('explorer-sample.txt'));
  await menu('sample.txt');
  await wait(dialog + "?.querySelector('button')===document.activeElement");
  await cdp.key('End', 'End', 35);
  await wait("Array.from(" + dialog + ".querySelectorAll('button')).at(-1)===document.activeElement");
  await cdp.key('Escape', 'Escape', 27);
  await wait('!' + dialog);
  await menu('root');
  await typeName('../escape.txt');
  await click('confirm');
  await error('single valid');
  assert.equal(fs.existsSync(path('../escape.txt')), false);
  await typeName('new.txt');
  await confirm();
  assert.equal(read('new.txt'), '');
  await menu('nested');
  await typeName('child.txt');
  await confirm();
  await wait(select('explorer-nested/child.txt'));
  assert.equal(read('nested/child.txt'), '');
  await menu('linked');
  await error('without links');
  await click('cancel');
  if (process.platform === 'win32') {
    const runLocal = (file, args) => execFileSync(file, args, { encoding: 'utf8', windowsHide: true });
    const sid = '*' + runLocal('whoami', ['/user', '/fo', 'csv', '/nh']).match(/S-1-[\d-]+/)[0];
    runLocal('icacls', [path('denied'), '/deny', sid + ':(WD)']);
    try {
      await menu('denied');
      await typeName('blocked.txt');
      await click('confirm');
      await wait(dialog + '?.querySelector("[role=alert]")?.textContent.match(/EPERM|EACCES/)');
      assert.equal(fs.existsSync(path('denied/blocked.txt')), false);
      await click('cancel');
    } finally {
      runLocal('icacls', [path('denied'), '/remove:d', sid]);
    }
    console.log('PASS: local permission denial shown, target unchanged');
  }
  await menu('sample.txt', 'rename');
  await typeName('new.txt');
  await click('confirm');
  await error('already exists');
  assert.equal(read('new.txt'), '');
  assert.equal(read('sample.txt'), 'keep');
  await typeName('renamed.txt');
  await confirm();
  await wait(select('explorer-renamed.txt'));
  assert.equal(read('renamed.txt'), 'keep');
  assert.equal(fs.existsSync(path('sample.txt')), false);
  console.log('PASS: create, nested folders, linked folder guard, traversal, rename and collision');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await menu('renamed.txt', 'delete');
    await wait(select('explorer-confirm') + '?.disabled === false');
    await cdp.screenshot(join(run.screensDir, 'actions-' + width + '.png'));
    await click('cancel');
    assert.equal(read('renamed.txt'), 'keep');
  }
  await menu('renamed.txt', 'delete');
  await wait(select('explorer-confirm') + '?.disabled === false');
  fs.writeFileSync(path('renamed.txt'), 'external change');
  await click('confirm');
  await error('target changed');
  await click('cancel');
  assert.equal(read('renamed.txt'), 'external change');
  await menu('renamed.txt', 'delete');
  await confirm();
  await wait('!' + select('explorer-renamed.txt'));
  assert.equal(fs.existsSync(path('renamed.txt')), false);
  console.log('PASS: cancel, stale-target refusal, confirmed removal and refresh');
  await click('draft.txt');
  const lines = select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')";
  await wait(lines + "?.textContent.includes('initial')");
  const point = await cdp.evaluate(lines + '.getBoundingClientRect().toJSON()');
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: point.x + 8, y: point.y + 8, button: 'left', clickCount: 1 });
  await cdp.key('z', 'KeyZ', 90);
  await wait(lines + "?.textContent.includes('z')");
  await click('list-back');
  await menu('draft.txt', 'delete');
  await click('confirm');
  await error('draft');
  await click('cancel');
  assert.equal(read('draft.txt'), 'initial');
  await click('draft.txt');
  await wait(lines + "?.textContent.includes('z')");
  console.log('PASS: dirty draft protected and retained');
} catch (error) {
  console.error(await host?.cdp.evaluate('document.body.innerText.replace(/\\s+/g, " ").slice(-560)'));
  console.error(host?.getOutput().err.slice(-1000));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
