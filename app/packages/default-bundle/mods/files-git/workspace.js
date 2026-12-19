// Preserve the active Space and machine identity in guest snapshots. Never let a peer path fall through to a local process.
export function workspace(api, placement) {
  const visited = new Set();
  function current() {
    const entry = api.listSpaces().find((s) => s.key === placement.spaceKey);
    if (!entry || entry.machine !== (placement.machine ?? null)) throw Error('Workspace changed. Reopen the mod tab.');
    visited.add(entry.machine);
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
    accepts: (on) => on === placement.machine || visited.has(on),
    spaces,
    panes,
    focused: () => panes().find((p) => p.focused) ?? null,
    agents: () =>
      panes()
        .filter((p) => p.status?.app)
        .map((p) => ({ ...p, address: p.terminal, app: p.status.app, status: p.status.state })),
  };
}
