// Opt-in only. Uses the signed-in Codex account for three real model turns.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix:'plug-scheduler-live' });
const binary = join(appDir,'packages/default-bundle/mods/scheduler/generated',
  process.platform === 'win32' ? 'scheduler-windows.exe' : 'scheduler-linux');
const {env} = run;
env.PLUG_SCHEDULER_HOME = join(run.runDir,'worker');
env.CODEX_HOME = process.env.CODEX_HOME || join(homedir(),'.codex');
const call = (file,args,input) => JSON.parse(execFileSync(file,args,{env,input,windowsHide:true,encoding:'utf8'}));
const cli = (...args) => call(binary,args);
const core = await startIsolatedCore(run);
let worker, host;
env.PLUG_BACKGROUND_TEST='1';
try {
  console.log(run.runId);
  const coreId = () => call('hc',['server','status','--json']).core.id;
  assert.equal(coreId(),core.manifest.coreId);
  worker = spawn(binary,['serve'],{env,windowsHide:true,stdio:'inherit'});
  for (let i=0;i<50 && cli('status').state!=='running';i++) await sleep(200);
  assert.equal(cli('status').state,'running');
  let original;
  for (const mode of ['batch','interactive']) {
    const job = {version:1,id:mode,enabled:true,cwd:run.workDir,timeoutSeconds:120,
      schedule:{at:new Date(Date.now()+2500).toISOString()},
      action:{type:'harness',program:'codex',mode,
        prompt:'Use no tools. Reply only with the decimal product of 137 and 43.'}};
    call(binary,['apply','-','--if-absent'],JSON.stringify(job));
    const deadline = Date.now()+130000;
    let record, last;
    do {
      await sleep(1000);
      const runs = cli('history',mode).runs;
      assert(runs.length<=1);
      record = runs[0];
      if (record && last!==record.state) console.log(mode,last=record.state);
    } while (!record?.end && Date.now()<deadline);
    assert(record?.end,'Scheduled turn did not finish');
    assert.equal(record.trigger,'schedule');
    assert.equal(record.state,'succeeded',record.reason);
    const log = cli('logs',record.id);
    if (mode==='batch') assert.equal(log.result.trim(),'5891');
    else {
      assert.equal(record.core,core.manifest.coreId);
      assert.equal(coreId(),record.core);
      const terminal = call('hc',['get','--json',record.terminal]);
      assert.equal(terminal.labels['scheduler.run'],record.id);
      assert.equal(terminal.state,'live');
      assert.equal(terminal.labels['herdr.space'],'plug-scheduler-'+cli('status').installation);
      original = record;
      // Reading the terminal can acknowledge done and return it to idle.
      assert(['done','idle'].includes(terminal.status.state));
      assert.equal(terminal.turn,1);
      assert.match(record.reason,/turn complete/);
      assert.equal(record.code,undefined);
      assert(log.text.includes('5891'),'Missing answer in terminal snapshot');
    }
    console.log('Verified answer',mode);
  }
  // Emulate an older worker in this disposable core. Do not relaunch the prompt.
  assert.equal(coreId(),core.manifest.coreId);
  call('hc',['label','--json',original.terminal,'herdr.space=','plug.space-name=','plug.tab-name=']);
  host = await launchApp(run);
  const {cdp} = host;
  const wait = expr => cdp.waitFor('!!('+expr+')',{timeoutMs:15000,label:expr});
  await cdp.evaluate(`plug.action('space.new',{name:'Scheduler check',folder:${JSON.stringify(run.workDir)}})`);
  await wait('__plug.kernel.getActiveContext().address');
  await cdp.evaluate(`{
    window.panel=()=>document.querySelector('[data-scheduler]');
    window.button=label=>[...panel().querySelectorAll('button')].find(b=>b.textContent.trim()===label);
    document.querySelector('.plug-search-bar button[aria-label="Scheduler"]').click();
  }`);
  await wait("panel() && button('All runs')");
  await cdp.evaluate("button('All runs').click()");
  await wait("panel().querySelectorAll('article .sc-job [data-state=succeeded]').length===2");
  await cdp.evaluate(`[...panel().querySelectorAll('article .sc-job')].find(b=>b.textContent.startsWith('interactive')).click()`);
  await wait("panel().innerText.includes('5891') && button('Open in terminal') && !button('Cancel run')");
  await cdp.screenshot(join(run.screensDir,'turn-complete.png'));
  await wait("button('Add to Scheduler Space')");
  const active = await cdp.evaluate('__plug.kernel.getActiveAddress()');
  const address = JSON.stringify(original.terminal);
  const visibleReply = `(() => {
    const el = __plug.kernel.manager.records.get(${address})?.surface.element;
    return el?.getBoundingClientRect().width > 0 && el.textContent.includes('5891');
  })()`;
  await cdp.evaluate("button('Open in terminal').click()");
  await wait("button('Back to run') && " + visibleReply);
  await sleep(1000);
  await cdp.screenshot(join(run.screensDir,'preview.png'));
  await cdp.evaluate("button('Back to run').click()");
  await wait("!button('Back to run')");
  await cdp.evaluate(`{
    window.schedulerSpace = () => __plug.getState().world.docs.find(d=>!d.machine)?.spaces.find(s=>s.name==='Scheduler');
    button('Add to Scheduler Space').click();
  }`);
  await wait("schedulerSpace()?.tabs.length===1 && !button('Add to Scheduler Space')");
  assert.equal(cli('history','interactive').runs.length,1);
  assert.equal(await cdp.evaluate('__plug.kernel.getActiveAddress()'),active);
  // Reuse the same job and check placement while the existing pane is active.
  cli('run','interactive','--request-id','another-turn');
  await wait('schedulerSpace()?.tabs.length===2');
  await wait("[...document.querySelectorAll('.plug-space-name')].some(el=>el.textContent.trim()==='Scheduler')");
  const deadline = Date.now()+130000;
  let runs;
  do {
    await sleep(1000);
    runs = cli('history','interactive').runs;
  } while (!runs[0].end && Date.now()<deadline);
  assert.equal(runs.length,2);
  assert.equal(runs[0].state,'succeeded');
  const tabs = await cdp.evaluate("schedulerSpace().tabs.map(t=>[t.id,t.name,t.root.type==='block' ? t.root.content.terminal : null])");
  assert.deepEqual(tabs.map(t=>t[2]),[original.terminal,runs[0].terminal]);
  assert(tabs.every(t=>t[1].startsWith('interactive · ')));
  assert.notEqual(tabs[0][0],tabs[1][0]);
  assert.equal(await cdp.evaluate('__plug.kernel.getActiveAddress()'),active);
  await cdp.screenshot(join(run.screensDir,'scheduler-space.png'));
  await cdp.evaluate("button('Open in terminal').click()");
  await wait(`__plug.kernel.getActiveAddress() === ${address} && !button('Back to run') && ${visibleReply}`);
  for (const width of [940,1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
    await sleep(1500);
    await wait(visibleReply);
    await cdp.screenshot(join(run.screensDir,'open-in-terminal-'+width+'.png'));
  }
  await host.close();
  host = await launchApp(run);
  const restored = "window.__plug?.getState().world?.docs.find(d=>!d.machine)?.spaces.find(s=>s.name==='Scheduler')?.tabs";
  await host.cdp.waitFor(restored + "?.length===2",{timeoutMs:15000,label:'Scheduler tabs restored'});
  assert.deepEqual(await host.cdp.evaluate(restored+'.map(t=>t.id)'),tabs.map(t=>t[0]));
  console.log('Verified original terminal, separate new tab, unchanged active pane and restart');
} finally {
  await host?.close();
  worker?.kill();
  stopIsolatedCore(run);
}
