import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { prepareRun, launchApp, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-size-control' });
const input = join(run.runDir, 'input.bin');
const child = `
  process.stdin.setRawMode(true);
  process.stdin.on('data', data => {
    if (data.toString() === 's') process.stdout.write('\\x1b[?2048h');
    else require('node:fs').appendFileSync(${JSON.stringify(input)}, data);
  });
  process.stdout.write('ready');
`;
const hosts = [];
let core;
try {
  core = await startIsolatedCore(run);
  async function viewer(second) {
    const appHome = second ? join(run.runDir, 'observer') : run.appHome;
    if (second) {
      fs.mkdirSync(appHome);
      fs.writeFileSync(join(appHome, 'isolation.json'), JSON.stringify({ ...core.manifest, appHome }));
    }
    const host = await launchApp({ ...run, appHome }, { mode: second ? 'observer' : 'first',
      userDataDir: join(appHome, 'user-data'), windowState: join(appHome, 'window.json') });
    hosts.push(host);
    const page = host.cdp;
    await page.waitFor('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
    if (!second) await page.evaluate(`window.plug.action('space.new',${JSON.stringify({
      name: 'Geometry', folder: run.workDir, argv: [process.execPath, '-e', child],
    })})`);
    await page.evaluate(`window.k=__plug.kernel; window.addr=()=>k.getActiveContext().address;
      window.rec=()=>k.manager.records.get(addr()); true`);
    await page.waitFor("rec()?.surface?.element.textContent.includes('ready')", { label: 'attached child' });
    assert.equal(await page.evaluate('rec().streamMeta.sizeControl'), true, 'requires negotiated size_control');
    return page;
  }
  const first = await viewer(false);
  const second = await viewer(true);
  assert.equal(await first.evaluate('addr()'), await second.evaluate('addr()'));
  const both = async (cols, rows) => {
    for (const page of [first, second]) await page.waitFor(
      `rec().surface.cols === ${cols} && rec().surface.rows === ${rows}`, { label: 'both grids ' + cols + 'x' + rows });
  };
  const reports = () => [...(fs.existsSync(input) ? fs.readFileSync(input, 'latin1') : '')
    .matchAll(/\x1b\[48;(\d+);(\d+);\d+;\d+t/g)].map(m => [+m[2], +m[1]]);
  const expected = [];
  const expectReport = async (cols, rows) => {
    expected.push([cols, rows]);
    for (const until = Date.now() + 4000; Date.now() < until && reports().length < expected.length;) await sleep(50);
    await sleep(150);
    assert.deepEqual(reports(), expected);
  };
  await second.evaluate('window.plug.focusStream(addr(),true)');
  await second.evaluate('window.plug.resizeStream(addr(),93,27)');
  await both(93, 27);
  await second.evaluate('window.plug.sendInput(addr(),[115])');
  await expectReport(93, 27);
  await first.evaluate('window.plug.resizeStream(addr(),79,23)');
  await sleep(250);
  await both(93, 27);
  await first.evaluate('window.plug.focusStream(addr(),true)');
  await both(79, 23);
  await expectReport(79, 23);
  await first.evaluate('window.plug.resizeStream(addr(),106,31)');
  await both(106, 31);
  await expectReport(106, 31);
  console.log(run.runId, 'Both viewers followed the leader with one report per geometry', reports());
} finally {
  for (const host of hosts.reverse()) await host.close();
  if (core) stopIsolatedCore(run);
}
