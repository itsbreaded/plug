// Read the full upstream ref and remote separately. Neither remote nor branch
// names can be recovered reliably by splitting a display label on a slash.
async function branchInfo(repo) {
  // Compare Git's effective fetch and push URLs, including rewrites and extra
  // push destinations. Keep this output private to the menu, as URLs may include credentials.
  const [remotes, endpoints, text, head] = await Promise.all([
    repo.remotes(),
    repo.read(['remote', '-v']),
    repo.read(['for-each-ref', '--format=%(refname)%09%(symref)%09%(HEAD)%09%(upstream:remotename)%09%(upstream:remoteref)',
      'refs/heads', 'refs/remotes']),
    repo.result(['rev-parse', '--verify', 'HEAD']),
  ]);
  const branches = [];
  let branch, remote, target;
  for (const line of text.split(/\r?\n/)) {
    const [ref, symbolic, current, upstream, destination] = line.split('\t');
    if (!ref || symbolic) continue;
    const local = ref.startsWith('refs/heads/');
    const name = ref.replace(/^refs\/(heads|remotes)\//, '');
    if (local && current === '*') {
      branch = name;
      remote = upstream;
      target = destination;
    } else branches.push({ ref, name, local });
  }
  const locals = new Set([branch, ...branches.filter(item => item.local).map(item => item.name)]);
  const available = branches.filter(item => item.local || !remotes.some(name =>
    item.name.startsWith(name + '/') && locals.has(item.name.slice(name.length + 1))));
  return { branches: available, remotes, endpoints, branch, remote, target, head: head.code ? null : head.stdout.trim() };
}

export function branchMenu(bindings, panel, cx) {
  const { ui: UI, widgets: { button, field }, paths: { pathIsUnder } } = bindings;
  const source = panel.source;
  const context = source.context;
  const repo = context.repo;
  const input = UI.fieldState({ placeholder: 'Find or create a branch' });
  let info, selected, error, progress;
  // Polling replaces the GitRepository object even when the worktree is unchanged.
  const open = () => panel.popup?.menu === menu && source.context === context &&
    context.root === repo.cwd && context.on === repo.on && !!context.repo;
  const close = task => panel.closePopup(task);
  input.on('change', () => { error = null; });

  function load(task) {
    info = null;
    error = null;
    task.spawn(async update => {
      try {
        info = await branchInfo(repo);
        selected = info.remotes.includes('origin') ? 'origin' : info.remotes[0];
      } catch (e) { error = e.message; }
      if (open()) update.notify();
    });
    task.notify();
  }

  function run(task, label, args, changesFiles = false) {
    if (!open() || source.busy || source.fetching || progress) return;
    const lock = source.busy = {};
    progress = label + '…';
    error = null;
    task.notify();
    task.spawn(async update => {
      try {
        const fresh = await branchInfo(repo);
        if (!open() || source.busy !== lock || !source.isCurrent(context)) return;
        if (fresh.head !== info.head || fresh.branch !== info.branch || fresh.remote !== info.remote ||
            fresh.target !== info.target || fresh.endpoints !== info.endpoints || fresh.remotes.join('\n') !== info.remotes.join('\n'))
          throw Error('Branch or remote changed. Reopen the menu and try again.');
        if (changesFiles && [...source.editor.dirtyPaths(context)].some(path => pathIsUnder(path, context.root)))
          throw Error('Save your open drafts before changing the working tree.');
        await repo.read(args, { timeout: 300000 });
        source.refsRequest = null;
        if (source.context === context) {
          source.loadRefs(update, true);
          source.refresh(update, changesFiles);
        }
        if (open()) {
          if (args[0] === 'fetch') load(update);
          else close(update);
        }
      } catch (e) {
        // Git errors can contain a configured URL with embedded credentials.
        const detail = (e.message || String(e)).replace(/(https?:\/\/)[^/\s]+@/gi, '$1');
        if (open()) error = detail;
        else bindings.actions.notify({ title: label + ' failed', body: detail, level: 'error' });
      } finally {
        progress = null;
        if (source.busy === lock) source.busy = null;
        update.notify();
      }
    });
  }

  function actions(palette) {
    const { branch, remote, target, remotes, branches, head } = info;
    const row = (...children) => UI.h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 3 } }, ...children);
    const action = (id, label, args, changesFiles = false, hint) =>
      button('branch-' + id, label, palette, (_e, task) => run(task, label, args, changesFiles), false, hint);
    const tracked = remote && target?.startsWith('refs/heads/') && remotes.includes(remote);
    const destination = tracked ? remote : selected;
    const to = tracked ? target : 'refs/heads/' + branch;
    const query = input.value().trim();
    const needle = query.toLowerCase();
    const matches = query ? branches.filter(item => item.name.toLowerCase().includes(needle)) : branches;
    const create = query && query !== branch && !branches.some(item => item.local && item.name === query);
    return UI.h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
      UI.h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } },
        branch || (head ? 'Detached at ' + head.slice(0, 8) : 'No commits yet')),
      branch && destination && UI.h('div', { style: { color: palette.muted, overflowWrap: 'anywhere' } },
        (tracked ? 'Tracking ' : 'Publish to ') + destination + '/' + to.slice(11)),
      branch && !tracked && remotes.length > 1 && row(...remotes.map(name =>
        button('branch-remote-' + name, name, palette, (_e, task) => { selected = name; task.notify(); }, selected === name))),
      remotes.length ? row(
        action('fetch', 'Fetch', ['fetch', '--all'], false, 'Fetch all remotes'),
        tracked && action('pull', 'Pull', ['pull', '--ff-only', '--no-rebase', '--no-autostash', '--', remote, target],
          true, 'Pull fast-forward only'),
        branch && action('push', tracked ? 'Push' : 'Publish',
          ['push', '--no-follow-tags', ...(tracked ? [] : ['--set-upstream']), '--', destination, 'refs/heads/' + branch + ':' + to]),
      ) : UI.h('div', { style: { color: palette.muted } }, 'No Git remote configured'),
      row(field('branch-search', input, palette),
        head && create && button('branch-create', 'Create', palette, (_e, task) => {
          if (query.startsWith('-') || query.includes('@{') || query === 'HEAD') {
            error = 'Enter a valid Git branch name.';
            task.notify();
            return;
          }
          run(task, 'Create', ['switch', '--create', query, 'HEAD'], true);
        }, false, 'Create and switch from HEAD')),
      ...[true, false].map(local => {
        const items = matches.filter(item => item.local === local);
        if (!items.length) return null;
        return UI.h('div', { key: String(local), style: { display: 'flex', flexDirection: 'column', gap: 1 } },
          UI.h('div', { style: { color: palette.muted, padding: 4 } }, local ? 'Switch branch' : 'Track remote branch'),
          ...items.slice(0, 60).map(item => UI.decorate(
            action('switch-' + item.ref, item.name, local ? ['switch', '--no-guess', '--', item.name]
              : ['switch', '--track', '--', item.ref], true),
            { key: item.ref, style: { justifyContent: 'flex-start', overflow: 'hidden', whiteSpace: 'nowrap' } })),
          items.length > 60 && UI.h('div', {}, 'Type to narrow results'));
      }),
    );
  }

  const menu = {
    render(palette, { left, top, width }) {
      const pending = progress || (source.busy || source.fetching ? 'Git operation in progress…' : null);
      return UI.h('div', {
        'data-files-id': 'branch-menu',
        onMouseDown: UI.bind((_e, task) => task.stop_propagation(), 'left'),
        onWheel: UI.bind((_e, task) => task.stop_propagation()),
        style: { display: 'flex', flexDirection: 'column', position: 'absolute', left, top, width,
          maxHeight: 'calc(100% - ' + (top + 8) + 'px)', overflowY: 'auto', border: '1px solid ' + palette.accent,
          borderRadius: 6, background: palette.popover, color: palette.foreground, padding: 8, fontSize: 12 },
      }, UI.h('div', { style: { display: 'flex', flexDirection: 'column', flex: 'none', gap: 5 } },
        error && UI.h('div', { style: { color: palette.ansi1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, error),
        pending || (info ? actions(palette) : error
          ? button('branch-retry', 'Retry', palette, (_e, task) => load(task)) : 'Loading branches…')));
    },
  };
  load(cx);
  return menu;
}
