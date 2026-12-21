// Opt-in native Windows CLIs and, with --ssh, matching binaries on a disposable
// Linux host. Both use new profiles and this loopback server for model calls.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { appDir, hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore,
  testSshTarget, verifyNoDefaultEndpoint } from './lib-run.mjs';
import { replyClaude, replyCodex } from './lib-model-response.mjs';

const executables = { codex: process.env.PLUG_TEST_CODEX_EXE, claude: process.env.PLUG_TEST_CLAUDE_EXE };
for (const [name, exe] of Object.entries(executables))
  assert.ok(exe && fs.existsSync(exe), 'Set PLUG_TEST_' + name.toUpperCase() + '_EXE');
const inputEdges = process.argv.includes('--input-edges');
const portable = join(appDir, 'dist', 'Plug-win32-x64');
const run = prepareRun({ prefix: 'plug-status' });
console.log(run.runId);
for (const key of Object.keys(run.env))
  if (/^(CLAUDE|CODEX|OPENAI|ANTHROPIC|AZURE_OPENAI|GH_|GITHUB_)/i.test(key)) delete run.env[key];
run.env.PLUG_BACKGROUND_TEST = '1';
const target = process.argv.includes('--ssh') && testSshTarget(run);
const bin = process.env.PLUG_TEST_SSH_BIN;
if (target) assert.match(bin ?? '', /^\/[a-z0-9_./-]+$/i, 'Set PLUG_TEST_SSH_BIN on the disposable Linux host');
const sshArgs = ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10'];
const ssh = (cmd, input) => execFileSync('ssh', [...sshArgs, target, cmd], {
  encoding: 'utf8', input, env: run.env, windowsHide: true, timeout: 30000,
}).trim();
const folder = '/tmp/' + run.runId;
const remote = cmd => ssh('env -u HC_SOCKET XDG_STATE_HOME=' + folder + '/state XDG_CONFIG_HOME=' + folder +
  '/config HC_SESSION=' + run.session + ' ~/.local/bin/hc server ' + cmd);
const socket = () => ssh("grep -F '/herdr-core/" + run.session + ".sock' /proc/net/unix || true");
let host, peer, tunnel, created, core;
const pending = new Map();
const requests = [];
const model = http.createServer(async (req, res) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  if (req.method !== 'POST') return res.writeHead(404).end();
  const codex = req.url === '/v1/responses';
  if (!codex && req.url.split('?')[0] !== '/v1/messages') return res.writeHead(404).end();
  const body = JSON.parse(data);
  // Codex also requests a title containing the prompt. Only hold the actual turn.
  const user = (codex ? body.input : body.messages).filter(item => item.role === 'user')
    .flatMap(item => typeof item.content === 'string' ? [item.content] : item.content.map(block => block.text));
  const prompt = user.find(text => pending.has(text));
  if (prompt) {
    requests.push(prompt);
    await pending.get(prompt).promise;
  }
  if (codex) replyCodex(res);
  else replyClaude(res, body.model);
});

