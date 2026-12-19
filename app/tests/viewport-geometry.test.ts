import { describe, expect, it } from 'vitest';
import {
  resolvePreservedGrid,
  shouldAwaitFirstPaint,
  shouldDeferFit,
} from '../src/renderer/src/terminal/viewport-geometry';

describe('preserved remote grid decisions', () => {
  it('keeps a preserved core grid and records the pane fit used for the request', () => {
    expect(
      resolvePreservedGrid(
        { preservedSize: true, cols: 68, rows: 47 },
        { cols: 100, rows: 40 },
        { cols: 100, rows: 40 },
        null,
      ),
    ).toEqual({ preserved: true, startupFit: { cols: 100, rows: 40 } });
  });

  it('uses the request-time fit instead of stale rough request dimensions', () => {
    expect(
      resolvePreservedGrid(
        { preservedSize: true, cols: 68, rows: 47 },
        { cols: 100, rows: 39 },
        { cols: 98, rows: 41 },
        null,
      ),
    ).toEqual({ preserved: true, startupFit: { cols: 98, rows: 41 } });
  });

  it('preserves a reconnect before first paint when the response matches the surface grid', () => {
    expect(
      resolvePreservedGrid(
        { preservedSize: true, cols: 68, rows: 47 },
        { cols: 68, rows: 47 },
        { cols: 100, rows: 40 },
        { cols: 100, rows: 40 },
      ),
    ).toEqual({ preserved: true, startupFit: { cols: 100, rows: 40 } });
  });

  it('clears preservation when the core grid equals the fitted pane grid', () => {
    expect(
      resolvePreservedGrid(
        { preservedSize: true, cols: 100, rows: 40 },
        { cols: 68, rows: 47 },
        { cols: 100, rows: 40 },
        { cols: 100, rows: 40 },
      ),
    ).toEqual({ preserved: false, startupFit: null });
  });

  it('retains the existing fit for a hidden reconnect without a mounted pane', () => {
    expect(
      resolvePreservedGrid({ preservedSize: true, cols: 68, rows: 47 }, { cols: 68, rows: 47 }, null, {
        cols: 100,
        rows: 40,
      }),
    ).toEqual({ preserved: true, startupFit: { cols: 100, rows: 40 } });
    expect(
      resolvePreservedGrid({ preservedSize: true, cols: 68, rows: 47 }, { cols: 68, rows: 47 }, null, null),
    ).toEqual({ preserved: false, startupFit: null });
  });

  it('does not alter preservation state when the attach is not preserved', () => {
    expect(
      resolvePreservedGrid(
        { preservedSize: false, cols: 68, rows: 47 },
        { cols: 100, rows: 40 },
        { cols: 100, rows: 40 },
        { cols: 100, rows: 40 },
      ),
    ).toBeNull();
  });
});

describe('fit stabilization decisions', () => {
  it('confirms moderate remount shrinks but accepts recovery and settled fits', () => {
    const grid = { cols: 100, rows: 41 };
    const short = { cols: 100, rows: 33 };
    expect(shouldDeferFit(grid, short, false, true)).toBe(true);
    expect(shouldDeferFit(grid, short, true, true)).toBe(false);
    expect(shouldDeferFit(grid, grid, false, true)).toBe(false);
    expect(shouldDeferFit(short, grid, false, true)).toBe(false);
    expect(shouldDeferFit(grid, short, false)).toBe(false);
  });

  it('defers drastic or tiny shrinks until the layout settles', () => {
    expect(shouldDeferFit({ cols: 69, rows: 47 }, { cols: 69, rows: 22 }, false)).toBe(true);
    expect(shouldDeferFit({ cols: 69, rows: 47 }, { cols: 69, rows: 5 }, false)).toBe(true);
    expect(shouldDeferFit({ cols: 69, rows: 47 }, { cols: 25, rows: 47 }, false)).toBe(true);
    expect(shouldDeferFit({ cols: 69, rows: 47 }, { cols: 69, rows: 4 }, true)).toBe(false);
  });

  it('allows normal drags but confirms one-third collapses and minimum grids', () => {
    const previous = { cols: 120, rows: 36 };
    expect(shouldDeferFit(previous, { cols: 110, rows: 28 }, false)).toBe(false);
    expect(shouldDeferFit(previous, { cols: 120, rows: 24 }, false)).toBe(true);
    expect(shouldDeferFit(previous, { cols: 80, rows: 36 }, false)).toBe(true);
    expect(shouldDeferFit({ cols: 11, rows: 8 }, { cols: 10, rows: 8 }, false)).toBe(true);
    expect(shouldDeferFit({ cols: 11, rows: 6 }, { cols: 11, rows: 5 }, false)).toBe(true);
  });

  it('applies growth and ordinary small shrinks immediately', () => {
    expect(shouldDeferFit({ cols: 69, rows: 5 }, { cols: 69, rows: 47 }, false)).toBe(false);
    expect(shouldDeferFit({ cols: 69, rows: 47 }, { cols: 69, rows: 44 }, false)).toBe(false);
  });
});

describe('first-paint wait decisions', () => {
  it('waits only for an unattached surface that has not painted', () => {
    expect(shouldAwaitFirstPaint(false, false)).toBe(true);
    expect(shouldAwaitFirstPaint(false, true)).toBe(false);
    expect(shouldAwaitFirstPaint(true, false)).toBe(false);
    expect(shouldAwaitFirstPaint(true, true)).toBe(false);
  });
});
