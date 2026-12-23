import { afterEach, expect, it, vi } from 'vitest';
import { TerminalManager } from '../src/renderer/src/terminal/terminal-manager';
import { OutputRedraw } from '../src/renderer/terminal/output-scheduling';

vi.mock('../src/renderer/terminal/ghostty-surface', () => ({}));
vi.mock('../src/renderer/terminal/graphics-cache', () => ({}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('shares one output clock, promotes pending typing and cancels parked frames', () => {
  vi.useFakeTimers();
  const paint = vi.fn();
  const other = vi.fn();
  const active = new OutputRedraw(paint);
  const background = new OutputRedraw(other);
  active.request();
  active.request();
  background.request();
  background.request();
  expect(paint).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(1);
  active.input();
  expect(paint).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(32);
  expect(other).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(other).toHaveBeenCalledOnce();
  background.request();
  background.cancel();
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(166);
  active.request();
  active.request();
  expect(paint).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(1);
  active.request();
  active.request();
  expect(paint).toHaveBeenCalledTimes(5);
  vi.advanceTimersByTime(33);
  expect(paint).toHaveBeenCalledTimes(6);
  expect(other).toHaveBeenCalledOnce();
});

it('checks attachment identity again when yielding a long output queue', async () => {
  let now = 1;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  let resume!: () => void;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  const yieldTask = vi.fn(() => pause);
  vi.stubGlobal('scheduler', { yield: yieldTask });
  const { write, pane, release } = burst();
  write.mockImplementationOnce(async () => { now += 6; });
  await vi.waitFor(() => expect(yieldTask).toHaveBeenCalledOnce());
  expect(write).toHaveBeenCalledOnce();
  pane.streamMeta = { channel: 4 };
  resume();
  release();
  await pane.writeQueue;
  expect(write).toHaveBeenCalledOnce();
});

function burst(address = 't1') {
  let release!: () => void;
  let fail!: (error: Error) => void;
  const held = new Promise<void>((resolve, reject) => { release = resolve; fail = reject; });
  const creditStream = vi.fn().mockResolvedValue({ ok: true }).mockReturnValueOnce(held);
  vi.stubGlobal('window', { plug: { creditStream } });
  const manager = Object.assign(Object.create(TerminalManager.prototype), {
    outputWatchers: new Map(), childDrag: null,
  });
  const write = vi.fn(async (_data: Uint8Array) => {});
  const pane = {
    address, streamMeta: { channel: 4 }, surface: { write }, writeQueue: Promise.resolve(),
  };
  const send = (n: number) => manager.queueWrite(pane, new Uint8Array(n));
  send(1);
  send(2);
  send(3);
  return { release, fail, creditStream, pane, write, send };
}

it('consumes ordered output without waiting on credit and combines only consumed bytes', async () => {
  const { release, creditStream, pane, write } = burst();
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(3));
  await pane.writeQueue;
  expect(write.mock.calls.map(([data]) => data.length)).toEqual([1, 2, 3]);
  expect(creditStream.mock.calls).toEqual([['t1', 4, 1]]);
  release();
  await vi.waitFor(() => expect(creditStream.mock.calls).toEqual([['t1', 4, 1], ['t1', 4, 5]]));
});

it('does not transfer pending credit across a reattach even if the channel is reused', async () => {
  const { release, creditStream, pane, send } = burst();
  await pane.writeQueue;
  pane.streamMeta = { channel: 4 };
  send(7);
  await pane.writeQueue;
  release();
  await Promise.resolve();
  expect(creditStream.mock.calls).toEqual([['t1', 4, 1], ['t1', 4, 7]]);
});

it('continues with new credit after an IPC error without retrying ambiguous bytes', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { fail, creditStream, pane } = burst();
  await pane.writeQueue;
  fail(new Error('lost reply'));
  await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
  expect(creditStream.mock.calls).toEqual([['t1', 4, 1], ['t1', 4, 5]]);
});

it('groups remote credit by consumed bytes and drops the remainder on channel reuse', async () => {
  const { release, creditStream, pane, send } = burst('peer/t1');
  const threshold = 32 * 1024;
  send(threshold - 7);
  await pane.writeQueue;
  expect(creditStream).not.toHaveBeenCalled();
  send(1);
  send(10);
  send(threshold);
  send(20);
  await pane.writeQueue;
  expect(creditStream.mock.calls).toEqual([['peer/t1', 4, threshold]]);
  release();
  await vi.waitFor(() => expect(creditStream).toHaveBeenLastCalledWith('peer/t1', 4, threshold + 30));
  send(8);
  await pane.writeQueue;
  pane.streamMeta = { channel: 4 };
  send(threshold - 1);
  await pane.writeQueue;
  expect(creditStream).toHaveBeenCalledTimes(2);
  send(2);
  await pane.writeQueue;
  expect(creditStream).toHaveBeenLastCalledWith('peer/t1', 4, threshold + 1);
});
