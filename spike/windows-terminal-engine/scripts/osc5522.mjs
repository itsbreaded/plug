// Verifies the patched herdr-core OSC 5522 path with stock OMP on an isolated core.
// Requires PLUG_SPIKE_HC / --hc-bin pointing at the patched herdr-core.exe.
import fs from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import {
  prepareRun, startIsolatedCore, stopIsolatedCore, launchHost, sleep,
  decodePng, countPixels, isScreenshotPixel, fixturesDir, resolveOmpPath,
} from './lib-run.mjs';

export async function runOsc5522({ engines = ['ghostty'] }) {
  const out = {};
  for (const engine of engines) out[engine] = await runEngine(engine);
  return out;
}

async function runEngine(engine) {
  const run = prepareRun();
  const report = { engine, runId: run.runId, hcBin: run.hcBin };
  let coreStarted = false;
  let host = null;
  let mock = null;
  try {
    const iso = await startIsolatedCore(run);
    coreStarted = true;
    report.isolation = { coreId: iso.manifest.coreId, socketPath: iso.manifest.socketPath, stateDir: iso.manifest.stateDir, hcBin: iso.manifest.hcBin };
    report.versions = iso.versions;
    const ompPath = resolveOmpPath(run.env);
    if (!ompPath) throw new Error('stock omp not found');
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
    const spec = {
      argv: [ompPath, '--no-session', '--no-extensions', '--no-skills', '--offline', '--model', 'plug-mock/mock-vision'],
      cwd: run.workDir,
    };
    host = await launchHost(run, { engine, mode: 'omp', omp: Buffer.from(JSON.stringify(spec), 'utf8').toString('base64') });
    const cdp = host.cdp;
    const dpr = await cdp.evaluate('window.devicePixelRatio');
    const deadline = Date.now() + 25000;
    let state;
    while (Date.now() < deadline) {
      state = await cdp.evaluate('window.__spike.getState()');
      const info = await cdp.evaluate('window.spike.clipboardSummary()');
      if (info.mode5522 && state.joinedText.length > 20) break;
      await sleep(250);
    }
    await sleep(800);
    state = await cdp.evaluate('window.__spike.getState()');
    report.ompStartup = { mode5522: (await cdp.evaluate('window.spike.clipboardSummary()')).mode5522, screenText: state.joinedText.slice(0, 500) };
    await cdp.evaluate(`window.__spike.setClipboardImage(${JSON.stringify(imagePath)})`);
    await cdp.evaluate(`window.__spike.setOsClipboardImage(${JSON.stringify(imagePath)})`);
    await cdp.evaluate('window.__spike.setPastePath("osc5522")');
    const logsBefore = (await cdp.evaluate('window.__spike.getState()')).logs;
    // Blurred terminal must not receive clipboard bytes.
    await cdp.evaluate('window.__spike.blurTerminal()');
    const blurPaste = await cdp.evaluate('window.spike.pasteClipboard()');
    await sleep(200);
    const logsAfterBlur = (await cdp.evaluate('window.__spike.getState()')).logs;
    await cdp.evaluate('window.__spike.focusTerminal()');
    await sleep(200);
    await cdp.pressCtrlV();
    await sleep(3000);
    const afterPaste = await cdp.evaluate('window.__spike.getState()');
    const logs = afterPaste.logs || [];
    const pasteLogs = logs.filter((l) => ['paste-init', 'osc5522-request', 'osc5522-served', 'osc5522-ignored', 'osc5522-other', 'mode5522'].includes(l.event));
    const servedBefore = logsBefore.filter((l) => l.event === 'osc5522-served').length;
    const servedBlurDelta = logsAfterBlur.filter((l) => l.event === 'osc5522-served').length - servedBefore;
    const servedAfter = pasteLogs.filter((l) => l.event === 'osc5522-served').length;
    const composerPng = decodePng(await cdp.screenshot(join(run.runDir, `osc5522-${engine}-composer.png`)));
    const g = afterPaste.gridOrigin, cell = afterPaste.cell;
    const box = virtualGroupRect(afterPaste, g, cell);
    const composerPixels = box ? countPixels(composerPng, box, isScreenshotPixel, dpr).count : null;
    const epermShown = afterPaste.joinedText.includes('Enhanced paste failed: EPERM');
    report.composer = {
      pasteLogs,
      servedBefore,
      servedOnBlurredPaste: servedBlurDelta,
      blurPaste,
      servedAfterExplicitPaste: servedAfter,
      epermShown,
      virtualBox: box,
      imagePixels: composerPixels,
      text: afterPaste.joinedText.slice(-1200),
      screenshot: `osc5522-${engine}-composer.png`,
    };
    report.checks = {
      noClipboardBeforePaste: servedBefore === 0,
      noClipboardOnBlurredPaste: servedBlurDelta === 0,
      explicitPasteServed: servedAfter > 0,
      coreDoesNotInjectEperm: !epermShown,
      composerThumbnailVisible: composerPixels !== null && composerPixels > 150,
    };
    await cdp.evaluate('window.__spike.focusTerminal()');
    await cdp.key('Enter', 'Enter', 13);
    await sleep(2500);
    const afterSend = await cdp.evaluate('window.__spike.getState()');
    const transcriptPng = decodePng(await cdp.screenshot(join(run.runDir, `osc5522-${engine}-transcript.png`)));
    const tbox = virtualGroupRect(afterSend, g, cell);
    const transcriptPixels = tbox ? countPixels(transcriptPng, tbox, isScreenshotPixel, dpr).count : null;
    report.transcript = {
      virtualBox: tbox,
      imagePixels: transcriptPixels,
      modelSawImage: mock.requests.some((r) => r.hasImage),
      text: afterSend.joinedText.slice(0, 1000),
      screenshot: `osc5522-${engine}-transcript.png`,
    };
    report.checks.transcriptImageVisible = transcriptPixels !== null && transcriptPixels > 150;
    report.checks.modelSawImage = report.transcript.modelSawImage;
    report.allPass = Object.values(report.checks).every(Boolean);
    await cdp.evaluate('window.__spike.restoreOsClipboard()').catch(() => {});
    await host.close();
    host = null;
    await mock.close();
    mock = null;
  } catch (e) {
    report.error = String(e && e.stack || e);
    if (host) {
      try { await host.cdp.evaluate('window.__spike.restoreOsClipboard()'); } catch {}
      try { report.errorState = await host.cdp.evaluate('window.__spike ? window.__spike.getState() : ({diag: document.getElementById("diag")?.textContent})'); } catch {}
      await host.close();
    }
    if (mock) await mock.close();
  } finally {
    if (coreStarted) {
      try { report.coreStopped = stopIsolatedCore(run); } catch (e) { report.coreStopError = String(e); }
    }
  }
  report.runDir = run.runDir;
  return report;
}

function virtualGroupRect(state, gridOrigin, cell) {
  const box = state && state.virtualPlaceholderState && Array.isArray(state.virtualPlaceholderState.boxes)
    ? state.virtualPlaceholderState.boxes[0] : null;
  if (!box) return null;
  const cw = cell[0], ch = cell[1];
  return { x: gridOrigin.x + box.originCol * cw, y: gridOrigin.y + box.originRow * ch, width: Math.max(cw, box.cols * cw), height: Math.max(ch, box.rows * ch) };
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
      requests.push({ path: req.url, hasImage: body.includes('image_url') || body.includes('data:image/'), bytes: body.length });
      const reply = 'I can see the pasted screenshot through OSC 5522.';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-spike', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: 'mock-vision',
        choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 },
      }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ baseUrl: `http://127.0.0.1:${port}/v1`, requests, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}
