import { mount, session } from './view.js';

// Recolor the existing frame on focus. Frameless editors get an inset ring.
export const styles = `
[data-compat] :focus-visible { outline: 1px solid var(--plug-accent); outline-offset: -1px; }
[data-compat] :is(input, textarea) { caret-color: var(--plug-accent); }
[data-compat] :is(input, textarea)::placeholder { color: var(--plug-dim); opacity: 1; }
[data-compat] ::selection { background-color: var(--term-selection-bg); }
[data-compat] :is(input, textarea)[data-compat-frame]:focus,
[data-compat] [data-compat-frame]:has(> :is(input, textarea):focus) {
  border-color: var(--plug-accent) !important;
}
[data-compat] :is(input, textarea)[data-compat-frame]:focus,
[data-compat] [data-compat-frame] > :is(input, textarea):focus { outline: none; }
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

export function plugin(id, views, standalone, resumeHome) {
  const enabled = (name) => Object.hasOwn(views, name);
  const start = (ctx, cx, root, placement) =>
    mount(ctx, cx, root, placement, {
      create: views[root.split('/').pop()],
      child: start,
      enabled,
      asset,
      resumeHome,
      missing: (name) => 'Missing imported dialog: ' + name,
    });
  const Panel = viewPanel(id, start);
  return {
    panels: Object.fromEntries(
      (standalone ? [standalone] : Object.keys(views)).map((name) => [
        name,
        {
          slot: standalone ? 'workspace.right' : id,
          unframed: true,
          render(ctx, placement) {
            return ctx.React.createElement(Panel, { ctx, name, placement });
          },
        },
      ]),
    ),
  };
}

// Files & Git owns its directory cache and pending tasks across navigation.
// Other guests still receive a fresh session for each placement.
export function usePlacement(R, name, placement, instance) {
  const { spaceKey, machine, tabKey, address, paneId } = placement;
  const follows = name === 'multiagent-git';
  const scope = follows ? Boolean(spaceKey) : JSON.stringify([spaceKey, machine, tabKey, address]);
  const target = R.useMemo(() => ({ ...placement, dock: { current: placement.dock } }), [name, scope]);
  R.useLayoutEffect(() => {
    target.dock.current = placement.dock;
    Object.assign(target, { spaceKey, machine, tabKey, address, paneId, props: placement.props });
  });
  R.useLayoutEffect(() => {
    if (follows && spaceKey) instance?.follow?.();
  }, [instance, follows, spaceKey, machine, tabKey, address, paneId]);
  return target;
}

export function viewPanel(id, start) {
  return function Panel({ ctx, name, placement }) {
    const { React: R } = ctx,
      h = R.createElement;
    const [, refresh] = R.useReducer((n) => n + 1, 0);
    const [error, report] = R.useState('');
    const [view, setView] = R.useState(null);
    const target = usePlacement(R, name, placement, view);
    ctx.api.useTheme();
    ctx.api.useWorld();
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
    }, [ctx, name, target]);
    let body,
      issue = error;
    try {
      body = view?.render();
    } catch (e) {
      issue = e.message;
    }
    return h(
      'section',
      {
        'data-compat': name,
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
