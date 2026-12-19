// An alias identifies a reported process in this Plug profile. It never
// grants authority to send input or resume a conversation.
const registries = new WeakMap();
const valid = name => typeof name === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(name);

function owner(world, terminal) {
  const peer = terminal.machine === null ? null :
    world.machines.find(m => m.name === terminal.machine && m.connected)?.raw?.id;
  if (!world.connected || !world.coreId || (terminal.machine !== null && !peer) ||
      !terminal.id || terminal.state !== 'live' || !terminal.status?.app ||
      !Number.isSafeInteger(terminal.created_ms) || !Number.isSafeInteger(terminal.raw?.pid) ||
      terminal.raw.pid <= 0) return null;
  return JSON.stringify([world.coreId, peer, terminal.id, terminal.created_ms, terminal.raw.pid, terminal.status.app, terminal.machine]);
}

export function agentName(ctx, world, terminal) {
  return registries.get(ctx.api)?.names.get(owner(world, terminal)) ?? null;
}

export async function startNames(ctx) {
  const data = await ctx.storage.get().catch(() => null);
  const names = new Map();
  if (data !== undefined) {
    if (data?.version !== 1 || !Array.isArray(data.names)) return;
    for (const pair of data.names) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !valid(pair[1])) return;
      try {
        const key = JSON.parse(pair[0]);
        if (!Array.isArray(key) || key.length !== 7) return;
      } catch { return; }
      names.set(pair[0], pair[1]);
    }
  }
  let pending = Promise.resolve();
  const save = () => {
    const rows = [...names];
    const write = pending.then(() => ctx.storage.set({ version: 1, names: rows }));
    pending = write.catch(() => {});
    return write;
  };
  const observe = world => {
    if (!names.size || !world.connected || !world.coreId || ctx.signal.aborted) return;
    const live = new Set(world.terminals.map(t => owner(world, t)));
    // A configured, disconnected peer can return. Retire its aliases once
    // the machine disappears or a new peer takes over the same address.
    const offline = new Set(world.machines.filter(m => !m.connected).map(m => m.name));
    let changed = false;
    for (const key of names.keys()) {
      const [core, , , , , , machine] = JSON.parse(key);
      if (core !== world.coreId || (!offline.has(machine) && !live.has(key))) {
        names.delete(key);
        changed = true;
      }
    }
    if (changed) void save();
  };
  registries.set(ctx.api, { names, save });
  ctx.api.bridge.onWorld(observe);
  observe(ctx.api.getState().world);
  return () => pending;
}

export async function renameAgent(ctx, reports) {
  const { name, expectedName } = ctx.args;
  if (name !== '' && !valid(name)) return { error: 'invalid_agent_name' };
  const registry = registries.get(ctx.api);
  if (!registry) return { error: 'unavailable' };
  const world = ctx.api.getState().world;
  const target = reports.find(row => row.machine === ctx.placement.machine &&
    row.paneId === ctx.placement.paneId && row.terminal === ctx.placement.address);
  if (!target?.fresh || target.name !== expectedName) return { error: 'target_gone' };
  const terminal = world.terminals.find(t => t.address === target.terminal);
  const key = terminal && owner(world, terminal);
  if (!key) return { error: 'unavailable' };
  const { names, save } = registry;
  if (name && [...names].some(([other, value]) => other !== key && value === name)) {
    return { error: 'agent_name_taken' };
  }
  if (name) names.set(key, name);
  else names.delete(key);
  try { await save(); }
  catch {
    if ((names.get(key) ?? null) === (name || null)) {
      if (expectedName) names.set(key, expectedName);
      else names.delete(key);
    }
    return { error: 'outcome_unknown' };
  }
  const latest = ctx.api.getState().world;
  const current = latest.terminals.find(t => t.address === target.terminal);
  if (!current || owner(latest, current) !== key) return { error: 'target_gone' };
  return { ...target, name: name || null };
}
