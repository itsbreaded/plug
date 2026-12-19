import { mkdtemp, readdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { editorArgs, openScrollback } from '../src/main/scrollback-editor';

describe('local scrollback editor', () => {
  it('preserves Windows paths, flags, escaped quotes and empty arguments', () => {
    expect(editorArgs('"C:\\Program Files\\ed.exe" --wait "a b" \\"x\\" ""', true))
      .toEqual(['C:\\Program Files\\ed.exe', '--wait', 'a b', '"x"', '']);
    expect(editorArgs('ed "C:\\dir\\\\"', true)).toEqual(['ed', 'C:\\dir\\']);
  });

  it('keeps shell expressions literal and handles quoted Unix arguments', () => {
    expect(editorArgs("ed --wait 'a b' c\\ d $HOME ; echo", false))
      .toEqual(['ed', '--wait', 'a b', 'c d', '$HOME', ';', 'echo']);
  });

  it('removes the temporary copy if the editor cannot start', async () => {
    const root = await mkdtemp(join(tmpdir(), 'plug-editor-test-'));
    try {
      for (const key of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(key, root);
      vi.stubEnv('VISUAL', '"' + join(root, 'missing-editor') + '"');
      await expect(openScrollback('fixture', new AbortController().signal, vi.fn()))
        .rejects.toMatchObject({ code: 'scrollback_editor_failed' });
      expect(await readdir(root)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
      await rmdir(root);
    }
  });

  it.each([true, false])('refuses empty or incomplete editor commands (Windows %s)', windows => {
    expect(() => editorArgs('"" --wait', windows)).toThrow();
    expect(() => editorArgs('ed "a', windows)).toThrow();
  });
});
