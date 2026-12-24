// Opt-in. Uses the installed assistant and a disposable scheduler and core.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { piProvider } from './pi-provider-fixture.mjs';

const program = process.argv[2];
assert(['codex','claude','pi','omp'].includes(program));
const run = prepareRun({ prefix:'plug-scheduler-conversations-'+program,runsDir:join(homedir(),'.cache','plug-session-runs') });
const {env,workDir} = run;
console.log(run.runId,program);
env.PLUG_SCHEDULER_HOME = join(run.runDir,'worker');
env.PLUG_BACKGROUND_TEST='1';
if (program==='codex') {
  env.CODEX_HOME=join(env.HOME,'.codex');
  mkdirSync(env.CODEX_HOME,{recursive:true});
  writeFileSync(join(env.CODEX_HOME,'config.toml'),`check_for_update_on_startup = false
[projects.${JSON.stringify(workDir)}]
trust_level = "trusted"
`);
  if (!env.OPENAI_API_KEY) copyFileSync(join(process.env.CODEX_HOME || join(homedir(),'.codex'),'auth.json'),join(env.CODEX_HOME,'auth.json'));
}
const binary = join(appDir,'packages/default-bundle/mods/scheduler/generated',
  process.platform === 'win32' ? 'scheduler-windows.exe' : 'scheduler-linux');
