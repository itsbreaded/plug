// Launch the portable Windows build against an isolated core and verify boot/terminal.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  hcCommand,
  prepareRun,
  startIsolatedCore,
  stopIsolatedCore,
  freePort,
  sleep,
  Cdp,
  writeReport,
  appDir,
  testWindowStatePath,
} from './lib-run.mjs';

export async function runPortableCheck(exe = join(appDir, 'dist', 'Plug-win32-x64', 'Plug.exe')) {
  const run = prepareRun({ prefix: 'plug-portable' });
  const report = { kind: 'portable', runId: run.runId, exe, checks: {} };
  let iso = null;
  let child = null;
  let cdp = null;
  try {
    if (!fs.existsSync(exe)) throw new Error('Packaged executable missing: ' + exe);
    iso = await startIsolatedCore(run);
    const prodHome = join(run.runDir, 'plug-home');
    const port = await freePort();
    child = spawn(
      exe,
      [
        `--remote-debugging-port=${port}`,
        `--window-state=${testWindowStatePath}`,
        '--plug-test-mode',
      ],
      {
        cwd: dirname(exe),
        env: { ...run.env, PLUG_HOME: prodHome },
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
      if (child.exitCode !== null) throw new Error(`portable exited early (${child.exitCode}): ${stderr.slice(-1200)}`);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        const list = await res.json();
        page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || null;
        if (page) break;
      } catch {}
      await sleep(150);
    }
    if (!page) throw new Error('portable CDP target not found: ' + stderr.slice(-1200));
    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.waitFor(`window.__plug && window.__plug.getState().ready === true && window.__plug.getState().world.connected === true`, { timeoutMs: 20000, label: 'portable app ready' });
    const created = await cdp.evaluate(`window.plug.action('space.new', { name: 'PortableCheck', folder: ${JSON.stringify(run.workDir)} })`);
    await cdp.waitFor(`Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, { timeoutMs: 15000, label: 'portable terminal attached' });
    const address = await cdp.evaluate(`Object.keys(window.__plug.terminalStates().surfaces)[0]`);
    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await sleep(400);
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, Array.from(new TextEncoder().encode('echo PORTABLE_OK')))`);
    await sleep(150);
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, [13])`);
    await sleep(1200);
    const state = await cdp.evaluate(`(() => { const s = window.__plug.getState(); const t = window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]; return { appHome: s.info?.appHome, isolated: s.info?.isolated, layout: s.layout?.id, layoutError: s.layout?.error, hasComponent: !!s.layout?.Component, connected: s.world.connected, coreId: s.world.coreId, terminalAttached: t?.attached, terminalText: t?.state?.joinedText?.slice(0, 400) }; })()`);
    report.state = { ...state, terminalTextHasMarker: String(state.terminalText || '').includes('PORTABLE_OK'), createdSpace: created?.spaceId };
    report.checks.portableBoots = state.connected && state.layout === 'default' && state.hasComponent && state.appHome === prodHome;
    report.checks.portableCoreIsolated = state.coreId === iso.manifest.coreId && state.isolated === false;
    report.checks.portableTerminalWorks = state.terminalAttached === true && String(state.terminalText || '').includes('PORTABLE_OK');
    const finished = hcCommand(['run', '--json', '--timeout', '10', '--', 'cmd.exe', '/d', '/c', 'exit', '0'], run.env);
    if (finished.status !== 0) throw new Error(finished.stderr || 'Could not run the disposable command');
    const terminal = JSON.parse(finished.stdout);
    if (!terminal.wait?.ended || !terminal.address) throw new Error('Expected a finished core terminal: ' + finished.stdout);
    const terminalAddress = JSON.stringify(terminal.address);
    report.checks.finishedAttachIsExpected = await cdp.evaluate(
      `window.plug.attachTerminal({ address: ${terminalAddress}, cols: 80, rows: 24 }).then(result => result === null)`,
    );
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
  report.reportFile = writeReport('portable.json', report);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const installerBuild = process.argv.includes('--installer-build');
  const exe = installerBuild ? join(appDir, 'dist', 'installer', 'win-unpacked', 'Plug.exe') : undefined;
  runPortableCheck(exe)
    .then((r) => {
      console.log(JSON.stringify({ pass: r.pass, checks: r.checks, error: r.error, reportFile: r.reportFile, state: r.state ? { appHome: r.state.appHome, connected: r.state.connected, terminalAttached: r.state.terminalAttached, marker: r.state.terminalTextHasMarker } : null }, null, 2));
      if (!r.pass) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
