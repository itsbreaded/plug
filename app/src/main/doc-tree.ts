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

export function splitPaneNode(
  node: LayoutNode,
  targetPaneId: string,
  direction: 'right' | 'down',
  newBlock: PaneBlock,
  newContainerId: string,
): LayoutNode | null {
  const containerType = direction === 'right' ? 'row' : 'column';
  if (isBlock(node)) {
    if (node.id !== targetPaneId) return null;
    const left = cloneNode(node);
    left.size = { ...(left.size ?? {}), weight: 1 };
    newBlock.size = { weight: 1 };
    return {
      id: newContainerId,
      type: containerType,
      children: [left, newBlock],
    };
  }
  const idx = node.children.findIndex((c) => c.id === targetPaneId && isBlock(c));
  if (idx >= 0 && node.type === containerType) {
    const copy = cloneNode(node);
    const child = copy.children[idx]!;
    child.size = { ...(child.size ?? {}), weight: 1 };
    newBlock.size = { weight: 1 };
    copy.children.splice(idx + 1, 0, newBlock);
    return copy;
  }
  const childIndex = node.children.findIndex((c) => {
    if (isBlock(c)) return c.id === targetPaneId;
    return findPane(c, targetPaneId) !== null;
  });
  if (childIndex < 0) return null;
  const child = node.children[childIndex]!;
  const replacement = splitPaneNode(child, targetPaneId, direction, newBlock, newContainerId);
  if (!replacement) return null;
  const copy = cloneNode(node);
  copy.children[childIndex] = replacement;
  return copy;
}

export function removePaneNode(
  node: LayoutNode,
  paneId: string,
): { node: LayoutNode | null; removed: PaneBlock | null } {
  if (isBlock(node)) {
    return node.id === paneId ? { node: null, removed: node } : { node, removed: null };
  }
  const copy = cloneNode(node);
  let removed: PaneBlock | null = null;
  const kept: LayoutNode[] = [];
  for (const child of copy.children) {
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
  copy.children = kept;
  return { node: copy, removed };
}

export function swapPaneNodes(
  node: LayoutNode,
  idA: string,
  idB: string,
): { node: LayoutNode; swapped: boolean } {
  if (isBlock(node)) {
    if (node.id === idA || node.id === idB) {
      const copy = cloneNode(node);
      copy.id = node.id === idA ? idB : idA;
      return { node: copy, swapped: true };
    }
    return { node, swapped: false };
  }
  const copy = cloneNode(node);
  let changed = false;
  for (let i = 0; i < copy.children.length; i++) {
    const child = copy.children[i]!;
    if (isBlock(child) && (child.id === idA || child.id === idB)) {
      const next = cloneNode(child);
      next.id = child.id === idA ? idB : idA;
      copy.children[i] = next;
      changed = true;
    } else {
      const result = swapPaneNodes(child, idA, idB);
      if (result.swapped) {
        copy.children[i] = result.node;
        changed = true;
      }
    }
  }
  return { node: changed ? copy : node, swapped: changed };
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
