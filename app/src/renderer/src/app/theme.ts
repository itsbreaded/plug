import type { ThemeTokens } from '@plug/sdk';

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

const REQUIRED_KEYS = [...REQUIRED_COLORS, 'ansi'] as const;

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|transparent)$/i.test(value.trim());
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

export function shiftThemeHue(theme: ThemeTokens, degrees: number): ThemeTokens {
  if (!Number.isFinite(degrees) || degrees % 360 === 0) return theme;
  const shifted = { ...theme };
  for (const key of ['accent', 'working', 'hover', 'selected', 'resizeHover'] as const) {
    const color = theme[key];
    if (color !== undefined) shifted[key] = `hsl(from ${color} calc(h + ${degrees}) s l)`;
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

export function applyTheme(theme: ThemeTokens): void {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(themeCssVariables(theme))) root.style.setProperty(key, value);
  root.style.colorScheme = theme.colorScheme ?? 'normal';
  document.body.style.background = theme.background;
  document.body.style.color = theme.foreground;
}
