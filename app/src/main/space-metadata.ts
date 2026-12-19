import type { WorldSnapshot } from '@plug/sdk';
import { record, type Params, type Target } from '../shared/automation';
import { AutomationError } from '../shared/automation-error';

interface Token { value: string; expires?: number }
interface Entry {
  target: Target;
  core?: string | null;
  peer: unknown;
  sequences: Map<string, number>;
  tokens: Map<string, Token>;
  timer?: NodeJS.Timeout;
}

const key = ({ machine, spaceId }: Target) => JSON.stringify([machine, spaceId]);
const peerId = (world: WorldSnapshot, machine: string | null) => {
  const raw = world.machines.find(m => m.name === machine)?.raw;
  return record(raw) ? raw.id : undefined;
};

// Local presentation data. Keep sequence watermarks after the last token expires.
export class SpaceMetadata {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly publish: (target: Target, tokens: Record<string, string>) => void) {}

  decorate<T extends Target>(space: T) {
    const entry = this.entries.get(key(space));
    return entry?.tokens.size ? { ...space, tokens: this.values(entry) } : space;
  }

  private values(entry: Entry) {
    return Object.fromEntries([...entry.tokens].map(([name, token]) => [name, token.value]));
  }

  reconcile(world: WorldSnapshot) {
    if (!world.connected) return;
    for (const [id, entry] of this.entries) {
      const { machine, spaceId } = entry.target;
      const doc = world.docs.find(d => d.machine === machine);
      const peer = world.machines.find(m => m.name === machine);
      if (world.coreId === entry.core) {
        if (peer && !peer.connected) continue;
        const sameMachine = machine === null || (peer && peerId(world, machine) === entry.peer);
        if (sameMachine && (doc?.error || doc?.spaces.some(s => s.id === spaceId))) continue;
      }
      clearTimeout(entry.timer);
      this.entries.delete(id);
    }
  }

  report(world: WorldSnapshot, { machine, spaceId }: Target, params: Params) {
    const doc = world.docs.find(d => d.machine === machine);
    if (!world.connected || doc?.error || (machine !== null && !world.machines.some(m => m.name === machine && m.connected)))
      throw new AutomationError('unavailable', 'Space is disconnected or stale', undefined, true);
    if (!doc?.spaces.some(space => space.id === spaceId))
      throw new AutomationError('target_gone', 'Space closed before metadata could be applied');
    const source = String(params.source).trim();
    const patch = Object.entries(params.tokens as Record<string, string | null>);
    if (!/^[a-zA-Z0-9:._-]{1,80}$/.test(source))
      throw new AutomationError('invalid_params', 'Invalid metadata source');
    if (!patch.length || patch.length > 16 || patch.some(([name]) => !/^[a-zA-Z0-9_-]{1,32}$/.test(name)))
      throw new AutomationError('invalid_params', 'Supply 1 to 16 valid metadata keys');
    const target = { machine, spaceId };
    const id = key(target);
    const entry: Entry = this.entries.get(id) ?? {
      target, core: world.coreId, peer: peerId(world, machine), tokens: new Map(), sequences: new Map(),
    };
    const seq = params.seq as number | undefined;
    if (seq !== undefined && seq <= (entry.sequences.get(source) ?? -1)) return;
    const tokens = new Map(entry.tokens);
    const expires = typeof params.ttlMs === 'number' ? performance.now() + params.ttlMs : undefined;
    let changed = false;
    for (const [name, raw] of patch) {
      const value = Array.from((raw ?? '').trim().replace(/\p{Cc}/gu, '')).slice(0, 80).join('').trim();
      const old = tokens.get(name);
      if (!value) {
        if (tokens.delete(name)) changed = true;
      } else if (old?.value !== value || old.expires !== expires) {
        tokens.set(name, { value, expires });
        changed = true;
      }
    }
    if (tokens.size > 32) throw new AutomationError('metadata_token_limit', 'A Space can have at most 32 tokens');
    if (seq !== undefined) {
      if (!entry.sequences.has(source) && entry.sequences.size >= 32)
        throw new AutomationError('metadata_sequence_source_limit', 'A Space can track at most 32 sequenced sources');
      entry.sequences.set(source, seq);
    }
    this.entries.set(id, entry);
    if (!changed) return;
    entry.tokens = tokens;
    this.schedule(entry);
    this.publish(target, this.values(entry));
  }

  private schedule(entry: Entry) {
    clearTimeout(entry.timer);
    let next = Infinity;
    for (const token of entry.tokens.values()) next = Math.min(next, token.expires ?? Infinity);
    if (!Number.isFinite(next)) return;
    entry.timer = setTimeout(() => {
      const now = performance.now();
      const before = entry.tokens.size;
      for (const [name, token] of entry.tokens) {
        if (token.expires !== undefined && token.expires <= now) entry.tokens.delete(name);
      }
      this.schedule(entry);
      if (before !== entry.tokens.size) this.publish(entry.target, this.values(entry));
    }, Math.ceil(next - performance.now()));
    entry.timer.unref();
  }
}
