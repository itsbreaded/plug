import { label } from './showcase/lib/label.js';

export const title = 'Signal desk';
export const css = `
.signal { display:grid; height:100%; grid-template-rows:auto 1fr auto; background:#13243a; color:#e5f5ff; font:14px system-ui }
.signal nav,.signal header { display:flex; align-items:center; gap:8px; padding:8px; flex-wrap:wrap }
.signal nav { background:#192f47 }
.signal nav:first-child { padding-right:150px }
.signal strong { margin-right:auto; letter-spacing:1px }
.signal button,.signal input { border:1px solid #50738b; background:#203e55; color:inherit; border-radius:6px; padding:6px 10px }
.signal button:hover,.signal button[aria-pressed=true] { background:#90ead7; color:#112235 }
.signal main { display:flex; gap:10px; padding:10px; min-height:0; background:radial-gradient(#34526b 1px,transparent 1px) 0 0/12px 12px }
.signal article { flex:1; min-width:0; display:grid; grid-template-rows:auto minmax(0,1fr); border:1px solid #50738b; border-radius:9px; overflow:hidden }
.signal header { background:#233f59 }
.signal .ended { position:absolute; inset:auto 0 0; padding:12px; background:#844031 }
.signal aside { position:fixed; width:220px; padding:12px; background:#213951; box-shadow:0 12px 30px #07152299; border:1px solid #90ead7; border-radius:10px; z-index:5 }
.signal aside header { cursor:move; user-select:none; touch-action:none }
.signal aside input { width:100%; margin-top:8px }
`;

