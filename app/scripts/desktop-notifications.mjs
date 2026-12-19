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
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ sounds: { enabled: false } }));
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
  await send('Still open');
  await wait("child.innerHeight >= 116");
  await ev("card('.plug-toast-action').click()");
  await wait('active()===first && document.hasFocus()');
  await waitEvent('closed', 2);
  await wait("document.querySelector('.plug-toast-action')?.textContent==='Still open'");
  await ev("document.querySelector('.plug-toast-close').click()");
  await wait('!k.getState().toasts.length');
  await ev('plug.windowMinimize()');
  await waitEvent('minimize', 2);
  await send('Expires');
  await waitEvent('show', 3);
  await wait('!k.getState().toasts.length');
  await waitEvent('closed', 3);
  await sleep(400);
  assert.equal(events().filter(e=>e[0]==='show').length,3);
  assert(!events().some(e=>e[0]==='stole-focus'));
  assert.equal(events().filter(e=>e[0]==='restore').length,1);
  console.log('Desktop notifications passed');
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
