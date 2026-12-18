import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SCHEMA = 'plug-app-isolation-v1';
export const DEDICATED_PIPE_PATTERN = /^\\\\\.\\pipe\\plug-[a-z0-9-]+$/i;
export const DEDICATED_SESSION_PATTERN = /^plug-[a-z0-9-]+$/i;

export class IsolationRefusal extends Error {
  readonly code = 'ISOLATION_REFUSED';
  constructor(message: string) {
    super(message);
    this.name = 'IsolationRefusal';
  }
}

function refuse(message: string): never {
  throw new IsolationRefusal(message);
}

export function samePath(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function isWithinPath(child: string, parent: string): boolean {
  if (typeof child !== 'string' || typeof parent !== 'string') return false;
  const rc = path.resolve(child);
  const rp = path.resolve(parent);
  if (process.platform === 'win32') {
    const c = rc.toLowerCase();
    const p = rp.toLowerCase();
    return c !== p && c.startsWith(p + path.sep);
  }
  return rc !== rp && rc.startsWith(rp + path.sep);
}

export function getEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  key: string,
): string | undefined {
  if (!env) return undefined;
  if (Object.hasOwn(env, key)) return env[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

export interface IsolationManifest {
  schema: string;
  appHome: string;
  runDir: string;
  runId?: string;
  stateDir: string;
  configDir: string;
  workDir: string;
  socketPath: string;
  session: string;
  coreId: string;
  [key: string]: unknown;
}

export function verifyIsolation({
  appHome,
  env = process.env,
  userHome = os.homedir(),
  defaultSocketEnv = getEnv(process.env, 'HC_TERMINAL_SOCKET') || '',
  manifestFile,
}: {
  appHome?: string | null;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  userHome?: string;
  defaultSocketEnv?: string;
  manifestFile?: string;
} = {}): IsolationManifest {
  if (typeof appHome !== 'string' || !appHome.trim()) refuse('missing --app-home');
  const resolvedHome = path.resolve(appHome);
  const resolvedUserHome = path.resolve(userHome);
  if (samePath(resolvedHome, resolvedUserHome)) refuse('app home is the user home');
  if (isWithinPath(resolvedUserHome, resolvedHome)) refuse('app home contains the user home');

  const manifestPath = manifestFile || path.join(resolvedHome, 'isolation.json');
  if (!fs.existsSync(manifestPath)) refuse(`missing isolation manifest: ${manifestPath}`);
  let manifest: IsolationManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    refuse(`bad isolation manifest: ${(e as Error).message}`);
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    refuse('isolation manifest is not an object');
  }
  if (manifest.schema !== SCHEMA) refuse(`manifest schema mismatch: expected ${SCHEMA}`);
  if (typeof manifest.appHome !== 'string' || !samePath(manifest.appHome, resolvedHome)) {
    refuse('manifest appHome mismatch');
  }
  if (typeof manifest.runDir !== 'string' || !manifest.runDir) refuse('manifest runDir missing');
  const runDir = path.resolve(manifest.runDir);
  if (samePath(runDir, resolvedUserHome)) refuse('run dir is the user home');
  if (!isWithinPath(resolvedHome, runDir)) refuse('app home is not under run dir');

  for (const field of ['stateDir', 'configDir', 'workDir'] as const) {
    if (typeof manifest[field] !== 'string' || !manifest[field]) refuse(`manifest ${field} missing`);
    if (!isWithinPath(manifest[field], runDir)) refuse(`${field} is not under run dir`);
  }

  const socketPath = getEnv(env, 'HC_SOCKET') || '';
  if (typeof manifest.socketPath !== 'string' || !manifest.socketPath) refuse('manifest socketPath missing');
  if (!socketPath || socketPath !== manifest.socketPath) {
    refuse(`HC_SOCKET mismatch (${socketPath || '<unset>'} != ${manifest.socketPath})`);
  }
  if (/-default\.sock$/i.test(socketPath) || /default/i.test(socketPath) || /herdr-core/i.test(socketPath)) {
    refuse('socket looks like the default core pipe');
  }
  if (process.platform === 'win32') {
    if (!DEDICATED_PIPE_PATTERN.test(socketPath)) refuse('socket is not a dedicated plug pipe');
  } else {
    const dir = fs.lstatSync(runDir);
    if (!dir.isDirectory() || dir.uid !== process.getuid!() || dir.mode & 0o077 ||
        fs.realpathSync(runDir) !== runDir || path.basename(runDir) !== manifest.runId ||
        socketPath !== path.join(runDir, 'hc.sock')) refuse('invalid private Unix run directory');
    const socket = fs.lstatSync(socketPath, { throwIfNoEntry: false });
    if (!socket?.isSocket() || socket.uid !== dir.uid) refuse('invalid isolated Unix socket');
  }
  if (defaultSocketEnv && socketPath.toLowerCase() === String(defaultSocketEnv).toLowerCase()) {
    refuse('socket equals the default core socket');
  }

  const session = getEnv(env, 'HC_SESSION') || '';
  if (typeof manifest.session !== 'string' || !manifest.session) refuse('manifest session missing');
  if (!session || session !== manifest.session) {
    refuse(`HC_SESSION mismatch (${session || '<unset>'} != ${manifest.session})`);
  }
  if (!DEDICATED_SESSION_PATTERN.test(session)) refuse('HC_SESSION is not dedicated');
  if (manifest.runId && session !== manifest.runId) refuse('HC_SESSION does not match runId');

  const isolatedEnvKeys = [
    'HOME',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'XDG_CONFIG_HOME',
    'XDG_STATE_HOME',
    'XDG_DATA_HOME',
    'XDG_CACHE_HOME',
    'XDG_RUNTIME_DIR',
  ];
  for (const key of isolatedEnvKeys) {
    const value = getEnv(env, key);
    if (!value) refuse(`${key} is not set`);
    if (!isWithinPath(value, runDir)) refuse(`${key} is not inside the isolated run dir`);
  }

  if (typeof manifest.coreId !== 'string' || !manifest.coreId) refuse('manifest coreId missing');
  const coreJsonPath = path.join(manifest.stateDir, 'core.json');
  if (!fs.existsSync(coreJsonPath)) refuse('isolated core state not initialized');
  let coreJson: { id?: string; info?: { id?: string } };
  try {
    coreJson = JSON.parse(fs.readFileSync(coreJsonPath, 'utf8'));
  } catch (e) {
    refuse(`bad core.json: ${(e as Error).message}`);
  }
  const coreId = coreJson && (coreJson.info ? coreJson.info.id : coreJson.id);
  if (!coreId) refuse('cannot read isolated core id from core.json');
  if (coreId !== manifest.coreId) refuse('core.json id disagrees with manifest coreId');

  return manifest;
}
