// Preserve the active Space and machine identity in guest snapshots. Never let a peer path fall through to a local process.
export function workspace(api, placement) {
  // A machine name can be reassigned. Bind each open workspace to the
  // identity behind the alias, retaining it across transient disconnects.
  const peers = new Map();
  const connectedId = (on, world = api.getState().world) => world.machines
    .find(machine => machine.name === on && machine.connected)?.raw?.id;
  function remember(on) {
    const id = connectedId(on);
    if (id && !peers.has(on)) peers.set(on, id);
    return id;
  }
  function current() {
    const entry = api.listSpaces().find((s) => s.key === placement.spaceKey);
    if (!entry || entry.machine !== (placement.machine ?? null)) throw Error('Workspace changed. Reopen the mod tab.');
    if (entry.machine && !peers.has(entry.machine)) remember(entry.machine);
    return entry;
  }
  function spaces() {
    const active = current();
    const entries = api.listSpaces();
    const selected = api.getState?.().view?.spaces;
    return entries.map((entry) => {
      const tabs = entry.space.tabs.map((t) => {
        const id = entry.key + '::' + t.id;
        return {
          id,
          name: t.name,
          active:
            id === placement.tabKey ||
            (entry.key !== active.key && (selected?.[entry.key] ?? entry.space.tabs[0]?.id) === t.id),
        };
      });
      return {
        id: entry.key,
        name: entry.space.name,
        machine: entry.machine,
        active: entry.key === active.key,
        tabs,
        folder: entry.space.folder,
      };
    });
  }
  function panes() {
    current();
    const result = [];
    for (const entry of api.listSpaces()) {
      const machine = entry.machine;
      for (const t of entry.space.tabs) {
        const visit = (node) => {
          if (node.type !== 'block') {
            node.children.forEach(visit);
            return;
          }
          const id = node.content.terminal;
          if (!id) return;
          const terminal = machine ? machine + '/' + id : id;
          const info = entry.terminals.find((item) => item.address === terminal);
          result.push({
            pane: node.id,
            tab: entry.key + '::' + t.id,
            tab_name: t.name,
            space: entry.key,
            space_name: entry.space.name,
            terminal,
            focused: terminal === placement.address,
            cwd: info?.cwd,
            title: info?.title,
            name: info?.name,
            program:
              info?.raw?.program ?? (info?.status?.app ? { name: info.status.app, agent: true } : null),
            status: info?.status,
          });
        };
        visit(t.root);
      }
    }
    return result;
  }
  return {
    get machine() {
      return placement.machine ?? null;
    },
    get tab() {
      return placement.tabKey || 'local';
    },
    // Pending work can finish on the peer where it started.
    peerId: on => peers.get(on),
    checkPeer(on) {
      const id = on === placement.machine ? remember(on) : connectedId(on);
      if (!id || peers.get(on) !== id) throw Error('Remote machine disconnected or replaced. Reopen the file.');
    },
    replaced(world) {
      for (const [on, id] of peers) {
        const current = connectedId(on, world);
        if (current && current !== id) return true;
      }
      return false;
    },
    spaces,
    panes,
    focused: () => panes().find((p) => p.focused) ?? null,
    agents: () =>
      panes()
        .filter((p) => p.status?.app)
        .map((p) => ({ ...p, address: p.terminal, app: p.status.app, status: p.status.state })),
  };
}
