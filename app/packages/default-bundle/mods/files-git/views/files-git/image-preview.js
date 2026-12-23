import { imageSurface } from './image-surface.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const randomUUID = plugBindings.crypto.randomUUID;

  const fs = plugBindings.fs;

  const appHome = plugBindings.actions.appHome;
  const exec = plugBindings.actions.exec;

  const window = plugBindings.actions.window;

  const containmentPrefixes = plugBindings.fileAccess.containmentPrefixes;
  const pathIsContained = plugBindings.fileAccess.pathIsContained;

  const imageExtension = plugBindings.imageFormat.imageExtension;
  const imageSize = plugBindings.imageFormat.imageSize;

  const psLiteral = plugBindings.psQuote.psLiteral;

  const message = plugBindings.widgets.message;

  const MIB = 1024 * 1024;
  const CACHE = 'image-preview';

  function extension(path) {
    const ext = imageExtension(path);
    if (!ext) throw new Error('Unsupported image format');
    return ext;
  }

  async function fileInfo(source, windows) {
    const result = windows
      ? await exec(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `$i = Get-Item -LiteralPath ${psLiteral(source)} -Force -ErrorAction SilentlyContinue; ` +
              `if ($i -and ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { 'link' } ` +
              `elseif ($i -is [IO.FileInfo]) { "$($i.Length)|$($i.LastWriteTimeUtc.Ticks)" } else { 'missing' }`,
          ],
        )
      : await exec(
          'sh',
          [
            '-c',
            'if [ -L "$1" ]; then echo link; elif [ ! -f "$1" ]; then echo missing; else ' +
              'stat -c "%s|%y|%i" "$1" 2>/dev/null || stat -f "%z|%m|%i" "$1"; fi',
            'image-info',
            source,
          ],
        );
    if (result.code !== 0) throw new Error('Cannot read the image');
    const stamp = result.stdout.trim();
    if (stamp === 'link') throw new Error('Refusing to preview a symbolic link');
    if (stamp === 'missing') throw new Error('Image file is missing or unavailable');
    const size = Number(stamp.split('|', 1)[0]);
    if (!stamp.includes('|') || !Number.isSafeInteger(size) || size < 0)
      throw new Error('Cannot read the image size');
    return { stamp, size };
  }

  async function copyFile(source, dest, size, windows) {
    // Read one extra byte for whole files to detect growth without an unbounded copy.
    const count = size + 1;
    const result = windows
      ? await exec(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `$ErrorActionPreference = 'Stop'; $reader = [IO.BinaryReader]::new([IO.File]::OpenRead(${psLiteral(source)})); ` +
              `try { $bytes = $reader.ReadBytes(${count}); ` +
              `if ($bytes.Length -ne ${size}) { exit 2 }; ` +
              `[IO.File]::WriteAllBytes(${psLiteral(dest)}, $bytes)` +
              ` } finally { $reader.Dispose() }`,
          ],
        )
      : await exec(
          'sh',
          [
            '-c',
            'head -c "$2" < "$1" > "$3"',
            'image-copy',
            source,
            String(count),
            dest,
          ],
        );
    if (result.code !== 0)
      throw new Error(
        result.code === 2 ? 'Image changed while it was being read' : 'Cannot read the image bytes',
      );
  }

  async function decodeCapturedImage(dest, encoded) {
    const input = `${dest}.b64`;
    try {
      await fs.writeFile(input, encoded);
      const result =
        window()?.platform === 'windows'
          ? await exec('powershell', [
              '-NoProfile',
              '-Command',
              `$ErrorActionPreference = 'Stop'; [IO.File]::WriteAllBytes(${psLiteral(dest)}, [Convert]::FromBase64String([IO.File]::ReadAllText(${psLiteral(input)})))`,
            ])
          : await exec('sh', [
              '-c',
              'base64 -d < "$1" > "$2" 2>/dev/null || base64 -D < "$1" > "$2"',
              'image-decode',
              input,
              dest,
            ]);
      if (result.code !== 0) throw new Error('Cannot decode the transferred image bytes');
    } finally {
      await fs.unlink(input).catch(() => {});
    }
  }

  async function pruneCache(dir, keep) {
    const windows = window()?.platform === 'windows';
    const result = windows
      ? await exec('powershell', [
          '-NoProfile',
          '-Command',
          `Get-ChildItem -LiteralPath ${psLiteral(dir)} -File | ForEach-Object { "$([long]([DateTimeOffset]$_.LastWriteTimeUtc).ToUnixTimeSeconds())|$($_.Length)|$($_.Name)" }`,
        ])
      : await exec('sh', [
          '-c',
          'for f in "$1"/*; do [ -f "$f" ] || continue; ' +
            't=$(stat -c "%Y|%s" "$f" 2>/dev/null || stat -f "%m|%z" "$f") || continue; ' +
            'printf "%s|%s\\n" "$t" "${f##*/}"; done',
          'image-cache',
          dir,
        ]);
    const files = result.stdout
      .split(/\r?\n/)
      .map((line) => line.split('|'))
      .filter(
        ([time, size, name]) =>
          /^\d+$/.test(time) &&
          /^\d+$/.test(size) &&
          /^[0-9a-f]+(?:-[0-9a-f]+)*\.(?:png|jpe?g|gif|bmp|webp|ico|svg)$/.test(name ?? ''),
      );
    files.sort((a, b) => Number(a[0]) - Number(b[0]));
    let bytes = files.reduce((total, [, size]) => total + Number(size), 0),
      count = files.length;
    const cutoff = Date.now() / 1000 - 7 * 24 * 60 * 60;
    for (const [time, size, name] of files) {
      if (name === keep || (Number(time) >= cutoff && count <= 200 && bytes <= 128 * MIB)) continue;
      try {
        await fs.unlink(`${dir}/${name}`);
      } catch {
        continue;
      }
      count--;
      bytes -= Number(size);
    }
  }

  function isWindowsPath(path, on) {
    return on ? /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path) : window()?.platform === 'windows';
  }

  async function loadRemoteImage(source, root, on, previous, consume, signal, windows) {
    const prefixes = root ? containmentPrefixes(source, root) : [];
    if (!prefixes) throw new Error('Refusing to read outside the preview folder');
    const home = appHome();
    const key = JSON.stringify([on, source]).slice(0, -1) + ',';
    const known =
      previous?.token?.startsWith(key) && (await fs.exists(`${home}/${previous.path}`)) ? previous : null;
    const stamp = known ? JSON.parse(known.token)[2] : '';
    const limit = 5 * MIB;
    // Containment, metadata, read and change detection run in one remote process.
    const result = !windows ? await exec('sh', ['-c', [
      'path=$1; known=$2; limit=$3; shift 3',
      'safe() { for p in "$@"; do [ ! -L "$p" ] || exit 3; done; [ ! -L "$path" ] || exit 3; [ -f "$path" ] || exit 4; }',
      'stamp() { stat -c "%s|%y|%i" "$path" 2>/dev/null || stat -f "%z|%m|%i" "$path"; }',
      'safe "$@"; before=$(stamp) || exit 4; size=${before%%|*}',
      '[ "$size" -le "$limit" ] || exit 5',
      'if [ "$before" = "$known" ]; then printf "%s" "$before"; exit 0; fi',
      'printf "%s\\n" "$before"; head -c "$((size+1))" < "$path" | base64 || exit 2',
      'safe "$@"; [ "$before" = "$(stamp)" ] || exit 2',
    ].join('\n'), 'preview-image', source, stamp, String(limit), ...prefixes], { on, signal, timeout: 120_000 }) : await exec(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `$ErrorActionPreference = 'Stop'; $path = ${psLiteral(source)}; ` +
          `function Safe-Prefixes { foreach ($p in @(${prefixes.map(psLiteral).join(',')})) { ` +
          `$i = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue; if ($i.LinkType) { exit 3 } } }; ` +
          `function Get-Image { $i = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue; ` +
          `if ($i -isnot [IO.FileInfo]) { exit 4 }; if ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 3 }; $i }; ` +
          `function Get-Stamp($i) { "$($i.Length)|$($i.LastWriteTimeUtc.Ticks)" }; ` +
          `Safe-Prefixes; $file = Get-Image; $size = $file.Length; $stamp = Get-Stamp $file; ` +
          `if ($size -gt ${limit}) { exit 5 }; if ($stamp -eq ${psLiteral(stamp)}) { [Console]::Write($stamp); exit 0 }; ` +
          `$reader = [IO.BinaryReader]::new([IO.File]::OpenRead($path)); ` +
          `try { $bytes = $reader.ReadBytes($size + 1) } finally { $reader.Dispose() }; ` +
          `Safe-Prefixes; if ($bytes.Length -ne $size -or (Get-Stamp (Get-Image)) -ne $stamp) { exit 2 }; ` +
          `[Console]::WriteLine($stamp); [Console]::Write([Convert]::ToBase64String($bytes))`,
      ],
      { on, timeout: 120_000, signal },
    );
    signal?.throwIfAborted();
    if (result.code === 2) throw new Error('Image changed while it was being read. Try again.');
    if (result.code === 3) throw new Error('Refusing to preview an image through a symbolic link');
    if (result.code === 4) throw new Error('Image file is missing or unavailable');
    if (result.code === 5) throw new Error('Image is larger than 5 MiB (remote preview limit)');
    if (result.code !== 0) throw new Error('Cannot read the image bytes');
    if (known && result.stdout === stamp) return known;
    const newline = result.stdout.indexOf('\n');
    const nextStamp = newline < 0 ? '' : result.stdout.slice(0, newline).trimEnd();
    const size = Number(nextStamp.split('|', 1)[0]);
    if (!(windows ? /^\d+\|\d+$/ : /^\d+\|[^|]+\|\d+$/).test(nextStamp) || size > limit) throw new Error('Cannot read the image size');
    return cacheImage(
      source,
      JSON.stringify([on, source, nextStamp]),
      known,
      async (dest) => {
        await decodeCapturedImage(dest, result.stdout.slice(newline + 1));
        return size;
      },
      consume,
    );
  }

  async function loadWorkingImage(source, { root, on, signal }, previous, consume) {
    const windows = isWindowsPath(source, on);
    if (on) return loadRemoteImage(source, root, on, previous, consume, signal, windows);
    const withinRoot = () => !root || pathIsContained(source, root, on);
    if (!(await withinRoot()))
      throw new Error('Refusing to read outside the preview folder or through a symbolic link');
    const { stamp, size } = await fileInfo(source, windows);
    if (size > 16 * MIB) throw new Error('Image is larger than 16 MiB');
    const token = JSON.stringify([on, source, stamp]);
    return cacheImage(
      source,
      token,
      previous,
      async (dest) => {
        await copyFile(source, dest, size, windows);
        if (!(await withinRoot()) || (await fileInfo(source, windows)).stamp !== stamp) {
          throw new Error('Image changed while it was being read. Try again.');
        }
        return size;
      },
      consume,
    );
  }

  async function loadRevisionImage(path, revision, { root, on, repo, signal }, previous, consume) {
    const id = await repo.imageBlobId(revision, path);
    signal?.throwIfAborted();
    if (!id) throw Object.assign(new Error('Image is not present in this Git version'), { code: 'ENOENT' });
    const token = JSON.stringify([on, root, id, extension(path)]);
    return cacheImage(path, token, previous, async (dest) => {
      const { size, encoded } = await repo.readImageBlob(id, isWindowsPath(root, on), signal);
      await decodeCapturedImage(dest, encoded);
      return size;
    }, consume);
  }

  async function cacheImage(path, token, previous, materialize, consume) {
    const ext = extension(path);
    const home = appHome(),
      dir = `${home}/${CACHE}`;
    if (previous?.token === token && (await fs.exists(`${home}/${previous.path}`))) return previous;
    const id = randomUUID(),
      name = `${id}.${ext}`,
      dest = `${dir}/${name}`;

    await fs.mkdir(dir, { recursive: true });
    try {
      const size = await materialize(dest);
      const bytes = await fs.readFile(dest);
      if (bytes.length !== size) throw new Error('Image bytes were incomplete. Try again.');
      const { width, height } = imageSize(ext, bytes);
      if (consume) {
        await fs.unlink(dest);
        return consume(bytes);
      }
      await pruneCache(dir, name).catch(() => {});
      return { path: `${CACHE}/${name}`, token, width, height };
    } catch (error) {
      await fs.unlink(dest).catch(() => {});
      throw error;
    }
  }

  const R = plugBindings.ctx.React;
  const Picture = imageSurface(R);

  class ImageViewport {
    actual = false;
    revision = 0;
    controller = { current: null };

    setActual(actual) {
      this.actual = actual;
      this.revision++;
    }

    render(id, preview, palette) {
      if (!preview?.path) return message(preview?.error ?? 'Loading image...', palette);
      const { path, width, height } = preview;
      return UI.h(
        'div',
        {
          'data-files-id': id,
          style: { position: 'relative', flex: '1 1 0%', minWidth: 0, minHeight: 0, background: palette.canvas },
        },
        R.createElement(Picture, {
          key: path,
          src: plugBindings.imageUrl(path),
          width,
          height,
          label: 'Image preview',
          controller: this.controller,
          actual: this.actual,
          revision: this.revision,
        }),
      );
    }
  }

  return { loadWorkingImage, loadRevisionImage, ImageViewport };
}
