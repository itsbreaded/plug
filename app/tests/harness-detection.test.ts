import { parse, stringify } from 'smol-toml';
import { expect, it } from 'vitest';
import { compileManifests } from '../packages/harness-detection/detection.mjs';
import { executable, sampleScreen } from '../packages/default-bundle/mods/harness-support/screen-agents.mjs';
import data from '../packages/default-bundle/mods/harness-support/detection.json';

const engine = compileManifests(data.agents);

it('compiles every bundled rule and recognizes exact command names and aliases', () => {
  expect(engine.manifests).toHaveLength(22);
  expect(engine.manifests.reduce((n: number, item: { rules: number }) => n + item.rules, 0)).toBe(144);
  for (const agent of data.agents) {
    for (const name of [agent.id, ...agent.aliases ?? []]) {
      expect(engine.detect(name, { screen: '' })).toMatchObject({ harness: agent.id, manifestVersion: agent.version });
    }
  }
  expect(executable({ argv: ['C:\\bin\\Codex.EXE'] })).toBe('codex');
  const shell = executable({ argv: ['/usr/bin/bash', '-c', 'codex'] });
  expect(engine.detect(shell, { screen: 'Working (3s)', title: 'Action Required' })).toBeNull();
});

it('prefers the reported leader and checks only the actual script entry point', () => {
  const detect = (...argv: string[]) => engine.detect(executable({
    argv: ['codex'], raw: { foreground: { pid: 12, name: argv[0], argv } },
  }), { screen: 'Working (2s)' });
  for (const args of [
    ['cmd.exe', '/d', '/s', '/c', '""C:\\Test Folder\\Codex.cmd" --no-daemon"'],
    ['pwsh.exe', '-File', 'C:\\Tools\\codex.ps1'],
    ['node', '--require', 'boot.js', 'C:\\Tools\\codex.js'],
    ['bun', '--', '/bin/codex.ts'],
    ['python3.12', '-W', 'ignore', '/bin/codex.py'],
    ['bash', '/bin/codex'],
  ]) expect(detect(...args)?.harness).toBe('codex');
  for (const args of [
    ['powershell.exe', '-NoExit', '-Command', 'codex'],
    ['cmd', '/k', 'codex'], ['cmd', '/c', 'echo codex'], ['cmd', '/c', 'codex && other'],
    ['bash', '-lc', 'codex'], ['node', '-e', 'codex.js'], ['bun', '--eval=1', 'codex'],
    ['node', '--import', 'codex.js', 'other.js'], ['python', '-m', 'codex'],
    ['vim', 'codex'], ['node', 'other.js', 'codex.js'],
  ]) expect(detect(...args)).toBeNull();
  expect(executable({ argv: ['codex'], raw: { foreground: { pid: 0 } } })).toBe('');
});

