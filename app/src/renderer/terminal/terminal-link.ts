import type { TerminalCore } from '@wterm/core';
import { terminalWebUrl } from '../../shared/terminal-link';

type LinkGrid = Pick<
  TerminalCore,
  | 'getRows'
  | 'getCols'
  | 'getCell'
  | 'getScrollbackCount'
  | 'getScrollbackCell'
  | 'getRowMetadata'
  | 'getScrollbackRowMetadata'
>;

type LinkRegion = { row: number; startCol: number; endCol: number };
type TokenCell = { row: number; col: number; width: number; length: number };

// Clip to the current viewport. The match uses string offsets, while callers
// highlight inclusive display columns (including the tail of a wide glyph).
export function terminalViewportLink(core: LinkGrid, top: number, rows: number, row: number, col: number) {
  const regions: LinkRegion[] = [];
  if (row < 0 || row >= rows || col < 0 || col >= core.getCols()) return { regions, url: null };
  const url = resolveLink(core, top + row, col, (cells, start, end) => {
    let offset = 0;
    for (const cell of cells) {
      const y = cell.row - top;
      if (offset >= end || y >= rows) break;
      offset += cell.length;
      if (offset <= start || y < 0) continue;
      const last = regions.at(-1);
      const endCol = Math.min(core.getCols(), cell.col + cell.width) - 1;
      if (last?.row === y) last.endCol = endCol;
      else regions.push({ row: y, startCol: cell.col, endCol });
    }
  });
  return { regions, url };
}

// WTerm positions count from the oldest retained row. Ghostty addresses history in reverse.
export function terminalLinkAt(core: LinkGrid, row: number, col: number): string | null {
  return resolveLink(core, row, col);
}

function resolveLink(core: LinkGrid, row: number, col: number,
  match?: (cells: TokenCell[], start: number, end: number) => void): string | null {
  const history = core.getScrollbackCount();
  const cols = core.getCols();
  const cell = (r: number, c: number) =>
    r < history ? core.getScrollbackCell?.(history - r - 1, c) : core.getCell(r - history, c);
  const metadata = (r: number) =>
    r < history ? core.getScrollbackRowMetadata?.(history - r - 1) : core.getRowMetadata?.(r - history);
  const wrapped = (r: number) =>
    r >= 0 &&
    r + 1 < history + core.getRows() &&
    metadata(r)?.wrapsToNext &&
    metadata(r + 1)?.continuesPrevious;

  const clicked = cell(row, col);
  if (!clicked) return null;
  if (clicked.linkUri) return terminalWebUrl(clicked.linkUri);

  // Bound work even for a single token spanning thousands of scrollback rows.
  const before: TokenCell[] = [];
  const after: TokenCell[] = [];
  const scan = (step: number) => {
    let r = row,
      c = col;
    let text = '';
    for (let i = 0; i < 8192; i++) {
      if (step > 0 || i > 0) c += step;
      if (c < 0 || c >= cols) {
        if (!wrapped(step < 0 ? r - 1 : r)) return text;
        r += step;
        c = step < 0 ? cols - 1 : 0;
      }
      const part = cell(r, c);
      if (!part || part.linkUri) return text;
      if (part.width === 0 || part.spacerHead) continue;
      const char = part.chars ?? String.fromCodePoint(part.char || 32);
      if (/[\s<>"'`]/u.test(char)) return text;
      if (match) (step < 0 ? before : after).push({ row: r, col: c, length: char.length, width: part.width || 1 });
      text = step < 0 ? char + text : text + char;
    }
    return null;
  };
  const left = scan(-1);
  const right = scan(1);
  if (!left || right === null) return null;
  const token = left + right;
  const start = token.search(/https?:\/\//i);
  if (start < 0 || start >= left.length || (start && !/[([{=:]/.test(token[start - 1]!))) return null;
  let url = token.slice(start).replace(/[.,;:!?]+$/, '');
  for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']] as const) {
    if (url.endsWith(close) && url.split(close).length > url.split(open).length) url = url.slice(0, -1);
  }
  if (left.length > start + url.length) return null;
  const target = terminalWebUrl(url);
  if (target && match) match(before.reverse().concat(after), start, start + url.length);
  return target;
}
