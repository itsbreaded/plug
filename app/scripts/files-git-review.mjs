import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import gitModule from '../packages/default-bundle/mods/files-git/views/files-git/git.js';
import gitActions from '../packages/default-bundle/mods/files-git/views/files-git/git-actions.js';
import { canStageSelection, fromGit, selectedPatch } from '../packages/default-bundle/mods/files-git/views/files-git/review-data.js';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-review' });
run.env.PLUG_BACKGROUND_TEST = '1';
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
const git = (...args) => execFileSync('git', args, {
  cwd: run.workDir, windowsHide: true, encoding: 'utf8',
});
const write = (name, value) => fs.writeFileSync(join(run.workDir, name), value);
const read = name => fs.readFileSync(join(run.workDir, name), 'utf8');
const fixture = (a, b) => [a, ...Array.from({ length: 16 }, (_, i) => 'line ' + i), b].join('\n');
const threeBlocks = (left, middle, right) => fixture(left, fixture(middle, right)) + '\n';
git('init', '-q', '-b', 'work');
git('config', 'user.name', 'Fixture');
git('config', 'user.email', 'fixture@example.invalid');
git('config', 'commit.gpgsign', 'false');
git('config', 'core.autocrlf', 'false');
write('conflict.txt', threeBlocks('base1', 'baseMiddle', 'base2'));
write('change.txt', fixture('before1', 'before2'));
const long = word => Array.from({ length: 420 }, (_, n) =>
  n % 400 === 0 ? 'let item = ' + word + ';' : 'line' + n).join('\n');
