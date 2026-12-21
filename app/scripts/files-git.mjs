import fs from 'node:fs';
import { basename, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { raceSave } from './files-git-save-race.mjs';
import { appDir, Cdp, prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-files-git' });
run.env.PLUG_BACKGROUND_TEST = '1';
const id = 'files-git';
fs.mkdirSync(run.workDir, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: run.workDir, windowsHide: true, encoding: 'utf8' });
git('init', '-q', '-b', 'work');
git('config', 'user.name', 'Fixture');
git('config', 'user.email', 'fixture@example.invalid');
git('config', 'commit.gpgsign', 'false');
git('config', 'core.autocrlf', 'false');
git('commit', '--allow-empty', '-qm', 'Base');
git('branch', 'base');
git('branch', '--set-upstream-to=base');
const icons = join(run.workDir, 'assets', 'icons');
fs.mkdirSync(icons, { recursive: true });
for (let i = 0; i < 352; i++) fs.writeFileSync(join(icons, String(i).padStart(3, '0') + '.txt'), 'icon');
const longChange = '001-' + 'long-filename-'.repeat(5) + '.txt';
fs.renameSync(join(icons, '001.txt'), join(icons, longChange));
git('add', 'assets');
git('commit', '-qm', 'Icons');
const file = join(run.workDir, 'sample.js');
const initial = '\ufeffconst greeting = "hello \u{1F30E}";\r\nconsole.log(greeting);\r\n';
fs.writeFileSync(file, initial);
fs.writeFileSync(join(run.workDir, 'mixed.js'), 'one\r\ntwo\n');
fs.writeFileSync(join(run.workDir, 'other.js'), 'const other = 42;');
fs.writeFileSync(join(run.workDir, 'page.html'), '<h1>Local preview</h1>');
for (const ext of ['ts', 'js', 'json'])
  fs.writeFileSync(join(run.workDir, 'invalid.' + ext), ext === 'json' ? '{"bad":}' : 'const broken = ;');
fs.writeFileSync(join(run.workDir, 'binary.txt'), 'a\0b');
fs.writeFileSync(join(run.workDir, 'large.txt'), 'large text\n'.repeat(41000));
fs.writeFileSync(join(run.workDir, 'words.txt'), 'exampleToken\nexampleToken\nexam');
fs.writeFileSync(join(run.workDir, 'fold.js'), 'function example() {\n  return 12;\n}\n');
console.log(run.screensDir);
let core, host;
try {
  const startup = Date.now();
  core = await startIsolatedCore(run);
  // Substitute only the OS modal. Exercise the picker IPC and persisted panel preferences.
  const entry = join(run.runDir, 'files-picker.cjs');
  const picked = join(run.workDir, 'cards-' + 'long-'.repeat(16));
  const plain = join(run.runDir, 'plain-folder');
  const extraFolders = Array.from({length:4}, (_, i) => 'long-directory-for-scrolling-' + i);
  run.env.GIT_CEILING_DIRECTORIES = run.runDir;
  const pickerOwners = join(run.runDir, 'picker-owners');
  const owners = () => fs.existsSync(pickerOwners) ? fs.readFileSync(pickerOwners, 'utf8').trim().split('\n') : [];
  const visibility = join(run.runDir, 'detached-visibility');
  if (!process.argv[2]) {
    fs.mkdirSync(picked);
    fs.writeFileSync(entry, `
      const frames = new WeakMap();
      require('electron').app.on('browser-window-created', (_, win) => {
        win.webContents.on('did-create-window', (child, { frameName }) => {
          frames.set(child, frameName);
          for (const event of ['show', 'hide']) child.on(event, () =>
            require('node:fs').appendFileSync(${JSON.stringify(visibility)}, child.id + ':' + event + '\\n'));
        });
      });
      const extra = ${JSON.stringify(extraFolders.map(name => join(run.runDir, name)))};
      let first = true;
      require('electron').dialog.showOpenDialog = async owner => {
        require('node:fs').appendFileSync(${JSON.stringify(pickerOwners)}, (frames.get(owner) ?? 'main') + '\\n');
        if (first) { first = false; return { canceled: false, filePaths: [${JSON.stringify(picked)}] }; }
        if (extra.length && require('node:fs').existsSync(extra[0])) return { canceled:false, filePaths:[extra.shift()] };
        if (require('node:fs').existsSync(${JSON.stringify(plain)})) return { canceled: false, filePaths: [${JSON.stringify(plain)}] };
        return { canceled: true, filePaths: [] };
      };
      require(${JSON.stringify(join(appDir, 'out/main/index.js'))});
    `);
  }
  host = await launchApp(run, process.argv[2] ? { packaged: process.argv[2] } : { entry });
  const { cdp } = host;
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 8500 });
  await cdp.evaluate("window.plug.action('space.new',{name:'Files',folder:" + JSON.stringify(run.workDir) + "})");
  const button = `document.querySelector('[aria-label="Files & Git"]')`;
  await wait(button);
  const plugins = `window.__plug.getState().mods.plugins.filter(p => p.id === '${id}')`;
  assert.deepEqual(await cdp.evaluate(plugins + '.map(p => [p.source, p.enabledByDefault])'),
    [['bundled', true]]);
  assert.equal(await cdp.evaluate(`document.querySelectorAll('[aria-label="Files & Git"]').length`), 1);
  console.log('Core and app startup (ms)', Date.now() - startup);
  await wait('window.__plug.kernel.getActiveContext().address');
  const select = id => `document.querySelector('[data-files-id="${id}"]')`;
  const palette = async name => {
    await cdp.evaluate("window.__plug.kernel.getApi().openOverlay('palette');true");
    const item = `[...document.querySelectorAll('.plug-palette-item')].find(el => el.firstChild.textContent === ${JSON.stringify('Files & Git: ' + name)})`;
    await wait(item);
    await cdp.evaluate(item + '.click()');
    await wait("!document.querySelector('.plug-palette-item')");
  };
  await cdp.evaluate(`{
    const open = window.open.bind(window);
    window.open = (...args) => window.filesChild = open(...args);
  }`);
  const external = expression => expression.replace('document.', 'window.filesChild?.document?.');
  const connectDetached = async () => {
    const pages = await (await fetch(`http://127.0.0.1:${host.cdpPort}/json/list`)).json();
    const page = pages.find(page => page.type === 'page' && page.url === 'about:blank');
    assert.ok(page, 'Expected a detached Files & Git window');
    const client = new Cdp(page.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await client.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 760, deviceScaleFactor: 1, mobile: false });
    return client;
  };
  const checkIcon = async (client, id, name) => {
    const row = select(id);
    const icon = row + `?.querySelector('[data-file-icon="${name}"]')`;
    assert.ok(await client.evaluate(`(async () => {
      const mark = ${icon};
      if (!mark || mark.offsetWidth !== 14 || mark.offsetHeight !== 14) return false;
      const image = new Image();
      image.src = getComputedStyle(mark).maskImage.slice(5, -2);
      await image.decode();
      return image.naturalWidth > 0;
    })()`), id + ' should display ' + name);
  };
  const panel = select('files-git');
  await palette('Focus Files & Git');
  await wait(panel + '?.contains(document.activeElement)');
  await palette('Toggle Expanded View');
  await wait("document.querySelector('.plug-dock.expanded')");
  await palette('Toggle Expanded View');
  await wait("!document.querySelector('.plug-dock.expanded')");
  await palette('Toggle Files & Git');
  await wait('!' + panel + '?.checkVisibility({visibilityProperty:true})');
  await palette('Open Settings');
  const settings = select('panel-settings');
  await wait(settings + '?.contains(document.activeElement)');
  const interval = select('setting-refreshSeconds');
  assert.equal(await cdp.evaluate(interval + '.value'), '15');
  assert.ok(await cdp.evaluate(settings + ".textContent.includes('Remote idle refresh')"));
  await cdp.evaluate(`${interval}.value = '15'; ${interval}.dispatchEvent(new Event('change', { bubbles: true }))`);
  if (!process.argv[2]) {
    const choose = select('setting-vault') + '.click()';
    await cdp.evaluate(choose);
    await wait(settings + ".textContent.includes('cards-long-')");
    await cdp.evaluate(choose);
    for (let i = 0; i < 50 && owners().length < 2; i++) await sleep(100);
    assert.deepEqual(owners(), ['main', 'main']);
  }
  for (const [width, theme] of [[1280, 'light'], [680, 'dark']]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`window.__plug.setSettings({theme:"${theme}"})`);
    await sleep(350);
    assert.equal(await cdp.evaluate(interval + '.value'), '15');
    assert.ok(await cdp.evaluate(settings + '.scrollWidth <= ' + settings + '.clientWidth'));
    if (!process.argv[2]) assert.ok(await cdp.evaluate(settings + ".textContent.includes('cards-long-')"));
    await cdp.screenshot(join(run.screensDir, 'settings-' + width + '.png'));
  }
  const api = 'window.__plug.kernel.getApi()';
  await cdp.evaluate(api + ".openOverlay('settings:plugins')");
  const gear = "document.querySelector('[data-plugin-id=files-git] .plug-plugin-gear')";
  await wait(gear);
  await cdp.evaluate(gear + '.click()');
  const nativeInterval = "document.querySelector('[data-setting-key=refreshSeconds] select')";
  await wait(nativeInterval + "?.value === '15'");
  if (!process.argv[2]) await wait("document.querySelector('[data-setting-key=vaults]')?.textContent.includes('cards-long-')");
  await cdp.evaluate(`${nativeInterval}.value='30'; ${nativeInterval}.dispatchEvent(new Event('change',{bubbles:true}))`);
  await wait(api + ".getPluginSetting('files-git','refreshSeconds') === '30'");
  await cdp.evaluate(api + '.openOverlay(null)');
  await palette('Open Settings');
  await wait(interval + "?.value === '30'");
  await cdp.evaluate(select('settings-close') + '.click()');
  await palette('Toggle Files & Git');
  await wait('!' + panel + '?.checkVisibility({visibilityProperty:true})');
  const started = Date.now();
  await cdp.evaluate(button + '.click()');
  const tree = select('source-tree');
  await wait(select('source-unpushed'));
  console.log('Source ready (ms)', Date.now() - started);
  await wait(select('stage-changes-other.js'));
  await sleep(800);
  fs.writeFileSync(join(run.workDir, 'watch.js'), 'external change');
  await wait(select('stage-changes-watch.js'));
  git('add', 'watch.js');
  await wait(select('stage-staged-watch.js'));
  git('reset', '-q', 'HEAD', '--', 'watch.js');
  await wait(select('stage-changes-watch.js'));
  fs.unlinkSync(join(run.workDir, 'watch.js'));
  await wait('!' + select('stage-changes-watch.js'));
  console.log('PASS local external create, stage, unstage and delete');
  await cdp.evaluate(select('source-tree-toggle') + '.click()');
  await wait(select('source-unpushed:folder:assets'));
  await wait(api + ".getPluginSetting('files-git','sourceTree') === true");
  const measure = () => cdp.evaluate(`(() => {
    const list = ${tree}, rect = list.getBoundingClientRect();
    const rows = [...list.children].filter(el => el.hasAttribute('data-files-id'));
    const boxes = rows.map(el => el.getBoundingClientRect());
    const bottom = Math.max(...boxes.map(box => box.bottom));
    return { height: list.clientHeight, total: list.scrollHeight, children: list.childElementCount,
      row: boxes[0]?.height, gap: Math.max(0, rect.bottom - bottom), top: list.scrollTop };
  })()`);
  for (const [width, height, theme] of [[1280, 960, 'light'], [680, 1080, 'dark']]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`window.__plug.setSettings({theme:"${theme}"})`);
    await sleep(350);
    const sidebarColor = await cdp.evaluate("getComputedStyle(document.querySelector('.plug-sidebar')).backgroundColor");
    assert.equal(await cdp.evaluate(`getComputedStyle(${panel}).backgroundColor`), sidebarColor,
      `Files & Git should match the Spaces sidebar in ${theme} mode`);
    const commitRow = await cdp.evaluate(`(() => {
      const input = ${select('source-commit-message')}, row = input.parentElement;
      const box = input.getBoundingClientRect();
      return [row.scrollWidth <= row.clientWidth,
        ['source-commit-amend','source-commit-confirm'].every(id => {
          const rect = row.querySelector('[data-files-id="'+id+'"]').getBoundingClientRect();
          return rect.left >= box.right && rect.top < box.bottom;
        })];
    })()`);
    assert.deepEqual(commitRow, [true,true]);
    const metrics = await measure();
    console.log('Source tree', width, metrics);
    assert.equal(metrics.gap, 0);
    assert.equal(metrics.row, 24);
    assert.ok(metrics.children <= Math.ceil(metrics.height / 24) + 27);
    await checkIcon(cdp, 'source-changes-invalid.ts', 'tsc');
    await cdp.screenshot(join(run.screensDir, 'source-' + width + '.png'));
  }
  await cdp.evaluate(tree + '.scrollTop = 4800');
  await wait(select('source-unpushed-assets/icons/200.txt'));
  const middle = await measure();
  console.log('Scrolled', middle);
  assert.equal(middle.row, 24);
  assert.equal(middle.gap, 0);
  assert.equal(middle.top, 4800);
  await cdp.evaluate(button + '.click()');
  await wait('!' + tree + '?.checkVisibility({visibilityProperty:true})');
  await sleep(250);
  await cdp.evaluate(button + '.click()');
  await wait(tree + '?.checkVisibility({visibilityProperty:true})');
  await sleep(250);
  assert.deepEqual(await measure(), middle);
  console.log('PASS: sidebar toggle retains source tree scroll position and visible rows');
  await cdp.evaluate(tree + '.scrollTop = ' + tree + '.scrollHeight');
  await wait(select('source-unpushed-assets/icons/351.txt'));
  const bottom = await measure();
  assert.equal(bottom.total, middle.total);
  assert.equal(bottom.top + bottom.height, bottom.total);
  assert.equal(bottom.gap, 8); // Intentional bottom padding.
  await cdp.evaluate(tree + '.scrollTop = 0');
  await palette('Detach Window');
  await wait(external(tree));
  const treeWindow = await connectDetached();
  try {
    await wait(external(select('source-changes-invalid.ts')));
    await checkIcon(treeWindow, 'source-changes-invalid.ts', 'tsc');
    const list = external(tree);
    const thumb = "filesChild.getComputedStyle(" + list + ", '::-webkit-scrollbar-thumb')";
    const scrollbar = "filesChild.getComputedStyle(" + list + ", '::-webkit-scrollbar')";
    const scheme = "getComputedStyle(document.documentElement).colorScheme";
    const childScheme = "filesChild.getComputedStyle(filesChild.document.documentElement).colorScheme";
    for (const [width, theme, offset] of [[1280, 'light', 2400], [680, 'dark', 4800]]) {
      await treeWindow.send('Emulation.setDeviceMetricsOverride', { width, height: 760, deviceScaleFactor: 1, mobile: false });
      await cdp.evaluate("window.__plug.setSettings({theme:" + JSON.stringify(theme) + "})");
      await wait(scheme + ' === ' + JSON.stringify(theme) + ' && ' + childScheme + ' === ' + scheme);
      await wait(list + '.scrollHeight > ' + offset + ' + ' + list + '.clientHeight && ' + list + '.childElementCount > 20');
      await treeWindow.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
      await cdp.evaluate('(' + list + ').scrollTop = ' + offset);
      await wait(list + ".classList.contains('plug-scrolling')");
      assert.equal(await cdp.evaluate(scrollbar + '.width'), '11px');
      const color = await cdp.evaluate(`(() => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--plug-scrollbar)';
        document.body.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      })()`);
      await wait(thumb + '.backgroundColor === ' + JSON.stringify(color));
      await treeWindow.screenshot(join(run.screensDir, 'detached-scroll-' + width + '.png'));
      await wait('!' + list + ".classList.contains('plug-scrolling')");
    }
  } finally { treeWindow.close(); }
  await palette('Dock Window');
  await wait(tree);
  await wait('window.filesChild.closed');
  console.log('PASS: detached Source Control scrollbars follow the main theme at full and narrow widths');
  const click = async id => {
    await wait(select(id));
    await cdp.evaluate(select(id) + '.click()');
  };
  await click('source-unpushed:folder:assets');
  await wait('!' + select('source-unpushed:folder:assets/icons'));
  assert.equal((await measure()).total, middle.height);
  await click('source-unpushed:folder:assets');
  await wait(select('source-unpushed:folder:assets/icons'));
  assert.equal((await measure()).total, middle.total);
  await cdp.evaluate(select('stage-changes-other.js') + '.focus()');
  await cdp.key('Enter', 'Enter', 13, { text: '\r' });
  await wait(select('stage-staged-other.js'));
  assert.equal(git('diff', '--cached', '--name-only').trim(), 'other.js');
  await click('stage-staged-other.js');
  await wait(select('stage-changes-other.js'));
  assert.equal(git('diff', '--cached', '--name-only'), '');
  const engineLoaded = "performance.getEntriesByType('resource').some(e => e.name.includes('/engine.js'))";
  assert.equal(await cdp.evaluate(engineLoaded), false);
  const firstReview = Date.now();
  await click('source-unpushed-assets/icons/000.txt');
  await cdp.evaluate("window.plug.sendInput(window.__plug.kernel.getActiveContext().address, [...new TextEncoder().encode('echo files-ready\\r')])");
  await wait(select('git-diff-rows') + "?.shadowRoot?.textContent.includes('icon')");
  console.log('Cold review (ms)', Date.now() - firstReview);
  for (const id of ['workspace-toolbar', 'repo-strip', 'file-toolbar']) {
    assert.equal(await cdp.evaluate('getComputedStyle(' + select(id) + ').borderBottomWidth'), '0px');
  }
  await palette('Detach Window');
  const diff = select('git-diff-rows') + "?.shadowRoot?.textContent.includes('icon')";
  await wait('window.filesChild && !window.filesChild.closed');
  const reviewWindow = await connectDetached();
  await wait(external(diff));
  await wait('!' + panel);
  await palette('Focus Files & Git');
  await wait(external(panel) + '?.contains(window.filesChild.document.activeElement)');
  const sourceToggle = external(select('source-list-toggle'));
  const sourceRail = "filesChild.document.querySelector('.plug-list-rail')";
  await wait(sourceToggle);
  await cdp.evaluate(sourceToggle + '.click()');
  const settledSource = "filesChild.document.querySelector('[role=separator]').parentElement.getAnimations().length === 0";
  await wait(sourceRail + ' && ' + external(diff) + ' && ' + settledSource);
  assert.equal(await cdp.evaluate(sourceRail + '.clientWidth'), 44);
  await reviewWindow.screenshot(join(run.screensDir, 'source-rail.png'));
  await cdp.evaluate(sourceToggle + '.click()');
  await wait('!' + sourceRail + ' && ' + external(diff) + ' && ' + external(tree) + ' && ' + settledSource);
  console.log('PASS: detached Source Control collapses and restores beside the same diff');
  const childRow = id => external(select(id));
  const childTree = external(tree);
  const reviewLayout = () => cdp.evaluate(`[${['review-title','review-prev','review-next'].map(childRow)}].map(el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return [x,y,width,height];
  })`);
  await wait(childRow('review-mark'));
  const initialReview = await reviewLayout();
  assert.ok(await cdp.evaluate(childRow('review-prev') + '.disabled'));
  for (const [direction, name] of [['next', longChange], ['prev', '000.txt']]) {
    const target = childRow('source-unpushed-assets/icons/' + name);
    await cdp.evaluate(childTree + '.scrollTo(0,5600)');
    await wait('!' + target);
    await cdp.evaluate(childRow('review-' + direction) + '.click()');
    await wait(childRow('review-title') + '?.textContent.includes(' + JSON.stringify(name) + ')');
    await wait(target + "?.getAttribute('aria-selected') === 'true' && " +
      target + '.getBoundingClientRect().top >= ' + childTree + '.getBoundingClientRect().top && ' +
      target + '.getBoundingClientRect().bottom <= ' + childTree + '.getBoundingClientRect().bottom');
    await wait(childRow('review-mark'));
    assert.deepEqual(await reviewLayout(), initialReview);
    if (direction === 'next') {
      await reviewWindow.screenshot(join(run.screensDir, 'review-long.png'));
      await cdp.evaluate(childRow('source-unpushed:folder:assets') + '.click()');
      await wait('!' + target);
    }
  }
  console.log('PASS: review controls stay in place and reveal offscreen files in closed folders');
  await wait(external(select('workspace-settings')));
  await cdp.evaluate(external(select('workspace-settings')) + '.click()');
  await wait(external(settings));
  const checkPicker = async id => {
    if (process.argv[2]) return;
    const previous = owners();
    await wait(external(select(id)));
    await cdp.evaluate(external(select(id)) + '.click()');
    for (let i = 0; i < 50 && owners().length === previous.length; i++) await sleep(100);
    assert.deepEqual(owners(), [...previous, await cdp.evaluate('filesChild.name')], id);
  };
  await checkPicker('setting-vault');
  const background = 'window.filesChild.getComputedStyle(' + external(settings) + ').backgroundColor';
  const titleBar = "window.filesChild.document.body.shadowRoot.querySelector('.plug-titlebar')";
  const barColor = 'window.filesChild.getComputedStyle(' + titleBar + ').backgroundColor';
  const mainColor = "getComputedStyle(document.querySelector('.plug-topbar')).backgroundColor";
  await wait(titleBar + "?.textContent.includes('Files & Git')");
  await wait(barColor + ' === ' + mainColor);
  const darkBar = await cdp.evaluate(barColor);
  const dark = await cdp.evaluate(background);
  await cdp.evaluate("window.__plug.setSettings({theme:'light'})");
  await wait(background + ' !== ' + JSON.stringify(dark));
  await wait(barColor + ' === ' + mainColor + ' && ' + barColor + ' !== ' + JSON.stringify(darkBar));
  await cdp.evaluate("window.__plug.setSettings({theme:'dark'})");
  await wait(background + ' === ' + JSON.stringify(dark));
  await wait(barColor + ' === ' + JSON.stringify(darkBar));
  await cdp.evaluate(external(select('settings-close')) + '.click()');
  await checkPicker('workspace-directory');
  await checkPicker('repo-strip-add');
  reviewWindow.close();
  await palette('Dock Window');
  await wait(diff);
  await wait('window.filesChild.closed');
  await wait("document.querySelector('.wterm')?.textContent.includes('files-ready')");
  await click('source-list-back');
  await cdp.evaluate(select('mode-History') + '.focus()');
  await cdp.key('Enter','Enter',13,{ text:'\r' });
  await wait(select('mode-History') + "?.getAttribute('aria-pressed')==='true'");
  await wait(tree + "?.textContent.includes('Icons')");
  await click('mode-Working Tree');
  await wait(select('source-unpushed'));
  const explorer = `document.querySelector('[data-files-id="workspace-explorer"]')`;
  await wait(explorer);
  await cdp.evaluate(explorer + '.click()');
  const row = `document.querySelector('[data-files-id="explorer-sample.js"]')`;
  await wait(row);
  const folderIcon = select('explorer-assets') + "?.querySelector('span[style*=mask]')";
  await wait(folderIcon);
  await checkIcon(cdp, 'explorer-sample.js', 'node');
  await checkIcon(cdp, 'explorer-invalid.json', 'json');
  const pickerRect = () => cdp.evaluate(row + '.getBoundingClientRect().toJSON()');
  const initialRow = await pickerRect();
  await click('workspace-more');
  await wait(select('panel-more') + "?.matches('.plug-menu:popover-open')");
  await cdp.key('End', 'End', 35);
  await wait(select('more-settings') + '===document.activeElement');
  await cdp.key('Home', 'Home', 36);
  await wait(select('more-bookmarks') + '===document.activeElement');
  await cdp.key('Enter','Enter',13,{ text:'\r' });
  await wait(select('bookmark-menu'));
  assert.deepEqual(await pickerRect(), initialRow);
  await cdp.evaluate(select('panel-popup-backdrop') + "?.dispatchEvent(new MouseEvent('mousedown', {bubbles:true}))");
  await wait('!' + select('bookmark-menu'));
  console.log('PASS: shared More menu and Bookmarks overlay Explorer without shifting rows');
  await click('explorer-assets');
  await click('explorer-assets/icons');
  await wait(select('explorer-assets/icons/000.txt'));
  assert.equal(await cdp.evaluate(select('explorer-root') + '.textContent'), basename(run.workDir));
  const newEntry = join(run.workDir, 'assets', 'icons', '000-refresh.txt');
  fs.writeFileSync(newEntry, 'fresh');
  await click('explorer-refresh');
  await wait(select('explorer-assets/icons/000-refresh.txt'));
  fs.unlinkSync(newEntry);
  await click('explorer-collapse-all');
  await wait('!' + select('explorer-assets/icons'));
  await click('explorer-assets');
  await wait(select('explorer-assets/icons'));
  assert.equal(await cdp.evaluate(select('explorer-assets/icons') + ".getAttribute('aria-expanded')"), 'false');
  await click('explorer-assets/icons');
  await wait(select('explorer-assets/icons/000.txt'));
  console.log('PASS: Explorer root, nested refresh and collapse all');
  await cdp.evaluate(select('explorer-keyboard-tree') + '.focus()');
  await cdp.key('ArrowUp', 'ArrowUp', 38);
  await cdp.key('ArrowUp', 'ArrowUp', 38);
  await wait(row);
  const files = select('explorer-tree');
  await wait(files + '.scrollTop > 4800');
  await wait(select('explorer-keyboard-tree') + ".getAttribute('aria-activedescendant')==='fg-explorer-words.txt'");
  assert.ok(await cdp.evaluate(files + '.childElementCount < 70'));
  await cdp.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
  await cdp.key('ArrowDown', 'ArrowDown', 40);
  await wait(select('explorer-assets'));
  await click('explorer-assets');
  await wait(row);
  console.log('PASS: Explorer keyboard navigation and virtual scrolling');
  const firstEdit = Date.now();
  await cdp.evaluate(row + '.click()');
  const source = `document.querySelector('[data-files-id="git-file-source"]')`;
  const editor = source + '?.shadowRoot';
  const text = editor + "?.querySelector('.view-lines')?.textContent";
  await wait(text + "?.includes('greeting')");
  console.log('First editor (ms)', Date.now() - firstEdit);
  assert.equal(await cdp.evaluate(engineLoaded), true);
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    assert.equal(await cdp.evaluate('innerWidth'), width);
    await sleep(450);
    await cdp.screenshot(join(run.screensDir, width + '.png'));
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const font = "((el) => el && parseFloat(getComputedStyle(el).fontSize))(" + editor + "?.querySelector('.view-lines'))";
  await wait(font + ' > 0');
  const size = await cdp.evaluate(font);
  await click('text-larger');
  await wait(font + ' > ' + size);
  await click('text-smaller');
  await wait(font + ' === ' + size);
  await click('workspace-expand');
  const divider = "document.querySelector('[data-files-git] [role=separator]')";
  await wait(divider);
  for (const path of ['assets/icons/351.txt', 'sample.js']) {
    await click('explorer-open');
    await wait(select('quick-open-query') + "?.contains(document.activeElement)");
    await cdp.send('Input.insertText', { text: path });
    await click('quick-file-' + path);
    const revealed = select('explorer-' + path);
    await wait(revealed + "?.getAttribute('aria-selected') === 'true' && " +
      revealed + '.getBoundingClientRect().top >= ' + files + '.getBoundingClientRect().top && ' +
      revealed + '.getBoundingClientRect().bottom <= ' + files + '.getBoundingClientRect().bottom');
  }
  await wait(text + "?.includes('greeting')");
  console.log('PASS: Go to File expands and reveals a deep Explorer row and returns to a root file');
  const edge = await cdp.evaluate(divider + '.getBoundingClientRect().toJSON()');
  const drag = (type, delta, buttons) => cdp.send('Input.dispatchMouseEvent', {
    type, x: edge.x + edge.width / 2 + delta, y: edge.y + 28, button: 'left', buttons, clickCount: 1,
  });
  await cdp.evaluate(divider + '.focus()');
  await cdp.key('ArrowRight', 'ArrowRight', 39);
  await wait(divider + '.getBoundingClientRect().x > ' + edge.x + ' && !' + divider + '.parentElement.getAnimations().length');
  await cdp.key('ArrowLeft', 'ArrowLeft', 37);
  await wait('Math.abs(' + divider + '.getBoundingClientRect().x - ' + edge.x + ') < 2');
  const listWidth = divider + '?.parentElement.getBoundingClientRect().width';
  const rail = "document.querySelector('[data-files-git] .plug-list-rail')";
  const resizeList = async (from, to) => {
    await drag('mouseMoved', from, 0);
    await drag('mousePressed', from, 1);
    await drag('mouseMoved', to, 1);
    await drag('mouseReleased', to, 0);
  };
  await cdp.evaluate("window.beforeCollapse=" + editor + ".querySelector('.monaco-editor'); true");
  const motion = value => cdp.send('Emulation.setEmulatedMedia', {
    features: value ? [{name:'prefers-reduced-motion', value}] : [],
  });
  await motion('no-preference');
  const settled = divider + '.parentElement.getAnimations().length === 0';
  await wait(settled);
  await drag('mouseMoved', 0, 0);
  await drag('mousePressed', 0, 1);
  for (const delta of [-160, -140, -210]) {
    await drag('mouseMoved', delta, 1);
    await wait('Math.abs(' + listWidth + ' - ' + (270 + delta) + ') < 2 && !!' + rail + ' === ' + (270 + delta < 120));
  }
  await drag('mouseReleased', -210, 0);
  await wait(rail + ' && Math.abs(' + listWidth + ' - 44) < 2 && ' + settled);
  await cdp.screenshot(join(run.screensDir, 'explorer-rail.png'));
  for (const target of [270, 44]) {
    const mid = await cdp.evaluate(`new Promise(resolve => {
      const panel = ${divider}.parentElement;
      panel.addEventListener('transitionrun', () => {
        const animation = panel.getAnimations().find(a => a.transitionProperty === 'width');
        if (!animation) return resolve(null);
        animation.currentTime = 90;
        resolve([animation.effect.getTiming().duration, panel.getBoundingClientRect().width]);
      }, {once:true});
      setTimeout(() => resolve(null), 1000);
      ${select('explorer-list-toggle')}.click();
    })`);
    assert.ok(mid && mid[0] === 180 && mid[1] > 44 && mid[1] < 270, JSON.stringify(mid));
    await wait('Math.abs(' + listWidth + ' - ' + target + ') < 2 && ' + settled);
  }
  await motion('reduce');
  await cdp.evaluate(divider + '.focus()');
  assert.equal(await cdp.evaluate('getComputedStyle(' + divider + '.parentElement).transitionDuration'), '0s');
  for (const target of [270, 44]) {
    await cdp.key('Enter', 'Enter', 13);
    await wait('Math.abs(' + listWidth + ' - ' + target + ') < 2');
    assert.ok(await cdp.evaluate(settled));
  }
  await motion(null);
  const collapsedDelta = await cdp.evaluate(divider + '.getBoundingClientRect().x') - edge.x;
  await resizeList(collapsedDelta, 0);
  await wait('!' + rail + ' && Math.abs(' + divider + '.getBoundingClientRect().x - ' + edge.x + ') < 2');
  assert.ok(await cdp.evaluate("beforeCollapse.isConnected && beforeCollapse===" + editor + ".querySelector('.monaco-editor')"));
  console.log('PASS: drag and button collapse, restore width and keep Monaco mounted');
  await drag('mouseMoved', 0, 0);
  await drag('mousePressed', 0, 1);
  await drag('mouseMoved', -110, 1);
  await drag('mouseReleased', -110, 0);
  await wait('Math.abs(' + listWidth + ' - 190) < 2 && ' + settled);
  await drag('mouseMoved', -80, 0);
  await drag('mousePressed', -80, 1);
  for (const delta of [-50, 280]) {
    await drag('mouseMoved', delta, 1);
    await wait('Math.abs(' + divider + '.getBoundingClientRect().x - ' + (edge.x + Math.min(delta, 190)) + ') < 3');
  }
  await drag('mouseMoved', 44, 1);
  await drag('mouseReleased', 44, 0);
  await wait(divider + '.getBoundingClientRect().x > ' + (edge.x + 15));
  const resizedList = await cdp.evaluate(listWidth);
  await cdp.evaluate('window.__plug.setSettings({theme:"light"})');
  await wait(editor + "?.querySelector('.monaco-editor.vs')");
  await cdp.screenshot(join(run.screensDir, 'expanded.png'));
  await cdp.evaluate('window.__plug.setSettings({theme:"dark"})');
  await click('workspace-expand');
  await wait("!" + divider);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 680, height: 720, deviceScaleFactor: 1, mobile: false });
  await wait(text + "?.includes('greeting')");
  const target = editor + ".querySelector('.view-lines')";
  const focusEditor = async () => {
    const point = await cdp.evaluate(target + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent', { type, x: point.x + 8, y: point.y + 8, button: 'left', clickCount: 1 });
  };
  await focusEditor();
  await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
  const typing = Date.now();
  await cdp.key('t', 'KeyT', 84);
  await cdp.key('e', 'KeyE', 69);
  await cdp.key('s', 'KeyS', 83);
  await cdp.key('t', 'KeyT', 84);
  await wait(text + "?.includes('test')");
  console.log('Four typed keys (ms)', Date.now() - typing);
  await palette('Refresh');
  await click('workspace-detach');
  await wait(external(source));
  const child = await connectDetached();
  try {
    await wait(external(text) + "?.includes('testconst')");
    await wait(button + ".ariaPressed === 'true'");
    // Wait for the detached layout to place the tree beside the editor.
    await palette('Focus Files & Git');
    await wait(external(row) + "?.getAttribute('aria-selected') === 'true' && " +
      external(row) + '.getBoundingClientRect().bottom <= ' + external(files) + '.getBoundingClientRect().bottom');
    await cdp.evaluate(external(select('explorer-collapse-all')) + '.click()');
    await wait(external(select('explorer-assets')) + "?.getAttribute('aria-expanded') === 'false'");
    console.log('PASS: detached Explorer reveals the selected file after remount');
    await wait('Math.abs(' + external(listWidth) + ' - ' + resizedList + ') < 2');
    await wait(external(text) + "?.includes('testconst')");
    await cdp.evaluate("window.detachedEditor = " + external(editor) + ".querySelector('.monaco-editor'); true");
    const originalFrame = await cdp.evaluate('filesChild.name');
    const scale = await cdp.evaluate('filesChild.devicePixelRatio');
    const mod = process.platform === 'darwin' ? 4 : 2;
    await cdp.evaluate("detachedEditor.querySelector('textarea, [contenteditable=true]').focus()");
    await child.key('+', 'Equal', 187, { modifiers: mod | 8 });
    await wait('Math.abs(filesChild.devicePixelRatio / ' + scale + ' - 1.1) < .001');
    await child.key('0', 'Digit0', 48, { modifiers: mod });
    await wait('Math.abs(filesChild.devicePixelRatio / ' + scale + ' - 1) < .001');
    await wait(external(text) + "?.includes('testconst')");
    console.log('PASS: detached editor zoom and reset preserve the draft');
    for (let i = 0; i < 2; i++) {
      await cdp.evaluate(button + '.click()');
      await wait(button + ".ariaPressed === 'false'");
      assert.ok(await cdp.evaluate('!filesChild.closed && !' + panel));
      await cdp.evaluate(button + '.click()');
      await wait(button + ".ariaPressed === 'true'");
      assert.equal(await cdp.evaluate('filesChild.name'), originalFrame);
      assert.ok(await cdp.evaluate("detachedEditor.isConnected && detachedEditor === " + external(editor) + "?.querySelector('.monaco-editor')"));
      await wait(external(text) + "?.includes('testconst')");
    }
    if (!process.argv[2]) {
      const events = fs.readFileSync(visibility, 'utf8').trim().split('\n').slice(-3);
      assert.deepEqual(events.map(event => event.split(':')[1]), ['show', 'hide', 'show']);
      assert.equal(new Set(events.map(event => event.split(':')[0])).size, 1);
    }
    await palette('Toggle Files & Git');
    await wait(button + ".ariaPressed === 'false'");
    await palette('Focus Files & Git');
    await wait(button + ".ariaPressed === 'true'");
    assert.equal(await cdp.evaluate('filesChild.name'), originalFrame);
    console.log('PASS: sidebar and palette hide and restore the same detached window, editor and draft');
    for (const [width, theme] of [[1280, 'light'], [680, 'dark']]) {
      await cdp.evaluate(`window.__plug.setSettings({theme:"${theme}"})`);
      await wait(barColor + ' === ' + mainColor);
      await child.send('Emulation.setDeviceMetricsOverride', { width, height: 760, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      assert.equal(await child.evaluate(panel + '.getBoundingClientRect().top'), 38);
      await child.screenshot(join(run.screensDir, 'detached-' + width + '.png'));
    }
    const box = await child.evaluate(target + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await child.send('Input.dispatchMouseEvent', { type, x: box.x + 8, y: box.y + 8, button: 'left', clickCount: 1 });
    await child.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
    await child.key('x', 'KeyX', 88);
    await wait(external(text) + "?.includes('xtestconst')");
    await child.key('z', 'KeyZ', 90, { modifiers: 2, ctrlKey: true });
    await wait('!' + external(text) + "?.includes('xtestconst')");
  } finally { child.close(); }
  await cdp.evaluate(titleBar + ".querySelector('.close').click()");
  await wait("filesChild.closed && " + button + ".ariaPressed === 'false'");
  await cdp.evaluate(button + '.click()');
  await wait('!filesChild.closed && ' + external(text) + "?.includes('testconst')");
  await palette('Dock Window');
  await wait(text + "?.includes('testconst')");
  assert.equal(fs.readFileSync(file, 'utf8'), initial);
  console.log('PASS: panel palette, detached diff and unsaved draft');
  await cdp.evaluate("window.savedEditor = " + editor + ".querySelector('.monaco-editor'); true");
  await cdp.evaluate(button + '.click()');
  await wait(button + ".ariaPressed === 'false' && !window.savedEditor?.checkVisibility({visibilityProperty:true})");
  await cdp.evaluate(button + '.click()');
  await wait('window.savedEditor?.checkVisibility({visibilityProperty:true})');
  await wait(text + "?.includes('testconst')");
  console.log('PASS: sidebar hide and reopen preserve the mounted editor and draft');
  const openFile = async name => {
    const back = `document.querySelector('[data-files-id="explorer-list-back"]')`;
    await wait(back);
    await cdp.evaluate(back + '.click()');
    const fileRow = `document.querySelector('[data-files-id="explorer-${name}"]')`;
    await wait(fileRow);
    await cdp.evaluate(fileRow + '.click()');
  };
  await openFile('other.js');
  await wait(text + "?.includes('other')");
  await openFile('sample.js');
  await wait(text + "?.includes('testconst')");
  await focusEditor();
  await cdp.key('z', 'KeyZ', 90, { modifiers: 2, ctrlKey: true });
  await wait("!" + text + "?.includes('test')");
  await cdp.key('y', 'KeyY', 89, { modifiers: 2, ctrlKey: true });
  await wait(text + "?.includes('test')");
  await cdp.key('s', 'KeyS', 83, { modifiers: 2, ctrlKey: true });
  for (let i = 0; i < 60 && fs.readFileSync(file, 'utf8') === initial; i++) await sleep(100);
  assert.equal(fs.readFileSync(file, 'utf8'), initial.replace('const', 'testconst'));
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  const findInput = editor + "?.querySelector('.find-widget textarea')";
  await wait(findInput + " && " + editor + ".activeElement === " + findInput);
  for (const text of 'const') {
    await cdp.send('Input.insertText', { text });
    assert.ok(await cdp.evaluate(editor + ".activeElement === " + findInput));
  }
  await wait(findInput + "?.value === 'const'");
  await wait(editor + "?.querySelector('.currentFindMatch')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    await cdp.screenshot(join(run.screensDir, 'find-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await cdp.key('Escape', 'Escape', 27);
  await wait(editor + ".activeElement !== " + findInput);
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  await wait(editor + ".activeElement === " + findInput);
  await cdp.key('Escape', 'Escape', 27);
  await wait(editor + ".activeElement !== " + findInput);
  await click('file-find-open');
  await wait(editor + ".activeElement === " + findInput);
  console.log('PASS: bundled Monaco open, edit, undo, redo, save and Find');
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576);
  };
  const before = await heap();
  const warm = Date.now();
  for (let i = 0; i < 4; i++) {
    await openFile('other.js');
    await wait(text + "?.includes('other')");
    await openFile('sample.js');
    await wait(text + "?.includes('testconst')");
  }
  console.log('Mean warm switch (ms)', (Date.now() - warm) / 8, 'renderer heap MiB', before, await heap());
  await focusEditor();
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  await wait(findInput + ' && ' + editor + '.activeElement === ' + findInput);
  // Exercise a retained model independently of Monaco's own background reads.
  const probe = await cdp.evaluate(`(async () => {
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/engine.js')).name;
    const engine = await import(url);
    const node = document.createElement('div');
    const state = { text: 'large file line\\n'.repeat(20000), options: { language: 'plaintext' } };
    const surface = engine.mount(node, state, text => { state.text = text; });
    const model = state.sourceModel;
    const view = engine.editor.getEditors().find(v => v.getModel() === model);
    const update = () => surface.update(14, document.documentElement);
    update();
    const registered = !!view.getAction('actions.find');
    const get = model.getValue.bind(model);
    let reads = 0;
    model.getValue = (...args) => { reads++; return get(...args); };
    for (let i = 0; i < 10; i++) update();
    model.getValue = get;
    state.text = 'restored draft';
    update();
    const restored = get();
    surface.dispose();
    model.dispose();
    return { reads, restored, registered, removed: !engine.editor.getEditors().includes(view) };
  })()`);
  assert.deepEqual(probe, { reads: 0, restored: 'restored draft', registered: true, removed: true });
  console.log('PASS: Find disposal and large-buffer synchronization');
  await openFile('mixed.js');
  await wait(source + "?.tagName === 'TEXTAREA' && " + source + '?.readOnly');
  assert.equal(fs.readFileSync(join(run.workDir, 'mixed.js'), 'utf8'), 'one\r\ntwo\n');
  await click('file-find-open');
  const fallback = select('file-find-bar');
  await wait(fallback);
  for (const text of 'two') await cdp.send('Input.insertText', { text });
  await wait(fallback + ".textContent.includes('1 / 1')");
  assert.equal(await cdp.evaluate(source + '.selectionStart'), 4);
  await cdp.send('Input.insertText', { text: 'x' });
  await wait(fallback + ".textContent.includes('No matches')");
  assert.ok(await cdp.evaluate('document.activeElement === ' + fallback + '.querySelector("input")'));
  await cdp.key('Escape', 'Escape', 27);
  await wait('!' + fallback);
  await openFile('page.html');
  await wait(`document.querySelector('iframe[sandbox]')?.srcdoc.includes('Local preview')`);
  await click('file-html-source');
  await wait(text + "?.includes('preview')");
  await wait("!document.querySelector('iframe[sandbox]')");
  await focusEditor();
  await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
  await cdp.send('Input.insertText', { text: 'DraftOnly' });
  await wait(text + "?.includes('DraftOnly')");
  await click('file-html-pane');
  await wait("document.querySelector('iframe[sandbox]')?.srcdoc.includes('DraftOnly')");
  assert.equal(fs.readFileSync(join(run.workDir, 'page.html'), 'utf8'), '<h1>Local preview</h1>');
  await click('file-html-source');
  await wait(text + "?.includes('DraftOnly')");
  await focusEditor();
  await cdp.key('z', 'KeyZ', 90, { modifiers: 2, ctrlKey: true });
  await wait("!" + text + "?.includes('DraftOnly')");
  console.log('PASS: sandboxed HTML preview, unsaved draft and undo');
  await click('explorer-list-back');
  await click('explorer-open');
  const query = select('quick-open-query') + "?.querySelector('input')";
  await wait(query);
  await cdp.evaluate(query + '.focus()');
  // Both the cached listing and its refresh can issue the same search. Hold both replies.
  await cdp.evaluate(`(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.query === 'sample') {
        const receive = this.onmessage;
        this.onmessage = event => { window.resumeSearch = () => receive(event); };
      } else if (message?.query === 'invld.ts') Worker.prototype.postMessage = post;
      return post.call(this, message, ...args);
    };
  })()`);
  await cdp.send('Input.insertText', { text: 'sample' });
  await wait('window.resumeSearch');
  await cdp.key('Enter', 'Enter', 13);
  await cdp.evaluate(query + '.select()');
  await cdp.send('Input.insertText', { text: 'invld.ts' });
  await cdp.evaluate('window.resumeSearch(); delete window.resumeSearch');
  await wait(select('quick-file-invalid.ts'));
  await cdp.key('Enter', 'Enter', 13);
  for (const ext of ['ts', 'js', 'json']) {
    if (ext !== 'ts') await openFile('invalid.' + ext);
    await wait(text + "?.includes('" + (ext === 'json' ? 'bad' : 'broken') + "')");
    await wait(editor + "?.querySelector('.squiggly-error')");
    console.log('Diagnostics', ext);
  }
  await openFile('fold.js');
  await wait(text + "?.includes('return')");
  await focusEditor();
  await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
  await wait(editor + "?.querySelector('.codicon-folding-expanded')");
  await cdp.key('[', 'BracketLeft', 219, { modifiers: 10, ctrlKey: true, shiftKey: true });
  await wait("!" + text + "?.includes('return')");
  await openFile('words.txt');
  await wait(text + "?.includes('exampleToken')");
  await focusEditor();
  const ctrl = { modifiers: 2, ctrlKey: true };
  await cdp.key('Home', 'Home', 36, ctrl);
  await cdp.key('d', 'KeyD', 68, ctrl);
  await cdp.key('d', 'KeyD', 68, ctrl);
  await cdp.key('x', 'KeyX', 88);
  // Check the model rather than concatenating Monaco's virtualized DOM rows.
  const editedWords = `(async () => {
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/engine.js')).name;
    const engine = await import(url);
    const view = engine.editor.getEditors().find(v => v.getDomNode()?.getRootNode() === ${editor});
    return view?.getValue();
  })()`;
  assert.equal(await cdp.evaluate(editedWords), 'x\nx\nexam');
  await cdp.key('z', 'KeyZ', 90, ctrl);
  await wait(text + "?.includes('exampleToken')");
  await cdp.key('Escape', 'Escape', 27);
  await cdp.key('End', 'End', 35, ctrl);
  await cdp.key(' ', 'Space', 32, ctrl);
  await wait(editor + "?.querySelector('.suggest-widget')?.textContent.includes('exampleToken')");
  await cdp.key('Escape', 'Escape', 27);
  console.log('PASS: folding, multicursor editing and word suggestions');
  await openFile('other.js');
  await wait(text + "?.includes('other')");
  const other = join(run.workDir, 'other.js');
  await raceSave(cdp, 'other.js', () => fs.readFileSync(other, 'utf8'), run.screensDir, () => {
    fs.renameSync(other, other + '.previous');
    return () => fs.readFileSync(other + '.previous', 'utf8');
  });
  await openFile('large.txt');
  await wait("document.body.innerText.includes('too large to edit')");
  await openFile('binary.txt');
  await wait("document.body.innerText.includes('Binary file')");
  const toggle = "window.__plug.kernel.getApi().toggleMod('plugin','files-git')";
  await palette('Detach Window');
  await wait(external(panel));
  await cdp.evaluate(external(select('workspace-dock')) + '.click()');
  await wait(panel);
  await wait('window.filesChild.closed');
  await palette('Detach Window');
  await wait(external(panel));
  await cdp.evaluate(button + '.click()');
  await wait(button + ".ariaPressed === 'false'");
  await cdp.evaluate(toggle);
  await wait('window.filesChild.closed');
  await wait('!' + button);
  await wait("![...document.fonts].some(f=>f.family==='codicon')");
  await wait("!document.querySelector('[data-files-git]')");
  await cdp.evaluate(toggle);
  const reopen = async (detached = false) => {
    await wait(button);
    await cdp.evaluate(`if (${button}.getAttribute('aria-pressed') !== 'true') ${button}.click()`);
    if (detached) {
      await wait('!filesChild.closed && ' + external(explorer));
      await palette('Dock Window');
    }
    await wait(explorer);
  };
  await reopen(true);
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['*/assets/mods/files/folder.svg*'] });
  await cdp.evaluate("window.__plug.kernel.reloadPlugin('files-git')");
  await reopen();
  await cdp.evaluate(explorer + '.click()');
  if (await cdp.evaluate("!!" + select('explorer-list-back'))) await click('explorer-list-back');
  await wait(select('explorer-assets') + "?.textContent.includes('\u25b0')");
  await click('explorer-invalid.ts');
  await wait(editor + "?.querySelector('.squiggly-error')");
  console.log('PASS: disable, re-enable and reload with editor worker');
  if (!process.argv[2]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await click('workspace-expand');
    await wait(select('workspace-toolbar') + '.contains(' + select('repo-strip') + ')');
    fs.mkdirSync(plain);
    await click('repo-strip-add');
    const status = select('workspace-git-status');
    await wait(status + "?.textContent==='No Git'");
    await cdp.evaluate(`window.headerPositions=() => {
      const row=id=>document.querySelector('[data-files-id="'+id+'"]');
      const ids=['workspace-directory','bookmark-star','bookmark-list','repo-strip','repo-strip-add','workspace-git-status','workspace-settings','workspace-close'];
      return ids.map(id => {
        const {x,y,width,height}=row(id).getBoundingClientRect();
        return [x,y,width,height];
      });
    };
    window.folderChip=label=>[...document.querySelectorAll('[data-files-id="repo-strip"] button')].find(el=>el.textContent===label);
    true`);
    const before = await cdp.evaluate('headerPositions()');
    assert.equal(before[1][0] - (before[0][0] + before[0][2]), 4);
    await click('bookmark-star');
    await wait(select('bookmark-dialog'));
    await click('bookmark-cancel');
    await wait('!' + select('bookmark-dialog'));
    await cdp.screenshot(join(run.screensDir,'no-git.png'));
    const rightClick = async target => {
      const box = await cdp.evaluate(target + '.getBoundingClientRect().toJSON()');
      for (const type of ['mousePressed','mouseReleased'])
        await cdp.send('Input.dispatchMouseEvent', { type, x:box.x+8, y:box.y+8, button:'right', clickCount:1 });
    };
    const menu = select('panel-repo-menu');
    await rightClick("folderChip('plain-folder')");
    await wait(select('repo-menu-close') + '===document.activeElement');
    assert.ok(await cdp.evaluate(menu + ".matches('.plug-menu:popover-open')"));
    assert.equal(await cdp.evaluate(menu + '.textContent'), 'Close directory');
    await cdp.screenshot(join(run.screensDir,'directory-menu.png'));
    await cdp.key('Escape','Escape',27);
    await wait('!' + menu);
    await rightClick(select('workspace-directory'));
    assert.equal(await cdp.evaluate('!!' + menu),false);
    await cdp.evaluate("folderChip('work').focus()");
    await cdp.key('F10','F10',121,{modifiers:8,shiftKey:true});
    await wait(menu);
    await cdp.key('Escape','Escape',27);
    await wait("document.activeElement===folderChip('work')");
    await cdp.key('Enter','Enter',13,{ text:'\r' });
    await wait(select('branch-toggle') + "?.textContent.includes('work')");
    assert.deepEqual(await cdp.evaluate('headerPositions()'),before);
    await cdp.screenshot(join(run.screensDir,'with-git.png'));
    await cdp.evaluate("folderChip('work').focus()");
    await cdp.key('ArrowRight','ArrowRight',39);
    await wait("document.activeElement===folderChip('plain-folder')");
    await cdp.key(' ','Space',32);
    await wait(status + "?.textContent==='No Git'");
    assert.deepEqual(await cdp.evaluate('headerPositions()'),before);
    await rightClick("folderChip('plain-folder')");
    await wait(select('repo-menu-close') + '===document.activeElement');
    await cdp.key('Enter','Enter',13,{ text:'\r' });
    await wait("!folderChip('plain-folder')");
    assert.ok(fs.existsSync(plain));
    await wait(select('branch-toggle'));
    await rightClick("folderChip('work')");
    await wait(select('repo-menu-close') + '?.disabled');
    await cdp.key('Escape','Escape',27);
    await wait('!' + menu);
    for (const folder of extraFolders) {
      fs.mkdirSync(join(run.runDir, folder));
      await click('repo-strip-add');
      await wait("folderChip('" + folder + "')?.getAttribute('aria-current')==='true'");
    }
    const strip = select('repo-strip') + ".querySelector('.plug-scroll-strip')";
    await wait(strip + '.scrollWidth > ' + strip + '.clientWidth && ' + strip + '.scrollLeft > 0');
    await cdp.evaluate(strip + ".querySelector('[aria-current=true]').focus()");
    await cdp.key('Home','Home',36);
    await wait("document.activeElement===folderChip('work') && " + strip + '.scrollLeft===0');
    await cdp.key('Enter','Enter',13,{ text:'\r' });
    await wait(select('branch-toggle'));
    await click('workspace-expand');
    console.log('PASS: stable toolbar when switching Git and plain directories');
  }
  await host.close();
  host = await launchApp(run, { packaged: process.argv[2] });
  await host.cdp.waitFor(`!!${button}`);
  assert.deepEqual(await host.cdp.evaluate(plugins + '.map(p => p.source)'), ['bundled']);
  await host.cdp.evaluate(`if (${button}.getAttribute('aria-pressed') !== 'true') ${button}.click()`);
  await host.cdp.waitFor(`!!${explorer}`);
  await host.cdp.evaluate(explorer + '.click()');
  await host.cdp.evaluate(select('workspace-expand') + '.click()');
  await host.cdp.waitFor('Math.abs(' + listWidth + ' - ' + resizedList + ') < 2');
  await host.cdp.evaluate(select('workspace-expand') + '.click()');
  await host.cdp.evaluate(`(${select('workspace-settings')} ?? ${select('workspace-more')}).click()`);
  await host.cdp.waitFor(`!!(${settings} || ${select('more-settings')})`);
  await host.cdp.evaluate(select('more-settings') + '?.click()');
  await host.cdp.waitFor(interval + "?.value === '30'");
  if (!process.argv[2]) assert.ok(await host.cdp.evaluate(settings + ".textContent.includes('cards-long-')"));
  console.log('PASS: bundled activation and panel settings across restart');
} catch (error) {
  console.error(await host?.cdp.evaluate('document.activeElement.outerHTML.slice(0,150)'));
  console.error(await host?.cdp.evaluate('!window.filesChild?.closed && window.filesChild?.document.body.innerText.slice(-400)'));
  console.error(await host?.cdp.evaluate(`document.querySelector('[data-files-id="git-file-source"]')?.shadowRoot?.querySelector('.view-lines')?.textContent`));
  console.error(await host?.cdp.evaluate('document.body.innerText.slice(-450)'));
  console.error(host?.getOutput().err.split('\n').filter(line => /Error|Uncaught|Warning|missing/i.test(line)).map(l=>l.slice(0,220)).slice(-16));
  console.error(await host?.cdp.evaluate("performance.getEntriesByType('resource').filter(e=>e.name.includes('worker.js')).map(e=>e.name.slice(-36))"));
  throw error;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
