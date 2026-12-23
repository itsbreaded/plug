// Focused UI QA for the default bundle: settings tabs, layout/minimal overlay flow,
// theme rollback, sidebar machine/space/agent grouping, agent status transitions and
// local pane swaps. Runs in a fresh isolated app home + dedicated herdr-core endpoint.
import fs from 'node:fs';
import { join } from 'node:path';
import {
  appDir,
  hcCommand,
  launchApp,
  prepareRun,
  resultsDir,
  sleep,
  startIsolatedCore,
  stopIsolatedCore,
  writeReport,
} from './lib-run.mjs';

const checks = {};
const evidence = {};
function check(name, pass, detail) {
  checks[name] = pass ? true : { pass: false, detail: detail ?? null };
  if (!pass) console.error('FAIL', name, detail ?? '');
}

function commandForStatus(state) {
  return `node -e "process.stdout.write('\\x1b]7501;state=${state}:app=omp:msg=QA test\\x1b\\\\');setInterval(()=>{},300000)"\r`;
}

async function checkTerminalViewport(cdp, run) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const original = await cdp.evaluate(`${ctx}.address`);
  const program = String.raw`
    const print = (tag, count) => process.stdout.write(
      Array.from({ length: count }, (_, i) => tag + ' history ' + i + '\r\n').join('') + tag + '_end\r\n'
    );
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', bytes => {
      for (const tag of bytes.toString()) {
        if (tag === 'r') process.stdout.write('r_end');
        else print(tag, 32);
      }
    });
    print('initial', 240);
    process.stdout.write('\x1b]2;qa-viewport-ready\x07');
  `;
  const argv = JSON.stringify(['node', '-e', program]);
  // Add an inactive tab so the core, not Plug, builds the history for the first paint.
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    return (await window.plug.action('tab.new', { spaceId: spaceEntry.space.id, machine, argv: ${argv} })).terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  const surface = `window.__plug.terminalStates().surfaces[${addr}]`;
  const wterm = `document.querySelector(${JSON.stringify(`.plug-terminal-wrap[data-plug-terminal-address="${address}"] .wterm`)})`;
  const waitOutput = (tag) => cdp.waitFor(`${surface}?.state?.joinedText.includes(${JSON.stringify(`${tag}_end`)})`, { label: `viewport output: ${tag}` });
  const sendOutput = (tag) => cdp.evaluate(`window.plug.sendInput(${addr}, [${tag.charCodeAt(0)}])`);
  const snapshot = () => cdp.evaluate(`(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
    const w = ${wterm};
    const s = ${surface};
    const row = s.state.cell[1];
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, fromBottom: gap / row, atBottom: gap < 5, rows: s.state.scrollbackCount, instance: s.instanceId };
  })()`);
  const action = (name) => cdp.evaluate(`window.__plug.dispatchAction(${JSON.stringify(name)})`);
  const waitActive = (target) =>
    cdp.waitFor(`${ctx}.address === ${JSON.stringify(target)} && !!document.querySelector('.plug-terminal-wrap .wterm')`, { label: `active terminal: ${target}` });
  const scroll = (fraction) => cdp.evaluate(`(() => {
    const w = ${wterm};
    w.scrollTop = (w.scrollHeight - w.clientHeight) * ${fraction};
  })()`);
  const returnFromSpace = async (tag) => {
    await action('space.next');
    await cdp.waitFor(`!(${wterm})`, { label: 'viewport terminal hidden in another Space' });
    await sendOutput(tag);
    await waitOutput(tag);
    await action('space.prev');
    await waitActive(address);
    return snapshot();
  };
  const reattach = async (instance, tag) => {
    await action('terminal.reattach');
    await cdp.waitFor(`${surface}?.attached && ${surface}.instanceId !== ${JSON.stringify(instance)}`, { label: 'new viewport instance' });
    await waitOutput(tag);
    return snapshot();
  };

  await cdp.waitFor(`!(${surface}) && window.__plug.getState().world.terminals.some((t) => t.address === ${addr} && t.title === 'qa-viewport-ready')`, { label: 'pre-attach history ready' });
  await action('tab.next');
  await waitActive(address);
  await waitOutput('initial');
  const initial = await snapshot();
  check('terminalAttachFollowsBottom', initial.atBottom && initial.rows > 80, initial);

  await sendOutput('a');
  await waitOutput('a');
  const live = await snapshot();
  check('terminalLiveOutputFollowsBottom', live.atBottom && live.rows > initial.rows, { initial, live });
  const fresh = await reattach(live.instance, 'a');
  check('freshReattachFollowsBottom', fresh.atBottom && fresh.rows > 80, { live, fresh });

  await scroll(0.4);
  const history = await snapshot();
  await cdp.evaluate(`(() => {
    const manager = window.__plug.kernel.manager;
    const address = ${addr};
    const original = manager.attachStream.bind(manager);
    window.__qaViewportAttachSizes = [];
    manager.attachStream = (record) => {
      if (record.address === address && !record.attached && !record.attachInFlight) {
        window.__qaViewportAttachSizes.push([record.surface.cols, record.surface.rows]);
      }
      return original(record);
    };
    window.__qaViewportRestoreAttach = () => { manager.attachStream = original; };
    return true;
  })()`);
  const restored = await reattach(history.instance, 'a');
  const attachGeometry = await cdp.evaluate(`(() => {
    window.__qaViewportRestoreAttach();
    const record = window.__plug.kernel.manager.records.get(${addr});
    const el = record.surface.element;
    const css = getComputedStyle(el);
    const rect = {
      width: el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight),
      height: el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom),
    };
    const [cellW, cellH] = record.surface.getCellSize();
    return {
      requested: window.__qaViewportAttachSizes[0] ?? null,
      fitted: [
        Math.max(2, Math.min(500, Math.floor(rect.width / cellW))),
        Math.max(1, Math.min(300, Math.floor(rect.height / cellH))),
      ],
    };
  })()`);
  check('freshReattachRestoresScroll', !history.atBottom && !restored.atBottom && Math.abs(restored.fromBottom - history.fromBottom) <= 2, { history, restored });
  check(
    'reattachFromHistoryUsesFittedGeometry',
    attachGeometry.requested !== null &&
      attachGeometry.requested[0] === attachGeometry.fitted[0] &&
      attachGeometry.requested[1] === attachGeometry.fitted[1],
    attachGeometry,
  );
  await sendOutput('b');
  await waitOutput('b');
  const background = await snapshot();
  check('terminalBackgroundOutputKeepsScroll', !background.atBottom && background.rows > restored.rows && Math.abs(background.top - restored.top) <= 2, { restored, background });

  const returned = await returnFromSpace('c');
  check('spaceSwitchPreservesScroll', returned.instance === background.instance && returned.rows > background.rows && Math.abs(returned.top - background.top) <= 2, { background, returned });

  await scroll(0);
  const oldest = await snapshot();
  await action('tab.prev');
  await waitActive(original);
  await action('tab.next');
  await waitActive(address);
  const tab = await snapshot();
  check('tabSwitchPreservesOldestHistory', oldest.top === 0 && !tab.atBottom && tab.top === oldest.top && tab.instance === oldest.instance, { oldest, tab });

  await cdp.waitFor(`(${wterm})?.contains(document.activeElement)`, { label: 'terminal input focused' });
  await cdp.key('x', 'KeyX', 88);
  await waitOutput('x');
  const typed = await snapshot();
  check('terminalHumanInputReturnsToBottom', typed.atBottom, typed);
  const liveAfterSwitch = await returnFromSpace('d');
  check('spaceSwitchFollowsLiveOutput', liveAfterSwitch.instance === typed.instance && liveAfterSwitch.atBottom && liveAfterSwitch.rows > typed.rows, { typed, liveAfterSwitch });

  await scroll(0.45);
  const beforeRestart = await snapshot();
  await cdp.evaluate(`(() => {
    const unsubscribe = window.plug.onStreamClosed((event) => {
      if (event.address !== ${addr}) return;
      window.__qaViewportStreamClosed = true;
      unsubscribe();
    });
  })()`);
  const restart = hcCommand(['server', 'restart'], run.env, { timeout: 8000 });
  if (restart.status !== 0) throw new Error(`isolated core restart failed: ${restart.stderr || restart.error || restart.stdout}`);
  await cdp.waitFor(`window.__qaViewportStreamClosed && ${surface}?.attached`, { label: 'viewport stream reconnected' });
  await sendOutput('r');
  await waitOutput('r');
  const reconnected = await snapshot();
  // A repaint can reflow or pad a few rows. It must not append another copy of ~300 rows.
  check('terminalReconnectDoesNotDuplicateHistory', reconnected.instance === beforeRestart.instance && Math.abs(reconnected.rows - beforeRestart.rows) < 32 && !reconnected.atBottom && Math.abs(reconnected.fromBottom - beforeRestart.fromBottom) <= 2, { beforeRestart, reconnected });

  await action('tab.close');
  await waitActive(original);
}

