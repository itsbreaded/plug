// Repeated vertical window resizing stress test against a disposable Electron/core run.
// Covers history reading, live-follow output, wrapped lines and synchronized full-screen TUI
// output. Every check uses real parent-window resizes in a fresh isolated app home.
import {
  appDir,
  launchApp,
  prepareRun,
  resultsDir,
  sleep,
  startIsolatedCore,
  stopIsolatedCore,
} from './lib-run.mjs';
import { join } from 'node:path';
import http from 'node:http';
import { replyCodex } from './lib-model-response.mjs';
import fs from 'node:fs';

const checks = {};
const evidence = {};
function check(name, pass, detail) {
  checks[name] = pass ? true : { pass: false, detail: detail ?? null };
  if (!pass) console.error('FAIL', name, JSON.stringify(detail ?? null));
}

const HISTORY_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
let text = '';
for (let i = 0; i < 1400; i += 1) {
  if (i % 40 === 20) text += 'WRAP ' + String(i).padStart(4, '0') + ' ' + 'x'.repeat(260) + '\r\n';
  else text += 'LINE ' + String(i).padStart(4, '0') + '\r\n';
}
out(text + 'LINE_END\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
let count = 0;
process.stdin.on('data', (bytes) => {
  for (const byte of bytes) {
    if (byte === 0x72) {
      for (let i = 0; i < 8; i += 1) out('MORE ' + String(count++) + '\r\n');
      out('MORE_END\r\n');
    }
    // Hold a Codex-style history rebuild open across a real window resize.
    if (byte === 0x63) out('\x1b[?2026h\x1b[r\x1b[0m\x1b[H\x1b[2J\x1b[3J\x1b[H');
    if (byte === 0x64) out(text.slice(text.indexOf('LINE 0301')) + 'LINE_END\r\n\x1b[?2026l');
    if (byte === 101 || byte === 102) {
      // Simulate an application inserting newlines at its new width.
      const body = byte === 101 ? 'one two\r\nthree\r\nfour\r\nfive' : 'one two three four five';
      let reply = '\x1b[?2026h\x1b[H\x1b[2J\x1b[3J';
      for (let i = 0; i < 250; i++) reply += 'LINE ' + i + '\r\n' + body + '\r\n\r\n';
      out(reply + 'END ' + byte + '\r\n\x1b[?2026l');
    }
  }
});
`;

const TUI_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
out('\x1b[?1049h\x1b[?25l');
let frame = 0;
let width = 78;
const draw = () => {
  frame += 1;
  const lines = [];
  lines.push('TUI_HEADER');
  lines.push('TUI_FRAME ' + String(frame).padStart(4, '0'));
  for (let i = 0; i < 22; i += 1) {
    lines.push(('tui row ' + String(i).padStart(2, '0') + ' ').padEnd(width, '.'));
  }
  lines.push('TUI_FOOTER');
  // DEC 2026 synchronized output: the frame must never expose a half-drawn screen.
  out('\x1b[?2026h\x1b[H\x1b[2J' + lines.join('\r\n') + '\x1b[?2026l');
};
draw();
const timer = setInterval(draw, 35);
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', () => {});
process.on('exit', () => clearInterval(timer));
`;

const wait = (ms) => sleep(ms);

async function setupTerminal(cdp, name, argv) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: ${JSON.stringify(`Stress ${name}`)} })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === ${JSON.stringify(`Stress ${name}`)}`, {
    label: `stress space ${name}`,
  });
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(argv)},
    });
    return result.terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, {
    label: `stress terminal ${name} in world`,
  });
  await cdp.evaluate(`window.__plug.dispatchAction('tab.next')`);
  const surface = `window.__plug.terminalStates().surfaces[${addr}]`;
  await cdp.waitFor(`${surface}?.attached`, { timeoutMs: 20000, label: `stress terminal ${name} attached` });
  const wrap = `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  const page = `(() => {
    const w = document.querySelector(${JSON.stringify(`${wrap} .wterm`)});
    const s = ${surface};
    const cell = s.state.cell;
    const wrapEl = document.querySelector(${JSON.stringify(wrap)});
    const box = wrapEl ? wrapEl.getBoundingClientRect() : null;
    const rows = w ? [...w.querySelectorAll('.term-row')].filter((row) => {
      const b = row.getBoundingClientRect();
      return b.height > 0 && b.bottom > box.top + 2 && b.top < box.bottom - 2;
    }) : [];
    const texts = rows.map((row) => row.textContent.trim()).filter(Boolean);
    const max = w ? w.scrollHeight - w.clientHeight : 0;
    return {
      cols: s.state.cols,
      rows: s.state.rows,
      cellH: cell[1],
      clientH: w ? w.clientHeight : 0,
      clientW: w ? w.clientWidth : 0,
      scrollTop: w ? w.scrollTop : 0,
      max,
      gap: max - (w ? w.scrollTop : 0),
      fromBottom: (max - (w ? w.scrollTop : 0)) / cell[1],
      atBottom: max - (w ? w.scrollTop : 0) < 5,
      scrollback: s.state.scrollbackCount,
      visibleCount: texts.length,
      firstOffset: rows[0]?.getBoundingClientRect().top - box.top,
      first: texts[0] || '',
      last: texts[texts.length - 1] || '',
      joined: texts.join('\\n'),
    };
  })()`;
  return { address, addr, surface, wrap, page, ctx };
}

async function snapshot(cdp, term) {
  return cdp.evaluate(term.page);
}

async function setSize(cdp, width, height) {
  const size = await cdp.evaluate(`window.plugTest.setWindowSize(${width}, ${height})`);
  if (!size.ok || size.width !== width || size.height !== height) {
    throw new Error('Window refused ' + width + 'x' + height + ' ' + JSON.stringify(size));
  }
}

