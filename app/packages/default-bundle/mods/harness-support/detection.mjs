// Regions and match semantics follow Herdr's src/detect/manifest.rs.
// Only the Rust regex dialect used in the bundled data is supported.
function compile(pattern) {
  const flags = pattern.match(/^\(\?([imsx]+)\)/)?.[1] ?? '';
  let source = flags ? pattern.slice(flags.length + 3) : pattern;
  if (flags.includes('x')) source = source.replace(/\s/g, '');
  source = source.replaceAll('\\x{', '\\u{').replaceAll('\\A', '(?<![\\s\\S])').replaceAll('\\z', '(?![\\s\\S])');
  return new RegExp(source, flags.replace('x', '') + 'u');
}

function gate(rule) {
  const contains = (rule.contains ?? []).map(text => text.toLowerCase());
  const regex = (rule.regex ?? []).map(compile);
  const lines = (rule.line_regex ?? []).map(compile);
  const all = (rule.all ?? []).map(gate);
  const any = (rule.any ?? []).map(gate);
  const not = (rule.not ?? []).map(gate);
  return (text, lower) => contains.every(part => lower.includes(part)) &&
    regex.every(re => re.test(text)) &&
    lines.every(re => text.split('\n').some(line => re.test(line))) &&
    all.every(test => test(text, lower)) &&
    (!any.length || any.some(test => test(text, lower))) &&
    !not.some(test => test(text, lower));
}

function region(name = 'whole_recent') {
  const counted = /^(top|bottom)_non_empty_lines\((\d+)\)$/.exec(name);
  if (counted && (!Number.isSafeInteger(Number(counted[2])) || (counted[1] === 'top' &&
      (counted[2].startsWith('0') || Number(counted[2]) > 65535)))) throw Error('Invalid line count');
  const bottom = /^bottom_lines\((\d+)\)$/.exec(name);
  if (bottom && Number.isSafeInteger(Number(bottom[1]))) return ({ lines }) =>
    lines.slice(Math.max(0, lines.length - Number(bottom[1]))).join('\n');
  if (counted) return ({ lines }) => {
    const nonempty = lines.flatMap((line, i) => line.trim() ? [i] : []);
    if (!nonempty.length) return '';
    const count = Math.min(nonempty.length, Number(counted[2]));
    if (!count) return '';
    return counted[1] === 'top' ? lines.slice(0, nonempty[count - 1] + 1).join('\n')
      : lines.slice(nonempty.at(-count)).join('\n');
  };
  switch (name) {
    case 'osc_title': return input => input.title ?? '';
    case 'osc_progress': return input => input.progress ?? '';
    case 'whole_recent': return input => input.screen;
    case 'after_last_prompt_marker': return ({ lines, prompt }) => lines.slice(prompt + 1).join('\n');
    case 'before_current_prompt_marker': return ({ screen, lines, current }) =>
      current < 0 ? screen : lines.slice(0, current).join('\n');
    case 'whole_recent_without_current_prompt_marker': return ({ screen, current }) => current < 0 ? screen : '';
    case 'after_last_horizontal_rule': return ({ lines, borders }) => lines.slice((borders.at(-1) ?? -1) + 1).join('\n');
    case 'above_prompt_box': return ({ screen, lines, borders }) =>
      borders.length < 2 ? screen : lines.slice(0, borders.at(-2)).join('\n');
    case 'current_prompt_block_marker': return ({ lines, block }) => lines[block] ?? '';
    case 'after_current_prompt_block_marker': return ({ lines, block }) =>
      block < 0 ? '' : lines.slice(block).join('\n');
    case 'prompt_box_body': return ({ lines, borders }) =>
      borders.length < 2 ? '' : lines.slice(borders.at(-2) + 1, borders.at(-1)).join('\n');
    case 'last_non_empty_above_prompt_box': return ({ lines, borders }) =>
      lines.slice(0, borders.at(-2)).findLast(line => line.trim()) ?? '';
    default: throw new Error('Unsupported manifest region ' + name);
  }
}

