import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-desktop-notes' });
const entry = join(run.runDir, 'desktop.cjs');
const log = join(run.runDir, 'events.jsonl');

// Observe actual Electron windows without replacing their activation or delivery.
function observe(log) {
  const { app, screen } = require('electron');
  const fs = require('node:fs');
  const record = (...data) => fs.appendFileSync(log, JSON.stringify(data) + '\n');
  let main;
  app.on('browser-window-created', (_, win) => {
    if (!main) {
      main = win;
      main.on('restore', () => record('restore'));
      main.on('minimize', () => record('minimize'));
      return;
    }
    // Exercise the Windows fallback when the new popup lost its topmost flag.
    if (process.platform === 'win32' && main.isMinimized()) win.setAlwaysOnTop(false);
    win.on('show', () => record('show', win.getBounds(), screen.getDisplayMatching(main.getNormalBounds()).workArea,
      win.isFocusable(), win.isAlwaysOnTop(), main.isMinimized()));
    win.on('closed', () => record('closed'));
    let frame = 0;
    const capture = async () => {
      if (win.isDestroyed()) return;
      const image = await win.webContents.capturePage();
      if (!image.isEmpty()) fs.writeFileSync(log + '-' + win.id + '-' + frame++ + '.png', image.toPNG());
    };
    win.on('show', () => setTimeout(capture, 150));
    win.on('resize', () => {
      record('resize', win.getBounds());
      setTimeout(capture, 150);
    });
    win.on('focus', () => record('stole-focus'));
  });
}
writeFileSync(entry, '(' + observe + ')(' + JSON.stringify(log) +
  ');require(' + JSON.stringify(join(appDir, 'out/main/index.js')) + ');');
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({
  sounds: { enabled: true },
  notifications: { respectDnd: false, suppressFullscreen: false },
}));
const plugin = join(run.appHome, 'mods', 'review');
mkdirSync(plugin, { recursive: true });
writeFileSync(join(plugin, 'mod.json'), JSON.stringify({ id: 'review' }));
writeFileSync(join(plugin, 'main.js'), `export default {
  title: 'Review', notifications: [{ id: 'done', label: 'Ready' }],
  activate(ctx) { window.review = ctx.notifications; }
}`);

const events = () => existsSync(log) ? readFileSync(log, 'utf8').split('\n').slice(0, -1).map(line => JSON.parse(line)) : [];
async function waitEvent(name, count, matches = () => true) {
  for (let i = 0; i < 120; i++) {
    const event = events().filter(e => e[0] === name && matches(e))[count - 1];
    if (event) return event;
    await sleep(50);
  }
  throw Error('Missing ' + name + ' ' + JSON.stringify(events()));
}

