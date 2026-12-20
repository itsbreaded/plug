import { expect, it, vi } from 'vitest';
import { assignSpaceColors } from '../packages/default-bundle/layouts/default.js';

const rows = (...keys: string[]) => keys.map(key => ({ key, machine: key.includes('/') ? 'peer' : null }));

it('preserves legacy marks and manual overrides, including after reordering', () => {
  const random = vi.fn(() => 0);
  const saved = assignSpaceColors({ b: 1 }, rows('a', 'b'), random);
  expect(saved.bySpace).toEqual({ a: 3, b: 1 });
  expect(assignSpaceColors(saved, rows('b', 'a'), random)).toBe(saved);
  expect(random).not.toHaveBeenCalled();
});

it('draws from every other swatch without rerolling or repeating, even in batches', () => {
  const saved = assignSpaceColors({ a: 6 }, rows('a'));
  const choices = [0, 1, 2, 3, 4].map(i =>
    assignSpaceColors(saved, rows('a', 'b'), () => (i + 0.5) / 5).bySpace.b);
  expect(choices).toEqual([3, 4, 5, 2, 1]);
  const next = assignSpaceColors(saved, rows('a', 'b', 'c', 'peer/a'), () => 0);
  expect(next.bySpace).toEqual({ a: 6, b: 3, c: 6, 'peer/a': 3 });
  expect(assignSpaceColors(next, rows('a', 'b', 'c', 'd', 'peer/a'), () => 0).bySpace.d).toBe(4);
  expect(assignSpaceColors(saved, rows('replacement'), () => 0).bySpace.replacement).toBe(3);
});