async function installFrameProbe(cdp, address) {
  await cdp.evaluate(`(() => {
    window.__resizeStressProbe = {
      address: ${JSON.stringify(address)},
      active: true,
      samples: [],
      mismatches: [],
      observer: null,
    };
    const flush = (force) => {
      const probe = window.__resizeStressProbe;
      if (!probe || !probe.active) return;
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + probe.address + '"]');
      const w = wrap?.querySelector('.wterm');
      if (!wrap || !w) return;
      const surface = window.__plug.terminalStates().surfaces[probe.address];
      const cell = surface?.state?.cell;
      const host = wrap.querySelector('.plug-terminal-host') || wrap;
      const box = host.getBoundingClientRect();
      // RAF precedes ResizeObserver. Sample changed boxes in the observer instead
      // of recording the old grid before the browser has even delivered the resize.
      if (force) probe.observedHeight = box.height;
      if (!force && probe.observedHeight !== box.height) return;
      const expectedRows = cell ? Math.floor((w.clientHeight - parseFloat(getComputedStyle(w).paddingTop) - parseFloat(getComputedStyle(w).paddingBottom)) / cell[1]) : 0;
      const mismatched = !!(cell && surface && surface.state.rows !== expectedRows);
      if (force && mismatched) {
        probe.mismatches.push({
          t: Math.round(performance.now()),
          rows: surface.state.rows,
          expected: expectedRows,
          clientH: w.clientHeight,
        });
      }

      const rows = [...w.querySelectorAll('.term-row')].filter((row) => {
        const b = row.getBoundingClientRect();
        return b.height > 0 && b.bottom > box.top + 2 && b.top < box.bottom - 2;
      });
      const texts = rows.map((row) => row.textContent.trim()).filter(Boolean);
      const max = w.scrollHeight - w.clientHeight;
      const instance = window.__plug.kernel.manager.records.get(probe.address).surface;
      const sample = {
        observed: force,
        anchor: instance.readingFromBottom,
        pinned: instance.wt._pinnedToBottom,
        follow: instance.wt._shouldScrollToBottom,
        lastHeight: instance.lastViewportHeight,
        t: Math.round(performance.now()),
        top: w.scrollTop,
        max,
        gap: max - w.scrollTop,
        clientH: w.clientHeight,
        rows: texts.length,
        first: texts[0] || '',
        last: texts[texts.length - 1] || '',
        head: texts.some((text) => text.startsWith('TUI_HEADER')),
      };
      probe.samples.push(sample);
      if (probe.samples.length > 6000) probe.samples.shift();
    };
    const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + ${JSON.stringify(address)} + '"]');
    const host = wrap?.querySelector('.plug-terminal-host') || wrap;
    if (host) {
      // Registered after the manager's observer on the same host, so it runs after
      // the synchronous fit in the same pre-paint ResizeObserver phase.
      const observer = new ResizeObserver(() => flush(true));
      observer.observe(host);
      window.__resizeStressProbe.observer = observer;
    }
    const tick = () => {
      const probe = window.__resizeStressProbe;
      if (!probe || !probe.active) return;
      flush(false);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })()`);
}

async function stopFrameProbe(cdp) {
  return cdp.evaluate(`(() => {
    const probe = window.__resizeStressProbe;
    if (!probe) return { samples: [], mismatches: [] };
    probe.active = false;
    probe.observer?.disconnect();
    const out = { samples: probe.samples, mismatches: probe.mismatches };
    probe.samples = [];
    probe.mismatches = [];
    return out;
  })()`);
}

const VERTICAL_STEPS = [
  640, 600, 610, 600, 650, 700, 660, 610, 600, 615, 605, 630, 690, 720, 680, 620,
  600, 660, 710, 670, 610, 600, 610, 650, 700, 730, 690, 630, 600, 610, 660, 640,
];

