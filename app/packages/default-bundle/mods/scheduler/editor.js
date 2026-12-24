import { forms } from './generated/bundled-ui.js';
import { legacyHarnesses, scheduleText, sessionLabel } from './client.js';
import { PathPicker } from './dialog.js';
import { Schedule, NextRuns, useOnceIssue } from './schedule.js';

const choices = { command:'Command', script:'Script', harness:'AI session' };
const modes = ['Form','JSON'].map(value => ({ value,label:value }));

export function Editor({ message, jobs, namedJobs, desktop, trackedDesktop, conversations, sessionOptions, ctx, machine, home, draft, update, submit, busy, close, harnesses, programs = legacyHarnesses, hidden, saving, leave }) {
  const { React, html } = ctx;
  const { Button, Field, Select, SegmentedControl, SettingsRow } = forms(React);
  const { mode, cache } = draft;
  const dirty = draft.text !== draft.original;
  const [picking, setPicking] = React.useState(false);
  const [picker, browse] = React.useState(false);
  const [issue, warn] = React.useState('');
  const { text, id, revision, installation } = draft;
  const active = React.useRef();
  const body = React.useRef();
  const cancel = () => active.current?.abort();
  React.useEffect(() => cancel, [text, machine, hidden]);
  React.useEffect(() => {
    if (hidden) { browse(false); }
  }, [hidden]);
  React.useLayoutEffect(() => {
    body.current.scrollTop = 0;
  }, [mode]);
  let job, error;
  try {
    job = JSON.parse(text);
    if (!Object.hasOwn(choices,job?.action?.type) || typeof job?.schedule !== 'object' || !job.schedule || !Array.isArray(job.action.args ?? []))
      throw Error('Check the action, arguments and schedule in JSON.');
    if (!Array.isArray(job.action.allowedTools ?? []) || !Array.isArray(job.schedule.dates ?? [])) throw Error('Use lists for tools and dates.');
    if (typeof job.id !== 'string') throw Error('Use the display name as the job id.');
    if (Object.hasOwn(job,'name')) throw Error('Use the display name as id and remove the separate name field.');
  } catch (e) { error = e.message; }
  const key = value => value?.trim().toLowerCase();
  const clash = !error && key(job.id) && jobs.some(other => other.id !== id &&
    key(other.id) === key(job.id));
  const onceIssue = useOnceIssue(React,job?.schedule);
  const problem = onceIssue || (clash ? 'A job with this name already exists on this machine. Choose another name.' :
    !namedJobs && (!id || id !== job?.id) ? 'Start or update Scheduler in Service to use display names as job IDs.' : '');
  const write = value => { cancel(); warn(''); update({ ...draft,text:value }); };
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
    } catch (e) { if (!controller.signal.aborted) warn(e.message); }
    finally { setPicking(false); }
  }
  function switchAction(type) {
    cache[a.type] = a;
    change({ action:cache[type] || (type === 'script' ? { type,interpreter:'',file:'',args:[] } :
      type === 'harness' ? { type,program:available[0],prompt:'',mode:'batch' } : { type,program:'',args:[] }) });
  }
  function validate() {
    if (raw) return true;
    const required = [['Display name',job.id],['Working directory',job.cwd],
      ...(a.type === 'script' ? [['Interpreter',a.interpreter],['Script path',a.file]] : [['Program',a.program]])];
    if (a.maxTurns != null && (!Number.isInteger(a.maxTurns) || a.maxTurns < 1)) {
      warn('Maximum turns must be a positive whole number.');
      return;
    }
    if (a.type === 'harness') required.push(a.promptFile != null ? ['Prompt file',a.promptFile] : ['Prompt',a.prompt]);
    const invalid = required.find(([,value]) => typeof value !== 'string' || !value.trim());
    if (invalid) {
      warn(invalid[0] + ' is required.');
      body.current.querySelector('[aria-label="' + invalid[0] + '"]')?.focus();
      return;
    }
    return true;
  }
  function choosePath(path) {
    browse(false);
    if (picker === 'folder') return change({ cwd:path });
    if (picker === 'manual prompt') return action({ manualPromptFile:path });
    if (picker === 'script') return action({ file:path });
    if (a.prompt != null) cache.prompt = a.prompt;
    action({ prompt:undefined, promptFile:path });
  }
  const fileField = (kind,label,value,onChange) => html`<div className="sc-field">${label}
    <div className="sc-row">
      <${Field} aria-label=${label} value=${value || ''} placeholder="Absolute or scheduler-relative path" onChange=${e => onChange(e.target.value)} />
      <${Button} disabled=${busy} aria-label=${'Browse ' + kind + ' files'} onClick=${() => browse(kind)}>Browse…<//>
    </div>
  </div>`;
  const execution = (value,label,path) => ({
    value,disabled:value === 'desktop' && !desktop,
    label:html`<span className="sc-option">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <path d=${path} />
      </svg>${label}
    </span>`,
  });
  function changeProgram(program) {
    if (a.mode === 'interactive') return action({ program, mode:programs[program].interactive ? 'interactive' : 'batch' });
    if (programs[a.program]?.toolOptions) cache.toolOptions = { maxTurns:a.maxTurns, allowedTools:a.allowedTools };
    action({ program, model:undefined, ...(programs[program]?.toolOptions ? cache.toolOptions : { maxTurns:undefined, allowedTools:undefined }) });
  }
  function changeSession(mode) {
    if (mode === 'interactive') {
      const { type, program, prompt, promptFile, mode:prior, ...options } = a;
      cache.options = { program, options };
      change({ action:{ type, program, prompt, promptFile, mode } });
    } else action({ ...(a.mode === 'interactive' && cache.options?.program === a.program && cache.options.options), mode });
  }
  const what = () => html`<div className="sc-stack">
    ${edit('Display name',job.id,id => change({ id }),null,'text','Morning review')}
    ${id && id !== job.id && html`<p className="sc-muted">Saving also renames the job file and CLI ID from “${id}”. Run history follows the new name.</p>`}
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
            <${Select} aria-label="Harness" disabled=${!available.length} value=${a.program} onChange=${e => changeProgram(e.target.value)}>
              ${missing && html`<option disabled value=${a.program}>${a.program} (unavailable)</option>`}
              ${available.map(p => html`<option key=${p} value=${p}>${programs[p].label}</option>`)}
            <//>
          </label>
          <label className="sc-field">Session
            <${Select} aria-label="Session" value=${a.mode || "batch"} onChange=${e => changeSession(e.target.value)}>
              ${['batch','continuing',...(programs[a.program]?.interactive ? ['interactive'] : [])].map(mode => html`<option key=${mode} value=${mode} disabled=${mode === 'continuing' && !conversations}>${sessionLabel(mode)}</option>`)}
            <//>
          </label>
        </div>
        ${a.mode !== 'interactive' && html`<small className="sc-muted">${!conversations ? 'Update the worker to save conversation IDs and enable Continuing.' :
          a.mode === 'continuing' ? 'Reuse the conversation on each run. Follow-ups become part of future runs.' :
          'Start a fresh conversation each run. Resume it later from History.'}<//>`}
        ${a.mode === 'interactive' && html`<small className="sc-muted">Each run opens a new tab in the Scheduler Space without switching your active pane.</small>`}
        ${a.promptFile != null ? fileField('prompt','Prompt file',a.promptFile,promptFile => action({ promptFile })) :
          edit('Prompt',a.prompt,prompt => action({ prompt }),null,'long','What should the assistant do?')}
        <${Button} variant="ghost" className="sc-link" onClick=${() => {
          if (a.promptFile == null) return browse('prompt');
          cache.file = a.promptFile;
          action({ promptFile:undefined,prompt:cache.prompt || '' });
        }}>${a.promptFile != null ? 'Write prompt here' : 'Use a prompt file'}<//>
        ${sessionOptions && a.mode !== 'interactive' && html`<details className="sc-session-options">
          <summary>Session options<span className="sc-summary">${[a.desktop && 'Desktop',a.model,a.maxTurns && a.maxTurns+' turns',a.allowedTools?.length && a.allowedTools.length+' tools'].filter(Boolean).join(' · ')}</span></summary>
          <div className="sc-stack">
            ${toggle('Run on the signed-in desktop',a.desktop,v => action({ desktop:v || undefined }))}
            <div className="sc-grid">
              ${edit('Model',a.model,v => action({ model:v || undefined }),null,'text','Assistant default')}
              ${programs[a.program]?.toolOptions && edit('Maximum turns',a.maxTurns,v => action({ maxTurns:v || undefined }),null,'number','Assistant default')}
            </div>
            ${programs[a.program]?.toolOptions && edit('Allowed tools',a.allowedTools?.join('\n'),v => action({ allowedTools:v ? v.split('\n') : undefined }),null,'long','One tool per line')}
            ${fileField('manual prompt','Run now prompt file',a.manualPromptFile,v => action({ manualPromptFile:v || undefined }))}
            <small className="sc-muted">Leave blank to use the scheduled prompt.${a.env && ' Environment variables are set in JSON.'}</small>
          </div>
        </details>`}` : html`
        ${a.type === 'script' ? html`<div className="sc-stack">
          ${edit('Interpreter',a.interpreter,interpreter => action({ interpreter }),null,'text','python')}
          ${fileField('script','Script path',a.file,file => action({ file }))}</div>` :
          edit('Program',a.program,program => action({ program }),null,'text','Executable name or path')}
        <div className="sc-stack sc-execution">
          <div className="sc-row"><b>Run in</b>
            <${SegmentedControl} label="Execution mode" value=${a.mode || 'background'}
              options=${[
                execution('background','Background','M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5'),
                execution('desktop','Desktop','M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 17v4M8 21h8'),
              ]}
              onChange=${mode => action({mode:mode === 'desktop' ? mode : undefined})} />
          </div>
          <p className="sc-muted">${!desktop ? 'Start or update the service to enable Desktop.' : a.mode === 'desktop'
            ? 'Runs on the signed-in desktop of ' + (machine || 'this computer') + (trackedDesktop
              ? '. Records output and exit status.' : '. Only launch is tracked. Update the worker to track completion.')
            : 'Runs without a window, even when signed out. Records output and exit status.'}</p>
        </div>
        <details key=${a.type} open=${!!a.args?.length}><summary>Arguments${!a.args?.length && ' (optional)'}</summary>
          ${edit('One argument per line',(a.args || []).join('\n'),v => action({ args:v ? v.split('\n') : [] }),null,'long')}
        </details>`}
    </div>
  </div>`;
  const disabled = !!problem || !!error || busy || (!raw && missing) || (a?.mode === 'desktop' && !desktop);
  return html`<div className="sc-editor">
    <div className="sc-row sc-heading">
      <h3>${id ? 'Edit job' : 'New job'}</h3>
      <${SegmentedControl} label="Editor" value=${mode} onChange=${mode => {
        cancel(); warn(''); update({ ...draft,mode });
      }} options=${modes} />
    </div>
    <div className="sc-scroll" ref=${body} tabIndex="-1">
      <fieldset className="sc-stack" disabled=${saving}>
        ${raw ? html`<textarea className="plug-input sc-code" aria-label="Definition JSON"
          spellCheck=${false} rows="19" value=${text} onChange=${e => write(e.target.value)} />` : html`
          ${what()}
          <section className="sc-schedule sc-stack" aria-label="Schedule">
            <div className="sc-row"><h4>Schedule</h4><span className="sc-muted">${scheduleText(job.schedule)}</span></div>
            <${Schedule} sessionOptions=${sessionOptions} ctx=${ctx} job=${job} change=${change} edit=${edit} toggle=${toggle} />
          </section>
          ${toggle('Enable this job',job.enabled,enabled => change({ enabled }))}
        `}
      </fieldset>
      ${picker && !hidden && !busy && html`<${PathPicker} ctx=${ctx} draft=${draft} kind=${picker} initial=${job.cwd} home=${home}
        file=${picker === 'manual prompt' ? a.manualPromptFile : picker === 'script' ? a.file : picker === 'prompt' ? a.promptFile ?? cache.file : undefined}
        cancel=${() => browse(false)} choose=${choosePath} />`}
    </div>
    ${!hidden && !error && !onceIssue && html`<${NextRuns} ctx=${ctx} schedule=${job.schedule} enabled=${job.enabled} />`}
    ${(error || problem || issue || message) && html`<div role="alert">${error || problem || issue || message}</div>`}
    <footer className="sc-row sc-save">
      <${Button} variant="ghost" disabled=${saving} onClick=${dirty ? close : leave}>${dirty ? 'Discard' : 'Cancel'}<//>
      ${dirty && html`<${Button} disabled=${saving} onClick=${leave}>Keep draft<//>`}
      <${Button} variant="primary" disabled=${disabled || (!!id && !dirty)} pending=${saving}
        onClick=${() => validate() && submit('apply',{text,revision,from:id})}>${id ? 'Save changes' : 'Create job'}<//>
    </footer>
  </div>`;
}
