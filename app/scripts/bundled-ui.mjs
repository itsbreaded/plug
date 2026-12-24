import assert from 'node:assert/strict';
import { checkPanelToolbar } from './check-panel-toolbar.mjs';
import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { appDir, Cdp, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-shared' });
run.env.PLUG_BACKGROUND_TEST = '1';
const write = (path, data) => fs.writeFileSync(path, JSON.stringify(data));
write(join(run.appHome, 'settings.json'), { disabledMods: ['plugin:files-git'], enabledPlugins: ['jira'] });
fs.mkdirSync(join(run.appHome, 'themes'), { recursive: true });
const custom = {
  ...JSON.parse(fs.readFileSync(join(appDir, 'packages/default-bundle/themes/dark.json'))),
  name: 'Plum', background: '#213', foreground: 'rgb(240 223 255)', chrome: '#324',
  raised: 'rgb(63, 43, 74)', accent: '#eaf', danger: '#f86', done: '#6eb', warning: '#ed7',
  resize: '#a68', resizeHover: '#eb7', ansi: Array(16).fill('#0ff'), colorScheme: undefined,
};
write(join(run.appHome, 'themes/plum.json'), custom);
write(join(run.appHome, 'themes/ansi.json'), { ...custom, ansi: Array(16).fill('#00f') });
execFileSync('git', ['init', '-q'], { cwd: run.workDir, windowsHide: true });
fs.writeFileSync(join(run.workDir, 'table.csv'), 'one,two,three\n' + 'alpha,beta,gamma\n'.repeat(200));
execFileSync('git', ['-c', 'core.autocrlf=false', 'add', 'table.csv'], { cwd: run.workDir, windowsHide: true });
execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
  '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Table'], { cwd: run.workDir, windowsHide: true });
