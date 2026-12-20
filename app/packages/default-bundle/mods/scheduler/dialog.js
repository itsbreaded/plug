import { forms, layers } from './generated/bundled-ui.js';
import { request } from './client.js';

export function Dialog({ ctx, title, cancel, children, action }) {
  const { React, html } = ctx;
  const { Dialog: Surface } = layers(React);
  const { Button } = forms(React);
  const ref = React.useRef();
  React.useLayoutEffect(() => {
    const el = ref.current;
    el.showModal();
    el.querySelector('footer button').focus();
    return () => el.close();
  }, []);
  return html`<${Surface} className="sc-dialog" ref=${ref} aria-label=${title}
      onKeyDown=${e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel=${e => { e.preventDefault(); cancel(); }}>
    <h3>${title}</h3>
    ${children}
    <footer className="sc-row"><${Button} onClick=${cancel}>Cancel<//>${action}</footer>
  <//>`;
}

export function PathPicker({ ctx, draft, kind, initial, file, choose, cancel }) {
  const { React, html } = ctx;
  const { Button, Field } = forms(React);
  const { machine, installation } = draft;
  const includeFiles = kind !== 'folder';
  const [location, go] = React.useState({ directory:initial, initialFile:file });
  const [folder, editFolder] = React.useState(initial);
  const [selected, select] = React.useState(file || '');
  const [filter, search] = React.useState('');
  const [page, set] = React.useState({});
  React.useEffect(() => {
    const controller = new AbortController();
    request(ctx, machine, 'directories', { installation, includeFiles, ...location }, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        set(data);
        editFolder(data.directory);
      })
      .catch(e => { if (!controller.signal.aborted) set({ error:e.message }); });
    return () => controller.abort();
  }, [machine, installation, location, includeFiles]);
  const move = directory => {
    set({});
    editFolder(directory);
    go({ directory });
    search('');
    select('');
  };
  const { directory, parent, items, files, error } = page;
  const separator = directory?.startsWith('/') ? '/' : '\\';
  const join = name => directory + (directory.endsWith(separator) ? '' : separator) + name;
  const matches = name => name.toLowerCase().includes(filter.toLowerCase());
  const folders = items?.filter(matches) || [];
  const results = files?.filter(matches) || [];
  const value = includeFiles ? selected : directory;
  const title = 'Choose ' + kind + (includeFiles ? ' file' : '') + ' on ' + (machine || 'this computer');
  const placeholder = includeFiles ? 'Filter files and folders' : 'Filter folders';
  return html`<${Dialog} ctx=${ctx} title=${title} cancel=${cancel}
    action=${html`<${Button} variant="primary" disabled=${!value?.trim()} onClick=${() => choose(value)}>${includeFiles ? 'Use file' : 'Use folder'}<//>`}>
    <div className="sc-row">
      <${Field} aria-label="Folder path" value=${folder || ''} disabled=${!directory && !error}
        onChange=${e => editFolder(e.target.value)} onKeyDown=${e => {
          if (e.key === 'Enter') { e.preventDefault(); move(folder); }
        }} />
      <${Button} disabled=${!folder || folder === directory} onClick=${() => move(folder)}>Go<//>
    </div>
    <div className="sc-row">
      <${Button} onClick=${() => move('')}>Home<//>
      <${Button} disabled=${!parent || parent === directory} onClick=${() => move(parent)}>Up<//>
      <${Field} placeholder=${placeholder} aria-label=${placeholder} value=${filter} onChange=${e => search(e.target.value)} />
    </div>
    <div className="sc-folders">
      ${error ? html`<div role="alert">${error}</div>` : !items ? 'Loading…' : html`
        ${includeFiles && !files && html`<p role="alert">Update Scheduler on this machine to list files, or enter a file path below.</p>`}
        ${folders.map(name => html`<${Button} key=${name} variant="ghost" className="sc-job sc-folder"
          onClick=${() => move(join(name))}>${name}<//>`)}
        ${results.map(name => html`<${Button} key=${name} variant="ghost" className="sc-job" aria-pressed=${selected === join(name)}
          onClick=${() => select(join(name))} onDoubleClick=${() => choose(join(name))}>${name}<//>`)}
        ${!folders.length && !results.length && (includeFiles ? 'No matching files or folders' : 'No matching folders')}
      `}
    </div>
    ${includeFiles && html`<label className="sc-field">File path
      <${Field} aria-label="File path" value=${selected} placeholder="Select a file or enter its path" onChange=${e => select(e.target.value)} />
    </label>`}
  <//>`;
}