function api(method, params = {}) {
  const out = execFileSync(join(portable, 'bin', 'plug.exe'),
    ['--app-home', run.appHome, '--json', 'api', 'call', method, '--stdin'],
    { cwd: run.workDir, env: run.env, input: JSON.stringify(params), encoding: 'utf8', timeout: 20000, windowsHide: true });
  return JSON.parse(out).result;
}
function hc(cmd, pane) {
  verifyNoDefaultEndpoint(run);
  const result = hcCommand([cmd, pane.terminal], run.env);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
const ev = code => host.cdp.evaluate(code);
const wait = (code, label) => host.cdp.waitFor(code, { label: label || code, timeoutMs: 30000, intervalMs: 50 });
async function link() {
  await ev("window.plug.action('machine.add'," + JSON.stringify({ name: 'peer', target, session: run.session }) + ')');
  await wait("world().machines.some(m=>m.name==='peer' && m.connected && m.raw.id===" +
    JSON.stringify(peer) + " && m.session===" + JSON.stringify(run.session) + ')');
}
async function setupPeer(port) {
  assert.equal(socket(), '');
  ssh('mkdir -m 700 -- ' + folder);
  created = true;
  const status = JSON.parse(remote('status --json'));
  assert.equal(status.live, 0);
  assert.ok(status.core.id && status.core.id !== core.manifest.coreId);
  assert.ok(socket().endsWith('/herdr-core/' + run.session + '.sock'));
  peer = status.core.id;
  console.log('SSH', status.version, ssh('cd ' + folder + ' && git init -q work && ' + bin + '/codex --version && ' + bin + '/claude --version'));
  // Keep both ends of the temporary model connection on loopback.
  tunnel = spawn('ssh', [...sshArgs, '-o', 'ExitOnForwardFailure=yes', '-R', '127.0.0.1:' + port + ':127.0.0.1:' + port,
    target, 'echo ready; cat >/dev/null'], { env: run.env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    setTimeout(() => reject(Error('SSH forward timed out')), 15000).unref();
    tunnel.once('error', reject);
    tunnel.once('exit', code => reject(Error('SSH forward failed ' + code)));
    tunnel.stdout.once('data', data => data.toString().includes('ready') ? resolve() : reject(Error('SSH forward unavailable')));
  });
}

function launch(machine, name, wrapped) {
  const key = [machine || 'local', name, wrapped ? 'wrapper' : 'direct'].join('-');
  const prompt = 'Check fixture ' + key;
  pending.set(prompt, Promise.withResolvers());
  const cwd = machine ? folder + '/work' : run.workDir;
  const home = machine ? folder + '/' + key : join(run.runDir, key);
  const root = 'http://127.0.0.1:' + model.address().port;
  const project = cwd.replaceAll('\\', '/');
  const env = {
    HOME: home, CODEX_HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1', ANTHROPIC_API_KEY: 'fixture', ANTHROPIC_BASE_URL: root, ANTHROPIC_AUTH_TOKEN: '',
    PLUG_TEST_CODEX_TOKEN: 'fixture-only', OPENAI_BASE_URL: root + '/v1',
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost',
  };
  if (!machine) for (const k of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_STATE_HOME',
    'XDG_DATA_HOME', 'XDG_CACHE_HOME']) env[k] = run.env[k];
  const codex = name === 'codex';
  const file = codex ? 'config.toml' : '.claude.json';
  const trust = { hasTrustDialogAccepted: true };
  const config = codex ? [
    'model = "fixture-model"', 'model_provider = "fixture"', 'check_for_update_on_startup = false',
    'approval_policy = "never"', 'sandbox_mode = "read-only"', '[projects.' + JSON.stringify(cwd) + ']',
    'trust_level = "trusted"', '[model_providers.fixture]', 'name = "Fixture"',
    'base_url = "' + root + '/v1"', 'env_key = "PLUG_TEST_CODEX_TOKEN"', 'wire_api = "responses"',
    'requires_openai_auth = false', 'supports_websockets = false',
  ].join('\n') : JSON.stringify({
    hasCompletedOnboarding: true, theme: 'dark', customApiKeyResponses: { approved: ['fixture'], rejected: [] },
    projects: { [project]: trust, [project.replace(/^./, c => c.toLowerCase())]: trust },
  });
  if (machine) ssh('mkdir -m 700 ' + home + ' && cat > ' + home + '/' + file, config);
  else {
    fs.mkdirSync(home);
    fs.writeFileSync(join(home, file), config);
  }
  const exe = machine ? bin + '/' + name : executables[name];
  const argv = codex ? [exe, '--no-daemon'] :
    [exe, '--model', 'sonnet', '--setting-sources', 'user', '--disable-slash-commands', '--strict-mcp-config',
      '--name', key, '--tools='];
  if (wrapped) argv.unshift(machine ? '/usr/bin/node' : process.execPath, '-e',
    "require('node:child_process').execFileSync(process.argv[1],process.argv.slice(2),{stdio:'inherit'})");
  const pane = api('space.create', { machine, name: key, cwd, env, argv, focus: true });
  console.log('Started', key, pane.terminal);
  return { ...pane, machine, prompt, name, wrapped };
}

