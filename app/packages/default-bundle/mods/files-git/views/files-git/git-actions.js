export default function create(plugBindings) {
const window = plugBindings.actions.window;

const filePaths = plugBindings.git.filePaths;

const psLiteral = plugBindings.psQuote.psLiteral;


// Write commands share the read-side hardening: literal pathspecs and no
// repo-configured fsmonitor process.
const WRITE = ["-c", "core.fsmonitor=false", "--literal-pathspecs"];
const CONFLICT_LINE = "^(<{7}|[|]{7}|={7}|>{7})([[:space:]]|$)";
const CONFLICT_LINE_PS = "^(<{7}|[|]{7}|={7}|>{7})(\\s|$)";

const psPath = psLiteral;

async function shell(repo, unix, windowsNow) {
  if (!repo.on && window()?.platform === "windows") return windowsNow();
  try {
    return await unix();
  } catch (error) {
    if (String(error).includes("cannot start sh: program not found")) return windowsNow();
    throw error;
  }
}

function copyIndex(repo, from, to) {
  return shell(repo,
    () => repo.exec("sh", ["-c", 'cp -- "$1" "$2"', "copy-index", from, to], { on: repo.on }),
    () => repo.exec("powershell", ["-NoProfile", "-Command",
      `Copy-Item -LiteralPath ${psPath(from)} -Destination ${psPath(to)} -Force`], { on: repo.on }));
}

async function fingerprintIndex(repo, root, index) {
  // A tree OID is exact and fixed-size; raw diff output is capped at 8 MiB and
  // would turn the commit guard into a prefix comparison on huge indexes.
  const result = await shell(repo,
    () => repo.exec("sh", ["-c",
      'GIT_INDEX_FILE="$1" git -C "$2" -c core.fsmonitor=false --no-optional-locks write-tree', "fingerprint", index, root], { on: repo.on }),
    () => repo.exec("powershell", ["-NoProfile", "-Command",
      `$env:GIT_INDEX_FILE = ${psPath(index)}; git -C ${psPath(root)} -c core.fsmonitor=false --no-optional-locks write-tree; exit $LASTEXITCODE`], { on: repo.on }));
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot read the temporary Git index");
  return `tree:${result.stdout.trim()}`;
}

// Scan the whole file, not readTextFile's 1 MiB window, for conflict markers.
async function hasConflictMarkers(repo, path) {
  const result = await shell(repo,
    () => repo.exec("sh", ["-c", 'grep -m1 -q -E "$2" -- "$1"; code=$?; [ "$code" -eq 1 ] && exit 0; [ "$code" -eq 0 ] && exit 1; exit 2',
      "conflict-markers", path, CONFLICT_LINE], { on: repo.on }),
    () => repo.exec("powershell", ["-NoProfile", "-Command",
      `$ErrorActionPreference = 'Stop'; try { $m = Select-String -LiteralPath ${psPath(path)} -Pattern ${psPath(CONFLICT_LINE_PS)} -List -ErrorAction Stop } catch { exit 2 }; if ($m) { exit 1 } else { exit 0 }`], { on: repo.on }));
  if (result.code === 0) return false;
  if (result.code === 1) return true;
  throw new Error(result.stderr.trim() || "Cannot verify conflict markers");
}

async function commitIndex(repo, root, index, message, amend, expectedHead) {
  const flag = amend ? "--amend " : "";
  const head = expectedHead ?? "";
  const result = await shell(repo,
    () => repo.exec("sh", ["-c",
      `head=$(git -C "$2" rev-parse --verify HEAD 2>/dev/null || true)\n[ "$head" = "$4" ] || exit 3\nGIT_INDEX_FILE="$1" git -C "$2" -c core.fsmonitor=false -c commit.gpgSign=false --no-optional-locks commit --no-gpg-sign ${flag}-m "$3"`,
      "commit-index", index, root, message, head], { on: repo.on }),
    () => repo.exec("powershell", ["-NoProfile", "-Command",
      `$head = (git -C ${psPath(root)} rev-parse --verify HEAD 2>$null | Out-String).Trim()\nif ($head -ne ${psPath(head)}) { exit 3 }\n$env:GIT_INDEX_FILE = ${psPath(index)}; git -C ${psPath(root)} -c core.fsmonitor=false -c commit.gpgSign=false --no-optional-locks commit --no-gpg-sign ${flag}-m ${psPath(message)}; exit $LASTEXITCODE`], { on: repo.on }));
  if (result.code === 3) throw new Error("The last commit changed. Review the refreshed history and try again.");
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || "Git could not create the commit");
  return result.stdout.trim();
}

async function removeIndex(repo, index) {
  try {
    const result = await shell(repo,
      () => repo.exec("sh", ["-c", 'rm -f -- "$1"', "remove-index", index], { on: repo.on }),
      () => repo.exec("powershell", ["-NoProfile", "-Command",
        `Remove-Item -LiteralPath ${psPath(index)} -Force -ErrorAction SilentlyContinue; if (Test-Path -LiteralPath ${psPath(index)}) { exit 1 }`], { on: repo.on }));
    if (result.code !== 0) console.log("files-git: could not remove temporary index", index, result.stderr.trim());
  } catch (error) {
    console.log("files-git: could not remove temporary index", index, String(error));
  }
}

