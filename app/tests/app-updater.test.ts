import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { bindAppUpdater } from '../src/main/app-updater';

vi.mock('electron', () => ({ app: {} }));

function fixture() {
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(async () => { updater.emit('update-available', { version: '2.0.0' }); }),
    downloadUpdate: vi.fn<() => Promise<string[]>>().mockResolvedValue(['setup.exe']),
    quitAndInstall: vi.fn(),
  });
  const log = vi.fn();
  const service = bindAppUpdater(updater as unknown as Parameters<typeof bindAppUpdater>[0], '1.0.0',
    { publish: vi.fn(), log });
  return { updater, service, log };
}

it('checks without downloading and installs silently with a relaunch after one explicit click', async () => {
  const { updater, service } = fixture();
  await service.check();
  expect(service.status()).toMatchObject({ phase: 'available', availableVersion: '2.0.0' });
  expect(updater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false });
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
  const download = Promise.withResolvers<string[]>();
  updater.downloadUpdate.mockReturnValueOnce(download.promise);
  const installing = service.install();
  updater.emit('download-progress', { percent: 35.9 });
  expect(service.status()).toMatchObject({ phase: 'downloading', progress: 35 });
  await Promise.all([service.install(), service.check()]);
  expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  download.resolve(['setup.exe']);
  await installing;
  expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true);
  expect(service.status()).toMatchObject({ phase: 'installing' });
});

it('retains the update for retry when a download fails', async () => {
  const { updater, service, log } = fixture();
  await service.check();
  updater.downloadUpdate.mockRejectedValueOnce(new Error('connection lost'));
  await service.install();
  expect(service.status()).toMatchObject({ phase: 'error', availableVersion: '2.0.0' });
  expect(log).toHaveBeenCalledWith('failed', { message: 'connection lost' });
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  await service.install();
  expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true);
});

it('keeps the same release available after an asynchronous installer refusal', async () => {
  const { updater, service } = fixture();
  await service.check();
  updater.quitAndInstall.mockRejectedValueOnce(new Error('authorization declined'));
  await service.install();
  expect(service.status()).toMatchObject({ phase: 'error', availableVersion: '2.0.0' });
  await service.install();
  expect(updater.downloadUpdate).toHaveBeenCalledTimes(2);
  expect(service.status().phase).toBe('installing');
});
