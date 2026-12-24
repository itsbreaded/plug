import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore, sleep } from './lib-run.mjs';

import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-files-peer' });
run.env.PLUG_BACKGROUND_TEST = '1';
console.log(run.screensDir);
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
execFileSync('git', ['init', '-q'], { cwd: run.workDir, windowsHide: true });
const file = join(run.workDir, 'same.js');
writeFileSync(file, 'const base = 7;');
writeFileSync(join(run.workDir, 'another.js'), 'const delayed = 8;');
writeFileSync(join(run.workDir, 'final.js'), 'const late = 9;');
const saveName = 'remote save.js';
const saveFile = join(run.workDir, saveName);
const original = '\ufeffconst text = "\u03bb\u{1f30e}";\r\n' + '// repeated\r\n'.repeat(5200);
writeFileSync(saveFile, original);
const replacement = prepareRun({ prefix: 'plug-peer-3' });
const remoteRun = prepareRun({ prefix: 'plug-peer-2' });
let core, host, remoteCore, replacementCore;
try {
  core = await startIsolatedCore(run);
  remoteCore = await startIsolatedCore(remoteRun);
  assert.notEqual(remoteCore.manifest.coreId, core.manifest.coreId);
  const peer = connectSessionPeer(run, remoteRun);

  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const ev = expression => cdp.evaluate(expression);
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 14000 });
  const select = id => 'document.querySelector(\'[data-files-id="' + id + '"]\')';
  const panel = select('workspace-explorer');
  const source = select('git-file-source') + '?.shadowRoot';
  const lines = source + "?.querySelector('.view-lines')";
  const contains = content => lines + '?.textContent.includes(' + JSON.stringify(content) + ')';
  const connected = 'k.getState().world.machines.some(m => m.name === "peer" && m.connected)';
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
  async function edit(letter, prefix = 'const') {
    const r = await ev(lines + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent', { type, x: r.x + 9, y: r.y + 7, button: 'left', clickCount: 1 });
    await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
    await cdp.key(letter, 'Key' + letter.toUpperCase(), letter.toUpperCase().charCodeAt(0));
    await wait(contains(letter + prefix));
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
  const fixture = join(run.runDir, 'reporter.cjs');
  writeFileSync(fixture, String.raw`
    const report = state => process.stdout.write('\x1b]7501;state=' + state + ':app=codex\x07');
    report('working');
    process.stdin.setRawMode(true);
    process.stdin.on('data', () => report('done'));
  `);
  await ev("window.plug.action('space.new'," + JSON.stringify({
    machine: 'peer', name: 'Secondary', folder: run.workDir, argv: [process.execPath, fixture],
  }) + ')');
  await switchTo('Secondary');
  await wait(panel);
  await ev(panel + '.click()');
  await wait(select('explorer-same.js'));
  const address = await ev('ctx().address');
  assert.ok(address.startsWith('peer/'));
  const report = async state => {
    if (state === 'done') await ev(`window.plug.sendInput(${JSON.stringify(address)},new TextEncoder().encode('done'))`);
    await wait(`k.getState().world.terminals.some(t=>t.address===${JSON.stringify(address)} && t.status?.state==='${state}')`);
  };
  await report('working');
  await sleep(600);
  for (const state of ['working', 'done']) {
    const name = state + '.js';
    writeFileSync(join(run.workDir, name), '// ' + state);
    const start = Date.now();
    if (state === 'done') await report(state);
    const row = select('explorer-' + name);
    await cdp.waitFor('!!' + row, { label: row, timeoutMs: 6500 });
    console.log('PASS peer refresh', state, Date.now() - start, 'ms');
  }
  await ev(select('explorer-same.js') + '.click()');
  await wait(contains('base'));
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
  const remoteSelection = await ev('k.getState().view.activeSpace');
  peer.disconnect();
  await wait('!' + connected);
  await wait('!ctx().address');
  assert.equal(await ev('k.getState().view.activeSpace'), remoteSelection);
  await wait('document.body.innerText.includes("Files & Git will resume")');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await wait('[...document.querySelectorAll(".plug-machine-name")].some(n => n.textContent === "peer")');
    await cdp.screenshot(join(run.screensDir, 'offline-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await switchTo('Primary');
  await wait(contains('xconst'));
  peer.reconnect();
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
          args.includes('peer') && args.at(-1).endsWith(window.holdFile) && !result.code) {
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

  await navigate(saveName);
  await wait(contains('const'));
  await edit('z');
  await cdp.key('s', 'KeyS', 83, { modifiers: 2, ctrlKey: true });
  const saved = original.replace('const', 'zconst');
  for (let i = 0; i < 100 && readFileSync(saveFile, 'utf8') !== saved; i++) await sleep(100);
  assert.ok(readFileSync(saveFile, 'utf8') === saved, 'Remote save must preserve BOM, CRLF and Unicode');
  console.log('PASS remote streamed write');

  // Change the file after the editor has verified its old contents.
  await ev(`{
    const host = k.plugins.get('files-git').ctx.host;
    const spawn = host.spawn;
    host.spawn = async (...args) => {
      if (args[0] !== 'hc' || !args[1].includes('peer') || !args[1].some(arg => arg.endsWith(${JSON.stringify(saveName)})))
        return spawn(...args);
      host.spawn = spawn;
      await new Promise(resolve => { window.resumeWrite = resolve; });
      const child = await spawn(...args);
      child.completed.then(() => { window.writeEnded = true; });
      return child;
    };
  } true`);
  await edit('a', 'zconst');
  await cdp.key('s', 'KeyS', 83, { modifiers: 2, ctrlKey: true });
  await wait('window.resumeWrite != null');
  const concurrent = saved.replace('zconst', 'bconst');
  writeFileSync(saveFile, concurrent);
  await ev('window.resumeWrite()');
  await wait('window.writeEnded');
  assert.equal(readFileSync(saveFile, 'utf8') === concurrent, true, 'A concurrent remote edit must survive');
  await wait(contains('azconst'));
  await wait('document.body.innerText.includes("on peer. The file changed on disk")');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    await cdp.screenshot(join(run.screensDir, 'remote-conflict-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  console.log('PASS remote conflict preserves disk and draft');
  await navigate('same.js');
  await wait(contains('yconst'));
  // Hold the pre-save read after it reached the original core. A new peer
  // behind the same alias and path must never receive that pending save.
  await ev('window.releaseRead = null; window.holdFile = "same.js"');
  await edit('q', 'yconst');
  await cdp.key('s', 'KeyS', 83, { modifiers: 2, ctrlKey: true });
  await wait('window.releaseRead != null');
  await switchTo('Primary');
  await wait(contains('xconst'));
  replacementCore = await startIsolatedCore(replacement);
  assert.notEqual(replacementCore.manifest.coreId, remoteCore.manifest.coreId);
  const removed = hcCommand(['machine', 'rm', 'peer'], run.env);
  assert.equal(removed.status, 0, removed.stderr);
  await wait('!k.getState().world.machines.some(m=>m.name==="peer")');
  connectSessionPeer(run, replacement);
  await wait('k.getState().world.machines.some(m=>m.name==="peer" && m.connected && m.raw.id===' +
    JSON.stringify(replacementCore.manifest.coreId) + ')');
  await ev('window.holdFile = null; window.releaseRead()');
  await wait(contains('xconst'));
  await ev('k.getApi().spaceNew(' + JSON.stringify({ machine: 'peer', name: 'Replacement', folder: run.workDir }) + ')');
  await wait('ctx().spaceEntry?.space.name==="Replacement"');
  await wait(panel);
  await ev(panel + '.click()');
  await wait(contains('base') + '||' + select('explorer-same.js'));
  if (!await ev('!!' + lines)) await ev(select('explorer-same.js') + '.click()');
  await wait(contains('base'));
  assert.equal(await ev(contains('yconst')), false);
  assert.equal(readFileSync(file, 'utf8'), 'const base = 7;');
  console.log('PASS peer alias replacement and local draft retention');

  // The machine may still report connected while its terminal list is incomplete.
  // Replay that poll against the live picker and then restore the real snapshot.
  const field = select('remote-directory') + "?.querySelector('input')";
  if (process.platform === 'win32') {
    const drive = select('remote-folder-' + run.workDir.slice(0, 2) + '/');
    const picker = select('remote-directory-picker');
    const clearPicker = async () => {
      await wait(field + ' === document.activeElement');
      await cdp.key('a','KeyA',65,{ modifiers:2,ctrlKey:true });
      await cdp.key('Backspace','Backspace',8);
      await wait(field + "?.value==='' && " + drive);
      await cdp.key('Enter','Enter',13);
      assert(!await ev('!!' + select('pin-directory')));
      assert(await ev('!!' + drive));
    };
    for (const opener of ['repo-strip-add','workspace-directory','obsidian-folder']) {
      if (opener === 'obsidian-folder') await ev(select('workspace-obsidian') + '.click()');
      await wait(select(opener));
      await ev(select(opener) + '.click()');
      await clearPicker();
      await cdp.screenshot(join(run.screensDir, opener + '-empty.png'));
      await ev(select('remote-directory-cancel') + '.click()');
      await wait('!' + picker);
    }
    await ev(panel + '.click()');
    await ev("k.getApi().openOverlay('settings:plugins')");
    const gear = "document.querySelector('[data-plugin-id=files-git] .plug-plugin-gear')";
    await wait(gear);
    await ev(gear + '.click()');
    const vault = "document.querySelector('[data-setting-key=vaults]')";
    await wait(vault + "?.querySelector('select')");
    await ev(`{ const machine = ${vault}.querySelector('select'); machine.value='peer'; machine.dispatchEvent(new Event('change',{bubbles:true})); }`);
    await wait(vault + ".querySelector('select').value==='peer'");
    await ev(vault + ".scrollIntoView({block:'end'})");
    await ev(vault + ".querySelector('button').click()");
    await wait(picker);
    await clearPicker();
    await cdp.key('Escape','Escape',27);
    await wait('!' + picker);
    await ev("k.getApi().openOverlay(null)");
    console.log('PASS cleared Add, path, Markdown and Settings pickers show peer drives');
  }
  await ev(select('workspace-directory') + '.click()');
  await wait(field + ' === document.activeElement');
  const selected = await ev('ctx().address');
  if (process.platform === 'win32') {
    const root = run.workDir.slice(0, 2) + '/';
    const up = select('remote-directory-up');
    await ev(`{
      const input = ${field};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(root)});
      input.dispatchEvent(new Event('input', { bubbles:true }));
    }`);
    await wait(up + '?.textContent.includes("Drives")');
    await cdp.key('ArrowDown', 'ArrowDown', 40);
    await cdp.key('Enter', 'Enter', 13);
    const drive = select('remote-folder-' + root);
    await wait(drive);
    assert(!await ev('!!' + select('pin-directory')));
    for (const width of [1280, 680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      await cdp.screenshot(join(run.screensDir, 'drives-' + width + '.png'));
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await ev(drive + '.click()');
    await wait(field + '?.value===' + JSON.stringify(root));
    await wait(up + '?.textContent.includes("Drives")');
  }
  const directory = await ev(field + '.value');
  const observed = await ev(`(async () => {
    const world = k.getState().world;
    const id = ctx().spaceEntry.space.id;
    const missing = { ...world, terminals: world.terminals.filter(t => t.machine !== 'peer'),
      docs: world.docs.map(d => d.machine === 'peer' ? { ...d, spaces: [] } : d) };
    const key = k.getState().view.activeSpace;
    const poll = elapsed => {
      k.handleWorldSnapshot({ ...missing, updatedAt: world.updatedAt + elapsed,
        docs: missing.docs.map(d => d.machine === 'peer' ? { ...d, omittedSpaces: [id],
          polledAt: world.updatedAt + elapsed } : d) });
      return [ctx().address, k.getState().view.activeSpace === key];
    };
    const results = [poll(0), poll(5000), poll(29999)];
    k.handleWorldSnapshot({ ...missing, machines: [], docs: world.docs.filter(d => !d.machine) });
    await Promise.resolve();
    results.push(!!document.querySelector('.plug-machine-head[title^="peer"][title$="unavailable"] button:disabled'));
    results.push(poll(60000));
    k.handleWorldSnapshot(world);
    return results;
  })()`);
  assert.deepEqual(observed, [[null, true], [null, true], [null, true], true, [null, true]]);
  assert.equal(await ev('ctx().address'), selected);
  await wait(field + ' === document.activeElement');
  assert.equal(await ev(field + '.value'), directory);
  const fallback = await ev(`(() => {
    const world = k.getState().world;
    const missing = { ...world, docs: world.docs.map(d => d.machine === 'peer' ? { ...d, spaces: [] } : d) };
    const poll = (elapsed, timestamp) => k.handleWorldSnapshot({ ...missing, updatedAt: world.updatedAt + elapsed,
      docs: missing.docs.map(d => d.machine === 'peer' ? { ...d, polledAt: world.updatedAt + timestamp } : d) });
    poll(0, 0);
    poll(5000, 0);
    poll(5100, 5100);
    const held = ctx().address === null;
    poll(5200, 5200);
    const name = ctx().spaceEntry?.space.name;
    k.handleWorldSnapshot(world);
    return [held, name, ctx().spaceEntry?.space.name];
  })()`);
  assert.deepEqual(fallback, [true, 'Primary', 'Primary']);
  console.log('PASS incomplete peer polls preserve picker selection and sustained deletion allows fallback');
} catch (e) {
  console.error(await host?.cdp.evaluate('document.body.innerText.trim().slice(-750)'));
  await host?.cdp.screenshot(join(run.screensDir, 'failure.png'));
  throw e;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
  if (remoteCore) await stopIsolatedCore(remoteRun);
  if (replacementCore) await stopIsolatedCore(replacement);
}
