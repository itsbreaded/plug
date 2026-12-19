import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-branches' });
run.env.PLUG_BACKGROUND_TEST = '1';
fs.writeFileSync(join(run.appHome, 'settings.json'), JSON.stringify({ enabledPlugins: ['files-git'] }));
const git = (...args) => execFileSync('git', args, {
  cwd: run.workDir, windowsHide: true, encoding: 'utf8',
});
const write = (name, value) => fs.writeFileSync(join(run.workDir, name), value);
git('init', '-q', '-b', 'work');
git('config', 'user.name', 'Fixture');
git('config', 'user.email', 'fixture@example.invalid');
git('config', 'commit.gpgsign', 'false');
git('config', 'core.autocrlf', 'false');

const remote = join(run.appHome, 'origin.git');
const other = join(run.appHome, 'other');
git('init', '--bare', '-q', '-b', 'work', remote);
write('base.txt', 'start');
git('add', '.');
git('commit', '-qm', 'start');
git('remote', 'add', 'origin', remote);
git('push', '-qu', 'origin', 'work');
git('clone', '-q', remote, other);
const peer = (...args) => git('-C', other, ...args);
peer('config', 'user.name', 'Fixture');
peer('config', 'user.email', 'fixture@example.invalid');
peer('config', 'commit.gpgsign', 'false');
peer('push', '-q', 'origin', 'HEAD:refs/heads/other/topic');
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
  await cdp.evaluate("window.plug.action('space.new',{name:'Review',folder:" + JSON.stringify(run.workDir) + "})");
  const button = `document.querySelector('[aria-label="Files & Git"]')`;
  await wait(button);
  await cdp.evaluate(button + '.click()');

  async function press(expression) {
    await wait(expression);
    const rect = await cdp.evaluate(expression + '.getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.send('Input.dispatchMouseEvent', {
        type, x: rect.x + 10, y: rect.y + 9, button: 'left', clickCount: 1,
      });
  }
  const menu = select('branch-menu');
  const open = async () => {
    await press(select('branch-toggle'));
    await wait(select('branch-search'));
  };
  const done = async branch => {
    await wait('!' + menu + ' && ' + select('branch-toggle') + '?.textContent.includes(' + JSON.stringify(branch) + ')');
    assert.equal(git('branch', '--show-current').trim(), branch);
  };
  const dismiss = async () => {
    await press(select('branch-toggle'));
    await wait('!' + menu);
  };
  await open();
  git('commit', '-qm', 'external', '--allow-empty');
  await click('branch-push');
  await wait(menu + "?.textContent.includes('Branch or remote changed')");
  assert.notEqual(git('rev-parse', 'HEAD'), git('--git-dir', remote, 'rev-parse', 'work'));
  await dismiss();
  await open();
  await click('branch-push');
  await done('work');
  peer('pull', '-q', '--ff-only');
  git('branch', 'docs/update');
  git('branch', 'feature/layout');
  await open();
  const height = await cdp.evaluate(menu + '.offsetHeight');
  await press(select('branch-fetch'));
  await wait(menu + "?.querySelector('[role=status]')");
  assert.equal(await cdp.evaluate(menu + '.offsetHeight'), height);
  await wait(select('branch-switch-refs/remotes/origin/other/topic'));
  await wait(select('branch-search') + "?.contains(document.activeElement)");
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
    await sleep(320);
    await cdp.screenshot(join(run.screensDir, 'branches-' + width + '.png'));
    assert.ok(await cdp.evaluate(menu + '.getBoundingClientRect().right <= innerWidth'));
  }
  await click('branch-switch-refs/remotes/origin/other/topic');
  await done('other/topic');
  const upstream = () => git('rev-parse', '--abbrev-ref', '@{upstream}').trim();
  assert.equal(upstream(), 'origin/other/topic');
  await open();
  await press(select('branch-new'));
  await wait(menu + "?.textContent.includes('Create and switch from other/topic')");
  await cdp.key('Escape', 'Escape', 27);
  await wait(select('branch-new'));
  await wait(select('branch-search') + "?.contains(document.activeElement)");
  await cdp.send('Input.insertText', { text: 'feature/test' });
  await press(select('branch-create'));
  await done('feature/test');
  const second = join(run.appHome, 'second.git');
  git('init', '--bare', '-q', second);
  git('remote', 'add', 'second', second);
  await open();
  await click('branch-remote-second');
  await wait(menu + "?.textContent.includes('Publish to second/feature/test')");
  git('remote', 'set-url', '--push', 'second', remote);
  await click('branch-push');
  await wait(menu + "?.textContent.includes('Branch or remote changed')");
  assert.equal(git('--git-dir', remote, 'branch', '--list', 'feature/test'), '');
  assert.equal(git('--git-dir', second, 'branch', '--list', 'feature/test'), '');
  git('config', '--unset-all', 'remote.second.pushurl');
  await dismiss();
  await open();
  await click('branch-remote-second');
  await wait(menu + "?.textContent.includes('Publish to second/feature/test')");
  await click('branch-push');
  await done('feature/test');
  assert.equal(upstream(), 'second/feature/test');
  git('commit', '-qm', 'next', '--allow-empty');
  await open();
  await click('branch-push');
  await done('feature/test');
  assert.equal(git('--git-dir', second, 'rev-parse', 'refs/heads/feature/test'), git('rev-parse', 'HEAD'));
  await open();
  await click('branch-switch-refs/heads/work');
  await done('work');
  console.log('PASS fetch, remote tracking, create, publish, push and local switch');
  const advance = () => {
    peer('commit', '-qm', 'advance', '--allow-empty');
    peer('push', '-q', 'origin', 'work');
  };
  advance();
  await open();
  const beforePull = git('rev-parse', 'HEAD');
  git('remote', 'set-url', 'origin', second);
  await click('branch-pull');
  await wait(menu + "?.textContent.includes('Branch or remote changed')");
  assert.equal(git('rev-parse', 'HEAD'), beforePull);
  git('remote', 'set-url', 'origin', remote);
  await dismiss();
  console.log('PASS changed push and fetch URLs behind unchanged remote names');
  await open();
  await click('branch-pull');
  await done('work');
  assert.equal(git('rev-parse', 'HEAD'), peer('rev-parse', 'HEAD'));
  git('commit', '-qm', 'local', '--allow-empty');
  const local = git('rev-parse', 'HEAD');
  advance();
  await open();
  await click('branch-pull');
  await wait(menu + "?.textContent.includes('fast-forward')");
  assert.equal(git('rev-parse', 'HEAD'), local);
  assert.equal(git('status', '--porcelain'), '');
  console.log('PASS fast-forward pull and refusal on divergence');
  await dismiss();
  git('remote', 'remove', 'origin');
  git('remote', 'remove', 'second');
  await open();
  await wait(menu + "?.textContent.includes('No Git remote configured')");
  for (const id of ['branch-push', 'branch-pull', 'branch-fetch'])
    assert.equal(await cdp.evaluate('!!' + select(id)), false);
  console.log('PASS stale HEAD refusal, explicit publish destination and missing remotes');
  await dismiss();
  const oid = git('rev-parse', 'HEAD').trim();
  const refs = Array.from({ length: 125 }, (_, i) => 'create refs/heads/topic/' + String(i).padStart(3, '0') + ' ' + oid);
  execFileSync('git', ['update-ref', '--stdin'], { cwd: run.workDir, windowsHide: true, input: refs.join('\n') + '\n' });
  await open();
  const list = select('branch-list');
  await wait(list + '?.scrollHeight > 3000');
  await cdp.key('ArrowUp', 'ArrowUp', 38);
  await wait(select('branch-switch-refs/heads/topic/124'));
  assert.ok(await cdp.evaluate(list + '.childElementCount < 40'));
  await cdp.send('Input.insertText', { text: 'topic/12' });
  await wait(list + '?.scrollTop === 0');
  await cdp.key('ArrowDown', 'ArrowDown', 40);
  await cdp.key('ArrowDown', 'ArrowDown', 40);
  await cdp.key('Enter', 'Enter', 13);
  await done('topic/121');
  await open();
  await cdp.send('Input.insertText', { text: 'work' });
  await click('branch-switch-refs/heads/work');
  await done('work');
  console.log('PASS virtual scrolling, search and keyboard switching');
  await click('workspace-explorer');
  await click('explorer-base.txt');
  const lines = select('git-file-source') + "?.shadowRoot?.querySelector('.view-lines')";
  await wait(lines + "?.textContent.includes('start')");
  await press(lines);
  await cdp.send('Input.insertText', { text: 'draft' });
  await wait(lines + "?.textContent.includes('draft')");
  await open();
  await click('branch-switch-refs/heads/feature/test');
  await wait(menu + "?.textContent.includes('Save your open drafts')");
  assert.equal(git('branch', '--show-current').trim(), 'work');
  assert.equal(git('status', '--porcelain'), '');
  console.log('PASS draft protection');
} catch (e) {
  console.error((await host?.cdp.evaluate('document.body.innerText'))?.slice(-550));
  console.error(host?.getOutput().err.slice(-800));
  await host?.cdp.screenshot(join(run.screensDir, 'failure.png'));
  throw e;
} finally {
  await host?.close();
  if (core) await stopIsolatedCore(run);
}