// Revalidate the reviewed bytes immediately before sending the patch on stdin.
async function applySelection(repo, group, file, expected, patch, current) {
  if (file.untracked) {
    const listed = await repo.read(['ls-files', '-z', '--others', '--exclude-standard', '--', file.path]);
    if (listed !== file.path + '\0') throw Error('The new file changed or is now ignored. Refresh and try again.');
  }
  const raw = await repo.patch(group, file, null, 1_000_000);
  if (!current()) return;
  if (raw !== expected) throw Error("The diff changed. Refresh and select lines again.");
  const result = await repo.exec("git", [...WRITE, "apply", "--cached", "--whitespace=nowarn", "-"],
    { cwd: repo.cwd, on: repo.on, stdin: patch });
  if (result.code !== 0) throw Error(result.stderr.trim() || "Git could not stage this selection.");
}

async function changeStage(repo, group, file, snapshot, isCurrent, savedDraft = false) {
  const fresh = await repo.snapshot();
  if (!await isCurrent()) return false;
  const matching = fresh[group].find(item => item.path === file.path && (savedDraft || (item.oldPath === file.oldPath && item.status === file.status)));
  if (fresh.head !== snapshot.head || fresh.branch !== snapshot.branch || (!matching && !savedDraft)) {
    throw new Error("The file status or branch changed. Review the refreshed changes and try again.");
  }
  if (!matching) return false;
  const paths = filePaths(matching);
  const args = group === "changes" ? ["add", "-A", "--", ...paths]
    : fresh.head ? ["restore", "--staged", "--", ...paths] : ["rm", "--cached", "-f", "--", ...paths];
  const result = await repo.exec("git", [...WRITE, ...args], { cwd: repo.cwd, on: repo.on });
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Git could not update staging");
  return true;
}

function unchangedHead(current, expected) {
  return current.head === expected.head && current.branch === expected.branch;
}

function matchingFiles(files, candidates) {
  return candidates.map(file => files.find(item => item.path === file.path
    && (file.draftOnly || (item.status === file.status && item.oldPath === file.oldPath && item.untracked === file.untracked))));
}

