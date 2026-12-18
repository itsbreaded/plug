import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'smol-toml';

export function unixCoreSocket(env: NodeJS.ProcessEnv, home: string, uid: number): string {
  if (env.HC_SOCKET) return env.HC_SOCKET;
  const config = path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'herdr-core', 'config.toml');
  try {
    const { socket } = parse(fs.readFileSync(config, 'utf8'));
    if (typeof socket === 'string' && socket) return socket;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Cannot read core configuration', error);
  }
  const session = env.HC_SESSION?.trim() || 'default';
  if (session === '.' || session === '..' || /[\p{Cc}/\\:*?"<>|]/u.test(session)) throw Error('Invalid HC_SESSION');
  const login = '/run/user/' + uid;
  const runtime = env.XDG_RUNTIME_DIR || (fs.statSync(login, { throwIfNoEntry: false })?.isDirectory() ? login : '');
  const directory = runtime ? path.join(runtime, 'herdr-core')
    : path.join(env.XDG_STATE_HOME || path.join(home, '.local/state'), 'herdr-core', session);
  return path.join(directory, session + '.sock');
}
