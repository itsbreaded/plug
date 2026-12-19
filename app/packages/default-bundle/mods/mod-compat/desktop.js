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

// Launch recipes from herdr-app defaults/programs.json, revision 11ca88ff.
const programs = [
  ['claude', 'Claude Code'],
  ['codex', 'Codex', 'codex', '--no-daemon'],
  ['pi', 'Pi'],
  ['pig', 'PiG'],
  ['opencode', 'OpenCode'],
  ['cursor', 'Cursor', 'agent'],
  ['copilot', 'Copilot'],
  ['amp', 'Amp'],
  ['grok', 'Grok'],
  ['dsh-tui', 'DeepSeek Harness'],
  ['goose', 'goose'],
  ['antigravity', 'Antigravity', 'agy'],
  ['kimi', 'Kimi'],
  ['kiro', 'Kiro', 'kiro-cli'],
  ['hermes', 'Hermes'],
  ['qoder', 'Qoder', 'qodercli'],
  ['crush', 'Crush'],
  ['gemini', 'Gemini'],
  ['omp', 'oh-my-pi'],
];
const discovery = new WeakMap();
export async function discoverAgents(ctx, on, verifyCore) {
  if (on) await verifyCore();
  const key = JSON.stringify([ctx.api.getState().world.coreId, on ?? null]);
  const cache = discovery.get(ctx) ?? new Map();
  discovery.set(ctx, cache);
  const prior = cache.get(key);
  if (prior && prior.until > Date.now()) return prior.promise;
  const probe = async () => {
    const names = programs.map(([key, , executable]) => executable ?? key);
    const posix = [
      'sh',
      '-lc',
      'for name in ' +
        names.join(' ') +
        '; do if command -v "$name" >/dev/null 2>&1; then echo "$name"; fi; done',
    ];
    const windows = [
      'powershell.exe',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "foreach ($name in '" +
        names.join("','") +
        "') { if (Get-Command $name -CommandType Application,ExternalScript -ErrorAction SilentlyContinue) { $name } }; exit 0",
    ];
    const run = ([file, ...args]) =>
      on
        ? ctx.host.run('hc', ['exec', '--on', on, '--timeout', '15', '--', file, ...args], undefined, 20000)
        : ctx.host.run(file, args, undefined, 15000);
    let result = await run(!on && globalThis.navigator?.platform?.startsWith('Win') ? windows : posix);
    if (on && result.code && /"spawn_failed"/.test(result.stderr)) result = await run(windows);
    if (result.code) throw Error(result.stderr || 'Could not check installed agents');
    const found = new Set(result.stdout.split(/\s+/));
    return programs.map(([key, name, executable = key, ...args]) => ({
      key,
      name,
      icon: 'icons/' + key + '.svg',
      run: [executable, ...args],
      installed: found.has(executable),
    }));
  };
  const record = { until: Date.now() + 60000, promise: probe() };
  cache.set(key, record);
  record.promise.catch(() => {
    if (cache.get(key) === record) cache.delete(key);
  });
  return record.promise;
}

