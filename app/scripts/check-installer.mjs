import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { checkBundledMods } from './check-bundled-mods.mjs';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const output = join('dist', 'installer');
const installer = `Plug-Setup-${version}-x64.exe`;
const manifest = await readFile(join(output, 'latest.yml'), 'utf8');
const feed = await readFile(join(output, 'win-unpacked', 'resources', 'app-update.yml'), 'utf8');

assert.equal(manifest.match(/^version: (.+)$/m)?.[1], version);
assert.equal(manifest.match(/^path: (.+)$/m)?.[1], installer);
assert.match(feed, /^provider: github$/m);
assert.match(feed, /^owner: itsbreaded$/m);
assert.match(feed, /^repo: plug$/m);

const hash = createHash('sha512');
for await (const chunk of createReadStream(join(output, installer))) hash.update(chunk);
assert.equal(manifest.match(/^sha512: (.+)$/m)?.[1], hash.digest('base64'));
assert.ok((await stat(join(output, `${installer}.blockmap`))).size > 0);
const packaged = join(output, 'win-unpacked');
const bundle = join(packaged, 'resources', 'app');
await checkBundledMods(bundle);
const startup = JSON.parse(await readFile(join(bundle, 'packages', 'default-bundle', 'mods', 'harness-support', 'startup.json'), 'utf8'));
for (const path of ['bin/plug.exe', ...startup.windows.map(({ sourceExecutable }) => join('bin', 'harness', sourceExecutable))]) {
  assert.ok((await stat(join(packaged, path))).size > 0, path);
}
console.log(`Verified installer, blockmap and update feed for Plug ${version}.`);
