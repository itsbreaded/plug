type Outcome = 'completed' | 'error' | 'cancelled' | 'retired';
type Entry = {
  t: string;
  pluginId: string;
  stage: string;
  outcome: string;
  logId?: string;
  command?: string;
  finishedAt?: string;
};

// Diagnostic metadata only. Never retain command contexts, arguments, results or errors.
export class PluginHistory {
  private readonly entries: Entry[] = [];
  private readonly pending = new Map<Entry, () => void>();
  private serial = 0;

  private append(entry: Entry) {
    this.entries.push(entry);
    if (this.entries.length > 200) {
      const evicted = this.entries.shift()!;
      this.pending.get(evicted)?.();
    }
  }

  lifecycle(entry: Record<string, unknown>) {
    if (entry.event !== 'plugin-lifecycle' || typeof entry.id !== 'string' ||
      typeof entry.t !== 'string' || typeof entry.stage !== 'string' || typeof entry.outcome !== 'string') return;
    this.append({ t: entry.t, pluginId: entry.id, stage: entry.stage, outcome: entry.outcome });
  }

  begin(pluginId: string, command: string, lifetime: AbortSignal) {
    const entry: Entry = {
      logId: 'plugin-log-' + ++this.serial, t: new Date().toISOString(), pluginId,
      command: command.slice(0, 256), stage: 'command', outcome: 'running',
    };
    this.append(entry);
    const detach = () => {
      lifetime.removeEventListener('abort', retire);
      this.pending.delete(entry);
    };
    this.pending.set(entry, detach);
    const finish = (outcome: Outcome) => {
      if (!this.pending.has(entry)) return;
      detach();
      entry.outcome = outcome;
      entry.finishedAt = new Date().toISOString();
    };
    const retire = () => finish('retired');
    if (lifetime.aborted) retire();
    else lifetime.addEventListener('abort', retire, { once: true });
    return finish;
  }

  list(owner: unknown, lines: unknown) {
    return this.entries.filter(entry => owner === undefined || entry.pluginId === owner)
      .slice(-Math.max(1, Number(lines ?? 50))).map(entry => ({ ...entry }));
  }
}
