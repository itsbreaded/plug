import {ImportSettings} from './import-settings.js';
import { directoryKey, scan, sources } from './catalog.js';

export function settings(ctx) {
  const { React: R, html } = ctx;
  const list = sources(ctx);
  const [results, setResults] = R.useState(new Map());
  const [message, setMessage] = R.useState('');
  const [busy, setBusy] = R.useState(false);
  const [revision, refresh] = R.useReducer((n) => n + 1, 0);
  const paths = JSON.stringify(list.map((item) => item.directory));
  const folder = ctx.getSetting('folder', '');
  const watch = ctx.getSetting('watch', false);
  const total = list.reduce((n, item) => n + item.enabled.length, 0);
  R.useEffect(() => {
    let live = true;
    for (const directory of JSON.parse(paths)) {
      function publish(result) {
        if (live) setResults((old) => new Map(old).set(directory, result));
      }
      publish(null);
      scan(ctx.host, directory).then(
        (entries) => publish({ entries }),
        (error) => publish({ error: error.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [paths, revision]);
  async function update(fn) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (error) {
      setMessage(error.message || String(error));
    } finally {
      setBusy(false);
    }
  }
  const choose = (working = false) =>
    update(async () => {
      const picked = await ctx.host.pickDirectory();
      if (!picked) return;
      if (working) return ctx.setSetting('folder', picked);
      const directory = await ctx.host.realpath(picked);
      const current = sources(ctx);
      if (current.some((source) => directoryKey(source.directory) === directoryKey(directory))) {
        setMessage('This directory is already listed.');
        return;
      }
      await ctx.setSetting('sources', [...current, { directory, enabled: [] }]);
    });
  function directoryCard(source) {
    const { directory, enabled } = source;
    const result = results.get(directory);
    const entries = result?.entries ?? [];
    const missing = enabled.filter((item) => !entries.some((entry) => entry.name === item.name));
    const rows = [...entries, ...missing.map((item) => ({ ...item, error: 'Unavailable' }))];
    const remove = () =>
      update(() =>
        ctx.setSetting(
          'sources',
          list.filter((item) => item !== source),
        ),
      );
    function toggle(entry, checked) {
      const next = checked
        ? [...enabled, { name: entry.name, title: entry.title }]
        : enabled.filter((item) => item.name !== entry.name);
      return update(() =>
        ctx.setSetting(
          'sources',
          list.map((item) => (item === source ? { directory, enabled: next } : item)),
        ),
      );
    }
    const label = directory.split(/[\\/]/).filter(Boolean).pop() || directory;
    return html`<section key=${directory} data-compat-directory=${directory} style=${{ border: '1px solid var(--plug-border)', borderRadius: 7, overflow: 'hidden' }}>
      <div className="plug-form-row" style=${{ background: 'var(--plug-chrome)', padding: '9px 10px' }}>
        <div style=${{ flex: '1 1 150px', minWidth: 0 }}>
          <strong>${label}</strong> <span className="plug-hint"> · ${enabled.length} enabled</span>
          <div className="plug-hint" title=${directory} style=${{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>${directory}</div>
        </div>
        <button type="button" className="plug-btn small" title="Remove this directory from Plug and disable its mods" disabled=${busy} onClick=${remove}>Remove</button>
      </div>
      ${(!result || result.error || !rows.length) && html`<div className="plug-hint" style=${{ padding: 10 }}>${!result ? 'Scanning…' : result.error || 'No mods found. Choose a folder containing mod directories with mod.json and main.js.'}</div>`}
      ${
        result &&
        rows.map((entry) => {
          const checked = enabled.some((item) => item.name === entry.name);
          return html`<label key=${entry.name} data-compat-package=${entry.name} className="plug-appearance-row" style=${{ overflowWrap: 'anywhere' }}>
          <input type="checkbox" style=${{ order: 1 }} checked=${checked} disabled=${busy || (!!entry.error && !checked)} onChange=${(event) => toggle(entry, event.target.checked)}/>
          <span>${entry.title || entry.name}${entry.title && entry.name !== entry.title && html`<span className="plug-hint"> · ${entry.name}</span>`}
          ${entry.error && html`<span className="plug-hint"> · ${entry.error}</span>`}</span>
        </label>`;
        })
      }
    </section>`;
  }
  return html`<div className="plug-settings-pad" data-compat-settings="">
    <${ImportSettings} ctx=${ctx} />
    <div className="plug-form-row">
      <strong style=${{ flex: 1 }}>Mod directories</strong>
      ${!!list.length && html`<button type="button" className="plug-btn small" disabled=${busy} onClick=${() => refresh()}>Refresh</button>`}
      <button type="button" className="plug-btn primary" disabled=${busy} onClick=${() => choose()}>Add directory</button>
    </div>
    <div className="plug-hint">Use Add directory to find herdr desktop mods. Enable only mods you trust. They can run commands and change files.</div>
    ${message && html`<div role="status">${message}</div>`}
    ${list.map(directoryCard)}
    ${!!total && html`<div className="plug-hint">Open enabled mods from the top right, under More tools when space is limited.</div>`}
    <div className="plug-form-row">
      <div style=${{ flex: '1 1 150px', minWidth: 0, overflowWrap: 'anywhere' }}><strong>Working directory</strong><div className="plug-hint">Where mods work on files. Use Add directory above to find mods.</div>
      <div className="plug-hint">${folder || 'Follow the active workspace'}</div></div>
      ${folder && html`<button type="button" className="plug-btn small" disabled=${busy} onClick=${() => update(() => ctx.setSetting('folder', ''))}>Follow workspace</button>`}
      <button type="button" className="plug-btn small" disabled=${busy} onClick=${() => choose(true)}>Choose folder</button>
    </div>
    <label className="plug-appearance-row" style=${{ padding: 0, borderTop: '1px solid var(--plug-border)' }}><input type="checkbox" style=${{ order: 1 }} checked=${watch} disabled=${busy} onChange=${(
      event,
    ) => {
      const value = event.target.checked;
      update(() => ctx.setSetting('watch', value));
    }}/>Auto-reload changed mods every five seconds</label>
  </div>`;
}
