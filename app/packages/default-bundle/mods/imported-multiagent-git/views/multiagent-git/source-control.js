export default function create(plugBindings) {
const { fetch } = plugBindings;
const div = plugBindings.kit.div;
const svg = plugBindings.kit.svg;

const h_flex = plugBindings.base.h_flex;
const InputState = plugBindings.base.InputState;
const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;
const v_flex = plugBindings.base.v_flex;

const setShared = plugBindings.actions.setShared;
const shared = plugBindings.actions.shared;

const changeRows = plugBindings.module10.changeRows;
const INDENT = plugBindings.module10.INDENT;
const WORKING_GROUP_KEYS = plugBindings.module10.WORKING_GROUP_KEYS;

const ComparePicker = plugBindings.module35.ComparePicker;

const joinPath = plugBindings.module1.joinPath;
const pathKey = plugBindings.module1.pathKey;
const pathIsUnder = plugBindings.module1.pathIsUnder;

const DiffView = plugBindings.module40.DiffView;

const workingPath = plugBindings.module12.workingPath;

const fileExists = plugBindings.module9.fileExists;

const panelSettings = plugBindings.module2.panelSettings;

const conflictMethods = plugBindings.module42.conflictMethods;

const historyMethods = plugBindings.module44.historyMethods;

const notesMethods = plugBindings.module45.notesMethods;

const stageMethods = plugBindings.module46.stageMethods;

const newState = plugBindings.module43.newState;
const sameFileEntry = plugBindings.module43.sameFileEntry;
const TREE_PREF = plugBindings.module43.TREE_PREF;
const WORKING_GROUPS = plugBindings.module43.WORKING_GROUPS;

const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const field = plugBindings.module3.field;
const fileSplit = plugBindings.module3.fileSplit;
const iconButton = plugBindings.module3.iconButton;
const message = plugBindings.module3.message;
const moveIndex = plugBindings.module3.moveIndex;
const tip = plugBindings.module3.tip;


class SourceControl {
  repositories = new Map();

  constructor(cx, editor, autoScroll, openFile, refresh, isCurrent, isVisible, onSelect, onMode) {
    this.editor = editor;
    this.autoScroll = autoScroll;
    this.diff = new DiffView(autoScroll, cx.focus_handle(), isVisible);
    this.diff.onNote = note => this.addNote(note);
    this.diff.onResolveConflict = (block, side, task) => this.askConflict(block, side, task);
    this.diff.onMarkResolved = task => this.markResolved(task);
    this.conflictConfirm = null;
    this.openFile = openFile;
    this.refresh = refresh;
    this.isCurrent = isCurrent;
    this.isVisible = isVisible;
    this.onSelect = onSelect;
    this.onMode = onMode;
    this.listFocus = cx.focus_handle();
    this.listScroll = ScrollHandle.new();
    // Rows are built eagerly (each has its own open/stage buttons, which lazy
    // lists do not allow). Building thousands interrupts the render, so only
    // the visible slice is real; the rest are same-height spacers, keeping
    // scroll_to_item indices equal to row indices.
    this.windowRange = null;
    this.lastRowCount = 0;
    this.lastRowsUniform = true;
    cx.timer.every(120, (cx) => {
      if (!this.isVisible() || !this.lastRowsUniform || !this.lastRowCount) return;
      const { start, end } = this.visibleRange(this.lastRowCount);
      if (!this.windowRange || start < this.windowRange.start || end > this.windowRange.end) cx.notify();
    });
    this.picker = new ComparePicker(cx, task => this.compare(task));
    this.base = this.picker.base;
    this.target = this.picker.target;
    this.commitInput = InputState.new({ placeholder: "Commit message" });
    this.commitInput.on("submit", (_event, task) => this.commit(task));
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
        this.commitInput.set_value("");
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
      this.base.set_value(this.state.base);
      this.target.set_value(this.state.target);
      if (this.state.mode === "Compare" && visible) this.loadRefs(cx);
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
    if (this.savedSelection && this.state.mode === "Working Tree") {
      const saved = this.savedSelection;
      this.savedSelection = null;
      if (saved.file) this.restoreSelection(saved, cx);
    }
    if (!this.diff.request && state.selection) this.refreshSelection(cx, false);
    if (state.mode === "Compare") {
      if (state.selectionDirty) {
        state.selectionDirty = false;
        this.refreshSelection(cx);
      }
      if (retryDiff && this.diff.request?.comparison?.base && this.diff.request.comparison.target) this.reloadDiff(cx);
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
    if (state.mode === "History") {
      if (state.history.head !== context.snapshot.head) this.loadHistory(cx, true);
      if (retryDiff) this.refreshSelection(cx);
    } else if (state.filesChanged || retryDiff) {
      const group = state.selection?.group, snapshot = context.snapshot;
      this.refreshSelection(cx, retryDiff || (group === "staged"
        ? previous?.head !== snapshot.head || previous?.fingerprint !== snapshot.fingerprint
        : group === "unpushed" ? previous?.head !== snapshot.head || previous?.upstreamOid !== snapshot.upstreamOid
        : true));
    }
    state.filesChanged = false;
  }

  refreshSelection(cx, reload = true) {
    const selected = this.state.selection;
    if (!selected || !this.context.snapshot) return;
    const comparison = selected.group === "comparison" ? this.state.comparison : undefined;
    let file = this.files(selected.group).find(item => item.path === selected.file.path);
    // Saving can make a working file clean. Keep the open editor when its change row disappears.
    if (!file && selected.edit && this.canEdit({ context: this.context, group: selected.group, file: selected.file, comparison })) {
      file = { path: selected.file.path, oldPath: selected.file.oldPath, status: "M" };
    }
    if (!file) { this.clearFile(cx); return; }
    const request = this.diff.request;
    if (!request || request.group !== selected.group
      || request.comparison !== comparison || !sameFileEntry(request.file, file)) {
      this.selectFile(selected.group, file, cx, selected.edit, true);
    } else if (reload && (!comparison?.base || !comparison?.target)) {
      if (this.editing) this.openEditor(request, cx);
      this.reloadDiff(cx);
    }
    if (request && this.diff.request === request && this.canFindWorkingFile(request)) this.findWorkingFile(request, cx);
  }

  reloadDiff(cx) {
    const request = this.diff.request;
    this.diff.load(cx);
    if (this.diff.markdownSide) this.diff.showMarkdown(this.diff.markdownSide, cx, true);
    // A fixed-revision comparison never reaches refreshSelection, so its
    // Open File button has to be re-probed with the diff refresh.
    if (request && this.diff.request === request && this.canFindWorkingFile(request)) this.findWorkingFile(request, cx);
  }

  files(group) {
    if (group === "comparison") return this.state.comparison?.files ?? [];
    if (group === "commit") return this.state.history.files ?? [];
    const { context } = this;
    const files = context.snapshot?.[group] ?? [];
    if (group !== "changes" || !context.snapshot) return files;
    const root = joinPath(context.root, "");
    const seen = new Set([...files, ...context.snapshot.conflicts].map(file => pathKey(file.path)));
    const unsaved = [...this.editor.dirtyPaths(context)].filter(path => pathIsUnder(path, root))
      .map(path => path.slice(root.length)).filter(path => path && !seen.has(pathKey(path)))
      .map(path => ({ path, status: "M", draftOnly: true }));
    return [...files, ...unsaved];
  }

  canEdit(request) {
    const { context } = request;
    const path = workingPath(request);
    if (!path) return false;
    return this.diff.request !== request || !this.diff.result?.binary || !!this.editor.draft(context, joinPath(context.root, path));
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
    const comparison = group === "comparison" ? this.state.comparison : undefined;
    const commit = group === "commit" ? this.state.history.commit : undefined;
    if (!refresh && this.diff.request?.group === group && this.diff.request.comparison === comparison
      && this.diff.request.commit?.sha === commit?.sha && this.state.selection?.edit === edit
      && sameFileEntry(this.diff.request.file, file)) {
      if (this.diff.error || this.diff.markdown?.error
        || this.diff.imagePreviews.some(preview => preview?.error && !preview.unavailable)) this.reloadDiff(cx);
      return;
    }
    const request = { context: this.context, group, file, comparison, commit };
    this.conflictConfirm = null;
    const wasEditing = this.editing;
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
      this.editor.mode = "Source";
      this.openEditor(request, cx, true);
    } else {
      this.editor.closeFind(cx, false);
      this.editor.open(this.context, null, cx);
      // The editor (and the keyboard) just left the screen; the diff takes the
      // panel. Without this, Escape and the arrows reach nothing.
      this.focusReader(cx);
    }
    cx.notify();
  }

  canFindWorkingFile(request) {
    return request.group === "staged" || (request.comparison?.base && request.comparison.target);
  }

  findWorkingFile(request, cx) {
    const { context, file } = request;
    if (request.probing) return;
    request.probing = true;
    const working = workingPath(request);
    cx.spawn(async task => {
      let found;
      for (const relative of working ? [working] : [file.path, file.oldPath].filter(Boolean)) {
        const path = joinPath(context.root, relative);
        if (await fileExists(path, context.on).catch(() => false)) { found = path; break; }
      }
      if (this.diff.request === request && request.openPath !== found) {
        request.openPath = found;
        if (this.isVisible()) task.notify();
      }
      request.probing = false;
    });
  }

  fromExplorer(group, file, cx) {
    this.setMode("Working Tree", cx);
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
    if (this.state && !this.cursor) this.cursor = this.rows().find(item => item.header || item.folder || item.file)?.id ?? null;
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
    if (mode === "Compare") this.loadRefs(cx);
    else if (mode === "History") this.loadHistory(cx);
    cx.notify();
  }

  rows() {
    const rows = [], state = this.state;
    const tree = shared(TREE_PREF) === true;
    const group = (key, label, files) => {
      rows.push({ header: true, id: key, label, count: files.length });
      if (state.closed.has(key)) return;
      const limit = panelSettings().listLimit;
      rows.push(...changeRows(key, files.slice(0, limit), tree, state.closed));
      if (files.length > limit) rows.push({ id: `${key}:limit`, label: `Display limit reached (${limit.toLocaleString()} files)` });
    };
    if (state.mode === "Working Tree") {
      for (const [key, label] of WORKING_GROUPS) {
        const files = this.files(key);
        if ((key === "conflicts" || key === "unpushed") && !files.length) continue;
        group(key, label, files);
      }
    } else if (state.mode === "History") {
      const history = state.history;
      if (history.commit) {
        group("commit", "Changed Files", history.files ?? []);
      } else {
        rows.push(...history.commits.slice(0, 300).map(commit => ({ commit, id: `commit-${commit.sha}` })));
      }
    } else if (state.mode === "Compare" && state.comparison) group("comparison", "Changed Files", state.comparison.files);
    return rows;
  }

  visibleRange(count) {
    const ROW = 24, OVERSCAN = 10;
    const viewport = this.listScroll.viewport_size().height || 600;
    const offset = this.listScroll.offset().y || 0;
    const start = Math.max(0, Math.floor(offset / ROW) - OVERSCAN);
    const end = Math.min(count, Math.ceil((offset + viewport) / ROW) + OVERSCAN);
    return { start, end: Math.max(end, Math.min(count, start + 1)) };
  }

  openRow(item, cx) {
    if (item.commit) { this.cursor = item.id; this.selectCommit(item.commit, cx); return; }
    this.cursor = item.id;
    if (item.header || item.folder) {
      if (!this.state.closed.delete(item.id)) this.state.closed.add(item.id);
      cx.notify();
    } else if (item.file) {
      this.selectFile(item.group, item.file, cx);
      this.focusReader(cx);
    }
  }

  key(event, cx) {
    const keys = ["up", "down", "enter", "left", "right"];
    if (event.modifiers.alt || !keys.includes(event.key)) return;
    const rows = this.rows(), items = rows.filter(item => item.header || item.folder || item.file || item.commit);
    const index = items.findIndex(item => item.id === this.cursor), current = items[index];
    const modified = event.modifiers.control || event.modifiers.platform;
    if (modified) {
      if (event.key !== "enter" || !current?.file || !["staged", "changes"].includes(current.group)) return;
      this.stage(current.group, current.file, cx);
    } else if (event.key === "enter" && current) this.openRow(current, cx);
    else if ((current?.header || current?.folder) && ["left", "right"].includes(event.key)
      && (event.key === "right") === this.state.closed.has(current.id)) this.openRow(current, cx);
    else {
      let next;
      if (["up", "down"].includes(event.key)) next = items[moveIndex(index, event.key, items.length)];
      else if (event.key === "left" && current?.parent) next = items.find(item => item.id === current.parent);
      else if (event.key === "right" && current && items[index + 1]?.parent === current.id) next = items[index + 1];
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
    const row = h_flex().id(`source-${item.id}`).h(24).items_center().pl(6 + (item.depth ?? 0) * INDENT).pr(8)
      .gap(5).hover(style => this.hoverRows ? style.bg(palette.hover) : style);
    const open = (_event, cx) => { this.listFocus.focus(); this.openRow(item, cx); };
    if (item.commit) {
      const commit = item.commit;
      return v_flex().id(`source-${item.id}`).px(8).py(5).gap(3).rounded(6).cursor_pointer()
        .when(highlighted, node => node.bg(palette.selected)).hover(style => this.hoverRows ? style.bg(palette.hover) : style).on_click(open)
        .child(div().w_full().truncate().child(cleanLabel(commit.subject || "(no subject)")))
        .child(h_flex().gap(6).items_center().text_size(10.5).text_color(palette.dim)
          .child(div().text_color(palette.muted).child(cleanLabel(commit.short)))
          .child(div().min_w(0).truncate().child(cleanLabel(commit.author)))
          .child(div().flex_none().child(commit.age))
          .when(commit.refs.length > 0, node => node.child(div().min_w(0).truncate().px(4).rounded(4)
            .bg(palette.chrome).text_color(palette.accent).child(cleanLabel(commit.refs.slice(0, 2).join(" · "))))));
    }
    if (item.header) return row.bg(highlighted ? palette.selected : palette.raised).cursor_pointer().on_click(open)
      .child(div().flex_none().text_color(palette.dim).child(state.closed.has(item.id) ? "›" : "⌄"))
      .child(div().flex_shrink(1).min_w(0).truncate().font_semibold().child(cleanLabel(item.label)))
      .child(div().flex_none().text_size(11).text_color(palette.muted).child(String(item.count)))
      .child(div().flex_1())
      .when((item.id === "staged" || item.id === "changes") && item.count > 0, node => node.child(
        button(`bulk-${item.id}`, item.id === "staged" ? "−" : "+", palette, (_e, cx) => {
          cx.stop_propagation();
          this.bulkStage(item.id, this.files(item.id), cx);
        }, false, item.id === "staged" ? "Unstage all files" : "Stage all files")));
    if (item.folder) return row.when(highlighted, node => node.bg(palette.selected)).cursor_pointer().on_click(open)
      .child(div().w(9).flex_none().text_color(palette.dim).child(state.closed.has(item.id) ? "›" : "⌄"))
      .child(svg("mods/files/folder.svg").size(14).flex_none().text_color(palette.muted))
      // Same status columns as file rows, so names line up across the tree.
      .child(div().w(10).flex_none()).child(div().w(8).flex_none())
      .child(tip(div().flex_1().min_w(0).truncate(), cleanLabel(item.folderPath)).child(cleanLabel(item.label)))
      .when(item.group === "staged" || item.group === "changes", node => node.child(
        button(`bulk-folder-${item.id}`, item.group === "staged" ? "−" : "+", palette, (_e, cx) => {
          cx.stop_propagation();
          const prefix = `${item.folderPath}/`;
          this.bulkStage(item.group, this.files(item.group).filter(file => file.path.startsWith(prefix)), cx);
        }, false, item.group === "staged" ? "Unstage folder" : "Stage folder")));
    if (item.file) {
      const { file, group } = item;
      // No repository root yet (still loading, or not a repository): the file
      // has no draft identity, and joining an unknown root must not render.
      const dirty = this.context.root ? this.editor.draft(this.context, joinPath(this.context.root, file.path)) : null;
      const selected = state.selection?.group === group && state.selection.file.path === file.path;
      return row.when(selected || highlighted, node => node.bg(palette.selected)).cursor_pointer().on_click(open)
        .child(div().w(9).flex_none())
        .child(svg("mods/files/file.svg").size(14).flex_none().text_color(palette.muted))
        .child(div().w(10).flex_none().text_color(file.status === "D" || file.status === "!" ? palette.ansi1 : /[AU]/.test(file.status) ? palette.ansi2 : palette.ansi3).child(file.status))
        // Fixed slots keep names aligned whether or not this file has a draft.
        .child(div().w(8).flex_none().text_color(palette.ansi3)
          .when(!!dirty, node => tip(node, "Unsaved changes").child("●")))
        // Long names abbreviate here; the tooltip keeps the full path readable.
        .child(tip(h_flex().flex_1().min_w(0), cleanLabel(file.path))
          .child(div().flex_shrink(1).min_w(0).truncate().child(cleanLabel(item.label)))
          .when(!!item.directory, node => node.child(div().flex_shrink(1).min_w(0).truncate().text_size(11)
            .text_color(palette.dim).child(item.directory))))
        .when(group === "staged" || group === "changes", node => node.child(button(`stage-${item.id}`, group === "staged" ? "−" : dirty ? "Save & Stage" : "+", palette, (_e, cx) => {
          cx.stop_propagation();
          this.stage(group, file, cx);
        }, false, group === "staged" ? "Unstage file" : dirty ? "Save & Stage file" : "Stage file")));
    }
    return row.child(div().text_color(palette.dim).child(cleanLabel(item.label)));
  }

  // Eager rows for the visible slice; empty 24px spacers stand in for the
  // rest so the scroll geometry and row indices stay exact. Commit rows have
  // their own heights, so History's commit list stays whole (it is capped).
  windowedRows(rows, palette) {
    const uniform = !rows.some(item => item.commit);
    this.lastRowCount = rows.length;
    this.lastRowsUniform = uniform;
    if (!uniform) {
      this.windowRange = null;
      return rows.map(item => this.row(item, palette));
    }
    const { start, end } = this.visibleRange(rows.length);
    this.windowRange = { start, end };
    return rows.map((item, index) => (index < start || index >= end
      ? div().h(24).flex_none()
      : this.row(item, palette)));
  }

  renderSelection(palette, expanded) {
    const request = this.diff.request;
    if (!request) return message(this.state.mode === "History"
      ? (this.state.history.commit ? "Select a file from this commit" : "Select a commit")
      : "Select a changed file", palette);
    const { context, file, group } = request;
    const working = workingPath(request);
    const path = working ? joinPath(context.root, working) : request.openPath;
    const document = this.editor.selected;
    const unavailable = !!path && document?.path === path && document.on === context.on && document.error && !document.editor;
    // A file that failed to load keeps the editor view (it shows the error and
    // the way back to the diff); switching to the diff would hide the reason.
    const editing = this.editing;
    const draft = !!working && !!this.editor.draft(context, path);
    const title = cleanLabel(file.oldPath ? `${file.oldPath} → ${file.path}` : file.path);
    const titleLeaf = title.split("/").pop();
    const titleDir = title.slice(0, title.length - titleLeaf.length);
    const toolbar = h_flex().min_h(30).px(8).gap(4).flex_wrap().items_center().border_b(1).border_color(palette.border).flex_none()
      // Docked, the list is the first view; this returns to it without a split.
      .when(!expanded || this.state.listVisible === false, row => row.child(button("source-list-back", "← Changes", palette,
        (_e, cx) => {
          if (this.state.listVisible === false) {
            this.state.listVisible = true;
            this.listFocus.focus();
            cx.notify();
            return;
          }
          this.back(cx);
        }, false, "Back to changed files")))
      .child(tip(h_flex().flex_1().min_w(48).items_center(), title)
        .child(div().min_w(0).max_w(300).truncate().text_size(11).text_color(palette.dim).child(titleDir))
        .child(div().flex_none().font_semibold().child(titleLeaf))
        .child(div().flex_1()))
      .when(!editing && draft, row => row.child(tip(div().text_color(palette.ansi3), "Unsaved draft · Diff shows saved content").child("●")))
      .when(!!request.commit, row => row.child(tip(div().flex_none().px(5).h(18).flex().items_center().rounded(4)
        .bg(palette.chrome).text_size(10).text_color(palette.muted), cleanLabel(request.commit.subject)).child(cleanLabel(request.commit.short))))
      .when(group === "changes" && !file.draftOnly, row => row.child(button("source-discard-request", "Discard…", palette, (_e, cx) => this.askDiscard(file, cx), false, `Discard unstaged changes to ${cleanLabel(file.path)}`)))
      .when(editing || this.canEdit(request), row => row.child(
        button("source-edit-toggle", editing ? "Diff" : "Edit", palette, (_e, cx) => this.showEditor(!editing, cx))))
      .when(!editing && !unavailable && !!request.openPath, row =>
        row.child(button("source-open-file", "Open File", palette, (_e, cx) => this.openFile(context, path, cx))));
    const body = editing
      ? this.editor.render(palette, expanded, group === "changes" ? cx => this.stage(group, file, cx) : null, toolbar)
      : this.diff.render(palette, toolbar);
    const confirm = this.conflictConfirm && h_flex().flex_none().px(8).py(6).gap(6).items_center()
      .border_b(1).border_color(palette.border).bg(palette.raised)
      .child(div().flex_1().min_w(0).text_size(11).text_color(palette.ansi3)
        .child(`Keep ${this.conflictConfirm.side} for this conflict block in ${cleanLabel(this.conflictConfirm.file.path)}?`))
      .child(button("conflict-confirm", `Keep ${this.conflictConfirm.side}`, palette,
        (_e, cx) => this.resolveConflict(cx), false, "Replace the block with this side"))
      .child(button("conflict-cancel", "Cancel", palette,
        (_e, cx) => { this.conflictConfirm = null; this.problem = null; cx.notify(); }));
    const notes = this.notesForRepo();
    return v_flex().flex_1().min_h(0).min_w(0)
      .when(!!confirm, node => node.child(confirm))
      .child(body)
      .when(notes.length > 0, node => node.child(this.notesBar(palette)));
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
    if (!saved?.file || this.state.mode !== "Working Tree") return;
    const order = WORKING_GROUP_KEYS.includes(saved.group)
      ? [saved.group, ...WORKING_GROUP_KEYS.filter(group => group !== saved.group)]
      : WORKING_GROUP_KEYS;
    for (const group of order) {
      const file = this.files(group).find(item => item.path === saved.file);
      if (!file) continue;
      let prefix = "";
      for (const part of saved.file.split("/").slice(0, -1)) {
        prefix = prefix ? `${prefix}/${part}` : part;
        this.state.closed.delete(`${group}:folder:${prefix}`);
      }
      this.selectFile(group, file, cx);
      const rows = this.rows();
      const index = rows.findIndex(item => item.file && item.group === group && item.file.path === saved.file);
      if (index >= 0) {
        this.cursor = rows[index].id;
        this.listScroll.scroll_to_item(index, "center");
      }
      cx.notify();
      return;
    }
  }

  render(palette, expanded, hoverOn = true) {
    this.hoverRows = hoverOn !== false;
    const context = this.context;
    const state = this.state;
    if (!context.snapshot) return message(context.error || (context.loading ? "Loading repository…" : "No Git repository in this directory"), palette);
    const tree = shared(TREE_PREF) === true;
    const rows = this.rows();
    const modeButton = (mode, label = mode) => {
      const selected = state.mode === mode;
      return tip(div().id(`mode-${mode}`).flex_1().min_w(0).h(24).flex().items_center().justify_center().rounded(5)
        .text_size(10.5).cursor_pointer()
        .bg(selected ? palette.raised : palette.surface)
        .text_color(selected ? palette.foreground : palette.muted)
        .when(selected, node => node.font_semibold())
        .hover(style => this.hoverRows ? style.bg(palette.hover).text_color(palette.foreground) : style)
        .on_click((_e, cx) => {
          if (this.state.mode === mode) return;
          this.setMode(mode, cx);
          // The list, diff or editor that had the keyboard is replaced; hand
          // it to whatever the new mode renders.
          this.focusReader(cx);
        })
        .child(div().min_w(0).truncate().child(label)), mode);
    };
    const toggleList = (_e, cx) => {
      this.autoScroll.stop(cx);
      state.listVisible = !state.listVisible;
      cx.notify();
    };
    const list = v_flex().flex_1().min_w(0).min_h(0)
      .child(h_flex().px(5).py(4).gap(3).items_center().flex_none()
        .child(h_flex().flex_1().min_w(0).p(2).gap(2).rounded(7).bg(palette.surface)
          .child(modeButton("Working Tree", "Working")).child(modeButton("Compare")).child(modeButton("History")))
        .child(iconButton("source-tree-toggle", svg(`mods/workspace-chrome/${tree ? "folder" : "files"}.svg`).size(14), palette, (_e, cx) => {
          this.autoScroll.stop(cx);
          setShared(TREE_PREF, !tree);
        }, { selected: tree, hint: tree ? "Directory tree" : "Flat file list" }))
        .when(expanded, row => row.child(iconButton("source-list-toggle", svg("mods/workspace-chrome/chevron-left.svg").size(14), palette,
          toggleList, { hint: "Collapse file list" }))))
      .when(state.mode === "Compare", node => node.child(v_flex().gap(4).min_w(0)
        .child(this.picker.render(palette, state))
        .child(h_flex().px(6).pb(4).gap(3).flex_wrap()
          .child(button("compare-fetch", this.fetching ? "Fetching…" : this.fetchLabel(), palette,
            (_e, cx) => this.fetchRemote(cx), false, "Fetch remote refs used by this comparison and prune stale refs")))
        .when(!!state.comparison, list => list.child(h_flex().flex_none().px(8).py(3).items_center()
          .child(tip(div().flex_1().min_w(0).truncate().text_size(11).text_color(palette.dim),
            cleanLabel(state.comparison.label)).child(cleanLabel(state.comparison.label)))))))
      .when(state.mode === "History", node => node.child(h_flex().px(5).py(4).gap(4).items_center().flex_none()
        .when(!!state.history.commit, row => row.child(button("history-back", "← Commits", palette, (_e, cx) => this.backHistory(cx))))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(palette.muted)
          .child(cleanLabel(state.history.commit ? `${state.history.commit.short} ${state.history.commit.subject}` : `${state.history.commits.length} commits`)))
        .child(iconButton("history-refresh", svg("mods/multiagent-git/refresh.svg").size(13), palette,
          (_e, cx) => this.loadHistory(cx, true), { hint: "Reload history" }))))
      .when(state.mode === "History" && state.history.loading && !state.history.commits.length,
        node => node.child(message("Loading history…", palette)))
      .when(state.mode === "History" && !state.history.loading && state.history.loaded && !state.history.commits.length && !state.history.commit,
        node => node.child(message("No commits yet", palette)))
      .when(state.mode === "History" && !!state.history.error, node => node.child(message(state.history.error, palette)))
      .when(state.mode === "Working Tree", node => node.child(v_flex().px(7).py(4).gap(4).flex_none()
        .child(field("source-commit-message", this.commitInput, palette))
        .child(h_flex().gap(4).items_center()
          .when(!!context.snapshot?.head, row => row.child(button("source-commit-amend", "Amend", palette,
            (_e, cx) => this.commit(cx, true), false, "Rewrite the last commit with this message and the staged changes")))
          .child(div().flex_1())
          .child(button("source-commit-confirm", "Commit", palette,
            (_e, cx) => this.commit(cx), false, "Commit staged changes")))))
      .when(!!this.discardConfirm, node => node.child(this.discardConfirmation(palette)))
      .when(!!this.problem || !!this.operation?.label, node => node.child(this.problemMessage(palette)))
      .when(state.mode === "Working Tree" && !WORKING_GROUPS.some(([group]) => this.files(group).length),
        node => node.child(message("Working tree is clean", palette)))
      .when(!!context.snapshot?.statusTruncated, node => node.child(
        message("Change list may be incomplete: Git output reached the 8 MiB capture limit.", palette)))
      // File rows need independent open and stage buttons. Virtual rows only support whole-row clicks.
      .when(rows.length > 0, node => node.child(this.autoScroll.bind(div().id("source-scroll-region").flex_1().min_h(0).min_w(0).relative()
        // Absolute inset gives the list a definite height. Rows run to the
        // panel edge; the bar floats over them.
        .child(div().absolute().inset_0()
          .child(v_flex().id("source-tree").size_full().overflow_y_scroll().track_scroll(this.listScroll)
            .pb(8).track_focus(this.listFocus).tab_index(0).accessibility_label("Source Control changes")
            .on_key_down((event, cx) => this.key(event, cx)).children(this.windowedRows(rows, palette))))
        .child(Scrollbar.vertical("source-tree").mode("always")
          .viewport_from_layout().absolute().top(0).right(0).bottom(0).w(10)),
      "source-control", this.listScroll, 24, palette)));
    const detail = this.renderSelection(palette, expanded);
    // Docked, the list is the navigation surface; a selection replaces it.
    if (!expanded && !this.diff.request) return list;
    if (!expanded) {
      return v_flex().flex_1().min_h(0).min_w(0)
        .when(!!this.discardConfirm, node => node.child(this.discardConfirmation(palette)))
        .when(!!this.problem || !!this.operation?.label, node => node.child(this.problemMessage(palette)))
        .child(detail.flex_1());
    }
    if (!state.listVisible) {
      return h_flex().flex_1().min_h(0).min_w(0).items_stretch()
        .child(v_flex().flex_none().w(26).h_full().min_h(0).pt(4).items_center().justify_start().bg(palette.background)
          .child(iconButton("source-list-toggle", svg("mods/workspace-chrome/chevron-right.svg").size(14), palette,
            toggleList, { selected: true, hint: "Expand file list" })))
        .child(v_flex().flex_1().min_h(0).min_w(0)
          .when(!!this.discardConfirm, node => node.child(this.discardConfirmation(palette)))
          .when(!!this.problem || !!this.operation?.label, node => node.child(this.problemMessage(palette)))
          .child(detail.flex_1()));
    }
    return fileSplit(expanded ? "git-source-expanded" : "git-source-docked", expanded ? 300 : 182, list, detail, 240);
  }
}

Object.assign(SourceControl.prototype, notesMethods, conflictMethods, historyMethods, stageMethods);

return { SourceControl: SourceControl };
}
