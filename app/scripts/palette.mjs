import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-palette' });
run.env.PLUG_BACKGROUND_TEST = '1';
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code, { label: code });
  console.log(run.screensDir);
  await ev(`window.k=__plug.kernel; window.api=k.getApi();
    window.active=()=>api.getActiveContext();
    window.$=selector=>document.querySelector(selector);
    window.results=()=>[...document.querySelectorAll('.plug-palette-item')];
    window.key=name=>$('.plug-palette-input').dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true}));
    api.spaceNew({name:'Atlas'})`);
  await wait("active().spaceEntry?.space.name==='Atlas' && !!active().address");
  await ev(`window.first=active();
    api.renameTab(null, first.spaceEntry.space.id, first.tabEntry.tab.id, 'Delivery')`);
  await wait("active().tabEntry?.tab.name==='Delivery'");
  await ev("api.spaceNew({name:'Boreal'})");
  await wait("active().spaceEntry?.space.name==='Boreal' && !!active().address");
  // Pin duplicate display titles across world refreshes without changing terminal identities.
  await ev(`window.original=k.patch.bind(k);
    k.patch=patch=>original(!patch.world ? patch : {...patch,world:{...patch.world,
      terminals:patch.world.terminals.map(t=>({...t,title:'Build monitor'}))}});
    k.patch({world:k.getState().world}); true`);
  const search = async query => {
    await ev("api.openOverlay('palette')");
    await wait("!!$('.plug-palette-input')");
    await ev(`(() => {
      const input=$('.plug-palette-input');
      input.value=${JSON.stringify(query)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await wait("!!$('.plug-palette-item.selected, .plug-palette-empty')");
  };
  const jump = async (query, title, target) => {
    await search(query);
    assert.equal(await ev("results()[0]?.firstElementChild.textContent"), title, query);
    await ev("key('Enter')");
    await wait(target);
  };
  await search('');
  assert.equal(await ev("results().filter(b=>b.firstElementChild.textContent==='New tab').length"), 1);
  await search('no-match-xyz999');
  assert.equal(await ev('results().length'), 0);
  await ev("key('ArrowDown'); key('Enter'); key('Escape')");
  await wait("!$('.plug-palette')");
  assert.equal(await ev("active().spaceEntry.space.name"), 'Boreal');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await search('monitor build');
    assert.equal(await ev('results().length'), 2);
    for (const space of ['Atlas','Boreal']) assert.ok(await ev(`results().some(b=>b.textContent.includes('${space}'))`));
    await cdp.screenshot(join(run.screensDir, 'panes-' + width + '.png'));
    await ev("key('ArrowDown')");
    await wait("results()[1].classList.contains('selected')");
    await ev("results().find(b=>b.textContent.includes('Atlas')).click()");
    await wait("active().address===first.address && !$('.plug-palette')");
    await jump('Boreal', 'Boreal', "active().spaceEntry.space.name==='Boreal'");
    await jump('delivery', 'Delivery', "active().tabEntry.tab.name==='Delivery'");
    await jump('boreal pane monitor', 'Build monitor', "active().spaceEntry.space.name==='Boreal'");
    await jump('atlas', 'Atlas', "active().spaceEntry.space.name==='Atlas'");
    const before = await ev('api.getState().settings.terminalFontSize');
    await search('size FONT');
    await cdp.screenshot(join(run.screensDir, 'settings-' + width + '.png'));
    await ev("key('Enter')");
    await wait("document.activeElement.id==='plug-font-size'");
    await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    assert.equal(await ev('document.activeElement.id'), 'plug-font-size');
    assert.equal(await ev('api.getState().settings.terminalFontSize'), before);
    await cdp.screenshot(join(run.screensDir, 'jump-' + width + '.png'));
    await jump('theme adjustments', 'Theme adjustments', "document.activeElement.id==='plug-theme-hue'");
    await jump('advanced theme colors', 'Advanced theme colors', "document.activeElement.id==='plug-theme-advanced' && document.querySelector('.plug-theme-adjustments').open");
    await jump('follow terminal background', 'Match background', "document.activeElement.id==='plug-follow-background'");
    await jump('terminal background', 'Background', "document.activeElement.name==='background-kind'");
    await jump('span app', 'Image placement', "document.activeElement.name==='background-kind' && document.activeElement.value==='image'");
    await jump('theme hue', 'Theme adjustments', "document.activeElement.id==='plug-theme-hue'");
    await jump('command palette', 'Command palette', "document.activeElement.dataset.action==='app.palette'");
    await jump('diagnostics', 'Diagnostics', "document.activeElement.id==='plug-diagnostics'");
    await jump('worktrees', 'Worktrees', "document.activeElement.closest('[data-setting-key]')?.textContent.includes('Worktrees')");
    assert.equal(await ev('document.activeElement.checked'), true);
    await ev(`(() => { const input=$('.plug-settings-search-input');
      input.value='notification sounds';
      input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await wait("!!$('.plug-settings-result')");
    await ev("$('.plug-settings-result').click()");
    await wait("document.activeElement.id==='plug-notification-sounds'");
  }
  console.log('Palette navigation and settings passed');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
