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

function readJsonFile(file: string): unknown {
  try {
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

export class AppStorage {
  readonly appHome: string;
  readonly bundledDir: string;
  readonly dataDir: string;
  readonly logsDir: string;
  private logListeners = new Set<(entry: Record<string, unknown>) => void>();
  private logs: Record<string, unknown>[] = [];
  readonly logFile: string;

  constructor({ appHome, bundledDir }: { appHome: string; bundledDir: string }) {
    this.appHome = appHome;
    this.bundledDir = bundledDir;
    this.dataDir = path.join(appHome, 'data');
    this.logsDir = path.join(appHome, 'logs');
    this.logFile = path.join(this.logsDir, 'plug.log');
    for (const dir of [
      appHome,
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

  log(entry: Record<string, unknown>): void {
    const item = { t: new Date().toISOString(), ...entry };
    this.logs.push(item);
    if (this.logs.length > 3000) this.logs.shift();
    try {
      fs.appendFileSync(this.logFile, `${JSON.stringify(item)}\n`, 'utf8');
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
        if (key === 'themeHue') {
          merged.themeHue = { ...merged.themeHue, ...readThemeHue(value) };
        } else if (key === 'sounds' && isPlainObject(value)) {
          merged.sounds = { ...merged.sounds, ...value } as Settings['sounds'];
        } else if (key === 'disabledMods' && Array.isArray(value)) {
          merged.disabledMods = value.filter((x): x is string => typeof x === 'string');
        } else if (value !== undefined) {
          merged[key] = value;
        }
      }
    }
    if (!Array.isArray(merged.disabledMods)) merged.disabledMods = [];
    return merged;
  }

  setSettings(patch: Record<string, unknown>): Settings {
    const current = this.getSettings();
    const next: Settings = { ...current };
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'themeHue') {
        next.themeHue = { ...current.themeHue, ...readThemeHue(value) };
      } else if (key === 'sounds' && isPlainObject(value)) {
        next.sounds = { ...current.sounds, ...value } as Settings['sounds'];
      } else if (key === 'disabledMods' && Array.isArray(value)) {
        next.disabledMods = value.filter((x): x is string => typeof x === 'string');
      } else if (key === 'sidebarWidth') {
        const n = Number(value);
        if (Number.isFinite(n)) next.sidebarWidth = Math.min(520, Math.max(160, Math.round(n)));
      } else if (key === 'terminalFontSize') {
        const n = Number(value);
        if (Number.isFinite(n)) next.terminalFontSize = Math.min(32, Math.max(8, Math.round(n)));
      } else if (value !== undefined) {
        next[key] = value;
      }
    }
    writeJsonAtomic(path.join(this.appHome, 'settings.json'), next);
    return next;
  }

  getKeys(defaultsOnly = false): KeyMap {
    const bundled = readJsonFile(path.join(this.bundledDir, 'keys.json'));
    const user = defaultsOnly ? null : readJsonFile(path.join(this.appHome, 'keys.json'));
    const merged: KeyMap = cloneJson(DEFAULT_KEYS);
    for (const layer of [bundled, user]) {
      if (!isPlainObject(layer)) continue;
      for (const [section, bindings] of Object.entries(layer)) {
        if (!isPlainObject(bindings)) continue;
        const current = merged[section] ?? {};
        for (const [chord, action] of Object.entries(bindings)) {
          // An explicit empty override removes a bundled shortcut across restarts.
          if (action === '') delete current[chord.toLowerCase()];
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

  getView(): LocalView {
    const file = path.join(this.appHome, 'view.json');
    const raw = readJsonFile(file);
    const view: LocalView = {
      activeSpace: null,
      spaces: {},
      focused: {},
      zoomed: {},
      weights: {},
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
    return view;
  }

  setView(view: unknown): LocalView {
    if (!isPlainObject(view)) throw new TypeError('view must be an object');
    writeJsonAtomic(path.join(this.appHome, 'view.json'), view);
    return this.getView();
  }

  getPluginData(id: string): unknown {
    const safe = id.replace(/[^a-zA-Z0-9._-]/g, '_');
    return readJsonFile(path.join(this.dataDir, `${safe}.json`));
  }

  setPluginData(id: string, value: unknown): unknown {
    const safe = id.replace(/[^a-zA-Z0-9._-]/g, '_');
    writeJsonAtomic(path.join(this.dataDir, `${safe}.json`), value);
    return value;
  }
}
