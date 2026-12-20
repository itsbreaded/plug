import { createReviewEditor } from './review-editor.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const React = plugBindings.ctx.React;
  const ReviewEditor = createReviewEditor(React);

  const settings = plugBindings.actions.settings;

  const browserPreviewMethods = plugBindings.browserPreview.browserPreviewMethods;

  const fileEditorLoadMethods = plugBindings.fileEditorLoad.fileEditorLoadMethods;
  const savedText = plugBindings.fileEditorLoad.savedText;

  const FindBar = plugBindings.findBar.FindBar;

  const ImageViewport = plugBindings.imagePreview.ImageViewport;

  const buildMarkdownSearch = plugBindings.markdown.buildMarkdownSearch;
  const markdownPreview = plugBindings.markdown.markdownPreview;

  const openWorkingExternal = plugBindings.openExternal.openWorkingExternal;

  const clampSize = plugBindings.textSize.clampSize;
  const editorView = plugBindings.textSize.editorView;
  const updateEditorView = plugBindings.textSize.updateEditorView;

  const button = plugBindings.widgets.button;
  const message = plugBindings.widgets.message;
  const tip = plugBindings.widgets.tip;

  class FileEditor {
    selected = null;
    mode = 'Source';
    rememberMode = true;
    imageViewport = new ImageViewport();
    svgSource = false;
    sourceOnly = false;
    tableSource = false;

    constructor(autoScroll, onSave, drafts = new Map(), isVisible = () => true, returnFocus = () => {}) {
      this.autoScroll = autoScroll;
      this.onSave = onSave;
      this.drafts = drafts;
      this.isVisible = isVisible;
      this.returnFocus = returnFocus;
      this.previewScroll = UI.target();
      this.find = new FindBar('file-find', {
        content: () => this.findContent(),
        reveal: (match) => this.revealFind(match),
        clear: () => this.restoreFindSelection(),
        restore: (cx) => {
          if (this.findMode() === 'Source') this.focusEditor(this.selected, cx);
          else returnFocus(cx);
        },
      });
      const saved = editorView();
      if (['Source', 'Preview', 'Split'].includes(saved.mode)) this.mode = saved.mode;
    }

    isFocused() {
      return this.editorFocused === true;
    }

    openFind(cx) {
      const surface = this.selected?.editor?.element;
      if (this.findMode() === 'Source' && surface?.openFind && !this.find.visible) {
        // A queued focus request from opening the file must not steal Find.
        if (this.selected.focusWhenReady?.view === this) this.selected.focusWhenReady = null;
        surface.openFind();
        return true;
      }
      return this.find.open(cx);
    }

    closeFind(cx, restore = true) {
      return this.find.close(cx, restore);
    }

    findMode() {
      const document = this.selected;
      if (
        this.access ||
        !document?.editor ||
        document.diskView ||
        this.displaysImage(document) ||
        (document.external && document.external !== 'html') ||
        (document.error && !document.saving && !this.dirty(document))
      )
        return null;
      const mode = this.viewMode(document);
      if (mode === 'Preview' && document.external === 'html') return null;
      return mode === 'Split' ? 'Source' : mode;
    }

    findContent() {
      const mode = this.findMode();
      if (!mode) return null;
      const document = this.selected,
        text = document.editor.value();
      if (mode === 'Table') return this.tableViewport.searchContent(text, document.delimiter);
      if (mode === 'Preview') {
        const scope = this.markdownFindScope(text, this.workingMarkdown(document, text));
        return { token: scope, entries: () => scope.getModel().entries };
      }
      // Textarea selection offsets use LF even when the disk text has mixed endings.
      return { token: text, entries: () => [{ id: 0, text: text.replace(/\r\n?/g, '\n') }] };
    }

    revealFind({ id, start, end }) {
      const mode = this.findMode();
      if (mode === 'Preview') {
        this.previewScroll.scroll_to_item(id);
      } else if (mode === 'Table') {
        this.tableViewport.reveal(id);
      } else if (mode === 'Source') {
        const editor = this.selected.editor,
          text = editor.value(),
          current = editor.selected_range();
        const previous = this.findSelection;
        // Only replace our own search selection. A selection the user made
        // while Find was open becomes the one to restore instead.
        const range =
          previous?.editor === editor &&
          previous.text === text &&
          previous.match.start === current.start &&
          previous.match.end === current.end
            ? previous.range
            : current;
        const match = { start, end };
        this.findSelection = { editor, text, range, match };
        editor.set_selected_range(match);
      }
    }

    restoreFindSelection() {
      const previous = this.findSelection;
      this.findSelection = null;
      if (!previous || previous.editor !== this.selected?.editor || previous.text !== previous.editor.value())
        return;
      const { editor, range, match } = previous,
        current = editor.selected_range();
      if (
        current.start === match.start &&
        current.end === match.end &&
        (current.start !== range.start || current.end !== range.end)
      )
        editor.set_selected_range(range);
    }

    markdownFindScope(text, prepared) {
      const cached = this.markdownSearch;
      if (cached?.text === text && cached.prepared === prepared) return cached;
      let model;
      return (this.markdownSearch = {
        text,
        prepared,
        getModel: () => (model ??= buildMarkdownSearch(text, prepared, this.softBreaks === true)),
      });
    }

    saveView() {
      if (this.rememberMode) updateEditorView('markdownMode', this.mode);
    }

    resizeText(preview, delta, cx) {
      const field = preview ? 'previewSize' : 'codeSize';
      const current = clampSize(editorView()[field], clampSize(settings().font_size, 14));
      updateEditorView(field, String(clampSize(current + delta, current)));
      cx.notify();
    }

    // A preview, table or image takes no keyboard: focus the panel itself, so
    // its shortcuts (Ctrl+F, Escape) still reach it instead of a hidden buffer.
    focusReader(cx) {
      if (this.selected) this.focusEditor(this.selected, cx);
      else this.returnFocus(cx);
    }

    focusEditor(document, cx, line = null) {
      // Only focus a target that render draws. An image, a table, a preview, a
      // disk diff or an error message replaces the editor surface: focusing the
      // buffer kept behind it would leave the keyboard nowhere.
      if (
        this.displaysImage(document) ||
        this.displaysTable(document) ||
        (document.external && document.external !== 'html') ||
        (document.editor && this.viewMode(document) === 'Preview') ||
        document.diskView ||
        (document.error && !this.dirty(document) && !document.saving)
      ) {
        // A request queued while the file was loading must not replay later
        // (createEditor does) and pull the keyboard out of an open Find bar.
        if (document.focusWhenReady?.view === this) document.focusWhenReady = null;
        if (!this.find.visible && this.isVisible()) this.returnFocus(cx);
        return;
      }
      const focus = (document.focusWhenReady = { view: this, line });
      if (!document.editor) return;
      cx.timer.after(0, () => {
        if (document.focusWhenReady !== focus) return;
        // A load in progress replays this request from attach() once the editor
        // exists; anything else means the surface is gone or Find owns keys.
        if (this.access) return;
        if (
          this.find.visible ||
          this.displaysImage(document) ||
          this.displaysTable(document) ||
          !this.isVisible() ||
          this.selected !== document
        ) {
          document.focusWhenReady = null;
          return;
        }
        document.focusWhenReady = null;
        const column = line?.startColumn ?? line?.column ?? 1;
        line = line?.startLineNumber ?? line?.lineNumber ?? line;
        if (line >= 1) {
          const text = document.editor.value();
          let offset = 0;
          for (let number = 1; number < line; number++) {
            const next = text.indexOf('\n', offset);
            if (next < 0) break;
            offset = next + 1;
          }
          const end = text.indexOf('\n', offset);
          offset = Math.min(offset + column - 1, end < 0 ? text.length : end);
          document.editor.set_selected_range({ start: offset, end: offset });
        }
        document.editor.focus();
      });
    }

    displaysImage(document) {
      return (
        document?.imageKind === 'image' || (document?.imageKind === 'svg' && !this.sourceOnly && !this.svgSource)
      );
    }

    displaysTable(document) {
      return !!document?.delimiter && !this.sourceOnly && !this.tableSource;
    }

    viewMode(document) {
      if (this.displaysTable(document)) return 'Table';
      if (document.external === 'html')
        return this.htmlSource || this.sourceOnly || document.truncated || document.conflict ? 'Source' : 'Preview';
      if (!document.markdown) return 'Source';
      return this.mode === 'Split' && !this.splitAvailable ? 'Source' : this.mode;
    }

    workingMarkdown(document, text) {
      const prepared = this.preparedMarkdown;
      return prepared?.document === document && prepared.text === text && prepared.root === this.root
        ? prepared.model
        : null;
    }

    openExternally(document, action, cx) {
      if (this.access || !this.isVisible() || this.selected !== document || this.sourceOnly || document.on)
        return;
      const scope = { root: this.root, on: document.on };
      this.htmlConfirm = null;
      cx.spawn(() => openWorkingExternal(document.path, scope, action));
      cx.notify();
    }

    changeSvgView(document, source, cx) {
      this.svgSource = source;
      this.closeFind(cx, !source);
      const root = this.root;
      cx.spawn((task) => this.read(document, task, root));
      if (source) this.focusEditor(document, cx);
      else this.focusReader(cx);
      cx.notify();
    }

    conflictControls(document, palette) {
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: 'none' } },
        message(
          document.saveError || document.error || 'File changed on disk. Your draft is preserved.',
          palette,
        ),
        UI.h(
          'div',
          { style: { display: 'flex', paddingInline: 7, gap: 4, alignItems: 'center' } },
          button(
            'compare-disk',
            document.diskView ? 'Back to Draft' : 'Compare with Disk',
            palette,
            (_event, cx) => {
              if (document.diskView) {
                document.diskView = null;
                cx.notify();
                this.focusEditor(document, cx);
              } else this.compareDisk(document, cx);
            },
          ),
          button('reload-disk', 'Reload from Disk', palette, (_event, cx) => {
            document.confirmReload = true;
            cx.notify();
          }),
        ),
        document.confirmReload
          ? UI.h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', paddingInline: 7, paddingBlock: 4, gap: 4 } },
              UI.h('div', {}, 'Discard your unsaved edits and reload the file?'),
              UI.h(
                'div',
                { style: { display: 'flex', gap: 4 } },
                button(
                  'confirm-reload',
                  document.reloading ? 'Reloading…' : 'Discard Draft & Reload',
                  palette,
                  (_event, cx) => this.reloadDisk(document, cx),
                ),
                button('cancel-reload', 'Cancel', palette, (_event, cx) => {
                  document.confirmReload = false;
                  cx.notify();
                }),
              ),
            )
          : null,
      );
    }

    renderDiskDiff(document, palette) {
      const view = document.diskView;
      if (view.text === undefined) return message(view.error || 'Reading file from disk…', palette);
      const after = savedText(document, document.editor.value());
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
        message('On disk \u2192 Unsaved draft', palette),
        view.text === after
          ? message('No text differences', palette)
          : React.createElement(ReviewEditor, {
              id: 'disk-draft-diff',
              split: view.split,
              before: view.text,
              after,
              path: document.path,
              size: clampSize(editorView().codeSize, settings().font_size || 14),
            }),
      );
    }

    renderImage(document, palette, toolbar) {
      const preview = document.preview;
      const sizing = (mode) =>
        button(
          `file-image-${mode ? 'actual' : 'fit'}`,
          mode ? 'Actual size' : 'Fit',
          palette,
          (_e, cx) => {
            this.imageViewport.setActual(mode);
            cx.notify();
          },
          this.imageViewport.actual === mode,
        );
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, minHeight: 0 } },
        UI.when(
          UI.decorate(
            toolbar ?? UI.h(UI.Toolbar, { label: 'File actions' }),
            {},
            document.imageKind === 'svg'
              ? button('file-svg-source', 'Source', palette, (_e, cx) => this.changeSvgView(document, true, cx))
              : null,
          ),
          !!preview?.path,
          (row) =>
            UI.decorate(
              row,
              {},
              sizing(false),
              sizing(true),
              UI.h(
                'div',
                { style: { fontSize: 11, color: palette.muted } },
                `${preview.width} × ${preview.height}`,
              ),
            ),
        ),
        this.dirty(document)
          ? message('Preview shows the saved SVG · unsaved edits are in Source', palette)
          : null,
        this.imageViewport.render('git-file-image', preview, palette),
      );
    }

    render(palette, expanded, { saveAndStage, toolbar, placeActions } = {}) {
      const document = this.selected;
      const svgPreview = document?.imageKind === 'svg' && !this.sourceOnly;
      const previewButton = () =>
        button('file-svg-preview', 'Preview', palette, (_e, cx) => this.changeSvgView(document, false, cx));
      const canHandOff = !!document && !document.on && !this.sourceOnly;
      const externalButton = (action, label, hint) =>
        button(
          `file-external-${action}`,
          label,
          palette,
          (_e, cx) => this.openExternally(document, action, cx),
          false,
          hint,
        );
      const revealButton = () =>
        externalButton('reveal', 'Show in folder', 'Show the file in its containing folder without opening it');
      const empty = (text, offerPreview = false, actions = []) =>
        UI.h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, minHeight: 0 } },
          !!toolbar ? toolbar : null,
          offerPreview ? UI.h('div', { style: { display: 'flex', paddingInline: 7 } }, previewButton()) : null,
          message(text, palette),
          actions.length > 0
            ? UI.h('div', { style: { display: 'flex', paddingInline: 7, gap: 3, flexWrap: 'wrap' } }, actions)
            : null,
        );
      if (this.access) return empty(this.access.error || 'Loading file…');
      if (this.displaysImage(document)) return this.renderImage(document, palette, toolbar);
      if (document?.external && document.external !== 'html') {
        const label =
          document.external === 'pdf' ? 'PDF' : document.external[0].toUpperCase() + document.external.slice(1);
        const hint =
          document.external === 'archive'
            ? 'Open the local archive in its system handler; the handler may extract files'
            : 'Open the local file with its system handler';
        return empty(
          `${label} file · no in-panel preview`,
          false,
          canHandOff ? [externalButton('open', 'Open externally', hint), revealButton()] : [],
        );
      }
      if (!document?.editor)
        return empty(
          document?.error || (document ? 'Loading file…' : 'Select a file'),
          svgPreview,
          document?.error && canHandOff ? [revealButton()] : [],
        );
      if (document.error && !this.dirty(document) && !document.saving)
        return empty(document.error, svgPreview, canHandOff ? [revealButton()] : []);
      this.splitAvailable = (expanded || this.wide === true) && !this.sourceOnly;
      const mode = this.viewMode(document);
      const table = mode === 'Table',
        split = mode === 'Split';
      const find = document.diskView ? null : this.find.render(palette);
      // Preview/Source/Split stay available for read-only or truncated files
      // too, local or remote.
      const markdownControls = document.markdown;
      const dirty = this.dirty(document);
      const showSave = dirty || document.saving;
      const previewShown = table || mode === 'Preview' || mode === 'Split';
      const fallback = clampSize(settings().font_size, 14);
      const codeSize = clampSize(editorView().codeSize, fallback);
      const previewSize = clampSize(editorView().previewSize, fallback);
      // Building the native editor beside a preview resets the preview's scroll.
      const source =
        table || mode === 'Preview'
          ? null
          : UI.h(UI.Field, {
              state: document.editor,
              workspace: this.explore?.(document),
              editor: true,
              'data-files-id': 'git-file-source',
              style: { flex: '1 1 0%', minHeight: 0, fontSize: codeSize },
            });
      const text = previewShown ? document.editor.value() : null;
      const prepared = document.markdown && previewShown ? this.workingMarkdown(document, text) : null;
      const findModel =
        mode === 'Preview' && find && this.find.query ? this.markdownFindScope(text, prepared).getModel() : null;
      const htmlPreview = document.external === 'html' && previewShown;
      const preview = htmlPreview
        ? plugBindings.browserPreview.render(text, {
            path: document.path, root: this.root, on: document.on, refresh: document.assetRefresh,
          })
        : document.markdown && previewShown
          ? markdownPreview(
              'markdown-preview',
              text,
              this.previewScroll,
              previewSize,
              prepared,
              findModel ? { model: findModel, active: this.find.active } : undefined,
              this.softBreaks === true,
            )
          : null;
      const body = table
        ? this.tableViewport.render(text, document.delimiter, previewSize, palette, this.find.active)
        : mode === 'Preview'
          ? preview
          : source;
      const modeButton = (option) =>
        button(
          `markdown-${option}`,
          option,
          palette,
          (_event, cx) => {
            if (this.mode === option) return;
            this.mode = option;
            this.closeFind(cx);
            this.saveView();
            this.prepareWorkingMarkdown(document, cx, true);
            cx.notify();
            // The button is not a focus target; hand the keyboard to whichever
            // surface the new mode renders (the editor, or the panel for a preview).
            this.focusReader(cx);
          },
          option === mode,
        );
      const tableButton = (source, label) =>
        button(
          `table-${label}`,
          label,
          palette,
          (_event, cx) => {
            if (this.tableSource === source) return;
            this.tableSource = source;
            this.closeFind(cx, !source);
            if (source) this.focusEditor(document, cx);
            else {
              if (document.focusWhenReady?.view === this) document.focusWhenReady = null;
              this.focusReader(cx);
            }
            cx.notify();
          },
          this.tableSource === source,
        );
      const htmlDocument = document.external === 'html';
      const htmlControls = canHandOff && htmlDocument;
      const htmlConfirm =
        htmlDocument && this.htmlConfirm?.document === document && this.htmlConfirm.root === this.root;
      const sizeButton = (id, label, delta) =>
        button(
          id,
          label,
          palette,
          (_event, cx) => this.resizeText(previewShown, delta, cx),
          false,
          `${delta < 0 ? 'Smaller' : 'Larger'} ${previewShown ? 'preview' : 'code'} text`,
        );
      const disk = document.diskView;
      const controls = [
        ...(disk?.text !== undefined && disk.text !== savedText(document, document.editor.value())
          ? [button('disk-draft-diff-mode', disk.split ? 'Inline' : 'Side by side', palette, (_e, cx) => {
              disk.split = !disk.split;
              cx.notify();
            })]
          : []),
        ...(svgPreview ? [previewButton()] : []),
        ...(markdownControls ? [modeButton('Source'), modeButton('Preview')] : []),
        ...(markdownControls && this.splitAvailable ? [modeButton('Split')] : []),
        ...(document.delimiter && !this.sourceOnly
          ? [tableButton(false, 'Table'), tableButton(true, 'Source')]
          : []),
        ...(!document.diskView && !htmlPreview
          ? [
              button(
                'file-find-open',
                'Find',
                palette,
                (_e, cx) => this.openFind(cx),
                this.find.visible,
                'Find in file (Ctrl+F / Cmd+F)',
              ),
            ]
          : []),
        ...(!htmlPreview ? [sizeButton('text-smaller', '-', -1), sizeButton('text-larger', '+', 1)] : []),
        ...(htmlDocument && !this.sourceOnly && !document.truncated && !document.conflict
          ? [UI.h(UI.SegmentedControl, {
              label: 'HTML view', compact: true, value: mode, style: { flex: 'none', width: '10em' },
              options: [
                { value: 'Source', label: 'Source', 'data-files-id': 'file-html-source' },
                { value: 'Preview', label: 'Preview', 'data-files-id': 'file-html-pane' },
              ],
              onChange: next => UI.invoke((_event, cx) => {
                if (this.selected !== document || this.access) return;
                if (next === 'Source') this.closeBrowserPreview(cx);
                else this.openBrowserPreview(document, cx);
              }),
            })]
          : []),
        ...(htmlControls && !htmlConfirm
          ? [
              button('file-html-open', 'Open in browser', palette, (_e, cx) => {
                if (this.selected !== document || this.access || this.sourceOnly) return;
                this.htmlConfirm = { document, root: this.root };
                cx.notify();
              }),
            ]
          : []),
      ];
      const actions = UI.decorate(
        toolbar ?? UI.h(UI.Toolbar, { label: 'File actions' }),
        {},
        controls,
        !toolbar && !placeActions ? UI.h('div', { style: { flex: '1 1 0%' } }) : null,
        dirty && !document.saving
          ? UI.decorate(tip(UI.h('div', { style: { color: palette.warning } }), 'Unsaved changes'), {}, htmlPreview ? 'Draft' : '●')
          : null,
        showSave
          ? button('file-save', document.saving ? 'Saving…' : 'Save', palette, (_event, cx) => this.save(cx))
          : null,
        dirty && !document.saving && !!saveAndStage
          ? button('file-save-stage', 'Save & Stage', palette, (_event, cx) => saveAndStage(cx))
          : null,
      );
      if (placeActions) placeActions(actions);
      return UI.h(
        UI.Measured,
        {
          onResize: (size, cx) => {
            const wide = size.width / (settings().zoom || 1) >= 680;
            if (wide === this.wide) return;
            this.wide = wide;
            cx.notify();
          },
        },
        UI.h(
          'div',
          {
            onKeyDown: UI.bind((event, cx) => {
              if (
                event.key === 's' &&
                (event.modifiers.control || event.modifiers.platform) &&
                document.editable
              ) {
                cx.stop_propagation();
                this.save(cx);
              }
            }),
            style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 },
          },
          placeActions ? null : actions,
          htmlConfirm
            ? UI.h(
                'div',
                {
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    paddingInline: 7,
                    paddingBlock: 4,
                    gap: 4,
                    flex: 'none',
                  },
                },
                UI.h('div', {}, 'Open the saved HTML file? It may run scripts in your browser.'),
                UI.h(
                  'div',
                  { style: { display: 'flex', gap: 4 } },
                  button('file-html-confirm', 'Confirm open', palette, (_e, cx) => {
                    if (this.htmlConfirm?.document === document && this.htmlConfirm.root === this.root) {
                      this.htmlConfirm = null;
                      this.openExternally(document, 'browser', cx);
                    }
                  }),
                  button('file-html-cancel', 'Cancel', palette, (_e, cx) => {
                    this.htmlConfirm = null;
                    cx.notify();
                  }),
                ),
              )
            : null,
          document.conflict ? this.conflictControls(document, palette) : null,
          !document.conflict && !!(document.saveError || document.error)
            ? message(document.saveError || document.error, palette)
            : null,
          !!this.browserStatus ? message(this.browserStatus, palette) : null,
          document.truncated
            ? message('Read-only: this file is too large to edit here (only part is shown)', palette)
            : null,
          !!find ? find : null,
          document.diskView
            ? this.renderDiskDiff(document, palette)
            : split
              ? UI.h(
                  'div',
                  { style: { display: 'flex', alignItems: 'stretch', flex: '1 1 0%', minHeight: 0 } },
                  source,
                  UI.h('div', { style: { width: 1, background: palette.border } }),
                  preview,
                )
              : body,
        ),
      );
    }
  }

  Object.assign(FileEditor.prototype, fileEditorLoadMethods, browserPreviewMethods);

  return { FileEditor: FileEditor };
}
