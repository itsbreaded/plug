import { AutomationMetadata } from './automation-metadata';
import { parity } from './automation-parity';
import { openScrollback } from './scrollback-editor';
import { closeTarget } from '../shared/close-target';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { LayoutNode, WorldSnapshot } from '@plug/sdk';
import { checkAgent, agentIdentity, type AgentIdentity, literalTerminalText, methods, providerMethods, protocol, record, validate, type Caller, type Method, type Params, type RendererCall, type Target } from '../shared/automation';
import { AutomationError } from '../shared/automation-error';
import type { AutomationDispatch } from './automation-server';
import { findPaneInDoc, listPanes, qualifyAddress } from './doc-tree';
import type { WorldService } from './world-service';

type Resource = Target & { index?: number; root?: unknown; name?: string; cwd?: string; stale: boolean };
type Structure = { spaces: Resource[]; tabs: Resource[]; panes: Resource[] };
type Change = { event: string; seq: number; data: Params };
type Renderer = (call: RendererCall, signal: AbortSignal) => Promise<unknown>;
type Context = Parameters<AutomationDispatch>[2];

function nativeOrigin(entry: Params, identity: AgentIdentity) {
  return entry.source === 'osc7501' && entry.coreId === identity.coreId && entry.peerId === (identity.peerId ?? null) &&
    entry.terminalCreatedMs === identity.terminalCreatedMs && (entry.pid ?? undefined) === identity.pid &&
    entry.harness === identity.harness;
}

function currentReport(entry: Params, terminal: WorldSnapshot['terminals'][number]) {
  return entry.state === (terminal.status?.state ?? null) && (entry.turn ?? null) === (terminal.turn ?? null) &&
    (entry.reportedAt ?? null) === (terminal.status_ms ?? null);
}

function providerBinding(commands: unknown, method: string) {
  if (!Array.isArray(commands)) return;
  const matches = commands.filter((item) => record(item) && item.method === method &&
    typeof item.owner === 'string' && typeof item.id === 'string' && item.available === true);
  if (matches.length !== 1) return;
  const { owner, id, input, resultKey } = matches[0];
  return { owner, id, resultKey, remote: record(input) && record(input.properties) && Object.hasOwn(input.properties, 'machine') };
}

// Herdr counts Unicode scalar values before trimming the bounded message.
function notificationText(input: string, limit: number) {
  const cleaned = input.replace(/[\r\n\t]/g, ' ').replace(/\p{Cc}/gu, '').replace(/\p{White_Space}+/gu, ' ');
  return Array.from(cleaned).slice(0, limit).join('').trim();
}

function machineRows(world: WorldSnapshot) {
  return [{ machine: null, connected: world.connected }, ...world.machines.map(({ name, connected, state }) =>
    ({ machine: name, connected: world.connected && connected === true, state }))];
}

function readable(world: WorldSnapshot, doc: WorldSnapshot['docs'][number]) {
  return world.connected && !doc.error &&
    (doc.machine === null || world.machines.some(machine => machine.name === doc.machine && machine.connected));
}

function structure(world: WorldSnapshot, includeTree = false): Structure {
  const rows: Structure = { spaces: [], tabs: [], panes: [] };
  for (const doc of world.docs) {
    const stale = !readable(world, doc);
    for (const [index, space] of doc.spaces.entries()) {
      const parent = { machine: doc.machine, spaceId: space.id, stale };
      rows.spaces.push({ ...parent, index, name: space.name, cwd: space.folder });
      for (const [tabIndex, tab] of space.tabs.entries()) {
        const entry = { ...parent, tabId: tab.id };
        rows.tabs.push({ ...entry, index: tabIndex, name: tab.name, ...(includeTree && { root: publicTree(tab.root) }) });
        for (const pane of listPanes(tab.root)) {
          rows.panes.push({ ...entry, paneId: pane.id, name: pane.title,
            terminal: pane.content.terminal ? qualifyAddress(doc.machine, pane.content.terminal) : null });
        }
      }
    }
  }
  return rows;
}

// A terminal can appear in more than one pane. Never infer a binding from
// an unqualified terminal ID, or expose the raw status, labels or command.
function terminalRows(world: WorldSnapshot, panes: Resource[]) {
  const bindings = new Map<string, Resource[]>();
  for (const pane of panes) {
    if (!pane.terminal) continue;
    const rows = bindings.get(pane.terminal) ?? [];
    rows.push(pane);
    bindings.set(pane.terminal, rows);
  }
  const connected = new Set(world.machines.filter(machine => machine.connected).map(machine => machine.name));
  const failed = new Set(world.docs.filter(doc => doc.error).map(doc => doc.machine));
  return world.terminals.flatMap(t => {
    const bound = bindings.get(t.address);
    return (bound ?? [undefined]).map(pane => ({
      machine: t.machine, spaceId: pane?.spaceId, tabId: pane?.tabId, paneId: pane?.paneId,
      terminal: t.address, terminalCreatedMs: t.created_ms, state: t.state, turn: t.turn,
      stale: !world.connected || (t.machine !== null && !connected.has(t.machine)) || failed.has(t.machine),
      harness: t.state === 'live' && typeof t.status?.app === 'string' ? t.status.app : null,
      status: typeof t.status?.state === 'string' ? t.status.state : null, reportedAt: t.status_ms ?? null,
    }));
  });
}

function matches(row: Target, params: Params): boolean {
  return ['machine', 'spaceId', 'tabId', 'paneId'].every((key) => !Object.hasOwn(params, key) ||
    row[key as keyof Target] === params[key]);
}

