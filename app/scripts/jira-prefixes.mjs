import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-jira-prefixes' });
run.env.PLUG_BACKGROUND_TEST = '1';
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({
  enabledPlugins: ['jira'], pluginSettings: { jira: { prefixes: 'APP, app' } },
}));
let host;
await startIsolatedCore(run);
try {
  for (const restart of [false, true]) {
    host = await launchApp(run);
    const { cdp } = host;
    const ev = code => cdp.evaluate(code);
    const wait = code => cdp.waitFor(code, { label: code, timeoutMs: 10000 });
    await ev('window.q=s=>document.querySelector(s); window.api=__plug.kernel.getApi(); true');
    if (!restart) await ev("api.spaceNew({name:'OPS-123'})");
    await ev("api.openOverlay('settings:plugins')");
    await wait("!!q('[data-plugin-id=jira] .plug-plugin-gear')");
    await ev("q('[data-plugin-id=jira] .plug-plugin-gear').click()");
    await wait("!!q('#jira-prefix')");
    if (!restart) {
      assert.equal(await ev("document.querySelectorAll('[aria-label=\"Remove APP\"]').length"), 1);
      await ev(`{
        const select=q('[aria-label="Add project from Spaces"]');
        select.value='OPS-'; select.dispatchEvent(new Event('change',{bubbles:true}));
      } true`);
      await wait("q('[aria-label=\"Remove OPS-\"]')?.disabled===false");
      await ev("q('[aria-label=\"Remove APP\"]').click()");
      await wait("!q('[aria-label=\"Remove APP\"]') && !q('#jira-prefix').disabled");
      await ev("const i=q('#jira-prefix');i.value='xy';i.dispatchEvent(new Event('input',{bubbles:true}));true");
      await ev("q('#jira-prefix').form.requestSubmit()");
      await wait("q('[aria-label=\"Remove XY\"]')?.disabled===false");
    }
    assert.ok(await ev(`!!q('[aria-label="Remove OPS-"]') && !!q('[aria-label="Remove XY"]') && !q('[aria-label="Remove APP"]')`));
    for (const width of [650, 1280]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height:760, deviceScaleFactor:1, mobile:false });
      await ev("q('#jira-prefix').scrollIntoView({block:'nearest'})");
      assert.ok(await ev("q('[data-jira-settings]').scrollWidth<=q('[data-jira-settings]').clientWidth"));
      await cdp.screenshot(join(run.screensDir, 'prefixes-' + width + '.png'));
    }
    await host.close();
    host = null;
  }
  console.log('Jira prefix discovery, addition, removal and restart passed', run.screensDir);
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
