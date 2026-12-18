import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../specs/', import.meta.url));
const documents = readdirSync(root).filter(f => f.endsWith('.md'));
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const index = read('README.md');
const roadmap = read('roadmap.md');
const rows = (doc: string) => doc.split(/\r?\n/)
  .filter(line => /^\|\s*\d+\s*\|/.test(line))
  .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
const fileOf = (cell: string) => cell.match(/^\[[^\]]+\]\(([^)#]+\.md)\)$/)?.[1];

const git = (...args: string[]) => execFileSync('git', args, {
  cwd: join(root, '..'), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
});
const base = process.env.SPEC_BASE?.replace(/^0+$/, '') || 'HEAD';
const changedFiles = () => new Set([
  ...git('diff', '--name-only', '--no-renames', '-z', base, '--').split('\0'),
  ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
].filter(Boolean));

it('preserves stable spec identities and accepted decision history', () => {
  const current = new Map(rows(index).map(([id, link]) => [id, fileOf(link)]));
  for (const [id, link] of rows(git('show', base + ':specs/README.md'))) {
    expect(current.get(id), 'Retain the historical spec file for ' + id).toBe(fileOf(link));
  }
  const decisions = (doc: string) => doc.split(/\r?\n/).filter(line => /^\| D-\d+ /.test(line));
  const before = decisions(git('show', base + ':specs/decisions.md'));
  const after = decisions(read('decisions.md'));
  expect(after.slice(0, before.length), 'Supersede accepted decisions instead of rewriting them').toEqual(before);
  expect(new Set(after.map(line => line.split('|')[1].trim())).size).toBe(after.length);
});

function covered(ids: string[], changedSpecs: Set<string>, changedRows: Set<string>, notes: string[]) {
  return ids.some(id => (changedSpecs.has(id) && changedRows.has(id)) ||
    notes.some(line => line.startsWith('**Unchanged scope (' + id + ')** ') && line.split('** ')[1]?.trim()));
}

it('rejects a mismatched register row or a note for a different spec', () => {
  const ids = ['01', '02'];
  expect(covered(ids, new Set(['01']), new Set(['02']), [])).toBe(false);
  expect(covered(ids, new Set(), new Set(), ['**Unchanged scope (99)** unrelated'])).toBe(false);
  expect(covered(ids, new Set(['01']), new Set(['01']), [])).toBe(true);
  expect(covered(ids, new Set(), new Set(), ['**Unchanged scope (02)** No behavior change.'])).toBe(true);
});

it('pairs product changes with an owning spec and delivery update or new impact evidence', () => {
  const files = changedFiles();
  const product = [...files].filter(file => /^app\/(src\/|packages\/|skills\/|scripts\/|resources\/|electron\.vite\.config\.ts|runner\.mjs|package(-lock)?\.json$)/.test(file));
  if (!product.length) return;
  const specs = rows(index);
  const changedSpecs = new Set(specs.filter(([, link]) => files.has('specs/' + fileOf(link))).map(([id]) => id));
  const previous = rows(git('show', base + ':specs/roadmap.md'));
  const changedRows = new Set(rows(roadmap).filter(row =>
    !previous.some(old => old.join('|') === row.join('|'))).map(([id]) => id));
  const notes: string[] = [];
  for (const file of files) {
    if (!/^specs\/(research|reviews)\/.*\.md$/.test(file)) continue;
    const old = git('ls-tree', '--name-only', base, '--', file) ? git('show', base + ':' + file) : '';
    const path = join(root, '..', file);
    if (!existsSync(path)) continue;
    const existing = new Set(old.split(/\r?\n/));
    notes.push(...readFileSync(path, 'utf8').split(/\r?\n/).filter(line => !existing.has(line)));
  }
  // Dedicated entry points have known owners. Shared services span multiple specs.
  const routes: [RegExp, string[]][] = [
    [/^app\/(?:packages\/default-bundle\/mods\/mod-compat\/|scripts\/mod-compat(?:-settings)?\.mjs$)/, ['05']],
    [/^app\/(?:src\/(?:renderer\/terminal|shared)\/terminal-link\.ts|scripts\/terminal-links\.mjs)$/, ['08']],
    [/^app\/(?:src\/(?:main|shared)\/automation|scripts\/(?:automation|codex-prompt)|packages\/default-bundle\/mods\/harness-support\/prompt)/, ['10']],
    [/^app\/(?:src\/main\/harness-startup|scripts\/harness-discovery|skills\/plug\/)/, ['11']],
    [/^app\/src\/renderer\/src\/terminal\/viewport-geometry/, ['09']],
    [/^app\/packages\/default-bundle\/mods\/git-worktrees\//, ['10', '12']],
  ];
  const ids = specs.map(([id]) => id);
  const missing = product.filter(file => !covered(routes.find(([pattern]) => pattern.test(file))?.[1] ?? ids,
    changedSpecs, changedRows, notes));
  expect(missing, 'Update the owning spec and roadmap row or record unchanged scope. See specs/README.md#change-checks.').toEqual([]);
});

it('keeps research discoverable and reviews in their designated directory', () => {
  for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    const file = name.replaceAll('\\', '/');
    if (!file.endsWith('.md') || !file.includes('/')) continue;
    if (file.startsWith('research/')) expect(index, file).toContain('](' + file + ')');
    else expect(file).toMatch(/^reviews\/(README|TEMPLATE|\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\.md$/);
  }
});

it('tracks each numbered spec exactly once with the same stable number and file', () => {
  const specs = rows(index);
  const ids = specs.map(([id]) => id);
  const files = specs.map(([, link]) => fileOf(link));
  expect(specs.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(files).size).toBe(files.length);
  for (const file of files) expect(file).toBeTruthy();
  const keys = (doc: string) => rows(doc).map(([id, link]) => [id, fileOf(link)]).sort();
  expect(keys(roadmap)).toEqual(keys(index));
  // Supporting documents are explicitly listed under Planning and governance.
  const governance = index.split('## Planning and governance')[1].split('\n## ')[0];
  const supporting = [...governance.matchAll(/\]\(([^)#]+)(?:#[^)]+)?\)/g)].map(m => m[1]);
  for (const name of documents.filter(f => f !== 'README.md')) {
    if (!files.includes(name)) expect(supporting, name).toContain(name);
  }
});

it('requires dated status, evidence for delivered work and a next step for unfinished work', () => {
  const lifecycle = index.split('## Spec lifecycle')[1].split('\n## ')[0];
  const states = [...lifecycle.matchAll(/^\| ([A-Za-z ]+) \|/gm)].map(m => m[1]).filter(s => s !== 'State');
  for (const row of rows(roadmap)) {
    const [id, , state, reviewed, scope, next] = row;
    expect(row, id).toHaveLength(6);
    expect(states, id).toContain(state);
    expect(reviewed, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(reviewed).toISOString().slice(0, 10), id).toBe(reviewed);
    expect(scope, id).toBeTruthy();
    const link = /\[[^\]]+\]\([^)]+\)/;
    if (['Partial', 'Verified'].includes(state)) expect(scope, id).toMatch(link);
    if (['Blocked', 'Superseded'].includes(state)) expect(scope + next, id).toMatch(link);
    if (!['Reference', 'Verified', 'Superseded'].includes(state)) expect(next, id).toMatch(/\w/);
  }
});

it('resolves local links in the spec directory including evidence headings', () => {
  for (const name of documents) {
    const doc = read(name);
    for (const [, target] of doc.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      const [file, anchor] = target.split('#');
      if (file) expect(existsSync(join(root, file)), name + ' -> ' + target).toBe(true);
      if (!anchor || (file && !file.endsWith('.md'))) continue;
      const content = file ? read(file) : doc;
      const headings = [...content.matchAll(/^#+\s+(.+)$/gm)].map(([, title]) =>
        title.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'));
      expect(headings, target).toContain(anchor);
    }
  }
});
