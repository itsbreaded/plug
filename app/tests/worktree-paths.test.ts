import { describe, expect, it } from 'vitest';
import { normalizeWorktreePath, worktreePathKey } from '../packages/default-bundle/mods/git-worktrees/paths.js';

describe('worktree target paths', () => {
  it.each(['C:\\trees', 'C:\\trees\\', 'C:\\trees\\sub\\..'])('normalizes %s before joining', (root) => {
    expect(normalizeWorktreePath(root)).toBe('C:/trees');
  });

  it('preserves drive and network roots and their comparison rules', () => {
    expect(normalizeWorktreePath('C:\\')).toBe('C:/');
    expect(normalizeWorktreePath('\\\\server\\share\\..\\Trees')).toBe('//server/share/Trees');
    expect(worktreePathKey('c:/TREES//topic')).toBe(worktreePathKey('C:\\trees\\topic'));
    expect(worktreePathKey('/Trees/topic')).not.toBe(worktreePathKey('/trees/topic'));
  });
});
