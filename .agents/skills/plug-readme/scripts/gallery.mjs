// Run with a reviewed showcase run ID to refresh the gallery, or no arguments to check it.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const gallery = join(root, 'docs', 'screenshots');
const run = process.argv[2];
if (run) assert.match(run, /^plug-showcase-[a-z0-9]+-[a-z0-9]+$/);
const source = run ? join((await import('../../../../app/scripts/lib-run.mjs')).runsDir, run, 'screens') : gallery;
const readme = readFileSync(join(root, 'README.md'), 'utf8');
assert.doesNotMatch(readme, /<\/?(?:details|summary)\b/i, 'Keep README sections visible while scrolling. Use Markdown headings.');
assert.doesNotMatch(readme, /(?:[A-Z]:[\\/](?!\/)|file:\/\/|~[\\/]|\/(?:home|users)\/|\.runs[\\/]|--git-dir|\\\\\.\\pipe)/i);
const scenes = ['workspace', 'git', 'files', 'html'];
const files = scenes.map(scene => {
  const file = scene + '.png';
  assert.ok(readme.includes('docs/screenshots/' + file), file + ' is missing from README');
  const data = readFileSync(join(source, file));
  assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const w = data.readUInt32BE(16), h = data.readUInt32BE(20);
  const minWidth = 1000;
  const minHeight = 400;
  assert.ok(w >= minWidth && h >= minHeight && data.length > 10000, file + ' is unexpectedly small');
  console.log(file, w, h);
  return { file, data };
});
const animation = 'adjustments.gif';
assert.ok(readme.includes('docs/screenshots/' + animation));
const gif = readFileSync(join(source, animation));
assert.equal(gif.subarray(0, 6).toString(), 'GIF89a');
assert.ok(gif.readUInt16LE(6) >= 680 && gif.readUInt16LE(8) >= 400 && gif.includes('NETSCAPE2.0'));
files.push({ file: animation, data: gif });
console.log(animation, gif.length, 'bytes');
if (run) {
  mkdirSync(gallery, { recursive: true });
  for (const { file, data } of files) writeFileSync(join(gallery, file), data);
}
for (const [, link] of readme.matchAll(/(?:\]\(|(?:src|href)=")([^")]+)[")]/g)) {
  if (link.startsWith('https://')) continue;
  const file = link.split('#')[0];
  assert.ok(!file.startsWith('/') && !file.includes('..') && existsSync(resolve(root, file)), link);
}
console.log('README paths and gallery passed');
