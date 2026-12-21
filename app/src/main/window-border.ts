import type { BrowserWindow } from 'electron';
import koffi from 'koffi';
import { release } from 'node:os';

const windows11 = process.platform === 'win32' && Number(release().split('.')[2]) >= 22000;
// Without an explicit material, a dark strip shows through the suppressed border.
export const borderOptions = {
  ...(windows11 && { backgroundMaterial: 'none' as const }),
};

const DWMWA_BORDER_COLOR = 34;
const DWMWA_COLOR_NONE = 0xfffffffe;
const DWMWA_COLOR_DEFAULT = 0xffffffff;
function loadSetter() {
  return koffi.load('dwmapi.dll').func('int __stdcall DwmSetWindowAttribute(void *, uint32_t, void *, uint32_t)');
}
let setAttribute: ReturnType<typeof loadSetter> | undefined;

function setOutline(win: BrowserWindow, color: number) {
  if (win.isDestroyed()) return;
  try {
    setAttribute ??= loadSetter();
    const handle = koffi.decode(win.getNativeWindowHandle(), 'void *');
    const value = Uint32Array.of(color);
    const result = setAttribute(handle, DWMWA_BORDER_COLOR, value, value.byteLength);
    if (result < 0) console.warn('Could not set window border', result);
  } catch (error) {
    console.warn('Could not set window border', error);
  }
}

const hidden = new WeakSet<BrowserWindow>();

export function setWindowBorder(win: BrowserWindow, enabled: boolean) {
  if (process.platform !== 'win32' || win.isDestroyed() || hidden.has(win) === !enabled) return;
  // null follows Windows preferences. true would force the system accent on.
  win.setAccentColor(enabled ? null : false);
  if (enabled) hidden.delete(win);
  else hidden.add(win);
  if (windows11) setOutline(win, enabled ? DWMWA_COLOR_DEFAULT : DWMWA_COLOR_NONE);
}

export function initWindowBorder(win: BrowserWindow, enabled: boolean) {
  setWindowBorder(win, enabled);
  if (!windows11) return;
  // Chromium rewrites the non-client border during activation.
  // Reapply after the native event completes.
  const refresh = () => setImmediate(() => {
    if (hidden.has(win)) setOutline(win, DWMWA_COLOR_NONE);
  });
  win.on('focus', refresh);
  win.on('blur', refresh);
  win.on('show', refresh);
  win.on('unmaximize', refresh);
  win.on('leave-full-screen', refresh);
}
