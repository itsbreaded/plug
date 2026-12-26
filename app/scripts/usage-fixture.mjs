import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function seedUsage(run) {
  run.env.CODEX_HOME = join(run.runDir, 'codex');
  run.env.CLAUDE_CONFIG_DIR = join(run.runDir, 'claude');
  const now = new Date();
  const reset = now.getTime() + 3600000;
  const folder = join(run.env.CODEX_HOME, 'sessions', String(now.getFullYear()),
    String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0'));
  mkdirSync(folder, { recursive:true });
  mkdirSync(run.env.CLAUDE_CONFIG_DIR);
  const claude = join(run.env.CLAUDE_CONFIG_DIR, '.claude.json');
  writeFileSync(claude, JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: now.getTime(), utilization: {
    five_hour: { utilization: 23, resets_at: new Date(reset).toISOString() }, seven_day: { utilization: 82 },
  } } }));
  writeFileSync(join(folder, 'rollout-example.jsonl'), JSON.stringify({
    type:'event_msg', timestamp:now, payload:{ type:'token_count', rate_limits:{
      limit_id:'codex', primary:{ used_percent:46, window_minutes:10080, resets_at:reset / 1000 },
    } },
  }));
  return claude;
}
