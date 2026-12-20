import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

// Vite reads external maps before transform hooks. WTerm 0.6.1 ships the
// maps without their TypeScript sources. Serve the JS itself in dev.
export async function loadWtermScript(id: string) {
  const file = id.split('?', 1)[0]!.replaceAll('\\', '/');
  if (!/\/node_modules\/@wterm\/(?:dom|core)\/dist\/[\w-]+\.js$/.test(file)) return;
  if (existsSync(file.replace(/\/dist\/([\w-]+)\.js$/, '/src/$1.ts'))) return;
  return (await readFile(file, 'utf8')).replace(/\/\/# sourceMappingURL=[\w-]+\.js\.map\s*$/, '');
}

// WTerm 0.6.1 has no option to disable its browser shortcut layer.
// Keep its IME, AltGr, repeat, key-up and terminal protocol handling intact.
// Fail the build if an upgrade moves either block.
export function terminalInput(code: string, id: string) {
  if (!id.split('?', 1)[0]!.replaceAll('\\', '/').endsWith('/@wterm/dom/dist/input.js')) return;
  code = code.replaceAll('\r\n', '\n');
  const remove = (start: string, end: string) => {
    const from = code.indexOf(start);
    const to = code.indexOf(end, from);
    if (from < 0 || to < 0) throw Error('Review WTerm keyboard integration after dependency change');
    code = code.slice(0, from) + code.slice(to);
  };
  remove('// Leave focus traversal', '// AltGr can appear');
  remove('if (!delivered &&\n            this.selectionActions &&', 'this.suppressedKeyUps.delete(keyId);');
  return code;
}
