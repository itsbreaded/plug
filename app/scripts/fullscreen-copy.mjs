import { join } from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-copy' });
const fixture = String.raw`
  process.stdin.setRawMode(true);
  let reports = '';
  process.stdin.on('data', bytes => {
    reports += bytes.toString();
    if (bytes[0] === 3) process.stdout.write('\x1b]52;c;VGVzdA==\x07GOT03');
    if (reports.includes('\x1b[<0;11;1m')) {
      process.stdout.write('\x1b]52;c;Q2hpbGQ=\x07');
      reports = '';
    }
    if (bytes.toString() === 'p') process.stdout.write('\x1b[?1049h\x1b[?1003h\x1b[?1006h\x1b[HFullscreen copy');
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
  await ev("k.manager.focus(addr);window.r=k.manager.records.get(addr); window.s=r.surface; true");
  assert.equal(await ev('s.core.usingAltScreen()'), false);
  assert.equal(await ev('s.getMouseTracking()'), 0);
  for (const type of ['rawKeyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key:'c',code:'KeyC',windowsVirtualKeyCode:67,modifiers:2});
  await cdp.waitFor('document.body.textContent.includes("GOT03")');
  assert.deepEqual(await ev('copies'), []);
  await ev("window.plug.sendInput(addr,[112])");
  await cdp.waitFor('document.body.textContent.includes("Fullscreen copy")');
  await sleep(350);
  const emit = () => ev('window.plug.sendInput(addr,[119])');
  await emit();
  await cdp.waitFor('document.body.textContent.includes("DONE")');
  assert.deepEqual(await ev('copies'), []);
  assert.equal(await ev('s.getMouseTracking()'), 1003);
  const {x,y,w} = await ev(`(()=>{
    const row=[...s.element.querySelectorAll('.term-row')].find(el=>el.textContent.includes('Fullscreen copy'));
    const b=row.getBoundingClientRect();
    return {x:b.left+1,y:b.top+b.height/2,w:s.getCellSize()[0]};
  })()`);
  const drag = async modifiers => {
    for (const [type,n] of [['mousePressed',0],['mouseMoved',4],['mouseMoved',10],['mouseReleased',10]]) {
      await cdp.send('Input.dispatchMouseEvent',{type,x:x+w*n,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,modifiers});
      if (type !== 'mouseReleased') await sleep(50);
    }
  };
  const copy = async () => {
    for (const type of ['rawKeyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key:'C',code:'KeyC',windowsVirtualKeyCode:67,modifiers:10});
    await sleep(100);
  };
  await ev(`window.inputs=[];s.onHumanInput(bytes=>inputs.push(String.fromCharCode(...bytes)));true`);
  const hover = n => cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+w*n,y,buttons:0,button:'none'});
  // An all-motion report immediately after release must not clear the local range.
  await drag(8);
  await hover(12);
  await cdp.waitFor('copies.length===1');
  assert.equal(await ev('s.getSelectionState().text'), 'Fullscreen');
  assert.deepEqual(await ev('inputs'), ['\x1b[<35;13;1M']);
  await copy();
  assert.deepEqual(await ev('copies'), ['Fullscreen','Fullscreen']);
  await ev('k.manager.clearSelection(addr);k.manager.focus(addr);inputs.length=0');
  // Unmodified mouse reporting is owned by the child. Its selection may
  // differ from the grid, so assert the application's own OSC 52 text.
  await drag(0);
  await hover(14);
  await cdp.waitFor('copies.length===3');
  assert.deepEqual(await ev('inputs'), ['\x1b[<0;1;1M','\x1b[<32;5;1M','\x1b[<32;11;1M','\x1b[<0;11;1m','\x1b[<35;15;1M']);
  assert.deepEqual(await ev('copies'), ['Fullscreen','Fullscreen','Child']);
  // A second, unsolicited write cannot reuse the drag.
  await emit();
  await cdp.waitFor('document.body.textContent.includes("DONEDONE")');
  assert.equal(await ev('copies.length'), 3);
  await ev('k.dispatchAction("app.settings")');
  await cdp.waitFor('!!document.querySelector(".plug-settings-tab")');
  await ev(`[...document.querySelectorAll('.plug-settings-tab')].find(t=>t.textContent.trim()==='Appearance').click()`);
  await cdp.waitFor('!!document.querySelector(".plug-appearance .plug-font-trigger")');
  assert.equal(await ev('document.body.textContent.includes("Copy on select") || document.body.textContent.includes("Allow terminal clipboard writes")'), false);
  await emit();
  await cdp.waitFor('document.body.textContent.includes("DONEDONEDONE")');
  assert.deepEqual(await ev('copies'), ['Fullscreen','Fullscreen','Child']);
  for (const width of [1400,760]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await sleep(300);
    await cdp.screenshot(join(run.screensDir, 'clipboard-'+width+'.png'));
  }
  console.log('Fullscreen selection and OSC 52 policy passed',run.screensDir);
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
