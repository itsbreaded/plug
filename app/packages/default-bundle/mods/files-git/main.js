import {plugin} from './panel.js';
import view0 from './views/files-git/index.mjs';
import view1 from './views/files-git-image/index.mjs';
import view2 from './views/files-git-notes/index.mjs';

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

const filesGit = plugin("files-git", {
  ["files-git"]: view0,
  ["files-git-image"]: view1,
  ["files-git-notes"]: view2
}, "files-git", [{"title":"Preview HTML in Files & Git","command":"files-git.browser-preview","words":"html browser preview pane"},{"title":"Close HTML preview","command":"files-git.browser-close","words":"close html browser preview"}]);

export default {
  ...filesGit,
  activate() {
    migratePreferences(localStorage);
  },
};
