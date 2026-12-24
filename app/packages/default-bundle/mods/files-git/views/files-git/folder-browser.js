import { isPickerBase, windowsRoot } from '../../generated/bundled-ui.js';

// Shared by the Files & Git dock, detached windows and Plug Settings.
export function folderBrowser(plugBindings) {
  const { ui: UI, listDirectory, panelSettings, paths: { directoryParts, parentDirectory } } = plugBindings;
  const button = plugBindings.widgets.button;
  const field = plugBindings.widgets.field;
  const message = plugBindings.widgets.message;

  return {
    initDirectory() {
      this.directory = UI.fieldState({ placeholder: 'Enter an absolute folder path' });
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
      this.directory.on('change', (_e, task) => this.scheduleDirectory(task));
      this.directory.on('submit', (_e, task) => this.submitDirectory(task));
    },

    setDirectoryValue(value) {
      this.directoryIgnoreChange = true;
      this.directory.set_value(value);
      this.directoryIgnoreChange = false;
    },

    scheduleDirectory(cx) {
      if (!this.directoryTarget || this.directoryIgnoreChange) return;
      this.directoryDrives = false;
      this.directoryIndex = -1;
      this.directoryError = null;
      const generation = (this.directoryGeneration = {});
      this.directoryLoading = true;
      this.directoryLoadError = null;
      this.directoryLimited = false;
      if (isPickerBase(this.directory.value())) return this.loadDirectorySuggestions(cx, generation);
      cx.timer.after(240, (task) => {
        if (this.directoryGeneration !== generation || !this.directoryTarget) return;
        this.loadDirectorySuggestions(task, generation);
      });
      cx.notify();
    },

    loadDirectorySuggestions(cx, generation = (this.directoryGeneration = {})) {
      const location = this.directoryTarget;
      if (!location) return;
      this.directoryIndex = -1;
      // Survive a mod reload/layout remount; only the debounced value is written.
      const value = this.directory.value().trim();
      const base = isPickerBase(value);
      this.directoryDrives = false;
      this.persistDirectory?.();
      const { parent, leaf } = directoryParts(value);
      this.directoryLoadError = null;
      if (!base && (!parent || !isAbsoluteFolder(parent))) {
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
      const cached = !base && this.directoryCache.get(key);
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
          const limit = panelSettings().folderLimit;
          const result = await listDirectory(parent, location.on, { foldersOnly:true, limit, base, cwd:location.cwd });
          if (this.directoryGeneration !== generation || !this.directoryTarget || this.directoryParent !== parent) return;
          if (base) {
            this.directoryDrives = result.drives === true;
            this.directoryParent = result.directory;
          }
          const entries = base ? result.items.map(name => ({ name, dir:true })) : result;
          const limited = entries.length > limit;
          const folders = entries
            .slice(0, limit)
            .filter(entry => entry.dir && entry.name !== '.git')
            .sort((a, b) => a.name.localeCompare(b.name));
          if (this.directoryCache.size > 30) this.directoryCache.clear();
          if (!base) this.directoryCache.set(key, { folders, limited });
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
      this.directoryIndex = -1;
      this.directorySuggestions = matches;
      this.directoryLoadError = null;
      this.directoryScroll.scroll_to_item(0);
      cx.notify();
    },

    directoryKey(event, cx) {
      if (event.key !== 'up' && event.key !== 'down') return;
      const folders = this.directorySuggestions;
      if (!folders || this.directoryLoading || this.directoryLoadError) return;
      const up = windowsRoot(this.directory.value()) || !!parentDirectory(this.directory.value());
      this.directoryIndex = plugBindings.widgets.moveIndex(this.directoryIndex, event.key, folders.length + Number(up));
      if (this.directoryIndex >= 0) this.directoryScroll.scroll_to_item(this.directoryIndex);
      cx.stop_propagation();
      cx.notify();
    },

    submitDirectory(cx) {
      if (this.directoryIndex < 0 || !this.directorySuggestions) {
        if (!isPickerBase(this.directory.value())) this.pinTyped(cx);
        return;
      }
      const up = windowsRoot(this.directory.value()) || !!parentDirectory(this.directory.value());
      if (up && this.directoryIndex === 0) return this.directoryUp(cx);
      this.chooseDirectorySuggestion(this.directorySuggestions[this.directoryIndex - Number(up)], cx);
    },

    renderDirectoryPicker(palette, placement) {
      const folders = this.directorySuggestions;
      const up = windowsRoot(this.directory.value()) || !!parentDirectory(this.directory.value());
      const count = (folders?.length ?? 0) + Number(up);
      const vault = this.directoryUse === 'vault';
      const label = vault ? 'Use' : this.directoryAddMode ? 'Add' : 'Pin';
      const machine = this.directoryTarget?.on ?? 'This computer';
      const h = UI.h;
      return h('div', {
        'data-files-id': 'remote-directory-picker', role: 'dialog', 'aria-label': 'Choose folder on ' + machine,
        onMouseDown: e => e.stopPropagation(), onWheel: e => e.stopPropagation(),
        style: plugBindings.widgets.pickerStyle(palette, placement ?? { position: 'relative' }),
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
          h('span', { title: machine, style: { flex: 1, minWidth: 0, paddingInline: 6, color: palette.muted,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, this.directoryDrives ? machine + ' · Drives' : machine),
          !isPickerBase(this.directory.value()) && button('pin-directory', label, palette, (_e, task) => this.pinTyped(task), false,
            vault ? 'Use this folder for Markdown files' : this.directoryAddMode ? 'Add directory' : 'Pin this folder'),
          button('remote-directory-cancel', 'Cancel', palette, (_e, task) => this.closeDirectory(task))),
        h('div', { onKeyDown: UI.bind((event, task) => this.directoryKey(event, task)) },
          field('remote-directory', this.directory, palette, { 'aria-label': 'Folder on ' + machine })),
        this.directoryError && message(this.directoryError, palette),
        this.directoryLoading ? message('Looking up folders\u2026', palette)
          : this.directoryLoadError ? h('div', null,
            up && button('remote-directory-up', windowsRoot(this.directory.value()) ? 'Drives' : 'Parent folder',
              palette, (_e, task) => this.directoryUp(task)), message(this.directoryLoadError, palette))
          : folders && h('div', { style: { minHeight: 0, display: 'flex', flexDirection: 'column' } },
            count > 0 && h(UI.VirtualList, {
              'data-files-id': 'remote-folder-list', ref: UI.attach(this.directoryScroll), count, height: 25,
              style: { minHeight: 25, height: count * 25, maxHeight: 240, flexShrink: 1 },
              rowKey: i => up && !i ? '..' : folders[i - Number(up)].path,
              build: ({ start, end }) => Array.from({ length: end - start }, (_, offset) => {
                const i = start + offset;
                const entry = folders[i - Number(up)];
                const name = entry ? entry.name : windowsRoot(this.directory.value()) ? 'Drives' : 'Parent folder';
                return plugBindings.widgets.activate(h('div', {
                  'data-files-id': entry ? 'remote-folder-' + entry.path : 'remote-directory-up',
                  title: entry?.path ?? name,
                  style: { display: 'flex', paddingInline: 8, gap: 6, alignItems: 'center', borderRadius: 4,
                    cursor: 'pointer', background: this.directoryIndex === i ? palette.selected : 'transparent',
                    '--fg-hover-background': palette.hover },
                }, h('div', { style: { flex: 'none', width: 13, height: 13, color: palette.muted } },
                  entry ? UI.icon('mods/files/folder.svg') : '\u2191'),
                h('span', { style: { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, name)),
                name, (_e, task) => entry ? this.chooseDirectorySuggestion(entry, task) : this.directoryUp(task));
              }),
            }),
            !folders.length && message('No matching folders', palette),
            this.directoryLimited && message('Showing the first ' + panelSettings().folderLimit.toLocaleString() + ' folders', palette)));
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
      const drives = windowsRoot(this.directory.value());
      const up = drives ? '' : parentDirectory(this.directory.value());
      if (up == null) return;
      this.setDirectoryValue(up);
      this.directoryParent = null;
      this.loadDirectorySuggestions(cx);
      cx.timer.after(0, () => {
        if (this.directoryTarget) this.directory.focus();
      });
    },
  };
}

export function isAbsoluteFolder(value) {
  return /^(?:[a-z]:[\\/]|\/|\\\\)/i.test(value.trim());
}
