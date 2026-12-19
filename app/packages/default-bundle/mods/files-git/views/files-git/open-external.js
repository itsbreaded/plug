export default function create(plugBindings) {
const exec = plugBindings.actions.exec;
const notify = plugBindings.actions.notify;
const window = plugBindings.actions.window;

const pathIsContained = plugBindings.fileAccess.pathIsContained;

const psLiteral = plugBindings.psQuote.psLiteral;


function workingExternalKind(path) {
  if (/\.(html?|xhtml)$/i.test(path)) return "html";
  if (/\.pdf$/i.test(path)) return "pdf";
  if (/\.(aac|aiff?|alac|flac|m4a|mid|midi|mp3|oga|ogg|opus|wav|wma)$/i.test(path)) return "audio";
  if (/\.(avi|m4v|mkv|mov|mp4|mpe?g|ogv|webm|wmv)$/i.test(path)) return "video";
  if (/\.(7z|bz2|gz|rar|tar|tbz2?|tgz|txz|xz|zip|zst)$/i.test(path)) return "archive";
  return null;
}

async function launch(command, args) {
  const result = await exec(command, args);
  if (result.code !== 0) throw new Error(result.stderr.trim() || "The target is unavailable or unsafe to open.");
}

async function openExternal(url) {
  if (!/^(https?:\/\/[^/\s]|mailto:[^\s])/i.test(url) || /[\u0000-\u001f\u007f]/.test(url)) return false;
  const platform = window()?.platform;
  try {
    if (platform === "windows") {
      await launch("powershell", ["-NoProfile", "-Command", `Start-Process -FilePath ${psLiteral(url)} -ErrorAction Stop`]);
    } else {
      await launch(platform === "macos" ? "open" : "xdg-open", [url]);
    }
    return true;
  } catch (error) {
    notify({ title: "Could not open the link", body: String(error), level: "error" });
    return false;
  }
}

function localPath(path, windows) {
  if (windows ? !/^[A-Za-z]:[\\/]/.test(path) : !path.startsWith("/")) return false;
  const parts = windows ? path.slice(3).split(/[\\/]/) : path.slice(1).split("/");
  return parts.every(part => part && part !== "." && part !== ".." && !/[\u0000-\u001f\u007f]/.test(part)
    && (!windows || (!/[<>:"|?*]|[ .]$/.test(part)
      && !/^(?:aux|con|nul|prn|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(part))));
}

// Treat regular files as documents only when both suffix and (on Unix) MIME
// agree. Never pass an executable, shortcut or unknown file to a file handler.
const UNIX_OPEN = `
p=$1
while [ -n "$p" ]; do
  [ ! -L "$p" ] || exit 1
  p=\${p%/*}
done
[ -f "$1" ] || exit 1
if [ "$2" = reveal ]; then
  if [ "$3" = macos ]; then exec open -R "$1"; fi
  p=\${1%/*}
  exec xdg-open "\${p:-/}"
fi
[ ! -x "$1" ] || exit 1
mime=$(file -b --mime-type "$1") || exit 1
case "$2:$mime" in
  html:text/html|html:application/xhtml+xml|html:application/xml|html:text/xml) ;;
  pdf:application/pdf|audio:audio/*|video:video/*|audio:application/ogg|video:application/mp4|video:application/ogg) ;;
  archive:application/zip|archive:application/x-zip*|archive:application/gzip|archive:application/x-gzip|archive:application/x-7z-compressed|archive:application/x-tar|archive:application/x-bzip*|archive:application/x-xz|archive:application/zstd|archive:application/x-zstd|archive:application/vnd.rar|archive:application/x-rar*) ;;
  *) exit 1 ;;
esac
if [ "$3" = macos ]; then exec open "$1"; fi
exec xdg-open "$1"`;

async function openWorkingExternal(path, { root, on }, action) {
  const platform = window()?.platform;
  const windows = platform === "windows";
  const kind = workingExternalKind(path);
  try {
    if (on || !localPath(path, windows) || !await pathIsContained(path, root, on)
      || (action !== "reveal" && (kind === "html" ? action !== "browser" : !kind || action !== "open"))) {
      throw new Error("Only supported local files within the opened folder can be opened.");
    }
    if (windows) {
      const target = psLiteral(path.replace(/\//g, "\\"));
      const perform = action === "reveal"
        ? '& (Join-Path $env:WINDIR "explorer.exe") $item.DirectoryName'
        : "Invoke-Item -LiteralPath $item.FullName -ErrorAction Stop";
      await launch("powershell", ["-NoProfile", "-Command",
        `$p = ${target}; $item = Get-Item -LiteralPath $p -Force -ErrorAction Stop; ` +
        `if ($item -isnot [IO.FileInfo] -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) ` +
        `-or [IO.DriveInfo]::new([IO.Path]::GetPathRoot($p)).DriveType -eq [IO.DriveType]::Network) { exit 1 }; ` +
        `for ($dir = $item.Directory; $dir; $dir = $dir.Parent) { ` +
        `if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 } }; ${perform}`]);
    } else {
      await launch("sh", ["-c", UNIX_OPEN, "open-working-file", path, action === "reveal" ? action : kind, platform ?? "linux"]);
    }
    return true;
  } catch (error) {
    notify({ title: "Could not open the working file", body: String(error), level: "error" });
    return false;
  }
}

return { workingExternalKind: workingExternalKind, openExternal: openExternal, openWorkingExternal: openWorkingExternal };
}