it('distinguishes package entry points from other scripts and option values', () => {
  const detect = (...argv: string[]) => engine.detect(executable({ argv }), { screen: 'Working (2s)' });
  expect(executable({ raw: { foreground: { pid: 123, name: 'MainThread',
    argv: ['node', '/home/user/.fnm/bin/qwen'] } } })).toBe('qwen');
  const base = 'C:\\Tools\\Cursor-Agent\\versions\\2.1';
  for (const [id, ...args] of [
    ['cursor', base + '\\node.exe', base + '\\index.js'],
    ['claude', 'node', 'C:\\Tools\\node_modules\\@anthropic-ai\\claude-code\\cli.js'],
    ['claude', 'node', '--', '/lib/node_modules/@anthropic-ai/claude-code/cli.js'],
    ['codex', 'node', '/lib/node_modules/@openai/codex/bin/codex.js'],
    ['pi', 'node', '--import', 'hook.js', '/lib/node_modules/@earendil-works/pi-coding-agent/dist/cli.js'],
    ['pi', 'node', 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'],
    ['kimi', 'bun', '--', 'node_modules/@moonshot-ai/kimi-code/dist/main.mjs'],
    ['qwen', 'node', 'node_modules/@qwen-code/qwen-code/dist/index.js'],
    ['qwen', 'node', 'node_modules/@qwen-code/qwen-code/cli-entry.js'],
    ['qwen', 'node', 'node_modules/@qwen-code/qwen-code/cli.js'],
    ['letta', 'node', '--require', 'bootstrap', 'node_modules/@letta-ai/letta-code/letta.js', '--backend', 'local'],
    ['cline', '.cline.exe'], ['opencode', 'opencode2'], ['muse', '/opt/muse-bin-0.1.0-R708.1'],
  ]) expect(detect(...args)?.harness, args.join(' ')).toBe(id);
  for (const args of [
    [base + '\\node.exe', 'C:\\other\\index.js'], ['node', '/tmp/versions/2.1/index.js'],
    ['node', '--require', 'node_modules/@earendil-works/pi-coding-agent/dist/cli.js', 'other.js'],
    ['node', 'notnode_modules/@qwen-code/qwen-code/dist/index.js'],
    ['node', 'node_modules/@unrelated/claude-code/cli.js'],
    ['node', 'node_modules/@anthropic-ai/claude-code/cli.js/cli.js'],
    ['node', '-e', 'require("worker")', 'node_modules/@anthropic-ai/claude-code/cli.js'],
    ['node', 'node_modules/@moonshot-ai/kimi-code/dist/main.mjs/example.js'],
    ['muse-binary'], ['muse-bin-'], ['letta', '--backend=local', 'list'],
    ['bun', 'letta.js', '--prompt=hello'], ['letta-code', '--json'], ['letta', '-v'],
  ]) expect(detect(...args), args.join(' ')).toBeNull();
  for (const [id, ...args] of [
    ['omp', 'omp'], ['omp', 'bun', 'node_modules/@oh-my-pi/pi-coding-agent/dist/cli.js'],
  ]) expect(detect(...args)).toMatchObject({ harness: id, state: 'idle', matchedRule: null,
    fallbackReason: 'default_known_agent_idle_fallback' });
});

function animatedTurn() {
  const terminal = { address: 'peer/t1', state: 'live', created_ms: 1, title: 'Working',
    raw: { pid: 11, foreground: { pid: 12 } }, status: null as null | { app: string } };
  const current = structuredClone(terminal);
  const surface = { status: 'ready', instanceId: 3, buffer: 'normal', rows: [{ text: 'busy' }] };
  const abort = new AbortController();
  const ctx = { signal: abort.signal, api: { getState: () => ({ world: { terminals: [current] } }) },
    terminal: { read: () => structuredClone(surface) } };
  const samples: { title: string; screen: string }[] = [];
  const run = (redraw: (attempt: number) => void) => sampleScreen(ctx, {
    async detect(_program: string, input: typeof samples[number]) {
      samples.push(input);
      redraw(samples.length);
      return { state: input.screen === 'busy' && input.title === 'Working' ? 'working' : 'idle' };
    },
  }, terminal, 'claude');
  return { current, surface, abort, samples, run };
}

it.each(['title', 'screen'])('uses the updated %s when a frame changes during detection', async field => {
  const f = animatedTurn();
  const result = await f.run(() => {
    if (field === 'title') f.current.title = 'Ready';
    else f.surface.rows[0]!.text = 'ready';
  });
  expect(f.samples).toHaveLength(2);
  expect(result).toEqual({ match: { state: 'idle' }, title: f.current.title });
});

it('bounds retries for a continuously changing frame', async () => {
  const f = animatedTurn();
  expect(await f.run(i => { f.current.title += i; })).toBeUndefined();
  expect(f.samples).toHaveLength(2);
});

it.each(['abort', 'empty', 'buffer', 'surface', 'terminal', 'process', 'leader', 'report'])(
  'drops a sample on %s change instead of following the replacement', async field => {
    const f = animatedTurn();
    expect(await f.run(() => {
      f.current.title = 'New';
      if (field === 'abort') f.abort.abort();
      if (field === 'empty') f.surface.rows = [];
      if (field === 'buffer') f.surface.buffer = 'alternate';
      if (field === 'surface') f.surface.instanceId++;
      if (field === 'terminal') f.current.created_ms++;
      if (field === 'process') f.current.raw.pid++;
      if (field === 'leader') f.current.raw.foreground.pid++;
      if (field === 'report') f.current.status = { app: 'claude-code' };
    })).toBeUndefined();
    expect(f.samples).toHaveLength(1);
  },
);

it('matches Rust Unicode classes, scoped flags, intersections and extended mode', () => {
  const rules = [
    { id: 'whole', state: 'working', regex: [String.raw`\A(?i:working) \w+\z`] },
    { id: 'line', state: 'blocked', line_regex: ['(?x) ^ [a-z&&[^aeiou]]+ $ # consonants'] },
  ];
  const { detect } = compileManifests([{ id: 'codex', rules }]);
  expect(detect('codex', { screen: 'WORKING \u03b1' }).matchedRule).toBe('whole');
  expect(detect('codex', { screen: 'WORKING \u03b1\n' }).matchedRule).toBeNull();
  expect(detect('codex', { screen: 'hello\nbcdf\nend' }).matchedRule).toBe('line');
  expect(detect('codex', { screen: 'hello\nbcad\nend' }).matchedRule).toBeNull();
  for (const pattern of ['(?=ready)', '(test)\\1']) {
    expect(() => compileManifests([{ id: 'codex', rules: [{ regex: [pattern] }] }])).toThrow();
  }
});

it('keeps region delimiters and Rust line boundaries for anchored patterns', () => {
  const match = (screen: string, region: string, regex: string, line = false) => {
    const rule = { region, id: 'match', [line ? 'line_regex' : 'regex']: [regex] };
    return compileManifests([{ id: 'codex', rules: [rule] }]).detect('codex', { screen }).matchedRule;
  };
  expect(match('ok\n', 'whole_recent', '^$', true)).toBeNull();
  expect(match('ok\n\n', 'whole_recent', '^$', true)).toBe('match');
  expect(match('ok\r\n', 'whole_recent', '^ok$', true)).toBe('match');
  expect(match('a\nb\n', 'bottom_lines(1)', '^b\\n$')).toBe('match');
  expect(match('a\nb\n', 'top_non_empty_lines(1)', '^a\\n$')).toBe('match');
  expect(match('a\n\u203a action', 'before_current_prompt_marker', '^a\\n$')).toBe('match');
  const box = 'title\n\u2500\nbody\n\u2500\n';
  expect(match(box, 'above_prompt_box', '^title\\n$')).toBe('match');
  expect(match(box, 'prompt_box_body', '^body\\n$')).toBe('match');
});

it('uses only current Codex evidence and respects priority and transcript suppression', () => {
  const codex = (screen: string, title = '') => engine.detect('codex', { screen, title });
  expect(codex('Working (4s)', 'Action Required')).toMatchObject({ state: 'blocked', matchedRule: 'osc_title_blocked' });
  expect(codex('Working (4s)\n\u203a Ask')).toMatchObject({ state: 'working' });
  expect(codex('Working (4s)\n\u2022 Finished\n\u203a Ask')).toMatchObject({ state: 'idle' });
  expect(codex('Allow command?\n\u203a New prompt')).toMatchObject({ state: 'idle', fallbackReason: 'default_known_agent_idle_fallback' });
  expect(codex('\u203a New prompt\nALLOW COMMAND?')).toMatchObject({ state: 'blocked' });
  expect(codex('\u2191/\u2193 to scroll pgup/pgdn to home/end to jump q to quit esc to edit prev'))
    .toMatchObject({ skipStateUpdate: true });
});

it('matches nested rules, line patterns and Rust Unicode escapes', () => {
  expect(engine.detect('herdr:pi', { screen: 'intro\n\u280b Working\nnext' })).toMatchObject({ matchedRule: 'working_literal' });
  expect(engine.detect('claude-code', { screen: 'Ready', title: '\u280b Running' })).toMatchObject({ state: 'working' });
  expect(engine.detect('codex', { screen: 'Folder access\nTrust this folder?\nCodex can read, edit, and run files here\nTrust and continue' }))
    .toMatchObject({ matchedRule: 'trust_directory' });
  expect(() => compileManifests([{ id: 'bad', rules: [{ region: 'unrecognized' }] }])).toThrow();
});

it('accepts the bundled Herdr inventory as local TOML and preserves executable identity', () => {
  const overrides = new Map(data.agents.map(agent => [agent.id, stringify(agent)]));
  const local = compileManifests(data.agents, overrides, parse);
  expect(local.manifests).toEqual(engine.manifests.map(row => ({ ...row, source: 'override', sourceKind: 'override' })));
  expect(local.detect('codex', { screen: 'Working (4s)' })).toEqual(engine.detect('codex', { screen: 'Working (4s)' }));
});

const rule = 'id="codex"\n[[rules]]\nid="mine"\nstate="blocked"\ncontains=["check"]\n';
it.each([
  'invalid TOML', rule.replace('codex', 'other'), rule + 'regex=["("]', rule + 'unexpected=true',
  rule + 'region="top_non_empty_lines(0)"', rule + 'skip_state_update=true',
  rule.replace('blocked', 'invented'), rule.replace('check', 'a'.repeat(513)),
  'min_engine_version=4\n' + rule, rule + 'any=[{}]', rule + 'priority="high"',
  rule + 'regex=[' + Array(33).fill('"x"').join(',') + ']',
])('falls back independently on malformed, incompatible or excessive rules %#', invalid => {
  const files = new Map([['codex', invalid], ['pi', rule.replace('codex', 'pi')]]);
  const local = compileManifests(data.agents, files, parse);
  expect(local.manifests.find(row => row.agent === 'codex')).toMatchObject({
    sourceKind: 'bundled', warning: expect.stringContaining('codex'),
  });
  expect(local.detect('codex', { screen: 'Working (4s)' })).toEqual(engine.detect('codex', { screen: 'Working (4s)' }));
  expect(local.detect('herdr:pi', { screen: 'Check' })).toMatchObject({ matchedRule: 'mine', state: 'blocked' });
});

it.each([
  ['current_prompt_block_marker', '\u2022 check\nnext\n\u203a prompt'],
  ['after_current_prompt_block_marker', '\u2022 item\ncheck\n\u203a prompt'],
  ['above_prompt_box', 'check\n\u2500\u2500\u2500\nprompt\n\u2500\u2500\u2500'],
  ['bottom_lines(1)', 'first\ncheck'],
])('applies %s only to the selected region', (region, screen) => {
  const files = new Map([['codex', rule + 'region="' + region + '"']]);
  const local = compileManifests(data.agents, files, parse);
  expect(local.detect('codex', { screen })).toMatchObject({ matchedRule: 'mine' });
  expect(local.detect('codex', { screen: 'check\n\u2022 other\n\u203a prompt\n\u2500\u2500\u2500\nbox\n\u2500\u2500\u2500' })
    .matchedRule).toBe(region === 'above_prompt_box' ? 'mine' : null);
});
