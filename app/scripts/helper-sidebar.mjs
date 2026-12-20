import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hcCommand, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-helpers' });
run.env.PLUG_BACKGROUND_TEST = '1';
const script = join(run.workDir, 'probe.cjs');
writeFileSync(script, String.raw`
  process.stdin.setRawMode(true);
  function report(state) {
    process.stdout.write('\x1b]7501;state=' + state + ':app=codex\x07');
  }
  report(process.argv[2]);
  console.log('ready-' + process.argv[2]);
  process.stdin.on('data', bytes => {
    console.log('input-' + bytes);
    if (String(bytes).includes('b')) report('blocked');
    if (String(bytes).includes('w')) report('working');
    if (String(bytes).includes('d')) report('done');
    if (String(bytes).includes('x')) process.exit(0);
  });
`);
let app;
try {
  await startIsolatedCore(run);
  app = await launchApp(run);
  const { cdp } = app;
  const ev = code => cdp.evaluate(code);
  const wait = code => cdp.waitFor(code, { label: code, timeoutMs: 12000 });
  const click = selector => ev(`q('${selector}').click()`);
  const shot = async name => {
    for (const width of [1280, 680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      await cdp.screenshot(join(run.screensDir, name + width + '.png'));
    }
  };
  console.log(run.screensDir);
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  const space = await ev('window.q=s=>document.querySelector(s); window.k=__plug.kernel; k.getApi().spaceNew({name:"Development"})');
  const tab = await ev('window.plug.action("tab.new",' + JSON.stringify({
    spaceId: space.spaceId, folder: run.workDir, argv: [process.execPath, script, 'idle'],
  }) + ')');
  const parent = tab.terminal.address;
  const spawn = (name, owner, status, flags = []) => {
    const res = hcCommand(['run', '--bg', '--no-notify', ...flags, '--name', name, '--parent', owner,
      '--cwd', run.workDir, '--', process.execPath, script, status], run.env);
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout).address;
  };
  const before = await ev('JSON.stringify(k.getState().world.docs)');
  const child = spawn('review', parent, 'working');
  const nested = spawn('tests', child, 'working');
  spawn('docs', parent, 'idle');
  await wait("document.querySelectorAll('[data-helper]').length===3 && !!q('.plug-agent-section-head.working')");
  assert.equal(await ev("q('.plug-agent-mark').classList.contains('idle')"), true);
  assert.deepEqual(await ev("Array.from(document.querySelectorAll('.plug-helper-label'),e=>e.innerText)"), ['review', 'tests', 'docs']);
  await shot('expanded');
  const getChild = () => JSON.parse(hcCommand(['get', child], run.env).stdout);
  const original = getChild();
  const originalPane = await ev('k.getActiveAddress()');
  const openChild = async () => {
    await click('[data-helper=' + child + ']');
    await wait("!!q('.plug-helper-peek [data-helper-place=tab]')");
  };
  for (const place of ['show', 'right', 'down', 'tab']) {
    await openChild();
    if (place !== 'tab') {
      await click('.plug-helper-placement .plug-tab-add');
      await wait("!!q('.plug-helper-placement :popover-open')");
      if (place === 'show') await shot('placements');
    }
    await click('[data-helper-place=' + place + ']');
    if (place === 'show') {
      await wait(`!!q('[data-helper-temporary=${child}] .terminal-surface')`);
      assert.equal(await ev('JSON.stringify(k.getState().world.docs)'), before);
      await wait(`k.manager.getInputOwner()==='${child}'`);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'q', code: 'KeyQ', text: 'q' });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'q', code: 'KeyQ' });
      await sleep(250);
      assert.match(hcCommand(['read', '--lines', '0', child], run.env).stdout, /input-q/);
      // Catch paste before IPC so this exercise never reads the user's clipboard.
      await ev(`window.pastes=[];window.savedBridge=k.bridge;k.bridge={
        ...savedBridge,action:async(name,args)=>{pastes.push([name,args.address])}
      };true`);
      try {
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV', modifiers: 10 });
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', modifiers: 10 });
        assert.deepEqual(await ev('pastes'), [['terminal.paste', child]]);
      } finally {
        await ev('k.bridge=savedBridge;true');
      }
      await shot('temporary');
      await cdp.key('Escape', 'Escape', 27, { modifiers: 8, shiftKey: true });
      await wait("!q('[data-helper-temporary]')");
    } else {
      await wait(`k.getActiveAddress()==='${child}' && !!q('[data-helper-park=${child}]')`);
      assert.equal(getChild().keep, true);
      if (place !== 'tab') {
        const axis = place === 'right' ? 'x' : 'y';
        assert.ok(await ev(`q('[data-plug-terminal-address=${child}]').getBoundingClientRect().${axis} >
          q('[data-plug-terminal-address=${originalPane}]').getBoundingClientRect().${axis}`));
      }
      await shot(place);
      await click('[data-helper-park=' + child + ']');
      await wait(`k.getActiveAddress()==='${originalPane}' && !q('[data-helper-park=${child}]')`);
    }
    const current = getChild();
    assert.equal(current.created_ms, original.created_ms);
    assert.equal(current.parent, parent);
    assert.equal(current.keep, false);
    assert.equal(current.state, 'live');
    console.log('Verified helper placement', place);
  }
  await ev("k.getApi().openOverlay('settings')");
  await wait("!!q('#plug-helpers')");
  await ev("q('#plug-helpers').value='folded';q('#plug-helpers').dispatchEvent(new Event('change',{bubbles:true}))");
  await wait("!q('[data-helper]')");
  await ev("k.getApi().openOverlay(null)");
  await click('.plug-helper-fold');
  await wait("!!q('[data-helper]')");
  await click('.plug-helper-icon');
  await wait("!q('[data-helper]') && q('.plug-helper-fold').innerText.trim()==='3'");
  await shot('folded');
  await ev("k.getApi().setLayoutState('plug.agents.helpers','shown')");
  await sleep(500);
  await cdp.send('Page.reload');
  await sleep(1000);
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-helper-fold")');
  await ev('window.q=s=>document.querySelector(s); window.k=__plug.kernel; true');
  assert.equal(await ev("q('.plug-helper-fold').ariaExpanded"), 'false');
  const signalChild = key => {
    const result = hcCommand(['keys', nested, key], run.env);
    assert.equal(result.status, 0, result.stderr);
  };
  signalChild('b');
  await wait("!!q('.plug-helper-fold:disabled') && !!q('.plug-agent-section-head.blocked') && !!q('.plug-helper .blocked')");
  await shot('blocked');
  await wait("!!q('.plug-toast-action')");
  await click('.plug-toast-action');
  await wait(`!!q('.plug-helper-peek [data-plug-terminal-address="${nested}"] .terminal-surface')`);
  await shot('peek');
  const point = await ev("(()=>{const r=q('.plug-helper-peek .terminal-surface').getBoundingClientRect();return {x:r.x+25,y:r.y+20}})()");
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', text: 'w' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW' });
  await wait("!q('[data-helper]') && !!q('.plug-agent-section-head.working')");
  await ev("k.setKeys({terminal:{'shift-esc':'',f8:'terminal.dismiss_transient'}})");
  await cdp.key('Escape', 'Escape', 27, { modifiers: 8, shiftKey: true });
  assert.ok(await ev("!!q('.plug-helper-peek')"));
  await cdp.key('F8', 'F8', 119);
  await wait("!q('.plug-helper-peek')");
  await ev('k.setKeys({})');
  assert.match(hcCommand(['read', '--lines', '0', nested], run.env).stdout, /input-w/);
  assert.doesNotMatch(hcCommand(['read', '--lines', '0', parent], run.env).stdout, /input-w/);
  await click('.plug-helper-fold');
  await wait("!!q('[data-helper]')");
  await click('[data-helper=' + child + ']');
  await wait("!!q('.plug-helper-peek')");
  await click('.plug-helper-peek [data-helper-close]');
  await click('.plug-agent-sort');
  await click('.plug-agent-sort + .plug-menu button:last-child');
  await wait("q('.plug-agent-section-label').innerText==='Development' && !!q('[data-helper]')");
  await click('.plug-agent-pin');
  await wait("!!q('.plug-agent-section-head.pinned') && !!q('[data-helper]')");
  await click('.plug-agent-pin');
  await wait("!q('.plug-agent-section-head.pinned') && !!q('[data-helper]')");
  assert.equal(await ev('JSON.stringify(k.getState().world.docs)'), before);
  // Completing a turn and closing a viewer must both leave the PTY alive.
  const live = address => `k.getState().world.terminals.some(t=>t.address==='${address}' && t.state==='live')`;
  signalChild('d');
  await wait(`k.getState().world.terminals.find(t=>t.address==='${nested}')?.status?.state==='done'`);
  await wait(`!!q('[data-helper=${nested}] .idle')`);
  await click('[data-helper=' + nested + ']');
  await wait("!!q('.plug-helper-peek')");
  signalChild('x');
  await wait(`!${live(nested)} && !q('.plug-helper-peek') && !q('[data-helper=${nested}]')`);
  assert.ok(await ev(live(child)));
  assert.ok(await ev(live(parent)));
  // Explicit kill reaches hidden independent helpers, but a Space label
  // protects the child and everything below it from the extra walk.
  const independent = ['--outlive-parent'];
  const branch = spawn('branch', parent, 'idle');
  const hidden = spawn('hidden', branch, 'idle', independent);
  const grandchild = spawn('hidden-leaf', hidden, 'idle', independent);
  const labeled = spawn('placed', branch, 'idle', [...independent, '--label', 'herdr.space=elsewhere']);
  const protectedLeaf = spawn('placed-leaf', labeled, 'idle', independent);
  await wait(live(protectedLeaf));
  await wait("k.getState().world.docs.some(doc=>doc.spaces.some(space=>space.id==='elsewhere'))");
  const withPlacement = await ev('JSON.stringify(k.getState().world.docs)');
  await click('[data-helper=' + hidden + ']');
  await wait("!!q('.plug-helper-peek')");
  const result = await ev(`window.plug.action('terminal.kill',{
    address:'${branch}', coreId:k.getState().world.coreId,
    created_ms:k.getState().world.terminals.find(t=>t.address==='${branch}').created_ms
  })`);
  assert.deepEqual(result.killed, [grandchild, hidden, branch]);
  await wait(`!${live(branch)} && !${live(hidden)} && !${live(grandchild)} && !q('.plug-helper-peek')`);
  for (const address of [parent, child, labeled, protectedLeaf]) assert.ok(await ev(live(address)));
  assert.equal(await ev('JSON.stringify(k.getState().world.docs)'), withPlacement);
  const survivor = spawn('independent', parent, 'idle', independent);
  await wait(`!!q('[data-helper=${survivor}]')`);
  await ev(`k.focusTerminalAddress('${parent}')`);
  await wait(`k.getActiveAddress()==='${parent}'`);
  await ev("k.dispatchAction('tab.close')");
  await wait(`!${live(parent)} && !${live(child)} && !q('[data-helper=${survivor}]')`);
  assert.ok(await ev(live(survivor)));
  const remaining = JSON.parse(hcCommand(['get', survivor], run.env).stdout);
  assert.equal(remaining.state, 'live');
  assert.equal(remaining.die_with_parent, false);
  await app.close();
  app = null;
  assert.equal(JSON.parse(hcCommand(['get', survivor], run.env).stdout).state, 'live');
  console.log('Verified done, helper exit during peek, parent tab close and independent survival.');
  console.log('Verified hierarchy, urgency, folds, notification peek, input isolation, grouping and pinning.');
} catch (error) {
  console.error(await app?.cdp.evaluate('document.body.innerText.slice(0,800)'));
  throw error;
} finally {
  await app?.close();
  await stopIsolatedCore(run);
}
