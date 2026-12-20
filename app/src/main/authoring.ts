import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface Kit {
  appVersion: string;
  apiRevision: string;
  files: Record<string, string>;
}

function kit(root: string) {
  const source = path.join(root, 'out', 'authoring');
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'manifest.json'), 'utf8')) as Kit;
  return { source, manifest };
}

export function modGuide(root: string, home: string) {
  const { source, manifest } = kit(root);
  return {
    appVersion: manifest.appVersion, apiRevision: manifest.apiRevision,
    authoring: path.join(root, 'MODDING.md'), templates: path.join(root, 'packages', 'mod-template'),
    skill: path.join(root, 'skills', 'plug', 'SKILL.md'),
    layouts: path.join(home, 'layouts'), mods: path.join(home, 'mods'), themes: path.join(home, 'themes'),
    profileKit: path.join(home, '.plug'), guide: path.join(source, 'docs', 'authoring.md'),
    manifest: path.join(source, 'manifest.json'), sdk: path.join(source, 'sdk', 'index.d.ts'),
    examples: path.join(source, 'examples'), schemas: path.join(source, 'schemas'),
    bundled: path.join(root, 'packages', 'default-bundle'),
    starters: Object.fromEntries(['plugin', 'theme', 'layout'].map(kind => [kind, path.join(source, 'templates', kind)])),
  };
}

function fingerprint(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Never traverse a user's linked skills directory or replace a linked file.
function destination(home: string, name: string) {
  const parts = name.split('/');
  let current = home;
  for (const [i, part] of parts.entries()) {
    if (!part || part === '.' || part === '..' || /[\\:]/.test(part)) throw Error('Invalid authoring path');
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (i === parts.length - 1) {
      if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('Existing special file');
    } else if (!stat) fs.mkdirSync(current);
    else if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Linked or non-directory parent');
  }
  return current;
}

function publish(file: string, data: Buffer, previous?: string) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) {
    fs.writeFileSync(file, data, { flag: 'wx' });
    return;
  }
  const current = fs.readFileSync(file);
  if (current.equals(data)) return;
  if (fingerprint(current) !== previous) throw Error('Preserved existing file');
  const staging = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(staging, data, { flag: 'wx' });
  try {
    if (!fs.readFileSync(file).equals(current)) throw Error('Concurrent edit');
    fs.renameSync(staging, file);
  } finally {
    fs.rmSync(staging, { force: true });
  }
}

export function installAuthoring(root: string, home: string, cli: string) {
  const { source, manifest } = kit(root);
  for (const name of ['layouts', 'mods', 'themes']) fs.mkdirSync(path.join(home, name), { recursive: true });
  const record = destination(home, '.plug/manifest.json');
  const old = fs.existsSync(record) ? fs.readFileSync(record) : undefined;
  const prior = old && JSON.parse(old.toString('utf8'));
  if (old && (prior?.format !== 'plug-authoring-v1' || !prior.files)) throw Error('Preserved existing .plug/manifest.json');
  const files: Record<string, string> = {};
  const preserved: string[] = [];
  const publishResource = (name: string, bytes: Buffer, digest: string) => {
    try {
      publish(destination(home, name), bytes, prior?.files[name]);
      files[name] = digest;
    } catch {
      preserved.push(name);
    }
  };
  for (const [name, digest] of Object.entries(manifest.files)) {
    const bytes = fs.readFileSync(path.join(source, name));
    if (fingerprint(bytes) !== digest) throw Error('Damaged authoring resource: ' + name);
    if (name === 'AGENTS.md' || name === 'CLAUDE.md') publishResource(name, bytes, digest);
    else {
      publishResource('.plug/' + name, bytes, digest);
      if (/^skills\/plug-(plugin|layout|theme)\/SKILL\.md$/.test(name)) {
        for (const directory of ['.agents', '.claude']) publishResource(directory + '/' + name, bytes, digest);
      }
    }
  }
  const state = { format: 'plug-authoring-v1', appVersion: manifest.appVersion, apiRevision: manifest.apiRevision,
    cli, bundled: path.join(root, 'packages', 'default-bundle'), installed: source, preserved, files };
  publish(record, Buffer.from(JSON.stringify(state, null, 2) + '\n'), old && fingerprint(old));
  return { profileKit: path.dirname(record), preserved };
}
