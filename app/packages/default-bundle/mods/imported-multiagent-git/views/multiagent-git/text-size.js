export default function create(plugBindings) {
// Text sizes and the chosen Markdown view, kept in shared state so the file
// editor and every diff copy agree. Code text keeps one size; a Markdown
// preview keeps its own.
const setShared = plugBindings.actions.setShared;
const shared = plugBindings.actions.shared;


const VIEW_KEY = "multiagent-git.editorView";
const SIZE_MIN = 10, SIZE_MAX = 28;

function clampSize(value, fallback) {
  const size = Number(value);
  return Number.isFinite(size) ? Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size))) : fallback;
}

function editorView() {
  const saved = shared(VIEW_KEY);
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

function updateEditorView(patch) {
  setShared(VIEW_KEY, { ...editorView(), ...patch });
}

return { SIZE_MIN: SIZE_MIN, SIZE_MAX: SIZE_MAX, clampSize: clampSize, editorView: editorView, updateEditorView: updateEditorView };
}
