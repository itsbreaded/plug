import { editorFields } from './views/files-git/text-size.js';
import worktrees from './worktrees/main.js';
import { migrateSettings, panelFields } from './views/files-git/panel-settings.js';
import { markdownFolders } from './markdown-folders.js';
import { disposeWorkers } from './workers.js';
import { plugin } from './panel.js';
import { loadPanelPlacement } from './panel-placement.js';

// Copy this plugin's view preferences once, leaving rollback data intact.
export function migratePreferences(storage) {
  const marker = 'plug:files-git:migrated-v1';
  if (storage.getItem(marker)) return;
  const previous = 'compat:imported-multiagent-git';
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(previous + '/') && !key.startsWith(previous + ':shared:')) continue;
    const target = 'plug:files-git' + key.slice(previous.length).replaceAll('multiagent-git', 'files-git');
    if (storage.getItem(target) === null) storage.setItem(target, storage.getItem(key));
  }
  storage.setItem(marker, '1');
}

const filesGit = plugin('files-git', {
  'files-git': () => import('./views/files-git/index.mjs'),
  'files-git-image': () => import('./views/files-git-image/index.mjs'),
  'files-git-notes': () => import('./views/files-git-notes/index.mjs'),
}, 'files-git', [
  ...Object.entries({
    toggle: 'Toggle Files & Git',
    focus: 'Focus Files & Git',
    expand: 'Toggle Expanded View',
    detach: 'Detach Window',
    dock: 'Dock Window',
    settings: 'Open Settings',
    refresh: 'Refresh',
  }).map(([action, title]) => ({ title: 'Files & Git: ' + title, command: 'files-git.' + action })),
  { title: 'Preview HTML in Files & Git', command: 'files-git.browser-preview', words: 'html browser preview pane' },
  { title: 'Close HTML preview', command: 'files-git.browser-close', words: 'html browser preview pane' },
]);

export default {
  ...filesGit,
  commands: { ...filesGit.commands, ...worktrees.commands },
  panels: { ...filesGit.panels, ...worktrees.panels, markdownFolders },
  provideMenu: worktrees.provideMenu,
  settings: [
    ...worktrees.settings,
    { key: 'sourceTree', group: 'Git', label: 'Group changes by folder', type: 'boolean', default: false,
      description: 'Show a directory tree in Source Control instead of a flat list.' },
    ...panelFields,
    ...editorFields,
  ],
  async activate(ctx) {
    await loadPanelPlacement(ctx);
    try {
      migratePreferences(localStorage);
    } catch (error) {
      console.warn('Files & Git could not copy saved preferences', error);
    }
    await migrateSettings(ctx, worktrees.settings, suffix => {
      try {
        const key = 'shared:files-git.' + suffix;
        return JSON.parse(localStorage.getItem('plug:files-git:' + key) ??
          localStorage.getItem('plug:files-git/files-git:' + key) ?? 'null');
      } catch { return null; }
    });
    const stopReports = worktrees.activate(ctx);
    return () => {
      stopReports();
      disposeWorkers();
    };
  },
};
