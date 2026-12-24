import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, renameSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-recovery-list' });
run.env.PLUG_BACKGROUND_TEST = '1';
const windows = process.platform === 'win32';
if (windows) {
  for (const name of Object.keys(run.env)) if (/^(CODEX_HOME|CLAUDE_CONFIG_DIR|HERMES_HOME)$/i.test(name)) delete run.env[name];
  run.env.CODEX_HOME = join(run.env.USERPROFILE, '.codex');
  run.env.CLAUDE_CONFIG_DIR = join(run.env.USERPROFILE, '.claude');
  run.env.HERMES_HOME = join(run.env.USERPROFILE, '.hermes');
  run.env.PLUG_RECOVERY_DOCUMENTS = join(run.env.USERPROFILE, 'Documents');
  if (process.argv.includes('--portable')) run.versions = { electronPath:join(appDir,'dist','Plug-win32-x64','Plug.exe') };
}
const dir = join(run.appHome, 'mods', 'long-list');
const source = join(appDir, 'packages/default-bundle/mods/session-restoration');
cpSync(source, dir, { recursive: true });
renameSync(join(dir, 'main.js'), join(dir, 'service.js'));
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
  const pathKey = Object.keys(run.env).find(key => key.toUpperCase() === 'PATH');
  const command = agent => join(run.workDir, agent + (windows ? '.cmd' : ''));
  const stub = agent => writeFileSync(command(agent), windows ? '@exit /b 1' : '#!/bin/sh\nexit 1', {mode:0o755});
  stub('codex');
  stub('pi');
  const { installedAgents } = await import('../packages/default-bundle/mods/session-restoration/integrations.cjs');
  const otherDirs = run.env[pathKey].split(delimiter).filter(dir => !installedAgents(dir).length);
  if (windows) {
    mkdirSync(run.env.CLAUDE_CONFIG_DIR, {recursive:true});
    writeFileSync(join(run.env.CLAUDE_CONFIG_DIR,'settings.json'), '{"hooks":{}}');
  }
  if (windows) {
    const folder = join(run.env.HERMES_HOME, 'profiles', 'work');
    mkdirSync(folder, {recursive:true});
    writeFileSync(join(folder, 'config.yaml'), [
      '# unrelated settings', 'model: sample', 'hooks:', '  on_session_start:',
      '    - command: echo keep', '    - command: \'"C:/old/plug.exe" recovery capture hermes:work\'',
    ].join('\n'));
  }
  host = await launchApp({...run, env:{...run.env,[pathKey]:[run.workDir,...otherDirs].join(delimiter)}});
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
    if (enabled) stub('claude');
    await cdp.waitFor('!!' + gear);
    await ev(gear + '.click()');
    await cdp.waitFor('!!' + codex);
    assert.equal(await ev(codex + '.checked'), !enabled);
    await ev(codex + '.click()');
    await cdp.waitFor(codex + '.checked === ' + enabled);
    assert.equal(await ev("!!$('[data-setting-key=claude] input')?.checked"), enabled);
    assert.equal(await ev("!!$('[data-setting-key=hermes],[data-setting-key=omp]')"), false);
    assert.equal(await ev("$('[data-setting-key=pi] input').checked"), true);
    if (process.platform === 'win32') assert.ok(await ev("!!$('section[data-recovery-kit] button')?.getClientRects().length"), await ev("document.body.innerText.slice(-650)"));
    for (const agent of enabled ? ['codex','claude'] : ['codex']) {
      assert.ok(await ev(`$('[data-setting-key="${agent}"]').innerText.includes('select the conversation manually')`));
    }
    if (windows && enabled) {
      const click = async label => {
        const btn = `[...document.querySelectorAll('[data-recovery-kit] button')].find(b=>b.textContent===${JSON.stringify(label)})`;
        await cdp.waitFor('!!' + btn);
        await ev(btn + '.click()');
      };
      async function checkRefresh() {
        const geometry = `[...document.querySelectorAll('.recovery-header button, [data-recovery-unit], [data-setting-key=codex]')].map(el => {
          const { x,y,width,height } = el.getBoundingClientRect();
          return [x,y,width,height];
        })`;
        const before = await ev(geometry);
        const pending = await ev(`(async () => {
          const button = $('.recovery-header button');
          button.click();
          await new Promise(resolve => setTimeout(resolve, 0));
          return { disabled:button.disabled, rows:${geometry} };
        })()`);
        assert.equal(pending.disabled, true);
        assert.deepEqual(pending.rows, before, 'Refresh moved controls while checking');
        await cdp.waitFor("!$('.recovery-header button').disabled");
        assert.deepEqual(await ev(geometry), before, 'Refresh moved controls after checking');
      }
      // The panel should show management controls without an extra click.
      await cdp.waitFor("!!$('[data-recovery-unit=codex]') || !!$('[data-recovery-kit] [role=status]')?.textContent.includes('failed')");
      assert.equal(await ev("!!$('[data-recovery-unit=codex]')"), true, await ev("$('[data-recovery-kit]').innerText"));
      assert.equal(await ev("!!$('[data-recovery-unit^=pi],[data-recovery-unit^=omp]')"), false);
      for (const width of [440,1280]) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:740,deviceScaleFactor:1,mobile:false});
        await ev("$('[data-recovery-kit]').scrollIntoView();true");
        await sleep(150);
        assert.ok(await ev("[...document.querySelectorAll('[data-recovery-unit]')].every(row => row.scrollWidth <= row.clientWidth + 1)"));
        assert.ok(await ev("$('[data-recovery-unit=codex] button').getBoundingClientRect().bottom < $('[data-setting-key=codex]').getBoundingClientRect().top"));
        await checkRefresh();
        await cdp.screenshot(join(run.screensDir,'hooks-'+width+'.png'));
      }
      const leftover = "$('[data-recovery-unit=\"hermes:work\"]')";
      assert.equal(await ev(leftover + ".querySelector('button').textContent"), 'Remove');
      assert.equal(await ev(leftover + ".querySelectorAll('button').length"), 1);
      await ev(leftover + ".querySelector('button').click()");
      await click('Confirm remove');
      await cdp.waitFor('!' + leftover);
      const cleaned = readFileSync(join(run.env.HERMES_HOME, 'profiles', 'work', 'config.yaml'), 'utf8');
      assert.match(cleaned, /# unrelated settings/);
      assert.match(cleaned, /model: sample/);
      assert.match(cleaned, /echo keep/);
      assert.doesNotMatch(cleaned, /plug\.exe/);
      for (const action of ['Install','Remove']) {
        if (action === 'Remove') {
          await cdp.waitFor("document.querySelectorAll('[data-recovery-unit] [data-installed]').length === 4");
          for (const width of [440,1280]) {
            await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:740,deviceScaleFactor:1,mobile:false});
            await sleep(150);
            assert.ok(await ev("[...document.querySelectorAll('[data-recovery-unit]')].every(row => row.scrollWidth <= row.clientWidth + 1)"));
            await checkRefresh();
            await cdp.screenshot(join(run.screensDir,'installed-'+width+'.png'));
          }
        }
        for (const id of ['codex','claude','shell:ps5','shell:ps7']) {
          const row = `$('[data-recovery-unit="${id}"]')`;
          if (id === 'claude' && action === 'Remove') {
            renameSync(command('claude'), command('claude')+'.disabled');
            await click('Refresh');
            await cdp.waitFor(row + ".innerText.includes('Leftover hook') && !$('[data-setting-key=claude]')");
            assert.equal(await ev(row + ".querySelectorAll('button').length"), 1);
          }
          await cdp.waitFor(row + "?.querySelector('button')?.textContent === '" + action + "'");
          await ev(row + ".querySelector('button').click()");
          await cdp.waitFor(row + ".innerText.includes('Confirm')");
          const review = await ev(row + '.innerText');
          assert.ok(review.includes(run.env.USERPROFILE), review);
          if (action === 'Install') assert.ok(review.includes('plug.exe recovery'), review);
          if (id === 'codex' && action === 'Install') {
            await checkRefresh();
            await click('Cancel');
            await cdp.waitFor("!" + row + ".innerText.includes('Confirm')");
            await ev(row + ".querySelector('button').click()");
          }
          await click('Confirm ' + action.toLowerCase());
          await cdp.waitFor("$('[data-recovery-kit] [role=status]')?.innerText.startsWith('Verified')", {timeoutMs:30000});
          if (id === 'claude' && action === 'Remove') assert.equal(await ev('!!' + row), false);
        }
      }
    }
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