export default function createLayout(api) {
  const { html, React, TerminalPane, helpers } = api;
  function Tool({ name, left, top }) {
    const [point, move] = React.useState({ left, top });
    const drag = React.useRef();
    React.useEffect(() => {
      const clamp = () => move(p => ({
        left: Math.max(0, Math.min(innerWidth - 240, p.left)),
        top: Math.max(0, Math.min(innerHeight - 140, p.top)),
      }));
      window.addEventListener('resize', clamp);
      return () => window.removeEventListener('resize', clamp);
    }, []);
    return html`<aside data-plug-keys-local style=${point} tabIndex="0">
      <header onPointerDown=${e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = [e.clientX - point.left, e.clientY - point.top];
      }} onPointerMove=${e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        move({ left: Math.max(0, Math.min(innerWidth - 220, e.clientX - drag.current[0])),
          top: Math.max(0, Math.min(innerHeight - 100, e.clientY - drag.current[1])) });
      }}>${name}</header><input aria-label=${name} placeholder="Type a note" />
    </aside>`;
  }
  function Frame({ entry, pane }) {
    const address = helpers.paneAddress(entry.machine, pane);
    const caption = api.useTerminalTitle(address);
    const args = [entry.spaceKey, entry.tab.id, pane.id];
    return html`<article onPointerDown=${() => api.focusPane(...args, 'pointer')}>
      <header><strong>${caption || 'Console'}</strong>
        <button onClick=${() => api.toggleZoom(...args)}>Zoom</button>
      </header>
      <${TerminalPane} renderStatus=${({ kind, message }) =>
        html`<div role="status" className="ended">${kind} / ${message}</div>`} address=${address} active=${address === api.getActiveAddress()} />
    </article>`;
  }
  function Badge({ onFont }) {
    const [media, ready] = React.useState(null);
    React.useEffect(() => {
      const controller = new AbortController();
      const { signal } = controller;
      const sound = new Audio();
      let font;
      const asset = file => api.assetUrl(new URL('./showcase/' + file, import.meta.url), signal);
      async function load() {
        const [svg, png, ttf, wav] = await Promise.all(['badge.svg', 'dot.png', 'mono.ttf', 'tone.wav'].map(asset));
        if (signal.aborted) return;
        sound.src = wav;
        const loaded = await new FontFace('SignalMono', 'url(' + ttf + ')').load()
          .catch(() => new FontFace('SignalMono', 'local("Consolas")').load());
        if (signal.aborted) return;
        font = loaded;
        document.fonts.add(font);
        onFont(true);
        ready({ urls: [svg, png], play: () => sound.play() });
      }
      load().catch(error => { if (!signal.aborted) console.error(error); });
      return () => {
        controller.abort();
        sound.pause();
        sound.removeAttribute('src');
        sound.load();
        if (font) document.fonts.delete(font);
      };
    }, []);
    return media && html`<button aria-label="Chime" onClick=${media.play}>
      <img alt="" src=${media.urls[0]} height="16" /><img alt="" src=${media.urls[1]} width="6" />
    </button>`;
  }
  return function Desk() {
    const { world, view, paneFocusRequest } = api.useKernelState();
    const { tabEntry: entry, spaceEntry } = api.getActiveContext();
    const tabs = helpers.listSpaces(world).flatMap(helpers.listTabs);
    const panes = entry ? helpers.listPanes(entry.tab.root) : [];
    const zoom = entry && view.zoomed[entry.tabKey];
    const [tools, show] = React.useState(false);
    const [loaded, onFont] = React.useState(false);
    const [large, scale] = React.useState(false);
    api.useLayoutAppearance({ theme: 'graphite-aqua', fontFamily: loaded ? 'SignalMono' : undefined,
      fontSize: large ? 22.857 : 11.4285, foreground: '#bae9f5', background: '#102237',
      cursor: '#ffba50', backgroundOpacity: 0 });
    const [hidden, settle] = React.useState([]);
    const key = entry?.tabKey;
    const minimized = hidden.includes(key);
    function toggle() {
      if (!key) return;
      if (minimized) api.selectTab(entry.spaceKey, entry.tab.id);
      else settle(ids => [...ids, key]);
    }
    api.useLayoutCommand('desktop', toggle, 'ctrl-shift-f9');
    React.useLayoutEffect(() => {
      if (paneFocusRequest?.source === 'navigation') settle(ids => ids.filter(id => id !== key));
    }, [paneFocusRequest]);
    React.useEffect(() => {
      const live = new Set(helpers.listSpaces(world).flatMap(helpers.listTabs).map(tab => tab.tabKey));
      if (world.connected) settle(ids => ids.every(id => live.has(id)) ? ids : ids.filter(id => live.has(id)));
    }, [world]);
    const alert = world.terminals.find(t => ['blocked', 'done'].includes(helpers.statusTone(t.status)) &&
      (minimized || t.address !== api.getActiveAddress()) && helpers.findPaneByAddress(world, t.address));
    async function run() {
      const { tabId } = await api.action('tab.new', { spaceId: spaceEntry.space.id,
        machine: spaceEntry.machine, name: 'Run', argv: ['cmd.exe', '/k', 'echo Signal ready'] });
      api.selectTab(spaceEntry.key, tabId);
    }
    return html`<section className="signal" onKeyDown=${e => { if (e.key === "Escape") show(false); }}>
      <nav><${Badge} onFont=${onFont} /><strong style=${{fontFamily:"SignalMono, monospace"}}>${label}</strong>
        <button onClick=${toggle}>${minimized ? 'Restore' : 'Hide'}</button>
        <button onClick=${() => scale(!large)}>${large ? '1x' : '2x'}</button>
        <button onClick=${() => api.dispatchAction('pane.split:right')}>Split</button>
        <button onClick=${run}>Run</button>
        <button onClick=${() => show(!tools)}>Tools</button>
      </nav>
      <main>${!minimized && panes.filter(pane => !zoom || zoom === pane.id).map(pane =>
        html`<${Frame} key=${pane.id} entry=${entry} pane=${pane} />`)}</main>
      <nav>${alert && html`<button onClick=${() => api.focusTerminalAddress(alert.address)}>Agent alert</button>`}
        ${tabs.map(tab => html`<button key=${tab.tabKey} aria-pressed=${entry?.tabKey === tab.tabKey}
        onClick=${() => api.selectTab(tab.spaceKey, tab.tab.id)}>${tab.tab.name || tab.space.name}</button>`)}</nav>
      ${tools && html`<${Tool} name="Scratchpad" left=${36} top=${142} />`}
      ${tools && html`<${Tool} name="Checklist" left=${innerWidth - 258} top=${290} />`}
    </section>`;
  };
}
