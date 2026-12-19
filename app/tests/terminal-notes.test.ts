import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TerminalInfo } from '@plug/sdk';
import { loadProgramNames } from '../src/main/terminal-notes';
import { WorldService } from '../src/main/world-service';

const programNames = loadProgramNames(join(import.meta.dirname, '../packages/default-bundle/mods/harness-support/names.json'));

function fixture() {
  const world = new WorldService({
    pipePath: 'unused',
    programNames,
    clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }),
  });
  const notes: Array<{ category: string; title: string; body?: string; terminalCreatedMs?: number; terminalAddress?: string; address?: string }> = [];
  world.on('terminal-note', note => notes.push(note));
  const tracker = world as unknown as { hasSnapshot: boolean; trackActivity(items: TerminalInfo[]): void };
  function update(changes: Partial<TerminalInfo>) {
    const snapshot = world.getSnapshot();
    snapshot.connected = true;
    snapshot.coreId = 'local';
    snapshot.terminals = [{
      address: 'remote/t17x', machine: 'remote', id: 't17x', name: 'My nickname', title: 'Terminal t17x',
      state: 'live', labels: {}, created_ms: 1, ...changes,
    }];
    tracker.trackActivity(snapshot.terminals);
    tracker.hasSnapshot = true;
  }
  return { world, notes, update };
}

describe('agent notifications', () => {
  it('identifies the harness and keeps routing separate from visible text', () => {
    const { notes, update } = fixture();
    update({ status: { app: 'herdr:codex', state: 'working' } });
    update({ status: { state: 'done', label: 'Terminal t17x' } });
    update({ status: { state: 'done' } });
    update({ status: { state: 'blocked', app: 'claude-code' } });
    update({ status: { state: 'error', app: 'oh-my-pi' } });
    update({ state: 'finished', reason: 't17x closed' });
    expect(notes.map(note => note.title)).toEqual([
      'Codex finished', 'Claude Code needs attention', 'OMP reported an error', 'OMP exited',
    ]);
    expect(notes.map(note => note.category)).toEqual(['done', 'blocked', 'error', 'exit']);
    for (const note of notes) {
      expect(note.body).toBeUndefined();
      expect(note.terminalCreatedMs).toBe(1);
      expect(note.terminalAddress ?? note.address).toBe('remote/t17x');
    }
  });

  it('alerts once per observed blocker, including native takeover and rearming', () => {
    const { world, notes, update } = fixture();
    const terminal = { machine: null, address: 't1', raw: { pid: 23, foreground: { pid: 42 } } };
    const row = { coreId: 'local', peerId: null, address: 't1', createdMs: 1, pid: 23,
      foregroundPid: 42, harness: 'codex', state: 'blocked' } as const;
    update(terminal);
    world.observeActivity(row, true);
    expect(notes).toHaveLength(0);
    world.observeActivity({ ...row, state: 'working' }, false);
    for (const stale of [{ coreId: 'other' }, { createdMs: 2 }, { foregroundPid: 41 }, { pid: 24 }, { peerId: 'old' }]) {
      world.observeActivity({ ...row, ...stale }, true);
    }
    expect(notes).toHaveLength(0);
    world.observeActivity(row, true);
    update(terminal);
    world.observeActivity(row, true);
    update({ ...terminal, status: { app: 'herdr:codex', state: 'blocked' } });
    expect(notes.map(n => n.title)).toEqual(['Codex needs attention']);
    update({ ...terminal, status: { app: 'codex', state: 'working' } });
    world.observeActivity(row, true);
    expect(notes).toHaveLength(1);
    update({ ...terminal, status: { app: 'codex', state: 'blocked' } });
    expect(notes).toHaveLength(2);
  });

  it('keeps a silent observation from swallowing a real report', () => {
    const { world, notes, update } = fixture();
    const terminal = { machine: null, address: 't1', raw: { pid: 23 } };
    const row = { coreId: 'local', peerId: null, address: 't1', createdMs: 1, pid: 23,
      foregroundPid: null, harness: 'codex' };
    update(terminal);
    world.observeActivity({ ...row, state: 'working' }, false);
    world.observeActivity({ ...row, state: 'blocked' }, false);
    expect(notes).toHaveLength(0);
    update({ ...terminal, status: { app: 'codex', state: 'blocked' } });
    expect(notes).toHaveLength(1);
  });

  it('uses known commands and avoids leaking unknown names or stale identity', () => {
    const { notes, update } = fixture();
    update({});
    update({ status: { state: 'blocked', app: 't17x' } });
    update({ status: { state: 'done' }, argv: ['C:\\Tools\\pi.cmd'] });
    update({ state: 'finished', created_ms: 2 });
    expect(notes.map(note => note.title)).toEqual(['Agent needs attention', 'Pi finished', 'Terminal exited']);
  });
});
