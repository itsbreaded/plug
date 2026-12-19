export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;

const readTextFile = plugBindings.actions.readTextFile;

const changeStage = plugBindings.module41.changeStage;
const changeStageMany = plugBindings.module41.changeStageMany;
const commitStaged = plugBindings.module41.commitStaged;
const discardChange = plugBindings.module41.discardChange;

const joinPath = plugBindings.module1.joinPath;

const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const message = plugBindings.module3.message;


// Stage, commit and discard operations and their inline confirmations. Mixed
// into SourceControl.
const stageMethods = {
  stage(group, file, cx) {
    if (this.busy || this.state.mode !== "Working Tree") return;
    const context = this.context, snapshot = context.snapshot;
    if (!snapshot || !this.isCurrent(context)) return;
    const path = joinPath(context.root, file.path);
    const draft = group === "changes" ? this.editor.draft(context, path) : null;
    const operation = this.busy = {};
    const stillCurrent = () => this.isCurrent(context) && this.busy === operation && this.state.mode === "Working Tree";
    this.problem = null;
    this.problemFile = null;
    cx.spawn(async task => {
      try {
        const saved = draft ? await this.editor.saveDocument(draft, task, context.root) : null;
        if (draft && saved === null) {
          throw new Error(draft.conflict ? "Draft could not be saved. Open Edit to review the disk conflict." : draft.error || "Finish saving the draft before staging.");
        }
        await changeStage(context.repo, group, file, snapshot, async () => {
          if (!stillCurrent()) return false;
          if (draft && (this.editor.dirty(draft) || await readTextFile(path, { on: context.on }) !== saved)) {
            throw new Error("The file changed again after saving. Review the edits before staging.");
          }
          return stillCurrent();
        }, !!draft);
      } catch (error) {
        if (this.context === context) {
          this.problem = String(error);
          this.problemFile = path;
        }
      } finally {
        if (this.busy === operation) this.busy = null;
        if (this.context === context) this.refresh(task);
        if (this.isVisible()) task.notify();
      }
    });
    cx.notify();
  },

  command(command, cx) {
    if (command === "stage-all") this.bulkStage("changes", this.files("changes"), cx);
    else if (command === "unstage-all") this.bulkStage("staged", this.files("staged"), cx);
    else if (command === "commit") this.commit(cx);
  },

  bulkStage(group, files, cx) {
    if (this.busy || this.state.mode !== "Working Tree" || !files.length) return;
    const context = this.context, snapshot = context.snapshot, operation = this.busy = {};
    const stillCurrent = () => this.isCurrent(context) && this.busy === operation && this.state.mode === "Working Tree";
    this.problem = null;
    this.problemFile = null;
    this.discardConfirm = null;
    cx.spawn(async task => {
      try {
        if (group === "changes") {
          for (const file of files) {
            const path = joinPath(context.root, file.path);
            const draft = this.editor.draft(context, path);
            if (!draft) continue;
            const saved = await this.editor.saveDocument(draft, task, context.root);
            if (saved === null) throw new Error(draft.conflict
              ? `Draft could not be saved. Open Edit to review the disk conflict: ${file.path}`
              : draft.error || `Finish saving the draft before staging: ${file.path}`);
            if (!stillCurrent() || await readTextFile(path, { on: context.on }) !== saved) {
              throw new Error(`The file changed again after saving. Review the edits before staging: ${file.path}`);
            }
          }
        }
        await changeStageMany(context.repo, group, files, snapshot, stillCurrent);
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

  commit(cx, amend = false) {
    const message = this.commitInput.value().trim();
    if (this.busy || this.state.mode !== "Working Tree") return;
    if (!message) {
      this.commitInput.focus();
      return;
    }
    const context = this.context, snapshot = context.snapshot;
    if (!snapshot) return;
    if (!amend && !snapshot.staged.length) {
      this.problem = "Nothing staged to commit.";
      cx.notify();
      return;
    }
    const operation = this.busy = {};
    // The baseline belongs to the snapshot the list is showing, not a fresh read.
    const baseline = snapshot.fingerprint ?? null, head = snapshot.head ?? null;
    const stillCurrent = () => this.isCurrent(context) && this.busy === operation && this.state.mode === "Working Tree";
    this.problem = null;
    cx.spawn(async task => {
      try {
        const committed = await commitStaged(context.repo, message, baseline, snapshot, stillCurrent, amend, head);
        if (!committed) return;
        // The input belongs to the view that started the commit, even if the
        // person switched away while a hook ran. Clear it there on success.
        if (this.commitInput.value().trim() === message) this.commitInput.set_value("");
        if (!stillCurrent()) return;
      } catch (error) {
        // Keep the message: the refreshed list and the problem explain the retry.
        if (this.context === context) this.problem = String(error);
      } finally {
        if (this.busy === operation) this.busy = null;
        if (this.context === context) this.refresh(task);
        if (this.isVisible()) task.notify();
      }
    });
    cx.notify();
  },

  askDiscard(file, cx) {
    if (this.busy || this.state.mode !== "Working Tree" || !file) return;
    this.discardConfirm = file;
    cx.notify();
  },

  discardConfirmation(palette) {
    const file = this.discardConfirm;
    if (!file) return null;
    return h_flex().px(8).py(6).gap(6).items_center().flex_none()
      .border_b(1).border_color(palette.border).bg(palette.raised)
      .child(div().flex_1().min_w(0).text_size(11).text_color(palette.ansi1)
        .child(`Discard unstaged changes to ${cleanLabel(file.path)}? Staged changes are preserved.`))
      .child(button("source-discard-confirm", "Discard", palette, (_e, cx) => this.discard(cx), false, "Confirm discard"))
      .child(button("source-discard-cancel", "Cancel", palette, (_e, cx) => { this.discardConfirm = null; cx.notify(); }));
  },

  problemMessage(palette) {
    const text = this.problem || this.operation?.label;
    return text ? message(text, palette) : null;
  },

  discard(cx) {
    const file = this.discardConfirm;
    if (!file || this.busy) return;
    const context = this.context, snapshot = context.snapshot, operation = this.busy = {};
    const stillCurrent = () => this.isCurrent(context) && this.busy === operation && this.state.mode === "Working Tree";
    this.problem = null;
    cx.spawn(async task => {
      try {
        const draft = this.editor.draft(context, joinPath(context.root, file.path));
        if (draft) throw new Error("Save or resolve the open draft before discarding this file.");
        if (!await discardChange(context.repo, file, snapshot, stillCurrent) || !stillCurrent()) return;
        if (this.discardConfirm === file) this.discardConfirm = null;
        if (this.state.selection?.file.path === file.path && this.state.selection.group === "changes") this.clearFile(task);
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

  clearStageProblem(path) {
    if (this.problemFile !== path) return;
    this.problem = null;
    this.problemFile = null;
  },
};

return { stageMethods: stageMethods };
}
