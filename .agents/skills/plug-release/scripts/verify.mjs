import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const tag = process.argv[2];
assert.match(tag ?? '', /^v\d+\.\d+\.\d+$/, 'Expected vMAJOR.MINOR.PATCH');
const version = tag.slice(1);
const repo = 'itsbreaded/plug';
const release = JSON.parse(execFileSync('gh', [
  'release', 'view', tag, '--repo', repo, '--json', 'assets,isDraft,isPrerelease,tagName,url',
], { encoding: 'utf8' }));
assert.equal(release.tagName, tag);
assert.ok(!release.isDraft && !release.isPrerelease);
const latest = execFileSync('gh', ['api', 'repos/' + repo + '/releases/latest', '--jq', '.tag_name'], { encoding: 'utf8' });
assert.equal(latest.trim(), tag, 'Unexpected latest public release');

async function verify(name, manifest = false) {
  const asset = release.assets.find(a => a.name === name);
  assert.ok(asset?.size > 0, 'Missing or empty ' + name);
  const response = await fetch('https://github.com/' + repo + '/releases/download/' + tag + '/' + name,
    { signal: AbortSignal.timeout(300_000) });
  assert.equal(response.status, 200, name + ' HTTP ' + response.status);
  const sha256 = createHash('sha256');
  const sha512 = createHash('sha512');
  let size = 0;
  const chunks = [];
  for await (const bytes of response.body) {
    size += bytes.length;
    sha256.update(bytes);
    sha512.update(bytes);
    if (manifest) chunks.push(bytes);
  }
  assert.equal(size, asset.size);
  assert.equal('sha256:' + sha256.digest('hex'), asset.digest, name);
  console.log('Verified GitHub digest', name, size);
  return { text: Buffer.concat(chunks).toString('utf8'), size, hash: sha512.digest('base64') };
}

const name = 'Plug-Setup-' + version + '-x64.exe';
const { text } = await verify('latest.yml', true);
assert.equal(text.match(/^version: (.+)$/m)?.[1], version);
assert.equal(text.match(/^path: (.+)$/m)?.[1], name);
assert.equal(text.match(/^\s*- url: (.+)$/m)?.[1], name);
await verify(name + '.blockmap');
const installer = await verify(name);
assert.equal(Number(text.match(/^ +size: (\d+)$/m)?.[1]), installer.size);
assert.equal(text.match(/^sha512: (.+)$/m)?.[1], installer.hash);
assert.equal(text.match(/^ +sha512: (.+)$/m)?.[1], installer.hash);
console.log('Verified installer SHA-512 against the public feed', release.url);

await verify('Plug-' + version + '-linux-x64.deb');
await verify('Plug-' + version + '-mac-arm64.zip');
