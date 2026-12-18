import { connectSessionPeer } from './session-test-peer.mjs';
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

git('config', 'user.name', 'Fixture');
git('config', 'user.email', 'fixture@example.invalid');
const vault = join(run.runDir, 'vault');
mkdirSync(vault);
writeFileSync(
  join(vault, 'Note.md'),
  [
    '# Proof card',
    '',
    'Hello from a vault',
    '',
    '## Findings',
    '',
    '- **Problem** with `LocalSKU` and *variants*',
    '  - Nested item with a long description that wraps onto the next line at a narrow width.',
    '  - Second item',
    '- Next topic',
    '',
    '3. Review',
    '4. Publish',
    '',
    '> A quote &amp; more',
    '',
    '| Name | Value |',
    '| --- | ---: |',
    '| Count | 42 |',
    '',
    '```js',
    'const example = "**literal**";',
    '  next();',
    '```',
    '',
    '[Example](https://example.invalid)',
    '',
    '<button id="unsafe-card">Not an actual button</button>',
  ].join('\n'),
);
writeFileSync(
  join(folder, 'pixel.png'),
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  ),
);
writeFileSync(join(folder, 'data.csv'), 'item,count\nExample,42\n');
const browser = readFileSync(resolve(process.argv[2], 'multiagent-git', 'file-editor.js'), 'utf8').includes(
  'browser-preview.js',
);
if (browser) {
  writeFileSync(
    join(folder, 'proof.html'),
    '<h1>Preview verified</h1><script>document.body.innerHTML="Unexpected script"</script>',
  );
  git('add', 'proof.html');
}
git('add', 'pixel.png', 'data.csv');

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
    pluginSettings: { 'mod-compat': { directory, watch: true, folder: join(run.runDir, 'stale-override') } },
  }),
);
let host, peer;
await startIsolatedCore(run);
try {
  host = await launchApp(run, { packaged: process.env.PLUG_COMPAT_EXE });
  const { cdp } = host;
  console.log(run.screensDir);
  const ev = (code) => cdp.evaluate(code);
  const wait = (code) => cdp.waitFor(code, { label: code, timeoutMs: 14000 });
  await ev(
    "window.$=s=>document.querySelector(s);window.box=id=>[...document.querySelectorAll('[data-gpui]')].find(x=>x.dataset.gpui===id);window.plug.action('space.new',{name:'Compatibility',folder:" +
      JSON.stringify(folder) +
      '})',
  );
  await wait(
    "!![...document.querySelectorAll('.plug-tools .plug-btn')].find(t=>t.textContent.includes('Files & Git'))",
  );
  await ev(
    "[...document.querySelectorAll('.plug-tools .plug-btn')].find(t=>t.textContent.includes('Files & Git')).click()",
  );
  const click = async (id) => {
    const expr = 'box(' + JSON.stringify(id) + ')';
    await wait('!!' + expr);
    await ev(expr + '.click()');
  };
  const type = async (expr, value) =>
    ev(
      `(()=>{const el=${expr};Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  const checkFocus = async (expr, wrapped) => {
    const styles = await ev(`(()=>{
      const el=${expr}, frame=${wrapped}?el.parentElement:el;
      el.blur();
      const before=frame.getBoundingClientRect().toJSON();
      const border=getComputedStyle(frame).borderColor;
      el.focus();
      const style=getComputedStyle(el), active=getComputedStyle(frame);
      const theme=__plug.kernel.getState().theme;
      const rgb=color=>{const temp=document.createElement('span');temp.style.color=color;return temp.style.color};
      return {
        focused:document.activeElement===el,
        stable:JSON.stringify(before)===JSON.stringify(frame.getBoundingClientRect().toJSON()),
        ring:${wrapped}?style.outlineStyle==='none' && active.borderColor===rgb(theme.accent) && border===rgb(theme.border)
          :style.outlineStyle==='solid' && style.outlineWidth==='1px' && style.outlineOffset==='-1px' && style.outlineColor===rgb(theme.accent),
        caret:style.caretColor===rgb(theme.accent),
        placeholder:!el.hasAttribute('placeholder') || getComputedStyle(el,'::placeholder').color===rgb(theme.dim),
        selection:getComputedStyle(el,'::selection').backgroundColor===rgb(theme.selectionBg)
      };
    })()`);
    assert.ok(Object.values(styles).every(Boolean), expr + JSON.stringify(styles));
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
  if (!process.argv.includes('--peer-only')) {
    await wait("!!box('workspace-source-control')");
    assert.equal(await ev("!!$('.plug-dock-bar')"), false);
    await click('workspace-expand');
    await wait("!!$('.plug-dock.expanded')");
    await click('workspace-expand');
    await wait("!$('.plug-dock.expanded')");
    await click('source-changes-sample.txt');
    await wait("document.body.innerText.includes('before') && document.body.innerText.includes('after')");
    await capture('diff');
    assert.equal(
      await ev('getComputedStyle($(\'[data-compat] > div[tabindex="-1"]\')).outlineStyle'),
      'none',
    );
    await ev(
      "box('diff-selectable').dispatchEvent(new KeyboardEvent('keydown',{key:'a',ctrlKey:true,bubbles:true}))",
    );
    await click('diff-note');
    await wait("!!box('diff-note-text')");
    await type("box('diff-note-text').querySelector('input')", 'Review draft');
    await click('diff-note-save');
    await click('notes-send');
    await wait("!!$('[role=dialog]') && $('[role=dialog]').innerText.includes('Review draft')");
    await ev("$('[role=dialog] button').click()");
    await click('notes-clear');
    console.log('Review note');

    await click('source-list-back');
    await click('stage-changes-sample.txt');
    await wait("!!box('stage-staged-sample.txt')");
    assert.equal(git('diff', '--cached', '--name-only').trim(), 'sample.txt');
    await click('stage-staged-sample.txt');
    await wait("!!box('stage-changes-sample.txt')");
    assert.equal(git('diff', '--cached', '--name-only'), '');
    await click('mode-Compare');
    await wait("!!box('compare-base')");
    await type("box('compare-base').querySelector('input')", 'HEAD');
    await click('compare-run');
    await wait("!!box('source-comparison-sample.txt')");
    console.log('Compare');
    await click('mode-History');
    await wait("document.body.innerText.includes('Initial')");
    await click('mode-Working Tree');
    await click('workspace-explorer');
    await click('explorer-sample.txt');
    await wait("box('git-file-source')?.value?.trim()==='after edit'");
    await capture('explorer');
    await ev("__plug.kernel.runPluginCommand('find',{},'mod-compat')");
    await wait("!!box('file-find-input')");
    await type("box('file-find-input').querySelector('input')", 'edit');
    await wait("document.body.innerText.includes('1 / 1')");
    await click('file-find-close');
    await type("box('git-file-source')", 'saved by adapter\n');
    await click('file-save');
    await wait("!box('file-save')");
    assert.equal(readFileSync(join(folder, 'sample.txt'), 'utf8'), 'saved by adapter\n');
    console.log('Saved');
    await type("box('git-file-source')", 'my draft');
    writeFileSync(join(folder, 'sample.txt'), 'concurrent change');
    await click('file-save');
    await wait("!!box('compare-disk')");
    assert.equal(readFileSync(join(folder, 'sample.txt'), 'utf8'), 'concurrent change');
    assert.equal(await ev("box('git-file-source').value"), 'my draft');
    await click('compare-disk');
    await wait("!!box('disk-draft-diff')");
    await click('reload-disk');
    await click('confirm-reload');
    await wait("box('git-file-source')?.value==='concurrent change'");
    console.log('Conflict handling');
    await type("box('git-file-source')", 'carry draft');
    await wait("!!box('file-save')");
    // Hold the next automatic manifest read so Reload lands during a poll.
    await ev(`(() => {
      const host = __plug.kernel.plugins.get('mod-compat').ctx.host;
      const read = host.readText;
      host.readText = async path => {
        if (path.endsWith('/mod.json')) {
          host.readText = read;
          await new Promise(resolve => { window.finishPoll = resolve; });
        }
        return read(path);
      };
    })()`);
    await wait("typeof window.finishPoll==='function'");
    assert.ok(
      await ev(
        "__plug.kernel.getPluginPalette().some(p=>p.pluginId==='mod-compat' && p.command==='reload-active')",
      ),
    );
    await ev("__plug.kernel.runPluginCommand('reload-active',{},'mod-compat');window.finishPoll()");
    await wait("document.body.innerText.includes('Save drafts before reloading')");
    await click('workspace-close');
    await wait("!$('[data-compat]')");
    writeFileSync(join(folder, 'sample.txt'), 'while away');
    await ev(
      "[...document.querySelectorAll('.plug-tools .plug-btn')].find(t=>t.textContent.includes('Files & Git')).click()",
    );
    await wait("!!box('workspace-explorer')");
    await click('workspace-explorer');
    if (await ev("!!box('explorer-sample.txt')")) await click('explorer-sample.txt');
    await wait("box('git-file-source')?.value==='carry draft' && !!box('compare-disk')");
    await click('reload-disk');
    await click('confirm-reload');
    await wait("box('git-file-source')?.value==='while away'");
    console.log('Draft restored after closing the dock');
    await click('explorer-list-back');
    await click('explorer-open');
    await wait("!!box('quick-open-query')");
    await checkFocus("box('quick-open-query').querySelector('input')", true);
    await type("box('quick-open-query').querySelector('input')", 'data.csv');
    await click('quick-file-data.csv');
    await wait("document.body.innerText.includes('Example')");
    console.log('Quick open and CSV');
    await click('explorer-list-back');
    if (browser) {
      await click('explorer-proof.html');
      await wait("!!box('git-file-source')?.value");
      await click('file-html-pane');
      await wait("!!$('[role=dialog] iframe[sandbox]')?.srcdoc.includes('Preview verified')");
      await capture('html');
      await ev("$('[role=dialog] button').click()");
      await click('explorer-list-back');
      console.log('Static HTML');
    }
    await click('explorer-pixel.png');
    await wait("!!$('[data-compat] img')?.naturalWidth");
    console.log('Image preview');
    await click('workspace-obsidian');
    // Simulate only the OS chooser response in this offscreen session.
    await ev(
      `__plug.kernel.plugins.get('mod-compat').ctx.host.pickDirectory=async()=>${JSON.stringify(vault)};true`,
    );
    await click('obsidian-folder');
    await wait("!!box('obsidian-Note.md')");
    for (const theme of ['cyberpunk', 'light']) {
      await ev(`__plug.kernel.setSettings({theme:'${theme}'})`);
      await wait(
        `__plug.kernel.getState().theme.name==='${theme === 'light' ? 'Paper Light' : 'Cyberpunk'}'`,
      );
      await checkFocus("box('obsidian-filter').querySelector('input')", true);
      await capture('filter-' + theme);
    }
    await click('obsidian-Note.md');
    await wait(
      "document.body.innerText.includes('Hello from a vault') || box('git-file-source')?.value.includes('Hello from a vault')",
    );
    await checkFocus("box('git-file-source')", false);
    await click('markdown-Preview');
    await wait("document.body.innerText.includes('Hello from a vault')");
    await wait("!!$('[data-compat] h1')");
    const preview = await ev(`(()=>{
      const root=$('[data-compat-markdown]');
      const get=s=>root.querySelector(s);
      const nested=get('ul li ul li');
      return {
        nested:root.querySelectorAll('ul li ul li').length,
        indent:nested?.getBoundingClientRect().left>get('ul li').getBoundingClientRect().left,
        code:get('li code')?.textContent,
        strong:get('li strong')?.textContent,
        emphasis:get('li em')?.textContent,
        start:get('ol')?.start,
        quote:get('blockquote')?.textContent,
        count:get('table td:last-child')?.textContent,
        literal:get('pre code')?.textContent,
        link:get('button')?.title,
        unsafe:!!get('#unsafe-card'),
        fits:root.scrollWidth<=root.clientWidth+1,
      };
    })()`);
    assert.deepEqual(preview, {
      nested: 2,
      indent: true,
      code: 'LocalSKU',
      strong: 'Problem',
      emphasis: 'variants',
      start: 3,
      quote: 'A quote & more',
      count: '42',
      literal: 'const example = "**literal**";\n  next();',
      link: 'https://example.invalid',
      unsafe: false,
      fits: true,
    });
    await capture('vault');
    writeFileSync(join(vault, 'Note.md'), '# Updated card\n\nVault watcher verified');
    await wait("document.body.innerText.includes('Vault watcher verified')");
    console.log('Vault passed');
    await click('workspace-source-control');
    if (await ev("!!box('source-list-back')")) await click('source-list-back');
    await click('stage-changes-sample.txt');
    await wait("!!box('stage-staged-sample.txt')");
    await type("box('source-commit-message').querySelector('input')", 'Adapter commit');
    await click('source-commit-confirm');
    await wait("!box('stage-staged-sample.txt')");
    assert.equal(git('log', '-1', '--format=%s').trim(), 'Adapter commit');
    console.log('Committed');
    const main = join(directory, 'multiagent-git', 'main.js');
    const original = readFileSync(main, 'utf8');
    writeFileSync(main, 'import { missing } from "bad-import";\n' + original);
    await wait("document.body.innerText.includes('unsupported import bad-import')");
    assert.equal(
      await ev("!!box('workspace-source-control')"),
      true,
      'Broken import should retain the last usable mod',
    );
    writeFileSync(
      join(folder, 'sample.txt'),
      Array.from({ length: 2500 }, (_, i) => 'large-row-' + i).join('\n'),
    );
    writeFileSync(main, original);
    await wait("!$('[data-compat] [role=alert]') && !!box('workspace-source-control')");
    await click('workspace-source-control');
    await wait("!!box('source-list-back') || !!box('source-changes-sample.txt')");
    if (await ev("!!box('source-list-back')")) await click('source-list-back');
    await click('source-changes-sample.txt');
    await wait("box('git-diff-rows')?.scrollHeight>40000");
    await ev("box('git-diff-rows').scrollTop=60000");
    await wait("document.body.innerText.includes('large-row-2499')");
    assert.deepEqual(await ev('__plug.kernel.getState().pluginErrors'), {});
    await click('source-list-back');
    const branch = git('branch', '--show-current').trim();
    git('commit', '-qam', 'Large diff');
    git('checkout', '-q', '-b', 'fixture-peer', 'HEAD~2');
    writeFileSync(join(folder, 'sample.txt'), 'incoming change\n');
    git('commit', '-qam', 'Incoming');
    git('checkout', '-q', branch);
    assert.throws(() => git('merge', 'fixture-peer'));
    assert.ok(git('ls-files', '-u').includes('sample.txt'));
    await click('source-conflicts-sample.txt');
    await wait("document.body.innerText.includes('Keep ours') || box('git-diff-rows')?.scrollHeight>40000");
    await ev("box('git-diff-rows').scrollTop=box('git-diff-rows').scrollHeight");
    await wait("document.body.innerText.includes('Keep theirs')");
    await ev(
      "[...document.querySelectorAll('[data-compat] div')].find(el=>el.textContent==='Keep theirs').click()",
    );
    await click('conflict-confirm');
    await click('conflict-mark');
    await wait("!box('conflict-mark')");
    assert.equal(git('ls-files', '-u'), '');
    assert.equal(git('show', ':sample.txt').trim(), 'incoming change');
    console.log('Merge conflict resolved');
    console.log('Local Files & Git passed');
  }
  peer = prepareRun({ prefix: 'plug-compat-peer' });
  const remoteFolder = join(peer.runDir, 'peer-repo');
  mkdirSync(remoteFolder);
  const remoteGit = (...args) => execFileSync('git', args, { cwd: remoteFolder, encoding: 'utf8' });
  remoteGit('init', '-q');
  writeFileSync(join(remoteFolder, 'peer.txt'), 'peer change');
  const remote = await startIsolatedCore(peer);
  assert.notEqual(remote.manifest.coreId, await ev('__plug.kernel.getState().world.coreId'));
  connectSessionPeer(run, peer);
  await wait("__plug.kernel.getState().world.machines.some(m=>m.name==='peer' && m.state==='connected')");
  await ev(
    "window.plug.action('space.new',{machine:'peer',name:'Peer',folder:" +
      JSON.stringify(remoteFolder) +
      '})',
  );
  await wait("__plug.kernel.getState().world.terminals.some(t=>t.machine==='peer')");
  await wait("[...document.querySelectorAll('.plug-space')].some(el=>el.innerText.includes('Peer'))");
  await ev("[...document.querySelectorAll('.plug-space')].find(el=>el.innerText.includes('Peer')).click()");
  await wait("__plug.kernel.getActiveContext().machine==='peer'");
  await ev("if(!$('.plug-dock')) $('.plug-tools .plug-btn').click();true");
  await wait("!!box('workspace-source-control')");
  await click('workspace-source-control');
  await click('stage-changes-peer.txt');
  await wait("!!box('stage-staged-peer.txt')");
  assert.equal(remoteGit('diff', '--cached', '--name-only').trim(), 'peer.txt');
  await click('workspace-explorer');
  await click('explorer-peer.txt');
  await wait("box('git-file-source')?.value==='peer change'");
  await type("box('git-file-source')", 'peer saved');
  await click('file-save');
  await wait("!box('file-save')");
  assert.equal(readFileSync(join(remoteFolder, 'peer.txt'), 'utf8'), 'peer saved');
  await capture('peer');
  console.log('Peer Files & Git passed');
  await ev("__plug.setSettings({disabledMods:['plugin:mod-compat'],enabledPlugins:[]})");
  await wait("!$('[data-compat]') && !document.body.innerText.includes('Files & Git')");
  await wait('Object.values(__plug.terminalStates().surfaces).some(s=>s.attached)');
  await ev("__plug.setSettings({disabledMods:[],enabledPlugins:['mod-compat']})");
  await wait(
    "[...document.querySelectorAll('.plug-tools .plug-btn')].some(t=>t.textContent.includes('Files & Git'))",
  );
  await ev(
    "[...document.querySelectorAll('.plug-tools .plug-btn')].find(t=>t.textContent.includes('Files & Git')).click()",
  );
  await wait("!!box('workspace-explorer')");
  assert.deepEqual(await ev('__plug.kernel.getState().pluginErrors'), {});
  console.log('Disable, terminal return and re-enable passed');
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
  if (peer) await stopIsolatedCore(peer);
}
