import type {
  BootstrapInfo,
  KeyMap,
  LocalPaneOp,
  LocalView,
  ModMeta,
  ModSnapshot,
  PluginCommand,
  PluginModule,
  PluginSettingsField,
  Settings,
  ThemeTokens,
  ToastMessage,
  WorldSnapshot,
} from '@plug/sdk';
import type { ComponentType } from 'react';
import { TerminalManager } from '../terminal/terminal-manager';
import type { LayoutApi } from './api';
import { applyTheme, FALLBACK_THEME, shiftThemeHue, validateTheme } from './theme';
import {
  type ActiveContext,
  findPaneByAddress,
  findSpaceEntry,
  listPanes,
  listSpaces,
  listTabs,
  paneAddress,
  parseSpaceKey,
  resolveActivePane,
  resolveActiveSpace,
  resolveActiveTab,
  spaceKey,
  tabKeyOf,
  terminalForAddress,
} from './world-utils';

export interface LayoutState {
  id: string;
  url: string;
  Component: ComponentType | null;
  css: string;
  error: string | null;
  keptOld: boolean;
  loading: boolean;
  nonce: number;
}

export interface UiToast extends ToastMessage {
  id: string;
}

export interface KernelState {
  /** Transient request identity also distinguishes repeated jumps to the same pane. */
  paneFocusRequest?: { source: 'navigation' | 'pointer' | 'cancel' };
  ready: boolean;
  fatalError: string | null;
  info: BootstrapInfo | null;
  world: WorldSnapshot;
  settings: Settings;
  terminalFontDefaults: Pick<Settings, 'terminalFontFamily' | 'terminalFontSize'>;
  keys: KeyMap;
  view: LocalView;
  mods: ModSnapshot;
  theme: ThemeTokens;
  themeId: string;
  themeHue: number;
  layout: LayoutState | null;
  overlay: string | null;
  pluginErrors: Record<string, string>;
  pluginRevision: number;
  toasts: UiToast[];
  logs: Array<Record<string, unknown>>;
}

export interface PluginContext {
  pluginId: string;
  api: LayoutApi;
  React: unknown;
  html: unknown;
  storage: {
    get(): Promise<unknown>;
    set(value: unknown): Promise<unknown>;
  };
  getSetting(key: string, fallback?: unknown): unknown;
  setSetting(key: string, value: unknown): Promise<void>;
  notify(title: string, body?: string, tone?: ToastMessage['tone']): void;
}

interface LoadedPlugin {
  id: string;
  url: string;
  module: PluginModule;
  ctx: PluginContext;
}

interface PaletteItem {
  title: string;
  words?: string;
  group: string;
  run(): void | Promise<void>;
}

const DEFAULT_WORLD: WorldSnapshot = {
  connected: false,
  coreId: null,
  coreVersion: null,
  machines: [],
  terminals: [],
  docs: [],
  updatedAt: 0,
  error: null,
};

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

const DEFAULT_VIEW: LocalView = {
  activeSpace: null,
  spaces: {},
  focused: {},
  zoomed: {},
  weights: {},
  settled: {},
};

const DEFAULT_MODS: ModSnapshot = {
  layouts: [],
  plugins: [],
  themes: [],
  errors: [],
  revision: 0,
  moduleBaseUrl: '',
  bundledDir: '',
  userDir: '',
};

const DEFAULT_KEYS: KeyMap = { global: {}, terminal: {} };

const BUILTIN_KEY_OR_CHORD: Array<[string, string]> = [
  ['ctrl-shift-p', 'app.palette'],
  ['ctrl-,', 'app.settings'],
];

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isDisabled(settings: Settings, kind: string, id: string): boolean {
  const list = Array.isArray(settings.disabledMods) ? settings.disabledMods : [];
  return list.includes(`${kind}:${id}`) || list.includes(id);
}

