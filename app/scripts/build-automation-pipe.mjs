import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { stageWindowsLaunchers } from './windows-launchers.mjs';

const output = resolve('out/automation');
mkdirSync(output, { recursive: true });
const tracker = readFileSync(resolve('../specs/automation-parity.md'), 'utf8');
const rows = [...tracker.matchAll(/^\| `([a-z_.]+)` \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)];
const parity = Object.fromEntries(rows.map(([, id, owner, status, check]) => [id, { owner, status, check }]));
if (rows.length !== 102 || Object.keys(parity).length !== rows.length) throw new Error('Invalid Herdr parity tracker');
writeFileSync(resolve(output, 'parity.json'), JSON.stringify(parity));

if (process.platform === 'win32') {
  copyFileSync(resolve('scripts/automation-pipe.cjs'), resolve(output, 'pipe.cjs'));
}
{
  const config = resolve(output, 'launcher.json');
  writeFileSync(config, JSON.stringify({
    main: resolve('scripts/automation-launcher.cjs'),
    output: resolve(output, process.platform === 'win32' ? 'launcher.exe' : 'launcher'),
    disableExperimentalSEAWarning: true,
    execArgvExtension: 'none',
  }));
  const result = spawnSync(process.execPath, ['--build-sea', config], { stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw result.error ?? new Error('Could not build the Windows launcher. Use Node 26.');
  if (process.platform === 'win32') stageWindowsLaunchers(resolve('.'), output, resolve(output, 'bin'));
  else {
    mkdirSync(resolve(output, 'bin'), { recursive: true });
    copyFileSync(resolve(output, 'launcher'), resolve(output, 'bin/plug'));
    chmodSync(resolve(output, 'bin/plug'), 0o755);
  }
}
