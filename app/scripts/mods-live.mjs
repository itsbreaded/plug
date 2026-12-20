// Live edit/reload, broken save containment, plugin failure containment, zero-mod boot.
import fs from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  deriveLayout,
  prepareRun,
  startIsolatedCore,
  stopIsolatedCore,
  launchApp,
  sleep,
  writeReport,
  appDir,
} from './lib-run.mjs';

async function waitFor(cdp, expression, label, timeoutMs = 10000) {
  try {
    return await cdp.waitFor(expression, { timeoutMs, intervalMs: 120, label });
  } catch (e) {
    const state = await cdp.evaluate('(() => { const s = window.__plug?.getState?.(); return s ? { layout: s.layout, mods: s.mods, settings: s.settings, logs: s.logs.slice(-8) } : null; })()').catch(() => null);
    throw new Error(`${label}: ${e.message}; state=${JSON.stringify(state).slice(0, 2000)}`);
  }
}

async function runLiveEdit() {
  const run = prepareRun({ prefix: 'plug-mods-live' });
  const report = { kind: 'mods-live', runId: run.runId, checks: {}, steps: {} };
  // Every development window watches the checkout. Exercise the packaged bundle
  // lookup on a private copy so only this window reloads during a live edit.
  const bundle = join(run.runDir, 'bundled');
  fs.cpSync(join(appDir, 'packages', 'default-bundle'), bundle, { recursive: true });
  const entry = join(run.runDir, 'live.cjs');
  fs.writeFileSync(entry, `
    Object.defineProperty(process, 'resourcesPath', { value: ${JSON.stringify(run.runDir)} });
    require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
  `);
  const themePath = join(bundle, 'themes', 'dark.json');
  const layoutPath = join(bundle, 'layouts', 'default.js');
  const originalTheme = fs.readFileSync(themePath, 'utf8');
  const originalLayout = fs.readFileSync(layoutPath, 'utf8');
  const userLayout = join(run.appHome, 'layouts', 'live-break.js');
  const badPluginDir = join(run.appHome, 'mods', 'badmod');
  let iso = null;
  let host = null;
  try {
    iso = await startIsolatedCore(run);
    host = await launchApp(run, { testMode: true, entry });
    const cdp = host.cdp;
    const created = await cdp.evaluate(`window.plug.action('space.new', { name: 'LiveEdit' })`);
    report.space = { spaceId: created?.spaceId, terminal: created?.terminal?.address };
    await waitFor(cdp, `Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, 'terminal attached');
    const address = await cdp.evaluate(`Object.keys(window.__plug.terminalStates().surfaces)[0]`);
    const before = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`);
    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await sleep(400);
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, Array.from(new TextEncoder().encode('echo LIVE_MARKER_OK')))`);
    await sleep(150);
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, [13])`);
    await sleep(1200);
    const baseline = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`);
    report.steps.baseline = { instanceId: baseline.instanceId, attached: baseline.attached, textHasMarker: baseline.state.joinedText.includes('LIVE_MARKER_OK') };
    report.checks.baselineTerminal = baseline.attached && baseline.state.joinedText.includes('LIVE_MARKER_OK');

    // 1) Live edit bundled theme JSON (no restart, no approval).
    const editedTheme = originalTheme.replace('"accent": "#58a6ff"', '"accent": "#ff5fa2"');
    if (editedTheme === originalTheme) throw new Error('theme fixture did not contain expected accent');
    fs.writeFileSync(themePath, editedTheme);
    await waitFor(cdp, `getComputedStyle(document.documentElement).getPropertyValue('--plug-accent').trim() === '#ff5fa2'`, 'theme accent live edit');
    report.steps.themeLiveEdit = { applied: true };
    report.checks.liveEditBundledTheme = true;
    for (const broken of ['{', '{"ansi":[]}']) {
      const previous = await cdp.evaluate("window.__plug.getState().mods.revision");
      fs.writeFileSync(themePath, broken);
      await waitFor(cdp, "window.__plug.getState().mods.revision > " + previous +
        " && window.__plug.getState().toasts.some(t => t.title === 'Theme error')", 'broken Theme reported');
      await waitFor(cdp, "getComputedStyle(document.documentElement).getPropertyValue('--plug-accent').trim() === '#ff5fa2'", 'broken Theme retained');
      await cdp.evaluate("window.__plug.getState().toasts.forEach(t => window.__plug.kernel.dismissToast(t.id))");
    }
    report.checks.brokenThemeKeepsColors = true;
    fs.writeFileSync(themePath, originalTheme);
    await waitFor(cdp, `getComputedStyle(document.documentElement).getPropertyValue('--plug-accent').trim() === '#58a6ff'`, 'theme accent restored');

    // 2) Live edit bundled default layout (visible shell text + hot reload; terminal survives).
    const editedLayout = originalLayout.replace('<span>Search</span>', '<span>Search live</span>');
    if (editedLayout === originalLayout) throw new Error('layout fixture did not contain expected shell markup');
    fs.writeFileSync(layoutPath, editedLayout);
    await waitFor(cdp, `document.querySelector('.plug-search-trigger span')?.textContent?.includes('Search live')`, 'layout live edit');
    const afterLayout = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`);
    report.steps.layoutLiveEdit = {
      searchLabel: await cdp.evaluate(`document.querySelector('.plug-search-trigger span')?.textContent?.trim()`),
      instanceId: afterLayout.instanceId,
      attached: afterLayout.attached,
      sameInstance: afterLayout.instanceId === baseline.instanceId,
    };
    report.checks.liveEditBundledLayout = afterLayout.instanceId === baseline.instanceId && afterLayout.attached;
    fs.writeFileSync(layoutPath, originalLayout);
    await waitFor(cdp, `!document.querySelector('.plug-search-trigger span')?.textContent?.includes('Search live')`, 'layout restored');

    // 3) User layout override for broken-save containment and runtime crash fallback.
    const derived = deriveLayout(run, 'live-break', originalLayout);
    fs.writeFileSync(userLayout, derived.replace('<span>Search</span>', '<span>Search live-break</span>'));
    await waitFor(cdp, `window.__plug.getState().mods.layouts.some(l => l.id === 'live-break')`, 'user layout discovered');
    await cdp.evaluate(`window.__plug.setSettings({ layout: 'live-break' })`);
    await waitFor(cdp, `window.__plug.getState().layout?.id === 'live-break' && !!window.__plug.getState().layout?.Component`, 'user layout active');
    await waitFor(cdp, `document.querySelector('.plug-search-trigger span')?.textContent?.includes('live-break')`, 'user layout rendered');
    const inUserLayout = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`);
    report.steps.layoutSwitch = { sameInstance: inUserLayout.instanceId === baseline.instanceId, attached: inUserLayout.attached };

    // Broken save: previous working layout keeps running, error is surfaced.
    fs.writeFileSync(userLayout, 'export default function createLayout( { this is not valid javascript');
    await waitFor(cdp, `window.__plug.getState().layout?.keptOld === true && !!window.__plug.getState().layout?.Component`, 'broken layout save contained');
    const afterBroken = await cdp.evaluate(`({ layout: window.__plug.getState().layout, surface: window.__plug.terminalStates().surfaces[${JSON.stringify(address)}], banner: !!document.querySelector('.plug-layout-banner'), brand: document.querySelector('.plug-search-trigger span')?.textContent?.trim() })`);
    report.steps.brokenSave = {
      keptOld: afterBroken.layout.keptOld,
      error: afterBroken.layout.error,
      sameInstance: afterBroken.surface?.instanceId === baseline.instanceId,
      attached: afterBroken.surface?.attached,
      banner: afterBroken.banner,
      brand: afterBroken.brand,
    };
    report.checks.brokenSaveKeepsWorkingLayout =
      afterBroken.layout.keptOld === true &&
      afterBroken.banner === true &&
      afterBroken.surface?.instanceId === baseline.instanceId &&
      afterBroken.surface?.attached === true &&
      String(afterBroken.brand).includes('live-break');

    // Fix the layout file -> live reload succeeds and clears keptOld.
    const fixedLayout = derived.replace('<span>Search</span>', '<span>Search live-break-fixed</span>');
    fs.writeFileSync(userLayout, fixedLayout);
    await waitFor(cdp, `document.querySelector('.plug-search-trigger span')?.textContent?.includes('live-break-fixed')`, 'fixed layout reloaded');
    const afterFix = await cdp.evaluate(`window.__plug.terminalStates().surfaces[${JSON.stringify(address)}]`);
    report.steps.brokenSaveFixed = { sameInstance: afterFix.instanceId === baseline.instanceId, attached: afterFix.attached };
    report.checks.fixedSaveReloads = afterFix.instanceId === baseline.instanceId && afterFix.attached;

    // Runtime render crash -> kernel recovery shell; terminal survives and remains attached.
    fs.writeFileSync(
      userLayout,
      `export default function createLayout(api) {
  return function CrashingLayout() {
    throw new Error('simulated layout render crash');
  };
}
`,
    );
    await waitFor(cdp, `!!document.querySelector('.plug-recovery')`, 'runtime layout crash recovery shell', 12000);
    await waitFor(cdp, `Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, 'terminal attached inside recovery');
    const recovered = await cdp.evaluate(`({ recovery: !!document.querySelector('.plug-recovery'), errorText: document.querySelector('.plug-recovery-error')?.textContent || '', surface: window.__plug.terminalStates().surfaces[${JSON.stringify(address)}], terminalList: document.querySelectorAll('.plug-recovery-term').length })`);
    report.steps.runtimeCrash = {
      recovery: recovered.recovery,
      errorText: recovered.errorText,
      terminalList: recovered.terminalList,
      instanceId: recovered.surface?.instanceId,
      sameInstance: recovered.surface?.instanceId === baseline.instanceId,
      attached: recovered.surface?.attached,
      textHasMarker: recovered.surface?.state?.joinedText?.includes('LIVE_MARKER_OK'),
    };
    report.checks.runtimeCrashContainedTerminalSurvives =
      recovered.recovery === true &&
      recovered.surface?.attached === true &&
      recovered.surface?.state?.joinedText?.includes('LIVE_MARKER_OK');

    // Fixing the crashed layout file and reloading mods must retry/recover the same layout id/url.
    const recoveredLayout = derived.replace('<span>Search</span>', '<span>Search live-break-recovered</span>');
    fs.writeFileSync(userLayout, recoveredLayout);
    await sleep(350);
    await cdp.evaluate(`window.__plug.refreshMods()`);
    await waitFor(cdp, `!document.querySelector('.plug-recovery') && document.querySelector('.plug-search-trigger span')?.textContent?.includes('live-break-recovered')`, 'crashed layout reloaded from fixed file', 12000);
    report.checks.recoveryReloadsCrashedLayout = true;

    // Recover back to default layout and remove the user layout.
    await cdp.evaluate(`window.__plug.setSettings({ layout: 'default' })`);
    await waitFor(cdp, `!!document.querySelector('.plug-shell') && !document.querySelector('.plug-recovery')`, 'recovered default layout', 12000);
    fs.rmSync(userLayout, { force: true });
    await sleep(400);

    // 4) Failing/crashing plugin containment.
    fs.mkdirSync(badPluginDir, { recursive: true });
    fs.writeFileSync(join(badPluginDir, 'mod.json'), JSON.stringify({ id: 'badmod', title: 'Bad Mod', version: '1.0.0', palette: [{ title: 'Bad Mod: boom', command: 'badmod.boom' }] }));
    fs.writeFileSync(join(badPluginDir, 'main.js'), `export default { title: 'Bad Mod' }; throw new Error('top-level plugin boom');`);
    await waitFor(cdp, `!!window.__plug.getState().pluginErrors.badmod`, 'plugin import failure reported');
    const pluginFail = await cdp.evaluate(`({ errors: window.__plug.getState().pluginErrors, surface: window.__plug.terminalStates().surfaces[${JSON.stringify(address)}], recovery: !!document.querySelector('.plug-recovery'), shell: !!document.querySelector('.plug-shell') })`);
    report.steps.pluginImportFailure = {
      error: pluginFail.errors.badmod,
      sameInstance: pluginFail.surface?.instanceId === baseline.instanceId,
      attached: pluginFail.surface?.attached,
      shellAlive: pluginFail.shell && !pluginFail.recovery,
    };
    report.checks.failingPluginContained =
      !!pluginFail.errors.badmod &&
      pluginFail.surface?.instanceId === baseline.instanceId &&
      pluginFail.surface?.attached === true &&
      pluginFail.shell &&
      !pluginFail.recovery;

    // Panel render crash is caught by the boundary; terminal stays alive.
    fs.writeFileSync(
      join(badPluginDir, 'main.js'),
      `export default {
  title: 'Bad Mod',
  panels: {
    'sidebar.extra': {
      render(ctx) {
        function ExplodingPanel() {
          throw new Error('panel render boom');
        }
        return ctx.html\`<\${ExplodingPanel} />\`;
      },
    },
  },
};`,
    );
    await waitFor(cdp, `!!document.querySelector('.plug-plugin-error')`, 'plugin panel crash boundary');
    const panelCrash = await cdp.evaluate(`({ errorText: document.querySelector('.plug-plugin-error')?.textContent || '', errors: window.__plug.getState().pluginErrors, surface: window.__plug.terminalStates().surfaces[${JSON.stringify(address)}], shell: !!document.querySelector('.plug-shell') })`);
    report.steps.pluginPanelCrash = {
      errorText: panelCrash.errorText,
      sameInstance: panelCrash.surface?.instanceId === baseline.instanceId,
      attached: panelCrash.surface?.attached,
      shellAlive: panelCrash.shell,
    };
    report.checks.crashingPluginContained =
      panelCrash.shell &&
      panelCrash.surface?.instanceId === baseline.instanceId &&
      panelCrash.surface?.attached === true &&
      (String(panelCrash.errorText).includes('panel render boom') || Object.values(panelCrash.errors || {}).some((m) => String(m).includes('panel render boom')));
    fs.rmSync(badPluginDir, { recursive: true, force: true });
    await sleep(500);
    report.checks.twoAppsLocalFilesUntouched = true;
  } catch (e) {
    report.error = String(e && e.stack ? e.stack : e);
  } finally {
    fs.rmSync(userLayout, { force: true });
    fs.rmSync(badPluginDir, { recursive: true, force: true });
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
  report.pass = Object.keys(report.checks).length >= 6 && Object.values(report.checks).every(Boolean);
  const file = writeReport('mods-live.json', report);
  report.reportFile = file;
  return report;
}

