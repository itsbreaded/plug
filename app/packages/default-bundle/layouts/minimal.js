export const title = 'Terminals';
export const description = 'Compact terminal-only layout with a tab strip and a slim status line; proves layouts can replace the whole shell.';

export const css = `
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
.plug-minimal-overlay { position:fixed; inset:0; z-index:900; display:flex; align-items:flex-start; justify-content:center; background:rgba(0,0,0,.45); padding:8vh 16px 16px; }
.plug-minimal-overlay.center { align-items:center; }
.plug-minimal-palette { width:min(600px,100%); border-radius:10px; border:1px solid var(--plug-border); background:var(--plug-surface); box-shadow:0 24px 60px rgba(0,0,0,.5); overflow:hidden; }
.plug-minimal-palette input { width:100%; border:none; outline:none; background:var(--plug-surface); color:var(--plug-foreground); padding:12px 14px; font-size:13px; border-bottom:1px solid var(--plug-border); }
.plug-minimal-palette-list { max-height:52vh; overflow:auto; padding:6px; display:flex; flex-direction:column; gap:1px; }
.plug-minimal-palette-item { display:flex; align-items:center; gap:8px; padding:7px 9px; border:none; background:transparent; color:var(--plug-foreground); text-align:left; border-radius:6px; cursor:pointer; font-size:12px; }
.plug-minimal-palette-item:hover { background:var(--plug-selected); }
.plug-minimal-palette-item small { margin-left:auto; color:var(--plug-dim); font-size:10px; }
.plug-minimal-modal { width:min(440px,100%); border-radius:10px; border:1px solid var(--plug-border); background:var(--plug-surface); color:var(--plug-foreground); box-shadow:0 24px 60px rgba(0,0,0,.5); overflow:hidden; }
.plug-minimal-modal-head { display:flex; align-items:center; justify-content:space-between; padding:11px 14px; border-bottom:1px solid var(--plug-border); background:var(--plug-raised); font-size:13px; font-weight:600; }
.plug-minimal-modal-head button { border:none; background:transparent; color:var(--plug-muted); cursor:pointer; font-size:18px; line-height:1; }
.plug-minimal-modal-body { padding:14px; font-size:12px; color:var(--plug-muted); line-height:1.5; }
.plug-minimal-modal-foot { display:flex; justify-content:flex-end; gap:8px; padding:10px 14px; border-top:1px solid var(--plug-border); background:var(--plug-raised); }
.plug-minimal-modal-foot button { padding:6px 11px; border-radius:6px; border:1px solid var(--plug-border); background:var(--plug-raised); color:var(--plug-foreground); cursor:pointer; font-size:12px; }
.plug-minimal-modal-foot button.primary { background:var(--plug-accent); border-color:var(--plug-accent); color:var(--plug-background); font-weight:600; }
`;

export default function createLayout(api) {
  const { React, html, TerminalPane } = api;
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
    const q = query.trim().toLowerCase();
    const paletteItems = overlay === 'palette'
      ? api.getPaletteItems().filter((item) => !q || `${item.title} ${item.words || ''} ${item.group}`.toLowerCase().includes(q))
      : [];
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
                ? html`<button type="button" className="plug-btn small" onClick=${() => void api.dispatchAction('mod.reload')}>Reload mods</button>`
                : null}
              ${world.connected && !spaceEntry
                ? html`<button type="button" className="plug-btn primary small" onClick=${() => void api.dispatchAction('space.new')}>New space</button>`
                : null}
              ${spaceEntry && !tabEntry
                ? html`<button type="button" className="plug-btn primary small" onClick=${() => void api.tabNew(spaceEntry.key, spaceEntry.machine)}>New tab</button>`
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
      ${overlay === 'palette' ? html`<div className="plug-minimal-overlay" onMouseDown=${(e) => { if (e.target === e.currentTarget) api.openOverlay(null); }}>
        <div className="plug-minimal-palette" onMouseDown=${(e) => e.stopPropagation()}>
          <input autoFocus placeholder="Search or run commands…" value=${query} onInput=${(e) => setQuery(e.currentTarget.value)} onKeyDown=${(e) => {
            if (e.key === 'Enter' && paletteItems[0]) {
              e.preventDefault();
              const item = paletteItems[0];
              api.openOverlay(null);
              void Promise.resolve(item.run()).catch(() => {});
            }
          }} />
          <div className="plug-minimal-palette-list">
            ${paletteItems.length === 0
              ? html`<div className="plug-agents-empty" style=${{ padding: '14px', textAlign: 'center' }}>No matching commands.</div>`
              : paletteItems.slice(0, 40).map((item, idx) => html`<button key=${`${item.group}:${item.title}:${idx}`} type="button" className="plug-minimal-palette-item" onClick=${() => { api.openOverlay(null); void Promise.resolve(item.run()).catch(() => {}); }}>
                  <span>${item.title}</span><small>${item.group}</small>
                </button>`)}
          </div>
        </div>
      </div>` : null}
      ${settingsOpen ? html`<div className="plug-minimal-overlay center" onMouseDown=${(e) => { if (e.target === e.currentTarget) api.openOverlay(null); }}>
        <div className="plug-minimal-modal" onMouseDown=${(e) => e.stopPropagation()}>
          <div className="plug-minimal-modal-head"><span>Settings</span><button type="button" aria-label="Close settings" onClick=${() => api.openOverlay(null)}>×</button></div>
          <div className="plug-minimal-modal-body">
            The full settings — layouts, themes, key bindings and machines — live in the default shell. The compact terminal layout only keeps tabs and terminals.
          </div>
          <div className="plug-minimal-modal-foot">
            <button type="button" onClick=${() => api.openOverlay(null)}>Close</button>
            <button type="button" className="primary" onClick=${() => { void api.setSettings({ layout: 'default' }).then(() => api.openOverlay(null)); }}>Open default shell</button>
          </div>
        </div>
      </div>` : null}
    </div>`;
  }
  return Minimal;
}
