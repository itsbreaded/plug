// Real isolated hc peers. Hold selected responses to prove independent progress.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore, sleep } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-files-slow' });
const remote = prepareRun({ prefix: 'plug-files-origin' });
run.env.PLUG_BACKGROUND_TEST = '1';
const write = (file, data) => writeFileSync(join(run.workDir, file), data);
writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
const git = (...args) => execFileSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=Test',
  '-c', 'commit.gpgsign=false', ...args], { cwd: run.workDir, windowsHide: true });
git('init','-q','-b','work');
write('change.txt','old content\n');
git('add','change.txt');
git('commit','-qm','base');
git('branch','base');
git('branch','--set-upstream-to=base');
write('change.txt','new content\n');
function image(file, width) {
  const png = new PNG({ width, height: 160 });
  png.data.fill(240);
  write(file, PNG.sync.write(png));
}
image('slow.png', 300);
image('fast.png', 100);
write('Guide.md', ['# Read first','![slow](slow.png)','![fast](fast.png)','![again](fast.png)',
  '![missing](later.png)', '[Child](Child.md)', ...Array.from({length:100},(_,i)=>'Paragraph '+i)].join('\n\n'));
write('Child.md','# Linked text\n\n![slow](slow.png)');
write('page.html','<h1>Remote preview</h1><img src="slow.png"><img src="fast.png">' +
  '<script>window.runs=(window.runs||0)+1</script>');
let core, peer, host;
try {
  core = await startIsolatedCore(run);
  peer = await startIsolatedCore(remote);
  assert.notEqual(core.manifest.coreId,peer.manifest.coreId);
  connectSessionPeer(run,remote,{ delayMs: 45 });
  host = await launchApp(run);
  const { cdp } = host;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor('!!('+code+')',{label:code,timeoutMs:22000});
  const id = name => 'document.querySelector(\'[data-files-id="'+name+'"]\')';
  const click = async code => { await wait(code); await ev(code+'.click()'); };
  await wait('window.__plug?.kernel.plugins.has("files-git")');
  await ev('window.k=__plug.kernel;true');
  await wait('k.getState().world.machines.some(m=>m.name==="peer" && m.connected)');
  await ev(`{
    const host=k.plugins.get('files-git').ctx.host, run=host.run, spawn=host.spawn;
    window.holds=new Map();window.calls=[];window.cancels=0;
    window.hold=key=>new Promise(r=>holds.set(key,()=>{holds.delete(key);r()}));
    host.run=async (...params)=>{
      const result=await run(...params);
      if(params[0]==='hc' && params[1].includes('rev-list') && !window.tracked){
        window.tracked=true; await hold('git');
      }
      return result;
    };
    host.spawn=async (...params)=>{
      const child=await spawn(...params);
      if(params[0]!=='hc'||!params[1].at(-1).includes('Get-Stamp')) return child;
      const name=params[1].at(-1).match(/(slow|fast|later)[.]png/)[0];
      calls.push(name);
      const gate=window.gate;
      if(name!==gate) return child;
      const pending=hold(name);
      return {...child, end:()=>child.end(), cancel(){cancels++;holds.get(name)?.();return child.cancel()},
        completed:Promise.all([child.completed,pending]).then(([result])=>result)};
    };window.gate='slow.png';
  } true`);
  await ev('k.getApi().spaceNew('+JSON.stringify({ machine:'peer',name:'Slow',folder:run.workDir })+')');
  await wait("k.getActiveContext()?.address?.startsWith('peer/')");
  await click('document.querySelector(\'[aria-label="Files & Git"]\')');
  await click(id('workspace-source-control'));
  await wait("holds.has('git')");
  await click(id('source-changes-change.txt'));
  await wait(id('git-diff-rows')+"?.shadowRoot?.textContent.includes('new')");
  await ev("holds.get('git')()");
  console.log('PASS working tree and diff before upstream history');
  await click(id('workspace-explorer'));
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  await click(id('explorer-Guide.md'));
  await wait(id('markdown-Preview'));
  await ev("k.setPluginSetting('files-git','markdownMode','Preview')");
  await ev(`window.note=()=>document.querySelector('[data-markdown]');window.find=s=>note()?.shadowRoot?.querySelector(s);true`);
  await wait("find('h1')?.textContent==='Read first'");
  console.log('Markdown text at', elapsed(), 'ms');
  await wait("holds.has('slow.png')");
  await wait("find('img[alt=fast]')?.naturalWidth===100 && find('img[alt=again]')?.naturalWidth===100");
  console.log('Fast image at', elapsed(), 'ms, slow image still held');
  assert.equal(await ev("calls.filter(n=>n==='fast.png').length"),1);
  assert(await ev("!!find('[data-image-slot]:empty')"));
  await wait("find('[data-retry]')");
  console.log('Captures', run.screensDir);
  for (const width of [680, 1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    await cdp.screenshot(join(run.screensDir, 'progress-' + width + '.png'));
  }
  image('later.png',50);
  await click("find('[data-retry]')");
  await wait("find('img[alt=missing]')?.naturalWidth===50");
  console.log('PASS text, individual images, deduplication and retry before slow image');
  await ev("note().scrollTop=1200;window.anchorY=()=>find('article').lastElementChild.getBoundingClientRect().top;true");
  const top = await ev('anchorY()');
  assert(await ev("holds.has('slow.png')"));
  await ev("gate=null; holds.get('slow.png')()");
  await wait("find('img[alt=slow]')?.naturalWidth===300");
  const delta = await ev('anchorY()')-top;
  assert(Math.abs(delta)<2,'scroll moved by '+delta);
  console.log('PASS preserved scroll anchor, delta', delta, 'px');
  image('slow.png', 220);
  await ev("gate='slow.png';note().scrollTop=0;true");
  await click("find('a[data-note]')");
  await wait("find('h1')?.textContent==='Linked text' && holds.has('slow.png')");
  await click("find('article button')");
  await wait("find('h1')?.textContent==='Read first' && cancels>0");
  await wait("find('img[alt=slow]')?.naturalWidth===300");
  await wait("holds.has('slow.png')");
  await ev("gate=null;holds.get('slow.png')()");
  await wait("find('img[alt=slow]')?.naturalWidth===220");
  console.log('PASS navigation cancellation and cached preview during revalidation');
  await ev(`window.gate='slow.png';window.pageReports=[];
    window.stopHtml=k.plugins.get('files-git').ctx.views.html.observe(view=>{
      if(view.owner!=='files-git')return;
      view.listen(msg=>pageReports.push(msg));
      view.attach("const report=()=>send([document.querySelector('h1').textContent,window.runs,...Array.from(document.images,i=>i.naturalWidth)]);document.addEventListener('load', report, true);report()");
    });true`);
  await click(id('explorer-list-back'));
  await click(id('explorer-page.html'));
  await wait("holds.has('slow.png') && pageReports.some(r=>r[0]==='Remote preview' && r[2]===0 && r[3]===100)");
  await ev("gate=null;holds.get('slow.png')()");
  await wait("pageReports.some(r=>r[2]===220 && r[3]===100)");
  assert(await ev("pageReports.every(r=>r[1]===1)"));
  await ev('stopHtml()');
  console.log('PASS remote HTML stays mounted as each image arrives');
} catch (error) {
  console.error(await host?.cdp.evaluate("[window.calls,window.cancels,document.body.innerText.slice(-420),window.find?.('article')?.innerHTML.slice(0,500)]"));
  throw error;
} finally {
  await host?.close();
  if (core) stopIsolatedCore(run);
  if (peer) stopIsolatedCore(remote);
}