fs.mkdirSync(join(run.appHome, 'layouts'), { recursive:true });
fs.writeFileSync(join(run.appHome, 'layouts/bare.js'), `
  export const pluginSlots = ['settings.plugin', 'workspace.right', 'plugin.info'];
  export default function create(api) {
    return function Bare() {
      api.useKernelState();
      const active = api.getActiveContext();
      const placement = { machine:active.machine, spaceKey:active.spaceEntry?.key,
        address:active.address, tabKey:active.tabEntry?.tabKey, paneId:active.pane?.id };
      const h = api.React.createElement;
      return h('main',{ id:'bare', style:{display:'flex',width:'100vw',height:'100vh'} },
        h('div',{style:{width:'50%'}},api.renderPluginPanels('settings.plugin'),
          api.renderPluginPanels('plugin.info', { dismiss: () => {} })),
        h('div',{style:{width:'50%'}},api.renderPluginPanels('workspace.right',placement)));
    };
  }
`);
let host, child;
console.log(run.screensDir);
await startIsolatedCore(run);
try {
  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor('!!(' + code + ')', { label: code, timeoutMs: 12000 });
  const size = (client, width) => client.send('Emulation.setDeviceMetricsOverride',
    { width, height: 800, deviceScaleFactor: 1, mobile: false });
  const capture = async (client, name, width) => {
    await size(client, width);
    await sleep(180);
    await client.screenshot(join(run.screensDir, name + '-' + width + '.png'));
  };
  await ev(`window.k=__plug.kernel; window.api=k.getApi(); window.q=s=>document.querySelector(s);
    window.f=(name,doc=document)=>doc.querySelector('[data-files-id="'+name+'"]');
    window.styleOf=el=>{
      const s=el.ownerDocument.defaultView.getComputedStyle(el);
      return [s.height,s.paddingBlock,s.borderRadius,s.fontFamily,s.fontSize,s.lineHeight,s.color,s.backgroundColor,s.borderColor];
    };
    const openWindow=window.open.bind(window);
    window.open=(...args)=>window.guest=openWindow(...args);
    api.spaceNew({name:'Shared',folder:${JSON.stringify(run.workDir)}})`);
  await wait("k.plugins.has('jira') && !k.plugins.has('files-git')");
  const theme = async name => {
    await ev("api.setSettings({theme:'" + name + "'})");
    await wait("api.getState().themeId === '" + name + "'");
    await sleep(120);
  };
  const clickTitle = async () => {
    const region = "q('.plug-window-drag')";
    const drag = "getComputedStyle(" + region + ").getPropertyValue('-webkit-app-region')";
    await wait(drag + "==='no-drag'");
    const {x,y} = await ev("(()=>{const r=" + region + ".getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    for (const type of ['mousePressed','mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', { type, x, y, button:'left', clickCount:1 });
    }
    await wait(drag + "==='drag'");
  };
  const checkOverlays = async () => {
    for (const name of ['settings','palette']) {
      await ev("api.openOverlay('" + name + "')");
      await wait("q('.plug-overlay')");
      await clickTitle();
      await wait("!q('.plug-overlay')");
    }
  };
  await checkOverlays();
  const references = {};
  const themes = ['light','dark','plum'];
  const widths = [1280,680];
  for (const name of themes) {
    await theme(name);
    await ev("api.openOverlay('settings:appearance')");
    await wait("q('.plug-font-trigger')");
    await ev("q('.plug-font-trigger').click()");
    await wait("q('.plug-font-menu input') === document.activeElement");
    await cdp.key('ArrowDown','ArrowDown',40);
    await wait("document.activeElement.getAttribute('aria-activedescendant')==='plug-font-1'");
    for (const width of widths) await capture(cdp, name + '-settings', width);
    await cdp.key('Escape','Escape',27);
    await wait("document.activeElement===q('.plug-font-trigger')");
    await ev("api.openOverlay('settings:plugins')");
    await wait("q('[data-plugin-id=jira] .plug-plugin-gear')");
    await ev("q('[data-plugin-id=jira] .plug-plugin-gear').click()");
    await wait("q('#jira-prefix')");
    await ev("q('[name=site]').scrollIntoView({block:'center'}); document.activeElement.blur()");
    const primary = "q('[data-jira-settings] .primary')";
    const box = await ev(primary + '.getBoundingClientRect().toJSON()');
    await cdp.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:box.x+5, y:box.y+5 });
    await wait(primary + ".matches(':hover')");
    const hover = await ev('styleOf(' + primary + ')');
    assert.notEqual(hover[6],hover[7]);
    assert.equal(hover[7],hover[8]);
    await cdp.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:1, y:1 });
    references[name] = await ev("styleOf(q('[name=site]'))");
    assert.ok(await ev("q('#jira-prefix').form.querySelector('button[type=submit]').disabled"));
    for (const width of widths) await capture(cdp, name + '-jira', width);
    await ev('api.openOverlay(null)');
    await wait("!q('[data-jira-settings]')");
  }
  await ev("api.toggleMod('plugin','jira')");
  await wait("!k.plugins.has('jira')");
  await ev("api.toggleMod('plugin','files-git')");
  await wait("k.plugins.has('files-git') && q('[aria-label=\"Files & Git\"]')");
  await size(cdp, 1280);
  await ev("q('[aria-label=\"Files & Git\"]').click()");
  const click = async id => {
    await wait("f('" + id + "')");
    await ev("f('" + id + "').click()");
  };
  await click('workspace-explorer');
  await click('explorer-table.csv');
  const filter = "q('[aria-label=\"Filter rows\"]')";
  const checkHeaders = async (doc) => {
    assert.deepEqual(await ev(`['workspace-toolbar','repo-strip','file-toolbar'].map(id => {
      const row = f(id, ${doc});
      return row.ownerDocument.defaultView.getComputedStyle(row).borderBottomWidth;
    })`), ['0px','0px','0px']);
  };
  await wait(filter);
  await checkHeaders('document');
  for (const name of themes) {
    await theme(name);
    await ev('document.activeElement.blur()');
    assert.deepEqual(await ev('styleOf(' + filter + ')'), references[name]);
    for (const width of widths) await capture(cdp, name + '-table', width);
  }
  await size(cdp, 1280);
  await wait("f('workspace-expand').querySelector('[data-panel-icon=expand]')");
  await checkPanelToolbar(cdp,'[data-files-id="workspace-toolbar"]',['detach','expand','close']);
  await click('workspace-expand');
  await wait("f('workspace-expand').querySelector('[data-panel-icon=restore]')");
  await wait("q('.plug-dock.expanded')");
  await wait("f('workspace-settings')");
  await ev("f('workspace-settings').focus()");
  await cdp.key('Enter','Enter',13,{text:'\r'});
  await wait("f('panel-settings')?.contains(document.activeElement)");
  await cdp.key('Escape','Escape',27);
  await wait("f('workspace-settings')===document.activeElement && !f('panel-settings')");
  await click('workspace-settings');
  await wait("f('panel-settings')");
  await clickTitle();
  await wait("!f('panel-settings')");
  await click('branch-toggle');
  await wait("f('branch-search')?.contains(document.activeElement)");
  await cdp.send('Input.insertText', { text:'-invalid' });
  await click('branch-create');
  const alert = "f('branch-menu')?.querySelector('[role=alert]')";
  await wait(alert);
  const danger = 'getComputedStyle(' + alert + ').color';
  assert.equal(await ev(danger), 'rgb(255, 136, 102)');
  await theme('ansi');
  assert.equal(await ev(danger), 'rgb(255, 136, 102)');
  await cdp.key('Escape','Escape',27);
  await wait("document.activeElement===f('branch-toggle')");
  await wait("f('workspace-detach').querySelector('[data-panel-icon=detach]')");
  await click('workspace-detach');
  // Electron may report a resolved OS color, depending on Windows preferences.
  const systemAccent = (await ev('plugTest.windowAccents()'))[0];
  const checkBorders = async () => {
    if (process.platform === 'win32') assert.deepEqual(await ev('plugTest.windowAccents()'), [systemAccent, systemAccent]);
  };
  const guestFilter = "guest?.document.querySelector('[aria-label=\"Filter rows\"]')";
  await wait('window.guest && ' + guestFilter);
  if (process.platform === 'win32') {
    await checkBorders();
    await ev('api.setSettings({windowBorder:false})');
    assert.deepEqual(await ev('plugTest.windowAccents()'), [false, false]);
    await ev('api.setSettings({windowBorder:true})');
    await checkBorders();
  }
  await checkHeaders('guest.document');
  const pages = await (await fetch('http://127.0.0.1:' + host.cdpPort + '/json/list')).json();
  child = new Cdp(pages.find(p => p.type === 'page' && p.url === 'about:blank').webSocketDebuggerUrl);
  await child.connect();
  await child.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await size(child, 1280);
  const captionRegion = "guest.getComputedStyle(guest.document.body.shadowRoot.querySelector('.plug-window-caption')).getPropertyValue('-webkit-app-region')";
  const clickCaption = async () => {
    await wait(captionRegion + "==='no-drag'");
    for (const type of ['mousePressed', 'mouseReleased']) {
      await child.send('Input.dispatchMouseEvent', { type, x: 160, y: 18, button: 'left', clickCount: 1 });
    }
    await wait(captionRegion + "==='drag'");
  };
  for (const [button, menu] of [['workspace-settings','panel-settings'], ['bookmark-list','bookmark-menu'], ['branch-toggle','branch-menu']]) {
    await wait("f('" + button + "', guest.document)");
    await ev("f('" + button + "', guest.document).click()");
    await wait("f('" + menu + "', guest.document)");
    await clickCaption();
    assert.equal(await ev("!!f('" + menu + "', guest.document)"), false);
  }
  await ev(`window.sampleMenu=guest.document.createElement('div');
    sampleMenu.popover='auto'; guest.document.body.append(sampleMenu); sampleMenu.showPopover()`);
  await clickCaption();
  assert.equal(await ev("sampleMenu.matches(':popover-open')"), false);
  await ev("sampleMenu.remove()");
  console.log('PASS detached title bar dismisses panel menus and native popovers, then restores drag');
  for (const name of themes) {
    await theme(name);
    await ev('guest.document.activeElement.blur()');
    assert.deepEqual(await ev('styleOf(' + guestFilter + ')'), references[name]);
    for (const width of widths) {
      await capture(child, name + '-detached', width);
      await wait(`f('workspace-toolbar',guest.document).contains(f('repo-strip',guest.document))===${width>=800}`);
      const layout = await ev(`(() => {
        const row = id => f(id, guest.document);
        const header = row('workspace-toolbar'), file = row('file-toolbar');
        const star = row('bookmark-star').getBoundingClientRect();
        const path = row('workspace-directory').getBoundingClientRect();
        return [star.left - path.right, header.contains(row('repo-strip')), file.contains(row('file-find-open')),
          header.scrollWidth <= header.clientWidth, file.scrollWidth <= file.clientWidth,
          file.getBoundingClientRect().top < 80];
      })()`);
      assert.deepEqual(layout, [4, width >= 800, true, true, true, width >= 800], name + ' at ' + width);
    }
  }
  await ev(`window.detachedArt=()=>guest.document.body.shadowRoot.querySelector('.plug-terminal-backdrop');
    window.setArt=(fit,opacity=.48,path='bundled:orbital-dawn.jpg')=>api.setSettings({terminalBackgrounds:{all:{kind:'image',path,fit,opacity}}});
    setArt('app')`);
  await wait("q('.plug-shell > .plug-terminal-backdrop') && !detachedArt()");
  await ev("api.openOverlay('settings:appearance')");
  await wait("q('#plug-span-detached') && !q('#plug-span-detached').checked");
  await ev("q('#plug-span-detached').click()");
  await wait("detachedArt()?.style.backgroundImage.includes('blob:')");
  assert.equal(await ev("detachedArt().style.backgroundImage===q('.plug-shell > .plug-terminal-backdrop').style.backgroundImage"),true);
  await capture(child,'art-detached',680);
  await ev(`window.clearCanvas = host => {
    const nodes = host?.shadowRoot?.querySelectorAll('.monaco-editor, .monaco-editor-background, .margin');
    return nodes?.length >= 3 && [...nodes].every(node =>
      node.ownerDocument.defaultView.getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)');
  }`);
  await ev("f('table-Source',guest.document).click()");
  await wait("clearCanvas(f('git-file-source',guest.document))");
  await capture(child,'art-detached-source',680);
  await ev("f('table-Table',guest.document).click()");
  await wait(guestFilter);
  await ev("api.openOverlay(null)");
  await ev("setArt('app',.25,'bundled:cedar-mist.jpg')");
  await wait("detachedArt()?.style.opacity==='0.25' && detachedArt().style.backgroundImage===q('.plug-shell > .plug-terminal-backdrop')?.style.backgroundImage");
  await ev("setArt('span')");
  await wait("!detachedArt()");
  await ev("setArt('app')");
  await wait("!!detachedArt()");
  await ev("api.setSettings({spanDetachedWindows:false})");
  await wait("!detachedArt()");
  await ev("api.setSettings({terminalBackgrounds:{}})");
  const grip = "guest.document.querySelector('.plug-column-divider')";
  const rect = await ev(grip + '.getBoundingClientRect().toJSON()');
  for (const [type, dx] of [['mousePressed',0],['mouseMoved',38],['mouseReleased',38]]) {
    await child.send('Input.dispatchMouseEvent', { type, x: rect.x+3+dx, y: rect.y+5,
      button:'left', buttons:type==='mouseReleased'?0:1, clickCount:1 });
  }
  await wait(grip + '.getBoundingClientRect().x > ' + (rect.x+25));
  await ev(guestFilter + '.focus()');
  await wait('styleOf(' + guestFilter + ").at(-1)==='rgb(238, 170, 255)'");
  await child.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
  await wait("guest.getComputedStyle(" + grip + ", '::after').backgroundColor==='rgb(170, 102, 136)'");
  await ev('api.previewThemeHue(90)');
  await wait(guestFilter + ' && styleOf(' + guestFilter + ").at(-1)!=='rgb(238, 170, 255)'");
  await checkBorders();
  console.log('PASS detached drag and live hue');
  child.close();
  child = null;
  await wait("f('workspace-dock',guest.document).querySelector('[data-panel-icon=dock]')");
  await ev("f('workspace-dock',guest.document).click()");
  await wait('guest.closed && ' + filter);
  await ev('api.previewThemeHue(0)');
  await click('table-Source');
  await wait("f('git-file-source')?.shadowRoot?.querySelector('.view-lines')");
  await ev(`(async () => {
    const engine = await import(performance.getEntriesByType('resource').find(e => e.name.includes('/engine.js')).name);
    window.view = engine.editor.getEditors().find(v => v.getDomNode()?.getRootNode() === f('git-file-source').shadowRoot);
    view.focus();
    view.setPosition({lineNumber:80,column:1});
    view.executeEdits('fixture',[{ range:new engine.Range(80,1,80,1), text:'Draft' }]);
    view.pushUndoStop();
    view.setSelection(new engine.Range(80,1,80,6));
    view.revealLineInCenter(80);
    window.snapshot=()=>[view.getModel().getLineContent(80),view.getSelection().toString(),view.getScrollTop()];
    window.stickyColor=()=>getComputedStyle(view.getDomNode()).getPropertyValue('--vscode-editorStickyScroll-background').trim();
  })()`);
  const draft = await ev('snapshot()');
  assert.ok(draft[0].startsWith('Draft') && draft[2] > 0);
  await wait("clearCanvas(f('git-file-source'))");
  const sticky = await ev('stickyColor()');
  assert.equal(await ev(`(() => {
    const probe = document.createElement('canvas').getContext('2d');
    probe.fillStyle = stickyColor();
    return probe.fillStyle;
  })()`), '#221133');
  await ev("setArt('app')");
  await wait("q('.plug-shell > .plug-terminal-backdrop') && getComputedStyle(f('git-file-source').closest('.plug-dock')).backgroundColor==='rgba(0, 0, 0, 0)'");
  await capture(cdp,'art-docked-source',1280);
  await capture(cdp,'art-overlay-source',680);
  await wait("getComputedStyle(q('.plug-work-content')).opacity==='0'");
  await size(cdp,1280);
  await ev("api.setSettings({terminalBackgrounds:{}})");
  await wait("!q('.plug-shell > .plug-terminal-backdrop')");
  await wait('snapshot()[2] === ' + draft[2]);
  await theme('ansi');
  assert.deepEqual(await ev('snapshot()'),draft);
  await ev('api.previewThemeHue(140)');
  await wait('stickyColor()!==' + JSON.stringify(sticky));
  assert.ok(await ev("clearCanvas(f('git-file-source'))"));
  assert.deepEqual(await ev('snapshot()'),draft);
  await theme('light');
  await wait("f('git-file-source').shadowRoot.querySelector('.monaco-editor.vs')");
  assert.deepEqual(await ev('snapshot()'),draft);
  await ev("view.trigger('keyboard','undo',null)");
  await wait("!snapshot()[0].startsWith('Draft')");
  console.log('PASS custom Monaco colors, selection, scroll, draft and undo');
  await ev("api.reloadPlugin('files-git')");
  await wait("k.plugins.has('files-git') && q('[aria-label=\"Files & Git\"]')");
  await ev("if (!f('workspace-explorer')) q('[aria-label=\"Files & Git\"]').click()");
  await wait("k.plugins.has('files-git') && !k.plugins.has('jira') && f('workspace-explorer')");
  await size(cdp,1280);
  await ev("api.toggleMod('plugin','jira')");
  await wait("k.plugins.has('jira')");
  await ev("api.setSettings({layout:'bare'})");
  await wait("q('#bare') && q('#jira-prefix') && f('workspace-explorer')");
  await click('workspace-explorer');
  // The previous selection may reopen asynchronously during the Layout change.
  await wait(filter + " || f('explorer-table.csv')");
  await ev("f('explorer-table.csv')?.click()");
  await wait(filter);
  await ev("document.activeElement.blur()");
  assert.deepEqual(await ev("styleOf(q('[name=site]'))"),references.light);
  assert.deepEqual(await ev('styleOf(' + filter + ')'),references.light);
  await wait("document.querySelectorAll('[data-recovery-panel]').length === 2");
  assert.ok(await ev("[...document.querySelectorAll('[data-recovery-panel]')].every(p => p.querySelector('style')?.sheet.cssRules.length)"));
  assert.equal(await ev("getComputedStyle(q('[data-recovery-panel] .plug-settings-pad')).padding"), '13px');
  if (process.platform === 'win32') {
    assert.ok(await ev("q('section[data-recovery-kit] button').getClientRects().length"));
    assert.equal(await ev("getComputedStyle(q('[data-recovery-kit] button')).padding"), '3px 8px');
  }
  await capture(cdp,'bare',1280);
  await wait("q('#jira-prefix:enabled')");
  await ev("window.jiraInput=q('#jira-prefix'); jiraInput.focus(); true");
  await wait("document.activeElement===jiraInput");
  await cdp.send('Input.insertText',{text:'TEST'});
  await wait("jiraInput.value==='TEST'");
  await ev("api.reloadPlugin('files-git')");
  await wait("f('workspace-explorer')");
  await ev("api.toggleMod('plugin','files-git')");
  await wait("!k.plugins.has('files-git') && !q('[data-files-git]')");
  assert.ok(await ev("jiraInput===q('#jira-prefix') && jiraInput.value==='TEST'"));
  await ev("jiraInput.focus()");
  await cdp.send('Input.insertText',{text:'2'});
  await wait("jiraInput.value==='TEST2'");
  assert.ok(await ev("!performance.getEntriesByType('resource').some(e=>/\\/jira\\/.*(engine|diagrams|worker)\\.js/.test(e.name))"));
  await ev("api.setSettings({layout:'default', theme:'plum'})");
  await wait("q('.plug-sidebar-split')");
  await ev(`window.split = q('.plug-sidebar-split');
    window.percent = () => Number(split.getAttribute('aria-valuenow'));
    window.drag = (type, pointerId = 7, button = 0) => {
      const panel = split.parentElement.getBoundingClientRect();
      (type === 'pointerdown' ? split : window).dispatchEvent(new PointerEvent(type, {
        bubbles:true, pointerId, button, clientY:panel.top + panel.height * .7,
      }));
    }; split.focus()`);
  const start = await ev('percent()');
  await cdp.key('ArrowDown', 'ArrowDown', 40);
  await wait('percent()===' + (start + 5));
  await wait("api.getState().view.layoutState.default['plug.sidebar.spacesPercent']===" + (start + 5));
  for (const action of ["drag('pointercancel')", "window.dispatchEvent(new Event('blur'))"]) {
    await ev("drag('pointerdown',7,2); drag('pointermove'); drag('pointerdown'); drag('pointermove',8)");
    await sleep(80);
    assert.equal(await ev('percent()'),start+5);
    await ev("drag('pointermove')");
    await wait('percent()>65');
    await ev(action + "; drag('pointermove'); drag('pointerup')");
    await wait('percent()===' + (start + 5));
  }
  await ev("drag('pointerdown'); api.setSettings({layout:'minimal'})");
  await wait("q('.plug-minimal')");
  await checkOverlays();
  await ev("window.dispatchEvent(new PointerEvent('pointerup',{pointerId:7})); api.openOverlay('palette')");
  await wait("q('.plug-minimal-palette input')===document.activeElement");
  for (const key of ['ArrowDown', 'Enter', 'Escape']) {
    assert.ok(await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'" + key +
      "',bubbles:true,cancelable:true,isComposing:true}))"), 'Composition key consumed by Plug: ' + key);
    assert.ok(await ev("api.getState().overlay==='palette' && q('.plug-minimal-palette input')===document.activeElement"));
  }
  await cdp.key('ArrowDown','ArrowDown',40);
  await wait("q('.plug-palette-item.selected span')?.textContent==='New tab'");
  for (const width of widths) await capture(cdp, 'terminals-palette', width);
  const count = await ev("api.helpers.listTabs(api.getActiveContext().spaceEntry).length");
  await cdp.key('Enter','Enter',13);
  await wait("!q('.plug-palette') && api.helpers.listTabs(api.getActiveContext().spaceEntry).length===" + (count + 1));
  await ev("api.openOverlay('settings')");
  await wait("q('.plug-minimal-modal-foot .primary')");
  assert.equal(await ev("getComputedStyle(q('.plug-minimal-modal-foot .primary')).backgroundColor"), 'rgb(238, 170, 255)');
  for (const width of widths) await capture(cdp,'terminals-settings',width);
  await ev("q('.plug-minimal-modal-foot .primary').click()");
  await wait("Number(q('.plug-sidebar-split')?.getAttribute('aria-valuenow'))===" + (start + 5));
  console.log('PASS split keyboard, pointer filtering, cancellation, Layout switch and Terminals palette');
  console.log('PASS independent plugins, keyboard, styles, dock, expansion, detached resize, hue and reload');
} catch (error) {
  console.error(error.message);
  await host?.cdp.screenshot(join(run.screensDir, 'error.png')).catch(() => {});
  throw error;
} finally {
  child?.close();
  await host?.close();
  await stopIsolatedCore(run);
}
