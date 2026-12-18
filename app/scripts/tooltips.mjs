import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, resultsDir, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-tooltips' });
const plugin = join(run.appHome, 'mods', 'tooltip-fixture');
mkdirSync(plugin, { recursive: true });
writeFileSync(join(plugin, 'mod.json'), '{"id":"tooltip-fixture"}');
writeFileSync(join(plugin, 'main.js'), `
  export default {
    activate(ctx) {
      if (!ctx.openWindow) return;
      window.openTooltipFixture = () => {
        const popup = ctx.openWindow({title:'Tooltip fixture'});
        const button = popup.document.createElement('button');
        button.title = 'Detached plugin tooltip';
        button.textContent = 'Plugin button';
        popup.document.body.append(button);
        window.tooltipPopup = popup;
      };
    }
  };
`);

let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run);
  const { cdp } = host;
  const evaluate = (code) => cdp.evaluate(code);
  const hover = async (selector) => {
    const point = await evaluate(`(() => {
      const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2};
    })()`);
    await cdp.send('Input.dispatchMouseEvent', {type:'mouseMoved', ...point});
  };
  const visible = 'document.querySelector(".plug-tooltip:popover-open")';
  const tooltipState = async (doc = 'document') => evaluate(`(() => {
    const el=${doc}.querySelector('.plug-tooltip:popover-open');
    if (!el) return null;
    const css=el.ownerDocument.defaultView.getComputedStyle(el);
    const r=el.getBoundingClientRect();
    const root=css.getPropertyValue('--plug-raised').trim();
    const w=el.ownerDocument.defaultView;
    return { text:el.textContent, background:css.backgroundColor, foreground:css.color, root,
      inside:r.left>=0 && r.right<=w.innerWidth && r.top>=0 && r.bottom<=w.innerHeight };
  })()`);
  await cdp.waitFor('!!document.querySelector(".plug-search-trigger")');
  for (const width of [1400, 940]) {
    await evaluate(`window.plugTest.setWindowSize(${width},800)`);
    await cdp.waitFor(`innerWidth===${width}`);
    await cdp.send('Input.dispatchMouseEvent', {type:'mouseMoved', x:300, y:140});
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const search = '.plug-search-trigger';
    await hover(search);
    const searchRect = await evaluate(`document.querySelector('${search}').getBoundingClientRect().toJSON()`);
    const cursor = { x: searchRect.left + 16, y: searchRect.top + 10 };
    await cdp.send('Input.dispatchMouseEvent', {type:'mouseMoved', ...cursor});
    await cdp.waitFor(`!!${visible}`);
    const position = await evaluate(`${visible}.getBoundingClientRect().toJSON()`);
    assert.equal(position.left, cursor.x + 10);
    const next = {...cursor, x: cursor.x + 24};
    await cdp.send('Input.dispatchMouseEvent', {type:'mouseMoved', ...next});
    await cdp.waitFor(`${visible}?.getBoundingClientRect().left===${next.x + 10}`);

    const state = await tooltipState();
    assert.match(state.text, /^Search.*Ctrl/i);
    assert.equal(await evaluate(`document.querySelector('${search}').title`), '');
    assert.ok(state.inside);
    await cdp.screenshot(join(resultsDir, `tooltip-${width}.png`));
    await hover('.plug-titlebar button:last-child');
    await cdp.waitFor(`${visible}?.textContent==="Close"`);
    assert.ok((await tooltipState()).inside);
    assert.match(await evaluate(`document.querySelector('${search}').title`), /^Search/);
  }
  const dark = await tooltipState();
  await evaluate('window.__plug.setSettings({theme:"light"}).then(()=>true)');
  await cdp.waitFor('document.querySelector(".plug-root").dataset.theme==="light"');
  const light = await tooltipState();
  assert.equal(light.text, dark.text);
  assert.notEqual(light.background, dark.background);
  assert.notEqual(light.foreground, dark.foreground);
  await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await cdp.waitFor(`!${visible}`);
  await evaluate(`(() => {
    const parent = document.createElement('div');
    parent.title = 'Plugin panel tooltip';
    parent.innerHTML = '<span>Child without a title</span>';
    document.body.append(parent);
    parent.firstChild.dispatchEvent(new PointerEvent('pointerover', {bubbles:true, clientX:200, clientY:200}));
    window.tooltipFixture = parent;
  })()`);
  await cdp.waitFor(`${visible}?.textContent==="Plugin panel tooltip"`);
  await evaluate('tooltipFixture.title="Updated plugin tooltip"');
  await cdp.waitFor(`${visible}?.textContent==="Updated plugin tooltip"`);
  await evaluate('tooltipFixture.remove()');
  await cdp.waitFor(`!${visible}`);

  if (await evaluate('!!window.openTooltipFixture')) {
    await evaluate(`(() => {
      openTooltipFixture();
    })()`);
    await cdp.waitFor('!!tooltipPopup.document.querySelector(".plug-tooltip")');
    await evaluate(`(() => {
      const button = tooltipPopup.document.querySelector('button');
      button.dispatchEvent(new tooltipPopup.PointerEvent('pointerover', {bubbles:true, clientX:40, clientY:10}));
    })()`);
    await cdp.waitFor('!!tooltipPopup.document.querySelector(".plug-tooltip:popover-open")');
    assert.equal((await tooltipState('tooltipPopup.document')).background, light.background);
    await evaluate('window.__plug.setSettings({theme:"dark"}).then(()=>true)');
    await cdp.waitFor('document.querySelector(".plug-root").dataset.theme==="dark"');
    assert.equal((await tooltipState('tooltipPopup.document')).background, dark.background);
    await evaluate('tooltipPopup.close()');
    console.log('Detached plugin tooltip followed the active theme.');
  }
  console.log('Search, window controls, nested titles, theme switch, dismissal, and viewport fit passed.');
} finally {
  try { await host?.close(); } finally { if (core) stopIsolatedCore(run); }
}
