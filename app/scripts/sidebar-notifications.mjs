import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-sidebar' });
run.env.PLUG_BACKGROUND_TEST = '1';
const repo = join(run.runDir, 'repo');
const childFolder = join(repo, 'child');
mkdirSync(childFolder, { recursive: true });
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { windowsHide: true });
git('init', '--quiet');
git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'fixture');
const fixture = join(run.runDir, 'agent.cjs');
writeFileSync(fixture, `
  process.chdir(${JSON.stringify(childFolder)});
  const report = (state) => process.stdout.write('\\x1b]7501;state=' + state + ':app=' + (process.argv[2] || 'codex') + '\\x07');
  report('working');
  process.stdin.setRawMode(true);
  let input = '';
  process.stdin.on('data', (data) => {
    input = (input + data.toString()).slice(-64);
    const state = input.match(/working|done|blocked|idle/)?.[0];
    if (state) { input = ''; report(state); }
  });
`);

const testPlugin = join(run.appHome, 'mods', 'context-menu-fixture');
mkdirSync(testPlugin, { recursive: true });
writeFileSync(join(testPlugin, 'mod.json'), JSON.stringify({ id: 'context-menu-fixture', title: 'Context menu fixture' }));
writeFileSync(join(testPlugin, 'main.js'), `
  export default { provideMenu(_ctx, target, placement) {
    if (target !== 'tab' || !globalThis.contextMenuFixtureEnabled) return [];
    return [{ title: 'Fixture submenu', items: [{ title: 'Nested submenu', items: [
      { title: 'Choose fixture', run: () => { globalThis.contextMenuFixtureTarget = placement.tabId; } }
    ] }] }];
  } };
`);
const remoteRun = prepareRun({ prefix: 'plug-side-peer' });
let core, host, remoteCore;
try {
  core = await startIsolatedCore(run);
  remoteCore = await startIsolatedCore(remoteRun);
  assert.notEqual(remoteCore.manifest.coreId, core.manifest.coreId);
  const connector = join(run.runDir, 'remote.cjs');
  const remoteEnv = Object.fromEntries(Object.entries(remoteRun.env).filter(([key]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)));
  writeFileSync(connector, `const child = require('node:child_process').spawn('hc.exe',
    ['connect', '--session', ${JSON.stringify(remoteRun.session)}],
    { env: { ...process.env, ...${JSON.stringify(remoteEnv)} }, stdio: 'inherit', windowsHide: true });
    child.on('exit', code => { process.exitCode = code ?? 1; });`);
  const added = hcCommand(['machine', 'add', '--via', `"${process.execPath}" "${connector}"`, '--name', 'remote-fixture',
    '--session', remoteRun.session, '--temp', '--json'], run.env);
  assert.equal(added.status, 0, added.stderr);
  host = await launchApp(run, { testMode: true, packaged: process.argv[2] });
  const ev = (expression) => host.cdp.evaluate(expression);
  const wait = (expression, label) => host.cdp.waitFor(expression, { label, timeoutMs: 15000 });
  const indicators = () => ev(`['.plug-pane.active .plug-pane-header', '.plug-tab.active'].map(selector =>
    document.querySelector(selector+' .plug-agent-status')?.getAttribute('aria-label'))`);
  await wait('!!document.querySelector(".plug-shell")', 'default shell');
  await ev(`window.k=window.__plug.kernel;
    window.ctx=()=>k.getActiveContext();
    window.findButton=(text, parent=document)=>[...parent.querySelectorAll('button')].find(button=>button.textContent.trim()===text);
    window.openSpaceMenu=(name,y=110,x=12)=>[...document.querySelectorAll('.plug-space')].find(row=>row.querySelector('.plug-space-name').textContent===name)
      .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:x,clientY:y}));
    true`);
  await ev("k.getApi().openOverlay('space-folder')");
  await wait("!!document.querySelector('[aria-label=\"Space machine\"] option[value=remote-fixture]')", 'remote choice');
  await ev(`window.folder=document.querySelector('[aria-label="Space folder"]');
    window.selectMachine=value=>{
      const field=document.querySelector('[aria-label="Space machine"]');
      field.value=value; field.dispatchEvent(new Event('change',{bubbles:true}));
    };
    folder.value='local-only';folder.dispatchEvent(new Event('input',{bubbles:true}));true`);
  for (const width of [650, 1280]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    await host.cdp.screenshot(join(run.screensDir, 'new-space-' + width + '.png'));
  }
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await ev("selectMachine('remote-fixture')");
  await wait("folder.value==='' && !findButton('Browse')", 'fresh remote folder');
  await ev("folder.value='/remote';folder.dispatchEvent(new Event('input',{bubbles:true}));true");
  await ev("selectMachine('')");
  await wait("folder.value==='local-only' && !!findButton('Browse')", 'local draft restored');
  await ev("selectMachine('remote-fixture')");
  await wait("folder.value==='/remote'", 'remote draft restored');
  await ev("findButton('Cancel').click();true");
  const rejected = await ev(`window.plug.action('space.new', {
    name:'Invalid directory', folder:${JSON.stringify(join(run.runDir,'missing-folder'))}
  }).then(()=>false,()=>true)`);
  assert.equal(rejected, true, 'an explicit missing folder must not fall back to home');
  assert.equal(await ev("k.getState().world.docs.some(d=>d.spaces.some(s=>s.name==='Invalid directory'))"), false);
  const dragRegion = () => ev(`getComputedStyle(document.querySelector('.plug-topbar-drag')).getPropertyValue('-webkit-app-region')`);
  async function clickTitlebar() {
    assert.equal(await dragRegion(), 'no-drag', 'Menus suspend the native drag region');
    const point = await ev(`(() => {
      const { x, y, width, height } = document.querySelector('.plug-topbar-drag').getBoundingClientRect();
      return { x: Math.floor(x + width / 2), y: Math.floor(y + height / 2) };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await host.cdp.send('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point });
    }
  }
  const created = await ev(`k.getApi().spaceNew(${JSON.stringify({
    name: 'Agent',
    folder: repo,
  })})`);
  const terminal = await ev(`window.plug.action('tab.new', ${JSON.stringify({
    machine: null,
    spaceId: created.spaceId,
    name: 'Fixture',
    folder: repo,
    argv: [process.execPath, fixture],
  })})`);
  const agent = JSON.stringify(terminal.terminal.address);
  await wait('!!document.querySelector(".plug-agent-row .working")', 'working agent');
  await wait(`k.getState().world.terminals.find(item=>item.address===${agent})
    ?.raw?.foreground?.cwd?.replaceAll('\\\\','/').toLowerCase()===${JSON.stringify(childFolder.replaceAll('\\', '/').toLowerCase())}`,
  'core reports the fixture live cwd');
  const expectRename = async expected => {
    await wait("document.activeElement?.id==='plug-rename'", 'rename field focused');
    assert.deepEqual(await ev("[document.activeElement.value, document.activeElement.selectionStart, document.activeElement.selectionEnd]"),
      [expected,0,expected.length]);
  };
  const openPaneRename = async () => {
    const title = await ev("document.querySelector('.plug-pane.active .plug-pane-title').textContent");
    await ev("document.querySelector('.plug-pane.active .plug-pane-header').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:400,clientY:60}))");
    await wait("!!document.querySelector('[data-menu-key=rename]')", 'pane rename action');
    await ev("document.querySelector('[data-menu-key=rename]').click()");
    await expectRename(title);
  };
  await openPaneRename();
  await ev("findButton('Save').click()");
  await wait("!document.querySelector('#plug-rename') && !ctx().pane.title", 'automatic pane title retained');
  await openPaneRename();
  await host.cdp.send('Input.insertText', { text:'Named pane' });
  await wait("document.querySelector('#plug-rename')?.value==='Named pane'", 'edited pane name');
  await ev("findButton('Save').click()");
  await wait("!document.querySelector('#plug-rename') || !!document.querySelector('.plug-error-line')", 'pane name submitted');
  assert.equal(await ev("document.querySelector('.plug-error-line')?.textContent ?? ''"),'');
  await wait("document.querySelector('.plug-pane-title')?.textContent==='Named pane'", 'renamed pane');
  await openPaneRename();
  await ev("findButton('Cancel').click()");
  const autoTab = await ev("document.querySelector('.plug-tab.active .plug-tab-name').textContent");
  await ev("document.querySelector('.plug-tab.active').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await expectRename(autoTab);
  await ev("findButton('Cancel').click()");
  await ev("document.querySelector('.plug-space.active').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await expectRename('Agent');
  await ev("findButton('Cancel').click()");
  await ev(`window.openTabMenu = (title) => {
    const tab = [...document.querySelectorAll('.plug-tab[role="tab"]')].find(node => node.title === title);
    const rect = tab.getBoundingClientRect();
    tab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:rect.left+4,clientY:rect.bottom}));
  };
  window.initialTab = ctx().tabEntry.tab.id;
  openTabMenu('Fixture'); true`);
  const tabMenu = '[aria-label="Tab actions"][role="menu"]';
  await wait(`!!document.querySelector('${tabMenu}')`, 'inactive Tab menu');
  assert.deepEqual(await ev(`[...document.querySelectorAll('${tabMenu} button')].map(button=>button.textContent.trim())`),
    ['Rename', 'New Tab', 'Close']);
  assert.equal(await ev('ctx().tabEntry.tab.id===window.initialTab'), true);
  await host.cdp.screenshot(join(run.screensDir, 'tab-context-menu.png'));
  await clickTitlebar();
  await wait(`!document.querySelector('${tabMenu}')`, 'title bar dismisses the Tab context menu');
  assert.equal(await dragRegion(), 'drag');
  await ev('openTabMenu("Fixture"); true');
  await wait(`!!document.querySelector('${tabMenu}')`, 'reopened Tab menu');
  await ev('window.dispatchEvent(new Event("blur")); true');
  await wait(`!document.querySelector('${tabMenu}')`, 'window blur dismisses the Tab context menu');
  await ev('openTabMenu("Fixture"); true');
  await wait('!!findButton("Rename")', 'Tab menu for rename');
  await ev('findButton("Rename").click(); true');
  await expectRename('Fixture');
  await ev(`{ const input = document.querySelector('.plug-modal input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Fixture tab');
    input.dispatchEvent(new Event('input',{bubbles:true})); findButton('Save').click(); } true`);
  await wait(`!!document.querySelector('.plug-tab[title="Fixture tab"]') && ctx().tabEntry.tab.id===window.initialTab`, 'renamed inactive Tab');
  await ev('window.contextMenuFixtureEnabled=true; openTabMenu("Fixture tab"); true');
  await wait('!!findButton("Fixture submenu")', 'async Tab contribution');
  await ev('findButton("Fixture submenu").click(); true');
  await wait('!!findButton("Nested submenu")', 'plugin submenu');
  await ev('findButton("Nested submenu").click(); true');
  await wait('!!findButton("Choose fixture")', 'nested plugin submenu');
  await ev('findButton("Choose fixture").click(); true');
  await wait(`window.contextMenuFixtureTarget===${JSON.stringify(terminal.tabId)} && !document.querySelector('.plug-plugin-menu')`, 'nested plugin action targets the clicked Tab');
  await ev('window.contextMenuFixtureEnabled=false; openTabMenu("Fixture tab"); true');
  await wait('!!findButton("New Tab")', 'New Tab from inactive source');
  await ev('findButton("New Tab").click(); true');
  await wait(`ctx().tabEntry?.tab.id !== window.initialTab && ctx().address && ctx().address !== ${agent}`, 'new Tab selected');
  const newTab = await ev('ctx().tabEntry.tab.id');
  assert.equal(await ev('k.getState().world.terminals.find(item=>item.address===ctx().address)?.cwd?.replaceAll("\\\\","/").toLowerCase()'),
    childFolder.replaceAll('\\', '/').toLowerCase());
  await ev(`window.newTabTitle=document.querySelector('.plug-tab.active').title;
    k.focusTerminalAddress(${agent}); true`);
  await wait(`ctx().address===${agent} && !document.querySelector('.plug-tab.active[title="'+window.newTabTitle+'"]')`, 'selected fixture Tab');
  await wait('!!document.querySelector(".plug-agent-row.active")', 'selected agent');
  assert.ok(await ev(`['.plug-space-name','.plug-agent-title','.plug-panel-count','.plug-panel-head','.plug-machine-name','.plug-agents-empty']
    .every(selector => getComputedStyle(document.querySelector(selector)).userSelect==='none')`));
  for (const width of [1140, 940]) {
    await ev(`window.plugTest.setWindowSize(${width},720)`);
    await wait(`innerWidth===${width}`, 'sidebar selection width');
    assert.ok(await ev(`['.plug-space.active','.plug-agent-row.active'].every(selector => {
      const row = document.querySelector(selector);
      const style = getComputedStyle(row);
      return row.getBoundingClientRect().left === row.closest('.plug-sidebar-panel').getBoundingClientRect().left &&
        style.borderLeftWidth === '2px' && style.borderRadius === '0px' &&
        [style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth].every(w => w === '0px') &&
        style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.borderLeftColor !== 'rgba(0, 0, 0, 0)';
    })`));
    await host.cdp.screenshot(join(run.screensDir, 'selection-' + width + '.png'));
  }
  await ev('openTabMenu(window.newTabTitle); true');
  await wait(`!!document.querySelector('${tabMenu}') && ctx().address===${agent}`, 'close inactive Tab menu');
  await ev(`findButton('Close',document.querySelector('${tabMenu}')).click(); true`);
  await wait(`!ctx().spaceEntry.space.tabs.some(tab=>tab.id===${JSON.stringify(newTab)}) && ctx().address===${agent}`, 'closed the clicked Tab and kept selection');

  await ev(`k.focusTerminalAddress(${agent}); document.querySelector('.plug-panel-head button[title="New space"]').click(); true`);
  await wait(`ctx().address && ctx().address!==${agent} && ctx().spaceEntry.space.id!==${JSON.stringify(created.spaceId)}`, 'immediate Space creation');
  assert.equal(
    await ev('k.getState().world.terminals.find(item=>item.address===ctx().address)?.cwd?.replaceAll("\\\\","/").toLowerCase()'),
    childFolder.replaceAll('\\', '/').toLowerCase(),
  );
  const previous = await ev('ctx().address');
  await wait('k.getState().world.machines.some(machine=>machine.name==="remote-fixture" && machine.connected)', 'separate remote core');
  await ev(`document.querySelector('.plug-machine-head button[title="New space on remote-fixture"]').click(); true`);
  await wait('ctx().machine==="remote-fixture"', 'machine plus creates on remote core');
  assert.notEqual(await ev('k.getState().world.terminals.find(item=>item.address===ctx().address)?.cwd'), childFolder);
  await ev(`k.focusTerminalAddress(${JSON.stringify(previous)}); true`);
  const toggleGit = async (enabled) => {
    await ev("k.getApi().toggleMod('plugin','files-git')");
    await wait("k.plugins.has('files-git')===" + enabled, 'Git provider enabled=' + enabled);
  };
  await wait("k.plugins.has('files-git')", 'Git plugin loaded');
  await ev("k.setPluginSetting('files-git', 'worktrees.enabled', false)");
  await ev("openSpaceMenu('Agent'); true");
  await wait('!!findButton("Rename")', 'base actions with Worktrees disabled');
  assert.deepEqual(await ev("[...document.querySelectorAll('.plug-plugin-menu button')].map(b=>b.textContent.trim())"),
    ['Rename', 'Color', 'Close']);
  assert.equal(await ev("k.plugins.has('files-git')"), true);
  await ev("k.setPluginSetting('files-git', 'worktrees.enabled', true)");
  await toggleGit(false);
  await ev("openSpaceMenu('Agent'); true");
  await wait('!!findButton("Rename")', 'base actions without Git');
  assert.deepEqual(await ev("[...document.querySelectorAll('.plug-plugin-menu button')].map(b=>b.textContent.trim())"),
    ['Rename', 'Color', 'Close']);
  await toggleGit(true);
  await wait('!!findButton("New worktree")', 'plugin contributes to open menu');
  await ev('findButton("New worktree").click(); true');
  await wait(`!!document.querySelector('[aria-label="Branch"]')`, 'plugin dialog');
  await host.cdp.screenshot(join(run.runDir, 'plugin-dialog.png'));
  await host.cdp.send('Emulation.setDeviceMetricsOverride', { width: 560, height: 700, deviceScaleFactor: 1, mobile: false });
  await host.cdp.screenshot(join(run.runDir, 'plugin-dialog-narrow.png'));
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await toggleGit(false);
  await wait(`!document.querySelector('[role="dialog"]') && !k.getState().overlay`, 'plugin dialog retired');
  await toggleGit(true);
  await ev(`{
    const layout = k.getApi();
    const invoke = layout.invokePluginCommand;
    layout.invokePluginCommand = (...args) => new Promise((resolve, reject) => {
      window.releaseGit = () => {
        layout.invokePluginCommand = invoke;
        invoke(...args).then(resolve, reject);
      };
    });
    openSpaceMenu('Agent', window.innerHeight-8);
  } true`);
  await wait('!!window.releaseGit', 'Git discovery started');
  const menuShape = `(() => {
    const popup=document.querySelector('.plug-plugin-menu');
    const buttons=[...popup.querySelectorAll('button')];
    const {x,y,width}=popup.getBoundingClientRect();
    return { labels:buttons.map(button=>button.textContent.trim()), anchor:{x,y,width},
      rowPositions:buttons.slice(0,3).map(button=>{ const { x, y, height }=button.getBoundingClientRect(); return {x,y,height}; }),
      scrollbarWidth:popup.offsetWidth-popup.clientWidth-2,
      scrollRange:popup.scrollHeight-popup.clientHeight };
  })()`;
  await ev('findButton("Color").focus({preventScroll:true}); window.initialMenu=document.querySelector(".plug-plugin-menu"); true');
  const firstMenu = await ev(menuShape);
  assert.deepEqual(firstMenu.labels, ['Rename', 'Color', 'Close']);
  assert.equal(firstMenu.scrollRange, 0);
  assert.equal(firstMenu.scrollbarWidth, 0);
  await ev('window.releaseGit(); true');
  await wait('!!findButton("New worktree")', 'Git actions appended to the open menu');
  await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  const extendedMenu = await ev(menuShape);
  assert.deepEqual(extendedMenu.labels, [...firstMenu.labels, 'New worktree', 'Open worktree']);
  assert.deepEqual(extendedMenu.anchor, firstMenu.anchor);
  assert.deepEqual(extendedMenu.rowPositions, firstMenu.rowPositions);
  assert.ok(extendedMenu.scrollRange > 0);
  assert.ok(extendedMenu.scrollbarWidth > 0);
  assert.equal(await ev('window.initialMenu===document.querySelector(".plug-plugin-menu") && document.activeElement===findButton("Color")'), true);
  assert.equal(await ev('ctx().address'), previous);
  const colorRoot = '[aria-label="Space actions"]';
  const colorChild = '[aria-label="Color"][role="menu"]';
  const keyOnFocus = (key) => ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true})); true`);
  await keyOnFocus('ArrowRight');
  await wait(`!!document.querySelector('${colorChild}') && document.activeElement?.getAttribute("aria-label")==="Color swatch 1"`, 'keyboard opens and focuses color submenu');
  assert.equal(await ev(`document.querySelector('${colorRoot}')===window.initialMenu && findButton('Color').getAttribute('aria-expanded')==='true'`), true);
  await keyOnFocus('ArrowLeft');
  await wait(`!document.querySelector('${colorChild}') && document.activeElement===findButton("Color")`, 'keyboard returns to its parent');
  await ev('findButton("Color").dispatchEvent(new PointerEvent("pointerover",{bubbles:true,pointerType:"mouse"})); true');
  await wait(`!!document.querySelector('${colorChild}')`, 'hover opens color submenu');
  assert.equal(await ev(`document.querySelector('${colorChild}').getBoundingClientRect().left >= document.querySelector('${colorRoot}').getBoundingClientRect().right - 1`), true);
  await host.cdp.screenshot(join(run.screensDir, 'color-submenu.png'));
  await host.cdp.send('Emulation.setDeviceMetricsOverride', { width: 620, height: 680, deviceScaleFactor: 1, mobile: false });
  await ev('openSpaceMenu("Agent",innerHeight-8,innerWidth-12); true');
  await wait(`!!document.querySelector('${colorRoot}') && !document.querySelector('${colorChild}')`, 'Space menu at right edge');
  await ev('findButton("Color").click(); true');
  const fourthSwatch = `${colorChild} [aria-label="Color swatch 4"]`;
  await wait(`!!document.querySelector('${fourthSwatch}')`, 'color submenu at right edge');
  assert.equal(await ev(`(() => {
    const parent=document.querySelector('${colorRoot}').getBoundingClientRect();
    const child=document.querySelector('${colorChild}').getBoundingClientRect();
    return child.right <= parent.left + 1 && child.left >= 0 && child.top >= 0 && child.bottom <= innerHeight
      && child.width <= 40
      && [...document.querySelectorAll('${colorChild} button')].every(button => !button.textContent.trim());
  })()`), true);
  await host.cdp.screenshot(join(run.screensDir, 'color-submenu-left.png'));
  await clickTitlebar();
  await wait('!document.querySelector(".plug-plugin-menu")', 'title bar dismisses parent and child menus');
  await ev('openSpaceMenu("Agent"); true');
  await wait('!!findButton("Color")', 'Space menu after dismissal');
  await ev('findButton("Color").click(); true');
  await wait(`!!document.querySelector('${fourthSwatch}')`, 'choose a swatch after reopening');
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await ev(`document.querySelector('${fourthSwatch}').click(); openSpaceMenu("Agent"); true`);
  await wait('!!findButton("Rename")', 'Space rename command');
  await ev('findButton("Rename").click(); true');
  await wait('!!document.querySelector(".plug-modal input")', 'rename dialog');
  await ev(`const input=document.querySelector('.plug-modal input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Renamed');
    input.dispatchEvent(new Event('input',{bubbles:true})); findButton('Save').click(); true`);
  await wait('document.querySelector(".plug-space-list").textContent.includes("Renamed")', 'inactive Space renamed');
  assert.equal(await ev('ctx().address'), previous);
  await ev(`const row=[...document.querySelectorAll('.plug-space')].find(el=>el.querySelector('.plug-space-name').textContent==='Renamed');
    row.focus(); row.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true})); true`);
  await wait('document.activeElement?.textContent.trim()==="Rename" && !!findButton("New worktree")', 'keyboard Space menu opens and focuses');
  await ev('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true})); true');
  await wait('document.activeElement?.textContent.trim()==="Color"', 'Space menu arrow navigation');
  await ev('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); true');
  await wait('document.activeElement?.querySelector(".plug-space-name")?.textContent==="Renamed"', 'Space menu restores row focus');

  for (const [width, sidebarWidth] of [[1140, 264], [940, 190]]) {
    await ev(`window.plugTest.setWindowSize(${width},720)`);
    await ev(`k.getApi().setSettings({sidebarWidth:${sidebarWidth}})`);
    await wait(`window.innerWidth===${width} && document.querySelector('.plug-sidebar').offsetWidth===${sidebarWidth}`, 'window and sidebar size');
    const panels = await ev(`[...document.querySelectorAll('.plug-sidebar-panel')].map(panel => {
      const row = panel.querySelector('.plug-space, .plug-agent-row').getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      return { height: bounds.height, left: row.left - bounds.left, right: bounds.right - row.right };
    })`);
    assert.equal(panels.length, 2);
    assert.deepEqual(panels[0], panels[1]);
    assert.equal(panels[0].left, 0);
    assert.equal(panels[0].right, 5);
    assert.equal(await ev(`(() => {
      const spaces = document.querySelector('.plug-sidebar-panel.spaces');
      const extra = document.createElement('div');
      extra.style.minHeight = '100vh';
      spaces.append(extra);
      const aligned = spaces.scrollHeight > spaces.clientHeight &&
        spaces.querySelector('.plug-space').offsetWidth === document.querySelector('.plug-agent-row').offsetWidth;
      extra.remove();
      return aligned;
    })()`), true, 'Scrolling Spaces keeps both lists aligned');
    const { root } = await host.cdp.send('DOM.getDocument');
    const { nodeId } = await host.cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.plug-agent-row' });
    const measure = () => ev(`(() => {
      const slot=document.querySelector('.plug-agent-age'), icon=slot.querySelector('svg');
      const center=(el)=>{const r=el.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];};
      const row=slot.closest('.plug-agent-row');
      return { center:center(slot.firstElementChild), icon:center(icon), slotWidth:slot.getBoundingClientRect().width,
        iconRect:icon.getBoundingClientRect().toJSON(),
        neighbors:[...row.querySelectorAll('.plug-agent-title, .plug-agent-detail, .plug-agent-mark')]
          .map(el=>el.getBoundingClientRect().toJSON()),
        opacity:getComputedStyle(slot.querySelector('button')).opacity, time:getComputedStyle(slot.firstElementChild).visibility, row:slot.closest('.plug-agent-row').getBoundingClientRect().toJSON() };
    })()`);
    const before = await measure();
    assert.equal(before.opacity, '0');
    await host.cdp.screenshot(join(run.runDir, `sidebar-${width}-rest.png`));
    await host.cdp.send('CSS.enable');
    await host.cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
    const during = await measure();
    assert.equal(during.opacity, '1');
    assert.equal(during.time, 'hidden');
    assert.deepEqual(before.row, during.row);
    assert.ok(before.center.every((value, index) => Math.abs(value - during.icon[index]) < 0.1));
    await host.cdp.screenshot(join(run.runDir, `sidebar-${width}-hover.png`));
    await host.cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    const after = await measure();
    assert.equal(after.opacity, '0');
    assert.equal(after.time, 'visible');
    for (const timestamp of ['1m', '<1m', '999d']) {
      await ev(`document.querySelector('.plug-agent-age > span').textContent=${JSON.stringify(timestamp)}; true`);
      const rest = await measure();
      await host.cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
      const hovered = await measure();
      assert.equal(hovered.opacity, '1');
      assert.deepEqual(hovered.neighbors, rest.neighbors);
      assert.equal(hovered.iconRect.width, hovered.slotWidth);
      assert.equal(hovered.iconRect.height, 22);
      assert.ok(hovered.iconRect.top >= hovered.row.top && hovered.iconRect.bottom <= hovered.row.bottom);
      console.log(`Pin slot at ${width}px with ${timestamp}: ${hovered.slotWidth}px`);
      await host.cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    }
  }
  await ev(`{
    const api=k.getApi(), original=api.action;
    api.action=async (name,...args)=>{
      if (name!=='terminal.pin') return original(name,...args);
      api.action=original;
      window.pinFailed=true;
      throw Error('simulated pin error');
    };
    const pin=document.querySelector('.plug-agent-pin');
    pin.focus();pin.click();
  } true`);
  await wait("window.pinFailed && document.body.innerText.includes('Could not pin agent')", 'pin failure surfaced');
  assert.ok(await ev("document.activeElement.matches('.plug-agent-pin') && !document.querySelector('.plug-agent-section-head.pinned')"));
  assert.equal(await ev('ctx().address'), previous);
  await ev('document.querySelector(".plug-agent-pin").click(); true');
  await wait('!!document.querySelector(".plug-agent-section-head.pinned")', 'agent pinned');
  assert.equal(await ev('ctx().address'), previous);
  await ev(`document.querySelector('.plug-agent-sort').click(); true`);
  await wait(`document.querySelector('.plug-agent-sort + .plug-menu:popover-open [aria-checked="true"]').textContent.trim()==='Recent activity'`, 'sort menu selected choice');
  assert.equal(await ev("document.querySelectorAll('.plug-agent-sort + .plug-menu > .plug-menu-item').length"), 2);
  await clickTitlebar();
  await wait('!document.querySelector(".plug-agent-sort + .plug-menu:popover-open")', 'title bar dismisses the Agents sort menu');
  assert.equal(await dragRegion(), 'drag');
  await ev('document.querySelector(".plug-agent-sort").click(); true');
  await wait('!!document.querySelector(".plug-agent-sort + .plug-menu:popover-open")', 'reopened Agents sort menu');
  await ev('window.dispatchEvent(new Event("blur")); true');
  await wait('!document.querySelector(".plug-agent-sort + .plug-menu:popover-open")', 'window blur dismisses the Agents sort menu');
  await ev('document.querySelector(".plug-agent-sort").click(); true');
  await wait('!!document.querySelector(".plug-agent-sort + .plug-menu:popover-open")', 'Agents sort menu for keyboard navigation');
  await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true, cancelable:true })); true`);
  assert.equal(await ev('document.activeElement.textContent.trim()'), 'By Space');
  await ev('document.activeElement.click(); true');
  await wait('document.activeElement?.classList.contains("plug-agent-sort") && !document.querySelector(".plug-agent-sort + .plug-menu:popover-open")', 'sort menu restores focus');
  assert.equal(await ev('document.querySelector(".plug-agent-section-head").classList.contains("pinned")'), true);
  await ev('document.querySelector(".plug-agent-pin").click(); true');
  await wait('!document.querySelector(".plug-agent-section-head.pinned") && !!document.querySelector(".plug-agent-row")', 'agent unpinned');
  assert.equal(await ev('document.querySelector(".plug-agent-section-label").textContent'), 'Renamed');

  await ev(`window.plug.sendInput(${agent},new TextEncoder().encode('done'))`);
  await wait('!!document.querySelector(".plug-toast-action")', 'actionable terminal notification');
  for (const theme of ['graphite-aqua', 'cyberpunk']) {
    await ev(`k.getApi().setSettings({theme:${JSON.stringify(theme)}})`);
    await wait(`document.querySelector('.plug-root').dataset.theme===${JSON.stringify(theme)}`, theme);
    await ev(`document.querySelector('.plug-agent-sort').click(); true`);
    await wait(`document.querySelector('.plug-agent-sort')?.getAttribute('aria-expanded') === 'true'`, 'themed sort menu');
    assert.equal(await ev(`(() => {
      const menu = document.querySelector('.plug-agent-sort + .plug-menu');
      const swatch = document.createElement('span');
      swatch.style.background = 'var(--plug-selected)';
      menu.append(swatch);
      const matches = getComputedStyle(menu.querySelector('[aria-checked="true"]')).backgroundColor === getComputedStyle(swatch).backgroundColor;
      swatch.remove();
      return matches;
    })()`), true);
    for (const width of [1120, 620]) {
      await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 760, deviceScaleFactor: 1, mobile: false });
      // Reopen at the new anchor after the viewport changes.
      await ev(`document.querySelector('.plug-agent-sort').click(); document.querySelector('.plug-agent-sort').click(); true`);
      assert.equal(await ev(`(() => {
        const rect = document.querySelector('.plug-agent-sort + .plug-menu:popover-open').getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
      })()`), true);
      await host.cdp.screenshot(join(run.screensDir, `agents-sort-${theme}-${width}.png`));
    }
    await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true })); true`);
    await wait('!document.querySelector(".plug-agent-sort + .plug-menu:popover-open")', 'escape closes sort menu');
    await ev('openSpaceMenu("Renamed",120,innerWidth-12); true');
    await wait('!!findButton("Color")', 'themed Space menu');
    await ev('findButton("Color").click(); true');
    await wait(`!!document.querySelector('${colorChild} [aria-checked="true"] .plug-menu-swatch')`, 'selected color swatch');
    const selectedSwatch = `document.querySelector('${colorChild} [aria-checked="true"] .plug-menu-swatch')`;
    assert.equal(await ev(`getComputedStyle(${selectedSwatch}).outlineStyle`), 'solid');
    if (theme === 'cyberpunk') {
      const initial = await ev(`getComputedStyle(${selectedSwatch}).backgroundColor`);
      const accent = await ev('k.getState().theme.accent');
      await ev('k.getApi().previewThemeHue(60); true');
      await wait(`k.getState().theme.accent !== ${JSON.stringify(accent)}`, 'accent changes with hue');
      assert.equal(await ev(`getComputedStyle(${selectedSwatch}).backgroundColor`), initial);
      await ev('k.getApi().previewThemeHue(0); true');
      await wait(`getComputedStyle(${selectedSwatch}).backgroundColor === ${JSON.stringify(initial)}`, 'swatches stay stable after reset');
    }
    assert.equal(await ev(`(() => {
      const root = document.querySelector('${colorRoot}');
      const child = document.querySelector('${colorChild}');
      const swatch = document.createElement('span');
      swatch.style.background = 'var(--plug-chrome)';
      child.append(swatch);
      const expected = getComputedStyle(swatch).backgroundColor;
      swatch.remove();
      const rows = [...root.querySelectorAll('button'), ...child.querySelectorAll('button')];
      const idle = child.querySelector('button[aria-checked="true"]');
      return getComputedStyle(root).backgroundColor === expected
        && getComputedStyle(child).backgroundColor === expected
        && rows.every(row => getComputedStyle(row).borderTopWidth === '0px')
        && getComputedStyle(idle).backgroundColor === 'rgba(0, 0, 0, 0)';
    })()`), true);
    await host.cdp.screenshot(join(run.screensDir, `context-menu-${theme}-620.png`));
    await keyOnFocus('Escape');
    await keyOnFocus('Escape');
    await wait('!document.querySelector(".plug-plugin-menu")', 'escape closes both menu levels');
    await host.cdp.send('Emulation.clearDeviceMetricsOverride');
    assert.equal(await ev(`(() => {
      const toast=document.querySelector('.plug-toast');
      const reference=document.createElement('span');
      reference.style.background='var(--plug-raised)';
      toast.append(reference);
      const matches=getComputedStyle(toast).backgroundColor===getComputedStyle(reference).backgroundColor;
      reference.remove(); return matches;
    })()`), true);
  }
  await ev('document.querySelector(".plug-toast-action").click(); true');
  await wait(`ctx().address===${agent} && !document.querySelector(".plug-toast-action")`, 'notification focuses pane and dismisses');
  await wait('document.activeElement?.closest("[data-plug-pane-id]")?.dataset.plugPaneId===ctx().pane?.id', 'terminal receives keyboard focus');
  await ev(`document.querySelector('.plug-agent-sort').click();
    [...document.querySelectorAll('.plug-agent-sort + .plug-menu [role="menuitemradio"]')]
      .find(button => button.textContent.trim() === 'Recent activity').click(); true`);
  await ev('k.focusActiveTerminal(); true');
  await wait('document.activeElement?.closest("[data-plug-pane-id]")?.dataset.plugPaneId===ctx().pane?.id',
    'terminal receives focus after testing the sort menu');
  await wait('!document.querySelector(".plug-agent-section-head.done")', 'notification acknowledges Done');
  assert.deepEqual(await indicators(), ['Idle', 'Idle'], 'notification clears pane and tab');
  await ev(`window.plug.sendInput(${agent},new TextEncoder().encode('working'))`);
  await wait('!!document.querySelector(".plug-agent-section-head.working")', 'agent starts another turn');
  await ev(`window.plug.sendInput(${agent},new TextEncoder().encode('done'))`);
  await wait('!!document.querySelector(".plug-agent-section-head.done")', 'later completion appears in Done');
  assert.deepEqual(await indicators(), ['Done', 'Done'], 'later completion remains visible until interaction');
  await ev(`document.activeElement.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true})); true`);
  await wait('!document.querySelector(".plug-agent-section-head.done") && !!document.querySelector(".plug-agent-section-head.idle")',
    'clicking the already focused terminal acknowledges its current completion');
  assert.equal(await ev(`k.getState().world.terminals.find(item=>item.address===${agent})?.status?.state`), 'done');
  assert.deepEqual(await indicators(), ['Idle', 'Idle'], 'pane interaction clears both indicators');

  await ev('openSpaceMenu("Renamed"); true');
  await wait('!!findButton("New worktree")', 'new worktree action');
  await ev('findButton("New worktree").click(); true');
  await wait('!!document.querySelector(\'[aria-label="Branch"]\')', 'branch form');
  await ev(`const branch=document.querySelector('[aria-label="Branch"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(branch,'feature/sidebar');
    branch.dispatchEvent(new Event('input',{bubbles:true})); true`);
  await wait('findButton("Preview destination")?.disabled===false', 'preview enabled');
  await ev('findButton("Preview destination").focus()');
  assert.ok(await ev('document.activeElement===findButton("Preview destination")'));
  await host.cdp.key('Enter','Enter',13,{text:'\r'});
  assert.equal(await wait('findButton("Create branch and worktree") ? "ready" : document.querySelector("[role=alert]")?.textContent', 'worktree destination preview'), 'ready');
  await wait('document.activeElement===findButton("Create branch and worktree")', 'return focus after Git preview');
  assert.ok(await ev("document.body.innerText.includes('Create new branch feature/sidebar from HEAD')"));
  for (const width of [650, 1280]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    await host.cdp.screenshot(join(run.screensDir, 'new-branch-' + width + '.png'));
  }
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await ev('findButton("Create branch and worktree").click(); true');
  await wait('ctx().spaceEntry?.space.folder?.includes("feature-sidebar")', 'worktree opened as a Space');
  const checkout = await ev('ctx().address');
  // Hold the real resolution after Git replies. A dismissed chooser must
  // never switch Spaces or close another instance opened in its place.
  const showWorktrees = async () => {
    await ev('openSpaceMenu("Renamed"); true');
    await wait('!!findButton("Open worktree")', 'open worktree action');
    await ev('findButton("Open worktree").click(); true');
    await wait('document.activeElement?.getAttribute("aria-label")==="Search worktrees"', 'worktree filter focused');
  };
  await showWorktrees();
  await ev(`const api=k.plugins.get('files-git').ctx.api;
    const invoke=api.invokeCommand;
    const hold=Promise.withResolvers();
    api.invokeCommand=async (...args)=>{
      const reply=await invoke(...args);
      if(args[0]==='worktree.resolve'){
        api.invokeCommand=invoke;
        window.releaseCheckout=hold.resolve;
        await hold.promise;
      }
      return reply;
    };
    document.querySelector('#plug-tree-0').click(); true`);
  await wait('!!window.releaseCheckout', 'first checkout resolution held');
  await wait("document.activeElement.matches('[data-worktree] [role=dialog][aria-busy=true]')", 'focus while resolving checkout');
  await host.cdp.key('Escape','Escape',27);
  const busyRetained = await ev("!!document.querySelector('#plug-worktrees')");
  await ev("k.setOverlay(null)");
  await wait("!document.querySelector('#plug-worktrees')", 'chooser unmounted');
  await showWorktrees();
  await ev("releaseCheckout(); true");
  await ev("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
  assert.equal(await ev('ctx().address'), checkout, 'late resolution must not select another Space');
  assert.ok(await ev("!!document.querySelector('#plug-worktrees')"), 'late resolution must not close a replacement chooser');
  assert.ok(busyRetained, 'Escape should follow the disabled Cancel button during worktree operations');
  await wait('!![...document.querySelectorAll(\'[role="dialog"] button\')].find(el=>el.textContent.includes("feature/sidebar"))', 'existing worktree');
  await host.cdp.send('Emulation.setDeviceMetricsOverride', {width:650, height:760, deviceScaleFactor:1, mobile:false});
  await wait('document.activeElement?.getAttribute("aria-label")==="Search worktrees"', 'filter focused');
  await host.cdp.key('ArrowDown','ArrowDown',40);
  await wait('document.activeElement.getAttribute("aria-activedescendant")==="plug-tree-1"', 'second worktree');
  await host.cdp.send('Input.insertText', {text:'feature/sidebar'});
  await wait('document.querySelectorAll("#plug-worktrees button").length===1', 'filtered checkout');
  assert.ok(await ev('document.querySelector(".plug-modal-body").scrollWidth<=document.querySelector(".plug-modal-body").clientWidth'));
  await host.cdp.screenshot(join(run.screensDir, 'open-worktree-650.png'));
  await host.cdp.key('Enter','Enter',13);
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  await wait('!document.querySelector(\'[role="dialog"]\')', 'existing worktree selected');
  assert.equal(await ev('ctx().address'), checkout);
  await ev('openSpaceMenu("Renamed"); true');
  assert.equal(await ev("document.querySelectorAll('.plug-space > button').length"), 0,
    'Space rows leave their actions in the context menu');
  await wait('!!findButton("Close")', 'close Space menu item');
  await ev('findButton("Close").click(); true');
  await wait('!!findButton("Close Space")', 'confirm inactive Space close');
  await ev('findButton("Close Space").click(); true');
  await wait('!document.querySelector(".plug-space-list").textContent.includes("Renamed")', 'inactive Space closed');
  assert.equal(await ev('ctx().address'), checkout);
  assert.match(String(git('worktree', 'list')), /feature-sidebar/);
  git('tag', 'deleted-preview');
  git('branch', 'deleted-preview');
  await ev('openSpaceMenu("child"); true');
  await wait('!!findButton("New worktree")', 'branch deletion fixture menu');
  await ev('findButton("New worktree").click(); true');
  await wait('!!document.querySelector(\'[aria-label="Branch"]\')', 'branch deletion fixture form');
  await ev(`{
    const branch=document.querySelector('[aria-label="Branch"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(branch,'deleted-preview');
    branch.dispatchEvent(new Event('input',{bubbles:true}));
  } true`);
  await ev('findButton("Preview destination").click(); true');
  await wait('!!findButton("Create worktree")', 'existing branch previewed');
  await wait("!!document.querySelector('#plug-local-branches option[value=deleted-preview]')", 'available local branch');
  assert.ok(await ev("document.body.innerText.includes('Use existing branch deleted-preview')"));
  git('branch', '-D', 'deleted-preview');
  await ev('findButton("Create worktree").click(); true');
  await wait('document.querySelector("[role=alert]")?.textContent==="branch_changed"', 'deleted branch refused');
  assert.equal(await ev('ctx().address'), checkout);
  assert.doesNotMatch(String(git('worktree', 'list')), /deleted-preview/);
  await ev('findButton("Cancel").click(); true');
  for (const [suffix, rootSuffix] of [['plain', ''], ['trailing', '\\'], ['parent', '\\sub\\..']]) {
    const root = join(run.runDir, `configured ${suffix}`);
    mkdirSync(join(root, 'sub'), { recursive: true });
    git('config', 'plug.worktreeRoot', root + rootSuffix);
    const args = { repo, branch: `windows-${suffix}` };
    const preview = await ev(`k.getApi().invokePluginCommand('files-git','worktree.prepare',
      ${JSON.stringify(args)},new AbortController().signal)`);
    assert.equal(preview.path, join(root, 'repo', args.branch).replaceAll('\\', '/'));
    const created = await ev(`k.getApi().invokePluginCommand('files-git','worktree.create',
      ${JSON.stringify({ ...args, path: preview.path })},new AbortController().signal)`);
    assert.equal(created.branch, args.branch);
    assert.equal(created.verificationPending, undefined);
  }
  const stalePath = join(run.runDir, 'stale checkout');
  git('worktree', 'add', '-b', 'stale-fixture', stalePath);
  await ev('openSpaceMenu("child"); true');
  await wait('!!findButton("Open worktree")', 'chooser for stale checkout');
  await ev('findButton("Open worktree").click(); true');
  const staleButton = `[...document.querySelectorAll('[role="dialog"] button')].find(el=>el.textContent.includes("stale-fixture"))`;
  await wait(`!!(${staleButton})`, 'stale checkout listed');
  const beforeStale = await ev('({ address:ctx().address, count:k.getState().world.terminals.length })');
  git('worktree', 'remove', stalePath);
  mkdirSync(stalePath);
  await ev(`(${staleButton}).click(); true`);
  await wait('document.querySelector("[role=alert]")?.textContent==="target_gone"', 'stale checkout refused');
  assert.deepEqual(await ev('({ address:ctx().address, count:k.getState().world.terminals.length })'), beforeStale);
  await ev('findButton("Cancel").click(); true');
  const remoteRepo = join(remoteRun.workDir, 'remote repo');
  const remoteRoot = join(remoteRun.workDir, 'remote worktrees');
  mkdirSync(remoteRepo, { recursive: true });
  const remoteGit = (...args) => execFileSync('git', ['-C', remoteRepo, ...args], { windowsHide: true });
  remoteGit('init', '--quiet');
  remoteGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'remote fixture');
  remoteGit('config', 'plug.worktreeRoot', remoteRoot);
  await ev(`{
    const host = k.plugins.get('files-git').ctx.host;
    const run = host.run;
    host.run = (file, args, cwd) => {
      if (file === 'git') {
        window.localGitForRemote = (window.localGitForRemote || 0) + 1;
        throw new Error('Remote fixture must use machine.exec');
      }
      return run(file, args, cwd);
    };
  } true`);
  await ev(`k.getApi().spaceNew(${JSON.stringify({ machine: 'remote-fixture', name: 'Remote repo', folder: remoteRepo })})`);
  await wait('ctx().spaceEntry?.space.name==="Remote repo"', 'remote repository Space');
  const backgroundTarget = await ev(`({machine:ctx().machine, spaceId:ctx().spaceEntry.space.id,
    tabId:ctx().tabEntry.tab.id, paneId:ctx().pane.id, direction:'right'})`);
  await ev('openSpaceMenu("Remote repo"); true');
  await wait('!!findButton("New worktree")', 'remote Git menu');
  await ev('findButton("New worktree").click(); true');
  await wait('!!document.querySelector(\'[aria-label="Branch"]\')', 'remote branch form');
  await ev(`{ const branch=document.querySelector('[aria-label="Branch"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(branch,'feature/remote');
    branch.dispatchEvent(new Event('input',{bubbles:true})); } true`);
  await ev('findButton("Preview destination").click(); true');
  assert.equal(await wait('findButton("Create branch and worktree") ? "ready" : document.querySelector("[role=alert]")?.textContent',
    'remote worktree destination preview'), 'ready');
  await ev('findButton("Create branch and worktree").click(); true');
  await wait('ctx().machine==="remote-fixture" && ctx().spaceEntry?.space.folder?.includes("feature-remote")',
    'remote checkout opened on the repository machine');
  const remoteCheckout = await ev('ctx().address');
  assert.match(remoteCheckout, /^remote-fixture\//);
  assert.match(String(remoteGit('worktree', 'list')), /remote worktrees.*feature-remote/);
  await ev('openSpaceMenu("Remote repo"); true');
  await wait('!!findButton("Open worktree")', 'remote Open worktree');
  await ev('findButton("Open worktree").click(); true');
  await wait('!![...document.querySelectorAll(\'[role="dialog"] button\')].find(el=>el.textContent.includes("feature/remote"))',
    'remote worktree listing');
  await ev(`[...document.querySelectorAll('[role="dialog"] button')].find(el=>el.textContent.includes("feature/remote")).click(); true`);
  await wait('!document.querySelector(\'[role="dialog"]\')', 'remote checkout reused');
  assert.equal(await ev('ctx().address'), remoteCheckout);
  assert.equal(await ev('window.localGitForRemote || 0'), 0);
  const calls = readFileSync(join(run.appHome, 'logs', 'plug.log'), 'utf8').trim().split('\n').map(JSON.parse)
    .filter((record) => record.area === 'action' && record.event === 'machine.exec');
  assert.ok(calls.every(({ args }) => args.machine === 'remote-fixture' && args.argv[0] === 'git'));
  for (const expected of [['worktree', 'list'], ['check-ref-format', '--branch'], ['config', '--type=path'],
    ['worktree', 'add'], ['rev-parse', '--show-prefix']]) {
    assert.ok(calls.some(({ args }) => expected.every((part, index) => args.argv[3 + index] === part)), expected.join(' '));
  }
  assert.equal(calls.filter(({ args }) => args.argv[3] === 'worktree' && args.argv[4] === 'add').length, 1);
  // Two independent Claude-style OSC reporters on the isolated peer. No Claude process or account.
  const splitReporter = async () => {
    const before = await ev('ctx().address');
    await ev(`k.dispatchAction('pane.split:right', {argv:${JSON.stringify([process.execPath, fixture, 'claude'])}})`);
    await wait(`ctx().address!==${JSON.stringify(before)} && k.getState().world.terminals.some(t =>
      t.address===ctx().address && t.status?.app==='claude' && t.status.state==='working')`, 'remote Claude working');
    const address = await ev('ctx().address');
    assert.match(address, /^remote-fixture\//);
    return address;
  };
  const report = async (address, state) => {
    await ev(`window.plug.sendInput(${JSON.stringify(address)},new TextEncoder().encode('${state}'))`);
    await wait(`k.getState().world.terminals.find(t=>t.address===${JSON.stringify(address)})?.status?.state==='${state}'`, state);
  };
  const left = await splitReporter();
  const right = await splitReporter();
  await report(left, 'done');
  assert.deepEqual(await indicators(), ['Working', 'Working']);
  await report(right, 'done');
  await wait('document.querySelectorAll(".plug-pane-header .plug-agent-status.done").length===2', 'both completions visible');
  const captureStatuses = async name => {
    for (const width of [1400, 940]) {
      await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      const sidebarWidth = width === 1400 ? 320 : 190;
      await ev(`k.getApi().setSettings({sidebarWidth:${sidebarWidth}})`);
      await wait(`document.querySelector('.plug-sidebar').offsetWidth===${sidebarWidth}`, 'remote sidebar width');
      if (name === 'done') {
        assert.ok(await ev(`(() => {
          const machine = document.querySelector('.plug-agent-machine');
          const time = machine.closest('.plug-agent-row').querySelector('.plug-agent-age > span');
          const label = machine.getBoundingClientRect(), age = time.getBoundingClientRect();
          const row = machine.closest('.plug-agent-row').getBoundingClientRect();
          return Math.abs(label.right - age.right) < 1 && label.top > age.top &&
            Math.abs(age.top + age.height / 2 - row.top - row.height / 2) < 1;
        })()`), 'Remote machine aligns beneath the timestamp at ' + width);
      }
      await host.cdp.screenshot(join(run.runDir, 'remote-' + name + '-' + width + '.png'));
    }
  };
  await captureStatuses('done');
  await ev("document.querySelector('.plug-tab.active').click()");
  await wait('!!document.querySelector(".plug-pane.active .plug-agent-status.idle")', 'reselect active Tab');
  assert.deepEqual(await indicators(), ['Idle', 'Done'], 'unseen sibling still contributes Done');
  await ev(`window.plug.sendPluginNote('fixture',{event:'done',title:'Select remote sibling',terminalAddress:${JSON.stringify(left)}})`);
  await wait("k.getState().toasts.some(t=>t.title==='Select remote sibling' && t.terminalOrigin?.peerId)", 'remote notification identity');
  await ev("[...document.querySelectorAll('.plug-toast-action')].find(b=>b.innerText.includes('Select remote sibling')).click()");
  await wait(`ctx().address===${JSON.stringify(left)}`, 'notification focuses the remote sibling');
  await wait('!!document.querySelector(".plug-tab.active .plug-agent-status.idle")', 'both completions acknowledged');
  assert.deepEqual(await indicators(), ['Idle', 'Idle']);
  assert.equal(await ev(`k.getState().world.terminals.filter(t=>${JSON.stringify([left,right])}.includes(t.address) && t.status?.state==='done').length`), 2);
  await captureStatuses('seen');
  await report(left, 'working');
  await report(left, 'done');
  await wait('!!document.querySelector(".plug-tab.active .plug-agent-status.done")', 'new remote completion');
  await ev(`k.getApi().selectSpace(ctx().spaceEntry.key); true`);
  await wait('!!document.querySelector(".plug-tab.active .plug-agent-status.idle")', 'reselect Space');
  await report(right, 'working');
  await report(right, 'done');
  await wait('!!document.querySelector(".plug-agent-row .plug-agent-mark.done")', 'unseen remote completion in Agents');
  await ev('document.querySelector(".plug-agent-row .plug-agent-mark.done").closest(".plug-agent-row").click()');
  await wait(`ctx().address===${JSON.stringify(right)} && !!document.querySelector(".plug-tab.active .plug-agent-status.idle")`, 'agent row acknowledges remote pane');
  assert.deepEqual(await indicators(), ['Idle', 'Idle']);
  await report(right, 'blocked');
  await ev(`k.focusTerminalAddress(${JSON.stringify(right)}); true`);
  await wait('!!document.querySelector(".plug-pane.active .plug-agent-status.blocked")', 'remote blocked state');
  assert.deepEqual(await indicators(), ['Needs you', 'Needs you']);
  const background = await ev(`window.plug.action('pane.split',${JSON.stringify(backgroundTarget)})`);
  assert.match(background.terminal.address, /^remote-fixture\//);
  await wait(`k.getState().world.terminals.some(t=>t.address===${JSON.stringify(background.terminal.address)} && t.cwd)`, 'unfocused split cwd');
  const inherited = await ev(`k.getState().world.terminals.find(t=>t.address===${JSON.stringify(background.terminal.address)}).cwd`);
  assert.equal(inherited.replaceAll('\\','/').toLowerCase(), remoteRepo.replaceAll('\\','/').toLowerCase());
  assert.equal(await ev('ctx().address'), right);
  console.log('Verified sidebar, grouping, agent-row hover, live toast themes and remote completion focus:', run.runDir);
} finally {
  try { await host?.close(); }
  finally {
    try { if (core) stopIsolatedCore(run); }
    finally { if (remoteCore) stopIsolatedCore(remoteRun); }
  }
}
