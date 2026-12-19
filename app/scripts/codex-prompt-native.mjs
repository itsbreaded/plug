import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { diagnosticSubmissionSteps, promptPolicy, submissionSteps } from '../packages/default-bundle/mods/harness-support/prompt.mjs';
import { appDir, hcCommand, launchApp, verifyNoDefaultEndpoint, prepareRun, sleep, startIsolatedCore, stopIsolatedCore, writeReport } from './lib-run.mjs';

import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';
import { reviewFixture } from './lib-codex-hooks.mjs';

const exe = process.env.PLUG_TEST_CODEX_EXE;
assert.ok(exe && fs.existsSync(exe), 'Set PLUG_TEST_CODEX_EXE to a local Codex executable');
const shared = process.argv.includes('--shared');
let server, origin, socketDirectory;
const inherited = process.argv.includes('--inherited');
assert.ok(!inherited || shared);
const lifecycle = process.argv.includes('--lifecycle');
const coreSend = process.argv.includes('--core-send');
assert.ok(!coreSend || (!lifecycle && !process.argv.includes('--diagnostic')), 'Use --core-send with --shell, --template or --multiline');
const shell = process.argv.includes('--shell');
const template = process.argv.includes('--template');
assert.ok(!template || (coreSend && !shell), 'Use --template with --core-send and without --shell');
assert.ok(!shell || lifecycle || coreSend, 'Use --shell with --lifecycle or --core-send');
assert.ok(!lifecycle || !process.argv.includes('--multiline'));
const titleProbe = process.argv.includes('--title-probe');
const ends = titleProbe || process.argv.includes('--ends');
const turns = ends || process.argv.includes('--turns');
assert.ok(!turns || !process.argv.includes('--hooks'));
const hooks = turns || process.argv.includes('--hooks');
const managed = process.argv.includes('--managed');
assert.ok(!managed || !hooks);
assert.ok(!shared || (lifecycle && !shell && !hooks && !managed), 'Use --shared with --lifecycle alone');
assert.ok(!(hooks || managed) || lifecycle);
const picker = process.argv.includes('--picker');
assert.ok(!picker || (lifecycle && !hooks && !shared));
const checks = {};
// Windows recovery state must be inside the current account's profile.
const run = prepareRun({ prefix: 'plug-codex-prompt',
  runsDir: lifecycle ? join(homedir(), '.cache', 'plug-session-runs') : undefined });
const release = Promise.withResolvers();
const profile = join(run.runDir, 'codex-profile');
const cli = join(appDir, 'dist', 'Plug-win32-x64', 'bin', 'plug.exe');
const multiline = process.argv.includes('--multiline');
const diagnostic = process.argv.includes('--diagnostic');
assert.ok(!diagnostic || multiline, 'Use --diagnostic only with --multiline');
const separator = multiline ? '\n' : ' ';
const payload = ['Review the fixture only.', 'A != B and café. '.repeat(100).trimEnd(), 'End of native prompt fixture.'].join(separator);
const calls = [];
const model = http.createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', async () => {
    if (request.url !== '/v1/responses') { response.writeHead(404).end(); return; }
    calls.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    const item = { id: 'msg_fixture', type: 'message', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'Fixture received.', annotations: [] }] };
    const envelope = { id: 'resp_fixture', object: 'response', created_at: 1,
      model: 'fixture-model', output: [item], status: 'completed',
      usage: { input_tokens: 100, output_tokens: 4, total_tokens: 104 } };
    const events = [
      { type: 'response.created', response: { ...envelope, status: 'in_progress', output: [] } },
      { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } },
      { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: 'Fixture received.' },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: envelope },
    ];
    if (lifecycle) await release.promise;
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
  });
});

const invoke = (args, input) => {
  const result = spawnSync(cli, ['--app-home', run.appHome, '--json', ...args], {
    env: run.env, input, encoding: 'utf8', timeout: 12000, windowsHide: true,
  });
  assert.equal(result.status, 0, result.stdout || result.stderr);
  return JSON.parse(result.stdout).result;
};

