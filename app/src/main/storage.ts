import { notificationDefaults, notificationPreferences } from '../shared/notification-preferences';
import { themeAdjustments } from '../shared/theme-adjustments';
import { readBackgrounds } from '../shared/terminal-background';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { KeyMap, LocalView, Settings } from '@plug/sdk';

const DEFAULT_SETTINGS: Settings = {
  layout: 'default',
  theme: 'dark',
  themeHue: {},
  terminalFontSize: 14,
  terminalFontFamily: '"Cascadia Mono", "Consolas", "Courier New", monospace',
  sidebarWidth: 264,
  sidebarCollapsed: false,
  sounds: { enabled: true },
  notifications: notificationDefaults,
  disabledMods: [],
};

const DEFAULT_KEYS: KeyMap = {
  global: {
    'alt-1': 'space.select:1',
    'alt-2': 'space.select:2',
    'alt-3': 'space.select:3',
    'alt-4': 'space.select:4',
    'alt-5': 'space.select:5',
    'alt-6': 'space.select:6',
    'alt-7': 'space.select:7',
    'alt-8': 'space.select:8',
    'alt-9': 'space.select:9',
    'alt-h': 'pane.go:left',
    'alt-j': 'pane.go:down',
    'alt-k': 'pane.go:up',
    'alt-l': 'pane.go:right',
    'alt-left': 'pane.go:left',
    'alt-right': 'pane.go:right',
    'alt-up': 'pane.go:up',
    'alt-down': 'pane.go:down',
    'alt-shift-h': 'pane.swap:left',
    'alt-shift-j': 'pane.swap:down',
    'alt-shift-k': 'pane.swap:up',
    'alt-shift-l': 'pane.swap:right',
    'ctrl-1': 'tab.select:1',
    'ctrl-2': 'tab.select:2',
    'ctrl-3': 'tab.select:3',
    'ctrl-4': 'tab.select:4',
    'ctrl-5': 'tab.select:5',
    'ctrl-6': 'tab.select:6',
    'ctrl-7': 'tab.select:7',
    'ctrl-8': 'tab.select:8',
    'ctrl-9': 'tab.select:9',
    'ctrl-tab': 'tab.next',
    'ctrl-shift-tab': 'tab.prev',
    'ctrl-pagedown': 'tab.next',
    'ctrl-pageup': 'tab.prev',
    'alt-]': 'tab.next',
    'alt-[': 'tab.prev',
    'ctrl-shift-t': 'tab.new',
    'ctrl-shift-w': 'tab.close',
    'ctrl-shift-n': 'space.new',
    'ctrl-shift-e': 'pane.split:right',
    'ctrl-shift-d': 'pane.split:down',
    'ctrl-shift-x': 'pane.close',
    'ctrl-shift-z': 'pane.zoom',
    'ctrl-shift-b': 'sidebar.toggle',
    'ctrl-shift-p': 'app.palette',
    'ctrl-comma': 'app.settings',
    'ctrl-shift-slash': 'app.help',
    'ctrl-equal': 'app.zoom_in',
    'ctrl-minus': 'app.zoom_out',
    'ctrl-0': 'app.zoom_reset',
  },
  terminal: {
    'ctrl-shift-c': 'terminal.copy',
    'ctrl-insert': 'terminal.copy',
    'ctrl-shift-a': 'terminal.select_all',
    'ctrl-shift-v': 'terminal.paste',
    'ctrl-v': 'terminal.paste_image',
    'shift-insert': 'terminal.paste',
  },
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readAdjustments(value: unknown) {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([, entry]) => isPlainObject(entry))
    .map(([id, entry]) => [id, themeAdjustments(entry)]));
}

function readThemeHue(value: unknown): Record<string, number> {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([id, degrees]) =>
    typeof degrees === 'number' && Number.isFinite(degrees)
      ? [[id, Math.min(360, Math.max(0, Math.round(degrees)))]]
      : [],
  ));
}

function cloneJson<T>(value: T): T {
  return structuredClone(value);
}

export function assertJson(value: unknown, ancestors = new Set<object>()): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))) return;
  if (!value || typeof value !== 'object' || ancestors.has(value) ||
      (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype &&
        Object.getPrototypeOf(value) !== null)) {
    throw new TypeError('Expected a JSON value');
  }
  ancestors.add(value);
  for (const child of Array.isArray(value) ? value : Object.values(value)) assertJson(child, ancestors);
  ancestors.delete(value);
}

