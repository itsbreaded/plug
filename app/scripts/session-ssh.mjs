// Opt-in disposable Linux VM only. Build the portable CLI first.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { checkHelper, fixture } from './helper-scenario.mjs';
import { resolve } from 'node:path';
import { hcCommand, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, testSshTarget } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-session-ssh' });
const target = testSshTarget(run);
run.env.PLUG_BACKGROUND_TEST = '1';
const session = 'plug-session-' + randomUUID().slice(0, 12);
const folder = '/tmp/' + session;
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
  const repo = folder + '/repo';
  const path = folder + '/review copy';
  ssh("cd " + folder + " && git init -q repo && cd repo && echo base > test && git add . && " +
    "git -c user.email=fixture@example.invalid -c user.name=Fixture -c commit.gpgsign=false commit -qm Base");
  ssh("cat > " + folder + "/helper.cjs", fixture);
  host = await launchApp(run);
  const ev = code => host.cdp.evaluate(code);
  const wait = code => host.cdp.waitFor(code, { label: code, timeoutMs: 30000 });
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev(`window.k=__plug.kernel; window.q=s=>document.querySelector(s);
    window.world=()=>k.getState().world;window.machine=()=>world().machines.find(m=>m.name==='peer');true`);
  const link = {
    disconnect: () => ev("window.plug.action('machine.remove',{name:'peer'})"),
    async reconnect() {
      await ev("window.plug.action('machine.add'," + JSON.stringify({ name: 'peer', target, session }) + ")");
      await wait(`machine()?.connected && machine().raw.id==='${peer}' && machine().session==='${session}'`);
    },
  };
  await link.reconnect();
  const worktree = (action, ...args) => JSON.parse(execFileSync(resolve('dist/Plug-win32-x64/bin/plug.exe'),
    ['--app-home', run.appHome, '--json', 'worktree', action, '--machine', 'peer', '--repo', repo, ...args],
    { cwd: run.workDir, env: run.env, encoding: 'utf8', windowsHide: true, timeout: 30000 })).result;
  assert.equal(worktree('list').length, 1);
  assert.equal(worktree('create', '--path', path, '--branch', 'review').branch, 'review');
  assert.ok(worktree('list').some(item => item.path === path && item.branch === 'review'));
  assert.ok(worktree('open', '--path', path).spaceId);
  await wait(`world().terminals.some(t=>t.machine==='peer' && t.cwd===${JSON.stringify(path)})`);
  const checkout = await ev(`world().terminals.find(t=>t.machine==='peer' && t.cwd===${JSON.stringify(path)}).address`);
  await ev(`k.focusTerminalAddress('${checkout}')`);
  await wait(`k.getActiveAddress()==='${checkout}'`);
  await ev(`window.findButton=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
    const name=k.getActiveContext().spaceEntry.space.name;
    [...document.querySelectorAll('.plug-space')].find(row=>row.querySelector('.plug-space-name').textContent===name)
      .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:12,clientY:110}));true`);
  await wait('!!findButton("Open worktree")');
  await ev('findButton("Open worktree").click()');
  const choose = `[...document.querySelectorAll('[role="dialog"] button')].find(el=>el.textContent.includes("review copy"))`;
  await wait('!!' + choose);
  await ev(choose + '.click()');
  await wait(`!q('[role="dialog"]') && k.getActiveAddress()==='${checkout}'`);
  assert.equal(await ev(`world().terminals.filter(t=>t.machine==='peer' && t.cwd===${JSON.stringify(path)}).length`), 1);
  console.log('SSH worktree passed');
  const argv = ['/usr/bin/node', folder + '/helper.cjs'];
  const space = await ev("window.plug.action('space.new'," + JSON.stringify({
    machine: 'peer', name: 'Review', folder, argv,
  }) + ")");
  const parent = space.terminal.address;
  assert.match(parent, /^peer\/t\d+$/);
  const hc = (...args) => {
    assert.ok(args.every(arg => /^[a-zA-Z0-9./_=-]+$/.test(arg)));
    return JSON.parse(ssh('HC_SESSION=' + session + ' ~/.local/bin/hc ' + args.join(' ')));
  };
  const id = hc('run', '--bg', '--no-notify', '--name', 'review', '--parent', parent.slice(5),
    '--cwd', folder, '--', ...argv).address;
  await checkHelper({ ev, wait, hc, parent, id, link });
  const spawn = (owner, name, ...flags) => hc('run', '--bg', '--no-notify', '--outlive-parent',
    '--parent', owner, '--name', name, ...flags, '--cwd', folder, '--', ...argv).address;
  const branch = spawn(parent.slice(5), 'branch');
  const hidden = spawn(branch, 'hidden');
  const leaf = spawn(hidden, 'leaf');
  const placed = spawn(branch, 'protected', '--label', 'herdr.space=elsewhere');
  const protectedLeaf = spawn(placed, 'protected-leaf');
  await wait("world().docs.some(doc=>doc.machine==='peer' && doc.spaces.some(space=>space.id==='elsewhere'))");
  await wait(`world().terminals.some(t=>t.address==='peer/${protectedLeaf}')`);
  const result = await ev(`window.plug.action('terminal.kill',{
    address:'peer/${branch}',coreId:world().coreId,peerId:machine().raw.id,
    created_ms:world().terminals.find(t=>t.address==='peer/${branch}').created_ms})`);
  assert.deepEqual(result.killed, [leaf, hidden, branch].map(id => 'peer/' + id));
  for (const survivor of [placed, protectedLeaf]) assert.equal(hc('get', survivor).state, 'live');
  console.log('SSH helper passed');

  const local = await ev("window.plug.action('space.new'," + JSON.stringify({
    name: 'Local parent', folder: run.workDir, argv: [process.execPath, '-e', fixture],
  }) + ")");
  const caller = local.terminal.address;
  assert.match(caller, /^t\d+$/);
  const launch = hcCommand(['run', '--on', 'peer', '--bg', '--no-notify', '--name', 'cross',
    '--cwd', folder, '--', ...argv], { ...run.env, HC_TERMINAL_ID: caller });
  assert.equal(launch.status, 0, launch.stderr);
  const cross = JSON.parse(launch.stdout).address;
  assert.match(cross, /^peer\/t\d+$/);
  await wait(`world().terminals.some(t=>t.address==='${cross}' && t.parent==='${caller}')`);
  await wait(`!!q('[data-helper="${cross}"]')`);
  const reverse = hc('get', cross.slice(5)).parent;
  assert.ok(reverse.endsWith('/' + caller));
  assert.equal(hc('get', reverse).pid, JSON.parse(hcCommand(['get', caller], run.env).stdout).pid);
  const independent = spawn(cross.slice(5), 'independent');
  await wait(`!!q('[data-helper="peer/${independent}"]')`);
  await ev(`k.focusTerminalAddress('${caller}')`);
  await wait(`k.getActiveAddress()==='${caller}'`);
  await ev("k.dispatchAction('tab.close')");
  await wait(`!world().terminals.some(t=>[ '${caller}', '${cross}' ].includes(t.address) && t.state==='live')`);
  await wait(`!q('[data-helper="peer/${independent}"]')`);
  assert.equal(hc('get', independent).state, 'live');
  console.log('Cross-host parent and close passed');
  if (process.argv.includes('--update')) {
    // Updating replaces the guest installation. Require explicit out-of-band opt-in.
    const token = process.env.PLUG_TEST_SSH_UPDATE;
    assert.match(token ?? '', /^[a-f0-9]{32}$/);
    assert.equal(ssh('cat ~/.plug-update-fixture').trim(), token);
    const pid = hc('get', parent.slice(5)).pid;
    const before = await ev('machine().version');
    assert.deepEqual(await ev("window.plug.action('machine.updates')"), ['peer']);
    await ev("window.__plug.dispatchAction('app.settings')");
    await wait("!!q('.plug-settings-tab')");
    const button = label => `[...document.querySelectorAll('.settings-modal button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
    await ev(button('Machines') + '.click()');
    await wait('!!' + button('Update'));
    await ev(button('Update') + '.click()');
    const version = await ev('world().coreVersion');
    await host.cdp.waitFor(`q('.plug-settings-content')?.innerText.includes('Updated peer to hc ${version}')`,
      { label: 'verified SSH update message', timeoutMs: 200000 });
    await wait(`machine()?.connected && machine().raw.id==='${peer}' && machine().version===world().coreVersion`);
    assert.deepEqual(await ev("window.plug.action('machine.updates')"), []);
    assert.equal(hc('get', parent.slice(5)).pid, pid);
    console.log('SSH update passed', before, version);
  }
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
