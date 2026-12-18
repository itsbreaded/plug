import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createWriteStream, renameSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const latest = 'https://api.github.com/repos/itsbreaded/plug/releases/latest';
const downloads = 'https://github.com/itsbreaded/plug/releases/download/';
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
type Release = { tag_name: string; prerelease: boolean; draft: boolean;
  assets: { name: string; digest: string; size: number }[] };
type Package = { version: string; name: string; digest: string; size: number };

export function selectPackage(release: Release, current: string, platform: 'linux' | 'darwin'): Package | undefined {
  if (release.draft || release.prerelease || !release.tag_name?.startsWith('v')) return;
  const version = release.tag_name.slice(1);
  if (!stable.test(version) || !stable.test(current)) return;
  const parts = current.split('.').map(BigInt);
  const difference = version.split('.').map((part, i) => BigInt(part) - parts[i]!).find(n => n !== 0n);
  if (!difference || difference < 0n) return;
  const name = 'Plug-' + version + (platform === 'linux' ? '-linux-x64.deb' : '-mac-arm64.zip');
  const asset = release.assets.find(item => item.name === name);
  if (!asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) ||
      asset.size < 1 || asset.size > 1024 ** 3) throw Error('Missing or invalid release asset: ' + name);
  return { version, name, digest: asset.digest, size: asset.size };
}

export async function savePackage(response: Response, file: string, pkg: Package, progress: (percent: number) => void) {
  if (!response.ok || !response.body) throw Error('Package download failed: HTTP ' + response.status);
  const hash = createHash('sha256');
  let received = 0;
  const body = response.body;
  async function* chunks() {
    const reader = body.getReader();
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        received += result.value.byteLength;
        if (received > pkg.size) throw Error('Oversized update');
        hash.update(result.value);
        progress(received * 100 / pkg.size);
        yield result.value;
      }
    } finally { await reader.cancel(); }
  }
  await pipeline(chunks(), createWriteStream(file, { flags: 'wx', mode: 0o600 }));
  if (received !== pkg.size || 'sha256:' + hash.digest('hex') !== pkg.digest) throw Error('Update integrity check failed');
}

async function installMac(file: string, version: string) {
  const bundle = resolve(dirname(process.execPath), '../..');
  if (!bundle.endsWith('.app') || bundle.includes('/AppTranslocation/')) throw Error('Move Plug to Applications first');
  // Both renames must stay on the same volume. Never discard a backup after a failed restore.
  const stage = await mkdtemp(join(dirname(bundle), '.plug-update-'));
  let backedUp = false;
  try {
    await exec('/usr/bin/ditto', ['-x', '-k', file, stage]);
    const next = join(stage, 'Plug.app');
    const backup = join(stage, 'previous.app');
    const manifest = JSON.parse(await readFile(join(next, 'Contents/Resources/app/package.json'), 'utf8'));
    if (manifest.name !== 'plug-desktop' || manifest.version !== version) throw Error('Unexpected Mac package');
    await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict', next]);
    renameSync(bundle, backup);
    backedUp = true;
    try {
      renameSync(next, bundle);
    } catch (error) {
      renameSync(backup, bundle);
      backedUp = false;
      throw error;
    }
    backedUp = false;
  } finally {
    if (!backedUp) await rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

async function installDeb(file: string, version: string) {
  const { stdout } = await exec('/usr/bin/dpkg-deb', ['--show', '--showformat=${Package} ${Version} ${Architecture}', file]);
  if (stdout.trim() !== 'plug-desktop ' + version + ' amd64') throw Error('Unexpected Debian package: ' + stdout);
  await exec('/usr/bin/pkexec', ['/usr/bin/dpkg', '--install', file]);
}

// Match the event interface used by the Windows updater so the UI and scheduling stay shared.
export class UnixUpdater extends EventEmitter {
  private selected?: Package;
  private file?: string;

  private readonly platform: 'linux' | 'darwin';
  private readonly current: string;
  private readonly relaunch: () => void;

  constructor(platform: 'linux' | 'darwin', current: string, relaunch: () => void) {
    super();
    this.platform = platform;
    this.current = current;
    this.relaunch = relaunch;
  }

  async checkForUpdates() {
    const response = await fetch(latest, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error('GitHub update check failed: HTTP ' + response.status);
    this.selected = selectPackage(await response.json(), this.current, this.platform);
    if (this.selected) this.emit('update-available', { version: this.selected.version });
    else this.emit('update-not-available');
  }

  async downloadUpdate() {
    const pkg = this.selected;
    if (!pkg) throw Error('No update available');
    const dir = await mkdtemp(join(tmpdir(), 'plug-download-'));
    try {
      const file = join(dir, pkg.name);
      const response = await fetch(downloads + 'v' + pkg.version + '/' + pkg.name, { signal: AbortSignal.timeout(600000) });
      await savePackage(response, file, pkg, percent => this.emit('download-progress', { percent }));
      this.file = file;
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  async quitAndInstall() {
    const file = this.file;
    if (!file || !this.selected) throw Error('Missing verified package');
    this.file = undefined;
    try {
      if (this.platform === 'linux') await installDeb(file, this.selected.version);
      else await installMac(file, this.selected.version);
    } finally { await rm(dirname(file), { recursive: true, force: true }).catch(() => {}); }
    this.relaunch();
  }
}
