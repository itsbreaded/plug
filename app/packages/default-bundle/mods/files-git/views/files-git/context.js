export default function create(plugBindings) {
const exec = plugBindings.actions.exec;
const focused = plugBindings.actions.focused;
const layout = plugBindings.actions.layout;
const panes = plugBindings.actions.panes;
const spaces = plugBindings.actions.spaces;
const watchFolder = plugBindings.actions.watchFolder;
const window = plugBindings.actions.window;

const GitRepository = plugBindings.git.GitRepository;

const panelSettings = plugBindings.panelSettings.panelSettings;

const normalizePath = plugBindings.paths.normalizePath;


const PANEL = "files-git-panel";
const DOCK_SIZE = { px: 520 };

function findLayoutNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findLayoutNode(child, id);
    if (found) return found;
  }
  return null;
}

function directoryKey(location) {
  return JSON.stringify([location.on ?? null, location.cwd?.replace(/\/+$/, "") ?? null]);
}

// Git metadata is covered by the regular snapshot poll, not by file reloads.
function isGitMetadata(path) {
  return /(^|\/)\.git(\/|$)/.test(path);
}

// A remote scan can hang on a slow network share. Past this, let the next tick
// start a fresh scan instead of the panel never refreshing again.
const SCAN_TIMEOUT = 120_000;

function sameSnapshot(a, b) {
  if (!a || !b) return a === b;
  for (const key of ["branch", "head", "upstream", "upstreamOid", "ahead", "behind", "fingerprint", "statusTruncated"]) {
    if (a[key] !== b[key]) return false;
  }
  for (const group of ["staged", "changes", "conflicts", "unpushed"]) {
    if (a[group].length !== b[group].length || a[group].some((file, index) => {
      const other = b[group][index];
      return file.path !== other.path || file.oldPath !== other.oldPath || file.status !== other.status
        || file.code !== other.code || file.untracked !== other.untracked;
    })) return false;
  }
  return true;
}

class WorkspaceContext {
  terminals = new Map();
  directories = new Map();
  current = null;
  followOverride = null;

  constructor(panelState, onChange, onRefresh) {
    this.panelState = panelState;
    this.onChange = onChange;
    this.onRefresh = onRefresh;
  }

  locate() {
    const space = spaces().find(item => item.active);
    const tab = space?.tabs.find(item => item.active)?.id;
    const owner = { tab, tabMachine: space?.machine ?? null, space: space?.id ?? null };
    const focus = focused();
    const tabPanes = tab ? panes().filter(item => item.tab === tab && item.terminal && item.cwd) : [];
    const focusInside = !!(tab && focus?.tab === tab && focus.terminal && focus.cwd);
    if (focusInside) {
      const address = focus.shown ?? focus.terminal;
      const on = address.includes("/") ? address.split("/")[0] : null;
      const paneAddress = tabPanes.find(item => item.pane === focus.pane)?.terminal || focus.terminal;
      this.terminals.set(tab, { address: paneAddress, cwd: focus.cwd, on });
    }
    const last = this.terminals.get(tab);
    const lastPane = tabPanes.find(item => item.terminal === last?.address);
    const pane = lastPane || tabPanes[0];
    const paneAddress = focusInside ? last?.address ?? null
      : lastPane?.terminal ?? pane?.terminal ?? last?.address ?? null;
    // Keyboard focus in a mod (this panel) or a layout block reports no terminal.
    // Keep the tab's last focused terminal instead of jumping to its first pane.
    const follow = focusInside ? last
      : last ? { cwd: lastPane?.cwd || last.cwd, on: lastPane ? space?.machine ?? null : last.on ?? space?.machine ?? null }
      : { cwd: pane?.cwd || space?.folder, on: pane ? space?.machine ?? null : space?.machine ?? null };
    const pin = this.panelState.getPin(owner);
    const base = pin || follow;
    // Follow keeps the ticket's repository when the focused pane has none (a
    // scratch shell in a temp folder) instead of blanking the panel.
    const override = !pin && this.followOverride ? this.followOverride(owner, base.cwd, base.on) : null;
    const location = override || base;
    return { ...owner, pane: paneAddress, pinned: !!pin,
      cwd: location.cwd ? normalizePath(location.cwd) : null, on: location.on };
  }

