import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-directory-history' });
run.env.PLUG_BACKGROUND_TEST = '1';
const chosen = join(run.workDir, 'selected');
mkdirSync(chosen);
const entry = join(run.runDir, 'picker.cjs');
const log = join(run.runDir, 'dialogs.json');
const release = join(run.runDir, 'release-dialog-');
let host;
async function start(answers) {
  // Exercise the real renderer, IPC and profile. Replace only the OS modal.
  writeFileSync(entry, `
    const paths = [], answers = ${JSON.stringify(answers)};
    require('electron').dialog.showOpenDialog = async (owner, options) => {
      require('node:assert/strict').deepEqual(options.properties, ['openDirectory']);
      paths.push(options.defaultPath);
      require('node:fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify(paths));
      const answer = answers.shift();
      if (answer === 'failure') throw Error('Dialog service unavailable');
      if (answer && [1, 4].includes(paths.length)) {
        const token = ${JSON.stringify(release)} + paths.length;
        for (let i = 0; i < 300 && !require('node:fs').existsSync(token); i++)
          await new Promise(resolve => setTimeout(resolve, 30));
        require('node:fs').writeFileSync(token + '.returned', 'ok');
      }
      return { canceled: !answer, filePaths: answer ? [answer] : [] };
    };
    require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
  `);
  host = await launchApp(run, { entry });
  await host.cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await host.cdp.evaluate(`window.api=__plug.kernel.getApi(); api.openOverlay('space-folder'); true`);
  await host.cdp.waitFor(`!!document.querySelector('[aria-label="Space folder"]')`);
  await ev(`window.folder=document.querySelector('[aria-label="Space folder"]');
    window.browse=folder.parentElement.querySelector('button'); true`);
}
const ev = expression => host.cdp.evaluate(expression);
const paths = () => JSON.parse(readFileSync(log, 'utf8'));
const pick = purpose => ev('api.pickDirectory(' + JSON.stringify(purpose) + ')');
await startIsolatedCore(run);
try {
  await start([chosen, run.workDir, null, run.workDir, null]);
  await ev('browse.click()');
  await host.cdp.waitFor('browse.disabled');
  assert.ok(await ev(`folder.disabled && document.querySelector('[aria-label="Space machine"]').disabled &&
    folder.closest('.plug-modal').querySelector('.plug-modal-foot .primary').disabled`));
  await ev('browse.click()');
  for (const width of [1280, 440]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(100);
    await host.cdp.screenshot(join(run.screensDir, 'browse-' + width + '.png'));
  }
  writeFileSync(release + '1', 'go');
  await host.cdp.waitFor('folder.value===' + JSON.stringify(chosen));
  await host.cdp.waitFor('!browse.disabled && !folder.disabled');
  assert.equal(await pick('another-purpose'), run.workDir);
  assert.equal(await pick('new-space'), null);
  const home = paths()[0];
  assert.deepEqual(paths(), [home, home, chosen]);
  // A dialog already open when its layout goes away can still return a path.
  await ev('browse.click()');
  for (let i = 0; i < 100 && paths().length < 4; i++) await sleep(25);
  assert.equal(paths().length, 4);
  await ev("folder.closest('.plug-modal').querySelector('.plug-modal-close').click()");
  await host.cdp.waitFor('!folder.isConnected');
  await ev("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
  writeFileSync(release + '4', 'go');
  for (let i = 0; i < 100 && !existsSync(release + '4.returned'); i++) await sleep(25);
  assert.ok(existsSync(release + '4.returned'));
  assert.equal(await pick('new-space'), null);
  assert.deepEqual(paths(), [home, home, chosen, chosen, chosen]);
  await host.close();
  host = null;
  await start([null, null, 'failure', null, chosen, null]);
  assert.equal(await pick('new-space'), null);
  assert.equal(await pick('another-purpose'), null);
  // A failed native dialog must leave the typed folder and history intact.
  // Try again, cancel, then select a folder in the same form.
  await ev(`folder.value=${JSON.stringify(run.workDir)};
    folder.dispatchEvent(new Event('input', { bubbles:true })); browse.click()`);
  const error = "folder.closest('.plug-modal').querySelector('.plug-error-line')";
  await host.cdp.waitFor(error + ' && !browse.disabled && !folder.disabled');
  assert.equal(await ev('folder.value'), run.workDir);
  assert.equal(await ev(error + ".getAttribute('role')"), 'alert');
  assert.match(await ev(error + '.textContent'), /^Could not open the folder picker\. Try Browse again/);
  for (const width of [1280, 440]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(100);
    assert(await ev("folder.closest('.plug-modal').scrollWidth <= innerWidth"));
    await host.cdp.screenshot(join(run.screensDir, 'browse-retry-' + width + '.png'));
  }
  await ev('browse.click()');
  await host.cdp.waitFor('!' + error + ' && !browse.disabled');
  assert.equal(await ev('folder.value'), run.workDir);
  await ev('browse.click()');
  await host.cdp.waitFor('folder.value===' + JSON.stringify(chosen) + ' && !browse.disabled');
  rmdirSync(chosen);
  assert.equal(await pick('new-space'), null);
  assert.deepEqual(paths(), [chosen, run.workDir, chosen, chosen, chosen, home]);
  console.log('Directory history passed', run.runDir);
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
