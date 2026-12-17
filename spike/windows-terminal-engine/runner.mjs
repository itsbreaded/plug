#!/usr/bin/env node
// Isolated Windows terminal-engine spike runner.
// Safety: every live run uses a fresh app home and a dedicated herdr-core pipe/state
// directory under spike/.runs/<run-id>; a default or unverified endpoint is refused.
import fs from 'node:fs';
import { join } from 'node:path';
import {
  prepareRun, startIsolatedCore, stopIsolatedCore, launchHost, sleep, spikeDir,
} from './scripts/lib-run.mjs';

const cmd = process.argv[2] || 'help';
const flags = Object.fromEntries(process.argv.slice(3).map((a) => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
}));
if (flags['hc-bin']) process.env.PLUG_SPIKE_HC = flags['hc-bin'];

function saveReport(name, data) {
  const dir = join(spikeDir, 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  return file;
}

function printIsolation(run, iso) {
  console.log('Isolation verified:');
  console.log('  run dir     ', run.runDir);
  console.log('  app home    ', run.appHome);
  console.log('  core socket ', run.socketPath);
  console.log('  core state  ', run.stateDir);
  console.log('  core id     ', iso.manifest.coreId, `(hc ${iso.status.version}, pid ${iso.status.pid})`);
  console.log('  default sock', process.env.HC_TERMINAL_SOCKET || '(none)');
  console.log('  app home ≠ default, socket ≠ default, state dir under run dir, hello verified');
}

async function commandVerify() {
  const run = prepareRun();
  const iso = await startIsolatedCore(run);
  printIsolation(run, iso);
  const stopped = stopIsolatedCore(run);
  console.log('Isolated core stopped:', JSON.stringify(stopped));
}

async function commandStart() {
  const engine = flags.engine || 'xterm';
  const run = prepareRun();
  const iso = await startIsolatedCore(run);
  printIsolation(run, iso);
  console.log(`Launching Electron host (engine=${engine})...`);
  const host = await launchHost(run, { engine, mode: flags.mode || 'live', run: flags.run, scale: flags.scale });
  console.log(`Host ready. Run dir: ${run.runDir}`);
  const res = await host.exited;
  console.log('Host exited', JSON.stringify(res));
  const stopped = stopIsolatedCore(run);
  console.log('Isolated core stopped:', JSON.stringify(stopped));
}

async function commandReplay() {
  const { runReplay } = await import('./scripts/replay.mjs');
  const engines = (flags.engines || 'xterm,ghostty').split(',').filter(Boolean);
  const results = await runReplay({ engines });
  const file = saveReport('replay.json', results);
  console.log(JSON.stringify(results, null, 2));
  console.log('Report:', file);
}

async function commandOmp() {
  const { runOmp } = await import('./scripts/omp.mjs');
  const engines = (flags.engines || 'xterm,ghostty').split(',').filter(Boolean);
  const results = await runOmp({ engines });
  const file = saveReport('omp.json', results);
  console.log(JSON.stringify(results, null, 2));
  console.log('Report:', file);
}

async function commandOsc5522() {
  const { runOsc5522 } = await import('./scripts/osc5522.mjs');
  const engines = (flags.engines || 'ghostty').split(',').filter(Boolean);
  const results = await runOsc5522({ engines });
  const file = saveReport('osc5522.json', results);
  console.log(JSON.stringify(results, null, 2));
  console.log('Report:', file);
}

async function commandMeasure() {
  const { runMeasure } = await import('./scripts/measure.mjs');
  const engines = (flags.engines || 'xterm,ghostty').split(',').filter(Boolean);
  const results = await runMeasure({ engines });
  const file = saveReport('measure.json', results);
  console.log(JSON.stringify(results, null, 2));
  console.log('Report:', file);
}

async function main() {
  if (cmd === 'verify') await commandVerify();
  else if (cmd === 'start') await commandStart();
  else if (cmd === 'replay') await commandReplay();
  else if (cmd === 'omp') await commandOmp();
  else if (cmd === 'measure') await commandMeasure();
  else if (cmd === 'osc5522') await commandOsc5522();
  else {
    console.log('Usage: node runner.mjs <verify|start|replay|omp|measure|osc5522> [--engine=xterm|ghostty] [--engines=...] [--hc-bin=patched-hc.exe]');
  }
}
main().catch((e) => { console.error(e && e.stack || e); process.exitCode = 1; });
