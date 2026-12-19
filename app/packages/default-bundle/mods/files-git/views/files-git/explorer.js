import { fileActions } from './explorer-actions.js';

export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const FileActions = fileActions(plugBindings);

  const exec = plugBindings.actions.exec;
  const window = plugBindings.actions.window;

  const joinPath = plugBindings.paths.joinPath;
  const normalizePath = plugBindings.paths.normalizePath;
  const pathKey = plugBindings.paths.pathKey;

  const pathIsContained = plugBindings.fileAccess.pathIsContained;

  const INDENT = plugBindings.changeTree.INDENT;

  const panelSettings = plugBindings.panelSettings.panelSettings;

  const psLiteral = plugBindings.psQuote.psLiteral;

  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const fileSplit = plugBindings.widgets.fileSplit;
  const iconButton = plugBindings.widgets.iconButton;
  const message = plugBindings.widgets.message;
  const moveIndex = plugBindings.widgets.moveIndex;
  const tip = plugBindings.widgets.tip;

  // Keep the shipped Files mod's UTF-8 Windows listing and literal path handling.
  async function listDirectory(path, on, options = {}) {
    const limit = options.limit ?? 500;
    const foldersOnly = options.foldersOnly === true;
    const windowsDirectory = async () => {
      const dir = foldersOnly
        ? '$true'
        : '($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ' +
          '($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0]))))))';
      const script =
        '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); ' +
        '& { param($p) @(Get-ChildItem -LiteralPath $p -Force ' +
        (foldersOnly ? '-Directory ' : '') +
        "-ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First " +
        (limit + 1) +
        ' | ForEach-Object { ' +
        '@{ name=$_.Name; dir=' +
        dir +
        ' } }) | ConvertTo-Json -Compress } ' +
        psLiteral(path);
      const result = await exec('powershell', ['-NoProfile', '-Command', script], { on });
      if (result.code !== 0) throw new Error(result.stderr.trim() || 'Cannot list this folder');
      const entries = JSON.parse(result.stdout || '[]');
      return Array.isArray(entries) ? entries : [entries];
    };
    if (!on && window()?.platform === 'windows') return windowsDirectory();
    const filter = foldersOnly ? '[ -d "$p" ] || continue;' : 'if [ -d "$p" ]; then kind=d; else kind=f; fi;';
    const print = foldersOnly ? 'printf "d\\0%s\\0" "$name"' : 'printf "%s\\0%s\\0" "$kind" "$name"';
    const script =
      'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; ' +
      filter +
      ' ' +
      print +
      '; n=$((n+1)); [ "$n" -gt ' +
      limit +
      ' ] && break; done; test -d "$1"';
    let result;
    try {
      result = await exec('sh', ['-c', script, 'files', path], { on });
    } catch (error) {
      if (on && String(error).includes('cannot start sh: program not found')) return windowsDirectory();
      throw error;
    }
    if (result.code !== 0) throw new Error(result.stderr.trim() || 'Cannot list this folder');
    const fields = result.stdout.split('\0'),
      entries = [];
    for (let i = 0; i + 1 < fields.length; i += 2) entries.push({ name: fields[i + 1], dir: fields[i] === 'd' });
    return entries;
  }

  class Explorer {
    constructor(cx, editor, autoScroll, openDiff, openQuick, isVisible, onExpanded, onSelect) {
      this.editor = editor;
      this.autoScroll = autoScroll;
      this.openDiff = openDiff;
      this.openQuick = openQuick;
      this.isVisible = isVisible;
      this.onExpanded = onExpanded;
      this.onSelect = onSelect;
      this.listFocus = cx.focus_handle();
      this.scroll = UI.target();
    }

    visit(context, expanded) {
      this.menu = null;
      this.state = { expanded: new Set(expanded), selected: null, cursor: null, listVisible: true };
      this.entries = new Map();
      this.pending = new Map();
      this.error = null;
      this.limitedFolders = new Set();
      this.stale = true;
      this.context = context;
      this.pendingReveal = null;
    }

    // A tab can have expanded folders the previous tab did not show.
    ensure(cx) {
      const context = this.context;
      if (!context?.cwd) return;
      const missing = this.stale ? null : ['', ...this.state.expanded].filter((path) => !this.entries.has(path));
      if (missing && !missing.length) {
        this.revealPending(cx);
        return;
      }
      cx.spawn(async (task) => {
        const changed = missing ? await this.loadMissing(context, missing) : await this.refresh(context);
        if (changed && this.context === context && this.isVisible()) task.notify();
        if (this.context === context) this.revealPending(task);
      });
    }

    async loadMissing(context, paths) {
      let changed = false;
      for (const path of paths) {
        if (this.context !== context) break;
        if (!this.entries.has(path)) changed = (await this.loadFolder(context, path)) || changed;
      }
      return changed;
    }

    async loadFolder(context, path) {
      if (this.pending.has(path)) return this.pending.get(path);
      const pending = this.pending;
      const load = (async () => {
        let entries,
          error = null,
          limited = false;
        try {
          const limit = panelSettings().listLimit;
          const target = path ? joinPath(context.cwd, path) : context.cwd;
          if (path && !(await pathIsContained(target, context.cwd, context.on))) {
            throw new Error('Refusing to list a linked folder or a path outside Explorer');
          }
          entries = await listDirectory(target, context.on, { limit });
          entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
          limited = entries.length > limit;
          entries = entries.slice(0, limit);
        } catch (failure) {
          error = String(failure);
          if (path) entries = [{ name: error, error: true }];
        } finally {
          pending.delete(path);
        }
        if (pending !== this.pending || context !== this.context || (path && !this.state.expanded.has(path)))
          return false;
        const old = this.entries.get(path);
        const different =
          entries &&
          (!old ||
            old.length !== entries.length ||
            entries.some(
              (entry, i) =>
                entry.name !== old[i].name || entry.dir !== old[i].dir || entry.error !== old[i].error,
            ));
        const changed =
          !!different || this.limitedFolders.has(path) !== limited || (!path && this.error !== error);
        if (different) this.entries.set(path, entries);
        if (limited) this.limitedFolders.add(path);
        else this.limitedFolders.delete(path);
        if (!path) this.error = error;
        return changed;
      })();
      pending.set(path, load);
      return load;
    }

    async refresh(context) {
      if (!context.cwd || this.context !== context) return false;
      this.stale = false;
      // Older listings may have started before the invalidation; don't reuse them.
      const pending = (this.pending = new Map());
      for (const path of this.entries.keys()) {
        if (path && !this.state.expanded.has(path)) {
          this.entries.delete(path);
          this.limitedFolders.delete(path);
        }
      }
      let changed = await this.loadFolder(context, '');
      if (pending !== this.pending) return changed;
      for (const path of this.state.expanded) {
        if (pending !== this.pending) return changed;
        changed = (await this.loadFolder(context, path)) || changed;
      }
      return changed;
    }

    toggle(path, cx) {
      if (this.state.expanded.has(path)) {
        for (const entry of this.state.expanded) {
          if (entry === path || entry.startsWith(`${path}/`)) {
            this.state.expanded.delete(entry);
            this.entries.delete(entry);
            this.limitedFolders.delete(entry);
          }
        }
      } else {
        this.state.expanded.add(path);
        const context = this.context;
        cx.spawn(async (task) => {
          if ((await this.loadFolder(context, path)) && this.isVisible()) task.notify();
        });
      }
      this.onExpanded(this.state.expanded);
      cx.notify();
    }

    select(path, cx, focus = false, reveal = true) {
      path = normalizePath(path);
      this.state.selected = path;
      this.onSelect?.(path);
      if (focus) this.listFocus.focus();
      this.editor.open(this.context, path, cx, focus);
      if (reveal) this.reveal(path, cx);
    }

    remember(path) {
      if (path) this.state.selected = normalizePath(path);
    }

    // Restore a remembered file after its tree loads; Go to File can reveal
    // immediately because the tree is already there.
    restore(path, cx) {
      this.select(path, cx, false, false);
      this.pendingReveal = normalizePath(path);
      if (!this.stale && this.entries.has('')) this.revealPending(cx);
      else this.ensure(cx);
    }

    revealPending(cx) {
      if (!this.pendingReveal) return;
      const path = this.pendingReveal;
      this.pendingReveal = null;
      this.reveal(path, cx);
    }

    reveal(path, cx) {
      const context = this.context;
      const rootText = normalizePath(context.cwd).replace(/\/+$/, '');
      const pathText = normalizePath(path).replace(/\/+$/, '');
      const root = pathKey(rootText);
      const normalized = pathKey(pathText);
      if (normalized === root || !normalized.startsWith(`${root}/`)) return;
      // Keep the tree's spelling in the relative path; only the comparison folds.
      const relative = pathText.slice(rootText.length + 1);
      const folders = relative.split('/').slice(0, -1);
      let changed = false,
        folder = '';
      for (let i = 0; i < folders.length; i++) {
        folder = folders[i] = folder ? `${folder}/${folders[i]}` : folders[i];
        if (!this.state.expanded.has(folder)) {
          this.state.expanded.add(folder);
          changed = true;
        }
      }
      if (changed) this.onExpanded(this.state.expanded);
      cx.spawn(async (task) => {
        if (!this.entries.has('')) await this.loadFolder(context, '');
        for (const folder of folders) {
          if (this.context !== context || !this.state.expanded.has(folder)) return;
          if (!this.entries.has(folder)) await this.loadFolder(context, folder);
        }
        if (this.context !== context) return;
        const index = this.rows().findIndex((row) => pathKey(joinPath(context.cwd, row.path)) === normalized);
        if (index >= 0) {
          this.scroll.scroll_to_item(index, 'center');
          task.notify();
        }
      });
    }

    openRow(row, cx) {
      this.state.cursor = row.path;
      if (row.dir) this.toggle(row.path, cx);
      else {
        this.select(joinPath(this.context.cwd, row.path), cx, false, false);
        // Docked, the preview replaces the focused list: hand the keyboard back
        // to the panel so Ctrl+F and Escape still work.
        this.editor.returnFocus(cx);
      }
    }

    back(cx) {
      this.state.selected = null;
      this.onSelect?.(null);
      // The file (and its Find bar) leaves the screen. Keeping the bar open in
      // the still-loaded editor would show it again, unopened, when the file is
      // reopened. The list takes the keyboard, so do not restore focus here.
      this.editor.closeFind(cx, false);
      cx.notify();
      if (this.state.listVisible === false) return false;
      this.listFocus.focus();
      return true;
    }

    focusList() {
      if (!this.state) return;
      if (this.state.cursor === null) this.state.cursor = this.rows().find((row) => !row.error)?.path ?? null;
      this.listFocus.focus();
    }

    key(event, cx) {
      if (event.modifiers.control || event.modifiers.platform || event.modifiers.alt) return;
      if (!['up', 'down', 'left', 'right', 'enter'].includes(event.key)) return;
      const rows = this.rows();
      const items = rows.filter((row) => !row.error);
      const index = items.findIndex((row) => row.path === this.state.cursor);
      const current = items[index];
      if (event.key === 'up' || event.key === 'down') {
        const next = items[moveIndex(index, event.key, items.length)];
        if (!next) return;
        this.state.cursor = next.path;
        this.scroll.scroll_to_item(rows.indexOf(next));
      } else if (!current) return;
      else if (event.key === 'enter') this.openRow(current, cx);
      else if (event.key === 'right' && current.dir && !this.state.expanded.has(current.path))
        this.toggle(current.path, cx);
      else if (event.key === 'left' && current.dir && this.state.expanded.has(current.path))
        this.toggle(current.path, cx);
      else if (event.key === 'left' && current.path.includes('/')) {
        this.state.cursor = current.path.slice(0, current.path.lastIndexOf('/'));
        this.scroll.scroll_to_item(rows.findIndex((row) => row.path === this.state.cursor));
      } else return;
      cx.stop_propagation();
      cx.notify();
    }

    changes(path) {
      const context = this.context;
      if (!context.root || !context.snapshot) return [];
      const root = normalizePath(context.root).replace(/\/$/, ''),
        full = normalizePath(path);
      const relative = full.startsWith(`${root}/`) ? full.slice(root.length + 1) : null;
      return ['staged', 'changes', 'conflicts'].flatMap((group) => {
        const file = context.snapshot[group].find((entry) => entry.path === relative);
        return file ? [{ group, file }] : [];
      });
    }

    rows() {
      const rows = [];
      const limit = panelSettings().listLimit;
      const visit = (folder, depth) => {
        if (depth > 40) return;
        for (const entry of this.entries.get(folder) ?? []) {
          if (rows.length >= limit) return;
          const path = folder ? `${folder}/${entry.name}` : entry.name;
          rows.push({ ...entry, path, depth });
          if (entry.dir && this.state.expanded.has(path)) visit(path, depth + 1);
        }
      };
      visit('', 0);
      return rows;
    }

    render(palette, expanded, fileView, hoverOn = true) {
      this.hoverRows = hoverOn !== false;
      const rows = this.rows();
      const open = this.state.selected;
      const context = this.context;
      const actions = (row, position, cx) => {
        if (!context?.cwd || this.context !== context) return;
        const path = row?.path || '';
        const folder = row?.dir ? path : path.slice(0, path.lastIndexOf('/') + 1).replace(/\/$/, '');
        this.menu = { context, position, target: { folder, file: row?.dir ? null : row?.name } };
        cx.notify();
      };
      const dirty = new Set([...this.editor.dirtyPaths(context)].map(pathKey));
      const marks = new Map();
      if (this.context.root && this.context.snapshot) {
        for (const group of ['staged', 'changes', 'conflicts']) {
          for (const file of this.context.snapshot[group])
            marks.set(pathKey(joinPath(this.context.root, file.path)), file.status);
        }
      }
      const listVisible = this.state.listVisible !== false;
      const toggleList = (_e, cx) => {
        this.autoScroll.stop(cx);
        this.state.listVisible = !listVisible;
        cx.notify();
      };
      const tree = UI.decorate(
        UI.when(
          UI.h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, minHeight: 0 } },
            UI.h(
              'div',
              { style: { display: 'flex', paddingInline: 7, paddingBlock: 5, gap: 4, alignItems: 'center' } },
              button('explorer-open', 'Go to File…', palette, (event, cx) => this.openQuick(cx, event)),
              button('explorer-new', '+', palette, (_event, cx) => actions(null, null, cx), false, 'New file'),
              this.menu && this.menu.context === context
                ? UI.h(FileActions, { explorer: this, menu: this.menu, palette })
                : null,
              UI.h('div', { style: { flex: '1 1 0%' } }),
              expanded
                ? iconButton(
                    'explorer-list-toggle',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 14, height: 14 } },
                      UI.icon('mods/workspace-chrome/chevron-left.svg'),
                    ),
                    palette,
                    toggleList,
                    { hint: 'Collapse file list' },
                  )
                : null,
            ),
            !!this.error || !rows.length
              ? message(
                  this.error ||
                    (context.cwd && !this.entries.has('') && (this.pending.has('') || !context.loaded)
                      ? 'Loading files…'
                      : 'No files'),
                  palette,
                )
              : null,
          ),
          rows.length > 0,
          (node) =>
            UI.decorate(
              node,
              {},
              this.autoScroll.bind(
                UI.h(
                  'div',
                  {
                    'data-files-id': 'explorer-scroll-region',
                    style: { flex: '1 1 0%', minHeight: 0, minWidth: 0, position: 'relative' },
                  },
                  UI.h(
                    'div',
                    { style: { position: 'absolute', inset: 0 } },
                    UI.h(
                      'div',
                      {
                        'data-files-id': 'explorer-keyboard-tree',
                        tabIndex: 0,
                        'aria-label': 'Explorer files',
                        onKeyDown: UI.bind((event, cx) => this.key(event, cx)),
                        ref: UI.attach(this.listFocus),
                        style: { width: '100%', height: '100%' },
                      },
                      UI.h(UI.VirtualList, {
                        'data-files-id': 'explorer-tree',
                        count: rows.length,
                        height: 24,
                        rowKey: (index) => rows[index].path,
                        build: (range) =>
                          rows.slice(range.start, range.end).map((row) => {
                            if (row.error) return message(cleanLabel(row.name), palette);
                            const full = joinPath(this.context.cwd, row.path);
                            const fullKey = pathKey(full);
                            const mark = marks.get(fullKey);
                            const child = UI.when(
                              UI.h('div', {
                                'data-files-id': `explorer-${row.path}`,
                                onContextMenu: (event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  UI.invoke((_, cx) => actions(row, { x: event.clientX, y: event.clientY }, cx));
                                },
                                style: {
                                  display: 'flex',
                                  height: 24,
                                  paddingLeft: 6 + row.depth * INDENT,
                                  paddingRight: 8,
                                  gap: 5,
                                  alignItems: 'center',
                                  cursor: 'pointer',
                                  ...(this.hoverRows ? { '--fg-hover-background': palette.hover } : {}),
                                },
                              }),
                              (open && pathKey(open) === fullKey) || this.state.cursor === row.path,
                              (item) => UI.decorate(item, { style: { background: palette.selected } }),
                            );
                            const arrow = this.state.expanded.has(row.path) ? '⌄' : '›';
                            return UI.decorate(
                              child,
                              {},
                              UI.h(
                                'div',
                                { style: { width: 9, flex: 'none', color: palette.dim } },
                                row.dir ? arrow : '',
                              ),
                              UI.h(
                                'div',
                                { style: { flex: 'none', width: 14, height: 14, color: palette.muted } },
                                UI.icon(`mods/files/${row.dir ? 'folder' : 'file'}.svg`),
                              ),
                              UI.h(
                                'div',
                                {
                                  style: {
                                    width: 10,
                                    flex: 'none',
                                    color: !mark
                                      ? palette.muted
                                      : mark === 'D' || mark === '!'
                                        ? palette.ansi1
                                        : /[AU]/.test(mark)
                                          ? palette.ansi2
                                          : palette.ansi3,
                                  },
                                },
                                row.dir ? '' : (mark ?? ''),
                              ),
                              UI.h(
                                'div',
                                { style: { width: 8, flex: 'none', color: palette.ansi3 } },
                                !row.dir && dirty.has(fullKey) ? '●' : null,
                              ),
                              UI.decorate(
                                tip(
                                  UI.h('div', {
                                    style: {
                                      flex: '1 1 0%',
                                      minWidth: 0,
                                      whiteSpace: 'nowrap',
                                      textOverflow: 'ellipsis',
                                      overflow: 'hidden',
                                    },
                                  }),
                                  cleanLabel(row.path),
                                ),
                                {},
                                cleanLabel(row.name),
                              ),
                            );
                          }),
                        onItemClick: (path, cx) => {
                          if (this.context !== context) return;
                          const row = rows.find((entry) => entry.path === path);
                          if (!row || row.error) return;
                          this.listFocus.focus();
                          this.openRow(row, cx);
                        },
                        ref: UI.attach(this.scroll),
                        style: { width: '100%', height: '100%' },
                      }),
                    ),
                  ),
                ),
                'explorer',
                this.scroll,
                24,
                palette,
              ),
            ),
        ),
        {},
        this.limitedFolders.has('') ||
          [...this.state.expanded].some((path) => this.limitedFolders.has(path)) ||
          rows.length >= panelSettings().listLimit
          ? message('File tree display limit reached', palette)
          : null,
      );
      const preview = UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, flex: '1 1 0%' } },
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              paddingInline: 7,
              gap: 3,
              alignItems: 'center',
              height: 29,
              flex: 'none',
              borderBottom: '1px solid',
              borderColor: palette.border,
            },
          },
          !expanded || !listVisible
            ? button(
                'explorer-list-back',
                '← Files',
                palette,
                (_e, cx) => {
                  if (this.state.listVisible === false) {
                    this.state.listVisible = true;
                    this.listFocus.focus();
                    cx.notify();
                    return;
                  }
                  this.back(cx);
                },
                false,
                'Back to files',
              )
            : null,
          !listVisible
            ? button('explorer-open-collapsed', 'Go to File…', palette, (event, cx) => this.openQuick(cx, event))
            : null,
          UI.h(
            'div',
            {
              style: {
                flex: '1 1 0%',
                minWidth: 0,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
                color: palette.muted,
              },
            },
            cleanLabel(open?.split(/[\\/]/).pop()),
          ),
          open
            ? this.changes(open).map(({ group, file }) =>
                button(
                  `explorer-diff-${group}`,
                  group === 'staged' ? 'Staged diff' : group === 'conflicts' ? 'Conflict' : 'Diff',
                  palette,
                  (_e, cx) => this.openDiff(group, file, cx),
                ),
              )
            : [],
        ),
        open ? fileView : message('Select a file', palette),
      );
      // Docked, the tree is the navigation surface; a file replaces it.
      if (!expanded && !open) return tree;
      if (!expanded) return preview;
      if (!listVisible) {
        return UI.h(
          'div',
          { style: { display: 'flex', flex: '1 1 0%', minHeight: 0, minWidth: 0, alignItems: 'stretch' } },
          UI.h(
            'div',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                flex: 'none',
                width: 26,
                height: '100%',
                minHeight: 0,
                paddingTop: 4,
                alignItems: 'center',
                justifyContent: 'flex-start',
                background: palette.background,
              },
            },
            iconButton(
              'explorer-list-toggle',
              UI.h(
                'div',
                { style: { flex: 'none', width: 14, height: 14 } },
                UI.icon('mods/workspace-chrome/chevron-right.svg'),
              ),
              palette,
              toggleList,
              { selected: true, hint: 'Expand file list' },
            ),
          ),
          UI.decorate(preview, { style: { flex: '1 1 0%' } }),
        );
      }
      return fileSplit(
        expanded ? 'git-explorer-expanded' : 'git-explorer-docked',
        expanded ? 270 : 215,
        tree,
        preview,
      );
    }
  }

  return { listDirectory: listDirectory, Explorer: Explorer };
}
