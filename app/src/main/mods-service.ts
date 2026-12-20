import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { ModMeta, ModSnapshot } from '@plug/sdk';
import { PluginLinks, containsPath, pluginId, type PluginLink } from './plugin-links';
import { AutomationError } from '../shared/automation-error';
import { pluginFileKey } from './storage';
import chokidar, { type FSWatcher } from 'chokidar';

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

function titleFromId(id: string): string {
  return id
    .split(/[-_.]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function mtimeTag(file: string): string {
  try {
    const stat = fs.statSync(file);
    return `${Math.round(stat.mtimeMs)}-${stat.size}`;
  } catch {
    return '0';
  }
}

function readLayoutMeta(file: string): {
  title?: string;
  description?: string;
  palette?: ModMeta['palette'];
} {
  try {
    const head = fs.readFileSync(file, 'utf8').slice(0, 8192);
    const titleMatch = /export\s+const\s+title\s*=\s*['"`]([^'"`]+)['"`]/.exec(head);
    const descMatch = /export\s+const\s+description\s*=\s*['"`]([^'"`]+)['"`]/.exec(head);
    const out: { title?: string; description?: string } = {};
    if (titleMatch?.[1]) out.title = titleMatch[1];
    if (descMatch?.[1]) out.description = descMatch[1];
    return out;
  } catch {
    return {};
  }
}

function readJson(file: string): { ok: true; value: unknown; text: string } | { ok: false; error: string } {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return { ok: true, value: JSON.parse(text), text };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

function ignoreModPath(file: string): boolean {
  const base = path.basename(file);
  return base === 'node_modules' || base === '.git' || base.endsWith('.tmp') || base.startsWith('plug.log');
}

async function packageFingerprint(folder: string, manifest: string): Promise<string> {
  const root = await fs.promises.realpath(folder);
  const files: Array<[string, string]> = [];
  async function visit(directory: string, prefix: string, ancestors: Set<string>): Promise<void> {
    for (const entry of await fs.promises.readdir(directory, { withFileTypes: true })) {
      if (ignoreModPath(entry.name)) continue;
      const relative = prefix + entry.name;
      if (relative === 'mod.json') continue;
      let target = path.join(directory, entry.name);
      let type: fs.Dirent | fs.Stats = entry;
      if (entry.isSymbolicLink()) {
        try {
          target = await fs.promises.realpath(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ELOOP')
            continue;
          throw error;
        }
        const fromRoot = path.relative(root, target);
        if (fromRoot === '..' || fromRoot.startsWith('..' + path.sep) || path.isAbsolute(fromRoot)) continue;
        type = await fs.promises.stat(target);
      }
      if (type.isDirectory() && !ancestors.has(target)) {
        await visit(target, relative + '/', new Set([...ancestors, target]));
      } else if (type.isFile()) {
        const bytes = createHash('sha256');
        for await (const chunk of fs.createReadStream(target)) bytes.update(chunk);
        files.push([relative, bytes.digest('hex')]);
      }
    }
  }
  await visit(root, '', new Set([root]));
  files.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return createHash('sha256').update(JSON.stringify([manifest, files])).digest('hex');
}

interface ScannedPackage {
  meta: ModMeta;
  fingerprint: string;
  manifest: string;
  invalid?: boolean;
}

function listFiles(dir: string, ext: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(ext))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function listDirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

export class ModsService {
  private readonly bundledDir: string;
  private readonly userDir: string;
  private readonly skipBundled: boolean;
  private readonly skipAll: boolean;
  private readonly onSnapshot: (snapshot: ModSnapshot, reason: string) => void;
  private readonly log: (event: string, data?: Record<string, unknown>) => void;
  private readonly legacyStorage: (ids: Iterable<string>) => ModSnapshot['errors'];
  private server: http.Server | null = null;
  private watcher: FSWatcher | null = null;
  private moduleBaseUrl = '';
  private revision = 0;
  private snapshot: ModSnapshot;
  private debounce: NodeJS.Timeout | null = null;
  private readonly links: PluginLinks;
  private readonly watchedLinks = new Set<string>();
  private linkedRoots = new Map<string, string>();
  private readonly changedPackages = new Set<string>();
  private validPackages = new Map<string, ScannedPackage>();
  private scanTail: Promise<unknown> = Promise.resolve();
  private readonly missingAssets = new Set<string>();

  constructor({
    bundledDir,
    userDir,
    skipBundled = false,
    skipAll = false,
    onSnapshot,
    log,
    legacyStorage = () => [],
  }: {
    bundledDir: string;
    userDir: string;
    skipBundled?: boolean;
    skipAll?: boolean;
    onSnapshot: (snapshot: ModSnapshot, reason: string) => void;
    log: (event: string, data?: Record<string, unknown>) => void;
    legacyStorage?: (ids: Iterable<string>) => ModSnapshot['errors'];
  }) {
    this.bundledDir = bundledDir;
    this.userDir = userDir;
    this.links = new PluginLinks(userDir, bundledDir);
    this.skipBundled = skipBundled;
    this.skipAll = skipAll;
    this.onSnapshot = onSnapshot;
    this.log = log;
    this.legacyStorage = legacyStorage;
    this.snapshot = {
      layouts: [],
      plugins: [],
      themes: [],
      errors: [],
      revision: 0,
      moduleBaseUrl: '',
      bundledDir,
      userDir,
    };
  }

  getSnapshot(): ModSnapshot {
    return this.snapshot;
  }

  getModuleBaseUrl(): string {
    return this.moduleBaseUrl;
  }

  async start(): Promise<ModSnapshot> {
    await this.startServer();
    if (!this.skipAll) this.startWatcher();
    return this.rescan('start');
  }

  async stop(): Promise<void> {
    clearTimeout(this.debounce ?? undefined);
    this.debounce = null;
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    await this.scanTail;
    if (this.server) {
      const server = this.server;
      this.server = null;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  private startServer(): Promise<void> {
    if (this.server) return Promise.resolve();
    const prefix = `/modules/${randomUUID()}/`;
    const server = http.createServer((req, res) => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('method not allowed');
          return;
        }
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        if (url.pathname === '/health') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        if (!url.pathname.startsWith(prefix)) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const rest = url.pathname.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const source = rest.slice(0, slash);
        const rel = decodeURIComponent(rest.slice(slash + 1));
        if (source !== 'bundled' && source !== 'user' && source !== 'linked') {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        if (source === 'bundled' && this.skipBundled) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        if (!rel || rel.includes('\0')) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const root = source === 'user' ? this.userDir : this.bundledDir;
        const parts = rel.split('/');
        // Put the URL generation ahead of the existing asset route. This keeps
        // unversioned links and ordinary subdirectory names valid.
        const versioned = /^~gen-\d+$/.test(parts[0] ?? '') && ((parts[1] === 'mods' && parts.length > 3) ||
          (parts[1] === 'layouts' && parts.length > 2));
        if (versioned) parts.shift();
        const area = parts[0];
        if (
          !area ||
          !['layouts', 'themes', 'mods'].includes(area) ||
          parts.some((part) => !part || part === '.' || part === '..' || /[\\:]/.test(part))
        ) {
          res.writeHead(403).end();
          return;
        }
        const linkedRoot = source === 'linked' && versioned && area === 'mods'
          ? this.linkedRoots.get(parts[1]!) : undefined;
        if (source === 'linked' && !linkedRoot) {
          res.writeHead(404).end();
          return;
        }
        let resolved: string;
        let stat: fs.Stats;
        try {
          const base = linkedRoot ?? fs.realpathSync(root);
          resolved = fs.realpathSync(path.join(base, ...parts.slice(linkedRoot ? 2 : 0)));
          const allowed = linkedRoot ?? path.join(base, area, ...(versioned && area === 'mods' ? [parts[1]!] : []));
          if (!containsPath(allowed, resolved)) {
            res.writeHead(403).end();
            return;
          }
          stat = fs.statSync(resolved);
        } catch {
          if (versioned && this.missingAssets.size < 100 && !this.missingAssets.has(rest)) {
            this.missingAssets.add(rest);
            this.log(area === 'mods' ? 'plugin-asset-missing' : 'layout-asset-missing', { source, file: parts.join('/').slice(0, 1024), generation: rest.match(/\/~gen-(\d+)\//)?.[1] });
          }
          res.writeHead(404).end();
          return;
        }
        if (!stat.isFile()) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const ext = path.extname(resolved).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME[ext] || 'application/octet-stream',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
          'cross-origin-resource-policy': 'cross-origin',
          'x-content-type-options': 'nosniff',
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(resolved)
          .on('error', () => res.destroy())
          .pipe(res);
      } catch (e) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(e instanceof Error ? e.message : String(e));
      }
    });
    return new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          reject(new Error('module server did not bind a TCP port'));
          return;
        }
        this.server = server;
        this.moduleBaseUrl = `http://127.0.0.1:${addr.port}${prefix.slice(0, -1)}`;
        resolve();
      });
    });
  }

  private startWatcher(): void {
    const roots = [this.userDir];
    if (!this.skipBundled) roots.push(this.bundledDir);
    const watchPaths = roots.flatMap((root) => [
      path.join(root, 'layouts'),
      path.join(root, 'mods'),
      path.join(root, 'themes'),
    ]);
    this.watcher = chokidar.watch(watchPaths, {
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 25 },
      ignored: ignoreModPath,
    });
    const schedule = (event: string, file: string) => {
      this.log('mods-change', { event, file });
      for (const folder of this.watchedLinks) {
        if (containsPath(folder, file)) this.changedPackages.add(folder);
      }
      for (const root of roots) {
        const layoutsDir = path.join(root, 'layouts');
        const child = path.relative(layoutsDir, file).split(path.sep)[0];
        if (child && child !== '..') this.changedPackages.add(path.join(layoutsDir, child));
        const modsDir = path.join(root, 'mods');
        const relative = path.relative(modsDir, path.resolve(file));
        if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep))
          continue;
        this.changedPackages.add(path.join(modsDir, relative.split(path.sep)[0]!));
      }
      clearTimeout(this.debounce ?? undefined);
      this.debounce = setTimeout(() => {
        this.debounce = null;
        void this.rescan('watch').catch((e) => {
          this.log('mods-rescan-failed', { error: e instanceof Error ? e.message : String(e) });
        });
      }, 90);
    };
    this.watcher.on('add', (file) => schedule('add', file));
    this.watcher.on('change', (file) => schedule('change', file));
    this.watcher.on('unlink', (file) => schedule('unlink', file));
    this.watcher.on('addDir', (file) => schedule('addDir', file));
    this.watcher.on('unlinkDir', (file) => schedule('unlinkDir', file));
    this.watcher.on('error', (e) =>
      this.log('mods-watch-error', { error: e instanceof Error ? e.message : String(e) }),
    );
  }

  private enqueue<T>(task: () => Promise<T>) {
    const next = this.scanTail.then(task);
    this.scanTail = next.catch(() => {});
    return next;
  }

  changeLink(action: 'link' | 'unlink', value: string, disabled = false, enabled: string[] = []) {
    return this.enqueue(async () => {
      if (this.skipAll) throw new AutomationError('unavailable', 'Plugin registration is disabled in safe mode');
      const record = action === 'link'
        ? this.links.link(value, disabled, id => {
            if (disabled && enabled.includes(id))
              throw new AutomationError('conflict', 'A saved preference explicitly enables this plugin');
            return this.snapshot.plugins.some(plugin => plugin.id === id);
          })
        : this.links.unlink(value);
      await this.refresh(action);
      return { id: record.id, path: record.folder, linked: action === 'link' };
    });
  }

  rescan(reason: string, pluginId?: string): Promise<ModSnapshot> {
    return this.enqueue(() => this.refresh(reason, pluginId));
  }

  private async refresh(reason: string, pluginId?: string) {
    const changedPackages = new Set(this.changedPackages);
    this.changedPackages.clear();
    this.missingAssets.clear();
    this.snapshot = await this.scan(changedPackages, reason === 'manual' ? pluginId ?? true : false);
    this.onSnapshot(this.snapshot, reason);
    return this.snapshot;
  }

  private async scan(changedPackages: Set<string>, reload: boolean | string): Promise<ModSnapshot> {
    if (this.skipAll || (this.skipBundled && !fs.existsSync(this.userDir))) {
      return {
        layouts: [],
        plugins: [],
        themes: [],
        errors: [],
        revision: ++this.revision,
        moduleBaseUrl: this.moduleBaseUrl,
        bundledDir: this.bundledDir,
        userDir: this.userDir,
      };
    }
    const errors: Array<{ path: string; message: string }> = [];
    const layouts = new Map<string, ModMeta>();
    const plugins = new Map<string, ModMeta>();
    const themes = new Map<string, ModMeta>();
    const validPackages = new Map<string, ScannedPackage>();
    const addPlugin = (meta: ModMeta) => {
      const duplicate = plugins.get(meta.id);
      if (duplicate) {
        errors.push({
          path: meta.file ?? meta.id,
          message: `Plugin ID "${meta.id}" also declared at ${duplicate.file}`,
        });
      }
      plugins.set(meta.id, meta);
    };

    const linkedRoots = new Map<string, string>();
    const links = this.links.list(errors);
    const folders = new Set(links.map(link => link.folder));
    for (const folder of this.watchedLinks) {
      if (folders.has(folder)) continue;
      this.watcher?.unwatch(folder);
      this.watchedLinks.delete(folder);
    }
    for (const folder of folders) {
      if (this.watchedLinks.has(folder)) continue;
      this.watcher?.add(folder);
      this.watchedLinks.add(folder);
    }
    const sources: Array<{ source: 'bundled' | 'user'; root: string }> = [];
    if (!this.skipBundled) sources.push({ source: 'bundled', root: this.bundledDir });
    sources.push({ source: 'user', root: this.userDir });

    for (const { source, root } of sources) {
      const layoutsDir = path.join(root, 'layouts');
      for (const file of listFiles(layoutsDir, '.js')) {
        const id = file.slice(0, -3);
        const full = path.join(layoutsDir, file);
        const meta = readLayoutMeta(full);
        // A Layout owns its entry and the adjacent, same-named asset tree.
        // Move the generation before both so relative imports inherit it.
        const previous = this.snapshot.layouts.find(layout => layout.file === full);
        const changed = !previous || changedPackages.has(full) ||
          changedPackages.has(path.join(layoutsDir, id)) || reload === true;
        layouts.set(id, {
          id,
          kind: 'layout',
          name: id,
          title: meta.title || titleFromId(id),
          description: meta.description,
          source,
          url: changed
            ? `${this.moduleBaseUrl}/${source}/~gen-${this.revision + 1}/layouts/${encodeURIComponent(file)}`
            : previous.url,
          file: full,
          error: null,
        });
      }

      const themesDir = path.join(root, 'themes');
      for (const file of listFiles(themesDir, '.json')) {
        const id = file.slice(0, -5);
        const full = path.join(themesDir, file);
        const parsed = readJson(full);
        if (!parsed.ok) {
          errors.push({ path: full, message: parsed.error });
          // A broken save is different from removing the active file. Keep
          // its identity so the renderer's validation rollback can run.
          const previous = this.snapshot.themes.find(theme => theme.file === full);
          if (previous) themes.set(id, { ...previous, url: previous.url.split('?')[0] + '?invalid=' + mtimeTag(full) });
          continue;
        }
        const value = parsed.value;
        const title =
          value && typeof value === 'object' && 'name' in value && typeof value.name === 'string'
            ? value.name
            : titleFromId(id);
        themes.set(id, {
          id,
          kind: 'theme',
          name: id,
          title,
          source,
          url: `${this.moduleBaseUrl}/${source}/themes/${encodeURIComponent(file)}?v=${mtimeTag(full)}`,
          file: full,
          error: null,
        });
      }

      const modsDir = path.join(root, 'mods');
      const packages: Array<{ folder: string; link?: PluginLink }> =
        listDirs(modsDir).map(dir => ({ folder: path.join(modsDir, dir) }));
      if (source === 'user') packages.push(...links.map(link => ({ folder: link.folder, link })));
      for (const { folder, link } of packages) {
        const dir = path.basename(folder);
        if (link && plugins.has(link.id)) {
          errors.push({ path: folder, message: 'Linked plugin ID already in use: ' + link.id });
          continue;
        }
        const manifestPath = path.join(folder, 'mod.json');
        if (!link && !fs.existsSync(manifestPath)) continue;
        const parsed = readJson(manifestPath);
        const previous = this.validPackages.get(folder);
        const invalid = (message: string, detail = message) => {
          errors.push({ path: manifestPath, message });
          if (previous) {
            validPackages.set(folder, { ...previous, invalid: true });
            addPlugin({ ...previous.meta, error: detail });
          } else if (link) {
            addPlugin({ id: link.id, kind: 'plugin', name: dir, title: link.id, source, linked: true,
              url: '', file: folder, error: detail });
          }
        };
        if (!parsed.ok) {
          invalid(parsed.error);
          continue;
        }
        const manifest = parsed.value;
        let id: string;
        try {
          id = pluginId(manifest, dir);
          if (link && (link.id !== id || fs.realpathSync(folder) !== folder))
            throw Error('Linked plugin identity changed. Unlink it before registering the new source.');
        } catch (error) {
          invalid(String(error));
          continue;
        }
        if (!manifest || typeof manifest !== 'object') continue;
        const title =
          'title' in manifest && typeof manifest.title === 'string' && manifest.title.trim()
            ? manifest.title.trim()
            : titleFromId(id);
        const description =
          'description' in manifest && typeof manifest.description === 'string'
            ? manifest.description
            : undefined;
        const version =
          'version' in manifest && typeof manifest.version === 'string' ? manifest.version : undefined;
        const mainFile = path.join(folder, 'main.js');
        const missing = !fs.existsSync(mainFile);
        if (missing) {
          invalid('plugin has no main.js', 'missing main.js');
          if (previous) continue;
        }
        let palette: ModMeta['palette'];
        if ('palette' in manifest && Array.isArray(manifest.palette)) {
          palette = manifest.palette
            .filter((p): p is { title: string; command: string; args?: unknown; words?: string } => {
              return (
                !!p &&
                typeof p === 'object' &&
                'title' in p &&
                typeof p.title === 'string' &&
                'command' in p &&
                typeof p.command === 'string'
              );
            })
            .map((p) => ({
              title: p.title,
              command: p.command,
              args: p.args,
              words: typeof p.words === 'string' ? p.words : undefined,
            }));
        }
        const force = reload === true || reload === id;
        let fingerprint = previous?.fingerprint;
        if (!missing && (!previous || previous.invalid || previous.manifest !== parsed.text ||
          changedPackages.has(folder) || force)) {
          try {
            fingerprint = await packageFingerprint(folder, parsed.text);
          } catch (error) {
            invalid(`Cannot read plugin package: ${error instanceof Error ? error.message : String(error)}`);
            continue;
          }
        }
        const changed = !previous || previous.fingerprint !== fingerprint || force;
        const route = link ? pluginFileKey(JSON.stringify([id, folder])) : encodeURIComponent(dir);
        if (link) linkedRoots.set(route, folder);
        const meta: ModMeta = {
          id,
          kind: 'plugin',
          name: dir,
          title,
          description,
          version,
          ...(link ? { linked: true } : {}),
          enabledByDefault: !link?.disabled && !('enabledByDefault' in manifest && manifest.enabledByDefault === false),
          source,
          url: changed
            ? `${this.moduleBaseUrl}/${link ? 'linked' : source}/~gen-${this.revision + 1}/mods/${route}/main.js`
            : previous.meta.url,
          file: folder,
          error: missing ? 'missing main.js' : null,
          palette,
        };
        if (fingerprint !== undefined) validPackages.set(folder, { meta, fingerprint, manifest: parsed.text });
        addPlugin(meta);
      }
    }

    const sortMeta = (m: Map<string, ModMeta>) => [...m.values()].sort((a, b) => a.id.localeCompare(b.id));
    this.validPackages = validPackages;
    this.linkedRoots = linkedRoots;
    // Legacy ownership hints are optional. A failed scan must not block startup or reload.
    try {
      errors.push(...this.legacyStorage([...validPackages.values()].map(({ meta }) => meta.id)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        errors.push({
          path: path.join(this.userDir, 'data'),
          message: 'Cannot inspect legacy plugin data: ' + (error instanceof Error ? error.message : String(error)),
        });
      }
    }
    return {
      layouts: sortMeta(layouts),
      plugins: sortMeta(plugins),
      themes: sortMeta(themes),
      errors,
      revision: ++this.revision,
      moduleBaseUrl: this.moduleBaseUrl,
      bundledDir: this.bundledDir,
      userDir: this.userDir,
    };
  }
}
