import { readFileSync } from 'node:fs';
import type { TerminalInfo } from '@plug/sdk';

function key(name: string): string {
  return name.trim().toLowerCase().replace(/^herdr:/, '').replace(/[-_ ]/g, '');
}

// Only display names from the bundle. Terminal titles and status labels can
// contain user text, addresses or an entire command line.
export function loadProgramNames(file: string): Map<string, string> {
  const names = new Map<string, string>();
  try {
    for (const [name, aliases] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) {
      if (!Array.isArray(aliases)) continue;
      for (const alias of [name, ...aliases]) {
        if (typeof alias === 'string') names.set(key(alias), name);
      }
    }
  } catch { /* Notifications still work without the optional bundle. */ }
  return names;
}

export function notificationProgram(terminal: TerminalInfo, names: ReadonlyMap<string, string>): string | undefined {
  const app = terminal.status?.app;
  const reported = typeof app === 'string' && names.get(key(app));
  if (reported) return reported;
  const command = terminal.argv?.[0]?.split(/[\\/]/).pop()?.replace(/\.(exe|cmd|bat|ps1)$/i, '');
  return command ? names.get(key(command)) : undefined;
}
