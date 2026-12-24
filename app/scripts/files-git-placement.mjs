import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { appDir, Cdp, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-git-placement' });
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.PLUG_SCHEDULER_HOME = join(run.runDir,'scheduler');
let core, host;
const evaluate = expression => host.cdp.evaluate(expression);
const wait = expression => host.cdp.waitFor('!!(' + expression + ')');
// Offscreen Chromium reports zero viewport dimensions. Exercise the real BrowserWindow.
const entry = join(run.runDir, 'placement.cjs');
const bounds = join(run.runDir, 'bounds.json');
const quit = join(run.runDir, 'quit');
fs.cpSync(join(appDir, 'packages', 'default-bundle'), join(run.runDir, 'bundled'), { recursive: true });
// Expose only the disposable copy's view so the check can pause between
// repository discovery and the first Source Control update.
const viewFile = join(run.runDir, 'bundled/mods/files-git/view.js');
fs.writeFileSync(viewFile, fs.readFileSync(viewFile, 'utf8').replace('view.init?.(props, cx);',
  "view.init?.(props, cx); if (name === 'files-git') window.placementView = { view, cx };"));
fs.writeFileSync(entry, `
  Object.defineProperty(process, 'resourcesPath', { value: ${JSON.stringify(run.runDir)} });
  const { app } = require('electron');
  app.once('quit', (_, code) => require('node:fs').writeFileSync(${JSON.stringify(quit)}, String(code)));
  app.on('browser-window-created', (_, win) => {
    win.webContents.on('did-create-window', child => {
      const report = () => require('node:fs').writeFileSync(${JSON.stringify(bounds)}, JSON.stringify(child.getNormalBounds()));
      report();
      child.on('resize', report);
      child.on('move', report);
      const resize = details => {
        if (details.message === 'resize fixture') child.setBounds({ x: 64, y: 72, width: 812, height: 584 });
        if (details.message === 'move scheduler') child.setBounds({ x: 112, y: 86, width: 650, height: 542 });
        if (details.message === 'move only') child.setPosition(124, 96);
      };
      win.webContents.on('console-message', resize);
      child.once('closed', () => win.webContents.off('console-message', resize));
    });
  });
  require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
`);
function size() {
  const { width, height } = JSON.parse(fs.readFileSync(bounds, 'utf8'));
  return [width, height];
}

async function connectPopup() {
  const pages = await (await fetch(`http://127.0.0.1:${host.cdpPort}/json/list`)).json();
  const windows = pages.filter(page => page.type === 'page' && page.url === 'about:blank');
  assert.equal(windows.length, 1, 'Expected exactly one detached window');
  const popup = new Cdp(windows[0].webSocketDebuggerUrl);
  await popup.connect();
  await popup.evaluate('window.opener.popup = window; true');
  return popup;
}

async function launch({ enabled = true } = {}) {
  if (host) {
    // Let the CDP evaluation return before closing its own target. The quit
    // marker below verifies that the request actually completed.
    await evaluate('void setTimeout(() => plug.windowClose(), 50)');
    host.cdp.close();
    const deadline = Date.now() + 10000;
    while (!fs.existsSync(quit) && Date.now() < deadline) await sleep(50);
    assert.ok(fs.existsSync(quit), 'Closing the main window should quit Plug');
    assert.equal(fs.readFileSync(quit, 'utf8'), '0');
    fs.unlinkSync(quit);
    // The offscreen Electron host can linger after its windows close and quit fires.
    await host.close();
  }
  host = await launchApp(run, { entry });
  await host.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false });
  await evaluate(`{
    const open = window.open.bind(window);
    window.open = (...args) => window.popup = open(...args);
    window.launcher = () => document.querySelector('button[aria-label="Files & Git"]');
    window.tool = (name, doc = document) => doc.querySelector('[data-files-id="workspace-' + name + '"]');
    window.docked = () => document.querySelector('.plug-dock:not([inert])');
    window.detached = () => window.popup && !popup.closed && tool('dock', popup.document);
  }`);
  if (enabled) await wait('launcher()');
}

