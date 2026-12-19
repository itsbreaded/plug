export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;
const InputState = plugBindings.base.InputState;
const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;
const v_flex = plugBindings.base.v_flex;

const isWorkingTree = plugBindings.module6.isWorkingTree;
const WORKING_TREE = plugBindings.module6.WORKING_TREE;

const activate = plugBindings.module3.activate;
const button = plugBindings.module3.button;
const field = plugBindings.module3.field;
const moveIndex = plugBindings.module3.moveIndex;
const tip = plugBindings.module3.tip;


const WORKING_OPTION = { name: WORKING_TREE, value: WORKING_TREE };
const HEAD_OPTION = { name: "HEAD", value: "HEAD" };

class ComparePicker {
  base = InputState.new({ placeholder: "Base ref or Working Tree" });
  target = InputState.new({ placeholder: "Target ref or Working Tree" });
  scroll = ScrollHandle.new();
  endpoint = null;
  query = "";
  selected = -1;
  refs = [];

  constructor(cx, compare) {
    this.focus = cx.focus_handle();
    this.compare = compare;
    for (const name of ["base", "target"]) {
      this[name].on("focus", (_event, task) => this.open(name, task));
      this[name].on("change", (_event, task) => {
        if (this.endpoint !== name) return;
        this.query = this[name].value().trim().toLowerCase();
        this.selected = -1;
        this.scroll.scroll_to_item(0);
        task.notify();
      });
      this[name].on("submit", (_event, task) => this.submit(task));
    }
  }

  open(name, cx) {
    if (this.endpoint === name) return;
    this.endpoint = name;
    this.query = "";
    this.selected = -1;
    this[name].set_selected_range({ start: 0, end: this[name].value().length });
    this.scroll.scroll_to_item(0);
    cx.notify();
  }

  close() {
    this.endpoint = null;
    this.selected = -1;
  }

  matches() {
    return [WORKING_OPTION, ...[HEAD_OPTION, ...this.refs].filter(ref => ref.name.toLowerCase().includes(this.query))];
  }

  choose(ref, cx) {
    const input = this[this.endpoint];
    if (!input) return;
    this.close();
    input.set_value(ref.value);
    cx.notify();
  }

  submit(cx) {
    const pick = this.endpoint && this.matches()[this.selected];
    if (pick) this.choose(pick, cx);
    else this.compare(cx);
  }

  key(event, cx) {
    if (!this.endpoint) return;
    if (event.key === "escape") this.close();
    else if (["up", "down"].includes(event.key)) {
      this.selected = moveIndex(this.selected, event.key, this.matches().length);
      this.scroll.scroll_to_item(this.selected);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  render(palette, state) {
    const base = this.base.value().trim(), target = this.target.value().trim() || WORKING_TREE;
    const workingComparison = isWorkingTree(base) || isWorkingTree(target);
    const matches = this.endpoint ? this.matches() : [];
    return v_flex().id("compare-controls").track_focus(this.focus).on_key_down((event, cx) => this.key(event, cx))
      .px(6).py(4).gap(4).min_w(0).flex_none()
      .children([["base", "Base"], ["target", "Target"]].map(([name, label]) =>
        h_flex().gap(4).items_center().child(div().w(42).text_color(palette.dim).child(label)).child(field(`compare-${name}`, this[name], palette))
          .child(button(`compare-choose-${name}`, "⌄", palette, (_event, cx) => { this[name].focus(); this.open(name, cx); }, false, `Choose ${label.toLowerCase()}`))))
      .when(matches.length > 0, node => node.child(div().relative()
        .child(v_flex().id("compare-ref-options").max_h(161).overflow_y_scroll().track_scroll(this.scroll)
          .border_1().border_color(palette.border).children(matches.map((ref, index) => activate(
            tip(div().id(`ref-${ref.value}`).px(7).h(23).flex_none().truncate().cursor_pointer(), ref.value)
              .when(index === this.selected, row => row.bg(palette.selected)).hover(style => style.bg(palette.hover)).child(ref.name),
            ref.name, (_event, cx) => this.choose(ref, cx)))))
        .child(Scrollbar.vertical("compare-ref-options").mode("always").absolute().inset_0())))
      .when(!workingComparison, node => node.child(h_flex().w_full().min_w(0).gap(3).items_center()
        .child(button("compare-mode", state.ancestor ? "Since Common Ancestor" : "Direct", palette, (_event, cx) => {
          state.ancestor = !state.ancestor;
          this.compare(cx);
        }, state.ancestor))))
      .child(h_flex().w_full().min_w(0).gap(3).items_center()
        .child(button("compare-swap", "Swap", palette, (_event, cx) => {
          if (!base) return;
          this.close();
          this.target.set_value(base);
          this.base.set_value(target);
          this.compare(cx);
        }))
        .child(button("compare-run", "Compare", palette, (_event, cx) => this.compare(cx), true)));
  }
}

return { ComparePicker: ComparePicker };
}