  pin(directory, location, cx) {
    const active = this.locate();
    if (!location.tab || active.tab !== location.tab || active.tabMachine !== location.tabMachine) {
      return "The active tab changed. Switch back or choose the folder again.";
    }
    if (!this.panelState.setPin(location, normalizePath(directory))) {
      return "Choose an absolute folder path of up to 4096 characters.";
    }
    this.tick(cx);
    return null;
  }

  follow(cx) {
    this.panelState.setPin(this.locate(), null);
    this.tick(cx);
  }

  isCurrent(context) {
    const location = this.locate();
    return this.current === context && context.tab === location.tab
      && context.tabMachine === location.tabMachine && context.dirKey === directoryKey(location);
  }

  tick(cx, force = false) {
    const panel = findLayoutNode(layout(), PANEL);
    if (panel?.hidden) {
      this.wasHidden = true;
      if (force && this.current) this.current.refreshRequested = true;
      return;
    }
    if (window()?.visible === false) {
      if (force && this.current) this.current.refreshRequested = true;
      return;
    }
    const revealed = this.wasHidden;
    this.wasHidden = false;
    const location = this.locate();
    const dirKey = directoryKey(location);
    const visiting = this.current?.dirKey !== dirKey;
    const tabChanged = !!this.current
      && (this.current.tab !== location.tab || this.current.tabMachine !== location.tabMachine);
    const paneChanged = !!this.current && this.current.pane !== location.pane;
    const pinChanged = !!this.current && this.current.pinned !== location.pinned;
    if (visiting) {
      const previous = this.current;
      if (previous?.watch) {
        const watch = previous.watch;
        previous.watch = null;
        previous.pollFiles = true;
        watch.pending?.cancel();
      }
      if (!this.directories.has(dirKey)) {
        this.directories.set(dirKey, { ...location, dirKey, loaded: false, loading: false,
          refreshedAt: -Infinity, filesAt: 0, fileRevision: 0, refreshRequested: false });
      }
      this.current = this.directories.get(dirKey);
    }
    if (visiting || tabChanged || paneChanged || pinChanged) {
      Object.assign(this.current, { tab: location.tab, tabMachine: location.tabMachine, pane: location.pane, pinned: location.pinned });
      this.onChange(this.current, cx);
    } else if (revealed && this.current) {
      // A hidden-then-shown panel keeps its context but its tabs stopped
      // refreshing: visit it again so the visible tab restarts (the Obsidian
      // watch and card) instead of waiting for the next context change.
      this.onChange(this.current, cx);
    }
    const current = this.current;
    if (!current.cwd) return;
    // The local watcher ignores Git metadata. Check status once after a hide,
    // but don't treat the reveal itself as a working-file change.
    if (force || revealed) current.refreshRequested = true;
    if (revealed && !current.watch) current.filesAt ??= 0;
    if (visiting && current.loaded) {
      this.watch(current, current.root || current.cwd, cx);
      if (!force) return;
    }
    if (current.loading && Date.now() - (current.loadingSince ?? 0) > SCAN_TIMEOUT) {
      current.loading = false;
      current.refreshRequested = true;
    }
    if (current.loading || (!force && current.loaded && window()?.active === false)) return;
    const now = Date.now();
    const regular = now >= current.refreshedAt + panelSettings().refreshSeconds * 1000;
    const filesDue = current.filesAt !== null && now >= current.filesAt;
    if (!current.refreshRequested && !regular && !filesDue) return;
    // Consume only the work this scan takes. Events while it awaits belong to the next scan.
    let filesChanged = filesDue || (regular && (!current.watch || current.pollFiles));
    if (filesChanged) current.pollFiles = false;
    if (filesDue) current.filesAt = null;
    current.refreshRequested = false;
    current.loading = true;
    current.loadingSince = Date.now();
    const scan = current.scan = {};
    const before = { root: current.root, snapshot: current.snapshot, error: current.error };
    cx.spawn(async task => {
      try {
        let root = null, repo, snapshot, error = null;
        try {
          const repository = new GitRepository(exec, current.cwd, current.on);
          // One invocation, one config read: the toplevel and containment
          // answer must agree. A symlink/junction can make the cwd text differ
          // from the physical toplevel, so let Git decide.
          const [resolved, worktree] = await Promise.all([
            repository.result(["rev-parse", "--show-toplevel", "--is-inside-work-tree"]),
            repository.result(["config", "--get", "core.worktree"]),
          ]);
          if (resolved.code !== 0) {
            if (!resolved.stderr.includes("not a git repository")) {
              throw new Error(resolved.stderr.trim() || "Cannot open repository");
            }
          } else {
            const [toplevel, inside] = resolved.stdout.split(/\r?\n/);
            root = toplevel ? normalizePath(toplevel) : null;
            // A redirected worktree (core.worktree) can raise the root above
            // the opened folder; never accept it.
            const redirected = !!worktree && worktree.code === 0 && !!worktree.stdout.trim();
            if (root && (inside !== "true" || redirected)) {
              root = null;
              error = redirected
                ? "A redirected Git worktree (core.worktree) is not supported here."
                : "The repository worktree is outside the opened folder.";
            } else if (root) {
              repo = new GitRepository(exec, root, current.on);
              snapshot = await repo.snapshot();
            }
          }
        } catch (failure) {
          error = String(failure);
        }
        // A newer scan for this directory supersedes this one. Switching to
        // another space does not: the result belongs to its directory cache
        // and makes the return instant instead of rescanning.
        if (current.scan !== scan) {
          current.refreshRequested = true;
          if (filesChanged) current.filesAt ??= 0;
          return;
        }
        if (sameSnapshot(before.snapshot, snapshot)) snapshot = before.snapshot;
        const changed = before.root !== root || before.snapshot !== snapshot || before.error !== error;
        Object.assign(current, { repo, root, snapshot, error });
        if (current.watch && current.watch.root !== (root || current.cwd)) filesChanged = true;
        if (filesChanged) current.fileRevision++;
        this.watch(current, root || current.cwd, task);
        const first = !current.loaded;
        current.loaded = true;
        const refresh = this.onRefresh(current, task, filesChanged);
        if (first || changed) task.notify();
        await refresh;
      } finally {
        // The watchdog may have dropped a scan that overran; a stale scan must
        // not clear a newer one's loading flag or push the next poll's deadline.
        if (current.scan === scan) {
          current.loading = false;
          current.refreshedAt = Date.now();
        }
      }
    });
  }

  refreshFiles() {
    if (this.current) this.current.filesAt = Date.now();
  }

  retainDirectories(keys) {
    for (const [key, context] of this.directories) {
      if (context !== this.current && !keys.has(key)) this.directories.delete(key);
    }
  }

  watch(current, root, cx) {
    if (current.on || current.watch?.root === root) return;
    // Only the active directory is watched; a completed background scan must
    // not leave a token whose loop exited immediately. Visiting restarts it.
    if (this.current !== current) return;
    current.watch?.pending?.cancel();
    const watch = { root };
    current.watch = watch;
    cx.spawn(async () => {
      try {
        while (this.current === current && current.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (this.current !== current || current.watch !== watch) return;
          if (paths.some(path => {
            const normalized = normalizePath(path);
            return normalized === root || !isGitMetadata(normalized);
          })) {
            // The first pending event sets the deadline; bursts cannot postpone it indefinitely.
            current.filesAt ??= Date.now() + 300;
          }
        }
      } catch {
        if (current.watch === watch) current.watch = null;
      }
    });
  }
}

return { PANEL: PANEL, DOCK_SIZE: DOCK_SIZE, findLayoutNode: findLayoutNode, WorkspaceContext: WorkspaceContext };
}
