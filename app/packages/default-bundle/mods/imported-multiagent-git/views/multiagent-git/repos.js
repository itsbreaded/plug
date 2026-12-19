export default function create(plugBindings) {
const exec = plugBindings.actions.exec;

const GitRepository = plugBindings.module6.GitRepository;
const parseStatus = plugBindings.module6.parseStatus;

const normalizePath = plugBindings.module1.normalizePath;
const pathIsUnder = plugBindings.module1.pathIsUnder;
const pathKey = plugBindings.module1.pathKey;

const changeCounts = plugBindings.module50.changeCounts;
const containingRoot = plugBindings.module50.containingRoot;
const followRoot = plugBindings.module50.followRoot;
const mergeRoots = plugBindings.module50.mergeRoots;
const rootsKey = plugBindings.module50.rootsKey;
const rootId = plugBindings.module50.rootId;
const ROOTS_LIMIT = plugBindings.module50.ROOTS_LIMIT;


// Per-space repository set. The pin stays the one folder per tab (panel-state);
// this store only remembers which repositories belong to a ticket space, so the
// panel can offer them and keep their review state cached.
const STORE_KEY = "multiagent-git.roots";
const VERSION = 1;
const MAX_SPACES = 64;
const MAX_STORAGE = 512 * 1024;
const MAX_PATH = 4096;
// A folder that was not a repository is re-checked after this, so `git init`
// inside an open pane appears without restarting the app.
const RESOLVE_TTL = 5 * 60 * 1000;
const LOCAL_POLL = 15 * 1000;
const REMOTE_POLL = 45 * 1000;
const MAX_IN_FLIGHT = 2;
const STATUS_TIMEOUT = 120_000;

const validId = value => typeof value === "string" && value.length <= 512 && value.trim()
  && !/[\x00-\x1f\x7f]/.test(value);
const validMachine = value => value === null || validId(value);
const absolutePath = value => typeof value === "string" && value.length <= MAX_PATH
  && !value.includes("\0") && /^(?:\/|[a-z]:[\\/]|\\\\[^\\/])/i.test(value);

class RootStore {
  constructor(storage) {
    this.storage = storage;
    this.spaces = new Map();
    this.load();
  }

  load() {
    let raw;
    try { raw = this.storage?.getItem(STORE_KEY); } catch { return; }
    if (typeof raw !== "string" || raw.length > MAX_STORAGE) return;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return; }
    if (parsed?.version !== VERSION || !Array.isArray(parsed.spaces)) return;
    for (const row of parsed.spaces.slice(-MAX_SPACES)) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      if (!validMachine(row.machine ?? null) || !validId(row.space) || !Array.isArray(row.roots)) continue;
      const roots = mergeRoots([], row.roots.map(cwd => ({ on: row.machine ?? null, cwd })));
      if (roots.length) this.spaces.set(rootsKey(row.machine ?? null, row.space), roots);
    }
  }

  get(machine, space) {
    return [...(this.spaces.get(rootsKey(machine ?? null, space)) ?? [])];
  }

  add(machine, space, roots) {
    const key = rootsKey(machine ?? null, space);
    const before = this.spaces.get(key) ?? [];
    const merged = mergeRoots(before, roots);
    if (merged.length === before.length
      && merged.every((root, index) => rootId(root) === rootId(before[index]))) return false;
    this.spaces.set(key, merged);
    this.save();
    return true;
  }

  remove(machine, space, cwd) {
    const key = rootsKey(machine ?? null, space);
    const before = this.spaces.get(key) ?? [];
    const after = mergeRoots(before.filter(root => pathKey(root.cwd) !== pathKey(cwd)), []);
    if (after.length === before.length) return false;
    if (after.length) this.spaces.set(key, after);
    else this.spaces.delete(key);
    this.save();
    return true;
  }

  save() {
    if (!this.storage) return;
    const header = `{"version":${VERSION},"spaces":[`;
    let room = MAX_STORAGE - header.length - 2;
    const rows = [];
    for (const [key, roots] of [...this.spaces.entries()].reverse()) {
      const [machine, space] = JSON.parse(key);
      const entry = JSON.stringify({ machine, space, roots: roots.slice(0, ROOTS_LIMIT).map(root => root.cwd) });
      const cost = entry.length + (rows.length ? 1 : 0);
      if (cost > room) break;
      room -= cost;
      rows.push(entry);
    }
    try { this.storage.setItem(STORE_KEY, `${header}${rows.reverse().join(",")}]}`); } catch {}
  }
}

