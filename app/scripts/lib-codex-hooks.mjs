import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { appDir, verifyNoDefaultEndpoint } from './lib-run.mjs';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';

// Confine the review flow to one generated hook in a new throwaway profile.
// The wrapper observes fixture IDs for assertions. The shipped hook never stores them.
export async function reviewFixture(run, cdp, invoke, exe, profile) {
  verifyNoDefaultEndpoint(run);
  assert.equal(profile, join(run.runDir, 'codex-profile'));
  assert.equal(run.env.CODEX_HOME, profile);
  const hook = join(appDir, 'dist', 'Plug-win32-x64', 'resources', 'app', 'packages',
    'default-bundle', 'mods', 'harness-support', 'codex-session-start.mjs');
  assert.ok(fs.existsSync(hook));
  const script = join(profile, 'plug-fixture.cjs');
  const code = `const fs = require('node:fs');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const output = require('node:child_process').execFileSync(process.execPath, [${JSON.stringify(hook)}],
  { input: JSON.stringify(input), windowsHide: true });
fs.appendFileSync(__dirname + '/events.jsonl', JSON.stringify({
  source: input.source, session: input.session_id, cwd: input.cwd, supplied: output.length > 0,
  terminal: process.env.HC_TERMINAL_ID, pane: process.env.PLUG_PANE_ID, tty: !!process.stdout.isTTY
}) + '\\n');
process.stdout.write(output);`;
  const quote = path => "'" + path.replaceAll('\\', '/').replaceAll("'", "''") + "'";
  const command = '& ' + quote(process.execPath) + ' ' + quote(script);
  const config = JSON.stringify({ hooks: { SessionStart: [
    { matcher: 'startup|resume', hooks: [{ type: 'command', command }] },
  ] } });
  const file = join(profile, 'hooks.json');
  const instructions = join(profile, 'AGENTS.md');
  fs.writeFileSync(script, code, { flag: 'wx' });
  fs.writeFileSync(file, config, { flag: 'wx' });
  fs.writeFileSync(instructions, 'Preserve fixture instructions.', { flag: 'wx' });
  const pane = invoke(['api', 'call', 'space.create', '--stdin'], JSON.stringify({
    cwd: run.workDir, argv: [exe, '--no-daemon'], focus: true,
    env: { CODEX_HOME: profile, PLUG_TEST_CODEX_TOKEN: 'fixture-only' },
  }));
  const key = k => invoke(['pane', 'send-keys', '--pane', pane.paneId, '--keys', k]);
  const screen = `window.__plug.kernel.manager.records.get(${JSON.stringify(pane.terminal)})?.surface?.getState().joinedText`;
  const wait = pattern => cdp.waitFor(`${pattern}.test(${screen})`, { label: 'isolated hook review ' + pattern });
  await wait(/1 hook is new or changed/);
  key('enter');
  await wait(/SessionStart\s+1\s+0\s+1/);
  key('enter');
  await wait(/t trust .*esc back/);
  const details = (await cdp.evaluate(screen)).replace(/\s/g, '');
  assert.ok(details.includes(command.replace(/\s/g, '')));
  assert.ok(details.includes(run.runId + '\\codex-profile\\hooks.json'));
  assert.equal(fs.readFileSync(script, 'utf8'), code);
  assert.equal(fs.readFileSync(file, 'utf8'), config);
  invoke(['pane', 'send-text', '--pane', pane.paneId, '--text', 't']);
  await wait(/Trust\s+Trusted/);
  key('escape');
  await wait(/enter review|esc close|fixture-model/);
  key('escape');
  await wait(/fixture-model/);
  invoke(['space', 'close', '--space', pane.spaceId]);

  return (target, request, existing) => {
    assert.equal(fs.readFileSync(file, 'utf8'), config);
    assert.equal(fs.readFileSync(instructions, 'utf8'), 'Preserve fixture instructions.');
    const events = fs.readFileSync(join(profile, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    const matching = events.filter(event => event.terminal === target.terminal);
    assert.equal(matching.length, 1);
    const [event] = matching;
    assert.equal(event.pane, target.paneId);
    assert.equal(event.cwd, run.workDir);
    assert.equal(event.tty, false);
    assert.equal(event.source, existing ? 'resume' : 'startup');
    assert.equal(event.supplied, !existing);
    assert.match(event.session, /^[a-f0-9-]{36}$/);
    if (existing) assert.equal(event.session, existing);
    const env = { ...run.env, PLUG: '1', PLUG_HOME: run.appHome, PLUG_PANE_ID: target.paneId,
      HC_TERMINAL_ID: target.terminal, PLUG_CLI: join(appDir, 'dist', 'Plug-win32-x64', 'bin', 'plug.exe') };
    const probe = (input, override) => execFileSync(process.execPath, [hook], {
      input, env: { ...env, ...override }, encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    const start = { hook_event_name: 'SessionStart', source: 'startup' };
    assert.equal(probe('malformed'), '');
    assert.equal(probe(JSON.stringify(start), { PLUG: '0' }), '');
    assert.equal(probe(JSON.stringify(start), { PLUG_PANE_ID: 'removed' }), '');
    assert.equal(probe(JSON.stringify({ ...start, agent_type: 'helper' })), '');
    assert.equal(probe(JSON.stringify({ ...start, source: 'fork' })), '');
    const body = JSON.stringify(request);
    assert.ok(body.includes('Preserve fixture instructions.'));
    assert.ok(body.includes('Preserve developer instructions.'));
    assert.equal(body.split(introduction).length - 1, 1);
    return event.session;
  };
}
