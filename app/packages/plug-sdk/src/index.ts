import type * as React from 'react';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type MachineRef = string | null;

export interface PaneBlock {
  /** Shared name set by pane.rename, independent of the running program title. */
  title?: string;
  id: string;
  type: 'block';
  content: { terminal?: string; mod?: string; props?: Record<string, unknown> };
  size?: { weight?: number; px?: number };
}

export interface SplitNode {
  id: string;
  type: 'row' | 'column';
  children: LayoutNode[];
  size?: { weight?: number; px?: number };
}

export type LayoutNode = PaneBlock | SplitNode;

export interface TabDoc {
  id: string;
  name?: string;
  root: LayoutNode;
}

export interface SpaceDoc {
  id: string;
  name?: string;
  folder?: string;
  tabs: TabDoc[];
  /** Snapshot only. Terminal bindings hidden from the displayed tree. */
  omitted?: Array<[tab: string, pane: string, terminal: string]>;
}

export interface SpaceDocValue {
  spaces: SpaceDoc[];
}

export interface MachineInfo {
  name: string;
  target?: string | null;
  host?: string | null;
  via?: boolean | null;
  temporary?: boolean | null;
  session?: string | null;
  connected?: boolean;
  version?: string | null;
  state?: string | null;
  error?: string | null;
  raw?: unknown;
}

export interface TerminalStatus {
  state?: string;
  label?: string;
  detail?: string | null;
  [key: string]: unknown;
}

/** Local presentation from automation. Never a process identity or native status. */
export interface TerminalPresentation {
  title?: string;
  displayAgent?: string;
  stateLabels?: Record<string, string>;
  tokens?: Record<string, string>;
}

export interface TerminalInfo {
  presentation?: TerminalPresentation;
  parent?: string | null;
  template?: string | null;
  address: string;
  id: string;
  machine: MachineRef;
  name?: string | null;
  title?: string | null;
  cwd?: string | null;
  argv?: string[];
  labels: Record<string, string>;
  state?: string;
  reason?: string | null;
  exit_code?: number | null;
  status?: TerminalStatus | null;
  status_ms?: number | null;
  turn?: number;
  created_ms?: number;
  raw?: unknown;
}

export interface MachineDoc {
  machine: MachineRef;
  spaces: SpaceDoc[];
  /** Time of the last complete document poll, unchanged by terminal events. */
  polledAt?: number;
  /** Spaces in the document hidden because all their terminals were missing. */
  omittedSpaces?: string[];
  error?: string | null;
}

export interface WorldSnapshot {
  connected: boolean;
  coreId: string | null;
  coreVersion: string | null;
  machines: MachineInfo[];
  terminals: TerminalInfo[];
  docs: MachineDoc[];
  updatedAt: number;
  error?: string | null;
}

export interface ModMeta {
  linked?: boolean;
  enabledByDefault?: boolean;
  id: string;
  kind: 'layout' | 'plugin' | 'theme';
  name: string;
  title: string;
  description?: string;
  version?: string;
  source: 'bundled' | 'user';
  url: string;
  file?: string;
  error?: string | null;
  palette?: Array<{ title: string; command: string; args?: unknown; words?: string }>;
}

export interface ModSnapshot {
  layouts: ModMeta[];
  plugins: ModMeta[];
  themes: ModMeta[];
  errors: Array<{ path: string; message: string }>;
  revision: number;
  moduleBaseUrl: string;
  bundledDir: string;
  userDir: string;
}

export type TerminalBackground =
  | { kind: 'plain' }
  | { kind: 'gradient'; from: string; to: string; opacity: number }
  | { kind: 'image'; path: string; fit: 'span' | 'app' | 'cover' | 'contain' | 'stretch' | 'tile'; opacity: number };

export interface ThemeTokens {
  terminalBackground?: TerminalBackground;
  name?: string;
  background: string;
  foreground: string;
  muted: string;
  dim: string;
  border: string;
  chrome: string;
  surface: string;
  raised: string;
  hover: string;
  selected: string;
  accent: string;
  working: string;
  workingIndicator?: 'spinner' | 'pulse';
  shadow?: string;
  scrim?: string;
  colorScheme?: 'light' | 'dark';
  blocked: string;
  done: string;
  danger: string;
  warning: string;
  scrollbar?: string;
  scrollbarHover?: string;
  resize?: string;
  resizeHover?: string;
  selectionBg?: string;
  ansi: string[];
  [key: string]: unknown;
}

