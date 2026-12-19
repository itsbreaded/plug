import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { appDir, hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore, verifyNoDefaultEndpoint } from './lib-run.mjs';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';

const qwenOnly = process.argv[2] === '--qwen';
const kiloOnly = process.argv[2] === '--kilo';
const claudeRecovery = process.argv[2] === '--claude-recovery';
if (claudeRecovery) assert.ok(process.argv[3] && fs.existsSync(resolve(process.argv[3], 'claude.exe')),
  'Pass the isolated Claude Code binary directory');
const portable = qwenOnly || kiloOnly || claudeRecovery ? join(appDir, 'dist', 'Plug-win32-x64') : resolve(process.argv[2] ?? join(appDir, 'dist', 'Plug-win32-x64'));
const run = prepareRun({ prefix: 'plug-guidance', runsDir: claudeRecovery ? join(os.homedir(), '.cache', 'plug-session-runs') : join(os.tmpdir(), 'plug-guidance') });
console.log(run.runDir);
run.versions = { electronPath: join(portable, 'Plug.exe') };
for (const key of Object.keys(run.env)) if (/^(CLAUDE|KILO|QWEN|DASHSCOPE|CLI_VERSION|CODEX|COPILOT|OPENCODE|GH_|GITHUB_|OPENAI|ANTHROPIC|AZURE_OPENAI|GITHUB_TOKEN)/i.test(key)) delete run.env[key];
const agent = join(run.runDir, 'pi');
const claude = join(run.runDir, 'claude');
const pathKey = Object.keys(run.env).find(key => key.toLowerCase() === 'path');
if (process.argv[3]) run.env[pathKey] = process.argv.slice(3).map(dir => resolve(dir)).join(';') + ';' + run.env[pathKey];
const codex = join(run.runDir, 'codex');
for (const dir of [agent, codex, claude, join(agent, 'extensions')]) fs.mkdirSync(dir);
Object.assign(run.env, {
  CLAUDE_CONFIG_DIR: claude, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
  ANTHROPIC_API_KEY: 'fixture', PLUG_BACKGROUND_TEST: '1', CODEX_HOME: codex, PI_CODING_AGENT_DIR: agent,
  PI_CONFIG_DIR: '.pi', PI_SKIP_VERSION_CHECK: '1', CODEX_DISABLE_UPDATE_CHECK: '1',
});
const messages = [];
const server = http.createServer(async (req, res) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  if (req.method !== 'POST' || !req.url.startsWith('/v1/')) return res.writeHead(404).end();
  const body = JSON.parse(data);
  if (req.url.startsWith('/v1/messages')) {
    messages.push([{ role: 'system', content: body.system }, ...body.messages]);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const event = (type, fields) => res.write('event: ' + type + '\n' + 'data: ' + JSON.stringify({ type, ...fields }) + '\n\n');
    event('message_start', { message: { id: 'msg_fixture', role: 'assistant', type: 'message', model: body.model,
      content: [], usage: { input_tokens: 8, output_tokens: 0 } } });
    event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Fixture reply.' } });
    event('content_block_stop', { index: 0 });
    event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } });
    event('message_stop', {});
    return res.end();
  }
  const entries = body.messages ?? body.input;
  if (!Array.isArray(entries)) return res.writeHead(400).end();
  messages.push(entries);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = value => res.write('data: ' + JSON.stringify(value) + '\n\n');
  if (body.messages) {
    const base = { id: 'test', object: 'chat.completion.chunk', model: 'fixture', created: 1 };
    send({ ...base, choices: [{ index: 0, finish_reason: null, delta: { role: 'assistant', content: 'Fixture reply.' } }] });
    send({ ...base, choices: [{ index: 0, finish_reason: 'stop', delta: {} }] });
    res.write('data: [DONE]\n\n');
  } else {
    const response = { id: 'resp_test', model: 'gpt-5.4', status: 'completed', output: [] };
    send({ type: 'response.created', response });
    send({ type: 'response.output_item.done', item: { type: 'message', id: 'msg_test', role: 'assistant',
      content: [{ type: 'output_text', text: 'Fixture reply.' }] } });
    send({ type: 'response.completed', response });
  }
  res.end();
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
run.env.ANTHROPIC_BASE_URL = baseUrl.slice(0, -3);
const extra = join(run.runDir, 'extra');
fs.mkdirSync(extra);
const ocConfig = join(run.runDir, 'opencode.json');
Object.assign(run.env, {
  COPILOT_HOME: join(run.runDir, 'copilot'), COPILOT_OFFLINE: 'true', COPILOT_MODEL: 'fixture',
  COPILOT_PROVIDER_TYPE: 'openai', COPILOT_PROVIDER_BASE_URL: baseUrl, COPILOT_PROVIDER_API_KEY: 'fixture',
  COPILOT_CUSTOM_INSTRUCTIONS_DIRS: extra,
  OPENCODE_CONFIG: ocConfig, OPENCODE_DISABLE_AUTOUPDATE: 'true', OPENCODE_DISABLE_MODELS_FETCH: 'true',
});
const fixtures = new Map([
  [join(extra, 'existing.instructions.md'), 'Existing Copilot instructions.'],
  [join(extra, 'user.md'), 'Existing OpenCode instructions.'],
  [ocConfig, JSON.stringify({ $schema: 'https://opencode.ai/config.json', instructions: [join(extra, 'user.md')], enabled_providers: ['localtest'],
    provider: { localtest: { npm: '@ai-sdk/openai-compatible', name: 'Fixture', options: { baseURL: baseUrl, apiKey: 'fixture' },
      models: { fixture: { name: 'Fixture', limit: { context: 16000, output: 512 } } } } } })],

  [join(claude, 'CLAUDE.md'), 'Existing Claude instructions.'],
  [join(claude, 'settings.json'), JSON.stringify({ hooks: { SessionStart: [
    { matcher: 'startup', hooks: [{ type: 'command', command: 'echo ClaudeHookMarker' }] },
  ] } })],
  [join(agent, 'models.json'), JSON.stringify({ providers: { localtest: { baseUrl, apiKey: 'fixture', api: 'openai-completions',
    models: [{ id: 'fixture', name: 'Fixture', input: ['text'], contextWindow: 16000, maxTokens: 512 }] } } })],
  [join(agent, 'extensions', 'existing.js'), 'export default function existing(pi) { pi.on("before_agent_start", event => ({ systemPrompt: event.systemPrompt + " Pi hook active." })); }'],
  [join(agent, 'AGENTS.md'), 'Existing Pi instructions.'],
  [join(codex, 'AGENTS.md'), 'Existing Codex instructions.'],
  [join(codex, 'hooks.json'), JSON.stringify({ hooks: { SessionStart: [
    { matcher: 'startup', hooks: [{ type: 'command', command: 'echo CodexHookMarker' }] },
  ] } })],
  [join(codex, 'config.toml'), [
    'model_provider = "localtest"', 'model = "gpt-5.4"', 'developer_instructions = "Existing developer instructions."',
    'check_for_update_on_startup = false', '[model_providers.localtest]', 'name = "Local"',
    'base_url = "' + baseUrl + '"', 'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0',
  ].join('\n')],
]);
const kiloEnv = {};
if (kiloOnly) {
  assert.ok(process.argv[3] && ['kilo.exe', 'kilo.cmd'].some(name => fs.existsSync(join(process.argv[3], name))),
    'Pass the isolated Kilo executable or npm .bin directory');
  Object.assign(kiloEnv, {
    KILO_TEST_HOME: run.env.USERPROFILE, KILO_CONFIG: ocConfig, KILO_DISABLE_AUTOUPDATE: 'true',
    KILO_DISABLE_MODELS_FETCH: 'true', DO_NOT_TRACK: '1', TEMP: run.runDir, TMP: run.runDir,
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1',
  });
  for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME'])
    kiloEnv[key] = run.env[key];
  fixtures.set(join(run.workDir, 'AGENTS.md'), 'Existing Kilo project instructions.');
  fixtures.set(join(extra, 'user.md'), 'Existing Kilo instructions.');
  fixtures.set(join(extra, 'inline.md'), 'Inline Kilo instructions.');
}
if (qwenOnly) {
  assert.ok(process.argv[3] && fs.existsSync(join(process.argv[3], 'qwen.cmd')), 'Pass the isolated npm .bin directory');
  const home = join(run.env.USERPROFILE, '.qwen');
  run.env.QWEN_HOME = home;
  run.env.QWEN_RUNTIME_DIR = join(run.runDir, 'qwen-runtime');
  fixtures.set(join(run.workDir, 'QWEN.md'), 'Project Qwen instructions.');
  fs.mkdirSync(home, { recursive: true });
  fixtures.set(join(home, 'QWEN.md'), 'Existing Qwen instructions.');
  Object.assign(run.env, { OPENAI_API_KEY: 'fixture-only', OPENAI_BASE_URL: baseUrl,
    QWEN_DISABLE_AUTO_UPDATE: '1', QWEN_TELEMETRY_ENABLED: 'false',
    HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1' });
}
for (const [file, value] of fixtures) fs.writeFileSync(file, value);

function call(args, input, allowStarting = false) {
  const result = spawnSync(join(portable, 'bin', 'plug.exe'), ['--app-home', run.appHome, '--json', ...args],
    { cwd: run.workDir, env: run.env, input, encoding: 'utf8', timeout: 12000, windowsHide: true });
  if (allowStarting && result.status === 3 && (result.stderr + result.stdout).includes('instance_unavailable')) return null;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout).result;
}
async function capture(argv, prompt, shell = false, env = {}) {
  console.log(prompt);
  const args = [...argv, prompt];
  const pane = call(['api', 'call', 'space.create', '--stdin'], JSON.stringify({ cwd: run.workDir, env: { ...kiloEnv, ...env, GH_TOKEN: '', GITHUB_TOKEN: '', COPILOT_GITHUB_TOKEN: '', GH_CONFIG_DIR: join(run.runDir, 'gh') },
    argv: shell ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
      args[0] + ' ' + args.slice(1).map(arg => "'" + arg.replaceAll("'", "''") + "'").join(' ')] : args }));
  for (let attempt = 0; attempt < 150; attempt++) {
    const entries = messages.find(items => !JSON.stringify(items[0]).includes('You are a title generator') && JSON.stringify(items.findLast(item => item.role === 'user') ?? '').includes(prompt));
    if (entries) {
      await sleep(750);
      return JSON.stringify(entries);
    }
    await sleep(100);
  }
  throw Error('No local model request for ' + prompt + ' in ' + pane.paneId);
}
let host;
try {
  const core = await startIsolatedCore(run);
  console.log(core.manifest.coreId);
  host = await launchApp(run, { windowState: join(run.runDir, 'window.json') });
  const { cdp } = host;
  await cdp.evaluate("window.api=__plug.kernel.getApi(); api.openOverlay('settings:plugins'); true");
  const info = 'document.querySelector(\'[data-plugin-id="harness-support"] .plug-plugin-info-button\')';
  // The generic About button can appear before the plugin publishes its panel.
  await cdp.waitFor('!!' + info + " && api.getPluginViews('plugin.info').some(view => view.pluginId === 'harness-support')");
  const area = "document.querySelector('dialog.plug-plugin-info[open]')";
  const readyOnOpen = await cdp.evaluate(`new Promise(resolve => {
    const observer = new MutationObserver(() => {
      const dialog = ${area};
      if (!dialog) return;
      observer.disconnect();
      resolve(dialog.textContent.includes('Manual guidance') && dialog.textContent.includes('Claude Code') && dialog.textContent.includes('Qwen Code') && dialog.textContent.includes('Kilo Code'));
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    ${info}.click();
  })`);
  if (!readyOnOpen) assert.fail('Missing coverage when Plug Startup Instructions opened: ' + await cdp.evaluate(area + '.textContent.slice(0, 400)'));
  // Renderer readiness can precede publication of the CLI discovery record.
  let coverage;
  for (let attempt = 0; !coverage; attempt++) {
    coverage = call(['integration', 'list'], undefined, attempt < 20);
    if (!coverage) await sleep(100);
  }
  assert.equal(coverage.length, 26);
  assert.deepEqual(coverage.filter(row => row.startup === 'direct_and_shell').map(row => row.harness).sort(),
    ['claude', 'copilot', 'kilo', 'omp', 'opencode', 'pi', 'qwen']);
  assert.equal(coverage.find(row => row.harness === 'codex').reason, 'startup_hook_requires_trust');
  const gemini = coverage.find(row => row.harness === 'gemini');
  assert.equal(gemini.startup, 'manual');
  assert.equal(gemini.reason, 'startup_hook_can_send_without_input');
  await cdp.evaluate(area + ".querySelector('summary').click()");
  assert.ok((await cdp.evaluate(area + '.innerText')).includes(introduction));
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    await cdp.screenshot(join(run.screensDir, width + '.png'));
    assert.equal(await cdp.evaluate(area + '.scrollWidth - ' + area + '.clientWidth'), 0);
  }
  if (claudeRecovery) {
    assert.ok((await cdp.evaluate(area + '.innerText')).includes('Claude Code 2.1.353, 2.1.352'));
    await checkClaudeRecovery(core.manifest.coreId);
  }
  else if (kiloOnly) await checkKilo();
  else if (qwenOnly) await checkQwen();
  else await checkOtherHarnesses();
  for (const [file, value] of fixtures) assert.equal(fs.readFileSync(file, 'utf8'), value);
  console.log('Startup checks passed', messages.length);
} finally {
  try { await host?.close(); } finally {
    stopIsolatedCore(run);
    server.closeAllConnections();
    server.close();
  }
}

