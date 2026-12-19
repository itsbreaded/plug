export default function create(plugBindings) {
const { localStorage } = plugBindings;
const div = plugBindings.kit.div;
const svg = plugBindings.kit.svg;

const h_flex = plugBindings.base.h_flex;
const Scrollbar = plugBindings.base.Scrollbar;
const v_flex = plugBindings.base.v_flex;

const checking = plugBindings.actions.checking;
const layout = plugBindings.actions.layout;
const notify = plugBindings.actions.notify;
const pickFolder = plugBindings.actions.pickFolder;

const findLayoutNode = plugBindings.module7.findLayoutNode;
const PANEL = plugBindings.module7.PANEL;

const listDirectory = plugBindings.module11.listDirectory;

const normalizeVault = plugBindings.module2.normalizeVault;
const panelSettings = plugBindings.module2.panelSettings;
const setVaultFolder = plugBindings.module2.setVaultFolder;

const directoryParts = plugBindings.module1.directoryParts;
const parentDirectory = plugBindings.module1.parentDirectory;
const sameDirectoryPath = plugBindings.module1.sameDirectoryPath;

const button = plugBindings.module3.button;
const field = plugBindings.module3.field;
const message = plugBindings.module3.message;


const PICKER_OPEN_KEY = "multiagent-git.pickerOpen";

// The remote folder picker and the per-pane state that keeps it open. These
// methods drive the panel instance; main.js mixes them into the View.
const directoryPickerMethods = {
  chooseDirectory(cx, event) {
    const context = this.workspace.current;
    if (!context?.tab) return;
    const prompt = this.directoryPrompt ?? "Choose folder for Explorer and Source Control";
    this.directoryPrompt = null;
    const addDirectory = this.directoryAddMode === true;
    this.directoryAddMode = false;
    this.directoryUse = "folder";
    // The path chip opens a chip-width picker; Add directory opens a wide card.
    this.directoryAnchor = addDirectory ? "add" : "chip";
    const view = this.view;
    if (this.directoryError) cx.notify();
    this.directoryError = null;
    if (context.on) {
      if (this.togglePopup("directory", event, cx, task => this.closeDirectory(task))) {
        // The typed/picked folder goes through pinTyped; keep Add mode.
        this.directoryAddMode = addDirectory;
        this.directoryCache.clear();
        this.retargetDirectory(context, cx);
        this.rememberPickerOpen(context.pane, true);
        cx.timer.after(0, () => { if (this.directoryTarget) this.directory.focus(); });
        cx.notify();
      }
      return;
    }
    cx.spawn(async task => {
      try {
        const path = await pickFolder({ prompt });
        if (this.view !== view || !path) return;
        // Add directory: any existing directory is a valid ticket root. No Git
        // repository or worktree is required.
        if (addDirectory) this.repos.addRoot(this.repoSpaceRef(context), { on: context.on ?? null, cwd: path });
        const error = this.workspace.pin(path, view.scope, task);
        if (error) {
          this.directoryError = error;
          task.notify();
        }
      } catch (error) {
        if (this.view === view) {
          this.directoryError = String(error);
          task.notify();
        }
      }
    });
  },

  // Point the open picker at `context` and start from that pane's directory
  // (or from `start`, which the vault uses for the machine's current folder).
  retargetDirectory(context, cx, start = null) {
    this.directoryTarget = context;
    // The remote picker follows the same popup rules as the rest of the panel.
    this.popup = {
      kind: "directory",
      anchor: this.popup?.kind === "directory" ? this.popup.anchor : null,
      close: task => this.closeDirectory(task),
    };
    this.directoryParent = null;
    this.directoryFolders = [];
    this.directoryLimited = false;
    this.directoryGeneration = null;
    const cwd = start || context.cwd || "";
    this.setDirectoryValue(cwd && !cwd.endsWith("/") ? `${cwd}/` : cwd);
    // Add is for a path the person already has: do not spend a slow remote
    // listing before the button can run. Suggestions start when the field
    // changes; the chip and vault pickers keep their browse-on-open behavior.
    if (this.directoryAnchor === "add") {
      this.directoryParent = directoryParts(this.directory.value().trim()).parent || null;
      this.directoryLoading = false;
      this.directoryFolders = [];
      this.directorySuggestions = null;
      this.directoryLoadError = null;
      this.directoryLimited = false;
    } else {
      this.loadDirectorySuggestions(cx);
    }
  },

  setDirectoryValue(value) {
    this.directoryIgnoreChange = true;
    this.directory.set_value(value);
    this.directoryIgnoreChange = false;
  },

  persistDirectory() {
    const target = this.directoryTarget;
    if (!target) return;
    try {
      localStorage.setItem("multiagent-git.directoryPicker", JSON.stringify({
        tab: target.tab, pane: target.pane ?? null, on: target.on ?? null, use: this.directoryUse,
        value: this.directory.value().slice(0, 4096), updated: Date.now(),
      }));
    } catch {}
  },

  restoreDirectory(context, cx) {
    if (checking()) return;
    let saved;
    try { saved = JSON.parse(localStorage.getItem("multiagent-git.directoryPicker") ?? "null"); } catch { return; }
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    if (saved.tab !== context.tab || (saved.on ?? null) !== (context.on ?? null)
      || (saved.pane ?? null) !== (context.pane ?? null)) return;
    if (!Number.isFinite(saved.updated) || Date.now() - saved.updated > 10 * 60 * 1000) {
      try { localStorage.removeItem("multiagent-git.directoryPicker"); } catch {}
      return;
    }
    this.directoryTarget = context;
    this.directoryAnchor = "chip";
    this.directoryUse = saved.use === "vault" ? "vault" : "folder";
    this.popup = { kind: "directory", anchor: null, close: task => this.closeDirectory(task) };
    this.rememberPickerOpen(context.pane, true);
    this.setDirectoryValue(String(saved.value ?? "").slice(0, 4096));
    this.loadDirectorySuggestions(cx);
    cx.timer.after(0, () => { if (this.directoryTarget) this.directory.focus(); });
  },

  closeDirectory(cx, notify = true, forgetOpen = true) {
    this.directoryAnchor = "chip";
    if (forgetOpen && this.directoryTarget) {
      this.rememberPickerOpen(this.directoryTarget.pane ?? null, false);
    }
    try { localStorage.removeItem("multiagent-git.directoryPicker"); } catch {}
    if (this.popup?.kind === "directory") this.popup = null;
    this.directoryTarget = null;
    this.directoryUse = "folder";
    this.directorySuggestions = null;
    this.directoryFolders = [];
    this.directoryParent = null;
    this.directoryLoading = false;
    this.directoryLoadError = null;
    this.directoryLimited = false;
    this.directoryGeneration = null;
    if (notify) cx.notify();
  },

  scheduleDirectory(cx) {
    if (!this.directoryTarget || this.directoryIgnoreChange) return;
    // Add validates a known path and must never wait on a remote listing;
    // browsing lives in the path chip's picker.
    if (this.directoryAnchor === "add") return;
    const generation = this.directoryGeneration = {};
    this.directoryLoading = true;
    this.directoryLoadError = null;
    this.directoryLimited = false;
    cx.timer.after(240, task => {
      if (this.directoryGeneration !== generation || !this.directoryTarget) return;
      this.loadDirectorySuggestions(task, generation);
    });
    cx.notify();
  },

  loadDirectorySuggestions(cx, generation = this.directoryGeneration = {}) {
    const location = this.directoryTarget;
    if (!location) return;
    // Survive a mod reload/layout remount; only the debounced value is written.
    this.persistDirectory();
    const { parent, leaf } = directoryParts(this.directory.value().trim());
    this.directoryLoadError = null;
    if (!parent) {
      this.directoryLoading = false;
      this.directorySuggestions = null;
      this.directoryFolders = [];
      this.directoryParent = null;
      this.directoryLimited = false;
      this.directoryLoadError = "Type an absolute folder path, such as C:/Users or /home";
      cx.notify();
      return;
    }
    const key = `${location.on ?? "local"}|${parent}`;
    const cached = this.directoryCache.get(key);
    if (cached) {
      // The picker clears this cache when it opens; within one open picker a
      // directory already listed is reused instead of hitting the machine.
      this.directoryParent = parent;
      this.directoryLoading = false;
      this.directoryFolders = cached.folders;
      this.directoryLimited = cached.limited;
      this.filterDirectory(leaf, cx);
      return;
    }
    this.directoryParent = parent;
    this.directoryFolders = [];
    this.directorySuggestions = null;
    this.directoryLimited = false;
    this.directoryLoading = true;
    cx.notify();
    cx.spawn(async task => {
      try {
        let cached = this.directoryCache.get(key), folders, limited;
        if (cached) {
          folders = cached.folders;
          limited = cached.limited;
        } else {
          const limit = panelSettings().folderLimit;
          const entries = await listDirectory(parent, location.on, { foldersOnly: true, limit });
          if (this.directoryGeneration !== generation || !this.directoryTarget || this.directoryParent !== parent) return;
          limited = entries.length > limit;
          folders = entries.slice(0, limit).filter(entry => entry.dir && entry.name !== ".git")
            .sort((a, b) => a.name.localeCompare(b.name));
          if (this.directoryCache.size > 30) this.directoryCache.clear();
          this.directoryCache.set(key, { folders, limited });
        }
        if (this.directoryGeneration !== generation || !this.directoryTarget || this.directoryParent !== parent) return;
        this.directoryFolders = folders;
        this.directoryLimited = limited;
        this.directoryLoading = false;
        this.filterDirectory(leaf, task);
      } catch (error) {
        if (this.directoryGeneration === generation && this.directoryTarget) {
          this.directoryLoading = false;
          this.directorySuggestions = [];
          this.directoryLoadError = String(error);
          task.notify();
        }
      }
    });
  },

  filterDirectory(leaf, cx) {
    const needle = leaf.toLowerCase();
    const matches = this.directoryFolders
      .filter(entry => entry.name.toLowerCase().includes(needle))
      .map(entry => ({ name: entry.name, path: `${this.directoryParent}${entry.name}/` }));
    this.directorySuggestions = matches;
    this.directoryLoadError = null;
    this.directoryScroll.scroll_to_item(0);
    cx.notify();
  },

  renderDirectoryPicker(palette, directoryRows, directoryHeight, placement) {
    return v_flex().id("remote-directory-picker").absolute().left(placement.left).top(placement.top).w(placement.width)
      .border_1().border_color(palette.accent).rounded(6).bg(palette.popover).p(8).gap(6)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(h_flex().gap(4).items_center()
        .child(div().flex_none().h(18).px(5).flex().items_center().rounded(4)
          .bg(palette.raised).text_size(10).text_color(palette.muted)
          .child(this.directoryTarget?.on ?? "This computer"))
        .child(field("remote-directory", this.directory, palette))
        .child(this.directoryUse === "vault"
          ? button("pin-directory", "Use", palette, (_e, task) => this.pinTyped(task), false, "Use this folder for Obsidian cards")
          : this.directoryAddMode
              ? button("pin-directory", "Add directory", palette, (_e, task) => this.pinTyped(task), false, "Add this directory to the ticket")
              : button("pin-directory", "Pin", palette, (_e, task) => this.pinTyped(task), false, "Pin this folder"))
        .child(button("remote-directory-cancel", "Cancel", palette, (_e, task) => this.closeDirectory(task))))
      .when(!!this.directoryError, list => list.child(message(this.directoryError, palette)))
      .when(this.directoryLoading, list => list.child(message("Looking up folders…", palette)))
      .when(!this.directoryLoading && !!this.directoryLoadError, list => list.child(message(this.directoryLoadError, palette)))
      .when(!this.directoryLoading && !this.directoryLoadError && !!this.directorySuggestions, list => list.child(
        div().relative().h(directoryHeight).flex_none()
          .child(v_flex().id("remote-folder-list").size_full().min_w(0).overflow_y_scroll().track_scroll(this.directoryScroll)
            .children(directoryRows.map(row => this.directoryRow(row, palette))))
          .child(Scrollbar.vertical("remote-folder-list").mode("always").absolute().inset_0())));
  },

  directoryRow(row, palette) {
    if (row.kind === "parent") return div().h(24).px(8).text_size(10.5).text_color(palette.dim)
      .truncate().tooltip(row.text).child(row.text);
    if (row.kind === "up") return h_flex().id("remote-directory-up").h(24).px(8).gap(6).items_center().rounded(4)
      .cursor_pointer().hover(style => style.bg(palette.hover))
      .on_click((_e, task) => this.directoryUp(task))
      .child(div().text_color(palette.muted).child("↑"))
      .child(div().text_color(palette.muted).child("Parent folder"));
    if (row.kind === "folder") return h_flex().id(`remote-folder-${row.entry.path}`).h(24).px(8).gap(6)
      .items_center().rounded(4).cursor_pointer().hover(style => style.bg(palette.hover))
      .on_click((_e, task) => this.chooseDirectorySuggestion(row.entry, task))
      .child(svg("mods/files/folder.svg").size(13).text_color(palette.muted))
      .child(div().min_w(0).truncate().child(row.entry.name));
    if (row.kind === "limit") return div().h(24).px(8).text_size(10.5).text_color(palette.dim)
      .child(`Showing the first ${panelSettings().folderLimit.toLocaleString()} folders`);
    return div().h(24).px(8).text_color(palette.dim).child("No matching folders");
  },

  chooseDirectorySuggestion(entry, cx) {
    if (!entry) return;
    this.setDirectoryValue(entry.path);
    this.directoryParent = null;
    this.directoryGeneration = null;
    this.loadDirectorySuggestions(cx);
    cx.timer.after(0, () => { if (this.directoryTarget) this.directory.focus(); });
  },

  directoryUp(cx) {
    const up = parentDirectory(this.directory.value());
    if (!up) return;
    this.setDirectoryValue(up);
    this.directoryParent = null;
    this.directoryGeneration = null;
    this.loadDirectorySuggestions(cx);
    cx.timer.after(0, () => { if (this.directoryTarget) this.directory.focus(); });
  },

  pinTyped(cx) {
    const path = this.directory.value().trim();
    if (!path || !this.directoryTarget) return;
    const location = this.directoryTarget;
    if (this.directoryUse === "vault") {
      if (!normalizeVault(path)) {
        this.directoryError = "Enter an absolute folder path, such as C:/Users or /home";
        cx.notify();
        return;
      }
      if (!setVaultFolder(location.on ?? null, path)) {
        this.directoryError = "That folder cannot be used for Obsidian cards.";
        cx.notify();
        return;
      }
      this.obsidian.vaultChanged(cx);
      this.closeDirectory(cx);
      return;
    }
    if (this.directoryAddMode) {
      // Add directory: the typed/picked folder is kept as chosen, plain or Git.
      this.directoryAddMode = false;
      this.directoryError = null;
      if (!this.repos.addRoot(this.repoSpaceRef(location), { on: location.on ?? null, cwd: path })) {
        this.directoryAddMode = true;
        this.directoryError = "Enter an absolute folder path, such as C:/Users or /home";
        cx.notify();
        return;
      }
      const error = this.workspace.pin(path, location, cx);
      if (error) {
        this.directoryAddMode = true;
        this.directoryError = error;
        cx.notify();
        return;
      }
      this.closeDirectory(cx);
      return;
    }
    const error = this.workspace.pin(path, location, cx);
    if (error) {
      this.directoryError = error;
      cx.notify();
      return;
    }
    this.closeDirectory(cx);
  },

  rememberPickerOpen(pane, open) {
    if (!pane) return;
    if (open) this.pickerOpenPanes.set(pane, true);
    else this.pickerOpenPanes.delete(pane);
    this.savePaneFlags(PICKER_OPEN_KEY, this.pickerOpenPanes);
  },

  // The first visit keeps whatever a mod reload restored; later switches show
  // this pane's own picker state.
  followPicker(context, cx) {
    const pane = context?.pane ?? null;
    if (pane === this.pickerPaneKey) return;
    const first = this.pickerPaneKey === null && !this.directoryTarget;
    this.pickerPaneKey = pane;
    if (first || findLayoutNode(layout(), PANEL)?.hidden) return;
    if (pane && this.pickerOpenPanes.has(pane)) {
      const sameDirectory = this.directoryTarget
        && (this.directoryTarget.on ?? null) === (context.on ?? null)
        && sameDirectoryPath(this.directory.value(), context.cwd);
      if (sameDirectory) {
        // Same machine and folder: keep the loaded list, just move the target.
        this.directoryTarget = context;
        this.persistDirectory();
      } else {
        this.retargetDirectory(context, cx);
      }
    } else if (this.directoryTarget) {
      this.closeDirectory(cx, true, false);
    }
  },
};

return { PICKER_OPEN_KEY: PICKER_OPEN_KEY, directoryPickerMethods: directoryPickerMethods };
}