const FOCUS_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
let focusIn = 0, focusOut = 0, mouse = 0, inputs = 0, queries = 0, mouseOn = false, focusOn = true;
const print = (tag, n) => {
  let s = '';
  for (let i = 0; i < n; i += 1) s += tag + ' ' + String(i).padStart(3, '0') + '\r\n';
  return s;
};
out('\x1b[?1004h');
out(print('FV', 200) + 'FV_READY\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', (bytes) => {
  // Core can deliver the focus report and the next counter query together.
  const text = bytes.toString('binary').replace(/\x1b\[([IO])/g, (_, direction) => {
    if (direction === 'I') focusIn += 1;
    else focusOut += 1;
    return '';
  });
  if (text === 'q') { queries += 1; out('Q' + queries + ':' + [focusIn,focusOut,mouse,inputs].join(',') + '!' + '\r\n'); return; }
  if (text === 'm') { mouseOn = !mouseOn; out('\x1b[?' + (mouseOn ? '1000h' : '1000l') + '\x1b[?' + (mouseOn ? '1006h' : '1006l') + 'MOUSE ' + (mouseOn ? 'on' : 'off') + '\r\n'); return; }
  if (text === 'f') { focusOn = !focusOn; out('\x1b[?' + (focusOn ? '1004h' : '1004l') + 'FOCUS ' + (focusOn ? 'on' : 'off') + '\r\n'); return; }
  if (text === 'e') { out(print('EV', 2200) + 'EVICT_END\r\n'); return; }
  if (text === 'b') { out(print('BACKGROUND', 8)); return; }
  if (text === '~') { out('\x1b[H\x1b[2J\x1b[3J' + 'CLEAR_MARK\r\n'); return; }
  if (text === ';') { let block = ''; for (let i = 0; i < 260; i += 1) block += 'WRAP ' + String(i).padStart(4, '0') + ' ' + 'x'.repeat(90) + '\r\n'; out(block + 'WRAP_END\r\n'); return; }
  mouse += (text.match(/\x1b\[(?:M[\s\S]{3}|<\d+;\d+;\d+[Mm])/g) || []).length;
  const rest = text.replace(/\x1b\[(?:M[\s\S]{3}|<\d+;\d+;\d+[Mm])/g, '');
  if (rest) { inputs += 1; out('IN ' + Buffer.from(rest, 'binary').toString('hex') + '\r\n'); }
});
`;

async function checkViewportFocus(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name) => cdp.evaluate(`window.__plug.dispatchAction(${JSON.stringify(name)})`);
  const active = (target) => cdp.waitFor(`${ctx}.address === ${JSON.stringify(target)}`, { label: `active terminal: ${target}` });

  const selectors = new Map();
  const wrapSelector = (target) => {
    if (!selectors.has(target)) {
      selectors.set(target, `.plug-terminal-wrap[data-plug-terminal-address="${target}"]`);
    }
    return selectors.get(target);
  };
  const surfaceOf = (target) => `window.__plug.terminalStates().surfaces[${JSON.stringify(target)}]`;
  const send = (target, text) =>
    cdp.evaluate(`window.plug.sendInput(${JSON.stringify(target)}, ${JSON.stringify([...text].map((c) => c.charCodeAt(0)))})`);

  const snapshotOf = (target) => cdp.evaluate(`(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
    const w = document.querySelector(${JSON.stringify(`${wrapSelector(target)} .wterm`)});
    const s = ${surfaceOf(target)};
    if (!w || !s) return null;
    const row = s.state.cell[1];
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, fromBottom: gap / row, atBottom: gap < 5, rows: s.state.scrollbackCount, instance: s.instanceId };
  })()`);
  const immediateOf = (target) => cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSelector(target)} .wterm`)});
    const s = ${surfaceOf(target)};
    if (!w || !s) return null;
    const row = s.state.cell[1];
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, fromBottom: gap / row, atBottom: gap < 5, instance: s.instanceId };
  })()`);
  const scrollTo = (target, fraction) => cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSelector(target)} .wterm`)});
    if (!w) return false;
    w.scrollTop = (w.scrollHeight - w.clientHeight) * ${fraction};
    return true;
  })()`);
  const visibleRowsOf = (target) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(target))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    return [...wrap.querySelectorAll('.term-row')]
      .filter((r) => { const b = r.getBoundingClientRect(); return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2 && r.textContent.trim(); })
      .map((r) => r.textContent.trim());
  })()`);
  const rowPoint = (target, index) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(target))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    const rows = [...wrap.querySelectorAll('.term-row')].filter((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2 && r.textContent.trim();
    });
    const row = rows[${index}];
    if (!row) return null;
    const b = row.getBoundingClientRect();
    // The first visible row may be clipped enough that its center hits the pane header.
    return { x: b.x + Math.min(60, b.width / 3), y: (Math.max(b.top, wr.top) + Math.min(b.bottom, wr.bottom)) / 2 };
  })()`);
  const screenPoint = (target, index = 0) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(target))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    const rows = [...wrap.querySelectorAll('.term-row:not(.term-scrollback-row)')].filter((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
    });
    const row = rows[${index}];
    if (!row) return null;
    const b = row.getBoundingClientRect();
    return { x: b.x + Math.min(60, b.width / 3), y: b.y + b.height / 2 };
  })()`);
  const panePoint = (target) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(target))});
    if (!wrap) return null;
    const b = wrap.getBoundingClientRect();
    return { x: b.x + Math.min(120, b.width / 3), y: b.y + Math.min(60, b.height / 3) };
  })()`);
  const headerPoint = (target) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(target))});
    const header = wrap?.closest('.plug-pane')?.querySelector('.plug-pane-header');
    if (!header) return null;
    const b = header.getBoundingClientRect();
    return { x: b.x + Math.min(40, b.width / 3), y: b.y + b.height / 2 };
  })()`);
  const clickAt = async (point, modifiers = 0) => {
    if (!point) throw new Error('no click target');
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1, modifiers });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1, modifiers });
  };
  const dragBetween = async (a, b, modifiers = 0) => {
    const start = { x: a.x, y: a.y };
    const end = { x: b.x + 180, y: b.y };
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1, modifiers });
    for (let i = 1; i <= 6; i += 1) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: start.x + ((end.x - start.x) * i) / 6,
        y: start.y + ((end.y - start.y) * i) / 6,
        button: 'left',
        buttons: 1,
        modifiers,
      });
      await sleep(18);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 0, modifiers });
  };
  const dragRows = async (target, from, to, modifiers = 0) => {
    const a = await rowPoint(target, from);
    const b = await rowPoint(target, to);
    if (!a || !b) throw new Error('no drag target');
    await dragBetween(a, b, modifiers);
  };
  const dragScreenRows = async (target, from, to) => {
    const a = await screenPoint(target, from);
    const b = await screenPoint(target, to);
    if (!a || !b) throw new Error('no screen drag target');
    await dragBetween(a, b);
  };

  let queries = 0;
  const countsOf = async (target) => {
    queries += 1;
    await send(target, 'q');
    const marker = JSON.stringify(`Q${queries}:`);
    await cdp.waitFor(`(${surfaceOf(target)}?.state?.joinedText || '').includes(${marker})`, { label: `fixture counters ${queries}` });
    return cdp.evaluate(`(() => {
      const text = ${surfaceOf(target)}?.state?.joinedText || '';
      const match = text.match(/Q${queries}:(\\d+),(\\d+),(\\d+),(\\d+)!/);
      return match ? { in: Number(match[1]), out: Number(match[2]), mouse: Number(match[3]), inputs: Number(match[4]) } : null;
    })()`);
  };

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Focus Space' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Focus Space'`, { label: 'focus fixture Space' });
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', { spaceId: spaceEntry.space.id, machine, argv: ${JSON.stringify(['node', '-e', FOCUS_FIXTURE])} });
    return result.terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  const surface = surfaceOf(address);
  const waitText = (tag, label) =>
    cdp.waitFor(`(${surface}?.state?.joinedText || '').includes(${JSON.stringify(tag)})`, { label: label || tag });

  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, { label: 'focus fixture in world' });
  await action('tab.next');
  await active(address);
  await cdp.waitFor(`!!(${surface}?.attached)`, { label: 'focus fixture attached' });
  await waitText('FV_READY');
  const cold = await snapshotOf(address);
  check('focusColdLoadStartsAtLatest', cold.atBottom && cold.rows > 80, cold);

  // ---- Mode 1004 off: a click that reacquires focus must not move the reading position. ----
  await send(address, 'f');
  await waitText('FOCUS off');
  await scrollTo(address, 0.4);
  await sleep(100);
  const offHistory = await snapshotOf(address);
  const offRows = await visibleRowsOf(address);
  const probeViewport = () => cdp.evaluate(`(() => {
    const rec = window.__plug.kernel.manager.records.get(${addr});
    const w = document.querySelector(${JSON.stringify(`${wrapSelector(address)} .wterm`)});
    const anchor = rec?.viewport?.anchor ?? null;
    const restore = rec?.scrollRestore ?? null;
    return {
      domTop: w ? w.scrollTop : null,
      rowHeight: rec ? rec.surface.getCellSize()[1] : null,
      viewport: rec?.viewport ? { top: rec.viewport.scrollTop, index: anchor ? anchor.index : null, resolved: anchor ? anchor.resolve() : null, seq: rec.viewport.inputSeq } : null,
      restore: restore ? { top: 'scrollTop' in restore ? restore.scrollTop : null, fromBottom: 'fromBottom' in restore ? restore.fromBottom : null, index: 'anchor' in restore && restore.anchor ? restore.anchor.index : null, seq: restore.inputSeq } : null,
      generation: rec ? [rec.mountGeneration, rec.fittedMountGeneration] : null,
    };
  })()`);
  const probeBefore = await probeViewport();
  await action('tab.prev');
  await cdp.waitFor(`${ctx}.address !== ${addr}`, { label: 'focus moved off fixture tab' });
  await action('tab.next');
  await active(address);
  const offReturned = await snapshotOf(address);
  const probeReturned = await probeViewport();
  check(
    'focusModeOffReturnRestoresHistory',
    !offReturned.atBottom && offReturned.instance === offHistory.instance && Math.abs(offReturned.top - offHistory.top) <= 4,
    { offHistory, offReturned, probeBefore, probeReturned },
  );
  await clickAt(await rowPoint(address, 0));
  const offImmediate = await immediateOf(address);
  await sleep(140);
  const offSettled = await snapshotOf(address);
  const offAfterRows = await visibleRowsOf(address);
  check(
    'focusModeOffClickKeepsHistory',
    offImmediate.top === offReturned.top &&
      !offSettled.atBottom &&
      offSettled.top === offReturned.top &&
      offAfterRows[0] === offRows[0],
    { offReturned, offImmediate, offSettled, marker: [offRows[0], offAfterRows[0]] },
  );
  await send(address, 'f');
  await waitText('FOCUS on');

  await cdp.key('Home', 'Home', 36, { modifiers: 2 });
  const oldest = await snapshotOf(address);
  await send(address, 'b');
  await cdp.waitFor(`${surfaceOf(address)}.state.scrollbackCount > ${oldest.rows}`, { label: 'output after Ctrl+Home' });
  const afterOutput = await snapshotOf(address);
  check('ctrlHomeHoldsOldestRow', offSettled.top > 0 && oldest.top === 0 &&
    afterOutput.top === 0 && afterOutput.rows > oldest.rows, { offSettled, oldest, afterOutput });

  await cdp.key('End', 'End', 35, { modifiers: 2 });
  const live = await snapshotOf(address);
  check('ctrlEndReturnsToLiveOutput', live.atBottom && live.top > 0, live);
  await cdp.key('Home', 'Home', 36, { modifiers: 2 });

  // ---- Split pane: inactive content and header clicks keep every viewport. ----
  await action('pane.split:right');
  await cdp.waitFor(`document.querySelectorAll('.plug-workspace .plug-terminal-wrap').length >= 2`, { label: 'viewport split pane' });
  const shellAddress = await cdp.evaluate(`${ctx}.address`);
  check('splitFocusMovesToNewPane', shellAddress !== address, { shellAddress });

  // The other pane follows output, but only interaction should reveal its scrollbar.
  const mouseOver = async target => cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', ...await panePoint(target), buttons: 0,
  });
  const thumb = `(() => {
    const el = document.querySelector(${JSON.stringify(wrapSelector(address) + ' .wterm')});
    return { top: el.scrollTop, focused: el.matches(':focus-within'), hovered: el.matches(':hover'),
      scrolling: el.classList.contains('plug-scrolling'),
      color: getComputedStyle(el, '::-webkit-scrollbar-thumb').backgroundColor };
  })()`;
  await mouseOver(shellAddress);
  await scrollTo(address, 1);
  await snapshotOf(address);
  await cdp.waitFor(`!${thumb}.scrolling && !${thumb}.hovered && !${thumb}.focused`, { label: 'inactive pane idle' });
  const idle = await cdp.evaluate(thumb);
  await send(address, 'b');
  await cdp.waitFor(`${thumb}.top > ${idle.top}`, { label: 'background output moved viewport' });
  const background = await cdp.evaluate(thumb);
  await mouseOver(address);
  await cdp.waitFor(`${thumb}.hovered && ${thumb}.color !== ${JSON.stringify(idle.color)}`, { label: 'inactive pane hover' });
  const hovered = await cdp.evaluate(thumb);
  await send(address, 'b');
  await cdp.waitFor(`${thumb}.top > ${hovered.top}`, { label: 'output while hovering inactive pane' });
  await mouseOver(shellAddress);
  await cdp.waitFor(`!${thumb}.hovered`, { label: 'pointer left inactive pane' });
  await sleep(220);
  const left = await cdp.evaluate(thumb);
  evidence.backgroundScrollbar = { idle, background, hovered, left };
  check('backgroundOutputKeepsScrollbarHidden', !background.focused && !background.hovered &&
    !background.scrolling && background.color === idle.color && !hovered.focused &&
    hovered.color !== idle.color && !left.scrolling && left.color === idle.color,
    evidence.backgroundScrollbar);

  await scrollTo(address, 0.45);
  const splitHistory = await snapshotOf(address);
  const splitRows = await visibleRowsOf(address);
  await clickAt(await panePoint(shellAddress));
  await active(shellAddress);
  const afterShellClick = await snapshotOf(address);
  const beforeTransition = await countsOf(address);
  check(
    'inactivePaneClickKeepsOtherViewport',
    !afterShellClick.atBottom && afterShellClick.top === splitHistory.top,
    { splitHistory, afterShellClick },
  );

  await clickAt(await rowPoint(address, 0));
  const reacquireImmediate = await immediateOf(address);
  await active(address);
  // The active pane changes before core delivers DEC 1004 to the child.
  // Observe that transition before trying the redundant click. Never retry a
  // click or accept a duplicate report just because delivery was delayed.
  const transitionCounts = async (before, direction) => {
    const deadline = Date.now() + 3000;
    let counts = await countsOf(address);
    while (counts && before && counts[direction] === before[direction] && Date.now() < deadline) {
      await sleep(75);
      counts = await countsOf(address);
    }
    return counts;
  };
  const afterTransition = await transitionCounts(beforeTransition, 'in');
  const reacquireSettled = await snapshotOf(address);
  check(
    'contentClickReacquiresFocusWithoutScrolling',
    !reacquireSettled.atBottom &&
      reacquireImmediate.top === splitHistory.top &&
      reacquireSettled.top === splitHistory.top &&
      (await visibleRowsOf(address))[0] === splitRows[0],
    { splitHistory, reacquireImmediate, reacquireSettled },
  );
  check(
    'focusReportsOncePerRealTransition',
    beforeTransition !== null &&
      afterTransition !== null &&
      afterTransition.in - beforeTransition.in === 1 &&
      afterTransition.out === beforeTransition.out,
    { beforeTransition, afterTransition },
  );

  await clickAt(await rowPoint(address, 0));
  await sleep(120);
  const redundant = await countsOf(address);
  const redundantState = await snapshotOf(address);
  check(
    'redundantFocusClickSendsNoReport',
    redundant !== null && afterTransition !== null && redundant.in === afterTransition.in && redundant.out === afterTransition.out,
    { afterTransition, redundant },
  );
  check('redundantFocusClickKeepsHistory', !redundantState.atBottom && redundantState.top === splitHistory.top, { splitHistory, redundantState });

  const focusProbe = () => cdp.evaluate(`(() => {
    const m = window.__plug.kernel.manager;
    const rec = m.records.get(${addr});
    const active = document.activeElement;
    return {
      owner: m.focusOwner ?? null,
      stream: rec?.streamFocused ?? null,
      sent: rec?.focusSent ?? null,
      gesture: [...m.records.values()].some((r) => r.gesture),
      attached: rec?.attached ?? null,
      activeTag: active ? active.tagName : null,
      activeIn: !!(rec && active && rec.surface.element.contains(active)),
    };
  })()`);
  await clickAt(await headerPoint(shellAddress));
  await active(shellAddress);
  const afterShellHeader = await transitionCounts(redundant, 'out');
  const shellHeaderProbe = await focusProbe();
  check(
    'headerClickMovesFocusWithoutReportOrScroll',
    afterShellHeader !== null &&
      redundant !== null &&
      afterShellHeader.out - redundant.out === 1 &&
      (await snapshotOf(address)).top === splitHistory.top,
    { redundant, afterShellHeader, shellHeaderProbe },
  );
  await clickAt(await headerPoint(address));
  await active(address);
  const afterHeader = await transitionCounts(afterShellHeader, 'in');
  const headerState = await snapshotOf(address);
  const headerProbe = await focusProbe();
  check(
    'headerClickFocusesPaneWithoutScrolling',
    afterHeader !== null &&
      afterShellHeader !== null &&
      afterHeader.in - afterShellHeader.in === 1 &&
      !headerState.atBottom &&
      headerState.top === splitHistory.top,
    { afterShellHeader, afterHeader, headerState, headerProbe },
  );

  // ---- Mouse-reporting TUI: deliver reports, never let them move the viewport. ----
  await send(address, 'm');
  await waitText('MOUSE on');
  const tracking = await cdp.evaluate(`${surface}?.state?.mouseTracking ?? null`);
  await scrollTo(address, 1);
  const liveBefore = await snapshotOf(address);
  const liveCounts = await countsOf(address);
  await clickAt(await screenPoint(address, 2));
  await sleep(140);
  const liveAfterCounts = await countsOf(address);
  const liveAfter = await snapshotOf(address);
  check(
    'mouseReportAtLiveEndReachesChildOnce',
    tracking === 1000 &&
      liveAfterCounts !== null &&
      liveCounts !== null &&
      liveAfterCounts.mouse - liveCounts.mouse >= 2 &&
      liveAfter.atBottom,
    { tracking, liveCounts, liveAfterCounts, liveBefore, liveAfter },
  );

  await scrollTo(address, 0.4);
  // Align to an exact cell boundary. That puts the first drag move inside
  // Chromium's autoscroll zone even when the history length varies.
  await cdp.evaluate(`(() => {
    const s = window.__plug.kernel.manager.records.get(${addr}).surface;
    const height = s.getCellSize()[1];
    s.element.scrollTop = Math.round(s.element.scrollTop / height) * height;
  })()`);
  const mouseHistory = await snapshotOf(address);
  const mouseHistoryRows = await visibleRowsOf(address);
  await clickAt(await rowPoint(address, 1));
  const mouseImmediate = await immediateOf(address);
  await sleep(140);
  const mouseSettled = await snapshotOf(address);
  check(
    'mouseReportInHistoryDoesNotSnap',
    mouseImmediate.top === mouseHistory.top &&
      !mouseSettled.atBottom &&
      mouseSettled.top === mouseHistory.top &&
      (await visibleRowsOf(address))[0] === mouseHistoryRows[0],
    { mouseHistory, mouseImmediate, mouseSettled },
  );

  // Shift bypasses child mouse reporting and keeps the reading position.
  const dragCounts = await countsOf(address);
  await dragRows(address, 1, 3, 8);
  const selected = await cdp.evaluate(`window.__plug.kernel.manager.getSelectionState(${addr}).text`);
  const dragAfterCounts = await countsOf(address);
  const dragState = await snapshotOf(address);
  check(
    'mouseReportingShiftDragBypassesChild',
    dragAfterCounts !== null &&
      dragCounts !== null &&
      dragAfterCounts.mouse === dragCounts.mouse &&
      selected.includes('FV') &&
      !dragState.atBottom &&
      dragState.top === mouseHistory.top,
    { mouseHistory, dragCounts, dragAfterCounts, dragState, selected },
  );

  // Host selection drag still selects on the live screen once the child does not own the mouse.
  await send(address, 'm');
  await waitText('MOUSE off');
  await cdp.evaluate(`window.__plug.kernel.manager.clearSelection(${addr})`);
  const inside = await rowPoint(address, 3);
  const outside = await cdp.evaluate(`document.querySelector(${JSON.stringify(wrapSelector(address))}).getBoundingClientRect().top - 12`);
  await dragBetween(inside, { x: inside.x, y: outside });
  const beyond = await snapshotOf(address);
  check('dragPastTopScrollsHistory', beyond.top < dragState.top, {dragState, beyond});
  await cdp.evaluate(`window.__plug.kernel.manager.clearSelection(${addr})`);
  await scrollTo(address, 1);
  await sleep(120);
  const selectBefore = await snapshotOf(address);
  await dragScreenRows(address, 4, 8);
  await cdp
    .waitFor(`window.__plug.kernel.manager.getSelectionState(${addr}).text.trim().length > 0`, { timeoutMs: 3000, label: 'host drag selection' })
    .catch(() => {});
  const hostSelection = await cdp.evaluate(`window.__plug.kernel.manager.getSelectionState(${addr})`);
  const selectAfter = await snapshotOf(address);
  check(
    'liveDragSelectsWithoutMovingViewport',
    hostSelection?.owns === true &&
      hostSelection.text.trim().length > 0 &&
      selectAfter.instance === selectBefore.instance &&
      selectAfter.top === selectBefore.top,
    { hostSelection, selectBefore, selectAfter },
  );
  await cdp.evaluate(`window.__plug.kernel.manager.clearSelection(${addr})`);

  // ---- Typing after a focus-only click while reading history. ----
  await scrollTo(address, 0.4);
  await cdp.waitFor(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(address))});
    if (!wrap) return false;
    const wr = wrap.getBoundingClientRect();
    const rows = [...wrap.querySelectorAll('.term-row')].filter((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2 && r.textContent.trim();
    });
    return rows.length > 1;
  })()`, { label: 'history rows before typing click', timeoutMs: 4000 });
  await clickAt(await rowPoint(address, 1));
  const typingBefore = await snapshotOf(address);
  const typingCounts = await countsOf(address);
  const typingKey = { key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...typingKey });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...typingKey });
  await waitText('IN 6b');
  await sleep(120);
  const typingAfter = await snapshotOf(address);
  const typingAfterCounts = await countsOf(address);
  check(
    'typingAfterHistoryClickReturnsToLiveOnce',
    !typingBefore.atBottom &&
      typingAfter.atBottom &&
      typingAfterCounts !== null &&
      typingCounts !== null &&
      typingAfterCounts.inputs - typingCounts.inputs === 1,
    { typingBefore, typingAfter, typingCounts, typingAfterCounts },
  );

  // ---- Rapid away/back with a click right after return. ----
  await scrollTo(address, 0.35);
  const rapidBefore = await snapshotOf(address);
  await action('tab.prev');
  await action('tab.next');
  await cdp.waitFor(`!!document.querySelector(${JSON.stringify(wrapSelector(address))})`, { label: 'fixture visible after rapid return' });
  await clickAt(await panePoint(address));
  await sleep(220);
  const rapidAfter = await snapshotOf(address);
  check(
    'rapidReturnWithClickKeepsHistory',
    !rapidAfter.atBottom && rapidAfter.instance === rapidBefore.instance && Math.abs(rapidAfter.top - rapidBefore.top) <= 6,
    { rapidBefore, rapidAfter },
  );

  // ---- Real input during a deliberately deferred restore owns the viewport. ----
  const deferRestore = async (fraction) => {
    await scrollTo(address, fraction);
    await sleep(160);
    return cdp.evaluate(`(() => {
      const manager = window.__plug.kernel.manager;
      const rec = manager.records.get(${addr});
      rec.scrollRestore = null;
      manager.captureViewport(rec);
      const viewport = rec.viewport;
      if (viewport) {
        rec.scrollRestore = {
          scrollTop: viewport.scrollTop,
          scrollback: viewport.scrollback,
          inputSeq: viewport.inputSeq,
          anchor: viewport.anchor,
        };
      }
      manager.cancelScrollRestore(rec);
      rec.awaitingFirstPaint = true;
      rec.fittedMountGeneration = -1;
      const w = document.querySelector(${JSON.stringify(`${wrapSelector(address)} .wterm`)});
      return { pending: !!rec.scrollRestore, top: w ? w.scrollTop : null };
    })()`);
  };
  const releaseDeferredRestore = () => cdp.evaluate(`(() => {
    const manager = window.__plug.kernel.manager;
    const rec = manager.records.get(${addr});
    rec.awaitingFirstPaint = false;
    rec.fittedMountGeneration = rec.mountGeneration;
    manager.scheduleScrollRestore(rec);
    return !!rec.scrollRestore;
  })()`);
  const wheelPoint = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSelector(address))});
    if (!wrap) return null;
    const b = wrap.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })()`);

  const keyIntent = await deferRestore(0.4);
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.scrollRestore !== null`, {
    label: 'deferred key restore pending',
  });
  await cdp.evaluate(`window.__plug.kernel.manager.focus(${addr})`);
  const typedKey = { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...typedKey });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...typedKey });
  await sleep(100);
  await releaseDeferredRestore();
  await sleep(250);
  const keyState = await snapshotOf(address);
  const keyCleared = await cdp.evaluate(
    `!window.__plug.kernel.manager.records.get(${addr}).scrollRestore`,
  );
  check(
    'typedInputInvalidatesPendingRestore',
    keyIntent.pending === true && keyCleared && keyState.atBottom && keyIntent.top !== null,
    { keyIntent, keyCleared, keyState },
  );

  const wheelIntent = await deferRestore(0.5);
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.scrollRestore !== null`, {
    label: 'deferred wheel restore pending',
  });
  if (wheelPoint) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: wheelPoint.x,
      y: wheelPoint.y,
      deltaX: 0,
      deltaY: -480,
    });
  }
  await sleep(200);
  const wheeled = await immediateOf(address);
  await releaseDeferredRestore();
  await sleep(250);
  const wheelState = await snapshotOf(address);
  const wheelCleared = await cdp.evaluate(
    `!window.__plug.kernel.manager.records.get(${addr}).scrollRestore`,
  );
  check(
    'wheelInputInvalidatesPendingRestore',
    wheelPoint !== null &&
      wheelIntent.pending === true &&
      wheelCleared &&
      wheeled !== null &&
      wheelState !== null &&
      !wheelState.atBottom &&
      wheelIntent.top !== null &&
      wheeled.top < wheelIntent.top - 20 &&
      Math.abs(wheelState.top - wheeled.top) <= 2,
    { wheelIntent, wheelCleared, wheeled, wheelState },
  );

  // ---- Width change reflow keeps the reading position. ----
  await scrollTo(address, 0.4);
  const widthBefore = await snapshotOf(address);
  const widthMarker = (await visibleRowsOf(address))[0];
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
  await sleep(400);
  const widthAfter = await snapshotOf(address);
  const widthAfterRows = await visibleRowsOf(address);
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await sleep(400);
  const widthRestored = await snapshotOf(address);
  const widthRestoredRows = await visibleRowsOf(address);
  check(
    'widthChangeKeepsHistoryAnchor',
    widthBefore !== null &&
      widthAfter !== null &&
      widthRestored !== null &&
      !widthAfter.atBottom &&
      !widthRestored.atBottom &&
      widthMarker !== undefined &&
      (widthAfterRows.includes(widthMarker) || widthAfterRows[0] === widthMarker) &&
      widthRestoredRows.includes(widthMarker),
    { widthBefore, widthAfter, widthRestored, widthMarker },
  );

  // ---- Output while hidden plus history eviction clamps to the oldest retained rows. ----
  await scrollTo(address, 0.2);
  const evictBefore = await snapshotOf(address);
  await action('tab.prev');
  await cdp.waitFor(`${ctx}.address !== ${addr}`, { label: 'fixture hidden before eviction' });
  const hiddenGrid = `window.__plug.kernel.manager.records.get(${addr}).surface.element.querySelector('.term-grid')`;
  const beforeHiddenOutput = await cdp.evaluate(`${hiddenGrid}.textContent`);
  await send(address, 'e');
  await cdp.waitFor(`(${surface}?.state?.joinedText || '').includes('EVICT_END')`, {
    timeoutMs: 20000,
    label: 'eviction output',
  });
  await cdp.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  check('hiddenGridSkipsRendering', beforeHiddenOutput === await cdp.evaluate(`${hiddenGrid}.textContent`));
  await action('tab.next');
  await active(address);
  await sleep(250);
  const evictAfter = await snapshotOf(address);
  check(
    'hiddenOutputAndEvictionClampToOldest',
    evictAfter !== null && !evictAfter.atBottom && evictAfter.top === 0 && evictAfter.rows >= 1900,
    { evictBefore, evictAfter },
  );
  await cdp.key('j', 'KeyJ', 74);
  await waitText('IN 6a');
  await sleep(120);
  const afterEvictionTyping = await snapshotOf(address);
  await cdp.waitFor(`${hiddenGrid}.textContent.includes('IN 6a')`, { label: 'remounted grid paints typing' });
  check('followingTerminalShowsNewestAfterEviction', afterEvictionTyping.atBottom, afterEvictionTyping);

  // A full-screen TUI clears screen and scrollback on /new. After the pane reflowed,
  // the hidden input's stale cursor offset must not keep the range taller than the
  // new grid and park the viewport on blank space below the visible screen.
  await scrollTo(address, 1);
  await action('pane.split:right');
  await cdp.waitFor(
    `document.querySelectorAll('.plug-workspace .plug-terminal-wrap').length >= 2`,
    { label: 'clear fixture split pane' },
  );
  await sleep(300);
  await cdp.evaluate(`window.__plug.kernel.manager.focus(${addr})`);
  await sleep(120);
  await send(address, '~');
  await cdp.waitFor(`(${surfaceOf(address)}?.state?.joinedText || '').includes('CLEAR_MARK')`, { label: 'cleared fixture output' });
  await sleep(180);
  const cleared = await cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSelector(address)} .wterm`)});
    const s = ${surfaceOf(address)};
    const row = s.state.cell[1];
    return {
      top: w.scrollTop,
      max: w.scrollHeight - w.clientHeight,
      row,
      visible: [...w.querySelectorAll('.term-row:not(.term-scrollback-row)')]
        .some((rowEl) => rowEl.textContent.includes('CLEAR_MARK')),
    };
  })()`);
  check(
    'clearScrollbackAfterReflowKeepsLiveViewport',
    cleared.top <= cleared.row && cleared.max <= cleared.row * 2 && cleared.visible,
    cleared,
  );

  // A stale hidden-input offset must not extend the range far enough for a scroll to
  // park below the terminal content; scrolling re-anchors the input and clamps.
  const stale = await cdp.evaluate(`(async () => {
    const w = document.querySelector(${JSON.stringify(`${wrapSelector(address)} .wterm`)});
    const s = ${surfaceOf(address)};
    const row = s.state.cell[1];
    const textarea = w.querySelector('textarea');
    textarea.style.top = '2000px';
    const inflated = w.scrollHeight - w.clientHeight;
    w.scrollTop = inflated;
    for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
    return { inflated, top: w.scrollTop, max: w.scrollHeight - w.clientHeight, row };
  })()`);
  check(
    'staleHiddenInputCannotExtendScrollRange',
    stale.inflated > stale.row * 2 && stale.max <= stale.row * 2,
    stale,
  );

  // ---- Real parent-window resizes keep the reading position. ----
  const originalWindowSize = await cdp.evaluate('[innerWidth, innerHeight]');
  await cdp.evaluate('window.plugTest.setWindowSize(1040, 720)');
  await sleep(250);
  await send(address, ';');
  await cdp.waitFor(`(${surfaceOf(address)}?.state?.joinedText || '').includes('WRAP_END')`, {
    timeoutMs: 20000,
    label: 'long-line resize fixture',
  });
  await scrollTo(address, 0.8);
  await sleep(180);
  const hit = ((await visibleRowsOf(address)) ?? [])
    .slice(0, 10)
    .map((text) => /^WRAP \d{4}/.exec(text))
    .find(Boolean);
  const resizeMarker = hit?.[0] ?? null;
  const resizeFailures = [];
  let resizeBase = null;
  if (resizeMarker) {
    const continuationOffset = 3;
    const resizePosition = (place = false) => cdp.evaluate(`(() => {
      const w = document.querySelector(${JSON.stringify(`${wrapSelector(address)} .wterm`)});
      const s = ${surfaceOf(address)};
      if (!w || !s) return null;
      const marker = [...w.querySelectorAll('.term-scrollback-row')]
        .find((row) => row.textContent.startsWith(${JSON.stringify(resizeMarker)}));
      if (!marker) return null;
      const row = marker.getBoundingClientRect();
      const viewportY = w.getBoundingClientRect().top + w.clientTop;
      if (${place}) {
        // Start 3px into the second wrapped row, not at the line's unique prefix.
        w.scrollTop += row.top - viewportY + row.height + ${continuationOffset};
      }
      return {
        cols: s.state.cols,
        rows: s.state.rows,
        top: w.scrollTop,
        atBottom: w.scrollHeight - w.clientHeight - w.scrollTop < 5,
        markerY: marker.getBoundingClientRect().top - viewportY,
        rowHeight: row.height,
      };
    })()`);
    await resizePosition(true);
    await sleep(180);
    resizeBase = await resizePosition();
    const keepsAnchor = (next) => next && resizeBase && !next.atBottom &&
      // The same offset into the ASCII line can land in another physical row.
      Math.abs(next.markerY + Math.floor(resizeBase.cols / next.cols) * next.rowHeight +
        continuationOffset) <= 1;
    if (!resizeBase || resizeBase.cols >= 100 || !keepsAnchor(resizeBase)) {
      resizeFailures.push({ initialContinuation: resizeBase });
    } else {
      const steps = [
        [1040, 650], [1040, 600], [1040, 650], [1040, 720], [1040, 800],
        [1040, 720], [940, 720], [1100, 720], [1040, 720],
      ];
      let previous = resizeBase;
      for (const [width, height] of steps) {
        await cdp.evaluate(`window.plugTest.setWindowSize(${width}, ${height})`);
        await sleep(180);
        const next = await resizePosition();
        if (!keepsAnchor(next) || (next.cols === previous?.cols && next.rows === previous?.rows)) {
          resizeFailures.push({ width, height, next, previous });
        }
        previous = next;
      }
      if (!previous || Math.abs(previous.top - resizeBase.top) > 1) {
        resizeFailures.push({ roundTrip: previous, base: resizeBase });
      }

      // Start with height-only changes to enter the settle window, then change
      // width rapidly. The final size differs from the start, so it must fit.
      let burstReflows = 0;
      for (const [width, height] of [
        [1040, 680], [1040, 640], [1040, 600], [1000, 600], [960, 620], [980, 660], [1000, 720],
      ]) {
        await cdp.evaluate(`window.plugTest.setWindowSize(${width}, ${height})`);
        await sleep(25);
        const cols = await cdp.evaluate(`window.__plug.kernel.manager.records.get(${addr}).surface.cols`);
        if (cols !== resizeBase.cols) burstReflows += 1;
      }
      await sleep(250);
      const settled = await resizePosition();
      if (burstReflows > 0 || !keepsAnchor(settled) || settled.cols === resizeBase.cols) {
        resizeFailures.push({ burstReflows, settled });
      }
    }
  }
  await cdp.evaluate(`window.plugTest.setWindowSize(${originalWindowSize[0]}, ${originalWindowSize[1]})`);
  check(
    'realWindowResizeKeepsHistoryPosition',
    resizeMarker !== null && resizeFailures.length === 0,
    { resizeMarker, resizeBase, resizeFailures },
  );

  await action('tab.close');
  await cdp.waitFor(`${ctx}.address !== ${addr}`, { label: 'focus fixture tab closed' });
}

const COLD_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
let text = '';
for (let i = 0; i < 400; i += 1) text += 'COLD ' + String(i).padStart(4, '0') + '\r\n';
out(text + 'COLD_END\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', (bytes) => {
  out('KEY ' + Buffer.from(bytes).toString('hex') + '\r\n');
});
`;