// Match the field and complexity limits in Herdr's detect/manifest.rs.
// A malformed override must not shadow another program or break its rules.
function overrideFor(bundled, text, parse, remote = false) {
  if (typeof text !== 'string') throw Error('Cannot read file');
  const manifest = parse(text);
  const fields = (obj, allowed) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(key => !allowed.includes(key)))
      throw Error('Invalid fields');
  };
  const strings = list => Array.isArray(list) && list.every(item => typeof item === 'string');
  fields(manifest, ['id', 'version', 'min_engine_version', 'updated_at', 'aliases', 'rules']);
  const names = [bundled.id, ...bundled.aliases ?? []];
  if (typeof manifest.id !== 'string' || !strings(manifest.aliases ?? []) ||
      ![manifest.id, ...manifest.aliases ?? []].some(id => names.includes(id))) throw Error('Wrong agent');
  const version = manifest.version;
  if (remote && (!version || manifest.min_engine_version === undefined)) throw Error('Missing remote version');
  if (version !== undefined && (typeof version !== 'string' || !/^\d+(?:\.\d+)*$/.test(version) ||
      version.split('.').some(n => n.length > 20 || BigInt(n) > 0xffffffffffffffffn))) throw Error('Invalid version');
  if (manifest.updated_at !== undefined && typeof manifest.updated_at !== 'string') throw Error('Invalid timestamp');
  const engine = manifest.min_engine_version ?? 3;
  if (!Number.isInteger(engine) || engine < 0 || engine > 3) throw Error('Unsupported engine version');
  if (!Array.isArray(manifest.rules) || !manifest.rules.length || manifest.rules.length > 128)
    throw Error('Invalid rule count');
  const nested = ['all', 'any', 'not'];
  const matchers = ['regex', 'line_regex', 'contains'];
  const flags = ['visible_idle', 'visible_blocker', 'visible_working', 'skip_state_update'];
  const gates = [...nested, ...matchers];
  const rules = [...gates, ...flags, 'id', 'state', 'region', 'priority'];
  let count = 0, total = 0;
  function validate(node, depth, negative) {
    if (depth > 8 || ++count > 512) throw Error('Too many gates');
    fields(node, depth ? gates : rules);
    let direct = 0;
    for (const key of matchers) {
      const list = node[key] ?? [];
      if (!strings(list) || list.some(item => Array.from(item).length > 512)) throw Error('Invalid matcher');
      direct += list.length;
    }
    total += direct;
    if (direct > 32 || total > 1024) throw Error('Too many matchers');
    for (const key of nested) {
      if (!Array.isArray(node[key] ?? [])) throw Error('Invalid gate');
      for (const child of node[key] ?? []) validate(child, depth + 1, key === 'not');
    }
    if (!direct && !node.all?.length && !node.any?.length && !(negative && node.not?.length))
      throw Error('Empty gate');
  }
  for (const rule of manifest.rules) {
    validate(rule, 0, false);
    if (typeof rule.id !== 'string' || !rule.id.trim() ||
        ![undefined, 'working', 'idle', 'blocked', 'unknown'].includes(rule.state) ||
        flags.some(key => key in rule && typeof rule[key] !== 'boolean') ||
        (rule.skip_state_update && (rule.state !== 'unknown' || rule.visible_idle || rule.visible_blocker || rule.visible_working)) ||
        (rule.priority !== undefined && (rule.priority | 0) !== rule.priority)) throw Error('Invalid rule');
    if (rule.region !== undefined) rule.region = rule.region.trim();
    if (engine < 3 && rule.region?.startsWith('top_non_empty_lines(')) throw Error('Region requires engine 3');
  }
  // Executable identity comes from the installed inventory, never from a replacement rule file.
  return { ...bundled, version: version ?? null, rules: manifest.rules };
}

function compileRules(agent) {
  return agent.rules.map(rule => ({ ...rule, read: region(rule.region), test: gate(rule) }))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

function compareVersion(a, b) {
  const left = a.split('.');
  const right = b.split('.');
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const delta = BigInt(left[i] ?? 0) - BigInt(right[i] ?? 0);
    if (delta !== 0n) return delta > 0n ? 1 : -1;
  }
  return 0;
}

