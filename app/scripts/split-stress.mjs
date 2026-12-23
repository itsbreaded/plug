import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixturesDir, launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-split' });
const report = { id: run.runId, pass: false, cycles: 0, failures: [], timings: [] };
const check = (ok, name, detail) => {
  if (!ok) {
    report.failures.push({ name, detail });
    console.error('FAIL', name, JSON.stringify(detail).slice(0, 700));
  }
};
const fixture = String.raw`
const out = s => process.stdout.write(s);
const size = () => out('SIZE ' + process.stdout.columns + 'x' + process.stdout.rows + '\r\n');
for (let i=0; i<250; i++) out('ROW ' + i + '\r\n');
process.stdout.on('resize', size);
process.stdin.setRawMode(true);
process.stdin.on('data', b => {
  // The 10% divider clamp can leave only eight columns. Keep all 1,200
  // markers on one line each so reflow cannot evict ROW 50 from the 2,000-row buffer.
  if (b.toString()==='r') for (let i=0;i<1200;i++) out('B#'+i+'\r\n');
  size();
});
size();
`;
const argv = ['node','-e',fixture];
let host, core;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  const until = (expr, label) => cdp.waitFor(expr, { label, timeoutMs: 10000, intervalMs: 20 });
  await until('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")','shell');
  await ev(`(() => {
    const k = window.__plug.kernel;
    const ctx = () => k.getActiveContext();
    const panes = () => [...document.querySelectorAll('.plug-pane[data-plug-pane-id]')];
    const active = () => k.manager.records.get(ctx().address);
    const snap = () => panes().map(p => {
      const el = p.querySelector('.wterm');
      const addr = p.querySelector('.plug-terminal-wrap')?.dataset.plugTerminalAddress;
      const r = k.manager.records.get(addr);
      const b = p.getBoundingClientRect();
      return { id: p.dataset.plugPaneId, addr, x:b.x, y:b.y, w:b.width, h:b.height,
        focused: p.contains(document.activeElement), active: ctx().address===addr,
        instance: r?.surface.instanceId, attached: !!r?.attached,
        cols:r?.surface.cols, rows:r?.surface.rows, top:el?.scrollTop,
        gap:el && el.scrollHeight-el.clientHeight-el.scrollTop,
        visible:!!el && el.checkVisibility({opacityProperty:true}) };
    });
    const drag = (n, end, ratio, button=0) => {
      const bar = document.querySelector('.plug-splitter');
      const b = bar.getBoundingClientRect(), box = bar.parentElement.getBoundingClientRect();
      const start = b.x + b.width/2, target = box.x+ratio*box.width;
      const fire = (kind,x) => bar.dispatchEvent(new PointerEvent(kind,{bubbles:true,cancelable:true,button,pointerId:7,clientX:x,clientY:b.y+5}));
      let updates = 0;
      const original = k.updateView;
      k.updateView = function(...args) { updates++; return original.apply(this,args); };
      const before = performance.now();
      try {
        fire('pointerdown',start);
        for(let i=1;i<=n;i++) fire('pointermove',start+(target-start)*i/n);
        fire(end,target);
        return {updates, ms:performance.now()-before, dragging:bar.classList.contains('dragging')};
      } finally { k.updateView = original; }
    };
    window.sp = {k,ctx,panes,active,snap,drag,ready: n => {
      const a = snap();
      return a.length===n && a.every(p=>p.attached && p.visible && p.w>0 && p.h>0) && a.some(p=>p.active && p.focused);
    }};
  })()`);
  const action = (cmd,args) => ev(`window.__plug.dispatchAction(${JSON.stringify(cmd)},${JSON.stringify(args)})`);
  const ready = async n => {
    try { await until(`sp.ready(${n})`, 'ready '+n); }
    catch (e) { console.error(await ev('sp.snap()')); throw e; }
  };
  const split = dir => action('pane.split:'+dir,{argv});
  const close = () => action('pane.close');
  const snap = () => ev('sp.snap()');
  const frame = () => ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  await ev('window.plugTest.setWindowSize(1200,760)');
  await ev("sp.k.getApi().spaceNew({name:'Split tests'})");
  await until("sp.ctx().spaceEntry?.space.name==='Split tests'",'space');
  await ev(`window.plug.action('tab.new',{spaceId:sp.ctx().spaceEntry.space.id,machine:sp.ctx().machine,argv:${JSON.stringify(argv)}})`);
  await action('tab.next');
  await ready(1);
  await until("document.querySelector('.wterm').textContent.includes('SIZE ')",'fixture');
  const [seed] = await snap();
  await split('right');
  await ready(2);
  const two = await snap();
  check(two[0].instance===seed.instance && two[1].focused && Math.abs(two[0].w-two[1].w)<2,'equal split',two);
  const burst = await ev("sp.drag(60,'pointerup',0.68)");
  await frame();
  const resized = await snap();
  report.burst = burst;
  console.log('burst',burst);
  check(burst.updates<=2 && Math.abs(resized[0].w/seed.w-0.68)<0.01,'atomic drag',resized);
  const cancel = await ev("sp.drag(1,'pointercancel',0.62)");
  check(!cancel.dragging,'cancel releases drag',cancel);
  await ev("window.dispatchEvent(new PointerEvent('pointerup',{pointerId:7}))");
  const secondary = await ev("sp.drag(1,'pointerup',0.4,2)");
  check(secondary.updates===0,'ignore secondary drag',secondary);
  await ev("sp.drag(1,'pointerup',0.68)");
  await frame();
  await split('down');
  await ready(3);
  const three = await snap();
  check(Math.abs(three[0].w-resized[0].w)<1 && three[2].y>three[1].y,'nested sibling stable',three);
  await close();
  await ready(2);
  const restored = await snap();
  check(restored[1].focused && restored[1].id===two[1].id && Math.abs(restored[0].w-resized[0].w)<1,'close restores focus and weight',restored);
  await ev(`(() => {
    const proto=Object.getPrototypeOf(sp.active().surface);
    const init=proto.init;
    const gate=new Promise(resolve=>{sp.resumeInit=resolve;});
    proto.init=async function(...args){
      proto.init=init;
      sp.initializing=true;
      await gate;
      return init.apply(this,args);
    };
  })()`);
  await split('down');
  await until("sp.initializing && sp.snap().length===3",'delayed initialization');
  const delayed = await ev('sp.ctx().pane.id');
  await ev(`sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,${JSON.stringify(seed.id)})`);
  await until('sp.snap()[0].focused','focus before late initialization');
  await ev('sp.resumeInit()');
  await until('sp.snap().every(p=>p.visible && p.attached)','initialized after user focus');
  await frame();
  check((await snap())[0].focused,'inactive initialization respects focus',await snap());
  await ev(`sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,${JSON.stringify(delayed)})`);
  await close();
  await ready(2);
  await ev(`sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,${JSON.stringify(two[1].id)})`);
  await ready(2);
  // Simulate another client by mutating the real shared document through the
  // main service without running any of this renderer's pane action bookkeeping.
  const external = await ev(`window.plug.action('pane.split',{
    spaceId:sp.ctx().spaceEntry.space.id,tabId:sp.ctx().tabEntry.tab.id,
    paneId:sp.ctx().pane.id,machine:sp.ctx().machine,direction:'down',argv:${JSON.stringify(argv)}
  })`);
  await until('sp.snap().length===3 && sp.snap().every(p=>p.attached && p.visible)','external split');
  await frame();
  const remote = await snap();
  check(Math.abs(remote[0].w-resized[0].w)<1 && Math.abs(remote[1].h-remote[2].h)<1,'shared split respects local weights',remote);
  check(remote.some(p=>p.active && p.focused),'shared split retains DOM focus',remote);
  await ev(`window.plug.action('pane.close',{
    spaceId:sp.ctx().spaceEntry.space.id,tabId:sp.ctx().tabEntry.tab.id,
    paneId:${JSON.stringify(external.paneId)},machine:sp.ctx().machine
  })`);
  await until('sp.snap().length===2 && sp.snap().every(p=>p.attached && p.visible)','external collapse');
  await frame();
  const remoteClosed = await snap();
  check(remoteClosed.some(p=>p.active && p.focused) && Math.abs(remoteClosed[0].w-resized[0].w)<1,'shared close preserves focus and ratio',remoteClosed);
  await ev('sp.k.focusActiveTerminal()');
  await ready(2);
  // Delay only the action reply. The real core and renderer still receive all events.
  await ev(`(() => {
    const k=sp.k, bridge=k.bridge;
    const gate = new Promise(resolve => { sp.release=resolve; });
    k.bridge={...bridge,action:async (name,args)=>{
      const result=await bridge.action(name,args);
      if(name==='pane.split') { k.bridge=bridge; sp.held=result; await gate; }
      return result;
    }};
    sp.request=k.dispatchAction('pane.split:down',{argv:${JSON.stringify(argv)}});
  })()`);
  await until("!!sp.held && sp.snap().length===3",'held split');
  await ev(`sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,${JSON.stringify(seed.id)})`);
  await until('sp.snap()[0].focused','focus during delayed split');
  await ev('sp.release(); sp.request');
  await frame();
  check((await snap())[0].focused,'late split reply respects newer focus',await snap());
  await ev('sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,sp.held.paneId)');
  await close();
  await ready(2);
  await ev(`sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,${JSON.stringify(two[1].id)})`);
  await ready(2);
  await close();
  await ready(1);

  const resources = () => ev(`({
    records:sp.k.manager.records.size, streams:[...sp.k.manager.records.values()].filter(r=>r.attached).length,
    pending:sp.k.manager.globalPending.size, terminals:sp.k.getState().world.terminals.length,
    surfaces:document.querySelectorAll('.terminal-surface').length,
    weights:Object.keys(sp.k.getState().view.weights).length,
    timers:[...sp.k.manager.records.values()].filter(r=>r.retryTimer!=null || r.fitSettleTimer!=null).length
  })`);
  await until("sp.active().fitSettleTimer===null && sp.active().scrollRestore===null",'initial settle');
  const counts = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return cdp.send('Memory.getDOMCounters');
  };
  report.domBefore = await counts();
  report.before = await resources();
  const loops = process.argv.includes('--quick') ? 3 : 100;
  for(let i=0;i<loops;i++) {
    const dir = i%2 ? 'down' : 'right';
    const start = performance.now();
    await split(dir);
    await ready(2);
    const a = await snap();
    const opened = performance.now();
    assert.equal(a[0].instance,seed.instance);
    assert.ok(a[1].focused && (dir==='down' ? a[1].y>a[0].y : a[1].x>a[0].x));
    await close();
    await ready(1);
    await until(`!sp.k.manager.records.has(${JSON.stringify(a[1].addr)}) && !sp.k.getState().world.terminals.some(t=>t.address===${JSON.stringify(a[1].addr)})`,'closed child removed');
    const [remaining] = await snap();
    assert.equal(remaining.instance,seed.instance);
    assert.ok(remaining.focused && Math.abs(remaining.w-seed.w)<1 && Math.abs(remaining.h-seed.h)<1);
    report.timings.push([Math.round(opened-start), Math.round(performance.now()-opened)]);
    report.cycles++;
    if (!(report.cycles%25)) (report.domSamples ??= []).push(await counts());
    if (!(report.cycles%10)) console.log('cycles',report.cycles);
  }
  await until('sp.active().fitSettleTimer===null && sp.active().scrollRestore===null','settled after cycles');
  const bounded = sample => sample.documents===report.domBefore.documents &&
    sample.jsEventListeners<=report.domBefore.jsEventListeners+4 &&
    sample.nodes<report.domBefore.nodes*2;
  // Detached controls can outlive the final layout frame by several hundred ms.
  // Keep the immediate sample for diagnostics and bound the cleanup wait.
  report.domAtClose = report.domAfter = await counts();
  const deadline = performance.now() + 1000;
  while (!bounded(report.domAfter) && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100));
    report.domAfter = await counts();
  }
  check(bounded(report.domAfter), 'bounded DOM and listeners', report.domAfter);
  report.after = await resources();
  check(JSON.stringify(report.before)===JSON.stringify(report.after),'resource bounds',[report.before,report.after]);
  const focus = id => ev(`sp.k.focusPane(sp.ctx().spaceEntry.key,sp.ctx().tabEntry.tab.id,${JSON.stringify(id)})`);
  const settle = async n => {
    await ready(n);
    await until(`sp.snap().every(p=>{
      const r=sp.k.manager.records.get(p.addr);
      return !r.fitScheduled && !r.fitSettleTimer && !r.scrollRestore && !r.awaitingFirstPaint;
    })`,'pane fits').catch(async e=>{
      console.error(await ev(`sp.snap().map(p=>{
        const r=sp.k.manager.records.get(p.addr);
        return [p.addr,r.fitScheduled,r.fitSettleTimer,!!r.scrollRestore,r.awaitingFirstPaint,r.receivedPaint,r.surface.element.textContent.slice(-160)];
      })`));
      throw e;
    });
    await frame();
    if (process.env.SPLIT_TRACE) console.log('settle',await ev(`sp.snap().map(p=>[p.addr,p.top,p.gap,p.cols,sp.k.manager.records.get(p.addr).surface.readingFromBottom])`));
  };
  const marker = () => ev(`(() => {
    const w = sp.k.manager.records.get(${JSON.stringify(seed.addr)}).surface.element;
    const top=w.getBoundingClientRect().top;
    const row=[...w.querySelectorAll('.term-row')].find(el=>el.getBoundingClientRect().bottom>top+2);
    return [row?.textContent.trim(), row?.getBoundingClientRect().top-top];
  })()`);
  // Resize reports accumulate below the original output over 100 cycles.
  // Pick a numbered row from the start instead of indexing into those reports.
  await ev('sp.active().surface.setScrollTop(50*sp.active().surface.getCellSize()[1]+6)');
  await frame();
  const history = await marker();
  assert.match(history[0],/^ROW /);
  await split('right');
  await settle(2);
  const sameMarker = async name => {
    const now=await marker();
    check(history[0]===now[0] && Math.abs(history[1]-now[1])<=1,name,[history,now]);
  };
  await sameMarker('split keeps history');
  await ev(`window.plug.sendInput(${JSON.stringify(seed.addr)},[114])`);
  await until(`window.__plug.terminalStates().surfaces[${JSON.stringify(seed.addr)}].state.joinedText.includes('B#1199')`,'output marker');
  await frame();
  await sameMarker('output keeps history');
  const pair = await snap();
  const sibling = pair[1];
  const swap = () => ev(`sp.k.movePane(sp.ctx().tabEntry.tabKey,${JSON.stringify(sibling.id)},${JSON.stringify(seed.id)},'center')`);
  await swap();
  await settle(2);
  const swapped = await snap();
  await sameMarker('swap preserves history');
  check(swapped[0].gap<5,'swap preserves live',swapped[0]);
  check(swapped[0].instance===sibling.instance && swapped[1].instance===seed.instance,'swap identity',swapped);
  await split('down');
  await settle(3);
  await close();
  await settle(2);
  const collapsed = await snap();
  check(collapsed[0].id===sibling.id && collapsed[1].id===seed.id,'local swap survives split collapse',collapsed);
  if (collapsed[0].id===sibling.id) await swap();
  await settle(2);
  for(const ratio of [-0.2,1.2,0.5]) {
    await ev("sp.drag(8,'pointerup',"+ratio+")");
    await settle(2);
    const result = await snap();
    await sameMarker('divider keeps history at ratio '+ratio);
    check(Math.abs(result[0].w/seed.w-Math.min(.9,Math.max(.1,ratio)))<.005,'divider clamp',result);
  }
  await focus(sibling.id);
  await ready(2);
  await action('pane.zoom');
  await settle(1);
  check((await snap())[0].instance===sibling.instance,'zoom identity');
  await action('pane.zoom');
  await settle(2);
  const base = await snap();
  for(let i=0;i<4;i++) {
    await split(i%2 ? 'right':'down');
    await ready(3+i);
  }
  await settle(6);
  const deep = await snap();
  check(deep.slice(1).every(p=>p.gap<5),'deep live panes remain pinned',deep.map(p=>[p.addr,p.gap]));
  check(new Set(deep.map(p=>p.instance)).size===6 && deep[0].instance===seed.instance,'deep identity',deep);
  const verifySizes = async (list) => {
    await ev(`Promise.all(sp.snap().map(p=>window.plug.sendInput(p.addr,[115])))`);
    await until(`sp.snap().every(p=>{
      const el=sp.k.manager.records.get(p.addr).surface.element;
      const rows=[...el.querySelectorAll('.term-row:not(.term-scrollback-row)')].map(r=>r.textContent.trim()).filter(Boolean);
      return rows.at(-1)==='SIZE '+p.cols+'x'+p.rows;
    })`,'PTY size agrees with each emulator');
    report.pty = list.map(p=>[p.cols,p.rows]);
  };
  await verifySizes(deep);
  const frameCounts = await ev(`(async () => {
    const bar = document.querySelector('.plug-split > .plug-splitter');
    const rect = bar.getBoundingClientRect();
    const isRow=bar.parentElement.classList.contains('row');
    const fire = (kind,offset) => bar.dispatchEvent(new PointerEvent(kind,{
      bubbles:true,button:0,pointerId:6,clientX:rect.x+3+(isRow?offset:0),clientY:rect.y+3+(isRow?0:offset)
    }));
    const frames=[];
    fire('pointerdown',0);
    for(let i=0;i<=32;i++) {
      fire('pointermove', Math.round(30*Math.sin(i*Math.PI/16)));
      await new Promise(requestAnimationFrame);
      const visible = sp.panes().filter(p=>{
        const el=p.querySelector('.wterm');
        if(!el?.checkVisibility({opacityProperty:true}))return false;
        const box=el.getBoundingClientRect();
        return [...el.querySelectorAll('.term-row')].some(r=>{
          const b=r.getBoundingClientRect();
          return r.textContent.trim() && b.bottom>box.top && b.top<box.bottom;
        });
      });
      frames.push(visible.length);
    }
    fire('pointerup',0);
    return frames;
  })()`);
  check(frameCounts.every(n=>n===6),'continuous drag visible content',frameCounts);
  report.dragFrames=frameCounts.length;
  await settle(6);
  for(const [w,h] of [[1200,760],[940,600],[1080,700],[940,640],[1200,760]]) {
    const size=await ev(`window.plugTest.setWindowSize(${w},${h})`);
    assert.equal(size.width,w);
    await until(`innerWidth===${w} && innerHeight===${h}`,'window size');
    await frame();
    await settle(6);
    const data=await snap();
    const fit = await ev(`(async () => {
      const previous = document.activeElement;
      const fits = [];
      for (const p of sp.panes()) {
        // Pane controls expand on focus. Measure after the actual CSS transition.
        const actions = p.querySelector('.plug-pane-actions');
        actions.querySelector('button').focus({ preventScroll:true });
        getComputedStyle(actions).opacity;
        await Promise.all(actions.getAnimations().map(a => a.finished));
        const el = p.querySelector('.wterm');
        const addr = p.querySelector('.plug-terminal-wrap').dataset.plugTerminalAddress;
        const s = sp.k.manager.records.get(addr).surface;
        const [cw,ch] = s.getCellSize();
        const css = getComputedStyle(el);
        const box=p.getBoundingClientRect();
        const buttons = [...p.querySelectorAll('.plug-pane-btn')];
        fits.push({ addr, cols:s.cols, rows:s.rows,
          fitCols:Math.floor((el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))/cw),
          fitRows:Math.floor((el.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom))/ch),
          buttons:buttons.length===4 && getComputedStyle(actions).opacity==='1' &&
            buttons.every(b=>b.getBoundingClientRect().right<=box.right+0.5 && b.clientWidth>0) });
      }
      previous?.focus({ preventScroll:true });
      return fits;
    })()`);
    check(fit.every(p=>p.cols===p.fitCols && p.rows===p.fitRows && p.buttons),'grid and header fit '+w,fit);
    await sameMarker('window resize keeps history '+w+'x'+h);
    check(data.slice(1).every(p=>p.gap<5),'live across window resize',data.map(p=>[p.addr,p.gap]));
    const area=data.reduce((sum,p)=>sum+p.w*p.h,0);
    const bounds=await ev("document.querySelector('.plug-workspace').getBoundingClientRect().toJSON()");
    check(Math.abs(area-bounds.width*bounds.height)<bounds.width && data.every((p,i)=>p.instance===deep[i].instance && p.w>0 && p.h>0),'deep area and identity',data);
    if(h===600 || h===760) await cdp.screenshot(join(resultsDir,'splits-'+w+'.png'));
  }
  const originalTab = await ev('sp.ctx().tabEntry.tab.id');
  await action('tab.next');
  await ready(1);
  await action('tab.next');
  await settle(6);
  check(await ev('sp.ctx().tabEntry.tab.id')===originalTab,'tab return');
  await ev("sp.k.getApi().spaceNew({name:'Switch target'})");
  await until("sp.ctx().spaceEntry.space.name==='Switch target'",'second Space');
  await ready(1);
  await action('space.prev');
  await settle(6);
  const returned = await snap();
  check(returned.every((p,i)=>p.instance===deep[i].instance && Math.abs(p.w-deep[i].w)<1 && Math.abs(p.h-deep[i].h)<1),'Space return geometry',returned);
  for(let count=5;count>=2;count--) {
    const now=await snap();
    await focus(now.at(-1).id);
    await close();
    await settle(count);
  }
  const lastPair=await snap();
  check(lastPair.every((p,i)=>p.instance===base[i].instance),'promote originals',lastPair);
  const dragHeader = async (cancelled) => {
    await ev(`(() => {
      const [target,source] = sp.panes();
      const box=target.getBoundingClientRect(), start=source.getBoundingClientRect();
      const pointer=(kind,x,y)=>new PointerEvent(kind,{bubbles:true,cancelable:true,button:0,pointerId:3,clientX:x,clientY:y});
      source.querySelector('.plug-pane-header').dispatchEvent(pointer('pointerdown',start.x+30,start.y+12));
      window.dispatchEvent(pointer('pointermove',box.x+box.width/2,box.y+20));
      window.dispatchEvent(pointer('${cancelled?'pointercancel':'pointerup'}',box.x+box.width/2,box.y+20));
    })()`);
    await frame();
    await settle(2);
  };
  await dragHeader(true);
  check(await ev("!document.body.classList.contains('plug-pane-dragging') && !document.querySelector('.plug-drag-ghost')"),'cancelled header drag');
  await dragHeader(false);
  const moved = await snap();
  check(moved[0].instance===sibling.instance && moved[1].instance===seed.instance &&
    moved[1].y>moved[0].y && moved[0].focused,'header move up keeps identities',moved);
  await focus(sibling.id);
  await close();
  await settle(1);
  await sameMarker('close keeps history');
  await close();
  await until(`sp.ctx().tabEntry?.tab.id!==${JSON.stringify(originalTab)} && !sp.k.manager.records.has(${JSON.stringify(seed.addr)})`,'last pane removes tab');
  await ready(1);
  report.stale = await ev(`({weights:Object.keys(sp.k.getState().view.weights),ops:Object.keys(sp.k.getState().view.layoutOps||{})})`);
  check(!report.stale.weights.length && !report.stale.ops.length,'closed tab releases local geometry',report.stale);
  // Launch a synchronized full-screen child with repeated redraws, then split
  // into a live Kitty fixture. Exercise the two surfaces together during resizing.
  const tui = String.raw`
    process.stdout.write('\x1b[?1049h');
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let i=0;
    const draw=()=>process.stdout.write('\x1b[?2026h\x1b[H\x1b[2JSPLIT_TUI '+process.stdout.columns+'x'+process.stdout.rows+' '+(++i)+'\x1b[?2026l');
    process.stdout.on('resize',draw); draw(); setInterval(draw,40);
  `;
  const image = `const fs=require('fs');const data=fs.readFileSync(${JSON.stringify(join(fixturesDir,'placeholder-u1.bin'))});
    function draw(){process.stdout.write(data);process.stdout.write('\\x1b[1;4H\\u{10eeee}\\u0305\\u0305');}
    process.stdin.setRawMode(true);process.stdin.on('data',draw);process.stdout.write('IMAGE_READY');`;
  await action('pane.split:right',{argv:['node','-e',tui]});
  await ready(2);
  const tuiAddr = await ev('sp.ctx().address');
  const hasHeader = `sp.k.manager.records.get(${JSON.stringify(tuiAddr)}).surface.element.textContent.includes('SPLIT_TUI')`;
  await until(hasHeader,'TUI before split');
  await action('pane.split:down',{argv:['node','-e',image]});
  await settle(3);
  await until("sp.active().surface.element.textContent.includes('IMAGE_READY')",'image producer');
  await ev('window.plug.sendInput(sp.ctx().address,[105])');
  for(const width of [940,1200]) {
    await ev(`window.plugTest.setWindowSize(${width},720)`);
    await until('innerWidth==='+width,'fixture width');
    await frame();
    await settle(3);
    await until(`(() => {
      const r = sp.k.manager.records.get(${JSON.stringify(tuiAddr)});
      return r.surface.element.textContent.includes('SPLIT_TUI '+r.surface.cols+'x'+r.surface.rows+' ');
    })()`,'TUI PTY dimensions').catch(async e=>{
      console.error(await ev(`sp.snap().map(p=>[p.addr,p.cols,p.rows,sp.k.manager.records.get(p.addr).surface.element.textContent.trim().slice(0,80)])`));
      throw e;
    });
    await until(`${hasHeader} && [...document.querySelectorAll('.term-virtual-image')].some(el=>el.checkVisibility({opacityProperty:true}) && el.width>0)`,'TUI and Kitty present');
  }
  await close();
  await ready(2);
  await close();
  await ready(1);
  await ev(`Promise.all(['right','down','right'].map(dir=>sp.k.dispatchAction('pane.split:'+dir,{argv:${JSON.stringify(argv)}})))`);
  await settle(4);
  const rapid = await snap();
  check(new Set(rapid.map(p=>p.addr)).size===4,'concurrent splits create unique terminals',rapid);
  for(let count=3;count>=1;count--) {
    await close();
    await ready(count);
  }
  report.pass = !report.failures.length;
  assert.ok(report.pass);
} catch(e) {
  report.error = String(e);
  console.error(e);
  process.exitCode=1;
} finally {
  mkdirSync(resultsDir,{recursive:true});
  for (const dir of [run.runDir,resultsDir]) writeFileSync(join(dir,process.argv.includes('--quick')?'split-quick.json':'split-stress.json'),JSON.stringify(report,null,2));
  try { await host?.close(); } finally { if(core) stopIsolatedCore(run); }
}
