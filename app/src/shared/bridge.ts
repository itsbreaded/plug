import type {
  AgentActivityObservation,
  BootstrapInfo,
  KeyMap,
  LocalView,
  ModSnapshot,
  PluginHttpRequest,
  PluginHost,
  PluginProcessChunk,
  PluginProcessExit,
  Settings,
  DeliveredNotification,
  PluginNotification,
  ToastMessage,
  WorldSnapshot,
} from '@plug/sdk';

export interface ViewSelection {
  epoch: number;
  machine: string | null;
  spaceId: string | null;
  tabId: string | null;
  paneId: string | null;
  terminal: string | null;
  zoom: string | null;
}

export interface AppUpdateStatus {
  phase: 'unavailable' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error';
  currentVersion: string;
  availableVersion?: string;
  progress?: number;
}

export interface StreamAttachResult {
  address: string;
  channel: number;
  automaticInput: boolean;
  resizeNotifications: boolean;
  sizeControl?: boolean;
  preservedSize: boolean;
  cols: number;
  rows: number;
  terminal: unknown;
  alreadyAttached: boolean;
}

export interface StreamGrid {
  cols: number;
  rows: number;
  leads: boolean;
}

export interface StreamDataEvent {
  grid?: StreamGrid;
  address: string;
  channel: number;
  data: Uint8Array;
}

export interface StreamClosedEvent {
  address: string;
  channel?: number;
  reason: unknown;
}

export interface DiagnosticsSnapshot {
  logs: Array<Record<string, unknown>>;
  mods: ModSnapshot;
  info: BootstrapInfo;
  errors: Array<{ path: string; message: string }>;
}

export interface SettingsWrite {
  settings: Settings;
  revision: number;
}

export type HostOperation =
  | { kind: 'pickDirectory'; pluginId: string; purpose: string; frame?: string }
  | { kind: 'openExternal'; url: string }
  | { kind: 'realpath'; path: string }
  | { kind: 'readText' | 'readTextIfExists'; path: string }
  | { kind: 'writeText'; path: string; text: string }
  | { kind: 'request'; options: Omit<PluginHttpRequest, 'signal'> }
  | { kind: 'run'; file: string; args: string[]; cwd?: string; timeoutMs?: number };

export type ProcessRequest =
  | { kind: 'start'; file: string; args: string[]; cwd?: string }
  | { kind: 'write'; bytes: Uint8Array }
  | { kind: 'read' | 'end' | 'cancel' | 'complete' };

export type ProcessReply = PluginProcessChunk | PluginProcessExit | undefined;

export type SecretRequest =
  | { kind: 'set'; name: string; value: string }
  | { kind: 'get' | 'has' | 'delete'; name: string };

export interface PluginDiagnostic {
  id: string;
  source: 'bundled' | 'user';
  generation: string;
  stage: 'import' | 'activate' | 'start' | 'cleanup' | 'rollback' | 'command' | 'render' | 'event' | 'reload' | 'plugin';
  outcome: 'error' | 'ready' | 'info';
  message?: string;
}

