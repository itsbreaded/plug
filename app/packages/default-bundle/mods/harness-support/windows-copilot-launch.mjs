import { join } from 'node:path';
import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '--continue', '--resume', '-r', '--session-id', '--no-custom-instructions', '--acp', '--help', '-h', '--version',
  'help', 'init', 'login', 'logout', 'plugin', 'update', 'version', 'completion', 'mcp', 'hooks',
]);

export function planLaunch(shim, incoming) {
  return nativeLaunch(shim, incoming, 'copilot', 'GitHub Copilot CLI 1.0.128.', passThrough, () => {
    const directory = join(import.meta.dirname, 'startup');
    const existing = process.env.COPILOT_CUSTOM_INSTRUCTIONS_DIRS;
    if (!directory.includes(',') && !existing?.split(',').includes(directory)) {
      process.env.COPILOT_CUSTOM_INSTRUCTIONS_DIRS = [existing, directory].filter(Boolean).join(',');
    }
  });
}