function pathBatches(paths) {
  const batches = [];
  let batch = [], length = 0;
  for (const path of paths) {
    if (batch.length && (batch.length >= 100 || length + path.length > 8000)) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(path);
    length += path.length;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

async function changeStageMany(repo, group, files, snapshot, isCurrent) {
  const fresh = await repo.snapshot();
  if (!await isCurrent()) return false;
  if (!unchangedHead(fresh, snapshot)) throw new Error("The branch changed. Review the refreshed changes and try again.");
  const source = group === "staged" ? fresh.staged : fresh.changes;
  const matching = matchingFiles(source, files);
  if (matching.some(file => !file)) throw new Error("Some files changed status. Review the refreshed changes and try again.");
  const paths = [...new Set(matching.flatMap(filePaths))];
  for (const batch of pathBatches(paths)) {
    if (!await isCurrent()) return false;
    const args = group === "staged"
      ? fresh.head ? ["restore", "--staged", "--", ...batch] : ["rm", "--cached", "-f", "--", ...batch]
      : ["add", "-A", "--", ...batch];
    const result = await repo.exec("git", [...WRITE, ...args], { cwd: repo.cwd, on: repo.on });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Git could not update staging");
  }
  return true;
}

// Read only metadata, including for binary files and symlinks. A second edit
// often leaves the porcelain status unchanged. Never follow a link for this check.
async function discardStamp(repo, paths) {
  const script = [
    'const fs = require("node:fs");',
    'console.log(JSON.stringify(process.argv.slice(1).map(path => {',
    '  const info = fs.lstatSync(path, { bigint: true, throwIfNoEntry: false });',
    '  if (!info) return null;',
    '  if (info.isDirectory()) throw Error("Cannot discard a directory");',
    '  return [info.dev,info.ino,info.mode,info.ctimeNs,info.mtimeNs,info.size].join("/");',
    '})));',
  ].join("\n");
  const result = await repo.exec("node", ["-e", script, "--", ...paths], { cwd: repo.cwd, on: repo.on });
  if (result.code) throw Error(result.stderr.trim() || "Cannot verify the working file.");
  const stamps = JSON.parse(result.stdout);
  return new Map(paths.map((path, index) => [path, stamps[index]]));
}

async function discardChange(repo, { file, snapshot, stamps }, isCurrent) {
  const paths = filePaths(file);
  const indexed = new Set((await repo.read(["ls-files", "-z", "--", ...paths])).split("\0").filter(Boolean));
  const restore = paths.filter(path => indexed.has(path));
  const clean = paths.filter(path => !indexed.has(path));
  const verify = async (remaining) => {
    const fresh = await repo.snapshot();
    if (!isCurrent()) return false;
    if (!unchangedHead(fresh, snapshot) || fresh.fingerprint !== snapshot.fingerprint)
      throw Error("The branch or index changed. Review the refreshed changes and try again.");
    // Restoring a rename's source can change its status before the clean step.
    if (remaining === paths && !matchingFiles(fresh.changes, [file])[0])
      throw Error("The file changed status. Review the refreshed changes and try again.");
    const latest = await discardStamp(repo, remaining);
    if (!isCurrent()) return false;
    if (remaining.some(path => latest.get(path) !== stamps.get(path)))
      throw Error("The working file changed. Review it before discarding.");
    return true;
  };
  if (!await verify(paths)) return false;
  if (restore.length) {
    if (!isCurrent()) return false;
    const result = await repo.exec("git", [...WRITE, "restore", "--worktree", "--", ...restore], { cwd: repo.cwd, on: repo.on });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Git could not discard the working copy");
  }
  if (clean.length) {
    if (restore.length && !await verify(clean)) return false;
    if (!isCurrent()) return false;
    const result = await repo.exec("git", [...WRITE, "clean", "-f", "--", ...clean], { cwd: repo.cwd, on: repo.on });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Git could not remove the untracked file");
  }
  return true;
}

async function markResolved(repo, file, snapshot, isCurrent) {
  const fresh = await repo.snapshot();
  if (!await isCurrent()) return false;
  if (!fresh.conflicts.some(item => item.path === file.path)) throw new Error("This file is no longer conflicted.");
  if (!unchangedHead(fresh, snapshot)) throw new Error("The branch changed. Review the refreshed changes and try again.");
  const result = await repo.exec("git", [...WRITE, "add", "-A", "--", ...filePaths(file)], { cwd: repo.cwd, on: repo.on });
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Git could not mark the file resolved");
  return true;
}

async function commitStaged(repo, message, baseline, snapshot, isCurrent, amend = false, expectedHead = null) {
  const fresh = await repo.snapshot();
  if (!await isCurrent()) return false;
  if (fresh.conflicts.length) throw new Error("Resolve all merge conflicts before committing.");
  if (amend) {
    if (!fresh.head) throw new Error("There is no commit to amend.");
    if (expectedHead && fresh.head !== expectedHead) throw new Error("The last commit changed. Review the refreshed history and try again.");
  }
  if (!unchangedHead(fresh, snapshot)) throw new Error("The branch changed. Review the refreshed changes and try again.");
  if (!amend && !fresh.staged.length) throw new Error("There are no staged changes to commit.");
  if (typeof baseline !== "string") throw new Error("Open Commit again after the list refreshes.");
  const gitDirResult = await repo.result(["rev-parse", "--absolute-git-dir"]);
  if (gitDirResult.code !== 0) throw new Error(gitDirResult.stderr.trim() || "Cannot find the Git directory");
  const gitDir = gitDirResult.stdout.trim().replace(/[\\/]+$/, "");
  const index = `${gitDir}/index`;
  const temp = `${gitDir}/herdr-commit-${Date.now()}-${Math.random().toString(36).slice(2)}.index`;
  try {
    // Commit from a byte copy of the index: a concurrent writer can no longer
    // add staged content after the fingerprint check and before git commits.
    const copied = await copyIndex(repo, index, temp);
    if (copied.code !== 0) throw new Error(copied.stderr.trim() || "Cannot read the Git index");
    if (await fingerprintIndex(repo, repo.cwd, temp) !== baseline) {
      const error = new Error("The staged files changed. Review the refreshed changes and commit again.");
      error.stagedChanged = true;
      throw error;
    }
    const headNow = await repo.result(["rev-parse", "--verify", "HEAD"]);
    const headValue = headNow.code === 0 ? headNow.stdout.trim() : null;
    if (expectedHead !== headValue) throw new Error("The last commit changed. Review the refreshed history and try again.");
    // Amend keeps the original body/trailers when the subject was not changed;
    // the one-line input would otherwise silently discard them.
    let finalMessage = message;
    if (amend) {
      const previous = await repo.result(["log", "--no-show-signature", "-1", "--format=%B"]);
      if (previous.code === 0) {
        const original = previous.stdout.replace(/\r\n/g, "\n").replace(/\n+$/, "");
        const subject = original.split("\n", 1)[0].trim();
        if (subject && message.trim() === subject && original.includes("\n")) finalMessage = original;
      }
    }
    return await commitIndex(repo, repo.cwd, temp, finalMessage, amend, expectedHead);
  } finally {
    await removeIndex(repo, temp);
  }
}

return { discardStamp, applySelection, hasConflictMarkers: hasConflictMarkers, changeStage: changeStage, changeStageMany: changeStageMany, discardChange: discardChange, markResolved: markResolved, commitStaged: commitStaged };
}
