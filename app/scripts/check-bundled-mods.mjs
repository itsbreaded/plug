import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));

async function filesIn(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile())
    .map(entry => relative(root, join(entry.parentPath, entry.name))).sort();
}

export async function checkBundledMods(appPath) {
  for (const file of ['MODDING.md', 'AUTOMATION.md']) {
    assert.deepEqual(await readFile(join(appPath, file)), await readFile(join(app, file)), file);
  }
  for (const directory of ['packages/default-bundle', 'bundled-ui', 'skills', 'authoring', 'packages/mod-template', 'packages/plug-sdk', 'out/authoring']) {
    await compareTree(join(app, directory), join(appPath, directory));
  }
}

async function compareTree(source, packaged) {
  const files = await filesIn(source);
  assert.deepEqual(await filesIn(packaged), files, 'Bundled file list differs from source');
  for (const file of files) {
    const [original, installed] = await Promise.all([
      readFile(join(source, file)),
      readFile(join(packaged, file)),
    ]);
    assert.ok(original.equals(installed), `Bundled file differs from source: ${file}`);
  }
  console.log(`Verified ${files.length} bundled files against this version's source.`);
}
