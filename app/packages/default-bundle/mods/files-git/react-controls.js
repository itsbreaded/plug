import { sourceEditor } from './source-editor.js';

const virtualLists = new WeakMap();

// One scroll or focus target per controller. A late mount consumes queued requests.
function target() {
  return {
    focus() {
      if (this.element) this.element.focus();
      else this.pendingFocus = true;
    },
    is_focused() { return !!this.element?.contains(this.element.ownerDocument.activeElement); },
    offset() { return { x: this.element?.scrollLeft || 0, y: this.element?.scrollTop || 0 }; },
    viewport_size() { return { width: this.element?.clientWidth || 0, height: this.element?.clientHeight || 0 }; },
    content_size() { return { width: this.element?.scrollWidth || 0, height: this.element?.scrollHeight || 0 }; },
    scroll_to_item(index, block = 'nearest') {
      if (index < 0) return;
      const el = this.element;
      if (!el) { this.pendingScroll = [index, block]; return; }
      const list = virtualLists.get(el);
      if (list) list.scrollToIndex(index, { align: block === 'nearest' ? 'auto' : block });
      else el.children[index]?.scrollIntoView({ block });
    },
  };
}

export function controls(ctx, cx, icon, libraries, getDocument) {
  const { React } = ctx;
  const { createElement: h, cloneElement, useLayoutEffect, useRef } = React;
  const { Group, Panel, Separator, useMeasure, useVirtualizer } = libraries;
  cx.focus_handle = target;
  function cycle(delta) {
    const active = getDocument().activeElement;
    const panel = active?.closest('[data-files-git]');
    if (!panel) return;
    const items = [...panel.querySelectorAll('input,textarea,select,button,[tabindex]')]
      .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
    items[(items.indexOf(active) + delta + items.length) % items.length]?.focus();
  }
  cx.focus_next = () => cycle(1);
  cx.focus_prev = () => cycle(-1);

  function attach(...targets) {
    return el => {
      for (const state of targets) {
        state.element = el;
        if (!el) continue;
        if (state.pendingFocus) {
          state.pendingFocus = false;
          el.focus();
        }
        if (state.pendingSelection) {
          el.setSelectionRange(...state.pendingSelection);
          state.pendingSelection = null;
        }
        if (state.pendingScroll) {
          const args = state.pendingScroll;
          state.pendingScroll = null;
          state.scroll_to_item(...args);
        }
      }
    };
  }

  function fieldState(options = {}) {
    const events = {};
    return {
      ...target(), options, events, text: options.value ?? '',
      value() { return this.text; },
      set_value(text) { this.text = text; cx.notify(); },
      on(name, fn) { events[name] = fn; },
      release() {
        this.sourceModel?.dispose();
        this.sourceModel = this.element = null;
        for (const name of Object.keys(events)) delete events[name];
      },
      blur() { this.element?.blur(); },
      selected_range() {
        return { start: this.element?.selectionStart ?? 0, end: this.element?.selectionEnd ?? 0 };
      },
      set_selected_range(a, b) {
        const selection = [a?.start ?? a, a?.end ?? b];
        if (this.element) this.element.setSelectionRange(...selection);
        else this.pendingSelection = selection;
      },
    };
  }

  const Source = sourceEditor(React);
  function Field({ state, editor = false, style, ...props }) {
    const ref = useRef(null);
    useLayoutEffect(() => {
      const bind = attach(state);
      bind(ref.current);
      return () => bind(null);
    }, [state]);
    const mixed = editor && state.text.includes('\r');
    const component = editor ? mixed ? 'textarea' : Source : 'input';
    return h(component, {
      ...props, ref,
      ...(component === Source && { documentState: state }),
      style: { background: 'transparent', color: 'inherit', width: '100%', minWidth: 0,
        padding: editor ? 8 : 0, border: 0, resize: 'none', fontFamily: editor ? 'monospace' : 'inherit',
        userSelect: 'text', ...style },
      placeholder: state.options.placeholder, value: state.text,
      readOnly: state.options.readonly || mixed,
      onChange(e) {
        state.text = e.target.value;
        cx.invoke(state.events.change, {}, e);
        cx.notify();
      },
      onKeyDown(e) {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing)
          cx.invoke(state.events.submit, { shift: e.shiftKey }, e);
      },
      onFocus: e => cx.invoke(state.events.focus, {}, e),
      onBlur: e => cx.invoke(state.events.blur, {}, e),
    });
  }

  function bind(fn, button) {
    return e => {
      if (button && button !== ['left', 'middle', 'right'][e.button]) return;
      const box = e.currentTarget.getBoundingClientRect();
      const modifiers = { control: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, platform: e.metaKey };
      cx.invoke(fn, {
        key: e.key?.toLowerCase().replace(/^arrow/, ''), is_held: e.repeat,
        modifiers, ...modifiers, position: { x: e.clientX, y: e.clientY },
        local_position: { x: e.clientX - box.x, y: e.clientY - box.y },
        pressed_button: { 1: 'left', 2: 'right', 4: 'middle' }[e.buttons],
        click_count: e.detail, delta: { x: e.deltaX, y: e.deltaY },
      }, e);
    };
  }

  function Measured({ children, onResize }) {
    const [measure, bounds] = useMeasure();
    const latest = useRef(onResize);
    latest.current = onResize;
    useLayoutEffect(() => {
      if (bounds.width || bounds.height) cx.invoke(latest.current, bounds);
    }, [bounds]);
    const ref = children.props.ref;
    const connect = React.useCallback(el => {
      measure(el);
      ref?.(el);
    }, [measure, ref]);
    return cloneElement(children, { ref: connect });
  }

  function outside(fn) {
    return el => {
      if (!el) return;
      const listener = e => { if (!el.contains(e.target)) cx.invoke(fn, {}, e); };
      const doc = el.ownerDocument;
      doc.addEventListener('mousedown', listener, true);
      return () => doc.removeEventListener('mousedown', listener, true);
    };
  }

  function VirtualList({ ref, count, height, rowKey, build, onItemClick, style, ...props }) {
    const viewport = useRef(null);
    const virtual = useVirtualizer({
      count, getScrollElement: () => viewport.current, estimateSize: () => height,
      getItemKey: rowKey, overscan: 10, useFlushSync: false,
    });
    useLayoutEffect(() => {
      const el = viewport.current;
      virtualLists.set(el, virtual);
      return () => virtualLists.delete(el);
    }, [virtual]);
    React.useImperativeHandle(ref, () => viewport.current);
    const items = virtual.getVirtualItems();
    const start = items[0]?.index ?? 0;
    const rows = items.length ? build({ start, end: start + items.length }) : [];
    const spacer = size => h('div', { 'aria-hidden': true, style: { height: size, flex: 'none' } });
    return h('div', { ...props, ref: viewport,
      style: { overflowY: 'auto', overflowAnchor: 'none', display: 'flex', flexDirection: 'column', ...style } },
      spacer(items[0]?.start ?? 0),
      items.map(({ key, size }, i) => {
        const row = rows[i];
        return cloneElement(row, {
          key, style: { ...row.props.style, flex: 'none', height: size },
          ...(onItemClick && { onClick: event => cx.invoke(onItemClick, key, event) }),
        });
      }),
      spacer(virtual.getTotalSize() - (items.at(-1)?.end ?? 0)));
  }

  function split(id, width, min, max, list, detail) {
    return h(Group, { id, orientation: 'horizontal', style: { minWidth: 0, minHeight: 0, flex: 1 } },
      h(Panel, { id: id + '-list', defaultSize: width + 'px', minSize: min + 'px', maxSize: max + 'px' }, list),
      h(Separator, { style: { width: 1, background: 'var(--plug-border)' } }),
      h(Panel, { id: id + '-detail', minSize: '160px' }, detail));
  }

  function decorate(element, props, ...children) {
    if (props.style) props.style = { ...element.props.style, ...props.style };
    if (!children.length) return cloneElement(element, props);
    return cloneElement(element, props, element.props.children, ...children);
  }
  return {
    h, bind, attach, target, fieldState, Field, Measured, outside, VirtualList, split,
    icon, decorate, invoke: cx.invoke,
    placeMenu(element, point) {
      const { computePosition, flip, shift, autoUpdate } = libraries;
      const anchor = point.getBoundingClientRect ? point : { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) };
      let active = true;
      const stop = autoUpdate(anchor, element, async () => {
        const { x, y } = await computePosition(anchor, element, {
          placement: 'bottom-start', strategy: 'fixed', middleware: [flip(), shift({ padding: 6 })],
        });
        if (active) Object.assign(element.style, { left: x + 'px', top: y + 'px' });
      });
      return () => { active = false; stop(); };
    },
    both: (a, b) => e => { a(e); b(e); },
    when: (element, test, update) => test ? update(element) : element,
  };
}
