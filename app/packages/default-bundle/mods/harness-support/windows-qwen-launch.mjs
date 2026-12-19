import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '-c', '--continue', '-r', '--resume', '--session-id', '--fork-session',
  '--system-prompt', '--append-system-prompt', '--safe-mode', '--acp', '--input-format',
  '--help', '-h', '--version', '-v', 'agents', 'attach', 'autofix-pr', 'auth', 'batch',
  'board', 'channel', 'extensions', 'hooks', 'mcp', 'memory', 'review', 'sandbox',
  'serve', 'daemon', 'sessions', 'update', 'managed-runtime-bootstrap', 'managed-runtime-bootstrap-worker',
]);

export function planLaunch(shim, incoming) {
  return nativeLaunch(shim, incoming, 'qwen',
    process.env.QWEN_CODE_RELAUNCH_ARGS || process.env.CLI_VERSION ? null : '0.30.6', passThrough);
}
