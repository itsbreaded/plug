import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { appDir, prepareRun, resolveOmpPath, sleep, startIsolatedCore, stopIsolatedCore, writeReport } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-discovery' });
const installed = resolveOmpPath();
assert.ok(installed, 'OMP is required for the native startup verification');
const portable = join(appDir, 'dist', 'Plug-win32-x64');
const junction = join(run.runDir, 'portable app café');
fs.symlinkSync(portable, junction, 'junction');
const executable = join(junction, 'bin', 'plug.exe');
const agentDir = run.env.PI_CODING_AGENT_DIR;
const checks = {};
const requests = [];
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

const model = http.createServer((request, response) => {
  if (!request.url.startsWith('/v1/chat/completions')) { response.writeHead(404).end(); return; }
  const bytes = [];
  request.on('data', (data) => bytes.push(data));
  request.on('end', () => {
    const json = JSON.parse(Buffer.concat(bytes).toString('utf8'));
    requests.push(json.messages);
    const base = { id: 'fixture', object: 'chat.completion.chunk', model: 'discovery-fixture' };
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
try {
  const version = spawnSync(installed, ['--version'], { cwd: run.workDir, env: run.env, encoding: 'utf8', timeout: 5000 });
  assert.equal(version.stdout.trim(), 'omp/19.7.0');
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
  core = await startIsolatedCore(run);
  app = spawn(join(junction, 'Plug.exe'), [`--app-home=${run.appHome}`, `--window-state=${join(run.runDir, 'window.json')}`],
    { cwd: junction, env: { ...run.env, PLUG_BACKGROUND_TEST: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stderr.pipe(fs.createWriteStream(join(run.runDir, 'discovery-electron.log')));
  app.stdout.resume();
  await wait(() => fs.existsSync(join(run.appHome, 'automation-v1.json')) && cli(['ping']).result?.connected, 'isolated app start');
  await wait(() => call(['doctor']).providers.includes('harness-support'), 'harness provider');
  assert.equal(call(['context']).callerStatus, 'absent');
  assert.equal(call(['mod', 'guide']).mods, join(run.appHome, 'mods'));
  assert.equal(call(['doctor']).startup.automatic[0].verifiedVersion, '19.7.0');
  const integrations = call(['integration', 'list']);
  assert.equal(integrations.length, 27);
  assert.equal(integrations.find((entry) => entry.harness === 'omp').startup, 'direct_and_shell');
  assert.equal(integrations.find((entry) => entry.harness === 'codex').startup, 'manual');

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
} finally {
  if (app && app.exitCode === null) { app.kill(); await sleep(100); }
  if (core) stopIsolatedCore(run);
  model.closeAllConnections();
  await new Promise((resolve) => model.close(resolve));
  const report = writeReport('harness-discovery.json', { checks, runId: run.runId, coreId: core?.manifest.coreId, capturedRequests: requests.length });
  console.log(JSON.stringify({ checks, report }));
}
