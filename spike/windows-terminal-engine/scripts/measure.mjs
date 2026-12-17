// Correctness-aware performance comparison under one small workload:
// p95 input-to-paint (echo terminal), output backlog, and memory (same fixture repeated).
import { join } from 'node:path';
import {
  prepareRun, startIsolatedCore, stopIsolatedCore, launchHost, sleep, fixturesDir, p95Of,
} from './lib-run.mjs';

export async function runMeasure({ engines = ['xterm', 'ghostty'] }) {
  const out = {};
  for (const engine of engines) out[engine] = await runEngine(engine);
  return out;
}

async function runEngine(engine) {
  const run = prepareRun();
  const report = { engine, runId: run.runId };
  let coreStarted = false;
  let host = null;
  try {
    const iso = await startIsolatedCore(run);
    coreStarted = true;
    report.isolation = { coreId: iso.manifest.coreId, socketPath: iso.manifest.socketPath };
    report.versions = iso.versions;
    host = await launchHost(run, { engine, mode: 'custom' });
    const cdp = host.cdp;
    const nodePath = process.execPath;
    const workloadPath = join(fixturesDir, 'workload.bin');
    const script = [
      `const fs=require('fs');`,
      `setTimeout(()=>{const b=fs.readFileSync(${JSON.stringify(workloadPath)}); for(let i=0;i<12;i++) process.stdout.write(b);}, 700);`,
      `try{process.stdin.setRawMode(true);}catch{}`,
      `process.stdin.resume(); process.stdin.on('data',d=>process.stdout.write(d));`,
      `setInterval(()=>{}, 60000);`,
    ].join(' ');
    const attached = await cdp.evaluate(`window.__spike.startCustomTerminal(${JSON.stringify([nodePath, '-e', script])}, ${JSON.stringify(run.workDir)})`);
    report.terminal = { address: attached && attached.address, identity: attached && attached.identity, automaticInput: attached && attached.automaticInput };
    // Let the repeated workload finish and settle.
    await sleep(3200);
    const afterWorkload = await cdp.evaluate('window.__spike.getState()');
    report.workload = {
      fixture: 'workload.bin',
      repeats: 12,
      dataFrames: afterWorkload.stats.dataFrames,
      dataBytes: afterWorkload.stats.dataBytes,
      writeP95Ms: afterWorkload.stats.writeP95Ms,
      pendingDataBytes: afterWorkload.stats.pendingDataBytes,
      backlog: afterWorkload.metrics.backlog,
      adapterTextHasEnd: afterWorkload.joinedText.includes('WORKLOAD-END'),
      adapterState: {
        graphics: afterWorkload.graphics || null,
        placeholderGlyphCount: afterWorkload.placeholderGlyphCount ?? null,
        imageElementCount: afterWorkload.imageElementCount ?? null,
        domCanvasCount: afterWorkload.domCanvasCount ?? null,
      },
    };
    report.memory = summarizeMemory(afterWorkload);
    // Input-to-paint latency: 30 echo keystrokes through the real keyboard path.
    await cdp.evaluate('window.__spike.focusTerminal()');
    await cdp.evaluate('window.__spike.resetLatency()');
    await sleep(150);
    const humanBefore = (await cdp.evaluate('window.__spike.getState()')).stats.humanEvents;
    const sent = [];
    for (let i = 0; i < 30; i++) {
      const ch = String.fromCharCode(97 + (i % 26));
      const t0 = Date.now();
      await cdp.key(ch, 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0));
      sent.push(Date.now() - t0);
      await sleep(55);
    }
    await sleep(400);
    const afterKeys = await cdp.evaluate('window.__spike.getState()');
    report.inputLatency = {
      samples: afterKeys.stats.inputLatencyCount,
      p95Ms: afterKeys.stats.inputLatencyP95Ms,
      samplesMs: afterKeys.stats.inputLatencySamples,
      humanEventsDelta: afterKeys.stats.humanEvents - humanBefore,
      cdpKeyDispatchP95Ms: p95Of(sent),
      note: 'keydown timestamp in renderer -> rAF after echoed output is written',
    };
    report.memoryAfterInput = summarizeMemory(afterKeys);
    await host.close();
    host = null;
  } catch (e) {
    report.error = String(e && e.stack || e);
    if (host) {
      try { report.errorState = await host.cdp.evaluate('window.__spike ? window.__spike.getState() : ({diag: document.getElementById("diag")?.textContent})'); } catch {}
      await host.close();
    }
  } finally {
    if (coreStarted) {
      try { report.coreStopped = stopIsolatedCore(run); } catch (e) { report.coreStopError = String(e); }
    }
  }
  report.runDir = run.runDir;
  return report;
}

function summarizeMemory(state) {
  const m = state.metrics || {};
  const app = m.appMetrics || [];
  const totalWorkingSet = app.reduce((a, b) => a + (b.workingSetSize || 0), 0);
  const totalPrivate = app.reduce((a, b) => a + (b.privateBytes || 0), 0);
  const renderer = app.filter((p) => p.type === 'Tab' || p.type === 'renderer');
  return {
    appProcesses: app,
    totalWorkingSetKb: totalWorkingSet,
    totalPrivateBytesKb: totalPrivate,
    rendererWorkingSetKb: renderer.reduce((a, b) => a + (b.workingSetSize || 0), 0),
    rendererJsHeap: state.stats.jsHeap,
    mainRssBytes: m.memory ? m.memory.rss : null,
  };
}
