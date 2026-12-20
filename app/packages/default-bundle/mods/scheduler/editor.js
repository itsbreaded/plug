import { forms } from './generated/bundled-ui.js';
import { request, scheduleText, actionText } from './client.js';
import { PathPicker } from './dialog.js';
import { Schedule } from './schedule.js';

const choices = { command:'Command', script:'Script', harness:'AI session' };
const programs = { codex:'Codex', claude:'Claude Code' };
const modes = ['Form','JSON'].map(value => ({ value,label:value }));

export function Editor({ editor, ctx, machine, draft, update, submit, busy, close, harnesses, hidden, saving, leave }) {
  const { React, html } = ctx;
  const { Button, Field, Select, SegmentedControl, SettingsRow } = forms(React);
  const [mode, setMode] = editor.mode;
  const [when, step] = editor.when;
  const [picking, setPicking] = React.useState(false);
  const [picker, browse] = React.useState(false);
  const [check, checked] = editor.check;
  const { text, base, id, revision, installation } = draft;
  const active = React.useRef();
  const body = React.useRef();
  const cancel = () => active.current?.abort();
  React.useEffect(() => cancel, [text, machine, hidden]);
  React.useEffect(() => {
    if (hidden) browse(false);
    checked(c => c?.loading ? null : c);
  }, [hidden]);
  const reviewing = !!check?.next;
  React.useLayoutEffect(() => {
    body.current.scrollTop = 0;
    body.current.focus({ preventScroll:true });
  }, [mode,when,reviewing]);
  let job, error;
  try {
    job = JSON.parse(text);
    if ((job?.name != null && typeof job.name !== 'string') || !Object.hasOwn(choices,job?.action?.type) || !job?.schedule || !Array.isArray(job.action.args ?? []))
      throw Error('Check the action, arguments and schedule in JSON.');
    if (id && job.id !== id) throw Error('The job ID cannot change.');
  } catch (e) { error = e.message; }
  const write = value => { cancel(); update({ ...draft, text:value }); checked(null); };
  const change = patch => write(JSON.stringify({ ...job,...patch },null,2));
  const edit = (label,value,onChange,options,type='text',placeholder) => {
    const input = { 'aria-label':label, value:value ?? '', placeholder,
      onChange:e => onChange(type === 'number' ? Number(e.target.value) : e.target.value) };
    return html`<label className="sc-field">${label}
      ${options ? html`<${Select} ...${input}>${options.map(v => html`<option key=${v} value=${v}>${v}<//>`)}<//>` :
        type === 'long' ? html`<textarea className="plug-input" rows="4" ...${input} />` :
          html`<${Field} type=${type} ...${input} />`}
    </label>`;
  };
  const toggle = (label,value,onChange) => html`<${SettingsRow}>${label}
    <input type="checkbox" checked=${!!value} onChange=${e => onChange(e.target.checked)} /><//>`;
  const a = job?.action;
  const action = patch => change({ action:{ ...a,...patch } });
  const available = (harnesses || []).filter(p => Object.hasOwn(programs,p));
  const missing = a?.type === 'harness' && !available.includes(a.program);
  const raw = mode === 'JSON' || !!error;
  async function pick(event) {
    if (machine) return browse('folder');
    cancel();
    const controller = active.current = new AbortController();
    setPicking(true);
    try {
      const cwd = await ctx.host.pickDirectory('scheduler-working-directory',event.currentTarget.ownerDocument.defaultView);
      if (cwd && !controller.signal.aborted) change({ cwd });
    } catch (e) { if (!controller.signal.aborted) checked({ error:e.message }); }
    finally { setPicking(false); }
  }
  const cache = React.useRef({});
  function switchAction(type) {
    cache.current[a.type] = a;
    change({ action:cache.current[type] || (type === 'script' ? { type,interpreter:'',file:'',args:[] } :
      type === 'harness' ? { type,program:available[0],prompt:'',mode:'batch' } : { type,program:'',args:[] }) });
  }
  function advance() {
    const required = [['Display name',job.name ?? id],['Working directory',job.cwd],
      ...(a.type === 'script' ? [['Interpreter',a.interpreter],['Script path',a.file]] : [['Program',a.program]])];
    if (a.type === 'harness') required.push(a.promptFile != null ? ['Prompt file',a.promptFile] : ['Prompt',a.prompt]);
    const invalid = required.find(([,value]) => typeof value !== 'string' || !value.trim());
    if (invalid) {
      checked({ error:invalid[0] + ' is required.' });
      body.current.querySelector('[aria-label="' + invalid[0] + '"]')?.focus();
      return;
    }
    checked(null);
    step(true);
  }
  function choosePath(path) {
    browse(false);
    if (picker === 'folder') return change({ cwd:path });
    if (picker === 'script') return action({ file:path });
    if (a.prompt != null) cache.current.prompt = a.prompt;
    action({ prompt:undefined, promptFile:path });
  }
  const fileField = (kind,label,value,onChange) => html`<div className="sc-field">${label}
    <div className="sc-row">
      <${Field} aria-label=${label} value=${value || ''} placeholder="Absolute or scheduler-relative path" onChange=${e => onChange(e.target.value)} />
      <${Button} disabled=${busy} aria-label=${'Browse ' + kind + ' files'} onClick=${() => browse(kind)}>Browse…<//>
    </div>
  </div>`;
  const what = () => html`<div className="sc-stack">
    ${edit('Display name',job.name || (job.name == null ? id : ''),name => change({ name }),null,'text','Morning review')}
    <div className="sc-field">Working directory
      <div className="sc-row"><${Field} aria-label="Working directory" value=${job.cwd || ''} onChange=${e => change({ cwd:e.target.value })} />
        <${Button} disabled=${busy || picking} onClick=${pick}>Browse…<//></div>
    </div>
    <div className="sc-stack sc-action">
      <${SegmentedControl} label="Action" value=${a.type} onChange=${switchAction}
        options=${Object.entries(choices).map(([value,label]) => ({ value,label,disabled:value === 'harness' && !available.length }))} />
      ${!available.length && html`<p className="sc-muted">${harnesses ? 'No supported AI harness found on this machine.' : 'Update the service to check available AI harnesses and browse folders.'}</p>`}
      ${a.type === 'harness' ? html`
        ${missing && html`<p role="alert">${a.program} is unavailable on this machine.</p>`}
        <div className="sc-grid">
          <label className="sc-field">Harness
            <${Select} aria-label="Harness" disabled=${!available.length} value=${a.program} onChange=${e => action({ program:e.target.value })}>
              ${missing && html`<option disabled value=${a.program}>${a.program} (unavailable)</option>`}
              ${available.map(p => html`<option key=${p} value=${p}>${programs[p]}</option>`)}
            <//>
          </label>
          <label className="sc-field">Session
            <${Select} value=${a.mode} onChange=${e => action({ mode:e.target.value })}>
              <option value="batch">Unattended · final reply</option><option value="interactive">Interactive · Herdr terminal</option>
            <//>
          </label>
        </div>
        ${a.promptFile != null ? fileField('prompt','Prompt file',a.promptFile,promptFile => action({ promptFile })) :
          edit('Prompt',a.prompt,prompt => action({ prompt }),null,'long','What should the assistant do?')}
        <${Button} variant="ghost" className="sc-link" onClick=${() => {
          if (a.promptFile == null) return browse('prompt');
          cache.current.file = a.promptFile;
          action({ promptFile:undefined,prompt:cache.current.prompt || '' });
        }}>${a.promptFile != null ? 'Write prompt here' : 'Use a prompt file'}<//>` : html`
        ${a.type === 'script' ? html`<div className="sc-stack">
          ${edit('Interpreter',a.interpreter,interpreter => action({ interpreter }),null,'text','python')}
          ${fileField('script','Script path',a.file,file => action({ file }))}</div>` :
          edit('Program',a.program,program => action({ program }),null,'text','Executable name or path')}
        <details key=${a.type} open=${!!a.args?.length}><summary>Arguments${!a.args?.length && ' (optional)'}</summary>
          ${edit('One argument per line',(a.args || []).join('\n'),v => action({ args:v ? v.split('\n') : [] }),null,'long')}
        </details>`}
    </div>
  </div>`;
  const review = async () => {
    cancel();
    const controller = active.current = new AbortController();
    try {
      checked({ loading:true });
      const result = await request(ctx,machine,'preview',{ installation,text },controller.signal);
      if (!controller.signal.aborted) checked(result);
    } catch (e) { if (!controller.signal.aborted) checked({ error:e.message }); }
  };
  const old = base.split('\n'), lines = text.split('\n');
  const index = reviewing ? 2 : when ? 1 : 0;
  return html`<div className="sc-editor">
    <div className="sc-row sc-heading">
      <${Button} disabled=${saving} onClick=${leave}>‹ Jobs<//>
      <h3>${id ? 'Edit job' : 'New job'}</h3>
      ${!reviewing && html`<${SegmentedControl} label="Editor" value=${mode} onChange=${v => { cancel(); checked(null); setMode(v); }} options=${modes} />`}
    </div>
    ${(!raw || reviewing) && html`<ol className="sc-steps">${['Action','Schedule','Review'].map((label,i) =>
      html`<li key=${label} aria-current=${i === index ? 'step' : undefined}><b>${i+1}</b>${label}</li>`)}</ol>`}
    <div className="sc-scroll" ref=${body} tabIndex="-1">
      ${reviewing ? html`<div className="sc-stack">
        <div><h3>${job.name || job.id}</h3><p>${job.enabled ? scheduleText(job.schedule) : 'Paused · ' + scheduleText(job.schedule)}</p></div>
        <div><h4>${choices[a.type]}</h4><pre>${actionText(a)}</pre><p>${job.cwd}</p></div>
        <div><h4>${job.enabled ? 'Next runs' : 'If enabled'} · your local time</h4>
        ${check.next.length ? check.next.map(t => html`<div className="sc-times" title=${t} key=${t}>${new Date(t).toLocaleDateString(undefined,{ weekday:"short",month:"short",day:"numeric",year:"numeric" })}<span>${new Date(t).toLocaleTimeString(undefined,{ hour:"numeric",minute:"2-digit",timeZoneName:"short" })}</span></div>`) : 'No future occurrences'}</div>
        <details><summary>${base ? 'Definition changes' : 'Definition'} and executable</summary><p>${check.resolved}</p>
        <pre>${base ? old.filter(l => l && !lines.includes(l)).map(l => '− ' + l + '\n').join('') +
          lines.filter(l => !old.includes(l)).map(l => '+ ' + l + '\n').join('') : text}</pre></details>
      </div>` : raw ? html`<textarea className="plug-input sc-code" aria-label="Definition JSON"
        spellCheck=${false} rows="19" value=${text} onChange=${e => write(e.target.value)} />` :
        when ? html`<${Schedule} ctx=${ctx} job=${job} change=${change} edit=${edit} toggle=${toggle} />` : what()}
      ${picker && !hidden && !busy && html`<${PathPicker} ctx=${ctx} draft=${draft} kind=${picker} initial=${job.cwd}
        file=${picker === 'script' ? a.file : picker === 'prompt' ? a.promptFile ?? cache.current.file : undefined}
        cancel=${() => browse(false)} choose=${choosePath} />`}
    </div>
    ${(error || check?.error) && html`<div role="alert">${error || check.error}</div>`}
    <footer className="sc-row sc-save">
      <${Button} variant="ghost" disabled=${saving} onClick=${close}>Discard<//>
      ${(reviewing || (when && !raw)) && html`<${Button} disabled=${saving} onClick=${() => { cancel(); checked(null); if (!reviewing) step(false); }}>Back<//>`}
      ${reviewing ? html`<${Button} variant="primary" disabled=${busy} onClick=${() => submit('apply',{ text,revision })}>Save job<//>` :
        when || raw ? html`<${Button} variant="primary" disabled=${!!error || busy} pending=${check?.loading} onClick=${review}>Review changes<//>` :
        html`<${Button} variant="primary" disabled=${saving || missing}
          onClick=${advance}>Continue<//>`}
    </footer>
  </div>`;
}
