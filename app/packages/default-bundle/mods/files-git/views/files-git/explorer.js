export default function create(plugBindings) {
const div = plugBindings.kit.div;
const svg = plugBindings.kit.svg;

const h_flex = plugBindings.base.h_flex;
const Scrollbar = plugBindings.base.Scrollbar;
const v_flex = plugBindings.base.v_flex;
const v_virtual_list = plugBindings.base.v_virtual_list;
const VirtualListScrollHandle = plugBindings.base.VirtualListScrollHandle;

const exec = plugBindings.actions.exec;
const window = plugBindings.actions.window;

const joinPath = plugBindings.module1.joinPath;
const normalizePath = plugBindings.module1.normalizePath;
const pathKey = plugBindings.module1.pathKey;

const pathIsContained = plugBindings.module9.pathIsContained;

const INDENT = plugBindings.module10.INDENT;

const panelSettings = plugBindings.module2.panelSettings;

const psLiteral = plugBindings.module8.psLiteral;

const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const fileSplit = plugBindings.module3.fileSplit;
const iconButton = plugBindings.module3.iconButton;
const message = plugBindings.module3.message;
const moveIndex = plugBindings.module3.moveIndex;
const tip = plugBindings.module3.tip;


// Keep the shipped Files mod's UTF-8 Windows listing and literal path handling.
async function listDirectory(path, on, options = {}) {
  const limit = options.limit ?? 500;
  const foldersOnly = options.foldersOnly === true;
  const windowsDirectory = async () => {
    const dir = foldersOnly ? "$true" :
      "($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or " +
      "($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0]))))))";
    const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
      "& { param($p) @(Get-ChildItem -LiteralPath $p -Force " + (foldersOnly ? "-Directory " : "") +
      "-ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First " + (limit + 1) + " | ForEach-Object { " +
      "@{ name=$_.Name; dir=" + dir + " } }) | ConvertTo-Json -Compress } " + psLiteral(path);
    const result = await exec("powershell", ["-NoProfile", "-Command", script], { on });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot list this folder");
    const entries = JSON.parse(result.stdout || "[]");
    return Array.isArray(entries) ? entries : [entries];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const filter = foldersOnly ? '[ -d "$p" ] || continue;' : 'if [ -d "$p" ]; then kind=d; else kind=f; fi;';
  const print = foldersOnly ? 'printf "d\\0%s\\0" "$name"' : 'printf "%s\\0%s\\0" "$kind" "$name"';
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; ' +
    filter + ' ' + print + '; n=$((n+1)); [ "$n" -gt ' + limit + ' ] && break; done; test -d "$1"';
  let result;
  try {
    result = await exec("sh", ["-c", script, "files", path], { on });
  } catch (error) {
    if (on && String(error).includes("cannot start sh: program not found")) return windowsDirectory();
    throw error;
  }
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot list this folder");
  const fields = result.stdout.split("\0"), entries = [];
  for (let i = 0; i + 1 < fields.length; i += 2) entries.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return entries;
}

class Explorer {

  constructor(cx, editor, autoScroll, openDiff, openQuick, isVisible, onExpanded, onSelect) {
    this.editor = editor;
    this.autoScroll = autoScroll;
    this.openDiff = openDiff;
    this.openQuick = openQuick;
    this.isVisible = isVisible;
    this.onExpanded = onExpanded;
    this.onSelect = onSelect;
    this.listFocus = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
  }

  visit(context, expanded) {
    this.state = { expanded: new Set(expanded), selected: null, cursor: null, listVisible: true };
    this.entries = new Map();
    this.pending = new Map();
    this.error = null;
    this.limitedFolders = new Set();
    this.stale = true;
    this.context = context;
    this.pendingReveal = null;
  }

  // A tab can have expanded folders the previous tab did not show.
  ensure(cx) {
    const context = this.context;
    if (!context?.cwd) return;
    const missing = this.stale ? null : ["", ...this.state.expanded].filter(path => !this.entries.has(path));
    if (missing && !missing.length) {
      this.revealPending(cx);
      return;
    }
    cx.spawn(async task => {
      const changed = missing ? await this.loadMissing(context, missing) : await this.refresh(context);
      if (changed && this.context === context && this.isVisible()) task.notify();
      if (this.context === context) this.revealPending(task);
    });
  }

  async loadMissing(context, paths) {
    let changed = false;
    for (const path of paths) {
      if (this.context !== context) break;
      if (!this.entries.has(path)) changed = await this.loadFolder(context, path) || changed;
    }
    return changed;
  }

  async loadFolder(context, path) {
    if (this.pending.has(path)) return this.pending.get(path);
    const pending = this.pending;
    const load = (async () => {
      let entries, error = null, limited = false;
      try {
        const limit = panelSettings().listLimit;
        const target = path ? joinPath(context.cwd, path) : context.cwd;
        if (path && !await pathIsContained(target, context.cwd, context.on)) {
          throw new Error("Refusing to list a linked folder or a path outside Explorer");
        }
        entries = await listDirectory(target, context.on, { limit });
        entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
        limited = entries.length > limit;
        entries = entries.slice(0, limit);
      } catch (failure) {
        error = String(failure);
        if (path) entries = [{ name: error, error: true }];
      } finally {
        pending.delete(path);
      }
      if (pending !== this.pending || context !== this.context || (path && !this.state.expanded.has(path))) return false;
      const old = this.entries.get(path);
      const different = entries && (!old || old.length !== entries.length || entries.some((entry, i) =>
        entry.name !== old[i].name || entry.dir !== old[i].dir || entry.error !== old[i].error));
      const changed = !!different || this.limitedFolders.has(path) !== limited || (!path && this.error !== error);
      if (different) this.entries.set(path, entries);
      if (limited) this.limitedFolders.add(path);
      else this.limitedFolders.delete(path);
      if (!path) this.error = error;
      return changed;
    })();
    pending.set(path, load);
    return load;
  }

  async refresh(context) {
    if (!context.cwd || this.context !== context) return false;
    this.stale = false;
    // Older listings may have started before the invalidation; don't reuse them.
    const pending = this.pending = new Map();
    for (const path of this.entries.keys()) {
      if (path && !this.state.expanded.has(path)) {
        this.entries.delete(path);
        this.limitedFolders.delete(path);
      }
    }
    let changed = await this.loadFolder(context, "");
    if (pending !== this.pending) return changed;
    for (const path of this.state.expanded) {
      if (pending !== this.pending) return changed;
      changed = await this.loadFolder(context, path) || changed;
    }
    return changed;
  }

  toggle(path, cx) {
    if (this.state.expanded.has(path)) {
      for (const entry of this.state.expanded) {
        if (entry === path || entry.startsWith(`${path}/`)) {
          this.state.expanded.delete(entry);
          this.entries.delete(entry);
          this.limitedFolders.delete(entry);
        }
      }
    } else {
      this.state.expanded.add(path);
      const context = this.context;
      cx.spawn(async task => { if (await this.loadFolder(context, path) && this.isVisible()) task.notify(); });
    }
    this.onExpanded(this.state.expanded);
    cx.notify();
  }

  select(path, cx, focus = false, reveal = true) {
    path = normalizePath(path);
    this.state.selected = path;
    this.onSelect?.(path);
    if (focus) this.listFocus.focus();
    this.editor.open(this.context, path, cx, focus);
    if (reveal) this.reveal(path, cx);
  }

  remember(path) {
    if (path) this.state.selected = normalizePath(path);
  }

  // Restore a remembered file after its tree loads; Go to File can reveal
  // immediately because the tree is already there.
  restore(path, cx) {
    this.select(path, cx, false, false);
    this.pendingReveal = normalizePath(path);
    if (!this.stale && this.entries.has("")) this.revealPending(cx);
    else this.ensure(cx);
  }

  revealPending(cx) {
    if (!this.pendingReveal) return;
    const path = this.pendingReveal;
    this.pendingReveal = null;
    this.reveal(path, cx);
  }

  reveal(path, cx) {
    const context = this.context;
    const rootText = normalizePath(context.cwd).replace(/\/+$/, "");
    const pathText = normalizePath(path).replace(/\/+$/, "");
    const root = pathKey(rootText);
    const normalized = pathKey(pathText);
    if (normalized === root || !normalized.startsWith(`${root}/`)) return;
    // Keep the tree's spelling in the relative path; only the comparison folds.
    const relative = pathText.slice(rootText.length + 1);
    const folders = relative.split("/").slice(0, -1);
    let changed = false, folder = "";
    for (let i = 0; i < folders.length; i++) {
      folder = folders[i] = folder ? `${folder}/${folders[i]}` : folders[i];
      if (!this.state.expanded.has(folder)) {
        this.state.expanded.add(folder);
        changed = true;
      }
    }
    if (changed) this.onExpanded(this.state.expanded);
    cx.spawn(async task => {
      if (!this.entries.has("")) await this.loadFolder(context, "");
      for (const folder of folders) {
        if (this.context !== context || !this.state.expanded.has(folder)) return;
        if (!this.entries.has(folder)) await this.loadFolder(context, folder);
      }
      if (this.context !== context) return;
      const index = this.rows().findIndex(row => pathKey(joinPath(context.cwd, row.path)) === normalized);
      if (index >= 0) {
        this.scroll.scroll_to_item(index, "center");
        task.notify();
      }
    });
  }

  openRow(row, cx) {
    this.state.cursor = row.path;
    if (row.dir) this.toggle(row.path, cx);
    else {
      this.select(joinPath(this.context.cwd, row.path), cx, false, false);
      // Docked, the preview replaces the focused list: hand the keyboard back
      // to the panel so Ctrl+F and Escape still work.
      this.editor.returnFocus(cx);
    }
  }

  back(cx) {
    this.state.selected = null;
    this.onSelect?.(null);
    // The file (and its Find bar) leaves the screen. Keeping the bar open in
    // the still-loaded editor would show it again, unopened, when the file is
    // reopened. The list takes the keyboard, so do not restore focus here.
    this.editor.closeFind(cx, false);
    cx.notify();
    if (this.state.listVisible === false) return false;
    this.listFocus.focus();
    return true;
  }

  focusList() {
    if (!this.state) return;
    if (this.state.cursor === null) this.state.cursor = this.rows().find(row => !row.error)?.path ?? null;
    this.listFocus.focus();
  }

  key(event, cx) {
    if (event.modifiers.control || event.modifiers.platform || event.modifiers.alt) return;
    if (!["up", "down", "left", "right", "enter"].includes(event.key)) return;
    const rows = this.rows();
    const items = rows.filter(row => !row.error);
    const index = items.findIndex(row => row.path === this.state.cursor);
    const current = items[index];
    if (event.key === "up" || event.key === "down") {
      const next = items[moveIndex(index, event.key, items.length)];
      if (!next) return;
      this.state.cursor = next.path;
      this.scroll.scroll_to_item(rows.indexOf(next));
    } else if (!current) return;
    else if (event.key === "enter") this.openRow(current, cx);
    else if (event.key === "right" && current.dir && !this.state.expanded.has(current.path)) this.toggle(current.path, cx);
    else if (event.key === "left" && current.dir && this.state.expanded.has(current.path)) this.toggle(current.path, cx);
    else if (event.key === "left" && current.path.includes("/")) {
      this.state.cursor = current.path.slice(0, current.path.lastIndexOf("/"));
      this.scroll.scroll_to_item(rows.findIndex(row => row.path === this.state.cursor));
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  changes(path) {
    const context = this.context;
    if (!context.root || !context.snapshot) return [];
    const root = normalizePath(context.root).replace(/\/$/, ""), full = normalizePath(path);
    const relative = full.startsWith(`${root}/`) ? full.slice(root.length + 1) : null;
    return ["staged", "changes", "conflicts"].flatMap(group => {
      const file = context.snapshot[group].find(entry => entry.path === relative);
      return file ? [{ group, file }] : [];
    });
  }

  rows() {
    const rows = [];
    const limit = panelSettings().listLimit;
    const visit = (folder, depth) => {
      if (depth > 40) return;
      for (const entry of this.entries.get(folder) ?? []) {
        if (rows.length >= limit) return;
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        rows.push({ ...entry, path, depth });
        if (entry.dir && this.state.expanded.has(path)) visit(path, depth + 1);
      }
    };
    visit("", 0);
    return rows;
  }

  render(palette, expanded, fileView, hoverOn = true) {
    this.hoverRows = hoverOn !== false;
    const rows = this.rows();
    const open = this.state.selected;
    const context = this.context;
    const dirty = new Set([...this.editor.dirtyPaths(context)].map(pathKey));
    const marks = new Map();
    if (this.context.root && this.context.snapshot) {
      for (const group of ["staged", "changes", "conflicts"]) {
        for (const file of this.context.snapshot[group]) marks.set(pathKey(joinPath(this.context.root, file.path)), file.status);
      }
    }
    const listVisible = this.state.listVisible !== false;
    const toggleList = (_e, cx) => {
      this.autoScroll.stop(cx);
      this.state.listVisible = !listVisible;
      cx.notify();
    };
    const tree = v_flex().flex_1().min_w(0).min_h(0)
      .child(h_flex().px(7).py(5).gap(4).items_center()
        .child(button("explorer-open", "Go to File…", palette, (event, cx) => this.openQuick(cx, event)))
        .child(div().flex_1())
        .when(expanded, row => row.child(iconButton("explorer-list-toggle", svg("mods/workspace-chrome/chevron-left.svg").size(14), palette,
          toggleList, { hint: "Collapse file list" }))))
      .when(!!this.error || !rows.length, node => node.child(message(this.error
        || (context.cwd && !this.entries.has("") && (this.pending.has("") || !context.loaded) ? "Loading files…" : "No files"), palette)))
      .when(rows.length > 0, node => node.child(this.autoScroll.bind(div().id("explorer-scroll-region").flex_1().min_h(0).min_w(0).relative()
        // Absolute inset gives the lazy list a definite height. Rows run to the
        // panel edge; the bar floats over them.
        .child(div().absolute().inset_0()
          .child(div().id("explorer-keyboard-tree").size_full().track_focus(this.listFocus).tab_index(0).accessibility_label("Explorer files")
            .on_key_down((event, cx) => this.key(event, cx))
            .child(v_virtual_list("explorer-tree", rows.length, 24, index => rows[index].path,
              range => rows.slice(range.start, range.end).map(row => {
                if (row.error) return message(cleanLabel(row.name), palette);
                const full = joinPath(this.context.cwd, row.path);
                const fullKey = pathKey(full);
                const mark = marks.get(fullKey);
                const child = h_flex().id(`explorer-${row.path}`).h(24).pl(6 + row.depth * INDENT).pr(8).gap(5).items_center()
                  .cursor_pointer().hover(style => this.hoverRows ? style.bg(palette.hover) : style)
                  .when((open && pathKey(open) === fullKey) || this.state.cursor === row.path, item => item.bg(palette.selected));
                const arrow = this.state.expanded.has(row.path) ? "⌄" : "›";
                return child.child(div().w(9).flex_none().text_color(palette.dim).child(row.dir ? arrow : ""))
                  .child(svg(`mods/files/${row.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(palette.muted))
                  // Same status slots and colors as Source Control, so names never shift.
                  .child(div().w(10).flex_none().text_color(!mark ? palette.muted : mark === "D" || mark === "!" ? palette.ansi1 : /[AU]/.test(mark) ? palette.ansi2 : palette.ansi3).child(row.dir ? "" : mark ?? ""))
                  .child(div().w(8).flex_none().text_color(palette.ansi3).when(!row.dir && dirty.has(fullKey), node => node.child("●")))
                  .child(tip(div().flex_1().min_w(0).truncate(), cleanLabel(row.path)).child(cleanLabel(row.name)));
              }))
              .size_full().track_scroll(this.scroll).on_item_click((path, cx) => {
                if (this.context !== context) return;
                const row = rows.find(entry => entry.path === path);
                if (!row || row.error) return;
                this.listFocus.focus();
                this.openRow(row, cx);
              })))
        .child(Scrollbar.vertical("explorer-tree").mode("always").scroll_size(0, rows.length * 24)
          .viewport_from_layout().absolute().top(0).right(0).bottom(0).w(10))),
      "explorer", this.scroll, 24, palette)))
      .when(this.limitedFolders.has("") || [...this.state.expanded].some(path => this.limitedFolders.has(path))
        || rows.length >= panelSettings().listLimit, node => node.child(message("File tree display limit reached", palette)));
    const preview = v_flex().min_w(0).min_h(0).flex_1()
      .child(h_flex().px(7).gap(3).items_center().h(29).flex_none().border_b(1).border_color(palette.border)
        .when(!expanded || !listVisible, row => row.child(button("explorer-list-back", "← Files", palette, (_e, cx) => {
          if (this.state.listVisible === false) {
            this.state.listVisible = true;
            this.listFocus.focus();
            cx.notify();
            return;
          }
          this.back(cx);
        }, false, "Back to files")))
        .when(!listVisible, row => row.child(button("explorer-open-collapsed", "Go to File…", palette,
          (event, cx) => this.openQuick(cx, event))))
        .child(div().flex_1().min_w(0).truncate().text_color(palette.muted).child(cleanLabel(open?.split(/[\\/]/).pop())))
        .children(open ? this.changes(open).map(({ group, file }) => button(`explorer-diff-${group}`,
          group === "staged" ? "Staged diff" : group === "conflicts" ? "Conflict" : "Diff", palette,
          (_e, cx) => this.openDiff(group, file, cx))) : []))
      .child(open ? fileView : message("Select a file", palette));
    // Docked, the tree is the navigation surface; a file replaces it.
    if (!expanded && !open) return tree;
    if (!expanded) return preview;
    if (!listVisible) {
      return h_flex().flex_1().min_h(0).min_w(0).items_stretch()
        .child(v_flex().flex_none().w(26).h_full().min_h(0).pt(4).items_center().justify_start().bg(palette.background)
          .child(iconButton("explorer-list-toggle", svg("mods/workspace-chrome/chevron-right.svg").size(14), palette,
            toggleList, { selected: true, hint: "Expand file list" })))
        .child(preview.flex_1());
    }
    return fileSplit(expanded ? "git-explorer-expanded" : "git-explorer-docked", expanded ? 270 : 215, tree, preview);
  }
}

return { listDirectory: listDirectory, Explorer: Explorer };
}
