import { expect, test, vi } from 'vitest';
import { invokeHost } from '../src/main/plugin-host';

vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }));

test('the directory picker is window-owned and ignores results after unload', async () => {
  const { dialog } = await import('electron');
  const show = vi.mocked(dialog.showOpenDialog);
  const owner = { isDestroyed: () => false } as Electron.BrowserWindow;
  const controller = new AbortController();
  const pick = () => invokeHost({ kind: 'pickDirectory' }, controller.signal, owner);
  show.mockResolvedValueOnce({ canceled: true, filePaths: [] });
  expect(await pick()).toBeNull();
  expect(show).toHaveBeenCalledWith(owner, { properties: ['openDirectory'] });
  show.mockResolvedValue({ canceled: false, filePaths: ['C:\\My Mods'] });
  expect(await pick()).toBe('C:\\My Mods');
  show.mockImplementationOnce(async () => {
    controller.abort();
    return { canceled: false, filePaths: ['stale'] };
  });
  await expect(pick()).rejects.toThrow(/abort/i);
});

test('host keeps process arguments literal and returns nonzero exit codes', async () => {
  const result = await invokeHost(
    {
      kind: 'run',
      file: process.execPath,
      args: ['-e', 'console.log(process.argv[1]);process.exitCode=7', 'a & b'],
    },
    new AbortController().signal,
  );
  expect(result).toEqual({ code: 7, stdout: 'a & b\n', stderr: '' });
});

test('unloading aborts an outstanding subprocess', async () => {
  const controller = new AbortController();
  const job = invokeHost(
    {
      kind: 'run',
      file: process.execPath,
      args: ['-e', 'setTimeout(()=>{}, 10000)'],
    },
    controller.signal,
  );
  controller.abort();
  await expect(job).rejects.toThrow(/ABORT/);
});

test('host rejects non-HTTP requests and unknown operations', async () => {
  const signal = new AbortController().signal;
  await expect(invokeHost({ kind: 'request', options: { url: 'file:///plan' } }, signal)).rejects.toThrow(
    /HTTP/,
  );
  await expect(invokeHost({ kind: 'unknown' } as never, signal)).rejects.toThrow(/Unknown/);
});