const call = (file,args,input) => JSON.parse(execFileSync(file,args,{env,input,windowsHide:true,encoding:'utf8'}));
const cli = (...args) => call(binary,args);
if (program==='claude') {
  env.CLAUDE_CONFIG_DIR=env.HOME;
  if (!env.ANTHROPIC_API_KEY) copyFileSync(join(process.env.CLAUDE_CONFIG_DIR || join(homedir(),'.claude'),'.credentials.json'),join(env.HOME,'.credentials.json'));
  writeFileSync(join(env.HOME,'.claude.json'),JSON.stringify({
    hasCompletedOnboarding:true,theme:'dark',
    projects:{[workDir.replaceAll('\\','/')]:{hasTrustDialogAccepted:true}}
  }));
}
execFileSync('git',['init','-q',workDir],{env,windowsHide:true});
let worker, host;
const fixture = ['pi','omp'].includes(program) && await piProvider(run, program, messages => {
  // Only the conversation supplied by the CLI can reveal the original marker.
  const users = messages.filter(m => m.role === 'user');
  return JSON.stringify(users).match(/(?:orchid|iris)-[0-9a-f]{8}/g)?.at(-1) || 'unknown';
});
const core = await startIsolatedCore(run);
async function start() {
  worker = spawn(binary,['serve'],{env,windowsHide:true,stdio:'inherit'});
  for (let i=0;i<50 && cli('status').state!=='running';i++) await sleep(200);
  assert.equal(cli('status').state,'running');
}
let marker = 'orchid-'+randomUUID().slice(0,8);
async function turn(mode, prompt, revision) {
  const job = {version:1,id:mode,enabled:!revision,cwd:workDir,timeoutSeconds:120,
    schedule:!revision ? {at:new Date(Date.now()+2500).toISOString()} : {cron:'0 8 * * *',zone:'UTC'},
    action:{type:'harness',program,mode,...(fixture && {model:'plug-fixture/fixture'}),prompt:'Use no tools. '+prompt}};
  const saved = call(binary,['apply','-',...(revision ? ['--revision',revision] : ['--if-absent'])],JSON.stringify(job));
  if (revision) cli('run',mode,'--request-id',randomUUID());
  for (let i=0;i<135;i++) {
    await sleep(1000);
    const record=cli('history',mode).runs.find(r=>r.revision===saved.revision);
    if (!record?.end) continue;
    assert.equal(record.trigger,revision ? 'manual' : 'schedule');
    const log=cli('logs',record.id);
    assert.equal(record.state,'succeeded',record.reason+' '+log.text.slice(0,500));
    assert(record.sessionId);
    assert.equal(log.result.trim(),marker);
    console.log(mode,record.sessionId,'verified reply');
    return {...record,revision:saved.revision};
  }
  assert.fail('Run did not complete');
}
try {
  const coreId=()=>call('hc',['server','status','--json']).core.id;
  assert.equal(coreId(),core.manifest.coreId);
  await start();
  const prompt='Remember this marker and reply only with it: '+marker;
  const first=await turn('continuing',prompt);
  worker.kill();
  await once(worker,'exit');
  await start();
  const next=await turn('continuing','Reply only with the marker from my previous message.',first.revision);
  assert.equal(next.sessionId,first.sessionId);
  const single=await turn('batch',prompt);
  assert.notEqual(single.sessionId,next.sessionId);
  const originalMarker=marker;
  marker='iris-'+randomUUID().slice(0,8);
  const other=await turn('batch','Reply only with: '+marker,single.revision);
  assert.notEqual(single.sessionId,other.sessionId);
  host=await launchApp(run);
  const {cdp}=host;
  const wait=expr=>cdp.waitFor('!!('+expr+')',{timeoutMs:20000,label:expr});
  await cdp.evaluate(`plug.action('space.new',{name:'Check',folder:${JSON.stringify(workDir)}})`);
  await wait('__plug.kernel.getActiveContext().address');
  await cdp.evaluate(`{
    window.panel=()=>document.querySelector('[data-scheduler]');
    window.button=label=>[...panel().querySelectorAll('button')].find(b=>b.textContent.trim()===label);
    document.querySelector('.plug-search-bar button[aria-label="Scheduler"]').click();
  }`);
  await wait("panel() && button('History')");
  await cdp.evaluate("button('History').click()");
  await wait("panel().querySelectorAll('article .sc-job').length===4");
  await cdp.evaluate("panel().querySelectorAll('article .sc-job')[1].click()");
  await wait(`button('Resume conversation') && panel().textContent.includes('${single.sessionId}')`);
  for (const width of [680,1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
    await sleep(400);
    await cdp.screenshot(join(run.screensDir,'conversation-'+width+'.png'));
  }
  await cdp.evaluate("button('Resume conversation').click()");
  await wait("button('Open in terminal')").catch(async error => {
    console.log(await cdp.evaluate("panel().textContent.slice(-1100)"));
    throw error;
  });
  const runs=cli('history','batch').runs;
  assert.equal(runs.length,2);
  const restored=runs[1];
  assert.equal(restored.id,single.id);
  assert.equal(restored.core,coreId());
  assert.equal(coreId(),core.manifest.coreId);
  await cdp.evaluate("button('Open in terminal').click()");
  await wait(`__plug.kernel.getActiveAddress()===${JSON.stringify(restored.terminal)}`);
  await sleep(4500);
  const terminal=call('hc',['get','--json',restored.terminal]);
  if (terminal.state!=='live') {
    console.log(execFileSync('hc',['read','--lines','30',restored.terminal],{env,windowsHide:true,encoding:'utf8'}).slice(-900));
  }
  assert.equal(terminal.state,'live');
  assert.equal(terminal.labels['scheduler.run'],single.id);
  await cdp.screenshot(join(run.screensDir,'resumed.png'));
  const read=()=>cdp.evaluate('__plug.kernel.manager.records.get(__plug.kernel.getActiveAddress()).surface.element.textContent');
  let surface=await read();
  if (/Trust project folder|Trust this folder\?|Yes, I trust this folder/.test(surface)) {
    assert.equal(coreId(),core.manifest.coreId);
    assert.equal(call('hc',['get','--json',restored.terminal]).labels['scheduler.run'],single.id);
    call('hc',['keys','--json',restored.terminal,'enter']);
    await sleep(4500);
    surface=await read();
  }
  await cdp.screenshot(join(run.screensDir,'restored.png'));
  assert(surface.includes(originalMarker),surface.replace(/\s+/g,' ').slice(-700));
  console.log('Verified original marker in resumed conversation');
} finally {
  if (fixture) fixture.server.close();
  await host?.close();
  worker?.kill();
  stopIsolatedCore(run);
}
