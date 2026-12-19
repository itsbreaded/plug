export default function create(plugBindings) {
const div = plugBindings.kit.div;
const svg = plugBindings.kit.svg;

const h_flex = plugBindings.base.h_flex;
const InputState = plugBindings.base.InputState;
const Scrollbar = plugBindings.base.Scrollbar;
const v_flex = plugBindings.base.v_flex;

const shared = plugBindings.actions.shared;
const setShared = plugBindings.actions.setShared;

const leafName = plugBindings.module1.leafName;
const samePath = plugBindings.module1.samePath;

const activate = plugBindings.module3.activate;
const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const field = plugBindings.module3.field;
const iconButton = plugBindings.module3.iconButton;
const message = plugBindings.module3.message;


// Per-machine bookmark list for the Explorer/Source Control folder picker.
// key: "" for this computer, else the machine name. value: [{ id, name, path }]
const KEY = "multiagent-git.bookmarks";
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
  try { raw = shared(KEY); } catch { raw = null; }
  const book = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return book;
  for (const [machine, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const entries = [];
    for (const entry of list) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const id = typeof entry.id === "string" ? entry.id : "";
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      const path = typeof entry.path === "string" ? entry.path.trim() : "";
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
  open = false;    // the bookmark dropdown
  dialog = null;   // { machine, id } while the name/path dialog is open
  error = null;
  name = InputState.new({ placeholder: "Bookmark name" });
  path = InputState.new({ placeholder: "Folder path on this machine" });

  constructor(cx, returnFocus, onClosed) {
    this.focus = cx.focus_handle();
    this.returnFocus = returnFocus;
    this.onClosed = onClosed;
    this.name.on("change", (_e, task) => { this.error = null; task.notify(); });
    this.path.on("change", (_e, task) => { this.error = null; task.notify(); });
    this.name.on("submit", (_e, task) => { this.path.focus(); task.notify(); });
    this.path.on("submit", (_e, task) => this.save(task));
  }

  entry(machine, path) {
    const list = loadBookmarks()[machine] ?? [];
    return list.find(item => sameBookmarkPath(item.path, path, machine)) ?? null;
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
    if (!path) { this.error = "Enter a folder path."; cx.notify(); return; }
    const book = loadBookmarks();
    const list = book[dialog.machine] ?? [];
    const entry = { id: dialog.id ?? newId(), name, path };
    const index = dialog.id ? list.findIndex(item => item.id === dialog.id) : -1;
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
    const list = (book[machine] ?? []).filter(item => item.id !== id);
    if (list.length) book[machine] = list;
    else delete book[machine];
    saveBookmarks(book);
    cx.notify();
  }

  renderMenu(palette, machine, label, placement, navigate, edit) {
    const list = loadBookmarks()[machine] ?? [];
    return v_flex().id("bookmark-menu").absolute().left(placement.left).top(placement.top).w(placement.width).max_h(300)
      .border_1().border_color(palette.accent).rounded(6).bg(palette.popover).p(4)
      .on_mouse_down("left", (_e, task) => task.stop_propagation())
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(div().px(6).py(3).text_size(10.5).text_color(palette.dim).child(`Bookmarks · ${label}`))
      .when(!list.length, node => node.child(message("No bookmarks yet. Use the star to add one.", palette)))
      .when(!!list.length, node => node.child(div().relative()
        .child(v_flex().id("bookmark-list").max_h(260).overflow_y_scroll()
        .children(list.map(entry => h_flex().id(`bookmark-row-${entry.id}`).h(30).px(6).gap(4).items_center().rounded(4)
          .hover(style => style.bg(palette.hover))
          .child(activate(h_flex().flex_1().min_w(0).cursor_pointer().gap(6).items_center().tooltip(entry.path),
            entry.path, (_e, task) => navigate(entry, task))
            .child(div().flex_1().min_w(0)
              .child(div().truncate().text_color(palette.foreground).child(cleanLabel(entry.name)))
              .child(div().truncate().text_size(10).text_color(palette.dim).child(cleanLabel(entry.path)))))
          .child(iconButton(`bookmark-edit-${entry.id}`, svg("mods/workspace-chrome/square-pen.svg").size(12), palette,
            (event, task) => edit(machine, entry, task, event), { hint: "Edit bookmark" }))
          .child(iconButton(`bookmark-remove-${entry.id}`, svg("mods/multiagent-git/trash.svg").size(12), palette,
            (_e, task) => this.remove(task, machine, entry.id), { danger: true, hint: "Remove bookmark" })))))
        .child(Scrollbar.vertical("bookmark-list").mode("always").absolute().inset_0())));
  }

  renderDialog(palette, placement) {
    const editing = !!this.dialog?.id;
    return v_flex().id("bookmark-dialog").track_focus(this.focus)
      .on_key_down((event, cx) => {
        if (event.key === "escape") {
          cx.stop_propagation();
          this.closeDialog(cx);
        }
      })
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .absolute().left(placement.left).top(placement.top).w(placement.width)
      .border_1().border_color(palette.accent).rounded(6).bg(palette.popover).p(8).gap(6)
      .child(div().text_size(11).text_color(palette.muted).child(editing ? "Edit bookmark" : "Bookmark this folder"))
      .child(h_flex().gap(6).items_center()
        .child(div().w(44).flex_none().text_size(11).text_color(palette.dim).child("Name"))
        .child(field("bookmark-name", this.name, palette)))
      .child(h_flex().gap(6).items_center()
        .child(div().w(44).flex_none().text_size(11).text_color(palette.dim).child("Path"))
        .child(field("bookmark-path", this.path, palette)))
      .when(!!this.error, node => node.child(message(this.error, palette)))
      .child(h_flex().justify_end().gap(6).pt(2)
        .child(button("bookmark-cancel", "Cancel", palette, (_e, cx) => this.closeDialog(cx)))
        .child(button("bookmark-save", editing ? "Save" : "Add", palette, (_e, cx) => this.save(cx), true)));
  }
}

return { sameBookmarkPath: sameBookmarkPath, loadBookmarks: loadBookmarks, saveBookmarks: saveBookmarks, Bookmarks: Bookmarks };
}
