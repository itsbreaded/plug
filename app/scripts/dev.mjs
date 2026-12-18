import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { appDir, prepareRun, startIsolatedCore, stopIsolatedCore, testWindowStatePath } from './lib-run.mjs';

const require = createRequire(import.meta.url);
const vitePackage = require.resolve('electron-vite/package.json');
const vite = resolve(dirname(vitePackage), require(vitePackage).bin['electron-vite']);
const run = prepareRun({ prefix: 'plug-dev' });

// Ctrl+C reaches the entire console process group. Wait for Vite and Electron
// to exit so the private core can be stopped in the finally block.
let interrupted = false;
process.on('SIGINT', () => { interrupted = true; });
try {
  await startIsolatedCore(run);
  if (!interrupted) {
    console.log('Plug development home:', run.appHome);
    const args = process.argv.slice(2);
    const separator = args.indexOf('--');
    const viteArgs = separator < 0 ? args : args.slice(0, separator);
    const electronArgs = separator < 0 ? [] : args.slice(separator + 1);
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [
        vite, 'dev', ...viteArgs, '--',
        `--app-home=${run.appHome}`, `--window-state=${testWindowStatePath}`, ...electronArgs,
      ], { cwd: appDir, env: run.env, stdio: 'inherit' });
      child.once('error', reject);
      child.once('close', code => resolve(code ?? 1));
    });
    process.exitCode = code;
  }
} finally {
  stopIsolatedCore(run);
}
