import { isTerminalBackground } from '../../../shared/terminal-background';
import type { ThemeAdjustments, ThemeTokens } from '@plug/sdk';

export const FALLBACK_THEME: ThemeTokens = {
  name: 'Kernel Fallback',
  background: '#0b0f14',
  foreground: '#e6edf3',
  muted: '#9aa7b4',
  dim: '#6b7785',
  border: '#25303c',
  chrome: '#0f151c',
  surface: '#111821',
  raised: '#18222d',
  hover: '#1d2a37',
  selected: '#243748',
  accent: '#58a6ff',
  selectionBg: 'rgba(88,166,255,0.32)',
  working: '#58a6ff',
  blocked: '#f0b35b',
  done: '#5bc48b',
  danger: '#f06b6b',
  warning: '#f0b35b',
  ansi: [
    '#26323e',
    '#f06b6b',
    '#5bc48b',
    '#f0b35b',
    '#58a6ff',
    '#b58cff',
    '#4dc4d4',
    '#d6dee7',
    '#6b7785',
    '#ff8a8a',
    '#7ee0a7',
    '#ffd08a',
    '#8cc8ff',
    '#d0b3ff',
    '#7fe3ee',
    '#ffffff',
  ],
};

const REQUIRED_COLORS = [
  'background',
  'foreground',
  'muted',
  'dim',
  'border',
  'chrome',
  'surface',
  'raised',
  'hover',
  'selected',
  'accent',
  'working',
  'blocked',
  'done',
  'danger',
  'warning',
] as const;


function isColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const color = value.trim();
  if (/^(#[0-9a-f]{3,4}|#[0-9a-f]{6}(?:[0-9a-f]{2})?|transparent)$/i.test(color)) return true;
  return /^rgba?\([^)]+\)$/i.test(color) && (typeof CSS === 'undefined' || CSS.supports('color', color));
}

export function validateTheme(raw: unknown): ThemeTokens {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('theme must be a JSON object');
  const record = raw as Record<string, unknown>;
  for (const key of REQUIRED_COLORS) {
    if (!isColor(record[key])) throw new Error(`theme.${key} must be a color string`);
  }
  const ansi = record.ansi;
  if (!Array.isArray(ansi) || ansi.length < 16 || ansi.slice(0, 16).some((c) => !isColor(c))) {
    throw new Error('theme.ansi must contain at least 16 color strings');
  }
  const theme: ThemeTokens = {
    background: record.background as string,
    foreground: record.foreground as string,
    muted: record.muted as string,
    dim: record.dim as string,
    border: record.border as string,
    chrome: record.chrome as string,
    surface: record.surface as string,
    raised: record.raised as string,
    hover: record.hover as string,
    selected: record.selected as string,
    accent: record.accent as string,
    working: record.working as string,
    blocked: record.blocked as string,
    done: record.done as string,
    danger: record.danger as string,
    warning: record.warning as string,
    ansi: ansi.slice(0, 16).map(String),
  };
  if (record.terminalBackground !== undefined) {
    if (!isTerminalBackground(record.terminalBackground)) throw new Error('Invalid theme.terminalBackground');
    theme.terminalBackground = record.terminalBackground;
  }
  if (typeof record.name === 'string') theme.name = record.name;
  for (const key of ['shadow', 'scrim'] as const) {
    if (record[key] === undefined) continue;
    if (!isColor(record[key])) throw new Error(`theme.${key} must be a color string`);
    theme[key] = record[key].trim();
  }
  const { workingIndicator, colorScheme } = record;
  if (workingIndicator !== undefined) {
    if (workingIndicator !== 'spinner' && workingIndicator !== 'pulse') {
      throw new Error('theme.workingIndicator must be "spinner" or "pulse"');
    }
    theme.workingIndicator = workingIndicator;
  }
  if (colorScheme !== undefined) {
    if (colorScheme !== 'light' && colorScheme !== 'dark') {
      throw new Error('theme.colorScheme must be "light" or "dark"');
    }
    theme.colorScheme = colorScheme;
  }
  if (record.scrollbar !== undefined) {
    if (!isColor(record.scrollbar)) throw new Error('theme.scrollbar must be a color string');
    theme.scrollbar = record.scrollbar.trim();
  }
  if (record.scrollbarHover !== undefined) {
    if (!isColor(record.scrollbarHover)) throw new Error('theme.scrollbarHover must be a color string');
    theme.scrollbarHover = record.scrollbarHover.trim();
  }
  if (record.resize !== undefined) {
    if (!isColor(record.resize)) throw new Error('theme.resize must be a color string');
    theme.resize = record.resize.trim();
  }
  if (record.resizeHover !== undefined) {
    if (!isColor(record.resizeHover)) throw new Error('theme.resizeHover must be a color string');
    theme.resizeHover = record.resizeHover.trim();
  }
  if (record.selectionBg !== undefined) {
    if (!isColor(record.selectionBg)) throw new Error('theme.selectionBg must be a color string');
    theme.selectionBg = record.selectionBg.trim();
  }
  return theme;
}

