export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;
const Scrollbar = plugBindings.base.Scrollbar;
const v_flex = plugBindings.base.v_flex;

const openOverlay = plugBindings.actions.openOverlay;
const setShared = plugBindings.actions.setShared;
const shared = plugBindings.actions.shared;

const button = plugBindings.module3.button;
const cleanLabel = plugBindings.module3.cleanLabel;
const tip = plugBindings.module3.tip;


// Review notes for the current repository. Mixed into SourceControl.
const notesMethods = {
  repoKey() {
    return JSON.stringify([this.context?.on ?? null, this.context?.root ?? null]);
  },

  allNotes() {
    const value = shared("multiagent-git.notes");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  },

  notesForRepo() {
    return this.allNotes()[this.repoKey()] ?? [];
  },

  addNote(note) {
    const key = this.repoKey(), all = this.allNotes();
    const notes = all[key] ?? [];
    if (notes.length >= 200) {
      this.problem = "Note limit reached (200 per repository). Clear some notes first.";
      return;
    }
    const entry = { ...note, text: cleanLabel(note.text).slice(0, 4000),
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, created: Date.now() };
    setShared("multiagent-git.notes", { ...all, [key]: [...notes, entry] });
  },

  clearNotes() {
    const key = this.repoKey(), all = this.allNotes();
    if (!all[key]?.length) return;
    setShared("multiagent-git.notes", { ...all, [key]: [] });
  },

  openNotesSend(cx) {
    const notes = this.notesForRepo();
    if (!notes.length) return;
    openOverlay({ mod: "multiagent-git-notes", kind: "dialog", width: 380, height: 460,
      props: { repoKey: this.repoKey(), root: this.context.root, notes } });
  },

  notesBar(palette) {
    const notes = this.notesForRepo();
    return v_flex().flex_none().max_h(130).border_t(1).border_color(palette.border)
      .child(h_flex().px(8).py(4).gap(6).items_center().flex_none()
        .child(div().text_size(11).text_color(palette.muted).child(`${notes.length} note${notes.length === 1 ? "" : "s"}`))
        .child(div().flex_1())
        .child(button("notes-send", "Send…", palette, (_e, cx) => this.openNotesSend(cx), false, "Send notes to an agent"))
        .child(button("notes-clear", "Clear", palette, (_e, cx) => { this.clearNotes(); cx.notify(); }, false, "Clear notes for this repository")))
      .child(div().relative()
        .child(v_flex().flex_none().max_h(96).px(8).pb(6).gap(3).overflow_y_scroll()
        .children(notes.map(note => {
          const at = cleanLabel(`${note.file}:${note.startLine}${note.endLine !== note.startLine ? `-${note.endLine}` : ""}`
            + `${note.side ? ` (${note.side})` : ""}${note.group ? ` · ${note.group}${note.commit ? ` ${note.commit.slice(0, 7)}` : ""}` : ""}`);
          return h_flex().gap(6).items_start()
            .child(tip(div().flex_none().max_w(170).truncate().text_size(10.5).text_color(palette.accent), at).child(at))
            .child(div().flex_1().min_w(0).text_size(11).child(cleanLabel(note.text)));
        })))
        .child(Scrollbar.vertical("source-notes").mode("always").absolute().inset_0()));
  },
};

return { notesMethods: notesMethods };
}
