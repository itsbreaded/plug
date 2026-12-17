'use strict';
// Minimal herdr-core framed client for the spike.
// Framing: [channel u32 LE][kind u8][len u32 LE][payload]; channel 0 is JSON-RPC.
// After `hello {framed:true}` the core switches from JSON lines to frames.

const net = require('node:net');
const { EventEmitter } = require('node:events');

const KIND = {
  DATA: 0,
  CREDIT: 1,
  CLOSE: 2,
  RESIZE: 3,
  FOCUS: 4,
  FACTS: 5,
  AUTOMATIC_INPUT: 6,
  SIZE_CONTROL: 7,
};

function encodeFrame(channel, kind, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const out = Buffer.allocUnsafe(9 + body.length);
  out.writeUInt32LE(channel >>> 0, 0);
  out.writeUInt8(kind & 0xff, 4);
  out.writeUInt32LE(body.length >>> 0, 5);
  body.copy(out, 9);
  return out;
}

class CoreClient extends EventEmitter {
  constructor(pipePath, expectedCoreId) {
    super();
    this.pipePath = pipePath;
    this.expectedCoreId = expectedCoreId;
    this.socket = null;
    this.nextId = 1;
    this.pending = new Map();
    this.frames = [];
    this.buf = Buffer.alloc(0);
    this.framed = false;
    this.hello = null;
    this.closed = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const socket = net.connect(this.pipePath);
      this.socket = socket;
      let lineBuf = '';
      let settled = false;
      const onError = (err) => {
        if (!settled) { settled = true; reject(err); }
        this.emit('error', err);
      };
      socket.once('error', onError);
      socket.once('connect', () => {
        socket.write(JSON.stringify({
          jsonrpc: '2.0', id: 0, method: 'hello',
          params: { framed: true, generation: 1 },
        }) + '\n');
      });
      const handshake = (chunk) => {
        lineBuf += chunk.toString('utf8');
        const nl = lineBuf.indexOf('\n');
        if (nl < 0) return;
        const line = lineBuf.slice(0, nl);
        const rest = Buffer.from(lineBuf.slice(nl + 1), 'utf8');
        socket.removeListener('data', handshake);
        let reply;
        try { reply = JSON.parse(line); } catch (e) { reject(new Error('bad hello: ' + line)); return; }
        if (reply.error) { reject(new Error('hello failed: ' + JSON.stringify(reply.error))); return; }
        this.hello = reply.result;
        if (!this.hello || this.hello.framed !== true) {
          reject(new Error('core did not enter framed mode'));
          return;
        }
        if (this.expectedCoreId && this.hello.core && this.hello.core.id !== this.expectedCoreId) {
          reject(new Error(`core id mismatch: expected ${this.expectedCoreId}, got ${this.hello.core && this.hello.core.id}`));
          socket.destroy();
          return;
        }
        this.framed = true;
        settled = true;
        socket.on('data', (chunk) => this._onData(chunk));
        socket.on('close', () => { this.closed = true; this.emit('close'); for (const p of this.pending.values()) p.reject(new Error('core connection closed')); this.pending.clear(); });
        if (rest.length) this._onData(rest);
        resolve(this.hello);
      };
      socket.on('data', handshake);
    });
  }

  _onData(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.buf.length >= 9) {
      const channel = this.buf.readUInt32LE(0);
      const kind = this.buf.readUInt8(4);
      const len = this.buf.readUInt32LE(5);
      if (len > 16 * 1024 * 1024) { this.emit('error', new Error('frame too large')); this.socket.destroy(); return; }
      if (this.buf.length < 9 + len) return;
      const payload = this.buf.subarray(9, 9 + len);
      this.buf = this.buf.subarray(9 + len);
      this._onFrame(channel, kind, payload);
    }
  }

  _onFrame(channel, kind, payload) {
    if (channel === 0) {
      // JSON-RPC response or notification on channel 0.
      if (kind !== KIND.DATA) return;
      let msg;
      try { msg = JSON.parse(payload.toString('utf8')); } catch { return; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(Object.assign(new Error(msg.error.message || 'rpc error'), { rpc: msg.error }));
        else resolve(msg.result);
      } else {
        this.emit('notification', msg);
      }
      return;
    }
    if (kind === KIND.DATA) {
      this.emit('stream-data', channel, Buffer.from(payload));
    } else if (kind === KIND.CLOSE) {
      let reason = null;
      try { reason = JSON.parse(payload.toString('utf8')); } catch {}
      this.emit('stream-close', channel, reason);
    } else if (kind === KIND.SIZE_CONTROL) {
      if (payload.length >= 5) {
        this.emit('size-control', channel, { cols: payload.readUInt16LE(0), rows: payload.readUInt16LE(2), leads: payload[4] === 1 });
      }
    } else if (kind === KIND.RESIZE) {
      if (payload.length >= 4) this.emit('stream-resize', channel, { cols: payload.readUInt16LE(0), rows: payload.readUInt16LE(2) });
    }
  }

  request(method, params, timeoutMs = 15000) {
    if (!this.framed) return Promise.reject(new Error('not connected'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`rpc timeout: ${method}`)); }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      const msg = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }), 'utf8');
      this.socket.write(encodeFrame(0, KIND.DATA, msg));
    });
  }

  sendFrame(channel, kind, payload) {
    if (!this.socket || this.closed) return;
    this.socket.write(encodeFrame(channel, kind, payload));
  }

  sendData(channel, bytes) { this.sendFrame(channel, KIND.DATA, bytes); }
  sendAutomatic(channel, bytes) { this.sendFrame(channel, KIND.AUTOMATIC_INPUT, bytes); }
  credit(channel, n) {
    const b = Buffer.allocUnsafe(4);
    b.writeUInt32LE(n >>> 0, 0);
    this.sendFrame(channel, KIND.CREDIT, b);
  }
  resize(channel, cols, rows) {
    const b = Buffer.allocUnsafe(4);
    b.writeUInt16LE(cols & 0xffff, 0);
    b.writeUInt16LE(rows & 0xffff, 2);
    this.sendFrame(channel, KIND.RESIZE, b);
  }
  focus(channel, focused) { this.sendFrame(channel, KIND.FOCUS, Buffer.from([focused ? 1 : 0])); }
  facts(channel, facts) { this.sendFrame(channel, KIND.FACTS, Buffer.from(JSON.stringify(facts), 'utf8')); }

  close() {
    if (this.socket) this.socket.destroy();
  }
}

module.exports = { CoreClient, KIND, encodeFrame };
