import { capabilityGap } from './automation-parity';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { discoveryFile, maxFrame, methods, protocol, record, validate, wireError, type Caller, type Method, type Params, type Reply } from '../shared/automation';
import { AutomationError } from '../shared/automation-error';

interface RequestContext {
  caller: Caller;
  signal: AbortSignal;
  emit: (event: string, seq: number, data: unknown) => void;
  started: () => void;
}

export type AutomationDispatch = (method: Method, params: Params, context: RequestContext) => Promise<unknown>;
type Peer = { data: (bytes: Buffer) => void; close: () => void };

function helperEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key.toUpperCase())) delete env[key];
  }
  env.ELECTRON_RUN_AS_NODE = '1';
  return env;
}

export class AutomationServer {
  readonly instance = randomUUID();
  private readonly name = `plug-automation-${this.instance}`;
  private readonly file: string;
  private helper: ChildProcessWithoutNullStreams | null = null;
  private listener: net.Server | null = null;
  private directory: string | null = null;
  private readonly peers = new Set<Peer>();
  private stopped = false;

  constructor(home: string, private readonly version: string, private readonly helperPath: string,
    private readonly dispatch: AutomationDispatch) {
    this.file = path.join(home, discoveryFile);
  }

  async start(): Promise<void> {
    let endpoint: string;
    if (process.platform === 'win32') {
      endpoint = `\\\\.\\pipe\\${this.name}`;
      await this.listenWindows(endpoint);
    } else {
      this.directory = fs.mkdtempSync('/tmp/plug-automation-');
      fs.chmodSync(this.directory, 0o700);
      endpoint = path.join(this.directory, 'socket');
      await this.listenUnix(endpoint);
    }
    if (this.stopped) return;
    const temp = `${this.file}.${this.instance}.tmp`;
    try {
      fs.writeFileSync(temp, '', { mode: 0o600, flag: 'wx' });
      if (process.platform === 'win32') {
        const protect = spawnSync(process.execPath, [this.helperPath, 'protect-file', temp], {
          env: helperEnvironment(), windowsHide: true, timeout: 5000, encoding: 'utf8',
        });
        if (protect.status !== 0) throw protect.error ?? new Error(`Cannot protect automation discovery: ${protect.stderr.trim()}`);
      }
      fs.writeFileSync(temp, JSON.stringify({ major: protocol, pid: process.pid, instance: this.instance, endpoint }));
      fs.renameSync(temp, this.file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  private listenWindows(endpoint: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [this.helperPath, 'listen', endpoint], {
        env: helperEnvironment(), windowsHide: true,
      });
      this.helper = child;
      child.stderr.on('data', (data: Buffer) => console.error(`Automation pipe: ${data.toString().trim()}`));
      const peers = new Map<string, Peer>();
      const drains = new Map<string, () => void>();
      child.once('error', reject);
      child.once('exit', () => {
        this.stop();
        reject(new Error('Automation pipe helper exited'));
      });
      createInterface({ input: child.stdout }).on('line', (line: string) => {
        if (line === 'ready') return resolve();
        const [a, b] = line.split(' ', 2);
        if (!a || !b) return;
        if (a === 'open') {
          const send = (bytes: Buffer, drained?: () => void) => {
            if (!child.stdin.writable || (bytes.length && child.stdin.writableLength + Math.ceil(bytes.length / 3) * 4 > maxFrame * 4)) return false;
            if (drained) drains.set(b, drained);
            child.stdin.write(`${drained ? '+' : ''}${b} ${bytes.toString('base64')}\n`);
            return true;
          };
          peers.set(b, this.peer(send, () => { drains.delete(b); send(Buffer.alloc(0)); peers.delete(b); }));
        } else if (a === 'drain') {
          const drained = drains.get(b);
          drains.delete(b);
          drained?.();
        } else if (a === 'close') {
          peers.get(b)?.close();
          peers.delete(b);
        } else {
          peers.get(a)?.data(Buffer.from(b, 'base64'));
        }
      });
      child.stdin.on('error', () => this.stop());
    });
  }

