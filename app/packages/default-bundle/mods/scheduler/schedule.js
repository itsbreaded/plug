import { forms } from './generated/bundled-ui.js';
import { days, preset, request } from './client.js';

const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = ['UTC', ...Intl.supportedValuesOf('timeZone')];
function localDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(value)) return value;
  const d = new Date(value);
  return isNaN(d) ? '' : new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,19);
}

// Keep a nonexistent local time visible for correction. Date otherwise
// silently rolls a spring-forward gap into the following hour.
function onceValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(+date) || localDate(date).slice(0,value.length) !== value) return value;
  return date.toISOString();
}

export function useOnceIssue(React, schedule) {
  const at = schedule?.dates?.[0] ?? schedule?.at;
  const instant = typeof at === 'string' ? Date.parse(at) : NaN;
  const [tick, refresh] = React.useReducer(n => n+1,0);
  React.useEffect(() => {
    if (!Number.isFinite(instant) || instant <= Date.now()) return;
    const timer = setTimeout(refresh, Math.min(instant-Date.now()+1, 2147483647));
    return () => clearTimeout(timer);
  },[instant,tick]);
  if (schedule?.dates) {
    if (!schedule.dates.length || schedule.dates.some((v,i) => !Number.isFinite(Date.parse(v)) || !/(Z|[+-]\d\d:\d\d)$/.test(v) || (i && Date.parse(v)<=Date.parse(schedule.dates[i-1]))))
      return 'Choose valid dates and times in increasing order.';
    return instant <= Date.now() ? 'Choose a future first date.' : '';
  }
  if (at === undefined) return '';
  if (!Number.isFinite(instant) || !/(Z|[+-]\d\d:\d\d)$/.test(at))
    return 'Choose a valid date and time for Once. Check for a daylight saving gap.';
  return instant <= Date.now() ? 'Once requires a future run time. Choose a later date and time.' : '';
}

const localTime = new Intl.DateTimeFormat(undefined,{
  month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', second:'2-digit', timeZoneName:'short',
});
const relative = new Intl.RelativeTimeFormat(undefined);
function remaining(ms) {
  if (ms <= 0) return 'Due now';
  if (ms < 60000) return relative.format(Math.ceil(ms/1000),'second');
  if (Math.round(ms/60000) < 60) return relative.format(Math.round(ms/60000),'minute');
  if (Math.round(ms/3600000) < 24) return relative.format(Math.round(ms/3600000),'hour');
  return relative.format(Math.round(ms/86400000),'day');
}

export function nextLabel(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? remaining(time-Date.now()) + ' · ' + localTime.format(time) : 'No upcoming run';
}

export function NextRuns({ ctx, schedule, enabled }) {
  const { React, html } = ctx;
  const [page,set] = React.useState({});
  const [,refresh] = React.useReducer(n => n+1,0);
  const now = Date.now();
  const once = schedule.at != null;
  const interval = !once && schedule.start != null;
  const query = once || interval || schedule.dates ? '' : JSON.stringify(schedule);
  const current = page.query === query && (!page.times?.length || page.times[0] > now);
  React.useEffect(() => {
    if (!query || current) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await request(ctx,'','occurrences',{ text:query },controller.signal);
        if (!controller.signal.aborted) set({ query,times:data.next.map(Date.parse) });
      } catch (e) {
        if (!controller.signal.aborted) set({ query,error:e.message });
      }
    },250);
    return () => { clearTimeout(timer); controller.abort(); };
  },[query,current]);
  let times = current ? page.times : null;
  if (schedule.dates) times = schedule.dates.slice(0,5).map(Date.parse);
  if (once) times = [Date.parse(schedule.at)];
  if (interval) {
    const start = Date.parse(schedule.start);
    const step = schedule.intervalSeconds * 1000;
    const first = start + Math.max(0,Math.floor((now-start)/step)+1)*step;
    times = Number.isInteger(schedule.intervalSeconds) && step > 0 && step <= 31536000000 && Number.isFinite(+new Date(first+4*step))
      ? Array.from({length:5},(_,i) => first+i*step) : [];
  }
  const next = times?.[0];
  React.useEffect(() => {
    if (!Number.isFinite(next)) return;
    const delay = Math.min(Math.max(next-now,1), next-now <= 60000 ? 1000 : 15000);
    const timer = setTimeout(refresh,delay);
    return () => clearTimeout(timer);
  },[next,now]);
  if (!times?.length) return html`<p className="sc-muted">${current && page.error || (times ? 'No upcoming runs. Check the schedule.' : 'Calculating next run…')}</p>`;
  return html`<div className="sc-upcoming">
    <div className="sc-row"><strong>${enabled ? 'Next run' : 'If enabled'}</strong>
      <b>${remaining(next-now)}</b><time>${localTime.format(next)}</time></div>
    ${!once && html`<details><summary>Upcoming runs · your local time</summary>
      ${times.map(time => html`<div className="sc-times" key=${time}>
        <time>${localTime.format(time)}</time><span>${remaining(time-now)}</span>
      </div>`)}
    </details>`}
  </div>`;
}

