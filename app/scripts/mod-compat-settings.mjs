import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-compat-settings' });
run.env.PLUG_BACKGROUND_TEST = '1';
const first = join(run.runDir, 'Team mods');
const second = join(run.runDir, 'Personal mods');
const fixture = (directory, name, title, text) => {
  const path = join(directory, name);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'mod.json'), JSON.stringify({ title }));
  writeFileSync(
    join(path, 'main.js'),
    `import {View,div} from "gpui-kit";
window.loaded.push(${JSON.stringify(text)});
export default class Example extends View {render(){return div().child(${JSON.stringify(text)})}}`,
  );
};
fixture(first, 'example', 'Example', 'First package');
fixture(first, 'tools', 'Review tools', 'Not enabled');
fixture(second, 'example', 'Example', 'Second package');
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['mod-compat'] }));
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  console.log(run.screensDir);
  const { cdp } = host;
  const ev = (code) => cdp.evaluate(code);
  const wait = (code) => cdp.waitFor(code, { label: code, timeoutMs: 8000 });
  await ev(
    "window.loaded=[];window.api=__plug.kernel.getApi();window.q=s=>document.querySelector(s);window.plug.action('space.new',{name:'Discovery'})",
  );
  await wait("!!__plug.kernel.plugins.get('mod-compat')");
  await ev(`window.picks=${JSON.stringify([null, first, first, second, first])};
  window.compat=__plug.kernel.plugins.get('mod-compat').ctx;
  compat.host.pickDirectory=async()=>picks.shift();
  window.tab=()=>[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent.includes('Mod Compatibility'));
  window.panel=()=>q('[data-compat-settings]');
  window.button=name=>[...panel().querySelectorAll('button')].find(b=>b.textContent===name);
  window.toggles=()=>[...panel().querySelectorAll('[data-compat-package=example] input')];
  window.ready=()=>panel()&&!button('Add directory').disabled;
  api.openOverlay('settings:plugins')`);
  const settings = async () => {
    await wait("!!q('[data-plugin-id=mod-compat] .plug-plugin-gear')");
    await ev("q('[data-plugin-id=mod-compat] .plug-plugin-gear').click()");
    await wait('!!ready()');
  };
  await settings();
  const action = async (name) => {
    await ev('button(' + JSON.stringify(name) + ').click()');
    await wait('!!ready()');
  };
  assert.equal(await ev("panel().querySelectorAll('input:not([type=checkbox])').length"), 0);
  await action('Add directory');
  assert.equal(await ev("!!q('[data-compat-directory]')"), false);
  await action('Add directory');
  await wait('toggles().length===1');
  await action('Add directory');
  await wait("panel().innerText.includes('already listed')");
  await action('Add directory');
  await wait('toggles().length===2 && !toggles().some(x=>x.checked)');
  for (const index of [0, 1]) {
    await ev('toggles()[' + index + '].click()');
    await wait('ready() && toggles()[' + index + '].checked');
  }
  await action('Choose folder');
  await wait("!!button('Follow workspace')");
  await action('Follow workspace');
  await wait("!button('Follow workspace')");
  assert.deepEqual(await ev('loaded'), []);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(350);
    assert.ok(await ev('panel().scrollWidth<=panel().clientWidth+1'));
    await cdp.screenshot(join(run.screensDir, 'settings' + width + '.png'));
  }
  await ev('api.openOverlay(null);tab().click()');
  await wait("document.body.innerText.includes('First package')");
  await ev(
    "const s=q('select[aria-label=\"Enabled mod\"]');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))",
  );
  await wait("document.body.innerText.includes('Second package')");
  await ev("api.openOverlay('settings:plugins')");
  await settings();
  await wait('toggles().length===2 && toggles().every(x=>x.checked)');
  await ev('toggles()[1].click()');
  await wait('ready()&&!toggles()[1].checked');
  await action('Remove');
  await wait('toggles().length===1');
  fixture(second, 'new', 'New mod', 'Not enabled');
  await action('Refresh');
  await wait("!!q('[data-compat-package=new]')");
  await ev('api.openOverlay(null)');
  await wait("document.body.innerText.includes('No mods enabled')");
  assert.equal(await ev("loaded.includes('Not enabled')"), false);
  const saved = JSON.parse(readFileSync(join(run.appHome, 'settings.json'), 'utf8')).pluginSettings[
    'mod-compat'
  ];
  assert.deepEqual(saved.sources, [{ directory: second, enabled: [] }]);
  assert.equal(saved.folder, '');
  console.log('Discovery and switching passed');
} catch (error) {
  console.error(
    await host?.cdp.evaluate(
      '({text:document.body.innerText.slice(-550),errors:__plug.kernel.getState().pluginErrors})',
    ),
  );
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
