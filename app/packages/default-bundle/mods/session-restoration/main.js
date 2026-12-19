import { RecoveryList } from './recovery-list.mjs';

// Only remember where an agent reported. These observations never authorize a
// launch or identify a conversation. The latest core snapshot owns placement.
const histories = new WeakMap();
const maxEntries = 512;

function binding(world, terminal) {
  const peer = terminal.machine === null ? null :
    world.machines.find(m => m.connected && m.name === terminal.machine)?.raw?.id;
  if (!world.connected || !world.coreId || (terminal.machine !== null && !peer) || !terminal.id ||
      !Number.isSafeInteger(terminal.created_ms) || !Number.isSafeInteger(terminal.raw?.pid) ||
      terminal.raw.pid <= 0) return null;
  return JSON.stringify([world.coreId, peer, terminal.id, terminal.created_ms]);
}

export function observe(world, history) {
  if (!world.connected || !world.coreId) return false;
  const current = new Set();
  const additions = [];
  let changed = false;
  for (const terminal of world.terminals) {
    const key = binding(world, terminal);
    if (!key) continue;
    const previous = history.get(key);
    const { keep, pid } = terminal.raw;
    if (terminal.state === 'finished' || keep === false) continue;
    current.add(key);
    if (terminal.state !== 'live' || keep !== true) continue;
    const codex = /^(?:herdr:)?codex$/i.test(terminal.status?.app);
    if (terminal.status?.app && (previous?.pid !== pid || previous.codex !== codex)) {
      if (previous === undefined) additions.push([key, { pid, codex }]);
      else {
        history.set(key, { pid, codex });
        changed = true;
      }
    } else if (previous?.pid === pid && !terminal.status) {
      // The agent exited in the original shell. Forget it even if the shell survives.
      history.delete(key);
      changed = true;
    }
  }
  const connected = new Set([null, ...world.machines.filter(m => m.connected).map(m => m.raw?.id)]);
  for (const key of history.keys()) {
    const [core, peer] = JSON.parse(key);
    if (core === world.coreId && connected.has(peer) && !current.has(key)) {
      history.delete(key);
      changed = true;
    }
  }
  for (const [key, observation] of additions) {
    if (history.size >= maxEntries) {
      const stale = [...history.keys()].find(k => !current.has(k));
      if (!stale) break;
      history.delete(stale);
    }
    history.set(key, observation);
    changed = true;
  }
  return changed;
}

async function start(ctx) {
  const history = new Map();
  const stored = await ctx.storage.get().catch(() => null);
  if (stored !== undefined) {
    if (stored?.version !== 1 || !Array.isArray(stored.entries)) return;
    for (const row of stored.entries.slice(-maxEntries)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !Number.isSafeInteger(row[1])) return;
      try {
        const key = JSON.parse(row[0]);
        if (!Array.isArray(key) || key.length !== 4) return;
      } catch { return; }
      history.set(row[0], { pid: row[1], codex: row[2] === 'codex' });
    }
  }
  histories.set(ctx, history);
  let saving;
  let dirty = false;
  let writable = true;
  const update = world => {
    if (ctx.signal.aborted) return;
    if (observe(world, history)) dirty = true;
    if (!dirty || saving || !writable) return;
    saving = (async () => {
      while (dirty && !ctx.signal.aborted) {
        dirty = false;
        await ctx.storage.set({ version: 1, entries: [...history].map(([key, { pid, codex }]) =>
          codex ? [key, pid, 'codex'] : [key, pid]) });
      }
    })().catch(() => {
      // Keep observations in memory if this profile stops accepting writes.
      writable = false;
    }).finally(() => { saving = undefined; });
  };
  ctx.api.bridge.onWorld(update);
  update(ctx.api.getState().world);
  return () => saving;
}

