// Opt-in. Only a transient unit and unique test home on an authorized Linux host.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore, sleep, testSshTarget } from './lib-run.mjs';

const run = prepareRun({prefix:'plug-sc-ssh'});
run.env.PLUG_BACKGROUND_TEST='1';
run.env.PLUG_SCHEDULER_HOME=join(run.runDir,'local-worker');
const target = testSshTarget(run);
const session = 'plug-sc-'+randomUUID().replaceAll('-','').slice(0,16);
const home = '/tmp/'+session;
const root = home+'/.plug-scheduler';
const dir = join(appDir,'packages/default-bundle/mods/scheduler/generated');
const binary = join(dir,process.platform==='win32'?'scheduler-windows.exe':'scheduler-linux');
run.env.PLUG_SCHEDULER_REMOTE_HOME = home;
const ssh = command => execFileSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',target,command],
  {encoding:'utf8',windowsHide:true,timeout:30000}).trim();
const hc = (args,input) => execFileSync('hc',args,{env:run.env,input,encoding:'utf8',windowsHide:true,timeout:30000}).trim();
const status = op => JSON.parse(ssh('HC_SESSION='+session+' ~/.local/bin/hc server '+op+' --json'));
const socket = () => ssh("grep -F '/herdr-core/"+session+".sock' /proc/net/unix || true");
let core, peer, created, started;
const rpc = (command,params={})=>{
  const reply = JSON.parse(execFileSync(binary,['rpc'],{env:run.env,windowsHide:true,timeout:40000,
    input:JSON.stringify({machine:'peer',command,coreId:core.manifest.coreId,...params})}));
  if (reply.error) throw Error(reply.error);
  return reply;
};
async function connect() {
  hc(['machine','add',target,'--name','peer','--session',session,'--temp','--json']);
  for(let i=0;i<30;i++){
    const list=JSON.parse(hc(['machine','ls','--json']));
    if(list.machines.some(m=>m.id===peer&&m.name==='peer'&&m.state==='connected'))return;
    await sleep(350);
  }
  throw Error('Separate peer identity not confirmed');
}
try{
  core=await startIsolatedCore(run);
  assert.equal(socket(),'');
  assert.equal(ssh('uname -sm'),'Linux x86_64');
  const remote=status('start');
  peer=remote.core.id;
  assert.ok(peer && peer!==core.manifest.coreId);
  assert.equal(status('status').live,0);
  assert.ok(socket().endsWith('/herdr-core/'+session+'.sock'));
  ssh('mkdir -m 700 -- '+home);
  created=true;
  await connect();
  console.log(JSON.parse(hc(['machine','ls','--json'])).machines.map(m=>[m.name,m.state,m.id===peer]));
  assert.equal(rpc('status').state,'absent');
  // The real deployment path must verify and launch the staged executable,
  // then refuse persistent boot registration for this non-profile test root.
  assert.throws(()=>rpc('install'),/custom roots use serve/);
  assert.equal(ssh('find '+root+'/bin -name "stage-*" -print'),'');
  const tests=join(run.runDir,'scheduler-tests');
  execFileSync('go',['-C','scheduler','test','-c','-o',tests,'.'],{
    cwd:appDir,env:{...process.env,GOOS:'linux',GOARCH:'amd64',CGO_ENABLED:'0'},windowsHide:true,
  });
  hc(['file','write','--on','peer',home+'/tests'],readFileSync(tests));
  console.log(ssh('cd '+home+' && chmod 700 tests && TMPDIR='+home+' ./tests -test.timeout=25s'));
  const data=readFileSync(join(dir,'scheduler-linux'));
  const path=root+'/bin/scheduler';
  const stage=JSON.parse(hc(['file','write','--on','peer',path],data));
  assert.equal(stage.path,path);
  assert.equal(ssh('sha256sum '+path).split(' ')[0],createHash('sha256').update(data).digest('hex'));
  ssh('chmod 700 '+path);
  const launch=()=>ssh('systemd-run --user --collect --unit='+session+' --setenv=PLUG_SCHEDULER_HOME='+root+
    ' --setenv=HC_SESSION='+session+' --working-directory='+home+' '+path+' serve');
  launch();
  started=true;
  await sleep(500);
  const info=rpc('status');
  assert.equal(info.root,root);
  assert.equal(info.state,'running');
  assert.equal(info.desktop,true);
  const installation=info.installation;
  assert.equal(rpc('status',{checkBuild:true}).buildStatus,'guide');
  rpc('update-guide',{installation});
  assert.equal(rpc('status',{checkBuild:true}).buildStatus,'current');
  const script=root+'/scripts/record.js';
  const promptFile=root+'/Review notes.md';
  hc(['file','write','--on','peer',promptFile],'Review the report.');
  hc(['file','write','--on','peer',script],"require('fs').appendFileSync('proof','ran');console.log('success')");
  const job={version:1,id:'ssh',enabled:true,cwd:home,schedule:{at:new Date(Date.now()+10000).toISOString()},
    action:{type:'script',interpreter:'/usr/bin/node',file:'scripts/record.js'}};
  const result=rpc('apply',{installation,revision:'-',text:JSON.stringify(job)});
  assert.equal(result.id,job.id);
  hc(['machine','rm','peer']);
  // Delay only the isolated worker past the old five-second cutoff.
  ssh('flock -x '+root+'/state.lock sleep 17');
  assert.equal(ssh('timeout 12 sh -c "until test -s '+home+'/proof; do sleep 0.2; done" && cat '+home+'/proof'),'ran');
  await connect();
  const record=rpc('history',{installation}).runs[0];
  assert.equal(record.state,'succeeded');
  assert.equal(record.trigger,'schedule');
  const lateness=Date.parse(record.start)-Date.parse(record.due);
  assert.ok(lateness>5000,'expected a delayed start, got '+lateness+' ms');
  console.log('Late start in milliseconds',lateness);
  assert.match(rpc('logs',{installation,id:record.id}).text,/success/);
  ssh('systemctl --user restart '+session+'.service');
  await sleep(500);
  assert.equal(rpc('status').installation,installation);
  assert.equal(ssh('cat '+home+'/proof'),'ran');
  assert.throws(()=>rpc('apply',{installation,revision:result.revision,text:JSON.stringify(job)}),/future run time/);
  const future={at:new Date(Date.now()+3600000).toISOString()};
  const display=ssh('loginctl show-user $(id -u) -p Display --value');
  if (!display || ssh('loginctl show-session $(loginctl show-user $(id -u) -p Display --value) -p Type --value')==='tty') {
    const desktop={...job,schedule:future,id:'desktop',enabled:false,action:{type:'command',mode:'desktop',program:'/usr/bin/true'}};
    const {revision}=rpc('apply',{installation,revision:'-',text:JSON.stringify(desktop)});
    const launch=rpc('run',{installation,id:'desktop',revision,requestId:'headless'});
    let check;
    for (let i=0;i<30 && !check?.end;i++) {
      await sleep(300);
      check=rpc('history',{installation}).runs.find(r=>r.id===launch.id);
    }
    assert.equal(check.state,'failed');
    assert.match(check.reason,/graphical login/);
    console.log('Headless Desktop rejected',check.reason);
    rpc('remove',{installation,id:'desktop',revision:check.revision});
  }
  const host=await launchApp(run);
  try {
    const {cdp}=host;
    const wait=expr=>cdp.waitFor('!!('+expr+')',{timeoutMs:25000,label:expr});
    await cdp.evaluate(`plug.action('space.new',{name:'Remote schedule',folder:${JSON.stringify(run.workDir)}})`);
    await wait('__plug.kernel.getActiveContext().address');
    await wait(`__plug.kernel.getState().world.machines.some(m=>m.name==='peer' && m.connected && m.raw.id==='${peer}')`);
    await cdp.evaluate(`document.querySelector('.plug-search-bar button[aria-label="Scheduler"]').click()`);
    await wait('document.querySelector("[data-scheduler] select")');
    await cdp.evaluate(`{
      window.sc=()=>document.querySelector('[data-scheduler]');
      const el=sc().querySelector('select'); el.value='peer';el.dispatchEvent(new Event('change',{bubbles:true}));
    }`);
    await wait("sc().querySelector('.sc-item [data-state=succeeded]') && sc().innerText.includes('ssh')");
    await cdp.evaluate("sc().querySelector('.sc-job-actions button').click()");
    await wait("sc().querySelector('article .sc-job')");
    await cdp.evaluate("sc().querySelector('article .sc-job').click()");
    await wait("sc().querySelector('article section > pre')?.textContent.trim()==='success'");
    await cdp.screenshot(join(run.screensDir,'remote-log.png'));
    await cdp.evaluate(`window.btn=name=>[...sc().querySelectorAll('button')].find(b=>b.textContent===name); btn('Service').click()`);
    await wait("sc().innerText.includes('Up to date') && !btn('Update') && btn('Stop')");
    await cdp.screenshot(join(run.screensDir,'remote-current.png'));
    await cdp.evaluate("btn('New job').click()");
    await wait("btn('Browse…')");
    await cdp.evaluate(`{
      const field=sc().querySelector('input[aria-label="Working directory"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(home)});
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    await cdp.evaluate("btn('Browse…').click()");
    await wait("btn('.plug-scheduler')");
    await cdp.evaluate("btn('.plug-scheduler').click()");
    await wait("btn('bin') && !btn('Use folder').disabled");
    await cdp.evaluate("btn('Use folder').click()");
    await wait(`sc().querySelector('input[aria-label="Working directory"]').value===${JSON.stringify(root)}`);
    const click = async name => {
      const target='btn('+JSON.stringify(name)+')';
      await wait(target+' && !'+target+'.disabled');
      await cdp.evaluate(target+'.click()');
    };
    await click('Script');
    await wait(`sc().querySelector('[aria-label="Browse script files"]')`);
    await cdp.evaluate(`sc().querySelector('[aria-label="Browse script files"]').click()`);
    await click('scripts');
    await click('record.js');
    await click('Use file');
    await wait(`sc().querySelector('[aria-label="Script path"]').value===${JSON.stringify(script)}`);
    // Test the picker without requiring a harness or running a model on the peer.
    const draft={...job,cwd:root,action:{type:'harness',mode:'batch',program:'codex',prompt:'Original'}};
    await click('JSON');
    await wait("sc().querySelector('.sc-code')");
    await cdp.evaluate(`{
      const field=sc().querySelector('.sc-code');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,${JSON.stringify(JSON.stringify(draft))});
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    await click('Form');
    await click('Use a prompt file');
    await click('Review notes.md');
    await cdp.screenshot(join(run.screensDir,'remote-prompt.png'));
    await click('Use file');
    await wait(`sc().querySelector('[aria-label="Prompt file"]').value===${JSON.stringify(promptFile)}`);
    await click('JSON');
    await wait("sc().querySelector('.sc-code')");
    const action=await cdp.evaluate("JSON.parse(sc().querySelector('.sc-code').value).action");
    assert.equal(action.promptFile,promptFile);
    assert.equal(action.prompt,undefined);
  }catch(e){
    console.log(await host.cdp.evaluate('document.body.innerText.slice(-700)'));
    throw e;
  }finally{await host.close();}
  const renamed={...job,schedule:future,id:'SSH résumé'};
  const update=rpc('apply',{installation,from:job.id,revision:result.revision,text:JSON.stringify(renamed)});
  assert.equal(update.id,renamed.id);
  assert.match(rpc('logs',{installation,id:record.id}).text,/success/);
  assert.equal(rpc('history',{installation,id:renamed.id}).runs[0].id,record.id);
  assert.throws(()=>rpc('apply',{installation,revision:'-',text:JSON.stringify({...job,id:'ssh résumé'})}),/already exists/);
  rpc('remove',{installation,id:renamed.id,revision:update.revision});
  assert.equal(rpc('list').jobs.length,0);
  console.log('PASS Linux SSH',run.runId,session);
}finally{
  try{
    if(core) stopIsolatedCore(run);
    if(started) ssh('systemctl --user stop '+session+'.service');
  }finally{
    try{
      if(peer){
        assert.equal(status('status').core.id,peer);
        assert.ok(status('stop').stopped);
        assert.equal(socket(),'');
        const state = '~/.local/state/herdr-core/'+session;
        const accountHome=ssh('realpath ~');
        assert.equal(ssh('realpath '+state),accountHome+'/.local/state/herdr-core/'+session);
        ssh('rm -r -- '+state);
        assert.equal(ssh('test ! -e '+state+' && echo clean'),'clean');
      }
    }finally{
      if(created){
        assert.match(home,/^\/tmp\/plug-sc-[0-9a-f]{16}$/);
        assert.equal(ssh('realpath '+home),home);
        ssh("node -e 'require(\"fs\").rmSync(process.argv[1],{recursive:true})' "+home);
        assert.equal(ssh('test ! -e '+home+' && echo clean'),'clean');
      }
      console.log('Cleanup checked',session);
    }
  }
}
