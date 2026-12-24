import { listPickerBase } from '../../generated/bundled-ui.js';
import psQuote from './ps-quote.js';

export function directoryListing({ exec, window }) {
  const { psLiteral } = psQuote();
  return async function listDirectory(path, on, options = {}) {
    if (options.base) {
      return listPickerBase({
        cwd: options.cwd,
        run: (file, args) => exec(file, args, { on }),
        listRoot: async directory => ({
          directory, items: (await listDirectory(directory, on, { ...options, base:false })).map(entry => entry.name),
        }),
      });
    }
    const limit = options.limit ?? 500;
    const foldersOnly = options.foldersOnly === true;
    const windowsDirectory = async () => {
      const dir = foldersOnly
        ? '$true'
        : '($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ' +
          '($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0]))))))';
      const script =
        '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); ' +
        '& { param($p) @(Get-ChildItem -LiteralPath $p -Force ' +
        (foldersOnly ? '-Directory ' : '') +
        "-ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First " +
        (limit + 1) +
        ' | ForEach-Object { ' +
        '@{ name=$_.Name; dir=' +
        dir +
        ' } }) | ConvertTo-Json -Compress } ' +
        psLiteral(path);
      const result = await exec('powershell', ['-NoProfile', '-Command', script], { on });
      if (result.code !== 0) throw new Error(result.stderr.trim() || 'Cannot list this folder');
      const entries = JSON.parse(result.stdout || '[]');
      return Array.isArray(entries) ? entries : [entries];
    };
    if (on ? /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path) : window()?.platform === 'windows') return windowsDirectory();
    const filter = foldersOnly ? '[ -d "$p" ] || continue;' : 'if [ -d "$p" ]; then kind=d; else kind=f; fi;';
    const print = foldersOnly ? 'printf "d\\0%s\\0" "$name"' : 'printf "%s\\0%s\\0" "$kind" "$name"';
    const script =
      // A double leading slash can name a network path instead of the Unix root.
      'dir=${1%/}; n=0; for p in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; ' +
      filter +
      ' ' +
      print +
      '; n=$((n+1)); [ "$n" -gt ' +
      limit +
      ' ] && break; done; test -d "$1"';
    let result;
    try {
      result = await exec('sh', ['-c', script, 'files', path], { on });
    } catch (error) {
      if (on && String(error).includes('cannot start sh: program not found')) return windowsDirectory();
      throw error;
    }
    if (result.code !== 0) throw new Error(result.stderr.trim() || 'Cannot list this folder');
    const fields = result.stdout.split('\0'),
      entries = [];
    for (let i = 0; i + 1 < fields.length; i += 2) entries.push({ name: fields[i + 1], dir: fields[i] === 'd' });
    return entries;
  };
}
