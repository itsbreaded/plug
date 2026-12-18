export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type MachineRef = string | null;

export interface PaneBlock {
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

export interface TerminalInfo {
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

export interface ThemeTokens {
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

export interface Settings {
  layout: string;
  theme: string;
  themeHue?: Record<string, number>;
  terminalFontSize: number;
  terminalFontFamily: string;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  sounds: { enabled: boolean };
  disabledMods: string[];
  [key: string]: unknown;
}

export type LocalPaneOp =
  | { type: 'move'; source: string; target: string; direction: 'up' | 'down' | 'left' | 'right' }
  | { type: 'swap'; a: string; b: string };

export interface LocalView {
  activeSpace: string | null;
  spaces: Record<string, string>;
  focused: Record<string, string>;
  zoomed: Record<string, string | null>;
  weights: Record<string, number>;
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
  id: string;
  title: string;
  body?: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  terminalAddress?: string;
}

export interface PluginSettingsField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'select' | 'textarea';
  default?: unknown;
  options?: Array<{ label: string; value: string }>;
}

export interface PluginCommand {
  title: string;
  run(ctx: unknown): unknown | Promise<unknown>;
}

export interface PluginModule {
  title?: string;
  description?: string;
  commands?: Record<string, PluginCommand>;
  palette?: Array<{ title: string; command: string; args?: unknown; words?: string }>;
  panels?: Record<string, { render(ctx: unknown): unknown }>;
  settings?: PluginSettingsField[];
}
