import { expect, it } from 'vitest';
import * as H from '../src/renderer/src/app/world-utils';
import { agentFamilies, helperDestination } from '../packages/default-bundle/layouts/default.js';

const term = (address: string, parent?: string, state?: string) =>
  ({ address, parent, state: 'live', status: { state } });
const row = (address: string, state = 'idle', pinned = false) => ({ address, state, pinned });

it('preserves core sibling order and walks through programs without creating extra roots', () => {
  const terms = [
    term('t1'), term('t4', 't3', 'error'), term('t3', 't1'), term('t2', 't1', 'done'),
    term('host/t1'), term('host/t2', 'host/t1', 'working'), term('t9', 'missing'),
  ];
  const families = agentFamilies(terms, [row('t1'), row('t1'), row('host/t1')]);
  expect(families).toMatchObject([
    { state: 'idle', group: 'blocked', urgency: 'blocked', helpers: [
      { terminal: { address: 't3' }, guides: [], last: false, state: null },
      { terminal: { address: 't4' }, guides: [true], last: true, state: 'blocked' },
      { terminal: { address: 't2' }, guides: [], last: true, state: 'idle' },
    ] },
    { group: 'working', helpers: [{ terminal: { address: 'host/t2' } }] },
  ]);
});

it('uses listed marks, promotes pins once and ignores stale branches and OSC records', () => {
  const terms = [
    { ...term('a'), records: { child: { state: 'blocked' } } }, term('b', 'a'), term('c', 'b', 'working'),
    { ...term('d', 'a', 'blocked'), state: 'finished' }, term('e', 'd', 'blocked'),
  ];
  expect(agentFamilies(terms, [row('a'), row('b', 'done')])).toMatchObject([
    { group: 'working', urgency: 'done', helpers: [{ state: 'done' }, { state: 'working' }] },
  ]);
  expect(agentFamilies(terms, [row('a'), row('b', 'done', true)])).toMatchObject([
    { group: 'idle', helpers: [] }, { group: 'done', helpers: [{ state: 'working' }] },
  ]);
});

it('bounds guides and terminates on cycles, missing parents and very deep snapshots', () => {
  const chain = Array.from({ length: 10000 }, (_, i) => term(String(i), String(i - 1)));
  const families = agentFamilies([...chain, term('x', 'y'), term('y', 'x')], [row('0'), row('x'), row('y')]);
  expect(families).toHaveLength(2);
  expect(families[0].helpers).toHaveLength(9999);
  expect(families[0].helpers.at(-1).guides).toHaveLength(4);
  expect(families[1].helpers).toHaveLength(1);
});

it('keeps on the helper machine, preferring the active Space then the nearest placed ancestor', () => {
  const space = (id: string) => ({
    id, tabs: [{ id, root: { id, type: 'block', content: { terminal: id } } }],
  });
  const peer = { machine: 'peer', spaces: [space('t1'), space('t2')] };
  const world = { docs: [peer], terminals: [term('peer/t3', 'peer/t2'), term('peer/t2', 'peer/t1')] };
  const helper = { machine: 'peer', parent: 'peer/t3' };
  const local = { spaceEntry: { machine: null } };
  const active = { spaceEntry: { machine: 'peer', space: space('t1') } };
  expect(helperDestination(world, active, helper, H)).toBe(active.spaceEntry);
  expect(helperDestination(world, local, helper, H)?.space.id).toBe('t2');
  expect(helperDestination(world, local, { ...helper, parent: 'missing' }, H)?.space.id).toBe('t1');
  expect(helperDestination({ ...world, docs: [] }, local, helper, H)).toBeUndefined();
});

it('keeps an active duplicate placement and falls back to document order otherwise', () => {
  const spaces = ['first', 'current'].map(id => ({
    id, tabs: [{ id, root: { id, type: 'block', content: { terminal: 't1' } } }],
  }));
  const world = { docs: [{ machine: null, spaces }] } as unknown as Parameters<typeof H.listSpaces>[0];
  const spaceEntry = H.findSpaceEntry(world, 'current');
  const tabEntry = H.resolveActiveTab(spaceEntry, 'current');
  const pane = H.resolveActivePane(tabEntry, 'current');
  const active = { machine: null, spaceEntry, tabEntry, pane, address: 't1' };
  expect(H.findPaneByAddress(world, 't1', active)?.spaceId).toBe('current');
  expect(H.findPaneByAddress(world, 't1')?.spaceId).toBe('first');
  expect(H.findPaneByAddress(world, 't2', active)).toBeNull();
});
