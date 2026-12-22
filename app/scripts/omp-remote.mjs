// Remote (test-remote) stock OMP image workflow through an isolated remote herdr-core.
// Uses a disposable remote temp directory + remote mock provider + isolated HC_SESSION.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  prepareRun,
  resultsDir,
  startIsolatedCore, testSshTarget,
  stopIsolatedCore,
  launchApp,
  sleep,
  decodePng,
  countPixels,
  isScreenshotPixel,
  fixturesDir,
  writeReport,
} from './lib-run.mjs';

const SSH_TARGET = testSshTarget();

function ssh(command, input) {
  const res = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', SSH_TARGET, command], {
    encoding: 'utf8',
    timeout: 30000,
    input,
    windowsHide: true,
  });
  if (res.status !== 0) throw new Error(`ssh failed (${res.status}): ${(res.stderr || res.stdout || '').slice(0, 1200)}`);
  return (res.stdout || '').trim();
}

function sshScript(script, input) {
  const b64 = Buffer.from(script, 'utf8').toString('base64');
  return ssh(`echo ${b64} | base64 -d | bash -l`, input);
}

const MOCK_JS = `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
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
    fs.appendFileSync(path.join(dir, 'mock-requests.jsonl'), JSON.stringify({ path: req.url, hasImage, bytes: body.length, stream: !!(parsed && parsed.stream) }) + '\\n');
    const reply = 'I can see the pasted remote screenshot. It has strong color blocks.';
    if (parsed && parsed.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const base = { id: 'chatcmpl-plug', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-vision' };
      res.write('data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }] }) + '\\n\\n');
      res.write('data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 } }) + '\\n\\n');
      res.write('data: [DONE]\\n\\n');
      res.end();
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'chatcmpl-plug', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: 'mock-vision', choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 } }));
    }
  });
});
server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  fs.writeFileSync(path.join(dir, 'port'), String(port));
});
`;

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

