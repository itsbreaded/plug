import { checkpointGit } from './checkpoint.js';
export default function create(plugBindings) {
const utf8Length = plugBindings.textUtils.utf8Length;


const READ = ["--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const CAPTURE_LIMIT = 8 * 1024 * 1024;
const DIFF = ["--no-ext-diff", "--no-textconv", "--no-color", "--find-renames", "--no-relative"];
const OBJECT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const IMAGE_BLOB_LIMIT = 5 * 1024 * 1024;
const conflictCodes = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

const WORKING_TREE = "Working Tree";

function isWorkingTree(ref) {
  return ref.trim().toLowerCase() === WORKING_TREE.toLowerCase();
}

function parseStatus(text) {
  const result = { staged: [], changes: [], conflicts: [] };
  const fields = text.split("\0");
  for (let i = 0; i < fields.length - 1; i++) {
    const entry = fields[i], xy = entry.slice(0, 2), path = entry.slice(3);
    const oldPath = /[RC]/.test(xy) ? fields[++i] : undefined;
    if (conflictCodes.has(xy)) result.conflicts.push({ path, status: "!", code: xy });
    else if (xy === "??") result.changes.push({ path, status: "U", untracked: true });
    else {
      if (xy[0] !== " ") result.staged.push({ path, status: xy[0], oldPath: /[RC]/.test(xy[0]) ? oldPath : undefined });
      if (xy[1] !== " ") result.changes.push({ path, status: xy[1], oldPath: /[RC]/.test(xy[1]) ? oldPath : undefined });
    }
  }
  return result;
}

function parseChangedFiles(text) {
  const fields = text.split("\0"), files = [];
  for (let i = 0; i < fields.length - 1;) {
    const status = fields[i++][0];
    const oldPath = /[RC]/.test(status) ? fields[i++] : undefined;
    files.push({ status, path: fields[i++], oldPath });
  }
  return files;
}

function filePaths(file) {
  return file.oldPath ? [file.oldPath, file.path] : [file.path];
}

class GitRepository {
  constructor(exec, cwd, on) {
    this.exec = exec;
    this.cwd = cwd;
    this.on = on;
  }

  result(args, options = {}) {
    return this.exec("git", [...READ, ...args], { cwd: this.cwd, on: this.on, ...options });
  }

  async read(args, options = {}) {
    const output = await this.result(args, options);
    if (output.code !== 0) throw new Error(output.stderr.trim() || "Git command failed");
    return output.stdout;
  }

  async indexStatus() {
    // Read the index before status: the displayed staged list is then never
    // older than the fingerprint the commit box will compare against.
    const fingerprint = await this.fingerprint();
    const status = await this.read(["status", "--porcelain=v1", "-z", "--renames", "--untracked-files=all"]);
    return { fingerprint, status };
  }

  async snapshot(publish) {
    const [index, name, head, upstream] = await Promise.all([
      this.indexStatus(),
      this.result(["symbolic-ref", "--quiet", "--short", "HEAD"]),
      this.result(["rev-parse", "--verify", "HEAD"]),
      this.result(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]),
    ]);
    const snapshot = {
      ...parseStatus(index.status), fingerprint: index.fingerprint,
      statusTruncated: utf8Length(index.status) >= CAPTURE_LIMIT - 4096,
      branch: name.stdout.trim(), head: head.code === 0 ? head.stdout.trim() : null,
      upstream: upstream.code === 0 ? upstream.stdout.trim() : null,
      upstreamOid: null, ahead: 0, behind: 0, unpushed: [],
    };
    if (!snapshot.upstream || !snapshot.head) return snapshot;
    // The working tree is usable without walking upstream history. Mutation
    // callers omit publish and always await the complete snapshot.
    if (publish) await publish({ ...snapshot, trackingPending: true });
    const [oid, counts] = await Promise.all([
      this.resolve(snapshot.upstream).catch(() => null),
      this.result(["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]),
    ]);
    snapshot.upstreamOid = oid;
    if (!snapshot.upstreamOid) return snapshot;
    const range = snapshot.upstreamOid + '..' + snapshot.head;
    if (counts.code === 0) {
      const [ahead, behind] = counts.stdout.trim().split(/\s+/).map(Number);
      snapshot.ahead = ahead || 0;
      snapshot.behind = behind || 0;
    }
    if (snapshot.ahead) {
      snapshot.unpushed = parseChangedFiles(await this.read(["diff", ...DIFF, "--name-status", "-z", range, "--"]));
    }
    return snapshot;
  }

  async fingerprint() {
    // Tree OID: exact and tiny. write-tree fails while entries are unmerged;
    // the commit path refuses conflicts, so the raw fallback is only a display
    // fingerprint there.
    const tree = await this.result(["write-tree"]);
    if (tree.code === 0) return `tree:${tree.stdout.trim()}`;
    const diff = await this.result(["diff", "--cached", "--raw", "-z", "--no-abbrev", "--no-renames"]);
    if (diff.code === 0) return diff.stdout;
    return this.read(["ls-files", "-s", "-z"]);
  }

  async remotes() {
    return (await this.read(["remote"])).split(/\r?\n/).filter(Boolean);
  }

  async fetch(remotes = null) {
    const list = Array.isArray(remotes) ? [...new Set(remotes.filter(Boolean))] : remotes ? [remotes] : [];
    if (!list.length) return this.read(["fetch", "--prune", "--all"], { timeout: 300000 });
    let output = "";
    for (const remote of list) output += await this.read(["fetch", "--prune", remote], { timeout: 300000 });
    return output;
  }

  async refs() {
    const text = await this.read(["for-each-ref", "--format=%(refname)%09%(symref)", "refs/heads", "refs/remotes", "refs/tags"]);
    return text.split(/\r?\n/).filter(Boolean).flatMap(line => {
      const [value, symbolic] = line.split("\t");
      return symbolic ? [] : [{ name: value.replace(/^refs\/(heads|remotes|tags)\//, ""), value }];
    });
  }

  // Git emits NUL separators for paths and line numbers, even for unusual names.
  async searchText(query, limit, options = {}) {
    const patterns = (value, exclude) => (value ?? '').split(',').map(s => s.trim()).filter(Boolean)
      .map(pattern => ':(glob' + (exclude ? ',exclude' : '') + ')' + (pattern.includes('/') ? '' : '**/') + pattern);
    const args = [...READ.filter(arg => arg !== '--literal-pathspecs'), 'grep', '--untracked', '--no-color',
      '-I', '-n', '-z', '--column', options.regex ? '-E' : '-F'];
    if (!options.caseSensitive) args.push('-i');
    if (options.word) args.push('-w');
    args.push('-e', query, '--', ...patterns(options.include), ...patterns(options.exclude, true));
    const result = await this.exec('git', args, { cwd: this.cwd, on: this.on });
    if (result.code === 1) return [];
    if (result.code) throw Error(result.stderr.trim() || 'Repository search failed');
    const matches = [];
    const records = /([^\0]+)\0(\d+)\0(\d+)\0([^\n]*)\n/gy;
    const encoder = new TextEncoder(), decoder = new TextDecoder();
    let record;
    while (matches.length < limit && (record = records.exec(result.stdout))) {
      const [, path, number, column, text] = record;
      const start = decoder.decode(encoder.encode(text).subarray(0, Number(column) - 1)).length;
      matches.push({ path, lineNumber: Number(number), column: start + 1,
        snippet: text.slice(Math.max(0, start - 40), start + query.length + 80).trim() });
    }
    return matches;
  }

  async listFiles(timeout) {
    const files = await this.read(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"],
      timeout ? { timeout } : {});
    return [...new Set(files.split("\0").filter(Boolean))];
  }

  async resolve(ref) {
    if (!ref.trim()) throw new Error("Choose a Git reference");
    const result = await this.result(["rev-parse", "--verify", "--end-of-options", `${ref.trim()}^{commit}`]);
    if (result.code !== 0) throw new Error(`Unknown Git reference: ${ref}`);
    return result.stdout.trim();
  }

  async compare(baseRef, targetRef, commonAncestor, snapshot, checkpoint) {
    const workingBase = isWorkingTree(baseRef);
    const workingTarget = !targetRef.trim() || isWorkingTree(targetRef);
    if (workingBase && workingTarget) throw new Error("Choose a Git ref on the other side of Working Tree");
    if (workingBase || workingTarget) {
      const revision = await this.resolve(workingBase ? targetRef : baseRef);
      return this.compareWorkingTree(revision, workingBase, snapshot, checkpoint);
    }
    const base = await this.resolve(baseRef);
    const target = await this.resolve(targetRef);
    let from = base;
    if (commonAncestor) {
      const ancestor = await this.result(["merge-base", base, target]);
      if (ancestor.code !== 0) throw new Error("These references have no common ancestor");
      from = ancestor.stdout.trim();
    }
    const files = parseChangedFiles(await this.read(["diff", ...DIFF, "--name-status", "-z", from, target, "--"]));
    return { base: from, target, files };
  }

  // One metadata read per refresh, even when several reviewed files are off screen.
  async reviewStamps(paths) {
    const script = `
      const fs = require('node:fs');
      console.log(JSON.stringify(JSON.parse(fs.readFileSync(0, 'utf8')).map(path => {
        const stat = fs.lstatSync(path, { bigint: true, throwIfNoEntry: false });
        return stat ? [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : 'missing';
      })));
    `;
    const result = await this.exec('node', ['-e', script], { on: this.on, cwd: this.cwd, stdin: JSON.stringify(paths) });
    if (result.code) throw Error('Cannot verify reviewed files');
    return JSON.parse(result.stdout);
  }

  async checkpoint(revision) {
    const script = 'console.log(JSON.stringify((' + checkpointGit + ')()))';
    const result = await this.exec('node', ['-e', script, '--', ...(revision ? [revision] : [])],
      { on: this.on, cwd: this.cwd, timeout: 60000 });
    if (result.code) throw Error(result.stderr.trim() || 'Checkpoint unavailable');
    return JSON.parse(result.stdout);
  }

  async compareWorkingTree(revision, workingBase, snapshot, checkpoint) {
    if (revision === checkpoint && !workingBase) {
      const { changes, added } = await this.checkpoint(revision);
      const files = parseChangedFiles(changes);
      const newPaths = new Set(snapshot.changes.filter(file => file.untracked).map(file => file.path));
      for (const file of files) {
        if (newPaths.has(file.path)) Object.assign(file, { untracked: true, refExists: true });
      }
      for (const path of added.split('\0').filter(Boolean)) files.push({ status: 'A', path, untracked: true });
      return { base: revision, target: null, files };
    }
    const direction = workingBase ? ["-R"] : [];
    const files = parseChangedFiles(await this.read(["diff", ...DIFF, ...direction, "--name-status", "-z", revision, "--"]));
    const untracked = new Map(snapshot.changes.filter(file => file.untracked).map(file => [file.path, file]));
    for (const file of files) {
      // A path absent from the index can still exist on disk and in the selected ref.
      if (file.status === (workingBase ? "A" : "D") && untracked.has(file.path)) {
        Object.assign(file, { status: "M", untracked: true, refExists: true });
        untracked.delete(file.path);
      }
    }
    for (const file of untracked.values()) files.push({ ...file, status: workingBase ? "D" : "A" });
    return { base: workingBase ? null : revision, target: workingBase ? revision : null, files };
  }

  async patch(group, file, comparison, contextLines, options) {
    if (group === 'changes' && file.untracked && !comparison) {
      // Git normalizes the worktree bytes using the same attributes as add.
      // --no-index reports a difference with exit code 1.
      const result = await this.result(['diff', ...DIFF, '--no-index', '--', '/dev/null', './' + file.path], options);
      if (result.code !== 0 && (result.code !== 1 || !result.stdout))
        throw Error(result.stderr.trim() || 'Cannot compare the new file.');
      return result.stdout;
    }
    const endpoints = group === "staged" ? ["--cached"]
      : comparison?.base === null ? ["-R", comparison.target] : comparison ? [comparison.base, ...(comparison.target ? [comparison.target] : [])] : [];
    return this.read(["diff", ...DIFF, "--no-indent-heuristic", `--unified=${contextLines}`, ...endpoints, "--", ...filePaths(file)], options);
  }

  unpushedPatch(file, upstream, contextLines = 3, options) {
    return this.read(["diff", ...DIFF, `--unified=${contextLines}`, `${upstream}..HEAD`, "--", ...filePaths(file)], options);
  }

  async history(limit = 200, path) {
    const result = await this.result(["log", "--no-show-signature", `--max-count=${limit}`, "--date=relative",
      "--format=%H%x1f%h%x1f%an%x1f%ar%x1f%D%x1f%s", ...(path ? ["--follow", "--", path] : [])]);
    if (result.code !== 0) {
      if (/does not have any commits/.test(result.stderr)) return [];
      throw new Error(result.stderr.trim() || "Cannot read history");
    }
    return result.stdout.split(/\r?\n/).filter(Boolean).map(line => {
      const [sha, short, author, age, refs, subject] = line.split("\x1f");
      return { sha, short, author, age, subject, refs: (refs ?? "").split(",").map(ref => ref.trim()).filter(Boolean) };
    });
  }

  async commitParent(sha) {
    const result = await this.result(["rev-parse", "--verify", `${sha}^`]);
    return result.code === 0 ? result.stdout.trim() : null;
  }

  async commitFiles(sha, parent) {
    const args = parent
      ? ["diff", ...DIFF, "--name-status", "-z", parent, sha, "--"]
      : ["diff-tree", "--root", "--no-commit-id", "-r", "--name-status", "-z", sha, "--"];
    return parseChangedFiles(await this.read(args));
  }

  commitPatch(sha, parent, file, contextLines = 3, options) {
    const paths = filePaths(file);
    return parent
      ? this.read(["diff", ...DIFF, `--unified=${contextLines}`, parent, sha, "--", ...paths], options)
      : this.read(["diff-tree", "-p", "--root", "--no-commit-id", "-r", ...DIFF, `--unified=${contextLines}`, sha, "--", ...paths], options);
  }

  async blob(revision, path) {
    const object = revision === "index" ? `:0:${path}` : `${revision}:${path}`;
    return this.read(["cat-file", "blob", object]);
  }

  async imageBlobId(revision, path) {
    if (revision !== "index" && !OBJECT_ID.test(revision)) throw new Error("Image revision is unavailable");
    const index = revision === "index";
    const output = await this.read(index ? ["ls-files", "--stage", "-z", "--", path]
      : ["ls-tree", "-z", "--full-tree", revision, "--", path]);
    for (const row of output.split("\0")) {
      const split = row.indexOf("\t");
      if (split < 0 || row.slice(split + 1) !== path) continue;
      const [mode, middle, last] = row.slice(0, split).split(" ");
      if (index && last !== "0") continue;
      if (mode !== "100644" && mode !== "100755") throw new Error("Not a regular image file in this Git version");
      const id = index ? middle : last;
      if (!OBJECT_ID.test(id)) throw new Error("Invalid Git image object");
      return id;
    }
    return null;
  }

  async readImageBlob(id, windows, signal) {
    if (!OBJECT_ID.test(id)) throw new Error("Invalid Git image object");
    // exec is a text channel. Bound the blob before converting it to base64.
    const result = windows
      ? await this.exec("powershell", ["-NoProfile", "-Command",
        `$ErrorActionPreference = 'Stop'; $env:GIT_NO_LAZY_FETCH = '1'; ` +
        `$git = (Get-Command git -CommandType Application | Select-Object -First 1).Source; ` +
        `$size = & $git --no-replace-objects cat-file -s ${id}; if ($LASTEXITCODE -ne 0) { exit 1 }; ` +
        `$size = [long]$size; if ($size -gt ${IMAGE_BLOB_LIMIT}) { exit 3 }; ` +
        `$start = [Diagnostics.ProcessStartInfo]::new($git, '--no-replace-objects cat-file blob ${id}'); ` +
        `$start.UseShellExecute = $false; $start.RedirectStandardOutput = $true; $p = [Diagnostics.Process]::Start($start); ` +
        `try { $reader = [IO.BinaryReader]::new($p.StandardOutput.BaseStream); $bytes = $reader.ReadBytes($size + 1); ` +
        `if ($bytes.Length -ne $size) { exit 1 }; $p.WaitForExit(); if ($p.ExitCode -ne 0) { exit 1 }; ` +
        `[Console]::WriteLine($size); [Console]::Write([Convert]::ToBase64String($bytes)) ` +
        `} finally { if (!$p.HasExited) { $p.Kill() }; $p.Dispose() }`], { cwd: this.cwd, on: this.on, signal })
      : await this.exec("sh", ["-c", 'export GIT_NO_LAZY_FETCH=1; size=$(git --no-replace-objects cat-file -s "$1") || exit 1; ' +
        '[ "$size" -le "$2" ] || exit 3; printf "%s\\n" "$size"; git --no-replace-objects cat-file blob "$1" | head -c "$((size + 1))" | base64',
        "git-image-blob", id, String(IMAGE_BLOB_LIMIT)], { cwd: this.cwd, on: this.on, signal });
    if (result.code === 3) throw new Error("Git image is larger than 5 MiB");
    const end = result.stdout.indexOf("\n");
    const header = result.stdout.slice(0, end).trim();
    const size = Number(header);
    if (result.code !== 0 || end < 0 || !/^\d+$/.test(header) || size > IMAGE_BLOB_LIMIT) {
      throw new Error("Cannot read the Git image object");
    }
    return { size, encoded: result.stdout.slice(end + 1) };
  }
}

return { WORKING_TREE: WORKING_TREE, isWorkingTree: isWorkingTree, parseStatus: parseStatus, parseChangedFiles: parseChangedFiles, filePaths: filePaths, GitRepository: GitRepository };
}
