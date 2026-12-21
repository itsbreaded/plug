// Phase 1 terminal selection/copy QA: real pointer/key input, process-local clipboard in background runs,
// isolated app home + dedicated herdr-core endpoint. Never touches the owner's core.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  launchApp,
  prepareRun,
  sleep,
  startIsolatedCore,
  stopIsolatedCore,
  writeReport,
} from './lib-run.mjs';

const checks = {};
function check(name, pass, detail) {
  checks[name] = pass ? true : { pass: false, detail: detail ?? null };
  if (!pass) console.error('FAIL', name, detail ?? '');
}

const FIXTURE_LINES = [
  ...Array.from({ length: 80 }, (_, i) => `HIST ${String(i).padStart(3, '0')} filler row`),
  'ALPHA bravo CHARLIE delta',
  'SECOND explicit line',
  `WRAP_START ${'abcdefghij '.repeat(20)}WRAP_END`,
  'WIDE 漢字😀 end',
  'FIFTH tail words',
];
const FIXTURE_CONTENT = `${FIXTURE_LINES.join('\r\n')}\r\n`;
const FIXTURE_PROGRAM = `let started = false;
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write('READY_TO_PRINT\\r\\n');
process.stdin.on('data', (bytes) => {
  if (!started) {
    started = true;
    process.stdout.write(${JSON.stringify(FIXTURE_CONTENT)});
    return;
  }
  if (process.argv[1] === 'keys' && bytes.toString() === 'f') return process.stdout.write('\\x1b[?1049h');
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  process.stdout.write('INPUT ' + hex + '\\r\\n');
});`;

const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const KEY = {
  C: { key: 'C', code: 'KeyC', vk: 67 },
  c: { key: 'c', code: 'KeyC', vk: 67 },
  v: { key: 'v', code: 'KeyV', vk: 86 },
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  A: { key: 'A', code: 'KeyA', vk: 65 },
  a: { key: 'a', code: 'KeyA', vk: 65 },
  Insert: { key: 'Insert', code: 'Insert', vk: 45 },
  Delete: { key: 'Delete', code: 'Delete', vk: 46 },
  Home: { key: 'Home', code: 'Home', vk: 36 },
  End: { key: 'End', code: 'End', vk: 35 },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  x: { key: 'x', code: 'KeyX', vk: 88 },
  y: { key: 'y', code: 'KeyY', vk: 89 },
  z: { key: 'z', code: 'KeyZ', vk: 90 },
};

async function keyEvent(cdp, spec, modifiers = 0) {
  const base = {
    key: spec.key,
    code: spec.code,
    windowsVirtualKeyCode: spec.vk,
    nativeVirtualKeyCode: spec.vk,
    modifiers,
  };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

async function setClipboard(cdp, text) {
  await cdp.evaluate(`window.plugTest.setClipboardText(${JSON.stringify(text)})`);
}

async function readClipboard(cdp) {
  return cdp.evaluate('window.plugTest.readClipboard()');
}

async function clipboardDebug(cdp) {
  return cdp.evaluate('window.__plug.kernel.manager.getClipboardDebug()');
}

async function rowInfo(cdp, address, needle, occurrence = 0) {
  return cdp.evaluate(`(() => {
    const addr = ${JSON.stringify(address)};
    const needle = ${JSON.stringify(needle)};
    const occurrence = ${occurrence};
    const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + addr + '"]');
    const surface = window.__plug.terminalStates().surfaces[addr];
    if (!wrap || !surface) return null;
    const wr = wrap.getBoundingClientRect();
    const rows = [...wrap.querySelectorAll('.term-row')].filter((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.bottom > wr.top + 2 && b.top < wr.bottom - 2;
    });
    const hits = rows.filter((r) => r.textContent.includes(needle));
    const row = hits[occurrence];
    if (!row) return { error: 'row not found', visible: rows.map((r) => r.textContent.trim()).filter(Boolean), needle };
    const b = row.getBoundingClientRect();
    return {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      text: row.textContent.trim(),
      cellW: surface.state.cell[0],
      rowH: surface.state.cell[1],
    };
  })()`);
}

async function dragCells(cdp, fromRow, fromCol, toRow, toCol, opts = {}) {
  const startFrac = opts.startFrac ?? 0.25;
  const endFrac = opts.endFrac ?? 0.8;
  const x0 = fromRow.x + (fromCol + startFrac) * fromRow.cellW;
  const y0 = fromRow.y + fromRow.height / 2;
  const x1 = toRow.x + (toCol + endFrac) * toRow.cellW;
  const y1 = toRow.y + toRow.height / 2;
  const release = opts.release || { x: x1, y: y1 };
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const x = x0 + ((opts.endX ?? x1) - x0) * (i / steps);
    const y = y0 + ((opts.endY ?? y1) - y0) * (i / steps);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
    await sleep(18);
    if (i === 4 && opts.onMid) await opts.onMid();
  }
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: release.x,
    y: release.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await sleep(opts.settleMs ?? 120);
}

async function multiClick(cdp, x, y, count) {
  for (let i = 1; i <= count; i++) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: i });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: i });
    await sleep(40);
  }
}

async function clickAt(cdp, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
}

async function selectionState(cdp, address) {
  return cdp.evaluate(`window.__plug.kernel.manager.getSelectionState(${JSON.stringify(address)})`);
}

async function clearSelection(cdp, address) {
  await cdp.evaluate(`window.__plug.kernel.manager.clearSelection(${JSON.stringify(address)})`);
  await sleep(60);
}

async function focusTerminal(cdp, address) {
  await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
  await sleep(80);
}

async function inputCount(cdp, hex) {
  return cdp.evaluate(`(window.__plug.terminalStates().surfaces[window.__plug.kernel.getActiveAddress()]?.state?.joinedText.match(new RegExp('INPUT ${hex}', 'g')) || []).length`);
}

async function toastTitles(cdp) {
  return cdp.evaluate('window.__plug.getState().toasts.map((t) => t.title)');
}

async function waitClipboard(cdp, expected, label) {
  await cdp.waitFor(`window.plugTest.readClipboard().then((r) => r.text === ${JSON.stringify(expected)})`, {
    timeoutMs: 3000,
    label: label || `clipboard ${JSON.stringify(expected)}`,
  });
}