// A visible surface can outlive its pane or connection while a renderer read is in flight.
function terminalIdentity(world: WorldSnapshot, target: Target) {
  const { machine, spaceId, tabId, paneId, terminal } = target;
  const peer = machine === null ? undefined : world.machines.find(m => m.name === machine);
  const doc = world.docs.find(d => d.machine === machine);
  if (!world.connected || (machine !== null && !peer?.connected) || doc?.error)
    throw new AutomationError('unavailable', 'Terminal source is disconnected or stale', undefined, true);
  const binding = doc && findPaneInDoc(doc, spaceId, tabId!, paneId!)?.pane.content.terminal;
  const row = world.terminals.find(t => t.address === terminal && t.machine === machine);
  if (!binding || qualifyAddress(machine, binding) !== terminal || !row || row.state === 'finished')
    throw new AutomationError('target_gone', 'Pane binding changed or terminal exited');
  return { core: world.coreId, peer: record(peer?.raw) ? peer.raw.id : undefined, created: row.created_ms };
}

function checkTerminal(world: WorldSnapshot, target: Target, original: ReturnType<typeof terminalIdentity>) {
  const now = terminalIdentity(world, target);
  if (now.core !== original.core || now.peer !== original.peer || now.created !== original.created)
    throw new AutomationError('target_gone', 'Terminal was replaced');
}

function publicTree(node: LayoutNode): unknown {
  return node.type === 'block'
    ? { id: node.id, type: node.type, name: node.title, terminal: node.content.terminal, size: node.size?.weight, px: node.size?.px }
    : { id: node.id, type: node.type, size: node.size?.weight, px: node.size?.px, children: node.children.map(publicTree) };
}

export class AutomationDispatcher {
  private readonly metadata = new AutomationMetadata((target, data) => {
    if (!target.terminal) return this.publish('space.metadata_updated', { ...target, ...data });
    this.presentationChanged?.();
    for (const row of structure(this.world.getSnapshot()).panes) {
      if (row.machine === target.machine && row.terminal === target.terminal)
        this.publish('pane.metadata_updated', { ...row, ...data });
    }
  });
  private sequence = 0;
  private readonly events = new EventEmitter();
  private previous: WorldSnapshot;

  constructor(private readonly world: WorldService, private readonly renderer: Renderer, private readonly instance: () => string,
    private readonly host: (method: Method, params: Params) => unknown, private readonly presentationChanged?: () => void) {
    this.previous = world.getSnapshot();
    this.metadata.reconcile(this.previous);
    this.events.setMaxListeners(40);
    world.on('snapshot', (next: WorldSnapshot) => this.onWorld(next));
    world.on('stream-closed', ({ address }) => this.events.emit('output', address));
    world.on('stream-data', ({ address }) => this.events.emit('output', address));
  }

  presentedWorld() {
    return this.metadata.presentedWorld(this.world.getSnapshot());
  }

  private publish(event: string, data: Params) {
    this.events.emit('change', { event, seq: ++this.sequence, data } satisfies Change);
  }

  // A failed read is not an empty document. Keep only public bindings for
  // comparison on recovery, never for target resolution or the live snapshot.
  private readonly interrupted = new Map<string | null, {
    coreId: WorldSnapshot['coreId']; peerId: unknown; rows: Structure; terminals: ReturnType<typeof terminalRows>;
  }>();

  private recoverBindings(previous: WorldSnapshot, next: WorldSnapshot, rows: Structure,
    terminals: ReturnType<typeof terminalRows>) {
    const available = new Set(next.docs.filter(doc => readable(next, doc)).map(doc => doc.machine));
    const peerId = (world: WorldSnapshot, machine: string | null) => {
      const raw = world.machines.find(m => m.name === machine)?.raw;
      return record(raw) ? raw.id : undefined;
    };
    for (const doc of previous.docs) {
      const { machine } = doc;
      if (available.has(machine) || !readable(previous, doc)) continue;
      this.interrupted.set(machine, {
        coreId: previous.coreId, peerId: peerId(previous, machine),
        rows: {
          spaces: rows.spaces.filter(r => r.machine === machine),
          tabs: rows.tabs.filter(r => r.machine === machine),
          panes: rows.panes.filter(r => r.machine === machine),
        },
        terminals: terminals.filter(t => t.machine === machine),
      });
    }
    for (const [machine, prior] of this.interrupted) {
      if (!next.connected) continue;
      if (prior.coreId !== next.coreId || (machine !== null && !next.machines.some(m => m.name === machine))) {
        this.interrupted.delete(machine);
        continue;
      }
      if (!available.has(machine)) continue;
      this.interrupted.delete(machine);
      if (prior.peerId !== peerId(next, machine)) continue;
      for (const scope of ['spaces', 'tabs', 'panes'] as const) {
        for (const row of prior.rows[scope]) rows[scope].push({ ...row, stale: true });
      }
      for (const row of prior.terminals) terminals.push({ ...row, stale: true });
    }
  }

