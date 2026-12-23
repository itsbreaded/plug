import { allowsNotification, notificationDefaults } from '../../../shared/notification-preferences';
import { notificationTone, pluginNotificationKey } from '../../../shared/notification-sounds';
import { playTone } from './notification-audio';
import { closeTarget } from '../../../shared/close-target';
import { reconcilePaneSlots } from './pane-slots';
import { HtmlViewsRegistry } from './html-views';
import type {
  BootstrapInfo,
  KeyMap,
  LayoutNode,
  LocalPaneOp,
  LocalView,
  ModMeta,
  ModSnapshot,
  PluginCommand,
  PluginContext,
  PluginHost,
  PluginMenuItem,
  LayoutPluginApi,
  DeliveredNotification,
  NotificationEvent,
  NotificationKey,
  PluginModule,
  ResolvedMenuAction,
  PluginPanel,
  PluginPanelItem,
  PluginView,
  PluginPlacement,
  PluginReloadResult,
  PluginSettingsField,
  PluginViewRef,
  WorkspacePane,
  WorkspacePlacement,
  Settings,
  ThemeAdjustments,
  ThemeTokens,
  TerminalInfo,
  TerminalOutputEvent,
  ToastMessage,
  WorldSnapshot,
} from '@plug/sdk';
import type { ComponentType } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { AppUpdateStatus, HostOperation, PluginDiagnostic, SecretRequest, ViewSelection } from '../../../shared/bridge';
import { notificationTarget } from '../../../shared/notification-target';
import { PluginHistory } from './plugin-history';
import { AutomationError } from '../../../shared/automation-error';
import { checkAgent, record as isAutomationRecord, validate, type CopyRequest, type RendererCall, type Target, type Schema } from '../../../shared/automation';
import { TerminalManager } from '../terminal/terminal-manager';
import type { LayoutApi, LayoutAppearance } from './api';
import { directions, neighbor, parseArrangement, type Direction, type PaneRect } from './automation-layout';
import { PluginLifetime, waitForPluginRetirement } from './plugin-lifetime';
import { openPluginProcess } from './plugin-process';
import { themeAdjustments } from '../../../shared/theme-adjustments';
import { applyTheme, FALLBACK_THEME, shiftThemeHue, validateTheme } from './theme';
import { pluginWindows } from './plugin-windows';
import {
  type ActiveContext,
  type SpaceEntry,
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
  pluginSlots?: string[];
}

type LayoutAutomation = {
  inputBoundary?: (address: string, key: 'Home' | 'End') => string | undefined;
  workspacePane?: WorkspacePane;
  paneInput?: (target: Target, rightClick: string) => boolean;
  agentView?: (method: string, params: Record<string, unknown>, signal?: AbortSignal) => unknown;
  effectiveArrangement?: (root: LayoutNode, tabKey: string, view: LocalView) => LayoutNode;
  paneRects?: (tabKey: string) => PaneRect[];
};

export interface UiToast extends ToastMessage {
  desktop?: boolean;
  preview?: boolean;
  delivered?: boolean;
  category?: NotificationKey;
  count?: number;
  terminalEvent?: NotificationEvent;
  id: string;
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}

export interface KernelState {
  /** Transient request identity also distinguishes repeated jumps to the same pane. */
  paneFocusRequest?: { source: 'navigation' | 'pointer' | 'cancel' };
  ready: boolean;
  notificationFocus: number;
  notificationHelper?: TerminalInfo | null;
  fatalError: string | null;
  info: BootstrapInfo | null;
  world: WorldSnapshot;
  settings: Settings;
  keys: KeyMap;
  view: LocalView;
  mods: ModSnapshot;
  previewBackgrounds?: Settings['terminalBackgrounds'];
  layoutBackground?: ThemeTokens['terminalBackground'];
  theme: ThemeTokens;
  themeId: string;
  backgroundSource: 'plain' | 'loading' | 'unavailable' | 'gradient' | 'image';
  followingBackground: boolean;
  themeHue: number;
  themeAdjustments: ThemeAdjustments;
  layout: LayoutState | null;
  layoutPreview?: { Component: ComponentType; close(): void; theme?: ThemeTokens; owner: string };
  overlay: string | null;
  pluginErrors: Record<string, string>;
  pluginRevision: number;
  toasts: UiToast[];
  appUpdate: AppUpdateStatus | null;
  logs: Array<Record<string, unknown>>;
}

interface LoadedPlugin {
  id: string;
  url: string;
  meta: ModMeta;
  module: PluginModule;
  ctx: PluginContext;
  controller: AbortController;
  lifetime: PluginLifetime;
  redact(message: string): string;
}

interface PaletteItem {
  key?: string;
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
  notifications: notificationDefaults,
  disabledMods: [],
};

