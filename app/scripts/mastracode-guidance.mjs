// Run from app with a disposable node_modules containing mastracode 0.52.3
// and @mastra/code-sdk 1.24.1. Never install a hook in a real profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { appDir, prepareRun, hcCommand, launchApp, startIsolatedCore, stopIsolatedCore, sleep } from './lib-run.mjs';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';

assert.equal(process.platform, 'win32');
assert.ok(process.argv[2], 'Pass the isolated node_modules path');
const modules = resolve(process.argv[2]);
for (const [name, version] of [['mastracode', '0.52.3'], ['@mastra/code-sdk', '1.24.1']]) {
  assert.equal(JSON.parse(fs.readFileSync(join(modules, name, 'package.json'), 'utf8')).version, version);
}
const run = prepareRun({ prefix: 'plug-mastra', runsDir: join(tmpdir(), 'plug-mastra') });
console.log(run.runDir);
run.versions = { electronPath: join(appDir, 'dist', 'Plug-win32-x64', 'Plug.exe') };
for (const key of Object.keys(run.env)) {
  if (!/^(SystemRoot|WINDIR|USERPROFILE|HOME|APPDATA|LOCALAPPDATA|XDG_.*|HC_.*|PATH|PATHEXT|COMSPEC|TEMP|TMP|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i.test(key)) delete run.env[key];
}
const requests = [];
const model = http.createServer(async (req, res) => {
  if (req.url !== '/v1/responses') return res.writeHead(404).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  requests.push(body);
  const text = 'Loopback response.';
  const item = { type: 'message', id: 'msg_test', role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text, annotations: [] }] };
  const response = { id: 'resp_test', object: 'response', created_at: 1, model: 'gpt-5.4',
    status: 'completed', output: [item], usage: { input_tokens: 100, output_tokens: 4, total_tokens: 104 } };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const event of [
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } },
    { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: text },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response },
  ]) res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n');
  res.end();
});
const hc = (...args) => {
  const res = hcCommand(args, run.env);
  assert.equal(res.status, 0, res.stderr);
  return res.stdout;
};
const home = join(run.runDir, 'home');
const data = join(run.runDir, 'data');
const cwd = run.workDir;
fs.mkdirSync(join(cwd, '.mastracode'));
fs.writeFileSync(join(data, 'settings.json'), JSON.stringify({ onboarding: {
  version: 1, completedAt: new Date().toISOString(), modePackId: 'openai',
} }));
fs.writeFileSync(join(cwd, 'AGENTS.md'), 'Existing Mastra project instruction.');
fs.writeFileSync(join(cwd, '.mastracode', 'hooks.json'), JSON.stringify(Object.fromEntries(
  ['SessionStart', 'SessionEnd', 'UserPromptSubmit'].map(event =>
    [event, [{ type: 'command', command: 'node hook.cjs' }]]))));
