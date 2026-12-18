// Herdr's browser-like globals are private to each mounted guest.
const selections = new WeakMap();
export function browser(ctx, cx, ui, directory) {
  const paint_path = (clipPath, background) =>
    ui.kit.div().css({ clipPath, background, pointerEvents: 'none' });
  const window = Object.create(globalThis.window ?? null, { paint_path: { value: paint_path } });
  // A settings overlay and its parent can read the same picker result. Never persist file contents.
  if (!selections.has(ctx)) selections.set(ctx, new Map());
  const folders = selections.get(ctx);
  if (!folders.has(directory)) folders.set(directory, new Map());
  const selected = folders.get(directory);
  return {
    globals: Object.create(globalThis, { window: { value: window } }),
    async fetch(url, options = {}) {
      cx.check();
      const { method, headers, body } = options;
      if (body != null && typeof body !== 'string') throw Error('Binary upload unsupported');
      const response = await ctx.host.request({ url: String(url), method, headers, body });
      cx.check();
      return new Response([204, 205, 304].includes(response.status) ? null : response.body, {
        status: response.status,
        headers: response.headers,
      });
    },
    selected,
    pickFiles({ multiple = false } = {}) {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = multiple;
        input.oncancel = () => resolve([]);
        input.onchange = () =>
          resolve(
            Array.from(input.files, (file) => {
              const path = 'selected://' + crypto.randomUUID() + '/' + file.name;
              selected.set(path, file);
              return path;
            }),
          );
        input.click();
      });
    },
  };
}

export function desktop(ctx, cx, workspace, placement, props, storage, verifyCore) {
  const { api } = ctx;
  const settings = () => api.getState().settings ?? {};
  const terminals = () =>
    placement.localOnly
      ? []
      : (api.getState().world.terminals ?? []).map((t) => ({
          ...t.raw,
          ...t,
          app: t.status?.app,
          status: t.status?.state ?? null,
          program: t.raw?.program ?? (t.status?.app ? { name: t.status.app, agent: true } : null),
        }));
  const orderKey = 'agentOrder';
  const order = () => JSON.parse(storage.getItem(orderKey) || '[]');
  return {
    props: () => props,
    placement: () => ({ edge: 'right', ...props.placement }),
    home: () => api.userHome?.() ?? '',
    terminals,
    layoutOptions: () => ({ sidebar_button: 'hide', ...settings().layoutOptions }),
    layouts: () => [{ id: 'default', name: 'Default' }],
    updates: () => ({ app: api.getState().world.update ?? {}, mode: 'manual' }),
    keys: () =>
      Object.entries(settings().keybindings ?? {}).flatMap(([action, keys]) => ({
        section: 'global',
        action,
        keys: Array.isArray(keys) ? keys.join(', ') : String(keys),
      })),
    agents: () => {
      const ids = order();
      const rank = (a) => (ids.includes(a.address) ? ids.indexOf(a.address) : ids.length);
      return workspace.agents().sort((a, b) => rank(a) - rank(b));
    },
    setAgentOrder(ids) {
      storage.setItem(orderKey, JSON.stringify(ids));
    },
    async knownAgents({ on } = {}) {
      const available = new Map();
      for (const terminal of terminals()) {
        const app = terminal.app;
        if (app && terminal.argv?.length && (terminal.machine ?? null) === (on || null))
          available.set(app, { key: app, name: app, run: [terminal.argv[0]] });
      }
      return [...available.values()];
    },
    async hc(args) {
      await verifyCore();
      cx.check();
      return ctx.host.run('hc', args);
    },
    async playSound(path) {
      if (!/^mods\/[\w-]+\/sounds\/[\w.-]+\.mp3$/.test(path)) throw Error('Invalid sound path');
      const res = placement.asset
        ? await placement.asset(path, true)
        : await ctx.host.run('node', [
            '-e',
            "process.stdout.write(require('fs').readFileSync(process.argv[1]).toString('base64'))",
            placement.directory + '/' + path.slice(5),
          ]);
      cx.check();
      if (res.code) throw Error('Unable to read sound');
      const bytes = Uint8Array.from(atob(res.stdout), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      const audio = new Audio(url);
      const release = () => URL.revokeObjectURL(url);
      audio.onended = release;
      audio.onerror = release;
      await audio.play().catch(release);
    },
  };
}

export function dispatch(api, workspace, cmd, args) {
  const spaces = workspace.spaces();
  const current = spaces.find((s) => s.active);
  const entries = api.listSpaces();
  const entry = entries.find((item) => item.key === current?.id);
  if (cmd === 'space.move') {
    const source = entries.find((item) => item.key === args.id);
    const target = entries[args.index - 1];
    if (source && target && source.machine === target.machine)
      return api.action(cmd, {
        machine: source.machine,
        spaceId: source.space.id,
        targetId: target.space.id,
        position: entries.indexOf(source) < args.index - 1 ? 'after' : 'before',
      });
  }
  if (cmd === 'space.close' && args.confirmed) {
    const source = entries.find((item) => item.key === args.id);
    if (source) return api.action(cmd, { machine: source.machine, spaceId: source.space.id });
  }
  if (['tab.rename', 'tab.close'].includes(cmd) && entry) {
    const tab = entry.space.tabs.find((item) => entry.key + '::' + item.id === args.id);
    if (tab && (cmd === 'tab.close' || typeof args.name === 'string'))
      return api.action(cmd, {
        machine: entry.machine,
        spaceId: entry.space.id,
        tabId: tab.id,
        name: args.name,
      });
  }
  if (cmd === 'terminal.pin' && args.terminal)
    return api.action(cmd, { address: args.terminal, pinned: args.pinned });
  if (cmd === 'pane.focus' && args.pane && args.pane === workspace.focused()?.pane) return;
  if (cmd === 'pane.close' && args.pane && entry) {
    const pane = workspace.panes().find((p) => p.pane === args.pane && p.space === entry.key);
    const tab = entry.space.tabs.find((t) => entry.key + '::' + t.id === pane?.tab);
    if (tab)
      return api.action(cmd, {
        machine: entry.machine,
        spaceId: entry.space.id,
        tabId: tab.id,
        paneId: pane.pane,
      });
  }
  if (cmd === 'space.select' && spaces.some((s) => s.id === args.id)) return api.selectSpace(args.id);
  if (cmd === 'space.new') return api.spaceNew({ ...args, machine: args.machine || null });
  if (cmd === 'tab.select') {
    const index = current?.tabs.findIndex((t) => t.id === args.id);
    if (index >= 0) return api.dispatchAction('tab.select:' + (index + 1));
  }
  if (cmd === 'tab.new' && (!args.space || args.space === current?.id)) {
    if (!args.argv && !args.folder) return api.dispatchAction('tab.new');
    const target = entry;
    if (target)
      return api.action('tab.new', {
        machine: target.machine,
        spaceId: target.space.id,
        argv: args.argv,
        folder: args.folder,
      });
  }
  if (
    ['app.palette', 'app.settings', 'app.help', 'tab.next', 'tab.prev', 'space.next', 'space.prev'].includes(
      cmd,
    )
  )
    return api.dispatchAction(cmd);
  if (['pane.zoom', 'pane.split'].includes(cmd) && (!args.pane || args.pane === workspace.focused()?.pane))
    return api.dispatchAction(cmd + (args.direction ? ':' + args.direction : ''), args);
  throw Error('Unsupported action or unavailable target: ' + cmd);
}
