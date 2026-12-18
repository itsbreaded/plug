// Exercise trusted copies against a disposable workspace. No live guest services.
import assert from 'node:assert/strict';
import fs, { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { inspectDirectory } from '../packages/default-bundle/mods/mod-compat/catalog.js';
import { prepareRun, startIsolatedCore, stopIsolatedCore, launchApp, sleep } from './lib-run.mjs';
const run = prepareRun({ prefix: 'plug-catalog' });
run.env.GIT_CEILING_DIRECTORIES = run.runDir;
execFileSync('git', ['init', '-q', run.workDir], { windowsHide: true });
writeFileSync(path.join(run.workDir, 'proof.txt'), 'Guest file test');
run.env.PLUG_BACKGROUND_TEST = '1';
const directory = path.join(run.runDir, 'mods');
const source = path.resolve(process.argv[2]);
const logo = 'frame/welcome/herdr.png';
const hasLogo = fs.existsSync(path.resolve(source, '..', logo));
if (hasLogo) cpSync(path.resolve(source, '..', logo), path.join(run.runDir, logo));
const enabled = inspectDirectory(fs, path, source)
  .filter((m) => !m.error)
  .map(({ name }) => ({ name, title: name }));
assert.ok(enabled.length);
for (const { name } of enabled)
  cpSync(path.join(source, name), path.join(directory, name), { recursive: true });
mkdirSync(run.appHome, { recursive: true });
writeFileSync(
  path.join(run.appHome, 'settings.json'),
  JSON.stringify({
    enabledPlugins: ['mod-compat'],
    pluginSettings: { 'mod-compat': { sources: [{ directory, enabled }] } },
  }),
);
let host;
await startIsolatedCore(run);
try {
  host = await launchApp(run);
  const { cdp } = host;
  const ev = (code) => cdp.evaluate(code);
  const wait = (code) => cdp.waitFor(code, { label: code, timeoutMs: 7000 });
  console.log(run.screensDir);
  await ev(
    "window.q=s=>document.querySelector(s);window.plug.action('space.new',{name:'Catalog',folder:" +
      JSON.stringify(run.workDir) +
      '})',
  );
  await wait("!!__plug.kernel.plugins.get('mod-compat') && !!q('.plug-tools .plug-btn')");
  await ev(`window.ctx=__plug.kernel.plugins.get('mod-compat').ctx;
 const read=ctx.host.readText,execute=ctx.host.run;
 const folder=${JSON.stringify(run.workDir)};
 const root=${JSON.stringify(directory)};
 ctx.host.readText=async file=>file.replaceAll(String.fromCharCode(92),'/').startsWith(folder.replaceAll(String.fromCharCode(92),'/')+'/')?read(file):file.startsWith(root+'/')&&!file.includes('..')?read(file):null;
 ctx.host.run=async (cmd,args,cwd)=>cmd==='node'&&args[2]===root+'/../frame/welcome/herdr.png'?execute(cmd,args):['files','changes'].includes(panel()?.dataset.compat)&&['git','powershell','sh','cmd'].includes(cmd)?execute(cmd,args,cwd):cmd==='node'&&args[1]?.includes('tmpdir()')?{code:0,stdout:root}:{code:1,stderr:'Service offline',stdout:''};
 const offline=async()=>{throw Error('Service offline')};
 for(const key of ['spawn','writeText','request','openExternal','pickDirectory'])ctx.host[key]=offline;
 for(const key of ['action','spaceNew','dispatchAction','selectSpace'])ctx.api[key]=offline;
 window.tool=name=>[...document.querySelectorAll('.plug-tools .plug-btn')].find(t=>t.textContent.trim()===name);
 window.panel=()=>q('[data-compat]');
 window.box=id=>[...document.querySelectorAll('[data-gpui]')].find(e=>e.dataset.gpui===id);
 true`);
  const failures = [];
  for (const { name } of enabled.filter((m) => !process.argv[3] || m.name.match(process.argv[3]))) {
    const title = name === 'multiagent-git' ? 'Files & Git' : name;
    await ev(`if(!tool('${title}'))q('.plug-tools .plug-tab-add').click();true`);
    await wait(`!!tool('${title}')`);
    await ev(`tool('${title}').click()`);
    await wait(`panel()?.dataset.compat==='${name}' && panel()?.children.length>0`);
    await sleep(350);
    if (name === 'files') {
      await wait("!!box('file-proof.txt')");
      await ev("box('file-proof.txt').click()");
      await wait("panel()?.querySelector('textarea')?.value==='Guest file test'");
    }
    if (name === 'changes') await wait("panel()?.innerText.includes('Guest file test')");
    if (name === 'multiagent-jira') {
      await ev(`window.requests=[];
   ctx.host.request=async({url,headers})=>{
    requests.push(url);
    if(!url.startsWith('https://fixture.atlassian.net/')||!headers.Authorization)throw Error('Unexpected Jira request');
    const comment={id:'15',created:new Date().toISOString(),author:{accountId:'other',displayName:'Test author'},body:{type:'doc',version:1,content:[{type:'paragraph',content:[{type:'mention',attrs:{id:'agent',text:'@Fixture'}},{type:'text',text:' Can you review?'}]}]}};
    const issue={id:'123',key:'FIX-123',fields:{summary:'Review the example',updated:comment.created,status:{name:'Open'},comment:{total:1,comments:[comment]}}};
    const body=url.endsWith('/myself')?{accountId:'agent',displayName:'Fixture user'}:url.includes('/field')?[]:url.includes('search/jql')?{issues:[issue],isLast:true}:url.includes('/comment?')?issue.fields.comment:issue;
    return {status:200,headers:{},body:JSON.stringify(body)}
   };
   const original=HTMLInputElement.prototype.click;
   HTMLInputElement.prototype.click=function(){
     if(this.type!=='file')return original.call(this);
     HTMLInputElement.prototype.click=original;
     const files=new DataTransfer();
     files.items.add(new File(['JIRA_URL=https://fixture.atlassian.net\\nJIRA_EMAIL=user@example.invalid\\nJIRA_API_TOKEN=test-fixture'],'.env'));
     this.files=files.files;this.dispatchEvent(new Event('change'));
   };
   box('jira-choose-env').click()`);
      await wait("requests.some(url=>url.endsWith('/myself')) && !!box('jira-mentions-filter')");
      await wait("!!q('[data-gpui^=jira-mention-] [role=button]')");
      await ev("q('[data-gpui^=jira-mention-] [role=button]').click()");
      await wait("!!box('jira-ticket-scroll') && !!box('jira-comment-15')");
      await ev(`(()=>{ const el=q('[data-compat] textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Draft only');
    el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      assert.ok(await ev(`(()=>{
        const el=q('[data-compat] textarea');
        el.focus();
        const style=getComputedStyle(el), sample=document.createElement('span');
        sample.style.color=ctx.api.getState().theme.accent;
        return document.activeElement===el && style.outlineStyle==='none' &&
          style.borderWidth==='1px' && style.borderColor===sample.style.color;
      })()`), 'Jira reply uses its own border for focus');
      await ev("box('jira-settings-open').click()");
      await wait("!!box('jira-settings-close')");
      await ev("box('jira-settings-close').click()");
      await wait("!box('jira-settings-close')");
      assert.equal(await ev("q('[data-compat] textarea').value"), 'Draft only');
    }
    if (name === 'workspace-chrome' && hasLogo) await wait("q('[data-compat] img')?.naturalWidth>0");
    if (name === 'multiagent-tabs') {
      await ev("box('sessions-toggle').click()");
      await wait("!!q('[role=dialog]') && panel().innerText.includes('Sleep idle after')");
      await ev(
        "q('[data-compat] [role=dialog]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
      );
      await wait("!q('[data-compat] [role=dialog]')");
      await sleep(450);
      await ev("box('sessions-toggle').click()");
      await wait("!!q('[data-compat] [role=dialog]')");
      await ev("box('sessions-toggle').click()");
      await wait("!q('[data-compat] [role=dialog]')");
    }
    if (name === 'tabs') {
      await ev("box('panel-files').click()");
      await wait("!!box('files')");
      await ev("box('files').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      await wait("!box('files')");
      await ev("box('tab-new').click()");
      await wait("!!box('new-menu')");
      await ev("box('new-menu').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      await wait("!box('new-menu')");
    }
    const result = await ev(
      `({alert:panel()?.querySelector('[role=alert]')?.textContent, text:panel()?.innerText.slice(0,90),id:panel()?.firstElementChild?.dataset?.gpui, nodes:panel()?.querySelectorAll('*').length})`,
    );
    console.log(name, JSON.stringify(result));
    if (result.alert || !result.nodes) failures.push(name);
    if (
      [
        'multiagent-jira',
        'multiagent-hibernate',
        'multiagent-space-list',
        'multiagent-session-resume',
        'multiagent-tabs',
        'win98',
        'files',
      ].includes(name)
    ) {
      for (const width of [1280, 680]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await sleep(130);
        await cdp.screenshot(path.join(run.screensDir, name + width + '.png'));
      }
      await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
  }
  assert.deepEqual(failures, []);
} catch (error) {
  console.log(
    await host?.cdp.evaluate(
      '({text:document.body.innerText.slice(-650),errors:__plug.kernel.getState().pluginErrors,panel:panel()?.outerHTML.slice(0,400)})',
    ),
  );
  throw error;
} finally {
  await host?.close();
  await stopIsolatedCore(run);
}
