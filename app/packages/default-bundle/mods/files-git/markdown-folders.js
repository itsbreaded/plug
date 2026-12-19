import createSettings from './views/files-git/panel-settings.js';

function MarkdownFolders({ ctx }) {
  const { html, React } = ctx;
  const { panelSettings, setVaultFolder } = createSettings({ ctx });
  const world = ctx.api.useWorld();
  const vaults = panelSettings().vaults;
  const [machine, select] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const machines = [...new Set([...world.machines.map(item => item.name), ...Object.keys(vaults)])].filter(Boolean);
  const current = machines.includes(machine) ? machine : '';
  const folder = vaults[current] || '';

  async function save(value) {
    setBusy(true);
    try {
      if (value === undefined) value = await ctx.host.pickDirectory(JSON.stringify(['files-git', 'Choose the folder that holds the ticket cards']));
      if (value == null || ctx.signal.aborted) return;
      if (current && value && !/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(value.trim())) throw Error('Enter an absolute folder path');
      if (!await setVaultFolder(current, value)) throw Error('Invalid folder path');
    } catch (error) {
      if (!ctx.signal.aborted) ctx.notify('Could not update the Markdown folder', error.message, 'error');
    } finally {
      if (!ctx.signal.aborted) setBusy(false);
    }
  }

  return html`<div data-setting-key="vaults">
    ${machines.length > 0 && html`<label className="plug-appearance-row">Machine
      <select className="plug-select" value=${current} disabled=${busy} onChange=${e => select(e.target.value)}>
        <option value="">This computer</option>
        ${machines.map(name => html`<option key=${name} value=${name}>${name}</option>`)}
      </select>
    </label>`}
    <div className="plug-appearance-row" style=${{flexWrap:'wrap'}}>
      <span style=${{flex:'1 1 140px',minWidth:0}}>Markdown cards folder
        <span className="plug-hint" style=${{display:'block',overflowWrap:'anywhere',userSelect:'text'}}>
          ${current ? 'Enter a folder on this machine or browse from the Markdown tab.' : folder || 'No folder selected'}
        </span>
      </span>
      ${current ? html`<input key=${JSON.stringify([current, folder])} className="plug-input" aria-label="Remote Markdown folder"
        placeholder="/path/to/cards" defaultValue=${folder} disabled=${busy} style=${{width:'min(100%, 220px)'}}
        onKeyDown=${e => {
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.stopPropagation();
            if (e.key === 'Escape') e.target.value = folder;
            e.target.blur();
          }
        }}
        onBlur=${e => { if (e.target.value !== folder) void save(e.target.value); }} />`
      : html`<button className="plug-btn small" disabled=${busy} onClick=${() => save()}>${folder ? 'Change…' : 'Choose…'}</button>`}
      ${folder && html`<button className="plug-btn small" disabled=${busy} onClick=${() => save('')}>Clear</button>`}
    </div>
  </div>`;
}

export const markdownFolders = {
  slot: 'settings.plugin', title: 'Markdown cards folder',
  render: ctx => ctx.React.createElement(MarkdownFolders, { ctx }),
};
