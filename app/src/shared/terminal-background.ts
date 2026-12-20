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
    ['span', 'app', 'cover', 'contain', 'stretch', 'tile'].includes(value.fit);
}

export function readBackgrounds(input: unknown): { all?: TerminalBackground } {
  // Older settings also contained machine and Space keys. Only the client default applies.
  if (input && typeof input === 'object' && 'all' in input && isTerminalBackground(input.all)) {
    return { all: input.all };
  }
  return {};
}
