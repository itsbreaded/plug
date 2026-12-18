import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-wheel' });
const fixture = String.raw`
  process.stdin.setRawMode(true);
  process.stdin.on('data', () => {});
  process.stdout.write('wheel history\r\n'.repeat(200) + 'wheel ready');
`;
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const ev = (expr) => cdp.evaluate(expr);
  await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev('window.k=window.__plug.kernel; k.getApi().spaceNew({name:"Wheel"})');
  await cdp.waitFor('k.getActiveContext().spaceEntry?.space.name==="Wheel"');
  await ev(`k.dispatchAction('pane.split:right',{argv:${JSON.stringify(['node', '-e', fixture])}})`);
  await cdp.waitFor('document.body.textContent.includes("wheel ready")');
  await ev(`window.s=k.manager.records.get(k.getActiveContext().address).surface;
    window.el=s.element; window.reports=[];
    s.onHumanInput(b=>reports.push(String.fromCharCode(...b)));
    window.point=()=>{
      const {left,top}=el.querySelector('.term-row:not(.term-scrollback-row)').getBoundingClientRect();
      const [w,h]=s.getCellSize();
      return {x:left+w*3.5,y:top+h*2.5};
    };
    window.spin=(deltaY,deltaMode=1,extra={})=>{
      const {x,y}=point();
      el.dispatchEvent(new WheelEvent('wheel',{clientX:x,clientY:y,bubbles:true,cancelable:true,
        deltaY,deltaMode,...extra}));
    }; true`);
  const write = async (sequence) => {
    await ev(`s.write(${JSON.stringify(sequence)})`);
    await sleep(100);
  };
  const take = () => ev('reports.splice(0)');
  await sleep(350);
  const distance = await ev('(()=>{const y=el.scrollTop;spin(-5);return (y-el.scrollTop)/s.getCellSize()[1]})()');
  assert.ok(Math.abs(distance-5)<0.1, 'history moved ' + distance);
  await write('\x1b[?1000h\x1b[?1006h');
  await ev('spin(-3);spin(20);true');
  assert.deepEqual(await take(), [], 'history stays local');
  await write('\x1b[?1049h\x1b[?1000h\x1b[?1006h');
  const up = '\x1b[<64;4;3M';
  for (const zoom of [1,1.1]) {
    await ev(`k.setSettings({zoom:${zoom}})`);
    await sleep(400);
    const pos = await ev('point()');
    await cdp.send('Input.dispatchMouseEvent', {type:'mouseWheel', ...pos, deltaX:0, deltaY:-500/3});
    await sleep(150);
    const actual = await take();
    console.log('zoom', zoom, 'wheel batch', actual);
    assert.deepEqual(actual, [up.repeat(5)]);
  }
  await ev('spin(0.25);spin(0.25);spin(0.5);spin(3,1,{ctrlKey:true});true');
  assert.deepEqual(await take(), ['\x1b[<65;4;3M','\x1b[<81;4;3M'.repeat(3)]);
  await write('\x1b[?1006l');
  await ev('spin(-3);true');
  assert.deepEqual(await take(), ['\x1b[M`$#'.repeat(3)]);
  await write('\x1b[?1000l\x1b[?1l');
  await ev('spin(-3);true');
  assert.deepEqual(await take(), ['\x1b[A'.repeat(3)]);
  await write('\x1b[?1h');
  await ev('spin(2);true');
  assert.deepEqual(await take(), ['\x1bOB'.repeat(2)]);
  console.log('history, SGR, X10, modifiers, fractional input and alternate arrows passed');
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