const DEFAULT_VIEW: LocalView = {
  activeSpace: null,
  spaces: {},
  focused: {},
  zoomed: {},
  weights: {},
  previousFocused: {},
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

function pluginFields(settings: Settings, id: string): Record<string, unknown> {
  const all = settings.pluginSettings;
  const fields = all && typeof all === 'object' && !Array.isArray(all) && Object.hasOwn(all, id)
    ? (all as Record<string, unknown>)[id] : undefined;
  return fields && typeof fields === 'object' && !Array.isArray(fields) ? fields as Record<string, unknown> : {};
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function viewWeight(view: LocalView, tabKeyValue: string, nodeId: string): number | undefined {
  const value = view.weights[`${tabKeyValue}:${nodeId}`];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function arrangementTree(node: LayoutNode, tabKey: string, view: LocalView): unknown {
  const weight = viewWeight(view, tabKey, node.id) ?? node.size?.weight ?? 1;
  return node.type === 'block' ? { paneId: node.id, weight } :
    { id: node.id, axis: node.type, weight, children: node.children.map(child => arrangementTree(child, tabKey, view)) };
}

function swapWeightKeys(view: LocalView, tabKeyValue: string, first: string, second: string): void {
  const keyA = `${tabKeyValue}:${first}`;
  const keyB = `${tabKeyValue}:${second}`;
  const a = view.weights[keyA];
  const b = view.weights[keyB];
  if (b === undefined) delete view.weights[keyA];
  else view.weights[keyA] = b;
  if (a === undefined) delete view.weights[keyB];
  else view.weights[keyB] = a;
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
  if (typeof record.provideMenu === 'function') module.provideMenu = record.provideMenu as PluginModule['provideMenu'];
  if (record.notifications !== undefined) {
    if (!Array.isArray(record.notifications)) throw Error('notifications must be an array');
    const ids = new Set<string>();
    module.notifications = record.notifications.map(item => {
      if (typeof item?.id !== 'string' || !item.id.trim() || /\p{Surrogate}/u.test(item.id) || ids.has(item.id) ||
          typeof item.label !== 'string' || !item.label.trim()) {
        throw Error('Each notification needs a unique id and a label');
      }
      ids.add(item.id);
      return { id: item.id, label: item.label.trim() };
    });
  }
  if (record.activate !== undefined) {
    if (typeof record.activate !== 'function') throw new Error('activate must be a function');
    module.activate = record.activate as PluginModule['activate'];
  }
  if (record.start !== undefined) {
    if (typeof record.start !== 'function') throw new Error('start must be a function');
    module.start = record.start as PluginModule['start'];
  }
  if (record.cleanupTimeoutMs !== undefined) {
    if (typeof record.cleanupTimeoutMs !== 'number' || !Number.isSafeInteger(record.cleanupTimeoutMs) ||
      record.cleanupTimeoutMs < 1 || record.cleanupTimeoutMs > 2_147_483_647)
      throw new Error('cleanupTimeoutMs must be a positive timer duration in milliseconds');
    module.cleanupTimeoutMs = record.cleanupTimeoutMs;
  }
  if (record.rollbackOnStartFailure !== undefined) {
    if (typeof record.rollbackOnStartFailure !== 'boolean')
      throw new Error('rollbackOnStartFailure must be a boolean');
    module.rollbackOnStartFailure = record.rollbackOnStartFailure;
  }
  if (typeof record.title === 'string') module.title = record.title;
  if (typeof record.description === 'string') module.description = record.description;
  if (record.commands && typeof record.commands === 'object' && !Array.isArray(record.commands)) {
    const commands: Record<string, PluginCommand> = Object.create(null);
    for (const [key, value] of Object.entries(record.commands as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const cmd = { ...value } as Record<string, unknown>;
      if (typeof cmd.run !== 'function') continue;
      commands[key] = {
        title: typeof cmd.title === 'string' ? cmd.title : key,
        run: cmd.run as PluginCommand['run'],
      };
      if (typeof cmd.enabledBySetting === 'string') commands[key].enabledBySetting = cmd.enabledBySetting;
      const advertisement = cmd.automation;
      if (isAutomationRecord(advertisement) && typeof advertisement.description === 'string' &&
        [null, 'space', 'tab', 'pane'].includes(advertisement.target as string | null) &&
        Array.isArray(advertisement.effects) && advertisement.effects.every((effect) => typeof effect === 'string') &&
        isAutomationRecord(advertisement.input) && isAutomationRecord(advertisement.output)) {
        commands[key].automation = structuredClone(advertisement) as PluginCommand['automation'];
      }
    }
    module.commands = commands;
  }
  if (record.linkHandlers !== undefined) {
    if (!Array.isArray(record.linkHandlers)) throw new Error('Expected an array of link handlers');
    const ids = new Set<string>();
    module.linkHandlers = record.linkHandlers.map(handler => {
      const { id, pattern, command } = handler ?? {};
      if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new Error('Expected a unique link handler ID');
      if (!(pattern instanceof RegExp) || pattern.global || pattern.sticky)
        throw new Error('Link handler patterns must be non-stateful regular expressions');
      if (typeof command !== 'string' || module.commands?.[command]?.automation?.target !== 'pane')
        throw new Error('Link handler requires an advertised pane command');
      ids.add(id);
      return { id, pattern: new RegExp(pattern.source, pattern.flags), command };
    });
  }
  if (Array.isArray(record.palette)) {
    module.palette = record.palette
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
      .filter((p) => typeof p.title === 'string' && typeof p.command === 'string')
      .map((p) => ({
        title: p.title as string,
        command: p.command as string,
        args: p.args === undefined ? undefined : JSON.parse(JSON.stringify(p.args)),
        words: typeof p.words === 'string' ? p.words : undefined,
      }));
  }
  if (record.panels && typeof record.panels === 'object' && !Array.isArray(record.panels)) {
    const panels: Record<string, PluginPanel> = Object.create(null);
    for (const [id, value] of Object.entries(record.panels as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const panel = { ...value } as Record<string, unknown>;
      if (typeof panel.render !== 'function') continue;
      panels[id] = {
        slot: typeof panel.slot === 'string' ? panel.slot : id,
        title: typeof panel.title === 'string' ? panel.title : undefined,
        searchIcon: typeof panel.searchIcon === 'string' ? panel.searchIcon : undefined,
        unframed: panel.unframed === true,
        keepMounted: panel.keepMounted === true,
        restoreOnStartup: typeof panel.restoreOnStartup === 'function' ? panel.restoreOnStartup as PluginPanel['restoreOnStartup'] : undefined,
        items: typeof panel.items === 'function' ? panel.items as PluginPanel['items'] : undefined,
        render: panel.render as PluginPanel['render'],
      } satisfies Record<keyof PluginPanel, unknown>;
    }
    module.panels = panels;
  }
  if (Array.isArray(record.menus)) {
    module.menus = record.menus
      .filter((item): item is PluginMenuItem => !!item && typeof item === 'object' &&
        typeof item.target === 'string' && typeof item.title === 'string' && typeof item.command === 'string')
      .map(({ target, title, command, args }) => ({
        target, title, command, args: args === undefined ? undefined : JSON.parse(JSON.stringify(args)),
      }));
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
      if (typeof field.group === 'string') clean.group = field.group.trim();
      if (typeof field.description === 'string') clean.description = field.description;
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
  private selectionEpoch = 0;
  private missingPeerSelection?: { key: string; tab?: string; pane?: string; since: number; last: number; polls: number; filtered: boolean };
  getSelectionEpoch(): number { return this.selectionEpoch; }
  readonly bridge: typeof window.plug;
  readonly manager: TerminalManager;
  private state: KernelState;
  private readonly listeners = new Set<() => void>();
  private readonly titleListeners = new Map<string, Set<() => void>>();
  private readonly pendingTitles = new Map<string, string>();

  subscribeTitle(address: string, listener: () => void): () => void {
    const listeners = this.titleListeners.get(address) ?? new Set();
    this.titleListeners.set(address, listeners);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.titleListeners.delete(address);
    };
  }

  terminalTitle(address: string): string | null {
    return this.pendingTitles.get(address) ?? terminalForAddress(this.state.world, address)?.title ?? null;
  }
  private api: LayoutApi | null = null;
  private readonly loading = new Map<string, { url: string; controller: AbortController; completion?: Promise<void> }>();
  private readonly settingListeners = new Map<string, Set<(keys: readonly string[]) => void>>();
  private readonly noteListeners = new Set<(note: DeliveredNotification) => void>();
  private readonly plugins = new Map<string, LoadedPlugin>();
  private readonly htmlViews = new HtmlViewsRegistry();
  private readonly pluginHistory = new PluginHistory();
  private readonly workingPlugins = new Map<string, Pick<LoadedPlugin, 'meta' | 'module'>>();
  private readonly pluginErrors = new Map<string, string>();
  private readonly failedPlugins = new Map<string, string>();
  private readonly retiring = new Map<string, { done: Promise<void>; timeout?: number }>();
  private themeLoadedUrl = '';
  private baseTheme = FALLBACK_THEME;
  private backgroundPalette?: ThemeTokens;
  private readonly pendingThemeHues = new Map<string, { value: number; adjustments: ThemeAdjustments }>();
  private themeHueTimer: number | undefined;
  private savingThemeHue = false;
  private themeRequest = 0;
  private settingsRevision = 0;
  private layoutLoadSeq = 0;
  private layoutTarget = '';
  private viewPersistTimer: number | null = null;
  private worldUnsubs: Array<() => void> = [];
  private booted = false;
  private lastAutomationToast = -Infinity;
  private readonly toastTimers = new Map<string, { timer?: number; started: number; remaining: number }>();

  constructor(bridge: typeof window.plug = window.plug) {
    this.bridge = bridge;
    this.state = {
      ready: false,
      notificationFocus: 0,
      fatalError: null,
      info: null,
      world: clone(DEFAULT_WORLD),
      settings: clone(DEFAULT_SETTINGS),
      keys: clone(DEFAULT_KEYS),
      view: clone(DEFAULT_VIEW),
      mods: clone(DEFAULT_MODS),
      theme: FALLBACK_THEME,
      themeId: 'kernel-fallback',
      backgroundSource: 'plain',
      followingBackground: false,
      themeHue: 0,
      themeAdjustments: themeAdjustments(null),
      layout: null,
      overlay: null,
      pluginErrors: {},
      pluginRevision: 0,
      toasts: [],
      appUpdate: null,
      logs: [],
    };
    applyTheme(FALLBACK_THEME);
    this.manager = new TerminalManager({
      appearance: () => this.terminalAppearance(this.state.theme),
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

  private pluginPaneId: string | null = null;

  private patch(partial: Partial<KernelState>): void {
    if (partial.overlay !== undefined && partial.overlay !== this.state.overlay) {
      this.pluginPaneId = partial.overlay?.startsWith('plugin:') ? 'overlay-' + crypto.randomUUID() : null;
    }
    this.state = { ...this.state, ...partial };
    if (partial.settings || partial.pluginRevision !== undefined) this.publishCommandChanges();
    this.emit();
  }

  addToast(input: Omit<UiToast, 'id'> & { id?: string }): string {
    const id = input.id || `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (this.state.toasts.some((t) => t.id === id)) return id;
    const prefs = this.state.settings.notifications;
    const toast: UiToast = { ...input, id, tone: input.tone || 'info' };
    const duplicate = this.state.toasts.find(t => toast.preview ? t.preview :
      prefs.group && toast.delivered && t.delivered && t.category === toast.category &&
      t.desktop === toast.desktop && t.title === toast.title && t.body === toast.body && t.tone === toast.tone &&
      t.terminalAddress === toast.terminalAddress && t.terminalCreatedMs === toast.terminalCreatedMs &&
      t.terminalOrigin?.coreId === toast.terminalOrigin?.coreId && t.terminalOrigin?.peerId === toast.terminalOrigin?.peerId);
    if (duplicate) {
      if (!toast.preview) toast.count = (duplicate.count ?? 1) + 1;
      this.dismissToast(duplicate.id);
    }
    const stack = this.state.toasts.filter(t => !!t.desktop === !!toast.desktop);
    if (stack.length >= prefs.limit) {
      // A displaced persistent alert returns when room becomes available.
      const oldest = stack.find(t => this.toastTimers.has(t.id));
      if (oldest) this.dismissToast(oldest.id);
    }
    if (!prefs.sticky || toast.category !== 'blocked') {
      this.toastTimers.set(id, { started: 0, remaining: prefs.duration * 1000 });
      this.pauseToast(id, false);
    }
    this.patch({ toasts: [...this.state.toasts, toast] });
    return id;
  }

  pauseToast(id: string, paused: boolean): void {
    const clock = this.toastTimers.get(id);
    if (!clock) return;
    if (paused && clock.timer !== undefined) {
      window.clearTimeout(clock.timer);
      clock.remaining -= performance.now() - clock.started;
      clock.timer = undefined;
    } else if (!paused && clock.timer === undefined) {
      clock.started = performance.now();
      clock.timer = window.setTimeout(() => this.dismissToast(id), clock.remaining);
    }
  }

  dismissToast(id: string): void {
    window.clearTimeout(this.toastTimers.get(id)?.timer);
    this.toastTimers.delete(id);
    if (!this.state.toasts.some((t) => t.id === id)) return;
    this.patch({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  private dismissFocused(address: string | null) {
    if (!address || !this.state.settings.notifications.dismissFocus) return;
    for (const toast of this.state.toasts) {
      if (toast.delivered && toast.terminalAddress === address && notificationTarget(this.state.world, toast))
        this.dismissToast(toast.id);
    }
  }

  private returnNotifications() {
    const prefs = this.state.settings.notifications;
    this.dismissFocused(this.getActiveAddress());
    for (const t of this.state.toasts) {
      if (!t.desktop || t.preview) continue;
      if (!allowsNotification(prefs, 'inApp', t.category)) this.dismissToast(t.id);
      else this.pauseToast(t.id, false);
    }
    if (this.state.toasts.some(t => t.desktop && !t.preview))
      this.patch({ toasts: this.state.toasts.map(t => t.desktop && !t.preview ? { ...t, desktop: false } : t) });
  }

  activateNote(note: ToastMessage): void {
    if (note.terminalAddress) {
      const target = notificationTarget(this.state.world, note);
      const pane = target && findPaneByAddress(this.state.world, note.terminalAddress, this.getActiveContext());
      if (pane) {
        this.patch({ overlay: null, notificationHelper: null, notificationFocus: this.state.notificationFocus + 1 });
        const key = tabKeyOf(pane.spaceKey, pane.tabId);
        if (this.state.view.zoomed[key] && this.state.view.zoomed[key] !== pane.paneId) {
          this.updateView((view) => { view.zoomed[key] = null; return view; });
        }
        this.focusPane(pane.spaceKey, pane.tabId, pane.paneId, true);
      } else if (target?.parent) {
        this.patch({ overlay: null, notificationHelper: target, notificationFocus: this.state.notificationFocus + 1 });
      }
    }
    if (note.id) {
      this.dismissToast(note.id);
    }
  }

  private applyZoom(zoom: unknown): void {
    // WTerm writes DOMRect measurements back as CSS lengths. Page zoom keeps
    // those measurements in the same units as clientWidth and clientHeight.
    window.plug.setPageZoom(typeof zoom === 'number' ? zoom : 1);
  }

  async boot(): Promise<void> {
    if (this.booted) return;
    this.booted = true;
    let loadingView = true;
    let pendingWorld: WorldSnapshot | undefined;
    try {
      this.worldUnsubs.push(
        this.bridge.onAutomation(async (call, subscribeAbort) => {
          const controller = new AbortController();
          subscribeAbort(() => controller.abort());
          try { return { value: await this.automation(call, controller.signal) }; }
          catch (error) {
            if (error instanceof AutomationError) return { error: { code: error.code, message: error.message, details: error.details } };
            throw error;
          }
        }),
        this.bridge.onWorld((snapshot) => {
          if (loadingView) pendingWorld = snapshot;
          else this.handleWorldSnapshot(snapshot);
        }),
        this.bridge.onTerminalTitle(({ address, title }) => {
          this.pendingTitles.set(address, title);
          this.titleListeners.get(address)?.forEach(listener => listener());
        }),
        this.bridge.onMods((snapshot) => {
          void this.handleModsSnapshot(snapshot);
        }),
        this.bridge.onAppUpdate((appUpdate) => this.patch({ appUpdate })),
        this.bridge.onNotificationSound((name) => {
          const tone = notificationTone(name);
          if (tone) void playTone(tone, 'alert').catch(error => console.warn('Notification audio failed', error));
        }),
        this.bridge.onNote(({ note, desktop, viewing }) => {
          const prefs = this.state.settings.notifications;
          const category = note.source === 'plugin' ? pluginNotificationKey(note.pluginId, note.event) : note.event;
          const focused = note.terminalAddress && note.terminalAddress === this.getActiveAddress();
          if (category !== 'show' && (desktop || (viewing && (!focused || prefs.focused) &&
              allowsNotification(prefs, 'inApp', category)))) {
            this.addToast({ ...note, delivered: true, category, desktop,
              terminalEvent: note.source === 'terminal' ? note.event : undefined });
          }
          for (const listener of this.noteListeners) listener(note);
        }),
        this.bridge.onNotificationFocus(() => this.returnNotifications()),
        this.bridge.onStreamClosed((event) => {
          // manager already listens directly; nothing else required here.
          void event;
        }),
        this.bridge.onLog((entry) => {
          this.pluginHistory.lifecycle(entry);
          this.patch({ logs: [...this.state.logs.slice(-199), entry] });
        }),
      );
      const [info, world, settings, keys, view, mods, appUpdate] = await Promise.all([
        this.bridge.info(),
        this.bridge.getWorld(),
        this.bridge.getSettings(),
        this.bridge.getKeys(),
        this.bridge.getView(),
        this.bridge.getMods(),
        this.bridge.getAppUpdate(),
      ]);
      this.state = {
        ...this.state,
        info,
        settings,
        keys,
        view,
        mods,
        appUpdate: this.state.appUpdate ?? appUpdate,
      };
      this.applyZoom(settings.zoom);
      loadingView = false;
      this.handleWorldSnapshot(pendingWorld && pendingWorld.updatedAt >= world.updatedAt ? pendingWorld : world);
      await this.reconcileTheme();
      this.reconcilePlugins();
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
    for (const load of this.loading.values()) load.controller.abort();
    this.loading.clear();
    for (const plugin of this.plugins.values()) this.stopPlugin(plugin);
    this.plugins.clear();
    this.workingPlugins.clear();
    for (const unsub of this.worldUnsubs) unsub();
    this.worldUnsubs = [];
    for (const clock of this.toastTimers.values()) window.clearTimeout(clock.timer);
    this.toastTimers.clear();
    if (this.viewPersistTimer !== null) this.scheduleViewPersist();
    this.manager.dispose();
  }

  handleWorldSnapshot(snapshot: WorldSnapshot): void {
    // Full snapshots already include the latest events merged by WorldService.
    this.pendingTitles.clear();
    const previousWorld = this.state.world;
    const previous = this.getActiveContext();
    const previousAddress = previous.address;
    const view = clone(this.state.view);
    let viewChanged = false;
    const oldTabs = new Map(
      listSpaces(previousWorld)
        .flatMap(listTabs)
        .map((tab) => [tab.tabKey, tab]),
    );
    const activeTab = previous.tabEntry?.tabKey;
    const hadFocus = document.activeElement?.closest('.plug-terminal-wrap') != null;
    let refocus = false;
    const liveTabKeys = new Set<string>();
    const spaces = listSpaces(snapshot);
    // The first Space and Tab can be active before the user has made a selection.
    // Pin those defaults only when a shared reorder would switch the current terminal.
    if (snapshot.connected && previous.spaceEntry && previous.tabEntry) {
      const current = spaces.find(entry => entry.key === previous.spaceEntry?.key);
      if (current && !current.doc.error && (!view.activeSpace || view.activeSpace === current.key)) {
        if (!view.activeSpace && current.index !== 0) {
          view.activeSpace = current.key;
          viewChanged = true;
        }
        const id = previous.tabEntry.tab.id;
        if (!view.spaces[current.key] && current.space.tabs.findIndex(tab => tab.id === id) > 0) {
          view.spaces[current.key] = id;
          viewChanged = true;
        }
      }
    }
    // A remote terminal list can briefly omit a live pane even when doc.get
    // succeeds. Wait for consistent polls before committing a different target.
    // Still publish the real world immediately, with no terminal input target.
    const selectedKey = view.activeSpace ?? previous.spaceEntry?.key;
    const pending = this.missingPeerSelection;
    this.missingPeerSelection = undefined;
    const selectedMachine = selectedKey && parseSpaceKey(selectedKey).machine;
    if (selectedKey && selectedMachine) {
      const entry = spaces.find(item => item.key === selectedKey);
      const tab = view.spaces[selectedKey] ?? pending?.tab ?? previous.tabEntry?.tab.id;
      const pane = (tab && view.focused[tabKeyOf(selectedKey, tab)]) ?? pending?.pane ?? previous.pane?.id;
      const omitted = entry?.space.omitted?.some(([t, p]) => t === tab && p === pane);
      if (!entry || omitted) {
        const doc = snapshot.connected && snapshot.docs.find(d => d.machine === selectedMachine && !d.error);
        const filtered = !!(omitted || (doc && doc.omittedSpaces?.includes(parseSpaceKey(selectedKey).spaceId)));
        // Terminal events can republish an old document. Count distinct polls,
        // restarting when the evidence changes or the peer stops responding.
        const last = doc ? doc.polledAt ?? snapshot.updatedAt : 0;
        const prior = pending?.key === selectedKey && pending.filtered === filtered &&
          pending.polls && last >= pending.last ? pending : undefined;
        const since = prior?.since ?? last;
        const polls = !doc ? 0 : prior ? prior.polls + Number(last > prior.last) : 1;
        if (polls < 3 || last - since < (filtered ? 30_000 : 3_000)) {
          this.missingPeerSelection = { key: selectedKey, tab, pane, since, last, polls, filtered };
          if (!view.activeSpace) {
            view.activeSpace = selectedKey;
            viewChanged = true;
          }
        }
      }
    }
    if (snapshot.connected && view.activeSpace && !this.missingPeerSelection &&
      !spaces.some(entry => entry.key === view.activeSpace)) {
      const { machine } = parseSpaceKey(view.activeSpace);
      if (snapshot.docs.some(doc => doc.machine === machine && !doc.error)) {
        const fallback = spaces.find(entry => entry.key === view.previousSpace)
          ?? spaces.find(entry => entry.machine === machine && entry.space.tabs.length)
          ?? spaces.find(entry => entry.space.tabs.length) ?? spaces[0];
        view.activeSpace = fallback?.key ?? null;
        viewChanged = true;
      }
    }
    for (const entry of spaces) {
      if (this.missingPeerSelection?.key === entry.key) continue;
      const selected = view.spaces[entry.key];
      if (selected && !entry.space.tabs.some(tab => tab.id === selected)) {
        const previous = view.previousTabs?.[entry.key];
        const next = entry.space.tabs.find(tab => tab.id === previous) ?? entry.space.tabs[0];
        if (next) view.spaces[entry.key] = next.id;
        else delete view.spaces[entry.key];
        viewChanged = true;
      }
      for (const tab of listTabs(entry)) {
        const key = tab.tabKey;
        liveTabKeys.add(key);
        const oldTab = oldTabs.get(key);
        if (oldTab && reconcilePaneSlots(view, key, oldTab.tab.root, tab.tab.root)) {
          viewChanged = true;
          if (key === activeTab && hadFocus) refocus = true;
        }
        const panes = listPanes(tab.tab.root);
        const focusedId = view.focused[key];
        if (focusedId && !panes.some((p) => p.id === focusedId)) {
          const oldPanes = oldTab ? listPanes(oldTab.tab.root) : [];
          const closingIndex = oldPanes.findIndex((p) => p.id === focusedId);
          const history = view.previousFocused?.[key];
          let next: string | null =
            history && history !== focusedId && panes.some((p) => p.id === history) ? history : null;
          if (!next && oldPanes.length > 1) {
            const neighbor =
              oldPanes[closingIndex + 1]?.id ??
              (closingIndex > 0 ? oldPanes[closingIndex - 1]?.id : undefined);
            if (neighbor && panes.some((p) => p.id === neighbor)) next = neighbor;
          }
          if (!next) next = panes[0]?.id ?? null;
          if (next) view.focused[key] = next;
          else delete view.focused[key];
          if (view.previousFocused) delete view.previousFocused[key];
          viewChanged = true;
        }
        const zoomedId = view.zoomed[key];
        if (zoomedId && !panes.some((p) => p.id === zoomedId)) {
          view.zoomed[key] = null;
          viewChanged = true;
        }
      }
    }
    // A missing machine snapshot can be temporary. Retire local geometry only
    // when the same machine reports a document without a previously known tab.
    for (const space of listSpaces(previousWorld)) {
      if (space.key === this.missingPeerSelection?.key || !snapshot.connected ||
        !snapshot.docs.some((doc) => doc.machine === space.machine && !doc.error))
        continue;
      for (const { tabKey } of listTabs(space)) {
        if (liveTabKeys.has(tabKey)) continue;
        delete view.focused[tabKey];
        delete view.zoomed[tabKey];
        delete view.previousFocused?.[tabKey];
        delete view.layoutOps?.[tabKey];
        delete view.layoutOverrides?.[tabKey];
        for (const key of Object.keys(view.weights)) {
          if (key.startsWith(tabKey + ':')) delete view.weights[key];
        }
        viewChanged = true;
      }
    }
    this.manager.updateWorld(snapshot, this.missingPeerSelection?.filtered ? selectedMachine : null);
    if (viewChanged) {
      this.state = { ...this.state, world: snapshot, view };
      this.emit();
      this.scheduleViewPersist();
    } else {
      this.patch({ world: snapshot });
    }
    for (const listeners of this.titleListeners.values()) listeners.forEach(listener => listener());
    const nextAddress = this.getActiveAddress();
    if (previousAddress !== nextAddress && document.hasFocus()) this.dismissFocused(nextAddress);
    if (previousAddress && previousAddress !== nextAddress) {
      this.manager.clearSelection(previousAddress);
    }
    if (nextAddress && (previousAddress !== nextAddress || refocus)) {
      this.focusActiveTerminal();
    }
  }

  async handleModsSnapshot(snapshot: ModSnapshot): Promise<void> {
    if (snapshot.revision <= this.state.mods.revision) return;
    this.patch({ mods: snapshot });
    this.reconcilePlugins();
    await this.reconcileTheme();
    await this.reconcileLayout();
  }

  private suggestion?: LayoutAppearance;
  private fontRequest = 0;
  private layoutCommands = new Map<string, { run: () => void; shortcut?: string }>();

  registerLayoutCommand(name: string, run: () => void, shortcut?: string): () => void {
    const command = { run, shortcut };
    this.layoutCommands.set(name, command);
    return () => {
      if (this.layoutCommands.get(name) === command) this.layoutCommands.delete(name);
    };
  }

  layoutShortcut(chord: string): (() => void) | undefined {
    const section = this.state.keys[`layout:${this.state.layout?.id}`];
    if (section && Object.hasOwn(section, chord)) return this.layoutCommands.get(section[chord]!)?.run;
    for (const [name, command] of this.layoutCommands) {
      if (command.shortcut === chord && !Object.values(section ?? {}).includes(name)) return command.run;
    }
    return undefined;
  }

  suggestAppearance(options: LayoutAppearance): () => void {
    this.suggestion = options;
    this.refreshAppearance();
    // A replacement effect installs its suggestion before cleanup can reset it.
    return () => queueMicrotask(() => {
      if (this.suggestion !== options) return;
      this.suggestion = undefined;
      this.refreshAppearance();
    });
  }

  private refreshAppearance(): void {
    void this.reconcileTheme();
    const layoutBackground = this.suggestion?.terminalBackground;
    if (layoutBackground !== this.state.layoutBackground) this.patch({ layoutBackground });
    this.syncTerminalTheme(this.state.theme);
    const request = ++this.fontRequest;
    const { fontFamily, fontSize } = this.terminalAppearance(this.state.theme);
    void document.fonts.load(`${fontSize}px ${fontFamily}`).then(
      () => { if (request === this.fontRequest) this.manager.applyFont(fontFamily, fontSize); },
      () => {
        if (request === this.fontRequest) this.manager.applyFont(this.state.settings.terminalFontFamily, fontSize);
      },
    );
  }

  private themeMeta(settings: Settings, mods: ModSnapshot): { meta: ModMeta | null; id: string } {
    const enabled = mods.themes.filter((t) => !t.error);
    const suggested = !settings.appearanceOverrides?.includes('theme') &&
      enabled.find(t => t.id === this.suggestion?.theme);
    const requested = suggested || enabled.find((t) => t.id === settings.theme);
    if (requested) return { meta: requested, id: requested.id };
    const dark = enabled.find((t) => t.id === 'dark');
    if (dark) return { meta: dark, id: dark.id };
    const first = enabled[0];
    return first ? { meta: first, id: first.id } : { meta: null, id: '' };
  }

  previewTerminalBackgrounds(previewBackgrounds: Settings['terminalBackgrounds']): void {
    this.patch({ previewBackgrounds });
  }

  setBackgroundPalette(source: KernelState['backgroundSource'], colors?: ThemeTokens): void {
    if (colors === this.backgroundPalette && source === this.state.backgroundSource) return;
    this.backgroundPalette = colors;
    this.applyThemeAppearance(this.baseTheme, this.state.themeId, source);
  }

  private applyThemeAppearance(base = this.baseTheme, id = this.state.themeId, source?: KernelState['backgroundSource']): void {
    const palette = this.state.settings.followTerminalBackground ? this.backgroundPalette : undefined;
    const followingBackground = !!palette;
    // The built-in artwork palette has its own adjustments. Keep the
    // selected theme ID for inherited artwork and the return to manual colors.
    const key = followingBackground ? 'terminal-background' : id;
    const saved = this.state.settings.themeHue ?? {};
    const savedHue = Object.hasOwn(saved, key) ? saved[key] ?? 0 : 0;
    const pending = this.pendingThemeHues.get(key);
    const fallback = id === 'kernel-fallback';
    const hue = fallback ? 0 : pending?.value ?? savedHue;
    const adjustments = pending?.adjustments ?? themeAdjustments(fallback ? null : this.state.settings.themeAdjustments?.[key]);
    if (!source && followingBackground === this.state.followingBackground && base === this.baseTheme && id === this.state.themeId && hue === this.state.themeHue &&
        JSON.stringify(adjustments) === JSON.stringify(this.state.themeAdjustments)) return;
    this.baseTheme = base;
    const theme = shiftThemeHue(palette ? { ...palette, name: base.name,
      terminalBackground: base.terminalBackground } : base, hue, adjustments);
    applyTheme(theme);
    this.syncTerminalTheme(theme);
    this.patch({ theme, themeId: id, themeHue: hue, themeAdjustments: adjustments,
      followingBackground, backgroundSource: source ?? this.state.backgroundSource });
  }

  previewThemeHue(value: number | Partial<ThemeAdjustments>): void {
    const id = this.state.followingBackground ? 'terminal-background' : this.state.themeId;
    if (id === 'kernel-fallback') return;
    const degrees = typeof value === 'number' && Number.isFinite(value)
      ? Math.min(360, Math.max(0, Math.round(value))) : this.state.themeHue;
    const adjustments = typeof value === 'number' ? this.state.themeAdjustments
      : themeAdjustments({ ...this.state.themeAdjustments, ...value });
    this.pendingThemeHues.set(id, { value: degrees, adjustments });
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
      await this.setSettings({
        themeHue: Object.fromEntries([...pending].map(([id, draft]) => [id, draft.value])),
        themeAdjustments: Object.fromEntries([...pending].map(([id, draft]) => [id, draft.adjustments])),
      });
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

  private terminalAppearance(theme: ThemeTokens) {
    const { settings } = this.state;
    const options = this.suggestion;
    const overrides = settings.appearanceOverrides ?? [];
    const size = options?.fontSize;
    const opacity = options?.backgroundOpacity;
    const colors = overrides.includes('theme') ? undefined : options;
    return {
      fontFamily: !overrides.includes('terminalFontFamily') && options?.fontFamily || settings.terminalFontFamily,
      fontSize: !overrides.includes('terminalFontSize') && size && Number.isFinite(size)
        ? Math.min(64, Math.max(8, size)) : settings.terminalFontSize,
      theme: {
        background: colors?.background || theme.background,
        backgroundOpacity: opacity !== undefined && Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1,
        foreground: colors?.foreground || theme.foreground,
        cursor: colors?.cursor || theme.accent || theme.foreground,
        selectionBg: theme.selectionBg || `color-mix(in srgb, ${theme.accent || theme.foreground} 32%, transparent)`,
        palette: Array.isArray(theme.ansi) ? [...theme.ansi] : undefined,
      },
    };
  }

  private syncTerminalTheme(theme: ThemeTokens): void {
    this.manager.applyTheme(this.terminalAppearance(theme).theme);
  }

  async reconcileTheme(force = false): Promise<void> {
    // Even returning to the already applied theme supersedes pending loads.
    const request = ++this.themeRequest;
    const preview = this.state.layoutPreview;
    if (preview?.theme) {
      this.applyThemeAppearance(preview.theme, 'preview:' + preview.owner);
      return;
    }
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
      if (request !== this.themeRequest) return;
      const theme = validateTheme(raw);
      if (theme.name === undefined) theme.name = meta.title;
      this.themeLoadedUrl = meta.url;
      this.applyThemeAppearance(theme, id);
    } catch (e) {
      if (request !== this.themeRequest) return;
      const message = `Theme "${id}" failed: ${messageOf(e)}`;
      this.addToast({ title: 'Theme error', body: message, tone: 'error' });
      // Keep the previously working theme applied and roll the selection back so the UI
      // does not claim the broken theme is active.
      if (this.state.settings.theme === id) {
        const previous =
          this.state.themeId && this.state.themeId !== 'kernel-fallback' ? this.state.themeId : 'dark';
        try {
          const rolled = await this.bridge.setSettings({ theme: previous });
          if (request !== this.themeRequest) return;
          this.applySettingsWrite(rolled);
        } catch {}
      }
    }
  }

  private createPluginContext(
    meta: ModMeta,
    signal: AbortSignal,
    module: PluginModule,
    redact: (message: string) => string,
    sensitive: Set<string>,
    lifetime: PluginLifetime,
  ): PluginContext {
    const pluginId = meta.id;
    const instance = crypto.randomUUID();
    let refreshQueued = false;
    const api = this.api!;
    const call = async <K extends HostOperation['kind']>(
      operation: HostOperation & { kind: K },
      requestSignal?: AbortSignal,
    ): Promise<Awaited<ReturnType<PluginHost[K]>>> => {
      const active = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal;
      active.throwIfAborted();
      const id = crypto.randomUUID();
      const cancel = () => this.bridge.hostCancel(id);
      active.addEventListener('abort', cancel, { once: true });
      try {
        const result = await this.bridge.hostCall(id, operation);
        active.throwIfAborted();
        return result as Awaited<ReturnType<PluginHost[K]>>;
      } catch (error) {
        // IPC serializes remote errors. Preserve the caller's local abort reason.
        active.throwIfAborted();
        throw error;
      } finally {
        active.removeEventListener('abort', cancel);
      }
    };
    const secret = async (request: SecretRequest) => {
      signal.throwIfAborted();
      if (request.kind === 'set' && request.value) sensitive.add(request.value);
      const value = await this.bridge.pluginSecret(pluginId, request);
      signal.throwIfAborted();
      if (typeof value === 'string' && value) sensitive.add(value);
      return value;
    };
    const subscribe = <T>(
      attach: (listener: (value: T) => void) => () => void,
      callback: (value: T) => void | Promise<void>,
    ) => {
      signal.throwIfAborted();
      let subscribed = true;
      const unsubscribe = attach(value => {
        void Promise.resolve().then(() => {
          if (subscribed && !signal.aborted) return callback(value);
        }).catch(error => {
          if (!signal.aborted) this.pluginDiagnostic(meta, 'event', 'error', redact(messageOf(error)));
        });
      });
      const stop = () => {
        if (!subscribed) return;
        subscribed = false;
        signal.removeEventListener('abort', stop);
        unsubscribe();
      };
      signal.addEventListener('abort', stop, { once: true });
      return stop;
    };
    return {
      pluginId,
      packageDir: meta.file,
      onCleanup: (cleanup) => { signal.throwIfAborted(); lifetime.register(cleanup); },
      api: {
        getState: () => {
          signal.throwIfAborted();
          const { world, settings, view, theme } = this.state;
          return clone({ world, settings, view, theme });
        },
        userHome: () => { signal.throwIfAborted(); return api.info()?.userHome; },
        appHome: () => { signal.throwIfAborted(); return api.info()?.appHome; },
        isIsolated: () => { signal.throwIfAborted(); return api.info()?.isolated !== false; },
        selectSpace: (key) => { signal.throwIfAborted(); api.selectSpace(key); },
        spaceNew: (opts) => { signal.throwIfAborted(); return api.spaceNew(opts); },
        invokeCommand: (id, args, request) => {
          signal.throwIfAborted();
          return api.invokePluginCommand(pluginId, id, args, request ? AbortSignal.any([request, signal]) : signal);
        },
        listSpaces: () => {
          signal.throwIfAborted();
          const { world } = this.state;
          return clone(listSpaces(world).map((entry) => ({
            key: entry.key, machine: entry.machine, space: entry.space,
            terminals: listTabs(entry).flatMap(({ tab }) => listPanes(tab.root))
              .flatMap((pane) => terminalForAddress(world, paneAddress(entry.machine, pane)) ?? []),
          })));
        },
        getActiveAddress: () => { signal.throwIfAborted(); return api.getActiveAddress(); },
        locatePane: address => { signal.throwIfAborted(); return findPaneByAddress(this.state.world, address, this.getActiveContext()); },
        focusPane: (space, tab, pane) => { signal.throwIfAborted(); api.focusPane(space, tab, pane); },
        toggleZoom: (space, tab, pane) => { signal.throwIfAborted(); api.toggleZoom(space, tab, pane); },
        TerminalPreview: ({ address }) => {
          const world = api.useWorld();
          if (signal.aborted || !world.connected || findPaneByAddress(world, address) ||
              terminalForAddress(world, address)?.state !== 'live') return null;
          return api.React.createElement(api.TerminalPane, { address, active: true, transient: true });
        },
        useWorld: () => {
          const world = api.useWorld();
          return api.React.useMemo(() => clone(world), [world]);
        },
        useTheme: () => {
          const theme = api.useTheme();
          return api.React.useMemo(() => clone(theme), [theme]);
        },
        getPaletteItems: () => api.getPaletteItems().map((item) => ({
          ...item,
          run: async () => { signal.throwIfAborted(); await item.run(); },
        })),
        action: async (name, args) => { signal.throwIfAborted(); return api.action(name, args); },
        dispatchAction: async (name, args) => { signal.throwIfAborted(); await this.dispatchAction(name, args, signal); },
        bridge: {
          acceptsBracketedPaste: address => {
            signal.throwIfAborted();
            return this.manager.acceptsBracketedPaste(address);
          },
          writeClipboardText: async text => {
            signal.throwIfAborted();
            return this.bridge.writeClipboardText(text);
          },
          sendInput: async (address, bytes) => {
            signal.throwIfAborted();
            return this.bridge.sendInput(address, bytes);
          },
          onWorld: callback => subscribe<WorldSnapshot>(listener => this.bridge.onWorld(listener), callback),
        },
      },
      signal,
      React: api.React,
      html: api.html,
      createPortal,
      ...pluginWindows(pluginId, signal, () => this.state, this.subscribe, action => {
        void this.dispatchAction(action, undefined, signal);
      }),
      host: {
        pickDirectory: async (purpose = 'default', owner) => {
          if (owner?.closed) return null;
          const frame = owner && owner !== window ? owner.name : undefined;
          return call({ kind: 'pickDirectory', pluginId, purpose, frame });
        },
        openExternal: (url) => call({ kind: 'openExternal', url }),
        realpath: (path) => call({ kind: 'realpath', path }),
        readText: (path) => call({ kind: 'readText', path }),
        readTextIfExists: (path) => call({ kind: 'readTextIfExists', path }),
        writeText: (path, text) => call({ kind: 'writeText', path, text }),
        request: ({ signal: requestSignal, ...options }) => {
          for (const [name, value] of Object.entries(options.headers ?? {})) {
            if (/authorization|cookie|token|key/i.test(name) && value) {
              sensitive.add(value);
              const token = /^(?:Bearer|Basic)\s+(.+)$/i.exec(value)?.[1];
              if (token) sensitive.add(token);
            }
          }
          return call({ kind: 'request', options }, requestSignal);
        },
        run: (file, args = [], cwd, timeoutMs) => call({ kind: 'run', file, args, cwd, timeoutMs }),
        spawn: (file, args = [], options = {}) =>
          openPluginProcess(this.bridge.pluginProcess, signal, lifetime, instance, file, args, options.cwd),
      },
      terminal: {
        onOutput: (address, callback) => subscribe<TerminalOutputEvent>(
          listener => this.manager.onOutput(address, listener), callback),
        selection: (address) => { signal.throwIfAborted(); return this.manager.readSelection(address); },
        read: (address, options) => { signal.throwIfAborted(); return this.manager.readText(address, options); },
      },
      secrets: {
        get: async (name) => await secret({ kind: 'get', name }) as string | undefined,
        set: async (name, value) => { await secret({ kind: 'set', name, value }); },
        has: async (name) => await secret({ kind: 'has', name }) === true,
        delete: async (name) => { await secret({ kind: 'delete', name }); },
      },
      log: (message) => {
        signal.throwIfAborted();
        this.pluginDiagnostic(meta, 'plugin', 'info', redact(String(message)));
      },
      views: {
        html: this.htmlViews.forPlugin(api.React, pluginId, signal),
        slots: () => [...(this.state.layout?.pluginSlots ?? [])],
        refreshItems: () => {
          signal.throwIfAborted();
          if (refreshQueued) return;
          refreshQueued = true;
          queueMicrotask(() => {
            refreshQueued = false;
            if (!signal.aborted && this.plugins.get(pluginId)?.ctx.signal === signal) {
              this.patch({ pluginRevision: this.state.pluginRevision + 1 });
            }
          });
        },
        previewLayout: (create, tokens) => {
          signal.throwIfAborted();
          if (this.plugins.get(pluginId)?.ctx.signal !== signal) throw Error('Plugin is not active');
          if (this.state.layoutPreview) throw Error('Close the current layout preview first');
          const theme = tokens && validateTheme(tokens);
          const close = () => {
            if (this.state.layoutPreview?.close !== close) return;
            signal.removeEventListener('abort', close);
            this.patch({ layoutPreview: undefined, overlay: null });
            this.applyLayoutCss(this.state.layout?.css ?? '');
            void this.reconcileTheme();
          };
          const Component = create(api, close);
          signal.throwIfAborted();
          signal.addEventListener('abort', close, { once: true });
          this.patch({ layoutPreview: { Component, close, theme, owner: pluginId }, overlay: null });
          this.applyLayoutCss('');
          void this.reconcileTheme();
        },
        openWorkspace: (contributionId, itemId) => {
          signal.throwIfAborted();
          if (this.plugins.get(pluginId)?.ctx.signal !== signal || this.state.layoutPreview) return false;
          return this.openWorkspacePanel({ pluginId, contributionId, itemId }, 'right');
        },
        openOverlay: (contributionId) => {
          signal.throwIfAborted();
          if (!this.state.layout?.pluginSlots?.includes('workspace.overlay') ||
            this.plugins.get(pluginId)?.ctx.signal !== signal ||
            !this.getPluginPanels('workspace.overlay').some(({ view }) =>
              view.pluginId === pluginId && view.contributionId === contributionId)) return false;
          this.setOverlay(`plugin:${JSON.stringify([pluginId, contributionId])}`);
          return true;
        },
        closeOverlay: () => {
          signal.throwIfAborted();
          if (this.getPluginOverlay()?.pluginId === pluginId) this.setOverlay(null);
        },
      },
      storage: {
        get: async (key) => {
          signal.throwIfAborted();
          const value = await this.bridge.getPluginData(pluginId, key);
          signal.throwIfAborted();
          return value;
        },
        set: async (value, key) => { signal.throwIfAborted(); return this.bridge.setPluginData(pluginId, value, key); },
      },
      onSettingsChange: callback => subscribe<readonly string[]>(listener => {
        const listeners = this.settingListeners.get(pluginId) ?? new Set();
        this.settingListeners.set(pluginId, listeners);
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
          if (!listeners.size) this.settingListeners.delete(pluginId);
        };
      }, callback),
      getSetting: (key, fallback) => {
        signal.throwIfAborted();
        return this.getPluginSetting(pluginId, key, fallback, module.settings ?? []);
      },
      setSetting: async (key, value) => { signal.throwIfAborted(); await this.setPluginSetting(pluginId, key, value); },
      notifications: {
        observeActivity: async (row, attention) => {
          signal.throwIfAborted();
          const active = this.getActiveContext();
          const pane = findPaneByAddress(this.state.world, row.address, active);
          if (pane) await this.bridge.observeActivity(row, attention);
        },
        send: async note => {
          signal.throwIfAborted();
          if (!module.notifications?.some(item => item.id === note.event)) {
            throw Error('Undeclared plugin notification');
          }
          await this.bridge.sendPluginNote(pluginId, note);
        },
        subscribe: callback => subscribe<DeliveredNotification>(listener => {
          this.noteListeners.add(listener);
          return () => this.noteListeners.delete(listener);
        }, note => callback({ ...note })),
      },
      notify: (title, body, tone) => {
        signal.throwIfAborted();
        this.addToast({ title, body, tone });
      },
    };
  }

  private stopPlugin(plugin: LoadedPlugin): void {
    plugin.controller.abort();
  }

  private publishedCommands = new Map<string, string[]>();

  private advertisedCommands(plugin: LoadedPlugin) {
    return Object.entries(plugin.module.commands ?? {}).flatMap(([id, command]) =>
      command.automation && this.availablePluginCommand(plugin, id)
        ? [{ ...command.automation, owner: plugin.id, id, available: true }] : []);
  }

  private publishCommandChanges(): void {
    const next = new Map<string, string[]>();
    for (const plugin of this.plugins.values()) {
      const ids = this.advertisedCommands(plugin).map(command => command.id).sort();
      if (!ids.length) continue;
      next.set(plugin.id, ids);
      const old = this.publishedCommands.get(plugin.id);
      if (old?.length !== ids.length || ids.some((id, index) => id !== old[index])) {
        this.bridge.providerChanged(plugin.id, ids);
      }
    }
    for (const owner of this.publishedCommands.keys()) {
      if (!next.has(owner)) this.bridge.providerChanged(owner, []);
    }
    this.publishedCommands = next;
  }

  private publishPlugins(): void {
    const overlay = this.getPluginOverlay();
    this.patch({
      ...(overlay && !this.getPluginPanels('workspace.overlay').some(({ view }) =>
        view.pluginId === overlay.pluginId && view.contributionId === overlay.contributionId) ? { overlay: null } : {}),
      pluginErrors: Object.fromEntries(this.pluginErrors),
      pluginRevision: this.state.pluginRevision + 1,
    });
  }

  // Imports and activation must never hold up Layout or terminal startup.
  reconcilePlugins(defer = new Set<string>()): void {
    if (!this.api) return;
    const desired = new Map(
      this.state.mods.plugins
        .filter((p) => !this.isPluginDisabled(p.id))
        .map((p) => [p.id, p]),
    );
    for (const [id, load] of this.loading) {
      if (!desired.get(id)?.error && desired.get(id)?.url === load.url) continue;
      this.loading.delete(id);
      load.controller.abort();
    }
    let changed = false;
    for (const [id, plugin] of this.plugins) {
      if (desired.has(id)) continue;
      this.plugins.delete(id);
      this.stopPlugin(plugin);
      changed = true;
    }
    for (const id of this.pluginErrors.keys()) {
      if (!desired.has(id)) {
        this.pluginErrors.delete(id);
        changed = true;
      }
    }
    for (const id of this.failedPlugins.keys()) {
      if (!desired.has(id)) this.failedPlugins.delete(id);
    }
    for (const id of this.workingPlugins.keys()) {
      if (!desired.has(id)) this.workingPlugins.delete(id);
    }
    if (changed) this.publishPlugins();
    for (const meta of desired.values()) {
      if (defer.has(meta.id) || meta.error || this.failedPlugins.get(meta.id) === meta.url ||
        this.plugins.get(meta.id)?.url === meta.url || this.loading.get(meta.id)?.url === meta.url)
        continue;
      const controller = new AbortController();
      const attempt: { url: string; controller: AbortController; completion?: Promise<void> } = { url: meta.url, controller };
      this.loading.set(meta.id, attempt);
      attempt.completion = this.loadPlugin(meta, controller);
    }
  }

  private redactPluginMessage(meta: ModMeta, sensitive: Set<string>, message: string): string {
      for (const value of [...sensitive].sort((a, b) => b.length - a.length)) message = message.split(value).join('[redacted]');
      return message.replace(/https?:\/\/[^\s]+/gi, (raw) => {
        try {
          const url = new URL(raw);
          if (url.origin === new URL(meta.url).origin) return url.pathname.split('/').slice(4).join('/');
        } catch {}
        return '[URL redacted]';
      }).slice(0, 1024);
  }

  private createPlugin(meta: ModMeta, module: PluginModule, attempt: AbortSignal): {
    plugin: LoadedPlugin; unlink: () => void;
  } {
    attempt.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort();
    attempt.addEventListener('abort', abort, { once: true });
    const sensitive = new Set<string>();
    const redact = (message: string) => this.redactPluginMessage(meta, sensitive, message);
    const { signal } = controller;
    const lifetime = new PluginLifetime(signal, (error) =>
      this.pluginDiagnostic(meta, 'cleanup', 'error', redact(messageOf(error))));
    const ctx = this.createPluginContext(meta, signal, module, redact, sensitive, lifetime);
    return {
      plugin: { id: meta.id, url: meta.url, meta, module, ctx, controller, lifetime, redact },
      unlink: () => attempt.removeEventListener('abort', abort),
    };
  }

  private async startPlugin(plugin: LoadedPlugin): Promise<void> {
    const { id, module, ctx, lifetime } = plugin;
    const start = Promise.resolve().then(async () => {
      ctx.signal.throwIfAborted();
      lifetime.register(await module.start?.(ctx));
    });
    const done = lifetime.retired(start);
    this.retiring.set(id, { done, timeout: module.cleanupTimeoutMs });
    void done.then(() => {
      if (this.retiring.get(id)?.done === done) this.retiring.delete(id);
    }, () => {});
    await start;
    ctx.signal.throwIfAborted();
  }

  private async rollbackPlugin(previous: Pick<LoadedPlugin, 'meta' | 'module'>, signal: AbortSignal): Promise<void> {
    const retiring = this.retiring.get(previous.meta.id);
    if (retiring) await waitForPluginRetirement(retiring.done, signal, retiring.timeout);
    const { plugin, unlink } = this.createPlugin(previous.meta, previous.module, signal);
    try {
      plugin.lifetime.register(await plugin.module.activate?.(plugin.ctx));
      signal.throwIfAborted();
      await this.startPlugin(plugin);
      this.plugins.set(plugin.id, plugin);
      this.pluginDiagnostic(previous.meta, 'rollback', 'ready');
    } catch (error) {
      this.stopPlugin(plugin);
      throw new Error(plugin.redact(messageOf(error)));
    } finally {
      unlink();
    }
  }

  private async loadPlugin(meta: ModMeta, controller: AbortController): Promise<void> {
    const { id, url } = meta;
    const { signal } = controller;
    let stage: PluginDiagnostic['stage'] = 'import';
    let candidate: ReturnType<Kernel['createPlugin']> | undefined;
    let previous: Pick<LoadedPlugin, 'meta' | 'module'> | undefined;
    try {
      const mod = await importModule(url).catch(async error => {
        // Chromium caches failed module fetches. Retry only a failure fetching
        // this entry, never a dependency, evaluation or activation error.
        if (!(error instanceof TypeError) ||
            error.message !== 'Failed to fetch dynamically imported module: ' + url) throw error;
        this.pluginDiagnostic(meta, 'import', 'info', 'Retrying plugin entry fetch');
        await new Promise(resolve => window.setTimeout(resolve, 150));
        signal.throwIfAborted();
        const retry = new URL(url);
        retry.searchParams.set('retry', '1');
        return importModule(retry.href);
      });
      if (signal.aborted) return;
      const module = normalizePluginModule(mod.default);
      stage = 'activate';
      candidate = this.createPlugin(meta, module, signal);
      const { plugin } = candidate;
      plugin.lifetime.register(await module.activate?.(plugin.ctx));
      if (signal.aborted) return;
      previous = this.workingPlugins.get(id);
      const active = this.plugins.get(id);
      if (active) {
        this.stopPlugin(active);
        this.plugins.delete(id);
        this.publishPlugins();
      }
      const retiring = this.retiring.get(id);
      if (retiring) {
        stage = 'cleanup';
        await waitForPluginRetirement(retiring.done, signal, retiring.timeout);
      }
      signal.throwIfAborted();
      stage = 'start';
      await this.startPlugin(plugin);
      signal.throwIfAborted();
      this.pluginErrors.delete(id);
      this.failedPlugins.delete(id);
      this.plugins.set(id, plugin);
      this.workingPlugins.set(id, { meta, module });
      this.pluginDiagnostic(meta, 'reload', 'ready');
    } catch (e) {
      if (signal.aborted) return;
      const detail = candidate?.plugin.redact(messageOf(e)) ?? this.redactPluginMessage(meta, new Set(), messageOf(e));
      this.failedPlugins.set(id, url);
      this.pluginDiagnostic(meta, stage, 'error', detail);
      if (candidate) this.stopPlugin(candidate.plugin);
      let message = `Plugin "${id}" failed: ${detail}`;
      if (stage === 'start' && previous && candidate?.plugin.module.rollbackOnStartFailure !== false) {
        try {
          await this.rollbackPlugin(previous, signal);
          if (signal.aborted) return;
          message += ' · Previous revision restarted';
        } catch (error) {
          if (signal.aborted) return;
          const rollbackError = messageOf(error);
          this.pluginDiagnostic(previous.meta, 'rollback', 'error', rollbackError);
          message += ` · Rollback failed: ${rollbackError}`;
        }
      }
      this.pluginErrors.set(id, message);
      this.addToast({
        title: this.plugins.has(id) ? 'Plugin reload failed' : 'Plugin load failed',
        body: message,
        tone: 'error',
      });
    } finally {
      candidate?.unlink();
      if (this.loading.get(id)?.controller === controller) {
        this.loading.delete(id);
        this.publishPlugins();
      }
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
    el.textContent = this.state.layoutPreview ? '' : css;
  }

  async reconcileLayout(force = false): Promise<void> {
    const { meta, wanted } = this.layoutMeta(this.state.settings, this.state.mods);
    if (!meta) {
      const message = `Layout "${this.state.settings.layout}" is unavailable.`;
      this.layoutTarget = '';
      this.applyLayoutCss('');
      this.patch({
        ...(this.getPluginOverlay() ? { overlay: null } : {}),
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
      const mod = await importModule(`${meta.url}?layoutLoad=${loadId}`);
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
      const pluginSlots = Array.isArray(mod.pluginSlots)
        ? mod.pluginSlots.filter((value): value is string => typeof value === 'string') : undefined;
      if (this.layoutTarget !== targetKey || this.layoutLoadSeq !== loadId) return;
      this.applyLayoutCss(css);
      this.patch({
        ...(this.getPluginOverlay() && !pluginSlots?.includes('workspace.overlay') ? { overlay: null } : {}),
        layout: {
          id: meta.id,
          url: meta.url,
          Component: component as ComponentType,
          css,
          pluginSlots,
          error: null,
          keptOld: false,
          loading: false,
          nonce: loadId,
        },
      });
    } catch (e) {
      if (this.layoutTarget !== targetKey || this.layoutLoadSeq !== loadId) return;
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

  getPluginPanels(slot: string, placement: PluginPlacement = {}, ref?: PluginViewRef) {
    const out: Array<{ view: PluginView; url: string; render(): unknown }> = [];
    for (const plugin of this.plugins.values()) {
      if (plugin.ctx.signal.aborted || (ref && ref.pluginId !== plugin.id)) continue;
      for (const [id, panel] of Object.entries(plugin.module.panels ?? {})) {
        if (panel.slot !== slot || (ref && ref.contributionId !== id)) continue;
        const title = panel.title ?? plugin.module.title ?? plugin.meta.title;
        const add = (item?: PluginPanelItem) => {
          if (ref && ref.itemId !== item?.id) return;
          let restoreOnStartup: boolean | undefined;
          if (!ref && slot === 'workspace.right' && panel.restoreOnStartup) {
            try {
              restoreOnStartup = panel.restoreOnStartup(plugin.ctx, item?.id) === true;
            } catch (error) {
              queueMicrotask(() => this.reportPluginError(plugin.id, messageOf(error), 'render', plugin.url));
            }
          }
          out.push({
            view: {
              pluginId: plugin.id,
              contributionId: id,
              itemId: item?.id,
              detail: typeof item?.detail === 'string' ? item.detail : undefined,
              title: item?.title ?? title,
              searchIcon: panel.searchIcon,
              unframed: panel.unframed,
              keepMounted: panel.keepMounted,
              restoreOnStartup,
            } satisfies Record<keyof PluginView, unknown>,
            url: plugin.url,
            render: () => plugin.ctx.signal.aborted ? null : panel.render(plugin.ctx, { ...placement, itemId: item?.id }),
          });
        };
        if (!panel.items || slot !== 'workspace.right') add();
        else {
          try {
            const seen = new Set<string>();
            for (const item of panel.items(plugin.ctx)) {
              if (typeof item?.id !== 'string' || !item.id || seen.has(item.id) || typeof item.title !== 'string') continue;
              seen.add(item.id);
              add(item);
            }
          } catch (error) {
            queueMicrotask(() => this.reportPluginError(plugin.id, messageOf(error), 'render', plugin.url));
          }
        }
      }
    }
    return out;
  }

  private openWorkspacePanel(ref: PluginViewRef, placement: WorkspacePlacement): boolean {
    const layout = this.state.layout;
    const workspace = (layout?.Component as LayoutAutomation | undefined)?.workspacePane;
    const slot = placement === 'tab' ? 'workspace.tab' : 'workspace.right';
    const [panel] = this.getPluginPanels(slot, {}, ref);
    if (!workspace || !layout?.pluginSlots?.includes(slot) || !panel || this.state.overlay) return false;
    // Commands can address the new panel as soon as the Layout commits.
    flushSync(() => workspace.open(panel.view, placement));
    return true;
  }

  private workspacePane(method: string, params: Record<string, unknown>) {
    const layout = this.state.layout;
    const component = layout?.Component as LayoutAutomation | undefined;
    const opening = method === 'plugin.pane.open';
    const closing = method === 'plugin.pane.close';
    const matches = (view: PluginViewRef) => view.pluginId === params.owner &&
      view.contributionId === params.contribution && view.itemId === params.itemId;
    if (opening) {
      const ref = {
        pluginId: String(params.owner), contributionId: String(params.contribution), itemId: params.itemId as string | undefined,
      };
      if (component?.workspacePane?.isDetached?.(ref)) {
        throw new AutomationError('unavailable', 'The tool is detached from this workspace');
      }
      if (!this.openWorkspacePanel(ref, params.placement as WorkspacePlacement)) {
        throw new AutomationError('unavailable', 'Workspace panel is unavailable');
      }
    }
    const current = component?.workspacePane?.current;
    if (!current || !current.element.isConnected ||
        (params.paneId !== undefined ? params.paneId !== current.paneId : !matches(current.view))) {
      if (opening) throw new AutomationError('unavailable', 'Layout did not mount the requested panel');
      throw new AutomationError('target_gone', 'Workspace panel is not open');
    }
    const { view, element, paneId, placement } = current;
    if (closing) {
      flushSync(() => component?.workspacePane?.close());
      if (component?.workspacePane?.current?.paneId === paneId) {
        throw new AutomationError('unavailable', 'Layout did not close the panel');
      }
      if (!this.state.overlay) this.focusActiveTerminal();
    } else {
      if (this.state.overlay) throw new AutomationError('unavailable', 'An overlay is open');
      if (!element.contains(document.activeElement)) {
        const target = element.querySelector<HTMLElement>('[data-plug-pane-focus]') ?? element;
        target.focus({ preventScroll: true });
      }
      if (component?.workspacePane?.current?.paneId !== paneId || !element.contains(document.activeElement)) {
        throw new AutomationError('unavailable', 'Workspace panel could not receive focus');
      }
    }
    return { owner: view.pluginId, contribution: view.contributionId, itemId: view.itemId, paneId, placement };
  }

  focusPluginOverlay(): boolean {
    if (!this.getPluginOverlay()) return false;
    const target = document.querySelector('[data-plug-overlay-focus]');
    if (!(target instanceof HTMLElement)) return false;
    const region = target.closest('.plug-overlay') ?? target;
    if (region.contains(document.activeElement)) return true;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    return region.contains(document.activeElement);
  }

  getPluginOverlay(): PluginViewRef | null {
    if (!this.state.overlay?.startsWith('plugin:')) return null;
    try {
      const [pluginId, contributionId] = JSON.parse(this.state.overlay.slice(7));
      return typeof pluginId === 'string' && typeof contributionId === 'string' ? { pluginId, contributionId } : null;
    } catch {
      return null;
    }
  }

  loadPluginMenu: LayoutPluginApi['loadPluginMenu'] = (target, placement, signal, append) => {
    for (const plugin of this.plugins.values()) {
      const provide = plugin.module.provideMenu;
      if (!provide) continue;
      const lifetime = AbortSignal.any([signal, plugin.ctx.signal]);
      const current = () => !lifetime.aborted && this.plugins.get(plugin.id) === plugin;
      void Promise.resolve().then(() => current() ? provide(plugin.ctx, target, { ...placement }, lifetime) : [])
        .then((items) => {
          if (!current() || !Array.isArray(items)) return;
          const resolveItems = (entries: typeof items, path: number[] = []): ResolvedMenuAction[] => entries.flatMap((item, index) => {
            if (typeof item?.title !== 'string' || !item.title) return [];
            const run = item.run;
            const itemPath = [...path, index];
            const items = Array.isArray(item.items) ? resolveItems(item.items, itemPath) : [];
            return [{
              key: JSON.stringify([plugin.id, 'async', ...itemPath]), title: item.title,
              disabled: !items.length && typeof run !== 'function',
              items,
              run: async () => {
                if (!current() || !run) return;
                try { await run(); }
                catch (error) { if (!plugin.ctx.signal.aborted) this.reportPluginError(plugin.id, messageOf(error), 'command'); }
              },
            }];
          });
          const actions = resolveItems(items);
          if (actions.length) append(actions);
        }).catch((error) => {
          if (current()) this.reportPluginError(plugin.id, messageOf(error), 'command');
        });
    }
  };

  getPluginMenu(target: string, placement: PluginPlacement) {
    return [...this.plugins.values()].flatMap((plugin) => (plugin.module.menus ?? [])
      .filter((item) => item.target === target && this.availablePluginCommand(plugin, item.command))
      .map((item, index) => ({
        key: JSON.stringify([plugin.id, index]),
        title: item.title,
        run: async () => {
          if (this.plugins.get(plugin.id) === plugin)
            await this.runPluginCommand(item.command, item.args, plugin.id, placement);
        },
      })));
  }

  getPluginNotifications() {
    return [...this.plugins.values()].flatMap(({ id, module, meta }) =>
      (module.notifications ?? []).map(({ id: event, label }) => ({
        key: pluginNotificationKey(id, event), label, pluginId: id, title: module.title || meta.title || id,
      })));
  }

  getPluginSettingsSchemas(): Array<{ pluginId: string; title: string; fields: PluginSettingsField[] }> {
    const out: Array<{ pluginId: string; title: string; fields: PluginSettingsField[] }> = [];
    for (const plugin of this.plugins.values()) {
      if (!plugin.module.settings?.length) continue;
      out.push({
        pluginId: plugin.id,
        title: plugin.module.title || plugin.meta.title || plugin.id,
        fields: plugin.module.settings,
      });
    }
    return out;
  }

  getPluginSetting(
    pluginId: string,
    key: string,
    fallback?: unknown,
    fields = this.plugins.get(pluginId)?.module.settings,
  ): unknown {
    const values = pluginFields(this.state.settings, pluginId);
    if (Object.hasOwn(values, key)) return values[key];
    return fallback === undefined ? fields?.find((field) => field.key === key)?.default : fallback;
  }

  async setPluginSetting(pluginId: string, key: string, value: unknown): Promise<void> {
    try {
      this.applySettingsWrite(await this.bridge.setPluginSetting(pluginId, key, value));
    } catch (e) {
      this.addToast({ title: 'Settings failed', body: messageOf(e), tone: 'error' });
      throw e;
    }
  }

  private applySettingsWrite({ settings, revision }: Awaited<ReturnType<Window['plug']['setSettings']>>): void {
    if (revision <= this.settingsRevision) return;
    this.settingsRevision = revision;
    const previous = this.state.settings;
    this.patch({ settings });
    for (const [id, listeners] of this.settingListeners) {
      const before = pluginFields(previous, id);
      const after = pluginFields(settings, id);
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      const changed = [...keys].filter(key => Object.hasOwn(before, key) !== Object.hasOwn(after, key) ||
        JSON.stringify(before[key]) !== JSON.stringify(after[key]));
      if (changed.length) {
        Object.freeze(changed);
        for (const listener of listeners) listener(changed);
      }
    }
    this.applyThemeAppearance();
    if (previous.terminalFontFamily !== settings.terminalFontFamily ||
        previous.terminalFontSize !== settings.terminalFontSize ||
        JSON.stringify(previous.appearanceOverrides) !== JSON.stringify(settings.appearanceOverrides)) {
      this.refreshAppearance();
    }
  }

  private pluginDiagnostic(
    meta: ModMeta, stage: PluginDiagnostic['stage'], outcome: PluginDiagnostic['outcome'], message?: string,
  ): void {
    this.bridge.pluginDiagnostic({ id: meta.id, source: meta.source, generation: this.pluginGeneration(meta.url), stage, outcome, message });
  }

  private pluginGeneration(url: string): string {
    return /\/~gen-(\d+)\//.exec(url)?.[1] ?? '';
  }

  reportPluginError(pluginId: string, message: string, stage: PluginDiagnostic['stage'] = 'render', url?: string): void {
    const plugin = this.plugins.get(pluginId);
    if (url && plugin?.url !== url) return;
    if (plugin) {
      message = plugin.redact(message);
      this.pluginDiagnostic(plugin.meta, stage, 'error', message);
    }
    const full = `Plugin "${pluginId}" runtime error: ${message}`;
    if (this.pluginErrors.get(pluginId) === full) return;
    this.pluginErrors.set(pluginId, full);
    this.patch({ pluginErrors: Object.fromEntries(this.pluginErrors) });
    this.addToast({ title: 'Plugin error contained', body: full, tone: 'error' });
  }

  private availablePluginCommand(plugin: LoadedPlugin | undefined, id: string): PluginCommand | undefined {
    if (!plugin || plugin.ctx.signal.aborted) return undefined;
    const command = plugin.module.commands?.[id];
    if (command?.enabledBySetting !== undefined && plugin.ctx.getSetting(command.enabledBySetting) !== true) {
      return undefined;
    }
    return command;
  }

  async runPluginCommand(commandId: string, args?: unknown, owner?: string, placement?: PluginPlacement): Promise<boolean> {
    const matches = owner === undefined
      ? [...this.plugins.values()].filter((plugin) => this.availablePluginCommand(plugin, commandId))
      : [this.plugins.get(owner)];
    if (matches.length > 1) {
      this.addToast({
        title: 'Ambiguous plugin command',
        body: `${commandId} is registered by ${matches.map((plugin) => plugin?.id).join(', ')}`,
        tone: 'error',
      });
      return true;
    }
    const plugin = matches[0];
    const command = this.availablePluginCommand(plugin, commandId);
    if (!plugin || !command) return false;
    const finish = this.pluginHistory.begin(plugin.id, commandId, plugin.ctx.signal);
    try {
      await command.run({
        ...(args && typeof args === 'object' ? (args as Record<string, unknown>) : {}),
        ...plugin.ctx,
        args,
        placement,
      });
      finish('completed');
    } catch (e) {
      finish('error');
      if (!plugin.ctx.signal.aborted) this.reportPluginError(plugin.id, messageOf(e), 'command');
    }
    return true;
  }

  getPluginCommands(): Array<{ id: string; title: string; pluginId: string }> {
    const out: Array<{ id: string; title: string; pluginId: string }> = [];
    for (const plugin of this.plugins.values()) {
      for (const [id, command] of Object.entries(plugin.module.commands ?? {})) {
        if (this.availablePluginCommand(plugin, id)) out.push({ id, title: command.title || id, pluginId: plugin.id });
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
    for (const plugin of this.plugins.values()) {
      const seen = new Set<string>();
      const palette = [...(plugin.meta.palette ?? []), ...(plugin.module.palette ?? [])];
      for (const entry of palette) {
        const key = JSON.stringify([entry.command, entry.args === undefined ? [] : [entry.args]]);
        if (seen.has(key) || !this.availablePluginCommand(plugin, entry.command)) continue;
        seen.add(key);
        out.push({ ...entry, pluginId: plugin.id });
      }
      const paletteCommands = new Set(palette.map((p) => p.command));
      for (const [id, command] of Object.entries(plugin.module.commands ?? {})) {
        if (paletteCommands.has(id) || !this.availablePluginCommand(plugin, id)) continue;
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
      const previous = this.state.settings;
      // A direct theme choice (including an automation action) must be visible.
      if ('theme' in patch && !('followTerminalBackground' in patch)) {
        patch = { ...patch, followTerminalBackground: false };
      }
      this.applySettingsWrite(await this.bridge.setSettings(patch));
      const next = this.state.settings;
      if ('notifications' in patch) {
        for (const toast of this.state.toasts) {
          if (toast.delivered && !allowsNotification(next.notifications, toast.desktop ? 'desktop' : 'inApp', toast.category))
            this.dismissToast(toast.id);
          else if (previous.notifications.sticky && !next.notifications.sticky && toast.category === 'blocked')
            this.dismissToast(toast.id);
          else if (!next.notifications.pauseHover) this.pauseToast(toast.id, false);
        }
      }
      if ('zoom' in patch) this.applyZoom(next.zoom);
      if ('disabledMods' in patch || 'enabledPlugins' in patch) {
        const enabled = this.state.mods.plugins.filter(({ id }) =>
          this.isPluginDisabled(id, previous) && !this.isPluginDisabled(id, next));
        this.reconcilePlugins(new Set(enabled.map(({ id }) => id)));
        for (const { id } of enabled) {
          void this.reloadPlugin(id);
        }
      }
      if ('layout' in patch) {
        this.state.layoutPreview?.close();
        await this.reconcileLayout();
        this.focusActiveTerminal();
      }
      if ('theme' in patch) await this.reconcileTheme();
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

  isPluginDisabled(id: string, settings = this.state.settings): boolean {
    if (isDisabled(settings, 'plugin', id)) return true;
    return this.state.mods.plugins.find(p => p.id === id)?.enabledByDefault === false &&
      !(Array.isArray(settings.enabledPlugins) && settings.enabledPlugins.includes(id));
  }

  async toggleMod(kind: 'plugin', id: string): Promise<void> {
    if (kind !== 'plugin') throw new Error('Only plugins can be enabled or disabled.');
    const key = `${kind}:${id}`;
    const disabled = Array.isArray(this.state.settings.disabledMods)
      ? [...this.state.settings.disabledMods]
      : [];
    const currentlyDisabled = this.isPluginDisabled(id);
    const nextDisabled = currentlyDisabled
      ? disabled.filter((x) => x !== key && x !== id)
      : [...disabled.filter((x) => x !== key), key];
    const enabled = new Set(Array.isArray(this.state.settings.enabledPlugins) ? this.state.settings.enabledPlugins : []);
    if (currentlyDisabled) enabled.add(id);
    else enabled.delete(id);
    await this.setSettings({ disabledMods: nextDisabled, enabledPlugins: [...enabled] });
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

  async reloadPlugin(id: string): Promise<PluginReloadResult> {
    try {
      const snapshot = await this.bridge.reloadMods(id);
      await this.handleModsSnapshot(snapshot);
      const meta = snapshot.plugins.find((plugin) => plugin.id === id);
      if (!meta) return { status: 'missing' };
      if (this.isPluginDisabled(id)) return { status: 'disabled' };
      if (meta.error) return { status: 'failed', message: meta.error };
      const pending = this.loading.get(id);
      if (pending?.url === meta.url) {
        await new Promise<void>((resolve) => {
          const signal = pending.controller.signal;
          const done = () => {
            signal.removeEventListener('abort', done);
            resolve();
          };
          if (signal.aborted) done();
          else signal.addEventListener('abort', done, { once: true });
          void pending.completion?.then(done);
        });
      }
      if (this.plugins.get(id)?.url === meta.url) return { status: 'ready', generation: this.pluginGeneration(meta.url) };
      if (this.failedPlugins.get(id) === meta.url)
        return { status: 'failed', message: this.pluginErrors.get(id) ?? 'Plugin failed to load' };
      return { status: 'superseded' };
    } catch (error) {
      return { status: 'failed', message: messageOf(error) };
    }
  }

  getPluginStatus(id: string) {
    const active = this.plugins.get(id);
    const failed = this.failedPlugins.get(id);
    const pending = this.loading.get(id);
    return {
      active: active && !active.ctx.signal.aborted ? this.pluginGeneration(active.url) : undefined,
      failed: failed ? this.pluginGeneration(failed) : undefined,
      pending: pending ? this.pluginGeneration(pending.url) : undefined,
      message: this.pluginErrors.get(id),
    };
  }

  reportLayoutError(message: string): void {
    const layout = this.state.layout;
    if (!layout) return;
    this.applyLayoutCss('');
    this.patch({
      ...(this.getPluginOverlay() ? { overlay: null } : {}),
      layout: {
        ...layout,
        css: '',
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

  // The selected shared pane can remain underneath a focused client-only panel.
  // Report only public identities, never text, input values or DOM selectors.
  private focusedSurface() {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return null;
    const overlay = this.getPluginOverlay();
    if (overlay && this.pluginPaneId && active.closest('[data-plug-overlay-focus]')) {
      return { kind: 'plugin', placement: 'overlay', paneId: this.pluginPaneId,
        owner: overlay.pluginId, contribution: overlay.contributionId };
    }
    const current = (this.state.layout?.Component as LayoutAutomation | undefined)?.workspacePane?.current;
    if (current?.element.isConnected && current.element.contains(active)) {
      const { view, paneId, placement } = current;
      return { kind: 'plugin', placement, paneId, owner: view.pluginId,
        contribution: view.contributionId, itemId: view.itemId };
    }
    const terminal = active.closest('[data-plug-terminal-address]')?.getAttribute('data-plug-terminal-address');
    if (terminal) return { kind: 'terminal', terminal,
      paneId: active.closest('[data-plug-pane-id]')?.getAttribute('data-plug-pane-id') ?? null };
    return { kind: 'layout', layout: this.state.layout?.id ?? null };
  }

  private viewSelection(): ViewSelection {
    const { spaceEntry, tabEntry, pane, machine, address } = this.getActiveContext();
    return { epoch: this.selectionEpoch, machine, spaceId: spaceEntry?.space.id ?? null,
      tabId: tabEntry?.tab.id ?? null, paneId: pane?.id ?? null, terminal: address,
      zoom: tabEntry ? this.state.view.zoomed[tabEntry.tabKey] ?? null : null };
  }

  scheduleViewPersist(resizing = false): void {
    if (this.viewPersistTimer !== null) window.clearTimeout(this.viewPersistTimer);
    this.viewPersistTimer = null;
    if (resizing) {
      this.viewPersistTimer = window.setTimeout(() => this.scheduleViewPersist(), 150);
      return;
    }
    void this.bridge.setView(this.state.view, this.viewSelection()).catch(error => console.error('[plug] saving view failed', error));
  }

  updateView(mutator: (view: LocalView) => LocalView, source?: 'navigation' | 'pointer' | 'cancel' | 'resize'): void {
    const previousAddress = this.getActiveAddress();
    const previousView = this.state.view;
    const next = mutator(clone(this.state.view));
    if (source === 'navigation' || source === 'pointer' || next.activeSpace !== previousView.activeSpace) {
      this.missingPeerSelection = undefined;
    }
    const space = next.activeSpace;
    if (previousView.activeSpace && previousView.activeSpace !== space) next.previousSpace = previousView.activeSpace;
    if (space && previousView.spaces[space] && previousView.spaces[space] !== next.spaces[space]) {
      (next.previousTabs ??= {})[space] = previousView.spaces[space]!;
    }
    if (previousView.activeSpace !== next.activeSpace ||
      JSON.stringify(previousView.spaces) !== JSON.stringify(next.spaces) ||
      JSON.stringify(previousView.focused) !== JSON.stringify(next.focused)) this.selectionEpoch++;
    this.state = { ...this.state, view: next, paneFocusRequest: source && source !== 'resize' ? { source } : this.state.paneFocusRequest };
    const nextAddress = this.getActiveAddress();
    if ((previousAddress !== nextAddress || source === 'navigation' || source === 'pointer' || source === 'cancel') &&
        document.hasFocus()) this.dismissFocused(nextAddress);
    if (previousAddress && previousAddress !== nextAddress) {
      this.manager.clearSelection(previousAddress);
    }
    this.emit();
    this.scheduleViewPersist(source === 'resize');
  }

  private async automation({ method, target, params, agent }: RendererCall, signal: AbortSignal): Promise<unknown> {
    if (signal.aborted) throw new AutomationError('cancelled', 'Renderer request was cancelled');
    if (!this.state.ready) throw new AutomationError('unavailable', 'Renderer is starting');
    if (method === 'notification.show') {
      if (this.state.toasts.length || document.querySelector('dialog:modal')) return { shown: false, reason: 'busy' };
      const now = performance.now();
      if (now - this.lastAutomationToast < 1000) return { shown: false, reason: 'rate_limited' };
      const category = params.category === 'done' || params.category === 'blocked' ? params.category : undefined;
      const delivery = params.delivery as { desktop: boolean; viewing: boolean } | undefined;
      const desktop = !!delivery?.desktop;
      if (!desktop && (delivery?.viewing === false || !allowsNotification(this.state.settings.notifications, 'inApp', category)))
        return { shown: false, reason: 'disabled' };
      this.lastAutomationToast = now;
      const note: DeliveredNotification = { source: 'automation', event: 'show', id: String(params.id),
        title: String(params.title), body: String(params.body) };
      this.addToast({ ...note, delivered: true, desktop, category, position: params.position as UiToast['position'] });
      for (const listener of this.noteListeners) listener(note);
      return { shown: true, reason: 'shown' };
    }
    if (method === 'selection') {
      const selection = { ...this.viewSelection(), focusedSurface: this.focusedSurface(), windowFocused: document.hasFocus() };
      if (!params.arrangement) return selection;
      const { tabEntry } = this.getActiveContext();
      const layout = this.state.layout?.Component as LayoutAutomation | undefined;
      if (!tabEntry || !layout?.effectiveArrangement) return { ...selection, root: null };
      try {
        const root = layout.effectiveArrangement(tabEntry.tab.root, tabEntry.tabKey, this.state.view);
        return { ...selection, root: arrangementTree(root, tabEntry.tabKey, this.state.view) };
      } catch {
        return { ...selection, root: null };
      }
    }
    if (method === 'command.list' || method === 'plugin.action.list') {
      return [...this.plugins.values()].filter((plugin) => !plugin.ctx.signal.aborted && (!params.owner || plugin.id === params.owner))
        .flatMap((plugin) => this.advertisedCommands(plugin));
    }
    if (method === 'command.invoke' || method === 'plugin.action.invoke') {
      if (agent && target) checkAgent(this.state.world, target, agent);
      return this.invokeAdvertisedCommand(params, target, signal);
    }
    if (method === 'plugin.list') return this.state.mods.plugins.map((mod) => ({
      id: mod.id, title: mod.title, version: mod.version, enabled: !this.isPluginDisabled(mod.id),
      active: this.plugins.has(mod.id), hasError: !!mod.error || !!this.state.pluginErrors?.[mod.id],
      ...(mod.linked ? { linked: true, path: mod.file } : {}),
    }));
    if (method === 'plugin.log.list') return this.pluginHistory.list(params.owner, params.lines);
    if (method === 'plugin.enable' || method === 'plugin.disable') {
      const id = String(params.owner);
      if (!this.state.mods.plugins.some((item) => item.id === id)) throw new AutomationError('target_gone', 'Plugin is absent');
      if (this.isPluginDisabled(id) === (method === 'plugin.enable')) await this.toggleMod('plugin', id);
      return { owner: id, enabled: !this.isPluginDisabled(id) };
    }
    if (method === 'plugin.pane.available') return !!(this.state.layout?.pluginSlots?.includes('workspace.overlay') ||
      (this.state.layout?.Component as LayoutAutomation)?.workspacePane);
    if (method.startsWith('plugin.pane.')) {
      const opening = method === 'plugin.pane.open';
      if (opening) {
        if (params.placement && params.placement !== 'overlay') return this.workspacePane(method, params);
        if (params.itemId !== undefined) throw new AutomationError('invalid_params', 'Overlay panels have no item ID');
        const plugin = this.plugins.get(String(params.owner));
        if (!plugin || plugin.ctx.signal.aborted || !plugin.ctx.views.openOverlay(String(params.contribution))) {
          throw new AutomationError('unavailable', 'Plugin overlay is unavailable');
        }
      }
      const view = this.getPluginOverlay();
      const paneId = this.pluginPaneId;
      if (!view || !paneId || (params.paneId !== undefined ? params.paneId !== paneId :
          params.owner !== view.pluginId || params.contribution !== view.contributionId || params.itemId !== undefined)) {
        if (opening) throw new AutomationError('unavailable', 'Plugin overlay did not open');
        return this.workspacePane(method, params);
      }
      if (method === 'plugin.pane.focus') {
        if (!this.focusPluginOverlay()) throw new AutomationError('unavailable', 'Plugin overlay has no focus target');
        if (paneId !== this.pluginPaneId) throw new AutomationError('target_gone', 'Plugin overlay changed');
      }
      if (method === 'plugin.pane.close') this.setOverlay(null);
      return { owner: view.pluginId, contribution: view.contributionId, paneId };
    }
    if (method === 'pane.input.available') return typeof (this.state.layout?.Component as LayoutAutomation)?.paneInput === 'function';
    if (method === 'agent.view.available') return typeof (this.state.layout?.Component as LayoutAutomation)?.agentView === 'function';
    if (method === 'agent.view.set' || method === 'agent.view.clear') {
      const view = (this.state.layout?.Component as LayoutAutomation)?.agentView;
      if (!view) throw new AutomationError('unavailable', 'This Layout does not provide agent views');
      let lifetime: AbortSignal | undefined;
      const source = typeof params.source === 'string' ? params.source.trim() : '';
      if (method === 'agent.view.set' && source.startsWith('plugin:')) {
        const id = source.slice(7);
        if (!this.state.mods.plugins.some(plugin => plugin.id === id))
          throw new AutomationError('plugin_not_found', 'Unknown agent view owner');
        lifetime = this.plugins.get(id)?.ctx.signal;
        if (!lifetime || lifetime.aborted || this.isPluginDisabled(id))
          throw new AutomationError('plugin_disabled', 'Agent view owner is inactive');
      }
      try { return view(method, params, lifetime); }
      catch (error) { throw new AutomationError('invalid_agent_view', error instanceof Error ? error.message : 'Invalid view'); }
    }
    if (method === 'ui.inspect') return { layout: this.state.layout?.id ?? null, theme: this.state.themeId, overlay: this.state.overlay };
    if (method === 'server.reload_config') {
      const previous = this.state.settings;
      const [settings, keys] = await Promise.all([this.bridge.getSettings(), this.bridge.getKeys()]);
      this.patch({ settings, keys });
      this.refreshAppearance();
      this.applyZoom(settings.zoom);
      await this.handleModsSnapshot(await this.bridge.reloadMods());
      return { reloaded: true, layoutChanged: previous.layout !== settings.layout, themeChanged: previous.theme !== settings.theme };
    }
    if (method === 'ui.settings.set' && isAutomationRecord(params.patch)) {
      const settings = await this.setSettings(params.patch);
      return { applied: Object.fromEntries(Object.keys(params.patch).map((key) => [key, settings[key]])) };
    }
    if (method === 'ui.theme.set' || method === 'ui.layout.set') {
      const kind = method === 'ui.theme.set' ? 'theme' : 'layout';
      const id = String(params.name);
      const catalog = kind === 'theme' ? this.state.mods.themes : this.state.mods.layouts;
      if (!catalog.some((item) => item.id === id && !item.error)) throw new AutomationError('target_gone', 'Requested mod is unavailable');
      const settings = await this.setSettings({ [kind]: id });
      return { id: settings[kind] };
    }
    if (method === 'popup.close') {
      const wasOpen = this.state.overlay !== null;
      this.setOverlay(null);
      return { closed: wasOpen };
    }
    if (!target) throw new AutomationError('target_gone', 'Selection is unavailable');
    const key = spaceKey(target.machine, target.spaceId);
    const entry = findSpaceEntry(this.state.world, key);
    const tab = entry?.space.tabs.find((item) => item.id === target.tabId);
    const pane = tab && listPanes(tab.root).find((item) => item.id === target.paneId);
    if (!entry || (target.tabId && !tab) ||
      (target.paneId && (!pane || paneAddress(target.machine, pane) !== target.terminal))) {
      throw new AutomationError('target_gone', 'Target no longer matches the renderer');
    }
    if (agent) checkAgent(this.state.world, target, agent);
    if (method.endsWith('.focus')) {
      if (params.epoch !== undefined && params.epoch !== this.selectionEpoch) return { focused: false, reason: 'selection_changed' };
      if (method === 'space.focus') this.selectSpace(key);
      else if (method === 'tab.focus' && tab) this.selectTab(key, tab.id);
      else if (pane && tab) this.focusPane(key, tab.id, pane.id);
      return { ...target, focused: true };
    }
    if ((method === 'pane.copy_motion' || method === 'pane.copy_search') && target.terminal) {
      const result = this.manager.copyRequest(target.terminal, params as CopyRequest);
      if (!result) throw new AutomationError('unavailable', 'Terminal history is unavailable');
      return { paneId: target.paneId, ...result };
    }
    if (method === 'pane.edit_scrollback' && target.terminal) {
      const active = this.getActiveContext();
      if (active.address !== target.terminal || active.pane?.id !== target.paneId ||
          active.tabEntry?.tab.id !== target.tabId || active.spaceEntry?.key !== key) {
        throw new AutomationError('stale_target', 'Pane is no longer focused');
      }
      const text = this.manager.scrollbackText(target.terminal);
      if (text === null) throw new AutomationError('unavailable', 'Focused terminal history is unavailable');
      return text;
    }
    if ((method === 'pane.read' || method === 'pane.selection.read') && target.terminal) {
      const result = method === 'pane.read'
        ? this.manager.readText(target.terminal, { area: 'viewport', count: Number(params.lines ?? 50) })
        : this.manager.readSelection(target.terminal);
      if (result.status !== 'ready') throw new AutomationError('unavailable', 'Terminal surface is unavailable');
      return { ...result, ...('rows' in result ? { text: result.rows.map((row) => row.text + (row.wrapsToNext ? '' : '\n')).join('') } : {}),
        source: 'visible', terminal: target.terminal };
    }
    if ((method === 'pane.link.resolve' || method === 'pane.link.activate') && target.terminal) {
      const result = this.manager.viewportLink(target.terminal, Number(params.viewportRow), Number(params.col));
      if (!result) throw new AutomationError('stale_target', 'Terminal is no longer visible');
      if ((params.contentRevision !== undefined && params.contentRevision !== result.contentRevision) ||
          (params.offsetFromBottom !== undefined && params.offsetFromBottom !== result.offsetFromBottom)) {
        throw new AutomationError('stale_content', 'Terminal content or viewport changed');
      }
      const { url, ...resolution } = result;
      if (method === 'pane.link.resolve') return resolution;
      if (url) {
        // Activation is explicitly requested by automation. Physical clicks keep
        // their local browser behavior, even when a plugin matches this URL.
        for (const owner of [...this.plugins.keys()].sort()) {
          const plugin = this.plugins.get(owner);
          for (const handler of plugin?.module.linkHandlers ?? []) {
            if (!this.availablePluginCommand(plugin, handler.command) || !handler.pattern.test(url)) continue;
            await this.invokeAdvertisedCommand({
              owner, command: handler.command, args: { url, handlerId: handler.id },
            }, target, signal);
            return { url, handled: true };
          }
        }
      }
      return { url, handled: false };
    }
    if (method === 'pane.scroll' && target.terminal) {
      const scrollTop = this.manager.scrollRows(target.terminal, Number(params.delta));
      if (scrollTop === null) throw new AutomationError('unavailable', 'Terminal surface is not mounted');
      return { ...target, scrollTop };
    }
    if (method === 'pane.transfer' && tab) {
      const tabKey = tabKeyOf(key, tab.id);
      const selected = resolveActivePane(resolveActiveTab(entry, tab.id), this.state.view.focused[tabKey]);
      return { zoomed: !!this.state.view.zoomed[tabKey], paneId: selected?.id };
    }
    if (!tab) throw new AutomationError('unavailable', 'Tab geometry is unavailable');
    const tabKey = tabKeyOf(key, tab.id);
    const layout = this.state.layout?.Component as LayoutAutomation | undefined;
    if (method === 'pane.input.set') {
      const input = layout?.paneInput;
      const rightClick = params.rightClick === 'herdr' ? 'plug' : String(params.rightClick);
      if (!pane || !target.terminal || !input?.(target, rightClick))
        throw new AutomationError('unavailable', 'This pane cannot configure right-click routing');
      return { paneId: pane.id, rightClick };
    }
    if (method === 'pane.zoom' && pane) {
      const active = this.state.view.zoomed[tabKey] === pane.id;
      if (active !== params.zoom) this.toggleZoom(key, tab.id, pane.id);
      return { ...target, zoom: params.zoom };
    }
    if ((method === 'pane.swap' || method === 'pane.move') && pane) {
      const peer = listPanes(tab.root).find((item) => item.id === params.targetId);
      if (!peer || peer.id === pane.id) throw new AutomationError('target_gone', 'Peer Pane is unavailable in this Tab');
      this.movePane(tabKey, pane.id, peer.id, method === 'pane.swap' ? 'center' : params.direction as 'up' | 'down' | 'left' | 'right');
      return { ...target, peerId: peer.id };
    }
    if (method === 'pane.neighbor' || method === 'pane.edges' || method === 'pane.focus_direction') {
      if (!pane || !layout?.paneRects) throw new AutomationError('unavailable', 'Layout does not provide mounted Pane geometry');
      const rects = layout.paneRects(tabKey);
      if (method === 'pane.edges') return { ...target, edges: Object.fromEntries(directions.map((direction) => [direction, neighbor(rects, pane.id, direction)])) };
      const paneId = neighbor(rects, pane.id, params.direction as Direction);
      if (method === 'pane.focus_direction') {
        if (!paneId || !listPanes(tab.root).some((item) => item.id === paneId)) {
          throw new AutomationError('target_gone', 'No Pane in that direction');
        }
        this.focusPane(key, tab.id, paneId);
      }
      return { ...target, neighborId: paneId };
    }
    if (!layout?.effectiveArrangement) throw new AutomationError('unavailable', 'Layout does not provide an effective arrangement');
    if (method === 'layout.apply') {
      const next = parseArrangement(params.arrangement, tab.root);
      const signature = JSON.stringify(listPanes(tab.root).map((item) => [item.id, item.content.terminal]).sort());
      this.updateView((view) => {
        (view.layoutOverrides ??= {})[tabKey] = { root: next.root, signature };
        delete view.layoutOps?.[tabKey];
        if (view.swaps && typeof view.swaps === 'object') delete (view.swaps as Record<string, unknown>)[tabKey];
        for (const id of Object.keys(view.weights)) if (id.startsWith(`${tabKey}:`)) delete view.weights[id];
        view.zoomed[tabKey] = next.zoom;
        if (next.selection) view.focused[tabKey] = next.selection;
        else delete view.focused[tabKey];
        return view;
      });
      return { ...target, applied: true };
    }
    const root = layout.effectiveArrangement(tab.root, tabKey, this.state.view);
    const weights = (node: LayoutNode): number => viewWeight(this.state.view, tabKey, node.id) ?? node.size?.weight ?? 1;
    const tree = (node: LayoutNode) => arrangementTree(node, tabKey, this.state.view);
    if (method === 'pane.layout' || method === 'layout.export') return {
      ...target, version: 1, root: tree(root), zoom: this.state.view.zoomed[tabKey] ?? null, selection: this.state.view.focused[tabKey] ?? null,
    };
    if (method === 'layout.set_split_ratio' || method === 'pane.resize') {
      const find = (node: LayoutNode): LayoutNode | undefined => {
        if (node.id === params.containerId) return node;
        if (node.type !== 'block') for (const child of node.children) {
          const result = find(child);
          if (result) return result;
        }
      };
      const node = find(root);
      if (!node || node.type === 'block' || node.children.length !== 2) throw new AutomationError('unavailable', 'Target is not a binary split');
      const [first, second] = node.children;
      if (!first || !second) throw new AutomationError('unavailable', 'Split children are unavailable');
      const total = weights(first) + weights(second);
      const ratio = method === 'pane.resize' ? Math.min(0.9, Math.max(0.1, weights(first) / total + Number(params.delta))) : Number(params.ratio);
      this.setWeights(tabKey, { [first.id]: total * ratio, [second.id]: total * (1 - ratio) });
      return { ...target, root: tree(root), ratio };
    }
    throw new AutomationError('unavailable', 'The active Layout does not provide this operation');
  }

  async invokeAdvertisedCommand(params: Record<string, unknown>, target: RendererCall['target'], signal: AbortSignal): Promise<unknown> {
    const owner = String(params.owner);
    const id = String(params.command);
    const plugin = this.plugins.get(owner);
    const command = this.availablePluginCommand(plugin, id);
    const advertisement = command?.automation;
    if (!plugin || !command || !advertisement || plugin.ctx.signal.aborted) {
      throw new AutomationError('unavailable', 'Advertised command is unavailable');
    }
    if (advertisement.target && (!target ||
      (advertisement.target === 'tab' && !target.tabId) || (advertisement.target === 'pane' && !target.paneId))) {
      throw new AutomationError('invalid_params', 'Command requires an explicit target');
    }
    validate(advertisement.input as Schema, params.args ?? null, 'args');
    const combined = AbortSignal.any([signal, plugin.ctx.signal]);
    const key = target && spaceKey(target.machine, target.spaceId);
    const placement = target && key ? { machine: target.machine, spaceKey: key,
      tabKey: target.tabId ? tabKeyOf(key, target.tabId) : undefined,
      paneId: target.paneId, address: target.terminal ?? undefined } : undefined;
    const finish = this.pluginHistory.begin(owner, id, plugin.ctx.signal);
    let cancel: () => void = () => {};
    try {
      const retired = new Promise<never>((_, reject) => {
        cancel = () => reject(new AutomationError(plugin.ctx.signal.aborted ? 'provider_retired' : 'cancelled', 'Command provider or request ended'));
        if (combined.aborted) cancel();
        else combined.addEventListener('abort', cancel, { once: true });
      });
      const output = await Promise.race([retired, Promise.resolve().then(() => {
        combined.throwIfAborted();
        return command.run({ ...plugin.ctx, signal: combined, args: params.args, placement });
      })]);
      if (combined.aborted || this.plugins.get(owner) !== plugin) throw new AutomationError('provider_retired', 'Command provider retired');
      try {
        const encoded = JSON.stringify(output ?? null);
        if (encoded === undefined) throw new Error('Not JSON');
        const value: unknown = JSON.parse(encoded);
        validate(advertisement.output as Schema, value, 'result');
        finish('completed');
        return value;
      } catch { throw new AutomationError('invalid_result', 'Command result violates its advertised JSON contract'); }
    } catch (error) {
      finish(signal.aborted ? 'cancelled' : 'error');
      if (error instanceof AutomationError) throw error;
      this.reportPluginError(owner, messageOf(error), 'command');
      throw new AutomationError('command_failed', 'Plugin command failed');
    } finally {
      combined.removeEventListener('abort', cancel);
    }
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
    const key = tabKeyOf(spaceKeyValue, tabId);
    const tabEntry = this.findTabInWorld(this.state.world, key);
    const active = this.getActiveContext();
    const request = source === 'pointer' && active.tabEntry?.tabKey === tabKeyOf(spaceKeyValue, tabId) &&
      active.pane?.id === paneId ? 'cancel' : source;
    this.updateView((view) => {
      const previous = resolveActivePane(tabEntry, view.focused[key])?.id;
      view.activeSpace = spaceKeyValue;
      view.spaces[spaceKeyValue] = tabId;
      if (previous && previous !== paneId) {
        view.previousFocused = view.previousFocused || {};
        view.previousFocused[key] = previous;
      }
      view.focused[key] = paneId;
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
    const tabEntry = this.findTabInWorld(this.state.world, key);
    this.updateView((view) => {
      const previous = resolveActivePane(tabEntry, view.focused[key])?.id;
      if (previous && previous !== paneId) {
        view.previousFocused = view.previousFocused || {};
        view.previousFocused[key] = previous;
      }
      view.zoomed[key] = view.zoomed[key] === paneId ? null : paneId;
      view.focused[key] = paneId;
      return view;
    });
    this.focusActiveTerminal();
  }

  setWeight(tabKeyValue: string, nodeId: string, weight: number): void {
    this.setWeights(tabKeyValue, { [nodeId]: weight });
  }

  setWeights(tabKeyValue: string, weights: Record<string, number>): void {
    const changes: Record<string, number> = {};
    for (const [id, weight] of Object.entries(weights)) {
      const key = `${tabKeyValue}:${id}`;
      const value = Number.isFinite(weight) ? Math.max(0.001, Math.min(1e6, weight)) : 1;
      if (this.state.view.weights[key] !== value) changes[key] = value;
    }
    if (!Object.keys(changes).length) return;
    this.updateView((view) => {
      Object.assign(view.weights, changes);
      return view;
    }, 'resize');
  }

  movePane(
    tabKeyValue: string,
    sourcePaneId: string,
    targetPaneId: string,
    direction: 'up' | 'down' | 'left' | 'right' | 'center',
    preserveFocus = false,
  ): boolean {
    if (!sourcePaneId || !targetPaneId || sourcePaneId === targetPaneId) return false;
    if (!['up', 'down', 'left', 'right', 'center'].includes(direction)) return false;
    const tabEntry = this.findTabInWorld(this.state.world, tabKeyValue);
    if (!tabEntry) return false;
    const panes = listPanes(tabEntry.tab.root);
    const targetPane = panes.find(p => p.id === targetPaneId);
    if (!targetPane || !panes.some(p => p.id === sourcePaneId)) return false;
    const targetSlotWeight =
      viewWeight(this.state.view, tabKeyValue, targetPaneId) ?? targetPane?.size?.weight ?? 1;
    this.updateView((view) => {
      const raw = view.layoutOps;
      const all: Record<string, LocalPaneOp[]> =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
      const list = Array.isArray(all[tabKeyValue]) ? [...all[tabKeyValue]!] : [];
      if (direction === 'center') {
        list.push({ type: 'swap', a: sourcePaneId, b: targetPaneId });
        swapWeightKeys(view, tabKeyValue, sourcePaneId, targetPaneId);
      } else {
        const wrapperId = `nlocal-${list.length}-${direction}-${sourcePaneId}-${targetPaneId}`;
        list.push({
          type: 'move',
          source: sourcePaneId,
          target: targetPaneId,
          direction: direction as 'up' | 'down' | 'left' | 'right',
        });
        view.weights[`${tabKeyValue}:${wrapperId}`] = targetSlotWeight;
        view.weights[`${tabKeyValue}:${sourcePaneId}`] = 1;
        view.weights[`${tabKeyValue}:${targetPaneId}`] = 1;
      }
      all[tabKeyValue] = list;
      view.layoutOps = all;
      if (preserveFocus) return view;
      const previous = resolveActivePane(tabEntry, view.focused[tabKeyValue])?.id;
      if (previous && previous !== sourcePaneId) {
        view.previousFocused = view.previousFocused || {};
        view.previousFocused[tabKeyValue] = previous;
      }
      view.focused[tabKeyValue] = sourcePaneId;
      view.zoomed[tabKeyValue] = null;
      return view;
    });
    if (!preserveFocus) this.focusActiveTerminal();
    return true;
  }

  private findTabInWorld(world: WorldSnapshot, tabKeyValue: string): ActiveContext['tabEntry'] {
    for (const entry of listSpaces(world)) {
      const tab = listTabs(entry).find((t) => t.tabKey === tabKeyValue);
      if (tab) return tab;
    }
    return null;
  }

  focusTerminalAddress(address: string): void {
    const loc = findPaneByAddress(this.state.world, address, this.getActiveContext());
    if (loc) {
      this.focusPane(loc.spaceKey, loc.tabId, loc.paneId, true);
      return;
    }
    const terminal = terminalForAddress(this.state.world, address);
    if (terminal) this.addToast({ title: 'This terminal is not in an open pane', tone: 'info' });
  }

  getActiveContext(): ActiveContext {
    const { view, world } = this.state;
    const spaceEntry = this.missingPeerSelection ? null : resolveActiveSpace(world, view.activeSpace);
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
    let best: { id: string; edge: number; overlap: number; center: number } | null = null;
    for (const el of panes) {
      const id = el.dataset.plugPaneId;
      if (!id || id === paneId) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let aligned = false;
      let edge = 0;
      let overlap = 0;
      let center = 0;
      if (direction === 'left') {
        aligned = r.right <= a.left + 4;
        edge = Math.max(0, a.left - r.right);
        overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
        center = Math.abs(cy - acy);
      } else if (direction === 'right') {
        aligned = r.left >= a.right - 4;
        edge = Math.max(0, r.left - a.right);
        overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
        center = Math.abs(cy - acy);
      } else if (direction === 'up') {
        aligned = r.bottom <= a.top + 4;
        edge = Math.max(0, a.top - r.bottom);
        overlap = Math.min(a.right, r.right) - Math.max(a.left, r.left);
        center = Math.abs(cx - acx);
      } else if (direction === 'down') {
        aligned = r.top >= a.bottom - 4;
        edge = Math.max(0, r.top - a.bottom);
        overlap = Math.min(a.right, r.right) - Math.max(a.left, r.left);
        center = Math.abs(cx - acx);
      } else {
        continue;
      }
      if (!aligned || overlap <= 1) continue;
      const better =
        !best ||
        edge < best.edge - 0.5 ||
        (Math.abs(edge - best.edge) <= 0.5 && overlap > best.overlap + 0.5) ||
        (Math.abs(edge - best.edge) <= 0.5 &&
          Math.abs(overlap - best.overlap) <= 0.5 &&
          center < best.center);
      if (better) best = { id, edge, overlap, center };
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
    for (const theme of this.state.followingBackground ? [] : this.getEnabledThemes()) {
      add(
        'Themes',
        `Switch theme: ${theme.title}`,
        () => this.dispatchAction(`theme.select:${theme.id}`),
        theme.id,
      );
    }
    for (const entry of this.getPluginPalette()) {
      const plugin = this.plugins.get(entry.pluginId);
      items.push({
        group: 'Mods',
        title: entry.title,
        words: entry.words,
        key: JSON.stringify([entry.pluginId, entry.command, entry.args === undefined ? [] : [entry.args]]),
        run: async () => {
          if (!plugin || this.plugins.get(entry.pluginId) !== plugin || plugin.ctx.signal.aborted) return;
          const handled = await this.runPluginCommand(entry.command, entry.args, entry.pluginId);
          if (!handled) await this.dispatchBuiltinAction(entry.command, entry.args);
        },
      });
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

  async dispatchAction(actionString: string, args?: unknown, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (actionString.startsWith('plugin:')) {
      const parts = actionString.slice(7).split(':');
      try {
        if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error();
        const [owner, command] = parts.map(decodeURIComponent);
        if (await this.runPluginCommand(command!, args, owner)) return;
      } catch {}
      this.addToast({ title: 'Plugin command unavailable', body: actionString, tone: 'error' });
      return;
    }
    await this.dispatchBuiltinAction(actionString, args, true);
  }

  async closeEntry(entry: SpaceEntry, tabId?: string, paneId?: string): Promise<void> {
    const action = paneId ? 'pane.close' : tabId ? 'tab.close' : 'space.close';
    const result = await this.bridge.action(action, closeTarget(entry.machine, entry.space, tabId, paneId));
    if (isAutomationRecord(result) && Array.isArray(result.cleanupFailures) && result.cleanupFailures.length) {
      this.addToast({ title: 'Some terminals could not be closed', body: result.cleanupFailures.join(', '), tone: 'warning' });
    }
  }

  async closeTab(key: string, tabId: string): Promise<void> {
    const entry = findSpaceEntry(this.state.world, key);
    if (!entry) throw new Error('Close target disappeared');
    await this.closeEntry(entry, tabId);
    const tabKey = tabKeyOf(key, tabId);
    this.updateView((view) => {
      if (view.spaces[key] === tabId) delete view.spaces[key];
      delete view.focused[tabKey];
      delete view.zoomed[tabKey];
      return view;
    });
  }

  async dispatchTransientAction(action: string, address: string): Promise<void> {
    if (!action.startsWith('terminal.') || this.manager.getInputOwner() !== address) return;
    if (action === 'terminal.dismiss_transient') return this.layoutCommands.get(action)?.run();
    await this.dispatchBuiltinAction(action, undefined, false, address);
  }

  private async dispatchBuiltinAction(actionString: string, args?: unknown, allowPlugin = false, transient?: string): Promise<void> {
    const colon = actionString.indexOf(':');
    const name = colon >= 0 ? actionString.slice(0, colon) : actionString;
    const arg = colon >= 0 ? actionString.slice(colon + 1) : '';
    const ctx = this.getActiveContext();
    const { spaceEntry, tabEntry, pane, machine } = ctx;
    const activeAddress = transient ?? ctx.address;
    try {
      switch (name) {
        case 'space.new': {
          await this.getApi()?.spaceNew({ machine, inherit: true });
          break;
        }
        case 'space.close': {
          if (!spaceEntry) return;
          await this.closeEntry(spaceEntry);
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
          await this.getApi()?.tabNew(spaceEntry.key, spaceEntry.machine);
          break;
        }
        case 'tab.close': {
          if (!spaceEntry || !tabEntry) return;
          await this.closeTab(spaceEntry.key, tabEntry.tab.id);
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
          const requestedArgv = args && typeof args === 'object' && 'argv' in args ? args.argv : undefined;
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
          })) as { paneId?: string; containerId?: string } | null;
          // Geometry follows the authoritative snapshot. A delayed command
          // reply must not take focus back from a newer pane or tab selection.
          if (
            result?.paneId &&
            this.getActiveContext().pane?.id === pane.id &&
            this.getActiveContext().tabEntry?.tabKey === tabEntry.tabKey
          ) {
            this.updateView((view) => {
              view.previousFocused = view.previousFocused || {};
              view.previousFocused[tabEntry.tabKey] = pane.id;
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
          await this.closeEntry(spaceEntry, tabEntry.tab.id, pane.id);
          // Snapshot reconciliation promotes the sibling and resolves focus.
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
          this.movePane(tabEntry.tabKey, pane.id, neighbor, 'center', true);
          this.focusActiveTerminal();
          break;
        }
        case 'sidebar.toggle': {
          await this.setSettings({ sidebarCollapsed: !this.state.settings.sidebarCollapsed });
          break;
        }
        case 'terminal.clear_selection': {
          const owner = this.manager.getSelectionOwner();
          if (!owner || (transient && transient !== owner)) return;
          this.manager.clearSelection(owner);
          this.manager.focus(owner);
          break;
        }
        case 'terminal.copy_when_selected':
        case 'terminal.copy': {
          const owner = this.manager.getSelectionOwner();
          const target = transient ?? owner ?? activeAddress;
          if (!target) return;
          const result = await this.manager.copySelection(target);
          if (result.reason === 'failed') {
            this.addToast({
              title: 'Copy failed',
              body: 'The clipboard write was rejected.',
              tone: 'error',
            });
          }
          break;
        }
        case 'terminal.scroll_top':
        case 'terminal.scroll_bottom': {
          if (activeAddress) this.manager.scrollToEdge(activeAddress, name === 'terminal.scroll_top' ? 'top' : 'bottom');
          break;
        }
        case 'terminal.delete_word_forward': {
          // Let the line editor apply its own word boundaries with Meta+D.
          if (activeAddress) this.manager.restoreInputAndHandleKey(activeAddress, '\x1bd');
          break;
        }
        case 'terminal.input_start':
        case 'terminal.input_end': {
          if (!activeAddress) return;
          const key = name === 'terminal.input_start' ? 'Home' : 'End';
          const layout = this.state.layout?.Component as LayoutAutomation | undefined;
          const sequence = this.manager.acceptsBracketedPaste(activeAddress)
            ? layout?.inputBoundary?.(activeAddress, key) : undefined;
          this.manager.restoreInputAndHandleKey(activeAddress,
            sequence ?? new KeyboardEvent('keydown', { key, code: key, cancelable: true }));
          break;
        }
        case 'terminal.select_all': {
          const owner = this.manager.getSelectionOwner();
          const target = transient ?? owner ?? activeAddress;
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
        case 'terminal.paste':
        case 'terminal.paste_image': {
          if (!activeAddress) return;
          await this.bridge.action(name, {
            address: activeAddress,
            bracketedPaste: this.manager.acceptsBracketedPaste(activeAddress),
          });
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
          if (allowPlugin && await this.runPluginCommand(actionString, args)) return;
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
