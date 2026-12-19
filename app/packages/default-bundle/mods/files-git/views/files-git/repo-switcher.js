export default function create(plugBindings) {
const div = plugBindings.kit.div;
const svg = plugBindings.kit.svg;

const h_flex = plugBindings.base.h_flex;
const Scrollbar = plugBindings.base.Scrollbar;
const v_flex = plugBindings.base.v_flex;

const layout = plugBindings.actions.layout;
const notify = plugBindings.actions.notify;
const panes = plugBindings.actions.panes;
const run = plugBindings.actions.run;
const settings = plugBindings.actions.settings;
const spaces = plugBindings.actions.spaces;

const isDirty = plugBindings.module27.isDirty;

const leafName = plugBindings.module1.leafName;
const pathIsUnder = plugBindings.module1.pathIsUnder;

const changeCounts = plugBindings.module50.changeCounts;
const containingRoot = plugBindings.module50.containingRoot;
const forgetReason = plugBindings.module50.forgetReason;
const rootElementId = plugBindings.module50.rootElementId;
const rootId = plugBindings.module50.rootId;
const rootLabels = plugBindings.module50.rootLabels;
const visibleRoots = plugBindings.module50.visibleRoots;

const activate = plugBindings.module3.activate;
const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const message = plugBindings.module3.message;
const moveIndex = plugBindings.module3.moveIndex;

const findLayoutNode = plugBindings.module7.findLayoutNode;
const PANEL = plugBindings.module7.PANEL;


// The directory strip and its one Directories popup. Switching is a pin (the tab's
// single folder), so the existing per-(tab, folder) view cache restores the
// diff, selection, scroll and commit message; nothing here retargets a view.
function ageLabel(at) {
  if (!at) return "not read yet";
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

const repoSwitcherMethods = {
  repoSpaceList() {
    return spaces().find(space => space.active) ?? null;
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
    const tabs = new Set(space.tabs.map(tab => tab.id));
    return panes().filter(pane => tabs.has(pane.tab) && pane.cwd).map(pane => pane.cwd);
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
      parts.push(bits.length ? bits.join(", ") : "clean");
    } else parts.push(summary.error ? "status unavailable" : "status not read yet");
    if (summary.drafts) parts.push(`${summary.drafts} unsaved draft${summary.drafts === 1 ? "" : "s"}`);
    if (summary.error) parts.push(summary.at ? `last read failed · seen ${ageLabel(summary.at)}` : "status unavailable");
    else if (summary.counts) parts.push(`seen ${ageLabel(summary.at)}`);
    return parts.join(" · ");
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
    const segment = h_flex().id(rootElementId(root)).h(22).px(7).gap(5).flex_none().max_w(maxWidth).items_center().rounded(5)
      .bg(isActive ? palette.selected : palette.background)
      .cursor_pointer().tooltip(this.repoTooltip(root, summary, label))
      .hover(style => isActive ? style : style.bg(palette.hover))
      .on_mouse_down("right", (_event, _task) => {
        // The panel's own right-press handler opens the menu after this
        // bubbles up, using the panel-relative pointer position it receives.
        this.repoMenuRoot = root;
      })
      .child(div().min_w(0).truncate().text_size(11)
        .text_color(isActive ? palette.foreground : palette.muted).child(label))
      .when(!!dot, node => node.child(div().w(6).h(6).flex_none().rounded_full().bg(dot)));
    return activate(segment, isActive ? `${label} (active directory)` : `Switch to ${label}`,
      (_event, task) => this.switchRepo(root, task))
      .on_key_down((event, task) => {
        if (event.key !== "f10" || !event.modifiers.shift) return;
        task.stop_propagation();
        this.repoMenuRoot = null;
        this.openRepoMenu(null, root, task);
      });
  },

  renderRepoStrip(palette) {
    if (this.tab === "Obsidian") return null;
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
    const capLabel = hidden > 0 ? `+${hidden}` : "";
    const segmentWidth = Math.max(64, Math.min(160, Math.floor((width - 134) / max)));
    return h_flex().id("repo-strip").h(28).flex_none().px(8).gap(4).items_center()
      .border_b(1).border_color(palette.border)
      .track_focus(this.stripFocus)
      .on_key_down((event, cx) => {
        if (event.key !== "left" && event.key !== "right") return;
        cx.stop_propagation();
        if (event.key === "left") { if (typeof cx.focus_prev === "function") cx.focus_prev(); }
        else if (typeof cx.focus_next === "function") cx.focus_next();
      })
      .child(div().flex_none().text_size(9.5).text_color(palette.dim).child("Dirs"))
      .children(shown.map(root => this.repoSegment(root, labels, active, palette, segmentWidth)))
      .child(activate(h_flex().id("repo-strip-add").flex_none().h(24).min_w(24).px(6).gap(3).items_center().rounded(5)
        .cursor_pointer().tooltip("Add directory…")
        .hover(style => style.bg(palette.hover))
        .child(div().text_size(12.5).text_color(palette.muted).child(width >= 480 ? "+ Add" : "+")),
        "Add directory", (event, task) => this.addDirectory(event, task)))
      .child(div().flex_1())
      .child(activate(h_flex().id("repo-strip-more").flex_none().h(24).px(5).gap(3).items_center().rounded(5)
        .cursor_pointer().tooltip("Directories…")
        .hover(style => style.bg(palette.hover))
        .when(!!capLabel, node => node.child(div().text_size(10).text_color(palette.muted).child(capLabel)))
        .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).text_color(palette.muted)),
        "Directories", (event, task) => this.openRepositories(event, task)));
  },

  // One click from the strip: the normal folder picker pins the folder, and the
  // folder's Git root joins the ticket's set on the next sync.
  addDirectory(event, cx) {
    if (this.popup) this.closePopup(cx);
    this.directoryPrompt = "Choose a directory to add to this ticket";
    this.directoryAddMode = true;
    this.chooseDirectory(cx, event);
  },

  switchRepo(root, cx) {
    if (!root) return;
    if (this.popup?.kind === "repositories") this.closePopup(cx);
    const error = this.workspace.pin(root.cwd, this.workspace.locate(), cx);
    if (error) notify({ title: "Could not switch directory", body: error, level: "warning" });
    else this.focusPanel();
    cx.notify();
  },

  cycleRepo(direction, cx) {
    const roots = this.repoRoots();
    if (roots.length < 2) return;
    const panel = findLayoutNode(layout(), PANEL);
    if (panel?.hidden) run("layout.show", { id: PANEL });
    const active = this.repoActive();
    const index = roots.findIndex(root => !!active && rootId(root) === rootId(active));
    const next = index < 0
      ? (direction > 0 ? 0 : roots.length - 1)
      : roots[(index + direction + roots.length) % roots.length];
    this.switchRepo(next, cx);
  },

  openRepositories(event, cx, force = false) {
    // The strip and repository controls do not exist on the cards tab; a
    // palette or menu command still lands in a code mode.
    if (this.tab === "Obsidian") this.selectTab("Source Control", cx);
    // A menu row that closed the popup on the same press must still open it.
    if (force) this.popupDismissed = null;
    const roots = this.repoRoots();
    const active = this.repoActive();
    const index = active ? roots.findIndex(root => rootId(root) === rootId(active)) : 0;
    this.repoCursor = index < 0 ? 0 : index;
    if (!this.togglePopup("repositories", event, cx, task => task.notify())) return;
    cx.timer.after(0, () => {
      if (this.popup?.kind !== "repositories") return;
      this.repoFocus.focus();
      this.repoScroll.scroll_to_item(this.repoCursor);
    });
    cx.notify();
  },

  // Palette command: reveal the panel first, so the popup is not opened into
  // a hidden block.
  repositoriesCommand(cx) {
    const panel = findLayoutNode(layout(), PANEL);
    if (panel?.hidden) run("layout.show", { id: PANEL });
    this.focusPanel();
    this.openRepositories(null, cx, true);
  },

  repositoriesKey(event, cx) {
    if (this.popup?.kind !== "repositories") return;
    const roots = this.repoRoots();
    if (event.key === "up" || event.key === "down") {
      this.repoCursor = moveIndex(this.repoCursor, event.key, roots.length);
      this.repoScroll.scroll_to_item(this.repoCursor);
      cx.stop_propagation();
      cx.notify();
    } else if (event.key === "enter" || event.key === "space" || event.key === " ") {
      const root = roots[this.repoCursor];
      if (!root) return;
      cx.stop_propagation();
      this.switchRepo(root, cx);
    } else if (event.key === "escape") {
      cx.stop_propagation();
      this.closePopup(cx);
      if (this.repoRoots().length && this.tab !== "Obsidian") this.stripFocus.focus();
      else this.handle.focus();
    }
  },

  repoSpaceRef(context) {
    if (!context?.space) return null;
    return { id: context.space, machine: context.tabMachine ?? context.on ?? null };
  },

  repoForgetReason(space, root) {
    if (!root) return "No directory selected";
    const roots = this.repoRoots();
    const active = this.repoActive();
    const isActive = !!active && rootId(active) === rootId(root);
    // The last repository cannot be closed: the panel always shows one.
    if (isActive && roots.length <= 1) return "The only directory";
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
      if (announce) notify({ title: `Cannot close ${leafName(root.cwd)}`, body: reason, level: "warning" });
      return false;
    }
    const roots = this.repoRoots();
    const index = roots.findIndex(item => rootId(item) === rootId(root));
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
        const nextLabel = next
          ? rootLabels(this.repoRoots()).get(rootId(next)) ?? leafName(next.cwd) : "";
        notify({ title: `Closed ${leafName(root.cwd)}`, body: nextLabel ? `Switched to ${nextLabel}.` : "" });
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
    this.repoMenuAnchor = localPoint
      ? { left: localPoint.x / zoom, top: localPoint.y / zoom }
      : null;
    this.popup = { kind: "repo-menu", anchor: null, close: task => task.notify() };
    cx.timer.after(0, () => {
      if (this.popup?.kind === "repo-menu") this.repoMenuFocus.focus();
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
    return v_flex().id("panel-repo-menu").absolute().left(placement.left).top(placement.top).w(placement.width)
      .border_1().border_color(palette.accent).rounded(6).bg(palette.popover).p(4).gap(2)
      .track_focus(this.repoMenuFocus)
      .on_key_down((event, task) => {
        if (event.key === "escape") {
          task.stop_propagation();
          this.closePopup(task);
          this.stripFocus.focus();
        } else if ((event.key === "enter" || event.key === "space" || event.key === " ") && !reason) {
          task.stop_propagation();
          if (this.forgetRepo(space, root, task)) this.closePopup(task);
        }
      })
      .on_mouse_down("left", (_event, task) => task.stop_propagation())
      .on_scroll_wheel((_event, task) => task.stop_propagation())
      .child(h_flex().h(28).px(6).gap(6).items_center().min_w(0)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(palette.foreground)
          .tooltip(cleanLabel(root.cwd)).child(label))
        .when(isActive, node => node.child(div().flex_none().text_size(9.5).text_color(palette.dim).child("Current")))
        .when(!!root.on, node => node.child(div().flex_none().text_size(9.5).text_color(palette.dim)
          .child(cleanLabel(root.on)))))
      .when(!!reason, node => node.child(div().px(6).min_w(0).truncate().text_size(9.5)
        .text_color(palette.dim).tooltip(reason).child(reason)))
      .when(!reason, node => node.child(activate(div().id("repo-menu-close").w_full().h(28).px(7).flex()
        .items_center().min_w(0).rounded(4).cursor_pointer()
        .hover(style => style.bg(`${palette.ansi1}22`)).tooltip(hint)
        .child(div().min_w(0).truncate().text_size(12).text_color(palette.ansi1).child("Close")),
      `Close ${label}`, (_event, task) => {
        if (this.forgetRepo(space, root, task)) this.closePopup(task);
      })));
  },

  repoPinnedCwds(space) {
    if (!space || !this.panelState?.pinsFor) return [];
    const tabs = new Set(space.tabs.map(tab => tab.id));
    const activeTab = space.tabs.find(tab => tab.active)?.id ?? null;
    // The active tab's pin is the panel's current location; closing it is the
    // supported close-the-active-repo case (the pin then moves to the next).
    return this.panelState.pinsFor(space.machine ?? null)
      .filter(row => tabs.has(row.tab) && row.tab !== activeTab).map(row => row.cwd);
  },

  // A row is a pointer target, not a tab stop: the popup owns the keyboard, so
  // Enter always switches the cursor row and Tab reaches the footer actions.
  repoRow(space, root, label, summary, isActive, palette, index, cursor) {
    const dot = this.repoDot(summary, palette);
    const details = [];
    if (summary.error) details.push(summary.at ? `stale · ${ageLabel(summary.at)}` : "unavailable");
    else if (summary.counts?.conflicts) details.push(`${summary.counts.conflicts} conflict`);
    else if (summary.counts?.changed) details.push(`${summary.counts.changed} changed`);
    else if (summary.counts) details.push("clean");
    if (summary.drafts) details.push(`${summary.drafts} draft`);
    if (summary.branch) details.push(cleanLabel(summary.branch));
    const description = `${label}${isActive ? ", current" : ""}. ${details.join(", ") || "status not read yet"}. ${cleanLabel(root.cwd)}`;
    const reason = this.repoForgetReason(space, root);
    const closeHint = reason ?? `Close ${label}${isActive ? " and switch to the next directory" : ""}`;
    const close = reason
      ? div().id(`repository-close-${rootElementId(root)}`).flex_none().w(18).h(18).flex().items_center().justify_center()
        .rounded(3).tooltip(reason).child(div().text_size(12).text_color(palette.dim).child("×"))
      : activate(div().id(`repository-close-${rootElementId(root)}`).flex_none().w(18).h(18).flex().items_center().justify_center()
        .rounded(3).cursor_pointer().tooltip(closeHint)
        .hover(style => style.bg(`${palette.ansi1}22`).text_color(palette.ansi1))
        .on_mouse_down("left", (_event, task) => task.stop_propagation())
        .child(div().text_size(12).text_color(palette.muted).child("×")),
      closeHint, (_event, task) => this.forgetRepo(space, root, task));
    return h_flex().id(`repository-row-${rootElementId(root)}`).h(30).px(6).gap(8).flex_none()
      .items_center().rounded(4).cursor_pointer().role("button").tab_index(-1)
      .accessibility_label(description)
      .when(index === cursor, node => node.bg(palette.selected))
      .hover(style => style.bg(index === cursor ? palette.selected : palette.hover))
      .on_hover((hovered, task) => {
        // Hovering moves the list cursor, so Delete and the footer act on the
        // row under the pointer without switching repositories.
        if (!hovered || this.repoCursor === index) return;
        this.repoCursor = index;
        task.notify();
      })
      .tooltip(this.repoTooltip(root, summary, label))
      .on_click((_event, task) => this.switchRepo(root, task))
      .child(div().w(12).flex_none().text_size(10)
        .text_color(isActive ? palette.accent : palette.dim).child(isActive ? "✓" : ""))
      .when(!!dot, node => node.child(div().w(6).h(6).flex_none().rounded_full().bg(dot)))
      .child(div().flex_1().min_w(0).truncate().text_size(12)
        .text_color(isActive ? palette.foreground : palette.muted).child(label))
      .when(!!root.on, node => node.child(div().flex_none().text_size(9.5).text_color(palette.dim).child(cleanLabel(root.on))))
      .child(div().flex_none().max_w(120).truncate().text_size(10).text_color(palette.dim)
        .child(details.join(" · ")))
      .child(close);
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
    return v_flex().id("panel-repositories").absolute().left(placement.left).top(placement.top).w(placement.width)
      .max_h(320).border_1().border_color(palette.accent).rounded(6).bg(palette.popover).p(4).gap(2)
      .track_focus(this.repoFocus).on_key_down((event, task) => this.repositoriesKey(event, task))
      .on_mouse_down("left", (event, task) => {
        this.trackPress(event);
        task.stop_propagation();
      })
      .on_scroll_wheel((_event, task) => task.stop_propagation())
      .child(h_flex().h(22).px(6).gap(6).items_center()
        .child(div().text_size(10.5).text_color(palette.dim).child("Directories"))
        .child(div().flex_1())
        .when(!!space?.machine, node => node.child(div().text_size(9.5).text_color(palette.dim)
          .child(cleanLabel(space.machine))))
        .child(div().text_size(9.5).text_color(palette.dim).child(`${roots.length}`)))
      .when(roots.length === 0, node => node.child(message("No directories in this space yet.", palette)))
      .when(roots.length > 0, node => node.child(div().relative()
        .child(v_flex().id("repository-list").max_h(Math.min(240, roots.length * rowHeight + 4))
          .overflow_y_scroll().track_scroll(this.repoScroll).children(rows))
        .child(Scrollbar.vertical("repository-list").mode("always").absolute().top(0).right(0).bottom(0).w(10))))
      .child(h_flex().h(28).px(2).gap(4).items_center()
        .child(button("repository-add", "Add directory…", palette,
          (event, task) => this.addDirectory(event, task), false, "Choose a directory for this ticket"))
        .child(div().flex_1())
        .child(div().text_size(10).text_color(palette.dim).child("Right-click a directory to close it"))
      );
  },
};

return { repoSwitcherMethods: repoSwitcherMethods };
}
