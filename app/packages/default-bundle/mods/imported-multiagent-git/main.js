import {plugin} from './panel.js';
import view0 from './views/multiagent-git/index.mjs';
import view1 from './views/multiagent-git-image/index.mjs';
import view2 from './views/multiagent-git-notes/index.mjs';

export default plugin("imported-multiagent-git", {
  ["multiagent-git"]: view0,
  ["multiagent-git-image"]: view1,
  ["multiagent-git-notes"]: view2
}, "multiagent-git", undefined, [{"title":"Preview HTML in Herdr browser","command":"multiagent-git.browser-preview","words":"html browser preview pane"},{"title":"Close HTML preview","command":"multiagent-git.browser-close","words":"close html browser preview"}]);
