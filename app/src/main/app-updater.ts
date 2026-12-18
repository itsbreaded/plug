import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { AppUpdateStatus } from '../shared/bridge';

export function createAppUpdates({ disabled, publish, log }: {
  disabled: boolean;
  publish: (status: AppUpdateStatus) => void;
  log: (event: string, data?: Record<string, unknown>) => void;
}): { status: () => AppUpdateStatus; check: () => Promise<void> } {
  const currentVersion = app.getVersion();
  let status: AppUpdateStatus = { phase: 'unavailable', currentVersion };
  const service = { status: () => status, check: async () => {} };
  if (disabled || process.platform !== 'win32' || !app.isPackaged ||
      !existsSync(join(process.resourcesPath, 'app-update.yml'))) return service;

  function setStatus(next: Omit<AppUpdateStatus, 'currentVersion'>): void {
    status = { currentVersion, ...next };
    publish(status);
  }

  function reportError(error: unknown): void {
    log('failed', { message: error instanceof Error ? error.message : String(error) });
    setStatus({ phase: 'error', availableVersion: status.availableVersion });
  }

  try {
    const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
    autoUpdater.logger = null;
    autoUpdater.allowPrerelease = false;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('error', reportError);
    autoUpdater.on('update-available', ({ version }) => {
      setStatus({ phase: 'downloading', availableVersion: version, progress: 0 });
    });
    autoUpdater.on('update-not-available', () => setStatus({ phase: 'current' }));
    autoUpdater.on('download-progress', ({ percent }) => {
      const progress = Math.max(0, Math.min(100, Math.floor(percent)));
      if (status.phase === 'downloading' && progress !== status.progress) {
        setStatus({ phase: 'downloading', availableVersion: status.availableVersion, progress });
      }
    });
    autoUpdater.on('update-downloaded', ({ version }) => {
      setStatus({ phase: 'ready', availableVersion: version });
      log('downloaded', { version });
    });
    setStatus({ phase: 'idle' });
    service.check = async () => {
      if (status.phase === 'checking' || status.phase === 'downloading' || status.phase === 'ready') return;
      setStatus({ phase: 'checking' });
      try {
        const result = await autoUpdater.checkForUpdates();
        await result?.downloadPromise;
      } catch (error) {
        if (service.status().phase !== 'error') reportError(error);
      }
    };
    const startup = setTimeout(() => void service.check(), 10_000);
    const interval = setInterval(() => void service.check(), 60 * 60_000);
    app.once('will-quit', () => {
      clearTimeout(startup);
      clearInterval(interval);
    });
  } catch (error) {
    reportError(error);
  }
  return service;
}
