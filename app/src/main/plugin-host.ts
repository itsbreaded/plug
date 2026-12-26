import { execFile, spawn } from 'node:child_process';
import { helperEnvironment } from './helper-environment';
import { open, realpath, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';
import type { PluginProcessChunk, PluginProcessExit } from '@plug/sdk';
import type { AppStorage } from './storage';
import type { HostOperation, ProcessRequest } from '../shared/bridge';

const maxBytes = 8 * 1024 * 1024;
const outputWatermark = 256 * 1024;

function localCommand(file: string) {
  return file === '@plug/node' ? { executable: process.execPath, env: helperEnvironment() }
    : { executable: file, env: undefined };
}

export class PluginProcessCancelled extends Error {}

export class PluginProcessHost {
  private readonly child;
  private readonly queue: PluginProcessChunk[] = [];
  private queuedBytes = 0;
  private wakeReader?: () => void;
  private failure?: Error;
  private ended = false;
  private cancelled = false;
  private writing = false;
  private readonly started: Promise<void>;
  readonly closed: Promise<PluginProcessExit>;
  readFinished = false;
  completionRequested = false;

  constructor({ file, args, cwd }: Extract<ProcessRequest, { kind: 'start' }>) {
    if (typeof file !== 'string' || !file || !Array.isArray(args) ||
      !args.every((arg) => typeof arg === 'string') || (cwd !== undefined && typeof cwd !== 'string'))
      throw new TypeError('Invalid process arguments');
    const { executable, env } = localCommand(file);
    const child = this.child = spawn(executable, args, { cwd, env, windowsHide: true, shell: false });
    const receive = (stream: PluginProcessChunk['stream'], bytes: Buffer) => {
      if (this.cancelled) return;
      this.queue.push({ stream, bytes: new Uint8Array(bytes) });
      this.queuedBytes += bytes.length;
      if (this.queuedBytes >= outputWatermark) {
        child.stdout.pause();
        child.stderr.pause();
      }
      this.wakeReader?.();
    };
    child.stdout.on('data', (bytes) => receive('stdout', bytes));
    child.stderr.on('data', (bytes) => receive('stderr', bytes));
    // Write callbacks surface pipe failures to the caller.
    child.stdin.on('error', () => {});
    this.started = new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.on('error', (error: NodeJS.ErrnoException) => {
        this.failure = new Error(`Plugin process failed (${error.code ?? 'unknown'})`);
        reject(this.failure);
      });
    });
    this.closed = new Promise((resolve) => {
      child.once('close', (code, signal) => {
        this.ended = true;
        this.wakeReader?.();
        resolve({ code, signal });
      });
    });
  }

  ready(): Promise<void> {
    return this.started;
  }

  async read(): Promise<PluginProcessChunk | undefined> {
    if (this.wakeReader) throw new Error('Plugin process already has a pending read');
    while (!this.queue.length && !this.ended && !this.cancelled) {
      await new Promise<void>((resolve) => { this.wakeReader = resolve; });
      this.wakeReader = undefined;
    }
    this.ensureActive();
    const chunk = this.queue.shift();
    if (!chunk) {
      this.readFinished = true;
      return undefined;
    }
    this.queuedBytes -= chunk.bytes.byteLength;
    if (this.queuedBytes < outputWatermark / 2) {
      this.child.stdout.resume();
      this.child.stderr.resume();
    }
    return chunk;
  }

  async complete(): Promise<PluginProcessExit> {
    this.completionRequested = true;
    const result = await this.closed;
    this.ensureActive();
    return result;
  }

  private ensureActive(): void {
    if (this.cancelled) throw new PluginProcessCancelled('Plugin process cancelled');
    if (this.failure) throw this.failure;
  }

  async write(bytes?: Uint8Array): Promise<void> {
    this.ensureActive();
    if (bytes !== undefined && (!(bytes instanceof Uint8Array) || bytes.byteLength > outputWatermark))
      throw new TypeError('Expected a Uint8Array of at most 256 KiB');
    if (this.writing || !this.child.stdin.writable) throw new Error('Plugin process stdin is busy or closed');
    this.writing = true;
    try {
      await new Promise<void>((resolve, reject) => {
        const stdin = this.child.stdin;
        const done = (error?: Error | null) => {
          stdin.off('close', closed);
          stdin.off('error', done);
          if (this.cancelled) reject(new PluginProcessCancelled('Plugin process cancelled'));
          else if (error) reject(new Error('Plugin process stdin failed'));
          else resolve();
        };
        const closed = () => done(new Error('Plugin process stdin closed'));
        stdin.once('close', closed);
        stdin.once('error', done);
        if (bytes === undefined) this.child.stdin.end(done);
        else this.child.stdin.write(bytes, done);
      });
      this.ensureActive();
    } finally {
      this.writing = false;
    }
  }

  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.queue.length = 0;
    this.queuedBytes = 0;
    this.wakeReader?.();
    this.child.stdin.destroy();
    this.child.stdout.destroy();
    this.child.stderr.destroy();
    if (this.child.exitCode === null && this.child.signalCode === null) this.child.kill('SIGKILL');
  }
}

