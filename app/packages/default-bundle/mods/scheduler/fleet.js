import { forms } from './generated/bundled-ui.js';
import { request, scheduleText } from './client.js';

function Machine({ ctx, name, connected, open, query, tick }) {
  const { React, html } = ctx;
  const { Button } = forms(React);
  const [data, setData] = React.useState({});
  React.useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    request(ctx, name, 'list', {}, controller.signal).then(
      result => setData({ ...result, time:new Date().toLocaleTimeString() }),
      error => { if (!controller.signal.aborted) setData(old => ({ ...old, error:error.message })); });
    return () => controller.abort();
  }, [name,connected,tick]);
  const title = name || 'This computer';
  const jobs = (data.jobs || []).filter(j => [title,j.id,j.job?.name,j.last,j.error].join(' ').toLowerCase().includes(query));
  if (query && !jobs.length && !title.toLowerCase().includes(query)) return null;
  return html`<section>
    <div className="sc-block">
      <div className="sc-row"><h3>${title}</h3><span className="sc-muted">${data.time}</span>
        <${Button} onClick=${() => open(name,'')}>Manage<//></div>
      <div className="sc-muted">${!connected ? 'Disconnected · stale' : data.error || data.state || 'Checking…'}</div>
    </div>
    ${jobs.map(j => html`<${Button} key=${j.id} className="sc-job" variant="ghost" onClick=${() => open(name,j.id)}>
      <span className="sc-row"><b>${j.job?.name || j.id}</b>
        <span data-state=${j.last}>${j.error ? 'Invalid' : !j.job?.enabled ? 'Paused' : j.last || 'Ready'}</span></span>
      <small>${scheduleText(j.job?.schedule)} · ${j.next ? new Date(j.next).toLocaleString() : 'No next run'}</small>
    <//>`)}
  </section>`;
}

export function Fleet({ ctx, machines, open, tick }) {
  const { React, html } = ctx;
  const { Field } = forms(React);
  const [query, search] = React.useState('');
  return html`<div className="sc-scroll">
    <div className="sc-block"><${Field} aria-label="Search all Machines" placeholder="Find a Machine, job or outcome"
      value=${query} onChange=${e => search(e.target.value)} /></div>
    ${[{name:'', connected:true}, ...machines].map(m => html`<${Machine} key=${m.name} ctx=${ctx} name=${m.name}
      connected=${m.connected} query=${query.toLowerCase()} open=${open} tick=${tick} />`)}
  </div>`;
}
