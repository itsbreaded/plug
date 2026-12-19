import { expect, it, vi } from 'vitest';
import { PluginHistory } from '../src/renderer/src/app/plugin-history';

it('reports one outcome per invocation without retaining payloads or changing prior snapshots', () => {
  const history = new PluginHistory();
  const controller = new AbortController();
  const one = history.begin('example', 'run', controller.signal);
  const two = history.begin('example', 'run', controller.signal);
  const pending = history.list('example', 2);
  expect(pending[0]!.logId).not.toEqual(pending[1]!.logId);
  two('completed');
  controller.abort();
  one('error');
  expect(pending.map(item => item.outcome)).toEqual(['running', 'running']);
  expect(history.list('example', 2).map(item => item.outcome)).toEqual(['retired', 'completed']);
  const event = { id: 'example', t: 'now', stage: 'activate', outcome: 'error' };
  history.lifecycle({ ...event, event: 'other', message: 'private' });
  history.lifecycle({ ...event, event: 'plugin-lifecycle', message: 'private' });
  expect(history.list(undefined, 50)).toHaveLength(3);
  expect(history.list('example', 1)).toEqual([{ pluginId: 'example', t: 'now', stage: 'activate', outcome: 'error' }]);
});

it('bounds the full log, filters before limiting, and never resurrects an evicted running entry', () => {
  const history = new PluginHistory();
  const { signal } = new AbortController();
  const removed = vi.spyOn(signal, 'removeEventListener');
  const finish = history.begin('first', 'test', signal);
  history.begin('second', 'test', signal)('cancelled');
  for (let i = 0; i < 199; i++) history.begin('other', String(i), signal)('completed');
  expect(removed).toHaveBeenCalledTimes(201);
  finish('completed');
  expect(history.list(undefined, 999)).toHaveLength(200);
  expect(history.list(undefined, undefined)).toHaveLength(50);
  expect(history.list('first', 1)).toEqual([]);
  expect(history.list('second', 1)[0]?.outcome).toEqual('cancelled');
  expect(history.list('other', 2).map(item => item.command)).toEqual(['197', '198']);
});
