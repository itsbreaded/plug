import { join } from 'node:path';
import { nativeLaunch } from './windows-native.mjs';

const passThrough = new Set([
  '-c', '--continue', '-s', '--session', '--fork', '--cloud-fork', '--attach', '--help', '-h', '--version', '-v',
]);

export function planLaunch(shim, incoming) {
  const args = incoming[0] === '--plug-native-executable' ? incoming.slice(2) : incoming;
  // Never probe control commands, compact resume flags or a user-configured launcher.
  const fresh = (args.length === 0 || args[0] === 'run') && !args.some(arg => /^-[cs].+/.test(arg)) &&
    process.env.KILO_CONFIG_CONTENT === undefined && !process.env.KILO_BIN_PATH;
  return nativeLaunch(shim, incoming, 'kilo', fresh && '7.10.0', passThrough, () => {
    process.env.KILO_CONFIG_CONTENT = JSON.stringify({ instructions: [join(import.meta.dirname, 'startup', 'plug.instructions.md')] });
  });
}
