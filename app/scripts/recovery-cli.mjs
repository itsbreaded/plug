// Portable CLI + real disposable core. Agent commands only log their arguments.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { appDir, prepareRun, startIsolatedCore, stopIsolatedCore, hcCommand, sleep } from './lib-run.mjs';

const run = prepareRun({prefix:'plug-hook-recovery'});
console.log(run.runDir);
const env = run.env;
const cli = resolve(process.argv[2] ?? join(appDir,'dist','Plug-win32-x64','bin','plug.exe'));
const profile = join(run.workDir, 'Documents');
const log = join(run.workDir, 'calls.txt');
for (const name of Object.keys(env)) if (/^(CODEX_HOME|CLAUDE_CONFIG_DIR|HERMES_HOME|HC_TERMINAL_ID|PLUG_RECOVERY)$/i.test(name)) delete env[name];
env.PLUG_RECOVERY_DOCUMENTS = profile;
env.CODEX_HOME = join(env.USERPROFILE,'.codex');
env.CLAUDE_CONFIG_DIR = join(env.USERPROFILE,'.claude');
env.HERMES_HOME = join(env.USERPROFILE,'.hermes');
const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH');
env[key] = run.workDir + ';' + env[key];
for (const agent of ['codex','claude']) {
  fs.writeFileSync(join(run.workDir,agent+'.cmd'), '@echo '+agent+' %* >> "'+log+'"\r\n');
}
function command(args, address, payload, ok = true) {
  const r = spawnSync(cli, ['recovery', ...args], {env:address ? {...env,HC_TERMINAL_ID:address} : env,
    input:JSON.stringify(payload),encoding:'utf8',timeout:20000,windowsHide:true});
  assert.equal(r.status,ok ? 0 : 1,r.stderr);
  return r.stdout;
}
function status(id) {
  return JSON.parse(command(['status'])).units.find(row=>row.id===id);
}
function codexHook(event, address, payload) {
  const { hooks } = JSON.parse(fs.readFileSync(status('codex').target, 'utf8'));
  const entries = hooks[event].flatMap(group => group.hooks)
    .filter(entry => entry.command.endsWith(' recovery capture codex'));
  assert.equal(entries.length, 1);
  const script = Buffer.from(entries[0].command, 'utf16le').toString('base64');
  return spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', script], {
    env: { ...env, HC_TERMINAL_ID: address }, input: JSON.stringify(payload),
    encoding: 'utf8', timeout: 15000, windowsHide: true,
  });
}
const agents = JSON.parse(command(['agents']));
assert.ok(agents.includes('codex') && agents.includes('claude'));
const hermes = join(run.workDir,'hermes.cmd');
fs.writeFileSync(hermes, '@echo hermes >> "'+log+'"\r\n');
const preview = JSON.parse(command(['status','--passive']));
assert.equal(preview.deferHermes, true);
assert.ok(preview.units.some(unit => unit.id === 'codex' && unit.state === 'missing'));
assert.ok(!preview.units.some(unit => unit.id.startsWith('hermes:')));
fs.unlinkSync(hermes);
assert.ok(!fs.existsSync(log), 'Agent discovery must leave fixture launchers untouched');
function hc(...args) {
  const result = hcCommand(args,env);
  assert.equal(result.status,0,result.stderr);
  return result.stdout;
}
async function until(fn) {
  for(let i=0;i<100;i++) { if(fn()) return; await sleep(120); }
  throw Error('Timed out: '+fn);
}
const original = {hooks:{SessionStart:[{hooks:[{type:'command',command:'echo existing'}]}]},other:true};
const stale = status('codex');
assert.ok(stale.target.startsWith(env.USERPROFILE));
fs.mkdirSync(env.CODEX_HOME,{recursive:true});
fs.writeFileSync(stale.target,JSON.stringify(original));
command(['install','codex',stale.revision],undefined,undefined,false);
const ids = ['codex','claude','shell:ps5'];
for (const id of ids) {
  const unit = status(id);
  assert.ok(unit.target.startsWith(run.runDir));
  command(['install',id,unit.revision]);
  assert.equal(status(id).state,'installed');
}
const partial = JSON.parse(fs.readFileSync(stale.target,'utf8'));
for (const event of ['SessionStart', 'SessionEnd']) {
  const recovery = partial.hooks[event].flatMap(group => group.hooks)
    .find(entry => entry.command.endsWith(' recovery capture codex'));
  recovery.command = '"' + cli + '" recovery capture codex';
}
fs.writeFileSync(stale.target,JSON.stringify(partial));
const failed = codexHook('SessionStart', '', {});
assert.equal(failed.status, 1);
assert.match(failed.stderr, /UnexpectedToken/);
const repair = status('codex');
assert.equal(repair.state,'partial');
command(['repair','codex',repair.revision]);
assert.equal(status('codex').state,'installed');
assert.deepEqual(JSON.parse(fs.readFileSync(stale.target,'utf8')).hooks.SessionStart[0], original.hooks.SessionStart[0]);
// Keep already trusted Codex hooks usable after adopting its timeout cap.
const trusted = JSON.parse(fs.readFileSync(stale.target, 'utf8'));
const endHook = trusted.hooks.SessionEnd[0].hooks[0];
assert.equal(endHook.timeout, 3);
endHook.timeout = 10;
fs.writeFileSync(stale.target, JSON.stringify(trusted));
assert.equal(status('codex').state, 'installed');
const loader = status('shell:ps5').target;
// Core rebuilds the Windows user environment on restart. Redirect the
// profile explicitly so both CLI invocations use the same disposable files.
const startup = join(run.workDir,'fixture.ps1');
fs.writeFileSync(startup, ['LOCALAPPDATA','CODEX_HOME','CLAUDE_CONFIG_DIR','PLUG_RECOVERY_DOCUMENTS']
  .map(key => "$env:"+key+"='"+env[key].replaceAll("'","''")+"'")
  .concat(["$env:Path='"+run.workDir+";'+$env:Path", ". '"+loader+"'"]).join('\r\n'));