export function remoteRules(agent, text, parse, previous) {
  if (new TextEncoder().encode(text).length > 256 * 1024) throw Error('Oversized manifest');
  const candidate = overrideFor(agent, text, parse, true);
  if (agent.version && compareVersion(candidate.version, agent.version) < 0) throw Error('Older than bundled');
  if (previous !== undefined && previous !== text) {
    let cached;
    try { cached = remoteRules(agent, previous, parse); } catch { /* Discard incompatible cache entries. */ }
    if (cached && compareVersion(candidate.version, cached.agent.version) <= 0) throw Error('Version conflict');
  }
  return { agent: candidate, rules: compileRules(candidate) };
}

export function parseCatalog(agents, text, parse) {
  const catalog = parse(text);
  if (catalog.schema_version !== 1 || !Array.isArray(catalog.agents) ||
      Object.keys(catalog).some(k => !['schema_version', 'agents'].includes(k))) throw Error('Invalid catalog');
  const files = new Map();
  for (const entry of catalog.agents) {
    if (typeof entry.id !== 'string' || typeof entry.path !== 'string' || Object.keys(entry).length !== 2)
      throw Error('Invalid entry');
    const agent = agents.find(a => a.id === entry.id || a.aliases?.includes(entry.id));
    if (!agent) continue;
    if (files.has(agent.id) || !/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.toml$/.test(entry.path))
      throw Error('Duplicate agent or invalid path');
    files.set(agent.id, entry.path);
  }
  return [...files];
}

export function compileManifests(agents, overrides = new Map(), parse, remote = {}) {
  const programs = new Map();
  const manifests = agents.map(agent => {
    if (!agent.id || agent.min_engine_version > 3 || !agent.rules.length) throw new Error('Invalid manifest');
    let rules, warning, cachedVersion;
    let source = 'bundled';
    if (Object.hasOwn(remote, agent.id)) {
      try {
        const cached = remoteRules(agent, remote[agent.id], parse);
        agent = cached.agent;
        cachedVersion = agent.version;
        rules = cached.rules;
        source = 'remote';
      } catch {
        warning = 'Ignored incompatible cached rules for ' + agent.id;
      }
    }
    if (overrides.has(agent.id)) {
      try {
        const override = overrideFor(agent, overrides.get(agent.id), parse);
        rules = compileRules(override);
        agent = override;
        source = 'override';
      } catch {
        warning = 'Ignored invalid or unreadable override for ' + agent.id;
      }
    }
    rules ??= compileRules(agent);
    for (const alias of [agent.id, ...agent.aliases ?? []]) {
      if (programs.has(alias)) throw new Error('Duplicate program ' + alias);
      programs.set(alias, { agent, rules });
    }
    return { agent: agent.id, aliases: agent.aliases ?? [], source, sourceKind: source, ...(warning && { warning }),
      ...(cachedVersion && { cachedRemoteVersion: cachedVersion }), activeVersion: agent.version, rules: rules.length };
  });
  // Herdr recognizes these executables even without a bundled rules file.
  // Keep them out of the manifest listing and use the ordinary idle fallback.
  for (const id of ['omp', 'mastracode']) {
    if (!programs.has(id)) programs.set(id, { agent: { id }, rules: [] });
  }
  function detect(program, input) {
    const entry = programs.get(program);
    if (!entry) return null;
    const lines = input.screen.split('\n');
    const prompt = lines.findLastIndex(line => /^\u203a(?: |$)/u.test(line));
    const block = lines.findLastIndex(line => /^[\u2022\u25a0\u2717\u2713]/u.test(line));
    const current = block > prompt ? -1 : prompt;
    const borders = lines.flatMap((line, i) => /^\u2500(?:\u2500{2,}.*|\u2500?)$/u.test(line.trim()) ? [i] : []);
    const context = { ...input, lines, prompt, current, borders, block: current < 0 ? -1 : block };
    const match = entry.rules.find(rule => {
      const text = rule.read(context);
      return rule.test(text, text.toLowerCase());
    });
    return { harness: entry.agent.id, manifestVersion: entry.agent.version, state: match ? match.state ?? 'unknown' : 'idle',
      matchedRule: match?.id ?? null, visibleBlocker: !!match?.visible_blocker, skipStateUpdate: !!match?.skip_state_update,
      fallbackReason: match ? null : 'default_known_agent_idle_fallback' };
  }
  return { manifests, detect, names: new Set(programs.keys()) };
}
