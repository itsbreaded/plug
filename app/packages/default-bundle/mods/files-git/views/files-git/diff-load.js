export default function create(plugBindings) {
const readTextFile = plugBindings.actions.readTextFile;

const joinPath = plugBindings.module1.joinPath;

const pathIsContained = plugBindings.module9.pathIsContained;

const displayColumns = plugBindings.module12.displayColumns;
const parseConflicts = plugBindings.module12.parseConflicts;
const parsePatch = plugBindings.module12.parsePatch;
const patchFromText = plugBindings.module12.patchFromText;
const previewSide = plugBindings.module12.previewSide;
const workingPath = plugBindings.module12.workingPath;

const markChangedWords = plugBindings.module36.markChangedWords;

const loadRevisionImage = plugBindings.module15.loadRevisionImage;
const loadWorkingImage = plugBindings.module15.loadWorkingImage;

const imageKind = plugBindings.module14.imageKind;

const prepareMarkdown = plugBindings.module23.prepareMarkdown;

const panelSettings = plugBindings.module2.panelSettings;

const languageFor = plugBindings.module37.languageFor;

const utf8Length = plugBindings.module5.utf8Length;


// Large enough that Git includes the whole text file around every change.
const FULL_CONTEXT = 1_000_000;
// exec() captures at most 8 MiB and readTextFile at most 1 MiB.
const CAPTURE_LIMIT = 8 * 1024 * 1024;
const READ_LIMIT = 1024 * 1024;
// Full file is one hunk spanning the whole file; the normal 6,000-row cap can
// end before the changes. The 8 MiB capture still bounds this.
const FULL_LIMIT = 50_000;

function diffImageKind({ file, group }) {
  if (group === "conflicts") return null;
  const before = file.oldPath && imageKind(file.oldPath), after = imageKind(file.path);
  return before === "image" || after === "image" ? "image" : before || after;
}

// Hunk keys use their header text so a hunk keeps its key when folds shift
// later row indices.
function rowKey(row, index) {
  if (row.kind === "hunk") return `hunk:${row.text}`;
  if (row.kind === "fold") return `fold:${row.start}-${row.end}`;
  if (row.kind === "conflict-action") return `conflict-action:${row.action}:${row.block?.start ?? index}`;
  if (row.kind === "conflict") return `conflict:${row.side}:${row.number ?? index}`;
  return row.oldLine !== undefined || row.newLine !== undefined
    ? `${row.kind}:${row.oldLine ?? ""}:${row.newLine ?? ""}` : `${row.kind}:${index}`;
}

const searchableRow = row => row.kind === "add" || row.kind === "remove" || row.kind === "context"
  || (row.kind === "conflict" && row.side !== "marker");

function conflictReason(file) {
  if (file.code === "DU") return "Deleted by us · the working file is theirs";
  if (file.code === "UD") return "Deleted by them · the working file is ours";
  if (file.code === "AA") return "Both added · no conflict markers found";
  return "Both modified · no conflict markers found";
}

// Fetch, parse and publish the diff model. Mixed into DiffView.
const diffLoadMethods = {
  open(request, cx, refresh = false) {
    const previous = this.request;
    const sameDiff = !!request && !!previous && previous.context === request.context
      && previous.group === request.group && previous.file.path === request.file.path
      && previous.file.oldPath === request.file.oldPath && previous.commit?.sha === request.commit?.sha
      && previous.comparison?.base === request.comparison?.base
      && previous.comparison?.target === request.comparison?.target;
    const preserve = refresh && sameDiff;
    this.request = request;
    this.resultInput = null;
    this.imageGeneration = null;
    if (!preserve) {
      this.closeFind(cx, false);
      this.find.reset();
      this.contextLines = 3;
      this.full = panelSettings().defaultFull;
      this.revealChange = this.full;
      this.expandedRuns.clear();
      this.viewRows = null;
      this.markdownSide = null;
      this.markdown = null;
      this.imagePreviews = [null, null];
      for (const viewport of this.imageViewports) viewport.setActual(false);
      this.svgPreview = false;
      this.syntaxLanguage = null;
      this.htmlConfirm = false;
      this.result = null;
      this.error = null;
      this.position = -1;
      this.selected = null;
      this.selection.clear();
      this.noteDraft = null;
      this.conflictBlocks = null;
      this.conflictMarkers = false;
      this.conflictText = null;
      if (request) {
        this.scroll.scroll_to_item(0);
        this.markdownScroll.scroll_to_item(0);
        this.horizontal.scrollTo(0);
      }
    }
    if (request) {
      this.load(cx);
      if (this.markdownSide) this.showMarkdown(this.markdownSide, cx, true);
    }
    if (this.isVisible()) cx.notify();
  },

  async loadConflict(context, file) {
    const path = joinPath(context.root, file.path);
    if (!await pathIsContained(path, context.root, context.on)) {
      throw new Error("Refusing to access a path outside the repository");
    }
    const text = await readTextFile(path, { on: context.on }).catch(() => null);
    if (text === null) throw new Error("Cannot read the conflicted file");
    if (text.includes("\0")) throw new Error("Binary conflict · resolve it in an editor");
    // readTextFile stops at 1 MiB; markers past the cap cannot be checked here.
    const truncated = utf8Length(text) >= READ_LIMIT - 4;
    const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const parsed = parseConflicts(normalized);
    if (parsed) return { ...parsed, text: normalized, truncated: !!parsed.truncated, readTruncated: truncated };
    const lines = normalized.replace(/\n$/, "").split("\n");
    const markers = /^(?:<{7}|\|{7}|={7}|>{7})(?:\s|$)/m.test(normalized);
    return { rows: [{ kind: "note", text: truncated
        ? "File is too large to verify conflict markers; resolve it in an editor."
        : markers
          ? "Conflict markers are present but not a complete block; resolve them in an editor."
          : conflictReason(file) },
      ...lines.slice(0, 1500).map((line, index) => ({ kind: "context", number: index + 1, newLine: index + 1,
        text: (line || " ").replace(/\t/g, "    ") }))],
      blocks: [], markers, text: normalized, binary: false, truncated: lines.length > 1500, readTruncated: truncated };
  },

  loadImages(request, cx) {
    const { context } = request;
    const generation = this.imageGeneration = {};
    for (const index of [0, 1]) {
      const version = previewSide(request, index === 0);
      const previous = this.imagePreviews[index];
      const publish = (preview, task) => {
        if (this.imageGeneration !== generation || this.request !== request || preview === previous) return;
        if (preview?.error && preview.error === previous?.error) return;
        this.imagePreviews[index] = preview;
        if (this.isVisible()) task.notify();
      };
      if (!version) {
        publish({ error: "No file in this version", unavailable: true }, cx);
        continue;
      }
      if (!imageKind(version.path)) {
        publish({ error: "This version is not an image", unavailable: true }, cx);
        continue;
      }
      cx.spawn(async task => {
        try {
          const preview = version.revision === null
            ? await loadWorkingImage(joinPath(context.root, version.path), context, previous)
            : await loadRevisionImage(version.path, version.revision, context, previous);
          publish(preview, task);
        } catch (error) {
          publish({ error: error.message }, task);
        }
      });
    }
  },

  load(cx) {
    const request = this.request;
    if (!request) return;
    const generation = this.generation = {};
    const { context, group, comparison, file } = request;
    const kind = diffImageKind(request);
    if (kind === "image" || (kind === "svg" && this.svgPreview)) {
      if (kind === "image") this.result = { rows: [], binary: true, truncated: false };
      this.error = null;
      this.loadImages(request, cx);
      return;
    }
    const contextLines = this.full ? FULL_CONTEXT : this.contextLines;
    cx.spawn(async task => {
      const current = () => this.request === request && this.generation === generation;
      const unchanged = (...input) => !this.error && this.resultInput?.length === input.length
        && input.every((value, i) => value === this.resultInput[i]);
      try {
        let result, input;
        if (file.untracked) {
          const path = joinPath(context.root, file.path);
          if (!await pathIsContained(path, context.root, context.on)) {
            throw new Error("Refusing to access a path outside the repository");
          }
          const text = await readTextFile(path, { on: context.on });
          if (text === null) throw new Error("The working file is unavailable");
          const revision = file.refExists ? await context.repo.blob(comparison.base ?? comparison.target, file.path) : "";
          if (!current() || unchanged(text, revision)) return;
          input = [text, revision];
          result = comparison?.base === null ? patchFromText(text, revision) : patchFromText(revision, text);
          if (utf8Length(text) >= READ_LIMIT - 4) result.truncated = true;
        } else if (group === "conflicts") {
          result = await this.loadConflict(context, file);
          if (!current() || unchanged(result.text, result.readTruncated)) return;
          input = [result.text, result.readTruncated];
        } else {
          // A whole-file diff on a slow remote share needs longer than the
          // default Git call.
          const options = this.full ? { timeout: context.on ? 120000 : 60000 } : undefined;
          const raw = group === "unpushed"
            ? (context.snapshot?.upstreamOid ? await context.repo.unpushedPatch(file, context.snapshot.upstreamOid, contextLines, options)
              : (() => { throw new Error("This branch has no upstream to compare against"); })())
            : group === "commit"
              ? (request.commit ? await context.repo.commitPatch(request.commit.sha, request.commit.parent, file, contextLines, options)
                : (() => { throw new Error("No commit selected"); })())
              : await context.repo.patch(group, file, comparison, contextLines, options);
          if (!current() || unchanged(raw)) return;
          input = [raw];
          result = parsePatch(raw, contextLines === FULL_CONTEXT ? FULL_LIMIT : undefined);
          if (utf8Length(raw) >= CAPTURE_LIMIT - 4096) result.truncated = true;
        }
        markChangedWords(result.rows);
        if (group === "conflicts") {
          this.conflictBlocks = result.blocks ?? [];
          this.conflictMarkers = !!result.markers;
          this.conflictText = result.text ?? null;
        }
        // Highlight lazily in line(): only visible rows pay for tokenizing.
        this.syntaxLanguage = languageFor(workingPath(request) ?? file.path);
        result.columns = result.rows.reduce((max, row) => Math.max(max, displayColumns(row.text)), 0);
        result.searchable = result.rows.some(searchableRow);
        if (this.selection.anchor && (this.result?.rows.length !== result.rows.length || result.rows.some((row, index) => {
          const previous = this.result.rows[index];
          return rowKey(row, index) !== rowKey(previous, index) || row.text !== previous.text || row.source !== previous.source;
        }))) this.selection.clear();
        this.resultInput = input;
        this.result = result;
        this.error = null;
        this.viewRows = null;
        if (this.revealChange) {
          this.revealChange = false;
          const first = this.changeStarts(result.rows)[0];
          if (first !== undefined) this.scroll.scroll_to_item(Math.max(0, first - 3));
        }
        this.find.refresh(task);
        // A note draft is pinned to the lines it was written on: if they moved
        // or changed, keep the text but require the person to select them again.
        if (this.noteDraft && !this.noteAnchorValid()) this.noteDraft.stale = true;
        if (this.isVisible()) task.notify();
      } catch (error) {
        if (current()) {
          if (this.noteDraft) this.noteDraft.stale = true;
          if (this.error !== String(error)) {
            this.error = String(error);
            if (this.isVisible()) task.notify();
          }
        }
      }
    });
  },

  showMarkdown(side, cx, refresh = false) {
    if (!refresh) this.closeFind(cx, false);
    if (!refresh && this.markdownSide === side) {
      this.markdownSide = null;
      this.previewGeneration = null;
      cx.notify();
      return;
    }
    const request = this.request;
    if (!request) return;
    const { context } = request;
    this.markdownSide = side;
    if (!refresh) {
      this.markdown = null;
      this.markdownScroll.scroll_to_item(0);
    }
    const generation = this.previewGeneration = {};
    cx.spawn(async task => {
      const publish = (next, progress = false) => {
        if (this.request !== request || this.previewGeneration !== generation || this.markdownSide !== side) return false;
        const same = this.markdown && this.markdown.text === next.text && this.markdown.error === next.error
          && this.markdown.prepared === next.prepared;
        if (!same) {
          this.markdown = next;
          this.find.refresh(task);
        }
        if ((!same || progress) && this.isVisible()) task.notify();
        return true;
      };
      try {
        const version = previewSide(request, side === "Base");
        const missing = { error: `No ${side.toLowerCase()} version` };
        if (!version) { publish(missing); return; }
        const { revision } = version;
        const path = revision === null ? joinPath(context.root, version.path) : version.path;
        if (revision === null && !await pathIsContained(path, context.root, context.on)) {
          throw new Error("Refusing to access a path outside the repository");
        }
        const raw = revision === null ? await readTextFile(path, { on: context.on }) : await context.repo.blob(revision, path);
        if (raw === null) { publish(missing); return; }
        if (raw.includes("\0")) { publish({ error: "Binary content" }); return; }
        if (this.previewGeneration !== generation || this.request !== request) return;
        const text = (raw.startsWith("\uFEFF") ? raw.slice(1) : raw).slice(0, 400000);
        const source = { path, revision, root: context.root, on: context.on, repo: context.repo };
        const prepared = await prepareMarkdown(text, source, this.markdown?.text === text ? this.markdown.prepared : null,
          model => publish({ text, prepared: model }, true));
        publish({ text, prepared });
      } catch (error) {
        publish({ error: String(error) });
      }
    });
    if (!refresh) cx.notify();
  },
};

return { diffImageKind: diffImageKind, rowKey: rowKey, searchableRow: searchableRow, diffLoadMethods: diffLoadMethods };
}
