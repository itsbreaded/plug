import { branchMenu } from './branches.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const { localStorage } = plugBindings;

  const checking = plugBindings.actions.checking;
  const layout = plugBindings.actions.layout;
  const machines = () => plugBindings.ctx.api.getState().world.machines;
  const nextCommand = plugBindings.actions.nextCommand;
  const notify = plugBindings.actions.notify;
  const panes = plugBindings.actions.panes;
  const pickFolder = plugBindings.actions.pickFolder;
  const run = plugBindings.actions.run;
  const settings = plugBindings.actions.settings;
  const shared = plugBindings.actions.shared;
  const spaces = plugBindings.actions.spaces;
  const theme = plugBindings.actions.theme;
  const window = plugBindings.actions.window;

  const AutoScroll = plugBindings.autoscroll.AutoScroll;

  const Bookmarks = plugBindings.bookmarks.Bookmarks;

  const DOCK_SIZE = plugBindings.context.DOCK_SIZE;
  const findLayoutNode = plugBindings.context.findLayoutNode;
  const PANEL = plugBindings.context.PANEL;
  const WorkspaceContext = plugBindings.context.WorkspaceContext;

  const Explorer = plugBindings.explorer.Explorer;

  const Obsidian = plugBindings.obsidian.Obsidian;

  const FileEditor = plugBindings.fileEditor.FileEditor;

  const QuickOpen = plugBindings.quickOpen.QuickOpen;

  const SourceControl = plugBindings.sourceControl.SourceControl;

  const WORKING_GROUP_KEYS = plugBindings.changeTree.WORKING_GROUP_KEYS;

  const panelSettings = plugBindings.panelSettings.panelSettings;
  const setPanelSetting = plugBindings.panelSettings.setPanelSetting;
  const setVaultFolder = plugBindings.panelSettings.setVaultFolder;
  const vaultFor = plugBindings.panelSettings.vaultFor;

  const directoryPickerMethods = plugBindings.directoryPicker.directoryPickerMethods;
  const PICKER_OPEN_KEY = plugBindings.directoryPicker.PICKER_OPEN_KEY;

  const leafName = plugBindings.paths.leafName;
  const parentDirectory = plugBindings.paths.parentDirectory;
  const pathIsUnder = plugBindings.paths.pathIsUnder;
  const splitPath = plugBindings.paths.splitPath;

  const PanelState = plugBindings.panelState.PanelState;

  const Repositories = plugBindings.repos.Repositories;

  const repoSwitcherMethods = plugBindings.repoSwitcher.repoSwitcherMethods;

  const popupManagerMethods = plugBindings.popupManager.popupManagerMethods;

  const activate = plugBindings.widgets.activate;
  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const iconButton = plugBindings.widgets.iconButton;
  const message = plugBindings.widgets.message;
  const setContentTooltips = plugBindings.widgets.setContentTooltips;

  // Most folders remembered per tab (selection, expanded folders, scroll).
  const VIEWS_PER_TAB = 4;

  const PANE_FLAG_LIMIT = 200;

  class FilesGit {
    init(_props, cx) {
      this.createdAt = Date.now();
      this.focusRequestAt = 0;
      this.panelState = new PanelState(checking() ? null : localStorage);
      this.repos = new Repositories(checking() ? null : localStorage);
      this.repoFocus = cx.focus_handle();
      this.repoMenuFocus = cx.focus_handle();
      this.stripFocus = cx.focus_handle();
      this.repoScroll = UI.target();
      this.repoCursor = 0;
      this.directoryAddMode = false;
      this.tab = this.panelState.lastMode ?? 'Source Control';
      this.views = new Map();
      this.viewClock = 0;
      this.paneViews = new Map();
      this.drafts = new Map();
      this.handle = cx.focus_handle();
      this.autoScroll = new AutoScroll(
        this.handle,
        () => window()?.active && !findLayoutNode(layout(), PANEL)?.hidden,
      );
      // After `autoScroll`: selecting a card stops autoscroll, so this view must
      // never be built with an undefined dependency.
      this.obsidian = new Obsidian(cx, {
        autoScroll: this.autoScroll,
        drafts: this.drafts,
        isVisible: () =>
          this.tab === 'Obsidian' && !findLayoutNode(layout(), PANEL)?.hidden && window()?.visible !== false,
        onChooseVault: (task, event) => this.chooseVault(task, event),
        returnFocus: () => this.focusPanel(),
      });
      // One popup at a time. The opener toggles it; a press elsewhere closes it
      // and that same press cannot reopen it.
      this.popup = null; // { kind, anchor: { x, y } | null, close(cx) }
      this.popupOrigin = { x: 0, y: 0 };
      this.popupSeq = 0;
      this.popupDismissed = null; // { kind, seq }
      this.size = null;
      this.directoryUse = 'folder';
      this.directory = UI.fieldState({ placeholder: "Absolute directory on the pane's machine" });
      this.directorySuggestions = null;
      this.directoryFolders = [];
      this.directoryParent = null;
      this.directoryLoading = false;
      this.directoryLoadError = null;
      this.directoryLimited = false;
      this.directoryScroll = UI.target();
      this.directoryGeneration = null;
      this.directoryCache = new Map();
      this.directoryIgnoreChange = false;
      // Docked/expanded and folder-picker open belong to the pane you are
      // looking at, not the window.
      this.pickerOpenPanes = this.loadPaneFlags(PICKER_OPEN_KEY);
      this.pickerPaneKey = null;
      this.directory.on('change', (_e, task) => this.scheduleDirectory(task));
      this.directory.on('submit', (_e, task) => this.pinTyped(task));
      this.quickOpen = new QuickOpen(
        cx,
        (context, path, task) => {
          this.openExplorerFile(context, path, task);
        },
        () => this.handle.focus(),
        () => {
          if (this.popup?.kind === 'quick-open') this.popup = null;
        },
      );
      this.bookmarks = new Bookmarks(
        cx,
        () => this.handle.focus(),
        () => {
          if (this.popup?.kind === 'bookmarks' || this.popup?.kind === 'bookmark-dialog') this.popup = null;
        },
      );
      this.workspace = new WorkspaceContext(
        this.panelState,
        (context, task) => this.visit(context, task),
        (context, task, filesChanged) => this.refresh(context, task, filesChanged),
      );
      // A focused pane outside the ticket's repositories must not blank the
      // panel; the repository set supplies the one to keep showing.
      this.workspace.followOverride = (owner, cwd) =>
        this.repos.followTarget({ id: owner.space, machine: owner.tabMachine }, owner.tab, cwd);
      if (checking()) this.visit({ cwd: null, on: null }, cx);
      else {
        this.workspace.tick(cx);
        if (!this.workspace.current) this.visit({ cwd: null, on: null }, cx);
        cx.timer.every(400, (task) => {
          this.workspace.tick(task);
          this.reposTick(task);
        });
        cx.timer.every(250, (task) => this.consumeModeRequest(task));
        cx.spawn(async (task) => {
          for (;;) {
            const command = await nextCommand();
            if (command === 'focus' && !findLayoutNode(layout(), PANEL)?.hidden) this.focusPanel();
            if (command === 'collapse') {
              if (findLayoutNode(layout(), 'main')?.hidden) this.setExpanded(false, task);
              else if (!findLayoutNode(layout(), PANEL)?.hidden) run('layout.hide', { id: PANEL });
            }
            if (command === 'close') this.close(task);
            // Bound under `mod:files-git`, so the key already proves this
            // panel has the keyboard; a lost inner focus must not eat it too.
            if (command === 'find') this.openFind(task);
            if (command === 'stage-all' || command === 'unstage-all' || command === 'commit')
              this.source.command(command, task);
            if (command === 'repositories') this.repositoriesCommand(task);
            if (command === 'next-repo') this.cycleRepo(1, task);
            if (command === 'prev-repo') this.cycleRepo(-1, task);
            if (command === 'browser-close') {
              this.editor?.closeBrowserPreview?.(task);
            }
            if (command === 'browser-preview') {
              // A view per space: prefer the visible editor holding an HTML
              // document, but do not lose the command when the view pointer or
              // its visibility callback is stale after a restore.
              const editors = [this.editor, ...[...this.views.values()].map((view) => view.editor)];
              const html = editors.filter((item) => item?.selected?.external === 'html');
              const editor =
                html.find((item) => item.isVisible?.()) ??
                html[0] ??
                editors.find((item) => item?.selected && item.isVisible?.()) ??
                this.editor;
              const document = editor?.selected;
              if (document) editor.openBrowserPreview(document, task);
              else notify({ title: 'No file', body: 'Select a file before previewing it.', level: 'warning' });
            }
          }
        });
      }
    }

    // The tab bar's "Open …" entries show the panel and leave a mode request;
    // applying it here keeps the mode state in this mod.
    consumeModeRequest(cx) {
      if (checking() || findLayoutNode(layout(), PANEL)?.hidden) return;
      const request = shared('files-git.modeRequest');
      if (!request || typeof request !== 'object' || !Number.isFinite(request.at)) return;
      if (request.at <= (this.modeRequestAt ?? 0)) return;
      this.modeRequestAt = request.at;
      if (Date.now() - request.at > 5000) return;
      if (request.action === 'repositories') {
        // Revealing the panel runs its first visit, which closes popups; open the
        // list after that visit has settled.
        cx.timer.after(600, (task) => {
          if (!findLayoutNode(layout(), PANEL)?.hidden) this.openRepositories(null, task, true);
        });
        return;
      }
      if (request.action === 'next-repo') {
        this.cycleRepo(1, cx);
        return;
      }
      if (request.action === 'prev-repo') {
        this.cycleRepo(-1, cx);
        return;
      }
      if (['Explorer', 'Source Control', 'Obsidian'].includes(request.mode)) this.selectTab(request.mode, cx);
    }

    createView(key, context, cx) {
      const { tab, tabMachine, on, cwd } = context;
      const scope = { tab, tabMachine, on, cwd };
      const saved = this.panelState.getView(scope);
      const view = {
        key,
        context,
        scope,
        tab: saved?.mode ?? this.tab,
        tabMachine: tabMachine ?? null,
        files: context.fileRevision,
      };
      this.panelState.rememberMode(scope, view.tab);
      const active = () => this.view === view;
      const visible = () => active() && !findLayoutNode(layout(), PANEL)?.hidden && window()?.visible !== false;
      view.editor = new FileEditor(
        this.autoScroll,
        (document, task) => {
          view.source.clearStageProblem(document.path);
          const current = this.workspace.current;
          if (
            !current?.cwd ||
            current.on !== document.on ||
            !(
              pathIsUnder(document.path, current.cwd) ||
              (current.root && pathIsUnder(document.path, current.root))
            )
          )
            return;
          this.workspace.refreshFiles();
          if (!view.source.busy) this.workspace.tick(task, true);
        },
        this.drafts,
        () => visible() && (this.tab === 'Explorer' || view.source.editing),
        () => this.focusPanel(),
      );
      view.explorer = new Explorer(
        cx,
        view.editor,
        this.autoScroll,
        (group, file, task) => {
          if (!active()) return;
          view.editor.closeFind(task, false);
          this.setViewTab('Source Control');
          view.source.fromExplorer(group, file, task);
        },
        (task, event) => {
          if (
            active() &&
            context.cwd &&
            this.togglePopup('quick-open', event, task, (cx) => this.quickOpen.close(cx, false))
          ) {
            this.quickOpen.open(context, task);
          }
        },
        () => visible() && this.tab === 'Explorer',
        (paths) => {
          if (this.views.get(key) === view) this.panelState.rememberExpanded(scope, paths);
        },
        (path) => {
          if (this.views.get(key) === view)
            this.panelState.rememberSelection(scope, { tab: 'Explorer', file: path });
        },
      );
      view.source = new SourceControl(
        cx,
        view.editor,
        this.autoScroll,
        (_, path, task) => {
          if (active()) this.openExplorerFile(context, path, task);
        },
        (task, filesChanged = false) => {
          if (this.workspace.current !== context) {
            context.refreshRequested = true;
            if (filesChanged) context.pollFiles = true;
            return;
          }
          if (filesChanged) this.workspace.refreshFiles();
          this.workspace.tick(task, true);
        },
        () => active() && this.workspace.isCurrent(context),
        () => visible() && this.tab === 'Source Control',
        (selection) => {
          if (this.views.get(key) !== view || !selection || !WORKING_GROUP_KEYS.includes(selection.group)) return;
          this.panelState.rememberSelection(scope, {
            tab: 'Source Control',
            file: selection.file,
            group: selection.group,
          });
        },
        (mode) => {
          if (this.views.get(key) === view) this.panelState.rememberSourceMode(scope, mode);
        },
      );
      view.explorer.visit(context, saved?.expanded);
      view.source.visit(context);
      if (saved?.explorerFile) {
        if (view.tab === 'Explorer') view.explorer.restore(saved.explorerFile, cx);
        else view.explorer.remember(saved.explorerFile);
      }
      let sourceSaved = saved?.sourceFile
        ? { mode: saved.sourceMode, group: saved.sourceGroup, file: saved.sourceFile }
        : saved?.sourceMode
          ? { mode: saved.sourceMode }
          : null;
      if (sourceSaved) this.legacySourceSelection(context, true);
      else {
        const legacy = this.legacySourceSelection(context, true);
        if (legacy) {
          sourceSaved = legacy;
          if (legacy.mode) this.panelState.rememberSourceMode(scope, legacy.mode);
          if (legacy.file && legacy.group) {
            this.panelState.rememberSelection(scope, {
              tab: 'Source Control',
              file: legacy.file,
              group: legacy.group,
            });
          }
        }
      }
      view.source.savedSelection = sourceSaved;
      return view;
    }

    legacySourceSelection(context, consume = false) {
      if (!context?.tab || !context.root) return null;
      let all;
      try {
        all = JSON.parse(localStorage.getItem('files-git.view') ?? '{}');
      } catch {
        return null;
      }
      const saved = all?.[context.tab];
      if (!saved || saved.repo !== JSON.stringify([context.on ?? null, context.root])) return null;
      if (consume) {
        delete all[context.tab];
        try {
          localStorage.setItem('files-git.view', JSON.stringify(all));
        } catch {}
      }
      const mode = ['Working Tree', 'Compare', 'History'].includes(saved.mode) ? saved.mode : null;
      const group = WORKING_GROUP_KEYS.includes(saved.group) ? saved.group : null;
      const file = typeof saved.file === 'string' ? saved.file : null;
      if (!mode && !(file && group)) return null;
      return { mode, file: file && group ? file : null, group: file && group ? group : null };
    }

    retainViews(context, view) {
      const owner = JSON.stringify([context.tab ?? null, context.pane ?? null]);
      const livePanes = new Set(
        panes()
          .filter((pane) => pane.terminal)
          .map((pane) => JSON.stringify([pane.tab, pane.terminal])),
      );
      this.paneViews.set(owner, { view, model: livePanes.has(owner) });
      const tabs = new Set(spaces().flatMap((space) => space.tabs.map((tab) => tab.id)));
      const ready = new Set(
        machines()
          .filter((machine) => machine.layout === 'ready')
          .map((machine) => machine.name),
      );
      for (const [pane, saved] of this.paneViews) {
        if (
          pane !== owner &&
          ready.has(saved.view.tabMachine) &&
          (!tabs.has(saved.view.source.tab) || (saved.model && !livePanes.has(pane)))
        )
          this.paneViews.delete(pane);
      }
      // A folder visited earlier in a live tab keeps its selection, expanded
      // folders and scroll, so `cd`-ing away and back returns to the same view.
      // Retain only the most recently used views for each tab.
      const retained = new Set([...this.paneViews.values()].map((saved) => saved.view));
      const byTab = new Map();
      for (const saved of this.views.values()) {
        // The view's context names the tab; SourceControl has no tab of its own.
        const tab = saved.context?.tab ?? null;
        if (tab && !tabs.has(tab)) {
          if (!ready.has(saved.tabMachine)) retained.add(saved);
          continue;
        }
        const key = tab ?? '';
        const list = byTab.get(key) ?? [];
        list.push(saved);
        byTab.set(key, list);
      }
      const spaceOfTab = new Map(spaces().flatMap((space) => space.tabs.map((tab) => [tab.id, space])));
      for (const [key, list] of byTab) {
        list.sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0));
        // The limit belongs to the tab's own space: another space's repository
        // set says nothing about how many views this tab needs.
        const viewLimit = Math.max(VIEWS_PER_TAB, this.repos.viewLimit(spaceOfTab.get(key)));
        for (const saved of list.slice(0, viewLimit)) retained.add(saved);
      }
      for (const [key, saved] of this.views) {
        if (retained.has(saved)) continue;
        saved.editor.detach();
        this.views.delete(key);
      }
      this.workspace.retainDirectories(new Set([...retained].map((saved) => saved.context.dirKey)));
    }

    visit(context, cx) {
      const key = JSON.stringify([context.tabMachine ?? null, context.tab ?? null, context.dirKey ?? null]);
      const changedView = this.view?.key !== key;
      const paneChanged = this.pickerPaneKey !== (context.pane ?? null);
      this.lastContext = context;
      if (changedView || paneChanged) {
        this.autoScroll.stop(cx);
        if (this.popup && this.popup.kind !== 'directory') this.closePopup(cx);
      }
      if (changedView) {
        this.listFocusPending = false;
        if (this.view) {
          this.editor.closeFind(cx, false);
          if (this.tab === 'Obsidian') this.obsidian.editor.closeFind(cx, false);
          this.editor.rememberCaret();
          // A discard confirmation belongs to the workspace it was opened in.
          this.view.source.deactivate(cx);
        }
        const cached = this.views.get(key);
        const view = cached ?? this.createView(key, context, cx);
        this.views.set(key, view);
        this.view = view;
        view.lastUsed = ++this.viewClock;
        ({ tab: this.tab, explorer: this.explorer, source: this.source, editor: this.editor } = view);
        this.panelState.rememberVisibleMode(view.scope, this.tab);
        this.editor.restoreCaret();
        this.retainViews(context, view);
        if (
          context.loaded &&
          (!cached ||
            view.snapshot !== context.snapshot ||
            view.files !== context.fileRevision ||
            view.source.state.selectionDirty ||
            view.retryDiff)
        ) {
          cx.spawn((task) => {
            if (this.view === view) return this.refresh(context, task, view.files !== context.fileRevision);
          });
        }
        if (
          this.tab === 'Explorer' &&
          context.loaded &&
          this.explorer.stale &&
          (!cached || view.files === context.fileRevision)
        )
          this.explorer.ensure(cx);
      } else if (paneChanged) this.retainViews(context, this.view);
      if (!changedView && this.tab === 'Explorer' && context.loaded && this.explorer.pendingReveal) {
        this.explorer.ensure(cx);
      }
      if (this.tab === 'Obsidian') this.obsidian.activate(context, cx);
      // The folder picker's open/closed state belongs to the pane. Opening it
      // starts from that pane's directory; switching to a pane where it was
      // closed closes it; switching back reopens it from that pane's directory.
      if (!this.directoryTarget) this.restoreDirectory(context, cx);
      this.followPicker(context, cx);
      this.directoryError = null;
      cx.notify();
    }

    async refresh(context, cx, filesChanged) {
      const view = this.view;
      if (view.context !== context) return;
      const { explorer, source, editor } = view;
      view.snapshot = context.snapshot;
      view.files = context.fileRevision;
      const showExplorer = this.tab === 'Explorer';
      if (filesChanged && !showExplorer) explorer.stale = true;
      const [treeChanged] = await Promise.all([
        showExplorer && filesChanged ? explorer.refresh(context) : false,
        (showExplorer || source.editing) && filesChanged ? editor.refresh(context, cx) : null,
        this.updateSource(view, cx, filesChanged),
      ]);
      if (treeChanged && this.view === view && this.tab === 'Explorer') cx.notify();
    }

    requestRefresh(cx) {
      if (this.tab === 'Source Control') this.view.retryDiff = true;
      this.workspace.refreshFiles();
      this.workspace.tick(cx, true);
    }

    // Discovery is signature-guarded inside Repositories, so this cheap call on
    // the 400 ms tick only starts Git work when the space's folders changed.
    reposTick(cx) {
      if (checking()) return;
      const space = spaces().find((item) => item.active);
      if (!space) return;
      const hidden = !!findLayoutNode(layout(), PANEL)?.hidden;
      if (hidden && this.popup) this.closePopup(cx);
      const location = this.workspace.locate();
      this.repos.rememberActive(space, location.tab, location.cwd);
      const tabs = new Set(space.tabs.map((tab) => tab.id));
      const cwds = [
        ...new Set(
          panes()
            .filter((pane) => tabs.has(pane.tab) && pane.cwd)
            .map((pane) => pane.cwd),
        ),
      ];
      if (location.pinned && location.cwd) cwds.push(location.cwd);
      this.repos.sync(space, cwds, cx);
      const visible = this.tab !== 'Obsidian' && !hidden && window()?.visible !== false;
      this.repos.poll(cx, { space, activeCwd: location.cwd, visible });
    }

    updateSource(view, cx, filesChanged) {
      const visible = this.tab === 'Source Control';
      const retry = visible && view.retryDiff && !!view.context.snapshot;
      if (retry) view.retryDiff = false;
      view.source.update(view.context, cx, visible, filesChanged, retry);
    }

    setViewTab(tab) {
      this.view.tab = this.tab = tab;
      this.panelState.rememberMode(this.view.scope, tab);
    }

    selectTab(tab, cx) {
      if (this.popup?.kind === 'repositories') this.closePopup(cx);
      if (this.tab === tab) {
        this.setViewTab(tab);
        this.focusPanel();
        return;
      }
      this.autoScroll.stop(cx);
      this.editor.closeFind(cx, false);
      if (this.tab === 'Obsidian') this.obsidian.editor.closeFind(cx, false);
      if (this.tab === 'Source Control') this.source.deactivate(cx);
      this.setViewTab(tab);
      if (tab === 'Explorer' && this.workspace.current) {
        const context = this.workspace.current;
        const selected = this.explorer.state.selected;
        if (selected) {
          // Keep the tree's scroll: only a stale tree needs a re-list/re-reveal.
          // `select` re-opens the remembered file without centering; `restore`
          // ensures by itself, so never ensure twice.
          if (this.explorer.stale) this.explorer.restore(selected, cx);
          else {
            this.explorer.select(selected, cx, false, false);
            this.explorer.ensure(cx);
          }
        } else {
          this.editor.open(context, null, cx);
          this.explorer.ensure(cx);
        }
      } else if (tab === 'Obsidian') {
        this.obsidian.activate(this.workspace.current, cx);
      } else if (this.workspace.current) {
        const selected = this.editor.selected;
        if (this.source.state.mode === 'Compare' && !this.source.operation) this.source.skipCompareOnce = true;
        this.updateSource(this.view, cx);
        if (this.source.editing) {
          this.source.openEditor(this.source.diff.request, cx);
          // attach() revalidates a different buffer; refreshing it again would
          // read the same file (and check containment) twice.
          if (this.editor.selected === selected && !selected?.loading)
            this.editor.refresh(this.workspace.current, cx);
        }
        if (this.source.state.mode === 'Compare') this.source.loadRefs(cx);
      }
      // The outgoing mode's surface must not keep the keyboard under a hidden view.
      cx.timer.after(0, (task) => {
        if (this.tab === tab) this.focusPanel();
      });
      cx.notify();
    }

    openExplorerFile(context, path, cx) {
      if (context !== this.workspace.current) return;
      this.autoScroll.stop(cx);
      // This switch also leaves Source Control; invalidate its confirmation.
      if (this.tab === 'Source Control') this.source.deactivate(cx);
      this.setViewTab('Explorer');
      this.explorer.select(path, cx, true, true);
      this.explorer.ensure(cx);
    }

    loadPaneFlags(key) {
      const flags = new Map();
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
          for (const [pane, value] of Object.entries(saved)) {
            if (typeof value === 'boolean') flags.set(pane, value);
          }
        }
      } catch {}
      return flags;
    }

    savePaneFlags(key, flags) {
      if (flags.size > PANE_FLAG_LIMIT) {
        let drop = flags.size - PANE_FLAG_LIMIT;
        for (const pane of flags.keys()) {
          if (drop-- <= 0) break;
          flags.delete(pane);
        }
      }
      try {
        localStorage.setItem(key, JSON.stringify(Object.fromEntries(flags)));
      } catch {}
    }

    // Window-local: expanding never rewrites a pane's saved preference.
    setExpanded(expanded, cx) {
      const tree = layout();
      const panel = findLayoutNode(tree, PANEL),
        main = findLayoutNode(tree, 'main');
      if (!panel || !main) return;
      const changed = !!main.hidden !== expanded;
      if (changed) {
        if (expanded) {
          this.dockedSize = panel.size;
          run('layout.resize', { id: PANEL, weight: 1 });
          run('layout.hide', { id: 'main' });
        } else {
          run('layout.resize', { id: PANEL, ...(this.dockedSize ?? DOCK_SIZE) });
          run('layout.show', { id: 'main' });
        }
      }
      if (changed) cx.notify();
    }

    toggleExpanded(cx) {
      this.autoScroll.stop(cx);
      const main = findLayoutNode(layout(), 'main');
      if (!main) return;
      this.setExpanded(!main.hidden, cx);
    }

    close(cx) {
      this.autoScroll.stop(cx);
      if (this.popup) this.closePopup(cx);
      if (this.quickOpen.context) this.quickOpen.close(cx, false);
      if (this.directoryTarget) this.closeDirectory(cx, false);
      if (findLayoutNode(layout(), 'main')?.hidden) this.setExpanded(false, cx);
      if (findLayoutNode(layout(), PANEL)) run('layout.hide', { id: PANEL });
      this.editor.closeFind(cx, false);
      this.editor.closeBrowserPreview(cx);
      this.source.diff.closeFind(cx, false);
      this.obsidian?.editor?.closeFind(cx, false);
      this.obsidian?.deactivate();
    }

    // Whether the active mode's list is rendered: docked, an open detail
    // replaces it; expanded or a wide dock reads like expanded, so the mode's
    // list toggle decides (the same `wideDock` render passes to the mode).
    listShown() {
      // Without a cards folder the tab shows the folder chooser, not a list.
      if (this.tab === 'Obsidian') {
        return !!this.obsidian?.folder && (this.obsidian.listOpen === true || !this.obsidian.selected);
      }
      const besideDetail = !!findLayoutNode(layout(), 'main')?.hidden || this.widePanel === true;
      if (this.tab === 'Explorer') {
        return besideDetail ? this.explorer.state?.listVisible !== false : !this.explorer.state?.selected;
      }
      if (this.tab === 'Source Control') {
        return besideDetail ? this.source.state?.listVisible !== false : !this.source.diff.request;
      }
      return false;
    }

    // Focus the thing that should take keys, not just the mod's outer box.
    focusPanel() {
      const listFocused = this.focusList();
      // Wait for a rendered-but-empty list; never wait for a list this mode
      // intentionally hides (the root is the target then).
      this.listFocusPending = !listFocused && this.listShown();
      if (!listFocused) this.handle.focus();
    }

    focusList() {
      if (!this.listShown()) return false;
      if (this.tab === 'Obsidian') return this.obsidian.focusList();
      if (this.tab === 'Explorer') {
        if (!this.explorer.rows().some((row) => !row.error)) return false;
        this.explorer.focusList();
        return true;
      }
      if (this.tab === 'Source Control') {
        if (!this.source.context.snapshot || !this.source.rows().length) return false;
        this.source.focusList();
        return true;
      }
      return false;
    }

    // The surface Ctrl+F searches: the file editor in Explorer (or while a
    // Source Control diff is being edited), the diff otherwise. A mode that is
    // showing only its list has nothing on screen to search, so opening Find
    // there would focus a bar that is never rendered.
    findTarget() {
      if (this.tab === 'Obsidian') {
        return !this.obsidian.listOpen && this.obsidian.selected ? this.obsidian.editor : null;
      }
      if (this.tab === 'Explorer') return this.explorer.state?.selected ? this.editor : null;
      if (this.tab === 'Source Control') {
        if (!this.source.diff.request || !this.source.context?.snapshot) return null;
        return this.source.editing ? this.editor : this.source.diff;
      }
      return null;
    }

    // `keys.json` binds Ctrl+F under `mod:files-git` because the native
    // code editor consumes it before the panel's key handler; a focused terminal
    // still owns it through the `terminal` section.
    openFind(cx) {
      if (this.popup || this.directoryTarget || findLayoutNode(layout(), PANEL)?.hidden) return false;
      if (!this.findTarget()?.openFind(cx)) return false;
      this.autoScroll.stop(cx);
      return true;
    }

    closeFind(cx) {
      return !!this.findTarget()?.closeFind(cx);
    }

    key(event, cx) {
      if (
        event.key === 'f' &&
        (event.modifiers.control || event.modifiers.platform) &&
        !event.modifiers.shift &&
        !event.modifiers.alt &&
        !this.popup &&
        !this.directoryTarget
      ) {
        if (this.openFind(cx)) cx.stop_propagation();
        return;
      }
      if (
        event.key === 'p' &&
        (event.modifiers.control || event.modifiers.platform) &&
        !event.modifiers.shift &&
        !event.modifiers.alt
      ) {
        cx.stop_propagation();
        this.autoScroll.stop(cx);
        if (
          this.workspace.current?.cwd &&
          this.togglePopup('quick-open', null, cx, (task) => this.quickOpen.close(task, false))
        ) {
          this.quickOpen.open(this.workspace.current, cx);
        }
      } else if (event.key === 'escape') {
        if (this.tab === 'Source Control' && this.source.discardConfirm) {
          this.source.discardConfirm = null;
          cx.stop_propagation();
          cx.notify();
          return;
        }
        if (this.popup) {
          this.closePopup(cx);
          this.handle.focus();
          cx.stop_propagation();
          return;
        }
        if (this.directoryTarget) {
          this.closeDirectory(cx);
          cx.stop_propagation();
          return;
        }
        if (this.closeFind(cx)) {
          cx.stop_propagation();
          return;
        }
        if (this.autoScroll.stop(cx)) {
          cx.stop_propagation();
          return;
        }
        if (findLayoutNode(layout(), 'main')?.hidden) {
          this.setExpanded(false, cx);
          cx.stop_propagation();
          return;
        } else if (this.tab === 'Explorer' && this.explorer.state.selected) {
          if (!this.explorer.back(cx)) this.handle.focus();
        } else if (this.tab === 'Source Control' && this.source.state.selection) {
          if (!this.source.back(cx)) this.handle.focus();
        } else return;
        cx.stop_propagation();
      }
    }

    // The vault lives on the pane's machine, like its repository, so the same
    // folder picker is used: the OS dialog for this computer, the panel's
    // remote-aware picker for another machine.
    chooseVault(cx, event) {
      const context = this.workspace.current;
      if (!context?.tab) return;
      const view = this.view;
      this.directoryError = null;
      if (context.on) {
        this.directoryUse = 'vault';
        if (this.togglePopup('directory', event, cx, (task) => this.closeDirectory(task))) {
          this.directoryCache.clear();
          // The vault is picked from its own button, not the repo path chip: the
          // dropdown opens at the pointer, not under a stale chip box.
          this.directoryAnchor = 'cursor';
          this.retargetDirectory(context, cx, vaultFor(context.on) || context.cwd);
          this.rememberPickerOpen(context.pane, true);
          cx.timer.after(0, () => {
            if (this.directoryTarget) this.directory.focus();
          });
          cx.notify();
        }
        return;
      }
      cx.spawn(async (task) => {
        try {
          const folder = await pickFolder({ prompt: 'Choose the folder that holds the ticket cards' });
          if (this.view !== view || !folder) return;
          if (!setVaultFolder(null, folder)) {
            notify({ title: 'Unsupported folder', body: String(folder), level: 'warning' });
            return;
          }
          this.obsidian.vaultChanged(task);
          task.notify();
        } catch (error) {
          notify({ title: 'Could not choose the Markdown folder', body: String(error), level: 'error' });
        }
      });
    }

    // Narrow panels keep only modes, the context chip, expand and close; the
    // quiet actions live here instead of clipping off the row.
    renderMore(palette, placement) {
      const context = this.workspace.current || this.explorer.context;
      const directory = this.tab === 'Explorer' ? context.cwd : context.root || context.cwd;
      const machine = context.on ?? '';
      const bookmarked = !!directory && !!this.bookmarks.entry(machine, directory);
      const run = (action) => (_event, task) => {
        this.popup = null;
        action(task);
        task.notify();
      };
      const rows = [];
      if (this.tab === 'Obsidian') {
        rows.push(
          button('more-vault', 'Choose Markdown folder…', palette, (event, task) => {
            this.popup = null;
            this.chooseVault(task, event);
            task.notify();
          }),
        );
        rows.push(
          button(
            'more-cards-refresh',
            'Reload cards',
            palette,
            run((task) => this.obsidian.reload(task)),
          ),
        );
      } else {
        rows.push(
          button(
            'more-bookmark',
            bookmarked ? 'Edit bookmark' : 'Bookmark this folder',
            palette,
            (event, task) => {
              this.popup = null;
              if (!directory) return;
              if (this.togglePopup('bookmark-dialog', event, task, (cx) => this.bookmarks.closeDialog(cx))) {
                this.bookmarks.openAdd(task, machine, directory);
              }
            },
          ),
        );
        rows.push(
          button('more-bookmarks', 'Bookmarks', palette, (event, task) => {
            this.popup = null;
            if (this.togglePopup('bookmarks', event, task, (cx) => this.bookmarks.closeMenu(cx))) {
              this.bookmarks.openMenu(task);
            }
          }),
        );
        if (context.pinned)
          rows.push(
            button(
              'more-follow',
              'Follow the active pane',
              palette,
              run((task) => this.workspace.follow(task)),
              false,
              'Unpin this tab and follow the active pane',
            ),
          );
        rows.push(
          button('more-repositories', 'Directories…', palette, (event, task) => {
            this.popup = null;
            this.openRepositories(event, task, true);
            task.notify();
          }),
        );
        rows.push(
          button(
            'more-refresh',
            'Refresh',
            palette,
            run((task) => this.requestRefresh(task)),
          ),
        );
      }
      rows.push(
        button('more-settings', 'Panel settings', palette, (event, task) => {
          this.popup = null;
          this.togglePopup('settings', event, task, (cx) => cx.notify());
          task.notify();
        }),
      );
      return UI.h(
        'div',
        {
          'data-files-id': 'panel-more',
          onMouseDown: UI.bind((event, cx) => {
            // The next popup (vault picker, bookmarks) opens at this row's press.
            this.trackPress(event);
            cx.stop_propagation();
          }, 'left'),
          onWheel: UI.bind((_e, cx) => cx.stop_propagation()),
          style: {
            display: 'flex',
            flexDirection: 'column',
            position: 'absolute',
            left: placement.left,
            top: placement.top,
            width: 210,
            border: '1px solid',
            borderColor: palette.accent,
            borderRadius: 6,
            background: palette.popover,
            padding: 4,
            gap: 2,
          },
        },
        rows,
      );
    }

    renderSettings(palette, placement) {
      const s = panelSettings();
      const machineName = this.workspace.current?.on ?? null;
      const vault = vaultFor(machineName);
      const pick = (name, value, current, label) =>
        button(
          `setting-${name}-${String(value)}`,
          label,
          palette,
          (_e, cx) => {
            if (current === value) return;
            setPanelSetting(name, value);
            if (name === 'listLimit') {
              for (const view of this.views.values()) view.explorer.stale = true;
              if (this.tab === 'Explorer') this.explorer.ensure(cx);
            } else if (name === 'folderLimit') {
              this.directoryCache.clear();
              if (this.directoryTarget) this.loadDirectorySuggestions(cx);
            }
          },
          current === value,
        );
      const row = (label, options) =>
        UI.h(
          'div',
          { style: { display: 'flex', gap: 4, alignItems: 'center' } },
          UI.h('div', { style: { width: 72, flex: 'none', fontSize: 11, color: palette.muted } }, label),
          options,
        );
      return UI.h(
        'div',
        {
          'data-files-id': 'panel-settings',
          onMouseDown: UI.bind((event, cx) => {
            this.trackPress(event);
            cx.stop_propagation();
          }, 'left'),
          onWheel: UI.bind((_e, cx) => cx.stop_propagation()),
          style: {
            display: 'flex',
            flexDirection: 'column',
            position: 'absolute',
            left: placement.left,
            top: placement.top,
            width: placement.width,
            border: '1px solid',
            borderColor: palette.accent,
            borderRadius: 6,
            background: palette.popover,
            padding: 8,
            gap: 6,
          },
        },
        UI.h('div', { style: { fontSize: 10.5, color: palette.dim } }, 'Panel settings'),
        row('Cards folder', [
          button(
            'setting-vault',
            vault ? 'Change…' : 'Choose…',
            palette,
            (event, cx) => this.chooseVault(cx, event),
            false,
            'Choose the Markdown cards folder',
          ),
          ...(vault
            ? [
                button(
                  'setting-vault-clear',
                  'Clear',
                  palette,
                  (_e, cx) => {
                    setVaultFolder(machineName, '');
                    this.obsidian.vaultChanged(cx);
                    cx.notify();
                  },
                  false,
                  'Forget the Markdown cards folder for this machine',
                ),
              ]
            : []),
        ]),
        UI.h(
          'div',
          {
            title: vault
              ? `${vault}${machineName ? ` on ${machineName}` : ''}`
              : 'No Markdown cards folder for this machine',
            style: {
              fontSize: 10.5,
              color: palette.dim,
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
              overflow: 'hidden',
            },
          },
          vault
            ? `${machineName ? `${machineName} · ` : ''}${vault}`
            : 'No Markdown cards folder for this machine',
        ),
        row(
          'Refresh',
          [5, 8, 15, 30].map((v) => pick('refreshSeconds', v, s.refreshSeconds, `${v}s`)),
        ),
        row(
          'List limit',
          [500, 2000, 5000].map((v) => pick('listLimit', v, s.listLimit, String(v))),
        ),
        row(
          'Folder limit',
          [1000, 5000, 10000].map((v) => pick('folderLimit', v, s.folderLimit, String(v))),
        ),
        row(
          'List max',
          [240, 320, 400, 480, 640].map((v) => pick('fileListMax', v, s.fileListMax, `${v}px`)),
        ),
        row(
          'Default diff',
          [false, true].map((v) => pick('defaultFull', v, s.defaultFull, v ? 'Full file' : 'Hunks')),
        ),
        UI.h(
          'div',
          { style: { display: 'flex', gap: 6, alignItems: 'center' } },
          this.tab !== 'Obsidian'
            ? button(
                'settings-repositories',
                'Directories…',
                palette,
                (event, cx) => this.openRepositories(event, cx, true),
                false,
                "Switch or manage this space's directories",
              )
            : null,
          UI.h(
            'div',
            { style: { flex: '1 1 0%', fontSize: 10.5, color: palette.dim } },
            'Directories apply to this space.',
          ),
          button('settings-close', 'Close', palette, (_e, cx) => this.closePopup(cx)),
        ),
      );
    }

    render(cx) {
      // The tab bar hands off one reveal request, including on first mount.
      const focusRequest = Number(shared('files-git.focusRequest')) || 0;
      if (!checking() && focusRequest > this.focusRequestAt && focusRequest >= this.createdAt - 2000) {
        const panel = findLayoutNode(layout(), PANEL);
        if (panel && !panel.hidden) {
          this.focusRequestAt = focusRequest;
          const requestedAt = focusRequest;
          cx.timer.after(0, () => {
            if (this.focusRequestAt === requestedAt && !findLayoutNode(layout(), PANEL)?.hidden)
              this.focusPanel();
          });
        }
      }
      if (this.listFocusPending) {
        cx.timer.after(0, () => {
          if (!this.listFocusPending) return;
          if (
            !this.handle.is_focused() ||
            findLayoutNode(layout(), PANEL)?.hidden ||
            !this.listShown() ||
            this.focusList()
          )
            this.listFocusPending = false;
        });
      }
      const palette = theme(),
        context = this.workspace.current || this.explorer.context;
      const repoStrip = this.renderRepoStrip(palette);
      const expanded = !!findLayoutNode(layout(), 'main')?.hidden;
      // A wide dock reads like the expanded panel: list beside detail, Split in
      // the editor. No need to hide the terminals just to get more width.
      const wideDock = expanded || this.widePanel === true;
      setContentTooltips(!this.popup);
      const content =
        this.tab === 'Explorer'
          ? this.explorer.render(palette, wideDock, this.editor.render(palette, wideDock), !this.popup)
          : this.tab === 'Obsidian'
            ? this.obsidian.render(palette, wideDock, cx)
            : this.source.render(palette, wideDock, !this.popup);
      setContentTooltips(true);
      const snapshot = context.snapshot;
      const branch = cleanLabel(snapshot?.branch || snapshot?.head?.slice(0, 8));
      const changes = snapshot ? snapshot.staged.length + snapshot.changes.length + snapshot.conflicts.length : 0;
      const ahead = snapshot?.ahead ?? 0,
        behind = snapshot?.behind ?? 0;
      const directory = this.tab === 'Explorer' ? context.cwd : context.root || context.cwd;
      const parts = splitPath(directory);
      const machine = context.on ?? '';
      const bookmarked = !!directory && !!this.bookmarks.entry(machine, directory);
      const loading = !!this.workspace.current?.loading && !context.loaded;
      const directoryRows = [];
      if (
        this.directoryTarget &&
        !this.directoryLoading &&
        !this.directoryLoadError &&
        this.directorySuggestions
      ) {
        if (this.directoryParent) directoryRows.push({ kind: 'parent', text: this.directoryParent });
        if (parentDirectory(this.directory.value())) directoryRows.push({ kind: 'up' });
        for (const entry of this.directorySuggestions) directoryRows.push({ kind: 'folder', entry });
        if (!this.directorySuggestions.length) directoryRows.push({ kind: 'empty' });
        if (this.directoryLimited) directoryRows.push({ kind: 'limit' });
      }
      const directoryHeight = Math.min(240, Math.max(24, directoryRows.length * 24));
      // Three modes have to fit beside the path in a docked panel: below the
      // threshold they are icon-only mode buttons with tooltips.
      const narrow = this.narrowHeader === true;
      const vault = vaultFor(context.on ?? null);
      const tabButton = (name, icon, mode, label = name) => {
        const selected = this.tab === name;
        const element = UI.decorate(
          UI.when(
            UI.h('div', {
              'data-files-id': `workspace-${mode}`,
              title: label,
              'aria-label': label,
              style: {
                flex: 'none',
                width: 26,
                height: 26,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 6,
                background: selected ? palette.selected : palette.background,
                color: selected ? palette.foreground : palette.muted,
                cursor: 'pointer',
                '--fg-hover-background': palette.hover,
                '--fg-hover-color': palette.foreground,
              },
            }),
            selected,
            (node) => UI.decorate(node, { style: { fontWeight: 600 } }),
          ),
          {},
          UI.h(
            'div',
            { style: { flex: 'none', width: 13, height: 13, color: selected ? palette.accent : palette.muted } },
            UI.icon(icon),
          ),
        );
        return activate(element, label, (_e, cx) => this.selectTab(name, cx));
      };
      const branchChip =
        branch &&
        activate(UI.h(
          'div',
          {
            'data-files-id': 'branch-toggle',
            'aria-haspopup': 'dialog',
            'aria-expanded': this.popup?.kind === 'branches',
            title: snapshot?.upstream ? `${branch} · ${cleanLabel(snapshot.upstream)}` : branch,
            style: {
              display: 'flex',
              flex: 'none',
              height: 22,
              paddingInline: 6,
              gap: 4,
              alignItems: 'center',
              cursor: 'pointer',
              '--fg-hover-background': palette.hover,
              borderRadius: 5,
              background: this.popup?.kind === 'branches' ? palette.selected : palette.raised,
              fontSize: 11,
            },
          },
          UI.h(
            'div',
            { style: { flex: 'none', width: 12, height: 12, color: palette.accent } },
            UI.icon('mods/workspace-chrome/git-branch.svg'),
          ),
          UI.h(
            'div',
            {
              style: {
                maxWidth: narrow ? 60 : 140,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
                color: palette.foreground,
              },
            },
            branch,
          ),
          ahead > 0 ? UI.h('div', { style: { fontSize: 10.5, color: palette.ansi2 } }, `↑${ahead}`) : null,
          behind > 0 ? UI.h('div', { style: { fontSize: 10.5, color: palette.ansi1 } }, `↓${behind}`) : null,
          changes > 0
            ? UI.h('div', {
                style: { width: 6, height: 6, flex: 'none', borderRadius: 999, background: palette.ansi3 },
              })
            : null,
          UI.h('div', { style: { width: 10, height: 10 } }, UI.icon('mods/workspace-chrome/chevron-down.svg')),
        ), 'Branches and remotes', (event, task) => {
          if (this.togglePopup('branches', event, task, cx => cx.notify())) {
            this.popup.menu = branchMenu(plugBindings, this, task);
          }
        });
      return UI.h(
        UI.Measured,
        {
          onResize: (size, task) => {
            this.size = size;
            // Crossing the reading width must repaint the content, not wait for data.
            const wide = size.width / settings().zoom >= 800;
            if (wide === this.widePanel) return;
            this.widePanel = wide;
            task.notify();
          },
        },
        UI.h(
          'div',
          {
            'data-files-id': 'files-git',
            tabIndex: -1,
            onMouseDown: UI.both(
              UI.bind((event, cx) => this.popupPress(event, cx), 'left'),
              UI.bind((event, cx) => this.repoMenuPress(event, cx), 'right'),
            ),
            onKeyDown: UI.bind((event, cx) => this.key(event, cx)),
            onKeyUp: UI.bind((event, cx) => {
              // Native source editors consume Ctrl+F key-down as a cursor move; the
              // key-up is the first place this panel sees the chord.
              if (event.key !== 'f' || event.modifiers.shift || event.modifiers.alt) return;
              if (!event.modifiers.control && !event.modifiers.platform) return;
              if (this.openFind(cx)) cx.stop_propagation();
            }),
            ref: UI.attach(this.handle),
            style: {
              display: 'flex',
              flexDirection: 'column',
              width: '100%',
              height: '100%',
              minHeight: 0,
              minWidth: 0,
              position: 'relative',
              overflow: 'hidden',
              background: palette.background,
              color: palette.foreground,
              fontSize: 12,
            },
          },
          UI.h(
            UI.Measured,
            {
              onResize: (size, task) => {
                const narrowWidth = size.width / settings().zoom < 520;
                if (narrowWidth === this.narrowHeader) return;
                this.narrowHeader = narrowWidth;
                task.notify();
              },
            },
            UI.h(
              'div',
              {
                style: {
                  display: 'flex',
                  height: 34,
                  paddingInline: 8,
                  gap: 4,
                  alignItems: 'center',
                  flex: 'none',
                  borderBottom: '1px solid',
                  borderColor: palette.border,
                },
              },
              tabButton('Explorer', 'mods/workspace-chrome/files.svg', 'explorer'),
              tabButton('Source Control', 'mods/workspace-chrome/git-compare.svg', 'source-control'),
              tabButton('Obsidian', 'mods/files-git/obsidian.svg', 'obsidian', 'Markdown'),
              UI.h('div', {
                style: { width: 1, height: 18, flex: 'none', background: palette.border, marginInline: 2 },
              }),
              this.tab === 'Obsidian'
                ? activate(
                    UI.h(
                      'div',
                      {
                        'data-files-id': 'obsidian-card',
                        title: this.obsidian.selected
                          ? `${this.obsidian.selected} — switch card`
                          : 'Choose a card',
                        style: {
                          display: 'flex',
                          flex: '1 1 0%',
                          minWidth: 0,
                          height: 26,
                          paddingInline: 6,
                          gap: 4,
                          alignItems: 'center',
                          borderRadius: 6,
                          cursor: 'pointer',
                          '--fg-hover-background': palette.hover,
                        },
                      },
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 13, height: 13, color: palette.muted } },
                        UI.icon('mods/workspace-chrome/file-text.svg'),
                      ),
                      UI.h(
                        'div',
                        {
                          style: {
                            minWidth: 0,
                            whiteSpace: 'nowrap',
                            textOverflow: 'ellipsis',
                            overflow: 'hidden',
                            color: this.obsidian.selected ? palette.foreground : palette.muted,
                          },
                        },
                        this.obsidian.selected ? cleanLabel(leafName(this.obsidian.selected)) : 'Choose a card',
                      ),
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 11, height: 11, color: palette.dim } },
                        UI.icon('mods/workspace-chrome/chevron-down.svg'),
                      ),
                    ),
                    'Switch card',
                    (_e, task) => this.obsidian.toggleList(task),
                  )
                : null,
              this.tab !== 'Obsidian'
                ? UI.h(
                    UI.Measured,
                    {
                      onResize: (size, _cx) => {
                        this.chipSize = size;
                      },
                    },
                    UI.h(
                      'div',
                      {
                        'data-files-id': 'workspace-directory',
                        title: directory ? `${directory} — choose folder` : 'Choose folder',
                        onClick: UI.bind((event, task) => this.chooseDirectory(task, event)),
                        onMouseDown: UI.bind((event, _cx) => {
                          if (event.local_position) {
                            this.chipOrigin = {
                              x: event.position.x - event.local_position.x,
                              y: event.position.y - event.local_position.y,
                            };
                          }
                        }, 'left'),
                        style: {
                          display: 'flex',
                          flex: '1 1 0%',
                          minWidth: 0,
                          height: 26,
                          paddingInline: 6,
                          gap: 4,
                          alignItems: 'center',
                          borderRadius: 6,
                          cursor: 'pointer',
                          '--fg-hover-background': palette.hover,
                        },
                      },
                      !!context.on
                        ? UI.h(
                            'div',
                            {
                              style: {
                                flex: 'none',
                                height: 18,
                                paddingInline: 5,
                                display: 'flex',
                                alignItems: 'center',
                                borderRadius: 4,
                                background: palette.raised,
                                fontSize: 10,
                                color: palette.muted,
                              },
                            },
                            context.on,
                          )
                        : null,
                      UI.h(
                        'div',
                        {
                          style: {
                            minWidth: 0,
                            maxWidth: 260,
                            whiteSpace: 'nowrap',
                            textOverflow: 'ellipsis',
                            overflow: 'hidden',
                            color: palette.dim,
                          },
                        },
                        parts?.parent ?? '',
                      ),
                      UI.h(
                        'div',
                        { style: { flex: 'none', color: parts ? palette.foreground : palette.dim } },
                        parts?.leaf ?? 'No directory',
                      ),
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 12, height: 12, color: palette.dim } },
                        UI.icon('mods/workspace-chrome/chevron-down.svg'),
                      ),
                    ),
                  )
                : null,
              this.tab !== 'Obsidian' && !narrow
                ? iconButton(
                    'bookmark-star',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 13, height: 13 } },
                      UI.icon(`mods/files-git/${bookmarked ? 'star-filled' : 'star'}.svg`),
                    ),
                    palette,
                    (event, task) => {
                      if (!directory) return;
                      if (
                        this.togglePopup('bookmark-dialog', event, task, (cx) => this.bookmarks.closeDialog(cx))
                      ) {
                        this.bookmarks.openAdd(task, machine, directory);
                      }
                    },
                    { selected: bookmarked, hint: bookmarked ? 'Edit bookmark' : 'Bookmark this folder' },
                  )
                : null,
              this.tab !== 'Obsidian' && !narrow
                ? iconButton(
                    'bookmark-list',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 13, height: 13 } },
                      UI.icon(`mods/files-git/${this.bookmarks.open ? 'bookmark-filled' : 'bookmark'}.svg`),
                    ),
                    palette,
                    (event, task) => {
                      if (this.togglePopup('bookmarks', event, task, (cx) => this.bookmarks.closeMenu(cx))) {
                        this.bookmarks.openMenu(task);
                      }
                    },
                    { selected: this.bookmarks.open, hint: 'Bookmarks' },
                  )
                : null,
              this.tab !== 'Obsidian' && !narrow && context.pinned
                ? UI.h(
                    'div',
                    {
                      'data-files-id': 'workspace-follow',
                      title: 'Unpin and follow the active pane',
                      onClick: UI.bind((_e, task) => this.workspace.follow(task)),
                      style: {
                        display: 'flex',
                        flex: 'none',
                        height: 22,
                        paddingInline: 6,
                        gap: 4,
                        alignItems: 'center',
                        borderRadius: 5,
                        background: palette.raised,
                        fontSize: 11,
                        color: palette.muted,
                        cursor: 'pointer',
                        '--fg-hover-background': palette.hover,
                        '--fg-hover-color': palette.foreground,
                      },
                    },
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 12, height: 12 } },
                      UI.icon('mods/workspace-chrome/pin-off.svg'),
                    ),
                    'Follow',
                  )
                : null,
              this.tab !== 'Obsidian' && !!branch ? branchChip : null,
              this.tab !== 'Obsidian' && !narrow
                ? UI.h('div', {
                    style: { width: 1, height: 16, flex: 'none', background: palette.border, marginInline: 2 },
                  })
                : null,
              this.tab === 'Obsidian'
                ? iconButton(
                    'obsidian-folder',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 14, height: 14 } },
                      UI.icon('mods/workspace-chrome/folder.svg'),
                    ),
                    palette,
                    (event, task) => this.chooseVault(task, event),
                    {
                      hint: `Markdown cards folder on ${context.on ?? 'this computer'}: ${vault || 'not chosen'}`,
                    },
                  )
                : null,
              this.tab === 'Obsidian' && this.obsidian.loading
                ? UI.h(
                    'div',
                    {
                      style: {
                        width: 26,
                        height: 26,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      },
                    },
                    UI.h(
                      'div',
                      {
                        style: {
                          flex: 'none',
                          width: 13,
                          height: 13,
                          color: palette.muted,
                          animation: 'files-spin 900ms linear infinite',
                        },
                      },
                      UI.icon('mods/workspace-chrome/spinner.svg'),
                    ),
                  )
                : null,
              this.tab === 'Obsidian' && !this.obsidian.loading
                ? iconButton(
                    'obsidian-refresh',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 14, height: 14 } },
                      UI.icon('mods/files-git/refresh.svg'),
                    ),
                    palette,
                    (_e, task) => this.obsidian.reload(task),
                    { hint: 'Reload cards' },
                  )
                : null,
              this.tab !== 'Obsidian' && !narrow && loading
                ? UI.h(
                    'div',
                    {
                      style: {
                        width: 26,
                        height: 26,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      },
                    },
                    UI.h(
                      'div',
                      {
                        style: {
                          flex: 'none',
                          width: 13,
                          height: 13,
                          color: palette.muted,
                          animation: 'files-spin 900ms linear infinite',
                        },
                      },
                      UI.icon('mods/workspace-chrome/spinner.svg'),
                    ),
                  )
                : null,
              this.tab !== 'Obsidian' && !narrow && !loading
                ? iconButton(
                    'workspace-refresh',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 14, height: 14 } },
                      UI.icon('mods/files-git/refresh.svg'),
                    ),
                    palette,
                    (_e, task) => this.requestRefresh(task),
                    { hint: 'Refresh' },
                  )
                : null,
              !narrow
                ? iconButton(
                    'workspace-settings',
                    UI.h(
                      'div',
                      { style: { flex: 'none', width: 14, height: 14 } },
                      UI.icon('mods/workspace-chrome/settings.svg'),
                    ),
                    palette,
                    (event, task) => {
                      this.togglePopup('settings', event, task, (closeTask) => closeTask.notify());
                      task.notify();
                    },
                    { selected: this.popup?.kind === 'settings', hint: 'Panel settings' },
                  )
                : null,
              narrow
                ? iconButton(
                    'workspace-more',
                    UI.h('div', { style: { fontSize: 15 } }, '…'),
                    palette,
                    (event, task) => {
                      this.togglePopup('more', event, task, (closeTask) => closeTask.notify());
                      task.notify();
                    },
                    { selected: this.popup?.kind === 'more', hint: 'More panel actions' },
                  )
                : null,
              iconButton(
                'workspace-expand',
                UI.h(
                  'div',
                  { style: { flex: 'none', width: 14, height: 14 } },
                  UI.icon(`mods/pane/${expanded ? 'unzoom' : 'zoom'}.svg`),
                ),
                palette,
                (_e, task) => this.toggleExpanded(task),
                { selected: expanded, hint: expanded ? 'Dock · Esc' : 'Expand' },
              ),
              iconButton(
                'workspace-close',
                UI.h(
                  'div',
                  { style: { flex: 'none', width: 13, height: 13 } },
                  UI.icon('mods/workspace-chrome/x.svg'),
                ),
                palette,
                (_e, task) => this.close(task),
                { danger: true, hint: 'Close' },
              ),
            ),
          ),
          !!repoStrip ? repoStrip : null,
          !!this.directoryError && !this.directoryTarget ? message(this.directoryError, palette) : null,
          UI.h(
            'div',
            {
              'data-files-id': `workspace-content-${this.view.key}`,
              style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 },
            },
            content,
          ),
          !!this.popup
            ? UI.h('div', {
                'data-files-id': 'panel-popup-backdrop',
                onMouseDown: UI.bind((_e, cx) => this.closePopup(cx), 'left'),
                onWheel: UI.bind((_e, cx) => cx.stop_propagation()),
                style: { position: 'absolute', top: 36, left: 0, right: 0, bottom: 0 },
              })
            : null,
          !!this.quickOpen.context ? this.quickOpen.render(palette, this.popupPlacement('quick-open')) : null,
          this.bookmarks.open
            ? this.bookmarks.renderMenu(
                palette,
                machine,
                context.on ?? 'This computer',
                this.popupPlacement('bookmarks'),
                (entry, task) => {
                  this.closePopup(task);
                  const error = this.workspace.pin(entry.path, context, task);
                  if (error) this.directoryError = error;
                  task.notify();
                },
                (machineName, entry, task) => {
                  const anchor = this.popup?.anchor ?? null;
                  this.bookmarks.edit(task, machineName, entry);
                  this.popup = { kind: 'bookmark-dialog', anchor, close: (cx) => this.bookmarks.closeDialog(cx) };
                  task.notify();
                },
              )
            : null,
          !!this.bookmarks.dialog
            ? this.bookmarks.renderDialog(palette, this.popupPlacement('bookmark-dialog'))
            : null,
          this.popup?.kind === 'repositories'
            ? this.renderRepositories(palette, this.popupPlacement('repositories'))
            : null,
          this.popup?.kind === 'repo-menu'
            ? this.renderRepoMenu(palette, this.popupPlacement('repo-menu'))
            : null,
          !!this.directoryTarget && this.popup?.kind === 'directory'
            ? this.renderDirectoryPicker(
                palette,
                directoryRows,
                directoryHeight,
                this.popupPlacement('directory'),
              )
            : null,
          this.popup?.kind === 'settings' ? this.renderSettings(palette, this.popupPlacement('settings')) : null,
          this.popup?.kind === 'branches' ? this.popup.menu.render(palette, this.popupPlacement('branches')) : null,
          this.popup?.kind === 'more' ? this.renderMore(palette, this.popupPlacement('more')) : null,
        ),
      );
    }
  }

  Object.assign(FilesGit.prototype, directoryPickerMethods, popupManagerMethods, repoSwitcherMethods);

  return { default: FilesGit };
}
