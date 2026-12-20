const { createRequire } = require('node:module');
const { basename, dirname, join } = require('node:path');

const folder = dirname(process.execPath);
const parent = dirname(folder);
const output = basename(parent) === 'automation' && basename(dirname(parent)) === 'out'
  ? dirname(parent)
  : join(parent, process.platform === 'darwin' ? '../Resources' : 'resources', 'app', 'out');
const load = createRequire(process.execPath);
// Recovery has to work before the desktop or its automation service starts.
if (process.argv[2] === 'recovery') {
  load(join(output, '..', 'packages', 'default-bundle', 'mods', 'session-restoration', 'cli.cjs')).main(process.argv.slice(3));
} else {
  load(join(output, 'main', 'automation-cli.js'));
}
