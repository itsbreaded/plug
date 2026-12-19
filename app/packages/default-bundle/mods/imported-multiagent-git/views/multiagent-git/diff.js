export default function create(plugBindings) {
const div = plugBindings.kit.div;
const svg = plugBindings.kit.svg;

const h_flex = plugBindings.base.h_flex;
const InputState = plugBindings.base.InputState;
const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;
const v_flex = plugBindings.base.v_flex;
const v_virtual_list = plugBindings.base.v_virtual_list;
const VirtualListScrollHandle = plugBindings.base.VirtualListScrollHandle;

const exec = plugBindings.actions.exec;
const notify = plugBindings.actions.notify;
const settings = plugBindings.actions.settings;
const window = plugBindings.actions.window;

const joinPath = plugBindings.module1.joinPath;

const pathIsContained = plugBindings.module9.pathIsContained;

const comparisonLabels = plugBindings.module12.comparisonLabels;
const displayColumns = plugBindings.module12.displayColumns;
const previewSide = plugBindings.module12.previewSide;
const workingLineAt = plugBindings.module12.workingLineAt;
const workingPath = plugBindings.module12.workingPath;

const diffImageKind = plugBindings.module38.diffImageKind;
const diffLoadMethods = plugBindings.module38.diffLoadMethods;
const rowKey = plugBindings.module38.rowKey;
const searchableRow = plugBindings.module38.searchableRow;

const DiffSelection = plugBindings.module39.DiffSelection;
const selectionSpans = plugBindings.module39.selectionSpans;
const syntaxSpans = plugBindings.module39.syntaxSpans;

const HorizontalScroll = plugBindings.module25.HorizontalScroll;

const FindBar = plugBindings.module29.FindBar;

const ImageViewport = plugBindings.module15.ImageViewport;

const buildMarkdownSearch = plugBindings.module23.buildMarkdownSearch;
const isMarkdown = plugBindings.module23.isMarkdown;
const markdownPreview = plugBindings.module23.markdownPreview;

const openWorkingExternal = plugBindings.module16.openWorkingExternal;

const panelSettings = plugBindings.module2.panelSettings;

const psLiteral = plugBindings.module8.psLiteral;

const clampSize = plugBindings.module30.clampSize;
const editorView = plugBindings.module30.editorView;
const updateEditorView = plugBindings.module30.updateEditorView;

const highlight = plugBindings.module37.highlight;

const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const field = plugBindings.module3.field;
const iconButton = plugBindings.module3.iconButton;
const message = plugBindings.module3.message;
const tip = plugBindings.module3.tip;


const SYNTAX = { keyword: "ansi5", string: "ansi2", comment: "dim", number: "ansi6", constant: "ansi3",
  type: "ansi4", func: "ansi6", property: "ansi6" };
// Unchanged runs longer than this collapse into one row until clicked.
const FOLD_AFTER = 8;

function isHtml(path) {
  return /\.(html?|htm)$/i.test(path);
}

const psQuote = (value) => psLiteral(value);

function findSpans(spans, match) {
  if (!match) return spans;
  let offset = 0;
  return spans.flatMap(span => {
    const start = Math.max(0, match.start - offset), end = Math.min(span.text.length, match.end - offset);
    offset += span.text.length;
    if (start >= end) return [span];
    const result = [];
    if (start) result.push({ ...span, text: span.text.slice(0, start) });
    result.push({ ...span, text: span.text.slice(start, end), found: true });
    if (end < span.text.length) result.push({ ...span, text: span.text.slice(end) });
    return result;
  });
}

class DiffView {
  request = null;
  contextLines = 3;
  full = false;
  revealChange = false;
  imagePreviews = [null, null];
  imageGeneration = null;
  svgPreview = false;
  syntaxLanguage = null;
  notesEnabled = true;
  position = -1;
  scroll = VirtualListScrollHandle.new();
  markdownScroll = ScrollHandle.new();
  imageViewports = [new ImageViewport(), new ImageViewport()];
  horizontal = new HorizontalScroll();

  constructor(autoScroll, focus, isVisible = () => true) {
    this.full = panelSettings().defaultFull;
    this.autoScroll = autoScroll;
    this.isVisible = isVisible;
    this.selection = new DiffSelection(focus, this.scroll, this.horizontal.handle);
    this.find = new FindBar("diff-find", {
      content: () => this.findContent(),
      reveal: (match, cx) => this.revealFind(match, cx),
      restore: () => focus.focus(),
      placeholder: "Find in diff or preview",
    });
    this.noteInput = InputState.new({ placeholder: "Note on the selected lines" });
    this.noteInput.on("submit", (_event, cx) => this.saveNote(cx));
    this.noteDraft = null;
    this.onNote = null;
    this.onResolveConflict = null;
    this.onMarkResolved = null;
    this.conflictBlocks = null;
    this.conflictMarkers = false;
    this.conflictText = null;
    this.expandedRuns = new Set();
  }

  openFind(cx) { return this.find.open(cx); }
  closeFind(cx, restore) { return this.find.close(cx, restore); }

  findContent() {
    if (!this.request || diffImageKind(this.request) === "image" || this.svgPreview) return null;
    if (this.markdownSide) {
      const preview = this.markdown;
      if (preview?.text === undefined) return null;
      return { token: preview, entries: () =>
        (preview.findModel ??= buildMarkdownSearch(preview.text, preview.prepared)).entries };
    }
    const rows = this.result?.rows;
    if (!this.result?.searchable) return null;
    return { token: rows, *entries() {
      for (let id = 0; id < rows.length; id++) if (searchableRow(rows[id])) yield { id, text: rows[id].text };
    } };
  }

  revealFind(match) {
    if (this.markdownSide) {
      this.markdownScroll.scroll_to_item(match.id);
      return;
    }
    const rows = this.result.rows, current = this.viewRows ?? this.foldedRows(rows);
    const target = rows[match.id];
    let index = current.indexOf(target);
    if (index === -1) {
      const fold = current.find(row => row.kind === "fold" && match.id >= row.start && match.id < row.end);
      if (!fold) return;
      this.selection.clear();
      this.expandedRuns.add(`${fold.start}-${fold.end}`);
      this.viewRows = this.foldedRows(rows);
      index = this.viewRows.indexOf(target);
    }
    this.scroll.scroll_to_item(index, "center");
    const column = this.columnWidth ?? clampSize(editorView().codeSize, settings().font_size || 14) * 0.68;
    const x = 114 + displayColumns(target.text.slice(0, match.start)) * column;
    this.horizontal.scrollTo(Math.floor(x / this.horizontal.step));
  }

  resizeText(delta, cx) {
    const field = this.markdownSide ? "previewSize" : "codeSize";
    const current = clampSize(editorView()[field], clampSize(settings().font_size, 14));
    updateEditorView({ [field]: clampSize(current + delta, current) });
    this.columnWidth = null;
    cx.notify();
  }

  imageView(request, palette, toolbar, svgImage) {
    const labels = comparisonLabels(request);
    const wide = !!this.imagesWide;
    const mode = actual => button(`diff-image-size-${actual}`, actual ? "Actual size" : "Fit", palette, (_e, cx) => {
      for (const view of this.imageViewports) view.setActual(actual);
      cx.notify();
    }, this.imageViewports[0].actual === actual);
    const bar = toolbar ?? h_flex().min_h(30).px(8).gap(4).flex_wrap().items_center().flex_none()
      .border_b(1).border_color(palette.border);
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(bar.when(svgImage, row => row.child(this.svgButton(palette))).child(mode(false)).child(mode(true)))
      .child(div().id("git-image-comparison").flex().flex_1().min_w(0).min_h(0)
        .when(!wide, panel => panel.flex_col())
        .on_size_change((size, cx) => {
          const next = size.width / (settings().zoom || 1) >= 500;
          if (next !== !!this.imagesWide) { this.imagesWide = next; cx.notify(); }
        })
        .children(this.imageViewports.map((viewport, i) => {
          const preview = this.imagePreviews[i];
          const version = previewSide(request, i === 0);
          const title = cleanLabel(`${i === 0 ? "Base" : "Target"} · ${labels[i]}`);
          return v_flex().flex_1().min_w(0).min_h(0)
            .when(i === 1, panel => (wide ? panel.border_l(1) : panel.border_t(1)).border_color(palette.border))
            .child(h_flex().px(8).h(27).gap(8).items_center().flex_none().bg(palette.raised)
              .child(tip(div().flex_1().min_w(0).truncate(), cleanLabel(version?.path ?? workingPath(request) ?? request.file.path)).child(title))
              .when(!!preview?.path, row => row.child(div().text_size(11).text_color(palette.muted).child(`${preview.width} × ${preview.height}`))))
            .child(viewport.render(`git-diff-image-${i}`, preview, palette));
        })));
  }

  svgButton(palette) {
    return button("diff-svg-preview", this.svgPreview ? "Diff" : "Preview", palette, (_e, cx) => {
      this.closeFind(cx, false);
      this.svgPreview = !this.svgPreview;
      if (!this.svgPreview) this.imageGeneration = null;
      this.load(cx);
      cx.notify();
    }, this.svgPreview, this.svgPreview ? "Show the SVG source diff" : "Compare rendered SVGs");
  }

  // First row of each contiguous add/remove run. Full-file mode has one hunk
  // for the whole file, so hopping by hunk header would never move.
  changeStarts(rows) {
    const starts = [];
    let previous = false;
    for (let index = 0; index < rows.length; index++) {
      const changed = rows[index].kind === "add" || rows[index].kind === "remove" || rows[index].kind === "conflict";
      if (changed && !previous) starts.push(index);
      previous = changed;
    }
    return starts;
  }

  move(direction, rows, cx) {
    const marks = this.full ? this.changeStarts(rows) : rows.flatMap((row, index) => row.kind === "hunk" ? [index] : []);
    if (!marks.length) return;
    this.position = (this.position < 0 ? (direction > 0 ? 0 : marks.length - 1)
      : (this.position + direction + marks.length) % marks.length);
    const index = marks[this.position];
    this.selected = rowKey(rows[index], index);
    this.scroll.scroll_to_item(index);
    cx.notify();
  }

  // The rows the list is showing: long unchanged runs become one fold row.
  // Full file is the exception: it means the whole file, so nothing is folded.
  foldedRows(rows) {
    if (this.full) return rows;
    const visible = [];
    for (let index = 0; index < rows.length;) {
      if (rows[index].kind !== "context") { visible.push(rows[index++]); continue; }
      let end = index;
      while (end < rows.length && rows[end].kind === "context") end++;
      const count = end - index;
      if (count > FOLD_AFTER && !this.expandedRuns.has(`${index}-${end}`)) {
        visible.push({ kind: "fold", start: index, end, count, text: `⋯ ${count} unchanged lines` });
      } else visible.push(...rows.slice(index, end));
      index = end;
    }
    return visible;
  }

  beginNote(cx) {
    const range = this.selection.range, rows = this.viewRows ?? this.result?.rows ?? [];
    if (!range) return;
    const code = [];
    for (let index = range[0].row; index <= range[1].row; index++) {
      const row = rows[index];
      if (!row || row.kind === "hunk" || row.kind === "note" || row.kind === "fold"
        || row.kind === "conflict-action" || row.side === "marker") continue;
      if (row.kind === "conflict" || row.newLine != null || row.oldLine != null) code.push(row);
    }
    if (!code.length) return;
    const side = code[0].kind === "conflict" ? "conflict" : code[0].newLine != null ? "new" : "old";
    let startLine = null, endLine = null;
    const anchor = [];
    for (const row of code) {
      const line = side === "conflict" ? row.number : side === "new" ? row.newLine : row.oldLine;
      if (line == null) continue;
      if (startLine === null) startLine = line;
      endLine = line;
      anchor.push({ line, text: row.text });
    }
    if (startLine === null) return;
    // Reselecting after the diff changed keeps the typed note.
    const keepText = !!this.noteDraft?.stale;
    this.noteDraft = { startLine, endLine: endLine ?? startLine, side, anchor };
    if (!keepText) this.noteInput.set_value("");
    cx.timer.after(0, () => { if (this.noteDraft) this.noteInput.focus(); });
    cx.notify();
  }

  noteAnchorValid() {
    const draft = this.noteDraft;
    if (!draft?.anchor) return true;
    const rows = this.result?.rows ?? [];
    const texts = new Map();
    for (const row of rows) {
      if (row.kind === "hunk" || row.kind === "note" || row.kind === "fold"
        || row.kind === "conflict-action" || row.side === "marker") continue;
      if (draft.side === "conflict") {
        // Context rows around a conflict carry a number too; beginNote anchors them.
        if (row.number != null) texts.set(row.number, row.text);
      } else {
        const line = draft.side === "new" ? row.newLine : row.oldLine;
        if (line != null) texts.set(line, row.text);
      }
    }
    return draft.anchor.every(({ line, text }) => texts.get(line) === text);
  }

  saveNote(cx) {
    const text = this.noteInput.value().trim();
    if (!text || !this.noteDraft || this.noteDraft.stale) return;
    const { startLine, endLine, side } = this.noteDraft;
    this.onNote?.({ startLine, endLine, side, text, file: this.request?.file?.path,
      group: this.request?.group, commit: this.request?.commit?.sha ?? null });
    this.noteDraft = null;
    this.selection.clear();
    cx.notify();
  }

  cancelNote(cx) {
    this.noteDraft = null;
    cx.notify();
  }

  selectedWorkingLine() {
    const rows = this.result?.rows ?? [];
    const index = this.selected === null ? -1 : rows.findIndex((row, i) => rowKey(row, i) === this.selected);
    return workingLineAt(rows, index, this.request?.comparison?.base === null);
  }

  spans(row, index, palette, changeColor, wholeLine) {
    const match = this.highlightRow === row ? this.find.active : null;
    const kinds = [];
    for (const token of row.syntax ?? []) for (let n = 0; n < token.text.length; n++) kinds.push(token.kind);
    return h_flex().flex_1().min_w(0).overflow_hidden().items_center().cursor_text()
      .children(findSpans(syntaxSpans(selectionSpans(row, index, wholeLine ? null : this.selection.range), kinds), match).map(span => {
        const color = span.kind && SYNTAX[span.kind] ? palette[SYNTAX[span.kind]] : palette.foreground;
        return div().flex_none().whitespace_nowrap()
          .when(!span.selected && !wholeLine, text => text.text_color(color))
          .when(span.changed && !span.selected && !wholeLine, text => text.bg(`${changeColor}54`))
          .when(span.selected, text => text.bg(palette.accent).text_color(palette.background))
          .when(span.found, text => text.bg(palette.ansi3).text_color(palette.background))
          .child(span.text.replace(/ /g, "\u00a0"));
      }));
  }

  conflictLine(row, index, palette, height, wholeLine) {
    if (row.side === "marker") {
      return div().w_full().h(height).px(8).flex_none().truncate().bg(`${palette.ansi3}22`)
        .text_color(palette.ansi3).font_semibold().child(row.text);
    }
    const color = row.side === "ours" ? palette.ansi1 : row.side === "theirs" ? palette.ansi4 : palette.ansi3;
    const marker = row.side === "ours" ? "−" : row.side === "theirs" ? "+" : "│";
    const number = value => div().w(42).flex_none().text_right()
      .text_color(wholeLine ? palette.background : palette.dim).child(value == null ? "" : String(value));
    return h_flex().w_full().h(height).items_center().gap(6).min_w(0).relative()
      .when(!!row.side && row.side !== "marker", item => item.bg(`${color}18`))
      .when(wholeLine, item => item.bg(palette.accent).text_color(palette.background))
      .child(number(row.number)).child(number(null))
      .child(div().w(12).flex_none().text_color(wholeLine ? palette.background : color).child(marker))
      .child(this.spans(row, index, palette, color, wholeLine));
  }

  line(row, index, palette, height, selected) {
    if (row.kind === "fold") {
      // Clicks arrive through the virtual list's on_item_click, not a row handler.
      return h_flex().h(height).px(8).w_full().items_center().gap(6).cursor_pointer()
        .bg(selected ? palette.selected : palette.raised).text_color(palette.muted)
        .hover(style => style.bg(palette.hover).text_color(palette.foreground))
        .child(div().child(row.text))
        .child(div().text_size(10.5).text_color(palette.dim).child("click to expand"));
    }
    if (row.kind === "hunk" || row.kind === "note") {
      return div().h(height).px(8).bg(selected ? palette.selected : palette.raised).text_color(palette.muted).child(row.text);
    }
    const wholeLine = this.selection.includesWholeLine(index);
    if (row.kind === "conflict-action") {
      // No on_click here: a virtual list row must not register handlers. The
      // list's on_item_click resolves the block for this row's key.
      return h_flex().w_full().h(height).px(8).gap(6).items_center().flex_none().cursor_pointer()
        .hover(style => style.bg(palette.hover))
        .child(div().flex_1())
        .child(div().h(Math.max(18, height - 4)).px(7).flex().items_center().rounded(4)
          .bg(palette.raised).text_size(10.5).text_color(palette.foreground)
          .child(row.action === "ours" ? "Keep ours" : "Keep theirs"));
    }
    if (this.syntaxLanguage && !row.syntax && row.side !== "marker") {
      row.syntax = highlight(row.text, this.syntaxLanguage);
    }
    if (row.kind === "conflict") return this.conflictLine(row, index, palette, height, wholeLine);
    const number = value => div().w(42).flex_none().text_right().cursor_pointer()
      .text_color(wholeLine ? palette.background : palette.dim).child(value == null ? "" : String(value));
    const added = row.kind === "add", removed = row.kind === "remove";
    const changeColor = added ? palette.ansi2 : palette.ansi1;
    return h_flex().w_full().h(height).items_center().gap(6).min_w(0).relative()
      .when(added || removed, item => item.bg(`${changeColor}25`))
      .when(wholeLine, item => item.bg(palette.accent).text_color(palette.background))
      .when(selected && !wholeLine, item => item.child(div().absolute().inset_0().bg(`${palette.accent}18`))
        .child(div().absolute().top(0).bottom(0).left(0).w(2).bg(palette.accent)))
      .child(number(row.oldLine)).child(number(row.newLine))
      .child(div().w(12).flex_none().text_color(wholeLine ? palette.background : changeColor).child(added ? "+" : removed ? "−" : ""))
      .child(this.spans(row, index, palette, changeColor, wholeLine));
  }

  render(palette, toolbar) {
    const request = this.request;
    if (!request) return message("Select a changed file", palette);
    const { file } = request;
    const working = workingPath(request);
    const external = working ?? request.openPath;
    const kind = diffImageKind(request);
    if (kind === "image" || (kind === "svg" && this.svgPreview)) return this.imageView(request, palette, toolbar, kind === "svg");
    const result = this.result;
    const findBar = this.find.render(palette);
    const allRows = result?.rows ?? [];
    this.highlightRow = !this.markdownSide && this.find.active ? allRows[this.find.active.id] : null;
    const rows = this.foldedRows(allRows);
    this.viewRows = rows;
    const additions = allRows.filter(item => item.kind === "add").length;
    const deletions = allRows.filter(item => item.kind === "remove").length;
    const labels = comparisonLabels(request);
    const font = settings();
    const codeSize = clampSize(editorView().codeSize, font.font_size || 14);
    const markdownSize = clampSize(editorView().previewSize, font.font_size || 14);
    const height = Math.ceil(codeSize * 1.55);
    const columnWidth = this.columnWidth ?? codeSize * 0.68;
    const width = Math.min(22000, Math.max(160, Math.ceil((result?.columns ?? 0) * columnWidth) + 120));
    const probe = div().id("diff-font-probe").absolute().top(0).left(0).opacity(0).flex_none().whitespace_nowrap()
      .child("0000000000").on_size_change((size, cx) => {
        const measured = size.width / (10 * (font.zoom || 1));
        if (measured > 0 && Math.abs(measured - (this.columnWidth ?? 0)) > 0.01) {
          this.columnWidth = measured;
          cx.notify();
        }
      });
    const selection = this.selection.bind(div().id("diff-selectable").size_full().relative(), rows, height,
      columnWidth, font.zoom || 1, index => { this.selected = rowKey(rows[index], index); });
    const content = this.horizontal.render("git-diff-horizontal", width,
        v_virtual_list("git-diff-rows", rows.length, height, index => rowKey(rows[index], index), range =>
          rows.slice(range.start, range.end).map((row, index) => this.line(row, range.start + index, palette, height,
            rowKey(row, range.start + index) === this.selected))).size_full().track_scroll(this.scroll)
          .on_item_click((key, cx) => {
            const fold = rows.find(row => row.kind === "fold" && rowKey(row) === key);
            if (fold) {
              if (this.request !== request) return;
              this.selection.clear();
              this.expandedRuns.add(`${fold.start}-${fold.end}`);
              cx.notify();
              return;
            }
            const action = rows.find((row, index) => row.kind === "conflict-action" && rowKey(row, index) === key);
            if (action) {
              if (this.request !== request) return;
              this.onResolveConflict?.(action.block, action.action, cx);
              return;
            }
            if (this.request !== request || this.selection.range) return;
            this.selected = key;
            cx.notify();
          }));
    const selectable = selection.child(content).flex_1().min_w(0);
    const list = div().id("diff-scroll-region").relative().min_h(0).min_w(0).flex_1()
      .child(h_flex().size_full().min_h(0).min_w(0).child(selectable))
      .child(probe)
      .child(Scrollbar.vertical("git-diff-rows").mode("always").scroll_size(0, rows.length * height)
        .viewport_from_layout().absolute().top(0).right(0).bottom(0).w(10));
    const bar = toolbar ?? h_flex().min_h(30).px(8).gap(4).flex_wrap().items_center().flex_none()
      .border_b(1).border_color(palette.border);
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(bar
        .child(div().w(1).h(16).flex_none().bg(palette.border).mx(1))
        .child(iconButton("diff-previous", svg("mods/multiagent-git/arrow-up.svg").size(13), palette,
          (_e, cx) => this.move(-1, rows, cx), { hint: "Previous change" }))
        .child(iconButton("diff-next", svg("mods/multiagent-git/arrow-down.svg").size(13), palette,
          (_e, cx) => this.move(1, rows, cx), { hint: "Next change" }))
        .child(button("diff-text-smaller", "-", palette, (_e, cx) => this.resizeText(-1, cx), false,
          `Smaller ${this.markdownSide ? "preview" : "diff"} text`))
        .child(button("diff-text-larger", "+", palette, (_e, cx) => this.resizeText(1, cx), false,
          `Larger ${this.markdownSide ? "preview" : "diff"} text`))
        .when(!request.context?.on && request.group !== "conflicts" && file.status !== "D" && !!external,
          row => row.child(button("diff-external", "Open in editor", palette, (_e, cx) => {
          const path = joinPath(request.context.root, external);
          const line = this.selectedWorkingLine() ?? 1;
          // `path:line` is ambiguous when a POSIX path contains a colon.
          const positional = window()?.platform === "windows" || !path.includes(":");
          cx.spawn(async () => {
            try {
              if (!await pathIsContained(path, request.context.root, request.context.on)) {
                notify({ title: "Open blocked", body: "Refusing to open a path outside the repository", level: "warning" });
                return;
              }
              // Windows' `code` is a .cmd shim, which exec() cannot spawn directly.
              const opened = window()?.platform === "windows"
                ? await exec("powershell", ["-NoProfile", "-Command", `& code -g ${psQuote(`${path}:${line}`)}`])
                : await exec("code", positional ? ["-g", `${path}:${line}`] : ["--", path]);
              if (opened.code !== 0) throw new Error(opened.stderr.trim() || "Could not start the editor");
            } catch (error) {
              notify({ title: "Could not open the editor", body: String(error), level: "error" });
            }
          });
        }, false, "Open the working file in VS Code at the selected line")))
        .when(isHtml(working ?? "") && !request.context?.on && request.group === "changes" && (file.status ?? "") !== "D",
          row => row.child(button("diff-html-open", this.htmlConfirm ? "Confirm open" : "Open in browser", palette, (_e, cx) => {
            if (!this.htmlConfirm) {
              this.htmlConfirm = true;
              cx.notify();
              return;
            }
            this.htmlConfirm = false;
            const path = joinPath(request.context.root, working);
            cx.spawn(() => openWorkingExternal(path, request.context, "browser"));
            cx.notify();
          }, this.htmlConfirm, this.htmlConfirm ? "Open untrusted repository HTML?" : "Open the working HTML file in the system browser")))
        .when(kind === "svg", row => row.child(this.svgButton(palette)))
        .when(this.markdownSide ? this.markdown?.text !== undefined : !!result?.searchable,
          row => row.child(button("diff-find-open", "Find", palette, (_e, cx) => this.openFind(cx),
            this.find.visible, "Find in this diff or preview (Ctrl+F / Cmd+F)")))
        .when(!file.untracked && request.group !== "conflicts" && !this.full, row => row.child(button("diff-context", this.contextLines === 3 ? "More Context" : "Less Context", palette, (_e, cx) => {
          this.contextLines = this.contextLines === 3 ? 100 : 3;
          this.load(cx);
          cx.notify();
        })))
        .when(!file.untracked && request.group !== "conflicts", row => row.child(button("diff-full", this.full ? "Hunks" : "Full file", palette, (_e, cx) => {
          this.full = !this.full;
          this.position = -1;
          if (!this.full) this.contextLines = 3;
          // Full file starts at line 1; open at the first change instead.
          this.revealChange = this.full;
          this.load(cx);
          cx.notify();
        }, this.full, this.full ? "Show changes with 3 lines of context" : "Show the whole file with changes marked")))
        .when(this.notesEnabled && !this.markdownSide && !!this.selection.range, row => row.child(button("diff-note", "Note", palette,
          (_e, cx) => this.beginNote(cx), false, "Add a note on the selected lines")))
        .when(!!result, row => row.child(h_flex().flex_none().gap(4).text_size(11)
          .when(additions > 0, item => item.child(div().text_color(palette.ansi2).child(`+${additions}`)))
          .when(deletions > 0, item => item.child(div().text_color(palette.ansi1).child(`−${deletions}`)))))
        .when(isMarkdown(file.path) && request.group !== "conflicts", row => row.children(["Base", "Target"].map(side =>
          button(`preview-${side}`, side, palette, (_e, cx) => this.showMarkdown(side, cx), this.markdownSide === side, `${side} Markdown preview`)))))
      .when(!!findBar, view => view.child(findBar))
      .when(!!this.noteDraft, view => view.child(this.noteDraft.stale
        ? h_flex().px(8).py(4).gap(4).items_center().flex_none().border_b(1).border_color(palette.border)
          .child(div().flex_1().min_w(0).text_size(11).text_color(palette.ansi3)
            .child("The lines changed. Select them again to save this note."))
          .child(button("diff-note-cancel", "Cancel", palette, (_e, cx) => this.cancelNote(cx)))
        : h_flex().px(8).py(4).gap(4).items_center().flex_none().border_b(1).border_color(palette.border)
          .child(field("diff-note-text", this.noteInput, palette))
          .child(button("diff-note-save", "Save note", palette, (_e, cx) => this.saveNote(cx)))
          .child(button("diff-note-cancel", "Cancel", palette, (_e, cx) => this.cancelNote(cx)))))
      .when(result?.truncated, view => view.child(message("Diff preview truncated", palette)))
      .when(!this.markdownSide && request.group !== "conflicts", view => view.child(h_flex().h(24).flex_none().border_b(1).border_color(palette.border).bg(palette.raised)
        .items_center().gap(6).text_color(palette.muted)
        .children(["Old", "New"].map(label => div().w(42).flex_none().text_right().child(label)))
        .child(tip(div().px(10).flex_1().min_w(0).truncate(), cleanLabel(labels.join(" → "))).child(cleanLabel(labels.join(" → "))))))
      .when(!this.markdownSide && request.group === "conflicts", view => view.child(h_flex().h(28).flex_none().border_b(1)
        .border_color(palette.border).bg(palette.raised).items_center().gap(10).px(10).text_size(11).text_color(palette.muted)
        .child("Conflict blocks")
        .child(div().text_color(palette.ansi1).child("− ours"))
        .child(div().text_color(palette.ansi4).child("+ theirs"))
        .child(div().text_color(palette.ansi3).child("│ base"))
        .when(!!result && !this.conflictBlocks?.length && !this.conflictMarkers && !result?.readTruncated, row => row.child(div().flex_1()).child(button("conflict-mark", "Mark resolved", palette,
          (_e, cx) => this.onMarkResolved?.(cx), false, "Stage the resolved file")))))
      .child(request.group === "conflicts" && result?.readTruncated
          ? message("File is too large to verify conflict markers. Resolve it in an editor.", palette)
        : this.markdownSide ? (this.markdown?.text !== undefined
          ? markdownPreview("git-revision-preview", this.markdown.text, this.markdownScroll, markdownSize, this.markdown.prepared,
            this.find.visible && this.find.query ? { model: this.markdown.findModel, active: this.find.active } : null)
        : message(this.markdown?.error ?? "Loading preview…", palette))
        : this.error || !rows.length ? message(this.error || (result?.binary ? "Binary file changed" : result
          ? (request.group === "conflicts" ? "Unmerged file. Open the working file to review conflict markers." : "No text diff") : "Loading diff…"), palette)
          : this.autoScroll.bind(list, "git-diff", this.scroll, height, palette, this.horizontal)
            .font_family(font.font_family ?? "JetBrains Mono").text_size(codeSize));
  }
}

Object.assign(DiffView.prototype, diffLoadMethods);

return { DiffView: DiffView };
}
