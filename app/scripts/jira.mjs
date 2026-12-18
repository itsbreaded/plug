import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-jira' });
run.env.PLUG_BACKGROUND_TEST = '1';
mkdirSync(join(run.appHome, 'layouts'), { recursive: true });
writeFileSync(join(run.appHome, 'layouts', 'plain.js'),
  "export default function createLayout(api){ return () => api.React.createElement('main',{id:'plain'}) }");
const fixture = join(run.appHome, 'mods', 'inline');
mkdirSync(fixture, { recursive: true });
writeFileSync(join(fixture, 'mod.json'), '{"id":"inline"}');
writeFileSync(join(fixture, 'main.js'), `export default { panels: {
  'space.inline': { render(ctx, placement) {
    if (window.failInline) throw Error('fixture render failure');
    return ctx.React.createElement('button', { className:'fixture', style:{color:'inherit',background:'transparent',border:0},
      onClick:()=>window.clicked=placement.space.name }, '+');
  } }
} };`);
writeFileSync(join(run.appHome, 'settings.json'), '{"disabledMods":[]}');
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  console.log(run.screensDir);
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code, { label: code, timeoutMs: 22000 });
  const capture = async name => {
    for (const width of [1280, 680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      assert.equal(await ev('window.innerWidth'), width);
      if (name === 'sidebar') {
        await ev('api.setSettings({sidebarWidth:' + (width === 1280 ? 420 : 220) + '})');
        await sleep(240);
        await wait("document.querySelectorAll('.plug-space-count').length===2");
        const rows = () => ev(`[...document.querySelectorAll('.plug-space')].map(row => {
          const { top, height } = row.getBoundingClientRect();
          return { top, height, nameTop: row.querySelector('.plug-space-name').getBoundingClientRect().top };
        })`);
        const withBadges = await rows();
        await ev("api.openOverlay('settings:plugins')");
        await wait("!!$(gear)");
        await ev("$(gear).click()");
        await wait("!!" + check);
        await ev(check + '.click()');
        await wait('!$(badge)');
        assert.deepEqual(await rows(), withBadges, 'Jira badges must not shift Space rows');
        await ev(check + '.click()');
        await wait('document.querySelectorAll(badge).length===2');
        await ev("api.openOverlay(null)");
        assert.deepEqual(await rows(), withBadges);
        assert.ok(await ev(`[...document.querySelectorAll('.plug-space-count')].every(count =>
          getComputedStyle(count).backgroundColor === 'rgba(0, 0, 0, 0)')`), 'Space counts have no background');
        const positions = await ev(`[...document.querySelectorAll(badge)].map(b => ({
          end:b.closest('.plug-space').getBoundingClientRect().right - b.getBoundingClientRect().right,
          height:b.getBoundingClientRect().height,
          countGap:b.closest('.plug-space').querySelector('.plug-space-count').getBoundingClientRect().left -
            b.closest('.plug-space').querySelector('.plug-space-name').getBoundingClientRect().right,
          nameWidth:b.closest('.plug-space').querySelector('.plug-space-name').getBoundingClientRect().width,
        }))`);
        assert.equal(positions.length, 2);
        for (const p of positions) assert.ok(p.end <= 8 && p.end >= 0 && p.height === 19 && p.countGap === 7 && p.nameWidth > 10, JSON.stringify(p));
      }
      await sleep(240);
      await cdp.screenshot(join(run.screensDir, name + width + '.png'));
    }
  };
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.$=s=>document.querySelector(s);
    window.gear='[data-plugin-id=jira] .plug-plugin-gear';
    window.toggle='[data-plugin-id=jira] button:last-child.plug-btn.small';
    window.badge='.plug-space-badge'; true`);
  await ev("window.plug.action('space.new',{name:'APP-42 Login'})");
  await wait("!!$('.fixture')");
  await ev("api.openOverlay('settings:plugins')");
  await wait("!!$(toggle)");
  assert.equal(await ev("$(toggle).textContent.trim()"), 'Enable');
  assert.equal(await ev("k.plugins.has('jira')"), false);
  await ev("$(toggle).click()");
  await wait("!!$(gear)");
  await ev(`window.calls=[]; const broker=k.plugins.get('jira').ctx.host;
    window.jiraProcesses=[];
    broker.run=async command=>{ jiraProcesses.push(command); throw Error('Unexpected subprocess'); };
    broker.request=async ({url,headers})=>{
      if(headers.Authorization!=='Basic '+btoa('test@example.invalid:fixture-token')) return {status:401};
      calls.push(url);
      return {status:200,body:JSON.stringify({fields:{status:{name:url.includes('APP-43')?'Main Development':'Dev Testing',statusCategory:{key:'indeterminate'}},summary:'Fix login'}})};
    };
    broker.openExternal=async url=>window.opened=url;
    $(gear).click()`);
  await wait("!!$('[data-jira-settings] form')");
  await ev(`const form=$('[data-jira-settings] form');
    form.elements.site.value='https://example.invalid';
    form.elements.email.value='test@example.invalid';
    form.elements.token.value='fixture-token';
    form.requestSubmit()`);
  await wait("!!$(badge)");
  assert.deepEqual(await ev('calls'), ['https://example.invalid/rest/api/3/myself',
    'https://example.invalid/rest/api/3/issue/APP-42?fields=status,summary']);
  assert.ok(!readFileSync(join(run.appHome, 'settings.json'), 'utf8').includes('fixture-token'));
  await capture('settings');
  await ev(`window.firstSpace=k.plugins.get('jira').ctx.api.listSpaces()[0].space;
    api.renameSpace(null,firstSpace.id,'Login')`);
  await wait("!$(badge)");
  await ev("api.renameTab(null,firstSpace.id,firstSpace.tabs[0].id,'APP-43 Login')");
  await wait("$(badge)?.textContent==='Main Development'");
  await ev("api.renameSpace(null,firstSpace.id,'APP-42 Login')");
  await wait("$(badge)?.textContent==='Dev Testing'");
  assert.deepEqual(await ev('jiraProcesses'), []);
  const check = "$('[data-jira-settings] input[type=checkbox]')";
  await ev(check + '.click()');
  await wait('!$(badge)');
  await ev(check + '.click()');
  await wait('!!$(badge)');
  await ev("api.openOverlay(null)");
  await wait("!$('[data-jira-settings]')");
  await ev("window.plug.action('space.new',{name:'APP-43 SKU changes'})");
  await wait("document.querySelectorAll('.plug-space').length === 2");
  await ev("[...document.querySelectorAll('.plug-space-name')].find(n=>n.textContent==='APP-43 SKU changes').click()");
  await wait("$('.plug-space.active .plug-space-name')?.textContent === 'APP-43 SKU changes'");
  await wait("document.querySelectorAll(badge).length===2");
  await ev("api.toggleMod('plugin','inline')");
  await wait("!$('.fixture')");
  // Keep synthetic agent counts present across background world updates during capture.
  await ev(`window.patchBeforeCapture=k.patch.bind(k);
    k.patch=patch=>patchBeforeCapture(!patch.world ? patch : {...patch,world:{...patch.world,
      terminals:patch.world.terminals.map(t=>({...t,status:{app:'codex',state:'idle'}}))}});
    k.patch({world:k.getState().world})`);
  await capture('sidebar');
  await ev("k.patch=patchBeforeCapture; true");
  await ev("api.toggleMod('plugin','inline')");
  await wait("!!$('.fixture')");
  assert.equal(await ev("$(badge).textContent"), 'Dev Testing');
  assert.equal(await ev("$(badge).title || $(badge).dataset.plugTooltip"), 'APP-42: Fix login');
  await ev("$(badge).click(); $(badge).closest('.plug-space').querySelector('.fixture').click()");
  assert.equal(await ev('opened'), 'https://example.invalid/browse/APP-42');
  assert.equal(await ev('clicked'), 'APP-42 Login');
  assert.equal(await ev("$('.plug-space.active .plug-space-name').textContent"), 'APP-43 SKU changes');
  await ev("api.toggleMod('plugin','jira')");
  await wait("!$(badge) && !!$('.fixture')");
  await ev(`const original=k.createPluginContext.bind(k);
    k.createPluginContext=(...args)=>{
      const ctx=original(...args);
      if(ctx.pluginId==='jira') ctx.host.request=async()=>({status:403});
      return ctx;
    };
    api.toggleMod('plugin','jira')`);
  await wait("$(badge)?.textContent === 'Check access'");
  assert.equal(await ev("k.plugins.get('jira').ctx.secrets.has('https://example.invalid/test@example.invalid')"), true);
  await ev("window.failInline=true; api.reloadPlugin('inline')");
  await wait("!!$('.plug-space-inline .plug-plugin-error')");
  assert.equal(await ev("$(badge).textContent"), 'Check access');
  await ev("window.failInline=false; api.reloadPlugin('inline')");
  await wait("!!$('.fixture')");
  await ev("api.setSettings({layout:'plain'})");
  await wait("!!$('#plain') && !$(badge)");
  await ev("api.setSettings({layout:'default'})");
  await wait("!!$(badge) && !!$('.fixture')");
  await wait("Object.values(__plug.terminalStates().surfaces).some(s=>s.attached)");
  console.log('Jira plugin passed');
} catch (error) {
  console.error(await host?.cdp.evaluate("({text:document.body.innerText.trim().slice(-480),calls:window.calls, errors:k.getState().pluginErrors,settings:k.getState().settings.pluginSettings,space:$('.plug-space')?.outerHTML.slice(-550),valid:document.querySelector('form')?.checkValidity()})"));
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
