export default function create(plugBindings) {
const randomUUID = plugBindings.crypto.randomUUID;

const fs = plugBindings.fs;

const div = plugBindings.kit.div;
const image = plugBindings.kit.image;

const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;

const appHome = plugBindings.actions.appHome;
const exec = plugBindings.actions.exec;
const settings = plugBindings.actions.settings;
const window = plugBindings.actions.window;

const containmentPrefixes = plugBindings.module9.containmentPrefixes;
const pathIsContained = plugBindings.module9.pathIsContained;

const imageExtension = plugBindings.module14.imageExtension;
const imageSize = plugBindings.module14.imageSize;

const psLiteral = plugBindings.module8.psLiteral;

const message = plugBindings.module3.message;


const MIB = 1024 * 1024;
const CACHE = "image-preview";

function extension(path) {
  const ext = imageExtension(path);
  if (!ext) throw new Error("Unsupported image format");
  return ext;
}

async function fileInfo(source, on, windows) {
  const result = windows
    ? await exec("powershell", ["-NoProfile", "-Command",
      `$i = Get-Item -LiteralPath ${psLiteral(source)} -Force -ErrorAction SilentlyContinue; ` +
      `if ($i -and ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { 'link' } ` +
      `elseif ($i -is [IO.FileInfo]) { "$($i.Length)|$($i.LastWriteTimeUtc.Ticks)" } else { 'missing' }`], { on })
    : await exec("sh", ["-c",
      'if [ -L "$1" ]; then echo link; elif [ ! -f "$1" ]; then echo missing; else ' +
      'stat -c "%s|%y|%i" "$1" 2>/dev/null || stat -f "%z|%m|%i" "$1"; fi', "image-info", source], { on });
  if (result.code !== 0) throw new Error("Cannot read the image");
  const stamp = result.stdout.trim();
  if (stamp === "link") throw new Error("Refusing to preview a symbolic link");
  if (stamp === "missing") throw new Error("Image file is missing or unavailable");
  const size = Number(stamp.split("|", 1)[0]);
  if (!stamp.includes("|") || !Number.isSafeInteger(size) || size < 0) throw new Error("Cannot read the image size");
  return { stamp, size };
}

async function copyFile(source, dest, size, on, windows, offset = null) {
  // Read one extra byte for whole files to detect growth without an unbounded copy.
  const count = offset === null ? size + 1 : size;
  const result = windows
    ? await exec("powershell", ["-NoProfile", "-Command",
      `$ErrorActionPreference = 'Stop'; $reader = [IO.BinaryReader]::new([IO.File]::OpenRead(${psLiteral(source)})); ` +
      `try { ${offset === null ? "" : `$null = $reader.BaseStream.Seek(${offset}, [IO.SeekOrigin]::Begin); `}$bytes = $reader.ReadBytes(${count}); ` +
      `if ($bytes.Length -ne ${size}) { exit 2 }; ` +
      (on ? `[Console]::Write([Convert]::ToBase64String($bytes))` : `[IO.File]::WriteAllBytes(${psLiteral(dest)}, $bytes)`) +
      ` } finally { $reader.Dispose() }`], { on })
    : await exec("sh", ["-c", offset !== null ? 'tail -c "$4" < "$1" | head -c "$2" > "$3"'
      : on ? 'head -c "$2" < "$1" | base64' : 'head -c "$2" < "$1" > "$3"',
      "image-copy", source, String(count), dest, ...(offset === null ? [] : [`+${offset + 1}`])], { on });
  if (result.code !== 0) throw new Error(result.code === 2 ? "Image changed while it was being read" : "Cannot read the image bytes");
  if (on) await decodeCapturedImage(dest, result.stdout);
}

async function decodeCapturedImage(dest, encoded) {
  // Herdr's fs.writeFile accepts text but this runtime writes empty files for Uint8Array.
  const input = `${dest}.b64`;
  try {
    await fs.writeFile(input, encoded);
    const result = window()?.platform === "windows"
      ? await exec("powershell", ["-NoProfile", "-Command",
        `$ErrorActionPreference = 'Stop'; [IO.File]::WriteAllBytes(${psLiteral(dest)}, [Convert]::FromBase64String([IO.File]::ReadAllText(${psLiteral(input)})))`])
      : await exec("sh", ["-c", 'base64 -d < "$1" > "$2" 2>/dev/null || base64 -D < "$1" > "$2"', "image-decode", input, dest]);
    if (result.code !== 0) throw new Error("Cannot decode the transferred image bytes");
  } finally {
    await fs.unlink(input).catch(() => {});
  }
}

async function pruneCache(dir, keep) {
  const windows = window()?.platform === "windows";
  const result = windows
    ? await exec("powershell", ["-NoProfile", "-Command",
      `Get-ChildItem -LiteralPath ${psLiteral(dir)} -File | ForEach-Object { "$([long]([DateTimeOffset]$_.LastWriteTimeUtc).ToUnixTimeSeconds())|$($_.Length)|$($_.Name)" }`])
    : await exec("sh", ["-c", 'for f in "$1"/*; do [ -f "$f" ] || continue; ' +
      't=$(stat -c "%Y|%s" "$f" 2>/dev/null || stat -f "%m|%z" "$f") || continue; ' +
      'printf "%s|%s\\n" "$t" "${f##*/}"; done', "image-cache", dir]);
  const files = result.stdout.split(/\r?\n/).map(line => line.split("|")).filter(([time, size, name]) =>
    /^\d+$/.test(time) && /^\d+$/.test(size) && /^[0-9a-f]+(?:-[0-9a-f]+)*\.(?:png|jpe?g|gif|bmp|webp|ico|svg)$/.test(name ?? ""));
  files.sort((a, b) => Number(a[0]) - Number(b[0]));
  let bytes = files.reduce((total, [, size]) => total + Number(size), 0), count = files.length;
  const cutoff = Date.now() / 1000 - 7 * 24 * 60 * 60;
  for (const [time, size, name] of files) {
    if (name === keep || (Number(time) >= cutoff && count <= 200 && bytes <= 128 * MIB)) continue;
    try { await fs.unlink(`${dir}/${name}`); } catch { continue; }
    count--;
    bytes -= Number(size);
  }
}

function isWindowsPath(path, on) {
  return on ? /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path) : window()?.platform === "windows";
}

