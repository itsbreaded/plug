import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { appDir, verifyNoDefaultEndpoint } from './lib-run.mjs';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';

// Confine the review flow to generated hooks in a new throwaway profile.
// The wrapper observes fixture IDs for assertions. The shipped hook never stores them.
export async function reviewFixture(run, cdp, invoke, exe, profile, { managed, turns, ends }) {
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
  source: input.hook_event_name === 'SessionEnd' ? 'SessionEnd' : input.source ?? input.hook_event_name,
  reason: input.reason, session: input.session_id, cwd: input.cwd, supplied: output.length > 0,
  terminal: process.env.HC_TERMINAL_ID, pane: process.env.PLUG_PANE_ID, tty: !!process.stdout.isTTY
}) + '\\n');
process.stdout.write(output);`;
  const quote = path => "'" + path.replaceAll('\\', '/').replaceAll("'", "''") + "'";
  const command = '& ' + quote(process.execPath) + ' ' + quote(managed ? hook : script) +
    (managed ? ' --plug-managed-startup-v1' : '');
  const commands = [{ type: 'command', command }];
  let config = JSON.stringify({ hooks: turns
    ? { UserPromptSubmit: [{ hooks: commands }], ...(ends && { SessionEnd: [{ hooks: commands }] }) }
    : { SessionStart: [{ matcher: 'startup|resume|fork', hooks: commands }] } });
  const file = join(profile, 'hooks.json');
  const instructions = join(profile, 'AGENTS.md');
  const status = () => invoke(['integration', 'list']).find(row => row.harness === 'codex').managedStartup;
  if (managed) {
    assert.equal(status()?.file, file, 'Only modify the fixture profile');
    assert.equal(status().state, 'not_installed');
    assert.equal(fs.existsSync(file), false);
    const setup = "document.querySelector('section[aria-label=\"Codex startup\"]')";
    await cdp.evaluate("window.__plug.kernel.runPluginCommand('integration.install', undefined, 'harness-support')");
    await cdp.waitFor(setup + "?.textContent.includes('Install hook')", { label: 'hook setup' });
    assert.equal(await cdp.evaluate(setup + '.textContent.includes(' + JSON.stringify(file) + ')'), true);
    for (const width of [1280, 540]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 810, deviceScaleFactor: 1, mobile: false });
      await cdp.waitFor(setup + '.scrollWidth <= ' + setup + '.clientWidth');
      await cdp.screenshot(join(run.screensDir, 'codex-install-' + width + '.png'));
    }
    const click = setup + ".querySelector('button').click()";
    await cdp.evaluate(click);
    await cdp.waitFor(setup + "?.textContent.includes('Remove hook')");
    await cdp.screenshot(join(run.screensDir, 'codex-installed.png'));
    assert.equal(status().state, 'current');
    await cdp.evaluate(click);
    await cdp.waitFor(setup + "?.textContent.includes('Install hook')");
    assert.equal(status().state, 'not_installed');
    await cdp.evaluate("window.__plug.kernel.getApi().openOverlay(null); true");
    assert.equal(invoke(['integration', 'install', 'codex']).changed, true);
    assert.equal(invoke(['integration', 'install', '--target', 'codex']).changed, false);
    assert.equal(status().state, 'current');
    config = fs.readFileSync(file, 'utf8');
    assert.deepEqual(JSON.parse(config), { hooks: { SessionStart: [
      { matcher: 'startup', hooks: [{ type: 'command', command }] },
    ] } });
  } else {
    fs.writeFileSync(script, code, { flag: 'wx' });
    fs.writeFileSync(file, config, { flag: 'wx' });
  }
  fs.writeFileSync(instructions, 'Preserve fixture instructions.', { flag: 'wx' });
  if (managed) await cdp.send('Emulation.setDeviceMetricsOverride',
    { width: 1840, height: 960, deviceScaleFactor: 1, mobile: false });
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
    if (!managed) assert.equal(fs.readFileSync(script, 'utf8'), code);
    assert.equal(fs.readFileSync(file, 'utf8'), config);
    invoke(['pane', 'send-text', '--pane', pane.paneId, '--text', 't']);
    await wait(/Trust\s+Trusted/);
    key('escape');
    await wait(/enter review|esc close|fixture-model/);
  }
  key('escape');
  await wait(/fixture-model/);
  invoke(['space', 'close', '--space', pane.spaceId]);

  if (managed) return () => {
    assert.equal(status().file, file);
    assert.equal(status().state, 'current');
    const other = { matcher: 'startup', hooks: [{ type: 'command', command: 'echo unrelated' }] };
    const data = JSON.parse(config);
    data.hooks.SessionStart.unshift(other);
    fs.writeFileSync(file, JSON.stringify(data));
    assert.equal(invoke(['integration', 'uninstall', 'codex']).changed, true);
    assert.equal(invoke(['integration', 'uninstall', 'codex']).changed, false);
    assert.equal(status().state, 'not_installed');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { hooks: { SessionStart: [other] } });
  };

  return (target, request, existing) => {
    assert.equal(fs.readFileSync(file, 'utf8'), config);
    assert.equal(fs.readFileSync(instructions, 'utf8'), 'Preserve fixture instructions.');
    const events = fs.readFileSync(join(profile, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    const matching = events.filter(event => event.terminal === target.terminal && event.source !== 'SessionEnd');
    assert.equal(matching.length, 1);
    const [event] = matching;
    assert.equal(event.pane, target.paneId);
    assert.equal(event.cwd, run.workDir);
    assert.equal(event.tty, false);
    assert.equal(event.source, turns ? 'UserPromptSubmit' : existing ? 'resume' : 'startup');
    assert.equal(event.supplied, !turns && !existing);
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
    assert.equal(body.split(introduction).length - 1, turns ? 0 : 1);
    return event.session;
  };
}
