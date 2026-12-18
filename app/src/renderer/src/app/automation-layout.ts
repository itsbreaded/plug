import type { LayoutNode, PaneBlock } from '@plug/sdk';
import { record } from '../../../shared/automation';
import { AutomationError } from '../../../shared/automation-error';
import { listPanes } from './world-utils';

export type PaneRect = { id: string; left: number; top: number; right: number; bottom: number };
export const directions = ['left', 'right', 'up', 'down'] as const;
export type Direction = (typeof directions)[number];

export function neighbor(rects: PaneRect[], paneId: string, direction: Direction): string | null {
  const source = rects.find((rect) => rect.id === paneId);
  if (!source) throw new AutomationError('unavailable', 'Pane geometry is not mounted');
  let nearest: { id: string; distance: number; offset: number } | null = null;
  for (const rect of rects) {
    if (rect === source) continue;
    const horizontal = direction === 'left' || direction === 'right';
    const overlap = horizontal
      ? Math.min(source.bottom, rect.bottom) - Math.max(source.top, rect.top)
      : Math.min(source.right, rect.right) - Math.max(source.left, rect.left);
    const distance = direction === 'left' ? source.left - rect.right :
      direction === 'right' ? rect.left - source.right :
      direction === 'up' ? source.top - rect.bottom : rect.top - source.bottom;
    if (overlap <= 0 || distance < -1) continue;
    const offset = horizontal
      ? Math.abs(source.top + source.bottom - rect.top - rect.bottom)
      : Math.abs(source.left + source.right - rect.left - rect.right);
    if (!nearest || distance < nearest.distance || (distance === nearest.distance && offset < nearest.offset)) {
      nearest = { id: rect.id, distance, offset };
    }
  }
  return nearest?.id ?? null;
}

export function parseArrangement(value: unknown, root: LayoutNode): { root: LayoutNode; selection: string | null; zoom: string | null } {
  const fail = (message: string): never => { throw new AutomationError('invalid_params', message); };
  if (!record(value) || value.version !== 1) return fail('Expected a version 1 arrangement');
  const current = new Map<string, PaneBlock>(listPanes(root).map((pane) => [pane.id, pane]));
  const used = new Set<string>();
  const nodes = new Set<string>();
  const parse = (item: unknown, depth: number): LayoutNode => {
    if (!record(item) || depth > 64 || typeof item.weight !== 'number' || !Number.isFinite(item.weight) ||
      item.weight < 0.001 || item.weight > 1e6) return fail('Invalid arrangement node or weight');
    const size = { weight: item.weight };
    if (typeof item.paneId === 'string') {
      const pane = current.get(item.paneId);
      if (!pane?.content.terminal || used.has(pane.id)) return fail('Unknown, duplicate or missing terminal Pane');
      used.add(pane.id);
      return { ...pane, size };
    }
    if (typeof item.id !== 'string' || !item.id || nodes.has(item.id) || current.has(item.id) ||
      (item.axis !== 'row' && item.axis !== 'column') || !Array.isArray(item.children) || !item.children.length) {
      return fail('Invalid split container');
    }
    nodes.add(item.id);
    return { id: item.id, type: item.axis, size, children: item.children.map((child) => parse(child, depth + 1)) };
  };
  const local = parse(value.root, 0);
  if (current.size !== used.size) return fail('Arrangement must contain every existing Pane');
  const select = (id: unknown): string | null => {
    if (id === null || id === undefined) return null;
    if (typeof id !== 'string' || !used.has(id)) return fail('Arrangement selection or zoom is outside the Tab');
    return id;
  };
  return { root: local, selection: select(value.selection), zoom: select(value.zoom) };
}
