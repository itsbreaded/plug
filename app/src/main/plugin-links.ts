import fs from 'node:fs';
import path from 'node:path';
import { AutomationError } from '../shared/automation-error';
import { pluginFileKey } from './storage';

export interface PluginLink {
  kind: 'plug-plugin-link-v1';
  id: string;
  folder: string;
  disabled: boolean;
}

export function containsPath(root: string, file: string) {
  const rest = path.relative(root, file);
  return rest !== '..' && !rest.startsWith('..' + path.sep) && !path.isAbsolute(rest);
}

export function pluginId(manifest: unknown, fallback: string): string {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw Error('mod.json must be an object');
  if (!('id' in manifest)) return fallback;
  if (typeof manifest.id !== 'string' || !manifest.id.trim()) throw Error('Expected a nonblank plugin ID');
  return manifest.id.trim();
}

// Each registration owns one exclusive file. Neither operation writes in the plugin directory.
export class PluginLinks {
  private readonly directory: string;
  constructor(private readonly user: string, private readonly bundled: string) {
    this.directory = path.join(user, 'plugin-links');
  }

  private file(id: string) {
    return path.join(this.directory, pluginFileKey(id) + '.json');
  }

  private checkFolder(folder: string) {
    for (const root of [this.user, this.bundled]) {
      if (containsPath(root, folder) || containsPath(folder, root))
        throw new AutomationError('conflict', 'Choose a standalone plugin outside Plug storage and bundled packages');
    }
  }

  list(errors: Array<{ path: string; message: string }>): PluginLink[] {
    let entries: fs.Dirent[];
    try {
      const directory = fs.lstatSync(this.directory, { throwIfNoEntry: false });
      if (!directory) return [];
      if (!directory.isDirectory()) throw Error('Expected a plugin registration directory');
      entries = fs.readdirSync(this.directory, { withFileTypes: true });
    } catch (error) {
      errors.push({ path: this.directory, message: String(error) });
      return [];
    }
    const links: PluginLink[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const file = path.join(this.directory, entry.name);
      try {
        const link = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (link?.kind !== 'plug-plugin-link-v1' || typeof link.id !== 'string' || !link.id.trim() ||
            this.file(link.id) !== file || typeof link.disabled !== 'boolean' || !path.isAbsolute(link.folder))
          throw Error('Invalid plugin link');
        this.checkFolder(link.folder);
        links.push(link);
      } catch (error) {
        errors.push({ path: file, message: String(error) });
      }
    }
    return links;
  }

  link(target: string, disabled: boolean, occupied: (id: string) => boolean): PluginLink {
    if (!path.isAbsolute(target)) throw new AutomationError('invalid_params', 'Expected an absolute plugin directory');
    let folder: string, id: string;
    try {
      folder = fs.realpathSync(target);
      this.checkFolder(folder);
      for (const name of ['mod.json', 'main.js']) {
        const file = fs.realpathSync(path.join(folder, name));
        if (!containsPath(folder, file) || !fs.statSync(file).isFile()) throw Error('Invalid plugin file');
      }
      id = pluginId(JSON.parse(fs.readFileSync(path.join(folder, 'mod.json'), 'utf8')), path.basename(folder));
    } catch (error) {
      if (error instanceof AutomationError) throw error;
      throw new AutomationError('invalid_params', 'Select a plugin directory containing valid mod.json and main.js');
    }
    const record: PluginLink = { kind: 'plug-plugin-link-v1', id, folder, disabled };
    const existing = this.list([]);
    if (fs.existsSync(this.directory) && !fs.lstatSync(this.directory).isDirectory())
      throw new AutomationError('conflict', 'Expected a plugin registration directory');
    if (occupied(id) || existing.some(item => containsPath(folder, item.folder) || containsPath(item.folder, folder)))
      throw new AutomationError('conflict', 'Plugin ID or directory already registered');
    fs.mkdirSync(this.directory, { recursive: true });
    try {
      fs.writeFileSync(this.file(id), JSON.stringify(record) + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new AutomationError('conflict', 'Plugin link already exists');
      throw error;
    }
    return record;
  }

  unlink(id: string) {
    const record = this.list([]).find(item => item.id === id);
    if (!record) throw new AutomationError('target_gone', 'No external registration for this plugin');
    fs.unlinkSync(this.file(id));
    return record;
  }
}
