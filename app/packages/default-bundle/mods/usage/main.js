import { programIcon } from './generated/bundled-ui.js';
import { probe } from './sources.js';

const providers = { claude: 'Claude Code', codex: 'Codex' };
const css = `
.plug-usage {
  flex:1 1 0; min-width:46px; max-width:164px; container-type:inline-size;
  display:flex; gap:8px; margin-inline:auto; letter-spacing:0; text-transform:none;
  font:500 10px/10px var(--plug-font-ui); font-variant-numeric:tabular-nums;
}
.plug-usage-item { display:flex; align-items:center; flex:1; gap:4px; min-width:0; color:var(--plug-muted); }
.plug-usage-windows { flex:1; min-width:0; display:grid; gap:1px; }
.plug-usage-window { display:flex; gap:3px; align-items:center; }
.plug-usage-track {
  height:4px; flex:1; border-radius:4px; overflow:hidden;
  background:color-mix(in srgb,var(--plug-foreground) 18%,transparent);
}
.plug-usage-track > span { display:block; height:100%; border-radius:inherit; background:var(--plug-accent); }
.plug-usage-value { width:4ch; text-align:right; }
@container (width < 130px) {
  .plug-usage-value { display:none; }
  .plug-usage-windows { gap:3px; }
  .plug-usage-window { gap:0; }
}
@container (width < 60px) {
  .plug-usage-item { flex-direction:column; gap:2px; }
  .plug-usage-windows { width:100%; gap:2px; }
  .plug-usage-track { height:3px; }
}
`;

const time = new Intl.DateTimeFormat(undefined, { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
function duration(minutes) {
  if (minutes === 10080) return 'Weekly';
  return minutes % 60 ? minutes + ' min' : minutes / 60 + 'h';
}

function render(ctx) {
  const { React, html } = ctx;
  const [data, setData] = React.useState();
  React.useEffect(() => {
    let disposed = false;
    let timer;
    let pending = false;
    async function refresh() {
      clearTimeout(timer);
      if (disposed || pending || document.hidden || ctx.signal.aborted) return;
      pending = true;
      let next;
      try {
        const result = await ctx.host.run('@plug/node', ['-e', probe], undefined, 5000);
        if (result.code === 0) next = JSON.parse(result.stdout);
      } catch { /* The reader failed or timed out. */ }
      pending = false;
      if (disposed || ctx.signal.aborted) return;
      setData(next ?? null);
      if (!document.hidden) timer = setTimeout(refresh, 60000);
    }
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return html`<div className="plug-usage">
    <style>${css}</style>
    ${Object.entries(providers).map(([id, name]) => {
      const sample = data?.[id];
      const detail = sample ? [
        ...sample.windows.map(({ minutes, used, reset }) => duration(minutes) + ' · ' + used + '% used' +
          (reset ? ' · Resets ' + time.format(reset) : '')),
        'Recorded ' + time.format(sample.at),
      ].join('\n') : data === undefined ? 'Reading local usage…' : data === null
        ? 'Could not read local usage. Plug will retry automatically.'
        : id === 'claude' ? 'No current usage. Run /usage in Claude Code.' : 'No current usage in recent local Codex sessions.';
      const label = name + ' · Local usage\n' + detail;
      return html`<div key=${id} className="plug-usage-item" data-usage=${id} title=${label}
        role="group" aria-label=${label}>
        ${programIcon(React.createElement, id, 13)}
        <div className="plug-usage-windows">
          ${sample ? sample.windows.map(({ minutes, used }, index) => html`
            <div className="plug-usage-window" key=${index} role="meter"
              aria-label=${name + ' ' + duration(minutes) + ' used'} aria-valuemin="0" aria-valuemax="100"
              aria-valuenow=${Math.min(100, used)} aria-valuetext=${used + '% used'}>
              <span className="plug-usage-track"><span style=${{
                width: Math.min(100, used) + '%', minWidth: used ? 1 : 0,
                background: used >= 95 ? 'var(--plug-danger)' : used >= 80 ? 'var(--plug-blocked)' : undefined,
              }}/></span>
              <span className="plug-usage-value">${Math.round(used)}%</span>
            </div>`) : html`<span>—</span>`}
        </div>
      </div>`;
    })}
  </div>`;
}

export default { panels: { 'agents.header': { render } } };