async function runHistoryStress(cdp) {
  const term = await setupTerminal(cdp, 'history', ['node', '-e', HISTORY_FIXTURE]);
  await cdp.waitFor(`(${term.surface}?.state?.joinedText || '').includes('LINE_END')`, {
    timeoutMs: 25000,
    label: 'history fixture output',
  });
  const originalWindow = await cdp.evaluate('[innerWidth, innerHeight]');
  await setSize(cdp, 1040, 700);
  await wait(350);

  // Put the terminal into wrapped history, then verify repeated vertical cycles keep the
  // same top content and intra-row offset, including when the visible row count changes.
  const target = await cdp.evaluate(`(async () => {
    const w = document.querySelector(${JSON.stringify(`${term.wrap} .wterm`)});
    w.scrollTop = (w.scrollHeight - w.clientHeight) * 0.42;
    // The replay boundary varies. Choose a numbered line rather than
    // accidentally starting on a continuation of a WRAP row.
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    const top = w.getBoundingClientRect().top;
    const line = [...w.querySelectorAll('.term-row')].find(row =>
      row.textContent.startsWith('LINE ') && row.getBoundingClientRect().top >= top);
    if (line) w.scrollTop += line.getBoundingClientRect().top - top + 3;
    return w.scrollTop;
  })()`);
  await wait(250);
  const baseline = await snapshot(cdp, term);
  check(
    'historyBaseline',
    !baseline.atBottom && baseline.fromBottom > 50 && baseline.visibleCount > 5 && baseline.first.startsWith('LINE'),
    { target, baseline: { ...baseline, joined: undefined } },
  );

  await cdp.evaluate(`(() => {
    const surface = window.__plug.kernel.manager.records.get(${term.addr}).surface;
    const render = surface.renderVirtualPlaceholders.bind(surface);
    window.__kittyScans = 0;
    surface.renderVirtualPlaceholders = () => { window.__kittyScans++; render(); };
  })()`);
  await installFrameProbe(cdp, term.address);
  const keepsTop = (sample) => sample.first === baseline.first &&
    Math.abs(sample.firstOffset - baseline.firstOffset) <= 1;
  const drift = [];
  const cycleFailures = [];
  const rounds = 6;
  for (let round = 0; round < rounds; round += 1) {
    if (round % 2 === 0) {
      // Include consecutive changes smaller than a single cell.
      for (let i = 0; i < 18; i += 1) {
        const h = i === 17 ? 600 : VERTICAL_STEPS[(round * 7 + i) % VERTICAL_STEPS.length];
        await setSize(cdp, 1040, h);
        await wait([18, 24, 30, 22, 28][i % 5]);
      }
      await wait(220);
      const burst = await snapshot(cdp, term);
      if (!keepsTop(burst)) {
        drift.push({
          round,
          kind: 'burst',
          fromBottom: burst.fromBottom,
          base: baseline.fromBottom,
          top: burst.scrollTop,
        });
      }
      await setSize(cdp, 1040, 700);
      await wait(140);
    } else {
      // Discrete settled resizes: every single step must keep the exact top content
      // anchor, with no gradual accumulation across extended sizing.
      for (let i = 0; i < 16; i += 1) {
        const h = VERTICAL_STEPS[(round * 7 + i) % VERTICAL_STEPS.length];
        await setSize(cdp, 1040, h);
        await wait(130);
        const sample = await snapshot(cdp, term);
        if (!keepsTop(sample)) {
          drift.push({
            round,
            i,
            h,
            fromBottom: sample.fromBottom,
            base: baseline.fromBottom,
            top: sample.scrollTop,
          });
        }
      }
      await setSize(cdp, 1040, 700);
      await wait(140);
    }
    const settled = await snapshot(cdp, term);
    if (
      Math.abs(settled.fromBottom - baseline.fromBottom) > 0.05 ||
      Math.abs(settled.scrollTop - baseline.scrollTop) > 1 ||
      Math.abs(settled.gap - baseline.gap) > 1
    ) {
      cycleFailures.push({
        round,
        settled: {
          fromBottom: settled.fromBottom,
          scrollTop: settled.scrollTop,
          gap: settled.gap,
        },
        baseline: {
          fromBottom: baseline.fromBottom,
          scrollTop: baseline.scrollTop,
          gap: baseline.gap,
        },
      });
    }
  }
  // At the original terminal dimensions the exact top line returns with the frozen anchor.
  const finalState = await snapshot(cdp, term);
  const probeResult = await stopFrameProbe(cdp);
  await setSize(cdp, originalWindow[0], originalWindow[1]);
  await wait(200);
  const probeSamples = probeResult.samples;
  const blankFrames = probeSamples.filter((s) => s.rows === 0);
  const jumpFrames = probeSamples.filter((s) => s.gap < 5 && baseline.gap > 50);
  evidence.history = {
    layoutMismatches: probeResult.mismatches.slice(0, 5),
    baseline: { ...baseline, joined: undefined },
    final: { ...finalState, joined: undefined },
    drift: drift.slice(0, 12),
    driftCount: drift.length,
    cycleFailures: cycleFailures.slice(0, 8),
    probeFrames: probeSamples.length,
    blankFrames: blankFrames.slice(0, 5),
    jumpToBottomFrames: jumpFrames.slice(0, 5),
  };
  check('historyNoAnchorDrift', drift.length === 0, evidence.history.drift);
  check('historyCyclesReturnExactly', cycleFailures.length === 0, evidence.history.cycleFailures);
  check(
    'historyFinalPositionStable',
    Math.abs(finalState.fromBottom - baseline.fromBottom) <= 0.05 &&
      Math.abs(finalState.scrollTop - baseline.scrollTop) <= 1 &&
      finalState.joined.includes(baseline.first),
    {
      final: { ...finalState, joined: undefined },
      baseline: { ...baseline, joined: undefined },
      expectedTop: baseline.first,
    },
  );
  check(
    'historyNoBlankOrJumpFrames',
    probeSamples.length >= 100 && blankFrames.length === 0 && jumpFrames.length === 0 && probeResult.mismatches.length === 0,
    {
      probeFrames: probeSamples.length,
      blank: blankFrames.slice(0, 3),
      jumps: jumpFrames.slice(0, 3),
      mismatches: probeResult.mismatches.slice(0, 3),
    },
  );
  // Force the browser to clamp a history position, hide the pane while it looks
  // live, then return before shrinking. The original row must still be owned.
  await setSize(cdp, 1040, 600);
  await wait(250);
  const rec = `window.__plug.kernel.manager.records.get(${term.addr})`;
  await cdp.evaluate(`${rec}.surface.setScrollFromBottom(2)`);
  await wait(100);
  const before = await snapshot(cdp, term);
  await setSize(cdp, 1040, 710);
  await wait(200);
  const clamped = await snapshot(cdp, term);
  // Force the same horizontal overflow as an oversized preserved remote grid.
  // Compare the normal fit before/after without sending a resize to the child.
  const pan = await cdp.evaluate(`(() => {
    const manager = window.__plug.kernel.manager;
    const record = ${rec};
    const surface = record.surface;
    const el = surface.element;
    const fit = manager.measureFit(record);
    const seq = surface.getScrollInputSeq();
    const spacer = document.createElement('div');
    spacer.style.cssText = 'position:absolute;left:0;top:0;width:200%;height:1px';
    el.classList.add('plug-preserved-grid');
    el.appendChild(spacer);
    try {
      const withBar = manager.measureFit(record);
      const overflow = el.scrollWidth - el.clientWidth;
      const wheel = new WheelEvent('wheel', {deltaX: 40, bubbles: true, cancelable: true});
      el.dispatchEvent(wheel);
      return { fit, withBar, overflow, prevented: wheel.defaultPrevented,
        seqChanged: seq !== surface.getScrollInputSeq(), reading: surface.isReadingHistory() };
    } finally {
      spacer.remove();
      el.classList.remove('plug-preserved-grid');
    }
  })()`);
  check('horizontalPanKeepsHistory', pan.overflow > 0 && !pan.prevented && !pan.seqChanged && pan.reading, pan);
  check('preservedScrollbarKeepsFit', pan.fit.rows === pan.withBar.rows && pan.fit.cols === pan.withBar.cols, pan);
  await cdp.evaluate(`window.__plug.dispatchAction('tab.next')`);
  await cdp.waitFor(`!${rec}.container`, {label: 'clamped history hidden'});
  await cdp.evaluate(`window.__plug.dispatchAction('tab.next')`);
  await cdp.waitFor(`!!${rec}.container && !${rec}.scrollRestore`, {label: 'clamped history resumed'});
  await setSize(cdp, 1040, 600);
  await wait(250);
  const after = await snapshot(cdp, term);
  check('clampedTabRestoresRow', !before.atBottom && clamped.atBottom &&
    before.first === after.first && Math.abs(before.scrollTop - after.scrollTop) <= 1,
    [before, clamped, after].map(({first, gap, scrollTop}) => ({first, gap, scrollTop})));
  check('textOnlySkipsKittyScan', await cdp.evaluate('window.__kittyScans === 0'));
  for (const width of [1200, 940]) {
    await setSize(cdp, width, 700);
    await wait(300);
    const size = await snapshot(cdp, term);
    const fits = await cdp.evaluate(`(() => {
      const s = ${rec}.surface;
      const el = s.element;
      const css = getComputedStyle(el);
      const [cw, ch] = s.getCellSize();
      return s.cols === Math.floor((el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)) / cw)
        && s.rows === Math.floor((el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)) / ch);
    })()`);
    check('contentFits' + width, fits && size.visibleCount > 5, [size.cols, size.rows]);
    await cdp.screenshot(join(resultsDir, 'resize-history-' + width + '.png'));
  }
  await setSize(cdp, originalWindow[0], originalWindow[1]);
  await wait(200);
  await cdp.evaluate(`window.__plug.dispatchAction('tab.close')`);
  await wait(150);
}

