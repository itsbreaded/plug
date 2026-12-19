import { ensureCodeWindow } from 'monaco-editor/base/browser/window.js';
import { editor, languages, Range, Uri, KeyCode, KeyMod } from 'monaco-editor/editor/editor.api.js';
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


import 'monaco-editor/languages/features/json/register.js';
import 'monaco-editor/editor/browser/widget/diffEditor/diffEditor.contribution.js';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution.js';
import 'monaco-editor/editor/contrib/gotoError/browser/gotoError.js';
import { getJavaScriptWorker, getTypeScriptWorker, javascriptDefaults, typescriptDefaults,
  ModuleResolutionKind, ModuleKind, JsxEmit } from 'monaco-editor/languages/features/typescript/register.js';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/editor/contrib/documentSymbols/browser/documentSymbols.js';
import 'monaco-editor/editor/contrib/gotoSymbol/browser/link/goToDefinitionAtPosition.js';
import 'monaco-editor/editor/contrib/gotoSymbol/browser/goToCommands.js';
import 'monaco-editor/editor/contrib/parameterHints/browser/parameterHints.js';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import 'monaco-editor/editor/standalone/browser/referenceSearch/standaloneReferenceSearch.js';
import 'monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess.js';
import 'monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoSymbolQuickAccess.js';
import 'monaco-editor/editor/standalone/browser/quickAccess/standaloneCommandsQuickAccess.js';

for (const defaults of [javascriptDefaults, typescriptDefaults]) {
  defaults.setCompilerOptions({ ...defaults.getCompilerOptions(), allowJs: true, jsx: JsxEmit.Preserve,
    module: ModuleKind.ESNext, moduleResolution: ModuleResolutionKind.NodeJs });
}

// Only the mounted editor borrows dependency models. Never register them as drafts.
function navigation(view, model, workspace) {
  const dependencies = new Map();
  let disposed = false;
  const opener = editor.registerEditorOpener({
    openCodeEditor(source, resource, target) {
      const match = dependencies.get(resource.toString());
      if (disposed || source !== view || !match) return false;
      workspace.open(match.path, target, view.getPosition());
      return true;
    },
  });
  const language = model.getLanguageId();
  async function syncImports() {
    if (language !== 'typescript' && language !== 'javascript') return;
    const service = await (language === 'javascript' ? getJavaScriptWorker() : getTypeScriptWorker());
    if (disposed) return;
    const worker = await service(model.uri);
    if (disposed) return;
    const groups = await worker.importCandidates(model.uri.toString());
    if (disposed || !groups.length) return;
    const prefix = model.uri.path.slice(0, model.uri.path.indexOf('/', 1) + 1);
    const paths = groups.map(group => group.map(name => Uri.parse(name).path)
      .filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length)));
    const sources = await workspace.read(paths);
    if (disposed) return;
    for (const [path, text] of sources) {
      const uri = model.uri.with({ path: prefix + path });
      if (editor.getModel(uri)) continue;
      const defaults = language === 'javascript' ? javascriptDefaults : typescriptDefaults;
      // Extra libraries trigger revalidation once the asynchronous reads finish.
      // The matching model also supplies Peek with a readable source buffer.
      const lib = defaults.addExtraLib(text, uri.toString(true));
      dependencies.set(uri.toString(), { path, lib, model: editor.createModel(text, 'plaintext', uri) });
    }
  }
  syncImports().catch(error => {
    if (!disposed) console.warn('Files & Git could not load imports', error);
  });
  for (const [direction, key] of [['Back', KeyCode.LeftArrow], ['Forward', KeyCode.RightArrow]]) {
    view.addAction({
      id: 'plug.go' + direction, label: 'Go ' + direction, keybindings: [KeyMod.Alt | key],
      contextMenuGroupId: 'navigation', contextMenuOrder: direction === 'Back' ? 8 : 9,
      run: () => workspace.move(direction, view.getPosition()),
    });
  }
  return () => {
    disposed = true;
    opener.dispose();
    for (const entry of dependencies.values()) {
      entry.lib.dispose();
      entry.model.dispose();
    }
  };
}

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

export function mount(container, state, changed, workspace) {
  const { language, readonly, soft_wrap, font_family } = state.options;
  const id = languages.getLanguages().find(item =>
    item.id === language || item.extensions?.includes('.' + language))?.id;
  // The document owns undo history across switches. The surface owns the view.
  if (!state.sourceModel) {
    const uri = workspace && Uri.from({ scheme: 'file', path: '/plug-' + crypto.randomUUID() + '/' + workspace.relative });
    state.sourceModel = editor.createModel(state.text, id ?? 'plaintext', uri);
  }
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
  const release = workspace && navigation(view, model, workspace);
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
      release?.();
      view.dispose();
      if (readonly) {
        model.dispose();
        state.sourceModel = null;
      }
    },
  };
}
