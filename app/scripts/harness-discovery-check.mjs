import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { appDir, Cdp, freePort, hcCommand, verifyNoDefaultEndpoint, prepareRun, resolveOmpPath, sleep, startIsolatedCore, stopIsolatedCore, writeReport } from './lib-run.mjs';

const recovery = process.argv[2] === '--recovery' ? process.argv[3] : null;
assert.ok(recovery === null || recovery === 'pi' || recovery === 'omp', 'Use --recovery pi or --recovery omp');
// Windows core only issues recovery credentials for state under the account profile.
const run = prepareRun({ prefix: 'plug-discovery', runsDir: recovery ? join(homedir(), '.cache', 'plug-session-runs') : undefined });
const installed = resolveOmpPath();
if (recovery !== 'pi') assert.ok(installed, 'OMP is required for the native startup verification');
const portable = join(appDir, 'dist', 'Plug-win32-x64');
const junction = join(run.runDir, 'portable app café');
fs.symlinkSync(portable, junction, 'junction');
const executable = join(junction, 'bin', 'plug.exe');
const agentDir = run.env.PI_CODING_AGENT_DIR;
const checks = {};
const requests = [];
const toolCounts = new WeakMap();
const fixturePrompt = 'Add a collapsible Git panel to this workspace.';
const childPrompt = 'Split this pane and start a test runner.';
const intro = "You're running inside Plug.";
const cli = (args, input) => {
  const reply = spawnSync(executable, ['--app-home', run.appHome, '--json', ...args], {
    cwd: run.workDir, env: run.env, input, encoding: 'utf8', timeout: 9000, windowsHide: true,
  });
  assert.equal(reply.stderr, '');
  return { status: reply.status, ...JSON.parse(reply.stdout) };
};
const call = (args, input) => {
  const reply = cli(args, input);
  assert.equal(reply.status, 0, JSON.stringify(reply));
  return reply.result;
};
const wait = async (condition, label) => {
  for (const end = Date.now() + 25000; Date.now() < end;) {
    const result = await condition();
    if (result) return result;
    await sleep(125);
  }
  throw new Error(`Timed out waiting for ${label}`);
};

// Hold only the interactive fixture requests so even a fast machine can
// observe the live agent before completion, without depending on sleeps.
const releases = new WeakMap();
const model = http.createServer((request, response) => {
  if (!request.url.startsWith('/v1/chat/completions')) { response.writeHead(404).end(); return; }
  const bytes = [];
  request.on('data', (data) => bytes.push(data));
  request.on('end', async () => {
    const json = JSON.parse(Buffer.concat(bytes).toString('utf8'));
    requests.push(json.messages);
    toolCounts.set(json.messages, json.tools?.length ?? 0);
    const user = requestText(json.messages.findLast(m => m.role === 'user')?.content);
    if (recovery && /(?:Fixture |Continue fixture )(?:alpha|beta)/.test(user)) {
      await new Promise(resolve => releases.set(json.messages, resolve));
    }
    const base = { id: 'fixture', object: 'chat.completion.chunk', model: 'discovery-fixture' };
    if (!json.stream) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ...base, object: 'chat.completion', choices: [
        { index: 0, message: { role: 'assistant', content: 'Fixture received.' }, finish_reason: 'stop' },
      ], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } }));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: 'Fixture received.' }, finish_reason: null }] })}\n\n` +
      `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
});

function requestText(content) {
  return typeof content === 'string' ? content : (content ?? []).map((block) => block.text ?? '').join('');
}

async function captured(prompt) {
  return wait(() => requests.find((messages) => requestText(messages.findLast((entry) => entry.role === 'user')?.content).includes(prompt)), prompt);
}

