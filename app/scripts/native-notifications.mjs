// Exercise the real Electron notification objects, Plug IPC and pane selection.
// Simulate Windows delivery and window activation only. No OS banner or visible window.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

if (process.platform !== 'win32') throw Error('This fixture exercises Windows notification dismissal.');
const run = prepareRun({ prefix: 'plug-native-notes' });
run.env.PLUG_BACKGROUND_TEST = '1';
const entry = join(run.runDir, 'desktop.cjs');
const log = join(run.runDir, 'events.jsonl');
const command = join(run.runDir, 'command');

// Runs inside Electron main. Hold only weak references, like a queued OS callback.
function desktop(log, command) {
  'use strict';
  const fs = require('node:fs');
  const electron = require('electron');
  const { BrowserWindow, Notification } = electron;
  const record = (...data) => fs.appendFileSync(log, JSON.stringify(data) + '\n');
  const notes = new Map();
  // On Windows the last active window can still report focus while minimized.
  let focused = true, minimized = true;
  require('node:v8').setFlagsFromString('--expose_gc');
  const collect = require('node:vm').runInNewContext('gc');
  const bindings = Object.create(electron);
  Object.defineProperty(bindings, 'BrowserWindow', { value: function (options) {
    const win = new BrowserWindow({ ...options, show: false,
      webPreferences: { ...options.webPreferences, offscreen: true, backgroundThrottling: false } });
    win.isFocused = () => focused;
    win.isMinimized = () => minimized;
    win.restore = () => { minimized = false; record('restore'); };
    for (const key of ['focus', 'show', 'maximize']) win[key] = () => record(key);
    return win;
  } });
  function Banner(options) {
    const note = new Notification(options);
    note.show = () => {
      notes.set(note.title, new WeakRef(note));
      record('banner', note.title, note.silent);
      if (note.title === 'Unavailable') throw Error('Dispatch failed');
      if (note.title !== 'Failed' && note.title !== 'Delayed') note.emit('show');
    };
    note.close = () => {
      record('closed', note.title);
      note.emit('close', { reason: 'applicationHidden' });
    };
    return note;
  }
  Banner.isSupported = () => true;
  Object.defineProperty(bindings, 'Notification', { value: Banner });
  // Electron's namespace has non-configurable getters. Substitute the two
  // constructors for Plug in this disposable main process only.
  const Module = require('node:module');
  const load = Module._load;
  Module._load = function (name, ...args) {
    return name === 'electron' ? bindings : load.call(this, name, ...args);
  };
  let previous;
  setInterval(() => {
    if (!fs.existsSync(command)) return;
    const line = fs.readFileSync(command, 'utf8').split('\n').at(-2);
    if (!line || line === previous) return;
    const [id, title, action] = JSON.parse(line);
    previous = line;
    if (action === 'blur') focused = false;
    collect();
    const note = notes.get(title)?.deref();
    if (note && action !== 'probe') {
      if (action === 'click' || action === 'failed' || action === 'show') note.emit(action, {});
      else note.emit('close', { reason: action });
    }
    record('result', id, !!note);
  }, 50).unref();
  // Permit the native branch only after replacing both desktop boundaries.
  delete process.env.PLUG_BACKGROUND_TEST;
}

writeFileSync(entry, "process.on('uncaughtException', err => { console.error(err); process.exit(1) });\n(" + desktop + ')(' + JSON.stringify(log) + ',' + JSON.stringify(command) +
  ');require(' + JSON.stringify(join(appDir, 'out/main/index.js')) + ');');
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ sounds: { enabled: false } }));
const plugin = join(run.appHome, 'mods', 'review');
mkdirSync(plugin, { recursive: true });
writeFileSync(join(plugin, 'mod.json'), JSON.stringify({ id: 'review' }));
writeFileSync(join(plugin, 'main.js'), `export default {
  title: 'Review', notifications: [{ id: 'done', label: 'Ready' }],
  activate(ctx) { window.review = ctx.notifications; }
}`);

