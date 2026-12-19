import type { TerminalPresentation, WorldSnapshot } from '@plug/sdk';
import { record, type Params, type Target } from '../shared/automation';
import { AutomationError } from '../shared/automation-error';

interface Token { value: string; expires?: number }
interface Presentation {
  fields: Map<string, { value: string; order: number }>;
  agent?: string;
  expires?: number;
}
const clean = (text: unknown) => typeof text === 'string'
  ? Array.from(text.trim().replace(/\p{Cc}/gu, '')).slice(0, 80).join('').trim() : '';

function agentName(label: unknown) {
  return typeof label === 'string' ? label.trim().toLowerCase() || undefined : undefined;
}

function panePatch(params: Params) {
  if (params.agent !== undefined && !agentName(params.agent))
    throw new AutomationError('invalid_params', 'Agent label cannot be blank');
  const fields = new Map<string, string>();
  const clear = new Set<string>();
  for (const [name, flag] of [['title', 'clearTitle'], ['displayAgent', 'clearDisplayAgent'], ['stateLabels', 'clearStateLabels']] as const) {
    if (!params[flag]) continue;
    if (params[name] !== undefined) throw new AutomationError('invalid_params', 'Cannot set and clear the same field');
    clear.add(name);
  }
  for (const name of ['title', 'displayAgent']) {
    const value = clean(params[name]);
    if (value) fields.set(name, value);
  }
  for (const [key, raw] of Object.entries(params.stateLabels ?? {})) {
    const state = key.trim().toLowerCase();
    if (!['idle', 'working', 'blocked', 'done', 'unknown'].includes(state))
      throw new AutomationError('invalid_params', 'Unknown state label');
    const value = clean(raw);
    if (value) fields.set('stateLabels.' + state, value);
  }
  if (params.appliesToSource !== undefined)
    throw new AutomationError('unavailable', 'Core does not expose the active hook source');
  return fields.size || clear.size ? { fields, clear } : undefined;
}

interface Entry {
  created?: number;
  agent?: string;
  presentation: Map<string, Presentation>;
  target: Target;
  core?: string | null;
  peer: unknown;
  sequences: Map<string, number>;
  tokens: Map<string, Token>;
  timer?: NodeJS.Timeout;
}

const key = ({ machine, spaceId, terminal }: Partial<Target>) =>
  JSON.stringify([machine, terminal ? 'terminal' : 'space', terminal ?? spaceId]);
const peerId = (world: WorldSnapshot, machine: string | null) => {
  const raw = world.machines.find(m => m.name === machine)?.raw;
  return record(raw) ? raw.id : undefined;
};

