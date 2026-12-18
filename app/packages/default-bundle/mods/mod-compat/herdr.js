import { controls } from './gpui.js';
import { loadGraph } from './modules.js';

export function session(redraw, report) {
  let stopped = false;
  const timers = new Set();
  function schedule(ms, fn, repeat = false) {
    if (stopped) return;
    const id = (repeat ? setInterval : setTimeout)(() => {
      if (!repeat) timers.delete(id);
      cx.invoke(fn);
    }, ms);
    timers.add(id);
    return {
      cancel() {
        clearTimeout(id);
        timers.delete(id);
      },
    };
  }
  const cx = {
    notify() {
      if (!stopped) redraw();
    },
    invoke(fn, value, event) {
      if (stopped || !fn) return;
      const task = Object.create(cx);
      task.stop_propagation = () => {
        event?.stopPropagation();
        event?.preventDefault();
      };
      try {
        Promise.resolve(fn(value, task)).catch(cx.error);
      } catch (e) {
        cx.error(e);
      }
    },
    error(e) {
      if (!stopped) report(e.message || String(e));
    },
    spawn(fn) {
      schedule(0, () => fn(cx));
    },
    timer: {
      every: (ms, fn) => schedule(ms, () => fn(cx), true),
      after: (ms, fn) => schedule(ms, () => fn(cx)),
    },
    sleep: (ms) => new Promise((resolve) => schedule(ms, resolve)),
    write_to_clipboard: (text) => navigator.clipboard.writeText(text),
    dispose() {
      stopped = true;
      for (const id of timers) clearTimeout(id);
      timers.clear();
    },
    check() {
      if (stopped) throw Error('Mod unloaded');
    },
  };
  return cx;
}

function palette(t) {
  return {
    ...t,
    canvas: t.background,
    popover: t.raised,
    ansi1: t.danger,
    ansi2: t.done,
    ansi3: t.warning,
    ansi4: t.accent,
    ansi5: t.working,
    solid: t.accent,
    solid_foreground: t.background,
  };
}

export async function herdr(ctx, cx, root, folder, placement) {
  const read = async (path) => {
    cx.check();
    const source = await ctx.host.readText(root + '/' + path);
    cx.check();
    return source;
  };
  const files = new Map([['mod.json', await read('mod.json')]]);
  const manifest = JSON.parse(files.get('mod.json'));
  if (manifest.title != null && typeof manifest.title !== 'string')
    throw Error('Expected a text title in mod.json');
  const prefix = 'compat:' + root + ':';
  const storage = {
    getItem: (k) => localStorage.getItem(prefix + k),
    setItem: (k, v) => {
      cx.check();
      localStorage.setItem(prefix + k, v);
    },
  };
  const unsupported = (name) => () => {
    throw Error('Unsupported in herdr adapter: ' + name);
  };
  const local = (on) => {
    cx.check();
    if (on) throw Error('Remote operations are unsupported');
  };
  const tab = placement.tabKey || 'local';
  if (!folder && placement.machine)
    throw Error('Remote workspaces are unsupported. Set a local working directory.');
  if (folder && !/^(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)/.test(folder))
    throw Error('Choose an absolute local working directory.');
  const space = {
    id: placement.spaceKey || 'local',
    machine: null,
    active: true,
    tabs: [{ id: tab, active: true }],
  };
  function cwd() {
    if (folder) return folder;
    const entry = ctx.api.listSpaces().find((s) => s.key === placement.spaceKey);
    local(entry?.machine || placement.machine);
    return entry?.terminals.find((t) => t.address === placement.address)?.cwd || entry?.space.folder;
  }
  const api = {
    checking: () => false,
    window: () => ({
      active: true,
      visible: true,
      platform: navigator.platform.startsWith('Win') ? 'windows' : 'linux',
    }),
    layout: () => ({ id: 'main', children: [{ id: 'multiagent-git-panel', hidden: false }] }),
    spaces: () => [{ ...space, folder: cwd() }],
    panes: () => [],
    focused: () => null,
    machines: () => [],
    settings: () => ({ zoom: 1, font_family: 'monospace' }),
    theme: () => palette(ctx.api.getState().theme),
    shared: (key) => JSON.parse(storage.getItem('shared:' + key) || 'null'),
    setShared: (key, value) => storage.setItem('shared:' + key, JSON.stringify(value ?? null)),
    exec: async (file, args, { cwd: dir, on, stdin, input } = {}) => {
      local(on);
      if (stdin != null || input != null) throw Error('Process input unsupported');
      return ctx.host.run(file, args, dir);
    },
    readTextFile: async (path, options) => {
      local(options?.on);
      return ctx.host.readText(path);
    },
    writeTextFile: unsupported('text saves'),
    appHome: unsupported('temporary files'),
    notify: (title, body) => {
      cx.check();
      ctx.notify(String(title), body);
    },
    nextCommand: () => new Promise(() => {}),
    // Files & Git falls back to its own refresh interval when watching is unavailable.
    watchFolder: unsupported('watchFolder'),
    pickFolder: unsupported('pickFolder'),
    run: (cmd) => cx.error(Error('Unsupported action: ' + cmd)),
    openOverlay: unsupported('overlay'),
  };
  const icons = new Map();
  function icon(path) {
    const file = path.split('/').pop();
    if (!icons.has(path)) {
      const fallback = {
        'git-compare.svg': '⇄',
        'chevron-left.svg': '‹',
        'file.svg': '▯',
        'file-text.svg': '▤',
        'files.svg': '▤',
        'x.svg': '×',
        'chevron-down.svg': '⌄',
        'chevron-right.svg': '›',
        'folder.svg': '▰',
        'plus.svg': '+',
        'minus.svg': '−',
        'zoom.svg': '□',
        'spinner.svg': '…',
        'git-branch.svg': '⑂',
      };
      icons.set(path, fallback[file] || '·');
      if (/^mods\/[\w-]+\/[\w-]+\.svg$/.test(path)) {
        ctx.host
          .readText(root.slice(0, root.lastIndexOf('/')) + path.slice(4))
          .then((svg) => {
            const url = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
            icons.set(
              path,
              ctx.React.createElement('span', {
                style: {
                  display: 'block',
                  width: '100%',
                  height: '100%',
                  background: 'currentColor',
                  mask: url + ' center / contain no-repeat',
                },
              }),
            );
            cx.notify();
          })
          .catch(() => {});
      }
    }
    return icons.get(path);
  }
  const ui = controls(ctx.React, cx, icon);

  const View = await loadGraph(
    async (file) => {
      const source = await read(file);
      files.set(file, source);
      return source;
    },
    {
      herdr: api,
      'gpui-kit': ui.kit,
      'gpui-base': ui.base,
      storage,
      crypto: { randomUUID: () => crypto.randomUUID() },
      'fs/promises': Object.fromEntries(
        ['readFile', 'writeFile', 'unlink', 'mkdir'].map((k) => [k, unsupported('fs.' + k)]),
      ),
    },
  );
  cx.check();
  if (typeof View !== 'function') throw Error('Expected a default View class in main.js');
  const view = new View();
  view.init?.({}, cx);
  return { title: manifest.title, render: () => ui.render(view.render(cx)), files };
}
