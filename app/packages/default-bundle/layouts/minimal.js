import { forms, formCss, layerCss, commandPalette, paletteCss } from './minimal/generated/bundled-ui.js';

export const title = 'Terminals';
export const description = 'Compact terminal-only layout with a tab strip and a slim status line; proves layouts can replace the whole shell.';

export const css = `
${formCss}
${layerCss}
${paletteCss}
.plug-minimal { display:flex; flex-direction:column; flex:1; min-height:0; background:var(--plug-background); color:var(--plug-foreground); }
.plug-minimal-bar { display:flex; align-items:center; gap:6px; height:38px; min-height:38px; padding:0 136px 0 8px; background:var(--plug-chrome); overflow-x:auto; overflow-y:hidden; scrollbar-width:none; -webkit-app-region:no-drag; }
.plug-minimal-bar button { -webkit-app-region:no-drag; }
.plug-minimal-drag { flex:1; min-width:8px; align-self:stretch; -webkit-app-region:drag; }
.plug-minimal-bar::-webkit-scrollbar { display:none; }
 .plug-minimal-title { display:inline-flex; align-items:center; font-size:12px; font-weight:600; margin-right:6px; white-space:nowrap; }
 .plug-minimal-logo { width:16px; height:16px; border-radius:4px; margin-right:6px; display:block; object-fit:cover; }
.plug-minimal-tab { border:1px solid transparent; background:transparent; color:var(--plug-muted); border-radius:5px; padding:4px 9px; font-size:11px; cursor:pointer; white-space:nowrap; }
.plug-minimal-tab:hover { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-minimal-tab.active { background:var(--plug-selected); border-color:var(--plug-accent); color:var(--plug-foreground); }
.plug-minimal-body { flex:1; min-height:0; display:flex; padding:4px; }
.plug-minimal-body > * { flex:1; min-width:0; }
.plug-minimal-foot { display:flex; align-items:center; gap:10px; min-height:24px; padding:0 9px; font-size:10px; color:var(--plug-dim); background:var(--plug-chrome); border-top:1px solid var(--plug-border); overflow:hidden; white-space:nowrap; }
.plug-minimal-foot > span { overflow:hidden; text-overflow:ellipsis; min-width:0; }
.plug-minimal-foot button { border:none; background:transparent; color:inherit; cursor:pointer; font-size:10px; padding:0; }
.plug-minimal-foot button:hover { color:var(--plug-foreground); }
.plug-minimal-empty { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:20px; color:var(--plug-muted); font-size:12px; text-align:center; }
 .plug-minimal-empty .plug-hint { color:var(--plug-dim); max-width:440px; overflow-wrap:anywhere; }
.plug-minimal-palette { width:min(560px,100%); }
.plug-minimal-modal { width:min(440px,100%); }
.plug-minimal-modal-body { font-size:12px; color:var(--plug-muted); line-height:1.5; }
`;

