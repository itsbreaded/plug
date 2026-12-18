import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { appDir, hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-structure' });
run.env.PLUG_BACKGROUND_TEST = '1';
const packaged = process.argv[2];
const cli = (...args) => JSON.parse(execFileSync(process.argv[3] || process.execPath, [
  ...(process.argv[3] ? [] : [join(appDir, 'out/main/automation-cli.js')]), '--app-home', run.appHome, '--json', ...args,
], { env: run.env, windowsHide: true, timeout: 15000, encoding: 'utf8' })).result;
await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run, { packaged });
  const ev = code => host.cdp.evaluate(code);
  const wait = code => host.cdp.waitFor(code, { label: code, timeoutMs: 10000 });
  await ev('window.k=__plug.kernel; window.api=k.getApi(); window.ctx=()=>k.getActiveContext(); true');
  const argv = [process.execPath, '-e', 'process.stdin.resume()'];
  const action = (name, args) => ev(`plug.action('${name}', ${JSON.stringify({ argv, folder: run.workDir, ...args })})`);
  for (const kind of ['space', 'tab', 'menu']) {
    const first = await action('space.new', { name: kind });
    const { spaceId, tabId, paneId } = first;
    await ev(`k.focusPane('${spaceId}','${tabId}','${paneId}'); window.beforeSplit=ctx().spaceEntry; true`);
    const other = await action('pane.split', { spaceId, tabId, paneId, direction: 'right' });
    await wait('ctx().spaceEntry.space.tabs[0].root.type !== "block"');
    if (kind === 'space') {
      const params = JSON.stringify({ spaceId, tabId, a: paneId, b: other.paneId });
      const order = id => wait(`document.querySelector('[data-plug-pane-id]')?.dataset.plugPaneId === '${id}'`);
      const raw = await ev('ctx().tabEntry.tab.root');
      await ev(`k.setWeights(ctx().tabEntry.tabKey, {'${paneId}':2,'${other.paneId}':1}); true`);
      await assert.rejects(ev(`plug.action('pane.swap',${params})`), /unknown action/);
      assert.equal((await ev(`api.action('pane.swap',{...${params}, b:'gone'})`)).ok, false);
      assert.equal((await ev(`api.action('pane.swap',${params})`)).ok, true);
      await order(other.paneId);
      assert.equal(await ev(`k.getState().view.weights[ctx().tabEntry.tabKey+':${other.paneId}']`), 2);
      cli('pane','swap','--pane',paneId,'--target-id',other.paneId);
      await order(paneId);
      await ev("api.dispatchAction('pane.swap:right')");
      await order(other.paneId);
      await ev(`api.movePane(ctx().tabEntry.tabKey,'${paneId}','${other.paneId}','center')`);
      await order(paneId);
      await ev("plug.action('world.refresh')");
      assert.deepEqual(await ev('ctx().tabEntry.tab.root'), raw);
    }
    await assert.rejects(ev('api.spaceClose(beforeSplit)'), /membership changed/);
    assert.equal(cli('pane','list').length, 2);
    for (const verb of ['kill', 'rm']) {
      const response = hcCommand([verb, other.terminal.address, '--json'], run.env);
      assert.equal(response.status, 0, response.stderr);
    }
    await wait('ctx().spaceEntry.space.omitted?.length === 1');
    if (kind === 'menu') await ev('api.spaceClose(ctx().spaceEntry)');
    else {
      const result = cli(kind, 'close', '--' + kind, kind === 'space' ? spaceId : tabId);
      assert.deepEqual(result.cleanupFailures, []);
    }
    await wait('!ctx().spaceEntry');
    assert.equal(cli('space', 'list').length, 0);
  }
  console.log('PASS guarded close and partially visible Spaces and Tabs', run.runId);
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
