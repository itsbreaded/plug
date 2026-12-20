import type { ThemeAdjustments } from '@plug/sdk';

export function themeAdjustments(value: unknown): ThemeAdjustments {
  const input = (value ?? {}) as Partial<ThemeAdjustments>;
  const clamp = (n: unknown, min: number, max: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : 0;
  return {
    advanced: input.advanced === true,
    backgroundBrightness: clamp(input.backgroundBrightness, -40, 40),
    backgroundSaturation: clamp(input.backgroundSaturation, -100, 100),
    backgroundHue: clamp(input.backgroundHue, 0, 360),
    accentSaturation: clamp(input.accentSaturation, -100, 100),
    accentHue: clamp(input.accentHue, 0, 360),
    accentBrightness: clamp(input.accentBrightness, -40, 40),
  };
}
