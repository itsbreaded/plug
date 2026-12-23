export default function create(plugBindings) {
const exec = plugBindings.actions.exec;

const containmentPrefixes = plugBindings.fileAccess.containmentPrefixes;
const pathIsContained = plugBindings.fileAccess.pathIsContained;

const imageExtension = plugBindings.imageFormat.imageExtension;

const psLiteral = plugBindings.psQuote.psLiteral;


const windowsPath = path => /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path);
const slash = path => path.replace(/\\/g, "/");
const parent = path => path.slice(0, path.lastIndexOf("/"));
const anchor = path => /^(?:[A-Za-z]:|\/\/[^/]+\/[^/]+)(?=\/|$)/.exec(path)?.[0] ?? "";
const fold = (path, windows) => windows ? path.toLowerCase() : path;

function contains(root, path, windows) {
  return fold(path, windows).startsWith(`${fold(root, windows)}/`);
}

function join(base, relative) {
  const boundary = anchor(base);
  for (const part of relative.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (base === boundary) return null;
      base = parent(base);
    } else base += `/${part}`;
  }
  return base;
}

function imageTarget(raw, wiki) {
  // Obsidian wiki attachments are literal filenames, but links pasted from the
  // web often carry `%20`; decode it once, never a second time.
  const path = (wiki ? raw.trim().replace(/%20/g, " ") : raw.trim().split(/[?#]/, 1)[0])
    .replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, entity => {
      const name = entity.slice(1, -1).toLowerCase();
      if (name[0] !== "#") return { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" }[name];
      const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });
  // Obsidian titles are literal filenames; Markdown link destinations are URLs.
  let relative = path;
  if (!wiki) {
    try { relative = decodeURIComponent(path); } catch { return null; }
  }
  if (!relative || /^[\\/]/.test(relative) || /[\\:\x00-\x1f\x7f]/.test(relative)) return null;
  return imageExtension(relative) ? relative : null;
}

function revisionImagePath(path, relative) {
  const result = join(parent(`/${path}`), relative);
  return result?.slice(1) || null;
}

function shell(on, windows, unix, ps, timeout) {
  return windows
    ? exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); " + ps], { on, timeout })
    : exec("sh", ["-c", ...unix], { on, timeout });
}

async function vaultRoot(dir, on, windows, boundary) {
  // Check each ancestor without following a linked .obsidian marker.
  const dirs = [];
  for (let next = dir;; next = parent(next)) {
    dirs.push(next);
    if (next === boundary) break;
  }
  const result = await shell(on, windows, [
    'for p in "$@"; do d="$p/.obsidian"; if [ -d "$d" ] && [ ! -L "$d" ]; then printf "%s\\0" "$p"; break; fi; done',
    "markdown-vault", ...dirs,
  ], `foreach ($p in @(${dirs.map(psLiteral).join(",")})) { ` +
    `$i = Get-Item -LiteralPath ($p + '/.obsidian') -Force -ErrorAction SilentlyContinue; ` +
    `if ($i -is [IO.DirectoryInfo] -and -not $i.LinkType) { [Console]::Write($p + [char]0); break } }`, on ? 15000 : 3000);
  return result.code === 0 && result.stdout.endsWith("\0") ? result.stdout.slice(0, -1) : null;
}

async function vaultIndex(root, on, windows) {
  // Stop on a partial traversal; it cannot establish uniqueness. Stream the
  // Windows directory enumeration and never descend into symlinks/junctions.
  const result = await shell(on, windows, [
    String.raw`walk() {
  [ "$2" -le 24 ] && [ -r "$1" ] && [ -x "$1" ] || return 1
  for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    [ -e "$p" ] || [ -L "$p" ] || continue
    count=$((count+1))
    [ "$count" -le 12000 ] || return 1
    [ -L "$p" ] && continue
    if [ -d "$p" ]; then
      case "$p" in */.git|*/.obsidian) continue;; esac
      walk "$p" "$(($2+1))" || return 1
    elif [ -f "$p" ]; then
      printf '%s\0' "$p"
    fi
  done
  return 0
}
count=0
walk "$1" 0 && printf '\0'`, "markdown-vault-index", root || "/",
  ], `$ErrorActionPreference = 'Stop'; $script:count = 0; ` +
    `function Walk([string]$p, [int]$depth) { ` +
    `if ($depth -gt 24) { throw 'depth limit' }; ` +
    `foreach ($i in ([IO.DirectoryInfo]::new($p)).EnumerateFileSystemInfos()) { ` +
    `$script:count++; if ($script:count -gt 12000) { throw 'entry limit' }; if ($i.LinkType) { continue }; ` +
    `if ($i -is [IO.DirectoryInfo]) { if ($i.Name -notin @('.git','.obsidian')) { Walk $i.FullName ($depth+1) } } ` +
    `elseif ($i -is [IO.FileInfo]) { [Console]::Write($i.FullName.Replace([char]92,[char]47) + [char]0) } } }; ` +
    `Walk ${psLiteral(`${root}/`)} 0; [Console]::Write([char]0)`, on ? 15000 : 5000);
  const index = new Map();
  if (result.code !== 0 || (result.stdout !== "\0" && !result.stdout.endsWith("\0\0"))) return index;
  for (const entry of result.stdout.split("\0")) {
    if (!entry) continue;
    const path = windows ? entry : entry.replace(/\/{2,}/g, "/");
    const name = path.slice(path.lastIndexOf("/") + 1);
    if (!imageExtension(name) && !/\.(md|markdown)$/i.test(name)) continue;
    const key = fold(name, windows);
    index.set(key, index.has(key) ? null : path);
  }
  return index;
}

// A vault root and its attachment index are expensive to compute on a slow
// machine (one remote shell call each) and stable for a session. Cache the
// successful ones across prepares so one image transfer does not repeat the
// whole discovery, and so a transient shell timeout is retried next time.
const vaultRoots = new Map();
const vaultIndexes = new Map();
const VAULT_INDEX_TTL = 60_000;
const CACHE_LIMIT = 64;

function cachedVaultRoot(dir, on, windows, boundary) {
  const key = `${on ?? ""}|${windows}|${slash(dir)}`;
  const cached = vaultRoots.get(key);
  if (cached) return cached;
  const pending = vaultRoot(dir, on, windows, boundary).then(scope => {
    if (!scope) vaultRoots.delete(key);
    return scope;
  }, error => {
    vaultRoots.delete(key);
    throw error;
  });
  if (vaultRoots.size >= CACHE_LIMIT) vaultRoots.clear();
  vaultRoots.set(key, pending);
  return pending;
}

function cachedVaultIndex(scope, on, windows) {
  const key = `${on ?? ""}|${windows}|${slash(scope)}`;
  const cached = vaultIndexes.get(key);
  if (cached && Date.now() - cached.at < VAULT_INDEX_TTL) return cached.promise;
  const pending = vaultIndex(scope, on, windows);
  if (vaultIndexes.size >= CACHE_LIMIT) vaultIndexes.clear();
  vaultIndexes.set(key, { at: Date.now(), promise: pending });
  return pending;
}

function workingImageResolver({ path, root, on }) {
  const windows = windowsPath(path);
  const note = windows ? slash(path) : path;
  const boundary = anchor(note);
  const filesystemRoot = boundary || "/";
  const dir = parent(note);
  const repo = (root ? (windows ? slash(root) : root) : "").replace(/\/+$/, "");
  const inRepo = !!root && contains(repo, note, windows);
  let vault, index;

  async function existing(candidate, scope) {
    if (!candidate || !contains(scope, candidate, windows)) return null;
    const result = await shell(on, windows, [
      '[ ! -L "$1" ] && [ -f "$1" ]', "markdown-image", candidate,
    ], `$i = Get-Item -LiteralPath ${psLiteral(candidate)} -Force -ErrorAction SilentlyContinue; ` +
      `if ($i -is [IO.FileInfo] -and -not $i.LinkType) { exit 0 }; exit 1`, on ? 20000 : 3000);
    if (result.code !== 0 || !await pathIsContained(candidate, filesystemRoot, on)) return null;
    return { path: candidate, root: filesystemRoot };
  }

  async function firstExisting(candidates, scope) {
    if (!windows) {
      for (const candidate of candidates) {
        const found = await existing(candidate, scope);
        if (found) return found;
      }
      return null;
    }
    const eligible = candidates.filter(path => path && contains(scope, path, windows));
    const checks = eligible.map((path, index) => {
      const prefixes = containmentPrefixes(path, filesystemRoot);
      if (!prefixes) return "";
      return `if (Safe-Image ${prefixes.map(psLiteral).join(",")}) { [Console]::Write(${index}); exit 0 }; `;
    }).join("");
    if (!checks) return null;
    const result = await shell(on, windows, [], `function Safe-Image([string[]]$parts) { ` +
      `foreach ($item in $parts) { $i = Get-Item -LiteralPath $item -Force -ErrorAction SilentlyContinue; ` +
      `if ($null -eq $i -or $i.LinkType) { return $false } }; return ($i -is [IO.FileInfo]) }; ` +
      checks, on ? 20000 : 3000);
    if (result.code !== 0) throw new Error("Could not resolve the Markdown attachment on its machine");
    if (!/^\d+$/.test(result.stdout)) return null;
    const path = eligible[Number(result.stdout)];
    return path ? { path, root: filesystemRoot } : null;
  }

  return async (relative, wiki) => {
    if (windows && relative.split("/").some(part => part !== "." && part !== ".." && /[. ]$/.test(part))) return null;
    const noteRelative = join(dir, relative);
    const bareWiki = wiki && !relative.includes("/");
    // Test the preferred locations together instead of launching a process per miss.
    const local = await firstExisting(bareWiki
      ? [noteRelative, join(dir, `attachments/${relative}`)] : [noteRelative], dir);
    if (local) return local;
    if (!wiki && inRepo && contains(repo, noteRelative || "", windows)) {
      return contains(dir, noteRelative, windows) ? null : existing(noteRelative, repo);
    }
    const scope = await (vault ??= pathIsContained(note, filesystemRoot, on)
      .then(safe => safe ? cachedVaultRoot(dir, on, windows, boundary) : null));
    if (scope === null) return null;
    const fromVault = contains(dir, noteRelative || "", windows) ? null : await existing(noteRelative, scope);
    if (fromVault || !wiki) return fromVault;
    const atRoot = join(scope, relative);
    const explicit = atRoot === noteRelative ? null : await existing(atRoot, scope);
    if (explicit || !bareWiki) return explicit;
    const indexed = (await (index ??= cachedVaultIndex(scope, on, windows))).get(fold(relative, windows));
    return indexed ? existing(indexed, scope) : null;
  };
}

// For ordinary relative links within the note directory, the remote reader
// already checks every prefix and the file itself in the same remote process.
function directImage(file, relative, wiki) {
  if (!file.on || wiki || !file.root ||
      relative.split('/').some(part => /[. ]$/.test(part))) return null;
  const windows = windowsPath(file.path);
  const dir = parent(windows ? slash(file.path) : file.path);
  const path = join(dir, relative);
  if (!path || !contains(dir, path, windows) || !contains(windows ? slash(file.root) : file.root, path, windows)) return null;
  return { path, root: anchor(path) || "/" };
}

return { imageTarget, revisionImagePath, workingImageResolver, directImage };
}