  private onWorld(next: WorldSnapshot) {
    const previous = this.previous;
    this.previous = next;
    this.metadata.reconcile(next);
    const previousRows = structure({ ...previous, docs: previous.docs.filter(doc => readable(previous, doc)) }, true);
    const previousTerminals = terminalRows(previous, previousRows.panes).filter(row => !row.stale);
    this.recoverBindings(previous, next, previousRows, previousTerminals);
    const currentRows = structure(next, true);
    for (const scope of ['spaces', 'tabs', 'panes'] as const) {
      const family = scope.slice(0, -1);
      const key = (row: Resource) => JSON.stringify([row.machine, row.spaceId, row.tabId, row.paneId]);
      const oldRows = new Map(previousRows[scope].map((row) => [key(row), row]));
      const newRows = new Map(currentRows[scope].map((row) => [key(row), row]));
      for (const [id, row] of newRows) {
        const old = oldRows.get(id);
        if (!row.stale && (!old || JSON.stringify(old) !== JSON.stringify(row))) this.publish(`${family}.${old ? 'changed' : 'created'}`, row);
      }
      for (const [id, row] of oldRows) {
        const doc = next.docs.find((item) => item.machine === row.machine);
        if (!newRows.has(id) && doc && readable(next, doc))
          this.publish(`${family}.closed`, { ...row, stale: false });
      }
    }
    const machines = new Map(machineRows(previous).map(row => [row.machine, row]));
    for (const row of machineRows(next)) {
      if (JSON.stringify(machines.get(row.machine)) !== JSON.stringify(row)) this.publish('machine.connectivity', row);
      machines.delete(row.machine);
    }
    for (const machine of machines.keys()) this.publish('machine.connectivity', { machine, connected: false, removed: true });
    const binding = (row: ReturnType<typeof terminalRows>[number]) =>
      JSON.stringify([row.terminal, row.spaceId, row.tabId, row.paneId]);
    const before = new Map(previousTerminals.map(row => [binding(row), row]));
    for (const row of terminalRows(next, currentRows.panes)) {
      const key = binding(row);
      const prior = before.get(key);
      before.delete(key);
      if (row.stale || JSON.stringify(prior) === JSON.stringify(row)) continue;
      this.publish('terminal.state', row);
      if (prior?.harness || row.harness) this.publish('agent.changed', row);
    }
    for (const prior of before.values()) {
      const doc = next.docs.find(item => item.machine === prior.machine);
      if (!doc || !readable(next, doc)) continue;
      const removed = { ...prior, removed: true, state: null, status: null, harness: null, stale: false };
      this.publish('terminal.state', removed);
      if (prior.harness) this.publish('agent.changed', removed);
    }
    this.events.emit('presence');
    this.events.emit('output', null);
  }

  localChange(event: 'view.changed' | 'provider.changed', data: Params) {
    this.publish(event, data);
  }

  private async prepareTransfer(world: WorldSnapshot, source: Target, p: Params, context: Context) {
    const origin = terminalIdentity(world, source);
    const rows = structure(world);
    const machine = source.machine;
    const invalid = () => { throw new AutomationError('invalid_params', 'Invalid pane transfer destination'); };
    const inspect = async (target: Target) => {
      const info = await this.renderer({ method: 'pane.transfer', target, params: {} }, context.signal);
      if (!record(info) || typeof info.zoomed !== 'boolean')
        throw new AutomationError('unavailable', 'Tab state unavailable');
      if (info.zoomed) throw new AutomationError('unavailable', 'Unzoom the Tab before transferring a pane');
      return info.paneId;
    };
    let destination: Parameters<WorldService['transferPane']>[1];
    let verify = () => checkTerminal(this.world.getSnapshot(), source, origin);
    if (p.destination === 'tab') {
      if (!p.targetTabId || !p.direction || p.tabName !== undefined || p.spaceName !== undefined) return invalid();
      const tabs = rows.tabs.filter(t => t.machine === machine && t.tabId === p.targetTabId &&
        (!p.targetSpaceId || t.spaceId === p.targetSpaceId));
      const tab = tabs[0];
      if (!tab) throw new AutomationError('target_gone', 'Destination Tab is missing');
      if (tabs.length > 1) throw new AutomationError('ambiguous_target', 'Specify the destination Space');
      if (tab.spaceId === source.spaceId && tab.tabId === source.tabId)
        throw new AutomationError('invalid_params', 'Use pane.move within a Tab');
      const selected = await inspect(tab);
      const anchor = rows.panes.find(t => t.machine === machine && t.spaceId === tab.spaceId &&
        t.tabId === tab.tabId && t.paneId === (p.targetPaneId ?? selected));
      if (!anchor) throw new AutomationError('target_gone', 'Transfer destination is missing');
      const identity = terminalIdentity(world, anchor);
      verify = () => {
        const current = this.world.getSnapshot();
        checkTerminal(current, source, origin);
        checkTerminal(current, anchor, identity);
      };
      destination = { kind: 'tab', anchor, direction: p.direction as 'right' | 'down', ratio: p.ratio as number | undefined };
    } else {
      if (p.targetTabId || p.targetPaneId || p.direction || p.ratio !== undefined) return invalid();
      const tabName = String(p.tabName ?? '');
      if (p.destination === 'new_space') {
        if (p.targetSpaceId) return invalid();
        destination = { kind: 'new_space', tabName, spaceName: String(p.spaceName ?? '') };
      } else {
        if (p.spaceName !== undefined) return invalid();
        destination = { kind: 'new_tab', spaceId: String(p.targetSpaceId ?? source.spaceId), tabName };
      }
    }
    await inspect(source);
    return { destination, verify };
  }

  private async local(context: Context, arrangement = false): Promise<Params | null> {
    const result = await this.renderer({ method: 'selection', params: arrangement ? { arrangement } : {} }, context.signal).catch(() => null);
    return record(result) ? result : null;
  }

  private async snapshot(context: Context) {
    // Capture the public world and watermark before renderer IPC. Advancing
    // the watermark after IPC would discard queued provider and view changes.
    const world = this.world.getSnapshot();
    const rows = structure(world);
    rows.spaces = rows.spaces.map(space => this.metadata.decorate(space));
    rows.panes = rows.panes.map(pane => this.metadata.decorate(pane));
    const snapshot = {
      instance: this.instance(), seq: this.sequence, connected: world.connected,
      machines: machineRows(world),
      docs: world.docs.map((doc) => ({ machine: doc.machine, stale: !readable(world, doc),
        spaces: doc.spaces.map((space) => ({ id: space.id, name: space.name, cwd: space.folder,
          tabs: space.tabs.map((tab) => ({ id: tab.id, name: tab.name, root: publicTree(tab.root) })) })) })),
      ...rows, terminals: terminalRows(world, rows.panes),
    };
    return { ...snapshot, local: await this.local(context, true) };
  }

