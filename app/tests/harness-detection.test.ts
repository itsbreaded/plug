import { expect, it } from 'vitest';
import { compileManifests } from '../packages/default-bundle/mods/harness-support/detection.mjs';
import { executable } from '../packages/default-bundle/mods/harness-support/screen-agents.mjs';
import data from '../packages/default-bundle/mods/harness-support/detection.json';

const engine = compileManifests(data.agents);

it('compiles every bundled rule and recognizes exact command names and aliases', () => {
  expect(engine.manifests).toHaveLength(22);
  expect(engine.manifests.reduce((n: number, item: { rules: number }) => n + item.rules, 0)).toBe(144);
  for (const agent of data.agents) {
    for (const name of [agent.id, ...agent.aliases ?? []]) {
      expect(engine.detect(name, { screen: '' })).toMatchObject({ harness: agent.id, manifestVersion: agent.version });
    }
  }
  expect(executable({ argv: ['C:\\bin\\Codex.EXE'] })).toBe('codex');
  const shell = executable({ argv: ['/usr/bin/bash', '-c', 'codex'] });
  expect(engine.detect(shell, { screen: 'Working (3s)', title: 'Action Required' })).toBeNull();
});

it('uses only current Codex evidence and respects priority and transcript suppression', () => {
  const codex = (screen: string, title = '') => engine.detect('codex', { screen, title });
  expect(codex('Working (4s)', 'Action Required')).toMatchObject({ state: 'blocked', matchedRule: 'osc_title_blocked' });
  expect(codex('Working (4s)\n\u203a Ask')).toMatchObject({ state: 'working' });
  expect(codex('Working (4s)\n\u2022 Finished\n\u203a Ask')).toMatchObject({ state: 'idle' });
  expect(codex('Allow command?\n\u203a New prompt')).toMatchObject({ state: 'idle', fallbackReason: 'default_known_agent_idle_fallback' });
  expect(codex('\u203a New prompt\nALLOW COMMAND?')).toMatchObject({ state: 'blocked' });
  expect(codex('\u2191/\u2193 to scroll pgup/pgdn to home/end to jump q to quit esc to edit prev'))
    .toMatchObject({ skipStateUpdate: true });
});

it('matches nested rules, line patterns and Rust Unicode escapes', () => {
  expect(engine.detect('herdr:pi', { screen: 'intro\n\u280b Working\nnext' })).toMatchObject({ matchedRule: 'working_literal' });
  expect(engine.detect('claude-code', { screen: 'Ready', title: '\u280b Running' })).toMatchObject({ state: 'working' });
  expect(engine.detect('codex', { screen: 'Folder access\nTrust this folder?\nCodex can read, edit, and run files here\nTrust and continue' }))
    .toMatchObject({ matchedRule: 'trust_directory' });
  expect(() => compileManifests([{ id: 'bad', rules: [{ region: 'unrecognized' }] }])).toThrow();
});
