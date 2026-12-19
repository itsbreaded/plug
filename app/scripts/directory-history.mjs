import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-directory-history' });
const chosen = join(run.workDir, 'selected');
mkdirSync(chosen);
const entry = join(run.runDir, 'picker.cjs');
const log = join(run.runDir, 'dialogs.json');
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
      return { canceled: !answer, filePaths: answer ? [answer] : [] };
    };
    require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
  `);
  host = await launchApp(run, { entry });
  await host.cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await host.cdp.evaluate(`window.api=__plug.kernel.getApi(); api.openOverlay('space-folder'); true`);
  await host.cdp.waitFor(`!!document.querySelector('[aria-label="Space folder"]')`);
}
const ev = expression => host.cdp.evaluate(expression);
const paths = () => JSON.parse(readFileSync(log, 'utf8'));
const pick = purpose => ev('api.pickDirectory(' + JSON.stringify(purpose) + ')');
await startIsolatedCore(run);
try {
  await start([chosen, run.workDir, null]);
  await ev(`window.folder=document.querySelector('[aria-label="Space folder"]');
    [...folder.parentElement.querySelectorAll('button')].find(b=>b.textContent==='Browse').click()`);
  await host.cdp.waitFor('folder.value===' + JSON.stringify(chosen));
  assert.equal(await pick('another-purpose'), run.workDir);
  assert.equal(await pick('new-space'), null);
  const home = paths()[0];
  assert.deepEqual(paths(), [home, home, chosen]);
  await host.close();
  host = null;
  await start([null, null, null]);
  assert.equal(await pick('new-space'), null);
  assert.equal(await pick('another-purpose'), null);
  rmdirSync(chosen);
  assert.equal(await pick('new-space'), null);
  assert.deepEqual(paths(), [chosen, run.workDir, home]);
  console.log('Directory history passed', run.runDir);
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
