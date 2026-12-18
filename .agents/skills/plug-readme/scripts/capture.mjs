import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from '../../../../app/scripts/lib-run.mjs';

const run = prepareRun({ prefix: 'plug-showcase' });
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.GIT_CEILING_DIRECTORIES = run.runDir;
const program = fileURLToPath(new URL('./terminal.cjs', import.meta.url));
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({
  theme: 'dark', sidebarWidth: 272, terminalFontSize: 15, sounds: { enabled: false },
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
let host;
console.log(run.screensDir);
await startIsolatedCore(run);
try {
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
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1260, height: 768, deviceScaleFactor: 2, mobile: false,
  });
  await ev('window.api=__plug.kernel.getApi(); window.q=s=>document.querySelector(s); true');
  const launch = (action, args, scene, title, app = '', state = '') =>
    ev('plug.action(' + JSON.stringify(action) + ',' + JSON.stringify({
      ...args, argv: [process.execPath, program, scene, app, state, title],
    }) + ')');
  for (const [name, repo, branch, app, state, label] of [
    ['Design system', 'prism', 'tokens', 'claude', 'blocked', 'Review color tokens'],
    ['API gateway', 'relay', 'tracing', 'codex', 'working', 'Trace slow requests'],
    ['Documentation', 'docs', 'guides', 'pi', 'done', 'Write quickstart'],
    ['Mobile client', 'trail', 'offline', 'claude', 'working', 'Cache map tiles'],
    ['Infrastructure', 'ops', 'deploy', '', '', 'Deploy'],
  ]) {
    await launch('space.new', { name, folder: repository(repo, branch) }, '', label, app, state);
  }
  const folder = repository('atlas', 'feat/search');
  const { spaceId, tabId, paneId } = await launch('space.new', { name: 'Route search', folder },
    'code', 'Cancel stale requests', 'codex', 'working');
  await wait("document.querySelectorAll('.plug-space').length===6");
  await ev("[...document.querySelectorAll('.plug-space')].find(el=>el.textContent.includes('Route search')).click()");
  await wait('api.getActiveContext().spaceEntry?.space.name==="Route search"');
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
  await shot('workspace');
  await ev("api.openOverlay('palette')");
  await wait("!!q('.plug-palette-input')");
  await ev("const input=q('.plug-palette-input');input.value='search';input.dispatchEvent(new Event('input',{bubbles:true}));true");
  await wait("!!q('.plug-palette-item')");
  await shot('palette', '.plug-palette');
  await ev("api.openOverlay('settings:plugins')");
  await wait("!!q('[data-plugin-id=jira]')");
  await shot('plugins', '.settings-modal');
} catch (error) {
  if (host) await host.cdp.screenshot(join(run.screensDir, 'debug.png')).catch(()=>{});
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
