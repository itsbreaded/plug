import { join } from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-copy' });
const fixture = String.raw`
  process.stdin.setRawMode(true);
  process.stdin.on('data', bytes => {
    if (bytes.toString() === 'p') process.stdout.write('\x1b[?1049h\x1b[?1002h\x1b[?1006h\x1b[HFullscreen copy');
    if (bytes.toString() === 'w') process.stdout.write('\x1b]52;c;VGVzdA==\x07DONE');
  });
  process.stdout.write('copy ready');
`;
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev(`(async()=>{window.k=window.__plug.kernel; window.copies=[];
    k.manager.writeClipboard=async text=>{copies.push(text);return true};
    window.addr=(await window.plug.action('space.new',{name:'Copy',folder:${JSON.stringify(run.workDir)},argv:${JSON.stringify(['node','-e',fixture])}})).terminal.address;})()`);
  await cdp.waitFor('k.manager.records.get(addr)?.attached && document.body.textContent.includes("copy ready")');
  await ev("k.manager.focus(addr);window.plug.sendInput(addr,[112])");
  await cdp.waitFor('document.body.textContent.includes("Fullscreen copy")');
  await sleep(350);
  await ev('window.r=k.manager.records.get(addr); window.s=r.surface; true');
  const emit = () => ev('window.plug.sendInput(addr,[119])');
  await emit();
  await cdp.waitFor('document.body.textContent.includes("DONE")');
  assert.deepEqual(await ev('copies'), []);
  await ev('window.__plug.setSettings({terminalClipboardWrites:true})');
  await emit();
  await sleep(350);
  assert.deepEqual(await ev('copies'), ['Test']);
  assert.equal(await ev('s.getMouseTracking()'), 1002);
  const {x,y,w} = await ev(`(()=>{
    const row=[...s.element.querySelectorAll('.term-row')].find(el=>el.textContent.includes('Fullscreen copy'));
    const b=row.getBoundingClientRect();
    return {x:b.left+1,y:b.top+b.height/2,w:s.getCellSize()[0]};
  })()`);
  for (const [type,n] of [['mousePressed',0],['mouseMoved',4],['mouseMoved',10],['mouseReleased',10]]) {
    await cdp.send('Input.dispatchMouseEvent',{type,x:x+w*n,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,modifiers:8});
    await sleep(50);
  }
  for (const type of ['rawKeyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key:'c',code:'KeyC',windowsVirtualKeyCode:67,modifiers:2});
  await sleep(100);
  assert.equal(await ev('s.getSelectionState().text'), 'Fullscreen');
  assert.deepEqual(await ev('copies'), ['Test','Fullscreen']);
  await ev('k.dispatchAction("app.settings")');
  await cdp.waitFor('!!document.querySelector(".plug-settings-tab")');
  await ev(`[...document.querySelectorAll('.plug-settings-tab')].find(t=>t.textContent.trim()==='Terminal').click()`);
  await cdp.waitFor('document.body.textContent.includes("Allow terminal clipboard writes")');
  await emit();
  await cdp.waitFor('document.body.textContent.includes("DONEDONEDONE")');
  assert.deepEqual(await ev('copies'), ['Test','Fullscreen']);
  for (const width of [1400,760]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await sleep(300);
    await cdp.screenshot(join(run.screensDir, 'clipboard-'+width+'.png'));
  }
  console.log('Fullscreen selection and OSC 52 policy passed',run.screensDir);
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
