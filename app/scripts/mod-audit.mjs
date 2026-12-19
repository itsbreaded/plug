// Live regression coverage for specs/reviews/2026-12-17-mod-surface.md.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-mod-audit' });
run.env.PLUG_BACKGROUND_TEST = '1';
let core, host;
const report = { runId: run.runId };
function write(folder, file, text) {
  const path = join(run.appHome, 'mods', folder);
  fs.mkdirSync(path, { recursive: true });
  fs.writeFileSync(join(path, file), text);
}
function install(folder, id, source) {
  write(folder, 'main.js', source);
  write(folder, 'mod.json', JSON.stringify({ id }));
}

try {
  core = await startIsolatedCore(run);
  for (const [folder, id] of [['first', 'issue/team'], ['second', 'issue_team']]) {
    install(folder, id, `export default {
      activate(ctx) { window.${folder} = ctx },
      commands: { refresh: { title: 'Refresh ${folder}', run() { window.ran = '${folder}' } } },
      settings: [{ key: 'limit', type: 'number', label: 'Limit', default: 25 }]
    }`);
  }
  const entry = `import { label } from './helper.js';
    export default { async activate() {
      const response = await fetch(new URL('./asset.json', import.meta.url));
      window.multiAsset = (await response.json()).value;
      window.label = label;
      window.count = (window.count || 0) + 1;
    } }`;
  fs.mkdirSync(join(run.appHome, 'mods', 'multi', 'nested'), { recursive: true });
  write('multi', 'helper.js', "export {label} from './nested/label.js'");
  write('multi', 'nested/label.js', 'export const label = "old"');
  write('multi', 'asset.json', '{"value":"old"}');
  install('multi', 'multi', entry);
  install('service', 'service', `export default {
    activate(ctx) { window.before = ctx; window.live = true; return () => { window.live = false } }
  }`);
  host = await launchApp(run);
  const evaluate = expression => host.cdp.evaluate(expression);
  const wait = expression => host.cdp.waitFor(expression, { timeoutMs: 10000, label: expression });
  const revision = 'window.__plug.getState().mods.revision';
  async function edit(callback, completion = 'true') {
    const previous = await evaluate(revision);
    callback();
    await wait(revision + ' > ' + previous);
    await wait(completion);
  }
  await wait('!!(window.first && window.second && window.label && window.live)');
  report.identity = await evaluate(`(async () => {
    const a = window.first, b = window.second;
    await a.storage.set('first');
    await b.storage.set('second');
    const firstData = await a.storage.get();
    const limit = a.getSetting('limit') ?? 'absent';
    await Promise.all([a.setSetting('alpha', 1), b.setSetting('beta', 2), a.setSetting('__proto__', false)]);
    const settings = (await window.plug.getSettings()).pluginSettings;
    const commands = {};
    for (const item of a.api.getPaletteItems().filter(p => p.title.startsWith('Refresh '))) {
      window.ran = null;
      await item.run();
      commands[item.title] = window.ran;
    }
    return {firstData, limit, settings, commands, special: a.getSetting('__proto__')};
  })()`);
  assert.deepEqual(report.identity.commands, { 'Refresh first': 'first', 'Refresh second': 'second' });
  assert.equal(report.identity.firstData, 'first');
  assert.equal(report.identity.limit, 25);
  assert.equal(report.identity.settings['issue/team'].alpha, 1);
  assert.equal(report.identity.settings.issue_team.beta, 2);
  assert.equal(report.identity.special, false);
  await evaluate("window.__plug.dispatchAction('plugin:issue%2Fteam:refresh')");
  assert.equal(await evaluate('window.ran'), 'first');
  await evaluate("window.__plug.dispatchAction('refresh')");
  assert.equal(await evaluate('window.ran'), 'first');
  const reload = async id => {
    const result = await evaluate(`window.__plug.reloadPlugin(${JSON.stringify(id)})`);
    assert.equal(result.status, 'ready', JSON.stringify(result));
  };
  const sample = () => evaluate('({ label: window.label, count: window.count })');
  const multiUrl = "window.__plug.getState().mods.plugins.find(plugin => plugin.id === 'multi').url";
  const initialMultiUrl = await evaluate(multiUrl);
  await edit(() => {
    write('multi', 'nested/label.js', 'export const label = "old"');
    write('multi', 'asset.json', '{"value":"old"}');
  });
  assert.equal(await evaluate(multiUrl), initialMultiUrl, 'identical helper and asset bytes keep the generation');
  assert.deepEqual(await sample(), { label: 'old', count: 1 });
  await edit(() => write('multi', 'nested/label.js', 'export const label = "new"'), 'window.label === "new"');
  report.helperSave = await sample();
  await reload('multi');
  report.manualReload = await sample();
  await edit(() => write('multi', 'main.js', entry + '\n// entry edited'), 'window.count === 4');
  report.entrySave = await sample();
  assert.deepEqual([report.helperSave, report.manualReload, report.entrySave], [
    { label: 'new', count: 2 }, { label: 'new', count: 3 }, { label: 'new', count: 4 },
  ]);
  await edit(() => fs.unlinkSync(join(run.appHome, 'mods', 'multi', 'nested', 'label.js')),
    '!!window.__plug.getState().pluginErrors.multi');
  assert.deepEqual(await sample(), { label: 'new', count: 4 });
  await edit(() => write('multi', 'nested/label.js', 'export const label = "restored"'),
    'window.label === "restored"');
  assert.equal((await sample()).count, 5);
  await edit(() => write('multi', 'asset.json', '{"value":"new"}'), "window.multiAsset === 'new' && window.count === 6");
  const beforeHeap = await host.cdp.send('Runtime.getHeapUsage');
  for (let attempt = 0; attempt < 8; attempt++) await reload('multi');
  const afterHeap = await host.cdp.send('Runtime.getHeapUsage');
  report.reloadHeap = { beforeBytes: beforeHeap.usedSize, afterBytes: afterHeap.usedSize, reloads: 8 };
  await edit(() => write('service', 'main.js', `export default {
    start(ctx) {
      window.overlap = window.live;
      window.after = ctx;
      return () => { window.cleaned = true }
    }
  }`));
  await wait('!!window.after && window.before.signal.aborted');
  report.lifecycle = await evaluate(`(async () => {
    await window.after.storage.set('current');
    let rejected = false;
    try { await window.before.storage.set('stale') } catch { rejected = true }
    return { overlap: window.overlap, rejected, stored: await window.after.storage.get() };
  })()`);
  assert.deepEqual(report.lifecycle, { overlap: false, rejected: true, stored: 'current' });
  assert.equal(await evaluate(`(() => {
    try { window.before.api.getState(); } catch { return true }
    return false;
  })()`), true);
  await edit(() => write('service', 'main.js', `export default {
    activate() { window.tries = (window.tries || 0) + 1; throw Error('AUDIT_ACTIVATION_FAULT') }
  }`));
  await wait('!!window.__plug.getState().pluginErrors.service');
  report.beforeUnrelatedEdit = await evaluate('window.tries');
  await edit(() => install('other', 'other', 'export default {activate(){window.otherReady = true}}'));
  await wait('!!window.otherReady');
  report.afterUnrelatedEdit = await evaluate('window.tries');
  assert.equal(report.beforeUnrelatedEdit, 1);
  assert.equal(report.afterUnrelatedEdit, 1);
  const logFile = join(run.appHome, 'logs', 'plug.log');
  for (let retries = 0; retries < 30 && !fs.readFileSync(logFile, 'utf8').includes('AUDIT_ACTIVATION_FAULT'); retries++) {
    await sleep(50);
  }
  report.errorLogged = fs.readFileSync(join(run.appHome, 'logs', 'plug.log'), 'utf8')
    .includes('AUDIT_ACTIVATION_FAULT');
  assert.equal(report.errorLogged, true);
  await edit(() => write('service', 'mod.json', '{'));
  report.stoppedOnInvalidManifest = await evaluate('window.after.signal.aborted');
  assert.equal(report.stoppedOnInvalidManifest, false);
  fs.unlinkSync(join(run.appHome, 'mods', 'service', 'mod.json'));
  await wait('window.after.signal.aborted');
  await edit(() => install('exclusive', 'exclusive', `export default {
    cleanupTimeoutMs: 150,
    start(ctx) {
      window.exclusiveStarts = (window.exclusiveStarts || 0) + 1;
      if (window.exclusiveLive) throw Error('OVERLAPPING_SERVICE');
      window.exclusiveLive = 'old';
      ctx.onCleanup(async () => {
        if (window.holdCleanup) await new Promise(resolve => { window.releaseCleanup = resolve });
        window.exclusiveLive = null;
      });
    }
  }`), "window.exclusiveLive === 'old'");
  // Directory discovery and stabilized file adds can arrive in separate debounce windows.
  await sleep(800);
  assert.equal(await evaluate('window.exclusiveStarts'), 1, 'one service start per package install');
  await edit(() => write('exclusive', 'main.js', `export default {
    start(ctx) {
      if (window.exclusiveLive) throw Error('OVERLAPPING_SERVICE');
      window.exclusiveLive = 'failed';
      ctx.onCleanup(() => { window.exclusiveLive = null });
      throw Error('START_FAILED_ONCE');
    }
  }`), "window.exclusiveStarts === 2 && window.__plug.getState().pluginErrors.exclusive?.includes('Previous revision restarted')");
  assert.equal(await evaluate('window.exclusiveLive'), 'old');
  await evaluate('window.holdCleanup = true');
  await edit(() => write('exclusive', 'main.js', `export default {
    start(ctx) {
      if (window.exclusiveLive) throw Error('OVERLAPPING_SERVICE');
      window.exclusiveLive = 'new';
      ctx.onCleanup(() => { window.exclusiveLive = null });
    }
  }`), "window.__plug.getState().pluginErrors.exclusive?.includes('cleanup is still pending')");
  assert.equal(await evaluate('window.exclusiveLive'), 'old');
  await evaluate('window.releaseCleanup()');
  await wait('window.exclusiveLive === null');
  await reload('exclusive');
  assert.equal(await evaluate('window.exclusiveLive'), 'new');
  await edit(() => install('rollback', 'rollback', `export default {
    start(ctx) {
      window.rollbackStarts = (window.rollbackStarts || 0) + 1;
      if (window.rollbackStarts === 2) throw Error('ROLLBACK_FIXTURE_FAILED');
      ctx.onCleanup(() => { window.rollbackRetired = true });
    }
  }`), 'window.rollbackStarts === 1');
  await edit(() => write('rollback', 'main.js', `export default {
    start() { throw Error('TAKEOVER_FAILED') }
  }`), "window.__plug.getState().pluginErrors.rollback?.includes('Rollback failed: ROLLBACK_FIXTURE_FAILED')");
  assert.equal(await evaluate('window.rollbackStarts'), 2);
  await edit(() => write('rollback', 'main.js', `export default { start() { window.recovered = true } }`), 'window.recovered');
  await edit(() => install('bad-cleanup', 'bad-cleanup', `export default {
    start(ctx) {
      window.badCleanupStarted = true;
      ctx.onCleanup(() => { throw new Error('CLEANUP_FAILED') });
    }
  }`), 'window.badCleanupStarted');
  await edit(() => write('bad-cleanup', 'main.js', 'export default { start() { window.unsafeTakeover = true } }'),
    "window.__plug.getState().pluginErrors['bad-cleanup']?.includes('cleanup failed')");
  assert.equal(await evaluate('!!window.unsafeTakeover'), false);
  await edit(() => install('failed-install', 'failed-install', `export default {
    start() {
      window.failedInstallStarts = (window.failedInstallStarts || 0) + 1;
      throw Error('FAILED_INSTALL');
    }
  }`), "window.__plug.getState().pluginErrors['failed-install']?.includes('FAILED_INSTALL')");
  await sleep(800);
  assert.equal(await evaluate('window.failedInstallStarts'), 1, 'one attempt for an unchanged failed install');
  assert.equal((await evaluate("window.__plug.reloadPlugin('failed-install')")).status, 'failed');
  assert.equal(await evaluate('window.failedInstallStarts'), 2, 'explicit retry attempts unchanged code');

  await edit(() => install('ownership-folder', 'audit/owner', `export default {
    start(ctx) { window.ownedPlugin = ctx; window.ownerStarts = (window.ownerStarts || 0) + 1; }
  }`), "window.ownedPlugin?.pluginId === 'audit/owner'");
  await evaluate("window.ownedPlugin.storage.set('owned value')");
  const ownership = `window.__plug.getState().mods.plugins.find(plugin => plugin.name === 'ownership-folder')`;
  const ownerUrl = await evaluate(`${ownership}.url`);
  for (const id of [123, null, false, [], {}, '', '  ']) {
    await edit(() => write('ownership-folder', 'mod.json', JSON.stringify({ id })),
      `${ownership}?.error?.includes('Expected a nonblank plugin ID')`);
    assert.equal(await evaluate(`${ownership}.id`), 'audit/owner');
    assert.equal(await evaluate(`${ownership}.url`), ownerUrl);
    assert.equal(await evaluate('window.ownedPlugin.signal.aborted'), false);
  }
  await edit(() => write('ownership-folder', 'mod.json', '{"id":"audit/owner"}'), `${ownership}?.error === null`);
  assert.equal(await evaluate(`${ownership}.url`), ownerUrl);
  assert.equal(await evaluate('window.ownerStarts'), 1);
  assert.equal(await evaluate('window.ownedPlugin.storage.get()'), 'owned value');
  await edit(() => write('ownership-folder', 'mod.json', '{}'), "window.ownedPlugin?.pluginId === 'ownership-folder'");
  assert.equal(await evaluate('window.ownerStarts'), 2);
  assert.equal(await evaluate('window.ownedPlugin.storage.get().then(value => value === undefined)'), true);
  await host.close();
  host = await launchApp(run);
  await wait('!!window.first && !!window.second');
  assert.deepEqual(await evaluate('Promise.all([window.first.storage.get(), window.second.storage.get()])'), ['first', 'second']);
  assert.deepEqual(await evaluate("[window.first.getSetting('alpha'), window.second.getSetting('beta')]"), [1, 2]);
  console.log(JSON.stringify(report, null, 2));
} finally {
  try {
    await host?.close();
  } finally {
    if (core) await stopIsolatedCore(run);
  }
}
