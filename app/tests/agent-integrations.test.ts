import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { integrationReports } from '../packages/default-bundle/mods/harness-support/main.js';

describe('Agent integrations', () => {
  it('counts each native program alias under exactly one integration target', () => {
    const file = new URL('../packages/default-bundle/mods/harness-support/detection.json', import.meta.url);
    const { agents } = JSON.parse(readFileSync(file, 'utf8'));
    const cases = [...agents, { id: 'omp', aliases: ['oh-my-pi'] },
      { id: 'codex', aliases: ['herdr:Codex-CLI', 'openai-codex'] }];
    for (const { id, aliases = [] } of cases) {
      const names = [id, ...aliases];
      const world = { connected: true, machines: [], terminals: names.map(app => ({
        machine: null, state: 'live', status: { app },
      })) };
      const active = integrationReports(null, 'win32', world).filter((row: { liveReports: number }) => row.liveReports);
      expect(active, id).toMatchObject([{ harness: id === 'agy' ? 'antigravity-cli' : id, liveReports: names.length }]);
    }
  });

  it('separates machine reports, recovery evidence', () => {
    const world = {
      connected: true, machines: [{ name: 'peer', connected: true }],
      terminals: [
        { machine: null, state: 'live', status: { app: 'herdr:Codex' } },
        { machine: null, state: 'finished', status: { app: 'codex' } },
        { machine: null, state: 'live', status: { app: 'claude-code' } },
        { machine: 'peer', state: 'live', status: { app: 'pi' } },
      ],
    };
    const local = integrationReports(null, 'win32', world);
    expect(local.find(row => row.harness === 'codex')).toMatchObject({ liveReports: 1, recoveryTest: { outcome: 'shell_only' } });
    expect(local.find(row => row.harness === 'claude')?.liveReports).toBe(1);
    const peer = integrationReports('peer', 'win32', world);
    expect(peer.find(row => row.harness === 'pi')).toMatchObject({ liveReports: 1, recoveryTest: null });
    expect(peer.find(row => row.harness === 'codex')?.liveReports).toBe(0);
    world.connected = false;
    expect(integrationReports(null, 'win32', world)[0]?.liveReports).toBeNull();
  });
});

it('ships an interactive child workflow with parent routing and output verification', () => {
  const guide = readFileSync(new URL('../skills/plug/SKILL.md', import.meta.url), 'utf8');
  for (const step of ['hc templates', 'HC_TERMINAL_ID', 'hc run --bg', 'codex --no-daemon',
    'hc send $parent', 'hc wait review', 'hc read --lines', 'hc kill review']) expect(guide).toContain(step);
});
