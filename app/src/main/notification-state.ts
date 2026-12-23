import koffi from 'koffi';
import type { BrowserWindow } from 'electron';
import type { NotificationPreferences } from '@plug/sdk';

// Electron can report a non-topmost popup even with alwaysOnTop set at
// creation. Repeating setAlwaysOnTop(true) leaves that native state unchanged.
export function ensurePopupLevel(popup: BrowserWindow): void {
  if (process.platform !== 'win32' || popup.isAlwaysOnTop()) return;
  try {
    const position = koffi.load('user32.dll').func(
      'int __stdcall SetWindowPos(void *, intptr_t, int, int, int, int, uint32_t)');
    const handle = koffi.decode(popup.getNativeWindowHandle(), 'void *');
    const topmost = -1;
    const flags = 0x0001 | 0x0002 | 0x0010; // NOSIZE | NOMOVE | NOACTIVATE
    if (!position(handle, topmost, 0, 0, 0, 0, flags)) console.warn('Could not raise notification popup');
  } catch (error) {
    console.warn('Could not set notification popup level', error);
  }
}

// The host is already in a COM apartment. Query the current user on demand so
// changing Do Not Disturb never requires a restart or a polling process.
function windowsState() {
  const user = koffi.load('user32.dll');
  const foreground = user.func('void * __stdcall GetForegroundWindow()');
  const desktop = user.func('void * __stdcall GetShellWindow()');
  const bounds = user.func('int __stdcall GetWindowRect(void *, void *)');
  const pid = user.func('uint32_t __stdcall GetWindowThreadProcessId(void *, void *)');
  const monitor = user.func('void * __stdcall MonitorFromWindow(void *, uint32_t)');
  const info = user.func('int __stdcall GetMonitorInfoW(void *, void *)');
  const shellState = koffi.load('shell32.dll').func('int __stdcall SHQueryUserNotificationState(void *)');
  const com = koffi.load('combase.dll');
  const create = com.func('int __stdcall WindowsCreateString(const char16_t *, uint32_t, void *)');
  const dispose = com.func('int __stdcall WindowsDeleteString(void *)');
  const factory = com.func('int __stdcall RoGetActivationFactory(void *, void *, void *)');
  const query = koffi.proto('__stdcall', 'int', ['void *', 'void *', 'void *']);
  const get = koffi.proto('__stdcall', 'int', ['void *', 'void *']);
  const release = koffi.proto('__stdcall', 'uint32_t', ['void *']);
  const ptr = (data: unknown, offset = 0) => koffi.decode(data, offset, 'void *');
  const slot = (out: Buffer, i: number) => {
    const instance = ptr(out);
    const table = ptr(instance);
    return ptr(table, i * koffi.sizeof('void *'));
  };
  // Windows.UI.Notifications IToastNotificationManagerStatics5.GetDefault and
  // IToastNotificationManagerForUser3.NotificationMode, both first after IInspectable.
  const statics = Buffer.from('69f5f5d60dd47c40898988cab42cfd14', 'hex');
  const mode = Buffer.from('76b1fc3ec16cdc56973b251f7aacb1c5', 'hex');
  function notificationMode(): number | undefined {
    const name = 'Windows.UI.Notifications.ToastNotificationManager';
    const str = Buffer.alloc(8), manager = Buffer.alloc(8), current = Buffer.alloc(8), reader = Buffer.alloc(8);
    if (create(name, name.length, str) < 0) return;
    try {
      if (factory(ptr(str), statics, manager) < 0 ||
          koffi.call(slot(manager, 6), get, ptr(manager), current) < 0 ||
          koffi.call(slot(current, 0), query, ptr(current), mode, reader) < 0) return;
      const result = new Int32Array(1);
      if (koffi.call(slot(reader, 6), get, ptr(reader), result) >= 0) return result[0];
    } finally {
      for (const obj of [reader, current, manager]) if (ptr(obj)) koffi.call(slot(obj, 2), release, ptr(obj));
      dispose(ptr(str));
    }
  }
  return {
    quiet() {
      const value = notificationMode();
      if (value !== undefined) return value !== 0;
      // Older Windows versions only expose shell quiet time and presentation state.
      const state = new Int32Array(1);
      return shellState(state) >= 0 && [2, 4, 6].includes(state[0]!);
    },
    fullscreen() {
      const win = foreground();
      if (!win || win === desktop()) return false;
      const owner = new Uint32Array(1);
      pid(win, owner);
      if (owner[0] === process.pid) return false;
      const rect = new Int32Array(4), display = new Int32Array(10);
      display[0] = display.byteLength;
      return !!bounds(win, rect) && !!info(monitor(win, 2), display)
        && rect[0]! <= display[1]! && rect[1]! <= display[2]! && rect[2]! >= display[3]! && rect[3]! >= display[4]!;
    },
  };
}

let state: ReturnType<typeof windowsState> | undefined;
export function desktopSuppressed(
  prefs: Pick<NotificationPreferences, 'respectDnd' | 'suppressFullscreen'>,
  source?: ReturnType<typeof windowsState>,
) {
  if ((!source && process.platform !== 'win32') || (!prefs.respectDnd && !prefs.suppressFullscreen)) return false;
  try {
    const probe = source ?? (state ??= windowsState());
    return (prefs.respectDnd && probe.quiet()) || (prefs.suppressFullscreen && probe.fullscreen());
  } catch (error) {
    console.warn('Could not read Windows notification state', error);
    return false;
  }
}
