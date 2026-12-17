import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoreClient } from '../src/main/core-client';
import { encodeFrame, FrameDecoder, KIND } from '../src/main/framing';

describe('framed transport primitives', () => {
  it('round-trips concatenated and split frames', () => {
    const decoder = new FrameDecoder({ maxFrameBytes: 1024 });
    const a = encodeFrame(3, KIND.DATA, 'hello');
    const b = encodeFrame(1, KIND.CREDIT, [1, 0, 0, 0]);
    const combined = Buffer.concat([a, b]);
    expect(decoder.push(combined.subarray(0, 5))).toEqual([]);
    const frames = decoder.push(combined.subarray(5));
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({ channel: 3, kind: KIND.DATA });
    expect(frames[0]?.payload.toString('utf8')).toBe('hello');
    expect(frames[1]?.channel).toBe(1);
    expect(frames[1]?.kind).toBe(KIND.CREDIT);
    expect([...(frames[1]?.payload ?? [])]).toEqual([1, 0, 0, 0]);
  });

  it('rejects oversized frames instead of buffering them', () => {
    const decoder = new FrameDecoder({ maxFrameBytes: 8 });
    const oversized = encodeFrame(1, KIND.DATA, '0123456789');
    expect(() => decoder.push(oversized)).toThrow(/frame too large/);
  });

  it('validates frame channel, kind and payload types', () => {
    expect(() => encodeFrame(-1, KIND.DATA, 'x')).toThrow(/channel/);
    expect(() => encodeFrame(1, 300, 'x')).toThrow(/kind/);
    expect(() => encodeFrame(1, KIND.DATA, { bad: true } as never)).toThrow(/payload/);
  });
});

interface FakeServer {
  pipePath: string;
  received: Array<{ channel: number; kind: number; payload: Buffer }>;
  close(): Promise<void>;
  send(channel: number, kind: number, payload?: Buffer | string): void;
  clientFrameEvents: Promise<void>;
}

async function createFakeCore(coreId = 'test-core-id'): Promise<FakeServer> {
  const pipePath = `\\\\.\\pipe\\plug-test-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  const received: Array<{ channel: number; kind: number; payload: Buffer }> = [];
  let socket: net.Socket | null = null;
  const server = net.createServer((conn) => {
    socket = conn;
    let handshake = Buffer.alloc(0);
    let framed = false;
    const decoder = new FrameDecoder();
    conn.on('data', (chunk) => {
      if (!framed) {
        handshake = Buffer.concat([handshake, chunk]);
        const nl = handshake.indexOf(0x0a);
        if (nl < 0) return;
        const hello = JSON.parse(handshake.subarray(0, nl).toString('utf8'));
        const rest = handshake.subarray(nl + 1);
        expect(hello.method).toBe('hello');
        expect(hello.params.framed).toBe(true);
        conn.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: 0,
            result: { framed: true, generation: 1, core: { id: coreId }, version: '0.1.23' },
          })}\n`,
        );
        framed = true;
        if (rest.length) handleFrames(rest);
        return;
      }
      handleFrames(chunk);
    });
    const handleFrames = (chunk: Buffer) => {
      for (const frame of decoder.push(chunk)) {
        received.push({ channel: frame.channel, kind: frame.kind, payload: Buffer.from(frame.payload) });
        if (frame.channel === 0 && frame.kind === KIND.DATA) {
          const msg = JSON.parse(frame.payload.toString('utf8'));
          if (msg.method === 'ping') {
            conn.write(
              encodeFrame(
                0,
                KIND.DATA,
                JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { pong: true } }),
              ),
            );
          }
        }
      }
    };
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipePath, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const resolved = Promise.withResolvers<void>();
  return {
    pipePath,
    received,
    clientFrameEvents: resolved.promise,
    close: () =>
      new Promise<void>((resolve) => {
        try {
          socket?.destroy();
        } catch {}
        server.close(() => resolve());
      }),
    send: (channel, kind, payload) => {
      if (!socket || socket.destroyed) throw new Error('no connected client');
      socket.write(encodeFrame(channel, kind, payload));
    },
  };
}

describe('CoreClient framed session', () => {
  const clients: CoreClient[] = [];
  const servers: FakeServer[] = [];
  afterEach(async () => {
    for (const client of clients) client.close();
    clients.length = 0;
    for (const server of servers) await server.close();
    servers.length = 0;
  });

  it('performs hello, verifies core id, correlating JSON-RPC requests and stream frames', async () => {
    const server = await createFakeCore('core-abc');
    servers.push(server);
    const client = new CoreClient({ pipePath: server.pipePath, expectedCoreId: 'core-abc' });
    clients.push(client);
    const streamChunk = Promise.withResolvers<Buffer>();
    client.on('stream-data', (channel: number, payload: Buffer) => {
      if (channel === 7) streamChunk.resolve(payload);
    });
    const hello = await client.connect();
    expect(hello.core?.id).toBe('core-abc');
    expect(hello.framed).toBe(true);
    await expect(client.request('ping', {})).resolves.toEqual({ pong: true });
    server.send(7, KIND.DATA, Buffer.from('stream-bytes'));
    expect((await streamChunk.promise).toString('utf8')).toBe('stream-bytes');

    client.sendData(7, Buffer.from('human'));
    client.sendAutomatic(7, Buffer.from('reply'));
    client.credit(7, 4);
    client.resize(7, 120, 40);
    client.focus(7, true);
    client.facts(7, { cell: [8, 17] });
    await vi.waitFor(() => {
      expect(server.received.filter((f) => f.channel === 7 && f.kind === KIND.FACTS)).toHaveLength(1);
    });
    const onChannel7 = server.received.filter((f) => f.channel === 7);
    expect(onChannel7.some((f) => f.kind === KIND.DATA && f.payload.toString() === 'human')).toBe(true);
    expect(onChannel7.some((f) => f.kind === KIND.AUTOMATIC_INPUT && f.payload.toString() === 'reply')).toBe(
      true,
    );
    expect(onChannel7.some((f) => f.kind === KIND.CREDIT)).toBe(true);
    const resize = onChannel7.find((f) => f.kind === KIND.RESIZE);
    expect(resize?.payload.readUInt16LE(0)).toBe(120);
    expect(resize?.payload.readUInt16LE(2)).toBe(40);
    expect(onChannel7.some((f) => f.kind === KIND.FOCUS && f.payload[0] === 1)).toBe(true);
    expect(onChannel7.find((f) => f.kind === KIND.FACTS)?.payload.toString('utf8')).toBe('{"cell":[8,17]}');
  });

  it('refuses a core id mismatch during hello', async () => {
    const server = await createFakeCore('actual-core');
    servers.push(server);
    const client = new CoreClient({ pipePath: server.pipePath, expectedCoreId: 'expected-core' });
    clients.push(client);
    await expect(client.connect()).rejects.toThrow(/core id mismatch/);
  });
});
