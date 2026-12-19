import { describe, expect, it } from 'vitest';
import type { CopyRange, CopyRequest } from '../src/shared/automation';
import { copyQuery } from '../src/renderer/terminal/retained-text';

const point = (row: number, col: number) => ({ row, col });

function fixture(lines: string[], wraps: number[] = []) {
  const rows = lines.map(line => Array.from(line).map(chars => ({
    chars, char: chars.codePointAt(0)!, width: 1, fg: 0, bg: 0, flags: 0,
  })));
  const grid = {
    size: rows.length, width: (row: number) => rows[row]!.length,
    wraps: (row: number) => wraps.includes(row),
    cell: (row: number, col: number) => rows[row]![col]!,
  };
  const search = (query: string, cursor = point(0, 0), direction: 'forward' | 'backward' = 'forward', previous?: CopyRange) =>
    copyQuery(grid, { cursor, query, direction, previous, contentRevision: 'v' }, 'v');
  const move = (motion: Extract<CopyRequest, { motion: string }>['motion'], cursor = point(0, 0)) => {
    const result = copyQuery(grid, { motion, cursor }, 'v');
    if (!('cursor' in result)) throw Error('expected cursor');
    return result.cursor;
  };
  return { rows, grid, search, move };
}

describe('retained copy queries', () => {
  it('matches literal text with smart case across confirmed wraps only', () => {
    const { search } = fixture(['a.B', 'a.b', 'A.b', 'a', '.B'], [3]);
    expect(search('a.b')).toMatchObject({ total: 4, current: 1, currentGlobal: 1 });
    expect(search('a.B')).toMatchObject({ total: 2, current: 1 });
    expect(search('Ba')).toMatchObject({ total: 0, current: null, currentGlobal: null });
    expect(search('')).toMatchObject({ total: 0, matches: [] });
    expect(() => search('\u754c'.repeat(1366))).toThrow(/4096/);
  });

  it('uses inclusive display cells without matching inside a grapheme', () => {
    const { search, rows, move } = fixture(['a__', 'X_'], [0]);
    Object.assign(rows[0]![1]!, { chars: 'e\u0301' });
    Object.assign(rows[0]![2]!, { spacerHead: true });
    Object.assign(rows[1]![0]!, { chars: '\u754c', width: 2 });
    Object.assign(rows[1]![1]!, { width: 0 });
    expect(search('e')).toMatchObject({ total: 0 });
    expect(search('e\u0301\u754c')).toMatchObject({ matches: [{ start: point(0, 1), end: point(1, 1) }] });
    expect(move('next_word_end')).toEqual(point(1, 0));
    expect(move('previous_word_start', point(1, 1))).toEqual(point(0, 0));
  });

  it('centers at most 1024 ranges while counting all matches and wrapping in both directions', () => {
    const { search } = fixture(['x'.repeat(3000)]);
    for (const index of [0, 1, 511, 512, 999, 1500, 2488, 2999]) {
      const previous = { start: point(0, index), end: point(0, index) };
      for (const direction of ['forward', 'backward'] as const) {
        const target = (index + (direction === 'forward' ? 1 : -1) + 3000) % 3000;
        const start = Math.min(Math.max(0, target - 512), 3000 - 1024);
        const found = search('x', point(0, 100), direction, previous);
        expect(found).toMatchObject({ total: 3000, currentGlobal: target, current: target - start });
        if (!('matches' in found)) throw Error('expected matches');
        expect(found.matches).toHaveLength(1024);
        expect(found.matches[0]!.start).toEqual(point(0, start));
        expect(found.matches.at(-1)!.end).toEqual(point(0, start + 1023));
      }
    }
  });

  it('distinguishes punctuation runs from whitespace and crosses only soft line boundaries within words', () => {
    const { move } = fixture(['  a_b../cd', 'ef  hi  ', ' ', 'end'], [0]);
    expect(move('line_end')).toEqual(point(0, 9));
    expect(move('first_non_blank')).toEqual(point(0, 2));
    expect(move('next_word_start', point(0, 2))).toEqual(point(0, 5));
    expect(move('previous_word_start', point(1, 1))).toEqual(point(0, 8));
    expect(move('next_word_end', point(0, 8))).toEqual(point(1, 1));
    expect(move('next_big_word_start', point(0, 2))).toEqual(point(1, 4));
    expect(move('previous_big_word_start', point(1, 4))).toEqual(point(0, 2));
    expect(move('next_big_word_end', point(0, 3))).toEqual(point(1, 1));
    expect(move('next_paragraph', point(0, 3))).toEqual(point(2, 3));
    expect(move('previous_paragraph', point(3, 1))).toEqual(point(2, 1));
    expect(move('next_word_start', point(1, 4))).toEqual(point(3, 0));
    expect(move('next_word_end', point(3, 2))).toEqual(point(3, 2));
  });
});
