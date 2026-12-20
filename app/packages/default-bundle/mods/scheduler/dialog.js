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

export function Folders({ ctx, draft, initial, choose, cancel }) {
  const { React, html } = ctx;
  const { Button, Field } = forms(React);
  const [path, go] = React.useState(initial);
  const [filter, search] = React.useState('');
  const [page, set] = React.useState({});
  const { machine, installation } = draft;
  React.useEffect(() => {
    const controller = new AbortController();
    request(ctx, machine, 'directories', { installation, directory:path }, controller.signal)
      .then(data => { if (!controller.signal.aborted) set(data); })
      .catch(e => { if (!controller.signal.aborted) set({ error:e.message }); });
    return () => controller.abort();
  }, [machine, installation, path]);
  const move = value => { if (path !== value) { set({}); go(value); search(''); } };
  const { directory, parent, items, error } = page;
  const matches = items?.filter(x => x.toLowerCase().includes(filter.toLowerCase()));
  const separator = directory?.startsWith('/') ? '/' : '\\';
  return html`<${Dialog} ctx=${ctx} title=${'Choose folder on ' + machine} cancel=${cancel}
    action=${html`<${Button} variant="primary" disabled=${!directory} onClick=${() => choose(directory)}>Use folder<//>`}>
    <p>${directory || path}</p>
    <div className="sc-row">
      <${Button} disabled=${!path} onClick=${() => move('')}>Home<//>
      <${Button} disabled=${!parent || parent === directory} onClick=${() => move(parent)}>Up<//>
      <${Field} placeholder="Filter folders" aria-label="Filter folders" value=${filter} onChange=${e => search(e.target.value)} />
    </div>
    <div className="sc-folders">
      ${error ? html`<div role="alert">${error}</div>` : !matches ? 'Loading…' : !matches.length ? 'No matching folders' :
        matches.map(name => html`<${Button} key=${name} variant="ghost" className="sc-job"
          onClick=${() => move(directory + (directory.endsWith(separator) ? '' : separator) + name)}>${name}<//>`)}
    </div>
  <//>`;
}
