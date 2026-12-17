// Adapters are imported lazily by engine so each run loads only the selected pinned build.

const FONT_FAMILY = '"Cascadia Mono", "Consolas", "Courier New", monospace';
const FONT_SIZE = 14;
const THEME = { background: '#0b0f14', foreground: '#e6edf3', cursor: '#58a6ff' };
const BAR_H = 38; // UI chrome above the stage, excluded from cell geometry

const params = new URLSearchParams(location.search);
const engineName = params.get('engine');
const mode = params.get('mode') || 'live';

const el = (id) => document.getElementById(id);
const statusEl = el('status');
const diagEl = el('diag');
const engineLabel = el('engine-label');
const isolationEl = el('isolation');
const hostEl = el('term-host');
const slotA = el('slot-a');
const slotB = el('slot-b');

let info = null;
let adapter = null;
let cols = 100, rows = 28;
let focused = false;
let activeSlot = 'a';
let terminalInfo = null;
let lastCreditPromise = Promise.resolve();
let pendingDataSeq = 0;
let pendingDataBytes = 0;
let stats = {
  dataFrames: 0, dataBytes: 0, dataWriteMs: [], lastWriteMs: 0,
  replyEvents: 0, humanEvents: 0, humanBytes: 0,
  lastReplyBytes: 0, lastHuman: '', pasteInit: null,
  lastMode5522Event: null, coreResizeEvents: [],
  pendingKeyTimes: [], inputLatencyMs: [], lastPaintAt: 0,
};

function setDiag(msg) {
  const line = `[${new Date().toISOString().slice(11, 23)}] ${msg}`;
  diagEl.textContent = (line + '\n' + diagEl.textContent).split('\n').slice(0, 12).join('\n');
}

function measureSharedCell() {
  // One shared measurement for both adapters; viewport geometry is shared, not per-adapter.
  const canvas = measureSharedCell._canvas || (measureSharedCell._canvas = document.createElement('canvas'));
  const ctx = canvas.getContext('2d');
  ctx.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
  const w = ctx.measureText('MMMMMMMMMM').width / 10;
  const rowH = Math.round(FONT_SIZE * 1.25);
  return { width: Math.round(w * 100) / 100, height: rowH };
}

function computeGridForContainer(container) {
  const cell = measureSharedCell();
  const rect = container.getBoundingClientRect();
  // Container padding/box: use content box; our slots have no padding.
  const width = rect.width || 900;
  const height = rect.height || 560;
  // Reserve ~16 px for scrollbar/canvas rounding like xterm.
  const c = Math.max(20, Math.floor((width - 16) / cell.width));
  const r = Math.max(6, Math.floor(height / cell.height));
  return { cols: c, rows: r };
}

async function makeAdapter(name) {
  if (name === 'xterm') {
    const m = await import('./adapters/xterm-adapter.js');
    return new m.XtermAdapter();
  }
  const m = await import('./adapters/ghostty-adapter.js');
  return new m.GhosttyAdapter();
}

async function createAdapter(grid) {
  const a = await makeAdapter(engineName);
  await a.init({ host: hostEl, cols: grid.cols, rows: grid.rows, fontFamily: FONT_FAMILY, fontSize: FONT_SIZE, theme: THEME });
  a.onHumanData((data) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : (data instanceof Uint8Array ? data : new Uint8Array(data));
    stats.humanEvents++;
    stats.humanBytes += bytes.length;
    stats.lastHuman = typeof data === 'string' ? data.slice(0, 80) : '<human>' + new TextDecoder().decode(bytes).slice(0, 80);
    if (info && info.mode !== 'fixture' && terminalInfo) {
      window.spike.sendInput(Array.from(bytes)).catch((e) => setDiag('sendInput failed: ' + e.message));
    }
  });
  a.onReply((data) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
    stats.replyEvents++;
    stats.lastReplyBytes = bytes.length;
    if (info && info.mode !== 'fixture' && terminalInfo) {
      window.spike.sendReply(Array.from(bytes)).catch((e) => setDiag('sendReply failed: ' + e.message));
    } else {
      window.spike.hostLog({ event: 'fixture-reply', bytes: bytes.length, hex: Array.from(bytes).slice(0, 64).map((b) => b.toString(16).padStart(2, '0')).join(' ') });
    }
  });
  return a;
}

function setSlot(name) {
  activeSlot = name;
  for (const [n, slot] of [['a', slotA], ['b', slotB]]) {
    slot.classList.toggle('active', n === name);
  }
  if (name === 'b' && hostEl.parentElement !== slotB) slotB.appendChild(hostEl);
  if (name === 'a' && hostEl.parentElement !== slotA) slotA.appendChild(hostEl);
}

