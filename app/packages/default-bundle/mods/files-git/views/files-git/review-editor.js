import { feedbackActions } from '../../feedback.js';
import { editorStyles } from '../../workers.js';

// Each mounted comparison owns its models. No global Monaco instance or stylesheet.
export function createReviewEditor(React) {
  const h = React.createElement;
  return function Review({ id, feedback, before, after, path, owner, ignoreWhitespace, size, full, context, palette, split }) {
    const host = React.useRef(null);
    const editor = React.useRef(null);
    const [error, report] = React.useState('');
    const theme = React.useRef(null);
    const options = React.useRef(null);
    options.current = {
      ignoreTrimWhitespace: !!ignoreWhitespace,
      renderSideBySide: !!split, useInlineViewWhenSpaceIsLimited: false,
      hideUnchangedRegions: { enabled: !full, contextLineCount: context ?? 3 },
      fontSize: size || 14,
    };
    React.useLayoutEffect(() => {
      let cancelled = false;
      const cleanups = [];
      const element = host.current;
      report('');
      import('../../generated/engine.js').then(engine => {
        if (cancelled) return;
        const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
        const doc = element.ownerDocument;
        engine.prepareWindow(doc.defaultView);
        const style = doc.createElement('style');
        style.textContent = editorStyles(engine.css, doc);
        const container = doc.createElement('div');
        container.style.cssText = 'position:absolute;inset:0';
        root.replaceChildren(style, container);
        cleanups.push(() => root.replaceChildren());
        const lang = engine.languages.getLanguages().find(item =>
          item.extensions?.some(ext => path?.toLowerCase().endsWith(ext)))?.id ?? 'plaintext';
        const model = text => {
          const value = engine.editor.createModel(text, lang);
          cleanups.push(() => value.dispose());
          return value;
        };
        const original = model(before), modified = model(after);
        const view = engine.editor.createDiffEditor(container, {
          ...options.current, readOnly: true, originalEditable: false, automaticLayout: true,
          minimap: { enabled: false }, renderOverviewRuler: false, lineNumbersMinChars: 3, lineDecorationsWidth: 18,
          scrollBeyondLastLine: false, renderMarginRevertIcon: false,
          ariaLabel: 'File comparison', diffAlgorithm: 'advanced',
        });
        // Monaco carries manually expanded lines across option changes.
        // Reset those folds only for an explicit change of context or Hunks.
        let folds = options.current.hideUnchangedRegions;
        let resetFolds = false;
        editor.current = next => {
          const regions = next.hideUnchangedRegions;
          if (regions.enabled && (!folds.enabled || folds.contextLineCount !== regions.contextLineCount)) resetFolds = true;
          folds = regions;
          view.updateOptions(next);
        };
        cleanups.push(() => view.dispose());
        view.setModel({ original, modified });
        theme.current = engine.applyTheme;
        if (palette?.background && palette.foreground) engine.applyTheme(palette.background, palette.foreground);
        if (!owner) return;
        owner.range = owner.result?.initialRange;
        const left = view.getOriginalEditor(), right = view.getModifiedEditor();
        let first = true;
        const changed = view.onDidUpdateDiff(() => {
          if (resetFolds) {
            resetFolds = false;
            view.collapseAllUnchangedRegions();
          }
          // A deletion has no modified line to reveal. Monaco would scroll
          // to the empty placeholder below the entire removed file.
          if (first && after && before) view.revealFirstDiff();
          first = false;
        });
        cleanups.push(() => changed.dispose());
        const api = owner.comparisonView = {
          move(direction) { view.goToDiff(direction < 0 ? 'previous' : 'next'); },
          reveal(row, start, end) {
            if (!row) return;
            const target = row.newLine != null || row.number ? right : left;
            const line = row.newLine ?? row.number ?? row.oldLine;
            target.setSelection(new engine.Range(line, start + 1, line, end + 1));
            target.revealLineInCenter(line);
          },
        };
        cleanups.push(() => { if (owner.comparisonView === api) owner.comparisonView = null; });
        for (const [side, pane] of [['old', left], ['new', right]]) {
          if (feedback) cleanups.push(feedbackActions(pane, path, feedback));
          const listener = pane.onDidChangeCursorSelection(({ selection }) => {
            const first = selection.startLineNumber;
            const last = Math.max(first, selection.endLineNumber - Number(selection.endColumn === 1));
            owner.range = { side, first, last };
          });
          cleanups.push(() => listener.dispose());
        }
      }).catch(e => { if (!cancelled) report(e.message || String(e)); });
      return () => {
        cancelled = true;
        theme.current = null;
        editor.current = null;
        for (const cleanup of cleanups.reverse()) cleanup();
      };
    }, [before, after, owner, path]);
    React.useLayoutEffect(() => {
      if (palette?.background && palette.foreground) theme.current?.(palette.background, palette.foreground);
    }, [palette?.background, palette?.foreground]);
    React.useLayoutEffect(() => { editor.current?.(options.current); }, [full, context, size, split, ignoreWhitespace]);
    return h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 } },
      error && h('span', { role: 'alert' }, error),
      h('div', { ref: host, 'data-files-id': id, style: { position: 'relative', flex: 1, minHeight: 0 } }));
  };
}