class Repositories {
  constructor(storage) {
    this.store = new RootStore(storage);
    this.status = new Map();        // rootId -> { counts, branch, at, checkedAt, error }
    this.resolveCache = new Map();  // machine|cwd -> { root, at }
    this.lastRoots = new Map();     // space|tab -> rootId
    this.loading = new Map();       // rootId -> { at }, with a stale-slot watchdog
  }

  roots(space) {
    return this.store.get(space?.machine ?? null, space?.id);
  }

  statusFor(root) {
    return this.status.get(rootId(root)) ?? null;
  }

  viewLimit(space) {
    return Math.max(4, Math.min(8, this.roots(space).length + 1));
  }

  forget(space, root) {
    this.status.delete(rootId(root));
    return this.store.remove(space?.machine ?? null, space?.id, root.cwd);
  }

  // Explicit Add: the person chose this directory, so bypass the automatic
  // nested-root filter and persist it for the captured space. It does not have
  // to be a Git repository; the panel still browses it as a folder.
  addRoot(space, root) {
    if (!space?.id || !root?.cwd) return false;
    return this.store.add(space.machine ?? null, space.id, [root]);
  }

  ownerKey(space, tab) {
    return JSON.stringify([space?.id ?? null, space?.machine ?? null, tab ?? null]);
  }

  rememberActive(space, tab, cwd) {
    if (!space || !tab || !cwd) return;
    const root = containingRoot(cwd, this.roots(space));
    if (root) this.lastRoots.set(this.ownerKey(space, tab), rootId(root));
  }

  // Null when the focused pane already names a repository in the set (or one
  // is still being resolved); else the repository this tab should keep showing.
  followTarget(space, tab, cwd) {
    if (!space || !cwd) return null;
    const entry = this.resolveCache.get(this.cacheKey(space.machine ?? null, cwd));
    if (!entry || entry.pending || entry.root) return null;
    return followRoot(cwd, this.roots(space), this.lastRoots.get(this.ownerKey(space, tab)));
  }

  cacheKey(machine, cwd) {
    return JSON.stringify([machine ?? null, pathKey(cwd)]);
  }

  cached(cwd, machine) {
    const hit = this.resolveCache.get(this.cacheKey(machine, cwd));
    return hit && Date.now() - hit.at < RESOLVE_TTL ? hit : null;
  }

  // Recompute the set only when the space or its pane folders changed; the
  // 400 ms panel tick must not start Git work.
  sync(space, cwds, cx) {
    if (!space || !cx) return;
    const machine = space.machine ?? null;
    const known = this.roots(space);
    const uncovered = cwds.filter(cwd => !known.some(root => pathIsUnder(cwd, root.cwd)));
    // Expired negatives are re-checked one batch at a time: that is the only
    // path back for a folder that became a repository (or whose resolve failed).
    const expired = uncovered.filter(cwd => !this.cached(cwd, machine));
    const resolved = this.shallowRoots([
      ...uncovered.map(cwd => this.cached(cwd, machine)?.root).filter(Boolean),
    ], known);
    if (resolved.length) this.store.add(machine, space.id, resolved);
    if (!expired.length) return;
    for (const cwd of expired) {
      // In flight: a slow remote resolve must not be spawned on every tick.
      this.resolveCache.set(this.cacheKey(machine, cwd), { root: null, at: Date.now(), pending: true });
    }
    this.resolve(space, expired, cx);
  }

