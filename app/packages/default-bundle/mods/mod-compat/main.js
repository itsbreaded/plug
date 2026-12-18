import { choices } from './catalog.js';
import { settings } from './settings.js';
import { herdr, session } from './herdr.js';

// Recolor the guest's existing frame on focus. Frameless editors get an inset ring.
const guestStyles = `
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

let active, reloadActive;
function Panel({ ctx, placement, adapter }) {
  const { React: R } = ctx;
  const h = R.createElement;
  const [, refresh] = R.useReducer((n) => n + 1, 0);
  const [error, report] = R.useState('');
  const [mod, setMod] = R.useState(null);
  const {
    root = '',
    name = '',
    directory = '',
  } = choices(ctx).find((item) => item.root === placement.itemId) ?? {};
  const dock = R.useRef(placement.dock);
  dock.current = placement.dock;
  const folder = ctx.getSetting('folder', '').trim();
  const watch = ctx.getSetting('watch', false);
  ctx.api.useTheme();
  R.useEffect(() => {
    setMod(null);
    report('');
    if (!root) return;
    if (
      !/^(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)/.test(directory) ||
      !name ||
      name === '.' ||
      name === '..' ||
      /[\\/]/.test(name)
    ) {
      report('Invalid package path. Check Mod Compatibility settings.');
      return;
    }
    let current,
      candidate,
      timer,
      closed = false,
      busy = false,
      force = false,
      retry = false;
    async function replace(manual = false) {
      if (closed) return;
      // Upgrade a running poll to a manual reload without starting a second mount.
      if (manual) force = true;
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        if (current && !force && !retry) {
          let changed = false;
          for (const [file, source] of current.instance.files) {
            if (closed) return;
            if ((await ctx.host.readText(root + '/' + file)) !== source || force) {
              changed = true;
              break;
            }
          }
          if (!changed) return;
        }
        if (closed) return;
        if (current?.instance.dirty()) {
          report('Save drafts before reloading.');
          return;
        }
        // Keep the mounted session until the complete candidate is usable.
        candidate = session(refresh, report);
        const instance = await adapter(ctx, candidate, root, folder, { ...placement, dock });
        if (closed) return;
        candidate.check();
        instance.render();
        if (current?.instance.dirty()) throw Error('Save drafts before reloading.');
        current?.cx.dispose();
        current = { instance, cx: candidate };
        candidate = null;
        if (name === 'multiagent-git') active = instance;
        setMod(instance);
        retry = false;
        report('');
      } catch (error) {
        if (!closed) {
          retry = true;
          report(error.message || String(error));
        }
      } finally {
        candidate?.dispose();
        candidate = null;
        force = false;
        busy = false;
        if (!closed && watch) timer = setTimeout(replace, 5000);
      }
    }
    const reload = () => replace(true);
    reloadActive = reload;
    replace(true);
    return () => {
      closed = true;
      clearTimeout(timer);
      if (active === current?.instance) active = null;
      if (reloadActive === reload) reloadActive = null;
      candidate?.dispose();
      current?.cx.dispose();
    };
  }, [
    root,
    folder,
    watch,
    adapter,
    placement.spaceKey,
    placement.tabKey,
    placement.address,
    placement.machine,
  ]);
  if (!root) return null;
  let body,
    issue = error;
  try {
    body = mod?.render();
  } catch (e) {
    issue = e.message;
  }
  return h(
    'section',
    {
      'data-compat': name,
      style: { display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minWidth: 0 },
    },
    issue && h('div', { role: 'alert', style: { color: 'var(--plug-danger)', padding: 6 } }, issue),
    body,
    body && h('style', null, guestStyles),
  );
}
export default {
  commands: {
    'reload-active': {
      title: 'Reload active herdr mod',
      run() {
        if (!reloadActive) throw Error('Open a herdr mod first');
        return reloadActive();
      },
    },
    ...Object.fromEntries(
      ['find', 'repositories', 'next-repo', 'prev-repo', 'stage-all', 'unstage-all', 'commit'].map((name) => [
        name,
        {
          title: 'Files & Git · ' + name.replaceAll('-', ' '),
          run() {
            if (!active) throw Error('Open Files & Git first');
            active.command(name);
          },
        },
      ]),
    ),
  },
  panels: {
    'settings.plugin': { render: settings },
    compat: {
      slot: 'workspace.right',
      unframed: true,
      items(ctx) {
        const list = choices(ctx);
        return list.map(({ root, name, title, directory }) => {
          const label = name === 'multiagent-git' ? 'Files & Git' : title;
          const duplicate = list.some(
            (other) => other.root !== root && (other.title === title || other.name === name),
          );
          return {
            id: root,
            title: duplicate ? label + ' · ' + directory.split(/[\\/]/).filter(Boolean).pop() : label,
            detail: root,
          };
        });
      },
      render(ctx, placement) {
        return ctx.React.createElement(Panel, { ctx, placement, adapter: herdr });
      },
    },
  },
};