const events = () => existsSync(log) ? readFileSync(log, 'utf8').split('\n').slice(0, -1).map(line => JSON.parse(line)) : [];
let seq = 0;
async function dispatch(title, action) {
  const id = ++seq;
  appendFileSync(command, JSON.stringify([id, title, action]) + '\n');
  for (let i = 0; i < 100; i++) {
    const result = events().find(event => event[0] === 'result' && event[1] === id);
    if (result) return result[2];
    await sleep(30);
  }
  throw Error('No response to ' + action);
}

let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run, { entry, windowState: join(run.runDir, 'window.json') });
  const ev = expr => host.cdp.evaluate(expr);
  const wait = expr => host.cdp.waitFor(expr, { timeoutMs: 18000 });
  const send = async (title, stale = false) => {
    await ev(`review.send({ event:'done', title:'${title}', terminalAddress:${stale ? 'other' : 'first'} ${stale ? ',terminalCreatedMs:0' : ''} })`);
    assert(events().some(([kind, name, silent]) => kind === 'banner' && name === title && silent));
  };
  const count = action => events().filter(([kind]) => kind === action).length;
  console.log(run.runDir);
  await wait('!!window.review');
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.active=()=>k.getActiveContext().address;
    api.spaceNew({name:'Destination'})`);
  await wait('!!active()');
  await ev("window.first=active(); api.spaceNew({name:'Other'})");
  await wait('!!active() && active()!==first');
  await ev('window.other=active()');
  await send('Expired');
  assert(await dispatch('Expired', 'timedOut'));
  await wait("!k.getState().toasts.some(t=>t.title==='Expired')");
  assert(await dispatch('Expired', 'click'), 'Windows history lost the notification after banner timeout and collection');
  await wait('active()===first');
  assert.equal(count('restore'), 1);
  assert.equal(count('focus'), 1);
  assert.equal(await dispatch('Expired', 'probe'), false);
  await ev("review.send({event:'done', title:'Visible', terminalAddress:other})");
  assert(!events().some(([kind, name]) => kind === 'banner' && name === 'Visible'));
  await dispatch('Visible', 'blur');
  console.log('PASS minimized delivery, late activation, release and focused-window suppression');
  await send('Stale', true);
  assert(await dispatch('Stale', 'click'));
  await host.cdp.waitFor("!k.getState().toasts.some(t=>t.title==='Stale')", { timeoutMs: 1600 });
  assert(await ev('active()===first'));
  assert.equal(count('focus'), 1);
  await send('Unavailable');
  assert.equal(await dispatch('Unavailable', 'probe'), false);
  await send('Failed');
  await dispatch('Failed', 'failed');
  assert.equal(await dispatch('Failed', 'probe'), false);
  await send('Dismissed');
  await dispatch('Dismissed', 'userCanceled');
  await ev("k.activateNote(k.getState().toasts.find(t=>t.title==='Dismissed'))");
  for (let i = 0; i < 100 && !events().some(([kind, name]) => kind === 'closed' && name === 'Dismissed'); i++)
    await sleep(20);
  await wait("!k.getState().toasts.some(t=>t.title==='Dismissed')");
  assert.equal(await dispatch('Dismissed', 'probe'), false);
  assert(events().some(([kind, name]) => kind === 'closed' && name === 'Dismissed'));
  console.log('PASS stale target, failure and explicit in-app activation');
  for (let i = 0; i < 20; i++) await send('Batch' + i);
  await send('Failed');
  await dispatch('Failed', 'failed');
  assert(await dispatch('Batch0', 'probe'), 'An undelivered alert evicted a visible notification');
  await send('Delayed');
  await send('Batch20');
  assert.equal(await dispatch('Batch0', 'probe'), false);
  assert.equal(await dispatch('Batch1', 'probe'), true);
  assert(await dispatch('Delayed', 'show'));
  assert.equal(await dispatch('Batch1', 'probe'), false);
  assert.equal(await dispatch('Batch2', 'probe'), true);
  assert.equal(await dispatch('Batch20', 'click'), true);
  assert.equal(count('focus'), 2);
  assert.equal(count('restore'), 1);
  console.log('PASS bounded history, delayed and failed delivery at capacity');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
