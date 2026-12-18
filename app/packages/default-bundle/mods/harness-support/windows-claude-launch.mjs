import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '-c', '-r', '--continue', '--resume', '--session-id', '--fork-session', '--from-pr', '--teleport',
  '--append-system-prompt', '--append-system-prompt-file', '--system-prompt', '--system-prompt-file',
  '--help', '-h', '--version', '-v', '--remote', '--remote-control', '--bare', '--input-format',
  'accept-program', 'agents', 'attach', 'auth', 'auto-mode', 'doctor', 'gateway', 'import', 'install',
  'logs', 'mcp', 'plugin', 'plugins', 'purge', 'respawn', 'rm', 'setup-token', 'stop', 'kill',
  'ultrareview', 'update', 'upgrade', 'help',
]);

export function planLaunch(shim, incoming) {
  return nativeLaunch(shim, incoming, 'claude', '2.1.352 (Claude Code)', passThrough);
}
