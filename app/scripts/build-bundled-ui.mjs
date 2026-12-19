import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const entries = {
  'layouts/default': { forms: '*', layers: '*', navigation: 'searchPicker', palette: '*', resize: '*' },
  'layouts/minimal': { forms: '*', layers: 'layerCss', palette: '*' },
  'mods/session-restoration': { forms: '*' },
  'mods/jira': { forms: '*' },
  'mods/files-git': { forms: '*', layers: '*', navigation: '*', viewport: '*' },
};

for (const [consumer, modules] of Object.entries(entries)) {
  const contents = Object.entries(modules).map(([file, names]) =>
    'export ' + (names === '*' ? '*' : '{ ' + names + ' }') + " from './" + file + ".js';").join('\n');
  const result = await build({
    stdin: { contents, resolveDir: join(root, 'bundled-ui') },
    bundle: true, write: false, format: 'esm', target: 'es2022',
  });
  const dir = join(root, 'packages/default-bundle', consumer, 'generated');
  fs.mkdirSync(dir, { recursive: true });
  const file = join(dir, 'bundled-ui.js');
  const code = result.outputFiles[0].text;
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === code) continue;
  fs.writeFileSync(file + '.tmp', code);
  fs.renameSync(file + '.tmp', file);
}
