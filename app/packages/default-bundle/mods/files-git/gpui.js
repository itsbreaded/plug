import { sourceEditor } from './source-editor.js';
import { renderMarkdown } from './markdown.js';

const styles = {
  justify_between: { justifyContent: 'space-between' },
  self_start: { alignSelf: 'flex-start' },
  self_end: { alignSelf: 'flex-end' },
  items_end: { alignItems: 'flex-end' },
  flex_auto: { flex: 'auto' },
  flex_initial: { flex: 'initial' },
  font_bold: { fontWeight: 700 },
  text_center: { textAlign: 'center' },
  overflow_x_scrollbar: { overflowX: 'auto' },
  overflow_y_scrollbar: { overflowY: 'auto' },
  overflow_x_scroll: { overflowX: 'auto' },
  cursor_ns_resize: { cursor: 'ns-resize' },
  cursor_context_menu: { cursor: 'context-menu' },
  border_r: { borderRight: '1px solid' },
  border_2: { border: '2px solid' },
  border_l_2: { borderLeft: '2px solid' },
  border_l_1: { borderLeft: '1px solid' },
  border_b_1: { borderBottom: '1px solid' },
  border_r_1: { borderRight: '1px solid' },
  border_l_0: { borderLeftWidth: 0 },
  border_b_0: { borderBottomWidth: 0 },
  border_r_0: { borderRightWidth: 0 },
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
  mt: 'marginTop',
  mr: 'marginRight',
  ml: 'marginLeft',
  my: 'marginBlock',
  font_weight: 'fontWeight',
  flex_basis: 'flexBasis',
  flex_grow: 'flexGrow',
  rounded_bl: 'borderBottomLeftRadius',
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
      if (this.element) this.element.focus();
      else this.pendingFocus = true;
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
  function cycleFocus(delta) {
    const current = document.activeElement;
    const panel = current?.closest('[data-compat]');
    if (!panel) return;
    const targets = Array.from(panel.querySelectorAll('input,textarea,button,[tabindex]')).filter(
      (el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length,
    );
    const i = targets.indexOf(current);
    targets[(i + delta + targets.length) % targets.length]?.focus();
  }
  cx.focus_next = () => cycleFocus(1);
  cx.focus_prev = () => cycleFocus(-1);
  cx.bind_keys = (bindings) => {
    cx.bindings = bindings;
  };
  function Frames({ values, ms }) {
    const [index, advance] = React.useReducer((i) => i + 1, 0);
    React.useEffect(() => {
      const timer = setInterval(advance, ms);
      return () => clearInterval(timer);
    }, [ms]);
    return values[index % values.length];
  }
  function Element({ node, panelRoot }) {
    const ref = React.useRef(null);
    const { property, from, to, period } = node.animation ?? {};
    React.useEffect(() => {
      if (!property) return;
      const value = (n) => (property === 'opacity' ? n : n + 'px');
      const animation = ref.current.animate([{ [property]: value(from) }, { [property]: value(to) }], {
        duration: period / 2,
        iterations: Infinity,
        direction: 'alternate',
      });
      return () => animation.cancel();
    }, [property, from, to, period]);
    const latest = React.useRef(node);
    latest.current = node;
    const [hover, setHover] = React.useState(false);
    const [focused, setFocused] = React.useState(false);
    const [pressed, setPressed] = React.useState(false);
    React.useLayoutEffect(() => {
      for (const state of node.refs) {
        state.element = ref.current;
        if (state.pendingFocus) {
          state.pendingFocus = false;
          state.focus();
        }
        if (state.pendingSelection) {
          ref.current?.setSelectionRange(...state.pendingSelection);
          state.pendingSelection = null;
        }
      }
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
        ...(focused && node.focusStyle),
        ...(pressed && node.down),
      },
    };
    // A bare div().flex_1() is a spacer. Guest controls can have handlers without a cursor or role.
    if (
      node.tag === 'div' &&
      node.style.flex === styles.flex_1.flex &&
      !node.over &&
      !node.hovered &&
      !node.down &&
      !node.focusStyle &&
      !node.items.length &&
      !Object.keys(node.props).length &&
      Object.keys(node.style).length === 1
    ) {
      props['data-compat-spacer'] = '';
    }
    // GPUI fields sometimes draw the border on a padded wrapper, sometimes on the input.
    if (
      props.style.border &&
      (node.tag !== 'div' ||
        node.items.some(
          (item) =>
            item instanceof Box && (item.tag === 'input' || item.tag === 'textarea') && !item.style.border,
        ))
    ) {
      props['data-compat-frame'] = '';
    }
    if (node.focusStyle) {
      props.onFocus = (event) => {
        setFocused(true);
        node.props.onFocus?.(event);
      };
      props.onBlur = (event) => {
        setFocused(false);
        node.props.onBlur?.(event);
      };
    }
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
    const [open, setOpen] = React.useState(!!node.initialOpen);
    React.useEffect(() => {
      if (!open) return;
      const close = (e) => {
        if (!ref.current?.contains(e.target) || e.key === 'Escape') setOpen(false);
      };
      document.addEventListener('mousedown', close);
      document.addEventListener('keydown', close);
      return () => {
        document.removeEventListener('mousedown', close);
        document.removeEventListener('keydown', close);
      };
    }, [open]);
    if (node.popover) props.onClick = () => setOpen(!open);
    let items = node.items;
    if (node.popupContent && (!node.popover || open))
      items = [...items, node.popupContent.css({ position: 'absolute', left: 0, top: '100%', zIndex: 30 })];
    if (node.virtual) return h(VirtualList, { node, props, viewport: ref });
    return h(
      node.tag,
      props,
      ...items.map((item, i) =>
        item instanceof Box
          ? h(Element, { key: item.props['data-gpui'] || i, node: item })
          : item,
      ),
    );
  }
  // Keep scroll updates local to the list. The two spacers represent all offscreen rows.
  function VirtualList({ node, props, viewport }) {
    const { height, count, key, build } = node.virtual;
    const [range, setRange] = React.useState({ start: 0, end: 0 });
    React.useLayoutEffect(() => {
      const el = viewport.current;
      const measure = () => {
        const first = Math.floor(el.scrollTop / height);
        const last = Math.ceil((el.scrollTop + el.clientHeight) / height);
        // Reuse the current rows until the viewport approaches either edge.
        setRange(old => {
          if (old.end <= count && old.start <= Math.max(0, first - 3) &&
              old.end >= Math.min(count, last + 3) && old.end - old.start <= last - first + 24) return old;
          return { start: Math.max(0, first - 10), end: Math.min(count, last + 10) };
        });
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      el.addEventListener('scroll', measure, { passive: true });
      return () => {
        observer.disconnect();
        el.removeEventListener('scroll', measure);
      };
    }, [viewport, height, count]);
    const start = Math.min(count, range.start);
    const end = Math.min(count, range.end);
    const rows = end > start ? build({ start, end }) : [];
    const spacer = size => h('div', { 'aria-hidden': true, style: { height: size, flex: 'none' } });
    return h('div', {
      ...props, 'data-row-height': height, style: { ...props.style, overflowAnchor: 'none' },
    }, spacer(start * height), rows.map((row, i) => {
      const id = key(start + i);
      if (node.itemClick) row.on_click((_, task) => node.itemClick(id, task));
      return h(Element, { key: id, node: row.flex_none() });
    }), spacer((count - end) * height));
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
    map(fn) {
      return fn(this);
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
    focus(fn) {
      this.focusStyle = fn(div()).style;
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
    on_mouse_up(button, fn) {
      return this.event('onMouseUp', fn, button);
    }
    on_mouse_move(fn) {
      return this.event('onMouseMove', fn);
    }
    on_pinch(fn) {
      return this.attr('onWheel', (e) => {
        if (e.ctrlKey) cx.invoke(fn, { delta: -e.deltaY / 100, position: { x: e.clientX, y: e.clientY } }, e);
      });
    }
    pressed(v) {
      return this.attr('aria-pressed', v);
    }
    underline() {
      return this.css({ textDecoration: 'underline' });
    }
    frames(values, ms) {
      return this.child(h(Frames, { values, ms }));
    }
    loop(property, options) {
      this.animation = { property, ...options };
      return this;
    }
    key_context(name) {
      this.context = name;
      return this;
    }
    on_action(action, fn) {
      return this.on_key_down((event, task) => {
        if (
          cx.bindings?.some(
            (b) => b.action === action && b.context === this.context && b.keystroke === event.key,
          )
        )
          fn(event, task);
      });
    }
    border(n) {
      return this.css({ border: n + 'px solid' });
    }
    line_height(n) {
      return this.css({ lineHeight: n + 'px' });
    }
    rounded_t(n) {
      return this.css({ borderTopLeftRadius: n, borderTopRightRadius: n });
    }
    rounded_b(n) {
      return this.css({ borderBottomLeftRadius: n, borderBottomRightRadius: n });
    }
    aria_selected(v) {
      return this.attr('aria-selected', v);
    }
    aria_active_descendant(v) {
      return this.attr('aria-activedescendant', v);
    }
    on_selection_change(fn) {
      return this.attr('onMouseUp', (e) => {
        const text = String(window.getSelection());
        cx.invoke(fn, text ? { text } : null, e);
      });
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
    anchor(position) {
      this.anchorPosition = position;
      return this;
    }
    default_open(open) {
      this.initialOpen = open;
      return this;
    }
    trigger(child) {
      return this.child(child);
    }
    content(child) {
      this.popupContent = child;
      return this;
    }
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
      text: options.value?.text ?? options.value ?? '',
      spans: options.value?.tokens ?? [],
      tokens() {
        return this.spans;
      },
      content() {
        return { text: this.text, tokens: this.spans };
      },
      set_auto_grow(min, max) {
        this.rows = [min, max];
      },
      replace_range_with_token({ start, end }, token) {
        const value = this.text.slice(0, start) + token.text + this.text.slice(end);
        this.edit(value, start, end);
        this.spans.push({ range: { start, end: start + token.text.length }, token });
        this.spans.sort((a, b) => a.range.start - b.range.start);
        cx.notify();
      },
      edit(value, from, to) {
        const delta = value.length - this.text.length;
        if (from == null) {
          from = 0;
          to = this.text.length;
          while (from < Math.min(value.length, to) && this.text[from] === value[from]) from++;
          while (to > from && to + delta > from && this.text[to - 1] === value[to + delta - 1]) to--;
        }
        this.spans = this.spans.flatMap((span) => {
          const { start, end } = span.range;
          if (end <= from) return [span];
          if (start >= to) return [{ ...span, range: { start: start + delta, end: end + delta } }];
          return [];
        });
        this.text = value;
      },
      value() {
        return this.text;
      },
      set_value(value) {
        this.text = value?.text ?? value;
        this.spans = value?.tokens ?? [];
        cx.notify();
      },
      on(name, fn) {
        events[name] = fn;
      },
      release() {
        this.sourceModel?.dispose();
        this.sourceModel = null;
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
        this.pendingSelection = [a?.start ?? a, a?.end ?? b];
        this.element?.setSelectionRange(...this.pendingSelection);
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
    if (state.rows)
      field.css({ fieldSizing: 'content', minHeight: state.rows[0] + 'lh', maxHeight: state.rows[1] + 'lh' });
    field.tag = editor ? 'textarea' : 'input';
    Object.assign(field.props, {
      rows: state.rows?.[0] ?? state.options.rows,
      placeholder: state.options.placeholder,
      value: state.text,
      readOnly: state.options.readonly || (editor && state.text.includes('\r')),
      onChange: (e) => {
        state.edit(e.target.value);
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
      PathBuilder: {
        fill() {
          const points = [];
          return {
            move_to(x, y) {
              points.push(x + ' ' + y);
              return this;
            },
            line_to(x, y) {
              return this.move_to(x, y);
            },
            close() {
              return this;
            },
            build() {
              return 'polygon(' + points.join(',') + ')';
            },
          };
        },
      },
      Background: {
        linear_gradient: (a, x, y) => 'linear-gradient(' + a + 'deg,' + x + ',' + y + ')',
        checkerboard: (c, n) =>
          'repeating-conic-gradient(' + c + ' 0 25%, transparent 0 50%) 0 0/' + 2 * n + 'px ' + 2 * n + 'px',
      },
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
      Button: { new: (id) => div().id(id).role('button').tab_index(0).cursor_pointer() },
      TextareaState: { new: inputState },
      Textarea: { new: (s) => input(s, true) },
      Popup: { new: (id, trigger) => div().id(id).relative().trigger(trigger) },
      Popover: {
        new: (id) => {
          const b = div().id(id).relative();
          b.popover = true;
          return b;
        },
      },
      InputState: { new: inputState },
      EditorState: { new: inputState },
      Input: { new: (s) => input(s, false) },
      Editor: sourceEditor(React, input),
      TextView: { markdown },
      v_virtual_list: (id, count, height, key, build) => {
        const list = vertical().id(id).overflow_y_scroll();
        list.virtual = { count, height, key, build };
        return list;
      },
    },
  };
}
