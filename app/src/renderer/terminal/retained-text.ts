import type { CellData, TerminalCore } from '@wterm/core';
import type { CopyPoint, CopyRange, CopyRequest } from '../../shared/automation';
import { AutomationError } from '../../shared/automation-error';

export type TextCore = Pick<TerminalCore, 'getRows' | 'getCols' | 'getCell' | 'getScrollbackCount' |
  'getScrollbackLineLen' | 'getScrollbackCell' | 'getRowMetadata' | 'getScrollbackRowMetadata'>;

export function cellText(cell: CellData | null | undefined) {
  if (!cell || cell.char === 0x10eeee || cell.chars?.startsWith('\u{10eeee}')) return ' ';
  return cell.chars ?? String.fromCodePoint(cell.char || 32);
}

// Address retained rows from oldest to newest. Only join a pair when
// both ends confirm the wrap and neither history row was clipped.
export function retainedGrid(core: TextCore, history: number) {
  const cols = core.getCols(), size = history + core.getRows();
  const offset = (row: number) => history - row - 1;
  const width = (row: number) => row < history ? core.getScrollbackLineLen!(offset(row)) : cols;
  const metadata = (row: number) => row < history
    ? width(row) <= cols ? core.getScrollbackRowMetadata?.(offset(row)) : undefined
    : core.getRowMetadata?.(row - history);
  return {
    size, width,
    wraps: (row: number) => row + 1 < size && !!metadata(row)?.wrapsToNext && !!metadata(row + 1)?.continuesPrevious,
    cell: (row: number, col: number) => row < history
      ? core.getScrollbackCell!(offset(row), col) : core.getCell(row - history, col),
  };
}

type Grid = ReturnType<typeof retainedGrid>;
type Search = Extract<CopyRequest, { query: string }>;
type Motion = Extract<CopyRequest, { motion: string }>;
const compare = (a: CopyPoint, b: CopyPoint) => a.row - b.row || a.col - b.col;

function* findRanges(grid: Grid, pattern: RegExp): Generator<CopyRange> {
  let line = '';
  const starts: CopyPoint[] = [], ends: CopyPoint[] = [];
  for (let row = 0; row < grid.size; row++) {
    const width = grid.width(row);
    for (let col = 0; col < width; col++) {
      const cell = grid.cell(row, col);
      if (cell?.width === 0 || cell?.spacerHead) continue;
      const text = cellText(cell);
      if (!text) continue;
      // RegExp indices are UTF-16 offsets. Leave gaps inside a grapheme so
      // partial matches cannot cut a combining sequence or emoji in half.
      starts[line.length] = { row, col };
      line += text;
      ends[line.length] = { row, col: col + (cell?.width === 2 ? 1 : 0) };
    }
    if (grid.wraps(row)) continue;
    for (const match of line.trimEnd().matchAll(pattern)) {
      const start = starts[match.index], end = ends[match.index + match[0].length];
      if (start && end) yield { start, end };
    }
    line = '';
    starts.length = ends.length = 0;
  }
}

function search(grid: Grid, request: Search) {
  const { query, cursor, previous, direction } = request;
  if (new TextEncoder().encode(query).length > 4096) {
    throw new AutomationError('query_too_large', 'Copy search exceeds 4096 UTF-8 bytes');
  }
  const empty = { matches: [], total: 0, current: null, currentGlobal: null };
  if (!query) return empty;
  const pattern = new RegExp(query.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), /\p{Uppercase}/u.test(query) ? 'gu' : 'giu');
  const forward = direction === 'forward';
  const origin = previous ? (forward ? previous.end : previous.start) : cursor;
  // Keep a sliding window until the selected result is centered. Forward
  // wraparound also needs the first window if the origin follows every match.
  const limit = 1024;
  const first: CopyRange[] = [], ring: CopyRange[] = [];
  let total = 0, target = -1, kept = 0;
  for (const match of findRanges(grid, pattern)) {
    if (forward) {
      if (target < 0 && compare(match.start, origin) > 0) target = total;
      if (total < limit) first.push(match);
    } else if (compare(match.end, origin) < 0) target = total;
    if (target < 0 || total < Math.max(limit, target + limit / 2)) ring[kept++ % limit] = match;
    total++;
  }
  if (!total) return empty;
  if (target < 0 && forward) return { matches: first, total, current: 0, currentGlobal: 0 };
  if (target < 0) target = total - 1;
  const split = kept % limit;
  const matches = ring.slice(split).concat(ring.slice(0, split));
  return { matches, total, current: target - (kept - matches.length), currentGlobal: target };
}

