const { createRequire } = require('node:module');
const { basename, dirname, join } = require('node:path');

const folder = dirname(process.execPath);
const parent = dirname(folder);
const output = basename(parent) === 'automation' && basename(dirname(parent)) === 'out'
  ? dirname(parent)
  : join(parent, process.platform === 'darwin' ? '../Resources' : 'resources', 'app', 'out');
createRequire(process.execPath)(join(output, 'main', 'automation-cli.js'));
