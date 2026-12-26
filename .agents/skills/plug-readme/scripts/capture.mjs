import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedUsage } from '../../../../app/scripts/usage-fixture.mjs';
import { appDir, hcCommand, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from '../../../../app/scripts/lib-run.mjs';

const run = prepareRun({ prefix: 'plug-showcase', keepScreens: true });
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.GIT_CEILING_DIRECTORIES = run.runDir;
seedUsage(run);
const program = fileURLToPath(new URL('./terminal.cjs', import.meta.url));
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({
  theme: 'dark', sidebarWidth: 288, terminalFontSize: 15, sounds: { enabled: false },
  terminalBackgrounds: { all: { kind: 'image', path: 'bundled:after-hours.jpg', fit: 'app', opacity: .12 } },
  followTerminalBackground: true, spanDetachedWindows: true,
  themeAdjustments: { 'terminal-background': { advanced: true, backgroundHue: 0, backgroundSaturation: 18,
    backgroundBrightness: -28, accentHue: 0, accentSaturation: 53, accentBrightness: -4 } },
}));
function repository(name, branch) {
  const folder = join(run.workDir, name);
  mkdirSync(folder);
  const git = (...args) => execFileSync('git', ['-C', folder, '-c', 'user.name=Demo',
    '-c', 'user.email=demo@example.invalid', ...args], { env: run.env, windowsHide: true });
  git('init', '-q', '-b', 'main');
  const routes = join(folder, 'src', 'search', 'routes.ts');
  const original = `import { showRoutes } from '../map';

export async function search(query: string) {
  const url = '/routes?q=' + encodeURIComponent(query);
  const response = await fetch(url);
  const data = await response.json();
  showRoutes(data.matches);
}
`;
  if (name === 'atlas') {
    writeFileSync(join(folder, 'routes.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Atlas route planner</title>
<style>
  body { margin: 0; padding: 42px; background: #101827; color: #eef3ff; font: 18px system-ui; }
  h1 { margin: 8px 0 24px; font-size: 38px; }
  header, label { color: #9cbbf9; }
  select { font: inherit; padding: 8px; margin-left: 12px; }
  ol { padding: 0; list-style: none; max-width: 540px; }
  li { margin: 10px 0; padding: 14px 18px; border-radius: 8px; background: #1d2c45; }
</style>
<header>Atlas / Route planner</header>
<h1>Find a route</h1>
<label>Destination <select><option>Seattle</option><option>Portland</option></select></label>
<ol aria-live="polite"></ol>
<script>
  const routes = { Seattle: ['Waterfront · 12 min', 'Capitol Hill · 18 min'],
    Portland: ['Pearl District · 9 min', 'St. Johns · 21 min'] };
  const destination = document.querySelector('select');
  function render() {
    document.querySelector('ol').replaceChildren(...routes[destination.value].map(route => {
      const row = document.createElement('li');
      row.textContent = route;
      return row;
    }));
  }
  destination.addEventListener('change', render);
  render();
</script></html>`);
    mkdirSync(join(folder, 'src', 'search'), { recursive:true });
    writeFileSync(routes, original);
    writeFileSync(join(folder, 'src', 'map.ts'), 'export const showRoutes = routes => console.table(routes);\n');
    writeFileSync(join(folder, 'src', 'search', 'fixtures.ts'), '// Test data for simulated route searches\n');
    writeFileSync(join(folder, 'package.json'), JSON.stringify({name:'atlas', private:true, scripts:{dev:'vite', test:'vitest'}}, null, 2));
    writeFileSync(join(folder, 'tsconfig.json'), JSON.stringify({include:['src']}, null, 2));
    writeFileSync(join(folder, 'README.md'), `# Atlas · Route search

Find a route as you type. Only the latest search should update the map.

## Run locally

\`\`\`sh
npm ci
npm run dev
\`\`\`

## Check the results

| Query | Expected result |
| --- | --- |
| Seattle | Show routes near Seattle |
| Portland | Replace the previous results |
| Empty search | Clear the map |

> [!TIP]
> Enable network throttling to reproduce a slow response.
`);
    git('add', 'README.md', 'src', 'package.json', 'tsconfig.json');
  }
  git('commit', '-qm', 'Initial', '--allow-empty');
  git('switch', '-qc', branch);
  git('branch', '--set-upstream-to=main');
  if (name === 'atlas' || name === 'prism') git('commit', '-qm', 'Feature', '--allow-empty');
  if (name === 'relay') {
    git('switch', '-q', 'main');
    git('commit', '-qm', 'Upstream', '--allow-empty');
    git('switch', '-q', branch);
  }
  if (name === 'atlas') {
    writeFileSync(routes, original
      .replace('export async', 'let pending: AbortController | undefined;\n\nexport async')
      .replace('  const response = await fetch(url);', `  pending?.abort();
  pending = new AbortController();
  const response = await fetch(url, {
    signal: pending.signal,
  });`));
    writeFileSync(join(folder, 'src', 'search', 'routes.test.ts'), `import { test, expect } from 'vitest';
import { search } from './routes';
import { mockRoutes, visibleCity } from './fixtures';

test('only the latest search updates the map', async () => {
  mockRoutes({ Seattle: 200, Portland: 10 });
  await Promise.allSettled([search('Seattle'), search('Portland')]);
  expect(visibleCity()).toBe('Portland');
});
`);
    git('add', 'src/search/routes.test.ts');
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
capture: try {
  await connect('build-box', manifest);
  await connect('staging', manifest);
  // The portable build includes the actual Windows CLI.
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
      // Exclude the local checkout path in the repository toolbar.
      const top = '${selector}' === '[data-files-git]' ? Math.ceil(fileControl('workspace-expand').getBoundingClientRect().bottom - y + 6) : 0;
      const bottom = '${selector}' === '.plug-minimal' ? q('.plug-minimal-foot').getBoundingClientRect().height : 0;
      return {x,y:y+top,width,height:height-top-bottom,scale:1};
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
  await wait("api.getState().followingBackground && api.getState().themeAdjustments.backgroundBrightness === -28 && q('.plug-shell > .plug-terminal-backdrop')?.style.backgroundImage.includes('blob:')");
  await wait("document.querySelectorAll('.agents .plug-panel-head [role=meter]').length === 3");
  await shot('workspace');
  if (process.argv.includes('--workspace-only')) break capture;
  await ev("[...document.querySelectorAll('.plug-agent-row')].find(el=>el.textContent.includes('Trace slow requests')).click()");
  await wait("api.getActiveContext().address?.startsWith('staging/') && q('.plug-pane-context')?.textContent.includes('tracing')");
  await wait("q('.wterm')?.textContent.includes('Route lookup')");
  await resize(972, 742);
  await shot('machines');
  await resize(1290, 768);
  await focus();
  await wait("document.querySelectorAll('.plug-pane-header').length===3");
  await resize(1390, 506);
  await ev(`window.fileControl=id=>q('[data-files-id="'+id+'"]'); q('button[aria-label="Files & Git"]').click()`);
  async function clickFileControl(id) {
    const selector = 'fileControl(' + JSON.stringify(id) + ')';
    await wait('!!' + selector);
    await ev(selector + '.click()');
  }
  await clickFileControl('workspace-expand');
  await clickFileControl('source-tree-toggle');
  await wait("!!fileControl('source-changes:folder:src')");
  await clickFileControl('source-changes-src/search/routes.ts');
  await wait("fileControl('git-diff-rows')?.shadowRoot?.textContent.includes('AbortController')");
  await shot('git', '[data-files-git]');
  await resize(1330, 708);
  await clickFileControl('workspace-explorer');
  await clickFileControl('explorer-src');
  await clickFileControl('explorer-src/search');
  await wait("!!fileControl('explorer-src/search/routes.ts') && !!fileControl('explorer-src/search/routes.test.ts')");
  await clickFileControl('explorer-README.md');
  await clickFileControl('markdown-Preview');
  await wait("q('[data-markdown]')?.shadowRoot?.textContent.includes('Portland')");
  await shot('files', '[data-files-git]');
  await clickFileControl('explorer-routes.html');
  await clickFileControl('file-html-pane');
  await wait("!!q('[data-files-git] iframe[srcdoc]')");
  await sleep(500);
  await shot('html', '[data-files-git]');
  await clickFileControl('workspace-close');
  await resize(1290, 1080);
  await ev("api.openOverlay('settings:appearance')");
  await wait("!!q('.plug-theme-adjustments summary')");
  await ev("q('.plug-theme-adjustments summary').click()");
  await wait("!!q('#plug-backgroundHue')");
  await ev("q('.plug-theme-adjustments').closest('.plug-appearance-group').scrollIntoView({block:'start'})");
  await sleep(500);
  const clip = await ev(`(() => {
    const {x,y,width}=q('.plug-appearance .plug-appearance-group').getBoundingClientRect();
    const {bottom}=q('.plug-art-options').getBoundingClientRect();
    const height=bottom-y;
    if (bottom > q('.plug-settings-content').getBoundingClientRect().bottom) throw Error('Clipped theme controls');
    return {x,y,width,height,scale:0.5};
  })()`);
  let index = 0;
  async function frame(count = 1) {
    await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const { data } = await cdp.send('Page.captureScreenshot', { format:'png', fromSurface:true, clip });
    while (count--) writeFileSync(join(run.runDir, 'frame-' + index++ + '.png'), Buffer.from(data, 'base64'));
  }
  await frame(24);
  for (const [axis, end, steps] of [
    ['backgroundHue', 264, 22], ['backgroundSaturation', 50, 7], ['backgroundBrightness', -14, 6],
    ['accentHue', 184, 20], ['accentSaturation', 85, 5], ['accentBrightness', 6, 5],
  ]) {
    const start = await ev('api.getState().themeAdjustments.' + axis);
    for (let i = 1; i <= steps; i++) {
      const value = Math.round(start + (end - start) * i / steps);
      await ev(`(() => {
        const slider=q('#plug-${axis}');
        slider.value=${value};
        slider.dispatchEvent(new Event('input',{bubbles:true}));
        return true;
      })()`);
      await wait('api.getState().themeAdjustments.' + axis + '===' + value);
      await frame(i === steps ? 4 : 1);
    }
  }
  await frame(16);
  await ev("q('.plug-hue-reset-all').click()");
  await wait("q('.plug-hue-reset-all').disabled");
  await frame(5);
  execFileSync('ffmpeg', ['-loglevel','error','-framerate','12','-i','frame-%d.png',
    '-filter_complex','split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
    '-loop','0',join(run.screensDir, 'adjustments.gif')], { cwd:run.runDir, windowsHide:true });
  await ev("api.openOverlay(null)");
  await resize(620, 730);
  await ev("api.setSettings({layout:'minimal'})");
  await wait("q('.plug-minimal .wterm')?.textContent.includes('Cancel stale')");
  await shot('terminals', '.plug-minimal');
} catch (error) {
  if (host) await host.cdp.screenshot(join(run.screensDir, 'debug.png')).catch(()=>{});
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
  for (const peer of peers) await stopIsolatedCore(peer);
}
