// These functions run in Node via PluginHost. No source modules are executed here.
function discover(fs, path, selected) {
  const dir = fs.realpathSync(selected);
  const isDir = (p) => fs.existsSync(p) && fs.lstatSync(p).isDirectory();
  const root = isDir(path.join(dir, 'mods')) ? dir : path.dirname(dir);
  const mods = root === dir ? path.join(dir, 'mods') : dir;
  const list = (folder, suffix) =>
    !isDir(folder)
      ? []
      : fs
          .readdirSync(folder, { withFileTypes: true })
          .filter((e) =>
            suffix
              ? e.isFile() && e.name.endsWith(suffix)
              : e.isDirectory() &&
                ['mod.json', 'main.js'].every((f) => fs.existsSync(path.join(folder, e.name, f))),
          )
          .map((e) => (suffix ? e.name.slice(0, -suffix.length) : e.name))
          .sort();
  return {
    root,
    mods,
    plugin: list(mods),
    layout: list(path.join(root, 'layouts'), '.json'),
    theme: list(path.join(root, 'themes'), '.json'),
  };
}
export async function catalog(host, dir) {
  const result = await host.run('node', [
    '-e',
    'console.log(JSON.stringify((' +
      discover.toString() +
      ')(require("fs"),require("path"),process.argv[1])))',
    dir,
  ]);
  if (result.code) throw Error('Choose a readable Herdr profile or mods directory.');
  return JSON.parse(result.stdout);
}
export function publish(fs, path, { userHome, token, source, id, title, files, packages, assets = [] }) {
  // Only the active profile can contain this freshly saved plugin setting.
  // An isolated app reports its profile as userHome. A custom installation
  // may instead use PLUG_HOME. Never infer trust from the directory shape.
  const candidates = [userHome, process.env.PLUG_HOME, userHome && path.join(userHome, '.config', 'plug')];
  const home = candidates.find((dir) => {
    if (!dir || !token) return false;
    try {
      const settings = JSON.parse(
        fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').replace(/^\uFEFF/, ''),
      );
      return (
        settings.pluginSettings?.['mod-compat']?.importToken === token &&
        fs.lstatSync(path.join(dir, 'data')).isDirectory()
      );
    } catch {
      return false;
    }
  });
  if (!home) throw Error('Cannot verify the active Plug user profile. No files imported.');
  if (!/^imported-[a-z0-9_-]+$/.test(id)) throw Error('Invalid import name');
  const target = fs.realpathSync(home);
  if (
    ['bundled', 'default-bundle'].includes(path.basename(target).toLowerCase()) ||
    (fs.existsSync(path.join(target, 'mods', 'mod-compat', 'mod.json')) &&
      fs.existsSync(path.join(target, 'layouts', 'default.js')))
  )
    throw Error('Cannot import into bundled files.');
  const within = (parent, p) => {
    const rel = path.relative(parent, p);
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
  };
  const roots = ['mods', 'themes', 'layouts'];
  for (const area of roots) {
    const p = path.join(target, area);
    if (!fs.existsSync(p) || !fs.lstatSync(p).isDirectory())
      throw Error('Expected separate user folders for plugins, themes and layouts.');
    if (
      [source.mods, path.join(source.root, 'layouts'), path.join(source.root, 'themes')].some(
        (s) => within(s, p) || within(p, s),
      )
    )
      throw Error('Choose a separate Plug profile. The source is read only.');
  }
  const dir = path.join(target, 'mods', id),
    owned = [],
    created = [];
  function mkdir(p) {
    if (created.includes(p)) return;
    if (p !== dir) mkdir(path.dirname(p));
    fs.mkdirSync(p);
    created.push(p);
  }
  function create(file, data) {
    const fd = fs.openSync(file, 'wx');
    owned.push(file);
    try {
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
  }
  function copy(p, relative) {
    if (!fs.existsSync(p) || !fs.lstatSync(p).isDirectory()) return;
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      if (!/^[\w-][\w.-]*$/.test(entry.name)) continue;
      const file = path.join(p, entry.name),
        out = path.join(relative, entry.name);
      if (entry.isDirectory()) copy(file, out);
      else if (entry.isFile() && /\.(svg|png|mp3)$/i.test(file)) {
        mkdir(path.dirname(out));
        create(out, fs.readFileSync(file));
      }
    }
  }
  try {
    for (const [file, data] of Object.entries(files)) {
      if (file === 'mod.json' || file.includes('/../') || !within(dir, path.resolve(dir, file)))
        throw Error('Invalid output path');
      if (file === 'layout' || file === 'theme') continue;
      const out = path.resolve(dir, file);
      mkdir(path.dirname(out));
      create(out, data);
    }
    if (packages.length) {
      for (const name of new Set([...packages, ...assets]))
        copy(path.join(source.mods, name), path.join(dir, 'assets', 'mods', name));
      for (const area of ['frame', 'icons'])
        copy(path.join(source.root, area), path.join(dir, 'assets', area));
    }
    // Resume scans use the same package-local kit from both Tabs and the dialog.
    // Only copy the published inputs. Never include records, caches or user config.
    if (packages.includes('multiagent-session-resume')) {
      const base = path.join(source.mods, 'multiagent-session-resume', 'kit');
      const kit = path.join(dir, 'assets', 'mods', 'multiagent-session-resume', 'kit');
      for (const file of [
        'manifest.json',
        'install.ps1',
        'install.py',
        'src/hook.ps1',
        'src/resume.ps1',
        'src/session_resume.py',
        'src/shell-init.sh',
        'src/omp-hook.ts',
        'src/pi-hook.ts',
      ]) {
        const input = path.join(base, file);
        if (!fs.existsSync(input)) continue;
        if (!fs.lstatSync(input).isFile() || !within(base, fs.realpathSync(input)))
          throw Error('Expected a local Session Resume kit file.');
        const output = path.join(kit, file);
        mkdir(path.dirname(output));
        create(output, fs.readFileSync(input));
      }
      create(
        path.join(dir, 'resume-path.js'),
        'export default ' + JSON.stringify(path.join(dir, 'assets')) + ';\n',
      );
    }
    // Publish discovery files last. Never truncate existing user work.
    if (files.theme) create(path.join(target, 'themes', id + '.json'), files.theme);
    if (files.layout) create(path.join(target, 'layouts', id + '.js'), files.layout);
    if (packages.length)
      create(
        path.join(dir, 'mod.json'),
        JSON.stringify({ id, title: files.layout ? id + ' views' : title, enabledByDefault: false }, null, 2),
      );
  } catch (e) {
    for (const f of owned.reverse())
      try {
        fs.unlinkSync(f);
      } catch {}
    for (const p of created.reverse())
      try {
        fs.rmdirSync(p);
      } catch {}
    throw e.code === 'EEXIST' ? Error('An import with this name already exists. Your files were kept.') : e;
  }
}
export async function install(host, plan) {
  const script =
    'const fs=require("fs");try{(' +
    publish.toString() +
    ')(fs,require("path"),JSON.parse(fs.readFileSync(0,"utf8")))}catch(e){console.error(e.message);process.exitCode=1}';
  const proc = await host.spawn('node', ['-e', script]);
  const drain = (async () => {
    let msg = '';
    for await (const { bytes } of proc.output) msg += new TextDecoder().decode(bytes);
    return msg;
  })();
  try {
    const data = new TextEncoder().encode(JSON.stringify(plan));
    for (let i = 0; i < data.length; i += 65536) await proc.write(data.slice(i, i + 65536));
    await proc.end();
    const [result, error] = await Promise.all([proc.completed, drain]);
    if (result.code) throw Error(error.trim() || 'Import failed.');
  } catch (e) {
    await proc.cancel().catch(() => {});
    await drain.catch(() => {});
    throw e;
  }
}
