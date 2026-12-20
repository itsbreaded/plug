// Produce the same offline tree for dev, portable, installer and profile provisioning.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'out', 'authoring');
const read = name => fs.readFileSync(join(root, name), 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
const files = {};
function emit(name, text) {
  const target = join(output, name);
  fs.mkdirSync(dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  files[name] = hash(text);
}
function copyTree(folder, dest) {
  for (const entry of fs.readdirSync(join(root, folder), { withFileTypes: true })) {
    const path = folder + '/' + entry.name;
    const name = dest ? dest + '/' + entry.name : entry.name;
    if (entry.isDirectory()) copyTree(path, name);
    else if (entry.isFile()) emit(name.replace(/\.md\.in$/, '.md'), read(path));
  }
}

copyTree('authoring', '');
copyTree('packages/mod-template', 'templates/plugin');
copyTree('bundled-ui', 'bundled-ui');
// Examples must still resolve every import when copied to a fresh mod folder.
for (const example of ['restorable-panel', 'service']) {
  for (const file of ['forms.js','panel-icons.js','panel-window.js'])
    emit('examples/' + example + '/ui/' + file, read('bundled-ui/' + file));
}
copyTree('skills', 'skills');
const bundle = 'packages/default-bundle/';
for (const file of ['jira/main.js', 'files-git/worktrees/menu.js', 'files-git/panel-placement.js', 'files-git/panel-window.js']) {
  emit('references/' + file, read(bundle + 'mods/' + file));
}
emit('MODDING.md', read('MODDING.md')
  .replaceAll('packages/mod-template/', 'templates/plugin/')
  .replaceAll('packages/plug-sdk/src/index.ts', 'sdk/index.d.ts')
  .replaceAll('packages/default-bundle/mods/', 'references/')
  .replaceAll('authoring/docs/', 'docs/'));
emit('AUTOMATION.md', read('AUTOMATION.md').replaceAll('out/automation/parity.json', 'schemas/parity.json'));
emit('schemas/parity.json', read('src/shared/automation-parity.json'));
emit('skills/import-herdr-mod/SKILL.md', read('skills/import-herdr-mod/SKILL.md')
  .replaceAll('../../packages/default-bundle/', '../../docs/authoring.md')
  .replaceAll('../../packages/mod-template/', '../../templates/plugin/')
  .replace('The directory two levels above this file is the app root, distinct from the writable user profile.',
    'Find bundled source via the bundled path in the profile .plug/manifest.json.'));

const sdk = read('packages/plug-sdk/src/index.ts');
emit('sdk/index.d.ts', sdk);
for (const [name, dir] of [['react', '@types/react'], ['react-dom', '@types/react-dom'], ['csstype', 'csstype']]) {
  for (const file of ['index.d.ts', 'LICENSE', ...(name === 'react' ? ['global.d.ts'] : [])])
    emit('sdk/types/' + name + '/' + file, read('node_modules/' + dir + '/' + file));
}
const json = value => JSON.stringify(value, null, 2) + '\n';
emit('sdk/tsconfig.json', json({ compilerOptions: {
  module: 'ESNext', target: 'ES2022', moduleResolution: 'bundler', strict: true, noEmit: true, types: [],
  paths: { '@plug/sdk': ['./index.d.ts'], react: ['./types/react/index.d.ts'],
    'react-dom': ['./types/react-dom/index.d.ts'], csstype: ['./types/csstype/index.d.ts'] },
} }));
const appVersion = JSON.parse(read('package.json')).version;
const apiRevision = hash(sdk).slice(0, 16);
emit('sdk/package.json', json({ name: '@plug/sdk', version: appVersion, types: 'index.d.ts', private: true }));
const { outputFiles } = await build({ absWorkingDir: root, entryPoints: ['src/shared/automation.ts'],
  platform: 'node', bundle: true, format: 'esm', write: false });
const { protocol, methods } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
emit('schemas/automation.json', json({ version: protocol, methods }));
fs.writeFileSync(join(output, 'manifest.json'), json({ appVersion, apiRevision, files }));
