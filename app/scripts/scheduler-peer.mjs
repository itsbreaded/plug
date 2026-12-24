import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { appDir, prepareRun, startIsolatedCore, stopIsolatedCore, sleep } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({prefix:'plug-sc'});
const peer = prepareRun({prefix:'plug-sc-peer'});
const binary = join(appDir,'packages/default-bundle/mods/scheduler/generated/scheduler-windows.exe');
const home = join(peer.runDir,'home');
const root = join(home,'.plug-scheduler');
run.env.PLUG_SCHEDULER_REMOTE_HOME = home;
peer.env.HOME = peer.workDir;
const output = join(peer.workDir,'out.txt');
let worker, core, target;
const rpc = (command, args = {}) => {
  const data = {machine:'peer', coreId:core.manifest.coreId, command, ...args};
  const reply = JSON.parse(execFileSync(binary,['rpc'],{input:JSON.stringify(data),env:run.env,windowsHide:true}));
  if (reply.error) throw Error(reply.error);
  return reply;
};
try {
  core = await startIsolatedCore(run);
  target = await startIsolatedCore(peer);
  assert.notEqual(core.manifest.coreId,target.manifest.coreId);
  const transport = connectSessionPeer(run,peer);
  await sleep(1000);
  assert.equal(rpc('status').state,'absent');
  const data = readFileSync(binary);
  const stage = JSON.parse(execFileSync('hc',['file','write','--on','peer','--cwd',home,'.plug-scheduler/bin/scheduler.exe'],{input:data,env:run.env,windowsHide:true}));
  assert.equal(join(stage.path),join(root,'bin','scheduler.exe'));
  assert.ok(data.equals(readFileSync(stage.path)));
  worker = spawn(stage.path,['serve'],{env:{ ...peer.env, PLUG_SCHEDULER_HOME:root },windowsHide:true,stdio:'inherit'});
  await sleep(500);
  const status = rpc('status');
  assert.equal(status.root,root);
  assert.equal(status.state,'running');
  const {installation} = status;
  const job = {version:1,id:'remote',enabled:true,cwd:peer.workDir,schedule:{at:new Date(Date.now()+3500).toISOString()},
    action:{type:'command',program:process.execPath,args:['-e',"require('fs').appendFileSync('out.txt','ran')"]}};
  const result = rpc('apply',{installation,revision:'-',text:JSON.stringify(job)});
  assert.equal(result.id,job.id);
  transport.disconnect();
  await sleep(4500);
  assert.ok(existsSync(output));
  assert.equal(readFileSync(output,'utf8'),'ran');
  transport.reconnect();
  for (let i=0;i<30;i++) {
    await sleep(500);
    try { if (rpc('status').state==='running') break; } catch {}
  }
  assert.equal(rpc('history',{installation}).runs[0].state,'succeeded');
  assert.equal(readFileSync(output,'utf8'),'ran');
  console.log('PASS disconnected peer',run.runId,peer.runId);
} finally {
  worker?.kill();
  if(core) stopIsolatedCore(run);
  if(target) stopIsolatedCore(peer);
}
