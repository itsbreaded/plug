import type { LayoutNode, LocalView, PaneBlock } from '@plug/sdk';
import { expect, it } from 'vitest';
import { removePaneNode, splitPaneNode } from '../src/main/doc-tree';
import { reconcilePaneSlots } from '../src/renderer/src/app/pane-slots';

const leaf = (id: string): PaneBlock => ({ id, type: 'block', content: { terminal: id } });
const initial: LayoutNode = { id: 'root', type: 'row', children: [leaf('a'), leaf('b')] };
const view = (): LocalView => ({
  activeSpace: null, spaces: {}, focused: {}, zoomed: {},
  weights: { 't:a': 1.3, 't:b': 0.7, 't:nlocal-1-up-a-b': 1.2 },
  layoutOps: { t: [{ type: 'swap', a: 'a', b: 'b' }, { type: 'move', source: 'a', target: 'b', direction: 'up' }] },
});

it('transfers local overrides and operation references on wrapper creation and promotion', () => {
  const state = view();
  const copy = structuredClone(initial);
  const nested = splitPaneNode(initial, 'b', 'down', leaf('c'), 'wrapper', 0.3)!;
  expect(reconcilePaneSlots(state, 't', initial, nested)).toBe(true);
  expect(state.weights).toEqual({ 't:a': 1.3, 't:wrapper': 0.7, 't:nlocal-1-up-a-wrapper': 1.2 });
  expect(state.layoutOps?.t?.[0]).toMatchObject({ b: 'wrapper' });
  expect(reconcilePaneSlots(state, 't', nested, structuredClone(nested))).toBe(false);
  state.weights['t:c'] = 1.7;
  state.weights['t:b'] = 0.3;
  const previous = structuredClone(nested);
  const collapsed = removePaneNode(nested, 'c').node!;
  expect(reconcilePaneSlots(state, 't', nested, collapsed)).toBe(true);
  expect(state).toEqual(view());
  expect(initial).toEqual(copy);
  expect(nested).toEqual(previous);
});

it('preserves the survivor when the original pane closes instead of the new pane', () => {
  const state = view();
  const nested = splitPaneNode(initial, 'b', 'right', leaf('c'), 'wrapper')!;
  reconcilePaneSlots(state, 't', initial, nested);
  const collapsed = removePaneNode(nested, 'b').node!;
  reconcilePaneSlots(state, 't', nested, collapsed);
  expect(state.weights['t:c']).toBe(0.7);
  expect(state.layoutOps?.t?.[0]).toMatchObject({ b: 'c' });
  expect(state.weights['t:b']).toBeUndefined();
});

it('handles 64 alternating levels and collapses without mutating the previous document', () => {
  let root: LayoutNode = leaf('a');
  for (let i = 0; i < 64; i++) {
    root = splitPaneNode(root, 'a', i % 2 ? 'right' : 'down', leaf('b' + i), 'n' + i)!;
  }
  const original = structuredClone(root);
  const deep = root;
  for (let i = 63; i >= 0; i--) root = removePaneNode(root, 'b' + i).node!;
  expect(root).toMatchObject(leaf('a'));
  expect(deep).toEqual(original);
});
