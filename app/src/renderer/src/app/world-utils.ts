import type { LayoutNode, PaneBlock, SpaceDoc, TabDoc, TerminalInfo, WorldSnapshot } from '@plug/sdk';

function isBlock(node: LayoutNode): node is PaneBlock {
  return node.type === 'block';
}

export interface DocEntry {
  machine: string | null;
  spaces: SpaceDoc[];
  error?: string | null;
}

export interface SpaceEntry {
  machine: string | null;
  key: string;
  space: SpaceDoc;
  doc: DocEntry;
  index: number;
}

export interface TabEntry {
  machine: string | null;
  spaceKey: string;
  tabKey: string;
  space: SpaceDoc;
  tab: TabDoc;
  index: number;
}

export interface ActiveContext {
  spaceEntry: SpaceEntry | null;
  tabEntry: TabEntry | null;
  pane: PaneBlock | null;
  machine: string | null;
  address: string | null;
}

export interface PaneEntry {
  machine: string | null;
  spaceKey: string;
  tabKey: string;
  space: SpaceDoc;
  tab: TabDoc;
  pane: PaneBlock;
  address: string | null;
}

export function spaceKey(machine: string | null, spaceId: string): string {
  return machine ? `${machine}/${spaceId}` : spaceId;
}

export function parseSpaceKey(key: string): { machine: string | null; spaceId: string } {
  const slash = key.indexOf('/');
  if (slash > 0) return { machine: key.slice(0, slash), spaceId: key.slice(slash + 1) };
  return { machine: null, spaceId: key };
}

export function tabKeyOf(spaceKeyValue: string, tabId: string): string {
  return `${spaceKeyValue}::${tabId}`;
}

export function listSpaces(world: WorldSnapshot): SpaceEntry[] {
  const entries: SpaceEntry[] = [];
  for (const doc of world.docs) {
    for (const space of doc.spaces) {
      entries.push({
        machine: doc.machine,
        key: spaceKey(doc.machine, space.id),
        space,
        doc,
        index: entries.length,
      });
    }
  }
  return entries;
}

export function findSpaceEntry(world: WorldSnapshot, key: string): SpaceEntry | null {
  return listSpaces(world).find((entry) => entry.key === key) ?? null;
}

export function listPanes(node: LayoutNode): PaneBlock[] {
  if (isBlock(node)) return [node];
  return node.children.flatMap((child) => listPanes(child));
}

export function listTabs(entry: SpaceEntry): TabEntry[] {
  return entry.space.tabs.map((tab, index) => ({
    machine: entry.machine,
    spaceKey: entry.key,
    tabKey: tabKeyOf(entry.key, tab.id),
    space: entry.space,
    tab,
    index,
  }));
}

export function resolveActiveSpace(world: WorldSnapshot, viewSpace: string | null): SpaceEntry | null {
  const entries = listSpaces(world);
  if (!entries.length) return null;
  return entries.find((e) => e.key === viewSpace) ?? entries[0] ?? null;
}

export function resolveActiveTab(entry: SpaceEntry | null, viewTab: string | undefined): TabEntry | null {
  if (!entry) return null;
  const tabs = listTabs(entry);
  if (!tabs.length) return null;
  return tabs.find((t) => t.tab.id === viewTab) ?? tabs[0] ?? null;
}

export function resolveActivePane(tabEntry: TabEntry | null, viewPane: string | undefined): PaneBlock | null {
  if (!tabEntry) return null;
  const panes = listPanes(tabEntry.tab.root);
  if (!panes.length) return null;
  return panes.find((p) => p.id === viewPane) ?? panes[0] ?? null;
}

export function paneAddress(machine: string | null, pane: PaneBlock | null): string | null {
  if (!pane?.content.terminal) return null;
  return machine ? `${machine}/${pane.content.terminal}` : pane.content.terminal;
}

export function terminalForAddress(world: WorldSnapshot, address: string | null): TerminalInfo | null {
  if (!address) return null;
  return world.terminals.find((t) => t.address === address) ?? null;
}

export function findPaneByAddress(
  world: WorldSnapshot,
  address: string,
): {
  machine: string | null;
  spaceId: string;
  tabId: string;
  paneId: string;
  spaceKey: string;
  tabKey: string;
} | null {
  const slash = address.indexOf('/');
  const machine = slash > 0 ? address.slice(0, slash) : null;
  const localId = slash > 0 ? address.slice(slash + 1) : address;
  for (const doc of world.docs) {
    if ((doc.machine ?? null) !== machine) continue;
    for (const space of doc.spaces) {
      for (const tab of space.tabs) {
        for (const pane of listPanes(tab.root)) {
          if (pane.content.terminal === localId) {
            const skey = spaceKey(doc.machine, space.id);
            return {
              machine: doc.machine,
              spaceId: space.id,
              tabId: tab.id,
              paneId: pane.id,
              spaceKey: skey,
              tabKey: tabKeyOf(skey, tab.id),
            };
          }
        }
      }
    }
  }
  return null;
}

export function allTerminalsInTabs(
  world: WorldSnapshot,
): Array<{ address: string; terminal: TerminalInfo | null; paneId: string }> {
  const out: Array<{ address: string; terminal: TerminalInfo | null; paneId: string }> = [];
  for (const entry of listSpaces(world)) {
    for (const tab of listTabs(entry)) {
      for (const pane of listPanes(tab.tab.root)) {
        const address = paneAddress(entry.machine, pane);
        if (!address) continue;
        out.push({ address, terminal: terminalForAddress(world, address), paneId: pane.id });
      }
    }
  }
  return out;
}

export function statusTone(status: unknown): 'working' | 'blocked' | 'done' | 'error' | 'idle' {
  if (!status || typeof status !== 'object') return 'idle';
  const state = 'state' in status ? String(status.state) : '';
  if (state === 'working') return 'working';
  if (state === 'blocked') return 'blocked';
  if (state === 'done') return 'done';
  if (state === 'error') return 'error';
  return 'idle';
}
