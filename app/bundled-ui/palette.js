import { searchPicker } from './navigation.js';

export const paletteCss = `
.plug-palette { width:min(620px, 100%); border-radius:10px; border:1px solid var(--plug-border); background:var(--plug-surface); box-shadow:0 24px 60px var(--plug-shadow); overflow:hidden; }
.plug-palette-input { width:100%; border:none; outline:none; background:var(--plug-surface); color:var(--plug-foreground); padding:13px 15px; font-size:14px; border-bottom:1px solid var(--plug-border); }
.plug-palette-list { max-height:52vh; overflow:auto; padding:6px; display:flex; flex-direction:column; gap:1px; }
.plug-palette-group { padding:7px 8px 3px; font-size:9px; text-transform:uppercase; letter-spacing:.09em; color:var(--plug-dim); }
.plug-palette-item { display:flex; align-items:center; gap:8px; padding:7px 9px; border:none; background:transparent; color:var(--plug-foreground); text-align:left; border-radius:6px; cursor:pointer; font-size:12px; }
.plug-palette-item:hover, .plug-palette-item.selected { background:var(--plug-selected); }
.plug-palette-item > span, .plug-palette-item small { min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.plug-palette-item small { max-width:55%; margin-left:auto; color:var(--plug-dim); font-size:10px; }
.plug-palette-empty { padding:16px; color:var(--plug-dim); text-align:center; font-size:12px; }
`;

// Layouts provide commands and can supply pre-ranked results or a plain text matcher.
export function commandPalette(api) {
  const { React, html } = api;
  const { useEffect, useRef, useState } = React;
  return function CommandPalette({ items, query, setQuery, text, renderTitle = item => item.title, placeholder, className = '' }) {
    const id = React.useId();
    const [selected, setSelected] = useState(0);
    const listRef = useRef(null);
    const picker = searchPicker({
      items, query: text ? query : '', text, index: selected, move: setSelected, choose: runItem,
      close: () => api.openOverlay(null), wrap: false,
    });
    const filtered = picker.matches;
    useEffect(() => {
      if (selected >= filtered.length) setSelected(filtered.length ? filtered.length - 1 : 0);
    }, [filtered.length, selected]);
    useEffect(() => {
      const row = listRef.current?.querySelector('.plug-palette-item.selected');
      if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
    }, [selected, filtered.length, query]);
    function runItem(item) {
      if (!item) return;
      api.openOverlay(null);
      try {
        const result = item.run();
        if (result && typeof result.catch === 'function') result.catch((e) => api.notify({ title: 'Command failed', body: String(e && e.message ? e.message : e), tone: 'error' }));
      } catch (e) {
        api.notify({ title: 'Command failed', body: String(e && e.message ? e.message : e), tone: 'error' });
      }
    }
    let lastGroup = '';
    const rows = [];
    filtered.forEach((item, idx) => {
      if (!query.trim() && item.group !== lastGroup) {
        rows.push(html`<div key=${`g-${item.group}`} className="plug-palette-group">${item.group}</div>`);
        lastGroup = item.group;
      }
      rows.push(html`<button
        key=${item.key ?? `${item.group}:${item.title}:${idx}`}
        type="button"
        title=${item.sub ? item.title + ' \u00b7 ' + item.sub : undefined}
        className=${`plug-palette-item ${idx === selected ? 'selected' : ''}`}
        onMouseEnter=${() => setSelected(idx)}
        ...${picker.option(idx)}
        id=${id + idx}
      >
        <span>${renderTitle(item)}</span>
        <small>${item.sub ? item.group + ' \u00b7 ' + item.sub : item.group}</small>
      </button>`);
    });
    return html`<div className="plug-overlay" onMouseDown=${(e) => { if (e.target === e.currentTarget) api.openOverlay(null); }}>
      <div className=${("plug-palette " + className).trim()} onMouseDown=${(e) => e.stopPropagation()}>
        <input
          className="plug-palette-input"
          autoFocus role="combobox" aria-expanded="true" aria-controls=${id}
          aria-activedescendant=${filtered[selected] ? id + selected : undefined}
          aria-label="Command palette" placeholder=${placeholder}
          value=${query}
          onInput=${(e) => { setQuery(e.currentTarget.value); setSelected(0); }}
          onKeyDown=${picker.onKeyDown}
        />
        <div className="plug-palette-list" role="listbox" id=${id} aria-label="Commands" ref=${listRef}>
          ${rows.length ? rows : html`<div className="plug-palette-empty">No results.</div>`}
        </div>
      </div>
    </div>`;
  };
}
