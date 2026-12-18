import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hcCommand, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-git-reports' });
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.GIT_CEILING_DIRECTORIES = run.runDir;
const repo = join(run.workDir, 'Atlas');
const src = join(repo, 'src');
const linked = join(run.workDir, 'checkout');
mkdirSync(src, { recursive: true });
const git = (path, ...args) => execFileSync('git', ['-C', path, '-c', 'user.name=Fixture',
  '-c', 'user.email=test@example.invalid', ...args], { env: run.env, windowsHide: true, encoding: 'utf8' }).trim();
git(repo, 'init', '-q', '-b', 'main');
git(repo, 'commit', '--allow-empty', '-qm', 'base');
git(repo, 'worktree', 'add', '-q', '-b', 'feature/search', linked);
git(repo, 'branch', '--set-upstream-to=feature/search');
git(linked, 'branch', '--set-upstream-to=main');
git(repo, 'commit', '--allow-empty', '-qm', 'one');
git(repo, 'commit', '--allow-empty', '-qm', 'two');
git(linked, 'commit', '--allow-empty', '-qm', 'other');

const core = await startIsolatedCore(run);
const peer = prepareRun({ prefix: 'plug-git-peer' });
let host, remote;
try {
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code, { label: code, timeoutMs: 25000 });
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.q=s=>document.querySelector(s);
    window.repo=()=>q('[data-git-report=repository]')?.textContent;
    window.headers=()=>Array.from(document.querySelectorAll('.plug-pane-context'),el=>el.textContent);
    window.toggle=(key,value)=>api.setPluginSetting('git-worktrees',key+'.enabled',value); true`);
  await wait("k.plugins.has('git-worktrees')");
  await ev(`const host=k.plugins.get('git-worktrees').ctx.host; const run=host.run;
    window.reads=[]; host.run=(cmd,args,...rest)=>{reads.push(args); return run(cmd,args,...rest)}; true`);
  const argv = [process.execPath, '-e', 'process.stdin.resume()'];
  const launch = (method, args) => ev(`plug.action('${method}',${JSON.stringify({ argv, ...args })})`);
  const { spaceId, tabId, paneId } = await launch('space.new', { name: 'APP-42', folder: src });
  await wait("repo()?.includes('Atlas') && headers()[0]?.includes('main')");
  assert.equal(await ev("reads.filter(args=>args.includes('status')).length"), 1);
  const right = await launch('pane.split', { spaceId, tabId, paneId, direction: 'right', folder: linked });
  await wait("headers()[1]?.includes('feature/search')");
  const labels = await ev('[repo(),...headers()]');
  assert.match(labels[0], /Atlas\s*↑2 ↓1/);
  assert.match(labels[1], /src\s*·\s*main\s*↑2 ↓1/);
  assert.match(labels[2], /checkout\s*·\s*feature\/search\s*↑1 ↓2/);
  assert.ok(await ev("q('.plug-pane-header').title.includes('src') && q('.plug-pane-header').title.includes('Terminal ')"));
  await ev(`api.toggleMod('plugin','jira')`);
  await wait("k.plugins.has('jira')");
  await ev(`(async()=>{
    const ctx=k.plugins.get('jira').ctx;
    ctx.host.request=async()=>({status:200,body:JSON.stringify({fields:{status:{name:'In progress'},summary:'Login'}})});
    await ctx.secrets.set('https://example.invalid/test@example.invalid','fixture');
    await ctx.setSetting('connection',{site:'https://example.invalid',email:'test@example.invalid'});
    k.plugins.get('jira').module.start(ctx);
  })()`);
  await wait("!!q('.plug-space-badge')");
  // Keep an agent present while the real repository report disappears and returns.
  await ev(`window.patchWorld=k.patch.bind(k);
    k.patch=patch=>patchWorld(!patch.world ? patch : {...patch,world:{...patch.world,
      terminals:patch.world.terminals.map(t=>({...t,status:{app:'codex',state:'idle'}}))}});
    k.patch({world:k.getState().world})`);
  await wait("!!q('.plug-space-count')");
  const countLeft = () => ev("q('.plug-space-count').getBoundingClientRect().left");
  for (const width of [1400, 940]) {
    await ev("toggle('repository',false)");
    await wait("!repo()");
    await ev(`api.setSettings({sidebarWidth:${width === 1400 ? 320 : 220}})`);
    assert.equal((await ev(`plugTest.setWindowSize(${width},780)`)).width, width);
    await sleep(350);
    const before = await countLeft();
    await ev("toggle('repository',true)");
    await wait("repo()?.includes('Atlas')");
    assert.equal(await countLeft(), before, 'Git details shifted the agent count');
    assert.equal(await ev(`q('[data-git-report=repository]').getBoundingClientRect().right <=
      q('.plug-space-badge').getBoundingClientRect().left && q('.plug-space').scrollWidth <= q('.plug-space').clientWidth + 1`), true);
    assert.equal(await ev(`[...document.querySelectorAll('.plug-pane-header')].every(el =>
      el.scrollWidth<=el.clientWidth+1 && el.querySelector('.plug-pane-tools').getBoundingClientRect().right<=el.getBoundingClientRect().right)`), true);
    await cdp.screenshot(join(run.screensDir, 'reports-' + width + '.png'));
  }
  await ev(`(() => {
    k.patch=patchWorld;
    const [first,second]=document.querySelectorAll('.plug-pane-header');
    const from=first.getBoundingClientRect(), to=second.closest('.plug-pane').getBoundingClientRect();
    const send=(el,type,x,y)=>el.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,buttons:1,bubbles:true,
      cancelable:true,clientX:x,clientY:y}));
    send(first,'pointerdown',from.left+20,from.top+10);
    send(window,'pointermove',to.left+to.width/2,to.top+to.height/2);
    send(window,'pointerup',to.left+to.width/2,to.top+to.height/2);
  })()`);
  await wait("headers()[0].includes('feature/search') && headers()[1].includes('main')");
  assert.equal(await ev('repo()'), labels[0]);
  await ev(`api.movePane(k.getActiveContext().tabEntry.tabKey,'${right.paneId}','${paneId}','center')`);
  await wait("headers()[1].includes('feature/search')");
  await ev("toggle('worktrees',false)");
  await wait("!!repo() && headers()[0].includes('main')");
  await ev("toggle('repository',false)");
  await wait("!repo() && headers()[0].includes('main')");
  await ev("toggle('branch',false)");
  await wait("!repo() && headers()[0]==='src' && headers()[1]==='checkout'");
  await ev("toggle('repository',true)");
  await wait("!!repo() && headers()[0]==='src'");
  await ev("toggle('branch',true)");
  await wait("headers()[1].includes('feature/search')");
  await ev(`api.renameSpace(null,'${spaceId}','Atlas')`);
  await wait("repo()==='↑2 ↓1'");
  await ev(`k.focusPane('${spaceId}','${tabId}','${right.paneId}'); true`);
  git(linked, 'switch', '--detach', '-q');
  const detached = git(linked, 'rev-parse', 'HEAD').slice(0, 8);
  await wait(`headers()[1].endsWith('${detached}')`);
  await ev("api.toggleMod('plugin','git-worktrees')");
  await wait("!repo() && headers()[1]==='checkout'");
  await ev("api.toggleMod('plugin','git-worktrees')");
  await wait(`headers()[1].endsWith('${detached}')`);
  const outside = await launch('tab.new', { spaceId, folder: run.workDir, argv: [process.execPath, '-e',
    "process.stdin.setRawMode(true);process.stdin.on('data',b=>{if(b.includes(120))process.chdir(process.argv[1])});console.log('ready')", src] });
  await ev(`k.focusPane('${spaceId}','${outside.tabId}','${outside.paneId}'); true`);
  await wait("headers().length===1 && headers()[0]==='work'");
  await sleep(450);
  assert.deepEqual(await ev('headers()'), ['work']);
  const change = async (ref, counts) => {
    git(repo, 'branch', '-f', 'tracking', ref);
    git(repo, 'branch', '--set-upstream-to=tracking');
    await ev("toggle('branch',false)");
    await wait("headers()[0]==='src'");
    await ev("toggle('branch',true)");
    await wait(`headers()[0]==='src·main${counts}'`);
  };
  git(repo, 'branch', '--unset-upstream');
  await wait("q('.wterm')?.textContent.includes('ready')");
  await ev(`plug.sendInput('${outside.terminal.address}',[120])`);
  await wait("headers()[0]==='src·main' && !repo()");
  await ev("toggle('repository',false)");
  await change('main', '');
  await change('main~1', '↑1');
  git(repo, 'branch', 'previous', 'main');
  git(repo, 'reset', '--soft', 'main~1');
  await change('previous', '↓1');
  await ev("toggle('repository',true)");
  await wait("repo()==='\u21931'");
  remote = await startIsolatedCore(peer);
  assert.notEqual(remote.manifest.coreId, core.manifest.coreId);
  assert.notEqual(remote.manifest.socketPath, core.manifest.socketPath);
  const connector = join(run.workDir, 'peer.cjs');
  const env = Object.fromEntries(Object.entries(peer.env).filter(([key]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)));
  writeFileSync(connector, `require('node:child_process').spawn('hc.exe',['connect','--session',${JSON.stringify(peer.session)}],
    {env:{...process.env,...${JSON.stringify(env)}},stdio:'inherit',windowsHide:true});`);
  const added = hcCommand(['machine','add','--via',`"${process.execPath}" "${connector}"`,
    '--name','peer','--session',peer.session,'--temp','--json'],run.env);
  assert.equal(added.status,0,added.stderr);
  const machine = JSON.parse(added.stdout);
  assert.equal(machine.id ?? machine.machine?.id,remote.manifest.coreId);
  await wait("k.getState().world.machines.some(m=>m.name==='peer' && m.connected)");
  const other = await launch('space.new', { name:'Peer', folder:src, machine:'peer' });
  await ev(`k.focusPane('peer/${other.spaceId}','${other.tabId}','${other.paneId}'); true`);
  await wait("q('.plug-space.active [data-git-report=repository]')?.textContent.includes('Atlas') && headers()[0]?.includes('main')");
  assert.equal(await ev("k.getActiveContext().address.startsWith('peer/')"),true);
  console.log('PASS Git reports', labels, run.screensDir);
} catch (error) {
  console.error(await host?.cdp.evaluate(`({labels:[repo(),...headers()],reads:reads.slice(-6), errors:k.getState().pluginErrors,
    text:document.body.innerText.slice(0,380)})`));
  throw error;
} finally {
  await host?.close();
  stopIsolatedCore(run);
  if (remote) stopIsolatedCore(peer);
}