async function checkPaneBoundary(cdp, run, screenshots) {
  const argv = label => ['node', '-e', `
    process.stdin.setRawMode(true);
    process.stdin.resume();
    for (let i = 0; i < 150; i++) console.log('${label} row ' + i + ' selectable text');
  `];
  const left = await cdp.evaluate(`window.plug.action('space.new', ${JSON.stringify({
    name: 'Selection boundary', folder: run.workDir, argv: argv('LEFT'),
  })}).then(r => r.terminal.address)`);
  await cdp.waitFor(`window.__plug.getState().world.terminals.some(t => t.address === ${JSON.stringify(left)})`);
  await cdp.evaluate(`window.__plug.kernel.focusTerminalAddress(${JSON.stringify(left)})`);
  await cdp.waitFor(`window.__plug.kernel.getActiveAddress() === ${JSON.stringify(left)}`);
  await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right', {argv:${JSON.stringify(argv('RIGHT'))}})`);
  await cdp.waitFor(`window.__plug.kernel.getActiveAddress() !== ${JSON.stringify(left)}`);
  const right = await cdp.evaluate('window.__plug.kernel.getActiveAddress()');
  const panes = `${JSON.stringify([left, right])}.map(a => window.__plug.kernel.manager.records.get(a)?.surface)`;
  await cdp.waitFor(`${panes}.every(s => s?.getScrollbackCount() > 60)`, { label: 'both panes have history' });
  const mouse = (type, x, y) => cdp.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1,
  });
  for (const [i, width] of [[0, 1200], [1, 940]]) {
    await cdp.evaluate(`window.plugTest.setWindowSize(${width}, 700)`);
    await sleep(350);
    const source = i ? right : left;
    const other = i ? 'LEFT' : 'RIGHT';
    const state = () => cdp.evaluate(`(() => {
      const [s, peer] = ${panes}${i ? '.reverse()' : ''};
      const sel = document.getSelection();
      return { local: s.element.contains(sel.anchorNode) && s.element.contains(sel.focusNode),
        text: s.getSelectionState().text, top: s.element.scrollTop, peer: peer.element.scrollTop,
        peerSelected: sel.containsNode(peer.element, true) };
    })()`);
    const [start, end] = await cdp.evaluate(`${panes}${i ? '.reverse()' : ''}.map(s => {
      s.clearSelection();
      s.setScrollTop(180);
      const b = s.element.getBoundingClientRect();
      return { x:b.left + 75, y:b.top + 110, top:b.top };
    })`);
    await sleep(150);
    const local = s => s.local && !s.peerSelected && s.peer === 180 && s.text.length > 0 && !s.text.includes(other);
    await mouse('mousePressed', start.x, start.y);
    for (let n = 1; n <= 8; n++) {
      await mouse('mouseMoved', start.x + (end.x - start.x) * n / 8, start.y);
      await sleep(20);
    }
    const sideways = await state();
    await cdp.send('Input.dispatchMouseEvent', {
      type:'mouseWheel', x:end.x, y:start.y, buttons:1, deltaX:0, deltaY:-120,
    });
    await sleep(180);
    const wheel = await state();
    await mouse('mouseReleased', end.x, start.y);
    await sleep(150);
    const released = await state();
    const clip = (await readClipboard(cdp)).text;
    check('sidewaysSelection' + width, local(sideways) && sideways.top === 180 &&
      local(wheel) && wheel.top < 180 && local(released) && clip === released.text,
      { sideways, wheel, released, clip });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel', x: end.x, y: start.y, deltaX: 0, deltaY: -120,
    });
    await sleep(180);
    const free = await state();
    check('wheelAfterRelease' + width, free.top === released.top && free.peer < released.peer, { released, free });
    await cdp.evaluate(`${panes}[${1 - i}].setScrollTop(180)`);

    await clearSelection(cdp, source);
    await mouse('mousePressed', start.x, start.y);
    await mouse('mouseMoved', start.x, start.y - 40);
    await mouse('mouseMoved', start.x, start.top - 15);
    await cdp.waitFor(`${panes}[${i}].element.scrollTop === 0`, { label:'source reaches oldest row' });
    await mouse('mouseMoved', 60, 12);
    await sleep(180);
    const oldest = await state();
    const file = join(run.screensDir, 'selection-top-' + width + '.png');
    await cdp.screenshot(file);
    screenshots.push(file);
    await mouse('mouseReleased', 60, 12);
    await sleep(100);
    const outside = await state();
    check('oldestRowSelection' + width, local(oldest) && oldest.top === 0 && oldest.text.includes('row 0') &&
      local(outside) && outside.text === oldest.text && (await readClipboard(cdp)).text === clip,
      { oldest, outside });
    await clearSelection(cdp, source);
  }
}