async function textFrom(chunks: AsyncIterable<Uint8Array>) {
  const data: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of chunks) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Plugin response exceeds 8 MiB');
    data.push(chunk);
  }
  return Buffer.concat(data).toString('utf8');
}

// A disconnected network drive can leave stat pending long after the user
// requested Browse. Fall back for this invocation without forgetting the path.
async function pickerStart(last?: string) {
  if (!last || !isAbsolute(last)) return homedir();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      stat(last).then(info => info.isDirectory() ? last : homedir(), () => homedir()),
      new Promise<string>(resolve => { timer = setTimeout(() => resolve(homedir()), 1500); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function invokeHost(
  op: HostOperation, signal: AbortSignal, owner?: Electron.BrowserWindow, storage?: AppStorage,
) {
  signal.throwIfAborted();
  switch (op.kind) {
    case 'pickDirectory': {
      const { dialog } = await import('electron');
      const key = JSON.stringify([op.pluginId, op.purpose]);
      const defaultPath = await pickerStart(storage?.pickerDirectory(key));
      signal.throwIfAborted();
      if (!owner || owner.isDestroyed()) return null;
      const result = await dialog.showOpenDialog(owner, {
        properties: ['openDirectory'],
        defaultPath,
      });
      signal.throwIfAborted();
      if (owner.isDestroyed()) return null;
      const selected = result.canceled ? null : result.filePaths[0] ?? null;
      if (selected) {
        try {
          storage?.rememberDirectory(key, selected);
        } catch {
          // A read-only profile must still be able to pick a folder.
        }
      }
      return selected;
    }
    case 'openExternal': {
      const url = new URL(op.url);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Expected an HTTPS link');
      const { shell } = await import('electron');
      signal.throwIfAborted();
      return shell.openExternal(url.href);
    }
    case 'realpath':
      if (typeof op.path !== 'string' || !isAbsolute(op.path)) throw new TypeError('Expected an absolute path');
      return realpath(op.path);
    case 'readTextIfExists':
    case 'readText': {
      if (typeof op.path !== 'string') throw new TypeError('Expected a file path');
      const file = await open(op.path, 'r').catch(error => {
        if (op.kind === 'readTextIfExists' && error.code === 'ENOENT') return null;
        throw error;
      });
      if (!file) return null;
      try {
        if (!(await file.stat()).isFile()) throw new Error('Expected a regular file');
        return await textFrom(file.createReadStream({ signal, autoClose: false }));
      } finally {
        await file.close();
      }
    }
    case 'writeText':
      if (typeof op.path !== 'string' || typeof op.text !== 'string')
        throw new TypeError('Expected path and text');
      return writeFile(op.path, op.text, { signal });
    case 'request': {
      const { url, method, headers, body, timeoutMs = 60000 } = op.options;
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647)
        throw new TypeError('Invalid HTTP timeoutMs');
      if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error('Expected HTTP or HTTPS');
      const deadline = AbortSignal.timeout(timeoutMs);
      const active = AbortSignal.any([signal, deadline]);
      try {
        const response = await fetch(url, { method, headers, body, redirect: op.options.redirect, signal: active });
        const text = response.body ? await textFrom(response.body) : '';
        active.throwIfAborted();
        return { status: response.status, headers: Object.fromEntries(response.headers), body: text };
      } catch (error) {
        signal.throwIfAborted();
        if (deadline.aborted) throw new Error('Plugin HTTP request timed out');
        throw error;
      }
    }
    case 'run':
      if (
        typeof op.file !== 'string' ||
        (op.timeoutMs !== undefined && (!Number.isSafeInteger(op.timeoutMs) || op.timeoutMs < 1 || op.timeoutMs > 2147483647)) ||
        !Array.isArray(op.args) ||
        !op.args.every((a) => typeof a === 'string') ||
        (op.cwd !== undefined && typeof op.cwd !== 'string')
      )
        throw new TypeError('Invalid process arguments');
      return new Promise<{ stdout: string; stderr: string; code: number }>((resolve, reject) => {
        const { executable, env } = localCommand(op.file);
        const child = execFile(
          executable,
          op.args,
          { cwd: op.cwd, env, signal, timeout: op.timeoutMs, windowsHide: true, maxBuffer: maxBytes },
          (error, stdout, stderr) => {
            if (error && typeof error.code !== 'number')
              reject(new Error('Process failed: ' + (error.code ?? error.signal ?? error.name)));
            else resolve({ stdout, stderr, code: Number(error?.code ?? 0) });
          },
        );
        child.stdin?.end();
      });
    default:
      throw new Error('Unknown host operation');
  }
}
