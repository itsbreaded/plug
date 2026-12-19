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
  if (counted) return ({ lines }) => {
    const nonempty = lines.flatMap((line, i) => line.trim() ? [i] : []);
    if (!nonempty.length) return '';
    const count = Math.min(nonempty.length, Number(counted[2]));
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
    case 'prompt_box_body': return ({ lines, borders }) =>
      borders.length < 2 ? '' : lines.slice(borders.at(-2) + 1, borders.at(-1)).join('\n');
    case 'last_non_empty_above_prompt_box': return ({ lines, borders }) =>
      lines.slice(0, borders.at(-2)).findLast(line => line.trim()) ?? '';
    default: throw new Error('Unsupported manifest region ' + name);
  }
}

export function compileManifests(agents) {
  const programs = new Map();
  const manifests = agents.map(agent => {
    if (!agent.id || agent.min_engine_version > 3 || !agent.rules.length) throw new Error('Invalid manifest');
    const rules = agent.rules.map(rule => ({ ...rule, read: region(rule.region), test: gate(rule) }))
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    for (const alias of [agent.id, ...agent.aliases ?? []]) {
      if (programs.has(alias)) throw new Error('Duplicate program ' + alias);
      programs.set(alias, { agent, rules });
    }
    return { agent: agent.id, aliases: agent.aliases ?? [], source: 'bundled', sourceKind: 'bundled',
      activeVersion: agent.version, rules: rules.length };
  });
  function detect(program, input) {
    const entry = programs.get(program);
    if (!entry) return null;
    const lines = input.screen.split('\n');
    const prompt = lines.findLastIndex(line => /^\u203a(?: |$)/u.test(line));
    const current = lines.slice(prompt + 1).some(line => /^[\u2022\u25a0\u2717\u2713]/u.test(line)) ? -1 : prompt;
    const borders = lines.flatMap((line, i) => /^\u2500(?:\u2500{2,}.*|\u2500?)$/u.test(line.trim()) ? [i] : []);
    const context = { ...input, lines, prompt, current, borders };
    const match = entry.rules.find(rule => {
      const text = rule.read(context);
      return rule.test(text, text.toLowerCase());
    });
    return { harness: entry.agent.id, manifestVersion: entry.agent.version, state: match ? match.state ?? 'unknown' : 'idle',
      matchedRule: match?.id ?? null, visibleBlocker: !!match?.visible_blocker, skipStateUpdate: !!match?.skip_state_update,
      fallbackReason: match ? null : 'default_known_agent_idle_fallback' };
  }
  return { manifests, detect };
}