  private async context(context: Context) {
    const rows = structure(this.world.getSnapshot());
    let caller: Resource | null = null;
    let callerStatus = 'absent';
    try {
      caller = this.caller(rows, context.caller);
      if (caller) callerStatus = 'verified';
    } catch { callerStatus = 'stale'; }
    return { instance: this.instance(), caller, callerStatus, focused: await this.local(context) };
  }

  private async capabilities(context: Context) {
    const [commands, paneInput, pluginPane, agentView] = await Promise.all([
      this.renderer({ method: 'command.list', params: {} }, context.signal).catch(() => null),
      this.renderer({ method: 'pane.input.available', params: {} }, context.signal).catch(() => false),
      this.renderer({ method: 'plugin.pane.available', params: {} }, context.signal).catch(() => false),
      this.renderer({ method: 'agent.view.available', params: {} }, context.signal).catch(() => false),
    ]);
    const connected = this.world.getSnapshot().connected;
    const providers = new Set(Array.isArray(commands) ? commands.flatMap((item) => record(item) && typeof item.owner === 'string' ? [item.owner] : []) : []);
    return {
      live: true, version: protocol, connected, commands, providers: ['kernel', ...providers],
      parity,
      methods: Object.fromEntries(Object.entries(methods).map(([name, descriptor]) => {
        let reason: string | undefined;
        if (descriptor.owner !== 'kernel' && commands === null) reason = 'renderer_unavailable';
        else if (name.startsWith('plugin.pane.') && pluginPane !== true) reason = 'layout_panel_unavailable';
        else if (name === 'pane.input.set' && paneInput !== true) reason = 'layout_input_unavailable';
        else if (name.startsWith('agent.view.')) reason = agentView === true ? undefined : 'layout_view_unavailable';
        else if ((name.startsWith('agent.') || name.startsWith('integration.')) && !providers.has('harness-support')) reason = 'harness_provider_unavailable';
        else if (name === 'agent.prompt') reason = 'guarded_prompt_transport_unavailable';
        else if (name === 'agent.send_keys') reason = 'guarded_agent_keys_transport_unavailable';
        else if (Object.hasOwn(providerMethods, name) && !providerBinding(commands, name)) reason = 'provider_unavailable';
        else if (!connected && (descriptor.effect === 'shared' || descriptor.effect === 'input')) reason = 'core_disconnected';
        return [name, { ...descriptor, available: !reason, reason }];
      })),
      events: ['session.snapshot', 'space.created', 'space.changed', 'space.metadata_updated', 'space.closed', 'tab.created', 'tab.changed',
        'tab.closed', 'pane.created', 'pane.changed', 'pane.metadata_updated', 'pane.closed', 'terminal.state', 'agent.changed', 'machine.connectivity', 'view.changed', 'provider.changed'],
    };
  }

  private caller(rows: Structure, caller: Caller): Resource | null {
    if (!caller.paneId && !caller.terminal) return null;
    const pane = rows.panes.find((item) => item.machine === null && !item.stale &&
      item.paneId === caller.paneId && item.terminal === caller.terminal);
    if (!pane) throw new AutomationError('target_gone', 'Calling Pane no longer matches its terminal');
    return pane;
  }

  private async resolve(target: NonNullable<(typeof methods)[Method]['target']>, params: Params, context: Context, destructive: boolean): Promise<Resource> {
    if (typeof params.agent === 'string') {
      if (target !== 'pane' || params.paneId !== undefined || params.current || params.focused)
        throw new AutomationError('invalid_params', 'Choose either an agent name or a pane selector');
      const entries = await this.renderer({ method: 'command.invoke', params: {
        owner: 'harness-support', command: 'agent.list', args: {},
      } }, context.signal);
      const named = Array.isArray(entries) && entries.filter(agent => agent.name === params.agent && matches(agent, params));
      if (!named || !named.length) throw new AutomationError('target_gone', 'No matching agent name');
      if (named.length !== 1) throw new AutomationError('ambiguous_target', 'Ambiguous agent name');
      const entry = named[0];
      if (!entry.fresh) throw new AutomationError('unavailable', 'Agent report is no longer fresh');
      const pinned = { machine: entry.machine, spaceId: entry.spaceId, tabId: entry.tabId, paneId: entry.paneId };
      const pane = structure(this.world.getSnapshot()).panes.find(p => matches(p, pinned) && p.terminal === entry.terminal);
      if (!pane || pane.stale) throw new AutomationError('target_gone', 'Named agent placement changed');
      this.agentGuard(pane, this.world.getSnapshot()).report(named);
      return pane;
    }
    const rows = structure(this.world.getSnapshot());
    const key = `${target}Id` as 'spaceId' | 'tabId' | 'paneId';
    const explicit = params[key] !== undefined;
    if (Number(explicit) + Number(params.current === true) + Number(params.focused === true) > 1) {
      throw new AutomationError('invalid_params', 'Target ID, current and focused selectors are mutually exclusive');
    }
    if (destructive && !explicit && !params.current && !params.focused) {
      throw new AutomationError('invalid_params', 'Close requires an explicit target selector');
    }
    let inherited: Params = {};
    if (!explicit && params.focused !== true) {
      const caller = this.caller(rows, context.caller);
      if (caller) inherited = { [key]: caller[key], machine: caller.machine };
      else if (params.current) throw new AutomationError('target_gone', 'There is no calling Pane');
    }
    if (!explicit && inherited[key] === undefined) {
      const local = await this.local(context);
      if (!local?.[key]) throw new AutomationError('target_gone', 'There is no selected target');
      inherited = { [key]: local[key], machine: local.machine };
    }
    const group = rows[`${target}s`];
    const found = group.filter((row) => matches(row, { ...params, ...inherited }) && matches(row, params));
    if (found.length > 1) throw new AutomationError('ambiguous_target', 'Target ID matches more than one machine or parent');
    const [entry] = found;
    if (!entry) throw new AutomationError('target_gone', 'Target does not exist under the supplied parents');
    if (entry.stale) throw new AutomationError('unavailable', 'Target machine data is stale', undefined, true);
    return entry;
  }