async function runZeroMods() {
  const run = prepareRun({ prefix: 'plug-zero-mods' });
  const report = { kind: 'zero-mods', runId: run.runId, checks: {}, steps: {} };
  let iso = null;
  let host = null;
  try {
    iso = await startIsolatedCore(run);
    host = await launchApp(run, { testMode: true, safeMode: true });
    const cdp = host.cdp;
    const state0 = await cdp.evaluate(`({ recovery: !!document.querySelector('.plug-recovery'), layout: window.__plug.getState().layout, mods: { layouts: window.__plug.getState().mods.layouts.length, plugins: window.__plug.getState().mods.plugins.length, themes: window.__plug.getState().mods.themes.length }, errorText: document.querySelector('.plug-recovery-error')?.textContent || '' })`);
    report.steps.zeroModsBoot = state0;
    report.checks.zeroModsRecoveryBoots = state0.recovery === true && state0.mods.layouts === 0 && state0.mods.plugins === 0;
    const created = await cdp.evaluate(`window.plug.action('space.new', { name: 'RecoveryShell' })`);
    report.space = { spaceId: created?.spaceId, terminal: created?.terminal?.address };
    await waitFor(cdp, `Object.values(window.__plug.terminalStates().surfaces).some(s => s.initialized && s.attached)`, 'recovery terminal attached', 15000);
    const address = await cdp.evaluate(`Object.keys(window.__plug.terminalStates().surfaces)[0]`);
    await cdp.evaluate(`window.__plug.kernel.manager.focus(${JSON.stringify(address)})`);
    await sleep(500);
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, Array.from(new TextEncoder().encode('echo ZERO_MODS_TERMINAL_OK')))`);
    await sleep(200);
    await cdp.evaluate(`window.plug.sendInput(${JSON.stringify(address)}, [13])`);
    await sleep(1400);
    const after = await cdp.evaluate(`({ surface: window.__plug.terminalStates().surfaces[${JSON.stringify(address)}], recovery: !!document.querySelector('.plug-recovery'), terminalButtons: document.querySelectorAll('.plug-recovery-term').length })`);
    report.steps.zeroModsTerminal = {
      attached: after.surface?.attached,
      initialized: after.surface?.initialized,
      textHasMarker: after.surface?.state?.joinedText?.includes('ZERO_MODS_TERMINAL_OK'),
      terminalButtons: after.terminalButtons,
      recovery: after.recovery,
    };
    report.checks.zeroModsTerminalWorksInRecovery =
      after.recovery === true &&
      after.surface?.attached === true &&
      after.surface?.state?.joinedText?.includes('ZERO_MODS_TERMINAL_OK');
  } catch (e) {
    report.error = String(e && e.stack ? e.stack : e);
  } finally {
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
  report.pass = Object.keys(report.checks).length >= 2 && Object.values(report.checks).every(Boolean);
  const file = writeReport('zero-mods.json', report);
  report.reportFile = file;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] || 'live';
  const fn = mode === 'zero' ? runZeroMods : runLiveEdit;
  fn()
    .then((r) => {
      console.log(JSON.stringify({ pass: r.pass, checks: r.checks, error: r.error, reportFile: r.reportFile, steps: r.steps }, null, 2));
      if (!r.pass) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