async function installFrameProbe(cdp) {
  await cdp.evaluate(`(() => {
    window.__frameProbe = { samples: [], address: null, stopped: false, ticks: 0 };
    const record = (source) => {
      if (window.__frameProbe.stopped) return;
      const address = window.__frameProbe.address;
      if (!address) return;
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + address + '"]');
      const w = wrap?.querySelector('.wterm');
      if (!wrap || !w) return;
      const surfaceEl = wrap.querySelector('.terminal-surface');
      const surfaceStyle = surfaceEl ? getComputedStyle(surfaceEl) : null;
      if (!surfaceStyle || surfaceStyle.visibility === 'hidden' || surfaceStyle.display === 'none') return;
      if (Number(surfaceStyle.opacity || '1') === 0) return;
      const wr = wrap.getBoundingClientRect();
      const rows = [...wrap.querySelectorAll('.term-row')].filter((row) => {
        const b = row.getBoundingClientRect();
        return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
      });
      const texts = rows.map((row) => row.textContent.trim()).filter(Boolean);
      if (!texts.length) return;
      const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
      const markers = texts
        .map((text) => /(?:COLD|BATCH1|BATCH2) (\\d+)/.exec(text))
        .filter(Boolean)
        .map((match) => Number(match[1]));
      const sample = {
        t: performance.now(),
        source,
        top: w.scrollTop,
        max: w.scrollHeight - w.clientHeight,
        atBottom: gap < 5,
        first: texts[0],
        last: texts[texts.length - 1],
        count: texts.length,
        rows: texts,
        minMarker: markers.length ? Math.min(...markers) : null,
        maxMarker: markers.length ? Math.max(...markers) : null,
      };
      const prior = window.__frameProbe.samples[window.__frameProbe.samples.length - 1];
      if (prior && prior.top === sample.top && prior.first === sample.first && prior.last === sample.last) return;
      window.__frameProbe.samples.push(sample);
    };
    const observer = new MutationObserver(() => record('mutation'));
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    const tick = () => {
      if (window.__frameProbe.stopped) return;
      window.__frameProbe.ticks += 1;
      record('raf');
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__frameProbe.stop = () => {
      window.__frameProbe.stopped = true;
      observer.disconnect();
    };
    return true;
  })()`);
}

async function checkColdStart(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name, args) =>
    cdp.evaluate(
      `window.__plug.dispatchAction(${JSON.stringify(name)}${args === undefined ? '' : `, ${JSON.stringify(args)}`})`,
    );
  const wrapSel = (address) => `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  const snapshot = (address) => cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    if (!w) return null;
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, max: w.scrollHeight - w.clientHeight, atBottom: gap < 5 };
  })()`);
  const visibleRows = (address) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    return [...wrap.querySelectorAll('.term-row')]
      .filter((row) => {
        const b = row.getBoundingClientRect();
        return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
      })
      .map((row) => row.textContent.trim())
      .filter(Boolean);
  })()`);

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Cold Space' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Cold Space'`, { label: 'cold Space' });
  await installFrameProbe(cdp);

  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(['node', '-e', COLD_FIXTURE])},
    });
    return result.terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, {
    label: 'cold fixture terminal',
  });
  await cdp.evaluate(`window.__frameProbe.address = ${addr}`);
  await action('tab.next');
  await cdp.waitFor(
    `(window.__plug.terminalStates().surfaces[${addr}]?.state?.joinedText || '').includes('COLD_END')`,
    { timeoutMs: 10000, label: 'cold fixture content' },
  );
  await sleep(500);
  const samples = await cdp.evaluate('window.__frameProbe.samples.slice()');
  await cdp.evaluate('window.__frameProbe.stop()');

  const content = samples.filter((sample) => sample.last !== '');
  const first = content[0] ?? null;
  const maxima = content.map((sample) => sample.maxMarker).filter((value) => value !== null);
  let monotonic = true;
  for (let i = 1; i < maxima.length; i += 1) {
    if (maxima[i] < maxima[i - 1]) monotonic = false;
  }
  const settled = await snapshot(address);
  const settledRows = await visibleRows(address);
  evidence.coldFrames = {
    first,
    frameCount: content.length,
    maxima,
    settled,
    settledRows: settledRows?.slice(0, 4),
    samples: content.slice(0, 8),
  };
  console.log('[cold]', JSON.stringify(evidence.coldFrames));
  check(
    'coldFirstFrameStartsAtLive',
    first !== null &&
      first.atBottom &&
      first.minMarker !== null &&
      first.maxMarker !== null &&
      first.minMarker >= first.maxMarker - first.count - 2 &&
      first.maxMarker >= 390 &&
      Array.isArray(first.rows) &&
      first.rows.includes('COLD_END') &&
      first.rows.some((text) => /COLD 039\d/.test(text)) &&
      content.every((sample) => sample.atBottom) &&
      monotonic &&
      settled !== null &&
      settled.atBottom &&
      settledRows !== null &&
      settledRows.includes('COLD_END') &&
      settledRows.some((text) => /COLD 03\d\d/.test(text)),
    { first, frameCount: content.length, maxima, settled, settledRows: settledRows?.slice(0, 6) },
  );

  const panePoint = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const b = wrap.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })()`);
  if (panePoint) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: panePoint.x,
      y: panePoint.y,
      deltaX: 0,
      deltaY: -600,
    });
  }
  await sleep(200);
  const history = await snapshot(address);
  const historyRows = await visibleRows(address);
  check(
    'coldWheelReachesHistory',
    history !== null && !history.atBottom && history.top < history.max,
    { history, historyRows },
  );

  await cdp.evaluate(
    `window.__plug.kernel.manager.records.get(${addr}).surface.scrollToBottom()`,
  );
  await sleep(120);
  await cdp.evaluate(
    `window.plug.sendInput(${addr}, [${'x'.charCodeAt(0)}])`,
  );
  await cdp.waitFor(
    `(window.__plug.terminalStates().surfaces[${addr}]?.state?.joinedText || '').includes('KEY 78')`,
    { label: 'cold output after pin' },
  );
  await sleep(200);
  const followed = await snapshot(address);
  const followedRows = await visibleRows(address);
  check(
    'coldPinnedOutputFollows',
    followed !== null && followed.atBottom && followedRows !== null && followedRows.includes('KEY 78'),
    { followed, followedRows },
  );

  const warmBefore = await snapshot(address);
  await cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    if (w) w.scrollTop = Math.max(0, w.scrollHeight - w.clientHeight - 240);
    return true;
  })()`);
  await sleep(160);
  const warmHistory = await snapshot(address);
  await action('tab.prev');
  await cdp.waitFor(`${ctx}.address !== ${addr}`, { label: 'cold tab hidden' });
  await action('tab.next');
  await cdp.waitFor(`${ctx}.address === ${addr}`, { label: 'cold tab returned' });
  await sleep(400);
  const warmReturn = await snapshot(address);
  const warmReturnRows = await visibleRows(address);
  check(
    'coldSavedViewportSurvivesWarmReturn',
    warmBefore !== null &&
      warmHistory !== null &&
      !warmHistory.atBottom &&
      warmReturn !== null &&
      !warmReturn.atBottom &&
      Math.abs(warmReturn.top - warmHistory.top) <= 1 &&
      warmReturnRows !== null,
    { warmBefore, warmHistory, warmReturn, warmReturnRows },
  );

  await action('tab.close');
}