export default function createLayout(api) {
  const { React, html, TerminalPane } = api;
  const { Button } = forms(React);
  const CommandPalette = commandPalette(api);
  const H = api.helpers;
  function Minimal() {
    const world = api.useWorld();
    const active = api.getActiveContext();
    const overlay = api.useOverlay();
    const [query, setQuery] = React.useState('');
    React.useEffect(() => {
      if (overlay === 'palette') setQuery('');
    }, [overlay]);
    const { spaceEntry, tabEntry, pane, address } = active;
    const tabs = spaceEntry ? H.listTabs(spaceEntry) : [];
    const spaceName = spaceEntry
      ? spaceEntry.space.name?.trim() || H.shortPath(spaceEntry.space.folder) || 'Empty space'
      : 'no space';
    const overlayName = typeof overlay === 'string' ? overlay : '';
    const settingsOpen = overlayName === 'settings' || overlayName.startsWith('settings:');
    return html`<div className="plug-minimal">
      <div className="plug-minimal-bar">
        <span className="plug-minimal-title"><img className="plug-minimal-logo" src="./icon.png" alt="" />Plug terminals</span>
        ${tabs.map((tab, idx) => html`<button
          key=${tab.tab.id}
          type="button"
          className=${`plug-minimal-tab ${tabEntry?.tab.id === tab.tab.id ? 'active' : ''}`}
          onClick=${() => api.selectTab(spaceEntry.key, tab.tab.id)}
        >${tab.tab.name || `tab ${idx + 1}`}</button>`)}
        ${spaceEntry ? html`<button type="button" className="plug-minimal-tab" title="New tab" onClick=${() => void api.tabNew(spaceEntry.key, spaceEntry.machine)}>＋</button>` : null}
        <div className="plug-minimal-drag" aria-hidden="true" />
        <button type="button" className="plug-minimal-tab" title="Switch to the full default shell" onClick=${() => void api.setSettings({ layout: 'default' })}>Default shell</button>
      </div>
      <div className="plug-minimal-body">
        ${address
          ? html`<${TerminalPane} address=${address} active=${true} />`
          : html`<div className="plug-minimal-empty">
              <strong>
                ${!world.connected
                  ? 'Connecting to herdr-core…'
                  : spaceEntry
                    ? 'No terminal pane in this space.'
                    : 'No spaces yet.'}
              </strong>
              ${!world.connected && world.error ? html`<span className="plug-hint">${world.error}</span>` : null}
              ${!world.connected && world.error
                ? html`<${Button} variant="small" onClick=${() => void api.dispatchAction('mod.reload')}>Reload mods<//>`
                : null}
              ${world.connected && !spaceEntry
                ? html`<${Button} variant="primary small" onClick=${() => void api.dispatchAction('space.new')}>New space<//>`
                : null}
              ${spaceEntry && !tabEntry
                ? html`<${Button} variant="primary small" onClick=${() => void api.tabNew(spaceEntry.key, spaceEntry.machine)}>New tab<//>`
                : null}
            </div>`}
      </div>
      <div className="plug-minimal-foot">
        <span>${world.connected ? `core ${world.coreVersion || 'connected'}` : 'core disconnected'}</span>
        <span>${spaceName}</span>
        <span>${pane ? `pane ${pane.id.slice(0, 8)}` : ''}</span>
        <span style=${{ marginLeft: 'auto', flex: '0 0 auto' }}>
          <button type="button" onClick=${() => void api.setSettings({ layout: 'default' })}>Open default shell</button>
        </span>
      </div>
      ${overlay === 'palette' ? html`<${CommandPalette} className="plug-minimal-palette" items=${api.getPaletteItems()}
        placeholder="Search or run commands\u2026" query=${query} setQuery=${setQuery}
        text=${item => [item.title, item.words, item.group].join(' ')} />` : null}
      ${settingsOpen ? html`<div className="plug-overlay center" onMouseDown=${(e) => { if (e.target === e.currentTarget) api.openOverlay(null); }}>
        <div className="plug-modal plug-minimal-modal" role="dialog" aria-label="Settings" onMouseDown=${(e) => e.stopPropagation()}>
          <div className="plug-modal-head"><span className="plug-modal-title">Settings</span><button className="plug-modal-close" type="button" aria-label="Close settings" onClick=${() => api.openOverlay(null)}>×</button></div>
          <div className="plug-modal-body plug-minimal-modal-body">
            The full settings — layouts, themes, key bindings and machines — live in the default shell. The compact terminal layout only keeps tabs and terminals.
          </div>
          <div className="plug-modal-foot plug-minimal-modal-foot">
            <${Button} onClick=${() => api.openOverlay(null)}>Close<//>
            <${Button} variant="primary" onClick=${() => { void api.setSettings({ layout: 'default' }).then(() => api.openOverlay(null)); }}>Open default shell<//>
          </div>
        </div>
      </div>` : null}
    </div>`;
  }
  return Minimal;
}
