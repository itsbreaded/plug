import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { diagnosticSubmissionSteps, promptPolicy, submissionSteps } from '../packages/default-bundle/mods/harness-support/prompt.mjs';
import {
  appDir, Cdp, freePort, hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore, writeReport,
} from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-automation' });
run.env.CODEX_HOME = join(run.runDir, 'codex');
fs.mkdirSync(run.env.CODEX_HOME);
fs.mkdirSync(join(run.appHome, 'layouts'), { recursive: true });
fs.writeFileSync(join(run.appHome, 'layouts', 'no-activity.js'),
  "export default api => () => api.React.createElement('main', { id: 'no-activity' }, 'Layout without agent panels')");
const gitLocation = spawnSync('git', ['--exec-path'], { encoding: 'utf8', windowsHide: true }).stdout?.trim();
const gitBin = gitLocation ? resolve(gitLocation, '..', '..', '..', 'bin') : null;
if (gitBin && fs.existsSync(join(gitBin, 'sh.exe'))) {
  const pathKey = Object.keys(run.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  run.env[pathKey] = `${gitBin};${run.env[pathKey] ?? ''}`;
}
const dist = join(appDir, 'dist', 'Plug-win32-x64');
const executable = join(dist, 'bin', 'plug.exe');
const exercised = new Map();
function recordOutcome(args, outcome) {
  const firstFlag = args.findIndex(arg => arg.startsWith('--'));
  const words = firstFlag < 0 ? args : args.slice(0, firstFlag);
  const method = words[0] === 'api' && words[1] === 'call' ? words[2] : words.join('.').replaceAll('-', '_');
  if (!exercised.has(method)) exercised.set(method, new Set());
  exercised.get(method).add(outcome);
}
const cli = (args, { appHome = run.appHome, ...options } = {}) => {
  const child = spawnSync(executable, ['--app-home', appHome, '--json', ...args], {
    encoding: 'utf8', timeout: 20000, windowsHide: true, env: run.env, ...options,
  });
  if (child.error) throw child.error;
  assert.equal(child.stderr, '');
  const reply = JSON.parse(child.stdout);
  recordOutcome(args, reply.error?.code ?? 'ok');
  return { status: child.status, ...reply };
};
const call = (args, options) => {
  const reply = cli(args, options);
  assert.equal(reply.status, 0, JSON.stringify(reply));
  return reply.result;
};
const startCli = (args) => {
  const child = spawn(executable, ['--app-home', run.appHome, '--json', ...args], {
    env: run.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const output = createInterface({ input: child.stdout });
  output.once('line', line => {
    const reply = JSON.parse(line);
    recordOutcome(args, reply.error?.code ?? 'ok');
  });
  return { child, lines: output[Symbol.asyncIterator]() };
};
const fixtureIds = ['delay', 'faulty', 'hello'];
async function observeProvider(change, expected) {
  const watcher = startCli(['events', 'subscribe', '--family', 'provider']);
  const deadline = setTimeout(() => watcher.child.kill(), 15000);
  try {
    const initial = JSON.parse((await watcher.lines.next()).value);
    assert.equal(initial.event, 'session.snapshot');
    let seq = initial.seq;
    change();
    for await (const line of watcher.lines) {
      const event = JSON.parse(line);
      assert.ok(event.seq > seq);
      seq = event.seq;
      assert.equal(event.event, 'provider.changed');
      if (event.data.source === 'catalog' || event.data.owner !== 'hello-fixture') continue;
      assert.equal(event.data.source, 'runtime');
      const ids = expected.shift();
      assert.equal(event.data.available, ids.length > 0);
      assert.deepEqual(event.data.commands, ids);
      if (!expected.length) return;
    }
    assert.fail('Missing runtime provider event');
  } finally {
    clearTimeout(deadline);
    watcher.child.kill();
  }
}

async function observePane(family, paneId, change, matches) {
  const watcher = startCli(['events', 'subscribe', '--family', family, '--machine', 'local', '--pane', paneId]);
  const deadline = setTimeout(() => watcher.child.kill(), 15000);
  try {
    const initial = JSON.parse((await watcher.lines.next()).value);
    assert.equal(initial.event, 'session.snapshot');
    change(initial.data);
    for await (const line of watcher.lines) {
      const event = JSON.parse(line);
      assert.ok(event.seq > initial.seq);
      assert.equal(event.data.machine, null);
      assert.equal(event.data.paneId, paneId);
      if (matches(event)) return;
    }
    assert.fail('Missing ' + family + ' change for ' + paneId);
  } finally {
    clearTimeout(deadline);
    watcher.child.kill();
  }
}

const wait = async (fn, description) => {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${description}`);
};

async function checkNotifications(page) {
  const show = (...args) => call(['notification', 'show', '--title', '  Build\t complete  ', ...args]);
  assert.equal(cli(['notification', 'show', '--title', '   ']).status, 2);
  assert.equal(cli(['notification', 'show', '--title', 'test', '--position', 'middle']).status, 2);
  await page.waitFor('Array.isArray(window.shownNotes)');
  const toast = "document.querySelector('.plug-toast')";
  await page.waitFor('!' + toast);
  try {
    for (const [index, position] of ['top-left', 'bottom-right', 'bottom-left', 'top-right'].entries()) {
      const width = index % 2 ? 440 : 1280;
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
      const started = Date.now();
      const body = 'Long ' + 'x'.repeat(250);
      const args = index === 1 ? [] : ['--position', position, '--sound', index ? 'request' : 'done'];
      assert.deepEqual(show(...args, '--body', body), { shown: true, reason: 'shown' });
      await page.waitFor(toast + "?.innerText.includes('Build complete')");
      assert.deepEqual(show(), { shown: false, reason: 'busy' });
      const box = await page.evaluate(`(async () => {
        const toast = document.querySelector('.plug-toast');
        await Promise.all(toast.getAnimations().map(animation => animation.finished));
        const {left,top,right,bottom} = toast.getBoundingClientRect();
        return [Math.round(left), Math.round(top), Math.round(innerWidth-right), Math.round(innerHeight-bottom),
          toast.querySelector('span').textContent.length, toast.scrollWidth<=toast.clientWidth];
      })()`);
      assert.equal(box[position.endsWith('left') ? 0 : 2], 14, position);
      assert.equal(box[position.startsWith('top') ? 1 : 3], 42, position);
      assert.deepEqual(box.slice(4), [240, true]);
      await page.screenshot(join(run.screensDir, 'toast-' + position + '.png'));
      await page.evaluate("document.querySelector('.plug-toast-close').click()");
      await page.waitFor('!' + toast);
      if (!index) assert.deepEqual(show(), { shown: false, reason: 'rate_limited' });
      assert.equal(await page.evaluate('window.shownNotes.length'), index + 1);
      await sleep(Math.max(0, 1200 - (Date.now() - started)));
    }
  } finally {
    await page.send('Emulation.clearDeviceMetricsOverride');
  }
}

async function checkNoticeProviders(page) {
  const notes = ['release-notes', 'dismiss', '--version', '1.2.3'];
  const announcement = ['product-announcement', 'dismiss', '--version', '1.2.3', '--id', 'onboarding'];
  const available = () => call(['api', 'schema', '--live']).methods;
  assert.equal(available()['release_notes.dismiss'].available, false);
  assert.equal(cli(notes).status, 5);
  assert.equal(cli(announcement.slice(0, -2)).status, 2);
  const add = owner => {
    const dir = join(run.appHome, 'mods', owner);
    fs.mkdirSync(dir);
    fs.writeFileSync(join(dir, 'mod.json'), JSON.stringify({ title: 'Updates' }));
    fs.writeFileSync(join(dir, 'main.js'), `
      const seen = new Set();
      function command(method, stale) {
        return {
          title:method, automation:{method,description:method,target:null,effects:['local'],
            input:{type:'object'},output:{type:'object'}},
          run({views,args}) {
            if(seen.has(method) || args.version !== '1.2.3' ||
              (method==='product_announcement.dismiss' && args.id!=='onboarding')) return {error:stale};
            seen.add(method);
            views.closeOverlay();
            return {dismissed:true};
          }
        };
      }
      export default {
        panels:{updates:{slot:'workspace.overlay',render(){
          return !seen.has('release_notes.dismiss') ? 'Release notes 1.2.3' :
            !seen.has('product_announcement.dismiss') ? 'Onboarding announcement' : 'All seen';
        }}},
        commands:{notes:command('release_notes.dismiss','stale_release_notes'),
          announcement:command('product_announcement.dismiss','stale_announcement')}
      };`);
  };
  const owner = 'notice-fixture';
  add(owner);
  await wait(() => available()['release_notes.dismiss'].available, 'notice provider');
  add('other-notice');
  await wait(() => call(['command', 'list']).filter(x => x.method === 'release_notes.dismiss').length === 2,
    'competing providers');
  assert.equal(available()['release_notes.dismiss'].available, false);
  assert.equal(cli(notes).error.code, 'unavailable');
  call(['plugin', 'disable', '--owner', 'other-notice']);
  const open = async text => {
    call(['plugin', 'pane', 'open', '--owner', owner, '--contribution', 'updates']);
    await page.waitFor('document.body.innerText.includes(' + JSON.stringify(text) + ')', { label: text });
  };
  for (const [args, text, code] of [[notes, 'Release notes 1.2.3', 'stale_release_notes'],
    [announcement, 'Onboarding announcement', 'stale_announcement']]) {
    await open(text);
    const stale = cli(args.map(x => x === '1.2.3' ? '1.2.2' : x));
    assert.equal(stale.status, 4);
    assert.equal(stale.error.code, code);
    if (args === announcement) assert.equal(cli([...args.slice(0, -1), 'other']).error.code, code);
    assert.ok(await page.evaluate('document.body.innerText.includes(' + JSON.stringify(text) + ')'));
    for (const width of [1240, 540]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
      await sleep(150);
      await page.screenshot(join(appDir, 'results', 'automation-' + args[0] + '-' + width + '.png'));
    }
    await page.send('Emulation.clearDeviceMetricsOverride');
    assert.deepEqual(call(args), { dismissed: true });
    await page.waitFor('!document.body.innerText.includes(' + JSON.stringify(text) + ')', { label: 'dismiss ' + text });
    assert.equal(cli(args).error.code, code);
  }
  await open('All seen');
  call(['plugin', 'disable', '--owner', owner]);
  assert.equal(cli(announcement).status, 5);
}

async function protocolCheck(discovery, gaps) {
  const socket = net.createConnection(discovery.endpoint);
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  const line = (id, method, params, v = 1) => JSON.stringify({ v, id, method, params }) + '\n';
  try {
    const hello = line('h', 'hello', { instance: discovery.instance, major: 1 });
    socket.write(hello.slice(0, 15));
    await sleep(25);
    socket.write(hello.slice(15) + line('p', 'ping', {}));
    assert.equal(JSON.parse((await lines.next()).value).id, 'h');
    assert.equal(JSON.parse((await lines.next()).value).result.instance, discovery.instance);
    for (const [method, error] of gaps) {
      socket.write(line('gap', method, {}));
      assert.deepEqual(JSON.parse((await lines.next()).value).error, error, method);
    }
    socket.write(line('invalid', 'space.create', { unexpected: true }));
    assert.equal(JSON.parse((await lines.next()).value).error.code, 'invalid_params');
    socket.write(Buffer.alloc(1024 * 1024, 120));
    assert.equal(JSON.parse((await lines.next()).value).error.code, 'invalid_params');
  } finally { socket.destroy(); }
  for (const [instance, version] of [['00000000-0000-0000-0000-000000000000', 1], [discovery.instance, 2]]) {
    const bad = net.createConnection(discovery.endpoint);
    try {
      const badLines = createInterface({ input: bad })[Symbol.asyncIterator]();
      bad.write(line('h', 'hello', { instance, major: version }, version));
      assert.equal(JSON.parse((await badLines.next()).value).error.code, 'protocol_mismatch');
    } finally { bad.destroy(); }
  }
}

async function pipeBackpressureCheck(endpoint, pipeTool) {
  const child = spawn(join(dist, 'Plug.exe'), [pipeTool, 'listen', endpoint], {
    env: { ...run.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const sockets = [];
  const timeout = setTimeout(() => {
    for (const socket of sockets) socket.destroy();
    child.kill();
  }, 10000);
  const connect = async () => {
    const socket = net.createConnection(endpoint);
    // Keep the reader paused until after the other client has received its reply.
    socket.pause();
    sockets.push(socket);
    const line = (await lines.next()).value;
    assert.match(line, /^open \d+$/);
    return { socket, id: line.split(' ')[1] };
  };
  const sendAndClose = (id, bytes) => {
    child.stdin.write(`${id} ${bytes.toString('base64')}\n${id} \n`);
  };
  const receive = async (socket) => {
    const chunks = [];
    for await (const chunk of socket) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  try {
    assert.equal((await lines.next()).value, 'ready');
    const slow = await connect();
    const large = randomBytes(512 * 1024);
    sendAndClose(slow.id, large);
    const fast = await connect();
    sendAndClose(fast.id, Buffer.from('second client'));
    assert.equal((await receive(fast.socket)).toString(), 'second client');
    assert.deepEqual(await receive(slow.socket), large);
  } finally {
    clearTimeout(timeout);
    for (const socket of sockets) socket.destroy();
    child.stdin.end();
  }
}

let core;
let remoteRun;
let remoteCore;
let app;
let browser;
let page;
const checks = {};
try {
  assert.ok(fs.existsSync(executable), 'Build the portable app first');
  assert.equal(cli(['ping']).status, 3);
  const standaloneEnv = Object.fromEntries(Object.entries(run.env)
    .filter(([key]) => !['PATH', 'NODE_OPTIONS', 'DOTNET_ROOT'].includes(key.toUpperCase())));
  standaloneEnv.Path = join(process.env.SystemRoot, 'System32');
  standaloneEnv.NODE_OPTIONS = '--require=plug-test-missing-preload';
  standaloneEnv.DOTNET_ROOT = join(run.workDir, 'no-dotnet');
  const offline = call(['api', 'schema'], { env: standaloneEnv });
  assert.equal(offline.version, 1);
  assert.equal(Object.keys(offline.parity).length, 102);
  assert.equal(offline.parity['tab.move'].owner, 'tab.move');
  assert.equal(offline.parity['pane.process_info'].owner, 'pane.process_info');
  assert.equal(offline.parity['pane.input.set'].owner, 'pane.input.set');
  for (const op of ['install', 'uninstall']) {
    assert.equal(offline.methods['integration.' + op], undefined);
  }
  assert.deepEqual(offline.parity, JSON.parse(fs.readFileSync(join(dist, 'resources', 'app', 'out', 'automation', 'parity.json'), 'utf8')));
  const gaps = new Map();
  for (const [operation, row] of Object.entries(offline.parity)) {
    if (!row.unavailable) continue;
    const { message, reason } = row.unavailable;
    assert.match(reason, /^[a-z_]+$/);
    for (const method of new Set([operation, operation.replace(/^workspace\./, 'space.')])) {
      assert.equal(Object.hasOwn(offline.methods, method), false);
      const result = cli(['api', 'call', method]);
      assert.equal(result.status, 5, method);
      assert.deepEqual(result.error, { code: 'unavailable', message, details: { operation, reason }, retryable: false });
      gaps.set(method, result.error);
    }
  }
  assert.equal(offline.methods['space.report_metadata'].effect, 'local');
  assert.equal(offline.methods['pane.report_metadata'].effect, 'local');
  assert.equal(cli(['pane', 'report-metadtaa']).status, 2);
  assert.deepEqual(call(['capabilities']).parity, offline.parity);
  assert.equal(call(['doctor']).connected, false);
  assert.equal(call(['mod', 'guide']).live, false);
  assert.equal(call(['mod', 'repair']).live, false);
  checks.offlineAndMissingInstance = true;
  core = await startIsolatedCore(run);
  for (const id of ['link-z', 'link-a']) {
    const directory = join(run.appHome, 'mods', id);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(join(directory, 'mod.json'), JSON.stringify({ id }));
    fs.writeFileSync(join(directory, 'main.js'), `export default {
      start(ctx) {
        if ('${id}' !== 'link-a') return;
        window.openFixtureWindow = () => {
          window.fixtureWindow = ctx.openWindow({ title: 'Automation fixture' });
        };
        window.shownNotes = [];
        return ctx.notifications.subscribe(note => {
          if (note.source === 'automation') window.shownNotes.push(note);
        });
      },
      linkHandlers: [
        { id:'exact', pattern:/^https:[/][/]ex[.]test[/]/, command:'follow' },
        { id:'fallback', pattern:/https:/, command:'follow' }
      ],
      commands: { follow: {
        title:'Follow', automation:{description:'Fixture handler',target:'pane',effects:[],input:{type:'object'},output:{type:'null'}},
        run({args, placement}) {
          (window.linkCalls ??= []).push({ owner:'${id}', ...args, pane:placement.paneId, address:placement.address });
          return null;
        }
      } }
    }`);
  }
  const editor = join(run.workDir, 'test editor.cjs');
  const capture = join(run.workDir, 'editor.json');
  fs.writeFileSync(editor, `const fs = require('node:fs');
    const [output, path] = process.argv.slice(2);
    fs.writeFileSync(output + '.tmp', JSON.stringify({path, text:fs.readFileSync(path, 'utf8')}));
    fs.renameSync(output + '.tmp', output);`);
  const visual = [process.execPath, editor, capture].map(arg => '"' + arg + '"').join(' ');
  const port = await freePort();
  app = spawn(join(dist, 'Plug.exe'), [
    `--app-home=${run.appHome}`, `--window-state=${join(run.runDir, 'window.json')}`, `--remote-debugging-port=${port}`,
  ], { env: { ...run.env, PLUG_BACKGROUND_TEST: '1', VISUAL: visual, EDITOR: 'missing-editor' }, cwd: dist, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  app.stderr.pipe(fs.createWriteStream(join(run.runDir, 'automation-electron.log')));
  const file = join(run.appHome, 'automation-v1.json');
  const info = await wait(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')), 'owner-only discovery');
  assert.equal(info.pid, app.pid);
  assert.notEqual(info.endpoint, core.manifest.socketPath);
  assert.equal(core.manifest.appHome, run.appHome);
  assert.equal(core.manifest.session, run.session);
  const pipeTool = join(dist, 'resources', 'app', 'out', 'automation', 'pipe.cjs');
  const runPipeTool = (operation, target) => spawnSync(join(dist, 'Plug.exe'), [pipeTool, operation, target], {
    env: { ...run.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', windowsHide: true, timeout: 10000,
  });
  for (const [operation, target] of [['audit-file', file], ['audit-pipe', info.endpoint]]) {
    const audit = runPipeTool(operation, target);
    assert.equal(audit.status, 0, audit.stderr);
  }
  const duplicate = runPipeTool('listen', info.endpoint);
  assert.equal(duplicate.status, 1, duplicate.stderr);
  assert.match(duplicate.stderr, /CreateNamedPipe failed \(Win32 5\)/);
  assert.equal(duplicate.stdout, '');
  checks.duplicatePipeListenerRejected = true;
  await pipeBackpressureCheck(`${info.endpoint}-backpressure`, pipeTool);
  checks.largePipeReplyDoesNotStallOtherClients = true;
  await wait(() => call(['ping']).connected, 'core connection');
  checks.endpointIsolation = true;
  checks.ownerAclInPackagedEndpoint = true;
  assert.deepEqual(call(['api', 'schema', '--live']).parity, offline.parity);
  await protocolCheck(info, gaps);
  checks.capabilityGaps = gaps.size;
  assert.equal(call(['space', 'list']).length, 0);
  checks.framingAndRejection = true;
  const pageUrl = await wait(async () => {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      return targets.find((target) => target.type === 'page')?.webSocketDebuggerUrl;
    } catch { return null; }
  }, 'isolated renderer debugger');
  page = new Cdp(pageUrl);
  await page.connect();
  assert.equal(call(['doctor']).connected, true);
  assert.equal(call(['mod', 'guide']).live, true);
  assert.deepEqual(call(['mod', 'repair']).preserved, []);
  assert.deepEqual(call(['window', 'list']), []);
  await page.waitFor('!!window.openFixtureWindow');
  await page.evaluate('window.openFixtureWindow()');
  const owned = await wait(() => call(['window', 'list']).find(row => row.title === 'Automation fixture'), 'owned window');
  const windowId = ['--window-id', String(owned.id)];
  assert.equal(call(['window', 'focus', ...windowId]).windowId, owned.id);
  assert.equal(call(['window', 'close', ...windowId]).windowId, owned.id);
  await page.waitFor('window.fixtureWindow.closed');
  assert.deepEqual(call(['window', 'list']), []);
  for (const action of ['focus', 'close']) {
    assert.equal(cli(['window', action, ...windowId]).error.code, 'target_gone');
  }
  checks.ownedWindowLifecycle = true;
  await checkNotifications(page);
  checks.automationToastPlacementAndAdmission = true;
  const manifests = call(['server', 'agent-manifests']).manifests;
  assert.equal(manifests.length, 22);
  assert.equal(manifests.reduce((n, entry) => n + entry.rules, 0), 144);
  assert.deepEqual(call(['server', 'reload-agent-manifests']).manifests, manifests);
  // Controlled direct executable and screen. Never write to a real Codex session.
  const screenExe = join(run.workDir, 'codex.exe');
  fs.copyFileSync(process.execPath, screenExe, fs.constants.COPYFILE_EXCL);
  const screenPane = call(['space', 'create', '--cwd', run.workDir, '--focus', '--', screenExe, '-e',
    `process.stdin.setRawMode(true);
    process.stdin.on('data', d => {
      if (d.toString() === 'b') console.log('press enter to confirm or esc to cancel');
      if (d.toString() === 'r') process.stdout.write(String.fromCharCode(27)+']7501;state=idle:app=codex'+String.fromCharCode(7));
    });
    console.log('Working (12s)')`]);
  const screenTarget = ['--pane', screenPane.paneId];
  const screenMark = (state, estimated) => page.waitFor(`(() => {
    const rows = document.querySelectorAll('.plug-agent-family > .plug-agent-row');
    return rows.length === 1 && !!rows[0].querySelector('.plug-agent-mark.${state}')
      && rows[0].title.includes('estimated from the terminal screen') === ${estimated};
  })()`, { label: state + ' agent, estimated=' + estimated });
  call(['pane', 'wait-for-output', ...screenTarget, '--match', 'Working (12s)']);
  const screenEntry = () => call(['agent', 'list']).find(row => row.paneId === screenPane.paneId);
  const inferred = await wait(screenEntry, 'direct Codex screen detection');
  assert.equal(inferred.source, 'screen');
  assert.equal(inferred.fresh, false);
  assert.equal(inferred.sessionId, null);
  assert.equal(inferred.state, 'working');
  // Core publishes the direct executable before its first foreground sample.
  // Avoid crossing that identity transition during unrelated manifest checks.
  const leader = await wait(() => {
    const row = screenEntry();
    return row?.foregroundPid != null && row;
  }, 'initial foreground sample for direct Codex fixture');
  assert.equal(leader.pid, inferred.pid);
  assert.equal(leader.foregroundPid, inferred.pid);
  assert.equal(leader.terminalCreatedMs, inferred.terminalCreatedMs);
  const directory = join(run.appHome, 'agent-detection');
  fs.mkdirSync(directory);
  const override = join(directory, 'codex.toml');
  const reload = () => call(['server', 'reload-agent-manifests']).manifests;
  const codex = rows => rows.find(entry => entry.agent === 'codex');
  assert.equal(codex(manifests).warning, undefined);
  const rules = 'id = "codex"\nversion = "2026.12.19.1"\n[[rules]]\nid = "custom"\nstate = "working"\nregex = ["(?i:working) [(][0-9&&[^0]]+s[)]"]\n';
  fs.writeFileSync(override, rules);
  const custom = reload();
  assert.equal(codex(custom).sourceKind, 'override');
  assert.equal(codex(custom).activeVersion, '2026.12.19.1');
  assert.deepEqual(custom.filter(row => row.agent !== 'codex'), manifests.filter(row => row.agent !== 'codex'));
  assert.equal(call(['agent', 'explain', ...screenTarget]).matchedRule, 'custom');
  fs.writeFileSync(override, rules.replace('(?i:working)', '(?=Working)Working'));
  const fallback = codex(reload());
  assert.equal(fallback.sourceKind, 'bundled');
  assert.match(fallback.warning, /codex/);
  assert.equal(call(['agent', 'explain', ...screenTarget]).matchedRule, inferred.matchedRule);
  fs.unlinkSync(override);
  assert.deepEqual(reload(), manifests);
  checks.manifestOverrides = true;
  const remoteRules = 'min_engine_version = 3\n' + rules.replace('2026.12.19.1', '9999.1').replace('"custom"', '"updated"');
  await page.evaluate(`window.plug.setPluginData('harness-support', {version:1, entries:{codex:${JSON.stringify(remoteRules)}}}, 'agent-detection')`);
  assert.equal(codex(reload()).sourceKind, 'remote');
  assert.equal(call(['agent', 'explain', ...screenTarget]).matchedRule, 'updated');
  fs.writeFileSync(override, rules);
  assert.equal(codex(reload()).sourceKind, 'override');
  fs.unlinkSync(override);
  assert.equal(codex(reload()).sourceKind, 'remote');
  await page.evaluate("window.plug.setPluginData('harness-support', {version:1, entries:{}}, 'agent-detection')");
  assert.deepEqual(reload(), manifests);
  checks.manifestUpdates = true;
  await screenMark('working', true);
  const background = call(['space', 'create', '--cwd', run.workDir, '--focus']);
  await wait(() => call(['pane', 'current', '--focused']).paneId === background.paneId, 'switch away from agent');
  assert.equal(call(['agent', 'explain', ...screenTarget]).matchedRule, 'screen_working_fallback');
  assert.match(call(['agent', 'read', ...screenTarget]).text, /Working \(12s\)/);
  assert.equal(call(['pane', 'current', '--focused']).paneId, background.paneId);
  assert.equal(call(['agent', 'focus', ...screenTarget]).focused, true);
  await wait(() => call(['pane', 'current', '--focused']).paneId === screenPane.paneId, 'focus detected agent');
  const visibleMatch = call(['pane', 'wait-for-output', ...screenTarget, '--source', 'visible', '--match', 'Working (12s)']);
  assert.equal(visibleMatch.source, 'visible');
  assert.ok(visibleMatch.excerpt.includes('Working (12s)'));
  checks.visibleOutputWait = true;
  assert.match(call(['agent', 'read', ...screenTarget, '--source', 'visible']).text, /Working \(12s\)/);
  call(['pane', 'focus', '--pane', background.paneId]);
  await wait(() => call(['pane', 'current', '--focused']).paneId === background.paneId, 'return to background');
  assert.equal(cli(['agent', 'wait', ...screenTarget, '--until', 'working']).error.code, 'unavailable');
  assert.equal(cli(['agent', 'rename', ...screenTarget, '--name', 'unsafe']).error.code, 'unavailable');
  const settingsFile = join(run.appHome, 'settings.json');
  const selectLayout = layout => assert.equal(call(['ui', 'layout', 'set', '--name', layout]).id, layout);
  selectLayout('no-activity');
  await page.waitFor("!!document.querySelector('#no-activity') && !document.querySelector('.plug-agent-row')",
    { label: 'no activity panel' });
  await sleep(1200);
  call(['pane', 'send-text', ...screenTarget, '--text', 'b']);
  await wait(() => screenEntry()?.state === 'blocked', 'live blocker');
  assert.equal(call(['agent', 'get', ...screenTarget]).matchedRule, 'live_strong_blocker');
  const attention = "Array.from(document.querySelectorAll('.plug-toast-action')).filter(el => el.textContent.includes('Codex needs attention'))";
  await page.waitFor(attention + '.length === 1', { label: 'background blocker without a panel', timeoutMs: 5000 });
  checks.layoutIndependentAttention = true;
  selectLayout('default');
  await screenMark('blocked', true);
  for (const width of [1240, 730]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    await screenMark('blocked', true);
    await page.screenshot(join(appDir, 'results', 'automation-estimate-' + width + '.png'));
  }
  await page.send('Emulation.clearDeviceMetricsOverride');
  await page.evaluate(attention + '[0].click()');
  await wait(() => call(['pane', 'current', '--focused']).paneId === screenPane.paneId, 'notification focuses blocked agent');
  await screenMark('blocked', true);
  call(['space', 'focus', '--space', background.spaceId]);
  call(['plugin', 'disable', '--owner', 'harness-support']);
  // The Idle section starts folded. Expand it to inspect the fallback row.
  const idleHead = "document.querySelector('.plug-agent-section-head.idle')";
  await page.waitFor('!!' + idleHead, { label: 'inactive provider clears estimate' });
  await page.evaluate(idleHead + '.click()');
  await screenMark('idle', false);
  call(['plugin', 'enable', '--owner', 'harness-support']);
  await screenMark('blocked', true);
  await sleep(1150);
  assert.equal(await page.evaluate(attention + '.length'), 0, 'no repeated alert after remount');
  call(['pane', 'send-text', ...screenTarget, '--text', 'r']);
  await wait(() => screenEntry()?.source === 'osc7501', 'native report wins over blocker');
  assert.equal(screenEntry().state, 'idle');
  await screenMark('idle', false);
  await page.evaluate(idleHead + '.click()');
  call(['space', 'close', '--space', background.spaceId]);
  call(['space', 'close', '--space', screenPane.spaceId]);
  assert.equal(screenEntry(), undefined);
  await page.waitFor("!document.querySelector('.plug-agent-section')", { label: 'closed screen agent removed' });
  checks.screenAgentActivity = true;
  checks.agentManifests = true;

  // The same PowerShell terminal outlives several foreground programs. Leave
  // blocker text visible when they exit to catch stale screen-only matches.
  fs.writeFileSync(join(run.workDir, 'codex.js'), `
    console.log("press enter to confirm or esc to cancel");
    setInterval(() => { if (require('fs').existsSync(process.argv[2])) process.exit(); }, 100);
  `);
  fs.writeFileSync(join(run.workDir, 'codex.cmd'), '@"' + process.execPath + '" codex.js %1\r\n');
  const shellPane = call(['space', 'create', '--cwd', run.workDir, '--focus', '--',
    'powershell.exe', '-NoLogo', '-NoProfile', '-NoExit']);
  const shellTarget = ['--pane', shellPane.paneId];
  const shellAgent = () => call(['agent', 'list']).find(row => row.paneId === shellPane.paneId);
  call(['pane', 'wait-for-output', ...shellTarget, '--match', 'PS ']);
  // A real package path with no manifest should start idle despite stale Codex text.
  const ompDir = join(run.workDir, 'node_modules', '@oh-my-pi', 'pi-coding-agent', 'dist');
  fs.mkdirSync(ompDir, { recursive: true });
  fs.copyFileSync(join(run.workDir, 'codex.js'), join(ompDir, 'cli.js'));
  for (const [entry, program, harness, state] of [
    ['.\\codex.cmd', 'cmd.exe', 'codex', 'blocked'],
    ['node codex.js', 'node.exe', 'codex', 'blocked'],
    ['node node_modules/@oh-my-pi/pi-coding-agent/dist/cli.js', 'node.exe', 'omp', 'idle'],
  ]) {
    const marker = 'finish-' + program + '-' + harness;
    call(['pane', 'send-text', ...shellTarget, '--text', entry + ' ' + marker]);
    call(['pane', 'send-keys', ...shellTarget, '--keys', 'enter']);
    const found = await wait(() => {
      const row = shellAgent();
      return row?.state === state && row;
    }, 'foreground ' + program);
    const info = call(['pane', 'process-info', ...shellTarget]);
    assert.equal(info.foreground.name.toLowerCase(), program);
    assert.equal(found.foregroundPid, info.foreground.pid);
    assert.notEqual(found.foregroundPid, info.pid);
    assert.equal(found.harness, harness);
    assert.equal(found.source, 'screen');
    assert.equal(call(['agent', 'explain', ...shellTarget]).foregroundPid, found.foregroundPid);
    if (state === 'idle') {
      assert.equal(found.fallbackReason, 'default_known_agent_idle_fallback');
      await page.waitFor('!!' + idleHead, { label: 'idle package launcher' });
      await page.evaluate("if (" + idleHead + ".getAttribute('aria-expanded') === 'false') " + idleHead + ".click()");
    }
    await screenMark(state, true);
    if (program === 'cmd.exe') {
      for (const width of [1240, 730]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
        await sleep(200);
        await page.screenshot(join(appDir, 'results', 'automation-foreground-' + width + '.png'));
      }
      await page.send('Emulation.clearDeviceMetricsOverride');
    }
    fs.writeFileSync(join(run.workDir, marker), '');
    await wait(() => !shellAgent(), 'foreground returned to shell');
    await page.waitFor("!document.querySelector('.plug-agent-section')", { label: 'shell has no agent row' });
    await wait(() => call(['pane', 'process-info', ...shellTarget]).foreground?.pid === info.pid, 'shell foreground report');
    assert.equal(cli(['agent', 'get', ...shellTarget]).error.code, 'unavailable');
    assert.match(call(['pane', 'read', ...shellTarget]).text, /press enter to confirm/);
  }
  call(['space', 'close', '--space', shellPane.spaceId]);
  checks.foregroundAgents = true;

  const unicode = join(run.workDir, 'space café');
  fs.mkdirSync(unicode);
  const space = call(['space', 'create', '--machine', 'local', '--cwd', unicode, '--name', 'Demo']);
  const powershell = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$reply = & $env:PLUG_TEST_CLI --app-home $env:PLUG_TEST_APP_HOME --json space list | ConvertFrom-Json; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $reply.result[0].spaceId'],
  { env: { ...run.env, PLUG_TEST_CLI: executable, PLUG_TEST_APP_HOME: run.appHome }, cwd: run.workDir, windowsHide: true, encoding: 'utf8', timeout: 10000 });
  assert.equal(powershell.status, 0, powershell.stderr);
  assert.equal(powershell.stdout.trim(), space.spaceId);
  checks.powerShellRedirectedJson = true;
  const metadata = ['space', 'report-metadata', '--space', space.spaceId, '--machine', 'local', '--source', 'ci'];
  const readSpace = () => call(['space', 'get', '--space', space.spaceId]);
  const originalSpace = readSpace();
  const sharedBefore = call(['session', 'snapshot']).docs;
  call([...metadata, '--token', 'branch=main', '--seq', '2']);
  call([...metadata, '--token', 'branch=stale', '--seq', '1']);
  assert.deepEqual(readSpace().tokens, { branch: 'main' });
  const updates = startCli(['events', 'subscribe', '--family', 'space.metadata_updated', '--space', space.spaceId]);
  const stopUpdates = setTimeout(() => updates.child.kill(), 10000);
  try {
    const initial = JSON.parse((await updates.lines.next()).value);
    assert.deepEqual(initial.data.spaces.find(row => row.spaceId === space.spaceId).tokens, { branch: 'main' });
    call([...metadata, '--token', 'build=green', '--seq', '3', '--ttl-ms', '200']);
    const added = JSON.parse((await updates.lines.next()).value);
    const expired = JSON.parse((await updates.lines.next()).value);
    assert.equal(added.event, 'space.metadata_updated');
    assert.ok(initial.seq < added.seq && added.seq < expired.seq);
    assert.deepEqual(added.data.tokens, { branch: 'main', build: 'green' });
    assert.deepEqual(expired.data.tokens, { branch: 'main' });
  } finally {
    clearTimeout(stopUpdates);
    updates.child.kill();
  }
  assert.deepEqual(call(['space', 'list']).find(row => row.spaceId === space.spaceId).tokens, { branch: 'main' });
  call([...metadata, '--clear-token', 'branch']);
  assert.deepEqual(readSpace(), originalSpace);
  assert.deepEqual(call(['session', 'snapshot']).docs, sharedBefore);
  checks.spaceMetadata = true;
  assert.equal(call(['space', 'get', '--space', space.spaceId]).cwd, unicode);
  call(['space', 'rename', '--space', space.spaceId, '--name', 'Automation Demo']);
  assert.equal(call(['space', 'get', '--space', space.spaceId]).name, 'Automation Demo');
  assert.equal(call(['space', 'focus', '--space', space.spaceId]).focused, true);
  call(['tab', 'rename', '--tab', space.tabId, '--name', 'Automation Tab']);
  assert.equal(call(['tab', 'get', '--tab', space.tabId]).name, 'Automation Tab');
  assert.equal(call(['tab', 'focus', '--tab', space.tabId]).focused, true);
  const test = call(['pane', 'split', '--pane', space.paneId, '--direction', 'right', '--ratio', '0.65', '--',
    process.execPath, '-e', 'for(let i=0;i<310;i++) console.log(i);console.log(JSON.stringify(process.argv.slice(1)));process.stdin.setRawMode(true);process.stdin.once("data",()=>{console.log("wrapped:"+"x".repeat(350));console.log("https://ex.test/x")});process.stdin.resume()', 'a b', 'a"b', '']);
  assert.equal(test.focused, false);
  const output = await wait(() => {
    const result = call(['pane', 'read', '--pane', test.paneId, '--lines', '30']);
    return result.text.includes(JSON.stringify(['a b', 'a"b', ''])) && result;
  }, 'exact argv from native console launcher');
  assert.equal(output.terminal, test.terminal);
  const facts = call(['pane', 'process-info', '--pane', test.paneId]);
  assert.equal(facts.terminal, test.terminal);
  assert.equal(facts.machine, null);
  assert.ok(facts.pid > 0);
  assert.deepEqual(facts.argv.slice(-3), ['a b', 'a"b', '']);
  assert.equal(facts.capabilities.processGroupMembers, false);
  assert.equal(call(['pane', 'list', '--tab', space.tabId]).length, 2);
  assert.equal(call(['pane', 'get', '--pane', test.paneId]).terminal, test.terminal);
  call(['pane', 'focus', '--pane', space.paneId]);
  await observePane('view', test.paneId, initial => {
    assert.equal(initial.local.paneId, space.paneId);
    assert.equal(call(['pane', 'focus', '--pane', test.paneId]).focused, true);
  }, event => event.event === 'view.changed' && event.data.terminal === test.terminal &&
    event.data.spaceId === space.spaceId && event.data.tabId === space.tabId);
  checks.paneFocusEvent = true;
  const current = call(['pane', 'current', '--focused']);
  assert.equal(current.paneId, test.paneId);
  const inputRoute = ['pane', 'input', 'set', '--pane', test.paneId, '--right-click'];
  for (const rightClick of ['plug', 'default']) {
    assert.deepEqual(call([...inputRoute, rightClick]), { paneId: test.paneId, rightClick });
  }
  const readSelection = () => call(['pane', 'selection', 'read', '--pane', test.paneId]);
  assert.equal(readSelection().owns, false);
  const pressKey = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    const params = { key, code, windowsVirtualKeyCode, modifiers };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  };
  await pressKey('A', 'KeyA', 65, 10);
  const selection = await wait(() => {
    const result = readSelection();
    return result.owns && result;
  }, 'terminal selection');
  assert.equal(selection.terminal, test.terminal);
  assert.equal(selection.owns, true);
  assert.ok(selection.text.includes(JSON.stringify(['a b', 'a"b', ''])));
  assert.deepEqual(readSelection(), selection);
  await pressKey('Escape', 'Escape', 27);
  await wait(() => !readSelection().owns, 'terminal selection cleared');
  checks.terminalSelectionRead = true;
  assert.equal(call(['pane', 'current', '--current'], {
    env: { ...run.env, PLUG_HOME: run.appHome, PLUG_PANE_ID: space.paneId, HC_TERMINAL_ID: space.terminal },
  }).paneId, space.paneId);
  assert.equal(cli(['pane', 'close']).status, 2);
  assert.equal(cli(['pane', 'get', '--pane', 'missing']).status, 4);
  const localSnapshot = () => call(['session', 'snapshot']).local;
  await page.waitFor("!!document.activeElement?.closest('[data-plug-terminal-address]')", { label: 'terminal input focused' });
  const focusedTerminal = localSnapshot();
  assert.equal(typeof focusedTerminal.windowFocused, 'boolean');
  assert.deepEqual(focusedTerminal.focusedSurface, { kind: 'terminal', terminal: test.terminal, paneId: test.paneId });
  const geometry = call(['layout', 'export', '--tab', space.tabId]);
  assert.equal(geometry.root.children.length > 0, true);
  const split = (node) => node.children?.length === 2 ? node : node.children?.map(split).find(Boolean);
  const container = split(geometry.root);
  assert.equal(call(['layout', 'set-split-ratio', '--tab', space.tabId, '--container-id', container.id, '--ratio', '0.6']).ratio, 0.6);
  assert.equal(call(['api', 'call', 'layout.apply', '--stdin'], {
    input: JSON.stringify({ tabId: space.tabId, arrangement: geometry }),
  }).applied, true);
  await page.waitFor('document.querySelectorAll("[data-plug-pane-id]").length === 2', { label: 'two rendered panes' });
  assert.equal(call(['pane', 'neighbor', '--pane', space.paneId, '--direction', 'right']).neighborId, test.paneId);
  assert.equal(call(['pane', 'edges', '--pane', test.paneId]).edges.left, space.paneId);
  assert.equal(call(['pane', 'focus-direction', '--pane', space.paneId, '--direction', 'right']).neighborId, test.paneId);
  assert.equal(call(['pane', 'current', '--focused']).paneId, test.paneId);
  assert.equal(call(['pane', 'zoom', '--pane', test.paneId, '--zoom']).zoom, true);
  await page.waitFor('document.querySelectorAll("[data-plug-pane-id]").length === 1', { label: 'zoom selects one rendered pane' });
  const hiddenLink = cli(['pane', 'link', 'activate', '--pane', space.paneId, '--viewport-row', '0', '--col', '0']);
  assert.equal(hiddenLink.status, 4);
  assert.equal(hiddenLink.error.code, 'stale_target');
  assert.equal(call(['pane', 'zoom', '--pane', test.paneId, '--no-zoom']).zoom, false);
  await page.waitFor('document.querySelectorAll("[data-plug-pane-id]").length === 2', { label: 'unzoom restores both panes' });
  // A local arrangement was applied above. Shared names must still track the live block.
  const rename = ['pane', 'rename', '--pane', space.paneId, '--name'];
  const paneTitle = `document.querySelector('[data-plug-pane-id="${space.paneId}"] .plug-pane-title')?.textContent`;
  assert.equal(call([...rename, '  Build output  ']).name, 'Build output');
  await page.waitFor(paneTitle + ' === "Build output"', { label: 'renamed pane in local layout' });
  const named = call(['pane', 'get', '--pane', space.paneId]);
  assert.equal(named.name, 'Build output');
  assert.equal(named.terminal, space.terminal);
  assert.equal(call(['pane', 'current', '--focused']).paneId, test.paneId);
  assert.equal(call([...rename, '']).name, '');
  await page.waitFor(paneTitle + ' !== "Build output"', { label: 'live pane title restored' });
  assert.ok(!Object.hasOwn(call(['pane', 'get', '--pane', space.paneId]), 'name'));
  checks.sharedPaneRename = true;
  // Send the wrapped line after attach. Legacy core replay turns soft wraps into CRLF.
  call(['pane', 'send-input', '--pane', test.paneId, '--bytes', 'dw==']);
  const { resolve, region, row } = await wait(() => {
    const viewport = call(['pane', 'read', '--pane', test.paneId, '--source', 'visible']);
    assert.equal(viewport.source, 'visible');
    const index = viewport.rows.findIndex(row => row.text.includes('https://ex.test/x'));
    if (index < 0) return false;
    const row = viewport.start + index;
    const resolve = ['pane', 'link', 'resolve', '--pane', test.paneId, '--viewport-row', String(row), '--col', '4'];
    const reply = cli([...resolve, '--content-revision', viewport.contentRevision,
      '--offset-from-bottom', String(viewport.offsetFromBottom)]);
    if (reply.error?.code === 'stale_content') return false; // Unzoom can still be resizing the grid.
    assert.equal(reply.status, 0, JSON.stringify(reply));
    return { resolve, region: reply.result, row };
  }, 'stable visible link after unzoom');
  assert.deepEqual(region.regions, [{ row, startCol: 0, endCol: 16 }]);
  assert.equal(cli([...resolve, '--content-revision', 'stale']).error.code, 'stale_content');
  const scroll = delta => call(['pane', 'scroll', '--pane', test.paneId, '--delta', String(delta)]);
  const back = scroll(-8);
  const stale = cli([...resolve, '--offset-from-bottom', String(region.offsetFromBottom)]);
  assert.equal(stale.status, 5);
  assert.equal(stale.error.code, 'stale_content');
  const scrolled = call(['pane', 'read', '--pane', test.paneId, '--source', 'visible']);
  assert.ok(scrolled.offsetFromBottom > region.offsetFromBottom);
  const cursor = { row: 0, col: 0 };
  const search = ['pane', 'copy-search', '--pane', test.paneId, '--query', 'wrapped:' + 'x'.repeat(350),
    '--cursor', JSON.stringify(cursor), '--direction', 'forward'];
  const revision = ['--content-revision', scrolled.contentRevision];
  const found = call([...search, ...revision]);
  assert.equal(found.total, 1);
  const hit = found.matches[found.current];
  assert.ok(hit.end.row > hit.start.row && hit.start.row >= 309);
  assert.equal(call([...search, ...revision, '--previous', JSON.stringify(hit)]).currentGlobal, 0);
  const motion = ['pane', 'copy-motion', '--pane', test.paneId, '--motion', 'next_word_start',
    '--cursor', JSON.stringify(hit.start)];
  assert.deepEqual(call([...motion, ...revision]).cursor, { row: hit.start.row, col: 7 });
  for (const args of [search, motion]) {
    assert.equal(cli([...args, '--content-revision', 'stale']).error.code, 'stale_content');
  }
  assert.equal(cli(search).error.code, 'invalid_params');
  checks.copyQueries = true;
  const edit = ['pane', 'edit-scrollback', '--pane'];
  assert.equal(cli([...edit, space.paneId]).error.code, 'stale_target');
  assert.equal(fs.existsSync(capture), false);
  assert.equal(call([...edit, test.paneId]).opened, true);
  const copy = await wait(() => fs.existsSync(capture) && JSON.parse(fs.readFileSync(capture, 'utf8')), 'editor capture');
  assert.ok(copy.text.includes('1\n2\n3\n') && copy.text.includes('308\n309\n'));
  assert.ok(copy.text.includes('wrapped:' + 'x'.repeat(350) + '\n'));
  assert.ok(copy.text.includes('https://ex.test/x'));
  await wait(() => !fs.existsSync(join(copy.path, '..')), 'editor temporary directory cleanup');
  assert.deepEqual(call(['pane', 'read', '--pane', test.paneId, '--source', 'visible']), scrolled);
  checks.scrollbackEditor = true;
  assert.ok(scroll(8).scrollTop > back.scrollTop);
  assert.deepEqual(call(resolve).regions, region.regions);
  assert.ok(cli([...resolve.slice(0, -1), '-1']).error);
  assert.equal(call(['pane', 'current', '--focused']).paneId, test.paneId);
  assert.ok(!Object.hasOwn(region, 'url'));
  const activate = ['pane', 'link', 'activate', ...resolve.slice(3)];
  const url = 'https://ex.test/x';
  const linkCalls = () => page.evaluate('window.linkCalls ?? []');
  assert.equal(cli([...activate, '--content-revision', 'expired']).error.code, 'stale_content');
  assert.deepEqual(call([...activate.slice(0, -1), '65535']), { url: null, handled: false });
  assert.deepEqual(await linkCalls(), []);
  const expected = [];
  for (const owner of ['link-a', 'link-z']) {
    assert.deepEqual(call(activate), { url, handled: true });
    expected.push({ owner, handlerId: 'exact', url, pane: test.paneId, address: test.terminal });
    assert.deepEqual(await linkCalls(), expected);
    call(['plugin', 'disable', '--owner', owner]);
  }
  assert.deepEqual(call(activate), { url, handled: false });
  assert.deepEqual(await linkCalls(), expected);
  assert.equal(call(['pane', 'current', '--focused']).paneId, test.paneId);
  checks.linkActivation = true;
  checks.linkRegions = true;
  const paneMetadata = ['pane', 'report-metadata', '--pane', test.paneId, '--source', 'review'];
  const paneInfo = () => call(['pane', 'get', '--pane', test.paneId]);
  const beforeMetadata = paneInfo();
  const shared = call(['session', 'snapshot']).docs;
  call([...paneMetadata, '--title', 'Review', '--display-agent', 'Assistant', '--token', 'review=open',
    '--state-labels', JSON.stringify({ working: 'Reviewing' }), '--seq', '2']);
  call([...paneMetadata, '--seq', '1', '--token', 'review=stale']);
  assert.deepEqual(paneInfo(), { ...beforeMetadata, title: 'Review', displayAgent: 'Assistant',
    stateLabels: { working: 'Reviewing' }, tokens: { review: 'open' } });
  assert.equal(cli([...paneMetadata, '--title', 'Bad', '--applies-to-source', 'herdr:codex']).error.code, 'unavailable');
  assert.equal(call(['pane', 'current', '--focused']).title, 'Review');
  assert.equal(call(['session', 'snapshot']).panes.find(p => p.paneId === test.paneId).title, 'Review');
  const changed = call(['pane', 'resize', '--tab', space.tabId, '--container-id', container.id, '--delta', '0.05']);
  assert.ok(Math.abs(changed.ratio - 0.70) < 0.001);
  const originalOrder = call(['pane', 'layout', '--pane', test.paneId]).root;
  call(['pane', 'swap', '--pane', test.paneId, '--peer', space.paneId]);
  const swapped = call(['pane', 'layout', '--pane', test.paneId]).root;
  assert.notDeepEqual(swapped, originalOrder);
  assert.deepEqual(call(['session', 'snapshot']).local.root, swapped);
  checks.snapshotLocalArrangement = true;
  assert.equal(paneInfo().title, 'Review');
  assert.equal(call(['pane', 'list']).find(p => p.paneId === space.paneId).title, undefined);
  call([...paneMetadata, '--clear-title', '--clear-display-agent', '--clear-state-labels', '--clear-token', 'review']);
  assert.deepEqual(paneInfo(), beforeMetadata);
  checks.paneMetadata = true;
  call(['pane', 'move', '--pane', test.paneId, '--peer', space.paneId, '--direction', 'down']);
  assert.notDeepEqual(call(['pane', 'layout', '--pane', test.paneId]).root, swapped);
  assert.deepEqual(call(['session', 'snapshot']).docs, shared);
  call(['api', 'call', 'layout.apply', '--stdin'], { input: JSON.stringify({ tabId: space.tabId, arrangement: geometry }) });
  assert.equal(call(['events', 'wait', '--pane', test.paneId, '--present']).present, true);
  checks.geometryTargetingAndLocalOwnership = true;
  checks.readVisibleTerminal = true;
  for (const width of [1240, 730]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    await page.screenshot(join(appDir, 'results', `automation-layout-${width}.png`));
  }
  await page.send('Emulation.clearDeviceMetricsOverride');
  checks.layoutRoundTrip = true;
  const title = (...args) => call(['client', 'window-title', ...args]).title;
  assert.equal(title('set', '--title', 'Plug fixture'), 'Plug fixture');
  assert.equal(title('clear'), 'Plug');
  const keysFile = join(run.appHome, 'keys.json');
  const savedKeys = fs.existsSync(keysFile) ? fs.readFileSync(keysFile, 'utf8') : null;
  const keys = JSON.parse(savedKeys ?? '{}');
  const pressShortcut = () => page.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', {
    bubbles:true, cancelable:true, ctrlKey:true, shiftKey:true, key:'Y', code:'KeyY'
  }))`);
  assert.equal(await pressShortcut(), true);
  fs.writeFileSync(keysFile, JSON.stringify({ ...keys, global: { ...keys.global, 'ctrl-shift-y': 'app.palette' } }));
  const original = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, 'utf8') : null;
  const currentTheme = call(['ui', 'inspect']).theme;
  const alternateTheme = currentTheme === 'light' ? 'dark' : 'light';
  fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(original ?? '{}'), theme: alternateTheme }));
  assert.equal(call(['server', 'reload-config']).reloaded, true);
  await wait(() => call(['ui', 'inspect']).theme === alternateTheme, 'reloaded theme');
  assert.equal(await pressShortcut(), false, 'Reload must install new keyboard bindings');
  await page.waitFor("!!document.querySelector('.plug-palette-input')", { label:'reloaded palette shortcut' });
  assert.equal(call(['popup', 'close']).closed, true);
  if (savedKeys === null) fs.unlinkSync(keysFile);
  else fs.writeFileSync(keysFile, savedKeys);
  if (original === null) fs.unlinkSync(settingsFile);
  else fs.writeFileSync(settingsFile, original);
  call(['server', 'reload-config']);
  await wait(() => call(['ui', 'inspect']).theme === currentTheme, 'restored theme');
  assert.equal(call(['ui', 'theme', 'set', '--name', alternateTheme]).id, alternateTheme);
  assert.equal(call(['ui', 'inspect']).theme, alternateTheme);
  assert.equal(call(['ui', 'theme', 'set', '--name', currentTheme]).id, currentTheme);
  const savedFont = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).terminalFontSize ?? 14;
  const nextFont = savedFont === 18 ? 16 : 18;
  const setFont = terminalFontSize => call(['ui', 'settings', 'set', '--patch', JSON.stringify({ terminalFontSize })]);
  assert.equal(setFont(nextFont).applied.terminalFontSize, nextFont);
  assert.equal(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).terminalFontSize, nextFont);
  assert.equal(cli(['ui', 'settings', 'set', '--patch', '{"terminalFontSize":99}']).status, 2);
  assert.equal(setFont(savedFont).applied.terminalFontSize, savedFont);
  assert.equal(await pressShortcut(), true, 'Reload must retire removed bindings');
  checks.titleAndReload = true;
  const external = join(run.workDir, 'external plugin');
  fs.mkdirSync(external);
  fs.writeFileSync(join(external, 'mod.json'), JSON.stringify({ id: 'outside', title: 'External plugin' }));
  const entrySource = `import number from './number.js';
    export default { activate() { window.externalRevision = number; return () => { window.retiredRevision = number; }; } }`;
  fs.writeFileSync(join(external, 'main.js'), entrySource);
  fs.writeFileSync(join(external, 'number.js'), 'export default 1');
  const linkedPlugin = () => call(['plugin', 'list']).find(item => item.id === 'outside');
  const registration = call(['plugin', 'link', '--path', external, '--disabled']);
  assert.equal(registration.linked, true);
  assert.equal(registration.id, 'outside');
  await wait(() => linkedPlugin()?.linked, 'catalog registration');
  assert.equal(linkedPlugin().enabled, false);
  assert.equal(linkedPlugin().active, false);
  assert.equal(cli(['plugin', 'link', '--path', external]).status, 5);
  call(['plugin', 'enable', '--owner', 'outside']);
  await page.waitFor('window.externalRevision === 1', { label: 'external plugin activation' });
  fs.writeFileSync(join(external, 'number.js'), 'export default 2');
  await page.waitFor('window.externalRevision === 2 && window.retiredRevision === 1', { label:'external nested edit' });
  assert.equal(call(['plugin', 'unlink', '--owner', 'outside']).linked, false);
  await page.waitFor('window.retiredRevision === 2', { label: 'external plugin retired' });
  assert.equal(linkedPlugin(), undefined);
  assert.equal(cli(['plugin', 'unlink', '--owner', 'outside']).status, 4);
  assert.equal(cli(['plugin', 'unlink', '--owner', 'harness-support']).status, 4);
  assert.equal(fs.readFileSync(join(external, 'main.js'), 'utf8'), entrySource);
  assert.equal(fs.readFileSync(join(external, 'number.js'), 'utf8'), 'export default 2');
  checks.reversiblePluginRegistration = true;
  const watcher = startCli(['events', 'subscribe', '--family', 'tab']);
  let tab;
  try {
    const initial = JSON.parse((await watcher.lines.next()).value);
    assert.equal(initial.event, 'session.snapshot');
    tab = call(['tab', 'create', '--space', space.spaceId, '--name', 'Tools']);
    const event = JSON.parse((await watcher.lines.next()).value);
    assert.equal(event.event, 'tab.created');
    assert.ok(event.seq > initial.seq);
    assert.equal(event.data.tabId, tab.tabId);
  } finally {
    watcher.child.kill();
  }
  checks.eventsSnapshotAndCommittedChange = true;
  const order = options => call(['tab', 'list', '--space', space.spaceId], options).map(item => item.tabId);
  const bindings = options => call(['pane', 'list', '--space', space.spaceId], options)
    .map(p => [p.tabId, p.paneId, p.terminal]).sort();
  const originalBindings = bindings();
  // Independent Plug profile and automation endpoint, same disposable core.
  const observer = { appHome: join(run.runDir, 'observer') };
  fs.mkdirSync(observer.appHome);
  fs.writeFileSync(join(observer.appHome, 'isolation.json'), JSON.stringify({ ...core.manifest, ...observer }));
  const other = await launchApp({ ...run, ...observer }, {
    packaged: join(dist, 'Plug.exe'), windowState: join(run.runDir, 'observer-window.json'),
    userDataDir: join(run.runDir, 'observer-user-data'),
  });
  try {
    const observe = async expected => {
      await wait(() => JSON.stringify(order(observer)) === JSON.stringify(expected), 'second client Tab order');
      assert.deepEqual(bindings(observer), originalBindings);
    };
    await other.cdp.waitFor('!!window.__plug?.getState().world?.docs?.some(d => d.spaces.length)');
    const discovery = JSON.parse(fs.readFileSync(join(observer.appHome, 'automation-v1.json'), 'utf8'));
    assert.notEqual(discovery.endpoint, info.endpoint);
    assert.notEqual(discovery.pid, info.pid);
    await observe([space.tabId, tab.tabId]);
    const move = ['tab', 'move', '--tab', tab.tabId, '--position', 'before', '--peer'];
    const reorder = startCli(['events', 'subscribe', '--family', 'tab', '--tab', tab.tabId]);
    const deadline = setTimeout(() => reorder.child.kill(), 20000);
    try {
      const snapshot = JSON.parse((await reorder.lines.next()).value);
      assert.equal(snapshot.event, 'session.snapshot');
      assert.equal(snapshot.data.tabs.find(item => item.tabId === tab.tabId).index, 1);
      assert.equal(call([...move, space.tabId], observer).moved, true);
      const moved = JSON.parse((await reorder.lines.next()).value);
      assert.equal(moved.event, 'tab.changed');
      assert.equal(moved.data.tabId, tab.tabId);
      assert.equal(moved.data.index, 0);
      assert.ok(moved.seq > snapshot.seq);
      checks.externalTabOrderEvent = true;
    } finally {
      clearTimeout(deadline);
      reorder.child.kill();
    }
    assert.deepEqual(order(), [tab.tabId, space.tabId]);
    assert.deepEqual(bindings(), originalBindings);
    await observe(order());
    assert.equal(call([...move, space.tabId]).moved, false);
    assert.equal(cli([...move, 'absent']).error.code, 'target_gone');
    assert.deepEqual(order(), [tab.tabId, space.tabId]);
    assert.equal(call(['tab', 'move', '--tab', tab.tabId, '--position', 'after', '--peer', space.tabId]).moved, true);
    assert.deepEqual(order(), [space.tabId, tab.tabId]);
    assert.deepEqual(bindings(), originalBindings);
    await observe(order());
    checks.secondClientTabOrdering = true;

    const added = ['First','Middle','Last'].map(name => call(['space','create','--machine','local','--name',name]));
    const [firstId, middleId, lastId] = added.map(item => item.spaceId);
    const focused = call(['pane','current','--focused']).paneId;
    const block = ['space','move-block','--machine','local','--member',lastId,'--member',firstId];
    const verifyBlock = async expected => {
      const ids = options => call(['space','list','--machine','local'], options).map(item => item.spaceId);
      assert.deepEqual(ids(), expected);
      await wait(() => JSON.stringify(ids(observer)) === JSON.stringify(expected), 'second client Space order');
      assert.equal(call(['pane','current','--focused']).paneId, focused);
      assert.deepEqual(bindings(observer), originalBindings);
      for (const item of added)
        assert.equal(call(['pane','get','--pane',item.paneId],observer).terminal, item.terminal);
    };
    assert.equal(call([...block,'--before-space-id',space.spaceId]).moved,true);
    await verifyBlock([lastId,firstId,space.spaceId,middleId]);
    assert.equal(cli([...block,'--before-space-id','missing']).error.code,'target_gone');
    assert.equal(cli([...block,'--member',lastId]).error.code,'invalid_params');
    assert.equal(call(block).moved,true);
    assert.equal(call(block).moved,false);
    await verifyBlock([space.spaceId,middleId,lastId,firstId]);
    for (const item of added) call(['space','close','--space',item.spaceId]);
    checks.secondClientSpaceBlock = true;
  } finally {
    await other.close();
  }
  checks.sharedTabOrdering = true;
  const shell = call(['tab', 'create', '--space', space.spaceId, '--cwd', run.workDir,
    '--', 'powershell.exe', '-NoLogo', '-NoProfile', '-NoExit', '-Command', 'Write-Output SHELL_READY']);
  call(['pane', 'wait-for-output', '--pane', shell.paneId, '--match', 'SHELL_READY']);
  call(['pane', 'run', '--pane', shell.paneId, '--text', "Write-Output ('CLI_' + 'SUBMITTED')"]);
  assert.match(call(['pane', 'wait-for-output', '--pane', shell.paneId, '--match', 'CLI_SUBMITTED']).excerpt, /CLI_SUBMITTED/);
  assert.equal(call(['tab', 'close', '--tab', shell.tabId]).cleanupFailures.length, 0);
  checks.shellSubmission = true;
  const viaPane = call(['tab', 'create', '--space', space.spaceId, '--', process.execPath, '-e',
    'const child=require("node:child_process"); const reply=JSON.parse(child.execFileSync(process.argv[1],["pane","current","--current","--json"],{encoding:"utf8"}));console.log("CALLER:"+reply.result.paneId);setTimeout(()=>{},20000)', executable]);
  const matched = call(['pane', 'wait-for-output', '--pane', viaPane.paneId, '--match', `CALLER:${viaPane.paneId}`]);
  assert.ok(matched.excerpt.includes(viaPane.paneId));
  assert.equal(call(['pane', 'current', '--focused']).paneId, test.paneId);
  const closingWait = startCli(['pane', 'wait-for-output', '--pane', viaPane.paneId, '--match', 'never-printed', '--timeout-ms', '5000']);
  await sleep(350);
  assert.equal(call(['tab', 'close', '--tab', viaPane.tabId]).cleanupFailures.length, 0);
  const closed = JSON.parse((await closingWait.lines.next()).value);
  assert.equal(closed.error.code, 'target_gone', JSON.stringify(closed));
  checks.closedOutputWait = true;
  checks.inheritedCallerAndOutputWait = true;
  async function backgroundInput(pane, file, machineArgs = []) {
    const focused = call(['pane', 'current', '--focused']).paneId;
    assert.notEqual(focused, pane.paneId);
    const target = [...machineArgs, '--pane', pane.paneId];
    const grid = () => {
      const result = hcCommand(['get', pane.terminal], run.env);
      assert.equal(result.status, 0, result.stderr);
      const { cols, rows } = JSON.parse(result.stdout);
      assert.ok(cols && rows);
      return [cols, rows];
    };
    const visible = () => cli(['pane', 'read', ...target, '--source', 'visible']);
    assert.notEqual(visible().status, 0);
    const before = grid();
    call(['pane', 'send-text', ...target, '--text', 'hidden + text']);
    call(['pane', 'send-input', ...target, '--bytes', 'AQI=']);
    const expected = Buffer.from('hidden + text\x01\x02');
    await wait(() => fs.existsSync(file) && fs.statSync(file).size >= expected.length, 'background bytes');
    assert.deepEqual(fs.readFileSync(file), expected);
    assert.deepEqual(grid(), before);
    assert.notEqual(visible().status, 0);
    assert.equal(call(['pane', 'current', '--focused']).paneId, focused);
  }
  const unseenFile = join(run.workDir, 'hidden-input.bin');
  const unseen = call(['tab', 'create', '--space', space.spaceId, '--', process.execPath, '-e',
    'process.stdin.setRawMode(true);process.stdin.on("data",b=>require("node:fs").appendFileSync(process.argv[1],b));console.log("HIDDEN_READY")', unseenFile]);
  call(['pane', 'wait-for-output', '--pane', unseen.paneId, '--match', 'HIDDEN_READY']);
  await backgroundInput(unseen, unseenFile);
  call(['tab', 'close', '--tab', unseen.tabId]);
  checks.hiddenPaneInput = true;
  const inputFixture = call(['tab', 'create', '--space', space.spaceId, '--focus', '--', process.execPath, '-e',
    'process.stdout.write(String.fromCharCode(27)+"]7501;state=working:app=fixture"+String.fromCharCode(7));process.stdin.setRawMode(true);process.stdin.on("data",d=>{console.log("BYTE:"+d.toString("hex"));if(d.toString()==="fail")process.stdout.write(String.fromCharCode(27)+"]7501;state=error:app=fixture"+String.fromCharCode(7))});console.log("RAW_READY");setTimeout(()=>{},20000)']);
  call(['pane', 'wait-for-output', '--pane', inputFixture.paneId, '--match', 'RAW_READY']);
  await wait(() => {
    const reply = cli(['pane', 'send-text', '--pane', inputFixture.paneId, '--text', 'literal']);
    if (reply.status === 5) return false;
    assert.equal(reply.status, 0, JSON.stringify(reply));
    return true;
  }, 'writable terminal stream');
  call(['pane', 'wait-for-output', '--pane', inputFixture.paneId, '--match', 'BYTE:6c69746572616c']);
  call(['pane', 'send-input', '--pane', inputFixture.paneId, '--bytes', 'AQI=']);
  call(['pane', 'wait-for-output', '--pane', inputFixture.paneId, '--match', 'BYTE:0102']);
  call(['pane', 'send-keys', '--pane', inputFixture.paneId, '--keys', 'esc']);
  call(['pane', 'wait-for-output', '--pane', inputFixture.paneId, '--match', 'BYTE:1b']);
  const agent = await wait(() => call(['agent', 'list']).find((entry) => entry.paneId === inputFixture.paneId), 'OSC report');
  assert.equal(agent.harness, 'fixture');
  assert.equal(agent.source, 'osc7501');
  assert.equal(agent.coreId, core.manifest.coreId);
  assert.equal(agent.peerId, null);
  assert.equal(agent.sessionId, null);
  const agentWait = ['agent', 'wait', '--pane', inputFixture.paneId];
  const renameAgent = ['agent', 'rename', '--pane', inputFixture.paneId, '--name'];
  assert.equal(cli([...renameAgent, 'Bad Name']).error.code, 'invalid_agent_name');
  assert.equal(call([...renameAgent, 'reviewer-1']).name, 'reviewer-1');
  const namedAgent = ['--agent', 'reviewer-1'];
  const hookFile = join(run.env.CODEX_HOME, 'hooks.json');
  const integrations = call(['integration', 'list']);
  assert.equal(integrations.length, 25);
  call(['plugin', 'disable', '--owner', 'harness-support']);
  assert.equal(fs.existsSync(hookFile), false);
  checks.integrationRefusals = true;
  assert.equal(cli(['agent', 'get', ...namedAgent]).error.code, 'unavailable');
  call(['plugin', 'enable', '--owner', 'harness-support']);
  await wait(() => cli(['agent', 'list']).result?.some(row => row.name === 'reviewer-1'), 'alias after provider reload');
  assert.equal(call(['agent', 'get', ...namedAgent]).paneId, inputFixture.paneId);
  assert.equal(call(['agent', 'explain', ...namedAgent]).source, 'osc7501');
  assert.equal(call(['agent', 'wait', ...namedAgent, '--until', 'working']).name, 'reviewer-1');
  assert.match(call(['agent', 'read', ...namedAgent]).text, /RAW_READY/);
  assert.equal(cli(['agent', 'focus', ...namedAgent, '--pane', test.paneId]).error.code, 'invalid_params');
  assert.equal(call(['agent', 'focus', ...namedAgent]).focused, true);
  assert.equal(call(['pane', 'get', '--pane', inputFixture.paneId]).name, undefined);
  assert.equal(call(['agent', 'rename', ...namedAgent, '--name', '']).name, null);
  assert.equal(cli(['agent', 'get', ...namedAgent]).error.code, 'target_gone');
  assert.equal(call([...renameAgent, 'reviewer-1']).name, 'reviewer-1');
  assert.equal(call([...agentWait, '--until', 'done', '--until', 'working']).state, 'working');
  assert.equal(cli([...agentWait, '--timeout-ms', '500']).error.code, 'timeout');
  checks.agentWaitStateAndTimeout = true;
  const view = ['agent', 'view'];
  const clearView = (...args) => call([...view, 'clear', ...args]);
  const reportAgent = (...args) => call(['pane', 'report-metadata', '--pane', inputFixture.paneId, '--source', 'qa', ...args]);
  const rowTitle = "document.querySelector('.plug-agent-section .plug-agent-title')?.textContent.trim()";
  const rowDetail = "document.querySelector('.plug-agent-section .plug-agent-detail')?.textContent.trim()";
  const working = [...view, 'set', '--source', 'qa', '--label', 'Working',
    '--filter', JSON.stringify({ op: 'all', filters: [
      { op: 'eq', field: 'status', value: 'working' }, { op: 'eq', field: 'pane_id', value: inputFixture.paneId },
    ] }), '--sort', JSON.stringify([{ field: 'attention', order: 'desc' }])];
  assert.equal(call(['api', 'schema', '--live']).methods['agent.view.set'].available, true);
  assert.deepEqual(call(working), { active: true, source: 'qa', label: 'Working' });
  await wait(() => page.evaluate(`document.querySelector('.plug-view-clear')?.textContent.trim() === 'Working'
    && document.querySelectorAll('.plug-agent-section .plug-agent-row').length === 1`), 'filtered Agents panel');
  const originalTitle = await page.evaluate(rowTitle);
  reportAgent('--title', 'Review changes', '--display-agent', 'Review', '--state-labels', '{"working":"Testing"}', '--token', 'team=qa');
  await wait(() => page.evaluate(rowTitle + " === 'Review changes' && " + rowDetail + "?.includes('Review') && " + rowDetail + "?.includes('Testing')"), 'live presentation');
  assert.equal(call(['agent', 'get', '--pane', inputFixture.paneId]).state, 'working');
  for (const width of [1240, 730]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    await page.screenshot(join(appDir, 'results', `automation-agents-${width}.png`));
  }
  await page.send('Emulation.clearDeviceMetricsOverride');
  assert.equal(cli([...view, 'set', '--source', 'broken', '--filter', '{"op":"any","filters":[]}']).error.code, 'invalid_agent_view');
  call([...view, 'set', '--source', 'qa', '--filter', JSON.stringify({ op: 'eq', field: { token: 'team' }, value: 'qa' })]);
  await wait(() => page.evaluate(rowTitle + " === 'Review changes'"), 'local team token');
  reportAgent('--clear-title', '--clear-display-agent', '--clear-state-labels');
  await wait(async () => await page.evaluate(rowTitle) === originalTitle, 'native title restored');
  reportAgent('--token', 'team=qa', '--ttl-ms', '400');
  await wait(() => page.evaluate("!!document.querySelector('.plug-agents-empty')"), 'expired token hides row');
  reportAgent('--token', 'team=qa');
  await wait(async () => await page.evaluate(rowTitle) === originalTitle, 'reapplied token shows row');
  reportAgent('--clear-token', 'team');
  await wait(() => page.evaluate("!!document.querySelector('.plug-agents-empty')"), 'cleared token hides row');
  checks.liveAgentPresentation = true;
  assert.equal(clearView('--source', 'other').source, 'qa');
  assert.equal(clearView('--source', 'qa').active, false);
  call([...view, 'set', '--source', 'qa', '--filter', JSON.stringify({ op: 'eq', field: 'agent', value: 'no-such-harness' })]);
  await wait(() => page.evaluate("document.querySelector('.plug-agents-empty')?.textContent === 'No matching agents.'"), 'empty agent view');
  assert.ok(call(['agent', 'list']).some(row => row.paneId === inputFixture.paneId));
  await page.evaluate("document.querySelector('.plug-view-clear').click()");
  await wait(() => page.evaluate("!!document.querySelector('.plug-agent-sort') && !!document.querySelector('.plug-agent-row')"), 'restored Agents panel');
  checks.agentView = true;
  assert.ok(Number.isSafeInteger(agent.terminalCreatedMs));
  assert.equal(call(['agent', 'focus', '--pane', inputFixture.paneId]).focused, true);
  assert.match(call(['agent', 'read', '--pane', inputFixture.paneId, '--source', 'visible']).text, /RAW_READY/);
  await observePane('agent', inputFixture.paneId, initial => {
    const report = initial.terminals.find(row => row.paneId === inputFixture.paneId);
    assert.equal(report.harness, 'fixture');
    assert.equal(report.status, 'working');
    call(['pane', 'send-text', '--pane', inputFixture.paneId, '--text', 'fail']);
  }, event => event.event === 'agent.changed' && event.data.harness === 'fixture' &&
    event.data.status === 'error' && event.data.terminal === inputFixture.terminal);
  checks.paneAgentEvent = true;
  assert.equal(call([...agentWait, '--timeout-ms', '5000']).state, 'error');
  assert.equal(call([...agentWait, '--until', 'error']).state, 'error');
  assert.equal(cli([...agentWait, '--until', 'done', '--timeout-ms', '500']).error.code, 'timeout');
  checks.agentErrorState = true;
  assert.equal(call(['tab', 'close', '--tab', inputFixture.tabId]).cleanupFailures.length, 0);
  checks.terminalInputBytes = true;
  assert.equal(cli(['agent', 'get', ...namedAgent]).error.code, 'target_gone');
  checks.agentAliases = true;
  checks.reportedAgentSource = true;
  const submitted = join(run.workDir, 'literal-line-submission.txt');
  const lineReader = 'require("node:readline").createInterface({input:process.stdin,terminal:false}).on("line",line=>require("node:fs").appendFileSync(process.argv[1],line+"\\n"));console.log("LINE_READER_READY");setTimeout(()=>{},20000)';
  const reader = call(['tab', 'create', '--space', space.spaceId, '--focus', '--', process.execPath, '-e', lineReader, submitted]);
  call(['pane', 'wait-for-output', '--pane', reader.paneId, '--match', 'LINE_READER_READY']);
  for (const ending of ['\r', '\n']) {
    const reply = cli(['api', 'call', 'pane.send_text', '--stdin'], {
      input: JSON.stringify({ paneId: reader.paneId, text: 'literal' + ending }),
    });
    assert.equal(reply.status, 2);
  }
  call(['pane', 'send-text', '--pane', reader.paneId, '--text', 'safe literal']);
  await sleep(200);
  assert.ok(!fs.existsSync(submitted));
  const guardedKeys = cli(['agent', 'send-keys', '--pane', reader.paneId, '--keys', 'enter']);
  assert.equal(guardedKeys.error.details.inputWritten, false);
  assert.equal(call(['api', 'schema', '--live']).methods['agent.send_keys'].available, false);
  assert.ok(!fs.existsSync(submitted));
  call(['pane', 'send-input', '--pane', reader.paneId, '--bytes', 'DQ==']);
  await wait(() => fs.existsSync(submitted), 'line submitted by explicit raw CR');
  assert.equal(fs.readFileSync(submitted, 'utf8'), 'safe literal\n');
  call(['tab', 'close', '--tab', reader.tabId]);
  checks.literalInputAndAgentKeyGuards = true;
  const transcript = (file) => fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  const allBytes = (input) => Buffer.concat(input.map((part) => Buffer.from(part.hex, 'hex')));
  const child = 'const fs=require("node:fs"),E=String.fromCharCode(27),B=String.fromCharCode(7);' +
    'const report=(s)=>process.stdout.write(E+"]7501;state="+s+":app="+process.argv[2]+B);' +
    'process.stdin.setRawMode(true);process.stdout.write(E+"[?2004h"+E+"[?1h"+E+"[?1004h");report("idle");' +
    'process.stdin.on("data",b=>{fs.appendFileSync(process.argv[1],JSON.stringify({t:Date.now(),hex:b.toString("hex")})+"\\n");if(b.includes(3)||b.toString().includes("FIXTURE_DIALOG"))report("blocked");if(b.toString().includes("FIXTURE_BUSY"))report("working");if(b.toString().includes("FIXTURE_IDLE"))report("idle")});' +
    'console.log("PROMPT_FIXTURE_READY");setTimeout(()=>{},25000)';
  for (const harness of ['codex', 'github-copilot', 'opencode', 'pi']) {
    const file = join(run.workDir, `prompt-${harness}.jsonl`);
    let argv = [process.execPath, '-e', child, file, harness];
    const remapped = harness === 'pi';
    if (remapped) {
      const dir = join(run.configDir, 'templates');
      fs.mkdirSync(dir, { recursive: true });
      const script = join(run.workDir, 'remapped-child.cjs');
      fs.writeFileSync(script, 'process.argv.splice(1, 1);' + child);
      const command = [process.execPath, script, file, harness].map((value) => '"' + value.replaceAll('\\', '/') + '"').join(' ');
      fs.writeFileSync(join(dir, 'plug-remapped.md'), `---\ncommand: ${command}\nsubmit: ctrl+j\npaste_gap_ms: 450\n---\n`);
      argv = ['plug-remapped'];
    }
    const fixture = call(['tab', 'create', '--space', space.spaceId, '--focus', '--', ...argv]);
    call(['pane', 'wait-for-output', '--pane', fixture.paneId, '--match', 'PROMPT_FIXTURE_READY']);
    await wait(() => call(['agent', 'list']).some((entry) => entry.paneId === fixture.paneId && entry.state === 'idle'), 'fresh idle agent status');
    await sleep(200);
    let offset = transcript(file).length;
    const text = 'message A != B\nnext line';
    const policy = promptPolicy(harness, 'win32', remapped ? { submit: 'ctrl+j', pasteGapMs: 450 } : {});
    const prompt = cli(['agent', 'prompt', '--pane', fixture.paneId, '--session-id', 'unverified-session', '--text', text]);
    assert.equal(prompt.status, 5);
    assert.deepEqual(prompt.error.details.policy, policy);
    assert.ok(prompt.error.details.missing.includes('draft_reservation'));
    assert.equal(transcript(file).length, offset);
    const pane = ['--pane', fixture.paneId];
    // Exercise the policy bytes in a fixture that owns this terminal's input.
    // The public prompt method intentionally cannot use these independent writes.
    const steps = policy.multilineKnownUnsafe ? diagnosticSubmissionSteps(policy, text, true) :
      submissionSteps(policy, text, true, { multilineVerified: true });
    for (const step of steps) {
      if (step.type === 'pause') await sleep(step.ms);
      else if (step.type === 'guard') assert.equal(call(['agent', 'get', ...pane]).state, 'idle');
      else if (step.type === 'key') call(['pane', 'send-keys', ...pane, '--keys', step.key]);
      else {
        const bytes = step.type === 'focus' ? '\x1b[I' : `\x1b[200~${step.text}\x1b[201~`;
        call(['pane', 'send-input', ...pane, '--bytes', Buffer.from(bytes).toString('base64')]);
      }
    }
    const observed = await wait(() => {
      const entries = transcript(file).slice(offset);
      return entries.at(-1)?.hex === (remapped ? '0a' : '0d') && entries;
    }, `${harness} prompt and submit bytes`);
    const expected = Buffer.from(`${policy.focusGained ? '\x1b[I' : ''}\x1b[200~${text}\x1b[201~${policy.afterPaste.length ? '\x1bOC' : ''}${remapped ? '\n' : '\r'}`);
    assert.deepEqual(allBytes(observed), expected);
    assert.ok(observed.at(-1).t - observed.at(-2).t >= 260);
    if (harness === 'opencode') {
      offset = transcript(file).length;
      const transition = Buffer.from('\x1b[200~FIXTURE_DIALOG\x1b[201~');
      call(['pane', 'send-input', ...pane, '--bytes', transition.toString('base64')]);
      await wait(() => call(['agent', 'get', ...pane]).state === 'blocked', 'dialog opened during paste gap');
      assert.equal(cli(['agent', 'prompt', ...pane, '--session-id', 'expected', '--text', 'do not submit']).error.code, 'blocked');
      assert.deepEqual(allBytes(transcript(file).slice(offset)), transition);
      call(['pane', 'send-text', ...pane, '--text', 'FIXTURE_IDLE']);
      await wait(() => call(['agent', 'get', ...pane]).state === 'idle', 'fixture dialog cleared');
      checks.blockedAfterPasteNoSubmit = true;
    }
    offset = transcript(file).length;
    const racingPrompt = startCli(['agent', 'prompt', ...pane, '--session-id', 'unverified-session', '--text', 'do not append']);
    call(['pane', 'send-text', ...pane, '--text', 'unfinished draft']);
    const racingReply = JSON.parse((await racingPrompt.lines.next()).value);
    assert.equal(racingReply.error.details.inputWritten, false);
    await wait(() => allBytes(transcript(file)).toString().endsWith('unfinished draft'), 'existing draft');
    assert.equal(allBytes(transcript(file).slice(offset)).toString(), 'unfinished draft');
    offset = transcript(file).length;
    assert.equal(cli(['agent', 'prompt', ...pane, '--session-id', 'unverified-session', '--text', 'do not submit']).status, 5);
    assert.equal(transcript(file).length, offset);
    call(['pane', 'send-text', ...pane, '--text', 'FIXTURE_BUSY']);
    await wait(() => call(['agent', 'list']).some((entry) => entry.paneId === fixture.paneId && entry.state === 'working'), 'busy agent report');
    offset = transcript(file).length;
    assert.equal(cli(['agent', 'prompt', ...pane, '--session-id', 'unverified-session', '--text', 'do not queue']).error.details.reason, 'agent_not_ready');
    assert.equal(transcript(file).length, offset);
    call(['tab', 'focus', '--tab', space.tabId]);
    assert.equal(cli(['agent', 'prompt', ...pane, '--session-id', 'unverified-session', '--text', 'do not focus']).error.details.inputWritten, false);
    assert.equal(call(['pane', 'current', '--focused']).tabId, space.tabId);
    call(['tab', 'focus', '--tab', fixture.tabId]);
    call(['pane', 'send-input', ...pane, '--bytes', 'Aw==']);
    await wait(() => call(['agent', 'list']).some((entry) => entry.paneId === fixture.paneId && entry.state === 'blocked'), 'blocked dialog report');
    offset = transcript(file).length;
    assert.equal(cli(['agent', 'prompt', ...pane, '--session-id', 'unverified-session', '--text', 'do not answer']).error.code, 'blocked');
    assert.equal(transcript(file).length, offset);
    call(['tab', 'close', '--tab', fixture.tabId]);
  }
  checks.promptSequencesAndFailClosedPreflight = true;
  checks.remappedSubmitPreserved = true;
  checks.busyAndUnfocusedPromptRefusal = true;
  const concurrent = ['Concurrent A', 'Concurrent B'].map((name) => startCli(['tab', 'create', '--space', space.spaceId, '--name', name]));
  const [first, second] = await Promise.all(concurrent.map(async (entry) => JSON.parse((await entry.lines.next()).value).result));
  assert.ok(first && second);
  assert.notEqual(first.terminal, second.terminal);
  const both = call(['tab', 'list', '--space', space.spaceId]);
  assert.ok(both.some((entry) => entry.tabId === first.tabId) && both.some((entry) => entry.tabId === second.tabId));
  call(['tab', 'close', '--tab', first.tabId]);
  call(['tab', 'close', '--tab', second.tabId]);
  checks.concurrentSiblingCreates = true;
  assert.equal(call(['tab', 'list', '--space', space.spaceId]).length, 2);
  assert.equal(call(['tab', 'close', '--tab', tab.tabId]).cleanupFailures.length, 0);
  assert.equal(call(['pane', 'close', '--pane', test.paneId]).cleanupFailures.length, 0);
  const ordered = call(['space', 'create', '--name', 'Order fixture']);
  assert.equal(call(['space', 'move', '--space', ordered.spaceId, '--target-id', space.spaceId, '--position', 'before']).moved, true);
  assert.equal(call(['space', 'move', '--space', ordered.spaceId, '--target-id', space.spaceId, '--position', 'before']).moved, false);
  assert.equal(cli(['space', 'move', '--space', ordered.spaceId, '--target-id', 'missing', '--position', 'before']).error.code, 'target_gone');
  assert.deepEqual(call(['space', 'list']).map((item) => item.spaceId), [ordered.spaceId, space.spaceId]);
  assert.equal(call(['pane', 'get', '--pane', ordered.paneId]).terminal, ordered.terminal);
  call(['space', 'close', '--space', ordered.spaceId]);
  checks.singleSpaceOrderingViaCli = true;
  assert.equal(call(['space', 'close', '--space', space.spaceId]).cleanupFailures.length, 0);
  assert.equal(call(['space', 'list']).length, 0);
  const persisted = hcCommand(['ls', '--json'], run.env);
  assert.equal(persisted.status, 0, persisted.stderr);
  const terminalList = JSON.parse(persisted.stdout);
  assert.deepEqual(Array.isArray(terminalList) ? terminalList : terminalList.terminals, []);
  checks.cliSpaceTabPaneRoundTrip = true;
  remoteRun = prepareRun({ prefix: 'plug-remote' });
  for (const key of Object.keys(remoteRun.env)) if (/^PLUG(?:_|$)/i.test(key)) delete remoteRun.env[key];
  remoteCore = await startIsolatedCore(remoteRun);
  assert.notEqual(remoteCore.manifest.coreId, core.manifest.coreId);
  assert.notEqual(remoteCore.manifest.socketPath, core.manifest.socketPath);
  const connector = join(run.workDir, 'isolated-core-connector.cjs');
  const remoteEnv = Object.fromEntries(Object.entries(remoteRun.env).filter(([key]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)));
  fs.writeFileSync(connector, `const child = require('node:child_process').spawn('hc.exe', [
    'connect', '--session', ${JSON.stringify(remoteRun.session)}
  ], { env: { ...process.env, ...${JSON.stringify(remoteEnv)} }, stdio: 'inherit', windowsHide: true });
  child.on('exit', code => { process.exitCode = code ?? 1; });
  child.on('error', error => { console.error(error.code); process.exitCode = 1; });`);
  const machine = 'fixture-remote';
  const toRemote = `"${process.execPath}" "${connector}"`;
  const added = hcCommand(['machine', 'add', '--via', toRemote, '--name', machine, '--session', remoteRun.session, '--temp', '--json'], run.env);
  assert.equal(added.status, 0, added.stderr);
  const machineInfo = JSON.parse(added.stdout);
  assert.equal(machineInfo.id ?? machineInfo.machine?.id, remoteCore.manifest.coreId);
  await wait(() => call(['session', 'snapshot']).machines.some((entry) => entry.machine === machine && entry.connected), 'separate remote core');
  const remoteInput = join(remoteRun.workDir, 'bytes-in.log');
  const remoteScript = 'const fs=require("node:fs");process.stdin.setRawMode(true);' +
    'process.stdin.on("data",b=>fs.appendFileSync(process.argv[1],b));' +
    'process.stdout.write(String.fromCharCode(27)+"]7501;state=idle:app=codex"+String.fromCharCode(7));' +
    'console.log("REMOTE_READY:"+Boolean(process.env.PLUG_HOME||process.env.PLUG_CLI));setTimeout(()=>{},20000)';
  const remote = call(['space', 'create', '--machine', machine, '--cwd', remoteRun.workDir, '--', process.execPath, '-e', remoteScript, remoteInput]);
  assert.ok(remote.terminal.startsWith(machine + '/'));
  call(['pane', 'wait-for-output', '--machine', machine, '--pane', remote.paneId, '--match', 'REMOTE_READY:false']);
  await wait(() => call(['agent', 'list', '--machine', machine]).some((entry) => entry.paneId === remote.paneId), 'remote report');
  const peerFacts = call(['pane', 'process-info', '--machine', machine, '--pane', remote.paneId]);
  assert.equal(peerFacts.machine, machine);
  assert.equal(peerFacts.terminal, remote.terminal);
  assert.equal(peerFacts.argv.at(-1), remoteInput);
  checks.localAndPeerProcessFacts = true;
  const remoteAgent = call(['agent', 'get', '--machine', machine, '--pane', remote.paneId]);
  assert.equal(remoteAgent.state, 'idle');
  assert.equal(remoteAgent.coreId, core.manifest.coreId);
  assert.equal(remoteAgent.peerId, remoteCore.manifest.coreId);
  assert.equal(remoteAgent.terminal, remote.terminal);
  assert.ok(Number.isSafeInteger(remoteAgent.terminalCreatedMs));
  const refused = cli(['agent', 'prompt', '--machine', machine, '--pane', remote.paneId, '--session-id', 'verified-only', '--text', 'remote fixture']);
  assert.equal(refused.error.code, 'unavailable');
  assert.equal(refused.error.details.inputWritten, false);
  assert.deepEqual(refused.error.details.policy.afterPaste, []);
  assert.ok(!fs.existsSync(remoteInput));
  const peerFile = join(remoteRun.workDir, 'background.bin');
  const peerTab = call(['api', 'call', 'tab.create', '--stdin'], { input: JSON.stringify({
    machine, spaceId: remote.spaceId, focus: false, cwd: remoteRun.workDir,
    argv: [process.execPath, '-e', remoteScript, peerFile],
  }) });
  call(['pane', 'wait-for-output', '--machine', machine, '--pane', peerTab.paneId, '--match', 'REMOTE_READY:false']);
  await backgroundInput(peerTab, peerFile, ['--machine', machine]);
  checks.hiddenPeerInput = true;
  const transfer = ['pane', 'transfer', '--machine', machine, '--pane', peerTab.paneId];
  const joinTab = [...transfer, '--destination', 'tab', '--target-tab-id', remote.tabId,
    '--target-pane-id', remote.paneId, '--direction', 'down'];
  assert.equal(cli([...joinTab, '--tab-name', 'ignored']).error.code, 'invalid_params');
  assert.equal(cli([...transfer, '--destination', 'tab', '--direction', 'down',
    '--target-tab-id', peerTab.tabId]).error.code, 'invalid_params');
  const joined = call([...joinTab, '--focus']);
  assert.equal(joined.focused, true, JSON.stringify(joined));
  assert.equal(joined.terminal, peerTab.terminal);
  assert.equal(joined.tabId, remote.tabId);
  assert.equal(joined.removedTabId, peerTab.tabId);
  const currentTransferPane = () => call(['pane', 'current', '--focused']);
  assert.equal(currentTransferPane().paneId, peerTab.paneId);
  const zoom = ['pane', 'zoom', '--machine', machine, '--pane', peerTab.paneId];
  call([...zoom, '--zoom']);
  assert.equal(cli([...transfer, '--destination', 'new_tab']).error.code, 'unavailable');
  assert.equal(currentTransferPane().tabId, remote.tabId);
  call([...zoom, '--no-zoom']);
  const detached = call([...transfer, '--destination', 'new_tab', '--focus']);
  assert.equal(detached.focused, true, JSON.stringify(detached));
  assert.equal(detached.terminal, peerTab.terminal);
  assert.equal(currentTransferPane().tabId, detached.tabId);
  assert.equal(currentTransferPane().paneId, peerTab.paneId);
  checks.peerPaneTransfer = true;
  call(['space', 'close', '--machine', machine, '--space', remote.spaceId]);
  checks.isolatedRemotePromptRefusal = true;
  const mod = join(run.appHome, 'mods', 'hello-fixture');
  fs.mkdirSync(mod);
  fs.writeFileSync(join(mod, 'mod.json'), JSON.stringify({ title: 'Fixture Command' }));
  const commandSource = (value) => `export default {
    panels:{
      detail:{slot:'workspace.overlay',render(){return 'Fixture overlay'}},
      files:{slot:'workspace.tab',title:'Fixture files',render(){return 'Fixture tab'}},
      changes:{slot:'workspace.right',items:()=>[{id:'a',title:'Change A'},{id:'b',title:'Change B'}],
        render(ctx, p){return 'Change '+p.itemId}},
    },
    commands: { optional: {
    title:'Optional', enabledBySetting:'showOptional', automation:{description:'Gated',target:null,effects:[],input:{type:'null'},output:{type:'null'}},
    run(){return null}
  }, hello: {
    title:'Hello', automation:{description:'Fixture query',target:null,effects:[],input:{type:'null'},output:{type:'object'}},
    run(){return {value:${value}}}
  }, faulty: {
    title:'Faulty', automation:{description:'Invalid output',target:null,effects:[],input:{type:'string'},output:{type:'null'}},
    run(ctx){return 'private-output-' + ctx.args}
  }, delay: {
    title:'Delay', automation:{description:'Retirement test',target:null,effects:[],input:{type:'null'},output:{type:'null'}},
    async run(ctx){await ctx.host.writeText(${JSON.stringify(join(run.workDir, 'mod-delay-started'))},'ready');await new Promise(r=>setTimeout(r,9000));return null}
  } } };`;
  fs.writeFileSync(join(mod, 'main.js'), commandSource(1));
  await wait(() => call(['command', 'list', '--owner', 'hello-fixture']).some((item) => item.id === 'hello'), 'fixture command discovery');
  assert.deepEqual(call(['command', 'invoke', '--owner', 'hello-fixture', '--command', 'hello']), { value: 1 });
  assert.equal(cli(['api', 'call', 'command.invoke', '--stdin'], {
    input: JSON.stringify({ owner: 'hello-fixture', command: 'hello', args: 'bad' }),
  }).status, 2);
  const history = () => call(['plugin', 'log', 'list', '--owner', 'hello-fixture']);
  assert.equal(cli(['command', 'invoke', '--owner', 'hello-fixture', '--command', 'faulty', '--args', '"private-input"']).error.code, 'invalid_result');
  assert.equal(history().find(entry => entry.command === 'faulty')?.outcome, 'error');
  assert.doesNotMatch(JSON.stringify(history()), /private-input|private-output/);
  const delaying = startCli(['command', 'invoke', '--owner', 'hello-fixture', '--command', 'delay']);
  await wait(() => fs.existsSync(join(run.workDir, 'mod-delay-started')), 'plugin command running');
  const running = history().find(entry => entry.command === 'delay');
  assert.equal(running.outcome, 'running');
  assert.ok(running.logId && !running.finishedAt);
  const reloadFixture = source => observeProvider(() => fs.writeFileSync(join(mod, 'main.js'), source), [[], fixtureIds]);
  await reloadFixture(commandSource(2));
  const retired = JSON.parse((await delaying.lines.next()).value);
  assert.equal(retired.error.code, 'provider_retired');
  const stopped = history().find(entry => entry.logId === running.logId);
  assert.equal(stopped.outcome, 'retired');
  assert.ok(stopped.finishedAt);
  await wait(() => call(['command', 'invoke', '--owner', 'hello-fixture', '--command', 'hello']).value === 2, 'reloaded command');
  await reloadFixture(commandSource(3).replace('export default {', "export default {start(){throw Error('fixture failure')},"));
  assert.deepEqual(call(['command', 'invoke', '--owner', 'hello-fixture', '--command', 'hello']), { value: 2 });
  await reloadFixture(commandSource(2));
  const ownedView = ['agent', 'view', 'set', '--source', 'plugin:hello-fixture'];
  assert.equal(call(ownedView).active, true);
  await observeProvider(() => assert.equal(call(['plugin', 'disable', '--owner', 'hello-fixture']).enabled, false), [[]]);
  assert.equal(clearView('--source', 'unrelated').active, false);
  assert.equal(cli(ownedView).error.code, 'plugin_disabled');
  checks.retiredAgentView = true;
  assert.equal(cli(['command', 'invoke', '--owner', 'hello-fixture', '--command', 'hello']).status, 5);
  const owner = ['--owner', 'hello-fixture'];
  const plugin = () => call(['plugin', 'list']).find(item => item.id === 'hello-fixture');
  const overlay = (...args) => ['plugin', 'pane', ...args, ...owner, '--contribution', 'detail'];
  assert.equal(plugin().enabled, false);
  assert.equal(plugin().active, false);
  assert.equal(cli(overlay('open')).status, 5);
  await observeProvider(() => assert.equal(call(['plugin', 'enable', ...owner]).enabled, true), [fixtureIds]);
  for (const showOptional of [true, false]) {
    const ids = showOptional ? [...fixtureIds, 'optional'] : fixtureIds;
    await observeProvider(() => {
      const file = join(run.appHome, 'settings.json');
      const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
      settings.pluginSettings = { ...settings.pluginSettings, 'hello-fixture': { showOptional } };
      fs.writeFileSync(file, JSON.stringify(settings));
      assert.equal(call(['server', 'reload-config']).reloaded, true);
    }, [ids]);
    assert.deepEqual(call(['command', 'list', ...owner]).map(item => item.id).sort(), ids);
  }
  checks.runtimeProviderChanges = true;
  await wait(() => plugin().active, 'fixture reactivation');
  assert.equal(plugin().hasError, false);
  assert.ok(call(['plugin', 'action', 'list', ...owner]).some(item => item.id === 'hello'));
  assert.deepEqual(call(['plugin', 'action', 'invoke', ...owner, '--command', 'hello']), { value: 2 });
  const recent = call(['plugin', 'log', 'list', ...owner, '--lines', '1']);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].pluginId, 'hello-fixture');
  assert.equal(recent[0].command, 'hello');
  assert.equal(recent[0].outcome, 'completed');
  assert.ok(recent[0].finishedAt);
  checks.pluginCommandHistory = true;
  assert.equal(cli(overlay('focus')).error.code, 'target_gone');
  assert.equal(call(['ui', 'inspect']).overlay, null);
  const firstOverlay = call(overlay('open'));
  assert.equal(firstOverlay.contribution, 'detail');
  assert.match(firstOverlay.paneId, /^overlay-/);
  const byPane = (operation, id) => ['plugin', 'pane', operation, '--pane', id];
  assert.equal(call(overlay('open')).paneId, firstOverlay.paneId);
  await page.waitFor("document.body.innerText.includes('Fixture overlay')", {label:'plugin overlay'});
  const overlayFocused = "!!document.activeElement?.closest('.plug-overlay')";
  await page.waitFor(overlayFocused, {label:'overlay initial focus'});
  const focusedPlugin = (panel, placement) => {
    const expected = { kind: 'plugin', ...panel, placement };
    assert.deepEqual(localSnapshot().focusedSurface, expected);
    assert.deepEqual(call(['context']).focused.focusedSurface, expected);
  };
  focusedPlugin(firstOverlay, 'overlay');
  await page.evaluate("document.activeElement.blur()");
  assert.equal(await page.evaluate(overlayFocused), false);
  assert.equal(localSnapshot().focusedSurface, null);
  assert.equal(call(byPane('focus', firstOverlay.paneId)).paneId, firstOverlay.paneId);
  assert.equal(await page.evaluate(overlayFocused), true);
  await page.evaluate("document.querySelector('.plug-plugin-modal-head button').focus()");
  call(overlay('focus'));
  assert.equal(await page.evaluate("document.activeElement.textContent"), 'Close');
  focusedPlugin(firstOverlay, 'overlay');
  assert.equal(call(['popup', 'close']).closed, true);
  await page.waitFor("!document.body.innerText.includes('Fixture overlay')", {label:'overlay dismissed'});
  assert.equal(call(['popup', 'close']).closed, false);
  assert.equal(cli(overlay('close')).status, 4);
  const secondOverlay = call(overlay('open'));
  assert.notEqual(secondOverlay.paneId, firstOverlay.paneId);
  for (const op of ['focus', 'close']) {
    assert.equal(cli(byPane(op, firstOverlay.paneId)).error.code, 'target_gone');
    assert.equal(cli([...overlay(op), '--pane', secondOverlay.paneId]).status, 2);
  }
  assert.equal(call(byPane('close', secondOverlay.paneId)).paneId, secondOverlay.paneId);
  assert.equal(call(['ui', 'inspect']).overlay, null);
  const localPanel = (placement, contribution, ...extra) => [
    'plugin', 'pane', 'open', ...owner, '--placement', placement, '--contribution', contribution, ...extra,
  ];
  const currentPane = call(['space', 'create', '--cwd', run.workDir, '--focus']);
  await wait(() => call(['pane', 'current', '--focused']).paneId === currentPane.paneId, 'panel host pane');
  const localTab = call(localPanel('tab', 'files'));
  assert.equal(localTab.placement, 'tab');
  focusedPlugin(localTab, 'tab');
  assert.equal(await page.evaluate("document.activeElement.classList.contains('plug-plugin-tab-view')"), true);
  assert.equal(call(localPanel('tab', 'files')).paneId, localTab.paneId);
  assert.equal(cli(localPanel('right', 'files')).error.code, 'unavailable');
  assert.equal(cli(localPanel('right', 'changes')).error.code, 'unavailable');
  assert.equal(cli(localPanel('split', 'changes')).error.code, 'invalid_params');
  const localDock = call(localPanel('right', 'changes', '--item-id', 'a'));
  assert.equal(localDock.itemId, 'a');
  focusedPlugin(localDock, 'right');
  assert.equal(cli(byPane('close', localTab.paneId)).error.code, 'target_gone');
  assert.equal(call(localPanel('zoomed', 'changes', '--item-id', 'a')).paneId, localDock.paneId);
  assert.equal(await page.evaluate("!!document.querySelector('.plug-dock.expanded')"), true);
  focusedPlugin(localDock, 'zoomed');
  const nextDock = call(localPanel('right', 'changes', '--item-id', 'b'));
  assert.notEqual(nextDock.paneId, localDock.paneId);
  assert.equal(cli(byPane('focus', localDock.paneId)).error.code, 'target_gone');
  assert.equal(call(byPane('focus', nextDock.paneId)).itemId, 'b');
  assert.equal(call(['pane', 'current', '--focused']).paneId, currentPane.paneId);
  focusedPlugin(nextDock, 'right');
  assert.equal(localSnapshot().paneId, currentPane.paneId);
  checks.focusedSurface = true;
  checks.workspacePanePlacements = true;
  const thirdOverlay = call(overlay('open'));
  assert.equal(cli(byPane('focus', nextDock.paneId)).error.code, 'unavailable');
  call(['plugin', 'disable', ...owner]);
  await wait(() => call(['ui', 'inspect']).overlay === null, 'disable retires overlay');
  assert.equal(cli(byPane('focus', thirdOverlay.paneId)).error.code, 'target_gone');
  assert.equal(cli(byPane('close', nextDock.paneId)).error.code, 'target_gone');
  assert.notEqual(localSnapshot().focusedSurface?.kind, 'plugin');
  call(['space', 'close', '--space', currentPane.spaceId]);
  checks.overlayIdentityAndFocus = true;
  assert.equal(fs.readFileSync(join(mod, 'main.js'), 'utf8'), commandSource(2));
  checks.modCommandLifecycle = true;
  await checkNoticeProviders(page);
  checks.noticeProviders = true;
  const git = (...args) => {
    const result = spawnSync('git', args, { encoding: 'utf8', cwd: run.workDir, env: run.env, windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  };
  const repo = join(run.workDir, 'fixture repo');
  const path = join(run.workDir, 'fixture tree');
  fs.mkdirSync(repo);
  git('-C', repo, 'init');
  fs.writeFileSync(join(repo, 'test.txt'), 'fixture');
  git('-C', repo, 'add', 'test.txt');
  git('-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'Fixture');
  assert.equal(call(['plugin', 'disable', '--owner', 'files-git']).enabled, false);
  const methodsWhileDisabled = call(['api', 'schema', '--live']).methods;
  for (const op of ['list', 'create', 'open', 'remove']) assert.equal(methodsWhileDisabled['worktree.' + op].available, false);
  assert.equal(cli(['worktree', 'list', '--repo', repo]).error.code, 'unavailable');
  assert.equal(call(['plugin', 'enable', '--owner', 'files-git']).enabled, true);
  await wait(() => call(['api', 'schema', '--live']).methods['worktree.list'].available, 'Git provider re-enabled');
  assert.equal(call(['worktree', 'list', '--repo', repo]).length, 1);
  const wt = call(['worktree', 'create', '--repo', repo, '--path', path, '--branch', 'fixture-branch']);
  assert.equal(wt.branch, 'fixture-branch');
  assert.equal(call(['worktree', 'list', '--repo', repo]).length, 2);
  const worktreeSpace = call(['worktree', 'open', '--repo', repo, '--path', path]);
  assert.equal(cli(['worktree', 'remove', '--repo', repo, '--path', path]).error.code, 'conflict');
  call(['space', 'close', '--space', worktreeSpace.spaceId]);
  const worktreeAlias = join(run.workDir, 'fixture junction');
  fs.symlinkSync(path, worktreeAlias, 'junction');
  const aliasSpace = call(['space', 'create', '--cwd', worktreeAlias]);
  for (const target of [path, worktreeAlias]) {
    assert.equal(cli(['worktree', 'remove', '--repo', repo, '--path', target]).error.code, 'conflict');
    assert.ok(fs.existsSync(path));
  }
  call(['space', 'close', '--space', aliasSpace.spaceId]);
  fs.writeFileSync(join(path, 'test.txt'), 'dirty fixture');
  assert.equal(cli(['worktree', 'remove', '--repo', repo, '--path', path]).error.code, 'conflict');
  git('-C', path, 'restore', 'test.txt');
  assert.equal(call(['worktree', 'remove', '--repo', repo, '--path', path]).removed, true);
  assert.ok(!fs.existsSync(path));
  checks.worktreeLifecycle = true;
  checks.worktreeJunctionRemovalRefused = true;
  const remotePath = join(remoteRun.workDir, 'CLI remote checkout');
  const remoteArgs = ['--machine', machine, '--repo', repo];
  assert.equal(call(['worktree', 'list', ...remoteArgs]).length, 1);
  const remoteTree = call(['worktree', 'create', ...remoteArgs, '--path', remotePath, '--branch', 'cli-remote']);
  assert.equal(remoteTree.branch, 'cli-remote');
  const remoteSpace = call(['worktree', 'open', ...remoteArgs, '--path', remotePath]);
  assert.ok(call(['space', 'list', '--machine', machine]).some((entry) => entry.spaceId === remoteSpace.spaceId));
  assert.equal(cli(['worktree', 'remove', ...remoteArgs, '--path', remotePath]).error.code, 'unavailable');
  const droppedPeer = hcCommand(['machine', 'rm', machine], run.env);
  assert.equal(droppedPeer.status, 0, droppedPeer.stderr);
  await wait(() => !call(['session', 'snapshot']).machines.some((entry) => entry.machine === machine && entry.connected),
    'remote worktree peer disconnected');
  assert.equal(cli(['worktree', 'list', ...remoteArgs]).error.code, 'unavailable');
  assert.equal(cli(['worktree', 'open', ...remoteArgs, '--path', remotePath]).error.code, 'unavailable');
  const refusedPath = join(run.workDir, 'must not create locally');
  assert.equal(cli(['worktree', 'create', ...remoteArgs, '--path', refusedPath, '--branch', 'refused']).error.code, 'unavailable');
  assert.ok(!fs.existsSync(refusedPath));
  checks.remoteWorktreeLifecycle = true;
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  browser = new Cdp(version.webSocketDebuggerUrl);
  await browser.connect();
  await browser.send('Browser.close').catch(() => {});
  await wait(() => app.exitCode !== null && !fs.existsSync(file), 'discovery removal');
  checks.cleanExit = true;
  app = spawn(join(dist, 'Plug.exe'), [
    `--app-home=${run.appHome}`, `--window-state=${join(run.runDir, 'window.json')}`, '--safe-mode',
  ], { env: { ...run.env, PLUG_BACKGROUND_TEST: '1', VISUAL: visual, EDITOR: 'missing-editor' }, cwd: dist, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  app.stdout.resume();
  app.stderr.resume();
  await wait(() => fs.existsSync(file) && cli(['ping']).result?.connected, 'zero-mod automation startup');
  const plain = call(['space', 'create', '--cwd', run.workDir]);
  const isolatedSplit = call(['pane', 'split', '--pane', plain.paneId, '--direction', 'down']);
  assert.equal(call(['pane', 'get', '--pane', isolatedSplit.paneId]).terminal, isolatedSplit.terminal);
  await wait(() => cli(['command', 'list']).status === 0, 'recovery renderer');
  assert.deepEqual(call(['command', 'list']), []);
  assert.equal(cli(['agent', 'list']).status, 5);
  assert.equal(call(['api', 'schema', '--live']).methods['agent.view.set'].available, false);
  assert.equal(call(['api', 'schema', '--live']).methods['pane.input.set'].available, false);
  const recoveryMethods = call(['api', 'schema', '--live']).methods;
  for (const op of ['open', 'focus', 'close']) assert.equal(recoveryMethods['plugin.pane.' + op].available, false);
  assert.equal(cli(['pane', 'input', 'set', '--pane', plain.paneId, '--right-click', 'pane']).error.code, 'unavailable');
  assert.equal(cli(working).error.code, 'unavailable');
  assert.equal(call(['space', 'close', '--space', plain.spaceId]).cleanupFailures.length, 0);
  assert.equal(cli(['plugin', 'link', '--path', external]).status, 5);
  assert.equal(cli(['plugin', 'unlink', '--owner', 'outside']).status, 5);
  checks.zeroModStructuralOperations = true;
  const expectedUnavailable = new Set(['agent.prompt', 'agent.send_keys']);
  assert.deepEqual(Object.keys(offline.methods).filter(method =>
    !exercised.get(method)?.has(expectedUnavailable.has(method) ? 'unavailable' : 'ok')), []);
} finally {
  page?.close();
  browser?.close();
  if (app && app.exitCode === null) app.kill();
  if (core) stopIsolatedCore(run);
  if (remoteCore) stopIsolatedCore(remoteRun);
  const report = writeReport('automation.json', { runId: run.runId, checks,
    commands: Object.fromEntries([...exercised].sort().map(([method, outcomes]) => [method, [...outcomes].sort()])),
    coreId: core?.manifest.coreId,
    remoteCoreId: remoteCore?.manifest.coreId });
  console.log(JSON.stringify({ checks, report }));
}