const panes = `[...document.querySelectorAll('.plug-terminal-wrap')]
  .filter(w => w.clientHeight && w.querySelector('.wterm'))
  .map(w => window.__plug.kernel.manager.records.get(w.dataset.plugTerminalAddress))`;

async function checkMaximize(cdp, name) {
  const target = `${panes}.at(-1).surface`;
  const read = () => cdp.evaluate(`(() => {
    const s = ${target}, el = s.element;
    const top = el.getBoundingClientRect().top;
    const visible = [...el.querySelectorAll('.term-row')].filter(r =>
      r.getBoundingClientRect().bottom > top + 1 && r.getBoundingClientRect().top < top + el.clientHeight);
    const markers = visible.map(r => r.textContent.match(/(?:LINE|Message) [0-9]{4}/)?.[0]).filter(Boolean);
    return {markers, top:el.scrollTop, gap:el.scrollHeight-el.clientHeight-el.scrollTop,
      cols:s.cols, rows:s.rows, offset:visible[0]?.getBoundingClientRect().top-top};
  })()`);
  for (const distance of [1, 2.5, 3, 7.5, 15, 212.5, 940, 0]) {
    await cdp.evaluate(`${target}.setScrollFromBottom(${distance})`);
    await wait(150);
    const before = await read();
    const growWindow = distance === 3;
    if (growWindow) await setSize(cdp, 1580, 1050);
    else await cdp.evaluate("window.__plug.dispatchAction('pane.zoom')");
    if (!growWindow) await cdp.waitFor(`${panes}.length === 1`);
    await wait(800);
    const zoom = await read();
    if (growWindow) await setSize(cdp, 1200, name === 'codex' ? 850 : 750);
    else await cdp.evaluate("window.__plug.dispatchAction('pane.zoom')");
    await cdp.waitFor(`${panes}.length === 2`);
    await wait(800);
    const after = await read();
    const marker = before.markers[0];
    check(name+(growWindow ? 'WindowGrowth' : 'Zoom')+distance, zoom.cols > before.cols && after.cols === before.cols &&
      (distance ? before.gap > 5 && zoom.markers.includes(marker) && after.markers[0] === marker &&
        Math.abs(after.offset-before.offset)<=1 : zoom.gap<5 && after.gap<5), {before,zoom,after});
  }
}