function adjustColor(color: string, degrees: number, brightness = 0, saturation = 0, tint = false): string {
  if (degrees % 360 === 0 && !brightness && !saturation) return color;
  const text = color.trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}(?:[0-9a-f]{2})?)$/i.exec(text)?.[1];
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(text)?.[1];
  const component = (part: string, scale: number) => {
    if (part.toLowerCase() === 'none') return 0;
    return part.endsWith('%') ? Number.parseFloat(part) * scale / 100 : Number(part);
  };

  let channels: number[];
  let alpha = 1;
  if (hex) {
    const pairs = hex.length < 5 ? [...hex].map(digit => digit + digit) : hex.match(/../g) ?? [];
    channels = pairs.slice(0, 3).map(pair => Number.parseInt(pair, 16));
    if (pairs[3]) alpha = Number.parseInt(pairs[3], 16) / 255;
  } else if (rgb) {
    const parts = rgb.trim().split(/[\s,\/]+/);
    channels = parts.slice(0, 3).map(part => component(part, 255));
    if (parts[3]) alpha = component(parts[3], 1);
  } else {
    return color;
  }
  if (!channels.every(Number.isFinite) || !Number.isFinite(alpha) || alpha <= 0) return color;
  const [r = 0, g = 0, b = 0] = channels.map(value => Math.min(255, Math.max(0, value)));
  const low = Math.min(r, g, b);
  const high = Math.max(r, g, b);
  const range = high - low;
  // Give neutral surfaces a subtle tint in advanced mode. Fade it out at
  // both ends so a full turn always restores the original gray.
  const tintRange = tint ? Math.min(18, low * 0.6, (255 - high) * 0.6) * Math.sin(degrees * Math.PI / 360) : 0;
  const chroma = Math.max(range, tintRange);
  if (!chroma && !brightness && saturation <= 0) return color;
  const original = !range ? 0 : high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  function rotate(start: number, amount: number) {
    const sector = ((start + degrees / 60) % 6 + 6) % 6;
    const mid = amount * (1 - Math.abs(sector % 2 - 1));
    return [[amount, mid, 0], [mid, amount, 0], [0, amount, mid],
      [0, mid, amount], [mid, 0, amount], [amount, 0, mid]][Math.floor(sector)]!;
  }
  // Nearly gray surfaces may have different underlying hues. Add the
  // same tint to all of them so panels and the background stay together.
  const extra = chroma - range;
  const tintChannels = extra ? rotate(0, extra) : undefined;
  const channelsAfterHue = rotate(original, range).map((channel, index) =>
    channel + low + (tintChannels?.[index] ?? 0) - extra / 2);
  // Interpolate toward gray or full saturation at constant HSL lightness.
  // A neutral starting color takes its hue from the slider.
  const min = Math.min(...channelsAfterHue);
  const max = Math.max(...channelsAfterHue);
  const center = (max + min) / 2;
  const limit = Math.min(center, 255 - center);
  const neutralHue = max === min ? rotate(0, 1) : undefined;
  const result = channelsAfterHue.map((channel, index) => {
    const fraction = neutralHue ? neutralHue[index]! : (channel - min) / (max - min);
    const target = saturation > 0 ? center + (2 * fraction - 1) * limit : center;
    const value = channel + (target - channel) * Math.abs(saturation) / 100;
    const endpoint = brightness > 0 ? 255 : 0;
    return Math.round(value + (endpoint - value) * Math.abs(brightness) / 100);
  });
  return alpha < 1
    ? `rgba(${result.join(', ')}, ${alpha})`
    : '#' + result.map(channel => channel.toString(16).padStart(2, '0')).join('');
}

