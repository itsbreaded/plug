// Test the receipt of reports for the advertised inventory, independently of
// whether a particular installed harness provides a native integration.
import assert from 'node:assert/strict';
import { hcCommand, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix:'plug-harness-reports' });
const fixture = String.raw`
  process.stdin.setRawMode(true);
  let input = '';
  process.stdin.on('data', bytes => {
    input += bytes.toString().replace(/[\r\n]/g,'');
    while (input.includes(';')) {
      const [message, ...rest] = input.split(';');
      input = rest.join(';');
      const [app,state] = message.split(',');
      process.stdout.write('\x1b]7501;state=' + state + ':app=' + app + '\x07');
    }
  });
  console.log('REPORT_READY');
`;
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const ev = code => host.cdp.evaluate(code);
  const wait = code => host.cdp.waitFor(code, {label: code, timeoutMs: 6000, intervalMs: 25});
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")');
  await ev(`window.k=__plug.kernel;window.q=s=>document.querySelector(s);
    window.command=(command,args={})=>k.invokeAdvertisedCommand({owner:'harness-support',command,args},
      undefined,new AbortController().signal); true`);
  const harnesses = (await ev("command('integration.list',{machine:null})")).map(item => item.harness);
  assert.equal(new Set(harnesses).size, 25);
  const space = await ev("window.plug.action('space.new'," + JSON.stringify({
    name:'Reports',folder:run.workDir,argv:[process.execPath,'-e',fixture],
  }) + ")");
  const address = space.terminal.address;
  await wait("document.body.innerText.includes('REPORT_READY')");
  const other = await ev("window.plug.action('tab.new'," + JSON.stringify({
    spaceId:space.spaceId, folder:run.workDir,
  }) + ")");
  const report = async (app,state) => {
    const reply = hcCommand(['send',address,app+','+state+';'],run.env);
    assert.equal(reply.status,0,reply.stderr);
    await wait(`k.getState().world.terminals.some(t=>t.address==='${address}' &&
      t.status?.app==='${app}' && t.status.state==='${state}')`);
    const agents = await ev("command('agent.list')");
    assert.equal(agents.length,1);
    assert.equal(agents[0].harness,app);
    assert.equal(agents[0].state,state);
    assert.equal(agents[0].sessionId,null);
    assert.equal(agents[0].promptAvailable,false);
    assert.equal(agents[0].fresh,true);
  };
  for (const [alias, target] of [['agy', 'antigravity-cli'], ['codex-cli', 'codex'], ['github-copilot', 'copilot']]) {
    await report(alias, 'working');
    const rows = await ev("command('integration.list',{machine:null})");
    assert.deepEqual(rows.filter(row => row.liveReports).map(row => [row.harness, row.liveReports]), [[target, 1]]);
    console.log('Native alias and integration count passed', alias, target);
  }
  for (const app of harnesses) {
    await ev(`k.getApi().focusTerminalAddress('${other.terminal.address}'); true`);
    await wait(`k.getActiveAddress()==='${other.terminal.address}'`);
    await report(app,'working');
    await wait("!!q('.plug-agent-section-head.working')");
    await report(app,'done');
    await wait("!!q('.plug-toast-action')");
    await ev("q('.plug-toast-action').click()");
    await wait(`k.getActiveAddress()==='${address}' && !q('.plug-toast-action')`);
    await report(app,'idle');
    console.log('Report and notification passed',app);
  }
} finally {
  try { await host?.close(); } finally { stopIsolatedCore(run); }
}
