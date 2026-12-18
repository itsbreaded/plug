import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

export function startAppUpdates(log: (event: string, data?: Record<string, unknown>) => void): void {
  if (process.platform !== 'win32' || !app.isPackaged ||
      !existsSync(join(process.resourcesPath, 'app-update.yml'))) return;

  function reportError(error: unknown): void {
    log('failed', { message: error instanceof Error ? error.message : String(error) });
  }

  try {
    // Only the installed distribution includes the updater and its release feed.
    const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
    autoUpdater.logger = null;
    autoUpdater.allowPrerelease = false;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('error', reportError);
    autoUpdater.on('update-downloaded', ({ version }) => log('downloaded', { version }));

    const check = async () => {
      try {
        const result = await autoUpdater.checkForUpdates();
        await result?.downloadPromise;
      } catch {
        // electron-updater emits the error before rejecting.
      }
    };
    const startup = setTimeout(() => void check(), 10_000);
    const interval = setInterval(() => void check(), 60 * 60_000);
    app.once('will-quit', () => {
      clearTimeout(startup);
      clearInterval(interval);
    });
  } catch (error) {
    reportError(error);
  }
}
