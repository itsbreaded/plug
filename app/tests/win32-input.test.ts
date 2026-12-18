import { expect, it } from 'vitest';
import { Win32Input } from '../src/renderer/terminal/win32-input';

const escapePair = '\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_';

it('tracks Win32 input per terminal through split mode lists and attach replay', () => {
  const input = new Win32Input();
  const other = new Win32Input();
  for (const byte of Buffer.from('text\x1b[?1004;9001;1049h')) input.observe(Uint8Array.of(byte));
  expect(input.escape(0)).toBe(escapePair);
  expect(other.escape(0)).toBe('\x1b');
  expect(input.escape(1)).toBe('\x1b');
  input.observe(Buffer.from('\x1b[?1004l\x1b[?9001l'));
  expect(input.escape(0)).toBe('\x1b');
});

it('ignores unrelated control sequences and recovers at the next escape', () => {
  const input = new Win32Input();
  input.observe(Buffer.from('\x1b[9001h\x1b[?90010h\x1b[?9001$p\x1b[?9001'));
  expect(input.escape(0)).toBe('\x1b');
  input.observe(Buffer.from('\x1b[?9001h\x1b[?1049l'));
  expect(input.escape(0)).toBe(escapePair);
});
