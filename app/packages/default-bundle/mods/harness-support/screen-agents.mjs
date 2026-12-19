import { readCache, scheduleUpdates } from './manifest-updates.mjs';

// Keep regex execution off the terminal renderer. A failed or slow rule set
// must leave native program reporting operational.
const registries = new WeakMap();
async function createEngine({ signal, home, host, storage }, validateOnly = false) {
  const moduleUrl = new URL('./generated/detection-worker.js', import.meta.url);
  const dataUrl = new URL('./detection.json', import.meta.url);
  // Load generation-scoped assets from the plugin origin before starting a blob worker.
  const asset = async url => {
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Manifest asset unavailable');
    return response.text();
  };
  const [code, data] = await Promise.all([moduleUrl, dataUrl].map(asset));
  const { agents } = JSON.parse(data);
  const overrides = new Map();
  const cache = validateOnly ? null : await readCache(storage).catch(() => null);
  if (home && !validateOnly) await Promise.all(agents.map(async ({ id }) => {
    if (!/^[a-z0-9-]+$/.test(id)) throw Error('Invalid bundled agent ID');
    try {
      const text = await host.readTextIfExists(home + '/agent-detection/' + id + '.toml');
      if (text !== null) overrides.set(id, text);
    } catch { overrides.set(id, null); }
  }));
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  let worker;
  try { worker = new Worker(url, { type: 'module' }); }
  finally { URL.revokeObjectURL(url); }
  const pending = new Map();
  let sequence = 0;
  let closed = false;
  function close() {
    closed = true;
    signal.removeEventListener('abort', close);
    worker.terminate();
    for (const finish of pending.values()) finish(null);
    pending.clear();
  }
  signal.addEventListener('abort', close, { once: true });
  worker.onerror = close;
  worker.onmessage = ({ data }) => pending.get(data.id)?.(data.value);
  function request(program, input) {
    if (closed) return Promise.resolve(null);
    return new Promise(resolve => {
      const id = sequence++;
      const timer = setTimeout(close, id && !validateOnly ? 500 : 4000);
      pending.set(id, value => {
        clearTimeout(timer);
        pending.delete(id);
        resolve(value);
      });
      if (id) worker.postMessage({ id, program, input });
    });
  }
  worker.postMessage({ agents, overrides, remote: cache?.entries, validateOnly });
  if (validateOnly) {
    if (!await request()) throw Error('Detection validator unavailable');
    return { close, catalog: text => request('catalog', text),
      accept: (id, text, previous) => request('accept', { id, text, previous }) };
  }
  return { close, get closed() { return closed; }, detect: request, ready: request(), checkedAt: cache?.checkedAt, failed: cache?.failed };
}

export function activateDetection(ctx) {
  const registry = { signal: ctx.signal, home: ctx.api.appHome(), host: ctx.host, storage: ctx.storage };
  registries.set(ctx.api, registry);
  ctx.signal.addEventListener('abort', () => registries.delete(ctx.api), { once: true });
  scheduleUpdates(ctx, () => createEngine(registry, true), async () => {
    // A concurrent manual reload may have read the previous cache.
    await registry.loading;
    await engineFor(ctx, true);
  });
}

async function engineFor(ctx, reload = false) {
  const registry = registries.get(ctx.api);
  if (!registry || registry.signal.aborted) return;
  if (registry.loading) return registry.loading;
  if (!reload && registry.engine && !registry.engine.closed) return registry.engine;
  // Replace only after compilation succeeds. Concurrent readers share the same load.
  registry.loading = createEngine(registry).then(async candidate => {
    const registryData = await candidate.ready;
    if (!registryData || registry.signal.aborted) return;
    candidate.manifests = registryData.manifests;
    candidate.names = registryData.names;
    registry.engine?.close();
    registry.engine = candidate;
    return candidate;
  }).catch(() => undefined).finally(() => { registry.loading = undefined; });
  return registry.loading;
}

