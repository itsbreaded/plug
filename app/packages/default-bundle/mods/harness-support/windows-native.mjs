import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { introduction } from './introduction.mjs';

const packages = {
  kilo: ['@kilocode/cli'],
  qwen: ['@qwen-code/qwen-code'],
  pi: ['@earendil-works/pi-coding-agent', '@mariozechner/pi-coding-agent'],
  claude: ['@anthropic-ai/claude-code'],
  copilot: ['@github/copilot'],
  opencode: ['opencode-ai'],
};

// Follow standard npm shims without sending user arguments through cmd.exe.
function npmCommand(dir, name, directories) {
  for (const pkg of packages[name] ?? []) {
    try {
      const root = ['qwen', 'kilo'].includes(name) && /[\\/]node_modules[\\/]\.bin$/i.test(dir)
        ? join(dir, '..', pkg) : join(dir, 'node_modules', pkg);
      const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
      const file = resolve(root, manifest.bin[name]);
      if (!existsSync(file)) continue;
      if (file.endsWith('.exe')) return [file];
      const node = [dir, ...directories].map(folder => join(folder, 'node.exe')).find(existsSync);
      if (node) return [node, file];
    } catch { /* Missing or incomplete package. */ }
  }
  return null;
}

function findCommand(shim, name, incoming) {
  const self = realpathSync(shim).toLowerCase();
  if (incoming[0] === '--plug-native-executable' && incoming[1] && isAbsolute(incoming[1])) {
    const file = resolve(incoming[1]);
    if (!existsSync(file) || realpathSync(file).toLowerCase() === self) return null;
    incoming.splice(0, 2);
    return [file];
  }
  const directories = (process.env.PATH ?? '').split(delimiter)
    .map(dir => dir.trim().replace(/^"|"$/g, '')).filter(isAbsolute);
  for (const dir of directories) {
    const exe = join(dir, name + '.exe');
    if (existsSync(exe) && realpathSync(exe).toLowerCase() !== self) return [exe];
    if (existsSync(join(dir, name + '.cmd'))) {
      const command = npmCommand(dir, name, directories);
      if (command) return command;
    }
  }
  return null;
}

export function nativeLaunch(shim, incoming, name, expected, passThrough, configure) {
  const args = incoming.slice();
  const command = findCommand(shim, name, args);
  if (!command) return null;
  const [program, ...prefix] = command;
  const boundary = args.indexOf('--');
  const options = boundary === -1 ? args : args.slice(0, boundary);
  const cli = process.env.PLUG_CLI;
  // Never probe VS Code's bootstrapper. Only the standalone CLI was tested.
  // Kilo ships the same standalone executable behind its npm entry point.
  const supported = !program.toLowerCase().includes('copilot-shim') &&
    (name === 'kilo' || (['pi', 'qwen'].includes(name) ? prefix.length === 1 : !prefix.length));
  if (supported && expected && process.env.PLUG === '1' && cli && existsSync(cli) &&
      !options.some(arg => passThrough.has(arg.split('=')[0]))) {
    const version = spawnSync(program, [...prefix, '--version'], {
      env: { ...process.env, OMP_DISABLE_AUTO_UPDATE: '1', DISABLE_AUTOUPDATER: '1' },
      encoding: 'utf8', timeout: 3500, windowsHide: true,
    });
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (version.status === 0 && allowed.includes(version.stdout.trim().split(/\r?\n/)[0])) {
      if (configure) configure();
      else args.unshift('--append-system-prompt', introduction);
    }
  }
  return [...command, ...args];
}
