// Runs in one short-lived Node process. Only window sizes, percentages and
// timestamps cross the plugin host boundary, never account data or messages.
export function readLocalUsage() {
  const fs = require('node:fs');
  const { join } = require('node:path');
  const home = require('node:os').homedir();
  const now = Date.now();
  const day = 86400000;

  function snapshot(at, windows) {
    if (!Number.isFinite(at) || at > now + 60000) return null;
    const valid = windows.filter(({ minutes, used, reset }) =>
      Number.isFinite(minutes) && minutes > 0 && Number.isFinite(used) && used >= 0 &&
      (reset == null ? now - at < minutes * 60000 : reset > now && Number.isFinite(new Date(reset).getTime())));
    return valid.length ? { at, windows: valid.sort((a, b) => a.minutes - b.minutes) } : null;
  }

  function claude() {
    const folder = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude');
    const file = join(folder, '.claude.json');
    const config = JSON.parse(fs.readFileSync(fs.existsSync(file) ? file : folder + '.json', 'utf8'));
    const cache = config.cachedUsageUtilization;
    if (!cache || (cache.accountUuid && config.oauthAccount?.accountUuid &&
        cache.accountUuid !== config.oauthAccount.accountUuid)) return null;
    return snapshot(cache.fetchedAtMs, [['five_hour', 300], ['seven_day', 10080]].map(([key, minutes]) => {
      const value = cache.utilization?.[key];
      return { minutes, used: value?.utilization, reset: value?.resets_at ? Date.parse(value.resets_at) : null };
    }));
  }

  function codexTail(file) {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const bytes = Buffer.alloc(Math.min(size, 512 * 1024));
      fs.readSync(fd, bytes, 0, bytes.length, size - bytes.length);
      for (const line of bytes.toString().split('\n').reverse()) {
        if (!line.includes('"rate_limits"') || !line.includes('"token_count"')) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; } // Partial first or last line.
        const limits = event?.payload?.rate_limits;
        if (event?.type !== 'event_msg' || event.payload?.type !== 'token_count' ||
            !limits || (limits.limit_id && limits.limit_id !== 'codex')) continue;
        return snapshot(Date.parse(event.timestamp), [limits.primary, limits.secondary].filter(Boolean).map(w => ({
          minutes: w.window_minutes, used: w.used_percent,
          reset: w.resets_at == null ? null : w.resets_at * 1000,
        })));
      }
    } finally { fs.closeSync(fd); }
  }

  function codex() {
    const root = join(process.env.CODEX_HOME || join(home, '.codex'), 'sessions');
    const files = [];
    // Session folders use the start date. Include yesterday across midnight
    // and look back a week for plans that only report a weekly limit.
    for (let i = 0; i <= 7; i++) {
      const date = new Date(now - i * day);
      const folder = join(root, String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'));
      if (!fs.existsSync(folder)) continue;
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.startsWith('rollout-') || !entry.name.endsWith('.jsonl')) continue;
        const file = join(folder, entry.name);
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat) files.push({ file, modified: stat.mtimeMs });
      }
    }
    let latest = null;
    for (const { file, modified } of files.sort((a, b) => b.modified - a.modified).slice(0, 10)) {
      if (latest && modified < latest.at) break;
      try {
        const data = codexTail(file);
        if (data && (!latest || data.at > latest.at)) latest = data;
      } catch { /* A session may be archived while reading. */ }
    }
    return latest;
  }

  const result = {};
  for (const [id, read] of Object.entries({ claude, codex })) {
    try { result[id] = read(); } catch { result[id] = null; }
  }
  return result;
}

export const probe = 'process.stdout.write(JSON.stringify((' + readLocalUsage.toString() + ')()))';
