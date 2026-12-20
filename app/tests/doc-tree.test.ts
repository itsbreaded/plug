import type { PaneBlock, SplitNode } from '@plug/sdk';
import { describe, expect, it } from 'vitest';
import {
  adoptTerminal,
  findPaneByTerminal,
  findPaneInDoc,
  listPanes,
  localTerminalId,
  normalizeDoc,
  parseAddress,
  qualifyAddress,
  removePaneNode,
  splitPaneNode,
} from '../src/main/doc-tree';

function block(id: string, terminal?: string, weight = 1): PaneBlock {
  return { id, type: 'block', content: terminal ? { terminal } : {}, size: { weight } };
}

function row(id: string, children: SplitNode['children']): SplitNode {
  return { id, type: 'row', children };
}

describe('doc normalization and lookups', () => {
  it('normalizes partial docs and ignores malformed rows', () => {
    const doc = normalizeDoc({
      spaces: [
        {
          id: 's1',
          name: undefined,
          folder: undefined,
          tabs: [{ id: 't1', root: { id: 't1', type: 'row', children: [block('p1', 't9')] } }],
        },
        { id: 42, tabs: [] },
      ],
    });
    expect(doc.spaces).toHaveLength(1);
    expect(doc.spaces[0]?.name).toBe('');
    expect(findPaneByTerminal(doc, 't9')?.pane.id).toBe('p1');
    expect(findPaneInDoc(doc, 's1', 't1', 'missing')).toBeNull();
  });

  it('always wraps the split target in a new binary BSP node', () => {
    const root = row('tb', [block('p1', 't1', 2), block('p2', 't2', 1)]);
    const right = splitPaneNode(root, 'p1', 'right', block('p3', 't3'), 'n1') as SplitNode;
    expect(right.type).toBe('row');
    expect(right.children.map((c) => c.id)).toEqual(['n1', 'p2']);

    const wrapper = right.children[0] as SplitNode;
    expect(wrapper.type).toBe('row');
    expect(wrapper.id).toBe('n1');
    expect(wrapper.size?.weight).toBe(2);
    expect(wrapper.children.map((c) => c.id)).toEqual(['p1', 'p3']);
    expect(wrapper.children.map((c) => (c as PaneBlock).size?.weight)).toEqual([1, 1]);
    // The original document tree stays untouched.
    expect(root.children.map((c) => c.id)).toEqual(['p1', 'p2']);
    expect((root.children[0] as PaneBlock).size?.weight).toBe(2);

    const down = splitPaneNode(root, 'p1', 'down', block('p4', 't4'), 'n2') as SplitNode;
    expect(down.children).toHaveLength(2);
    const column = down.children[0] as SplitNode;
    expect(column.type).toBe('column');
    expect(column.children.map((c) => c.id)).toEqual(['p1', 'p4']);
  });

  it('keeps splitting the same pane inside its own nested split', () => {
    const root = row('tb', [block('p1', 't1'), block('p2', 't2')]);
    const once = splitPaneNode(root, 'p1', 'right', block('p3', 't3'), 'n1') as SplitNode;
    const twice = splitPaneNode(once, 'p1', 'right', block('p4', 't4'), 'n2') as SplitNode;
    expect(twice.children.map((c) => c.id)).toEqual(['n1', 'p2']);
    const outer = twice.children[0] as SplitNode;
    expect(outer.id).toBe('n1');
    expect(outer.children.map((c) => c.id)).toEqual(['n2', 'p3']);
    const inner = outer.children[0] as SplitNode;
    expect(inner.children.map((c) => c.id)).toEqual(['p1', 'p4']);
    expect(twice.children[1]?.id).toBe('p2');
  });

  it('applies a clamped split ratio as child weights', () => {
    const root = splitPaneNode(block('p1', 't1'), 'p1', 'right', block('p2', 't2'), 'n1', 0.25) as SplitNode;
    expect(root.children.map((c) => (c as PaneBlock).size?.weight)).toEqual([0.5, 1.5]);
    const clamped = splitPaneNode(block('p1', 't1'), 'p1', 'right', block('p2', 't2'), 'n2', 5) as SplitNode;
    const weights = clamped.children.map((c) => (c as PaneBlock).size?.weight ?? 0);
    expect(weights[0]).toBeCloseTo(1.8);
    expect(weights[1]).toBeCloseTo(0.2);
  });

  it('collapses emptied containers and promotes the remaining child on close', () => {
    const root = row('tb', [
      { id: 'n1', type: 'column', children: [block('p1', 't1'), block('p2', 't2')] },
      block('p3', 't3'),
    ]);
    const removed = removePaneNode(root, 'p2');
    expect(removed.removed?.id).toBe('p2');
    const next = removed.node as SplitNode;
    expect(next.id).toBe('tb');
    expect(next.children.map((c) => c.id)).toEqual(['p1', 'p3']);
    expect(listPanes(next).map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(removePaneNode(block('only', 't1'), 'only').node).toBeNull();

    const chain = row('tb', [
      {
        id: 'n1',
        type: 'column',
        children: [
          { id: 'n2', type: 'row', children: [block('p1', 't1'), block('p2', 't2')] },
          block('p3', 't3'),
        ],
      },
      block('p4', 't4'),
    ]);
    const collapsed = removePaneNode(chain, 'p2').node as SplitNode;
    expect(collapsed.children.map((c) => c.id)).toEqual(['n1', 'p4']);
    const inner = collapsed.children[0] as SplitNode;
    expect(inner.children.map((c) => c.id)).toEqual(['p1', 'p3']);
  });

});

describe('terminal addresses', () => {
  it('parses and qualifies machine addresses', () => {
    expect(parseAddress('t7')).toEqual({ machine: null, localId: 't7' });
    expect(parseAddress('test-remote/t7')).toEqual({ machine: 'test-remote', localId: 't7' });
    expect(qualifyAddress('test-remote', 't7')).toBe('test-remote/t7');
    expect(qualifyAddress(null, 't7')).toBe('t7');
    expect(localTerminalId('test-remote/t7')).toBe('t7');
  });
});

it('uses external names only on creation and gives each ungrouped terminal a separate tab', () => {
  const doc = normalizeDoc(null);
  const labels = { 'plug.space-name':'Review', 'plug.tab-name':'First' };
  expect(adoptTerminal(doc, 't1', 'review', undefined, '/one', labels)).toBe(true);
  const space = doc.spaces[0]!;
  expect(space.name).toBe('Review');
  expect(space.tabs[0]!.name).toBe('First');
  space.name = 'Renamed';
  space.tabs[0]!.name = 'My tab';
  expect(adoptTerminal(doc, 't1', 'review', undefined, '/one', labels)).toBe(false);
  expect(adoptTerminal(doc, 't2', 'review', undefined, '/two', labels)).toBe(true);
  expect(space.name).toBe('Renamed');
  expect(space.folder).toBe('/one');
  expect(space.tabs.map(tab => tab.name)).toEqual(['My tab', 'First']);
  expect(space.tabs.map(tab => listPanes(tab.root).map(p => p.content.terminal))).toEqual([['t1'], ['t2']]);
});
