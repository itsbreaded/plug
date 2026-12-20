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

  const activate = plugBindings.widgets.activate;
  const cleanLabel = plugBindings.widgets.cleanLabel;

  const findLayoutNode = plugBindings.context.findLayoutNode;
  const PANEL = plugBindings.context.PANEL;

  // The directory strip. Switching is a pin (the tab's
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
      if (summary.counts?.conflicts) return palette.danger;
      if (summary.counts?.changed || summary.drafts) return palette.warning;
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
          'aria-current': isActive || undefined,
          'aria-haspopup': 'menu',
          onContextMenu: UI.bind((event, task) => {
            task.stop_propagation();
            this.openRepoMenu(event, root, task);
          }),
          style: {
            display: 'flex',
            height: 22,
            paddingInline: 7,
            gap: 5,
            flex: 'none',
            maxWidth: maxWidth,
            alignItems: 'center',
            borderRadius: 5,
            background: isActive ? palette.selected : 'transparent',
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
        // Reserve the status dot before asynchronous Git results arrive.
        UI.h('div', { style: { width: 6, height: 6, flex: 'none', borderRadius: 999, background: dot || 'transparent' } }),
      );
      return UI.decorate(
        activate(segment, isActive ? `${label} (active directory)` : `Switch to ${label}`, (_event, task) =>
          this.switchRepo(root, task),
        ),
        {
          onKeyDown: UI.bind((event, task) => {
            if (event.key !== 'f10' || !event.modifiers.shift) return;
            task.stop_propagation();
            this.openRepoMenu(event, root, task);
          }),
        },
      );
    },

    renderRepoStrip(palette, inline, statusWidth) {
      const roots = this.repoRoots();
      if (!roots.length) return null;
      const active = this.repoActive();
      const labels = rootLabels(roots);
      const panelWidth = (this.size?.width ?? 520) / (settings().zoom || 1);
      const width = inline ? Math.max(220, panelWidth - 600) : panelWidth - statusWidth - 12;
      const segmentWidth = Math.min(160, Math.max(64, width - 96));
      return UI.h(
        'div',
        {
          'data-files-id': 'repo-strip',
          style: {
            display: 'flex',
            height: 28,
            flex: inline ? '0 1 auto' : '1 1 0%',
            maxWidth: inline ? width : undefined,
            minWidth: 0,
            paddingInline: inline ? 2 : 8,
            gap: 4,
            alignItems: 'center',
          },
        },
        width >= 210 && UI.h('div', { style: { flex: 'none', fontSize: 9.5, color: palette.dim } }, 'Dirs'),
        UI.h(UI.ScrollStrip, { active: active && rootId(active), label: 'Open directories' },
          roots.map(root => UI.decorate(this.repoSegment(root, labels, active, palette, segmentWidth), { key: rootId(root) }))),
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

    forgetRepo(space, root, cx) {
      if (!space || !root) return false;
      const reason = this.repoForgetReason(space, root);
      if (reason) {
        notify({ title: `Cannot close ${leafName(root.cwd)}`, body: reason, level: 'warning' });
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
        cx.notify();
        const nextLabel = next ? (rootLabels(this.repoRoots()).get(rootId(next)) ?? leafName(next.cwd)) : '';
        notify({ title: `Closed ${leafName(root.cwd)}`, body: nextLabel ? `Switched to ${nextLabel}.` : '' });
      }
      return removed;
    },

    openRepoMenu(event, root, cx) {
      this.closePopup(cx);
      const anchor = event.key ? event.trigger : event.position;
      this.popup = { kind: 'repo-menu', root, trigger: event.trigger, anchor, close: task => task.notify() };
      cx.notify();
    },

    renderRepoMenu() {
      const space = this.repoSpaceList();
      const { root, anchor } = this.popup;
      const reason = this.repoForgetReason(space, root);
      return UI.h(UI.ActionMenu, {
        'data-files-id': 'panel-repo-menu', label: 'Directory actions', anchor,
        place: UI.placeMenu, onDismiss: () => UI.invoke((_e, task) => this.dismissPopup(task)),
      }, UI.h(UI.MenuItem, {
        'data-files-id': 'repo-menu-close', disabled: !!reason,
        title: reason || 'Files stay on disk',
        onClick: UI.bind((_e, task) => {
          if (this.forgetRepo(space, root, task)) this.closePopup(task);
        }),
      }, 'Close directory'),
      reason && UI.h('div', { className: 'plug-hint', style: { padding: '0 8px 5px' } }, reason));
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
  };

  return { repoSwitcherMethods: repoSwitcherMethods };
}
