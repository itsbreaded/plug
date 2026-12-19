import { mkdtemp, readFile, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { editorArgs, openScrollback } from '../src/main/scrollback-editor';

vi.mock('node:fs/promises', { spy: true });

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
      // Let the child's close event follow the spawn error before unlink resolves.
      const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(unlink).mockClear().mockImplementationOnce(async path => {
        await new Promise(resolve => setTimeout(resolve, 30));
        return fs.unlink(path);
      });
      await expect(openScrollback('fixture', new AbortController().signal, vi.fn()))
        .rejects.toMatchObject({ code: 'scrollback_editor_failed' });
      expect(await readdir(root)).toEqual([]);
      expect(unlink).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      await rmdir(root);
    }
  });

  it('removes the private copy after a successful editor exits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'plug-editor-test-'));
    try {
      for (const key of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(key, root);
      vi.stubEnv('PLUG_EDITOR_CAPTURE', join(root, 'capture'));
      const reader = "require('node:fs').copyFileSync(process.argv[1],process.env.PLUG_EDITOR_CAPTURE)";
      vi.stubEnv('VISUAL', '"' + process.execPath + '" -e "' + reader + '"');
      const started = vi.fn();
      await expect(openScrollback('fixture', new AbortController().signal, started)).resolves.toEqual({ opened: true });
      expect(started).toHaveBeenCalledOnce();
      await vi.waitFor(async () => expect(await readdir(root)).toEqual(['capture']), { timeout: 5000 });
      expect(await readFile(join(root, 'capture'), 'utf8')).toBe('fixture');
      await unlink(join(root, 'capture'));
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
