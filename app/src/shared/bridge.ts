import type {
  BootstrapInfo,
  KeyMap,
  LocalView,
  ModSnapshot,
  Settings,
  ToastMessage,
  WorldSnapshot,
} from '@plug/sdk';

export interface StreamAttachResult {
  address: string;
  channel: number;
  automaticInput: boolean;
  resizeNotifications: boolean;
  cols: number;
  rows: number;
  terminal: unknown;
  alreadyAttached: boolean;
}

export interface StreamDataEvent {
  address: string;
  data: Uint8Array;
}

export interface StreamClosedEvent {
  address: string;
  reason: unknown;
}

export interface DiagnosticsSnapshot {
  logs: Array<Record<string, unknown>>;
  mods: ModSnapshot;
  info: BootstrapInfo;
  errors: Array<{ path: string; message: string }>;
}

export interface PlugBridge {
  info(): Promise<BootstrapInfo>;
  windowMinimize(): Promise<{ ok: boolean }>;
  windowToggleMaximize(): Promise<{ ok: boolean; maximized: boolean }>;
  windowClose(): Promise<{ ok: boolean }>;
  isWindowMaximized(): Promise<{ maximized: boolean }>;
  onWindowMaximized(callback: (maximized: boolean) => void): () => void;
  getWorld(): Promise<WorldSnapshot>;
  diagnostics(): Promise<DiagnosticsSnapshot>;
  openFolder(
    kind: 'appHome' | 'userMods' | 'userLayouts' | 'userThemes' | 'logs' | 'bundled',
  ): Promise<string>;
  getSettings(defaultsOnly?: boolean): Promise<Settings>;
  setSettings(patch: Record<string, unknown>): Promise<Settings>;
  getKeys(defaultsOnly?: boolean): Promise<KeyMap>;
  setKeys(keys: unknown): Promise<KeyMap>;
  getView(): Promise<LocalView>;
  setView(view: LocalView): Promise<LocalView>;
  getPluginData(id: string): Promise<unknown>;
  setPluginData(id: string, value: unknown): Promise<unknown>;
  action(name: string, args?: Record<string, unknown>): Promise<unknown>;
  getMods(): Promise<ModSnapshot>;
  reloadMods(): Promise<ModSnapshot>;
  attachTerminal(opts: {
    address: string;
    cols: number;
    rows: number;
    display?: unknown;
    history?: number;
    preserveSize?: boolean;
  }): Promise<StreamAttachResult | null>;
  detachTerminal(address: string): Promise<{ ok: boolean }>;
  sendInput(address: string, bytes: Uint8Array | number[]): Promise<{ ok: boolean }>;
  sendReply(address: string, bytes: Uint8Array | number[]): Promise<{ ok: boolean }>;
  resizeStream(address: string, cols: number, rows: number): Promise<{ ok: boolean }>;
  focusStream(address: string, focused: boolean): Promise<{ ok: boolean }>;
  sendFacts(address: string, facts: Record<string, unknown>): Promise<{ ok: boolean }>;
  creditStream(address: string, bytes: number): Promise<{ ok: boolean }>;
  writeClipboardText(text: string): Promise<{ ok: boolean }>;
  onWorld(callback: (snapshot: WorldSnapshot) => void): () => void;
  onMods(callback: (snapshot: ModSnapshot) => void): () => void;
  onStreamData(callback: (event: StreamDataEvent) => void): () => void;
  onStreamClosed(callback: (event: StreamClosedEvent) => void): () => void;
  onStreamResize(callback: (event: { address: string; cols: number; rows: number }) => void): () => void;
  onNote(callback: (note: ToastMessage) => void): () => void;
  onLog(callback: (entry: Record<string, unknown>) => void): () => void;
}

export interface PlugTestBridge {
  saveClipboard(): Promise<{ ok: boolean }>;
  restoreClipboard(): Promise<{ ok: boolean }>;
  setClipboardText(text: string): Promise<{ ok: boolean }>;
  setClipboardImagePng(base64Png: string): Promise<{ ok: boolean }>;
  readClipboard(): Promise<{ hasText: boolean; text: string; hasImage: boolean }>;
}

declare global {
  interface Window {
    plug: PlugBridge;
    plugTest?: PlugTestBridge;
  }
}
