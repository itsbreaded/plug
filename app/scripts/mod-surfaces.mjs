import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { appDir, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-mod-surfaces' });
run.env.PLUG_BACKGROUND_TEST = '1';
const sentinel = 'plug-fixture-credential-42cc';
let core, host;
const launch = () => launchApp(run, { packaged: process.argv[2] });

function install(id, source) {
  const folder = join(run.appHome, 'mods', id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(join(folder, 'mod.json'), JSON.stringify({ id }));
  fs.writeFileSync(join(folder, 'main.js'), source);
}

try {
  core = await startIsolatedCore(run);
  install('surface', `
    export default {
      start(ctx) { window.fixture = ctx },
      menus: [{ target: 'pane', title: 'Review pane', command: 'review' }],
      commands: {
        review: { title: 'Review pane', run(ctx) {
          window.reviewPlacement = ctx.placement;
          ctx.views.openOverlay('review');
        } },
        fault: { title: 'Fixture error', async run(ctx) {
          throw new Error('Synthetic error ' + await ctx.secrets.get('token'));
        } },
      },
      panels: {
        bottom: { slot: 'workspace.bottom', render: (ctx, p) => ctx.html\`<div id="bottom" data-address=\${p.address}>Fixture bottom panel</div>\` },
        files: { slot: 'workspace.tab', title: 'Fixture files', render: ctx => ctx.html\`<input id="plugin-tab-input" data-plug-pane-focus aria-label="File name" />\` },
        tool: { slot: 'workspace.right', items: () => [{ id:'left', title:'Tool A' }, { id:'right', title:'Tool B' }],
          render: (ctx, p) => ctx.html\`<input id="tool-input" data-item=\${p.itemId} data-plug-pane-focus aria-label="Tool item" />\` },
        review: { slot: 'workspace.overlay', title: 'Review pane', render: ctx => ctx.html\`<input id="plugin-overlay-input" className="plug-input" aria-label="Review note" placeholder="Review note"
          onKeyDown=\${event => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.currentTarget.value) {
              event.preventDefault();
              event.currentTarget.value = '';
            }
          }} />\` },
        decoration: { slot: 'terminal.decoration', render: (ctx, p) => ctx.html\`<span className="fixture-decoration" data-address=\${p.address} style=\${{position:'absolute',right:'20px',top:'12px'}}>Fixture marker</span>\` },
      },
    };
  `);
  install('surface-two', `
    export default {
      start(ctx) { window.fixtureTwo = ctx },
      panels: {
        bottom: { slot: 'workspace.bottom', render: ctx => ctx.html\`<div id="bottom-two">Second panel</div>\` },
      },
    };
  `);
  if (process.platform === 'win32') {
    const starter = join(appDir, 'packages', 'mod-template');
    const archive = join(run.workDir, 'starter.zip');
    const installed = join(run.appHome, 'mods', 'from-zip');
    fs.mkdirSync(installed, { recursive: true });
    execFileSync('tar.exe', ['-a', '-cf', archive, '-C', starter, 'mod.json', 'main.js', 'greeting.js'], { windowsHide: true });
    execFileSync('tar.exe', ['-xf', archive, '-C', installed], { windowsHide: true });
  }

  host = await launch();
  const evaluate = (expression) => host.cdp.evaluate(expression);
  const wait = (expression) => host.cdp.waitFor(expression, { label: expression, timeoutMs: 12_000 });
  await wait("!!(window.fixture && window.fixtureTwo && document.querySelector('#bottom-two'))");
  if (process.platform === 'win32') {
    await wait("document.body.textContent.includes('Hello from a Plug mod')");
    fs.writeFileSync(join(run.appHome, 'mods', 'from-zip', 'greeting.js'), "export const defaultGreeting = 'Reloaded from zip';");
    await wait("document.body.textContent.includes('Reloaded from zip')");
  }
  await evaluate("window.plug.action('space.new',{name:'Mod surfaces'})");
  await wait("!!document.querySelector('.fixture-decoration') && Object.values(window.__plug.terminalStates().surfaces).some(s=>s.attached)");
  const address = await evaluate('window.fixture.api.getActiveAddress()');
  const addr = JSON.stringify(address);
  const terminal = () => evaluate(`window.fixture.terminal.read(${addr})`);
  const original = (await terminal()).instanceId;
  assert.equal(await evaluate('window.fixture.terminal.read("unknown/t404").status'), 'unavailable');
  await evaluate(`window.fixture.api.bridge.sendInput(${addr}, new TextEncoder().encode('echo PLUG_MOD_CONTENT\\r'))`);
  await wait(`window.fixture.terminal.read(${addr}).rows?.some(row => row.text.includes('PLUG_MOD_CONTENT'))`);
  assert.equal((await evaluate(`window.fixture.terminal.selection(${addr})`)).owns, false);
  assert.equal((await evaluate(`window.fixture.terminal.read(${addr}, {area:'viewport'})`)).status, 'ready');
  await wait("[...document.querySelectorAll('.terminal-surface .term-row')].some(row => row.textContent.includes('PLUG_MOD_CONTENT'))");
  const selected = await evaluate(`(() => {
    const row = [...document.querySelectorAll('.terminal-surface .term-row')].find(row => row.textContent.includes('PLUG_MOD_CONTENT'));
    if (!row) return null;
    const range = document.createRange();
    range.selectNodeContents(row);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const result = window.fixture.terminal.selection(${addr});
    selection.removeAllRanges();
    return result;
  })()`);
  assert.equal(selected?.owns, true);
  assert.equal(selected?.available, true);
  assert.match(selected?.text ?? '', /PLUG_MOD_CONTENT/);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.fixture-decoration')).pointerEvents"), 'none');

  const filesTool = "document.querySelector('.plug-tools [title=\"Fixture files\"]')";
  await wait('!!' + filesTool);
  if (!await evaluate(filesTool + '.getClientRects().length')) {
    await evaluate("document.querySelector('.plug-tools [aria-label=\"More tools\"]').click()");
    await wait(filesTool + '.getClientRects().length > 0');
  }
  await evaluate(filesTool + '.click()');
  await wait("!!document.querySelector('#plugin-tab-input')");
  assert.equal((await terminal()).instanceId, original);
  const editorFocus = await evaluate(`(() => {
    const input = document.querySelector('#plugin-tab-input');
    input.focus();
    const event = new KeyboardEvent('keydown', {key:'x', bubbles:true, cancelable:true});
    input.dispatchEvent(event);
    return document.activeElement === input && !event.defaultPrevented;
  })()`);
  assert.equal(editorFocus, true);
  await evaluate("document.querySelector('.plug-tab-name').closest('[role=tab]').click()");
  await wait("!document.querySelector('#plugin-tab-input')");
  const pane = (operation, params) => evaluate(`(async () => {
    try { return await window.__plug.kernel.automation({method:'plugin.pane.${operation}', params:${JSON.stringify(params)}}, new AbortController().signal); }
    catch (error) { return { code: error.code, message: error.message }; }
  })()`);
  const workspace = (placement, contribution = 'tool', itemId) => pane('open', {owner:'surface', contribution, itemId, placement});
  const tab = await workspace('tab', 'files');
  assert.equal(tab.placement, 'tab', JSON.stringify(tab));
  assert.equal(await evaluate('document.activeElement.id'), 'plugin-tab-input');
  assert.equal((await workspace('tab', 'files')).paneId, tab.paneId);
  assert.equal((await workspace('right', 'files')).code, 'unavailable');
  assert.equal((await workspace('right')).code, 'unavailable');
  const tool = await workspace('right', 'tool', 'left');
  assert.equal(tool.placement, 'right', JSON.stringify(tool));
  assert.equal(await evaluate('document.activeElement.dataset.item'), 'left');
  assert.equal((await pane('close', {paneId:tab.paneId})).code, 'target_gone');
  await evaluate("document.activeElement.blur()");
  assert.equal((await pane('focus',{paneId:tool.paneId})).paneId, tool.paneId);
  assert.equal(await evaluate('document.activeElement.id'), 'tool-input');
  for (const width of [1280, 730]) {
    await host.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await wait(`Math.abs(window.innerWidth - ${width}) <= 1 && document.querySelector('#tool-input')?.getClientRects().length`);
    await host.cdp.screenshot(join(run.screensDir, `dock-${width}.png`));
    assert.equal((await pane('focus', {paneId:tool.paneId})).paneId, tool.paneId);
  }
  await host.cdp.send('Emulation.clearDeviceMetricsOverride');
  const zoomed = await workspace('zoomed', 'tool', 'left');
  assert.equal(zoomed.paneId, tool.paneId);
  assert.equal(await evaluate("!!document.querySelector('.plug-dock.expanded')"), true);
  const other = await workspace('right', 'tool', 'right');
  assert.notEqual(other.paneId, tool.paneId);
  assert.equal((await pane('close', {paneId:tool.paneId})).code, 'target_gone');
  assert.equal(await evaluate('document.activeElement.dataset.item'), 'right');
  assert.equal((await pane('close', {paneId:other.paneId})).paneId, other.paneId);
  assert.equal(await evaluate("!!document.querySelector('.plug-dock')"), false);
  assert.equal((await terminal()).instanceId, original);
  await evaluate("document.querySelector('.plug-pane-header').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:300,clientY:280}))");
  const review = "[...document.querySelectorAll('[role=menuitem]')].find(el => el.getClientRects().length && el.textContent.includes('Review pane'))";
  await wait('!!' + review);
  await evaluate(review + '.click()');
  await wait("!!document.querySelector('#plugin-overlay-input')");
  assert.equal(await evaluate('window.reviewPlacement.address'), address);
  for (const width of [1280, 940]) {
    await evaluate(`window.plugTest.setWindowSize(${width}, 720)`);
    await wait(`Math.abs(window.innerWidth - ${width}) <= 1`);
    await host.cdp.screenshot(join(run.screensDir, `overlay-${width}.png`));
  }
  // An editor can own Escape for its own UI. Only an unhandled key should
  // dismiss the plugin itself, and Escape during text composition belongs to the IME.
  await evaluate("window.note = document.querySelector('#plugin-overlay-input'); note.focus(); note.value = 'draft'; true");
  await evaluate("note.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true,isComposing:true}))");
  assert.ok(await evaluate("window.__plug.getState().overlay && document.activeElement === note && note.value === 'draft'"),
    'Escape during composition must leave the plugin open');
  await host.cdp.key('Escape', 'Escape', 27);
  assert.ok(await evaluate("window.__plug.getState().overlay && document.activeElement === note && note.value === ''"),
    'A handled Escape must stay inside the plugin');
  // An automatic popover can stay open without moving focus from its trigger.
  await evaluate(`window.hint = document.createElement('div');
    hint.popover = 'auto'; hint.textContent = 'Suggestions';
    note.after(hint); hint.showPopover(); true`);
  assert.ok(await evaluate("hint.matches(':popover-open') && document.activeElement === note"));
  await host.cdp.key('Escape', 'Escape', 27);
  await wait("!hint.matches(':popover-open')");
  assert.ok(await evaluate("window.__plug.getState().overlay && document.activeElement === note"),
    'Dismissing the suggestions must keep the editor open');
  await evaluate(`window.nested = document.createElement('dialog');
    nested.innerHTML = '<button autofocus>Back</button>';
    note.after(nested); nested.showModal(); true`);
  await wait("nested.contains(document.activeElement)");
  await host.cdp.key('Escape', 'Escape', 27);
  await wait("!nested.open");
  assert.ok(await evaluate("window.__plug.getState().overlay && document.activeElement === note"),
    'Dismissing a nested dialog must restore focus inside the plugin');
  await host.cdp.key('Escape', 'Escape', 27);
  await wait("!document.querySelector('#plugin-overlay-input')");
  assert.equal((await terminal()).instanceId, original);
  fs.writeFileSync(join(run.appHome, 'layouts', 'terminal-only.js'), `
    export default api => function TerminalOnly() {
      const address = api.useKernelState().view.activeSpace && api.getActiveAddress();
      return address ? api.h(api.TerminalPane, { address, active: true }) : null;
    }
  `);
  await wait("window.__plug.getState().mods.layouts.some(layout => layout.id === 'terminal-only')");
  assert.equal(await evaluate("window.fixture.views.openOverlay('review')"), true);
  await evaluate("window.__plug.setSettings({layout:'terminal-only'})");
  await wait("window.__plug.getState().layout.id === 'terminal-only' && !window.__plug.getState().layout.loading");
  assert.equal(await evaluate("window.fixture.views.openOverlay('review')"), false);
  assert.equal(await evaluate('window.__plug.getState().overlay'), null);
  await evaluate("window.__plug.setSettings({layout:'default'})");
  await wait("window.__plug.getState().layout.id === 'default' && !window.__plug.getState().layout.loading");
  assert.equal((await terminal()).instanceId, original);

  const childScript = "process.stdin.once('data',b=>{process.stdout.write(Buffer.alloc(600000,65));process.stderr.write('stderr');process.stdout.write(b);});";
  const echo = await evaluate(`(async () => {
    const child = await window.fixture.host.spawn(${JSON.stringify(process.execPath)}, ['-e', ${JSON.stringify(childScript)}]);
    const reading = (async () => {
      let stdout = 0, stderr = '';
      const decoder = new TextDecoder();
      for await (const chunk of child.output) {
        if (chunk.stream === 'stdout') stdout += chunk.bytes.length;
        else stderr += decoder.decode(chunk.bytes, {stream:true});
      }
      return {stdout, stderr: stderr + decoder.decode()};
    })();
    await child.write(new TextEncoder().encode('echo'));
    await child.end();
    return {...await reading, ...await child.completed};
  })()`);
  assert.deepEqual(echo, { stdout: 600004, stderr: 'stderr', code: 0, signal: null });
  const cancelled = await evaluate(`(async () => {
    const child = await window.fixture.host.spawn(${JSON.stringify(process.execPath)}, ['-e', 'setInterval(()=>{},1000)']);
    const pending = Promise.allSettled([child.output[Symbol.asyncIterator]().next(), child.completed]);
    await child.cancel();
    return (await pending).map(result => result.status === 'rejected' && result.reason.message);
  })()`);
  for (const message of cancelled) assert.match(message, /Plugin process cancelled/);
  assert.deepEqual(await evaluate("window.plug.creditStream('peer/t-retired', 31, 3)"), { ok: true });
  const childPid = await evaluate(`(async () => {
    const child = await window.fixture.host.spawn(${JSON.stringify(process.execPath)}, ['-e', 'console.log(process.pid); setInterval(()=>{},1000)']);
    window.child = child;
    const reader = child.output[Symbol.asyncIterator]();
    window.childReader = reader;
    return Number(new TextDecoder().decode((await reader.next()).value.bytes));
  })()`);
  assert.ok(Number.isSafeInteger(childPid) && childPid > 0);

  if (process.platform === 'win32') {
    await evaluate(`window.fixture.secrets.set('token',${JSON.stringify(sentinel)})`);
    await evaluate("window.fixtureTwo.secrets.set('token','second fixture')");
    assert.equal(await evaluate("window.fixture.secrets.get('token')"), sentinel);
    assert.equal(await evaluate("window.fixtureTwo.secrets.get('token')"), 'second fixture');
    await evaluate("window.__plug.dispatchAction('plugin:surface:fault')");
    await wait("window.__plug.getState().pluginErrors.surface?.includes('[redacted]')");
  }
  const version = await evaluate("window.__plug.getState().mods.plugins.find(p=>p.id==='surface-two').url");
  const reloaded = await evaluate("window.__plug.reloadPlugin('surface')");
  assert.equal(reloaded.status, 'ready', JSON.stringify(reloaded));
  assert.equal(await evaluate("window.__plug.getState().mods.plugins.find(p=>p.id==='surface-two').url"), version);
  for (let attempt = 0; attempt < 30; attempt++) {
    try { process.kill(childPid, 0); } catch (error) { if (error.code === 'ESRCH') break; throw error; }
    await sleep(50);
  }
  assert.throws(() => process.kill(childPid, 0), { code: 'ESRCH' });

  await host.close();
  assert.doesNotMatch(host.getOutput().err, /Error occurred in handler for 'plug:(plugin-process|terminal:credit)'/);
  if (process.platform === 'win32') {
    for (const file of fs.readdirSync(run.appHome, { recursive: true })) {
      if (!/^(logs|secrets-v1)[\\/]|^settings\.json$/.test(file)) continue;
      const filename = join(run.appHome, file);
      if (fs.statSync(filename).isFile()) assert.equal(fs.readFileSync(filename).includes(sentinel), false, file);
    }
    host = await launch();
    await wait("!!window.fixture");
    assert.equal(await evaluate("window.fixture.secrets.get('token')"), sentinel);
    await evaluate("window.fixture.secrets.delete('token')");
    assert.equal(await evaluate("window.fixture.secrets.has('token')"), false);
  }
  console.log('Plugin views, terminal reads, streaming, credentials, and targeted reload passed', run.screensDir);
} catch (error) {
  console.error(host?.getOutput().err.slice(-2000));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
