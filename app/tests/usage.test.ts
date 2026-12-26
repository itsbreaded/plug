import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { probe } from '../packages/default-bundle/mods/usage/sources.js';
import { prepareRun } from '../scripts/lib-run.mjs';

function fixture() {
  const run = prepareRun({ prefix: 'plug-usage-source' });
  const today = new Date();
  const root = join(run.runDir, 'codex');
  const folder = join(root, 'sessions', String(today.getFullYear()),
    String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0'));
  mkdirSync(folder, { recursive: true });
  const config = join(run.runDir, 'claude');
  return {
    log: join(folder, 'rollout-test.jsonl'),
    config: config + '.json',
    read() {
      return JSON.parse(execFileSync(process.execPath, ['-e', probe], {
        encoding: 'utf8', env: { ...run.env, CODEX_HOME: root, CLAUDE_CONFIG_DIR: config },
      }));
    },
  };
}

it('keeps zero usage, drops expired windows and ignores a different Claude account', () => {
  const test = fixture();
  const at = Date.now();
  const cache = { accountUuid: 'one', fetchedAtMs: at, utilization: {
    five_hour: { utilization: 76, resets_at: new Date(at - 1000) },
    seven_day: { utilization: 0, resets_at: null },
  } };
  writeFileSync(test.config, JSON.stringify({ cachedUsageUtilization: cache }));
  expect(test.read()).toEqual({ claude: { at, windows: [{ minutes: 10080, used: 0, reset: null }] }, codex: null });
  writeFileSync(test.config, JSON.stringify({ cachedUsageUtilization: cache, oauthAccount: { accountUuid: 'two' } }));
  expect(test.read().claude).toBeNull();
});

it('reads the latest Codex quota from a partial log and returns only usage fields', () => {
  const test = fixture();
  const at = Date.now();
  const reset = at + 3600000;
  const event = (used: number, id = 'codex') => JSON.stringify({
    type: 'event_msg', timestamp: new Date(at), payload: { type: 'token_count', rate_limits: {
      limit_id: id, plan_type: 'private',
      primary: { window_minutes: 10080, used_percent: used, resets_at: reset / 1000 },
      secondary: { window_minutes: 300, used_percent: 13, resets_at: reset / 1000 },
    } },
  });
  writeFileSync(test.config, '{');
  writeFileSync(test.log, ['x'.repeat(600000), event(4), event(6), event(88, 'review'), event(90).slice(0, -2)].join('\n'));
  expect(test.read()).toEqual({ claude: null, codex: { at, windows: [
    { minutes: 300, used: 13, reset }, { minutes: 10080, used: 6, reset },
  ] } });
});
