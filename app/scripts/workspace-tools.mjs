import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-tools' });
run.env.PLUG_BACKGROUND_TEST = '1';
const folder = join(run.appHome, 'mods', 'tools');
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, 'mod.json'), JSON.stringify({ id: 'tools', title: 'Tools' }));
writeFileSync(join(folder, 'main.js'), `export default {
  panels: {
    files: {
      slot: 'workspace.right',
      searchIcon: 'file',
      keepMounted: true,
      title: 'Files',
      render: () => 'File browser',
    },
    tools: {
      slot: 'workspace.right',
      unframed: true,
      items: () => Array.from({ length: 14 }, (_, i) => ({ id: String(i+1), title: 'Tool ' + (i+1) })),
      render: (ctx, placement) => ctx.React.createElement('div', null, 'Loaded Tool ' + placement.itemId),
    },
  },
};`);
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  console.log(run.screensDir);
  const { cdp } = host;
  const ev = (code) => cdp.evaluate(code);
  const wait = (code) => cdp.waitFor(code, { label: code, timeoutMs: 8000 });
  // Give the fixture the sidebar file button.
  await ev("__plug.kernel.getApi().toggleMod('plugin','files-git')");
  await ev(`window.api=__plug.kernel.getApi();
    window.q=s=>document.querySelector(s);
    window.tools=()=>[...document.querySelectorAll('.plug-tools > .plug-btn, .plug-tools .plug-menu-item')];
    window.plug.action('space.new',{name:'Tools'})`);
  await wait("tools().length===14 && !!q('.plug-tools .plug-tab-add')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);
    await ev("window.files=()=>q('.plug-sidebar button[aria-label=Files]')");
    assert.ok(await ev("!!q('.plug-search-bar button[aria-label=Files] ~ button[title^=Settings]')"));
    await ev("files().click()");
    await wait("files().ariaPressed==='true' && document.body.innerText.includes('File browser')");
    await cdp.screenshot(join(run.screensDir, 'search' + width + '.png'));
    await ev("api.setSettings({sidebarCollapsed:true})");
    await wait("!!q('.plug-rail button[aria-label=Files]')");
    await ev("files().click()");
    await wait("files().ariaPressed==='false' && !!q('.plug-dock[inert]') && !q('.plug-dock:not([inert])')");
    await ev("api.setSettings({sidebarCollapsed:false})");
    await wait("!!q('.plug-search-bar button[aria-label=Files]')");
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
      const grip = "q('.plug-dock:not([inert]) .plug-dock-grip')";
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
          await ev(`[...document.querySelectorAll('.plug-dock:not([inert]) .plug-dock-grip, .plug-split.row > .plug-splitter')]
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
      const dock = await ev("q('.plug-dock:not([inert])').getBoundingClientRect().left");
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
      const before = await ev("q('.plug-dock:not([inert])').offsetWidth");
      await ev(
        "q('.plug-dock:not([inert]) .plug-dock-grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))",
      );
      await wait("q('.plug-dock:not([inert])').offsetWidth===" + (before + 24));
    } else {
      assert.equal(await ev("q('.plug-dock:not([inert]) .plug-dock-grip').offsetWidth"), 0);
      const shot = PNG.sync.read(await cdp.screenshot(join(run.screensDir, 'dock-narrow.png')));
      const row = shot.data.subarray((300 * shot.width + 264) * 4, 301 * shot.width * 4);
      assert.ok(!row.includes(Buffer.from('ff54bdff', 'hex')), 'Terminal focus leaked over the dock');
      assert.ok(!row.includes(Buffer.from('694487ff', 'hex')), 'Splitter leaked over the dock');
    }
    await ev("q('.plug-tools .plug-tab-add').click();tools()[13].click()");
    await wait("!q('.plug-dock:not([inert])')");
    await ev("api.dispatchAction('pane.go:right')");
    await wait("q('.plug-pane.active').getBoundingClientRect().right === innerWidth");
    await sleep(600);
    const active = await ev("q('.plug-pane.active').getBoundingClientRect().toJSON()");
    const focused = PNG.sync.read(await cdp.screenshot(join(run.screensDir, 'retained-' + width + '.png')));
    const pixel = (Math.floor(active.top + active.height / 2) * focused.width + focused.width - 2) * 4;
    assert.equal(focused.data.subarray(pixel, pixel + 3).toString('hex'), 'ff54bd',
      'Right pane focus must remain inside the window with a hidden dock');
    await ev("api.dispatchAction('pane.go:left')");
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
  const allTabs = 'button[aria-label="All tabs"]';
  for (let i = 0; i < 8 && !await ev(`!!q('${allTabs}')`); i++) {
    await ev("api.tabNew(__plug.kernel.getActiveContext().spaceEntry.key)");
  }
  await wait(`!!q('${allTabs}')`);
  await ev(`q('${allTabs}').click()`);
  await wait("document.activeElement.matches('.plug-menu:popover-open [aria-checked=true]')");
  await cdp.key('Home', 'Home', 36);
  await ev('document.activeElement.click()');
  await wait("!q('.plug-menu:popover-open') && q('.plug-tab').matches('.active')");
  console.log('Dock resize, tab and toolbar overflow passed');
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