export interface PlugBridge {
  onAutomation(callback: (call: import('./automation').RendererCall, subscribeAbort: (handler: () => void) => void) => Promise<unknown>): () => void;
  setPageZoom(factor: number): void;
  hostCall(id: string, operation: HostOperation): Promise<Awaited<ReturnType<PluginHost[HostOperation['kind']]>>>;
  hostCancel(id: string): void;
  pluginProcess(instance: string, handle: string, request: ProcessRequest): Promise<ProcessReply>;
  pluginSecret(id: string, request: SecretRequest): Promise<string | boolean | undefined>;
  providerChanged(owner: string, commands: string[]): void;
  pluginDiagnostic(record: PluginDiagnostic): void;
  info(): Promise<BootstrapInfo>;
  setWindowVisible(frame: string, visible: boolean): Promise<{ ok: boolean; visible?: boolean }>;
  onWindowVisible(frame: string, callback: (visible: boolean) => void): () => void;
  onWindowSize(frame: string, callback: (size: { width: number; height: number }) => void): () => void;
  windowDrag(dx: number, dy: number, start: boolean): void;
  windowMinimize(frame?: string): Promise<{ ok: boolean }>;
  windowToggleMaximize(frame?: string): Promise<{ ok: boolean; maximized: boolean }>;
  windowClose(frame?: string): Promise<{ ok: boolean }>;
  isWindowMaximized(frame?: string): Promise<{ maximized: boolean }>;
  onWindowMaximized(callback: (maximized: boolean) => void, frame?: string): () => void;
  getWorld(): Promise<WorldSnapshot>;
  diagnostics(): Promise<DiagnosticsSnapshot>;
  openFolder(
    kind: 'appHome' | 'userMods' | 'userLayouts' | 'userThemes' | 'logs' | 'bundled',
  ): Promise<string>;
  localFilePath(file: File): string;
  readBackgroundImage(path: string): Promise<Uint8Array>;
  getSettings(defaultsOnly?: boolean): Promise<Settings>;
  setSettings(patch: Record<string, unknown>): Promise<SettingsWrite>;
  setPluginSetting(id: string, key: string, value: unknown): Promise<SettingsWrite>;
  getKeys(defaultsOnly?: boolean): Promise<KeyMap>;
  setKeys(keys: unknown): Promise<KeyMap>;
  getView(): Promise<LocalView>;
  setView(view: LocalView, selection?: ViewSelection): Promise<LocalView>;
  getPluginData(id: string, key?: string): Promise<unknown>;
  setPluginData(id: string, value: unknown, key?: string): Promise<unknown>;
  action(name: string, args?: Record<string, unknown>): Promise<unknown>;
  getMods(): Promise<ModSnapshot>;
  reloadMods(pluginId?: string): Promise<ModSnapshot>;
  attachTerminal(opts: {
    address: string;
    cols: number;
    rows: number;
    display?: unknown;
    history?: number;
  }): Promise<StreamAttachResult | null>;
  detachTerminal(address: string): Promise<{ ok: boolean }>;
  sendInput(address: string, bytes: Uint8Array | number[]): Promise<{ ok: boolean }>;
  sendReply(address: string, bytes: Uint8Array | number[]): Promise<{ ok: boolean }>;
  resizeStream(address: string, cols: number, rows: number): Promise<{ ok: boolean }>;
  focusStream(address: string, focused: boolean): Promise<{ ok: boolean }>;
  sendFacts(address: string, facts: Record<string, unknown>): Promise<{ ok: boolean }>;
  creditStream(address: string, channel: number, bytes: number): Promise<{ ok: boolean }>;
  openTerminalLink(url: string): Promise<boolean>;
  writeClipboardText(text: string): Promise<{ ok: boolean }>;
  onWorld(callback: (snapshot: WorldSnapshot) => void): () => void;
  onTerminalTitle(callback: (change: { address: string; title: string }) => void): () => void;
  onMods(callback: (snapshot: ModSnapshot) => void): () => void;
  onStreamData(callback: (event: StreamDataEvent) => void): () => void;
  onStreamClosed(callback: (event: StreamClosedEvent) => void): () => void;
  onStreamResize(callback: (event: { address: string; cols: number; rows: number }) => void): () => void;
  getAppUpdate(): Promise<AppUpdateStatus>;
  checkAppUpdate(): Promise<void>;
  installAppUpdate(): Promise<void>;
  onAppUpdate(callback: (status: AppUpdateStatus) => void): () => void;
  observeActivity(row: AgentActivityObservation, attention: boolean): Promise<void>;
  sendPluginNote(pluginId: string, note: PluginNotification): Promise<void>;
  notificationDisplays(): Promise<{ id: string; label: string }[]>;
  onNote(callback: (delivery: { note: DeliveredNotification; desktop: boolean; viewing: boolean }) => void): () => void;
  onNotificationFocus(callback: () => void): () => void;
  previewSystemSound(): Promise<void>;
  onNotificationSound(callback: (tone: string) => void): () => void;
  sizeNoteWindow(height: number, preview: boolean): Promise<void>;
  activateDesktopNote(note: ToastMessage): Promise<boolean>;
  onLog(callback: (entry: Record<string, unknown>) => void): () => void;
}

export interface PlugTestBridge {
  saveClipboard(): Promise<{ ok: boolean }>;
  restoreClipboard(): Promise<{ ok: boolean }>;
  setClipboardText(text: string): Promise<{ ok: boolean }>;
  setClipboardImagePng(base64Png: string): Promise<{ ok: boolean }>;
  readClipboard(): Promise<{ hasText: boolean; text: string; hasImage: boolean }>;
  windowAccents(): Promise<(string | boolean)[]>;
  setWindowSize(width: number, height: number): Promise<{ ok: boolean; width?: number; height?: number }>;
}

declare global {
  interface Window {
    plug: PlugBridge;
    plugTest?: PlugTestBridge;
  }
}
