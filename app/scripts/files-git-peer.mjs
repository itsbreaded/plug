import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-peer' });
run.env.PLUG_BACKGROUND_TEST = '1';
console.log(run.screensDir);
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
execFileSync('git', ['init', '-q'], { cwd: run.workDir, windowsHide: true });
const file = join(run.workDir, 'same.js');
writeFileSync(file, 'const base = 7;');
writeFileSync(join(run.workDir, 'another.js'), 'const delayed = 8;');
writeFileSync(join(run.workDir, 'final.js'), 'const late = 9;');
const pause = join(run.runDir, 'disconnect');
const remoteRun = prepareRun({ prefix: 'plug-peer-2' });
let core, host, remoteCore;
try {
  core = await startIsolatedCore(run);
  remoteCore = await startIsolatedCore(remoteRun);
  assert.notEqual(remoteCore.manifest.coreId, core.manifest.coreId);
  const connector = join(run.runDir, 'remote.cjs');
  const remoteEnv = Object.fromEntries(Object.entries(remoteRun.env).filter(([key]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)));
  writeFileSync(connector, `const interrupted = () => require('node:fs').existsSync(${JSON.stringify(pause)});
    if (interrupted()) process.exit(1);
    const child = require('node:child_process').spawn('hc.exe',
    ['connect', '--session', ${JSON.stringify(remoteRun.session)}],
    { env: { ...process.env, ...${JSON.stringify(remoteEnv)} }, stdio: 'inherit', windowsHide: true });
    const check = setInterval(() => { if (interrupted()) child.kill(); }, 100);
    child.on('exit', code => { clearInterval(check); process.exitCode = code ?? 1; });`);
  const added = hcCommand(['machine', 'add', '--via', `"${process.execPath}" "${connector}"`, '--name', 'remote-fixture',
    '--session', remoteRun.session, '--temp', '--json'], run.env);
  assert.equal(added.status, 0, added.stderr);

  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const ev = expression => cdp.evaluate(expression);
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 14000 });
  const select = id => 'document.querySelector(\'[data-files-id="' + id + '"]\')';
  const panel = select('workspace-explorer');
  const source = select('git-file-source') + '?.shadowRoot';
  const lines = source + "?.querySelector('.view-lines')";
  const contains = content => lines + '?.textContent.includes(' + JSON.stringify(content) + ')';
  const connected = 'k.getState().world.machines.some(m => m.name === "remote-fixture" && m.connected)';
  const switchTo = async name => {
    const row = '[...document.querySelectorAll(".plug-space-name")].find(n => n.textContent === "' + name + '")';
    await wait(row);
    await ev(row + '.click()');
    await wait('ctx().spaceEntry?.space.name === "' + name + '"');
  };
  async function open() {
    await sleep(450);
    if (!await ev('!!' + panel)) await ev('document.querySelector(\'[aria-label="Files & Git"]\').click()');
    await wait(panel);
    await ev(panel + '.click()');
    await wait(select('explorer-same.js'));
    await ev(select('explorer-same.js') + '.click()');
    await wait(contains('base'));
  }
  async function edit(letter) {
    const r = await ev(lines + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent', { type, x: r.x + 9, y: r.y + 7, button: 'left', clickCount: 1 });
    await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
    await cdp.key(letter, 'Key' + letter.toUpperCase(), letter.toUpperCase().charCodeAt(0));
    await wait(contains(letter + 'const'));
  }
  await ev('window.k = window.__plug.kernel; window.ctx = () => k.getActiveContext()');
  await wait(connected);
  await ev('k.getApi().spaceNew(' + JSON.stringify({ name: 'Primary', folder: run.workDir }) + ')');
  await wait('ctx().spaceEntry?.space.name==="Primary"');
  await open();
  const selection = source + "?.querySelector('.selected-text')?.getBoundingClientRect().width";
  await edit('x');
  await cdp.key('ArrowRight', 'ArrowRight', 39, { modifiers: 8, shiftKey: true });
  await wait(selection + ' > 0');
  const localSelection = await ev(selection);
  console.log('PASS local draft');
  await ev('k.getApi().spaceNew(' + JSON.stringify({ machine: 'remote-fixture', name: 'Secondary', folder: run.workDir }) + ')');
  await wait('ctx().spaceEntry?.space.name==="Secondary"');
  await open();
  assert.equal(await ev(contains('xconst')), false);
  await edit('y');
  for (let i = 0; i < 4; i++) await cdp.key('ArrowRight', 'ArrowRight', 39, { modifiers: 8, shiftKey: true });
  await wait(selection + ' > ' + (localSelection * 3));
  console.log('PASS remote draft');
  await switchTo('Primary');
  await wait(contains('xconst'));
  await wait(selection + ' === ' + localSelection);
  await switchTo('Secondary');
  await wait(contains('yconst'));
  await wait(selection + ' > ' + (localSelection * 3));
  await cdp.screenshot(join(run.screensDir, 'remote.png'));
  await switchTo('Primary');
  await wait(contains('xconst'));
  writeFileSync(pause, '');
  await wait('!' + connected);
  await wait(contains('xconst'));
  unlinkSync(pause);
  await wait(connected);
  await switchTo('Secondary');
  await wait(contains('yconst'));
  assert.equal(readFileSync(file, 'utf8'), 'const base = 7;');
  console.log('PASS selection and disconnect and return');
  // Delay delivery only after a real remote response. Exercise both orders of re-entry.
  await ev(`{
    const host = k.plugins.get('files-git').ctx.host;
    const run = host.run;
    host.run = async (...params) => {
      const [program, args] = params;
      const result = await run(...params);
      if (program === 'hc' && args[0] === 'file' && args[1] === 'read' &&
          args.includes('remote-fixture') && args.at(-1).endsWith(window.holdFile) && !result.code) {
        await new Promise(resolve => { window.releaseRead = resolve; });
      }
      return result;
    };
  } true`);
  const navigate = async file => {
    await wait(select('explorer-list-back'));
    await ev(select('explorer-list-back') + '.click()');
    await wait(select('explorer-' + file));
    await ev(select('explorer-' + file) + '.click()');
  };
  for (const [fileName, expected, returnEarly] of [['another.js', 'delayed', true], ['final.js', 'late', false]]) {
    await ev('window.releaseRead = null; window.holdFile = "' + fileName + '"');
    await navigate(fileName);
    await wait('window.releaseRead != null');
    await switchTo('Primary');
    await wait(contains('xconst'));
    if (returnEarly) await switchTo('Secondary');
    await ev('window.holdFile = null; window.releaseRead()');
    if (!returnEarly) {
      await sleep(650);
      assert.equal(await ev(contains('xconst')), true);
      assert.equal(await ev('ctx().spaceEntry.space.name'), 'Primary');
      await switchTo('Secondary');
    }
    await wait(contains(expected));
    await navigate('same.js');
    await wait(contains('yconst'));
    console.log('PASS returning ' + (returnEarly ? 'before' : 'after') + ' remote response');
  }
} catch (e) {
  console.error(await host?.cdp.evaluate('document.body.innerText.trim().slice(-750)'));
  await host?.cdp.screenshot(join(run.screensDir, 'failure.png'));
  throw e;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
  if (remoteCore) await stopIsolatedCore(remoteRun);
}
