const minute = 60_000;

export function ticketKey(labels, prefixes) {
  for (const label of labels) {
    const key = label?.match(/\b([A-Z][A-Z0-9_]*-\d+)\b/i)?.[1].toUpperCase();
    if (key && (!prefixes.length || prefixes.some(prefix => key.startsWith(prefix)))) return key;
  }
}

export function siteUrl(value) {
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Expected an HTTPS site address');
  return url.origin;
}

export async function request(ctx, { site, email }, path, suppliedToken) {
  const token = suppliedToken || await ctx.secrets.get(site + '/' + email);
  if (!token) throw new Error('Missing token');
  const bytes = new TextEncoder().encode(email + ':' + token);
  return ctx.host.request({
    url: siteUrl(site) + '/rest/api/3/' + path,
    headers: { Accept: 'application/json', Authorization: 'Basic ' + btoa(String.fromCharCode(...bytes)) },
  });
}

async function branch(ctx, { space, machine }) {
  if (space.branch) return space.branch;
  if (!space.folder) return;
  const argv = ['git', '-C', space.folder, 'branch', '--show-current'];
  try {
    const result = machine
      ? await ctx.api.action('machine.exec', { machine, argv })
      : await ctx.host.run(argv[0], argv.slice(1));
    if (result.code === 0) return result.stdout.trim();
  } catch { /* A missing repository or disconnected machine still allows Tab matching. */ }
}

async function lookup(ctx, config, key) {
  const link = config.site + '/browse/' + key;
  try {
    const response = await request(ctx, config, 'issue/' + key + '?fields=status,summary');
    if (response.status === 401 || response.status === 403) return { label: 'Check access', link };
    if (response.status !== 200) return { label: 'Unavailable', link };
    const { status, summary } = JSON.parse(response.body).fields;
    const category = status.statusCategory?.key;
    return {
      label: status.name || 'Unknown', summary, link,
      tone: category === 'done' ? 'done' : category === 'indeterminate' ? 'working' : 'accent',
    };
  } catch { return { label: 'Unavailable', link }; }
}

// Bound concurrent Git processes and Jira requests even when restoring many Spaces.
async function each(items, fn) {
  const pending = items.values();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (const item of pending) await fn(item);
  }));
}

export function statuses(ctx, config, publish) {
  const prefixes = config.prefixes.toUpperCase().split(/[\s,]+/).filter(Boolean);
  const branches = new Map();
  const tickets = new Map();
  let stopped = false, busy = false, queued = false, timer;
  let lastSignature;

  async function sync() {
    if (stopped) return;
    if (busy) { queued = true; return; }
    busy = true;
    try {
      const entries = ctx.api.listSpaces();
      const signature = JSON.stringify(entries.map(({ key, space }) =>
        [key, space.name, space.folder, space.branch, space.tabs.map(tab => tab.name)]));
      const now = Date.now();
      if (signature === lastSignature && [...branches.values(), ...tickets.values()].every(v => v.until > now)) return;
      lastSignature = signature;
      const keys = new Map(), folders = new Set();
      await each(entries, async entry => {
        if (stopped) return;
        const { space, machine } = entry;
        let key = ticketKey([space.name], prefixes);
        if (!key) {
          const folder = JSON.stringify([machine, space.folder, space.branch]);
          folders.add(folder);
          if (!branches.has(folder) || branches.get(folder).until <= now)
            branches.set(folder, { value: branch(ctx, entry), until: now + minute });
          key = ticketKey([await branches.get(folder).value, ...space.tabs.map(tab => tab.name)], prefixes);
        }
        if (key) keys.set(entry.key, key);
      });
      for (const folder of branches.keys()) if (!folders.has(folder)) branches.delete(folder);
      const wanted = new Set(keys.values());
      for (const key of tickets.keys()) if (!wanted.has(key)) tickets.delete(key);
      const show = () => {
        if (stopped || queued) return;
        const rows = new Map();
        for (const [id, key] of keys) {
          if (tickets.has(key)) rows.set(id, { key, ...tickets.get(key).value });
        }
        publish(rows);
      };
      show();
      await each(wanted, async key => {
        if (stopped || tickets.get(key)?.until > now) return;
        const value = await lookup(ctx, config, key);
        tickets.set(key, { value, until: now + config.minutes * minute });
      });
      show();
    } finally {
      busy = false;
      if (queued && !stopped) { queued = false; lastSignature = undefined; schedule(); }
    }
  }

  function schedule() {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      sync().catch(() => { lastSignature = undefined; });
    }, 150);
  }
  const unsubscribe = ctx.api.bridge.onWorld(schedule);
  const interval = setInterval(schedule, minute);
  schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(interval);
    unsubscribe();
  };
}
