import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

for (const mode of ['dev', 'sharedDev', 'portable']) {
  const run = prepareRun({ prefix: 'plug-skill-' + mode });
  run.env.PLUG_BACKGROUND_TEST = '1';
  const portable = join(appDir, 'dist', 'Plug-win32-x64');
  const cli = join(mode === 'portable' ? portable : join(appDir, 'out', 'automation'), 'bin', 'plug.exe');
  const result = join(run.workDir, 'result.json');
  let host;
  await startIsolatedCore(run);
  try {
    host = await launchApp(run, { sharedDev: mode === 'sharedDev',
      packaged: mode === 'portable' ? join(portable, 'Plug.exe') : undefined });
    const script = [
      "$ErrorActionPreference='Stop'",
      "$guide=plug --skill --json | ConvertFrom-Json",
      "$doctor=plug doctor --json | ConvertFrom-Json",
      "$space=plug space create --name Demo --cwd \"$PWD\" --json | ConvertFrom-Json",
      "$tab=plug tab create --space $space.result.spaceId --name Tests --cwd \"$PWD\" --json | ConvertFrom-Json",
      "@{cli=(Get-Command plug).Source;envCli=$env:PLUG_CLI;guide=$guide.result.text;doctor=$doctor.result;space=$space;tab=$tab} | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 pending.json; Move-Item pending.json result.json",
    ].join('; ');
    const pane = await host.cdp.evaluate("window.plug.action('space.new'," + JSON.stringify({
      name: 'Skill', folder: run.workDir, argv: ['powershell.exe', '-NoProfile', '-NoExit', '-Command', script],
    }) + ")");
    for (let i = 0; i < 300 && !existsSync(result); i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(existsSync(result), mode + ' CLI did not return results');
    const data = JSON.parse(readFileSync(result, 'utf8').replace(/^\uFEFF/, ''));
    await host.cdp.waitFor(`window.__plug.getState().world.terminals.some(t => t.address === ${JSON.stringify(data.tab.result.terminal)})`, { label: mode + ' tab terminal' });
    assert.equal(data.cli, cli);
    assert.equal(data.envCli, cli);
    assert.match(data.guide, /plug space create/);
    assert.equal(data.doctor.callerStatus, 'verified');
    assert.ok(data.doctor.connected && data.doctor.live);
    assert.ok(data.space.result.spaceId && data.space.result.spaceId !== pane.spaceId);
    assert.equal(data.tab.result.spaceId, data.space.result.spaceId);
    assert.ok(data.tab.result.tabId !== data.space.result.tabId);
    console.log(mode, 'verified', run.runDir);
  } finally {
    await host?.close();
    stopIsolatedCore(run);
  }
}
