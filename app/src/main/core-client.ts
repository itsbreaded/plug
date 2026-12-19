import { EventEmitter } from 'node:events';
import net from 'node:net';
import { encodeFrame, type Frame, FrameDecoder, type FramePayload, KIND } from './framing';

const MAX_HELLO_BYTES = 1024 * 1024;

export interface CoreHello {
  framed: true;
  generation?: number;
  core?: { id?: string; name?: string };
  version?: string;
  [key: string]: unknown;
}

export interface RpcErrorPayload {
  code?: number;
  message?: string;
  data?: unknown;
}

export interface CoreClientOptions {
  pipePath: string;
  expectedCoreId?: string | null;
  generation?: number;
  requestTimeoutMs?: number;
  maxFrameBytes?: number;
}

interface PendingEntry {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  cleanup: () => void;
}

export class CoreClient extends EventEmitter {
  readonly pipePath: string;
  readonly expectedCoreId: string | null;
  readonly generation: number;
  readonly requestTimeoutMs: number;
  private readonly decoder: FrameDecoder;
  private socket: net.Socket | null = null;
  private framed = false;
  private closed = true;
  private nextId = 1;
  private pending = new Map<number, PendingEntry>();
  private abandonedAttaches = new Set<number>();
  private closeEmitted = false;

  constructor({
    pipePath,
    expectedCoreId = null,
    generation = 1,
    requestTimeoutMs = 15000,
    maxFrameBytes,
  }: CoreClientOptions) {
    super();
    if (typeof pipePath !== 'string' || !pipePath) throw new TypeError('pipePath is required');
    this.pipePath = pipePath;
    this.expectedCoreId = expectedCoreId;
    this.generation = generation;
    this.requestTimeoutMs = requestTimeoutMs;
    this.decoder = new FrameDecoder({ maxFrameBytes });
  }

  get isConnected(): boolean {
    return this.framed && !this.closed && !!this.socket && !this.socket.destroyed;
  }