let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run, { entry, windowState: join(run.runDir, 'window.json') });
  const ev = expr => host.cdp.evaluate(expr);
  const wait = expr => host.cdp.waitFor(expr, { timeoutMs: 18000 });
  const send = (title, stale = false) => ev(`review.send({event:'done', title:'${title}', terminalAddress:first
    ${stale ? ',terminalCreatedMs:0' : ''} })`);
  console.log(run.runDir);
  await wait('!!window.review');
  // launchApp mutes the device. Observe actual Web Audio completion while
  // minimized, including two alerts sent without waiting for the first tone.
  await ev(`window.audio = { started: 0, ended: 0, open: 0 };
    window.AudioContext = class extends AudioContext {
      constructor() { super(); audio.open++; }
      createOscillator() {
        const note = super.createOscillator();
        audio.started++;
        note.addEventListener('ended', () => audio.ended++);
        return note;
      }
      async close() { await super.close(); audio.open--; }
    }; true`);
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.active=()=>k.getActiveContext().address;
    api.spaceNew({name:'Destination'})`);
  await wait('!!active()');
  await ev("window.first=active(); api.spaceNew({name:'Other'})");
  await wait('!!active() && active()!==first');
  await ev(`window.other=active(); const openPopup=window.open.bind(window);
    window.open=(...args)=>window.child=openPopup(...args);
    window.card=(selector)=>child.document.querySelector(selector); true`);
  await send('Foreground');
  await wait("!!document.querySelector('.plug-toast-close')");
  await ev("document.querySelector('.plug-toast-close').click()");
  assert(!events().some(e=>e[0]==='show'));
  assert.equal(await ev('audio.started'), 0);
  await ev('plug.windowMinimize()');
  await waitEvent('minimize', 1);
  await send('Stale', true);
  const [, bounds, area, focusable, top, minimized] = await waitEvent('show', 1);
  assert.deepEqual([focusable, top, minimized], [false, true, true]);
  assert.equal(bounds.x+bounds.width, area.x+area.width-14);
  assert.equal(bounds.y+bounds.height, area.y+area.height-14);
  await ev("card('.plug-toast-action').click()");
  await waitEvent('closed', 1);
  assert(await ev('active()===other && !k.getState().toasts.length'));
  await send('Review finished');
  await waitEvent('show', 2);
  await sleep(400);
  await send('Build completed');
  await wait("child.document.querySelectorAll('.plug-toast').length===2");
  const color = "child.getComputedStyle(card('.plug-toast')).backgroundColor";
  const dark = await ev(color);
  await ev("k.setSettings({theme:'light'})");
  await wait(color+'!=='+JSON.stringify(dark));
  await waitEvent('resize', 1, ([, box]) => box.height >= 116);
  await sleep(500);
  await ev("child.document.querySelectorAll('.plug-toast-close')[1].click()");
  await wait("k.getState().toasts.length===1");
  await wait("child.innerHeight < 100");
  await send('Same pane');
  await ev("review.send({event:'done',title:'Still open'})");
  await wait("child.innerHeight >= 116");
  await wait('audio.started===10 && audio.open===0');
  assert.equal(await ev('audio.ended'), 10, 'each of five desktop chimes must finish both notes');
  await ev("card('.plug-toast-action').click()");
  await wait('active()===first && document.hasFocus()');
  await waitEvent('closed', 2);
  await wait("document.querySelector('.plug-toast strong')?.textContent==='Still open'");
  assert.equal(await ev("k.getState().toasts.length"), 1, 'focus dismissed both source cards');
  await ev("document.querySelector('.plug-toast-close').click()");
  await wait('!k.getState().toasts.length');
  await send('Focused');
  await sleep(150);
  assert.equal(await ev('k.getState().toasts.length'), 0);
  await ev("k.setSettings({notifications:{focused:true}})");
  await send('Focused with alerts enabled');
  await wait("!!document.querySelector('.plug-toast-action')");
  await ev("document.querySelector('.plug-toast-close').click()");
  await ev("api.openOverlay('settings:notifications');true");
  await wait("!!document.querySelector('#plug-note-test')");
  await ev(`window.pref=key=>k.getState().settings.notifications[key];
    window.control=key=>document.getElementById('plug-note-'+key);
    window.choose=(key,value)=>{const el=control(key);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))};
    control('position').querySelector('input[value=top-left]').click()`);
  await wait("pref('position')==='top-left'");
  for (const [key,value] of Object.entries({ size:'compact', display:'primary', animation:'none', limit:2, duration:3 })) {
    await ev(`choose('${key}', '${value}')`);
    await wait(`pref('${key}')===${JSON.stringify(value)}`);
  }
  await ev("control('private').click()");
  await wait("pref('private')");
  await ev("control('test').click()");
  const [, preview, , canFocus] = await waitEvent('show',3);
  assert.equal(canFocus,false);
  assert.equal(preview.width,320);
  assert.equal(preview.x,14);
  assert.equal(preview.y,14);
  await wait("child.innerWidth===320 && card('strong')?.textContent==='Plug notification'");
  assert(await ev("document.hasFocus() && !card('.plug-toast-text span')"));
  await ev("card('.plug-toast-close').click()");
  await waitEvent('closed',3);
  await ev(`document.querySelector('[aria-label$="Ready on desktop"]').click()`);
  await wait("pref('events')['plugin:review:done']?.desktop===false");
  await ev('plug.windowMinimize()');
  await waitEvent('minimize', 2);
  await send('Suppressed');
  await sleep(250);
  assert.equal(await ev('audio.started'), 10);
  assert.equal(events().filter(e=>e[0]==='show').length,3);
  await ev(`document.querySelector('[aria-label$="Ready on desktop"]').click()`);
  await wait("pref('events')['plugin:review:done']?.desktop===true");
  await send('Expires');
  const [, custom] = await waitEvent('show', 4);
  assert.equal(custom.width,320);
  assert.equal(custom.x,preview.x);
  assert.equal(custom.y,preview.y);
  await wait('!k.getState().toasts.length');
  await waitEvent('closed', 4);
  assert.deepEqual(await ev('audio'), { started: 12, ended: 12, open: 0 });
  await sleep(400);
  assert.equal(events().filter(e=>e[0]==='show').length,4);
  assert(!events().some(e=>e[0]==='stole-focus'));
  assert.equal(events().filter(e=>e[0]==='restore').length,1);
  console.log('Desktop notifications passed');
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
