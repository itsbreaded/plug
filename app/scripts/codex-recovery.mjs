import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homedir } from 'node:os';
import http from 'node:http';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { replyCodex } from './lib-model-response.mjs';
import { appDir, prepareRun, startIsolatedCore, stopIsolatedCore, hcCommand, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix:'plug-codex-recovery', runsDir:join(homedir(),'.cache','plug-session-runs') });
console.log(run.runId);
const { env, workDir } = run;
for (const name of Object.keys(env)) if (/^(CODEX|OPENAI|HC_TERMINAL_ID|PLUG_RECOVERY)/i.test(name)) delete env[name];
env.PLUG_RECOVERY_DOCUMENTS = join(workDir,'Documents');
env.CODEX_HOME = join(run.runDir,'codex-profile');
env.PLUG_TEST_CODEX_TOKEN = 'fixture-only';
const cli = join(appDir,'out','automation','bin','plug.exe');
const recovery = (...args) => execFileSync(cli,['recovery',...args],{env,encoding:'utf8',windowsHide:true});
const requests = [];
const server = http.createServer(async (req,res) => {
  if (req.url !== '/v1/responses') return res.writeHead(404).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  requests.push(JSON.parse(Buffer.concat(chunks)).input);
  replyCodex(res);
});
function hc(...args) {
  const result = hcCommand(args,env);
  assert.equal(result.status,0,result.stderr);
  return result.stdout;
}
let address;
const read = () => hc('read',address);
async function wait(pattern) {
  for (let i=0;i<90;i++) {
    if (pattern.test(read())) return;
    await sleep(150);
  }
  throw Error('Timed out waiting for '+pattern);
}
const key = k => hc('keys',address,k);
const quote = s => "'" + s.replaceAll("'","''") + "'";
try {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  fs.mkdirSync(env.CODEX_HOME);
  fs.writeFileSync(join(env.CODEX_HOME,'config.toml'), `model = "fixture-model"
model_provider = "fixture"
check_for_update_on_startup = false
approval_policy = "never"
sandbox_mode = "read-only"
[projects.${JSON.stringify(workDir)}]
trust_level = "trusted"
[model_providers.fixture]
name = "Plug Fixture"
base_url = "http://127.0.0.1:${server.address().port}/v1"
env_key = "PLUG_TEST_CODEX_TOKEN"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
`);
  const unit = id => JSON.parse(recovery('status')).units.find(u => u.id===id);
  for (const id of ['codex','shell:ps5']) {
    const row = unit(id);
    assert.ok(row.target.startsWith(run.runDir));
    recovery('install',id,row.revision);
    // Reproduce a profile installed from a differently cased Windows path.
    const text = fs.readFileSync(row.target,'utf8');
    const changed = text.replaceAll(/([a-z]):(?=\\)/gi, (_, drive) =>
      (drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase()) + ':');
    assert.notEqual(changed,text);
    fs.writeFileSync(row.target,changed);
    assert.equal(unit(id).state,'installed');
  }
  const startup = join(workDir,'fixture.ps1');
  fs.writeFileSync(startup,['LOCALAPPDATA','CODEX_HOME','PLUG_RECOVERY_DOCUMENTS','PLUG_TEST_CODEX_TOKEN']
    .map(k => '$env:'+k+'='+quote(env[k])).concat('. '+quote(unit('shell:ps5').target)).join('\r\n'));
  const {manifest} = await startIsolatedCore(run);
  const load = '. '+quote(startup);
  address = JSON.parse(hc('run','--json','--keep','--bg','--no-parent','--cwd',workDir,
    '--','powershell.exe','-NoProfile','-NoExit','-Command',load)).address;
  await wait(/PS /);
  hc('send',address,'if ($env:CODEX_HOME -eq '+quote(env.CODEX_HOME)+' -and (Test-Path Function:codex)) { codex }');
  await wait(/2 hooks are new or changed/);
  key('enter');
  for (const event of ['SessionStart','SessionEnd']) {
    if (event === 'SessionEnd') key('down');
    await wait(new RegExp('›\\s+'+event+'\\s+1'));
    key('enter');
    await wait(/t trust .*esc back/);
    const details = read().replace(/\s/g,'');
    assert.ok(details.includes(run.runId) && details.includes('recoverycapturecodex'));
    key('t');
    await wait(/Trust\s+Trusted/);
    key('esc');
    await wait(/enter review|esc close/);
  }
  key('esc');
  await wait(/fixture-model/);
  hc('send',address,'remember amber orchard');
  await wait(/Fixture received/);
  const records = join(env.LOCALAPPDATA,'Plug','SessionRestoration');
  const record = () => JSON.parse(fs.readFileSync(join(records,fs.readdirSync(records)[0])));
  const before = record();
  assert.equal(before.id,'codex');
  console.log('Captured',before.session);
  stopIsolatedCore(run);
  assert.equal((await startIsolatedCore(run)).manifest.coreId,manifest.coreId);
  await wait(/PS |Resuming/);
  if (!read().includes('Resuming')) hc('send',address,load);
  await wait(/Resuming codex/);
  await wait(/Fixture received/);
  hc('send',address,'which orchard');
  const resumed = () => requests.find(input => JSON.stringify(input).includes('which orchard'));
  for(let i=0;i<90 && !resumed();i++) await sleep(150);
  assert.ok(resumed(), 'No follow-up request');
  assert.match(JSON.stringify(resumed()),/remember amber orchard.*Fixture received.*which orchard/);
  assert.equal(record().session,before.session);
  assert.notEqual(record().pid,before.pid);
  await wait(/Fixture received[\s\S]*Fixture received/);
  hc('send',address,'/quit');
  await wait(/PS /);
  assert.deepEqual(fs.readdirSync(records).filter(name => name.endsWith('.json')), []);
  console.log('Codex resumed the original transcript after core restart and cleared the record on quit.');
} catch (error) {
  if (address) console.error(read().slice(-1700));
  throw error;
} finally {
  stopIsolatedCore(run);
  server.close();
}
