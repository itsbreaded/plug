export default function create(plugBindings) {
// Path rules shared by the panel. Windows and UNC paths compare and normalize
// without case; POSIX paths keep their case and treat backslashes as ordinary
// filename characters.

// Drive-letter and UNC paths (both separators).
function isWindowsPath(value) {
  return /^(?:[A-Za-z]:[\\/]|\\\\|\/\/)/.test(String(value ?? ""));
}

// Forward slashes and no trailing separator.
function slashPath(value) {
  return String(value ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

// Display/join form: drive and UNC paths lose their backslashes. Always a
// string: a folder can be unknown for a moment while a space loads, and a
// render must not throw on it.
function normalizePath(path) {
  return isWindowsPath(path) ? String(path).replace(/\\/g, "/") : String(path ?? "");
}

function joinPath(root, path) {
  const base = normalizePath(root);
  if (!base) return String(path ?? "");
  return `${base.replace(/\/$/, "")}/${path ?? ""}`;
}

// Comparison identity for a path. Windows and UNC paths fold case; POSIX paths
// keep it.
function pathKey(value) {
  const raw = String(value ?? "");
  if (isWindowsPath(raw)) return slashPath(raw).toLowerCase();
  return raw.replace(/\/+$/, "");
}

// True when `path` is `root` or below it, using the same identity rule.
function pathIsUnder(path, root) {
  const target = pathKey(path), base = pathKey(root);
  return !!base && (target === base || target.startsWith(`${base}/`));
}

// True when both names identify the same folder. `caseInsensitive` defaults to
// the Windows/UNC rule; callers that know the machine platform can override it.
function samePath(a, b, caseInsensitive = isWindowsPath(a) || isWindowsPath(b)) {
  const left = slashPath(a), right = slashPath(b);
  if (!left || !right) return false;
  return caseInsensitive ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function sameDirectoryPath(a, b) {
  return samePath(a, b);
}

function leafName(path) {
  const text = slashPath(path);
  const index = text.lastIndexOf("/");
  return index >= 0 ? text.slice(index + 1) || text : text;
}

// Split a path so the leaf (the part that matters) always stays visible.
function splitPath(path) {
  if (!path) return null;
  const normalized = String(path).replace(/\\/g, "/").replace(/\/+$/, "");
  const index = normalized.lastIndexOf("/");
  return index > 0 ? { parent: normalized.slice(0, index + 1), leaf: normalized.slice(index + 1) }
    : { parent: "", leaf: normalized };
}

// The folder to list and the prefix after it, for a path being typed.
function directoryParts(value) {
  const text = String(value).replace(/\\/g, "/");
  const slash = text.lastIndexOf("/");
  if (slash < 0) {
    if (/^[A-Za-z]:$/.test(text)) return { parent: `${text}/`, leaf: "" };
    return { parent: "", leaf: text };
  }
  return { parent: text.slice(0, slash + 1), leaf: text.slice(slash + 1) };
}

// The folder above `value`, or null at a filesystem root.
function parentDirectory(value) {
  const text = String(value).replace(/\\/g, "/").replace(/\/+$/, "");
  if (!text || /^[A-Za-z]:$/.test(text)) return null;
  const slash = text.lastIndexOf("/");
  if (slash < 0) return null;
  return slash === 0 ? "/" : text.slice(0, slash + 1);
}

return { isWindowsPath: isWindowsPath, slashPath: slashPath, normalizePath: normalizePath, joinPath: joinPath, pathKey: pathKey, pathIsUnder: pathIsUnder, samePath: samePath, sameDirectoryPath: sameDirectoryPath, leafName: leafName, splitPath: splitPath, directoryParts: directoryParts, parentDirectory: parentDirectory };
}
