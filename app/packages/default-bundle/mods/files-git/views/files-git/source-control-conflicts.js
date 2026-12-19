export default function create(plugBindings) {
const readTextFile = plugBindings.actions.readTextFile;

const pathIsContained = plugBindings.fileAccess.pathIsContained;
const writeWorkingFile = plugBindings.fileAccess.writeWorkingFile;

const hasConflictMarkers = plugBindings.gitActions.hasConflictMarkers;
const markResolvedGit = plugBindings.gitActions.markResolved;

const joinPath = plugBindings.paths.joinPath;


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
        const lines = text.replace(/^\uFEFF/, "").split(/(?<=\n)|(?<=\r)(?!\n)/);
        const ours = lines.slice(confirm.block.oursStart, confirm.block.oursEnd);
        const theirs = lines.slice(confirm.block.theirsStart, confirm.block.theirsEnd);
        const chosen = confirm.side === "ours" ? ours : confirm.side === "theirs" ? theirs : [...ours, ...theirs];
        const next = [...lines.slice(0, confirm.block.start), ...chosen, ...lines.slice(confirm.block.end + 1)].join("");
        const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
        await writeWorkingFile(path, bom + next, text, context.on);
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
    const reviewed = this.diff.conflictText;
    const stillCurrent = () => this.diff.request === request && this.isCurrent(context) && this.busy === operation && this.state.mode === "Working Tree";
    this.problem = null;
    cx.spawn(async task => {
      try {
        const draft = this.editor.draft(context, path);
        if (draft) throw new Error("Save or resolve the open draft before marking this file resolved.");
        if (!await pathIsContained(path, context.root, context.on)) {
          throw new Error("Refusing to access a path outside the repository");
        }
        const content = await readTextFile(path, { on: context.on });
        if (content?.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") !== reviewed)
          throw Error("The file changed. Refresh and review the result before staging.");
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
