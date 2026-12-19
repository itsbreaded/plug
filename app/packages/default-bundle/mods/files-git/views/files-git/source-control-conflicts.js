export default function create(plugBindings) {
const readTextFile = plugBindings.actions.readTextFile;

const pathIsContained = plugBindings.module9.pathIsContained;
const writeWorkingFile = plugBindings.module9.writeWorkingFile;

const hasConflictMarkers = plugBindings.module41.hasConflictMarkers;
const markResolvedGit = plugBindings.module41.markResolved;

const joinPath = plugBindings.module1.joinPath;


// Conflict block resolution. Mixed into SourceControl.
const conflictMethods = {
  askConflict(block, side, cx) {
    const request = this.diff.request;
    if (!request || request.group !== "conflicts" || !block || this.busy) return;
    this.conflictConfirm = { block, side, file: request.file, text: this.diff.conflictText, context: this.context };
    this.discardConfirm = null;
    this.problem = null;
    cx.notify();
  },

  resolveConflict(cx) {
    const confirm = this.conflictConfirm;
    if (!confirm || this.busy) return;
    const context = this.context, operation = this.busy = {};
    const path = joinPath(context.root, confirm.file.path);
    this.problem = null;
    cx.spawn(async task => {
      try {
        if (confirm.context !== context) throw new Error("The repository changed. Confirm the conflict block again.");
        if (!await pathIsContained(path, context.root, context.on)) {
          throw new Error("Refusing to write outside the repository");
        }
        const draft = this.editor.draft(context, path);
        if (draft) throw new Error("Save or resolve the open draft before editing this conflict.");
        const text = await readTextFile(path, { on: context.on });
        if (text === null) throw new Error("Cannot read the conflicted file");
        const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
        if (normalized !== confirm.text) throw new Error("The file changed. Refresh and try again.");
        const lines = normalized.split("\n");
        const chosen = confirm.side === "ours"
          ? lines.slice(confirm.block.oursStart, confirm.block.oursEnd)
          : lines.slice(confirm.block.theirsStart, confirm.block.theirsEnd);
        const next = [...lines.slice(0, confirm.block.start), ...chosen, ...lines.slice(confirm.block.end + 1)].join("\n");
        const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
        const eol = text.includes("\r\n") ? "\r\n" : "\n";
        await writeWorkingFile(path, bom + next.replace(/\n/g, eol), text, context.on);
        if (this.conflictConfirm === confirm) this.conflictConfirm = null;
      } catch (error) {
        if (this.context === context) this.problem = String(error);
      } finally {
        if (this.busy === operation) this.busy = null;
        if (this.context === context) this.refresh(task, true);
        if (this.isVisible()) task.notify();
      }
    });
    cx.notify();
  },

  markResolved(cx) {
    const request = this.diff.request;
    if (!request || request.group !== "conflicts" || this.busy || this.state.mode !== "Working Tree") return;
    const context = this.context, snapshot = context.snapshot, operation = this.busy = {};
    const path = joinPath(context.root, request.file.path);
    const stillCurrent = () => this.isCurrent(context) && this.busy === operation && this.state.mode === "Working Tree";
    this.problem = null;
    cx.spawn(async task => {
      try {
        const draft = this.editor.draft(context, path);
        if (draft) throw new Error("Save or resolve the open draft before marking this file resolved.");
        if (!await pathIsContained(path, context.root, context.on)) {
          throw new Error("Refusing to access a path outside the repository");
        }
        // Scan the whole file; readTextFile stops at 1 MiB and cannot prove that
        // markers past the cap are gone.
        if (await hasConflictMarkers(context.repo, path)) {
          throw new Error("Conflict markers remain; resolve them in an editor before marking the file resolved.");
        }
        if (!await markResolvedGit(context.repo, request.file, snapshot, stillCurrent) || !stillCurrent() || this.diff.request !== request) return;
        this.conflictConfirm = null;
        this.clearFile(task);
      } catch (error) {
        if (this.context === context) this.problem = String(error);
      } finally {
        if (this.busy === operation) this.busy = null;
        if (this.context === context) this.refresh(task);
        if (this.isVisible()) task.notify();
      }
    });
    cx.notify();
  },
};

return { conflictMethods: conflictMethods };
}
