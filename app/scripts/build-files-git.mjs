import './build-bundled-ui.mjs';
import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const monaco = join(root, 'node_modules/monaco-editor');
const generated = './packages/default-bundle/mods/files-git/generated';
const output = join(root, generated);
const defaults = { absWorkingDir: root, bundle: true, minify: true, write: false, target: 'es2022' };

fs.mkdirSync(output, { recursive: true });
function publish(name, code) {
  const entry = join(output, name);
  if (fs.existsSync(entry) && fs.readFileSync(entry, 'utf8') === code) return;
  fs.writeFileSync(entry + '.tmp', code);
  fs.renameSync(entry + '.tmp', entry);
}
async function worker(name, entry) {
  const result = await build({ ...defaults, entryPoints: [entry], format: 'iife' });
  publish(name + '.worker.js', 'export default ' + JSON.stringify(result.outputFiles[0].text));
}
async function bundle(name, entry, extra = {}) {
  const result = await build({
    ...defaults, entryPoints: [entry], format: 'esm', outfile: name + '.js',
    loader: { '.ttf': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' }, ...extra,
  });
  const asset = ext => result.outputFiles.find(file => file.path.endsWith(ext))?.text;
  publish(name + '.js', 'export const css = ' + JSON.stringify(asset('.css') ?? '') + ';\n' + asset('.js'));
}
for (const name of ['LICENSE', 'ThirdPartyNotices.txt'])
  publish(name, fs.readFileSync(join(monaco, name), 'utf8'));
await worker('editor', 'monaco-editor/editor/editor.worker.js');
await worker('typescript', 'scripts/files-git-typescript.js');
await worker('json', 'monaco-editor/languages/features/json/json.worker.js');
await bundle('engine', 'scripts/files-git-engine.js', {
  define: { 'globalThis.MonacoEnvironment': 'localEnvironment' },
  banner: { js: "import { localEnvironment } from '../workers.js';" },
});
await bundle('media', 'scripts/files-git-media.js');
await bundle('patch', 'scripts/files-git-patch.js');
await worker('search', 'scripts/files-git-search.js');
await bundle('notes', 'scripts/files-git-notes.js');
await bundle('diagrams', 'scripts/files-git-notes-diagrams.js');
await bundle('highlight', 'scripts/files-git-notes-highlight.js');

// Libraries with hooks must use the instance supplied by Plug's plugin API.
const ui = await build({
  ...defaults, format: 'cjs',
  stdin: {
    contents: [
      "export { useVirtualizer } from '@tanstack/react-virtual';",
      "export { Group, Panel, Separator } from 'react-resizable-panels';",
      "export { default as useMeasure } from 'react-use-measure';",
      "export { computePosition, flip, shift, autoUpdate } from '@floating-ui/dom';",
    ].join('\n'),
    resolveDir: root,
  },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
publish('controls.js', `export default function libraries({ React, createPortal }) {
  const jsx = (tag, props, key) => React.createElement(tag, key == null ? props : { ...props, key });
  const imports = {
    react: React,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: React.Fragment },
    'react-dom': { createPortal },
  };
  const module = { exports: {} };
  const require = name => imports[name];
  ${ui.outputFiles[0].text}
  return module.exports;
}`);

// The host loads view modules on demand, outside the Electron build graph.
// Check their syntax and linked exports without replacing the editable sources.
await build({
  ...defaults, entryPoints: [join(output, '..', 'main.js')], format: 'esm',
  // Explorer and review checkpoints serialize their file operations for a separate Node host.
  // Match relative to absWorkingDir. Absolute globs miss generated files on Windows.
  external: [generated + '/*', 'node:fs', 'node:path', 'node:child_process', 'node:os'],
});
