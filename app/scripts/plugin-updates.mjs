// Real Plugin contexts, IPC, a local HTTP origin and a disposable core.
import { transform } from 'esbuild';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-plugin-updates' });
run.env.PLUG_BACKGROUND_TEST = '1';
const directory = join(run.appHome, 'mods', 'observer');
fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(join(directory, 'mod.json'), '{"id":"observer","title":"Observer"}');
fs.writeFileSync(join(directory, 'main.js'), `
  export default {
    settings: [
      {key:'watch',type:'boolean',label:'Watch changes',default:false},
      {key:'choice',type:'select',label:'Choice',default:'a',options:[{value:'a',label:'A'}]},
      {key:'name',type:'string',label:'Name',default:'Example'},
      {key:'limit',type:'number',label:'Limit',default:10},
      {key:'notes',type:'textarea',label:'Notes',default:'Example'},
    ].map(f => ({...f,description:'Help for '+f.key})),
    start(ctx) {
      window.observer = ctx;
      window.tools = [];
    },
    panels: {
      reports: {
        slot: 'workspace.right',
        items: () => window.tools,
        render: (ctx, p) => ctx.React.createElement('input', {
          id:'report', 'data-item':p.itemId, 'aria-label':'Report draft', 'data-plug-pane-focus':'',
        }),
      },
    },
  };
`);
const received = new Set(), closed = new Set();
const server = createServer((req, res) => {
  received.add(req.url);
  res.once('close', () => closed.add(req.url));
  if (req.url === '/ok') res.end('ready');
  else res.write('waiting');
});
let host;
async function expectOrigin(set, path) {
  for (let i = 0; i < 100 && !set.has(path); i++) await sleep(25);
  assert.ok(set.has(path), 'Expected origin event for ' + path);
}
await startIsolatedCore(run);
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  host = await launchApp(run, { packaged: process.argv[2] && resolve(process.argv[2]) });
  const ev = expr => host.cdp.evaluate(expr);
  const wait = expr => host.cdp.waitFor(expr, { label: expr, timeoutMs: 12000 });
  await wait('!!window.observer && !!document.querySelector(".plug-shell")');
  assert.deepEqual(await ev(`(async () => {
    const child = await observer.host.spawn('@plug/node', ['-e', 'process.stdin.pipe(process.stdout)']);
    await child.write(new TextEncoder().encode('embedded'));
    await child.end();
    let text = '';
    for await (const chunk of child.output) text += new TextDecoder().decode(chunk.bytes);
    return [text, (await child.completed).code];
  })()`), ['embedded', 0]);
  await ev(`window.request = (path, opts) => observer.host.request({
    url:'http://127.0.0.1:${server.address().port}' + path, ...opts
  }).then(r => r.body, e => e.name + ' ' + e.message);
  window.controller = new AbortController();
  window.job = request('/cancel', { signal:controller.signal, timeoutMs:10000 });
  void 0`);
  await expectOrigin(received, '/cancel');
  await ev("window.sibling = request('/ok'); controller.abort()");
  assert.match(await ev('job'), /^AbortError/);
  assert.equal(await ev('sibling'), 'ready');
  assert.match(await ev("request('/skip', {signal:controller.signal})"), /^AbortError/);
  assert.equal(received.has('/skip'), false);
  await expectOrigin(closed, '/cancel');
  assert.match(await ev("request('/deadline', {timeoutMs:500})"), /timed out/);
  await expectOrigin(closed, '/deadline');
  assert.equal(await ev("request('/ok')"), 'ready');

  await ev(`window.api = __plug.kernel.getApi();
    window.updates = []; window.secondary = [];
    window.stopSettings = observer.onSettingsChange(keys => updates.push([keys, observer.getSetting(keys[0])]));
    observer.onSettingsChange(() => { throw Error('fixture listener failure'); });
    observer.onSettingsChange(keys => secondary.push(keys));
    api.openOverlay('settings:plugins')`);
  const gear = "document.querySelector('[data-plugin-id=observer] .plug-plugin-gear')";
  await wait('!!' + gear);
  await ev(gear + '.click()');
  const check = 'document.querySelector(\'[data-setting-key="watch"] input\')';
  await wait('!!' + check);
  for (const key of ['watch','choice','name','limit','notes']) {
    assert.equal(await ev(`document.querySelector('[data-setting-key="${key}"] .plug-hint')?.innerText`),'Help for '+key);
  }
  for (const width of [1280,680]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride',{width,height:820,deviceScaleFactor:1,mobile:false});
    await host.cdp.screenshot(join(run.screensDir,'field-help-'+width+'.png'));
  }
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await ev(`{
    window.rejectedWrites = 0;
    window.captureWrite = e => { if(e.reason?.message==='fixture failure') rejectedWrites++; };
    window.addEventListener('unhandledrejection',captureWrite);
    const save = api.setPluginSetting;
    window.failedWrites = 0;
    api.setPluginSetting = async () => { failedWrites++; throw Error('fixture failure'); };
    ${check}.click();
    api.setPluginSetting = save;
  }`);
  await sleep(100);
  assert.deepEqual(await ev('[failedWrites,rejectedWrites]'),[1,0]);
  await ev("window.removeEventListener('unhandledrejection',captureWrite)");
  await ev(check + '.click()');
  await wait('updates.length === 1');
  await ev("api.openOverlay(null); stopSettings(); stopSettings()");
  await ev("observer.setSetting('watch', true)");
  await ev("api.setPluginSetting('other', 'watch', false)");
  await ev("observer.setSetting('record', { nested: [1] })");
  await ev("observer.setSetting('record', { nested: [1] })");
  assert.deepEqual(await ev('updates'), [[['watch'], true]]);
  assert.deepEqual(await ev('secondary'), [['watch'], ['record']]);

  const update = async tools => {
    const delta = await ev(`(async () => {
      const before = __plug.getState().pluginRevision;
      window.tools = ${JSON.stringify(tools)};
      observer.views.refreshItems();
      observer.views.refreshItems();
      await Promise.resolve();
      return __plug.getState().pluginRevision - before;
    })()`);
    assert.equal(delta, 1);
  };
  const item = { id: 'one', title: 'Dynamic report' };
  await update([item]);
  await wait('!!document.querySelector(\'.plug-tools [title="Dynamic report"]\')');
  assert.ok(await ev("observer.views.openWorkspace('reports', 'one')"));
  await wait('!!document.querySelector("#report")');
  await ev("window.draft = document.querySelector('#report'); draft.value = 'keep me'");
  await update([{ id: 'two', title: 'Second report' }, { ...item, title: 'Updated report' }]);
  await wait('!!document.querySelector(\'.plug-tools [title="Updated report"]\')');
  assert.ok(await ev("draft === document.querySelector('#report') && draft.value === 'keep me'"));
  for (const width of [1280, 680]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await wait('document.querySelector("#report").getClientRects().length > 0');
    await host.cdp.screenshot(join(run.screensDir, 'reports-' + width + '.png'));
  }
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await update([]);
  await wait('!document.querySelector("#report") && !document.querySelector(\'.plug-tools [title="Updated report"]\')');
  assert.equal(await ev("observer.views.openWorkspace('reports', 'one')"), false);

  // Compile the actual optional template from the selected profile with a developer tool.
  const summary = join(run.appHome, 'mods', 'terminal-summary');
  const source = fs.readFileSync(join(run.appHome, '.plug/templates/plugin/service.example.ts'), 'utf8');
  const { code } = await transform(source, { loader: 'ts', format: 'esm' });
  fs.mkdirSync(summary);
  fs.writeFileSync(join(summary, 'main.js'), code);
  fs.writeFileSync(join(summary, 'mod.json'), '{"id":"terminal-summary","title":"Terminal summary"}');
  await wait('!!document.querySelector(".plug-plugin-bottom pre")');
  await ev("window.plug.action('space.new',{name:'Output events'})");
  await wait("observer.api.getActiveAddress() && observer.terminal.read(observer.api.getActiveAddress()).status === 'ready'");
  await ev(`window.addr = observer.api.getActiveAddress();
    window.markers = []; window.wrong = 0; window.retired = 0;
    observer.terminal.onOutput('missing-address', () => wrong++);
    observer.terminal.onOutput(addr, async () => { throw Error('fixture output failure'); });
    window.stopOutput = observer.terminal.onOutput(addr, event => {
      const read = observer.terminal.read(event.address);
      if (read.instanceId === event.instanceId && read.rows.some(row => row.text.includes('FIRST_MARKER'))) markers.push(event);
    });
    window.sendMarker = text => observer.api.bridge.sendInput(addr, new TextEncoder().encode('echo ' + text + '\\r'));
    sendMarker('FIRST_MARKER')`);
  await wait('markers.length > 0');
  await wait("document.querySelector('.plug-plugin-bottom pre')?.textContent.includes('FIRST_MARKER')");
  assert.deepEqual(Object.keys(await ev('markers[0]')).sort(), ['address', 'instanceId']);
  const count = await ev('stopOutput(); stopOutput(); markers.length');
  await ev("sendMarker('SECOND_MARKER')");
  await wait("observer.terminal.read(addr).rows.some(row => row.text.includes('SECOND_MARKER'))");
  await sleep(100);
  assert.equal(await ev('markers.length'), count);
  assert.equal(await ev('wrong'), 0);
  await ev(`window.old = observer;
    old.terminal.onOutput(addr, () => { if (old.signal.aborted) retired++; });
    old.onSettingsChange(() => retired++);
    window.pending = request('/retire');
    void 0`);
  await expectOrigin(received, '/retire');
  assert.equal((await ev("__plug.reloadPlugin('observer')")).status, 'ready');
  await expectOrigin(closed, '/retire');
  assert.match(await ev('pending'), /^AbortError/);
  assert.ok(await ev("old !== observer && old.signal.aborted"));
  await ev("observer.setSetting('watch', false)");
  await ev("window.fresh = false; observer.terminal.onOutput(addr, () => { fresh = observer.terminal.read(addr).rows.some(row => row.text.includes('FINAL_MARKER')) }); sendMarker('FINAL_MARKER')");
  await wait('fresh');
  await wait("document.querySelector('.plug-plugin-bottom pre')?.textContent.includes('FINAL_MARKER')");
  assert.equal(await ev('retired'), 0);
  assert.deepEqual(await ev('secondary'), [['watch'], ['record']]);
  assert.ok(await ev("(() => {try { old.views.refreshItems(); return false; } catch { return true; }})()"));
  assert.doesNotMatch(host.getOutput().err, /Error occurred in handler for 'plug:host'/);
  console.log('Plugin cancellation, settings, dynamic views and output passed', run.runDir);
} finally {
  await host?.close();
  server.close();
  server.closeAllConnections();
  await stopIsolatedCore(run);
}
