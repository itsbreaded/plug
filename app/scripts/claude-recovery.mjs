import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { appDir, hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore, verifyNoDefaultEndpoint } from './lib-run.mjs';
assert.ok(process.argv[2] && fs.existsSync(resolve(process.argv[2], 'claude.exe')),
  'Pass the isolated Claude Code binary directory');
const portable = join(appDir, 'dist', 'Plug-win32-x64');
const run = prepareRun({ prefix: 'plug-claude-recovery', runsDir: join(os.homedir(), '.cache', 'plug-session-runs') });
console.log(run.runDir);
run.versions = { electronPath: join(portable, 'Plug.exe') };
for (const key of Object.keys(run.env)) if (/^(CLAUDE|KILO|QWEN|DASHSCOPE|CLI_VERSION|CODEX|COPILOT|OPENCODE|GH_|GITHUB_|OPENAI|ANTHROPIC|AZURE_OPENAI|GITHUB_TOKEN)/i.test(key)) delete run.env[key];
const claude = join(run.runDir, 'claude');
const pathKey = Object.keys(run.env).find(key => key.toLowerCase() === 'path');
if (process.argv[2]) run.env[pathKey] = process.argv.slice(2).map(dir => resolve(dir)).join(';') + ';' + run.env[pathKey];
fs.mkdirSync(claude);
Object.assign(run.env, {
  CLAUDE_CONFIG_DIR: claude, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
  ANTHROPIC_API_KEY: 'fixture', PLUG_BACKGROUND_TEST: '1',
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
  res.writeHead(404).end();
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
run.env.ANTHROPIC_BASE_URL = baseUrl.slice(0, -3);
const guideCommand = [process.execPath, join(appDir, 'scripts', 'plug-skill-probe.cjs'), run.appHome]
  .map(arg => JSON.stringify(arg.replaceAll('\\', '/'))).join(' ');
const fixtures = new Map([
  [join(claude, 'CLAUDE.md'), 'Existing Claude instructions.'],
  [join(claude, 'settings.json'), JSON.stringify({ hooks: { SessionStart: [
    { matcher: 'startup', hooks: [{ type: 'command', command: guideCommand }] },
  ] } })],
]);
for (const [file, value] of fixtures) fs.writeFileSync(file, value);

function call(args, input) {
  const result = spawnSync(join(portable, 'bin', 'plug.exe'), ['--app-home', run.appHome, '--json', ...args],
    { cwd: run.workDir, env: run.env, input, encoding: 'utf8', timeout: 12000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout).result;
}
let host;
try {
  const core = await startIsolatedCore(run);
  console.log(core.manifest.coreId);
  host = await launchApp(run, { windowState: join(run.runDir, 'window.json') });
  await checkClaudeRecovery(core.manifest.coreId);
  for (const [file, value] of fixtures) assert.equal(fs.readFileSync(file, 'utf8'), value);
} finally {
  try { await host?.close(); } finally {
    stopIsolatedCore(run);
    server.closeAllConnections();
    server.close();
  }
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
  const exe = resolve(process.argv[2], 'claude.exe');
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
    const captured = messages.map(items => JSON.stringify(items)).filter(body => body.includes(prompt));
    assert.ok(captured.some(body => body.includes('Existing Claude instructions.') &&
      body.includes('ClaudeHookMarker ' + pane.paneId)));
    for (const body of captured) assert.doesNotMatch(body, /You're running inside Plug\.|plug space create/);
    panes.push({ ...pane, before });
  }
  const coverage = call(['integration', 'list']).find(row => row.harness === 'claude');
  assert.deepEqual(coverage.recoveryTest.versions, ['2.1.353', '2.1.352']);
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
  assert.doesNotMatch(continued, /You're running inside Plug\.|plug space create/);
  assert.equal(get(first).status?.app, 'claude-code');
}
