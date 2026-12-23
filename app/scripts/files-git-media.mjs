import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';
import { parseTable } from '../packages/default-bundle/mods/files-git/views/files-git/table-data.js';
import { relativePath } from '../packages/default-bundle/mods/files-git/views/files-git/browser-preview.js';
import { imageSize } from '../packages/default-bundle/mods/files-git/views/files-git/image-format.js';

assert.deepEqual(parseTable('a,"one,two","x\ny",,\n', ',').rows, [['a', 'one,two', 'x\ny', '', '']]);
assert.deepEqual(parseTable('a\t"one\ttwo"\t\n', '\t').rows, [['a', 'one\ttwo', '']]);
assert.equal(parseTable('"open', ',').malformed, true);
for (const unsafe of ['../x.png', '%2E%2E/test.css', 'https://example.invalid', '//remote', 'D:/path', 'dir\\..\\x'])
  assert.equal(relativePath(unsafe), null);
assert.equal(relativePath('./images/test%20one.png?b=1'), 'images/test one.png');
assert.throws(() => imageSize('png', new Uint8Array([1, 2, 3])), /Invalid/);
assert.throws(() => imageSize('svg', new TextEncoder().encode('<svg width="30000" height="30000"></svg>')), /dimensions/);

const run = prepareRun({ prefix: 'plug-media' });
run.env.PLUG_BACKGROUND_TEST = '1';
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git', 'html-observer'] }));
const observer = join(run.appHome, 'mods', 'html-observer');
fs.mkdirSync(observer, { recursive: true });
fs.writeFileSync(join(observer, 'mod.json'), JSON.stringify({ id: 'html-observer' }));
fs.writeFileSync(join(observer, 'main.js'), `
export default { activate(ctx) {
  window.observeHtml = () => ctx.views.html.observe(view => {
    if (view.owner !== 'files-git') return;
    window.currentHtml = view;
    view.listen(data => window.observedHtml = data);
    view.attach(\`
      const heading = document.querySelector('h1');
      const range = document.createRange();
      range.selectNodeContents(heading);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      onMessage(color => {
        if (color === 'scroll') return scrollTo(0, 300);
        heading.style.backgroundColor = color;
        send({ text: getSelection().toString(), color: getComputedStyle(heading).color,
          scroll: scrollY, highlight: heading.style.backgroundColor, count: window.runs, asset: window.asset,
          isolated: window.blocked && !window.plug && !window.require });
      });
      signal.addEventListener('abort', () => heading.style.backgroundColor = '');
    \`);
    view.send('yellow');
  });
} };`);
execFileSync('git', ['init', '-q'], {cwd:run.workDir, windowsHide:true});
const sample = (name, content) => fs.writeFileSync(join(run.workDir, name), content);
const csv = ['Zeta,"quoted, value","one\ntwo",', 'Alpha,3,4,5', ...Array.from({ length: 1200 }, (_, n) => 'Row-' + n + ',10,11,12')].join('\n');
sample('table.csv', csv);
sample('test.tsv', 'A\tB\tC\n1\t2\t3');
sample('app.js', 'window.asset = "Index"');
sample('index.html', '<h1>Index</h1><script src="app.js"></script>');
execFileSync('git', ['add', 'index.html', 'app.js'], { cwd: run.workDir, windowsHide: true });
sample('app.js', 'window.asset = "Working"');
const page = '<html><head><link rel="stylesheet" href="app.css"><meta http-equiv="refresh" content="0;url=https://example.invalid"></head>' +
  '<body><img src="./logo.png"><img src="../private.png"><script src="app.js"></script><script>window.runs=(window.runs||0)+1;try{parent.plug.bad=1}catch{window.blocked=true}</script><a href="https://example.invalid">Go</a><h1>Preview</h1></body></html>';
