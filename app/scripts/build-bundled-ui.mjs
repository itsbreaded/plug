import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const entries = {
  'layouts/default': { forms: '*', 'panel-icons': 'panelIcon', layers: '*', navigation: 'searchPicker', palette: '*', resize: '*' },
  'layouts/minimal': { forms: '*', layers: 'layerCss', palette: '*' },
  'mods/session-restoration': { forms: '*' },
  'mods/jira': { forms: '*' },
  'mods/scheduler': { forms: '*', 'panel-icons': 'panelIcon', layers: '*' },
  'mods/files-git': { forms: '*', 'panel-icons': 'panelIcon', layers: '*', navigation: '*', viewport: '*' },
};

function publish(consumer, name, code) {
  const dir = join(root, 'packages/default-bundle', consumer, 'generated');
  fs.mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === code) return;
  fs.writeFileSync(file + '.tmp', code);
  fs.renameSync(file + '.tmp', file);
}

for (const [consumer, modules] of Object.entries(entries)) {
  const contents = Object.entries(modules).map(([file, names]) =>
    'export ' + (names === '*' ? '*' : '{ ' + names + ' }') + " from './" + file + ".js';").join('\n');
  const result = await build({
    stdin: { contents, resolveDir: join(root, 'bundled-ui') },
    bundle: true, write: false, format: 'esm', target: 'es2022',
  });
  publish(consumer, 'bundled-ui.js', result.outputFiles[0].text);
}

// Keep offline hook cleanup self-contained when Hermes is no longer installed.
const yaml = await build({
  stdin: { contents: "export { parseDocument } from 'yaml';", resolveDir: root },
  bundle: true, write: false, platform: 'node', format: 'cjs', minify: true, target: 'es2022',
});
publish('mods/session-restoration', 'yaml.cjs', yaml.outputFiles[0].text);
publish('mods/session-restoration', 'yaml.LICENSE', fs.readFileSync(join(root, 'node_modules/yaml/LICENSE'), 'utf8'));
