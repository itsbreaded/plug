import { afterEach, expect, it, vi } from 'vitest';
import { branchInfo, createReports } from '../packages/default-bundle/mods/files-git/worktrees/reports.js';

afterEach(() => vi.useRealTimers());

it.each([
  ['', ''],
  ['# branch.ab +2 -3', ''],
  ['# branch.upstream origin/topic\n# branch.ab +0 -0', ''],
  ['# branch.upstream origin/topic\n# branch.ab +4 -0', '↑4'],
  ['# branch.upstream origin/topic\n# branch.ab +0 -3', '↓3'],
  ['# branch.upstream origin/topic\n# branch.ab +4 -3', '↑4 ↓3'],
])('shows only nonzero counts for a tracked branch %s', (tracking, counts) => {
  expect(branchInfo('# branch.head topic\n' + tracking)).toEqual({ branch: 'topic', counts });
});

it('uses an abbreviated detached commit and keeps unborn branch names', () => {
  expect(branchInfo('# branch.oid 1234ab567890\r\n# branch.head (detached)\r\n').branch).toBe('1234ab56');
  expect(branchInfo('# branch.oid (initial)\n# branch.head main').branch).toBe('main');
});

function fixture() {
  vi.useFakeTimers();
  const controller = new AbortController();
  const reply = (args: string[]) => ({
    code: 0, stdout: args.includes('rev-parse') ? '/repo\n/repo/.git\n' : '# branch.head local\n',
  });
  const run = vi.fn(async (_file: string, args: string[]) => reply(args));
  const action = vi.fn(async (_method: string, { argv }: { argv: string[] }) => reply(argv));
  const service = createReports({ signal: controller.signal, host: { run }, api: { action } });
  return { controller, run, action, service };
}

it('shares discovery per folder and status per checkout on the owning machine', async () => {
  const { run, action, service } = fixture();
  const notify = vi.fn();
  const first = service.watch(null, '/repo', notify);
  const second = service.watch(null, '/repo/', vi.fn());
  const sub = service.watch(null, '/repo/src', vi.fn());
  const remote = service.watch('peer','/repo',vi.fn());
  await vi.advanceTimersByTimeAsync(1);
  expect(run.mock.calls.filter(([, args]) => args.includes('rev-parse'))).toHaveLength(2);
  expect(run.mock.calls.filter(([, args]) => args.includes('status'))).toHaveLength(1);
  expect(action).toHaveBeenCalledTimes(2);
  expect(action).toHaveBeenCalledWith('machine.exec', { machine: 'peer', argv: expect.arrayContaining(['git','status']), write: false });
  expect(notify).toHaveBeenLastCalledWith({ repository: 'repo', branch: 'local', counts: '' });
  const later = service.watch(null, '/repo/docs', vi.fn());
  await vi.advanceTimersByTimeAsync(1);
  expect(run.mock.calls.filter(([, args]) => args.includes('status'))).toHaveLength(1);
  later();
  second();
  sub();
  remote();
  run.mockRejectedValueOnce(Error('Git unavailable'));
  await vi.advanceTimersByTimeAsync(15_000);
  expect(notify).toHaveBeenLastCalledWith(undefined);
  expect(action).toHaveBeenCalledTimes(2);
  first();
  expect(vi.getTimerCount()).toBe(0);
});

it('does not publish or restart after a feature closes during a status read', async () => {
  const { run, service } = fixture();
  const pending = Promise.withResolvers<{code: number; stdout: string}>();
  run.mockResolvedValueOnce({ code: 0, stdout: '/repo\n/repo/.git\n' }).mockReturnValueOnce(pending.promise);
  const notify = vi.fn();
  service.watch(null, '/repo', notify);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(2);
  service.stop();
  pending.resolve({ code: 0, stdout: '# branch.head obsolete' });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(notify).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(vi.getTimerCount()).toBe(0);
});

it('discards late discovery after navigation and stops on retirement', async () => {
  const { run, controller, service } = fixture();
  const pending = Promise.withResolvers<{code: number; stdout: string}>();
  run.mockReturnValueOnce(pending.promise);
  const stale = vi.fn();
  const unwatch = service.watch(null, '/old', stale);
  await vi.advanceTimersByTimeAsync(1);
  unwatch();
  const current = vi.fn();
  service.watch(null, '/repo', current);
  pending.resolve({ code: 0, stdout: '/old\n/old/.git\n' });
  await vi.advanceTimersByTimeAsync(5);
  expect(stale).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(current).toHaveBeenLastCalledWith(expect.objectContaining({ repository: 'repo' }));
  expect(run).toHaveBeenCalledTimes(3);
  controller.abort();
  service.stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(run).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});
