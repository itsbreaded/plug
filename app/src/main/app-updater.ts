import { UnixUpdater } from './unix-updater';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { AppUpdateStatus } from '../shared/bridge';

interface UpdateDriver {
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'update-available', listener: (info: { version: string }) => void): unknown;
  on(event: 'update-not-available', listener: () => void): unknown;
  on(event: 'download-progress', listener: (info: { percent: number }) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(silent: boolean, restart: boolean): void | Promise<void>;
}

type UpdateOptions = {
  publish: (status: AppUpdateStatus) => void;
  log: (event: string, data?: Record<string, unknown>) => void;
};

export function createAppUpdates({ disabled, publish, log }: UpdateOptions & { disabled: boolean }) {
  const currentVersion = app.getVersion();
  const windows = process.platform === 'win32' && existsSync(join(process.resourcesPath, 'app-update.yml'));
  const unix = (process.platform === 'linux' && process.arch === 'x64' && process.execPath === '/opt/Plug/plug-desktop') ||
    (process.platform === 'darwin' && process.arch === 'arm64');
  if (!disabled && app.isPackaged && (windows || unix)) {
    try {
      const updater = windows
        ? (require('electron-updater') as typeof import('electron-updater')).autoUpdater
        : new UnixUpdater(process.platform === 'linux' ? 'linux' : 'darwin', currentVersion, () => {
          app.relaunch({ execPath: process.execPath, args: [] });
          app.quit();
        });
      const service = bindAppUpdater(updater, currentVersion, { publish, log });
      const startup = setTimeout(() => void service.check(), 10_000);
      const interval = setInterval(() => void service.check(), 60 * 60_000);
      app.once('will-quit', () => {
        clearTimeout(startup);
        clearInterval(interval);
      });
      return service;
    } catch (error) {
      log('failed', { message: error instanceof Error ? error.message : String(error) });
      return unavailableService({ phase: 'error', currentVersion });
    }
  }
  return unavailableService({ phase: 'unavailable', currentVersion });
}

function unavailableService(status: AppUpdateStatus) {
  return { status: () => status, check: async () => {}, install: async () => {} };
}

export function bindAppUpdater(updater: UpdateDriver, currentVersion: string, { publish, log }: UpdateOptions) {
  let status: AppUpdateStatus = { phase: 'idle', currentVersion };
  const getStatus = () => status;
  function setStatus(next: Omit<AppUpdateStatus, 'currentVersion'>): void {
    status = { currentVersion, ...next };
    publish(status);
  }
  function reportError(error: unknown): void {
    log('failed', { message: error instanceof Error ? error.message : String(error) });
    setStatus({ phase: 'error', availableVersion: status.availableVersion });
  }

  if (!(updater instanceof UnixUpdater)) {
    Object.assign(updater, { logger: null, allowPrerelease: false, autoDownload: false, autoInstallOnAppQuit: false });
  }
  updater.on('error', reportError);
  updater.on('update-available', ({ version }: { version: string }) => {
    setStatus({ phase: 'available', availableVersion: version });
    log('available', { version });
  });
  updater.on('update-not-available', () => setStatus({ phase: 'current' }));
  updater.on('download-progress', ({ percent }: { percent: number }) => {
    const progress = Math.max(0, Math.min(100, Math.floor(percent)));
    if (status.phase === 'downloading' && progress !== status.progress) {
      setStatus({ phase: 'downloading', availableVersion: status.availableVersion, progress });
    }
  });

  let operationInFlight = false;
  const run = async (operation: () => Promise<void>) => {
    if (operationInFlight) return;
    operationInFlight = true;
    try {
      await operation();
    } catch (error) {
      if (status.phase !== 'error') reportError(error);
    } finally {
      operationInFlight = false;
    }
  };
  return {
    status: getStatus,
    check: () => run(async () => {
      if (status.phase === 'installing') return;
      setStatus({ phase: 'checking' });
      await updater.checkForUpdates();
      if (status.phase === 'checking') setStatus({ phase: 'unavailable' });
    }),
    install: () => run(async () => {
      const version = status.availableVersion;
      if (!version || (status.phase !== 'available' && status.phase !== 'error')) return;
      setStatus({ phase: 'downloading', availableVersion: version, progress: 0 });
      await updater.downloadUpdate();
      if (getStatus().phase !== 'downloading') return;
      log('downloaded', { version });
      setStatus({ phase: 'installing', availableVersion: version });
      await updater.quitAndInstall(true, true);
    }),
  };
}
