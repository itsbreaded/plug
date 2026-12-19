import assert from 'node:assert/strict';

export const fixture = String.raw`process.stdin.setRawMode(true);
process.stdout.write('\x1b]7501;state=working:app=codex\x07fixture-ready');
process.stdin.resume()`;

export async function checkHelper({ ev, wait, hc, parent, id, link }) {
  const address = 'peer/' + id;
  const original = hc('get', id);
  const open = async () => {
    await wait(`!!q('[data-helper="${address}"]')`);
    await ev(`q('[data-helper="${address}"]').click()`);
    await wait("!!q('.plug-helper-peek .terminal-surface')?.textContent.includes('fixture-ready')");
  };
  await open();
  await ev(`window.target={address:'${address}',coreId:world().coreId,peerId:machine().raw.id,
    created_ms:world().terminals.find(t=>t.address==='${address}').created_ms};true`);
  await link.disconnect();
  await wait('!machine()?.connected');
  await wait("!q('.plug-helper-peek')");
  await assert.rejects(ev("window.plug.action('terminal.kill',target)"), /Refresh the terminal selection/);
  assert.equal(hc('get',id).pid,original.pid);
  await link.reconnect();
  await wait('machine()?.connected');
  const previous = await ev('k.getActiveAddress()');
  await open();
  await ev("q('[data-helper-place=tab]').click()");
  await wait(`k.getActiveAddress()==='${address}' && !!q('[data-helper-park="${address}"]')`);
  await ev(`q('[data-helper-park="${address}"]').click()`);
  await wait(`k.getActiveAddress()===${JSON.stringify(previous || parent)}`);
  assert.equal(hc('get',id).pid,original.pid);
  await assert.rejects(ev("window.plug.action('terminal.kill',{...target,peerId:'replaced'})"), /Refresh the terminal selection/);
  assert.equal(hc('get',id).pid,original.pid);
  const result = await ev("window.plug.action('terminal.kill',target)");
  assert.deepEqual(result.killed,[address]);
  await wait(`!q('[data-helper="${address}"]')`);
  assert.equal(hc('get',parent.slice(5)).state,'live');

  return { open, address };
}
