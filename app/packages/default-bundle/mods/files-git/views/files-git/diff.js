import { canStageSelection } from './review-data.js';
import { createReviewEditor } from './review-editor.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const React = plugBindings.ctx.React;
  const ReviewEditor = createReviewEditor(React);

  const exec = plugBindings.actions.exec;
  const notify = plugBindings.actions.notify;
  const settings = plugBindings.actions.settings;
  const window = plugBindings.actions.window;

  const joinPath = plugBindings.paths.joinPath;

  const pathIsContained = plugBindings.fileAccess.pathIsContained;

  const comparisonLabels = plugBindings.diffData.comparisonLabels;
  const previewSide = plugBindings.diffData.previewSide;
  const workingLineAt = plugBindings.diffData.workingLineAt;
  const workingPath = plugBindings.diffData.workingPath;

  const diffImageKind = plugBindings.diffLoad.diffImageKind;
  const diffLoadMethods = plugBindings.diffLoad.diffLoadMethods;
  const searchableRow = plugBindings.diffLoad.searchableRow;

  const FindBar = plugBindings.findBar.FindBar;

  const ImageViewport = plugBindings.imagePreview.ImageViewport;

  const buildMarkdownSearch = plugBindings.markdown.buildMarkdownSearch;
  const isMarkdown = plugBindings.markdown.isMarkdown;
  const markdownPreview = plugBindings.markdown.markdownPreview;

  const openWorkingExternal = plugBindings.openExternal.openWorkingExternal;

  const panelSettings = plugBindings.panelSettings.panelSettings;

  const psLiteral = plugBindings.psQuote.psLiteral;

  const clampSize = plugBindings.textSize.clampSize;
  const editorView = plugBindings.textSize.editorView;
  const updateEditorView = plugBindings.textSize.updateEditorView;

  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const field = plugBindings.widgets.field;
  const iconButton = plugBindings.widgets.iconButton;
  const message = plugBindings.widgets.message;
  const tip = plugBindings.widgets.tip;

  function isHtml(path) {
    return /\.(html?|htm)$/i.test(path);
  }

  const psQuote = (value) => psLiteral(value);

  class DiffView {
    request = null;
    contextLines = 3;
    full = false;
    imagePreviews = [null, null];
    imageGeneration = null;
    svgPreview = false;
    notesEnabled = true;
    markdownScroll = UI.target();
    imageViewports = [new ImageViewport(), new ImageViewport()];

    constructor(autoScroll, restore, isVisible = () => true) {
      this.full = panelSettings().defaultFull;
      this.autoScroll = autoScroll;
      this.isVisible = isVisible;
      this.find = new FindBar('diff-find', {
        content: () => this.findContent(),
        reveal: (match, cx) => this.revealFind(match, cx),
        restore,
        placeholder: 'Find in diff or preview',
      });
      this.noteInput = UI.fieldState({ placeholder: 'Note on the selected lines' });
      this.noteInput.on('submit', (_event, cx) => this.saveNote(cx));
      this.noteDraft = null;
      this.onNote = null;
      this.onResolveConflict = null;
      this.onMarkResolved = null;
      this.conflictBlocks = null;
      this.conflictMarkers = false;
      this.conflictText = null;
    }

    openFind(cx) {
      return this.stageSide !== 'All' && this.find.open(cx);
    }
    closeFind(cx, restore) {
      return this.find.close(cx, restore);
    }

    findContent() {
      if (!this.request || diffImageKind(this.request) === 'image' || this.svgPreview) return null;
      if (this.markdownSide) {
        const preview = this.markdown;
        if (preview?.text === undefined) return null;
        return {
          token: preview,
          entries: () => (preview.findModel ??= buildMarkdownSearch(preview.text, preview.prepared)).entries,
        };
      }
      const rows = this.result?.rows;
      if (!this.result?.searchable) return null;
      return {
        token: rows,
        *entries() {
          for (let id = 0; id < rows.length; id++) if (searchableRow(rows[id])) yield { id, text: rows[id].text };
        },
      };
    }

    revealFind(match) {
      if (this.markdownSide) {
        this.markdownScroll.scroll_to_item(match.id);
        return;
      }
      this.comparisonView?.reveal(this.result.rows[match.id], match.start, match.end);
    }

    resizeText(delta, cx) {
      const field = this.markdownSide ? 'previewSize' : 'codeSize';
      const current = clampSize(editorView()[field], clampSize(settings().font_size, 14));
      updateEditorView(field, String(clampSize(current + delta, current)));
      cx.notify();
    }

    imageView(request, palette, toolbar, svgImage) {
      const labels = comparisonLabels(request);
      const wide = !!this.imagesWide;
      const mode = (actual) =>
        button(
          `diff-image-size-${actual}`,
          actual ? 'Actual size' : 'Fit',
          palette,
          (_e, cx) => {
            for (const view of this.imageViewports) view.setActual(actual);
            cx.notify();
          },
          this.imageViewports[0].actual === actual,
        );
      const bar =
        toolbar ??
        UI.h('div', {
          style: {
            display: 'flex',
            minHeight: 30,
            paddingInline: 8,
            gap: 4,
            flexWrap: 'wrap',
            alignItems: 'center',
            flex: 'none',
            borderBottom: '1px solid',
            borderColor: palette.border,
          },
        });
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
        UI.decorate(bar, {}, svgImage ? this.svgButton(palette) : null, mode(false), mode(true)),
        UI.h(
          UI.Measured,
          {
            onResize: (size, cx) => {
              const next = size.width / (settings().zoom || 1) >= 500;
              if (next !== !!this.imagesWide) {
                this.imagesWide = next;
                cx.notify();
              }
            },
          },
          UI.decorate(
            UI.when(
              UI.h('div', {
                'data-files-id': 'git-image-comparison',
                style: { display: 'flex', flex: '1 1 0%', minWidth: 0, minHeight: 0 },
              }),
              !wide,
              (panel) => UI.decorate(panel, { style: { flexDirection: 'column' } }),
            ),
            {},
            this.imageViewports.map((viewport, i) => {
              const preview = this.imagePreviews[i];
              const version = previewSide(request, i === 0);
              const title = cleanLabel(`${i === 0 ? 'Base' : 'Target'} · ${labels[i]}`);
              return UI.decorate(
                UI.when(
                  UI.h('div', {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      flex: '1 1 0%',
                      minWidth: 0,
                      minHeight: 0,
                    },
                  }),
                  i === 1,
                  (panel) =>
                    UI.decorate(
                      wide
                        ? UI.decorate(panel, { style: { borderLeft: '1px solid' } })
                        : UI.decorate(panel, { style: { borderTop: '1px solid' } }),
                      { style: { borderColor: palette.border } },
                    ),
                ),
                {},
                UI.h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      paddingInline: 8,
                      height: 27,
                      gap: 8,
                      alignItems: 'center',
                      flex: 'none',
                      background: palette.raised,
                    },
                  },
                  UI.decorate(
                    tip(
                      UI.h('div', {
                        style: {
                          flex: '1 1 0%',
                          minWidth: 0,
                          whiteSpace: 'nowrap',
                          textOverflow: 'ellipsis',
                          overflow: 'hidden',
                        },
                      }),
                      cleanLabel(version?.path ?? workingPath(request) ?? request.file.path),
                    ),
                    {},
                    title,
                  ),
                  !!preview?.path
                    ? UI.h(
                        'div',
                        { style: { fontSize: 11, color: palette.muted } },
                        `${preview.width} × ${preview.height}`,
                      )
                    : null,
                ),
                viewport.render(`git-diff-image-${i}`, preview, palette),
              );
            }),
          ),
        ),
      );
    }

    svgButton(palette) {
      return button(
        'diff-svg-preview',
        this.svgPreview ? 'Diff' : 'Preview',
        palette,
        (_e, cx) => {
          this.closeFind(cx, false);
          this.svgPreview = !this.svgPreview;
          if (!this.svgPreview) this.imageGeneration = null;
          this.load(cx);
          cx.notify();
        },
        this.svgPreview,
        this.svgPreview ? 'Show the SVG source diff' : 'Compare rendered SVGs',
      );
    }

    beginNote(cx) {
      const selection = this.range;
      const range = selection && this.result.rows.some(row => {
        const line = selection.side === 'old' ? row.oldLine : row.newLine;
        return line >= selection.first && line <= selection.last;
      }) ? selection : this.result.initialRange;
      if (!range) return;
      const side = this.request.group === 'conflicts' ? 'conflict' : range.side;
      if (side === 'conflict' && range.side === 'old') return;
      const key = side === 'old' ? 'oldLine' : 'newLine';
      const anchor = this.result.rows
        .filter((row) => row[key] >= range.first && row[key] <= range.last)
        .map((row) => ({ line: row[key], text: row.text }));
      if (!anchor.length) return;
      const keepText = !!this.noteDraft?.stale;
      this.noteDraft = { startLine: range.first, endLine: range.last, side, anchor };
      if (!keepText) this.noteInput.set_value('');
      cx.timer.after(0, () => {
        if (this.noteDraft) this.noteInput.focus();
      });
      cx.notify();
    }

    noteAnchorValid() {
      const draft = this.noteDraft;
      if (!draft?.anchor) return true;
      const rows = this.result?.rows ?? [];
      const key = draft.side === 'old' ? 'oldLine' : 'newLine';
      const texts = new Map(rows.filter(row => row[key] != null).map(row => [row[key], row.text]));
      return draft.anchor.every(({ line, text }) => texts.get(line) === text);
    }

    saveNote(cx) {
      const text = this.noteInput.value().trim();
      if (!text || !this.noteDraft || this.noteDraft.stale) return;
      const { startLine, endLine, side } = this.noteDraft;
      this.onNote?.({
        startLine,
        endLine,
        side,
        text,
        file: this.request?.file?.path,
        group: this.request?.group,
        commit: this.request?.commit?.sha ?? null,
      });
      this.noteDraft = null;
      cx.notify();
    }

    cancelNote(cx) {
      this.noteDraft = null;
      cx.notify();
    }

    selectedWorkingLine() {
      const rows = this.result?.rows ?? [];
      const key = this.range?.side === 'old' ? 'oldLine' : 'newLine';
      const index = this.range ? rows.findIndex((row) => row[key] === this.range.first) : -1;
      return workingLineAt(rows, index, this.request?.comparison?.base === null);
    }

    render(palette, toolbar) {
      const request = this.request;
      if (!request) return message('Select a changed file', palette);
      const { file } = request;
      const working = workingPath(request);
      const external = working ?? request.openPath;
      const kind = diffImageKind(request);
      if (kind === 'image' || (kind === 'svg' && this.svgPreview))
        return this.imageView(request, palette, toolbar, kind === 'svg');
      const result = this.result;
      const findBar = this.find.render(palette);
      const rows = result?.rows ?? [];
      const { additions, deletions, changes, maxContext } = result ?? {};
      const threeWay = result?.versions && this.stageSide === 'All';
      const comparing = !threeWay && !this.markdownSide && !this.error && !!rows.length;
      const collapsible = comparing && !result.versions && maxContext >= 3;
      const navigate = comparing && (changes > 1 || collapsible);
      const labels = comparisonLabels(request);
      const font = settings();
      const codeSize = clampSize(editorView().codeSize, font.font_size || 14);
      const markdownSize = clampSize(editorView().previewSize, font.font_size || 14);
      const staged = request.group === 'staged';
      const partial = comparing && canStageSelection(result, file, request.group);
      const blocks = this.conflictBlocks ?? [];
      const index = Math.min(this.block ?? 0, blocks.length - 1);
      const bar =
        toolbar ??
        UI.h('div', {
          style: {
            display: 'flex',
            minHeight: 30,
            paddingInline: 8,
            gap: 4,
            flexWrap: 'wrap',
            alignItems: 'center',
            flex: 'none',
            borderBottom: '1px solid',
            borderColor: palette.border,
          },
        });
      return UI.decorate(
        UI.when(
          UI.h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
            UI.when(
              UI.decorate(
                UI.when(
                  UI.decorate(
                    bar,
                    {},
                    UI.h('div', {
                      style: { width: 1, height: 16, flex: 'none', background: palette.border, marginInline: 1 },
                    }),
                    navigate && iconButton(
                      'diff-previous',
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 13, height: 13 } },
                        UI.icon('mods/files-git/arrow-up.svg'),
                      ),
                      palette,
                      (_e, cx) => this.comparisonView?.move(-1),
                      { hint: 'Previous change' },
                    ),
                    navigate && iconButton(
                      'diff-next',
                      UI.h(
                        'div',
                        { style: { flex: 'none', width: 13, height: 13 } },
                        UI.icon('mods/files-git/arrow-down.svg'),
                      ),
                      palette,
                      (_e, cx) => this.comparisonView?.move(1),
                      { hint: 'Next change' },
                    ),
                    (comparing || this.markdownSide) && button(
                      'diff-text-smaller',
                      '-',
                      palette,
                      (_e, cx) => this.resizeText(-1, cx),
                      false,
                      `Smaller ${this.markdownSide ? 'preview' : 'diff'} text`,
                    ),
                    (comparing || this.markdownSide) && button(
                      'diff-text-larger',
                      '+',
                      palette,
                      (_e, cx) => this.resizeText(1, cx),
                      false,
                      `Larger ${this.markdownSide ? 'preview' : 'diff'} text`,
                    ),
                    !request.context?.on && request.group !== 'conflicts' && file.status !== 'D' && !!external
                      ? button(
                          'diff-external',
                          'Open in editor',
                          palette,
                          (_e, cx) => {
                            const path = joinPath(request.context.root, external);
                            const line = this.selectedWorkingLine() ?? 1;
                            // `path:line` is ambiguous when a POSIX path contains a colon.
                            const positional = window()?.platform === 'windows' || !path.includes(':');
                            cx.spawn(async () => {
                              try {
                                if (!(await pathIsContained(path, request.context.root, request.context.on))) {
                                  notify({
                                    title: 'Open blocked',
                                    body: 'Refusing to open a path outside the repository',
                                    level: 'warning',
                                  });
                                  return;
                                }
                                // Windows' `code` is a .cmd shim, which exec() cannot spawn directly.
                                const opened =
                                  window()?.platform === 'windows'
                                    ? await exec('powershell', [
                                        '-NoProfile',
                                        '-Command',
                                        `& code -g ${psQuote(`${path}:${line}`)}`,
                                      ])
                                    : await exec('code', positional ? ['-g', `${path}:${line}`] : ['--', path]);
                                if (opened.code !== 0)
                                  throw new Error(opened.stderr.trim() || 'Could not start the editor');
                              } catch (error) {
                                notify({
                                  title: 'Could not open the editor',
                                  body: String(error),
                                  level: 'error',
                                });
                              }
                            });
                          },
                          false,
                          'Open the working file in VS Code at the selected line',
                        )
                      : null,
                    isHtml(working ?? '') &&
                      !request.context?.on &&
                      request.group === 'changes' &&
                      (file.status ?? '') !== 'D'
                      ? button(
                          'diff-html-open',
                          this.htmlConfirm ? 'Confirm open' : 'Open in browser',
                          palette,
                          (_e, cx) => {
                            if (!this.htmlConfirm) {
                              this.htmlConfirm = true;
                              cx.notify();
                              return;
                            }
                            this.htmlConfirm = false;
                            const path = joinPath(request.context.root, working);
                            cx.spawn(() => openWorkingExternal(path, request.context, 'browser'));
                            cx.notify();
                          },
                          this.htmlConfirm,
                          this.htmlConfirm
                            ? 'Open untrusted repository HTML?'
                            : 'Open the working HTML file in the system browser',
                        )
                      : null,
                    kind === 'svg' ? this.svgButton(palette) : null,
                    !threeWay && (this.markdownSide ? this.markdown?.text !== undefined : !!result?.searchable)
                      ? button(
                          'diff-find-open',
                          'Find',
                          palette,
                          (_e, cx) => this.openFind(cx),
                          this.find.visible,
                          'Find in this diff or preview (Ctrl+F / Cmd+F)',
                        )
                      : null,
                    comparing && button(
                      'git-diff-rows-mode',
                      this.split ? 'Inline' : 'Side by side',
                      palette,
                      (_e, cx) => { this.split = !this.split; cx.notify(); },
                    ),
                    comparing && !result.versions && button('diff-whitespace', 'Ignore spaces', palette,
                      (_e, cx) => { this.ignoreWhitespace = !this.ignoreWhitespace; cx.notify(); },
                      this.ignoreWhitespace, 'Ignore leading and trailing whitespace in the viewer'),
                    collapsible && maxContext >= 100 && !this.full
                      ? button(
                          'diff-context',
                          this.contextLines === 3 ? 'More Context' : 'Less Context',
                          palette,
                          (_e, cx) => {
                            this.contextLines = this.contextLines === 3 ? 100 : 3;
                            cx.notify();
                          },
                        )
                      : null,
                    collapsible
                      ? button(
                          'diff-full',
                          this.full ? 'Hunks' : 'Full file',
                          palette,
                          (_e, cx) => {
                            this.full = !this.full;
                            if (!this.full) this.contextLines = 3;
                            cx.notify();
                          },
                          this.full,
                          this.full
                            ? 'Show changes with 3 lines of context'
                            : 'Show the whole file with changes marked',
                        )
                      : null,
                  ),
                  partial,
                  (row) =>
                    UI.decorate(
                      row,
                      {},
                      ['Lines', 'Hunk'].map((type) =>
                        button('diff-stage-' + type, (staged ? 'Unstage ' : 'Stage ') + type, palette, (_e, cx) =>
                          this.onPartial?.(this.range, type === 'Hunk', cx),
                        ),
                      ),
                    ),
                ),
                {},
                this.notesEnabled && comparing && result.initialRange && this.onNote
                  ? button(
                      'diff-note',
                      'Note',
                      palette,
                      (_e, cx) => this.beginNote(cx),
                      false,
                      'Add a note on the selected lines',
                    )
                  : null,
                !!result
                  ? UI.h(
                      'div',
                      { style: { display: 'flex', flex: 'none', gap: 4, fontSize: 11 } },
                      additions > 0 ? UI.h('div', { style: { color: palette.ansi2 } }, `+${additions}`) : null,
                      deletions > 0 ? UI.h('div', { style: { color: palette.ansi1 } }, `−${deletions}`) : null,
                    )
                  : null,
              ),
              isMarkdown(file.path) && request.group !== 'conflicts',
              (row) =>
                UI.decorate(
                  row,
                  {},
                  ['Base', 'Target'].map((side) =>
                    button(
                      `preview-${side}`,
                      side,
                      palette,
                      (_e, cx) => this.showMarkdown(side, cx),
                      this.markdownSide === side,
                      `${side} Markdown preview`,
                    ),
                  ),
                ),
            ),
            !!findBar ? findBar : null,
            !!this.noteDraft
              ? this.noteDraft.stale
                ? UI.h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        paddingInline: 8,
                        paddingBlock: 4,
                        gap: 4,
                        alignItems: 'center',
                        flex: 'none',
                        borderBottom: '1px solid',
                        borderColor: palette.border,
                      },
                    },
                    UI.h(
                      'div',
                      { style: { flex: '1 1 0%', minWidth: 0, fontSize: 11, color: palette.ansi3 } },
                      'The lines changed. Select them again to save this note.',
                    ),
                    button('diff-note-cancel', 'Cancel', palette, (_e, cx) => this.cancelNote(cx)),
                  )
                : UI.h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        paddingInline: 8,
                        paddingBlock: 4,
                        gap: 4,
                        alignItems: 'center',
                        flex: 'none',
                        borderBottom: '1px solid',
                        borderColor: palette.border,
                      },
                    },
                    field('diff-note-text', this.noteInput, palette),
                    button('diff-note-save', 'Save note', palette, (_e, cx) => this.saveNote(cx)),
                    button('diff-note-cancel', 'Cancel', palette, (_e, cx) => this.cancelNote(cx)),
                  )
              : null,
            result?.truncated ? message('Diff preview truncated', palette) : null,
            !this.markdownSide && request.group !== 'conflicts'
              ? UI.h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      height: 24,
                      flex: 'none',
                      borderBottom: '1px solid',
                      borderColor: palette.border,
                      background: palette.raised,
                      alignItems: 'center',
                      gap: 6,
                      color: palette.muted,
                    },
                  },
                  ['Old', 'New'].map((label) =>
                    UI.h('div', { style: { width: 42, flex: 'none', textAlign: 'right' } }, label),
                  ),
                  UI.decorate(
                    tip(
                      UI.h('div', {
                        style: {
                          paddingInline: 10,
                          flex: '1 1 0%',
                          minWidth: 0,
                          whiteSpace: 'nowrap',
                          textOverflow: 'ellipsis',
                          overflow: 'hidden',
                        },
                      }),
                      cleanLabel(labels.join(' → ')),
                    ),
                    {},
                    cleanLabel(labels.join(' → ')),
                  ),
                )
              : null,
          ),
          !this.markdownSide && request.group === 'conflicts',
          (view) =>
            UI.decorate(
              view,
              {},
              UI.decorate(
                UI.when(
                  UI.h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 4,
                        paddingInline: 8,
                        paddingBlock: 4,
                        flex: 'none',
                        alignItems: 'center',
                      },
                    },
                    ['Base', 'Ours', 'Theirs', 'All'].map((side) =>
                      button(
                        'conflict-view-' + side,
                        side,
                        palette,
                        (_e, cx) => {
                          if (side === 'All') this.closeFind(cx, false);
                          this.stageSide = side;
                          cx.notify();
                        },
                        side === this.stageSide,
                      ),
                    ),
                    !threeWay && UI.h('div', { style: { color: palette.dim } }, '\u2192 Result'),
                  ),
                  !threeWay && !!blocks.length && !result?.readTruncated,
                  (row) =>
                    UI.decorate(
                      row,
                      {},
                      button('conflict-next', 'Block ' + (index + 1) + '/' + blocks.length, palette, (_e, cx) => {
                        this.block = (index + 1) % blocks.length;
                        this.comparisonView?.reveal({ newLine: blocks[this.block].start + 1 }, 0, 0);
                        cx.notify();
                      }),
                      ['ours', 'theirs', 'both'].map((side) =>
                        button('conflict-' + side, 'Keep ' + side, palette, (_e, cx) =>
                          this.onResolveConflict?.(blocks[index], side, cx),
                        ),
                      ),
                    ),
                ),
                {},
                !!result && !blocks.length && !this.conflictMarkers && !result?.readTruncated
                  ? button(
                      'conflict-mark',
                      'Mark resolved',
                      palette,
                      (_e, cx) => this.onMarkResolved?.(cx),
                      false,
                      'Stage the resolved file',
                    )
                  : null,
              ),
            ),
        ),
        {},
        request.group === 'conflicts' && result?.readTruncated
          ? message('File is too large to verify conflict markers. Resolve it in an editor.', palette)
          : threeWay
            ? UI.h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } },
                ['Ours', 'Theirs'].map(side => UI.h('section', {
                  key: side, style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
                },
                  UI.h('div', { style: { padding: '3px 9px', background: palette.raised } }, 'Base \u2192 ' + side),
                  React.createElement(ReviewEditor, {
                    id: 'conflict-' + side, palette, size: codeSize, path: file.path,
                    before: result.versions.Base, after: result.versions[side], full: true,
                  }))))
          : this.markdownSide
            ? this.markdown?.text !== undefined
              ? markdownPreview(
                  'git-revision-preview',
                  this.markdown.text,
                  this.markdownScroll,
                  markdownSize,
                  this.markdown.prepared,
                  this.find.visible && this.find.query
                    ? { model: this.markdown.findModel, active: this.find.active }
                    : null,
                )
              : message(this.markdown?.error ?? 'Loading preview…', palette)
            : this.error || !rows.length
              ? message(
                  this.error ||
                    (result?.binary
                      ? 'Binary file changed'
                      : result
                        ? request.group === 'conflicts'
                          ? 'Unmerged file. Open the working file to review conflict markers.'
                          : 'No text diff'
                        : 'Loading diff…'),
                  palette,
                )
              : React.createElement(ReviewEditor, {
                  id: 'git-diff-rows',
                  feedback: plugBindings.actions.feedback,
                  owner: this,
                  split: this.split,
                  ignoreWhitespace: !result.versions && this.ignoreWhitespace,
                  palette,
                  size: codeSize,
                  path: file.path,
                  before: result.versions ? result.versions[this.stageSide] : result.before,
                  after: result.after,
                  context: this.contextLines,
                  full: this.full || !!result.versions,
                }),
      );
    }
  }

  Object.assign(DiffView.prototype, diffLoadMethods);

  return { DiffView: DiffView };
}
