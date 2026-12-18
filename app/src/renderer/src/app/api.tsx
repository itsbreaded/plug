import { chordFromEvent } from './shortcut';
import type {
  BootstrapInfo,
  KeyMap,
  LocalView,
  ModMeta,
  ModSnapshot,
  PluginSettingsField,
  Settings,
  ThemeTokens,
  ToastMessage,
  WorldSnapshot,
} from '@plug/sdk';
import htm from 'htm';
import React, { Component, useSyncExternalStore } from 'react';
import type { Kernel, KernelState, UiToast } from './store';
import { TerminalPane, type TerminalPaneProps } from './TerminalPane';
import {
  type ActiveContext,
  findPaneByAddress,
  listPanes as listPanesUtil,
  listSpaces as listSpacesUtil,
  listTabs as listTabsUtil,
  paneAddress as paneAddressUtil,
  spaceKey,
  statusTone as statusToneUtil,
  tabKeyOf,
  terminalForAddress,
} from './world-utils';

export interface PaletteEntry {
  title: string;
  words?: string;
  group: string;
  run(): void | Promise<void>;
}

interface PluginBoundaryProps {
  kernel: Kernel;
  pluginId: string;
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

export interface LayoutApi {
  React: typeof React;
  html: (strings: TemplateStringsArray, ...values: unknown[]) => React.ReactElement;
  h: typeof React.createElement;
  TerminalPane: React.ComponentType<TerminalPaneProps>;
  bridge: typeof window.plug;
  // Reactive hooks
  useKernelState(): KernelState;
  useWorld(): WorldSnapshot;
  useSettings(): Settings;
  useView(): LocalView;
  useTheme(): ThemeTokens;
  useMods(): ModSnapshot;
  useOverlay(): string | null;
  useToasts(): UiToast[];
  // State/actions
  getState(): KernelState;
  info(): BootstrapInfo | null;
  action(name: string, args?: Record<string, unknown>): Promise<unknown>;
  dispatchAction(actionString: string, args?: unknown): Promise<void>;
  spaceNew(opts?: { name?: string; folder?: string; machine?: string | null }): Promise<unknown>;
  tabNew(
    spaceKeyValue: string,
    machine: string | null,
    opts?: { name?: string; folder?: string },
  ): Promise<unknown>;
  renameSpace(machine: string | null, spaceId: string, name: string): Promise<void>;
  renameTab(machine: string | null, spaceId: string, tabId: string, name: string): Promise<void>;
  addMachine(args: Record<string, unknown>): Promise<unknown>;
  removeMachine(name: string): Promise<void>;
  selectSpace(key: string): void;
  selectTab(spaceKeyValue: string, tabId: string): void;
  activatePane(spaceKeyValue: string, tabId: string, paneId: string): void;
  focusPane(spaceKeyValue: string, tabId: string, paneId: string, source?: 'navigation' | 'pointer'): void;
  toggleZoom(spaceKeyValue: string, tabId: string, paneId: string): void;
  setWeight(tabKeyValue: string, nodeId: string, weight: number): void;
  movePane(
    tabKeyValue: string,
    sourcePaneId: string,
    targetPaneId: string,
    direction: PaneDropDirection,
  ): void;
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
  previewThemeHue(value: number): void;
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
  renderPluginPanels(slot: string): React.ReactNode[];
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
    bridge: kernel.bridge,
    useKernelState: () => useKernelStore(kernel),
    useWorld: () => useKernelStore(kernel).world,
    useSettings: () => useKernelStore(kernel).settings,
    useView: () => useKernelStore(kernel).view,
    useTheme: () => useSyncExternalStore(kernel.subscribe, () => kernel.getState().theme),
    useMods: () => useKernelStore(kernel).mods,
    useOverlay: () => useKernelStore(kernel).overlay,
    useToasts: () => useKernelStore(kernel).toasts,
    getState: () => kernel.getState(),
    info: () => kernel.getState().info,
    action: (name, args) => kernel.bridge.action(name, args ?? {}),
    dispatchAction: (actionString, args) => kernel.dispatchAction(actionString, args),
    spaceNew: async (opts = {}) => {
      const machine = opts.machine ?? null;
      const result = (await kernel.bridge.action('space.new', {
        machine,
        name: opts.name,
        folder: opts.folder,
      })) as { spaceId?: string; tabId?: string; paneId?: string } | null;
      if (result?.spaceId) {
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
      const result = (await kernel.bridge.action('tab.new', {
        machine,
        spaceId: parsed.spaceId,
        name: opts.name,
        folder: opts.folder,
      })) as { tabId?: string; paneId?: string } | null;
      if (result?.tabId) {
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
    setWeight: (tabKeyValue, nodeId, weight) => kernel.setWeight(tabKeyValue, nodeId, weight),
    movePane: (tabKeyValue, sourcePaneId, targetPaneId, direction) =>
      kernel.movePane(tabKeyValue, sourcePaneId, targetPaneId, direction),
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
        const trimmed = folder.replace(/[\\/]+$/, '');
        const parts = trimmed.split(/[\\/]/);
        return parts[parts.length - 1] || trimmed;
      },
    },
    previewThemeHue: (value) => kernel.previewThemeHue(value),
    setSettings: (patch) => kernel.setSettings(patch),
    setKeys: (keys) => kernel.setKeys(keys),
    chordFromEvent,
    getPluginCommands: () => kernel.getPluginCommands().map(command => ({
      ...command,
      action: 'plugin:' + encodeURIComponent(command.pluginId) + ':' + encodeURIComponent(command.id),
    })),
    toggleMod: (kind, id) => kernel.toggleMod(kind, id),
    refreshMods: () => kernel.refreshMods(),
    openOverlay: (overlay) => kernel.setOverlay(overlay),
    notify: (input) => kernel.addToast(input),
    dismissToast: (id) => kernel.dismissToast(id),
    getPaletteItems: () => kernel.getPaletteItems(),
    getPluginPalette: () => kernel.getPluginPalette(),
    renderPluginPanels: (slot: string) =>
      kernel.getPluginPanels(slot).map((panel, index) =>
        React.createElement(
          PluginErrorBoundary,
          {
            key: `${panel.pluginId}:${slot}:${index}:${kernel.getState().pluginRevision}`,
            kernel,
            pluginId: panel.pluginId,
          },
          React.createElement(PluginPanelHost, { render: panel.render }),
        ),
      ),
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
