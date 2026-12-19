import { capabilityGap, parity } from './automation-parity';
import { samePath } from './isolation';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { discoveryFile, maxFrame, methods, protocol, record, validate, wireError, type Method, type Params, type Reply } from '../shared/automation';
import { AutomationError } from '../shared/automation-error';

const flags: Record<string, string> = { space: 'spaceId', tab: 'tabId', pane: 'paneId', peer: 'targetId', member: 'spaceIds' };
const booleanFlags = new Set(['clearTitle', 'clearDisplayAgent', 'clearStateLabels', 'focus', 'current', 'focused', 'zoom', 'present', 'disabled']);
const numericFlags = new Set(['seq', 'ttlMs', 'lines', 'ratio', 'delta', 'windowId', 'viewportRow', 'col', 'offsetFromBottom']);
const camel = (name: string) => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
const usage = (message: string): never => { throw new AutomationError('invalid_params', message); };
const json = process.argv.slice(2).slice(0, process.argv.slice(2).includes('--') ? process.argv.slice(2).indexOf('--') : undefined).includes('--json');
let sent = false;
let sentEffect = false;

function print(reply: Reply) {
  if (json || reply.event) return process.stdout.write(JSON.stringify(reply) + '\n');
  else if (reply.error) console.error(`${reply.error.code}: ${reply.error.message}`);
  else if (record(reply.result) && typeof reply.result.text === 'string') process.stdout.write(reply.result.text);
  else console.log(JSON.stringify(reply.result, null, 2));
  return true;
}

function exitCode(code: string): number {
  if (['invalid_params'].includes(code)) return 2;
  if (['instance_unavailable', 'protocol_mismatch'].includes(code)) return 3;
  if (['target_gone', 'ambiguous_target', 'stale_target', 'stale_release_notes', 'stale_announcement'].includes(code)) return 4;
  if (['conflict', 'unavailable', 'stale_content'].includes(code)) return 5;
  if (['timeout', 'cancelled'].includes(code)) return 6;
  return 1;
}

async function stdin(): Promise<Params> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size >= maxFrame) return usage('Input exceeds frame limit');
    chunks.push(bytes);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (record(value)) return value;
  } catch {}
  return usage('Expected a JSON params object on stdin');
}

function connection(home: string) {
  try {
    const target = path.join(home, discoveryFile);
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.size > 8192 || (process.platform !== 'win32' && (stat.mode & 0o077 || stat.uid !== process.getuid?.()))) throw Error();
    const value = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!record(value) || typeof value.instance !== 'string' || !/^[\da-f-]{36}$/i.test(value.instance) || typeof value.endpoint !== 'string' ||
      !Number.isSafeInteger(value.pid) || Number(value.pid) <= 0) throw Error();
    if (value.major !== protocol) throw new AutomationError('protocol_mismatch', 'Running Plug protocol major differs');
    if (process.platform === 'win32' ? value.endpoint !== `\\\\.\\pipe\\plug-automation-${value.instance}` :
      !path.basename(path.dirname(value.endpoint)).startsWith('plug-automation-') || path.basename(value.endpoint) !== 'socket') throw Error();
    return { endpoint: value.endpoint, instance: value.instance };
  } catch (error) {
    if (error instanceof AutomationError) throw error;
    throw new AutomationError('instance_unavailable', 'No usable discovery record in the selected Plug home');
  }
}

