import fs from 'node:fs';
import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('.', import.meta.url));
const monaco = join(root, 'node_modules/monaco-editor');
const defaults = { absWorkingDir: root, bundle: true, minify: true, write: false, target: 'es2022' };

function replaceOnce(source, marker, replacement) {
  if (source.split(marker).length !== 2) throw Error('Unexpected Files & Git revision at ' + marker);
  return source.replace(marker, () => replacement);
}

export async function stage(source, output) {
  const path = relative(fs.realpathSync(source), fs.realpathSync(resolve(output, '..')));
  if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) throw Error('Stage outside the original mod');
  if (fs.existsSync(output)) throw Error('Destination already exists');
  if (JSON.parse(fs.readFileSync(join(source, 'mod.json'))).id !== 'imported-multiagent-git')
    throw Error('Expected the standalone Files & Git import');
  const controls = fs.readFileSync(join(source, 'gpui.js'), 'utf8');
  const hook = 'Editor: { new: (s) => input(s, true) },';
  const updated = "import { sourceEditor } from './source-editor.js';\n" +
    replaceOnce(controls, hook, 'Editor: sourceEditor(React, input),');
  const worker = await build({ ...defaults, entryPoints: ['monaco-editor/editor/editor.worker.js'] });
  const result = await build({
    ...defaults, entryPoints: ['engine.js'], format: 'esm', outfile: 'engine.js',
    loader: { '.ttf': 'dataurl' },
    define: { 'globalThis.MonacoEnvironment': 'localEnvironment' },
    banner: { js: 'const localEnvironment = { getWorker() { const url = URL.createObjectURL(new Blob([' +
      JSON.stringify(worker.outputFiles[0].text) +
      '], {type:"text/javascript"})); try { return new Worker(url) } finally { URL.revokeObjectURL(url) } } };' },
  });
  const asset = ext => result.outputFiles.find(file => file.path.endsWith(ext)).text;
  fs.mkdirSync(output);
  fs.cpSync(source, output, { recursive: true, filter(file) {
    if (fs.lstatSync(file).isSymbolicLink()) throw Error('Unexpected link in mod');
    return true;
  } });
  for (const name of ['LICENSE', 'ThirdPartyNotices.txt'])
    fs.copyFileSync(join(monaco, name), join(output, 'monaco-' + name), fs.constants.COPYFILE_EXCL);
  fs.copyFileSync(join(root, 'source-editor.js'), join(output, 'source-editor.js'), fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(join(output, 'engine.js'), asset('.js') + '\nexport const css = ' + JSON.stringify(asset('.css')), { flag: 'wx' });
  fs.writeFileSync(join(output, 'gpui.js'), updated);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , source, output] = process.argv;
  if (!source || !output) throw Error('Usage: node stage.mjs <original> <new-directory>');
  await stage(source, output);
}
