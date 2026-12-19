export default function create(plugBindings) {
// Pure repository-set rules. No Herdr imports, so node:test can load this
// module directly. `repos.js` owns persistence, Git discovery and status.
const leafName = plugBindings.module1.leafName;
const normalizePath = plugBindings.module1.normalizePath;
const pathIsUnder = plugBindings.module1.pathIsUnder;
const pathKey = plugBindings.module1.pathKey;
const splitPath = plugBindings.module1.splitPath;


// A ticket that touches more repos than this is rare; the bound keeps the
// stored set small enough to validate and the popup renderable.
const ROOTS_LIMIT = 24;

function rootsKey(machine, space) {
  return JSON.stringify([machine ?? null, space ?? null]);
}

// Machine + path, so two machines with the same folder are different roots.
function rootId(root) {
  return JSON.stringify([root?.on ?? null, pathKey(root?.cwd)]);
}

// A stable DOM id fragment (`C:/work/api` -> `c-work-api`).
function rootElementId(root) {
  const text = `${root?.on ?? "local"}-${pathKey(root?.cwd)}`;
  return `repo-${text.replace(/[^a-z0-9_-]+/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "")}`;
}

function cleanRoot(root) {
  if (!root || typeof root !== "object") return null;
  const cwd = normalizePath(root.cwd).replace(/\/+$/, "");
  if (!cwd || !/^(?:\/|[a-z]:\/|\\\\|\/\/)/i.test(cwd)) return null;
  const on = root.on ?? null;
  if (on !== null && (typeof on !== "string" || !on || /[\x00-\x1f\x7f]/.test(on))) return null;
  return { on, cwd };
}

// Union that keeps the existing order and appends new roots. Identity is the
// path rule, so a Windows folder reached through either separator or case is
// one root; two worktrees of the same repository stay two roots.
function mergeRoots(existing, added) {
  const roots = [], seen = new Set();
  for (const value of [...(existing ?? []), ...(added ?? [])]) {
    const root = cleanRoot(value);
    if (!root) continue;
    const key = rootId(root);
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(root);
    if (roots.length >= ROOTS_LIMIT) break;
  }
  return roots;
}

function removeRoot(roots, cwd) {
  const key = pathKey(cwd);
  return (roots ?? []).filter(root => pathKey(root.cwd) !== key);
}

// The deepest known root containing `cwd`, so a folder pinned inside a repo
// still lights up that repo's segment.
function containingRoot(cwd, roots) {
  let best = null;
  for (const root of roots ?? []) {
    if (!pathIsUnder(cwd, root.cwd)) continue;
    if (!best || rootId(root).length > rootId(best).length) best = root;
  }
  return best;
}

// Leaf name, with its parent added only when two roots share a leaf
// (`api` and `api-2` stay as they are; two `api` folders become `code/api`).
function rootLabels(roots) {
  const counts = new Map();
  for (const root of roots ?? []) {
    const leaf = leafName(root.cwd).toLowerCase();
    counts.set(leaf, (counts.get(leaf) ?? 0) + 1);
  }
  const labels = new Map();
  for (const root of roots ?? []) {
    const leaf = leafName(root.cwd);
    const parent = splitPath(root.cwd)?.parent ?? "";
    const parentLeaf = parent ? leafName(parent) : "";
    labels.set(rootId(root), (counts.get(leaf.toLowerCase()) ?? 0) > 1 && parentLeaf
      ? `${parentLeaf}/${leaf}` : leaf);
  }
  return labels;
}

// Follow keeps a repository when the focused pane has none (a scratch shell in
// a temp folder): the last repository used in that tab, else the first root.
function followRoot(cwd, roots, lastRootId) {
  const list = roots ?? [];
  if (!list.length) return null;
  if (containingRoot(cwd, list)) return null;
  const last = lastRootId ? list.find(root => rootId(root) === lastRootId) : null;
  return last ?? list[0];
}

// Why a root cannot be dropped from the set, or null when it can.
function forgetReason(root, { activeRoot, paneCwds, pinnedCwds, draftPaths } = {}) {
  if (!root) return "No directory selected";
  const id = rootId(root);
  if (activeRoot && rootId(activeRoot) === id) return "The active directory";
  if ((paneCwds ?? []).some(cwd => pathIsUnder(cwd, root.cwd))) return "A pane is working in it";
  if ((pinnedCwds ?? []).some(cwd => pathIsUnder(cwd, root.cwd))) return "A tab is pinned here";
  if ((draftPaths ?? []).some(path => pathIsUnder(path, root.cwd))) return "It has an unsaved draft";
  return null;
}

// Strip segments that fit, always keeping the active one on screen.
function visibleRoots(roots, activeRoot, max) {
  const list = roots ?? [];
  if (list.length <= max) return [...list];
  const activeId = activeRoot ? rootId(activeRoot) : null;
  const head = list.slice(0, Math.max(0, max));
  if (!activeId || head.some(root => rootId(root) === activeId)) return head;
  const active = list.find(root => rootId(root) === activeId);
  return active ? [active, ...head.slice(0, Math.max(0, max - 1))] : head;
}

function changeCounts(source) {
  const staged = source?.staged?.length ?? 0;
  const changes = source?.changes?.length ?? 0;
  const conflicts = source?.conflicts?.length ?? 0;
  return { staged, changes, conflicts, changed: staged + changes + conflicts };
}

return { ROOTS_LIMIT: ROOTS_LIMIT, rootsKey: rootsKey, rootId: rootId, rootElementId: rootElementId, mergeRoots: mergeRoots, removeRoot: removeRoot, containingRoot: containingRoot, rootLabels: rootLabels, followRoot: followRoot, forgetReason: forgetReason, visibleRoots: visibleRoots, changeCounts: changeCounts };
}