const STREAM_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
let seed = '';
for (let i = 0; i < 600; i += 1) seed += 'GATE ' + String(i).padStart(4, '0') + '\r\n';
out(seed + 'GATE_READY\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
let n = 0;
const timer = setInterval(() => {
  out('LIVE ' + n + '\r\n');
  n += 1;
}, 12);
setTimeout(() => clearInterval(timer), 10000);
process.stdin.on('data', () => {});
`;

async function checkColdGateGesture(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name, args) =>
    cdp.evaluate(
      `window.__plug.dispatchAction(${JSON.stringify(name)}${args === undefined ? '' : `, ${JSON.stringify(args)}`})`,
    );
  const wrapSel = (address) => `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  const snapshot = (address) => cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    if (!w) return null;
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, max: w.scrollHeight - w.clientHeight, atBottom: gap < 5 };
  })()`);
  const surfaceVisible = (address) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    const surface = wrap?.querySelector('.terminal-surface');
    if (!surface) return false;
    const style = getComputedStyle(surface);
    return style.opacity !== '0' && style.visibility !== 'hidden' && style.display !== 'none';
  })()`);

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Cold Gate' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Cold Gate'`, { label: 'cold gate Space' });

  // Steady live output must reveal the committed live viewport, not wait for output to idle.
  const steady = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(['node', '-e', STREAM_FIXTURE])},
    });
    return result.terminal.address;
  })()`);
  const steadyAddr = JSON.stringify(steady);
  await action('tab.next');
  await cdp.waitFor(`${ctx}.address === ${steadyAddr}`, { label: 'steady tab active' });
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${steadyAddr})?.attached === true`, {
    label: 'steady fixture attached',
  });
  await cdp.waitFor(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(steady))});
    const surface = wrap?.querySelector('.terminal-surface');
    if (!surface) return false;
    const style = getComputedStyle(surface);
    return style.opacity !== '0' && style.visibility !== 'hidden' && style.display !== 'none';
  })()`, { timeoutMs: 3000, label: 'steady stream revealed' }).catch(async error => {
    console.log(await cdp.evaluate(`(() => {
      const s = window.__plug.kernel.manager.records.get(${steadyAddr}).surface;
      const el = s.element;
      const rows = [...el.querySelectorAll('.term-row:not(.term-scrollback-row)')];
      return [s.coldState, s.getScrollState(), s.rows, rows.length, rows[0]?.textContent, rows.at(-1)?.textContent,
        s.coreRowText(0), s.coreRowText(s.rows-1), el.getBoundingClientRect().bottom, rows.at(-1)?.getBoundingClientRect().bottom];
    })()`));
    throw error;
  });
  const steadyVisible = await surfaceVisible(steady);
  const steadyText = await cdp.evaluate(
    `(window.__plug.terminalStates().surfaces[${steadyAddr}]?.state?.joinedText || '').includes('LIVE ')`,
  );
  check('steadyLiveOutputRevealed', steadyVisible && steadyText, { steadyVisible, steadyText });

  // Hold the one-shot gate through the CDP round trip; the real wheel below is the only reveal.
  const patched = await cdp.evaluate(`(() => {
    const rec = window.__plug.kernel.manager.records.get(${steadyAddr});
    if (!rec) return false;
    const proto = Object.getPrototypeOf(rec.surface);
    window.__gateProto = proto;
    window.__gateOriginalCheck = proto.checkColdFirstPaint;
    proto.checkColdFirstPaint = function () {};
    return true;
  })()`);
  if (!patched) throw new Error('cold gate: no surface record to hold');
  await action('tab.close');

  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(['node', '-e', STREAM_FIXTURE])},
    });
    return result.terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, {
    label: 'cold gate fixture',
  });
  await action('tab.next');
  await cdp.waitFor(`${ctx}.address === ${addr}`, { label: 'cold gate tab active' });
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.attached === true`, {
    label: 'cold gate fixture attached',
  });
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.surface?.coldState === 'gated'`, {
    timeoutMs: 3000,
    label: 'cold gate armed',
  });
  const gated = await snapshot(address);
  const gatedHidden = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    const surface = wrap?.querySelector('.terminal-surface');
    return surface ? getComputedStyle(surface).opacity === '0' : false;
  })()`);
  const point = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const b = wrap.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })()`);
  await cdp.evaluate(`(() => {
    const rec = window.__plug.kernel.manager.records.get(${addr});
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    window.__gateProbe = null;
    wrap.addEventListener(
      'wheel',
      () => {
        window.__gateProbe = rec.surface.coldState === 'gated';
      },
      { capture: true, once: true },
    );
    return true;
  })()`);
  if (point) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: point.x,
      y: point.y,
      deltaX: 0,
      deltaY: -600,
    });
  }
  await sleep(200);
  const gateWasArmed = await cdp.evaluate('window.__gateProbe === true');
  const visible = await surfaceVisible(address);
  const wheeled = await snapshot(address);
  await sleep(300);
  const later = await snapshot(address);
  check(
    'coldWheelDuringGateRevealsAndKeepsScroll',
    point !== null &&
      gatedHidden &&
      gateWasArmed &&
      gated !== null &&
      gated.atBottom &&
      visible &&
      wheeled !== null &&
      !wheeled.atBottom &&
      wheeled.top < wheeled.max &&
      later !== null &&
      later.top === wheeled.top &&
      !later.atBottom,
    { gated, gatedHidden, gateWasArmed, visible, wheeled, later },
  );

  await cdp.evaluate(`(() => {
    if (window.__gateProto && window.__gateOriginalCheck) {
      window.__gateProto.checkColdFirstPaint = window.__gateOriginalCheck;
    }
    return true;
  })()`);
  await action('tab.close');
}

const PAUSED_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
const rows = (tag, n) => {
  let text = '';
  for (let i = 0; i < n; i += 1) text += tag + ' ' + String(i).padStart(4, '0') + '\r\n';
  return text;
};
out(rows('STARTUP', 300) + 'STARTUP_PREFIX\r\n');
setTimeout(() => { out(rows('BATCH1', 600) + 'BATCH1_END\r\n'); }, 65);
setTimeout(() => { out(rows('BATCH2', 600) + 'COLD_END\r\n'); }, 1200);
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', () => {});
`;

async function checkPausedReplay(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name, args) =>
    cdp.evaluate(
      `window.__plug.dispatchAction(${JSON.stringify(name)}${args === undefined ? '' : `, ${JSON.stringify(args)}`})`,
    );
  const wrapSel = (address) => `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  const probeState = (address) => cdp.evaluate(`(() => {
    const addr = ${JSON.stringify(address)};
    const text = window.__plug.terminalStates().surfaces[addr]?.state?.joinedText || '';
    const wrap = document.querySelector(${JSON.stringify(`${wrapSel(address)}`)});
    const surface = wrap?.querySelector('.terminal-surface');
    const style = surface ? getComputedStyle(surface) : null;
    return {
      hasFirstEnd: text.includes('BATCH1_END'),
      hasSecond: text.includes('BATCH2'),
      hasEnd: text.includes('COLD_END'),
      visible: !!style && style.opacity !== '0' && style.visibility !== 'hidden' && style.display !== 'none',
      ticks: window.__frameProbe?.ticks ?? -1,
    };
  })()`);

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Cold Paused' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Cold Paused'`, { label: 'cold paused Space' });
  await installFrameProbe(cdp);
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(['node', '-e', PAUSED_FIXTURE])},
    });
    return result.terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, {
    label: 'paused fixture terminal',
  });
  await cdp.evaluate(`window.__frameProbe.address = ${addr}`);
  await action('tab.next');
  await cdp.waitFor(`${ctx}.address === ${addr}`, { label: 'paused tab active' });
  await cdp.waitFor(`(() => {
    const addr = ${addr};
    const text = window.__plug.terminalStates().surfaces[addr]?.state?.joinedText || '';
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    const surface = wrap?.querySelector('.terminal-surface');
    const style = surface ? getComputedStyle(surface) : null;
    return text.includes('BATCH1_END') && !text.includes('BATCH2') &&
      !!style && style.opacity !== '0' && style.visibility !== 'hidden' && style.display !== 'none';
  })()`, { timeoutMs: 5000, label: 'first batch revealed during pause' });
  const during = await probeState(address);
  await sleep(250);
  const duringLater = await probeState(address);
  await cdp.waitFor(
    `(window.__plug.terminalStates().surfaces[${addr}]?.state?.joinedText || '').includes('COLD_END')`,
    { timeoutMs: 10000, label: 'paused fixture complete' },
  );
  await sleep(400);
  const samples = await cdp.evaluate('window.__frameProbe.samples.slice()');
  await cdp.evaluate('window.__frameProbe.stop()');
  const content = samples.filter((sample) => Array.isArray(sample.rows) && sample.rows.length > 0);
  const order = (sample) => {
    let max = -1;
    for (const text of sample.rows) {
      let match = /BATCH1 (\d+)/.exec(text);
      if (match) max = Math.max(max, Number(match[1]));
      match = /BATCH2 (\d+)/.exec(text);
      if (match) max = Math.max(max, 600 + Number(match[1]));
    }
    return max;
  };
  const orders = content.map(order);
  let monotonic = true;
  for (let i = 1; i < orders.length; i += 1) {
    if (orders[i] < orders[i - 1]) monotonic = false;
  }
  const sawFirstEnd = content.some((sample) => sample.rows.includes('BATCH1_END'));
  const settled = await cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    if (!w) return null;
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, max: w.scrollHeight - w.clientHeight, atBottom: gap < 5 };
  })()`);
  const settledRows = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    return [...wrap.querySelectorAll('.term-row')]
      .filter((row) => {
        const b = row.getBoundingClientRect();
        return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
      })
      .map((row) => row.textContent.trim())
      .filter(Boolean);
  })()`);
  evidence.pausedReplay = {
    during,
    duringLater,
    frameCount: content.length,
    orders: orders.slice(0, 8),
    settled,
    settledRows: settledRows?.slice(0, 4),
    samples: content.slice(0, 6),
  };
  console.log('[paused]', JSON.stringify(evidence.pausedReplay));
  check(
    'coldPausedChunksRevealLiveAndAdvance',
    during.hasFirstEnd &&
      !during.hasSecond &&
      during.visible &&
      duringLater.hasFirstEnd &&
      !duringLater.hasSecond &&
      duringLater.visible &&
      duringLater.ticks - during.ticks >= 2 &&
      sawFirstEnd &&
      content[0]?.rows.includes('BATCH1_END') &&
      content.every((sample) => sample.atBottom) &&
      monotonic &&
      settled !== null &&
      settled.atBottom &&
      settledRows !== null &&
      settledRows.includes('COLD_END'),
    evidence.pausedReplay,
  );
  await action('tab.close');
}

const COLD_INPUT_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.once('data', () => {
  let text = '';
  for (let i = 0; i < 400; i += 1) text += 'COLD ' + String(i).padStart(4, '0') + '\r\n';
  out(text + 'COLD_END\r\n');
});
`;

