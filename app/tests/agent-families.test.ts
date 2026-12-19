import { expect, it } from 'vitest';
import * as H from '../src/renderer/src/app/world-utils';
import { agentFamilies, compileAgentView, helperDestination, launchedHarness, observedActivity } from '../packages/default-bundle/layouts/default.js';

it('uses the launcher entry point for the initial agent icon', () => {
  for (const args of [
    ['C:\\bin\\codex.exe'], ['node', '/tools/codex.js'], ['bun', 'x', 'codex'],
    ['npx', '-y', '@openai/codex'], ['pnpm', 'dlx', 'codex'], ['deno', 'run', 'codex.ts'],
    ['powershell.exe', '-NoExit', '-Command', "& 'C:\\tools\\codex.cmd' --no-daemon"],
  ]) expect(launchedHarness(args), args.join(' ')).toBe('codex');
  for (const args of [
    ['node', '-e', 'run()', 'codex'], ['node', '--require=/path/codex.js', 'index.js'],
    ['python3', 'analyze.py', 'claude'], ['npx', 'another-tool', '--filter', 'codex'],
    ['node', 'run', 'codex'], ['bash', '-c', 'codex'],
  ]) expect(launchedHarness(args), args.join(' ')).toBeUndefined();
});

it('drops display hints on native reports, disconnection and identity changes', () => {
  const terminal = { address: 'host/t2', machine: 'host', created_ms: 42, raw: { pid: 18 }, state: 'live' };
  const world = { connected: true, coreId: 'local', machines: [{ name: 'host', connected: true, raw: { id: 'peer' } }],
    terminals: [terminal], docs: [{ machine: 'host' }] };
  const hint = { address: terminal.address, coreId: 'local', peerId: 'peer', pid: 18, createdMs: 42,
    harness: 'codex', state: 'working' };
  expect(observedActivity(world, [[hint], [{ ...hint, state: 'idle' }]]).get(terminal.address)).toEqual(hint);
  expect(observedActivity(world, []).size).toBe(0);
  for (const patch of [{ pid: 19 }, { createdMs: 43 }, { peerId: 'replacement' }, { coreId: 'new' }, { state: 'done' }]) {
    expect(observedActivity(world, [[{ ...hint, ...patch }]]).size).toBe(0);
  }
  for (const patch of [{ connected: false }, { machines: [] }, { docs: [{ machine: 'host', error: 'offline' }] },
    { terminals: [{ ...terminal, status: { state: 'idle' } }] }, { terminals: [{ ...terminal, state: 'finished' }] }]) {
    expect(observedActivity({ ...world, ...patch }, [[hint]]).size).toBe(0);
  }
  const withLeader = { ...world, terminals: [{ ...terminal, raw: { pid: 18, foreground: { pid: 21 } } }] };
  const observations = [[{ ...hint, foregroundPid: 21 }]];
  expect(observedActivity(withLeader, observations).size).toBe(1);
  expect(observedActivity(world, observations).size).toBe(0);
  withLeader.terminals[0]!.raw.foreground.pid = 18;
  expect(observedActivity(withLeader, observations).size).toBe(0);
  expect(terminal).not.toHaveProperty('status');
});

it('scopes agent IDs to the active machine and recomputes context without replacing the view', () => {
  const local = { machine: null, spaceKey: 's', tabKey: 's/t', pane_id: 'p', status: 'working' };
  const peer = { ...local, machine: 'remote', spaceKey: 'remote/s', tabKey: 'remote/s/t' };
  const view = compileAgentView({ source: ' qa ', label: 'Review\n', filter: { op: 'all', filters: [
    { op: 'in', field: 'status', values: ['working', 'done'] },
    { op: 'not', filter: { op: 'exists', field: 'state_change_seq' } },
    { op: 'any', filters: [
      { op: 'eq', field: 'workspace_id', value: { context: 'current_workspace_id' } },
      { op: 'eq', field: 'tab_id', value: { context: 'current_tab_id' } },
    ] },
    { op: 'eq', field: 'pane_id', value: 'p' },
  ] } });
  expect(view).toMatchObject({ source: 'qa', label: 'Review' });
  for (const row of [local, peer]) {
    expect(view.apply([local, peer], { machine: row.machine, spaceEntry: { key: row.spaceKey } })).toEqual([row]);
    expect(view.apply([local, peer], { machine: row.machine, tabEntry: { tabKey: row.tabKey } })).toEqual([row]);
  }
  expect(view.apply([local, peer], { machine: null, spaceEntry: { key: peer.spaceKey } })).toEqual([]);
});

it('uses local token overrides per key without changing native agent and state filters', () => {
  const terminal = {
    status: { tokens: { team: 'base', mode: 'review' } },
    presentation: { displayAgent: 'Reviewer', stateLabels: { working: 'Testing' }, tokens: { team: 'local' } },
  };
  const row = { agent: 'codex', status: 'working', terminal };
  const match = (team: string) => compileAgentView({ source: 'test', filter: { op: 'all', filters: [
    { op: 'eq', field: 'status', value: 'working' }, { op: 'eq', field: 'agent', value: 'codex' },
    { op: 'eq', field: { token: 'team' }, value: team }, { op: 'eq', field: { token: 'mode' }, value: 'review' },
  ] } }).apply([row], {});
  expect(match('local')).toEqual([row]);
  expect(match('base')).toEqual([]);
  expect(terminal.status.tokens.team).toBe('base');
});

it('sorts families stably, puts absent tokens last in either direction and leaves the source unchanged', () => {
  const rows = ['a', undefined, 'b', 'a'].map((team, i) => ({
    terminal: { status: { tokens: { team } } }, attention: i === 3 ? 2 : 1, i,
  }));
  for (const order of ['asc', 'desc']) {
    const view = compileAgentView({ source: 'qa', sort: [{ field: { token: 'team' }, order }, { field: 'attention', order: 'desc' }] });
    expect(view.apply(rows, {}).map((row: { i: number }) => row.i)).toEqual(order === 'asc' ? [3, 0, 2, 1] : [2, 3, 0, 1]);
  }
  expect(compileAgentView({ source: 'qa', sort: [{ field: 'attention' }] }).apply(rows, {})).toEqual([rows[0], rows[1], rows[2], rows[3]]);
  expect(rows.map(row => row.i)).toEqual([0, 1, 2, 3]);
});

it('rejects oversized, untyped or malformed agent views even in short-circuited branches', () => {
  const valid = { op: 'eq', field: 'seen', value: false };
  const nested = Array.from({ length: 8 }).reduce<object>(filter => ({ op: 'not', filter }), valid);
  for (const invalid of [
    { label: ' '.repeat(4) }, { source: 'bad/source' }, { sort: [{ field: 'pane_id' }] },
    { sort: Array(9).fill({ field: 'attention' }) }, { filter: nested },
    { filter: { op: 'all', filters: Array(64).fill(valid) } },
    { filter: { op: 'in', field: 'status', values: Array(33).fill('idle') } },
    { filter: { op: 'any', filters: [valid, { ...valid, value: 'false' }] } },
    { filter: { ...valid, field: 'workspace_id', value: { context: 'current_tab_id' } } },
    { filter: { ...valid, field: { token: 'bad.key' }, value: 'abc' } },
  ]) expect(() => compileAgentView({ source: 'qa', ...invalid })).toThrow();
});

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