async function runReplayStress(cdp) {
  await setSize(cdp, 1200, 750);
  const term = await setupTerminal(cdp, 'replay', ['node', '-e', HISTORY_FIXTURE]);
  await cdp.waitFor(`(${term.surface}?.state?.joinedText || '').includes('LINE_END')`);
  await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right', {
    argv: ${JSON.stringify(['node', '-e', HISTORY_FIXTURE])}
  })`);

  await cdp.waitFor(`${panes}.filter(r => r.surface.getScrollbackCount() > 800).length === 2`);
  await wait(500);
  await checkMaximize(cdp, 'terminal');
  const read = () => cdp.evaluate(`${panes}.map(({surface:s}) => {
    const top = s.element.getBoundingClientRect().top;
    const row = [...s.element.querySelectorAll('.term-row')].find(r => r.getBoundingClientRect().bottom > top + 1);
    const marker = s.readText('', {area:'viewport', start:0, count:8}).rows.find(r => r.text.startsWith('LINE '));
    return {line:row?.textContent.trim(), marker:marker?.text, offset:row?.getBoundingClientRect().top - top,
      top:s.element.scrollTop, rows:s.rows};
  })`);
  const send = byte => cdp.evaluate(`Promise.all(${panes}.map(r => window.plug.sendInput(r.address, [${byte}])))`);
  await cdp.evaluate(`${panes}.forEach(({surface:s},i) => {
    s.setScrollFromBottom(i ? 201.5 : 391.5);
    const lines = s.readText('', {area:'viewport', start:0, count:12}).rows;
    const next = lines.findIndex(r => r.text.startsWith('LINE '));
    if (next < 0) throw Error('missing numbered history');
    s.setScrollTop(s.element.scrollTop + next * s.getCellSize()[1]);
  })`);
  await wait(100);
  const before = await read();
  await send(99);
  await cdp.waitFor(`${panes}.every(r => r.surface.core.synchronizedOutput() && !r.surface.getScrollbackCount())`);
  await setSize(cdp, 1200, 650);
  await cdp.waitFor(`${panes}.every(r => r.surface.rows !== ${before[0].rows})`);
  await send(100);
  await cdp.waitFor(`${panes}.every(r => !r.surface.core.synchronizedOutput() && r.surface.getScrollbackCount() > 800)`);
  await wait(250);
  const after = await read();
  evidence.replay = {before, after};
  check('resizeDuringHistoryReplay', after.length === 2 && after.every((p,i) =>
    p.top > 0 && p.line?.startsWith('LINE ') && p.line === before[i].line &&
    Math.abs(p.offset - before[i].offset) <= 1), evidence.replay);
  await send(99);
  await cdp.waitFor(`${panes}.every(r => r.surface.core.synchronizedOutput() && !r.surface.getScrollbackCount())`);
  await cdp.evaluate(`${panes}.forEach(r => r.surface.scrollToBottom())`);
  await setSize(cdp, 1200, 760);
  await cdp.waitFor(`${panes}.every(r => r.surface.rows > ${after[0].rows})`);
  await setSize(cdp, 1200, 650);
  await cdp.waitFor(`${panes}.every(r => r.surface.rows === ${after[0].rows})`);
  check('livePinnedWhileReplayHeld', await cdp.evaluate(`${panes}.every(r =>
    r.surface.core.synchronizedOutput() && r.surface.getScrollState().atBottom)`));
  await send(100);
  await cdp.waitFor(`${panes}.every(r => !r.surface.core.synchronizedOutput() && r.surface.getScrollbackCount() > 800)`);
  await wait(250);
  check('returnToLiveCancelsReplay', await cdp.evaluate(`${panes}.every(r => r.surface.getScrollState().atBottom)`));
  // Multiple layouts can occur between two observer deliveries. Reversing
  // a corner drag leaves the same final height but can clamp scrollTop.
  const reversal = await cdp.evaluate(`(async () => {
    const records = ${panes};
    return Promise.all(records.map(async ({ container, surface }) => {
      const el = surface.element;
      const initial = container.clientHeight;
      const bottom = container.style.bottom;
      container.style.bottom = '-155px';
      const tall = container.clientHeight;
      const intermediate = el.scrollTop;
      container.style.bottom = bottom;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return { initial, tall, intermediate, final: container.clientHeight,
        gap: el.scrollHeight - el.clientHeight - el.scrollTop };
    }));
  })()`);
  check('liveSurvivesReversedResize', reversal.length === 2 && reversal.every(v =>
    v.tall > v.initial && v.final === v.initial && v.gap <= 1), reversal);
  const redraw = async byte => {
    await send(byte);
    await cdp.waitFor(`${panes}.every(r => !r.surface.core.synchronizedOutput() &&
      r.surface.readText('').rows.some(line => line.text === 'END ${byte}'))`);
    await wait(100);
  };
  await redraw(101);
  // Start on identical continuation rows in different paragraphs.
  await cdp.evaluate(`${panes}.forEach(({surface:s}, i) =>
    s.setScrollTop((6 * (100 + i * 30) + 2) * s.getCellSize()[1] + 8))`);
  await wait(100);
  const narrow = await read();
  await setSize(cdp, 1600, 650);
  await redraw(102);
  const wide = await read();
  await setSize(cdp, 1200, 650);
  await redraw(101);
  const restored = await read();
  evidence.rewrap = { narrow, wide, restored };
  check('horizontalHardWrapReplay', narrow.length === 2 && narrow.every((p, i) =>
    p.line === 'three' && p.marker === 'LINE ' + (101 + i * 30) &&
    wide[i].line === 'one two three four five' && restored[i].line === p.line &&
    [wide[i], restored[i]].every(v => v.marker === p.marker && Math.abs(v.offset - p.offset) <= 1)),
    evidence.rewrap);
  await cdp.evaluate("window.__plug.dispatchAction('tab.close')");
}

async function runLiveStress(cdp) {
  const term = await setupTerminal(cdp, 'live', ['node', '-e', HISTORY_FIXTURE]);
  await cdp.waitFor(`(${term.surface}?.state?.joinedText || '').includes('LINE_END')`, {
    timeoutMs: 25000,
    label: 'live fixture output',
  });
  await setSize(cdp, 1040, 720);
  await wait(300);
  const baseline = await snapshot(cdp, term);
  check(
    'liveBaselineAtBottom',
    baseline.atBottom && baseline.visibleCount > 5 && baseline.last.includes('LINE_END'),
    { ...baseline, joined: undefined },
  );
  const rec = `window.__plug.kernel.manager.records.get(${term.addr})`;
  let outputLines = 0;
  for (const [width, reading] of [[1200, false], [940, false], [940, true]]) {
    await setSize(cdp, width, 820);
    await wait(300);
    if (reading) {
      await cdp.evaluate(`${rec}.surface.setScrollFromBottom(75)`);
      await wait(100);
    }
    const before = await snapshot(cdp, term);
    await cdp.evaluate("window.__plug.dispatchAction('tab.next')");
    await cdp.waitFor(`!${rec}.container`, {label: 'live tab hidden'});
    await cdp.evaluate(`window.plug.sendInput(${term.addr}, [114])`);
    outputLines += 8;
    await cdp.waitFor(`${term.surface}.state.joinedText.includes('MORE ${outputLines - 1}')`);
    // Hold a shorter host across two paints on return. The child must never
    // see that intermediate grid, even though it is above the tiny-fit cutoff.
    const result = await cdp.evaluate(`(async () => {
      const record = ${rec};
      const s = record.surface;
      const el = s.element;
      const height = s.getCellSize()[1];
      const style = document.createElement('style');
      style.textContent = '${term.wrap} .plug-terminal-host { bottom: ' + height * 8 + 'px }';
      document.head.append(style);
      const sizes = [];
      const gaps = [];
      const stop = s.onResize((cols, rows) => sizes.push([cols, rows]));
      try {
        await window.__plug.dispatchAction('tab.next');
        for (let frame = 0; frame < 60 && gaps.length < 8; frame++) {
          await new Promise(requestAnimationFrame);
          if (!record.container) continue;
          gaps.push(Math.abs((${reading} ? ${before.scrollTop} : el.scrollHeight - el.clientHeight) - el.scrollTop));
          if (gaps.length === 3) style.remove();
        }
        const marker = [...el.querySelectorAll('.term-row')].findLast(row => row.textContent.includes('MORE_END'));
        return { gap: el.getBoundingClientRect().bottom - marker?.getBoundingClientRect().bottom,
          sizes, gaps, height, pending: !!record.scrollRestore || record.fitSettleTimer !== null };
      } finally {
        stop();
        style.remove();
      }
    })()`);
    const after = await snapshot(cdp, term);
    const stable = !result.sizes.length && !result.pending && result.gaps.length === 8 &&
      result.gaps.every(gap => gap <= 1);
    if (reading) {
      check('returnHistory', stable && !before.atBottom && !after.atBottom && before.first === after.first,
        { ...result, before: before.first, after: after.first });
      await cdp.evaluate(`${rec}.surface.scrollToBottom()`);
    } else {
      check('returnLive' + width, stable && result.gap >= 0 && result.gap < result.height * 2 + 5, result);
      await cdp.screenshot(join(resultsDir, 'resize-return-' + width + '.png'));
    }
  }
  await installFrameProbe(cdp, term.address);
  const failures = [];
  for (let round = 0; round < 6; round += 1) {
    for (let i = 0; i < 14; i += 1) {
      const h = VERTICAL_STEPS[(round * 5 + i) % VERTICAL_STEPS.length];
      await setSize(cdp, 1040, h);
      await wait(i % 3 === 0 ? 25 : 55);
      await cdp.waitFor(`window.__resizeStressProbe.observedHeight === document.querySelector(${JSON.stringify(term.wrap + ' .plug-terminal-host')}).getBoundingClientRect().height`, {timeoutMs: 1000, label: 'pre-paint resize delivery'});
      if (i === 6) await cdp.evaluate(`window.plug.sendInput(${term.addr}, [114])`);
      const sample = await snapshot(cdp, term);
      if (!sample.atBottom) failures.push({ round, i, h, atBottom: sample.atBottom, gap: sample.gap });
    }
    await wait(180);
    outputLines += 8;
    await cdp.waitFor(`(${term.surface}?.state?.joinedText || '').includes('MORE ${outputLines - 1}\\n')`, {
      timeoutMs: 5000,
      label: 'live output marker',
    });
    const settled = await snapshot(cdp, term);
    if (!settled.atBottom || !settled.joined.includes('MORE ' + (outputLines - 1) + '\nMORE_END')) {
      failures.push({ round, settled: { atBottom: settled.atBottom, gap: settled.gap, rows: settled.visibleCount } });
    }
  }
  const probeResult = await stopFrameProbe(cdp);
  const probeSamples = probeResult.samples;
  const blankFrames = probeSamples.filter((s) => s.rows === 0);
  const detached = probeSamples.filter((sample) => sample.gap >= 5);
  check('liveEveryPaintFollows', probeSamples.length > 80 && !detached.length, detached.slice(0, 5));
  evidence.live = {
    layoutMismatches: probeResult.mismatches.slice(0, 5),
    failures: failures.slice(0, 10),
    failureCount: failures.length,
    probeFrames: probeSamples.length,
    blankFrames: blankFrames.slice(0, 5),
  };
  check('liveFollowsAcrossRepeatedResizes', failures.length === 0, evidence.live.failures);
  check(
    'liveNoBlankFrames',
    blankFrames.length === 0 && probeResult.mismatches.length === 0,
    { blank: evidence.live.blankFrames, mismatches: probeResult.mismatches.slice(0, 3) },
  );
  await cdp.evaluate(`window.__plug.dispatchAction('tab.close')`);
  await wait(150);
}

async function runTuiStress(cdp) {
  const term = await setupTerminal(cdp, 'tui', ['node', '-e', TUI_FIXTURE]);
  await cdp.waitFor(`(${term.surface}?.state?.joinedText || '').includes('TUI_HEADER')`, {
    timeoutMs: 15000,
    label: 'tui fixture frame',
  });
  await setSize(cdp, 1040, 700);
  await wait(300);
  await installFrameProbe(cdp, term.address);
  const failures = [];
  for (let round = 0; round < 8; round += 1) {
    const delays = [20, 28, 38, 52, 72];
    for (let i = 0; i < 16; i += 1) {
      const h = VERTICAL_STEPS[(round * 11 + i) % VERTICAL_STEPS.length];
      await setSize(cdp, 1040, h);
      await wait(delays[i % delays.length]);
      if (i % 5 === 0) {
        const sample = await snapshot(cdp, term);
        if (sample.visibleCount === 0 || !sample.joined.includes('TUI_')) {
          failures.push({ round, i, h, rows: sample.visibleCount, top: sample.joined.slice(0, 80) });
        }
      }
    }
  }
  await setSize(cdp, 1040, 700);
  await wait(250);
  const finalState = await snapshot(cdp, term);
  const probeResult = await stopFrameProbe(cdp);
  const probeSamples = probeResult.samples;
  const blankFrames = probeSamples.filter((s) => s.rows === 0);
  const missingHeader = probeSamples.filter((s) => s.rows > 20 && !s.head);
  const jumpFrames = probeSamples.filter((s) => s.gap > 5);
  evidence.tui = {
    layoutMismatches: probeResult.mismatches.slice(0, 5),
    final: { ...finalState, joined: undefined },
    failures: failures.slice(0, 10),
    failureCount: failures.length,
    probeFrames: probeSamples.length,
    blankFrames: blankFrames.slice(0, 5),
    missingHeader: missingHeader.slice(0, 5),
    jumpFrames: jumpFrames.slice(0, 5),
  };
  check('tuiStaysVisibleAcrossRepeatedResizes', failures.length === 0, evidence.tui.failures);
  check(
    'tuiNoArtifactFrames',
    probeSamples.length >= 128 && blankFrames.length === 0 &&
      missingHeader.length === 0 &&
      jumpFrames.length === 0 &&
      probeResult.mismatches.length === 0,
    {
      blank: blankFrames.slice(0, 3),
      missingHeader: missingHeader.slice(0, 3),
      jumps: jumpFrames.slice(0, 3),
      mismatches: probeResult.mismatches.slice(0, 3),
    },
  );
  check(
    'tuiFinalFrameIntact',
    finalState.visibleCount > 20 &&
      finalState.joined.includes('TUI_HEADER') &&
      finalState.joined.includes('TUI_FOOTER') &&
      finalState.atBottom,
    { ...finalState, joined: undefined },
  );
  await cdp.evaluate(`window.__plug.dispatchAction('tab.close')`);
  await wait(150);
}

async function startCodexFixture(run, model) {
  const exe = process.env.PLUG_TEST_CODEX_EXE;
  if (!exe || !fs.existsSync(exe)) throw Error('Set PLUG_TEST_CODEX_EXE to a local Codex executable');
  const profile = join(run.runDir, 'codex-profile');
  for (const key of Object.keys(run.env)) if (/^(CODEX|OPENAI)/i.test(key)) delete run.env[key];
  Object.assign(run.env, { CODEX_HOME: profile, PLUG_TEST_CODEX_TOKEN: 'fixture-only' });
  fs.mkdirSync(profile);
  const reply = Array.from({length: 1600}, (_, i) =>
    'Message ' + String(i).padStart(4, '0') + ' test content for a much longer conversation').join('\n\n');
  model.on('request', (req, res) => {
    req.resume();
    if (req.url !== '/v1/responses') return res.writeHead(404).end();
    req.on('end', () => replyCodex(res, reply));
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(join(profile, 'config.toml'), `model = "fixture-model"
model_provider = "fixture"
check_for_update_on_startup = false
approval_policy = "never"
sandbox_mode = "read-only"
[projects.${JSON.stringify(run.workDir)}]
trust_level = "trusted"
[model_providers.fixture]
name = "Plug Native Fixture"
base_url = "http://127.0.0.1:${model.address().port}/v1"
env_key = "PLUG_TEST_CODEX_TOKEN"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
`);
  return [exe, '--no-daemon', '--no-alt-screen', '-C', run.workDir, 'test'];
}

async function runCodexStress(cdp, argv, mode) {
  await setSize(cdp, 1200, 780);
  const term = await setupTerminal(cdp, 'codex', argv);
  await cdp.waitFor(`${term.surface}.state.scrollbackCount > 1500`, { timeoutMs: 30000 });
  await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right', { argv: ${JSON.stringify(argv)} })`);
  await cdp.waitFor(`${panes}.some(r => r.address !== ${term.addr} && r.surface.getScrollbackCount() > 1500)`,
    { timeoutMs: 30000 });
  // Let Codex rebuild its retained suffix before choosing a row it will replay.
  await wait(1000);
  await setSize(cdp, 1200, 850);
  await cdp.waitFor(`${panes}.filter(r => {
    const n = r.surface.getScrollbackCount();
    return n > 800 && n < 1200 && !r.surface.core.synchronizedOutput();
  }).length === 2`);
  await wait(500);
  if (mode !== 'horizontal') await checkMaximize(cdp, 'codex');
  if (mode === 'zoom') return;
  await stressDrag(cdp, 'horizontal', 850);
  // Keep a numbered paragraph in the suffix Codex replays at every width.
  await cdp.evaluate(`${panes}[0].surface.setScrollFromBottom(252.5)`);
  await wait(200);
  await stressDrag(cdp, 'horizontalReading', 850);
  if (mode === 'horizontal') return;
  await cdp.evaluate(`${panes}[0].surface.scrollToBottom()`);
  await wait(200);
  await stressDrag(cdp, 'live', 980);
  await stressDrag(cdp, 'corner', 900);
  await stressDrag(cdp, 'reversals', 980);
  await cdp.evaluate(`${panes}[0].surface.setScrollFromBottom(829.5)`);
  await wait(200);
  await stressDrag(cdp, 'reading', 850);
}

