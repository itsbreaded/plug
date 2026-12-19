import programNames from './names.json' with { type: 'json' };
import { agentName, renameAgent, startNames } from './agent-names.mjs';
import { promptAdmission, promptPolicy } from './prompt.mjs';

import { activateDetection, executable, manifestCommand, screenAgents } from './screen-agents.mjs';

function reportedAgents(ctx, machine, candidates) {
  const world = ctx.api.getState().world;
  const results = [];
  const terminals = new Map(world.terminals.map((terminal) => [terminal.address, terminal]));
  const visit = (node, parent) => {
    if (node.type !== 'block') {
      for (const child of node.children) visit(child, parent);
      return;
    }
    if (!node.content.terminal) return;
    const address = parent.machine ? `${parent.machine}/${node.content.terminal}` : node.content.terminal;
    const terminal = terminals.get(address);
    const status = terminal?.status;
    const peerId = parent.machine === null ? null : world.machines.find(m => m.name === parent.machine && m.connected)?.raw?.id;
    if (candidates && world.coreId && !parent.stale && (parent.machine === null || peerId) &&
        terminal?.state === 'live' && !status &&
        Number.isSafeInteger(terminal.created_ms) && terminal.raw?.pid > 0 && executable(terminal)) {
      candidates.push({ target: { ...parent, paneId: node.id, terminal: address, coreId: world.coreId, peerId }, terminal });
    }
    if (!terminal || terminal.state === 'finished' || typeof status?.app !== 'string' || !status.app) return;
    results.push({ ...parent, paneId: node.id, terminal: address, harness: status.app,
      coreId: world.coreId ?? null, peerId: peerId ?? null,
      name: agentName(ctx, world, terminal), pid: terminal.raw?.pid ?? null,
      state: status.state ?? null, kind: status.kind ?? null, source: 'osc7501',
      terminalCreatedMs: terminal.created_ms ?? null, turn: terminal.turn ?? null,
      reportedAt: terminal.status_ms ?? null, sessionId: null,
      fresh: world.connected && !!world.coreId && !parent.stale && terminal.machine === parent.machine &&
        (parent.machine === null || (typeof peerId === 'string' && !!peerId)) &&
        terminal.state === 'live' && Number.isSafeInteger(terminal.created_ms),
      submit: typeof terminal.raw?.submit === 'string' ? terminal.raw.submit : null,
      pasteGapMs: Number.isSafeInteger(terminal.raw?.paste_gap_ms) ? terminal.raw.paste_gap_ms : null,
      promptAvailable: false, promptUnavailableReason: 'guarded_prompt_transport_unavailable' });
  };
  for (const doc of world.docs) {
    if (machine !== undefined && doc.machine !== machine) continue;
    const stale = !world.connected || !!doc.error || (doc.machine !== null &&
      !world.machines.some(entry => entry.name === doc.machine && entry.connected));
    for (const space of doc.spaces) for (const tab of space.tabs) {
      visit(tab.root, { machine: doc.machine, spaceId: space.id, tabId: tab.id, stale });
    }
  }
  return results;
}

function listAgents(ctx) {
  const machine = ctx.args?.machine;
  const before = ctx.api.getState().world;
  const candidates = [];
  const reports = reportedAgents(ctx, machine, candidates);
  if (!candidates.length) return reports;
  return screenAgents(ctx, candidates).then(detected => {
    const after = ctx.api.getState().world;
    if (before === after) return reports.concat(detected.map(item => item.row));
    const current = [];
    const live = reportedAgents(ctx, machine, current);
    if (before.coreId !== after.coreId) return live;
    // Polling can replace the snapshot during a worker round trip.
    const key = ({target, terminal}) => JSON.stringify([target, terminal.created_ms, terminal.raw.pid,
      terminal.raw.foreground?.pid, executable(terminal), terminal.title]);
    const keys = new Set(current.map(key));
    const valid = new Set(candidates.filter(item => keys.has(key(item))).map(item => item.target));
    return live.concat(detected.filter(({target}) => valid.has(target)).map(item => item.row));
  });
}

