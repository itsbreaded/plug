export default function create(plugBindings) {
const writeRemoteText = plugBindings.actions.writeRemoteText;
const exec = plugBindings.actions.exec;
const readTextFile = plugBindings.actions.readTextFile;
const window = plugBindings.actions.window;
const writeTextFile = plugBindings.actions.writeTextFile;

const isWindowsPath = plugBindings.paths.isWindowsPath;
const slashPath = plugBindings.paths.slashPath;

const psLiteral = plugBindings.psQuote.psLiteral;


const windowsPath = psLiteral;

async function onMachine(on, unix, windows) {
  if (!on && window()?.platform === "windows") return windows();
  try {
    return await unix();
  } catch (error) {
    if (on && String(error).includes("cannot start sh: program not found")) return windows();
    throw error;
  }
}

// Return all components beneath the trusted root, or null if the path escapes it.
function containmentPrefixes(path, root) {
  if (!root) return null;
  const base = slashPath(root);
  // Drive/UNC paths are case-insensitive; POSIX paths are not.
  const windowsShaped = isWindowsPath(base);
  // On POSIX a backslash is an ordinary filename character, so converting it
  // would check components that are not the real ones. Refuse such a path.
  if (!windowsShaped && String(path).includes("\\")) return null;
  const target = windowsShaped ? slashPath(path) : String(path).replace(/\/+$/, "");
  const fold = value => (windowsShaped ? value.toLowerCase() : value);
  if (fold(target) === fold(base)) return [];
  if (!fold(target).startsWith(`${fold(base)}/`)) return null;
  const parts = target.slice(base.length + 1).split("/");
  // Repository metadata can supply `..` or empty components; reject them.
  // Windows trims trailing spaces/dots, so compare trimmed components there.
  const checked = windowsShaped ? parts.map(part => part.replace(/[ .]+$/, "")) : parts;
  if (checked.some(part => !part || part === "." || part === "..")) return null;
  const prefixes = [];
  let current = windowsShaped ? String(root).replace(/[\\/]+$/, "") : String(root).replace(/\/+$/, "");
  for (const part of parts) {
    current = `${current}/${part}`;
    prefixes.push(current);
  }
  return prefixes;
}

// Verify none of the descendant components are links on the source machine.
async function pathIsContained(path, root, on = null) {
  const prefixes = containmentPrefixes(path, root);
  if (!prefixes?.length) return prefixes !== null;
  const windowsShaped = /^(?:[A-Za-z]:|\/\/|\\\\)/.test(root);
  if (!on && windowsShaped) {
    // Local saves and previews already use Node. Avoid a PowerShell startup on
    // every Explorer selection, and stop at the first junction or symlink.
    const script = 'const fs=require("node:fs"); for (const p of process.argv.slice(1)) ' +
      'if (fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink()) process.exit(1)';
    const checked = await exec("node", ["-e", script, "--", ...prefixes]);
    return checked.code === 0;
  }
  const shCheck = () => exec("sh", ["-c", 'for p in "$@"; do [ -L "$p" ] && exit 1; done; exit 0', "prefix-links", ...prefixes], { on });
  const powershellCheck = () => exec("powershell", ["-NoProfile", "-Command",
    `$bad = $false; foreach ($p in @(${prefixes.map(psLiteral).join(",")})) { ` +
    `$i = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue; if ($i -and $i.LinkType) { $bad = $true; break } }; ` +
    `if ($bad) { exit 1 } else { exit 0 }`], { on });
  if (on) {
    // Remote host platform is unknown. A Windows-shaped path needs the
    // junction-aware PowerShell check first; otherwise try sh, then PowerShell.
    // Any failure refuses.
    if (windowsShaped) {
      try {
        return (await powershellCheck()).code === 0;
      } catch {}
    }
    try {
      const result = await shCheck();
      if (result.code === 0 || result.code === 1) return result.code === 0;
    } catch {}
    try {
      return (await powershellCheck()).code === 0;
    } catch {
      return false;
    }
  }
  try {
    const result = window()?.platform === "windows" ? await powershellCheck() : await shCheck();
    return result.code === 0;
  } catch {
    return false;
  }
}
async function fileExists(path, on) {
  const result = await onMachine(on,
    () => exec("sh", ["-c", 'test -f "$1"', "file-exists", path], { on }),
    () => exec("powershell", ["-NoProfile", "-Command", `if (Test-Path -LiteralPath ${windowsPath(path)} -PathType Leaf) { exit 0 } else { exit 1 }`], { on }));
  return result.code === 0;
}

async function findFolderFiles(cwd, on, options = {}) {
  // A remote recursive listing can outlast a close machine's patience when the
  // connection goes through a jump host; local folders keep the short budget.
  const timeout = options.timeout ?? (on ? 45_000 : 10_000);
  const result = await onMachine(on,
    () => exec("sh", ["-c", "find . -name .git -prune -o -type f -print0"], { cwd, on, timeout }),
    () => exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); " +
      "$prefix = (Get-Location).Path.TrimEnd('\\').Length + 1; " +
      "Get-ChildItem -Force -File -Recurse -ErrorAction SilentlyContinue | " +
      "Where-Object { $_.FullName -notmatch '[\\/]+\\.git[\\/]' } | Select-Object -First 5001 | " +
      "ForEach-Object { [Console]::Write($_.FullName.Substring($prefix).Replace('\\','/') + [char]0) }"], { cwd, on, timeout }));
  if (result.code !== 0 && !result.stdout) throw new Error(result.stderr.trim() || "Unable to find files in this folder");
  return result.stdout.split("\0").filter(Boolean).map(path => path.replace(/^\.\//, ""));
}

// Write UTF-8 text only while the file still matches `expected` (null: absent),
// locally or on another machine. Preflight gives specific messages before
// transfer. The destination compares again immediately before publication.
async function writeWorkingFile(path, text, expected, on = null, { recreate = false } = {}) {
  const current = await readTextFile(path, { on });
  // Editor Save can recreate an already missing file. Never retry a failed
  // replacement as a create: the destination may be in the middle of rollback.
  if (current === null && recreate) expected = null;
  if (current !== expected) {
    if (current === null) throw new Error("The file is gone from disk.");
    if (expected === null) throw new Error("A file already exists at this path. Open it before saving.");
    throw new Error("The file changed on disk since it was read. Reload or compare the draft.");
  }
  if (on) await writeRemoteText(path, text, expected, on);
  else await writeTextFile(path, text, expected);
}

return { containmentPrefixes: containmentPrefixes, pathIsContained: pathIsContained, fileExists: fileExists, findFolderFiles: findFolderFiles, writeWorkingFile: writeWorkingFile };
}
