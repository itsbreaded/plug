import { source } from './menu.js';
import { runGit } from './git.js';
import { worktreePathKey } from './paths.js';

export const reportSettings = [
  { key: 'repository.enabled', group: 'Git', label: 'Repository on Space rows',
    description: 'Show the repository name and commits ahead or behind.', type: 'boolean', default: true },
  { key: 'branch.enabled', group: 'Git', label: 'Branch in pane headers',
    description: 'Show the branch and commit counts beside the directory.', type: 'boolean', default: true },
];

const interval = 15_000;
const services = new WeakMap();
const identity = (machine, folder) => JSON.stringify([machine, worktreePathKey(folder)]);

export function branchInfo(output) {
  const head = /^# branch\.head (.+)$/m.exec(output)?.[1];
  const oid = /^# branch\.oid ([a-f0-9]+)$/m.exec(output)?.[1];
  const branch = head === '(detached)' ? oid?.slice(0, 8) : head;
  const counts = /^# branch\.upstream /m.test(output) && /^# branch\.ab \+(\d+) -(\d+)$/m.exec(output);
  const [, ahead, behind] = counts || [];
  return { branch, counts: [Number(ahead) && '↑' + ahead, Number(behind) && '↓' + behind].filter(Boolean).join(' ') };
}

// Discover each visible directory once per pass. Subdirectories in one checkout
// share branch queries, while linked checkouts share only the repository name.
export function createReports(ctx) {
  const folders = new Map();
  let timer, running = false, stopped = false;
  function schedule() {
    clearTimeout(timer);
    if (running || stopped || !folders.size || ctx.signal.aborted) return;
    const next = Math.min(...Array.from(folders.values(), item => item.due));
    timer = setTimeout(refresh, Math.max(0, next - Date.now()));
  }
  async function refresh() {
    running = true;
    const now = Date.now();
    const due = [];
    const checkouts = new Map();
    for (const item of folders.values()) {
      if (item.due <= now) due.push(item);
      else if (item.checkout) checkouts.set(item.checkout.key, item.checkout);
    }
    const pending = due.values();
    const current = item => !ctx.signal.aborted && folders.get(item.id) === item;
    async function worker() {
      for (const item of pending) {
        if (!current(item)) continue;
        const { machine, folder } = item;
        item.checkout = undefined;
        let result;
        try {
          const paths = await runGit(ctx, machine, folder, 'rev-parse', '--path-format=absolute',
            '--show-toplevel', '--git-common-dir');
          if (!current(item)) continue;
          const [root, common] = paths.split(/\r?\n/);
          if (!root || !common) throw Error('Missing checkout');
          const key = identity(machine, root);
          if (!checkouts.has(key)) {
            // Exclude file changes. Only the branch headers and local upstream refs matter.
            const status = runGit(ctx, machine, root, '--no-optional-locks', 'status', '--porcelain=v2',
              '--branch', '--ahead-behind', '--untracked-files=no', '--ignore-submodules=all', '--', ':(exclude)**')
              .then(branchInfo);
            checkouts.set(key, { key, status, due: now + interval });
          }
          const repository = common.replace(/[/\\]\.git[/\\]?$/, '').split(/[/\\]/).pop();
          const checkout = checkouts.get(key);
          result = { repository, ...await checkout.status };
          item.checkout = checkout;
        } catch { /* Missing Git, inaccessible checkout or disconnected machine. */ }
        if (!current(item)) continue;
        item.due = item.checkout?.due ?? Date.now() + interval;
        item.result = result;
        for (const notify of item.listeners) notify(result);
      }
    }
    try { await Promise.all(Array.from({ length: 4 }, worker)); }
    finally { running = false; schedule(); }
  }
  return {
    watch(machine, folder, notify) {
      if (stopped || ctx.signal.aborted) return () => {};
      const id = identity(machine, folder);
      const item = folders.get(id) ?? { id, machine, folder, listeners: new Set(), due: 0 };
      folders.set(id, item);
      item.listeners.add(notify);
      notify(item.result);
      schedule();
      return () => {
        item.listeners.delete(notify);
        if (!item.listeners.size && folders.get(id) === item) folders.delete(id);
        schedule();
      };
    },
    stop() { stopped = true; folders.clear(); clearTimeout(timer); },
  };
}

export function reports(ctx) {
  const service = createReports(ctx);
  services.set(ctx, service);
  return () => { service.stop(); services.delete(ctx); };
}

function Report({ ctx, placement, pane }) {
  const { React, html } = ctx;
  const { machine, cwd, spaceLabel } = placement;
  const anchor = React.useRef(null);
  const [info, setInfo] = React.useState();
  React.useEffect(() => {
    const service = services.get(ctx);
    if (!service) return;
    let stop;
    let mounted = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!mounted) return;
      if (entry.isIntersecting && !ctx.signal.aborted) stop ??= service.watch(machine, cwd, setInfo);
      else { stop?.(); stop = undefined; setInfo(undefined); }
    });
    observer.observe(anchor.current);
    return () => { mounted = false; observer.disconnect(); stop?.(); };
  }, [ctx, machine, cwd]);
  const name = pane ? info?.branch : info?.repository === spaceLabel ? '' : info?.repository;
  const counts = info?.counts;
  const marker = React.createElement('span', { ref: anchor, 'aria-hidden': true,
    style: { position: 'absolute', width: 1, height: 1, pointerEvents: 'none' } });
  const style = { display: 'inline-flex', alignItems: 'center', minWidth: 0, gap: 4,
    fontSize: 10, lineHeight: '16px', whiteSpace: 'nowrap', color: 'var(--plug-muted)',
    pointerEvents: 'none', ...(pane ? {} : { maxWidth: '43%', marginLeft: 'auto' }) };
  return React.createElement(React.Fragment, null, marker,
    (name || counts) && html`<span style=${style} data-git-report=${pane ? 'branch' : 'repository'} data-plug-end=${pane ? undefined : ''}>
      ${pane && name && html`<span aria-hidden="true">·</span>`}
      ${name && html`<span style=${{ overflow: 'hidden', textOverflow: 'ellipsis' }}>${name}</span>`}
      ${counts && html`<span style=${{ color: 'var(--plug-accent)' }}>${counts}</span>`}
    </span>`);
}

function panel(pane) {
  return { render(ctx, placement) {
    if (!ctx.getSetting(pane ? 'branch.enabled' : 'repository.enabled')) return null;
    const cwd = pane ? placement.cwd : placement.terminals && source(placement);
    if (!cwd) return null;
    return ctx.React.createElement(Report, { ctx, placement: { ...placement, cwd }, pane, key: identity(placement.machine, cwd) });
  } };
}

export const reportPanels = { 'space.inline': panel(false), 'pane.header': panel(true) };
