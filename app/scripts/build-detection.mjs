// Keep the TOML reader in Harness Support's worker, independent of Node on the user's PATH.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const license = readFileSync(new URL('../node_modules/smol-toml/LICENSE', import.meta.url), 'utf8');
await build({
  absWorkingDir: root,
  stdin: { contents: "export { parse } from 'smol-toml'", resolveDir: root },
  bundle: true, format: 'iife', globalName: 'toml', target: 'es2022', minify: true,
  banner: { js: '/* smol-toml\n' + license + '\n*/' },
  outfile: 'packages/default-bundle/mods/harness-support/generated/toml.js',
});
