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
  await click(select('explorer-' + filename));
  const lines = select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')";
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