sample('index.html', page);
sample('app.css', 'h1 { color: rgb(1, 2, 3); } img { max-width: 100%; } body { min-height: 1800px }');
const png = new PNG({ width: 800, height: 550 });
for (let i = 0; i < png.data.length; i += 4) {
  png.data[i] = 47;
  png.data[i + 1] = (i / 4) % 255;
  png.data[i + 2] = 164;
  png.data[i + 3] = 174;
}
sample('logo.png', PNG.sync.write(new PNG({ width: 280, height: 100 })));
execFileSync('git', ['add', 'logo.png'], { cwd: run.workDir, windowsHide: true });
sample('logo.png', PNG.sync.write(png));
sample('huge.png', '');
fs.truncateSync(join(run.workDir, 'huge.png'), 17 * 1024 * 1024);
sample('viewer.md', '![Image preview](./logo.png)');
sample('broken.png', 'not an image');
sample('unsafe.svg', '<svg width="40" height="20" xmlns="http://www.w3.org/2000/svg"><script>parent.document.title="unsafe";</script><rect width="40" height="20" fill="red"/></svg>');
console.log(run.screensDir);
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  const wait = expr => cdp.waitFor('!!(' + expr + ')', { label: expr, timeoutMs: 13000 });
  const el = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const id = name => el('[data-files-id="' + name + '"]');
  async function click(target) {
    await wait(target);
    await ev(target + '.click()');
  }
  async function open(name) {
    if (await ev('!!' + id('explorer-list-back'))) await click(id('explorer-list-back'));
    await click(id('explorer-' + name));
  }
  async function capture(name) {
    for (const width of [1280, 680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
      await sleep(240);
      if (name === 'html') {
        for (const button of ['file-html-source', 'file-html-pane'])
          assert.ok(await ev(id(button) + '.scrollWidth <= ' + id(button) + '.clientWidth'));
      }
      await cdp.screenshot(join(run.screensDir, name + '-' + width + '.png'));
    }
  }
  await ev("window.plug.action('space.new',{name:'Media',folder:" + JSON.stringify(run.workDir) + "})");
  await click(el('[aria-label="Files & Git"]'));
  await click(id('workspace-explorer'));
  await open('table.csv');
  const table = el('[role="table"]');
  await wait(table + "?.textContent.includes('quoted, value')");
  assert.ok(await ev(table + ".querySelectorAll('[data-row]').length < 80"));
  await capture('table');
  await click(id('file-find-open'));
  const find = id('file-find-bar');
  await wait(find);
  for (const text of 'Row-1199') await cdp.send('Input.insertText', { text });
  await wait(find + ".textContent.includes('1 / 1')");
  assert.ok(await ev('document.activeElement === ' + find + '.querySelector("input")'));
  await wait(table + ".querySelector('[data-row=\"1201\"]')?.textContent.includes('Row-1199')");
  await click(id('file-find-close'));
  await ev(table + '.scrollTop = 0');
  await wait(table + ".querySelector('[data-row]')?.textContent.includes('Zeta')");
  await ev(table + '.scrollTop = 999999');
  await wait(table + ".querySelector('[data-row=\"1201\"]')?.textContent.includes('Row-1199')");
  await ev(table + '.scrollTop = 0');
  await wait(table + ".querySelector('[data-row]')?.textContent.includes('Zeta')");
  await click(el('[role="columnheader"] button'));
  await wait(table + ".querySelector('[data-row]')?.textContent.includes('Alpha')");
  const filter = el('[aria-label="Filter rows"]');
  const input = value => ev(`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(${filter},${JSON.stringify(value)}); ${filter}.dispatchEvent(new Event('input',{bubbles:true}))`);
  await input('Row-1199');
  await wait(table + ".querySelector('[data-row]')?.textContent.includes('Row-1199')");
  await input('');
  await wait(table + ".querySelector('[data-row]')?.textContent.includes('Alpha')");
  const handle = el('[role="table"] [role="separator"][aria-orientation="vertical"]');
  await ev(handle + '.focus()');
  const initialWidth = await ev(handle + '.ariaValueNow');
  await cdp.key('ArrowRight', 'ArrowRight', 39);
  await wait(handle + '.ariaValueNow == ' + (Number(initialWidth) + 10));
  const rect = await ev(handle + '.getBoundingClientRect().toJSON()');
  assert.ok(rect.width > 0);
  for (const [type, dx] of [['mousePressed', 0], ['mouseMoved', 45], ['mouseReleased', 45]])
    await cdp.send('Input.dispatchMouseEvent', { type, x: rect.x + 2 + dx, y: rect.y + 4, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await wait(handle + '.getBoundingClientRect().x > ' + (rect.x + 30));
  await click(id('table-Source'));
  await wait(id('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')?.textContent.includes('Zeta')");
  assert.equal(fs.readFileSync(join(run.workDir, 'table.csv'), 'utf8'), csv);
  await click(id('table-Table'));
  await open('test.tsv');
  await wait(table + "?.querySelectorAll('[role=cell]').length === 6");
  console.log('PASS tables');
  await open('logo.png');
  const image = el('[data-image-viewport] img');
  await wait(image + '?.naturalWidth === 800');
  await capture('image');
  await click(id('file-image-actual'));
  await wait(image + '.getBoundingClientRect().width === 800');
  const start = await ev(image + '.parentNode.getBoundingClientRect().toJSON()');
  const before = await ev(image + '.getBoundingClientRect().x');
  for (const [type, dx] of [['mousePressed', 0], ['mouseMoved', 10], ['mouseMoved', 55], ['mouseReleased', 55]])
    await cdp.send('Input.dispatchMouseEvent', { type, x: start.x + 80 + dx, y: start.y + 150, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await wait(image + '.getBoundingClientRect().x > ' + (before + 30));
  await click(id('file-image-fit'));
  await wait(image + '.getBoundingClientRect().width < 500');
  const point = await ev(image + '.getBoundingClientRect().toJSON()');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: point.x + 30, y: point.y + 30, deltaY: -100, deltaX: 0 });
  await wait(image + '.getBoundingClientRect().width > ' + point.width);
  await open('unsafe.svg');
  await wait(image + '?.naturalWidth === 40');
  assert.equal(await ev('document.title === "unsafe"'), false);
  await open('huge.png');
  await wait('document.body.textContent.includes("larger than 16 MiB")');
  await ev("window.released = []; window.realRevoke = URL.revokeObjectURL; URL.revokeObjectURL = url => { window.released.push(url); window.realRevoke(url); }");
  await open('broken.png');
  await wait('document.body.textContent.includes("Invalid or unsupported PNG")');
  await wait('window.released.length > 0');
  await ev('URL.revokeObjectURL = window.realRevoke');
  await wait(id('file-image-retry'));
  sample('broken.png', PNG.sync.write(new PNG({ width: 93, height: 45 })));
  await ev(id('file-image-retry') + '.click()');
  await wait(image + '?.naturalWidth === 93');
  await wait('!' + id('file-image-retry'));
  console.log('PASS images and retry after invalid content');
  // Record the system launch request without opening a real browser on the desktop.
  await ev(`{
    const host = window.__plug.kernel.plugins.get('files-git').ctx.host;
    const run = host.run;
    window.browserRequests = [];
    host.run = async (file, args, ...rest) => {
      if ((file === 'powershell' && args.at(-1).includes('Invoke-Item')) ||
          (file === 'sh' && args.includes('open-working-file') && args.includes('html'))) {
        window.browserRequests.push(args);
        return { code: 0, stdout: '', stderr: '' };
      }
      return run(file, args, ...rest);
    };
  }`);
  await open('index.html');
  const frame = el('iframe[sandbox]');
  await wait(frame + '?.srcdoc.includes("Preview")');
  const html = await ev(frame + '.srcdoc');
  assert.match(html, /data:image\/png;base64/);
  assert.doesNotMatch(html, /example.invalid|private.png|http-equiv="refresh"/i);
  assert.equal(await ev(frame + '.sandbox.value'), 'allow-scripts');
  await ev('window.stopHtml = window.observeHtml(); true');
  await wait('window.observedHtml?.text === "Preview"');
  assert.deepEqual(await ev('window.observedHtml'), { text: 'Preview', color: 'rgb(1, 2, 3)',
    scroll: 0, highlight: 'yellow', count: 1, asset: 'Working', isolated: true });
  await click(id('file-html-open'));
  await wait('window.browserRequests.length === 1');
  await capture('html');
  await ev(`{
    const open = window.open.bind(window);
    window.open = (...args) => window.mediaChild = open(...args);
    window.observedHtml = null;
  }`);
  await click(id('workspace-detach'));
  await wait('window.mediaChild?.document.querySelector("iframe[sandbox]")');
  await wait('window.observedHtml?.text === "Preview"');
  await click(id('workspace-dock').replace('document.', 'window.mediaChild.document.'));
  await wait(frame + '?.srcdoc.includes("Preview")');
  await wait('window.currentHtml && !window.currentHtml.signal.aborted');
  await ev("window.oldHtml = window.currentHtml; window.currentHtml.send('scroll')");
  await sleep(150);
  await ev("window.currentHtml.send('blue')");
  await wait('window.observedHtml?.scroll === 300');
  sample('index.html', page.replace('Preview', 'Updated'));
  await wait('window.observedHtml?.text === "Updated" && window.oldHtml.signal.aborted');
  assert.equal(await ev('window.observedHtml.scroll'), 300);
  await click(id('file-html-source'));
  await wait('!' + frame);
  await click(id('file-html-pane'));
  await click(id('file-html-source'));
  await sleep(500);
  assert.equal(await ev('!!' + frame), false);
  await click(id('explorer-diff-changes'));
  await click(id('diff-html-open'));
  await wait('window.browserRequests.length === 2');
  const launches = await ev('window.browserRequests');
  for (const args of launches) assert.ok(args.join(' ').includes(join(run.workDir, 'index.html')));
  console.log('PASS one-click browser requests from editor and diff');
  await click(id('preview-Base'));
  await wait('window.observedHtml?.text === "Index" && window.observedHtml.asset === "Index"');
  await click(id('preview-Target'));
  await wait('window.observedHtml?.text === "Updated" && window.observedHtml.asset === "Working"');
  await click(id('preview-diff'));
  await wait('!' + frame);
  await ev('window.stopHtml()');
  await click(id('workspace-explorer'));
  console.log('PASS HTML scripts, isolation, extension, refresh, cancellation and Git sides');
  await open('viewer.md');
  await click(id('markdown-Preview'));
  const attachment = el('[data-markdown]') + '?.shadowRoot?.querySelector("img[data-asset]")';
  await wait(attachment + '?.naturalWidth === 800');
  await click(attachment);
  await wait(image + '?.naturalWidth === 800');
  await capture('overlay');
  await click(id('files-git-image-actual'));
  await wait(image + '.getBoundingClientRect().width === 800');
  await click(id('files-git-image-zoom-out'));
  await wait(image + '.getBoundingClientRect().width < 800');
  // Capture the actual Canvas output without writing the user's system clipboard.
  await ev('navigator.clipboard.write = async items => { const blob = await items[0].getType("image/png");' +
    'const bitmap = await createImageBitmap(blob); window.copiedWidth = bitmap.width; bitmap.close(); }');
  await click(id('files-git-image-copy'));
  await wait('window.copiedWidth === 800');
  assert.equal(await ev("window.__plug.getState().toasts.some(t => t.title === 'Image copied')"), false);
  await ev('delete navigator.clipboard.write');
  const downloadPath = join(run.runDir, 'downloads');
  fs.mkdirSync(downloadPath);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath });
  await click(id('files-git-image-download'));
  const downloaded = join(downloadPath, 'logo.png');
  for (let n = 0; n < 50 && !fs.existsSync(downloaded); n++) await sleep(100);
  assert.deepEqual(fs.readFileSync(downloaded), fs.readFileSync(join(run.workDir, 'logo.png')));
  await click(id('files-git-image-close'));
  await wait('!' + image);
  console.log('PASS image overlay');
  await open('logo.png');
  await click(id('explorer-diff-changes'));
  await wait(id('git-diff-image-0') + '?.querySelector("img")?.naturalWidth === 280');
  await wait(id('git-diff-image-1') + '?.querySelector("img")?.naturalWidth === 800');
  await capture('comparison');
  console.log('PASS Git index image comparison');
} catch (error) {
  await host?.cdp.screenshot(join(run.screensDir,'error.png'));
  console.error(await host?.cdp.evaluate('[window.mediaChild?.document?.body?.innerText?.slice(-400), window.currentHtml?.signal?.aborted, window.observedHtml,document.body.innerText.slice(-300)]'));
  console.error(host?.getOutput().err.slice(-1100));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
