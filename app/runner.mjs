#!/usr/bin/env node
// Plug isolated runner. Every live launch prepares a fresh app home and a
// dedicated herdr-core pipe/state, verifies hello/core-id, and stops only its
// own isolated core. Tests never touch the owner's default core.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { appDir, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep, writeReport } from './scripts/lib-run.mjs';

const require = createRequire(import.meta.url);
const command = process.argv[2] || 'help';
const flags = Object.fromEntries(
  process.argv.slice(3).map((a) => {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  }),
);

function printIsolation(run, iso) {
  console.log('Isolation verified:');
  console.log('  run dir     ', run.runDir);
  console.log('  app home    ', run.appHome);
  console.log('  core socket ', run.socketPath);
  console.log('  core state  ', run.stateDir);
  console.log('  core id     ', iso.manifest.coreId, `(hc ${iso.status.version}, pid ${iso.status.pid})`);
  console.log('  owner default', process.env.HC_TERMINAL_SOCKET || '(none)');
}

async function commandVerify() {
  const run = prepareRun({ prefix: 'plug-verify' });
  let iso = null;
  try {
    iso = await startIsolatedCore(run);
    printIsolation(run, iso);
    console.log('Contract state:', JSON.stringify({ ok: true, coreId: iso.manifest.coreId, coreVersion: iso.manifest.coreVersion }));
  } finally {
    const stopped = stopIsolatedCore(run);
    console.log('Isolated core stopped:', JSON.stringify(stopped));
  }
}

async function commandDev() {
  const run = prepareRun({ prefix: 'plug-dev' });
  let iso = null;
  let host = null;
  try {
    iso = await startIsolatedCore(run);
    printIsolation(run, iso);
    host = await launchApp(run, { testMode: true });
    const probe = await host.cdp.evaluate('(() => { const s = window.__plug.getState(); return { ready: s.ready, world: s.world, layout: s.layout, mods: { layouts: s.mods.layouts.map(l=>l.id), plugins: s.mods.plugins.map(p=>p.id), themes: s.mods.themes.map(t=>t.id), errors: s.mods.errors }, recovery: !!document.querySelector(".plug-recovery"), terminalStates: window.__plug.terminalStates(), logs: s.logs.slice(-10) }; })()');
    console.log('App ready:', JSON.stringify(probe, null, 2));
    console.log(`Run dir: ${run.runDir} (electron pid ${host.child.pid})`);
    if (flags['smoke-ms']) {
      const ms = Math.max(250, Number(flags['smoke-ms']) || 1500);
      await sleep(ms);
      console.log('Smoke mode: closing isolated app');
      await host.close();
    } else {
      await host.exited;
    }
  } finally {
    if (host) await host.close();
    const stopped = stopIsolatedCore(run);
    console.log('Isolated core stopped:', JSON.stringify(stopped));
  }
}

async function commandRefusal() {
  const electronPath = require('electron');
  const results = [];
  function spawnRefusal(run, { env = run.env, appHome = run.appHome } = {}) {
    const res = spawnSync(electronPath, ['.', `--app-home=${appHome}`], {
      cwd: appDir,
      env,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    });
    return {
      status: res.status,
      signal: res.signal,
      stderr: (res.stderr || '').slice(-4000),
      stdout: (res.stdout || '').slice(-2000),
      error: res.error ? String(res.error) : null,
    };
  }
  function expectRefusal(label, result, pattern) {
    const refused = result.status === 2 && /ISOLATION_REFUSED:/.test(result.stderr) && pattern.test(result.stderr);
    results.push({ label, pass: refused, ...result });
    return refused;
  }
  {
    const run = prepareRun({ prefix: 'plug-refusal-missing' });
    expectRefusal('missing manifest', spawnRefusal(run), /missing isolation manifest/);
  }
  {
    const run = prepareRun({ prefix: 'plug-refusal-default' });
    const manifest = {
      schema: 'plug-app-isolation-v1',
      runId: run.runId,
      runDir: run.runDir,
      appHome: run.appHome,
      stateDir: run.stateDir,
      configDir: run.configDir,
      workDir: run.workDir,
      socketPath: '\\\\.\\pipe\\herdr-core-fixture-default.sock',
      session: run.session,
      coreId: 'refusal-fake-core',
      coreVersion: '0.0.0',
    };
    fs.writeFileSync(join(run.appHome, 'isolation.json'), JSON.stringify(manifest, null, 2));
    fs.mkdirSync(run.stateDir, { recursive: true });
    fs.writeFileSync(join(run.stateDir, 'core.json'), JSON.stringify({ info: { id: manifest.coreId } }));
    const env = { ...run.env, HC_SOCKET: manifest.socketPath, HC_SESSION: run.session };
    expectRefusal('default-looking pipe', spawnRefusal(run, { env }), /default core pipe|default core socket/);
  }
  {
    const run = prepareRun({ prefix: 'plug-refusal-unverified' });
    const manifest = {
      schema: 'plug-app-isolation-v1',
      runId: run.runId,
      runDir: run.runDir,
      appHome: run.appHome,
      stateDir: run.stateDir,
      configDir: run.configDir,
      workDir: run.workDir,
      socketPath: run.socketPath,
      session: run.session,
      coreId: 'refusal-fake-core',
      coreVersion: '0.0.0',
    };
    fs.writeFileSync(join(run.appHome, 'isolation.json'), JSON.stringify(manifest, null, 2));
    expectRefusal('unverified endpoint (no core state)', spawnRefusal(run), /isolated core state not initialized/);
  }
  {
    const run = prepareRun({ prefix: 'plug-refusal-id' });
    const manifest = {
      schema: 'plug-app-isolation-v1',
      runId: run.runId,
      runDir: run.runDir,
      appHome: run.appHome,
      stateDir: run.stateDir,
      configDir: run.configDir,
      workDir: run.workDir,
      socketPath: run.socketPath,
      session: run.session,
      coreId: 'manifest-core-id',
      coreVersion: '0.0.0',
    };
    fs.writeFileSync(join(run.appHome, 'isolation.json'), JSON.stringify(manifest, null, 2));
    fs.mkdirSync(run.stateDir, { recursive: true });
    fs.writeFileSync(join(run.stateDir, 'core.json'), JSON.stringify({ info: { id: 'different-core-id' } }));
    expectRefusal('core id disagreement', spawnRefusal(run), /disagrees with manifest coreId/);
  }
  const report = { checkedAt: new Date().toISOString(), pass: results.every((r) => r.pass), results };
  const file = writeReport('isolation-refusal.json', report);
  console.log(JSON.stringify(report, null, 2));
  console.log('Report:', file);
  if (!report.pass) process.exitCode = 1;
}

