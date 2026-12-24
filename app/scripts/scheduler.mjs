import assert from 'node:assert/strict';
import { checkPanelToolbar } from './check-panel-toolbar.mjs';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { appDir, Cdp, launchApp, prepareRun, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';
import { connectSessionPeer } from './session-test-peer.mjs';

const run = prepareRun({ prefix: 'plug-scheduler' });
const binary = join(appDir,'packages/default-bundle/mods/scheduler/generated',process.platform === 'win32' ? 'scheduler-windows.exe' : 'scheduler-linux');
const home = join(run.runDir,'worker');
run.env.PLUG_SCHEDULER_HOME = home;
run.env.PLUG_BACKGROUND_TEST = '1';
const cli = (...args) => JSON.parse(execFileSync(binary, args, { env:run.env, encoding:'utf8', windowsHide:true }));
let host, core, worker, peer, target, peerWorker;
try {
  console.log(run.screensDir);
  // A fast response before the end of input can race the host's stdin.end().
  const probe = spawn(binary,['rpc'],{ env:run.env,windowsHide:true });
  const finished = new Promise((resolve,reject) => {
    probe.once('error',reject);
    probe.once('exit',resolve);
  });
  probe.stdin.write(JSON.stringify({ command:'status' }));
  await new Promise(resolve => setTimeout(resolve,300));
  const early = probe.exitCode;
  probe.stdin.end();
  assert.equal(await finished,0);
  assert.equal(early,null,'controller exited before the host finished writing');
  core = await startIsolatedCore(run);
  const layoutOnly = process.argv.includes('--layout');
  const fast = process.argv.includes('--panel');
  if (!layoutOnly && !fast) execFileSync('go',['-C','scheduler','test','-count=1','-run','^(TestHarness|TestQuietDesktopTask)$','.'], {
    cwd:appDir, env:{ ...process.env, HC_SESSION:run.session, HC_SOCKET:run.socketPath, PLUG_SCHEDULER_TEST_CORE:core.manifest.coreId },
    windowsHide:true,stdio:'inherit',
  });
  if (!layoutOnly && process.platform === 'win32') {
    peer = prepareRun({ prefix:'plug-sc-view' });
    // Windows core processes can inherit the desktop account's USERPROFILE.
    run.env.PLUG_SCHEDULER_REMOTE_HOME = join(peer.runDir,'home');
    target = await startIsolatedCore(peer);
    assert.notEqual(core.manifest.coreId, target.manifest.coreId);
    const root = join(peer.runDir,'home','.plug-scheduler');
    fs.mkdirSync(join(root,'bin'), { recursive:true });
    const copy = join(root,'bin','scheduler.exe');
    fs.copyFileSync(binary,copy);
    // The older job has no definition and no runs on the first unfiltered page.
    const end = new Date().toISOString();
    const Runs = Array.from({length:32}, (_,i) => ({
      id:String(i+1).padStart(32,'0'), job:i ? 'Frequent job' : 'Archived job',
      state:'succeeded', start:end, end, due:end, trigger:'scheduled',
    }));
    fs.writeFileSync(join(root,'state.json'),JSON.stringify({Runs}));
    peerWorker = spawn(copy,['serve'],{ env:{...peer.env,PLUG_SCHEDULER_HOME:root}, windowsHide:true,stdio:'inherit' });
    connectSessionPeer(run,peer);
  }
  const entry = join(run.runDir,'picker.cjs');
  fs.writeFileSync(entry, `
    let used = false;
    require('electron').dialog.showOpenDialog = async () => {
      if (used) return { canceled:true, filePaths:[] };
      used = true;
      return { canceled:false, filePaths:[${JSON.stringify(run.workDir)}] };
    };
    require(${JSON.stringify(join(appDir,'out/main/index.js'))});
  `);
  const packaged = process.env.PLUG_SCHEDULER_TEST_APP;
  host = await launchApp(run, packaged ? { packaged } : { entry });
  const { cdp } = host;
  const ev = expr => cdp.evaluate(expr);
  const wait = expr => cdp.waitFor('!!(' + expr + ')', { timeoutMs:15000, label:expr });
  await ev(`plug.action('space.new',{ name:'Scheduling', folder:${JSON.stringify(run.workDir)} })`);
  await wait('__plug.kernel.getActiveContext().address');
  await ev(`{
    window.icon = name => document.querySelector('.plug-search-bar button[aria-label="' + name + '"]');
    const openWindow=window.open.bind(window);
    window.open=(...args)=>window.guest=openWindow(...args);
    window.panel = () => (window.guest && !guest.closed ? guest.document : document).querySelector('[data-scheduler]');
    window.centered = () => {
      const p=panel().getBoundingClientRect(), d=panel().querySelector('dialog:modal')?.getBoundingClientRect();
      return !!d && d.width<=p.width && Math.abs(p.left+p.width/2-d.left-d.width/2)<2 && Math.abs(p.top+p.height/2-d.top-d.height/2)<2;
    };
    window.btn = label => [...panel().querySelectorAll('button')].find(b=>(b.textContent.trim() || b.ariaLabel)===label && b.offsetWidth);
    window.toggleScheduler = () => __plug.kernel.getApi().toggleMod('plugin','scheduler');
  }`);
  await wait("icon('Scheduler') && icon('Files & Git')");
  await ev("icon('Files & Git').click()");
  await wait("icon('Files & Git').ariaPressed === 'true'");
  await ev("icon('Scheduler').focus()");
  await cdp.key('Enter','Enter',13,{ text:'\r' });
  await wait("panel() && icon('Scheduler').ariaPressed === 'true'");
  await ev(`window.followMachine=()=>panel().querySelector('[aria-label="Follow machine"]');
    window.machinePicker=()=>panel().querySelector('select[aria-label=Machine]');`);
  assert.equal(await ev("followMachine()?.checked"),true);
  const installedPath = join(home,'bin', process.platform==='win32' ? 'scheduler.exe' : 'scheduler');
  if (!layoutOnly) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1440,height:840,deviceScaleFactor:1,mobile:false});
    await wait("btn('Install')");
    if (process.platform === 'win32') {
      await wait("panel().querySelector('[aria-label=Startup]')?.value === 'boot' && panel().innerText.includes('administrator rights')");
      await wait("panel().innerText.includes('every 3 minutes for up to 20 minutes')");
      await cdp.screenshot(join(run.screensDir,'startup-boot.png'));
      await ev(`{ const select=panel().querySelector('[aria-label=Startup]');
        select.value='signin'; select.dispatchEvent(new Event('change',{bubbles:true})); }`);
      await wait("panel().innerText.includes('Runs only while')");
    }
    await ev("btn('Install').click()");
    await wait("centered() && btn('Confirm Install')");
    if (process.platform === 'win32') await wait("panel().querySelector('dialog').innerText.includes('Start at sign-in')");
    await cdp.screenshot(join(run.screensDir,'install.png'));
    await ev("btn('Cancel').click()");
    await wait("btn('Detach') && !panel().querySelector('dialog')");
    assert(await ev("btn('Detach').querySelector('[data-panel-icon=detach]') !== null"));
    await checkPanelToolbar(cdp,'[data-scheduler] .plug-panel-toolbar',['refresh','detach','close']);
    await ev("btn('Detach').click()");
    await wait("btn('Dock') && btn('Install')");
    assert(await ev("btn('Dock').querySelector('[data-panel-icon=dock]') !== null"));
    // Background Electron guests can start with an empty viewport.
    const pages = await (await fetch('http://127.0.0.1:'+host.cdpPort+'/json/list')).json();
    const child = new Cdp(pages.find(p => p.type==='page' && p.url==='about:blank').webSocketDebuggerUrl);
    await child.connect();
    try {
      await child.send('Emulation.setDeviceMetricsOverride',{width:680,height:820,deviceScaleFactor:1,mobile:false});
      if (process.platform === 'win32') {
        await ev(`{ const select=panel().querySelector('[aria-label=Startup]');
          select.value='boot'; select.dispatchEvent(new Event('change',{bubbles:true})); }`);
        await wait("panel().innerText.includes('every 3 minutes for up to 20 minutes')");
      }
      await child.screenshot(join(run.screensDir,'startup-narrow.png'));
      await ev("btn('Install').click()");
      await wait("centered() && btn('Confirm Install')");
      if (process.platform === 'win32') await wait("panel().querySelector('dialog').innerText.includes('Retry when this account signs in')");
      await child.screenshot(join(run.screensDir,'install-detached.png'));
      await ev("btn('Cancel').click()");
    } finally { child.close(); }
    await ev("guest.close()");
    await wait("guest.closed && icon('Scheduler').ariaPressed === 'false'");
    await ev("icon('Scheduler').click()");
    await wait("btn('Dock') && btn('Install') && !panel().querySelector('dialog')");
    await ev("btn('Dock').click()");
    await wait("btn('Detach') && btn('Install')");
    fs.mkdirSync(join(home,'bin'),{recursive:true});
    worker = spawn(binary, ['serve'], { env:run.env, windowsHide:true, stdio:'inherit' });
    await wait("panel().querySelector('.sc-status')?.textContent === 'running'");
    await ev("__plug.kernel.getApi().setSettings({terminalBackgrounds:{all:{kind:'image',path:'bundled:orbital-dawn.jpg',fit:'app',opacity:.35}}})");
    await wait("document.querySelector('.plug-shell > .plug-terminal-backdrop') && getComputedStyle(panel().closest('.plug-dock')).backgroundColor === 'rgba(0, 0, 0, 0)'");
    await ev(`window.fill = (label,value) => {
      const field=panel().querySelector('input[aria-label="'+label+'"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value);
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    const click = async name => {
      const button = 'btn('+JSON.stringify(name)+')';
      await wait(button+' && !'+button+'.disabled');
      await ev(button+'.click()');
    };
    const checkDrives = async (label, width) => {
      const drive = run.workDir.slice(0, 2);
      const field = 'panel().querySelector(\'[aria-label="Folder path"]\')';
      await wait(field + '?.value && !' + field + '.disabled');
      const start = await ev(field + '.value');
      await ev(field + ".focus(); fill('Folder path','')");
      await wait('btn(' + JSON.stringify(drive) + ')');
      assert(await ev(field + ' === document.activeElement'));
      assert(await ev('btn(' + JSON.stringify(label) + ').disabled'));
      await click('Home');
      await wait(field + '?.value && !btn(' + JSON.stringify(drive) + ')');
      await ev(`fill('Folder path',${JSON.stringify(drive + '\\')})`);
      await click('Go');
      await click('Drives');
      await wait('btn(' + JSON.stringify(drive) + ')');
      assert(await ev('btn(' + JSON.stringify(label) + ').disabled'));
      await cdp.screenshot(join(run.screensDir, 'drives-' + width + '.png'));
      await click(drive);
      await wait("btn('Drives')");
      await ev(`fill('Folder path',${JSON.stringify(start)})`);
      await click('Go');
      await wait(field + '.value===' + JSON.stringify(start) + " && btn('Up')");
    };
    const checkChildren = async (selector, label) => {
      await wait("panel().querySelector('"+selector+" summary')");
      await ev("panel().querySelector('"+selector+" summary').click()");
      await wait("panel().querySelector('"+selector+" details[open]')");
      for (const width of [1280,680]) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
        assert(await ev(`(() => {
          const child=panel().querySelector('${selector}'), parent=child.parentElement;
          const toggle=parent.querySelector('[aria-expanded=true]');
          const nested=child.querySelector('details[open]');
          return toggle && getComputedStyle(toggle,'::before').transform!=='none' &&
            child.getBoundingClientRect().left>parent.getBoundingClientRect().left &&
            getComputedStyle(child).borderInlineStartWidth==='2px' &&
            getComputedStyle(nested,'::details-content').borderInlineStartWidth==='2px' &&
            child.scrollWidth<=child.clientWidth && parent.scrollWidth<=parent.clientWidth;
        })()`),label+' expansion at '+width);
        await cdp.screenshot(join(run.screensDir,label+'-expanded-'+width+'.png'));
      }
    };
    const checkSchedule = async () => {
      assert(await ev(`!!panel().querySelector('section.sc-schedule select[aria-label=Frequency]')?.offsetWidth &&
        !panel().querySelector('select[aria-label=Frequency]').closest('details')`),'Schedule must be visible without expanding anything');
    };
    await ev(`window.changeMachine=value=>{
      const el=panel().querySelector('select[aria-label="Machine"]');
      el.value=value; el.dispatchEvent(new Event('change',{bubbles:true}));
    }`);
    if (peer) {
      await wait("panel().querySelector('option[value=peer]')");
      await ev("window.localSpace=__plug.kernel.getActiveContext().spaceEntry.key");
      const remote = await ev(`plug.action('space.new',{machine:'peer',name:'Scheduler peer',folder:${JSON.stringify(peer.workDir)}})`);
      await ev(`window.peerSpace='peer/'+${JSON.stringify(remote.spaceId)};
        window.focusSpace=key=>__plug.kernel.selectSpace(key); focusSpace(peerSpace)`);
      await wait("machinePicker().value==='peer' && followMachine().checked && panel().querySelector('.sc-status')?.textContent==='running'");
      await ev("changeMachine('')");
      await wait("!followMachine().checked && machinePicker().value===''");
      await ev("focusSpace(localSpace)");
      await wait("!__plug.kernel.getActiveContext().machine");
      await ev("focusSpace(peerSpace)");
      await wait("__plug.kernel.getActiveContext().machine==='peer'");
      assert.equal(await ev("machinePicker().value"),'');
      await ev("followMachine().click()");
      await wait("followMachine().checked && machinePicker().value==='peer'");
      await ev("focusSpace(localSpace)");
      await wait("machinePicker().value===''");
      await ev("followMachine().click()");
      await wait("!followMachine().checked");
      await ev("focusSpace(peerSpace)");
      await wait("__plug.kernel.getActiveContext().machine==='peer'");
      assert.equal(await ev("machinePicker().value"),'');
      await ev("followMachine().click()");
      await wait("machinePicker().value==='peer'");
      await ev("focusSpace(localSpace)");
      await wait("machinePicker().value==='' && followMachine().checked");
      await click('New job');
      await wait("btn('Create job')");
      await ev("fill('Display name','Local follow draft')");
      await click('Detach');
      await wait("btn('Dock') && followMachine().checked");
      await ev("focusSpace(peerSpace)");
      await wait("machinePicker().value==='peer' && !btn('Create job') && !btn('Resume draft')");
      await ev("focusSpace(localSpace)");
      await wait("machinePicker().value==='' && btn('Resume draft')");
      await click('Dock');
      await wait("btn('Detach')");
      await click('Resume draft');
      await wait("panel().querySelector('[aria-label=\"Display name\"]')?.value==='Local follow draft'");
      await click('Discard');
      await click('Discard draft');
      console.log('PASS Scheduler follows Spaces, manual choices pin and re-enabling catches up');
      for (const [view,content] of [['Service','Scheduler service'],['History','Run history'],['Jobs','Create a job']]) {
        const width = view === 'History' ? 680 : 1280;
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
        await click(view);
        for (const name of ['peer','']) {
          await ev(`changeMachine(${JSON.stringify(name)})`);
          await wait(`panel().querySelector('[aria-label=Machine]').value === '${name}' &&
            panel().querySelector('.sc-status')?.textContent === 'running' &&
            btn('${view}')?.ariaPressed === 'true' && panel().innerText.includes('${content}')`);
          if (view==='History') {
            await ev(`window.historyFilter=()=>panel().querySelector('select[aria-label="Filter history by job"]')`);
            await wait("historyFilter()?.value===''");
            if (name) {
              await wait("btn('Load more') && panel().querySelectorAll('article .sc-job').length===30");
              await ev("panel().querySelector('.sc-run .sc-job').click()");
              await checkChildren('.sc-run-details','history');
              await ev("panel().querySelector('.sc-run .sc-job').click()");
              await wait("!panel().querySelector('.sc-run-details')");
              await ev(`window.pickJob=value=>{const el=historyFilter();el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))}`);
              await ev("pickJob('Frequent job')");
              await click('Load more');
              await wait("panel().querySelectorAll('article .sc-job').length===31 && !btn('Load more')");
              await ev("pickJob('')");
              await wait("panel().querySelectorAll('article .sc-job').length===30");
              await ev("pickJob('Archived job')");
              await wait("panel().querySelectorAll('article .sc-job').length===1 && panel().querySelector('article .sc-job b').textContent==='Archived job' && !btn('Load more')");
            } else await wait("panel().innerText.includes('No runs recorded.')");
          }
          if (view==='Service') {
            await wait("panel().querySelector('[aria-label=\"Output days\"]')?.value === '7'");
            if (name) {
              await wait("btn('Update') && panel().innerText.includes('AGENTS.md needs an update')");
              await click('Update');
              await click('Confirm Update');
              await wait("panel().innerText.includes('Up to date') && !btn('Update')");
              assert.match(fs.readFileSync(join(peer.runDir,'home','.plug-scheduler','AGENTS.md'),'utf8'),/scheduler preview review.json/);
              await ev("fill('Output days','14')");
              await click('Save limits');
              await click('Confirm Save limits');
              await wait("!btn('Reset') && panel().querySelector('[aria-label=\"Output days\"]').value === '14'");
              const peerInfo = JSON.parse(execFileSync(binary,['status'],{env:{...peer.env,PLUG_SCHEDULER_HOME:join(peer.runDir,'home','.plug-scheduler')},windowsHide:true}));
              assert.equal(peerInfo.retention.policy.outputDays,14);
            }
          }
          if (name && view === 'Jobs') {
            await click('New job');
            await click('Browse…');
            await checkDrives('Use folder', 'peer');
            await click('Cancel');
            await wait("!panel().querySelector('dialog:modal')");
            await click('Cancel');
          }
          if (name) await cdp.screenshot(join(run.screensDir,'peer-'+view+'.png'));
        }
      }
    }
    const scripts = join(run.workDir,'Example scripts');
    fs.mkdirSync(scripts);
    fs.writeFileSync(join(scripts,'report.js'),'console.log("scheduled")');
    const promptPath = join(run.workDir,'Review notes.md');
    fs.writeFileSync(promptPath,'Review the latest changes.');
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      assert.equal(await ev("!!panel().closest('.plug-dock').querySelector('[aria-label=\"Toggle expanded tool\"]')"),false);
      await click('Service');
      if (width===1280) {
        await wait("panel().innerText.includes('Version unavailable') && !btn('Update')");
      }
      const guide = join(home,'AGENTS.md');
      if (width===680) fs.writeFileSync(guide,fs.readFileSync(guide,'utf8').replace('scheduler preview','outdated preview')+'Local notes');
      fs.copyFileSync(binary,installedPath);
      await ev("panel().querySelector('[data-panel-icon=refresh]').closest('button').click()");
      await wait("btn('Update') && panel().innerText.includes('AGENTS.md needs an update')");
      await click('Update');
      await wait("panel().querySelector('dialog')?.innerText.includes('will not restart')");
      await cdp.screenshot(join(run.screensDir,'guide-'+width+'.png'));
      await click('Cancel');
      if (width===1280) assert.equal(fs.existsSync(guide),false);
      else assert.match(fs.readFileSync(guide,'utf8'),/outdated preview/);
      const before = fs.statSync(installedPath).mtimeMs;
      await click('Update');
      await click('Confirm Update');
      await wait("panel().innerText.includes('Up to date') && !btn('Update') && btn('Stop') && btn('Uninstall')");
      assert.match(fs.readFileSync(guide,'utf8'),/scheduler preview review.json/);
      if (width===680) assert(fs.readFileSync(guide,'utf8').endsWith('Local notes'));
      assert.equal(fs.statSync(installedPath).mtimeMs,before);
      assert.equal(worker.exitCode,null);
      await cdp.screenshot(join(run.screensDir,'current-'+width+'.png'));
      fs.appendFileSync(installedPath,'different release');
      await ev("panel().querySelector('[data-panel-icon=refresh]').closest('button').click()");
      await wait("btn('Update') && !panel().innerText.includes('Up to date')");
      const y = await ev("btn('Update').getBoundingClientRect().y");
      await click('Update');
      await wait("panel().querySelector('dialog:modal') && document.activeElement===btn('Cancel')");
      assert.equal(await ev("btn('Update').getBoundingClientRect().y"),y);
      await cdp.screenshot(join(run.screensDir,'service-'+width+'.png'));
      assert(await ev("centered()"),'confirmation must be centered in Scheduler');
      await cdp.key('Escape','Escape',27);
      await wait("!panel().querySelector('dialog')");
      await click('Update');
      await click('Cancel');
      await click('New job');
      await wait("btn('Browse…')");
      assert.equal(await ev("!!btn('Resume draft') || panel().innerText.includes('Job ID') || !!panel().querySelector('nav')"),false);
      await ev("fill('Display name','Morning review')");
      if (!packaged && width === 1280) {
        await click('Browse…');
        await wait(`panel().querySelector('input[aria-label="Working directory"]').value===${JSON.stringify(run.workDir)}`);
        await click('Browse…');
        await wait("!btn('Browse…').disabled");
        await wait(`panel().querySelector('input[aria-label="Working directory"]').value===${JSON.stringify(run.workDir)}`);
      }
      await ev(`fill('Working directory',${JSON.stringify(run.workDir)})`);
      await click('Script');
      await wait("panel().querySelector('[aria-label=\"Browse script files\"]')");
      await ev(`panel().querySelector('[aria-label="Browse script files"]').click()`);
      if (process.platform === 'win32') await checkDrives('Use file', width);
      await click('Example scripts');
      await click('report.js');
      await wait("centered()");
      await cdp.screenshot(join(run.screensDir,'script-picker-'+width+'.png'));
      await click('Use file');
      await wait(`panel().querySelector('[aria-label="Script path"]').value===${JSON.stringify(join(scripts,'report.js'))}`);
      await ev(`fill('Interpreter',${JSON.stringify(process.execPath)})`);
      await click('Desktop');
      await wait("btn('Desktop').ariaPressed==='true' && panel().querySelector('.sc-execution').innerText.includes('Records output and exit status')");
      const checkModes = async () => assert(await ev(`['Desktop','Background'].every(name=>{
        const b=btn(name), label=b.querySelector('.sc-option');
        return label?.querySelector('svg') && b.clientWidth>=label.scrollWidth+16;
      })`),'Mode labels need icons and space on both sides');
      await checkModes();
      await cdp.screenshot(join(run.screensDir,'modes-'+width+'.png'));
      await click('Detach');
      await wait("btn('Dock') && btn('Desktop')?.ariaPressed==='true'");
      const guests = await (await fetch('http://127.0.0.1:'+host.cdpPort+'/json/list')).json();
      const detached = new Cdp(guests.find(p => p.type==='page' && p.url==='about:blank').webSocketDebuggerUrl);
      await detached.connect();
      try {
        await detached.send('Emulation.setDeviceMetricsOverride',{width:680,height:820,deviceScaleFactor:1,mobile:false});
        await checkModes();
        await detached.screenshot(join(run.screensDir,'modes-detached-'+width+'.png'));
      } finally { detached.close(); }
      await click('Dock');
      await wait("btn('Detach') && btn('Desktop')?.ariaPressed==='true'");
      await wait("!btn('Preview') && panel().querySelector('.sc-upcoming time')");
      await click('Command');
      const installed = cli('status').harnesses;
      if (installed.length) {
        await click('AI session');
        await wait("panel().querySelector('option[value=interactive]')?.textContent === 'Interactive' && panel().querySelector('option[value=batch]').textContent === 'One-shot' && !panel().querySelector('option[value=continuing]').disabled");
        await wait("panel().querySelector('[aria-label=Harness]')");
        assert.deepEqual(await ev("Array.from(panel().querySelector('[aria-label=Harness]').options,o=>o.value)"),installed);
        await ev(`window.selectOption=(name,value)=>{
          const el=panel().querySelector('select[aria-label="'+name+'"]');
          el.value=value; el.dispatchEvent(new Event('change',{bubbles:true}));
        }`);
        for (const program of ['pi','omp'].filter(p => installed.includes(p))) {
          await ev("selectOption('Harness','"+program+"')");
          await wait("!panel().querySelector('option[value=interactive]') && !panel().textContent.includes('Maximum turns')");
          assert.deepEqual(await ev("Array.from(panel().querySelector('[aria-label=Session]').options,o=>o.value)"),['batch','continuing']);
          await ev("selectOption('Session','continuing')");
          await wait("panel().textContent.includes('Reuse the conversation')");
          await cdp.screenshot(join(run.screensDir,program+'-'+width+'.png'));
          await ev("selectOption('Session','batch')");
        }
        if (installed.includes('claude')) {
          await ev("selectOption('Harness','claude')");
          await wait("panel().querySelector('.sc-session-options:not([open])')");
          await ev("panel().querySelector('.sc-session-options summary').click()");
          if (process.platform === 'win32') {
            await ev(`panel().querySelector('[aria-label="Browse manual prompt files"]').click()`);
            await wait("btn('Review notes.md')");
            await ev("fill('Folder path','')");
            await wait('btn(' + JSON.stringify(run.workDir.slice(0,2)) + ')');
            assert(await ev("btn('Use file').disabled"));
            await click('Cancel');
            await wait("!panel().querySelector('dialog:modal')");
          }
          await ev("panel().querySelector('.sc-session-options input[type=checkbox]').click()");
          await ev("fill('Model','sonnet')");
          await ev("fill('Maximum turns','40')");
          await ev("panel().querySelector('.sc-session-options').scrollIntoView({block:'center'})");
          await wait("panel().querySelector('.sc-session-options summary').textContent.includes('40 turns')");
          await cdp.screenshot(join(run.screensDir,'options-'+width+'.png'));
          await ev("selectOption('Session','interactive')");
          await wait("!panel().querySelector('.sc-session-options')");
          await ev("selectOption('Session','batch')");
          await wait("panel().querySelector('.sc-session-options summary').textContent.includes('sonnet')");
          await ev("selectOption('Frequency','Specific dates')");
          await click('Add date');
          await wait("panel().querySelectorAll('input[type=datetime-local]').length===2");
          await ev("panel().querySelector('.sc-schedule').scrollIntoView({block:'center'})");
          await cdp.screenshot(join(run.screensDir,'dates-'+width+'.png'));
          await click('Remove');
          await wait("panel().querySelectorAll('input[type=datetime-local]').length===1");
          await ev("selectOption('Frequency','Weekdays')");
        }
      } else assert(await ev("btn('AI session').disabled"));
      await cdp.screenshot(join(run.screensDir,'action-'+width+'.png'));
      await click('Create job');
      await wait("panel().innerText.includes('is required')");
      if (installed.length) {
        await ev(`{
          const field=panel().querySelector('textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Review the latest changes.');
          field.dispatchEvent(new Event('input',{bubbles:true}));
        }`);
        await click('Use a prompt file');
        await click('Review notes.md');
        await click('Cancel');
        await wait("panel().querySelector('textarea')?.value==='Review the latest changes.'");
        await click('Use a prompt file');
        await click('Review notes.md');
        await cdp.screenshot(join(run.screensDir,'prompt-picker-'+width+'.png'));
        await click('Use file');
        await wait(`panel().querySelector('[aria-label="Prompt file"]').value===${JSON.stringify(promptPath)}`);
        await ev(`panel().querySelector('[aria-label="Browse prompt files"]').click()`);
        await wait("btn('Review notes.md')");
        if (process.platform === 'win32') {
          await ev("fill('Folder path','')");
          await wait('btn(' + JSON.stringify(run.workDir.slice(0,2)) + ')');
          assert(await ev("btn('Use file').disabled && !panel().querySelector('[aria-label=\"File path\"]').value"));
        }
        await click('Cancel');
      } else await ev(`fill('Program',${JSON.stringify(process.execPath)})`);
      await checkSchedule();
      await wait("panel().querySelector('input[type=time]')");
      await cdp.screenshot(join(run.screensDir,'when-'+width+'.png'));
      await click('Detach');
      await wait("btn('Dock') && panel().querySelector('input[type=time]')");
      assert.equal(await ev(`panel().querySelector('[aria-label="Display name"]')?.value==='Morning review' && panel().getBoundingClientRect().top>0`),true);
      await ev("icon('Scheduler').click()");
      await wait("icon('Scheduler').ariaPressed === 'false'");
      await ev("icon('Scheduler').click()");
      await wait("icon('Scheduler').ariaPressed === 'true' && btn('Dock')");
      await click('Dock');
      await wait("guest.closed && btn('Detach') && panel().querySelector('.sc-upcoming summary')");
      await ev("panel().querySelector('.sc-upcoming summary').click()");
      await wait("panel().querySelectorAll('.sc-upcoming details[open] .sc-times').length===5");
      await cdp.screenshot(join(run.screensDir,'upcoming-'+width+'.png'));
      await click('Detach');
      await wait("btn('Dock') && btn('Create job')");
      await click('Dock');
      await wait("btn('Detach') && btn('Create job')");
      await click('Keep draft');
      await wait("btn('Resume draft') && btn('New job')");
      await click('New job');
      await click('Cancel');
      await click('Resume draft');
      await wait("panel().querySelector('.sc-upcoming time')");
      await click('Discard');
      await click('Cancel');
      await click('Discard');
      await click('Discard draft');
    }
    await ev("__plug.kernel.getApi().setSettings({terminalBackgrounds:{}})");
    await click('New job');
    await wait("btn('Create job')");
    await ev("fill('Display name','Weekly résumé')");
    const catchUp = "panel().querySelector('.sc-schedule input[type=checkbox]')";
    assert(await ev(catchUp+'.checked'));
    await ev(catchUp+".closest('details').querySelector('summary').click()");
    await ev(catchUp+'.click()');
    await wait("panel().innerText.includes('Skip missed runs')");
    await ev(catchUp+'.click()');
    await wait("panel().innerText.includes('Catch up once')");
    await ev(catchUp+".closest('details').querySelector('summary').click()");
    await ev(`fill('Program',${JSON.stringify(process.execPath)})`);
    await checkSchedule();
    await wait("panel().querySelector('select[aria-label=Frequency]')");
    await ev(`{
      const el=panel().querySelector('select[aria-label=Frequency]');
      el.value='Once'; el.dispatchEvent(new Event('change',{bubbles:true}));
      window.onceTime=ms=>{
        const date=new Date(Date.now()+ms);
        fill('Run at',new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,19));
      };
    }`);
    await wait("panel().querySelector('input[type=datetime-local]')");
    await ev("onceTime(-60000)");
    await wait("btn('Create job').disabled && !btn('Preview') && panel().innerText.includes('future run time')");
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      await ev("panel().querySelector('input[type=datetime-local]').scrollIntoView({block:'nearest'})");
      await cdp.screenshot(join(run.screensDir,'past-once-'+width+'.png'));
    }
    await click('JSON');
    await wait("btn('Create job').disabled && panel().innerText.includes('future run time')");
    await click('Form');
    await wait("panel().querySelector('input[type=datetime-local]')");
    await ev("fill('Run at','')");
    await wait("btn('Create job').disabled && panel().innerText.includes('valid date')");
    await ev("onceTime(3000)");
    await wait("!btn('Create job').disabled");
    await wait("btn('Create job').disabled && panel().innerText.includes('future run time')");
    assert.equal(cli('list').jobs.length,0);
    await ev("onceTime(31*86400000)");
    await wait("panel().querySelector('.sc-upcoming b')?.textContent==='in 31 days' && !panel().querySelector('.sc-upcoming details')");
    await cdp.screenshot(join(run.screensDir,'once-relative.png'));
    await ev("onceTime(3600000)");
    await wait("panel().querySelector('.sc-upcoming b')?.textContent==='in 1 hour'");
    await wait("panel().querySelector('.sc-upcoming time')");
    await ev(`{
      const el=panel().querySelector('select[aria-label=Frequency]');
      el.value='Weekly'; el.dispatchEvent(new Event('change',{bubbles:true}));
    }`);
    await wait("panel().querySelector('select[aria-label=Day]')");
    await wait("panel().querySelectorAll('.sc-times').length===5");
    await ev("fill('Program','missing-plug-scheduler-test-program')");
    await click('Create job');
    await wait("panel().querySelector('.sc-editor [role=alert]')");
    assert.equal(cli('list').jobs.length,0);
    await ev(`fill('Program',${JSON.stringify(process.execPath)})`);
    await click('Create job');
    await wait("btn('Edit')");
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      await wait("panel().querySelector('.sc-command')?.offsetWidth");
      const edges = await ev(`(() => {
        const command = panel().querySelector('.sc-command');
        const text = document.createRange();
        text.selectNodeContents(command);
        return [text.getBoundingClientRect().left, ...[command.previousElementSibling,
          command.nextElementSibling,command.parentElement.querySelector('summary')].map(el => el.getBoundingClientRect().left)];
      })()`);
      assert.ok(Math.max(...edges)-Math.min(...edges)<1,'Action text must align with its heading, directory and Definition');
      await cdp.screenshot(join(run.screensDir,'overview-'+width+'.png'));
    }
    const first=cli('list').jobs[0];
    assert.equal(first.id,'Weekly résumé');
    assert.equal(first.job.id,first.id);
    assert.ok(fs.existsSync(join(home,'jobs',first.id+'.json')));
    assert.equal(JSON.parse(first.text).missed,'latest');
    assert.equal(first.job.schedule.cron,'0 9 * * 1');
    await click('Edit');
    await wait("btn('Save changes')?.disabled");
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      await checkSchedule();
      await ev("panel().querySelector('.sc-schedule').scrollIntoView({block:'nearest'})");
      await cdp.screenshot(join(run.screensDir,'edit-schedule-'+width+'.png'));
    }
    await ev("fill('Display name','Renamed')");
    await click('Keep draft');
    await click('New job');
    await ev("fill('Display name','WEEKLY RÉSUMÉ')");
    await wait("btn('Create job').disabled && panel().innerText.includes('already exists')");
    await cdp.screenshot(join(run.screensDir,'duplicate-name.png'));
    await ev("fill('Display name','Separate draft')");
    await click('Keep draft');
    await wait("panel().querySelectorAll('.sc-draft').length===2");
    await cdp.screenshot(join(run.screensDir,'drafts.png'));
    await click('Resume draft');
    await click('Save changes');
    await wait("btn('Remove') && panel().innerText.includes('Renamed')");
    assert.equal(cli('list').jobs[0].id,'Renamed');
    assert.equal(fs.existsSync(join(home,'jobs',first.id+'.json')),false);
    await click('Remove');
    await click('Confirm Remove');
    await click('Discard');
    await click('Discard draft');
    await wait("panel().innerText.includes('Create a job')");
    await wait("!document.querySelector('.plug-shell > .plug-terminal-backdrop')");
    const job = { version:1,id:'Daily review',cwd:run.workDir,enabled:true,
      action:{type:'command',program:process.execPath,args:['-e',"require('fs').writeFileSync('proof.txt','done');console.log('finished')"]},
      schedule:{cron:'0 9 * * 1-5',zone:'America/Chicago'} };
    await ev("btn('New job').click()");
    await wait("btn('JSON')");
    await ev("btn('JSON').click()");
    await wait("panel().querySelector('.sc-code')");
    await ev(`{
      const el=panel().querySelector('.sc-code');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,${JSON.stringify(JSON.stringify(job,null,2))});
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    await wait("!btn('Create job').disabled");
    await ev("btn('Create job').click()");
    await wait("btn('Run now') && panel().querySelector('.sc-title')");
    await ev("panel().querySelector('.sc-title').click()");
    await wait("!panel().querySelector('.sc-command') && btn('Edit') && btn('Run now')");
    await ev("panel().querySelector('.sc-job-actions button').click()");
    await wait("panel().querySelector('article select')?.value==='Daily review' && panel().innerText.includes('No runs recorded.')");
    await click('Jobs');
    assert.equal(cli('list').jobs[0].id,'Daily review');
    await ev("panel().querySelector('.sc-title').click()");
    await wait("panel().querySelector('.sc-job-details')");
    // Replace the file between render and click, before the status poll.
    const revised = structuredClone(job);
    revised.action.args[1] = revised.action.args[1].replace("'done'", "'fresh'");
    fs.writeFileSync(join(home,'jobs','Daily review.json'),JSON.stringify(revised));
    await ev("btn('Run now').click()");
    await wait("panel().querySelector('.sc-item [data-state=succeeded]') && panel().querySelector('.sc-job-details')");
    assert.equal(await ev("btn('Jobs').ariaPressed"),'true');
    await ev("panel().querySelector('.sc-title').click()");
    await ev("panel().querySelector('.sc-job-actions button').click()");
    await wait("panel().querySelector('article select')?.value==='Daily review' && panel().querySelector('.sc-run .sc-job')");
    await ev("panel().querySelector('.sc-run .sc-job').click()");
    await wait("panel().querySelector('.sc-run [aria-expanded=true] [data-state=succeeded]') && panel().querySelector('.sc-run-details')?.innerText.includes('finished')");
    assert.equal(fs.readFileSync(join(run.workDir,'proof.txt'),'utf8'),'fresh');
    assert.equal(cli('history',job.id).runs.length,1);
    assert.equal(cli('history',job.id).runs[0].revision,cli('list').jobs[0].revision);
    assert.equal(await ev("panel().querySelector('article select').value"),job.id);
    await click('Jobs');
    const sample = join(run.workDir,'sample-job.json');
    const samples = [];
    for (const id of ['Archive rotation','Build summary','Inbox review','Log cleanup','Monthly report','Release notes','Status overview','Sync working folders','Weekly report with a long name for the narrow panel']) {
      fs.writeFileSync(sample,JSON.stringify({...job,id,enabled:false,
        action:{...job.action,args:['-e','setTimeout(()=>{},60000)']}}));
      samples.push(cli('apply',sample,'--if-absent'));
    }
    await ev("panel().querySelector('[data-panel-icon=refresh]').closest('button').click()");
    await wait("panel().querySelectorAll('.sc-item').length===10");
    await ev(`window.item = id => [...panel().querySelectorAll('.sc-item')].find(el=>el.ariaLabel===id)`);
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      await wait("item('Daily review').innerText.includes('succeeded')");
      assert(await ev("[...panel().querySelectorAll('.sc-item')].every(el=>el.scrollWidth<=el.clientWidth && el.querySelector('[role=switch]') && el.querySelectorAll('.sc-job-actions button').length===3)"));
      await cdp.screenshot(join(run.screensDir,'jobs-'+width+'.png'));
    }
    await ev("item('Archive rotation').querySelector('.sc-title').click()");
    await checkChildren('.sc-job-details','job');
    await ev("item('Archive rotation').querySelector('.sc-title').click()");
    await wait("!panel().querySelector('.sc-job-details')");
    await ev("item('Weekly report with a long name for the narrow panel').querySelector('[aria-label=\"Run now for Weekly report with a long name for the narrow panel\"]').click()");
    await wait("item('Weekly report with a long name for the narrow panel').innerText.includes('Cancel run')");
    await click('Cancel run');
    await wait("panel().querySelector('dialog').innerText.includes('Weekly report with a long name for the narrow panel')");
    await click('Cancel');
    await ev("item('Weekly report with a long name for the narrow panel').querySelector('.sc-job-actions button').click()");
    await wait("panel().querySelector('.sc-run-head [data-state=running]')");
    await ev("panel().querySelector('.sc-run-head .sc-job').click()");
    await wait("panel().querySelector('.sc-run-details')");
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      assert(await ev(`(() => {
        const head=panel().querySelector('.sc-run-head');
        const status=head.querySelector('.sc-status').getBoundingClientRect();
        const cancel=btn('Cancel run').getBoundingClientRect();
        return head.scrollWidth<=head.clientWidth && cancel.left>status.right &&
          Math.abs(cancel.top+cancel.height/2-status.top-status.height/2)<1 &&
          cancel.bottom<=panel().querySelector('.sc-run-details').getBoundingClientRect().top;
      })()`));
      await cdp.screenshot(join(run.screensDir,'cancel-run-'+width+'.png'));
    }
    await click('Cancel run');
    await wait("panel().querySelector('dialog').innerText.includes('Weekly report with a long name for the narrow panel')");
    await click('Confirm Cancel run');
    await wait("panel().querySelector('.sc-run-head [data-state=canceled]') && !btn('Cancel run') && panel().querySelector('.sc-run-details')");
    await click('Jobs');
    await wait("item('Weekly report with a long name for the narrow panel').querySelector('[data-state=canceled]')");
    assert.equal(cli('history','Weekly report with a long name for the narrow panel').runs[0].state,'canceled');
    await ev("item('Archive rotation').querySelector('.sc-title').click()");
    await ev("item('Build summary').querySelector('[aria-label=\"Edit Build summary\"]').click()");
    await wait("panel().querySelector('[aria-label=\"Display name\"]')?.value==='Build summary'");
    await click('Cancel');
    await wait("item('Status overview')");
    await ev("panel().querySelector('nav').scrollTop=320");
    await wait("panel().querySelector('nav').scrollTop===320");
    await ev("item('Status overview').querySelector('.sc-job-actions button').click()");
    await wait("panel().querySelector('article select')?.value==='Status overview'");
    await click('Jobs');
    await wait("panel().querySelector('nav')?.scrollTop===320");
    for (const saved of samples) cli('remove',saved.id,'--revision',saved.revision);
    cli('clear-history','Weekly report with a long name for the narrow panel','--revision',cli('status').retention.usage['Weekly report with a long name for the narrow panel'].historyRevision);
    await ev("panel().querySelector('[data-panel-icon=refresh]').closest('button').click()");
    await wait("panel().querySelectorAll('.sc-item').length===1");
  }
  for (const width of [1280,680]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
    await wait('panel().offsetWidth > 0');
    await cdp.screenshot(join(run.screensDir,'scheduler-'+width+'.png'));
  }
  if (!layoutOnly) {
    const file=join(home,'jobs','Daily review.json');
    const job=JSON.parse(fs.readFileSync(file));
    job.action.args=['-e',"setTimeout(()=>require('fs').writeFileSync('continued.txt','continued'),1500)"];
    fs.writeFileSync(file,JSON.stringify(job));
    cli('run','Daily review','--request-id','disable-check');
  }
  await ev('toggleScheduler()');
  await wait("!icon('Scheduler') && icon('Files & Git')");
  if (!layoutOnly) {
    await wait("!panel()");
    await new Promise(resolve=>setTimeout(resolve,1800));
    assert.equal(fs.readFileSync(join(run.workDir,'continued.txt'),'utf8'),'continued');
  }
  await ev('toggleScheduler()');
  await wait("icon('Scheduler') && icon('Files & Git')");
  assert.equal(await ev(`document.querySelectorAll('.plug-search-bar button[aria-label="Scheduler"]').length`),1);
  if (!layoutOnly) {
    await ev("icon('Scheduler').click()");
    await wait("panel() && panel().innerText.includes('Daily review')");
    if (peer) {
      const folder=join(peer.runDir,'home','.plug-scheduler','jobs');
      for (const id of ['Review inbox','Weekly report']) {
        fs.writeFileSync(join(folder,id+'.json'),JSON.stringify({...cli('list').jobs[0].job,id,enabled:false,cwd:peer.workDir}));
      }
    }
    await ev("changeMachine('@all')");
    await ev(`window.localGroup=()=>panel().querySelector('.sc-machine[aria-label="This computer"]')`);
    await wait("localGroup()?.querySelector('.sc-machine-jobs .sc-job')");
    if (peer) await wait("panel().querySelectorAll('.sc-machine-jobs .sc-job').length===3");
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      assert(await ev(`[...panel().querySelectorAll('.sc-machine-jobs')].every(el=>
        getComputedStyle(el).borderInlineStartWidth==='2px' && el.scrollWidth<=el.clientWidth &&
        el.parentElement.querySelector('.sc-title[aria-expanded=true]'))`));
      await cdp.screenshot(join(run.screensDir,'machines-'+width+'.png'));
    }
    await ev("localGroup().querySelector('.sc-title').click()");
    await wait("!localGroup().querySelector('.sc-job')");
    if (peer) {
      assert.equal(await ev("panel().querySelectorAll('.sc-machine-jobs .sc-job').length"),2);
      await ev("fill('Search all Machines','paused')");
      await wait("!localGroup() && panel().querySelectorAll('.sc-machine-jobs .sc-job').length===2");
    }
    await ev("fill('Search all Machines','Daily review')");
    await wait("localGroup()?.querySelector('.sc-job')");
    await ev("localGroup().querySelector('.sc-job').click()");
    await wait("panel().querySelector('.sc-item .sc-title[aria-expanded=true]')");
    await ev("panel().querySelector('.sc-title').click()");
    await ev("window.enabledSwitch=()=>panel().querySelector('.sc-item input[role=switch]')");
    const count = () => ev("panel().querySelector('.sc-summary').textContent.trim()");
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      await wait("enabledSwitch()?.checked && !enabledSwitch().disabled");
      assert.match(await count(), /· 1 job$/);
      await ev("enabledSwitch().focus()");
      await cdp.key(' ','Space',32,{text:' '});
      await wait("!enabledSwitch().checked && !enabledSwitch().disabled && !panel().querySelector('.sc-command')");
      assert(await ev("document.activeElement===enabledSwitch()"));
      assert.match(await count(), /· 0 jobs$/);
      assert.equal(cli('list').jobs[0].job.enabled,false);
      await cdp.screenshot(join(run.screensDir,'paused-'+width+'.png'));
      await ev("enabledSwitch().click()");
      await wait("enabledSwitch().checked && !enabledSwitch().disabled");
      assert.match(await count(), /· 1 job$/);
    }
    await ev("btn('Edit').click()");
    await wait("btn('Save changes')");
    const file=join(home,'jobs','Daily review.json');
    const job=JSON.parse(fs.readFileSync(file));
    job.schedule={cron:'0 9 * * *',zone:'America/Chicago'};
    fs.writeFileSync(file,JSON.stringify(job));
    await wait("panel().querySelector('[aria-label=Frequency]')?.value==='Daily' && btn('Save changes').disabled");
    await ev("fill('Display name','My edit')");
    job.cwd=home;
    fs.writeFileSync(file,JSON.stringify(job));
    await ev("btn('Save changes').click()");
    await wait("panel().innerText.includes('revision conflict')");
    assert.equal(cli('list').jobs[0].job.cwd,job.cwd);
    await ev("btn('Discard').click()");
    await wait("btn('Discard draft')");
    await ev("btn('Discard draft').click()");
    await wait(`btn('Edit') && panel().innerText.includes(${JSON.stringify(home)})`);
    await ev("btn('Edit').click()");
    await wait("btn('Save changes')");
    await ev("fill('Display name','New daily review')");
    await wait("panel().innerText.includes('renames the job file')");
    await wait("!btn('Save changes').disabled");
    await ev("btn('Save changes').click()");
    await wait("btn('Remove') && panel().innerText.includes('New daily review')");
    assert.equal(cli('list').jobs[0].id,'New daily review');
    const runs=cli('history','New daily review').runs;
    assert.equal(runs.length,2);
    assert.deepEqual(fs.readdirSync(join(home,'logs')),['New daily review.log']);
    assert.equal(cli('logs',runs[0].id).text,'');
    assert.match(cli('logs',runs[1].id).text,/finished/);
    await ev("btn('Remove').click()");
    await wait("btn('Confirm Remove')");
    await ev("btn('Confirm Remove').click()");
    await wait("panel().innerText.includes('Create a job')");
    assert.equal(cli('list').jobs.length,0);
    assert.equal(cli('history').runs[0].state,'succeeded');
    fs.copyFileSync(binary,installedPath);
    if (!fast && process.platform==='win32') {
      const script=join(run.workDir,'Desktop test.cjs');
      const proof=join(run.workDir,'desktop.json');
      fs.writeFileSync(script,`
        const fs=require('fs');
        console.log('desktop stdout');
        fs.writeFileSync(process.env.PLUG_SCHEDULER_SESSION_FILE,JSON.stringify({
          harness:'claude',sessionId:'12345678-abcd-4321-abcd-123456789012'
        }));
        console.error('desktop stderr');
        fs.writeFileSync('desktop.json',JSON.stringify(process.argv.slice(2)));
        const timer=setInterval(()=>{if(fs.existsSync('finish-desktop')) clearInterval(timer)},100);
      `);
      const args=['literal & %PATH%','two words','"quoted"'];
      const def=join(run.workDir,'desktop-job.json');
      fs.writeFileSync(def,JSON.stringify({version:1,cwd:run.workDir,schedule:job.schedule,id:'desktop',enabled:false,
        action:{type:'script',mode:'desktop',interpreter:process.execPath,file:script,args}}));
      cli('apply',def,'--if-absent');
      cli('run','desktop','--request-id','desktop-check');
      // Wait for the script before querying history. Starting a controller
      // every 200 ms competes with the Windows interactive launch helper.
      const deadline=Date.now()+30000;
      while (!fs.existsSync(proof) && Date.now()<deadline)
        await new Promise(resolve=>setTimeout(resolve,200));
      const running=cli('history','desktop').runs[0];
      assert.equal(running.state,'running',running.reason);
      assert.match(cli('logs',running.id).text,/desktop stdout/);
      assert.match(cli('logs',running.id).text,/desktop stderr/);
      assert.throws(()=>cli('run','desktop','--request-id','duplicate-desktop'));
      fs.writeFileSync(join(run.workDir,'finish-desktop'),'done');
      let launch=cli('history','desktop').runs[0];
      while (!launch.end && Date.now()<deadline) {
        await new Promise(resolve=>setTimeout(resolve,1000));
        launch=cli('history','desktop').runs[0];
      }
      assert.equal(launch.state,'succeeded',launch.reason);
      assert.equal(launch.code,0);
      assert.equal(launch.mode,'desktop');
      assert.equal(launch.harness,'claude');
      assert.equal(launch.sessionId,'12345678-abcd-4321-abcd-123456789012');
      assert.equal(launch.directory,run.workDir);
      assert.deepEqual(JSON.parse(fs.readFileSync(proof)),args);
      fs.unlinkSync(proof);
      fs.unlinkSync(join(run.workDir,'finish-desktop'));
      const again=cli('run','desktop','--request-id','cancel-desktop');
      const until=Date.now()+30000;
      while (!fs.existsSync(proof) && Date.now()<until) await new Promise(resolve=>setTimeout(resolve,200));
      assert(fs.existsSync(proof));
      cli('cancel',again.id);
      let canceled;
      do {
        await new Promise(resolve=>setTimeout(resolve,300));
        canceled=cli('history','desktop').runs[0];
      } while (!canceled.end && Date.now()<until);
      assert.equal(canceled.sessionId,undefined);
      assert.equal(canceled.state,'canceled',canceled.reason);
      assert(!fs.readdirSync(home).some(name=>name.startsWith('desktop-') || name.startsWith('.session-')));
      await ev("btn('History').click()");
      await wait("panel().querySelector('.sc-run [data-state=canceled]')");
      await ev("panel().querySelector('.sc-run [data-state=canceled]').closest('button').click()");
      await wait("panel().querySelector('.sc-run-details') && !btn('Resume conversation')");
      await ev("[...panel().querySelectorAll('.sc-run .sc-job')].find(el=>el.textContent.startsWith('desktop') && el.querySelector('[data-state=succeeded]')).click()");
      await wait("btn('Resume conversation') && panel().querySelector('.sc-run-details').textContent.includes('Session  claude 12345678-')");
      for (const width of [680,1280]) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
        await ev("btn('Resume conversation').scrollIntoView({block:'center'})");
        await cdp.screenshot(join(run.screensDir,'wrapper-'+width+'.png'));
      }
    }
    await ev("btn('Service').click()");
    await wait("btn('Save limits') && btn('Clear output') && !btn('Clear output').disabled");
    await ev("fill('Output days','31')");
    await wait("btn('Save limits').disabled && panel().innerText.includes('at least as long')");
    await ev("fill('Output days','5')");
    await wait("!btn('Save limits').disabled");
    await ev("btn('Save limits').click()");
    await wait("btn('Confirm Save limits')");
    await ev("btn('Cancel').click()");
    assert.equal(cli('status').retention.policy.outputDays,7);
    await ev("btn('Save limits').click()");
    await wait("btn('Confirm Save limits')");
    await ev("btn('Confirm Save limits').click()");
    await wait("!btn('Reset') && !btn('Clear output').disabled");
    assert.equal(cli('status').retention.policy.outputDays,5);
    for (const width of [1280,680]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1,mobile:false});
      await ev("panel().querySelector('.sc-retention').scrollIntoView({block:'center'})");
      await cdp.screenshot(join(run.screensDir,'retention-'+width+'.png'));
    }
    await ev(`{const el=panel().querySelector('[aria-label="Log scope"]');el.value='New daily review';el.dispatchEvent(new Event('change',{bubbles:true}))}`);
    await ev("btn('Clear output').click()");
    await wait("btn('Confirm Clear output') && panel().querySelector('dialog').innerText.includes('New daily review')");
    await ev("btn('Cancel').click()");
    assert.match(cli('logs',runs[1].id).text,/finished/);
    await ev("btn('Clear output').click()");
    await wait("btn('Confirm Clear output')");
    await ev("btn('Confirm Clear output').click()");
    await wait("btn('Clear output').disabled && panel().innerText.includes('0 B clearable')");
    assert.equal(cli('logs',runs[1].id).expired,true);
    assert.equal(cli('history','New daily review').runs.length,2);
    await ev("btn('Clear history').click()");
    await wait("btn('Confirm Clear history') && panel().querySelector('dialog').innerText.includes('2 finished run records')");
    await ev("btn('Cancel').click()");
    assert.equal(cli('history','New daily review').runs.length,2);
    await ev("btn('Clear history').click()");
    await wait("btn('Confirm Clear history')");
    await ev("btn('Confirm Clear history').click()");
    await wait("panel().querySelector('[aria-label=\"Log scope\"]').textContent.includes('No history for New daily review')");
    assert.equal(cli('history','New daily review').runs.length,0);
    worker.kill();
    await ev("btn('Service').click()");
    await wait("btn('Start') && !btn('Update') && panel().innerText.includes('Up to date')");
    await cdp.screenshot(join(run.screensDir,'current-stopped.png'));
  }
} catch (e) {
  if (host) console.log(await host.cdp.evaluate('document.body.innerText.slice(-1400)').catch(()=>null));
  throw e;
} finally {
  await host?.close();
  worker?.kill();
  peerWorker?.kill();
  if (target) stopIsolatedCore(peer);
  if (core) stopIsolatedCore(run);
}
