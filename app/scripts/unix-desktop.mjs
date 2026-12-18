import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const packaged = process.argv[2];
assert.ok(packaged && process.platform !== 'win32');
const run = prepareRun({ prefix: 'plug-shell' });
const { manifest } = await startIsolatedCore(run);
let host;
try {
  // Expose only the verified socket at the path used by normal Unix discovery.
  const dir = join(run.env.XDG_RUNTIME_DIR, 'herdr-core');
  mkdirSync(dir, { mode: 0o700 });
  symlinkSync(run.socketPath, join(dir, run.session + '.sock'));
  const open = async () => {
    host = await launchApp(run, { packaged, discoverUnix: true });
    const { cdp } = host;
    await cdp.waitFor('__plug.getState().world.connected', { label: 'Unix discovery' });
    assert.equal(await cdp.evaluate('__plug.getState().world.coreId'), manifest.coreId);
    assert.equal(await cdp.evaluate('__plug.getState().info.appHome'), run.appHome);
    return cdp;
  };
  const cdp = await open();
  if (process.platform === 'darwin') {
    const keys = await cdp.evaluate('__plug.getState().keys');
    assert.equal(keys.terminal['meta-c'], 'terminal.copy');
    assert.equal(keys.terminal['meta-v'], 'terminal.paste_image');
    assert.equal(keys.global['meta-comma'], 'app.settings');
  }
  const { terminal } = await cdp.evaluate("plug.action('space.new', { name:'Unix', folder:" + JSON.stringify(run.workDir) + " })");
  const surface = '__plug.terminalStates().surfaces[' + JSON.stringify(terminal.address) + ']';
  const send = async (page, marker) => {
    await page.waitFor(surface + '?.attached', { label: 'shell attached' });
    // The marker never occurs in the echoed input.
    const command = '"$PLUG_CLI" --skill >/dev/null && echo PLUG_' + "''" + marker + '\r';
    await page.evaluate('plug.sendInput(' + JSON.stringify(terminal.address) + ',' + JSON.stringify([...Buffer.from(command)]) + ')');
    await page.waitFor(surface + '?.state?.joinedText?.includes("PLUG_' + marker + '")', { label: 'shell CLI output' });
  };
  await send(cdp, 'FIRST');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 840, height: 640, deviceScaleFactor: 1, mobile: false });
  await send(cdp, 'RESIZED');
  await host.close();
  await send(await open(), 'REOPENED');
  console.log('PASS Unix discovery, shell, CLI, resize and reattachment', run.runId);
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
