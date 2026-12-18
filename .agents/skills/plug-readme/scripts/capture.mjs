import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appDir, hcCommand, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from '../../../../app/scripts/lib-run.mjs';

const run = prepareRun({ prefix: 'plug-showcase' });
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.GIT_CEILING_DIRECTORIES = run.runDir;
const program = fileURLToPath(new URL('./terminal.cjs', import.meta.url));
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({
  theme: 'dark', sidebarWidth: 302, terminalFontSize: 15, sounds: { enabled: false },
}));
function repository(name, branch) {
  const folder = join(run.workDir, name);
  mkdirSync(folder);
  const git = (...args) => execFileSync('git', ['-C', folder, '-c', 'user.name=Demo',
    '-c', 'user.email=demo@example.invalid', ...args], { env: run.env, windowsHide: true });
  git('init', '-q', '-b', 'main');
  git('commit', '-qm', 'Initial', '--allow-empty');
  git('switch', '-qc', branch);
  git('branch', '--set-upstream-to=main');
  if (name === 'atlas' || name === 'prism') git('commit', '-qm', 'Feature', '--allow-empty');
  if (name === 'relay') {
    git('switch', '-q', 'main');
    git('commit', '-qm', 'Upstream', '--allow-empty');
    git('switch', '-q', branch);
  }
  return folder;
}
// Exercise core's real machine transport without an SSH account or personal configuration.
const peers = [];
async function connect(name, primary) {
  const peer = prepareRun({ prefix: 'plug-demo-peer' });
  const { manifest } = await startIsolatedCore(peer);
  peers.push(peer);
  assert.notEqual(manifest.coreId, primary.coreId);
  assert.notEqual(manifest.socketPath, primary.socketPath);
  const connector = join(run.workDir, name + '.cjs');
  const env = Object.fromEntries(Object.entries(peer.env).filter(([key]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)));
  writeFileSync(connector, `require('node:child_process').spawn('hc.exe',['connect','--session',${JSON.stringify(peer.session)}],
    {env:{...process.env,...${JSON.stringify(env)}},stdio:'inherit',windowsHide:true});`);
  const added = hcCommand(['machine','add','--via',`"${process.execPath}" "${connector}"`,
    '--name',name,'--session',peer.session,'--temp','--json'],run.env);
  assert.equal(added.status, 0, added.stderr);
  const machine = JSON.parse(added.stdout);
  assert.equal(machine.id ?? machine.machine?.id, manifest.coreId);
}
let host;
console.log(run.screensDir);
const { manifest } = await startIsolatedCore(run);
try {
  await connect('build-box', manifest);
  await connect('staging', manifest);
  // The portable build includes the actual Windows CLI and startup launchers.
  run.versions = { electronPath: join(appDir, 'dist', 'Plug-win32-x64', 'Plug.exe') };
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code, { label: code, timeoutMs: 24000 });
  const shot = async (name, selector) => {
    await ev('document.fonts.ready.then(()=>true)');
    await ev("document.querySelectorAll('.plug-toast-close').forEach(b=>b.click())");
    await wait("!q('.plug-toast')");
    await sleep(950);
    const path = join(run.screensDir, name + '.png');
    if (!selector) return cdp.screenshot(path);
    const clip = await ev(`(() => {
      const {x,y,width,height}=q('${selector}').getBoundingClientRect();
      return {x,y,width,height,scale:1};
    })()`);
    const { data } = await cdp.send('Page.captureScreenshot', { format:'png', fromSurface:true, clip });
    writeFileSync(path, Buffer.from(data,'base64'));
  };
  const resize = (width, height) => cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 2, mobile: false,
  });
  await resize(1290, 768);
  await ev('window.api=__plug.kernel.getApi(); window.q=s=>document.querySelector(s); true');
  const launch = (action, args, scene, title, app = '', state = '') =>
    ev('plug.action(' + JSON.stringify(action) + ',' + JSON.stringify({
      ...args, argv: [process.execPath, program, scene, app, state, title],
    }) + ')');
  await wait("['build-box','staging'].every(name=>__plug.kernel.getState().world.machines.some(m=>m.name===name && m.connected))");
  for (const [name, repo, branch, app, state, label, machine] of [
    ['UI-26 Tokens', 'prism', 'tokens', 'claude', 'blocked', 'Review color tokens'],
    ['API-81 Tracing', 'relay', 'tracing', 'codex', 'working', 'Trace slow requests', 'staging'],
    ['Documentation', 'docs', 'guides', 'pi', 'done', 'Write quickstart'],
    ['Mobile client', 'trail', 'offline', 'claude', 'working', 'Cache map tiles', 'build-box'],
    ['Infrastructure', 'ops', 'deploy', '', '', 'Deploy', 'build-box'],
  ]) {
    await launch('space.new', { name, machine, folder: repository(repo, branch) }, repo === 'relay' ? 'trace' : '', label, app, state);
  }
  const folder = repository('atlas', 'feat/search');
  const { spaceId, tabId, paneId } = await launch('space.new', { name: 'MAP-42 Route search', folder },
    'code', 'Cancel stale requests', 'codex', 'working');
  await wait("document.querySelectorAll('.plug-space').length===6");
  await ev("[...document.querySelectorAll('.plug-space')].find(el=>el.textContent.includes('Route search')).click()");
  await wait('api.getActiveContext().spaceEntry?.space.name==="MAP-42 Route search"');
  const key = await ev('api.getActiveContext().spaceEntry.key');
  await ev('api.renameTab(null,' + [spaceId, tabId, 'Search'].map(s=>JSON.stringify(s)).join(',') + ')');
  for (const name of ['Server', 'Git']) await launch('tab.new', { spaceId, folder, name }, '', name);
  const focus = () => ev('api.focusPane(' + [key, tabId, paneId].map(s=>JSON.stringify(s)).join(',') + ')');
  await focus();
  const right = await launch('pane.split', { spaceId, tabId, paneId, direction: 'right', folder }, 'tests', 'Test suite');
  await launch('pane.split', { spaceId, tabId, paneId: right.paneId, direction: 'down', folder }, 'service', 'Dev server');
  await focus();
  await wait("document.querySelectorAll('.plug-pane-header').length===3 && document.querySelectorAll('.plug-agent-row').length>=4");
  await wait("document.querySelectorAll('[data-git-report=repository]').length===6");
  await wait("q('.plug-pane-context')?.textContent.includes('feat/search')");
  await wait("['Cancel stale', '42 passed', 'Latency'].every(s=>document.body.textContent.includes(s))");
  await ev("api.toggleMod('plugin','jira')");
  await wait("__plug.kernel.plugins.has('jira')");
  await ev(`(async()=>{
    const {ctx, module}=__plug.kernel.plugins.get('jira');
    ctx.host.request=async({url})=>{
      const [name,key]=url.includes('UI-26') ? ['In review','indeterminate'] :
        url.includes('API-81') ? ['To do','new'] : ['In progress','indeterminate'];
      return {status:200,body:JSON.stringify({fields:{status:{name,statusCategory:{key}}}})};
    };
    await ctx.secrets.set('https://example.invalid/demo@example.invalid','fixture');
    await ctx.setSetting('connection',{site:'https://example.invalid',email:'demo@example.invalid'});
    module.start(ctx);
  })()`);
  await wait("document.querySelectorAll('.plug-space-badge').length===3 && document.querySelectorAll('.plug-machine-head').length===3");
  await shot('workspace');
  await ev("[...document.querySelectorAll('.plug-agent-row')].find(el=>el.textContent.includes('Trace slow requests')).click()");
  await wait("api.getActiveContext().address?.startsWith('staging/') && q('.plug-pane-context')?.textContent.includes('tracing')");
  await wait("q('.wterm')?.textContent.includes('Route lookup')");
  await resize(972, 742);
  await shot('machines');
  await shot('tickets', '.plug-sidebar-panel.spaces');
  await resize(1290, 768);
  await focus();
  await wait("document.querySelectorAll('.plug-pane-header').length===3");
  await ev("api.openOverlay('palette')");
  await wait("!!q('.plug-palette-input')");
  await ev("const input=q('.plug-palette-input');input.value='search';input.dispatchEvent(new Event('input',{bubbles:true}));true");
  await wait("!!q('.plug-palette-item')");
  await shot('palette', '.plug-palette');
  await ev("api.openOverlay('settings:plugins')");
  await wait("!!q('[data-plugin-id=jira]')");
  await shot('plugins', '.settings-modal');
  await resize(1290, 1080);
  for (const [id, name] of [['harness-support','startup'], ['session-restoration','recovery']]) {
    await ev(`q('[data-plugin-id="${id}"] .plug-plugin-info-button').click()`);
    await wait("!!q('dialog.plug-plugin-info[open]')");
    if (name === 'startup') {
      await ev("q('dialog.plug-plugin-info summary').click()");
      await wait("q('dialog.plug-plugin-info').textContent.includes('Start a new conversation')");
    }
    else await wait("q('dialog.plug-plugin-info').textContent.includes('staging/')");
    await shot(name, '.plug-plugin-info');
    await ev("q('dialog.plug-plugin-info').close()");
    await wait("!q('dialog.plug-plugin-info')");
  }
  for (const [id, title, scene] of [['git-worktrees','Git','git'], ['jira','Jira','jira'], ['mod-compat','Mod Compatibility','compat']]) {
    if (id === 'mod-compat') {
      await ev("api.toggleMod('plugin','mod-compat')");
      await wait("!!q('[data-plugin-id=mod-compat] .plug-plugin-gear')");
    }
    await ev(`q('[data-plugin-id="${id}"] .plug-plugin-gear').click()`);
    const selector = `section[aria-label="${title} settings"]`;
    await wait(`!!q('${selector}')`);
    await shot(scene, selector);
    await ev(`q('${selector} h3 button.plug-btn').click()`);
    await wait("!!q('[data-plugin-id=jira]')");
  }
} catch (error) {
  if (host) await host.cdp.screenshot(join(run.screensDir, 'debug.png')).catch(()=>{});
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
  for (const peer of peers) await stopIsolatedCore(peer);
}
