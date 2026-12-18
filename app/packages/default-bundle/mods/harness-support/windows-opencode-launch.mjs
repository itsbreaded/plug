import { join } from 'node:path';
import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '-c', '--continue', '-s', '--session', '--fork', '--attach', '--help', '-h', '--version', '-v',
  'attach', 'auth', 'serve', 'web', 'acp', 'agent', 'mcp', 'debug', 'models', 'session', 'upgrade',
  'export', 'import', 'github', 'stats', 'pr', 'db', 'completion', 'uninstall',
]);

export function planLaunch(shim, incoming) {
  return nativeLaunch(shim, incoming, 'opencode', '1.19.6', passThrough, () => {
    if (process.env.OPENCODE_CONFIG_CONTENT) return;
    process.env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ instructions: [join(import.meta.dirname, 'startup', 'plug.instructions.md')] });
  });
}
