export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const ROW_HEIGHT = 24;

  const { ctx } = plugBindings;

  const changeRows = plugBindings.changeTree.changeRows;
  const INDENT = plugBindings.changeTree.INDENT;
  const WORKING_GROUP_KEYS = plugBindings.changeTree.WORKING_GROUP_KEYS;

  const ComparePicker = plugBindings.comparePicker.ComparePicker;

  const joinPath = plugBindings.paths.joinPath;
  const pathKey = plugBindings.paths.pathKey;
  const pathIsUnder = plugBindings.paths.pathIsUnder;

  const DiffView = plugBindings.diff.DiffView;

  const workingPath = plugBindings.diffData.workingPath;

  const fileExists = plugBindings.fileAccess.fileExists;

  const panelSettings = plugBindings.panelSettings.panelSettings;

  const conflictMethods = plugBindings.sourceControlConflicts.conflictMethods;

  const historyMethods = plugBindings.sourceControlHistory.historyMethods;

  const notesMethods = plugBindings.sourceControlNotes.notesMethods;

  const stageMethods = plugBindings.sourceControlStage.stageMethods;

  const newState = plugBindings.sourceControlState.newState;
  const sameFileEntry = plugBindings.sourceControlState.sameFileEntry;
  const WORKING_GROUPS = plugBindings.sourceControlState.WORKING_GROUPS;

  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const field = plugBindings.widgets.field;
  const fileSplit = plugBindings.widgets.fileSplit;
  const iconButton = plugBindings.widgets.iconButton;
  const message = plugBindings.widgets.message;
  const moveIndex = plugBindings.widgets.moveIndex;
  const tip = plugBindings.widgets.tip;

  class SourceControl {
    repositories = new Map();
    rowCache = new WeakMap();

    constructor(cx, editor, autoScroll, openFile, refresh, isCurrent, isVisible, onSelect, onMode) {
      this.editor = editor;
      this.autoScroll = autoScroll;
      this.diff = new DiffView(autoScroll, editor.returnFocus, isVisible);
      this.diff.onReview = (request, id) => {
        const marks = this.review(request.group);
        if (marks.get(request.file.path)?.id !== id) marks.delete(request.file.path);
      };
      this.diff.onPartial = (range, hunk, task) => this.partialStage(range, hunk, task);
      this.diff.onNote = (note) => this.addNote(note);
      this.diff.onResolveConflict = (block, side, task) => this.askConflict(block, side, task);
      this.diff.onMarkResolved = (task) => this.markResolved(task);
      this.conflictConfirm = null;
      this.openFile = openFile;
      this.refresh = refresh;
      this.isCurrent = isCurrent;
      this.isVisible = isVisible;
      this.onSelect = onSelect;
      this.onMode = onMode;
      this.listFocus = cx.focus_handle();
      this.listScroll = UI.target();
      this.picker = new ComparePicker(cx, (task) => this.compare(task));
      this.commitInput = UI.fieldState({ placeholder: 'Commit message' });
      this.commitInput.on('submit', (_event, task) => this.commit(task));
      this.fetching = false;
      this.restored = false;
    }

    visit(context) {
      this.context = context;
      this.repositoryKey = null;
      this.state = newState();
      this.savedSelection = null;
    }

    update(context, cx, visible, filesChanged = false, retryDiff = false) {
      if (context !== this.context || !context.repo || !context.snapshot) return;
      // A view belongs to one tab and directory; Git can still discover a new root there.
      const key = JSON.stringify([context.on, context.root, context.cwd]);
      if (this.repositoryKey !== key) {
        const changedRepository = this.repositoryKey !== null;
        this.repositoryKey = key;
        if (!this.repositories.has(key)) this.repositories.set(key, newState());
        this.state = this.repositories.get(key);
        if (changedRepository) {
          // Another worktree/repository: the old diff and commit message do not apply.
          this.operation = null;
          this.refsRequest = null;
          this.busy = null;
          this.commitInput.set_value('');
          this.discardConfirm = null;
          this.conflictConfirm = null;
          this.cursor = null;
          this.problem = null;
          this.problemFile = null;
          this.diff.open(null, cx);
          // The shared editor may be showing an Explorer file; only close it for
          // a visible Source Control surface.
          if (visible) this.editor.open(context, null, cx);
        }
        this.picker.setRef('base', this.state.base);
        this.picker.setRef('target', this.state.target);
        if (this.state.mode === 'Compare' && visible) this.loadRefs(cx);
      }
      const state = this.state;
      if (!visible) {
        state.filesChanged ||= filesChanged;
        return;
      }
      const previous = state.snapshot;
      const snapshotChanged = previous !== context.snapshot;
      state.filesChanged ||= snapshotChanged || filesChanged;
      state.snapshot = context.snapshot;
      if (state.filesChanged) this.checkReviews(cx);
      this.picker.followHead(state.snapshot.branch);
      if (!this.restored) {
        this.restored = true;
        if (this.savedSelection?.mode) {
          const mode = this.savedSelection.mode;
          this.savedSelection.mode = null;
          if (mode !== this.state.mode) this.setMode(mode, cx);
        }
        if (this.diff.request) {
          state.filesChanged = false;
          return;
        }
      }
      if (this.savedSelection && this.state.mode === 'Working Tree') {
        const saved = this.savedSelection;
        this.savedSelection = null;
        if (saved.file) this.restoreSelection(saved, cx);
      }
      if (!this.diff.request && state.selection) this.refreshSelection(cx, false);
      if (state.mode === 'Compare') {
        if (state.selectionDirty) {
          state.selectionDirty = false;
          this.refreshSelection(cx);
        }
        if (retryDiff && this.diff.request?.comparison?.base && this.diff.request.comparison.target)
          this.reloadDiff(cx);
        if (state.comparison && !this.operation) {
          const dirty = state.filesChanged;
          state.filesChanged = false;
          // Re-entering Source Control shows the comparison already on screen;
          // do not resolve both tips again for a mode switch.
          if (this.skipCompareOnce && !dirty) this.skipCompareOnce = false;
          else {
            this.skipCompareOnce = false;
            this.runComparison(state.base, state.target, cx, false, dirty);
          }
        }
        return;
      }
      if (state.mode === 'History') {
        if (state.history.head !== context.snapshot.head) this.loadHistory(cx, true);
        if (retryDiff) this.refreshSelection(cx);
      } else if (state.filesChanged || retryDiff) {
        const group = state.selection?.group,
          snapshot = context.snapshot;
        this.refreshSelection(
          cx,
          retryDiff ||
            (group === 'staged'
              ? previous?.head !== snapshot.head || previous?.fingerprint !== snapshot.fingerprint
              : group === 'unpushed'
                ? previous?.head !== snapshot.head || previous?.upstreamOid !== snapshot.upstreamOid
                : true),
        );
      }
      state.filesChanged = false;
    }

    refreshSelection(cx, reload = true) {
      const selected = this.state.selection;
      if (!selected || !this.context.snapshot) return;
      const comparison = selected.group === 'comparison' ? this.state.comparison : undefined;
      let file = this.files(selected.group).find((item) => item.path === selected.file.path);
      // Saving can make a working file clean. Keep the open editor when its change row disappears.
      if (
        !file &&
        selected.edit &&
        this.canEdit({ context: this.context, group: selected.group, file: selected.file, comparison })
      ) {
        file = { path: selected.file.path, oldPath: selected.file.oldPath, status: 'M' };
      }
      if (!file) {
        this.clearFile(cx);
        return;
      }
      const request = this.diff.request;
      if (
        !request ||
        request.group !== selected.group ||
        request.comparison !== comparison ||
        !sameFileEntry(request.file, file)
      ) {
        this.selectFile(selected.group, file, cx, selected.edit, true);
      } else if (reload && (!comparison?.base || !comparison?.target)) {
        if (this.editing) this.openEditor(request, cx);
        this.reloadDiff(cx);
      }
      if (request && this.diff.request === request && this.canFindWorkingFile(request))
        this.findWorkingFile(request, cx);
    }

    reloadDiff(cx) {
      const request = this.diff.request;
      this.diff.load(cx);
      if (this.diff.markdownSide) this.diff.showMarkdown(this.diff.markdownSide, cx, true);
      // A fixed-revision comparison never reaches refreshSelection, so its
      // Open File button has to be re-probed with the diff refresh.
      if (request && this.diff.request === request && this.canFindWorkingFile(request))
        this.findWorkingFile(request, cx);
    }

    files(group) {
      if (group === 'comparison') return this.state.comparison?.files ?? [];
      if (group === 'commit') return this.state.history.files ?? [];
      const { context } = this;
      const files = context.snapshot?.[group] ?? [];
      if (group !== 'changes' || !context.snapshot) return files;
      const root = joinPath(context.root, '');
      const dirty = [...this.editor.dirtyPaths(context)];
      if (!dirty.length) return files;
      const seen = new Set([...files, ...context.snapshot.conflicts].map((file) => pathKey(file.path)));
      const unsaved = dirty
        .filter((path) => pathIsUnder(path, root))
        .map((path) => path.slice(root.length))
        .filter((path) => path && !seen.has(pathKey(path)))
        .map((path) => ({ path, status: 'M', draftOnly: true }));
      return [...files, ...unsaved];
    }

    canEdit(request) {
      const { context } = request;
      const path = workingPath(request);
      if (!path) return false;
      return (
        this.diff.request !== request ||
        !this.diff.result?.binary ||
        !!this.editor.draft(context, joinPath(context.root, path))
      );
    }

    get editing() {
      return !!this.state?.selection?.edit && !!this.diff.request && this.canEdit(this.diff.request);
    }

    openEditor(request, cx, focus = false) {
      const { context } = request;
      const working = workingPath(request);
      if (!working) return;
      const path = joinPath(context.root, working);
      const line = focus && !this.editor.draft(context, path) ? this.diff.selectedWorkingLine() : null;
      this.editor.open(context, path, cx, focus, line, true);
    }

    selectFile(group, file, cx, edit = false, refresh = false) {
      if (!this.context.snapshot || !file) return;
      const comparison = group === 'comparison' ? this.state.comparison : undefined;
      const commit = group === 'commit' ? this.state.history.commit : undefined;
      if (
        !refresh &&
        this.diff.request?.group === group &&
        this.diff.request.comparison === comparison &&
        this.diff.request.commit?.sha === commit?.sha &&
        this.state.selection?.edit === edit &&
        sameFileEntry(this.diff.request.file, file)
      ) {
        if (
          this.diff.error ||
          this.diff.markdown?.error ||
          this.diff.imagePreviews.some((preview) => preview?.error && !preview.unavailable)
        )
          this.reloadDiff(cx);
        return;
      }
      const request = { context: this.context, group, file, comparison, commit };
      this.conflictConfirm = null;
      const wasEditing = this.editing;
      if (group !== 'changes' || file.path !== this.discardConfirm?.file.path || edit)
        this.discardConfirm = null;
      this.state.selection = { group, file, edit };
      if (WORKING_GROUP_KEYS.includes(group)) this.onSelect?.({ group, file: file.path });
      this.savedSelection = null;
      this.diff.open(request, cx, refresh);
      if (this.editing) {
        this.openEditor(request, cx);
      } else if (wasEditing) this.editor.open(this.context, null, cx);
      if (this.canFindWorkingFile(request)) this.findWorkingFile(request, cx);
    }

    showEditor(edit, cx) {
      const request = this.diff.request;
      if (!request || !this.state.selection || (edit && !this.canEdit(request))) return;
      if (edit) this.diff.closeFind(cx, false);
      this.state.selection.edit = edit;
      if (edit) {
        this.editor.mode = 'Source';
        this.openEditor(request, cx, true);
      } else {
        this.editor.closeFind(cx, false);
        this.editor.open(this.context, null, cx);
        this.diff.load(cx);
        // The editor (and the keyboard) just left the screen; the diff takes the
        // panel. Without this, Escape and the arrows reach nothing.
        this.focusReader(cx);
      }
      cx.notify();
    }

    canFindWorkingFile(request) {
      return request.group === 'staged' || (request.comparison?.base && request.comparison.target);
    }

    findWorkingFile(request, cx) {
      const { context, file } = request;
      if (request.probing) return;
      request.probing = true;
      const working = workingPath(request);
      cx.spawn(async (task) => {
        let found;
        for (const relative of working ? [working] : [file.path, file.oldPath].filter(Boolean)) {
          const path = joinPath(context.root, relative);
          if (await fileExists(path, context.on).catch(() => false)) {
            found = path;
            break;
          }
        }
        if (this.diff.request === request && request.openPath !== found) {
          request.openPath = found;
          if (this.isVisible()) task.notify();
        }
        request.probing = false;
      });
    }

    fromExplorer(group, file, cx) {
      this.setMode('Working Tree', cx);
      this.selectFile(group, file, cx);
      this.focusReader(cx);
    }

    // Docked, a selected file replaces the focused list with the diff or the
    // editor. Put the keyboard back on a rendered surface so Ctrl+F and Escape
    // reach the panel instead of nowhere (a Markdown diff has no diff handle).
    focusReader(cx) {
      if (this.editing) this.editor.focusReader(cx);
      else this.editor.returnFocus(cx);
    }

    clearFile(cx) {
      this.discardConfirm = null;
      if (this.isVisible() && this.editing) this.editor.open(this.context, null, cx);
      this.state.selection = null;
      this.diff.open(null, cx);
    }

    back(cx) {
      this.clearFile(cx);
      if (this.state.listVisible === false) return false;
      this.listFocus.focus();
      return true;
    }

    focusList() {
      if (this.state && !this.cursor)
        this.cursor = this.rows().find((item) => item.header || item.folder || item.file)?.id ?? null;
      this.listFocus.focus();
    }

    setMode(mode, cx) {
      if (mode === this.state.mode) return;
      this.state.mode = mode;
      // Leave a running git log alone: switching to Working and back must not
      // drop it and start a second one. The load completes into history.commits.
      this.state.history.generation = {};
      this.operation = null;
      // refsRequest survives: a running refs fetch belongs to the repository and
      // publishes even while Compare is not the shown mode.
      this.problem = null;
      this.problemFile = null;
      this.picker.close();
      this.cursor = null;
      this.discardConfirm = null;
      this.conflictConfirm = null;
      this.clearFile(cx);
      this.onMode?.(mode);
      if (mode === 'Compare') {
        this.loadRefs(cx);
        // HEAD may have moved while Working or History consumed the refresh.
        const { base, target, comparison } = this.state;
        if (base && target) this.runComparison(base, target, cx, !comparison, true);
      } else if (mode === 'History') this.loadHistory(cx);
      cx.notify();
    }

    rows(tree = ctx.getSetting('sourceTree') === true) {
      const rows = [],
        state = this.state;
      const limit = panelSettings().listLimit;
      const group = (key, label, files) => {
        const marks = this.review(key);
        if (marks.size) {
          const paths = new Set(files.map(file => file.path));
          for (const path of marks.keys()) if (!paths.has(path)) marks.delete(path);
        }
        rows.push({ header: true, id: key, label: marks.size ? label + ' (' + marks.size + ' reviewed)' : label, count: files.length });
        if (state.closed.has(key)) return;
        // Unchanged Git scans retain their file arrays. Cache only the tree structure,
        // never the live selection, draft indicators or action handlers.
        let cached = this.rowCache.get(files);
        if (
          !cached ||
          cached.key !== key ||
          cached.limit !== limit ||
          cached.tree !== tree ||
          cached.closed !== state.closed
        ) {
          cached = {
            key,
            limit,
            tree,
            closed: state.closed,
            rows: changeRows(key, files.slice(0, limit), tree, state.closed),
          };
          this.rowCache.set(files, cached);
        }
        rows.push(...cached.rows);
        if (files.length > limit)
          rows.push({ id: `${key}:limit`, label: `Display limit reached (${limit.toLocaleString()} files)` });
      };
      if (state.mode === 'Working Tree') {
        for (const [key, label] of WORKING_GROUPS) {
          const files = this.files(key);
          if ((key === 'conflicts' || key === 'unpushed') && !files.length) continue;
          group(key, label, files);
        }
      } else if (state.mode === 'History') {
        const history = state.history;
        if (history.commit) {
          group('commit', 'Changed Files', history.files ?? []);
        } else {
          rows.push(...history.commits.slice(0, 300).map((commit) => ({ commit, id: `commit-${commit.sha}` })));
        }
      } else if (state.mode === 'Compare' && state.comparison)
        group('comparison', 'Changed Files', state.comparison.files);
      return rows;
    }

    openRow(item, cx) {
      if (item.commit) {
        this.cursor = item.id;
        this.selectCommit(item.commit, cx);
        return;
      }
      this.cursor = item.id;
      if (item.header || item.folder) {
        const closed = new Set(this.state.closed);
        if (!closed.delete(item.id)) closed.add(item.id);
        this.state.closed = closed;
        cx.notify();
      } else if (item.file) {
        this.selectFile(item.group, item.file, cx);
        this.focusReader(cx);
      }
    }

    key(event, cx) {
      const keys = ['up', 'down', 'enter', 'left', 'right'];
      if (event.modifiers.alt || !keys.includes(event.key)) return;
      const rows = this.rows(),
        items = rows.filter((item) => item.header || item.folder || item.file || item.commit);
      const index = items.findIndex((item) => item.id === this.cursor),
        current = items[index];
      const modified = event.modifiers.control || event.modifiers.platform;
      if (modified) {
        if (event.key !== 'enter' || !current?.file || !['staged', 'changes'].includes(current.group)) return;
        this.stage(current.group, current.file, cx);
      } else if (event.key === 'enter' && current) this.openRow(current, cx);
      else if (
        (current?.header || current?.folder) &&
        ['left', 'right'].includes(event.key) &&
        (event.key === 'right') === this.state.closed.has(current.id)
      )
        this.openRow(current, cx);
      else {
        let next;
        if (['up', 'down'].includes(event.key)) next = items[moveIndex(index, event.key, items.length)];
        else if (event.key === 'left' && current?.parent) next = items.find((item) => item.id === current.parent);
        else if (event.key === 'right' && current && items[index + 1]?.parent === current.id)
          next = items[index + 1];
        if (!next) return;
        this.cursor = next.id;
        this.listScroll.scroll_to_item(rows.indexOf(next));
      }
      cx.stop_propagation();
      cx.notify();
    }

    row(item, palette) {
      const { state } = this;
      const highlighted = this.cursor === item.id;
      const row = UI.h('div', {
        'data-files-id': `source-${item.id}`,
        style: {
          display: 'flex',
          height: ROW_HEIGHT,
          alignItems: 'center',
          paddingLeft: 6 + (item.depth ?? 0) * INDENT,
          paddingRight: 8,
          gap: 5,
          ...(this.hoverRows ? { '--fg-hover-background': palette.hover } : {}),
        },
      });
      const open = (_event, cx) => {
        this.listFocus.focus();
        this.openRow(item, cx);
      };
      if (item.commit) {
        const commit = item.commit;
        return UI.decorate(
          UI.when(
            UI.h('div', {
              'data-files-id': `source-${item.id}`,
              style: {
                display: 'flex',
                flexDirection: 'column',
                paddingInline: 8,
                paddingBlock: 5,
                gap: 3,
                borderRadius: 6,
                cursor: 'pointer',
              },
            }),
            highlighted,
            (node) => UI.decorate(node, { style: { background: palette.selected } }),
          ),
          {
            onClick: UI.bind(open),
            style: { ...(this.hoverRows ? { '--fg-hover-background': palette.hover } : {}) },
          },
          UI.h(
            'div',
            { style: { width: '100%', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' } },
            cleanLabel(commit.subject || '(no subject)'),
          ),
          UI.h(
            'div',
            { style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 10.5, color: palette.dim } },
            UI.h('div', { style: { color: palette.muted } }, cleanLabel(commit.short)),
            UI.h(
              'div',
              { style: { minWidth: 0, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' } },
              cleanLabel(commit.author),
            ),
            UI.h('div', { style: { flex: 'none' } }, commit.age),
            commit.refs.length > 0
              ? UI.h(
                  'div',
                  {
                    style: {
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                      paddingInline: 4,
                      borderRadius: 4,
                      background: palette.chrome,
                      color: palette.accent,
                    },
                  },
                  cleanLabel(commit.refs.slice(0, 2).join(' · ')),
                )
              : null,
          ),
        );
      }
      if (item.header)
        return UI.decorate(
          row,
          {
            onClick: UI.bind(open),
            style: { background: highlighted ? palette.selected : palette.raised, cursor: 'pointer' },
          },
          UI.h('div', { style: { flex: 'none', color: palette.dim } }, state.closed.has(item.id) ? '›' : '⌄'),
          UI.h(
            'div',
            {
              style: {
                flexShrink: 1,
                minWidth: 0,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
                fontWeight: 600,
              },
            },
            cleanLabel(item.label),
          ),
          UI.h('div', { style: { flex: 'none', fontSize: 11, color: palette.muted } }, String(item.count)),
          UI.h('div', { style: { flex: '1 1 0%' } }),
          (item.id === 'staged' || item.id === 'changes') && item.count > 0
            ? button(
                `bulk-${item.id}`,
                item.id === 'staged' ? '−' : '+',
                palette,
                (_e, cx) => {
                  cx.stop_propagation();
                  this.bulkStage(item.id, this.files(item.id), cx);
                },
                false,
                item.id === 'staged' ? 'Unstage all files' : 'Stage all files',
              )
            : null,
        );
      if (item.folder)
        return UI.decorate(
          UI.when(row, highlighted, (node) => UI.decorate(node, { style: { background: palette.selected } })),
          { onClick: UI.bind(open), style: { cursor: 'pointer' } },
          UI.h(
            'div',
            { style: { width: 9, flex: 'none', color: palette.dim } },
            state.closed.has(item.id) ? '›' : '⌄',
          ),
          UI.h(
            'div',
            { style: { flex: 'none', width: 14, height: 14, color: palette.muted } },
            UI.icon('mods/files/folder.svg'),
          ),
          UI.h('div', { style: { width: 10, flex: 'none' } }),
          UI.h('div', { style: { width: 8, flex: 'none' } }),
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
              cleanLabel(item.folderPath),
            ),
            {},
            cleanLabel(item.label),
          ),
          item.group === 'staged' || item.group === 'changes'
            ? button(
                `bulk-folder-${item.id}`,
                item.group === 'staged' ? '−' : '+',
                palette,
                (_e, cx) => {
                  cx.stop_propagation();
                  const prefix = `${item.folderPath}/`;
                  this.bulkStage(
                    item.group,
                    this.files(item.group).filter((file) => file.path.startsWith(prefix)),
                    cx,
                  );
                },
                false,
                item.group === 'staged' ? 'Unstage folder' : 'Stage folder',
              )
            : null,
        );
      if (item.file) {
        const { file, group } = item;
        // No repository root yet (still loading, or not a repository): the file
        // has no draft identity, and joining an unknown root must not render.
        const dirty = this.context.root
          ? this.editor.draft(this.context, joinPath(this.context.root, file.path))
          : null;
        const reviewed = this.review(group).has(file.path);
        const selected = state.selection?.group === group && state.selection.file.path === file.path;
        return UI.decorate(
          UI.when(row, selected || highlighted, (node) =>
            UI.decorate(node, { style: { background: palette.selected } }),
          ),
          { onClick: UI.bind(open), style: { cursor: 'pointer' } },
          UI.h('div', { style: { width: 9, flex: 'none' } }),
          UI.h(
            'div',
            { style: { flex: 'none', width: 14, height: 14, color: palette.muted } },
            UI.icon('mods/files/file.svg'),
          ),
          UI.h(
            'div',
            {
              style: {
                width: 10,
                flex: 'none',
                color:
                  file.status === 'D' || file.status === '!'
                    ? palette.ansi1
                    : /[AU]/.test(file.status)
                      ? palette.ansi2
                      : palette.ansi3,
              },
            },
            reviewed ? '\u2713' : file.status,
          ),
          UI.when(UI.h('div', { style: { width: 8, flex: 'none', color: palette.ansi3 } }), !!dirty, (node) =>
            UI.decorate(tip(node, 'Unsaved changes'), {}, '●'),
          ),
          UI.decorate(
            tip(UI.h('div', { style: { display: 'flex', flex: '1 1 0%', minWidth: 0 } }), cleanLabel(file.path)),
            {},
            UI.h(
              'div',
              {
                style: {
                  flexShrink: 1,
                  minWidth: 0,
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                },
              },
              cleanLabel(item.label),
            ),
            !!item.directory
              ? UI.h(
                  'div',
                  {
                    style: {
                      flexShrink: 1,
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                      fontSize: 11,
                      color: palette.dim,
                    },
                  },
                  item.directory,
                )
              : null,
          ),
          group === 'staged' || group === 'changes'
            ? button(
                `stage-${item.id}`,
                group === 'staged' ? '−' : dirty ? 'Save & Stage' : '+',
                palette,
                (_e, cx) => {
                  cx.stop_propagation();
                  this.stage(group, file, cx);
                },
                false,
                group === 'staged' ? 'Unstage file' : dirty ? 'Save & Stage file' : 'Stage file',
              )
            : null,
        );
      }
      return UI.decorate(row, {}, UI.h('div', { style: { color: palette.dim } }, cleanLabel(item.label)));
    }

    changeList(rows, palette) {
      // History has variable-height cards. File groups have fixed-height interactive rows.
      if (rows[0]?.commit) {
        return UI.h(
          'div',
          { 'data-files-id': 'source-tree', style: { display: 'flex', flexDirection: 'column', overflowY: 'auto' } },
          rows.map((item) => UI.decorate(this.row(item, palette), { style: { flex: 'none' } })),
        );
      }
      return UI.h(UI.VirtualList, {
        'data-files-id': 'source-tree',
        count: rows.length,
        height: ROW_HEIGHT,
        rowKey: (index) => rows[index].id,
        build: ({ start, end }) => rows.slice(start, end).map((item) => this.row(item, palette)),
      });
    }

    checkReviews(cx) {
      const entries = [];
      for (const { marks } of this.state.reviews?.values() ?? []) {
        for (const [path, mark] of marks) {
          if (mark.working) entries.push({ path, marks, mark });
        }
      }
      if (!entries.length) return;
      const repo = this.context.repo;
      cx.spawn(async task => {
        const stamps = await repo.reviewStamps(entries.map(item => item.path)).catch(() => []);
        let changed = false;
        entries.forEach(({ path, marks, mark }, i) => {
          if (marks.get(path) !== mark) return;
          if (!stamps[i] || (mark.stamp && mark.stamp !== stamps[i])) {
            marks.delete(path);
            changed = true;
          } else mark.stamp = stamps[i];
        });
        if (changed) task.notify();
      });
    }

    review(group) {
      const { snapshot, comparison, history } = this.state;
      const key = JSON.stringify(group === 'comparison' ? [comparison?.base, comparison?.target]
        : group === 'commit' ? history.commit?.sha
        : group === 'unpushed' ? [snapshot.head, snapshot.upstreamOid]
        : [snapshot.head, snapshot.fingerprint]);
      const reviews = this.state.reviews ??= new Map();
      if (reviews.get(group)?.key !== key) reviews.set(group, { key, marks: new Map() });
      return reviews.get(group).marks;
    }

    reviewControls(request, palette) {
      const { group, file } = request;
      const files = this.files(group);
      const index = files.findIndex(item => item.path === file.path);
      if (index < 0) return null;
      const marks = this.review(group);
      const { result, resultInput, error } = this.diff;
      const next = (delta, cx) => {
        if (this.diff.request !== request) return;
        const target = files[index + delta];
        if (target) this.selectFile(group, target, cx);
      };
      return UI.h('div', { style: { display: 'flex', alignItems: 'center', gap: 2 } },
        index > 0 && button('review-prev', '\u2039', palette, (_, cx) => next(-1, cx), false, 'Previous changed file'),
        index + 1 < files.length && button('review-next', '\u203a', palette, (_, cx) => next(1, cx), false, 'Next changed file'),
        !!result && !!resultInput && !error && !result.truncated && !result.readTruncated &&
          button('review-mark', (marks.has(file.path) ? '\u2713 ' : '') + marks.size + '/' + files.length,
            palette, (_, cx) => {
              if (this.diff.request !== request || this.diff.resultInput !== resultInput) return;
              if (!marks.delete(file.path)) {
                const working = !!workingPath(request);
                marks.set(file.path, { id: result.reviewId, working });
                if (working) this.checkReviews(cx);
              }
              cx.notify();
            }, marks.has(file.path), marks.has(file.path) ? 'Mark unreviewed' : 'Mark reviewed'));
    }

    renderSelection(palette, expanded) {
      const request = this.diff.request;
      if (!request)
        return message(
          this.state.mode === 'History'
            ? this.state.history.commit
              ? 'Select a file from this commit'
              : 'Select a commit'
            : 'Select a changed file',
          palette,
        );
      const { context, file, group } = request;
      const working = workingPath(request);
      const path = working ? joinPath(context.root, working) : request.openPath;
      const document = this.editor.selected;
      const unavailable =
        !!path && document?.path === path && document.on === context.on && document.error && !document.editor;
      // A file that failed to load keeps the editor view (it shows the error and
      // the way back to the diff); switching to the diff would hide the reason.
      const editing = this.editing;
      const draft = !!working && !!this.editor.draft(context, path);
      const title = cleanLabel(file.oldPath ? `${file.oldPath} → ${file.path}` : file.path);
      const titleLeaf = title.split('/').pop();
      const titleDir = title.slice(0, title.length - titleLeaf.length);
      const toolbar = UI.h(
        'div',
        {
          style: {
            display: 'flex',
            minHeight: 30,
            paddingInline: 8,
            gap: 4,
            flexWrap: 'wrap',
            alignItems: 'center',
            borderBottom: '1px solid',
            borderColor: palette.border,
            flex: 'none',
          },
        },
        !expanded || this.state.listVisible === false
          ? button(
              'source-list-back',
              '← Changes',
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
              'Back to changed files',
            )
          : null,
        UI.decorate(
          tip(
            UI.h('div', { style: { display: 'flex', flex: '1 1 0%', minWidth: 48, alignItems: 'center' } }),
            title,
          ),
          {},
          UI.h(
            'div',
            {
              style: {
                minWidth: 0,
                maxWidth: 300,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
                fontSize: 11,
                color: palette.dim,
              },
            },
            titleDir,
          ),
          UI.h('div', { style: { flex: 'none', fontWeight: 600 } }, titleLeaf),
          UI.h('div', { style: { flex: '1 1 0%' } }),
        ),
        !editing && draft
          ? UI.decorate(
              tip(UI.h('div', { style: { color: palette.ansi3 } }), 'Unsaved draft · Diff shows saved content'),
              {},
              '●',
            )
          : null,
        !!request.commit
          ? UI.decorate(
              tip(
                UI.h('div', {
                  style: {
                    flex: 'none',
                    paddingInline: 5,
                    height: 18,
                    display: 'flex',
                    alignItems: 'center',
                    borderRadius: 4,
                    background: palette.chrome,
                    fontSize: 10,
                    color: palette.muted,
                  },
                }),
                cleanLabel(request.commit.subject),
              ),
              {},
              cleanLabel(request.commit.short),
            )
          : null,
        group === 'changes' && !file.draftOnly
          ? button(
              'source-discard-request',
              'Discard…',
              palette,
              (_e, cx) => this.askDiscard(file, cx),
              false,
              `Discard unstaged changes to ${cleanLabel(file.path)}`,
            )
          : null,
        !editing && this.reviewControls(request, palette),
        editing || this.canEdit(request)
          ? button(
              'source-edit-toggle',
              editing ? 'Diff' : group === 'conflicts' ? 'Edit result' : 'Edit',
              palette,
              (_e, cx) => this.showEditor(!editing, cx),
            )
          : null,
        !editing && !unavailable && !!request.openPath
          ? button('source-open-file', 'Open File', palette, (_e, cx) => this.openFile(context, path, cx))
          : null,
      );
      const body = editing
        ? this.editor.render(
            palette,
            expanded,
            group === 'changes' ? (cx) => this.stage(group, file, cx) : null,
            toolbar,
          )
        : this.diff.render(palette, toolbar);
      const confirm =
        this.conflictConfirm &&
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              flex: 'none',
              paddingInline: 8,
              paddingBlock: 6,
              gap: 6,
              alignItems: 'center',
              borderBottom: '1px solid',
              borderColor: palette.border,
              background: palette.raised,
            },
          },
          UI.h(
            'div',
            { style: { flex: '1 1 0%', minWidth: 0, fontSize: 11, color: palette.ansi3 } },
            `Keep ${this.conflictConfirm.side} for this conflict block in ${cleanLabel(this.conflictConfirm.file.path)}?`,
          ),
          button(
            'conflict-confirm',
            `Keep ${this.conflictConfirm.side}`,
            palette,
            (_e, cx) => this.resolveConflict(cx),
            false,
            'Replace the block with this side',
          ),
          button('conflict-cancel', 'Cancel', palette, (_e, cx) => {
            this.conflictConfirm = null;
            this.problem = null;
            cx.notify();
          }),
        );
      const notes = this.notesForRepo();
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
        !!confirm ? confirm : null,
        body,
        notes.length > 0 ? this.notesBar(palette) : null,
      );
    }

    // Leaving the view invalidates a confirmation the person can no longer see.
    // Discard re-reads the file list, but only this reviewed snapshot is safe.
    deactivate(cx) {
      this.diff.closeFind(cx, false);
      if (!this.discardConfirm) return;
      this.discardConfirm = null;
      if (this.isVisible()) cx.notify();
    }

    restoreSelection(saved, cx) {
      if (!saved?.file || this.state.mode !== 'Working Tree') return;
      const order = WORKING_GROUP_KEYS.includes(saved.group)
        ? [saved.group, ...WORKING_GROUP_KEYS.filter((group) => group !== saved.group)]
        : WORKING_GROUP_KEYS;
      for (const group of order) {
        const file = this.files(group).find((item) => item.path === saved.file);
        if (!file) continue;
        this.state.closed = new Set(this.state.closed);
        let prefix = '';
        for (const part of saved.file.split('/').slice(0, -1)) {
          prefix = prefix ? `${prefix}/${part}` : part;
          this.state.closed.delete(`${group}:folder:${prefix}`);
        }
        this.selectFile(group, file, cx);
        const rows = this.rows();
        const index = rows.findIndex(
          (item) => item.file && item.group === group && item.file.path === saved.file,
        );
        if (index >= 0) {
          this.cursor = rows[index].id;
          this.listScroll.scroll_to_item(index, 'center');
        }
        cx.notify();
        return;
      }
    }

    render(palette, expanded, hoverOn = true) {
      this.hoverRows = hoverOn !== false;
      const context = this.context;
      const state = this.state;
      if (!context.snapshot)
        return message(
          context.error || (context.loading ? 'Loading repository…' : 'No Git repository in this directory'),
          palette,
        );
      const toggleList = (_e, cx) => {
        this.autoScroll.stop(cx);
        state.listVisible = !state.listVisible;
        cx.notify();
      };
      const detail = expanded || this.diff.request ? this.renderSelection(palette, expanded) : null;
      if (!expanded && detail) {
        return UI.h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
          !!this.discardConfirm ? this.discardConfirmation(palette) : null,
          !!this.problem || !!this.operation?.label ? this.problemMessage(palette) : null,
          UI.decorate(detail, { style: { flex: '1 1 0%' } }),
        );
      }
      if (expanded && !state.listVisible) {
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
              'source-list-toggle',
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
          UI.h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
            !!this.discardConfirm ? this.discardConfirmation(palette) : null,
            !!this.problem || !!this.operation?.label ? this.problemMessage(palette) : null,
            UI.decorate(detail, { style: { flex: '1 1 0%' } }),
          ),
        );
      }
      const tree = ctx.getSetting('sourceTree') === true;
      const rows = this.rows(tree);
      const modeButton = (mode, label = mode) => {
        const selected = state.mode === mode;
        return tip(
          UI.decorate(
            UI.when(
              UI.h('div', {
                'data-files-id': `mode-${mode}`,
                style: {
                  flex: '1 1 0%',
                  minWidth: 0,
                  height: 24,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 5,
                  fontSize: 10.5,
                  cursor: 'pointer',
                  background: selected ? palette.raised : palette.surface,
                  color: selected ? palette.foreground : palette.muted,
                },
              }),
              selected,
              (node) => UI.decorate(node, { style: { fontWeight: 600 } }),
            ),
            {
              onClick: UI.bind((_e, cx) => {
                if (this.state.mode === mode) return;
                this.setMode(mode, cx);
                // The list, diff or editor that had the keyboard is replaced; hand
                // it to whatever the new mode renders.
                this.focusReader(cx);
              }),
              style: {
                ...(this.hoverRows
                  ? {
                      '--fg-hover-background': palette.hover,
                      '--fg-hover-color': palette.foreground,
                    }
                  : {}),
              },
            },
            UI.h(
              'div',
              { style: { minWidth: 0, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' } },
              label,
            ),
          ),
          mode,
        );
      };
      const list = UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, minHeight: 0 } },
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              paddingInline: 5,
              paddingBlock: 4,
              gap: 3,
              alignItems: 'center',
              flex: 'none',
            },
          },
          UI.h(
            'div',
            {
              style: {
                display: 'flex',
                flex: '1 1 0%',
                minWidth: 0,
                padding: 2,
                gap: 2,
                borderRadius: 7,
                background: palette.surface,
              },
            },
            modeButton('Working Tree', 'Working'),
            modeButton('Compare'),
            modeButton('History'),
          ),
          iconButton(
            'source-tree-toggle',
            UI.h(
              'div',
              { style: { flex: 'none', width: 14, height: 14 } },
              UI.icon(`mods/workspace-chrome/${tree ? 'folder' : 'files'}.svg`),
            ),
            palette,
            (_e, cx) => {
              this.autoScroll.stop(cx);
              void ctx.setSetting('sourceTree', !tree).catch(() => {});
            },
            { selected: tree, hint: tree ? 'Directory tree' : 'Flat file list' },
          ),
          expanded
            ? iconButton(
                'source-list-toggle',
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
        state.mode === 'Compare'
          ? UI.h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
              this.picker.render(palette, state),
              UI.h(
                'div',
                { style: { display: 'flex', paddingInline: 6, paddingBottom: 4, gap: 3, flexWrap: 'wrap' } },
                button('checkpoint-save', state.capturing ? 'Capturing...' : state.checkpoint ? 'Replace checkpoint' : 'Set checkpoint',
                  palette, (_, cx) => this.captureCheckpoint(cx), false, 'Snapshot saved files including non-ignored untracked files in Git for this session'),
                state.checkpoint && button('checkpoint-review', 'Since ' + state.checkpointTime, palette, (_, cx) => {
                  this.picker.setRef('base', state.checkpoint);
                  this.picker.setRef('target', plugBindings.git.WORKING_TREE);
                  this.compare(cx);
                }),
                button(
                  'compare-fetch',
                  this.fetching ? 'Fetching…' : this.fetchLabel(),
                  palette,
                  (_e, cx) => this.fetchRemote(cx),
                  false,
                  'Fetch remote refs used by this comparison and prune stale refs',
                ),
              ),
              !!state.comparison
                ? UI.h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        flex: 'none',
                        paddingInline: 8,
                        paddingBlock: 3,
                        alignItems: 'center',
                      },
                    },
                    UI.decorate(
                      tip(
                        UI.h('div', {
                          style: {
                            flex: '1 1 0%',
                            minWidth: 0,
                            whiteSpace: 'nowrap',
                            textOverflow: 'ellipsis',
                            overflow: 'hidden',
                            fontSize: 11,
                            color: palette.dim,
                          },
                        }),
                        cleanLabel(state.comparison.summary),
                      ),
                      {},
                      cleanLabel(state.comparison.summary),
                    ),
                  )
                : null,
            )
          : null,
        state.mode === 'History'
          ? UI.h(
              'div',
              {
                style: {
                  display: 'flex',
                  paddingInline: 5,
                  paddingBlock: 4,
                  gap: 4,
                  alignItems: 'center',
                  flex: 'none',
                },
              },
              state.history.path && button('history-all', 'All files', palette, (_, cx) => this.fileHistory(null, cx)),
              !!state.history.commit
                ? button('history-back', '← Commits', palette, (_e, cx) => this.backHistory(cx))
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
                    fontSize: 11,
                    color: palette.muted,
                  },
                },
                cleanLabel(
                  state.history.commit
                    ? `${state.history.commit.short} ${state.history.commit.subject}`
                    : `${state.history.commits.length} commits` + (state.history.path ? ' / ' + state.history.path : ''),
                ),
              ),
              iconButton(
                'history-refresh',
                UI.h(
                  'div',
                  { style: { flex: 'none', width: 13, height: 13 } },
                  UI.icon('mods/files-git/refresh.svg'),
                ),
                palette,
                (_e, cx) => this.loadHistory(cx, true),
                { hint: 'Reload history' },
              ),
            )
          : null,
        state.mode === 'History' && state.history.loading && !state.history.commits.length
          ? message('Loading history…', palette)
          : null,
        state.mode === 'History' &&
          !state.history.loading &&
          state.history.loaded &&
          !state.history.commits.length &&
          !state.history.commit
          ? message('No commits yet', palette)
          : null,
        state.mode === 'History' && !!state.history.error ? message(state.history.error, palette) : null,
        state.mode === 'Working Tree'
          ? UI.h(
              'div',
              {
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  paddingInline: 7,
                  paddingBlock: 4,
                  gap: 4,
                  flex: 'none',
                },
              },
              field('source-commit-message', this.commitInput, palette),
              UI.h(
                'div',
                { style: { display: 'flex', gap: 4, alignItems: 'center' } },
                !!context.snapshot?.head
                  ? button(
                      'source-commit-amend',
                      'Amend',
                      palette,
                      (_e, cx) => this.commit(cx, true),
                      false,
                      'Rewrite the last commit with this message and the staged changes',
                    )
                  : null,
                UI.h('div', { style: { flex: '1 1 0%' } }),
                button(
                  'source-commit-confirm',
                  'Commit',
                  palette,
                  (_e, cx) => this.commit(cx),
                  false,
                  'Commit staged changes',
                ),
              ),
            )
          : null,
        !!this.discardConfirm ? this.discardConfirmation(palette) : null,
        !!this.problem || !!this.operation?.label ? this.problemMessage(palette) : null,
        state.mode === 'Working Tree' && !WORKING_GROUPS.some(([group]) => this.files(group).length)
          ? message('Working tree is clean', palette)
          : null,
        !!context.snapshot?.statusTruncated
          ? message('Change list may be incomplete: Git output reached the 8 MiB capture limit.', palette)
          : null,
        rows.length > 0
          ? this.autoScroll.bind(
              UI.h(
                'div',
                {
                  'data-files-id': 'source-scroll-region',
                  style: { flex: '1 1 0%', minHeight: 0, minWidth: 0, position: 'relative' },
                },
                UI.decorate(this.changeList(rows, palette), {
                  tabIndex: 0,
                  'aria-label': 'Source Control changes',
                  onKeyDown: UI.bind((event, cx) => this.key(event, cx)),
                  ref: UI.attach(this.listScroll, this.listFocus),
                  style: { position: 'absolute', inset: 0, paddingBottom: 8 },
                }),
              ),
              'source-control',
              this.listScroll,
              ROW_HEIGHT,
              palette,
            )
          : null,
      );
      if (!expanded) return list;
      return fileSplit('git-source-expanded', 300, list, detail, 240);
    }
  }

  Object.assign(SourceControl.prototype, notesMethods, conflictMethods, historyMethods, stageMethods);

  return { SourceControl: SourceControl };
}
