import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { savePackage, selectPackage } from '../src/main/unix-updater';

const digest = 'sha256:' + createHash('sha256').update('test').digest('hex');
const release = {
  tag_name: 'v0.1.10', draft: false, prerelease: false,
  assets: ['linux-x64.deb', 'mac-arm64.zip'].map(suffix => ({ name: 'Plug-0.1.10-' + suffix, size: 4, digest })),
};
it('selects only newer stable releases for this platform', () => {
  expect(selectPackage(release, '0.1.9', 'linux')?.name).toBe('Plug-0.1.10-linux-x64.deb');
  expect(selectPackage(release, '0.1.8', 'darwin')?.name).toBe('Plug-0.1.10-mac-arm64.zip');
  for (const version of ['0.1.10', '0.2.0', '1.0.0']) expect(selectPackage(release, version, 'linux')).toBeUndefined();
  for (const extra of [{ draft: true }, { prerelease: true }, { tag_name: 'v0.1.11-beta' }]) {
    expect(selectPackage({ ...release, ...extra }, '0.1.9', 'linux')).toBeUndefined();
  }
  expect(() => selectPackage({ ...release, assets: [] }, '0.1.9', 'linux')).toThrow('invalid release asset');
  expect(() => selectPackage({ ...release, assets: release.assets.map(a => ({ ...a, digest: '' })) }, '0.1.9', 'linux')).toThrow();
});

it('verifies response status, exact byte count and digest before installation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plug-integrity-'));
  try {
    const pkg = selectPackage(release, '0.1.9', 'linux')!;
    const progress = vi.fn();
    const file = join(dir, 'valid');
    await savePackage(new Response('test'), file, pkg, progress);
    expect(readFileSync(file, 'utf8')).toBe('test');
    expect(progress).toHaveBeenLastCalledWith(100);
    for (const input of ['tes', 'test!', 'fake']) {
      await expect(savePackage(new Response(input), join(dir, input), pkg, progress)).rejects.toThrow();
    }
    await expect(savePackage(new Response('test', { status: 403 }), file, pkg, progress)).rejects.toThrow('HTTP 403');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
