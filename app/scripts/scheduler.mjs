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
  const entry = join(run.runDir,'picker.cjs');
  fs.writeFileSync(entry, `
    let used = false;
    require('electron').dialog.showOpenDialog = async () => {
      if (used) return { canceled:true, filePaths:[] };
      used = true;
      return { canceled:false, filePaths:[${JSON.stringify(run.workDir)}] };
    };
    require(${JSON.stringify(join(appDir,'out/main/index.js'))});
  `);
  const packaged = process.env.PLUG_SCHEDULER_TEST_APP;
  host = await launchApp(run, packaged ? { packaged } : { entry });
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
    await ev("__plug.kernel.getApi().setSettings({terminalBackgrounds:{all:{kind:'image',path:'bundled:orbital-dawn.jpg',fit:'app',opacity:.35}}})");
    await wait("document.querySelector('.plug-shell > .plug-terminal-backdrop') && getComputedStyle(panel().closest('.plug-dock')).backgroundColor === 'rgba(0, 0, 0, 0)'");
    await ev(`window.fill = (label,value) => {
      const field=panel().querySelector('input[aria-label="'+label+'"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value);
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    const click = async name => {
      const button = 'btn('+JSON.stringify(name)+')';
      await wait(button+' && !'+button+'.disabled');
      await ev(button+'.click()');
    };
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      if (width === 1280) await ev("document.querySelector('[aria-label=\"Toggle expanded tool\"]').click()");
      await click('Service');
      await wait("btn('Update')");
      const y = await ev("btn('Update').getBoundingClientRect().y");
      await click('Update');
      await wait("panel().querySelector('dialog:modal') && document.activeElement===btn('Cancel')");
      assert.equal(await ev("btn('Update').getBoundingClientRect().y"),y);
      await cdp.screenshot(join(run.screensDir,'service-'+width+'.png'));
      await cdp.key('Escape','Escape',27);
      await wait("!panel().querySelector('dialog')");
      await click('Update');
      await click('Cancel');
      await click('New job');
      await wait("btn('Browse…')");
      assert.equal(await ev("!!btn('Resume draft') || panel().innerText.includes('Job ID') || !!panel().querySelector('nav')"),false);
      await ev("fill('Display name','Morning review')");
      if (!packaged && width === 1280) {
        await click('Browse…');
        await wait(`panel().querySelector('input[aria-label="Working directory"]').value===${JSON.stringify(run.workDir)}`);
        await click('Browse…');
        await wait("!btn('Browse…').disabled");
        await wait(`panel().querySelector('input[aria-label="Working directory"]').value===${JSON.stringify(run.workDir)}`);
      }
      const installed = cli('status').harnesses;
      if (installed.length) {
        await click('AI session');
        await wait("panel().querySelector('[aria-label=Harness]')");
        assert.deepEqual(await ev("Array.from(panel().querySelector('[aria-label=Harness]').options,o=>o.value)"),installed);
      } else assert(await ev("btn('AI session').disabled"));
      await cdp.screenshot(join(run.screensDir,'action-'+width+'.png'));
      await click('Continue');
      await wait("panel().innerText.includes('is required')");
      if (installed.length) {
        await ev(`{
          const field=panel().querySelector('textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Review the latest changes.');
          field.dispatchEvent(new Event('input',{bubbles:true}));
        }`);
      } else await ev(`fill('Program',${JSON.stringify(process.execPath)})`);
      await click('Continue');
      await wait("panel().querySelector('input[type=time]')");
      await cdp.screenshot(join(run.screensDir,'when-'+width+'.png'));
      await click('Review changes');
      await wait("btn('Save job')");
      await cdp.screenshot(join(run.screensDir,'review-'+width+'.png'));
      await click('Discard');
    }
    await ev("__plug.kernel.getApi().setSettings({terminalBackgrounds:{}})");
    await click('New job');
    await wait("btn('Continue')");
    await ev("fill('Display name','Weekly résumé')");
    await ev(`fill('Program',${JSON.stringify(process.execPath)})`);
    await click('Continue');
    await wait("panel().querySelector('select[aria-label=Frequency]')");
    await ev(`{
      const el=panel().querySelector('select[aria-label=Frequency]');
      el.value='Weekly'; el.dispatchEvent(new Event('change',{bubbles:true}));
    }`);
    await wait("panel().querySelector('select[aria-label=Day]')");
    await click('Review changes');
    await click('Save job');
    await wait("btn('Edit')");
    const first=cli('list').jobs[0];
    assert.match(first.id,/^job-[a-z0-9-]+$/);
    assert.equal(first.job.name,'Weekly résumé');
    assert.equal(first.job.schedule.cron,'0 9 * * 1');
    await click('Edit');
    await wait("btn('Continue')");
    await ev("fill('Display name','Renamed')");
    await click('Continue');
    await click('Review changes');
    await click('Save job');
    await wait("btn('Remove') && panel().innerText.includes('Renamed')");
    assert.equal(cli('list').jobs[0].id,first.id);
    await click('Remove');
    await click('Confirm Remove');
    await wait("panel().innerText.includes('Create a job')");
    await wait("!document.querySelector('.plug-shell > .plug-terminal-backdrop')");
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
    await wait("btn('Continue')");
    await ev("btn('Continue').click()");
    await wait("btn('Review changes')");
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
