import { notificationChoice, notificationSounds, notificationTone } from '../../../shared/notification-sounds';
import { playTone } from './notification-audio';
import { chordFromEvent } from './shortcut';
import type {
  BootstrapInfo,
  LayoutPluginApi,
  LocalView,
  NotificationKey,
  ModMeta,
  ModSnapshot,
  PluginSettingsField,
  Settings,
  ThemeAdjustments,
  ThemeTokens,
  ToastMessage,
  WorldSnapshot,
} from '@plug/sdk';
import htm from 'htm';
import React, { Component, useSyncExternalStore } from 'react';
import type { Kernel, KernelState, UiToast } from './store';
import { TerminalBackdrop, TerminalBackgroundGroup } from './TerminalBackdrop';
import { TerminalPane, type TerminalPaneProps } from './TerminalPane';
import {
  type ActiveContext,
  type SpaceEntry,
  findPaneByAddress,
  listPanes as listPanesUtil,
  listSpaces as listSpacesUtil,
  listTabs as listTabsUtil,
  paneAddress as paneAddressUtil,
  resolveActivePane,
  resolveActiveTab,
  spaceKey,
  statusTone as statusToneUtil,
  tabKeyOf,
  terminalForAddress,
} from './world-utils';

export interface PaletteEntry {
  key?: string;
  title: string;
  words?: string;
  group: string;
  run(): void | Promise<void>;
}

interface PluginBoundaryProps {
  kernel: Kernel;
  pluginId: string;
  url: string;
  children?: React.ReactNode;
}