export function manifestCommand(reload) {
  const title = reload ? 'Reload agent detection manifests' : 'Inspect agent detection manifests';
  return {
    title,
    automation: { method: reload ? 'server.reload_agent_manifests' : 'server.agent_manifests',
      target: null, description: title, effects: reload ? ['local'] : [],
      input: { type: 'object', properties: {}, additionalProperties: false }, output: { type: 'object' } },
    async run(ctx) {
      const engine = await engineFor(ctx, reload);
      return engine ? { manifests: engine.manifests, ...(engine.checkedAt && {
        lastCheckMs: engine.checkedAt, failedAgents: engine.failed,
      }) } : { error: 'unavailable' };
    },
  };
}

function basename(path) {
  return typeof path === 'string' ? path.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '') : '';
}

// Some package managers launch a generic cli.js. Match the installed package
// and exact entry path, never just a directory or an argument to another CLI.
const packages = new Map([
  ['@anthropic-ai/claude-code/cli.js', 'claude'],
  ['@earendil-works/pi-coding-agent/dist/cli.js', 'pi'],
  ['@earendil-works/pi-coding-agent/dist/bundle/cli.js', 'pi'],
  ['@oh-my-pi/pi-coding-agent/dist/cli.js', 'omp'],
  ['@moonshot-ai/kimi-code/dist/main.mjs', 'kimi'],
  ['@qwen-code/qwen-code/dist/index.js', 'qwen'],
  ['@qwen-code/qwen-code/cli-entry.js', 'qwen'],
  ['@qwen-code/qwen-code/cli.js', 'qwen'],
  ['@letta-ai/letta-code/letta.js', 'letta'],
]);

function scriptName(path, runtime, nodePath) {
  if (!path) return '';
  if (runtime === 'node' || runtime === 'bun') {
    const script = path.toLowerCase().replaceAll('\\', '/');
    const parts = script.split('/');
    const modules = parts.lastIndexOf('node_modules');
    const id = modules < 0 ? undefined : packages.get(parts.slice(modules + 1).join('/'));
    if (id) return id;
    if (runtime === 'node' && /(?:^|\/)cursor-agent\/versions\/[^\s/]+\/index\.js$/.test(script)
        && nodePath.toLowerCase().replaceAll('\\', '/') === script.replace(/index\.js$/, 'node.exe')) return 'cursor';
  }
  return basename(path).replace(/\.(?:[cm]?js|ts|py)$/, '');
}

const lettaBatchFlags = new Set([
  '-p', '--print', '--prompt', '--json', '--stream-json', '--run', '--disable-memory-guard',
  '--output-format', '--input-format', '--include-partial-messages', '--from-agent', '--environment',
  '--env', '--pre-load-skills', '--tags', '--ephemeral', '--stateless', '--max-turns', '--memfs-startup',
  '-h', '--help', '-v', '--version', '--info', '--update', '--upgrade',
]);

function interactiveLetta(args) {
  if (args.some(arg => lettaBatchFlags.has(arg.split('=', 1)[0]))) return false;
  let i = 0;
  while (args[i] === '--backend' || args[i]?.startsWith('--backend=')) i += args[i] === '--backend' ? 2 : 1;
  return i >= args.length || args[i].startsWith('-');
}

function programName(name, args) {
  if (name === '.cline') return 'cline';
  if (name === 'opencode2') return 'opencode';
  if (/^muse-bin-\d/.test(name)) return 'muse';
  if (['letta', 'letta-code', 'letta code'].includes(name) && !interactiveLetta(args)) return '';
  return name;
}

