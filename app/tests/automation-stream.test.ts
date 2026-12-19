import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { it } from 'vitest';
import { spawn } from 'node:child_process';
import { buildSync } from 'esbuild';
import { AutomationServer, type AutomationDispatch } from '../src/main/automation-server';
import { discoveryFile, protocol, type Reply } from '../src/shared/automation';

async function withServer(check: (connect: () => Promise<{
  socket: Socket;
  read: () => Promise<Reply>;
  send: (method: string) => void;
}>, subscribed: Promise<Parameters<AutomationDispatch>[2]>, home: string) => Promise<void>) {
  const home = mkdtempSync(join(tmpdir(), 'plug-stream-'));
  const sockets: Socket[] = [];
  const subscribed = Promise.withResolvers<Parameters<AutomationDispatch>[2]>();
  const server = new AutomationServer(home, 'test', join(process.cwd(), 'scripts', 'automation-pipe.cjs'),
    async (method, _, context) => {
      if (method === 'ping') return 'ok';
      subscribed.resolve(context);
      await new Promise<void>(resolve => context.signal.addEventListener('abort', () => resolve(), { once: true }));
    });
  try {
    await server.start();
    const { endpoint, instance } = JSON.parse(readFileSync(join(home, discoveryFile), 'utf8'));
    await check(async () => {
      const socket = createConnection(endpoint as string);
      sockets.push(socket);
      const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
      const read = async (): Promise<Reply> => {
        const line = await lines.next();
        if (line.done) throw new Error('Connection closed without a final reply');
        return JSON.parse(line.value);
      };
      const send = (method: string) => {
        const params = method === 'hello' ? { major: protocol, instance } : {};
        socket.write(JSON.stringify({ v: protocol, method, id: method, params }) + '\n');
      };
      send('hello');
      assert.equal(((await read()).result as { instance: string }).instance, instance);
      return { socket, read, send };
    }, subscribed.promise, home);
  } finally {
    for (const socket of sockets) socket.destroy();
    server.stop();
    rmSync(home, { recursive: true, force: true });
  }
}

it('propagates a blocked CLI output pipe back to the subscription', async () => {
  await withServer(async (connect, subscribed, home) => {
    const cli = join(home, 'cli.cjs');
    buildSync({ entryPoints: ['src/main/automation-cli.ts'], platform: 'node', bundle: true, outfile: cli });
    const other = await connect();
    const child = spawn(process.execPath, [cli, '--app-home', home, 'events', 'subscribe', '--json'],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try {
      const context = await subscribed;
      // Keep below the healthy transport rate. Only a stalled consumer should overflow.
      const payload = 'x'.repeat(32000);
      for (let seq = 1; seq <= 160 && !context.signal.aborted; seq++) {
        context.emit('tab.changed', seq, { payload });
        await sleep(25);
      }
      assert.ok(context.signal.aborted);
      other.send('ping');
      assert.equal((await other.read()).result, 'ok');
      const lines = createInterface({ input: child.stdout });
      let count = 0;
      let lost = false;
      for await (const line of lines) {
        const reply: Reply = JSON.parse(line);
        if (reply.event) assert.equal(reply.seq, ++count);
        else {
          assert.equal(reply.error?.code, 'events_lost');
          lost = true;
        }
      }
      assert.ok(count > 0 && lost);
    } finally {
      child.kill();
    }
  });
}, 15000);

it('delivers two full event bursts in order and returns capacity after each write', async () => {
  await withServer(async (connect, subscribed) => {
    const stream = await connect();
    stream.send('events.subscribe');
    const context = await subscribed;
    const barrier = await connect();
    for (const base of [0, 256]) {
      for (let i = 1; i <= 256; i++) context.emit('tab.changed', base + i, {});
      for (let i = 1; i <= 256; i++) assert.equal((await stream.read()).seq, base + i);
      // Let the server process the pipe helper's final write acknowledgement.
      barrier.send('ping');
      assert.equal((await barrier.read()).result, 'ok');
    }
  });
}, 15000);

for (const limit of ['count', 'bytes', 'sustained']) it(`limits a paused subscriber by ${limit} load without blocking another client`, async () => {
  await withServer(async (connect, subscribed) => {
    const stream = await connect();
    const other = await connect();
    stream.send('events.subscribe');
    const context = await subscribed;
    stream.socket.pause();
    const payload = 'x'.repeat(limit === 'count' ? 0 : limit === 'bytes' ? 600000 : 48000);
    const count = limit === 'count' ? 257 : limit === 'bytes' ? 2 : 160;
    for (let i = 1; i <= count && !context.signal.aborted; i++) {
      context.emit('tab.changed', i, { payload });
      if (limit === 'sustained') await sleep(8);
    }
    other.send('ping');
    assert.equal((await other.read()).result, 'ok');
    assert.ok(context.signal.aborted);
    stream.socket.resume();
    let reply = await stream.read();
    while (reply.event) reply = await stream.read();
    assert.equal(reply.id, 'events.subscribe');
    assert.equal(reply.error?.code, 'events_lost');
    other.send('ping');
    assert.equal((await other.read()).result, 'ok');
  });
}, 15000);
