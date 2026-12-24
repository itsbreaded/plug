import { forms, formCss, layerCss, dividerCss, navigationCss } from './generated/bundled-ui.js';
import { usePanelWindow } from './panel-window.js';
import { panelPlacement } from './panel-placement.js';
import { mount, session } from './view.js';

// Recolor the existing frame on focus. Frameless editors get an inset ring.
export const styles = `
@scope ([data-files-git]) { ${formCss} ${layerCss} ${dividerCss} ${navigationCss} }
[data-files-git] :focus-visible:not(.plug-input,.plug-btn,.plug-select,.plug-menu-item) { outline: 1px solid var(--plug-accent); outline-offset: -1px; }
[data-files-git] :is(input, textarea) { caret-color: var(--plug-accent); }
[data-files-git] :is(input, textarea)::placeholder { color: var(--plug-dim); opacity: 1; }
[data-files-git] ::selection { background-color: var(--plug-selected); }
[data-files-git] *, [data-files-git] { box-sizing: border-box; }
[data-files-git] [style*="border"]:has(> input:focus) { border-color: var(--plug-accent) !important; }
[data-files-git] [style*="border"] > input:focus { outline: none; }
[data-files-git] .fg-settings {
  position:absolute; top:38px; right:8px; width:min(370px, calc(100% - 16px)); max-height:calc(100% - 46px);
  overflow:auto; overscroll-behavior:contain; container-type:inline-size; z-index:10;
  border:1px solid var(--plug-border); border-radius:9px; background:var(--plug-raised);
  color:var(--plug-foreground); box-shadow:0 8px 26px var(--plug-shadow); font-size:13px;
}
@scope ([data-files-git]) {
.fg-settings :is(header, .fg-row, .fg-actions) { display:flex; align-items:center; gap:6px; }
.fg-settings :is(header, .fg-row) { justify-content:space-between; }
.fg-settings :is(header, section) { padding:11px 14px; }
.fg-settings section { border-top:1px solid var(--plug-border); }
.fg-settings section { display:grid; gap:9px; }
.fg-settings small { font-size:11px; line-height:1.5; color:var(--plug-muted); overflow-wrap:anywhere; user-select:text; }
.fg-settings :is(select, .plug-segments) { width:140px; max-width:100%; }
.fg-settings .plug-appearance-row { padding:0; min-height:0; border:0; }
@container (max-width:320px) {
  .fg-settings .fg-row { flex-direction:column; align-items:stretch; }
  .fg-settings :is(select, .plug-segments) { width:100%; }
}
}
@keyframes files-spin { to { transform: rotate(360deg); } }
[data-files-git] [style*="--fg-hover-background"]:hover { background: var(--fg-hover-background) !important; }
[data-files-git] [style*="--fg-hover-color"]:hover { color: var(--fg-hover-color) !important; }
[data-files-git] [style*="--fg-hover-border"]:hover { border-color: var(--fg-hover-border) !important; }
[data-files-git] [style*="--fg-active-background"]:active { background: var(--fg-active-background) !important; }
[data-files-git] [style*="--fg-active-color"]:active { color: var(--fg-active-color) !important; }
[data-files-git] [style*="--fg-active-border"]:active { border-color: var(--fg-active-border) !important; }
`;

export async function asset(path, binary) {
  const response = await fetch(new URL('./assets/' + path, import.meta.url));
  if (!response.ok) throw Error('Missing artwork: ' + path);
  if (!binary) return response.text();
  const data = await response.blob();
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(data);
  });
  return { code: 0, stdout: url.split(',')[1] };
}

export function plugin(id, views, standalone, palette = []) {
  const enabled = (name) => Object.hasOwn(views, name);
  const host = { current: null };
  const start = (ctx, cx, root, placement) => mount(ctx, cx, root, placement, {
    load: views[root.split('/').pop()],
    child: start,
    enabled,
    asset,
  });
  const Panel = viewPanel(id, start, host);
  return {
    palette,
    commands: Object.fromEntries(
      palette.map(({ command, title }) => [
        command,
        {
          title,
          run(ctx) {
            const action = command.slice(id.length + 1);
            if (!host.current || host.current.hidden) {
              if (!host.current && action.startsWith('browser-')) throw Error('Open Files & Git first');
              if (!ctx.views.openWorkspace(standalone) || !host.current) throw Error('Files & Git is unavailable');
              if (action === 'toggle') return host.current('focus');
            }
            host.current(action);
          },
        },
      ]),
    ),
    panels: Object.fromEntries(
      (standalone ? [standalone] : Object.keys(views)).map((name) => [
        name,
        {
          slot: standalone ? 'workspace.right' : id,
          searchIcon: 'file',
          unframed: true,
          keepMounted: true,
          restoreOnStartup: ctx => panelPlacement(ctx).open,
          render(ctx, placement) {
            return ctx.React.createElement(Panel, { ctx, name, placement });
          },
        },
      ]),
    ),
  };
}

