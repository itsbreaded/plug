import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../specs/', import.meta.url));
const documents = readdirSync(root).filter(f => f.endsWith('.md'));
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const index = read('README.md');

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

// Dates, labels and status changes alone cannot establish what happened.
function changedAreas(before: string[][], after: string[][]) {
  const previous = new Map(before.map(row => [row[0], row]));
  return new Set(after.filter(([id, , , , evidence]) =>
    evidence?.trim() && previous.get(id)?.[4]?.trim() !== evidence.trim()).map(([id]) => id));
}

it('requires new evidence in the relevant area even when closing a gap', () => {
  const before = [['07', 'Layout', 'Partial', '2026-12-18', 'Pin wired', 'Test errors']];
  const stale = [['07', 'Layout', 'Verified', '2026-12-19', 'Pin wired', 'Closed']];
  expect(changedAreas(before, stale).size).toBe(0);
  const updated = [...stale, ['12', 'Spaces', 'Verified', '2026-12-19', 'Restart passed']];
  expect([...changedAreas(before, updated)]).toEqual(['12']);
});

it('pairs product changes with evidence in the single product spec', () => {
  const product = [...changedFiles()].filter(file =>
    /^(?:optional\/|app\/(?:src\/|bundled-ui\/|packages\/|skills\/|scripts\/|resources\/|electron\.vite\.config\.ts|runner\.mjs|package(-lock)?\.json$))/.test(file));
  if (!product.length) return;
  const specs = rows(index);
  const changed = changedAreas(rows(git('show', base + ':specs/README.md')), specs);
  // Shared services span multiple areas. Review their callers in addition to these dedicated routes.
  const routes: [RegExp, string[]][] = [
    [/^app\/bundled-ui\//, ['05']],
    [/^optional\//, ['05']],
    [/^app\/packages\/default-bundle\/mods\/session-restoration\//, ['06']],
    [/^app\/scripts\/helper-(sidebar|peer)\.mjs$/, ['14']],
    [/^app\/scripts\/(harness-reports|harness-status|terminal-visibility)\.mjs$/, ['04']],
    [/^app\/scripts\/directory-history\.mjs$/, ['12']],
    [/^app\/scripts\/build-portable\.mjs$/, ['13']],
    [/^app\/scripts\/session-recovery\.mjs$/, ['06']],
    [/^app\/scripts\/session-test-peer\.mjs$/, ['06', '08', '14']],
    [/^app\/packages\/default-bundle\/mods\/files-git\/worktrees\//, ['10', '12']],
    [/^app\/(?:packages\/default-bundle\/mods\/files-git\/|scripts\/(?:build-)?files-git[.-])/, ['05']],
    [/^app\/(?:skills\/import-herdr-mod\/|scripts\/workspace-tools\.mjs$)/, ['05']],
    [/^app\/(?:src\/(?:renderer\/terminal|shared)\/terminal-link\.ts|scripts\/terminal-links\.mjs)$/, ['08']],
    [/^app\/(?:src\/(?:main|shared)\/automation|scripts\/(?:automation|codex-prompt)|packages\/default-bundle\/mods\/harness-support\/prompt)/, ['10']],
    [/^app\/(?:scripts\/(?:harness-discovery|plug-skill)|skills\/plug\/)/, ['11']],
    [/^app\/src\/renderer\/src\/terminal\/viewport-geometry/, ['09']],
  ];
  const ids = specs.map(([id]) => id);
  const missing = product.filter(file => {
    const owners = routes.find(([pattern]) => pattern.test(file))?.[1] ?? ids;
    return !owners.some(id => changed.has(id));
  });
  expect(missing, 'Update the affected evidence in specs/README.md. See #change-checks.').toEqual([]);
});

it('keeps research discoverable and reviews in their designated directory', () => {
  for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    const file = name.replaceAll('\\', '/');
    if (!file.endsWith('.md') || !file.includes('/')) continue;
    if (file.startsWith('research/')) expect(index, file).toContain('](' + file + ')');
    else expect(file).toMatch(/^reviews\/(README|TEMPLATE|\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\.md$/);
  }
});

it('keeps one product spec and preserves the historical references', () => {
  const areas = rows(index);
  const ids = areas.map(([id]) => id);
  const history = areas.map(([, link]) => fileOf(link));
  const baseline = rows(git('show', base + ':specs/README.md'));
  expect(ids, 'Keep feature detail inside existing areas').toEqual(baseline.map(([id]) => id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(history).size).toBe(history.length);
  const archived = [...history, 'roadmap.md', 'automation-parity.md', 'files-git.md'];
  for (const name of archived) {
    expect(name).toBeTruthy();
    expect(read(name!), name).toContain('**Closed reference.**');
  }
  const allowed = new Set(['README.md', 'decisions.md', 'open-questions.md', ...archived]);
  expect(documents.filter(name => !allowed.has(name)), 'Extend specs/README.md in place').toEqual([]);
});

it('requires evidence, a real review date and a next step for each delivery gap', () => {
  const states = ['Reference', 'Decision', 'Partial', 'Defect', 'Verifying', 'Verified'];
  const previous = rows(git('show', base + ':specs/README.md'));
  const changed = changedAreas(previous, rows(index));
  for (const row of rows(index)) {
    const [id, , state, reviewed, evidence, next] = row;
    const prior = previous.find(old => old[0] === id);
    if (prior && prior[2] !== state && state === 'Verified') {
      expect(changed.has(id), 'Closing area ' + id + ' needs new evidence').toBe(true);
    }
    expect(row, id).toHaveLength(6);
    expect(states, id).toContain(state);
    expect(reviewed, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(reviewed).toISOString().slice(0, 10), id).toBe(reviewed);
    expect(evidence, id).toBeTruthy();
    if (state !== 'Reference') expect(evidence, id).toMatch(/\[[^\]]+\]\([^)]+\)/);
    if (!['Reference', 'Verified'].includes(state)) expect(next, id).toMatch(/\w/);
  }
});

it('keeps each delivery summary linked to its own evidence in the same document', () => {
  for (const [id, , state, , evidence] of rows(index)) {
    if (state === 'Reference') continue;
    expect(evidence, id).toContain('](#' + id + '-');
    const sections = index.split(/^### /m).slice(1).filter(section => section.startsWith(id + ' '));
    expect(sections, id).toHaveLength(1);
    expect(sections[0]?.split(/^## /m)[0], id).toMatch(/\n[^#\s].+/);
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
