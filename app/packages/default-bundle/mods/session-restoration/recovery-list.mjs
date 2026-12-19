const states = {
  kept: { label: 'Enabled', color: 'var(--plug-done)' },
  shell: { label: 'Check pane', color: 'var(--plug-blocked)' },
  busy: { label: 'In use', color: 'var(--plug-muted)' },
  not_kept: { label: 'Off', color: 'var(--plug-muted)' },
  finished: { label: 'Finished', color: 'var(--plug-dim)' },
  unknown: { label: 'Unknown', color: 'var(--plug-blocked)' },
};

export function RecoveryList({ ctx, panes, onCheck }) {
  const { html } = ctx;
  return html`<div>
    <p className="plug-hint">Enabled terminals can reopen after a loss. The agent must register a resume command to restore its conversation. Otherwise a shell opens.</p>
    <ul aria-label="Terminal recovery" style=${{ listStyle:'none', padding:0, fontSize:12 }}>
    ${panes.map(pane => {
      const state = states[pane.status] ?? states.unknown;
      return html`<li key=${JSON.stringify([pane.machine, pane.paneId])}
        style=${{ display:'grid', gridTemplateColumns:'minmax(0,1fr) 82px', gap:10,
          alignItems:'center', borderTop:'1px solid var(--plug-border)', padding:'5px 0' }}>
        <span style=${{overflowWrap:'anywhere'}}>${pane.space} <span style=${{ color:'var(--plug-muted)', marginLeft:4 }}>${pane.address}</span>
          ${pane.reason || pane.harness ? html`<div className="plug-hint">${pane.reason || pane.harness + ' conversation recovery is unconfirmed.'}</div>` : null}
          ${pane.manualCommand && html`<code style=${{display:'block', userSelect:'all', marginTop:3}}>${pane.manualCommand}</code>`}
        </span>
        ${pane.status === 'shell' && onCheck
          ? html`<button type="button" className="plug-btn" style=${{ color:state.color }}
              aria-label=${'Check pane ' + pane.address} onClick=${() => onCheck(pane)}>${state.label}</button>`
          : html`<span style=${{ display:'flex', alignItems:'center', gap:7 }}>
          <span aria-hidden="true" style=${{ width:7, height:7, borderRadius:'50%', background:state.color }}></span>
          ${state.label}
        </span>`}
      </li>`;
    })}
  </ul></div>`;
}
