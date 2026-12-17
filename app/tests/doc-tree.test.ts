import type { PaneBlock, SplitNode } from '@plug/sdk';
import { describe, expect, it } from 'vitest';
import {
  findPaneByTerminal,
  findPaneInDoc,
  listPanes,
  localTerminalId,
  normalizeDoc,
  parseAddress,
  qualifyAddress,
  removePaneNode,
  splitPaneNode,
  swapPaneNodes,
} from '../src/main/doc-tree';

function block(id: string, terminal?: string): PaneBlock {
  return { id, type: 'block', content: terminal ? { terminal } : {}, size: { weight: 1 } };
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

  it('splits direct siblings in the same orientation and wraps deeper nodes', () => {
    const root = row('tb', [block('p1', 't1'), block('p2', 't2')]);
    const right = splitPaneNode(root, 'p1', 'right', block('p3', 't3'), 'n1') as SplitNode;
    expect(right.type).toBe('row');
    expect(right.children.map((c) => c.id)).toEqual(['p1', 'p3', 'p2']);

    const down = splitPaneNode(root, 'p1', 'down', block('p4', 't4'), 'n2') as SplitNode;
    expect(down.children).toHaveLength(2);
    const wrapper = down.children[0] as SplitNode;
    expect(wrapper.type).toBe('column');
    expect(wrapper.children.map((c) => c.id)).toEqual(['p1', 'p4']);
  });

  it('removes panes, collapses empty containers, and swaps panes by id', () => {
    const root = row('tb', [
      { id: 'n1', type: 'column', children: [block('p1', 't1'), block('p2', 't2')] },
      block('p3', 't3'),
    ]);
    const removed = removePaneNode(root, 'p2');
    expect(removed.removed?.id).toBe('p2');
    const next = removed.node as SplitNode;
    expect(next.children[0]?.id).toBe('n1');
    expect(listPanes(next).map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(removePaneNode(block('only', 't1'), 'only').node).toBeNull();

    const swapped = swapPaneNodes(row('tb', [block('a'), block('b')]), 'a', 'b');
    expect(swapped.swapped).toBe(true);
    expect(listPanes(swapped.node).map((p) => p.id)).toEqual(['b', 'a']);
  });
});

describe('terminal addresses', () => {
  it('parses and qualifies machine addresses', () => {
    expect(parseAddress('t7')).toEqual({ machine: null, localId: 't7' });
    expect(parseAddress('home-server/t7')).toEqual({ machine: 'home-server', localId: 't7' });
    expect(qualifyAddress('home-server', 't7')).toBe('home-server/t7');
    expect(qualifyAddress(null, 't7')).toBe('t7');
    expect(localTerminalId('home-server/t7')).toBe('t7');
  });
});