async function checkQwen() {
  const launch = ['qwen', '--auth-type', 'openai', '--openai-base-url', baseUrl, '--model', 'fixture', '--no-telemetry'];
  for (const shell of [false, true]) {
    const first = shell ? 'Shell Qwen task.' : 'Direct Qwen task.';
    const fresh = await capture([...launch, '-p'], first, shell);
    assert.equal(fresh.split(introduction).length, 2);
    assert.ok(fresh.includes('Existing Qwen instructions'));
    assert.ok(fresh.includes('Project Qwen instructions'));
    const resumed = await capture([...launch, '--continue', '-p'], 'Continue ' + first, shell);
    assert.ok(resumed.split(first).length >= 3);
    assert.ok(resumed.split(introduction).length <= 2);
  }
  const custom = await capture([...launch, '--append-system-prompt', 'Custom instructions.', '-p'], 'Custom Qwen task.');
  assert.ok(custom.includes('Custom instructions'));
  assert.ok(!custom.includes(introduction));
}

async function checkClaudeRecovery(coreId) {
  const env = {
    CLAUDE_CONFIG_DIR: claude, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
    ANTHROPIC_API_KEY: 'fixture', ANTHROPIC_BASE_URL: run.env.ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN: '',
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1',
  };
  for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME'])
    env[key] = run.env[key];
  // Bound project discovery and trust to the newly created fixture.
  const options = { cwd: run.workDir, env: { ...run.env, ...env }, windowsHide: true };
  assert.equal(spawnSync('git', ['init', '--quiet'], options).status, 0);
  const exe = resolve(process.argv[3], 'claude.exe');
  const version = spawnSync(exe, ['--version'], { ...options, encoding: 'utf8' }).stdout.trim();
  assert.match(version, /^2\.1\.35[23] \(Claude Code\)$/);
  console.log(version);
  const project = run.workDir.replaceAll('\\', '/');
  fs.writeFileSync(join(claude, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, theme: 'dark', customApiKeyResponses: { approved: ['fixture'], rejected: [] },
    projects: { [project]: { hasTrustDialogAccepted: true }, [project.replace(/^./, c => c.toLowerCase())]: { hasTrustDialogAccepted: true } },
  }));
  const hc = (...args) => {
    verifyNoDefaultEndpoint(run);
    const result = hcCommand(args, run.env);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const get = pane => JSON.parse(hc('get', pane.terminal));
  const screen = pane => hc('read', pane.terminal);
  async function until(label, probe) {
    for (let i = 0; i < 100; i++) {
      const result = probe();
      if (result) return result;
      await sleep(150);
    }
    throw Error('Timed out waiting for ' + label);
  }
  const panes = [];
  for (const shell of [false, true]) {
    const prompt = shell ? 'Fixture beta' : 'Fixture alpha';
    const options = ['--model', 'sonnet', '--setting-sources', 'user', '--disable-slash-commands', '--strict-mcp-config',
      '--name', prompt, prompt, '--tools='];
    const argv = shell ? ['powershell.exe', '-NoProfile', '-NoExit', '-Command', 'claude ' + options.map(arg => "'" + arg + "'").join(' ')]
      : [exe, ...options];
    const pane = call(['api', 'call', 'space.create', '--stdin'], JSON.stringify({ cwd: run.workDir, env, focus: true, argv }));
    await until(prompt, () => screen(pane).includes('Fixture reply.'));
    const before = get(pane);
    assert.equal(before.keep, true);
    assert.equal(before.status?.app, 'claude-code');
    assert.equal(before.cwd, run.workDir);
    const captured = messages.filter(items => JSON.stringify(items).includes(prompt) && JSON.stringify(items).includes('Existing Claude instructions.'));
    assert.ok(captured.some(items => JSON.stringify(items).includes('ClaudeHookMarker') &&
      JSON.stringify(items).split(introduction).length === 2));
    panes.push({ ...pane, before });
  }
  const coverage = call(['integration', 'list']).find(row => row.harness === 'claude');
  assert.equal(coverage.version, '2.1.353');
  assert.deepEqual(coverage.versions, ['2.1.353', '2.1.352']);
  assert.equal(coverage.liveReports, 2);
  assert.equal(coverage.recoveryTest?.outcome, 'shell_only');
  await host.close();
  host = null;
  assert.equal(JSON.parse(hc('server', 'status')).core.id, coreId);
  stopIsolatedCore(run);
  assert.equal((await startIsolatedCore(run)).manifest.coreId, coreId);
  host = await launchApp(run, { windowState: join(run.runDir, 'window.json') });
  for (const pane of panes) {
    const after = await until('shell', () => {
      const t = get(pane);
      return t.pid && t.foreground?.pid === t.pid && t;
    });
    pane.reopenedPid = after.pid;
    assert.notEqual(after.pid, pane.before.pid);
    assert.equal(after.created_ms, pane.before.created_ms);
    assert.equal(after.cwd, run.workDir);
    assert.match(after.foreground.name, /^(pwsh|powershell)\.exe$/i);
    assert.equal(after.status?.app, undefined);
  }
  const first = panes[0];
  const { cdp } = host;
  await cdp.evaluate("window.__plug.kernel.getApi().openOverlay('settings:plugins'); true");
  const info = "document.querySelector('[data-plugin-id=session-restoration] .plug-plugin-info-button')";
  await cdp.waitFor('!!' + info);
  await cdp.evaluate(info + '.click()');
  const check = pane => 'document.querySelector(\'dialog[open] li button[aria-label="Check pane ' + pane.terminal + '"]\')';
  const command = pane => check(pane) + "?.closest('li').querySelector('code')?.textContent";
  for (const pane of panes) await cdp.waitFor(command(pane) + " === 'claude --resume'", { label: 'Claude picker hint' });
  for (const width of [1280, 440]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    assert.equal(await cdp.evaluate("Array.from(document.querySelectorAll('dialog[open] li')).every(row => row.scrollWidth <= row.clientWidth)"), true);
    await cdp.screenshot(join(run.screensDir, 'claude-recovery-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  const hint = await cdp.evaluate(command(first));
  assert.equal(hint, 'claude --resume');
  await cdp.evaluate(check(first) + '.click()');
  await cdp.waitFor("!document.querySelector('dialog[open]')");
  const idle = get(first);
  assert.equal(idle.pid, first.reopenedPid);
  assert.equal(idle.foreground?.pid, idle.pid);
  assert.equal(idle.cwd, run.workDir);
  const text = value => call(['pane', 'send-text', '--pane', first.paneId, '--text', value]);
  const key = value => call(['pane', 'send-keys', '--pane', first.paneId, '--keys', value]);
  const quote = s => "'" + s.replaceAll("'", "''") + "'";
  text('if ($env:CLAUDE_CONFIG_DIR -eq ' + quote(claude) + ' -and $env:ANTHROPIC_BASE_URL -eq ' + quote(env.ANTHROPIC_BASE_URL) + ') { ' + hint + ' }');
  key('enter');
  await until('picker', () => {
    const view = screen(first);
    return view.includes('Resume session') && view.includes('Fixture alpha') && view.includes('Fixture beta');
  });
  // Select by row. Filtering to one result alone can leave keyboard focus in search.
  if (!/\u276f Fixture alpha/.test(screen(first))) key('down');
  await until('selected older chat', () => /\u276f Fixture alpha/.test(screen(first)));
  await sleep(650);
  key('enter');
  await until('previous reply', () => screen(first).includes('Fixture reply.'));
  await sleep(600);
  text('Continue the selected fixture.');
  await sleep(250);
  key('enter');
  const continued = await until('continuation', () => messages.map(items => JSON.stringify(items)).find(body =>
    body.includes('Continue the selected fixture.') && body.includes('Existing Claude instructions.')));
  assert.ok(continued.includes('Fixture alpha') && continued.includes('Fixture reply.'));
  assert.ok(!continued.includes('Fixture beta'));
  assert.ok(continued.split(introduction).length <= 2);
  assert.equal(get(first).status?.app, 'claude-code');
}

async function checkKilo() {
  const launch = ['kilo', 'run', '--model', 'localtest/fixture'];
  for (const shell of [false, true]) {
    const first = (shell ? 'Shell' : 'Direct') + ' Kilo task.';
    const fresh = await capture(launch, first, shell);
    assert.equal(fresh.split(introduction).length - 1, 1);
    assert.ok(fresh.includes('Existing Kilo instructions.'));
    assert.ok(fresh.includes('Existing Kilo project instructions.'));
    const resumed = await capture([...launch, '--continue'], 'Continue ' + first, shell);
    assert.ok(resumed.split(first).length >= 3);
    assert.ok(!resumed.includes(introduction));
    const custom = await capture(launch, 'Custom ' + first, shell, {
      KILO_CONFIG_CONTENT: JSON.stringify({ instructions: [join(extra, 'inline.md')] }),
    });
    assert.ok(custom.includes('Inline Kilo instructions.'));
    assert.ok(!custom.includes(introduction));
  }
}

async function checkOtherHarnesses() {
  for (const [name, args, marker] of [
    ['copilot', ['-p'], 'Existing Copilot instructions.'],
    ['opencode', ['run', '--model', 'localtest/fixture'], 'Existing OpenCode instructions.'],
  ]) {
    for (const shell of [false, true]) {
      const first = (shell ? 'Shell ' : 'Direct ') + name + ' task.';
      const fresh = await capture([name, ...args], first, shell);
      console.log(name, 'fresh introduction count', fresh.split(introduction).length - 1);
      assert.equal(fresh.split(introduction).length, 2);
      assert.ok(fresh.includes(marker));
      const resumed = await capture(name === 'opencode' ? [name, ...args, '--continue'] : [name, '--continue', ...args], 'Continue ' + first, shell);
      assert.ok(resumed.split(first).length >= 3);
      console.log(name, 'retained introductions', resumed.split(introduction).length - 1);
      assert.ok(resumed.split(introduction).length <= 2);
    }
  }
  for (const shell of [false, true]) {
    const launch = ['claude', '-p', '--model', 'sonnet'];
    const first = shell ? 'Shell Claude task.' : 'Direct Claude task.';
    const fresh = await capture(launch, first, shell);
    assert.equal(fresh.split(introduction).length, 2);
    assert.match(fresh, /Existing Claude instructions/);
    assert.match(fresh, /ClaudeHookMarker/);
    const resumed = await capture([...launch, '--continue'], 'Continue ' + first, shell);
    assert.ok(resumed.split(first).length >= 3);
    console.log('Retained introductions', resumed.split(introduction).length - 1);
    assert.ok(resumed.split(introduction).length <= 2);
  }
  const pi = ['pi', '--offline', '--no-tools', '-p', '--model', 'localtest/fixture'];
  for (const shell of [false, true]) {
    const first = shell ? 'Shell Pi task.' : 'Direct Pi task.';
    const fresh = await capture(pi, first, shell);
    assert.equal(fresh.split(introduction).length, 2);
    assert.match(fresh, /Existing Pi instructions/);
    assert.match(fresh, /Pi hook active/);
    const resumed = await capture([...pi, '--continue'], 'Continue ' + first, shell);
    assert.ok(resumed.split(first).length >= 3);
    assert.equal(resumed.includes(introduction), false);
  }
  const custom = await capture([...pi, '--append-system-prompt', 'Custom instructions.'], 'Custom Pi task.');
  assert.ok(custom.includes('Custom instructions'));
  assert.ok(!custom.includes(introduction));

  for (const shell of [false, true]) {
    const interactive = await capture(pi.filter(arg => arg !== '-p').concat('--no-session', '--no-approve'), 'Interactive Pi ' + shell, shell);
    assert.equal(interactive.split(introduction).length, 2);
  }
  const exe = spawnSync('where.exe', ['codex.cmd'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0];
  const native = resolve(exe, '../node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe');
  assert.ok(fs.existsSync(native));
  for (const shell of [false, true]) {
    const launch = [shell ? 'codex' : native, 'exec'];
    const first = shell ? 'Shell Codex task.' : 'Direct Codex task.';
    const fresh = await capture([...launch, '--skip-git-repo-check'], first, shell);
    assert.match(fresh, /Existing developer instructions/);
    assert.match(fresh, /Existing Codex instructions/);
    assert.ok(!fresh.includes('CodexHookMarker'));
    assert.ok(!fresh.includes(introduction));
    const resumed = await capture([...launch, 'resume', '--last', '--skip-git-repo-check'], 'Continue ' + first, shell);
    assert.ok(resumed.split(first).length >= 3);
    assert.ok(!resumed.includes(introduction));
  }
  const override = await capture([native, 'exec', '--skip-git-repo-check', '-c', 'developer_instructions="Probe only."'], 'Override test.');
  assert.match(override, /Probe only/);
  assert.ok(!override.includes('Existing developer instructions.'));
}
