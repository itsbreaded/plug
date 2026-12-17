import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { ModMeta, ModSnapshot } from '@plug/sdk';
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

function readJson(file: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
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
  private server: http.Server | null = null;
  private watcher: FSWatcher | null = null;
  private moduleBaseUrl = '';
  private revision = 0;
  private snapshot: ModSnapshot;
  private debounce: NodeJS.Timeout | null = null;

  constructor({
    bundledDir,
    userDir,
    skipBundled = false,
    skipAll = false,
    onSnapshot,
    log,
  }: {
    bundledDir: string;
    userDir: string;
    skipBundled?: boolean;
    skipAll?: boolean;
    onSnapshot: (snapshot: ModSnapshot, reason: string) => void;
    log: (event: string, data?: Record<string, unknown>) => void;
  }) {
    this.bundledDir = bundledDir;
    this.userDir = userDir;
    this.skipBundled = skipBundled;
    this.skipAll = skipAll;
    this.onSnapshot = onSnapshot;
    this.log = log;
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
    if (this.skipAll) {
      this.snapshot = {
        ...this.scan(),
        layouts: [],
        plugins: [],
        themes: [],
        errors: [],
        moduleBaseUrl: this.moduleBaseUrl,
      };
      this.onSnapshot(this.snapshot, 'start');
      return this.snapshot;
    }
    this.snapshot = this.scan();
    this.onSnapshot(this.snapshot, 'start');
    this.startWatcher();
    return this.snapshot;
  }

  async stop(): Promise<void> {
    clearTimeout(this.debounce ?? undefined);
    this.debounce = null;
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    if (this.server) {
      const server = this.server;
      this.server = null;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  private startServer(): Promise<void> {
    if (this.server) return Promise.resolve();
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
        const prefix = '/modules/';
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
        if (source !== 'bundled' && source !== 'user') {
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
        const root = path.resolve(source === 'user' ? this.userDir : this.bundledDir);
        const resolved = path.resolve(root, rel);
        const inside =
          process.platform === 'win32'
            ? resolved.toLowerCase().startsWith(`${root.toLowerCase()}${path.sep}`)
            : resolved.startsWith(`${root}${path.sep}`);
        if (!inside) {
          res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('forbidden');
          return;
        }
        let stat: fs.Stats;
        try {
          stat = fs.statSync(resolved);
        } catch {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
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
        fs.createReadStream(resolved).pipe(res);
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
        this.moduleBaseUrl = `http://127.0.0.1:${addr.port}/modules`;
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
      ignored: (p: string) => {
        const base = path.basename(p);
        return (
          base === 'node_modules' || base === '.git' || base.endsWith('.tmp') || base.startsWith('plug.log')
        );
      },
    });
    const schedule = (event: string, file: string) => {
      this.log('mods-change', { event, file });
      clearTimeout(this.debounce ?? undefined);
      this.debounce = setTimeout(() => {
        this.debounce = null;
        try {
          this.rescan('watch');
        } catch (e) {
          this.log('mods-rescan-failed', { error: e instanceof Error ? e.message : String(e) });
        }
      }, 90);
    };
    this.watcher.on('add', (file) => schedule('add', file));
    this.watcher.on('change', (file) => schedule('change', file));
    this.watcher.on('unlink', (file) => schedule('unlink', file));
    this.watcher.on('error', (e) =>
      this.log('mods-watch-error', { error: e instanceof Error ? e.message : String(e) }),
    );
  }

  rescan(reason: string): ModSnapshot {
    this.snapshot = this.scan();
    this.onSnapshot(this.snapshot, reason);
    return this.snapshot;
  }

  private scan(): ModSnapshot {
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

    const sources: Array<{ source: 'bundled' | 'user'; root: string }> = [];
    if (!this.skipBundled) sources.push({ source: 'bundled', root: this.bundledDir });
    sources.push({ source: 'user', root: this.userDir });

    for (const { source, root } of sources) {
      const layoutsDir = path.join(root, 'layouts');
      for (const file of listFiles(layoutsDir, '.js')) {
        const id = file.slice(0, -3);
        const full = path.join(layoutsDir, file);
        const meta = readLayoutMeta(full);
        layouts.set(id, {
          id,
          kind: 'layout',
          name: id,
          title: meta.title || titleFromId(id),
          description: meta.description,
          source,
          url: `${this.moduleBaseUrl}/${source}/layouts/${encodeURIComponent(file)}?v=${mtimeTag(full)}`,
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
      for (const dir of listDirs(modsDir)) {
        const folder = path.join(modsDir, dir);
        const manifestPath = path.join(folder, 'mod.json');
        if (!fs.existsSync(manifestPath)) continue;
        const parsed = readJson(manifestPath);
        if (!parsed.ok) {
          errors.push({ path: manifestPath, message: parsed.error });
          continue;
        }
        const manifest = parsed.value;
        if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
          errors.push({ path: manifestPath, message: 'mod.json must be an object' });
          continue;
        }
        const id =
          'id' in manifest && typeof manifest.id === 'string' && manifest.id.trim()
            ? manifest.id.trim()
            : dir;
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
        if (!fs.existsSync(mainFile)) {
          errors.push({ path: manifestPath, message: 'plugin has no main.js' });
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
        plugins.set(id, {
          id,
          kind: 'plugin',
          name: dir,
          title,
          description,
          version,
          source,
          url: `${this.moduleBaseUrl}/${source}/mods/${encodeURIComponent(dir)}/main.js?v=${mtimeTag(mainFile)}`,
          file: folder,
          error: fs.existsSync(mainFile) ? null : 'missing main.js',
          palette,
        });
      }
    }

    const sortMeta = (m: Map<string, ModMeta>) => [...m.values()].sort((a, b) => a.id.localeCompare(b.id));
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