async function loadRemoteWindowsImage(source, root, on, previous) {
  const prefixes = root ? containmentPrefixes(source, root) : [];
  if (!prefixes) throw new Error("Refusing to read outside the preview folder");
  const home = appHome();
  const key = JSON.stringify([on, source]).slice(0, -1) + ",";
  const known = previous?.token?.startsWith(key) && await fs.exists(`${home}/${previous.path}`) ? previous : null;
  const stamp = known ? JSON.parse(known.token)[2] : "";
  const limit = 5 * MIB;
  // Containment, metadata, read and change detection run in one remote process.
  const result = await exec("powershell", ["-NoProfile", "-Command",
    `$ErrorActionPreference = 'Stop'; $path = ${psLiteral(source)}; ` +
    `function Safe-Prefixes { foreach ($p in @(${prefixes.map(psLiteral).join(",")})) { ` +
    `$i = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue; if ($i.LinkType) { exit 3 } } }; ` +
    `function Get-Image { $i = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue; ` +
    `if ($i -isnot [IO.FileInfo]) { exit 4 }; if ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 3 }; $i }; ` +
    `function Get-Stamp($i) { "$($i.Length)|$($i.LastWriteTimeUtc.Ticks)" }; ` +
    `Safe-Prefixes; $file = Get-Image; $size = $file.Length; $stamp = Get-Stamp $file; ` +
    `if ($size -gt ${limit}) { exit 5 }; if ($stamp -eq ${psLiteral(stamp)}) { [Console]::Write($stamp); exit 0 }; ` +
    `$reader = [IO.BinaryReader]::new([IO.File]::OpenRead($path)); ` +
    `try { $bytes = $reader.ReadBytes($size + 1) } finally { $reader.Dispose() }; ` +
    `Safe-Prefixes; if ($bytes.Length -ne $size -or (Get-Stamp (Get-Image)) -ne $stamp) { exit 2 }; ` +
    `[Console]::WriteLine($stamp); [Console]::Write([Convert]::ToBase64String($bytes))`], { on, timeout: 120_000 });
  if (result.code === 2) throw new Error("Image changed while it was being read. Try again.");
  if (result.code === 3) throw new Error("Refusing to preview an image through a symbolic link");
  if (result.code === 4) throw new Error("Image file is missing or unavailable");
  if (result.code === 5) throw new Error("Image is larger than 5 MiB (remote preview limit)");
  if (result.code !== 0) throw new Error("Cannot read the image bytes");
  if (known && result.stdout === stamp) return known;
  const newline = result.stdout.indexOf("\n");
  const nextStamp = newline < 0 ? "" : result.stdout.slice(0, newline).trimEnd();
  const size = Number(nextStamp.split("|", 1)[0]);
  if (!/^\d+\|\d+$/.test(nextStamp) || size > limit) throw new Error("Cannot read the image size");
  return cacheImage(source, JSON.stringify([on, source, nextStamp]), known, async dest => {
    await decodeCapturedImage(dest, result.stdout.slice(newline + 1));
    return size;
  });
}