  connect(): Promise<CoreHello> {
    if (this.socket) return Promise.reject(new Error('client already connecting or connected'));
    return new Promise((resolve, reject) => {
      let settled = false;
      let handshakeBuf: Buffer<ArrayBufferLike> = Buffer.alloc(0);
      const socket = net.connect(this.pipePath);
      this.socket = socket;
      this.closeEmitted = false;
      if (typeof socket.setNoDelay === 'function') socket.setNoDelay(true);

      const fail = (err: Error): void => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const onError = (err: Error): void => {
        if (!settled) fail(err);
        else if (this.socket === socket) this.emit('transport-error', err);
      };

      const onClose = (hadError: boolean): void => {
        if (!settled) fail(new Error('core connection closed during hello'));
        if (this.socket === socket) this.handleClose(hadError ? 'socket-error' : 'socket-closed');
      };

      const onConnect = (): void => {
        socket.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: 0,
            method: 'hello',
            params: { framed: true, generation: this.generation },
          })}\n`,
        );
      };

      const onHandshakeData = (chunk: Buffer): void => {
        handshakeBuf = handshakeBuf.length ? Buffer.concat([handshakeBuf, chunk]) : chunk;
        const nl = handshakeBuf.indexOf(0x0a);
        if (nl < 0) {
          if (handshakeBuf.length > MAX_HELLO_BYTES) {
            fail(new Error('hello response too large'));
            socket.destroy();
          }
          return;
        }
        const line = handshakeBuf.subarray(0, nl).toString('utf8');
        const rest = handshakeBuf.subarray(nl + 1);
        socket.removeListener('data', onHandshakeData);
        let reply: { result?: CoreHello; error?: RpcErrorPayload };
        try {
          reply = JSON.parse(line);
        } catch {
          fail(new Error(`bad hello response: ${line.slice(0, 200)}`));
          socket.destroy();
          return;
        }
        if (reply.error) {
          fail(new Error(`hello failed: ${JSON.stringify(reply.error)}`));
          socket.destroy();
          return;
        }
        const hello = reply.result;
        if (!hello || hello.framed !== true) {
          fail(new Error('core did not enter framed mode'));
          socket.destroy();
          return;
        }
        const actualId = hello.core?.id;
        if (this.expectedCoreId && actualId !== this.expectedCoreId) {
          fail(new Error(`core id mismatch: expected ${this.expectedCoreId}, got ${actualId || '<none>'}`));
          socket.destroy();
          return;
        }
        if (
          hello.generation !== undefined &&
          hello.generation !== null &&
          hello.generation !== this.generation
        ) {
          fail(
            new Error(`unsupported protocol generation: ${hello.generation} (expected ${this.generation})`),
          );
          socket.destroy();
          return;
        }
        this.framed = true;
        this.closed = false;
        settled = true;
        socket.on('data', (data: Buffer) => {
          if (this.socket !== socket) return;
          this.onData(data);
        });
        if (rest.length) this.onData(rest);
        resolve(hello);
      };

      socket.on('connect', onConnect);
      socket.on('data', onHandshakeData);
      socket.on('error', onError);
      socket.on('close', onClose);
    });
  }

  private handleClose(reason: string): void {
    if (this.closeEmitted) return;
    this.closeEmitted = true;
    const wasLive = this.framed;
    this.framed = false;
    this.closed = true;
    for (const entry of this.pending.values()) {
      entry.cleanup();
      entry.reject(new Error('core connection closed'));
    }
    this.pending.clear();
    this.abandonedAttaches.clear();
    if (wasLive) this.emit('close', { reason });
  }

  private onData(chunk: Buffer): void {
    let frames: Frame[];
    try {
      frames = this.decoder.push(chunk);
    } catch (e) {
      this.emit('transport-error', e instanceof Error ? e : new Error(String(e)));
      this.socket?.destroy();
      return;
    }
    for (const frame of frames) {
      try {
        this.onFrame(frame.channel, frame.kind, frame.payload);
      } catch (e) {
        this.emit('transport-error', e instanceof Error ? e : new Error(String(e)));
      }
    }
  }

  private onFrame(channel: number, kind: number, payload: Buffer): void {
    if (channel === 0) {
      if (kind !== KIND.DATA) return;
      let msg: any;
      try {
        msg = JSON.parse(payload.toString('utf8'));
      } catch {
        this.emit('transport-error', new Error('malformed JSON-RPC frame'));
        return;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        entry.cleanup();
        if (msg.error) {
          const err = new Error(msg.error.message || 'rpc error') as Error & { rpc?: RpcErrorPayload };
          err.rpc = msg.error;
          entry.reject(err);
        } else {
          entry.resolve(msg.result);
        }
      } else if (this.abandonedAttaches.delete(msg.id)) {
        // A cancelled attach can still allocate a viewer on this connection.
        const channel = msg.result?.channel;
        if (Number.isInteger(channel) && channel > 0 && this.isConnected) this.closeStream(channel);
      } else {
        this.emit('notification', msg);
      }
      return;
    }

    if (kind === KIND.DATA) {
      this.emit('stream-data', channel, payload);
    } else if (kind === KIND.CLOSE) {
      let reason: unknown = null;
      if (payload.length) {
        try {
          reason = JSON.parse(payload.toString('utf8'));
        } catch {
          reason = null;
        }
      }
      this.emit('stream-close', channel, reason);
    } else if (kind === KIND.RESIZE) {
      if (payload.length >= 4) {
        this.emit('stream-resize', channel, {
          cols: payload.readUInt16LE(0),
          rows: payload.readUInt16LE(2),
        });
      }
    } else if (kind === KIND.SIZE_CONTROL) {
      if (payload.length >= 5) {
        this.emit('size-control', channel, {
          cols: payload.readUInt16LE(0),
          rows: payload.readUInt16LE(2),
          leads: (payload.readUInt8(4) & 1) !== 0,
        });
      }
    }
  }

  request<T = any>(method: string, params: unknown = {}, deadline: number | AbortSignal = this.requestTimeoutMs): Promise<T> {
    if (!this.isConnected) return Promise.reject(new Error('core not connected'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      // Cancelling observation cannot retract a request already written to core.
      const abandon = (reason: unknown) => {
        if (!this.pending.delete(id)) return;
        if (method === 'terminal.attach') this.abandonedAttaches.add(id);
        reject(reason);
      };
      let cleanup: () => void;
      if (typeof deadline === 'number') {
        const timer = setTimeout(() => {
          abandon(new Error(`rpc timeout: ${method}`));
        }, deadline);
        timer.unref?.();
        cleanup = () => clearTimeout(timer);
      } else {
        deadline.throwIfAborted();
        const abort = () => {
          abandon(deadline.reason);
        };
        deadline.addEventListener('abort', abort, { once: true });
        cleanup = () => deadline.removeEventListener('abort', abort);
      }
      this.pending.set(id, { resolve: resolve as (v: any) => void, reject, cleanup });
      let frame: Buffer;
      try {
        frame = encodeFrame(0, KIND.DATA, JSON.stringify({ jsonrpc: '2.0', id, method, params }));
      } catch (e) {
        cleanup();
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      try {
        this.socket!.write(frame);
      } catch (e) {
        cleanup();
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  sendFrame(channel: number, kind: number, payload?: FramePayload): boolean {
    if (!this.isConnected) throw new Error('core not connected');
    return this.socket!.write(encodeFrame(channel, kind, payload));
  }

  sendData(channel: number, bytes: FramePayload): boolean {
    return this.sendFrame(channel, KIND.DATA, bytes);
  }

  sendAutomatic(channel: number, bytes: FramePayload): boolean {
    return this.sendFrame(channel, KIND.AUTOMATIC_INPUT, bytes);
  }

  credit(channel: number, n: number): boolean {
    if (!Number.isInteger(n) || n <= 0 || n > 0xffffffff) {
      throw new RangeError('credit must be a positive uint32');
    }
    const payload = Buffer.allocUnsafe(4);
    payload.writeUInt32LE(n >>> 0, 0);
    return this.sendFrame(channel, KIND.CREDIT, payload);
  }

  resize(channel: number, cols: number, rows: number): boolean {
    if (
      !Number.isInteger(cols) ||
      cols < 1 ||
      cols > 0xffff ||
      !Number.isInteger(rows) ||
      rows < 1 ||
      rows > 0xffff
    ) {
      throw new RangeError('resize cols/rows must be uint16 >= 1');
    }
    const payload = Buffer.allocUnsafe(4);
    payload.writeUInt16LE(cols & 0xffff, 0);
    payload.writeUInt16LE(rows & 0xffff, 2);
    return this.sendFrame(channel, KIND.RESIZE, payload);
  }

  focus(channel: number, focused: boolean): boolean {
    return this.sendFrame(channel, KIND.FOCUS, Buffer.from([focused ? 1 : 0]));
  }

  facts(channel: number, facts: Record<string, unknown>): boolean {
    if (!facts || typeof facts !== 'object' || Array.isArray(facts)) {
      throw new TypeError('facts must be an object');
    }
    const body = Buffer.from(JSON.stringify(facts), 'utf8');
    if (body.length > 4096) throw new RangeError('facts payload too large');
    return this.sendFrame(channel, KIND.FACTS, body);
  }

  closeStream(channel: number): boolean {
    return this.sendFrame(channel, KIND.CLOSE, Buffer.alloc(0));
  }

  close(): void {
    const socket = this.socket;
    this.socket = null;
    if (socket && !socket.destroyed) {
      try {
        socket.destroy();
      } catch {}
    }
    this.handleClose('client-closed');
  }
}
