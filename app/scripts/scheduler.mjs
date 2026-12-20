import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-scheduler' });
const binary = join(appDir,'packages/default-bundle/mods/scheduler/generated',process.platform === 'win32' ? 'scheduler-windows.exe' : 'scheduler-linux');
const home = join(run.runDir,'worker');
run.env.PLUG_SCHEDULER_HOME = home;
run.env.PLUG_BACKGROUND_TEST = '1';
const cli = (...args) => JSON.parse(execFileSync(binary, args, { env:run.env, encoding:'utf8', windowsHide:true }));
let host, core, worker;
try {
  console.log(run.screensDir);
  core = await startIsolatedCore(run);
  const layoutOnly = process.argv.includes('--layout');
  const fast = process.argv.includes('--panel');
  if (!layoutOnly && !fast) execFileSync('go',['-C','scheduler','test','-count=1','-run','^TestHarness$','.'], {
    cwd:appDir, env:{ ...process.env, HC_SESSION:run.session, HC_SOCKET:run.socketPath, PLUG_SCHEDULER_TEST_CORE:core.manifest.coreId },
    windowsHide:true,stdio:'inherit',
  });
  if (!layoutOnly) {
    worker = spawn(binary, ['serve'], { env:run.env, windowsHide:true, stdio:'inherit' });
  }
  host = await launchApp(run, { packaged:process.env.PLUG_SCHEDULER_TEST_APP });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  const wait = expr => cdp.waitFor('!!(' + expr + ')', { timeoutMs:15000, label:expr });
  await ev(`plug.action('space.new',{ name:'Scheduling', folder:${JSON.stringify(run.workDir)} })`);
  await wait('__plug.kernel.getActiveContext().address');
  await ev(`{
    window.icon = name => document.querySelector('.plug-search-bar button[aria-label="' + name + '"]');
    window.panel = () => document.querySelector('[data-scheduler]');
    window.btn = label => [...panel().querySelectorAll('button')].find(b=>b.textContent.trim()===label && b.offsetWidth);
    window.toggleScheduler = () => __plug.kernel.getApi().toggleMod('plugin','scheduler');
  }`);
  await wait("icon('Scheduler') && icon('Files & Git')");
  await ev("icon('Files & Git').click()");
  await wait("icon('Files & Git').ariaPressed === 'true'");
  await ev("icon('Scheduler').focus()");
  await cdp.key('Enter','Enter',13,{ text:'\r' });
  await wait("panel() && icon('Scheduler').ariaPressed === 'true'");
  if (!layoutOnly) {
    await wait("panel().querySelector('.sc-status')?.textContent === 'running'");
    const job = { version:1,id:'proof',name:'Daily review',cwd:run.workDir,enabled:true,
      action:{type:'command',program:process.execPath,args:['-e',"require('fs').writeFileSync('proof.txt','done');console.log('finished')"]},
      schedule:{cron:'0 9 * * 1-5',zone:'America/Chicago'} };
    await ev("btn('New job').click()");
    await wait("btn('JSON')");
    await ev("btn('JSON').click()");
    await wait("panel().querySelector('.sc-code')");
    await ev(`{
      const el=panel().querySelector('.sc-code');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,${JSON.stringify(JSON.stringify(job,null,2))});
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    await ev("btn('Review changes').click()");
    await wait("btn('Save job')");
    await ev("btn('Save job').click()");
    await wait("btn('Run now')");
    assert.equal(cli('list').jobs[0].id,'proof');
    await ev("btn('Run now').click()");
    await wait("panel().innerText.includes('succeeded') && panel().innerText.includes('finished')");
    assert.equal(fs.readFileSync(join(run.workDir,'proof.txt'),'utf8'),'done');
  }
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
    await wait('panel().offsetWidth > 0');
    await cdp.screenshot(join(run.screensDir,'scheduler-'+width+'.png'));
  }
  if (!layoutOnly) {
    const file=join(home,'jobs','proof.json');
    const job=JSON.parse(fs.readFileSync(file));
    job.action.args=['-e',"setTimeout(()=>require('fs').writeFileSync('continued.txt','continued'),1500)"];
    fs.writeFileSync(file,JSON.stringify(job));
    cli('run','proof','--request-id','disable-check');
  }
  await ev('toggleScheduler()');
  await wait("!icon('Scheduler') && icon('Files & Git')");
  if (!layoutOnly) {
    await wait("!panel()");
    await new Promise(resolve=>setTimeout(resolve,1800));
    assert.equal(fs.readFileSync(join(run.workDir,'continued.txt'),'utf8'),'continued');
  }
  await ev('toggleScheduler()');
  await wait("icon('Scheduler') && icon('Files & Git')");
  assert.equal(await ev(`document.querySelectorAll('.plug-search-bar button[aria-label="Scheduler"]').length`),1);
  if (!layoutOnly) {
    await ev("icon('Scheduler').click()");
    await wait("panel() && panel().innerText.includes('Daily review')");
    await ev(`{
      window.changeMachine=value=>{
        const el=panel().querySelector('select[aria-label="Machine"]');
        el.value=value; el.dispatchEvent(new Event('change',{bubbles:true}));
      };
      changeMachine('@all');
    }`);
    await wait("panel().querySelector('.sc-scroll .sc-job')");
    await ev("panel().querySelector('.sc-scroll .sc-job').click()");
    await wait("btn('Pause')");
    await ev("btn('Pause').click()");
    await wait("btn('Resume')");
    assert.equal(cli('list').jobs[0].job.enabled,false);
    await ev("btn('Resume').click()");
    await wait("btn('Pause')");
    await ev("btn('Edit').click()");
    await wait("panel().querySelector('input[aria-label=Name]')");
    await ev("btn('Review changes').click()");
    await wait("btn('Save job')");
    const file=join(home,'jobs','proof.json');
    const job=JSON.parse(fs.readFileSync(file));
    job.name='Edited outside Plug';
    fs.writeFileSync(file,JSON.stringify(job));
    await ev("btn('Save job').click()");
    await wait("panel().innerText.includes('revision conflict')");
    assert.equal(cli('list').jobs[0].job.name,job.name);
    await ev("btn('Discard').click()");
    await wait("panel().innerText.includes('Edited outside Plug')");
    await ev("btn('Remove').click()");
    await wait("btn('Confirm Remove')");
    await ev("btn('Confirm Remove').click()");
    await wait("panel().innerText.includes('Create a job')");
    assert.equal(cli('list').jobs.length,0);
    assert.equal(cli('history').runs[0].state,'succeeded');
  }
} catch (e) {
  if (host) console.log(await host.cdp.evaluate('document.body.innerText.slice(-1400)').catch(()=>null));
  throw e;
} finally {
  await host?.close();
  worker?.kill();
  if (core) stopIsolatedCore(run);
}