// Local presentation data. Keep sequence watermarks after the last token expires.
export class AutomationMetadata {
  private order = 0;
  private lastAgents = new Map<string, string>();
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly publish: (target: Target, data: Params) => void) {}

  decorate<T extends Target>(row: T) {
    if (row.paneId && !row.terminal) return row;
    const entry = this.entries.get(key(row));
    return entry ? { ...row, ...this.values(entry) } : row;
  }

  presentedWorld(world: WorldSnapshot): WorldSnapshot {
    if (!this.entries.size) return world;
    const terminals = world.terminals.map(row => {
      const entry = this.entries.get(key({ machine: row.machine, terminal: row.address }));
      if (!entry || row.state !== 'live' || entry.core !== world.coreId || entry.created !== row.created_ms ||
          entry.peer !== peerId(world, row.machine)) return row;
      const presentation = this.values(entry);
      return Object.keys(presentation).length ? { ...row, presentation } : row;
    });
    return { ...world, terminals };
  }

  private values(entry: Entry) {
    const result: TerminalPresentation = {};
    if (entry.tokens.size) result.tokens = Object.fromEntries([...entry.tokens].map(([name, token]) => [name, token.value]));
    const newest = new Map<string, { value: string; order: number }>();
    for (const source of entry.presentation.values()) {
      if (source.agent && source.agent !== entry.agent) continue;
      for (const [name, field] of source.fields)
        if (field.order > (newest.get(name)?.order ?? 0)) newest.set(name, field);
    }
    const labels: Record<string, string> = {};
    for (const [name, field] of newest) {
      if (name.startsWith('stateLabels.')) labels[name.slice('stateLabels.'.length)] = field.value;
      else if (name === 'title' || name === 'displayAgent') result[name] = field.value;
    }
    if (Object.keys(labels).length) result.stateLabels = labels;
    return result;
  }

  private notify(entry: Entry) {
    this.publish(entry.target, { tokens: {}, ...this.values(entry) });
  }

  private identity(world: WorldSnapshot, row: WorldSnapshot['terminals'][number]) {
    return JSON.stringify([world.coreId, peerId(world, row.machine), row.address, row.created_ms]);
  }

  reconcile(world: WorldSnapshot) {
    if (!world.connected) return;
    // A late hook may be the first metadata request after its agent has left.
    const agents = new Map<string, string>();
    for (const row of world.terminals) {
      if (row.state !== 'live') continue;
      const identity = this.identity(world, row);
      const name = agentName(row.status?.app) ?? this.lastAgents.get(identity);
      if (name) agents.set(identity, name);
    }
    this.lastAgents = agents;
    for (const [id, entry] of this.entries) {
      const { machine, spaceId } = entry.target;
      const doc = world.docs.find(d => d.machine === machine);
      const peer = world.machines.find(m => m.name === machine);
      if (world.coreId === entry.core) {
        if (peer && !peer.connected) continue;
        const sameMachine = machine === null || (peer && peerId(world, machine) === entry.peer);
        if (sameMachine && doc?.error) continue;
        if (sameMachine && entry.target.terminal) {
          const row = world.terminals.find(t => t.address === entry.target.terminal && t.machine === machine);
          if (row?.state === 'live' && row.created_ms === entry.created) {
            const agent = agentName(row.status?.app);
            if (entry.agent !== agent) {
              const before = this.values(entry);
              for (const [source, report] of entry.presentation) {
                if (entry.agent && (report.agent === entry.agent || source === 'herdr:' + entry.agent)) {
                  entry.presentation.delete(source);
                  entry.sequences.delete(source);
                }
              }
              entry.agent = agent;
              this.schedule(entry);
              if (JSON.stringify(before) !== JSON.stringify(this.values(entry))) this.notify(entry);
            }
            continue;
          }
          if (entry.tokens.size || entry.presentation.size) this.publish(entry.target, { tokens: {} });
        } else if (sameMachine && doc?.spaces.some(s => s.id === spaceId)) continue;
      }
      clearTimeout(entry.timer);
      this.entries.delete(id);
    }
  }

  report(world: WorldSnapshot, { machine, spaceId, terminal, paneId, tabId }: Target, params: Params) {
    const doc = world.docs.find(d => d.machine === machine);
    if (!world.connected || doc?.error || (machine !== null && !world.machines.some(m => m.name === machine && m.connected)))
      throw new AutomationError('unavailable', 'Space is disconnected or stale', undefined, true);
    if (!doc?.spaces.some(space => space.id === spaceId))
      throw new AutomationError('target_gone', 'Space closed before metadata could be applied');
    const row = paneId ? world.terminals.find(t => t.address === terminal && t.machine === machine) : undefined;
    if (paneId && (row?.state !== 'live' || !Number.isSafeInteger(row.created_ms)))
      throw new AutomationError('target_gone', 'Pane has no identifiable live terminal');
    const presentation = paneId ? panePatch(params) : undefined;
    const source = String(params.source).trim();
    const patch = Object.entries((params.tokens ?? {}) as Record<string, string | null>);
    if (!/^[a-zA-Z0-9:._-]{1,80}$/.test(source))
      throw new AutomationError('invalid_params', 'Invalid metadata source');
    if ((!patch.length && !presentation) || patch.length > 16 || patch.some(([name]) => !/^[a-zA-Z0-9_-]{1,32}$/.test(name)))
      throw new AutomationError('invalid_params', 'Supply 1 to 16 valid metadata keys');
    const exited = row && !agentName(row.status?.app) && this.lastAgents.get(this.identity(world, row));
    if (exited && (agentName(params.agent) === exited || source === 'herdr:' + exited)) return;
    const target = paneId ? { machine, spaceId, terminal, paneId, tabId } : { machine, spaceId };
    const id = key(target);
    const entry: Entry = this.entries.get(id) ?? {
      target, created: row?.created_ms, agent: agentName(row?.status?.app), presentation: new Map(),
      core: world.coreId, peer: peerId(world, machine), tokens: new Map(), sequences: new Map(),
    };
    const seq = params.seq as number | undefined;
    if (seq !== undefined && seq <= (entry.sequences.get(source) ?? -1)) return;
    const tokens = new Map(entry.tokens);
    const expires = typeof params.ttlMs === 'number' ? performance.now() + params.ttlMs : undefined;
    let changed = false;
    for (const [name, raw] of patch) {
      const value = clean(raw);
      const old = tokens.get(name);
      if (!value) {
        if (tokens.delete(name)) changed = true;
      } else if (old?.value !== value || old.expires !== expires) {
        tokens.set(name, { value, expires });
        changed = true;
      }
    }
    if (tokens.size > 32) throw new AutomationError('metadata_token_limit', 'A resource can have at most 32 tokens');
    if (seq !== undefined) {
      if (!entry.sequences.has(source) && entry.sequences.size >= 32)
        throw new AutomationError('metadata_sequence_source_limit', 'A resource can track at most 32 sequenced sources');
      entry.sequences.set(source, seq);
    }
    if (presentation) {
      const { fields, clear } = presentation;
      // A set replaces this source. An explicit clear patches the remaining fields in place.
      const prior = clear.size ? entry.presentation.get(source) : undefined;
      const next: Presentation = prior ?? { fields: new Map() };
      for (const name of next.fields.keys()) if (clear.has(name.split('.')[0]!)) next.fields.delete(name);
      for (const [name, value] of fields) next.fields.set(name, { value, order: ++this.order });
      if (typeof params.agent === 'string') next.agent = params.agent.trim().toLowerCase();
      if (fields.size || expires !== undefined) next.expires = expires;
      if (next.fields.size) entry.presentation.set(source, next);
      else entry.presentation.delete(source);
      changed = true;
    }
    this.entries.set(id, entry);
    if (!changed) return;
    entry.tokens = tokens;
    this.schedule(entry);
    this.notify(entry);
  }

  private schedule(entry: Entry) {
    clearTimeout(entry.timer);
    let next = Infinity;
    for (const token of entry.tokens.values()) next = Math.min(next, token.expires ?? Infinity);
    for (const report of entry.presentation.values()) next = Math.min(next, report.expires ?? Infinity);
    if (!Number.isFinite(next)) return;
    entry.timer = setTimeout(() => {
      const now = performance.now();
      const before = entry.tokens.size + entry.presentation.size;
      for (const [source, report] of entry.presentation) {
        if (report.expires !== undefined && report.expires <= now) entry.presentation.delete(source);
      }
      for (const [name, token] of entry.tokens) {
        if (token.expires !== undefined && token.expires <= now) entry.tokens.delete(name);
      }
      this.schedule(entry);
      if (before !== entry.tokens.size + entry.presentation.size) this.notify(entry);
    }, Math.ceil(next - performance.now()));
    entry.timer.unref();
  }
}
