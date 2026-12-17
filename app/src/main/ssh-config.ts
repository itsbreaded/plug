import { glob, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

type Directive = { key: string; values: string[] };

// Read only address-related directives. Running ssh -G could execute Match exec.
async function readConfig(home: string) {
  const root = join(home, '.ssh');
  const lines: Directive[] = [];
  const visiting = new Set<string>();
  async function visit(file: string, depth: number) {
    if (depth > 16 || visiting.has(file)) return;
    let source: string;
    try {
      source = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    visiting.add(file);
    for (const line of source.split(/\r?\n/)) {
      const match = /^\s*(host|hostname|port|include|match)(?:\s*=\s*|\s+)(.*)$/i.exec(line);
      if (!match) continue;
      const key = match[1]!.toLowerCase();
      const values = (match[2]!.split('#')[0]!.match(/"[^"]*"|\S+/g) ?? []).map(v => v.replaceAll('"', ''));
      if (key !== 'include') {
        lines.push({ key, values });
        continue;
      }
      for (const pattern of values) {
        const path = pattern.startsWith('~/') ? join(home, pattern.slice(2)) : resolve(root, pattern);
        const files = [];
        for await (const entry of glob(path.replaceAll('\\', '/'))) files.push(entry);
        for (const entry of files.sort()) await visit(entry, depth + 1);
      }
    }
    visiting.delete(file);
  }
  await visit(join(root, 'config'), 0);
  return lines;
}

function matches(patterns: string[], alias: string) {
  let positive = false;
  for (const pattern of patterns) {
    const re = pattern.replace(/^!/, '').replace(/[.+^$(){}|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.');
    if (!new RegExp('^' + re + '$', 'i').test(alias)) continue;
    if (pattern.startsWith('!')) return false;
    positive = true;
  }
  return positive;
}

export async function sshSuggestions(saved: { target?: string | null; via?: boolean | null }[], home = homedir()) {
  const lines = await readConfig(home);
  const aliases = lines.filter(l => l.key === 'host').flatMap(l => l.values)
    .filter(v => v && !/^[!-]|[*?]/.test(v)).sort();

  function endpoint(target: string) {
    const value = target.slice(target.lastIndexOf('@') + 1);
    const parts = /^(?:\[([^\]]+)\]|([^:]+))(?::(\d+))?$/.exec(value);
    const alias = parts?.[1] ?? parts?.[2] ?? value;
    let port = parts?.[3];
    let host: string | undefined;
    let active = true;
    for (const { key, values } of lines) {
      if (key === 'host') active = matches(values, alias);
      if (key === 'match') active = false;
      if (!active) continue;
      if (key === 'hostname') host ??= values[0]?.replaceAll('%h', alias);
      if (key === 'port') port ??= values[0];
    }
    const name = (host ?? alias).toLowerCase().replace(/\.$/, '').replace(/^\[(.*)\]$/, '$1');
    return (name.includes(':') ? '[' + name + ']' : name) + ':' + Number(port ?? 22);
  }

  const seen = new Set<string>();
  for (const m of saved) if (m.target && !m.via) seen.add(endpoint(m.target));
  const suggestions = [];
  for (const alias of aliases) {
    const address = endpoint(alias);
    if (seen.has(address)) continue;
    seen.add(address);
    suggestions.push({ alias, address });
  }
  return suggestions;
}
