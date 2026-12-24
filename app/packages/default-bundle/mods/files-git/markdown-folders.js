import { forms, formCss } from './generated/bundled-ui.js';
import createSettings from './views/files-git/panel-settings.js';
import { folderBrowser, isAbsoluteFolder } from './views/files-git/folder-browser.js';
import { directoryListing } from './views/files-git/directory-list.js';
import paths from './views/files-git/paths.js';
import widgets from './views/files-git/ui.js';
import { session, palette, panelIcons } from './view.js';
import { controls } from './react-controls.js';
import { asset, styles } from './panel.js';

function RemoteFolder({ ctx, machine, folder, anchor, close }) {
  const { React: R } = ctx;
  const theme = ctx.api.useTheme();
  const [browser, setBrowser] = R.useState(null);
  const [, redraw] = R.useReducer(n => n + 1, 0);
  const host = R.useRef(null);
  R.useLayoutEffect(() => {
    const el = host.current;
    el.showPopover();
    const cx = session(redraw, message => {
      ctx.notify('Could not open folder picker', message, 'error');
      close();
    });
    const config = createSettings({ ctx });
    const connected = () => ctx.api.getState().world.machines.find(m => m.name === machine && m.connected)?.raw?.id;
    const id = connected();
    let stop;
    cx.spawn(async () => {
      const { default: libraries } = await import('./generated/controls.js');
      if (cx.stopped) return;
      const icon = panelIcons(R.createElement, cx, asset);
      const ui = controls(ctx, cx, icon, libraries(ctx), () => el.ownerDocument);
      const listDirectory = directoryListing({
        async exec(file, args) {
          cx.check();
          if (!id || connected() !== id) throw Error('Machine unavailable');
          const result = await ctx.api.action('machine.exec', { machine, argv: [file, ...args] });
          cx.check();
          if (connected() !== id) throw Error('Machine changed');
          if (result.truncated || result.timed_out) throw Error('Folder listing incomplete');
          return result;
        },
      });
      const state = {
        ...folderBrowser({ ui, widgets: widgets({ ctx, ui, panelSettings: config }), paths: paths(),
          listDirectory, panelSettings: config.panelSettings }),
        directoryTarget: { on: machine, cwd: ctx.api.listSpaces().find(s => s.machine === machine)?.space.folder || folder },
        directoryUse: 'vault', closeDirectory: close,
        async pinTyped(task) {
          const value = this.directory.value().trim();
          if (!isAbsoluteFolder(value)) {
            this.directoryError = 'Enter an absolute folder path';
            task.notify();
            return;
          }
          if (id && connected() !== id) throw Error('Machine changed');
          if (!await config.setVaultFolder(machine, value)) throw Error('Invalid folder path');
          if (!cx.stopped) close();
        },
      };
      state.initDirectory();
      const start = folder || state.directoryTarget.cwd;
      state.setDirectoryValue(!start || start.endsWith('/') ? start : start + '/');
      state.loadDirectorySuggestions(cx);
      state.directory.focus();
      setBrowser(state);
      stop = ui.placeMenu(el, anchor);
    });
    return () => { cx.dispose(); stop?.(); };
  }, [ctx, machine, anchor]);
  return R.createElement('div', {
    ref: host, popover: 'auto', 'data-plug-escape-local': true, 'data-files-git': 'folder-settings',
    onToggle: e => { if (e.newState === 'closed') close(); },
    onKeyDown: e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } },
    style: { position: 'fixed', inset: 'auto', padding: 0, margin: 0, border: 0, background: 'transparent',
      width: 'min(360px, 90vw)', overflow: 'visible' },
  }, R.createElement('style', null, styles), browser?.renderDirectoryPicker(palette(theme)));
}

function MarkdownFolders({ ctx }) {
  const { html, React } = ctx;
  const { Button, Select, SettingsRow } = forms(React);
  const { panelSettings, setVaultFolder } = createSettings({ ctx });
  const world = ctx.api.useWorld();
  const vaults = panelSettings().vaults;
  const [machine, select] = React.useState('');
  const [anchor, setAnchor] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const machines = [...new Set([...world.machines.map(item => item.name), ...Object.keys(vaults)])].filter(Boolean);
  const current = machines.includes(machine) ? machine : '';
  const folder = vaults[current] || '';

  async function save(value) {
    setBusy(true);
    try {
      if (value === undefined) value = await ctx.host.pickDirectory(JSON.stringify(['files-git', 'Choose a Markdown folder']));
      if (value == null || ctx.signal.aborted) return;
      if (!await setVaultFolder(current, value)) throw Error('Invalid folder path');
    } catch (error) {
      if (!ctx.signal.aborted) ctx.notify('Could not update the Markdown folder', error.message, 'error');
    } finally {
      if (!ctx.signal.aborted) setBusy(false);
    }
  }

  return html`<div data-setting-key="vaults">
    <style>${`@scope ([data-setting-key=vaults]) { ${formCss} }`}</style>
    ${machines.length > 0 && html`<${SettingsRow}>Machine
      <${Select} value=${current} disabled=${busy} onChange=${e => { setAnchor(null); select(e.target.value); }}>
        <option value="">This computer</option>
        ${machines.map(name => html`<option key=${name} value=${name}>${name}</option>`)}
      <//>
    <//>`}
    <div className="plug-appearance-row" style=${{flexWrap:'wrap'}}>
      <span style=${{flex:'1 1 140px',minWidth:0}}>Markdown folder
        <span className="plug-hint" style=${{display:'block',overflowWrap:'anywhere',userSelect:'text'}}>
          ${folder || 'No folder selected'}
        </span>
      </span>
      ${anchor && current && React.createElement(RemoteFolder, { ctx, machine: current, folder, anchor, close: () => setAnchor(null) })}
      <${Button} variant="small" disabled=${busy} onClick=${event => current ? setAnchor(event.currentTarget) : save()}>${folder ? 'Change…' : 'Choose…'}<//>
      ${folder && html`<${Button} variant="small" disabled=${busy} onClick=${() => save('')}>Clear<//>`}
    </div>
  </div>`;
}

export const markdownFolders = {
  slot: 'settings.plugin', title: 'Markdown folder',
  render: ctx => ctx.React.createElement(MarkdownFolders, { ctx }),
};
