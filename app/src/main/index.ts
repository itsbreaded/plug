import { installAuthoring, modGuide } from './authoring';
import { borderOptions, initWindowBorder, setWindowBorder } from './window-border';
import { desktopSuppressed, ensurePopupLevel } from './notification-state';
import { allowsNotification, popupBounds } from '../shared/notification-preferences';
import { unixCoreSocket } from './unix-core';
import { bindNotification, notificationTarget } from '../shared/notification-target';
import { notificationAudio, pluginNotificationKey } from '../shared/notification-sounds';
import { terminalWebUrl } from '../shared/terminal-link';
import fs from 'node:fs';
import { loadProgramNames } from './terminal-notes';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { BootstrapInfo, ModSnapshot, NotificationEvent, NotificationKey, PluginNotification, DeliveredNotification, ToastMessage } from '@plug/sdk';
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  ipcMain,
  nativeImage,
  screen,
  safeStorage,
  shell,
} from 'electron';
import type { DiagnosticsSnapshot, PluginDiagnostic, ProcessRequest, SecretRequest, ViewSelection } from '../shared/bridge';
import { createAppUpdates } from './app-updater';
import type { RpcErrorPayload } from './core-client';
import { getEnv, type IsolationManifest, verifyIsolation } from './isolation';
import { invokeHost, PluginProcessCancelled, PluginProcessHost } from './plugin-host';
import { PluginSecretsStore, waitForWindowsCredentialKey } from './plugin-secrets';
import { ModsService } from './mods-service';
import { AppStorage } from './storage';
import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  panelBounds,
  readWindowState,
  resolveWindowPlacement,
  writeWindowState,
} from './window-state';
import { WorldService } from './world-service';
import { AutomationDispatcher } from './automation-dispatch';
import { AutomationServer } from './automation-server';
import { AutomationError } from '../shared/automation-error';
import { record, type RendererCall } from '../shared/automation';

interface HostClipboardApi {
  read(): Promise<Array<{ types: string[]; getType(type: string): Promise<Blob> }>>;
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
  write(items: unknown[]): Promise<void>;
  clear?(): void;
}

// Offscreen runs can overlap each other and a user working on the desktop.
function backgroundClipboard(): HostClipboardApi {
  let text = '';
  let items: Awaited<ReturnType<HostClipboardApi['read']>> = [];
  return {
    async read() { return items; },
    async readText() { return text; },
    async writeText(value) { text = value; items = []; },
    async write(value) { text = ''; items = value as typeof items; },
    clear() { text = ''; items = []; },
  };
}

interface ParsedArgs {
  appHome: string | null;
  devRuntimeHome: string | null;
  windowState: string | null;
  safeMode: boolean;
  noBundledMods: boolean;
  testMode: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const get = (name: string): string | null => {
    const prefix = `--${name}=`;
    const hit = argv.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : null;
  };
  return {
    appHome: get('app-home'),
    devRuntimeHome: get('dev-runtime-home'),
    windowState: get('window-state'),
    safeMode: argv.includes('--safe-mode'),
    noBundledMods: argv.includes('--no-bundled-mods'),
    testMode: argv.includes('--plug-test-mode'),
  };
}

const args = parseArgs(process.argv.slice(1));
let manifest: IsolationManifest | null = null;
let isolationFailure: string | null = null;
let isolated = false;
if (args.appHome) {
  try {
    manifest = verifyIsolation({
      appHome: args.appHome,
      env: process.env,
      userHome: os.homedir(),
      defaultSocketEnv: getEnv(process.env, 'HC_TERMINAL_SOCKET') || '',
    });
    isolated = true;
  } catch (e) {
    isolationFailure = e instanceof Error ? e.message : String(e);
  }
}

const appRoot = path.resolve(__dirname, '..', '..');
const bundledDefaultDir = path.join(appRoot, 'packages', 'default-bundle');
const bundledDir = fs.existsSync(path.join(process.resourcesPath, 'bundled'))
  ? path.join(process.resourcesPath, 'bundled')
  : bundledDefaultDir;
const appHome = manifest
  ? manifest.appHome
  : process.env.PLUG_HOME
    ? path.resolve(process.env.PLUG_HOME)
    : path.join(os.homedir(), '.config', 'plug');
// Honor the shared-profile launcher only for a Vite development session.
const devRuntimeHome = !args.appHome && !app.isPackaged && process.env.ELECTRON_RENDERER_URL && args.devRuntimeHome
  ? path.resolve(args.devRuntimeHome)
  : null;
const runtimeHome = devRuntimeHome ?? appHome;
// Shared-profile dev launches get fresh process files, but the same private
// workspace across restarts of this checkout with the same installed home.
const profileHome = devRuntimeHome
  ? path.join(appHome, 'dev-profiles', createHash('sha256').update(appRoot).digest('hex'))
  : appHome;
const legacyView = path.join(appRoot, '.runs', 'views', createHash('sha256').update(appHome).digest('hex'));
const viewHome = devRuntimeHome && fs.existsSync(legacyView) ? legacyView : profileHome;
const backgroundTest = process.env.PLUG_BACKGROUND_TEST === '1' && (isolated || (devRuntimeHome && args.testMode));
const windowStatePath = args.windowState
  ? path.resolve(args.windowState)
  : path.join(viewHome, 'window-state.json');

if (isolationFailure) {
  console.error('[plug] isolation refusal:', isolationFailure);
  try {
    process.stderr.write(`ISOLATION_REFUSED: ${isolationFailure}\n`);
  } catch {}
  app.exit(2);
}

function defaultPipePath(): string {
  const envSocket = process.env.HC_SOCKET;
  if (envSocket) return envSocket;
  if (process.platform !== 'win32') return unixCoreSocket(process.env, os.homedir(), process.getuid!());
  const sessionRaw = process.env.HC_SESSION?.trim() || 'default';
  const session = sessionRaw.replace(/[^a-zA-Z0-9._-]/g, '-');
  const rawUser = process.env.USERNAME || process.env.USER || os.userInfo().username || 'user';
  const user = rawUser.replace(/[^a-zA-Z0-9]/g, '');
  return `\\\\.\\pipe\\herdr-core-${user}-${session}.sock`;
}