async function checkColdInputBeforeArm(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name, args) =>
    cdp.evaluate(
      `window.__plug.dispatchAction(${JSON.stringify(name)}${args === undefined ? '' : `, ${JSON.stringify(args)}`})`,
    );
  const wrapSel = (address) => `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Cold Input' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Cold Input'`, { label: 'cold input Space' });
  await installFrameProbe(cdp);
  // The attach frame arms the cold gate faster than a CDP round trip. Use a warm-up pane to
  // hold armColdFirstPaint so the pending state is deterministic; the real wheel below is
  // what cancels the one-shot intent, and the restored arm must not re-gate it.
  const warm = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ['node', '-e', 'setInterval(() => {}, 1000)'],
    });
    return result.terminal.address;
  })()`);
  const warmAddr = JSON.stringify(warm);
  await action('tab.next');
  await cdp.waitFor(`${ctx}.address === ${warmAddr}`, { label: 'cold input warm-up active' });
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${warmAddr})?.attached === true`, {
    label: 'cold input warm-up attached',
  });
  const heldArm = await cdp.evaluate(`(() => {
    const rec = window.__plug.kernel.manager.records.get(${warmAddr});
    if (!rec) return false;
    const proto = Object.getPrototypeOf(rec.surface);
    window.__coldArmProto = proto;
    window.__coldArmOriginal = proto.armColdFirstPaint;
    proto.armColdFirstPaint = function () {};
    return true;
  })()`);
  if (!heldArm) throw new Error('cold input: no warm-up surface to hold');
  const address = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(['node', '-e', COLD_INPUT_FIXTURE])},
    });
    return result.terminal.address;
  })()`);
  const addr = JSON.stringify(address);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, {
    label: 'cold input terminal',
  });
  await cdp.evaluate(`window.__frameProbe.address = ${addr}`);
  await cdp.evaluate(`(() => {
    window.__opacityProbe = [];
    window.__opacityProbeStopped = false;
    const sample = () => {
      const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
      const surface = wrap?.querySelector('.terminal-surface');
      if (surface) window.__opacityProbe.push(getComputedStyle(surface).opacity);
      if (!window.__opacityProbeStopped) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    return true;
  })()`);
  await action('tab.next');
  await cdp.waitFor(`${ctx}.address === ${addr}`, { label: 'cold input tab active' });
  await cdp.waitFor(`!!document.querySelector(${JSON.stringify(`${wrapSel(address)} .terminal-surface`)})`, {
    timeoutMs: 2000,
    label: 'cold input surface mounted',
  });
  const point = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const b = wrap.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })()`);
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.surface?.coldState === 'pending'`, {
    label: 'cold input pending before wheel',
  });
  const preWheel = await cdp.evaluate(`(() => {
    const rec = window.__plug.kernel.manager.records.get(${addr});
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    const surface = wrap?.querySelector('.terminal-surface');
    return {
      state: rec?.surface?.coldState ?? null,
      opacity: surface ? getComputedStyle(surface).opacity : null,
    };
  })()`);
  // The first output is deferred until input; a real wheel before the gate arms owns the
  // viewport, so the first write must not hide or rearm the pane.
  if (point) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: point.x,
      y: point.y,
      deltaX: 0,
      deltaY: -600,
    });
  }
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.surface?.coldState === 'cancelled'`, {
    timeoutMs: 2000,
    label: 'cold wheel before arm cancelled gate',
  });
  await cdp.evaluate(`(() => {
    if (window.__coldArmProto && window.__coldArmOriginal) {
      window.__coldArmProto.armColdFirstPaint = window.__coldArmOriginal;
    }
    return true;
  })()`);
  await cdp.waitFor(`window.__plug.kernel.manager.records.get(${addr})?.attached === true`, {
    label: 'cold input fixture attached',
  });
  await cdp.evaluate(`window.__plug.kernel.manager.focus(${addr})`);
  await sleep(60);
  await cdp.key('x', 'KeyX', 88);
  await cdp.waitFor(
    `(window.__plug.terminalStates().surfaces[${addr}]?.state?.joinedText || '').includes('COLD_END')`,
    { timeoutMs: 5000, label: 'cold input content' },
  );
  await sleep(300);
  const result = await cdp.evaluate(`(() => {
    window.__opacityProbeStopped = true;
    const rec = window.__plug.kernel.manager.records.get(${addr});
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    const gap = w ? w.scrollHeight - w.clientHeight - w.scrollTop : null;
    return {
      state: rec?.surface?.coldState ?? null,
      opacities: window.__opacityProbe.slice(),
      atBottom: gap !== null && gap < 5,
      opacityNow: (() => {
        const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
        const surface = wrap?.querySelector('.terminal-surface');
        return surface ? getComputedStyle(surface).opacity : null;
      })(),
    };
  })()`);
  const settledRows = await cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    return [...wrap.querySelectorAll('.term-row')]
      .filter((row) => {
        const b = row.getBoundingClientRect();
        return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
      })
      .map((row) => row.textContent.trim())
      .filter(Boolean);
  })()`);
  evidence.coldInputBeforeArm = { preWheel, result, settledRows: settledRows?.slice(0, 4) };
  console.log('[cold-input]', JSON.stringify(evidence.coldInputBeforeArm));
  check(
    'coldInputBeforeArmCancelsGate',
    point !== null &&
      preWheel.state === 'pending' &&
      Number(preWheel.opacity) !== 0 &&
      result.state === 'cancelled' &&
      result.opacities.length > 2 &&
      result.opacities.every((value) => Number(value) !== 0) &&
      Number(result.opacityNow) !== 0 &&
      result.atBottom &&
      settledRows !== null &&
      settledRows.includes('COLD_END'),
    evidence.coldInputBeforeArm,
  );
  await cdp.evaluate('window.__frameProbe.stop()');
  await action('tab.close');
}

const ANCHOR_FIXTURE = String.raw`
const out = (s) => process.stdout.write(s);
out('AN_READY\r\n');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', (bytes) => {
  const text = bytes.toString();
  if (text === '1') { out('REP A\r\n'.repeat(150) + 'REP B\r\n'.repeat(150) + 'REP_DONE\r\n'); return; }
  if (text === '2') {
    let block = '';
    for (let i = 0; i < 150; i += 1) block += '\r\n\r\nBLK ' + i + '\r\n';
    out(block + 'BLK_DONE\r\n');
    return;
  }
  if (text === '3') { out('WRAP_HEAD\r\nWRAP_START ' + 'x'.repeat(1200) + ' WRAP_END\r\nWRAP_TAIL\r\nWRAP_DONE\r\n'); return; }
  if (text === '4') {
    let tail = '';
    for (let i = 0; i < 400; i += 1) tail += 'TAIL ' + i + '\r\n';
    out(tail);
    return;
  }
  if (text === '5') {
    let block = '';
    for (let i = 0; i < 2300; i += 1) {
      block += 'FILL ' + i + '\r\n';
      if (i % 50 === 0) block += '\r\n\r\nMARK ' + i + '\r\n';
    }
    out(block + 'CAP_DONE\r\n');
    return;
  }
  if (text === '6') {
    let more = '';
    for (let i = 0; i < 300; i += 1) more += 'MORE ' + i + '\r\n';
    out(more);
    return;
  }
  if (text === '7') {
    let late = '';
    for (let i = 0; i < 120; i += 1) late += 'LATE ' + i + '\r\n';
    out(late + 'LATE_DONE\r\n');
  }
});
`;

async function checkAnchorRobustness(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name, args) =>
    cdp.evaluate(
      `window.__plug.dispatchAction(${JSON.stringify(name)}${args === undefined ? '' : `, ${JSON.stringify(args)}`})`,
    );
  const active = (address) =>
    cdp.waitFor(`${ctx}.address === ${JSON.stringify(address)}`, { label: `active ${address}` });
  const send = (address, text) =>
    cdp.evaluate(
      `window.plug.sendInput(${JSON.stringify(address)}, ${JSON.stringify([...text].map((c) => c.charCodeAt(0)))})`,
    );
  const wrapSel = (address) => `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  const textOf = (address) =>
    `(window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]?.state?.joinedText || '')`;
  const waitText = (address, tag, timeoutMs = 8000) =>
    cdp.waitFor(`${textOf(address)}.includes(${JSON.stringify(tag)})`, {
      timeoutMs,
      label: `${tag} ${address}`,
    });
  const scrollFraction = (address, fraction) => cdp.evaluate(`(() => {
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    if (!w) return false;
    w.scrollTop = Math.floor((w.scrollHeight - w.clientHeight) * ${fraction});
    return true;
  })()`);
  const findRowTop = (address, match, blankBefore = false, fromEnd = false) => cdp.evaluate(`(async () => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    const w = wrap?.querySelector('.wterm');
    if (!w) return null;
    const pattern = new RegExp(${JSON.stringify(match)});
    for (let step = 0; step <= 25; step += 1) {
      const i = ${fromEnd ? '25 - step' : 'step'};
      w.scrollTop = Math.floor((w.scrollHeight - w.clientHeight) * (i / 25));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rows = [...wrap.querySelectorAll('.term-row.term-scrollback-row')];
      for (let j = 0; j < rows.length; j += 1) {
        const following = rows.slice(j + 1, j + 6).map((row) => row.textContent.trim());
        if (${blankBefore ? 'true' : 'false'}) {
          if (rows[j].textContent.trim() || !following.some((text) => pattern.test(text))) continue;
        } else if (!pattern.test(rows[j].textContent.trim())) {
          continue;
        }
        const top = rows[j].getBoundingClientRect().top - w.getBoundingClientRect().top + w.scrollTop;
        w.scrollTop = top;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { top: w.scrollTop, text: rows[j].textContent.trim(), following };
      }
    }
    return null;
  })()`);
  const rowTop = (address, match) => findRowTop(address, match);
  const blankRowTop = (address, nextPattern, fromEnd = false) =>
    findRowTop(address, nextPattern, true, fromEnd);
  const snapshot = (address) => cdp.evaluate(`(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
    const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
    const s = window.__plug.terminalStates().surfaces[${JSON.stringify(address)}];
    if (!w || !s) return null;
    const row = s.state.cell[1];
    const gap = w.scrollHeight - w.clientHeight - w.scrollTop;
    return { top: w.scrollTop, atBottom: gap < 5, rows: s.state.scrollbackCount, instance: s.instanceId };
  })()`);
  const rawRows = (address) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const wr = wrap.getBoundingClientRect();
    return [...wrap.querySelectorAll('.term-row')]
      .filter((r) => {
        const b = r.getBoundingClientRect();
        return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
      })
      .map((r) => r.textContent.trim());
  })()`);
  const tabAway = async (address) => {
    await action('tab.prev');
    await cdp.waitFor(`${ctx}.address !== ${JSON.stringify(address)}`, { label: 'anchor fixture hidden' });
  };
  const tabBack = async (address) => {
    await action('tab.next');
    await active(address);
    await sleep(350);
  };
  const closeCase = async (address) => {
    await action('tab.close');
    await cdp.waitFor(`${ctx}.address !== ${JSON.stringify(address)}`, { label: 'anchor case closed' });
  };
  const openCase = async (label) => {
    const address = await cdp.evaluate(`(async () => {
      const { spaceEntry, machine } = ${ctx};
      const result = await window.plug.action('tab.new', {
        spaceId: spaceEntry.space.id,
        machine,
        argv: ${JSON.stringify(['node', '-e', ANCHOR_FIXTURE])},
      });
      return result.terminal.address;
    })()`);
    const addr = JSON.stringify(address);
    await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${addr})`, {
      label: `anchor fixture ${label}`,
    });
    await action('tab.next');
    await active(address);
    await waitText(address, 'AN_READY');
    await cdp.waitFor(`(() => {
      const record = window.__plug.kernel.manager.records.get(${addr});
      return record?.surface.element.checkVisibility({opacityProperty:true}) && !record.scrollRestore;
    })()`, { label: 'anchor fixture visible before scrolling' });
    return address;
  };

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Anchor Space' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Anchor Space'`, { label: 'anchor Space' });

  // Repeated non-empty rows: an unchanged remount must keep the same occurrence.
  let address = await openCase('repeated');
  try {
    await send(address, '1');
    await waitText(address, 'REP_DONE');
    // The parser can finish before WTerm has committed its scrollback height.
    await cdp.waitFor(`(() => {
      const w = document.querySelector(${JSON.stringify(`${wrapSel(address)} .wterm`)});
      return w?.textContent.includes('REP_DONE') && w.scrollHeight > 2 * w.clientHeight;
    })()`, { label: 'repeated rows rendered before scrolling' });
    if (!await scrollFraction(address, 0.45)) throw Error('Repeated row viewport disappeared');
    await sleep(160);
    const before = await snapshot(address);
    const rowsBefore = await rawRows(address);
    await tabAway(address);
    await tabBack(address);
    const after = await snapshot(address);
    const rowsAfter = await rawRows(address);
    check(
      'anchorKeepsRepeatedRows',
      before !== null &&
        after !== null &&
        !after.atBottom &&
        Math.abs(after.top - before.top) <= 1 &&
        rowsBefore !== null &&
        rowsAfter !== null &&
        rowsBefore.slice(0, 4).join('|') === rowsAfter.slice(0, 4).join('|'),
      { before, after, rowsBefore: rowsBefore?.slice(0, 4), rowsAfter: rowsAfter?.slice(0, 4) },
    );
  } finally {
    await closeCase(address);
  }

  // Blank rows plus a hidden width change: the blank anchor must survive reflow.
  address = await openCase('blank');
  try {
    await send(address, '2');
    await waitText(address, 'BLK_DONE');
    await sleep(200);
    const placed = await blankRowTop(address, 'BLK \\d+');
    await sleep(160);
    const before = await snapshot(address);
    const rowsBefore = await rawRows(address);
    const markerBefore = rowsBefore?.find((text) => /^BLK \d+/.test(text)) ?? null;
    await tabAway(address);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 780,
      height: 640,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);
    await tabBack(address);
    const after = await snapshot(address);
    const rowsAfter = await rawRows(address);
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await sleep(300);
    check(
      'anchorKeepsBlankRowsAcrossHiddenReflow',
      placed !== null &&
        before !== null &&
        after !== null &&
        !after.atBottom &&
        after.instance === before.instance &&
        rowsAfter !== null &&
        rowsAfter[0] === '' &&
        markerBefore !== null &&
        rowsAfter.includes(markerBefore),
      { placed, before, after, rowsBefore: rowsBefore?.slice(0, 6), rowsAfter: rowsAfter?.slice(0, 6) },
    );
  } finally {
    await closeCase(address);
  }

  // A long wrapped line while the tab is hidden must not be treated as evicted.
  address = await openCase('wrapped');
  try {
    await send(address, '3');
    await waitText(address, 'WRAP_DONE');
    await send(address, '4');
    await waitText(address, 'TAIL 399');
    await sleep(200);
    const placed = await rowTop(address, 'WRAP_HEAD');
    await sleep(160);
    const before = await snapshot(address);
    const rowsBefore = await rawRows(address);
    await tabAway(address);
    // Force the hidden emulator itself to reflow, not just the pane on return.
    await cdp.evaluate(`(() => {
      const rec = window.__plug.kernel.manager.records.get(${JSON.stringify(address)});
      rec.surface.resize(42, 32);
      return true;
    })()`);
    await sleep(250);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 700,
      height: 620,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);
    await tabBack(address);
    const after = await snapshot(address);
    const rowsAfter = await rawRows(address);
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await sleep(300);
    check(
      'anchorKeepsWrappedLineAcrossHiddenReflow',
      placed !== null &&
        before !== null &&
        after !== null &&
        !after.atBottom &&
        after.instance === before.instance &&
        rowsAfter !== null &&
        rowsAfter.includes('WRAP_HEAD') &&
        rowsAfter.some((text) => text.startsWith('WRAP_START')) &&
        rowsAfter.includes('WRAP_TAIL'),
      { placed, before, after, rowsBefore: rowsBefore?.slice(0, 6), rowsAfter: rowsAfter?.slice(0, 20) },
    );
  } finally {
    await closeCase(address);
  }

  // Blank rows with eviction at the retained-history cap: real eviction, not a stale pixel.
  address = await openCase('eviction');
  try {
    await send(address, '5');
    await waitText(address, 'CAP_DONE', 20000);
    await sleep(400);
    const placed = await blankRowTop(address, 'MARK \\d+', true);
    await sleep(160);
    const before = await snapshot(address);
    const rowsBefore = await rawRows(address);
    await tabAway(address);
    await send(address, '6');
    await waitText(address, 'MORE 299', 10000);
    await sleep(500);
    await tabBack(address);
    const after = await snapshot(address);
    const rowsAfter = await rawRows(address);
    check(
      'anchorSurvivesEvictionAtHistoryCap',
      placed !== null &&
        before !== null &&
        after !== null &&
        !after.atBottom &&
        before.instance === after.instance &&
        after.rows >= 1950 &&
        rowsBefore !== null &&
        rowsAfter !== null &&
        rowsBefore.slice(0, 6).join('|') === rowsAfter.slice(0, 6).join('|'),
      { placed, before, after, rowsBefore: rowsBefore?.slice(0, 6), rowsAfter: rowsAfter?.slice(0, 6) },
    );
  } finally {
    await closeCase(address);
  }

  // Reconnect while hidden must resume the retained history anchor, not rows-from-bottom.
  address = await openCase('hidden-reconnect');
  try {
    await send(address, '2');
    await waitText(address, 'BLK_DONE');
    await sleep(200);
    const placed = await rowTop(address, '^BLK 42$');
    await sleep(160);
    const before = await snapshot(address);
    const rowsBefore = await rawRows(address);
    await tabAway(address);
    await cdp.evaluate(`window.plug.detachTerminal(${JSON.stringify(address)})`);
    await cdp.evaluate(`(() => {
      const rec = window.__plug.kernel.manager.records.get(${JSON.stringify(address)});
      rec.attached = false;
      rec.streamMeta = null;
      rec.focusSent = null;
      rec.attachInFlight = false;
      return true;
    })()`);
    await cdp.evaluate(
      `window.__plug.kernel.manager.attachStream(window.__plug.kernel.manager.records.get(${JSON.stringify(address)}))`,
    );
    await cdp.waitFor(
      `window.__plug.kernel.manager.records.get(${JSON.stringify(address)})?.attached === true`,
      { timeoutMs: 8000, label: 'hidden reconnect attached' },
    );
    await tabBack(address);
    const idleAfter = await snapshot(address);
    const rowsIdle = await rawRows(address);
    check(
      'hiddenReconnectIdleRestoresHistory',
      placed !== null &&
        before !== null &&
        idleAfter !== null &&
        !idleAfter.atBottom &&
        before.instance === idleAfter.instance &&
        rowsBefore !== null &&
        rowsIdle !== null &&
        rowsBefore.slice(0, 4).join('|') === rowsIdle.slice(0, 4).join('|'),
      { placed, before, idleAfter, rowsBefore: rowsBefore?.slice(0, 4), rowsIdle: rowsIdle?.slice(0, 4) },
    );
    await tabAway(address);
    await send(address, '7');
    await waitText(address, 'LATE_DONE');
    await sleep(300);
    await tabBack(address);
    const after = await snapshot(address);
    const rowsAfter = await rawRows(address);
    check(
      'hiddenReconnectKeepsHistoryAnchor',
      placed !== null &&
        before !== null &&
        after !== null &&
        !after.atBottom &&
        before.instance === after.instance &&
        rowsBefore !== null &&
        rowsAfter !== null &&
        rowsBefore.slice(0, 4).join('|') === rowsAfter.slice(0, 4).join('|'),
      { placed, before, after, rowsBefore: rowsBefore?.slice(0, 4), rowsAfter: rowsAfter?.slice(0, 4) },
    );
  } finally {
    await closeCase(address);
  }
}

async function checkViewportFocusOwnership(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  const action = (name, args) =>
    cdp.evaluate(
      `window.__plug.dispatchAction(${JSON.stringify(name)}${args === undefined ? '' : `, ${JSON.stringify(args)}`})`,
    );
  const active = (address) =>
    cdp.waitFor(`${ctx}.address === ${JSON.stringify(address)}`, { label: `active ${address}` });
  const wrapSel = (address) => `.plug-terminal-wrap[data-plug-terminal-address="${address}"]`;
  const textOf = (address) =>
    `(window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]?.state?.joinedText || '')`;
  const waitText = (address, tag, timeoutMs = 8000) =>
    cdp.waitFor(`${textOf(address)}.includes(${JSON.stringify(tag)})`, {
      timeoutMs,
      label: `${tag} ${address}`,
    });
  const send = (address, text) =>
    cdp.evaluate(
      `window.plug.sendInput(${JSON.stringify(address)}, ${JSON.stringify([...text].map((c) => c.charCodeAt(0)))})`,
    );
  const querySeq = new Map();
  const countsOf = async (address) => {
    const n = (querySeq.get(address) ?? 0) + 1;
    querySeq.set(address, n);
    await send(address, 'q');
    await cdp.waitFor(`${textOf(address)}.includes(${JSON.stringify(`Q${n}:`)})`, {
      label: `focus counters ${address} ${n}`,
    });
    return cdp.evaluate(`(() => {
      const text = ${textOf(address)};
      const match = text.match(/Q${n}:(\\d+),(\\d+),(\\d+),(\\d+)!/);
      return match ? { in: Number(match[1]), out: Number(match[2]) } : null;
    })()`);
  };
  const activeIn = (address) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    return !!(wrap && document.activeElement && wrap.contains(document.activeElement));
  })()`);
  const panePoint = (address) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    if (!wrap) return null;
    const b = wrap.getBoundingClientRect();
    return { x: b.x + Math.min(120, b.width / 3), y: b.y + Math.min(60, b.height / 3) };
  })()`);
  const headerPoint = (address) => cdp.evaluate(`(() => {
    const wrap = document.querySelector(${JSON.stringify(wrapSel(address))});
    const header = wrap?.closest('.plug-pane')?.querySelector('.plug-pane-header');
    if (!header) return null;
    const b = header.getBoundingClientRect();
    return { x: b.x + Math.min(40, b.width / 3), y: b.y + b.height / 2 };
  })()`);
  const clickAt = async (point) => {
    if (!point) throw new Error('no focus click target');
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: point.x,
      y: point.y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: point.x,
      y: point.y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  };
  const recordOf = (address) => `window.__plug.kernel.manager.records.get(${JSON.stringify(address)})`;

  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Focus Owners' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Focus Owners'`, { label: 'focus owner Space' });
  const a = await cdp.evaluate(`(async () => {
    const { spaceEntry, machine } = ${ctx};
    const result = await window.plug.action('tab.new', {
      spaceId: spaceEntry.space.id,
      machine,
      argv: ${JSON.stringify(['node', '-e', FOCUS_FIXTURE])},
    });
    return result.terminal.address;
  })()`);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some((t) => t.address === ${JSON.stringify(a)})`, {
    label: 'focus owner fixture A',
  });
  await action('tab.next');
  await active(a);
  await waitText(a, 'FV_READY');
  await action('pane.split:right', { argv: ['node', '-e', FOCUS_FIXTURE] });
  await cdp.waitFor(`document.querySelectorAll('.plug-workspace .plug-terminal-wrap').length >= 2`, {
    label: 'focus owner split',
  });
  const b = await cdp.evaluate(`${ctx}.address`);
  check('focusOwnerSplitCreated', b !== a, { a, b });
  await cdp.waitFor(`!!(window.__plug.terminalStates().surfaces[${JSON.stringify(b)}]?.attached)`, {
    label: 'focus owner fixture B attached',
  });
  await waitText(b, 'FV_READY');
  await sleep(250);

  await clickAt(await panePoint(a));
  await active(a);
  await sleep(200);
  const tabBefore = { a: await countsOf(a), b: await countsOf(b) };
  await action('tab.prev');
  await cdp.waitFor(`${ctx}.address !== ${JSON.stringify(a)}`, { label: 'focus owner tab hidden' });
  await action('tab.next');
  await active(a);
  await sleep(400);
  const tabAfter = { a: await countsOf(a), b: await countsOf(b) };
  check(
    'splitTabReturnFocusesOnlyActivePane',
    tabBefore.a !== null &&
      tabBefore.b !== null &&
      tabAfter.a !== null &&
      tabAfter.b !== null &&
      tabAfter.a.in - tabBefore.a.in === 1 &&
      tabAfter.b.in === tabBefore.b.in &&
      (await activeIn(a)),
    { tabBefore, tabAfter },
  );

  const headerBefore = await countsOf(a);
  await clickAt(await headerPoint(a));
  await active(a);
  await sleep(200);
  const headerAfter = await countsOf(a);
  check(
    'samePaneHeaderKeepsFocusState',
    headerBefore !== null &&
      headerAfter !== null &&
      headerAfter.in === headerBefore.in &&
      headerAfter.out === headerBefore.out &&
      (await activeIn(a)),
    { headerBefore, headerAfter },
  );

  // A late attach after a real selection gesture released must not steal focus back.
  await clickAt(await panePoint(b));
  await active(b);
  await sleep(150);
  await clickAt(await panePoint(a));
  await active(a);
  await sleep(200);
  const lateBefore = await countsOf(b);
  await cdp.evaluate(`(() => {
    const rec = ${recordOf(b)};
    rec.attached = false;
    rec.streamMeta = null;
    rec.focusSent = null;
    rec.attachInFlight = false;
    return true;
  })()`);
  await cdp.evaluate(`${recordOf(b)} && window.__plug.kernel.manager.attachStream(${recordOf(b)})`);
  await cdp.waitFor(`${recordOf(b)}?.attached === true`, { timeoutMs: 8000, label: 'late attach finished' });
  await sleep(400);
  const lateB = await countsOf(b);
  check(
    'lateAttachAfterGestureDoesNotStealFocus',
    lateB !== null && lateBefore !== null && lateB.in === lateBefore.in && (await activeIn(a)),
    { lateA: await countsOf(a), lateBefore, lateB },
  );

  await clickAt(await panePoint(a));
  await active(a);
  await sleep(250);
  const reconnectBefore = await countsOf(a);
  const instanceBefore = await cdp.evaluate(
    `window.__plug.terminalStates().surfaces[${JSON.stringify(a)}].instanceId`,
  );
  await action('terminal.reattach');
  await cdp.waitFor(
    `window.__plug.terminalStates().surfaces[${JSON.stringify(a)}] && window.__plug.terminalStates().surfaces[${JSON.stringify(a)}].instanceId !== ${JSON.stringify(instanceBefore)}`,
    { timeoutMs: 10000, label: 'focus owner reattached' },
  );
  await sleep(800);
  const reconnectAfter = await countsOf(a);
  check(
    'reconnectSyncsFocusOnFreshChannel',
    reconnectBefore !== null &&
      reconnectAfter !== null &&
      reconnectAfter.in - reconnectBefore.in === 1 &&
      (await activeIn(a)),
    { reconnectBefore, reconnectAfter, instanceBefore },
  );

  await action('tab.close');
}

async function checkSplitDownDirection(cdp) {
  const ctx = 'window.__plug.kernel.getActiveContext()';
  await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Split Down' })`);
  await cdp.waitFor(`${ctx}.spaceEntry?.space.name === 'QA Split Down'`, {
    timeoutMs: 10000,
    label: 'split-down Space',
  });
  await cdp.waitFor(`document.querySelectorAll('[data-plug-pane-id]').length === 1`, {
    label: 'single split-down pane',
  });
  await cdp.evaluate(`window.__plug.dispatchAction('pane.split:down')`);
  await cdp.waitFor(`document.querySelectorAll('[data-plug-pane-id]').length === 2`, {
    timeoutMs: 10000,
    label: 'split-down second pane',
  });
  await sleep(250);
  const layout = await cdp.evaluate(`(() => {
    const panes = [...document.querySelectorAll('[data-plug-pane-id]')].map((el) => {
      const rect = el.getBoundingClientRect();
      return { id: el.dataset.plugPaneId, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
    const splits = [...document.querySelectorAll('.plug-split')].map((el) => ({
      className: el.className,
      flexDirection: getComputedStyle(el).flexDirection,
    }));
    return { panes, splits };
  })()`);
  const [first, second] = layout.panes;
  check(
    'splitDownStacksPanesVertically',
    first !== undefined &&
      second !== undefined &&
      Math.abs(first.x - second.x) < 2 &&
      Math.abs(first.width - second.width) < 2 &&
      second.y >= first.y + first.height - 2 &&
      layout.splits.some(
        (split) => split.className.includes('column') && split.flexDirection === 'column',
      ),
    layout,
  );
}

