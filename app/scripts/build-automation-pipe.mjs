import './build-authoring.mjs';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const output = resolve('out/automation');
mkdirSync(output, { recursive: true });
const parity = JSON.parse(readFileSync(resolve('src/shared/automation-parity.json'), 'utf8'));
if (Object.keys(parity).length !== 102 || Object.values(parity).some(row => !row.owner || !row.status || !row.check)) {
  throw new Error('Invalid Herdr operation metadata');
}
writeFileSync(resolve(output, 'parity.json'), JSON.stringify(parity));

if (process.platform === 'win32') {
  copyFileSync(resolve('scripts/automation-pipe.cjs'), resolve(output, 'pipe.cjs'));
}
{
  const binDir = resolve(output, 'bin');
  mkdirSync(binDir, { recursive: true });
  const cli = resolve(binDir, process.platform === 'win32' ? 'plug.exe' : 'plug');
  const config = resolve(output, 'launcher.json');
  writeFileSync(config, JSON.stringify({
    main: resolve('scripts/automation-launcher.cjs'),
    output: cli,
    disableExperimentalSEAWarning: true,
    execArgvExtension: 'none',
  }));
  // Windows can briefly lock the previous executable between dev launches.
  for (let attempt = 0; ; attempt++) {
    const result = spawnSync(process.execPath, ['--build-sea', config], { encoding: 'utf8', windowsHide: true });
    if (result.status === 0) break;
    if (process.platform !== 'win32' || attempt >= 4 || !/resource busy or locked/i.test(result.stderr)) {
      throw result.error ?? new Error(result.stderr || 'Could not build the launcher. Use Node 26.');
    }
    await delay(200 * 2 ** attempt);
  }
  if (process.platform !== 'win32') chmodSync(cli, 0o755);
}
