import { herdr, session } from './herdr.js';

let active;
// Each adapter mounts a package and returns {title, render, files} for this tab.
function Panel({ ctx, placement, adapter }) {
  const { React: R } = ctx;
  const h = R.createElement;
  const [revision, reload] = R.useReducer((n) => n + 1, 0);
  const [, refresh] = R.useReducer((n) => n + 1, 0);
  const [error, report] = R.useState('');
  const [mod, setMod] = R.useState(null);
  const directory = ctx
    .getSetting('directory', '')
    .trim()
    .replace(/[\\/]+$/, '');
  const name = ctx.getSetting('package', 'multiagent-git').trim();
  const folder = ctx.getSetting('folder', '').trim();
  const watch = ctx.getSetting('watch', false);
  const root = directory + '/' + name;
  ctx.api.useTheme();
  R.useEffect(() => {
    setMod(null);
    report('');
    if (!/^(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)/.test(directory) || !/^[\w-]+$/.test(name)) {
      report(
        'Set an absolute trusted mods directory and package name in Settings → Plugins → Mod Compatibility.',
      );
      return;
    }
    const cx = session(refresh, report);
    adapter(ctx, cx, root, folder, placement)
      .then((instance) => {
        cx.check();
        active = instance;
        setMod(instance);
        if (watch) {
          const poll = async () => {
            for (const [file, source] of instance.files) {
              cx.check();
              if ((await ctx.host.readText(root + '/' + file)) !== source) {
                cx.check();
                if (instance.dirty()) {
                  report('Mod changed. Save drafts before reloading.');
                  cx.timer.after(5000, poll);
                  return;
                }
                reload();
                return;
              }
            }
            cx.timer.after(5000, poll);
          };
          cx.timer.after(5000, poll);
        }
      })
      .catch((error) => {
        cx.error(error);
        cx.dispose();
      });
    return () => {
      active = null;
      cx.dispose();
    };
  }, [root, folder, watch, adapter, placement.spaceKey, placement.tabKey, placement.address, revision]);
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
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 8, padding: 4 } },
      h(
        'button',
        {
          className: 'plug-btn small',
          onClick: () => (mod?.dirty() ? report('Save drafts before reloading.') : reload()),
          title: root,
        },
        'Reload',
      ),
      h(
        'span',
        { className: 'plug-hint', title: root },
        (mod?.title || name) + ' · Experimental · Saves and Git actions are live · Save before leaving',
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
          if (!active) throw Error('Open the Mod Compatibility tab first');
          active.command(name);
        },
      },
    ]),
  ),
  settings: [
    { key: 'directory', label: 'Trusted herdr mods directory', type: 'string', default: '' },
    { key: 'package', label: 'Package folder', type: 'string', default: 'multiagent-git' },
    {
      key: 'folder',
      label: 'Local working directory (blank follows workspace)',
      type: 'string',
      default: '',
    },
    { key: 'watch', label: 'Reload changed JavaScript every five seconds', type: 'boolean', default: false },
  ],
  panels: {
    compat: {
      slot: 'workspace.tab',
      title: 'Mod Compatibility',
      render(ctx, placement) {
        return ctx.React.createElement(Panel, { ctx, placement, adapter: herdr });
      },
    },
  },
};
