export default function create(plugBindings) {
const WORKING_GROUP_KEYS = plugBindings.module10.WORKING_GROUP_KEYS;

const PIN_KEY = "multiagent-git.pins";
const VIEW_KEY = "multiagent-git.views";
const VERSION = 1;
const MAX_ROWS = 200;
const MAX_STORAGE = 1024 * 1024;
const MAX_PATH = 4096;
const MAX_EXPANDED = 128;
const MAX_EXPANDED_CHARS = 24 * 1024;

const validId = value => typeof value === "string" && value.length <= 512 && value.trim() && !/[\x00-\x1f\x7f]/.test(value);
const validMachine = value => value === null || validId(value);
const validMode = value => value === "Explorer" || value === "Source Control" || value === "Obsidian";
const validGroup = value => WORKING_GROUP_KEYS.includes(value);
const validSourceMode = value => value === "Working Tree" || value === "Compare" || value === "History";
const validPath = value => typeof value === "string" && value.length <= MAX_PATH && !value.includes("\0");
const absolutePath = value => validPath(value) && /^(?:\/|[a-z]:[\\/]|\\\\[^\\/])/i.test(value);

function tabKey({ tabMachine, tab }) {
  return validMachine(tabMachine) && validId(tab) ? JSON.stringify([tabMachine, tab]) : null;
}

function viewKey(scope) {
  const { tabMachine, tab, on, cwd } = scope;
  return validMachine(tabMachine) && validId(tab) && validMachine(on) && absolutePath(cwd)
    ? JSON.stringify([tabMachine, tab, on, cwd.replace(/\/+$/, "")]) : null;
}

function scopeOf({ tabMachine, tab, on, cwd }) {
  return { tabMachine: tabMachine ?? null, tab, on: on ?? null, cwd };
}

function expandedFolders(paths) {
  const folders = new Set();
  let chars = 0;
  for (const path of paths) {
    if (!validPath(path) || !path || path.startsWith("/") || path.endsWith("/")
      || /\/\/|(?:^|\/)\.{1,2}(?:\/|$)/.test(path) || folders.has(path)) continue;
    if (chars + path.length > MAX_EXPANDED_CHARS) break;
    chars += path.length;
    folders.add(path);
    if (folders.size === MAX_EXPANDED) break;
  }
  return [...folders];
}

class StoredRows {
  rows = new Map();
  lastMode = null;

  constructor(storage, key, field) {
    this.storage = storage;
    this.key = key;
    this.field = field;
    this.reload();
  }

  // Reconcile before explicit writes so another instance's unrelated entries
  // are not lost. Cached live views are independent of this stored snapshot.
  reload() {
    let raw;
    try { raw = this.storage?.getItem(this.key); } catch { return; }
    if (raw === this.raw) return;
    this.raw = raw;
    this.rows.clear();
    this.lastMode = null;
    if (typeof raw !== "string" || raw.length > MAX_STORAGE) return;
    let state;
    try { state = JSON.parse(raw); } catch { return; }
    const rows = state?.[this.field];
    if (state?.version !== VERSION || !Array.isArray(rows)) return;
    const pins = this.field === "pins";
    if (!pins && validMode(state.lastMode)) this.lastMode = state.lastMode;
    for (let index = Math.max(0, rows.length - MAX_ROWS); index < rows.length; index++) {
      const row = rows[index];
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const { tabMachine, tab, on, cwd } = row;
      const scope = { tabMachine, tab, on, cwd };
      const key = pins ? tabKey(scope) : viewKey(scope);
      if (!key) continue;
      if (pins) {
        if (validMachine(on) && absolutePath(cwd)) this.replace(key, scope);
      } else {
        if (validMode(row.mode)) scope.mode = row.mode;
        const expanded = Array.isArray(row.expanded) ? expandedFolders(row.expanded) : [];
        if (expanded.length) scope.expanded = expanded;
        if (absolutePath(row.explorerFile)) scope.explorerFile = row.explorerFile;
        if (validPath(row.sourceFile) && row.sourceFile && validGroup(row.sourceGroup)) {
          scope.sourceFile = row.sourceFile;
          scope.sourceGroup = row.sourceGroup;
        }
        if (validSourceMode(row.sourceMode)) scope.sourceMode = row.sourceMode;
        if (scope.mode || scope.expanded || scope.explorerFile || scope.sourceFile || scope.sourceMode) this.replace(key, scope);
      }
    }
  }

  replace(key, row) {
    this.rows.delete(key);
    if (row) this.rows.set(key, row);
    if (this.rows.size > MAX_ROWS) this.rows.delete(this.rows.keys().next().value);
  }

  save() {
    if (!this.storage) return;
    const header = `{"version":${VERSION},${this.field === "views" ? `"lastMode":${JSON.stringify(this.lastMode)},` : ""}"${this.field}":[`;
    let room = MAX_STORAGE - header.length - 2;
    const rows = [...this.rows.values()];
    const encoded = [];
    for (let index = rows.length - 1; index >= 0; index--) {
      const entry = JSON.stringify(rows[index]);
      const cost = entry.length + (encoded.length ? 1 : 0);
      if (cost > room) break;
      room -= cost;
      encoded.push(entry);
    }
    const raw = `${header}${encoded.reverse().join(",")}]}`;
    if (raw === this.raw) return;
    try {
      this.storage.setItem(this.key, raw);
      this.raw = raw;
    } catch {}
  }
}

class PanelState {
  constructor(storage) {
    this.pinStore = new StoredRows(storage, PIN_KEY, "pins");
    this.viewStore = new StoredRows(storage, VIEW_KEY, "views");
    // Pins already in use remain intact if a storage quota evicts older rows.
    this.pins = new Map(this.pinStore.rows);
  }

  get lastMode() { return this.viewStore.lastMode; }

  getPin(location) {
    return this.pins.get(tabKey(location));
  }

  // Every tab's pin on one machine, for the repository set's Forget guard.
  pinsFor(tabMachine) {
    const machine = tabMachine ?? null;
    return [...this.pins.values()].filter(row => (row.tabMachine ?? null) === machine);
  }

  setPin(location, cwd) {
    const scope = scopeOf(location);
    const key = tabKey(scope);
    if (!key || (cwd !== null && (!validMachine(scope.on) || !absolutePath(cwd)))) return false;
    const row = cwd === null ? null : { ...scope, cwd };
    if (row) this.pins.set(key, row);
    else this.pins.delete(key);
    this.pinStore.reload();
    if (!row && !this.pinStore.rows.has(key)) return true;
    this.pinStore.replace(key, row);
    this.pinStore.save();
    return true;
  }

  getView(location) {
    return this.viewStore.rows.get(viewKey(scopeOf(location)));
  }

  rememberMode(location, mode) {
    const scope = scopeOf(location);
    if (!tabKey(scope) || !validMode(mode)) return;
    this.viewStore.reload();
    this.viewStore.lastMode = mode;
    const key = viewKey(scope);
    if (key) this.viewStore.replace(key, { ...this.viewStore.rows.get(key), ...scope, mode });
    this.viewStore.save();
  }

  rememberSelection(location, { tab, file, group } = {}) {
    const scope = scopeOf(location);
    const key = viewKey(scope);
    if (!key) return;
    this.viewStore.reload();
    const previous = this.viewStore.rows.get(key) ?? {};
    const mode = validMode(tab) ? tab : previous.mode;
    let explorerFile = previous.explorerFile, sourceFile = previous.sourceFile, sourceGroup = previous.sourceGroup;
    if (tab === "Explorer") explorerFile = file && absolutePath(file) ? file : undefined;
    else if (tab === "Source Control" && file && validPath(file) && validGroup(group)) {
      // A working selection is the remembered one; mode switches and closing
      // the diff do not erase it.
      sourceFile = file;
      sourceGroup = group;
    }
    const row = mode || previous.expanded?.length || explorerFile || sourceFile || previous.sourceMode
      ? { ...previous, ...scope, mode, explorerFile, sourceFile, sourceGroup }
      : null;
    this.viewStore.replace(key, row);
    this.viewStore.save();
  }

  rememberSourceMode(location, mode) {
    const scope = scopeOf(location);
    const key = viewKey(scope);
    if (!key || !validSourceMode(mode)) return;
    this.viewStore.reload();
    const previous = this.viewStore.rows.get(key) ?? {};
    this.viewStore.replace(key, { ...previous, ...scope, sourceMode: mode });
    this.viewStore.save();
  }

  rememberVisibleMode(location, mode) {
    if (!this.lastMode || this.lastMode === mode || !validMode(mode) || !viewKey(scopeOf(location))) return;
    this.viewStore.reload();
    this.viewStore.lastMode = mode;
    this.viewStore.save();
  }

  rememberExpanded(location, paths) {
    const scope = scopeOf(location);
    const key = viewKey(scope);
    if (!key) return;
    this.viewStore.reload();
    const previous = this.viewStore.rows.get(key);
    const mode = previous?.mode;
    const expanded = expandedFolders(paths);
    if (!mode && !expanded.length && !previous?.explorerFile && !previous?.sourceFile && !previous?.sourceMode) return;
    const row = { ...previous, ...scope, expanded: expanded.length ? expanded : undefined };
    this.viewStore.replace(key, row);
    this.viewStore.save();
  }
}

return { PanelState: PanelState };
}
