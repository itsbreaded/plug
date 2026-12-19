import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-right-click' });
run.env.PLUG_BACKGROUND_TEST = '1';
const dist = join(appDir, 'dist', 'Plug-win32-x64');
const call = (...args) => JSON.parse(execFileSync(join(dist, 'bin', 'plug.exe'),
  ['--app-home', run.appHome, '--json', ...args], { env: run.env, encoding: 'utf8', windowsHide: true, timeout: 10000 })).result;
const file = join(run.workDir, 'reports');
writeFileSync(file, '');
const bytes = () => readFileSync(file, 'utf8');
const reporter = `
process.stdin.setRawMode(true);
process.stdin.on('data', data => {
  if (data.toString() === 'q') process.stdout.write('\\x1b[?1002l');
  else require('node:fs').appendFileSync(process.argv[1], data);
});
process.stdout.write('\\x1b[?1002h\\x1b[?1006hMouse fixture');
`;
let host, core;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { mode: 'right-click', packaged: join(dist, 'Plug.exe') });
  const { cdp } = host;
  await cdp.waitFor('window.__plug?.kernel?.getState().world.connected');
  assert.equal(call('api', 'schema', '--live').methods['pane.input.set'].available, true);
  const space = call('space', 'create', '--cwd', run.workDir, '--focus');
  const pane = call('pane', 'split', '--pane', space.paneId, '--direction', 'right', '--',
    process.execPath, '-e', reporter, file);
  const tracking = 'window.__plug.kernel.getApi().terminalMouseTracking(' + JSON.stringify(pane.terminal) + ')';
  await cdp.waitFor(tracking, { label: 'mouse reporting' });
  const set = value => call('pane', 'input', 'set', '--pane', pane.paneId, '--right-click', value);
  const active = () => call('pane', 'current', '--focused').paneId;
  const menu = "document.querySelector('[data-menu-key=rename]')";
  const click = async (modifiers = 0, outside = false) => {
    const point = await cdp.evaluate(`(() => {
      const box = document.querySelector('[data-plug-pane-id="${pane.paneId}"] .plug-terminal-host').getBoundingClientRect();
      return {x:box.left + 38, y:box.top + 37};
    })()`);
    const event = { ...point, button: 'right', modifiers, clickCount: 1 };
    await cdp.send('Input.dispatchMouseEvent', { ...event, type: 'mousePressed', buttons: 2 });
    await cdp.send('Input.dispatchMouseEvent', { ...event, type: 'mouseReleased', buttons: 0,
      x: outside ? 10 : point.x });
  };
  const dismiss = async () => {
    await cdp.waitFor('!!' + menu, { label: 'pane menu' });
    await cdp.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
    await cdp.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
    await cdp.waitFor('!' + menu);
  };
  assert.equal(set('herdr').rightClick, 'plug');
  assert.equal(active(), space.paneId);
  for (const width of [1280, 720]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await click();
    await cdp.waitFor('!!' + menu);
    await cdp.screenshot(join(run.screensDir, 'pane-menu-' + width + '.png'));
    await dismiss();
    assert.equal(active(), space.paneId);
    assert.equal(bytes(), '');
  }
  assert.equal(set('pane').rightClick, 'pane');
  const other = call('tab', 'create', '--space', space.spaceId, '--focus');
  await cdp.waitFor('window.__plug.kernel.getActiveAddress() === ' + JSON.stringify(other.terminal));
  call('tab', 'focus', '--tab', space.tabId);
  await cdp.waitFor(tracking);
  for (const modifier of [2, 8]) {
    await click(modifier);
    await dismiss();
    assert.equal(active(), space.paneId);
    assert.equal(bytes(), '');
  }
  await click(0, true);
  await cdp.waitFor('window.__plug.kernel.getActiveAddress() === ' + JSON.stringify(pane.terminal));
  for (let i = 0; i < 50 && !bytes().endsWith('m'); i++) await sleep(50);
  assert.match(bytes(), /^\x1b\[<2;\d+;\d+M\x1b\[<2;\d+;\d+m$/);
  assert.equal(await cdp.evaluate('!!' + menu), false);
  // A new sidebar press must still open its own menu after the child-owned release.
  const sidebar = await cdp.evaluate(`(() => {
    const box = document.querySelector('.plug-space.active').getBoundingClientRect();
    return {x:box.left + 10, y:box.top + box.height / 2};
  })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent',
    { ...sidebar, type, button:'right', buttons:type === 'mousePressed' ? 2 : 0, clickCount:1 });
  await dismiss();
  const reports = bytes();
  call('pane', 'send-text', '--pane', pane.paneId, '--text', 'q');
  await cdp.waitFor('!' + tracking);
  await click();
  await dismiss();
  assert.equal(bytes(), reports);
  assert.equal(set('default').rightClick, 'default');
  await click();
  await sleep(100);
  assert.equal(await cdp.evaluate('!!' + menu), false);
  console.log('Pane input routing passed', run.screensDir);
} finally {
  await host?.close();
  if (core) stopIsolatedCore(run);
}
