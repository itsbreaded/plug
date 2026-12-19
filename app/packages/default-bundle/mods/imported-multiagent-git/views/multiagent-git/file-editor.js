export default function create(plugBindings) {
const div = plugBindings.kit.div;

const Editor = plugBindings.base.Editor;
const h_flex = plugBindings.base.h_flex;
const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;
const v_flex = plugBindings.base.v_flex;
const v_virtual_list = plugBindings.base.v_virtual_list;
const VirtualListScrollHandle = plugBindings.base.VirtualListScrollHandle;

const settings = plugBindings.actions.settings;

const patchFromText = plugBindings.module12.patchFromText;

const browserPreviewMethods = plugBindings.module13.browserPreviewMethods;

const fileEditorLoadMethods = plugBindings.module27.fileEditorLoadMethods;
const savedText = plugBindings.module27.savedText;

const FindBar = plugBindings.module29.FindBar;

const ImageViewport = plugBindings.module15.ImageViewport;

const buildMarkdownSearch = plugBindings.module23.buildMarkdownSearch;
const markdownPreview = plugBindings.module23.markdownPreview;

const openWorkingExternal = plugBindings.module16.openWorkingExternal;

const clampSize = plugBindings.module30.clampSize;
const editorView = plugBindings.module30.editorView;
const updateEditorView = plugBindings.module30.updateEditorView;

const button = plugBindings.module3.button;
const message = plugBindings.module3.message;
const tip = plugBindings.module3.tip;


// The native editor consumes Ctrl+F key-down as a cursor movement, so the
// panel's handler never sees it. Its key-up still reaches this wrapper, which
// is where Find opens for a source surface.
function editorSurface(state, size, find) {
  return div().id("git-file-source-wrap").flex_1().min_h(0).min_w(0)
    .on_key_up((event, cx) => {
      if (event.key !== "f" || event.modifiers.shift || event.modifiers.alt) return;
      if (!event.modifiers.control && !event.modifiers.platform) return;
      find(cx);
      cx.stop_propagation();
    })
    .child(Editor.new(state).id("git-file-source").size_full().text_size(size));
}

class FileEditor {
  selected = null;
  mode = "Source";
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
    this.diskScroll = VirtualListScrollHandle.new();
    this.previewScroll = ScrollHandle.new();
    this.find = new FindBar("file-find", {
      content: () => this.findContent(),
      reveal: match => this.revealFind(match),
      clear: () => this.restoreFindSelection(),
      restore: cx => {
        if (this.findMode() === "Source") this.focusEditor(this.selected, cx);
        else returnFocus(cx);
      },
    });
    const saved = editorView();
    if (["Source", "Preview", "Split"].includes(saved.mode)) this.mode = saved.mode;
  }

  isFocused() {
    return this.editorFocused === true;
  }

  openFind(cx) {
    return this.find.open(cx);
  }

  closeFind(cx, restore = true) {
    return this.find.close(cx, restore);
  }

  findMode() {
    const document = this.selected;
    if (this.access || !document?.editor || document.diskView || this.displaysImage(document)
      || (document.external && document.external !== "html")
      || (document.error && !document.saving && !this.dirty(document))) return null;
    const mode = this.viewMode(document);
    return mode === "Split" ? "Source" : mode;
  }

  findContent() {
    const mode = this.findMode();
    if (!mode) return null;
    const document = this.selected, text = document.editor.value();
    if (mode === "Table") return this.tableViewport.searchContent(text, document.delimiter);
    if (mode === "Preview") {
      const scope = this.markdownFindScope(text, this.workingMarkdown(document, text));
      return { token: scope, entries: () => scope.getModel().entries };
    }
    return { token: text, entries: () => [{ id: 0, text }] };
  }

  revealFind({ id, start, end }) {
    const mode = this.findMode();
    if (mode === "Preview") {
      this.previewScroll.scroll_to_item(id);
    } else if (mode === "Table") {
      this.tableViewport.reveal(id);
    } else if (mode === "Source") {
      const editor = this.selected.editor, text = editor.value(), current = editor.selected_range();
      const previous = this.findSelection;
      // Only replace our own search selection. A selection the user made
      // while Find was open becomes the one to restore instead.
      const range = previous?.editor === editor && previous.text === text
        && previous.match.start === current.start && previous.match.end === current.end ? previous.range : current;
      const match = { start, end };
      this.findSelection = { editor, text, range, match };
      editor.set_selected_range(match);
    }
  }

  restoreFindSelection() {
    const previous = this.findSelection;
    this.findSelection = null;
    if (!previous || previous.editor !== this.selected?.editor || previous.text !== previous.editor.value()) return;
    const { editor, range, match } = previous, current = editor.selected_range();
    if (current.start === match.start && current.end === match.end
      && (current.start !== range.start || current.end !== range.end)) editor.set_selected_range(range);
  }

  markdownFindScope(text, prepared) {
    const cached = this.markdownSearch;
    if (cached?.text === text && cached.prepared === prepared) return cached;
    let model;
    return this.markdownSearch = { text, prepared,
      getModel: () => (model ??= buildMarkdownSearch(text, prepared, this.softBreaks === true)) };
  }

  saveView() {
    updateEditorView({ mode: this.mode });
  }

  resizeText(preview, delta, cx) {
    const field = preview ? "previewSize" : "codeSize";
    const current = clampSize(editorView()[field], clampSize(settings().font_size, 14));
    updateEditorView({ [field]: clampSize(current + delta, current) });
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
    if (this.displaysImage(document) || this.displaysTable(document)
      || (document.external && document.external !== "html")
      || (document.editor && this.viewMode(document) === "Preview")
      || document.diskView
      || (document.error && !this.dirty(document) && !document.saving)) {
      // A request queued while the file was loading must not replay later
      // (createEditor does) and pull the keyboard out of an open Find bar.
      if (document.focusWhenReady?.view === this) document.focusWhenReady = null;
      if (!this.find.visible && this.isVisible()) this.returnFocus(cx);
      return;
    }
    const focus = document.focusWhenReady = { view: this, line };
    if (!document.editor) return;
    cx.timer.after(0, () => {
      if (document.focusWhenReady !== focus) return;
      // A load in progress replays this request from attach() once the editor
      // exists; anything else means the surface is gone or Find owns keys.
      if (this.access) return;
      if (this.find.visible || this.displaysImage(document) || this.displaysTable(document)
        || !this.isVisible() || this.selected !== document) {
        document.focusWhenReady = null;
        return;
      }
      document.focusWhenReady = null;
      if (line > 1) {
        const text = document.editor.value();
        let offset = 0;
        for (let number = 1; number < line; number++) {
          const next = text.indexOf("\n", offset);
          if (next < 0) break;
          offset = next + 1;
        }
        document.editor.set_selected_range({ start: offset, end: offset });
      } else if (line === 1) document.editor.set_selected_range({ start: 0, end: 0 });
      document.editor.focus();
    });
  }

  displaysImage(document) {
    return document?.imageKind === "image" || (document?.imageKind === "svg" && !this.sourceOnly && !this.svgSource);
  }

  displaysTable(document) {
    return !!document?.delimiter && !this.sourceOnly && !this.tableSource;
  }

  viewMode(document) {
    if (this.displaysTable(document)) return "Table";
    if (!document.markdown) return "Source";
    return this.mode === "Split" && !this.splitAvailable ? "Source" : this.mode;
  }

  workingMarkdown(document, text) {
    const prepared = this.preparedMarkdown;
    return prepared?.document === document && prepared.text === text && prepared.root === this.root ? prepared.model : null;
  }

  openExternally(document, action, cx) {
    if (this.access || !this.isVisible() || this.selected !== document || this.sourceOnly || document.on) return;
    const scope = { root: this.root, on: document.on };
    this.htmlConfirm = null;
    cx.spawn(() => openWorkingExternal(document.path, scope, action));
    cx.notify();
  }

  changeSvgView(document, source, cx) {
    this.svgSource = source;
    this.closeFind(cx, !source);
    const root = this.root;
    cx.spawn(task => this.read(document, task, root));
    if (source) this.focusEditor(document, cx);
    else this.focusReader(cx);
    cx.notify();
  }

  conflictControls(document, palette) {
    return v_flex().flex_none()
      .child(message(document.saveError || document.error || "File changed on disk. Your draft is preserved.", palette))
      .child(h_flex().px(7).gap(4).items_center()
        .child(button("compare-disk", document.diskView ? "Back to Draft" : "Compare with Disk", palette, (_event, cx) => {
          if (document.diskView) {
            document.diskView = null;
            cx.notify();
            this.focusEditor(document, cx);
          } else this.compareDisk(document, cx);
        }))
        .child(button("reload-disk", "Reload from Disk", palette, (_event, cx) => { document.confirmReload = true; cx.notify(); })))
      .when(document.confirmReload, node => node.child(v_flex().px(7).py(4).gap(4)
        .child(div().child("Discard your unsaved edits and reload the file?"))
        .child(h_flex().gap(4)
          .child(button("confirm-reload", document.reloading ? "Reloading…" : "Discard Draft & Reload", palette, (_event, cx) => this.reloadDisk(document, cx)))
          .child(button("cancel-reload", "Cancel", palette, (_event, cx) => { document.confirmReload = false; cx.notify(); })))));
  }

  renderDiskDiff(document, palette) {
    const view = document.diskView;
    if (view.text === undefined) return message(view.error || "Reading file from disk…", palette);
    const { rows, truncated } = patchFromText(view.text, savedText(document, document.editor.value()));
    const list = v_virtual_list("disk-draft-diff", rows.length, 21, index => String(index), range => rows.slice(range.start, range.end).map(row =>
      div().h(21).px(8).truncate().font_family(settings().font_family ?? "JetBrains Mono")
        .text_color(row.kind === "add" ? palette.ansi2 : row.kind === "remove" ? palette.ansi1 : palette.foreground)
        .child(`${row.kind === "add" ? "+ " : row.kind === "remove" ? "− " : "  "}${row.text}`)))
      .size_full().track_scroll(this.diskScroll);
    const region = div().id("disk-draft-scroll-region").flex_1().min_h(0).min_w(0).relative()
      .child(div().absolute().inset_0().child(list))
      .child(Scrollbar.vertical("disk-draft-diff").mode("always").scroll_size(0, rows.length * 21)
        .viewport_from_layout().absolute().top(0).right(0).bottom(0).w(10));
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(message("On disk → Unsaved draft", palette))
      .when(truncated, node => node.child(message("Diff preview truncated", palette)))
      .when(!rows.length, node => node.child(message("No text differences", palette)))
      .when(!!rows.length, node => node.child(this.autoScroll.bind(region, "disk-draft-diff", this.diskScroll, 21, palette)));
  }

  renderImage(document, palette, toolbar) {
    const preview = document.preview;
    const sizing = mode => button(`file-image-${mode ? "actual" : "fit"}`, mode ? "Actual size" : "Fit", palette, (_e, cx) => {
      this.imageViewport.setActual(mode);
      cx.notify();
    }, this.imageViewport.actual === mode);
    return v_flex().flex_1().min_w(0).min_h(0)
      .child((toolbar ?? h_flex().min_h(30).px(7).gap(3).items_center().flex_wrap().flex_none())
        .when(document.imageKind === "svg", row => row.child(button("file-svg-source", "Source", palette,
          (_e, cx) => this.changeSvgView(document, true, cx))))
        .when(!!preview?.path, row => row.child(sizing(false)).child(sizing(true))
          .child(div().text_size(11).text_color(palette.muted).child(`${preview.width} × ${preview.height}`))))
      .when(this.dirty(document), view => view.child(message("Preview shows the saved SVG · unsaved edits are in Source", palette)))
      .child(this.imageViewport.render("git-file-image", preview, palette));
  }

  render(palette, expanded, saveAndStage, toolbar) {
    const document = this.selected;
    const svgPreview = document?.imageKind === "svg" && !this.sourceOnly;
    const previewButton = () => button("file-svg-preview", "Preview", palette, (_e, cx) => this.changeSvgView(document, false, cx));
    const canHandOff = !!document && !document.on && !this.sourceOnly;
    const externalButton = (action, label, hint) => button(`file-external-${action}`, label, palette,
      (_e, cx) => this.openExternally(document, action, cx), false, hint);
    const revealButton = () => externalButton("reveal", "Show in folder", "Show the file in its containing folder without opening it");
    const empty = (text, offerPreview = false, actions = []) => v_flex().flex_1().min_w(0).min_h(0)
      .when(!!toolbar, element => element.child(toolbar))
      .when(offerPreview, element => element.child(h_flex().px(7).child(previewButton())))
      .child(message(text, palette))
      .when(actions.length > 0, node => node.child(h_flex().px(7).gap(3).flex_wrap().children(actions)));
    if (this.access) return empty(this.access.error || "Loading file…");
    if (this.displaysImage(document)) return this.renderImage(document, palette, toolbar);
    if (document?.external && document.external !== "html") {
      const label = document.external === "pdf" ? "PDF" : document.external[0].toUpperCase() + document.external.slice(1);
      const hint = document.external === "archive"
        ? "Open the local archive in its system handler; the handler may extract files"
        : "Open the local file with its system handler";
      return empty(`${label} file · no in-panel preview`, false,
        canHandOff ? [externalButton("open", "Open externally", hint), revealButton()] : []);
    }
    if (!document?.editor) return empty(document?.error || (document ? "Loading file…" : "Select a file"), svgPreview,
      document?.error && canHandOff ? [revealButton()] : []);
    if (document.error && !this.dirty(document) && !document.saving) return empty(document.error, svgPreview,
      canHandOff ? [revealButton()] : []);
    this.splitAvailable = (expanded || this.wide === true) && !toolbar;
    const mode = this.viewMode(document);
    const table = mode === "Table", split = mode === "Split";
    const find = document.diskView ? null : this.find.render(palette);
    // Preview/Source/Split stay available for read-only or truncated files
    // too, local or remote.
    const markdownControls = document.markdown;
    const dirty = this.dirty(document);
    const showSave = dirty || document.saving;
    const previewShown = table || mode === "Preview" || mode === "Split";
    const fallback = clampSize(settings().font_size, 14);
    const codeSize = clampSize(editorView().codeSize, fallback);
    const previewSize = clampSize(editorView().previewSize, fallback);
    // Building the native editor beside a preview resets the preview's scroll.
    const source = table || mode === "Preview" ? null : editorSurface(document.editor, codeSize,
      task => this.openFind(task));
    const text = previewShown ? document.editor.value() : null;
    const prepared = document.markdown && previewShown ? this.workingMarkdown(document, text) : null;
    const findModel = mode === "Preview" && find && this.find.query ? this.markdownFindScope(text, prepared).getModel() : null;
    const preview = document.markdown && previewShown
      ? markdownPreview("markdown-preview", text, this.previewScroll, previewSize, prepared,
        findModel ? { model: findModel, active: this.find.active } : undefined, this.softBreaks === true) : null;
    const body = table ? this.tableViewport.render(text, document.delimiter, previewSize, palette, this.find.active)
      : mode === "Preview" ? preview : source;
    const modeButton = option => button(`markdown-${option}`, option, palette, (_event, cx) => {
      if (this.mode === option) return;
      this.mode = option;
      this.closeFind(cx);
      this.saveView();
      this.prepareWorkingMarkdown(document, cx, true);
      cx.notify();
      // The button is not a focus target; hand the keyboard to whichever
      // surface the new mode renders (the editor, or the panel for a preview).
      this.focusReader(cx);
    }, option === mode);
    const tableButton = (source, label) => button(`table-${label}`, label, palette, (_event, cx) => {
      if (this.tableSource === source) return;
      this.tableSource = source;
      this.closeFind(cx, !source);
      if (source) this.focusEditor(document, cx);
      else {
        if (document.focusWhenReady?.view === this) document.focusWhenReady = null;
        this.focusReader(cx);
      }
      cx.notify();
    }, this.tableSource === source);
    const htmlDocument = document.external === "html";
    const htmlControls = canHandOff && htmlDocument;
    const htmlConfirm = htmlDocument && this.htmlConfirm?.document === document && this.htmlConfirm.root === this.root;
    const sizeButton = (id, label, delta) => button(id, label, palette,
      (_event, cx) => this.resizeText(previewShown, delta, cx), false,
      `${delta < 0 ? "Smaller" : "Larger"} ${previewShown ? "preview" : "code"} text`);
    const controls = [
      ...(svgPreview ? [previewButton()] : []),
      ...(markdownControls ? [modeButton("Source"), modeButton("Preview")] : []),
      ...(document.delimiter && !this.sourceOnly ? [tableButton(false, "Table"), tableButton(true, "Source")] : []),
      ...(!document.diskView ? [button("file-find-open", "Find", palette, (_e, cx) => this.openFind(cx),
        this.find.visible, "Find in file (Ctrl+F / Cmd+F)")] : []),
      sizeButton("text-smaller", "-", -1),
      sizeButton("text-larger", "+", 1),
      ...(markdownControls && (expanded || this.wide === true) && !toolbar ? [modeButton("Split")] : []),
      ...(htmlDocument && !htmlConfirm ? [button("file-html-pane", "Preview", palette, (_e, cx) => {
        if (this.selected !== document || this.access) return;
        this.openBrowserPreview(document, cx);
      })] : []),
      ...(htmlControls && !htmlConfirm ? [button("file-html-open", "Open in browser", palette, (_e, cx) => {
        if (this.selected !== document || this.access || this.sourceOnly) return;
        this.htmlConfirm = { document, root: this.root };
        cx.notify();
      })] : []),
    ];
    return v_flex().flex_1().min_h(0).min_w(0)
      .on_size_change((size, cx) => {
        const wide = size.width / (settings().zoom || 1) >= 680;
        if (wide === this.wide) return;
        this.wide = wide;
        cx.notify();
      })
      .on_key_down((event, cx) => {
        if (event.key === "s" && (event.modifiers.control || event.modifiers.platform) && document.editable) {
          cx.stop_propagation();
          this.save(cx);
        }
      })
      .child(
        (toolbar ?? h_flex().px(7).min_h(30).flex_none().items_center().gap(3).flex_wrap())
        .children(controls)
        .when(!toolbar, row => row.child(div().flex_1()))
        .when(dirty && !document.saving, row => row.child(tip(div().text_color(palette.ansi3), "Unsaved changes").child("●")))
        .when(showSave, row => row.child(button("file-save", document.saving ? "Saving…" : "Save", palette, (_event, cx) => this.save(cx))))
        .when(dirty && !document.saving && !!saveAndStage, row =>
          row.child(button("file-save-stage", "Save & Stage", palette, (_event, cx) => saveAndStage(cx)))))
      .when(htmlConfirm, node => node.child(v_flex().px(7).py(4).gap(4).flex_none()
        .child(div().child("Open the saved HTML file? It may run scripts in your browser."))
        .child(h_flex().gap(4)
          .child(button("file-html-confirm", "Confirm open", palette, (_e, cx) => {
            if (this.htmlConfirm?.document === document && this.htmlConfirm.root === this.root) {
              this.htmlConfirm = null;
              this.openExternally(document, "browser", cx);
            }
          }))
          .child(button("file-html-cancel", "Cancel", palette, (_e, cx) => { this.htmlConfirm = null; cx.notify(); })))))
      .when(document.conflict, element => element.child(this.conflictControls(document, palette)))
      .when(!document.conflict && !!(document.saveError || document.error),
        element => element.child(message(document.saveError || document.error, palette)))
      .when(!!this.browserStatus, element => element.child(message(this.browserStatus, palette)))
      .when(document.truncated, element => element.child(message("Read-only: this file is too large to edit here (only part is shown)", palette)))
      .when(!!find, element => element.child(find))
      .child(document.diskView ? this.renderDiskDiff(document, palette)
        : split ? h_flex().items_stretch().flex_1().min_h(0).child(source).child(div().w(1).bg(palette.border)).child(preview)
        : body);
  }
}

Object.assign(FileEditor.prototype, fileEditorLoadMethods, browserPreviewMethods);

return { FileEditor: FileEditor };
}
