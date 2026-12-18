import { expect, it } from 'vitest';
import { dimCellInk } from '../src/renderer/terminal/ghostty-surface';

const base = { char: 65, fg: 256, bg: 256, flags: 2 };

it('dims only foreground RGB and preserves bold and the original VT cell', () => {
  const cell = { ...base, flags: 3, fgRgb: 0xff0080, bgRgb: 0x00ff80 };
  expect(dimCellInk(cell, () => 0)).toEqual({ ...cell, flags: 1, fgRgb: 0x7f7f80 });
  expect(cell.flags).toBe(3);
  expect(cell.fgRgb).toBe(0xff0080);
});

it('uses the displayed default ink on normal and reversed backgrounds', () => {
  const ink = (reverse: boolean) => reverse ? 0 : 0xffffff;
  expect(dimCellInk({ ...base, bgRgb: 0x333333 }, ink).fgRgb).toBe(0x999999);
  expect(dimCellInk({ ...base, flags: 34, fgRgb: 0x333333 }, ink)).toEqual({
    ...base, flags: 32, fgRgb: 0x333333, bgRgb: 0x191919,
  });
});

it('leaves ordinary cells and dim text on the default background to WTerm', () => {
  const normal = { ...base, flags: 0, bgRgb: 0x333333 };
  expect(dimCellInk(normal, () => 0)).toBe(normal);
  expect(dimCellInk(base, () => 0)).toBe(base);
});