  private awaitEvent(context: Context, params: Params, subscribe: boolean): Promise<unknown> {
    const presence = typeof params.present === 'boolean';
    if (presence && (params.family !== undefined || (!params.paneId && !params.tabId && !params.spaceId))) {
      throw new AutomationError('invalid_params', 'Presence waits require a resource ID and no event family');
    }
    return new Promise((resolve, reject) => {
      const seen: Change[] = [];
      let ready = !subscribe;
      let stopped = false;
      let bytes = 0;
      const stop = () => {
        stopped = true;
        this.events.off('change', receive);
        this.events.off('presence', evaluate);
        context.signal.removeEventListener('abort', cancel);
      };
      const cancel = () => { stop(); reject(new AutomationError('cancelled', 'Event observation cancelled')); };
      const evaluate = () => {
        const world = this.world.getSnapshot();
        const docs = world.docs.filter((doc) => !Object.hasOwn(params, 'machine') || doc.machine === params.machine);
        if (!world.connected || !docs.length || docs.some((doc) => doc.error)) return;
        if (params.present === false && world.machines.some(m =>
          (!Object.hasOwn(params, 'machine') || m.name === params.machine) &&
          (!m.connected || !docs.some(doc => doc.machine === m.name)))) return;
        const rows = structure(world);
        const selected = params.paneId ? rows.panes : params.tabId ? rows.tabs : rows.spaces;
        const found = selected.filter((row) => !row.stale && matches(row, params));
        if (found.length > 1) { stop(); reject(new AutomationError('ambiguous_target', 'Presence target matches multiple resources')); }
        else if (Boolean(found.length) === params.present) {
          stop();
          resolve({ seq: this.sequence, present: params.present, target: found[0] ?? null });
        }
      };
      const receive = (change: Change) => {
        if (typeof params.family === 'string' && change.event !== params.family && !change.event.startsWith(`${params.family}.`)) return;
        if (!matches(change.data as Target, params)) return;
        if (!subscribe) { stop(); resolve(change); return; }
        if (ready) { context.emit(change.event, change.seq, change.data); return; }
        bytes += Buffer.byteLength(JSON.stringify(change));
        if (seen.length >= 256 || bytes > 1024 * 1024) {
          stop();
          reject(new AutomationError('events_lost', 'Too many events arrived while taking the snapshot'));
        } else seen.push(change);
      };
      context.signal.addEventListener('abort', cancel, { once: true });
      if (presence) this.events.on('presence', evaluate);
      else this.events.on('change', receive);
      if (context.signal.aborted) return cancel();
      if (presence) { evaluate(); return; }
      if (subscribe) void this.snapshot(context).then((snapshot) => {
        if (stopped || context.signal.aborted) return;
        context.emit('session.snapshot', snapshot.seq, snapshot);
        ready = true;
        for (const change of seen) if (change.seq > snapshot.seq) context.emit(change.event, change.seq, change.data);
      }, (error) => { stop(); reject(error); });
    });
  }

  private agentGuard(target: Resource, start: WorldSnapshot, allowScreen = false) {
    const identity = agentIdentity(start, target, allowScreen);
    if (!identity) throw new AutomationError('unavailable', 'Target has no live program report');
    const validateTarget = (world: WorldSnapshot) => {
      checkAgent(world, target, identity);
      if (!structure(world).panes.some(p => !p.stale && p.machine === target.machine && p.spaceId === target.spaceId &&
            p.tabId === target.tabId && p.paneId === target.paneId && p.terminal === target.terminal))
        throw new AutomationError('target_gone', 'The original agent or its placement changed');
      return world.terminals.find(item => item.address === target.terminal)!;
    };
    const report = (entries: unknown) => {
      const entry = Array.isArray(entries) && entries.find(item => item.machine === target.machine &&
        item.spaceId === target.spaceId && item.tabId === target.tabId && item.paneId === target.paneId &&
        item.terminal === target.terminal);
      if (identity.foregroundPid !== undefined) {
        if (entry?.source !== 'screen') throw new AutomationError('unavailable', 'No current agent detection');
        if (entry.coreId !== identity.coreId || entry.peerId !== (identity.peerId ?? null) ||
            entry.terminalCreatedMs !== identity.terminalCreatedMs || entry.pid !== identity.pid ||
            entry.foregroundPid !== identity.foregroundPid)
          throw new AutomationError('target_gone', 'Screen detection belongs to another process');
        return entry;
      }
      if (!entry?.fresh) throw new AutomationError('unavailable', 'Agent report is no longer fresh');
      if (!nativeOrigin(entry, identity))
        throw new AutomationError('target_gone', 'Agent report belongs to another terminal or harness');
      return entry;
    };
    return { validateTarget, report, identity };
  }