export async function runRemoteOmp() {
  const run = prepareRun({ prefix: 'plug-omp-remote' });
  const suffix = run.runId.slice(-8);
  const remoteSession = `plug-rem-${suffix}`;
  const remoteDir = `/tmp/plug-omp-${suffix}`;
  const report = {
    kind: 'remote-omp',
    runId: run.runId,
    remoteSession,
    remoteDir,
    checks: {},
    layers: {},
    artifacts: {},
  };
  let iso = null;
  let host = null;
  let clipboardSaved = false;
  try {
    iso = await startIsolatedCore(run);
    report.isolation = {
      coreId: iso.manifest.coreId,
      socketPath: iso.manifest.socketPath,
      stateDir: iso.manifest.stateDir,
      appHome: iso.manifest.appHome,
      remoteSession,
      remoteDir,
      ownerRemoteDefaultTouched: false,
    };
    report.versions = { hc: iso.versions.hc, electron: iso.versions.electron, ghostty: iso.versions.adapters.ghostty };

    // Disposable remote workspace, isolated OMP home, and mock provider.
    const mockB64 = Buffer.from(MOCK_JS, 'utf8').toString('base64');
    const models = [
      'providers:',
      '  plug-mock:',
      '    baseUrl: http://127.0.0.1:PORT/v1',
      '    apiKey: plug-remote-test-key',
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
    ].join('\n');
    const ompConfig = [
      'setupVersion: 3',
      'startup:',
      '  setupWizard: false',
      '  checkUpdate: false',
      'advisor:',
      '  enabled: false',
      'modelRoles:',
      '  default: plug-mock/mock-vision',
      '',
    ].join('\n');
    const modelsB64 = Buffer.from(models, 'utf8').toString('base64');
    const configB64 = Buffer.from(ompConfig, 'utf8').toString('base64');
    sshScript(
      `mkdir -p ${remoteDir}/agent ${remoteDir}/work
printf '%s' '${mockB64}' | base64 -d > ${remoteDir}/mock.mjs
printf '%s' '${modelsB64}' | base64 -d > ${remoteDir}/agent/models.yml
printf '%s' '${configB64}' | base64 -d > ${remoteDir}/agent/config.yml
cd ${remoteDir}
rm -f port mock-requests.jsonl mock.log
nohup node mock.mjs ${remoteDir} >mock.log 2>&1 </dev/null &
echo $! > mock.pid
sleep 0.6
cat mock.log 2>/dev/null || true`,
    );
    let port = '';
    const portDeadline = Date.now() + 15000;
    while (Date.now() < portDeadline) {
      try {
        port = sshScript(`cat ${remoteDir}/port 2>/dev/null || true`);
        if (port) break;
      } catch {}
      await sleep(250);
    }
    if (!port) throw new Error('remote mock provider did not start');
    sshScript(`sed -i "s/PORT/${port}/" ${remoteDir}/agent/models.yml`);
    report.remote = { mockPort: port };

    const imagePath = join(run.runDir, 'generated-screenshot.png');
    fs.copyFileSync(join(fixturesDir, 'generated-screenshot.png'), imagePath);
    const pngBase64 = fs.readFileSync(imagePath).toString('base64');

    host = await launchApp(run, { testMode: true });
    const cdp = host.cdp;
    const dpr = await cdp.evaluate('window.devicePixelRatio');
    await cdp.evaluate('window.plugTest.saveClipboard()');
    clipboardSaved = true;

    const add = await cdp.evaluate(
      `window.plug.action('machine.add', { name: 'test-remote', target: ${JSON.stringify(SSH_TARGET)}, session: ${JSON.stringify(remoteSession)} })`,
    );
    report.machine = { name: add?.name, target: add?.target, host: add?.host, version: add?.version, session: add?.session };
    await cdp.waitFor(`window.__plug.getState().world.machines.some(m => m.name === 'test-remote' && m.state === 'connected')`, {
      timeoutMs: 30000,
    });
    report.checks.machineConnected = true;

    // The owner's installed remote omp is 19.3.0, which shows only a camera chip in the
    // sent transcript. Download the latest stock Linux OMP into our disposable remote temp
    // dir (never touching the installed OMP executable) to verify the full transcript image path.
    report.ompVersion = sshScript(
      `cd ${remoteDir}\nif [ ! -x omp ]; then curl -sSL --max-time 180 -o omp https://github.com/can1357/oh-my-pi/releases/download/v19.7.0/omp-linux-x64 && chmod +x omp; fi\n./omp --version | head -1`,
    );
    const argv = [
      `${remoteDir}/omp`,
      '--no-session',
      '--no-extensions',
      '--no-skills',
      '--offline',
      '--model',
      'plug-mock/mock-vision',
    ];
    const env = {
      PI_CODING_AGENT_DIR: `${remoteDir}/agent`,
      PI_CONFIG_DIR: '.omp',
      OMP_AUTO_UPDATE: '0',
      OMP_DISABLE_AUTO_UPDATE: '1',
      OMP_SKIP_SETUP: '1',
    };
    const created = await cdp.evaluate(
      `window.plug.action('space.new', { name: 'OMP Remote', machine: 'test-remote', folder: ${JSON.stringify(remoteDir + '/work')}, argv: ${JSON.stringify(argv)}, env: ${JSON.stringify(env)} })`,
    );
    report.space = { id: created?.spaceId, tabId: created?.tabId, paneId: created?.paneId, terminal: created?.terminal?.address };
    await cdp.waitFor(`Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, {
      timeoutMs: 25000,
    });
    const address = await cdp.evaluate(`Object.keys(window.__plug.terminalStates().surfaces).find(a => a.startsWith('test-remote/'))`);
    report.address = address;
    if (!address) throw new Error('remote terminal surface not found');
    const stateExpr = `window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`;
    const deadline = Date.now() + 40000;
    let startupState = null;
    while (Date.now() < deadline) {
      startupState = await cdp.evaluate(stateExpr);
      const text = startupState?.state?.joinedText || '';
      if (text.length > 30 && (text.toLowerCase().includes('mock') || text.toLowerCase().includes('omp') || Date.now() > deadline - 15000)) break;
      await sleep(300);
    }
    await sleep(1500);
    startupState = await cdp.evaluate(stateExpr);
    report.layers.capabilityDetection = {
      text: startupState?.state?.joinedText?.slice(0, 900),
      cols: startupState?.state?.cols,
      rows: startupState?.state?.rows,
      instanceId: startupState?.instanceId,
      attached: startupState?.attached,
      focusActive: startupState?.state?.activeElementInside,
    };
    await cdp.screenshot(join(run.runDir, 'omp-remote-startup.png'));
    fs.copyFileSync(join(run.runDir, 'omp-remote-startup.png'), join(resultsDir, 'omp-remote-startup.png'));

    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await sleep(300);
    await cdp.evaluate(`window.plugTest.setClipboardImagePng(${JSON.stringify(pngBase64)})`);
    const clip = await cdp.evaluate('window.plugTest.readClipboard()');
    report.layers.clipboard = { hasImage: clip.hasImage, hasText: clip.hasText };

    await pressChord(cdp, 'v', 'KeyV', 86, 2);
    await sleep(4200);
    const afterPaste = await cdp.evaluate(stateExpr);
    const grid = afterPaste.state.gridOrigin;
    const cell = afterPaste.state.cell;
    const startupPng = decodePng(fs.readFileSync(join(run.runDir, 'omp-remote-startup.png')));
    const composerBuf = await cdp.screenshot(join(run.runDir, 'omp-remote-composer.png'));
    const composerPng = decodePng(composerBuf);
    fs.copyFileSync(join(run.runDir, 'omp-remote-composer.png'), join(resultsDir, 'omp-remote-composer.png'));
    const beforePastePixels = countPixels(startupPng, grid, isScreenshotPixel, dpr);
    const composerAll = countPixels(composerPng, grid, isScreenshotPixel, dpr);
    const composerVirtual = virtualGroupRect(afterPaste.state, grid, cell);
    const composerBox = composerVirtual ? countPixels(composerPng, composerVirtual, isScreenshotPixel, dpr) : null;
    report.layers.rendering = {
      beforePasteImagePixels: beforePastePixels,
      composerImagePixelsAll: composerAll,
      composerVirtualBox: composerVirtual,
      composerVirtualBoxPixels: composerBox,
      composerText: afterPaste.state.joinedText.slice(-1400),
      placeholderState: afterPaste.state.virtualPlaceholderState,
      graphics: afterPaste.state.graphics,
    };
    report.checks.pasteThumbnailVisible = composerBox ? composerBox > 150 : composerAll - beforePastePixels > 150;

    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await cdp.key('Enter', 'Enter', 13);
    await sleep(3500);
    const afterSend = await cdp.evaluate(stateExpr);
    const transcriptBuf = await cdp.screenshot(join(run.runDir, 'omp-remote-transcript.png'));
    const transcriptPng = decodePng(transcriptBuf);
    fs.copyFileSync(join(run.runDir, 'omp-remote-transcript.png'), join(resultsDir, 'omp-remote-transcript.png'));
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
    let requests = [];
    try {
      const raw = sshScript(`cat ${remoteDir}/mock-requests.jsonl 2>/dev/null || true`);
      requests = raw
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    } catch {}
    report.layers.rendering.mockRequests = requests;
    report.layers.rendering.modelSawImage = requests.some((r) => r.hasImage);
    report.checks.modelSawImage = report.layers.rendering.modelSawImage;
    report.checks.transcriptImageVisible = transcriptBox ? transcriptBox > 150 : transcriptTop > 150 || transcriptAll > composerAll + 100;

    // Scroll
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

    // Live resize/move via zoom + split, preserving emulator instance.
    const beforeMove = await cdp.evaluate(stateExpr);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.zoom')`);
    await sleep(900);
    const afterZoom = await cdp.evaluate(stateExpr);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.zoom')`);
    await sleep(700);
    const afterUnzoom = await cdp.evaluate(stateExpr);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right')`);
    await sleep(3200);
    const afterSplit = await cdp.evaluate(stateExpr);
    await cdp.screenshot(join(run.runDir, 'omp-remote-split.png'));
    fs.copyFileSync(join(run.runDir, 'omp-remote-split.png'), join(resultsDir, 'omp-remote-split.png'));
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

    // Fresh reattach independent of move.
    await cdp.evaluate(`window.__plug.kernel.focusTerminalAddress(${JSON.stringify(address)})`);
    await sleep(500);
    await cdp.evaluate(`window.__plug.dispatchAction('terminal.reattach')`);
    await sleep(3400);
    const afterReattach = await cdp.evaluate(stateExpr);
    const reattachBuf = await cdp.screenshot(join(run.runDir, 'omp-remote-reattach.png'));
    const reattachPng = decodePng(reattachBuf);
    fs.copyFileSync(join(run.runDir, 'omp-remote-reattach.png'), join(resultsDir, 'omp-remote-reattach.png'));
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
      if (host) {
        report.errorState = await host.cdp.evaluate('(() => { const s = window.__plug.getState(); return { world: s.world.machines, logs: s.logs.slice(-20), terminals: window.__plug.terminalStates() }; })()');
      }
    } catch {}
  } finally {
    if (host) {
      try {
        if (clipboardSaved) await host.cdp.evaluate('window.plugTest.restoreClipboard()');
      } catch {}
      await host.close();
    }
    if (iso) {
      try {
        report.coreStopped = stopIsolatedCore(run);
      } catch (e) {
        report.coreStopError = String(e);
      }
    }
    try {
      report.remoteStopped = sshScript(`HC_SESSION=${remoteSession} hc server stop 2>/dev/null || true`);
    } catch (e) {
      report.remoteStopError = String(e);
    }
    try {
      sshScript(`if [ -f ${remoteDir}/mock.pid ]; then kill $(cat ${remoteDir}/mock.pid) 2>/dev/null || true; fi; rm -rf ${remoteDir}`);
    } catch (e) {
      report.remoteCleanupError = String(e);
    }
  }
  report.runDir = run.runDir;
  report.pass = Object.values(report.checks).length > 0 && Object.values(report.checks).every(Boolean);
  const file = writeReport('omp-remote.json', report);
  report.reportFile = file;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runRemoteOmp()
    .then((r) => {
      console.log(JSON.stringify({ pass: r.pass, checks: r.checks, error: r.error, reportFile: r.reportFile, layers: r.layers?.clipboard, liveSurface: r.layers?.liveSurface, reattach: r.reattach, remoteStopped: r.remoteStopped }, null, 2));
      if (!r.pass) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
