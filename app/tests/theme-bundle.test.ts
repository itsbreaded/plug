import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FALLBACK_THEME, shiftThemeHue, themeCssVariables, validateTheme } from '../src/renderer/src/app/theme';

const bundle = (rel: string) => fileURLToPath(new URL(`../packages/default-bundle/${rel}`, import.meta.url));

describe('theme tokens', () => {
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

  it('rotates palette colors while preserving alpha, grays and the original theme', () => {
    const original = { ...FALLBACK_THEME, background: '#300', shadow: 'rgb(100% 0% 0% / 40%)',
      warning: '#ff000080', foreground: '#ddd', ansi: ['#f00', '#000'] };
    const shifted = shiftThemeHue(original, 120);
    expect(shifted.background).toBe('#003300');
    expect(shifted.shadow).toBe('rgba(0, 255, 0, 0.4)');
    expect(shifted.warning).toBe('rgba(0, 255, 0, 0.5019607843137255)');
    expect(shifted.foreground).toBe('#ddd');
    expect(shifted.ansi).toEqual(['#00ff00', '#000']);
    expect(original.ansi).toEqual(['#f00', '#000']);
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
    expect(keys.terminal['ctrl-insert']).toBe('terminal.copy');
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