const separators = new Set("!\"#$%&'()*+,-./:;<=>?@[\\]^\x60{|}~");
function rowAtoms(grid: Grid, row: number, big: boolean) {
  const atoms = [];
  const width = grid.width(row);
  for (let col = 0; col < width; col++) {
    const cell = grid.cell(row, col);
    if (cell?.width === 0 && !cell.spacerHead) continue;
    const text = cellText(cell);
    const kind: number = cell?.spacerHead ? atoms.at(-1)?.kind ?? 0 :
      !text || /^\p{White_Space}/u.test(text) ? 0 : !big && separators.has(text[0]!) ? 2 : 1;
    atoms.push({ point: { row, col }, kind, end: col + (cell?.width === 2 ? 1 : 0) });
  }
  return atoms;
}

function move(grid: Grid, { cursor, motion }: Motion): CopyPoint {
  const step = motion.startsWith('previous') ? -1 : 1;
  if (motion.endsWith('paragraph')) {
    for (let distance = 1; distance < 1000; distance++) {
      const row = cursor.row + step * distance;
      if (row < 0 || row >= grid.size) break;
      if (!rowAtoms(grid, row, true).some(atom => atom.kind)) return { row, col: cursor.col };
    }
    return cursor;
  }
  const big = motion.includes('_big_');
  let row = cursor.row, atoms = rowAtoms(grid, row, big);
  if (motion === 'first_non_blank' || motion === 'line_end') {
    if (motion === 'line_end') atoms.reverse();
    return atoms.find(atom => atom.kind)?.point ?? { row, col: 0 };
  }
  let index = atoms.findIndex(atom => atom.point.col <= cursor.col && atom.end >= cursor.col);
  if (index < 0) return cursor;
  const nextStart = step === 1 && motion.endsWith('_start');
  let skip = nextStart ? atoms[index]!.kind : 0;
  let run = 0, target: CopyPoint | undefined;
  // A hard newline acts like whitespace. Read additional rows only when
  // the requested word crosses a wrap or a stretch of blank lines.
  for (;;) {
    for (index += step; index >= 0 && index < atoms.length; index += step) {
      const atom = atoms[index]!;
      if (skip && atom.kind === skip) continue;
      skip = 0;
      if (run && run !== atom.kind) return target!;
      if (!atom.kind) continue;
      if (nextStart) return atom.point;
      run = atom.kind;
      target = atom.point;
    }
    const next = row + step;
    if (next < 0 || next >= grid.size) return target ?? cursor;
    if (!grid.wraps(Math.min(row, next))) {
      if (target) return target;
      skip = 0;
    }
    row = next;
    atoms = rowAtoms(grid, row, big);
    index = step === 1 ? -1 : atoms.length;
  }
}

export function copyQuery(grid: Grid, request: CopyRequest, contentRevision: string) {
  if (request.contentRevision !== undefined && request.contentRevision !== contentRevision) {
    throw new AutomationError('stale_content', 'Terminal content changed');
  }
  if ('query' in request) return { contentRevision, ...search(grid, request) };
  if (request.cursor.row >= grid.size) throw new AutomationError('unavailable', 'Terminal row is unavailable');
  return { contentRevision, cursor: move(grid, request) };
}