function readSshHosts(): string[] {
  const configPath = path.join(os.homedir(), '.ssh', 'config');
  let content = '';
  try {
    content = fs.readFileSync(configPath, 'utf8');
  } catch {
    return [];
  }
  const hosts = new Set<string>();
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    const match = /^Host\s+(.+)$/i.exec(trimmed);
    if (!match?.[1]) continue;
    for (const token of match[1].split(/\s+/)) {
      if (!token || token.startsWith('!') || token.includes('*') || token.includes('?')) continue;
      hosts.add(token);
    }
  }
  return [...hosts].sort();
}

const electronClipboard = backgroundTest ? backgroundClipboard() : clipboard as unknown as HostClipboardApi;

class HostClipboard {
  private saved: { hasText: boolean; text: string; imagePng: Buffer | null } | null = null;
  private savedActive = false;

  async readImagePng(): Promise<Buffer | null> {
    try {
      if (typeof electronClipboard.read !== 'function') return null;
      const items = await electronClipboard.read();
      for (const item of items || []) {
        if (item && Array.isArray(item.types) && item.types.includes('image/png')) {
          const blob = await item.getType('image/png');
          const buf = Buffer.from(await blob.arrayBuffer());
          if (buf.length) return buf;
        }
      }
    } catch {}
    return null;
  }

  async read(): Promise<{ hasText: boolean; text: string; hasImage: boolean; imagePng: Buffer | null }> {
    let text = '';
    try {
      text = await electronClipboard.readText();
      if (typeof text !== 'string') text = '';
    } catch {
      text = '';
    }
    const imagePng = await this.readImagePng();
    return { hasText: text.length > 0, text, hasImage: !!imagePng, imagePng };
  }

  async writeText(text: string): Promise<void> {
    await electronClipboard.writeText(String(text ?? ''));
  }

