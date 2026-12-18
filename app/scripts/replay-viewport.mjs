// Replays a private, passive terminal capture against a disposable Electron/core run.
// Only geometry and opaque row fingerprints are printed; never commit a capture.
import fs from 'node:fs';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const filename = process.argv[2];
if (!filename) throw new Error('usage: node scripts/replay-viewport.mjs <capture.json>');
const capture = JSON.parse(fs.readFileSync(filename, 'utf8'));
const creditGap = Number(process.env.PLUG_REPLAY_CREDIT_GAP_MS ?? 0);
if (creditGap > 0) {
  let received = 0;
  for (const part of capture.parts) {
    if (received >= 256 * 1024) part.ms += creditGap;
    received += Buffer.from(part.base64, 'base64').length;
  }
}
const run = prepareRun({ prefix: 'plug-viewport-replay' });
let core;
let host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  await cdp.waitFor('!!window.__plug?.kernel?.manager', { label: 'isolated Plug renderer' });
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'Replay probe' })`);
  await cdp.waitFor('[...window.__plug.kernel.manager.records.values()].some(r => r.initialized)', {
    label: 'surface constructor available',
  });
  const report = await cdp.evaluate(`(async (capture) => {
    const record = [...window.__plug.kernel.manager.records.values()].find(r => r.initialized);
    const surface = new record.surface.constructor();
    const container = document.createElement('div');
    Object.assign(container.style, { position: 'fixed', inset: '0', zIndex: '100000', background: 'black' });
    document.body.append(container);
    surface.mount(container);
    let running = true;
    const frames = [];
    try {
      await surface.init({ cols: capture.cols, rows: capture.rows });
      const viewport = container.querySelector('.wterm');
      const cell = surface.getCellSize();
      container.style.width = (Math.ceil(capture.cols * cell[0]) + 4) + 'px';
      container.style.height = Math.ceil(capture.rows * cell[1]) + 'px';
      const hash = text => {
        let n = 2166136261;
        for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619);
        return n >>> 0;
      };
      const visibleText = () => {
        const box = viewport.getBoundingClientRect();
        const rows = [...viewport.querySelectorAll('.term-row')].filter(row => {
          const bounds = row.getBoundingClientRect();
          return bounds.height > 0 && bounds.bottom > box.top + 2 && bounds.top < box.bottom - 2;
        });
        return { rows, text: rows.map(row => row.textContent).join('\\n') };
      };
      let writes = 0;
      const started = performance.now();
      const sample = () => {
        if (!running) return;
        if (surface.element.style.opacity !== '0' && writes) {
          const visible = visibleText();
          if (visible.text.trim()) {
            const frame = { ms: Math.round(performance.now() - started), writes, top: viewport.scrollTop,
              max: viewport.scrollHeight - viewport.clientHeight, rowCount: visible.rows.length,
              fingerprint: hash(visible.text) };
            const last = frames.at(-1);
            if (!last || last.top !== frame.top || last.max !== frame.max || last.fingerprint !== frame.fingerprint) frames.push(frame);
          }
        }
        requestAnimationFrame(sample);
      };
      surface.beginInitialLive();
      surface.armColdFirstPaint();
      requestAnimationFrame(sample);
      const first = capture.parts[0].ms;
      for (const part of capture.parts) {
        const wait = part.ms - first - (performance.now() - started);
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        await surface.write(Uint8Array.from(atob(part.base64), char => char.charCodeAt(0)));
        writes++;
      }
      await new Promise(resolve => setTimeout(resolve, 650));
      const settledVisible = visibleText();
      return {
        writes,
        frames,
        settled: surface.getScrollState(),
        settledFingerprint: hash(settledVisible.text),
        settledRowCount: settledVisible.rows.length,
      };
    } finally {
      running = false;
      surface.dispose();
      container.remove();
    }
  })(${JSON.stringify(capture)})`);
  const last = report.frames.at(-1);
  report.checks = {
    allWrites: report.writes === capture.parts.length,
    everyFrameAtLiveEnd:
      report.frames.length > 0 && report.frames.every(frame => frame.max - frame.top < 5),
    settledAtLiveEnd:
      report.settled.atBottom &&
      report.settled.scrollHeight - report.settled.clientHeight - report.settled.scrollTop < 5,
    settledMatchesLastFrame:
      !!last && last.fingerprint === report.settledFingerprint && last.rowCount > 0,
  };
  report.pass = Object.values(report.checks).every(Boolean);
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exitCode = 1;
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
}