async function stressDrag(cdp, mode, finalHeight) {
  const live = mode !== 'reading' && mode !== 'horizontalReading';
  const horizontal = mode.startsWith('horizontal');
  const reversals = mode === 'reversals';
  await cdp.evaluate(`window.dragProbes = ${panes}.map((record, i) => {
    const s = record.surface, el = s.element;
    const sample = () => {
      const box = el.getBoundingClientRect();
      const marker = [...el.querySelectorAll('.term-row')].find(row =>
        row.getBoundingClientRect().bottom > box.top + 1 && row.textContent.includes('Message '));
      return { top: el.scrollTop, gap: el.scrollHeight - el.clientHeight - el.scrollTop,
        line: marker?.textContent.trim(), offset: marker?.getBoundingClientRect().top - box.top,
        history: s.getScrollbackCount(), rows: s.rows, sent: record.lastSentRows,
        width: el.clientWidth, height: el.clientHeight, cols: s.cols, sentCols: record.lastSentCols };
    };
    const before = sample();
    const stats = { before, peak: before.history, samples: 0, changes: 0, childWidths: 0 };
    let last = before;
    const message = v => v.line?.match(/^Message [0-9]+/)?.[0];
    const observe = () => {
      const v = sample();
      stats.samples++;
      if (${horizontal} ? v.width !== last.width : v.rows !== last.rows) stats.changes++;
      if (v.sentCols !== last.sentCols) stats.childWidths++;
      last = v;
      stats.peak = Math.max(stats.peak, v.history);
      const sameText = ${horizontal} ? message(before) && message(v) === message(before) : v.line === before.line;
      const held = ${live} || i === 1
        ? v.gap <= 1
        : v.top > 0 && sameText && Math.abs(v.offset - before.offset) <= 1;
      if (!held || (${horizontal} && (v.height !== before.height || v.rows !== before.rows))) {
        stats.firstFailure ??= v;
      }
    };
    const observer = new ResizeObserver(observe);
    observer.observe(el);
    return () => {
      observer.disconnect();
      observe();
      return { ...stats, after: sample() };
    };
  })`);
  const start = Date.now();
  let steps = 0;
  while (Date.now() - start < (reversals || horizontal ? 45000 : 30000)) {
    if (horizontal) {
      const width = Math.round(1470 + 520 * Math.sin(steps++ * 0.116));
      await setSize(cdp, width, finalHeight);
      // Pause long enough for deferred history fits and the child's hard-wrapped redraw.
      if (steps % 60 === 0) await wait(live ? 145 : 275);
      continue;
    }
    if (reversals) {
      // Sweep across wrapping thresholds and reverse height independently.
      // Repeated heights and pauses hit coalesced layouts during Codex replay.
      const width = Math.round(1450 + 420 * Math.sin(steps * 0.116));
      const height = 940 + 60 * Math.round(5 * Math.sin(steps * 0.17));
      await setSize(cdp, width, height);
      if (++steps % 60 === 0) await wait(145);
      continue;
    }
    // Flood the window with small steps, then try larger jumps paced to
    // let the child repaint, including pauses long enough to start replay.
    const width = mode === 'corner' ? Math.round(1200 + 150 * Math.sin(steps * 0.17)) : 1200;
    await setSize(cdp, width, Math.round(870 + 265 * Math.sin(steps++ * (live ? 0.17 : 0.61))));
    if (!live) await wait(Date.now() - start > 20000 && steps % 19 === 0 ? 200 : 10);
  }
  await setSize(cdp, 1200, finalHeight);
  await wait(1500);
  const results = await cdp.evaluate('window.dragProbes.map(finish => finish())');
  const report = { steps, results };
  evidence[mode + 'Drag'] = report;
  // In narrow panes the same paragraphs legitimately wrap to more rows.
  // They must fit in history and return to normal at the original width.
  check('codexSustainedResize-' + mode, results.length === 2 && results.every(r =>
    r.changes > 300 && !r.firstFailure && r.peak < 2000 &&
    (reversals || horizontal ? r.after.history : r.peak) <= r.before.history + r.before.rows &&
    r.before.line && r.after.line && r.after.sent === r.after.rows && r.after.history > 800 &&
    (horizontal ? r.childWidths > 5 && r.after.cols === r.before.cols && r.after.sentCols === r.after.cols
      : r.after.history !== r.before.history)), report);
}