async function main() {
  const run = prepareRun({ prefix: 'plug-qa' });
  const viewport = process.argv.includes('--terminal-viewport');
  if (viewport) run.env.PLUG_BACKGROUND_TEST ??= '1';
  let iso = null;
  let host = null;
  try {
    // Invalid theme fixture (passes discovery, fails runtime validation).
    fs.mkdirSync(join(run.appHome, 'themes'), { recursive: true });
    const badThemePath = join(run.appHome, 'themes', 'qa-broken.json');
    fs.writeFileSync(
      badThemePath,
      JSON.stringify({ ...JSON.parse(fs.readFileSync(join(appDir, 'packages/default-bundle/themes/dark.json'), 'utf8')), name: 'QA Broken', background: 'not-a-color' }),
    );
    iso = await startIsolatedCore(run);
    host = await launchApp(run, { testMode: true, windowState: viewport ? join(run.runDir, 'window-state.json') : undefined });
    const cdp = host.cdp;

    await cdp.waitFor(`!!document.querySelector('.plug-titlebar') && !!document.querySelector('.plug-shell')`, {
      timeoutMs: 15000,
      label: 'default shell + titlebar',
    });

    if (viewport) {
      await checkColdStart(cdp);
      await checkColdGateGesture(cdp);
      await checkPausedReplay(cdp);
      await checkColdInputBeforeArm(cdp);
      await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Other Space' })`);
      await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Viewport Space' })`);
      await cdp.waitFor(`window.__plug.kernel.getActiveContext().spaceEntry?.space.name === 'QA Viewport Space'`, { label: 'viewport fixture Space' });
      await checkTerminalViewport(cdp, run);
      await checkViewportFocus(cdp);
      await checkAnchorRobustness(cdp);
      await checkViewportFocusOwnership(cdp);
      await checkSplitDownDirection(cdp);
      const pass = Object.values(checks).every((v) => v === true);
      const report = {
        checkedAt: new Date().toISOString(),
        runId: run.runId,
        pass,
        checks,
        evidence,
        versions: iso.versions,
      };
      const file = writeReport('qa-terminal-viewport.json', report);
      console.log(JSON.stringify({ pass, checks }, null, 2));
      console.log('Report:', file);
      if (!pass) process.exitCode = 1;
      return;
    }

    // Modern titlebar + requested divider/label cleanup.
    const chrome = await cdp.evaluate(`(() => {
      const cs = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el) : null; };
      return {
        titlebar: !!document.querySelector('.plug-titlebar'),
        titlebarButtons: [...document.querySelectorAll('.plug-titlebar-btn')].map((b) => b.getAttribute('aria-label')),
        searchLogo: (() => { const img = document.querySelector('.plug-search-logo'); return img ? { src: img.getAttribute('src'), complete: img.complete, width: img.naturalWidth, height: img.naturalHeight } : null; })(),
        topRow: (() => { const side = document.querySelector('.plug-sidebar-top')?.getBoundingClientRect(); const top = document.querySelector('.plug-topbar')?.getBoundingClientRect(); const win = document.querySelector('.plug-titlebar')?.getBoundingClientRect(); const tabs = document.querySelector('.plug-topbar .plug-tabs')?.getBoundingClientRect(); return side && top && win ? { sideTop: side.top, sideHeight: side.height, topTop: top.top, topHeight: top.height, winTop: win.top, winHeight: win.height, winRight: win.left, tabsRight: tabs?.right || 0 } : null; })(),
        favicon: document.querySelector('link[rel="icon"]')?.getAttribute('href') || '',
        statusbar: !!document.querySelector('.plug-statusbar'),
        topbarRight: !!document.querySelector('.plug-topbar-right'),
        sidebarBorderRight: cs('.plug-sidebar')?.borderRightWidth || '',
        topbarBorderBottom: cs('.plug-topbar')?.borderBottomWidth || '',
        spacesAgentsDivider: !!document.querySelector('.plug-sidebar-split'),
        spacesAgentsDividerLine: (() => { const el = document.querySelector('.plug-sidebar-split'); return el ? { height: getComputedStyle(el, '::after').height, color: getComputedStyle(el, '::after').backgroundColor } : null; })(),
        notesPlugin: !!document.querySelector('.plug-notes'),
        pluginCount: window.__plug.getState().mods.plugins.length,
        shortcutsButton: [...document.querySelectorAll('button')].some((b) => /shortcut/i.test((b.getAttribute('title') || '') + ' ' + b.textContent)),
        scrollbar: getComputedStyle(document.documentElement).getPropertyValue('--plug-scrollbar').trim(),
        scrollbarHover: getComputedStyle(document.documentElement).getPropertyValue('--plug-scrollbar-hover').trim(),
        resize: getComputedStyle(document.documentElement).getPropertyValue('--plug-resize').trim(),
        resizeHover: getComputedStyle(document.documentElement).getPropertyValue('--plug-resize-hover').trim(),
        rootResize: document.querySelector('.plug-root')?.style.getPropertyValue('--plug-resize') || '',
        sidebarIndicator: (() => { const el = document.querySelector('.plug-sidebar-resize'); return el ? getComputedStyle(el, '::after').width : ''; })(),
      };
    })()`);
    check('titlebarCustom', chrome.titlebar && chrome.titlebarButtons.includes('Minimize') && chrome.titlebarButtons.includes('Maximize') && chrome.titlebarButtons.includes('Close'), chrome);
    check('brandLogoLoaded', /(^|\/)icon\.png$/.test(chrome.searchLogo?.src || '') && chrome.searchLogo?.complete === true && chrome.searchLogo?.width === 256 && chrome.searchLogo?.height === 256 && /(^|\/)icon\.png$/.test(chrome.favicon || ''), chrome);
    check('unifiedTopRow', !!chrome.topRow && Math.abs(chrome.topRow.sideTop) <= 1 && Math.abs(chrome.topRow.sideTop - chrome.topRow.topTop) <= 1 && Math.abs(chrome.topRow.sideHeight - chrome.topRow.topHeight) <= 1 && chrome.topRow.winTop === 0 && chrome.topRow.winHeight === chrome.topRow.sideHeight && chrome.topRow.tabsRight <= chrome.topRow.winRight - 2, chrome.topRow);
    check('noBottomStatusBar', !chrome.statusbar, chrome);
    check('noTopRightLabel', !chrome.topbarRight, chrome);
    check('noSideMainDivider', chrome.sidebarBorderRight === '0px', chrome);
    check('noTabsDivider', chrome.topbarBorderBottom === '0px', chrome);
    check('spacesAgentsDividerKept', chrome.spacesAgentsDivider && chrome.spacesAgentsDividerLine?.height === '1px' && chrome.spacesAgentsDividerLine?.color !== 'rgba(0, 0, 0, 0)', chrome);
    check('notesPluginRemoved', !chrome.notesPlugin, chrome);
    check('noShortcutHelper', !chrome.shortcutsButton, chrome);
    check('scrollbarThemeTokens', !!chrome.scrollbar && !!chrome.scrollbarHover && !!chrome.resize && !!chrome.resizeHover && !!chrome.rootResize, chrome);
    check('thinSidebarResizeIndicator', chrome.sidebarIndicator === '1px', chrome);

    // The sidebar toggle command remains available from keyboard shortcuts and the palette.
    await cdp.evaluate(`window.__plug.kernel.getApi().dispatchAction('sidebar.toggle')`);
    await cdp.waitFor(`!!document.querySelector('.plug-sidebar.collapsed')`, { label: 'sidebar collapsed to rail' });
    await cdp.evaluate(`window.__plug.kernel.getApi().dispatchAction('sidebar.toggle')`);
    await cdp.waitFor(`!document.querySelector('.plug-sidebar.collapsed') && !!document.querySelector('.plug-search-trigger')`, { label: 'sidebar expanded' });
    check('sidebarCollapseToggle', true);

    // The Spaces/Agents divider is a real vertical splitter, not just a border.
    const splitResize = await cdp.evaluate(`(async () => {
      const split = document.querySelector('.plug-sidebar-split');
      const spaces = document.querySelector('.plug-sidebar-panel.spaces');
      const agents = document.querySelector('.plug-sidebar-panel.agents');
      if (!split || !spaces || !agents) return null;
      const panel = split.parentElement;
      const rect = split.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const before = { spaces: spaces.getBoundingClientRect().height, agents: agents.getBoundingClientRect().height };
      const waitFrame = () => new Promise(requestAnimationFrame);
      split.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientY: rect.top + rect.height / 2 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: panelRect.top + panelRect.height * 0.72 }));
      await waitFrame();
      const down = { spaces: spaces.getBoundingClientRect().height, agents: agents.getBoundingClientRect().height };
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: panelRect.top + panelRect.height * 0.36 }));
      await waitFrame();
      const up = { spaces: spaces.getBoundingClientRect().height, agents: agents.getBoundingClientRect().height };
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: rect.top + rect.height / 2 }));
      await waitFrame();
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: rect.top + rect.height / 2 }));
      return { before, down, up };
    })()`);
    check('spacesAgentsResizableBothWays', !!splitResize && splitResize.down.spaces > splitResize.before.spaces + 20 && splitResize.up.spaces < splitResize.before.spaces - 20 && splitResize.down.agents < splitResize.before.agents - 20 && splitResize.up.agents > splitResize.before.agents + 20, splitResize);

    // Default command palette opens from the sidebar search trigger and Escape closes it.
    await cdp.evaluate(`document.querySelector('.plug-search-trigger')?.click()`);
    await cdp.waitFor(`!!document.querySelector('.plug-palette') && !!document.querySelector('.plug-palette-input')`, { label: 'default palette open' });
    const paletteInfo = await cdp.evaluate(`({ items: document.querySelectorAll('.plug-palette-item').length, activeInInput: document.activeElement?.classList.contains('plug-palette-input') || false })`);
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await cdp.waitFor(`!document.querySelector('.plug-palette') && !window.__plug.getState().overlay`, { label: 'default palette closed by Escape' });
    check('defaultPaletteOpensAndEscapes', paletteInfo.items > 3, paletteInfo);

    // Window controls (maximize/restore) through the preload bridge.
    const winA = await cdp.evaluate(`window.plug.windowToggleMaximize()`);
    await sleep(250);
    const winB = await cdp.evaluate(`window.plug.windowToggleMaximize()`);
    await sleep(250);
    const winC = await cdp.evaluate(`window.plug.isWindowMaximized()`);
    check('windowMaximizeToggle', winA?.ok === true && winB?.ok === true && winC?.maximized === false, { winA, winB, winC });

    // Settings tabs — every tab must render without crashing the layout (regression for mods hint backticks).
    // Open Settings through the sidebar gear button.
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /Settings/.test((x.getAttribute('title') || '') + ' ' + x.textContent)); b?.click(); return !!b; })()`);
    await cdp.waitFor(`!!document.querySelector('.plug-modal.settings-modal')`, { label: 'settings modal' });
    const tabs = ['Appearance', 'Plugins', 'Machines', 'Key Bindings', 'About'];
    const tabResults = [];
    for (const label of tabs) {
      const clicked = await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-settings-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b; })()`);
      await sleep(180);
      const info = await cdp.evaluate(`({ title: document.querySelector('.plug-settings-head-title')?.textContent || '', body: document.querySelector('.plug-modal.settings-modal .plug-settings-content')?.textContent || '', recovery: !!document.querySelector('.plug-recovery'), tab: document.querySelector('.plug-settings-tab.active')?.textContent?.trim() || '' })`);
      tabResults.push({ label, clicked, title: info.title, bodyLen: info.body.length, recovery: info.recovery, tab: info.tab });
      check(`settingsTab:${label}`, clicked && info.title === 'Settings' && info.body.length > 20 && !info.recovery && info.tab === label, info);
    }
    // Appearance: switch theme and restore; no crash.
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-settings-tab')].find((x) => x.textContent.trim() === 'Appearance'); b?.click(); })()`);
    await sleep(150);
    const selectByValue = async (value) => cdp.evaluate(`(() => { const sel = [...document.querySelectorAll('.plug-modal.settings-modal select')].find((s) => [...s.options].some((o) => o.value === ${JSON.stringify(value)})); if (!sel) return false; const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(sel, ${JSON.stringify(value)}); sel.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await selectByValue('light');
    await cdp.waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--plug-accent').trim() === '#1f6fd6'`, { label: 'light theme applied' });
    const lightScrollbar = await cdp.evaluate(`({ thumb: getComputedStyle(document.documentElement).getPropertyValue('--plug-scrollbar').trim(), hover: getComputedStyle(document.documentElement).getPropertyValue('--plug-scrollbar-hover').trim(), resize: getComputedStyle(document.documentElement).getPropertyValue('--plug-resize').trim() })`);
    await selectByValue('dark');
    await cdp.waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--plug-accent').trim() === '#58a6ff'`, { label: 'dark theme restored' });
    const darkScrollbar = await cdp.evaluate(`({ thumb: getComputedStyle(document.documentElement).getPropertyValue('--plug-scrollbar').trim(), hover: getComputedStyle(document.documentElement).getPropertyValue('--plug-scrollbar-hover').trim(), resize: getComputedStyle(document.documentElement).getPropertyValue('--plug-resize').trim() })`);
    check('themeSwitchLightDark', true);
    check('scrollbarThemeFollowsTheme', lightScrollbar.thumb !== darkScrollbar.thumb && lightScrollbar.hover !== darkScrollbar.hover && lightScrollbar.resize !== darkScrollbar.resize, { lightScrollbar, darkScrollbar });

    // Machines: empty submission shows validation instead of connecting.
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-settings-tab')].find((x) => x.textContent.trim() === 'Machines'); b?.click(); })()`);
    await sleep(150);
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-modal.settings-modal .plug-btn.primary')].find((x) => /Add machine/.test(x.textContent)); b?.click(); return !!b; })()`);
    await cdp.waitFor(`[...document.querySelectorAll('.plug-modal.settings-modal .plug-error-line')].some((x) => /Enter an SSH target/.test(x.textContent))`, { label: 'machine validation error' });
    check('machinesTabValidation', true);

    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-settings-tab')].find((x) => x.textContent.trim() === 'Appearance'); b?.click(); })()`);
    await sleep(150);
    const appearanceTab = await cdp.evaluate(`({ text: document.querySelector('.plug-modal.settings-modal .plug-settings-content')?.textContent || '', choices: [...document.querySelectorAll('.plug-appearance-picker option')].map((x) => x.textContent) })`);
    const settingsNavCount = await cdp.evaluate("document.querySelectorAll('.plug-settings-tab').length");
    await cdp.screenshot(join(resultsDir, 'qa-settings-categories.png'));
    await cdp.evaluate(`(() => { const input = document.querySelector('.plug-settings-search-input'); if (!input) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, 'zoom'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await cdp.waitFor(`[...document.querySelectorAll('.plug-settings-result')].some((x) => /Zoom/.test(x.textContent))`, { label: 'settings search results' });
    const searchInfo = await cdp.evaluate(`({ results: [...document.querySelectorAll('.plug-settings-result')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()), navVisible: document.querySelectorAll('.plug-settings-tab').length })`);
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-settings-result')].find((x) => /Zoom/.test(x.textContent)); b?.click(); return !!b; })()`);
    await sleep(150);
    const searchAfter = await cdp.evaluate(`({ query: document.querySelector('.plug-settings-search-input')?.value || '', active: document.querySelector('.plug-settings-tab.active')?.textContent?.trim() || '' })`);
    check('settingsSearchFindsAndNavigates', searchInfo.results.some((r) => /Zoom/.test(r)) && searchInfo.navVisible === settingsNavCount && searchAfter.query === '' && searchAfter.active === 'Appearance', { searchInfo, searchAfter });
    check('settingsAppearancePickers', /Layout/.test(appearanceTab.text) && /Theme/.test(appearanceTab.text) && /Default/.test(appearanceTab.text) && /Minimal|Terminals/.test(appearanceTab.text), appearanceTab);
    await cdp.screenshot(join(resultsDir, 'qa-settings-mods.png'));

    // Key bindings live in Settings and app.help deep-links there.
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await cdp.waitFor(`!window.__plug.getState().overlay`, { label: 'settings closed by Escape' });
    check('escapeClosesSettings', true);
    await cdp.evaluate(`window.__plug.dispatchAction('app.help')`);
    await cdp.waitFor(`window.__plug.getState().overlay === 'settings:keys' && !!document.querySelector('.plug-modal.settings-modal')`, { label: 'key bindings settings' });
    await sleep(150);
    const keysTab = await cdp.evaluate(`({ text: document.querySelector('.plug-modal.settings-modal .plug-settings-content')?.textContent || '', active: document.querySelector('.plug-settings-tab.active')?.textContent?.trim() || '' })`);
    check('keyBindingsLiveInSettings', keysTab.active === 'Key Bindings' && /Restore defaults/.test(keysTab.text) && !/keys\.json/.test(keysTab.text) && /Command palette/.test(keysTab.text), { active: keysTab.active, sample: keysTab.text.slice(0, 200) });
    await cdp.screenshot(join(resultsDir, 'qa-settings-keys.png'));
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await cdp.waitFor(`!window.__plug.getState().overlay`, { label: 'keys closed' });

    // Theme rollback on invalid theme.
    const beforeTheme = await cdp.evaluate(`({ id: window.__plug.getState().themeId, setting: window.__plug.getState().settings.theme })`);
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'qa-broken' })`);
    await sleep(600);
    const afterTheme = await cdp.evaluate(`({ id: window.__plug.getState().themeId, setting: window.__plug.getState().settings.theme, recovery: !!document.querySelector('.plug-recovery') })`);
    check('brokenThemeRollsBack', !afterTheme.recovery && afterTheme.id !== 'qa-broken' && afterTheme.setting !== 'qa-broken', { beforeTheme, afterTheme });
    try { fs.unlinkSync(badThemePath); } catch {}
    await cdp.evaluate(`window.__plug.refreshMods()`);
    await sleep(500);

    // Layout switch from Settings -> minimal; overlay must close and minimal must handle shortcuts visibly.
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /Settings/.test((x.getAttribute('title') || '') + ' ' + x.textContent)); b?.click(); })()`);
    await cdp.waitFor(`!!document.querySelector('.plug-modal.settings-modal')`, { label: 'settings open 2' });
    await cdp.evaluate(`(() => { const tab = [...document.querySelectorAll('.plug-settings-tab')].find((x) => x.textContent.trim() === 'Appearance'); tab?.click(); return !!tab; })()`);
    await sleep(180);
    await cdp.evaluate(`(() => { const sel = document.querySelector('.plug-modal.settings-modal select'); if (!sel) return false; const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(sel, 'minimal'); sel.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await cdp.waitFor(`!!document.querySelector('.plug-minimal') && !window.__plug.getState().overlay`, { label: 'minimal layout with closed overlay' });
    check('layoutSwitchClosesOverlay', true);
    await cdp.evaluate(`window.__plug.dispatchAction('app.palette')`);
    await cdp.waitFor(`!!document.querySelector('.plug-minimal-palette')`, { label: 'minimal palette visible' });
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await cdp.waitFor(`!window.__plug.getState().overlay && !document.querySelector('.plug-minimal-palette')`, { label: 'minimal palette closed' });
    check('minimalPaletteVisibleAndEscape', true);
    await cdp.evaluate(`window.__plug.dispatchAction('app.settings')`);
    await cdp.waitFor(`!!document.querySelector('.plug-minimal-modal')`, { label: 'minimal settings notice' });
    await cdp.evaluate(`(() => { const b = document.querySelector('.plug-minimal-modal-foot .primary'); b?.click(); return !!b; })()`);
    await cdp.waitFor(`!!document.querySelector('.plug-shell') && !window.__plug.getState().overlay`, { label: 'back to default shell' });
    check('minimalOpensDefaultShell', true);

    // Space creation (blank folder follows focused terminal / home) and agent sidebar behavior.
    await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'QA Space' })`);
    await cdp.waitFor(`window.__plug.getState().world.terminals.length > 0 && Object.values(window.__plug.terminalStates().surfaces).some((s) => s.initialized && s.attached)`, { timeoutMs: 15000, label: 'space terminal attached' });
    await sleep(400);
    const address = await cdp.evaluate(`window.__plug.getState().world.terminals[0].address`);
    const sendStatus = async (state) => {
      await cdp.evaluate(`(async () => { const a = ${JSON.stringify(address)}; await window.plug.sendInput(a, [3]); await new Promise((r) => setTimeout(r, 250)); await window.plug.sendInput(a, [13]); await new Promise((r) => setTimeout(r, 250)); await window.plug.sendInput(a, new TextEncoder().encode(${JSON.stringify(commandForStatus(state))})); })()`);
      await cdp.waitFor(`window.__plug.getState().world.terminals.find((t) => t.address === ${JSON.stringify(address)})?.status?.state === ${JSON.stringify(state)}`, { timeoutMs: 8000, label: `status ${state}` });
      await sleep(350);
    };
    await sendStatus('working');
    const working = await cdp.evaluate(`({
      machineCount: document.querySelector('.plug-machine-count')?.textContent?.trim() || '',
      spaceCount: document.querySelector('.plug-space-count')?.textContent?.trim() || '',
      sections: [...document.querySelectorAll('.plug-agent-section-head')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()),
      spinnerAgent: !!document.querySelector('.plug-agent-mark .plug-spin'),
      spinnerTab: !!document.querySelector('.plug-tab-working .plug-spin'),
      spacePulse: !!document.querySelector('.plug-space-mark.working'),
    })`);
    check('workingAgentCountsAndIndicators', working.machineCount === '1' && working.spaceCount === '1' && working.sections.some((s) => /^Working\s*1/.test(s)) && working.spinnerAgent && working.spinnerTab && working.spacePulse, working);
    await cdp.screenshot(join(resultsDir, 'qa-sidebar-working.png'));

    await sendStatus('blocked');
    const blocked = await cdp.evaluate(`({ sections: [...document.querySelectorAll('.plug-agent-section-head')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()), mark: document.querySelector('.plug-agent-mark')?.textContent?.trim() || '' })`);
    check('blockedAgentSection', blocked.sections.some((s) => /^Blocked\s*1/.test(s)) && /Needs you/.test(blocked.mark), blocked);

    await sendStatus('done');
    const doneBefore = await cdp.evaluate(`({ sections: [...document.querySelectorAll('.plug-agent-section-head')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()), rows: document.querySelectorAll('.plug-agent-row').length })`);
    check('doneAgentSection', doneBefore.sections.some((s) => /^Done\s*1/.test(s)), doneBefore);
    await cdp.evaluate(`document.querySelector('.plug-agent-row')?.click()`);
    await sleep(350);
    const doneAfter = await cdp.evaluate(`({ sections: [...document.querySelectorAll('.plug-agent-section-head')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()), activeAddress: window.__plug.kernel.getActiveContext().address })`);
    check('clickingDoneFocusesAndRemovesDone', !doneAfter.sections.some((s) => /^Done/.test(s)) && doneAfter.sections.some((s) => /^Idle\s*1/.test(s)) && doneAfter.activeAddress === address, { doneBefore, doneAfter });

    // Expand collapsed Idle category and check its row.
    await cdp.evaluate(`(() => { const h = [...document.querySelectorAll('.plug-agent-section-head')].find((x) => /Idle/.test(x.textContent)); h?.click(); })()`);
    await sleep(250);
    const idle = await cdp.evaluate(`({ rows: document.querySelectorAll('.plug-agent-row').length, dot: !!document.querySelector('.plug-agent-mark .plug-agent-status.idle .plug-status-circle'), activeSection: document.querySelector('.plug-agent-section-head.idle')?.textContent || '' })`);
    check('idleAgentSectionExpandable', idle.rows >= 1 && idle.dot, idle);

    // Machine collapse hides its spaces.
    const machineBefore = await cdp.evaluate(`document.querySelectorAll('.plug-space').length`);
    await cdp.evaluate(`document.querySelector('.plug-machine-head')?.click()`);
    await sleep(200);
    const machineAfter = await cdp.evaluate(`document.querySelectorAll('.plug-space').length`);
    await cdp.evaluate(`document.querySelector('.plug-machine-head')?.click()`);
    await sleep(150);
    check('machineCollapseToggle', machineBefore >= 1 && machineAfter === 0, { machineBefore, machineAfter });

    // Pane swap: geometric order swaps while each rendered pane keeps the matching active address.
    await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right')`);
    await cdp.waitFor(`document.querySelectorAll('.plug-pane').length === 2`, { timeoutMs: 8000, label: 'two panes' });
    await sleep(500);
    const paneBefore = await cdp.evaluate(`[...document.querySelectorAll('.plug-pane')].map((p) => ({ id: p.dataset.plugPaneId, address: p.querySelector('.plug-terminal-wrap')?.dataset.plugTerminalAddress || '', active: p.classList.contains('active') }))`);
    await cdp.evaluate(`(() => { const first = document.querySelector('.plug-pane'); first?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); })()`);
    await sleep(200);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.swap:right')`);
    await sleep(400);
    const paneAfter = await cdp.evaluate(`[...document.querySelectorAll('.plug-pane')].map((p) => ({ id: p.dataset.plugPaneId, address: p.querySelector('.plug-terminal-wrap')?.dataset.plugTerminalAddress || '', active: p.classList.contains('active') }))`);
    const activeCtx = await cdp.evaluate(`window.__plug.kernel.getActiveContext().address`);
    const swapped = paneAfter[0]?.address === paneBefore[1]?.address && paneAfter[1]?.address === paneBefore[0]?.address;
    const activeMatchesDom = paneAfter.find((p) => p.active)?.address === activeCtx;
    check('paneSwapKeepsIdentity', paneBefore.length === 2 && swapped && activeMatchesDom, { paneBefore, paneAfter, activeCtx });
    const splitIndicator = await cdp.evaluate(`(() => { const el = document.querySelector('.plug-splitter'); return el ? { width: getComputedStyle(el, '::after').width, bg: getComputedStyle(el, '::after').backgroundColor } : null; })()`);
    check('thinPaneResizeIndicator', splitIndicator?.width === '1px', splitIndicator);
    await cdp.screenshot(join(resultsDir, 'qa-pane-swap.png'));

    // Pane drag & drop: hover overlay zones for up/down/left/right/center, then perform a top split
    // and a center swap; terminal emulators must survive the layout tree move unchanged.
    const paneSnapshot = () =>
      cdp.evaluate(`[...document.querySelectorAll('.plug-workspace .plug-pane')].map((p) => {
        const r = p.getBoundingClientRect();
        const wrap = p.querySelector('.plug-terminal-wrap');
        const address = wrap?.dataset.plugTerminalAddress || '';
        const surface = window.__plug.terminalStates().surfaces[address];
        return { id: p.dataset.plugPaneId, address, instanceId: surface?.instanceId || 0, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }).sort((a, b) => (a.top - b.top) || (a.left - b.left))`);
    const endDrag = (coords) =>
      cdp.evaluate(`window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, buttons: 0, clientX: ${coords.x}, clientY: ${coords.y}, pointerId: 1, pointerType: 'mouse', isPrimary: true }))`);
    const dragOverlayFor = async (panes, source, target, zone) => {
      const coords = await cdp.evaluate(`(() => {
        const panes = [...document.querySelectorAll('.plug-workspace .plug-pane')];
        const src = panes.find((p) => p.dataset.plugPaneId === ${JSON.stringify(source.id)});
        const tgt = panes.find((p) => p.dataset.plugPaneId === ${JSON.stringify(target.id)});
        if (!src || !tgt) return null;
        const sr = src.getBoundingClientRect();
        const tr = tgt.getBoundingClientRect();
        const coords = ${JSON.stringify({ up: [0.5, 0.15], down: [0.5, 0.85], left: [0.15, 0.5], right: [0.85, 0.5], center: [0.5, 0.5] })}[${JSON.stringify(zone)}];
        const x = tr.left + tr.width * coords[0];
        const y = tr.top + tr.height * coords[1];
        src.querySelector('.plug-pane-header').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: sr.left + 40, clientY: sr.top + 12, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 1, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        return { x, y, targetWidth: tr.width, targetHeight: tr.height };
      })()`);
      try {
        await cdp.waitFor(`!!document.querySelector('.plug-pane-drop-overlay.${zone}')`, { timeoutMs: 4000, label: `drop overlay ${zone}` });
      } catch (e) {
        const dbg = await cdp.evaluate(`(() => { const hit = document.elementFromPoint(${coords.x}, ${coords.y}); return { body: document.body.className, overlays: [...document.querySelectorAll('.plug-pane-drop-overlay')].map((x) => x.className), ghost: !!document.querySelector('.plug-drag-ghost'), hit: hit ? hit.className : null, panes: [...document.querySelectorAll('.plug-pane')].map((p) => ({ id: p.dataset.plugPaneId, cls: p.className, r: (() => { const r = p.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })() })) }; })()`);
        throw new Error(`${String(e)} debug=${JSON.stringify(dbg)} coords=${JSON.stringify(coords)} source=${JSON.stringify(source.id)} target=${JSON.stringify(target.id)} zone=${zone}`);
      }
      await sleep(80);
      const overlay = await cdp.evaluate(`(() => { const el = document.querySelector('.plug-pane-drop-overlay.${zone}'); const zoneEl = el?.querySelector('.plug-pane-drop-zone'); const r = zoneEl?.getBoundingClientRect(); return { cls: el?.className || '', label: zoneEl?.textContent?.trim() || '', width: r?.width || 0, height: r?.height || 0, ghost: document.querySelector('.plug-drag-ghost')?.textContent?.trim() || '', sourceDim: document.querySelector('.plug-pane.dragging-source') !== null }; })()`);
      return { coords, overlay };
    };
    let dragPanes = await paneSnapshot();
    check('dragSetupTwoPanes', dragPanes.length === 2 && dragPanes.every((p) => !!p.address), dragPanes);
    const flushInfo = await cdp.evaluate(`(() => {
      const ws = document.querySelector('.plug-workspace');
      const wr = ws.getBoundingClientRect();
      const panes = [...document.querySelectorAll('.plug-workspace .plug-pane')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const active = document.querySelector('.plug-workspace .plug-pane.active');
      const inactive = panes.find((p) => p !== active) || panes[0];
      const r0 = panes[0]?.getBoundingClientRect();
      const r1 = panes[1]?.getBoundingClientRect();
      const wcs = getComputedStyle(ws);
      const pcs = panes[0] ? getComputedStyle(panes[0]) : null;
      return {
        workspacePadding: wcs.padding,
        workspaceGap: wcs.gap,
        paneBorder: pcs?.borderTopWidth || '',
        paneRadius: pcs?.borderRadius || '',
        firstFlush: !!r0 && Math.abs(r0.left - wr.left) <= 1 && Math.abs(r0.top - wr.top) <= 1 && Math.abs(r0.bottom - wr.bottom) <= 1,
        lastFlush: !!r1 && Math.abs(r1.right - wr.right) <= 1 && Math.abs(r1.top - wr.top) <= 1 && Math.abs(r1.bottom - wr.bottom) <= 1,
        innerGap: !!r0 && !!r1 && Math.abs(r0.right - r1.left) <= 1,
        activeBorder: active ? { width: getComputedStyle(active, '::after').borderTopWidth, color: getComputedStyle(active, '::after').borderTopColor, radius: getComputedStyle(active, '::after').borderTopLeftRadius } : null,
        inactiveBorderColor: inactive ? getComputedStyle(inactive, '::after').borderTopColor : '',
        splitterRestOpacity: getComputedStyle(document.querySelector('.plug-splitter'), '::after').opacity,
      };
    })()`);
    check('terminalAreaFlushWithThinDividers', flushInfo.workspacePadding === '0px' && flushInfo.paneBorder === '0px' && flushInfo.paneRadius === '0px' && flushInfo.firstFlush && flushInfo.lastFlush && flushInfo.innerGap && flushInfo.activeBorder?.width === '1px' && !/rgba\(0, 0, 0, 0\)|transparent/.test(flushInfo.activeBorder?.color || '') && /rgba\(0, 0, 0, 0\)|transparent/.test(flushInfo.inactiveBorderColor || '') && flushInfo.splitterRestOpacity === '1', flushInfo);
    await sleep(150);
    const cornerInfo = await cdp.evaluate(`(() => {
      const panes = [...document.querySelectorAll('.plug-workspace .plug-pane')];
      const pane = panes.find((p) => { const r = p.getBoundingClientRect(); return Math.abs(r.bottom - window.innerHeight) <= 1 && Math.abs(r.right - window.innerWidth) <= 1; });
      if (!pane) return null;
      const cs = getComputedStyle(pane, '::after');
      const r = pane.getBoundingClientRect();
      return { tl: cs.borderTopLeftRadius, tr: cs.borderTopRightRadius, br: cs.borderBottomRightRadius, bl: cs.borderBottomLeftRadius, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, innerWidth: window.innerWidth, innerHeight: window.innerHeight, vars: { tl: pane.style.getPropertyValue('--plug-focus-tl'), tr: pane.style.getPropertyValue('--plug-focus-tr'), br: pane.style.getPropertyValue('--plug-focus-br'), bl: pane.style.getPropertyValue('--plug-focus-bl') }, windowRadius: getComputedStyle(pane).getPropertyValue('--plug-window-radius') };
    })()`);
    check('windowCornerFocusRadiusOnly', cornerInfo?.br === '8px' && cornerInfo?.tl === '0px' && cornerInfo?.tr === '0px' && cornerInfo?.bl === '0px', cornerInfo);
    const sourcePane = dragPanes[0];
    const targetPane = dragPanes[1];
    const zoneChecks = {};
    for (const zone of ['up', 'down', 'left', 'right', 'center']) {
      const { coords, overlay } = await dragOverlayFor(dragPanes, sourcePane, targetPane, zone);
      const expectedLabel = { up: 'Split up', down: 'Split down', left: 'Split left', right: 'Split right', center: 'Swap panes' }[zone];
      const rectOk = zone === 'center'
        ? overlay.width >= coords.targetWidth - 4 && overlay.height >= coords.targetHeight - 4
        : zone === 'up' || zone === 'down'
          ? Math.abs(overlay.height - coords.targetHeight / 2) <= 3 && overlay.width >= coords.targetWidth - 4
          : Math.abs(overlay.width - coords.targetWidth / 2) <= 3 && overlay.height >= coords.targetHeight - 4;
      zoneChecks[zone] = { clsOk: overlay.cls.includes(zone), label: overlay.label, labelOk: overlay.label === expectedLabel, rectOk, ghost: overlay.ghost, sourceDim: overlay.sourceDim };
      await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      await cdp.waitFor(`!document.querySelector('.plug-pane-drop-overlay')`, { label: `cancel drag ${zone}` });
      await sleep(80);
    }
    check('dragDropZoneOverlays', Object.values(zoneChecks).every((z) => z.clsOk && z.labelOk && z.rectOk && z.sourceDim), zoneChecks);

    const topDrop = await dragOverlayFor(dragPanes, sourcePane, targetPane, 'up');
    check('dragGhostVisible', topDrop.overlay.ghost.length > 0, topDrop.overlay);
    await cdp.screenshot(join(resultsDir, 'qa-drag-split-up.png'));
    await endDrag(topDrop.coords);
    await cdp.waitFor(`!document.querySelector('.plug-pane-drop-overlay') && !!document.querySelector('.plug-workspace .plug-split.column')`, { timeoutMs: 6000, label: 'split top applied' });
    await sleep(250);
    const afterMove = await paneSnapshot();
    const moveOrderOk = afterMove.length === 2 && afterMove[0].address === sourcePane.address && afterMove[1].address === targetPane.address && afterMove[0].bottom <= afterMove[1].top + 2;
    const sourceInstanceAfter = afterMove.find((p) => p.address === sourcePane.address)?.instanceId || 0;
    const targetInstanceAfter = afterMove.find((p) => p.address === targetPane.address)?.instanceId || 0;
    const afterMoveCtx = await cdp.evaluate(`window.__plug.kernel.getActiveContext().address`);
    check('dragSplitTopMovesPane', moveOrderOk && sourceInstanceAfter === sourcePane.instanceId && targetInstanceAfter === targetPane.instanceId && afterMoveCtx === sourcePane.address, { before: dragPanes, after: afterMove, sourceInstanceAfter, targetInstanceAfter, afterMoveCtx });

    const swapTop = await dragOverlayFor(afterMove, afterMove.find((p) => p.address === sourcePane.address), afterMove.find((p) => p.address === targetPane.address), 'center');
    await cdp.screenshot(join(resultsDir, 'qa-drag-swap-center.png'));
    check('dragSwapWholePaneVisual', swapTop.overlay.cls.includes('center') && swapTop.overlay.label === 'Swap panes' && swapTop.overlay.width >= swapTop.coords.targetWidth - 4 && swapTop.overlay.height >= swapTop.coords.targetHeight - 4, swapTop);
    await endDrag(swapTop.coords);
    await cdp.waitFor(`!document.querySelector('.plug-pane-drop-overlay') && (() => { const ps = [...document.querySelectorAll('.plug-workspace .plug-pane')].map((p) => p.querySelector('.plug-terminal-wrap')?.dataset.plugTerminalAddress || ''); return ps.length === 2 && ps[0] === ${JSON.stringify(targetPane.address)} && ps[1] === ${JSON.stringify(sourcePane.address)}; })()`, { timeoutMs: 6000, label: 'center swap applied' });
    await sleep(250);
    const afterSwap = await paneSnapshot();
    const swapOrderOk = afterSwap.length === 2 && afterSwap[0].address === targetPane.address && afterSwap[1].address === sourcePane.address;
    const swapInstancesOk = afterSwap.every((p) => p.instanceId === dragPanes.find((b) => b.address === p.address)?.instanceId);
    const afterSwapCtx = await cdp.evaluate(`window.__plug.kernel.getActiveContext().address`);
    check('dragCenterSwapsPanes', swapOrderOk && swapInstancesOk && afterSwapCtx === sourcePane.address, { afterMove, afterSwap, afterSwapCtx });

    // New-space modal: global shortcuts are suppressed, and a blank folder inherits the focused terminal cwd.
    const beforeNewSpace = await cdp.evaluate(`(() => ({
      spaces: window.__plug.getState().world.docs.reduce((n, d) => n + d.spaces.length, 0),
      tabs: window.__plug.getState().world.docs.reduce((n, d) => n + d.spaces.reduce((m, s) => m + s.tabs.length, 0), 0),
      cwd: (() => { const a = window.__plug.kernel.getActiveContext(); return window.__plug.getState().world.terminals.find((t) => t.address === a.address)?.cwd || ''; })(),
    }))()`);
    await cdp.evaluate(`window.__plug.kernel.getApi().openOverlay('space-folder')`);
    await cdp.waitFor(`!!document.querySelector('.plug-modal.narrow')`, { label: 'new space modal open' });
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', ctrlKey: true, shiftKey: true, bubbles: true }))`);
    await sleep(250);
    const tabsDuringModal = await cdp.evaluate(`window.__plug.getState().world.docs.reduce((n, d) => n + d.spaces.reduce((m, s) => m + s.tabs.length, 0), 0)`);
    await cdp.evaluate(`(() => { const input = document.querySelector('.plug-modal.narrow input.plug-input'); if (!input) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, 'QA Blank'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(120);
    await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.plug-modal.narrow .plug-btn.primary')].find((x) => /Create space/.test(x.textContent)); b?.click(); return !!b; })()`);
    await cdp.waitFor(`!document.querySelector('.plug-modal.narrow') && window.__plug.getState().world.docs.some((d) => d.spaces.some((s) => s.name === 'QA Blank'))`, { timeoutMs: 8000, label: 'QA Blank space created' });
    const afterNewSpace = await cdp.evaluate(`(() => { const sp = window.__plug.getState().world.docs.flatMap((d) => d.spaces).find((s) => s.name === 'QA Blank'); return { spaces: window.__plug.getState().world.docs.reduce((n, d) => n + d.spaces.length, 0), tabs: window.__plug.getState().world.docs.reduce((n, d) => n + d.spaces.reduce((m, s) => m + s.tabs.length, 0), 0), folder: sp?.folder || '' }; })()`);
    check('newSpaceModalSuppressesShortcuts', beforeNewSpace.tabs === tabsDuringModal, { beforeNewSpace, tabsDuringModal });
    check('newSpaceBlankFolderUsesFocusedCwd', afterNewSpace.spaces === beforeNewSpace.spaces + 1 && afterNewSpace.folder === beforeNewSpace.cwd, { beforeNewSpace, afterNewSpace });

    await cdp.waitFor(`window.__plug.kernel.getActiveContext().spaceEntry?.space.name === 'QA Blank'`, { label: 'QA Blank selected' });
    await checkTerminalViewport(cdp, run);

    // Terminal pane scrollback scrollbar: themed variables on the surface, native scroll container,
    // scroll events reveal .plug-scrolling and it fades back after the idle timeout.
    const scrollAddr = await cdp.evaluate(`window.__plug.kernel.getActiveContext().address`);
    const wtermSel = `.plug-terminal-wrap[data-plug-terminal-address="${scrollAddr}"] .wterm`;
    const wtermExpr = JSON.stringify(wtermSel);
    await cdp.waitFor(`!!document.querySelector(${wtermExpr})`, { timeoutMs: 12000, label: 'active terminal wterm mounted' });
    await sleep(500);
    await cdp.evaluate(`(async () => { const a = ${JSON.stringify(scrollAddr)}; await window.plug.sendInput(a, new TextEncoder().encode('1..160 | ForEach-Object { "line $_" }\\r')); })()`);
    await cdp.waitFor(`(() => { const w = document.querySelector(${wtermExpr}); return !!w && w.scrollHeight > w.clientHeight + 80; })()`, { timeoutMs: 15000, label: 'terminal scrollback overflows' });
    await cdp.evaluate(`(() => { const w = document.querySelector(${wtermExpr}); if (!w) return false; w.scrollTop = w.scrollHeight; w.dispatchEvent(new Event('scroll')); return true; })()`);
    await sleep(250);
    const scrollInfo = await cdp.evaluate(`(() => { const w = document.querySelector(${wtermExpr}); if (!w) return null; const cs = getComputedStyle(w); const surface = w.closest('.terminal-surface'); const scs = surface ? getComputedStyle(surface) : null; return { overflowY: cs.overflowY, overflowX: cs.overflowX, scrollHeight: w.scrollHeight, clientHeight: w.clientHeight, scrollTop: w.scrollTop, thumb: scs?.getPropertyValue('--plug-scrollbar').trim() || '', thumbHover: scs?.getPropertyValue('--plug-scrollbar-hover').trim() || '' }; })()`);
    await cdp.evaluate(`(() => { const w = document.querySelector(${wtermExpr}); if (!w) return false; w.scrollTop = Math.max(0, w.scrollHeight - w.clientHeight - 30); w.dispatchEvent(new Event('scroll')); return true; })()`);
    await sleep(120);
    const scrollingClass = await cdp.evaluate(`({ active: document.querySelector(${wtermExpr})?.classList.contains('plug-scrolling') || false })`);
    await cdp.screenshot(join(resultsDir, 'qa-terminal-scrollbar.png'));
    await sleep(950);
    const scrollingIdle = await cdp.evaluate(`({ active: document.querySelector(${wtermExpr})?.classList.contains('plug-scrolling') || false })`);
    check('terminalScrollbarScrollableAndThemed', scrollInfo?.overflowY === 'auto' && scrollInfo?.scrollHeight > scrollInfo?.clientHeight && !!scrollInfo?.thumb && !!scrollInfo?.thumbHover, scrollInfo);
    check('scrollRevealClassToggles', scrollingClass.active === true && scrollingIdle.active === false, { scrollingClass, scrollingIdle });

    // Live terminal retheme: switching themes must recolor existing terminal surfaces without restart/recreate.
    const scrollAddrJson = JSON.stringify(scrollAddr);
    const themeFacts = async () =>
      cdp.evaluate(`(() => {
        const address = ${scrollAddrJson};
        const surf = window.__plug.terminalStates().surfaces[address];
        const el = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + address + '"] .terminal-surface');
        return { facts: surf?.state?.displayFacts || null, instanceId: surf?.instanceId || '', bgStyle: el ? getComputedStyle(el).backgroundColor : '', scrollbarVar: el ? getComputedStyle(el).getPropertyValue('--plug-scrollbar') : '' };
      })()`);
    const factsDarkBefore = await themeFacts();
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'light' })`);
    await cdp.waitFor(`window.__plug.getState().themeId === 'light' && window.__plug.terminalStates().surfaces[${scrollAddrJson}]?.state?.displayFacts?.bg === '#f6f7f9'`, { timeoutMs: 6000, label: 'terminal retheme light' });
    await sleep(200);
    const factsLight = await themeFacts();
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'dark' })`);
    await cdp.waitFor(`window.__plug.getState().themeId === 'dark' && window.__plug.terminalStates().surfaces[${scrollAddrJson}]?.state?.displayFacts?.bg === '#0b0f14'`, { timeoutMs: 6000, label: 'terminal retheme dark' });
    await sleep(200);
    const factsDarkAfter = await themeFacts();
    const probeCmd = `node -e "process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write(String.fromCharCode(27,91,63,50,48,51,49,36,112)+String.fromCharCode(27)+'[?2031hPROBE_READY\\r\\n');process.stdin.on('data',d=>{process.stdout.write('PROBE:'+Buffer.from(d).toString('hex')+'\\r\\n');if(d.includes(3))process.exit(0)})"\r`;
    const probeCmdJson = JSON.stringify(probeCmd);
    await cdp.evaluate(`(async () => { const a = ${scrollAddrJson}; await window.plug.sendInput(a, new TextEncoder().encode(${probeCmdJson})); })()`);
    await sleep(900);
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'light' })`);
    await sleep(700);
    const probeText = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${scrollAddrJson}]?.state?.joinedText || ''`);
    const probeLines = probeText.split('\n').filter((l) => /PROBE|997/.test(l));
    check('colorSchemeCapabilityAndReport', probeLines.some((l) => l.includes('PROBE:1b5b3f323033313b322479')) && probeLines.some((l) => l.includes('PROBE:1b5b3f3939373b326e')), probeLines);
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'dark' })`);
    await sleep(500);
    await cdp.evaluate(`(async () => { const a = ${scrollAddrJson}; await window.plug.sendInput(a, [3]); await new Promise((r) => setTimeout(r, 150)); await window.plug.sendInput(a, [13]); })()`);
    await sleep(600);
    // A full-screen app that disabled reports must receive no theme bytes.
    const fallbackCmd = `node -e "process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write(String.fromCharCode(27)+'[?1049h'+String.fromCharCode(27)+'[?2031lFALLBACK_READY\\r\\n');process.stdin.on('data',d=>{process.stdout.write('FALLBACK:'+Buffer.from(d).toString('hex')+'\\r\\n');if(d.includes(3)){process.stdout.write(String.fromCharCode(27)+'[?1049l');process.exit(0)}})"\r`;
    const fallbackCmdJson = JSON.stringify(fallbackCmd);
    await cdp.evaluate(`(async () => { const a = ${scrollAddrJson}; await window.plug.sendInput(a, new TextEncoder().encode(${fallbackCmdJson})); })()`);
    await sleep(800);
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'light' })`);
    await sleep(800);
    const fallbackText = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${scrollAddrJson}]?.state?.joinedText || ''`);
    const fallbackLines = fallbackText.split('\n').filter((l) => /FALLBACK|997/.test(l));
    check('noColorSchemeReportWithoutMode', fallbackText.includes('FALLBACK_READY') && !fallbackText.includes('1b5b3f3939373b'), fallbackLines);
    await cdp.evaluate(`(async () => { const a = ${scrollAddrJson}; await window.plug.sendInput(a, [3]); await new Promise((r) => setTimeout(r, 250)); })()`);
    await cdp.evaluate(`window.__plug.setSettings({ theme: 'dark' })`);
    await sleep(400);
    check('terminalThemeRethemeLive', factsDarkBefore.facts?.bg === '#0b0f14' && factsLight.facts?.bg === '#f6f7f9' && factsLight.facts?.cursor === '#1f6fd6' && factsDarkAfter.facts?.bg === '#0b0f14' && factsLight.instanceId === factsDarkBefore.instanceId && factsDarkAfter.instanceId === factsDarkBefore.instanceId && factsLight.scrollbarVar !== factsDarkBefore.scrollbarVar, { factsDarkBefore, factsLight, factsDarkAfter });

    // Terminal focus must not leak behind Settings.
    await cdp.evaluate(`(() => { const t = document.querySelector('.plug-terminal-wrap'); t?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.title = document.title; })()`);
    await sleep(150);
    await cdp.evaluate(`window.__plug.dispatchAction('app.settings')`);
    await cdp.waitFor(`!!document.querySelector('.plug-modal.settings-modal')`, { label: 'settings open focus test' });
    await sleep(200);
    const focusInfo = await cdp.evaluate(`({ activeTag: document.activeElement?.tagName || '', inModal: !!document.activeElement?.closest('.plug-modal'), overlay: window.__plug.getState().overlay })`);
    check('settingsTakesFocusFromTerminal', focusInfo.overlay === 'settings' && focusInfo.inModal, focusInfo);
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await cdp.waitFor(`!window.__plug.getState().overlay`, { label: 'settings closed focus test' });

    const report = {
      checkedAt: new Date().toISOString(),
      runId: run.runId,
      pass: Object.values(checks).every((v) => v === true),
      checks,
      tabs: tabResults,
      appearanceTab,
      chrome,
      working,
      blocked,
      doneBefore,
      doneAfter,
      idle,
      paneBefore,
      paneAfter,
      activeCtx,
      focusInfo,
      versions: iso.versions,
    };
    const file = writeReport('qa-ui.json', report);
    console.log(JSON.stringify({ pass: report.pass, checks }, null, 2));
    console.log('Report:', file);
    if (!report.pass) process.exitCode = 1;
  } finally {
    if (host) await host.close();
    try {
      if (iso) stopIsolatedCore(run);
    } catch (e) {
      console.error('core stop:', String(e));
    }
  }
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