try {
  console.log(run.runDir);
  core = await startIsolatedCore(run);
  execFileSync('git', ['init', '-q', run.workDir]);
  fs.writeFileSync(join(run.workDir, 'placement.txt'), 'Files & Git restart fixture\n');
  await launch();
  assert.equal(await evaluate('launcher().ariaPressed'), 'false');
  await evaluate("plug.setPluginData('files-git', { detached: false, width: 1280, height: 900 }, 'panel-placement')");
  await launch();
  assert.equal(await evaluate('launcher().ariaPressed'), 'false');
  await evaluate(`plug.action('space.new', {name:'Placement', folder:${JSON.stringify(run.workDir)}})`);
  await wait('__plug.kernel.getActiveContext().address');
  await evaluate('launcher().click()');
  await wait("tool('detach')");
  await evaluate(`docked().querySelector('.plug-dock-grip').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  const dock = "docked()?.style.width === '496px' && tool('detach')";
  await wait(dock);
  await launch();
  await wait(dock);
  const change = "document.querySelector('[data-files-id=\"source-changes-placement.txt\"]')";
  const back = "document.querySelector('[data-files-id=\"source-list-back\"]')";
  // A cold restart can spend more than the CDP default five seconds on the
  // repository snapshot. Require the changes list alone before and after quit.
  const waitForList = () => host.cdp.waitFor('!!' + change + ' && !' + back, { timeoutMs:15000 });
  await wait(change);
  // The workspace may have a cached file list before this panel has
  // processed its first update. Keyboard focus also asks for these rows.
  assert.equal(await evaluate(`(() => {
    const { view } = window.placementView;
    const source = Object.create(view.source);
    source.state = { ...source.state, snapshot:null, reviews:new Map() };
    if (!source.rows().some(row => row.file?.path === 'placement.txt')) return false;
    const marks = source.review('changes');
    source.context = { ...source.context, snapshot:null };
    if (source.rows().length) return false;
    source.context = view.source.context;
    if (source.review('changes') !== marks) return false;
    source.context = { ...source.context, snapshot: { ...source.context.snapshot, head:'another commit' } };
    return source.review('changes') !== marks;
  })()`), true);
  await evaluate(change + '.click()');
  await wait(back);
  await evaluate(`{
    const { cx } = window.placementView;
    cx.spawn(async () => {
      cx.error(new TypeError('fixture task failed'));
      throw new TypeError('fixture task failed');
    });
  }`);
  await wait("__plug.getState().toasts.some(t => t.title === 'Files & Git could not finish an action')");
  assert.equal(await evaluate("__plug.getState().toasts.filter(t => t.title === 'Files & Git could not finish an action').length"), 1);
  assert.equal(await evaluate("document.querySelector('[data-files-git]').textContent.includes('fixture task failed')"), false);
  await wait(back);
  await evaluate(`{
    const { view, cx } = window.placementView;
    window.originalRender = view.render;
    view.render = () => { throw new TypeError('fixture render failed'); };
    cx.notify();
  }`);
  const retry = "document.querySelector('[data-files-git] [role=alert] button')";
  await wait(retry + "?.textContent === 'Try again'");
  assert.equal(await evaluate("document.querySelector('[data-files-git]').textContent.includes('fixture render failed')"), false);
  for (const width of [1280, 680]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height:840, deviceScaleFactor:1, mobile:false });
    await wait(retry);
    await host.cdp.screenshot(join(run.screensDir, 'retry-' + width + '.png'));
  }
  await host.cdp.send('Emulation.setDeviceMetricsOverride', { width:1280, height:840, deviceScaleFactor:1, mobile:false });
  await evaluate("placementView.view.render = originalRender; " + retry + ".click()");
  await wait(back);
  assert.equal(await evaluate("!!" + retry), false);
  console.log('PASS: cached changes, task errors and render retry keep the open diff usable');
  await launch();
  await wait(back);
  await evaluate(back + '.click()');
  await waitForList();
  await evaluate('launcher().click()');
  await wait("launcher().ariaPressed === 'false'");
  await evaluate('launcher().click()');
  await waitForList();
  await launch();
  await wait(dock);
  await waitForList();
  console.log('PASS: restart restores an open diff and remembers Back to Changes with the file still modified');
  await evaluate(change + '.click()');
  await wait(back);
  await evaluate(back + '.focus()');
  await host.cdp.key('Escape', 'Escape', 27);
  await waitForList();
  await launch();
  await wait(dock);
  await waitForList();
  console.log('PASS: Escape returns to the changes list across restart');
  for (const width of [1280, 680]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 840, deviceScaleFactor: 1, mobile: false });
    await wait("tool('detach') && docked().innerText.includes('placement.txt')");
    await host.cdp.screenshot(join(run.screensDir, `restored-dock-${width}.png`));
  }
  await host.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false });
  await evaluate("tool('close').click()");
  await wait("!docked() && launcher().ariaPressed === 'false'");
  await evaluate('launcher().click()');
  await wait(dock);
  await evaluate("tool('detach').click()");
  await wait('detached() && !docked()');
  assert.deepEqual(size(), await evaluate('[Math.min(1280, screen.availWidth), Math.min(900, screen.availHeight)]'));
  await evaluate("console.log('resize fixture')");
  await host.cdp.waitFor("plug.getPluginData('files-git','panel-placement').then(p => p?.width === 812)");
  const resized = async () => {
    await wait('detached() && !docked()');
    assert.deepEqual(JSON.parse(fs.readFileSync(bounds,'utf8')), { x:64, y:72, width:812, height:584 });
  };
  await resized();
  assert.equal(await evaluate('plug.windowToggleMaximize(popup.name).then(r => r.maximized)'), true);
  await wait("popup.document.body.shadowRoot.querySelector('[aria-label=Restore]')");
  await evaluate('detached().click()');
  await wait(dock);
  await evaluate("tool('detach').click()");
  await resized();

  await launch();
  await wait("launcher().ariaPressed === 'true' && !docked()");
  const popup = await connectPopup();
  try {
    await resized();
    for (const width of [1280, 680]) {
      await popup.send('Emulation.setDeviceMetricsOverride', { width, height: 760, deviceScaleFactor: 1, mobile: false });
      await wait("popup.document.querySelector('[data-files-git]')?.innerText.includes('placement.txt')");
      await popup.screenshot(join(run.screensDir, `restored-window-${width}.png`));
    }
  } finally {
    popup.close();
  }
  await evaluate('launcher().click()');
  await wait("launcher().ariaPressed === 'false'");

  await launch();
  assert.equal(await evaluate('launcher().ariaPressed'), 'false');
  await evaluate('launcher().click()');
  await resized();
  await evaluate("popup.document.body.shadowRoot.querySelector('.close').click()");
  await wait("popup.closed && !docked() && launcher().ariaPressed === 'false'");
  await launch();
  assert.equal(await evaluate('launcher().ariaPressed'), 'false');
  // A refused pop-out leaves a usable dock. The next launch can try again.
  await evaluate('window.realOpen = window.open; window.open = () => null; launcher().click()');
  await wait(dock);
  await evaluate("window.open = realOpen; tool('close').click()");
  await wait('!docked()');
  await evaluate('launcher().click()');
  await resized();
  await evaluate('detached().click()');
  await wait(dock);
  await evaluate('launcher().click()');
  await wait('!docked()');
  await launch();
  assert.equal(await evaluate('launcher().ariaPressed'), 'false');
  await evaluate('launcher().click()');
  await wait(dock);
  await evaluate("tool('detach').click()");
  await resized();
  await evaluate("__plug.kernel.toggleMod('plugin', 'files-git')");
  await wait('popup.closed && !launcher()');
  await launch({ enabled: false });
  assert.equal(await evaluate('!!launcher()'), false);
  assert.equal(await evaluate("plug.getPluginData('files-git', 'panel-placement').then(state => state.open)"), true);
  const scheduler = "document.querySelector('button[aria-label=Scheduler]')";
  const floating = "window.popup && !popup.closed && popup.document.querySelector('[data-scheduler] [aria-label=Dock]')";
  const attached = "docked()?.querySelector('[data-scheduler] [aria-label=Detach]')";
  await wait(scheduler);
  await evaluate(scheduler+'.click()');
  await wait(attached);
  await evaluate(attached+'.click()');
  await wait(floating);
  const follow = "popup.document.querySelector('[data-scheduler] [aria-label=\"Follow machine\"]')";
  const picker = "popup.document.querySelector('[data-scheduler] select[aria-label=Machine]')";
  assert.equal(await evaluate(follow+'.checked'),true);
  await evaluate(`{const el=${picker}; el.value='@all'; el.dispatchEvent(new popup.Event('change',{bubbles:true}));}`);
  await wait(`!${follow}.checked && ${picker}.value==='@all'`);
  assert.notDeepEqual(size(),[812,584]);
  await evaluate("console.log('move scheduler')");
  const moved = async (x,y) => {
    const until=Date.now()+5000;
    while (Date.now()<until) {
      const actual = JSON.parse(fs.readFileSync(bounds,'utf8'));
      if (actual.x===x && actual.y===y) break;
      await sleep(50);
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(bounds,'utf8')),{x,y,width:650,height:542});
  };
  await moved(112,86);
  await evaluate("console.log('move only')");
  await moved(124,96);
  await launch({enabled:false});
  await wait(scheduler+".ariaPressed === 'true' && !docked()");
  (await connectPopup()).close();
  await wait(floating);
  await moved(124,96);
  assert.equal(await evaluate(follow+'.checked'),false);
  assert.equal(await evaluate(picker+'.value'),'@all');
  await evaluate(follow+'.click()');
  await wait(`${follow}.checked && ${picker}.value===''`);
  await evaluate(scheduler+'.click()');
  await wait(scheduler+".ariaPressed === 'false'");
  await launch({enabled:false});
  await wait(scheduler);
  assert.equal(await evaluate(scheduler+'.ariaPressed'),'false');
  await evaluate(scheduler+'.click()');
  await wait(floating);
  await moved(124,96);
  await evaluate("popup.document.querySelector('[data-scheduler] [aria-label=Dock]').click()");
  await wait(attached);
  await launch({enabled:false});
  await wait(attached);
  assert.equal(await evaluate("docked().querySelector('[aria-label=\"Follow machine\"]').checked"),true);
  console.log('PASS: open dock and window restore automatically, hidden and closed stay closed, sizes and preferred mode persist');
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