export function desktop(ctx, cx, workspace, placement, props, storage, verifyCore) {
  const { api } = ctx;
  const settings = () => api.getState().settings ?? {};
  const terminals = () =>
    (api.getState().world.terminals ?? []).map((t) => ({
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
      return discoverAgents(ctx, on, verifyCore);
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

export function helperAction(api, cmd, args, peek) {
  const { world } = api.getState();
  const address = args.terminal;
  const t = world.terminals.find((item) => item.address === address);
  if (!world.connected || !t?.parent || t.state !== 'live') throw Error('Helper unavailable');
  const bound = api.locatePane(address);
  if (cmd === 'terminal.peek') {
    if (bound) return api.focusPane(bound.spaceKey, bound.tabId, bound.paneId);
    return peek({ address, parent: t.parent, created: t.created_ms, core: world.coreId });
  }
  const park = cmd === 'terminal.park';
  if (park !== !!bound) throw Error('Helper placement changed');
  const activeAddress = api.getActiveAddress();
  const active = activeAddress ? api.locatePane(activeAddress) : null;
  const entries = api.listSpaces().filter((e) => e.machine === (t.machine ?? null));
  const parent = api.locatePane(t.parent);
  const entry = bound
    ? entries.find((e) => e.key === bound.spaceKey)
    : (entries.find((e) => e.key === active?.spaceKey) ??
      entries.find((e) => e.key === parent?.spaceKey) ??
      entries[0]);
  const place = args.place ?? 'tab';
  if (!entry || (!park && place !== 'tab' && entry.key !== active?.spaceKey))
    throw Error('Select a Space on the helper machine first');
  return api
    .action(cmd, {
      address,
      parent: t.parent,
      created_ms: t.created_ms,
      coreId: world.coreId,
      machine: entry.machine,
      spaceId: entry.space.id,
      place,
      tabId: bound?.tabId ?? active?.tabId,
      paneId: bound?.paneId ?? active?.paneId,
      anchor: activeAddress?.split('/').pop(),
    })
    .then((result) => {
      if (!result.refreshed) throw Error('Waiting for workspace refresh');
      if (park) {
        if (parent) api.focusPane(parent.spaceKey, parent.tabId, parent.paneId);
      } else api.focusPane(entry.key, result.tabId, result.paneId);
    });
}

export function dispatch(api, workspace, cmd, args, peek) {
  if (['terminal.peek', 'terminal.keep', 'terminal.park'].includes(cmd))
    return helperAction(api, cmd, args, peek);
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
  if (cmd === 'tab.move' && entry) {
    const tabs = entry.space.tabs;
    const id = args.id ?? current.tabs.find((t) => t.active)?.id;
    const from = tabs.findIndex((t) => entry.key + '::' + t.id === id);
    const to =
      args.by === 1 || args.by === -1 ? (from + args.by + tabs.length) % tabs.length : args.index - 1;
    if (from < 0 || !Number.isInteger(to) || !tabs[to]) throw Error('Invalid tab move');
    if (from === to) return;
    return api.action(cmd, {
      machine: entry.machine,
      spaceId: entry.space.id,
      tabId: tabs[from].id,
      targetId: tabs[to].id,
      position: from < to ? 'after' : 'before',
    });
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
  if (['pane.focus', 'pane.split', 'pane.zoom', 'pane.close'].includes(cmd) && (args.pane || args.terminal)) {
    const choices = workspace
      .panes()
      .filter(
        (p) => (!args.pane || p.pane === args.pane) && (!args.terminal || p.terminal === args.terminal),
      );
    if (choices.length !== 1) throw Error('Missing or ambiguous pane');
    const pane = choices[0];
    const source = entries.find((e) => e.key === pane.space);
    const tab = source?.space.tabs.find((t) => source.key + '::' + t.id === pane.tab);
    if (!tab) throw Error('Pane no longer available');
    if (cmd === 'pane.focus') return api.focusPane(source.key, tab.id, pane.pane);
    if (cmd === 'pane.zoom') return api.toggleZoom(source.key, tab.id, pane.pane);
    const target = { machine: source.machine, spaceId: source.space.id, tabId: tab.id, paneId: pane.pane };
    if (cmd === 'pane.close') return api.action(cmd, target);
    return api.action(cmd, { ...target, direction: args.direction }).then((result) => {
      if (result.refreshed) api.focusPane(source.key, tab.id, result.paneId);
    });
  }
  if (cmd === 'space.new') return api.spaceNew({ ...args, machine: args.machine || null });
  if (cmd === 'tab.select') {
    const index = current?.tabs.findIndex((t) => t.id === args.id);
    if (index >= 0) return api.dispatchAction('tab.select:' + (index + 1));
  }
  if (cmd === 'tab.new' && (!args.space || args.space === current?.id)) {
    if (!args.argv && !args.folder) return api.dispatchAction('tab.new');
    const target = entry;
    if (target)
      return api
        .action('tab.new', {
          machine: target.machine,
          spaceId: target.space.id,
          argv: args.argv,
          folder: args.folder,
        })
        .then((result) => {
          if (args.focus !== false && result.refreshed)
            api.focusPane(target.key, result.tabId, result.paneId);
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