async function resizeToSlot() {
  const active = activeSlot === 'b' ? slotB : slotA;
  const grid = computeGridForContainer(active);
  cols = grid.cols; rows = grid.rows;
  adapter.resize(cols, rows);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (info && info.mode !== 'fixture' && terminalInfo) {
    await window.spike.sendResize(cols, rows);
  }
  setStatus();
  return { cols, rows };
}

function focusTerminal() {
  adapter.focus();
  focused = true;
  if (info && info.mode !== 'fixture' && terminalInfo) {
    window.spike.noteFocus(true).catch(() => {});
  }
  setStatus();
}

function setStatus(extra) {
  const a = adapter;
  const grid = a ? `${cols}x${rows}` : '—';
  statusEl.textContent = `${engineName} · ${mode} · ${grid} · ${focused ? 'focused' : 'blurred'}${extra ? ' · ' + extra : ''}`;
}

function waitFrames(n = 2) {
  return new Promise((resolve) => {
    let left = n;
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const tick = () => {
      left -= 1;
      if (left <= 0) { finish(); return; }
      step();
    };
    const step = () => {
      let fired = false;
      const once = () => { if (fired) return; fired = true; tick(); };
      requestAnimationFrame(once);
      setTimeout(once, 80);
    };
    step();
  });
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let queue = Promise.resolve();
function enqueueWrite(fn) {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

async function ingestCoreData(payload) {
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  stats.dataFrames++;
  stats.dataBytes += bytes.length;
  pendingDataBytes += bytes.length;
  pendingDataSeq++;
  const start = performance.now();
  try {
    await queue;
    queue = adapter.write(bytes);
    await queue;
    stats.lastWriteMs = performance.now() - start;
    stats.dataWriteMs.push(stats.lastWriteMs);
    if (stats.dataWriteMs.length > 2000) stats.dataWriteMs.shift();
  } catch (e) {
    setDiag('write failed: ' + (e && e.message || e));
  } finally {
    pendingDataBytes -= bytes.length;
    if (terminalInfo) {
      try { await window.spike.credit(bytes.length); } catch {}
    }
    // Wait for the next painted frame, then match pending human key timestamps.
    await waitFrames(1);
    stats.lastPaintAt = performance.now();
    if (stats.pendingKeyTimes.length) {
      const pending = stats.pendingKeyTimes.splice(0);
      for (const t of pending) stats.inputLatencyMs.push(stats.lastPaintAt - t);
      if (stats.inputLatencyMs.length > 1000) stats.inputLatencyMs.splice(0, stats.inputLatencyMs.length - 1000);
    }
  }
}

async function init() {
  info = await window.spike.info();
  engineLabel.textContent = `${engineName}`;
  isolationEl.textContent = `isolated core ${info.coreId.slice(0, 8)} · ${info.socketPath.replace(/^.*pipe\\/, 'pipe\\')}`;
  setDiag(`info ${JSON.stringify({ engine: info.engine, mode: info.mode, coreId: info.coreId, versions: info.versions })}`);
  if (mode === 'fixture') {
    cols = 100; rows = 28;
    adapter = await createAdapter({ cols, rows });
    // Slot A geometry drives actual grid; keep fixed 100x28 shared viewport for replay.
    adapter.resize(cols, rows);
    setStatus('fixture-ready');
  } else {
    const grid = computeGridForContainer(slotA);
    cols = grid.cols; rows = grid.rows;
    adapter = await createAdapter({ cols, rows });
    // Recompute after adapter init because WTerm CSS may affect host metrics.
    adapter.resize(cols, rows);
    await waitFrames(2);
    const cell = adapter.getCellSize();
    window.spike.onCoreData((payload) => { ingestCoreData(payload); });
    window.spike.onCoreClose((ev) => { setDiag('core stream closed ' + JSON.stringify(ev)); setStatus('closed'); });
    window.spike.onCoreResize((ev) => { stats.coreResizeEvents.push(ev); });
    if (mode === 'custom') {
      setStatus('custom-ready');
    } else {
      window.spike.startTerminal({
        cols, rows,
        display: { fg: THEME.foreground, bg: THEME.background, cursor: THEME.cursor, cell: [Math.round(cell[0]), Math.round(cell[1])] },
      }).then((res) => {
        if (!res || !res.ok) { setDiag('startTerminal failed: ' + JSON.stringify(res)); return; }
        terminalInfo = res;
        setDiag(`terminal ${res.address} channel=${res.channel} automatic_input=${res.automaticInput} identity=${res.identity}`);
        // Send display facts after negotiation too.
        window.spike.sendFacts({ fg: THEME.foreground, bg: THEME.background, cursor: THEME.cursor, cell: [Math.round(cell[0]), Math.round(cell[1])] }).catch(() => {});
        setStatus();
        setTimeout(() => { focusTerminal(); }, 100);
      }).catch((e) => setDiag('startTerminal error: ' + (e && e.message || e)));
    }

    const hostRect = hostEl.getBoundingClientRect();
    hostEl.addEventListener('focusin', () => { if (!focused) { focused = true; window.spike.noteFocus(true).catch(() => {}); setStatus(); } });
    hostEl.addEventListener('focusout', () => { /* window blur handles loss; moving focus between child inputs does not blur terminal */ });
    window.addEventListener('blur', () => { if (focused) { focused = false; window.spike.noteFocus(false).catch(() => {}); setStatus(); } });
    window.addEventListener('focus', () => { /* focus stays until host input focus */ });
  }

  async function copySelection() {
    const text = adapter && adapter.getSelectedText ? adapter.getSelectedText() : '';
    if (!text) return { ok: false, reason: 'no selection' };
    await window.spike.setClipboardText(text);
    await window.spike.setOsClipboardText(text).catch(() => {});
    stats.lastCopiedText = text;
    stats.lastCopiedLength = text.length;
    return { ok: true, length: text.length, text };
  }

  // Shared keyboard paste interception: explicit user paste goes through the host clipboard path.
  document.addEventListener('keydown', (e) => {
    if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
      stats.pendingKeyTimes.push(performance.now());
    }
    if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyC' && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      copySelection().then((r) => setDiag('copy: ' + JSON.stringify({ ok: r.ok, length: r.length }))).catch((err) => setDiag('copy failed: ' + err.message));
      return;
    }
    const pasteChord = (e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'KeyV') || (e.shiftKey && e.code === 'Insert');
    if (pasteChord && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.spike.pasteClipboard().then((res) => {
        stats.pasteInit = res;
        setDiag('paste: ' + JSON.stringify(res));
        if (res && res.path === 'ctrl-v') {
          // fallback path already sent ctrl-v to app
        }
      }).catch((err) => setDiag('paste failed: ' + err.message));
      return;
    }
    if (engineName === 'xterm' || engineName === 'ghostty') {
      // let adapter handle typing
    }
  }, true);

  el('paste-btn').addEventListener('click', () => {
    focusTerminal();
    window.spike.pasteClipboard().then((res) => { stats.pasteInit = res; setDiag('paste: ' + JSON.stringify(res)); })
      .catch((err) => setDiag('paste failed: ' + err.message));
  });
  el('focus-btn').addEventListener('click', () => focusTerminal());
  el('move-btn').addEventListener('click', () => { moveSurface(activeSlot === 'a' ? 'b' : 'a'); });

  window.__spike = {
    info,
    async getState() {
      const a = await adapter.getState();
      return {
        ...a,
        engineName,
        mode,
        focused,
        activeSlot,
        selectedText: adapter && adapter.getSelectedText ? adapter.getSelectedText() : '',
        lastVirtualError: adapter ? adapter.lastVirtualError || null : null,
        stats: {
          ...stats,
          pendingKeyTimes: undefined,
          inputLatencyMs: undefined,
          dataWriteMs: undefined,
          writeP95Ms: p95(stats.dataWriteMs),
          writeCount: stats.dataWriteMs.length,
          inputLatencyP95Ms: p95(stats.inputLatencyMs),
          inputLatencyCount: stats.inputLatencyMs.length,
          inputLatencySamples: [...stats.inputLatencyMs],
          pendingDataBytes,
          jsHeap: typeof performance !== 'undefined' && performance.memory ? {
            usedJSHeapSize: performance.memory.usedJSHeapSize,
            totalJSHeapSize: performance.memory.totalJSHeapSize,
          } : null,
        },
        clipboard: await window.spike.clipboardSummary(),
        logs: await window.spike.getLogs(),
        metrics: await window.spike.metrics(),
      };
    },
    async startCustomTerminal(argv, cwd) {
      // Live-core test helper: create a real herdr-core terminal for this run and attach to it.
      const active = activeSlot === 'b' ? slotB : slotA;
      const grid = computeGridForContainer(active);
      cols = grid.cols; rows = grid.rows;
      if (adapter) adapter.dispose();
      adapter = await createAdapter(grid);
      adapter.resize(cols, rows);
      await waitFrames(2);
      const cell = adapter.getCellSize();
      const display = { fg: THEME.foreground, bg: THEME.background, cursor: THEME.cursor, cell: [Math.round(cell[0]), Math.round(cell[1])] };
      const created = await window.spike.createTerminalOnly({ argv, cwd, cols, rows, display });
      if (!created || !created.ok) return created;
      const attached = await window.spike.attachTerminal({ address: created.address, cols, rows, display });
      terminalInfo = { ok: true, address: created.address, ...attached };
      await new Promise((r) => setTimeout(r, 800));
      await waitFrames(3);
      return { address: created.address, ...attached };
    },
    async writeFixture(name) {
      const url = `/fixtures/${name}.bin`;
      const ab = await (await fetch(url)).arrayBuffer();
      await queue;
      const start = performance.now();
      queue = adapter.write(new Uint8Array(ab));
      await queue;
      await waitFrames(3);
      await new Promise((r) => setTimeout(r, 250));
      await waitFrames(2);
      return { name, bytes: ab.byteLength, writeMs: performance.now() - start };
    },
    async writeBase64(b64) {
      await queue;
      queue = adapter.write(base64ToBytes(b64));
      await queue;
      await waitFrames(3);
      return { bytes: b64.length };
    },
    async recreate() {
      if (adapter) adapter.dispose();
      const grid = mode === 'fixture' ? { cols: 100, rows: 28 } : computeGridForContainer(slotA);
      cols = grid.cols; rows = grid.rows;
      adapter = await createAdapter({ cols, rows });
      adapter.resize(cols, rows);
      await waitFrames(3);
      return { engine: engineName, cols, rows };
    },
    async resize(width, height) {
      if (width && height) {
        const active = activeSlot === 'b' ? slotB : slotA;
        active.style.width = width + 'px';
        active.style.height = height + 'px';
      }
      return resizeToSlot();
    },
    async freshReattach() {
      // Fresh emulator attached to the same core terminal: dispose adapter, create a new
      // one, and ask the host to open a new attach channel (first paint reconstructs state).
      const oldInstance = adapter.instanceId;
      if (adapter) adapter.dispose();
      const active = activeSlot === 'b' ? slotB : slotA;
      const grid = computeGridForContainer(active);
      cols = grid.cols; rows = grid.rows;
      adapter = await createAdapter({ cols, rows });
      adapter.resize(cols, rows);
      await waitFrames(2);
      const cell = adapter.getCellSize();
      const res = await window.spike.reattach({
        cols, rows,
        display: { fg: THEME.foreground, bg: THEME.background, cursor: THEME.cursor, cell: [Math.round(cell[0]), Math.round(cell[1])] },
      });
      if (!res || !res.ok) return { ok: false, oldInstance, res };
      terminalInfo = { ...terminalInfo, ...res, address: res.address };
      await new Promise((r) => setTimeout(r, 80));
      await waitFrames(2);
      return { ok: true, oldInstance, newInstance: adapter.instanceId, sameInstance: oldInstance === adapter.instanceId, address: res.address, channel: res.channel };
    },
    async moveSurface(name) {
      const before = adapter.instanceId;
      setSlot(name);
      await waitFrames(2);
      const r = await resizeToSlot();
      return { slot: name, adapterInstanceId: adapter.instanceId, sameInstance: adapter.instanceId === before, ...r };
    },
    async scroll(lines) {
      adapter.scrollLines(lines);
      await waitFrames(3);
      return { lines };
    },
    async focusTerminal() {
      focusTerminal();
      await waitFrames(2);
      return { focused };
    },
    async blurTerminal() {
      focused = false;
      adapter.blur();
      await window.spike.noteFocus(false);
      setStatus();
      return { focused };
    },
    async setClipboardImage(file) { return window.spike.setClipboardImageFile(file); },
    async setPastePath(p) { return window.spike.setPastePath(p); },
    async setOsClipboardImage(file) { return window.spike.setOsClipboardImageFile(file); },
    async restoreOsClipboard() { return window.spike.restoreOsClipboard(); },
    async setClipboardText(text) { return window.spike.setClipboardText(text); },
    async paste() { focusTerminal(); const r = await window.spike.pasteClipboard(); stats.pasteInit = r; return r; },
    async wait(ms) { await new Promise((r) => setTimeout(r, ms)); await waitFrames(2); return { waited: ms }; },
    async copySelection() { focusTerminal(); await waitFrames(1); return copySelection(); },
    async getSelectedText() { return adapter && adapter.getSelectedText ? adapter.getSelectedText() : ''; },
    async clearSelection() { if (adapter && adapter.clearSelection) adapter.clearSelection(); return { ok: true }; },
    async sendRawHuman(bytes) {
      // Test-only direct human-byte route through the adapter's normal input callback path.
      const u8 = new Uint8Array(bytes);
      const text = new TextDecoder().decode(u8);
      adapter._emitHuman ? adapter._emitHuman(text) : null;
      return { bytes: u8.length };
    },
    getCellSize: () => adapter.getCellSize(),
    getGridOrigin: () => adapter.getGridOrigin(),
    stats: () => stats,
    resetLatency() { stats.inputLatencyMs = []; stats.pendingKeyTimes = []; return { ok: true }; },
    p95,
  };

  setDiag('ready');
}

function p95(arr) {
  if (!arr || !arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1);
  return s[idx];
}

init().catch((e) => {
  setDiag('init failed: ' + (e && e.stack || e));
  console.error(e);
  window.__spikeError = String(e && e.stack || e);
});
