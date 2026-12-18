import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { resultsDir, launchApp, prepareRun, startIsolatedCore, testSshTarget, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun({ prefix: 'plug-theme' });
const remote = process.argv.includes('--remote');
const SSH_TARGET = remote ? testSshTarget() : null;
const session = 'plug-theme-' + randomUUID().slice(0, 12);
const screenshot = (width) => join(resultsDir, (remote ? 'theme-ssh-' : 'theme-') + width + '.png');
const ssh = (command) =>
  execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', SSH_TARGET, command], {
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
  }).trim();
const hc = `HC_SESSION=${session} ~/.local/bin/hc`;
const socket = `/herdr-core/${session}.sock`;
let host,
  core,
  started = false;
try {
  core = await startIsolatedCore(run);
  host = await launchApp(run, { testMode: true });
  const ev = (expr) => host.cdp.evaluate(expr);
  const wait = (expr, label) =>
    host.cdp.waitFor(expr, { label, timeoutMs: remote ? 30000 : 10000, intervalMs: 25 });
  const frame = () => ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  await wait('!!window.__plug?.kernel && !!document.querySelector(".plug-shell")', 'shell');
  await ev('window.plugTest.setWindowSize(1200,760)');
  await ev(`window.k=window.__plug.kernel; window.ctx=()=>k.getActiveContext();
    window.active=()=>k.manager.records.get(ctx().address).surface;
    true`);
  if (remote) {
    const status = JSON.parse(ssh(`${hc} server status --json`));
    assert.equal(status.live, 0);
    assert.ok(ssh(`grep -F '${socket}' /proc/net/unix`).endsWith(socket));
    started = true;
    console.log('SSH session', session, status.core.id);
    const machine = await ev(
      `window.plug.action('machine.add',{name:'test-remote',target: ${JSON.stringify(SSH_TARGET)},session:'${session}'})`,
    );
    assert.equal(machine.session, session);
    await wait(
      `k.getState().world.machines.some(m=>m.name==='test-remote' && m.session==='${session}' && m.connected)`,
      'SSH machine',
    );
    await ev(
      `window.plug.action('space.new',{name:'Theme tests',machine:'test-remote',folder:'/tmp',argv:['/usr/bin/node','-e','process.stdin.resume()']})`,
    );
  } else {
    await ev("k.getApi().spaceNew({name:'Theme tests'})");
  }
  await wait("ctx().spaceEntry?.space.name==='Theme tests' && !!ctx().address", 'space');
  const argv = [
    remote ? '/usr/bin/node' : 'node',
    '-e',
    String.raw`
    process.stdin.setRawMode(true);
    process.stdin.on('data',b=>process.stdout.write(b.toString()==='x'?'\x1b[31mNEW_RED\x1b[0m\r\n':'INPUT'+b.toString('hex')));
    for(let i=0;i<180;i++)process.stdout.write('PLAIN'+i+' \x1b[31mRED\x1b[0m \x1b[38;2;12;34;56mFIXED\x1b[0m\r\n');
  `,
  ];
  await ev(
    `window.plug.action('tab.new',{spaceId:ctx().spaceEntry.space.id,machine:ctx().machine,argv:${JSON.stringify(argv)}})`,
  );
  const next = () => ev("k.dispatchAction('tab.next')");
  await next();
  await wait("document.querySelector('.wterm')?.textContent.includes('PLAIN179')", 'output');
  await ev(`window.live=active(); window.hiddenAddr=ctx().address; true`);
  await ev(`k.dispatchAction('pane.split:right',{argv:${JSON.stringify(argv)}})`);
  await wait(
    "[...document.querySelectorAll('.wterm')].filter(el=>el.textContent.includes('PLAIN179')).length===2",
    'split output',
  );
  if (remote) {
    assert.ok(await ev("hiddenAddr.startsWith('test-remote/') && ctx().address.startsWith('test-remote/')"));
    assert.equal(JSON.parse(ssh(`${hc} server status --json`)).live, 3);
  }
  await ev(`window.reader=active(); reader.setScrollTop(40*reader.getCellSize()[1]+5);true`);
  await frame();
  const top = await ev('reader.element.scrollTop');
  assert.ok(top > 0);
  const check = async (id) => {
    await frame();
    const errors = await ev(`(() => {
      const errors=[];
      const t=k.getState().theme;
      const rgb=c=>{const e=document.createElement('span');e.style.color=c;document.body.append(e);const v=getComputedStyle(e).color;e.remove();return v};
      if(k.getState().themeId!=='${id}' || k.getState().settings.theme!=='${id}')errors.push('stale theme '+k.getState().themeId);
      if(active()!==reader || k.manager.records.get(hiddenAddr)?.surface!==live)errors.push('replaced terminal');
      if(reader.element.scrollTop!==${top})errors.push('history moved');
      for(const s of [live,reader]){
        const el=s.element;
        const css=getComputedStyle(el);
        for(const [key,value] of Object.entries({'--term-bg':t.background,'--term-fg':t.foreground,'--term-cursor':t.accent,...Object.fromEntries(t.ansi.map((c,i)=>['--term-color-'+i,c]))})){
          if(rgb(css.getPropertyValue(key))!==rgb(value))errors.push(key);
        }
        for(const [key,value] of Object.entries({
          '--plug-scrollbar':'color-mix(in srgb, '+t.foreground+' 26%, transparent)',
          '--plug-scrollbar-hover':'color-mix(in srgb, '+t.foreground+' 46%, transparent)',
          '--term-selection-bg':getComputedStyle(document.documentElement).getPropertyValue('--term-selection-bg').trim()
        })){
          if(css.getPropertyValue(key).trim()!==value)errors.push(key);
        }
        if(el.textContent.includes('INPUT'))errors.push('unexpected input to shell');
        const box=el.getBoundingClientRect();
        const row=[...el.querySelectorAll('.term-row')].find(r=>r.getBoundingClientRect().top>=box.top && r.textContent.includes('FIXED'));
        if(!row){errors.push('missing row');continue}
        const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);
        const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
        for(const [word,color] of [['PLAIN',t.foreground],['RED',t.ansi[1]],['FIXED','rgb(12, 34, 56)']]){
          const n=nodes.find(n=>n.textContent.includes(word));
          const actual=n && getComputedStyle(n.parentElement).color;
          if(actual!==rgb(color))errors.push([s===reader?'reader':'live',word,actual,color,row.innerHTML.slice(0,260)]);
        }
      }
      return errors;
    })()`);
    console.log(id, JSON.stringify(errors));
    if (errors.length) process.exitCode = 1;
  };
  const select = (id) => ev(`k.setSettings({theme:${JSON.stringify(id)}})`);
  for (const id of ['light', 'cyberpunk', 'modern-dark', 'graphite-aqua', 'dark']) {
    await select(id);
    await check(id);
    if (id === 'cyberpunk') await host.cdp.screenshot(screenshot(1200));
  }
  await next();
  await wait('!k.manager.records.get(hiddenAddr).container && active()!==reader', 'hidden');
  await select('light');
  await next();
  await wait('!!k.manager.records.get(hiddenAddr).container && active()===reader', 'restored');
  await wait('!k.manager.records.get(ctx().address).scrollRestore', 'restored viewport after remount');
  await check('light');
  await ev(`window.realFetch=window.fetch;
    window.fetch=async (...args)=>{
      window.fetch=realFetch;
      const response=await realFetch(...args);
      await new Promise(r=>window.releaseTheme=r);
      return response;
    };
    window.pendingTheme=k.setSettings({theme:'dark'});true`);
  await wait('!!window.releaseTheme', 'held theme');
  await select('light');
  await ev('releaseTheme();pendingTheme');
  await check('light');
  await ev('window.plugTest.setWindowSize(940,600)');
  await wait('innerWidth===940 && !k.manager.records.get(hiddenAddr).fitSettleTimer', 'narrow window');
  await ev('window.plug.sendInput(hiddenAddr,[120])');
  await wait("live.element.textContent.includes('NEW_RED')", 'new output');
  await frame();
  assert.equal(
    await ev(`(() => {
    const span=[...live.element.querySelectorAll('span')].find(s=>s.textContent==='NEW_RED');
    const expected=document.createElement('span');
    expected.style.color=k.getState().theme.ansi[1];
    document.body.append(expected);
    const ok=!!span && getComputedStyle(span).color===getComputedStyle(expected).color;
    expected.remove();
    return ok;
  })()`),
    true,
    'fresh output uses new ANSI palette',
  );
  await host.cdp.screenshot(screenshot(940));
  {
    const probe = [
      remote ? '/usr/bin/node' : 'node',
      '-e',
      String.raw`
      process.stdin.setRawMode(true);
      process.stdout.write('READY');
      process.stdin.on('data', b=>{
        if(b.toString()==='s') process.stdout.write('\x1b[?1049h\x1b[?2031$p');
        else if(b.toString()==='f') process.stdout.write('\x1b[?2031lDISABLED\r\n');
        else {
          process.stdout.write('GOT'+b.toString('hex')+'\r\n');
          if(b.toString().includes('2031;2')) process.stdout.write('\x1b[?2031hENABLED\r\n');
        }
      });
    `,
    ];
    await ev(`k.dispatchAction('pane.split:down',{argv:${JSON.stringify(probe)}})`);
    const output = (text) => wait(`active().element.textContent.includes('${text}')`, text);
    await output('READY');
    await ev('window.plug.sendInput(ctx().address,[115])');
    await output('ENABLED');
    await select('dark');
    await output('GOT1b5b3f3939373b316e');
    await ev('window.plug.sendInput(ctx().address,[102])');
    await output('DISABLED');
    await select('light');
    await frame();
    await ev('new Promise(r=>setTimeout(r,250))');
    await ev('window.plug.sendInput(ctx().address,[120])');
    await output('GOT78');
    const received = await ev("active().element.textContent.split('DISABLED').pop()");
    assert.doesNotMatch(received, /1b5b3f3939373b/);
    console.log('Opt-in theme reports passed');
  }
} finally {
  try {
    await host?.close();
  } finally {
    try {
      if (core) stopIsolatedCore(run);
    } finally {
      if (started) {
        assert.ok(JSON.parse(ssh(`${hc} server stop`)).stopped);
        assert.equal(ssh(`grep -F '${socket}' /proc/net/unix || true`), '');
        console.log('SSH test socket closed');
      }
    }
  }
}