  private listenUnix(endpoint: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const listener = net.createServer((socket) => {
        const peer = this.peer((bytes, drained) => {
          if (socket.destroyed || socket.writableLength + bytes.length > maxFrame) return false;
          socket.write(bytes, error => { if (!error) drained?.(); });
          return true;
        }, () => {
          socket.end();
          socket.setTimeout(5000, () => socket.destroy());
        });
        socket.on('data', peer.data);
        socket.on('close', peer.close);
        socket.on('error', peer.close);
      });
      this.listener = listener;
      listener.once('error', reject);
      listener.listen(endpoint, () => {
        try { fs.chmodSync(endpoint, 0o600); } catch (error) { reject(error); return; }
        resolve();
      });
    });
  }

  private peer(send: (bytes: Buffer, drained?: () => void) => boolean, end: () => void): Peer {
    let buffer: Buffer | null = null;
    let size = 0;
    let pending: AbortController | null = null;
    let caller: Caller | null = null;
    let closed = false;
    let ending = false;
    let deadline: NodeJS.Timeout | undefined;
    const idle = setTimeout(() => close(), 30000);
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(deadline);
      clearTimeout(idle);
      pending?.abort();
      this.peers.delete(peer);
      end();
    };
    // Include the in-flight batch in each subscriber's budget until the OS
    // accepts the bytes. Writing to the shared helper's stdin isn't delivery.
    const queue: Buffer[] = [];
    let buffered = 0;
    let sending = 0;
    const flush = () => {
      if (closed || sending || !queue.length) return;
      sending = queue.length;
      const bytes = sending === 1 ? queue[0]! : Buffer.concat(queue, buffered);
      queue.length = 0;
      if (!send(bytes, () => {
        buffered -= bytes.length;
        sending = 0;
        if (ending && !queue.length) close();
        else flush();
      })) close();
    };
    const write = (reply: Reply) => {
      if (closed || ending) return;
      const bytes = Buffer.from(JSON.stringify(reply) + '\n');
      if (reply.event) {
        if (sending + queue.length >= 256 || buffered + bytes.length > maxFrame) {
          ending = true;
          pending?.abort();
          // Finish the current write before reporting loss so the final line
          // cannot be spliced into an incomplete JSON frame.
          for (const frame of queue) buffered -= frame.length;
          queue.length = 0;
          const reason = bytes.length > maxFrame ? 'Event exceeds frame limit' : 'Subscriber fell behind. Take a fresh snapshot.';
          const error = wireError(new AutomationError('events_lost', reason, undefined, bytes.length <= maxFrame));
          const final = Buffer.from(JSON.stringify({ v: protocol, id: reply.id, error }) + '\n');
          queue.push(final);
          buffered += final.length;
          deadline = setTimeout(close, 5000);
        } else {
          queue.push(bytes);
          buffered += bytes.length;
        }
        flush();
        return;
      }
      if (bytes.length > maxFrame) {
        send(Buffer.from(JSON.stringify({ v: protocol, id: reply.id, error: wireError(new AutomationError(
          'response_too_large', 'Response exceeds frame limit',
        )) }) + '\n'));
        close();
      } else if (!send(bytes)) close();
    };
    const fail = (id: string, e: unknown) => write({ v: protocol, id, error: wireError(e) });
    const frame = (line: Buffer) => {
      let input: unknown;
      try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(line)); }
      catch { fail('', new AutomationError('invalid_params', 'Invalid JSON frame')); return close(); }
      const id = record(input) && typeof input.id === 'string' ? input.id : '';
      if (!record(input) || !id || id.length > 128 || !record(input.params) ||
        Object.keys(input).some((key) => !['v', 'id', 'method', 'params', 'timeoutMs'].includes(key))) {
        fail(id, new AutomationError('invalid_params', 'Invalid request envelope'));
        return;
      }
      if (input.v !== protocol) { fail(id, new AutomationError('protocol_mismatch', 'Unsupported protocol major')); return close(); }
      if (pending) { fail(id, new AutomationError('invalid_params', 'A previous request is outstanding')); return close(); }
      const params = input.params;
      if (caller === null) {
        if (input.method !== 'hello' || params.instance !== this.instance || params.major !== protocol) {
          fail(id, new AutomationError('protocol_mismatch', 'Hello does not match this Plug instance'));
          return close();
        }
        try {
          validate({ type: 'object', properties: { instance: { type: 'string' }, major: { type: 'integer' },
            caller: { type: 'object', properties: { paneId: { type: 'string' }, terminal: { type: 'string' } }, additionalProperties: false } },
            additionalProperties: false }, params);
        } catch (e) { fail(id, e); return close(); }
        caller = (params.caller ?? {}) as Caller;
        clearTimeout(idle);
        write({ v: protocol, id, result: { instance: this.instance, version: protocol, appVersion: this.version, schemaRevision: 1, providers: ['kernel'] } });
        return;
      }
      if (typeof input.method !== 'string' || !Object.hasOwn(methods, input.method)) {
        const gap = typeof input.method === 'string' && capabilityGap(input.method);
        fail(id, gap || new AutomationError('unavailable', 'Method is unavailable'));
        return;
      }
      const method = input.method as Method;
      const timeout = input.timeoutMs ?? 30000;
      try {
        validate({ type: 'integer', minimum: 1, maximum: 2147483647 }, timeout, 'timeoutMs');
        validate(methods[method].params, params);
      } catch (e) { fail(id, e); return; }
      const controller = new AbortController();
      pending = controller;
      let started = false;
      const timer = method === 'events.subscribe' ? null : setTimeout(() => {
        fail(id, started ? new AutomationError('outcome_unknown', 'Deadline elapsed after effects began') :
          new AutomationError('timeout', 'Operation timed out', undefined, true));
        controller.abort();
        close();
      }, timeout as number);
      void this.dispatch(method, params, {
        caller, signal: controller.signal, started: () => { started = true; },
        emit: (event, seq, data) => write({ v: protocol, id, event, seq, data }),
      }).then((result) => write({ v: protocol, id, result: result ?? null }), (error) => fail(id, error)).finally(() => {
        if (timer) clearTimeout(timer);
        pending = null;
      });
    };
    const peer: Peer = {
      close,
      data: (bytes) => {
        let at = 0;
        while (!closed && !ending && at < bytes.length) {
          const lf = bytes.indexOf(10, at);
          const next = lf < 0 ? bytes.length : lf;
          const part = bytes.subarray(at, next);
          if (size + part.length >= maxFrame) { fail('', new AutomationError('invalid_params', 'Frame exceeds size limit')); return close(); }
          if (!buffer) buffer = Buffer.allocUnsafe(maxFrame);
          part.copy(buffer, size);
          size += part.length;
          if (lf < 0) return;
          frame(buffer.subarray(0, size));
          size = 0;
          at = next + 1;
        }
      },
    };
    this.peers.add(peer);
    return peer;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const peer of this.peers) peer.close();
    this.listener?.close();
    this.helper?.kill();
    try {
      if (JSON.parse(fs.readFileSync(this.file, 'utf8')).instance === this.instance) fs.unlinkSync(this.file);
    } catch {}
    if (this.directory) {
      try { fs.unlinkSync(path.join(this.directory, 'socket')); } catch {}
      try { fs.rmdirSync(this.directory); } catch {}
    }
  }
}
