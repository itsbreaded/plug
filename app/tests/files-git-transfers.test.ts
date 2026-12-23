import { expect, it, vi } from 'vitest';
import createDiff from '../packages/default-bundle/mods/files-git/views/files-git/diff-load.js';
import { imageTransfer } from '../packages/default-bundle/mods/files-git/views/files-git/image-queue.js';

it('limits each peer to two transfers and rechecks the viewport before taking more work', async () => {
  const order: number[] = [];
  const gates = Array.from({ length: 5 }, () => Promise.withResolvers<void>());
  const ranks = [200, 0, 50, 0, 300];
  const tasks = gates.map((gate, id) => imageTransfer('slow', () => {
    order.push(id);
    return gate.promise;
  }, { priority: () => ranks[id] }));
  await Promise.resolve();
  expect(order).toEqual([1, 3]);
  expect(await imageTransfer('other', async () => 1)).toBe(1);
  expect(await imageTransfer(null, async () => 2)).toBe(2);
  ranks[4] = 0;
  gates[1]!.resolve();
  await vi.waitFor(() => expect(order).toEqual([1, 3, 4]));
  gates.forEach(gate => gate.resolve());
  await Promise.all(tasks);
  expect(order).toEqual([1, 3, 4, 2, 0]);
});

it('drops queued reads and ignores late replies without occupying a slot after failure', async () => {
  const abort = new AbortController();
  const gate = Promise.withResolvers<void>();
  const stale = vi.fn();
  const first = imageTransfer('cancel', () => gate.promise, { signal: abort.signal });
  const second = imageTransfer('cancel', () => gate.promise);
  const queued = imageTransfer('cancel', stale, { signal: abort.signal });
  await Promise.resolve();
  abort.abort();
  await expect(queued).rejects.toHaveProperty('name', 'AbortError');
  gate.resolve();
  await expect(first).rejects.toHaveProperty('name', 'AbortError');
  await second;
  expect(stale).not.toHaveBeenCalled();
  await expect(imageTransfer('cancel', async () => { throw Error('missing'); })).rejects.toThrow('missing');
  expect(await imageTransfer('cancel', async () => 'retry')).toBe('retry');
});

it('retries one image diff side without restarting the pending side', async () => {
  const base = Promise.withResolvers<{ path: string }>();
  const loadRevisionImage = vi.fn(() => base.promise);
  const loadWorkingImage = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue({ path: 'current' });
  const { diffLoadMethods } = createDiff({
    actions: {}, fileAccess: {}, markdown: {}, panelSettings: {}, textUtils: {},
    paths: { joinPath: () => 'image.png' },
    imageFormat: { imageKind: () => 'image' },
    imagePreview: { loadWorkingImage, loadRevisionImage },
    diffData: { previewSide: (_: unknown, before: boolean) => ({ path: 'image.png', revision: before ? 'HEAD' : null }) },
  });
  const request = { context: { on: 'diff' } };
  const jobs: Promise<void>[] = [];
  const cx = { notify: vi.fn(), spawn: (run: (task: unknown) => Promise<void>) => jobs.push(run(cx)) };
  const diff = { ...diffLoadMethods, request, imagePreviews: [null, null], isVisible: () => true };
  diff.loadImages(request, cx, undefined);
  await jobs[1];
  expect(diff.imagePreviews[1]).toEqual({ error: 'offline' });
  diff.loadImages(request, cx, 1);
  base.resolve({ path: 'base' });
  await Promise.all(jobs);
  expect(loadRevisionImage).toHaveBeenCalledTimes(1);
  expect(diff.imagePreviews).toEqual([{ path: 'base' }, { path: 'current' }]);
});
