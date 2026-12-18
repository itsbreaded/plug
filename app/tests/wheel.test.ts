import { expect, it } from 'vitest';
import { WheelSteps, wheelUnits } from '../src/renderer/terminal/wheel';

it('recovers Windows wheel lines at fractional zoom and preserves line and page units', () => {
  for (const scale of [0.7, 1, 1.1, 1.25, 1.6]) {
    const pixels = Math.fround(-500 / (3 * scale));
    const units = wheelUnits(pixels, 0, 40, 18, scale);
    expect(new WheelSteps().take(units, 'mouse', false, 0, 40)).toBe(-5);
    expect(wheelUnits(3, 1, 40, 18, scale)).toBe(3);
    expect(wheelUnits(-1, 2, 40, 18, scale)).toBe(-40);
  }
  expect(wheelUnits(9, 0, 40, 18, 0)).toBe(0.5);
});

it('accumulates partial moves and resets on reversal, route change, axis change or pause', () => {
  const wheel = new WheelSteps();
  expect(wheel.take(-0.8, 'mouse', false, 1, 40)).toBe(0);
  expect(wheel.take(0.6, 'mouse', false, 2, 40)).toBe(0);
  expect(wheel.take(0.6, 'mouse', false, 3, 40)).toBe(1);
  expect(wheel.take(0.9, 'arrows', false, 4, 40)).toBe(0);
  expect(wheel.take(0.9, 'mouse', false, 5, 40)).toBe(0);
  expect(wheel.take(0.9, 'mouse', true, 6, 40)).toBe(0);
  expect(wheel.take(0.9, 'mouse', true, 500, 40)).toBe(0);
  expect(wheel.take(-5000, 'mouse', true, 501, 40)).toBe(-40);
});
