import { plugin } from './panel.js';
import workspace from './views/files-git/index.mjs';
import image from './views/files-git-image/index.mjs';
import notes from './views/files-git-notes/index.mjs';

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
  'files-git': workspace,
  'files-git-image': image,
  'files-git-notes': notes,
}, 'files-git', [
  { title: 'Preview HTML in Files & Git', command: 'files-git.browser-preview', words: 'html browser preview pane' },
  { title: 'Close HTML preview', command: 'files-git.browser-close', words: 'html browser preview pane' },
]);

export default {
  ...filesGit,
  activate() {
    try {
      migratePreferences(localStorage);
    } catch (error) {
      console.warn('Files & Git could not copy saved preferences', error);
    }
  },
};
