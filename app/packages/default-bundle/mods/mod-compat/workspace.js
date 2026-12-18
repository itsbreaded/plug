// Preserve the active Space and machine identity in guest snapshots. Never let a peer path fall through to a local process.
export function workspace(api, placement, folder) {
  const machine = folder ? null : (placement.machine ?? null);
  const tab = placement.tabKey || 'local';
  function current() {
    const entry = api.listSpaces().find((s) => s.key === placement.spaceKey);
    if (!folder && (!entry || entry.machine !== machine))
      throw Error('Workspace changed. Reopen the mod tab.');
    return entry;
  }
  function spaces() {
    const active = current();
    const entries = folder ? [active] : api.listSpaces();
    const selected = api.getState?.().view?.spaces;
    return entries.map((entry) => {
      const tabs = folder
        ? [{ id: tab, active: true }]
        : entry.space.tabs.map((t) => {
            const id = entry.key + '::' + t.id;
            return {
              id,
              name: t.name,
              active:
                id === tab ||
                (entry.key !== active.key && (selected?.[entry.key] ?? entry.space.tabs[0]?.id) === t.id),
            };
          });
      return {
        id: entry?.key || placement.spaceKey || 'local',
        name: entry?.space.name || folder || 'Local',
        machine: folder ? null : entry.machine,
        active: folder ? true : entry.key === active.key,
        tabs,
        folder:
          folder || entry?.terminals.find((t) => t.address === placement.address)?.cwd || entry?.space.folder,
      };
    });
  }
  function panes() {
    if (folder) return [];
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
    machine,
    tab,
    spaces,
    panes,
    focused: () => panes().find((p) => p.focused) ?? null,
    agents: () =>
      panes()
        .filter((p) => p.status?.app)
        .map((p) => ({ ...p, address: p.terminal, app: p.status.app, status: p.status.state })),
  };
}
