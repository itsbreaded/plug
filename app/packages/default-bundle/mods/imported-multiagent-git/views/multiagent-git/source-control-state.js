export default function create(plugBindings) {
const WORKING_GROUP_KEYS = plugBindings.module10.WORKING_GROUP_KEYS;

const WORKING_TREE = plugBindings.module6.WORKING_TREE;


const WORKING_LABELS = { conflicts: "Merge Changes", staged: "Staged Changes", changes: "Changes",
  unpushed: "Committed (not pushed)" };
const WORKING_GROUPS = WORKING_GROUP_KEYS.map(group => [group, WORKING_LABELS[group]]);
const TREE_PREF = "multiagent-git.source-tree";

function newState() {
  return { mode: "Working Tree", base: "HEAD", target: WORKING_TREE, ancestor: false, closed: new Set(),
    selection: null, comparison: null, comparisonResolved: null, comparisonError: null, listVisible: true,
    snapshot: null, filesChanged: false,
    history: { commits: [], files: null, commit: null, loading: false, loaded: false, error: null } };
}

function sameFileEntry(a, b) {
  return a.path === b.path && a.status === b.status && a.oldPath === b.oldPath && a.code === b.code
    && a.untracked === b.untracked && a.refExists === b.refExists && a.draftOnly === b.draftOnly;
}

return { WORKING_LABELS: WORKING_LABELS, WORKING_GROUPS: WORKING_GROUPS, TREE_PREF: TREE_PREF, newState: newState, sameFileEntry: sameFileEntry };
}
