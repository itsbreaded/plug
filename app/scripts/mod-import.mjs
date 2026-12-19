import assert from 'node:assert/strict';
import { existsSync, cpSync, renameSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, basename } from 'node:path';
import { hcCommand, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';
const run = prepareRun({ prefix: 'plug-import' });
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.GIT_CEILING_DIRECTORIES = run.runDir;
const source = join(run.runDir, 'source'),
  folder = join(run.runDir, 'demo');
for (const area of ['mods', 'themes', 'layouts', 'frame', 'icons'])
  if (existsSync(resolve(process.argv[2], area)))
    cpSync(resolve(process.argv[2], area), join(source, area), {
      recursive: true,
      filter: (p) => !basename(p).startsWith('.'),
    });
mkdirSync(folder);
const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
git('init', '-q');
writeFileSync(join(folder, 'sample.txt'), 'before\n');
git('add', 'sample.txt');
git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'sample');
writeFileSync(join(folder, 'sample.txt'), 'after edit\n');
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['mod-compat'] }));
let app;
await startIsolatedCore(run);
try {
  app = await launchApp(run);
  console.log(run.screensDir);
  const { cdp } = app,
    ev = (code) => cdp.evaluate(code),
    wait = (code) => cdp.waitFor(code, { label: code, timeoutMs: 18000 });
  await ev(
    `window.api=__plug.kernel.getApi();window.q=s=>document.querySelector(s);window.plug.action('space.new',{name:'Import',folder:${JSON.stringify(folder)}})`,
  );
  await wait("!!__plug.kernel.plugins.get('mod-compat')");
  const settings = async (listed = false) => {
    await ev(
      `window.compat=__plug.kernel.plugins.get('mod-compat').ctx;compat.host.pickDirectory=async()=>${JSON.stringify(source)};api.openOverlay('settings:plugins')`,
    );
    await wait("!!q('[data-plugin-id=mod-compat] .plug-plugin-gear')");
    await ev("q('[data-plugin-id=mod-compat] .plug-plugin-gear').click()");
    await wait("!!q('[data-import] button')");
    if (listed) {
      await ev(
        `compat.setSetting('sources',[{directory:${JSON.stringify(join(source, 'mods'))},enabled:[]}])`,
      );
      await wait("!!q('[data-herdr-directory]')");
      await ev(
        "window.dir=q('[data-herdr-directory]');dir.selectedIndex=1;dir.dispatchEvent(new Event('change',{bubbles:true}))",
      );
    } else await ev("q('[data-import] button').click()");
    await wait("!!q('[data-herdr-item]')");
  };
  // A broken preview must return to the saved layout, with its terminal intact.
  await ev(`__plug.kernel.plugins.get('mod-compat').ctx.views.previewLayout(() => () => {
    throw Error('Preview recovery fixture');
  })`);
  await wait(
    "api.getState().toasts.some(t=>t.body==='Preview recovery fixture') && !!q('.plug-shell') && !api.getState().layoutPreview",
  );
  await settings();
  const before = await ev(
    '({layout:api.getState().settings.layout,theme:api.getState().themeId,address:api.getActiveContext().address})',
  );
  async function verifySheet(label) {
    const viewport = async (width) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(250);
    };
    await viewport(1280);
    const grip = "q('[data-region=sheet] > div > [role=separator]')";
    const dock = "q('[data-region=multiagent-git-panel]').offsetWidth";
    const pane = "getComputedStyle(q('[data-plug-pane-id]'))";
    assert.deepEqual(
      await ev(
        `[${pane}.borderTopLeftRadius,${pane}.borderBottomLeftRadius,${pane}.borderTopRightRadius,${pane}.borderColor===${pane}.backgroundColor]`,
      ),
      ['11px', '11px', '0px', true],
    );
    const { x, y } = await ev(
      `(()=>{const r=${grip}.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:r.top+100}})()`,
    );
    const mouse = (type, dx, buttons) =>
      cdp.send('Input.dispatchMouseEvent', { type, x: x + dx, y, buttons, button: 'left', clickCount: 1 });
    const width = await ev(dock);
    await mouse('mouseMoved', 0, 0);
    await mouse('mousePressed', 0, 1);
    await mouse('mouseMoved', 40, 1);
    await wait(dock + '===' + (width - 40));
    assert.equal(await ev(grip + '.previousElementSibling.offsetWidth'), 1);
    await mouse('mouseMoved', 160, 1);
    await mouse('mouseReleased', 160, 0);
    await wait(dock + '===440');
    await ev(grip + ".dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    await wait(dock + '===456');
    if (label === 'import') {
      await ev("api.dispatchAction('pane.split:down')");
      await wait("document.querySelectorAll('[data-plug-pane-id]').length===2");
      await wait(
        "Array.from(document.querySelectorAll('[data-plug-pane-id]')).some(p=>getComputedStyle(p).borderColor==='rgb(34, 211, 238)' && getComputedStyle(p).borderBottomLeftRadius==='11px')",
      );
    }
    for (const w of [1280, 680]) {
      await viewport(w);
      assert.ok(await ev("q('[data-plug-pane-id]').offsetWidth>=64"));
      await cdp.screenshot(join(run.screensDir, label + '-sheet' + w + '.png'));
    }
    await viewport(1280);
    assert.equal(await ev(dock), 456);
    await viewport(680);
    const compact = await ev(dock);
    await ev(grip + ".dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
    await wait(dock + '===' + (compact - 16));
  }
  const moveTo = (x, y) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  const clickPreview = (action) =>
    clickControl('[data-' + (action === 'toggle' ? 'preview-toggle' : action + '-preview') + ']');
  const clickTool = (id) => clickControl('[data-gpui=' + id + ']');
  async function clickControl(selector) {
    const target = "q('" + selector + "')";
    const { x, y } = await ev(`(()=>{
      const r=${target}.getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2};
    })()`);
    await moveTo(x, y);
    await sleep(80);
    assert.ok(
      await ev(`${target}?.contains(document.elementFromPoint(${x},${y}))`),
      selector + ' must stay clickable',
    );
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: 'left',
        buttons: type === 'mousePressed' ? 1 : 0,
        clickCount: 1,
      });
    }
  }
  // CDP dispatch bypasses Electron's native drag hit test. Check that geometry separately.
  const checkControlRegions = async () => {
    const result = await ev(`(()=>{
      const buttons=[...document.querySelectorAll('.plug-titlebar-controls button')];
      const tools=[...document.querySelectorAll(':is([data-region=tabs],[data-region=sidebar-top]) :is([aria-label],[title],[role=button])')];
      const drag=[...document.querySelectorAll('*')].filter(el=>
        getComputedStyle(el).getPropertyValue('-webkit-app-region')==='drag' && el.offsetWidth && el.offsetHeight);
      const overlaps=[];
      for(const button of [...buttons,...tools]){
        const b=button.getBoundingClientRect();
        if(buttons.includes(button) && !button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)))
          overlaps.push(button.title+' is covered');
        for(const el of drag){
          const r=el.getBoundingClientRect();
          if(r.left<b.right && r.right>b.left && r.top<b.bottom && r.bottom>b.top)
            overlaps.push((button.dataset.gpui||button.textContent||button.title)+' under '+(el.dataset.region||el.tagName));
        }
      }
      return {count:buttons.length,overlaps,drag:drag.length,open:!!q('[data-preview-actions]')};
    })()`);
    assert.deepEqual(result.overlaps, []);
    assert.equal(result.count, result.open ? 6 : 4);
    assert.equal(result.drag > 0, !result.open, 'Window dragging is suspended only while the menu is open');
  };
  const reveal = async () => {
    // Guest title bars mount asynchronously after the first pane.
    await wait(`Array.from(document.querySelectorAll('*')).some(el =>
      el.offsetWidth && el.offsetHeight && getComputedStyle(el).getPropertyValue('-webkit-app-region')==='drag')`);
    await checkControlRegions();
    assert.ok(
      await ev(`(()=>{
      const toggle=q('.plug-titlebar-controls [data-preview-toggle]').getBoundingClientRect();
      const min=q('.plug-titlebar-controls [aria-label=Minimize]').getBoundingClientRect();
      return toggle.right===min.left && toggle.top===min.top && toggle.width===min.width && toggle.height===min.height;
    })()`),
    );
    await clickPreview('toggle');
    await wait("!!q('[data-exit-preview]')");
    await checkControlRegions();
    await moveTo(50, 200);
    await sleep(450);
    assert.ok(await ev("!!q('[data-import-preview]')"));
  };
  for (const mode of ['disable', 'exit', 'import']) {
    await ev(
      "window.sel=q('[data-herdr-item]');sel.value='layout/multiagent-jira';sel.dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await wait("!!q('[data-preview]')");
    if (mode === 'exit') await cdp.screenshot(join(run.screensDir, 'layout-picker.png'));
    await ev("q('[data-preview]').click()");
    await wait(
      "!!q('[data-layout-preview]') && !!q('[data-gpui=panel-multiagent-git]') && !!q('[data-plug-pane-id]')",
    );
    await wait("api.getState().theme.accent==='#22d3ee'");
    await wait("!!q('[data-preview-toggle]') && !!q('[data-gpui=sheet-search]')");
    assert.equal(await ev("q('[data-region=sidebar-top]').getBoundingClientRect().top"), 0);
    if (mode === 'exit') {
      await clickTool('sheet-sidebar-toggle');
      await wait("q('[data-region=sidebar]').offsetWidth<160 && !!q('[data-gpui=panel-multiagent-git]')");
      await reveal();
      await clickPreview('toggle');
      await wait("!q('[data-preview-actions]')");
      await clickTool(
        (await ev("!!q('[data-gpui=restore-sidebar]')")) ? 'restore-sidebar' : 'sheet-sidebar-toggle',
      );
      await wait("q('[data-region=sidebar]').offsetWidth>=160");
      await reveal();
      await ev("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      await wait("!q('[data-preview-actions]')");
      assert.ok(await ev("document.activeElement===q('[data-preview-toggle]')"));
      await reveal();
      await ev("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
      await wait("!q('[data-preview-actions]')");
      await ev("q('[data-gpui=sheet-search]').click()");
      await wait("!!q('[role=combobox]')");
      await ev('api.openOverlay(null)');
    }
    assert.equal(await ev('api.getState().settings.layout'), before.layout);
    assert.equal(await ev('api.getActiveContext().address'), before.address);
    for (const file of [
      'layouts/imported-layout-multiagent-jira.js',
      'themes/imported-layout-multiagent-jira.json',
      'mods/imported-layout-multiagent-jira',
    ])
      assert.equal(existsSync(join(run.appHome, file)), false);
    await clickTool('panel-multiagent-git');
    await wait(
      "q('[data-region=multiagent-git-panel]')?.offsetWidth>0 && !!q('[data-gpui=workspace-source-control]')",
    );
    if (mode === 'exit') await verifySheet('preview');
    await clickTool('panel-multiagent-git');
    await wait("!q('[data-region=multiagent-git-panel]').offsetWidth");
    if (mode === 'disable') {
      await ev("api.toggleMod('plugin','mod-compat')");
      await wait(
        "!!q('.plug-shell')&&!api.getState().layoutPreview&&!__plug.kernel.plugins.has('mod-compat')",
      );
      await ev("api.toggleMod('plugin','mod-compat')");
      await wait("__plug.kernel.plugins.has('mod-compat')");
      await settings(true);
      continue;
    }
    if (mode === 'import') {
      await reveal();
      await clickPreview('import');
      await wait("q('[data-import-preview]')?.innerText==='Imported'");
    } else {
      for (const width of [1280, 680]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await sleep(320);
        await checkControlRegions();
        if (width === 1280) {
          await clickTool('panel-multiagent-git-modes');
          await wait("!!q('[data-gpui=git-modes-source]')");
          await clickTool('git-modes-source');
        } else {
          await clickTool('panel-multiagent-git');
        }
        await wait("q('[data-region=multiagent-git-panel]').offsetWidth>0");
        await clickTool('panel-multiagent-git');
        await wait("!q('[data-region=multiagent-git-panel]').offsetWidth");
        await clickTool('sessions-toggle');
        await wait("!!q('[data-region=tabs] [role=dialog] [data-gpui=close]')");
        await clickControl('[data-region=tabs] [role=dialog] [data-gpui=close]');
        await wait("!q('[data-region=tabs] [role=dialog]')");
        await clickTool('session-resume-toggle');
        await wait("!!q('[data-gpui=session-resume] [data-gpui=btn-close]')");
        await clickControl('[data-gpui=session-resume] [data-gpui=btn-close]');
        await wait("!q('[data-gpui=session-resume]')");
        await clickTool('jira-main-toggle');
        await wait("q('[data-region=jira-view]')?.offsetWidth>0");
        await clickTool('jira-main-toggle');
        await wait("!q('[data-region=jira-view]').offsetWidth");
        await cdp.screenshot(join(run.screensDir, 'preview' + width + '.png'));
        await reveal();
        await cdp.screenshot(join(run.screensDir, 'preview-open' + width + '.png'));
        await clickPreview('toggle');
        await wait("!q('[data-preview-actions]')");
      }
    }
    if (mode !== 'import') await reveal();
    await clickPreview('exit');
    await wait("!!q('.plug-shell')&&!q('[data-layout-preview]')");
    await wait('api.getState().themeId===' + JSON.stringify(before.theme));
    await settings();
  }
  // Layouts without a search row still need a visible way out.
  for (const name of ['terminals', 'win98', 'main']) {
    await ev(
      `window.sel=q('[data-herdr-item]');sel.value='layout/${name}';sel.dispatchEvent(new Event('change',{bubbles:true}))`,
    );
    await wait("!!q('[data-preview]')");
    await ev("q('[data-preview]').click()");
    await wait(
      "!!q('[data-layout-preview]') && !!q('[data-plug-pane-id]') && !!q('[data-compat] [data-gpui]')",
    );
    await reveal();
    if (name === 'win98') {
      assert.ok(await ev("q('[data-plug-pane-id]').getBoundingClientRect().top>=38"));
    }
    await cdp.screenshot(join(run.screensDir, name + '-controls.png'));
    await clickPreview('exit');
    await wait("!!q('.plug-shell')&&!q('[data-layout-preview]')");
    await settings();
  }
  for (const choice of [
    'theme/atom-one-dark',
    'plugin/files',
    'plugin/changes',
    'plugin/multiagent-git',
    'layout/terminals',
    'layout/main',
    'layout/win98',
  ]) {
    await ev(
      `window.sel=q('[data-herdr-item]');sel.value='${choice}';sel.dispatchEvent(new Event('change',{bubbles:true}))`,
    );
    await wait("!q('[data-import] button.primary').disabled");
    await ev("q('[data-import] button.primary').click()");
    await wait("!!q('[data-import] [role=status]')&&!q('[data-import] button.primary').disabled");
    const result = await ev("q('[data-import] [role=status]').innerText");
    console.log(choice, result.slice(0, 170));
    if (choice === 'plugin/multiagent-git')
      assert.ok(
        result.startsWith('Created Files & Git in your Plug profile. Enable Files & Git in Plugins.'),
      );
    else if (choice.startsWith('plugin/'))
      assert.ok(result.startsWith('Created ' + choice.slice(7) + ' in '));
    else assert.match(result, /Created imported-/);
  }
  await sleep(4500);
  const file = join(run.appHome, 'mods/imported-files/views/files/main.js');
  const original = readFileSync(file, 'utf8');
  assert.ok(!original.includes('from "herdr"'));
  writeFileSync(file, original.replace('file-${path}', 'edited-${path}'));
  await sleep(500);
  renameSync(source, source + '-offline');
  await ev("api.openOverlay(null);api.toggleMod('plugin','mod-compat')");
  await wait("!__plug.kernel.plugins.has('mod-compat')");

  const enable = async (name) => {
    await ev("api.toggleMod('plugin','imported-" + name + "')");
    await wait("__plug.kernel.plugins.has('imported-" + name + "')");
  };
  for (const name of ['files', 'changes', 'multiagent-git']) {
    await enable(name);
    await wait("!!q('.plug-tools .plug-btn')");
    await ev("q('.plug-tools .plug-btn').click()");
    console.log('Opening', name);
    await wait("!!q('[data-compat=" + name + "]')");
    if (name === 'multiagent-git') {
      const manifest = JSON.parse(
        readFileSync(join(run.appHome, 'mods/imported-multiagent-git/mod.json'), 'utf8'),
      );
      assert.equal(manifest.title, 'Files & Git');
      for (const width of [1280, 680]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await sleep(300);
        await ev("q('.plug-tools .plug-tab-add')?.click()");
        await wait("q('.plug-tools .plug-btn')?.offsetWidth>0");
        assert.equal(await ev("q('.plug-tools .plug-btn').textContent.trim()"), 'Files & Git');
        await cdp.screenshot(join(run.screensDir, 'git-title' + width + '.png'));
        await ev("q('.plug-tools :popover-open')?.hidePopover()");
      }
      await wait("!!q('[data-gpui=workspace-source-control]')");
      await ev("q('[data-gpui=workspace-source-control]').click()");
    }
    if (name === 'files') {
      await wait('!!q(\'[data-gpui="edited-sample.txt"]\')');
      await ev('q(\'[data-gpui="edited-sample.txt"]\').click()');
      await wait("q('[data-compat] textarea')?.value.includes('after edit')");
    } else await wait("q('[data-compat]')?.innerText.includes('sample.txt')");
    if (name === 'multiagent-git') {
      const other = join(run.runDir, 'other');
      mkdirSync(other);
      writeFileSync(join(other, 'other.txt'), 'other');
      await ev(`
        window.originPane = api.getActiveContext();
        window.gitHost = __plug.kernel.plugins.get('imported-multiagent-git').ctx.host;
        window.readOriginal = gitHost.readText;
        window.readCount = 0;
        gitHost.readText = async path => {
          const text = await readOriginal.call(gitHost, path);
          if (path.endsWith('sample.txt') && ++readCount === 1)
            await new Promise(resolve => window.finishRead = resolve);
          return text;
        };
        q('[data-gpui=workspace-explorer]').click()
      `);
      const sample = 'q(\'[data-gpui="explorer-sample.txt"]\')';
      await wait('!!' + sample);
      await ev(sample + '.click()');
      await wait('!!window.finishRead');
      await ev(`api.spaceNew({name:'Other',folder:${JSON.stringify(other)}})`);
      await wait('!!q(\'[data-gpui="explorer-other.txt"]\')');
      await ev('finishRead()');
      await sleep(400);
      assert.ok(!(await ev("!!q('[data-gpui=git-file-source]')")));
      await ev('api.selectSpace(originPane.spaceEntry.key)');
      const loaded = "q('[data-gpui=git-file-source]')?.value.includes('after edit')";
      await wait(loaded);
      assert.equal(await ev('readCount'), 1, 'Returning to a Space restarted the pending read');
      await ev("__plug.kernel.dispatchAction('pane.split:right')");
      await wait('api.getActiveContext().address !== originPane.address');
      await ev('window.splitPaneId = api.getActiveContext().pane.id');
      await sleep(600);
      await ev('api.focusPane(originPane.spaceEntry.key,originPane.tabEntry.tab.id,originPane.pane.id)');
      await wait('api.getActiveContext().address === originPane.address && ' + loaded);
      await sleep(500);
      assert.equal(await ev('readCount'), 1, 'Changing pane discarded the cached file');
      await ev('gitHost.readText = readOriginal; void 0');
      await ev(`window.plug.action('pane.close',{
        machine:originPane.machine,spaceId:originPane.spaceEntry.space.id,
        tabId:originPane.tabEntry.tab.id,paneId:splitPaneId
      })`);
      await wait("document.querySelectorAll('[data-plug-pane-id]').length===1");
      console.log('Files & Git retained the pending read and cached editor');
    }
    console.log('Opened', name);
    await ev("api.toggleMod('plugin','imported-" + name + "')");
    await wait("!q('[data-compat]')");
  }

  for (const name of ['terminals', 'main', 'win98', 'multiagent-jira']) {
    await ev("api.setSettings({layout:'imported-layout-" + name + "'})");
    await wait("!!q('[data-enable-views]')");
    await ev("q('[data-enable-views]').click()");
    await wait("!!q('[data-region] [data-compat] [data-gpui]')&&!!q('[data-plug-pane-id]')");
    await sleep(650);
    if (name === 'main' || name === 'multiagent-jira') {
      const main = name === 'main';
      const button = main ? 'panel-files' : 'panel-multiagent-git';
      const region = main ? 'files' : 'multiagent-git-panel';
      const click = () => ev("q('[data-gpui=" + button + "]').click()");
      await click();
      await wait("q('[data-region=" + region + "]')?.offsetWidth>0");
      if (!main) await verifySheet('import');
      await click();
      await wait("!q('[data-region=" + region + "]')?.offsetWidth");
      if (!main) {
        await wait("api.getState().themeId==='imported-layout-multiagent-jira'");
        await ev("q('[data-gpui=sheet-search]').click()");
        await wait("!!q('[role=combobox]')");
        await ev(
          `(()=>{const el=q('[role=combobox]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'cyberpunk');el.dispatchEvent(new Event('input',{bubbles:true}))})()`,
        );
        await wait("q('#commands [role=option]')?.textContent.toLowerCase().includes('cyberpunk')");
        await cdp.screenshot(join(run.screensDir, 'palette.png'));
        await ev(
          "q('[role=combobox]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))",
        );
        await wait("api.getState().themeId==='cyberpunk' && !!q('[data-import-theme]') && !q('#commands')");
        await ev("q('[data-import-theme]').click()");
        await wait("api.getState().themeId==='imported-layout-multiagent-jira'&& !q('[data-import-theme]')");
        await ev("q('[data-gpui=session-resume-toggle]').click()");
        await wait("!!q('[data-gpui=session-resume]')");
        await wait("q('[data-gpui=session-resume]')?.innerText.includes('Scan complete.')");
        await ev("q('[data-gpui=btn-rescan]').click()");
        await wait("q('[data-gpui=session-resume]')?.innerText.includes('Scan complete.')");
        assert.ok(
          await ev(
            "q('[data-gpui=session-resume]').textContent.includes('imported-layout-multiagent-jira/assets/mods/multiagent-session-resume/kit')",
          ),
        );
        await cdp.screenshot(join(run.screensDir, 'resume.png'));
        await ev("q('[data-gpui=session-resume] [data-gpui=btn-close]').click()");
        await wait("!q('[data-gpui=session-resume]')");
        await ev("q('[data-gpui=jira-main-toggle]').click()");
        await wait("q('[data-region=jira-view]')?.offsetWidth>0");
        await ev("q('[data-gpui=jira-main-toggle]').click()");
        await wait("q('[data-region=workspace-view]')?.offsetWidth>0");
        const command = 'multiagent-tabs.open-explorer';
        assert.ok(await ev(`__plug.kernel.getPluginPalette().some(x=>x.command==='${command}')`));
        await ev(`__plug.kernel.runPluginCommand('${command}',{},'imported-layout-multiagent-jira')`);
        await wait(
          "q('[data-region=multiagent-git-panel]').offsetWidth>0 && !!q('[data-gpui=workspace-explorer]')",
        );
        await click();
        await wait("!q('[data-region=multiagent-git-panel]').offsetWidth");
      }
    }
    console.log(
      name,
      await ev("Array.from(document.querySelectorAll('[data-compat]'),el=>el.dataset.compat)"),
    );
    assert.deepEqual(await ev("Array.from(document.querySelectorAll('[role=alert]'),e=>e.innerText)"), []);
    for (const width of [1280, 680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(300);
      await cdp.screenshot(join(run.screensDir, name + width + '.png'));
    }
    if (name === 'multiagent-jira') {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await ev("q('[data-gpui=tab-new]').click()");
      await wait(
        "!!q('[data-gpui=new-menu]') && !q('[data-gpui=new-menu]').innerText.includes('Checking installed')",
      );
      assert.ok(!(await ev("q('[data-gpui=new-menu]').innerText.includes('Could not check')")));
      await ev(
        "q('[data-gpui=new-menu]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
      );
      await wait("!q('[data-gpui=new-menu]')");
      const probe = join(run.runDir, 'agent.cjs');
      writeFileSync(
        probe,
        String.raw`process.stdout.write('\x1b]7501;state=working:app=codex\x07');console.log('Helper is ready');setInterval(()=>{},1000)`,
      );
      const args = {
        spaceId: await ev('api.getActiveContext().spaceEntry.space.id'),
        argv: [process.execPath, probe],
      };
      const { terminal } = await ev(`window.plug.action('tab.new',${JSON.stringify(args)})`);
      const tabs = '[data-compat=multiagent-tabs] [data-gpui^="tab-slot-"] > [data-gpui^="tab-"]';
      await wait(
        `Array.from(document.querySelectorAll('${tabs}')).filter(el=>el.dataset.gpui.includes('::')).length===2`,
      );
      await ev(`(()=>{
        const [a,b]=Array.from(document.querySelectorAll('${tabs}')).filter(el=>el.dataset.gpui.includes('::'));
        a.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
        b.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
      })()`);
      await wait('api.getActiveContext().tabEntry.index===1');
      console.log('Agent discovery and tab drag passed');
      const child = hcCommand(
        ['run', '--bg', '--no-notify', '--parent', terminal.address, '--', process.execPath, probe],
        run.env,
      );
      assert.equal(child.status, 0, child.stderr);
      const address = JSON.parse(child.stdout).address;
      const row = `q('[data-gpui="helper-${terminal.address}-${address}"]')`;
      await wait('!!' + row + " || !!q('[data-gpui=helper-fold-" + terminal.address + "]')");
      await ev(`if (!${row}) q('[data-gpui=helper-fold-${terminal.address}]').click();true`);
      await wait('!!' + row);
      await ev(row + '.click()');
      await wait("!!q('dialog [data-plug-transient]')");
      for (const width of [1280, 680]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await sleep(300);
        await cdp.screenshot(join(run.screensDir, 'helper' + width + '.png'));
      }
      await ev("q('dialog header button:last-child').click()");
      await wait("!q('dialog [data-plug-transient]')");
      await ev(row + '.click()');
      await wait("!!q('dialog [data-plug-transient]')");
      await ev("q('dialog header button').click()");
      await wait(`api.getActiveAddress()==='${address}' && !q('dialog [data-plug-transient]')`);
      console.log('Imported commands, helper preview and placement passed');
    }
    await ev("api.setSettings({layout:'default'})");
    await wait("!q('[data-region]')");
  }
  await ev("api.setSettings({theme:'imported-atom-one-dark'})");
  await wait("api.getState().theme.background==='#21252b'");
} catch (error) {
  console.error(
    await app?.cdp.evaluate(
      "({resume:q('[data-gpui=session-resume]')?.innerText.slice(0,340),text:document.body.innerText.replace(/ +/g,' ').slice(-650),errors:__plug.kernel.getState().pluginErrors})",
    ),
  );
  throw error;
} finally {
  await app?.close();
  await stopIsolatedCore(run);
}
