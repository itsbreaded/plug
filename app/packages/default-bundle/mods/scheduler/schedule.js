import { forms } from './generated/bundled-ui.js';
import { days, preset } from './client.js';

const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = ['UTC', ...Intl.supportedValuesOf('timeZone')];
function localDate(value) {
  const d = new Date(value);
  return isNaN(d) ? '' : new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,19);
}

export function Schedule({ ctx, job, change, edit, toggle }) {
  const { html, React } = ctx;
  const { Field } = forms(React);
  const s = job.schedule;
  const parsed = preset(s);
  const [kind, choose] = React.useState(parsed.kind);
  const patch = data => change({ schedule:{ ...s,...data } });
  const cron = (kind, time = parsed.time || '09:00', day = parsed.kind === 'Weekly' ? parsed.day : '1') => {
    const [hour, minute] = time.split(':');
    return time ? [Number(minute),Number(hour),'*','*',kind === 'Daily' ? '*' : kind === 'Weekly' ? day : '1-5'].join(' ') : '';
  };
  function select(value) {
    choose(value);
    const at = s.at || s.start || new Date(Math.ceil(Date.now()/60000)*60000 + 3600000).toISOString();
    change({ schedule:value === 'Once' ? { at } : value === 'Interval' ? { start:at, intervalSeconds:3600 } :
      { cron:value === 'Custom' && s.cron ? s.cron : cron(value === 'Custom' ? 'Weekdays' : value), zone:s.zone || local } });
  }
  const point = kind === 'Once' ? 'at' : 'start';
  return html`<div className="sc-stack">
    <div className="sc-grid">
      ${edit('Frequency', kind, select, ['Weekdays','Daily','Weekly','Once','Interval','Custom'])}
      ${kind === 'Weekly' && edit('Day',days[parsed.day],v => patch({ cron:cron(kind,parsed.time,String(days.indexOf(v))) }),days)}
      ${kind === 'Custom' ? edit('Cron expression',s.cron,cron => patch({ cron })) :
        kind === 'Interval' ? edit('Repeat every (seconds)',s.intervalSeconds,intervalSeconds => patch({ intervalSeconds }),null,'number') :
        kind !== 'Once' && edit('Time',parsed.time,v => patch({ cron:cron(kind,v) }),null,'time')}
    </div>
    ${['Once','Interval'].includes(kind) ? html`<label className="sc-field">
      ${kind === 'Once' ? 'Run at' : 'Start'} · ${local}
      <${Field} type="datetime-local" step="1" value=${localDate(s[point])}
        onChange=${e => patch({ [point]:e.target.value ? new Date(e.target.value).toISOString() : '' })} />
    </label>` : html`<label className="sc-field">Time zone
      <${Field} list="sc-zones" value=${s.zone || ''} onChange=${e => patch({ zone:e.target.value })} />
      <datalist id="sc-zones">${zones.map(zone => html`<option key=${zone} value=${zone} />`)}</datalist>
    </label>`}
    ${toggle('Enable this job',job.enabled,enabled => change({ enabled }))}
    <details><summary>Run options · ${job.missed === 'latest' ? 'Catch up once' : 'Skip missed runs'} · ${(job.timeoutSeconds ?? 1800)/60} min</summary>
      ${toggle('Catch up once after downtime',job.missed === 'latest',v => change({ missed:v ? 'latest' : 'skip' }))}
      ${edit('Timeout (seconds)',job.timeoutSeconds ?? 1800,timeoutSeconds => change({ timeoutSeconds }),null,'number')}
    </details>
  </div>`;
}
