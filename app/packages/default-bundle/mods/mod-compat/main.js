import { choices } from './catalog.js';
import { settings } from './settings.js';
import { herdr, session } from './herdr.js';

let active;
// Each adapter mounts a package and returns {title, render, files} for this tool.
function Panel({ ctx, placement, adapter }) {
  const { React: R } = ctx;
  const h = R.createElement;
  const reload = R.useRef(null);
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
    reload.current = () => replace(true);
    replace(true);
    return () => {
      closed = true;
      clearTimeout(timer);
      if (active === current?.instance) active = null;
      reload.current = null;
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
    placement.dock.header(
      h(
        R.Fragment,
        null,
        name === 'multiagent-git' &&
          h(
            'select',
            {
              style: { width: 122, maxWidth: '36%' },
              className: 'plug-select',
              'aria-label': 'Open mode',
              value: '',
              disabled: !mod,
              onChange: (e) => mod.openMode(e.target.value),
            },
            h('option', { value: '', disabled: true }, 'Open mode'),
            ...['Explorer', 'Source Control', 'Obsidian'].map((mode) => h('option', { key: mode }, mode)),
          ),
        h(
          'button',
          {
            className: 'plug-btn small',
            onClick: () => reload.current?.(),
            title: 'Reload ' + root + ' · Experimental · Changes are live',
          },
          'Reload',
        ),
      ),
    ),
    issue && h('div', { role: 'alert', style: { color: 'var(--plug-danger)', padding: 6 } }, issue),
    body,
  );
}
export default {
  commands: Object.fromEntries(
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
