import crypto from 'node:crypto';
import type { LayoutNode, PaneBlock, SpaceDoc, SpaceDocValue, SplitNode, TabDoc } from '@plug/sdk';

export function newId(prefix: string, bytes = 15): string {
  return `${prefix}${crypto.randomBytes(bytes).toString('hex')}`;
}

export function emptyDoc(): SpaceDocValue {
  return { spaces: [] };
}

export function normalizeDoc(value: unknown): SpaceDocValue {
  if (!value || typeof value !== 'object') return emptyDoc();
  const raw = (value as { spaces?: unknown }).spaces;
  if (!Array.isArray(raw)) return emptyDoc();
  const spaces: SpaceDoc[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SpaceDoc>;
    if (typeof s.id !== 'string' || !Array.isArray(s.tabs)) continue;
    const tabs: TabDoc[] = [];
    for (const t of s.tabs) {
      if (!t || typeof t !== 'object') continue;
      const tab = t as Partial<TabDoc>;
      if (typeof tab.id !== 'string' || !tab.root || typeof tab.root !== 'object') continue;
      tabs.push({ id: tab.id, name: typeof tab.name === 'string' ? tab.name : '', root: tab.root });
    }
    spaces.push({
      id: s.id,
      name: typeof s.name === 'string' ? s.name : '',
      folder: typeof s.folder === 'string' ? s.folder : '',
      tabs,
    });
  }
  return { spaces };
}

export function isBlock(node: LayoutNode | null | undefined): node is PaneBlock {
  return !!node && node.type === 'block';
}

export function isSplit(node: LayoutNode | null | undefined): node is SplitNode {
  return !!node && (node.type === 'row' || node.type === 'column');
}

export function cloneNode<T extends LayoutNode>(node: T): T {
  return structuredClone(node);
}

export function findPane(node: LayoutNode, paneId: string): PaneBlock | null {
  if (isBlock(node)) return node.id === paneId ? node : null;
  for (const child of node.children) {
    const hit = findPane(child, paneId);
    if (hit) return hit;
  }
  return null;
}

export function listPanes(node: LayoutNode): PaneBlock[] {
  if (isBlock(node)) return [node];
  return node.children.flatMap((child) => listPanes(child));
}

/** Project the desktop document for display. Keep mod panes and never
 * persist this filtered tree back to the shared document. */
export function visibleSpaces(spaces: SpaceDoc[], present: (id: string) => boolean): SpaceDoc[] {
  function visible(node: LayoutNode, tab: string, omitted: NonNullable<SpaceDoc['omitted']>): LayoutNode | null {
    if (isBlock(node)) {
      if (!node.content.terminal || present(node.content.terminal)) return node;
      omitted.push([tab, node.id, node.content.terminal]);
      return null;
    }
    const children = node.children.map(child => visible(child, tab, omitted)).filter(child => child !== null);
    if (!children.length) return null;
    if (children.length === 1) return { ...children[0]!, size: node.size ?? { weight: 1 } };
    return { ...node, children };
  }
  return spaces.flatMap(space => {
    const omitted: NonNullable<SpaceDoc['omitted']> = [];
    const tabs = space.tabs.flatMap(tab => {
      const root = visible(tab.root, tab.id, omitted);
      return root ? [{ ...tab, root }] : [];
    });
    // An explicitly empty Space can be waiting for its first Tab.
    return tabs.length || !space.tabs.length ? [{ ...space, tabs, ...(omitted.length ? { omitted } : {}) }] : [];
  });
}

export function findTab(
  doc: SpaceDocValue,
  spaceId: string,
  tabId: string,
): { space: SpaceDoc; tab: TabDoc } | null {
  const space = doc.spaces.find((s) => s.id === spaceId);
  if (!space) return null;
  const tab = space.tabs.find((t) => t.id === tabId);
  return tab ? { space, tab } : null;
}

export function findPaneInDoc(
  doc: SpaceDocValue,
  spaceId: string,
  tabId: string,
  paneId: string,
): { space: SpaceDoc; tab: TabDoc; pane: PaneBlock } | null {
  const hit = findTab(doc, spaceId, tabId);
  if (!hit) return null;
  const pane = findPane(hit.tab.root, paneId);
  return pane ? { ...hit, pane } : null;
}

export function findPaneByTerminal(
  doc: SpaceDocValue,
  localTerminalId: string,
): { space: SpaceDoc; tab: TabDoc; pane: PaneBlock } | null {
  for (const space of doc.spaces) {
    for (const tab of space.tabs) {
      for (const pane of listPanes(tab.root)) {
        if (pane.content.terminal === localTerminalId) return { space, tab, pane };
      }
    }
  }
  return null;
}