function verify(pane, state) {
  const { terminal, paneId, machine, spaceId, tabId, name } = pane;
  const raw = JSON.parse(hc('get', pane));
  const agent = api('agent.get', { machine, paneId });
  console.log(terminal, raw.foreground?.name, agent.harness, agent.state, agent.source);
  if (pane.wrapped && state === 'done') assert.match(raw.foreground?.name ?? '', /node/i);
  assert.equal(raw.status.state, state);
  assert.equal(raw.status.app, agent.harness);
  assert.equal(agent.harness, name === 'claude' ? 'claude-code' : name);
  if (state === 'idle') pane.origin = { pid: raw.pid, created: raw.created_ms };
  assert.deepEqual({ pid: raw.pid, created: raw.created_ms }, pane.origin, 'The original terminal must survive reconnect');
  const expected = { terminal, paneId, machine, spaceId, tabId, coreId: core.manifest.coreId, pid: raw.pid,
    peerId: machine ? peer : null, state, source: 'osc7501', fresh: true, terminalCreatedMs: raw.created_ms,
    sessionId: null, promptAvailable: false };
  for (const [k, v] of Object.entries(expected)) assert.equal(agent[k], v, k);
  assert.equal(api('integration.list', { machine }).find(row => row.harness === name).liveReports, pane.wrapped ? 2 : 1);
}

async function checkInputEdges(name, wrapped = false) {
  const { terminal } = launch(null, name, wrapped);
  const address = JSON.stringify(terminal);
  await wait(`k.getActiveAddress() === ${address} && statusOf(${address}) === 'idle'`);
  const surface = `k.manager.records.get(${address}).surface`;
  // The status report can arrive before the foreground process snapshot.
  if (wrapped) await wait(`/node/i.test(world().terminals.find(t => t.address === ${address}).raw.foreground?.name)`,
    name + ' running behind Node');
  const text = surface + '.getState().joinedText';
  const send = value => ev(`window.plug.sendInput(${address}, ${JSON.stringify([...Buffer.from(value)])})`);
  const paste = value => send('\x1b[200~' + value + '\x1b[201~');
  await ev(surface + '.focus();true');
  for (const line of ['First', 'Middle', 'Last']) {
    if (line !== 'First') await send('\x1b\r');
    await paste(line);
    await wait(`${text}.includes('${line}')`);
  }
  for (const [width, marker] of [[1280, 'X'], [680, 'Y']]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    for (const [key, vk, result] of [['Home', 36, marker === 'X' ? 'XFirst' : 'YXFirst'],
      ['End', 35, marker === 'X' ? 'LastX' : 'LastXY']]) {
      await host.cdp.key(key, key, vk, { modifiers: 10 });
      await paste(marker);
      await wait(`${text}.includes('${result}')`, name + ' ' + result);
    }
    await host.cdp.screenshot(join(run.screensDir, name + '-input-' + width + '.png'));
  }
  assert.match(await ev(text), /YXFirst\s+Middle\s+LastXY/);
  await paste(' remove tail');
  await wait(text + ".includes('LastXY remove tail')");
  await send('\x1b[D'.repeat('remove tail'.length));
  await host.cdp.key('Delete', 'Delete', 46, { modifiers: 2 });
  await wait(text + ".includes('LastXY  tail')", name + ' Ctrl+Delete removes only the next word');
  await host.cdp.screenshot(join(run.screensDir, name + '-delete-word.png'));
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  console.log('PASS multiline input', name);
}

