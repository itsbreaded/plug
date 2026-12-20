import { forms } from './forms.js';

export function moveIndex(index, key, length, selectable) {
  for (let checked = 0; checked < length; checked++) {
    index = key === 'down' ? (index + 1) % length : index < 0 ? length - 1 : (index + length - 1) % length;
    if (!selectable || selectable(index)) return index;
  }
  return -1;
}

export function pickerInput(id, index, count) {
  return { role:'combobox', 'aria-expanded':count > 0, 'aria-controls':count ? id : undefined,
    'aria-activedescendant':index >= 0 && index < count ? id + '-' + index : undefined };
}

// Headless so a virtual viewport and a short native list share keyboard and pointer behavior.
export function searchPicker({ items, query = '', text, index, move, choose, close, wrap = true }) {
  const needle = query.trim().toLowerCase();
  const matches = needle ? items.filter(item => text(item).toLowerCase().includes(needle)) : items;
  function key(name) {
    if (name === 'escape') close();
    else if (name === 'enter') choose(matches[index]);
    else if (name === 'up' || name === 'down') {
      const next = wrap ? moveIndex(index, name, matches.length)
        : Math.min(matches.length - 1, Math.max(0, index + (name === 'up' ? -1 : 1)));
      if (next >= 0) move(next);
    } else return false;
    return true;
  }
  return {
    matches, key, choose,
    onKeyDown(event) {
      if (event.nativeEvent?.isComposing || !key(event.key.toLowerCase().replace(/^arrow/, ''))) return;
      event.preventDefault();
      event.stopPropagation();
    },
    option(i) {
      return { role: 'option', 'aria-selected': i === index,
        onMouseDown: event => event.preventDefault(), onClick: () => choose(matches[i]) };
    },
  };
}

export function pickerStyle(palette, { left, top, width, position = 'absolute' }, limit = 340) {
  return {
    display: 'flex', flexDirection: 'column', position, left, top, width,
    maxHeight: typeof top === 'number' ? 'min(' + limit + 'px, calc(100% - ' + (top + 8) + 'px))' : limit,
    maxWidth: '100%', overflowY: 'auto', overscrollBehavior: 'contain',
    border: '1px solid ' + palette.border, borderRadius: 6, boxShadow: '0 4px 14px var(--plug-shadow)',
    background: palette.popover ?? palette.raised, color: palette.foreground, fontSize: 12, fontWeight: 400, padding: 6, gap: 4,
  };
}


// The tree owns focus, including when a virtualized row is recycled.
export function treeFocus(prefix, cursor) {
  const id = key => key == null ? undefined : prefix + '-' + encodeURIComponent(key);
  return {
    container: { role:'tree', 'aria-activedescendant':id(cursor) },
    item: (key, depth, expanded) => ({ role:'treeitem', id:id(key), 'aria-selected':key === cursor,
      'aria-level':depth + 1, 'aria-expanded':expanded }),
  };
}

// Preserve the original scroll indices of the flattened tree when skipping separators.
export function treeKey(key, { rows, cursor, id, parent, expanded, open, move, selectable }) {
  const items = rows.filter(selectable);
  const index = items.findIndex(row => id(row) === cursor);
  const current = items[index];
  let next;
  if (key === 'up' || key === 'down') next = items[moveIndex(index, key, items.length)];
  else if (!current) return false;
  else if (key === 'enter' || (key === 'left' && expanded(current) === true) ||
      (key === 'right' && expanded(current) === false)) {
    open(current);
    return true;
  } else if (key === 'left') next = items.find(row => id(row) === parent(current));
  else if (key === 'right' && items[index+1] && parent(items[index+1]) === cursor) next = items[index+1];
  if (!next) return false;
  move(id(next), rows.indexOf(next));
  return true;
}

export function navigation(React) {
  const h = React.createElement;
  const { Button } = forms(React);
  function Toolbar({ label, style, ...props }) {
    return h('div', { role: 'group', 'aria-label': label, ...props,
      style: { display: 'flex', minHeight: 30, paddingInline: 7, gap: 3, flexWrap: 'wrap',
        alignItems: 'center', flex: 'none', ...style } });
  }
  function Breadcrumb({ path, fallback, ...props }) {
    return h(Button, { variant: 'ghost', className: 'plug-breadcrumb', ...props },
      path.length ? path.join('  /  ') : fallback);
  }
  function ScrollStrip({ children, active, label, ...props }) {
    const ref = React.useRef(null);
    React.useLayoutEffect(() => {
      const strip = ref.current;
      const reveal = () => strip.querySelector('[aria-current=true]')?.scrollIntoView({ block:'nearest', inline:'nearest' });
      const observer = new strip.ownerDocument.defaultView.ResizeObserver(reveal);
      observer.observe(strip);
      reveal();
      return () => observer.disconnect();
    }, [active]);
    return h('div', { ref, role:'group', 'aria-label':label, className:'plug-scroll-strip', ...props,
      onWheel: event => {
        if (!event.deltaX && !event.ctrlKey) ref.current.scrollLeft += event.deltaY;
      },
      onKeyDown: event => {
        const buttons = [...ref.current.querySelectorAll('button:enabled')];
        const index = buttons.indexOf(event.target);
        const next = { ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:buttons.length-1 }[event.key];
        if (next === undefined || index < 0) return;
        event.stopPropagation();
        event.preventDefault();
        buttons[Math.max(0, Math.min(next, buttons.length-1))]?.focus();
      },
    }, children);
  }
  return { Toolbar, Breadcrumb, ScrollStrip };
}

export const navigationCss = `
.plug-scroll-strip { display:flex; min-width:0; gap:4px; align-items:center; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; }
.plug-btn.plug-breadcrumb { display:block; overflow:hidden; text-overflow:ellipsis; text-align:left; font-size:11px; padding:2px 9px; }
`;