export function validSplitRatio(ratio: number | undefined): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 0.5;
  return Math.min(0.9, Math.max(0.1, ratio));
}

export function splitPaneNode(
  node: LayoutNode,
  targetPaneId: string,
  direction: 'right' | 'down',
  newBlock: PaneBlock,
  newContainerId: string,
  ratio?: number,
): LayoutNode | null {
  const containerType = direction === 'right' ? 'row' : 'column';
  const splitRatio = validSplitRatio(ratio);
  const firstWeight = splitRatio === 0.5 ? 1 : splitRatio * 2;
  const secondWeight = splitRatio === 0.5 ? 1 : (1 - splitRatio) * 2;

  const replace = (current: LayoutNode): LayoutNode | null => {
    if (isBlock(current)) {
      if (current.id !== targetPaneId) return null;
      const target = cloneNode(current);
      const added = cloneNode(newBlock);
      const slotSize = target.size ? { ...target.size } : { weight: 1 };
      target.size = { ...(target.size ?? {}), weight: firstWeight };
      added.size = { ...(added.size ?? {}), weight: secondWeight };
      return {
        id: newContainerId,
        type: containerType,
        size: slotSize,
        children: [target, added],
      };
    }
    for (const [index, child] of current.children.entries()) {
      const replacement = replace(child);
      if (!replacement) continue;
      if (current.children.length === 1) {
        if (current.size) replacement.size = { ...current.size };
        return replacement;
      }
      const children = [...current.children];
      children[index] = replacement;
      return { ...current, children };
    }
    return null;
  };

  return replace(node);
}

export function removePaneNode(
  node: LayoutNode,
  paneId: string,
): { node: LayoutNode | null; removed: PaneBlock | null } {
  if (isBlock(node)) {
    return node.id === paneId ? { node: null, removed: node } : { node, removed: null };
  }
  let removed: PaneBlock | null = null;
  const kept: LayoutNode[] = [];
  for (const child of node.children) {
    if (removed) {
      kept.push(child);
      continue;
    }
    const result = removePaneNode(child, paneId);
    if (result.removed) {
      removed = result.removed;
      if (result.node) kept.push(result.node);
    } else {
      kept.push(child);
    }
  }
  if (!removed) return { node, removed: null };
  if (kept.length === 0) return { node: null, removed };
  if (kept.length === 1) {
    const promoted = { ...kept[0]!, size: node.size ? { ...node.size } : { weight: 1 } };
    return { node: promoted, removed };
  }
  return { node: { ...node, children: kept }, removed };
}

export function swapPaneNodes(
  node: LayoutNode,
  idA: string,
  idB: string,
): { node: LayoutNode; swapped: boolean } {
  if (idA === idB) return { node, swapped: false };
  const paneA = findPane(node, idA);
  const paneB = findPane(node, idB);
  if (!paneA || !paneB) return { node, swapped: false };

  // Move each pane (identity and content) to the other pane's cell; keep the
  // cell's slot size so swapping panes preserves split ratios like herdr.
  const movedTo = (pane: PaneBlock, slot: PaneBlock): PaneBlock => {
    const next = cloneNode(pane);
    if (slot.size) next.size = { ...slot.size };
    else delete next.size;
    return next;
  };
  const replacementA = movedTo(paneB, paneA);
  const replacementB = movedTo(paneA, paneB);
  const replace = (current: LayoutNode): LayoutNode => {
    if (isBlock(current)) {
      if (current.id === idA) return replacementA;
      if (current.id === idB) return replacementB;
      return current;
    }
    return { ...current, children: current.children.map(replace) };
  };
  return { node: replace(node), swapped: true };
}

export function terminalIdsInTab(tab: TabDoc): string[] {
  return listPanes(tab.root)
    .map((p) => p.content.terminal)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

export function terminalIdsInSpace(space: SpaceDoc): string[] {
  return space.tabs.flatMap(terminalIdsInTab);
}

export function parseAddress(address: string): { machine: string | null; localId: string } {
  const slash = address.indexOf('/');
  if (slash > 0) return { machine: address.slice(0, slash), localId: address.slice(slash + 1) };
  return { machine: null, localId: address };
}

export function qualifyAddress(machine: string | null | undefined, localId: string): string {
  if (machine && !localId.includes('/')) return `${machine}/${localId}`;
  return localId;
}

export function localTerminalId(address: string): string {
  return parseAddress(address).localId;
}