  // A repository nested inside another root (a submodule) is not a separate
  // ticket root automatically; keep the shallower one from a nested batch.
  shallowRoots(roots, known = []) {
    return roots.filter(root => !roots.some(other => pathKey(other.cwd) !== pathKey(root.cwd)
      && pathIsUnder(root.cwd, other.cwd))
      && !known.some(item => pathKey(item.cwd) !== pathKey(root.cwd) && pathIsUnder(root.cwd, item.cwd)));
  }

  async lookupRoot(cwd, machine) {
    try {
      const repo = new GitRepository(exec, cwd, machine);
      // Two round trips in parallel: a slow SSH host pays for one, not two.
      const [result, worktree] = await Promise.all([
        repo.result(["rev-parse", "--show-toplevel", "--is-inside-work-tree"]),
        repo.result(["config", "--get", "core.worktree"]),
      ]);
      if (result.code !== 0) return null;
      const [toplevel, inside] = result.stdout.split(/\r?\n/);
      if (inside !== "true") return null;
      const root = normalizePath(toplevel).replace(/\/+$/, "");
      // A redirected worktree can point outside the opened folder; the panel's
      // own repository scan refuses that shape, so skip it here too.
      if (!root || !absolutePath(root) || !pathIsUnder(cwd, root)) return null;
      if (worktree.code === 0 && worktree.stdout.trim()) return null;
      return { on: machine, cwd: root };
    } catch {
      return null;
    }
  }

  resolve(space, cwds, cx) {
    const machine = space.machine ?? null;
    cx.spawn(async task => {
      for (let index = 0; index < cwds.length; index += 2) {
        const batch = cwds.slice(index, index + 2);
        const found = await Promise.all(batch.map(cwd => this.lookupRoot(cwd, machine)));
        for (let position = 0; position < batch.length; position++) {
          this.resolveCache.set(this.cacheKey(machine, batch[position]), {
            root: found[position], at: Date.now(),
          });
        }
        const roots = this.shallowRoots(found.filter(Boolean), this.roots(space));
        if (roots.length && this.store.add(machine, space.id, roots)) task.notify();
      }
    });
  }

  // Cheap dot state for the repositories that are not active. The active
  // repository is refreshed by WorkspaceContext with a full snapshot; a light
  // status read here never replaces it.
  poll(cx, { space, activeCwd, visible }) {
    if (!space || !visible) return;
    const now = Date.now();
    for (const root of this.roots(space)) {
      if (activeCwd && pathIsUnder(activeCwd, root.cwd)) continue;
      const id = rootId(root);
      const started = this.loading.get(id);
      if (started) {
        // A hung read (unreachable machine, stalled share) must not hold the
        // slot for the rest of the session.
        if (now - started.at < STATUS_TIMEOUT) continue;
        this.loading.delete(id);
      } else if (this.loading.size >= MAX_IN_FLIGHT) continue;
      const entry = this.status.get(id);
      const cadence = root.on ? REMOTE_POLL : LOCAL_POLL;
      if (entry && now - (entry.checkedAt ?? entry.at) < cadence) continue;
      const token = { at: now };
      this.loading.set(id, token);
      cx.spawn(async task => {
        try {
          const repo = new GitRepository(exec, root.cwd, root.on);
          const [status, branch] = await Promise.all([
            repo.read(["status", "--porcelain=v1", "-z", "--renames", "--untracked-files=all"]),
            repo.result(["symbolic-ref", "--quiet", "--short", "HEAD"]),
          ]);
          this.status.set(id, {
            counts: changeCounts(parseStatus(status)),
            branch: branch.code === 0 ? branch.stdout.trim() : null,
            at: Date.now(),
            checkedAt: Date.now(),
            error: null,
          });
        } catch (error) {
          const previous = this.status.get(id);
          this.status.set(id, {
            counts: previous?.counts ?? null,
            branch: previous?.branch ?? null,
            at: previous?.at ?? 0,
            checkedAt: Date.now(),
            error: String(error),
          });
        } finally {
          if (this.loading.get(id) === token) this.loading.delete(id);
          task.notify();
        }
      });
    }
  }
}

return { Repositories: Repositories };
}
