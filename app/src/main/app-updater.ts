import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { AppUpdater } from 'electron-updater';
import type { AppUpdateStatus } from '../shared/bridge';

type UpdateOptions = {
  publish: (status: AppUpdateStatus) => void;
  log: (event: string, data?: Record<string, unknown>) => void;
};

export function createAppUpdates({ disabled, publish, log }: UpdateOptions & { disabled: boolean }) {
  const currentVersion = app.getVersion();
  if (!disabled && process.platform === 'win32' && app.isPackaged &&
      existsSync(join(process.resourcesPath, 'app-update.yml'))) {
    try {
      const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
      const service = bindAppUpdater(autoUpdater, currentVersion, { publish, log });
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

export function bindAppUpdater(updater: AppUpdater, currentVersion: string, { publish, log }: UpdateOptions) {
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

  updater.logger = null;
  updater.allowPrerelease = false;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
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
      updater.quitAndInstall(true, true);
    }),
  };
}