write('scroll.js', long('false'));
write('bytes.bin', Buffer.from([1, 0, 2]));
write('deleted.js', long('gone'));
git('add', '.');
git('commit', '-qm', 'Base');
// Compare Git's actual index with the selected content in both directions.
// Also exercise a staged rename with an unstaged worktree edit.
const apply = (path, group, range, hunk = false, status = 'M') => {
  const raw = git('diff', '--no-color', '-U1000000', ...(group === 'staged' ? ['--cached'] : []));
  const result = fromGit(raw);
  const file = { path, status };
  assert.ok(canStageSelection(result, file, group));
  const patch = selectedPatch(result, file, group, range, hunk);
  execFileSync('git', ['apply', '--cached', '--whitespace=nowarn', '-'], {
    cwd: run.workDir, windowsHide: true, input: patch,
  });
};
const first = { first: 1, last: 1, side: 'new' };
const initial = read('change.txt');
write('change.txt', initial + '\r\nappended');
apply('change.txt', 'changes', { side: 'new', first: 19, last: 19 });
assert.equal(git('show', ':change.txt'), read('change.txt'));
apply('change.txt', 'staged', { side: 'old', first: 18, last: 18 }, true);
assert.equal(git('show', ':change.txt'), initial);
const inserted = 'added\r\n' + initial;
write('change.txt', inserted.replace('before2', ''));
apply('change.txt', 'changes', first);
assert.equal(git('show', ':change.txt'), inserted);
apply('change.txt', 'changes', { side: 'old', first: 19, last: 19 }, true);
assert.equal(git('show', ':change.txt'), read('change.txt'));
apply('change.txt', 'staged', { side: 'old', first: 18, last: 18 }, true);
assert.equal(git('show', ':change.txt'), inserted);
apply('change.txt', 'staged', first);
assert.equal(git('show', ':change.txt'), initial);
write('change.txt', initial);
const added = 'new script.sh';
write(added, 'first\r\nsecond');
git('add', '--chmod=+x', added);
write(added, 'later draft');
assert.throws(() => apply(added, 'staged', { ...first, side: 'old' }, false, 'A'), /side containing/);
apply(added, 'staged', first, false, 'A');
assert.equal(git('show', ':' + added), 'second');
assert.match(git('ls-files', '-s', added), /^100755/);
apply(added, 'staged', first, true, 'A');
assert.equal(git('ls-files', added), '');
assert.equal(read(added), 'later draft');
fs.unlinkSync(join(run.workDir, added));
fs.unlinkSync(join(run.workDir, 'change.txt'));
const old = { ...first, side: 'old' };
apply('change.txt', 'changes', old, false, 'D');
assert.equal(git('show', ':change.txt'), initial.slice(initial.indexOf('\n') + 1));
apply('change.txt', 'changes', old, true, 'D');
assert.equal(git('ls-files', 'change.txt'), '');
git('restore', '--source=HEAD', '--staged', '--worktree', '--', 'change.txt');
const renamed = 'renamed file.txt';
git('mv', 'change.txt', renamed);
write(renamed, fixture('renamed1', 'renamed2'));
git('add', renamed);
write(renamed, 'unstaged');
apply(renamed, 'staged', first);
assert.equal(git('show', ':' + renamed), fixture('before1', 'renamed2'));
assert.equal(read(renamed), 'unstaged');
assert.match(git('diff', '--cached', '--name-status'), /^R\d+\s/);
git('mv', renamed, 'change.txt');
write('change.txt', initial);
git('add', 'change.txt');
assert.equal(git('status', '--porcelain'), '');
console.log('Insertion, deletion, rename, CRLF, no final newline and byte preservation passed');
git('switch', '-qc', 'incoming');
write('conflict.txt', threeBlocks('theirs1', 'theirsMiddle', 'theirs2'));
git('commit', '-qam', 'Incoming');
git('switch', '-q', 'work');
write('conflict.txt', threeBlocks('ours1', 'oursMiddle', 'ours2'));
git('commit', '-qam', 'Current');
assert.throws(() => git('merge', 'incoming'));
assert.ok(git('ls-files', '-u').includes('conflict.txt'));
write('change.txt', fixture('after1', 'after2'));
write('scroll.js', long('true'));
write('bytes.bin', Buffer.from([3, 0, 4]));
const newPath = 'new file.txt';
const newText = 'firstNew\r\nsecondNew\r\nthirdNew';
write('.git/info/attributes', '"new file.txt" text eol=lf\n');
write(newPath, newText);
const bindings = gitModule({ textUtils: { utf8Length: Buffer.byteLength } });
const { applySelection } = gitActions({ git: bindings, actions: {}, psQuote: {} });
const repo = new bindings.GitRepository(async (cmd, args, opts) => {
  const { status: code, stdout, stderr } = spawnSync(cmd, args, {
    cwd: opts.cwd, windowsHide: true, encoding: 'utf8', input: opts.stdin,
  });
  return { code, stdout, stderr };
}, run.workDir);
const file = { path: newPath, status: 'U', untracked: true };
const reviewed = await repo.patch('changes', file, null, 1_000_000);
const selection = selectedPatch(fromGit(reviewed), file, 'changes', first, true);
const stageNew = () => applySelection(repo, 'changes', file, reviewed, selection, () => true);
write('.git/info/exclude', newPath + '\n');
await assert.rejects(stageNew, /ignored/);
write('.git/info/exclude', '');
write(newPath, 'changed after review');
await assert.rejects(stageNew, /diff changed/);
assert.equal(git('ls-files', '--', newPath), '');
write(newPath, newText);
await stageNew();
assert.equal(git('show', ':' + newPath), newText.replaceAll('\r\n', '\n'));
git('restore', '--staged', '--', newPath);
assert.equal(read(newPath), newText);
console.log('PASS: untracked hunk, ignored file and stale content');
fs.unlinkSync(join(run.workDir, 'deleted.js'));
console.log(run.screensDir);
let core, host;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { packaged: process.argv[2] });
  const { cdp } = host;
  const wait = expression => cdp.waitFor('!!(' + expression + ')', { label: expression, timeoutMs: 6000 });
  const select = id => `document.querySelector('[data-files-id="${id}"]')`;
  const click = async id => {
    await wait(select(id));
    await cdp.evaluate(select(id) + '.click()');
  };
  // The replacement protocol moves the old file aside before publishing its successor.
  const replaced = (path, matches) => () => {
    try { return matches(read(path)); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return false;
    }
  };
  const check = async (fn, message) => {
    for (let i = 0; i < 60; i++) {
      if (fn()) return;
      await sleep(75);
    }
    throw Error(message);
  };
  await cdp.evaluate("window.plug.action('space.new',{name:'Review',folder:" + JSON.stringify(run.workDir) + "})");
  const button = `document.querySelector('[aria-label="Files & Git"]')`;
  await wait(button);
  await cdp.evaluate(button + '.click()');
  await click('source-changes-bytes.bin');
  await wait("document.body.innerText.includes('Binary file changed')");
  const absent = async (...ids) => {
    for (const id of ids) assert.equal(await cdp.evaluate('!!' + select(id)), false, id);
  };
  await absent('diff-context', 'diff-full', 'diff-next', 'diff-previous', 'diff-text-smaller',
    'diff-text-larger', 'diff-note', 'git-diff-rows-mode', 'diff-stage-Lines');
  await click('source-list-back');
  await click('source-changes-' + newPath);
  const addedLines = select('git-diff-rows') + "?.shadowRoot?.querySelector('.modified .view-lines')";
  await wait(select('git-diff-rows') + "?.shadowRoot?.textContent.includes('secondNew')");
  await wait(select('diff-stage-Lines'));
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await cdp.screenshot(join(run.screensDir, 'untracked-' + width + '.png'));
  }
  const addedLine = await cdp.evaluate(addedLines + ".querySelector('.view-line').getBoundingClientRect().toJSON()");
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: addedLine.x + 18, y: addedLine.y + 8, button: 'left', clickCount: 1 });
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  const bar = select('diff-find-bar');
  await wait(bar);
  for (const text of 'New') {
    await cdp.send('Input.insertText', { text });
    assert.ok(await cdp.evaluate('document.activeElement === ' + bar + '.querySelector("input")'));
  }
  await wait(bar + ".textContent.includes('1 / 3')");
  await cdp.key('Enter', 'Enter', 13, { modifiers: 8, shiftKey: true });
  await wait(bar + ".textContent.includes('3 / 3')");
  await cdp.key('Enter', 'Enter', 13);
  await wait(bar + ".textContent.includes('1 / 3')");
  await cdp.key('Escape', 'Escape', 27);
  await wait('!' + bar);
  await cdp.key('f', 'KeyF', 70, { modifiers: 2, ctrlKey: true });
  await wait(bar + ' && document.activeElement === ' + bar + '.querySelector("input")');
  assert.equal(await cdp.evaluate("document.activeElement.value"), 'New');
  await cdp.key('Escape', 'Escape', 27);
  await wait('!' + bar);
  await click('diff-stage-Lines');
  await check(() => git('ls-files', '--', newPath).trim() === newPath, 'new file was not staged');
  assert.equal(git('show', ':' + newPath), 'firstNew\n');
  assert.equal(read(newPath), newText);
  await click('source-list-back');
  console.log('PASS: untracked selection respects Git attributes and preserves working bytes');
  await click('source-changes-deleted.js');
  await wait(select('git-diff-rows') + "?.shadowRoot?.textContent.includes('line1')");
  await absent('diff-context', 'diff-full', 'diff-next', 'diff-previous');
  await wait(select('diff-stage-Lines'));
  await wait(select('git-diff-rows-mode'));
  assert.ok(await cdp.evaluate(select('git-diff-rows-mode') + '.parentElement === ' + select('diff-note') + '.parentElement'));
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    assert.ok(await cdp.evaluate(select('git-diff-rows') + "?.shadowRoot?.textContent.includes('line1line2')"));
    await cdp.screenshot(join(run.screensDir, 'deleted-' + width + '.png'));
  }
  await click('diff-note');
  const note = select('diff-note-text') + "?.querySelector('input')";
  await wait(note);
  await cdp.evaluate(note + '.focus()');
  await cdp.send('Input.insertText', { text: 'Keep this helper' });
  await click('diff-note-save');
  await wait("document.body.innerText.includes('Keep this helper') && document.body.innerText.includes('deleted.js:1 (old)')");
  await click('notes-send');
  await click('notes-cancel');
  await click('notes-send');
  await click('notes-copy');
  await wait("!document.querySelector('[data-files-id=notes-copy]')");
  assert.match((await cdp.evaluate('plugTest.readClipboard()')).text, /deleted\.js:1 .*Keep this helper/s);
  await click('notes-clear');
  await wait("!document.body.innerText.includes('Keep this helper')");
  const original = select('git-diff-rows') + "?.shadowRoot?.querySelector('.original .view-lines')";
  const removed = await cdp.evaluate(original + '.getBoundingClientRect().toJSON()');
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: removed.x + 18, y: removed.y + 8, button: 'left', clickCount: 1 });
  await click('diff-stage-Lines');
  const deleted = long('gone');
  await check(() => git('show', ':deleted.js') === deleted.slice(deleted.indexOf('\n') + 1),
    'expected only the first deleted line to be staged');
  assert.ok(!fs.existsSync(join(run.workDir, 'deleted.js')));
  console.log('PASS: binary and deleted file toolbars, old-side note, review dialog, clear and selected deletion');
  await click('source-list-back');
  await click('mode-History');
  await click('source-commit-' + git('rev-parse', 'HEAD').trim());
  await wait(select('source-commit-conflict.txt'));
  await click('history-refresh');
  await sleep(500);
  await click('source-commit-conflict.txt');
  const root = select('git-diff-rows') + '?.shadowRoot';
  const diff = root + "?.querySelector('.modified .view-lines')";
  await wait(root + "?.textContent.includes('ours1')");
  await click('source-list-back');
  await click('mode-Working Tree');
  await click('source-changes-scroll.js');
  await wait(root + "?.textContent.includes('true')");
  const hidden = "Array.from(" + root + ".querySelectorAll('span')).map(e=>e.textContent).filter(t=>/^\\d+ hidden lines$/.test(t)).map(t=>parseInt(t))";
  await wait(hidden + '.includes(393)');
  await click('diff-context');
  await wait(hidden + '.includes(199)');
  await click('diff-context');
  await wait(hidden + '.includes(393)');
  await click('diff-full');
  await wait(hidden + '.length===0');
  await absent('diff-context');
  await click('diff-full');
  await wait(hidden + '.includes(393)');
  await click('diff-full');
  await wait(hidden + '.length===0');
  console.log('PASS: More and Less Context change actual hidden line counts, Full file and Hunks restore visibility');
  await click('git-diff-rows-mode');
  const old = root + "?.querySelector('.original .view-lines')";
  await wait(old + "?.textContent.includes('false')");
  await wait(root + "?.querySelector('.char-insert')");
  await sleep(250);
  const viewport = await cdp.evaluate(select('git-diff-rows') + '.getBoundingClientRect().toJSON()');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel',
    x: viewport.right - 90, y: viewport.y + 80, deltaX: 0, deltaY: 1150 });
  await wait('!' + diff + "?.textContent.includes('true')");
  await wait(old + '?.textContent === ' + diff + '?.textContent');
  await cdp.evaluate(`(async () => {
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/engine.js')).name;
    const { editor } = await import(url);
    const view = editor.getDiffEditors().find(item => item.getContainerDomNode().getRootNode() === ${root});
    const pane = view.getModifiedEditor();
    const line = pane.getVisibleRanges()[0].startLineNumber + 2;
    pane.setSelection({ startLineNumber:line, startColumn:1, endLineNumber:line, endColumn:3 });
    window.reviewState = () => [pane.getDomNode().isConnected, pane.getScrollTop(), pane.getSelection().toString()];
    window.reviewStickyColor = () => getComputedStyle(pane.getDomNode()).getPropertyValue('--vscode-editorStickyScroll-background');
    window.clearDiff = () => [view.getOriginalEditor(), pane].every(editor =>
      ['.monaco-editor-background', '.margin'].every(selector =>
        getComputedStyle(editor.getDomNode().querySelector(selector)).backgroundColor === 'rgba(0, 0, 0, 0)'));
  })()`);
  await sleep(150);
  const review = await cdp.evaluate('reviewState()');
  assert.ok(review[0] && review[1] > 0);
  assert.ok(await cdp.evaluate('clearDiff()'));
  await cdp.evaluate("__plug.kernel.getApi().setSettings({terminalBackgrounds:{all:{kind:'image',path:'bundled:orbital-dawn.jpg',fit:'app',opacity:.48}}})");
  await wait("document.querySelector('.plug-shell > .plug-terminal-backdrop') && clearDiff()");
  await cdp.screenshot(join(run.screensDir, 'review-background.png'));
  await cdp.evaluate('__plug.kernel.getApi().setSettings({terminalBackgrounds:{}})');
  await wait("!document.querySelector('.plug-shell > .plug-terminal-backdrop')");
  const previousColor = await cdp.evaluate('reviewStickyColor()');
  await cdp.evaluate('__plug.kernel.getApi().previewThemeHue(105)');
  await wait('reviewStickyColor()!==' + JSON.stringify(previousColor));
  assert.deepEqual(await cdp.evaluate('reviewState()'), review);
  await cdp.evaluate('__plug.kernel.getApi().previewThemeHue(0)');
  await wait('reviewStickyColor()===' + JSON.stringify(previousColor));
  assert.deepEqual(await cdp.evaluate('reviewState()'), review);
  assert.ok(await cdp.evaluate('clearDiff()'));
  await click('diff-next');
  await wait(diff + "?.textContent.includes('line399')");
  await click('diff-previous');
  await wait(old + "?.textContent.includes('false')");
  await click('source-list-back');
  console.log('History refresh, word highlight, synchronized scrolling and navigation passed');
  await click('source-changes-change.txt');
  await wait(root + "?.textContent.includes('after1')");
  await click('git-diff-rows-mode');
  await wait(root + "?.querySelector('.original .view-lines')?.textContent.includes('before1')");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await cdp.screenshot(join(run.screensDir, 'review-' + width + '.png'));
  }
  const point = await cdp.evaluate(diff + '.getBoundingClientRect().toJSON()');
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: point.x + 18, y: point.y + 8, button: 'left', clickCount: 1 });
  write('.git/index.lock', '');
  try {
    await click('diff-stage-Lines');
    await wait("document.body.innerText.includes('index.lock')");
    assert.equal(git('show', ':change.txt'), fixture('before1', 'before2'));
  } finally {
    fs.unlinkSync(join(run.workDir, '.git/index.lock'));
  }
  await click('diff-stage-Lines');
  await check(() => git('show', ':change.txt') === fixture('after1', 'before2'), 'did not stage first line');
  assert.equal(read('change.txt'), fixture('after1', 'after2'));
  await wait("document.body.innerText.includes('+1') && !document.body.innerText.includes('+2')");
  await click('source-discard-request');
  await wait(select('source-discard-confirm'));
  // Cancel after submission while Git is still verifying the reviewed snapshot.
  await cdp.evaluate(select('source-discard-confirm') + '.click();' + select('source-discard-cancel') + '.click()');
  await wait('!' + select('source-discard-cancel'));
  await sleep(500);
  assert.equal(read('change.txt'), fixture('after1', 'after2'));
  await click('source-discard-request');
  await wait(select('source-discard-confirm'));
  write('change.txt', fixture('after1', 'edited2'));
  await click('source-discard-confirm');
  await wait("document.body.innerText.includes('working file changed')");
  assert.equal(read('change.txt'), fixture('after1', 'edited2'));
  assert.equal(git('show', ':change.txt'), fixture('after1', 'before2'));
  await click('source-discard-request');
  await click('source-discard-confirm');
  await check(replaced('change.txt', text => text === fixture('after1', 'before2')),
    'discard did not preserve the staged hunk');
  assert.equal(git('show', ':change.txt'), fixture('after1', 'before2'));
  console.log('PASS: cancel during verification, reject newer worktree edits and preserve staged content');
  await wait('!' + select('source-list-back'));
  await click('source-staged-change.txt');
  await wait(root + "?.textContent.includes('after1')");
  await click('diff-stage-Hunk');
  await check(() => git('show', ':change.txt') === fixture('before1', 'before2'), 'did not unstage first hunk');
  console.log('Inline, split, binary and partial staging passed');
  await wait('!' + select('source-list-back'));
  await click('source-conflicts-conflict.txt');
  await wait(root + "?.textContent.includes('ours1')");
  await click('conflict-view-Base');
  await wait(root + "?.textContent.includes('base1')");
  await click('conflict-view-All');
  for (const [side, text] of [['Ours', 'ours1'], ['Theirs', 'theirs1']]) {
    const pane = select('conflict-' + side) + '?.shadowRoot';
    await wait(pane + "?.textContent.includes('base1') && " + pane + "?.textContent.includes('" + text + "')");
  }
  await cdp.screenshot(join(run.screensDir, 'three-way.png'));
  await click('conflict-view-Theirs');
  await cdp.screenshot(join(run.screensDir, 'conflicts.png'));
  await click('conflict-both');
  await click('conflict-cancel');
  assert.ok(read('conflict.txt').includes('<<<<<<<'));
  await click('conflict-both');
  await click('conflict-confirm');
  await check(replaced('conflict.txt', text => text.startsWith('ours1\ntheirs1\n')), 'did not keep both');
  await wait(select('conflict-next') + "?.textContent.includes('1/2')");
  await click('conflict-ours');
  await click('conflict-confirm');
  await wait(select('conflict-next') + "?.textContent.includes('1/1')");
  await click('conflict-theirs');
  await click('conflict-confirm');
  await wait(select('conflict-mark'));
  await click('diff-note');
  await wait(note);
  await click('diff-note-cancel');
  const source = select('git-file-source') + '?.shadowRoot?.querySelector(".view-lines")';
  const editFirstLine = async (before, prefix) => {
    await click('source-edit-toggle');
    await wait(source + '?.textContent.includes(' + JSON.stringify(before) + ')');
    const rect = await cdp.evaluate(source + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent', { type, x: rect.x + 8, y: rect.y + 8, button: 'left', clickCount: 1 });
    await cdp.key('Home', 'Home', 36, { modifiers: 2, ctrlKey: true });
    await cdp.send('Input.insertText', { text: prefix });
    await wait(source + '?.textContent.includes(' + JSON.stringify(prefix + before) + ')');
  };
  await editFirstLine('ours1', 'edited-');
  assert.ok(read('conflict.txt').startsWith('ours1'));
  await click('file-save');
  const expected = threeBlocks('edited-ours1\ntheirs1', 'oursMiddle', 'theirs2');
  await check(replaced('conflict.txt', text => text === expected), 'edited result not saved');
  await click('source-edit-toggle');
  await wait(root + "?.textContent.includes('edited-ours1')");
  assert.equal(read('conflict.txt'), expected);
  assert.ok(git('ls-files', '-u').includes('conflict.txt'));
  await click('conflict-mark');
  await check(() => !git('ls-files', '-u').trim(), 'did not stage resolution');
  assert.equal(git('show', ':conflict.txt'), expected);
  console.log('Conflict cancellation, both, current, incoming, edit, explicit save and stage passed');
  await click('source-changes-change.txt');
  await editFirstLine('after1', 'draft-');
  write('change.txt', fixture('external', 'after2'));
  await click('file-save');
  await click('compare-disk');
  const comparison = select('disk-draft-diff') + '?.shadowRoot?.textContent';
  await wait(comparison + "?.includes('draft-after1')");
  await click('disk-draft-diff-mode');
  await wait(comparison + "?.includes('external')");
  await click('compare-disk');
  await wait(source + "?.textContent.includes('draft-after1')");
  assert.equal(read('change.txt'), fixture('external', 'after2'));
  assert.doesNotMatch(host.getOutput().err, /Uncaught (?:Error|TypeError|ReferenceError)/);
  console.log('Disk comparison, draft preservation and return passed');
} catch (e) {
  console.error((await host?.cdp.evaluate('document.body.innerText'))?.slice(-550));
  console.error(host?.getOutput().err.slice(-800));
  await host?.cdp.screenshot(join(run.screensDir, 'failure.png'));
  throw e;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
