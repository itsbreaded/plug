import fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const here = fileURLToPath(import.meta.url);
const script = join(dirname(here), 'codex-session-start.mjs');
const marker = '--plug-managed-startup-v1';
const quote = value => "'" + value.replaceAll('\\', '/').replaceAll("'", "''") + "'";
const entry = {
  matcher: 'startup',
  hooks: [{ type: 'command', command: '& ' + quote(process.execPath) + ' ' + quote(script) + ' ' + marker }],
};

// A shared app-server can inherit perfectly valid Plug IDs from its own
// terminal. Only the tested dedicated Windows invocations can use them.
export function dedicatedCodex(info, terminal) {
  const leader = info?.foreground;
  if (!terminal || info?.machine !== null || info.terminal !== terminal ||
      !Number.isSafeInteger(leader?.pid) || leader.pid <= 0) return false;
  const args = leader.argv;
  if (!Array.isArray(args) || !args.every(arg => typeof arg === 'string')) return false;
  const program = args[0]?.split(/[\\/]/).pop().toLowerCase();
  if (program !== leader.name?.toLowerCase()) return false;
  if (program === 'codex.exe') {
    return args[1] === '--no-daemon' && !args.slice(2).some(arg =>
      arg === 'app-server' || arg === 'remote-control' || /^--remote(?:=|$)/.test(arg));
  }
  if (program !== 'cmd.exe' || args.length < 3 || args[1].toLowerCase() !== '/c') return false;
  // Core can split a quoted initial prompt across later cmd.exe arguments.
  const command = args.slice(2).join(' ').trim();
  return /^(?:"{1,2}(?:[^"]*[\\/])?codex\.cmd"|(?:[^\s"]*[\\/])?codex\.cmd)\s+--no-daemon(?:\s|"?$)/i.test(command)
    && !/[&|<>^%\r\n]|\b(?:app-server|remote-control)\b|--remote(?:=|\s|$)/i.test(command);
}

function requireSafe(condition) {
  if (!condition) throw Error('conflict');
}

// JSON.parse validates the document. Locate just the container boundaries we
// need so editing one array never reformats foreign hooks or rounds numbers.
function inspect(source) {
  const root = JSON.parse(source);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  requireSafe(object(root) && (root.hooks === undefined || object(root.hooks)));
  const groups = root.hooks?.SessionStart;
  requireSafe(groups === undefined || Array.isArray(groups) && groups.every(g =>
    object(g) && Array.isArray(g.hooks) && g.hooks.every(object)));
  const stack = [];
  const items = [];
  let key, hooks, start, previous;
  for (const match of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const [token] = match;
    const parent = stack.at(-1);
    if (token === ':') {
      key = JSON.parse(previous);
      requireSafe(!parent.keys.has(key));
      parent.keys.add(key);
    } else if (token === '{' || token === '[') {
      const node = { open: match.index, keys: new Set() };
      if (stack.length === 1 && key === 'hooks') hooks = node;
      if (parent && parent === hooks && key === 'SessionStart') start = node;
      if (parent && parent === start) items.push(node);
      stack.push(node);
    } else if (token === '}' || token === ']') {
      stack.pop().close = match.index;
    }
    previous = token;
  }
  const entries = groups ?? [];
  requireSafe(entries.length === items.length);
  const index = entries.findIndex(group => isDeepStrictEqual(group, entry));
  // A manual install, a duplicate or a changed command needs human review.
  const foreign = JSON.parse(source);
  if (index >= 0) foreign.hooks.SessionStart.splice(index, 1);
  requireSafe(!/codex-session-start\.mjs|--plug-managed-startup/i.test(JSON.stringify(foreign)));
  return { root, hooks, start, items, index };
}

export function editHooks(source, operation) {
  const { root, hooks, start, items, index } = inspect(source);
  const installed = index >= 0;
  if (operation === 'status' || installed === (operation === 'install')) return { installed };
  let next;
  if (operation === 'install') {
    const at = start?.close ?? hooks?.close ?? source.lastIndexOf('}');
    const comma = (start ? items.length : Object.keys(root.hooks ?? root).length) ? ',' : '';
    const body = JSON.stringify(entry);
    const insert = start ? body : hooks ? '"SessionStart":[' + body + ']' : '"hooks":{"SessionStart":[' + body + ']}';
    next = source.slice(0, at) + comma + insert + source.slice(at);
  } else {
    requireSafe(operation === 'uninstall');
    const item = items[index];
    const from = index ? source.lastIndexOf(',', item.open) : item.open;
    const to = index === 0 && items.length > 1 ? source.indexOf(',', item.close) + 1 : item.close + 1;
    next = source.slice(0, from) + source.slice(to);
  }
  requireSafe((inspect(next).index >= 0) !== installed);
  return { installed: !installed, next };
}

function read(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  requireSafe(stat.isFile() && stat.nlink === 1 && stat.size <= 1024 * 1024);
  return new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
}

export function manage(home, operation) {
  const file = join(home, 'hooks.json');
  const info = { target: 'codex', file, changed: false };
  const temp = file + '.plug-tmp';
  let created = false;
  try {
    requireSafe(isAbsolute(home) && ['status', 'install', 'uninstall'].includes(operation));
    const dir = fs.lstatSync(home, { throwIfNoEntry: false });
    if (!dir) return { ...info, state: 'not_installed', error: 'unavailable' };
    requireSafe(dir.isDirectory() && fs.statSync(script).isFile());
    const before = read(file);
    const { installed, next } = editHooks(before ?? '{}', operation);
    if (next !== undefined) {
      requireSafe(Buffer.byteLength(next) <= 1024 * 1024);
      const fd = fs.openSync(temp, 'wx', 0o600);
      created = true;
      try {
        fs.writeFileSync(fd, next);
        fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      requireSafe(read(file) === before);
      if (before === undefined) fs.linkSync(temp, file);
      else {
        fs.renameSync(temp, file);
        created = false;
      }
    }
    return { ...info, changed: next !== undefined, state: installed ? 'current' : 'not_installed',
      requiresReview: installed };
  } catch (err) {
    const conflict = err instanceof SyntaxError || err.message === 'conflict' || err.code === 'EEXIST';
    return { ...info, state: conflict ? 'conflict' : 'unknown', error: conflict ? 'conflict' : 'unavailable' };
  } finally {
    if (created) fs.unlinkSync(temp);
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(resolve(process.argv[1])) === here) {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  process.stdout.write(JSON.stringify(manage(home, process.argv[2])));
}
