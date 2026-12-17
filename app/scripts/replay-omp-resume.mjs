// Resume a private COPY of a session with the installed remote OMP. This starts a
// disposable core on both machines, never sends input, and prints no transcript text.
import { execFileSync } from 'node:child_process';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const [machine, sessionId] = process.argv.slice(2);
if (!/^[\w.-]+$/.test(machine ?? '') || !/^[a-f\d-]{36}$/i.test(sessionId ?? '')) {
  throw new Error('usage: node scripts/replay-omp-resume.mjs <ssh machine> <session UUID>');
}
const run = prepareRun({ prefix: 'plug-omp-resume' });
const remoteSession = `plug-resume-${run.runId.slice(-8)}`;
const ssh = (command) => execFileSync('ssh', ['-o', 'BatchMode=yes', machine, command], {
  encoding: 'utf8', timeout: 25000, windowsHide: true,
}).trim();
const tmp = ssh('umask 077; mktemp -d /tmp/plug-omp-resume.XXXXXXXX');
if (!/^\/tmp\/plug-omp-resume\.[a-z\d]+$/i.test(tmp)) throw new Error('unexpected remote temp path');
let core;
let host;
try {
  const binary = ssh('readlink -f "$HOME/.local/bin/omp"');
  if (!binary.startsWith('/')) throw new Error('installed OMP not found');
  ssh(`set -eu; umask 077; mkdir -p '${tmp}/agent' '${tmp}/work';
    source=$(find "$HOME/.omp/agent/sessions" -type f -name '*_${sessionId}.jsonl' -print -quit);
    test -n "$source"; cp -- "$source" '${tmp}/session.jsonl'`);
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const evaluate = (fn, ...args) => cdp.evaluate(`(${fn})(...${JSON.stringify(args)})`);
  await evaluate((m, session) => window.plug.action('machine.add', { name: m, target: m, session }), machine, remoteSession);
  await cdp.waitFor(`window.__plug.getState().world.machines.some(m => m.name === ${JSON.stringify(machine)} && m.state === 'connected')`, {
    label: 'disposable remote core connected', timeoutMs: 25000,
  });
  await evaluate((m) => {
    const manager = window.__plug.kernel.manager;
    const original = manager.queueWrite.bind(manager);
    const traces = new Map();
    window.__resumeTrace = traces;
    manager.queueWrite = (record, bytes) => {
      if (record.address.startsWith(`${m}/`) && !traces.has(record.surface.instanceId)) {
        const start = performance.now();
        const frames = [];
        const output = [];
        const resizes = [];
        const surface = record.surface;
        const resize = surface.resize.bind(surface);
        surface.resize = (cols, rows) => {
          if (performance.now() - start < 5000) resizes.push({ ms: Math.round(performance.now() - start), cols, rows });
          resize(cols, rows);
        };
        const trace = { address: record.address, initialSize: [surface.cols, surface.rows], start, frames, output, resizes };
        traces.set(surface.instanceId, trace);
        let previous = '';
        let previousGeometry = '';
        const sample = () => {
          const ms = Math.round(performance.now() - start);
          if (record.disposed || ms >= 5000) return;
          const element = surface.element.matches('.wterm') ? surface.element : surface.element.querySelector('.wterm');
          if (element && surface.element.style.opacity !== '0') {
            const box = element.getBoundingClientRect();
            const visible = [...element.querySelectorAll('.term-row')].filter(row => {
              const bounds = row.getBoundingClientRect();
              return bounds.height > 0 && bounds.bottom > box.top + 2 && bounds.top < box.bottom - 2;
            }).map(row => row.textContent).join('\n');
            const top = element.scrollTop;
            const max = element.scrollHeight - element.clientHeight;
            const geometry = `${top}:${max}`;
            if (visible.trim() && (visible !== previous || geometry !== previousGeometry)) {
              frames.push({ ms, top, max, contentChanged: visible !== previous, outputCount: output.length });
              previous = visible;
              previousGeometry = geometry;
            }
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }
      const trace = traces.get(record.surface.instanceId);
      if (trace && performance.now() - trace.start < 5000) {
        trace.output.push({ ms: Math.round(performance.now() - trace.start), bytes: bytes.length });
      }
      return original(record, bytes);
    };
  }, machine);
  const launch = await evaluate((m, exe, root) => window.plug.action('space.new', {
    name: 'OMP resume probe', machine: m, folder: `${root}/work`,
    argv: [exe, '--resume', `${root}/session.jsonl`, '--no-extensions', '--no-skills', '--offline'],
    env: { PI_CODING_AGENT_DIR: `${root}/agent`, PI_CONFIG_DIR: '.omp', OMP_SKIP_SETUP: '1', OMP_AUTO_UPDATE: '0', OMP_DISABLE_AUTO_UPDATE: '1' },
  }), machine, binary, tmp);
  const address = launch?.terminal?.address;
  if (!address?.startsWith(`${machine}/`)) throw new Error('not a disposable remote terminal');
  try {
    await cdp.waitFor('Array.from(window.__resumeTrace.values()).some(t => t.frames.length)', { label: 'resumed output frame', timeoutMs: 15000 });
  } catch (error) {
    console.error(JSON.stringify(await evaluate((address) => ({
      terminal: window.__plug.getState().world.terminals.find(t => t.address === address)?.state,
      active: window.__plug.kernel.getActiveContext().address,
      traces: Array.from(window.__resumeTrace.values()),
    }), address)));
    throw error;
  }
  await sleep(5100);
  await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
  await cdp.waitFor('window.__resumeTrace.size >= 2', { label: 'cold attach to resumed OMP', timeoutMs: 15000 });
  await sleep(5100);
  await evaluate((address) => {
    const manager = window.__plug.kernel.manager;
    const fit = manager.fit.bind(manager);
    const attach = manager.attachStream.bind(manager);
    manager.fit = (record) => {
      if (record.address !== address) fit(record);
    };
    manager.attachStream = (record) => {
      if (record.address === address && !record.attached && !record.attachInFlight) {
        record.surface.resize(68, 47);
      }
      return attach(record);
    };
  }, address);
  await evaluate((address) => window.plug.detachTerminal(address), address);
  await sleep(4500);
  await evaluate((address) => window.__plug.kernel.manager.startupRemoteAddresses.add(address), address);
  await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
  await cdp.waitFor('window.__resumeTrace.size >= 3', { label: 'startup attach preserving remote grid', timeoutMs: 15000 });
  await sleep(5100);
  await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
  await cdp.waitFor('window.__resumeTrace.size >= 4', { label: 'control attach changing remote grid', timeoutMs: 15000 });
  await sleep(5100);
  const traces = await cdp.evaluate('Array.from(window.__resumeTrace.values())');
  const [, baseline, preserved, resized] = traces;
  const bytes = (trace) => trace.output.reduce((total, item) => total + item.bytes, 0);
  const first = preserved.frames[0];
  const passed = baseline.frames.length > 0 &&
    preserved.initialSize[0] !== 68 &&
    first !== undefined &&
    first.max - first.top < 5 &&
    resized.initialSize[0] === 68 &&
    bytes(resized) > 2 * bytes(preserved) &&
    preserved.output.at(-1).ms < first.ms;
  console.log(JSON.stringify({ passed, traces }, null, 2));
  if (!passed) process.exitCode = 1;
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
  ssh(`HC_SESSION='${remoteSession}' hc server stop >/dev/null 2>&1 || true; rm -rf -- '${tmp}'`);
}
