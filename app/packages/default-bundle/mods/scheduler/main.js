import { forms, panelControls, createPanelWindow } from './generated/bundled-ui.js';
import { Dialog } from './dialog.js';
import { Editor } from './editor.js';
import { Fleet } from './fleet.js';
import { request, defaultJob, scheduleText, actionText, sessionLabel, runReason } from './client.js';
import { nextLabel } from './schedule.js';
import { style } from './style.js';

const date = value => value ? new Date(value).toLocaleString() : '—';
function duration(run) {
  const ms = Date.parse(run.end)-Date.parse(run.start);
  return ms < 1000 ? ms + ' ms' : (ms/1000).toFixed(1) + ' s';
}
const drafts = new WeakMap();

function size(bytes) {
  if (bytes < 1024) return bytes + ' B';
  return bytes < 1048576 ? (bytes/1024).toFixed(1)+' KiB' : (bytes/1048576).toFixed(1)+' MiB';
}

function LogRetention({ ctx, info, button, blocked }) {
  const { React, html } = ctx;
  const { Field, Select, Button } = forms(React);
  const [draft, edit] = React.useState(null);
  const [job, select] = React.useState('');
  const { policy, usage, revision } = info;
  const values = draft?.values || policy;
  const fields = [['outputDays','Output days',36500],['historyDays','History days',36500],['maxMiB','Limit (MiB)',1048576]];
  const next = Object.fromEntries(fields.map(([key]) => [key,Number(values[key])]));
  const valid = fields.every(([key,,max]) => Number.isInteger(next[key]) && next[key]>=1 && next[key]<=max);
  const changed = fields.some(([key]) => next[key]!==policy[key]);
  const issue = draft && draft.revision!==revision && changed ? 'Settings changed elsewhere. Reset to load the latest limits.' :
    !valid ? 'Enter whole numbers from 1 to 36500 days and up to 1048576 MiB.' :
    next.historyDays < next.outputDays ? 'Keep history at least as long as output.' : '';
  React.useEffect(() => { if (!changed) edit(null); }, [revision,changed]);
  const target = job ? 'job '+JSON.stringify(job) : 'all idle jobs';
  const scope = Object.hasOwn(usage,job) ? usage[job] : null;
  return html`<section className="sc-stack sc-retention">
    <div className="sc-row"><h3>Log retention</h3><span className="sc-muted">${size(usage[''].bytes)} of ${policy.maxMiB} MiB</span></div>
    <p>Limits apply to this machine. The oldest finished output is removed first. Active jobs keep their logs until they finish.</p>
    <div className="sc-grid">${fields.map(([key,label,max]) => html`<label key=${key} className="sc-field">${label}
      <${Field} type="number" min="1" max=${max} aria-label=${label} disabled=${blocked} value=${values[key]}
        onChange=${e => edit({revision:draft?.revision || revision,values:{...values,[key]:e.target.value}})} />
    </label>`)} </div>
    ${issue && html`<p role="alert">${issue}</p>`}
    <div className="sc-row">
      ${button('Save limits','retention',{revision,text:JSON.stringify(next)},
        'Keep output for '+next.outputDays+' days up to '+next.maxMiB+' MiB and history for '+next.historyDays+' days. The worker permanently removes older data when it applies these limits.', !changed || !!issue)}
      ${draft && html`<${Button} disabled=${blocked} onClick=${() => edit(null)}>Reset<//>`}
    </div>
    <label className="sc-field">Cleanup scope
      <${Select} aria-label="Log scope" value=${job} disabled=${blocked} onChange=${e => select(e.target.value)}>
        <option value="">All jobs on this machine</option>
        ${!scope && html`<option value=${job} disabled>No history for ${job}<//>`}
        ${Object.keys(usage).filter(Boolean).sort().map(name => html`<option key=${name} value=${name}>${name}<//>`)}
      <//>
    </label>
    ${scope && html`<div className="sc-row">
      <span className="sc-muted">${scope.clearableRuns} of ${scope.finished} finished runs, ${size(scope.clearable)} clearable</span>
      ${button('Clear output','clear-output',{id:job,revision:scope.revision},
        'Permanently clear '+size(scope.clearable)+' of output and replies for '+target+'? Run history and job definitions will stay.', !scope.clearable)}
      ${button('Clear history','clear-history',{id:job,revision:scope.historyRevision},
        'Permanently delete '+scope.clearableRuns+' finished run records and their output and replies for '+target+'? Job definitions will stay. This cannot be undone.', !scope.clearableRuns)}
    </div>`}
    ${info.error && html`<p role="alert">Cleanup failed. ${info.error}</p>`}
  </section>`;
}

function Logs({ ctx, machine, installation, run, place, reopen, busy }) {
  const { React, html } = ctx;
  const { Button, Field } = forms(React);
  const [page, setPage] = React.useState({});
  const [filter, search] = React.useState('');
  const [offset, seek] = React.useState(0);
  const [show, open] = React.useState(false);
  const address = machine ? machine + '/' + run.terminal : run.terminal;
  const world = ctx.api.useWorld();
  const core = machine ? world.machines.find(m => m.name === machine)?.raw?.id : world.coreId;
  const terminal = world.connected && core === run.core && world.terminals.find(t => t.state === "live" && t.address === address && t.labels?.['scheduler.run'] === run.id &&
    t.labels?.['scheduler.installation'] === installation);
  const doc = world.docs.find(d => d.machine === (machine || null));
  const pane = terminal && ctx.api.locatePane(address);
  const unplaced = terminal && !terminal.labels['herdr.space'] && !terminal.labels['herdr.tab'] &&
    doc && !doc.error && !pane;
  function openTerminal() {
    const target = ctx.api.locatePane(address);
    if (target) return ctx.api.focusPane(target.spaceKey, target.tabId, target.paneId);
    open(true);
  }
  React.useEffect(() => {
    if (!terminal || pane) open(false);
  }, [!!terminal, !!pane]);
  React.useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function read() {
      try {
        const result = await request(ctx, machine, 'logs', { installation, id:run.id, offset }, controller.signal);
        setPage(result);
        if (!run.end && !controller.signal.aborted) timer = setTimeout(read, 2000);
      } catch (e) { if (!controller.signal.aborted) setPage({ error:e.message }); }
    }
    read();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [machine, installation, run.id, run.end, run.logBytes, offset]);
  return html`<section className="sc-child sc-run-details" aria-label=${'Run for '+run.job}>
    <div className="sc-muted">${run.trigger} · ${run.desktop && 'Desktop · '}${run.mode && (['interactive','batch','continuing'].includes(run.mode) ? sessionLabel(run.mode) : run.mode) + " · "}due ${date(run.due)}<br />${date(run.start)} → ${date(run.end)}
      ${run.end && run.start && ' · ' + duration(run)}
      ${run.code != null && ' · exit ' + run.code}</div>
    ${run.reason && html`<p>${runReason(run.reason)}</p>`}
    <details><summary>Run details</summary>
      <pre>${['Run  '+run.id,'Revision  '+run.revision,run.promptDigest && 'Prompt  '+run.promptDigest,
        run.sessionId && 'Session  '+run.harness+' '+run.sessionId,run.directory && 'Folder  '+run.directory,
        run.terminal && 'Terminal  '+address,run.requestId && 'Request  '+run.requestId].filter(Boolean).join('\n')}</pre>
    </details>
    ${run.end && run.sessionId && !terminal && html`<${Button} disabled=${busy} onClick=${reopen}>Resume conversation<//>`}
    ${terminal && html`<div className="sc-row">
      <${Button} onClick=${openTerminal}>Open in terminal<//>
      ${unplaced && html`<${Button} disabled=${busy} onClick=${place}>Add to Scheduler Space<//>`}
    </div>`}
    ${show && terminal && !pane && html`<div className="sc-terminal">
      <${Button} onClick=${() => open(false)}>Back to run<//>
      <div style=${{flex:1, position:'relative'}}><${ctx.api.TerminalPreview} address=${address} /></div></div>`}
    ${page.error && html`<div role="alert">${page.error}</div>`}
    ${page.result && html`<h4>Final reply</h4><pre>${page.result}</pre>`}
    <div className="sc-row">
      <${Field} placeholder="Find in page" aria-label="Find in page" value=${filter} onChange=${e => search(e.target.value)} />
      <${Button} disabled=${!offset} onClick=${() => seek(Math.max(0,offset-32768))}>Previous<//>
      <${Button} disabled=${!page.more} onClick=${() => seek(offset+32768)}>Next<//>
    </div>
    <pre>${page.expired ? 'Output expired' : page.text?.split('\n').filter(l => l.toLowerCase().includes(filter.toLowerCase())).join('\n') || 'No output'}</pre>
    ${run.truncated && 'Output truncated'}
  </section>`;
}

const panelWindow = createPanelWindow({ title:'Scheduler', width:680, height:820 });
function Panel({ ctx, dock, activeMachine }) {
  const { React, html } = ctx;
  const { PanelButton, PanelToolbar } = panelControls(React);
  const { Button, Field, Select, SettingsRow } = forms(React);
  const world = ctx.api.useWorld();
  // A null pin follows the active Space. The empty string pins this computer.
  const pin = ctx.getSetting('pinnedMachine', null);
  const following = typeof pin !== 'string';
  const target = following ? activeMachine : pin;
  const [machine, select] = React.useState(target ?? '');
  const fleet = machine === "@all";
  const [snapshot, setSnapshot] = React.useState({});
  const [tick, refresh] = React.useReducer(n => n+1, 0);
  const [selected, choose] = React.useState('');
  const [pending, setPending] = React.useState(null);
  const [view, setView] = React.useState('Jobs');
  const listRef = React.useRef(null);
  const listScroll = React.useRef(0);
  const [filter, search] = React.useState('');
  const [state, status] = React.useState('');
  const [message, report] = React.useState('');
  const { child,hidden,movePanel } = panelWindow.useWindow(ctx,dock,report);
  const [saved] = React.useState(() => {
    if (!drafts.has(ctx)) drafts.set(ctx,new Map());
    return drafts.get(ctx);
  });
  const [draft, setDraft] = React.useState(null);
  const [discard, setDiscard] = React.useState(null);
  const [busy, working] = React.useState(false);
  const [confirm, ask] = React.useState(null);
  const [current, inspect] = React.useState('');
  const [startup, setStartup] = React.useState('boot');
  const service = view === 'Service';
  const [limit, more] = React.useState(30);
  const [historyJob, filterHistory] = React.useState('');
  const historyView = view === 'History';
  const runJob = historyView ? historyJob : '';
  const connected = !machine || world.machines.some(m => m.name === machine && m.connected);
  const data = snapshot[machine] || {};
  const { installation, jobs = [], runs = [] } = data;
  const loadingRuns = data.runJob !== runJob && !data.error && connected;
  const page = data.runJob === runJob ? runs.slice(0,limit) : [];
  const historyJobs = historyView ? [...new Set([
    ...jobs.map(j => j.id), ...Object.keys(data.retention?.usage || {}), ...runs.map(r => r.job), historyJob,
  ].filter(Boolean))].sort((a,b) => a.localeCompare(b)) : [];
  const windowsInstall = !installation && data.platform?.split('/')[0] === 'windows';
  const signIn = startup === 'signin';
  const startupHint = signIn
    ? 'Runs only while this account is signed in to Windows. No administrator prompt. Device policy may restrict scheduled tasks.'
    : 'Starts at boot without network credentials. Retries at your sign-in and every 3 minutes for up to 20 minutes. Requires administrator rights.' + (machine ? ' Remote installs cannot request approval.' : '');
  React.useEffect(() => setStartup('boot'), [machine, installation]);
  const enabledCount = jobs.filter(j => !j.error && j.job?.enabled).length;
  const job = jobs.find(j => j.id === selected);
  const stale = !connected || !!data.error;
  const blocked = busy || stale || !data.state;
  const build = stale ? 'unknown' : data.buildStatus;
  const parked = [...saved.values()].filter(d => d.machine === machine);
  const draftFor = id => parked.find(d => d.id === id && d.installation === installation);
  const edit = value => {
    report('');
    if (value.text !== value.original) saved.set(value.key,value);
    else saved.delete(value.key);
    setDraft(value);
  };
  React.useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listScroll.current;
  }, [view, machine, draft, child]);
  const navigate = (id, target='Jobs') => {
    // Navigation can unmount the list before the browser delivers its scroll event.
    if (listRef.current) listScroll.current = listRef.current.scrollTop;
    filterHistory(''); more(30);
    setDraft(null); setDiscard(null); choose(id); setView(target); inspect(''); report(''); ask(null);
  };
  React.useEffect(() => {
    if (hidden || fleet || !connected || busy) return;
    const controller = new AbortController();
    let timer;
    // Hide a previous Update action while verifying a fresh Service view.
    if (service) setSnapshot(all => all[machine]?.buildStatus
      ? { ...all, [machine]:{ ...all[machine],buildStatus:undefined } } : all);
    let checked = 0;
    async function load() {
      try {
        // Check on opening Service, explicit refresh and after service changes.
        // Ordinary status polls reuse the result for up to one minute.
        const checkBuild = service && Date.now()-checked >= 60000;
        const result = await request(ctx, machine, 'status', { id:runJob, limit:limit+1, checkBuild }, controller.signal);
        if (controller.signal.aborted) return;
        if (checkBuild) checked = Date.now();
        setSnapshot(all => {
          const previous = all[machine];
          const buildStatus = service && !checkBuild && previous?.installation === result.installation
            ? previous.buildStatus : result.buildStatus;
          return { ...all,[machine]:{ ...result,runJob,buildStatus,time:Date.now() } };
        });
      } catch (e) {
        if (!controller.signal.aborted) setSnapshot(all => ({ ...all, [machine]:{ ...all[machine], error:e.message } }));
      }
      if (!controller.signal.aborted) timer = setTimeout(load, machine ? 8000 : 3000);
    }
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [machine, connected, hidden, busy, tick, limit, runJob, service]);
  React.useEffect(() => {
    if (pending && runs.some(r => r.requestId === pending.requestId)) setPending(null);
  }, [pending, runs]);
  async function submit(command, params = {}) {
    if (blocked) return;
    working(true); report(''); ask(null);
    try {
      if (command === 'apply') await request(ctx,machine,'preview',{ installation,text:params.text });
      const result = await request(ctx, machine, command, { installation, ...params });
      if (command === 'apply') { saved.delete(draft.key); navigate(result.id); }
      if (command === 'remove' || command === 'uninstall') navigate('');
      if (command === 'run') setPending(null);
      refresh();
    } catch (e) {
      report(e.message);
      if (command === 'run' && !e.rejected) setPending({ ...params, installation, machine });
    }
    finally { working(false); }
  }
  function openHistory(id) {
    navigate(selected, 'History');
    filterHistory(id);
  }
  function resume(value) {
    navigate(value.id || '');
    setDraft(value);
  }
  function begin(item) {
    const existing = item && draftFor(item.id);
    if (existing) return resume(existing);
    const original = item?.text || JSON.stringify(defaultJob(data.home),null,2);
    resume({ key:crypto.randomUUID(),machine,installation,original,text:original,
      id:item?.id,revision:item?.revision || '-',mode:'Form',cache:{} });
  }
  function draftName(value) {
    try {
      const job = JSON.parse(value.text);
      const name = job?.id;
      if (typeof name === 'string' && name.trim()) return name;
    } catch {}
    return value.id || 'Untitled job';
  }
  const switchMachine = (name, id='') => {
    select(name);
    navigate(id, id ? 'Jobs' : view);
    listScroll.current = 0;
  };
  // Let a mutation finish on its original worker before following the latest Space.
  // A temporarily missing Space during reconnect does not mean local.
  React.useLayoutEffect(() => {
    if (!busy && target != null && target !== machine) switchMachine(target);
  }, [target, machine, busy]);
  async function change(name, id='') {
    try {
      await ctx.setSetting('pinnedMachine', name);
      if (id) switchMachine(name, id);
    } catch { /* The host reports failed settings writes and keeps the prior target. */ }
  }
  const button = (label, command, params = {}, warning, disabled = false) => html`
    <${Button} disabled=${blocked || disabled} variant=${historyView && command === 'cancel' ? 'small danger' : undefined}
      onClick=${() => warning ? ask({ machine,label, command, params:{ installation, ...params }, warning }) : submit(command,params)}>${label}<//>`;
  const matching = jobs.filter(j => (!state || state === (j.error ? 'invalid' : j.job?.enabled ? 'enabled' : 'paused')) &&
    j.id.toLowerCase().includes(filter.toLowerCase()));
  // Follow saved changes while the form is untouched. Never replace edits.
  React.useEffect(() => {
    if (stale || busy || !draft?.id || draft.text !== draft.original ||
        draft.installation !== installation || draft.machine !== machine ||
        !job?.text || job.error || job.revision === draft.revision) return;
    setDraft(previous => previous === draft ? {
      ...draft, original:job.text, text:job.text, revision:job.revision, cache:{},
    } : previous);
  }, [draft,job,installation,machine,stale,busy]);
  const changed = draft && (installation !== draft.installation || (draft.id && job?.revision !== draft.revision));
  React.useEffect(() => { ask(null); }, [machine,installation,hidden,view,stale]);
  React.useEffect(() => {
    if (confirm?.label === 'Update' && build !== (confirm.command === 'update-guide' ? 'guide' : 'different')) ask(null);
  },[build,confirm]);
  function jobRow(item) {
    const { id, revision, job:definition, last, error } = item;
    const expanded = selected === id;
    const enabled = !!definition?.enabled;
    const editLabel = draftFor(id) ? 'Resume edit' : 'Edit';
    const activeId = item.activeRun || runs.find(r => r.job === id && !r.end)?.id;
    const active = activeId || last === 'running' || last === 'queued';
    const outcome = active ? (last === 'queued' ? 'queued' : 'running') : last;
    return html`<section className="sc-item" key=${id} role="group" aria-label=${id}>
      <div className="sc-item-head">
        <${Button} variant="ghost" className="sc-title" aria-expanded=${expanded}
          onClick=${() => choose(expanded ? '' : id)}>${id}<//>
        <${SettingsRow} className="sc-toggle">
          ${error ? 'Invalid' : enabled ? 'Enabled' : 'Paused'}
          <input type="checkbox" role="switch" aria-label=${'Enable '+id} checked=${enabled}
            disabled=${stale || !!error} aria-disabled=${blocked || !!error} onChange=${e => submit(e.target.checked ? 'resume' : 'pause',{id,revision})} />
        <//>
      </div>
      ${error ? html`<div role="alert">${error}</div>` : html`<div className="sc-muted">
        <span>${scheduleText(definition.schedule)}</span>
        ${enabled && html`<span className="sc-next">${item.next ? 'Next '+nextLabel(item.next) : 'No upcoming run'}</span>`}
      </div>`}
      <div className="sc-row sc-job-actions">
        <span className=${outcome ? 'sc-status' : 'sc-muted'} data-state=${outcome}>${active ? outcome : last ? 'Last run '+last : 'No runs'}</span>
        <${Button} variant="ghost" aria-label=${'History for '+id} onClick=${() => openHistory(id)}>History<//>
        ${activeId ? button('Cancel run','cancel',{id:activeId},'Interrupt the active run of '+id+'?',data.state !== 'running') :
          html`<${Button} variant="ghost" aria-label=${'Run now for '+id}
            disabled=${blocked || !!error || active || data.state !== 'running' || pending?.machine === machine}
            onClick=${() => submit('run',{id, revision, requestId:crypto.randomUUID()})}>Run now<//>`}
        <${Button} variant="ghost" aria-label=${editLabel+' '+id} disabled=${blocked} onClick=${() => begin(item)}>${editLabel}<//>
      </div>
      ${expanded && html`<div className="sc-child sc-job-details">
        ${definition && html`<h4>Action${definition.action.type !== 'harness' && (definition.action.mode === 'desktop' ? ' \u00b7 Desktop' : ' \u00b7 Background')}</h4>
          <pre className="sc-command">${actionText(definition.action,data.harnessCapabilities)}</pre>
          <p className="sc-muted">${definition.cwd}</p>`}
        <details><summary>Definition</summary><pre>${item.text}</pre></details>
        <div className="sc-row">${button('Remove','remove',{id,revision},'Remove '+id+'? Active runs continue. History is retained.')}</div>
      </div>`}
    </section>`;
  }
  const panel = html`<div data-scheduler="" data-plug-backdrop="" data-floating=${!!child}>
    <style>${style}</style>
    <${PanelToolbar}>
      ${!child && html`<strong>Scheduler</strong>`}
      <div className="sc-summary">
        ${!fleet && html`<span className="sc-muted" title=${data.time ? 'Checked ' + date(data.time) : ''}>
          <span className="sc-status" data-state=${stale ? 'unknown' : data.state}>${stale ? 'Offline · stale' : data.state || 'Connecting…'}</span>
          ${stale && data.time ? date(data.time) : ' · ' + enabledCount + (enabledCount === 1 ? ' job' : ' jobs')}
        </span>`}
      </div>
      <${PanelButton} action="refresh" onClick=${() => refresh()} disabled=${busy} />
      ${dock?.setDetached && html`<${PanelButton} action=${child ? 'dock' : 'detach'} aria-label=${child ? 'Dock' : 'Detach'} onClick=${movePanel} />`}
      ${!child && dock && html`<${PanelButton} action="close" aria-label="Close tool" onClick=${dock.close} />`}
    <//>
    <header>
      <div className="sc-row">
        <${Select} aria-label="Machine" disabled=${busy} value=${machine} onChange=${e => change(e.target.value)}>
          <option value="">This computer</option>
          <option value="@all">All Machines</option>
          ${[...new Set([...world.machines.map(m => m.name),...Object.keys(snapshot),machine].filter(name => name && name !== '@all'))].map(name =>
            html`<option key=${name} value=${name}>${name}</option>`)}
        <//>
        <${SettingsRow} className="sc-toggle" title="Follow the active Space’s machine. Choosing a machine turns this off.">
          Follow machine
          <input type="checkbox" role="switch" aria-label="Follow machine" checked=${following} disabled=${busy}
            onChange=${e => change(e.currentTarget.checked ? null : machine)} />
        <//>
      </div>
      ${!fleet && !draft && data.state !== 'absent' && html`<div className="sc-row sc-nav">
        <${Button} variant="ghost" aria-pressed=${view === 'Jobs'} onClick=${() => navigate(selected)}>Jobs<//>
        <${Button} variant="ghost" aria-pressed=${historyView} onClick=${() => openHistory('')}>History<//>
        <${Button} variant="ghost" onClick=${() => navigate(selected, 'Service')} aria-pressed=${service}>Service<//>
        <${Button} variant="primary" disabled=${blocked || !installation} onClick=${() => begin()}>New job<//>
      </div>`}
    </header>
    ${pending?.machine === machine && !busy && pending.installation === installation && html`<div className="sc-block">
      <p>Check history for ${pending.id} before launching again.</p>
      <div className="sc-row"><${Button} disabled=${blocked} onClick=${() => submit('run',pending)}>Retry same request<//>
      <${Button} onClick=${() => setPending(null)}>Dismiss<//></div></div>`}
    ${((!draft && message) || data.error) && html`<div role="alert">${message || data.error}</div>`}
    ${confirm && !hidden && confirm.machine === machine && confirm.params.installation === installation && html`
      <${Dialog} ctx=${ctx} title=${confirm.label + (['install','uninstall','stop'].includes(confirm.command) ? ' scheduler?' : '?')}
        cancel=${() => ask(null)} action=${html`<${Button} variant="primary" disabled=${blocked}
          onClick=${() => submit(confirm.command,confirm.params)}>Confirm ${confirm.label}<//>`}>
        <b>${machine || 'This computer'} · ${data.account}</b>
        <p>${confirm.warning}</p>
      <//>`}
    ${discard && !hidden && html`<${Dialog} ctx=${ctx} title="Discard draft?" cancel=${() => setDiscard(null)}
      action=${html`<${Button} variant="primary" onClick=${() => {
        saved.delete(discard.key); setDiscard(null);
        if (draft) navigate(job?.id || '');
      }}>Discard draft<//>`}>
      <p>Discard unsaved changes to ${draftName(discard)}? This cannot be undone.</p>
    <//>`}
    ${fleet ? (!hidden && html`<${Fleet} ctx=${ctx} machines=${world.machines} tick=${tick} open=${change} />`) :
      draft ? html`
        ${changed && html`<div role="alert">The job or installation changed. Copy your JSON before discarding this draft and reopening the job.</div>`}
        <${Editor} key=${draft.key+draft.revision} ctx=${ctx} machine=${machine} home=${data.home} draft=${draft} update=${edit} busy=${blocked || !!changed}
          message=${message} jobs=${jobs} namedJobs=${data.namedJobs} desktop=${data.desktop} trackedDesktop=${data.trackedDesktop} conversations=${data.conversations} sessionOptions=${data.sessionOptions} hidden=${hidden} saving=${busy} harnesses=${data.harnesses} programs=${data.harnessCapabilities}
          leave=${() => navigate(job?.id || '')} submit=${submit} close=${() => setDiscard(draft)} />` :
      service || data.state === 'absent' ? html`<div className="sc-scroll">
      <section className="sc-service sc-stack">
        <div className="sc-row"><h3>Scheduler service</h3>
          ${!installation ? button('Install','install',windowsInstall ? { startupMode:startup } : {},
            windowsInstall ? 'Install at ' + data.root + ' for ' + data.account + '? ' +
              (signIn ? 'Start at sign-in. If already signed in, start now.' : 'Start now and at boot. Retry when this account signs in. Administrator rights required.') :
              'Install and start scheduling at ' + data.root + '?') :
            build === 'guide' ? button('Update','update-guide',{},'Refresh the managed section of AGENTS.md at ' + data.root + '? Notes outside that section stay in place. The worker will not restart.') :
            build === 'different' ? button('Update','install',{},'Replace the worker, refresh the managed section of AGENTS.md and restart scheduling at ' + data.root + '?') :
            html`<span role="status" className="sc-build" data-build=${build}>${build === 'current' ? 'Up to date' :
              build === 'unknown' ? 'Version unavailable' : 'Checking version…'}</span>`}
          ${installation && (data.state === 'running' ? button('Stop','stop',{},'Stop scheduling new work?') : button('Start','start'))}
        </div>
        ${build === 'guide' && html`<p>AGENTS.md needs an update. The worker is current.</p>`}
        ${windowsInstall && html`<label className="sc-row">Startup
          <${Select} aria-label="Startup" value=${startup} disabled=${blocked} onChange=${e => setStartup(e.target.value)}>
            <option value="boot">At boot</option>
            <option value="signin">At sign-in</option>
          <//>
        </label>`}
        <p>${windowsInstall ? startupHint : 'Background jobs run even when Plug is closed. Desktop launches require this account to be signed in.'}</p>
        <dl>
          <dt>Account</dt><dd>${data.account}</dd>
          <dt>Platform</dt><dd>${data.platform}${data.version && ' · Protocol '+data.version}</dd>
          <dt>Folder</dt><dd>${data.root}</dd>
          ${!windowsInstall && html`<dt>Startup</dt><dd>${data.startup}</dd>`}
        </dl>
        ${installation && (data.retention ? html`<${LogRetention} key=${JSON.stringify([machine,installation])} ctx=${ctx}
          info=${data.retention} button=${button} blocked=${blocked} />` :
          html`<p>Update and start Scheduler to manage log retention.</p>`)}
        ${installation && html`<div className="sc-row sc-remove">
          <p>Uninstalling keeps job definitions and history.</p>
          ${button('Uninstall','uninstall',{},'Remove the worker and stop scheduling? Job definitions and history will stay on this machine.')}
        </div>`}
      </section></div>` : !jobs.length && !parked.length && !historyView ? html`<div className="sc-empty">
        <h3>${data.state ? 'Create a job' : 'Connecting…'}</h3>
        <p>Schedule a command, a script or an AI session.</p>
      </div>` : !historyView ? html`<nav aria-label="Scheduled jobs" ref=${listRef} onScroll=${e => { listScroll.current=e.currentTarget.scrollTop; }}>
        ${!!parked.length && html`<div className="sc-block">
          <h4>Drafts · this session only</h4>
          ${parked.map(d => html`<div key=${d.key} className="sc-draft">
            <b>${draftName(d)}</b>
            <div className="sc-row">
              <span className="sc-muted">${d.id ? 'Edit' : 'New job'}</span>
              <${Button} onClick=${() => resume(d)}>Resume draft<//>
              <${Button} variant="ghost" onClick=${() => setDiscard(d)}>Discard<//>
            </div>
          </div>`)}
        </div>`}
        <div className="sc-block sc-filters">
          <${Field} placeholder="Find jobs" aria-label="Find jobs" value=${filter} onChange=${e => search(e.target.value)} />
          <${Select} aria-label="Job state" value=${state} onChange=${e => status(e.target.value)}>
            <option value="">All states</option><option value="enabled">Enabled</option><option value="paused">Paused</option><option value="invalid">Invalid</option>
          <//>
        </div>
        ${matching.map(jobRow)}
        ${!matching.length && html`<div className="sc-block sc-muted">${jobs.length ? 'No matching jobs' : 'Create a job or add a JSON file to the jobs directory.'}</div>`}
      </nav>` : html`<article>
        <div className="sc-block">
          <h3>Run history</h3>
          <${Select} aria-label="Filter history by job" value=${historyJob}
            onChange=${e => { filterHistory(e.target.value); more(30); inspect(''); }}>
            <option value="">All jobs</option>
            ${historyJobs.map(name => html`<option key=${name} value=${name}>${name}<//>`)}
          <//>
        </div>
          ${page.map(r => html`<div className="sc-run" key=${r.id}>
            <div className="sc-run-head">
              <${Button} className="sc-job" variant="ghost" aria-expanded=${current === r.id && !stale && !hidden}
                onClick=${() => inspect(current === r.id ? '' : r.id)}>
                <b>${r.job}</b>
                <small>${date(r.start || r.due)} · ${r.trigger}</small>
                <span className="sc-status" data-state=${r.state}>${r.state}</span>
              <//>
              ${!r.end && button('Cancel run','cancel',{ id:r.id },'Interrupt this run of ' + r.job + '?')}
            </div>
            ${current === r.id && !stale && !hidden && html`<${Logs} ctx=${ctx} machine=${machine} installation=${installation} run=${r} busy=${busy} reopen=${() => submit("open-conversation",{id:r.id})} place=${() => submit('place',{ id:r.id })} />`}
          </div>`)}
          ${!page.length && html`<div className="sc-block sc-muted">${loadingRuns ? 'Loading history...' : stale ? 'History unavailable.' : 'No runs recorded.'}</div>`}
          ${data.runJob === runJob && runs.length > limit && html`<${Button} onClick=${() => more(limit+30)}>Load more<//>`}
      </article>`}
  </div>`;
  return child ? ctx.createPortal(panel,child.document.body) : panel;
}

export default {
  activate: panelWindow.activate,
  panels: {
    scheduler: {
      slot:'workspace.right', title:'Scheduler', searchIcon:'clock', keepMounted:true, unframed:true,
      restoreOnStartup: panelWindow.restoreOnStartup,
      render(ctx, placement) {
        const activeMachine = placement.spaceKey ? placement.machine ?? '' : undefined;
        return ctx.React.createElement(Panel, { ctx, dock:placement.dock, activeMachine });
      },
    },
  },
};