async function loadWorkingImage(source, { root, on }, previous) {
  const windows = isWindowsPath(source, on);
  if (on && windows) return loadRemoteWindowsImage(source, root, on, previous);
  const withinRoot = () => !root || pathIsContained(source, root, on);
  if (!await withinRoot()) throw new Error("Refusing to read outside the preview folder or through a symbolic link");
  const { stamp, size } = await fileInfo(source, on, windows);
  // Remote exec returns text capped at 8 MiB; 5 MiB fits after base64 encoding.
  const limit = on ? 5 : 16;
  if (size > limit * MIB) throw new Error(`Image is larger than ${limit} MiB${on ? " (remote preview limit)" : ""}`);
  const token = JSON.stringify([on, source, stamp]);
  return cacheImage(source, token, previous, async dest => {
    await copyFile(source, dest, size, on, windows);
    if (!await withinRoot() || (await fileInfo(source, on, windows)).stamp !== stamp) {
      throw new Error("Image changed while it was being read. Try again.");
    }
    return size;
  });
}

async function loadRevisionImage(path, revision, { root, on, repo }, previous) {
  const ext = extension(path);
  const id = await repo.imageBlobId(revision, path);
  if (!id) throw Object.assign(new Error("Image is not present in this Git version"), { code: "ENOENT" });
  const token = JSON.stringify([on, root, id, ext]);
  return cacheImage(path, token, previous, async dest => {
    const { size, encoded } = await repo.readImageBlob(id, isWindowsPath(root, on));
    await decodeCapturedImage(dest, encoded);
    return size;
  });
}

async function cacheImage(path, token, previous, materialize) {
  const ext = extension(path);
  const home = appHome(), dir = `${home}/${CACHE}`;
  if (previous?.token === token && await fs.exists(`${home}/${previous.path}`)) return previous;
  const id = randomUUID(), name = `${id}.${ext}`, dest = `${dir}/${name}`;
  let asset = name;
  await fs.mkdir(dir, { recursive: true });
  try {
    const size = await materialize(dest);
    const bytes = await fs.readFile(dest);
    if (bytes.length !== size) throw new Error("Image bytes were incomplete. Try again.");
    const { width, height, embeddedPng } = imageSize(ext, bytes);
    if (embeddedPng) {
      asset = `${id}.png`;
      await copyFile(dest, `${dir}/${asset}`, embeddedPng.length, null, window()?.platform === "windows",
        embeddedPng.byteOffset - bytes.byteOffset);
      await fs.unlink(dest).catch(() => {});
    }
    await pruneCache(dir, asset).catch(() => {});
    return { path: `${CACHE}/${asset}`, token, width, height };
  } catch (error) {
    await fs.unlink(dest).catch(() => {});
    if (asset !== name) await fs.unlink(`${dir}/${asset}`).catch(() => {});
    throw error;
  }
}

class ImageViewport {
  scroll = null;

  get actual() {
    return this.scroll !== null;
  }

  setActual(actual) {
    if (actual) this.scroll ??= ScrollHandle.new();
    else this.scroll = null;
  }

  render(id, preview, palette) {
    if (!preview?.path) return message(preview?.error ?? "Loading image…", palette);
    const { path, width, height } = preview;
    const actual = this.actual;
    const size = this.size;
    const scale = actual ? 1 : size ? Math.max(0, Math.min(1, (size.width - 16) / width, (size.height - 16) / height)) : 0;
    const viewport = div().id(id).relative().flex_1().min_w(0).min_h(0).bg(palette.canvas)
      .on_size_change((size, cx) => {
        const zoom = settings().zoom || 1;
        const width = Math.round(size.width / zoom), height = Math.round(size.height / zoom);
        if (this.size?.width === width && this.size.height === height) return;
        this.size = { width, height };
        cx.notify();
      });
    if (scale <= 0) return viewport;
    const picture = image(path).w(width * scale).h(height * scale).flex_none();
    if (!actual) return viewport.child(div().absolute().inset_0().flex().items_center().justify_center().child(picture));
    const area = `${id}-actual`;
    return viewport
      .child(div().id(area).absolute().inset_0().overflow_scroll().track_scroll(this.scroll).p(8).child(picture))
      .child(Scrollbar.new(area).mode("always").absolute().inset_0().viewport_from_layout());
  }
}

return { loadWorkingImage: loadWorkingImage, loadRevisionImage: loadRevisionImage, ImageViewport: ImageViewport };
}
