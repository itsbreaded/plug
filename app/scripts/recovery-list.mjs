import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-recovery-list' });
run.env.PLUG_BACKGROUND_TEST = '1';
const dir = join(run.appHome, 'mods', 'long-list');
mkdirSync(dir, { recursive: true });
copyFileSync(join(appDir, 'packages/default-bundle/mods/session-restoration/recovery-list.mjs'), join(dir, 'recovery-list.mjs'));
copyFileSync(join(appDir, 'packages/default-bundle/mods/session-restoration/main.js'), join(dir, 'service.js'));
writeFileSync(join(dir, 'mod.json'), JSON.stringify({
  id: 'long-list', title: 'Session Restoration',
  description: 'Recovery list fixture.\n' + 'Long description with plenty of detail. '.repeat(40) + 'x'.repeat(300),
}));
writeFileSync(join(dir, 'main.js'), `
  import { RecoveryList } from './recovery-list.mjs';
  const panes = Array.from({length:253}, (_, i) => ({
    machine:i < 250 ? null : 'peer', connected:i < 250, coreVersion:i < 250 ? 'fixture' : null, paneId:String(i), address:'t'+i, status:['kept','not_kept','finished','unknown'][i%4],
    space:i === 2 ? 'LongFolder'.repeat(35) : 'Workspace '+(i+1),
  }));
  import service from './service.js';

  // Exercise the real storage bridge under this fixture's own plugin ID.
  // Two snapshots and retirement share a turn, before IPC can acknowledge.
  async function start(ctx) {
    const controller = new AbortController();
    const world = { connected:true, coreId:'fixture', machines:[], docs:[{machine:null}],
      terminals:[{ machine:null, id:'t1', created_ms:42, state:'live', status:{app:'codex'}, raw:{keep:true,pid:10} }] };
    let update;
    const stop = await service.start({
      signal:controller.signal, storage:ctx.storage,
      api:{ bridge:{ onWorld:fn=>{ update=fn; } }, getState:()=>({world}) }
    });
    world.terminals[0].status = null;
    update(world);
    controller.abort();
    await stop();
    if ((await ctx.storage.get()).entries.length) throw Error('Agent exit lost during retirement');
  }
  export default { start, panels: { report: { slot:'plugin.info', title:'Recovery list',
    render: ctx => ctx.React.createElement(RecoveryList, {ctx, panes})
  } } };
`);
const dataDir = join(run.appHome, 'data', 'plugins-v1');
const file = join(dataDir, createHash('sha256').update('session-restoration', 'utf16le').digest('hex') + '.json');
const unreadable = process.argv.includes('--unreadable');
function damageFixture() {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(file, '{invalid fixture', { flag: 'wx' });
}
if (unreadable) damageFixture();
await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run);
  const { cdp } = host;
  console.log(run.screensDir);
  const ev = code => cdp.evaluate(code);
  await ev("window.api=__plug.kernel.getApi(); window.$=s=>document.querySelector(s); api.openOverlay('settings:plugins'); true");
  await cdp.waitFor("!!$('[data-plugin-id=long-list] .plug-plugin-info-button')");
  for (const [width,height] of [[1280,800],[440,540]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await ev("$('[data-plugin-id=long-list] .plug-plugin-info-button').click()");
    await cdp.waitFor("!!$('dialog[open] li')");
    assert.equal(await ev("!!$('dialog .plug-modal-body button, dialog .plug-modal-body input')"),false);
    await ev(`window.body=$('dialog .plug-modal-body'); window.header=$('dialog .plug-modal-head');
      window.headerTop=header.getBoundingClientRect().top;
      body.scrollTop=body.scrollHeight;true`);
    await sleep(100);
    assert.equal(await ev("body.querySelectorAll('li').length"),253);
    assert.deepEqual(await ev("[...body.querySelectorAll('ul[aria-label]')].map(ul => [ul.ariaLabel, ul.children.length])"),
      [['Terminal recovery on This computer',250],['Terminal recovery on peer',3]]);
    assert.ok(await ev("body.innerText.includes('Disconnected') && body.innerText.includes('herdr-core fixture')"));
    assert.deepEqual(await ev("[...body.querySelectorAll('li')].slice(0,4).map(row=>row.lastElementChild.innerText.trim())"),
      ['Enabled','Off','Finished','Unknown']);
    assert.equal(await ev("body.querySelector('li').offsetHeight <= 32"),true);
    assert.equal(await ev('body.scrollWidth <= body.clientWidth && body.scrollTop > 0 && header.getBoundingClientRect().top === headerTop'),true);
    assert.equal(await ev("body.querySelector('ul[aria-label=\"Terminal recovery on peer\"] li:last-child').getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom + 1"),true);
    await cdp.screenshot(join(run.screensDir,'bottom-'+width+'.png'));
    await ev("body.querySelector('li').scrollIntoView({block:'start'}); true");
    await sleep(100);
    await cdp.screenshot(join(run.screensDir,'long-'+width+'.png'));
    await ev("$('dialog .plug-modal-close').click()");
    await cdp.waitFor("!$('dialog')");
  }
  const fixtureFile = join(dataDir, createHash('sha256').update('long-list', 'utf16le').digest('hex') + '.json');
  assert.deepEqual(JSON.parse(readFileSync(fixtureFile, 'utf8')).value, { version: 1, entries: [] });
  console.log('Recovery hint removed before retirement completed');
  // Exercise the actual bundled service with an unreadable file at startup
  // or one that becomes unreadable while the recovery panel is already open.
  await ev("api.openOverlay(null); true");
  const reporter = [process.execPath, '-e', `
    const timer = setInterval(() => {
      if (!require('node:fs').existsSync('report-now')) return;
      clearInterval(timer);
      process.stdout.write(String.fromCharCode(27)+"]7501;state=working:app=codex-cli"+String.fromCharCode(7));
      process.stdin.resume();
    }, 100);
  `];
  await ev(`api.bridge.action('space.new',{name:'Recovery fixture',folder:${JSON.stringify(run.workDir)},argv:${JSON.stringify(reporter)}})`);
  await ev("api.openOverlay('settings:plugins'); true");
  const button = "$('[data-plugin-id=session-restoration] .plug-plugin-info-button')";
  await cdp.waitFor("!!" + button);
  await ev(button + '.click()');
  await cdp.waitFor("$('dialog[open] li')?.textContent.includes('Enabled')");
  const panel = "$('dialog[open] .plug-modal-body')";
  await cdp.waitFor(panel + ".innerText.includes('herdr-core ' + window.__plug.getState().world.coreVersion)");
  await ev(panel + ".querySelector('details summary').click()");
  await cdp.waitFor(panel + ".innerText.includes('Hibernate is unavailable') && " + panel + ".innerText.includes('Wake is unavailable')");
  const warning = "$('dialog[open] [role=status]')?.textContent.includes('cannot save recovery hints')";
  assert.equal(await ev('!!(' + warning + ')'), unreadable);
  if (!unreadable) damageFixture();
  writeFileSync(join(run.workDir, 'report-now'), 'go');
  await cdp.waitFor("$('dialog[open] li')?.textContent.includes('codex-cli')");
  await cdp.waitFor(warning);
  for (const [width,height] of [[1280,800],[440,540]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await sleep(100);
    assert.ok(await ev("$('dialog .plug-modal-body').scrollWidth <= $('dialog .plug-modal-body').clientWidth"));
    await cdp.screenshot(join(run.screensDir,'storage-'+width+'.png'));
  }
  await ev("$('dialog .plug-modal-close').click()");
  const gear = "$('[data-plugin-id=session-restoration] .plug-plugin-gear')";
  const codex = "$('[data-setting-key=codex] input')";
  for (const enabled of [false, true]) {
    await cdp.waitFor('!!' + gear);
    await ev(gear + '.click()');
    await cdp.waitFor('!!' + codex);
    assert.equal(await ev(codex + '.checked'), !enabled);
    await ev(codex + '.click()');
    await cdp.waitFor(codex + '.checked === ' + enabled);
    assert.equal(await ev("$('[data-setting-key=claude] input').checked"), true);
    if (!enabled) for (const [width,height] of [[1280,800],[440,540]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await sleep(150);
      await cdp.screenshot(join(run.screensDir,'settings-'+width+'.png'));
    }
    await ev("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Back to plugins')).click()");
    await cdp.waitFor('!!' + button);
    await ev(button + '.click()');
    await cdp.waitFor("$('dialog[open] li')?.textContent.includes('Enabled')");
    assert.equal(await ev("$('dialog[open] li').textContent.includes('codex-cli')"), enabled);
    await ev("$('dialog .plug-modal-close').click()");
  }
  assert.equal(readFileSync(file, 'utf8'), '{invalid fixture');
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
