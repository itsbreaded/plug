import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

// Only use the isolated app's in-memory clipboard.
process.env.PLUG_BACKGROUND_TEST = '1';
const run = prepareRun({ prefix: 'plug-paste' });
const peer = prepareRun({ prefix: 'plug-paste-peer' });
const child = [
  "process.stdin.setRawMode(true);",
  "process.stdout.write('\\x1b[?2004lPrompt ready');",
  "process.stdin.on('data', bytes => {",
  "  if (bytes.toString() === '+') process.stdout.write('\\x1b[?2004h');",
  "  else if (bytes.toString() === '-') process.stdout.write('\\x1b[?2004l');",
  "  else require('fs').appendFileSync('received.bin', bytes);",
  "});",
].join('\n');
let host, core, peerCore;
try {
  core = await startIsolatedCore(run);
  peerCore = await startIsolatedCore(peer);
  assert.notEqual(peerCore.manifest.coreId, core.manifest.coreId);
  connectSessionPeer(run, peer, { delayMs: process.argv.includes('--delayed') ? 100 : 0 });
  host = await launchApp(run, { testMode: true });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  const wait = expr => cdp.waitFor(expr, { label: expr, timeoutMs: 12000 });
  await wait("window.__plug?.kernel?.getState().world.machines.some(m => m.name === 'peer' && m.connected)");
  await ev('window.k = window.__plug.kernel; true');
  for (const target of [peer, run]) {
    const options = { name: target.session, folder: target.workDir, machine: target === peer ? 'peer' : undefined,
      argv: ['node', '-e', child] };
    await ev('window.plug.action("space.new",' + JSON.stringify(options) + ').then(r => window.addr = r.terminal.address)');
    await wait('(k.focusTerminalAddress(addr), k.getActiveContext().address === addr)');
    await wait('k.manager.records.get(addr)?.surface.element.textContent.includes("Prompt ready")');
    assert.equal(await ev('addr.startsWith("peer/")'), target === peer);
    await ev('k.manager.focus(addr); true');
    let expected = '';
    for (const [enabled, modifiers, sample] of [
      [false, 2, 'dummy-one'], [true, 10, 'dummy-two'], [true, 2, 'dummy-three'],
      [false, 10, 'dummy-four'], [false, 2, 'dummy-five'],
    ]) {
      if ((await ev('k.manager.acceptsBracketedPaste(addr)')) !== enabled) {
        const toggle = (enabled ? '+' : '-').charCodeAt(0);
        await ev('window.plug.sendInput(addr,[' + toggle + '])');
        await wait('k.manager.acceptsBracketedPaste(addr) === ' + enabled);
      }
      await ev('window.plugTest.setClipboardText(' + JSON.stringify(sample) + ')');
      for (const type of ['rawKeyDown', 'keyUp']) {
        await cdp.send('Input.dispatchKeyEvent', { type, key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers });
      }
      expected += enabled ? '\x1b[200~' + sample + '\x1b[201~' : sample;
      const file = join(target.workDir, 'received.bin');
      await waitForBytes(file, expected);
    }
  }
  console.log('Local and peer paste passed', run.session);
} finally {
  try { await host?.close(); } finally {
    if (core) stopIsolatedCore(run);
    if (peerCore) stopIsolatedCore(peer);
  }
}

async function waitForBytes(file, expected) {
  let actual = '';
  for (let i = 0; i < 100; i++) {
    await new Promise(resolve => setTimeout(resolve, 40));
    try { actual = readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (actual.length >= expected.length) break;
  }
  assert.equal(actual, expected);
}
