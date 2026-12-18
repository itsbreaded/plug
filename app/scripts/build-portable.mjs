// Creates a portable Windows launch folder (dist/Plug-win32-x64/Plug.exe).
// No installer: Electron runtime + built out/ + bundled mods + runtime node_modules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { rcedit } from 'rcedit';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = path.join(appDir, 'node_modules', 'electron', 'dist');
const outDir = path.join(appDir, 'dist', 'Plug-win32-x64');
const appRoot = path.join(outDir, 'resources', 'app');

if (process.platform !== 'win32') {
  console.error('build-portable currently targets Windows only');
  process.exit(1);
}
if (!fs.existsSync(path.join(appDir, 'out', 'main', 'index.js'))) {
  console.error('Run npm run build first');
  process.exit(1);
}

const relativeOutput = path.relative(fs.realpathSync(appDir), fs.existsSync(outDir) ? fs.realpathSync(outDir) : outDir);
if (relativeOutput !== path.join('dist', 'Plug-win32-x64')) throw new Error('Unexpected portable output directory');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.cpSync(electronDir, outDir, { recursive: true });

const electronExe = path.join(outDir, 'electron.exe');
const plugExe = path.join(outDir, 'Plug.exe');
if (fs.existsSync(electronExe)) fs.renameSync(electronExe, plugExe);

fs.mkdirSync(appRoot, { recursive: true });
fs.writeFileSync(
  path.join(appRoot, 'package.json'),
  JSON.stringify(
    {
      name: 'plug-desktop',
      version: JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version,
      private: true,
      main: 'out/main/index.js',
    },
    null,
    2,
  ),
);
const buildOutput = path.join(appDir, 'out');
const nativeOutput = path.join(buildOutput, 'automation');
const packagedOutput = path.join(appRoot, 'out');
fs.cpSync(buildOutput, packagedOutput, { recursive: true, filter: (source) => source !== nativeOutput });
fs.mkdirSync(path.join(packagedOutput, 'automation'));
for (const file of ['pipe.cjs', 'parity.json']) {
  fs.copyFileSync(path.join(nativeOutput, file), path.join(packagedOutput, 'automation', file));
}
fs.mkdirSync(path.join(outDir, 'bin'));
const consoleLauncher = path.join(outDir, 'bin', 'plug.exe');
fs.copyFileSync(path.join(nativeOutput, 'launcher.exe'), consoleLauncher);
fs.mkdirSync(path.join(outDir, 'bin', 'harness'));
const harnessDir = path.join(appDir, 'packages', 'default-bundle', 'mods', 'harness-support');
const startup = JSON.parse(fs.readFileSync(path.join(harnessDir, 'startup.json'), 'utf8'));
for (const { sourceExecutable } of startup.windows) {
  if (!/^[a-zA-Z0-9-]+\.exe$/.test(sourceExecutable) ||
      !fs.existsSync(path.join(harnessDir, `windows-${path.parse(sourceExecutable).name}-launch.mjs`))) {
    throw new Error('Invalid bundled Windows harness launcher');
  }
  const shim = path.join(outDir, 'bin', 'harness', sourceExecutable);
  // A single Node runtime on filesystems that support hard links. Archives and FAT drives can use copies.
  try { fs.linkSync(consoleLauncher, shim); }
  catch { fs.copyFileSync(consoleLauncher, shim); }
}
for (const file of ['AUTOMATION.md', 'MODDING.md']) fs.copyFileSync(path.join(appDir, file), path.join(appRoot, file));
fs.cpSync(path.join(appDir, 'skills'), path.join(appRoot, 'skills'), { recursive: true });
fs.cpSync(path.join(appDir, 'packages', 'mod-template'), path.join(appRoot, 'packages', 'mod-template'), { recursive: true });
fs.cpSync(path.join(appDir, 'resources'), path.join(appRoot, 'resources'), { recursive: true });
fs.cpSync(path.join(appDir, 'packages', 'default-bundle'), path.join(appRoot, 'packages', 'default-bundle'), {
  recursive: true,
});
const version = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version;
if (!fs.existsSync(path.join(appDir, 'resources', 'icon.ico'))) {
  console.error('Missing resources/icon.ico; run npm run icons first');
  process.exit(1);
}
await rcedit(plugExe, {
  icon: path.join(appDir, 'resources', 'icon.ico'),
  'file-version': version,
  'product-version': version,
  'version-string': {
    ProductName: 'Plug',
    FileDescription: 'Plug',
    OriginalFilename: 'Plug.exe',
    InternalFilename: 'Plug',
    CompanyName: 'Plug',
  },
});
const runtimeModules = ['chokidar', 'readdirp', 'koffi', '@koromix/koffi-win32-x64'];
for (const mod of runtimeModules) {
  fs.cpSync(path.join(appDir, 'node_modules', mod), path.join(appRoot, 'node_modules', mod), { recursive: true });
}

const verifyEnv = { ...process.env };
for (const key of Object.keys(verifyEnv)) {
  if (key.toUpperCase() === 'NODE_OPTIONS' || key.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete verifyEnv[key];
}
const verify = spawnSync(plugExe, ['--version'], { cwd: outDir, env: verifyEnv, encoding: 'utf8', timeout: 15000, windowsHide: true });
console.log(`Portable Plug built at ${plugExe}`);
console.log(`  app payload: ${appRoot}`);
console.log(`  launch: ${plugExe}`);
if (verify.status !== 0) {
  console.warn('Note: Electron --version probe exit:', verify.status, (verify.stderr || '').slice(0, 200));
}
