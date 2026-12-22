import { folderBrowser, isAbsoluteFolder } from './folder-browser.js';

export default function create(plugBindings) {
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

  const sameDirectoryPath = plugBindings.paths.sameDirectoryPath;

  const PICKER_OPEN_KEY = 'files-git.pickerOpen';

  // The remote folder picker and the per-pane state that keeps it open. These
  // methods drive the panel instance; main.js mixes them into the View.
  const directoryPickerMethods = {
    ...folderBrowser({ ui: plugBindings.ui, widgets: plugBindings.widgets, paths: plugBindings.paths, listDirectory, panelSettings }),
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
      // Suggestions load independently so a known path can be submitted immediately.
      this.loadDirectorySuggestions(cx);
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
            add: !!this.directoryAddMode,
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
      // A restored picker already belongs to this pane. Keep its draft path
      // when followPicker runs immediately after a reconnect.
      this.pickerPaneKey = context.pane ?? null;
      this.directoryTarget = context;
      this.directoryAddMode = saved.add === true;
      this.directoryAnchor = this.directoryAddMode ? 'add' : 'chip';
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
      this.directoryAddMode = false;
      this.directoryError = null;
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

    pinTyped(cx) {
      const path = this.directory.value().trim();
      if (!path || !this.directoryTarget) return;
      const location = this.directoryTarget;
      if (this.directoryUse === 'vault') {
        if (!isAbsoluteFolder(path) || !normalizeVault(path)) {
          this.directoryError = 'Enter an absolute folder path, such as C:/Users or /home';
          cx.notify();
          return;
        }
        cx.spawn(async task => {
          const saved = await setVaultFolder(location.on ?? null, path);
          if (this.directoryTarget !== location) return;
          if (saved) this.closeDirectory(task);
          else {
            this.directoryError = 'That folder cannot be used for Markdown files.';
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