function normalizePluginModule(raw: unknown): PluginModule {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('plugin module default export must be an object');
  const record: Record<string, unknown> = { ...raw };
  const module: PluginModule = {};
  if (typeof record.title === 'string') module.title = record.title;
  if (typeof record.description === 'string') module.description = record.description;
  if (record.commands && typeof record.commands === 'object' && !Array.isArray(record.commands)) {
    const commands: Record<string, PluginCommand> = {};
    for (const [key, value] of Object.entries(record.commands as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const cmd = { ...value } as Record<string, unknown>;
      if (typeof cmd.run !== 'function') continue;
      commands[key] = {
        title: typeof cmd.title === 'string' ? cmd.title : key,
        run: cmd.run as PluginCommand['run'],
      };
    }
    module.commands = commands;
  }
  if (Array.isArray(record.palette)) {
    module.palette = record.palette
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
      .filter((p) => typeof p.title === 'string' && typeof p.command === 'string')
      .map((p) => ({
        title: p.title as string,
        command: p.command as string,
        args: p.args,
        words: typeof p.words === 'string' ? p.words : undefined,
      }));
  }
  if (record.panels && typeof record.panels === 'object' && !Array.isArray(record.panels)) {
    const panels: Record<string, { render(ctx: unknown): unknown }> = {};
    for (const [slot, value] of Object.entries(record.panels as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const panel = { ...value } as Record<string, unknown>;
      if (typeof panel.render !== 'function') continue;
      panels[slot] = { render: panel.render as (ctx: unknown) => unknown };
    }
    module.panels = panels;
  }
  if (Array.isArray(record.settings)) {
    const fields: PluginSettingsField[] = [];
    for (const rawField of record.settings) {
      if (!rawField || typeof rawField !== 'object') continue;
      const field = { ...rawField } as Record<string, unknown>;
      if (typeof field.key !== 'string' || typeof field.label !== 'string') continue;
      const type = field.type;
      if (
        type !== 'string' &&
        type !== 'number' &&
        type !== 'boolean' &&
        type !== 'select' &&
        type !== 'textarea'
      ) {
        continue;
      }
      const clean: PluginSettingsField = { key: field.key, label: field.label, type, default: field.default };
      if (Array.isArray(field.options)) {
        clean.options = field.options
          .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
          .filter((o) => typeof o.label === 'string' && typeof o.value === 'string')
          .map((o) => ({ label: o.label as string, value: o.value as string }));
      }
      fields.push(clean);
    }
    module.settings = fields;
  }
  return module;
}

async function importModule(url: string): Promise<Record<string, unknown>> {
  const mod = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  return mod;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export class Kernel {
  readonly bridge: typeof window.plug;
  readonly manager: TerminalManager;
  private state: KernelState;
  private readonly listeners = new Set<() => void>();
  private api: LayoutApi | null = null;
  private readonly plugins = new Map<string, LoadedPlugin>();
  private readonly pluginErrors = new Map<string, string>();
  private themeLoadedUrl = '';
  private baseTheme = FALLBACK_THEME;
  private readonly pendingThemeHues = new Map<string, { value: number }>();
  private themeHueTimer: number | undefined;
  private savingThemeHue = false;
  private layoutLoadSeq = 0;
  private layoutTarget = '';
  private viewPersistTimer: number | null = null;
  private worldUnsubs: Array<() => void> = [];
  private booted = false;
  private readonly toastTimers = new Map<string, number>();

  constructor(bridge: typeof window.plug = window.plug) {
    this.bridge = bridge;
    this.state = {
      ready: false,
      fatalError: null,
      info: null,
      world: clone(DEFAULT_WORLD),
      settings: clone(DEFAULT_SETTINGS),
      terminalFontDefaults: {
        terminalFontFamily: DEFAULT_SETTINGS.terminalFontFamily, terminalFontSize: DEFAULT_SETTINGS.terminalFontSize,
      },
      keys: clone(DEFAULT_KEYS),
      view: clone(DEFAULT_VIEW),
      mods: clone(DEFAULT_MODS),
      theme: FALLBACK_THEME,
      themeId: 'kernel-fallback',
      themeHue: 0,
      layout: null,
      overlay: null,
      pluginErrors: {},
      pluginRevision: 0,
      toasts: [],
      logs: [],
    };
    applyTheme(FALLBACK_THEME);
    this.manager = new TerminalManager({
      appearance: () => ({
        fontFamily: this.state.settings.terminalFontFamily,
        fontSize: this.state.settings.terminalFontSize,
        theme: {
          background: this.state.theme.background,
          foreground: this.state.theme.foreground,
          cursor: this.state.theme.accent || this.state.theme.foreground,
          selectionBg:
            this.state.theme.selectionBg ||
            `color-mix(in srgb, ${this.state.theme.accent || this.state.theme.foreground} 32%, transparent)`,
          palette: Array.isArray(this.state.theme.ansi) ? [...this.state.theme.ansi] : undefined,
        },
      }),
      isActiveTerminal: (address) => this.getActiveAddress() === address,
      writeClipboard: async (text) => {
        const result = await this.bridge.writeClipboardText(text);
        return !!result && result.ok === true;
      },
    });
  }

  setApi(api: LayoutApi): void {
    this.api = api;
  }

  getApi(): LayoutApi | null {
    return this.api;
  }

  getState(): KernelState {
    return this.state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (e) {
        console.error('[plug] kernel listener failed', e);
      }
    }
  }

  private patch(partial: Partial<KernelState>): void {
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  addToast(input: {
    title: string;
    body?: string;
    tone?: ToastMessage['tone'];
    terminalAddress?: string;
    id?: string;
  }): string {
    const id = input.id || `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (this.state.toasts.some((t) => t.id === id)) return id;
    const toast: UiToast = {
      id,
      title: input.title,
      body: input.body,
      tone: input.tone || 'info',
      terminalAddress: input.terminalAddress,
    };
    const next = [...this.state.toasts.slice(-5), toast];
    this.patch({ toasts: next });
    const timer = window.setTimeout(() => this.dismissToast(id), 7000);
    this.toastTimers.set(id, timer);
    return id;
  }

  dismissToast(id: string): void {
    const timer = this.toastTimers.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    this.toastTimers.delete(id);
    if (!this.state.toasts.some((t) => t.id === id)) return;
    this.patch({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  private applyZoom(zoom: unknown): void {
    const n = typeof zoom === 'number' && Number.isFinite(zoom) ? Math.min(1.6, Math.max(0.7, zoom)) : 1;
    const root = document.documentElement as HTMLElement & { style: CSSStyleDeclaration & { zoom?: string } };
    root.style.zoom = String(n);
  }

  async boot(): Promise<void> {
    if (this.booted) return;
    this.booted = true;
    try {
      this.worldUnsubs.push(
        this.bridge.onWorld((snapshot) => {
          this.handleWorldSnapshot(snapshot);
        }),
        this.bridge.onMods((snapshot) => {
          void this.handleModsSnapshot(snapshot);
        }),
        this.bridge.onNote((note) => {
          this.addToast(note);
        }),
        this.bridge.onStreamClosed((event) => {
          // manager already listens directly; nothing else required here.
          void event;
        }),
        this.bridge.onLog((entry) => {
          this.patch({ logs: [...this.state.logs.slice(-199), entry] });
        }),
      );
      const [info, world, settings, fontDefaults, keys, view, mods] = await Promise.all([
        this.bridge.info(),
        this.bridge.getWorld(),
        this.bridge.getSettings(),
        this.bridge.getSettings(true).catch(() => DEFAULT_SETTINGS),
        this.bridge.getKeys(),
        this.bridge.getView(),
        this.bridge.getMods(),
      ]);
      this.state = {
        ...this.state,
        info,
        world,
        settings,
        terminalFontDefaults: {
          terminalFontFamily: fontDefaults.terminalFontFamily, terminalFontSize: fontDefaults.terminalFontSize,
        },
        keys,
        view,
        mods,
      };
      this.applyZoom(settings.zoom);
      this.manager.updateWorld(world, true);
      this.emit();
      await this.reconcileTheme();
      await this.reconcilePlugins();
      await this.reconcileLayout();
      this.patch({ ready: true });
      this.focusActiveTerminal();
    } catch (e) {
      this.patch({ fatalError: messageOf(e), ready: true });
    }
  }

  dispose(): void {
    window.clearTimeout(this.themeHueTimer);
    this.themeHueTimer = undefined;
    void this.saveThemeHues();
    for (const unsub of this.worldUnsubs) unsub();
    this.worldUnsubs = [];
    for (const timer of this.toastTimers.values()) window.clearTimeout(timer);
    this.toastTimers.clear();
    if (this.viewPersistTimer !== null) window.clearTimeout(this.viewPersistTimer);
    this.manager.dispose();
  }

  handleWorldSnapshot(snapshot: WorldSnapshot): void {
    const previousAddress = this.getActiveAddress();
    this.manager.updateWorld(snapshot);
    this.patch({ world: snapshot });
    const nextAddress = this.getActiveAddress();
    if (previousAddress && previousAddress !== nextAddress) {
      this.manager.clearSelection(previousAddress);
    }
    if (nextAddress && previousAddress !== nextAddress) {
      this.focusActiveTerminal();
    }
  }

  async handleModsSnapshot(snapshot: ModSnapshot): Promise<void> {
    this.patch({ mods: snapshot });
    await this.reconcileTheme();
    await this.reconcilePlugins();
    await this.reconcileLayout();
  }

  private themeMeta(settings: Settings, mods: ModSnapshot): { meta: ModMeta | null; id: string } {
    const enabled = mods.themes.filter((t) => !t.error);
    const requested = enabled.find((t) => t.id === settings.theme);
    if (requested) return { meta: requested, id: requested.id };
    const dark = enabled.find((t) => t.id === 'dark');
    if (dark) return { meta: dark, id: dark.id };
    const first = enabled[0];
    return first ? { meta: first, id: first.id } : { meta: null, id: '' };
  }

  private applyThemeAppearance(base = this.baseTheme, id = this.state.themeId): void {
    const saved = this.state.settings.themeHue ?? {};
    const savedHue = Object.hasOwn(saved, id) ? saved[id] ?? 0 : 0;
    const hue = id === 'kernel-fallback' ? 0 : this.pendingThemeHues.get(id)?.value ?? savedHue;
    if (base === this.baseTheme && id === this.state.themeId && hue === this.state.themeHue) return;
    this.baseTheme = base;
    const theme = shiftThemeHue(base, hue);
    applyTheme(theme);
    this.syncTerminalTheme(theme);
    this.patch({ theme, themeId: id, themeHue: hue });
  }

  previewThemeHue(value: number): void {
    const id = this.state.themeId;
    if (id === 'kernel-fallback' || !Number.isFinite(value)) return;
    const degrees = Math.min(360, Math.max(0, Math.round(value)));
    if (degrees === this.state.themeHue) return;
    this.pendingThemeHues.set(id, { value: degrees });
    this.applyThemeAppearance();
    window.clearTimeout(this.themeHueTimer);
    this.themeHueTimer = window.setTimeout(() => {
      this.themeHueTimer = undefined;
      void this.saveThemeHues();
    }, 180);
  }

  private async saveThemeHues(): Promise<void> {
    if (this.savingThemeHue || !this.pendingThemeHues.size) return;
    this.savingThemeHue = true;
    const pending = new Map(this.pendingThemeHues);
    try {
      await this.setSettings({ themeHue: Object.fromEntries([...pending].map(([id, draft]) => [id, draft.value])) });
    } catch {
      // setSettings already reports write errors. Restore the saved hue.
    } finally {
      for (const [id, draft] of pending) {
        if (this.pendingThemeHues.get(id) === draft) this.pendingThemeHues.delete(id);
      }
      this.savingThemeHue = false;
      this.applyThemeAppearance();
      if (this.themeHueTimer === undefined && this.pendingThemeHues.size) void this.saveThemeHues();
    }
  }

  private syncTerminalTheme(theme: ThemeTokens): void {
    this.manager.applyTheme({
      background: theme.background,
      foreground: theme.foreground,
      cursor: theme.accent || theme.foreground,
      selectionBg:
        theme.selectionBg ||
        `color-mix(in srgb, ${theme.accent || theme.foreground} 32%, transparent)`,
      palette: Array.isArray(theme.ansi) ? [...theme.ansi] : undefined,
    });
  }

  async reconcileTheme(force = false): Promise<void> {
    const { meta, id } = this.themeMeta(this.state.settings, this.state.mods);
    if (!meta) {
      if (force || this.state.themeId !== 'kernel-fallback') {
        this.applyThemeAppearance(FALLBACK_THEME, 'kernel-fallback');
      }
      return;
    }
    if (!force && this.themeLoadedUrl === meta.url && this.state.themeId === id) return;
    try {
      const response = await fetch(meta.url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw: unknown = await response.json();
      const theme = validateTheme(raw);
      if (theme.name === undefined) theme.name = meta.title;
      this.themeLoadedUrl = meta.url;
      this.applyThemeAppearance(theme, id);
    } catch (e) {
      const message = `Theme "${id}" failed: ${messageOf(e)}`;
      this.addToast({ title: 'Theme error', body: message, tone: 'error' });
      // Keep the previously working theme applied and roll the selection back so the UI
      // does not claim the broken theme is active.
      if (this.state.settings.theme === id) {
        const previous =
          this.state.themeId && this.state.themeId !== 'kernel-fallback' ? this.state.themeId : 'dark';
        try {
          const rolled = await this.bridge.setSettings({ theme: previous });
          this.state = { ...this.state, settings: rolled };
          this.emit();
        } catch {}
      }
    }
  }

  private createPluginContext(pluginId: string): PluginContext {
    return {
      pluginId,
      api: this.api!,
      React: this.api?.React,
      html: this.api?.html,
      storage: {
        get: () => this.bridge.getPluginData(pluginId),
        set: (value) => this.bridge.setPluginData(pluginId, value),
      },
      getSetting: (key: string, fallback?: unknown) => {
        const raw = this.state.settings.pluginSettings;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          const values = (raw as Record<string, unknown>)[pluginId];
          if (values && typeof values === 'object' && !Array.isArray(values)) {
            const found = (values as Record<string, unknown>)[key];
            if (found !== undefined) return found;
          }
        }
        return fallback;
      },
      setSetting: async (key: string, value: unknown) => {
        const raw = this.state.settings.pluginSettings;
        const all: Record<string, Record<string, unknown>> = {};
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          for (const [pid, vals] of Object.entries(raw as Record<string, unknown>)) {
            if (vals && typeof vals === 'object' && !Array.isArray(vals)) {
              all[pid] = { ...(vals as Record<string, unknown>) };
            }
          }
        }
        all[pluginId] = { ...(all[pluginId] ?? {}), [key]: value };
        await this.setSettings({ pluginSettings: all });
      },
      notify: (title, body, tone) => {
        this.addToast({ title, body, tone });
      },
    };
  }

  async reconcilePlugins(): Promise<void> {
    if (!this.api) return;
    const desired = this.state.mods.plugins.filter(
      (p) => !isDisabled(this.state.settings, 'plugin', p.id) && !p.error,
    );
    const desiredIds = new Set(desired.map((p) => p.id));
    for (const id of [...this.plugins.keys()]) {
      if (!desiredIds.has(id)) this.plugins.delete(id);
    }
    let changed = false;
    for (const meta of desired) {
      const existing = this.plugins.get(meta.id);
      if (existing && existing.url === meta.url) continue;
      try {
        const mod = await importModule(`${meta.url}&pluginLoad=${Date.now()}`);
        const pluginModule = normalizePluginModule(mod.default);
        const ctx = this.createPluginContext(meta.id);
        this.plugins.set(meta.id, { id: meta.id, url: meta.url, module: pluginModule, ctx });
        this.pluginErrors.delete(meta.id);
        changed = true;
      } catch (e) {
        const message = `Plugin "${meta.id}" failed: ${messageOf(e)}`;
        this.pluginErrors.set(meta.id, message);
        if (existing) {
          // Keep the last working module active; surface the failed save.
          this.addToast({ title: 'Plugin reload failed', body: message, tone: 'error' });
        } else {
          this.addToast({ title: 'Plugin load failed', body: message, tone: 'error' });
        }
        changed = true;
      }
    }
    for (const id of [...this.pluginErrors.keys()]) {
      if (!desiredIds.has(id)) {
        this.pluginErrors.delete(id);
        changed = true;
      }
    }
    if (changed || this.state.pluginRevision === 0) {
      this.patch({
        pluginErrors: Object.fromEntries(this.pluginErrors),
        pluginRevision: this.state.pluginRevision + 1,
      });
    }
  }

  private layoutMeta(settings: Settings, mods: ModSnapshot): { meta: ModMeta | null; wanted: string } {
    const enabled = mods.layouts.filter((l) => !l.error);
    const requested = enabled.find((l) => l.id === settings.layout);
    if (requested) return { meta: requested, wanted: settings.layout };
    const fallback = enabled.find((l) => l.id === 'default');
    if (fallback) return { meta: fallback, wanted: fallback.id };
    const first = enabled[0];
    return first ? { meta: first, wanted: first.id } : { meta: null, wanted: settings.layout };
  }

  private applyLayoutCss(css: string): void {
    let el = document.getElementById('plug-layout-css');
    if (!el) {
      el = document.createElement('style');
      el.id = 'plug-layout-css';
      document.head.appendChild(el);
    }
    el.textContent = css;
  }

  async reconcileLayout(force = false): Promise<void> {
    const { meta, wanted } = this.layoutMeta(this.state.settings, this.state.mods);
    if (!meta) {
      const message = `Layout "${this.state.settings.layout}" is unavailable.`;
      this.layoutTarget = '';
      this.patch({
        layout: {
          id: this.state.settings.layout,
          url: '',
          Component: null,
          css: '',
          error: message,
          keptOld: false,
          loading: false,
          nonce: ++this.layoutLoadSeq,
        },
      });
      return;
    }
    const current = this.state.layout;
    if (
      !force &&
      current &&
      current.id === wanted &&
      current.url === meta.url &&
      !current.loading &&
      !current.error &&
      current.Component
    )
      return;
    if (
      !force &&
      current &&
      current.id === meta.id &&
      current.url === meta.url &&
      current.Component &&
      !current.error
    )
      return;
    const targetKey = `${meta.id}|${meta.url}`;
    if (this.layoutTarget === targetKey && current?.loading) return;
    this.layoutTarget = targetKey;
    const loadId = ++this.layoutLoadSeq;
    this.patch({
      layout: current
        ? { ...current, loading: true }
        : {
            id: meta.id,
            url: meta.url,
            Component: null,
            css: '',
            error: null,
            keptOld: false,
            loading: true,
            nonce: loadId,
          },
    });
    try {
      const mod = await importModule(`${meta.url}&layoutLoad=${loadId}`);
      const factory = mod.default;
      if (typeof factory !== 'function')
        throw new Error('layout default export must be a function (api) => Component');
      const component = (factory as (api: LayoutApi) => unknown)(this.api!);
      if (
        typeof component !== 'function' &&
        !(component && typeof component === 'object' && '$$typeof' in component)
      ) {
        throw new Error('layout factory did not return a React component');
      }
      const css = typeof mod.css === 'string' ? mod.css : '';
      if (this.layoutTarget !== targetKey) return;
      this.applyLayoutCss(css);
      this.patch({
        layout: {
          id: meta.id,
          url: meta.url,
          Component: component as ComponentType,
          css,
          error: null,
          keptOld: false,
          loading: false,
          nonce: loadId,
        },
      });
    } catch (e) {
      if (this.layoutTarget !== targetKey) return;
      const message = `Layout "${meta.id}" failed: ${messageOf(e)}`;
      const previous = this.state.layout;
      const keepOld = !!previous?.Component;
      this.addToast({
        title: keepOld ? 'Layout reload failed' : 'Layout load failed',
        body: message,
        tone: 'error',
      });
      this.patch({
        layout: keepOld
          ? { ...previous!, error: message, keptOld: true, loading: false }
          : {
              id: meta.id,
              url: meta.url,
              Component: null,
              css: '',
              error: message,
              keptOld: false,
              loading: false,
              nonce: loadId,
            },
      });
    }
  }

  getPluginPanels(slot: string): Array<{ pluginId: string; render: () => unknown }> {
    const out: Array<{ pluginId: string; render: () => unknown }> = [];
    for (const plugin of this.plugins.values()) {
      const panel = plugin.module.panels?.[slot];
      if (!panel) continue;
      out.push({
        pluginId: plugin.id,
        render: () => panel.render(plugin.ctx),
      });
    }
    return out;
  }

  getPluginSettingsSchemas(): Array<{ pluginId: string; title: string; fields: PluginSettingsField[] }> {
    const out: Array<{ pluginId: string; title: string; fields: PluginSettingsField[] }> = [];
    for (const plugin of this.plugins.values()) {
      if (!plugin.module.settings?.length) continue;
      out.push({
        pluginId: plugin.id,
        title: plugin.module.title || plugin.id,
        fields: plugin.module.settings,
      });
    }
    return out;
  }

  getPluginSetting(pluginId: string, key: string, fallback?: unknown): unknown {
    const raw = this.state.settings.pluginSettings;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const values = (raw as Record<string, unknown>)[pluginId];
      if (values && typeof values === 'object' && !Array.isArray(values)) {
        const found = (values as Record<string, unknown>)[key];
        if (found !== undefined) return found;
      }
    }
    return fallback;
  }

  async setPluginSetting(pluginId: string, key: string, value: unknown): Promise<void> {
    const raw = this.state.settings.pluginSettings;
    const all: Record<string, Record<string, unknown>> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [pid, vals] of Object.entries(raw as Record<string, unknown>)) {
        if (vals && typeof vals === 'object' && !Array.isArray(vals)) {
          all[pid] = { ...(vals as Record<string, unknown>) };
        }
      }
    }
    all[pluginId] = { ...(all[pluginId] ?? {}), [key]: value };
    await this.setSettings({ pluginSettings: all });
  }

  reportPluginError(pluginId: string, message: string): void {
    const full = `Plugin "${pluginId}" runtime error: ${message}`;
    if (this.pluginErrors.get(pluginId) === full) return;
    this.pluginErrors.set(pluginId, full);
    this.patch({ pluginErrors: Object.fromEntries(this.pluginErrors) });
    this.addToast({ title: 'Plugin error contained', body: full, tone: 'error' });
  }

  async runPluginCommand(commandId: string, args?: unknown, owner?: string): Promise<boolean> {
    for (const plugin of this.plugins.values()) {
      if (owner && plugin.id !== owner) continue;
      const command = plugin.module.commands?.[commandId];
      if (!command) continue;
      try {
        const ctx = plugin.ctx as unknown as Record<string, unknown>;
        await command.run({
          ...(args && typeof args === 'object' ? (args as Record<string, unknown>) : {}),
          ...ctx,
        });
      } catch (e) {
        this.reportPluginError(plugin.id, messageOf(e));
      }
      return true;
    }
    return false;
  }

  getPluginCommands(): Array<{ id: string; title: string; pluginId: string }> {
    const out: Array<{ id: string; title: string; pluginId: string }> = [];
    for (const plugin of this.plugins.values()) {
      for (const [id, command] of Object.entries(plugin.module.commands ?? {})) {
        out.push({ id, title: command.title || id, pluginId: plugin.id });
      }
    }
    return out;
  }

  getPluginPalette(): Array<{
    title: string;
    command: string;
    args?: unknown;
    words?: string;
    pluginId: string;
  }> {
    const out: Array<{ title: string; command: string; args?: unknown; words?: string; pluginId: string }> =
      [];
    const seen = new Set<string>();
    for (const meta of this.state.mods.plugins) {
      if (isDisabled(this.state.settings, 'plugin', meta.id) || meta.error) continue;
      if (!this.plugins.has(meta.id)) continue;
      for (const entry of meta.palette ?? []) {
        const key = `${entry.command}|${JSON.stringify(entry.args ?? null)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...entry, pluginId: meta.id });
      }
    }
    for (const plugin of this.plugins.values()) {
      for (const entry of plugin.module.palette ?? []) {
        const key = `${entry.command}|${JSON.stringify(entry.args ?? null)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...entry, pluginId: plugin.id });
      }
      const paletteCommands = new Set([
        ...(plugin.module.palette ?? []).map((p) => p.command),
        ...(this.state.mods.plugins.find((m) => m.id === plugin.id)?.palette ?? []).map((p) => p.command),
      ]);
      for (const [id, command] of Object.entries(plugin.module.commands ?? {})) {
        if (paletteCommands.has(id)) continue;
        out.push({ title: command.title || id, command: id, pluginId: plugin.id });
      }
    }
    return out;
  }

  getEnabledLayouts(): ModMeta[] {
    return this.state.mods.layouts.filter((l) => !l.error);
  }

  getEnabledThemes(): ModMeta[] {
    return this.state.mods.themes.filter((t) => !t.error);
  }

  async setSettings(patch: Record<string, unknown>): Promise<Settings> {
    try {
      const next = await this.bridge.setSettings(patch);
      this.state = { ...this.state, settings: next };
      if ('zoom' in patch) this.applyZoom(next.zoom);
      this.emit();
      if ('layout' in patch) {
        await this.reconcileLayout();
        this.focusActiveTerminal();
      }
      if ('theme' in patch) await this.reconcileTheme();
      if ('disabledMods' in patch) await this.reconcilePlugins();
      return next;
    } catch (e) {
      this.addToast({ title: 'Settings failed', body: messageOf(e), tone: 'error' });
      throw e;
    }
  }

  async setKeys(keys: unknown): Promise<void> {
    try {
      const next = await this.bridge.setKeys(keys);
      this.patch({ keys: next });
      this.addToast({ title: 'Key bindings saved', tone: 'success' });
    } catch (e) {
      this.addToast({ title: 'Key bindings failed', body: messageOf(e), tone: 'error' });
      throw e;
    }
  }

  async toggleMod(kind: 'plugin', id: string): Promise<void> {
    if (kind !== 'plugin') throw new Error('Only plugins can be enabled or disabled.');
    const key = `${kind}:${id}`;
    const disabled = Array.isArray(this.state.settings.disabledMods)
      ? [...this.state.settings.disabledMods]
      : [];
    const currentlyDisabled = disabled.includes(key) || disabled.includes(id);
    const nextDisabled = currentlyDisabled
      ? disabled.filter((x) => x !== key && x !== id)
      : [...disabled.filter((x) => x !== key), key];
    await this.setSettings({ disabledMods: nextDisabled });
  }

  async refreshMods(): Promise<void> {
    try {
      const snap = await this.bridge.reloadMods();
      await this.handleModsSnapshot(snap);
      this.addToast({
        title: 'Mods rescanned',
        body: `${snap.layouts.length} layouts · ${snap.plugins.length} plugins · ${snap.themes.length} themes`,
        tone: 'info',
      });
    } catch (e) {
      this.addToast({ title: 'Mod rescan failed', body: messageOf(e), tone: 'error' });
    }
  }

  reportLayoutError(message: string): void {
    const layout = this.state.layout;
    if (!layout) return;
    this.patch({
      layout: {
        ...layout,
        Component: null,
        keptOld: false,
        loading: false,
        error: `Layout "${layout.id}" crashed: ${message}`,
      },
    });
  }

  setOverlay(overlay: string | null): void {
    if (this.state.overlay === overlay) return;
    this.patch({ overlay });
  }

  scheduleViewPersist(): void {
    if (this.viewPersistTimer !== null) window.clearTimeout(this.viewPersistTimer);
    this.viewPersistTimer = window.setTimeout(() => {
      this.viewPersistTimer = null;
      void this.bridge.setView(this.state.view).catch(() => {});
    }, 150);
  }

  updateView(mutator: (view: LocalView) => LocalView, source?: 'navigation' | 'pointer' | 'cancel'): void {
    const previousAddress = this.getActiveAddress();
    const next = mutator(clone(this.state.view));
    this.state = { ...this.state, view: next, paneFocusRequest: source ? { source } : this.state.paneFocusRequest };
    const nextAddress = this.getActiveAddress();
    if (previousAddress && previousAddress !== nextAddress) {
      this.manager.clearSelection(previousAddress);
    }
    this.emit();
    this.scheduleViewPersist();
  }

  focusActiveTerminal(): void {
    const address = this.getActiveAddress();
    if (!address) return;
    window.requestAnimationFrame(() => {
      if (this.getActiveAddress() === address) this.manager.focus(address);
    });
  }

  selectSpace(key: string): void {
    const entry = findSpaceEntry(this.state.world, key);
    if (!entry) return;
    this.updateView((view) => {
      view.activeSpace = key;
      const tabs = listTabs(entry);
      const current = view.spaces[key];
      if (!current || !tabs.some((t) => t.tab.id === current)) {
        const first = tabs[0];
        if (first) view.spaces[key] = first.tab.id;
      }
      return view;
    }, 'navigation');
    this.focusActiveTerminal();
  }

  selectTab(spaceKeyValue: string, tabId: string): void {
    this.updateView((view) => {
      view.activeSpace = spaceKeyValue;
      view.spaces[spaceKeyValue] = tabId;
      return view;
    }, 'navigation');
    this.setOverlay(null);
    this.focusActiveTerminal();
  }

  focusPane(spaceKeyValue: string, tabId: string, paneId: string, focusTerminal = true, source: 'navigation' | 'pointer' = 'navigation'): void {
    const active = this.getActiveContext();
    const request = source === 'pointer' && active.tabEntry?.tabKey === tabKeyOf(spaceKeyValue, tabId) &&
      active.pane?.id === paneId ? 'cancel' : source;
    this.updateView((view) => {
      view.activeSpace = spaceKeyValue;
      view.spaces[spaceKeyValue] = tabId;
      view.focused[tabKeyOf(spaceKeyValue, tabId)] = paneId;
      const zoomKey = tabKeyOf(spaceKeyValue, tabId);
      if (view.zoomed[zoomKey] && view.zoomed[zoomKey] !== paneId) view.zoomed[zoomKey] = null;
      return view;
    }, request);
    if (focusTerminal) {
      const entry = findSpaceEntry(this.state.world, spaceKeyValue);
      const tab = entry?.space.tabs.find((t) => t.id === tabId);
      const pane = tab ? listPanes(tab.root).find((p) => p.id === paneId) : null;
      const address = paneAddress(entry?.machine ?? null, pane ?? null);
      if (address) {
        window.requestAnimationFrame(() => {
          if (this.getActiveAddress() === address) this.manager.focus(address);
        });
      }
    }
  }

  toggleZoom(spaceKeyValue: string, tabId: string, paneId: string): void {
    const key = tabKeyOf(spaceKeyValue, tabId);
    this.updateView((view) => {
      view.zoomed[key] = view.zoomed[key] === paneId ? null : paneId;
      view.focused[key] = paneId;
      return view;
    });
  }

  setWeight(tabKeyValue: string, nodeId: string, weight: number): void {
    const w = Math.max(0.15, Math.min(8, weight));
    this.updateView((view) => {
      view.weights[`${tabKeyValue}:${nodeId}`] = w;
      return view;
    });
  }

  movePane(
    tabKeyValue: string,
    sourcePaneId: string,
    targetPaneId: string,
    direction: 'up' | 'down' | 'left' | 'right' | 'center',
  ): void {
    if (!sourcePaneId || !targetPaneId || sourcePaneId === targetPaneId) return;
    if (!['up', 'down', 'left', 'right', 'center'].includes(direction)) return;
    this.updateView((view) => {
      const raw = view.layoutOps;
      const all: Record<string, LocalPaneOp[]> =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
      const list = Array.isArray(all[tabKeyValue]) ? [...all[tabKeyValue]!] : [];
      list.push(
        direction === 'center'
          ? { type: 'swap', a: sourcePaneId, b: targetPaneId }
          : {
              type: 'move',
              source: sourcePaneId,
              target: targetPaneId,
              direction: direction as 'up' | 'down' | 'left' | 'right',
            },
      );
      all[tabKeyValue] = list;
      view.layoutOps = all;
      view.focused[tabKeyValue] = sourcePaneId;
      view.zoomed[tabKeyValue] = null;
      if (direction !== 'center') {
        view.weights[`${tabKeyValue}:${sourcePaneId}`] = 1;
        view.weights[`${tabKeyValue}:${targetPaneId}`] = 1;
      }
      return view;
    });
  }

  focusTerminalAddress(address: string): void {
    const loc = findPaneByAddress(this.state.world, address);
    if (loc) {
      this.focusPane(loc.spaceKey, loc.tabId, loc.paneId, true);
      return;
    }
    const terminal = terminalForAddress(this.state.world, address);
    if (terminal) this.addToast({ title: 'This terminal is not in an open pane', tone: 'info' });
  }

  getActiveContext(): ActiveContext {
    const { view, world } = this.state;
    const spaceEntry = resolveActiveSpace(world, view.activeSpace);
    const tabEntry = resolveActiveTab(spaceEntry, spaceEntry ? view.spaces[spaceEntry.key] : undefined);
    const tabKey = tabEntry?.tabKey;
    const pane = resolveActivePane(tabEntry, tabKey ? view.focused[tabKey] : undefined);
    const machine = spaceEntry?.machine ?? null;
    return { spaceEntry, tabEntry, pane, machine, address: paneAddress(machine, pane) };
  }

  getActiveAddress(): string | null {
    return this.getActiveContext().address;
  }

  private neighborPane(
    tabKeyValue: string,
    paneId: string,
    direction: 'left' | 'right' | 'up' | 'down',
  ): string | null {
    const root = document.querySelector<HTMLElement>(`[data-plug-tab-key="${CSS.escape(tabKeyValue)}"]`);
    if (!root) return null;
    const panes = [...root.querySelectorAll<HTMLElement>('[data-plug-pane-id]')];
    const activeEl = panes.find((el) => el.dataset.plugPaneId === paneId);
    if (!activeEl) return null;
    const a = activeEl.getBoundingClientRect();
    const acx = a.left + a.width / 2;
    const acy = a.top + a.height / 2;
    let best: { id: string; score: number } | null = null;
    for (const el of panes) {
      const id = el.dataset.plugPaneId;
      if (!id || id === paneId) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = cx - acx;
      const dy = cy - acy;
      let primary = 0;
      let overlap = 0;
      if (direction === 'left' && r.right <= a.left + 4) {
        primary = -dx;
        overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
      } else if (direction === 'right' && r.left >= a.right - 4) {
        primary = dx;
        overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
      } else if (direction === 'up' && r.bottom <= a.top + 4) {
        primary = -dy;
        overlap = Math.min(a.right, r.right) - Math.max(a.left, r.left);
      } else if (direction === 'down' && r.top >= a.bottom - 4) {
        primary = dy;
        overlap = Math.min(a.right, r.right) - Math.max(a.left, r.left);
      } else {
        continue;
      }
      if (primary <= 0) continue;
      const score = primary - Math.max(0, overlap) * 0.01;
      if (!best || score < best.score) best = { id, score };
    }
    return best?.id ?? null;
  }

  getPaletteItems(): PaletteItem[] {
    const items: PaletteItem[] = [];
    const add = (group: string, title: string, run: () => void | Promise<void>, words?: string) => {
      items.push({ group, title, run, words });
    };
    add('Spaces & Tabs', 'New space', () => this.dispatchAction('space.new'), 'space');
    add('Spaces & Tabs', 'New tab', () => this.dispatchAction('tab.new'), 'tab');
    add('Spaces & Tabs', 'Close tab', () => this.dispatchAction('tab.close'), 'tab');
    add('Panes', 'Split right', () => this.dispatchAction('pane.split:right'), 'pane split');
    add('Panes', 'Split down', () => this.dispatchAction('pane.split:down'), 'pane split');
    add('Panes', 'Close pane', () => this.dispatchAction('pane.close'), 'pane');
    add('Panes', 'Toggle zoom pane', () => this.dispatchAction('pane.zoom'), 'zoom pane');
    add(
      'Panes',
      'Select all terminal text',
      () => this.dispatchAction('terminal.select_all'),
      'terminal select all copy',
    );
    add(
      'Panes',
      'Fresh reattach focused terminal',
      () => this.dispatchAction('terminal.reattach'),
      'reattach',
    );
    add('View', 'Toggle sidebar', () => this.dispatchAction('sidebar.toggle'), 'sidebar');
    for (const layout of this.getEnabledLayouts()) {
      add(
        'Layouts',
        `Switch layout: ${layout.title}`,
        () => this.dispatchAction(`layout.switch:${layout.id}`),
        layout.id,
      );
    }
    for (const theme of this.getEnabledThemes()) {
      add(
        'Themes',
        `Switch theme: ${theme.title}`,
        () => this.dispatchAction(`theme.select:${theme.id}`),
        theme.id,
      );
    }
    for (const entry of this.getPluginPalette()) {
      add(
        'Mods',
        entry.title,
        async () => {
          const handled = await this.runPluginCommand(entry.command, entry.args);
          if (!handled) await this.dispatchAction(entry.command, entry.args);
        },
        entry.words,
      );
    }
    add('Mods', 'Reload mods and themes', () => this.refreshMods(), 'reload mods');
    add(
      'Mods',
      'Open user mods folder',
      async () => {
        await this.bridge.openFolder('userMods');
      },
      'folder mods',
    );
    return items;
  }

  async dispatchAction(actionString: string, args?: unknown): Promise<void> {
    const colon = actionString.indexOf(':');
    const name = colon >= 0 ? actionString.slice(0, colon) : actionString;
    const arg = colon >= 0 ? actionString.slice(colon + 1) : '';
    if (name === 'plugin') {
      const [owner, command] = arg.split(':');
      if (owner && command && await this.runPluginCommand(decodeURIComponent(command), args, decodeURIComponent(owner))) return;
      this.addToast({ title: 'Plugin command unavailable', body: actionString, tone: 'error' });
      return;
    }
    if (await this.runPluginCommand(actionString, args)) return;
    const ctx = this.getActiveContext();
    const { spaceEntry, tabEntry, pane, machine, address: activeAddress } = ctx;
    try {
      switch (name) {
        case 'space.new': {
          const activeTerminal = terminalForAddress(this.state.world, activeAddress);
          const result = (await this.bridge.action('space.new', {
            machine: machine ?? null,
            folder: activeTerminal?.cwd && machine === null ? activeTerminal.cwd : undefined,
          })) as { spaceId?: string; tabId?: string; paneId?: string } | null;
          if (result?.spaceId) {
            const skey = spaceKey(machine, result.spaceId);
            this.updateView((view) => {
              view.activeSpace = skey;
              if (result.tabId) view.spaces[skey] = result.tabId;
              if (result.tabId && result.paneId) view.focused[tabKeyOf(skey, result.tabId)] = result.paneId;
              if (result.tabId) view.zoomed[tabKeyOf(skey, result.tabId)] = null;
              return view;
            });
            this.focusActiveTerminal();
          }
          break;
        }
        case 'space.close': {
          if (!spaceEntry) return;
          await this.bridge.action('space.close', {
            machine: spaceEntry.machine,
            spaceId: spaceEntry.space.id,
          });
          this.updateView((view) => {
            delete view.spaces[spaceEntry.key];
            if (view.activeSpace === spaceEntry.key) view.activeSpace = null;
            return view;
          });
          break;
        }
        case 'space.select': {
          const n = Number(arg);
          const entries = listSpaces(this.state.world);
          if (Number.isInteger(n) && n >= 1 && n <= entries.length) {
            const target = entries[n - 1];
            if (target) this.selectSpace(target.key);
          }
          break;
        }
        case 'space.next':
        case 'space.prev': {
          const entries = listSpaces(this.state.world);
          if (!entries.length) return;
          const idx = Math.max(
            0,
            entries.findIndex((e) => e.key === spaceEntry?.key),
          );
          const next = entries[(idx + (name === 'space.next' ? 1 : -1) + entries.length) % entries.length];
          if (next) this.selectSpace(next.key);
          break;
        }
        case 'tab.new': {
          if (!spaceEntry) return;
          const result = (await this.bridge.action('tab.new', {
            machine: spaceEntry.machine,
            spaceId: spaceEntry.space.id,
            folder: spaceEntry.space.folder || undefined,
          })) as { tabId?: string; paneId?: string } | null;
          if (result?.tabId) {
            const key = tabKeyOf(spaceEntry.key, result.tabId);
            this.updateView((view) => {
              view.activeSpace = spaceEntry.key;
              view.spaces[spaceEntry.key] = result.tabId!;
              if (result.paneId) view.focused[key] = result.paneId;
              view.zoomed[key] = null;
              return view;
            });
            this.focusActiveTerminal();
          }
          break;
        }
        case 'tab.close': {
          if (!spaceEntry || !tabEntry) return;
          await this.bridge.action('tab.close', {
            machine: machine ?? null,
            spaceId: spaceEntry.space.id,
            tabId: tabEntry.tab.id,
          });
          this.updateView((view) => {
            if (view.spaces[spaceEntry.key] === tabEntry.tab.id) delete view.spaces[spaceEntry.key];
            delete view.focused[tabEntry.tabKey];
            delete view.zoomed[tabEntry.tabKey];
            return view;
          });
          break;
        }
        case 'tab.select': {
          if (!spaceEntry) return;
          const tabs = listTabs(spaceEntry);
          const n = Number(arg);
          if (Number.isInteger(n) && n >= 1 && n <= tabs.length) {
            const target = tabs[n - 1];
            if (target) this.selectTab(spaceEntry.key, target.tab.id);
          }
          break;
        }
        case 'tab.next':
        case 'tab.prev': {
          if (!spaceEntry) return;
          const tabs = listTabs(spaceEntry);
          if (!tabs.length) return;
          const idx = Math.max(
            0,
            tabs.findIndex((t) => t.tab.id === tabEntry?.tab.id),
          );
          const next = tabs[(idx + (name === 'tab.next' ? 1 : -1) + tabs.length) % tabs.length];
          if (next) this.selectTab(spaceEntry.key, next.tab.id);
          break;
        }
        case 'pane.split': {
          if (!spaceEntry || !tabEntry || !pane) return;
          const direction = arg === 'down' ? 'down' : 'right';
          const requestedArgv =
            args && typeof args === 'object' && 'argv' in args ? args.argv : undefined;
          const argv = Array.isArray(requestedArgv)
            ? requestedArgv.filter((item): item is string => typeof item === 'string')
            : undefined;
          const result = (await this.bridge.action('pane.split', {
            machine: machine ?? null,
            spaceId: spaceEntry.space.id,
            tabId: tabEntry.tab.id,
            paneId: pane.id,
            direction,
            ...(argv && argv.length > 0 ? { argv } : {}),
          })) as { paneId?: string } | null;
          if (result?.paneId) {
            this.updateView((view) => {
              view.focused[tabEntry.tabKey] = result.paneId!;
              view.zoomed[tabEntry.tabKey] = null;
              return view;
            }, args && typeof args === 'object' && 'source' in args && args.source === 'pointer' ? 'pointer' : 'navigation');
            this.focusActiveTerminal();
          }
          break;
        }
        case 'pane.close': {
          if (!spaceEntry || !tabEntry || !pane) return;
          await this.bridge.action('pane.close', {
            machine: machine ?? null,
            spaceId: spaceEntry.space.id,
            tabId: tabEntry.tab.id,
            paneId: pane.id,
          });
          this.updateView((view) => {
            if (view.focused[tabEntry.tabKey] === pane.id) delete view.focused[tabEntry.tabKey];
            if (view.zoomed[tabEntry.tabKey] === pane.id) view.zoomed[tabEntry.tabKey] = null;
            return view;
          });
          break;
        }
        case 'pane.zoom': {
          if (!spaceEntry || !tabEntry || !pane) return;
          this.toggleZoom(spaceEntry.key, tabEntry.tab.id, pane.id);
          break;
        }
        case 'pane.go': {
          if (!tabEntry || !pane) return;
          if (!['left', 'right', 'up', 'down'].includes(arg)) return;
          const neighbor = this.neighborPane(
            tabEntry.tabKey,
            pane.id,
            arg as 'left' | 'right' | 'up' | 'down',
          );
          if (neighbor) this.focusPane(tabEntry.spaceKey, tabEntry.tab.id, neighbor, true);
          break;
        }
        case 'pane.swap': {
          if (!spaceEntry || !tabEntry || !pane) return;
          if (!['left', 'right', 'up', 'down'].includes(arg)) return;
          const neighbor = this.neighborPane(
            tabEntry.tabKey,
            pane.id,
            arg as 'left' | 'right' | 'up' | 'down',
          );
          if (!neighbor) return;
          this.updateView((view) => {
            const raw = view.layoutOps;
            const all: Record<string, LocalPaneOp[]> =
              raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
            const list = Array.isArray(all[tabEntry.tabKey]) ? [...all[tabEntry.tabKey]!] : [];
            list.push({ type: 'swap', a: pane.id, b: neighbor });
            all[tabEntry.tabKey] = list;
            view.layoutOps = all;
            return view;
          });
          break;
        }
        case 'sidebar.toggle': {
          await this.setSettings({ sidebarCollapsed: !this.state.settings.sidebarCollapsed });
          break;
        }
        case 'terminal.copy': {
          const owner = this.manager.getSelectionOwner();
          const target = owner ?? activeAddress;
          if (!target) return;
          const result = await this.manager.copySelection(target);
          if (result.copied) {
            this.addToast({ title: 'Copied to clipboard', tone: 'success' });
          } else if (result.reason === 'failed') {
            this.addToast({
              title: 'Copy failed',
              body: 'The clipboard write was rejected.',
              tone: 'error',
            });
          }
          break;
        }
        case 'terminal.select_all': {
          const owner = this.manager.getSelectionOwner();
          const target = owner ?? activeAddress;
          if (!target) return;
          const ok = await this.manager.selectAll(target);
          if (!ok) {
            this.addToast({
              title: 'Select All unavailable',
              body: 'The terminal selection could not be prepared.',
              tone: 'warning',
            });
          }
          break;
        }
        case 'terminal.paste': {
          if (!activeAddress) return;
          await this.bridge.action('terminal.paste', { address: activeAddress });
          break;
        }
        case 'terminal.paste_image': {
          if (!activeAddress) return;
          await this.bridge.action('terminal.paste_image', { address: activeAddress });
          break;
        }
        case 'terminal.reattach': {
          if (!activeAddress) return;
          const ok = await this.manager.freshReattach(activeAddress);
          this.addToast({
            title: ok ? 'Reattached terminal' : 'Reattach unavailable',
            body: ok ? `Fresh viewer attached to ${activeAddress}` : 'Focused pane is not mounted',
            tone: ok ? 'success' : 'warning',
          });
          break;
        }
        case 'app.palette':
          this.setOverlay(this.state.overlay === 'palette' ? null : 'palette');
          break;
        case 'app.settings': {
          const current = this.state.overlay;
          this.setOverlay(
            current === 'settings' || (current?.startsWith('settings:') ?? false) ? null : 'settings',
          );
          break;
        }
        case 'app.help': {
          const current = this.state.overlay;
          this.setOverlay(current === 'settings:keys' ? null : 'settings:keys');
          break;
        }
        case 'app.zoom_in': {
          const current = typeof this.state.settings.zoom === 'number' ? this.state.settings.zoom : 1;
          await this.setSettings({ zoom: Math.min(1.6, Math.round((current + 0.1) * 100) / 100) });
          break;
        }
        case 'app.zoom_out': {
          const current = typeof this.state.settings.zoom === 'number' ? this.state.settings.zoom : 1;
          await this.setSettings({ zoom: Math.max(0.7, Math.round((current - 0.1) * 100) / 100) });
          break;
        }
        case 'app.zoom_reset':
          await this.setSettings({ zoom: 1 });
          break;
        case 'layout.switch': {
          if (!arg) return;
          const layouts = this.getEnabledLayouts();
          const target = layouts.find((l) => l.id === arg);
          if (!target) throw new Error(`layout not available: ${arg}`);
          await this.setSettings({ layout: target.id });
          this.setOverlay(null);
          break;
        }
        case 'theme.select': {
          if (!arg) return;
          const themes = this.getEnabledThemes();
          const target = themes.find((t) => t.id === arg);
          if (!target) throw new Error(`theme not available: ${arg}`);
          await this.setSettings({ theme: target.id });
          break;
        }
        case 'mod.reload':
          await this.refreshMods();
          break;
        case 'mod.open':
          await this.bridge.openFolder('userMods');
          break;
        default:
          throw new Error(`unknown action: ${actionString}`);
      }
    } catch (e) {
      this.addToast({ title: `Action failed: ${name}`, body: messageOf(e), tone: 'error' });
    }
  }

  getDiagnosticsSummary(): Array<{ path: string; message: string }> {
    const out: Array<{ path: string; message: string }> = [];
    for (const err of this.state.mods.errors) out.push(err);
    for (const l of this.state.mods.layouts) {
      if (l.error) out.push({ path: l.file || l.id, message: l.error });
    }
    for (const p of this.state.mods.plugins) {
      if (p.error) out.push({ path: p.file || p.id, message: p.error });
    }
    for (const [id, message] of Object.entries(this.state.pluginErrors)) out.push({ path: id, message });
    if (this.state.layout?.error) out.push({ path: this.state.layout.id, message: this.state.layout.error });
    return out;
  }

  parseSpaceKey = parseSpaceKey;
  resolveActiveTab = resolveActiveTab;
}
