export type WheelRoute = 'history' | 'mouse' | 'arrows';

// Chromium's Windows wheel builder converts the system's configured line
// count to 100 pixels per three lines. Blink exposes that in CSS pixels.
export function wheelUnits(delta: number, mode: number, page: number, cell: number, windowsScale: number) {
  if (mode === 1) return delta;
  if (mode === 2) return delta * page;
  return windowsScale ? delta * windowsScale * 0.03 : delta / cell;
}

/** One accumulator per terminal. Never transfer partial input to another route. */
export class WheelSteps {
  private remainder = 0;
  private last = -Infinity;
  private route = '';

  take(units: number, route: WheelRoute, horizontal: boolean, time: number, limit: number) {
    const key = route + (horizontal ? '-x' : '-y');
    if (key !== this.route || time - this.last > 250 || units * this.remainder < 0) {
      this.remainder = 0;
    }
    this.route = key;
    this.last = time;
    const total = this.remainder + units;
    // Chromium wheel distances can be a float just below an integer.
    const rounded = Math.round(total);
    const value = Math.abs(total - rounded) < 0.0001 ? rounded : total;
    const steps = Math.trunc(value);
    this.remainder = value - steps;
    return Math.max(-limit, Math.min(limit, steps)) || 0;
  }
}
