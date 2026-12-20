import { expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppStorage } from '../src/main/storage';
import { chordFromEvent, zoomShortcut } from '../src/renderer/src/app/shortcut';
import { loadWtermScript, terminalInput } from '../scripts/wterm-input';

it('serves WTerm JS without dangling map references and leaves other modules alone', async () => {
  for (const entry of ['dom/dist/input', 'core/dist/index']) {
    const path = fileURLToPath(new URL('../node_modules/@wterm/' + entry + '.js', import.meta.url));
    const code = await loadWtermScript(path + '?v=1234');
    expect(code).toBe(readFileSync(path, 'utf8').split('//# sourceMappingURL=')[0]);
  }
  expect(await loadWtermScript('/src/index.js')).toBeUndefined();
});

it('leaves browser shortcuts out of the installed WTerm encoder in dev and production', () => {
  const path = fileURLToPath(new URL('../node_modules/@wterm/dom/dist/input.js', import.meta.url));
  const source = readFileSync(path, 'utf8');
  for (const id of [path, path + '?v=1234']) {
    const code = terminalInput(source, id);
    expect(code).toContain('this.keyToSequence(e)');
    expect(code).toContain('encodeKittyKey(e,');
    expect(code).not.toMatch(/this\.tabExitArmed &&|selectionActions\.selectAll|execCommand\("copy"\)|e\.key === "v"/);
  }
  expect(() => terminalInput('changed upstream', path)).toThrow('Review WTerm');
});

it('keeps removed defaults unbound on disk and restores the current bundle', () => {
  const bundledDir = mkdtempSync(join(tmpdir(), 'plug-keymap-'));
  const appHome = join(bundledDir, 'user');
  try {
    writeFileSync(join(bundledDir, 'keys.json'), JSON.stringify({ global: { f6: 'app.help' } }));
    writeFileSync(join(bundledDir, 'keys.darwin.json'), JSON.stringify({ global: { f6: 'app.palette' } }));
    const open = () => new AppStorage({ appHome, bundledDir });
    const defaults = open().getKeys(true);
    expect(defaults.terminal).toEqual({});
    expect(defaults.global['ctrl-shift-p']).toBeUndefined();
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

it('resolves plus and keypad zoom aliases without overriding custom shortcuts', () => {
  const plus = { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true, metaKey: false } as KeyboardEvent;
  const defaults = { 'ctrl-equal':'app.zoom_in' };
  expect(zoomShortcut(plus, defaults)).toBe('app.zoom_in');
  expect(zoomShortcut(plus, { ...defaults, 'ctrl-shift-equal':'app.palette' })).toBeUndefined();
  expect(zoomShortcut(plus, {})).toBeUndefined();
  expect(zoomShortcut({ ...plus, isComposing:true }, defaults)).toBeUndefined();
  expect(zoomShortcut({ ...plus, key:'k', code:'KeyK' }, { 'ctrl-shift-k':'app.zoom_reset' })).toBe('app.zoom_reset');
  expect(zoomShortcut({ ...plus, ctrlKey:false, metaKey:true }, { 'meta-equal':'app.zoom_in' })).toBe('app.zoom_in');
});

it('records dispatchable physical keys and ignores composition and lone modifiers', () => {
  const chord = (event: Partial<KeyboardEvent>) => chordFromEvent(event as KeyboardEvent);
  expect(chord({ key: '?', code: 'Slash', ctrlKey: true, shiftKey: true })).toBe('ctrl-shift-slash');
  expect(chord({ key: 'Control', code: 'ControlLeft' })).toBeNull();
  expect(chord({ key: 'a', code: 'KeyA', isComposing: true })).toBeNull();
});
