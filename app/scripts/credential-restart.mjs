import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp } from './lib-run.mjs';

const packaged = process.argv[2];
const mockKeychain = process.argv[3] === '--mock-keychain';
if (mockKeychain) console.log('Testing credential restart with Chromium mock Keychain');
const run = prepareRun({ prefix: 'plug-credentials' });
run.env.PLUG_BACKGROUND_TEST = '1';
const connection = { site: 'https://example.invalid', email: 'test@example.invalid' };
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({
  enabledPlugins: ['jira'], pluginSettings: { jira: { statuses: false, connection } },
}));
let host;
async function open(sharedDev) {
  await host?.close();
  host = await launchApp(run, { sharedDev, packaged, mockKeychain });
  const ev = code => host.cdp.evaluate(code);
  const wait = code => host.cdp.waitFor(code, { label: code, timeoutMs: 18000 });
  await ev("window.k=__plug.kernel; window.api=k.getApi(); api.openOverlay('settings:plugins')");
  await wait("!!document.querySelector('[data-plugin-id=jira] .plug-plugin-gear')");
  await ev("document.querySelector('[data-plugin-id=jira] .plug-plugin-gear').click()");
  await wait("!!document.querySelector('[data-jira-settings] form')");
  await ev(`window.form=document.querySelector('[data-jira-settings] form');
    window.ctx=k.plugins.get('jira').ctx;
    ctx.host.request=async ({headers})=>({status:headers.Authorization==='Basic '+btoa('test@example.invalid:fixture-token')?200:401});
    true`);
  assert.equal(await ev('form.elements.email.value'), connection.email);
  assert.equal(await ev('form.elements.site.value'), connection.site);
  assert.equal(await ev('form.elements.token.value'), '');
  return { ev, wait };
}

await startIsolatedCore(run);
try {
  console.log(run.runId);
  for (const sharedDev of packaged ? [false] : [true, false]) {
    const first = await open(sharedDev);
    await first.wait("form.elements.token.placeholder.includes('Enter your')");
    assert.equal(await first.ev("ctx.secrets.has('https://example.invalid/test@example.invalid')"), false);
    await first.ev("form.elements.token.value='fixture-token'; form.requestSubmit()");
    try {
      await first.wait("form.innerText.includes('Connected to')");
    } catch (error) {
      console.error('Credential save status', await first.ev("form.innerText"));
      throw error;
    }
    const minutes = sharedDev ? 30 : 60;
    await first.ev(`ctx.setSetting('minutes',${minutes})`);
    await first.ev(`ctx.storage.set({last:${minutes}})`);
    await first.ev("ctx.secrets.set('password','fixture-password')");
    const { ev, wait } = await open(sharedDev);
    await wait("form.elements.token.placeholder.includes('Blank keeps')");
    assert.equal(await ev("ctx.secrets.has('https://example.invalid/test@example.invalid')"), true);
    assert.equal(await ev("ctx.secrets.get('password').then(value=>value==='fixture-password')"), true);
    assert.equal(await ev("ctx.getSetting('minutes')"), minutes);
    assert.deepEqual(await ev('ctx.storage.get()'), { last: minutes });
    await ev('form.requestSubmit()');
    await wait("form.innerText.includes('Connected to')");
    console.log(sharedDev ? 'Shared dev' : 'Standard profile', 'restart passed');
  }
  await host.close();
  host = undefined;
  for (const file of readdirSync(run.runDir, {recursive:true})) {
    if (!/\.log$|\.json$/.test(file)) continue;
    assert.ok(!/fixture-token|fixture-password/.test(readFileSync(join(run.runDir,file),'utf8')), file);
  }
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
