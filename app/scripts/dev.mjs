import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { trackRunProcess } from './run-cleanup.mjs';
import { appDir, prepareRun, startIsolatedCore, stopIsolatedCore, testWindowStatePath } from './lib-run.mjs';

const require = createRequire(import.meta.url);
const vitePackage = require.resolve('electron-vite/package.json');
const vite = resolve(dirname(vitePackage), require(vitePackage).bin['electron-vite']);
const args = process.argv.slice(2);
const separator = args.indexOf('--');
const viteArgs = separator < 0 ? args : args.slice(0, separator);
const electronArgs = separator < 0 ? [] : args.slice(separator + 1);
// Keep the checkout preference independent of disposable test data. Honor
// the previous location for checkouts that already opted in.
const useInstalledProfile = !viteArgs.includes('--isolated') && (
  existsSync(join(appDir, '.use-installed-profile')) || existsSync(join(appDir, '.runs', 'use-installed-profile'))
);
const run = prepareRun({ prefix: 'plug-dev' });
const profileArgs = useInstalledProfile
  ? [`--dev-runtime-home=${run.appHome}`]
  : [`--app-home=${run.appHome}`, `--window-state=${testWindowStatePath}`];

// Ctrl+C reaches the entire console process group. Wait for Vite and Electron
// to exit so the private core can be stopped in the finally block.
let interrupted = false;
process.on('SIGINT', () => { interrupted = true; });
try {
  if (!useInstalledProfile) await startIsolatedCore(run);
  if (!interrupted) {
    console.log(useInstalledProfile ? 'Using the installed Plug profile. Private dev files:' : 'Plug development home:', run.appHome);
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [
        vite, 'dev', ...viteArgs.filter(arg => arg !== '--isolated'), '--', ...profileArgs, ...electronArgs,
      ], { cwd: appDir, env: useInstalledProfile ? process.env : run.env, stdio: 'inherit' });
      trackRunProcess(run, child.pid);
      child.once('error', reject);
      child.once('close', code => resolve(code ?? 1));
    });
    process.exitCode = code;
  }
} finally {
  if (!useInstalledProfile) stopIsolatedCore(run);
}
