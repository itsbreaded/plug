import { forms } from './generated/bundled-ui.js';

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
  const { Button } = forms(ctx.React);
  return html`<div>
    <p style=${{margin:'10px 0 4px'}}><strong>Enabled</strong> applies to the terminal. Without a registered conversation, the terminal reopens as a shell.</p>
    <details>
      <summary style=${{cursor:'pointer', color:'var(--plug-accent)'}}>What can Plug restore?</summary>
      <div style=${{fontSize:12, marginTop:6, lineHeight:1.5}}>
        <p>Agents register conversations with herdr-core. Plug cannot verify registration. Pi and OMP can resume registered chats. Codex, Claude Code and Hermes may require manual selection. Check Session Restoration settings for experimental Windows support.</p>
        <p style=${{marginTop:6}}>Hibernate is unavailable because Plug cannot prevent an automatic restart. Wake is unavailable because Plug cannot reserve the shell for that conversation.</p>
      </div>
    </details>
    ${Array.from(Map.groupBy(panes, pane => pane.machine), ([machine, rows]) => {
      const { connected, coreVersion } = rows[0];
      const name = machine ?? 'This computer';
      return html`<section key=${JSON.stringify(machine)} style=${{marginTop:14, overflowWrap:'anywhere'}}>
        <strong>${name}</strong>
        <span className="plug-hint" style=${{marginLeft:8}}>${!connected ? 'Disconnected' :
          coreVersion ? 'herdr-core ' + coreVersion : 'Core version unknown'}</span>
        <ul aria-label=${'Terminal recovery on ' + name} style=${{ listStyle:'none', padding:0, fontSize:12 }}>
          ${rows.map(pane => {
            const state = states[pane.status] ?? states.unknown;
            return html`<li key=${JSON.stringify([pane.machine, pane.paneId])}
              style=${{ display:'grid', gridTemplateColumns:'minmax(0,1fr) 82px', gap:10,
                alignItems:'center', borderTop:'1px solid var(--plug-border)', padding:'5px 0' }}>
              <span style=${{overflowWrap:'anywhere'}}>${pane.space} <span style=${{ color:'var(--plug-muted)', marginLeft:4 }}>${pane.address}</span>
                ${pane.reason || pane.harness ? html`<div className="plug-hint">${pane.reason || pane.harness + ' conversation recovery is unconfirmed.'}</div>` : null}
                ${pane.manualCommand && html`<code style=${{display:'block', userSelect:'all', marginTop:3}}>${pane.manualCommand}</code>`}
              </span>
              ${pane.status === 'shell' && onCheck
                ? html`<${Button} style=${{ color:state.color }}
                    aria-label=${'Check pane ' + pane.address} onClick=${() => onCheck(pane)}>${state.label}<//>`
                : html`<span style=${{ display:'flex', alignItems:'center', gap:7 }}>
                <span aria-hidden="true" style=${{ width:7, height:7, borderRadius:'50%', background:state.color }}></span>
                ${state.label}
              </span>`}
            </li>`;
          })}
      </ul></section>`;
    })}
  </div>`;
}
