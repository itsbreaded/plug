import type { LayoutNode, LocalView } from '@plug/sdk';

function contains(node: LayoutNode, id: string): boolean {
  return node.id === id || (node.type !== 'block' && node.children.some(child => contains(child, id)));
}

// Move a local slot override with its wrapper. The shared document still owns
// the internal ratio. A former child's override must not leak into that ratio.
function transfer(view: LocalView, tab: string, from: string, to: string): void {
  const source = tab + ':' + from;
  const target = tab + ':' + to;
  const value = view.weights[source];
  if (value === undefined) delete view.weights[target];
  else view.weights[target] = value;
  delete view.weights[source];
  const ops = view.layoutOps?.[tab];
  if (!Array.isArray(ops)) return;
  ops.forEach((op, index) => {
    if (!op) return;
    if (op.type === 'swap') {
      if (op.a === from) op.a = to;
      if (op.b === from) op.b = to;
    } else if (op.type === 'move') {
      const prefix = tab + ':nlocal-' + index + '-' + op.direction + '-';
      const oldKey = prefix + op.source + '-' + op.target;
      if (op.source === from) op.source = to;
      if (op.target === from) op.target = to;
      const newKey = prefix + op.source + '-' + op.target;
      if (oldKey !== newKey && view.weights[oldKey] !== undefined) {
        view.weights[newKey] = view.weights[oldKey];
        delete view.weights[oldKey];
      }
    }
  });
}

/** Reconcile a split or promotion once, regardless of which desktop initiated it. */
export function reconcilePaneSlots(view: LocalView, tab: string, before: LayoutNode, after: LayoutNode): boolean {
  if (before.id === after.id) {
    if (before.type === 'block' || after.type === 'block') return false;
    let changed = false;
    for (const [index, child] of before.children.entries()) {
      const next = after.children[index];
      if (next && reconcilePaneSlots(view, tab, child, next)) changed = true;
    }
    return changed;
  }
  if (contains(after, before.id)) {
    transfer(view, tab, before.id, after.id);
    return true;
  }
  if (contains(before, after.id)) {
    transfer(view, tab, before.id, after.id);
    const clear = (node: LayoutNode) => {
      if (node.id === after.id) return;
      delete view.weights[tab + ':' + node.id];
      if (node.type !== 'block') node.children.forEach(clear);
    };
    clear(before);
    return true;
  }
  return false;
}

