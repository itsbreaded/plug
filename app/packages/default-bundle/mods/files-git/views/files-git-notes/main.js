export default function create(plugBindings) {
const View = plugBindings.kit.View;
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;
const v_flex = plugBindings.base.v_flex;

const agents = plugBindings.actions.agents;
const closeOverlay = plugBindings.actions.closeOverlay;
const hc = plugBindings.actions.hc;
const notify = plugBindings.actions.notify;
const props = () => plugBindings.props;
const theme = plugBindings.actions.theme;


function button(id, label, palette, onClick, primary = false) {
  return div().id(id).flex_none().h(28).px(10).flex().items_center().justify_center().rounded(6)
    .bg(primary ? palette.solid : palette.raised).text_color(primary ? palette.solid_foreground : palette.foreground)
    .cursor_pointer().hover(style => style.bg(primary ? palette.solid : palette.hover))
    .on_click((_event, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(label);
}

// Repository labels are untrusted and can contain terminal control sequences.
function clean(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\r/g, "");
}

function noteText(p) {
  return (p.notes ?? []).map(note => {
    const at = clean(`${note.file}:${note.startLine}${note.endLine !== note.startLine ? `-${note.endLine}` : ""}`
      + `${note.side ? ` (${note.side})` : ""}${note.group ? ` [${note.group}${note.commit ? ` ${note.commit.slice(0, 7)}` : ""}]` : ""}`);
    return `${at}\n${clean(note.text)}`;
  }).join("\n\n");
}

class NotesSend extends View {
  send(agent, cx) {
    const p = props() ?? {}, notes = p.notes ?? [];
    if (!notes.length) return;
    const message = `Review notes for ${clean(p.root ?? "the repository")}:\n\n${noteText(p)}`.slice(0, 200000);
    cx.spawn(async task => {
      try {
        const result = await hc(["send", agent.address, message]);
        try {
          if (JSON.parse(result.stdout)?.started === false) await hc(["keys", agent.address, "enter"]);
        } catch {}
        notify({ title: "Review notes sent",
          body: `${notes.length} note${notes.length === 1 ? "" : "s"} to ${agent.program?.name ?? agent.app ?? agent.address}`,
          level: "success" });
        if (p.overlay) closeOverlay(p.overlay);
      } catch (error) {
        notify({ title: "Could not send notes", body: String(error), level: "error" });
      }
      task.notify();
    });
  }

  render() {
    const palette = theme(), p = props() ?? {}, notes = p.notes ?? [], list = agents();
    const cancel = () => { if (p.overlay) closeOverlay(p.overlay); };
    return v_flex().id("notes-send").size_full().min_h(0).bg(palette.background).text_color(palette.foreground)
      .child(v_flex().px(12).py(10).gap(3).flex_none().border_b(1).border_color(palette.border)
        .child(div().text_size(13).font_semibold().child("Send review notes"))
        .child(div().text_size(11).text_color(palette.muted).truncate()
          .child(`${notes.length} note${notes.length === 1 ? "" : "s"} · ${p.root ?? ""}`)))
      .when(!list.length, node => node.child(div().px(12).py(10).text_color(palette.muted).child("No agents are running.")))
      .when(!notes.length, node => node.child(div().px(12).py(10).text_color(palette.muted).child("No notes to send.")))
      .child(v_flex().flex_1().min_h(0).p(8).gap(3).overflow_y_scrollbar()
        .children(list.map(agent => h_flex().id(`note-agent-${agent.address}`).px(8).py(7).gap(8).items_center().rounded(6)
          .hover(style => style.bg(palette.hover)).cursor_pointer()
          .on_click((_event, cx) => this.send(agent, cx))
          .child(div().flex_1().min_w(0)
            .child(div().truncate().child(agent.program?.name ?? agent.app ?? "Agent"))
            .child(div().text_size(10.5).text_color(palette.muted).truncate()
              .child(`${agent.space_name} · ${agent.tab_name}`)))
          .child(div().flex_none().text_size(10.5).text_color(palette.muted).child(agent.status)))))
      .child(h_flex().flex_none().px(8).py(8).gap(6).justify_end()
        .child(button("notes-cancel", "Cancel", palette, cancel)));
  }
}

return { default: NotesSend };
}
