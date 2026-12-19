import { selectedPatch } from './review-data.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const readTextFile = plugBindings.actions.readTextFile;

  const applySelection = plugBindings.gitActions.applySelection;
  const changeStage = plugBindings.gitActions.changeStage;
  const changeStageMany = plugBindings.gitActions.changeStageMany;
  const commitStaged = plugBindings.gitActions.commitStaged;
  const { discardChange, discardStamp } = plugBindings.gitActions;
  const { filePaths } = plugBindings.git;

  const joinPath = plugBindings.paths.joinPath;

  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const message = plugBindings.widgets.message;

  // Stage, commit and discard operations and their inline confirmations. Mixed
  // into SourceControl.
  const stageMethods = {
    partialStage(range, hunk, cx) {
      if (this.busy || this.state.mode !== 'Working Tree') return;
      const { request, result } = this.diff;
      const { context, group, file } = request;
      const operation = (this.busy = {});
      const current = () =>
        this.isCurrent(context) &&
        this.busy === operation &&
        this.diff.request === request &&
        this.diff.result === result;
      this.problem = null;
      cx.spawn(async (task) => {
        try {
          if (group === 'changes' && this.editor.draft(context, joinPath(context.root, file.path)))
            throw Error('Save the draft before staging selected lines.');
          if (!range) throw Error('Choose a change in the diff first.');
          const patch = selectedPatch(result, file, group, range, hunk);
          await applySelection(context.repo, group, file, result.raw, patch, current);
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

    stage(group, file, cx) {
      if (this.busy || this.state.mode !== 'Working Tree') return;
      const context = this.context,
        snapshot = context.snapshot;
      if (!snapshot || !this.isCurrent(context)) return;
      const path = joinPath(context.root, file.path);
      const draft = group === 'changes' ? this.editor.draft(context, path) : null;
      const operation = (this.busy = {});
      const stillCurrent = () =>
        this.isCurrent(context) && this.busy === operation && this.state.mode === 'Working Tree';
      this.problem = null;
      this.problemFile = null;
      cx.spawn(async (task) => {
        try {
          const saved = draft ? await this.editor.saveDocument(draft, task, context.root) : null;
          if (draft && saved === null) {
            throw new Error(
              draft.conflict
                ? 'Draft could not be saved. Open Edit to review the disk conflict.'
                : draft.error || 'Finish saving the draft before staging.',
            );
          }
          await changeStage(
            context.repo,
            group,
            file,
            snapshot,
            async () => {
              if (!stillCurrent()) return false;
              if (
                draft &&
                (this.editor.dirty(draft) || (await readTextFile(path, { on: context.on })) !== saved)
              ) {
                throw new Error('The file changed again after saving. Review the edits before staging.');
              }
              return stillCurrent();
            },
            !!draft,
          );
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
      if (command === 'stage-all') this.bulkStage('changes', this.files('changes'), cx);
      else if (command === 'unstage-all') this.bulkStage('staged', this.files('staged'), cx);
      else if (command === 'commit') this.commit(cx);
    },

    bulkStage(group, files, cx) {
      if (this.busy || this.state.mode !== 'Working Tree' || !files.length) return;
      const context = this.context,
        snapshot = context.snapshot,
        operation = (this.busy = {});
      const stillCurrent = () =>
        this.isCurrent(context) && this.busy === operation && this.state.mode === 'Working Tree';
      this.problem = null;
      this.problemFile = null;
      this.discardConfirm = null;
      cx.spawn(async (task) => {
        try {
          if (group === 'changes') {
            for (const file of files) {
              const path = joinPath(context.root, file.path);
              const draft = this.editor.draft(context, path);
              if (!draft) continue;
              const saved = await this.editor.saveDocument(draft, task, context.root);
              if (saved === null)
                throw new Error(
                  draft.conflict
                    ? `Draft could not be saved. Open Edit to review the disk conflict: ${file.path}`
                    : draft.error || `Finish saving the draft before staging: ${file.path}`,
                );
              if (!stillCurrent() || (await readTextFile(path, { on: context.on })) !== saved) {
                throw new Error(
                  `The file changed again after saving. Review the edits before staging: ${file.path}`,
                );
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
      if (this.busy || this.state.mode !== 'Working Tree') return;
      if (!message) {
        this.commitInput.focus();
        return;
      }
      const context = this.context,
        snapshot = context.snapshot;
      if (!snapshot) return;
      if (!amend && !snapshot.staged.length) {
        this.problem = 'Nothing staged to commit.';
        cx.notify();
        return;
      }
      const operation = (this.busy = {});
      // The baseline belongs to the snapshot the list is showing, not a fresh read.
      const baseline = snapshot.fingerprint ?? null,
        head = snapshot.head ?? null;
      const stillCurrent = () =>
        this.isCurrent(context) && this.busy === operation && this.state.mode === 'Working Tree';
      this.problem = null;
      cx.spawn(async (task) => {
        try {
          const committed = await commitStaged(
            context.repo,
            message,
            baseline,
            snapshot,
            stillCurrent,
            amend,
            head,
          );
          if (!committed) return;
          // The input belongs to the view that started the commit, even if the
          // person switched away while a hook ran. Clear it there on success.
          if (this.commitInput.value().trim() === message) this.commitInput.set_value('');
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
      if (this.busy || this.state.mode !== 'Working Tree' || !file) return;
      const context = this.context;
      const request = (this.discardConfirm = { file, context, snapshot: context.snapshot });
      this.problem = null;
      cx.spawn(async task => {
        try {
          const stamps = await discardStamp(context.repo, filePaths(file));
          if (this.discardConfirm !== request) return;
          request.stamps = stamps;
        } catch (error) {
          if (this.discardConfirm !== request) return;
          this.discardConfirm = null;
          this.problem = String(error);
        }
        task.notify();
      });
      cx.notify();
    },

    discardConfirmation(palette) {
      const request = this.discardConfirm;
      if (!request) return null;
      const { file } = request;
      return UI.h(
        'div',
        {
          style: {
            display: 'flex',
            paddingInline: 8,
            paddingBlock: 6,
            gap: 6,
            alignItems: 'center',
            flex: 'none',
            borderBottom: '1px solid',
            borderColor: palette.border,
            background: palette.raised,
          },
        },
        UI.h(
          'div',
          { style: { flex: '1 1 0%', minWidth: 0, fontSize: 11, color: palette.danger } },
          `Discard unstaged changes to ${cleanLabel(file.path)}? Staged changes are preserved.`,
        ),
        request.stamps && !this.busy ? button(
          'source-discard-confirm',
          'Discard',
          palette,
          (_e, cx) => this.discard(cx),
          false,
          'Confirm discard',
        ) : message('Checking file...', palette),
        button('source-discard-cancel', 'Cancel', palette, (_e, cx) => {
          this.discardConfirm = null;
          cx.notify();
        }),
      );
    },

    problemMessage(palette) {
      const text = this.problem || this.operation?.label;
      return text ? message(text, palette) : null;
    },

    discard(cx) {
      const request = this.discardConfirm;
      if (!request?.stamps || this.busy) return;
      const { file, context } = request;
      const operation = (this.busy = {});
      const stillCurrent = () =>
        this.discardConfirm === request && this.isCurrent(context) &&
        this.busy === operation && this.state.mode === 'Working Tree';
      const canWrite = () => {
        if (!stillCurrent()) return false;
        if (filePaths(file).some(path => this.editor.draft(context, joinPath(context.root, path))))
          throw Error('Save or resolve the open draft before discarding this file.');
        return true;
      };
      this.problem = null;
      cx.spawn(async (task) => {
        try {
          if (!canWrite() || !(await discardChange(context.repo, request, canWrite)) || !stillCurrent()) return;
          if (this.state.selection?.file.path === file.path && this.state.selection.group === 'changes')
            this.clearFile(task);
        } catch (error) {
          if (stillCurrent()) this.problem = String(error);
        } finally {
          if (this.discardConfirm === request) this.discardConfirm = null;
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
