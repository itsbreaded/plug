import type {
  BootstrapInfo,
  KeyMap,
  LocalView,
  ModSnapshot,
  Settings,
  DeliveredNotification,
  PluginNotification,
  WorldSnapshot,
} from '@plug/sdk';
import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import { wireError, type RendererCall } from '../shared/automation';
import type {
  AppUpdateStatus,
  DiagnosticsSnapshot,
  PlugBridge,
  PlugTestBridge,
  StreamAttachResult,
  StreamClosedEvent,
  StreamDataEvent,
} from '../shared/bridge';

const MAX_INPUT_BYTES = 1024 * 1024;

function toByteArray(bytes: Uint8Array | ArrayBuffer | ArrayLike<number>, label: string): number[] {
  let arr: number[];
  if (bytes instanceof Uint8Array) {
    if (bytes.byteLength > MAX_INPUT_BYTES) throw new RangeError(`${label} too large`);
    arr = Array.from(bytes);
  } else if (bytes instanceof ArrayBuffer) {
    if (bytes.byteLength > MAX_INPUT_BYTES) throw new RangeError(`${label} too large`);
    arr = Array.from(new Uint8Array(bytes));
  } else if (bytes && typeof bytes.length === 'number') {
    if (bytes.length > MAX_INPUT_BYTES) throw new RangeError(`${label} too large`);
    arr = [];
    for (let i = 0; i < bytes.length; i++) {
      const b = Number(bytes[i]);
      if (!Number.isInteger(b) || b < 0 || b > 255) throw new TypeError(`${label} must contain bytes`);
      arr.push(b);
    }
  } else {
    throw new TypeError(`${label} must be bytes`);
  }
  return arr;
}

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  if (typeof callback !== 'function') throw new TypeError('callback must be a function');
  const listener = (_event: unknown, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: PlugBridge = {
  onAutomation: (callback) => {
    const active = new Map<string, AbortController>();
    const unsub = subscribe<{ id: string; call: RendererCall }>('plug:automation:request', ({ id, call }) => {
      const controller = new AbortController();
      active.set(id, controller);
      void Promise.resolve().then(() => callback(call, (handler) => {
        if (controller.signal.aborted) handler();
        else controller.signal.addEventListener('abort', handler, { once: true });
      })).then(
        (result) => ipcRenderer.send('plug:automation:reply', { id, result }),
        (error) => ipcRenderer.send('plug:automation:reply', { id, error: wireError(error) }),
      ).finally(() => active.delete(id));
    });
    const stop = subscribe<string>('plug:automation:cancel', (id) => active.get(id)?.abort());
    return () => {
      unsub();
      stop();
      for (const controller of active.values()) controller.abort();
    };
  },
  setPageZoom: (factor) => {
    const zoom = Number.isFinite(factor) ? Math.min(1.6, Math.max(0.7, factor)) : 1;
    webFrame.setZoomFactor(zoom);
    ipcRenderer.send('plug:window:zoom', zoom);
  },
  hostCall: async (id, operation) => {
    const reply = await ipcRenderer.invoke('plug:host', id, operation);
    if ('error' in reply) throw new Error(reply.error);
    return reply.result;
  },
  hostCancel: (id) => ipcRenderer.send('plug:host:cancel', id),
  pluginProcess: async (instance, handle, request) => {
    const result = await ipcRenderer.invoke('plug:plugin-process', instance, handle, request);
    if (result?.cancelled) throw new Error('Plugin process cancelled');
    return result;
  },
  pluginSecret: (id, request) => ipcRenderer.invoke('plug:plugin-secret', id, request),
  providerChanged: (owner, commands) => ipcRenderer.send('plug:provider-changed', owner, commands),
  pluginDiagnostic: (record) => ipcRenderer.send('plug:plugin-diagnostic', record),
  info: () => ipcRenderer.invoke('plug:info') as Promise<BootstrapInfo>,
  setWindowVisible: (frame, visible) => ipcRenderer.invoke('plug:window:set-visible', frame, visible),
  onWindowVisible: (frame, callback) => subscribe<boolean>('plug:window:visible:' + frame, callback),
  onWindowSize: (frame, callback) => subscribe('plug:window:size:' + frame, callback),
  windowDrag: (dx, dy, start) => ipcRenderer.send('plug:window:drag', dx, dy, start),
  windowMinimize: (frame) => ipcRenderer.invoke('plug:window:minimize', frame) as Promise<{ ok: boolean }>,
  windowToggleMaximize: (frame) =>
    ipcRenderer.invoke('plug:window:toggle-maximize', frame) as Promise<{ ok: boolean; maximized: boolean }>,
  windowClose: (frame) => ipcRenderer.invoke('plug:window:close', frame) as Promise<{ ok: boolean }>,
  isWindowMaximized: (frame) => ipcRenderer.invoke('plug:window:is-maximized', frame) as Promise<{ maximized: boolean }>,
  onWindowMaximized: (callback, frame) =>
    subscribe<boolean>(frame === undefined ? 'plug:window:maximized' : 'plug:window:maximized:' + frame, callback),
  getWorld: () => ipcRenderer.invoke('plug:world:get') as Promise<WorldSnapshot>,
  diagnostics: () => ipcRenderer.invoke('plug:diagnostics') as Promise<DiagnosticsSnapshot>,
  openFolder: (kind) => ipcRenderer.invoke('plug:open-folder', kind) as Promise<string>,
  localFilePath: file => webUtils.getPathForFile(file),
  readBackgroundImage: path => ipcRenderer.invoke('plug:background-image', path),
  getSettings: (defaultsOnly = false) => ipcRenderer.invoke('plug:settings:get', defaultsOnly) as Promise<Settings>,
  setSettings: (patch) => ipcRenderer.invoke('plug:settings:set', patch),
  setPluginSetting: (id, key, value) => ipcRenderer.invoke('plug:plugin-setting:set', id, key, value),
  getKeys: (defaultsOnly = false) => ipcRenderer.invoke('plug:keys:get', defaultsOnly) as Promise<KeyMap>,
  setKeys: (keys) => ipcRenderer.invoke('plug:keys:set', keys) as Promise<KeyMap>,
  getView: () => ipcRenderer.invoke('plug:view:get') as Promise<LocalView>,
  setView: (view, selection) => ipcRenderer.invoke('plug:view:set', view, selection) as Promise<LocalView>,
  getPluginData: (id, key) => ipcRenderer.invoke('plug:plugin-data:get', id, key) as Promise<unknown>,
  setPluginData: (id, value, key) => ipcRenderer.invoke('plug:plugin-data:set', id, value, key) as Promise<unknown>,
  action: (name, args) => ipcRenderer.invoke('plug:action', name, args ?? {}) as Promise<unknown>,
  getMods: () => ipcRenderer.invoke('plug:mods:get') as Promise<ModSnapshot>,
  reloadMods: (pluginId) => ipcRenderer.invoke('plug:mods:reload', pluginId) as Promise<ModSnapshot>,
  attachTerminal: (opts) => ipcRenderer.invoke('plug:terminal:attach', opts) as Promise<StreamAttachResult | null>,
  detachTerminal: (address) =>
    ipcRenderer.invoke('plug:terminal:detach', address) as Promise<{ ok: boolean }>,
  sendInput: (address, bytes) =>
    ipcRenderer.invoke('plug:terminal:input', { address, bytes: toByteArray(bytes, 'input') }) as Promise<{
      ok: boolean;
    }>,
  sendReply: (address, bytes) =>
    ipcRenderer.invoke('plug:terminal:reply', { address, bytes: toByteArray(bytes, 'reply') }) as Promise<{
      ok: boolean;
    }>,
  resizeStream: (address, cols, rows) =>
    ipcRenderer.invoke('plug:terminal:resize', { address, cols, rows }) as Promise<{ ok: boolean }>,
  focusStream: (address, focused) =>
    ipcRenderer.invoke('plug:terminal:focus', { address, focused }) as Promise<{ ok: boolean }>,
  sendFacts: (address, facts) =>
    ipcRenderer.invoke('plug:terminal:facts', { address, facts }) as Promise<{ ok: boolean }>,
  creditStream: (address, channel, bytes) =>
    ipcRenderer.invoke('plug:terminal:credit', { address, channel, bytes }) as Promise<{ ok: boolean }>,
  openTerminalLink: url => ipcRenderer.invoke('plug:terminal:open-link', url),
  writeClipboardText: (text) =>
    ipcRenderer.invoke('plug:clipboard:write-text', text) as Promise<{ ok: boolean }>,
  onWorld: (callback) => subscribe<WorldSnapshot>('plug:world', callback),
  onTerminalTitle: callback => subscribe('plug:terminal-title', callback),
  onMods: (callback) => subscribe<ModSnapshot>('plug:mods', callback),
  onStreamData: (callback) => subscribe<StreamDataEvent>('plug:stream-data', callback),
  onStreamClosed: (callback) => subscribe<StreamClosedEvent>('plug:stream-closed', callback),
  onStreamResize: (callback) =>
    subscribe<{ address: string; cols: number; rows: number }>('plug:stream-resize', callback),
  getAppUpdate: () => ipcRenderer.invoke('plug:app-update:get') as Promise<AppUpdateStatus>,
  checkAppUpdate: () => ipcRenderer.invoke('plug:app-update:check') as Promise<void>,
  installAppUpdate: () => ipcRenderer.invoke('plug:app-update:install') as Promise<void>,
  onAppUpdate: (callback) => subscribe<AppUpdateStatus>('plug:app-update:status', callback),
  observeActivity: (row, attention) => ipcRenderer.invoke('plug:observe-activity', row, attention),
  sendPluginNote: (pluginId, note) => ipcRenderer.invoke('plug:plugin-note', pluginId, note),
  notificationDisplays: () => ipcRenderer.invoke('plug:notification-displays'),
  onNote: (callback) => subscribe<{ note: DeliveredNotification; desktop: boolean; viewing: boolean }>('plug:note', callback),
  onNotificationFocus: (callback) => subscribe<void>('plug:notification-focus', callback),
  previewSystemSound: () => ipcRenderer.invoke('plug:preview-system-sound'),
  onNotificationSound: (callback) => subscribe<string>('plug:notification-sound', callback),
  sizeNoteWindow: (height, preview) => ipcRenderer.invoke('plug:note-size', height, preview),
  activateDesktopNote: (note) => ipcRenderer.invoke('plug:note-activate', note),
  onLog: (callback) => subscribe<Record<string, unknown>>('plug:log', callback),
};

contextBridge.exposeInMainWorld('plug', api);

if (process.argv.includes('--plug-test-mode')) {
  const testApi: PlugTestBridge = {
    saveClipboard: () => ipcRenderer.invoke('plug:test:clipboard-save') as Promise<{ ok: boolean }>,
    restoreClipboard: () => ipcRenderer.invoke('plug:test:clipboard-restore') as Promise<{ ok: boolean }>,
    setClipboardText: (text) =>
      ipcRenderer.invoke('plug:test:clipboard-set-text', text) as Promise<{ ok: boolean }>,
    setClipboardImagePng: (base64Png) =>
      ipcRenderer.invoke('plug:test:clipboard-set-image', base64Png) as Promise<{ ok: boolean }>,
    readClipboard: () =>
      ipcRenderer.invoke('plug:test:clipboard-read') as Promise<{
        hasText: boolean;
        text: string;
        hasImage: boolean;
      }>,
    windowAccents: () => ipcRenderer.invoke('plug:test:window-accents'),
    setWindowSize: (width, height) =>
      ipcRenderer.invoke('plug:test:window-size', width, height) as Promise<{
        ok: boolean;
        width?: number;
        height?: number;
      }>,
  };
  contextBridge.exposeInMainWorld('plugTest', testApi);
}
