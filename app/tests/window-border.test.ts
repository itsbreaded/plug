import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { expect, it, vi } from 'vitest';
import { applyWindowBorder, borderOptions, trackWindowBorder } from '../src/main/window-border';

const setAttribute = vi.hoisted(() => vi.fn(() => 0));
vi.mock('koffi', () => ({
  default: { load: () => ({ func: () => setAttribute }), decode: () => 42n },
}));
vi.mock('node:os', () => ({ release: () => '10.0.22631' }));

it.runIf(process.platform === 'win32')('suppresses the neutral outline after activation without overwriting a newer accent', async () => {
  let color: string | false = '#112233';
  let closed = false;
  const win = Object.assign(new EventEmitter(), {
    getNativeWindowHandle: () => Buffer.alloc(8),
    getAccentColor: () => color,
    setAccentColor: (value: string | false) => { color = value; },
    isDestroyed: () => closed,
  }) as unknown as BrowserWindow;
  expect(borderOptions.backgroundMaterial).toBe('none');
  trackWindowBorder(win);
  applyWindowBorder(win, false);
  expect(setAttribute).toHaveBeenCalledWith(42n, 34, Uint32Array.of(0xfffffffe), 4);
  for (const event of ['blur', 'focus', 'unmaximize'] as const) {
    setAttribute.mockClear();
    win.emit(event);
    expect(setAttribute).not.toHaveBeenCalled();
    await setImmediate();
    expect(setAttribute).toHaveBeenCalledOnce();
  }
  win.emit('blur');
  applyWindowBorder(win, '#123456');
  await setImmediate();
  expect(setAttribute).toHaveBeenCalledOnce();
  applyWindowBorder(win, false);
  win.emit('focus');
  closed = true;
  await setImmediate();
  expect(setAttribute).toHaveBeenCalledTimes(2);
});
