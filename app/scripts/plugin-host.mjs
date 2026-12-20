import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { appDir, Cdp, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-plugin-host' });
run.env.PLUG_BACKGROUND_TEST = '1';
const server = createServer((req, res) => {
  res.writeHead(req.headers.authorization === 'Bearer fixture' ? 200 : 401);
  res.end('ISSUE-42');
});
let iso, host;
// Keep unrelated development edits from remounting the Layout during the reload checks.
const entry = join(run.runDir, 'plugin-host.cjs');
fs.cpSync(join(appDir, 'packages', 'default-bundle'), join(run.runDir, 'bundled'), { recursive: true });
fs.writeFileSync(entry, `
  Object.defineProperty(process, 'resourcesPath', { value: ${JSON.stringify(run.runDir)} });
  require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
`);
function install(id, code) {
  const dir = join(run.appHome, 'mods', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(join(dir, 'mod.json'), JSON.stringify({ id }));
  fs.writeFileSync(join(dir, 'main.js'), code);
}
try {
  iso = await startIsolatedCore(run);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  install('a-stalled', 'await new Promise(() => {}); export default {};');
  install('review', `
    export default {
      async activate(ctx) {
        const path = ${JSON.stringify(join(run.workDir, 'plan.md'))};
        await ctx.host.writeText(path, 'draft');
        const plan = await ctx.host.readText(path);
        const response = await ctx.host.request({url:'http://127.0.0.1:${server.address().port}',headers:{Authorization:'Bearer fixture'}});
        const proc = await ctx.host.run(${JSON.stringify(process.execPath)}, ['-e', 'console.log(42)']);
        window.showReview = () => ctx.views.openOverlay('dialog');
        window.result = [plan, response.status, response.body, proc.code, proc.stdout.trim()];
        const id = setInterval(() => window.ticks = (window.ticks || 0) + 1, 25);
        return () => { clearInterval(id); window.cleaned = true; };
      },
      commands: {
        'review.send': {
          title: 'Send review',
          async run({ api, args }) {
            await api.bridge.sendInput(api.getActiveAddress(), new TextEncoder().encode(args));
          }
        }
      },
      panels: {
        dialog: { slot: 'workspace.overlay', render() { return 'Review overlay'; } },
        tools: {
          slot: 'workspace.right', searchIcon: 'file', unframed: true,
          items() { return [{ id: 'notes', title: 'Notes', detail: 'Draft notes' }]; },
          render() { return null; }
        },
        'status.right': {
          render(ctx) {
            const [draft, setDraft] = ctx.React.useState('Plan');
            const panel = ctx.useDetachedWindow({ title: 'Panel', onNativeClose: () => window.nativeCloses++ });
            window.panel = panel;
            const [popup, setPopup] = ctx.React.useState(null);
            const open = () => {
              const win = ctx.openWindow({ title: 'Review' });
              window.popup = win;
              win.addEventListener('pagehide', () => setPopup(null));
              setPopup(win);
            };
            return popup ? ctx.createPortal(ctx.html\`<button onClick=\${() => setDraft('Reviewed')}>\${draft}</button>\`, popup.document.body)
              : ctx.html\`<button id="review" className="plug-btn" onClick=\${open}>\${draft}</button>\`;
          }
        }
      }
    };
  `);
  host = await launchApp(run, { entry });
  const {cdp} = host;
  const wait = (expression) => cdp.waitFor(expression, {label:expression, timeoutMs:7000});
  await wait("document.querySelector('#review') && window.ticks > 1");
  const base = await cdp.evaluate("(async () => (await window.plug.info()).moduleBaseUrl)()");
  fs.writeFileSync(join(run.appHome, 'private.json'), '{}');
  assert.equal((await fetch(base + '/user/private.json')).status, 403);
  assert.equal((await fetch(base + '/user/mods/%2e%2e%2fprivate.json')).status, 403);
  assert.equal((await fetch(base + '/user/mods/review/main.js')).status, 200);
  assert.deepEqual(await cdp.evaluate('window.result'), ['draft',200,'ISSUE-42',0,'42']);
  await cdp.evaluate("window.plug.action('space.new',{name:'Review'})");
  await wait('Object.values(window.__plug.terminalStates().surfaces).some(s=>s.attached)');
  await cdp.evaluate(`window.__plug.dispatchAction('review.send','echo REVIEW_SENT\\r')`);
  await wait("Object.values(window.__plug.terminalStates().surfaces).some(s=>s.state.joinedText.includes('REVIEW_SENT'))");
  const tools = "__plug.kernel.getApi().getPluginViews('workspace.right').filter(v=>v.pluginId==='review')";
  const expected = [{ pluginId:'review', contributionId:'tools', itemId:'notes', title:'Notes',
    detail:'Draft notes', searchIcon:'file', unframed:true, keepMounted:false }];
  assert.deepEqual(await cdp.evaluate(tools), expected);
  assert.ok(await cdp.evaluate(tools + ".every(v=>!('url' in v) && !('render' in v))"));
  assert.equal(await cdp.evaluate("window.showReview()"), true);
  await wait("document.body.innerText.includes('Review overlay')");
  await cdp.evaluate("__plug.setSettings({layout:'minimal'})");
  await wait("__plug.getState().layout.id==='minimal' && !__plug.kernel.getApi().getPluginOverlay()");
  assert.equal(await cdp.evaluate("window.showReview()"), false);
  await wait('Object.values(__plug.terminalStates().surfaces).some(s=>s.attached)');
  await cdp.evaluate("__plug.setSettings({layout:'default'})");
  await wait("!!document.querySelector('#review')");
  assert.deepEqual(await cdp.evaluate(tools), expected);
  for (const width of [1280, 760]) {
    await cdp.evaluate(`window.plugTest.setWindowSize(${width},720)`);
    await sleep(350);
    await cdp.screenshot(join(run.screensDir, width + '.png'));
  }
  const scale = await cdp.evaluate('devicePixelRatio');
  const checkZoom = factor => wait(`Math.abs(devicePixelRatio / ${scale} - ${factor}) < .001 &&
    Math.abs(popup.devicePixelRatio / ${scale} - ${factor}) < .001`);
  await cdp.evaluate('__plug.setSettings({zoom:1.2})');
  await cdp.evaluate("document.querySelector('#review').click()");
  await wait("window.popup?.document.body.innerText === 'Plan'");
  assert.ok(await cdp.evaluate("!window.popup.require && !window.popup.plug"));
  await cdp.evaluate("window.popup.document.querySelector('button').click()");
  await wait("window.popup.document.body.innerText === 'Reviewed'");
  await checkZoom(1.2);
  const pages = await (await fetch('http://127.0.0.1:' + host.cdpPort + '/json/list')).json();
  const guest = new Cdp(pages.find(page => page.type === 'page' && page.url === 'about:blank').webSocketDebuggerUrl);
  await guest.connect();
  const modifier = process.platform === 'darwin' ? 4 : 2;
  try {
    await guest.send('Emulation.setDeviceMetricsOverride', {width: 800, height: 600, deviceScaleFactor: 0, mobile:false});
    await guest.send('Emulation.setFocusEmulationEnabled', {enabled:true});
    await cdp.evaluate("popup.document.body.append(popup.document.createElement('input')); popup.document.querySelector('input').focus({preventScroll:true})");
    for (const [key, code, vk, expected] of [
      ['+', 'Equal', 187, 1.3], ['-', 'Minus', 189, 1.2], ['0', 'Digit0', 48, 1],
      ['+', 'NumpadAdd', 107, 1.1], ['-', 'NumpadSubtract', 109, 1],
      ['=', 'Equal', 187, 1.1], ['0', 'Numpad0', 96, 1],
    ]) {
      await guest.key(key, code, vk, { modifiers:modifier | (key === '+' && code === 'Equal' ? 8 : 0) });
      await checkZoom(expected);
    }
    await cdp.key('+','Equal',187,{ modifiers:modifier | 8 });
    await checkZoom(1.1);
    await cdp.evaluate('__plug.setSettings({zoom:1})');
    await checkZoom(1);
    await cdp.evaluate("popup.document.querySelector('input').remove()");
    console.log('PASS detached zoom at creation, from both keyboards and via settings');
  } finally { guest.close(); }
  // A basic plugin gets the same document defaults and scroll feedback without loading Layout CSS.
  await cdp.evaluate(`{
    const scroller = popup.document.createElement('div');
    scroller.id = 'window-scroll';
    scroller.style.cssText = 'height:60px; overflow:auto';
    scroller.innerHTML = '<div style="height:600px"><input type="checkbox"></div>';
    popup.document.body.append(scroller);
    scroller.scrollTop = 100;
  }`);
  const scroller = "popup.document.getElementById('window-scroll')";
  assert.equal(await cdp.evaluate("popup.getComputedStyle(" + scroller + ", '::-webkit-scrollbar').width"), '11px');
  await wait(scroller + ".classList.contains('plug-scrolling')");
  assert.ok(await cdp.evaluate(`(() => {
    const button = popup.getComputedStyle(popup.document.querySelector('button'));
    const input = popup.getComputedStyle(popup.document.querySelector('input'));
    return button.fontFamily === getComputedStyle(document.body).fontFamily &&
      button.boxSizing === 'border-box' && input.accentColor !== 'auto' &&
      popup.getComputedStyle(popup.document.documentElement).colorScheme === getComputedStyle(document.documentElement).colorScheme;
  })()`));
  await wait('!' + scroller + ".classList.contains('plug-scrolling')");
  await cdp.evaluate(scroller + '.remove()');
  const chrome = 'window.popup.document.body.shadowRoot';
  const caption = chrome + "?.querySelector('.plug-window-caption')";
  await wait(caption + "?.textContent === 'Review'");
  await wait(caption + "?.querySelector('img').naturalWidth > 0");
  assert.ok(await cdp.evaluate("popup.document.querySelector('button').getBoundingClientRect().top >= 38"));
  await cdp.evaluate("window.popup.document.title = 'Edited review'");
  await wait(caption + "?.textContent === 'Edited review'");
  const controls = chrome + ".querySelectorAll('.plug-titlebar-btn')";
  const labels = "Array.from(" + controls + ", el => el.getAttribute('aria-label'))";
  assert.deepEqual(await cdp.evaluate(labels), ['Minimize', 'Maximize', 'Close']);
  const frame = await cdp.evaluate('window.popup.name');
  assert.match(frame, /^plug-panel-/);
  await cdp.evaluate(controls + "[0].dispatchEvent(new popup.PointerEvent('pointerover', { bubbles:true, composed:true }))");
  await wait("popup.document.querySelector('.plug-tooltip:popover-open')?.textContent === 'Minimize'");
  await cdp.evaluate(controls + '[1].click()');
  await wait(labels + "[1] === 'Restore'");
  assert.equal(await cdp.evaluate("(async () => (await plug.isWindowMaximized()).maximized)()"), false);
  await cdp.evaluate(controls + '[1].click()');
  await wait(labels + "[1] === 'Maximize'");
  await cdp.evaluate(controls + '[2].click()');
  await wait("document.querySelector('#review')?.innerText === 'Reviewed'");
  assert.equal(await cdp.evaluate(`(async () => (await plug.windowToggleMaximize(${JSON.stringify(frame)})).ok)()`), false);
  assert.equal(await cdp.evaluate(`(async () => (await plug.setWindowVisible(${JSON.stringify(frame)}, false)).ok)()`), false);
  await cdp.evaluate("window.nativeCloses = 0; window.firstPanel = panel.open(); true");
  await wait("panel.child === firstPanel");
  assert.ok(await cdp.evaluate("panel.open() === firstPanel"));
  await cdp.evaluate('panel.close()');
  await wait("firstPanel.closed && !panel.child");
  assert.equal(await cdp.evaluate('nativeCloses'), 0);
  await cdp.evaluate("window.nextPanel = panel.open(); true");
  await wait("panel.child === nextPanel && nextPanel !== firstPanel");
  await cdp.evaluate("nextPanel.close()");
  await wait("nativeCloses === 1 && !panel.child");
  // Block only the initial entry URL. Chromium caches the failed import by URL.
  const attempts = [];
  const intercept = event => {
    const { method, params } = JSON.parse(event.data);
    if (method !== 'Fetch.requestPaused') return;
    attempts.push(params.request.url);
    const { requestId } = params;
    if (attempts.length === 1) void cdp.send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' });
    else void cdp.send('Fetch.continueRequest', { requestId });
  };
  cdp.ws.addEventListener('message', intercept);
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/mods/transient/main.js*' }] });
  install('transient', 'export default {activate(){window.recoveredEntry=import.meta.url}}');
  await wait('!!window.recoveredEntry');
  assert.match(await cdp.evaluate('window.recoveredEntry'), /main\.js\?retry=1$/);
  await cdp.send('Fetch.disable');
  cdp.ws.removeEventListener('message', intercept);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1], attempts[0] + '?retry=1');
  install('throws', 'window.evaluations=(window.evaluations||0)+1;throw new TypeError("Evaluation failed")');
  await wait("window.__plug.getState().pluginErrors.throws?.includes('Evaluation failed')");
  assert.equal(await cdp.evaluate('window.evaluations'), 1);
  install('other', 'export default {activate(){window.extra=true}}');
  await wait('window.extra');
  assert.equal(await cdp.evaluate("document.querySelector('#review').innerText"), 'Reviewed');
  install('review', 'export default { activate() {throw Error("Bad edit")} }');
  await wait("window.__plug.getState().pluginErrors.review?.includes('Bad edit')");
  assert.equal(await cdp.evaluate("document.querySelector('#review').innerText"), 'Reviewed');
  await cdp.evaluate("document.querySelector('#review').click()");
  await wait("window.popup && !window.popup.closed");
  install('review', 'export default {activate(){window.reloaded=true;return ()=>{window.stopped=true}}}');
  await wait('window.reloaded && window.cleaned && window.popup.closed');
  const ticks = await cdp.evaluate('window.ticks');
  await sleep(100);
  assert.equal(await cdp.evaluate('window.ticks'), ticks);
  await cdp.evaluate("window.__plug.setSettings({disabledMods:['plugin:review']})");
  await wait('window.stopped');
  assert.deepEqual(await cdp.evaluate(tools), []);
  install('slow', 'export default { async activate(ctx) { await new Promise(r => window.resume = r); window.cancelled = ctx.signal.aborted; return () => {window.disposed = true} } }');
  await wait('!!window.resume');
  fs.unlinkSync(join(run.appHome, 'mods', 'slow', 'mod.json'));
  await wait("!window.__plug.getState().mods.plugins.some(p => p.id === 'slow')");
  await sleep(250);
  await cdp.evaluate("window.resume()");
  await wait('window.cancelled && window.disposed');
  assert.ok(await cdp.evaluate('Object.values(window.__plug.terminalStates().surfaces).some(s=>s.attached)'));
  await host.close();
  host = await launchApp(run, {testMode:false});
  assert.ok(await host.cdp.evaluate('!window.__plug && !window.plugTest && !!window.plug'));
  console.log('Plugin broker, windows, lifecycle and debug boundary passed', run.screensDir);
} catch (error) {
  console.error(host?.getOutput().err.slice(-1200));
  throw error;
} finally {
  await host?.close();
  server.close();
  if (iso) await stopIsolatedCore(run);
}
