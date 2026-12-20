import { expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { actions, update } from '../packages/default-bundle/mods/session-restoration/integrations.mjs';
import plugin, { checkPane, observe, recoveryStatus } from '../packages/default-bundle/mods/session-restoration/main.js';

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

it('uses each connected core version and separates a stale layout from a disconnect', () => {
  const { world, peer, terminal, row } = fixture();
  Object.assign(world, { coreVersion: 'local-version' });
  Object.assign(peer, { version: 'peer-version' });
  const local = { ...world, docs: [{ ...world.docs[0], machine: null }],
    terminals: [{ ...terminal, machine: null, address: 't1' }] };
  expect(recoveryStatus(local)[0]).toMatchObject({ connected: true, coreVersion: 'local-version' });
  expect(row()).toMatchObject({ connected: true, coreVersion: 'peer-version', status: 'kept' });
  Object.assign(world.docs[0], { error: 'stale' });
  expect(row()).toMatchObject({ connected: true, coreVersion: 'peer-version', status: 'unknown',
    harness: null, reason: expect.stringContaining('layout') });
  peer.connected = false;
  expect(row()).toMatchObject({ connected: false, coreVersion: null, reason: expect.stringContaining('Reconnect') });
  local.connected = false;
  expect(recoveryStatus(local)[0]).toMatchObject({ connected: false, coreVersion: null });
});

it('offers changes only to reviewed configurations and allows removal after opt-out', async () => {
  const unit = { id:'codex', target:'hooks.json', revision:'reviewed', state:'missing' };
  expect(actions(unit, true)).toEqual(['Install']);
  expect(actions(unit, false)).toEqual([]);
  for (const state of ['unreadable','conflict']) expect(actions({ ...unit, state }, true)).toEqual([]);
  expect(actions({ ...unit, state:'partial' }, true)).toEqual(['Repair','Remove']);
  expect(actions({ ...unit, state:'installed' }, false)).toEqual(['Remove']);
  expect(actions({ ...unit, state:'partial', removeOnly:true }, true)).toEqual(['Remove']);
  expect(actions({ ...unit, removeOnly:true }, true)).toEqual([]);
  const run = vi.fn(async () => ({ code:1 }));
  const ctx = { signal:new AbortController().signal, getSetting:()=>true, host:{run} };
  await expect(update(ctx, { unit, action:'Install' })).rejects.toThrow(/Refresh/);
  expect(run).toHaveBeenCalledWith('@plug/cli', ['recovery','install','codex','reviewed'], undefined, 60000);
});

const load = createRequire(import.meta.url);
const { resumeArgs } = load('../packages/default-bundle/mods/session-restoration/cli.cjs');
const { agentEdit, shellEdit } = load('../packages/default-bundle/mods/session-restoration/integrations.cjs');

it('limits resume to known agents, validated profiles and exact session IDs', () => {
  const session = 'session-1234';
  expect(resumeArgs({id:'hermes:work', session})).toEqual(['hermes','-p','work','--resume',session]);
  expect(resumeArgs({id:'hermes:default', session})).toEqual(['hermes','--resume',session]);
  for (const id of ['pi','omp','other','hermes:--help','hermes:bad path']) {
    expect(resumeArgs({id,session})).toBeUndefined();
  }
  for (const invalid of ['--help', 'bad;command', '../path', null]) {
    expect(resumeArgs({id:'codex',session:invalid})).toBeUndefined();
  }
});

it('preserves unrelated hook groups, ignores old paths on repair and refuses malformed settings', () => {
  const other = {command:'keep',type:'command'};
  const old = {command:'"C:/old/bin/plug.exe" recovery capture claude',type:'command'};
  const data = {hooks:{SessionStart:[{hooks:[old,other]}]},theme:'dark'};
  const edit = agentEdit('claude',data);
  expect(edit.state).toBe('partial');
  expect(edit.remove).toEqual({hooks:{SessionStart:[{hooks:[other]}]},theme:'dark'});
  expect(edit.add.hooks.SessionStart).toHaveLength(2);
  expect(edit.add.hooks.SessionEnd).toHaveLength(1);
  expect(agentEdit('hermes:work',{on_session_start:[other]}).add.on_session_start).toHaveLength(2);
  expect(()=>agentEdit('codex',{hooks:{SessionStart:{}}})).toThrow();
  const profile = shellEdit('echo existing\r\n').add;
  expect(shellEdit(profile).state).toBe('installed');
  expect(shellEdit(profile).remove.trim()).toBe('echo existing');
  expect(()=>shellEdit(profile + profile)).toThrow();
});

function fixture() {
  const peer = { name: 'peer', connected: true, raw: { id: 'first' } };
  const pane = { type: 'block', id: 'p', content: { terminal: 't1' } };
  const terminal = {
    address: 'peer/t1', machine: 'peer', id: 't1', state: 'live', created_ms: 123, raw: { pid: 10, keep: true, foreground: null as null | { pid: number; name: string; argv?: string[] } },
    argv: ['C:\\Windows\\PowerShell.exe', 'private-argument'], status: { app: 'private-name' } as { app: string } | null,
  };
  const world = { connected: true, coreId: 'local', machines: [peer], terminals: [terminal],
    docs: [{ machine: 'peer', spaces: [{ id: 's', tabs: [{ id: 'tab', root: pane }] }] }] };
  const history = new Map();
  const update = () => observe(world, history);
  const row = () => recoveryStatus(world, 'peer', history)[0];
  return { peer, terminal, world, history, update, row };
}

it.each([
  ['codex', 'herdr:openai-codex'], ['claude', 'Claude Code'], ['pi', 'Pi'],
  ['hermes', 'hermes-agent'], ['omp', 'oh-my-pi'], ['other', 'private-name'],
])('allows independent recovery opt-out for %s', async (key, app) => {
  const { world, terminal, history, update } = fixture();
  terminal.status = { app };
  update();
  const disabled = new Set([key]);
  expect(recoveryStatus(world, 'peer', history, disabled)[0]).toMatchObject({ status: 'kept', harness: null });
  const onWorld = vi.fn();
  const set = vi.fn(async (_value: unknown) => {});
  let enabled = true;
  const ctx = { signal: new AbortController().signal,
    getSetting: (name: string) => enabled || name !== key,
    storage: { get: async () => undefined, set },
    api: { bridge: { onWorld }, getState: () => ({ world }), listSpaces: vi.fn(() => []) } };
  await plugin.start(ctx);
  const saved = set.mock.calls[0][0];
  terminal.status = null;
  terminal.raw.pid++;
  const snapshot = recoveryStatus(world, 'peer', history)[0];
  expect(snapshot.binding).toBeTruthy();
  enabled = false;
  checkPane(ctx, snapshot, vi.fn());
  expect(ctx.api.listSpaces).not.toHaveBeenCalled();
  expect(recoveryStatus(world, 'peer', history, disabled)[0]).toMatchObject({ binding: null, manualCommand: null });
  world.connected = false;
  onWorld.mock.calls[0][0](world);
  expect(set).toHaveBeenLastCalledWith({ version: 1, entries: [] });
  set.mockClear();
  await plugin.start({ ...ctx, storage: { get: async () => saved, set } });
  expect(set).toHaveBeenCalledWith({ version: 1, entries: [] });
  world.connected = true;
  terminal.status = { app };
  expect(observe(world, history, disabled)).toBe(true);
  expect(history.size).toBe(0);
  terminal.status = { app: key === 'claude' ? 'codex' : 'claude' };
  expect(observe(world, history, disabled)).toBe(true);
  expect(history.size).toBe(1);
  terminal.status = { app };
  observe(world, history, disabled);
  expect(history.size).toBe(0);
  update();
  expect(history.size).toBe(1);
});

it('distinguishes a shell fallback from an intentional exit and clears on a fresh report', () => {
  const { terminal, peer, world, update, row, history } = fixture();
  expect(update()).toBe(true);
  expect(update()).toBe(false);
  peer.connected = false;
  expect(update()).toBe(false);
  expect(row().status).toBe('unknown');
  peer.connected = true;
  terminal.raw.pid = 12;
  terminal.status = null;
  update();
  expect(row().status).toBe('shell');
  terminal.argv[0] = 'other.exe';
  expect(row().status).toBe('kept');
  terminal.argv[0] = '/bin/bash';
  peer.raw.id = 'replacement';
  expect(row().status).toBe('kept');
  peer.raw.id = 'first';
  world.coreId = 'replacement';
  expect(row().status).toBe('kept');
  world.coreId = 'local';
  terminal.created_ms++;
  expect(row().status).toBe('kept');
  terminal.created_ms--;
  expect(row().status).toBe('shell');
  terminal.status = { app: 'new' };
  update();
  expect(row().status).toBe('kept');
  terminal.status = null;
  update();
  expect(history.size).toBe(0);
  terminal.raw.pid = 13;
  expect(row().status).toBe('kept');
});

it('submits an exit before retirement even while the previous save is awaiting acknowledgement', async () => {
  const { world, terminal } = fixture();
  const initial = Promise.withResolvers<void>();
  const storage = { get: async () => undefined, set: vi.fn(async (_data: unknown) => initial.promise) };
  const controller = new AbortController();
  const onWorld = vi.fn();
  const stop = await plugin.start({ signal: controller.signal, storage,
    api: { bridge: { onWorld }, getState: () => ({ world }) } });
  const update = onWorld.mock.calls[0][0];
  expect(storage.set.mock.calls[0][0]).toEqual({ version: 1, entries: [['["local","first","t1",123]', 10]] });
  update(world);
  terminal.raw.pid++;
  update(world);
  terminal.state = 'finished';
  update(world);
  controller.abort();
  const retired = stop();
  initial.resolve();
  await retired;
  expect(storage.set.mock.calls.map(([value]) => value)).toEqual([
    { version: 1, entries: [['["local","first","t1",123]', 10]] },
    { version: 1, entries: [['["local","first","t1",123]', 11]] },
    { version: 1, entries: [] },
  ]);
  terminal.state = 'live';
  update(world);
  expect(storage.set).toHaveBeenCalledTimes(3);
});

it.each([
  ['read error', async () => { throw new Error('read failed'); }],
  ['future version', async () => ({ version: 2, entries: [] })],
  ['invalid row', async () => ({ version: 1, entries: [['["local","first","t1",123]', 10], ['invalid', 3]] })],
  ['unknown marker', async () => ({ version: 1, entries: [['["local","first","t1",123]', 10, 'unknown']] })],
  ['malformed identity', async () => ({ version: 1, entries: [['[1,2,3,4]', 10]] })],
] as const)(
  'tracks locally without rewriting unusable recovery data (%s)', async (_reason, get) => {
    const { world, terminal } = fixture();
    terminal.status = { app: 'Codex' };
    const onWorld = vi.fn();
    const storage = { get, set: vi.fn() };
    const focusPane = vi.fn();
    const ctx = { signal: new AbortController().signal, storage,
      api: { bridge: { onWorld }, getState: () => ({ world }), focusPane,
        listSpaces: () => [{ machine: 'peer', space: { id: 's' }, key: 'key' }] } };
    await plugin.start(ctx);
    expect(onWorld).toHaveBeenCalledOnce();
    terminal.raw.pid++;
    terminal.status = null;
    terminal.raw.foreground = { pid: terminal.raw.pid, name: 'pwsh', argv: ['pwsh'] };
    onWorld.mock.calls[0][0](world);
    const history = new Map([['["local","first","t1",123]', { pid: 10, agent: 'codex' }]]);
    checkPane(ctx, recoveryStatus(world, 'peer', history)[0], vi.fn());
    expect(focusPane).toHaveBeenCalledWith('key', 'tab', 'p');
    expect(storage.set).not.toHaveBeenCalled();
  },
);

it('recognizes native harness aliases for picker hints without accepting partial matches', () => {
  for (const [app, command] of [
    ['herdr:Codex-CLI', 'codex --no-daemon resume'], ['OpenAI_Codex', 'codex --no-daemon resume'],
    ['claude-code', 'claude --resume'], ['herdr:Claude', 'claude --resume'],
    ['not-codex', null], ['codex-helper', null], ['claude-helper', null],
  ] as const) {
    const { terminal, update, row } = fixture();
    terminal.status = { app };
    update();
    terminal.status = null;
    terminal.raw.pid++;
    terminal.raw.foreground = { pid: terminal.raw.pid, name: 'pwsh', argv: ['pwsh'] };
    expect(row().manualCommand, app).toBe(command);
  }
});

it('shows the Codex picker hint only for the last observed harness in that shell', () => {
  const { terminal, update, row } = fixture();
  terminal.status = { app: 'herdr:Codex' };
  update();
  terminal.raw.pid++;
  terminal.status = null;
  expect(row().manualCommand).toBeNull();
  terminal.raw.foreground = { pid: terminal.raw.pid, name: 'PowerShell.exe', argv: ['PowerShell.exe'] };
  expect(row().manualCommand).toBe('codex --no-daemon resume');
  terminal.raw.foreground = { pid: terminal.raw.pid + 1, name: 'node.exe' };
  expect(row()).toMatchObject({ status: 'busy', binding: null });
  expect(row().manualCommand).toBeNull();
  terminal.raw.foreground = { pid: terminal.raw.pid, name: 'pwsh.exe', argv: ['pwsh', '-Command', 'other'] };
  expect(row().manualCommand).toBeNull();
  terminal.raw.foreground = { pid: terminal.raw.pid, name: 'PowerShell.exe', argv: ['PowerShell.exe'] };
  expect(row().manualCommand).toBe('codex --no-daemon resume');
  terminal.status = { app: 'codex' };
  update();
  terminal.status = { app: 'other' };
  expect(update()).toBe(true);
  terminal.status = null;
  terminal.raw.pid++;
  expect(row().manualCommand).toBeNull();
});

it('rechecks the shell and placement before leaving settings, including legacy records', async () => {
  const { world, terminal, peer, row, update } = fixture();
  update();
  terminal.status = null;
  terminal.raw.pid++;
  const snapshot = row();
  const dismiss = vi.fn();
  const focusPane = vi.fn();
  const ctx = { signal: new AbortController().signal,
    storage: { get: async () => ({ version: 1, entries: [['["local","first","t1",123]', 10]] }) },
    api: { bridge: { onWorld: vi.fn() }, getState: () => ({ world }), focusPane,
      listSpaces: () => [{ machine: 'peer', space: { id: 's' }, key: 'key' }] } };
  await plugin.start(ctx);
  peer.raw.id = 'different';
  checkPane(ctx, snapshot, dismiss);
  peer.raw.id = 'first';
  terminal.raw.pid++;
  checkPane(ctx, snapshot, dismiss);
  terminal.raw.pid--;
  checkPane(ctx, { ...snapshot, tabId: 'moved' }, dismiss);
  terminal.raw.foreground = { pid: terminal.raw.pid + 1, name: 'other.exe' };
  checkPane(ctx, snapshot, dismiss);
  terminal.raw.foreground = null;
  expect(dismiss).not.toHaveBeenCalled();
  expect(focusPane).not.toHaveBeenCalled();
  checkPane(ctx, snapshot, dismiss);
  expect(dismiss).toHaveBeenCalledOnce();
  expect(focusPane).toHaveBeenCalledWith('key', 'tab', 'p');
});

it('retains evidence through incomplete process and machine snapshots', () => {
  const { world, terminal, update, history, row } = fixture();
  update();
  terminal.status = null;
  terminal.raw.pid = 0;
  expect(update()).toBe(false);
  expect(history.size).toBe(1);
  terminal.raw.pid = 12;
  expect(row().status).toBe('shell');
  world.terminals = [];
  Object.assign(world.docs[0], { error: 'temporarily unavailable' });
  expect(update()).toBe(false);
  expect(history.size).toBe(1);
  Object.assign(world.docs[0], { error: undefined });
  expect(update()).toBe(true);
  expect(history.size).toBe(0);
});

it('retains a missing creation timestamp but honors explicit exit and keep changes during a document error', () => {
  const { world, terminal, update, history } = fixture();
  update();
  const created = terminal.created_ms;
  Object.assign(terminal, { created_ms: undefined });
  expect(update()).toBe(false);
  expect(history.size).toBe(1);
  terminal.created_ms = created;
  Object.assign(world.docs[0], { error: 'unavailable' });
  terminal.raw.keep = false;
  expect(update()).toBe(true);
  expect(history.size).toBe(0);
  terminal.raw.keep = true;
  update();
  terminal.state = 'finished';
  expect(update()).toBe(true);
  expect(history.size).toBe(0);
});

it('bounds observations without rewriting unchanged oversized snapshots', () => {
  const { world, terminal, history, update } = fixture();
  world.terminals = Array.from({ length: 600 }, (_, i) => ({ ...terminal, id: String(i) }));
  expect(update()).toBe(true);
  expect(history.size).toBe(512);
  expect(update()).toBe(false);
});
