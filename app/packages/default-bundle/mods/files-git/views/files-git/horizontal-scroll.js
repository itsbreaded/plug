export default function create(plugBindings) {
const div = plugBindings.kit.div;

const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;
const v_flex = plugBindings.base.v_flex;


const STEP = 48;

function labelWidth(text) {
  let width = 0;
  for (const character of text) {
    if (character.codePointAt(0) >= 0x2e80) width += 12;
    else if (".,:;!|ijlItf' \"".includes(character)) width += 4;
    else if ("mMwW@%".includes(character)) width += 10.5;
    else width += 7.5;
  }
  return width;
}

class HorizontalScroll {
  handle = ScrollHandle.new();
  step = STEP;

  scrollTo(index) {
    this.handle.scroll_to_item(index + 1);
  }

  render(id, width, content) {
    // GPUI reveals a child by index. These zero-height anchors give it positions across the content.
    const anchors = Array.from({ length: Math.ceil(width / STEP) }, (_, index) =>
      div().absolute().left(index * STEP).top(0).w(Math.min(STEP, width - index * STEP)).h(0));
    // GPUI redirects vertical wheel input on an x-only area. The fixed-height
    // content leaves vertical scrolling to the child and keeps wheel axes distinct.
    // The bar floats over the content's last 10px, as in VS Code.
    return v_flex().size_full().min_w(0).relative()
      .child(div().id(id).size_full().min_w(0).relative().overflow_scroll().track_scroll(this.handle)
        .child(v_flex().w_full().min_w(width).h_full()
          .child(div().flex_1().min_h(0).child(content)))
        .children(anchors))
      .child(div().absolute().left(0).right(0).bottom(0).h(10)
        .child(Scrollbar.horizontal(id).mode("always").scroll_size(width, 0)));
  }
}

return { labelWidth: labelWidth, HorizontalScroll: HorizontalScroll };
}
