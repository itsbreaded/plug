export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const shared = plugBindings.actions.shared;
  const setShared = plugBindings.actions.setShared;

  const leafName = plugBindings.paths.leafName;
  const samePath = plugBindings.paths.samePath;

  const activate = plugBindings.widgets.activate;
  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const field = plugBindings.widgets.field;
  const iconButton = plugBindings.widgets.iconButton;
  const message = plugBindings.widgets.message;

  // Per-machine bookmark list for the Explorer/Source Control folder picker.
  // key: "" for this computer, else the machine name. value: [{ id, name, path }]
  const KEY = 'files-git.bookmarks';
  const MAX_PER_MACHINE = 200;
  const NAME_LIMIT = 120;
  const PATH_LIMIT = 4096;

  // Two paths naming the same folder on `machine`. Windows and UNC paths, and
  // paths on an unknown machine, compare without case.
  function sameBookmarkPath(a, b, machine) {
    return samePath(a, b, machine ? undefined : true);
  }

  function loadBookmarks() {
    let raw;
    try {
      raw = shared(KEY);
    } catch {
      raw = null;
    }
    const book = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return book;
    for (const [machine, list] of Object.entries(raw)) {
      if (!Array.isArray(list)) continue;
      const entries = [];
      for (const entry of list) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const id = typeof entry.id === 'string' ? entry.id : '';
        const name = typeof entry.name === 'string' ? entry.name.trim() : '';
        const path = typeof entry.path === 'string' ? entry.path.trim() : '';
        if (!id || !name || !path) continue;
        entries.push({ id: id.slice(0, 64), name: name.slice(0, NAME_LIMIT), path: path.slice(0, PATH_LIMIT) });
        if (entries.length >= MAX_PER_MACHINE) break;
      }
      if (entries.length) book[machine] = entries;
    }
    return book;
  }

  function saveBookmarks(book) {
    setShared(KEY, book);
  }

  function newId() {
    return `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  class Bookmarks {
    open = false; // the bookmark dropdown
    dialog = null; // { machine, id } while the name/path dialog is open
    error = null;
    name = UI.fieldState({ placeholder: 'Bookmark name' });
    path = UI.fieldState({ placeholder: 'Folder path on this machine' });

    constructor(cx, returnFocus, onClosed) {
      this.focus = cx.focus_handle();
      this.returnFocus = returnFocus;
      this.onClosed = onClosed;
      this.name.on('change', (_e, task) => {
        this.error = null;
        task.notify();
      });
      this.path.on('change', (_e, task) => {
        this.error = null;
        task.notify();
      });
      this.name.on('submit', (_e, task) => {
        this.path.focus();
        task.notify();
      });
      this.path.on('submit', (_e, task) => this.save(task));
    }

    entry(machine, path) {
      const list = loadBookmarks()[machine] ?? [];
      return list.find((item) => sameBookmarkPath(item.path, path, machine)) ?? null;
    }

    openMenu(cx) {
      this.open = true;
      this.dialog = null;
      this.error = null;
      cx.notify();
    }

    closeMenu(cx) {
      this.open = false;
      this.onClosed?.();
      cx.notify();
    }

    // The star: bookmark the folder being shown, or edit its bookmark.
    openAdd(cx, machine, path) {
      const existing = this.entry(machine, path);
      this.open = false;
      this.dialog = { machine, id: existing?.id ?? null };
      this.error = null;
      this.name.set_value(existing?.name ?? leafName(path));
      this.path.set_value(path);
      this.name.focus();
      cx.notify();
    }

    edit(cx, machine, entry) {
      this.open = false;
      this.dialog = { machine, id: entry.id };
      this.error = null;
      this.name.set_value(entry.name);
      this.path.set_value(entry.path);
      this.name.focus();
      cx.notify();
    }

    closeDialog(cx) {
      this.dialog = null;
      this.error = null;
      this.name.blur();
      this.path.blur();
      this.onClosed?.();
      this.returnFocus();
      cx.notify();
    }

    save(cx) {
      const dialog = this.dialog;
      if (!dialog) return;
      const path = this.path.value().trim().slice(0, PATH_LIMIT);
      const name = (this.name.value().trim() || leafName(path)).slice(0, NAME_LIMIT);
      if (!path) {
        this.error = 'Enter a folder path.';
        cx.notify();
        return;
      }
      const book = loadBookmarks();
      const list = book[dialog.machine] ?? [];
      const entry = { id: dialog.id ?? newId(), name, path };
      const index = dialog.id ? list.findIndex((item) => item.id === dialog.id) : -1;
      if (index >= 0) list[index] = entry;
      else list.push(entry);
      book[dialog.machine] = list.slice(0, MAX_PER_MACHINE);
      saveBookmarks(book);
      this.dialog = null;
      this.error = null;
      this.onClosed?.();
      this.name.blur();
      this.path.blur();
      this.returnFocus();
      cx.notify();
    }

    remove(cx, machine, id) {
      const book = loadBookmarks();
      const list = (book[machine] ?? []).filter((item) => item.id !== id);
      if (list.length) book[machine] = list;
      else delete book[machine];
      saveBookmarks(book);
      cx.notify();
    }

    renderMenu(palette, machine, label, placement, navigate, edit) {
      const list = loadBookmarks()[machine] ?? [];
      return UI.h(
        'div',
        {
          'data-files-id': 'bookmark-menu',
          onMouseDown: UI.bind((_e, task) => task.stop_propagation(), 'left'),
          onWheel: UI.bind((_e, cx) => cx.stop_propagation()),
          style: {
            display: 'flex',
            flexDirection: 'column',
            position: 'absolute',
            left: placement.left,
            top: placement.top,
            width: placement.width,
            maxHeight: 300,
            border: '1px solid',
            borderColor: palette.accent,
            borderRadius: 6,
            background: palette.popover,
            padding: 4,
          },
        },
        UI.h(
          'div',
          { style: { paddingInline: 6, paddingBlock: 3, fontSize: 10.5, color: palette.dim } },
          `Bookmarks · ${label}`,
        ),
        !list.length ? message('No bookmarks yet. Use the star to add one.', palette) : null,
        !!list.length
          ? UI.h(
              'div',
              { style: { position: 'relative' } },
              UI.h(
                'div',
                {
                  'data-files-id': 'bookmark-list',
                  style: { display: 'flex', flexDirection: 'column', maxHeight: 260, overflowY: 'auto' },
                },
                list.map((entry) =>
                  UI.h(
                    'div',
                    {
                      'data-files-id': `bookmark-row-${entry.id}`,
                      style: {
                        display: 'flex',
                        height: 30,
                        paddingInline: 6,
                        gap: 4,
                        alignItems: 'center',
                        borderRadius: 4,
                        '--fg-hover-background': palette.hover,
                      },
                    },
                    UI.decorate(
                      activate(
                        UI.h('div', {
                          title: entry.path,
                          style: {
                            display: 'flex',
                            flex: '1 1 0%',
                            minWidth: 0,
                            cursor: 'pointer',
                            gap: 6,
                            alignItems: 'center',
                          },
                        }),
                        entry.path,
                        (_e, task) => navigate(entry, task),
                      ),
                      {},
                      UI.h(
                        'div',
                        { style: { flex: '1 1 0%', minWidth: 0 } },
                        UI.h(
                          'div',
                          {
                            style: {
                              whiteSpace: 'nowrap',
                              textOverflow: 'ellipsis',
                              overflow: 'hidden',
                              color: palette.foreground,
                            },
                          },
                          cleanLabel(entry.name),
                        ),
                        UI.h(
                          'div',
                          {
                            style: {
                              whiteSpace: 'nowrap',
                              textOverflow: 'ellipsis',
                              overflow: 'hidden',
                              fontSize: 10,
                              color: palette.dim,
                            },
                          },
                          cleanLabel(entry.path),
                        ),
                      ),
                    ),
                    iconButton(
                      `bookmark-edit-${entry.id}`,
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 12, height: 12 } },
                        UI.icon('mods/workspace-chrome/square-pen.svg'),
                      ),
                      palette,
                      (event, task) => edit(machine, entry, task, event),
                      { hint: 'Edit bookmark' },
                    ),
                    iconButton(
                      `bookmark-remove-${entry.id}`,
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 12, height: 12 } },
                        UI.icon('mods/files-git/trash.svg'),
                      ),
                      palette,
                      (_e, task) => this.remove(task, machine, entry.id),
                      { danger: true, hint: 'Remove bookmark' },
                    ),
                  ),
                ),
              ),
            )
          : null,
      );
    }

    renderDialog(palette, placement) {
      const editing = !!this.dialog?.id;
      return UI.h(
        'div',
        {
          'data-files-id': 'bookmark-dialog',
          tabIndex: -1,
          onKeyDown: UI.bind((event, cx) => {
            if (event.key === 'escape') {
              cx.stop_propagation();
              this.closeDialog(cx);
            }
          }),
          onMouseDown: UI.bind((_e, cx) => cx.stop_propagation(), 'left'),
          onWheel: UI.bind((_e, cx) => cx.stop_propagation()),
          ref: UI.attach(this.focus),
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
          { style: { fontSize: 11, color: palette.muted } },
          editing ? 'Edit bookmark' : 'Bookmark this folder',
        ),
        UI.h(
          'div',
          { style: { display: 'flex', gap: 6, alignItems: 'center' } },
          UI.h('div', { style: { width: 44, flex: 'none', fontSize: 11, color: palette.dim } }, 'Name'),
          field('bookmark-name', this.name, palette),
        ),
        UI.h(
          'div',
          { style: { display: 'flex', gap: 6, alignItems: 'center' } },
          UI.h('div', { style: { width: 44, flex: 'none', fontSize: 11, color: palette.dim } }, 'Path'),
          field('bookmark-path', this.path, palette),
        ),
        !!this.error ? message(this.error, palette) : null,
        UI.h(
          'div',
          { style: { display: 'flex', justifyContent: 'flex-end', gap: 6, paddingTop: 2 } },
          button('bookmark-cancel', 'Cancel', palette, (_e, cx) => this.closeDialog(cx)),
          button('bookmark-save', editing ? 'Save' : 'Add', palette, (_e, cx) => this.save(cx), true),
        ),
      );
    }
  }

  return {
    sameBookmarkPath: sameBookmarkPath,
    loadBookmarks: loadBookmarks,
    saveBookmarks: saveBookmarks,
    Bookmarks: Bookmarks,
  };
}
