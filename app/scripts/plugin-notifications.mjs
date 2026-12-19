import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-plugin-notes' });
run.env.PLUG_BACKGROUND_TEST = '1';
for (const id of ['review', 'build']) {
  const dir = join(run.appHome, 'mods', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mod.json'), JSON.stringify({ id }));
  writeFileSync(join(dir, 'main.js'), `export default {
    title: '${id === 'review' ? 'Review' : 'Build'}',
    notifications: [{ id: 'done', label: 'Results ready' }],
    activate(ctx) {
      window.${id} = ctx.notifications;
      window.${id}Terminal = ctx.terminal;
      window.${id}Notes ??= [];
      ctx.notifications.subscribe(note => { window.${id}Notes.push(note) });
    }
  }`);
}
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code);
  console.log(run.screensDir);
  await wait('!!window.review && !!window.build');
  await ev(`window.k=__plug.kernel; window.api=k.getApi();
    window.active=()=>k.getActiveContext().address;
    window.choice=id=>document.getElementById('plug-sound-plugin:'+id+':done');
    api.spaceNew({name:'Notification target'})`);
  await wait('!!active()');
  const agent = String.raw`
    const report = state => process.stdout.write('\x1b]7501;state=' + state + ':app=codex\x07');
    process.stdin.setRawMode(true);
    process.stdin.once('data', () => report('done'));
    report('working');
  `;
  await ev(`window.first=active(); k.dispatchAction('pane.split:right', {argv:${JSON.stringify([process.execPath, '-e', agent])}})`);
  await wait('!!active() && active()!==first');
  await ev(`window.stopListening=review.subscribe(()=>window.leaked=true);
    stopListening();
    review.subscribe(async ()=>{throw Error('subscriber failure')});
    review.send({event:'done', title:'Stale', terminalAddress:first, terminalCreatedMs:0})`);
  await wait("!!document.querySelector('.plug-toast-action')");
  await ev("document.querySelector('.plug-toast-action').click()");
  assert.equal(await ev("active()!==first && !document.querySelector('.plug-toast-action')"), true);
  await ev(`review.send({ event:'done', title:'Review finished', body:'Ready', terminalAddress:first })`);
  await wait("buildNotes.some(n=>n.source==='plugin' && n.pluginId==='review' && n.event==='done' && n.title==='Review finished' && n.terminalAddress===first)");
  assert.ok(await ev(`(() => {
    const { world, toasts } = k.getState();
    const row = world.terminals.find(t => t.address === first);
    const note = toasts.find(t => t.title === 'Review finished');
    return note.terminalCreatedMs === row.created_ms && note.terminalOrigin?.coreId === world.coreId;
  })()`), 'Address-only plugin notifications must capture the original terminal');
  assert.equal(await ev('!!window.leaked'), false);
  assert.equal(await ev("review.send({event:'absent',title:'Invalid'}).then(()=>false,()=>true)"), true);
  await ev("document.querySelector('.plug-toast-action').click()");
  await wait('active()===first');
  await wait("!!document.querySelector('.plug-agent-row .working')");
  await ev("window.agent=k.getState().world.terminals.find(t=>t.address!==first && t.status?.state==='working').address");
  await wait("reviewTerminal.read(agent, {area:'screen',count:1}).status==='ready'");
  await ev("window.plug.sendInput(agent,new TextEncoder().encode('x'))");
  await wait("reviewNotes.some(n=>n.source==='terminal' && n.event==='done' && n.terminalAddress===agent)");
  await wait("!!document.querySelector('.plug-toast.success .plug-toast-action')");
  await ev(`window.doneCard=document.querySelector('.plug-toast.success');
    k.addToast({title:'Claude Code needs attention',tone:'warning'});
    k.addToast({title:'Build failed',body:'The build stopped while compiling the desktop client.',tone:'error'});
    k.addToast({title:'Review finished',body:'Ready for review'})`);
  for (const [theme, width] of [['dark', 1280], ['light', 360]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false});
    await ev(`k.setSettings({theme:'${theme}'})`);
    await wait(`document.querySelector('.plug-root')?.dataset.theme==='${theme}'`);
    await sleep(150);
    assert.ok(await ev(`(() => {
      const t=k.getState().theme;
      const css=document.createElement('div').style;
      const color=value=>{css.color=value; return css.color};
      return doneCard.isConnected && Object.entries({info:t.accent,success:t.done,warning:t.warning,error:t.danger})
        .every(([tone,token])=>{
          const card=document.querySelector('.plug-toast.'+tone);
          const icon=card?.querySelector('.plug-toast-icon');
          const box=card?.getBoundingClientRect();
          return icon && getComputedStyle(icon).color===color(token)
            && getComputedStyle(card).backgroundColor===color(t.raised)
            && box.left>=0 && box.right<=innerWidth && card.scrollWidth<=card.clientWidth;
        });
    })()`), theme+' notification colors and fit');
    await cdp.screenshot(join(run.screensDir, 'toasts-'+theme+'.png'));
  }
  await ev("document.querySelectorAll('.plug-toast-close').forEach(button=>button.click())");
  await wait("!document.querySelector('.plug-toast') && active()===first");
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await ev("k.setSettings({theme:'dark'})");
  await ev("api.openOverlay('settings:notifications'); true");
  await wait("!!choice('review') && !!choice('build')");
  await ev(`const input=document.querySelector('.plug-settings-search-input');
    input.value='review results ready'; input.dispatchEvent(new Event('input',{bubbles:true}))`);
  await wait("!!document.querySelector('.plug-settings-result')");
  await ev("document.querySelector('.plug-settings-result').click()");
  await wait("document.activeElement===choice('review')");
  await ev("choice('review').value='Pulse'; choice('review').dispatchEvent(new Event('change',{bubbles:true}))");
  await wait("api.getState().settings.sounds.events?.['plugin:review:done']==='Pulse'");
  assert.equal(await ev("choice('build').value"), 'Chime');
  for (const width of [1280, 620]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await ev("choice('review').scrollIntoView({block:'nearest'})");
    await sleep(150);
    assert(await ev("Array.from(document.querySelectorAll('.plug-settings-content')).every(el=>el.scrollWidth<=el.clientWidth)"));
    await cdp.screenshot(join(run.screensDir, 'notifications-'+width+'.png'));
  }
  await ev("window.oldReview=review; k.toggleMod('plugin','review')");
  await wait("!choice('review') && !!choice('build')");
  assert.equal(await ev("oldReview.send({event:'done',title:'Stale'}).then(()=>false,()=>true)"), true);
  await ev("build.send({event:'done',title:'Build finished'})");
  await wait("buildNotes.some(n=>n.pluginId==='build')");
  assert.equal(await ev("reviewNotes.some(n=>n.pluginId==='build')"), false);
  await ev("k.toggleMod('plugin','review')");
  await wait("choice('review')?.value==='Pulse' && review!==oldReview");
  console.log('Plugin notifications passed');
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