// Inspect only the entry point. Never search a prompt, arbitrary arguments or
// shell history for an agent name. Persistent shells can outlive their task.
function wrappedProgram(runtime, argv) {
  const args = argv.slice(1);
  if (runtime === 'cmd') {
    const index = args.findIndex(arg => /^\/[ck]$/i.test(arg));
    if (index < 0 || args[index].toLowerCase() !== '/c') return '';
    const command = args[index + 1]?.trim() ?? '';
    const match = /^(?:call\s+)?(?:"{1,2}([^"]+)"|([^\s"]+))/i.exec(command);
    if (!match || /[&|<>]/.test(command.slice(match[0].length))) return '';
    return basename(match[1] ?? match[2]).replace(/\.(cmd|bat)$/, '');
  }
  if (runtime === 'powershell' || runtime === 'pwsh') {
    const index = args.findIndex(arg => /^[-/](?:file|f|command|c|enc.*|noexit)$/i.test(arg));
    if (index < 0 || !/^[-/]f(?:ile)?$/i.test(args[index])) return '';
    return programName(basename(args[index + 1]).replace(/\.ps1$/, ''), args.slice(index + 2));
  }
  const python = /^python(?:\d+(?:\.\d+)?)?$/.test(runtime);
  const node = runtime === 'node' || runtime === 'bun';
  if (!python && !node && !['sh', 'bash', 'zsh', 'fish'].includes(runtime)) return programName(runtime, args);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--' || !arg.startsWith('-')) {
      const entry = arg === '--' ? i + 1 : i;
      return programName(scriptName(args[entry], runtime, argv[0]), args.slice(entry + 1));
    }
    if (arg === '-' || (node ? /^(?:-[ep]|--(?:eval|print)(?:=|$))/.test(arg)
      : python ? /^-[cm]/.test(arg) : /^-[^-]*c/.test(arg))) return '';
    if (['-r', '--require', '--loader', '--import', '--experimental-loader', '--inspect-port',
      '-W', '-X', '-S', '-L', '-o'].includes(arg)) i++;
  }
  return '';
}

export function executable(terminal) {
  const leader = terminal.raw?.foreground;
  if (leader != null && (!Number.isSafeInteger(leader.pid) || leader.pid <= 0)) return '';
  const argv = leader == null ? terminal.argv : leader.argv;
  const args = Array.isArray(argv) && argv.every(arg => typeof arg === 'string') ? argv : [];
  const name = basename(leader?.name);
  // Linux /proc/comm can name Node's main thread instead of the executable.
  const runtime = !name || name === 'mainthread' ? basename(args[0]) : name;
  return wrappedProgram(runtime, args);
}

// A spinner can change the title or a single cell while the worker runs.
// Recheck once on that same surface. Never publish a result from an older
// frame or follow a replacement process through the retry.
export async function sampleScreen(ctx, engine, terminal, program) {
  const read = () => ctx.terminal.read(terminal.address, { area: 'screen', count: 100 });
  const text = view => view.rows.map(row => row.text).join('\n');
  const first = read();
  if (first.status !== 'ready' || !first.rows.length) return;
  let screen = text(first);
  let title = terminal.title;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (ctx.signal.aborted || (!screen.trim() && !title)) return;
    const match = await engine.detect(program, { screen, title });
    if (ctx.signal.aborted) return;
    const latest = ctx.api.getState().world.terminals.find(t => t.address === terminal.address);
    if (!latest || latest.status || latest.state !== 'live' || latest.created_ms !== terminal.created_ms ||
        latest.raw?.pid !== terminal.raw.pid || latest.raw.foreground?.pid !== terminal.raw.foreground?.pid) return;
    const current = read();
    if (current.status !== 'ready' || !current.rows.length || current.instanceId !== first.instanceId || current.buffer !== first.buffer) return;
    const next = text(current);
    if (screen === next && title === latest.title) {
      if (match && !match.skipStateUpdate) return { match, title };
      return;
    }
    screen = next;
    title = latest.title;
  }
}

export async function screenAgents(ctx, candidates) {
  if (!candidates.length || !ctx.terminal) return [];
  const engine = await engineFor(ctx).catch(() => null);
  if (!engine) return [];
  const rows = await Promise.all(candidates.map(async candidate => {
    const { target, terminal } = candidate;
    const program = executable(terminal);
    if (!engine.names.has(program)) return;
    const sample = await sampleScreen(ctx, engine, terminal, program);
    if (!sample) return;
    return { candidate, title: sample.title, row: { ...target, ...sample.match, source: 'screen', fresh: false, sessionId: null, name: null,
      terminalCreatedMs: terminal.created_ms, pid: terminal.raw.pid, foregroundPid: terminal.raw.foreground?.pid ?? null,
      promptAvailable: false, promptUnavailableReason: 'no_program_report' } };
  }));
  return rows.filter(Boolean);
}
