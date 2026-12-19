import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { plan } from '../packages/default-bundle/mods/mod-compat/importer.js';
import { publish } from '../packages/default-bundle/mods/mod-compat/publish.js';
import { connectSessionPeer } from './session-test-peer.mjs';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore, sleep } from './lib-run.mjs';

// Run from app with the herdr-app root and optionally a read-only DZ-3337 Tickets folder.
const run = prepareRun({ prefix: 'plug-cards' });
const peer = prepareRun({ prefix: 'plug-cards-peer' });
run.env.PLUG_BACKGROUND_TEST = '1';
const root = path.resolve(process.argv[2]);
const mods = path.join(root, 'mods');
const source = { root, mods, plugin: fs.readdirSync(mods) };
const readText = (file) => fs.readFileSync(file, 'utf8');
const result = await plan({ readText }, source, 'plugin', 'multiagent-git', (file) =>
  readText(path.resolve('packages/default-bundle/mods/mod-compat', file)),
);
for (const folder of ['data', 'mods', 'layouts', 'themes'])
  fs.mkdirSync(path.join(run.appHome, folder), { recursive: true });
const token = 'card-test';
fs.writeFileSync(
  path.join(run.appHome, 'settings.json'),
  JSON.stringify({
    enabledPlugins: [result.id],
    pluginSettings: { 'mod-compat': { importToken: token } },
  }),
);
publish(fs, path, { ...result, userHome: run.appHome, token });

function fixture(home, label) {
  const dir = path.join(home, 'My Drive', 'Obsidian', 'ObsidianMain', 'Tickets');
  const card = path.join(dir, 'DZ-3337');
  fs.mkdirSync(path.join(card, 'attachments'), { recursive: true });
  fs.writeFileSync(
    path.join(card, 'DZ-3337.md'),
    label + '\n\n![[Example One.png|200]]\n\n![[Example Two.png|200]]\n',
  );
  for (const image of ['Example One.png', 'Example Two.png'])
    fs.writeFileSync(
      path.join(card, 'attachments', image),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64',
      ),
    );
  return dir;
}
const local = process.argv[3] || fixture(run.runDir, 'Local');
const remote = fixture(peer.runDir, 'Peer');
let app;
try {
  const a = await startIsolatedCore(run),
    b = await startIsolatedCore(peer);
  assert.notEqual(a.manifest.coreId, b.manifest.coreId);
  connectSessionPeer(run, peer);
  app = await launchApp(run);
  console.log(run.runDir);
  const ev = (code) => app.cdp.evaluate(code);
  const wait = (code) => app.cdp.waitFor(code, { timeoutMs: 35000, label: code });
  await wait("!!window.__plug?.kernel.plugins.get('imported-multiagent-git')");
  await ev(`window.api=__plug.kernel.getApi();window.q=s=>document.querySelector(s);
    window.images=()=>[...document.querySelectorAll('[data-compat] img[src^="blob:"]')].filter(el=>el.naturalWidth).map(el=>el.src);
    window.host=__plug.kernel.plugins.get('imported-multiagent-git').ctx.host;
    window.copies=0;window.finished=0;const gate=new Promise(resolve=>window.releaseImages=resolve);const original=host.run;
    host.run=async (...args)=>{
      if(args[0]==='node' && args[1]?.[1]?.includes('fs.readFileSync(path).toString("base64")')){
        copies++; await gate; const result=await original(...args); finished++;return result;
      }
      return original(...args)
    };
    const prefix='compat:imported-multiagent-git:shared:multiagent-git.';
    localStorage.setItem(prefix+'settings',JSON.stringify({vaults:${JSON.stringify({ '': local, peer: remote })}}));
    localStorage.setItem(prefix+'editorView',JSON.stringify({mode:'Preview'})); true`);
  await wait("api.getState().world.machines.some(m=>m.name==='peer' && m.state==='connected')");
  for (const [name, machine, folder] of [
    ['DZ-3337 peer', 'peer', peer.workDir],
    ['Other', null, run.workDir],
    ['DZ-3337 local', null, run.workDir],
  ]) {
    await ev('api.spaceNew(' + JSON.stringify({ name, machine, folder }) + ')');
    await wait('api.getActiveContext().spaceEntry?.space.name===' + JSON.stringify(name));
  }
  await ev(`window.go=name=>api.selectSpace(api.helpers.listSpaces(api.getState().world).find(e=>e.space.name===name).key);
    [...document.querySelectorAll('.plug-tools .plug-btn')].find(el=>el.textContent.includes('Files & Git')).click()`);
  await wait("!!q('[data-gpui=workspace-obsidian]')");
  await ev("q('[data-gpui=workspace-obsidian]').click()");
  await wait('copies>0');
  await ev("go('Other')");
  await wait("api.getActiveContext().spaceEntry.space.name==='Other' && !!q('[data-gpui=obsidian-filter]')");
  await ev('releaseImages()');
  await wait('finished===2');
  await ev("go('DZ-3337 local')");
  await wait('images().length===2');
  assert.equal(await ev('copies'), 2);
  const first = await ev('images()');
  console.log('Local ready', await ev('copies'));
  await ev("go('Other')");
  await wait('images().length===0');
  await ev("go('DZ-3337 local')");
  await wait('images().length===2');
  assert.deepEqual(await ev('images()'), first, 'Same machine must reuse both attachments');
  await ev("go('DZ-3337 peer')");
  await wait('images().length===2 && !images().includes(' + JSON.stringify(first[0]) + ')');
  const second = await ev('images()');
  const before = await ev('copies');
  assert.equal(before, 4);
  assert.ok(second.every((url) => !first.includes(url)));
  console.log('Peer ready', before);
  for (const [name, expected] of [
    ['DZ-3337 local', first],
    ['DZ-3337 peer', second],
  ]) {
    const start = Date.now();
    await ev('go(' + JSON.stringify(name) + ')');
    await wait(
      'images().length===2 && !images().includes(' +
        JSON.stringify(name.endsWith('peer') ? first[0] : second[0]) +
        ')',
    );
    console.log(name, 'return ms', Date.now() - start, 'total transfers', await ev('copies'));
    assert.deepEqual(await ev('images()'), expected);
    if (!process.argv[3]) {
      const width = name.endsWith('peer') ? 680 : 1280;
      await app.cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(200);
      await wait('images().length===2');
      await app.cdp.screenshot(path.join(run.screensDir, 'cards-' + width + '.png'));
    }
  }
  await sleep(500);
  assert.equal(await ev('copies'), before);
} catch (e) {
  console.error(
    await app?.cdp.evaluate(
      `({ids:[...document.querySelectorAll('[data-gpui]')].map(e=>e.dataset.gpui).filter(id=>/^(markdown-|workspace-|obsidian-(filter|folder|choose))/.test(id)).slice(0,18),images:window.images?.().length,copies:window.copies,errors:__plug.kernel.getState().pluginErrors})`,
    ),
  );
  throw e;
} finally {
  await app?.close();
  await stopIsolatedCore(run);
  await stopIsolatedCore(peer);
}
