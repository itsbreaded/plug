import fs from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

// Runs can restart Electron and the core several times. The Node script owns
// the directory until it exits, even when an individual launch fails.
const marker = '.plug-run-owner.json';
const retained = '.plug-screens.json';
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

function readOwner(dir, name) {
  const file = join(dir, name);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  const owner = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!owner.id || typeof owner.dir !== 'string' || relative(owner.dir, dir) || owner.id !== identity(dir) ||
      fs.existsSync(join(dir, '.git')) || !Array.isArray(owner.children)) return;
  return owner;
}

// Keep the original run ID for gallery review. Only completed captures have
// this marker. Never rotate a concurrent run or an unmarked directory.
function rotateScreens(parent) {
  const latest = new Map();
  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^plug-[a-z0-9-]+$/i.test(entry.name)) continue;
    const dir = join(parent, entry.name);
    try {
      const owner = readOwner(dir, retained);
      if (!owner?.prefix || fs.existsSync(join(dir, marker))) continue;
      const time = fs.statSync(join(dir, retained), { bigint: true }).mtimeNs;
      const previous = latest.get(owner.prefix);
      const newer = !previous || time > previous.time || (time === previous.time && dir > previous.dir);
      if (newer) latest.set(owner.prefix, { dir, time });
      if (!previous) continue;
      const old = newer ? previous.dir : dir;
      fs.rmSync(join(old, 'screens'), { recursive: true, force: true, maxRetries: 3 });
      fs.unlinkSync(join(old, retained));
      fs.rmdirSync(old);
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Could not rotate screenshots:', error.message);
    }
  }
}

function clean(dir, exiting = false) {
  try {
    const file = join(dir, marker);
    const owner = readOwner(dir, marker);
    if (!owner) return;
    if (exiting ? owner.pid !== process.pid : alive(owner.pid)) return;
    if (owner.children.some(alive)) {
      if (exiting) console.warn('Cleanup deferred until isolated processes exit:', dir);
      return;
    }
    const screens = join(dir, 'screens');
    const keep = exiting && owner.keepScreens && owner.prefix &&
      fs.lstatSync(screens, { throwIfNoEntry: false })?.isDirectory() && fs.readdirSync(screens).length;
    // Remove the marker last so a locked file or interruption is retried.
    for (const name of fs.readdirSync(dir)) {
      if (name === marker || (keep && name === 'screens')) continue;
      fs.rmSync(join(dir, name), { recursive: true, force: true, maxRetries: 3 });
    }
    if (keep) {
      const now = new Date();
      fs.utimesSync(file, now, now);
      fs.renameSync(file, join(dir, retained));
      rotateScreens(dirname(dir));
    } else {
      fs.unlinkSync(file);
      fs.rmdirSync(dir);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not clean isolated run:', dir, error.message);
  }
}

export function retryInterruptedRuns(parent) {
  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    if (entry.isDirectory() && /^plug-[a-z0-9-]+$/i.test(entry.name)) clean(join(parent, entry.name));
  }
}

export function ownRun(dir, keepScreens, prefix) {
  const owner = { dir, id: identity(dir), pid: process.pid, children: [], keepScreens, prefix };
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
