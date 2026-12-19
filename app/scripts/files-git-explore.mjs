import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-explore' });
run.env.PLUG_BACKGROUND_TEST = '1';
const write = (name, text) => fs.writeFileSync(join(run.workDir, name), text);
execFileSync('git', ['init', '-q'], { cwd: run.workDir, windowsHide: true });
write('main.ts', "import { square } from './math tools';\nfunction example() { return square(3); }\nexample();");
write('math tools.ts', '// calculation\nexport function square(x: number) { return x * x; }');
console.log(run.screensDir);
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run);
  const { cdp } = host;
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 8000 });
  const select = id => `document.querySelector('[data-files-id="${id}"]')`;
  const click = async selector => { await wait(selector); await cdp.evaluate(selector + '.click()'); };
  const ctrl = (key, shift = false) => cdp.key(key, 'Key' + key.toUpperCase(), key.toUpperCase().charCodeAt(0),
    { modifiers: shift ? 10 : 2, ctrlKey: true, shiftKey: shift });
  await cdp.evaluate("window.plug.action('space.new',{name:'Explore',folder:" + JSON.stringify(run.workDir) + "})");
  await wait('window.__plug.kernel.getActiveContext().address');
  await click(`document.querySelector('button[aria-label="Files & Git"]')`);
  await click(select('workspace-explorer'));
  await click(select('explorer-main.ts'));
  const root = select('git-file-source') + '?.shadowRoot';
  const lines = root + "?.querySelector('.view-lines')?.textContent";
  await wait(lines + "?.includes('example')");
  await cdp.evaluate(`(async () => {
    window.engine = await import(performance.getEntriesByType('resource').find(e => e.name.includes('/engine.js')).name);
    window.current = () => engine.editor.getEditors().find(e => e.getDomNode()?.isConnected);
    current().focus();
    current().setPosition({lineNumber:2, column:31});
  })()`);
  await wait("engine.editor.getModels().some(m=>m.uri.path.endsWith('math tools.ts'))");
  await wait("!engine.editor.getModelMarkers({resource:current().getModel().uri}).some(m=>m.code == 2307)");
  await wait(select('source-outline'));
  await wait(root + "?.querySelector('.plug-added')");
  await cdp.evaluate("current().setSelection(new engine.Range(2,1,3,1));current().getAction('plug.copySelection').run()");
  const copied = (await cdp.evaluate('plugTest.readClipboard()')).text;
  assert.match(copied, /^main.ts:2\r?\nfunction example/);
  await cdp.evaluate("current().setPosition({lineNumber:2,column:31});current().focus()");
  await cdp.key('F12','F12',123);
  await wait(lines + "?.includes('calculation')");
  await wait("current()?.getPosition()?.lineNumber === 2");
  await wait("current().hasTextFocus()");
  await cdp.key('ArrowLeft','ArrowLeft',37,{ modifiers: 1, altKey: true });
  await wait(lines + "?.includes('example')");
  await wait("current()?.getPosition()?.column === 31");
  console.log('PASS: F12 opens an imported definition and Alt+Left returns to the caller');
  await ctrl('o', true);
  const quick = root + "?.querySelector('.quick-input-widget')";
  await wait(quick + "?.innerText.includes('example')");
  await cdp.key('Escape','Escape',27);
  await ctrl('g');
  await wait(quick + "?.querySelector('input') === " + root + ".activeElement");
  await cdp.send('Input.insertText',{text:'3'});
  await cdp.key('Enter','Enter',13);
  await wait('current().getPosition().lineNumber === 3');
  console.log('PASS: symbol and line navigation');
  await cdp.key('F12','F12',123,{modifiers:8,shiftKey:true});
  const peek = root + "?.querySelector('.reference-zone-widget')";
  await wait(peek);
  await cdp.key('Escape','Escape',27);
  await wait('!' + peek);
  await cdp.key('F10','F10',121,{modifiers:8,shiftKey:true});
  await wait(root + "?.querySelector('.shadow-root-host')?.shadowRoot?.querySelector('.monaco-menu')?.textContent.includes('Go to Definition')");
  await cdp.screenshot(join(run.screensDir, 'menu.png'));
  await cdp.key('Escape','Escape',27);
  console.log('PASS: Peek references and editor context menu');
  const search = select('quick-open-query') + "?.querySelector('input')";
  await wait("!engine.editor.getModelMarkers({resource:current().getModel().uri}).some(m=>m.code == 2307)");
  await ctrl('f', true);
  await wait(search + "?.placeholder === 'Search text in repository'");
  await cdp.send('Input.insertText', { text: 'calculation' });
  await wait(select('quick-file-math tools.ts:1'));
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await cdp.screenshot(join(run.screensDir, 'search-' + width + '.png'));
  }
  await cdp.key('Enter','Enter',13);
  await wait(lines + "?.includes('calculation')");
  await wait('current()?.getPosition()?.column === 4');
  console.log('PASS: repository text search and exact match navigation');
} catch (error) {
  console.error(await host?.cdp.evaluate("document.body.innerText.slice(-320)"));
  console.error(await host?.cdp.evaluate("window.engine?.editor.getModels().map(m=>[m.uri.toString(),m.getLanguageId()])"));
  console.error(await host?.cdp.evaluate("window.engine?.editor.getModelMarkers({}).map(m=>[m.code,m.message])"));
  console.error(host?.getOutput().err.slice(-1100));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
