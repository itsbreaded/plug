import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FALLBACK_THEME, shiftThemeHue, themeCssVariables, validateTheme } from '../src/renderer/src/app/theme';
import { themeAdjustments } from '../src/shared/theme-adjustments';
import { imagePalette, sampleGradient } from '../src/renderer/src/app/imagePalette';

const bundle = (rel: string) => fileURLToPath(new URL(`../packages/default-bundle/${rel}`, import.meta.url));

describe('theme tokens', () => {
  it('derives gradient colors from both stops before opacity blending', () => {
    const colors = sampleGradient('#000000', '#0000ff');
    expect(colors.colorScheme).toBe('dark');
    expect(sampleGradient('#000000', '#ff0000').accent).not.toBe(colors.accent);
    expect(sampleGradient('#ffffff', '#0000ff').background).not.toBe(colors.background);
    expect(sampleGradient('#ffffff', '#ffffff').colorScheme).toBe('light');
  });

  it('samples visible colors, including a smaller saturated accent, and handles transparent images', () => {
    const background = [20, 25, 30, 255];
    const pixels = [...background, ...background, 255, 60, 0, 255];
    const palette = validateTheme(imagePalette(pixels));
    expect(palette.colorScheme).toBe('dark');
    expect(palette.accent).toMatch(/^#ff/);
    expect(imagePalette([...pixels, 0, 255, 255, 0])).toEqual(imagePalette(pixels));
    expect(imagePalette([0, 255, 255, 0])).toBeNull();
    expect(imagePalette([0, 0, 255, 255]).accent).not.toEqual(palette.accent);
  });

  it('keeps foreground and accent legible for flat, light, dark and saturated artwork', () => {
    function luminance(hex: string) {
      const linear = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
    }
    for (const rgb of [[0,0,0], [255,255,255], [124,124,124], [0,255,0], [0,0,255], [255,195,32]]) {
      const palette = validateTheme(imagePalette([...rgb, 255]));
      for (const fill of [palette.background, palette.surface]) {
        for (const ink of [palette.foreground, palette.accent]) {
          const a = luminance(fill), b = luminance(ink);
          expect((Math.max(a,b) + .05) / (Math.min(a,b) + .05)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('accepts the fallback theme and bundled themes', () => {
    expect(validateTheme(FALLBACK_THEME).background).toBe(FALLBACK_THEME.background);
    const files = fs.readdirSync(bundle('themes')).filter((file) => file.endsWith('.json'));
    expect(files).toEqual(expect.arrayContaining(['dark.json', 'light.json', 'cyberpunk.json', 'modern-dark.json', 'graphite-aqua.json']));
    for (const file of files) {
      const raw = JSON.parse(fs.readFileSync(bundle(`themes/${file}`), 'utf8'));
      const theme = validateTheme(raw);
      expect(theme.ansi).toHaveLength(16);
      expect(theme.background).toMatch(/^#/);
      expect(typeof theme.selectionBg).toBe('string');
    }
  });

  it('keeps optional appearance tokens and defaults older themes', () => {
    const theme = validateTheme({ ...FALLBACK_THEME, workingIndicator: 'pulse',
      shadow: '#33221166', scrim: '#11223388', colorScheme: 'dark' });
    expect(theme.workingIndicator).toBe('pulse');
    expect(theme.colorScheme).toBe('dark');
    expect(themeCssVariables(theme)).toMatchObject({ '--plug-shadow': '#33221166', '--plug-scrim': '#11223388' });
    expect(themeCssVariables(validateTheme(FALLBACK_THEME))['--plug-shadow']).toBeTruthy();
    expect(() => validateTheme({ ...FALLBACK_THEME, workingIndicator: 'unknown' })).toThrow(/workingIndicator/);
    expect(() => validateTheme({ ...FALLBACK_THEME, colorScheme: 'unknown' })).toThrow(/colorScheme/);
    expect(() => validateTheme({ ...FALLBACK_THEME, shadow: 'not a color' })).toThrow(/shadow/);
  });

  it('tints neutral surfaces independently and restores the basic palette at a full turn', () => {
    const theme = validateTheme(JSON.parse(fs.readFileSync(bundle('themes/modern-dark.json'), 'utf8')));
    const base = shiftThemeHue(theme, 90);
    const options = themeAdjustments({ advanced: true, backgroundHue: 180 });
    const tinted = shiftThemeHue(theme, 90, options);
    expect(tinted.background).not.toBe(base.background);
    expect(tinted.accent).toBe(base.accent);
    expect(tinted.ansi).toEqual(base.ansi);
    expect(shiftThemeHue(theme, 90, { ...options, backgroundHue: 360 })).toEqual(base);
    expect(shiftThemeHue(theme, 90, { ...options, advanced: false })).toEqual(base);
  });

  it('bounds saved adjustments and keeps selection opacity when changing accents', () => {
    const options = themeAdjustments({ advanced: true, backgroundHue: NaN, accentHue: 410, accentBrightness: -50 });
    expect(options).toEqual({ advanced: true, backgroundHue: 0, backgroundBrightness: 0, backgroundSaturation: 0,
      accentHue: 360, accentBrightness: -40, accentSaturation: 0 });
    const theme = { ...FALLBACK_THEME, selectionBg: 'rgba(100, 200, 50, 0.2)' };
    const result = shiftThemeHue(theme, 0, options);
    expect(result.selectionBg).toBe('rgba(60, 120, 30, 0.2)');
    expect(result.background).toBe(theme.background);
    expect(result.foreground).toBe(theme.foreground);
  });

  it('adjusts saturation around the original lightness and retains alpha', () => {
    const base = { ...FALLBACK_THEME, background: '#804040', accent: '#408040', selectionBg: '#40804080' };
    const options = themeAdjustments({ advanced: true, backgroundSaturation: -150, accentSaturation: 150 });
    const adjusted = shiftThemeHue(base, 0, options);
    expect(adjusted.background).toBe('#606060');
    expect(adjusted.accent).toBe('#00c000');
    expect(adjusted.selectionBg).toBe('rgba(0, 192, 0, 0.5019607843137255)');
    expect(shiftThemeHue({ ...base, accent: '#808080' }, 0, { ...options, accentHue: 120 }).accent).toBe('#01ff01');
    expect(shiftThemeHue(base, 0, themeAdjustments({ advanced:true }))).toEqual(base);
  });

  it('only shifts backgrounds and accents, even when status and accent start identical', () => {
    const original = { ...FALLBACK_THEME, background: '#300', accent: '#f00', working: '#f00',
      selectionBg: 'rgb(100% 0% 0% / 40%)', resizeHover: '#ff000080', border: '#ddd' };
    const shifted = shiftThemeHue(original, 120);
    expect(shifted.background).toBe('#003300');
    expect(shifted.accent).toBe('#00ff00');
    expect(shifted.selectionBg).toBe('rgba(0, 255, 0, 0.4)');
    expect(shifted.resizeHover).toBe('rgba(0, 255, 0, 0.5019607843137255)');
    expect(shifted.border).toBe('#ddd');
    const advanced = shiftThemeHue(original, 120, themeAdjustments({ advanced:true, accentHue:90 }));
    for (const key of ['working', 'done', 'blocked', 'danger', 'warning', 'foreground', 'muted', 'dim', 'ansi'] as const) {
      expect(shifted[key]).toEqual(original[key]);
      expect(advanced[key]).toEqual(original[key]);
    }
    expect(shiftThemeHue(original, 360)).toBe(original);
  });

  it('rejects missing colors, invalid colors and short ansi palettes', () => {
    expect(() => validateTheme(null)).toThrow(/JSON object/);
    expect(() => validateTheme({ ...FALLBACK_THEME, background: 'not-a-color' })).toThrow(/background/);
    expect(() => validateTheme({ ...FALLBACK_THEME, selectionBg: 'not-a-color' })).toThrow(/selectionBg/);
    expect(() => validateTheme({ ...FALLBACK_THEME, ansi: ['#000000'] })).toThrow(/ansi/);
    const missing = { ...FALLBACK_THEME } as Record<string, unknown>;
    delete missing.accent;
    expect(() => validateTheme(missing)).toThrow(/accent/);
  });
});

describe('bundled default bundle', () => {
  it('contains valid settings, keys, layouts, plugins and template files', () => {
    const settings = JSON.parse(fs.readFileSync(bundle('settings.json'), 'utf8'));
    expect(settings.layout).toBe('default');
    expect(settings.theme).toBe('dark');
    expect(settings.paneFocusAnimation).toBe('trace');
    expect(settings.animatePaneClicks).toBe(true);
    expect(settings).not.toHaveProperty('terminalCopyOnSelect');
    expect(settings).not.toHaveProperty('terminalClipboardWrites');
    const keys = JSON.parse(fs.readFileSync(bundle('keys.json'), 'utf8'));
    expect(keys.global['ctrl-shift-p']).toBe('app.palette');
    expect(keys.terminal['ctrl-v']).toBe('terminal.paste_image');
    expect(keys.terminal['ctrl-shift-c']).toBe('terminal.copy');
    expect(keys.terminal['ctrl-c']).toBe('terminal.copy_when_selected');
    expect(keys.global['ctrl-c']).toBeUndefined();
    expect(keys.terminal.esc).toBe('terminal.clear_selection');
    expect(keys.terminal['shift-esc']).toBe('terminal.dismiss_transient');
    expect(keys.terminal['ctrl-insert']).toBe('terminal.copy');
    expect(keys.terminal['ctrl-home']).toBe('terminal.scroll_top');
    expect(keys.terminal['ctrl-end']).toBe('terminal.scroll_bottom');
    expect(keys.terminal['ctrl-delete']).toBe('terminal.delete_word_forward');
    expect(keys.terminal['ctrl-shift-home']).toBe('terminal.input_start');
    expect(keys.terminal['ctrl-shift-end']).toBe('terminal.input_end');
    expect(keys.terminal['ctrl-shift-a']).toBe('terminal.select_all');
    expect(keys.terminal['ctrl-a']).toBeUndefined();
    for (const layout of ['layouts/default.js', 'layouts/minimal.js']) {
      expect(fs.statSync(bundle(layout)).size).toBeGreaterThan(100);
    }
    const template = JSON.parse(
      fs.readFileSync(fileURLToPath(new URL('../packages/mod-template/mod.json', import.meta.url)), 'utf8'),
    );
    expect(template.id).toBeTruthy();
    expect(Array.isArray(template.palette)).toBe(true);
  });
});
