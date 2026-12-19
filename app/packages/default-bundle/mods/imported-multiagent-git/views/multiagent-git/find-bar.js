export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;
const InputState = plugBindings.base.InputState;

const findMatches = plugBindings.module28.findMatches;

const button = plugBindings.module3.button;
const field = plugBindings.module3.field;


class FindBar {
  visible = false;
  matches = [];
  index = 0;

  constructor(id, { content, reveal, clear, restore, placeholder = "Find in file" }) {
    this.id = id;
    this.placeholder = placeholder;
    this.content = content;
    this.reveal = reveal;
    this.clear = clear;
    this.restore = restore;
  }

  isFocused() {
    return this.focused === true;
  }

  get active() {
    return this.visible ? this.matches[this.index] ?? null : null;
  }

  open(cx) {
    const scope = this.content();
    if (!scope) return false;
    if (!this.input) {
      this.input = InputState.new({ placeholder: this.placeholder });
      this.input.on("change", (_e, task) => {
        this.refresh(task);
        task.notify();
      });
      this.input.on("submit", (event, task) => {
        if (this.visible) this.move(event.shift ? -1 : 1, task);
      });
      this.input.on("focus", () => { this.focused = true; });
      this.input.on("blur", () => { this.focused = false; });
    }
    this.visible = true;
    this.sync(scope);
    this.input.focus();
    // Reopening keeps the query but must not move the page: the first match is
    // highlighted where it is, and Enter/Shift+Enter reveal it on purpose.
    this.input.set_selected_range({ start: 0, end: this.input.value().length });
    cx.notify();
    return true;
  }

  // A query belongs to the document it was typed in. Switching documents
  // starts from an empty bar, so opening Find never reveals or highlights a
  // match carried over from another file.
  reset() {
    if (this.input) this.input.set_value("");
    this.query = "";
    this.matches = [];
    this.index = 0;
    this.token = null;
    this.limited = false;
  }

  close(cx, restore = true) {
    if (!this.visible) return false;
    this.clear?.(cx);
    this.visible = false;
    this.token = null;
    this.matches = [];
    this.input.blur();
    if (restore) this.restore?.(cx);
    cx.notify();
    return true;
  }

  refresh(cx) {
    if (!this.visible || !this.sync()) return;
    if (this.active) this.reveal(this.active, cx);
    else this.clear?.(cx);
  }

  sync(scope = this.content()) {
    const query = this.input.value();
    const token = scope?.token ?? null;
    if (this.token === token && this.query === query) return false;
    this.token = token;
    this.query = query;
    this.index = 0;
    const result = findMatches(query && scope ? scope.entries() : [], query);
    this.matches = result.matches;
    this.limited = result.limited;
    return true;
  }

  move(direction, cx) {
    this.sync();
    const length = this.matches.length;
    if (!length) return;
    this.index = (this.index + direction + length) % length;
    this.reveal(this.active, cx);
    cx.notify();
  }

  render(palette) {
    if (!this.visible) return null;
    this.sync();
    const count = this.matches.length;
    const status = !this.query ? "" : count ? `${this.index + 1} / ${count}${this.limited ? "+" : ""}` : "No matches";
    return h_flex().id(`${this.id}-bar`).px(7).py(4).gap(4).items_center().flex_wrap().flex_none()
      .border_b(1).border_color(palette.border).bg(palette.raised)
      .child(field(`${this.id}-input`, this.input, palette).min_w(100))
      .when(!!status, row => row.child(div().px(4).flex_none().text_size(11).text_color(palette.muted).child(status)))
      .when(count > 0, row => row
        .child(button(`${this.id}-prev`, "↑", palette, (_e, cx) => this.move(-1, cx), false, "Previous match (Shift+Enter)"))
        .child(button(`${this.id}-next`, "↓", palette, (_e, cx) => this.move(1, cx), false, "Next match (Enter)")))
      .child(button(`${this.id}-close`, "Esc", palette, (_e, cx) => this.close(cx), false, "Close find (Escape)"));
  }
}

return { FindBar: FindBar };
}