  async setImagePng(bytes: Buffer): Promise<void> {
    if (!ClipboardItem) throw new Error('ClipboardItem unavailable');
    if (
      bytes.length < 8 ||
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    ) {
      throw new Error('clipboard image is not a PNG');
    }
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'image/png' });
    const item = new ClipboardItem({ 'image/png': blob });
    await electronClipboard.write([item]);
  }

  async saveForTest(): Promise<void> {
    if (this.savedActive) return;
    const snap = await this.read();
    this.saved = { hasText: snap.hasText, text: snap.text, imagePng: snap.imagePng };
    this.savedActive = true;
  }

  async restoreSaved(): Promise<{ ok: boolean; error?: string }> {
    if (!this.savedActive || !this.saved) return { ok: false };
    const saved = this.saved;
    try {
      if (saved.imagePng) {
        await this.setImagePng(saved.imagePng);
      } else if (saved.hasText && saved.text.length) {
        await electronClipboard.writeText(saved.text);
      } else if (typeof electronClipboard.clear === 'function') {
        electronClipboard.clear();
      }
      this.saved = null;
      this.savedActive = false;
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  hasSaved(): boolean {
    return this.savedActive;
  }
}

if (!isolationFailure) {
  bootstrap().catch((e) => {
    console.error('[plug] fatal startup error:', e);
    app.exit(1);
  });
}

async function bootstrap(): Promise<void> {
  app.setName('Plug');
  // Keep Chromium's wrapped key and the ciphertext together across dev launches.
  // A separate userData directory also gives each checkout its own writer lock.
  const electronHome = path.join(profileHome, 'electron');
  fs.mkdirSync(electronHome, { recursive: true });
  app.setPath('userData', electronHome);
  app.setPath('sessionData', electronHome);
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  const storage = new AppStorage({ appHome, bundledDir, runtimeHome, viewHome });
  const cliDir = app.isPackaged ? path.join(path.dirname(process.execPath), 'bin') : path.join(appRoot, 'out', 'automation', 'bin');
  const cli = path.join(cliDir, process.platform === 'win32' ? 'plug.exe' : 'plug');
  const cliAvailable = fs.existsSync(cli);
  try {
    const result = installAuthoring(appRoot, appHome, cli);
    if (result.preserved.length) console.warn('Preserved local authoring files', result.preserved);
  } catch (error) {
    console.warn('Plug authoring kit unavailable', error);
  }
  const secrets = new PluginSecretsStore(path.join(profileHome, 'secrets-v1'), {
    available: async () => {
      // Linux async storage may silently fall back. Only use the OS keyring provider.
      if (process.platform === 'linux') return safeStorage.isEncryptionAvailable() &&
        ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(safeStorage.getSelectedStorageBackend());
      return (process.platform === 'win32' || process.platform === 'darwin') &&
        await safeStorage.isAsyncEncryptionAvailable();
    },
    encrypt: async (value) => {
      if (process.platform === 'linux') {
        const bytes = safeStorage.encryptString(value);
        if (bytes.subarray(0, 3).toString() !== 'v11') throw Error('Linux keyring unavailable');
        return bytes;
      }
      const encrypted = await safeStorage.encryptStringAsync(value);
      if (process.platform === 'win32') await waitForWindowsCredentialKey(app.getPath('userData'));
      return encrypted;
    },
    decrypt: async (value) => process.platform === 'linux'
      ? { result: safeStorage.decryptString(value), shouldReEncrypt: false }
      : safeStorage.decryptStringAsync(value),
  });
  const hostClipboard = new HostClipboard();
  const endpoint = manifest ? manifest.socketPath : defaultPipePath();
  const expectedCoreId = manifest ? manifest.coreId : null;
  const logs = (area: string, event: string, data: Record<string, unknown> = {}) => {
    storage.log({ area, event, ...data });
  };
  const world = new WorldService({
    programNames: args.noBundledMods || args.safeMode ? undefined
      : loadProgramNames(path.join(bundledDir, 'mods', 'harness-support', 'names.json')),
    pipePath: endpoint,
    expectedCoreId,
    clipboardReader: () => hostClipboard.read(),
    automationHome: runtimeHome,
    prepareLocalEnvironment(env) {
      env.PLUG = '1';
      if (cliAvailable) {
        env.PLUG_CLI = cli;
        const key = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH';
        if (process.platform === 'win32' || env[key]) {
          env[key] = [cliDir, env[key] ?? process.env.PATH].filter(Boolean).join(path.delimiter);
        }
      }
    },
  });
  world.setLogSink((entry) => storage.log(entry));

  let mainWindow: BrowserWindow | null = null;
  const ownedWindows = new Map<string, BrowserWindow>();
  let interfaceZoom = 1;
  function showOwnedWindow(child: BrowserWindow) {
    if (child.isMinimized()) child.restore();
    if (backgroundTest) {
      child.setIgnoreMouseEvents(true);
      child.showInactive();
    } else child.show();
  }
  // Only an omitted target refers to the main window. A stale child must never
  // redirect a minimize or maximize request to another window.
  const windowForFrame = (frame?: string) => frame === undefined ? mainWindow : ownedWindows.get(frame);
  const renderRequests = new Map<string, (result?: unknown) => void>();
  const invokeRenderer = (call: RendererCall, signal: AbortSignal): Promise<unknown> => new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed() || signal.aborted) {
      reject(new AutomationError('unavailable', 'Renderer is unavailable'));
      return;
    }
    const id = randomUUID();
    const web = mainWindow.webContents;
    const finish = (result?: unknown) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      renderRequests.delete(id);
      if (!record(result)) reject(new AutomationError('unavailable', 'Renderer did not acknowledge the operation'));
      else if (record(result.error)) reject(new AutomationError(String(result.error.code), String(result.error.message), record(result.error.details) ? result.error.details : undefined));
      else resolve(result.value);
    };
    const cancel = () => {
      if (!web.isDestroyed()) web.send('plug:automation:cancel', id);
      finish();
    };
    const timeout = setTimeout(cancel, 5000);
    signal.addEventListener('abort', cancel, { once: true });
    renderRequests.set(id, finish);
    if (call.method === 'notification.show' && call.params.category)
      call.params.delivery = deliveryState(call.params.category === 'done' ? 'done' : 'blocked');
    web.send('plug:automation:request', { id, call });
  });
  const dispatcher = new AutomationDispatcher(world, invokeRenderer, () => automation.instance, (method, params) => {
    if (method === 'doctor') return { platform: process.platform, cliAvailable, skillCommand: process.platform === 'win32' ? 'plug --skill' : '"$PLUG_CLI" --skill' };
    if (method === 'plugin.link')
      return mods.changeLink('link', String(params.path), params.disabled === true, storage.getSettings().enabledPlugins);
    if (method === 'plugin.unlink') return mods.changeLink('unlink', String(params.owner));
    if (method === 'mod.guide') return modGuide(appRoot, appHome);
    if (method === 'mod.repair') return installAuthoring(appRoot, appHome, cli);
    if (method === 'window.list') return [...ownedWindows.values()].map((window) => ({ id: window.id, title: window.getTitle() }));
    if (method === 'notification.show') {
      // The renderer has already admitted the toast and notified subscribers.
      if (record(params.delivery) && params.delivery.desktop && !viewing())
        playNotification(params.category === 'done' ? 'done' : 'blocked');
      return;
    }
    if (method.startsWith('client.window_title.')) {
      if (!mainWindow || mainWindow.isDestroyed()) throw new AutomationError('unavailable', 'Main window is unavailable');
      mainWindow.setTitle(method.endsWith('.clear') ? 'Plug' : String(params.title).slice(0, 400));
      return { title: mainWindow.getTitle() };
    }
    const window = [...ownedWindows.values()].find(child => child.id === Number(params.windowId));
    if (!window || window.isDestroyed()) throw new AutomationError('target_gone', 'Owned window is unavailable');
    if (method === 'window.focus') showOwnedWindow(window);
    else window.close();
    return { windowId: params.windowId };
  }, () => {
    // Deliver reports and expirations between core snapshots. A normal broadcast
    // already includes any changes from reconciliation in the same turn.
    if (!presentationPending) queueMicrotask(() => { if (presentationPending) broadcastSnapshot(); });
    presentationPending = true;
  });
  const automation: AutomationServer = new AutomationServer(runtimeHome, app.getVersion(),
    path.join(appRoot, 'out', 'automation', 'pipe.cjs'), dispatcher.dispatch);
  const send = (channel: string, payload: unknown) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.webContents.send(channel, payload);
    } catch {}
  };

  let modSnapshot: ModSnapshot = {
    layouts: [],
    plugins: [],
    themes: [],
    errors: [],
    revision: 0,
    moduleBaseUrl: '',
    bundledDir,
    userDir: path.join(appHome),
  };

  const mods = new ModsService({
    legacyStorage: (ids) => storage.legacyPluginStorage(ids),
    bundledDir,
    userDir: path.join(appHome),
    skipBundled: args.noBundledMods,
    skipAll: args.safeMode,
    onSnapshot: (snapshot, reason) => {
      const previousErrors = new Set(modSnapshot.errors.map((error) => JSON.stringify(error)));
      for (const error of snapshot.errors) {
        if (!previousErrors.has(JSON.stringify(error))) {
          storage.log({ event: 'mods-scan-error', path: error.path.slice(0, 1024), message: error.message.slice(0, 1024) }, true);
        }
      }
      modSnapshot = snapshot;
      dispatcher.localChange('provider.changed', { source: 'catalog', revision: snapshot.revision });
      logs('mods', 'snapshot', { reason, revision: snapshot.revision, errors: snapshot.errors.length });
      send('plug:mods', snapshot);
    },
    log: (event, data) => logs('mods', event, data || {}),
  });

  const buildInfo = (): BootstrapInfo => {
    const snap = world.getSnapshot();
    return {
      appHome,
      userHome: isolated ? appHome : os.homedir(),
      bundledDir,
      isolated,
      safeMode: args.safeMode || args.noBundledMods,
      coreEndpoint: endpoint,
      coreId: snap.coreId ?? manifest?.coreId ?? null,
      coreVersion: snap.coreVersion ?? null,
      appVersion: app.getVersion(),
      platform: process.platform,
      moduleBaseUrl: mods.getModuleBaseUrl(),
      dataDir: storage.dataDir,
      logsDir: storage.logsDir,
      sshHosts: readSshHosts(),
    };
  };

  const pluginData = {
    get: (id: string, key?: string) => storage.getPluginData(id, key),
    set: (id: string, value: unknown, key?: string) => storage.setPluginData(id, value, key),
  };

  let presentationPending = false;
  const broadcastSnapshot = () => {
    presentationPending = false;
    send('plug:world', dispatcher.presentedWorld());
  };
  world.on('snapshot', broadcastSnapshot);
  world.on('terminal-title', change => send('plug:terminal-title', change));
  world.on('stream-data', (event: { address: string; channel: number; data: Buffer }) => {
    send('plug:stream-data', {
      address: event.address,
      channel: event.channel,
      data: new Uint8Array(event.data),
    });
  });
  world.on('size-control', event => send('plug:stream-data', { ...event, data: new Uint8Array() }));
  world.on('stream-closed', (event: { address: string; channel?: number; reason: unknown }) => {
    send('plug:stream-closed', event);
  });
  world.on('stream-resize', (event: unknown) => send('plug:stream-resize', event));
  let popup: BrowserWindow | null = null;
  const viewing = () => mainWindow?.isFocused() && !mainWindow.isMinimized();
  function closePopup() {
    popup?.destroy();
    popup = null;
  }
  world.on('terminal-note', ({ category, ...note }: Omit<ToastMessage, 'id'> & { category: NotificationEvent }) => {
    deliverNote({ ...note, source: 'terminal', event: category, id: randomUUID() });
  });
  function deliverNote(input: Exclude<DeliveredNotification, { source: 'automation' }>) {
    const toast = bindNotification(world.getSnapshot(), input);
    const category = toast.source === 'plugin' ? pluginNotificationKey(toast.pluginId, toast.event) : toast.event;
    const delivery = deliveryState(category);
    send('plug:note', { note: toast, ...delivery });
    if (delivery.desktop) playNotification(category);
  }
  function deliveryState(category: NotificationKey) {
    const foreground = backgroundTest || !!viewing();
    const prefs = storage.getSettings().notifications;
    return { viewing: foreground, desktop: !foreground && allowsNotification(prefs, 'desktop', category)
      && !desktopSuppressed(prefs) };
  }
  function playNotification(category: NotificationKey) {
    const { tone, silent } = notificationAudio(storage.getSettings().sounds, category);
    if (tone) send('plug:notification-sound', tone);
    if (!silent) shell.beep();
  }
  storage.onLog((entry) => send('plug:log', entry));
  world.on('connection', (info: unknown) => {
    logs('world', 'connection', info && typeof info === 'object' ? (info as Record<string, unknown>) : {});
  });

  const pending = new Map<string, AbortController>();
  const processes = new Map<string, { instance: string; process: PluginProcessHost }>();
  const cancelPending = () => {
    for (const finish of renderRequests.values()) finish();
    for (const request of pending.values()) request.abort();
    pending.clear();
    for (const { process } of processes.values()) process.cancel();
    processes.clear();
  };

  const createWindow = async (): Promise<void> => {
    const iconPath =
      process.platform === 'win32'
        ? path.join(appRoot, 'resources', 'icon.ico')
        : path.join(appRoot, 'resources', 'icon.png');
    const windowIcon = nativeImage.createFromPath(iconPath);
    const placement = resolveWindowPlacement(
      readWindowState(windowStatePath),
      screen.getAllDisplays().map((display) => display.workArea),
    );
    mainWindow = new BrowserWindow({
      ...placement.bounds,
      ...borderOptions,
      minWidth: MIN_WINDOW_WIDTH,
      minHeight: MIN_WINDOW_HEIGHT,
      backgroundColor: '#0b0f14',
      icon: windowIcon.isEmpty() ? iconPath : windowIcon,
      title: 'Plug',
      frame: false,
      roundedCorners: true,
      hasShadow: true,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        ...(backgroundTest ? { backgroundThrottling: false, offscreen: true } : {}),
        additionalArguments: args.testMode ? ['--plug-test-mode'] : [],
      },
    });
    mainWindow.webContents.on('render-process-gone', cancelPending);
    mainWindow.webContents.on('destroyed', cancelPending);
    mainWindow.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) cancelPending();
    });
    let windowStateReady = false;
    let windowStateTimer: NodeJS.Timeout | null = null;
    const persistWindowState = () => {
      if (!mainWindow || mainWindow.isDestroyed() || !windowStateReady) return;
      const bounds = mainWindow.getNormalBounds();
      writeWindowState(windowStatePath, {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        maximized: mainWindow.isMaximized(),
      });
    };
    const scheduleWindowState = () => {
      if (!windowStateReady) return;
      clearTimeout(windowStateTimer ?? undefined);
      windowStateTimer = setTimeout(() => {
        windowStateTimer = null;
        persistWindowState();
      }, 150);
    };
    initWindowBorder(mainWindow, storage.getSettings().windowBorder !== false);
    mainWindow.once('ready-to-show', () => {
      windowStateReady = true;
      if (placement.maximized) mainWindow?.maximize();
      if (!backgroundTest) mainWindow?.show();
    });
    const pendingPlacements = new Set<() => void>();
    function panelFile(frame: string) {
      const key = frame.split(':')[1];
      return key && path.join(viewHome, 'panel-windows', createHash('sha256').update(key).digest('hex') + '.json');
    }
    mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
      if (!backgroundTest && url === 'about:blank' && /^plug-notes-[a-f0-9-]{36}$/.test(frameName)) {
        return { action: 'allow', overrideBrowserWindowOptions: {
          show: false, frame: false, transparent: true, resizable: false, hasShadow: false,
          focusable: false, skipTaskbar: true, alwaysOnTop: true, autoHideMenuBar: true,
          webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true },
        } };
      }
      if (url !== 'about:blank' || ownedWindows.has(frameName) || !/^plug-panel-[a-f0-9-]{36}(?::[a-f0-9]+)?$/.test(frameName)) return { action: 'deny' };
      const background = backgroundTest;
      const file = panelFile(frameName);
      const bounds = file ? panelBounds(readWindowState(file), screen.getAllDisplays().map(d => d.workArea)) : undefined;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...bounds,
          show: !background, autoHideMenuBar: true, frame: false,
          ...borderOptions,
          ...(background ? { opacity: 0, skipTaskbar: true, focusable: false } : {}),
          icon: windowIcon.isEmpty() ? iconPath : windowIcon,
          webPreferences: {
            zoomFactor: interfaceZoom,
            sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true,
            ...(background ? { backgroundThrottling: false, offscreen: true } : {}),
          },
        },
      };
    });
    mainWindow.webContents.on('did-create-window', (child, { frameName }) => {
      child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      child.webContents.on('will-navigate', event => event.preventDefault());
      if (frameName.startsWith('plug-notes-')) {
        closePopup();
        popup = child;
        child.once('closed', () => { if (popup === child) popup = null; });
        return;
      }
      initWindowBorder(child, storage.getSettings().windowBorder !== false);
      const file = panelFile(frameName);
      if (file) {
        let pending: NodeJS.Timeout | undefined;
        let normal = child.getNormalBounds();
        const flush = () => {
          clearTimeout(pending);
          pending = undefined;
          pendingPlacements.delete(flush);
          writeWindowState(file, { ...normal, maximized: false });
        };
        const changed = () => {
          if (child.isMinimized() || child.isMaximized() || child.isFullScreen()) return;
          normal = child.getNormalBounds();
          clearTimeout(pending);
          pendingPlacements.add(flush);
          pending = setTimeout(flush, 150);
        };
        child.on('move', changed);
        child.on('resize', changed);
        child.once('closed', () => { if (pending) flush(); });
      }
      ownedWindows.set(frameName, child);
      child.once('closed', () => ownedWindows.delete(frameName));
      const visibility = (visible: boolean) => send('plug:window:visible:' + frameName, visible);
      child.on('hide', () => visibility(false));
      child.on('minimize', () => visibility(false));
      child.on('show', () => visibility(true));
      child.on('restore', () => visibility(true));
      child.on('resize', () => {
        const { width, height } = child.getNormalBounds();
        send('plug:window:size:' + frameName, { width, height });
      });
      child.on('maximize', () => send('plug:window:maximized:' + frameName, true));
      child.on('unmaximize', () => send('plug:window:maximized:' + frameName, false));
    });
    // Only the host loads documents into the privileged renderer.
    mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
    mainWindow.on('focus', () => {
      if (!viewing()) return;
      popup?.hide();
      send('plug:notification-focus', null);
    });
    mainWindow.webContents.on('render-process-gone', closePopup);
    mainWindow.once('closed', closePopup);
    mainWindow.on('move', scheduleWindowState);
    mainWindow.on('resize', scheduleWindowState);
    mainWindow.on('maximize', () => {
      scheduleWindowState();
      send('plug:window:maximized', true);
    });
    mainWindow.on('unmaximize', () => {
      scheduleWindowState();
      send('plug:window:maximized', false);
    });
    mainWindow.on('close', () => {
      for (const flush of pendingPlacements) flush();
      clearTimeout(windowStateTimer ?? undefined);
      windowStateTimer = null;
      persistWindowState();
    });
    mainWindow.on('closed', () => {
      clearTimeout(windowStateTimer ?? undefined);
      windowStateTimer = null;
      mainWindow = null;
    });
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl) {
      mainWindow.webContents.on('console-message', (details) => {
        const prefix = 'plug:viewport-trace ';
        if (details.message.startsWith(prefix)) {
          logs('viewport', 'frames', { trace: details.message.slice(prefix.length) });
        }
      });
      await mainWindow.loadURL(devUrl);
    } else {
      await mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
    }
  };

  let updates: ReturnType<typeof createAppUpdates>;
  const registerIpc = (): void => {
    ipcMain.handle('plug:app-update:get', () => updates.status());
    ipcMain.handle('plug:app-update:check', () => updates.check());
    ipcMain.handle('plug:app-update:install', () => updates.install());
    ipcMain.on('plug:automation:reply', (event, payload: unknown) => {
      if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame || !record(payload) || typeof payload.id !== 'string') return;
      renderRequests.get(payload.id)?.(payload.result);
    });
    const isMainFrame = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
      event.sender === mainWindow?.webContents && event.senderFrame === event.sender.mainFrame;
    // Detached about:blank pages have independent Chromium zoom levels.
    ipcMain.on('plug:window:zoom', (event, factor: unknown) => {
      if (!isMainFrame(event) || typeof factor !== 'number' || !Number.isFinite(factor)) return;
      interfaceZoom = Math.min(1.6, Math.max(0.7, factor));
      for (const child of ownedWindows.values()) {
        if (!child.isDestroyed()) child.webContents.setZoomFactor(interfaceZoom);
      }
    });
    ipcMain.handle('plug:plugin-process', async (event, instance: string, handle: string, request: ProcessRequest) => {
      if (!isMainFrame(event) || typeof instance !== 'string' || typeof handle !== 'string' || !request)
        throw new Error('Invalid plugin process request');
      const entry = processes.get(handle);
      if (request.kind === 'start') {
        if (entry) throw new Error('Plugin process already exists');
        const process = new PluginProcessHost(request);
        processes.set(handle, { instance, process });
        try {
          await process.ready();
        } catch (error) {
          processes.delete(handle);
          process.cancel();
          throw error;
        }
        return;
      }
      if (!entry && request.kind === 'cancel') return;
      if (!entry || entry.instance !== instance) throw new Error('Plugin process is unavailable');
      const { process } = entry;
      try {
        switch (request.kind) {
          case 'read': return await process.read();
          case 'complete': return await process.complete();
          case 'write':
            if (!(request.bytes instanceof Uint8Array)) throw new TypeError('Expected process input bytes');
            return await process.write(request.bytes);
          case 'end': return await process.write();
          case 'cancel':
            process.cancel();
            await process.closed;
            processes.delete(handle);
            return;
          default: throw new Error('Unknown plugin process operation');
        }
      } catch (error) {
        // Electron logs rejected handlers before the caller can handle cancellation.
        if (error instanceof PluginProcessCancelled) return { cancelled: true };
        throw error;
      } finally {
        if (process.readFinished && process.completionRequested) processes.delete(handle);
      }
    });
    ipcMain.handle('plug:plugin-secret', (event, id: string, request: SecretRequest) => {
      if (!isMainFrame(event)) throw new Error('Invalid plugin credential request');
      return secrets.use(id, request);
    });
    const diagnosticEvents = new Set<string>();
    let diagnosticWindow = 0;
    ipcMain.on('plug:provider-changed', (event, owner, commands) => {
      if (!isMainFrame(event) || typeof owner !== 'string' || !Array.isArray(commands) ||
          !commands.every(id => typeof id === 'string')) return;
      dispatcher.localChange('provider.changed', {
        source: 'runtime', revision: modSnapshot.revision, owner, available: commands.length > 0, commands,
      });
    });
    ipcMain.on('plug:plugin-diagnostic', (event, record: PluginDiagnostic) => {
      if (!isMainFrame(event) || !record || typeof record.id !== 'string' ||
        !['bundled', 'user'].includes(record.source) || typeof record.generation !== 'string' ||
        !['import', 'activate', 'start', 'cleanup', 'rollback', 'command', 'render', 'event', 'reload', 'plugin'].includes(record.stage) ||
        !['error', 'ready', 'info'].includes(record.outcome)) return;
      if (Date.now() >= diagnosticWindow) {
        diagnosticWindow = Date.now() + 10_000;
        diagnosticEvents.clear();
      }
      const clean = (value: string, size: number) => value.slice(0, size).replace(/[\x00-\x1f\x7f]/g, ' ');
      const item = {
        event: 'plugin-lifecycle', id: clean(record.id, 256), source: record.source,
        generation: clean(record.generation, 80), stage: record.stage, outcome: record.outcome,
        message: typeof record.message === 'string' ? clean(record.message, 1024) : undefined,
      };
      const key = JSON.stringify(item);
      if (diagnosticEvents.size >= 100 || diagnosticEvents.has(key)) return;
      diagnosticEvents.add(key);
      storage.log(item, true);
    });
    ipcMain.handle('plug:host', async (event, id, operation) => {
      if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
          typeof id !== 'string' || pending.has(id)) throw new Error('Invalid plugin request');
      const controller = new AbortController();
      pending.set(id, controller);
      try {
        const owner = operation.kind === 'pickDirectory' ? windowForFrame(operation.frame) : mainWindow;
        // Resolve the bundled CLI without depending on the desktop process's PATH.
        const request = operation.kind === 'run' && operation.file === '@plug/cli'
          ? { ...operation, file: cli } : operation;
        return { result: await invokeHost(request, controller.signal, owner ?? undefined, storage) };
      } catch (error) {
        // Host failures reject in the caller without Electron logging them as handler failures.
        return { error: error instanceof Error ? error.message : String(error) };
      } finally {
        if (pending.get(id) === controller) pending.delete(id);
      }
    });
    ipcMain.on('plug:host:cancel', (event, id) => {
      if (event.sender === mainWindow?.webContents) pending.get(id)?.abort();
    });
    ipcMain.handle('plug:info', () => buildInfo());
    ipcMain.handle('plug:preview-system-sound', () => {
      if (backgroundTest) return;
      shell.beep();
    });
    ipcMain.handle('plug:observe-activity', (_event, row, attention) => world.observeActivity(row, attention));
    ipcMain.handle('plug:plugin-note', (_event, pluginId: string, note: PluginNotification) => {
      if (typeof pluginId !== 'string' || !pluginId || typeof note?.event !== 'string' || !note.event ||
          typeof note.title !== 'string' || !note.title.trim() ||
          (note.body !== undefined && typeof note.body !== 'string') ||
          (note.terminalCreatedMs !== undefined && !Number.isSafeInteger(note.terminalCreatedMs)) ||
          (note.terminalAddress !== undefined && typeof note.terminalAddress !== 'string') ||
          (note.tone !== undefined && !['info', 'success', 'warning', 'error'].includes(note.tone))) {
        throw Error('Invalid plugin notification');
      }
      deliverNote({
        source: 'plugin', pluginId, event: note.event, id: randomUUID(),
        title: note.title.slice(0, 400), body: note.body?.slice(0, 2048),
        terminalAddress: note.terminalAddress, terminalCreatedMs: note.terminalCreatedMs, tone: note.tone,
      });
    });
    ipcMain.handle('plug:notification-displays', () => screen.getAllDisplays().map((d, i) => ({
      id: String(d.id), label: (d.label || 'Display ' + (i + 1)) + ' · ' + d.size.width + ' × ' + d.size.height,
    })));
    ipcMain.handle('plug:note-size', (event, height: number, preview: boolean) => {
      if (event.sender !== mainWindow?.webContents || !popup || (viewing() && !preview) || !Number.isFinite(height)) return;
      const prefs = storage.getSettings().notifications;
      const display = prefs.display === 'primary' ? screen.getPrimaryDisplay()
        : prefs.display === 'cursor' ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        : screen.getAllDisplays().find(d => String(d.id) === prefs.display)
          ?? screen.getDisplayMatching(mainWindow.getNormalBounds());
      popup.setBounds(popupBounds(display.workArea, height, prefs));
      ensurePopupLevel(popup);
      if (!popup.isVisible()) popup.showInactive();
    });
    ipcMain.handle('plug:note-activate', (event, note: ToastMessage) => {
      if (event.sender !== mainWindow?.webContents || !popup) return false;
      if (note.terminalAddress && !notificationTarget(world.getSnapshot(), note)) return false;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return true;
    });
    ipcMain.handle('plug:window:set-visible', (event, frame: string, visible: boolean) => {
      const child = ownedWindows.get(frame);
      if (event.sender !== mainWindow?.webContents || !child || child.isDestroyed() || typeof visible !== 'boolean')
        return { ok: false };
      if (visible) showOwnedWindow(child);
      else child.hide();
      return { ok: true, visible: child.isVisible() && !child.isMinimized() };
    });
    let dragOrigin: Electron.Point | undefined;
    ipcMain.on('plug:window:drag', (event, dx: number, dy: number, start: boolean) => {
      const win = mainWindow;
      if (!win || win.isDestroyed() || event.sender !== win.webContents || win.isFullScreen()) return;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      // Use one native origin throughout. Renderer screenX can include a resize border.
      if (start || !dragOrigin) {
        dragOrigin = win.getBounds();
        if (win.isMaximized()) win.unmaximize();
      }
      win.setPosition(dragOrigin.x + Math.round(dx), dragOrigin.y + Math.round(dy));
    });
    ipcMain.handle('plug:window:minimize', (_, frame?: string) => {
      const target = windowForFrame(frame);
      target?.minimize();
      return { ok: !!target };
    });
    ipcMain.handle('plug:window:toggle-maximize', (_, frame?: string) => {
      const target = windowForFrame(frame);
      if (!target) return { ok: false, maximized: false };
      if (target.isMaximized()) target.unmaximize();
      else target.maximize();
      return { ok: true, maximized: target.isMaximized() };
    });
    ipcMain.handle('plug:window:close', (_, frame?: string) => {
      const target = windowForFrame(frame);
      target?.close();
      return { ok: !!target };
    });
    ipcMain.handle('plug:window:is-maximized', (_, frame?: string) => ({
      maximized: windowForFrame(frame)?.isMaximized() ?? false,
    }));
    ipcMain.handle('plug:world:get', () => dispatcher.presentedWorld());
    ipcMain.handle(
      'plug:diagnostics',
      (): DiagnosticsSnapshot => ({
        logs: storage.recentLogs(),
        mods: modSnapshot,
        info: buildInfo(),
        errors: modSnapshot.errors,
      }),
    );
    ipcMain.handle('plug:open-folder', async (_event, kind: unknown) => {
      const dirs: Record<string, string> = {
        appHome,
        userMods: path.join(appHome, 'mods'),
        userLayouts: path.join(appHome, 'layouts'),
        userThemes: path.join(appHome, 'themes'),
        logs: storage.logsDir,
        bundled: bundledDir,
      };
      const target = typeof kind === 'string' ? dirs[kind] : undefined;
      if (!target) throw new Error('unknown folder');
      fs.mkdirSync(target, { recursive: true });
      return shell.openPath(target);
    });
    let settingsRevision = 0;
    ipcMain.handle('plug:background-image', async (_event, file: string) => {
      // Store portable artwork IDs, resolving them against the current installation.
      const bundled = typeof file === 'string' && /^bundled:((?:thumbs\/)?[a-z0-9-]+\.jpg)$/.exec(file);
      if (bundled && bundled[1]) file = path.join(bundledDir, 'backgrounds', bundled[1]);
      if (typeof file !== 'string' || !path.isAbsolute(file) || !/\.(png|jpe?g)$/i.test(file))
        throw new Error('Choose a local PNG or JPEG file');
      const stat = await fs.promises.stat(file);
      if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw new Error('Choose an image up to 32 MB');
      const bytes = await fs.promises.readFile(file);
      if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
          !bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) throw new Error('Invalid image');
      return bytes;
    });
    ipcMain.handle('plug:settings:get', (_event, defaultsOnly) => storage.getSettings(defaultsOnly === true));
    ipcMain.handle('plug:settings:set', (_event, patch: unknown) => {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch))
        throw new TypeError('settings patch must be an object');
      const next = storage.setSettings(patch as Record<string, unknown>);
      if (Object.hasOwn(patch, 'windowBorder')) {
        if (mainWindow) setWindowBorder(mainWindow, next.windowBorder !== false);
        for (const child of ownedWindows.values()) setWindowBorder(child, next.windowBorder !== false);
      }
      logs('settings', 'set', { keys: Object.keys(patch as Record<string, unknown>) });
      return { settings: next, revision: ++settingsRevision };
    });
    ipcMain.handle('plug:plugin-setting:set', (_event, id: string, key: string, value: unknown) => ({
      settings: storage.setPluginSetting(id, key, value),
      revision: ++settingsRevision,
    }));
    ipcMain.handle('plug:keys:get', (_event, defaultsOnly) => storage.getKeys(defaultsOnly === true));
    ipcMain.handle('plug:keys:set', (_event, keys: unknown) => storage.setKeys(keys));
    ipcMain.handle('plug:view:get', () => storage.getView());
    ipcMain.handle('plug:view:set', (_event, view: unknown, selection?: ViewSelection) => {
      const saved = storage.setView(view);
      dispatcher.localChange('view.changed', {
        activeSpace: saved.activeSpace, epoch: selection?.epoch, machine: selection?.machine,
        spaceId: selection?.spaceId, tabId: selection?.tabId, paneId: selection?.paneId,
        terminal: selection?.terminal, zoom: selection?.zoom,
      });
      return saved;
    });
    ipcMain.handle('plug:plugin-data:get', (_event, id: unknown, key?: string) => {
      if (typeof id !== 'string' || !id) throw new TypeError('plugin id must be a string');
      return pluginData.get(id, key);
    });
    ipcMain.handle('plug:plugin-data:set', (_event, id: unknown, value: unknown, key?: string) => {
      if (typeof id !== 'string' || !id) throw new TypeError('plugin id must be a string');
      return pluginData.set(id, value, key);
    });
    ipcMain.handle('plug:action', async (_event, name: unknown, args: unknown) => {
      if (typeof name !== 'string' || !name) throw new TypeError('action name must be a string');
      const safeArgs =
        args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
      logs('action', name, { args: safeArgs });
      try {
        const result = await world.action(name, safeArgs);
        return result ?? null;
      } catch (e) {
        logs('action-failed', name, { error: e instanceof Error ? e.message : String(e) });
        throw e;
      }
    });
    ipcMain.handle('plug:mods:get', () => modSnapshot);
    ipcMain.handle('plug:mods:reload', (_event, pluginId: unknown) => {
      if (pluginId !== undefined && (typeof pluginId !== 'string' || !pluginId))
        throw new TypeError('Expected a plugin ID');
      const snap = mods.rescan('manual', pluginId);
      return snap;
    });
    ipcMain.handle('plug:terminal:open-link', async (event, value: unknown) => {
      if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return false;
      const url = terminalWebUrl(value);
      if (!url) return false;
      await shell.openExternal(url);
      return true;
    });
    ipcMain.handle('plug:terminal:attach', async (_event, opts: unknown) => {
      if (!opts || typeof opts !== 'object') throw new TypeError('attach options required');
      const o = opts as {
        address?: unknown;
        cols?: unknown;
        rows?: unknown;
        display?: unknown;
        history?: unknown;
      };
      if (typeof o.address !== 'string' || !o.address) throw new TypeError('address required');
      return world.attachTerminal(o.address, {
        cols: Number(o.cols),
        rows: Number(o.rows),
        display: o.display,
        history: o.history === undefined ? undefined : Number(o.history),
      }).catch((error: Error & { rpc?: RpcErrorPayload }) => {
        const data = error.rpc?.data;
        if (data && typeof data === 'object' && 'kind' in data &&
            (data.kind === 'finished' || data.kind === 'not_found')) {
          // A pane can disappear between the live list and the first attach.
          void world.refresh().catch(() => {});
          return null;
        }
        throw error;
      });
    });
    ipcMain.handle('plug:terminal:detach', (_event, address: unknown) => {
      if (typeof address !== 'string') throw new TypeError('address required');
      world.detachTerminal(address);
      return { ok: true };
    });
    ipcMain.handle('plug:terminal:input', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') throw new TypeError('input payload required');
      const p = payload as { address?: unknown; bytes?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      if (!Array.isArray(p.bytes)) throw new TypeError('bytes must be an array');
      const bytes = Buffer.from(p.bytes as number[]);
      if (bytes.length > 1024 * 1024) throw new RangeError('input too large');
      world.sendInput(p.address, bytes);
      return { ok: true };
    });
    ipcMain.handle('plug:terminal:reply', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') throw new TypeError('reply payload required');
      const p = payload as { address?: unknown; bytes?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      if (!Array.isArray(p.bytes)) throw new TypeError('bytes must be an array');
      const bytes = Buffer.from(p.bytes as number[]);
      if (bytes.length > 1024 * 1024) throw new RangeError('reply too large');
      world.sendReply(p.address, bytes);
      return { ok: true };
    });
    ipcMain.handle('plug:terminal:resize', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') throw new TypeError('resize payload required');
      const p = payload as { address?: unknown; cols?: unknown; rows?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      world.resizeStream(p.address, Number(p.cols), Number(p.rows));
      return { ok: true };
    });
    ipcMain.handle('plug:terminal:focus', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') throw new TypeError('focus payload required');
      const p = payload as { address?: unknown; focused?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      world.focusStream(p.address, p.focused === true);
      return { ok: true };
    });
    ipcMain.handle('plug:terminal:facts', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') throw new TypeError('facts payload required');
      const p = payload as { address?: unknown; facts?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      if (!p.facts || typeof p.facts !== 'object' || Array.isArray(p.facts)) {
        throw new TypeError('facts must be an object');
      }
      world.sendFacts(p.address, p.facts as Record<string, unknown>);
      return { ok: true };
    });
    ipcMain.handle('plug:terminal:credit', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') throw new TypeError('credit payload required');
      const p = payload as { address?: unknown; channel?: unknown; bytes?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      if (typeof p.channel !== 'number' || !Number.isInteger(p.channel)) {
        throw new TypeError('channel must be an integer');
      }
      world.credit(p.address, p.channel, Number(p.bytes));
      return { ok: true };
    });
    ipcMain.handle('plug:clipboard:write-text', async (_event, text: unknown) => {
      await hostClipboard.writeText(typeof text === 'string' ? text : '');
      return { ok: true };
    });

    if (args.testMode) {
      ipcMain.handle('plug:test:clipboard-save', async () => {
        await hostClipboard.saveForTest();
        return { ok: true };
      });
      ipcMain.handle('plug:test:clipboard-restore', async () => {
        const result = await hostClipboard.restoreSaved();
        return { ok: result.ok };
      });
      ipcMain.handle('plug:test:clipboard-set-text', async (_event, text: unknown) => {
        await hostClipboard.writeText(typeof text === 'string' ? text : '');
        return { ok: true };
      });
      ipcMain.handle('plug:test:clipboard-set-image', async (_event, base64: unknown) => {
        if (typeof base64 !== 'string') throw new TypeError('base64 png required');
        const clean = base64.replace(/^data:image\/png;base64,/, '');
        if (clean.length > 32 * 1024 * 1024) throw new RangeError('image too large');
        await hostClipboard.setImagePng(Buffer.from(clean, 'base64'));
        return { ok: true };
      });
      ipcMain.handle('plug:test:clipboard-read', async () => {
        const snap = await hostClipboard.read();
        return { hasText: snap.hasText, text: snap.text, hasImage: snap.hasImage };
      });
      ipcMain.handle('plug:test:window-accents', () =>
        process.platform === 'win32' && mainWindow
          ? [mainWindow, ...ownedWindows.values()].map(win => win.getAccentColor()) : []);
      ipcMain.handle('plug:test:window-size', (_event, width: unknown, height: unknown) => {
        if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
        const w = Math.round(Number(width));
        const h = Math.round(Number(height));
        if (!Number.isFinite(w) || !Number.isFinite(h) || w < 10 || h < 10) {
          return { ok: false };
        }
        mainWindow.setContentSize(Math.max(MIN_WINDOW_WIDTH, w), Math.max(MIN_WINDOW_HEIGHT, h));
        const [actualWidth, actualHeight] = mainWindow.getContentSize();
        return { ok: true, width: actualWidth, height: actualHeight };
      });
    }
  };

  let quitting = false;
  app.on('before-quit', (event) => {
    if (quitting) return;
    cancelPending();
    automation.stop();
    world.stop();
    void mods.stop();
    if (hostClipboard.hasSaved()) {
      event.preventDefault();
      void hostClipboard.restoreSaved().finally(() => {
        quitting = true;
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });

  if (process.platform === 'win32') {
    // Packaged/portable builds carry the Plug exe icon; dev runs use a distinct AppUserModelID
    // so Windows does not group them under the Electron shortcut/icon cache.
    app.setAppUserModelId(app.isPackaged ? 'com.plug.desktop' : 'com.plug.desktop.dev');
  }
  await app.whenReady();
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-frame-navigate', event => {
      if (!event.isMainFrame && event.frame?.url === 'about:srcdoc' && event.url !== 'about:srcdoc')
        event.preventDefault();
    });
  });
  updates = createAppUpdates({
    disabled: isolated || args.testMode,
    publish: (status) => send('plug:app-update:status', status),
    log: (event, data) => logs('app-update', event, data),
  });
  registerIpc();
  await mods.start();
  world.start();
  await createWindow();
  void automation.start().catch((error) => {
    automation.stop();
    logs('automation', 'endpoint-unavailable', { message: error instanceof Error ? error.message : 'Endpoint failed' });
  });
  logs('app', 'started', {
    appHome,
    runtimeHome,
    isolated,
    endpoint,
    safeMode: args.safeMode,
    noBundledMods: args.noBundledMods,
    moduleBaseUrl: mods.getModuleBaseUrl(),
  });
}
