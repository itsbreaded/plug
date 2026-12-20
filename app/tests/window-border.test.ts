import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { expect, it, vi } from 'vitest';
import { borderOptions, suppressWindowBorder } from '../src/main/window-border';

const setAttribute = vi.hoisted(() => vi.fn(() => 0));
vi.mock('koffi', () => ({
  default: { load: () => ({ func: () => setAttribute }), decode: () => 42n },
}));
vi.mock('node:os', () => ({ release: () => '10.0.22631' }));

it.runIf(process.platform === 'win32')('suppresses the neutral outline at creation and after activation', async () => {
  let closed = false;
  const win = Object.assign(new EventEmitter(), {
    getNativeWindowHandle: () => Buffer.alloc(8),
    isDestroyed: () => closed,
  }) as unknown as BrowserWindow;
  expect(borderOptions.backgroundMaterial).toBe('none');
  expect(borderOptions.accentColor).toBe(false);
  suppressWindowBorder(win);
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
  closed = true;
  await setImmediate();
  expect(setAttribute).not.toHaveBeenCalled();
});
