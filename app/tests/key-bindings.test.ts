import { expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppStorage } from '../src/main/storage';
import { chordFromEvent } from '../src/renderer/src/app/shortcut';

it('keeps removed defaults unbound on disk and restores the current bundle', () => {
  const bundledDir = mkdtempSync(join(tmpdir(), 'plug-keymap-'));
  const appHome = join(bundledDir, 'user');
  try {
    writeFileSync(join(bundledDir, 'keys.json'), JSON.stringify({ global: { f6: 'app.help' } }));
    writeFileSync(join(bundledDir, 'keys.darwin.json'), JSON.stringify({ global: { f6: 'app.palette' } }));
    const open = () => new AppStorage({ appHome, bundledDir });
    const defaults = open().getKeys(true);
    expect(defaults.global.f6).toBe(process.platform === 'darwin' ? 'app.palette' : 'app.help');
    open().setKeys({ global: { F6: '', F7: 'app.help' }, terminal: { 'ctrl-v': '' } });
    const keys = open().getKeys();
    expect(keys.global.f6).toBeUndefined();
    expect(keys.global.f7).toBe('app.help');
    expect(keys.terminal['ctrl-v']).toBeUndefined();
    expect(open().getKeys(true)).toEqual(defaults);
    expect(open().setKeys({ global: {}, terminal: {} })).toEqual(defaults);
  } finally {
    rmSync(bundledDir, { recursive: true, force: true });
  }
});

it('records dispatchable physical keys and ignores composition and lone modifiers', () => {
  const chord = (event: Partial<KeyboardEvent>) => chordFromEvent(event as KeyboardEvent);
  expect(chord({ key: '?', code: 'Slash', ctrlKey: true, shiftKey: true })).toBe('ctrl-shift-slash');
  expect(chord({ key: 'Control', code: 'ControlLeft' })).toBeNull();
  expect(chord({ key: 'a', code: 'KeyA', isComposing: true })).toBeNull();
});
