// Verifies the normal (non --app-home) production launch path using PLUG_HOME and an
// isolated HC_SOCKET env: no owner core contact, existing app-home layout/settings load.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  prepareRun,
  startIsolatedCore,
  stopIsolatedCore,
  freePort,
  sleep,
  Cdp,
  collectVersions,
  writeReport,
  appDir,
  testWindowStatePath,
} from './lib-run.mjs';

const require = createRequire(import.meta.url);

export async function runProdPath() {
  const run = prepareRun({ prefix: 'plug-prod' });
  const report = { kind: 'production-path', runId: run.runId, checks: {} };
  let iso = null;
  let child = null;
  let cdp = null;
  try {
    iso = await startIsolatedCore(run);
    const prodHome = join(run.runDir, 'plug-home');
    const port = await freePort();
    const electronPath = require('electron');
    child = spawn(
      electronPath,
      [
        '.',
        `--remote-debugging-port=${port}`,
        `--window-state=${testWindowStatePath}`,
        '--plug-test-mode',
      ],
      {
        cwd: appDir,
        env: { ...run.env, PLUG_HOME: prodHome, ELECTRON_ENABLE_LOGGING: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
      },
    );
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    let page = null;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`production app exited early (${child.exitCode}): ${stderr.slice(-1200)}`);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        const list = await res.json();
        page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || null;
        if (page) break;
      } catch {}
      await sleep(150);
    }
    if (!page) throw new Error('production app CDP target not found: ' + stderr.slice(-1200));
    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.waitFor(
      `window.__plug && window.__plug.getState().ready === true && window.__plug.getState().world.connected === true`,
      { timeoutMs: 20000, label: 'production app ready' },
    );
    const state = await cdp.evaluate(`(() => { const s = window.__plug.getState(); return { info: s.info, settings: { layout: s.settings.layout, theme: s.settings.theme }, layout: s.layout ? { id: s.layout.id, error: s.layout.error, hasComponent: !!s.layout.Component } : null, worldConnected: s.world.connected, coreId: s.world.coreId, recovery: !!document.querySelector('.plug-recovery') }; })()`);
    report.versions = collectVersions();
    report.state = state;
    report.checks.productionHomeUsed = state.info?.appHome === prodHome && state.info?.isolated === false;
    report.checks.connectedToIsolatedEndpoint = state.worldConnected === true && state.coreId === iso.manifest.coreId;
    report.checks.defaultLayoutBootsInProductionMode = state.layout?.id === 'default' && state.layout?.hasComponent === true && state.recovery === false;
    report.checks.localPlugHomeSeeded = fs.existsSync(join(prodHome, 'settings.json')) || fs.existsSync(prodHome);
  } catch (e) {
    report.error = String(e && e.stack ? e.stack : e);
  } finally {
    try { cdp?.close(); } catch {}
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
      await sleep(600);
      if (child.exitCode === null) {
        try { child.kill('SIGKILL'); } catch {}
      }
    }
    if (iso) {
      try { report.coreStopped = stopIsolatedCore(run); } catch (e) { report.coreStopError = String(e); }
    }
  }
  report.runDir = run.runDir;
  report.pass = Object.keys(report.checks).length === 4 && Object.values(report.checks).every(Boolean);
  report.reportFile = writeReport('prod-path.json', report);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runProdPath()
    .then((r) => {
      console.log(JSON.stringify({ pass: r.pass, checks: r.checks, error: r.error, state: r.state ? { info: { appHome: r.state.info?.appHome, isolated: r.state.info?.isolated, safeMode: r.state.info?.safeMode }, layout: r.state.layout, worldConnected: r.state.worldConnected } : null, reportFile: r.reportFile }, null, 2));
      if (!r.pass) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
