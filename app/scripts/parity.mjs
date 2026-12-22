// Shared-app-name parity against an isolated herdr-app desktop instance connected to
// the same isolated herdr-core endpoint. Never touches the owner's default core or home.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  appDir,
  prepareRun,
  resultsDir,
  startIsolatedCore,
  stopIsolatedCore,
  launchApp,
  sleep,
  writeReport,
  hcCommand,
} from './lib-run.mjs';

function findHerdrApp() {
  const candidates = [
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'herdr-app', 'herdr-app.exe') : '',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return 'herdr-app';
}

function hashFile(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

function hashTree(root) {
  const out = {};
  function walk(dir) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'frame' || entry.name === 'data' || entry.name === '.git') continue;
        walk(full);
      } else if (/\.(json|js|toml|yml|yaml)$/i.test(entry.name)) {
        out[full.slice(root.length + 1)] = hashFile(full);
      }
    }
  }
  walk(root);
  return out;
}

function diffTrees(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => a[k] !== b[k]).sort();
}

export async function runParity() {
  const run = prepareRun({ prefix: 'plug-parity' });
  const herdrExe = findHerdrApp();
  const herdrHome = join(run.runDir, 'herdr-app-home');
  fs.mkdirSync(herdrHome, { recursive: true });
  fs.writeFileSync(join(herdrHome, 'settings.json'), JSON.stringify({ zoom: 1 }));
  const herdrEnv = { ...run.env, HERDR_APP_HOME: herdrHome };
  const report = { kind: 'parity', runId: run.runId, checks: {}, steps: {}, herdrHome };
  let iso = null;
  let host = null;
  let herdr = null;
  const herdrLog = join(run.runDir, 'herdr-app-window.log');

  const herdrCli = (args, timeout = 20000) =>
    spawnSync(herdrExe, args, { env: herdrEnv, cwd: run.runDir, encoding: 'utf8', timeout, windowsHide: true });
  const herdrLs = () => {
    const res = herdrCli(['ls']);
    if (res.status !== 0) throw new Error(`herdr-app ls failed: ${res.stderr || res.stdout}`);
    return JSON.parse(res.stdout);
  };
  const herdrDo = (command, opts = {}) => {
    const args = ['do', command];
    for (const [k, v] of Object.entries(opts)) {
      if (typeof v === 'boolean') {
        args.push(`--${k}`, v ? 'true' : 'false');
      } else if (Array.isArray(v) || (v && typeof v === 'object')) {
        args.push(`--${k}`, JSON.stringify(v));
      } else {
        args.push(`--${k}`, String(v));
      }
    }
    const res = herdrCli(args, 25000);
    return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
  };

  try {
    iso = await startIsolatedCore(run);
    host = await launchApp(run, { testMode: true });
    const cdp = host.cdp;
    report.isolation = {
      coreId: iso.manifest.coreId,
      socketPath: iso.manifest.socketPath,
      appHome: iso.manifest.appHome,
      herdrHome,
    };

    // Create Plug space via the app's action path (same as UI New space).
    const plugSpace = await cdp.evaluate(`window.plug.action('space.new', { name: 'PlugParity', folder: ${JSON.stringify(run.workDir)} })`);
    report.steps.plugCreate = { spaceId: plugSpace?.spaceId, terminal: plugSpace?.terminal?.address };
    await cdp.waitFor(`Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, { timeoutMs: 15000 });

    // Launch isolated herdr-app desktop instance bound to the isolated core env + home.
    const logStream = fs.createWriteStream(herdrLog);
    herdr = spawn(herdrExe, [], { env: herdrEnv, cwd: run.runDir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    herdr.stdout.on('data', (d) => logStream.write(d));
    herdr.stderr.on('data', (d) => logStream.write(d));
    await sleep(2500);
    let readyDeadline = Date.now() + 20000;
    let herdrStatus = null;
    while (Date.now() < readyDeadline) {
      const res = herdrCli(['status']);
      if (res.status === 0) {
        try {
          herdrStatus = JSON.parse(res.stdout);
          break;
        } catch {}
      }
      await sleep(400);
    }
    if (!herdrStatus) throw new Error('isolated herdr-app window did not become ready: ' + fs.readFileSync(herdrLog, 'utf8').slice(-1000));
    report.steps.herdrStartup = { zoom: herdrStatus.zoom, layout: herdrStatus.layout, errors: herdrStatus.errors };

    const ls1 = herdrLs();
    const plugParityInHerdr = ls1.spaces.find((s) => s.name === 'PlugParity');
    report.steps.herdrSeesPlug = plugParityInHerdr
      ? {
          id: plugParityInHerdr.id,
          tabs: plugParityInHerdr.tabs.map((t) => ({ id: t.id, terminals: t.terminals.map((x) => x.terminal) })),
        }
      : null;
    report.checks.herdrAppShowsPlugTerminal =
      !!plugParityInHerdr && plugParityInHerdr.tabs.some((t) => t.terminals.some((x) => x.terminal === 't1'));

    // Verify the random binding before driving the disposable desktop window.
    const binding = plugParityInHerdr?.tabs.find(t => t.id === plugSpace.tabId)?.terminals
      .find(p => p.pane === plugSpace.paneId && p.terminal === plugSpace.terminal.address);
    assert.ok(binding, 'desktop must see our isolated Pane');
    const paneTitle = "document.querySelector('.plug-pane-title')?.textContent";
    const active = 'window.__plug.kernel.getActiveContext().pane';
    const desktopAction = (command, args) => {
      const result = herdrCli(['do', command, JSON.stringify(args)]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).ok, true, result.stdout);
    };
    const desktopRename = name => desktopAction('pane.rename', { pane: binding.pane, name });
    desktopRename('Desktop name');
    await cdp.waitFor(paneTitle + " === 'Desktop name'", { label: 'desktop rename in Plug' });
    const before = await cdp.evaluate('window.__plug.terminalStates().surfaces.t1.instanceId');
    assert.ok(before);
    for (const width of [1280, 940]) {
      await cdp.evaluate(`window.plugTest.setWindowSize(${width},720)`);
      await cdp.waitFor(`Math.abs(window.innerWidth - ${width}) <= 1`);
      await cdp.evaluate(`document.querySelector('.plug-pane-header').dispatchEvent(
        new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:380,clientY:88}))`);
      await cdp.waitFor("!!document.querySelector('[data-menu-key=rename]')");
      await cdp.screenshot(join(run.screensDir, 'rename-' + width + '.png'));
      await cdp.evaluate("document.querySelector('[data-menu-key=rename]').click()");
      await cdp.waitFor("!!document.querySelector('.plug-modal .plug-input')");
      const name = 'Plug name ' + width;
      const prior = await cdp.evaluate(`(() => {
        const input = document.querySelector('.plug-modal .plug-input');
        const previous = input.value;
        input.value = ${JSON.stringify(name)};
        input.dispatchEvent(new Event('input',{bubbles:true}));
        return previous;
      })()`);
      assert.equal(prior, width === 1280 ? 'Desktop name' : 'Plug name 1280');
      await cdp.evaluate("document.querySelector('.plug-modal-foot .primary').click()");
      await cdp.waitFor(paneTitle + ' === ' + JSON.stringify(name), { label: 'Plug rename' });
      assert.equal(await cdp.evaluate(active + '.title'), name);
    }
    // Desktop ls returns the program name in 0.1.21. Verify that desktop
    // can clear the title written by Plug using the exact same binding.
    // Desktop polls shared documents. Let its view catch up before the
    // next mutation, otherwise it may attempt to clear an older version.
    await sleep(2000);
    report.steps.beforeClear = herdrLs().spaces.find(s => s.id === plugSpace.spaceId)?.tabs[0].terminals[0];
    desktopRename('');
    await cdp.waitFor(`!${active}.title && !${paneTitle}.startsWith('Plug name')`, { label: 'desktop name clear' });
    assert.equal(await cdp.evaluate(active + '.content.terminal'), binding.terminal);
    assert.equal(await cdp.evaluate('window.__plug.terminalStates().surfaces.t1.instanceId'), before);
    await cdp.evaluate('window.plugTest.setWindowSize(1280,720)');
    report.checks.sharedPaneTitle = true;

    const shot1 = herdrCli(['shot', join(run.runDir, 'parity-herdr-plugspace.png')]);
    report.steps.herdrShot = { status: shot1.status, file: join(run.runDir, 'parity-herdr-plugspace.png'), exists: fs.existsSync(join(run.runDir, 'parity-herdr-plugspace.png')) };
    fs.copyFileSync(join(run.runDir, 'parity-herdr-plugspace.png'), join(resultsDir, 'parity-herdr-plugspace.png'));
    await cdp.screenshot(join(run.runDir, 'parity-plug.png'));
    fs.copyFileSync(join(run.runDir, 'parity-plug.png'), join(resultsDir, 'parity-plug.png'));

    // Create a space + terminal in herdr-app; Plug should discover it through the shared source.
    const plugFilesBeforeHerdrCreate = hashTree(run.appHome);
    const herdrHomeSettingsBefore = hashFile(join(herdrHome, 'settings.json'));
    const doNew = herdrDo('space.new', { name: 'HerdrParity', folder: run.workDir });
    report.steps.herdrCreate = { status: doNew.status, stdout: doNew.stdout.slice(0, 600), stderr: doNew.stderr.slice(0, 400) };
    await cdp.waitFor(
      `window.__plug.getState().world.docs.some(d => d.spaces.some(s => s.name === 'HerdrParity')) && window.__plug.getState().world.terminals.some(t => t.state === 'live' && t.id !== 't1')`,
      { timeoutMs: 12000, label: 'Plug sees herdr-app space and terminal' },
    );
    const worldAfterHerdr = await cdp.evaluate(`(() => { const w = window.__plug.getState().world; const docs = w.docs.map(d => ({ machine: d.machine, spaces: d.spaces.map(s => ({ id: s.id, name: s.name, tabs: s.tabs.map(t => ({ id: t.id, panes: t.root.children?.map(p => p.content?.terminal || p.children?.map(x => x.content?.terminal)).flat() || [] })) })) })); return { docs, terminals: w.terminals.map(t => ({ address: t.address, id: t.id, state: t.state })) }; })()`);
    report.steps.plugSeesHerdr = worldAfterHerdr;
    const herdrCreatedAddress = worldAfterHerdr.terminals.find((t) => t.id !== 't1')?.address || null;
    report.checks.plugShowsHerdrTerminal =
      worldAfterHerdr.docs.some((d) => d.spaces.some((s) => s.name === 'HerdrParity')) && !!herdrCreatedAddress;

    // Measure before Plug focuses the new terminal and saves its own view.
    // herdr-app actions must not modify Plug's local app home files.
    const plugFilesAfterHerdrCreate = hashTree(run.appHome);
    const plugLocalChangedByHerdr = diffTrees(plugFilesBeforeHerdrCreate, plugFilesAfterHerdrCreate);
    report.steps.plugLocalFilesChangedByHerdr = plugLocalChangedByHerdr;
    // Plug only writes via IPC on its own actions; ignore electron cache/data files and allow view/ no change here.
    const relevantPlugChanges = plugLocalChangedByHerdr.filter((f) => !f.startsWith('electron') && !f.startsWith('data'));
    report.checks.neitherAppTouchesOtherLocalFiles = relevantPlugChanges.length === 0 && hashFile(join(herdrHome, 'settings.json')) === herdrHomeSettingsBefore;

    // Compare both live clients, including the pane-to-terminal bindings, after each move.
    const plugAction = (method, args) => cdp.evaluate(`window.plug.action(${JSON.stringify(method)}, ${JSON.stringify(args)})`);
    const other = herdrLs().spaces.find(s => s.name === 'HerdrParity');
    assert.ok(other && other.tabs.length === 1);
    const extra = await plugAction('tab.new', { spaceId: plugSpace.spaceId, folder: run.workDir });
    const first = { id: plugSpace.tabId, pane: binding.pane, terminal: binding.terminal };
    const peer = { id: other.id, tabs: [{ id: other.tabs[0].id, pane: other.tabs[0].terminals[0].pane, terminal: herdrCreatedAddress }] };
    const second = { id: extra.tabId, pane: extra.paneId, terminal: extra.terminal.address };
    const original = { id: plugSpace.spaceId, tabs: [first, second] };
    const plugOrder = `window.__plug.getState().world.docs.find(d => d.machine === null).spaces.map(s => ({
      id: s.id, tabs: s.tabs.map(t => {
        const leaves = n => n.type === 'block' ? [n] : n.children.flatMap(leaves);
        const nodes = leaves(t.root);
        if (nodes.length !== 1) return null;
        return { id: t.id, pane: nodes[0].id, terminal: nodes[0].content.terminal };
      })
    }))`;
    const checkOrder = async (label, expected) => {
      await cdp.waitFor(`JSON.stringify(${plugOrder}) === JSON.stringify(${JSON.stringify(expected)})`, { label });
      assert.equal(await cdp.evaluate(active + '.id'), binding.pane, label + ' changed Plug focus');
      const deadline = Date.now() + 10000;
      for (;;) {
        const actual = herdrLs().spaces.map(s => ({ id: s.id, tabs: s.tabs.map(t => {
          assert.equal(t.terminals.length, 1);
          return { id: t.id, pane: t.terminals[0].pane, terminal: t.terminals[0].terminal };
        }) }));
        if (JSON.stringify(actual) === JSON.stringify(expected)) return;
        if (Date.now() >= deadline) assert.deepEqual(actual, expected, label);
        await sleep(120);
      }
    };
    await checkOrder('initial order', [original, peer]);
    assert.equal((await plugAction('space.move', { spaceId: peer.id, targetId: original.id, position: 'before' })).moved, true);
    await checkOrder('Plug Space move', [peer, original]);
    desktopAction('space.move', { id: peer.id, index: 2 });
    await checkOrder('desktop Space move', [original, peer]);
    report.checks.sharedSpaceOrder = true;
    assert.equal((await plugAction('tab.move', { spaceId: original.id, tabId: second.id, targetId: first.id, position: 'before' })).moved, true);
    await checkOrder('Plug Tab move', [{ id: original.id, tabs: [second, first] }, peer]);
    desktopAction('tab.move', { id: second.id, index: 2 });
    await checkOrder('desktop Tab move', [original, peer]);
    report.checks.sharedTabOrder = true;

    const cli = (...args) => {
      const result = spawnSync(process.execPath, [join(appDir, 'out/main/automation-cli.js'), '--app-home', run.appHome, '--json', ...args],
        { env: run.env, cwd: run.runDir, encoding: 'utf8', timeout: 15000, windowsHide: true });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      return JSON.parse(result.stdout).result;
    };
    const identity = () => {
      const { pid, created_ms, cwd } = JSON.parse(hcCommand(['get', second.terminal], run.env).stdout);
      assert.ok(pid && created_ms && cwd);
      return { pid, created_ms, cwd };
    };
    const running = identity();
    const transfer = async (...args) => {
      const moved = cli('pane', 'transfer', '--pane', second.pane, ...args);
      assert.equal(moved.terminal, second.terminal);
      assert.equal(moved.paneId, second.pane);
      const deadline = Date.now() + 10000;
      for (;;) {
        const placements = herdrLs().spaces.flatMap(s => s.tabs.flatMap(t => t.terminals
          .filter(p => p.terminal === second.terminal || p.pane === second.pane)
          .map(p => ({ spaceId: s.id, tabId: t.id, paneId: p.pane, terminal: p.terminal }))));
        const expected = [{ spaceId: moved.spaceId, tabId: moved.tabId, paneId: second.pane, terminal: second.terminal }];
        if (JSON.stringify(placements) === JSON.stringify(expected)) break;
        if (Date.now() >= deadline) assert.deepEqual(placements, expected);
        await sleep(150);
      }
      const current = cli('pane', 'get', '--pane', second.pane);
      assert.equal(current.tabId, moved.tabId);
      assert.equal(current.spaceId, moved.spaceId);
      assert.equal(current.terminal, second.terminal);
      assert.deepEqual(identity(), running);
      assert.equal(await cdp.evaluate(active + '.id'), binding.pane);
      return moved;
    };
    const across = await transfer('--destination', 'new_tab', '--target-space-id', peer.id, '--tab-name', 'Across');
    assert.equal(across.removedTabId, second.id);
    assert.equal(across.spaceId, peer.id);
    const separate = await transfer('--destination', 'new_space', '--space-name', 'Temporary');
    assert.equal(separate.removedTabId, across.tabId);
    const split = await transfer('--destination', 'tab', '--target-tab-id', first.id, '--direction', 'right', '--ratio', '0.6');
    assert.equal(split.removedSpaceId, separate.spaceId);
    assert.equal(split.tabId, first.id);
    const back = await transfer('--destination', 'new_tab');
    assert.equal(back.removedTabId, null);
    await checkOrder('after transfers', [{ id: original.id, tabs: [first, { ...second, id: back.tabId }] }, peer]);
    report.checks.sharedPaneTransfer = true;


    // Focus the herdr-created terminal in Plug and verify it attaches/initializes.
    if (herdrCreatedAddress) {
      await cdp.evaluate(`window.__plug.focusTerminalAddress(${JSON.stringify(herdrCreatedAddress)})`);
      await cdp.waitFor(`(() => { const s = window.__plug.terminalStates().surfaces[${JSON.stringify(herdrCreatedAddress)}]; return !!s && s.initialized && s.attached; })()`, { timeoutMs: 15000, label: 'Plug attaches herdr terminal' });
      report.steps.plugAttachesHerdrTerminal = await cdp.evaluate(`(() => { const s = window.__plug.terminalStates().surfaces[${JSON.stringify(herdrCreatedAddress)}]; return { initialized: s.initialized, attached: s.attached, text: s.state.joinedText.slice(0, 160) }; })()`);
      report.checks.plugAttachesHerdrTerminal = true;
    }
    await cdp.screenshot(join(run.runDir, 'parity-plug-herdrspace.png'));
    fs.copyFileSync(join(run.runDir, 'parity-plug-herdrspace.png'), join(resultsDir, 'parity-plug-herdrspace.png'));

    // Plug local move: split then local pane swap, splitter weight and zoom; shared doc + herdr-app view must not mirror.
    await cdp.evaluate(`window.__plug.kernel.focusPane(...(() => { const a = window.__plug.kernel.getActiveContext(); return [a.spaceEntry.key, a.tabEntry.tab.id, a.pane.id]; })())`).catch(() => {});
    // Select PlugParity (select by space name via state + selectSpace).
    await cdp.evaluate(`(() => { const s = window.__plug.getState(); for (const d of s.world.docs) for (const sp of d.spaces) if (sp.name === 'PlugParity') { const key = d.machine ? d.machine + '/' + sp.id : sp.id; window.__plug.kernel.selectSpace(key); return true; } return false; })()`);
    await sleep(300);
    const splitRes = await cdp.evaluate(`window.__plug.dispatchAction('pane.split:right').then(() => true)`);
    await cdp.waitFor(`window.__plug.getState().world.terminals.filter(t => t.state === 'live').length >= 3`, { timeoutMs: 12000, label: 'Plug split terminal created' });
    await sleep(1200);
    const lsBeforeLocalMove = herdrLs();
    const docBeforeLocalMove = hcCommand(['doc', 'get', 'herdr-app'], run.env);
    const herdrHomeBeforeLocalMove = hashTree(herdrHome);
    const plugViewBeforeLocalMove = hashFile(join(run.appHome, 'view.json'));
    // Local-only moves: pane swap, zoom toggle, splitter weight change (all view.json local).
    await cdp.evaluate(`window.__plug.dispatchAction('pane.swap:left')`);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.zoom')`);
    await sleep(250);
    await cdp.evaluate(`window.__plug.dispatchAction('pane.zoom')`);
    await cdp.evaluate(`(() => { const v = window.__plug.getState().view; const s = window.__plug.getState(); const a = window.__plug.kernel.getActiveContext(); const node = a.tabEntry.tab.root; if (node && node.children && node.children[0]) window.__plug.kernel.setWeight(a.tabEntry.tabKey, node.children[0].id, 1.7); return true; })()`);
    await sleep(900);
    const lsAfterLocalMove = herdrLs();
    const docAfterLocalMove = hcCommand(['doc', 'get', 'herdr-app'], run.env);
    const herdrHomeAfterLocalMove = hashTree(herdrHome);
    const plugViewAfterLocalMove = hashFile(join(run.appHome, 'view.json'));
    const structureOf = (ls) => JSON.stringify(ls.spaces.map((s) => ({ id: s.id, tabs: s.tabs.map((t) => ({ id: t.id, terminals: t.terminals.map((x) => ({ terminal: x.terminal, pane: x.pane })) })) })));
    report.steps.localMove = {
      herdrStructureUnchanged: structureOf(lsBeforeLocalMove) === structureOf(lsAfterLocalMove),
      docGetOutputSame: (docBeforeLocalMove.stdout || '').trim() === (docAfterLocalMove.stdout || '').trim(),
      herdrLocalFilesChanged: diffTrees(herdrHomeBeforeLocalMove, herdrHomeAfterLocalMove),
      plugViewChanged: plugViewBeforeLocalMove !== plugViewAfterLocalMove,
    };
    report.checks.plugPaneMoveDoesNotMirrorToHerdrApp =
      report.steps.localMove.herdrStructureUnchanged &&
      report.steps.localMove.docGetOutputSame &&
      report.steps.localMove.herdrLocalFilesChanged.length === 0;
    report.checks.plugLocalViewPersistsMoves = report.steps.localMove.plugViewChanged;

    // Close the desktop-created Space and verify its terminal disappears from Plug.
    const herdrParitySpace = herdrLs().spaces.find((s) => s.name === 'HerdrParity');
    if (herdrParitySpace) {
      const closeHerdr = herdrDo('space.close', { id: herdrParitySpace.id, confirmed: true });
      report.steps.herdrClose = { status: closeHerdr.status, stdout: closeHerdr.stdout.slice(0, 400), stderr: closeHerdr.stderr.slice(0, 400) };
      await cdp.waitFor(`!window.__plug.getState().world.docs.some(d => d.spaces.some(s => s.name === 'HerdrParity'))`, { timeoutMs: 12000, label: 'Plug removes herdr-closed space' });
      const remaining = await cdp.evaluate(`(() => { const w = window.__plug.getState().world; return { spaces: w.docs.flatMap(d => d.spaces.map(s => s.name)), terminals: w.terminals.map(t => t.address), surfaceDisposed: !window.__plug.terminalStates().surfaces[${JSON.stringify(herdrCreatedAddress)}] }; })()`);
      report.steps.closedFromHerdr = remaining;
      report.checks.closeInHerdrPropagatesToPlug =
        !remaining.spaces.includes('HerdrParity') &&
        !remaining.terminals.includes(herdrCreatedAddress) &&
        remaining.surfaceDisposed;
    } else {
      report.checks.closeInHerdrPropagatesToPlug = false;
    }

    // Close PlugParity in Plug -> herdr-app removes it too.
    const plugSpaceInfo = await cdp.evaluate(`(() => { const w = window.__plug.getState().world; for (const d of w.docs) for (const sp of d.spaces) if (sp.name === 'PlugParity') return { id: sp.id, machine: d.machine }; return null; })()`);
    if (plugSpaceInfo) {
      await cdp.evaluate(`window.plug.action('space.close', ${JSON.stringify({ machine: plugSpaceInfo.machine, spaceId: plugSpaceInfo.id })})`);
      await cdp.waitFor(`!window.__plug.getState().world.docs.some(d => d.spaces.some(s => s.name === 'PlugParity'))`, { timeoutMs: 12000, label: 'Plug closes space' });
    }
    await sleep(1200);
    const lsFinal = herdrLs();
    report.steps.herdrAfterPlugClose = { spaces: lsFinal.spaces.map((s) => ({ id: s.id, name: s.name, terminals: s.tabs.flatMap((t) => t.terminals.map((x) => x.terminal)) })) };
    report.checks.closeInPlugPropagatesToHerdrApp =
      !lsFinal.spaces.some((s) => s.name === 'PlugParity') &&
      !lsFinal.spaces.some((s) => s.tabs.some((t) => t.terminals.some((x) => x.terminal === binding.terminal || x.terminal === second.terminal)));
    const shotFinal = herdrCli(['shot', join(run.runDir, 'parity-herdr-final.png')]);
    if (shotFinal.status === 0 && fs.existsSync(join(run.runDir, 'parity-herdr-final.png'))) {
      fs.copyFileSync(join(run.runDir, 'parity-herdr-final.png'), join(resultsDir, 'parity-herdr-final.png'));
    }
    report.steps.herdrLocalHomeFiles = Object.keys(hashTree(herdrHome));
  } catch (e) {
    report.error = String(e && e.stack ? e.stack : e);
  } finally {
    if (herdr?.pid) {
      try {
        spawnSync('taskkill', ['/pid', String(herdr.pid), '/T', '/F'], { windowsHide: true, timeout: 8000 });
      } catch {}
    }
    if (host) await host.close();
    if (iso) {
      try {
        report.coreStopped = stopIsolatedCore(run);
      } catch (e) {
        report.coreStopError = String(e);
      }
    }
  }
  report.runDir = run.runDir;
  report.pass = !report.error && Object.keys(report.checks).length >= 6 && Object.values(report.checks).every(Boolean);
  const file = writeReport('parity.json', report);
  report.reportFile = file;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runParity()
    .then((r) => {
      console.log(JSON.stringify({ pass: r.pass, checks: r.checks, error: r.error, reportFile: r.reportFile, steps: r.steps }, null, 2));
      if (!r.pass) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
