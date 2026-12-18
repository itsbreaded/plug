import fs from 'node:fs';
import { loadProgramNames } from './terminal-notes';
import os from 'node:os';
import path from 'node:path';
import type { BootstrapInfo, ModSnapshot, ToastMessage } from '@plug/sdk';
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  ipcMain,
  Notification,
  nativeImage,
  screen,
  shell,
} from 'electron';
import { startAppUpdates } from './app-updater';
import type { RpcErrorPayload } from './core-client';
import type { DiagnosticsSnapshot } from '../shared/bridge';
import { getEnv, type IsolationManifest, verifyIsolation } from './isolation';
import { ModsService } from './mods-service';
import { AppStorage } from './storage';
import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  readWindowState,
  resolveWindowPlacement,
  writeWindowState,
} from './window-state';
import { WorldService } from './world-service';

interface HostClipboardApi {
  read(): Promise<Array<{ types: string[]; getType(type: string): Promise<Blob> }>>;
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
  write(items: unknown[]): Promise<void>;
  clear?(): void;
}

const electronClipboard = clipboard as unknown as HostClipboardApi;

interface ParsedArgs {
  appHome: string | null;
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
const windowStatePath = args.windowState
  ? path.resolve(args.windowState)
  : path.join(appHome, 'window-state.json');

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
  const sessionRaw = process.env.HC_SESSION?.trim() || 'default';
  const session = sessionRaw.replace(/[^a-zA-Z0-9._-]/g, '-');
  const rawUser = process.env.USERNAME || process.env.USER || os.userInfo().username || 'user';
  const user = process.platform === 'win32' ? rawUser.replace(/[^a-zA-Z0-9]/g, '') : rawUser;
  if (process.platform === 'win32') return `\\\\.\\pipe\\herdr-core-${user}-${session}.sock`;
  const runtime = process.env.XDG_RUNTIME_DIR || os.tmpdir();
  return path.join(runtime, `herdr-core-${user}-${session}.sock`);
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
  fs.mkdirSync(appHome, { recursive: true });
  app.setPath('userData', path.join(appHome, 'electron'));
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  const storage = new AppStorage({ appHome, bundledDir });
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
  });
  world.setLogSink((entry) => storage.log(entry));

  let mainWindow: BrowserWindow | null = null;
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
    bundledDir,
    userDir: path.join(appHome),
    skipBundled: args.noBundledMods,
    skipAll: args.safeMode,
    onSnapshot: (snapshot, reason) => {
      modSnapshot = snapshot;
      logs('mods', 'snapshot', { reason, revision: snapshot.revision, errors: snapshot.errors.length });
      send('plug:mods', snapshot);
    },
    log: (event, data) => logs('mods', event, data || {}),
  });

  const buildInfo = (): BootstrapInfo => {
    const snap = world.getSnapshot();
    return {
      appHome,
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
    get: (id: string) => storage.getPluginData(id),
    set: (id: string, value: unknown) => storage.setPluginData(id, value),
  };

  const broadcastSnapshot = (snapshot: unknown) => send('plug:world', snapshot);
  world.on('snapshot', broadcastSnapshot);
  world.on('stream-data', (event: { address: string; data: Buffer }) => {
    send('plug:stream-data', { address: event.address, data: new Uint8Array(event.data) });
  });
  world.on('stream-closed', (event: { address: string; reason: unknown }) => {
    send('plug:stream-closed', event);
  });
  world.on('stream-resize', (event: unknown) => send('plug:stream-resize', event));
  world.on('terminal-note', (note: Partial<ToastMessage>) => {
    const toast: ToastMessage = {
      ...note,
      title: note.title || 'Terminal update',
      id: note.id || `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    send('plug:note', toast);
    try {
      const settings = storage.getSettings();
      if (!mainWindow?.isFocused() && Notification.isSupported()) {
        const n = new Notification({
          title: toast.title,
          body: toast.body || '',
          silent: !settings.sounds.enabled,
        });
        n.on('click', () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
            send('plug:note-focus', { address: toast.terminalAddress });
          }
        });
        n.show();
      }
    } catch (e) {
      logs('notify', 'failed', { error: e instanceof Error ? e.message : String(e) });
    }
  });
  storage.onLog((entry) => send('plug:log', entry));
  world.on('connection', (info: unknown) => {
    logs('world', 'connection', info && typeof info === 'object' ? (info as Record<string, unknown>) : {});
  });

  const windowAllowed = (url: string): boolean => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && url.startsWith(devUrl)) return true;
    if (url.startsWith('file://')) return true;
    return false;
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
        additionalArguments: args.testMode ? ['--plug-test-mode'] : [],
      },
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
    mainWindow.once('ready-to-show', () => {
      windowStateReady = true;
      if (placement.maximized) mainWindow?.maximize();
      mainWindow?.show();
    });
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!windowAllowed(url)) event.preventDefault();
    });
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

  const registerIpc = (): void => {
    ipcMain.handle('plug:info', () => buildInfo());
    ipcMain.handle('plug:window:minimize', () => {
      mainWindow?.minimize();
      return { ok: true };
    });
    ipcMain.handle('plug:window:toggle-maximize', () => {
      if (!mainWindow) return { ok: false, maximized: false };
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
      return { ok: true, maximized: mainWindow.isMaximized() };
    });
    ipcMain.handle('plug:window:close', () => {
      mainWindow?.close();
      return { ok: true };
    });
    ipcMain.handle('plug:window:is-maximized', () => ({
      maximized: mainWindow?.isMaximized() ?? false,
    }));
    ipcMain.handle('plug:world:get', () => world.getSnapshot());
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
    ipcMain.handle('plug:settings:get', (_event, defaultsOnly) => storage.getSettings(defaultsOnly === true));
    ipcMain.handle('plug:settings:set', (_event, patch: unknown) => {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch))
        throw new TypeError('settings patch must be an object');
      const next = storage.setSettings(patch as Record<string, unknown>);
      logs('settings', 'set', { keys: Object.keys(patch as Record<string, unknown>) });
      return next;
    });
    ipcMain.handle('plug:keys:get', (_event, defaultsOnly) => storage.getKeys(defaultsOnly === true));
    ipcMain.handle('plug:keys:set', (_event, keys: unknown) => storage.setKeys(keys));
    ipcMain.handle('plug:view:get', () => storage.getView());
    ipcMain.handle('plug:view:set', (_event, view: unknown) => storage.setView(view));
    ipcMain.handle('plug:plugin-data:get', (_event, id: unknown) => {
      if (typeof id !== 'string' || !id) throw new TypeError('plugin id must be a string');
      return pluginData.get(id);
    });
    ipcMain.handle('plug:plugin-data:set', (_event, id: unknown, value: unknown) => {
      if (typeof id !== 'string' || !id) throw new TypeError('plugin id must be a string');
      return pluginData.set(id, value);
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
    ipcMain.handle('plug:mods:reload', () => {
      const snap = mods.rescan('manual');
      return snap;
    });
    ipcMain.handle('plug:terminal:attach', async (_event, opts: unknown) => {
      if (!opts || typeof opts !== 'object') throw new TypeError('attach options required');
      const o = opts as {
        address?: unknown;
        cols?: unknown;
        rows?: unknown;
        display?: unknown;
        history?: unknown;
        preserveSize?: unknown;
      };
      if (typeof o.address !== 'string' || !o.address) throw new TypeError('address required');
      return world.attachTerminal(o.address, {
        cols: Number(o.cols),
        rows: Number(o.rows),
        display: o.display,
        history: o.history === undefined ? undefined : Number(o.history),
        preserveSize: o.preserveSize === true,
      }).catch((error: Error & { rpc?: RpcErrorPayload }) => {
        const data = error.rpc?.data;
        if (data && typeof data === 'object' && 'kind' in data && data.kind === 'finished') return null;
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
      const p = payload as { address?: unknown; bytes?: unknown };
      if (typeof p.address !== 'string') throw new TypeError('address required');
      world.credit(p.address, Number(p.bytes));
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
    }
  };

  let quitting = false;
  app.on('before-quit', (event) => {
    if (quitting) return;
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
  registerIpc();
  await mods.start();
  world.start();
  await createWindow();
  if (!isolated && !args.testMode) startAppUpdates((event, data) => logs('app-update', event, data));
  logs('app', 'started', {
    appHome,
    isolated,
    endpoint,
    safeMode: args.safeMode,
    noBundledMods: args.noBundledMods,
    moduleBaseUrl: mods.getModuleBaseUrl(),
  });
}