async function main() {
  const run = prepareRun({ prefix: 'plug-selection' });
  run.env.PLUG_BACKGROUND_TEST ??= '1';
  let iso = null;
  let host = null;
  let clipboardSaved = false;
  const screenshots = [];
  try {
    iso = await startIsolatedCore(run);
    host = await launchApp(run, { testMode: true, windowState: join(run.runDir, 'window-state.json') });
    const cdp = host.cdp;
    const keysOnly = process.argv.includes('--keys-only');
    if (!keysOnly) {
      await cdp.evaluate('window.plugTest.saveClipboard()');
      clipboardSaved = true;
      if (run.env.PLUG_BACKGROUND_TEST === '1') {
        const initial = await readClipboard(cdp);
        check('backgroundClipboardStartsEmpty', !initial.hasImage && !initial.hasText);
        await setClipboard(cdp, 'text before image');
        await cdp.evaluate("window.plugTest.setClipboardImagePng(document.createElement('canvas').toDataURL())");
        const image = await readClipboard(cdp);
        check('backgroundImageReplacesText', image.hasImage && !image.hasText);
        await setClipboard(cdp, 'after');
        const text = await readClipboard(cdp);
        check('backgroundTextReplacesImage', !text.hasImage && text.text === 'after');
      }
    }
    await cdp.waitFor(`!!document.querySelector('.plug-titlebar')`, { timeoutMs: 15000, label: 'shell' });

    const argv = JSON.stringify(['node', '-e', FIXTURE_PROGRAM, keysOnly ? 'keys' : 'selection']);
    const created = await cdp.evaluate(
      `window.plug.action('space.new', { name: 'Selection QA', folder: ${JSON.stringify(run.workDir)}, argv: ${argv} })`,
    );
    const primary = created.terminal.address;
    await cdp.waitFor(
      `window.__plug.terminalStates().surfaces[${JSON.stringify(primary)}]?.attached === true`,
      { timeoutMs: 15000, label: 'primary fixture attached' },
    );
    // Print only after the app has attached/resized so Ghostty records soft wraps.
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(primary)}, [112])`);
    await cdp.waitFor(
      `window.__plug.terminalStates().surfaces[${JSON.stringify(primary)}]?.state?.joinedText?.includes('FIFTH tail words')`,
      { timeoutMs: 15000, label: 'primary fixture output' },
    );
    await sleep(500);

    if (keysOnly) {
      await focusTerminal(cdp, primary);
      for (const [key, hex] of [[KEY.Escape, '1b'], [KEY.x, '78']]) {
        await cdp.evaluate('document.activeElement.blur()');
        await cdp.waitFor('document.activeElement === document.body', { label: 'page owns key' });
        await keyEvent(cdp, key);
        await sleep(250);
        const text = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(primary)}].state.joinedText`);
        const inputs = text.split('\n').map(line => line.trim()).filter(line => line.startsWith('INPUT '));
        if (inputs.at(-1) !== 'INPUT ' + hex || inputs.length !== (key === KEY.Escape ? 1 : 2)) {
          throw new Error('Unexpected child input ' + JSON.stringify(inputs));
        }
      }
      await cdp.evaluate("document.body.appendChild(document.createElement('button')).focus()");
      await keyEvent(cdp, KEY.Escape);
      await cdp.evaluate('document.activeElement.blur()');
      await keyEvent(cdp, KEY.Escape);
      await sleep(250);
      if (await inputCount(cdp, '1b') !== 1) throw new Error('Escape leaked after focus handoff');
      await focusTerminal(cdp, primary);
      const select = async () => {
        const row = await rowInfo(cdp, primary, 'ALPHA bravo');
        await dragCells(cdp, row, 0, row, 10);
        assert.ok((await selectionState(cdp, primary)).owns);
      };
      const receive = async (key, modifiers, hex) => {
        const before = await inputCount(cdp, hex);
        await keyEvent(cdp, key, modifiers);
        await sleep(250);
        assert.equal(await inputCount(cdp, hex), before + 1, 'Expected one INPUT ' + hex + ' for ' + key.code);
      };
      const bind = terminal => cdp.evaluate(`window.__plug.kernel.setKeys({terminal:${JSON.stringify(terminal)}})`);
      const copyOnly = async (key, hex) => {
        await select();
        const before = await inputCount(cdp, hex);
        const debug = await clipboardDebug(cdp);
        await keyEvent(cdp, key, MOD.ctrl);
        await cdp.waitFor(`window.__plug.kernel.manager.getClipboardDebug().successes === ${debug.successes + 1}`);
        await sleep(250);
        assert.equal(await inputCount(cdp, hex), before);
        assert.ok(!(await toastTitles(cdp)).includes('Copied to clipboard'));
      };
      // The former Close tab shortcut must reach the child and leave the tab open.
      await receive({ key: 'W', code: 'KeyW', vk: 87 }, MOD.ctrl | MOD.shift, '17');
      await receive(KEY.c, MOD.ctrl, '03');
      await copyOnly(KEY.c, '03');
      await bind({ 'ctrl-c': '', 'ctrl-x': 'terminal.copy_when_selected' });
      const copies = (await clipboardDebug(cdp)).attempts;
      await receive(KEY.c, MOD.ctrl, '03');
      assert.equal((await clipboardDebug(cdp)).attempts, copies);
      await receive(KEY.x, MOD.ctrl, '18');
      await copyOnly(KEY.x, '18');
      await bind({ 'ctrl-c': 'terminal.copy' });
      await select();
      const beforeCopy = await clipboardDebug(cdp);
      await keyEvent(cdp, KEY.c, MOD.ctrl);
      await cdp.waitFor(`window.__plug.kernel.manager.getClipboardDebug().successes === ${beforeCopy.successes + 1}`);
      assert.ok(!(await toastTitles(cdp)).includes('Copied to clipboard'));
      assert.equal(await inputCount(cdp, '03'), 2);
      await bind({ esc: '', 'ctrl-v': '', 'ctrl-shift-a': '', 'ctrl-shift-c': '', 'ctrl-x': 'terminal.clear_selection' });
      await keyEvent(cdp, KEY.x, MOD.ctrl);
      assert.ok(!(await selectionState(cdp, primary)).owns);
      await select();
      await receive(KEY.Escape, 0, '1b');
      await receive(KEY.Tab, 0, '09');
      await receive(KEY.v, MOD.ctrl, '16');
      await receive(KEY.A, MOD.ctrl | MOD.shift, '01');
      await select();
      await receive(KEY.C, MOD.ctrl | MOD.shift, '03');
      await bind({});
      console.log('PASS plain and selected Ctrl+C, explicit copy, remapped clear and unbound terminal keys');
      // Exercise the same click round trip as a fullscreen TUI. Check both
      // the wire encoding and the bytes the raw child actually receives.
      await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right', {argv: ${argv}})`);
      await cdp.waitFor(`document.querySelectorAll('.plug-terminal-wrap textarea').length === 2`);
      const fixture = `window.__plug.kernel.manager.records.get(${JSON.stringify(primary)}).surface`;
      await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(primary)}, [102])`);
      await cdp.waitFor(`${fixture}.core.usingAltScreen()`, { label: 'fullscreen fixture' });
      for (const side of [0, 1, 0]) {
        const point = await cdp.evaluate(`(() => {
          const r = document.querySelectorAll('.plug-terminal-wrap')[${side}].getBoundingClientRect();
          return { x: r.left + 40, y: r.top + 40 };
        })()`);
        await clickAt(cdp, point.x, point.y);
      }
      await cdp.waitFor(`window.__plug.kernel.getActiveAddress() === ${JSON.stringify(primary)}`);
      await cdp.evaluate(`window.escapeWrites = []; ${fixture}.onHumanInput(bytes => escapeWrites.push(new TextDecoder().decode(bytes))); true`);
      await keyEvent(cdp, KEY.Escape);
      await cdp.waitFor(`${fixture}.getState().joinedText.includes('INPUT 1b')`, { label: 'fullscreen Escape' });
      const writes = await cdp.evaluate('escapeWrites');
      const expected = process.platform === 'win32' ? '\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_' : '\x1b';
      if (writes.length !== 1 || writes[0] !== expected) throw new Error('Unexpected Escape ' + JSON.stringify(writes));
      await keyEvent(cdp, KEY.Home, MOD.ctrl);
      await cdp.waitFor(`${fixture}.getState().joinedText.includes('INPUT 1b5b313b3548')`,
        { label: 'fullscreen Ctrl+Home reaches the child', timeoutMs: 2000 });
      for (const [key, modifiers, hex] of [
        [KEY.Delete, MOD.ctrl, '1b64'],
        [KEY.End, MOD.ctrl, '1b5b313b3546'],
        [KEY.Home, MOD.ctrl | MOD.shift, '1b5b48'],
        [KEY.End, MOD.ctrl | MOD.shift, '1b5b46'],
      ]) {
        await keyEvent(cdp, key, modifiers);
        await cdp.waitFor(`${fixture}.getState().joinedText.includes('INPUT ${hex}')`,
          { label: `fullscreen ${key.key} with modifiers ${modifiers}`, timeoutMs: 2000 });
      }
      await bind({ 'ctrl-delete': '', 'ctrl-y': 'terminal.delete_word_forward' });
      await receive(KEY.Delete, MOD.ctrl, '1b5b333b357e');
      await receive(KEY.y, MOD.ctrl, '1b64');
      await bind({});
      console.log('PASS terminal first key, focus handoff and remapped forward deletion');
      return;
    }

    // ---- Inactive split pane selection + explicit copy while input is blurred ----
    await cdp.evaluate('window.__plug.dispatchAction("pane.split:right")');
    await cdp.waitFor(
      `window.__plug.getState().world.terminals.length >= 2 && window.__plug.kernel.getActiveAddress() !== ${JSON.stringify(primary)}`,
      { timeoutMs: 10000, label: 'split pane active' },
    );
    const secondary = await cdp.evaluate(`window.__plug.getState().world.terminals.find((t) => t.address !== ${JSON.stringify(primary)})?.address`);
    await cdp.waitFor(
      `!!document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + ${JSON.stringify(secondary)} + '"]')`,
      { timeoutMs: 10000, label: 'secondary pane mounted' },
    );
    // Select in the still-mounted primary pane while the new pane's init/attach is
    // in flight; late attach / deferred active-pane focus must not steal focus.
    // The split can detach the primary grid for a frame before its viewport is restored.
    // Wait only for the drag target, never for the other terminal to attach.
    let attachRow;
    for (let attempt = 0; attempt < 60; attempt++) {
      attachRow = await rowInfo(cdp, primary, 'ALPHA bravo');
      if (attachRow && !attachRow.error) break;
      await sleep(16);
    }
    if (!attachRow || attachRow.error) throw Error('Missing drag target: ' + JSON.stringify(attachRow));
    const attachedAtGestureStart = await cdp.evaluate(
      `!!window.__plug.terminalStates().surfaces[${JSON.stringify(secondary)}]?.attached`,
    );
    await dragCells(cdp, attachRow, 0, attachRow, 8, { settleMs: 80 });
    await cdp.waitFor(
      `window.__plug.terminalStates().surfaces[${JSON.stringify(secondary)}]?.attached`,
      { timeoutMs: 10000, label: 'secondary pane attached' },
    );
    await sleep(250);
    const lateAttachState = await cdp.evaluate(`({
      selection: window.__plug.kernel.manager.getSelectionState(${JSON.stringify(primary)}),
      activeAddress: window.__plug.kernel.getActiveAddress(),
      activeTag: document.activeElement?.tagName,
      activeInSecondary: !!document.activeElement?.closest?.('.plug-terminal-wrap[data-plug-terminal-address="' + ${JSON.stringify(secondary)} + '"]')
    })`);
    check(
      'lateAttachDoesNotStealSelectionFocus',
      attachRow !== null &&
        !attachRow.error &&
        lateAttachState.selection.owns &&
        lateAttachState.activeAddress === primary &&
        lateAttachState.activeTag !== 'TEXTAREA' &&
        !lateAttachState.activeInSecondary,
      { attachedAtGestureStart, lateAttachState },
    );
    await cdp.evaluate(`window.__plug.kernel.focusTerminalAddress(${JSON.stringify(secondary)})`);
    await sleep(150);
    await clearSelection(cdp, primary);
    for (let attempt = 0; attempt < 8; attempt++) {
      const bytes = [...new TextEncoder().encode('node -e "console.log(\'SPLITB_MARKER\')"\r')];
      await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(secondary)}, ${JSON.stringify(bytes)})`);
      const seen = await cdp
        .evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(secondary)}]?.state?.joinedText?.includes('SPLITB_MARKER')`)
        .catch(() => false);
      if (seen) break;
      await sleep(400);
    }
    await cdp.waitFor(
      `window.__plug.terminalStates().surfaces[${JSON.stringify(secondary)}]?.state?.joinedText?.includes('SPLITB_MARKER')`,
      { timeoutMs: 6000, label: 'secondary fixture output' },
    );

    const alphaRow = await rowInfo(cdp, primary, 'ALPHA bravo');
    check('fixtureRowVisible', !!alphaRow && !alphaRow.error, alphaRow);
    await setClipboard(cdp, 'SENTINEL');
    const debug0 = await clipboardDebug(cdp);
    let midState = null;
    await dragCells(cdp, alphaRow, 0, alphaRow, 24, {
      onMid: async () => {
        midState = await cdp.evaluate(`({
          active: document.activeElement?.tagName,
          activeInTerminal: !!document.activeElement?.closest?.('.terminal-surface'),
          owner: window.__plug.kernel.manager.getSelectionOwner(),
          sel: window.__plug.kernel.manager.getSelectionState(${JSON.stringify(primary)})
        })`);
      },
    });
    const afterInactiveDrag = await cdp.evaluate(`({
      activeAddress: window.__plug.kernel.getActiveAddress(),
      activeTag: document.activeElement?.tagName,
      activeInTerminal: !!document.activeElement?.closest?.('.terminal-surface'),
      owner: window.__plug.kernel.manager.getSelectionOwner(),
      sel: window.__plug.kernel.manager.getSelectionState(${JSON.stringify(primary)})
    })`);
    check(
      'inactivePaneDragSelectsWithoutFocus',
      midState?.owner === primary &&
        midState?.activeInTerminal === false &&
        afterInactiveDrag.owner === primary &&
        afterInactiveDrag.activeAddress === primary &&
        afterInactiveDrag.activeTag !== 'TEXTAREA' &&
        afterInactiveDrag.sel.text === 'ALPHA bravo CHARLIE delta',
      { midState, afterInactiveDrag },
    );
    await waitClipboard(cdp, 'ALPHA bravo CHARLIE delta', 'default drag');
    const clipAfterDefaultDrag = await readClipboard(cdp);
    const debugAfterDefaultDrag = await clipboardDebug(cdp);
    check(
      'copyOnSelectByDefault',
      clipAfterDefaultDrag.text === 'ALPHA bravo CHARLIE delta' &&
        debugAfterDefaultDrag.attempts === debug0.attempts + 1,
      { clipAfterDefaultDrag, debug0, debugAfterDefaultDrag },
    );

    await keyEvent(cdp, KEY.C, MOD.ctrl | MOD.shift);
    await waitClipboard(cdp, 'ALPHA bravo CHARLIE delta', 'Ctrl+Shift+C clipboard');
    const afterCtrlShiftC = {
      clip: await readClipboard(cdp),
      debug: await clipboardDebug(cdp),
      toasts: await toastTitles(cdp),
      sel: await selectionState(cdp, primary),
      activeInTerminal: await cdp.evaluate(`!!document.activeElement?.closest?.('.terminal-surface')`),
    };
    check(
      'ctrlShiftCCopyFromBlurredSelection',
      afterCtrlShiftC.clip.text === 'ALPHA bravo CHARLIE delta' &&
        afterCtrlShiftC.debug.attempts === debugAfterDefaultDrag.attempts + 1 &&
        !afterCtrlShiftC.toasts.includes('Copied to clipboard') &&
        afterCtrlShiftC.sel.owns &&
        afterCtrlShiftC.activeInTerminal === false,
      afterCtrlShiftC,
    );

    await setClipboard(cdp, 'SENTINEL');
    await keyEvent(cdp, KEY.Insert, MOD.ctrl);
    await waitClipboard(cdp, 'ALPHA bravo CHARLIE delta', 'Ctrl+Insert clipboard');
    const debugAfterInsert = await clipboardDebug(cdp);
    check(
      'ctrlInsertCopyMatchesTerminalExtraction',
      (await readClipboard(cdp)).text === 'ALPHA bravo CHARLIE delta' &&
        debugAfterInsert.attempts === afterCtrlShiftC.debug.attempts + 1 &&
        !(await toastTitles(cdp)).includes('Copied to clipboard'),
      debugAfterInsert,
    );

    // ---- Select All including unmounted history, focused input, pending never partial ----
    await focusTerminal(cdp, primary);
    await setClipboard(cdp, 'PENDING_SENTINEL');
    const pendingResult = await cdp.evaluate(`(async () => {
      const address = ${JSON.stringify(primary)};
      const pending = window.__plug.kernel.manager.selectAll(address);
      const attempted = await window.__plug.kernel.manager.copySelection(address);
      const ok = await pending;
      const clip = await window.plugTest.readClipboard();
      return { attempted, ok, clip: clip.text, state: window.__plug.kernel.manager.getSelectionState(address) };
    })()`);
    check(
      'selectAllPendingNeverCopiesPartial',
      pendingResult.attempted.copied === false &&
        pendingResult.attempted.reason === 'pending' &&
        pendingResult.clip === 'PENDING_SENTINEL' &&
        pendingResult.ok === true &&
        pendingResult.state.available === true,
      pendingResult,
    );
    await setClipboard(cdp, 'SENTINEL');
    const debugBeforeFocusedCopy = await clipboardDebug(cdp);
    await keyEvent(cdp, KEY.C, MOD.ctrl | MOD.shift);
    await cdp.waitFor(`window.plugTest.readClipboard().then((r) => r.text.includes('HIST 000') && r.text.includes('FIFTH tail words'))`, {
      timeoutMs: 3000,
      label: 'Select All copied',
    });
    const selectAllClip = (await readClipboard(cdp)).text;
    const selectAllChecks = {
      hasOldestHistory: selectAllClip.includes('HIST 000 filler row'),
      hasLastLine: selectAllClip.includes('FIFTH tail words'),
      explicitNewline: selectAllClip.includes('ALPHA bravo CHARLIE delta\nSECOND explicit line'),
      softWrapJoined: /WRAP_START[^\r\n]*WRAP_END/.test(selectAllClip),
      wideGraphemes: selectAllClip.includes('WIDE 漢字😀 end'),
      textareaFocused: await cdp.evaluate(`!!document.activeElement?.closest?.('.terminal-surface') && document.activeElement.tagName === 'TEXTAREA'`),
      debug: await clipboardDebug(cdp),
    };
    check(
      'selectAllIncludesUnmountedHistoryAndSoftWrapRules',
      selectAllChecks.hasOldestHistory &&
        selectAllChecks.hasLastLine &&
        selectAllChecks.explicitNewline &&
        selectAllChecks.softWrapJoined &&
        selectAllChecks.wideGraphemes &&
        selectAllChecks.textareaFocused &&
        selectAllChecks.debug.attempts === debugBeforeFocusedCopy.attempts + 1,
      selectAllChecks,
    );

    // ---- Escape lifecycle: consumed only when it clears a selection ----
    await focusTerminal(cdp, primary);
    await clearSelection(cdp, primary);
    const alphaRow2 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow2, 0, alphaRow2, 10);
    const beforeSelEscape = await selectionState(cdp, primary);
    const escapeInputBefore = await inputCount(cdp, '1b');
    await keyEvent(cdp, KEY.Escape, 0);
    await sleep(150);
    const afterSelEscape = await selectionState(cdp, primary);
    const escapeInputAfterSelection = await inputCount(cdp, '1b');
    check(
      'escapeClearsTerminalSelectionWithoutSendingKey',
      beforeSelEscape.owns &&
        !afterSelEscape.owns &&
        escapeInputAfterSelection === escapeInputBefore &&
        (await cdp.evaluate(`!!document.activeElement?.closest?.('.terminal-surface')`)),
      { beforeSelEscape, afterSelEscape, escapeInputBefore, escapeInputAfterSelection },
    );
    await focusTerminal(cdp, primary);
    await keyEvent(cdp, KEY.Escape, 0);
    await sleep(200);
    const escapeNoSelection = await inputCount(cdp, '1b');
    check('escapeWithNoSelectionReachesChildOnce', escapeNoSelection === escapeInputAfterSelection + 1, {
      escapeInputAfterSelection,
      escapeNoSelection,
    });

    // ---- First typed key after blurred selection goes through once ----
    const alphaRow3 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow3, 0, alphaRow3, 10);
    const preKeySelection = await selectionState(cdp, primary);
    const xBefore = await inputCount(cdp, '78');
    await keyEvent(cdp, KEY.x, 0);
    await sleep(250);
    const afterFirstKey = {
      selection: await selectionState(cdp, primary),
      xCount: await inputCount(cdp, '78'),
      textareaFocused: await cdp.evaluate(`document.activeElement?.tagName === 'TEXTAREA' && !!document.activeElement?.closest?.('.terminal-surface')`),
    };
    check(
      'firstTypedKeyRestoresInputAndDeliversOnce',
      preKeySelection.owns &&
        !afterFirstKey.selection.owns &&
        afterFirstKey.xCount === xBefore + 1 &&
        afterFirstKey.textareaFocused,
      { preKeySelection, xBefore, afterFirstKey },
    );

    // ---- IME composition after a blurred selection restores input once ----
    const alphaRowIme = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRowIme, 0, alphaRowIme, 10);
    const beforeIme = {
      selection: await selectionState(cdp, primary),
      activeTag: await cdp.evaluate('document.activeElement?.tagName'),
    };
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Process',
      code: 'Process',
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
      isSystemKey: true,
    });
    await cdp.send('Input.imeSetComposition', { text: '漢', selectionStart: 1, selectionEnd: 1 });
    await sleep(100);
    const duringIme = await cdp.evaluate(`({
      activeTag: document.activeElement?.tagName,
      activeInTerminal: !!document.activeElement?.closest?.('.terminal-surface'),
      selection: window.__plug.kernel.manager.getSelectionState(${JSON.stringify(primary)})
    })`);
    await cdp.send('Input.insertText', { text: '漢' });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Process',
      code: 'Process',
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
    });
    await sleep(300);
    const imeInputCount = await cdp.evaluate(
      `(window.__plug.terminalStates().surfaces[${JSON.stringify(primary)}]?.state?.joinedText.match(/INPUT e6bca2/g) || []).length`,
    );
    check(
      'imeAfterSelectionRestoresInputAndCommitsOnce',
      beforeIme.selection.owns &&
        beforeIme.activeTag !== 'TEXTAREA' &&
        duringIme.activeTag === 'TEXTAREA' &&
        duringIme.activeInTerminal &&
        !duringIme.selection.owns &&
        imeInputCount === 1,
      { beforeIme, duringIme, imeInputCount },
    );

    // ---- Simple click focuses, then typing works ----
    const alphaRow3b = await rowInfo(cdp, primary, 'ALPHA bravo');
    const secondRow = await rowInfo(cdp, primary, 'SECOND explicit');
    await dragCells(cdp, alphaRow3b, 0, alphaRow3b, 8);
    await clickAt(cdp, secondRow.x + 6 * secondRow.cellW, secondRow.y + secondRow.height / 2);
    const afterSimpleClick = {
      textareaFocused: await cdp.evaluate(`document.activeElement?.tagName === 'TEXTAREA' && !!document.activeElement?.closest?.('.terminal-surface')`),
      selection: await selectionState(cdp, primary),
    };
    const zBefore = await inputCount(cdp, '7a');
    await keyEvent(cdp, KEY.z, 0);
    await sleep(220);
    const zAfter = await inputCount(cdp, '7a');
    check(
      'simpleClickFocusesAndNextKeyWorks',
      afterSimpleClick.textareaFocused && !afterSimpleClick.selection.owns && zAfter === zBefore + 1,
      { afterSimpleClick, zBefore, zAfter },
    );

    // ---- Backward multi-row drag vs soft wrap / wide graphemes ----
    const secondRow2 = await rowInfo(cdp, primary, 'SECOND explicit');
    const alphaRow4 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, secondRow2, 19, alphaRow4, 0, { startFrac: 0.8, endFrac: 0.2 });
    await setClipboard(cdp, 'SENTINEL');
    await keyEvent(cdp, KEY.Insert, MOD.ctrl);
    await waitClipboard(cdp, 'ALPHA bravo CHARLIE delta\nSECOND explicit line', 'backward multi-row copy');
    check('backwardDragExplicitNewlineExact', (await readClipboard(cdp)).text === 'ALPHA bravo CHARLIE delta\nSECOND explicit line');

    const wrapRow = await rowInfo(cdp, primary, 'WRAP_START');
    await clearSelection(cdp, primary);
    await multiClick(cdp, wrapRow.x + 12, wrapRow.y + wrapRow.height / 2, 3);
    await sleep(150);
    await setClipboard(cdp, 'SENTINEL');
    await keyEvent(cdp, KEY.C, MOD.ctrl | MOD.shift);
    const expectedWrap = `WRAP_START ${'abcdefghij '.repeat(20)}WRAP_END`;
    await waitClipboard(cdp, expectedWrap, 'triple click wrapped logical line');
    check('tripleClickLogicalLineJoinsSoftWrap', (await readClipboard(cdp)).text === expectedWrap);

    const wideRow = await rowInfo(cdp, primary, 'WIDE 漢字');
    await clearSelection(cdp, primary);
    await multiClick(cdp, wideRow.x + wideRow.cellW * 6, wideRow.y + wideRow.height / 2, 3);
    await sleep(150);
    await setClipboard(cdp, 'SENTINEL');
    await keyEvent(cdp, KEY.Insert, MOD.ctrl);
    await waitClipboard(cdp, 'WIDE 漢字😀 end', 'wide grapheme line copy');
    check('wideGraphemesCopyIntact', (await readClipboard(cdp)).text === 'WIDE 漢字😀 end');

    // ---- Shell Ctrl+A reaches the child ----
    await focusTerminal(cdp, primary);
    await clearSelection(cdp, primary);
    const ctrlABefore = await inputCount(cdp, '01');
    await keyEvent(cdp, KEY.a, MOD.ctrl);
    await sleep(220);
    const ctrlAAfter = await inputCount(cdp, '01');
    const ctrlASelection = await selectionState(cdp, primary);
    check('shellCtrlAPreserved', ctrlAAfter === ctrlABefore + 1 && !ctrlASelection.owns, { ctrlABefore, ctrlAAfter, ctrlASelection });

    // ---- Unrelated editable control is not intercepted ----
    await cdp.evaluate('window.__plug.dispatchAction("app.settings")');
    await cdp.waitFor(`!!document.querySelector('.plug-settings-search-input')`, { timeoutMs: 4000, label: 'settings overlay input' });
    await setClipboard(cdp, 'SENTINEL');
    const attemptsBeforeEditable = (await clipboardDebug(cdp)).attempts;
    await cdp.evaluate(`document.querySelector('.plug-settings-search-input')?.focus()`);
    await keyEvent(cdp, KEY.C, MOD.ctrl | MOD.shift);
    await sleep(200);
    const editableResult = {
      clip: (await readClipboard(cdp)).text,
      attempts: (await clipboardDebug(cdp)).attempts - attemptsBeforeEditable,
    };
    await keyEvent(cdp, KEY.Escape, 0);
    await sleep(150);
    check('unrelatedEditableControlUnaffected', editableResult.clip === 'SENTINEL' && editableResult.attempts === 0, editableResult);

    // ---- Copy-on-select, exact once per completed gesture ----
    await clearSelection(cdp, primary);
    await setClipboard(cdp, 'SENTINEL');
    const autoStart = await clipboardDebug(cdp);
    const alphaRow5 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow5, 0, alphaRow5, 24, { settleMs: 300 });
    await waitClipboard(cdp, 'ALPHA bravo CHARLIE delta', 'auto copy drag');
    await sleep(150);
    const autoAfterDrag = await clipboardDebug(cdp);
    check('copyOnSelectDragWritesOnce', autoAfterDrag.attempts === autoStart.attempts + 1 && (await readClipboard(cdp)).text === 'ALPHA bravo CHARLIE delta', {
      autoStart,
      autoAfterDrag,
    });

    const secondRow3 = await rowInfo(cdp, primary, 'SECOND explicit');
    await setClipboard(cdp, 'SENTINEL');
    const beforeDouble = await clipboardDebug(cdp);
    await multiClick(cdp, secondRow3.x + 9 * secondRow3.cellW, secondRow3.y + secondRow3.height / 2, 2);
    await sleep(750);
    const doubleResult = { clip: (await readClipboard(cdp)).text, debug: await clipboardDebug(cdp), sel: await selectionState(cdp, primary) };
    check('copyOnSelectDoubleClickWritesWordOnce', doubleResult.clip === 'explicit' && doubleResult.debug.attempts === beforeDouble.attempts + 1, {
      beforeDouble,
      doubleResult,
    });

    const wrapRow2 = await rowInfo(cdp, primary, 'WRAP_START');
    await setClipboard(cdp, 'SENTINEL');
    const beforeTriple = await clipboardDebug(cdp);
    await multiClick(cdp, wrapRow2.x + 12, wrapRow2.y + wrapRow2.height / 2, 3);
    await sleep(800);
    const tripleResult = { clip: (await readClipboard(cdp)).text, debug: await clipboardDebug(cdp) };
    check('copyOnSelectTripleClickWritesFinalLineOnce', tripleResult.clip === expectedWrap && tripleResult.debug.attempts === beforeTriple.attempts + 1, {
      beforeTriple,
      tripleResult,
    });

    // Canceled multi-click: Escape before the coalesced write.
    const secondRow4 = await rowInfo(cdp, primary, 'SECOND explicit');
    await setClipboard(cdp, 'SENTINEL');
    const beforeCancel = await clipboardDebug(cdp);
    await multiClick(cdp, secondRow4.x + 9 * secondRow4.cellW, secondRow4.y + secondRow4.height / 2, 2);
    await keyEvent(cdp, KEY.Escape, 0);
    await sleep(750);
    const cancelResult = { clip: (await readClipboard(cdp)).text, debug: await clipboardDebug(cdp), sel: await selectionState(cdp, primary) };
    check('copyOnSelectCanceledMultiClickNoWrite', cancelResult.clip === 'SENTINEL' && cancelResult.debug.attempts === beforeCancel.attempts && !cancelResult.sel.owns, {
      beforeCancel,
      cancelResult,
    });

    // Keyboard Select All does not auto-copy.
    await focusTerminal(cdp, primary);
    await clearSelection(cdp, primary);
    await setClipboard(cdp, 'SENTINEL');
    const beforeSelectAllAuto = await clipboardDebug(cdp);
    await keyEvent(cdp, KEY.A, MOD.ctrl | MOD.shift);
    await cdp.waitFor(`window.__plug.kernel.manager.hasSelection(${JSON.stringify(primary)})`, { timeoutMs: 4000, label: 'select all ready' });
    await sleep(800);
    const selectAllAuto = { clip: (await readClipboard(cdp)).text, debug: await clipboardDebug(cdp) };
    check('keyboardSelectAllNoAutoCopy', selectAllAuto.clip === 'SENTINEL' && selectAllAuto.debug.attempts === beforeSelectAllAuto.attempts, {
      beforeSelectAllAuto,
      selectAllAuto,
    });

    // ---- Clipboard failure feedback ----
    await clearSelection(cdp, primary);
    await cdp.evaluate('window.__plug.getState().toasts.forEach((t) => window.__plug.kernel.dismissToast(t.id))');
    const alphaRow6 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow6, 0, alphaRow6, 12);
    await setClipboard(cdp, 'SENTINEL');
    const beforeFailure = {
      debug: await clipboardDebug(cdp),
      successes: (await toastTitles(cdp)).filter((t) => t === 'Copied to clipboard').length,
    };
    await cdp.evaluate(`(() => {
      const kernel = window.__plug.kernel;
      window.__qaOriginalBridge = kernel.bridge;
      kernel.bridge = { writeClipboardText: async () => ({ ok: false }) };
    })()`);
    await keyEvent(cdp, KEY.C, MOD.ctrl | MOD.shift);
    await sleep(400);
    const failure = {
      clip: (await readClipboard(cdp)).text,
      debug: await clipboardDebug(cdp),
      toasts: await toastTitles(cdp),
      selection: await selectionState(cdp, primary),
      bridgeReplaced: await cdp.evaluate(`window.__qaOriginalBridge && window.__plug.kernel.bridge !== window.__qaOriginalBridge`),
      bridgeDirect: await cdp.evaluate(`window.__plug.kernel.bridge.writeClipboardText('DIRECT').then((r) => r)`),
    };
    await cdp.evaluate(`(() => { window.__plug.kernel.bridge = window.__qaOriginalBridge; delete window.__qaOriginalBridge; })()`);
    await sleep(100);
    check(
      'clipboardFailureShowsErrorNoSuccess',
      failure.clip === 'SENTINEL' &&
        failure.debug.failures === beforeFailure.debug.failures + 1 &&
        failure.toasts.includes('Copy failed') &&
        failure.toasts.filter((t) => t === 'Copied to clipboard').length === beforeFailure.successes,
      { beforeFailure, failure },
    );

    // ---- Cross-pane / tab / space transitions clear outgoing selection ----
    await clearSelection(cdp, primary);
    const alphaRow7 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow7, 0, alphaRow7, 8);
    const beforePaneSwitch = await selectionState(cdp, primary);
    await cdp.evaluate(`window.__plug.kernel.focusTerminalAddress(${JSON.stringify(secondary)})`);
    await sleep(200);
    const afterPaneSwitch = await selectionState(cdp, primary);
    check('paneSwitchClearsOutgoingSelection', beforePaneSwitch.owns && !afterPaneSwitch.owns, { beforePaneSwitch, afterPaneSwitch });

    // Switch back to primary by clicking its row header (real header pointer path).
    const primaryHeader = await cdp.evaluate(`(() => {
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + ${JSON.stringify(primary)} + '"]');
      const pane = wrap?.closest('.plug-pane');
      const header = pane?.querySelector('.plug-pane-header');
      const r = header?.getBoundingClientRect();
      return r ? { x: r.x + 50, y: r.y + r.height / 2 } : null;
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: primaryHeader.x, y: primaryHeader.y, button: 'left', buttons: 1, clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: primaryHeader.x + 2, y: primaryHeader.y, button: 'left', buttons: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: primaryHeader.x + 2, y: primaryHeader.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(250);
    const headerResult = await cdp.evaluate(`({
      activeAddress: window.__plug.kernel.getActiveAddress(),
      textareaFocused: document.activeElement?.tagName === 'TEXTAREA' && !!document.activeElement?.closest?.('.terminal-surface')
    })`);
    check('paneHeaderClickFocusesPaneTerminal', headerResult.activeAddress === primary && headerResult.textareaFocused, headerResult);

    // Tab transition clears outgoing selection.
    const alphaRow8 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow8, 0, alphaRow8, 8);
    const beforeTab = await selectionState(cdp, primary);
    await cdp.evaluate('window.__plug.dispatchAction("tab.new")');
    await sleep(500);
    const afterTab = await selectionState(cdp, primary);
    check('tabSwitchClearsOutgoingSelection', beforeTab.owns && !afterTab.owns, { beforeTab, afterTab });
    await cdp.evaluate('window.__plug.dispatchAction("tab.prev")');
    await sleep(400);

    // Space transition clears outgoing selection.
    await cdp.waitFor(`window.__plug.kernel.getActiveAddress() === ${JSON.stringify(primary)}`, { timeoutMs: 4000, label: 'primary tab active' });
    await focusTerminal(cdp, primary);
    await clearSelection(cdp, primary);
    const alphaRow9 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow9, 0, alphaRow9, 8);
    const beforeSpace = await selectionState(cdp, primary);
    const firstSpaceKey = await cdp.evaluate('window.__plug.kernel.getActiveContext().spaceEntry.key');
    await cdp.evaluate(`window.__plug.kernel.getApi().spaceNew({ name: 'Other QA Space' })`);
    await sleep(400);
    const afterSpace = await selectionState(cdp, primary);
    check('spaceSwitchClearsOutgoingSelection', beforeSpace.owns && !afterSpace.owns, { beforeSpace, afterSpace });
    await cdp.evaluate(`window.__plug.kernel.selectSpace(${JSON.stringify(firstSpaceKey)})`);
    await sleep(400);
    await cdp.waitFor(`window.__plug.kernel.getActiveAddress() === ${JSON.stringify(primary)}`, { timeoutMs: 4000, label: 'primary space restored' });

    // ---- Live theme change preserves selection, instance and viewport; screenshots ----
    await focusTerminal(cdp, primary);
    await clearSelection(cdp, primary);
    const alphaRow10 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await dragCells(cdp, alphaRow10, 0, alphaRow10, 18);
    await sleep(150);
    const beforeTheme = await cdp.evaluate(`(() => {
      const addr = ${JSON.stringify(primary)};
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + addr + '"]');
      const w = wrap?.querySelector('.wterm');
      const surface = window.__plug.terminalStates().surfaces[addr];
      const el = wrap?.querySelector('.terminal-surface');
      return {
        instance: surface?.instanceId,
        scrollTop: w?.scrollTop,
        selection: surface?.state?.selectedText,
        owns: window.__plug.kernel.manager.hasSelection(addr),
        selectionBg: el ? getComputedStyle(el).getPropertyValue('--term-selection-bg').trim() : '',
        theme: window.__plug.getState().themeId
      };
    })()`);
    const darkFull = join(run.screensDir, 'selection-dark-full.png');
    await cdp.screenshot(darkFull);
    screenshots.push(darkFull);
    await cdp.evaluate('window.__plug.setSettings({ theme: "light" })');
    await cdp.waitFor(`window.__plug.getState().themeId === 'light'`, { timeoutMs: 4000, label: 'light theme' });
    await sleep(250);
    const afterLight = await cdp.evaluate(`(() => {
      const addr = ${JSON.stringify(primary)};
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + addr + '"]');
      const w = wrap?.querySelector('.wterm');
      const surface = window.__plug.terminalStates().surfaces[addr];
      const el = wrap?.querySelector('.terminal-surface');
      return {
        instance: surface?.instanceId,
        scrollTop: w?.scrollTop,
        selection: surface?.state?.selectedText,
        owns: window.__plug.kernel.manager.hasSelection(addr),
        selectionBg: el ? getComputedStyle(el).getPropertyValue('--term-selection-bg').trim() : '',
        theme: window.__plug.getState().themeId
      };
    })()`);
    const lightFull = join(run.screensDir, 'selection-light-full.png');
    await cdp.screenshot(lightFull);
    screenshots.push(lightFull);
    check(
      'liveThemePreservesSelectionInstanceViewport',
      beforeTheme.owns &&
        afterLight.owns &&
        beforeTheme.selection === afterLight.selection &&
        beforeTheme.instance === afterLight.instance &&
        beforeTheme.scrollTop === afterLight.scrollTop &&
        beforeTheme.selectionBg !== afterLight.selectionBg &&
        beforeTheme.selectionBg !== '' &&
        afterLight.selectionBg !== '',
      { beforeTheme, afterLight },
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 760, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(450);
    const lightNarrow = join(run.screensDir, 'selection-light-narrow.png');
    await cdp.screenshot(lightNarrow);
    screenshots.push(lightNarrow);
    const narrowState = await cdp.evaluate(`(() => {
      const addr = ${JSON.stringify(primary)};
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + addr + '"]');
      const surface = window.__plug.terminalStates().surfaces[addr];
      return {
        instance: surface?.instanceId,
        owns: window.__plug.kernel.manager.hasSelection(addr),
        selection: surface?.state?.selectedText,
        wrapWidth: wrap?.getBoundingClientRect().width
      };
    })()`);
    await cdp.evaluate('window.__plug.setSettings({ theme: "dark" })');
    await cdp.waitFor(`window.__plug.getState().themeId === 'dark'`, { timeoutMs: 4000, label: 'dark theme narrow' });
    await sleep(250);
    const darkNarrow = join(run.screensDir, 'selection-dark-narrow.png');
    await cdp.screenshot(darkNarrow);
    screenshots.push(darkNarrow);
    const darkNarrowState = await cdp.evaluate(`(() => {
      const addr = ${JSON.stringify(primary)};
      const wrap = document.querySelector('.plug-terminal-wrap[data-plug-terminal-address="' + addr + '"]');
      const surface = window.__plug.terminalStates().surfaces[addr];
      const el = wrap?.querySelector('.terminal-surface');
      return {
        instance: surface?.instanceId,
        owns: window.__plug.kernel.manager.hasSelection(addr),
        selection: surface?.state?.selectedText,
        selectionBg: el ? getComputedStyle(el).getPropertyValue('--term-selection-bg').trim() : '',
        theme: window.__plug.getState().themeId
      };
    })()`);
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await sleep(350);
    check(
      'narrowBoundsKeepSelectionAndThemeLive',
      narrowState.owns &&
        narrowState.instance === beforeTheme.instance &&
        narrowState.wrapWidth < beforeThemeWidthFallback() &&
        darkNarrowState.owns &&
        darkNarrowState.selection === beforeTheme.selection &&
        darkNarrowState.instance === beforeTheme.instance &&
        darkNarrowState.selectionBg !== afterLight.selectionBg,
      { narrowState, darkNarrowState, beforeTheme, afterLight },
    );

    // ---- Release outside the pane retires gesture; next interaction still works ----
    await clearSelection(cdp, primary);
    const alphaRow11 = await rowInfo(cdp, primary, 'ALPHA bravo');
    await setClipboard(cdp, 'SENTINEL');
    await dragCells(cdp, alphaRow11, 0, alphaRow11, 12, {
      endX: 100,
      endY: alphaRow11.y + alphaRow11.height / 2,
      release: { x: 100, y: alphaRow11.y + alphaRow11.height / 2 },
      settleMs: 350,
    });
    const releaseOutsideClip = (await readClipboard(cdp)).text;
    // A fresh simple click + key must still work (no stuck gesture/focus suppression).
    const outsideClickX = alphaRow11.x + 6 * alphaRow11.cellW;
    const outsideClickY = alphaRow11.y + alphaRow11.height / 2;
    const outsideClickTarget = await cdp.evaluate(`(() => { const e = document.elementFromPoint(${outsideClickX}, ${outsideClickY}); return e ? (e.className || e.tagName) : null; })()`);
    await clickAt(cdp, outsideClickX, outsideClickY);
    await sleep(150);
    const afterOutsideClick = await cdp.evaluate(`({
      activeAddress: window.__plug.kernel.getActiveAddress(),
      activeTag: document.activeElement?.tagName,
      activeInTerminal: !!document.activeElement?.closest?.('.terminal-surface'),
      selectionOwner: window.__plug.kernel.manager.getSelectionOwner(),
      domSelection: getSelection().toString().slice(0, 80),
      domCollapsed: getSelection().isCollapsed
    })`);
    const yBefore = await inputCount(cdp, '79');
    await keyEvent(cdp, KEY.y, 0);
    await sleep(300);
    const yAfter = await inputCount(cdp, '79');
    const afterOutsideKey = await cdp.evaluate(`({
      activeAddress: window.__plug.kernel.getActiveAddress(),
      activeTag: document.activeElement?.tagName,
      owner: window.__plug.kernel.manager.getSelectionOwner(),
      tail: window.__plug.terminalStates().surfaces[${JSON.stringify(primary)}]?.state?.joinedText.split('\\n').slice(-4)
    })`);
    check(
      'releaseOutsideRetiresGesture',
      releaseOutsideClip === 'SENTINEL' && yAfter === yBefore + 1,
      { releaseOutsideClip, outsideClickTarget, yBefore, yAfter, afterOutsideClick, afterOutsideKey },
    );

    await checkPaneBoundary(cdp, run, screenshots);
    const debugFinal = await clipboardDebug(cdp);
    check('clipboardStatsConsistent', debugFinal.attempts === debugFinal.successes + debugFinal.failures, debugFinal);

    const pass = Object.values(checks).every((v) => v === true);
    const report = {
      pass,
      checks,
      screenshots: screenshots.map((f) => f.split(/[\\/]/).slice(-2).join('/')),
      clipboardDebug: debugFinal,
      versions: iso.versions,
      runId: run.runId,
    };
    writeReport('terminal-selection.json', report);
    console.log(JSON.stringify(report, null, 2));
    if (!pass) process.exitCode = 1;
  } catch (e) {
    const report = { pass: false, error: e instanceof Error ? e.stack || e.message : String(e), checks };
    writeReport('terminal-selection.json', report);
    console.error(report.error);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = 1;
  } finally {
    if (host) {
      if (clipboardSaved) {
        try {
          await host.cdp.evaluate('window.plugTest.restoreClipboard()');
        } catch {}
      }
      await host.close();
    }
    if (iso) {
      try {
        stopIsolatedCore(run);
      } catch (e) {
        console.error('isolated core stop failed:', e);
      }
    }
  }
}

// Width reference for the narrow-bounds check: the full default window is wider than this.
function beforeThemeWidthFallback() {
  return 900;
}

void main();