fs.writeFileSync(join(cwd, 'hook.cjs'), [
  "let body = ''; process.stdin.on('data', chunk => body += chunk).on('end', () => {",
  "  require('node:fs').appendFileSync('reports', JSON.stringify(JSON.parse(body)) + '\\n');",
  '  console.log(JSON.stringify({ additionalContext: ' + JSON.stringify(introduction) + ' }));',
  '});',
].join('\n'));
// os.homedir on Windows can still return the desktop profile under hc.
fs.writeFileSync(join(cwd, 'isolate.cjs'), [
  "const home = " + JSON.stringify(home) + ";",
  "Object.assign(process.env, { USERPROFILE: home, HOME: home });",
  "require('node:os').homedir = () => home;",
  "require('node:module').syncBuiltinESMExports();",
  "const net = require('node:net'), connect = net.Socket.prototype.connect;",
  "net.Socket.prototype.connect = function (...args) {",
  "  const opts = Array.isArray(args[0]) ? args[0][0] : args[0];",
  "  if (!opts?.path && opts?.host !== '127.0.0.1') throw Error('fixture offline');",
  "  return connect.apply(this, args);",
  "};",
].join('\n'));
const log = join(cwd, 'reports');
const reports = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];
const changes = () => reports().filter(row => row.source === 'thread_change').map(row => row.session_id);
let host, core;
try {
  await new Promise(ok => model.listen(0, '127.0.0.1', ok));
  Object.assign(run.env, {
    PLUG_BACKGROUND_TEST: '1', MASTRA_APP_DATA_DIR: data, MASTRA_TELEMETRY_DISABLED: '1',
    MASTRACODE_LOCAL: '1', MASTRACODE_DISABLE_UNIX_SOCKET_PUBSUB: '1', MASTRACODE_DISABLE_MCP: '1',
    OPENAI_API_KEY: 'fixture', OPENAI_BASE_URL: 'http://127.0.0.1:' + model.address().port + '/v1',
    MASTRACODE_MODEL_ID: 'openai/gpt-5.4',
  });
  core = await startIsolatedCore(run);
  host = await launchApp(run, { windowState: join(run.runDir, 'window.json') });
  const { cdp } = host;
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await cdp.waitFor("window.__plug.kernel.plugins.has('harness-support')");
  const coverage = JSON.parse(execFileSync(join(appDir, 'dist', 'Plug-win32-x64', 'bin', 'plug.exe'),
    ['--app-home', run.appHome, '--json', 'integration', 'list'],
    { cwd, env: run.env, encoding: 'utf8', timeout: 12000, windowsHide: true })).result;
  const row = coverage.find(item => item.harness === 'mastracode');
  assert.equal(row.startup, 'manual');
  assert.equal(row.reason, 'startup_hook_context_ignored');
  assert.deepEqual(row.recoveryTest, { version: '0.52.3', versions: ['0.52.3'], platform: 'win32',
    coreVersion: core.manifest.coreVersion, outcome: 'shell_only' });
  let placement;
  const launch = async args => {
    const command = [process.execPath, '--require', './isolate.cjs', join(modules, 'mastracode', 'dist', 'cli.js'), ...args];
    const argv = process.argv.includes('--shell') ? ['powershell.exe', '-NoProfile', '-Command',
      '& ' + command.map(arg => "'" + arg.replaceAll("'", "''") + "'").join(' ')] : command;
    const pane = await cdp.evaluate("window.plug.action('space.new'," + JSON.stringify({ name: 'Mastra', folder: cwd, argv }) + ")");
    placement = { spaceId: pane.spaceId, tabId: pane.tabId, paneId: pane.paneId };
    return pane.terminal.address;
  };
  let address = await launch(['--new']);
  const screen = () => hc('read', '--lines', '60', address);
  const wait = async (label, predicate) => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await sleep(160);
    }
    throw Error(label + ' timed out\n' + screen().slice(-1400) + '\n' + JSON.stringify(reports()));
  };
  await wait('startup', () => reports().length);
  assert.equal(reports()[0].session_id, 'session-init');
  assert.equal(requests.length, 0);
  for (const [index, prompt] of ['fixture-one', 'fixture-two'].entries()) {
    if (index) {
      hc('send', address, '/new');
      await wait('blank chat', () => screen().includes('Ready for new conversation'));
      assert.equal(changes().length, 1);
    }
    hc('send', address, prompt);
    await wait(prompt, () => changes().length > index && screen().includes('Loopback response.'));
    const request = requests.find(body => body.includes(prompt) && body.includes('Existing Mastra project instruction.'));
    assert.ok(request, 'project instructions and user input reached the model');
    assert.ok(!request.includes(introduction), 'revisit startup support if hook context reaches the model');
  }
  const [one, two] = changes();
  assert.ok(one && two && one !== two && one !== 'session-init');
  assert.deepEqual(reports().filter(row => row.hook_event_name === 'UserPromptSubmit').map(row => row.session_id),
    ['session-init', one]);
  hc('send', address, '/resume');
  await wait('thread picker', () => screen().includes('select thread'));
  hc('keys', address, 'down', 'enter');
  await wait('return to first', () => changes().at(-1) === one && screen().includes('fixture-one'));
  assert.deepEqual(changes(), [one, two, one]);
  const live = () => {
    const list = JSON.parse(hc('ls', '--json'));
    return (Array.isArray(list) ? list : list.terminals).map(t => t.address);
  };
  assert.ok(live().includes(address));
  hc('send', address, '/exit');
  // MastraCode starts SessionEnd without awaiting its child. Check that the
  // actual terminal ended independently of whether the hook ran in time.
  await wait('exit', () => !live().includes(address));
  const count = reports().length;
  address = await launch(['resume', two]);
  await wait('explicit resume', () => reports().length > count && screen().includes('fixture-two'));
  assert.ok(!screen().includes('fixture-one'));
  assert.ok(screen().includes('Loopback response.'));
  assert.ok(reports().slice(count).some(row => row.hook_event_name === 'SessionStart' && row.session_id === two));
  console.log('Verified MastraCode hook context, delayed thread changes, return and explicit resume.');

  // Keep the explicitly resumed thread active during the core restart.
  const ends = reports().filter(row => row.hook_event_name === 'SessionEnd');
  if (ends.length) assert.deepEqual(ends.map(row => row.session_id), [one]);
  console.log('Confirmed terminal exit. SessionEnd reports:', ends.length);
  const before = JSON.parse(hc('get', address));
  assert.equal(before.keep, true);
  assert.equal(before.cwd, cwd);
  assert.equal(before.state, 'live');
  const original = core.manifest.coreId;
  const starts = reports().filter(r => r.hook_event_name === 'SessionStart').length;
  await host.close();
  host = null;
  assert.equal(JSON.parse(hc('server', 'status')).core.id, original);
  stopIsolatedCore(run);
  core = null;
  core = await startIsolatedCore(run);
  assert.equal(core.manifest.coreId, original);
  host = await launchApp(run, { windowState: join(run.runDir, 'window.json') });
  await host.cdp.waitFor(`(() => {
    const pane = ${JSON.stringify(placement)};
    const root = window.__plug?.getState().world.docs.find(doc => doc.machine === null)?.spaces
      .find(space => space.id === pane.spaceId)?.tabs.find(tab => tab.id === pane.tabId)?.root;
    return root?.type === 'block' && root.id === pane.paneId &&
      root.content.terminal === ${JSON.stringify(address)};
  })()`, { label: 'original MastraCode pane after restart' });
  await wait('shell leader', () => {
    const t = JSON.parse(hc('get', address));
    return t.pid && t.foreground?.pid === t.pid;
  });
  const after = JSON.parse(hc('get', address));
  assert.deepEqual(live(), [address], 'no duplicate launch or revival of exited conversation');
  assert.notEqual(after.pid, before.pid);
  assert.equal(after.created_ms, before.created_ms);
  assert.equal(after.cwd, cwd);
  assert.match(after.foreground.name, /^(pwsh|powershell)\.exe$/i);
  assert.equal(after.status?.app, undefined);
  assert.equal(reports().filter(r => r.hook_event_name === 'SessionStart').length, starts);
  console.log('Verified shell fallback in the original pane and folder.');
  const ui = host.cdp;
  await ui.evaluate("window.__plug.kernel.getApi().openOverlay('settings:plugins'); true");
  const info = "document.querySelector('[data-plugin-id=harness-support] .plug-plugin-info-button')";
  await ui.waitFor('!!' + info);
  await ui.evaluate(info + '.click()');
  const dialog = "document.querySelector('dialog.plug-plugin-info[open]')";
  await ui.waitFor(dialog + "?.innerText.includes('MastraCode 0.52.3 reopened the shell only.')");
  for (const width of [1280, 440]) {
    await ui.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await ui.evaluate(dialog + ".querySelector('.plug-modal-body').scrollTop = 10000");
    await sleep(150);
    assert.ok(await ui.evaluate(dialog + ".querySelector('.plug-modal-body').scrollWidth <= " +
      dialog + ".querySelector('.plug-modal-body').clientWidth"));
    await ui.screenshot(join(run.screensDir, 'recovery-' + width + '.png'));
  }
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); model.close(); }
}
