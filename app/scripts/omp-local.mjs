// Local Windows stock OMP image workflow through the default Ghostty surface.
// Uses an offline mock provider and isolated agent dir; never touches owner data.
import fs from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  prepareRun,
  resultsDir,
  startIsolatedCore,
  stopIsolatedCore,
  launchApp,
  sleep,
  decodePng,
  countPixels,
  isScreenshotPixel,
  fixturesDir,
  resolveOmpPath,
  writeReport,
} from './lib-run.mjs';

function startMockModel() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => {
      body += d.toString('utf8');
    });
    req.on('end', () => {
      if (req.url.startsWith('/v1/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-vision', object: 'model', owned_by: 'plug-mock' }] }));
        return;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {}
      const hasImage = body.includes('image_url') || body.includes('data:image/');
      requests.push({ path: req.url, hasImage, bytes: body.length, stream: !!(parsed && parsed.stream) });
      const reply = 'I can see the pasted screenshot. It has strong color blocks.';
      if (parsed && parsed.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        const base = { id: 'chatcmpl-plug', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-vision' };
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }] })}\n\n`);
        res.write(
          `data: ${JSON.stringify({
            ...base,
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 },
          })}\n\n`,
        );
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-plug',
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: 'mock-vision',
            choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 },
          }),
        );
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        requests,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

function virtualGroupRect(state, gridOrigin, cell) {
  const box =
    state && state.virtualPlaceholderState && Array.isArray(state.virtualPlaceholderState.boxes)
      ? state.virtualPlaceholderState.boxes[0]
      : null;
  if (!box) return null;
  const cw = cell[0];
  const ch = cell[1];
  return {
    x: gridOrigin.x + box.originCol * cw,
    y: gridOrigin.y + box.originRow * ch,
    width: Math.max(cw, box.cols * cw),
    height: Math.max(ch, box.rows * ch),
  };
}

async function pressChord(cdp, key, code, vk, modifiers) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers,
  });
}

export async function runLocalOmp() {
  const run = prepareRun({ prefix: 'plug-omp-local' });
  const report = {
    kind: 'local-omp',
    runId: run.runId,
    checks: {},
    layers: {},
    artifacts: {},
  };
  let iso = null;
  let host = null;
  let mock = null;
  let clipboardSaved = false;
  try {
    iso = await startIsolatedCore(run);
    report.isolation = {
      coreId: iso.manifest.coreId,
      socketPath: iso.manifest.socketPath,
      stateDir: iso.manifest.stateDir,
      appHome: iso.manifest.appHome,
    };
    report.versions = { hc: iso.versions.hc, electron: iso.versions.electron, ghostty: iso.versions.adapters.ghostty };
    const ompPath = resolveOmpPath();
    if (!ompPath) throw new Error('local stock omp executable not found');
    const agentDir = join(run.runDir, 'omp-agent');
    mock = await startMockModel();
    fs.writeFileSync(
      join(agentDir, 'models.yml'),
      [
        'providers:',
        '  plug-mock:',
        `    baseUrl: ${mock.baseUrl}`,
        '    apiKey: plug-local-test-key',
        '    api: openai-completions',
        '    models:',
        '      - id: mock-vision',
        '        name: Plug Mock Vision',
        '        api: openai-completions',
        '        reasoning: false',
        '        input: [text, image]',
        '        contextWindow: 16000',
        '        maxTokens: 512',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      join(agentDir, 'config.yml'),
      [
        'setupVersion: 3',
        'startup:',
        '  setupWizard: false',
        '  checkUpdate: false',
        'advisor:',
        '  enabled: false',
        'modelRoles:',
        '  default: plug-mock/mock-vision',
        '',
      ].join('\n'),
    );
    const imagePath = join(run.runDir, 'generated-screenshot.png');
    fs.copyFileSync(join(fixturesDir, 'generated-screenshot.png'), imagePath);
    const pngBase64 = fs.readFileSync(imagePath).toString('base64');

    host = await launchApp(run, { testMode: true });
    const cdp = host.cdp;
    // A tall saved window fits the whole fixture and leaves nothing to scroll.
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 540, deviceScaleFactor: 1, mobile: false,
    });
    const dpr = await cdp.evaluate('window.devicePixelRatio');
    await cdp.evaluate('window.plugTest.saveClipboard()');
    clipboardSaved = true;

    const argv = [
      ompPath,
      '--no-session',
      '--no-extensions',
      '--no-skills',
      '--offline',
      '--model',
      'plug-mock/mock-vision',
    ];
    const env = {
      PI_CODING_AGENT_DIR: agentDir,
      PI_CONFIG_DIR: '.omp',
      OMP_AUTO_UPDATE: '0',
      OMP_DISABLE_AUTO_UPDATE: '1',
      OMP_SKIP_SETUP: '1',
    };
    const created = await cdp.evaluate(
      `window.plug.action('space.new', { name: 'OMP Local', folder: ${JSON.stringify(run.workDir)}, argv: ${JSON.stringify(argv)}, env: ${JSON.stringify(env)} })`,
    );
    report.space = { id: created?.spaceId, tabId: created?.tabId, paneId: created?.paneId, terminal: created?.terminal?.address };
    await cdp.waitFor(`Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, {
      timeoutMs: 20000,
    });
    const address = await cdp.evaluate(`Object.keys(window.__plug.terminalStates().surfaces)[0]`);
    report.address = address;
    const stateExpr = `window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`;
    const deadline = Date.now() + 30000;
    let startupState = null;
    while (Date.now() < deadline) {
      startupState = await cdp.evaluate(stateExpr);
      const text = startupState?.state?.joinedText || '';
      if (text.length > 30 && !/^[\sPS>]*$/.test(text) && (text.toLowerCase().includes('mock') || text.toLowerCase().includes('omp') || text.includes('📷') || Date.now() > deadline - 12000)) break;
      await sleep(250);
    }
    await sleep(1200);
    startupState = await cdp.evaluate(stateExpr);
    report.layers.capabilityDetection = {
      terminalIdentity: startupState?.state?.displayFacts ? 'ghostty-served' : null,
      text: startupState?.state?.joinedText?.slice(0, 900),
      cols: startupState?.state?.cols,
      rows: startupState?.state?.rows,
      instanceId: startupState?.instanceId,
      attached: startupState?.attached,
      focusActive: startupState?.state?.activeElementInside,
    };
    await cdp.screenshot(join(run.runDir, 'omp-local-startup.png'));
    report.artifacts.startup = join(resultsDir, 'omp-local-startup.png');
    fs.copyFileSync(join(run.runDir, 'omp-local-startup.png'), join(resultsDir, 'omp-local-startup.png'));

    // Focus the terminal and put the generated screenshot in the real OS clipboard.
    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await sleep(250);
    await cdp.evaluate(`window.plugTest.setClipboardImagePng(${JSON.stringify(pngBase64)})`);
    const clip = await cdp.evaluate('window.plugTest.readClipboard()');
    report.layers.clipboard = { hasImage: clip.hasImage, hasText: clip.hasText };

    await pressChord(cdp, 'v', 'KeyV', 86, 2 /* ctrl */);
    await sleep(2400);
    const afterPaste = await cdp.evaluate(stateExpr);
    const grid = afterPaste.state.gridOrigin;
    const cell = afterPaste.state.cell;
    const startupPng = decodePng(fs.readFileSync(join(run.runDir, 'omp-local-startup.png')));
    const composerBuf = await cdp.screenshot(join(run.runDir, 'omp-local-composer.png'));
    const composerPng = decodePng(composerBuf);
    fs.copyFileSync(join(run.runDir, 'omp-local-composer.png'), join(resultsDir, 'omp-local-composer.png'));
    const beforePastePixels = countPixels(startupPng, grid, isScreenshotPixel, dpr);
    const composerAll = countPixels(composerPng, grid, isScreenshotPixel, dpr);
    const composerVirtual = virtualGroupRect(afterPaste.state, grid, cell);
    const composerBox = composerVirtual ? countPixels(composerPng, composerVirtual, isScreenshotPixel, dpr) : null;
    const canvasDebug = await cdp.evaluate(`(() => {
      const states = window.__plug.terminalStates().surfaces;
      const canvas = document.querySelector('.term-virtual-image');
      const layer = document.querySelector('.term-virtual-placeholders');
      const grid = document.querySelector('.term-grid');
      const r = canvas ? canvas.getBoundingClientRect() : null;
      const lr = layer ? layer.getBoundingClientRect() : null;
      const gr = grid ? grid.getBoundingClientRect() : null;
      let px = null;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const d = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
        px = Array.from(d);
      }
      const cs = canvas ? getComputedStyle(canvas) : null;
      const ls = layer ? getComputedStyle(layer) : null;
      return {
        canvas: canvas ? { w: canvas.width, h: canvas.height, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, style: canvas.getAttribute('style'), opacity: cs.opacity, z: cs.zIndex } : null,
        layer: layer ? { rect: { x: lr.x, y: lr.y, w: lr.width, h: lr.height }, style: layer.getAttribute('style'), z: ls.zIndex, opacity: ls.opacity } : null,
        grid: grid ? { rect: { x: gr.x, y: gr.y, w: gr.width, h: gr.height } } : null,
        px,
        all: Object.values(states).map(s => ({ instanceId: s.instanceId, parent: s.parentId })),
      };
    })()`);
    report.layers.rendering = {
      canvasDebug,
      beforePasteImagePixels: beforePastePixels,
      composerImagePixelsAll: composerAll,
      composerVirtualBox: composerVirtual,
      composerVirtualBoxPixels: composerBox,
      composerText: afterPaste.state.joinedText.slice(-1500),
      placeholderState: afterPaste.state.virtualPlaceholderState,
      graphics: afterPaste.state.graphics,
    };
    report.checks.pasteThumbnailVisible = composerBox ? composerBox > 150 : composerAll - beforePastePixels > 150;

    // Submit through the real keyboard path (Enter from the focused terminal).
    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await cdp.key('Enter', 'Enter', 13);
    await sleep(2800);
    const afterSend = await cdp.evaluate(stateExpr);
    const transcriptBuf = await cdp.screenshot(join(run.runDir, 'omp-local-transcript.png'));
    const transcriptPng = decodePng(transcriptBuf);
    fs.copyFileSync(join(run.runDir, 'omp-local-transcript.png'), join(resultsDir, 'omp-local-transcript.png'));
    const g2 = afterSend.state.gridOrigin;
    const c2 = afterSend.state.cell;
    const transcriptRect = { x: g2.x, y: g2.y, width: g2.width, height: Math.max(0, g2.height - 9 * c2[1]) };
    const transcriptTop = countPixels(transcriptPng, transcriptRect, isScreenshotPixel, dpr);
    const transcriptAll = countPixels(transcriptPng, g2, isScreenshotPixel, dpr);
    const transcriptVirtual = virtualGroupRect(afterSend.state, g2, c2);
    const transcriptBox = transcriptVirtual ? countPixels(transcriptPng, transcriptVirtual, isScreenshotPixel, dpr) : null;
    report.layers.rendering.transcriptImagePixelsTop = transcriptTop;
    report.layers.rendering.transcriptImagePixelsAll = transcriptAll;
    report.layers.rendering.transcriptVirtualBox = transcriptVirtual;
    report.layers.rendering.transcriptVirtualBoxPixels = transcriptBox;
    report.layers.rendering.transcriptText = afterSend.state.joinedText.slice(0, 1800);
    report.layers.rendering.mockRequests = mock.requests;
    report.layers.rendering.modelSawImage = mock.requests.some((r) => r.hasImage);
    report.checks.modelSawImage = report.layers.rendering.modelSawImage;
    report.checks.transcriptImageVisible = transcriptBox ? transcriptBox > 150 : transcriptTop > 150 || transcriptAll > composerAll + 100;

    // Scroll the live surface.
    const beforeScroll = await cdp.evaluate(stateExpr);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: g2.x + g2.width / 2,
      y: g2.y + g2.height / 2,
      deltaX: 0,
      deltaY: -480,
    });
    await sleep(600);
    const afterWheel = await cdp.evaluate(stateExpr);
    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await cdp.key('PageUp', 'PageUp', 33);
    await sleep(500);
    const afterPageUp = await cdp.evaluate(stateExpr);
    report.scroll = {
      wheelChanged:
        beforeScroll.state.joinedText !== afterWheel.state.joinedText ||
        (beforeScroll.state.domScroll?.scrollTop ?? 0) !== (afterWheel.state.domScroll?.scrollTop ?? 0) ||
        beforeScroll.state.domVisibleText !== afterWheel.state.domVisibleText,
      pageUpChanged:
        afterWheel.state.joinedText !== afterPageUp.state.joinedText ||
        (afterWheel.state.domScroll?.scrollTop ?? 0) !== (afterPageUp.state.domScroll?.scrollTop ?? 0) ||
        afterWheel.state.domVisibleText !== afterPageUp.state.domVisibleText,
      domScroll: { before: beforeScroll.state.domScroll, afterWheel: afterWheel.state.domScroll, afterPageUp: afterPageUp.state.domScroll },
      scrollback: afterPageUp.state.scrollbackCount,
    };
    report.checks.scrollWorks = report.scroll.wheelChanged || report.scroll.pageUpChanged;

    // Resize/move live surface without recreating emulator: toggle zoom (reparent + resize) then split.
    const beforeMove = await cdp.evaluate(stateExpr);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.zoom')`);
    await sleep(900);
    const afterZoom = await cdp.evaluate(stateExpr);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.zoom')`);
    await sleep(700);
    const afterUnzoom = await cdp.evaluate(stateExpr);
    // Split creates a second shell pane and shrinks OMP pane while keeping the same emulator.
    await cdp.evaluate(`window.__plug.kernel.focusPane(...(() => { const a = window.__plug.kernel.getActiveContext(); return [a.spaceEntry.key, a.tabEntry.tab.id, a.pane.id]; })())`);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right')`);
    await sleep(2400);
    const afterSplit = await cdp.evaluate(stateExpr);
    await cdp.screenshot(join(run.runDir, 'omp-local-split.png'));
    fs.copyFileSync(join(run.runDir, 'omp-local-split.png'), join(resultsDir, 'omp-local-split.png'));
    report.layers.liveSurface = {
      instanceBefore: beforeMove.instanceId,
      instanceAfterZoom: afterZoom.instanceId,
      instanceAfterUnzoom: afterUnzoom.instanceId,
      instanceAfterSplit: afterSplit?.instanceId ?? null,
      colsBefore: [beforeMove.state.cols, beforeMove.state.rows],
      colsAfterZoom: [afterZoom.state.cols, afterZoom.state.rows],
      colsAfterSplit: afterSplit ? [afterSplit.state.cols, afterSplit.state.rows] : null,
      sameOnZoom: afterZoom.instanceId === beforeMove.instanceId && afterUnzoom.instanceId === beforeMove.instanceId,
      sameOnSplit: afterSplit ? afterSplit.instanceId === beforeMove.instanceId : false,
    };
    report.checks.liveSurfaceResizeAndMoveWithoutRecreate =
      report.layers.liveSurface.sameOnZoom && report.layers.liveSurface.sameOnSplit;

    // Fresh reattach separately: focus OMP pane, dispose emulator, attach a new viewer.
    await cdp.evaluate(`window.__plug.kernel.focusPane(...(() => { const a = window.__plug.kernel.getActiveContext(); const s = window.__plug.kernel.getState().world; for (const d of s.docs) for (const sp of d.spaces) for (const tb of sp.tabs) { const walk = (n) => n.type === 'block' ? [n] : n.children.flatMap(walk); const pane = walk(tb.root).find(p => (d.machine ? d.machine + '/' : '') + p.content.terminal === ${JSON.stringify(address)}); if (pane) { const sk = d.machine ? d.machine + '/' + sp.id : sp.id; return [sk, tb.id, pane.id]; } } return [a.spaceEntry.key, a.tabEntry.tab.id, a.pane.id]; })())`);
    await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
    await sleep(2600);
    const afterReattach = await cdp.evaluate(stateExpr);
    const reattachBuf = await cdp.screenshot(join(run.runDir, 'omp-local-reattach.png'));
    const reattachPng = decodePng(reattachBuf);
    fs.copyFileSync(join(run.runDir, 'omp-local-reattach.png'), join(resultsDir, 'omp-local-reattach.png'));
    const rg = afterReattach?.state?.gridOrigin;
    const rc = afterReattach?.state?.cell;
    const reattachVirtual = rg && rc ? virtualGroupRect(afterReattach.state, rg, rc) : null;
    const reattachBox = reattachVirtual ? countPixels(reattachPng, reattachVirtual, isScreenshotPixel, dpr) : null;
    const reattachAll = rg ? countPixels(reattachPng, rg, isScreenshotPixel, dpr) : 0;
    report.reattach = {
      instanceBefore: beforeMove.instanceId,
      instanceAfter: afterReattach?.instanceId ?? null,
      newEmulator: !!afterReattach && afterReattach.instanceId !== beforeMove.instanceId,
      attached: afterReattach?.attached ?? false,
      initialized: afterReattach?.initialized ?? false,
      imagePixels: reattachAll,
      virtualBoxPixels: reattachBox,
      text: afterReattach?.state?.joinedText?.slice(0, 800) ?? null,
    };
    report.checks.freshReattachNewEmulator = report.reattach.newEmulator && report.reattach.attached;
    report.checks.freshReattachImageReconstructed =
      (reattachBox ?? 0) > 150 || reattachAll > 150 || (afterReattach?.state?.virtualPlaceholderState?.groups ?? 0) > 0;
  } catch (e) {
    report.error = String(e && e.stack ? e.stack : e);
    try {
      if (host) report.errorState = await host.cdp.evaluate('window.__plug.getState()');
    } catch {}
  } finally {
    if (host) {
      try {
        await host.cdp.evaluate('window.plugTest.restoreClipboard()');
      } catch {}
      await host.close();
    }
    if (clipboardSaved && !host) {
      // nothing further
    }
    if (mock) await mock.close();
    if (iso) {
      try {
        report.coreStopped = stopIsolatedCore(run);
      } catch (e) {
        report.coreStopError = String(e);
      }
    }
  }
  report.runDir = run.runDir;
  report.pass = Object.values(report.checks).length > 0 && Object.values(report.checks).every(Boolean);
  const file = writeReport('omp-local.json', report);
  report.reportFile = file;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runLocalOmp()
    .then((r) => {
      console.log(JSON.stringify({ pass: r.pass, checks: r.checks, error: r.error, reportFile: r.reportFile, layers: r.layers?.clipboard, liveSurface: r.layers?.liveSurface, reattach: r.reattach }, null, 2));
      if (!r.pass) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
