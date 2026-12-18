import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
const run = prepareRun({prefix:'plug-working-motion'});
const argv=['node','-e',String.raw`
  process.stdin.setRawMode(true);
  process.stdin.on('data', function() {
    process.stdout.write('\x1b]7501;state=working:app=codex:msg=Frame probe\x1b\\');
    let frame = 0;
    setInterval(() => process.stdout.write('\x1b[?2026h\x1b[1;1Hframe-' + (++frame) + '\x1b[K\x1b[?2026l'), 40);
  });
  process.stdout.write('ready-motion\x1b]7501;state=idle:app=codex:msg=Frame probe\x1b\\');
`];
let host, core;
try {
 core=await startIsolatedCore(run);
 host=await launchApp(run);
 const {cdp}=host;
 const ev=(expr)=>cdp.evaluate(expr);
 await cdp.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
 await ev('window.k=window.__plug.kernel; void k.getApi().spaceNew({name:"Working motion"})');
 await cdp.waitFor('k.getActiveContext().spaceEntry?.space.name==="Working motion"');
 await ev(`window.plug.action('tab.new',{spaceId:k.getActiveContext().spaceEntry.space.id,argv:${JSON.stringify(argv)}}).then(()=>true)`);
 await ev('k.dispatchAction("tab.next").then(()=>true)');
 await cdp.waitFor('document.querySelector(".wterm")?.textContent.includes("ready-motion")');
 await cdp.waitFor('!!document.querySelector(".plug-pane-header .plug-agent-status.idle .plug-status-circle")');
 await cdp.waitFor('!!document.querySelector(".plug-agent-section-head.idle")');
 await ev('document.querySelector(".plug-agent-section-head.idle").click()');
 await cdp.waitFor('!!document.querySelector(".plug-agent-mark .plug-agent-status.idle .plug-status-circle")');
 const [paneTitle, agentTitle] = await ev(`[
   document.querySelector('.plug-pane-header').title,
   document.querySelector('.plug-agent-row').title,
 ]`);
 assert.equal(paneTitle, agentTitle);
 assert.match(paneTitle, /^Terminal .+\nWorking motion/);
 assert.doesNotMatch(paneTitle, /Drag pane/);
 const tabGeometry = () => ev(`(() => {
   const tab=document.querySelector('.plug-tab.active');
   const name=tab.querySelector('.plug-tab-name');
   const status=tab.querySelector('.plug-tab-status');
   const close=tab.querySelector('.plug-tab-close');
   const nr=name.getBoundingClientRect(), sr=status.getBoundingClientRect(), cr=close.getBoundingClientRect();
   const center=r=>r.top+r.height/2;
   return {titleLeft:nr.left, statusLeft:sr.left, size:sr.width, beforeClose:sr.right<=cr.left,
     afterTitle:nr.right<=sr.left, aligned:Math.abs(center(sr)-center(cr))<0.5};
 })()`);
 const header = '.plug-pane-header';
 const move = (point) => cdp.send('Input.dispatchMouseEvent', {type:'mouseMoved',...point});
 for(const width of [1400,940]) {
   await ev(`window.plugTest.setWindowSize(${width},800)`);
   await cdp.waitFor(`innerWidth===${width}`);
   const {left, right, top, bottom} = await ev(`document.querySelector('${header}').getBoundingClientRect().toJSON()`);
   await move({x:left+30,y:bottom+25});
   await cdp.waitFor(`getComputedStyle(document.querySelector('.plug-pane-actions')).opacity==='0'`);
   const measured = await ev(`(() => {
     const pane=document.querySelector('${header}');
     const status=pane.querySelector('.plug-agent-status');
     const circle=el=>{const css=getComputedStyle(el);return [css.borderTopWidth,css.borderTopColor,css.backgroundColor];};
     return {bg:getComputedStyle(pane).backgroundColor,border:getComputedStyle(pane).borderBottomWidth,
       right:status.getBoundingClientRect().right, marks:[circle(status.firstElementChild),circle(document.querySelector('.plug-agent-mark .plug-agent-status.idle .plug-status-circle'))],
       actions:pane.querySelector('.plug-pane-actions').getBoundingClientRect().width};
   })()`);
   assert.equal(measured.bg,'rgba(0, 0, 0, 0)');
   assert.equal(measured.border,'0px');
   assert.equal(measured.actions,0);
   assert.ok(right-measured.right<=8);
   assert.deepEqual(...measured.marks);
   assert.equal(measured.marks[0][0],'0px');
   assert.notEqual(measured.marks[0][2],'rgba(0, 0, 0, 0)');
   await cdp.screenshot(join(resultsDir,`pane-header-idle-${width}.png`));
   await move({x:left+30,y:top+14});
   await cdp.waitFor(`getComputedStyle(document.querySelector('.plug-pane-actions')).opacity==='1'`);
   assert.ok(await ev(`document.querySelector('.plug-pane-actions').getBoundingClientRect().width>=80`));
   await cdp.screenshot(join(resultsDir,`pane-header-hover-${width}.png`));
   const cursor = {x:left+42,y:top+14};
   await move(cursor);
   await cdp.waitFor('!!document.querySelector(".plug-tooltip:popover-open")');
   const tooltip = await ev(`(() => {
     const el=document.querySelector('.plug-tooltip:popover-open');
     const rect=el.getBoundingClientRect();
     return {text:el.textContent, left:rect.left, top:rect.top};
   })()`);
   assert.deepEqual(tooltip,{text:paneTitle,left:cursor.x+5,top:cursor.y+9});

   await move({x:left+30,y:bottom+25});
   await cdp.waitFor(`getComputedStyle(document.querySelector('.plug-pane-actions')).opacity==='0'`);
   await ev(`document.querySelector('.plug-pane-btn').focus()`);
   await cdp.waitFor(`getComputedStyle(document.querySelector('.plug-pane-actions')).opacity==='1'`);
   await ev('document.activeElement.blur()');
 }

 const idleTab=await tabGeometry();
 assert.ok(idleTab.afterTitle && idleTab.beforeClose && idleTab.aligned);
 const result = await ev(`new Promise(resolve=>{
   const address=k.getActiveContext().address;
   const el=document.querySelector('.wterm');
   const start=performance.now();
   let frame=0, lag=null, pane=false, lastAnimation=null, replacements=0;
   const changes=[];
   function sample(now) {
     const current=Number(el.textContent.match(/frame-(\\d+)/)?.[1] || 0);
     if(current!==frame){ changes.push(now-start); frame=current; }
     const indicator=document.querySelector('.plug-agent-mark .plug-working-indicator .plug-spin');
     if(indicator && lag===null) lag=now-start;
     const animation=indicator?.getAnimations()[0];
     if(lastAnimation && animation!==lastAnimation) replacements++;
     lastAnimation=animation;
     pane ||= !!document.querySelector('.plug-pane-header .plug-working-indicator');
     if(now-start<2200) requestAnimationFrame(sample);
     else resolve({lag, changes, pane, replacements});
   }
   window.plug.sendInput(address,[120]);
   requestAnimationFrame(sample);
 })`);
 assert.ok(result.lag !== null && result.lag < 280, `Working indicator took ${result.lag}ms`);
 assert.deepEqual(await tabGeometry(),idleTab);
 assert.ok(result.pane, 'Pane header must show the working indicator');
 assert.equal(result.replacements, 0, 'Snapshot refreshes must preserve the running animation');
 assert.ok(result.changes.length >= 30, `Only ${result.changes.length} terminal frames appeared`);
 const gaps=result.changes.slice(1).map((time,i)=>time-result.changes[i]);
 const longest=Math.max(...gaps);
 assert.ok(longest < 200, `Terminal frame gap was ${longest}ms`);
 console.log(`Working indicator appeared in ${Math.round(result.lag)}ms. ${result.changes.length} frames, longest gap ${Math.round(longest)}ms.`);
} finally {
 try { await host?.close(); } finally { if(core) stopIsolatedCore(run); }
}
