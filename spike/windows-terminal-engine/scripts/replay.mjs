// Offline fixture replay + live surface/reattach checks for both adapters.
// Usage: node runner.mjs replay [--engines=xterm,ghostty]
import fs from 'node:fs';
import { join } from 'node:path';
import {
  prepareRun, startIsolatedCore, stopIsolatedCore, launchHost, sleep,
  decodePng, countPixels, isFixtureImagePixel, isStrongRed, isStrongGreen,
  fixturesDir, resolveOmpPath,
} from './lib-run.mjs';

export async function runReplay({ engines = ['xterm', 'ghostty'], outDir }) {
  const results = {};
  for (const engine of engines) {
    results[engine] = await runEngine(engine, outDir);
  }
  return results;
}

async function runEngine(engine, outDir) {
  const run = prepareRun();
  const screensDir = run.runDir; // screenshots kept in the run dir
  let coreStarted = false;
  let host = null;
  const report = { engine, runId: run.runId, fixtures: {}, live: {}, checks: {} };
  try {
    const iso = await startIsolatedCore(run);
    coreStarted = true;
    report.isolation = { coreId: iso.manifest.coreId, socketPath: iso.manifest.socketPath, stateDir: iso.manifest.stateDir, appHome: iso.manifest.appHome };
    report.versions = iso.versions;

    // ---- Offline fixture replay ----
    host = await launchHost(run, { engine, mode: 'fixture' });
    const cdp = host.cdp;
    const info = await cdp.evaluate('window.__spike.info');
    report.info = info;
    const dpr = await cdp.evaluate('window.devicePixelRatio');

    async function fixture(name, opts = {}) {
      if (opts.recreate !== false) await cdp.evaluate('window.__spike.recreate()');
      const wr = await cdp.evaluate(`window.__spike.writeFixture(${JSON.stringify(name)})`);
      await sleep(opts.settleMs ?? 250);
      const state = await cdp.evaluate(`window.__spike.getState()`);
      const pngBuf = await cdp.screenshot(join(screensDir, `fixture-${engine}-${name}.png`));
      const png = decodePng(pngBuf);
      const rect = state.gridOrigin;
      const imagePixels = countPixels(png, rect, isFixtureImagePixel, dpr);
      const redPixels = countPixels(png, rect, isStrongRed, dpr);
      const greenPixels = countPixels(png, rect, isStrongGreen, dpr);
      return { write: wr, state, pixels: { image: imagePixels.count, red: redPixels.count, green: greenPixels.count, samples: imagePixels.samples }, screenshot: `fixture-${engine}-${name}.png` };
    }

    // 1. ordinary kitty placement
    {
      const r = await fixture('ordinary-kitty');
      report.fixtures['ordinary-kitty'] = summarize(r, {
        imageVisible: r.pixels.image > 150,
        textBefore: r.state.joinedText.includes('TEXT-BEFORE'),
        cursorText: r.state.joinedText.includes('CURSOR-HERE'),
        cursorPos: r.state.cursor && r.state.cursor.y === 11 && r.state.cursor.x === 14,
      }, r.state.cursor);
    }
    // 3. deletion (before and after)
    {
      await cdp.evaluate('window.__spike.recreate()');
      const before = await fixture('delete-before', { recreate: false });
      const after = await fixture('delete-after', { recreate: false });
      report.fixtures['delete-before'] = summarize(before, { imageVisible: before.pixels.image > 150 }, before.state.cursor);
      report.fixtures['delete-after'] = summarize(after, {
        imageRemoved: after.pixels.image < 40,
        textKept: after.state.joinedText.includes('BEFORE-END'),
        textNew: after.state.joinedText.includes('AFTER-DELETE'),
      }, after.state.cursor);
    }
    // 2. Unicode placeholder U=1: pixels must land in the placeholder cell box (row 3..5, col 4..9),
    // not where the cursor happened to be when the virtual placement was sent (row 16, col 60).
    {
      const r = await fixture('placeholder-u1');
      const png = decodePng(fs.readFileSync(join(screensDir, `fixture-${engine}-placeholder-u1.png`)));
      const g = r.state.gridOrigin;
      const cw = r.state.cell[0], ch = r.state.cell[1];
      const box = { x: g.x + 3 * cw, y: g.y + 2 * ch, width: 6 * cw, height: 3 * ch };
      const boxPixels = countPixels(png, box, isFixtureImagePixel, dpr);
      const farBox = { x: g.x, y: g.y, width: g.width, height: g.height };
      const totalPixels = countPixels(png, farBox, isFixtureImagePixel, dpr);
      report.fixtures['placeholder-u1'] = summarize(r, {
        placeholderTextPresent: r.state.joinedText.includes('\u{10EEEE}') || r.state.placeholderGlyphCount > 0,
        imageInPlaceholderCells: boxPixels.count > 150,
        noImageAtVirtualPlacementCursor: totalPixels.count - boxPixels.count < 80,
        textAfter: r.state.joinedText.includes('TEXT-AFTER-PLACEHOLDER'),
      }, r.state.cursor, {
        placeholderBoxPixels: boxPixels.count,
        totalImagePixels: totalPixels.count,
        outsidePlaceholderBoxPixels: totalPixels.count - boxPixels.count,
        placeholderBox: box,
        graphics: r.state.graphics,
        placeholderGlyphCount: r.state.placeholderGlyphCount,
        imageElementCount: r.state.imageElementCount,
        domCanvasCount: r.state.domCanvasCount,
      });
    }
    // 4. text/cursor positioning
    {
      const r = await fixture('text-cursor');
      report.fixtures['text-cursor'] = summarize(r, {
        redText: r.pixels.red > 20,
        greenText: r.pixels.green > 20,
        colorsText: r.state.joinedText.includes('RED') && r.state.joinedText.includes('GREEN'),
        unicodeText: r.state.joinedText.includes('末尾'),
        lastLine: r.state.joinedText.includes('LAST-LINE'),
        cursorPos: r.state.cursor && r.state.cursor.y === 8 && r.state.cursor.x === 9,
      }, r.state.cursor);
    }
    // 5. terminal replies routing (automatic vs human input)
    {
      await cdp.evaluate('window.__spike.recreate()');
      await cdp.evaluate('window.__spike.writeFixture("replies")');
      await sleep(200);
      const beforeState = await cdp.evaluate('window.__spike.getState()');
      // Real user key through the adapter UI path.
      await cdp.evaluate('window.__spike.focusTerminal()');
      await cdp.key('a', 'KeyA', 65);
      await sleep(150);
      const afterState = await cdp.evaluate('window.__spike.getState()');
      const replyLogs = (afterState.logs || []).filter((l) => l.event === 'fixture-reply');
      report.fixtures.replies = {
        replies: replyLogs.length,
        replyBytes: replyLogs.map((l) => l.bytes),
        replyHex: replyLogs.map((l) => l.hex),
        humanBefore: beforeState.stats.humanEvents,
        humanAfter: afterState.stats.humanEvents,
        lastHuman: afterState.stats.lastHuman,
        hooked: beforeState.hooked ?? null,
        pass: {
          automaticRepliesSeen: replyLogs.length > 0 && beforeState.stats.humanEvents === 0,
          humanKeySeparate: afterState.stats.humanEvents > beforeState.stats.humanEvents && afterState.stats.lastHuman.length > 0,
        },
      };
    }

    // ---- Selection/copy, IME composition, mouse tracking and OSC 52 checks ----
    {
      await cdp.evaluate('window.__spike.recreate()');
      await cdp.evaluate('window.__spike.writeFixture("text-cursor")');
      await sleep(200);
      const selState = await cdp.evaluate('window.__spike.getState()');
      const g = selState.gridOrigin, cell = selState.cell;
      const x0 = g.x + 2, y0 = g.y + cell[1] * 0.5;
      const x1 = g.x + Math.min(g.width - 2, cell[0] * 12), y1 = y0;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: (x0 + x1) / 2, y: y0, button: 'left', buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, button: 'left', buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', clickCount: 1 });
      await sleep(200);
      const selected = await cdp.evaluate('window.__spike.getSelectedText()');
      // Ctrl+Shift+C through the shared copy path writes host + OS clipboard (OS saved/restored).
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'C', code: 'KeyC', windowsVirtualKeyCode: 67, nativeVirtualKeyCode: 67, modifiers: 10 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'C', code: 'KeyC', windowsVirtualKeyCode: 67, nativeVirtualKeyCode: 67, modifiers: 10 });
      await sleep(300);
      const afterCopy = await cdp.evaluate('window.__spike.getState()');
      report.selectionClipboard = {
        selectedText: selected,
        selectedLength: selected ? selected.length : 0,
        clipboardTextLength: afterCopy.clipboard?.textLength ?? null,
        osClipboardLogs: (afterCopy.logs || []).filter((l) => l.event === 'os-clipboard-text').length,
        pass: !!selected && selected.length > 0 && (afterCopy.clipboard?.textLength ?? 0) === selected.length,
      };
      await cdp.evaluate('window.__spike.restoreOsClipboard()').catch(() => {});

      // Mouse tracking (button-event + SGR): press, drag, release, wheel.
      await cdp.evaluate('window.__spike.recreate()');
      await cdp.evaluate('window.__spike.writeFixture("mouse-enable")');
      await sleep(200);
      await cdp.evaluate('window.__spike.focusTerminal()');
      const beforeMouse = await cdp.evaluate('window.__spike.getState()');
      const mx = g.x + g.width / 2, my = g.y + g.height / 2;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: my });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mx, y: my, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx + 40, y: my + 20, button: 'left', buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mx + 40, y: my + 20, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: mx, y: my, deltaX: 0, deltaY: -120 });
      await sleep(250);
      const afterMouse = await cdp.evaluate('window.__spike.getState()');
      const mouseDelta = afterMouse.stats.humanEvents - beforeMouse.stats.humanEvents;
      report.mouse = {
        humanEventsDelta: mouseDelta,
        lastHuman: afterMouse.stats.lastHuman,
        mouseTracking: afterMouse.mouseTracking ?? null,
        mouseEncoding: afterMouse.mouseEncoding ?? null,
        pass: mouseDelta >= 2,
      };

      // Windows IME composition through CDP into the focused terminal surface.
      await cdp.evaluate('window.__spike.recreate()');
      await cdp.evaluate('window.__spike.focusTerminal()');
      await sleep(150);
      const beforeIme = await cdp.evaluate('window.__spike.getState()');
      let imeError = null;
      try {
        await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
        await cdp.send('Input.imeSetComposition', { text: '你好', selectionStart: 2, selectionEnd: 2 });
        await cdp.send('Input.insertText', { text: '你好' });
      } catch (e) { imeError = String(e); }
      await sleep(300);
      const afterIme = await cdp.evaluate('window.__spike.getState()');
      report.ime = {
        error: imeError,
        humanEventsDelta: afterIme.stats.humanEvents - beforeIme.stats.humanEvents,
        humanBytesDelta: afterIme.stats.humanBytes - beforeIme.stats.humanBytes,
        lastHuman: afterIme.stats.lastHuman,
        pass: afterIme.stats.humanBytes > beforeIme.stats.humanBytes,
      };
    }

    await host.close();
    host = null;

    // ---- DPI check: 1.5x forced scale must map CSS grid rectangles to physical pixels ----
    {
      host = await launchHost(run, { engine, mode: 'fixture', scale: 1.5 });
      const cdp3 = host.cdp;
      const dpr3 = await cdp3.evaluate('window.devicePixelRatio');
      await cdp3.evaluate('window.__spike.recreate()');
      await cdp3.evaluate('window.__spike.writeFixture("text-cursor")');
      await sleep(250);
      const st3 = await cdp3.evaluate('window.__spike.getState()');
      const png3 = decodePng(await cdp3.screenshot(join(screensDir, `dpi-${engine}-text.png`)));
      const red3 = countPixels(png3, st3.gridOrigin, isStrongRed, dpr3);
      const green3 = countPixels(png3, st3.gridOrigin, isStrongGreen, dpr3);
      report.dpi = {
        devicePixelRatio: dpr3,
        screenshot: { width: png3.width, height: png3.height },
        cell: st3.cell,
        grid: { cols: st3.cols, rows: st3.rows },
        redPixels: red3.count,
        greenPixels: green3.count,
        text: st3.joinedText.includes('LAST-LINE'),
        pass: dpr3 === 1.5 && red3.count > 20 && green3.count > 20 && st3.joinedText.includes('LAST-LINE'),
      };
      await host.close();
      host = null;
    }

    // ---- Live core terminal: real attach, surface move/resize, fresh reattach ----
    host = await launchHost(run, { engine, mode: 'custom' });
    const cdp2 = host.cdp;
    const dpr2 = await cdp2.evaluate('window.devicePixelRatio');
    const nodePath = process.execPath;
    const fixturePath = join(fixturesDir, 'text-cursor.bin');
    const osc52FixturePath = join(fixturesDir, 'osc52.bin');
    const script = `process.stdout.write(require('fs').readFileSync(${JSON.stringify(fixturePath)})); setTimeout(()=>{process.stdout.write(require('fs').readFileSync(${JSON.stringify(osc52FixturePath)}));}, 300); setInterval(()=>{}, 60000);`;
    const attached = await cdp2.evaluate(`window.__spike.startCustomTerminal(${JSON.stringify([nodePath, '-e', script])}, ${JSON.stringify(run.workDir)})`);
    await sleep(600);
    const liveState1 = await cdp2.evaluate('window.__spike.getState()');
    const png1 = decodePng(await cdp2.screenshot(join(screensDir, `live-${engine}-1.png`)));
    const textVisible = liveState1.joinedText.includes('LAST-LINE');
    const liveCols1 = liveState1.cols, liveRows1 = liveState1.rows;
    // Resize live surface: adapter instance must stay the same.
    const resized = await cdp2.evaluate('window.__spike.resize(720, 420)');
    await sleep(300);
    const liveState2 = await cdp2.evaluate('window.__spike.getState()');
    // Move live surface to container B.
    const moved = await cdp2.evaluate('window.__spike.moveSurface("b")');
    await sleep(300);
    const liveState3 = await cdp2.evaluate('window.__spike.getState()');
    const png3 = decodePng(await cdp2.screenshot(join(screensDir, `live-${engine}-moved.png`)));
    // Fresh reattach to the same core terminal: new emulator receives first paint.
    const reattach = await cdp2.evaluate('window.__spike.freshReattach()');
    await sleep(500);
    const liveState4 = await cdp2.evaluate('window.__spike.getState()');
    const png4 = decodePng(await cdp2.screenshot(join(screensDir, `live-${engine}-reattach.png`)));
    const oscState = await cdp2.evaluate('window.__spike.getState()');
    const oscLogs = (oscState.logs || []).filter((l) => l.event === 'osc52-write');
    report.osc52 = {
      logs: oscLogs,
      clipboardTextLength: oscState.clipboard?.textLength ?? null,
      pass: oscLogs.length > 0 && oscLogs[oscLogs.length - 1].textLength === 13 && oscState.clipboard?.textLength === 13,
    };
    const liveLogs = liveState4.logs || [];
    report.live = {
      attach: attached,
      realTerminalAddress: attached && attached.address,
      identity: attached && attached.identity,
      automaticInput: attached && attached.automaticInput,
      textVisible,
      cols: { before: [liveCols1, liveRows1], afterResize: [liveState2.cols, liveState2.rows], afterMove: [liveState3.cols, liveState3.rows], afterReattach: [liveState4.cols, liveState4.rows] },
      sameEmulatorOnResize: liveState2.instanceId === liveState1.instanceId,
      sameEmulatorOnMove: moved.sameInstance === true && liveState3.instanceId === liveState1.instanceId,
      movedSlot: moved.slot,
      freshReattach: {
        result: reattach,
        newEmulator: reattach && reattach.ok && reattach.sameInstance === false,
        textAfterReattach: liveState4.joinedText.includes('LAST-LINE'),
        textPixelsAfterReattach: countPixels(png4, liveState4.gridOrigin, (r, g, b) => r > 180 && g < 110 && b < 150, dpr2).count,
      },
      coreEvents: liveLogs.filter((l) => ['terminal-run', 'terminal-attach', 'reply', 'core-hello', 'stream-close'].includes(l.event)),
      nested: {
        reattachCalls: liveLogs.filter((l) => l.event === 'terminal-attach').length,
      },
    };
    await host.close();
    host = null;
    report.checks.live = {
      attachedRealCoreTerminal: !!attached && !!attached.address,
      coreIdentityGhostty: typeof attached?.identity === 'string' && attached.identity.includes('ghostty'),
      textRendered: textVisible,
      surfaceMovedWithoutRecreate: moved.sameInstance === true && liveState2.instanceId === liveState1.instanceId && liveState3.instanceId === liveState1.instanceId,
      freshReattachNewEmulator: reattach && reattach.ok && reattach.sameInstance === false,
      freshReattachFirstPaintText: liveState4.joinedText.includes('LAST-LINE'),
    };
    report.unverified = {
      imeComposition: 'not exercised by this spike',
      selectionCopy: 'not exercised; host handles paste/clipboard image input only',
      sshRemote: 'no disposable SSH target available; remote acceptance unverified',
    };
  } catch (e) {
    report.error = String(e && e.stack || e);
    if (host) {
      try {
        const st = await host.cdp.evaluate('window.__spike ? window.__spike.getState() : ({diag: document.getElementById("diag")?.textContent})');
        report.errorState = st;
      } catch {}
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

function summarize(r, pass, cursor, extra = {}) {
  return {
    pass,
    allPass: Object.values(pass).every(Boolean),
    cursor,
    pixels: r.pixels,
    screenshot: r.screenshot,
    grid: { cols: r.state.cols, rows: r.state.rows, cell: r.state.cell, origin: r.state.gridOrigin },
    stats: { replyEvents: r.state.stats.replyEvents, humanEvents: r.state.stats.humanEvents },
    ...extra,
  };
}
