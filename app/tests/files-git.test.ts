import { expect, it } from 'vitest';
import filesGit, { migratePreferences } from '../packages/default-bundle/mods/files-git/main.js';

it('exposes only native Files & Git workspace and preview commands', () => {
  expect(Object.keys(filesGit.panels)).toEqual(['files-git']);
  expect(filesGit.panels['files-git'].slot).toBe('workspace.right');
  expect(Object.keys(filesGit.commands)).toEqual(['files-git.browser-preview', 'files-git.browser-close']);
});

it('copies prior Files & Git preferences once without replacing new choices or reviving removed values', () => {
  const old = 'compat:imported-multiagent-git';
  const storage: Record<string, unknown> = {
    [old + '/multiagent-git:multiagent-git.bookmarks']: 'saved',
    [old + ':shared:multiagent-git.notes']: 'notes',
    [old + '/multiagent-git:multiagent-git.roots']: 'old',
    [old + '-other:key']: 'unrelated',
    'plug:files-git/files-git:files-git.roots': 'new',
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = value; },
  };
  migratePreferences(storage);
  const bookmarks = 'plug:files-git/files-git:files-git.bookmarks';
  expect(storage[bookmarks]).toBe('saved');
  expect(storage['plug:files-git:shared:files-git.notes']).toBe('notes');
  expect(storage['plug:files-git/files-git:files-git.roots']).toBe('new');
  expect(storage['plug:files-git-other:key']).toBeUndefined();
  delete storage[bookmarks];
  migratePreferences(storage);
  expect(storage[bookmarks]).toBeUndefined();
  expect(storage[old + '/multiagent-git:multiagent-git.bookmarks']).toBe('saved');
});
