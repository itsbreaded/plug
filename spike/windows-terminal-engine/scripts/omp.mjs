// Stock OMP paste-to-chat workflow through the isolated herdr-core terminal.
// Local native Windows only; remote SSH workflow is unverified unless a disposable target is supplied.
import fs from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import {
  prepareRun, startIsolatedCore, stopIsolatedCore, launchHost, sleep,
  decodePng, countPixels, isScreenshotPixel, fixturesDir, resolveOmpPath,
} from './lib-run.mjs';

export async function runOmp({ engines = ['xterm', 'ghostty'] }) {
  const out = {};
  for (const engine of engines) out[engine] = await runEngine(engine);
  return out;
}

async function runEngine(engine) {
  const run = prepareRun();
  const report = { engine, runId: run.runId, checks: {}, layers: {} };
  let coreStarted = false;
  let host = null;
  try {
    const iso = await startIsolatedCore(run);
    coreStarted = true;
    report.isolation = { coreId: iso.manifest.coreId, socketPath: iso.manifest.socketPath, stateDir: iso.manifest.stateDir, appHome: iso.manifest.appHome };
    report.versions = iso.versions;
    const ompPath = resolveOmpPath(run.env);
    if (!ompPath) throw new Error('stock omp not found');
    // Local offline mock provider (OpenAI-compatible) so stock OMP can send a prompt
    // without owner credentials or an external model call. It records whether the
    // request carried the pasted image bytes.
    const mock = await startMockModel();
    report.mockModel = { baseUrl: mock.baseUrl };
    const imagePath = join(run.runDir, 'generated-screenshot.png');
    fs.copyFileSync(join(fixturesDir, 'generated-screenshot.png'), imagePath);
    report.fixture = { image: imagePath };
    const agentDir = run.env.PI_CODING_AGENT_DIR;
    fs.writeFileSync(join(agentDir, 'models.yml'), [
      'providers:',
      '  plug-mock:',
      `    baseUrl: ${mock.baseUrl}`,
      '    apiKey: plug-spike-test-key',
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
    ].join('\n'));
    fs.writeFileSync(join(agentDir, 'config.yml'), [
      'setupVersion: 3',
      'startup:',
      '  setupWizard: false',
      '  checkUpdate: false',
      'advisor:',
      '  enabled: false',
      'modelRoles:',
      '  default: plug-mock/mock-vision',
      '',
    ].join('\n'));
    const ompSpec = { argv: [ompPath, '--no-session', '--no-extensions', '--no-skills', '--offline', '--model', 'plug-mock/mock-vision'], cwd: run.workDir };
    const ompArg = Buffer.from(JSON.stringify(ompSpec), 'utf8').toString('base64');
    host = await launchHost(run, { engine, mode: 'omp', omp: ompArg });
    const cdp = host.cdp;
    const dpr = await cdp.evaluate('window.devicePixelRatio');

    // Wait for the real core terminal and OMP startup frame.
    const deadline = Date.now() + 30000;
    let state = null;
    let modeInfo = null;
    while (Date.now() < deadline) {
      state = await cdp.evaluate('window.__spike.getState()');
      if (state && state.text && state.text.join('\n').includes('omp') || (state && state.joinedText.length > 20)) {
        modeInfo = await cdp.evaluate('window.spike.clipboardSummary()');
        if (modeInfo && modeInfo.mode5522) break;
      }
      await sleep(250);
    }
    await sleep(1200);
    state = await cdp.evaluate('window.__spike.getState()');
    modeInfo = await cdp.evaluate('window.spike.clipboardSummary()');
    report.ompStartup = {
      terminalAddress: state.logs.find((l) => l.event === 'terminal-run')?.address || null,
      identity: state.logs.find((l) => l.event === 'terminal-attach')?.identity || null,
      automaticInput: state.logs.find((l) => l.event === 'terminal-attach')?.automatic_input ?? null,
      mode5522: modeInfo.mode5522,
      screenText: state.joinedText.slice(0, 1200),
      screenRows: state.rows,
      cols: state.cols,
    };
    report.layers.capabilityDetection = {
      mode5522EnabledByOmp: !!modeInfo.mode5522,
      terminalIdentityGhostty: String(report.ompStartup.identity || '').includes('ghostty'),
    };
    await cdp.screenshot(join(run.runDir, `omp-${engine}-startup.png`));

    // Explicit paste: load generated screenshot into the host clipboard + OS clipboard (saved/restored).
    await cdp.evaluate(`window.__spike.setClipboardImage(${JSON.stringify(imagePath)})`);
    await cdp.evaluate(`window.__spike.setOsClipboardImage(${JSON.stringify(imagePath)})`);
    await cdp.evaluate('window.__spike.focusTerminal()');
    await sleep(200);
    const sumBeforePaste = await cdp.evaluate('window.spike.clipboardSummary()');
    const logsBeforePaste = (await cdp.evaluate('window.__spike.getState()')).logs;

    // Diagnostic OSC 5522 attempt: expected to hit the core screen's EPERM response. Not acceptance.
    await cdp.evaluate('window.__spike.setPastePath("osc5522")');
    await cdp.pressCtrlV();
    await sleep(1200);
    const diagState = await cdp.evaluate('window.__spike.getState()');
    const diagLogs = diagState.logs.filter((l) => ['mode5522', 'paste-init', 'osc5522-other', 'osc5522-ignored', 'osc5522-served'].includes(l.event));
    report.osc5522Diagnostic = {
      note: 'herdr-core 0.1.23 libghostty-vt screen answers OSC 5522 read with EPERM; host serves only after explicit paste',
      servedBeforePaste: logsBeforePaste.filter((l) => l.event === 'osc5522-served').length,
      served: diagLogs.filter((l) => l.event === 'osc5522-served').length,
      epermShown: diagState.joinedText.includes('Enhanced paste failed: EPERM'),
      events: diagLogs.slice(-8),
      screenTail: diagState.joinedText.slice(-400),
    };
    // Wrong focus must not serve clipboard bytes.
    await cdp.evaluate('window.__spike.setPastePath("native")');
    await cdp.evaluate('window.__spike.blurTerminal()');
    const blurPaste = await cdp.evaluate('window.spike.pasteClipboard()');
    await sleep(200);
    const logsAfterBlur = (await cdp.evaluate('window.__spike.getState()')).logs;
    await cdp.evaluate('window.__spike.focusTerminal()');
    await sleep(200);
    // Local normal path: real UI paste chord; host sends the app's native clipboard cue.
    let pasteChordOk = true;
    try {
      await cdp.pressCtrlV();
    } catch (e) { pasteChordOk = false; report.pasteChordError = String(e); }
    await sleep(2200);
    let afterPaste = await cdp.evaluate('window.__spike.getState()');
    const pasteLogs = afterPaste.logs.filter((l) => ['mode5522', 'paste-init', 'osc5522-other', 'osc5522-ignored', 'osc5522-served', 'clipboard-image', 'focus', 'paste-path'].includes(l.event));
    const beforePastePng = decodePng(fs.readFileSync(join(run.runDir, `omp-${engine}-startup.png`)));
    const composerPng = decodePng(await cdp.screenshot(join(run.runDir, `omp-${engine}-composer.png`)));
    const g = afterPaste.gridOrigin;
    const cell = afterPaste.cell;
    const composerRect = { x: g.x, y: g.y + Math.max(0, (afterPaste.rows - 10) * cell[1]), width: g.width, height: Math.min(g.height, 10 * cell[1]) };
    const beforePastePixels = countPixels(beforePastePng, g, isScreenshotPixel, dpr).count;
    const composerAll = countPixels(composerPng, g, isScreenshotPixel, dpr);
    const composerBottom = countPixels(composerPng, composerRect, isScreenshotPixel, dpr);
    const composerVirtual = virtualGroupRect(afterPaste, g, cell);
    const composerBox = composerVirtual ? countPixels(composerPng, composerVirtual, isScreenshotPixel, dpr) : null;
    const servedBeforePaste = logsBeforePaste.filter((l) => l.event === 'osc5522-served').length;
    const servedAfterDiag = diagLogs.filter((l) => l.event === 'osc5522-served').length;
    const servedAfterBlurTotal = logsAfterBlur.filter((l) => l.event === 'osc5522-served').length;
    const servedOnBlurDelta = servedAfterBlurTotal - servedAfterDiag;
    const servedAfterPaste = pasteLogs.filter((l) => l.event === 'osc5522-served').length;
    report.layers.clipboardDelivery = {
      focused: sumBeforePaste.focused,
      mode5522AtPaste: sumBeforePaste.mode5522,
      servedBeforeExplicitPaste: servedBeforePaste,
      servedOnBlurredPaste: servedOnBlurDelta,
      blurPasteResult: blurPaste,
      pasteChordOk,
      servedAfterExplicitPaste: servedAfterPaste,
      servedEvents: pasteLogs.filter((l) => l.event === 'osc5522-served'),
      pasteInitEvents: pasteLogs.filter((l) => l.event === 'paste-init'),
      pastePath: 'native-empty-bracketed-paste (local Windows); osc5522 tested separately as diagnostic',
    };
    report.layers.rendering = {
      beforePasteImagePixels: beforePastePixels,
      composerImagePixelsAll: composerAll.count,
      composerImagePixelsBottom: composerBottom.count,
      composerVirtualBox: composerVirtual,
      composerVirtualBoxPixels: composerBox ? composerBox.count : null,
      composerScreenshot: `omp-${engine}-composer.png`,
      composerText: afterPaste.joinedText.slice(-1400),
      adapterState: {
        graphics: afterPaste.graphics || null,
        placeholderGlyphCount: afterPaste.placeholderGlyphCount ?? null,
        imageElementCount: afterPaste.imageElementCount ?? null,
        domCanvasCount: afterPaste.domCanvasCount ?? null,
      },
    };
    report.checks.pasteThumbnailVisible = composerBox ? composerBox.count > 150
      : (composerBottom.count > 150 || (composerAll.count - beforePastePixels) > 150);

    // Submit with Enter through the real keyboard path; verify transcript image pixels.
    await cdp.evaluate('window.__spike.focusTerminal()');
    await cdp.key('Enter', 'Enter', 13);
    await sleep(2500);
    const transcriptPng = decodePng(await cdp.screenshot(join(run.runDir, `omp-${engine}-transcript.png`)));
    let afterSend = await cdp.evaluate('window.__spike.getState()');
    const transcriptRect = { x: g.x, y: g.y, width: g.width, height: Math.max(0, g.height - 9 * cell[1]) };
    const transcriptTop = countPixels(transcriptPng, transcriptRect, isScreenshotPixel, dpr);
    const transcriptAll = countPixels(transcriptPng, g, isScreenshotPixel, dpr);
    const transcriptVirtual = virtualGroupRect(afterSend, g, cell);
    const transcriptBox = transcriptVirtual ? countPixels(transcriptPng, transcriptVirtual, isScreenshotPixel, dpr) : null;
    report.layers.rendering.transcriptImagePixelsTop = transcriptTop.count;
    report.layers.rendering.transcriptImagePixelsAll = transcriptAll.count;
    report.layers.rendering.transcriptVirtualBox = transcriptVirtual;
    report.layers.rendering.transcriptVirtualBoxPixels = transcriptBox ? transcriptBox.count : null;
    report.layers.rendering.transcriptText = afterSend.joinedText.slice(0, 1800);
    report.layers.rendering.transcriptScreenshot = `omp-${engine}-transcript.png`;
    report.layers.rendering.mockRequests = mock.requests;
    report.layers.rendering.modelSawImage = mock.requests.some((r) => r.hasImage);
    report.checks.transcriptImageVisible = transcriptBox ? transcriptBox.count > 150
      : ((transcriptTop.count - beforePastePixels) > 150 || (transcriptAll.count - composerAll.count > 100));
    // Cancel any model turn so the spike does not leave a network request running.
    try { await cdp.key('Escape', 'Escape', 27); } catch {}
    // Restore the user's clipboard as soon as the paste flow is done.
    await cdp.evaluate('window.__spike.restoreOsClipboard()').catch(() => {});

    // Scroll the live surface (wheel event through the adapter input path).
    const cx = g.x + g.width / 2, cy = g.y + g.height / 2;
    const beforeScrollState = await cdp.evaluate('window.__spike.getState()');
    const beforeScrollText = beforeScrollState.joinedText;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: -480 });
    await sleep(500);
    const afterScrollState = await cdp.evaluate('window.__spike.getState()');
    const afterScrollText = afterScrollState.joinedText;
    await cdp.screenshot(join(run.runDir, `omp-${engine}-scrolled.png`));
    // PageUp through the real keyboard path as a second scroll check.
    await cdp.evaluate('window.__spike.focusTerminal()');
    await cdp.key('PageUp', 'PageUp', 33);
    await sleep(500);
    const afterPageUpState = await cdp.evaluate('window.__spike.getState()');
    const afterPageUpText = afterPageUpState.joinedText;
    report.scroll = {
      wheelChanged: beforeScrollText !== afterScrollText
        || (beforeScrollState.domScroll?.scrollTop ?? 0) !== (afterScrollState.domScroll?.scrollTop ?? 0)
        || beforeScrollState.domVisibleText !== afterScrollState.domVisibleText,
      pageUpChanged: afterScrollText !== afterPageUpText
        || (afterScrollState.domScroll?.scrollTop ?? 0) !== (afterPageUpState.domScroll?.scrollTop ?? 0)
        || afterScrollState.domVisibleText !== afterPageUpState.domVisibleText,
      beforeLen: beforeScrollText.length,
      afterWheelLen: afterScrollText.length,
      afterPageUpLen: afterPageUpText.length,
      domScroll: { before: beforeScrollState.domScroll || null, afterWheel: afterScrollState.domScroll || null, afterPageUp: afterPageUpState.domScroll || null },
      scrollback: afterScrollState.scrollbackCount ?? null,
      mouseTracking: afterScrollState.mouseTracking ?? null,
      mouseEncoding: afterScrollState.mouseEncoding ?? null,
    };

    // Resize and move the live surface without recreating the emulator.
    const beforeMove = await cdp.evaluate('window.__spike.getState()');
    const resized = await cdp.evaluate('window.__spike.resize(760, 500)');
    await sleep(700);
    const afterResize = await cdp.evaluate('window.__spike.getState()');
    const moved = await cdp.evaluate('window.__spike.moveSurface("b")');
    await sleep(700);
    const afterMove = await cdp.evaluate('window.__spike.getState()');
    await cdp.screenshot(join(run.runDir, `omp-${engine}-moved.png`));
    report.layers.coreTransport = {
      address: report.ompStartup.terminalAddress,
      sameEmulatorOnResize: afterResize.instanceId === beforeMove.instanceId,
      sameEmulatorOnMove: moved.sameInstance === true && afterMove.instanceId === beforeMove.instanceId,
      cols: {
        before: [beforeMove.cols, beforeMove.rows],
        afterResize: [afterResize.cols, afterResize.rows],
        afterMove: [afterMove.cols, afterMove.rows],
      },
      resizeResult: resized,
      moveResult: moved,
      textAfterResize: afterResize.joinedText.slice(0, 500),
      textAfterMove: afterMove.joinedText.slice(0, 500),
      movedScreenshot: `omp-${engine}-moved.png`,
    };
    report.checks.liveSurfaceResizeAndMoveWithoutRecreate = report.layers.coreTransport.sameEmulatorOnResize && report.layers.coreTransport.sameEmulatorOnMove;
    report.checks.scrollWorks = report.scroll.wheelChanged || report.scroll.pageUpChanged;

    // Fresh reattach: new emulator to the same core terminal (separate from moving live surface).
    const reattach = await cdp.evaluate('window.__spike.freshReattach()');
    const immediateState = await cdp.evaluate('window.__spike.getState()');
    const immediatePng = decodePng(await cdp.screenshot(join(run.runDir, `omp-${engine}-reattach-immediate.png`)));
    const immediatePixels = countPixels(immediatePng, immediateState.gridOrigin, isScreenshotPixel, dpr);
    await sleep(1200);
    const afterReattach = await cdp.evaluate('window.__spike.getState()');
    const reattachPng = decodePng(await cdp.screenshot(join(run.runDir, `omp-${engine}-reattach.png`)));
    const reattachPixels = countPixels(reattachPng, afterReattach.gridOrigin, isScreenshotPixel, dpr);
    report.reattach = {
      result: reattach,
      immediate: {
        imagePixels: immediatePixels.count,
        imageVisibleAtFirstPaint: immediatePixels.count > 150,
        virtualBoxes: immediateState.virtualPlaceholderState?.boxes ?? null,
        graphicsImages: immediateState.graphics?.images?.length ?? null,
        placeholderGlyphCount: immediateState.placeholderGlyphCount ?? null,
      },
      screenText: afterReattach.joinedText.slice(0, 1200),
      imagePixels: reattachPixels.count,
      imageReconstructed: reattachPixels.count > 150,
      adapterState: {
        graphics: afterReattach.graphics || null,
        placeholderGlyphCount: afterReattach.placeholderGlyphCount ?? null,
        imageElementCount: afterReattach.imageElementCount ?? null,
      },
    };
    report.checks.freshReattachNewEmulator = reattach && reattach.ok && reattach.sameInstance === false;
    report.checks.freshReattachTextOnly = afterReattach.joinedText.includes('omp') || afterReattach.joinedText.trim().length > 10;
    report.checks.remoteOsc5522Unverified = 'no disposable SSH target configured; local only';

    // Failure-layer summary.
    const clipboardOk = servedBeforePaste === 0 && servedOnBlurDelta === 0 && (report.layers.rendering.modelSawImage === true || servedAfterPaste > 0);
    const transportOk = report.checks.liveSurfaceResizeAndMoveWithoutRecreate && report.ompStartup.terminalAddress;
    const renderOk = report.checks.pasteThumbnailVisible && report.checks.transcriptImageVisible;
    report.failureLayer = !clipboardOk ? 'clipboard-delivery'
      : !report.layers.capabilityDetection.mode5522EnabledByOmp ? 'capability-detection'
      : !transportOk ? 'core-transport'
      : !renderOk ? 'rendering' : null;
    report.summary = {
      clipboardDelivery: clipboardOk,
      capabilityDetection: report.layers.capabilityDetection.mode5522EnabledByOmp && report.layers.capabilityDetection.terminalIdentityGhostty,
      coreTransport: !!transportOk,
      renderingComposer: report.checks.pasteThumbnailVisible,
      renderingTranscript: report.checks.transcriptImageVisible,
      freshReattachNewEmulator: report.checks.freshReattachNewEmulator,
      freshReattachImageReconstructed: report.reattach.imageReconstructed,
      remoteOsc5522: 'unverified',
    };
    await host.close();
    host = null;
    await mock.close();
    // Diagnostic only (not acceptance): force direct Kitty placements so the adapters'
    // direct-placement rendering can be separated from U=1 virtual placements.
    report.diagnosticForcedDirectKitty = await runForcedDirectDiagnostic(engine);
  } catch (e) {
    report.error = String(e && e.stack || e);
    if (host) {
      try { await host.cdp.evaluate('window.__spike.restoreOsClipboard()'); } catch {}
      try { report.errorState = await host.cdp.evaluate('window.__spike ? window.__spike.getState() : ({diag: document.getElementById("diag")?.textContent})'); } catch {}
      try { report.hostOutput = host.getOutput(); } catch {}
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

// Diagnostic only: PI_NO_KITTY_PLACEHOLDERS=1 forces OMP to direct Kitty placements.
// Never used for acceptance; it isolates missing U=1 support from direct-placement bugs.
async function runForcedDirectDiagnostic(engine) {
  const run = prepareRun();
  const out = { engine, note: 'diagnostic only: PI_NO_KITTY_PLACEHOLDERS=1 (forced, not acceptance)' };
  let coreStarted = false;
  let host = null;
  let mock = null;
  try {
    const iso = await startIsolatedCore(run);
    coreStarted = true;
    out.isolation = { coreId: iso.manifest.coreId, socketPath: iso.manifest.socketPath };
    const ompPath = resolveOmpPath(run.env);
    const imagePath = join(run.runDir, 'generated-screenshot.png');
    fs.copyFileSync(join(fixturesDir, 'generated-screenshot.png'), imagePath);
    mock = await startMockModel();
    const agentDir = run.env.PI_CODING_AGENT_DIR;
    fs.writeFileSync(join(agentDir, 'models.yml'), [
      'providers:', '  plug-mock:', `    baseUrl: ${mock.baseUrl}`, '    apiKey: plug-spike-test-key',
      '    api: openai-completions', '    models:', '      - id: mock-vision', '        name: Plug Mock Vision',
      '        api: openai-completions', '        reasoning: false', '        input: [text, image]',
      '        contextWindow: 16000', '        maxTokens: 512', '',
    ].join('\n'));
    fs.writeFileSync(join(agentDir, 'config.yml'), [
      'setupVersion: 3', 'startup:', '  setupWizard: false', '  checkUpdate: false',
      'advisor:', '  enabled: false', 'modelRoles:', '  default: plug-mock/mock-vision', '',
    ].join('\n'));
    const ompSpec = {
      argv: [ompPath, '--no-session', '--no-extensions', '--no-skills', '--offline', '--model', 'plug-mock/mock-vision'],
      cwd: run.workDir,
      env: { PI_NO_KITTY_PLACEHOLDERS: '1' },
    };
    const ompArg = Buffer.from(JSON.stringify(ompSpec), 'utf8').toString('base64');
    host = await launchHost(run, { engine, mode: 'omp', omp: ompArg });
    const cdp = host.cdp;
    const dpr = await cdp.evaluate('window.devicePixelRatio');
    const deadline = Date.now() + 30000;
    let state = null;
    while (Date.now() < deadline) {
      state = await cdp.evaluate('window.__spike.getState()');
      const modeInfo = await cdp.evaluate('window.spike.clipboardSummary()');
      if (modeInfo && modeInfo.mode5522 && state.joinedText.length > 20) break;
      await sleep(250);
    }
    await sleep(800);
    state = await cdp.evaluate('window.__spike.getState()');
    out.startupText = state.joinedText.slice(0, 500);
    await cdp.evaluate(`window.__spike.setClipboardImage(${JSON.stringify(imagePath)})`);
    await cdp.evaluate(`window.__spike.setOsClipboardImage(${JSON.stringify(imagePath)})`);
    await cdp.evaluate('window.__spike.focusTerminal()');
    await cdp.pressCtrlV();
    await sleep(1800);
    const afterPaste = await cdp.evaluate('window.__spike.getState()');
    const g = afterPaste.gridOrigin;
    const cell = afterPaste.cell;
    const composerPng = decodePng(await cdp.screenshot(join(run.runDir, `omp-${engine}-diag-composer.png`)));
    const composerRect = { x: g.x, y: g.y + Math.max(0, (afterPaste.rows - 10) * cell[1]), width: g.width, height: Math.min(g.height, 10 * cell[1]) };
    out.composerImagePixels = countPixels(composerPng, composerRect, isScreenshotPixel, dpr).count;
    await cdp.evaluate('window.__spike.focusTerminal()');
    await cdp.key('Enter', 'Enter', 13);
    await sleep(2500);
    const afterSend = await cdp.evaluate('window.__spike.getState()');
    const transcriptPng = decodePng(await cdp.screenshot(join(run.runDir, `omp-${engine}-diag-transcript.png`)));
    const transcriptRect = { x: g.x, y: g.y, width: g.width, height: Math.max(0, g.height - 9 * cell[1]) };
    out.transcriptImagePixelsTop = countPixels(transcriptPng, transcriptRect, isScreenshotPixel, dpr).count;
    out.transcriptImagePixelsAll = countPixels(transcriptPng, g, isScreenshotPixel, dpr).count;
    out.transcriptText = afterSend.joinedText.slice(0, 700);
    out.adapterState = {
      graphics: afterSend.graphics || null,
      placeholderGlyphCount: afterSend.placeholderGlyphCount ?? null,
      imageElementCount: afterSend.imageElementCount ?? null,
      domCanvasCount: afterSend.domCanvasCount ?? null,
      mouseTracking: afterSend.mouseTracking ?? null,
    };
    out.mockRequests = mock.requests.filter((r) => r.path.includes('chat'));
    out.modelSawImage = mock.requests.some((r) => r.hasImage);
    out.composerImageVisible = out.composerImagePixels > 150;
    out.transcriptImageVisible = out.transcriptImagePixelsTop > 150;
    await cdp.evaluate('window.__spike.restoreOsClipboard()').catch(() => {});
    await host.close();
    host = null;
    await mock.close();
    mock = null;
  } catch (e) {
    out.error = String(e && e.stack || e);
    if (host) {
      try { await host.cdp.evaluate('window.__spike.restoreOsClipboard()'); } catch {}
      await host.close();
    }
    if (mock) await mock.close();
  } finally {
    if (coreStarted) {
      try { out.coreStopped = stopIsolatedCore(run); } catch (e) { out.coreStopError = String(e); }
    }
  }
  out.runDir = run.runDir;
  return out;
}

function virtualGroupRect(state, gridOrigin, cell) {
  const box = state && state.virtualPlaceholderState && Array.isArray(state.virtualPlaceholderState.boxes)
    ? state.virtualPlaceholderState.boxes[0] : null;
  if (!box) return null;
  const cw = cell[0], ch = cell[1];
  return {
    x: gridOrigin.x + box.originCol * cw,
    y: gridOrigin.y + box.originRow * ch,
    width: Math.max(cw, box.cols * cw),
    height: Math.max(ch, box.rows * ch),
  };
}

function startMockModel() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d.toString('utf8'); });
    req.on('end', () => {
      if (req.url.startsWith('/v1/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-vision', object: 'model', owned_by: 'plug-mock' }] }));
        return;
      }
      let parsed = null;
      try { parsed = JSON.parse(body); } catch {}
      const hasImage = body.includes('image_url') || body.includes('data:image/');
      requests.push({ path: req.url, hasImage, bytes: body.length, stream: !!(parsed && parsed.stream) });
      const reply = 'I can see the pasted screenshot. It has strong color blocks.';
      if (parsed && parsed.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        const base = { id: 'chatcmpl-spike', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-vision' };
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 } })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-spike', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: 'mock-vision',
          choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 },
        }));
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
