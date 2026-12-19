import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const monaco = join(root, 'node_modules/monaco-editor');
const output = join(root, 'packages/default-bundle/mods/files-git/generated');
const defaults = { absWorkingDir: root, bundle: true, minify: true, write: false, target: 'es2022' };

// Bind the worker factory inside this bundle. Other plugins can load a separate Monaco.
const worker = await build({ ...defaults, entryPoints: ['monaco-editor/editor/editor.worker.js'] });
const result = await build({
  ...defaults, entryPoints: ['scripts/files-git-engine.js'], format: 'esm', outfile: 'engine.js',
  loader: { '.ttf': 'dataurl' },
  define: { 'globalThis.MonacoEnvironment': 'localEnvironment' },
  banner: { js: 'const localEnvironment = { getWorker() { const url = URL.createObjectURL(new Blob([' +
    JSON.stringify(worker.outputFiles[0].text) +
    '], {type:"text/javascript"})); try { return new Worker(url) } finally { URL.revokeObjectURL(url) } } };' },
});
const asset = ext => result.outputFiles.find(file => file.path.endsWith(ext)).text;
fs.mkdirSync(output, { recursive: true });
for (const name of ['LICENSE', 'ThirdPartyNotices.txt'])
  fs.copyFileSync(join(monaco, name), join(output, name));
const code = asset('.js') + '\nexport const css = ' + JSON.stringify(asset('.css'));
const entry = join(output, 'engine.js');
if (!fs.existsSync(entry) || fs.readFileSync(entry, 'utf8') !== code) {
  fs.writeFileSync(entry + '.tmp', code);
  fs.renameSync(entry + '.tmp', entry);
}
