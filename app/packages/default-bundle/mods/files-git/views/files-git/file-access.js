export default function create(plugBindings) {
const randomUUID = plugBindings.crypto.randomUUID;

const fs = plugBindings.fs;

const appHome = plugBindings.actions.appHome;
const exec = plugBindings.actions.exec;
const readTextFile = plugBindings.actions.readTextFile;
const window = plugBindings.actions.window;
const writeTextFile = plugBindings.actions.writeTextFile;

const isWindowsPath = plugBindings.module1.isWindowsPath;
const slashPath = plugBindings.module1.slashPath;

const psLiteral = plugBindings.module8.psLiteral;


const windowsPath = psLiteral;
const SAVE_TIMEOUT = 120000;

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

// Windows command-line quoting (CommandLineToArgvW): keeps a path with spaces
// as one argument for the hc command line built below.
function windowsArgument(value) {
  const text = String(value);
  if (text && !/[\s"]/.test(text)) return text;
  let out = '"', slashes = 0;
  for (const ch of text) {
    if (ch === "\\") { slashes++; continue; }
    if (ch === '"') { out += "\\".repeat(slashes * 2 + 1) + '"'; slashes = 0; continue; }
    if (slashes) { out += "\\".repeat(slashes); slashes = 0; }
    out += ch;
  }
  if (slashes) out += "\\".repeat(slashes * 2);
  return out + '"';
}

// The PowerShell command below carries only base64, so a path never needs
// PowerShell quoting (single quotes, `$` and smart quotes are all safe).
function utf8Base64(text) {
  const bytes = [];
  for (const ch of String(text ?? "")) {
    const code = ch.codePointAt(0);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | code >> 6, 0x80 | code & 0x3f);
    else if (code < 0x10000) bytes.push(0xe0 | code >> 12, 0x80 | code >> 6 & 0x3f, 0x80 | code & 0x3f);
    else bytes.push(0xf0 | code >> 18, 0x80 | code >> 12 & 0x3f, 0x80 | code >> 6 & 0x3f, 0x80 | code & 0x3f);
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index], b = bytes[index + 1], c = bytes[index + 2];
    out += alphabet[a >> 2]
      + alphabet[(a & 3) << 4 | (b ?? 0) >> 4]
      + (b === undefined ? "=" : alphabet[(b & 15) << 2 | (c ?? 0) >> 6])
      + (c === undefined ? "=" : alphabet[c & 63]);
  }
  return out;
}

// Stream the exact bytes to the file on its machine. `hc file write` goes
// through herdr-core's own write path (the same one writeTextFile uses there);
// a local file feeds it on stdin because exec has no stdin of its own. The
// temp copy is private to this save and unlinked once hc has finished; a
// timeout that outlives the local call can still finish the write remotely.
async function writeRemoteText(path, text, on) {
  const dir = `${appHome()}/save-tmp`;
  await fs.mkdir(dir, { recursive: true });
  const temp = `${dir}/herdr-save-${randomUUID()}.txt`;
  await writeTextFile(temp, text, null);
  try {
    const args = ["file", "write", "--on", on, path].map(windowsArgument).join(" ");
    const result = window()?.platform === "windows"
      ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        "$ErrorActionPreference = 'Stop'; "
        + `$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${utf8Base64(args)}')); `
        + `$source = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${utf8Base64(temp)}')); `
        + "$p = Start-Process -FilePath 'hc' -ArgumentList $text -RedirectStandardInput $source -NoNewWindow -Wait -PassThru; "
        + "exit $p.ExitCode"], { timeout: SAVE_TIMEOUT })
      : await exec("sh", ["-c", 'exec hc file write --on "$1" "$2" < "$3"', "herdr-save", on, path, temp], { timeout: SAVE_TIMEOUT });
    if (result.code !== 0) throw new Error(result.stderr.trim() || `Could not save ${path} on ${on}`);
  } finally {
    // Herdr's fs/promises module has no rm(); unlink is the file removal.
    try { await fs.unlink(temp); } catch {}
  }
}

// Write UTF-8 text only while the file still matches `expected` (null: absent),
// locally or on another machine. The remote form reads the current file and
// compares before writing; the destination has no compare-and-swap, so an edit
// landing between that read and `hc file write` is not detected.
async function writeWorkingFile(path, text, expected, on = null) {
  if (!on) {
    await writeTextFile(path, text, expected);
    return;
  }
  let current;
  try {
    current = await readTextFile(path, { on });
  } catch (error) {
    throw new Error(`Cannot read ${path} on ${on}: ${error}`);
  }
  if (current !== expected) {
    if (current === null) throw new Error("The file is gone from disk. Save again to recreate it.");
    if (expected === null) throw new Error("A file already exists at this path. Open it before saving.");
    throw new Error("The file changed on disk since it was read. Reload or compare the draft.");
  }
  await writeRemoteText(path, text, on);
}

return { containmentPrefixes: containmentPrefixes, pathIsContained: pathIsContained, fileExists: fileExists, findFolderFiles: findFolderFiles, writeWorkingFile: writeWorkingFile };
}
