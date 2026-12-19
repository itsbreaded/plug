import { expect, it } from 'vitest';
import { recoveryStatus } from '../packages/default-bundle/mods/session-restoration/main.js';

it('separates terminal keep from agent reports and avoids stale remote status', () => {
  const machines = [{ name: 'peer', connected: true }];
  const spaces = [{ id: 'space', tabs: [{ id: 'tab', root: { type: 'block', id: 'pane', content: { terminal: 't1' } } }] }];
  const terminal = { address: 'peer/t1', raw: { keep: true }, state: 'live', status: { app: 'fixture' } };
  const world = { connected: true, machines, docs: [{ machine: 'peer', spaces }], terminals: [terminal] };
  const row = () => recoveryStatus(world, 'peer')[0];
  expect(row()).toMatchObject({ status: 'kept', harness: 'fixture', reason: null });
  terminal.raw.keep = false;
  expect(row().status).toBe('not_kept');
  terminal.state = 'finished';
  expect(row()).toMatchObject({ status: 'finished', harness: null });
  machines[0].connected = false;
  expect(row()).toMatchObject({ status: 'unknown', harness: null, reason: expect.stringMatching(/Reconnect/) });
});
