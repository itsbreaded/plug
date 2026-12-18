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
  const expanded=await width();
  await drag(95);
  await cdp.waitFor('sb.classList.contains("collapsed") && sb.getBoundingClientRect().width===44');
  assert.ok((await ev('transitions.pop()')) > 44);
  await cdp.screenshot(join(resultsDir,`sidebar-drag-collapsed-${win}.png`));
  await ev('document.querySelector(".plug-rail button").click()');
  await cdp.waitFor(`sb.getBoundingClientRect().width===${expanded}`);
  assert.ok((await ev('transitions.pop()')) < expanded);
  await ev('document.querySelector(".plug-search-bar button[title^=Collapse]").click()');
  await cdp.waitFor('sb.getBoundingClientRect().width===44');
  assert.ok((await ev('transitions.pop()')) > 44);
  await drag(145);
  await cdp.waitFor('!sb.classList.contains("collapsed") && sb.getBoundingClientRect().width===190');
  const tween=await ev('transitions.pop()');
  assert.ok(tween>=145 && tween<190, String(tween));
  await drag(240);
  await cdp.waitFor('!sb.classList.contains("resizing") && sb.getBoundingClientRect().width===240');
  await cdp.screenshot(join(resultsDir,`sidebar-drag-expanded-${win}.png`));
  console.log(win,'drag collapse, drag expand, resize, and toggle widths verified');
 }
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 assert.equal(await ev('getComputedStyle(sb).transitionDuration'),'0s');
} finally {
 try { await host?.close(); } finally { if(core) stopIsolatedCore(run); }
}