let core;
let app;
let page;
try {
  const version = spawnSync(recovery === 'pi' ? process.execPath : installed, recovery === 'pi'
    ? [join(process.env.APPDATA, 'npm/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'), '--version']
    : ['--version'], { cwd: run.workDir, env: run.env, encoding: 'utf8', timeout: 5000, windowsHide: true });
  assert.equal(version.stdout.trim(), recovery === 'pi' ? '1.10.0' : 'omp/19.7.0');
  const offlineSkill = call(['--skill']);
  assert.match(offlineSkill.text, /pane wait-for-output/);
  assert.match(offlineSkill.text, /pane process-info/);
  assert.match(offlineSkill.text, /agent wait/);
  assert.equal(call(['capabilities']).live, false);
  assert.equal(call(['mod', 'guide']).live, false);
  assert.equal(call(['doctor']).live, false);
  assert.equal(cli(['context']).status, 3);
  checks.offlineDiscovery = true;
  await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(join(agentDir, 'models.yml'), `providers:
  plug-fixture:
    baseUrl: http://127.0.0.1:${model.address().port}/v1
    apiKey: fixture-only
    api: openai-completions
    models:
      - id: discovery-fixture
        name: Discovery Fixture
        input: [text]
        contextWindow: 16000
        maxTokens: 512
`);
  fs.writeFileSync(join(agentDir, 'config.yml'), 'setupVersion: 3\nstartup:\n  setupWizard: false\n  checkUpdate: false\nadvisor:\n  enabled: false\n');
  const existingDir = join(agentDir, 'extensions');
  fs.mkdirSync(existingDir);
  const existing = join(existingDir, 'existing.js');
  const userHook = 'export default function existing() {}\n';
  fs.writeFileSync(existing, userHook);
  if (recovery === 'pi') {
    run.env.PI_OFFLINE = '1';
    run.env.PI_SKIP_VERSION_CHECK = '1';
    fs.writeFileSync(join(agentDir, 'models.json'), JSON.stringify({ providers: { 'plug-fixture': {
      baseUrl: 'http://127.0.0.1:' + model.address().port + '/v1', apiKey: 'fixture-only', api: 'openai-completions',
      models: [{ id: 'discovery-fixture', name: 'Discovery Fixture', input: ['text'], contextWindow: 16000, maxTokens: 512 }],
    } } }));
  }
  core = await startIsolatedCore(run);
  await openPlug();
  assert.equal(call(['context']).callerStatus, 'absent');
  assert.equal(call(['mod', 'guide']).mods, join(run.appHome, 'mods'));
  const shim = call(['doctor']).startup.automatic.find(item => item.harness === (recovery ?? 'omp'));
  assert.equal(shim.verifiedVersion, recovery === 'pi' ? '1.10.0' : '19.7.0');
  const integrations = call(['integration', 'list']);
  assert.equal(integrations.length, 25);
  assert.equal(integrations.find((entry) => entry.harness === 'omp').startup, 'direct_and_shell');
  assert.equal(integrations.find((entry) => entry.harness === 'codex').startup, 'manual');

  if (recovery) await checkRecovery(recovery);
  else await checkStartup(existing, userHook);
} finally {
  page?.close();
  if (app && app.exitCode === null) { app.kill(); await sleep(100); }
  if (core) stopIsolatedCore(run);
  model.closeAllConnections();
  await new Promise((resolve) => model.close(resolve));
  const name = recovery ? 'harness-recovery-' + recovery + '.json' : 'harness-discovery.json';
  const report = writeReport(name, { checks, runId: run.runId, coreId: core?.manifest.coreId, capturedRequests: requests.length });
  console.log(JSON.stringify({ checks, report }));
}

