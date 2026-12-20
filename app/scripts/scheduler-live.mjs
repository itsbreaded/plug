// Opt-in only. Uses the signed-in Codex account for two real model turns.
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
      // Reading the terminal can acknowledge done and return it to idle.
      assert(['done','idle'].includes(terminal.status.state));
      assert.equal(terminal.turn,1);
      assert.match(record.reason,/turn complete/);
      assert.equal(record.code,undefined);
      assert(log.text.includes('5891'),'Missing answer in terminal snapshot');
    }
    console.log('Verified answer',mode);
  }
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
  await wait("panel().innerText.includes('5891') && button('Open in Herdr terminal') && !button('Cancel run')");
  await cdp.screenshot(join(run.screensDir,'turn-complete.png'));
  console.log('Verified completed turn and terminal link in run history');
} finally {
  await host?.close();
  worker?.kill();
  stopIsolatedCore(run);
}
