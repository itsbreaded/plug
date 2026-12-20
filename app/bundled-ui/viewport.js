import { sidebarCss, resizableSidebar } from './resize.js';

const virtualLists = new WeakMap();

// One scroll or focus target per controller. A late mount consumes queued requests.
export function target() {
  return {
    focus() {
      if (this.element) this.element.focus();
      else this.pendingFocus = true;
    },
    is_focused() { return !!this.element?.contains(this.element.ownerDocument.activeElement); },
    offset() { return { x: this.element?.scrollLeft || 0, y: this.element?.scrollTop || 0 }; },
    viewport_size() { return { width: this.element?.clientWidth || 0, height: this.element?.clientHeight || 0 }; },
    content_size() { return { width: this.element?.scrollWidth || 0, height: this.element?.scrollHeight || 0 }; },
    // Expanding a tree changes its virtual item count on the next render.
    scroll_after_render(index, block = 'nearest') {
      this.pendingScroll = index < 0 ? null : [index, block];
    },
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

export function attach(...targets) {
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

export function viewport(React, { useVirtualizer }, invoke, sizes) {
  const { createElement: h, cloneElement, useLayoutEffect, useRef } = React;
  function VirtualList({ ref, count, height, rowKey, initialKey, build, onItemClick, style, ...props }) {
    const viewport = useRef(null);
    const virtual = useVirtualizer({
      count, getScrollElement: () => viewport.current, estimateSize: () => height,
      getItemKey: rowKey, overscan: 10, useFlushSync: false,
    });
    useLayoutEffect(() => {
      const el = viewport.current;
      virtualLists.set(el, virtual);
      // A dock or window change creates a fresh viewport for the same selection.
      if (initialKey != null) {
        for (let index = 0; index < count; index++) {
          if (rowKey(index) !== initialKey) continue;
          virtual.scrollToIndex(index, { align: 'auto' });
          break;
        }
      }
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
          ...(onItemClick && { onClick: event => invoke(onItemClick, key, event) }),
        });
      }),
      spacer(virtual.getTotalSize() - (items.at(-1)?.end ?? 0)));
  }

  // Keep keyboard focus in the search field. Only the active option is selected.
  function PickerList({ id, label, items, selected, choose, render, rowKey, selectable, ...props }) {
    return h(VirtualList, { ...props, id, role:'listbox', 'aria-label':label, count:items.length,
      rowKey:i => rowKey(items[i], i),
      build:({ start, end }) => items.slice(start, end).map((item, offset) => {
        const i = start + offset;
        const row = render(item, i);
        if (selectable && !selectable(item)) return cloneElement(row, { role:'presentation' });
        return cloneElement(row, {
          id:id + '-' + i, role:'option', 'aria-selected':selected === i,
          onMouseDown:event => event.preventDefault(),
          onClick:event => invoke(choose, item, event),
        });
      }),
    });
  }

  const ResizableSidebar = resizableSidebar(React);
  function Split({ id, width, list, detail, rail, collapsed = false, onCollapse }) {
    const group = useRef(null);
    const [available, setAvailable] = React.useState(Infinity);
    const [saved, setSaved] = React.useState(() => sizes?.listWidth(id, width) ?? width);
    useLayoutEffect(() => {
      const element = group.current;
      const measure = () => setAvailable(element.clientWidth);
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => observer.disconnect();
    }, []);
    function commit(closed, pixels) {
      if (!closed) {
        setSaved(pixels);
        sizes?.resizeList(id, pixels);
      }
      if (closed !== collapsed) onCollapse?.(closed);
    }
    return h('div', { id, ref: group, style: { display:'flex', minWidth:0, minHeight:0, flex:1 } },
      h(ResizableSidebar, {
        label: 'Resize list', className: 'plug-list-sidebar', collapsed, expandedWidth: saved, commit,
        collapsible: !!rail, available: rail ? available - 96 : available,
        render: showRail => h(React.Fragment, null,
          showRail && h('div', { className: 'plug-list-rail' }, rail),
          cloneElement(list, { inert: showRail || undefined,
            style: { ...list.props.style, ...(showRail && { visibility:'hidden' }) } })),
      }),
      h('div', { style: { flex:1, minWidth:0, overflow:'clip' } }, detail));
  }
  function split(id, width, list, detail, options) {
    return h(Split, { key: id, id, width, list, detail, ...options });
  }

  return { VirtualList, PickerList, split };
}

export const dividerCss = `
${sidebarCss}
.plug-list-sidebar { --sidebar-divider:var(--plug-resize); }
.plug-list-rail { display:flex; flex:none; justify-content:center; padding-top:4px; height:100%; }
.plug-column-divider::after { content:''; position:absolute; inset:0 0 0 auto; width:1px; background:var(--plug-resize); }
.plug-column-divider:is(:hover,:active,:focus-visible)::after { background:var(--plug-resize-hover); }
`;
