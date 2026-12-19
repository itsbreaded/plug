import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appDir, deriveLayout, launchApp, prepareRun, sleep, startIsolatedCore, stopIsolatedCore } from './lib-run.mjs';

const run = prepareRun();
run.env.PLUG_BACKGROUND_TEST = '1';
const ssh = join(run.env.USERPROFILE, '.ssh');
mkdirSync(ssh);
const config = join(ssh, 'config');
writeFileSync(config, 'Host build build-old\n HostName 192.0.2.1\nHost studio\n HostName studio.example.org\n Port 2222\n');
await startIsolatedCore(run);
let host;
try {
  host = await launchApp(run);
  const { cdp } = host;
  const click = label => cdp.evaluate(`[...document.querySelectorAll('.settings-modal button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}).click()`);
  const panel = "document.querySelector('.plug-settings-content')";
  await cdp.evaluate("window.__plug.dispatchAction('app.settings')");
  await cdp.waitFor("!!document.querySelector('.plug-settings-tab')");
  await click('Machines');
  await cdp.waitFor(panel + "?.innerText.includes('studio.example.org:2222')");
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('build-old')"), false);
  for (const width of [1280, 650]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    await sleep(200);
    assert(await cdp.evaluate(panel + '.scrollWidth <= ' + panel + '.clientWidth'));
    await cdp.evaluate("document.querySelector('#plug-add-machine').scrollIntoView({block:'nearest'})");
    await cdp.screenshot(join(run.screensDir, width + '.png'));
    const popup = "document.querySelector('#plug-ssh-examples:popover-open')";
    assert(await cdp.evaluate(`!${popup} &&
      document.querySelector('#plug-session-hint').innerText.includes('separate herdr-core session with its own Spaces and terminals') &&
      document.querySelector('#plug-ssh-target').offsetWidth === document.querySelector('#plug-add-machine .plug-form-grid').offsetWidth`));
    const form = "document.querySelector('#plug-add-machine').getBoundingClientRect().toJSON()";
    const before = await cdp.evaluate(form);
    await cdp.evaluate("document.querySelector('[popovertarget=plug-ssh-examples]').click()");
    await cdp.waitFor(`!!${popup} && document.activeElement === ${popup}`, {timeout:2000});
    assert.deepEqual(await cdp.evaluate(form), before);
    assert(await cdp.evaluate(`(() => {
      const help = ${popup}, rect = help.getBoundingClientRect();
      const icon = document.querySelector('[popovertarget=plug-ssh-examples]').getBoundingClientRect();
      return !help.querySelector('button') && rect.left >= 0 && rect.right <= innerWidth &&
        Math.min(Math.abs(rect.bottom - icon.top), Math.abs(rect.top - icon.bottom)) <= 5 &&
        rect.top >= 0 && rect.bottom <= innerHeight && help.scrollWidth <= help.clientWidth &&
        help.innerText.includes('ProxyJump');
    })()`));
    await cdp.screenshot(join(run.screensDir, 'examples-' + width + '.png'));
    const code = await cdp.evaluate(`${popup}.querySelector('code').getBoundingClientRect().toJSON()`);
    const drag = (type, x, buttons) => cdp.send('Input.dispatchMouseEvent', {
      type, x, y:code.top + code.height / 2, button:'left', buttons, clickCount:1,
    });
    await drag('mousePressed', code.left + 1, 1);
    await drag('mouseMoved', code.right - 1, 1);
    await drag('mouseReleased', code.right - 1, 0);
    assert.equal(await cdp.evaluate('window.getSelection().toString()'), 'my-server');
    await cdp.send('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
    await cdp.waitFor(`!${popup} && !!document.querySelector('#plug-ssh-target')`, {timeout:2000});
  }
  // Keep an unchanged row across a real disk refresh, even for one render.
  await cdp.evaluate(`window.studioRow = [...document.querySelectorAll('.plug-machine-row')]
    .find(row => row.textContent.includes('studio.example.org'));
    window.refreshGap = false;
    window.refreshObserver = new MutationObserver(() => {
      if (!studioRow.isConnected || document.querySelector('.plug-machines').textContent.includes('Reading SSH config')) {
        window.refreshGap = true;
      }
    });
    refreshObserver.observe(document.querySelector('.plug-machines'), { childList:true, subtree:true });
    true`);
  writeFileSync(config, 'Host studio\n HostName studio.example.org\n Port 2222\nHost fresh\n HostName 192.0.2.2\n');
  await click('Refresh');
  await cdp.waitFor(panel + "?.innerText.includes('192.0.2.2:22')");
  assert.equal(await cdp.evaluate('refreshObserver.disconnect(); refreshGap || !studioRow.isConnected'), false,
    'Refresh unmounted the unchanged SSH row');
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('192.0.2.1:22')"), false);
  await click('Add machine');
  await cdp.waitFor(panel + "?.innerText.includes('Enter an SSH target')");
  // Simulate the remote rows in a disposable Layout. Never contact an SSH host.
  const layout = readFileSync(join(appDir, 'packages/default-bundle/layouts/default.js'), 'utf8');
  const fixture = layout.replace('function Machines({ world }) {', `function Machines({ world }) {
    const [updated, setUpdated] = useState(false);
    world = { ...world, coreVersion: '0.1.23', machines: [
      { name: 'desk', host: 'desktop', connected: true, version: '0.1.23' },
      { name: 'builder', host: 'linux', connected: true, version: updated ? '0.1.23' : '0.1.22' },
    ] };
    const fixtureAddMachine = args => new Promise((resolve, reject) => {
      window.submitted = args;
      window.finishConnect = resolve;
      window.failConnect = () => reject(new Error('Test connection failed'));
    });
    const fixtureAction = async (action, args) => {
      if (action === 'machine.suggestions') {
        if (window.delayScan) await new Promise((resolve, reject) => {
          window.finishScan = resolve;
          window.failScan = () => reject(new Error('Scan failed'));
        });
        return api.action(action);
      }
      if (action === 'machine.updates') return updated ? [] : ['builder'];
      if (action === 'machine.update' && args.name === 'builder') {
        setUpdated(true);
        return { version: '0.1.23', verifiedAfterError: true };
      }
      throw Error('Unexpected action ' + action);
    };
  `).replaceAll("api.action('machine.", "fixtureAction('machine.")
    .replace("await api.addMachine(alias ?", "await fixtureAddMachine(alias ?");
  assert(fixture.includes('const fixtureAction'));
  writeFileSync(join(run.appHome, 'layouts', 'machines-test.js'), deriveLayout(run, 'machines-test', fixture));
  await cdp.waitFor("window.__plug.getState().mods.layouts.some(l => l.id === 'machines-test')");
  await cdp.evaluate("window.__plug.setSettings({ layout: 'machines-test' })");
  await cdp.waitFor("window.__plug.getState().layout?.id === 'machines-test'");
  if (!await cdp.evaluate("!!document.querySelector('.plug-settings-tab')")) {
    await cdp.evaluate("window.__plug.dispatchAction('app.settings')");
    await cdp.waitFor("!!document.querySelector('.plug-settings-tab')");
  }
  await click('Machines');
  await cdp.waitFor(panel + "?.innerText.includes('Update')");
  assert.deepEqual(await cdp.evaluate("[...document.querySelectorAll('.plug-machine-row')].filter(x=>x.innerText.includes('Update')).map(x=>x.querySelector('.plug-list-row-title').textContent)"), ['builder']);
  for (const width of [650, 1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    await sleep(200);
    assert(await cdp.evaluate(panel + '.scrollWidth <= ' + panel + '.clientWidth'));
    await cdp.screenshot(join(run.screensDir, 'remote-' + width + '.png'));
  }
  await cdp.waitFor("[...document.querySelectorAll('.plug-ssh-suggestion')].some(row => row.textContent.includes('studio'))");
  await cdp.evaluate(`window.fields=()=>['#plug-ssh-target','#plug-add-machine input[placeholder="Target host"]','#plug-remote-session']
      .map(s=>document.querySelector(s));
    window.fill=values=>fields().forEach((field,i)=>{
      if(values[i]===null) return;
      field.value=values[i];field.dispatchEvent(new Event('input',{bubbles:true}));
    });
    fill(['other.example.org','other','unrelated']);true`);
  await cdp.evaluate(`window.addRow = [...document.querySelectorAll('.plug-ssh-suggestion')]
    .find(row => row.querySelector('.plug-list-row-title').textContent === 'studio');
    [...addRow.querySelectorAll('button')].find(b=>b.textContent==='Customize').click(); true`);
  await cdp.waitFor("document.activeElement===document.querySelector('#plug-ssh-target') && document.activeElement.value==='studio'");
  const values = () => cdp.evaluate('fields().map(field=>field.value)');
  assert.deepEqual(await values(), ['studio','','']);
  await cdp.evaluate("fill([null,'workstation','dev']);true");
  await click('Add machine');
  await cdp.waitFor("window.submitted?.target==='studio'");
  assert.deepEqual(await cdp.evaluate('submitted'), { target:'studio', name:'workstation', session:'dev' });
  await cdp.evaluate('failConnect();true');
  await cdp.waitFor("!!document.querySelector('#plug-add-machine [role=alert]')");
  assert.deepEqual(await values(), ['studio','workstation','dev']);
  for (const width of [650, 1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    await sleep(100);
    await cdp.evaluate("document.querySelector('#plug-add-machine').scrollIntoView({block:'end'})");
    assert(await cdp.evaluate(panel + '.scrollWidth <= ' + panel + '.clientWidth'));
    await cdp.screenshot(join(run.screensDir, 'customized-' + width + '.png'));
  }
  await cdp.evaluate("[...document.querySelectorAll('#plug-add-machine button')].find(b=>b.textContent==='Cancel').click()");
  await cdp.waitFor("fields()[0].value==='other.example.org'");
  assert.deepEqual(await values(), ['other.example.org','other','unrelated']);
  await click('Add machine');
  await cdp.waitFor("window.submitted?.target==='other.example.org'");
  assert.deepEqual(await cdp.evaluate('submitted'), { target:'other.example.org', name:'other', session:'unrelated' });
  await cdp.evaluate('failConnect();true');
  await cdp.waitFor("!!document.querySelector('#plug-add-machine [role=alert]')");
  await cdp.evaluate("addRow.querySelector('button').click(); true");
  await cdp.waitFor("addRow.querySelector('[role=status]')?.textContent.includes('Connecting to studio')");
  assert.deepEqual(await cdp.evaluate('submitted'), { target:'studio', name:'studio' });
  assert.deepEqual(await values(), ['other.example.org','other','unrelated']);
  assert.equal(await cdp.evaluate("document.querySelector('.plug-machines section:first-child').textContent.includes('Connecting to studio')"), false);
  await cdp.evaluate('failConnect(); true');
  await cdp.waitFor("addRow.querySelector('[role=alert]')?.textContent.includes('Test connection failed')");
  assert.equal(await cdp.evaluate("document.querySelectorAll('.plug-ssh-suggestion [role=alert]').length"), 1);
  for (const width of [650, 1280]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {width, height:760, deviceScaleFactor:1, mobile:false});
    assert(await cdp.evaluate(panel + '.scrollWidth <= ' + panel + '.clientWidth'));
    await cdp.screenshot(join(run.screensDir, 'inline-connection-error-' + width + '.png'));
  }
  await cdp.evaluate("[...addRow.querySelectorAll('button')].find(b=>b.textContent==='Customize').click(); true");
  await cdp.waitFor("fields()[0].value==='studio' && fields()[0].readOnly");
  assert.deepEqual(await values(), ['studio','','']);
  await cdp.evaluate("fill([null,'station','second']);true");
  await click('Add machine');
  await cdp.waitFor("submitted?.session==='second'");
  assert.deepEqual(await cdp.evaluate('submitted'), { target:'studio', name:'station', session:'second' });
  await cdp.evaluate("finishConnect();true");
  await cdp.waitFor("fields()[0].value==='other.example.org' && !fields()[0].readOnly && !fields()[0].disabled");
  assert.deepEqual(await values(), ['other.example.org','other','unrelated']);
  await cdp.waitFor("document.querySelector('.plug-machines .plug-refresh').ariaBusy!=='true'");
  // Observe a deliberately delayed refresh and a retry after failure.
  await cdp.waitFor(panel + "?.innerText.includes('studio.example.org')");
  await cdp.evaluate(`window.delayScan = true;
    window.refreshButton = document.querySelector('.plug-machines .plug-refresh');
    window.manualForm = document.querySelector('.plug-machines section:last-child');
    window.formTop = manualForm.getBoundingClientRect().top;
    refreshButton.focus(); true`);
  await click('Refresh');
  await cdp.waitFor("!!window.finishScan && refreshButton.ariaBusy === 'true'");
  await sleep(450);
  assert.equal(await cdp.evaluate("document.activeElement === refreshButton && manualForm.getBoundingClientRect().top === formTop"), true);
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('Reading SSH config')"), false);
  await cdp.screenshot(join(run.screensDir, 'refresh.png'));
  await cdp.evaluate('failScan(); window.finishScan = null');
  await cdp.waitFor(panel + ".innerText.includes('Scan failed')");
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('studio.example.org')"), true);
  await click('Refresh');
  await cdp.waitFor('!!window.finishScan');
  writeFileSync(config, '');
  await cdp.evaluate('window.delayScan = false; finishScan()');
  await cdp.waitFor(panel + ".innerText.includes('No new hosts')");
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('Scan failed')"), false);
  await click('Update');
  await cdp.waitFor(panel + "?.innerText.includes('builder is connected on hc 0.1.23')");
  await cdp.waitFor(panel + "?.innerText.includes('the version was verified')");
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('Error invoking remote method')"), false);
  await cdp.waitFor("![...document.querySelectorAll('.plug-machine-row button')].some(b => b.textContent.trim() === 'Update')");
  assert.equal(await cdp.evaluate(panel + ".innerText.includes('0.1.22')"), false);
  await cdp.screenshot(join(run.screensDir, 'verified.png'));
  console.log(run.screensDir);
} finally {
  await host?.close();
  stopIsolatedCore(run);
}