function readJsonFile(file: string): unknown {
  try {
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${randomUUID()}`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function pluginFileKey(id: string): string {
  // UTF-16 preserves exact JS strings, including isolated surrogate code units.
  return createHash('sha256').update(id, 'utf16le').digest('hex');
}

export function readOwnedFile(file: string, id: string): Record<string, unknown> | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const entry: unknown = JSON.parse(raw);
  if (!isPlainObject(entry) || entry.id !== id || entry.version !== 1)
    throw new Error('Plugin data ownership could not be verified. Preserve the file for recovery.');
  return entry;
}

export class AppStorage {
  readonly appHome: string;
  readonly bundledDir: string;
  readonly dataDir: string;
  readonly logsDir: string;
  private readonly viewFile: string;
  private logListeners = new Set<(entry: Record<string, unknown>) => void>();
  private logs: Record<string, unknown>[] = [];
  private pluginLogWrites: Promise<unknown> = Promise.resolve();
  readonly logFile: string;

  constructor({ appHome, bundledDir, runtimeHome = appHome, viewHome = runtimeHome }: {
    appHome: string; bundledDir: string; runtimeHome?: string; viewHome?: string;
  }) {
    this.appHome = appHome;
    this.bundledDir = bundledDir;
    this.dataDir = path.join(appHome, 'data');
    this.logsDir = path.join(runtimeHome, 'logs');
    this.viewFile = path.join(viewHome, 'view.json');
    this.logFile = path.join(this.logsDir, 'plug.log');
    for (const dir of [
      appHome,
      viewHome,
      this.dataDir,
      this.logsDir,
      path.join(appHome, 'layouts'),
      path.join(appHome, 'mods'),
      path.join(appHome, 'themes'),
    ]) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  onLog(listener: (entry: Record<string, unknown>) => void): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  log(entry: Record<string, unknown>, asynchronous = false): void {
    const item = { t: new Date().toISOString(), ...entry };
    this.logs.push(item);
    if (this.logs.length > 3000) this.logs.shift();
    try {
      const line = `${JSON.stringify(item)}\n`;
      if (asynchronous) {
        this.pluginLogWrites = this.pluginLogWrites.then(async () => {
          const size = (await fs.promises.stat(this.logFile).catch(() => undefined))?.size ?? 0;
          if (size + Buffer.byteLength(line) > 8 * 1024 * 1024)
            await fs.promises.rename(this.logFile, `${this.logFile}.previous`);
          await fs.promises.appendFile(this.logFile, line, 'utf8');
        }).catch(() => {});
      } else {
        fs.appendFileSync(this.logFile, line, 'utf8');
      }
    } catch {}
    for (const listener of this.logListeners) {
      try {
        listener(item);
      } catch {}
    }
  }

  recentLogs(limit = 500): Record<string, unknown>[] {
    return this.logs.slice(-limit);
  }

  getSettings(defaultsOnly = false): Settings {
    const bundled = readJsonFile(path.join(this.bundledDir, 'settings.json'));
    const user = defaultsOnly ? null : readJsonFile(path.join(this.appHome, 'settings.json'));
    const merged: Settings = cloneJson(DEFAULT_SETTINGS);
    for (const layer of [bundled, user]) {
      if (!isPlainObject(layer)) continue;
      for (const [key, value] of Object.entries(layer)) {
        if (key === 'terminalBackgrounds') {
          merged.terminalBackgrounds = readBackgrounds(value);
        } else if (key === 'themeAdjustments') {
          merged.themeAdjustments = { ...merged.themeAdjustments, ...readAdjustments(value) };
        } else if (key === 'themeHue') {
          merged.themeHue = { ...merged.themeHue, ...readThemeHue(value) };
        } else if (key === 'notifications') {
          merged.notifications = notificationPreferences(merged.notifications, value);
        } else if (key === 'sounds' && isPlainObject(value)) {
          merged.sounds = { ...merged.sounds, ...value } as Settings['sounds'];
        } else if (key === 'disabledMods' && Array.isArray(value)) {
          merged.disabledMods = value.filter((x): x is string => typeof x === 'string');
        } else if (value !== undefined) {
          Object.defineProperty(merged, key, { value, writable: true, enumerable: true, configurable: true });
        }
      }
    }
    // The original live palette was selected as a bundled theme.
    if (merged.theme === 'terminal-background') {
      merged.theme = DEFAULT_SETTINGS.theme;
      merged.followTerminalBackground = true;
    }
    if (!Array.isArray(merged.disabledMods)) merged.disabledMods = [];
    // A saved preference wins even when it equals the bundled value.
    merged.appearanceOverrides = ['theme', 'terminalFontFamily', 'terminalFontSize']
      .filter(key => isPlainObject(user) && Object.hasOwn(user, key));
    return merged;
  }

  setSettings(patch: Record<string, unknown>): Settings {
    const current = this.getSettings();
    const next: Settings = { ...current };
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'terminalBackgrounds') {
        next.terminalBackgrounds = readBackgrounds(value);
      } else if (key === 'themeAdjustments') {
        next.themeAdjustments = { ...current.themeAdjustments, ...readAdjustments(value) };
      } else if (key === 'themeHue') {
        next.themeHue = { ...current.themeHue, ...readThemeHue(value) };
      } else if (key === 'notifications') {
        next.notifications = notificationPreferences(current.notifications, value);
      } else if (key === 'sounds' && isPlainObject(value)) {
        next.sounds = { ...current.sounds, ...value } as Settings['sounds'];
        if (isPlainObject(value.events)) {
          next.sounds.events = { ...current.sounds.events, ...value.events };
        }
      } else if (key === 'disabledMods' && Array.isArray(value)) {
        next.disabledMods = value.filter((x): x is string => typeof x === 'string');
      } else if (key === 'sidebarWidth') {
        const n = Number(value);
        if (Number.isFinite(n)) next.sidebarWidth = Math.min(520, Math.max(160, Math.round(n)));
      } else if (key === 'terminalFontSize') {
        const n = Number(value);
        if (Number.isFinite(n)) next.terminalFontSize = Math.min(32, Math.max(8, Math.round(n)));
      } else if (value !== undefined) {
        Object.defineProperty(next, key, { value, writable: true, enumerable: true, configurable: true });
      }
    }
    const saved: Record<string, unknown> = { ...next };
    delete saved.appearanceOverrides;
    for (const key of ['theme', 'terminalFontFamily', 'terminalFontSize']) {
      if (!current.appearanceOverrides?.includes(key) && !Object.hasOwn(patch, key)) delete saved[key];
    }
    writeJsonAtomic(path.join(this.appHome, 'settings.json'), saved);
    return this.getSettings();
  }

  setPluginSetting(id: string, key: string, value: unknown): Settings {
    if (typeof id !== 'string' || !id || typeof key !== 'string' || !key)
      throw new TypeError('Expected a plugin ID and setting key');
    assertJson(value);
    const current = this.getSettings().pluginSettings;
    const all = isPlainObject(current) ? current : {};
    const previous = Object.hasOwn(all, id) ? all[id] : undefined;
    const fields = isPlainObject(previous) ? previous : {};
    return this.setSettings({ pluginSettings: { ...all, [id]: { ...fields, [key]: value } } });
  }

  getKeys(defaultsOnly = false): KeyMap {
    const bundled = readJsonFile(path.join(this.bundledDir, 'keys.json'));
    const user = defaultsOnly ? null : readJsonFile(path.join(this.appHome, 'keys.json'));
    const merged: KeyMap = cloneJson(DEFAULT_KEYS);
    const platformKeys = process.platform === 'darwin' ? readJsonFile(path.join(this.bundledDir, 'keys.darwin.json')) : null;
    for (const layer of [bundled, platformKeys, user]) {
      if (!isPlainObject(layer)) continue;
      for (const [section, bindings] of Object.entries(layer)) {
        if (!isPlainObject(bindings)) continue;
        const current = merged[section] ?? {};
        for (const [chord, action] of Object.entries(bindings)) {
          // An explicit empty override removes a bundled shortcut across restarts.
          if (action === '' && !section.startsWith('layout:')) delete current[chord.toLowerCase()];
          else if (typeof action === 'string') current[chord.toLowerCase()] = action;
        }
        merged[section] = current;
      }
    }
    return merged;
  }

  setKeys(keys: unknown): KeyMap {
    if (!isPlainObject(keys)) throw new TypeError('keys must be an object');
    const clean: KeyMap = { global: {}, terminal: {} };
    for (const [section, bindings] of Object.entries(keys)) {
      if (!isPlainObject(bindings)) continue;
      const out: Record<string, string> = {};
      for (const [chord, action] of Object.entries(bindings)) {
        if (typeof action === 'string' && (action === '' || action.trim())) out[chord.toLowerCase()] = action.trim();
      }
      clean[section] = out;
    }
    writeJsonAtomic(path.join(this.appHome, 'keys.json'), clean);
    return this.getKeys();
  }

  private pickerHistory() {
    const file = path.join(path.dirname(this.viewFile), 'directory-pickers.json');
    const raw = readJsonFile(file);
    const paths = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    return { file, paths };
  }

  pickerDirectory(key: string): string | undefined {
    const value = this.pickerHistory().paths[key];
    return typeof value === 'string' ? value : undefined;
  }

  rememberDirectory(key: string, directory: string): void {
    const { file, paths } = this.pickerHistory();
    writeJsonAtomic(file, { ...paths, [key]: directory });
  }

  getView(): LocalView {
    const raw = readJsonFile(this.viewFile) ?? (this.viewFile !== path.join(this.appHome, 'view.json')
      ? readJsonFile(path.join(this.appHome, 'view.json'))
      : null);
    const view: LocalView = {
      activeSpace: null,
      spaces: {},
      focused: {},
      zoomed: {},
      weights: {},
      previousFocused: {},
      settled: {},
    };
    if (isPlainObject(raw)) {
      for (const [key, value] of Object.entries(raw)) {
        if (value !== undefined) view[key] = value;
      }
    }
    if (!isPlainObject(view.spaces)) view.spaces = {};
    if (!isPlainObject(view.focused)) view.focused = {};
    if (!isPlainObject(view.zoomed)) view.zoomed = {};
    if (!isPlainObject(view.weights)) view.weights = {};
    if (!isPlainObject(view.previousFocused)) view.previousFocused = {};
    if (!isPlainObject(view.previousTabs)) view.previousTabs = {};
    if (!isPlainObject(view.layoutState)) view.layoutState = {};
    return view;
  }

  setView(view: unknown): LocalView {
    if (!isPlainObject(view)) throw new TypeError('view must be an object');
    writeJsonAtomic(this.viewFile, view);
    return this.getView();
  }

  getPluginData(id: string, key?: string): unknown {
    return this.readPluginData(this.pluginDataFile(id, key), id)?.value;
  }

  setPluginData(id: string, value: unknown, key?: string): unknown {
    assertJson(value);
    const file = this.pluginDataFile(id, key);
    this.readPluginData(file, id);
    writeJsonAtomic(file, { version: 1, id, value });
    return value;
  }

  private pluginDataFile(id: string, key?: string): string {
    if (key !== undefined) {
      if (typeof key !== 'string' || !key) throw new TypeError('Expected a nonempty plugin storage key');
      return path.join(this.dataDir, 'plugin-entries-v1', pluginFileKey(JSON.stringify([id, key])) + '.json');
    }
    return path.join(this.dataDir, 'plugins-v1', `${pluginFileKey(id)}.json`);
  }

  private readPluginData(file: string, id: string): Record<string, unknown> | undefined {
    const entry = readOwnedFile(file, id);
    if (entry && !Object.hasOwn(entry, 'value')) throw new Error('Plugin data file has no value');
    return entry;
  }

  legacyPluginStorage(installedIds: Iterable<string>): Array<{ path: string; message: string }> {
    const aliases = new Map<string, string[]>();
    for (const id of new Set(installedIds)) {
      const name = `${id.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`.toLowerCase();
      aliases.set(name, [...(aliases.get(name) ?? []), id]);
    }
    return fs.readdirSync(this.dataDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
      .map(({ name }) => {
        const ids = aliases.get(name.toLowerCase());
        return {
          path: path.join(this.dataDir, name),
          message: ids
            ? `Legacy plugin data has no verifiable owner. Installed candidates: ${ids.join(', ')}.`
            : 'Legacy plugin data has no verifiable owner. No installed ID matches its filename.',
        };
      });
  }

  recoverLegacyPluginData(id: string, filename: string): void {
    if (!id || filename !== path.basename(filename) ||
      !this.legacyPluginStorage([id]).some((entry) => path.basename(entry.path) === filename))
      throw new Error('Expected a plugin ID and an existing legacy JSON filename under data');
    const file = this.pluginDataFile(id);
    const source = path.join(this.dataDir, filename);
    const data: unknown = JSON.parse(fs.readFileSync(source, 'utf8'));
    const previous = this.readPluginData(file, id);
    if (previous) {
      if (JSON.stringify(previous.value) === JSON.stringify(data)) return;
      throw new Error('Plugin already has data. Preserve both files and merge explicitly.');
    }
    // A hard link publishes the completed file without replacing a concurrent write.
    const temp = `${file}.recover-${randomUUID()}`;
    writeJsonAtomic(temp, { version: 1, id, value: data });
    try {
      fs.linkSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
}