async function commandContract() {
  const run = prepareRun({ prefix: 'plug-contract' });
  let iso = null;
  let host = null;
  const report = { command: 'contract', runId: run.runId, checks: {} };
  try {
    iso = await startIsolatedCore(run);
    report.isolation = {
      coreId: iso.manifest.coreId,
      socketPath: iso.manifest.socketPath,
      stateDir: iso.manifest.stateDir,
      appHome: iso.manifest.appHome,
    };
    report.versions = iso.versions;
    host = await launchApp(run, { testMode: true, packaged: flags.packaged });
    const cdp = host.cdp;
    await cdp.waitFor('window.__plug.getState().world.connected', { label: 'isolated core connection' });
    report.boundary = await cdp.evaluate(`(async () => {
      const plugKeys = Object.keys(window.plug || {});
      const forbidden = ['exec', 'spawn', 'readFile', 'readFileSync', 'writeFile', 'loadURL', 'ipcRenderer'];
      const paths = ['/package.json', '/../package.json', '/fixtures/text-cursor.bin'];
      const statuses = {};
      for (const p of paths) {
        try { const r = await fetch(p, { cache: 'no-store' }); statuses[p] = r.status; } catch (e) { statuses[p] = 'error'; }
      }
      return {
        requireType: typeof window.require,
        processType: typeof window.process,
        fsType: typeof window.fs,
        childProcessType: typeof window.child_process,
        plugKeys,
        forbiddenPlugKeys: forbidden.filter((k) => plugKeys.includes(k)),
        assetStatuses: statuses,
      };
    })()`);
    // The core can connect while the initial Layout is still loading.
    await cdp.waitFor(`(() => {
      const { layout } = window.__plug.getState();
      return !!layout?.error || (!!layout?.Component && !document.querySelector('.plug-recovery'));
    })()`, { label: 'initial Layout render or load error' });
    report.state = await cdp.evaluate(`(() => { const s = window.__plug.getState(); return { ready: s.ready, worldConnected: s.world.connected, layout: s.layout ? { id: s.layout.id, error: s.layout.error, hasComponent: !!s.layout.Component } : null, recovery: !!document.querySelector('.plug-recovery') }; })()`);
    report.checks = {
      connected: report.state.worldConnected === true,
      filesDenied: Object.values(report.boundary.assetStatuses).every(status =>
        status === 'error' || [401, 403, 404].includes(status)),
      noRequire: report.boundary.requireType === 'undefined',
      noProcess: report.boundary.processType === 'undefined',
      noFs: report.boundary.fsType === 'undefined',
      noChildProcess: report.boundary.childProcessType === 'undefined',
      narrowPlugSurface: report.boundary.forbiddenPlugKeys.length === 0,
      layoutLoaded: report.state.layout && report.state.layout.hasComponent && !report.state.recovery,
    };
    report.pass = Object.values(report.checks).every(Boolean);
    const file = writeReport('contract.json', report);
    console.log(JSON.stringify(report, null, 2));
    console.log('Report:', file);
    if (!report.pass) process.exitCode = 1;
  } finally {
    if (host) await host.close();
    stopIsolatedCore(run);
  }
}

async function main() {
  if (command === 'verify') await commandVerify();
  else if (command === 'dev') await commandDev();
  else if (command === 'refusal') await commandRefusal();
  else if (command === 'contract') await commandContract();
  else {
    console.log('Usage: node runner.mjs <verify|dev|refusal|contract> [--smoke-ms=N]');
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
