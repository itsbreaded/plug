import type { TerminalBackground } from '@plug/sdk';

export function isTerminalBackground(input: unknown): input is TerminalBackground {
  if (!input || typeof input !== 'object') return false;
  const value = input as TerminalBackground;
  if (value.kind === 'plain') return true;
  if (!Number.isFinite(value.opacity) || value.opacity < 0 || value.opacity > 1) return false;
  if (value.kind === 'gradient') {
    return [value.from, value.to].every(color => typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color));
  }
  return value.kind === 'image' && typeof value.path === 'string' && !!value.path &&
    ['cover', 'contain', 'stretch', 'tile'].includes(value.fit);
}

export function readBackgrounds(input: unknown): Record<string, TerminalBackground> {
  const backgrounds: Record<string, TerminalBackground> = {};
  if (input && typeof input === 'object') {
    for (const [key, value] of Object.entries(input)) {
      if (/^(all|machine:.*|space:.+)$/.test(key) && isTerminalBackground(value)) backgrounds[key] = value;
    }
  }
  return backgrounds;
}
