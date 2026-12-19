import assert from 'node:assert/strict';
import { join } from 'node:path';
import { sleep } from './lib-run.mjs';

// Inject into the real destination process, after transfer and its last preflight.
// Another Node process edits the file in place at the exact rename boundary.
function armWriter() {
  const fs = require('node:fs');
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    const file = process.argv[1];
    if (from === file || to === file) {
      fs.renameSync = rename;
      require('node:child_process').execFileSync(process.execPath, ['-e', `
        const fs = require('node:fs'), file = process.argv[1];
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('const ', 'let   '));
      `, '--', file], { windowsHide: true });
    }
    return rename(from, to);
  };
}

export async function raceSave(cdp, filename, read, screens, moveAside) {
  const ev = expr => cdp.evaluate(expr);
  const lines = `document.querySelector('[data-files-id="git-file-source"]')?.shadowRoot?.querySelector('.view-lines')`;
  const before = read();
  assert.match(before, /const /);
  const rect = await ev(lines + '.getBoundingClientRect().toJSON()');
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x: rect.x + 9, y: rect.y + 8, button: 'left', clickCount: 1 });
  const ctrl = { modifiers: 2, ctrlKey: true };
  await cdp.key('Home', 'Home', 36, ctrl);
  await cdp.send('Input.insertText', { text: 'pendingDraft' });
  await cdp.waitFor(lines + "?.textContent.includes('pendingDraft')");
  await ev(`{
    const host = window.__plug.kernel.plugins.get('files-git').ctx.host;
    const spawn = host.spawn;
    host.spawn = async (program, args, options) => {
      const index = args.indexOf('-e');
      if (index < 0 || !args.some(arg => arg.endsWith(${JSON.stringify(filename)}))) return spawn(program, args, options);
      host.spawn = spawn;
      args[index+1] = ${JSON.stringify('(' + armWriter + ')();')} + args[index+1];
      const child = await spawn(program, args, options);
      child.completed.then(() => { window.raceFinished = true; });
      return child;
    };
  } true`);
  await cdp.key('s', 'KeyS', 83, ctrl);
  await cdp.waitFor('window.raceFinished', { timeoutMs: 25000 });
  assert.equal(read(), before.replace('const ', 'let   '), 'External edit at the rename boundary must survive');
  await cdp.waitFor("document.body.innerText.includes('changed on disk')", { timeoutMs: 12000 });
  for (const width of [1280, 680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    assert.ok(await ev(lines + "?.textContent.includes('pendingDraft')"));
    await cdp.screenshot(join(screens, 'save-conflict-' + width + '.png'));
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  console.log('PASS: concurrent edit at rename preserved on disk and draft retained');

  // The user moved the conflicting version aside. A new, explicit Save may
  // now recreate the missing file without touching the competing version.
  const readMoved = moveAside();
  const save = `document.querySelector('[data-files-id="file-save"]')`;
  await cdp.waitFor(save + "?.textContent === 'Save'");
  await ev(save + '.click()');
  await cdp.waitFor('!' + save + " && !document.body.innerText.includes('changed on disk')", { timeoutMs: 25000 });
  assert.equal(read(), before.replace(/^(\uFEFF?)/, '$1pendingDraft'));
  assert.equal(readMoved(), before.replace('const ', 'let   '));
  console.log('PASS: explicit retry after rename recreated the draft and kept the other file');
}