export function Schedule({ sessionOptions, ctx, job, change, edit, toggle }) {
  const { html, React } = ctx;
  const { Button, Field } = forms(React);
  const s = job.schedule;
  const catchUp = (job.missed ?? 'latest') === 'latest';
  const parsed = preset(s);
  const [kind, choose] = React.useState(parsed.kind);
  const patch = data => change({ schedule:{ ...s,...data } });
  const cron = (kind, time = parsed.time || '09:00', day = parsed.kind === 'Weekly' ? parsed.day : '1') => {
    const [hour, minute] = time.split(':');
    return time ? [Number(minute),Number(hour),'*','*',kind === 'Daily' ? '*' : kind === 'Weekly' ? day : '1-5'].join(' ') : '';
  };
  function select(value) {
    choose(value);
    const at = s.dates?.[0] || s.at || s.start || new Date(Math.ceil(Date.now()/60000)*60000 + 3600000).toISOString();
    change({ schedule:value === 'Specific dates' ? { dates:[at] } : value === 'Once' ? { at } : value === 'Interval' ? { start:at, intervalSeconds:3600 } :
      { cron:value === 'Custom' && s.cron ? s.cron : cron(value === 'Custom' ? 'Weekdays' : value), zone:s.zone || local } });
  }
  const point = kind === 'Once' ? 'at' : 'start';
  return html`<div className="sc-stack">
    <div className="sc-grid">
      ${edit('Frequency', kind, select, ['Weekdays','Daily','Weekly','Once',...(sessionOptions || s.dates ? ['Specific dates'] : []),'Interval','Custom'])}
      ${kind === 'Weekly' && edit('Day',days[parsed.day],v => patch({ cron:cron(kind,parsed.time,String(days.indexOf(v))) }),days)}
      ${kind === 'Custom' ? edit('Cron expression',s.cron,cron => patch({ cron })) :
        kind === 'Interval' ? edit('Repeat every (seconds)',s.intervalSeconds,intervalSeconds => patch({ intervalSeconds }),null,'number') :
        !s.dates && kind !== 'Once' && edit('Time',parsed.time,v => patch({ cron:cron(kind,v) }),null,'time')}
    </div>
    ${s.dates ? html`<div className="sc-stack">
      ${s.dates.map((date,i) => html`<div key=${i} className="sc-row">
        <${Field} type="datetime-local" step="1" aria-label=${'Run date '+(i+1)} value=${localDate(date)}
          onChange=${e => patch({ dates:s.dates.with(i,onceValue(e.target.value)) })} />
        ${s.dates.length>1 && html`<${Button} variant="ghost" aria-label=${'Remove date '+(i+1)} onClick=${() => patch({dates:s.dates.filter((_,n)=>n!==i)})}>Remove<//>`}
      </div>`)}
      <${Button} variant="ghost" disabled=${!Number.isFinite(Date.parse(s.dates.at(-1)))} onClick=${() => {
        const next=new Date(s.dates.at(-1));
        next.setDate(next.getDate()+7);
        patch({ dates:[...s.dates,next.toISOString()] });
      }}>Add date<//>
      <small className="sc-muted">Times in ${local}. Each scheduled success advances to the next date. The last pauses the job. Run now leaves dates unchanged.</small>
    </div>` : ['Once','Interval'].includes(kind) ? html`<label className="sc-field">
      ${kind === 'Once' ? 'Run at' : 'Start'} · ${local}
      <${Field} type="datetime-local" aria-label=${kind === 'Once' ? 'Run at' : 'Start'} step="1" value=${localDate(s[point])}
        onChange=${e => patch({ [point]:kind === 'Once' ? onceValue(e.target.value) : e.target.value ? new Date(e.target.value).toISOString() : '' })} />
    </label>` : html`<label className="sc-field">Time zone
      <${Field} list="sc-zones" value=${s.zone || ''} onChange=${e => patch({ zone:e.target.value })} />
      <datalist id="sc-zones">${zones.map(zone => html`<option key=${zone} value=${zone} />`)}</datalist>
    </label>`}
    <details><summary>Run options · ${catchUp ? 'Catch up once' : 'Skip missed runs'} · ${(job.timeoutSeconds ?? 1800)/60} min</summary>
      ${toggle('Catch up once after downtime',catchUp,v => change({ missed:v ? 'latest' : 'skip' }))}
      ${edit('Timeout (seconds)',job.timeoutSeconds ?? 1800,timeoutSeconds => change({ timeoutSeconds }),null,'number')}
    </details>
  </div>`;
}
