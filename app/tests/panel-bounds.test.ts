import { expect, it } from 'vitest';
import { panelBounds } from '../src/main/window-state';

const primary = { x: 0, y: 32, width: 1200, height: 780 };
const left = { ...primary, x: -1200 };
const saved = { x: -830, y: 70, width: 680, height: 600, maximized: false };

it('keeps normal panel bounds on the original display, without main window minimums', () => {
  expect(panelBounds(saved, [primary, left])).toEqual({ x: -830, y: 70, width: 680, height: 600 });
  expect(panelBounds(null, [primary])).toBeUndefined();
  expect(panelBounds(saved, [])).toBeUndefined();
});

it('recovers a missing display and keeps the title bar inside the work area', () => {
  expect(panelBounds(saved, [primary])).toEqual({ x: 0, y: 70, width: 680, height: 600 });
  expect(panelBounds({ ...saved, x: 1080, y: -90, height: 920 }, [primary]))
    .toEqual({ x: 520, y: 32, width: 680, height: 780 });
});
