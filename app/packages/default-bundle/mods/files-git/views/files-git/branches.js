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
  let info, selected, error, progress, fetched = false, restoreFocus = false;
  // Polling replaces the GitRepository object even when the worktree is unchanged.
  const open = () => panel.popup?.menu === menu && source.context === context &&
    context.root === repo.cwd && context.on === repo.on && !!context.repo;
  const close = task => panel.closePopup(task);

  function load(task) {
    info = null;
    error = null;
    task.spawn(async update => {
      try {
        info = await branchInfo(repo);
        if (!open()) return;
        filter();
        input.focus();
        selected = info.remotes.includes('origin') ? 'origin' : info.remotes[0];
      } catch (e) { error = e.message; }
      if (open()) update.notify();
    });
    task.notify();
  }

  function run(task, label, args, changesFiles = false) {
    if (!open() || source.busy || source.fetching || progress) return;
    const lock = source.busy = {};
    fetched = false;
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
          if (args[0] === 'fetch') {
            info = await branchInfo(repo);
            if (!open()) return;
            if (!info.remotes.includes(selected)) selected = info.remotes[0];
            filter();
            fetched = true;
          } else close(update);
        }
      } catch (e) {
        // Git errors can contain a configured URL with embedded credentials.
        const detail = (e.message || String(e)).replace(/(https?:\/\/)[^/\s]+@/gi, '$1');
        if (open()) error = detail;
        else bindings.actions.notify({ title: label + ' failed', body: detail, level: 'error' });
      } finally {
        progress = null;
        if (source.busy === lock) source.busy = null;
        restoreFocus = open();
        update.notify();
      }
    });
  }

  const h = UI.h;
  const list = UI.target();
  const icon = path => h('span', { style: { display: 'flex', flex: 'none', width: 13, height: 13 } },
    UI.icon('mods/' + path + '.svg'));
  const clip = { minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' };
  let creating = false, cursor = -1, rows = [];
  function filter() {
    cursor = -1;
    rows = [];
    const query = input.value().trim().toLowerCase();
    if (info && !creating) {
      for (const local of [true, false]) {
        const items = info.branches.filter(item => item.local === local && item.name.toLowerCase().includes(query));
        if (!items.length) continue;
        rows.push({ heading: local ? 'Local branches' : 'Remote branches', count: items.length }, ...items);
      }
    }
    if (list.element) list.element.scrollTop = 0;
  }
  input.on('change', () => {
    error = null;
    filter();
  });

  function newMode(task, enabled) {
    creating = enabled;
    if (enabled) input.set_value('');
    input.options.placeholder = enabled ? 'New branch name' : 'Find or create a branch';
    error = null;
    filter();
    input.focus();
    task.notify();
  }

  function create(task) {
    const name = input.value().trim();
    if (!name || name === info.branch || info.branches.some(item => item.local && item.name === name)) return;
    if (name.startsWith('-') || name.includes('@{') || name === 'HEAD') {
      error = 'Enter a valid Git branch name.';
      task.notify();
      return;
    }
    run(task, 'Create', ['switch', '--create', name, 'HEAD'], true);
  }

  function switchTo(item, task) {
    run(task, 'Switch', item.local ? ['switch', '--no-guess', '--', item.name]
      : ['switch', '--track', '--', item.ref], true);
  }

  function key(event, task) {
    if (event.key === 'escape' && creating) {
      task.stop_propagation();
      return newMode(task, false);
    }
    if (!input.is_focused() || !info || progress) return;
    if (event.key === 'enter') {
      task.stop_propagation();
      if (event.is_held) return;
      if (creating && input.value().trim()) create(task);
      else if (cursor >= 0) switchTo(rows[cursor], task);
      else if (rows.length === 2 && rows[1].name === input.value().trim()) switchTo(rows[1], task);
    } else if (rows.length && ['up', 'down'].includes(event.key)) {
      task.stop_propagation();
      do { cursor = bindings.widgets.moveIndex(cursor, event.key, rows.length); } while (rows[cursor].heading);
      list.scroll_to_item(cursor);
      task.notify();
    }
  }

  function branchList(palette) {
    return h(UI.VirtualList, {
      'data-files-id': 'branch-list', ref: UI.attach(list), count: rows.length, height: 25,
      style: { minHeight: 25, maxHeight: 275, height: rows.length * 25, flexShrink: 1 },
      rowKey: i => rows[i].ref || rows[i].heading,
      build: ({ start, end }) => rows.slice(start, end).map((item, offset) => {
        if (item.heading) return h('div', { style: { display: 'flex', alignItems: 'center',
          gap: 6, color: palette.muted, fontSize: 11, paddingInline: 7 } },
          h('strong', {}, item.heading), item.count);
        const active = cursor === start + offset;
        const label = (item.local ? 'Switch to ' : 'Track ') + item.name;
        return bindings.widgets.activate(h('div', {
          'data-files-id': 'branch-switch-' + item.ref, title: label,
          style: { display: 'flex', alignItems: 'center', paddingInline: 8, gap: 7, borderRadius: 4,
            cursor: 'pointer', background: active ? palette.selected : 'transparent',
            '--fg-hover-background': palette.hover },
        }, icon(item.local ? 'workspace-chrome/git-branch' : 'workspace-chrome/server'),
        h('span', { style: clip }, item.name)), label, (_e, task) => switchTo(item, task));
      }),
    });
  }

  function actions(palette) {
    const { branch, remote, target, remotes, branches, head } = info;
    const tracked = remote && target?.startsWith('refs/heads/') && remotes.includes(remote);
    const destination = tracked ? remote : selected;
    const to = tracked ? target : 'refs/heads/' + branch;
    const query = input.value().trim();
    const exists = query === branch || branches.some(item => item.local && item.name === query);
    const status = context.snapshot?.branch === branch ? context.snapshot : null;
    const row = { display: 'flex', gap: 4, alignItems: 'center', flex: 'none' };
    const flat = { background: 'transparent', gap: 5, color: palette.foreground };
    const control = (id, label, image, args, hint, count) => UI.decorate(
      button('branch-' + id, h('span', { style: row },
        icon(id === 'fetch' && fetched ? 'workspace-chrome/check' : image), label, count || null), palette,
        (_e, task) => run(task, label, args, id === 'pull'), false, hint),
      { style: { ...flat, flex: '1 1 auto', paddingInline: 4 } });
    const current = branch || (head ? 'Detached at ' + head.slice(0, 8) : 'No commits yet');
    const tracking = branch && destination && (tracked ? 'Tracking ' : 'Publish to ') + destination + '/' + to.slice(11);
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, minHeight: 0 } },
      h('div', { style: { ...row, padding: '4px 6px', flexWrap: 'wrap' } },
        icon('workspace-chrome/git-branch'),
        h('strong', { title: current, style: { ...clip, maxWidth: '90%' } }, current),
        tracking && h('span', { title: tracking, style: { ...clip, color: palette.muted, marginLeft: 'auto', fontSize: 11 } }, tracking)),
      branch && !tracked && remotes.length > 1 && h('div', { style: { ...row, flexWrap: 'wrap' } },
        ...remotes.map(name => UI.decorate(button('branch-remote-' + name, name, palette,
          (_e, task) => { selected = name; task.notify(); }, selected === name),
          { 'aria-pressed': selected === name, style: { maxWidth: '100%', ...clip,
            background: selected === name ? palette.selected : 'transparent' } }))),
      remotes.length ? h('div', { style: { ...row, background: palette.surface, borderRadius: 5, padding: 2 } },
        control('fetch', 'Fetch', 'files-git/refresh', ['fetch', '--all'], 'Fetch all remotes'),
        tracked && control('pull', 'Pull', 'files-git/arrow-down',
          ['pull', '--ff-only', '--no-rebase', '--no-autostash', '--', remote, target], 'Pull fast-forward only', status?.behind),
        branch && control('push', tracked ? 'Push' : 'Publish', 'files-git/arrow-up',
          ['push', '--no-follow-tags', ...(tracked ? [] : ['--set-upstream']), '--', destination, 'refs/heads/' + branch + ':' + to],
          (tracked ? 'Push to ' : 'Publish to ') + destination + '/' + to.slice(11), tracked && status?.ahead),
      ) : h('div', { style: { color: palette.muted, paddingInline: 6 } }, 'No Git remote configured'),
      error && h('div', { role: 'alert', style: { color: palette.ansi1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
        maxHeight: 100, overflowY: 'auto' } }, error),
      (head || branches.length > 0) && h('div', { style: { ...row, marginTop: 2 } },
        field('branch-search', input, palette),
        head && (!query || exists) && !creating && UI.decorate(button('branch-new', '+ New', palette,
          (_e, task) => newMode(task, true), false, 'New branch from HEAD'), { style: flat }),
        head && query && !exists && button('branch-create', 'Create', palette,
          (_e, task) => create(task), true, 'Create and switch from HEAD'),
        creating && UI.decorate(button('branch-cancel', 'Cancel', palette, (_e, task) => newMode(task, false)), { style: flat })),
      creating ? h('div', { style: { color: palette.muted, padding: 5, overflowWrap: 'anywhere' } },
        exists ? 'That branch already exists.' : 'Create and switch from ' + current)
        : rows.length ? branchList(palette)
        : query && h('div', { style: { color: palette.muted, padding: 5 } }, exists ? 'Already on this branch' : 'No matching branches'));
  }

  const menu = {
    render(palette, { left, top, width }) {
      const pending = progress || (source.busy || source.fetching ? 'Git operation in progress...' : null);
      return h('div', {
        'data-files-id': 'branch-menu', role: 'dialog', 'aria-label': 'Branches and remotes',
        onKeyDown: UI.bind(key),
        onMouseDown: e => e.stopPropagation(),
        onWheel: e => e.stopPropagation(),
        ref: el => {
          if (el && restoreFocus && !pending) {
            restoreFocus = false;
            input.focus();
          }
        },
        style: { display: 'flex', flexDirection: 'column', position: 'absolute', left, top, width,
          maxHeight: 'calc(100% - ' + (top + 8) + 'px)', overflowY: 'auto', border: '1px solid ' + palette.border,
          boxShadow: '0 4px 14px #0003', borderRadius: 6, background: palette.popover, color: palette.foreground,
          padding: 6, fontSize: 12 },
      }, info ? UI.decorate(actions(palette), { inert: !!pending, style: { opacity: pending ? 0.35 : 1 } })
        : error ? h('div', {}, error, button('branch-retry', 'Retry', palette, (_e, task) => load(task))) : 'Loading branches...',
      pending && info && h('div', { role: 'status', style: { position: 'absolute', inset: 0,
        display: 'grid', placeItems: 'center', pointerEvents: 'none' } },
        h('span', { style: { background: palette.popover, borderRadius: 4, padding: '5px 10px' } }, pending)));
    },
  };
  load(cx);
  return menu;
}
