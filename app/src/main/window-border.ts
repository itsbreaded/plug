import type { BrowserWindow } from 'electron';
import koffi from 'koffi';
import { release } from 'node:os';

const windows11 = process.platform === 'win32' && Number(release().split('.')[2]) >= 22000;
// Without an explicit material, a dark strip shows through the suppressed border.
export const borderOptions = windows11 ? { backgroundMaterial: 'none' as const } : {};

const DWMWA_BORDER_COLOR = 34;
const DWMWA_COLOR_NONE = 0xfffffffe;
function loadSetter() {
  return koffi.load('dwmapi.dll').func('int __stdcall DwmSetWindowAttribute(void *, uint32_t, void *, uint32_t)');
}
let setAttribute: ReturnType<typeof loadSetter> | undefined;

function suppressOutline(win: BrowserWindow) {
  if (win.isDestroyed()) return;
  try {
    setAttribute ??= loadSetter();
    const handle = koffi.decode(win.getNativeWindowHandle(), 'void *');
    const value = Uint32Array.of(DWMWA_COLOR_NONE);
    const result = setAttribute(handle, DWMWA_BORDER_COLOR, value, value.byteLength);
    if (result < 0) console.warn('Could not suppress window border', result);
  } catch (error) {
    console.warn('Could not suppress window border', error);
  }
}

export function trackWindowBorder(win: BrowserWindow) {
  if (!windows11) return;
  // Chromium rewrites the non-client border during activation. Wait until the
  // native event finishes and check the latest preference before overriding it.
  const refresh = () => setImmediate(() => {
    if (!win.isDestroyed() && win.getAccentColor() === false) suppressOutline(win);
  });
  win.on('focus', refresh);
  win.on('blur', refresh);
  win.on('show', refresh);
  win.on('unmaximize', refresh);
}

export function applyWindowBorder(win: BrowserWindow, accent: string | false) {
  if (process.platform !== 'win32' || win.isDestroyed()) return;
  try {
    win.setAccentColor(accent);
    if (windows11 && accent === false) suppressOutline(win);
  } catch (error) {
    console.warn('Could not apply window border', error);
  }
}