export function shiftThemeHue(theme: ThemeTokens, degrees: number, adjustments?: ThemeAdjustments): ThemeTokens {
  if (!Number.isFinite(degrees) || (degrees % 360 === 0 && !adjustments?.advanced)) return theme;
  const shifted = { ...theme };
  const advanced = adjustments?.advanced ? adjustments : undefined;
  // Both modes share the same roles. A status may use the same starting
  // color as the accent but must retain its meaning when the accent moves.
  for (const key of ['background', 'chrome', 'surface', 'raised', 'hover', 'border', 'resize'] as const) {
    const color = theme[key];
    if (!color) continue;
    const base = adjustColor(color, degrees);
    shifted[key] = advanced ? adjustColor(base, advanced.backgroundHue, advanced.backgroundBrightness, advanced.backgroundSaturation, true) : base;
  }
  for (const key of ['accent', 'selected', 'selectionBg', 'resizeHover'] as const) {
    const color = theme[key];
    if (!color) continue;
    const base = adjustColor(color, degrees);
    shifted[key] = advanced ? adjustColor(base, advanced.accentHue, advanced.accentBrightness, advanced.accentSaturation, true) : base;
  }
  return shifted;
}

export function themeCssVariables(theme: ThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const key of REQUIRED_COLORS) vars[`--plug-${key}`] = String(theme[key]);
  for (let i = 0; i < 16; i++) vars[`--plug-ansi-${i}`] = theme.ansi[i] || '#888888';
  vars['--plug-scrollbar'] =
    typeof theme.scrollbar === 'string'
      ? theme.scrollbar
      : `color-mix(in srgb, ${theme.foreground} 24%, transparent)`;
  vars['--plug-scrollbar-hover'] =
    typeof theme.scrollbarHover === 'string'
      ? theme.scrollbarHover
      : `color-mix(in srgb, ${theme.foreground} 42%, transparent)`;
  vars['--plug-resize'] = typeof theme.resize === 'string' ? theme.resize : theme.border;
  vars['--plug-resize-hover'] = typeof theme.resizeHover === 'string' ? theme.resizeHover : theme.accent;
  vars['--term-selection-bg'] =
    typeof theme.selectionBg === 'string'
      ? theme.selectionBg
      : `color-mix(in srgb, ${theme.accent} 32%, transparent)`;
  vars['--plug-shadow'] = theme.shadow ?? 'rgb(0 0 0 / 35%)';
  vars['--plug-scrim'] = theme.scrim ?? 'rgb(0 0 0 / 45%)';
  vars['--plug-font-ui'] = '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
  vars['--plug-font-mono'] = '"Cascadia Mono", "Consolas", "Courier New", monospace';
  return vars;
}

export function applyWindowTheme(doc: Document, theme: ThemeTokens): void {
  const root = doc.documentElement;
  for (const [key, value] of Object.entries(themeCssVariables(theme))) root.style.setProperty(key, value);
  root.style.colorScheme = theme.colorScheme ?? 'normal';
}

export function applyTheme(theme: ThemeTokens): void {
  applyWindowTheme(document, theme);
  document.body.style.background = theme.background;
  document.body.style.color = theme.foreground;
}