async function main() {
  const run = prepareRun({ prefix: 'plug-resize-stress' });
  run.env.PLUG_BACKGROUND_TEST ??= '1';
  const only = process.argv.slice(2);
  const model = only.includes('--codex') || only.includes('--horizontal') || only.includes('--zoom') ? http.createServer() : null;
  let core;
  let host;
  try {
    const argv = model && await startCodexFixture(run, model);
    core = await startIsolatedCore(run);
    host = await launchApp(run, { testMode: true, windowState: join(run.runDir, 'window-state.json') });
    const { cdp } = host;
    await cdp.waitFor(`!!window.__plug?.kernel?.manager && !!document.querySelector('.plug-shell')`, {
      timeoutMs: 20000,
      label: 'Plug stress shell',
    });

    if (only.some((arg) => !['--history', '--live', '--tui', '--replay', '--codex', '--horizontal', '--zoom'].includes(arg))) {
      throw new Error('Expected --history, --live, --tui, --replay, --codex, --zoom or --horizontal');
    }
    if (!only.length || only.includes('--history')) await runHistoryStress(cdp);
    if (!only.length || only.includes('--live')) await runLiveStress(cdp);
    if (!only.length || only.includes('--tui')) await runTuiStress(cdp);
    if (!only.length || only.includes('--replay')) await runReplayStress(cdp);
    if (argv) await runCodexStress(cdp, argv, only.includes('--codex') ? 'all' : only.includes('--horizontal') ? 'horizontal' : 'zoom');
    const pass = Object.values(checks).every((value) => value === true);
    const report = {
      checkedAt: new Date().toISOString(),
      runId: run.runId,
      app: appDir,
      pass,
      checks,
      evidence,
      versions: core.versions,
    };
    fs.mkdirSync(resultsDir, { recursive: true });
    const suffix = only.map((arg) => arg.slice(1)).join('');
    const file = join(resultsDir, 'resize-stress' + suffix + '.json');
    fs.writeFileSync(join(run.runDir, 'resize-stress.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ pass, checks }, null, 2));
    console.log('Report:', file);
    if (!pass) process.exitCode = 1;
  } finally {
    model?.close();
    if (host) await host.close();
    if (core) stopIsolatedCore(run);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
