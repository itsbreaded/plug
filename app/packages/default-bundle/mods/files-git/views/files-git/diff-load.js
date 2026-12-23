import { imageTransfer } from './image-queue.js';
import { fromGit, fromText } from './review-data.js';
export default function create(plugBindings) {
const readTextFile = plugBindings.actions.readTextFile;

const joinPath = plugBindings.paths.joinPath;

const pathIsContained = plugBindings.fileAccess.pathIsContained;

const parseConflicts = plugBindings.diffData.parseConflicts;
const previewSide = plugBindings.diffData.previewSide;

const loadRevisionImage = plugBindings.imagePreview.loadRevisionImage;
const loadWorkingImage = plugBindings.imagePreview.loadWorkingImage;

const imageKind = plugBindings.imageFormat.imageKind;

const isHtml = path => /\.html?$/i.test(path);

function htmlSides(request) {
  if (!request || request.group === "conflicts") return [];
  return ["Base", "Target"].filter(side => isHtml(previewSide(request, side === "Base")?.path));
}

const prepareMarkdown = plugBindings.markdown.prepareMarkdown;

const panelSettings = plugBindings.panelSettings.panelSettings;

const utf8Length = plugBindings.textUtils.utf8Length;

// Large enough that Git includes the whole text file around every change.
const FULL_CONTEXT = 1_000_000;
// exec() captures at most 8 MiB and readTextFile at most 1 MiB.
const CAPTURE_LIMIT = 8 * 1024 * 1024;
const READ_LIMIT = 1024 * 1024;
function diffImageKind({ file, group }) {
  if (group === "conflicts") return null;
  const before = file.oldPath && imageKind(file.oldPath), after = imageKind(file.path);
  return before === "image" || after === "image" ? "image" : before || after;
}

const searchableRow = row => row.kind === "add" || row.kind === "remove" || row.kind === "context"
  || (row.kind === "conflict" && row.side !== "marker");

function conflictReason(file) {
  if (file.code === "DU") return "Deleted by us · the working file is theirs";
  if (file.code === "UD") return "Deleted by them · the working file is ours";
  if (file.code === "AA") return "Both added · no conflict markers found";
  return "Both modified · no conflict markers found";
}

// Compute toolbar availability once per comparison, not on every panel render.
// Monaco keeps context on each changed edge and folds at least three lines.
function summarize(result) {
  let additions = 0, deletions = 0, changes = 0, gap = 0, maxContext = 0;
  for (const row of result.rows) {
    if (row.kind === "context") { gap++; continue; }
    if (row.kind === "note") continue;
    if (!changes || gap) {
      maxContext = Math.max(maxContext, (gap - 3) / (changes ? 2 : 1));
      changes++;
    }
    gap = 0;
    if (row.kind === "add") additions++;
    if (row.kind === "remove") deletions++;
    if (!result.initialRange) {
      const line = row.newLine ?? row.oldLine;
      result.initialRange = { side: row.newLine ? "new" : "old", first: line, last: line };
    }
  }
  // A resolved conflict can still be reviewed before staging, with no markers left.
  if (!result.initialRange && result.versions && result.after) {
    result.initialRange = { side: "new", first: 1, last: 1 };
  }
  maxContext = Math.max(maxContext, gap - 3);
  Object.assign(result, { additions, deletions, changes, maxContext });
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
    this.generation?.abort();
    this.request = request;
    this.resultInput = null;
    this.imageGeneration?.abort();
    this.imageGeneration = null;
    if (!preserve) {
      this.closeFind(cx, false);
      this.find.reset();
      this.contextLines = 3;
      this.full = panelSettings().defaultFull;
      this.range = null;
      this.split = false;
      this.stageSide = "Ours";
      this.block = 0;

      this.markdownSide = null;
      this.markdown = null;
      this.imagePreviews = [null, null];
      for (const viewport of this.imageViewports) viewport.setActual(false);
      this.svgPreview = false;

      this.result = null;
      this.error = null;

      this.conflictBlocks = null;
      this.conflictMarkers = false;
      this.conflictText = null;
      if (request) this.markdownScroll.scroll_to_item(0);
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
      ...lines.map((line, index) => ({ kind: "context", number: index + 1, newLine: index + 1,
        text: line }))],
      blocks: [], markers, text: normalized, binary: false, truncated: false, readTruncated: truncated };
  },

  loadImages(request, cx, only) {
    const { context } = request;
    if (only == null) {
      this.imageGeneration?.abort();
      this.imageGeneration = new AbortController();
    } else {
      // Retrying one side must leave an in-flight sibling alone.
      if (request !== this.request || !this.imageGeneration || !this.imagePreviews[only]?.error) return;
      this.imagePreviews[only] = null;
      cx.notify();
    }
    const generation = this.imageGeneration;
    const { signal } = generation;
    for (const index of only == null ? [0, 1] : [only]) {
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
          const source = { ...context, signal };
          const preview = await imageTransfer(context.on, () => version.revision === null
            ? loadWorkingImage(joinPath(context.root, version.path), source, previous)
            : loadRevisionImage(version.path, version.revision, source, previous), { signal });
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
    this.generation?.abort();
    const generation = this.generation = new AbortController();
    const { context, group, comparison, file } = request;
    const kind = diffImageKind(request);
    if (kind === "image" || (kind === "svg" && this.svgPreview)) {
      if (kind === "image") this.result = { rows: [], binary: true, truncated: false };
      this.error = null;
      this.loadImages(request, cx);
      return;
    }
    const contextLines = FULL_CONTEXT;
    cx.spawn(async task => {
      const current = () => this.request === request && !generation.signal.aborted;
      const unchanged = (...input) => !this.error && this.resultInput?.length === input.length
        && input.every((value, i) => value === this.resultInput[i]);
      try {
        if (!current()) return;
        let result, input;
        if (file.untracked) {
          const path = joinPath(context.root, file.path);
          if (!await pathIsContained(path, context.root, context.on)) {
            throw new Error("Refusing to access a path outside the repository");
          }
        }
        if (file.untracked && (group !== 'changes' || comparison)) {
          const path = joinPath(context.root, file.path);
          if (!current()) return;
          const [text, revision] = await Promise.all([
            readTextFile(path, { on: context.on }),
            file.refExists ? context.repo.blob(comparison.base ?? comparison.target, file.path) : "",
          ]);
          if (text === null) throw new Error("The working file is unavailable");
          if (!current() || unchanged(text, revision)) return;
          input = [text, revision];
          result = comparison?.base === null ? fromText(text, revision) : fromText(revision, text);
          if (utf8Length(text) >= READ_LIMIT - 4) result.truncated = true;
        } else if (group === "conflicts") {
          result = await this.loadConflict(context, file);
          if (!current()) return;
          const versions = await Promise.all([1, 2, 3].map(stage =>
            context.repo.result(["cat-file", "blob", ":" + stage + ":" + file.path])));
          result.versions = Object.fromEntries(versions.map((version, i) =>
            [["Base", "Ours", "Theirs"][i], version.code === 0 ? version.stdout : ""]));
          result.after = result.text;
          input = [result.text, result.readTruncated, ...Object.values(result.versions)];
          if (!current() || unchanged(...input)) return;
        } else {
          // A whole-file diff on a slow remote share needs longer than the
          // default Git call.
          const options = { timeout: context.on ? 120000 : 60000, signal: context.on ? generation.signal : undefined };
          const raw = group === "unpushed"
            ? (context.snapshot?.upstreamOid ? await context.repo.unpushedPatch(file, context.snapshot.upstreamOid, contextLines, options)
              : (() => { throw new Error("This branch has no upstream to compare against"); })())
            : group === "commit"
              ? (request.commit ? await context.repo.commitPatch(request.commit.sha, request.commit.parent, file, contextLines, options)
                : (() => { throw new Error("No commit selected"); })())
              : await context.repo.patch(group, file, comparison, contextLines, options);
          if (!current() || unchanged(raw)) return;
          input = [raw];
          if (utf8Length(raw) >= CAPTURE_LIMIT - 4096) throw Error("Diff exceeds the 8 MiB capture limit.");
          result = fromGit(raw);
        }
        if (group === "conflicts") {
          this.conflictBlocks = result.blocks ?? [];
          this.conflictMarkers = !!result.markers;
          this.conflictText = result.text ?? null;
        }
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)));
        if (!current()) return;
        result.reviewId = new Uint8Array(digest).join('.');
        this.onReview?.(request, result.reviewId);
        summarize(result);
        result.searchable = result.rows.some(searchableRow);
        this.resultInput = input;
        this.result = result;
        this.error = null;
        this.find.refresh(task);
        if (this.isVisible()) task.notify();
      } catch (error) {
        if (current()) {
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
        const same = !next.html && this.markdown && this.markdown.text === next.text && this.markdown.error === next.error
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
        if (this.previewGeneration !== generation || this.request !== request) return;
        const raw = revision === null ? await readTextFile(path, { on: context.on }) : await context.repo.blob(revision, path);
        if (raw === null) { publish(missing); return; }
        if (raw.includes("\0")) { publish({ error: "Binary content" }); return; }
        if (this.previewGeneration !== generation || this.request !== request) return;
        if (isHtml(version.path)) {
          if (utf8Length(raw) >= (revision === null ? READ_LIMIT : CAPTURE_LIMIT) - 4) {
            publish({ error: "HTML file too large to preview" });
            return;
          }
          publish({ text: raw, html: { path, revision, root: context.root, on: context.on,
            repo: context.repo, side, refresh: generation } });
          return;
        }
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

return { htmlSides, diffImageKind: diffImageKind, searchableRow: searchableRow, diffLoadMethods: diffLoadMethods };
}
