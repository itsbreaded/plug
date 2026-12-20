import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, prepareRun, sleep } from './lib-run.mjs';

const binary=join(appDir,'packages/default-bundle/mods/scheduler/generated',process.platform==='win32'?'scheduler-windows.exe':'scheduler-linux');
const run=prepareRun({prefix:'plug-sc-load'});
console.log(run.runId,statSync(binary).size,'bytes');
for (const count of [0,100,1000]) {
  const root=join(run.runDir,String(count));
  const jobs=join(root,'jobs');
  mkdirSync(jobs,{recursive:true});
  const base={version:1,cwd:root,enabled:true,action:{type:'command',program:process.execPath,
    args:['-e',"require('fs').writeFileSync('proof','done')"]},schedule:{intervalSeconds:3600,start:new Date(Date.now()+3600000).toISOString()}};
  for(let i=0;i<count;i++) writeFileSync(join(jobs,i+'.json'),JSON.stringify({...base,id:String(i)}));
  const worker=spawn(binary,['serve'],{env:{...run.env,PLUG_SCHEDULER_HOME:root},stdio:'inherit',windowsHide:true});
  try {
    for(let i=0;i<100&&!existsSync(join(root,'state.json'));i++) await sleep(100);
    assert.ok(existsSync(join(root,'state.json')));
    const metrics=()=>process.platform==='win32'?JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',
      'Get-Process -Id '+worker.pid+' | Select-Object CPU,WorkingSet64 | ConvertTo-Json'],{windowsHide:true})):null;
    const before=metrics();
    await sleep(2000);
    const after=metrics();
    const due=Date.now()+1500;
    writeFileSync(join(jobs,'proof.json'),JSON.stringify({...base,id:'proof',schedule:{at:new Date(due).toISOString()}}));
    for(let i=0;i<150&&!existsSync(join(root,'proof'));i++) await sleep(50);
    assert.equal(readFileSync(join(root,'proof'),'utf8'),'done');
    console.log({count,before,after,delayMs:statSync(join(root,'proof')).mtimeMs-due});
  } finally { worker.kill(); }
}
