// Exercise only the packaged resources from a fresh home on an isolated core.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const packaged = resolve(process.argv[2] || join(appDir, 'dist', 'Plug-win32-x64', 'Plug.exe'));
const cli = join(dirname(packaged), 'bin', process.platform === 'win32' ? 'plug.exe' : 'plug');
const run = prepareRun({ prefix: 'plug-authoring' });
run.env.PLUG_BACKGROUND_TEST = '1';
const home = run.appHome;
const kit = join(home, '.plug');
function call(...args) {
  const response = execFileSync(cli, ['--app-home', '.', ...args, '--json'], {
    cwd: home, env: run.env, windowsHide: true, encoding: 'utf8', timeout: 20000,
  });
  return JSON.parse(response).result;
}
const offline = call('mod', 'guide');
assert.equal(offline.live, false);
assert.equal(fs.existsSync(kit), false);
let host;
const ev = code => host.cdp.evaluate(code);
const wait = code => host.cdp.waitFor('!!(' + code + ')', { label: code, timeoutMs: 15000 });
const button = text => "[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===" + JSON.stringify(text) + ")";
async function launch() {
  await host?.close();
  host = await launchApp(run, { packaged });
  await wait("document.querySelector('.plug-shell')");
}
console.log(run.runDir);
await startIsolatedCore(run);
try {
  await launch();
  const live = call('mod', 'guide');
  assert.equal(live.live, true);
  for (const [name, value] of Object.entries(offline)) if (name !== 'live') assert.deepEqual(live[name], value);
  assert.equal(live.profileKit, kit);
  const manifest = JSON.parse(fs.readFileSync(join(kit, 'manifest.json')));
  assert.deepEqual(manifest.preserved, []);
  assert.equal(manifest.cli, cli);
  assert.equal(manifest.apiRevision, live.apiRevision);
  for (const file of Object.keys(manifest.files)) assert.ok(fs.existsSync(join(home, file)), file);
  for (const path of ['docs/plugin-api.md','skills/plug-plugin/SKILL.md','skills/plug-layout/SKILL.md']) {
    const guide = fs.readFileSync(join(kit,path),'utf8');
    assert.match(guide,/restoreOnStartup.*useDetachedWindow.*position and size.*placementKey/s);
    assert.match(guide,/data-plug-backdrop/);
    assert.match(guide,/--plug-panel-chrome/);
    assert.match(guide,/Detach.*Dock.*Expand.*Restore.*PanelToolbar.*PanelButton.*panelControls/s);
  }
  assert.ok(fs.existsSync(join(kit,'bundled-ui/panel-icons.js')));
  await ev("window.api = __plug.kernel.getApi(); api.openOverlay('settings:plugins')");
  await wait("document.querySelector('#plug-authoring')");
  for (const width of [1280, 680]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await wait("document.querySelector('#plug-authoring').getBoundingClientRect().width > 0");
    await host.cdp.screenshot(join(run.screensDir, 'authoring-' + width + '.png'));
  }
  // Record the native folder request without opening Explorer on the developer desktop.
  assert.equal(await ev("(() => { const saved=api.openFolder; let folder; api.openFolder=id=>folder=id; document.querySelector('#plug-authoring').click(); api.openFolder=saved; api.openOverlay(null); return folder })()"), 'appHome');
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  fs.copyFileSync(join(kit, 'templates/theme/midnight.json'), join(home, 'themes/midnight.json'));
  fs.cpSync(join(kit, 'templates/layout'), join(home, 'layouts'), { recursive: true });
  for (const [src, name] of [['templates/plugin', 'hello-plugin'], ['examples/service', 'sample-service'], ['examples/restorable-panel', 'sample-panel']]) {
    fs.cpSync(join(kit, src), join(home, 'mods', name), { recursive: true });
  }
  await wait("document.body.innerText.includes('Hello from a Plug mod') && " + button('Refresh sample'));
  const greet = () => call('command', 'invoke', '--owner', 'hello-plugin', '--command', 'hello-plugin.greet', '--args', 'null').greeting;
  assert.equal(greet(), 'Hello from a Plug mod');
  fs.writeFileSync(join(home, 'mods/hello-plugin/greeting.js'), "export const defaultGreeting = 'Edited greeting';");
  await wait("document.body.innerText.includes('Edited greeting')");
  assert.equal(greet(), 'Edited greeting');
  await ev(button('Refresh sample') + '.click()');
  await wait("document.body.innerText.includes('Sample data for demo')");
  const report = `document.querySelector('.plug-tools [title^="Sample report"]')`;
  await wait(report);
  await ev("api.setPluginSetting('sample-service', 'account', 'second')");
  await wait("!" + report + " && document.body.innerText.includes('No sample yet')");
  await ev(button('Refresh sample') + '.click()');
  await wait(report + "?.title.includes('Sample data for second')");
  call('ui', 'theme', 'set', '--name', 'midnight');
  await wait("__plug.getState().themeId === 'midnight'");
  call('ui', 'layout', 'set', '--name', 'starter');
  await wait("document.querySelector('.starter img')?.naturalWidth && document.body.innerText.includes('Edited greeting')");
  const pane = () => call('plugin', 'pane', 'open', '--placement', 'right', '--owner', 'sample-panel', '--contribution', 'sample');
  assert.equal(pane().paneId, pane().paneId);
  await ev(button('Default') + '.click()');
  await wait("document.querySelector('.plug-shell')");
  pane();
  const saved = flag => host.cdp.waitFor("plug.getPluginData('sample-panel','placement').then(s=>s && (" + flag + "))", { label: flag });
  await saved('s.open && !s.detached');
  await launch();
  await wait(button('Detach sample'));
  await ev(button('Detach sample') + '.click()');
  await saved('s.open && s.detached');
  await launch();
  const launcher = button('Sample panel');
  await wait(launcher + "?.ariaPressed === 'true'");
  assert.ok(call('window', 'list').some(row => row.title === 'Sample panel'));
  await ev(launcher + '.click()');
  await saved('!s.open && s.detached');
  assert.throws(pane, error => error.status === 5 && JSON.parse(error.stdout).error.code === 'unavailable');
  assert.equal(await ev("plug.getPluginData('sample-panel','placement').then(s=>s.open)"), false,
    'Refusing a detached pane must not reopen the child');
  await launch();
  await wait(launcher + "?.ariaPressed === 'false'");
  assert.equal(call('window', 'list').length, 0);
  fs.unlinkSync(join(kit, 'docs/plugin-api.md'));
  assert.deepEqual(call('mod', 'repair').preserved, []);
  assert.ok(fs.existsSync(join(kit, 'docs/plugin-api.md')));
  assert.equal(greet(), 'Edited greeting');
  await host.close();
  host = undefined;
  fs.unlinkSync(join(kit, 'sdk/index.d.ts'));
  assert.equal(call('mod', 'repair').live, false);
  assert.ok(fs.existsSync(join(kit, 'sdk/index.d.ts')));
  assert.equal(JSON.parse(fs.readFileSync(join(kit, 'manifest.json'))).cli, cli);
  console.log('PASS: profile discovery, starters, commands, live edits, panel restart and repair', packaged);
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
