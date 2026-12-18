import { expect, test } from 'vitest';
import { terminalWebUrl } from '../src/shared/terminal-link';
import { terminalLinkAt } from '../src/renderer/terminal/terminal-link';

function grid(text: string, linkUri?: string) {
  const getCell = (_row: number, col: number) => ({
    char: text.charCodeAt(col),
    fg: 0,
    bg: 0,
    flags: 0,
    linkUri,
  });
  return {
    getCols: () => text.length,
    getRows: () => 1,
    getScrollbackCount: () => 0,
    getCell,
    getScrollbackCell: getCell,
  };
}

test('only explicit web URLs can reach the desktop opener', () => {
  for (const value of [
    null,
    {},
    'file:///x',
    'javascript:alert(1)',
    'data:text/html,x',
    '//example.org',
    'https:///bad',
    'https://bad port',
    'http://u:p@example.org',
    'http://x\n.test',
  ]) {
    expect(terminalWebUrl(value)).toBeNull();
  }
  expect(terminalWebUrl('http://localhost:3000/?a=1#b')).toBe('http://localhost:3000/?a=1#b');
});

test('OSC 8 destinations take precedence over visible URLs', () => {
  expect(terminalLinkAt(grid('http://visible', 'https://actual.test'), 0, 3)).toBe('https://actual.test/');
  expect(terminalLinkAt(grid('http://visible', 'file:///private'), 0, 3)).toBeNull();
});

test('only clicks inside the URL count, retaining paired punctuation', () => {
  const line = 'See (https://example.org/a(b)).';
  expect(terminalLinkAt(grid(line), 0, 9)).toBe('https://example.org/a(b)');
  for (const col of [0, 3, 4, line.length - 2, line.length - 1]) {
    expect(terminalLinkAt(grid(line), 0, col)).toBeNull();
  }
});

test('join soft wraps across history and viewport in both directions', () => {
  const core = {
    ...grid('test/path  '),
    getScrollbackCount: () => 1,
    getScrollbackCell: grid('https://ex.').getCell,
    getScrollbackRowMetadata: () => ({ wrapsToNext: true, continuesPrevious: false }),
    getRowMetadata: () => ({ wrapsToNext: false, continuesPrevious: true }),
  };
  for (const row of [0, 1]) expect(terminalLinkAt(core, row, 3)).toBe('https://ex.test/path');
  core.getRowMetadata = () => ({ wrapsToNext: false, continuesPrevious: false });
  expect(terminalLinkAt(core, 1, 3)).toBeNull();
});