// A layout slot owns a view. Only pane headers are bound to a specific terminal.
export function usePlacement(R, name, placement, instance, api) {
  const { spaceKey, machine, tabKey, address, paneId } = placement;
  const scope = placement.paneBound ? JSON.stringify([spaceKey, tabKey, paneId, address]) : Boolean(spaceKey);
  const target = R.useMemo(
    () => ({
      ...placement,
      props: { ...(name === 'win98' && !placement.props ? { role: 'desktop' } : {}), ...placement.props },
      dock: { current: placement.dock },
    }),
    [name, scope],
  );
  R.useLayoutEffect(() => {
    target.dock.current = placement.dock;
    Object.assign(target, { spaceKey, machine, tabKey, address, paneId });
    Object.assign(
      target.props,
      {
        pane: paneId,
        terminal: address,
        space: spaceKey,
        folder: placement.props
          ? placement.props.folder
          : api?.listSpaces().find((s) => s.key === spaceKey)?.space.folder,
      },
      placement.props,
    );
  });
  R.useLayoutEffect(() => {
    if (spaceKey) instance?.follow?.();
  }, [instance, spaceKey, machine, tabKey, address, paneId]);
  return target;
}

export function viewPanel(id, start, host) {
  return function Panel({ ctx, name, placement }) {
    const { React: R } = ctx,
      h = R.createElement;
    const [, refresh] = R.useReducer((n) => n + 1, 0);
    const [startFailed, setStartFailed] = R.useState(false);
    const [view, setView] = R.useState(null);
    const target = usePlacement(R, name, placement, view, ctx.api);
    const child = usePanelWindow(ctx, host, target, view, placement.dock?.hidden);
    ctx.api.useTheme();
    const world = ctx.api.useWorld();
    const listLimit = ctx.getSetting('listLimit');
    const folderLimit = ctx.getSetting('folderLimit');
    const vaults = ctx.getSetting('vaults');
    const markdownMode = ctx.getSetting('markdownMode');
    R.useEffect(() => {
      view?.settingsChanged(markdownMode);
    }, [view, listLimit, folderLimit, vaults, markdownMode]);
    const replaced = view?.replaced(world) ?? false;
    const [generation, restart] = R.useReducer(n => n + 1, 0);
    R.useLayoutEffect(() => {
      if (replaced) restart();
    }, [replaced]);
    R.useEffect(() => {
      setView(null);
      setStartFailed(false);
      if (!target.spaceKey) return;
      // A failing watcher can retry every tick. Report one notice per burst.
      let lastFailure;
      const cx = session(refresh, (message, error) => {
        const now = Date.now();
        const repeated = lastFailure?.message === message && now - lastFailure.time < 5000;
        lastFailure = { message, time: now };
        if (repeated) return;
        ctx.log(error?.stack || message);
        ctx.notify('Files & Git could not finish an action', 'Refresh to check what changed before trying again.', 'error');
      });
      start(ctx, cx, id + '/' + name, target).then(
        (instance) => {
          if (!cx.stopped) setView(instance);
        },
        (e) => {
          if (cx.stopped) return;
          ctx.log(e?.stack || String(e));
          setStartFailed(true);
        },
      );
      return () => cx.dispose();
    }, [ctx, name, target, generation]);
    let body, renderError;
    try {
      if (!replaced) body = view?.render();
    } catch (e) {
      renderError = e?.stack || String(e);
    }
    R.useEffect(() => {
      if (renderError) ctx.log(renderError);
    }, [renderError]);
    if (renderError || startFailed) {
      const { Button } = forms(R);
      body = h('div', { role: 'alert', style: { padding: 16 } },
        h('p', null, startFailed ? 'Files & Git could not open.' : 'Files & Git could not display this view.'),
        h(Button, { onClick: () => startFailed ? restart() : refresh() }, 'Try again'));
    }
    const panel = h(
      'section',
      {
        'data-files-git': name,
        style: {
          display: 'flex',
          position: 'relative',
          flexDirection: 'column',
          height: '100%',
          width: '100%',
          minWidth: 0,
        },
      },
      !placement.spaceKey && !child && placement.dock?.header?.(null),
      placement.spaceKey ? body : h('div', {
        role: 'status', style: { padding: 16, color: 'var(--plug-dim)' },
      }, 'Files & Git will resume when a Space is available.'),
      h('style', null, styles),
    );
    return child ? ctx.createPortal(panel, child.document.body) : panel;
  };
}
