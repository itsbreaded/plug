import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '-c', '-r', '--continue', '--resume', '--restore', '--from-claude', '--from-codex', '--from-agy',
  '--session-id', '--session', '--fork', '--system-prompt', '--append-system-prompt', '--help', '-h', '--version', '-v', '--export',

  'anonymize', 'auth', 'bench', 'browser-relay', 'clip', 'config', 'debug', 'dry-balance', 'install',
  'join', 'login', 'models', 'mv', 'play', 'plugin', 'render', 'render-system', 'search', 'session',
  'share', 'size-bench', 'stream', 'tiny-models', 'token', 'uninstall', 'update', 'usage',
]);

export function planLaunch(shim, incoming) {
  return nativeLaunch(shim, incoming, 'omp', 'omp/19.7.0', passThrough);
}