async function turn(name, wrapped) {
  const panes = [launch(null, name, wrapped)];
  if (target) {
    panes.push(launch('peer', name, wrapped));
    assert.equal(panes[1].terminal, 'peer/' + panes[0].terminal);
  }
  try {
    for (const pane of panes) {
      await wait("statusOf('" + pane.terminal + "') === 'idle'");
      verify(pane, 'idle');
      const selector = { machine: pane.machine, paneId: pane.paneId };
      api('pane.focus', selector);
      await wait("k.getActiveAddress()==='" + pane.terminal + "'");
      api('pane.send_text', { ...selector, text: pane.prompt });
      await sleep(250);
      api('pane.send_keys', { ...selector, keys: ['enter'] });
      for (let i = 0; i < 240 && !requests.includes(pane.prompt); i++) await sleep(125);
      assert.ok(requests.includes(pane.prompt), 'No model request for ' + pane.prompt);
      await wait("statusOf('" + pane.terminal + "') === 'working'");
      verify(pane, 'working');
    }
    for (const pane of panes) await wait("inGroup('" + pane.terminal + "','working')");
    if (target && wrapped) {
      api('pane.focus', { machine: null, paneId: panes[0].paneId });
      await ev("window.plug.action('machine.remove',{name:'peer'})");
      await wait("!world().machines.some(m=>m.name==='peer') && !world().terminals.some(t=>t.machine==='peer')");
      assert.ok(!api('agent.list').some(row => row.machine === 'peer' && row.fresh));
      verify(panes[0], 'working');
      await link();
      await wait("inGroup('" + panes[1].terminal + "','working')");
      verify(panes[1], 'working');
      assert.equal(await ev("document.querySelectorAll('.plug-toast-action').length"), 0);
      console.log('Reconnected during', name);
    }
    const extra = !target && api('tab.create', { spaceId: panes[0].spaceId, focus: true });
    for (const pane of panes) {
      const other = extra || panes.find(x => x !== pane);
      api('pane.focus', { machine: other.machine, paneId: other.paneId });
      await wait("k.getActiveAddress()==='" + other.terminal + "'");
      pending.get(pane.prompt).resolve();
      await wait("statusOf('" + pane.terminal + "') === 'done' && !!q('.plug-toast-action')");
      assert.equal(await ev('k.getActiveAddress()'), other.terminal);
      verify(pane, 'done');
      await wait("inGroup('" + pane.terminal + "','done')");
      assert.equal(await ev("q('.plug-toast-action strong').textContent"), (name === 'codex' ? 'Codex' : 'Claude Code') + ' finished');
      assert.equal(await ev("document.querySelectorAll('.plug-toast-action').length"), 1);
      await ev("q('.plug-toast-action').click()");
      await wait("k.getActiveAddress()==='" + pane.terminal + "' && !q('.plug-toast-action')");
      await wait("document.activeElement?.closest('[data-plug-terminal-address]')?.dataset.plugTerminalAddress === '" + pane.terminal + "'");
      await wait("!!q('.plug-agent-section-head.idle') && !inGroup('" + pane.terminal + "','done')");
      await ev("if (q('.plug-agent-section-head.idle').getAttribute('aria-expanded')==='false') q('.plug-agent-section-head.idle').click();true");
      await wait("inGroup('" + pane.terminal + "','idle')");
      assert.equal(requests.filter(p => p === pane.prompt).length, 1);
      console.log('Notification focus passed', pane.prompt, pane.terminal);
    }
  } catch (e) {
    for (const pane of panes) {
      try { console.error(pane.terminal, hc('read', pane).slice(-1150)); }
      catch { /* Preserve the original failure if the peer disconnected. */ }
    }
    throw e;
  }
}

try {
  execFileSync('git', ['init', '-q'], { env: run.env, cwd: run.workDir, windowsHide: true });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  console.log('Local', ...Object.values(executables).map(exe =>
    execFileSync(exe, ['--version'], { env: run.env, windowsHide: true, cwd: run.workDir, encoding: 'utf8', timeout: 10000 }).trim()));
  core = await startIsolatedCore(run);
  if (target) await setupPeer(model.address().port);
  host = await launchApp(run, { packaged: inputEdges ? undefined : join(portable, 'Plug.exe'), windowState: join(run.runDir, 'window.json') });
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev("window.k=__plug.kernel; window.q=s=>document.querySelector(s);window.world=()=>k.getState().world;" +
    "window.inGroup=(a,s)=>Array.from(document.querySelectorAll('.plug-agent-section')).some(section=>" +
    "section.querySelector('.plug-agent-section-head.'+s) && Array.from(section.querySelectorAll('[data-agent-pin]')).some(b=>b.dataset.agentPin===a));" +
    "window.statusOf=a=>world().terminals.find(t=>t.address===a)?.status?.state;true");
  if (target) await link();
  const discovery = join(run.appHome, 'automation-v1.json');
  for (let i = 0; i < 100 && !fs.existsSync(discovery); i++) await sleep(100);
  assert.ok(fs.existsSync(discovery), 'The isolated CLI endpoint was never published');
  if (inputEdges) {
    for (const name of ['codex', 'claude']) {
      await checkInputEdges(name, true);
      await checkInputEdges(name);
    }
  } else for (const wrapped of [false, true]) for (const name of ['codex', 'claude']) await turn(name, wrapped);
} finally {
  for (const release of pending.values()) release.resolve();
  tunnel?.stdin.end();
  model.closeAllConnections();
  model.close();
  try { await host?.close(); } finally {
    try {
      if (core) stopIsolatedCore(run);
    } finally {
      if (peer) {
        assert.equal(JSON.parse(remote('status --json')).core.id, peer);
        assert.ok(JSON.parse(remote('stop')).stopped);
        assert.equal(socket(), '');
      }
      if (created) ssh("node -e 'require(\"fs\").rmSync(process.argv[1],{recursive:true})' " + folder);
    }
  }
}
