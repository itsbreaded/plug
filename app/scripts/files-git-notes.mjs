import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-git-notes' });
run.env.PLUG_BACKGROUND_TEST = '1';
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
fs.mkdirSync(join(run.workDir, '.obsidian'), { recursive: true });
execFileSync('git', ['init', '-q'], { cwd: run.workDir, windowsHide: true });
const png = new PNG({ width: 24, height: 24 });
png.data.fill(255);
fs.writeFileSync(join(run.workDir, 'pixel.png'), PNG.sync.write(png));
fs.writeFileSync(join(run.workDir, 'TEST-123.HTM'), '<h1>HTML card</h1>');
fs.writeFileSync(join(run.workDir, 'Child.md'), '# Linked note\n\nEmbedded text\n\n![[Guide]]');
fs.writeFileSync(join(run.workDir, 'TEST-123.md'), '# First ticket\n\nFirst line\nSecond line');
fs.writeFileSync(join(run.workDir, 'TEST-456.md'), '# Second ticket');
fs.writeFileSync(join(run.workDir, 'Guide.md'), [
  '---','title: Notes','---','','# Example','','[[Child|Read more]]','',
  '> [!NOTE] Callout','> Description','','- [x] Done','','| Hello |','| --- |','| World |','',
  'Math $x^2$ and a footnote[^1]','','~~~js','const x = 1;','~~~','',
  '~~~mermaid','graph TD',' A-->B','~~~','','~~~mermaid','graph TD',' A-->','~~~','',
  '![Sample](pixel.png)','','![[Child]]','','![[Absent]]','','[^1]: Reference','',
  '<script>window.markdownUnsafe = true</script>','','[unsafe](javascript:alert(1))','',
  '<img src=x onerror="window.markdownUnsafe=true">','',
].join('\n'));
console.log(run.screensDir);
let core, host;
const root = "document.querySelector('[data-markdown]')?.shadowRoot";
const find = selector => root + '?.querySelector(' + JSON.stringify(selector) + ')';
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 16000 });
  const click = async expression => {
    await wait(expression);
    await cdp.evaluate(expression + '.click()');
  };
  const select = id => 'document.querySelector(\'[data-files-id="' + id + '"]\')';
  await cdp.evaluate("window.plug.action('space.new',{name:'TEST-123',folder:" + JSON.stringify(run.workDir) + "})");
  await cdp.evaluate("window.__plug.kernel.setPluginSetting('files-git', 'vaults', " +
    JSON.stringify({ '': run.workDir }) + ')');
  await click('document.querySelector(\'[aria-label="Files & Git"]\')');
  await click(select('workspace-explorer'));
  await click(select('explorer-Guide.md'));
  await wait(select('markdown-Preview'));
  await cdp.evaluate("window.__plug.kernel.setPluginSetting('files-git', 'markdownMode', 'Preview')");
  await wait(find('.embed'));
  await wait(find('.diagram svg'));
  await wait(find('img') + '?.naturalWidth');
  for (const selector of ['[data-callout]', '.shiki', '.katex', '.footnotes', 'input:checked',
    'code[data-fallback]', '[data-note]', 'table th']) assert.ok(await cdp.evaluate('!!' + find(selector)), selector);
  const text = await cdp.evaluate(find('article') + '.innerText');
  for (const value of ['title', 'Notes', 'Hello', 'Read more', 'Embedded text', 'Circular embed', 'Absent'])
    assert.ok(text.includes(value), value);
  assert.equal(await cdp.evaluate('!!window.markdownUnsafe || !!' + find('script,[onerror],[href^="javascript:"]')), false);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    await cdp.screenshot(join(run.screensDir, 'notes-' + width + '.png'));
  }
  await cdp.evaluate(`{
    const open = window.open.bind(window);
    window.open = (...args) => window.notesChild = open(...args);
  }`);
  const child = expression => expression.replace('document.', 'window.notesChild?.document?.');
  for (let i = 0; i < 2; i++) {
    await click(select('workspace-detach'));
    await wait(child(find('article > h1')) + "?.textContent === 'Example'");
    await wait(child(find('.diagram svg')));
    assert.equal(await cdp.evaluate("window.notesChild.getComputedStyle(" + child(find('article')) + ").paddingTop"), '12px');
    await click(child(find('[data-note]')));
    await wait(child(find('article > h1')) + "?.textContent === 'Linked note'");
    await click(child(find('article > button')));
    await wait(child(find('article > h1')) + "?.textContent === 'Example'");
    if (i) {
      await cdp.evaluate('window.notesChild.close()');
      const launcher = 'document.querySelector(\'[aria-label="Files & Git"]\')';
      await wait('notesChild.closed && ' + launcher + ".ariaPressed === 'false'");
      await click(launcher);
      await wait('!notesChild.closed && ' + child(find('article > h1')) + "?.textContent === 'Example'");
    }
    await click(child(select('workspace-dock')));
    await wait(find('article > h1') + "?.textContent === 'Example'");
    await wait('window.notesChild.closed');
  }
  console.log('PASS: Markdown preview survives repeated detach, dock and native close');
  await click(find('[data-note]'));
  await wait(find('article > h1') + "?.textContent === 'Linked note'");
  await click(find('article > button'));
  await wait(find('article > h1') + "?.textContent === 'Example'");
  console.log('PASS: rich Markdown, sanitization, wiki links, images, nested notes and fallbacks');
  await click(select('file-find-open'));
  await wait(select('file-find-bar') + '?.querySelector("input")');
  const input = select('file-find-bar') + '.querySelector("input")';
  for (const text of 'Embedded text') {
    await cdp.send('Input.insertText', { text });
    assert.ok(await cdp.evaluate('document.activeElement === ' + input));
  }
  await wait(find('mark[data-match]') + "?.textContent === 'Embedded text'");
  await click(select('file-find-close'));
  await cdp.evaluate('window.__plug.setSettings({ theme: "light" })');
  await wait(find('article.light'));
  const diagramColors = () => cdp.evaluate('[' + [
    ['.diagram','backgroundColor'], ['.diagram text','fill'], ['.diagram .flowchart-link','stroke'], ['.shiki span','color'],
  ].map(([selector,key]) => 'getComputedStyle(' + find(selector) + ').' + key).join(',') + ']');
  const light = await diagramColors();
  await cdp.evaluate('window.__plug.setSettings({ theme: "dark" })');
  await wait(find('article:not(.light)'));
  (await diagramColors()).forEach((value, i) => assert.notEqual(value, light[i]));
  const preview = "document.querySelector('[data-markdown]')";
  await cdp.evaluate(preview + '.scrollTop = 145');
  await click(select('markdown-Source'));
  await wait(select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')");
  await click(select('markdown-Preview'));
  await wait(preview + '?.scrollTop === 145');
  console.log('PASS: visible-text search, theme switch, source/preview scroll position');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await click(select('workspace-expand'));
  const cogwheel = select('workspace-settings') + "?.querySelector('span[style*=mask]')";
  await wait(cogwheel + "?.style.mask.includes('lucide-settings')");
  await click(select('workspace-settings'));
  await click(select('settings-close'));
  const shortcut = async () => {
    await cdp.evaluate(select('files-git') + '.focus()');
    await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  };
  await click(select('markdown-Split'));
  await wait(select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')");
  await wait(find('.diagram svg'));
  await cdp.screenshot(join(run.screensDir, 'split.png'));
  await shortcut();
  const shadow = select('git-file-source') + '.shadowRoot';
  await wait(shadow + ".activeElement?.matches('.find-widget textarea')");
  for (const text of 'Example') await cdp.send('Input.insertText', { text });
  await wait(shadow + ".activeElement?.value === 'Example'");
  await cdp.key('Escape', 'Escape', 27);
  await click(select('markdown-Preview'));
  await click(select('workspace-expand'));
  console.log('PASS: simultaneous source and Markdown panes');
  // An explicit Source preference in Explorer must not affect new Markdown cards.
  await click(select('markdown-Source'));
  const source = select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')";
  await wait(source);
  const explorerMode = "window.__plug.kernel.getPluginSetting('files-git', 'markdownMode')";
  assert.equal(await cdp.evaluate(explorerMode), 'Source');
  const space = 'window.__plug.kernel.getActiveContext().spaceEntry.key';
  const first = JSON.stringify(await cdp.evaluate(space));
  const markdownTab = select('workspace-obsidian');
  assert.equal(await cdp.evaluate(markdownTab + '.title'), 'Markdown');
  assert.equal(await cdp.evaluate(markdownTab + ".getAttribute('aria-label')"), 'Markdown');
  await click(markdownTab);
  await cdp.evaluate("window.__plug.kernel.getApi().spaceNew({name:'Notes',folder:" + JSON.stringify(run.workDir) + "})");
  await wait(space + ' !== ' + first);
  const chooseFile = select('obsidian-card');
  await wait(chooseFile + "?.innerText.trim() === 'Choose a file'");
  assert.equal(await cdp.evaluate(chooseFile + '.title'), 'Choose a file');
  assert.equal(await cdp.evaluate(chooseFile + ".getAttribute('aria-label')"), 'Choose a file');
  await cdp.evaluate('window.__plug.kernel.selectSpace(' + first + ')');
  await wait(space + ' === ' + first);
  const other = join(run.workDir, 'other');
  fs.mkdirSync(other);
  await cdp.evaluate("window.__plug.kernel.getApi().spaceNew({name:'TEST-456',folder:" + JSON.stringify(other) + "})");
  await wait(space + ' !== ' + first);
  await wait(select('obsidian-card') + "?.innerText.includes('TEST-456')");
  await cdp.evaluate('window.__plug.kernel.selectSpace(' + first + ')');
  await wait(select('obsidian-card') + "?.innerText.includes('TEST-123')");
  await wait(find('h1') + "?.textContent === 'First ticket'");
  await wait(find('p br'));
  await click(select('workspace-expand'));
  await wait(select('workspace-toolbar') + '.contains(' + select('file-find-open') + ')');
  await cdp.screenshot(join(run.screensDir, 'markdown-wide.png'));
  await click(select('workspace-expand'));
  await wait(select('file-find-open') + ' && !' + select('workspace-toolbar') + '.contains(' + select('file-find-open') + ')');
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await wait(find('p br'));
    await cdp.screenshot(join(run.screensDir, 'markdown-cards-' + width + '.png'));
  }
  await shortcut();
  await wait(select('file-find-bar'));
  for (const id of ['workspace-toolbar', 'file-find-bar']) {
    assert.equal(await cdp.evaluate('getComputedStyle(' + select(id) + ').borderBottomWidth'), '0px');
  }
  for (const text of 'ticket') await cdp.send('Input.insertText', { text });
  await wait(find('mark[data-match]') + "?.textContent === 'ticket'");
  assert.ok(await cdp.evaluate('document.activeElement === ' + input));
  await cdp.key('Escape', 'Escape', 27);
  await wait('!' + select('file-find-bar'));
  await click(select('workspace-more'));
  await click(select('more-settings'));
  await click(select('settings-close'));
  console.log('PASS: settings cogwheel and narrow More menu');
  await click(select('markdown-Source'));
  await wait(source);
  await click(select('markdown-Preview'));
  await wait(find('p br'));
  assert.equal(await cdp.evaluate(explorerMode), 'Source');
  console.log('PASS: Markdown defaults to Preview on ticket return and preserves Explorer mode');
  await click(select('obsidian-card'));
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await wait("document.querySelector('[data-files-git] input[placeholder=\"Filter files\"]')");
    await cdp.screenshot(join(run.screensDir, 'markdown-filter-' + width + '.png'));
  }
  await click(select('obsidian-TEST-123.HTM'));
  await wait("document.querySelector('iframe[sandbox]')?.srcdoc.includes('HTML card')");
  await click(select('file-html-source'));
  await wait(source);
  assert.equal(await cdp.evaluate(explorerMode), 'Source');
  console.log('PASS: Markdown opens HTML without changing ticket matching or Explorer preferences');
} catch (error) {
  console.error(await host?.cdp.evaluate(find('article') + '?.innerHTML.slice(-1200)'));
  console.error(await host?.cdp.evaluate('document.body.innerText.slice(-420)'));
  console.error(host?.getOutput().err.slice(-900));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
