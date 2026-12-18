import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '-c', '--continue', '-r', '--resume', '--session', '--session-id', '--fork',
  '--system-prompt', '--append-system-prompt', '--help', '-h', '--version', '-v', '--export',
  'install', 'remove', 'uninstall', 'update', 'list', 'config', 'auth', 'mcp',
]);

export function planLaunch(shim, incoming) {
  return nativeLaunch(shim, incoming, 'pi', '1.10.0', passThrough);
}
