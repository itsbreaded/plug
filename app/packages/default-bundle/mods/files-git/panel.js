import { mount, session } from './view.js';

// Recolor the existing frame on focus. Frameless editors get an inset ring.
export const styles = `
[data-files-git] :focus-visible { outline: 1px solid var(--plug-accent); outline-offset: -1px; }
[data-files-git] :is(input, textarea) { caret-color: var(--plug-accent); }
[data-files-git] :is(input, textarea)::placeholder { color: var(--plug-dim); opacity: 1; }
[data-files-git] ::selection { background-color: var(--term-selection-bg); }
[data-files-git] *, [data-files-git] { box-sizing: border-box; }
[data-files-git] [style*="border"]:has(> input:focus) { border-color: var(--plug-accent) !important; }
[data-files-git] [style*="border"] > input:focus { outline: none; }
@keyframes files-spin { to { transform: rotate(360deg); } }
[data-files-git] [style*="--fg-hover-background"]:hover { background: var(--fg-hover-background) !important; }
[data-files-git] [style*="--fg-hover-color"]:hover { color: var(--fg-hover-color) !important; }
[data-files-git] [style*="--fg-hover-border"]:hover { border-color: var(--fg-hover-border) !important; }
[data-files-git] [style*="--fg-active-background"]:active { background: var(--fg-active-background) !important; }
[data-files-git] [style*="--fg-active-color"]:active { color: var(--fg-active-color) !important; }
[data-files-git] [style*="--fg-active-border"]:active { border-color: var(--fg-active-border) !important; }
`;

async function asset(path, binary) {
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
  const mounted = new Map();
  const start = async (ctx, cx, root, placement) => {
    const instance = await mount(ctx, cx, root, placement, {
      load: views[root.split('/').pop()],
      child: start,
      enabled,
      asset,
    });
    if (!cx.stopped && !placement.depth) {
      const name = root.split('/').pop();
      const copies = mounted.get(name) ?? new Set();
      mounted.set(name, copies);
      const copy = { instance, placement };
      copies.add(copy);
      const cleanup = cx.cleanup;
      cx.cleanup = () => {
        copies.delete(copy);
        cleanup?.();
      };
    }
    return instance;
  };
  const Panel = viewPanel(id, start);
  return {
    palette,
    commands: Object.fromEntries(
      palette.map(({ command, title }) => [
        command,
        {
          title,
          run(ctx) {
            const name = command.slice(0, command.lastIndexOf('.'));
            const copies = [...(mounted.get(name) ?? [])];
            const active = ctx.api.getActiveAddress();
            const target =
              copies.find((c) => c.placement.paneBound && c.placement.address === active) ??
              copies.find((c) => !c.placement.paneBound && !c.placement.props?.background);
            if (!target) throw Error('Open Files & Git first');
            target.instance.command(command.slice(name.length + 1));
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

export function viewPanel(id, start) {
  return function Panel({ ctx, name, placement }) {
    const { React: R } = ctx,
      h = R.createElement;
    const [, refresh] = R.useReducer((n) => n + 1, 0);
    const [error, report] = R.useState('');
    const [view, setView] = R.useState(null);
    const target = usePlacement(R, name, placement, view, ctx.api);
    ctx.api.useTheme();
    const world = ctx.api.useWorld();
    const replaced = view?.replaced(world) ?? false;
    const [generation, restart] = R.useReducer(n => n + 1, 0);
    R.useLayoutEffect(() => {
      if (replaced) restart();
    }, [replaced]);
    R.useEffect(() => {
      setView(null);
      report('');
      if (!target.spaceKey) return;
      const cx = session(refresh, report);
      start(ctx, cx, id + '/' + name, target).then(
        (instance) => {
          if (!cx.stopped) setView(instance);
        },
        (e) => {
          if (!cx.stopped) report(e.message);
        },
      );
      return () => cx.dispose();
    }, [ctx, name, target, generation]);
    let body,
      issue = error;
    try {
      if (!replaced) body = view?.render();
    } catch (e) {
      issue = e.message;
    }
    return h(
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
      issue && h('div', { role: 'alert', style: { color: 'var(--plug-danger)' } }, issue),
      body,
      h('style', null, styles),
    );
  };
}