  private async waitAgent(target: Resource, params: Params, context: Context, start: WorldSnapshot) {
    const { validateTarget, report } = this.agentGuard(target, start);
    const states = Array.isArray(params.until) && params.until.length ? params.until : ['idle', 'done', 'blocked', 'error'];
    const { signal } = context;
    // Subscribe before reading the provider. Never overlap renderer requests or miss a change during a read.
    let dirty = true;
    let wake: (() => void) | undefined;
    let failure: unknown;
    const check = (world: WorldSnapshot) => {
      try { validateTarget(world); } catch (error) { failure = error; }
      dirty = true;
      wake?.();
    };
    const cancel = () => wake?.();
    this.world.on('snapshot', check);
    signal.addEventListener('abort', cancel);
    try {
      for (;;) {
        if (!dirty && !signal.aborted) await new Promise<void>(resolve => { wake = resolve; });
        wake = undefined;
        signal.throwIfAborted();
        if (failure) throw failure;
        dirty = false;
        validateTarget(this.world.getSnapshot());
        const entries = await this.renderer({ method: 'command.invoke', params: {
          owner: 'harness-support', command: 'agent.list', args: { machine: target.machine },
        } }, signal);
        signal.throwIfAborted();
        if (failure) throw failure;
        const terminal = validateTarget(this.world.getSnapshot());
        const entry = report(entries);
        if (params.agent !== undefined && entry.name !== params.agent)
          throw new AutomationError('target_gone', 'Agent name changed');
        if (currentReport(entry, terminal) && states.includes(entry.state)) return entry;
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      this.world.off('snapshot', check);
    }
  }

  private async read(target: Resource, params: Params, context: Context, agent?: AgentIdentity): Promise<Params> {
    if (params.source === 'visible') return await this.renderer({ method: 'pane.read', target, params, agent }, context.signal) as Params;
    return await this.world.automationTerminal(target, 'read', Number(params.lines ?? 50), context.signal, context.started) as Params;
  }

  private waitOutput(target: Resource, params: Params, context: Context) {
    const original = terminalIdentity(this.world.getSnapshot(), target);
    return new Promise((resolve, reject) => {
      let running = false;
      let done = false;
      let again = false;
      const cleanup = () => {
        done = true;
        clearInterval(timer);
        this.events.off('output', check);
        context.signal.removeEventListener('abort', cancel);
      };
      const cancel = () => { cleanup(); reject(new AutomationError('cancelled', 'Output wait cancelled')); };
      const current = () => {
        if (done) return false;
        try {
          checkTerminal(this.world.getSnapshot(), target, original);
          return true;
        } catch (error) {
          cleanup();
          reject(error);
          return false;
        }
      };
      const check = (address: string | null = null) => {
        if (done || (address && address !== target.terminal)) return;
        if (!address && !current()) return;
        if (running) { again = true; return; }
        running = true;
        void this.read(target, params, context).then((result) => {
          if (!current()) return;
          if (typeof result.text === 'string') {
            const offset = result.text.indexOf(String(params.match));
            if (offset >= 0) {
              cleanup();
              resolve({ terminal: target.terminal, source: result.source, excerpt: result.text.slice(Math.max(0, offset - 120), offset + String(params.match).length + 120) });
            }
          }
        }, (error) => {
          if (!current()) return;
          cleanup();
          // Core can report the loss before the next world snapshot.
          const kind = record(error) && record(error.rpc) && record(error.rpc.data) && error.rpc.data.kind;
          if (kind === 'not_found' || kind === 'finished')
            reject(new AutomationError('target_gone', 'Output terminal closed'));
          else if (kind === 'unavailable')
            reject(new AutomationError('unavailable', 'Output source is unavailable', undefined, true));
          else reject(error);
        }).finally(() => {
          running = false;
          if (again && !done && !context.signal.aborted) { again = false; check(); }
        });
      };
      const timer = setInterval(check, 250);
      this.events.on('output', check);
      context.signal.addEventListener('abort', cancel, { once: true });
      if (context.signal.aborted) cancel();
      else check();
    });
  }

  dispatch: AutomationDispatch = async (method, params, context) => {
    const world = this.world.getSnapshot();
    const descriptor = methods[method];
    if (method === 'mod.repair' || method === 'plugin.link' || method === 'plugin.unlink' || method.startsWith('window.') || method.startsWith('client.window_title.')) {
      if (descriptor.effect !== 'read') context.started();
      return this.host(method, params);
    }
    switch (method) {
      case 'ping': return { instance: this.instance(), connected: world.connected };
      case 'api.schema':
      case 'capabilities': return this.capabilities(context);
      case 'context': return this.context(context);
      case 'doctor': {
        const status = await this.context(context);
        const capabilities = await this.capabilities(context);
        return { live: true, instance: status.instance, connected: capabilities.connected, callerStatus: status.callerStatus,
          providers: capabilities.providers, startup: this.host(method, params) };
      }
      case 'mod.guide': return {
        ...this.host(method, params) as Params,
        live: true,
        ui: await this.renderer({ method: 'ui.inspect', params: {} }, context.signal).catch(() => null),
      };
      case 'session.snapshot': return this.snapshot(context);
      case 'events.wait': return this.awaitEvent(context, params, false);
      case 'events.subscribe': return this.awaitEvent(context, params, true);
      case 'space.list': return structure(world).spaces.filter((row) => matches(row, params)).map(row => this.metadata.decorate(row));
      case 'tab.list': return structure(world).tabs.filter((row) => matches(row, params));
      case 'pane.list': return structure(world).panes.filter((row) => matches(row, params)).map(row => this.metadata.decorate(row));
    }
    const commandTarget = (method === 'command.invoke' || method === 'plugin.action.invoke') && record(params.target)
      ? params.target : undefined;
    const scope = descriptor.target ?? (commandTarget?.paneId ? 'pane' : commandTarget?.tabId ? 'tab' : commandTarget?.spaceId ? 'space' : null);
    if (commandTarget && !scope) throw new AutomationError('invalid_params', 'Command target requires an explicit resource ID');
    // Metadata uses agent as a presentation guard. Resolve only the explicit pane.
    const selector = method === 'pane.report_metadata' ? { ...params, agent: undefined } : commandTarget ?? params;
    const target = scope ? await this.resolve(scope, selector, context, method.endsWith('.close')) : undefined;
    context.signal.throwIfAborted();
    if (method === 'space.report_metadata' || method === 'pane.report_metadata') {
      const current = this.world.getSnapshot();
      if (method === 'pane.report_metadata') checkTerminal(current, target!, terminalIdentity(world, target!));
      this.metadata.report(current, target!, params);
      return { ok: true };
    }
    if (method === 'space.get' || method === 'pane.get' || method === 'pane.current') return this.metadata.decorate(target!);
    if (method === 'tab.get') return target;
    if (method === 'pane.process_info')
      return this.world.automationTerminal(target!, 'process', 0, context.signal, context.started);
    if (method === 'notification.show') {
      const title = notificationText(String(params.title), 80);
      if (!title) throw new AutomationError('invalid_params', 'Notification title is empty');
      const note = { id: randomUUID(), title, body: notificationText(String(params.body ?? ''), 240),
        position: params.position ?? 'bottom-right',
        ...(params.sound === 'done' || params.sound === 'request' ? { category: params.sound === 'done' ? 'done' : 'blocked' } : {}) };
      context.started();
      const result = await this.renderer({ method, params: note }, context.signal);
      if (record(result) && result.shown === true && note.category) this.host(method, note);
      return result;
    }
    if (method === 'pane.edit_scrollback') {
      const text = await this.renderer({ method, params, target }, context.signal);
      if (typeof text !== 'string') throw new AutomationError('unavailable', 'Terminal history is unavailable');
      return openScrollback(text, context.signal, () => context.started());
    }
    if (method === 'pane.read') return this.read(target!, params, context);
    if (method === 'pane.wait_for_output') return this.waitOutput(target!, params, context);
    if (method === 'agent.send_keys') {
      throw new AutomationError('unavailable', 'Stock core cannot bind keys to an agent session', {
        reason: 'guarded_agent_keys_transport_unavailable', stage: 'preflight', inputWritten: false,
      });
    }
    if (descriptor.owner === 'renderer') {
      if (descriptor.effect !== 'read') context.started();
      return this.renderer({ method, params, target }, context.signal);
    }
    if (descriptor.owner === 'provider') {
      if (method === 'agent.wait') return this.waitAgent(target!, params, context, world);
      if (method === 'agent.prompt') {
        const result = await this.renderer({ method: 'command.invoke', target, params: {
          owner: 'harness-support', command: 'agent.prompt.capability',
          args: { sessionId: params.sessionId, platform: target?.machine === null ? process.platform : 'unknown' },
        } }, context.signal);
        const details: Params = { ...(record(result) ? result : {}), stage: 'preflight', inputWritten: false };
        if (details.reason === 'blocked') throw new AutomationError('blocked', 'Resolve the agent dialog before sending a prompt', details);
        if (details.reason === 'target_gone') throw new AutomationError('target_gone', 'The agent session was replaced', details);
        throw new AutomationError('unavailable', 'Guarded agent prompt delivery is unavailable for this target', details);
      }
      if (method === 'integration.list') {
        return this.renderer({ method: 'command.invoke', params: {
          owner: 'harness-support', command: method, args: { machine: params.machine ?? null, platform: process.platform },
        } }, context.signal);
      }
      if (method.startsWith('agent.')) {
        const allowScreen = !params.agent && ['agent.get', 'agent.explain', 'agent.read', 'agent.focus'].includes(method);
        const guard = target ? this.agentGuard(target, world, allowScreen) : undefined;
        const scoped = target ? { machine: target.machine } : Object.hasOwn(params, 'machine') ? { machine: params.machine } : {};
        const entries = await this.renderer({ method: 'command.invoke', params: {
          owner: 'harness-support', command: 'agent.list', args: scoped,
        } }, context.signal);
        if (method === 'agent.list') {
          if (!Array.isArray(entries)) throw new AutomationError('invalid_result', 'Missing agent list');
          const latest = this.world.getSnapshot();
          const panes = structure(latest).panes;
          return entries.map(entry => {
            if (!entry.fresh) return entry;
            const pane = panes.find(p => !p.stale && p.machine === entry.machine && p.spaceId === entry.spaceId &&
              p.tabId === entry.tabId && p.paneId === entry.paneId && p.terminal === entry.terminal);
            const identity = pane && agentIdentity(latest, pane);
            const terminal = latest.terminals.find(t => t.address === entry.terminal);
            return identity && terminal && nativeOrigin(entry, identity) && currentReport(entry, terminal)
              ? entry : { ...entry, fresh: false };
          });
        }
        if (!guard || !target) throw new AutomationError('target_gone', 'Agent target is unavailable');
        const terminal = guard.validateTarget(this.world.getSnapshot());
        const entry = guard.report(entries);
        if (params.agent !== undefined && entry.name !== params.agent)
          throw new AutomationError('target_gone', 'Agent name changed');
        if (guard.identity.foregroundPid === undefined && !currentReport(entry, terminal)) throw new AutomationError('unavailable', 'Agent state changed during the request');
        if (method === 'agent.get' || method === 'agent.explain') return entry;
        if (method === 'agent.rename') {
          context.signal.throwIfAborted();
          context.started();
          const result = await this.renderer({ method: 'command.invoke', target, agent: guard.identity, params: {
            owner: 'harness-support', command: method, args: { name: params.name, expectedName: entry.name ?? null },
          } }, context.signal);
          guard.validateTarget(this.world.getSnapshot());
          if (!record(result)) throw new AutomationError('invalid_result', 'Missing renamed agent');
          if (typeof result.error === 'string') throw new AutomationError(result.error, 'Could not name the reported agent');
          return guard.report([result]);
        }
        if (method === 'agent.read') {
          const output = await this.read(target, params, context, guard.identity);
          guard.validateTarget(this.world.getSnapshot());
          return output;
        }
        context.started();
        return this.renderer({ method: 'pane.focus', params: {}, target, agent: guard.identity }, context.signal);
      }
      const commands = await this.renderer({ method: 'command.list', params: {} }, context.signal);
      const provider = providerBinding(commands, method);
      if (!provider) throw new AutomationError('unavailable', 'No unique enabled provider for this method');
      const { machine, ...args } = params;
      if (typeof machine === 'string') {
        if (!provider.remote) throw new AutomationError('unavailable', 'Provider supports local operation only');
        if (!world.connected || !world.machines.some((entry) => entry.name === machine && entry.connected)) {
          throw new AutomationError('unavailable', 'Selected provider machine is unavailable');
        }
        args.machine = machine;
      }
      if (descriptor.effect !== 'read') context.started();
      const result = await this.renderer({ method: 'command.invoke', params: { owner: provider.owner, command: provider.id, args } }, context.signal);
      if (record(result) && typeof result.error === 'string') {
        throw new AutomationError(result.error, 'Provider operation failed');
      }
      if (method === 'release_notes.dismiss' || method === 'product_announcement.dismiss') {
        if (!record(result) || result.dismissed !== true)
          throw new AutomationError('invalid_result', 'The provider did not confirm dismissal');
        return { dismissed: true };
      }
      return typeof provider.resultKey === 'string' && record(result) ? result[provider.resultKey] : result;
    }
    if (descriptor.effect === 'input') {
      let value = params.keys ?? params.text ?? params.bytes;
      if (method === 'pane.send_input') {
        const bytes = Buffer.from(String(value), 'base64');
        if (bytes.toString('base64') !== value) throw new AutomationError('invalid_params', 'Invalid canonical base64');
        value = bytes;
      } else if (method === 'pane.send_text') {
        validate(literalTerminalText, params.text, 'params.text');
        value = Buffer.from(String(params.text), 'utf8');
      }
      const operation = method === 'pane.send_keys' ? 'keys' : method === 'pane.run' ? 'run' : 'input';
      return this.world.automationTerminal(target!, operation, value as string | string[] | Buffer, context.signal, context.started);
    }
    const machine = target ? target.machine : (Object.hasOwn(params, 'machine') ? params.machine : this.caller(structure(world), context.caller)?.machine) ?? null;
    if (!world.connected || (machine !== null && !world.machines.some((entry) => entry.name === machine && entry.connected))) {
      throw new AutomationError('unavailable', 'Selected machine is unavailable');
    }
    let source;
    if (!params.cwd && (method === 'space.create' || method === 'tab.create')) {
      const rows = structure(world);
      const local = params.focused === true ? await this.local(context) : null;
      const pane = local ? rows.panes.find(p => p.machine === local.machine && p.spaceId === local.spaceId &&
        p.tabId === local.tabId && p.paneId === local.paneId) :
        rows.panes.find(p => p.machine === null && p.paneId === context.caller.paneId && p.terminal === context.caller.terminal);
      if (pane?.terminal && pane.machine === machine && (!target || pane.spaceId === target.spaceId)) {
        source = { spaceId: pane.spaceId, tabId: pane.tabId, paneId: pane.paneId, address: pane.terminal };
      }
    }
    const epoch = params.focus === true ? (await this.local(context))?.epoch : undefined;
    const transfer = method === 'pane.transfer' ? await this.prepareTransfer(world, target!, params, context) : null;
    context.signal.throwIfAborted();
    context.started();
    const action = method === 'space.create' ? 'space.new' : method === 'tab.create' ? 'tab.new' : method;
    const closing = method.endsWith('.close') && target
      ? world.docs.find(doc => doc.machine === target.machine)?.spaces.find(space => space.id === target.spaceId)
      : undefined;
    if (method.endsWith('.close') && !closing) throw new AutomationError('target_gone', 'Close target disappeared');
    const guard = closing && target ? closeTarget(target.machine, closing, target.tabId, target.paneId) : {};
    const binding = target ? { spaceId: target.spaceId, tabId: target.tabId, paneId: target.paneId, terminal: target.terminal } : {};
    const result = transfer ? await this.world.transferPane(target!, transfer.destination, context.signal, transfer.verify)
      : await this.world.action(action, { ...params, ...binding, machine, folder: params.cwd, source,
      automationSignal: context.signal, ...guard });
    if (!record(result)) return result;
    if (Array.isArray(result.cleanupFailures) && result.cleanupFailures.length) {
      throw new AutomationError('partial_effect', 'Shared structure was removed but some terminals could not be closed', result);
    }
    if (['space.create', 'tab.create', 'pane.split', 'pane.transfer'].includes(method)) {
      const created = { ...result, machine, terminal: record(result.terminal) ? result.terminal.address : null };
      let focused = false;
      let focusReason = 'background';
      if (params.focus === true) {
        focusReason = 'renderer_unavailable';
        if (epoch !== undefined && !context.signal.aborted) {
          const reply = await this.renderer({ method: 'pane.focus', params: { epoch }, target: created as Target }, context.signal).catch(() => null);
          if (record(reply)) { focused = reply.focused === true; focusReason = String(reply.reason ?? 'selected'); }
        }
      }
      return { ...created, focused, focusReason };
    }
    return result;
  };
}