function shellAfterAgent(world, terminal, history) {
  if (!history || terminal.status || terminal.state !== 'live') return false;
  const previous = history.get(binding(world, terminal));
  const exe = terminal.argv?.[0]?.split(/[\\/]/).pop();
  return previous && previous.pid !== terminal.raw.pid && /^(?:powershell|pwsh|cmd|bash|sh|zsh|fish)(?:\.exe)?$/i.test(exe);
}

export function recoveryStatus(world, machine, history) {
  const documents = world.docs.filter(doc => machine === undefined || doc.machine === machine);
  const terminals = new Map(world.terminals.map(terminal => [terminal.address, terminal]));
  const panes = [];
  for (const doc of documents) {
    const connected = world.connected && !doc.error && (doc.machine === null
      || world.machines.some(entry => entry.name === doc.machine && entry.connected));
    const visit = (node, space, tab) => {
      if (node.type !== 'block') {
        for (const child of node.children) visit(child, space, tab);
        return;
      }
      if (!node.content.terminal) return;
      const address = doc.machine ? `${doc.machine}/${node.content.terminal}` : node.content.terminal;
      const terminal = terminals.get(address);
      const status = !connected || !terminal ? 'unknown'
        : terminal.state === 'finished' ? 'finished'
          : terminal.raw?.keep === true ? 'kept'
            : terminal.raw?.keep === false ? 'not_kept' : 'unknown';
      const shell = status === 'kept' && shellAfterAgent(world, terminal, history);
      const key = shell ? binding(world, terminal) : null;
      panes.push({
        binding: key, shellPid: shell ? terminal.raw.pid : null,
        machine: doc.machine, spaceId: space.id, tabId: tab.id, paneId: node.id,
        space: space.name || space.folder || 'Untitled Space',
        address, status: shell ? 'shell' : status,
        harness: connected && status !== 'finished' ? terminal?.status?.app || null : null,
        reason: shell && history.get(key)?.codex
          ? 'A shell reopened. To choose your Codex conversation, run codex resume in this pane.'
          : shell ? 'A shell reopened. The previous agent is no longer reporting. Check the pane before resuming manually.'
          : !connected ? 'Reconnect to check this terminal.'
          : !terminal ? 'Waiting for the terminal list.'
          : status === 'finished' ? 'Exited terminals stay closed.'
          : status === 'not_kept' ? 'Core will not restart this terminal after loss.'
          : status === 'unknown' ? 'Core did not report a recovery setting.' : null,
      });
    };
    for (const space of doc.spaces) for (const tab of space.tabs) visit(tab.root, space, tab);
  }
  return panes;
}

export function checkPane(ctx, pane, dismiss) {
  if (ctx.signal.aborted || !pane.binding) return;
  const world = ctx.api.getState().world;
  const current = recoveryStatus(world, pane.machine, histories.get(ctx)).find(row =>
    row.binding === pane.binding && row.shellPid === pane.shellPid && row.address === pane.address &&
    row.spaceId === pane.spaceId && row.tabId === pane.tabId && row.paneId === pane.paneId);
  if (!current) return;
  const space = ctx.api.listSpaces().find(entry =>
    entry.machine === pane.machine && entry.space.id === pane.spaceId);
  if (!space) return;
  dismiss();
  ctx.api.focusPane(space.key, pane.tabId, pane.paneId);
}

function RecoveryPanel({ ctx, dismiss }) {
  const world = ctx.api.useWorld();
  const panes = recoveryStatus(world, undefined, histories.get(ctx));
  return panes.length ? ctx.html`<${RecoveryList} ctx=${ctx} panes=${panes} onCheck=${dismiss && (pane => checkPane(ctx, pane, dismiss))} />`
    : ctx.html`<p>${world.connected ? 'No panes to check.' : 'Could not connect to herdr-core.'}</p>`;
}

export default {
  start,
  panels: {
    recovery: {
      slot: 'plugin.info',
      title: 'Terminal recovery',
      render: (ctx, placement) => ctx.html`<${RecoveryPanel} ctx=${ctx} dismiss=${placement?.dismiss} />`,
    },
  },
};
