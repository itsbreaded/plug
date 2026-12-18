// Resume a private COPY of a session with the installed remote OMP. This starts a
// disposable core on both machines, never sends input, and prints no transcript text.
import { execFileSync } from 'node:child_process';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const [machine, sessionId, width, imageMarker] = process.argv.slice(2);
if (!/^[\w.-]+$/.test(machine ?? '') || !/^[a-f\d-]{36}$/i.test(sessionId ?? '') ||
    (width !== undefined && !/^[1-9]\d{2,3}$/.test(width))) {
  throw new Error('usage: node scripts/replay-omp-resume.mjs <ssh machine> <session UUID> [viewport width] [image marker]');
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
  const version = process.env.PLUG_OMP_PROBE_VERSION;
  if (version && !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('invalid OMP release version');
  const binary = version ? `${tmp}/omp` : ssh('readlink -f "$HOME/.local/bin/omp"');
  if (version) {
    ssh(`curl -fsSL -o '${binary}' 'https://github.com/can1357/oh-my-pi/releases/download/v${version}/omp-linux-x64' && chmod 700 '${binary}'`);
  }
  if (!binary.startsWith('/')) throw new Error('installed OMP not found');
  ssh(`set -eu; umask 077; mkdir -p '${tmp}/agent' '${tmp}/work';
    source=$(find "$HOME/.omp/agent/sessions" -type f -name '*_${sessionId}.jsonl' -print -quit);
    test -n "$source"; cp -- "$source" '${tmp}/session.jsonl'
    mkdir -p '${tmp}/agent/blobs'
    grep -Eo 'blob:sha256:[0-9a-f]{64}' "$source" | sort -u | while read -r ref; do
      hash=\${ref##*:}
      for blob in "$HOME/.omp/agent/blobs/$hash" "$HOME/.omp/agent/blobs/$hash".*; do
        if test -f "$blob"; then cp -- "$blob" '${tmp}/agent/blobs/'; fi
      done
    done`);
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  let { cdp } = host;
  if (width) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: Number(width), height: 930, deviceScaleFactor: 1, mobile: false,
    });
  }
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
          if (performance.now() - start < 15000) resizes.push({ ms: Math.round(performance.now() - start), cols, rows });
          resize(cols, rows);
        };
        const trace = { address: record.address, initialSize: [surface.cols, surface.rows], start, frames, output, resizes };
        traces.set(surface.instanceId, trace);
        let previous = '';
        let previousGeometry = '';
        const sample = () => {
          const ms = Math.round(performance.now() - start);
          if (record.disposed || ms >= 15000) return;
          const element = surface.element.matches('.wterm') ? surface.element : surface.element.querySelector('.wterm');
          if (element && surface.element.style.opacity !== '0') {
            const box = element.getBoundingClientRect();
            const visible = [...element.querySelectorAll('.term-row')].filter(row => {
              const bounds = row.getBoundingClientRect();
              return bounds.height > 0 && bounds.bottom > box.top + 2 && bounds.top < box.bottom - 2;
            }).map(row => row.textContent).join('\n');
            const top = element.scrollTop;
            const max = element.scrollHeight - element.clientHeight;
            const canvases = [...element.querySelectorAll('.term-virtual-image, .term-image')];
            const imageRects = canvases.map(canvas => {
              const rect = canvas.getBoundingClientRect();
              return [rect.x - box.x, rect.y - box.y, rect.width, rect.height].map(Math.round);
            });
            const coreImages = surface.core?.getGraphicsState?.()?.images.length ?? 0;
            const graphics = surface.virtualStats;
            const knownVirtualImages = graphics?.images ?? 0;
            const geometry = JSON.stringify([top, max, coreImages, imageRects, knownVirtualImages, graphics?.missingImages]);
            if (visible.trim() && (visible !== previous || geometry !== previousGeometry)) {
              frames.push({ ms, top, max, contentChanged: visible !== previous, outputCount: output.length,
                coreImages, imageRects, knownVirtualImages, missingImages: graphics?.missingImages,
                placementBoxes: graphics?.boxes, rawGlyphs: visible.includes('\u{10eeee}') });
              previous = visible;
              previousGeometry = geometry;
            }
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }
      const trace = traces.get(record.surface.instanceId);
      if (trace && performance.now() - trace.start < 15000) {
        trace.output.push({ ms: Math.round(performance.now() - trace.start), bytes: bytes.length });
      }
      return original(record, bytes);
    };
  }, machine);
  const attachFirst = process.env.PLUG_PROBE_ATTACH_FIRST === '1';
  const launch = await evaluate((m, exe, root, shellFirst) => window.plug.action('space.new', {
    name: 'OMP resume probe', machine: m, folder: `${root}/work`,
    argv: shellFirst
      ? ['/bin/bash']
      : [exe, '--resume', `${root}/session.jsonl`, '--no-extensions', '--no-skills', '--offline'],
    env: { PI_CODING_AGENT_DIR: `${root}/agent`, PI_CONFIG_DIR: '.omp', OMP_SKIP_SETUP: '1', OMP_AUTO_UPDATE: '0', OMP_DISABLE_AUTO_UPDATE: '1' },
  }), machine, binary, tmp, attachFirst);
  const address = launch?.terminal?.address;
  if (!address?.startsWith(`${machine}/`)) throw new Error('not a disposable remote terminal');
  if (attachFirst) {
    await cdp.waitFor(`(() => { const s = window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]; return s?.attached && s.initialized && s.state.cols === 67; })()`, { timeoutMs: 20000 });
    const command = `cd ${JSON.stringify(`${tmp}/work`)} && PI_CODING_AGENT_DIR=${JSON.stringify(`${tmp}/agent`)} PI_CONFIG_DIR='.omp' OMP_SKIP_SETUP=1 OMP_AUTO_UPDATE=0 OMP_DISABLE_AUTO_UPDATE=1 ${JSON.stringify(binary)} --resume ${JSON.stringify(`${tmp}/session.jsonl`)} --no-extensions --no-skills --offline\r`;
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, ${JSON.stringify(Array.from(Buffer.from(command)))})`);
  }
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
  if (imageMarker) {
    const evidence = await evaluate((address, marker) => {
      const surface = window.__plug.kernel.manager.records.get(address).surface;
      const core = surface.core;
      const history = core.getScrollbackCount();
      const total = history + core.getRows();
      const cols = core.getCols();
      let foundRow = -1;
      for (let row = 0; row < total; row++) {
        let text = '';
        for (let col = 0; col < cols; col++) {
          const cell = row < history
            ? core.getScrollbackCell(history - row - 1, col)
            : core.getCell(row - history, col);
          text += cell?.chars ?? (cell?.char ? String.fromCodePoint(cell.char) : ' ');
        }
        if (text.includes(marker)) { foundRow = row; break; }
      }
      const graphics = surface.virtualStats;
      const placementBoxes = graphics.boxes.filter(b => b.originRow >= foundRow && b.originRow - foundRow < 25);
      const viewport = surface.element.matches('.wterm') ? surface.element : surface.element.querySelector('.wterm');
      if (foundRow >= 0) {
        viewport.scrollTop = Math.max(0, foundRow - 1) * surface.getCellSize()[1];
      }
      return { foundRow, history, rows: core.getRows(), cols, placementBoxes, graphics };
    }, address, imageMarker);
    const screenshot = `${run.runDir}/resume-image.png`;
    await cdp.screenshot(screenshot);
    const passed = evidence.placementBoxes?.some(box => !evidence.graphics.missingImages.includes(`${box.imageId}:${box.placementId}`)) ?? false;
    let coldPassed = false;
    let coldEvidence = null;
    if (passed) {
      const beforeRestart = await evaluate((address) => {
        const surface = window.__plug.kernel.manager.records.get(address).surface;
        return { cols: surface.cols, rows: surface.rows };
      }, address);
      await host.close();
      host = await launchApp(run, { testMode: true });
      cdp = host.cdp;
      if (width) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: Number(width), height: 930, deviceScaleFactor: 1, mobile: false,
        });
      }
      await cdp.waitFor(`(() => {
        const terminal = window.__plug.terminalStates().surfaces[${JSON.stringify(address)}];
        return terminal?.attached && terminal.initialized && terminal.state.cols < 100 &&
          terminal.state.domVisibleText.includes('test');
      })()`, { timeoutMs: 25000 });
      coldEvidence = await evaluate((address, marker) => {
        const surface = window.__plug.kernel.manager.records.get(address).surface;
        const core = surface.core;
        const history = core.getScrollbackCount();
        const total = history + core.getRows();
        const cols = core.getCols();
        let foundRow = -1;
        for (let row = 0; row < total; row++) {
          let text = '';
          for (let col = 0; col < cols; col++) {
            const cell = row < history
              ? core.getScrollbackCell(history - row - 1, col)
              : core.getCell(row - history, col);
            text += cell?.chars ?? (cell?.char ? String.fromCodePoint(cell.char) : ' ');
          }
          if (text.includes(marker)) { foundRow = row; break; }
        }
        const graphics = surface.virtualStats;
        const placementBoxes = graphics.boxes.filter(b => b.originRow >= foundRow && b.originRow - foundRow < 25);
        const viewport = surface.element.matches('.wterm') ? surface.element : surface.element.querySelector('.wterm');
        if (foundRow >= 0) {
          viewport.scrollTop = Math.max(0, foundRow - 1) * surface.getCellSize()[1];
        }
        return {
          foundRow,
          history,
          rows: core.getRows(),
          cols,
          placementBoxes,
          graphics,
          surfaceCols: surface.cols,
          surfaceRows: surface.rows,
          preservedClass: surface.element.classList.contains('plug-preserved-grid'),
        };
      }, address, imageMarker);
      await sleep(250);
      const coldShot = await evaluate((address) => {
        const viewport = document.querySelector('.wterm');
        const canvas = viewport?.querySelector('.term-virtual-image') ?? viewport?.querySelector('.term-image');
        if (!viewport || !canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const box = viewport.getBoundingClientRect();
        const visible = Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 0 &&
          Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 0;
        const state = window.__plug.terminalStates().surfaces[address]?.state;
        return {
          visible,
          canvasRect: rect.toJSON(),
          viewportRect: box.toJSON(),
          scrollTop: viewport.scrollTop,
          groups: state?.virtualPlaceholderState?.groups ?? 0,
          images: state?.virtualPlaceholderState?.images ?? 0,
          missingImages: state?.virtualPlaceholderState?.missingImages ?? [],
          placeholderVisible: state?.domVisibleText.includes('\u{10eeee}') ?? false,
        };
      }, address);
      const coldScreenshot = `${run.runDir}/resume-image-cold.png`;
      await cdp.screenshot(coldScreenshot);
      const restoredGrid = coldEvidence.surfaceCols === beforeRestart.cols &&
        coldEvidence.surfaceRows === beforeRestart.rows;
      coldPassed = coldShot?.visible === true && coldShot.groups > 0 && coldShot.images > 0 &&
        coldShot.missingImages.length === 0 && !coldShot.placeholderVisible && restoredGrid;
      coldEvidence.screenshot = coldScreenshot;
      coldEvidence.canvas = coldShot;
      coldEvidence.beforeRestart = beforeRestart;
      coldEvidence.restoredGrid = restoredGrid;
    }
    const result = { passed: passed && coldPassed, initialPassed: passed, initialEvidence: evidence, coldPassed, coldEvidence };
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) process.exitCode = 1;
  } else {
    // Baseline reattach at the live end uses the real fit path.
    await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
    await cdp.waitFor('window.__resumeTrace.size >= 2', { label: 'cold attach to resumed OMP', timeoutMs: 15000 });
    await sleep(5100);
    const baselineFit = await evaluate((address) => {
      const record = window.__plug.kernel.manager.records.get(address);
      const rect = record.container.getBoundingClientRect();
      const [cellW, cellH] = record.surface.getCellSize();
      return [
        Math.max(10, Math.min(500, Math.floor(rect.width / cellW))),
        Math.max(3, Math.min(300, Math.floor(rect.height / cellH))),
      ];
    }, address);
    // Detach the viewer, then change pane geometry while no stream can resize the
    // remote PTY. The reattach must preserve the existing core grid until a later
    // real pane resize releases it. No renderer methods are stubbed.
    await evaluate((address) => window.plug.detachTerminal(address), address);
    await cdp.waitFor(
      `window.__plug.kernel.manager.records.get(${JSON.stringify(address)})?.attached === false`,
      { timeoutMs: 8000, label: 'preserved test detached' },
    );
    const detachedWidth = await cdp.evaluate('window.innerWidth');
    const preservedWidth = detachedWidth > 1050 ? detachedWidth - 240 : detachedWidth + 240;
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: preservedWidth, height: 930, deviceScaleFactor: 1, mobile: false,
    });
    await sleep(500);
    const paneFit = await evaluate((address) => {
      const record = window.__plug.kernel.manager.records.get(address);
      const rect = record.container.getBoundingClientRect();
      const [cellW, cellH] = record.surface.getCellSize();
      return [
        Math.max(10, Math.min(500, Math.floor(rect.width / cellW))),
        Math.max(3, Math.min(300, Math.floor(rect.height / cellH))),
      ];
    }, address);
    await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
    await cdp.waitFor('window.__resumeTrace.size >= 3', { label: 'startup attach preserving remote grid', timeoutMs: 15000 });
    await sleep(5100);
    const traces = await cdp.evaluate('Array.from(window.__resumeTrace.values())');
    const [, baseline, preserved] = traces;
    const first = preserved.frames[0];
    const landedAtPane = preserved.initialSize[0] === paneFit[0] &&
      preserved.initialSize[1] === paneFit[1];
    const landedAtCore = preserved.initialSize[0] === baselineFit[0] &&
      preserved.initialSize[1] === baselineFit[1];
    // A detached core may expose its 200x120 headless grid, which the compatibility
    // path intentionally fits to the pane. A still-live core grid must be preserved.
    const preservedPassed = baseline.frames.length > 0 &&
      baseline.initialSize[0] === baselineFit[0] &&
      baseline.initialSize[1] === baselineFit[1] &&
      (paneFit[0] !== baselineFit[0] || paneFit[1] !== baselineFit[1]) &&
      (landedAtPane || landedAtCore) &&
      preserved.resizes.length === 0 &&
      first !== undefined &&
      first.max - first.top < 5 &&
      preserved.frames.every(frame => frame.max - frame.top < 5) &&
      preserved.frames.every(frame => !frame.rawGlyphs);
    // A genuine pane geometry change must release preservation and resize the PTY.
    const currentWidth = await cdp.evaluate('window.innerWidth');
    const newWidth = currentWidth > 950 ? currentWidth - 160 : currentWidth + 160;
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: newWidth, height: 930, deviceScaleFactor: 1, mobile: false,
    });
    await sleep(1500);
    const afterTraces = await cdp.evaluate('Array.from(window.__resumeTrace.values())');
    const afterPreserved = afterTraces[2];
    const afterResize = await evaluate((address) => {
      const surface = window.__plug.kernel.manager.records.get(address).surface;
      return {
        cols: surface.cols,
        rows: surface.rows,
        preserved: surface.element.classList.contains('plug-preserved-grid'),
      };
    }, address);
    const resizeObserved = afterPreserved.resizes.some(
      resize => resize.cols !== baselineFit[0] || resize.rows !== baselineFit[1],
    ) &&
      afterResize.cols !== baselineFit[0] &&
      !afterResize.preserved;
    const passed = preservedPassed && resizeObserved;
    const preservedSummary = {
      initialSize: preserved.initialSize,
      resizes: preserved.resizes,
      frameCount: preserved.frames.length,
      first: preserved.frames[0],
      allBottom: preserved.frames.every(frame => frame.max - frame.top < 5),
      landedAtPane,
      landedAtCore,
      images: preserved.frames.some(frame => frame.knownVirtualImages > 0),
      rawGlyphs: preserved.frames.some(frame => frame.rawGlyphs),
    };
    console.log(JSON.stringify({
      passed,
      baselineFit,
      paneFit,
      preservedPassed,
      resizeObserved,
      afterResize,
      traceCount: afterTraces.length,
      preservedSummary,
    }, null, 2));
    if (!passed) process.exitCode = 1;
  }
} finally {
  if (host) await host.close();
  if (core) stopIsolatedCore(run);
  ssh(`HC_SESSION='${remoteSession}' hc server stop >/dev/null 2>&1 || true; rm -rf -- '${tmp}'`);
}
