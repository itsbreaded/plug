export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const openOverlay = plugBindings.actions.openOverlay;
  const setShared = plugBindings.actions.setShared;
  const shared = plugBindings.actions.shared;

  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const tip = plugBindings.widgets.tip;

  // Review notes for the current repository. Mixed into SourceControl.
  const notesMethods = {
    repoKey() {
      return JSON.stringify([this.context?.on ?? null, this.context?.root ?? null]);
    },

    allNotes() {
      const value = shared('files-git.notes');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    },

    notesForRepo() {
      return this.allNotes()[this.repoKey()] ?? [];
    },

    addNote(note) {
      const key = this.repoKey(),
        all = this.allNotes();
      const notes = all[key] ?? [];
      if (notes.length >= 200) {
        this.problem = 'Note limit reached (200 per repository). Clear some notes first.';
        return;
      }
      const entry = {
        ...note,
        text: cleanLabel(note.text).slice(0, 4000),
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        created: Date.now(),
      };
      setShared('files-git.notes', { ...all, [key]: [...notes, entry] });
    },

    clearNotes() {
      const key = this.repoKey(),
        all = this.allNotes();
      if (!all[key]?.length) return;
      setShared('files-git.notes', { ...all, [key]: [] });
    },

    openNotesSend(cx) {
      const notes = this.notesForRepo();
      if (!notes.length) return;
      openOverlay({
        mod: 'files-git-notes',
        kind: 'dialog',
        width: 380,
        height: 460,
        props: { repoKey: this.repoKey(), root: this.context.root, notes },
      });
    },

    notesBar(palette) {
      const notes = this.notesForRepo();
      return UI.h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            flex: 'none',
            maxHeight: 130,
            borderTop: '1px solid',
            borderColor: palette.border,
          },
        },
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              paddingInline: 8,
              paddingBlock: 4,
              gap: 6,
              alignItems: 'center',
              flex: 'none',
            },
          },
          UI.h(
            'div',
            { style: { fontSize: 11, color: palette.muted } },
            `${notes.length} note${notes.length === 1 ? '' : 's'}`,
          ),
          UI.h('div', { style: { flex: '1 1 0%' } }),
          button(
            'notes-send',
            'Share\u2026',
            palette,
            (_e, cx) => this.openNotesSend(cx),
            false,
            'Copy or insert review notes',
          ),
          button(
            'notes-clear',
            'Clear',
            palette,
            (_e, cx) => {
              this.clearNotes();
              cx.notify();
            },
            false,
            'Clear notes for this repository',
          ),
        ),
        UI.h(
          'div',
          { style: { position: 'relative' } },
          UI.h(
            'div',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                flex: 'none',
                maxHeight: 96,
                paddingInline: 8,
                paddingBottom: 6,
                gap: 3,
                overflowY: 'auto',
              },
            },
            notes.map((note) => {
              const at = cleanLabel(
                `${note.file}:${note.startLine}${note.endLine !== note.startLine ? `-${note.endLine}` : ''}` +
                  `${note.side ? ` (${note.side})` : ''}${note.group ? ` · ${note.group}${note.commit ? ` ${note.commit.slice(0, 7)}` : ''}` : ''}`,
              );
              return UI.h(
                'div',
                { style: { display: 'flex', gap: 6, alignItems: 'flex-start' } },
                UI.decorate(
                  tip(
                    UI.h('div', {
                      style: {
                        flex: 'none',
                        maxWidth: 170,
                        whiteSpace: 'nowrap',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                        fontSize: 10.5,
                        color: palette.accent,
                      },
                    }),
                    at,
                  ),
                  {},
                  at,
                ),
                UI.h('div', { style: { flex: '1 1 0%', minWidth: 0, fontSize: 11 } }, cleanLabel(note.text)),
              );
            }),
          ),
        ),
      );
    },
  };

  return { notesMethods: notesMethods };
}
