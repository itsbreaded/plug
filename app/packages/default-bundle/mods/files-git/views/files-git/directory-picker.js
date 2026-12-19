export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const { localStorage } = plugBindings;

  const checking = plugBindings.actions.checking;
  const layout = plugBindings.actions.layout;
  const pickFolder = plugBindings.actions.pickFolder;

  const findLayoutNode = plugBindings.context.findLayoutNode;
  const PANEL = plugBindings.context.PANEL;

  const listDirectory = plugBindings.explorer.listDirectory;

  const normalizeVault = plugBindings.panelSettings.normalizeVault;
  const panelSettings = plugBindings.panelSettings.panelSettings;
  const setVaultFolder = plugBindings.panelSettings.setVaultFolder;

  const directoryParts = plugBindings.paths.directoryParts;
  const parentDirectory = plugBindings.paths.parentDirectory;
  const sameDirectoryPath = plugBindings.paths.sameDirectoryPath;

  const button = plugBindings.widgets.button;
  const field = plugBindings.widgets.field;
  const message = plugBindings.widgets.message;

  const PICKER_OPEN_KEY = 'files-git.pickerOpen';

  // The remote folder picker and the per-pane state that keeps it open. These
  // methods drive the panel instance; main.js mixes them into the View.
  const directoryPickerMethods = {
    chooseDirectory(cx, event) {
      const context = this.workspace.current;
      if (!context?.tab) return;
      const prompt = this.directoryPrompt ?? 'Choose folder for Explorer and Source Control';
      this.directoryPrompt = null;
      const addDirectory = this.directoryAddMode === true;
      this.directoryAddMode = false;
      this.directoryUse = 'folder';
      // The path chip opens a chip-width picker; Add directory opens a wide card.
      this.directoryAnchor = addDirectory ? 'add' : 'chip';
      const view = this.view;
      if (this.directoryError) cx.notify();
      this.directoryError = null;
      if (context.on) {
        if (this.togglePopup('directory', event, cx, (task) => this.closeDirectory(task))) {
          // The typed/picked folder goes through pinTyped; keep Add mode.
          this.directoryAddMode = addDirectory;
          this.directoryCache.clear();
          this.retargetDirectory(context, cx);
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
        kind: 'directory',
        anchor: this.popup?.kind === 'directory' ? this.popup.anchor : null,
        close: (task) => this.closeDirectory(task),
      };
      this.directoryParent = null;
      this.directoryFolders = [];
      this.directoryLimited = false;
      this.directoryGeneration = null;
      const cwd = start || context.cwd || '';
      this.setDirectoryValue(cwd && !cwd.endsWith('/') ? `${cwd}/` : cwd);
      // Add is for a path the person already has: do not spend a slow remote
      // listing before the button can run. Suggestions start when the field
      // changes; the chip and vault pickers keep their browse-on-open behavior.
      if (this.directoryAnchor === 'add') {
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
        localStorage.setItem(
          'files-git.directoryPicker',
          JSON.stringify({
            tab: target.tab,
            pane: target.pane ?? null,
            on: target.on ?? null,
            use: this.directoryUse,
            value: this.directory.value().slice(0, 4096),
            updated: Date.now(),
          }),
        );
      } catch {}
    },

    restoreDirectory(context, cx) {
      if (checking()) return;
      let saved;
      try {
        saved = JSON.parse(localStorage.getItem('files-git.directoryPicker') ?? 'null');
      } catch {
        return;
      }
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      if (
        saved.tab !== context.tab ||
        (saved.on ?? null) !== (context.on ?? null) ||
        (saved.pane ?? null) !== (context.pane ?? null)
      )
        return;
      if (!Number.isFinite(saved.updated) || Date.now() - saved.updated > 10 * 60 * 1000) {
        try {
          localStorage.removeItem('files-git.directoryPicker');
        } catch {}
        return;
      }
      this.directoryTarget = context;
      this.directoryAnchor = 'chip';
      this.directoryUse = saved.use === 'vault' ? 'vault' : 'folder';
      this.popup = { kind: 'directory', anchor: null, close: (task) => this.closeDirectory(task) };
      this.rememberPickerOpen(context.pane, true);
      this.setDirectoryValue(String(saved.value ?? '').slice(0, 4096));
      this.loadDirectorySuggestions(cx);
      cx.timer.after(0, () => {
        if (this.directoryTarget) this.directory.focus();
      });
    },

    closeDirectory(cx, notify = true, forgetOpen = true) {
      this.directoryAnchor = 'chip';
      if (forgetOpen && this.directoryTarget) {
        this.rememberPickerOpen(this.directoryTarget.pane ?? null, false);
      }
      try {
        localStorage.removeItem('files-git.directoryPicker');
      } catch {}
      if (this.popup?.kind === 'directory') this.popup = null;
      this.directoryTarget = null;
      this.directoryUse = 'folder';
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
      if (this.directoryAnchor === 'add') return;
      const generation = (this.directoryGeneration = {});
      this.directoryLoading = true;
      this.directoryLoadError = null;
      this.directoryLimited = false;
      cx.timer.after(240, (task) => {
        if (this.directoryGeneration !== generation || !this.directoryTarget) return;
        this.loadDirectorySuggestions(task, generation);
      });
      cx.notify();
    },

    loadDirectorySuggestions(cx, generation = (this.directoryGeneration = {})) {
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
        this.directoryLoadError = 'Type an absolute folder path, such as C:/Users or /home';
        cx.notify();
        return;
      }
      const key = `${location.on ?? 'local'}|${parent}`;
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
      cx.spawn(async (task) => {
        try {
          let cached = this.directoryCache.get(key),
            folders,
            limited;
          if (cached) {
            folders = cached.folders;
            limited = cached.limited;
          } else {
            const limit = panelSettings().folderLimit;
            const entries = await listDirectory(parent, location.on, { foldersOnly: true, limit });
            if (
              this.directoryGeneration !== generation ||
              !this.directoryTarget ||
              this.directoryParent !== parent
            )
              return;
            limited = entries.length > limit;
            folders = entries
              .slice(0, limit)
              .filter((entry) => entry.dir && entry.name !== '.git')
              .sort((a, b) => a.name.localeCompare(b.name));
            if (this.directoryCache.size > 30) this.directoryCache.clear();
            this.directoryCache.set(key, { folders, limited });
          }
          if (this.directoryGeneration !== generation || !this.directoryTarget || this.directoryParent !== parent)
            return;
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
        .filter((entry) => entry.name.toLowerCase().includes(needle))
        .map((entry) => ({ name: entry.name, path: `${this.directoryParent}${entry.name}/` }));
      this.directorySuggestions = matches;
      this.directoryLoadError = null;
      this.directoryScroll.scroll_to_item(0);
      cx.notify();
    },

    renderDirectoryPicker(palette, directoryRows, directoryHeight, placement) {
      return UI.when(
        UI.h(
          'div',
          {
            'data-files-id': 'remote-directory-picker',
            onMouseDown: UI.bind((_e, cx) => cx.stop_propagation(), 'left'),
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
          UI.h(
            'div',
            { style: { display: 'flex', gap: 4, alignItems: 'center' } },
            UI.h(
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
              this.directoryTarget?.on ?? 'This computer',
            ),
            field('remote-directory', this.directory, palette),
            this.directoryUse === 'vault'
              ? button(
                  'pin-directory',
                  'Use',
                  palette,
                  (_e, task) => this.pinTyped(task),
                  false,
                  'Use this folder for Markdown cards',
                )
              : this.directoryAddMode
                ? button(
                    'pin-directory',
                    'Add directory',
                    palette,
                    (_e, task) => this.pinTyped(task),
                    false,
                    'Add this directory to the ticket',
                  )
                : button(
                    'pin-directory',
                    'Pin',
                    palette,
                    (_e, task) => this.pinTyped(task),
                    false,
                    'Pin this folder',
                  ),
            button('remote-directory-cancel', 'Cancel', palette, (_e, task) => this.closeDirectory(task)),
          ),
          !!this.directoryError ? message(this.directoryError, palette) : null,
          this.directoryLoading ? message('Looking up folders…', palette) : null,
          !this.directoryLoading && !!this.directoryLoadError ? message(this.directoryLoadError, palette) : null,
        ),
        !this.directoryLoading && !this.directoryLoadError && !!this.directorySuggestions,
        (list) =>
          UI.decorate(
            list,
            {},
            UI.h(
              'div',
              { style: { position: 'relative', height: directoryHeight, flex: 'none' } },
              UI.h(
                'div',
                {
                  'data-files-id': 'remote-folder-list',
                  ref: UI.attach(this.directoryScroll),
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    width: '100%',
                    height: '100%',
                    minWidth: 0,
                    overflowY: 'auto',
                  },
                },
                directoryRows.map((row) => this.directoryRow(row, palette)),
              ),
            ),
          ),
      );
    },

    directoryRow(row, palette) {
      if (row.kind === 'parent')
        return UI.h(
          'div',
          {
            title: row.text,
            style: {
              height: 24,
              paddingInline: 8,
              fontSize: 10.5,
              color: palette.dim,
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
              overflow: 'hidden',
            },
          },
          row.text,
        );
      if (row.kind === 'up')
        return UI.h(
          'div',
          {
            'data-files-id': 'remote-directory-up',
            onClick: UI.bind((_e, task) => this.directoryUp(task)),
            style: {
              display: 'flex',
              height: 24,
              paddingInline: 8,
              gap: 6,
              alignItems: 'center',
              borderRadius: 4,
              cursor: 'pointer',
              '--fg-hover-background': palette.hover,
            },
          },
          UI.h('div', { style: { color: palette.muted } }, '↑'),
          UI.h('div', { style: { color: palette.muted } }, 'Parent folder'),
        );
      if (row.kind === 'folder')
        return UI.h(
          'div',
          {
            'data-files-id': `remote-folder-${row.entry.path}`,
            onClick: UI.bind((_e, task) => this.chooseDirectorySuggestion(row.entry, task)),
            style: {
              display: 'flex',
              height: 24,
              paddingInline: 8,
              gap: 6,
              alignItems: 'center',
              borderRadius: 4,
              cursor: 'pointer',
              '--fg-hover-background': palette.hover,
            },
          },
          UI.h(
            'div',
            { style: { flex: 'none', width: 13, height: 13, color: palette.muted } },
            UI.icon('mods/files/folder.svg'),
          ),
          UI.h(
            'div',
            { style: { minWidth: 0, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' } },
            row.entry.name,
          ),
        );
      if (row.kind === 'limit')
        return UI.h(
          'div',
          { style: { height: 24, paddingInline: 8, fontSize: 10.5, color: palette.dim } },
          `Showing the first ${panelSettings().folderLimit.toLocaleString()} folders`,
        );
      return UI.h('div', { style: { height: 24, paddingInline: 8, color: palette.dim } }, 'No matching folders');
    },

    chooseDirectorySuggestion(entry, cx) {
      if (!entry) return;
      this.setDirectoryValue(entry.path);
      this.directoryParent = null;
      this.directoryGeneration = null;
      this.loadDirectorySuggestions(cx);
      cx.timer.after(0, () => {
        if (this.directoryTarget) this.directory.focus();
      });
    },

    directoryUp(cx) {
      const up = parentDirectory(this.directory.value());
      if (!up) return;
      this.setDirectoryValue(up);
      this.directoryParent = null;
      this.directoryGeneration = null;
      this.loadDirectorySuggestions(cx);
      cx.timer.after(0, () => {
        if (this.directoryTarget) this.directory.focus();
      });
    },

    pinTyped(cx) {
      const path = this.directory.value().trim();
      if (!path || !this.directoryTarget) return;
      const location = this.directoryTarget;
      if (this.directoryUse === 'vault') {
        if (!normalizeVault(path)) {
          this.directoryError = 'Enter an absolute folder path, such as C:/Users or /home';
          cx.notify();
          return;
        }
        cx.spawn(async task => {
          const saved = await setVaultFolder(location.on ?? null, path);
          if (this.directoryTarget !== location) return;
          if (saved) this.closeDirectory(task);
          else {
            this.directoryError = 'That folder cannot be used for Markdown cards.';
            task.notify();
          }
        });
        return;
      }
      if (this.directoryAddMode) {
        // Add directory: the typed/picked folder is kept as chosen, plain or Git.
        this.directoryAddMode = false;
        this.directoryError = null;
        if (!this.repos.addRoot(this.repoSpaceRef(location), { on: location.on ?? null, cwd: path })) {
          this.directoryAddMode = true;
          this.directoryError = 'Enter an absolute folder path, such as C:/Users or /home';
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
        const sameDirectory =
          this.directoryTarget &&
          (this.directoryTarget.on ?? null) === (context.on ?? null) &&
          sameDirectoryPath(this.directory.value(), context.cwd);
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
