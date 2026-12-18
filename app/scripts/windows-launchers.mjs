import fs from 'node:fs';
import path from 'node:path';

export function stageWindowsLaunchers(appDir, nativeOutput, binDir) {
  fs.mkdirSync(path.join(binDir, 'harness'), { recursive: true });
  const consoleLauncher = path.join(binDir, 'plug.exe');
  fs.rmSync(consoleLauncher, { force: true });
  fs.copyFileSync(path.join(nativeOutput, 'launcher.exe'), consoleLauncher);
  const harnessDir = path.join(appDir, 'packages', 'default-bundle', 'mods', 'harness-support');
  const startup = JSON.parse(fs.readFileSync(path.join(harnessDir, 'startup.json'), 'utf8'));
  for (const { sourceExecutable } of startup.windows) {
    if (!/^[a-zA-Z0-9-]+\.exe$/.test(sourceExecutable) ||
        !fs.existsSync(path.join(harnessDir, `windows-${path.parse(sourceExecutable).name}-launch.mjs`))) {
      throw new Error('Invalid bundled Windows harness launcher');
    }
    const shim = path.join(binDir, 'harness', sourceExecutable);
    fs.rmSync(shim, { force: true });
    // A single Node runtime on filesystems that support hard links. Archives and FAT drives can use copies.
    try { fs.linkSync(consoleLauncher, shim); }
    catch { fs.copyFileSync(consoleLauncher, shim); }
  }
}
