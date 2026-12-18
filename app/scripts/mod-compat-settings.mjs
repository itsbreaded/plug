import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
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
  await ev(`window.picks=${JSON.stringify([null, first, first, second])};
  window.compat=__plug.kernel.plugins.get('mod-compat').ctx;
  window.purposes=[];
  compat.host.pickDirectory=async purpose=>{purposes.push(purpose);return picks.shift()};
  window.tools=()=>[...document.querySelectorAll('.plug-tools .plug-btn')];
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
  await ev("picks.unshift(null);q('[data-import] button').click()");
  await action('Add directory');
  assert.deepEqual(await ev('purposes'), ['herdr-source', 'mod-directory']);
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
  assert.equal(
    await ev("panel().innerText.includes('Working directory') || !!button('Choose folder')"),
    false,
  );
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
  await ev('api.openOverlay(null)');
  await wait("!!q('.plug-tools .plug-tab-add')");
  assert.equal(await ev("document.querySelectorAll('[role=tab]').length"), 1);
  await ev("q('.plug-tools .plug-tab-add').click()");
  await wait("!!q('.plug-tools :popover-open')");
  await ev('tools()[0].click()');
  await wait("document.body.innerText.includes('First package')");
  await ev("q('.plug-tools .plug-tab-add').click(); tools()[1].click()");
  await wait("document.body.innerText.includes('Second package')");
  assert.equal(await ev("!!q('.plug-dock-bar')"), false);
  await ev("q('.plug-tools .plug-tab-add').click();tools()[1].click()");
  await wait("!q('.plug-dock')");
  for (let i = 0; i < 9; i++) await ev('api.tabNew(__plug.kernel.getActiveContext().spaceEntry.key,null)');
  await wait(
    "document.querySelectorAll('[role=tab]').length===10 && !!q('.plug-tab-strip [aria-label=\"All tabs\"]')",
  );
  for (const width of [680, 1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);
    assert.ok(await ev("q('.plug-topbar').scrollWidth<=q('.plug-topbar').clientWidth+1"));
    assert.ok(
      await ev(
        "q('.plug-tab.active').getBoundingClientRect().right<=q('.plug-tabs').getBoundingClientRect().right+1",
      ),
    );
    await cdp.screenshot(join(run.screensDir, 'tools' + width + '.png'));
    await ev('q(\'.plug-tab-strip [aria-label="All tabs"]\').click()');
    await wait("!!q('.plug-tab-strip :popover-open')");
    await cdp.screenshot(join(run.screensDir, 'tabs' + width + '.png'));
    await ev("q('.plug-tab-strip :popover-open button').click()");
    await wait("q('.plug-tab').classList.contains('active')");
  }
  await ev('tools()[1].click()');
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
  await wait("!tools().length && !q('.plug-dock')");
  assert.equal(await ev("loaded.includes('Not enabled')"), false);
  const saved = JSON.parse(readFileSync(join(run.appHome, 'settings.json'), 'utf8')).pluginSettings[
    'mod-compat'
  ];
  assert.deepEqual(saved.sources, [{ directory: second, enabled: [] }]);
  assert.equal(saved.folder, undefined);
  // Stress the same dock with more tools than the title bar can hold.
  const enabled = Array.from({ length: 14 }, (_, i) => ({ name: 'fixture-' + i, title: 'Tool ' + (i + 1) }));
  for (const item of enabled) fixture(second, item.name, item.title, 'Loaded ' + item.title);
  await ev("compat.setSetting('sources'," + JSON.stringify([{ directory: second, enabled }]) + ')');
  await wait("tools().length===14 && !!q('.plug-tools .plug-tab-add')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);
    assert.ok(await ev("q('.plug-topbar').scrollWidth<=q('.plug-topbar').clientWidth+1"));
    await ev("q('.plug-tools .plug-tab-add').click()");
    await wait("!!q('.plug-tools :popover-open')");
    await cdp.screenshot(join(run.screensDir, 'overflow' + width + '.png'));
    await ev("tools()[13].scrollIntoView({block:'nearest'})");
    assert.ok(await ev('tools()[13].getBoundingClientRect().bottom <= innerHeight'));
    await ev('tools()[13].click()');
    await wait("document.body.innerText.includes('Loaded Tool 14')");
    if (width === 1280) {
      await ev("__plug.setSettings({ theme: 'cyberpunk' })");
      const grip = "q('.plug-dock-grip')";
      const line = 'getComputedStyle(' + grip + ", '::after')";
      await wait(line + ".backgroundColor === 'rgb(105, 68, 135)'");
      assert.equal(await ev(line + '.width'), '1px');
      assert.equal(await ev(grip + '.offsetWidth'), 8);
      const point = await ev(`(() => {
        const r = ${grip}.getBoundingClientRect();
        return { x: r.left + 1, y: r.top + 100 };
      })()`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      await wait(line + ".backgroundColor === 'rgb(255, 84, 189)'");
      assert.equal(await ev(line + '.width'), '1px');
      assert.equal(await ev('getComputedStyle(' + grip + ').backgroundColor'), 'rgba(0, 0, 0, 0)');
      // Sample across each seam. Only the centre pixel may carry a divider or focus color.
      const focus = 'ff54bd',
        rest = '694487';
      const capture = async (name) => {
        await sleep(600);
        const { width, height, data } = PNG.sync.read(
          await cdp.screenshot(join(run.screensDir, name + '.png')),
        );
        const dividers =
          await ev(`[...document.querySelectorAll('.plug-dock-grip, .plug-split.row > .plug-splitter')]
          .map(el => el.getBoundingClientRect()).map(r => ({ x: Math.round(r.left+r.width/2), top: r.top, bottom: r.bottom }))`);
        const workspaceTop = await ev("q('.plug-workspace').getBoundingClientRect().top");
        for (const { x, top, bottom } of dividers) {
          const ink = (y) => {
            const i = 4 * (Math.round(y) * width + x);
            return [rest, focus, '00ffaa'].includes(data.subarray(i, i + 3).toString('hex'));
          };
          if (top === workspaceTop)
            assert.deepEqual([ink(top), ink(top + 1)], [false, true], name + ' top at ' + x);
          if (bottom === height)
            assert.deepEqual([ink(bottom - 2), ink(bottom - 1)], [true, false], name + ' bottom at ' + x);
        }
        return (x, y, expected, horizontal = false) => {
          const colors = [-2, -1, 0, 1, 2].map((offset) => {
            const index =
              4 *
              ((Math.round(y) + (horizontal ? offset : 0)) * width +
                Math.round(x) +
                (horizontal ? 0 : offset));
            return data.subarray(index, index + 3).toString('hex');
          });
          assert.deepEqual(
            colors.map((color) => ([rest, focus, '00ffaa'].includes(color) ? color : null)),
            [null, null, expected, null, null],
            name + ' at ' + x + ',' + y + ': ' + colors,
          );
        };
      };
      const dock = await ev("q('.plug-dock').getBoundingClientRect().left");
      const hover = await capture('dock-hover');
      hover(dock, 300, focus);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      const single = await capture('dock-focus');
      single(dock, 300, focus);
      const sidebar = await ev("q('.plug-workspace').getBoundingClientRect().left");
      single(sidebar, 300, focus);
      await ev("q('.plug-sidebar-resize').style.setProperty('--plug-resize-hover','#00ffaa')");
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sidebar, y: 300 });
      const side = await capture('sidebar-hover');
      side(sidebar, 300, '00ffaa');
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await ev("api.dispatchAction('pane.split:right')");
      await wait("document.querySelectorAll('.plug-pane').length===2");
      await ev("api.dispatchAction('pane.split:down')");
      await wait("document.querySelectorAll('.plug-pane').length===3");
      const seam = await ev("q('.plug-pane.active').getBoundingClientRect().toJSON()");
      const bottom = await capture('bottom-focus');
      bottom(seam.left, seam.top + 100, focus);
      bottom(seam.left, seam.top - 100, rest);
      bottom(dock, seam.top + 100, focus);
      bottom(dock, seam.top - 100, rest);
      bottom(seam.left + 80, seam.top, focus, true);
      await ev("api.dispatchAction('pane.go:up')");
      const top = await capture('top-focus');
      top(seam.left + 80, seam.top, focus, true);
      top(seam.left, seam.top + 100, rest);
      top(seam.left, seam.top - 100, focus);
      await ev("api.dispatchAction('pane.go:left')");
      const left = await capture('left-focus');
      left(seam.left, seam.top - 100, focus);
      left(seam.left, seam.top + 100, focus);
      left(seam.left + 80, seam.top, rest, true);
      await ev("q('.plug-splitter').style.setProperty('--plug-resize-hover','#00ffaa')");
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(seam.left),
        y: Math.round(seam.top - 100),
      });
      const resize = await capture('split-hover');
      resize(seam.left, seam.top - 100, '00ffaa');
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1281,
        height: 801,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const odd = await capture('odd-split');
      const right = await ev("q('.plug-pane.active').getBoundingClientRect().right");
      odd(right, seam.top - 100, focus);
      odd(right, seam.top + 100, focus);
      const before = await ev("q('.plug-dock').offsetWidth");
      await ev(
        "q('.plug-dock-grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))",
      );
      await wait("q('.plug-dock').offsetWidth===" + (before + 24));
    } else {
      assert.equal(await ev("q('.plug-dock-grip').offsetWidth"), 0);
      const shot = PNG.sync.read(await cdp.screenshot(join(run.screensDir, 'dock-narrow.png')));
      const row = shot.data.subarray((300 * shot.width + 264) * 4, 301 * shot.width * 4);
      assert.ok(!row.includes(Buffer.from('ff54bdff', 'hex')), 'Terminal focus leaked over the dock');
      assert.ok(!row.includes(Buffer.from('694487ff', 'hex')), 'Splitter leaked over the dock');
    }
    await ev("q('.plug-tools .plug-tab-add').click();tools()[13].click()");
    await wait("!q('.plug-dock')");
    if (width === 1280) {
      await sleep(350);
      const y = await ev(
        "Math.round(q('.plug-split.column > .plug-splitter').getBoundingClientRect().top+3)",
      );
      const shot = PNG.sync.read(await cdp.screenshot(join(run.screensDir, 'split-right.png')));
      const edge = (y + 1) * shot.width * 4;
      assert.equal(shot.data.subarray(edge - 8, edge - 5).toString('hex'), '694487');
      assert.notEqual(shot.data.subarray(edge - 4, edge - 1).toString('hex'), '694487');
    }
  }
  console.log('Discovery, switching, dock resize and toolbar overflow passed');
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
