import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { MachineInfo } from '@plug/sdk';

const run = promisify(execFile);
const version = /^(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?$/;

export function olderCore(remote?: string | null, local?: string | null) {
  const a = remote?.match(version);
  const b = local?.match(version);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++) {
    if (Number(a[i]) !== Number(b[i])) return Number(a[i]) < Number(b[i]);
  }
  if (!a[4] || !b[4]) return !!a[4] && !b[4];
  const left = a[4].split('.');
  const right = b[4].split('.');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i]!, y = right[i]!;
    if (x === y) continue;
    const numeric = /^\d+$/;
    if (numeric.test(x) !== numeric.test(y)) return numeric.test(x);
    return numeric.test(x) ? Number(x) < Number(y) : x < y;
  }
  return left.length < right.length;
}

export async function updateMachine(machine: MachineInfo | undefined, local: string | null, pipe: string) {
  if (!machine || machine.name.startsWith('-') || !olderCore(machine.version, local)) {
    throw new Error('No update available for this machine.');
  }
  const options = { windowsHide: true, env: { ...process.env, HC_SOCKET: pipe } };
  const cli = await run('hc', ['--version'], { ...options, timeout: 5000 });
  if (cli.stdout.trim() !== 'hc ' + local) {
    throw new Error('The hc on PATH differs from the running local core. Check the local installation before updating.');
  }
  const { stdout } = await run('hc', ['machine', 'update', machine.name], { ...options, timeout: 180000 });
  const result = JSON.parse(stdout);
  if (typeof result?.version !== 'string') throw new Error('No version returned by hc. Check the machine status.');
  return { version: result.version };
}
