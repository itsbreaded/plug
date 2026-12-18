import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-compat' });
run.env.PLUG_BACKGROUND_TEST = '1';
const directory = join(run.runDir, 'mods');
const folder = join(run.runDir, 'demo');
mkdirSync(folder);
const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
git('init', '-q');
git('config', 'core.autocrlf', 'false');
writeFileSync(join(folder, 'sample.txt'), 'before edit\n');
git('add', 'sample.txt');
git('-c', 'user.name=Demo', '-c', 'user.email=demo@example.invalid', 'commit', '-qm', 'Initial');
writeFileSync(join(folder, 'sample.txt'), 'after edit\n');
cpSync(resolve(process.argv[2], 'multiagent-git'), join(directory, 'multiagent-git'), { recursive: true });
mkdirSync(run.appHome, { recursive: true });
writeFileSync(
  join(run.appHome, 'settings.json'),
  JSON.stringify({
    enabledPlugins: ['mod-compat'],
    pluginSettings: { 'mod-compat': { directory, watch: true } },
  }),
);
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  console.log(run.screensDir);
  const ev = (code) => cdp.evaluate(code);
  const wait = (code) => cdp.waitFor(code, { label: code, timeoutMs: 9000 });
  await ev(
    "window.$=s=>document.querySelector(s);window.box=id=>[...document.querySelectorAll('[data-gpui]')].find(x=>x.dataset.gpui===id);window.plug.action('space.new',{name:'Compatibility',folder:" +
      JSON.stringify(folder) +
      '})',
  );
  await wait(
    "!![...document.querySelectorAll('[role=tab]')].find(t=>t.textContent.includes('Mod Compatibility'))",
  );
  await ev(
    "[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent.includes('Mod Compatibility')).click()",
  );
  const click = async (id) => {
    const expr = 'box(' + JSON.stringify(id) + ')';
    await wait('!!' + expr);
    await ev(expr + '.click()');
  };
  const capture = async (name) => {
    for (const width of [1280, 680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(320);
      await cdp.screenshot(join(run.screensDir, name + width + '.png'));
    }
  };
  await click('source-changes-sample.txt');
  await wait("document.body.innerText.includes('before') && document.body.innerText.includes('after')");
  await capture('diff');
  await click('source-list-back');
  await click('stage-changes-sample.txt');
  await wait("!!box('stage-staged-sample.txt')");
  assert.equal(git('diff', '--cached', '--name-only').trim(), 'sample.txt');
  await click('stage-staged-sample.txt');
  await wait("!!box('stage-changes-sample.txt')");
  assert.equal(git('diff', '--cached', '--name-only'), '');
  await click('mode-History');
  await wait("document.body.innerText.includes('Initial')");
  await click('mode-Working Tree');
  await click('workspace-explorer');
  await click('explorer-sample.txt');
  await wait("box('git-file-source')?.value?.trim()==='after edit'");
  await capture('explorer');
  const main = join(directory, 'multiagent-git', 'main.js');
  const original = readFileSync(main, 'utf8');
  writeFileSync(main, 'import { missing } from "bad-import";\n' + original);
  await wait("document.body.innerText.includes('unsupported import bad-import')");
  writeFileSync(
    join(folder, 'sample.txt'),
    Array.from({ length: 2500 }, (_, i) => 'large-row-' + i).join('\n'),
  );
  writeFileSync(main, original);
  await ev("$('[data-compat] button').click()");
  await wait("!!box('workspace-source-control')");
  await click('workspace-source-control');
  await wait("!!box('source-list-back') || !!box('source-changes-sample.txt')");
  if (await ev("!!box('source-list-back')")) await click('source-list-back');
  await click('source-changes-sample.txt');
  await wait("box('git-diff-rows')?.scrollHeight>40000");
  await ev("box('git-diff-rows').scrollTop=60000");
  await wait("document.body.innerText.includes('large-row-2499')");
  assert.deepEqual(await ev('__plug.kernel.getState().pluginErrors'), {});
  console.log('Files & Git passed');
} catch (error) {
  console.log(
    await host?.cdp.evaluate(
      '({text:document.body.innerText.slice(-600),errors:__plug.kernel.getState().pluginErrors})',
    ),
  );
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