export type NotificationKey = NotificationEvent | `plugin:${string}:${string}`;
export type NotificationEvent = 'done' | 'blocked' | 'error' | 'exit';

export interface NotificationPreferences {
  enabled: boolean;
  inApp: boolean;
  desktop: boolean;
  suppressFullscreen: boolean;
  respectDnd: boolean;
  private: boolean;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  display: string;
  duration: number;
  limit: number;
  animation: 'slide' | 'fade' | 'none';
  size: 'compact' | 'standard' | 'large';
  pauseHover: boolean;
  focused: boolean;
  group: boolean;
  sticky: boolean;
  dismissFocus: boolean;
  events: Partial<Record<NotificationKey, { inApp?: boolean; desktop?: boolean }>>;
}

export interface ThemeAdjustments {
  advanced: boolean;
  backgroundBrightness: number;
  backgroundHue: number;
  backgroundSaturation: number;
  accentHue: number;
  accentSaturation: number;
  accentBrightness: number;
}

export interface Settings {
  windowBorder?: boolean;
  themeAdjustments?: Record<string, ThemeAdjustments>;
  notifications: NotificationPreferences;
  layout: string;
  theme: string;
  appearanceOverrides?: string[];
  themeHue?: Record<string, number>;
  followTerminalBackground?: boolean;
  terminalBackgrounds?: { all?: TerminalBackground };
  terminalFontSize: number;
  terminalFontFamily: string;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  sounds: { enabled: boolean; tone?: string; events?: Partial<Record<NotificationKey, string>> };
  disabledMods: string[];
  enabledPlugins?: string[];
  [key: string]: unknown;
}

export type LocalPaneOp =
  | { type: 'move'; source: string; target: string; direction: 'up' | 'down' | 'left' | 'right' }
  | { type: 'swap'; a: string; b: string };

