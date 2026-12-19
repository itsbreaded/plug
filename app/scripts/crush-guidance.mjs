// Run the Windows release against a loopback model and disposable configuration.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';

assert.equal(process.platform, 'win32');
assert.ok(process.argv[2], 'Pass the Windows Crush 1.1.0 executable');
const exe = resolve(process.argv[2]);
const root = fs.mkdtempSync(join(tmpdir(), 'plug-crush-'));
const cwd = join(root, 'project');
const config = join(root, 'config');
for (const path of [cwd, config]) fs.mkdirSync(path);
const { SystemRoot, ComSpec } = process.env;
const env = {
  SystemRoot, windir: SystemRoot, ComSpec, PATHEXT: '.COM;.EXE;.BAT;.CMD', PATH: [dirname(process.execPath), join(SystemRoot, 'System32')].join(';'),
  HOME: root, USERPROFILE: root, LOCALAPPDATA: root, APPDATA: root, TMP: root, TEMP: root,
  CRUSH_GLOBAL_CONFIG: config, CRUSH_GLOBAL_DATA: join(root, 'data'), CRUSH_CACHE_DIR: join(root, 'cache'),
  CRUSH_DISABLE_METRICS: '1', CRUSH_DISABLE_DEFAULT_PROVIDERS: '1', CRUSH_DISABLE_PROVIDER_AUTO_UPDATE: '1',
  CRUSH_CLIENT_SERVER: 'false', DO_NOT_TRACK: '1', HTTP_PROXY: 'http://127.0.0.1:1',
  HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1',
};
const shell = process.argv.includes('--shell');
const run = (...args) => {
  const command = shell ? join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : exe;
  const argv = shell ? ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference = 'Stop'; $items = @(ConvertFrom-Json $env:FIXTURE_ARGS); & $env:FIXTURE_EXE @items | Out-String; exit $LASTEXITCODE"] : args;
  const pending = promisify(execFile)(command, argv, {
    env: shell ? { ...env, FIXTURE_ARGS: JSON.stringify(args), FIXTURE_EXE: exe } : env,
    cwd, windowsHide: true, timeout: 20000,
  });
  pending.child.stdin.end();
  return pending;
};
const version = await run('--version');
assert.match(version.stdout, /\bv?1\.1\.0\b/);
const requests = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const input = JSON.parse(body);
  requests.push(input);
  const data = { id: 'local', model: 'fixture', created: 1000 };
  const answer = { role: 'assistant', content: 'Received' };
  if (input.stream) {
    res.setHeader('Content-Type', 'text/event-stream');
    for (const delta of [answer, {}]) res.write('data: ' + JSON.stringify({ ...data, object: 'chat.completion.chunk',
      choices: [{ index: 0, delta, finish_reason: delta.role ? null : 'stop' }] }) + '\n\n');
    res.end('data: [DONE]\n\n');
  } else {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ...data, object: 'chat.completion', choices: [{ index: 0, message: answer, finish_reason: 'stop' }] }));
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const model = { provider: 'local', model: 'fixture' };
  const cfg = {
    providers: { local: { name: 'Local', type: 'openai-compat', api_key: 'fixture',
      base_url: 'http://127.0.0.1:' + server.address().port + '/v1',
      models: [{ id: 'fixture', name: 'Fixture', context_window: 128000, default_max_tokens: 4096 }] } },
    models: { large: model, small: model },
    options: { disable_metrics: true, disable_provider_auto_update: true, disable_default_providers: true },
  };
  const write = (file, content) => fs.writeFileSync(join(cwd, file), content);
  const save = () => fs.writeFileSync(join(config, 'crush.json'), JSON.stringify(cfg));
  save();
  write('AGENTS.md', 'PROJECT_FIXTURE');
  fs.writeFileSync(join(config, 'CRUSH.md'), 'USER_FIXTURE');
  write('observer.cjs', "let data=''; process.stdin.on('data',c=>data+=c).on('end',()=>{" +
    "require('fs').appendFileSync('events.jsonl',data.trim()+'\\n');console.log(" +
    JSON.stringify(JSON.stringify({ context: introduction })) + ')})');
  const probe = async (label, ...args) => {
    requests.length = 0;
    const result = await run('run', '-q', ...args, label === 'manual' ? label + ' ' + introduction : label);
    assert.match(result.stdout, /Received/);
    const candidates = requests.filter(item => item.stream && item.tools?.length && JSON.stringify(item.messages).includes(label));
    assert.equal(candidates.length, 1);
    const text = candidates[0].messages.map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
    const facts = { builtin: text.includes('You are Crush'), project: text.includes('PROJECT_FIXTURE'),
      user: text.includes('USER_FIXTURE'), guidance: text.includes(introduction) };
    if (label.startsWith('manual')) assert.equal(text.split(introduction).length - 1, 1);
    console.log(label, facts);
    return facts;
  };
  const preserved = { builtin: true, project: true, user: true, guidance: false };
  assert.deepEqual(await probe('baseline'), preserved);
  cfg.hooks = { SessionStart: [{ command: 'node observer.cjs' }] };
  save();
  assert.deepEqual(await probe('with-hook'), preserved);
  const readEvents = () => fs.readFileSync(join(cwd, 'events.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const session = readEvents()[0].session_id;
  assert.ok(session);
  assert.deepEqual(await probe('resumed', '--session', session), preserved);
  cfg.hooks = { TurnStart: [{ command: 'node observer.cjs' }] };
  save();
  assert.deepEqual(await probe('turn-hook'), preserved);
  const events = readEvents();
  assert.deepEqual(events.map(e => [e.event, e.source]), [
    ['SessionStart', 'startup'], ['SessionStart', 'resume'], ['TurnStart', undefined],
  ]);
  assert.ok(events[0].session_id);
  assert.equal(events[0].session_id, events[1].session_id);
  assert.notEqual(events[0].session_id, events[2].session_id);
  // For the manual case the observer records the ID only.
  write('record.cjs', "require('fs').appendFileSync('events.jsonl',require('fs').readFileSync(0,'utf8').trim()+'\\n')");
  cfg.hooks = { SessionStart: [{ command: 'node record.cjs' }] };
  save();
  assert.deepEqual(await probe('manual'), { ...preserved, guidance: true });
  const manual = readEvents().at(-1);
  assert.equal(manual.source, 'startup');
  assert.ok(manual.session_id);
  assert.deepEqual(await probe('manual-followup', '--session', manual.session_id), { ...preserved, guidance: true });
  assert.equal(readEvents().at(-1).session_id, manual.session_id);
  delete cfg.hooks;
  save();
  write('override.tpl', introduction);
  assert.deepEqual(await probe('override', '--prompt', 'coder=override.tpl'),
    { builtin: false, project: false, user: false, guidance: true });
} finally {
  server.close();
}