class PluginErrorBoundary extends Component<PluginBoundaryProps, { error: string | null }> {
  override state: { error: string | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  override componentDidCatch(error: unknown): void {
    this.props.kernel.reportPluginError(
      this.props.pluginId,
      error instanceof Error ? error.message : String(error),
      'render', this.props.url,
    );
  }

  override render(): React.ReactNode {
    if (this.state.error) {
      return React.createElement(
        'div',
        { className: 'plug-plugin-error', role: 'alert' },
        `Plugin "${this.props.pluginId}" panel crashed: ${this.state.error}`,
      );
    }
    return this.props.children;
  }
}

function PluginPanelHost({ render }: { render: () => unknown }): React.ReactElement | null {
  const node = render();
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (React.isValidElement(node)) return node as React.ReactElement;
  return React.createElement(React.Fragment, null, node as React.ReactNode);
}

export type PaneDropDirection = 'up' | 'down' | 'left' | 'right' | 'center';

export interface LayoutAppearance {
  theme?: string;
  fontFamily?: string;
  fontSize?: number;
  background?: string;
  backgroundOpacity?: number;
  terminalBackground?: ThemeTokens['terminalBackground'];
  foreground?: string;
  cursor?: string;
}

export interface LayoutApi extends LayoutPluginApi {
  React: typeof React;
  html: (strings: TemplateStringsArray, ...values: unknown[]) => React.ReactElement;
  h: typeof React.createElement;
  TerminalBackdrop: typeof TerminalBackdrop;
  TerminalBackgroundGroup: typeof TerminalBackgroundGroup;
  TerminalPane: React.ComponentType<TerminalPaneProps>;
  bridge: typeof window.plug;
  // Reactive hooks
  notificationDisplays(): Promise<{ id: string; label: string }[]>;
  testNotification(): void;
  notificationSounds: string[];
  notificationSound(event: NotificationKey): string;
  previewNotificationSound(name: string): Promise<void>;
  assetUrl(url: URL, signal: AbortSignal): Promise<string>;
  useLayoutAppearance(options: LayoutAppearance): void;
  useLayoutCommand(name: string, run: () => void, shortcut?: string): void;
  useKernelState(): KernelState;
  useWorld(): WorldSnapshot;
  useTerminalTitle(address: string): string | null;
  useSettings(): Settings;
  useView(): LocalView;
  setLayoutState(key: string, value: unknown): void;
  useTheme(): ThemeTokens;
  useMods(): ModSnapshot;
  useOverlay(): string | null;
  useNotificationFocus(): number;
  useToasts(): UiToast[];
  // State/actions
  getState(): KernelState;
  info(): BootstrapInfo | null;
  action(name: string, args?: Record<string, unknown>): Promise<unknown>;
  invokePluginCommand(owner: string, command: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown>;
  dispatchAction(actionString: string, args?: unknown): Promise<void>;
  pickDirectory(purpose: string, signal?: AbortSignal): Promise<string | null>;
  spaceNew(opts?: { name?: string; folder?: string; machine?: string | null; inherit?: boolean }): Promise<unknown>;
  tabNew(
    spaceKeyValue: string,
    machine: string | null,
    opts?: { name?: string; folder?: string; sourceTabId?: string },
  ): Promise<unknown>;
  renameSpace(machine: string | null, spaceId: string, name: string): Promise<void>;
  spaceClose(entry: SpaceEntry): Promise<void>;
  tabClose(spaceKeyValue: string, tabId: string): Promise<void>;
  renameTab(machine: string | null, spaceId: string, tabId: string, name: string): Promise<void>;
  addMachine(args: Record<string, unknown>): Promise<unknown>;
  removeMachine(name: string): Promise<void>;
  selectSpace(key: string): void;
  selectTab(spaceKeyValue: string, tabId: string): void;
  activatePane(spaceKeyValue: string, tabId: string, paneId: string): void;
  focusPane(spaceKeyValue: string, tabId: string, paneId: string, source?: 'navigation' | 'pointer'): void;
  toggleZoom(spaceKeyValue: string, tabId: string, paneId: string): void;
  setWeights(tabKeyValue: string, weights: Record<string, number>): void;
  setWeight(tabKeyValue: string, nodeId: string, weight: number): void;
  movePane(
    tabKeyValue: string,
    sourcePaneId: string,
    targetPaneId: string,
    direction: PaneDropDirection,
  ): void;
  terminalMouseTracking(address: string): boolean;
  focusTerminalAddress(address: string): void;
  getActiveAddress(): string | null;
  getActiveContext(): ActiveContext;
  helpers: {
    listSpaces: typeof listSpacesUtil;
    listTabs: typeof listTabsUtil;
    listPanes: typeof listPanesUtil;
    paneAddress: typeof paneAddressUtil;
    terminalForAddress: typeof terminalForAddress;
    findPaneByAddress: typeof findPaneByAddress;
    statusTone: typeof statusToneUtil;
    shortPath(folder: string | null | undefined): string;
  };
  previewThemeHue(value: number | Partial<ThemeAdjustments>): void;
  previewTerminalBackgrounds(value: Settings['terminalBackgrounds']): void;
  setSettings(patch: Record<string, unknown>): Promise<Settings>;
  setKeys(keys: unknown): Promise<void>;
  chordFromEvent(event: KeyboardEvent): string | null;
  getPluginCommands(): Array<{id: string; title: string; pluginId: string; action: string}>;
  toggleMod(kind: 'plugin', id: string): Promise<void>;
  refreshMods(): Promise<void>;
  openOverlay(overlay: string | null): void;
  notify(input: {
    title: string;
    body?: string;
    tone?: ToastMessage['tone'];
    terminalAddress?: string;
    id?: string;
  }): string;
  dismissToast(id: string): void;
  getPaletteItems(): PaletteEntry[];
  getPluginPalette(): Array<{
    title: string;
    command: string;
    args?: unknown;
    words?: string;
    pluginId: string;
  }>;
  getPluginNotifications(): ReturnType<Kernel['getPluginNotifications']>;
  getPluginSettingsSchemas(): Array<{ pluginId: string; title: string; fields: PluginSettingsField[] }>;
  getPluginSetting(pluginId: string, key: string, fallback?: unknown): unknown;
  setPluginSetting(pluginId: string, key: string, value: unknown): Promise<void>;
  getEnabledLayouts(): ModMeta[];
  getEnabledThemes(): ModMeta[];
  getDiagnosticsSummary(): Array<{ path: string; message: string }>;
  openFolder(
    kind: 'appHome' | 'userMods' | 'userLayouts' | 'userThemes' | 'logs' | 'bundled',
  ): Promise<string>;
  writeClipboardText(text: string): Promise<void>;
}

// Runtime mods are selected from the kernel's watcher snapshot, so this import
// cannot be statically replaced by a build-time module graph.
const html = htm.bind(React.createElement) as unknown as LayoutApi['html'];

function useKernelStore(kernel: Kernel): KernelState {
  return useSyncExternalStore(kernel.subscribe, () => kernel.getState());
}

export function createLayoutApi(kernel: Kernel): LayoutApi {
  const api: LayoutApi = {
    React,
    html,
    h: React.createElement,
    TerminalPane,
    TerminalBackdrop,
    TerminalBackgroundGroup,
    notificationDisplays: () => kernel.bridge.notificationDisplays(),
    testNotification: () => {
      kernel.addToast({ title: 'Test notification', body: 'Your desktop notifications will appear here.',
        tone: 'success', desktop: true, preview: true });
    },
    notificationSounds,
    notificationSound: event => notificationChoice(kernel.getState().settings.sounds, event),
    previewNotificationSound(name) {
      if (name === 'Silent') return Promise.resolve();
      const tone = notificationTone(name);
      return tone ? playTone(tone) : kernel.bridge.previewSystemSound();
    },
    async assetUrl(url, signal) {
      const base = kernel.getState().mods.moduleBaseUrl;
      if (!base || !url.href.startsWith(base + '/')) throw Error('Expected a local mod asset');
      const response = await fetch(url, { signal, redirect: 'error' });
      if (!response.ok) throw Error(`Asset request failed (${response.status})`);
      const blob = await response.blob();
      signal.throwIfAborted();
      const href = URL.createObjectURL(blob);
      signal.addEventListener('abort', () => URL.revokeObjectURL(href), { once: true });
      return href;
    },
    useLayoutAppearance(options) {
      const { theme, fontFamily, fontSize, background, backgroundOpacity, foreground, cursor } = options;
      const backdrop = JSON.stringify(options.terminalBackground);
      React.useLayoutEffect(() => kernel.suggestAppearance({
        theme, fontFamily, fontSize, background, backgroundOpacity, foreground, cursor,
        terminalBackground: options.terminalBackground,
      }), [theme, fontFamily, fontSize, background, backgroundOpacity, foreground, cursor, backdrop]);
    },
    useLayoutCommand(name, run, shortcut) {
      React.useLayoutEffect(() => kernel.registerLayoutCommand(name, run, shortcut), [name, run, shortcut]);
    },
    bridge: kernel.bridge,
    useKernelState: () => useKernelStore(kernel),
    useWorld: () => useKernelStore(kernel).world,
    useTerminalTitle: address => useSyncExternalStore(
      React.useCallback(listener => kernel.subscribeTitle(address, listener), [address]),
      () => kernel.terminalTitle(address),
    ),
    useSettings: () => useKernelStore(kernel).settings,
    useView: () => useKernelStore(kernel).view,
    setLayoutState: (key, value) => {
      const id = kernel.getState().layout?.id;
      if (!id) return;
      kernel.updateView(view => {
        view.layoutState = { ...view.layoutState, [id]: { ...view.layoutState?.[id], [key]: structuredClone(value) } };
        return view;
      });
    },
    useTheme: () => useSyncExternalStore(kernel.subscribe, () => kernel.getState().theme),
    useMods: () => useKernelStore(kernel).mods,
    useOverlay: () => useKernelStore(kernel).overlay,
    useNotificationFocus: () => useKernelStore(kernel).notificationFocus,
    useToasts: () => useKernelStore(kernel).toasts,
    getState: () => kernel.getState(),
    info: () => kernel.getState().info,
    action: async (name, args = {}) => {
      if (name !== 'pane.swap') return kernel.bridge.action(name, args);
      const { machine, spaceId, tabId, a, b } = args;
      if ((machine != null && typeof machine !== 'string') || typeof spaceId !== 'string' ||
        typeof tabId !== 'string' || typeof a !== 'string' || typeof b !== 'string') return { ok: false };
      return { ok: kernel.movePane(tabKeyOf(spaceKey(machine ?? null, spaceId), tabId), a, b, 'center', true) };
    },
    invokePluginCommand: (owner, command, args, signal) => kernel.invokeAdvertisedCommand({ owner, command, args }, undefined, signal),
    dispatchAction: (actionString, args) => kernel.dispatchAction(actionString, args),
    pickDirectory: async (purpose, signal) => {
      signal?.throwIfAborted();
      const id = crypto.randomUUID();
      const cancel = () => kernel.bridge.hostCancel(id);
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const result = await kernel.bridge.hostCall(id, {
          kind: 'pickDirectory', pluginId: 'layout:' + kernel.getState().layout?.id, purpose,
        });
        signal?.throwIfAborted();
        return typeof result === 'string' ? result : null;
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    },
    spaceNew: async (opts = {}) => {
      const machine = opts.machine ?? null;
      const focusEpoch = kernel.getSelectionEpoch();
      const active = kernel.getActiveContext();
      const source = opts.inherit && active.machine === machine && active.address && active.spaceEntry && active.tabEntry && active.pane
        ? { spaceId: active.spaceEntry.space.id, tabId: active.tabEntry.tab.id, paneId: active.pane.id, address: active.address }
        : undefined;
      const result = (await kernel.bridge.action('space.new', {
        machine,
        name: opts.name,
        folder: opts.folder,
        source,
      })) as { spaceId?: string; tabId?: string; paneId?: string } | null;
      if (result?.spaceId && kernel.getSelectionEpoch() === focusEpoch) {
        const skey = spaceKey(machine, result.spaceId);
        kernel.updateView((view) => {
          view.activeSpace = skey;
          if (result.tabId) view.spaces[skey] = result.tabId;
          if (result.tabId && result.paneId) view.focused[tabKeyOf(skey, result.tabId)] = result.paneId;
          if (result.tabId) view.zoomed[tabKeyOf(skey, result.tabId)] = null;
          return view;
        }, 'navigation');
        kernel.focusActiveTerminal();
      }
      return result;
    },
    tabNew: async (spaceKeyValue, machine, opts = {}) => {
      const parsed = kernel.parseSpaceKey(spaceKeyValue);
      const focusEpoch = kernel.getSelectionEpoch();
      const { world, view } = kernel.getState();
      const entry = listSpacesUtil(world).find((item) => item.key === spaceKeyValue) ?? null;
      const tab = opts.sourceTabId && entry
        ? listTabsUtil(entry).find((candidate) => candidate.tab.id === opts.sourceTabId) ?? null
        : resolveActiveTab(entry, view.spaces[spaceKeyValue]);
      if (opts.sourceTabId && !tab) throw new Error('Source tab is no longer available');
      const pane = resolveActivePane(tab, tab ? view.focused[tab.tabKey] : undefined);
      const address = paneAddressUtil(machine, pane);
      const source = tab && pane && address ? { spaceId: parsed.spaceId, tabId: tab.tab.id, paneId: pane.id, address } : undefined;
      const result = (await kernel.bridge.action('tab.new', {
        machine,
        spaceId: parsed.spaceId,
        name: opts.name,
        folder: opts.folder,
        source,
      })) as { tabId?: string; paneId?: string } | null;
      if (result?.tabId && kernel.getSelectionEpoch() === focusEpoch) {
        const tkey = tabKeyOf(spaceKeyValue, result.tabId);
        kernel.updateView((view) => {
          view.activeSpace = spaceKeyValue;
          view.spaces[spaceKeyValue] = result.tabId!;
          if (result.paneId) view.focused[tkey] = result.paneId;
          view.zoomed[tkey] = null;
          return view;
        }, 'navigation');
        kernel.focusActiveTerminal();
      }
      return result;
    },
    spaceClose: entry => kernel.closeEntry(entry),
    tabClose: (key, tabId) => kernel.closeTab(key, tabId),
    renameSpace: async (machine, spaceId, name) => {
      await kernel.bridge.action('space.rename', { machine, spaceId, name });
      kernel.addToast({ title: 'Space renamed', tone: 'success' });
    },
    renameTab: async (machine, spaceId, tabId, name) => {
      await kernel.bridge.action('tab.rename', { machine, spaceId, tabId, name });
    },
    addMachine: async (args) => {
      const result = await kernel.bridge.action('machine.add', args);
      kernel.addToast({
        title: 'Machine added',
        body: String(args.name || args.target || ''),
        tone: 'success',
      });
      return result;
    },
    removeMachine: async (name) => {
      await kernel.bridge.action('machine.remove', { name });
      kernel.addToast({ title: 'Machine removed', body: name, tone: 'info' });
    },
    selectSpace: (key) => kernel.selectSpace(key),
    selectTab: (spaceKeyValue, tabId) => kernel.selectTab(spaceKeyValue, tabId),
    activatePane: (spaceKeyValue, tabId, paneId) =>
      kernel.focusPane(spaceKeyValue, tabId, paneId, false, 'pointer'),
    focusPane: (spaceKeyValue, tabId, paneId, source) => kernel.focusPane(spaceKeyValue, tabId, paneId, true, source),
    toggleZoom: (spaceKeyValue, tabId, paneId) => kernel.toggleZoom(spaceKeyValue, tabId, paneId),
    setWeights: (tabKeyValue, weights) => kernel.setWeights(tabKeyValue, weights),
    setWeight: (tabKeyValue, nodeId, weight) => kernel.setWeight(tabKeyValue, nodeId, weight),
    movePane: (tabKeyValue, sourcePaneId, targetPaneId, direction) =>
      kernel.movePane(tabKeyValue, sourcePaneId, targetPaneId, direction),
    terminalMouseTracking: address => kernel.manager.mouseTracking(address),
    focusTerminalAddress: (address) => kernel.focusTerminalAddress(address),
    getActiveAddress: () => kernel.getActiveAddress(),
    getActiveContext: () => kernel.getActiveContext(),
    helpers: {
      listSpaces: listSpacesUtil,
      listTabs: listTabsUtil,
      listPanes: listPanesUtil,
      paneAddress: paneAddressUtil,
      terminalForAddress,
      findPaneByAddress,
      statusTone: statusToneUtil,
      shortPath: (folder: string | null | undefined): string => {
        if (!folder) return '';
        if (/^(?:[a-z]:)?[\\/]+$/i.test(folder) || /^[/\\]{2}[^/\\]+[/\\][^/\\]+[/\\]*$/.test(folder)) return folder;
        const trimmed = folder.replace(/[\\/]+$/, '');
        const parts = trimmed.split(/[\\/]/);
        return parts[parts.length - 1] || trimmed;
      },
    },
    previewThemeHue: (value) => kernel.previewThemeHue(value),
    previewTerminalBackgrounds: value => kernel.previewTerminalBackgrounds(value),
    setSettings: (patch) => kernel.setSettings(patch),
    setKeys: (keys) => kernel.setKeys(keys),
    chordFromEvent,
    getPluginCommands: () => kernel.getPluginCommands().map(command => ({
      ...command,
      action: 'plugin:' + encodeURIComponent(command.pluginId) + ':' + encodeURIComponent(command.id),
    })),
    isPluginDisabled: (id) => kernel.isPluginDisabled(id),
    toggleMod: (kind, id) => kernel.toggleMod(kind, id),
    refreshMods: () => kernel.refreshMods(),
    openOverlay: (overlay) => kernel.setOverlay(overlay),
    notify: (input) => kernel.addToast(input),
    dismissToast: (id) => kernel.dismissToast(id),
    getPaletteItems: () => kernel.getPaletteItems(),
    getPluginPalette: () => kernel.getPluginPalette(),
    getPluginViews: (slot) => kernel.getPluginPanels(slot).map(panel => panel.view),
    getPluginOverlay: () => kernel.getPluginOverlay(),
    loadPluginMenu: (target, placement, signal, append) => kernel.loadPluginMenu(target, placement, signal, append),
    getPluginMenu: (target, placement) => kernel.getPluginMenu(target, placement),
    renderPluginPanels: (slot, placement, view) =>
      kernel.getPluginPanels(slot, placement, view).map((panel) =>
        React.createElement(
          PluginErrorBoundary,
          {
            key: JSON.stringify([panel.view.pluginId, panel.view.contributionId, panel.view.itemId, placement?.placementId, panel.url]),
            kernel,
            pluginId: panel.view.pluginId,
            url: panel.url,
          },
          React.createElement(PluginPanelHost, { render: panel.render }),
        ),
      ),
    reloadPlugin: (id) => kernel.reloadPlugin(id),
    getPluginStatus: (id) => kernel.getPluginStatus(id),
    getPluginNotifications: () => kernel.getPluginNotifications(),
    getPluginSettingsSchemas: () => kernel.getPluginSettingsSchemas(),
    getPluginSetting: (pluginId, key, fallback) => kernel.getPluginSetting(pluginId, key, fallback),
    setPluginSetting: (pluginId, key, value) => kernel.setPluginSetting(pluginId, key, value),
    getEnabledLayouts: () => kernel.getEnabledLayouts(),
    getEnabledThemes: () => kernel.getEnabledThemes(),
    getDiagnosticsSummary: () => kernel.getDiagnosticsSummary(),
    openFolder: (kind) => kernel.bridge.openFolder(kind),
    writeClipboardText: async (text) => {
      await kernel.bridge.writeClipboardText(text);
    },
  };
  return api;
}
