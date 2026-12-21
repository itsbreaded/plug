import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prepareRun, launchApp, startIsolatedCore, stopIsolatedCore, resultsDir } from './lib-run.mjs';
const run=prepareRun({prefix:'plug-sidebar-drag'});
let core, host;
try {
 core=await startIsolatedCore(run);
 host=await launchApp(run);
 const {cdp}=host;
 const ev=(code)=>cdp.evaluate(code);
 const sidebar='document.querySelector(".plug-sidebar")';
 await cdp.waitFor('!!document.querySelector(".plug-sidebar-resize")');
 await ev('window.__plug.kernel.getApi().spaceNew({name:"Sidebar resize"})');
 await cdp.waitFor('!!document.querySelector(".plug-terminal-host .wterm")');
 await ev(`window.sb=${sidebar}; window.transitions=[]; sb.addEventListener("transitionrun",e=>{if(e.target===sb&&e.propertyName==="width") requestAnimationFrame(()=>transitions.push(sb.getBoundingClientRect().width));}); true`);
 const mouse=(type,x)=>cdp.send('Input.dispatchMouseEvent',{
  type, x, y:180, button:'left', buttons:type==='mouseReleased'?0:1, clickCount:1,
 });
 const width=()=>ev('sb.getBoundingClientRect().width');
 async function headerGesture(selector, dx, opens, cancel=false) {
  const [x,y,left,top]=await ev(`(() => {
    const r=sb.querySelector('${selector}').getBoundingClientRect();
    return [Math.round(r.x+r.width/2), Math.round(r.y+r.height/2), screenX, screenY];
  })()`);
  const send=(type,offset)=>cdp.send('Input.dispatchMouseEvent',{
   type,x:x+offset,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,
  });
  if(cancel) await ev(`sb.querySelector('${selector}').addEventListener('gotpointercapture',
    e=>e.currentTarget.releasePointerCapture(e.pointerId),{once:true}); true`);
  await send('mousePressed',0);
  if(cancel) await send('mouseMoved',1);
  if(dx) await send('mouseMoved',dx);
  // Electron's offscreen renderer always reports (0,0).
  if(!opens && !cancel && run.env.PLUG_BACKGROUND_TEST!=='1')
   await cdp.waitFor(`Math.abs(screenX-(${left+dx}))<=1 && screenY===${top}`);
  await send('mouseReleased',opens||cancel?dx:0);
  if(cancel) assert.deepEqual(await ev('[screenX,screenY]'),[left,top]);
  if(opens==='tool'){
   await cdp.waitFor(`sb.querySelector('${selector}').getAttribute('aria-pressed')==='true'`);
   await send('mousePressed',0);
   await send('mouseReleased',0);
   await cdp.waitFor(`sb.querySelector('${selector}').getAttribute('aria-pressed')==='false'`);
   return;
  }
  if(opens){
   await cdp.waitFor(`!!document.querySelector('${opens}')`);
   assert.deepEqual(await ev('[screenX,screenY]'),[left,top]);
   await cdp.key('Escape','Escape',27);
   await cdp.waitFor(`!document.querySelector('${opens}')`);
  }
  assert.equal(await ev('window.__plug.kernel.getApi().getState().overlay'),null);
  assert.equal(await ev('!!sb.querySelector(".plug-search-bar [aria-pressed=true]")'),false);
 }
 async function drag(target){
  const x=await width();
  // Press just inside the sidebar edge, within the resize handle.
  await mouse('mousePressed',x-2);
  await mouse('mouseMoved',target-2);
  await cdp.waitFor(`sb.classList.contains("resizing") && Math.abs(sb.getBoundingClientRect().width-${target})<2`);
  await mouse('mouseReleased',target-2);
 }
 for (const win of [1400,940]) {
  await ev(`window.plugTest.setWindowSize(${win},800)`);
  await cdp.waitFor(`innerWidth===${win}`);
  assert.deepEqual(await ev('[...document.querySelectorAll(".plug-search-bar button")].map(button => button.title.split(" (")[0])'), ['Search', 'Scheduler', 'Files & Git', 'Settings']);
  assert.ok(await ev(`(() => {
    const bar = getComputedStyle(sb.querySelector('.plug-search-bar'));
    const bounds = sb.querySelector('.plug-search-bar').getBoundingClientRect();
    return bounds.width === sb.clientWidth && bar.borderRadius === '0px' && bar.borderTopWidth === '0px' &&
      bar.borderLeftColor === 'rgba(0, 0, 0, 0)' && bar.opacity === '1' && bar.backgroundColor === 'rgba(0, 0, 0, 0)';
  })()`));
  await headerGesture('.plug-search-logo',10);
  await headerGesture('.plug-search-trigger',-10);
  for(const [tool,dx] of [['Scheduler',10],['Files & Git',-10]]){
   const selector=`.plug-search-bar button[aria-label="${tool}"]`;
   await headerGesture(selector,dx);
   await headerGesture(selector,0,'tool');
  }
  await headerGesture('.plug-search-bar button:last-child',10);
  await headerGesture('.plug-search-trigger',2,'.plug-palette-input');
  await headerGesture('.plug-search-trigger',350,null,true);
  await headerGesture('.plug-search-bar button:last-child',0,'.plug-settings-tab');
  await drag(95);
  await cdp.waitFor('sb.classList.contains("collapsed") && sb.getBoundingClientRect().width===44');
  assert.ok((await ev('transitions.pop()')) > 44);
  await cdp.screenshot(join(resultsDir,`sidebar-drag-collapsed-${win}.png`));
  assert.deepEqual(await ev('[...document.querySelectorAll(".plug-rail button")].map(button => button.title.split(" (")[0])'), ['Search or run', 'Scheduler', 'Files & Git', 'Settings']);
  await headerGesture('.plug-rail button',-10);
  await headerGesture('.plug-rail button',0,'.plug-palette-input');
  await drag(145);
  await cdp.waitFor('!sb.classList.contains("collapsed") && sb.getBoundingClientRect().width===190');
  const tween=await ev('transitions.pop()');
  assert.ok(tween>=145 && tween<190, String(tween));
  await drag(240);
  await cdp.waitFor('!sb.classList.contains("resizing") && sb.getBoundingClientRect().width===240');
  await cdp.screenshot(join(resultsDir,`sidebar-drag-expanded-${win}.png`));
  console.log(win,'drag collapse, drag expand, resize, and header controls verified');
 }
 await ev("document.querySelector('.plug-sidebar-resize').focus()");
 for (const [key, target] of [['ArrowRight',264],['ArrowLeft',240],['ArrowLeft',216],['ArrowLeft',192],
   ['ArrowLeft',190],['ArrowLeft',44],['ArrowRight',190]]) {
  await cdp.key(key,key,key==='ArrowLeft'?37:39);
  await cdp.waitFor(`document.activeElement?.getAttribute('aria-valuenow')==='${target}' && sb.getBoundingClientRect().width===${target}`);
 }
 await ev("sb.querySelector('.plug-search-trigger').focus()");
 assert.ok(await ev("document.activeElement.matches('.plug-search-trigger:focus-visible') && getComputedStyle(document.activeElement).outlineStyle==='solid'"));
 await cdp.key('Enter','Enter',13,{text:'\r'});
 await cdp.waitFor("!!document.querySelector('.plug-palette-input')");
 assert.ok(await ev(`(() => {
   const bar = getComputedStyle(sb.querySelector('.plug-search-bar'));
   const selected = getComputedStyle(sb.querySelector('.plug-space.active'));
   return bar.backgroundColor === selected.backgroundColor && bar.borderLeftColor === selected.borderLeftColor;
 })()`));
 await cdp.screenshot(join(resultsDir,'sidebar-search-active.png'));
 await cdp.key('Escape','Escape',27);
 await cdp.waitFor("!!sb.querySelector('.plug-search-trigger[aria-expanded=false]') && !document.querySelector('.plug-palette-input')");
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 assert.equal(await ev('getComputedStyle(sb).transitionDuration'),'0s');
} finally {
 try { await host?.close(); } finally { if(core) stopIsolatedCore(run); }
}
