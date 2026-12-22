import fs from 'node:fs';
import { basename, join, relative } from 'node:path';

// Runs can restart Electron and the core several times. The Node script owns
// the directory until it exits, even when an individual launch fails.
const marker = '.plug-run-owner.json';
const owned = new Map();

function identity(dir) {
  const stat = fs.lstatSync(dir, { bigint: true });
  if (!stat.isDirectory() || (process.getuid && stat.uid !== BigInt(process.getuid()))) return;
  return [stat.dev, stat.ino, stat.birthtimeNs].join(':');
}

function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function clean(dir, exiting = false) {
  try {
    const file = join(dir, marker);
    if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
    const owner = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!owner.id || typeof owner.dir !== 'string' || relative(owner.dir, dir) || owner.id !== identity(dir) ||
        fs.existsSync(join(dir, '.git')) || !Array.isArray(owner.children)) return;
    if (exiting ? owner.pid !== process.pid : alive(owner.pid)) return;
    if (owner.children.some(alive)) {
      if (exiting) console.warn('Cleanup deferred until isolated processes exit:', dir);
      return;
    }
    // Remove the marker last so a locked file or interruption is retried.
    for (const name of fs.readdirSync(dir)) {
      if (name === marker || (owner.keepScreens && name === 'screens')) continue;
      fs.rmSync(join(dir, name), { recursive: true, force: true, maxRetries: 3 });
    }
    fs.unlinkSync(file);
    if (!owner.keepScreens) fs.rmdirSync(dir);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not clean isolated run:', dir, error.message);
  }
}

export function retryInterruptedRuns(parent) {
  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    if (entry.isDirectory() && /^plug-[a-z0-9-]+$/i.test(entry.name)) clean(join(parent, entry.name));
  }
}

export function ownRun(dir, keepScreens) {
  const owner = { dir, id: identity(dir), pid: process.pid, children: [], keepScreens };
  if (!owner.id || !/^plug-[a-z0-9-]+$/i.test(basename(dir))) throw Error('Invalid isolated run directory');
  fs.writeFileSync(join(dir, marker), JSON.stringify(owner), { flag: 'wx', mode: 0o600 });
  if (!owned.size) process.once('exit', () => {
    for (const path of owned.keys()) clean(path, true);
  });
  owned.set(dir, owner);
}

export function trackRunProcess(run, pid) {
  const owner = owned.get(run.runDir);
  if (!owner || !pid) return;
  owner.children.push(pid);
  const file = join(run.runDir, marker);
  fs.writeFileSync(file + '.tmp', JSON.stringify(owner), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}