// Sampling belongs to the provider. Layouts can consume the latest batch
// without adding a second poller or interrupting notifications on unmount.
const feeds = new WeakMap();

function startActivity(ctx) {
  let stopped = false;
  let timer;
  let snapshot = [];
  const listeners = new Set();
  feeds.set(ctx, {
    read: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  let previous = '[]';
  let observed = new Map();
  async function scan() {
    let rows = [];
    const blockers = new Set();
    try {
      const agents = await listAgents(ctx);
      for (const agent of agents) {
        if (agent.source === 'screen' && agent.visibleBlocker) blockers.add(agent.terminal);
      }
      rows = agents.filter(row => row.source === 'screen').map(row => ({
        coreId: row.coreId, peerId: row.peerId,
        address: row.terminal, createdMs: row.terminalCreatedMs, pid: row.pid, foregroundPid: row.foregroundPid,
        harness: row.harness, state: row.state,
      }));
    } catch {
      // Withdraw stale observations while a surface or the provider is unavailable.
    }
    if (stopped || ctx.signal.aborted) return;
    const next = new Map();
    for (const row of rows) {
      const prior = observed.get(row.address);
      const value = JSON.stringify(row);
      next.set(row.address, value);
      if (prior !== value) {
        void ctx.notifications.observeActivity(row, !!prior && blockers.has(row.address)).catch(() => {});
      }
    }
    observed = next;
    const key = JSON.stringify(rows);
    if (previous !== key) {
      snapshot = rows;
      previous = key;
      for (const listener of listeners) listener();
    }
    timer = setTimeout(scan, 1000);
  }
  if (ctx.terminal && !ctx.signal.aborted) void scan();
  return () => {
    stopped = true;
    clearTimeout(timer);
    listeners.clear();
    feeds.delete(ctx);
  };
}

function Activity({ ctx, feed, publish }) {
  const rows = ctx.React.useSyncExternalStore(feed.subscribe, feed.read);
  ctx.React.useEffect(() => {
    if (publish && rows.length) return publish(rows);
  }, [publish, rows]);
  return null;
}

const harnesses = [
  'claude', 'codex', 'copilot', 'cursor', 'opencode', 'pi', 'omp', 'droid', 'devin', 'kimi',
  'kilo', 'hermes', 'qodercli', 'qwen', 'letta', 'grok', 'antigravity-cli', 'amp',
  'kiro', 'maki', 'gemini', 'cline', 'command-code', 'muse', 'prime-agent',
];

// Herdr's integration target can differ from its native report (e.g. agy).
// Only aggregate counts. Preserve the reported app for identity and input checks.
const programKey = name => name.trim().toLowerCase().replace(/^herdr:/, '').replace(/[-_ ]/g, '');
const reportTargets = new Map(harnesses.map(id => [programKey(id), id]));
for (const [label, aliases] of Object.entries(programNames)) {
  const keys = [label, ...aliases].map(programKey);
  const target = keys.map(key => reportTargets.get(key)).find(Boolean);
  if (target) for (const key of keys) reportTargets.set(key, target);
}

// Verified against the isolated Windows core. These results describe the
// tested versions only. OSC 7501 cannot confirm a resume registration.
const windowsRecovery = {
  pi: { version: '1.10.0', outcome: 'conversation' },
  omp: { version: '19.7.0', outcome: 'conversation' },
  codex: { version: '0.179.0', outcome: 'shell_only' },
  claude: { version: '2.1.353', versions: ['2.1.353', '2.1.352'], outcome: 'shell_only' },
};

export function integrationReports(machine, platform, world) {
  const connected = world?.connected && (machine === null ||
    world.machines.some(item => item.name === machine && item.connected));
  const counts = new Map();
  if (connected) for (const terminal of world.terminals) {
    if (terminal.machine !== machine || terminal.state !== 'live' || typeof terminal.status?.app !== 'string') continue;
    const target = reportTargets.get(programKey(terminal.status.app));
    if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
  }
  return harnesses.map((harness) => {
    const test = machine === null && platform === 'win32' ? windowsRecovery[harness] : null;
    return {
      machine, harness,
      liveReports: connected ? counts.get(harness) ?? 0 : null,
      recoveryTest: test ? { ...test, versions: test.versions ?? [test.version], coreVersion: '0.1.23', platform: 'win32' } : null,
    };
  });
}

export default {
  settings: [{ key: 'manifestUpdates', label: 'Check herdr.dev for agent detection updates', type: 'boolean', default: true }],
  async activate(ctx) {
    activateDetection(ctx);
    const stopNames = await startNames(ctx);
    const stopActivity = startActivity(ctx);
    return () => {
      stopActivity();
      return stopNames?.();
    };
  },
  panels: {
    activity: {
      slot: 'agent.activity',
      render: (ctx, placement) => ctx.html`<${Activity} ctx=${ctx} feed=${feeds.get(ctx)} publish=${placement.publishAgentActivity} />`,
    },
  },
  commands: {
    'agent.prompt.capability': {
      title: 'Inspect prompt delivery capability',
      automation: {
        description: 'Explain preflight and required transport for a reported agent',
        target: 'pane', effects: [],
        input: { type: 'object', properties: {
          sessionId: { type: 'string' }, platform: { type: 'string' },
        }, required: ['sessionId', 'platform'], additionalProperties: false },
        output: { type: 'object' },
      },
      run(ctx) {
        const agent = reportedAgents(ctx, ctx.placement.machine).find((item) =>
          item.paneId === ctx.placement.paneId && item.terminal === ctx.placement.address);
        const reason = promptAdmission(agent, ctx.args.sessionId);
        if (reason && reason !== 'session_identity_unavailable') return { available: false, reason };
        return {
          available: false,
          reason: 'guarded_prompt_transport_unavailable',
          missing: [
            ...(!agent.sessionId ? ['session_identity'] : []),
            'session_fence', 'draft_reservation', 'ordered_submission',
          ],
          policy: promptPolicy(agent.harness, ctx.args.platform, agent),
        };
      },
    },
    'agent.rename': {
      title: 'Name a reported agent',
      automation: {
        description: 'Set a profile-local agent alias or clear it with an empty string',
        target: 'pane', effects: ['storage'],
        input: { type: 'object', properties: {
          name: { type: 'string' }, expectedName: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        }, required: ['name', 'expectedName'], additionalProperties: false },
        output: { type: 'object' },
      },
      run(ctx) { return renameAgent(ctx, reportedAgents(ctx)); },
    },
    'server.agent_manifests': manifestCommand(false),
    'server.reload_agent_manifests': manifestCommand(true),
    'agent.list': {
      title: 'List reported and screen-detected agents',
      automation: {
        description: 'List OSC 7501 reports and read-only screen detections',
        target: null, effects: [],
        input: { type: 'object', properties: { machine: { anyOf: [{ type: 'string' }, { type: 'null' }] } }, additionalProperties: false },
        output: { type: 'array', items: { type: 'object' } },
      },
      run: listAgents,
    },
    'integration.list': {
      title: 'List agent integrations',
      automation: {
        description: 'List live agent reports and tested recovery outcomes',
        target: null, effects: [],
        input: { type: 'object', properties: { machine: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          platform: { type: 'string' } }, required: ['machine'], additionalProperties: false },
        output: { type: 'array', items: { type: 'object' } },
      },
      run(ctx) {
        const { machine = null, platform } = ctx.args ?? {};
        const world = ctx.api.getState().world;
        if (machine !== null && !world.machines.some(entry => entry.name === machine)) return [];
        const rows = integrationReports(machine, platform, world);
        if (!ctx.args) ctx.notify('Agent integrations', 'Run plug integration list to see live reports and recovery results.', 'info');
        return rows;
      },
    },
  },
};
