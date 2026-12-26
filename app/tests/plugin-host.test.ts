import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppStorage } from '../src/main/storage';
import { expect, test, vi } from 'vitest';
import { invokeHost } from '../src/main/plugin-host';

vi.mock('node:fs/promises', { spy: true });
vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }));

test('HTTP deadlines cover headers and the entire body and reject invalid timeouts', async ({ onTestFinished }) => {
  const server = createServer((req, res) => {
    if (req.url === '/body') res.write('partial');
    if (req.url === '/ok') res.end('ready');
  });
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing HTTP fixture');
  const signal = new AbortController().signal;
  const request = (path: string, timeoutMs?: number) => invokeHost({
    kind: 'request', options: { url: 'http://127.0.0.1:' + address.port + path, timeoutMs },
  }, signal);
  for (const value of [0, -1, 1.5, NaN, 2147483648]) {
    await expect(request('/ok', value)).rejects.toThrow(/Invalid HTTP timeoutMs/);
  }
  await expect(request('/headers', 100)).rejects.toThrow(/timed out/);
  await expect(request('/body', 100)).rejects.toThrow(/timed out/);
  await expect(request('/ok')).resolves.toMatchObject({ status: 200, body: 'ready' });
});

test('optional text reads distinguish absent files from empty and invalid sources', async ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'plug-read-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'override.toml');
  const { signal } = new AbortController();
  const read = () => invokeHost({ kind: 'readTextIfExists', path }, signal);
  await expect(read()).resolves.toBeNull();
  await expect(invokeHost({ kind: 'readText', path }, signal)).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(invokeHost({ kind: 'readTextIfExists', path: root }, signal)).rejects.toThrow();
  await invokeHost({ kind: 'writeText', path, text: '' }, signal);
  await expect(read()).resolves.toBe('');
});

test('the directory picker is window-owned and ignores results after unload', async () => {
  const { dialog } = await import('electron');
  const show = vi.mocked(dialog.showOpenDialog);
  const owner = { isDestroyed: () => false } as Electron.BrowserWindow;
  const controller = new AbortController();
  const pick = () => invokeHost({ kind: 'pickDirectory', pluginId: 'demo', purpose: 'default' }, controller.signal, owner);
  show.mockResolvedValueOnce({ canceled: true, filePaths: [] });
  expect(await pick()).toBeNull();
  expect(show).toHaveBeenCalledWith(owner, { properties: ['openDirectory'], defaultPath: homedir() });
  show.mockResolvedValue({ canceled: false, filePaths: ['C:\\My Mods'] });
  expect(await pick()).toBe('C:\\My Mods');
  show.mockImplementationOnce(async () => {
    controller.abort();
    return { canceled: false, filePaths: ['stale'] };
  });
  await expect(pick()).rejects.toThrow(/abort/i);
});

test('closing the picker owner cancels the result without changing folder history', async ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'plug-owner-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const storage = new AppStorage({ appHome: root, bundledDir: root });
  const show = vi.mocked((await import('electron')).dialog.showOpenDialog);
  const request = { kind: 'pickDirectory' as const, pluginId: 'demo', purpose: 'folder', frame: 'child' };
  const signal = new AbortController().signal;
  let closed = false;
  const owner = { isDestroyed: () => closed } as Electron.BrowserWindow;
  show.mockClear().mockImplementationOnce(async () => {
    closed = true;
    return { canceled: false, filePaths: [root] };
  });
  expect(await invokeHost(request, signal, owner, storage)).toBeNull();
  expect(storage.pickerDirectory(JSON.stringify(['demo', 'folder']))).toBeFalsy();
  expect(await invokeHost(request, signal, owner, storage)).toBeNull();
  expect(await invokeHost(request, signal, undefined, storage)).toBeNull();
  expect(show).toHaveBeenCalledTimes(1);
});

test('directory history survives restart per plugin and control, skipping missing folders', async ({ onTestFinished }) => {
  const appHome = mkdtempSync(join(tmpdir(), 'plug-picker-'));
  onTestFinished(() => rmSync(appHome, { recursive: true, force: true }));
  const first = join(appHome, 'first');
  mkdirSync(first);
  const { dialog } = await import('electron');
  const show = vi.mocked(dialog.showOpenDialog);
  const owner = { isDestroyed: () => false } as Electron.BrowserWindow;
  async function pick(pluginId: string, purpose: string, start: string, select?: string) {
    show.mockResolvedValueOnce({ canceled: !select, filePaths: select ? [select] : [] });
    const storage = new AppStorage({ appHome, bundledDir: appHome });
    await invokeHost({ kind: 'pickDirectory', pluginId, purpose }, new AbortController().signal, owner, storage);
    expect(show).toHaveBeenLastCalledWith(owner, { properties: ['openDirectory'], defaultPath: start });
  }
  await pick('a', 'mods', homedir(), first);
  await pick('a', 'import', homedir(), appHome);
  await pick('b', 'mods', homedir());
  await pick('a', 'mods', first);
  await pick('a', 'mods', first);
  rmSync(first, { recursive: true });
  await pick('a', 'mods', homedir());
  await pick('a', 'import', appHome);
});

test('a stalled directory check falls back once and leaves the remembered folder intact', async ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'plug-offline-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const storage = new AppStorage({ appHome: root, bundledDir: root });
  storage.rememberDirectory(JSON.stringify(['demo', 'folder']), root);
  const show = vi.mocked((await import('electron')).dialog.showOpenDialog);
  show.mockResolvedValue({ canceled: true, filePaths: [] });
  const owner = { isDestroyed: () => false } as Electron.BrowserWindow;
  const pick = () => invokeHost({ kind: 'pickDirectory', pluginId: 'demo', purpose: 'folder' },
    new AbortController().signal, owner, storage);
  vi.mocked(stat).mockImplementationOnce(() => new Promise<never>(() => {}));
  await pick();
  expect(show).toHaveBeenLastCalledWith(owner, { properties: ['openDirectory'], defaultPath: homedir() });
  await pick();
  expect(show).toHaveBeenLastCalledWith(owner, { properties: ['openDirectory'], defaultPath: root });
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

test('host deadlines stop a stalled process and reject invalid durations', async () => {
  const op = { kind: 'run' as const, file: process.execPath, args: ['-e', 'setInterval(()=>{},1000)'] };
  const signal = new AbortController().signal;
  await expect(invokeHost({ ...op, timeoutMs: 50 }, signal)).rejects.toThrow(/Process failed/);
  await expect(invokeHost({ ...op, timeoutMs: -1 }, signal)).rejects.toThrow(/Invalid process/);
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

test('embedded helpers ignore Node startup overrides without changing the parent environment', async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.stubEnv('NODE_OPTIONS', '--invalid-option');
  vi.stubEnv('NODE_PATH', 'external');
  const result = await invokeHost({
    kind: 'run', file: '@plug/node',
    args: ['-e', 'process.stdout.write(JSON.stringify([process.env.ELECTRON_RUN_AS_NODE, process.env.NODE_OPTIONS, process.env.NODE_PATH]))'],
  }, new AbortController().signal);
  expect(result).toEqual({ code: 0, stdout: '["1",null,null]', stderr: '' });
  expect(process.env.NODE_OPTIONS).toBe('--invalid-option');
});

test('host rejects non-HTTP requests and unknown operations', async () => {
  const signal = new AbortController().signal;
  await expect(invokeHost({ kind: 'request', options: { url: 'file:///plan' } }, signal)).rejects.toThrow(
    /HTTP/,
  );
  await expect(invokeHost({ kind: 'unknown' } as never, signal)).rejects.toThrow(/Unknown/);
});
