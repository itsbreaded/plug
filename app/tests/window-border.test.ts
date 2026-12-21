import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { expect, it, vi } from 'vitest';
import { borderOptions, initWindowBorder, setWindowBorder } from '../src/main/window-border';

const setAttribute = vi.hoisted(() => vi.fn(() => 0));
vi.mock('koffi', () => ({
  default: { load: () => ({ func: () => setAttribute }), decode: () => 42n },
}));
vi.mock('node:os', () => ({ release: () => '10.0.22631' }));

it.runIf(process.platform === 'win32')('follows Windows by default and suppresses the outline only while disabled', async () => {
  let closed = false;
  const win = Object.assign(new EventEmitter(), {
    setAccentColor: vi.fn(),
    getNativeWindowHandle: () => Buffer.alloc(8),
    isDestroyed: () => closed,
  }) as unknown as BrowserWindow;
  expect(borderOptions.backgroundMaterial).toBe('none');
  expect(borderOptions).not.toHaveProperty('accentColor');
  initWindowBorder(win, true);
  expect(win.setAccentColor).not.toHaveBeenCalled();
  expect(setAttribute).not.toHaveBeenCalled();
  setWindowBorder(win, false);
  expect(win.setAccentColor).toHaveBeenCalledWith(false);
  expect(setAttribute).toHaveBeenCalledWith(42n, 34, Uint32Array.of(0xfffffffe), 4);
  for (const event of ['blur', 'focus', 'show', 'unmaximize', 'leave-full-screen'] as const) {
    setAttribute.mockClear();
    win.emit(event);
    expect(setAttribute).not.toHaveBeenCalled();
    await setImmediate();
    expect(setAttribute).toHaveBeenCalledOnce();
  }
  setAttribute.mockClear();
  win.emit('focus');
  setWindowBorder(win, true);
  expect(win.setAccentColor).toHaveBeenLastCalledWith(null);
  await setImmediate();
  expect(setAttribute).toHaveBeenCalledOnce();
  expect(setAttribute).toHaveBeenCalledWith(42n, 34, Uint32Array.of(0xffffffff), 4);
  setWindowBorder(win, false);
  setAttribute.mockClear();
  win.emit('focus');
  closed = true;
  await setImmediate();
  expect(setAttribute).not.toHaveBeenCalled();
});