async function main() {
  const tokens = process.argv.slice(2);
  const tail = tokens.indexOf('--');
  const argv = tail < 0 ? [] : tokens.splice(tail).slice(1);
  let explicitHome: string | undefined;
  let timeout = 30000;
  let live = false;
  let fromStdin = false;
  let help = false;
  let skill = false;
  const words: string[] = [];
  const params: Params = Object.create(null);
  for (let i = 0; i < tokens.length; i++) {
    const arg = tokens[i]!;
    if (!arg.startsWith('--')) { words.push(arg); continue; }
    const separator = arg.indexOf('=');
    const option = separator > 0 ? arg.slice(2, separator) : arg.slice(2);
    const next = () => {
      const value = separator > 0 ? arg.slice(separator + 1) : tokens[++i];
      if (value === undefined) return usage(`Missing value for --${option}`);
      return value;
    };
    if (option === 'json') continue;
    if (option === 'app-home') { explicitHome = next(); continue; }
    if (option === 'timeout-ms') { timeout = Number(next()); continue; }
    if (option === 'live') { live = true; continue; }
    if (option === 'stdin') { fromStdin = true; continue; }
    if (option === 'help') { help = true; continue; }
    if (option === 'skill') { skill = true; continue; }
    const key = flags[option] ?? camel(option.startsWith('no-') ? option.slice(3) : option);
    if (key === 'token' || key === 'clearToken') {
      const raw = next();
      const split = raw.indexOf('=');
      if (key === 'token' && split <= 0) return usage('Use --token NAME=VALUE');
      const name = key === 'token' ? raw.slice(0, split) : raw;
      const patch = (params.tokens ??= Object.create(null)) as Params;
      if (Object.hasOwn(patch, name)) return usage('Duplicate metadata token');
      patch[name] = key === 'token' ? raw.slice(split + 1) : null;
      continue;
    }
    if (key === 'env') {
      const pair = next();
      const split = pair.indexOf('=');
      if (split <= 0) return usage('Use --env NAME=VALUE');
      (params.env ??= Object.create(null) as Params);
      (params.env as Params)[pair.slice(0, split)] = pair.slice(split + 1);
      continue;
    }
    if (key === 'keys' || key === 'until' || key === 'spaceIds') {
      params[key] = [...(Array.isArray(params[key]) ? params[key] : []), next()];
      continue;
    }
    if (Object.hasOwn(params, key)) return usage(`Duplicate --${option}`);
    if (booleanFlags.has(key)) {
      const value = separator < 0 ? !option.startsWith('no-') : next();
      if (typeof value === 'string' && value !== 'true' && value !== 'false') return usage(`Expected a boolean for --${option}`);
      params[key] = value === true || value === 'true';
    } else {
      const value = next();
      if (key === 'target' && words[0] === 'integration') params.target = value;
      else if (['stateLabels', 'args', 'target', 'arrangement', 'patch', 'filter', 'sort', 'cursor', 'previous'].includes(key)) {
        try { params[key] = JSON.parse(value); }
        catch { return usage(`Expected JSON for --${option}`); }
      } else params[key] = numericFlags.has(key) ? Number(value) : key === 'machine' && value === 'local' ? null : value;
    }
  }
  if (words.length === 3 && words[0] === 'integration' && ['install', 'uninstall'].includes(words[1]!)) {
    if (Object.hasOwn(params, 'target')) return usage('Duplicate integration target');
    params.target = words.pop();
  }
  const rawCall = words[0] === 'api' && words[1] === 'call';
  const methodName = rawCall ? words[2] : words.map((word) => word.replaceAll('-', '_')).join('.');
  if (skill) {
    const guide = fs.readFileSync(path.resolve(__dirname, '../../skills/plug/SKILL.md'), 'utf8');
    print({ v: protocol, id: '1', result: { text: guide } });
    return;
  }
  if (!words.length || help) {
    if (methodName && Object.hasOwn(methods, methodName)) console.log(JSON.stringify(methods[methodName as Method], null, 2));
    else console.log('Usage: plug [--app-home PATH] GROUP VERB [flags]\n' + Object.entries(methods).map(([name, entry]) => `${name.replaceAll('.', ' ')}  ${entry.description}`).join('\n'));
    return;
  }
  if (methodName === 'api.schema' && !live) { print({ v: protocol, id: '1', result: { version: protocol, methods, parity } }); return; }
  if (!methodName || (rawCall && words.length !== 3)) return usage('Unknown operation. Run plug --help.');
  if (!Object.hasOwn(methods, methodName)) {
    const gap = capabilityGap(methodName);
    if (gap) throw gap;
    return usage('Unknown operation. Run plug --help.');
  }
  const method = methodName as Method;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) return usage('Invalid --timeout-ms');
  if (argv.length) params.argv = argv;
  if (fromStdin && (!rawCall || Object.keys(params).length)) return usage('Use --stdin with plug api call METHOD and no parameter flags');
  const input = fromStdin ? await stdin() : params;
  validate(methods[method].params, input);
  const home = path.resolve(explicitHome ?? process.env.PLUG_HOME ?? path.join(os.homedir(), '.config', 'plug'));
  const offline = () => {
    const guide = path.resolve(__dirname, '../../MODDING.md');
    if (method === 'mod.guide') return { live: false, authoring: guide, templates: path.resolve(__dirname, '../../packages/mod-template'),
      layouts: path.join(home, 'layouts'), mods: path.join(home, 'mods'), themes: path.join(home, 'themes') };
    if (method === 'capabilities') return { live: false, reason: 'instance_unavailable', methods, parity };
    if (method === 'doctor') return { live: false, connected: false, callerStatus: 'unverified', reason: 'instance_unavailable' };
    return undefined;
  };
  let target: ReturnType<typeof connection>;
  try { target = connection(home); }
  catch (error) {
    const result = offline();
    if (!result || !(error instanceof AutomationError) || error.code !== 'instance_unavailable') throw error;
    print({ v: protocol, id: '1', result });
    return;
  }
  const caller = process.env.PLUG_HOME && samePath(process.env.PLUG_HOME, home)
    ? { paneId: process.env.PLUG_PANE_ID, terminal: process.env.HC_TERMINAL_ID } : {};
  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection(target.endpoint);
    const reader = createInterface({ input: socket });
    let complete = false;
    const resume = () => { if (!complete) reader.resume(); };
    let timer: NodeJS.Timeout | undefined;
    const finish = (error?: unknown) => {
      if (complete) return;
      complete = true;
      clearTimeout(timer);
      process.stdout.off('drain', resume);
      reader.close();
      socket.destroy();
      const fallback = !sent && error instanceof AutomationError && error.code === 'instance_unavailable' ? offline() : undefined;
      if (fallback) { print({ v: protocol, id: '1', result: fallback }); resolve(); }
      else if (error) reject(error);
      else resolve();
    };
    const lost = () => new AutomationError(sentEffect ? 'outcome_unknown' : 'instance_unavailable',
      sentEffect ? 'Connection closed after sending a mutation' : 'Unable to reach the selected Plug instance');
    const write = (value: unknown) => {
      const bytes = Buffer.from(JSON.stringify(value) + '\n');
      if (bytes.length > maxFrame) return finish(new AutomationError('invalid_params', 'Request exceeds frame limit'));
      socket.write(bytes);
    };
    timer = setTimeout(() => finish(lost()), Math.min(timeout, 5000));
    socket.once('connect', () => write({ v: protocol, id: 'hello', method: 'hello', params: { ...target, endpoint: undefined, major: protocol, caller } }));
    // readline forwards input errors before the socket listener runs.
    reader.once('error', () => finish(lost()));
    socket.once('error', () => finish(lost()));
    socket.once('close', () => finish(lost()));
    reader.on('line', (line) => {
      let reply: Reply;
      try { reply = JSON.parse(line); }
      catch { return finish(lost()); }
      if (!sent && reply.id === 'hello' && reply.result) {
        clearTimeout(timer);
        sent = true;
        sentEffect = methods[method].effect !== 'read';
        if (method !== 'events.subscribe') timer = setTimeout(() => finish(sentEffect ? lost() : new AutomationError('timeout', 'Operation timed out')), Math.min(timeout + 1000, 2147483647));
        write({ v: protocol, id: '1', method, params: input, timeoutMs: timeout });
        return;
      }
      if (method === 'doctor' && record(reply.result)) {
        reply.result = { ...reply.result, cli: 'reachable', launchContext: process.env.PLUG === '1' && caller.paneId ? 'plug_terminal' : 'external' };
      }
      // Pause input when a piped CLI consumer stalls.
      if (!print(reply) && reply.event && !socket.isPaused()) {
        reader.pause();
        process.stdout.once('drain', resume);
      }
      if (reply.error) process.exitCode = exitCode(reply.error.code);
      if (!reply.event) finish();
    });
  });
}

void main().catch((error) => {
  const failure = wireError(error);
  print({ v: protocol, id: '1', error: failure });
  process.exitCode = exitCode(failure.code);
});
