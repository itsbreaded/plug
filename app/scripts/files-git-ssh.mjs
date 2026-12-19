// Opt-in Linux check using the same isolated SSH transport as the theme fixture.
import assert from 'node:assert/strict';
import { raceSave } from './files-git-save-race.mjs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, testSshTarget, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-ssh' });
const target = testSshTarget(run);
run.env.PLUG_BACKGROUND_TEST = '1';
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
const session = 'plug-files-' + randomUUID().slice(0, 12);
const folder = '/tmp/' + session;
const filename = 'remote \"sample\".js';
const initial = '\ufeffconst greeting = "hello \u{1F30E}";\r\n';
const ssh = (command, input) => execFileSync('ssh', [
  '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', target, command,
], { input, encoding: 'utf8', windowsHide: true, timeout: 25000 });
const remote = command => ssh('HC_SESSION=' + session + ' ~/.local/bin/hc server ' + command);
const socket = () => ssh("grep -F '/herdr-core/" + session + ".sock' /proc/net/unix || true").trim();
let core, host, peer, created;
try {
  console.log(run.screensDir);
  core = await startIsolatedCore(run);
  assert.equal(socket(), '');
  const status = JSON.parse(remote('status --json'));
  assert.equal(status.live, 0);
  assert.ok(status.core.id && status.core.id !== core.manifest.coreId);
  assert.ok(socket().endsWith('/herdr-core/' + session + '.sock'));
  peer = status.core.id;
  ssh('mkdir -m 700 -- ' + folder);
  created = true;
  ssh("cd " + folder + " && git init -q && cat > 'remote \"sample\".js' && git add . && " +
    "git -c user.email=fixture@example.invalid -c user.name=Fixture -c commit.gpgsign=false commit -qm Base", initial);
  ssh("cd " + folder + " && cat > caller.js && echo 'export function double(x) { return x * 2; }' > helper.js",
    "import { double } from './helper';\nconst answer = double(21);");
  ssh('cd ' + folder + " && mkdir -p 'a folder/child' && for i in $(seq 1 65); do mkdir z-$i; done");
  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  const wait = expr => cdp.waitFor('!!(' + expr + ')', { timeoutMs: 30000, label: expr });
  const select = id => "document.querySelector('[data-files-id=' + CSS.escape(" + JSON.stringify(id) + ") + ']')";
  const click = async expr => { await wait(expr); await ev(expr + '.click()'); };
  const machine = 'files-remote';
  const config = { name: machine, target, session };
  await ev("window.plug.action('machine.add'," + JSON.stringify(config) + ")");
  await wait("window.__plug.kernel.getState().world.machines.some(m => m.name==='files-remote' && m.connected && m.session==='" +
    session + "' && m.raw.id==='" + peer + "')");
  const space = { name: 'Files SSH', machine, folder, argv: ['/usr/bin/node', '-e', 'process.stdin.resume()'] };
  await ev("window.plug.action('space.new'," + JSON.stringify(space) + ")");
  await wait("window.__plug.kernel.getActiveContext().address?.startsWith('files-remote/')");
  await click('document.querySelector(\'[aria-label="Files & Git"]\')');
  await click(select('workspace-explorer'));
  const row = select('explorer-' + filename);
  const explorer = select('explorer-tree');
  await wait(explorer);
  const picker = select('remote-directory-picker');
  const input = select('remote-directory') + "?.querySelector('input')";
  const list = select('remote-folder-list');
  const subdir = select('remote-folder-' + folder + '/a folder/');
  const path = select('workspace-directory');
  const geometry = () => ev(explorer + '.getBoundingClientRect().toJSON()');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    const before = await geometry();
    await click(path);
    await wait(subdir);
    await wait(input + ' === document.activeElement');
    assert.deepEqual(await geometry(), before);
    assert.ok(await ev(list + '.childElementCount < 40'));
    assert.ok(await ev(picker + '.scrollWidth <= ' + picker + '.clientWidth'));
    await cdp.screenshot(join(run.screensDir, 'remote-picker-' + width + '.png'));
    await cdp.key('ArrowDown', 'ArrowDown', 40);
    await cdp.key('ArrowDown', 'ArrowDown', 40);
    await cdp.key('Enter', 'Enter', 13);
    await wait(input + '?.value === ' + JSON.stringify(folder + '/a folder/'));
    await wait(select('remote-folder-' + folder + '/a folder/child/'));
    await click(select('remote-directory-up'));
    await wait(subdir);
    await cdp.key('Escape', 'Escape', 27);
    await wait('!' + picker);
    await click(select('repo-strip-add'));
    await wait(subdir);
    await click(select('remote-directory-cancel'));
    await wait('!' + picker);
    assert.deepEqual(await geometry(), before);
  }
  await click(select('workspace-obsidian'));
  await click(select('obsidian-folder'));
  await wait(subdir);
  await click(subdir);
  await wait(input + '?.value === ' + JSON.stringify(folder + '/a folder/'));
  await click(select('pin-directory'));
  await wait('!'+picker);
  assert.equal(await ev("window.__plug.kernel.getPluginSetting('files-git','vaults')['files-remote']"), folder + '/a folder');
  await click(select('workspace-explorer'));
  const api = 'window.__plug.kernel.getApi()';
  await ev(api + ".openOverlay('settings:plugins')");
  await click("document.querySelector('[data-plugin-id=files-git] .plug-plugin-gear')");
  const vault = "document.querySelector('[data-setting-key=vaults]')";
  await wait(vault + "?.querySelector('select')");
  await ev(`{ const machine = ${vault}.querySelector('select'); machine.value = 'files-remote'; machine.dispatchEvent(new Event('change',{bubbles:true})); }`);
  await wait(vault + ".textContent.includes('a folder')");
  const browse = vault + ".querySelector('button')";
  await ev(browse + ".scrollIntoView({block:'end'})");
  await click(browse);
  await wait(select('remote-folder-' + folder + '/a folder/child/'));
  await cdp.screenshot(join(run.screensDir, 'settings-picker.png'));
  await cdp.key('Escape', 'Escape', 27);
  await wait('!' + picker);
  await wait(browse);
  await click(browse);
  await click(select('remote-directory-up'));
  await wait(subdir);
  await click(select('pin-directory'));
  await wait('!' + picker);
  assert.equal(await ev("window.__plug.kernel.getPluginSetting('files-git','vaults')['files-remote']"), folder);
  await ev(api + '.openOverlay(null)');
  console.log('PASS SSH path, Add and Markdown folder browsers, keyboard, cancel and machine-scoped selection');
  await wait(explorer);
  await click(select('explorer-open'));
  await click(select('quick-open-symbols'));
  const symbolInput = select('quick-open-query') + "?.querySelector('input')";
  await ev(symbolInput + '.focus()');
  await cdp.send('Input.insertText', { text: 'double' });
  await wait(select('quick-file-helper.js:1'));
  await click(select('quick-open-close'));
  await click(select('explorer-open'));
  await click(select('quick-open-mode'));
  const query = select('quick-open-query') + "?.querySelector('input')";
  await wait(query + "?.placeholder === 'Search text in repository'");
  await ev(query + '.focus()');
  await cdp.send('Input.insertText', { text: 'answer' });
  await click(select('quick-file-caller.js:2'));
  const lines = select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')";
  await wait(lines + "?.textContent.includes('answer')");
  await ev(`(async () => {
    window.engine = await import(performance.getEntriesByType('resource').find(e => e.name.includes('/engine.js')).name);
    window.current = () => engine.editor.getEditors().find(e => e.getDomNode()?.isConnected);
  })()`);
  await wait("engine.editor.getModels().some(m => m.uri.path.endsWith('/helper.js'))");
  await ev("current().focus(); current().setPosition({lineNumber:2, column:17}); current().trigger('keyboard', 'editor.action.revealDefinition', {})");
  await wait(lines + "?.textContent.includes('function')");
  await ev("current().getAction('plug.goBack').run()");
  await wait(lines + "?.textContent.includes('answer')");
  await ev("current().getAction('plug.goForward').run()");
  await wait(lines + "?.textContent.includes('function')");
  console.log('PASS: SSH repository text search, JS definition and back/forward');
  await click(select('explorer-list-back'));
  await wait(explorer);
  await ev(explorer + '.scrollTop = ' + explorer + '.scrollHeight');
  await click(row);
  await wait(lines + "?.textContent.includes('greeting')");
  const rect = await ev(lines + '.getBoundingClientRect().toJSON()');
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: rect.x + 8, y: rect.y + 8, button: 'left', clickCount: 1 });
  const ctrl = { modifiers: 2, ctrlKey: true };
  await cdp.key('Home', 'Home', 36, ctrl);
  await cdp.send('Input.insertText', { text: '// ' });
  await wait(lines + "?.textContent.includes('//')");
  await cdp.key('s', 'KeyS', 83, ctrl);
  const expected = initial.replace('const', '// const');
  const read = () => ssh("cd " + folder + " && cat 'remote \"sample\".js'");
  for (let i = 0; i < 12 && read() === initial; i++) await sleep(300);
  assert.equal(read(), expected);
  await click(select('workspace-source-control'));
  await click(select('source-changes-' + filename));
  await wait(select('git-diff-rows') + "?.shadowRoot?.textContent.includes('greeting')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    await cdp.screenshot(join(run.screensDir, 'ssh-' + width + '.png'));
  }
  // Select the first changed line and exercise Git's quoted paths via hc exec stdin.
  await click(select('git-diff-rows-mode'));
  const changed = select('git-diff-rows') + "?.shadowRoot?.querySelector('.modified .view-lines')";
  await wait(changed);
  const at = await ev(changed + '.getBoundingClientRect().toJSON()');
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: at.x + 12, y: at.y + 8, button: 'left', clickCount: 1 });
  await click(select('diff-stage-Lines'));
  await wait(select('stage-staged-' + filename));
  assert.equal(ssh("cd " + folder + " && git show ':" + filename + "'"), expected);
  await click(select('stage-staged-' + filename));
  await wait(select('stage-changes-' + filename));
  console.log('PASS: quoted path and selected-line staging over SSH');
  await click(select('stage-changes-' + filename));
  await wait(select('stage-staged-' + filename));
  assert.equal(ssh("cd " + folder + " && git show ':remote \"sample\".js'"), expected);
  await click(select('stage-staged-' + filename));
  await wait(select('stage-changes-' + filename));
  assert.equal(ssh("cd " + folder + " && git show ':remote \"sample\".js'"), initial);
  assert.equal(read(), expected);
  console.log('PASS: separate SSH host, remote Unicode BOM/CRLF save, diff, stage and unstage');
  await click(select('workspace-explorer'));
  await wait(lines + "?.textContent.includes('greeting')");
  await raceSave(cdp, filename, read, run.screensDir, () => {
    ssh("cd " + folder + " && mv -- '" + filename + "' previous");
    return () => ssh('cd ' + folder + ' && cat previous');
  });
} catch (error) {
  console.error(await host?.cdp.evaluate("document.querySelector('[data-files-git]')?.innerText.slice(-480)"));
  console.error(host?.getOutput().err.slice(-550));
  if (created) console.error(ssh('cd ' + folder + ' && git status --porcelain'));
  throw error;
} finally {
  try {
    await host?.close();
  } finally {
    if (core) await stopIsolatedCore(run);
    if (peer) {
      assert.equal(JSON.parse(remote('status --json')).core.id, peer);
      assert.ok(JSON.parse(remote('stop')).stopped);
      assert.equal(socket(), '');
    }
    if (created) ssh("node -e 'require(\"fs\").rmSync(process.argv[1],{recursive:true})' " + folder);
  }
}
