export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const layout = plugBindings.actions.layout;
  const notify = plugBindings.actions.notify;
  const panes = plugBindings.actions.panes;
  const run = plugBindings.actions.run;
  const settings = plugBindings.actions.settings;
  const spaces = plugBindings.actions.spaces;

  const isDirty = plugBindings.fileEditorLoad.isDirty;

  const leafName = plugBindings.paths.leafName;
  const pathIsUnder = plugBindings.paths.pathIsUnder;

  const changeCounts = plugBindings.reposData.changeCounts;
  const containingRoot = plugBindings.reposData.containingRoot;
  const forgetReason = plugBindings.reposData.forgetReason;
  const rootElementId = plugBindings.reposData.rootElementId;
  const rootId = plugBindings.reposData.rootId;
  const rootLabels = plugBindings.reposData.rootLabels;
  const visibleRoots = plugBindings.reposData.visibleRoots;

  const activate = plugBindings.widgets.activate;
  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const message = plugBindings.widgets.message;
  const moveIndex = plugBindings.widgets.moveIndex;

  const findLayoutNode = plugBindings.context.findLayoutNode;
  const PANEL = plugBindings.context.PANEL;

  // The directory strip and its one Directories popup. Switching is a pin (the tab's
  // single folder), so the existing per-(tab, folder) view cache restores the
  // diff, selection, scroll and commit message; nothing here retargets a view.
  function ageLabel(at) {
    if (!at) return 'not read yet';
    const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (seconds < 60) return 'just now';
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    return `${Math.round(minutes / 60)}h ago`;
  }

  const repoSwitcherMethods = {
    repoSpaceList() {
      return spaces().find((space) => space.active) ?? null;
    },

    repoRoots() {
      const space = this.repoSpaceList();
      return space ? this.repos.roots(space) : [];
    },

    // The active directory is the one containing the panel's current folder
    // (a pin inside a directory still lights up that directory).
    repoActive() {
      const roots = this.repoRoots();
      if (!roots.length) return null;
      const context = this.workspace.current;
      const cwd = context?.cwd ?? this.workspace.locate()?.cwd ?? null;
      return cwd ? containingRoot(cwd, roots) : null;
    },

    repoPaneCwds() {
      const space = this.repoSpaceList();
      if (!space) return [];
      const tabs = new Set(space.tabs.map((tab) => tab.id));
      return panes()
        .filter((pane) => tabs.has(pane.tab) && pane.cwd)
        .map((pane) => pane.cwd);
    },

    repoDrafts(root) {
      const paths = [];
      for (const document of this.drafts.values()) {
        if (!isDirty(document) || (document.on ?? null) !== (root.on ?? null)) continue;
        if (pathIsUnder(document.path, root.cwd)) paths.push(document.path);
      }
      return paths;
    },

    // The active directory reads its live snapshot; the others read the light
    // background status. `counts` is null until a status has been read.
    repoSummary(root, active) {
      const drafts = this.repoDrafts(root).length;
      if (active) {
        const context = this.workspace.current;
        return {
          counts: context?.snapshot ? changeCounts(context.snapshot) : null,
          branch: context?.snapshot?.branch || null,
          at: context?.snapshot ? Date.now() : 0,
          error: context?.error ?? null,
          drafts,
        };
      }
      const status = this.repos.statusFor(root);
      return {
        counts: status?.counts ?? null,
        branch: status?.branch ?? null,
        at: status?.at ?? 0,
        error: status?.error ?? null,
        drafts,
      };
    },

    repoTooltip(root, summary, label) {
      const parts = [cleanLabel(label)];
      if (root.on) parts.push(`on ${cleanLabel(root.on)}`);
      parts.push(cleanLabel(root.cwd));
      if (summary.branch) parts.push(cleanLabel(summary.branch));
      if (summary.counts) {
        const bits = [];
        if (summary.counts.staged) bits.push(`${summary.counts.staged} staged`);
        if (summary.counts.changes) bits.push(`${summary.counts.changes} unstaged`);
        if (summary.counts.conflicts) bits.push(`${summary.counts.conflicts} conflict`);
        parts.push(bits.length ? bits.join(', ') : 'clean');
      } else parts.push(summary.error ? 'status unavailable' : 'status not read yet');
      if (summary.drafts) parts.push(`${summary.drafts} unsaved draft${summary.drafts === 1 ? '' : 's'}`);
      if (summary.error)
        parts.push(summary.at ? `last read failed · seen ${ageLabel(summary.at)}` : 'status unavailable');
      else if (summary.counts) parts.push(`seen ${ageLabel(summary.at)}`);
      return parts.join(' · ');
    },

    repoDot(summary, palette) {
      if (summary.error) return palette.dim;
      if (summary.counts?.conflicts) return palette.ansi1;
      if (summary.counts?.changed || summary.drafts) return palette.ansi3;
      return null;
    },

    repoSegment(root, labels, active, palette, maxWidth) {
      const isActive = !!active && rootId(root) === rootId(active);
      const summary = this.repoSummary(root, isActive);
      const label = labels.get(rootId(root)) ?? leafName(root.cwd);
      const dot = this.repoDot(summary, palette);
      const segment = UI.h(
        'div',
        {
          'data-files-id': rootElementId(root),
          title: this.repoTooltip(root, summary, label),
          onMouseDown: UI.bind((_event, _task) => {
            // The panel's own right-press handler opens the menu after this
            // bubbles up, using the panel-relative pointer position it receives.
            this.repoMenuRoot = root;
          }, 'right'),
          style: {
            display: 'flex',
            height: 22,
            paddingInline: 7,
            gap: 5,
            flex: 'none',
            maxWidth: maxWidth,
            alignItems: 'center',
            borderRadius: 5,
            background: isActive ? palette.selected : palette.background,
            cursor: 'pointer',
            ...(isActive ? {} : { '--fg-hover-background': palette.hover }),
          },
        },
        UI.h(
          'div',
          {
            style: {
              minWidth: 0,
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
              overflow: 'hidden',
              fontSize: 11,
              color: isActive ? palette.foreground : palette.muted,
            },
          },
          label,
        ),
        !!dot
          ? UI.h('div', { style: { width: 6, height: 6, flex: 'none', borderRadius: 999, background: dot } })
          : null,
      );
      return UI.decorate(
        activate(segment, isActive ? `${label} (active directory)` : `Switch to ${label}`, (_event, task) =>
          this.switchRepo(root, task),
        ),
        {
          onKeyDown: UI.bind((event, task) => {
            if (event.key !== 'f10' || !event.modifiers.shift) return;
            task.stop_propagation();
            this.repoMenuRoot = null;
            this.openRepoMenu(null, root, task);
          }),
        },
      );
    },

    renderRepoStrip(palette) {
      if (this.tab === 'Obsidian') return null;
      const roots = this.repoRoots();
      if (!roots.length) return null;
      const active = this.repoActive();
      const labels = rootLabels(roots);
      const width = (this.size?.width ?? 520) / (settings().zoom || 1);
      // Reserve the label, add, overflow and chevron before sizing segments; the
      // active root always stays visible and the rest live behind +N.
      const max = width >= 560 ? 3 : width >= 400 ? 2 : 1;
      const shown = visibleRoots(roots, active, max);
      const hidden = roots.length - shown.length;
      const capLabel = hidden > 0 ? `+${hidden}` : '';
      const segmentWidth = Math.max(64, Math.min(160, Math.floor((width - 134) / max)));
      return UI.h(
        'div',
        {
          'data-files-id': 'repo-strip',
          tabIndex: -1,
          onKeyDown: UI.bind((event, cx) => {
            if (event.key !== 'left' && event.key !== 'right') return;
            cx.stop_propagation();
            if (event.key === 'left') {
              if (typeof cx.focus_prev === 'function') cx.focus_prev();
            } else if (typeof cx.focus_next === 'function') cx.focus_next();
          }),
          ref: UI.attach(this.stripFocus),
          style: {
            display: 'flex',
            height: 28,
            flex: 'none',
            paddingInline: 8,
            gap: 4,
            alignItems: 'center',
            borderBottom: '1px solid',
            borderColor: palette.border,
          },
        },
        UI.h('div', { style: { flex: 'none', fontSize: 9.5, color: palette.dim } }, 'Dirs'),
        shown.map((root) => this.repoSegment(root, labels, active, palette, segmentWidth)),
        activate(
          UI.h(
            'div',
            {
              'data-files-id': 'repo-strip-add',
              title: 'Add directory…',
              style: {
                display: 'flex',
                flex: 'none',
                height: 24,
                minWidth: 24,
                paddingInline: 6,
                gap: 3,
                alignItems: 'center',
                borderRadius: 5,
                cursor: 'pointer',
                '--fg-hover-background': palette.hover,
              },
            },
            UI.h('div', { style: { fontSize: 12.5, color: palette.muted } }, width >= 480 ? '+ Add' : '+'),
          ),
          'Add directory',
          (event, task) => this.addDirectory(event, task),
        ),
        UI.h('div', { style: { flex: '1 1 0%' } }),
        activate(
          UI.h(
            'div',
            {
              'data-files-id': 'repo-strip-more',
              title: 'Directories…',
              style: {
                display: 'flex',
                flex: 'none',
                height: 24,
                paddingInline: 5,
                gap: 3,
                alignItems: 'center',
                borderRadius: 5,
                cursor: 'pointer',
                '--fg-hover-background': palette.hover,
              },
            },
            !!capLabel ? UI.h('div', { style: { fontSize: 10, color: palette.muted } }, capLabel) : null,
            UI.h(
              'div',
              { style: { flex: 'none', width: 11, height: 11, color: palette.muted } },
              UI.icon('mods/workspace-chrome/chevron-down.svg'),
            ),
          ),
          'Directories',
          (event, task) => this.openRepositories(event, task),
        ),
      );
    },

    // One click from the strip: the normal folder picker pins the folder, and the
    // folder's Git root joins the ticket's set on the next sync.
    addDirectory(event, cx) {
      if (this.popup) this.closePopup(cx);
      this.directoryPrompt = 'Choose a directory to add to this ticket';
      this.directoryAddMode = true;
      this.chooseDirectory(cx, event);
    },

    switchRepo(root, cx) {
      if (!root) return;
      if (this.popup?.kind === 'repositories') this.closePopup(cx);
      const error = this.workspace.pin(root.cwd, this.workspace.locate(), cx);
      if (error) notify({ title: 'Could not switch directory', body: error, level: 'warning' });
      else this.focusPanel();
      cx.notify();
    },

    cycleRepo(direction, cx) {
      const roots = this.repoRoots();
      if (roots.length < 2) return;
      const panel = findLayoutNode(layout(), PANEL);
      if (panel?.hidden) run('layout.show', { id: PANEL });
      const active = this.repoActive();
      const index = roots.findIndex((root) => !!active && rootId(root) === rootId(active));
      const next =
        index < 0
          ? direction > 0
            ? 0
            : roots.length - 1
          : roots[(index + direction + roots.length) % roots.length];
      this.switchRepo(next, cx);
    },

    openRepositories(event, cx, force = false) {
      // The strip and repository controls do not exist on the cards tab; a
      // palette or menu command still lands in a code mode.
      if (this.tab === 'Obsidian') this.selectTab('Source Control', cx);
      // A menu row that closed the popup on the same press must still open it.
      if (force) this.popupDismissed = null;
      const roots = this.repoRoots();
      const active = this.repoActive();
      const index = active ? roots.findIndex((root) => rootId(root) === rootId(active)) : 0;
      this.repoCursor = index < 0 ? 0 : index;
      if (!this.togglePopup('repositories', event, cx, (task) => task.notify())) return;
      cx.timer.after(0, () => {
        if (this.popup?.kind !== 'repositories') return;
        this.repoFocus.focus();
        this.repoScroll.scroll_to_item(this.repoCursor);
      });
      cx.notify();
    },

    // Palette command: reveal the panel first, so the popup is not opened into
    // a hidden block.
    repositoriesCommand(cx) {
      const panel = findLayoutNode(layout(), PANEL);
      if (panel?.hidden) run('layout.show', { id: PANEL });
      this.focusPanel();
      this.openRepositories(null, cx, true);
    },

    repositoriesKey(event, cx) {
      if (this.popup?.kind !== 'repositories') return;
      const roots = this.repoRoots();
      if (event.key === 'up' || event.key === 'down') {
        this.repoCursor = moveIndex(this.repoCursor, event.key, roots.length);
        this.repoScroll.scroll_to_item(this.repoCursor);
        cx.stop_propagation();
        cx.notify();
      } else if (event.key === 'enter' || event.key === 'space' || event.key === ' ') {
        const root = roots[this.repoCursor];
        if (!root) return;
        cx.stop_propagation();
        this.switchRepo(root, cx);
      } else if (event.key === 'escape') {
        cx.stop_propagation();
        this.closePopup(cx);
        if (this.repoRoots().length && this.tab !== 'Obsidian') this.stripFocus.focus();
        else this.handle.focus();
      }
    },

    repoSpaceRef(context) {
      if (!context?.space) return null;
      return { id: context.space, machine: context.tabMachine ?? context.on ?? null };
    },

    repoForgetReason(space, root) {
      if (!root) return 'No directory selected';
      const roots = this.repoRoots();
      const active = this.repoActive();
      const isActive = !!active && rootId(active) === rootId(root);
      // The last repository cannot be closed: the panel always shows one.
      if (isActive && roots.length <= 1) return 'The only directory';
      return forgetReason(root, {
        activeRoot: isActive ? null : active,
        paneCwds: this.repoPaneCwds(),
        pinnedCwds: this.repoPinnedCwds(space),
        draftPaths: this.repoDrafts(root),
      });
    },

    // Used by the row's ×, a segment's context menu and Delete: one guard and
    // one close-and-switch path for all.
    forgetRepo(space, root, cx, announce = true) {
      if (!space || !root) return false;
      const reason = this.repoForgetReason(space, root);
      if (reason) {
        if (announce) notify({ title: `Cannot close ${leafName(root.cwd)}`, body: reason, level: 'warning' });
        return false;
      }
      const roots = this.repoRoots();
      const index = roots.findIndex((item) => rootId(item) === rootId(root));
      const active = this.repoActive();
      const wasActive = !!active && rootId(active) === rootId(root);
      const removed = this.repos.forget(space, root);
      if (removed) {
        let next = null;
        if (wasActive) {
          // The closed repository was the one on screen; move to the next open
          // repository (or the previous when it was last in the strip).
          const remaining = this.repoRoots();
          next = remaining[Math.min(Math.max(0, index), remaining.length - 1)];
          if (next) this.workspace.pin(next.cwd, this.workspace.locate(), cx);
        }
        this.repoCursor = Math.min(this.repoCursor, Math.max(0, this.repoRoots().length - 1));
        cx.notify();
        if (announce) {
          const nextLabel = next ? (rootLabels(this.repoRoots()).get(rootId(next)) ?? leafName(next.cwd)) : '';
          notify({ title: `Closed ${leafName(root.cwd)}`, body: nextLabel ? `Switched to ${nextLabel}.` : '' });
        }
      }
      return removed;
    },

    // Right-click in the panel: a segment press recorded its root already, and
    // this handler's `local_position` is panel-relative, so the menu opens at
    // the pointer. Shift+F10 opens it just below the strip instead.
    repoMenuPress(event, cx) {
      const root = this.repoMenuRoot;
      if (!root) return;
      this.repoMenuRoot = null;
      this.openRepoMenu(event.local_position ?? null, root, cx);
    },

    openRepoMenu(localPoint, root, cx) {
      if (!root) return;
      if (this.popup) this.closePopup(cx);
      this.repoMenuRoot = root;
      const zoom = settings().zoom || 1;
      this.repoMenuAnchor = localPoint ? { left: localPoint.x / zoom, top: localPoint.y / zoom } : null;
      this.popup = { kind: 'repo-menu', anchor: null, close: (task) => task.notify() };
      cx.timer.after(0, () => {
        if (this.popup?.kind === 'repo-menu') this.repoMenuFocus.focus();
      });
      cx.notify();
    },

    renderRepoMenu(palette, placement) {
      const space = this.repoSpaceList();
      const root = this.repoMenuRoot;
      if (!root) return null;
      const active = this.repoActive();
      const isActive = !!active && rootId(active) === rootId(root);
      const label = rootLabels(this.repoRoots()).get(rootId(root)) ?? leafName(root.cwd);
      const reason = this.repoForgetReason(space, root);
      const hint = `Close ${label}; the folder and its files stay on disk`;
      return UI.h(
        'div',
        {
          'data-files-id': 'panel-repo-menu',
          tabIndex: -1,
          onKeyDown: UI.bind((event, task) => {
            if (event.key === 'escape') {
              task.stop_propagation();
              this.closePopup(task);
              this.stripFocus.focus();
            } else if ((event.key === 'enter' || event.key === 'space' || event.key === ' ') && !reason) {
              task.stop_propagation();
              if (this.forgetRepo(space, root, task)) this.closePopup(task);
            }
          }),
          onMouseDown: UI.bind((_event, task) => task.stop_propagation(), 'left'),
          onWheel: UI.bind((_event, task) => task.stop_propagation()),
          ref: UI.attach(this.repoMenuFocus),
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
            padding: 4,
            gap: 2,
          },
        },
        UI.h(
          'div',
          { style: { display: 'flex', height: 28, paddingInline: 6, gap: 6, alignItems: 'center', minWidth: 0 } },
          UI.h(
            'div',
            {
              title: cleanLabel(root.cwd),
              style: {
                flex: '1 1 0%',
                minWidth: 0,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
                fontSize: 12,
                color: palette.foreground,
              },
            },
            label,
          ),
          isActive
            ? UI.h('div', { style: { flex: 'none', fontSize: 9.5, color: palette.dim } }, 'Current')
            : null,
          !!root.on
            ? UI.h('div', { style: { flex: 'none', fontSize: 9.5, color: palette.dim } }, cleanLabel(root.on))
            : null,
        ),
        !!reason
          ? UI.h(
              'div',
              {
                title: reason,
                style: {
                  paddingInline: 6,
                  minWidth: 0,
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  fontSize: 9.5,
                  color: palette.dim,
                },
              },
              reason,
            )
          : null,
        !reason
          ? activate(
              UI.h(
                'div',
                {
                  'data-files-id': 'repo-menu-close',
                  title: hint,
                  style: {
                    width: '100%',
                    height: 28,
                    paddingInline: 7,
                    display: 'flex',
                    alignItems: 'center',
                    minWidth: 0,
                    borderRadius: 4,
                    cursor: 'pointer',
                    '--fg-hover-background': `${palette.ansi1}22`,
                  },
                },
                UI.h(
                  'div',
                  {
                    style: {
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                      fontSize: 12,
                      color: palette.ansi1,
                    },
                  },
                  'Close',
                ),
              ),
              `Close ${label}`,
              (_event, task) => {
                if (this.forgetRepo(space, root, task)) this.closePopup(task);
              },
            )
          : null,
      );
    },

    repoPinnedCwds(space) {
      if (!space || !this.panelState?.pinsFor) return [];
      const tabs = new Set(space.tabs.map((tab) => tab.id));
      const activeTab = space.tabs.find((tab) => tab.active)?.id ?? null;
      // The active tab's pin is the panel's current location; closing it is the
      // supported close-the-active-repo case (the pin then moves to the next).
      return this.panelState
        .pinsFor(space.machine ?? null)
        .filter((row) => tabs.has(row.tab) && row.tab !== activeTab)
        .map((row) => row.cwd);
    },

    // A row is a pointer target, not a tab stop: the popup owns the keyboard, so
    // Enter always switches the cursor row and Tab reaches the footer actions.
    repoRow(space, root, label, summary, isActive, palette, index, cursor) {
      const dot = this.repoDot(summary, palette);
      const details = [];
      if (summary.error) details.push(summary.at ? `stale · ${ageLabel(summary.at)}` : 'unavailable');
      else if (summary.counts?.conflicts) details.push(`${summary.counts.conflicts} conflict`);
      else if (summary.counts?.changed) details.push(`${summary.counts.changed} changed`);
      else if (summary.counts) details.push('clean');
      if (summary.drafts) details.push(`${summary.drafts} draft`);
      if (summary.branch) details.push(cleanLabel(summary.branch));
      const description = `${label}${isActive ? ', current' : ''}. ${details.join(', ') || 'status not read yet'}. ${cleanLabel(root.cwd)}`;
      const reason = this.repoForgetReason(space, root);
      const closeHint = reason ?? `Close ${label}${isActive ? ' and switch to the next directory' : ''}`;
      const close = reason
        ? UI.h(
            'div',
            {
              'data-files-id': `repository-close-${rootElementId(root)}`,
              title: reason,
              style: {
                flex: 'none',
                width: 18,
                height: 18,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 3,
              },
            },
            UI.h('div', { style: { fontSize: 12, color: palette.dim } }, '×'),
          )
        : activate(
            UI.h(
              'div',
              {
                'data-files-id': `repository-close-${rootElementId(root)}`,
                title: closeHint,
                onMouseDown: UI.bind((_event, task) => task.stop_propagation(), 'left'),
                style: {
                  flex: 'none',
                  width: 18,
                  height: 18,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 3,
                  cursor: 'pointer',
                  '--fg-hover-background': `${palette.ansi1}22`,
                  '--fg-hover-color': palette.ansi1,
                },
              },
              UI.h('div', { style: { fontSize: 12, color: palette.muted } }, '×'),
            ),
            closeHint,
            (_event, task) => this.forgetRepo(space, root, task),
          );
      return UI.decorate(
        UI.when(
          UI.h('div', {
            'data-files-id': `repository-row-${rootElementId(root)}`,
            role: 'button',
            tabIndex: -1,
            'aria-label': description,
            style: {
              display: 'flex',
              height: 30,
              paddingInline: 6,
              gap: 8,
              flex: 'none',
              alignItems: 'center',
              borderRadius: 4,
              cursor: 'pointer',
            },
          }),
          index === cursor,
          (node) => UI.decorate(node, { style: { background: palette.selected } }),
        ),
        {
          onMouseEnter: () =>
            UI.invoke((hovered, task) => {
              // Hovering moves the list cursor, so Delete and the footer act on the
              // row under the pointer without switching repositories.
              if (!hovered || this.repoCursor === index) return;
              this.repoCursor = index;
              task.notify();
            }, true),
          onMouseLeave: () =>
            UI.invoke((hovered, task) => {
              // Hovering moves the list cursor, so Delete and the footer act on the
              // row under the pointer without switching repositories.
              if (!hovered || this.repoCursor === index) return;
              this.repoCursor = index;
              task.notify();
            }, false),
          title: this.repoTooltip(root, summary, label),
          onClick: UI.bind((_event, task) => this.switchRepo(root, task)),
          style: { '--fg-hover-background': index === cursor ? palette.selected : palette.hover },
        },
        UI.h(
          'div',
          { style: { width: 12, flex: 'none', fontSize: 10, color: isActive ? palette.accent : palette.dim } },
          isActive ? '✓' : '',
        ),
        !!dot
          ? UI.h('div', { style: { width: 6, height: 6, flex: 'none', borderRadius: 999, background: dot } })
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
              fontSize: 12,
              color: isActive ? palette.foreground : palette.muted,
            },
          },
          label,
        ),
        !!root.on
          ? UI.h('div', { style: { flex: 'none', fontSize: 9.5, color: palette.dim } }, cleanLabel(root.on))
          : null,
        UI.h(
          'div',
          {
            style: {
              flex: 'none',
              maxWidth: 120,
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
              overflow: 'hidden',
              fontSize: 10,
              color: palette.dim,
            },
          },
          details.join(' · '),
        ),
        close,
      );
    },

    renderRepositories(palette, placement) {
      const space = this.repoSpaceList();
      const roots = this.repoRoots();
      const active = this.repoActive();
      const labels = rootLabels(roots);
      const cursor = Math.min(Math.max(0, this.repoCursor), Math.max(0, roots.length - 1));
      const rowHeight = 30;
      const rows = roots.map((root, index) => {
        const isActive = !!active && rootId(root) === rootId(active);
        const summary = this.repoSummary(root, isActive);
        const label = labels.get(rootId(root)) ?? leafName(root.cwd);
        return this.repoRow(space, root, label, summary, isActive, palette, index, cursor);
      });
      return UI.h(
        'div',
        {
          'data-files-id': 'panel-repositories',
          tabIndex: -1,
          onKeyDown: UI.bind((event, task) => this.repositoriesKey(event, task)),
          onMouseDown: UI.bind((event, task) => {
            this.trackPress(event);
            task.stop_propagation();
          }, 'left'),
          onWheel: UI.bind((_event, task) => task.stop_propagation()),
          ref: UI.attach(this.repoFocus),
          style: {
            display: 'flex',
            flexDirection: 'column',
            position: 'absolute',
            left: placement.left,
            top: placement.top,
            width: placement.width,
            maxHeight: 320,
            border: '1px solid',
            borderColor: palette.accent,
            borderRadius: 6,
            background: palette.popover,
            padding: 4,
            gap: 2,
          },
        },
        UI.h(
          'div',
          { style: { display: 'flex', height: 22, paddingInline: 6, gap: 6, alignItems: 'center' } },
          UI.h('div', { style: { fontSize: 10.5, color: palette.dim } }, 'Directories'),
          UI.h('div', { style: { flex: '1 1 0%' } }),
          !!space?.machine
            ? UI.h('div', { style: { fontSize: 9.5, color: palette.dim } }, cleanLabel(space.machine))
            : null,
          UI.h('div', { style: { fontSize: 9.5, color: palette.dim } }, `${roots.length}`),
        ),
        roots.length === 0 ? message('No directories in this space yet.', palette) : null,
        roots.length > 0
          ? UI.h(
              'div',
              { style: { position: 'relative' } },
              UI.h(
                'div',
                {
                  'data-files-id': 'repository-list',
                  ref: UI.attach(this.repoScroll),
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    maxHeight: Math.min(240, roots.length * rowHeight + 4),
                    overflowY: 'auto',
                  },
                },
                rows,
              ),
            )
          : null,
        UI.h(
          'div',
          { style: { display: 'flex', height: 28, paddingInline: 2, gap: 4, alignItems: 'center' } },
          button(
            'repository-add',
            'Add directory…',
            palette,
            (event, task) => this.addDirectory(event, task),
            false,
            'Choose a directory for this ticket',
          ),
          UI.h('div', { style: { flex: '1 1 0%' } }),
          UI.h('div', { style: { fontSize: 10, color: palette.dim } }, 'Right-click a directory to close it'),
        ),
      );
    },
  };

  return { repoSwitcherMethods: repoSwitcherMethods };
}