export interface LocalView {
  previousSpace?: string;
  previousTabs?: Record<string, string>;
  layoutState?: Record<string, Record<string, unknown>>;
  layoutOverrides?: Record<string, { signature: string; root: LayoutNode }>;
  activeSpace: string | null;
  spaces: Record<string, string>;
  focused: Record<string, string>;
  zoomed: Record<string, string | null>;
  weights: Record<string, number>;
  previousFocused?: Record<string, string>;
  sidebarWidth?: number;
  sidebarCollapsed?: boolean;
  layoutOps?: Record<string, LocalPaneOp[]>;
  settled?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface KeyMap {
  global: Record<string, string>;
  terminal: Record<string, string>;
  [section: string]: Record<string, string>;
}

export interface BootstrapInfo {
  userHome?: string;
  appHome: string;
  bundledDir: string;
  isolated: boolean;
  safeMode: boolean;
  coreEndpoint: string;
  coreId: string | null;
  coreVersion: string | null;
  appVersion: string;
  platform: string;
  moduleBaseUrl: string;
  dataDir: string;
  logsDir: string;
  sshHosts: string[];
}

export interface ToastMessage {
  terminalOrigin?: { coreId: string; peerId: string | null };
  terminalCreatedMs?: number;
  id: string;
  title: string;
  body?: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  terminalAddress?: string;
}

export type PluginNotification = Omit<ToastMessage, 'id' | 'terminalOrigin'> & { event: string };
export type DeliveredNotification = ToastMessage & (
  | { source: 'terminal'; event: NotificationEvent }
  | { source: 'plugin'; pluginId: string; event: string }
  | { source: 'automation'; event: 'show' }
);

export interface PluginSettingsField {
  group?: string;
  description?: string;
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'select' | 'textarea';
  default?: unknown;
  options?: Array<{ label: string; value: string }>;
}

export interface PluginHttpRequest {
  /** Abort this request without stopping other work. */
  signal?: AbortSignal;
  /** Deadline through response body consumption, 1..2147483647 ms. Defaults to 60000. */
  timeoutMs?: number;
  redirect?: 'error';
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
export interface PluginHost {
  /** Pass the detached window when opening from a child. Cancellation returns null. */
  pickDirectory(purpose?: string, owner?: Window): Promise<string | null>;
  openExternal(url: string): Promise<void>;
  realpath(path: string): Promise<string>;
  readText(path: string): Promise<string>;
  readTextIfExists(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  request(
    options: PluginHttpRequest,
  ): Promise<{ status: number; headers: Record<string, string>; body: string }>;
  /** Use @plug/node for the desktop's embedded Node.js runtime or @plug/cli for its CLI. */
  run(file: string, args?: string[], cwd?: string, timeoutMs?: number): Promise<{ stdout: string; stderr: string; code: number }>;
  /** Use @plug/node for a streaming helper in the desktop's embedded Node.js runtime. */
  spawn(file: string, args?: string[], options?: { cwd?: string }): Promise<PluginProcess>;
}

export interface PluginProcessChunk {
  stream: 'stdout' | 'stderr';
  bytes: Uint8Array;
}

export interface PluginProcessExit {
  code: number | null;
  signal: string | null;
}

export interface PluginProcess {
  /** Single consumer, in observed arrival order across both streams. */
  output: AsyncIterable<PluginProcessChunk>;
  completed: Promise<PluginProcessExit>;
  write(bytes: Uint8Array): Promise<void>;
  end(): Promise<void>;
  cancel(): Promise<void>;
}

export interface PluginSecrets {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  has(name: string): Promise<boolean>;
  delete(name: string): Promise<void>;
}

export type TerminalReadUnavailable = {
  status: 'unavailable';
  address: string;
  reason: 'missing' | 'initializing' | 'unmounted';
};

export type TerminalSelection = TerminalReadUnavailable | {
  status: 'ready';
  address: string;
  instanceId: string;
  owns: boolean;
  pending: boolean;
  available: boolean;
  text: string;
};

export interface TerminalReadOptions {
  area?: 'screen' | 'retained' | 'viewport';
  /** Zero-based offset within the selected area. Omit to read the newest rows. */
  start?: number;
  count?: number;
}

export type TerminalText = TerminalReadUnavailable | {
  status: 'ready';
  address: string;
  instanceId: string;
  buffer: 'primary' | 'alternate';
  area: NonNullable<TerminalReadOptions['area']>;
  start: number;
  totalRows: number;
  historyRows: number;
  /** Opaque guards for link resolution, available on viewport reads. */
  contentRevision?: string;
  offsetFromBottom?: number;
  truncated: boolean;
  rows: Array<{ text: string; wrapsToNext: boolean }>;
};

export interface TerminalOutputEvent {
  address: string;
  instanceId: string;
}

export interface PluginTerminalReader {
  /** Coalesced after output reaches the surface. Read a snapshot for text. Returns unsubscribe. */
  onOutput(address: string, listener: (event: TerminalOutputEvent) => void | Promise<void>): () => void;
  selection(address: string): TerminalSelection;
  read(address: string, options?: TerminalReadOptions): TerminalText;
}

export interface PluginWindowOptions {
  /** Stable per-plugin key for normal bounds. useDetachedWindow defaults to "panel". Use false for transient windows. */
  placementKey?: string | false;
  title?: string;
  width?: number;
  height?: number;
  /** Normal window dimensions in device-independent pixels, even when maximized. */
  onResize?(size: { width: number; height: number }): void;
}

export interface HtmlPreview {
  readonly owner: string;
  readonly documentId: string;
  readonly signal: AbortSignal;
  /** Send a JSON value to the document's plug-message event. */
  send(value: unknown): void;
  /** Document and extension events are untrusted input. */
  listen(handler: (value: unknown) => void): () => void;
  /** Run a bundled script with send, onMessage and signal in the frame. */
  attach(script: string): () => void;
}

export interface HtmlViews {
  Preview: import('react').ComponentType<{ documentId: string; html: string; title?: string }>;
  observe(handler: (view: HtmlPreview) => void): () => void;
}

export interface PluginContext {
  /** Absolute plugin directory for packaged executables and assets. */
  readonly packageDir?: string;
  pluginId: string;
  signal: AbortSignal;
  onCleanup(cleanup: PluginCleanup): void;
  host: PluginHost;
  terminal: PluginTerminalReader;
  secrets: PluginSecrets;
  log(message: string): void;
  views: {
    html: HtmlViews;
    slots(): readonly string[];
    /** Ask the Layout to re-read dynamic workspace.right items after a cache change. */
    refreshItems(): void;
    /** Temporarily replace the window's Layout until close, unload or a layout change. */
    previewLayout(
      create: (api: LayoutApi, close: () => void) => import('react').ComponentType,
      theme?: ThemeTokens,
    ): void;
    /** Reveal this plugin's right panel in the active Layout. */
    openWorkspace(contributionId: string, itemId?: string): boolean;
    openOverlay(contributionId: string): boolean;
    closeOverlay(): void;
  };
  /** Create an independent themed window, closed when the plugin unloads. */
  openWindow(options?: PluginWindowOptions): Window;
  /** React hook for a single detachable panel. Repeated opens focus its existing window. */
  useDetachedWindow(options?: PluginWindowOptions & { onNativeClose?(): void }): {
    child: Window | null;
    visible: boolean;
    setVisible(visible: boolean): void;
    open(): Window;
    close(): void;
  };
  createPortal: typeof import('react-dom').createPortal;
  React: typeof import('react');
  html(strings: TemplateStringsArray, ...values: unknown[]): import('react').ReactElement;
  api: {
    getState(): { world: WorldSnapshot; settings: Settings; view: LocalView; theme: ThemeTokens };
    getActiveAddress(): string | null;
    locatePane(address: string): { spaceKey: string; tabId: string; paneId: string; tabKey: string } | null;
    focusPane(spaceKey: string, tabId: string, paneId: string): void;
    toggleZoom(spaceKey: string, tabId: string, paneId: string): void;
    TerminalPreview: import('react').ComponentType<{ address: string }>;
    userHome(): string | undefined;
    /** Active profile root, including isolated runs and custom app homes. */
    appHome(): string | undefined;
    isIsolated(): boolean;
    listSpaces(): Array<{ key: string; machine: MachineRef; space: SpaceDoc; terminals: TerminalInfo[] }>;
    selectSpace(key: string): void;
    spaceNew(opts: { folder: string; machine: MachineRef }): Promise<unknown>;
    invokeCommand(id: string, args: Json, signal?: AbortSignal): Promise<unknown>;
    getPaletteItems(): Array<{ title: string; words?: string; group: string; run(): void | Promise<void> }>;
    useWorld(): WorldSnapshot;
    useTheme(): ThemeTokens;
    action(name: string, args?: Record<string, unknown>): Promise<unknown>;
    dispatchAction(name: string, args?: unknown): Promise<void>;
    bridge: {
      onWorld(callback: (world: WorldSnapshot) => void): () => void;
      acceptsBracketedPaste(address: string): boolean;
      writeClipboardText(text: string): Promise<{ ok: boolean }>;
      sendInput(address: string, bytes: Uint8Array | number[]): Promise<{ ok: boolean }>;
    };
  };
  storage: { get(key?: string): Promise<unknown>; set(value: unknown, key?: string): Promise<unknown> };
  getSetting(key: string, fallback?: unknown): unknown;
  /** Stored keys changed for this Plugin. No initial event. Returns unsubscribe. */
  onSettingsChange(listener: (keys: readonly string[]) => void | Promise<void>): () => void;
  setSetting(key: string, value: unknown): Promise<void>;
  notifications: {
    /** Report a screen observation for notification deduplication only. Never changes terminal status. */
    observeActivity(row: AgentActivityObservation, attention: boolean): Promise<void>;
    send(note: PluginNotification): Promise<void>;
    subscribe(listener: (note: DeliveredNotification) => void | Promise<void>): () => void;
  };
  notify(title: string, body?: string, tone?: ToastMessage['tone']): void;
}

export interface PluginCommand {
  title: string;
  /** Key of a plugin setting that must be true for this command to be available. */
  enabledBySetting?: string;
  automation?: {
    method?: string;
    resultKey?: string;
    description: string;
    target: 'space' | 'tab' | 'pane' | null;
    effects: string[];
    input: Record<string, unknown>;
    output: Record<string, unknown>;
  };
  run(ctx: PluginContext & { args?: unknown; placement?: PluginPlacement }): unknown | Promise<unknown>;
}

export interface AgentActivityObservation {
  coreId: string;
  peerId: string | null;
  address: string;
  createdMs: number;
  pid: number;
  /** When supplied, invalidate the estimate on foreground changes. */
  foregroundPid?: number | null;
  harness: string;
  state: 'idle' | 'working' | 'blocked';
}

export interface PluginPlacement {
  /** agent.activity slot. Withdraw the display-only observations on change or unmount. */
  publishAgentActivity?(rows: AgentActivityObservation[]): () => void;
  /** Leave the hosting surface after an explicit navigation request. */
  dismiss?(): void;
  itemId?: string;
  dock?: {
    hidden?: boolean;
    /** Retain the mounted panel outside the dock until it returns. */
    setDetached?(focus: (() => void) | null, restore?: boolean, launcher?: { visible: boolean; toggle(): void }): void;
    expanded: boolean;
    expand(value: boolean): void;
    close(): void;
    header(extra: import('react').ReactNode): import('react').ReactNode;
  };
  cwd?: string;
  spaceLabel?: string;
  terminals?: TerminalInfo[];
  space?: SpaceDoc;
  badge?(options: {
    label: string;
    tooltip?: string;
    tone?: 'accent' | 'working' | 'warning' | 'done';
    onClick?: () => void;
  }): import('react').ReactNode;
  placementId?: string;
  machine?: MachineRef;
  spaceKey?: string;
  tabKey?: string;
  paneId?: string;
  address?: string;
  active?: boolean;
}

export interface PluginPanelItem {
  id: string;
  title: string;
  detail?: string;
}

export interface PluginPanel {
  /** Pure, synchronous list of independently addressable workspace.right tools. */
  items?(ctx: PluginContext): PluginPanelItem[];
  searchIcon?: string;
  unframed?: boolean;
  /** Keep this right dock mounted after first use while hidden. */
  keepMounted?: boolean;
  /** Pure, synchronous request to open this workspace.right tool when a supporting Layout starts. */
  restoreOnStartup?(ctx: PluginContext, itemId?: string): boolean;
  slot?: string;
  title?: string;
  render(ctx: PluginContext, placement: PluginPlacement): unknown;
}

export interface PluginMenuItem {
  target: string;
  title: string;
  command: string;
  args?: Json;
}

export interface PluginViewRef {
  itemId?: string;
  pluginId: string;
  contributionId: string;
}

export type PluginReloadResult =
  | { status: 'ready'; generation: string }
  | { status: 'failed'; message: string }
  | { status: 'missing' | 'disabled' | 'superseded' };

export interface MenuAction {
  title: string;
  run?(): void | Promise<void>;
  items?: MenuAction[];
}

export interface ResolvedMenuAction extends MenuAction {
  key: string;
  disabled: boolean;
  items?: ResolvedMenuAction[];
}

/** Public panel metadata. The Layout receives neither the loader URL nor the render callback. */
export interface PluginView extends PluginViewRef, Pick<PluginPanel, 'searchIcon' | 'unframed' | 'keepMounted'>,
  Pick<PluginPanelItem, 'title' | 'detail'> {
  restoreOnStartup?: boolean;
}

export interface LayoutPluginApi {
  isPluginDisabled(id: string): boolean;
  loadPluginMenu(target: string, placement: PluginPlacement, signal: AbortSignal,
    append: (items: ResolvedMenuAction[]) => void): void;
  getPluginViews(slot: string): PluginView[];
  getPluginOverlay(): PluginViewRef | null;
  getPluginMenu(target: string, placement: PluginPlacement): Array<{ key: string; title: string; run(): Promise<void> }>;
  renderPluginPanels(slot: string, placement?: PluginPlacement, view?: PluginViewRef): import('react').ReactNode[];
  reloadPlugin(id: string): Promise<PluginReloadResult>;
  getPluginStatus(id: string): { active?: string; failed?: string; pending?: string; message?: string };
}

export interface PluginModule {
  activate?(ctx: PluginContext): void | PluginCleanup | Promise<void | PluginCleanup>;
  start?(ctx: PluginContext): void | PluginCleanup | Promise<void | PluginCleanup>;
  cleanupTimeoutMs?: number;
  rollbackOnStartFailure?: boolean;
  title?: string;
  description?: string;
  commands?: Record<string, PluginCommand>;
  /** Ordered pane.link.activate handlers. The advertised pane command receives {url, handlerId}. */
  linkHandlers?: Array<{ id: string; pattern: RegExp; command: string }>;
  palette?: Array<{ title: string; command: string; args?: unknown; words?: string }>;
  panels?: Record<string, PluginPanel>;
  menus?: PluginMenuItem[];
  provideMenu?(ctx: PluginContext, target: string, placement: PluginPlacement, signal: AbortSignal):
    MenuAction[] | Promise<MenuAction[]>;
  notifications?: Array<{ id: string; label: string }>;
  settings?: PluginSettingsField[];
}

export type PluginCleanup = () => void | Promise<void>;

export interface PaletteEntry {
  key?: string;
  title: string;
  words?: string;
  group: string;
  run(): void | Promise<void>;
}

export interface TerminalPaneProps {
  address: string;
  active?: boolean;
  transient?: boolean;
  autoFocus?: boolean;
  className?: string;
  renderStatus?: (status: { kind: 'error' | 'finished' | 'missing'; message: string; exitCode?: number }) => React.ReactNode;
}

export interface DocEntry {
  machine: string | null;
  spaces: SpaceDoc[];
  error?: string | null;
}

export interface SpaceEntry {
  machine: string | null;
  key: string;
  space: SpaceDoc;
  doc: DocEntry;
  index: number;
}

export interface TabEntry {
  machine: string | null;
  spaceKey: string;
  tabKey: string;
  space: SpaceDoc;
  tab: TabDoc;
  index: number;
}

export interface ActiveContext {
  spaceEntry: SpaceEntry | null;
  tabEntry: TabEntry | null;
  pane: PaneBlock | null;
  machine: string | null;
  address: string | null;
}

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

export interface LayoutStateSnapshot {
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
  layout: { id: string; pluginSlots?: string[]; error: string | null; loading: boolean } | null;
  overlay: string | null;
  pluginErrors: Record<string, string>;
  pluginRevision: number;
  toasts: UiToast[];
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
  TerminalBackdrop: React.ComponentType<{ value: TerminalBackground; onImageReady?: (path: string, image?: HTMLImageElement) => void }>;
  TerminalBackgroundGroup: React.ComponentType<{ scope?: 'span' | 'app'; children: React.ReactNode }>;
  TerminalPane: React.ComponentType<TerminalPaneProps>;
  // Reactive hooks
  notificationDisplays(): Promise<{ id: string; label: string }[]>;
  testNotification(): void;
  notificationSounds: string[];
  notificationSound(event: NotificationKey): string;
  previewNotificationSound(name: string): Promise<void>;
  assetUrl(url: URL, signal: AbortSignal): Promise<string>;
  useLayoutAppearance(options: LayoutAppearance): void;
  useLayoutCommand(name: string, run: () => void, shortcut?: string): void;
  useKernelState(): LayoutStateSnapshot;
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
  getState(): LayoutStateSnapshot;
  info(): BootstrapInfo | null;
  action(name: string, args?: Record<string, unknown>): Promise<unknown>;
  invokePluginCommand(owner: string, command: string, args: Json, signal: AbortSignal): Promise<unknown>;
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
    listSpaces: (world: WorldSnapshot) => SpaceEntry[];
    listTabs: (entry: SpaceEntry) => TabEntry[];
    listPanes: (node: LayoutNode) => PaneBlock[];
    paneAddress: (machine: MachineRef, pane: PaneBlock | null) => string | null;
    terminalForAddress: (world: WorldSnapshot, address: string | null) => TerminalInfo | null;
    findPaneByAddress: (world: WorldSnapshot, address: string, active?: ActiveContext) => { machine: MachineRef; spaceId: string; tabId: string; paneId: string; spaceKey: string; tabKey: string } | null;
    statusTone: (status: unknown) => 'working' | 'blocked' | 'done' | 'error' | 'idle';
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
  getPluginNotifications(): Array<{ key: NotificationKey; label: string; pluginId: string; title: string }>;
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

export type WorkspacePlacement = 'tab' | 'right' | 'zoomed';
export interface WorkspacePane {
  /** Allows main-window automation to refuse a detached tool before changing focus. */
  isDetached?(view: PluginViewRef): boolean;
  current?: { view: PluginViewRef; paneId: string; placement: WorkspacePlacement; element: HTMLElement };
  open(view: PluginView, placement: WorkspacePlacement): void;
  close(): void;
}
export type LayoutComponent = React.ComponentType & { workspacePane?: WorkspacePane };
export type LayoutFactory = (api: LayoutApi) => LayoutComponent;
