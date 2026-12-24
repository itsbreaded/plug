import { formCss, forms } from './generated/bundled-ui.js';
import { discover, Integrations } from './integrations.mjs';
import { RecoveryList } from './recovery-list.mjs';

// Only remember where an agent reported. These observations never authorize a
// launch or identify a conversation. The latest core snapshot owns placement.
const observations = new WeakMap();
const agents = new Map([
  ['codex', 'Codex'], ['claude', 'Claude Code'], ['pi', 'Pi'],
  ['omp', 'OMP'], ['hermes', 'Hermes'], ['other', 'Other agents'],
]);
const aliases = new Map([
  ['hermes', 'hermes'], ['hermesagent', 'hermes'], ['pi', 'pi'], ['omp', 'omp'], ['ohmypi', 'omp'],
  ['codex', 'codex'], ['codexcli', 'codex'], ['openaicodex', 'codex'],
  ['claude', 'claude'], ['claudecode', 'claude'],
]);
const pickers = new Map([
  ['codex', { name: 'Codex', command: 'codex --no-daemon resume' }],
  ['claude', { name: 'Claude Code', command: 'claude --resume' }],
]);
function agentFor(app) {
  return typeof app === 'string' ? aliases.get(app.trim().toLowerCase().replace(/^herdr:/, '').replace(/[-_ ]/g, '')) : undefined;
}

function disabledAgents(ctx) {
  return new Set([...agents.keys()].filter(key => ctx.getSetting?.(key, true) === false));
}

const maxEntries = 512;

function binding(world, terminal) {
  const peer = terminal.machine === null ? null :
    world.machines.find(m => m.connected && m.name === terminal.machine)?.raw?.id;
  if (!world.connected || !world.coreId || (terminal.machine !== null && !peer) || !terminal.id ||
      !Number.isSafeInteger(terminal.created_ms)) return null;
  return JSON.stringify([world.coreId, peer, terminal.id, terminal.created_ms]);
}

export function observe(world, history, disabled = new Set()) {
  let changed = false;
  if (disabled.size) {
    for (const [key, entry] of history) {
      if (disabled.has(entry.agent ?? 'other')) {
        history.delete(key);
        changed = true;
      }
    }
  }
  if (!world.connected || !world.coreId) return changed;
  // An incomplete machine snapshot is not proof that its terminals were closed.
  const complete = new Set(world.docs.filter(doc => !doc.error).map(doc => doc.machine));
  const current = new Set();
  const additions = [];
  for (const terminal of world.terminals) {
    const key = binding(world, terminal);
    if (!key) {
      // The listing cannot establish which incarnation disappeared here.
      complete.delete(terminal.machine);
      continue;
    }
    const previous = history.get(key);
    const { keep, pid } = terminal.raw ?? {};
    if (terminal.state === 'finished' || keep === false) {
      // A positive terminal observation stands even if fetching the layout failed.
      if (history.delete(key)) changed = true;
      continue;
    }
    current.add(key);
    if (terminal.state !== 'live' || keep !== true || !Number.isSafeInteger(pid) || pid <= 0) continue;
    // Match the native aliases used by Agent Detection without requiring that plugin.
    const app = terminal.status?.app;
    const agent = agentFor(app);
    if (typeof app === 'string' && app.trim() && disabled.has(agent ?? 'other')) {
      if (history.delete(key)) changed = true;
      continue;
    }
    if (typeof app === 'string' && app.trim() && (previous?.pid !== pid || previous.agent !== agent)) {
      if (previous === undefined) additions.push([key, { pid, agent }]);
      else {
        history.set(key, { pid, agent });
        changed = true;
      }
    } else if (previous?.pid === pid && !terminal.status) {
      // The agent exited in the original shell. Forget it even if the shell survives.
      history.delete(key);
      changed = true;
    }
  }
  const connected = new Set(world.machines.filter(m => m.connected && complete.has(m.name)).map(m => m.raw?.id));
  if (complete.has(null)) connected.add(null);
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

function readHistory(stored) {
  const history = new Map();
  if (stored !== undefined) {
    if (stored?.version !== 1 || !Array.isArray(stored.entries) || stored.entries.length > maxEntries) return;
    for (let row of stored.entries) {
      // Retired v1 tags must not invalidate unrelated saved hints.
      if (Array.isArray(row) && row.length === 3 && row[2] === 'mastracode') row = row.slice(0, 2);
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !Number.isSafeInteger(row[1]) || row[1] <= 0 ||
          !(row.length === 2 || (row.length === 3 && row[2] !== 'other' && agents.has(row[2])))) return;
      try {
        const key = JSON.parse(row[0]);
        if (!Array.isArray(key) || key.length !== 4 || history.has(row[0]) ||
            typeof key[0] !== 'string' || !key[0] || (key[1] !== null && typeof key[1] !== 'string') ||
            typeof key[2] !== 'string' || !key[2] || !Number.isSafeInteger(key[3])) return;
      } catch { return; }
      history.set(row[0], { pid: row[1], agent: row[2] });
    }
  }
  return history;
}

