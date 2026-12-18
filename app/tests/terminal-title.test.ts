import { expect, it, vi } from 'vitest';
import { WorldService } from '../src/main/world-service';

it('keeps live titles across stale polls without broadcasting a workspace per frame', async () => {
  const world = new WorldService({
    pipePath: 'unused',
    clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }),
  });
  const terminals = [{ address: 't1', title: 'local' }, { address: 'peer/t1', title: 'old' }];
  const request = async (method: string) => method === 'terminal.list' ? { terminals } : {};
  Object.assign(world, { client: { isConnected: true, request, credit: vi.fn() }, statusChannel: 5 });
  await world.refresh();
  const changes = vi.fn();
  const snapshots = vi.fn();
  world.on('terminal-title', changes);
  world.on('snapshot', snapshots);
  const send = (title: unknown) => {
    const params = { terminal: 'peer/t1', type: 'title', data: { title } };
    const payload = Buffer.from(JSON.stringify({ method: 'event', params }) + '\n');
    for (const byte of payload) world['onStreamData'](5, Buffer.of(byte));
  };
  const poll = world.refresh();
  send('⠋ running');
  send('⠙ running');
  send('⠙ running');
  send(123);
  expect(changes).toHaveBeenCalledTimes(2);
  expect(changes).toHaveBeenLastCalledWith({ address: 'peer/t1', title: '⠙ running' });
  expect(snapshots).not.toHaveBeenCalled();
  await poll;
  expect(world.getSnapshot().terminals).toMatchObject([
    { title: 'local' }, { title: '⠙ running', raw: { title: '⠙ running' } },
  ]);
  send('');
  expect(world.getSnapshot().terminals[1]?.title).toBe('');
  expect(snapshots).toHaveBeenCalledTimes(1);
});
