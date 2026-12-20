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

export function viewport(React, { Group, Panel, Separator, useVirtualizer }, invoke, sizes) {
  const { createElement: h, cloneElement, useLayoutEffect, useRef } = React;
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

  function Split({ id, width, list, detail, rail, collapsed = false, onCollapse }) {
    const panelRef = useRef(null);
    const detailRef = useRef(null);
    const railWidth = 28;
    const minimum = rail ? 144 : 0;
    const savedWidth = () => Math.max(minimum, sizes?.listWidth(id, width) ?? width);
    // Remember only expanded widths. A new default during a drag resets the group.
    const [initial] = React.useState(() => collapsed ? railWidth : savedWidth());
    useLayoutEffect(() => {
      const panel = panelRef.current;
      if (!rail || !panel || panel.isCollapsed() === collapsed) return;
      if (collapsed) panel.collapse();
      else panel.resize(savedWidth());
    }, [collapsed]);
    function onLayoutChanged(layout, { isUserInteraction }) {
      const panel = panelRef.current;
      if (!isUserInteraction || !panel) return;
      const closed = !!rail && panel.isCollapsed();
      if (!closed && detailRef.current) {
        // Keyboard changes can notify before flex has applied the new widths.
        const total = panel.getSize().inPixels + detailRef.current.getSize().inPixels;
        sizes?.resizeList(id, Math.round(total * layout[id + '-list'] / 100));
      }
      if (closed !== collapsed) onCollapse?.(closed);
    }
    return h(Group, { id, orientation: 'horizontal', onLayoutChanged, style: { minWidth: 0, minHeight: 0, flex: 1 } },
      h(Panel, { id: id + '-list', panelRef, defaultSize: initial + 'px', minSize: minimum,
        style: collapsed ? { overflow: 'clip' } : undefined,
        collapsible: !!rail, collapsedSize: rail ? railWidth : 0, groupResizeBehavior: 'preserve-pixel-size' },
        collapsed && h('div', { className: 'plug-list-rail' }, rail),
        cloneElement(list, { inert: collapsed || undefined,
          style: { ...list.props.style, ...(collapsed && { visibility:'hidden' }) } })),
      h(Separator, { className: 'plug-divider', 'aria-label': 'Resize list' }),
      h(Panel, { id: id + '-detail', panelRef: detailRef, minSize: rail ? 96 : 0 }, detail));
  }
  function split(id, width, list, detail, options) {
    return h(Split, { key: id, id, width, list, detail, ...options });
  }

  return { VirtualList, PickerList, split };
}

export const dividerCss = `
.plug-list-rail { display:flex; justify-content:center; padding-top:4px; height:100%; }
.plug-divider { position:relative; width:1px; background:var(--plug-resize); }
.plug-divider::after { content:''; position:absolute; inset:0 -4px; cursor:col-resize; z-index:1; }
.plug-column-divider::after { content:''; position:absolute; inset:0 0 0 auto; width:1px; background:var(--plug-resize); }
.plug-column-divider:is(:hover,:active,:focus-visible)::after,
.plug-divider:is(:hover,:active,:focus-visible,[data-separator=active],[data-separator=hover]) { background:var(--plug-resize-hover); }
`;
