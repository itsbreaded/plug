import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-git-placement' });
run.env.PLUG_BACKGROUND_TEST = '1';
let core, host;
const evaluate = expression => host.cdp.evaluate(expression);
const wait = expression => host.cdp.waitFor('!!(' + expression + ')');
// Offscreen Chromium reports zero viewport dimensions. Exercise the real BrowserWindow.
const entry = join(run.runDir, 'placement.cjs');
const bounds = join(run.runDir, 'bounds.json');
fs.writeFileSync(entry, `
  require('electron').app.on('browser-window-created', (_, win) => {
    win.webContents.on('did-create-window', child => {
      const report = () => require('node:fs').writeFileSync(${JSON.stringify(bounds)}, JSON.stringify(child.getNormalBounds()));
      report();
      child.on('resize', report);
      const resize = details => {
        if (details.message === 'resize fixture') child.setSize(812, 584);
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

async function launch() {
  await host?.close();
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
  await wait('launcher()');
  assert.equal(await evaluate('launcher().ariaPressed'), 'false');
}

try {
  console.log(run.runDir);
  core = await startIsolatedCore(run);
  await launch();
  await evaluate("plug.action('space.new', {name:'Placement'})");
  await wait('__plug.kernel.getActiveContext().address');
  await evaluate('launcher().click()');
  await wait("tool('detach')");
  await evaluate(`docked().querySelector('.plug-dock-grip').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  const dock = "docked()?.style.width === '496px' && tool('detach')";
  await wait(dock);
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
    assert.deepEqual(size(), [812, 584]);
  };
  await resized();
  assert.equal(await evaluate('plug.windowToggleMaximize(popup.name).then(r => r.maximized)'), true);
  await wait("popup.document.body.shadowRoot.querySelector('[aria-label=Restore]')");
  await evaluate('detached().click()');
  await wait(dock);
  await evaluate("tool('detach').click()");
  await resized();
  await evaluate('launcher().click()');
  await wait("launcher().ariaPressed === 'false'");

  await launch();
  await evaluate('launcher().click()');
  await resized();
  await evaluate("popup.document.body.shadowRoot.querySelector('.close').click()");
  await wait("popup.closed && !docked() && launcher().ariaPressed === 'false'");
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
  await evaluate('launcher().click()');
  await wait(dock);
  await evaluate("tool('detach').click()");
  await resized();
  console.log('PASS: separate dock and window sizes, Close, launcher, reattachment and both restart modes');
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