async function start(ctx) {
  // Never overwrite unreadable data or rely on a partially decoded snapshot.
  const loaded = readHistory(await ctx.storage.get().catch(() => null));
  if (ctx.signal.aborted) return;
  const history = loaded ?? new Map();
  let writable = !!loaded;
  const listeners = new Set();
  observations.set(ctx, {
    history,
    refresh: () => update(ctx.api.getState().world),
    persisted: () => writable,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const pending = new Set();
  const update = world => {
    if (ctx.signal.aborted || !observe(world, history, disabledAgents(ctx)) || !writable) return;
    // Submit in observation order. The main process writes synchronously in IPC
    // order, but retirement blocks any new submissions before cleanup runs.
    const save = ctx.storage.set({ version: 1, entries: [...history].map(([key, { pid, agent }]) =>
      agent ? [key, pid, agent] : [key, pid]) }).catch(() => {
      // Keep observations in memory if this profile stops accepting writes.
      writable = false;
      for (const listener of listeners) listener();
    }).finally(() => pending.delete(save));
    pending.add(save);
  };
  ctx.api.bridge.onWorld(update);
  update(ctx.api.getState().world);
  return async () => { await Promise.all(pending); };
}

function isShell(path) {
  return typeof path === 'string' && /^(?:powershell|pwsh|cmd|bash|sh|zsh|fish|nu|dash|ksh|tcsh)(?:\.exe)?$/i.test(path.split(/[\\/]/).pop());
}

// A shell launcher can be running another program. Even the shell itself
// can be executing a script. Only give picker instructions at a known shell.
function shellAfterAgent(world, terminal, history, disabled) {
  if (!history || terminal.status || terminal.state !== 'live') return false;
  const previous = history.get(binding(world, terminal));
  const { pid, foreground } = terminal.raw;
  if (!previous || disabled.has(previous.agent ?? 'other') || !Number.isSafeInteger(pid) || pid <= 0 || previous.pid === pid || !isShell(terminal.argv?.[0])) return false;
  if (!Number.isSafeInteger(foreground?.pid) || foreground.pid <= 0) return 'unconfirmed';
  if (foreground.pid !== pid || !isShell(foreground.name || foreground.argv?.[0])) return 'busy';
  if (!Array.isArray(foreground.argv) || !foreground.argv.length) return 'unconfirmed';
  const args = foreground.argv.slice(1);
  // Exact cwd prompt signature from hc 0.1.23 windows_exec.rs. A resume
  // helper or other command appended to the hook must not match.
  if (args.length === 3 && args[0] === '-NoExit' && args[1] === '-Command' &&
      args[2] === '$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; ' +
        '$l = $ExecutionContext.SessionState.Path.CurrentLocation; ' +
        "if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }") {
    return 'ready';
  }
  return args.every(arg => /^-(?:nologo|noprofile|noexit|i|l|interactive|login|-login)$/i.test(arg)) ? 'ready' : 'unconfirmed';
}

export function recoveryStatus(world, machine, history, disabled = new Set()) {
  const documents = world.docs.filter(doc => machine === undefined || doc.machine === machine);
  const terminals = new Map(world.terminals.map(terminal => [terminal.address, terminal]));
  const panes = [];
  for (const doc of documents) {
    const peer = doc.machine === null ? null : world.machines.find(entry => entry.name === doc.machine);
    const connected = !!(world.connected && (doc.machine === null || peer?.connected));
    const coreVersion = connected ? (doc.machine === null ? world.coreVersion : peer.version) ?? null : null;
    const available = connected && !doc.error;
    const visit = (node, space, tab) => {
      if (node.type !== 'block') {
        for (const child of node.children) visit(child, space, tab);
        return;
      }
      if (!node.content.terminal) return;
      const address = doc.machine ? `${doc.machine}/${node.content.terminal}` : node.content.terminal;
      const terminal = terminals.get(address);
      const status = !available || !terminal ? 'unknown'
        : terminal.state === 'finished' ? 'finished'
          : terminal.raw?.keep === true ? 'kept'
            : terminal.raw?.keep === false ? 'not_kept' : 'unknown';
      const shell = status === 'kept' && shellAfterAgent(world, terminal, history, disabled);
      const key = shell && shell !== 'busy' ? binding(world, terminal) : null;
      const picker = shell === 'ready' && pickers.get(history.get(key)?.agent);
      panes.push({
        manualCommand: picker?.command ?? null,
        binding: key, shellPid: key ? terminal.raw.pid : null,
        machine: doc.machine, connected, coreVersion, spaceId: space.id, tabId: tab.id, paneId: node.id,
        space: space.name || space.folder || 'Untitled Space',
        address, status: shell === 'busy' ? 'busy' : shell ? 'shell' : status,
        harness: available && status !== 'finished' && !disabled.has(agentFor(terminal?.status?.app) ?? 'other') ? terminal?.status?.app || null : null,
        reason: shell === 'busy' ? 'Another process is in the foreground. Check it before resuming a conversation.'
          : shell === 'unconfirmed' ? 'A shell reopened. Check what is running before resuming a conversation.'
          : picker ? `A shell reopened. Run this in the pane to choose your ${picker.name} conversation.`
          : shell ? 'A shell reopened. The previous agent is no longer reporting. Check the pane before resuming manually.'
          : !connected ? 'Reconnect to check this terminal.'
          : doc.error ? 'Waiting for the current pane layout.'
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
  const current = recoveryStatus(world, pane.machine, observations.get(ctx)?.history, disabledAgents(ctx)).find(row =>
    row.binding === pane.binding && row.shellPid === pane.shellPid && row.address === pane.address &&
    row.spaceId === pane.spaceId && row.tabId === pane.tabId && row.paneId === pane.paneId);
  if (!current) return;
  const space = ctx.api.listSpaces().find(entry =>
    entry.machine === pane.machine && entry.space.id === pane.spaceId);
  if (!space) return;
  dismiss();
  ctx.api.focusPane(space.key, pane.tabId, pane.paneId);
}

const styles = `@scope ([data-recovery-panel]) {
  ${formCss}
  .recovery-heading { margin:0; font-size:12px; font-weight:600; color:var(--plug-foreground); }
  .recovery-header { display:flex; gap:8px; align-items:center; justify-content:space-between; }
  .recovery-header h3.recovery-heading { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; }
  .recovery-header span { font-weight:400; text-transform:none; letter-spacing:normal; border:1px solid var(--plug-border); border-radius:4px; padding:0 5px; }
  .recovery-header button { flex:none; }
  .recovery-header button[aria-busy=true] { position:relative; color:transparent; }
  .recovery-header button[aria-busy=true]::after {
    content:'…'; position:absolute; inset:0; display:grid; place-items:center; color:var(--plug-foreground);
  }
  [data-recovery-kit] { overflow-wrap:anywhere; border-bottom:1px solid var(--plug-border); container-type:inline-size; }
  .recovery-units { font-size:12px; color:var(--plug-foreground); }
  [data-recovery-unit] { padding:7px 0; }
  [data-recovery-unit] + [data-recovery-unit] { border-top:1px solid var(--plug-border); }
  .recovery-line { display:grid; grid-template-columns:minmax(0,1fr) 110px 120px; align-items:center; gap:6px; }
  .recovery-line .plug-settings-actions { flex-wrap:nowrap; }
  .recovery-state { font-size:11px; color:var(--plug-muted); }
  .recovery-state[data-installed] { color:var(--plug-done); }
  .recovery-review { display:grid; gap:6px; margin-top:8px; }
  @container (max-width:380px) {
    .recovery-line { grid-template-columns:minmax(0,1fr) auto; gap:3px 6px; }
    .recovery-state { grid-column:1; }
    .recovery-line .plug-settings-actions { grid-column:2; grid-row:1 / 3; }
  }
}`;

function RecoveryPanel({ ctx, dismiss }) {
  const world = ctx.api.useWorld();
  const state = observations.get(ctx);
  const persisted = ctx.React.useSyncExternalStore(state.subscribe, state.persisted);
  const panes = recoveryStatus(world, undefined, state.history, disabledAgents(ctx));
  return ctx.html`<div data-recovery-panel="">
    <style>${styles}</style>
    ${!persisted && ctx.html`<p role="status">Plug cannot save recovery hints. New hints are available only in this window until the plugin reloads. Core terminal recovery is unchanged.</p>`}
    ${panes.length ? ctx.html`<${RecoveryList} ctx=${ctx} panes=${panes} onCheck=${dismiss && (pane => checkPane(ctx, pane, dismiss))} />`
      : ctx.html`<p>${world.connected ? 'No panes to check.' : 'Could not connect to herdr-core.'}</p>`}
  </div>`;
}

function RecoverySettings({ ctx }) {
  const { SettingsRow } = forms(ctx.React);
  const [installed, setInstalled] = ctx.React.useState(null);
  const windows = navigator.platform.startsWith('Win');
  ctx.React.useEffect(() => {
    if (windows) return;
    let active = true;
    discover(ctx).then(ids => { if (active) setInstalled(ids); }, () => { if (active) setInstalled(false); });
    return () => { active = false; };
  }, [ctx]);
  const settings = [...disabledAgents(ctx)].join(',');
  // Apply changes even when no new terminal snapshot arrives.
  ctx.React.useEffect(() => observations.get(ctx)?.refresh(), [ctx, settings]);
  return ctx.html`<div data-recovery-panel="">
    <style>${styles}</style>
    ${windows && ctx.html`<${Integrations} ctx=${ctx} onAgents=${setInstalled} />`}
    <div className="plug-settings-pad" style=${{gap:3,paddingBottom:5}}>
      <h3 className="recovery-heading">Recovery hints</h3>
      <span className="plug-hint">Turning off hints clears them for that agent. Installed hooks and native resume stay active.</span>
    </div>
    ${installed === null && ctx.html`<div className="plug-settings-pad plug-hint">Checking local agents…</div>`}
    ${installed === false && ctx.html`<div role="status">Could not check local agents. Reopen settings to retry.</div>`}
    ${[...agents].filter(([key]) => key === 'other' || (installed && installed.includes(key))).map(([key, label]) =>
      ctx.html`<${SettingsRow} key=${key} data-setting-key=${key}>
        <span>${label}<span className="plug-hint" style=${{display:'block'}}>
          ${key === 'pi' || key === 'omp' ? 'Registered conversations can resume through herdr-core.'
            : key === 'other' ? 'Automatic resume depends on the agent.'
            : 'You may need to select the conversation manually.'}
        </span></span>
        <input type="checkbox" checked=${ctx.getSetting(key, true)}
          onChange=${event => ctx.setSetting(key, event.currentTarget.checked)} />
      <//>`)}
    <div className="plug-settings-pad plug-hint">Only local agents on PATH are listed. Remote terminals may reopen at a shell prompt.</div>
  </div>`;
}

export default {
  start,
  panels: {
    guidance: {
      slot: 'settings.plugin',
      title: 'Recovery hints',
      render: ctx => ctx.html`<${RecoverySettings} ctx=${ctx} />`,
    },
    recovery: {
      slot: 'plugin.info',
      title: 'Terminal recovery',
      render: (ctx, placement) => ctx.html`<${RecoveryPanel} ctx=${ctx} dismiss=${placement?.dismiss} />`,
    },
  },
};
