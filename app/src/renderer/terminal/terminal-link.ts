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

// WTerm positions count from the oldest retained row. Ghostty addresses history in reverse.
export function terminalLinkAt(core: LinkGrid, row: number, col: number): string | null {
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
  return left.length <= start + url.length ? terminalWebUrl(url) : null;
}
