import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-usage' });
const options = { packaged: process.argv[2] };
run.env.PLUG_BACKGROUND_TEST = '1';
run.env.CODEX_HOME = join(run.runDir, 'codex');
run.env.CLAUDE_CONFIG_DIR = join(run.runDir, 'claude');
// Preserve the runner's PATH for starting and stopping hc. Only the desktop
// and its plugins need to demonstrate that they work without system Node.
const desktop = { ...run, env: { ...run.env } };
for (const key of Object.keys(desktop.env)) {
  if (key.toUpperCase() !== 'PATH') continue;
  desktop.env[key] = desktop.env[key].split(delimiter).filter(dir =>
    dir && !existsSync(join(dir, process.platform === 'win32' ? 'node.exe' : 'node'))).join(delimiter);
}
const now = new Date();
const reset = now.getTime() + 3600000;
const folder = join(run.env.CODEX_HOME, 'sessions', String(now.getFullYear()),
  String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0'));
mkdirSync(folder, { recursive:true });
mkdirSync(run.env.CLAUDE_CONFIG_DIR);
const claude = join(run.env.CLAUDE_CONFIG_DIR, '.claude.json');
writeFileSync(claude, JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: now.getTime(), utilization: {
  five_hour: { utilization: 23, resets_at: new Date(reset).toISOString() }, seven_day: { utilization: 82 },
} } }));
writeFileSync(join(folder, 'rollout-example.jsonl'), JSON.stringify({
  type:'event_msg', timestamp:now, payload:{ type:'token_count', rate_limits:{
    limit_id:'codex', primary:{ used_percent:46, window_minutes:10080, resets_at:reset / 1000 },
  } },
}));

let host, core;
const ready = "document.querySelectorAll('.agents .plug-panel-head [role=meter]').length === 3";
try {
  core = await startIsolatedCore(run);
  host = await launchApp(desktop, options);
  const { cdp } = host;
  await cdp.waitFor(ready);
  const argv = [process.execPath, '-e', String.raw`
    process.stdout.write('\x1b]7501;state=working:app=codex:msg=Usage test\x1b\\');
    process.stdin.resume();
  `];
  await cdp.evaluate(`window.k=__plug.kernel; void k.getApi().spaceNew({name:'Usage check'})`);
  await cdp.waitFor("k.getActiveContext().spaceEntry?.space.name === 'Usage check'");
  await cdp.evaluate(`window.plug.action('tab.new', {spaceId:k.getActiveContext().spaceEntry.space.id,argv:${JSON.stringify(argv)}}).then(()=>true)`);
  await cdp.waitFor("!!document.querySelector('.agents .plug-panel-count')");
  for (const [width, sidebarWidth] of [[1280,264],[720,190]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height:720, deviceScaleFactor:1, mobile:false });
    const settings = width === 720 ? { sidebarWidth, terminalBackgrounds: {
      all: { kind:'image', path:'bundled:after-hours.jpg', fit:'app', opacity:.12 },
    } } : { sidebarWidth };
    await cdp.evaluate('__plug.setSettings(' + JSON.stringify(settings) + ')');
    if (width === 720) await cdp.waitFor("!!document.querySelector('.plug-shell > .plug-terminal-backdrop')");
    await sleep(350);
    const info = await cdp.evaluate(`(() => {
      const head = document.querySelector('.agents .plug-panel-head');
      return { values:[...head.querySelectorAll('[role=meter]')].map(m => m.ariaValueNow),
        fits:head.scrollWidth <= head.clientWidth && [...head.querySelectorAll('.plug-usage-track')].every(t => t.clientWidth > 0)
          && head.querySelector('.plug-usage').getBoundingClientRect().right <= head.querySelector('.plug-agent-sort').getBoundingClientRect().left,
      };
    })()`);
    assert.deepEqual(info.values, ['23','82','46']);
    assert.ok(info.fits);
    await cdp.screenshot(join(run.screensDir, width + '.png'));
    await cdp.evaluate(`document.querySelector('[data-usage=claude] img').dispatchEvent(new PointerEvent('pointerover', { bubbles:true }))`);
    await cdp.waitFor("document.querySelector('.plug-tooltip:popover-open')?.textContent.includes('Resets')");
    await cdp.evaluate(`document.querySelector('[data-usage=claude] img').dispatchEvent(new PointerEvent('pointerout', { bubbles:true }))`);
  }
  await cdp.evaluate("k.getState().layout.Component.agentView('agent.view.set',{source:'test', label:'A very long view name for agents'})");
  await cdp.waitFor("!!document.querySelector('.plug-view-clear')");
  assert.ok(await cdp.evaluate(`[...document.querySelectorAll('.plug-usage-track')].every(t => t.clientWidth > 0)
    && document.querySelector('.plug-view-clear').getBoundingClientRect().right <= document.querySelector('.plug-panel-count').getBoundingClientRect().left`));
  await cdp.evaluate("document.querySelector('.plug-view-clear').click()");
  await cdp.evaluate("k.reloadPlugin('usage')");
  await cdp.waitFor(ready);
  await cdp.evaluate("__plug.setSettings({disabledMods:['plugin:usage']})");
  await cdp.waitFor("!document.querySelector('.plug-usage')");
  await host.close();
  host = await launchApp(desktop, options);
  await host.cdp.waitFor("!!document.querySelector('.plug-agent-sort')");
  assert.equal(await host.cdp.evaluate("!!document.querySelector('.plug-usage')"), false);
  await host.cdp.evaluate("__plug.setSettings({disabledMods:[]})");
  await host.cdp.waitFor(ready);
  await host.cdp.evaluate("__plug.setSettings({sidebarCollapsed:true})");
  await host.cdp.waitFor("!document.querySelector('.plug-usage')");
  writeFileSync(claude, '{');
  await host.cdp.evaluate("__plug.setSettings({sidebarCollapsed:false})");
  await host.cdp.waitFor("document.querySelector('[data-usage=claude]')?.textContent.includes('—') && !!document.querySelector('[data-usage=codex] [role=meter]')");
  console.log('Usage meters, hover, restart and re-entry passed', run.screensDir);
} catch (error) {
  console.error(await host?.cdp.evaluate("__plug.getState().pluginErrors.usage").catch(() => ''));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