let core;
let host;
let observed = false;
let intact = false;
let matchingRequests = 0;
let version;
let refusedByPolicy = false;
try {
  const policy = promptPolicy('codex', 'win32');
  if (multiline && !diagnostic && !coreSend) {
    assert.throws(() => submissionSteps(policy, payload, true), /preservation is unverified/);
    refusedByPolicy = true;
    throw new Error('Native multiline acceptance is blocked by the shared policy');
  }
  for (const key of Object.keys(run.env)) if (/^(CODEX|OPENAI)/i.test(key)) delete run.env[key];
  const harnessEnv = { ...run.env, CODEX_HOME: profile, PLUG_TEST_CODEX_TOKEN: 'fixture-only', PLUG_BACKGROUND_TEST: '1' };
  run.env = harnessEnv;
  fs.mkdirSync(profile);
  await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(join(profile, 'config.toml'), `model = "fixture-model"
model_provider = "fixture"
${hooks || managed ? 'developer_instructions = "Preserve developer instructions."' : ''}
check_for_update_on_startup = false
approval_policy = "never"
sandbox_mode = "read-only"
${titleProbe ? 'tui.terminal_title = ["session-id"]' : ''}

[projects.${JSON.stringify(run.workDir)}]
trust_level = "trusted"

[model_providers.fixture]
name = "Plug Native Fixture"
base_url = "http://127.0.0.1:${model.address().port}/v1"
env_key = "PLUG_TEST_CODEX_TOKEN"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
`);
  version = spawnSync(exe, ['--version'], { env: harnessEnv, cwd: run.workDir, windowsHide: true, encoding: 'utf8', timeout: 5000 }).stdout.trim();
  core = await startIsolatedCore(run);
  const open = () => launchApp(run, { mode: 'codex-prompt',
    packaged: lifecycle || coreSend ? join(appDir, 'dist', 'Plug-win32-x64', 'Plug.exe') : undefined });
  host = await open();
  for (let i = 0; i < 50 && !fs.existsSync(join(run.appHome, 'automation-v1.json')); i++) await sleep(100);
  const verifyHook = (hooks || managed || shared) && await reviewFixture(run, host.cdp, invoke, exe, profile, { managed, turns, ends });
  let transport = ['--no-daemon'];
  if (shared) {
    // AF_UNIX on Windows requires a short path with an owner-only ACL.
    socketDirectory = fs.mkdtempSync(join(tmpdir(), 'plug-socket-'));
    const account = execFileSync('whoami.exe', { windowsHide:true, encoding:'utf8' }).trim();
    execFileSync('icacls.exe', [socketDirectory, '/inheritance:r', '/grant:r', account + ':(OI)(CI)F'], { windowsHide:true });
    const socket = join(socketDirectory, 'server.sock');
    const endpoint = 'unix://' + socket;
    const env = { ...harnessEnv };
    for (const key of Object.keys(env)) if (/^(PLUG_|HC_)/i.test(key) && key !== 'PLUG_TEST_CODEX_TOKEN') delete env[key];
    if (inherited) {
      origin = invoke(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
        cwd:run.workDir, argv:[exe, 'app-server', '--listen', endpoint], env:{ CODEX_HOME:profile, PLUG_TEST_CODEX_TOKEN:'fixture-only' }, focus:true,
      }));
    } else server = spawn(exe, ['app-server', '--listen', endpoint], {
      env, cwd:run.workDir, windowsHide:true, stdio:['ignore', 'ignore', 'inherit'],
    });
    // existsSync returns false for Windows socket reparse points.
    const ready = () => fs.readdirSync(socketDirectory).includes('server.sock');
    for (let i = 0; i < 100 && server?.exitCode == null && !ready(); i++) await sleep(100);
    assert.ok(ready(), 'Private server did not start');
    transport = ['--remote', endpoint];
  }
  let pane, record, state;
  if (template) {
    verifyNoDefaultEndpoint(run);
    const templates = join(run.configDir, 'templates');
    fs.mkdirSync(templates, { recursive: true });
    // Keep this test independent of Windows environment refresh and the default Codex profile.
    fs.writeFileSync(join(run.workDir, 'launch.cjs'), `
      for (const key of Object.keys(process.env)) if (/^(CODEX|OPENAI)/i.test(key)) delete process.env[key];
      process.env.CODEX_HOME = ${JSON.stringify(profile)};
      process.env.PLUG_TEST_CODEX_TOKEN = 'fixture-only';
      require('node:child_process').execFileSync(${JSON.stringify(exe)}, ['--no-daemon'], { stdio: 'inherit' });
    `);
    fs.writeFileSync(join(templates, 'fixture.md'), '---\ncommand: node launch.cjs\n---\n');
    // Core resolves template commands through sh from the Windows registry PATH.
    // Supply the shell only to this disposable terminal, without changing the machine.
    const sh = process.env.PLUG_TEST_SH_DIR;
    const env = sh ? { PATH: sh + ';' + process.env.PATH } : {};
    pane = invoke(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
      cwd: run.workDir, argv: ['fixture', payload], env, focus: true,
    }));
    checks.templateLaunched = Boolean(pane.terminal);
  } else {
    pane = invoke(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
      cwd: run.workDir, argv: shell ? ['powershell.exe', '-NoLogo', '-NoProfile', '-NoExit'] : [exe, ...transport],
      focus: true, env: {
        CODEX_HOME: profile, PLUG_TEST_CODEX_TOKEN: 'fixture-only',
        OPENAI_BASE_URL: `http://127.0.0.1:${model.address().port}/v1`,
      },
    }));
    if (shell) {
      await host.cdp.waitFor('window.__plug?.kernel?.getActiveAddress() === ' + JSON.stringify(pane.terminal),
        { label: 'disposable PowerShell' });
      invoke(['pane', 'wait-for-output', '--pane', pane.paneId, '--match', 'PS ']);
      invoke(['pane', 'send-text', '--pane', pane.paneId, '--text', 'codex.cmd --no-daemon']);
      invoke(['pane', 'send-keys', '--pane', pane.paneId, '--keys', 'enter']);
    }
    record = `window.__plug.kernel.manager.records.get(${JSON.stringify(pane.terminal)})`;
    await host.cdp.waitFor(`Boolean(${record}?.surface?.core && /fixture-model|›/.test(${record}.surface.getState().joinedText))`,
      { timeoutMs: 20000, label: 'native Codex prompt' });
    state = until => {
      const agent = invoke(['agent', 'wait', '--pane', pane.paneId, '--until', until, '--timeout-ms', '8000']);
      assert.equal(agent.state, until);
      assert.equal(agent.harness, 'codex');
      assert.equal(agent.terminal, pane.terminal);
      assert.equal(agent.source, 'osc7501');
      assert.equal(agent.sessionId, null);
      assert.equal(agent.fresh, true);
      checks[until] = true;
    };
    if (lifecycle || coreSend) {
      // Startup paints the composer before core has the first OSC report.
      await host.cdp.waitFor(`window.__plug.kernel.getState().world.terminals.some(t =>
        t.address === ${JSON.stringify(pane.terminal)} && t.status?.app === 'codex')`, { label: 'initial OSC report' });
      state('idle');
    }
    const modes = await host.cdp.evaluate(`({ bracketed: ${record}.surface.core.bracketedPaste(),
      cursorApplication: ${record}.surface.core.cursorKeysApp(), kitty: ${record}.surface.core.kittyKeyboardFlags?.() ?? 0 })`);
    assert.ok(modes.bracketed, 'Native multiline fixture needs bracketed paste');
    assert.ok((modes.kitty & ~1) === 0, 'Native fixture expected legacy or disambiguation-only cursor encoding');
    assert.equal(calls.length, 0);
    if (coreSend) {
      // Exercise stock core on a dedicated, empty test composer. Never retry or add keys.
      verifyNoDefaultEndpoint(run);
      const reply = hcCommand(['send', '--json', '--if', 'idle', pane.terminal, payload], run.env);
      assert.equal(reply.status, 0, reply.stderr || reply.stdout);
      checks.coreSendAcknowledged = true;
      checks.started = JSON.parse(reply.stdout).started;
    } else {
      const right = modes.cursorApplication ? '\x1bOC' : '\x1b[C';
      const steps = (diagnostic ? diagnosticSubmissionSteps : submissionSteps)(policy, payload, modes.bracketed);
      let burst = '';
      for (const step of steps) {
        if (step.type === 'paste') burst += step.bracketedPaste ? `\x1b[200~${step.text}\x1b[201~` : step.text;
        else if (step.type === 'key' && burst && step.key === 'right') burst += right;
        else if (step.type === 'pause') {
          assert.ok(burst);
          invoke(['pane', 'send-input', '--pane', pane.paneId, '--bytes', Buffer.from(burst).toString('base64')]);
          burst = '';
          await sleep(step.ms);
        } else if (step.type === 'guard') {
          assert.equal(calls.length, 0, 'Fixture submitted before the planned submit key');
        } else if (step.type === 'key') invoke(['pane', 'send-keys', '--pane', pane.paneId, '--keys', step.key]);
        else assert.fail(`Unexpected Codex fixture step: ${step.type}`);
      }
    }
  }
  const userInput = (call) => (call.input ?? [])
    .filter((entry) => entry.role === 'user').flatMap((entry) => typeof entry.content === 'string'
      ? [entry.content] : (entry.content ?? []).flatMap((item) => item.text ? [item.text] : []));
  const followup = 'Continue the first fixture only.';
  const isPrompt = (item) => item.startsWith('Review the fixture only.') && item.endsWith('End of native prompt fixture.');
  const findPrompt = () => calls.flatMap(userInput).find(isPrompt);
  for (const end = Date.now() + 15000; !findPrompt() && Date.now() < end;) await sleep(100);
  const submitted = findPrompt();
  assert.ok(submitted, `No native prompt in ${calls.length} fixture request(s)`);
  observed = true;
  intact = submitted === payload;
  if (lifecycle) {
    state('working');
    const coverage = codexCoverage();
    assert.equal(coverage.liveReports, 1);
    assert.equal(coverage.startup, 'manual');
    assert.equal(coverage.optionalStartup.requiresReview, true);
    assert.ok(version.endsWith(coverage.optionalStartup.testedVersion));
    assert.ok(fs.existsSync(join(appDir, 'dist', 'Plug-win32-x64', coverage.optionalStartup.script)));
    assert.equal(coverage.version, null);
    assert.equal(coverage.recoveryTest.outcome, 'shell_only');
    assert.ok(version.endsWith(coverage.recoveryTest.version));
    checks.integration = true;
    const other = invoke(['tab', 'create', '--space', pane.spaceId, '--focus']);
    const focus = address => host.cdp.waitFor('window.__plug.kernel.getActiveAddress() === ' + JSON.stringify(address),
      { label: 'focused terminal ' + address });
    await focus(other.terminal);
    release.resolve();
    await host.cdp.waitFor("!!document.querySelector('.plug-toast-action')", { label: 'Codex notification' });
    state('done');
    await focus(other.terminal);
    await host.cdp.evaluate("document.querySelector('.plug-toast-action').click()");
    await focus(pane.terminal);
    checks.notificationFocus = true;
    invoke(['tab', 'close', '--tab', other.tabId]);
    const secondPrompt = 'Review the second fixture independently.';
    const neighbor = invoke(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
      cwd: run.workDir, argv: [exe, ...transport, secondPrompt], focus: true,
      env: { CODEX_HOME: profile, PLUG_TEST_CODEX_TOKEN: 'fixture-only',
        OPENAI_BASE_URL: `http://127.0.0.1:${model.address().port}/v1` },
    }));
    await focus(neighbor.terminal);
    await host.cdp.waitFor(`window.__plug.kernel.getState().world.terminals.some(t =>
      t.address === ${JSON.stringify(neighbor.terminal)} && t.status?.app === 'codex' && t.status.state === 'done')`,
      { label: 'second Codex completion', timeoutMs: 20000 });
    assert.equal(calls.filter(call => userInput(call).includes(secondPrompt)).length, 1);
    assert.equal(codexCoverage().liveReports, 2);
    invoke(['pane', 'focus', '--pane', pane.paneId]);
    await focus(pane.terminal);
    if (managed) {
      for (const request of calls.filter(call => userInput(call).some(isPrompt) || userInput(call).includes(secondPrompt))) {
        const body = JSON.stringify(request);
        assert.ok(body.includes('Preserve fixture instructions.'));
        assert.ok(body.includes('Preserve developer instructions.'));
        assert.equal(body.split(introduction).length - 1, 1);
      }
      checks.managedGuidance = true;
    }
    if (shared) {
      const events = fs.readFileSync(join(profile, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
      assert.equal(events.length, 2);
      assert.notEqual(events[0].session, events[1].session);
      for (const event of events) {
        assert.equal(event.source, 'startup');
        assert.equal(event.terminal, origin?.terminal);
        assert.equal(event.pane, origin?.paneId);
        assert.equal(event.supplied, false);
      }
      for (const request of calls) assert.ok(!JSON.stringify(request).includes(introduction));
      checks.sharedGuidanceSkipped = true;
    }
    const original = hooks && verifyHook(pane, calls.find(call => userInput(call).some(isPrompt)));
    if (hooks) {
      const second = verifyHook(neighbor, calls.find(call => userInput(call).includes(secondPrompt)));
      assert.notEqual(original, second);
      checks.separateHookSessions = true;
    }
    if (origin) invoke(['space','close','--space', origin.spaceId]);
    const pickerCommand = await checkRecovery(pane, neighbor, open);
    if (picker) {
      const { cdp } = host;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
      invoke(['pane', 'focus', '--pane', pane.paneId]);
      await cdp.waitFor('window.__plug.kernel.getActiveAddress() === ' + JSON.stringify(pane.terminal));
      const text = value => invoke(['pane', 'send-text', '--pane', pane.paneId, '--text', value]);
      const enter = () => invoke(['pane', 'send-keys', '--pane', pane.paneId, '--keys', 'enter']);
      verifyNoDefaultEndpoint(run);
      assert.equal(pickerCommand, 'codex --no-daemon resume');
      text("if ($env:CODEX_HOME -eq '" + profile.replaceAll("'", "''") + "') { " + pickerCommand + " }");
      enter();
      const screen = record + '.surface.getState().joinedText';
      await cdp.waitFor(`${screen}.includes('Review the fixture only') && ${screen}.includes('Review the second fixture')`,
        { label: 'same-folder Codex picker', timeoutMs: 15000 });
      await cdp.screenshot(join(run.screensDir, 'picker.png'));
      text('fixture only');
      await cdp.waitFor(`${screen}.includes('Review the fixture only') && !${screen}.includes('Review the second fixture')`,
        { label: 'filtered older conversation' });
      enter();
      await cdp.waitFor(`${screen}.includes('Fixture received.') && ${screen}.includes('fixture-model')`,
        { label: 'first conversation reopened', timeoutMs: 15000 });
      text(followup);
      await sleep(250);
      enter();
      await cdp.waitFor(`(${screen}.match(/Fixture received[.]/g) || []).length >= 2`,
        { label: 'follow-up response in the original pane', timeoutMs: 15000 });
      const requests = calls.filter(request => userInput(request).includes(followup));
      assert.equal(requests.length, 1);
      assert.ok(userInput(requests[0]).includes(payload));
      assert.equal(userInput(requests[0]).at(-1), followup);
      const active = invoke(['agent', 'get', '--pane', pane.paneId]);
      assert.equal(active.terminal, pane.terminal);
      assert.equal(active.source, 'osc7501');
      assert.equal(active.harness, 'codex');
      assert.ok(!userInput(requests[0]).includes(secondPrompt));
      assert.equal(codexCoverage().liveReports, 1);
      assert.equal(invoke(['pane', 'list']).length, 2);
      if (managed) {
        const body = JSON.stringify(requests[0]);
        assert.ok(body.includes('Preserve fixture instructions.'));
        assert.ok(body.includes('Preserve developer instructions.'));
        assert.equal(body.split(introduction).length - 1, 1, 'Resume should retain the original introduction once');
        checks.managedResume = true;
      }
      checks.pickerResumed = true;
    }
    if (managed) {
      verifyHook();
      checks.managedRemoval = true;
    }
    if (hooks) {
      const resumeById = async (session, prompt) => {
        const argv = shell ? ['powershell.exe', '-NoLogo', '-NoProfile', '-Command',
          'codex.cmd --no-daemon resume $env:PLUG_TEST_SESSION $env:PLUG_TEST_FOLLOWUP']
          : [exe, '--no-daemon', 'resume', session, prompt];
        const resumed = invoke(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
          cwd: run.workDir, argv, focus: true,
          env: { CODEX_HOME: profile, PLUG_TEST_CODEX_TOKEN: 'fixture-only',
            ...(shell && { PLUG_TEST_SESSION: session, PLUG_TEST_FOLLOWUP: prompt }) },
        }));
        await host.cdp.waitFor(`window.__plug.kernel.getState().world.terminals.some(t =>
          t.address === ${JSON.stringify(resumed.terminal)} && t.status?.state === 'done')`,
          { label: 'explicit ID resume', timeoutMs: 20000 });
        const request = calls.find(call => userInput(call).includes(prompt));
        assert.ok(request && !userInput(request).includes(secondPrompt));
        verifyHook(resumed, request, session);
        return { target: resumed, history: userInput(request) };
      };
      const { target: resumed, history } = await resumeById(original, followup);
      assert.ok(history.includes(payload));
      checks.explicitResume = true;
      // SessionStart can be deferred until the first prompt, or skipped for a loaded thread.
      const send = async text => {
        invoke(['pane', 'send-text', '--pane', resumed.paneId, '--text', text]);
        await sleep(250);
        invoke(['pane', 'send-keys', '--pane', resumed.paneId, '--keys', 'enter']);
      };
      const readEvents = () => fs.readFileSync(join(profile, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
      const local = event => event.terminal === resumed.terminal && event.pane === resumed.paneId;
      const ended = () => readEvents().filter(event => local(event) && event.source === 'SessionEnd');
      const beforePrompt = [];
      const turn = async (command, prompt) => {
        await send(command);
        await sleep(1500);
        if (ends) {
          assert.equal(ended().length, 0, command + ' unexpectedly closed a loaded session');
          const current = invoke(['agent', 'get', '--pane', resumed.paneId]);
          assert.equal(current.source, 'osc7501');
          assert.equal(current.sessionId, null);
          // agent.get deliberately returns null for sessionId. Check the underlying
          // core facts independently against the next prompt's known thread.
          const facts = await host.cdp.evaluate(`(() => {
            const t = window.__plug.kernel.getState().world.terminals.find(t =>
              t.address === ${JSON.stringify(resumed.terminal)});
            return { title: t.title, status: t.status };
          })()`);
          assert.equal(facts.status?.app, 'codex');
          assert.ok(facts.title?.length, 'Expected a terminal title');
          beforePrompt.push({ ...facts, lastPrompt: readEvents().filter(local).at(-1).session });
        }
        await send(prompt);
        const matches = () => calls.filter(call => userInput(call).includes(prompt));
        for (const end = Date.now() + 12000; !matches().length && Date.now() < end;) await sleep(100);
        assert.equal(matches().length, 1, command);
        await host.cdp.waitFor(`window.__plug.kernel.getState().world.terminals.some(t =>
          t.address === ${JSON.stringify(resumed.terminal)} && t.status?.state === 'done')`,
          { label: command + ' completion', timeoutMs: 20000 });
        const [call] = matches();
        assert.equal(JSON.stringify(call).split(introduction).length - 1, turns ? 0 : 1, command);
        assert.ok(!userInput(call).includes(secondPrompt));
        return userInput(call);
      };
      const forkPrompt = 'Continue the fork only.';
      const fork = await turn('/fork', forkPrompt);
      const back = await turn('/resume ' + original, 'Back to the first fixture.');
      const fresh = await turn('/new', 'Start a clean fixture.');
      assert.deepEqual(fork.slice(-3), [payload, followup, forkPrompt]);
      assert.deepEqual(back.slice(-3), [payload, followup, 'Back to the first fixture.']);
      assert.ok(!back.includes(forkPrompt));
      assert.ok(![payload, followup, forkPrompt, 'Back to the first fixture.'].some(text => fresh.includes(text)));
      const events = readEvents();
      const changes = events.filter(event => local(event) && event.source !== 'SessionEnd');
      if (turns) {
        assert.equal(changes.length, 4);
        for (const event of changes) {
          assert.equal(event.source, 'UserPromptSubmit');
          assert.equal(event.cwd, run.workDir);
          assert.equal(event.tty, false);
          assert.equal(event.supplied, false);
        }
        assert.equal(changes[2].session, original);
        checks.switchReportedOnPrompt = true;
      } else {
        assert.deepEqual(changes.map(event => [event.source, event.supplied]), [
          ['resume', false], ['fork', false], ['startup', true],
        ]);
        checks.switchReportedBySessionStart = false;
      }
      assert.equal(changes[0].session, original);
      for (const event of changes) assert.match(event.session, /^[a-f0-9-]{36}$/);
      assert.equal(new Set(events.map(event => event.session)).size, 4);
      if (ends) {
        // A missing hook must not pass the negative checks. Exit the same process
        // and require end events for the original, fork and fresh session.
        assert.equal(ended().length, 0);
        assert.equal(beforePrompt.length, 3);
        for (const [index, facts] of beforePrompt.entries()) {
          const expected = changes[index + 1].session;
          if (titleProbe) {
            // Require a positive match so an ignored title setting cannot pass.
            assert.ok(facts.title === expected.slice(0, 29) + '...', 'Recheck session-id truncation');
          }
          assert.equal(facts.lastPrompt, changes[index].session);
          assert.notEqual(facts.lastPrompt, expected);
          const compact = value => value.toLowerCase().replaceAll('-', '');
          assert.ok(!compact(JSON.stringify(facts.status)).includes(compact(expected)), 'Recheck Codex native session reporting');
          assert.ok(!compact(facts.title).includes(compact(expected)), 'Recheck Codex terminal title reporting');
        }
        checks.prePromptSwitches = beforePrompt.length;
        checks.distinctSwitchTitles = new Set(beforePrompt.map(item => item.title)).size;
        checks.prePromptIdentity = false;
        if (titleProbe) {
          assert.equal(checks.distinctSwitchTitles, 3);
          checks.truncatedTitleIds = 3;
        }
        const ids = [...new Set(changes.map(event => event.session))].sort();
        assert.equal(ids.length, 3);
        await send('/exit');
        await host.cdp.waitFor(`!window.__plug.kernel.getState().world.terminals.some(t =>
          t.address === ${JSON.stringify(resumed.terminal)} && t.state === 'live')`,
          { label: 'Codex exited after closing loaded sessions', timeoutMs: 20000 });
        const closed = ended();
        assert.deepEqual(closed.map(event => event.session).sort(), ids);
        assert.ok(closed.every(event => event.reason === 'other' && !event.supplied));
        checks.sessionEndBeforeNextPrompt = false;
        checks.loadedSessionsEndedOnExit = closed.length;
      } else {
        invoke(['space', 'close', '--space', resumed.spaceId]);
      }
      const repeat = 'Reopen just the fork.';
      const reopened = await resumeById(changes[1].session, repeat);
      assert.deepEqual(reopened.history.slice(-4), [payload, followup, forkPrompt, repeat]);
      assert.ok(!reopened.history.includes('Back to the first fixture.'));
      assert.ok(!reopened.history.includes('Start a clean fixture.'));
      checks.forkAndSwitch = true;
      checks.explicitForkResume = true;
    }
  }
  await sleep(450);
  matchingRequests = calls.filter((request) => userInput(request).some(isPrompt) &&
    !((hooks || picker) && userInput(request).includes(followup))).length;
  assert.equal(matchingRequests, 1, 'Expected one native request for this submitted user prompt');
  if (!diagnostic) assert.ok(intact, 'Native prompt differed from the exact payload');
} finally {
  release.resolve();
  if (server && server.exitCode === null && !server.killed) {
    await new Promise(resolve => { server.once('close', resolve); server.kill(); });
  }
  await host?.close();
  if (core) stopIsolatedCore(run);
  if (socketDirectory) {
    try { fs.unlinkSync(join(socketDirectory, 'server.sock')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    fs.rmdirSync(socketDirectory);
  }
  model.closeAllConnections();
  await new Promise((resolve) => model.close(resolve));
  const report = coreSend ? 'codex-core-send-' + (template ? 'template' : shell ? 'shell' : 'direct') + (multiline ? '-multiline' : '')
    : lifecycle ? (shell ? 'codex-lifecycle-shell' : 'codex-lifecycle')
    : diagnostic ? 'codex-prompt-native-multiline-diagnostic' : multiline ? 'codex-prompt-native-multiline' : 'codex-prompt-native';
  const file = writeReport(report + (picker && managed ? '-managed-picker' : picker ? '-picker' : inherited ? '-shared-pane' : shared ? '-shared' : titleProbe ? '-title' : ends ? '-ends' : turns ? '-turns' : hooks ? '-hooks' : managed ? '-managed' : '') + '.json', {
    runId: run.runId, checks, observed, intact, multiline, diagnostic, coreSend, shell, template,
    coreSendPassed: coreSend && Boolean((template ? checks.templateLaunched : checks.coreSendAcknowledged) && observed && intact && matchingRequests === 1),
    acceptancePassed: Boolean(!coreSend && (!picker || checks.pickerResumed) && (!shared || checks.sharedGuidanceSkipped) && (!managed || checks.managedRemoval) && (!hooks || checks.forkAndSwitch) && (!lifecycle || checks.placement) && !diagnostic && observed && intact && matchingRequests === 1),
    refusedByPolicy, version, coreId: core?.manifest.coreId, fixtureRequests: calls.length, matchingRequests,
  });
  console.log(JSON.stringify({ observed, intact, version, file, checks }));
}

function codexCoverage() {
  return invoke(['integration', 'list']).find(row => row.harness === 'codex');
}

async function checkRecovery(pane, neighbor, open) {
  const id = core.manifest.coreId;
  const read = (...args) => {
    verifyNoDefaultEndpoint(run);
    const reply = hcCommand(args, run.env);
    assert.equal(reply.status, 0, 'isolated hc ' + args[0]);
    return JSON.parse(reply.stdout);
  };
  const before = read('get', pane.terminal);
  const second = read('get', neighbor.terminal);
  assert.equal(second.cwd, before.cwd);
  assert.notEqual(neighbor.terminal, pane.terminal);
  assert.notEqual(second.pid, before.pid);
  assert.equal(before.keep, true);
  assert.equal(before.cwd, run.workDir);
  await host.close();
  host = null;
  assert.equal(read('server', 'status').core.id, id);
  stopIsolatedCore(run);
  core = null;
  core = await startIsolatedCore(run);
  assert.equal(core.manifest.coreId, id);
  host = await open();
  await host.cdp.waitFor('window.__plug?.kernel?.getActiveAddress() === ' + JSON.stringify(pane.terminal),
    { label: 'original pane after core restart' });
  const after = read('get', pane.terminal);
  assert.equal(after.created_ms, before.created_ms);
  assert.equal(after.cwd, before.cwd);
  assert.ok(after.pid && before.pid !== after.pid);
  const placements = invoke(['pane', 'list']).filter(item => item.terminal === pane.terminal);
  assert.deepEqual(placements.map(p => [p.spaceId, p.tabId, p.paneId]), [[pane.spaceId, pane.tabId, pane.paneId]]);
  // This checks the observed stock Windows fallback. A resumed Codex process
  // requires a new transcript continuity check before claiming recovery.
  assert.equal(after.state, 'live');
  assert.match(after.argv[0], /(?:^|[\\/])(?:powershell|pwsh)(?:\.exe)?$/i);
  assert.equal(after.status?.app, undefined);
  assert.equal(invoke(['agent', 'list']).length, 0);
  assert.equal(codexCoverage().liveReports, 0);
  assert.equal(invoke(['pane', 'list']).length, 2);
  const other = read('get', neighbor.terminal);
  assert.equal(other.created_ms, second.created_ms);
  assert.equal(other.cwd, second.cwd);
  assert.notEqual(other.pid, second.pid);
  const { cdp } = host;
  invoke(['pane', 'focus', '--pane', neighbor.paneId]);
  const active = address => cdp.waitFor('window.__plug.kernel.getActiveAddress() === ' + JSON.stringify(address),
    { label: 'selected pane ' + address });
  await active(neighbor.terminal);
  await cdp.evaluate("window.__plug.kernel.getApi().openOverlay('settings:plugins'); true");
  const button = "document.querySelector('[data-plugin-id=session-restoration] .plug-plugin-info-button')";
  await cdp.waitFor('!!' + button, { label: 'Session Restoration plugin' });
  await cdp.evaluate(button + '.click()');
  await cdp.waitFor("document.querySelector('dialog[open] li')?.textContent.includes('Check pane')",
    { label: 'shell fallback after a Codex report', timeoutMs: 5000 });
  const checkButton = target => `document.querySelector(${JSON.stringify('dialog[open] li button[aria-label="Check pane ' + target.terminal + '"]')})`;
  const check = checkButton(pane);
  await cdp.waitFor('!!' + check + ' && !!' + checkButton(neighbor), { label: 'two separate shell warnings' });
  const command = check + "?.closest('li').querySelector('code')";
  const pickerHint = command + "?.textContent === 'codex --no-daemon resume'";
  await cdp.waitFor(pickerHint, { label: 'Codex picker at the returned shell' });
  // Only interact with the newly restored shell in this isolated core.
  const idle = read('get', pane.terminal);
  assert.equal(idle.pid, after.pid);
  assert.equal(idle.foreground?.pid, after.pid);
  assert.equal(idle.cwd, run.workDir);
  fs.writeFileSync(join(run.workDir, 'busy.cjs'), `
    const timer = setInterval(() => {
      if (require('fs').existsSync('release-busy')) clearInterval(timer);
    }, 100);
    setTimeout(() => process.exit(), 20000).unref();
  `);
  invoke(['pane', 'send-text', '--pane', pane.paneId, '--text', 'node busy.cjs']);
  invoke(['pane', 'send-keys', '--pane', pane.paneId, '--keys', 'enter']);
  await cdp.waitFor("!!document.querySelector('dialog[open]')?.textContent.includes('Another process is in the foreground')",
    { label: 'busy foreground suppresses recovery advice', timeoutMs: 10000 });
  assert.equal(await cdp.evaluate('!!' + check), false);
  assert.equal(await cdp.evaluate('!!' + checkButton(neighbor)), true);
  const busy = read('get', pane.terminal).foreground;
  assert.match(busy.name, /^node(?:\.exe)?$/i);
  assert.notEqual(busy.pid, after.pid);
  for (const width of [1280, 440]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    assert.equal(await cdp.evaluate("Array.from(document.querySelectorAll('dialog[open] li')).every(row => row.scrollWidth <= row.clientWidth)"), true);
    await cdp.screenshot(join(run.screensDir, 'busy-' + width + '.png'));
  }
  fs.writeFileSync(join(run.workDir, 'release-busy'), '');
  await cdp.waitFor(pickerHint, { label: 'picker hint restored on shell return', timeoutMs: 10000 });
  assert.equal(read('get', pane.terminal).foreground?.pid, after.pid);
  checks.busyPaneGuard = true;
  const pickerCommand = await cdp.evaluate(command + '.textContent');
  for (const width of [1280, 440]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    assert.equal(await cdp.evaluate("Array.from(document.querySelectorAll('dialog[open] li')).every(row => row.scrollWidth <= row.clientWidth)"), true);
    assert.equal(await cdp.evaluate(`getComputedStyle(${command}).userSelect`), 'all');
    await cdp.screenshot(join(run.screensDir, 'recovery-' + width + '.png'));
  }
  await active(neighbor.terminal);
  await cdp.evaluate(check + '.click()');
  await cdp.waitFor("!document.querySelector('dialog[open]') && !window.__plug.kernel.getState().overlay",
    { label: 'recovery navigation dismissed settings' });
  await active(pane.terminal);
  assert.equal(read('get', pane.terminal).pid, after.pid);
  assert.equal(codexCoverage().liveReports, 0);
  await cdp.evaluate("window.__plug.kernel.getApi().openOverlay('settings:plugins'); true");
  await cdp.waitFor('!!' + button);
  await cdp.evaluate(button + '.click()');
  await cdp.waitFor('!!' + checkButton(neighbor));
  await cdp.evaluate(checkButton(neighbor) + '.click()');
  await active(neighbor.terminal);
  assert.equal(read('get', neighbor.terminal).pid, other.pid);
  assert.equal(codexCoverage().liveReports, 0);
  checks.sameDirectory = true;
  checks.checkPaneNavigation = true;
  checks.shellWarning = true;
  checks.restartedProgram = after.argv[0];
  checks.conversationResumed = false;
  checks.placement = true;
  return pickerCommand;
}
