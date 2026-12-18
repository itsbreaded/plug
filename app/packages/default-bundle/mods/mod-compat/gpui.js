import { renderMarkdown } from './markdown.js';

const styles = {
  absolute: { position: 'absolute' },
  relative: { position: 'relative' },
  inset_0: { inset: 0 },
  flex: { display: 'flex' },
  flex_col: { flexDirection: 'column' },
  flex_1: { flex: '1 1 0%' },
  flex_none: { flex: 'none' },
  flex_wrap: { flexWrap: 'wrap' },
  items_center: { alignItems: 'center' },
  items_start: { alignItems: 'flex-start' },
  items_stretch: { alignItems: 'stretch' },
  justify_center: { justifyContent: 'center' },
  justify_end: { justifyContent: 'flex-end' },
  justify_start: { justifyContent: 'flex-start' },
  overflow_hidden: { overflow: 'hidden' },
  overflow_scroll: { overflow: 'auto' },
  overflow_y_scroll: { overflowY: 'auto' },
  whitespace_nowrap: { whiteSpace: 'nowrap' },
  text_right: { textAlign: 'right' },
  truncate: { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' },
  rounded_full: { borderRadius: 999 },
  font_medium: { fontWeight: 500 },
  font_semibold: { fontWeight: 600 },
  cursor_pointer: { cursor: 'pointer' },
  cursor_move: { cursor: 'move' },
  cursor_text: { cursor: 'text' },
  w_full: { width: '100%' },
  h_full: { height: '100%' },
  size_full: { width: '100%', height: '100%' },
  border_1: { border: '1px solid' },
  border_t: { borderTop: '1px solid' },
  border_t_1: { borderTop: '1px solid' },
  border_b: { borderBottom: '1px solid' },
  border_l: { borderLeft: '1px solid' },
};
const values = {
  w: 'width',
  h: 'height',
  min_w: 'minWidth',
  min_h: 'minHeight',
  max_w: 'maxWidth',
  max_h: 'maxHeight',
  px: 'paddingInline',
  py: 'paddingBlock',
  p: 'padding',
  pl: 'paddingLeft',
  pr: 'paddingRight',
  pt: 'paddingTop',
  pb: 'paddingBottom',
  mx: 'marginInline',
  mb: 'marginBottom',
  text_size: 'fontSize',
  text_color: 'color',
  bg: 'background',
  rounded: 'borderRadius',
  border_color: 'borderColor',
  font_family: 'fontFamily',
  flex_shrink: 'flexShrink',
  opacity: 'opacity',
  gap: 'gap',
  left: 'left',
  right: 'right',
  top: 'top',
  bottom: 'bottom',
};

function handle() {
  return {
    focus() {
      this.element?.focus();
    },
    is_focused() {
      return !!this.element?.contains(document.activeElement);
    },
    offset() {
      return { x: this.element?.scrollLeft || 0, y: this.element?.scrollTop || 0 };
    },
    viewport_size() {
      return { width: this.element?.clientWidth || 0, height: this.element?.clientHeight || 0 };
    },
    content_size() {
      return { width: this.element?.scrollWidth || 0, height: this.element?.scrollHeight || 0 };
    },
    scroll_to_item(i, block) {
      const el = this.element;
      if (!el) return;
      const height = Number(el.dataset.rowHeight);
      if (!height) {
        el.children[i]?.scrollIntoView({ block: block || 'nearest' });
        return;
      }
      const y = i * height;
      if (block === 'center') el.scrollTop = y - (el.clientHeight - height) / 2;
      else if (y < el.scrollTop) el.scrollTop = y;
      else if (y + height > el.scrollTop + el.clientHeight) el.scrollTop = y + height - el.clientHeight;
    },
  };
}

export function controls(React, cx, icon, image) {
  const h = React.createElement;
  cx.focus_handle = handle;
  function Element({ node, panelRoot }) {
    const ref = React.useRef(null);
    const latest = React.useRef(node);
    latest.current = node;
    const [hover, setHover] = React.useState(false);
    const [pressed, setPressed] = React.useState(false);
    React.useLayoutEffect(() => {
      for (const state of node.refs) state.element = ref.current;
      return () => {
        for (const state of node.refs) state.element = null;
      };
    });
    React.useLayoutEffect(() => {
      if (!node.resize) return;
      const observer = new ResizeObserver(() => {
        const rect = ref.current?.getBoundingClientRect();
        if (rect) cx.invoke(latest.current.resize, rect);
      });
      observer.observe(ref.current);
      return () => observer.disconnect();
    }, [!!node.resize]);
    React.useEffect(() => {
      if (!node.outside) return;
      const outside = (e) => {
        if (!ref.current?.contains(e.target)) cx.invoke(latest.current.outside, {}, e);
      };
      document.addEventListener('mousedown', outside, true);
      return () => document.removeEventListener('mousedown', outside, true);
    }, [!!node.outside]);
    const props = {
      ...node.props,
      ref,
      style: {
        boxSizing: 'border-box',
        // A programmatic panel focus handle must not paint a second frame over the dock.
        ...(panelRoot &&
          node.tag === 'div' &&
          node.props.tabIndex === -1 &&
          !node.props.role && { outline: 'none' }),
        ...node.style,
        ...(hover && node.over),
        ...(pressed && node.down),
      },
    };
    if (node.over || node.hovered || node.down) {
      props.onMouseEnter = () => {
        setHover(true);
        cx.invoke(node.hovered, true);
      };
      props.onMouseLeave = () => {
        setHover(false);
        setPressed(false);
        cx.invoke(node.hovered, false);
      };
      props.onPointerDown = () => setPressed(true);
      props.onPointerUp = () => setPressed(false);
    }
    const [offset, scroll] = React.useState(0);
    let items = node.items;
    if (node.virtual) {
      const { height, count, key, build } = node.virtual;
      const start = Math.max(0, Math.min(count, Math.floor(offset / height)) - 10);
      const end = Math.min(count, start + Math.ceil((ref.current?.clientHeight || 1400) / height) + 20);
      props['data-row-height'] = height;
      props.onScroll = (e) => scroll(e.currentTarget.scrollTop);
      const rows = end > start ? build({ start, end }) : [];
      items = [
        div()
          .h(start * height)
          .flex_none(),
        ...rows.map((row, i) => {
          const id = key(start + i);
          if (node.itemClick) row.on_click((_, task) => node.itemClick(id, task));
          row.rowId = id;
          return row.flex_none();
        }),
        div()
          .h((count - end) * height)
          .flex_none(),
      ];
    }
    return h(
      node.tag,
      props,
      ...items.map((item, i) =>
        item instanceof Box
          ? h(Element, { key: item.rowId || item.props['data-gpui'] || i, node: item })
          : item,
      ),
    );
  }
  class Box {
    props = {};
    style = {};
    refs = [];
    items = [];
    tag = 'div';
    css(style) {
      Object.assign(this.style, style);
      return this;
    }
    attr(key, value) {
      this.props[key] = value;
      return this;
    }
    id(id) {
      return this.attr('data-gpui', id);
    }
    key(key) {
      return this.id(key);
    }
    role(value) {
      return this.attr('role', value);
    }
    tab_index(i) {
      return this.attr('tabIndex', i);
    }
    tooltip(label) {
      return this.attr('title', label);
    }
    accessibility_label(label) {
      return this.attr('aria-label', label);
    }
    child(item) {
      this.items.push(item);
      return this;
    }
    children(items) {
      this.items.push(...items);
      return this;
    }
    when(test, fn) {
      return test ? fn(this) : this;
    }
    size(n) {
      return this.panel ? this.css({ flex: '0 1 ' + n + 'px' }) : this.w(n).h(n);
    }
    size_range(min, max) {
      return this.min_w(min).max_w(max);
    }
    hover(fn) {
      this.over = fn(div()).style;
      return this;
    }
    active(fn) {
      this.down = fn(div()).style;
      return this;
    }
    on_hover(fn) {
      this.hovered = fn;
      return this;
    }
    on_size_change(fn) {
      this.resize = fn;
      return this;
    }
    track_focus(state) {
      this.refs.push(state);
      return this.tab_index(-1);
    }
    track_scroll(state) {
      this.refs.push(state);
      return this;
    }
    event(name, fn, button) {
      const previous = this.props[name];
      return this.attr(name, (e) => {
        previous?.(e);
        if (button && button !== ['left', 'middle', 'right'][e.button]) return;
        const box = e.currentTarget.getBoundingClientRect();
        const modifiers = { control: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, platform: e.metaKey };
        cx.invoke(
          fn,
          {
            key: e.key?.toLowerCase().replace(/^arrow/, ''),
            is_held: e.repeat,
            modifiers,
            ...modifiers,
            position: { x: e.clientX, y: e.clientY },
            local_position: { x: e.clientX - box.x, y: e.clientY - box.y },
            pressed_button: { 1: 'left', 2: 'right', 4: 'middle' }[e.buttons],
            click_count: e.detail,
            delta: { x: e.deltaX, y: e.deltaY },
          },
          e,
        );
      });
    }
    on_mouse_down_out(fn) {
      this.outside = fn;
      return this;
    }
    on_click(fn) {
      return this.event('onClick', fn);
    }
    on_key_up(fn) {
      return this.event('onKeyUp', fn);
    }
    on_key_down(fn) {
      return this.event('onKeyDown', fn);
    }
    on_mouse_down(button, fn) {
      return this.event('onMouseDown', fn, button);
    }
    on_scroll_wheel(fn) {
      return this.event('onWheel', fn);
    }
    on_window_mouse_move(fn) {
      return this.event('onMouseMove', fn);
    }
    on_window_mouse_up(button, fn) {
      return this.event('onMouseUp', fn, button);
    }
    on_item_click(fn) {
      this.itemClick = fn;
      return this;
    }
    // Native scrolling and plain text replace the GPUI decoration layers.
    mode() {
      return this;
    }
    scroll_size() {
      return this;
    }
    viewport_from_layout() {
      return this;
    }
    spin() {
      return this;
    }
    raw_html() {
      return this;
    }
    selectable() {
      return this.css({ userSelect: 'text' });
    }
    highlight_range() {
      return this;
    }
    on_link_click(fn) {
      this.openLink = fn;
      return this;
    }
  }
  for (const [name, style] of Object.entries(styles))
    Box.prototype[name] = function () {
      return this.css(style);
    };
  for (const [name, key] of Object.entries(values))
    Box.prototype[name] = function (v) {
      return this.css({ [key]: v });
    };
  const div = () => new Box();
  const horizontal = () => div().flex();
  const vertical = () => horizontal().flex_col();
  const hidden = () => div().css({ display: 'none' });
  // Guest views redraw on timers. Reuse the parsed preview until its source changes.
  function Preview({ text, block }) {
    const latest = React.useRef(block);
    latest.current = block;
    return React.useMemo(
      () => renderMarkdown(h, text, (url, event) => cx.invoke(latest.current.openLink, url, event)),
      [text],
    );
  }
  function markdown(id, text) {
    const block = div().id(id).attr('data-compat-markdown', '').css({
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
      lineHeight: 1.55,
      fontWeight: 400,
    });
    return block.child(h(Preview, { text, block }));
  }
  function inputState(options = {}) {
    const events = {};
    return {
      ...handle(),
      options,
      events,
      text: options.value || '',
      value() {
        return this.text;
      },
      set_value(value) {
        this.text = value;
        cx.notify();
      },
      on(name, fn) {
        events[name] = fn;
      },
      release() {
        this.element = null;
        for (const key of Object.keys(events)) delete events[key];
      },
      blur() {
        this.element?.blur();
      },
      selected_range() {
        return { start: this.element?.selectionStart ?? 0, end: this.element?.selectionEnd ?? 0 };
      },
      set_selected_range(a, b) {
        this.element?.setSelectionRange(a?.start ?? a, a?.end ?? b);
      },
    };
  }
  function input(state, editor) {
    const field = div()
      .track_focus(state)
      .tab_index(0)
      .w_full()
      .min_w(0)
      .css({
        background: 'transparent',
        color: 'inherit',
        padding: editor ? 8 : 0,
        border: 0,
        resize: 'none',
        fontFamily: editor ? 'monospace' : 'inherit',
        userSelect: 'text',
      });
    field.tag = editor ? 'textarea' : 'input';
    Object.assign(field.props, {
      placeholder: state.options.placeholder,
      value: state.text,
      readOnly: state.options.readonly || (editor && state.text.includes('\r')),
      onChange: (e) => {
        state.text = e.target.value;
        cx.invoke(state.events.change, {}, e);
        cx.notify();
      },
      onKeyDown: (e) => {
        if (e.key === 'Enter') cx.invoke(state.events.submit, {}, e);
      },
      onBlur: (e) => cx.invoke(state.events.blur, {}, e),
      onFocus: (e) => cx.invoke(state.events.focus, {}, e),
    });
    return field;
  }
  return {
    render: (node) => h(Element, { node, panelRoot: true }),
    kit: {
      View: class {},
      div,
      svg: (path) => div().flex_none().child(icon(path)),
      image: (path) => div().child(image(path)),
    },
    base: {
      h_flex: horizontal,
      v_flex: vertical,
      h_resizable: horizontal,
      resizable_panel: () => Object.assign(div().flex_1().min_h(0).overflow_hidden(), { panel: true }),
      Scrollbar: { new: hidden, horizontal: hidden, vertical: hidden },
      ScrollHandle: { new: handle },
      VirtualListScrollHandle: { new: handle },
      InputState: { new: inputState },
      EditorState: { new: inputState },
      Input: { new: (s) => input(s, false) },
      Editor: { new: (s) => input(s, true) },
      TextView: { markdown },
      v_virtual_list: (id, count, height, key, build) => {
        const list = vertical().id(id).overflow_y_scroll();
        list.virtual = { count, height, key, build };
        return list;
      },
    },
  };
}
