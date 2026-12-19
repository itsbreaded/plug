export function pluginTitle(name, title) {
  if (name === 'multiagent-git') return 'Files & Git';
  return (typeof title === 'string' && title.trim()) || name;
}

// Inspect the guest manifests without importing guest code, including when a
// directory is added or refreshed while another mod is running.
export function inspectDirectory(fs, path, directory) {
  const entries = [];
  for (const child of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!child.isDirectory() && !child.isSymbolicLink()) continue;
    const name = child.name;
    const root = path.join(directory, name);
    const file = path.join(root, 'mod.json');
    if (!fs.existsSync(file)) continue;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Invalid or oversized mod.json');
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      if (
        !manifest ||
        typeof manifest !== 'object' ||
        Array.isArray(manifest) ||
        (manifest.title != null && typeof manifest.title !== 'string')
      )
        throw Error('Invalid manifest');
      if (!fs.statSync(path.join(root, 'main.js'), { throwIfNoEntry: false })?.isFile())
        throw Error('Missing main.js');
      entries.push({ name, title: manifest.title?.trim() || name });
    } catch (error) {
      entries.push({ name, error: error instanceof SyntaxError ? 'Invalid mod.json' : error.message });
    }
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

export async function scan(host, directory) {
  const code =
    'const scan=' +
    inspectDirectory.toString() +
    ';process.stdout.write(JSON.stringify(scan(require("node:fs"),require("node:path"),process.argv[1])))';
  const result = await host.run('node', ['-e', code, directory]);
  if (result.code) throw Error('Cannot read directory. Check the folder and Node.js installation.');
  return JSON.parse(result.stdout);
}

export function directoryKey(path) {
  return /^(?:[a-z]:|[\\/]{2})/i.test(path)
    ? path.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '')
    : path.replace(/\/+$/, '') || '/';
}

export function sources(ctx) {
  const saved = ctx.getSetting('sources');
  if (Array.isArray(saved)) return saved;
  // Older installations implicitly selected multiagent-git. An empty saved
  // list after removal must never fall back to that implicit selection.
  const directory = ctx.getSetting('directory', '').trim();
  const name = ctx.getSetting('package', 'multiagent-git').trim();
  return directory ? [{ directory, enabled: [{ name, title: name }] }] : [];
}

export function choices(ctx) {
  return sources(ctx).flatMap(({ directory, enabled }) =>
    enabled.map(({ name, title }) => ({
      directory,
      name,
      title,
      root: directory.replace(/[\\/]+$/, '') + '/' + name,
    })),
  );
}