async function openPlug() {
  const port = recovery && await freePort();
  app = spawn(join(junction, 'Plug.exe'), [`--app-home=${run.appHome}`, `--window-state=${join(run.runDir, 'window.json')}`,
    ...(port ? [`--remote-debugging-port=${port}`] : [])],
    { cwd: junction, env: { ...run.env, PLUG_BACKGROUND_TEST: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stderr.pipe(fs.createWriteStream(join(run.runDir, 'discovery-electron.log')));
  app.stdout.resume();
  await wait(() => fs.existsSync(join(run.appHome, 'automation-v1.json')) && cli(['ping']).result?.connected, 'isolated app start');
  await wait(() => call(['doctor']).providers.includes('harness-support'), 'harness provider');
  if (port) {
    const endpoint = await wait(async () => {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        return targets.find(target => target.type === 'page')?.webSocketDebuggerUrl;
      } catch { return null; }
    }, 'isolated renderer');
    page = new Cdp(endpoint);
    await page.connect();
  }
}

async function checkStartup(existing, userHook) {
  const options = ['-p', '--offline', '--no-tools', '--model', 'plug-fixture/discovery-fixture'];
  const args = (argv) => JSON.stringify({ cwd: run.workDir, argv, env: { OMP_SKIP_SETUP: '1' } });
  call(['api', 'call', 'space.create', '--stdin'], args([installed, ...options, fixturePrompt]));
  const direct = await captured(fixturePrompt);
  const directSystem = direct.filter((item) => item.role === 'system').map((item) => requestText(item.content)).join('\n');
  assert.equal(directSystem.split(intro).length - 1, 1);
  assert.match(directSystem, /plug --skill/);
  checks.directNativeContext = true;

  const shell = 'omp -p --offline --no-tools --no-session --model plug-fixture/discovery-fixture ' +
    `'${childPrompt}'`;
  call(['api', 'call', 'space.create', '--stdin'], args(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', shell]));
  const viaShell = await captured(childPrompt);
  assert.equal(viaShell.filter((item) => item.role === 'system').map((item) => requestText(item.content)).join('\n').split(intro).length - 1, 1);
  checks.ordinaryShellNativeContext = true;

  const resumedPrompt = 'Continue the fixture conversation.';
  call(['api', 'call', 'space.create', '--stdin'], args([installed, ...options, '--continue', resumedPrompt]));
  const resumed = await captured(resumedPrompt);
  assert.ok(resumed.some((item) => item.role === 'user' && requestText(item.content).includes(fixturePrompt)));
  assert.ok(JSON.stringify(resumed).split(intro).length - 1 <= 1);
  checks.resumePreservesConversation = true;

  const appendedPrompt = 'Check my preexisting fixture instructions.';
  call(['api', 'call', 'space.create', '--stdin'], args([installed, ...options, '--no-session',
    '--append-system-prompt', 'Existing user fixture instructions.', appendedPrompt]));
  const preexisting = await captured(appendedPrompt);
  const preexistingSystem = preexisting.filter((item) => item.role === 'system').map((item) => requestText(item.content)).join('\n');
  assert.ok(preexistingSystem.includes('Existing user fixture instructions.'));
  assert.ok(!preexistingSystem.includes(intro));
  checks.explicitUserGuidancePreserved = true;

  const launcher = join(junction, 'bin', 'harness', 'omp.exe');
  const exactArgs = ['a b', 'a"b', '', 'café', 'trailing\\'];
  const child = 'console.log("LAUNCH_ARGV:"+JSON.stringify(process.argv.slice(1)));console.log("TTY:"+!!process.stdin.isTTY+":"+!!process.stdout.isTTY);process.stdin.setRawMode(true);process.stdin.once("data",bytes=>console.log("TTY_INPUT:"+bytes.toString("hex")));setTimeout(()=>{},8000)';
  const inherited = call(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
    cwd: run.workDir, argv: [launcher, '--plug-native-executable', process.execPath, '-e', child, ...exactArgs], focus: true,
  }));
  call(['pane', 'wait-for-output', '--pane', inherited.paneId, '--match', 'LAUNCH_ARGV:' + JSON.stringify(exactArgs)]);
  call(['pane', 'wait-for-output', '--pane', inherited.paneId, '--match', 'TTY:true:true']);
  call(['pane', 'send-text', '--pane', inherited.paneId, '--text', 'x']);
  call(['pane', 'wait-for-output', '--pane', inherited.paneId, '--match', 'TTY_INPUT:78']);
  checks.sharedLauncherPreservesArgvAndTerminal = true;
  call(['space', 'close', '--space', inherited.spaceId]);

  const gate = join(run.workDir, 'split-ready');
  const splitResult = join(run.workDir, 'split-result.json');
  const probe = String.raw`
const {execFileSync}=require("node:child_process"), fs=require("node:fs");
const call=(args)=>execFileSync(process.env.PLUG_CLI,["--json",...args],{encoding:"utf8",timeout:10000});
const x=JSON.parse(call(["context"]));
console.log("CONTEXT:"+process.env.PLUG+":"+x.result.callerStatus+":"+x.result.caller.paneId);
const timer=setInterval(()=>{
  if(!fs.existsSync(process.argv[1]))return;
  clearInterval(timer);
  const reply=call(["pane","split","--current","--direction","down","--",process.execPath,"-e","setTimeout(()=>{},20000)"]);
  fs.writeFileSync(process.argv[2],reply);
},75);
setTimeout(()=>{},20000)`;
  const pane = call(['api', 'call', 'space.create', '--stdin'], args([process.execPath, '-e', probe, gate, splitResult]));
  assert.match(call(['pane', 'wait-for-output', '--pane', pane.paneId, '--match', `CONTEXT:1:verified:${pane.paneId}`]).excerpt, /CONTEXT:1:verified:/);
  const foreground = call(['space', 'create', '--name', 'Fixture selection', '--focus']);
  assert.equal(call(['pane', 'current', '--focused']).paneId, foreground.paneId);
  fs.writeFileSync(gate, '');
  const split = await wait(() => fs.existsSync(splitResult) && JSON.parse(fs.readFileSync(splitResult, 'utf8')).result, 'caller-aware background split');
  assert.equal(split.tabId, pane.tabId);
  assert.equal(split.focused, false);
  assert.equal(call(['pane', 'current', '--focused']).paneId, foreground.paneId);
  assert.equal(fs.readFileSync(existing, 'utf8'), userHook);
  assert.ok(!fs.existsSync(join(run.workDir, 'AGENTS.md')));
  assert.ok(!fs.existsSync(join(agentDir, 'APPEND_SYSTEM.md')));
  checks.callableCliAndUntouchedInstructions = true;
  checks.backgroundSplitUsesOriginalCaller = true;
  call(['space', 'close', '--space', pane.spaceId]);
  const stale = spawnSync(executable, ['pane', 'split', '--current', '--direction', 'down', '--json'], {
    cwd: run.workDir, env: { ...run.env, PLUG_HOME: run.appHome, PLUG_PANE_ID: pane.paneId, HC_TERMINAL_ID: pane.terminal },
    encoding: 'utf8', windowsHide: true, timeout: 7000,
  });
  assert.equal(stale.status, 4);
  assert.equal(JSON.parse(stale.stdout).error.code, 'target_gone');
  checks.staleCallerRefusesSplit = true;
  call(['space', 'close', '--space', foreground.spaceId]);
}

// Two native interactive conversations share one directory. A "latest session"
// implementation cannot restore both. Only the loopback stub sees the prompts.
async function checkRecovery(harness) {
  const id = core.manifest.coreId;
  const hc = (...args) => {
    verifyNoDefaultEndpoint(run);
    const reply = hcCommand(args, run.env, { timeout: 10000 });
    assert.equal(reply.status, 0, 'isolated hc ' + args[0]);
    return reply.stdout;
  };
  const verifyCore = () => assert.equal(JSON.parse(hc('server', 'status')).core.id, id);
  const current = address => JSON.parse(hc('get', address));
  const fixtures = [];
  const reported = async (terminal, state) => {
    const agent = await wait(() => call(['agent', 'list']).find(row =>
      row.terminal === terminal && row.harness === harness && row.state === state && row.fresh), harness + ' ' + state);
    assert.equal(agent.source, 'osc7501');
    assert.equal(agent.pid, current(terminal).pid);
    const coverage = call(['integration', 'list']).find(row => row.harness === harness);
    assert.equal(coverage.versionSource, 'tested_launcher');
    assert.equal(coverage.recoveryTest.outcome, 'conversation');
    assert.equal(coverage.recoveryTest.version, coverage.version);
    assert.ok(coverage.liveReports >= 1);
    assert.equal(agent.sessionId, null);
    assert.equal(agent.promptAvailable, false);
    return agent;
  };
  const focused = () => call(['pane', 'current', '--focused']).paneId;
  const toast = `Array.from(document.querySelectorAll('.plug-toast-action')).filter(el =>
    el.textContent.trim() === '${harness === 'pi' ? 'Pi' : 'OMP'} finished')`;
  const checkTurn = async (prompt, terminal, key, resumed) => {
    const sibling = resumed && fixtures.find(item => item.terminal !== terminal);
    const messages = await captured(prompt);
    const release = releases.get(messages);
    assert.ok(release);
    try {
      const live = await reported(terminal, 'working');
      assert.equal(live.name, null);
      if (!resumed) assert.equal(call(['agent', 'rename', '--pane', live.paneId, '--name', key]).name, key);
      if (sibling) {
        call(['pane', 'focus', '--pane', sibling.paneId]);
        await wait(() => focused() === sibling.paneId, 'focus sibling before completion');
        assert.equal(await page.evaluate(toast + '.length'), 0);
      }
    } finally { release(); }
    const done = await reported(terminal, 'done');
    assert.equal(done.name, resumed ? null : key);
    if (sibling) {
      await page.waitFor(toast + '.length === 1', { label: harness + ' completion toast' });
      assert.equal(focused(), sibling.paneId, 'completion must not steal focus');
      await page.evaluate(toast + '[0].click()');
      await wait(() => focused() === done.paneId, 'notification focuses recovered conversation');
      await page.waitFor(toast + '.length === 0', { label: 'notification dismissed' });
    }
    return messages;
  };
  const sessions = join(agentDir, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  const files = () => fs.readdirSync(sessions, { recursive: true }).filter(file => file.endsWith('.jsonl'));
  function transcript(prompt, turns) {
    for (const file of files()) {
      const text = fs.readFileSync(join(sessions, file), 'utf8');
      if (!text.includes(prompt) || text.split('Fixture received.').length <= turns) continue;
      const header = text.split('\n', 3).map(line => JSON.parse(line)).find(entry => entry.type === 'session');
      assert.ok(header?.id);
      return { file, id: header.id };
    }
  }
  verifyCore();
  for (const key of ['alpha', 'beta']) {
    const prompt = 'Fixture ' + key + ' ' + run.runId;
    const target = call(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
      cwd: run.workDir, focus: true, env: { OMP_SKIP_SETUP: '1' },
      argv: [harness, '--offline', '--no-tools', '--no-extensions', '--no-skills', '--session-dir', sessions,
        ...(harness === 'omp' ? ['--no-judge', '--no-spotlight'] : ['--no-context-files']),
        '--model', 'plug-fixture/discovery-fixture', prompt],
    }));
    const { terminal } = target;
    assert.match(terminal, /^t[0-9a-z]+$/);
    if (harness === 'pi') {
      // Decline project trust in this disposable directory. Never accept a changed dialog.
      await wait(() => requests.some(messages => JSON.stringify(messages).includes(prompt)) || current(terminal).status?.msg === 'Trust project folder?', 'Pi startup');
      if (current(terminal).status?.msg === 'Trust project folder?') {
        assert.match(hc('read', terminal), /\u2192 Trust\s*$/m);
        hc('keys', terminal, 'down', 'down', 'down');
        await wait(() => /\u2192 Do not trust\s*$/m.test(hc('read', terminal)), 'decline Pi trust');
        hc('keys', terminal, 'enter');
      }
    }
    const messages = await checkTurn(prompt, terminal, key, false);
    assert.equal(toolCounts.get(messages), 0, 'no tools at launch');
    assert.equal(JSON.stringify(messages).split(intro).length - 1, 1);
    await wait(() => current(terminal).status?.state === 'done', 'native completion');
    const before = current(terminal);
    assert.equal(before.status.app, harness);
    assert.equal(before.keep, true);
    assert.equal(before.cwd, run.workDir);
    const saved = await wait(() => transcript(prompt, 1), 'saved session');
    fixtures.push({ ...target, prompt, before, key, saved });
  }
  assert.notEqual(fixtures[0].saved.id, fixtures[1].saved.id);
  assert.equal(files().length, 2);
  checks.nativeStartupAndStatus = true;
  page.close();
  page = null;
  const exited = new Promise(resolve => app.once('exit', resolve));
  app.kill();
  await exited;
  app = null;
  assert.ok(fs.existsSync(join(run.appHome, 'automation-v1.json')), 'crash left discovery record');
  const stale = cli(['ping']);
  assert.equal(stale.status, 3);
  assert.equal(stale.error.code, 'instance_unavailable');
  assert.equal(call(['doctor']).live, false);
  checks.staleEndpointHandled = true;
  verifyCore();
  stopIsolatedCore(run);
  core = null;
  core = await startIsolatedCore(run);
  assert.equal(core.manifest.coreId, id);
  verifyCore();
  for (const fixture of fixtures) {
    const { terminal, before } = fixture;
    await wait(() => {
      const now = current(terminal);
      return now.status_ms > before.status_ms && now.status?.app === harness && now.status.state === 'idle';
    }, 'fresh native status after recovery');
    const now = current(terminal);
    assert.ok(now.pid && now.pid !== before.pid);
    assert.equal(now.created_ms, before.created_ms);
    assert.equal(now.cwd, run.workDir);
    fixture.recoveredPid = now.pid;
  }
  checks.coreRecoveryWithoutPlug = true;
  await openPlug();
  const placements = call(['pane', 'list']).filter(pane => fixtures.some(fixture => fixture.terminal === pane.terminal));
  assert.equal(placements.length, fixtures.length);
  for (const fixture of fixtures) {
    const { terminal, paneId, tabId, spaceId, key, prompt } = fixture;
    const pane = call(['pane', 'get', '--pane', paneId]);
    assert.deepEqual([pane.spaceId, pane.tabId, pane.terminal], [spaceId, tabId, terminal]);
    verifyCore();
    const live = current(terminal);
    assert.equal(live.pid, fixture.recoveredPid);
    assert.equal(live.status?.app, harness);
    assert.equal(live.status.state, 'idle');
    const next = 'Continue fixture ' + key;
    const fresh = await reported(terminal, 'idle');
    assert.equal(fresh.name, null, 'a process alias cannot transfer to a replacement PID');
    hc('send', terminal, next);
    const messages = await checkTurn(next, terminal, key, true);
    assert.equal(toolCounts.get(messages), 0, 'no tools on resume');
    const users = messages.filter(item => item.role === 'user').map(item => requestText(item.content));
    assert.ok(users.some(text => text.includes(prompt)), 'original session missing');
    assert.ok(!users.some(text => text.includes(fixtures.find(item => item !== fixture).prompt)), 'crossed conversations');
    assert.ok(messages.some(item => item.role === 'assistant' && requestText(item.content).includes('Fixture received.')));
    assert.deepEqual(await wait(() => transcript(next, 2), 'continued session'), fixture.saved);
  }
  assert.equal(files().length, 2);
  checks.exactConversationAndPlacement = true;
  checks.reportedTurnsAndAliasRetirement = true;
  checks.recoveredNotificationFocus = true;
}
