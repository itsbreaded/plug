// Shared by the Harness Support settings page and Browse sessions.
export function sessionFolderEditor({
  html, title, MachinePicker, machines, machine, harness, changeMachine, changeHarness,
  current, defaultPath, folder, changeFolder, add, remove, reset, busy, error, invalid,
}) {
  return html`<div className="plug-modal-body plug-session-folders">
    <style>${`
      .plug-session-folders { gap:12px; padding:14px; font-size:12px; }
      .plug-session-folders .folder-target { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr)); gap:10px; }
      .plug-session-folders label, .plug-session-folders .folder-paths { display:grid; grid-template-columns:minmax(0,1fr); gap:5px; min-width:0; font-size:11px; font-weight:550; color:var(--plug-muted); }
      .plug-session-folders .plug-input { min-width:0; font-weight:400; }
      .plug-session-folders .folder-row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
      .plug-session-folders .folder-row label { flex:1 1 180px; }
      .plug-session-folders form.folder-row { align-items:flex-end; }
      .plug-session-folders .folder-paths { border-top:1px solid var(--plug-border); padding-top:11px; }
      .plug-session-folders code { flex:1 1 150px; font:12px/1.5 var(--plug-font-mono); color:var(--plug-foreground); overflow-wrap:anywhere; }
      .plug-session-folders .folder-note { color:var(--plug-muted); font-size:11px; line-height:1.45; }
      .plug-session-folders .folder-add { height:32px; }
    `}</style>
    <div>
      ${title && html`<div style=${{fontWeight:600, marginBottom:4}}>${title}</div>`}
      <div className="folder-note">Choose where Browse sessions looks for conversations. This won't change where they're saved.</div>
    </div>
    <div className="folder-target">
      <${MachinePicker} html=${html} machines=${machines} machine=${machine} onChange=${changeMachine} />
      <label>Harness
        <select className="plug-input" value=${harness} onChange=${event=>changeHarness(event.target.value)}>
          <option value="pi">Pi</option><option value="omp">OMP</option>
        </select>
      </label>
    </div>
    <div className="folder-paths">
      <span>${current.length ? 'Custom folders' : 'Default folder'}</span>
      ${current.length ? current.map(entry=>html`<div className="folder-row" key=${entry.root}>
        <code>${entry.root}</code>
        <button className="plug-btn small" aria-label=${'Remove '+entry.root} disabled=${busy}
          onClick=${()=>remove(entry)}>Remove</button>
      </div>`) : html`<code>${defaultPath}</code>`}
    </div>
    ${invalid ? html`<div className="plug-error-line folder-row" role="alert">${invalid}
      <button className="plug-btn" disabled=${busy} onClick=${reset}>Reset saved folders</button>
    </div>` : html`
      <form className="folder-row" onSubmit=${add}>
        <label>Custom session folder
          <input className="plug-input" aria-describedby="plug-session-folders-help" value=${folder}
            placeholder="D:\\Agent History\\Sessions" onChange=${event=>changeFolder(event.target.value)} />
        </label>
        <button className="plug-btn primary folder-add" type="submit" disabled=${busy || !folder.trim()}>Add folder</button>
      </form>
      ${error && html`<div className="plug-error-line" role="alert">${error}</div>`}
      <div className="folder-note" id="plug-session-folders-help">${current.length
        ? 'Remove all custom folders to use the default again.'
        : 'Adding a folder replaces the default for this machine and harness.'}</div>`}
  </div>`;
}
