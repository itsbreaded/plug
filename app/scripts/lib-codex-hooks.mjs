import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { appDir, verifyNoDefaultEndpoint } from './lib-run.mjs';

// Confine the review flow to generated hooks in a new throwaway profile.
export async function reviewFixture(run, cdp, invoke, exe, profile, { turns, ends }) {
  verifyNoDefaultEndpoint(run);
  assert.equal(profile, join(run.runDir, 'codex-profile'));
  assert.equal(run.env.CODEX_HOME, profile);
  const script = join(profile, 'plug-fixture.cjs');
  const code = `const fs = require('node:fs');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const guidePane = input.hook_event_name === 'UserPromptSubmit'
  ? require(${JSON.stringify(join(appDir, 'scripts', 'plug-skill-probe.cjs'))})(${JSON.stringify(run.appHome)})
  : undefined;
fs.appendFileSync(__dirname + '/events.jsonl', JSON.stringify({
  source: input.hook_event_name === 'SessionEnd' ? 'SessionEnd' : input.source ?? input.hook_event_name,
  reason: input.reason, session: input.session_id, cwd: input.cwd, guidePane,
  terminal: process.env.HC_TERMINAL_ID, pane: process.env.PLUG_PANE_ID, tty: !!process.stdout.isTTY
}) + '\\n');`;
  const quote = path => "'" + path.replaceAll('\\', '/').replaceAll("'", "''") + "'";
  const command = '& ' + quote(process.execPath) + ' ' + quote(script);
  const commands = [{ type: 'command', command }];
  const config = JSON.stringify({ hooks: turns
    ? { UserPromptSubmit: [{ hooks: commands }], ...(ends && { SessionEnd: [{ hooks: commands }] }) }
    : { SessionStart: [{ matcher: 'startup|resume|fork', hooks: commands }] } });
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
  await wait(ends ? /2 hooks are new or changed/ : /1 hook is new or changed/);
  key('enter');
  await wait(turns ? /UserPromptSubmit\s+1\s+0\s+1/ : /SessionStart\s+1\s+0\s+1/);
  const review = ends ? ['SessionEnd', 'UserPromptSubmit'] : [turns ? 'UserPromptSubmit' : 'SessionStart'];
  for (const [index, event] of review.entries()) {
    if (index) key('down');
    if (ends) await wait(new RegExp('\\u203a\\s+' + event + '\\s+1\\s+0\\s+1'));
    key('enter');
    await wait(/t trust .*esc back/);
    const details = (await cdp.evaluate(screen)).replace(/\s/g, '');
    assert.ok(details.includes(command.replace(/\s/g, '')), details.slice(-530));
    assert.ok(details.includes(run.runId + '\\codex-profile\\hooks.json'));
    assert.equal(fs.readFileSync(script, 'utf8'), code);
    assert.equal(fs.readFileSync(file, 'utf8'), config);
    invoke(['pane', 'send-text', '--pane', pane.paneId, '--text', 't']);
    await wait(/Trust\s+Trusted/);
    key('escape');
    await wait(/enter review|esc close|fixture-model/);
  }
  key('escape');
  await wait(/fixture-model/);
  invoke(['space', 'close', '--space', pane.spaceId]);

  return (target, request, existing) => {
    assert.equal(fs.readFileSync(file, 'utf8'), config);
    assert.equal(fs.readFileSync(instructions, 'utf8'), 'Preserve fixture instructions.');
    const events = fs.readFileSync(join(profile, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    const matching = events.filter(event => event.terminal === target.terminal && event.source !== 'SessionEnd');
    assert.equal(matching.length, 1);
    const [event] = matching;
    assert.equal(event.pane, target.paneId);
    if (turns) assert.equal(event.guidePane, target.paneId);
    assert.equal(event.cwd, run.workDir);
    assert.equal(event.tty, false);
    assert.equal(event.source, turns ? 'UserPromptSubmit' : existing ? 'resume' : 'startup');
    assert.match(event.session, /^[a-f0-9-]{36}$/);
    if (existing) assert.equal(event.session, existing);
    const body = JSON.stringify(request);
    assert.ok(body.includes('Preserve fixture instructions.'));
    assert.ok(body.includes('Preserve developer instructions.'));
    assert.doesNotMatch(body, /You're running inside Plug\.|plug space create/);
    return event.session;
  };
}
