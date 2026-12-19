import { describe, expect, it } from 'vitest';
import { hasActiveWorktreeFolder, normalizeWorktreePath, worktreePathKey } from '../packages/default-bundle/mods/files-git/worktrees/paths.js';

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

  it('compares resolved descendants and propagates unresolved folder errors', async () => {
    const realpath = async (path: string) => {
      if (path === 'C:/alias/sub') return 'C:/CHECKOUT/sub';
      if (path === 'C:/unknown') throw new Error('Could not resolve active folder');
      return path;
    };
    expect(await hasActiveWorktreeFolder('C:/checkout', ['C:/alias/sub'], realpath)).toBe(true);
    expect(await hasActiveWorktreeFolder('C:/checkout', ['C:/checkout-other'], realpath)).toBe(false);
    await expect(hasActiveWorktreeFolder('C:/checkout', ['C:/unknown'], realpath)).rejects.toThrow('Could not resolve active folder');
  });
});
