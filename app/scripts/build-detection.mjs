// Ship one self-contained worker. Loading a plugin must never require a
// package registry, Node on PATH or a separate Rust toolchain.
import { build } from 'esbuild';
import { readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const plugin = 'packages/default-bundle/mods/harness-support';
const licenses = ['smol-toml', 'rregex'].map(name =>
  '/* ' + name + '\n' + readFileSync(new URL('../node_modules/' + name + '/LICENSE', import.meta.url), 'utf8') + '\n*/');
await build({
  absWorkingDir: root,
  entryPoints: ['packages/harness-detection/detection-worker.mjs'],
  bundle: true, format: 'esm', target: 'es2022', minify: true,
  loader: { '.wasm': 'binary' },
  plugins: [{
    name: 'browser-regex',
    setup(build) {
      build.onResolve({ filter: /^rregex$/ }, () => ({ path: fileURLToPath(import.meta.resolve('rregex/web')) }));
    },
  }],
  banner: { js: licenses.join('\n') },
  outfile: plugin + '/generated/detection-worker.js',
});
// Older builds included a separate parser. Keep it out of packaged plugins.
rmSync(new URL('../' + plugin + '/generated/toml.js', import.meta.url), { force: true });
