// Only known rule files under Herdr's public catalog are fetched. No terminal
// state, user overrides or local executable names are sent to the server.
const base = 'https://herdr.dev/agent-detection/';
const interval = 30 * 60 * 1000;
const cacheKey = 'agent-detection';

export async function readCache(storage) {
  const cache = await storage.get(cacheKey);
  if (cache === undefined) return { version: 1, entries: {} };
  if (cache?.version !== 1 || !cache.entries || typeof cache.entries !== 'object' || Array.isArray(cache.entries))
    throw Error('Unrecognized detection cache');
  return cache;
}

export async function updateRules(ctx, validator) {
  const enabled = () => !ctx.signal.aborted && ctx.getSetting('manifestUpdates', true) === true;
  const fetchFile = async path => {
    if (!enabled()) throw Error('Updates disabled');
    const result = await ctx.host.request({ url: base + path, redirect: 'error' });
    if (result.status !== 200 || new TextEncoder().encode(result.body).length > 256 * 1024)
      throw Error('Invalid manifest response');
    return result.body;
  };
  const previous = await readCache(ctx.storage);
  const entries = { ...previous.entries };
  const files = await validator.catalog(await fetchFile('index.toml'));
  if (!files) throw Error('Invalid catalog');
  const failed = [];
  for (const [id, path] of files) {
    if (!enabled()) return;
    try {
      const text = await fetchFile(path);
      if (!await validator.accept(id, text, entries[id])) throw Error('Rejected manifest');
      entries[id] = text;
    } catch {
      failed.push(id);
    }
  }
  if (!enabled()) return;
  const next = { version: 1, checkedAt: Date.now(), entries, failed };
  await ctx.storage.set(next, cacheKey);
  return next;
}

export function scheduleUpdates(ctx, makeValidator, refresh) {
  if (ctx.api.isIsolated()) return;
  let timer;
  const check = async () => {
    let validator;
    try {
      if (ctx.getSetting('manifestUpdates', true) !== true) return;
      validator = await makeValidator();
      const next = await updateRules(ctx, validator);
      if (next && !ctx.signal.aborted) await refresh();
    } catch {
      if (!ctx.signal.aborted) ctx.log('Agent detection update unavailable. Keeping existing rules.');
    } finally {
      validator?.close();
      if (!ctx.signal.aborted) timer = setTimeout(check, interval);
    }
  };
  ctx.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  void check();
}
