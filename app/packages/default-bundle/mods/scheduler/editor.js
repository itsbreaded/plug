import { forms } from './generated/bundled-ui.js';
import { request } from './client.js';

export function Editor({ ctx, machine, draft, update, submit, busy, close }) {
  const { React, html } = ctx;
  const { Button, Field, Select, SegmentedControl } = forms(React);
  const [mode, setMode] = React.useState('Form');
  const [check, checked] = React.useState(null);
  const { text, base, id, revision, installation } = draft;
  let job, error;
  try {
    job = JSON.parse(text);
    if (!job?.action || !job?.schedule || !Array.isArray(job.action.args ?? []))
      throw Error('Expected action and schedule objects. Check arguments.');
    if (id && job.id !== id) throw Error('The job ID cannot change.');
  } catch (e) { error = e.message; }
  const write = value => { update({ ...draft, text: value }); checked(null); };
  const change = patch => write(JSON.stringify({ ...job, ...patch }, null, 2));
  const edit = (label, value, onChange, options, type = 'text', disabled = false) => {
    const input = { 'aria-label': label, value: value ?? '', disabled,
      onChange: e => onChange(type === 'number' ? Number(e.target.value) : e.target.value) };
    return html`<label className="sc-field">${label}
      ${options ? html`<${Select} ...${input}>${options.map(v => html`<option key=${v} value=${v}>${v}<//>`)}<//>` :
        type === 'long' ? html`<textarea className="plug-input" rows="4" ...${input} />` :
          html`<${Field} type=${type} ...${input} />`}
    </label>`;
  };
  const a = job?.action, s = job?.schedule;
  const kind = s?.cron != null ? 'Cron' : s?.at != null ? 'Once' : 'Interval';
  const action = patch => change({ action: { ...a, ...patch } });
  const schedule = patch => change({ schedule: { ...s, ...patch } });
  const form = () => html`
    <div className="sc-grid">
      ${edit('Job ID', job.id, id => change({ id }), null, 'text', !!id)}
      ${edit('Name', job.name, name => change({ name }))}
    </div>
    ${edit('Working directory', job.cwd, cwd => change({ cwd }))}
    <h4>Action</h4>
    ${edit('Run', a.type, type => change({ action: type === 'script' ? { type, interpreter: '', file: '', args: [] } :
      type === 'harness' ? { type, program: 'codex', prompt: '', mode: 'batch' } : { type, program: '', args: [] } }), ['command','script','harness'])}
    ${a.type === 'script' ? html`
      ${edit('Interpreter', a.interpreter, interpreter => action({ interpreter }))}
      ${edit('Script path', a.file, file => action({ file }))}` :
      edit('Program', a.program, program => action({ program }), a.type === 'harness' ? ['codex','claude'] : null)}
    ${a.type === 'harness' ? html`
      ${edit('Session', a.mode, mode => action({ mode }), ['batch','interactive'])}
      ${edit('Prompt source', a.promptFile != null ? 'File' : 'Text', v => action(v === 'File'
        ? { promptFile: '', prompt: undefined } : { promptFile: undefined, prompt: '' }), ['Text','File'])}
      ${a.promptFile != null ? edit('Prompt file', a.promptFile, promptFile => action({ promptFile })) :
        edit('Prompt', a.prompt, prompt => action({ prompt }), null, 'long')}` :
      edit('Arguments · one per line', (a.args || []).join('\n'), v => action({ args: v ? v.split('\n') : [] }), null, 'long')}
    <h4>Schedule</h4>
    ${edit('Frequency', kind, v => {
      const at = new Date(Date.now() + 3600000).toISOString();
      change({ schedule: v === 'Cron' ? { cron: '0 9 * * 1-5', zone: 'UTC' } :
        v === 'Once' ? { at } : { intervalSeconds: 3600, start: at } });
    }, ['Cron','Interval','Once'])}
    ${kind === 'Cron' ? html`
      ${edit('Cron expression', s.cron, cron => schedule({ cron }))}
      ${edit('Time zone', s.zone, zone => schedule({ zone }))}` :
      kind === 'Once' ? edit('Run at · ISO 8601', s.at, at => schedule({ at })) : html`
        ${edit('Repeat every (seconds)', s.intervalSeconds, intervalSeconds => schedule({ intervalSeconds }), null, 'number')}
        ${edit('Start · ISO 8601', s.start, start => schedule({ start }))}`}
    <div className="sc-grid">
      ${edit('Missed runs', job.missed ?? 'skip', missed => change({ missed }), ['skip','latest'])}
      ${edit('Timeout (seconds)', job.timeoutSeconds, timeoutSeconds => change({ timeoutSeconds }), null, 'number')}
    </div>
    <label><input type="checkbox" checked=${job.enabled} onChange=${e => change({ enabled: e.target.checked })} /> Enabled</label>`;

  const active = React.useRef();
  React.useEffect(() => () => active.current?.abort(), [text, machine]);
  const review = async () => {
    active.current?.abort();
    const controller = active.current = new AbortController();
    try {
      checked({ loading: true });
      const result = await request(ctx, machine, 'preview', { installation, text }, controller.signal);
      if (!controller.signal.aborted) checked(result);
    } catch (e) { if (!controller.signal.aborted) checked({ error: e.message }); }
  };
  const old = base.split('\n'), lines = text.split('\n');
  return html`<div className="sc-editor">
    <div className="sc-row"><h3>${id ? 'Edit job' : 'New job'}</h3>
      <${SegmentedControl} label="Editor" value=${mode} onChange=${setMode}
        options=${['Form','JSON'].map(value => ({ value, label: value }))} />
    </div>
    ${mode === 'JSON' || error ? html`<textarea className="plug-input sc-code" aria-label="Definition JSON"
      spellCheck=${false} rows="19" value=${text} onChange=${e => write(e.target.value)} />` : form()}
    ${(error || check?.error) && html`<div role="alert">${error || check.error}</div>`}
    ${check?.next && html`<section>
      <h4>Next runs · target / here</h4>
      ${check.next.length ? check.next.map(t => html`<div key=${t}>${t} · ${new Date(t).toLocaleString()}</div>`) : 'No future occurrences'}
      <p>${check.resolved}</p><h4>Changes</h4>
      <pre>${old.filter(l => l && !lines.includes(l)).map(l => '− ' + l + '\n')}${lines.filter(l => !old.includes(l)).map(l => '+ ' + l + '\n')}</pre>
    </section>`}
    <div className="sc-row sc-save">
      <${Button} disabled=${busy} onClick=${close}>Discard<//>
      ${check?.next ? html`<${Button} variant="primary" disabled=${busy} onClick=${() => submit('apply', { text, revision })}>Save job<//>` :
        html`<${Button} variant="primary" disabled=${!!error || busy} pending=${check?.loading} onClick=${review}>Review changes<//>`}
    </div>
  </div>`;
}