const {manifest} = await startIsolatedCore(run);
const panes = [];
try {
  for (const agent of ['codex','claude','codex','claude']) {
    const {address} = JSON.parse(hc('run','--json','--keep','--bg','--no-parent','--cwd',run.workDir,
      '--','powershell.exe','-NoProfile','-NoExit','-Command',". '"+startup+"'"));
    panes.push(address);
    await until(()=>hc('read',address).includes('PS '));
    const payload = {hook_event_name:'SessionStart',session_id:'session-'+address,cwd:run.workDir};
    if (agent === 'codex') {
      const captured = codexHook('SessionStart', address, payload);
      assert.equal(captured.status, 0, captured.stderr);
      if (panes.length === 3) {
        const ended = codexHook('SessionEnd', address, { ...payload, hook_event_name: 'SessionEnd', reason: 'other' });
        assert.equal(ended.status, 0, ended.stderr);
        // Codex can subsequently end another loaded chat from the same pane.
        codexHook('SessionEnd', address, { ...payload, session_id:'another-chat', hook_event_name:'SessionEnd', reason:'other' });
      }
    } else {
      command(['capture',agent],address,payload);
    }
  }
  const records = join(env.LOCALAPPDATA,'Plug','SessionRestoration');
  assert.equal(fs.readdirSync(records).length,3);
  assert.ok(!fs.existsSync(log));
  stopIsolatedCore(run);
  const restarted = await startIsolatedCore(run);
  assert.equal(restarted.manifest.coreId,manifest.coreId);
  for(const address of panes) {
    await until(()=>/PS |Resuming/.test(hc('read',address)));
    // A fallback shell may not load the redirected Documents profile.
    if (!hc('read',address).includes('Resuming')) hc('send',address,". '"+startup+"'");
  }
  await until(()=>hc('read',panes[3]).includes('Resuming'));
  hc('keys',panes[3],'esc');
  await until(()=>fs.existsSync(log) && fs.readFileSync(log,'utf8').trim().split(/\r?\n/).length===2);
  for(const address of panes) hc('send',address,". '"+startup+"'");
  await sleep(3900);
  assert.deepEqual(fs.readFileSync(log,'utf8').trim().split(/\r?\n/).map(line=>line.trim()).sort(),
    ['claude --resume session-'+panes[1], 'codex --no-daemon resume session-'+panes[0]]);
  for(const id of ids) command(['remove',id,status(id).revision]);
  assert.deepEqual(JSON.parse(fs.readFileSync(stale.target,'utf8')),original);
  console.log('Packaged recovery preserved unrelated hooks, rejected stale review, restored both IDs once and skipped intentional exit and Esc.');
} catch (e) {
  for(const address of panes) console.error(hc('read',address).trim().slice(-420));
  throw e;
} finally { stopIsolatedCore(run); }
