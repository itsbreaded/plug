import { ensureCodeWindow } from 'monaco-editor/base/browser/window.js';
import { editor, languages, Range } from 'monaco-editor/editor/editor.api.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/editor/contrib/comment/browser/comment.js';
// Language workers can load these features after standalone services freeze.
// Register their dependencies before the first editor (including plain text).
import 'monaco-editor/editor/contrib/codelens/browser/codeLensCache.js';
import 'monaco-editor/editor/common/services/treeViewsDndService.js';
import 'monaco-editor/editor/contrib/documentSymbols/browser/outlineModel.js';
import 'monaco-editor/editor/contrib/find/browser/findController.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/editor/contrib/tokenization/browser/tokenization.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import 'monaco-editor/languages/definitions/javascript/register.js';
import 'monaco-editor/languages/definitions/typescript/register.js';
import 'monaco-editor/languages/definitions/css/register.js';
import 'monaco-editor/languages/definitions/html/register.js';
import 'monaco-editor/languages/definitions/python/register.js';
import 'monaco-editor/languages/definitions/rust/register.js';
import 'monaco-editor/languages/definitions/markdown/register.js';
import 'monaco-editor/languages/definitions/yaml/register.js';
import 'monaco-editor/languages/definitions/powershell/register.js';

import 'monaco-editor/languages/definitions/shell/register.js';
import 'monaco-editor/languages/definitions/sql/register.js';
import 'monaco-editor/languages/definitions/cpp/register.js';
import 'monaco-editor/languages/definitions/csharp/register.js';
import 'monaco-editor/languages/definitions/go/register.js';

import 'monaco-editor/languages/features/typescript/register.js';
import 'monaco-editor/languages/features/json/register.js';
import 'monaco-editor/editor/browser/widget/diffEditor/diffEditor.contribution.js';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution.js';
import 'monaco-editor/editor/contrib/gotoError/browser/gotoError.js';
export { editor, languages, Range, applyTheme };

// Monaco keys its animation queues by window ID. A closed popup can leave
// a frame pending, so each new host must have a distinct identity.
let windowId = 1;
export function prepareWindow(host) {
  if (host !== window && typeof host.vscodeWindowId !== 'number') ensureCodeWindow(host, ++windowId);
}

let palette;
function applyTheme(background, foreground) {
  const key = background + foreground;
  if (palette === key) return;
  const [r, g, b] = background.slice(1).match(/../g).map(pair => parseInt(pair, 16));
  editor.defineTheme('plug-files', {
    base: r * .299 + g * .587 + b * .114 < 128 ? 'vs-dark' : 'vs',
    inherit: true, rules: [],
    colors: { 'editor.background': background, 'editor.foreground': foreground,
      'editorGutter.background': background },
  });
  editor.setTheme('plug-files');
  palette = key;
}

export function mount(container, state, changed) {
  const { language, readonly, soft_wrap, font_family } = state.options;
  const id = languages.getLanguages().find(item =>
    item.id === language || item.extensions?.includes('.' + language))?.id;
  // The document owns undo history across switches. The surface owns the view.
  state.sourceModel ??= editor.createModel(state.text, id ?? 'plaintext');
  const model = state.sourceModel;
  let view;
  try {
    view = editor.create(container, {
      model, readOnly: !!readonly, automaticLayout: true, minimap: { enabled: false },
      wordWrap: soft_wrap ? 'on' : 'off', fontFamily: font_family || 'monospace',
      scrollBeyondLastLine: false, lineNumbersMinChars: 3, overviewRulerLanes: 0,
      fixedOverflowWidgets: false, padding: { top: 8 },
    });
  } catch (error) {
    model.dispose();
    state.sourceModel = null;
    throw error;
  }
  let fontSize;
  view.restoreViewState(state.sourceView ?? null);
  // A cached model can outlive its surface. Read once on attachment, then
  // synchronize on actual changes instead of flattening the buffer every render.
  let syncedText = model.getValue();
  view.onDidChangeModelContent(() => {
    syncedText = model.getValue();
    if (syncedText !== state.text) changed(syncedText);
  });
  return {
    openFind: () => view.getAction('actions.find').run(),
    focus: () => view.focus(),
    blur: () => container.getRootNode().activeElement?.blur(),
    get selectionStart() { return model.getOffsetAt(view.getSelection().getStartPosition()); },
    get selectionEnd() { return model.getOffsetAt(view.getSelection().getEndPosition()); },
    setSelectionRange(start, end) {
      const range = Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end));
      view.setSelection(range);
      view.revealRangeInCenterIfOutsideViewport(range);
    },
    update(size, background, foreground) {
      if (state.text !== syncedText) model.setValue(state.text);
      if (size !== fontSize) {
        fontSize = size;
        view.updateOptions({ fontSize });
      }
      applyTheme(background, foreground);
    },
    dispose() {
      state.sourceView = view.saveViewState();
      view.dispose();
      if (readonly) {
        model.dispose();
        state.sourceModel = null;
      }
    },
  };
}
